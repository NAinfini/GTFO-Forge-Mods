import {forgeEngineLimits} from './generated/wire.ts';
import type {CapabilityDefinition, CapabilityGraphContract, JsonValue} from './contracts.ts';
import type {ForgeEngineManifest} from './runtime-contracts.ts';
import {assertForgeJson, isRecord, errorMessage} from './json.ts';
import {
    readGraphDocument,
    graphDocumentRegistry,
    pinGraphBindings,
    compatibleBehaviorInputTargets,
    writeBehaviorInputValue,
    type BehaviorInputTarget,
    type GraphDocument
} from './graph-document.ts';
import {validateForgeAuthoringGraph, collectForgeAuthoringGraphIssues, forgeGraphIssueCodes, ForgeGraphValidationError} from './graph.ts';
import {
    deriveCapabilityStatus,
    portAcceptsLiteral,
    requireGraphNodePlacement,
    resolveGraphContract,
    validateGraphParameters,
    validatePortLiteral
} from './graph-schema.ts';
import {getLanguage, hasMessage, localized, t} from '../shared/i18n/i18n.ts';
import type {CatalogEntry, CatalogText} from './lib/catalog-entry.ts';
import {languages, defaultLanguage} from '../shared/i18n/languages.ts';
import {resolveTemplateSource, templateDocumentLanguage as documentLanguage, type LanguageText, type LanguageTexts} from './template-text.ts';
import {ForgeRegistry} from './registry.ts';
import {compileForgeEnginePlan, validateForgeEnginePlan} from './runtime-compiler.ts';
import {authoringLevelAttachments} from './runtime-schema.ts';
import {requireRuntime, runtimeFields, runtimeText} from './runtime-fields.ts';
import {forgeVariableDeclarationIds} from './variable-lowering.ts';
import {mapObjectCategories, type MapObjectCategory} from './map-object-address.ts';
import {formatVersion} from './forge-version.ts';

/** 官方模板库：`catalog/templates/<id>.json` 是唯一来源，一份模板 = 一份普通行为文档（沿用
 *  `GraphDocument`，不另造图格式）+ 作者要读的元数据。模板不是第二种图，新建模板只是把这
 *  份文档复制成工程里的普通行为文档，之后它和手写的行为走同一条编辑、校验、编译、导出路径。
 *
 *  元数据只声明作者要动的那些值（`parameters`）：每一项指向图里一个真实存在的节点上的
 *  graph 参数或字面量输入端口，并写出文档里当前的值。校验要求两者逐字相等，所以这份说明
 *  永远不会和文档本身说的不一样。哪些节点运行时还没实现不写进文件——那是从发布集登记
 *  派生的状态，`validateForgeTemplate` 报出来，编辑器据此显示。 */

const forgeTemplateFormat = 'gtfo-forge-template';
export const forgeTemplateGroups = ['vanilla-play', 'gear-play', 'new-play'] as const;
type ForgeTemplateGroup = (typeof forgeTemplateGroups)[number];
const TEMPLATE_ID = /^t-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PARAMETER_ID = /^[a-z][a-z0-9_]*$/;
const templateProviderId = 'forge.template';
const value = (input: unknown): string => JSON.stringify(input);
/** 模板说明是给作者读的一段话，比 `runtimeText` 的 256 字符上限长，仍然拒绝控制字符。 */
function templateText(input: unknown, path: string): asserts input is string {
    requireRuntime(
        typeof input === 'string' && input.trim() === input && input.length > 0 && input.length <= 2000 && !/[\u0000-\u001f\u007f]/.test(input),
        'Invalid template text: ' + path
    );
}
/** 接线说明是分段的散文，段与段之间用换行分开：换行允许，其余控制字符照旧拒绝。 */
function templateNotes(input: unknown, path: string): asserts input is string {
    requireRuntime(
        typeof input === 'string' && input.trim() === input && input.length > 0 && input.length <= 2000 && !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(input),
        'Invalid template notes: ' + path
    );
}

/** 一个作者要填的输入：作者只填一次，值落进 `targets` 列出的每一处（节点上的 graph 参数、字面量输入端口，或入口卡触发选项里的概率）。
 *  第一处存作者写的值，其余各处的类型必须和它一致；这份列表就是放下后行为文档里那一空的落点，模板文档自己不另写。 */
interface ForgeTemplateParameter {
    id: string;
    label: LanguageText;
    targets: BehaviorInputTarget[];
    /** 文档里当前的值（文档语言那一份）。校验要求两者逐字相等。 */
    value?: JsonValue;
    /** 各语言读者新建时得到的默认值；只有承载散文的输入才有，缺的语言读文档语言那一份。 */
    values?: Readonly<Record<string, JsonValue>>;
    /** A tuning value with a working default: the mount row keeps it behind its ⓘ. */
    advanced?: true;
    /** The kinds of map object the picker lists, for a parameter that names one; absent means every kind the card can name. */
    accepts?: MapObjectCategory[];
}
export interface ForgeTemplate {
    format: typeof forgeTemplateFormat;
    schemaVersion: typeof formatVersion;
    id: string;
    group: ForgeTemplateGroup;
    label: LanguageText;
    description: LanguageText;
    /** 接线说明：模板卡上「已接好的线路」那一段，也是新建出来的行为文档的备注。 */
    notes: LanguageText;
    parameters: ForgeTemplateParameter[];
    /** 机关的部件：选择列表不显示（`pickableTemplates`），校验、编译和普通模板一样。 */
    part?: true;
    document: GraphDocument;
}
/** 校验需要的目录行：节点的 canonical id、类别和作者契约形状。 */
export interface ForgeTemplateCatalogRow {
    id: string;
    category: CapabilityDefinition['kind'];
    graph: CapabilityGraphContract;
}
interface ForgeTemplateReport {
    id: string;
    group: ForgeTemplateGroup;
    nodes: number;
    parameters: number;
    /** 模板用到、而发布集没有实现绑定的能力。派生值，从不写进模板文件。 */
    runtimeUnimplemented: string[];
}

export function readForgeTemplate(input: unknown): ForgeTemplate {
    assertForgeJson(input, 'template');
    runtimeFields(input, ['format', 'schemaVersion', 'id', 'group', 'label', 'description', 'notes', 'parameters', 'document'], 'template', ['part']);
    requireRuntime(input.part === undefined || input.part === true, 'Invalid template part flag');
    requireRuntime(input.format === forgeTemplateFormat && input.schemaVersion === formatVersion, 'Unsupported template format');
    runtimeText(input.id, 'template.id');
    requireRuntime(TEMPLATE_ID.test(input.id), 'Invalid template id: ' + input.id);
    requireRuntime(
        typeof input.group === 'string' && (forgeTemplateGroups as readonly string[]).includes(input.group),
        'Unknown template group: ' + String(input.group)
    );
    const label = languageTexts(input.label, 'template.label', runtimeText),
        description = languageTexts(input.description, 'template.description', templateText),
        notes = languageTexts(input.notes, 'template.notes', templateNotes);
    requireRuntime(Array.isArray(input.parameters) && input.parameters.length <= 32, 'Invalid template parameters');
    const ids = new Set<string>(),
        parameters: ForgeTemplateParameter[] = [];
    for (const [index, row] of input.parameters.entries()) {
        const at = `template.parameters[${index}]`;
        runtimeFields(row, ['id', 'label', 'targets'], at, ['value', 'values', 'advanced', 'accepts']);
        requireRuntime(
            row.accepts === undefined ||
                (Array.isArray(row.accepts) && row.accepts.length > 0 && row.accepts.every(kind => (mapObjectCategories as readonly unknown[]).includes(kind))),
            'Invalid template parameter accepts: ' + row.id
        );
        requireRuntime(row.advanced === undefined || row.advanced === true, 'Invalid template parameter flag: ' + row.id);
        runtimeText(row.id, at + '.id');
        requireRuntime(PARAMETER_ID.test(row.id) && !ids.has(row.id), 'Duplicate or invalid template parameter: ' + row.id);
        ids.add(row.id);
        const parameterLabel = languageTexts(row.label, at + '.label', runtimeText);
        requireRuntime(Array.isArray(row.targets) && row.targets.length > 0, 'Invalid template parameter targets: ' + row.id);
        // 落点的形状、可填性、类型一致和值相等由行为文档的同一份读取检查（下面 readGraphDocument 读 inputs）。
        const targets = (row.targets as unknown[]).map((target, place) => {
            runtimeFields(target, ['node', 'kind', 'name'], `${at}.targets[${place}]`, ['transform']);
            return {...target} as unknown as BehaviorInputTarget;
        });
        if (row.value !== undefined) assertForgeJson(row.value, at + '.value');
        // 各语言的默认值只在那里写一句话时才有；写错形状的值在目录校验里被拒。
        if (row.values !== undefined) {
            requireRuntime(isRecord(row.values), 'Invalid template parameter values: ' + row.id);
            for (const word of Object.values(row.values as Record<string, JsonValue>)) assertForgeJson(word, at + '.values');
        }
        parameters.push({
            id: row.id,
            label: parameterLabel,
            targets,
            ...(row.value === undefined ? {} : {value: structuredClone(row.value) as JsonValue}),
            ...(row.values === undefined ? {} : {values: structuredClone(row.values) as Record<string, JsonValue>}),
            ...(row.advanced ? {advanced: true as const} : {}),
            ...(row.accepts ? {accepts: [...row.accepts] as MapObjectCategory[]} : {})
        });
    }
    // 模板文档不带自己的名字与备注：它们是元数据里文档语言那一份，文档正文只带图。
    const shipped = input.document;
    requireRuntime(isRecord(shipped), 'Invalid template document');
    const raw = shipped as {name?: unknown; layout?: unknown};
    requireRuntime(!Object.hasOwn(raw, 'name'), 'Template document carries its own name; declare a label instead');
    requireRuntime(isRecord(raw.layout) && !Object.hasOwn(raw.layout, 'notes'), 'Template document carries its own notes; declare notes instead');
    requireRuntime(!Object.hasOwn(raw, 'inputs'), 'Template document carries its own inputs; declare parameter targets instead');
    const bare = readGraphDocument({...raw, name: label[documentLanguage], layout: {...(raw.layout as object), notes: notes[documentLanguage]}});
    requireRuntime(bare.id === input.id, 'Template document does not carry the template id: ' + input.id);
    // 一个值填进几处时，几处必须是同一种值：不一致就指到这份模板的这一项，而不是只报行为文档的一空。
    for (const parameter of parameters)
        for (const [place, target] of parameter.targets.entries()) {
            requireRuntime(
                bare.graph.nodes.some(node => node.id === target.node),
                `Template ${input.id} parameter ${parameter.id} names a missing card: ${target.node}`
            );
            if (place > 0)
                requireRuntime(
                    compatibleBehaviorInputTargets(bare, parameter.targets[0], target),
                    `Template ${input.id} parameter ${parameter.id} fills fields of different types: ${parameter.targets[0].node}.${parameter.targets[0].name} and ${target.node}.${target.name}`
                );
        }
    // 每一项就是放下后行为文档里的一空：模板文档读进来时就带上，和放下后、机关展开时走同一份落点。
    const document = readGraphDocument({
        ...bare,
        ...(parameters.length && {
            inputs: parameters.map(parameter => ({
                id: parameter.id,
                template: input.id as string,
                targets: parameter.targets.map(target => ({...target})),
                ...(parameter.advanced ? {advanced: true as const} : {}),
                ...(parameter.accepts ? {accepts: [...parameter.accepts]} : {})
            }))
        })
    });
    return {
        format: forgeTemplateFormat,
        schemaVersion: formatVersion,
        id: input.id,
        group: input.group as ForgeTemplateGroup,
        label,
        description,
        notes,
        parameters,
        ...(input.part ? {part: true as const} : {}),
        document
    };
}
/** A template file with its words from the locale files: the shape every reader of the shipped catalog starts from. */
export const readShippedTemplate = (source: unknown, texts: LanguageTexts): ForgeTemplate => readForgeTemplate(resolveTemplateSource(source, texts));
/** One text per language: every language the catalog knows may be present, the default language and the document language must be. */
function languageTexts(input: unknown, path: string, check: (value: unknown, path: string) => void): LanguageText {
    requireRuntime(isRecord(input), 'Invalid template text: ' + path);
    const rows = Object.entries(input as Record<string, unknown>);
    for (const [code, text] of rows) {
        requireRuntime(
            languages.some(row => row.code === code),
            'Unknown template language: ' + path + '.' + code
        );
        check(text, path + '.' + code);
    }
    for (const code of [defaultLanguage, documentLanguage])
        requireRuntime(typeof (input as Record<string, unknown>)[code] === 'string', 'Missing template text: ' + path + '.' + code);
    return Object.fromEntries(rows) as LanguageText;
}
/** 合成登记：模板文档是绑定无关的（和动手示例一样，选哪个绑定是安装者的事），所以要证明
 *  “图能编译”就得给每个用到的能力一份登记。形状逐字取自目录行，结果行也一样：登记的行就是
 *  目录那一行，`target` 列是它自己接收者输入的完整身份（§3.2 结果行），这里不再另写一份共享列，
 *  否则模板校验注册的形状会和真实模块注册的形状不一致。 */
function templateRegistrations(document: GraphDocument, catalog: ReadonlyMap<string, ForgeTemplateCatalogRow>) {
    const authored = new Map(document.graph.nodes.map(node => [node.capabilityId, node.capabilityVersion])),
        capabilities: CapabilityDefinition[] = [];
    for (const [id, version] of authored) {
        const row = catalog.get(id);
        requireRuntime(row, 'Unknown catalog capability: ' + id);
        capabilities.push({id, owner: templateProviderId, kind: row.category, label: id, version, parameters: {}, graph: structuredClone(row.graph)});
    }
    const bindings = capabilities.map(row => ({
        id: `${templateProviderId}.${row.id.split('.').slice(1).join('_')}`,
        capabilityId: row.id,
        providerId: templateProviderId,
        handler: 'template.' + row.id.split('.').at(-1),
        status: 'implemented' as const,
        dependencies: [],
        requires: [],
        role: row.graph!.execution === 'query' ? ('observe' as const) : row.graph!.execution === 'pure' ? ('evaluate' as const) : ('execute' as const)
    }));
    const manifest: ForgeEngineManifest = {
        schemaVersion: formatVersion,
        runtime: {id: 'forge.runtime', version: '1.0.0', apiVersion: '1.0.0', gameBuild: 'template-check-only'},
        registry: {providers: [{id: templateProviderId, kind: 'native', version: '1.0.0', dependencies: []}], capabilities, bindings},
        bindingSupport: bindings.map(binding => ({
            bindingId: binding.id,
            verification: 'implementation-only' as const,
            requiredPermissions: [binding.capabilityId]
        })),
        limits: {...forgeEngineLimits}
    };
    const byCapability = new Map(bindings.map(binding => [binding.capabilityId, binding.id]));
    const graph = {...document.graph, nodes: document.graph.nodes.map(node => ({...node, bindingId: byCapability.get(node.capabilityId)!}))};
    return {graph, manifest, registry: new ForgeRegistry({providers: manifest.registry.providers, capabilities, bindings})};
}
/** 模板降到的执行计划：和玩家图走同一个编译器、同一份运行时计划校验。 */
function compileForgeTemplateDocument(document: GraphDocument, catalog: ReadonlyMap<string, ForgeTemplateCatalogRow>) {
    const {graph, manifest, registry} = templateRegistrations(document, catalog);
    validateForgeAuthoringGraph(graph, registry);
    const planId = 'forge.template.' + document.id;
    const {plan} = compileForgeEnginePlan(graph, manifest, {
        planId,
        resource: {id: document.id, revision: 'sha256:forge-template-check'},
        limits: document.limits,
        attachments: authoringLevelAttachments(planId)
    });
    validateForgeEnginePlan(plan, manifest);
    return plan;
}

/** 每条作者输入都必须落在真实节点上：graph 参数要存在且已写在节点里，输入端口要能收字面量
 *  且文档里确实填了，而且两边的值逐字相等。英文默认值也在这里过一遍同一个校验器：一对只补了
 *  中文、英文侧类型不对的值，在目录校验里就被拒，而不是等英文读者新建时才炸。只看第一处落点：
 *  其余各处与它类型一致、值相等，读模板时已经查过。 */
function checkParameters(document: GraphDocument, catalog: ReadonlyMap<string, ForgeTemplateCatalogRow>, parameters: readonly ForgeTemplateParameter[]): void {
    const nodes = new Map(document.graph.nodes.map(node => [node.id, node]));
    for (const parameter of parameters) {
        const target = parameter.targets[0];
        const node = nodes.get(target.node)!;
        const row = catalog.get(node.capabilityId)!;
        const resolved = resolveGraphContract(row.graph, node.parameters ?? {}, node.promotions ?? []);
        const shipped =
            target.kind === 'parameter' ? node.parameters?.[target.name] : target.kind === 'gate' ? node.gate?.probability : node.inputs?.[target.name];
        if (target.kind === 'gate') {
            requireRuntime(
                row.category === 'trigger' &&
                    typeof parameter.value === 'number' &&
                    parameter.value > 0 &&
                    parameter.value <= 1 &&
                    parameter.values === undefined,
                'A template chance must be a trigger entry probability above 0 up to 1: ' + parameter.id
            );
            requireRuntime(shipped === parameter.value, 'Template parameter does not match the document: ' + parameter.id);
            continue;
        }
        if (parameter.value === undefined) {
            const field =
                target.kind === 'parameter' ? resolved.parameters.find(row => row.id === target.name) : resolved.inputs.find(row => row.id === target.name);
            requireRuntime(
                (field?.type === 'resource' || field?.type === 'object-address') && parameter.values === undefined && shipped === undefined,
                'Only an unchosen resource or object address may omit a template default: ' + parameter.id
            );
            continue;
        }
        // Every language's default goes through the same validator.
        for (const written of [parameter.value, ...Object.values(parameter.values ?? {})]) {
            if (target.kind === 'parameter') {
                const spec = resolved.parameters.filter(p => p.id === target.name);
                requireRuntime(spec.length, 'Template parameter names a missing graph parameter: ' + parameter.id);
                validateGraphParameters({[target.name]: written}, spec, 'template.' + parameter.id + '.values', node.promotions ?? []);
            } else {
                const port = resolved.inputs.find(p => p.id === target.name);
                requireRuntime(port, 'Template parameter names a missing input port: ' + parameter.id);
                requireRuntime(portAcceptsLiteral(port!), 'Template parameter is not a literal input an author fills: ' + parameter.id);
                validatePortLiteral(written, port!, 'template.' + parameter.id + '.values');
            }
        }
        requireRuntime(shipped !== undefined, 'Template parameter is not set in the document: ' + parameter.id);
        requireRuntime(value(shipped) === value(parameter.value), 'Template parameter does not match the document: ' + parameter.id);
    }
}
/** 模板用到、而登记里没有实现绑定的能力。派生值：编辑器按默认发布集问同一个问题，检查按
 *  `catalog/forge-release/runtime-manifest.json` 问，两边永远读到同一份登记状态。 */
function templateRuntimeGaps(document: GraphDocument, runtime?: ForgeEngineManifest): string[] {
    const registry = graphDocumentRegistry(runtime ? {...document, manifest: runtime} : document);
    // 声明行在导出时就被降解成 plan 的变量表，运行时根本不派发，所以它们永远不会有绑定。
    // 把它们算进缺口，等于要求一个不存在的实现，模板会一直挂着修不掉的假缺口。
    const declarations = new Set<string>(forgeVariableDeclarationIds);
    return [...new Set(document.graph.nodes.map(node => node.capabilityId))]
        .filter(id => !declarations.has(id))
        .filter(id => deriveCapabilityStatus(registry.listBindings(id)) !== 'bound-implemented')
        .sort((a, b) => a.localeCompare(b, 'en'));
}
export function validateForgeTemplate(
    template: ForgeTemplate,
    catalog: ReadonlyMap<string, ForgeTemplateCatalogRow>,
    runtime?: ForgeEngineManifest
): ForgeTemplateReport {
    const graph = template.document.graph;
    for (const node of graph.nodes) {
        const row = catalog.get(node.capabilityId);
        requireRuntime(row, 'Unknown catalog capability: ' + node.id + ' → ' + node.capabilityId);
        // The same placement rule the graph validators and the compiler apply, asked with the
        // catalog's own kind: a template is a document like any other and gets no private rule.
        requireGraphNodePlacement(row!.category, row!.graph, graph.authority, graph.domain, node.id + ' (' + node.capabilityId + ')');
    }
    checkParameters(template.document, catalog, template.parameters);
    // Only the exposed, unchosen resource or object-address fields may be unfinished. All other authoring checks still
    // run; the bound document passes the full compiler at mount/export and in the exported trunk fixture.
    const unchosen = template.parameters.filter(parameter => parameter.value === undefined);
    if (!unchosen.length) compileForgeTemplateDocument(template.document, catalog);
    else {
        const targets = unchosen.flatMap(parameter => parameter.targets);
        const {graph, registry} = templateRegistrations(template.document, catalog);
        // The address a mount fills is what names the kind of the object: until then a wire from that selector has no kind to compare.
        const unbound = targets.filter(target => target.kind === 'parameter' && target.name === 'address').map(target => target.node + '.');
        const failures = collectForgeAuthoringGraphIssues(graph, registry)
            .filter(issue => !(issue.code === forgeGraphIssueCodes.edgeIncompatible && unbound.some(from => String(issue.params.from).startsWith(from))))
            .filter(
                issue =>
                    !targets.some(
                        target =>
                            target.node === issue.node &&
                            (target.kind === 'parameter'
                                ? issue.code === forgeGraphIssueCodes.parameterMissing && target.name === issue.parameter
                                : issue.code === forgeGraphIssueCodes.inputRequired && target.name === issue.port?.id)
                    )
            );
        if (failures.length) throw new ForgeGraphValidationError(failures);
    }
    return {
        id: template.id,
        group: template.group,
        nodes: graph.nodes.length,
        parameters: template.parameters.length,
        runtimeUnimplemented: templateRuntimeGaps(template.document, runtime)
    };
}
/** 一份模板没通过校验：id 与原因。目录级校验逐文件收集全部失败后一起报（裁定 143.12），所以
 *  这里返回失败行而不是抛出，调用方一次能拿到所有需要修的文件。 */
interface ForgeTemplateFailure {
    id: string;
    message: string;
}
export function validateForgeTemplates(
    rows: readonly unknown[],
    catalog: ReadonlyMap<string, ForgeTemplateCatalogRow>,
    texts: LanguageTexts,
    runtime?: ForgeEngineManifest
): {reports: ForgeTemplateReport[]; failures: ForgeTemplateFailure[]} {
    const ids = new Set<string>(),
        reports: ForgeTemplateReport[] = [],
        failures: ForgeTemplateFailure[] = [];
    for (const row of rows) {
        // 文件名就是 id，所以第一层读取失败时还拿不到 id：用文件名占位报出来，其余继续校验。
        const id = typeof (row as {id?: unknown})?.id === 'string' ? (row as {id: string}).id : '(unnamed)';
        if (ids.has(id)) {
            failures.push({id, message: 'Duplicate template id: ' + id});
            continue;
        }
        ids.add(id);
        try {
            const template = readShippedTemplate(row, texts);
            reports.push(validateForgeTemplate(template, catalog, runtime));
        } catch (error) {
            failures.push({id, message: errorMessage(error)});
        }
    }
    return {reports: reports.sort((a, b) => a.id.localeCompare(b.id, 'en')), failures: failures.sort((a, b) => a.id.localeCompare(b.id, 'en'))};
}
/** A template's words in the reader's language; a language the template has not been translated into reads the default language. */
export const templateCopy = (text: LanguageText, language: string = getLanguage()): string => localized(text, language);

/** A template copy keeps its name source; editable notes and fields use the creation language. */
export function instantiateForgeTemplate(template: ForgeTemplate, id: string, language: string = getLanguage()): GraphDocument {
    runtimeText(id, 'behavior.id');
    const document = readGraphDocument({
        ...structuredClone(template.document),
        id,
        name: '',
        nameSource: {kind: 'template', id: template.id},
        layout: {...template.document.layout, notes: templateCopy(template.notes, language)}
    });
    // 变量名和消息名里的 `{instance}` 换成这一份自己的短号：同一关放两份，名字各不相同，不会共用变量，也不会收到对方的消息。
    const instance = id.replace(/[^a-z0-9]/gi, '').slice(0, 6);
    for (const node of document.graph.nodes)
        for (const field of ['name', 'message']) {
            const text = node.parameters?.[field];
            if (typeof text === 'string' && text.includes('{instance}'))
                node.parameters = {...node.parameters, [field]: text.replaceAll('{instance}', instance)};
        }
    for (const parameter of template.parameters) {
        if (parameter.value === undefined) continue;
        const written = structuredClone(
            parameter.values ? (localized(parameter.values as Readonly<Record<string, string>>, language) ?? parameter.value) : parameter.value
        );
        // 一个输入填进几张卡时，每张卡都写这一种语言的值（和作者在检查器里改这一空是同一个写法）。
        writeBehaviorInputValue(document, parameter.targets[0], written);
    }
    // 文档里的空就是模板读进来时带的那些（名字跟着模板走，显示时按读者的语言读模板里同 id 参数的名字）。
    // 模板文件是绑定无关的；落进工程时按放卡的同一条规则钉模组支持，和手放的卡走同一条导出路径。
    return pinGraphBindings(document);
}
/** 编辑器列表：按分组给出模板，组内按 id 固定排序，顺序不随文件读取顺序变化。 */
export function forgeTemplatesByGroup(templates: readonly ForgeTemplate[]): {group: ForgeTemplateGroup; templates: ForgeTemplate[]}[] {
    return forgeTemplateGroups
        .map(group => ({group, templates: templates.filter(row => row.group === group).sort((a, b) => a.id.localeCompare(b.id, 'en'))}))
        .filter(row => row.templates.length > 0);
}

const bilingual = (text: LanguageText): CatalogText => ({zh: templateCopy(text, 'zh'), en: templateCopy(text, 'en')});
/** 标签 `accepts:<地图对象种类>` 的显示名：放置面板的对象种类叫法（`mapLevelObjects.category.*`）。 */
export function acceptsTagNames(categories: Iterable<string>): Map<string, CatalogText> {
    const names = new Map<string, CatalogText>();
    for (const category of categories) {
        const key = 'mapLevelObjects.category.' + category;
        if (hasMessage(key, 'zh') && hasMessage(key, 'en')) names.set('accepts:' + category, {zh: t(key, {}, 'zh'), en: t(key, {}, 'en')});
    }
    return names;
}
/** 内容库的官方行为模板（`behavior_create` 的 `template`）：名字、说明、接线说明和要填的值；值收的地图对象种类写成 `accepts:` 标签，
 *  分组写成 `template:<分组>`（名字读 `logic.templateGroup.*`）。机关的部件不列（选择列表也不列）。 */
export function templateCatalogEntries(templates: readonly ForgeTemplate[]): {entries: CatalogEntry[]; tagNames: Map<string, CatalogText>} {
    const shown = templates.filter(row => !row.part),
        tagNames = acceptsTagNames(new Set(shown.flatMap(row => row.parameters.flatMap(parameter => parameter.accepts ?? []))));
    for (const group of forgeTemplateGroups)
        tagNames.set('template:' + group, {zh: t('logic.templateGroup.' + group, {}, 'zh'), en: t('logic.templateGroup.' + group, {}, 'en')});
    const entries = shown.map(row => ({
        kind: 'templates',
        id: row.id,
        name: bilingual(row.label),
        summary: bilingual(row.description),
        tags: ['template:' + row.group, ...new Set(row.parameters.flatMap(parameter => (parameter.accepts ?? []).map(category => 'accepts:' + category)))],
        facts: {
            notes: bilingual(row.notes),
            values: row.parameters.map(parameter => ({
                id: parameter.id,
                name: bilingual(parameter.label),
                ...(parameter.accepts ? {accepts: parameter.accepts} : {}),
                ...(parameter.value === undefined ? {} : {default: parameter.value}),
                ...(parameter.advanced ? {advanced: true} : {})
            }))
        },
        use: 'behavior_create template (with values by id)'
    }));
    return {entries, tagNames};
}
