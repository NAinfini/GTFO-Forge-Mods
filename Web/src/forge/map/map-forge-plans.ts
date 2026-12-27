import {forgeEngineLimits, packageLimits, type GraphResourceKind, type ResourceDomain} from '../generated/wire.ts';
import {formatVersion} from '../forge-version.ts';
import {sha256Bytes} from '../lib/hash.ts';
import {behaviorDisplayName} from '../behavior-name.ts';
import {forgePlansFolder, mapPluginFolder} from './map-plugin-folder.ts';
import type {JsonValue} from '../contracts.ts';
import {cloneForgeSnapshot, freezeForgeJson, isRecord, canonicalProjectionJson, errorMessage} from '../json.ts';
import type {BehaviorMountHost, GraphDocument} from '../graph-document.ts';
import {
    assertExportableGraphDocument,
    behaviorHostMisfit,
    behaviorHostMisfitParams,
    behaviorHostMisfitText,
    forgePlanId,
    graphDocumentManifest,
    graphDocumentRegistry,
    graphDocumentRevision,
    isEquipmentHost,
    readGraphDocument,
    equipmentBehaviorAttachments
} from '../graph-document.ts';
import type {ForgeLevelVariableBinding, ForgePlanAttachment, ForgeEngineEventBound} from '../runtime-contracts.ts';
import {forgeEventCommandBounds} from '../runtime-contracts.ts';
import {getLanguage, localized, t} from '../../shared/i18n/i18n.ts';
import {runtimeLevelVariableIdentity} from '../variable-lowering.ts';
import {compileForgeEnginePlan, runtimePlanRefusalText} from '../runtime-compiler.ts';
import {attachmentKey, runtimeAttachments, runtimePlanVariables} from '../runtime-schema.ts';
import {runtimeFields, runtimeOrder, runtimeText} from '../runtime-fields.ts';
import {embeddedBehaviorDocuments, validateBehaviorConsumer, validateBehaviorConsumerDocument} from '../behavior-library.ts';
import type {CompiledContentFiles} from '../content-pack.ts';
import {expandBehaviorModules, isBehaviorModuleCapability} from '../behavior-module.ts';
import {customSoundResourceFiles, referencedCustomSounds, type CustomSound} from '../custom-sound.ts';
import {customAnimationResourceFiles, type CustomAnimation} from '../custom-animation.ts';
import type {ExportResources} from '../resource-snapshot.ts';
import {parseMapObjectAddress} from '../map-object-address.ts';
import {decimalEnemyId} from './map-enemy-mounts.ts';
import {assertCompiledModelCatalog} from '../model-assembly.ts';
import type {MapProject} from './map-types.ts';
import type {ProjectResourceScope} from '../logic/authored-resource-source.ts';
import {portCardinality, resolveGraphContract} from '../graph-schema.ts';
import {resolveMapObjectReferences} from './map-object-references.ts';
import {resolveBehaviorFogReferences} from './map-behavior-fog-references.ts';
import type {MapObjectAddressSource} from './map-object-address.ts';
import {hasNativeScanResources, resolveNativeScanResource} from './map-native-resource-references.ts';

// The installed package folder: r2modman installs a non-standard package-root folder straight into
// BepInEx/plugins/<Team-Pkg>/, so every authored file — the native DataBlock tables and the Forge
// plans — ships inside that one folder. Declared once for the whole export side; the package
// writer and the plan path both read it instead of spelling the folder a second time.
/** Single canonical discovery path, relative to the installed package root, next to the DataBlocks:
 *  BepInEx/plugins/<package folder>/forge/plans/*.plan.forge (no recursion, extension matched
 *  exactly). Plans do not live at the package root: the runtime discovers them inside the plugin
 *  folder the package installs into. Every caller that ships plans must use this constant so the
 *  export and the runtime discovery contract cannot drift apart. */
// Match the runtime parser's 4 MiB per-plan input boundary; no plan-set byte cap.
// File count is not a vanilla or measured hardware limit. Contract §3.2 I-PACK.
const forgePlanBudget = {
    maxFileBytes: packageLimits.maximumPlanBytes
} as const;
interface ForgePlanSize {
    name: string;
    bytes: number;
}
/** Rejects an oversized plan before packaging, naming the individual document limit. */
export function assertForgePlanBudget(entries: readonly ForgePlanSize[]): void {
    for (const entry of entries)
        if (entry.bytes > forgePlanBudget.maxFileBytes)
            throw new Error(
                t('mapPackageUi.behaviorPlanExceedsThePerFileSizeBudget', {
                    name: entry.name,
                    bytes: entry.bytes,
                    max: forgePlanBudget.maxFileBytes / (1024 * 1024)
                })
            );
}

/** One compiled plan's share of the per-event command bound: the plan's author-readable name, the levels whose
 *  events can reach it (`null` for a mount that holds on every level: a weapon, an enemy type), and one row
 *  per entrypoint. */
interface ForgePlanEventBounds {
    name: string;
    levels: ReadonlySet<string> | null;
    bounds: readonly ForgeEngineEventBound[];
}
/** The levels a plan's mounts put it on: a level mount and a player mount name their level by reference, a map
 *  object mount carries it, and a gear block or enemy type mount is on every level. */
function mountedLevels(attachments: readonly ForgePlanAttachment[]): ReadonlySet<string> | null {
    const levels = new Set<string>();
    for (const attachment of attachments) {
        const level =
            attachment.kind === 'level' || attachment.kind === 'player'
                ? attachment.reference
                : attachment.kind === 'map-object'
                  ? attachment.level
                  : undefined;
        if (level === undefined) return null;
        levels.add(level);
    }
    return levels;
}
/** The Rundown-level command check: every event of one level can claim entries from many plans at once, and the
 *  kernel refuses an event whose claimed work cannot fit one tick, so the sum is taken here per level and per
 *  trigger (a message trigger per message name), with the runtime's own definition of a dispatchable step
 *  (`forgeEventCommandBounds`). The refusal names the level, the trigger and the behaviors that add the most. */
export function assertForgeEventBudget(
    plans: readonly ForgePlanEventBounds[],
    triggerLabel: (capabilityId: string) => string | undefined,
    max: number = forgeEngineLimits.maxCommandsPerTick
): void {
    const levels = [...new Set(plans.flatMap(plan => (plan.levels ? [...plan.levels] : [])))].sort(runtimeOrder);
    for (const level of levels.length ? levels : [null]) {
        const here = plans.filter(plan => plan.levels === null || (level !== null && plan.levels.has(level)));
        for (const total of forgeEventCommandBounds(here.flatMap(plan => plan.bounds))) {
            if (total.steps <= max) continue;
            const contributions = here
                .map(plan => ({
                    name: plan.name,
                    steps: forgeEventCommandBounds(plan.bounds.filter(bound => bound.binding === total.binding && bound.message === total.message)).reduce(
                        (sum, row) => sum + row.steps,
                        0
                    )
                }))
                .filter(row => row.steps > 0)
                .sort((a, b) => b.steps - a.steps || runtimeOrder(a.name, b.name))
                .slice(0, 5);
            const label = triggerLabel(total.capability) ?? total.capability;
            throw new Error(
                t('mapPackageUi.eventBudgetExceeded', {
                    level: level ?? '',
                    trigger: total.message === undefined ? label : `${label} · ${total.message}`,
                    steps: total.steps,
                    max,
                    graphs: contributions.map(row => `${row.name} (${row.steps})`).join(', ')
                })
            );
        }
    }
}

export interface ForgeBehaviorSource {
    domain: ResourceDomain;
    reference: {id: string; revision: string};
    /** 已经展开复合模块的行为：只经 `BehaviorUsage` 进表，所以这里没有模块节点。 */
    document: GraphDocument;
    /** Every mount target the consuming documents attach this behaviour to. The compiled plan
     *  carries the whole list, so the same behaviour used twice in one domain stays one plan. */
    attachments: readonly ForgePlanAttachment[];
    /** Resolved registered declarations for this consumer; excluded from the authored graph/ABI. */
    levelVariables?: readonly ForgeLevelVariableBinding[];
    /** Author level identities used by this behavior's map mounts. */
    mapObjectLevels?: readonly string[];
}
/** 算出过的 revision，键是规范化后文档文本的摘要：revision 只看文档内容（与编译器身份，本模块生命期内不变），同一份文档在检查线程
 *  里一遍遍建表（每次检查、每个关卡）时只算一次。固化不了的不记，下次照样重算、照样拒。最多记 4096 份，最久没用的先走。 */
const lockedRevisions = new Map<string, string>();
async function lockedRevision(text: string, document: () => GraphDocument): Promise<string> {
    const key = await sha256Bytes(new TextEncoder().encode(text)),
        known = lockedRevisions.get(key);
    lockedRevisions.delete(key);
    const revision = known ?? (await graphDocumentRevision(document()));
    lockedRevisions.set(key, revision);
    if (lockedRevisions.size > 4096) lockedRevisions.delete(lockedRevisions.keys().next().value!);
    return revision;
}
/** 一次导出的行为使用表：键是 (消费域, 资源)，值是这份行为与它的全部挂载目标。复合模块在行为进表时
 *  展开，且只在这里展开：地图、Rundown、敌人、武器与它们的内容包 / 整合包都经这张表收集行为，所以挂载
 *  推断、写死地址校验、关卡全局值对齐和计划编译读到的都是展开后的真实步骤。模块内容在行为文件自己的
 *  模块表里，表里只做同步展开；同一资源只展开一次。 */
export class BehaviorUsage extends Map<string, ForgeBehaviorSource> {
    readonly #expanded = new Map<string, GraphDocument>();
    /** 这次导出固化的 revision：行为库只存文档，revision 在建表时按文档现算（`lock`），键是规范化后的文档文本。 */
    readonly #revisions = new Map<string, string>();
    /** 固化不了的行为（图还没做完、音频对不上）：只有真的进表时才报它自己的原因，没挂上的半成品不挡导出。 */
    readonly #refusals = new Map<string, unknown>();
    /** 固化这些行为文档：算 revision，核对每段自定义音频。行为库里的行为只能在这之后进表。 */
    async lock(documents: readonly unknown[]): Promise<void> {
        for (const value of documents) {
            let key: string;
            try {
                key = JSON.stringify(readGraphDocument(value));
            } catch {
                continue;
            }
            if (this.#revisions.has(key) || this.#refusals.has(key)) continue;
            try {
                const revision = await lockedRevision(key, () => readGraphDocument(value));
                this.#revisions.set(key, revision);
            } catch (error) {
                this.#refusals.set(key, error);
            }
        }
    }
    /** 导出途中生成的行为（功能记录展开出来的）自己带着算好的 revision，记进表里。 */
    remember(row: {reference: {id: string; revision: string}; document: GraphDocument}): void {
        const key = JSON.stringify(readGraphDocument(row.document));
        if (row.reference.id !== row.document.id) throw new Error(t('authoringMessages.englisherrors.behaviorReference'));
        this.#refusals.delete(key);
        this.#revisions.set(key, row.reference.revision);
    }
    /** 一份已固化行为这次导出的身份；固化不了就报它自己的原因，没固化过就点名拒绝，而不是编一个 revision。 */
    reference(row: {reference?: {id: string; revision: string}; document: GraphDocument}): {id: string; revision: string} {
        if (row.reference) return row.reference;
        const key = JSON.stringify(readGraphDocument(row.document)),
            revision = this.#revisions.get(key);
        if (revision !== undefined) return {id: row.document.id, revision};
        if (this.#refusals.has(key)) throw this.#refusals.get(key);
        throw new Error(t('authoringMessages.englisherrors.behaviorReference'));
    }
    /** 一份行为进表前的文档：没有模块节点就是它自己，否则是展开后的扁平图。 */
    document(row: {reference?: {id: string; revision: string}; document: GraphDocument}): GraphDocument {
        if (!row.document.graph.nodes.some(node => isBehaviorModuleCapability(node.capabilityId))) return row.document;
        const reference = this.reference(row),
            key = reference.id + '\0' + reference.revision;
        let document = this.#expanded.get(key);
        if (!document) {
            document = expandBehaviorModules(row.document);
            this.#expanded.set(key, document);
        }
        return document;
    }
}
/** 建一张使用表：在 `inputs`（这次导出的 Rundown、敌人、武器状态……）里找出全部内嵌行为并固化（算 revision、核对音频）。 */
export async function createBehaviorUsage(...inputs: unknown[]): Promise<BehaviorUsage> {
    const usage = new BehaviorUsage();
    await usage.lock(embeddedBehaviorDocuments(...inputs));
    return usage;
}
/** 编译一份可随包发出的计划时要定的东西：作者敌人变体的导出编号。缺它时指向变体的挂载会被
 *  点名拒绝（`planAttachments`），所以一份带变体挂载的计划不会带着块 id 发出去。 */
export interface ForgePlanCompileOptions {
    /** 不靠计划引用、也要进包的声音（敌人替换原版事件的声音）。 */
    extraAudio?: readonly CustomSound[];
    /** 同上：敌人替换原版动作的动作。 */
    extraAnimations?: readonly CustomAnimation[];
    enemyVariants?: EnemyVariantExports;
    projectResources?: readonly ProjectResourceScope[];
    mapObjects?: readonly MapObjectAddressSource[];
    nativeNumberFor?: (type: string, id: number) => number;
    progress?: import('./map-export-progress.ts').MapExportProgressStep;
    /** Where reference-only audio records get their bytes; only the real export sets it. */ resources?: ExportResources;
}

/** `resolve` may answer one list member with several (one kind of enemy is every enemy of that kind); they take its place in the list. */
export function mapResourceValues(document: GraphDocument, resolve: (kind: GraphResourceKind, value: JsonValue, many: boolean) => JsonValue): void {
    const registry = graphDocumentRegistry(document);
    const visit = (kind: GraphResourceKind, value: JsonValue, many = false): JsonValue =>
        Array.isArray(value) ? value.flatMap(row => visit(kind, row, many)) : resolve(kind, value, many);
    for (const node of document.graph.nodes) {
        const graph = registry.getCapability(node.capabilityId)?.graph;
        if (!graph) continue;
        const contract = resolveGraphContract(graph, node.parameters, node.promotions);
        for (const parameter of contract.parameters)
            if (parameter.type === 'resource' && parameter.resourceKind && node.parameters[parameter.id] !== undefined)
                node.parameters[parameter.id] = visit(parameter.resourceKind, node.parameters[parameter.id]);
        for (const input of contract.inputs)
            if (input.type === 'resource' && input.resourceKind && node.inputs?.[input.id] !== undefined)
                node.inputs[input.id] = visit(input.resourceKind, node.inputs[input.id], portCardinality(input) === 'many');
    }
}

/** 同作品按 id 跟随这次导出的资源；已核对的来源包资源保持精确修订。只改导出副本，不改作者工程或来源字节。 */
function pinProjectResourceReferences(
    document: GraphDocument,
    scopes: readonly ProjectResourceScope[],
    lockedDocuments: readonly GraphDocument[] = [],
    levels: readonly string[] = []
): GraphDocument {
    const pinned = new Set<string>(),
        key = (kind: GraphResourceKind, id: string, revision: string) => kind + '\0' + id + '\0' + revision;
    for (const locked of lockedDocuments)
        mapResourceValues(readGraphDocument(locked), (kind, value) => {
            if (typeof value === 'string') pinned.add(key(kind, value, ''));
            else if (isRecord(value) && typeof value.id === 'string' && typeof value.revision === 'string') pinned.add(key(kind, value.id, value.revision));
            return value;
        });
    let changed = false;
    const next = readGraphDocument(document);
    mapResourceValues(next, (kind, value) => {
        if (typeof value !== 'string' && (!isRecord(value) || typeof value.id !== 'string' || typeof value.revision !== 'string')) return value;
        const id = typeof value === 'string' ? value : (value.id as string),
            revision = typeof value === 'string' ? '' : (value.revision as string);
        const scope = scopes.find(row => row.kind === kind && id.startsWith(row.prefix));
        if (!scope) return value;
        const current = scope.entries.find(row => row.id === id);
        if (pinned.has(key(kind, id, revision))) {
            if (current && revision && current.revision !== revision) throw Error(t('authoringMessages.forgePlans.revisionConflict', {name: current.name}));
            return value;
        }
        const label = t(
            kind === 'area_field'
                ? 'authoringMessages.forgePlans.labelArea'
                : kind === 'profile'
                  ? 'authoringMessages.forgePlans.labelProfile'
                  : 'authoringMessages.forgePlans.labelWave'
        );
        if (!current)
            throw Error(
                t('authoringMessages.forgePlans.referenceMissing', {behavior: behaviorDisplayName(document), label, id: id.slice(scope.prefix.length)})
            );
        if (scope.level && levels.some(level => level !== scope.level))
            throw Error(t('authoringMessages.forgePlans.referenceOtherLevel', {behavior: behaviorDisplayName(document), label, name: current.name}));
        // 现行结构参数（如属性档案）只写 id，模组直接从本包的当前资源表读；资源输入才携带 {id, revision}。
        if (typeof value === 'string' || current.revision === revision) return value;
        changed = true;
        return {id: current.id, revision: current.revision};
    });
    return changed ? readGraphDocument(next) : document;
}

/** The plan's mount list: ordinal-sorted by (kind, category, reference, port) and duplicate-free, the
 *  one spelling the compiler and the runtime both require. Two consumers naming the same target
 *  are one target, which is what makes a shared behaviour one plan with several mounts. */
export function mergePlanAttachments(...lists: readonly (readonly ForgePlanAttachment[])[]): ForgePlanAttachment[] {
    const merged = new Map<string, ForgePlanAttachment>();
    for (const list of lists) for (const row of list) if (!merged.has(attachmentKey(row))) merged.set(attachmentKey(row), row);
    return [...merged.values()].sort((a, b) => runtimeOrder(attachmentKey(a), attachmentKey(b)));
}
/** The mount targets a map document's behaviours hang on: the level itself, named by its slot in the
 *  exported package (`site/map-rundown.ts` `rundownLevelSlots`): `<rundown block id>:<tier A-E>:<0-based
 *  index inside that tier>`, decimal without leading zeros, e.g. `31:A:0`. That is the one level
 *  identity the runtime can read back — the block the game loaded plus the tier and index of the
 *  expedition it selected — so a plan only dispatches in the level it was compiled for. The website's
 *  own `RundownExpedition.id` and the project name never reach a plan: the game can read neither. */
export function mapLevelAttachments(reference: string): ForgePlanAttachment[] {
    return [{kind: 'level', reference}];
}

/** Every player of one level as a mount target: the same level identity a `level` mount carries, plus
 *  the output of the behaviour's trigger that is the player the event is about (`layout.host.port`).
 *  A revive names two players, so which one the behaviour runs as is part of the mount; a behaviour
 *  whose host lock is not the players of the level has no such output and is refused by name here,
 *  instead of shipping a mount the runtime would refuse at load. */
export function mapPlayerAttachments(reference: string, document: Pick<GraphDocument, 'name' | 'layout'>): ForgePlanAttachment[] {
    const host = document.layout.host;
    if (host?.kind !== 'player' || !host.port) throw new Error(t('mapPackageUi.playerMountNotPlayerBehavior', {name: behaviorDisplayName(document)}));
    return [{kind: 'player', reference, port: host.port}];
}
/** One map object address as a mount target, one attachment per address. The runtime addresses a map
 *  object by `(category, address)` and its matcher reads the category's own reader, so the two must be
 *  one spelling: the address's own first segment IS that category, in the runtime's lower-case
 *  vocabulary (`door`, `terminal`, `generator`, `trigger_zone`; `../map-object-address.ts` is the one
 *  grammar). Writing the category a second time as an argument is what could disagree with the address,
 *  so it is read from the address and nowhere else. An address no reader could parse is refused here
 *  rather than shipped as a mount that can never match anything. */
export function mapObjectAttachments(...addresses: readonly string[]): ForgePlanAttachment[] {
    return addresses.map(address => {
        const parsed = parseMapObjectAddress(address);
        if (!parsed) throw new Error(t('mapPackageUi.mapObjectAddressLiteralMalformed', {address: String(address)}));
        return {kind: 'map-object' as const, category: parsed.category, reference: address};
    });
}
/** One equipment state's mount target: the official gear block it is built from, so the behaviour
 *  runs for every instance of that block. `blockId` is the state's own official block
 *  id — the persistentID the package writes onto the exported gear blocks (site/workshop-data.ts)
 *  and the same id the package writes as `weaponId` — and the contract spells the `gear-block`
 *  reference as that official block id, so the decimal text is the spelling both sides share. */
export function equipmentAttachments(state: {blockId?: number | null}, document?: GraphDocument): ForgePlanAttachment[] {
    const reference = String(state?.blockId ?? '');
    return document ? equipmentBehaviorAttachments(document, reference) : [{kind: 'gear-block', reference}];
}
/** 导出编号表：关卡 id → （`<块类型>:<编译期编号>` → 块在包里拿到的 persistentID），由 `map-game.ts` 的
 *  `nativeExportNumbering` 产出。编号是包级的（整份 Rundown 按关卡顺序、按类型单调递增），所以只算一次、两处读。 */
type NativeExportNumbering = ReadonlyMap<string, ReadonlyMap<string, number>>;
/** 作者敌人变体块 id → 它在包里拿到的 persistentID 十进制文本。同一个变体放进两关时两个编号都在，
 *  计划在每一关都派发。 */
export type EnemyVariantExports = ReadonlyMap<string, readonly string[]>;

/** 本次导出的变体编号：逐关读工程里真实的 `Enemy` 变体块与它编译出来的绑定，编号取这一关的导出编号。
 *  工程里没有、或没进这次导出的变体不会出现在表里——编译计划时点名拒绝，而不是把块 id 写进计划。 */
export function enemyVariantExports(
    levels: readonly {id: string; project: MapProject; bindings: {blocks: Record<string, {type: string; id: number}>}}[],
    numbering: NativeExportNumbering
): EnemyVariantExports {
    const exports = new Map<string, string[]>();
    for (const level of levels) {
        const exported = numbering.get(level.id);
        if (!exported) continue;
        for (const block of level.project?.native?.blocks ?? []) {
            if (block?.type !== 'Enemy') continue;
            const binding = level.bindings?.blocks?.[block.id];
            const shipped = binding ? exported.get(binding.type + ':' + binding.id) : undefined;
            if (shipped === undefined) continue;
            exports.set(block.id, [...(exports.get(block.id) ?? []), String(shipped)]);
        }
    }
    return exports;
}
/** ForgeEnemy 读的敌人配置文档：每个带配置（外观、部位、背击）的作者变体块，按它在这次导出里拿到的每个编号
 *  各写一项。没有变体带配置时返回 null，包里就不放这个文件。 */
export async function enemyAppearanceDocument(
    levels: readonly {id: string; project: MapProject; bindings: {blocks: Record<string, {type: string; id: number}>}}[],
    numbering: NativeExportNumbering,
    authorId: string
): Promise<string | null> {
    const enemies = new Map<number, unknown>();
    for (const level of levels) {
        const emitted = numbering.get(level.id);
        const resolve = (value: unknown, path: string[], name: string): unknown => {
            if (Array.isArray(value))
                return value.map(child => resolve(child, path, isRecord(child) && typeof child.SourceName === 'string' ? child.SourceName : name));
            if (!isRecord(value)) return value;
            if (value.$ref !== undefined) {
                if (Object.keys(value).length !== 2 || value.$ref !== 'block' || typeof value.id !== 'string')
                    throw Error(t('enemy.spawning.referenceInvalid', {name}));
                const binding = level.bindings.blocks[value.id],
                    id = binding && emitted?.get(binding.type + ':' + binding.id);
                const field = path.at(-1),
                    expected =
                        path[0] === 'blocks' && path[1] === 'forge.enemySpawning' && path[2] === 'Attacks'
                            ? (
                                  {
                                      Group: 'EnemyGroup',
                                      Population: 'EnemyPopulation',
                                      WaveSettings: 'SurvivalWaveSettings',
                                      WavePopulation: 'SurvivalWavePopulation'
                                  } as Record<string, string>
                              )[field ?? '']
                            : undefined;
                if (id === undefined || (expected && binding.type !== expected)) throw Error(t('enemy.spawning.referenceInvalid', {name}));
                return id;
            }
            return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolve(child, [...path, key], name)]));
        };
        for (const block of level.project.native?.blocks ?? []) {
            if (block.type !== 'Enemy' || (!block.profile && !block.models)) continue;
            const binding = level.bindings.blocks[block.id],
                id = binding && emitted?.get(binding.type + ':' + binding.id);
            const name = typeof block.fields.name === 'string' ? block.fields.name : level.project.name;
            if (!binding || binding.type !== 'Enemy') throw Error(t('enemy.spawning.referenceInvalid', {name}));
            if (id === undefined) continue;
            if (enemies.has(id)) throw Error(t('enemy.spawning.identityConflict', {name}));
            const models = block.models ? await assertCompiledModelCatalog(block.models, 'enemy') : undefined;
            // authorId / displayName are for people and logs only: ForgeEnemy names the type `<authorId>_<displayName>_<enemyType>`.
            enemies.set(id, {
                enemyType: id,
                authorId,
                ...(typeof block.fields.name === 'string' ? {displayName: block.fields.name} : {}),
                ...(resolve(block.profile ?? {blocks: {}}, [], name) as object),
                ...models
            });
        }
    }
    if (!enemies.size) return null;
    const rows = [...enemies.entries()].sort(([a], [b]) => a - b).map(([, row]) => row);
    return JSON.stringify({schemaVersion: formatVersion, enemies: rows}, null, 2) + '\n';
}
/** 作者敌人变体外观在包里的位置：ForgeEnemy 读取每个插件目录下的 `forge/enemies/*.forge`。 */
export const enemyAppearancePath = mapPluginFolder + '/forge/enemies/authored.forge';
/** 计划挂载目标的最终拼写：官方类型本来就是十进制文本，原样带走；作者变体换成包分配给那一块的编号。
 *  变体没有编号（不在这次导出里，或已被删除）时点名拒绝——计划里写块 id 会在游戏里永不派发。
 *  换过编号后整表重新按 (kind, category, reference) 归并：十进制拼写与原块 id 的字母序不同，
 *  照原顺序留着就是一份乱序的挂载表，编译器会拒收。 */
export function planAttachments(attachments: readonly ForgePlanAttachment[], variants: EnemyVariantExports = new Map()): ForgePlanAttachment[] {
    return mergePlanAttachments(
        ...attachments.map(row => {
            if (row.kind !== 'enemy-type' || decimalEnemyId.test(row.reference)) return [row];
            const shipped = variants.get(row.reference);
            if (!shipped?.length) throw new Error(t('mapPackageUi.enemyTypeVariantNotExported', {id: row.reference}));
            return shipped.map(reference => ({kind: 'enemy-type' as const, reference}));
        })
    );
}

/** 一个计划挂载目标在挂载判定里是什么宿主，连同报错时说出的名字。装备块按消费它的装备域分（枪、工具、消耗品）；
 *  地图对象按地址自己的类别。 */
function attachmentMountHost(attachment: ForgePlanAttachment, domain: ResourceDomain): {host: BehaviorMountHost; name: string} | null {
    if (attachment.kind === 'gear-block') return isEquipmentHost(domain) ? {host: {kind: domain}, name: t('logic.domain.' + domain)} : null;
    if (attachment.kind === 'enemy-type') return {host: {kind: 'enemy'}, name: t('logic.domain.enemy')};
    if (attachment.kind === 'level') return {host: {kind: 'level'}, name: t('mapLevelObjects.category.level')};
    if (attachment.kind === 'player') return {host: {kind: 'player'}, name: t('mapLevelObjects.category.player')};
    const category = parseMapObjectAddress(attachment.reference)?.category;
    return category ? {host: {kind: 'map', category}, name: t('mapLevelObjects.category.' + category)} : null;
}

const behaviorUsageKey = (domain: ResourceDomain, reference: {id: string; revision: string}): string =>
    domain + '\0' + reference.id + '\0' + reference.revision;

/** One behavior definition joins the usage map with its consumer's mount targets; two consumers
 *  naming the same target are one target, so the same (domain, resource) stays one plan. Exported
 *  because a feature instance mounts its own generated behaviors by name, not through a library. */
export function addBehaviorUsage(
    usage: BehaviorUsage,
    domain: ResourceDomain,
    row: {
        reference?: {id: string; revision: string};
        document: GraphDocument;
        levelVariables?: readonly ForgeLevelVariableBinding[];
        mapObjectLevels?: readonly string[];
    },
    attachments: readonly ForgePlanAttachment[]
): void {
    const levelVariables = row.levelVariables?.length ? [...structuredClone(row.levelVariables)].sort((a, b) => runtimeOrder(a.node, b.node)) : undefined;
    const reference = usage.reference(row),
        key = behaviorUsageKey(domain, reference) + (levelVariables ? '\0' + canonicalProjectionJson(levelVariables) : '');
    const existing = usage.get(key);
    if (existing) {
        usage.set(key, {
            ...existing,
            attachments: mergePlanAttachments(existing.attachments, attachments),
            ...(row.mapObjectLevels ? {mapObjectLevels: [...new Set([...(existing.mapObjectLevels ?? []), ...row.mapObjectLevels])]} : {})
        });
    } else {
        const document = usage.document({reference, document: row.document});
        usage.set(key, {
            domain,
            reference,
            document,
            attachments: mergePlanAttachments(attachments),
            ...(levelVariables ? {levelVariables} : {}),
            ...(row.mapObjectLevels ? {mapObjectLevels: [...row.mapObjectLevels]} : {})
        });
    }
}

/** Sync: the behaviours were locked (revision computed, audio verified) when the usage map was
 *  built (`createBehaviorUsage`); export only needs the domain-consumer check, plus dedup of the
 *  same (domain, resource) across many owners.
 *  `attachments` are the mount targets of the consumer that uses the behaviour; the
 *  behaviour graph never says where it hangs, and a second consumer adds its own. */
export function collectBehaviorUsage(usage: BehaviorUsage, input: unknown, domain: ResourceDomain, attachments: readonly ForgePlanAttachment[]): void {
    if (input === undefined) return;
    const library = validateBehaviorConsumer(input, domain);
    for (const row of library.definitions) {
        // 每个挂载目标都是一个宿主：挂在武器、敌人、整关上的行为按同一条判定核对（`behaviorHostMisfit`），
        // 展开复合模块后的图里一张听不到宿主的触发卡就是一份永远不响的计划，点名拒绝。
        const document = usage.document(row);
        for (const attachment of attachments) {
            const host = attachmentMountHost(attachment, domain),
                misfit = host && behaviorHostMisfit(document, host.host);
            if (misfit) throw new Error(behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, host.name)));
        }
        const targets = attachments.flatMap(attachment => {
            if (attachment.kind !== 'gear-block') return [attachment];
            const targets = equipmentBehaviorAttachments(document, attachment.reference);
            if (attachment.port !== undefined && !targets.some(row => row.port === attachment.port))
                throw Error(`attachment-port: Equipment holder relation differs from this behaviour: ${document.id}.${attachment.port}`);
            return targets;
        });
        addBehaviorUsage(usage, domain, row, targets);
    }
}

function freezeCompilationInput<T>(value: T): T {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        for (const child of Object.values(value)) freezeCompilationInput(child);
        Object.freeze(value);
    }
    return value;
}
function snapshotBehaviorSource(source: ForgeBehaviorSource): ForgeBehaviorSource {
    const {domain, reference, document, attachments, levelVariables, mapObjectLevels} = source;
    const snapshot = {
        domain,
        reference: structuredClone(reference),
        document: freezeForgeJson(readGraphDocument(document)),
        attachments: structuredClone(attachments),
        ...(levelVariables === undefined ? {} : {levelVariables: structuredClone(levelVariables)}),
        ...(mapObjectLevels ? {mapObjectLevels: structuredClone(mapObjectLevels)} : {})
    };
    runtimeFields(snapshot.reference, ['id', 'revision'], 'behavior source');
    runtimeText(snapshot.reference.id, 'behavior source.id');
    runtimeText(snapshot.reference.revision, 'behavior source.revision');
    if (snapshot.levelVariables !== undefined) {
        if (!Array.isArray(snapshot.levelVariables)) throw Error('variable-identity: Invalid registered variable references');
        const nodes = new Set<string>();
        for (const row of snapshot.levelVariables) {
            runtimeFields(row, ['node', 'package', 'level', 'id', 'type', 'initial'], 'behavior source.levelVariables');
            runtimeText(row.node, 'registered variable.node');
            runtimeText(row.package, 'registered variable.package');
            runtimeText(row.level, 'registered variable.level');
            runtimeText(row.id, 'registered variable.id');
            runtimeText(row.type, 'registered variable.type');
            if (nodes.has(row.node)) throw Error('variable-identity: Repeated registered declaration binding: ' + row.node);
            nodes.add(row.node);
            runtimePlanVariables([{id: 'variable.registered', scope: 'level', type: row.type, initial: row.initial}], 'behavior source.levelVariables');
        }
    }
    // Author variants still have their authored target here; syntax/canonical order is checked after
    // synchronous remapping below, before the first asynchronous plan-id hash.
    validateBehaviorConsumerDocument(snapshot.document, snapshot.domain);
    return freezeCompilationInput(snapshot);
}

export async function compileForgeBehaviorPlans(
    sources: Iterable<ForgeBehaviorSource>,
    options: ForgePlanCompileOptions = {}
): Promise<CompiledContentFiles & {dependencies: string[]; providerIds: string[]; attachmentKinds: string[]}> {
    // Snapshot every row and target mapping before any await, including later iterator rows. Caller
    // edits after this function returns its promise cannot change what is checked, hashed or compiled.
    const enemyVariants = options.enemyVariants === undefined ? undefined : new Map([...options.enemyVariants].map(([id, values]) => [id, [...values]]));
    const projectResources = structuredClone(options.projectResources ?? []);
    const nativeNumberFor = options.nativeNumberFor;
    const mapObjects = (options.mapObjects ?? []).map(({project, bindings, exportedIds, scanTargets, startFog}) => ({
        project: cloneForgeSnapshot(project),
        bindings: structuredClone(bindings),
        ...(startFog !== undefined ? {startFog} : {}),
        ...(exportedIds ? {exportedIds: structuredClone(exportedIds)} : {}),
        ...(scanTargets ? {scanTargets: structuredClone(scanTargets)} : {})
    }));
    const list = [...sources].map(snapshotBehaviorSource).map(source => {
        const attachments = planAttachments(source.attachments, enemyVariants);
        runtimeAttachments(attachments, 'behavior source.attachments');
        return freezeCompilationInput({...source, attachments});
    });
    const files: Record<string, string | Uint8Array> = {};
    const dependencies = new Set<string>();
    // Every binding provider id a shipped plan actually pins (compiled.plan.bindings[].providerId):
    // the one authoritative "who ships this" field, used to derive base package dependencies
    // (site/forge/base-packages.ts) without guessing from behavior or node names.
    const providerIds = new Set<string>();
    // Every mount kind the shipped plans actually name (compiled.plan.attachments[].kind). The
    // package that owns a kind registers the matcher the runtime asks at dispatch, so it becomes a
    // dependency of the Rundown package even when none of the plan's bindings belong to it.
    const attachmentKinds = new Set<string>();
    const sizes: ForgePlanSize[] = [];
    const planBounds: ForgePlanEventBounds[] = [];
    const audioClips: CustomSound[] = [...(options.extraAudio ?? [])];
    const triggerLabels = new Map<string, string>();
    // The same list feeds the plans and the audio resources, so a one-shot iterator is read once.
    let completed = 0;
    for (const source of list) {
        const started = performance.now();
        let addressed = resolveMapObjectReferences(source.document, mapObjects, source.mapObjectLevels);
        addressed = resolveBehaviorFogReferences(addressed, mapObjects, source.mapObjectLevels, nativeNumberFor);
        if (hasNativeScanResources(addressed)) {
            addressed = readGraphDocument(addressed);
            mapResourceValues(addressed, (kind, value, many) =>
                resolveNativeScanResource(kind, value, mapObjects, source.mapObjectLevels, nativeNumberFor, 'export', many)
            );
        }
        const document = projectResources.length
            ? pinProjectResourceReferences(
                  addressed,
                  projectResources,
                  [],
                  source.attachments.filter(row => row.kind === 'level' || row.kind === 'player').map(row => row.reference)
              )
            : addressed;
        const reference = document === source.document ? source.reference : {id: source.reference.id, revision: await graphDocumentRevision(document)};
        // 作者变体的挂载目标在这里定稿：官方类型是十进制文本，变体换成包里分配给那一块的编号，
        // 与 `EnemyPopulation.RoleDatas[].Enemy` 同一份导出编号。
        const attachments = source.attachments;
        const planId = await forgePlanId(source.domain, reference, attachments, source.levelVariables);
        const levelVariables = await Promise.all(
            (source.levelVariables ?? []).map(async row => ({
                node: row.node,
                key: await runtimeLevelVariableIdentity(row.package, row.level, row.id),
                type: row.type,
                initial: row.initial
            }))
        );
        let compiled;
        try {
            // The one export gate every consumer shares: the behaviour editor's own export
            // (compileGraphDocument) calls the same function, so a plan the map package ships and a
            // plan the editor shows are refused with the same reason key, reason and replacements.
            // `source.document` 已经在 `BehaviorUsage` 里展开过复合模块。
            assertExportableGraphDocument(document);
            compiled = compileForgeEnginePlan({...document.graph, domain: source.domain}, graphDocumentManifest(document), {
                planId,
                resource: reference,
                limits: document.limits,
                attachments,
                ...(levelVariables.length ? {levelVariables} : {})
            });
        } catch (error) {
            // The compiler's `code: detail` message is for the log; the author reads the sentence for that code.
            throw new Error(runtimePlanRefusalText(errorMessage(error), behaviorDisplayName(source.document)), {
                cause: error
            });
        }
        // Resident native stages have no added executable work. This applies to any author's idle
        // entry, after the same source, contract, mount and compiler checks; no stock-content handler.
        if (!compiled.plan.entrypoints.length) {
            options.progress?.update(++completed, list.length, {itemElapsedMs: performance.now() - started});
            continue;
        }
        audioClips.push(...referencedCustomSounds({audio: document.audio, plan: compiled.plan}));
        const contents = compiled.semanticJson;
        const bytes = new TextEncoder().encode(contents).byteLength;
        sizes.push({name: behaviorDisplayName(source.document), bytes});
        const path = forgePlansFolder + '/' + planId + '.plan.forge';
        if (files[path] !== undefined && files[path] !== contents) throw new Error(t('authoringMessages.englisherrors.packageConflict'));
        files[path] = contents;
        for (const dependency of compiled.plan.dependencies) dependencies.add(dependency);
        for (const row of graphDocumentManifest(document).registry.bindings) if (compiled.plan.bindings.includes(row.id)) providerIds.add(row.providerId);
        for (const attachment of compiled.plan.attachments) attachmentKinds.add(attachment.kind);
        planBounds.push({name: behaviorDisplayName(source.document), levels: mountedLevels(compiled.plan.attachments), bounds: compiled.eventBounds});
        const registry = graphDocumentRegistry(document);
        for (const bound of compiled.eventBounds)
            if (!triggerLabels.has(bound.capability)) {
                const capability = registry.getCapability(bound.capability);
                triggerLabels.set(bound.capability, localized({zh: undefined, en: capability?.labelEn}) ?? capability?.label ?? bound.capability);
            }
        options.progress?.update(++completed, list.length, {itemElapsedMs: performance.now() - started});
    }
    assertForgePlanBudget(sizes);
    assertForgeEventBudget(planBounds, capability => triggerLabels.get(capability));
    // 自定义音频只打包最终计划实际引用的段，路径是 `forge/resources/<revision>.ogg`（与图片、网格同一条路）；
    // 同路径内容不同的冲突由 `customSoundResourceFiles` 点名拒绝，不静默覆盖。
    const animations = new Map((options.extraAnimations ?? []).map(row => [row.reference.id, row]));
    for (const [path, contents] of Object.entries(await customAnimationResourceFiles(animations.values(), mapPluginFolder, options.resources))) {
        files[path] = contents;
    }
    Object.assign(files, await customSoundResourceFiles(audioClips, mapPluginFolder, options.resources));
    return {files, dependencies: [...dependencies].sort(), providerIds: [...providerIds].sort(), attachmentKinds: [...attachmentKinds].sort()};
}
