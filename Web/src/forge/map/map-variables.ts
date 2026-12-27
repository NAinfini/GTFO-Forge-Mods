import {deepCopyForgeJson, isFiniteNumber} from '../json.ts';
import {behaviorDisplayName} from '../behavior-name.ts';
import {replaceBehaviorDocument} from '../behavior-library.ts';
import {forgeEngineManifest} from '../runtime-manifest.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {JsonValue} from '../contracts.ts';
import type {GraphDocument} from '../graph-document.ts';
import {runtimeVariableResourceKinds} from '../runtime-schema.ts';
import {declaredPortType, forgeVariableCapabilityIds, isRegisteredVariableScope, variableHeaderTypes, variableInitialDefaults} from '../variable-lowering.ts';
import type {ForgeBehaviorSource} from './map-forge-plans.ts';
import type {MapProject} from './map-types.ts';
import type {ForgeLevelVariableBinding} from '../runtime-contracts.ts';
import {mapControlChoices} from './map-fields.ts';
import {dropMountInputs, mountDefinition, mountedDocument} from './map-mounts.ts';

// 变量声明层：工程里只有声明，没有值（值属于运行时）。作用域决定生命周期，所以工程里不写
// 第二份 lifetime 字段——作用域与生命周期是两个说法同一个事实，写两遍就会分叉。声明与模组
// nl-vars 的同名计划字段（id / scope / type / initial）逐字对齐，网站只做作者侧来源。

export const variableScopes = ['level', 'player', 'weapon', 'object', 'enemy', 'module'] as const;
export type VariableScope = (typeof variableScopes)[number];
export type VariableResourceKind = (typeof runtimeVariableResourceKinds)[number];
const resourceTypes = runtimeVariableResourceKinds.map(kind => `resource:${kind}` as const);
export const variableValueTypes = ['number', 'flag', 'text', 'entity', 'handle', 'handle:sound', 'handle:effect:entity_life', ...resourceTypes] as const;
export type VariableValueType = (typeof variableValueTypes)[number];
/** A chosen enemy, weapon or tool is declared by its kind and starts as one reference of that kind, or unchosen. */
export type VariableInitial = number | boolean | string | {id: string; revision: string} | null;
export const variableResourceKind = (type: VariableValueType | null): VariableResourceKind | null =>
    runtimeVariableResourceKinds.find(kind => type === 'resource:' + kind) ?? null;

/** 每个作用域的生命周期由运行时的作用域表决定；这里只把它写成一句话，供校验与作者界面引用。 */
export const variableScopeLifetimes: Readonly<Record<VariableScope, 'checkpoint' | 'session' | 'life' | 'mount'>> = Object.freeze({
    level: 'checkpoint',
    player: 'life',
    weapon: 'life',
    object: 'checkpoint',
    enemy: 'life',
    module: 'mount'
});
/** `owner` 只有 object/enemy 两个作用域需要：object 指向具名对象 id，enemy 指向官方敌人类型
 *  （`EnemyDataBlock.persistentID` 的十进制文本，与 `enemy-type` 挂载同一种拼写）。 */
export interface MapVariable {
    id: string;
    name: string;
    scope: VariableScope;
    type: VariableValueType;
    initial: VariableInitial;
    owner?: string;
    /** Explicit references to declaration cards. Names are presentation only. */
    bindings?: MapVariableBinding[];
}
export interface MapVariableBinding {
    behavior: string;
    node: string;
}
export const newLevelVariableId = () => `level.v${crypto.randomUUID().replaceAll('-', '')}`;
export const levelVariableBindingKey = (binding: MapVariableBinding): string => JSON.stringify([binding.behavior, binding.node]);
export const levelVariableUseBinding = (use: ReturnType<typeof levelGlobalUses>[number]): MapVariableBinding => ({
    behavior: use.document.id,
    node: use.declaration.node
});
export function levelVariableUsesBinding(row: MapVariable, binding: MapVariableBinding): boolean {
    return (row.bindings ?? []).some(value => value.behavior === binding.behavior && value.node === binding.node);
}
/** A captured room selection carries the registrations its retained behaviors use. Only a known
 * excluded document proves a binding is outside the selection: missing documents/cards and
 * unreviewed rows keep their repair state. A display name never establishes a dependency. */
export function retainLevelGlobalRegistration(
    row: MapVariable,
    sourceDefinitions: ReadonlySet<string>,
    retainedDefinitions: ReadonlySet<string>,
    explicitlyReferenced = false
): MapVariable | null {
    if (row.bindings === undefined) return {...row};
    const bindings = row.bindings
        .filter(binding => retainedDefinitions.has(binding.behavior) || !sourceDefinitions.has(binding.behavior))
        .map(binding => ({...binding}));
    return bindings.length || explicitlyReferenced ? {...row, bindings} : null;
}

export function variableNeedsOwner(scope: VariableScope): boolean {
    return scope === 'object' || scope === 'enemy';
}
/** 初值必须真的是这个类型的值：`null` 是「未设置」，`entity` 声明只能从空开始。 */
export function variableInitialMatches(type: VariableValueType, initial: unknown): boolean {
    if (initial === null) return true;
    if (type === 'number') return isFiniteNumber(initial);
    if (type === 'flag') return typeof initial === 'boolean';
    if (type === 'text') return typeof initial === 'string';
    if (variableResourceKind(type)) {
        const row = initial as {id?: unknown; revision?: unknown};
        return typeof initial === 'object' && !Array.isArray(initial) && typeof row.id === 'string' && row.id !== '' && typeof row.revision === 'string';
    }
    return false;
}
/** 声明进计划头部，读写的是一条不在计划里的名字：计划头部的 `variables[]` / `objects[]` 由编译期写出，
 *  而不是由某条声明节点的运行绑定写出——声明节点是纯作者侧节点，运行清单里没有它的行，也没有它的 binding。
 *  所以闸门问的是发行版能不能读那份头部：内核自己的变量模块（`store.read` / `store.write`）登记成
 *  implemented 时，头部的名字才有步骤认得出。模块没登记时明确拒绝导出并指名哪一条变量，而不是静默丢掉声明。 */
const variableModuleCapabilities = ['forge.variable.store.read', 'forge.variable.store.write'] as const;
function variableHeaderExportable(): boolean {
    return variableModuleCapabilities.every(capability =>
        forgeEngineManifest().registry.bindings.some(binding => binding.capabilityId === capability && binding.status === 'implemented')
    );
}
export function assertVariablesExportable(variables: readonly MapVariable[]): void {
    if (!variables.length || variableHeaderExportable()) return;
    throw Error(
        t('mapPackageUi.variableDeclareUnavailable', {capability: variableModuleCapabilities.join(' / '), variables: variables.map(row => row.name).join(', ')})
    );
}

// Registered level values own stable identities. A behavior declaration shares one only through
// a saved document/node reference; equal display names alone never create shared state.

export function levelGlobals(project: Pick<MapProject, 'variables'>): MapVariable[] {
    return (project.variables ?? []).filter(row => row.scope === 'level');
}
// The level values dialog and `levelVariable.*` change level values only through these three.
function checkLevelVariable(
    project: Pick<MapProject, 'variables'>,
    self: string | null,
    name: string,
    type: VariableValueType,
    initial: VariableInitial
): void {
    if (!name.trim()) throw Error(t('mapLevel.levelGlobalNameRequired'));
    if ((project.variables ?? []).some(row => row.id !== self && row.name === name)) throw Error(t('mapLevel.levelGlobalNameTaken'));
    if (!variableInitialMatches(type, initial)) throw Error(t('mapLevel.levelGlobalInitialType', {type}));
}
/** 新建一条关卡值：不给名字时按「全局值 N」取一个没用过的，不给类型时是从 0 开始的数字。返回新 id。 */
export function addLevelVariable(project: MapProject, spec: {name?: string; type?: VariableValueType; initial?: VariableInitial} = {}): string {
    const variables = project.variables ?? [];
    let name = spec.name;
    if (name === undefined) {
        let n = levelGlobals({variables}).length + 1;
        while (variables.some(row => row.name === t('mapLevel.levelGlobalDefaultName', {n}))) n++;
        name = t('mapLevel.levelGlobalDefaultName', {n});
    }
    const type = spec.type ?? 'number',
        initial = spec.initial !== undefined ? spec.initial : spec.type === undefined ? 0 : null;
    checkLevelVariable(project, null, name, type, initial);
    const id = newLevelVariableId();
    project.variables = [...variables, {id, name, scope: 'level', type, initial, bindings: []}];
    return id;
}
/** 改名、换类型（换类型时起始值回到未设置，除非同时给了新的）、改起始值。 */
export function editLevelVariable(project: MapProject, id: string, patch: {name?: string; type?: VariableValueType; initial?: VariableInitial}): MapVariable {
    const row = levelGlobals(project).find(entry => entry.id === id);
    if (!row) throw Error(t('mapLevel.levelGlobalMissing', {id}));
    const type = patch.type ?? row.type,
        initial = patch.initial !== undefined ? patch.initial : patch.type !== undefined && patch.type !== row.type ? null : row.initial;
    checkLevelVariable(project, id, patch.name ?? row.name, type, initial);
    const next: MapVariable = {...row, name: patch.name ?? row.name, type, initial};
    project.variables = project.variables.map(entry => (entry.id === id ? next : entry));
    return next;
}
/** 删一条关卡值；绑在它上面的声明卡回到各自的值。 */
export function removeLevelVariable(project: MapProject, id: string): void {
    if (!levelGlobals(project).some(entry => entry.id === id)) throw Error(t('mapLevel.levelGlobalMissing', {id}));
    project.variables = project.variables.filter(entry => entry.id !== id);
}
/** 没写初值的全局值从它类型的零值开始：写进计划的总是一个确定的值，几份行为才能一致。 */
export function levelGlobalInitial(row: Pick<MapVariable, 'type' | 'initial'>): JsonValue {
    return row.initial ?? variableInitialDefaults[declaredPortType(row.type)] ?? null;
}

/** 行为图里一条「本关卡」作用域的声明；`type` 为 null 表示还没选类型或类型不能做变量。 */
export interface LevelGlobalDeclaration {
    node: string;
    name: string;
    type: VariableValueType | null;
    initial: JsonValue;
}
function levelGlobalDeclarations(document: GraphDocument, scopes: readonly string[] = ['level']): LevelGlobalDeclaration[] {
    const rows: LevelGlobalDeclaration[] = [];
    for (const node of document.graph.nodes) {
        const {name, scope, value_type: portType} = node.parameters;
        if (node.capabilityId !== forgeVariableCapabilityIds.declare || !scopes.includes(String(scope))) continue;
        const header = typeof portType === 'string' ? variableHeaderTypes[portType] : undefined;
        const type = variableValueTypes.find(member => member === header) ?? null;
        rows.push({
            node: node.id,
            name: typeof name === 'string' && name.trim() ? name : t('mapLevel.levelGlobals'),
            type,
            initial: node.inputs?.initial ?? (typeof portType === 'string' ? variableInitialDefaults[portType] : undefined) ?? null
        });
    }
    return rows;
}
/** 本关行为库里每一条「本关卡」声明，连同它所在的行为。 */
export function levelGlobalUses(project: Pick<MapProject, 'behaviors'>): {document: GraphDocument; declaration: LevelGlobalDeclaration}[] {
    return (project.behaviors?.definitions ?? []).flatMap(row =>
        levelGlobalDeclarations(row.document).map(declaration => ({document: row.document, declaration}))
    );
}

const typeName = (type: VariableValueType | null) =>
    type ? mapControlChoices('map-level-globals.levelGlobalTypeLabel').find(row => row.value === type)!.label : t('mapShell.levelGlobalTypeUnset');

/** 一张「本关卡」声明卡要登记到的关卡变量：`{id}` 是已有的一条，`{name}` 用这个名字新建一条，
 *  `{with}` 是另一张卡此刻登记的那条（机关放下时，同一条变量的后几张卡跟第一张）。 */
export type LevelVariableChoice = {id: string} | {name: string} | {with: MapVariableBinding};
/** 这份行为里那张「本关卡」声明卡；不是这种卡（或还没选能做变量的类型）是 null。 */
export function levelDeclaration(document: GraphDocument, node: string): LevelGlobalDeclaration | null {
    return levelGlobalDeclarations(document).find(row => row.node === node) ?? null;
}
/** 本关已有、能接这张卡的关卡变量（同一种值）。 */
export function levelVariablesFor(project: Pick<MapProject, 'variables'>, type: VariableValueType): MapVariable[] {
    return levelGlobals(project).filter(row => row.type === type);
}
/** 这张卡此刻登记在哪条关卡变量上。 */
export const levelVariableOf = (project: Pick<MapProject, 'variables'>, binding: MapVariableBinding): MapVariable | undefined =>
    levelGlobals(project).find(row => levelVariableUsesBinding(row, binding));
/** 几张「本关卡」声明卡写了同一个名字、其中有没登记到关卡变量的：它们各自独立，作者多半以为共用。返回这些名字。 */
export function unregisteredSharedLevelNames(project: Pick<MapProject, 'variables' | 'behaviors'>): string[] {
    const byName = new Map<string, {count: number; loose: boolean}>();
    for (const use of levelGlobalUses(project)) {
        const name = use.declaration.name.trim();
        if (!name || !use.declaration.type) continue;
        const row = byName.get(name) ?? {count: 0, loose: false};
        byName.set(name, {count: row.count + 1, loose: row.loose || !levelVariableOf(project, levelVariableUseBinding(use))});
    }
    return [...byName].filter(([, row]) => row.count > 1 && row.loose).map(([name]) => name);
}
/** 不和已有关卡变量重名的名字：重名时在后面加「 (2)」「 (3)」…… */
export function freeLevelVariableName(project: Pick<MapProject, 'variables'>, wanted: string): string {
    const base = wanted.trim() || t('mapLevel.levelGlobals');
    let name = base,
        n = 2;
    while ((project.variables ?? []).some(row => row.name === name)) {
        const suffix = ` (${n++})`;
        name = base + suffix;
    }
    return name;
}
/** 把声明卡登记到一条关卡变量（改的是传进来的工程）：先从原来那条摘下，再加到选中的那条，或用新名字新建一条。
 *  返回登记到的那条；类型不合或那条不存在时抛出，不静默换一条。 */
export function bindLevelVariable(project: MapProject, binding: MapVariableBinding, type: VariableValueType, choice: LevelVariableChoice): MapVariable {
    const target =
        'id' in choice ? levelGlobals(project).find(row => row.id === choice.id) : 'with' in choice ? levelVariableOf(project, choice.with) : undefined;
    if (!('name' in choice) && (!target || target.type !== type))
        throw Error(
            t('map.levelGlobalTypeMismatch', {behavior: '', name: target?.name ?? '', expected: typeName(target?.type ?? null), actual: typeName(type)})
        );
    const key = levelVariableBindingKey(binding);
    project.variables = (project.variables ?? []).map(row =>
        row.bindings?.some(value => levelVariableBindingKey(value) === key)
            ? {...row, bindings: row.bindings.filter(value => levelVariableBindingKey(value) !== key)}
            : row
    );
    if (target) {
        const row = {...target, bindings: [...(project.variables.find(value => value.id === target.id)!.bindings ?? []), {...binding}]};
        project.variables = project.variables.map(value => (value.id === row.id ? row : value));
        return row;
    }
    const row: MapVariable = {
        id: newLevelVariableId(),
        name: freeLevelVariableName(project, (choice as {name: string}).name),
        scope: 'level',
        type,
        initial: null,
        bindings: [{...binding}]
    };
    project.variables = [...project.variables, row];
    return row;
}

/** 行为库里那份行为的一张「本关卡」声明卡登记到关卡变量（改的是传进来的工程）：卡上的名字跟着变成变量名
 *  （名字只是显示用），各处挂载单独给这个名字填的值随之作废。 */
export function bindBehaviorDeclaration(project: MapProject, documentId: string, node: string, choice: LevelVariableChoice): MapVariable {
    const document = project.behaviors?.definitions.find(row => row.document.id === documentId)?.document;
    const declaration = document && levelDeclaration(document, node);
    if (!document || !declaration?.type)
        throw Error(t('map.levelGlobalBindingMissing', {name: 'name' in choice ? choice.name : '', behavior: document ? behaviorDisplayName(document) : ''}));
    const row = bindLevelVariable(project, {behavior: documentId, node}, declaration.type, choice);
    const named = deepCopyForgeJson(document),
        card = named.graph.nodes.find(value => value.id === node)!;
    card.parameters = {...card.parameters, name: row.name};
    project.behaviors = replaceBehaviorDocument(project.behaviors!, named);
    const inputs = new Set(
        (document.inputs ?? [])
            .filter(input => input.targets.some(target => target.node === node && target.kind === 'parameter' && target.name === 'name'))
            .map(input => input.id)
    );
    project.mounts = dropMountInputs(project, documentId, id => inputs.has(id));
    return row;
}
/** 刚挂上的模板里每张「本关卡」声明卡默认登记到哪：`join` 时接到同名同种的已有变量（例如成对模板的另一半已经挂上），
 *  没有就用卡上的名字新建；`fresh` 时总是新建（成对模板一步挂两处，两半共用一条新的）。 */
export function templateVariableChoices(project: Pick<MapProject, 'variables'>, document: GraphDocument): Record<string, LevelVariableChoice> {
    return Object.fromEntries(
        levelGlobalDeclarations(document).flatMap(declaration => {
            if (!declaration.type) return [];
            const existing = levelVariablesFor(project, declaration.type).find(row => row.name === declaration.name);
            return [[declaration.node, existing ? {id: existing.id} : {name: declaration.name}]];
        })
    );
}

/** 一条关卡变量的初值，登记在它上面的每张卡、每份计划都用这一个。变量自己写了就用它的；没写（机关放下时新建的变量就是这样）
 *  取一张登记卡上的：先找初值是行为可填项的那张（机关的可填项，例如倒计时秒数，填的值在挂载上），没有就取第一张登记的；
 *  都读不到时是类型的零值。各卡写的初值不一样时不各取各的，否则同一个变量在几份计划里初值不同，游戏拒收。 */
export function levelVariableInitial(project: Pick<MapProject, 'behaviors' | 'mounts'>, row: MapVariable): JsonValue {
    if (row.initial != null) return row.initial;
    let first: JsonValue | undefined;
    for (const binding of row.bindings ?? []) {
        const mount = (project.mounts ?? []).find(value => mountDefinition(project, value.behavior)?.document.id === binding.behavior),
            stored = mount && mountDefinition(project, mount.behavior)!.document,
            declaration = stored && levelGlobalDeclarations(mountedDocument(stored, mount), [row.scope]).find(value => value.node === binding.node);
        if (!declaration) continue;
        if (stored.inputs?.some(input => input.targets.some(target => target.node === binding.node && target.kind === 'input' && target.name === 'initial')))
            return declaration.initial;
        first ??= declaration.initial;
    }
    return first ?? levelGlobalInitial(row);
}

/** Resolve explicit registration references before usage deduplication. Never alter the source graph. */
export function registeredLevelVariableBindings(
    project: Pick<MapProject, 'variables' | 'behaviors' | 'mounts'>,
    level: string,
    document: GraphDocument,
    packageIdentity?: string
): ForgeLevelVariableBinding[] {
    const result: ForgeLevelVariableBinding[] = [],
        seen = new Set<string>();
    for (const row of (project.variables ?? []).filter(row => isRegisteredVariableScope(row.scope)))
        for (const binding of row.bindings ?? []) {
            if (binding.behavior !== document.id) continue;
            if (!packageIdentity) throw Error(t('map.levelGlobalPackageRequired'));
            const declaration = levelGlobalDeclarations(document, [row.scope]).find(value => value.node === binding.node);
            if (!declaration) throw Error(t('map.levelGlobalBindingMissing', {name: row.name, behavior: behaviorDisplayName(document)}));
            if (seen.has(binding.node)) throw Error(t('map.levelGlobalBindingRepeated', {name: row.name, behavior: behaviorDisplayName(document)}));
            seen.add(binding.node);
            if (declaration.type !== row.type)
                throw Error(
                    t('map.levelGlobalTypeMismatch', {
                        behavior: behaviorDisplayName(document),
                        name: row.name,
                        expected: typeName(row.type),
                        actual: typeName(declaration.type)
                    })
                );
            result.push({node: binding.node, package: packageIdentity, level, id: row.id, type: row.type, initial: levelVariableInitial(project, row)});
        }
    return result.sort((a, b) => (a.node < b.node ? -1 : a.node > b.node ? 1 : 0));
}

/** Review saved registrations without interpreting labels as references or editing imported rows. The level check
 *  (a blocking problem) and the export gate read this one list; `variable` is the level variable the problem is about. */
export function levelGlobalRegistrationProblems(project: Pick<MapProject, 'variables' | 'behaviors'>): {variable: string; text: string}[] {
    const problems: {variable: string; text: string}[] = [],
        claimed = new Set<string>(),
        uses = levelGlobalUses(project);
    for (const row of levelGlobals(project)) {
        const add = (text: string) => void problems.push({variable: row.id, text});
        if (row.bindings === undefined) {
            add(t('map.levelGlobalBindingsRequired', {name: row.name}));
            continue;
        }
        for (const binding of row.bindings) {
            const key = levelVariableBindingKey(binding),
                use = uses.find(value => levelVariableBindingKey(levelVariableUseBinding(value)) === key);
            if (claimed.has(key))
                add(
                    t('map.levelGlobalBindingRepeated', {
                        name: row.name,
                        behavior: use ? behaviorDisplayName(use.document) : t('mapLevel.levelGlobalMissingBehavior')
                    })
                );
            claimed.add(key);
            if (!use) add(t('map.levelGlobalBindingMissing', {name: row.name, behavior: t('mapLevel.levelGlobalMissingBehavior')}));
            else if (use.declaration.type !== row.type)
                add(
                    t('map.levelGlobalTypeMismatch', {
                        behavior: behaviorDisplayName(use.document),
                        name: row.name,
                        expected: typeName(row.type),
                        actual: typeName(use.declaration.type)
                    })
                );
        }
    }
    return problems;
}

/** Check the same level registrations the mount collector resolved. Unregistered cards stay local. */
export function alignLevelGlobals(
    usage: Map<string, ForgeBehaviorSource>,
    levels: readonly {id: string; project: Pick<MapProject, 'variables' | 'behaviors' | 'mounts'>; packageIdentity?: string}[]
): string[] {
    const messages = levels.flatMap(level => levelGlobalRegistrationProblems(level.project).map(problem => problem.text));
    for (const source of usage.values())
        for (const binding of source.levelVariables ?? []) {
            const level = levels.find(value => value.id === binding.level),
                row = level && (level.project.variables ?? []).find(value => value.id === binding.id && isRegisteredVariableScope(value.scope));
            if (
                !row ||
                binding.package !== level!.packageIdentity ||
                !levelVariableUsesBinding(row, {behavior: source.document.id, node: binding.node}) ||
                row.type !== binding.type ||
                JSON.stringify(levelVariableInitial(level!.project, row)) !== JSON.stringify(binding.initial)
            )
                messages.push(
                    t('map.levelGlobalBindingMissing', {name: row?.name ?? t('mapLevel.levelGlobals'), behavior: behaviorDisplayName(source.document)})
                );
        }
    return messages;
}
