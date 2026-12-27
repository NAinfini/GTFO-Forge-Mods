import {resourceDomains, type ResourceDomain} from './generated/wire.ts';
import type {ResourceReference} from './resource-contracts.ts';
import {assertForgeJson, isImmutableForgeJson, isRecord, errorMessage, jsonEqual} from './json.ts';
import {derivedMemo, derivedProof} from './derived-memo.ts';
import {behaviorDisplayName} from './behavior-name.ts';
import {readBehaviorNameSource} from './behavior-name-source.ts';
import {
    assertExportableGraphDocument,
    developmentAttachments,
    graphDocumentDivergences,
    graphDocumentManifest,
    graphDocumentMaxBytes,
    graphDocumentRegistry,
    graphDocumentRevision,
    graphNodeCapabilityStatuses,
    readGraphDocument,
    staleBehaviorInputIssues,
    type GraphDocument
} from './graph-document.ts';
import {
    collectForgeAuthoringGraphIssues,
    ForgeGraphValidationError,
    forgeAuthoringGraphSemanticJson,
    forgeGraphIssueCodes,
    readForgeGraph,
    validateForgeAuthoringGraph,
    type ForgeGraphIssue
} from './graph.ts';
import {pendingChoices, pendingIssue, type PendingChoice} from './behavior-pending-inputs.ts';
import {capabilityStatusIsExportable, unavailableReason} from './graph-schema.ts';
import {compileForgeEnginePlan} from './runtime-compiler.ts';
import {authoringLevelAttachments} from './runtime-schema.ts';
import {requireRuntime, runtimeFields, runtimeText} from './runtime-fields.ts';
import {getLanguage, t} from '../shared/i18n/i18n.ts';
import {logicContractVersion, logicPrimitiveSeed} from './logic-primitives.ts';
import {forgeEngineManifest} from './runtime-manifest.ts';
import {resolveGraphObjectReferences, type GraphObjectContext} from './graph-object-context.ts';

// 行为库：宿主作品（地图、房间、敌人、武器）里挂的行为。库里只存行为文档本身，不存 revision——作者一边改一边
// 自动保存，写入是同步的不可变更新（`attachBehavior`、`replaceBehaviorDocument`、`removeBehavior`）。revision 只在
// 固化的那一刻按文档现算：导出、发布、放进 Rundown 时 `verifyBehaviorLibrary` 算出每份的 revision 并核对音频，
// 导出的行为使用表（`map-forge-plans.ts` 的 `createBehaviorUsage`）同样在建表时现算。

/** 库里的一份行为：文档本身，id 就是文档 id。 */
export interface BehaviorDefinition {
    document: GraphDocument;
}
/** 宿主上的一条挂载引用：`behavior` 是库里那份文档的 id。 */
/** 社区来的行为挂上时整份复制进库，署名在文档自己的 origin 上，之后和原作无关。 */
interface BehaviorReference {
    id: string;
    behavior: string;
}
export interface BehaviorLibrary {
    format: 'gtfo-forge-behavior-library';
    definitions: BehaviorDefinition[];
    references: BehaviorReference[];
}
/** 固化那一刻的一份行为：按文档算出的 revision。只在导出、发布、放进 Rundown 时用，不落盘。 */
interface LockedBehavior {
    reference: ResourceReference;
    document: GraphDocument;
}
export interface BehaviorInspection {
    graphValid: boolean;
    compilable: boolean;
    issues: {code: 'graph' | 'export' | 'runtime-plan'; detail: string; issue?: ForgeGraphIssue}[];
    /** Exposed inputs still empty in a work checked by itself: the level that mounts the work fills them, so they are guidance, not
     *  issues, and the runtime plan is compiled from the mounted document. Always empty when the document is `complete`. */
    pending: PendingChoice[];
    permissions?: readonly string[];
}
export const emptyBehaviorLibrary = (): BehaviorLibrary => ({format: 'gtfo-forge-behavior-library', definitions: [], references: []});

/** 行为份数，不是挂载数。 */
export const behaviorCount = (library: BehaviorLibrary | undefined): number => library?.definitions.length ?? 0;

export interface BehaviorDocumentReadContext {
    behaviorName: string;
    documentId?: string;
    definitionIndex: number;
    fieldPath: string;
    readReason: 'unknown-field' | 'missing-field' | 'unsupported-format' | 'invalid-format';
}
/** Adds author context to the existing strict reader's rejection. This never changes what it accepts. */
export class BehaviorDocumentReadError extends Error {
    readonly context: BehaviorDocumentReadContext;
    constructor(value: unknown, definitionIndex: number, cause: unknown) {
        const detail = errorMessage(cause);
        super(detail, {cause});
        this.name = 'BehaviorDocumentReadError';
        let behaviorName = '',
            documentId: string | undefined;
        if (isRecord(value)) {
            if (typeof value.id === 'string') documentId = value.id;
            if (typeof value.name === 'string' && value.name.trim()) behaviorName = value.name;
            if (!behaviorName)
                try {
                    // Display metadata only, read through the existing parsers. The failed document
                    // is never admitted, normalized or written back while deriving this label.
                    const nameSource = value.nameSource === undefined ? undefined : readBehaviorNameSource(value.nameSource);
                    const graph = readForgeGraph(value.graph),
                        layout = isRecord(value.layout) ? value.layout : undefined;
                    const rawHost = isRecord(layout?.host) ? layout.host : undefined;
                    const host =
                        rawHost &&
                        typeof rawHost.kind === 'string' &&
                        typeof rawHost.ref === 'string' &&
                        ['map', 'weapon', 'tool', 'consumable', 'enemy', 'player'].includes(rawHost.kind)
                            ? {kind: rawHost.kind, ref: rawHost.ref}
                            : undefined;
                    const nodeNames = isRecord(layout?.nodeNames)
                        ? Object.fromEntries(Object.entries(layout.nodeNames).filter((row): row is [string, string] => typeof row[1] === 'string'))
                        : undefined;
                    behaviorName = behaviorDisplayName({
                        name: '',
                        graph,
                        ...(nameSource ? {nameSource} : {}),
                        layout: {...(host ? {host} : {}), ...(nodeNames ? {nodeNames} : {})}
                    });
                } catch {
                    /* An unreadable title does not replace or hide the original strict failure. */
                }
        }
        const field = /^(Unknown|Missing) (?:runtime|graph) field: (.+)$/.exec(detail);
        this.context = {
            behaviorName,
            ...(documentId ? {documentId} : {}),
            definitionIndex,
            fieldPath: field?.[2] ?? '',
            readReason:
                field?.[1] === 'Unknown'
                    ? 'unknown-field'
                    : field?.[1] === 'Missing'
                      ? 'missing-field'
                      : detail === 'Unsupported behavior document format'
                        ? 'unsupported-format'
                        : 'invalid-format'
        };
    }
}
/** Player copy for strict read failures. Raw paths stay in diagnostic metadata, never in the sentence. */
export function behaviorDocumentReadFailureText(params: BehaviorDocumentReadContext | Record<string, unknown>, language?: string): string {
    const behavior =
        typeof params.behaviorName === 'string' && params.behaviorName.trim()
            ? params.behaviorName
            : t('mapProject.behaviorFormatUnnamed', {number: typeof params.definitionIndex === 'number' ? params.definitionIndex + 1 : 1}, language);
    const path = typeof params.fieldPath === 'string' ? params.fieldPath : '';
    const field = t(path.startsWith('behavior.layout.host.') ? 'mapProject.behaviorFormatHostSettings' : 'mapProject.behaviorFormatSettings', {}, language);
    const reason = t(
        params.readReason === 'unknown-field'
            ? 'mapProject.behaviorFormatUnknownField'
            : params.readReason === 'missing-field'
              ? 'mapProject.behaviorFormatMissingField'
              : params.readReason === 'unsupported-format'
                ? 'mapProject.behaviorFormatUnsupported'
                : 'mapProject.behaviorFormatInvalid',
        {},
        language
    );
    return t('mapProject.behaviorFormatContext', {behavior, field, reason}, language);
}

export function readBehaviorLibrary(input: unknown): BehaviorLibrary {
    assertForgeJson(input, 'behaviors');
    requireRuntime(new TextEncoder().encode(JSON.stringify(input)).byteLength <= graphDocumentMaxBytes, 'Behavior library exceeds 8 MiB');
    runtimeFields(input, ['format', 'definitions', 'references'], 'behaviors');
    requireRuntime(input.format === 'gtfo-forge-behavior-library', 'Unsupported behavior library');
    requireRuntime(Array.isArray(input.definitions), 'Behavior definitions must be an array');
    requireRuntime(Array.isArray(input.references), 'Behavior references must be an array');
    const definitions = new Set<string>(),
        definitionRows: BehaviorDefinition[] = [];
    for (const [definitionIndex, row] of input.definitions.entries()) {
        runtimeFields(row, ['document'], 'behavior definition');
        let document: GraphDocument;
        try {
            document = readGraphDocument(row.document);
        } catch (error) {
            throw new BehaviorDocumentReadError(row.document, definitionIndex, error);
        }
        requireRuntime(!definitions.has(document.id), 'Duplicate behavior definition');
        definitions.add(document.id);
        definitionRows.push({document});
    }
    const ids = new Set<string>(),
        used = new Set<string>(),
        referenceRows: BehaviorReference[] = [];
    for (const row of input.references) {
        runtimeFields(row, ['id', 'behavior'], 'behavior reference');
        runtimeText(row.id, 'behavior reference id');
        runtimeText(row.behavior, 'behavior document id');
        requireRuntime(!ids.has(row.id), 'Duplicate behavior attachment');
        ids.add(row.id);
        requireRuntime(definitions.has(row.behavior), 'Missing behavior definition');
        used.add(row.behavior);
        referenceRows.push({id: row.id, behavior: row.behavior});
    }
    requireRuntime(used.size === definitions.size, 'Unreferenced behavior definition');
    return {format: 'gtfo-forge-behavior-library', definitions: definitionRows, references: referenceRows};
}
/** 一条挂载引用指向的那份行为；引用不在库里是 null。 */
export function behaviorDocument(library: BehaviorLibrary | undefined, referenceId: string): GraphDocument | null {
    const behavior = library?.references.find(row => row.id === referenceId)?.behavior;
    return behavior === undefined ? null : (library!.definitions.find(row => row.document.id === behavior)?.document ?? null);
}
/** 一份导出输入（Rundown、敌人、武器……）里内嵌的全部行为文档：行为只以行为库的格式内嵌，所以按格式
 *  找行为库，不按字段路径逐处列举，新加一处内嵌行为的地方不会漏掉。只读，不校验；校验在各自的收集处。 */
export function embeddedBehaviorDocuments(...values: unknown[]): unknown[] {
    const found: unknown[] = [],
        seen = new Set<object>(),
        pending: unknown[] = [...values];
    while (pending.length) {
        const value = pending.pop();
        if (value === null || typeof value !== 'object' || ArrayBuffer.isView(value) || seen.has(value)) continue;
        seen.add(value);
        const row = value as {format?: unknown; definitions?: unknown};
        if (row.format === 'gtfo-forge-behavior-library' && Array.isArray(row.definitions)) {
            for (const definition of row.definitions) found.push((definition as {document?: unknown} | null)?.document);
            continue;
        }
        for (const child of Array.isArray(value) ? value : Object.values(value)) if (child !== null && typeof child === 'object') pending.push(child);
    }
    return found;
}
/** `deferPending` is for a work stored in a library before any host has chosen its exposed inputs: an input left empty is the mount's
 *  choice, so it is not refused here. A document a host actually runs (a mounted one) is validated without it, so a mount that
 *  leaves a required input empty is refused with the missing field named. */
export function validateBehaviorConsumerDocument(document: GraphDocument, domain: ResourceDomain, deferPending = false): void {
    derivedProof(
        'validate-behavior-consumer',
        [],
        () => [domain, deferPending, document],
        () => checkBehaviorConsumerDocument(document, domain, deferPending)
    );
}
function checkBehaviorConsumerDocument(document: GraphDocument, domain: ResourceDomain, deferPending: boolean): void {
    requireRuntime(resourceDomains.includes(domain), 'Unknown behavior consumer domain');
    requireRuntime(
        document.graph.domain === 'logic' || document.graph.domain === domain,
        'Behavior domain does not match its consumer: ' + document.graph.domain + ' → ' + domain
    );
    const stale = staleBehaviorInputIssues(document);
    if (stale.length) throw new ForgeGraphValidationError(stale);
    // Generic logic still needs every selected capability to support the actual consuming domain.
    const graph = {...document.graph, domain},
        registry = graphDocumentRegistry(document),
        choices = deferPending ? pendingChoices(document) : [];
    if (!choices.length) {
        validateForgeAuthoringGraph(graph, registry);
        return;
    }
    forgeAuthoringGraphSemanticJson(graph, registry, (issue, edges) => pendingIssue(issue, choices, edges) !== null);
}
/** 固化：导出、发布、放进 Rundown 的那一刻。按消费者域校验每份图，按文档现算 revision（每段自定义音频的 revision 在读入时已核对）。
 *  返回每份行为连同它此刻的 revision。 */
async function verifyBehaviorLibrary(input: unknown, domain: ResourceDomain): Promise<LockedBehavior[]> {
    const library = validateBehaviorConsumer(input, domain),
        locked: LockedBehavior[] = [];
    for (const row of library.definitions) {
        const inspection = inspectBehavior(row.document, domain);
        if (!inspection.compilable) {
            const issues = inspection.issues.flatMap(row => (row.issue ? [row.issue] : []));
            if (issues.length) throw new ForgeGraphValidationError(issues);
            throw Error(inspection.issues[0]?.detail);
        }
        const reference = {id: row.document.id, revision: await graphDocumentRevision(row.document)};
        locked.push({reference, document: row.document});
    }
    return locked;
}
export function validateBehaviorConsumer(input: unknown, domain: ResourceDomain): BehaviorLibrary {
    const library = readBehaviorLibrary(input);
    for (const row of library.definitions) validateBehaviorConsumerDocument(row.document, domain, true);
    return library;
}
/** 把一份行为挂到引用 `id` 上（同步、不改输入）：库里已有同 id 的文档就换成这一份，所有指向它的引用跟着换。
 *  挂上前按消费者域校验这份图。 */
export function attachBehavior(input: BehaviorLibrary, document: GraphDocument, domain: ResourceDomain, id: string): BehaviorLibrary {
    runtimeText(id, 'behavior reference id');
    const checked = readGraphDocument(document);
    validateBehaviorConsumerDocument(checked, domain, true);
    const library = input.definitions.some(row => row.document.id === checked.id)
        ? replaceBehaviorDocument(input, checked)
        : {...input, definitions: [...input.definitions, {document: checked}]};
    const index = library.references.findIndex(row => row.id === id);
    const attached: BehaviorReference = {id, behavior: checked.id};
    const references = index < 0 ? [...library.references, attached] : library.references.map((row, at) => (at === index ? attached : row));
    const next = compact({...library, references});
    return next;
}
/** 覆盖层里改一份已挂的行为（同步、不改输入）：库里同 id 的文档换成这一份。图还没做完照样能写，校验在固化时做。库里没有这份文档时原样返回。 */
export function replaceBehaviorDocument(input: BehaviorLibrary, document: GraphDocument): BehaviorLibrary {
    const at = input.definitions.findIndex(row => row.document.id === document.id);
    const current = at < 0 ? null : input.definitions[at].document;
    if (!current || current === document || jsonEqual(current, document)) return input;
    return {...input, definitions: input.definitions.map((row, index) => (index === at ? {document} : row))};
}
/** 没有引用指向的文档不留在库里。 */
function compact(library: BehaviorLibrary): BehaviorLibrary {
    const used = new Set(library.references.map(row => row.behavior));
    return library.definitions.every(row => used.has(row.document.id))
        ? library
        : {...library, definitions: library.definitions.filter(row => used.has(row.document.id))};
}
export function removeBehavior(input: BehaviorLibrary, id: string): BehaviorLibrary {
    return compact({...input, references: input.references.filter(row => row.id !== id)});
}
/** 一个行为文档能不能作为消费者域的行为用：先在消费者域校验图，再过导出闸门 `assertExportableGraphDocument`
 *  （与 `compileGraphDocument` 同一个函数，不另写规则），最后按消费者域试着编译。`compilable` 只在闸门和编译
 *  都通过时为真，所以「检查通过」就是「可以导出」。两步各自报自己的问题，一次看全。 */
// Both imported contracts are validated, deeply frozen snapshots. Their content
// version is constant for this module's lifetime, including all nested fields.
const inspectionSchemaVersions = new WeakMap<ReturnType<typeof logicPrimitiveSeed>, string>();
export const behaviorInspectionSchemaVersion = () => {
    const seed = logicPrimitiveSeed(),
        cached = inspectionSchemaVersions.get(seed);
    if (cached) return cached;
    const version = JSON.stringify([logicContractVersion, seed, forgeEngineManifest()]);
    inspectionSchemaVersions.set(seed, version);
    return version;
};
/** `complete`: the document is the one a host runs (a mounted one, or a hosted one), so an exposed input left empty is an error, not a
 *  choice still to make at the mount. */
interface BehaviorInspectionContext extends GraphObjectContext {
    schemaVersion: string;
    purpose: string;
    language: string;
    complete?: boolean;
}
/** Content keys include every authored field and the actual catalog/runtime contract content.
 * A mutable edit, different consumer, purpose or language cannot reuse an earlier result.
 * An immutable document cannot change, so it is found by its own object instead, and its result is handed out
 * as stored: every caller only reads an inspection.
 * The cache stores derived facts only; publication still verifies its external source bytes. */
class BehaviorInspectionCache {
    private contexts = new Map<string, Map<string, BehaviorInspection>>();
    // The schema version is about a megabyte of text: it selects the table instead of entering every key, so a key is a few
    // dozen bytes rather than a copy of the contract per document (hundreds of mounted behaviors held gigabytes and seconds).
    private documents = new WeakMap<GraphDocument, {schemaVersion: string; rows: Map<string, BehaviorInspection>}>();
    private bytes = 0;
    inspect(input: GraphDocument, domain: ResourceDomain, context: BehaviorInspectionContext): BehaviorInspection {
        const parts = (document: GraphDocument | null) => [
            domain,
            context.purpose,
            context.language,
            getLanguage(),
            context.complete === true,
            document,
            context.objectReferences?.cacheKey(input)
        ];
        if (isImmutableForgeJson(input)) {
            let byContext = this.documents.get(input);
            if (!byContext || byContext.schemaVersion !== context.schemaVersion)
                this.documents.set(input, (byContext = {schemaVersion: context.schemaVersion, rows: new Map()}));
            const key = JSON.stringify(parts(null));
            let result = byContext.rows.get(key);
            if (!result)
                byContext.rows.set(
                    key,
                    (result = derivedMemo(
                        'inspect-behavior',
                        [context.schemaVersion],
                        () => parts(input),
                        () => inspectBehaviorUncached(input, domain, context)
                    ))
                );
            return result;
        }
        let key: string | undefined;
        try {
            assertForgeJson(input, 'behavior preflight');
            key = JSON.stringify(parts(input));
        } catch {
            /* The ordinary inspector owns the detailed malformed-input refusal. */
        }
        let entries = this.contexts.get(context.schemaVersion);
        if (key && entries?.has(key)) {
            const value = entries.get(key)!;
            entries.delete(key);
            entries.set(key, value);
            return structuredClone(value);
        }
        const result = key
            ? derivedMemo(
                  'inspect-behavior',
                  [context.schemaVersion],
                  () => key,
                  () => inspectBehaviorUncached(input, domain, context)
              )
            : inspectBehaviorUncached(input, domain, context);
        if (key && key.length <= graphDocumentMaxBytes * 2) {
            if (!entries) {
                entries = new Map();
                this.contexts.set(context.schemaVersion, entries);
            }
            entries.set(key, structuredClone(result));
            this.bytes += key.length * 2;
            while (this.bytes > 64 * 1024 * 1024) {
                const oldest = entries.keys().next().value;
                if (oldest === undefined) break;
                this.bytes -= oldest.length * 2;
                entries.delete(oldest);
            }
            while (this.contexts.size > 2) {
                const oldest = this.contexts.keys().next().value!;
                for (const key of this.contexts.get(oldest)!.keys()) this.bytes -= key.length * 2;
                this.contexts.delete(oldest);
            }
        }
        return result;
    }
}
const inspections = new BehaviorInspectionCache();
export function inspectBehavior(input: GraphDocument, domain: ResourceDomain, context: Partial<BehaviorInspectionContext> = {}): BehaviorInspection {
    return inspections.inspect(input, domain, {schemaVersion: behaviorInspectionSchemaVersion(), purpose: 'preflight', language: getLanguage(), ...context});
}
function inspectBehaviorUncached(input: GraphDocument, domain: ResourceDomain, context: GraphObjectContext & {complete?: boolean} = {}): BehaviorInspection {
    const issues: BehaviorInspection['issues'] = [];
    let document: GraphDocument | undefined,
        graph: GraphDocument['graph'] | undefined,
        graphValid = false,
        planned = false,
        permissions: readonly string[] | undefined,
        pending: PendingChoice[] = [];
    const detail = (error: unknown) => errorMessage(error);
    const failure = (code: BehaviorInspection['issues'][number]['code'], error: unknown) => {
        if (error instanceof ForgeGraphValidationError) issues.push(...error.issues.map(issue => ({code, detail: issue.diagnostic, issue})));
        else issues.push({code, detail: detail(error)});
    };
    try {
        document = readGraphDocument(input);
        requireRuntime(resourceDomains.includes(domain), 'Unknown behavior consumer domain');
        requireRuntime(
            document.graph.domain === 'logic' || document.graph.domain === domain,
            'Behavior domain does not match its consumer: ' + document.graph.domain + ' → ' + domain
        );
        // The checks run on the input's own node objects, which `readGraphDocument` has validated and copied: an unchanged
        // card is then found in the per-card check cache. Domain and authority are the ones the reader settled.
        graph = {...input.graph, domain, authority: document.graph.authority};
        const all = [...staleBehaviorInputIssues(document), ...collectForgeAuthoringGraphIssues(graph, graphDocumentRegistry(document))];
        // A work checked by itself leaves its exposed inputs to the mount; a complete document (the one a host runs) has none to leave.
        const choices = context.complete ? [] : pendingChoices(document),
            edges = document.graph.edges;
        const found = all.filter(issue => !pendingIssue(issue, choices, edges));
        pending = choices.filter(choice => all.some(issue => pendingIssue(issue, [choice], edges)?.kind === 'field'));
        issues.push(...found.map(issue => ({code: 'graph' as const, detail: issue.diagnostic, issue})));
        graphValid = found.length === 0;
    } catch (error) {
        issues.push({code: 'graph', detail: detail(error)});
    }
    if (document) {
        const registry = graphDocumentRegistry(document),
            statuses = graphNodeCapabilityStatuses(document, registry),
            divergences = graphDocumentDivergences(document);
        for (const [index, node] of document.graph.nodes.entries()) {
            const registered = statuses.get(node.id),
                capability = registry.getCapability(node.capabilityId),
                selected = registry.listBindings(node.capabilityId).find(binding => binding.id === node.bindingId);
            const status = selected && selected.status !== 'implemented' ? 'bound-planned' : registered;
            const code = divergences.has(node.capabilityId)
                ? forgeGraphIssueCodes.capabilityContract
                : status && !capabilityStatusIsExportable(status)
                  ? 'forge.behavior.capability.unavailable'
                  : status && !node.bindingId
                    ? forgeGraphIssueCodes.bindingMismatch
                    : null;
            if (!code || issues.some(row => row.issue?.node === node.id && row.issue.code === code)) continue;
            const issue: ForgeGraphIssue = {
                code,
                path: `graph.nodes[${index}]`,
                node: node.id,
                params: {status: status ?? '', reason: capability?.unavailable ? unavailableReason(capability.unavailable) : ''},
                diagnostic:
                    code === forgeGraphIssueCodes.bindingMismatch
                        ? `Binding/capability mismatch: (unbound) -> ${node.capabilityId}`
                        : `${code}: ${node.capabilityId} (${status})`
            };
            issues.push({code: 'export', detail: issue.diagnostic, issue});
        }
        if (graphValid && !issues.length)
            try {
                assertExportableGraphDocument(document);
            } catch (error) {
                failure('export', error);
            }
        // 与导出同一份编译：图按消费者域编译（`compileForgeBehaviorPlans`），不按文档自己写的域。
        // With inputs still to fill there is no complete document to compile: the plan is compiled from the mounted one, where a
        // missing input is refused. Everything checkable without the mount (graph, capability status, export gate) was checked above.
        if (graphValid && !issues.length && !pending.length)
            try {
                const resolved = resolveGraphObjectReferences(document, context);
                if (resolved !== document) {
                    document = resolved;
                    graph = {...document.graph, domain};
                }
                const compiled = compileForgeEnginePlan(graph!, graphDocumentManifest(document), {
                    planId: document.id,
                    resource: {id: document.id, revision: 'authoring-preflight'},
                    limits: document.limits,
                    // The mount kind the consumer will write, so a per-instance gate is checked against an object mount and not
                    // refused as if the plan hung on the level alone. An enemy behaviour hangs on its exported variant.
                    attachments: !document.layout.host
                        ? authoringLevelAttachments(document.id)
                        : document.layout.host.kind === 'enemy'
                          ? [{kind: 'enemy-type', reference: document.layout.host.ref}]
                          : developmentAttachments(document)
                });
                permissions = compiled.plan.permissions;
                planned = true;
            } catch (error) {
                failure('runtime-plan', error);
            }
    }
    return {
        graphValid,
        compilable: (planned || (graphValid && pending.length > 0)) && issues.length === 0,
        issues,
        pending,
        ...(permissions ? {permissions} : {})
    };
}
