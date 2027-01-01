import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {ensureLevelObject, mapLevelObjectCategories, type LevelObjectSpec, type MapLevelObjectCategory} from '../map-level-objects.ts';
import {
    addMount,
    dropEmptyUnmountedBehaviors,
    dropUnmountedBehaviors,
    levelObjectTargetGone,
    mapHostLockable,
    mapMountHostCategories,
    mountDefinition,
    mountProblem,
    removeMount,
    setMountInput
} from '../map-mounts.ts';
import type {MapProject} from '../map-types.ts';
import {blankLevelBehavior, hostRequest, libraryWith, objectAddress} from '../map-object-host.ts';
import {replaceBehaviorDocument} from '../../behavior-library.ts';
import {behaviorInputTargetValue, readGraphDocument, writeBehaviorInputValue, type GraphDocument} from '../../graph-document.ts';
import type {JsonValue} from '../../contracts.ts';
import {lockToHost} from '../../graph-host-lock.ts';
import {instantiateForgeTemplate, templateCopy, type ForgeTemplate} from '../../template-library.ts';
import {isTextResourceLiteral, playerTextField, singleTextResource} from '../../text-resource.ts';
import {errorMessage} from '../../json.ts';
import {mapAuthoringLanguage} from '../map-authoring-language.ts';
import {nativeResourceReferenceProblems} from '../map-native-resource-references.ts';
import {authoringAddressSource} from '../map-object-choices.ts';
import {
    bindBehaviorDeclaration,
    levelDeclaration,
    levelGlobalUses,
    levelVariableOf,
    levelVariableUseBinding,
    templateVariableChoices,
    type LevelVariableChoice
} from '../map-variables.ts';
import {objectReferenceImpact, replaceObjectReferences} from '../map-object-delete.ts';
import {focusObject, levelOf, levelParam, notFound, type MapCommand} from './map-command-context.ts';

/** 行为：新建（空白整关行为或从官方模板）、挂到对象上、卸下、整份替换、从行为库删掉、把声明卡登记到关卡变量。界面的「关卡行为 +」「从模板新建」
 *  「挂上已有的行为」、本关行为清单的删除和变量格子与这里是同一套判定（`blankLevelBehavior`、`instantiateForgeTemplate`、`lockToHost`、
 *  `mountProblem`、`addMount`、`dropUnmountedBehaviors`、`bindBehaviorDeclaration`）。 */
const hostName = (project: MapProject, category: MapLevelObjectCategory, target: string): string | undefined => {
    switch (category) {
        case 'model':
            return (project.placedModels ?? []).find(row => row.id === target)?.name;
        case 'trigger_zone':
            return (project.triggerZones ?? []).find(row => row.id === target)?.name;
        case 'interaction_point':
            return (project.interactionPoints ?? []).find(row => row.id === target)?.name;
        case 'sentry':
        case 'shuttlebox':
            return (project.systemObjects ?? []).find(row => row.id === target)?.name;
        case 'zone':
            return project.zones.find(row => row.id === target)?.name;
        default:
            return undefined;
    }
};
/** 挂载宿主：整关与全体玩家的 target 就是类别名本身（不写时也是）。 */
function hostSpec(project: MapProject, kind: string, target: string | undefined): LevelObjectSpec {
    const category = kind as MapLevelObjectCategory;
    if (!(mapLevelObjectCategories as readonly string[]).includes(category)) throw new CommandFailure('BAD_ARGS', 'Unknown object kind ' + kind, 'category');
    const special = category === 'level' || category === 'player',
        id = target ?? (special ? category : undefined);
    if (id === undefined) throw new CommandFailure('BAD_ARGS', 'Give target: the id of the ' + category + ' as map_read shows it', 'target');
    if (special ? id !== category : levelObjectTargetGone(project, {category, target: id})) throw notFound('Object ' + id, 'target');
    return {category, target: id, name: hostName(project, category, id) || (special ? project.name : id)};
}
const hostParams = {
    category: z
        .enum(mapMountHostCategories)
        .describe('What kind of object; map_read catalog/objects lists the objects of the level with the category and id to give here'),
    target: z
        .string()
        .describe(
            'The object id: id of catalog/objects (door: the door id, not the zone; terminal: its placement id, as terminal_add returns it); a random row: the rule id zone_setEnemyRuleAttached, zone_setItemRuleAttached or modelRule_add returns; "level" for the whole level, "player" for all players'
        )
};

/** 给玩家看的字以编辑器当前语言存成文字资源，和行为编辑器里 behavior.setInput 敲进这种格子的写法相同。 */
function withPlayerText(document: GraphDocument): GraphDocument {
    if (!Array.isArray(document?.graph?.nodes)) return document;
    const language = mapAuthoringLanguage();
    const nodes = document.graph.nodes.map(node => {
        if (!node?.inputs || typeof node.inputs !== 'object') return node;
        const inputs = Object.fromEntries(
            Object.entries(node.inputs).map(([field, value]) => [
                field,
                typeof value === 'string' && !isTextResourceLiteral(value) && playerTextField(node.capabilityId, field)
                    ? (singleTextResource(value, language) as unknown as JsonValue)
                    : value
            ])
        );
        return {...node, inputs};
    });
    return {...document, graph: {...document.graph, nodes}};
}
/** 读进一份作者给的行为文档：读不进来时把读取器的原因原样交回；敌人与扫描的选择按导出的同一条规则核对，导出会拒绝的选择在写入时就拒绝。 */
function readBehavior(project: MapProject, document: GraphDocument, path: string): GraphDocument {
    let read: GraphDocument;
    try {
        read = readGraphDocument(withPlayerText(document));
    } catch (error) {
        throw new CommandFailure('BAD_ARGS', errorMessage(error), path);
    }
    const problems = nativeResourceReferenceProblems(read, [authoringAddressSource(project)], [project.id]);
    if (problems.length)
        throw new CommandFailure(
            'INVALID',
            problems.map(({target, message}) => `${target.node}.${target.port?.id ?? target.parameter}: ${message}`).join('\n'),
            path
        );
    return read;
}
/** 这份行为里还没登记到关卡变量的「本关卡」声明卡：behavior.bindVariable 收的就是它们。 */
const unboundVariables = (project: MapProject, documentId: string) =>
    levelGlobalUses(project)
        .filter(use => use.document.id === documentId && use.declaration.type && !levelVariableOf(project, levelVariableUseBinding(use)))
        .map(use => ({node: use.declaration.node, name: use.declaration.name}));

/** 从官方模板新建一份行为，填上作者给的值；和模板选择器「用这份」是同一个复制与同一条「还有没填的空」判定。机关的部件模板只由机关放下。 */
const jsonText = (text: string): JsonValue => {
    try {
        return JSON.parse(text) as JsonValue;
    } catch {
        return text;
    }
};
function templateDocument(project: MapProject, templates: readonly ForgeTemplate[], id: string, values: Record<string, string> = {}): GraphDocument {
    const template = templates.find(row => row.id === id);
    if (!template) throw notFound('Template ' + id, 'template');
    if (template.part)
        throw new CommandFailure(
            'FAILED',
            'Template ' + id + ' is a part of a mechanism; place the mechanism with mechanism.place (read catalog/mechanisms)',
            'template'
        );
    const document = instantiateForgeTemplate(template, crypto.randomUUID());
    for (const [input, value] of Object.entries(values)) {
        const row = document.inputs?.find(item => item.id === input);
        if (!row)
            throw new CommandFailure(
                'NOT_FOUND',
                'Template ' + id + ' has no value ' + input + '; it takes: ' + template.parameters.map(item => item.id).join(', '),
                'values'
            );
        try {
            writeBehaviorInputValue(document, row.targets[0]!, jsonText(value));
        } catch (error) {
            throw new CommandFailure('BAD_ARGS', input + ': ' + errorMessage(error), 'values');
        }
    }
    const missing = template.parameters.filter(row => row.value === undefined && behaviorInputTargetValue(document, row.targets[0]!) === undefined);
    if (missing.length)
        throw new CommandFailure(
            'BAD_ARGS',
            'Template ' + id + ' still needs: ' + missing.map(row => row.id + ' (' + templateCopy(row.label) + ')').join(', '),
            'values'
        );
    return readBehavior(project, document, 'values');
}

/** 一条挂载自己的值：点名行为里没有的空，文字按 JSON 读；写不写得进由 `addMount` / `setMountInput` 和检视面板同一处核对。 */
function mountInputValues(document: GraphDocument, values: Record<string, string>, path: string): Record<string, JsonValue> {
    return Object.fromEntries(
        Object.entries(values).map(([input, text]) => {
            if (!document.inputs?.some(item => item.id === input))
                throw new CommandFailure(
                    'NOT_FOUND',
                    'This behavior has no value ' + input + '; it takes: ' + (document.inputs ?? []).map(item => item.id).join(', '),
                    path
                );
            return [input, jsonText(text)];
        })
    );
}
/** 写挂载值时被拒的原因交回作者。 */
function writeMountValues<T>(path: string, write: () => T): T {
    try {
        return write();
    } catch (error) {
        throw new CommandFailure('BAD_ARGS', errorMessage(error), path);
    }
}
const mountValuesParam = z
    .record(z.string(), z.string())
    .describe(
        "This attachment's own values by value id (the behavior's inputs, catalog/behaviors lists them), as text or JSON; values not given use the behavior's. The same behavior attached twice to one object with different values runs twice, once per attachment"
    );

const behaviorMount: MapCommand = {
    id: 'behavior.mount',
    workshop: 'map',
    summary:
        "Attach a behavior from this level's behavior library (read catalog/behaviors) to an object: a placed model, trigger zone, interaction point, door, terminal, sentry, the whole level or all players, optionally with this attachment's own values. Fails with the reason when the behavior would never run on that object.",
    params: z.strictObject({
        level: levelParam,
        behavior: z.string().describe('Behavior id (read catalog/behaviors)'),
        ...hostParams,
        values: mountValuesParam.optional()
    }),
    example: {behavior: '<behavior id>', category: 'trigger_zone', target: '<trigger zone id>'},
    run: (draft, args: {level?: string; behavior: string; category: string; target: string; values?: Record<string, string>}) => {
        const project = levelOf(draft, args.level),
            definition = mountDefinition(project, args.behavior);
        if (!definition) throw notFound('Behavior ' + args.behavior + ' (read catalog/behaviors)', 'behavior');
        const spec = hostSpec(project, args.category, args.target);
        const problem = mountProblem(spec, definition.document);
        if (problem) throw new CommandFailure('FAILED', problem, 'behavior');
        const inputs = args.values ? mountInputValues(definition.document, args.values, 'values') : undefined;
        const mount = writeMountValues('values', () => addMount(project, args.behavior, ensureLevelObject(project, spec).id, inputs));
        focusObject(draft, args.level, spec);
        return {mount: mount.id};
    }
};
const behaviorMountValue: MapCommand = {
    id: 'behavior.mountValue',
    workshop: 'map',
    summary:
        "Set or clear one value of one attachment (read catalog/behaviors for the mount ids), as the value fields under an attached behavior in the inspector do; a cleared value goes back to the behavior's own.",
    params: z.strictObject({
        level: levelParam,
        mount: z.string().describe('Mount id (read catalog/behaviors)'),
        input: z.string().describe("Value id (the behavior's inputs)"),
        value: z.string().describe("The value as text or JSON; omitted = back to the behavior's own value").optional()
    }),
    example: {mount: '<mount id>', input: '<value id>', value: '2'},
    run: (draft, args: {level?: string; mount: string; input: string; value?: string}) => {
        const project = levelOf(draft, args.level),
            mount = (project.mounts ?? []).find(row => row.id === args.mount);
        if (!mount) throw notFound('Mount ' + args.mount + ' (read catalog/behaviors)', 'mount');
        const definition = mountDefinition(project, mount.behavior);
        if (!definition) throw notFound('Behavior ' + mount.behavior + ' (read catalog/behaviors)', 'mount');
        if (args.value === undefined) {
            if (!definition.document.inputs?.some(row => row.id === args.input)) throw notFound('Value ' + args.input, 'input');
            setMountInput(project, mount.id, args.input, undefined);
        } else {
            const value = mountInputValues(definition.document, {[args.input]: args.value}, 'value')[args.input];
            writeMountValues('value', () => setMountInput(project, mount.id, args.input, value));
        }
        const host = project.levelObjects?.find(object => object.id === mount.host);
        if (host) focusObject(draft, args.level, host);
        return {mount: mount.id};
    }
};
const behaviorUnmount: MapCommand = {
    id: 'behavior.unmount',
    workshop: 'map',
    summary:
        'Take a behavior off an object (read catalog/behaviors for the mount ids). A behavior that has no actions yet is dropped from the library with it; one with content stays in the library (behavior.remove deletes it).',
    params: z.strictObject({level: levelParam, mount: z.string().describe('Mount id (read catalog/behaviors)')}),
    example: {mount: '<mount id>'},
    run: (draft, args: {level?: string; mount: string}) => {
        const project = levelOf(draft, args.level),
            row = removeMount(project, args.mount);
        if (!row) throw notFound('Mount ' + args.mount + ' (read catalog/behaviors)', 'mount');
        const host = project.levelObjects?.find(object => object.id === row.host);
        if (host) focusObject(draft, args.level, host);
        dropEmptyUnmountedBehaviors(project, [row.behavior]);
    }
};

const behaviorCreate: MapCommand = {
    id: 'behavior.create',
    workshop: 'map',
    summary:
        "Start a new behavior and attach it, in one undo step. Without template: a blank behavior with one 'level started' card on the whole level, as the level behaviors + button does. With template (an official template id, the file name under catalog/templates): a copy of it with values filled in, as the template picker's Use this does; on an object it is locked to that object, and its level-variable cards join a level variable of the same name or start one. A new behavior on an object needs a template. Returns the behavior id (behavior.mount takes it), the mount id, the document id and the level variables it was registered to; write its cards with behavior.replace.",
    params: z.strictObject({
        level: levelParam,
        name: z.string().describe('Name; omitted = named after its first trigger or template').optional(),
        template: z.string().describe('Official template id; omitted = blank').optional(),
        values: z
            .record(z.string(), z.string().describe('JSON text of the value: 5, true, [1,0,0], {"id":"…","revision":"…"}; words may be given bare'))
            .describe("The template's values by value id (the inputs of the template document)")
            .optional(),
        category: hostParams.category.optional().describe('What to attach it to; omitted = level'),
        target: hostParams.target.optional()
    }),
    example: {name: 'Button wall'},
    run: (draft, args: {level?: string; name?: string; template?: string; values?: Record<string, string>; category?: string; target?: string}, env) => {
        const project = levelOf(draft, args.level),
            spec = hostSpec(project, args.category ?? 'level', args.target);
        if (args.values && !args.template) throw new CommandFailure('BAD_ARGS', 'values go with template', 'values');
        let document: GraphDocument;
        if (args.template) document = templateDocument(project, env.mechanisms().templates, args.template, args.values);
        else if (spec.category === 'level') document = blankLevelBehavior(crypto.randomUUID());
        else
            throw new CommandFailure(
                'FAILED',
                'A new behavior on ' +
                    spec.name +
                    ' starts from a template; give template, or create a blank one on the level, write its cards with behavior_replace and put it on the object with behavior_mount',
                'template'
            );
        if (spec.category !== 'level' && mapHostLockable(spec.category)) {
            const located = objectAddress(project, spec);
            if ('reason' in located) throw new CommandFailure('FAILED', located.reason, 'target');
            try {
                document = lockToHost(hostRequest(spec, located.address), document);
            } catch (error) {
                throw new CommandFailure('FAILED', errorMessage(error), 'template');
            }
        }
        if (args.name?.trim()) document = {...document, name: args.name.trim()};
        const problem = mountProblem(spec, document);
        if (problem) throw new CommandFailure('FAILED', problem, args.template ? 'template' : 'category');
        const {library, behaviorId} = libraryWith(project, document);
        project.behaviors = library;
        const mount = addMount(project, behaviorId, ensureLevelObject(project, spec).id);
        const variables = args.template
            ? Object.entries(templateVariableChoices(project, document)).map(
                  ([node, choice]) => bindBehaviorDeclaration(project, document.id, node, choice).name
              )
            : [];
        focusObject(draft, args.level, spec);
        return {behavior: behaviorId, mount: mount.id, document: document.id, variables};
    }
};
const behaviorReplace: MapCommand = {
    id: 'behavior.replace',
    workshop: 'map',
    summary:
        "Replace the copy of a behavior in this level's library with an edited one (same document id). The behavior overlay writes the same change. Words shown to players may be plain text: they are kept in the editor's language. Returns the level-variable cards not yet registered to a level variable (behavior.bindVariable registers them).",
    params: z.strictObject({level: levelParam, document: z.record(z.string(), z.unknown()).describe('The edited behavior document')}),
    example: {document: {}},
    run: (draft, args: {level?: string; document: GraphDocument}) => {
        const project = levelOf(draft, args.level);
        if (!args.document || typeof args.document !== 'object' || typeof args.document.id !== 'string')
            throw new CommandFailure('BAD_ARGS', 'document is not a behavior', 'document');
        if (!project.behaviors?.definitions.some(row => row.document.id === args.document.id))
            throw notFound('Behavior document ' + args.document.id + ' (read catalog/behaviors)', 'document');
        const document = readBehavior(project, args.document, 'document');
        project.behaviors = replaceBehaviorDocument(project.behaviors, document);
        return {unboundVariables: unboundVariables(project, document.id)};
    }
};
const behaviorRemove: MapCommand = {
    id: 'behavior.remove',
    workshop: 'map',
    summary:
        "Delete a behavior from this level's behavior library, as Delete in the level's behavior list does. It must be attached to nothing: take it off its objects first with behavior.unmount (the refusal lists the mount ids).",
    params: z.strictObject({level: levelParam, behavior: z.string().describe('Behavior id (read catalog/behaviors)')}),
    example: {behavior: '<behavior id>'},
    run: (draft, args: {level?: string; behavior: string}) => {
        const project = levelOf(draft, args.level);
        if (!mountDefinition(project, args.behavior)) throw notFound('Behavior ' + args.behavior + ' (read catalog/behaviors)', 'behavior');
        const mounts = (project.mounts ?? []).filter(row => row.behavior === args.behavior).map(row => row.id);
        if (mounts.length)
            throw new CommandFailure('FAILED', 'This behavior is still attached; take it off first with behavior.unmount: ' + mounts.join(', '), 'behavior');
        dropUnmountedBehaviors(project, [args.behavior]);
    }
};
const behaviorBindVariable: MapCommand = {
    id: 'behavior.bindVariable',
    workshop: 'map',
    summary:
        "Register a level-variable card (a variable declaration of level scope) of a behavior to a level variable, as the card's level variable field does: an existing one (variable id, read level/variables), a new one by name, or the one another card is registered to (with). The card takes the variable's name. Several behaviors share a value only this way; equal names alone do not share it.",
    params: z.strictObject({
        level: levelParam,
        behavior: z.string().describe('Behavior id (read catalog/behaviors)'),
        node: z.string().describe('The id of the level-variable card in that behavior'),
        variable: z.string().describe('An existing level variable id').optional(),
        name: z.string().describe('Start a new level variable with this name').optional(),
        with: z
            .strictObject({behavior: z.string().describe('Behavior id'), node: z.string().describe('Card id')})
            .describe('Use the level variable this other card is registered to')
            .optional()
    }),
    example: {behavior: '<behavior id>', node: '<card id>', name: 'Alarm'},
    run: (draft, args: {level?: string; behavior: string; node: string; variable?: string; name?: string; with?: {behavior: string; node: string}}) => {
        const project = levelOf(draft, args.level),
            document = mountDefinition(project, args.behavior)?.document;
        if (!document) throw notFound('Behavior ' + args.behavior + ' (read catalog/behaviors)', 'behavior');
        if (!levelDeclaration(document, args.node))
            throw new CommandFailure('FAILED', 'Card ' + args.node + ' is not a level-variable card with a value type', 'node');
        if ([args.variable, args.name, args.with].filter(value => value !== undefined).length !== 1)
            throw new CommandFailure('BAD_ARGS', 'Give exactly one of variable, name or with', 'variable');
        let choice: LevelVariableChoice;
        if (args.variable !== undefined) {
            if (!(project.variables ?? []).some(row => row.scope === 'level' && row.id === args.variable))
                throw notFound('Level variable ' + args.variable + ' (read level/variables)', 'variable');
            choice = {id: args.variable};
        } else if (args.name !== undefined) {
            if (!args.name.trim()) throw new CommandFailure('BAD_ARGS', 'name is empty', 'name');
            choice = {name: args.name.trim()};
        } else {
            const other = mountDefinition(project, args.with!.behavior)?.document;
            if (!other) throw notFound('Behavior ' + args.with!.behavior + ' (read catalog/behaviors)', 'with');
            const binding = {behavior: other.id, node: args.with!.node};
            if (!levelVariableOf(project, binding))
                throw new CommandFailure('FAILED', 'Card ' + binding.node + ' of that behavior is not registered to a level variable', 'with');
            choice = {with: binding};
        }
        try {
            const row = bindBehaviorDeclaration(project, document.id, args.node, choice);
            return {variable: row.id, name: row.name};
        } catch (error) {
            throw new CommandFailure('FAILED', errorMessage(error), 'variable');
        }
    }
};

const behaviorReplaceObject: MapCommand = {
    id: 'behavior.replaceObject',
    workshop: 'map',
    summary:
        "Move every reference to one object in this level's behaviors (card settings and inputs, attachment inputs, attached behaviors) to another object of the same kind, e.g. after the first was deleted. The delete commands take replaceWith for the same change.",
    params: z.strictObject({
        level: levelParam,
        from: z.string().describe('Object id the references point to now (it may already be deleted)'),
        to: z.string().describe('Object id of the same kind that takes them over')
    }),
    example: {from: '<old object id>', to: '<new object id>'},
    run: (draft, args: {level?: string; from: string; to: string}) => {
        const project = levelOf(draft, args.level);
        if (!objectReferenceImpact(project, new Set([args.from])).length) throw notFound('References to ' + args.from, 'from');
        try {
            focusObject(draft, args.level, replaceObjectReferences(project, args.from, args.to));
        } catch (error) {
            throw new CommandFailure('FAILED', errorMessage(error), 'to');
        }
    }
};

export const behaviorMountCommands: readonly MapCommand[] = [
    behaviorCreate,
    behaviorMount,
    behaviorMountValue,
    behaviorUnmount,
    behaviorReplace,
    behaviorRemove,
    behaviorBindVariable,
    behaviorReplaceObject
];
