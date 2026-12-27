import {packageLimits} from './generated/wire.ts';
import {contentErrorCodes} from './diagnostic-codes.data.ts';
import {
    contentIdInRange,
    contentIdsTable,
    ensureContentIds,
    isLocalContentId,
    issuedContentId,
    type IssuedContentId,
    type WorkContentIds
} from './content-ids.ts';
import {sha256Bytes} from './lib/hash.ts';
import {isRelative, isRelativeFile} from './lib/posix-path.ts';
import {
    type ContentPackDomain,
    contentPackNamePattern,
    contentEntryIdPattern,
    contentPackVersionPattern,
    packIdPattern,
    parseStableContentId,
    dependencyNamePattern,
    thunderstoreManifestProblem,
    thunderstoreManifestText
} from './content-identity.ts';
import {assertPlayerPackageFiles} from './content-pack-transport.ts';
import {preloadDataResources} from './lib/data-resource.ts';
import {editorDataResources} from './lib/data-resource-paths.ts';
import {communityDependencyPins, contentPackDependencies, type CommunityPackage} from './content-pack-dependencies.ts';
import {authorExtraDependencyLocks, readExtraDependencyLocks, type ExtraDependencyLock} from './extra-dependency-locks.ts';
import type {JsonValue} from './contracts.ts';
import {forgeRelease} from './forge-release.ts';
import {assertForgePlanBudget} from './map/map-forge-plans.ts';
import {forgePlansFolder, mapPluginFolder} from './map/map-plugin-folder.ts';
import {minBasePackageVersion} from './base-packages.ts';
import {hasMessage, t} from '../shared/i18n/i18n.ts';
import {loadNativeSchema} from './map/native-schema.ts';
import {
    addedPartResourceRoots,
    authoredOriginalResourceRoots,
    loadOriginalResourceBlocks,
    resolveOriginalResourceClosure,
    readOriginalAssetReference,
    originalAssetKey
} from './resource-native.ts';
import {errorMessage, isRecord, jsonFileText} from './json.ts';
import {assertCompiledModelCatalog} from './model-assembly.ts';
import {nativeBlockName} from './map/map-native-identity.ts';
import {assertPackageResources} from './package-resource-check.ts';

// 内容包（合同 §3.2 I-PACK「内容包」）：武器、敌人、行为编辑器各自导出的独立 Thunderstore 包。
// 条目身份是 `<团队>-<包名>/<条目 id>`；数字 persistentID 从这个稳定 ID 确定性派生，包里不写原版数字 ID。
// 派生算法、文件布局与拒绝码和 ForgeEngine 的 `Mods/ForgeEngine/GameBindings/ContentPackDiscovery.cs` 相同，
// 只有一处不一致待两端对齐：子块 id 这里接受 `<条目>#<类型>:<键>` 和同类型多行，游戏端发现阶段只接受每类型一行 `<条目>#<类型>`。

/** A content entry owns its primary block and namespaced child rows. `key` permits several rows of one native type. */
export function contentDataBlockId(entryId: string, type: string, primaryType: string, key?: string): string {
    if (!parseStableContentId(entryId) || !/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(type)) throw Error('Invalid content block identity');
    if (key !== undefined && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(key)) throw Error('Invalid content block identity key');
    return type === primaryType && key === undefined ? entryId : `${entryId}#${type}${key === undefined ? '' : ':' + key}`;
}
export interface DataBlockIdentitySource {
    nativeId: number;
    sourceId: number;
    expeditionId?: string;
}
export interface DataBlockIdentity {
    id: string;
    type: string;
    name?: string;
    owner?: string;
    source?: DataBlockIdentitySource;
}
interface VanillaDataBlockIdentity {
    type: string;
    id: number;
    name?: string;
    owner?: string;
}
export interface DataBlockIdentityConflict extends ContentRejection {
    blocks: {id: string; type: string; persistentID: number; name: string; owner: string; source?: DataBlockIdentitySource}[];
}
/** The same named refusal is available to the package writer and its review caller. */
export class DataBlockIdentityError extends Error {
    readonly code = 'content-id-collision';
    constructor(readonly conflicts: readonly DataBlockIdentityConflict[]) {
        const describe = (row: DataBlockIdentityConflict['blocks'][number]) => {
            const key =
                row.type === 'Rundown'
                    ? 'common.kind.rundown'
                    : row.type === 'Item'
                      ? 'logic.resourceKind.item'
                      : row.type === 'Enemy'
                        ? 'logic.resourceKind.enemy'
                        : row.type === 'PlayerOfflineGear'
                          ? 'logic.resourceKind.weapon'
                          : 'mapGameUi.nativeField.' + row.type;
            const type = hasMessage(key) ? t(key) : row.type.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
            return t('authoringMessages.contentPack.blockLine', {owner: row.owner, type, name: row.name, id: row.persistentID});
        };
        super(
            t('authoringMessages.englisherrors.packageConflict') +
                '\n' +
                conflicts[0].blocks.map(describe).join(t('authoringMessages.contentPack.conflictsWith'))
        );
        this.name = 'DataBlockIdentityError';
    }
}
export function validateDataBlockIdentities(
    entries: readonly DataBlockIdentity[],
    vanilla: readonly VanillaDataBlockIdentity[] = []
): DataBlockIdentityConflict[] {
    const rejected: DataBlockIdentityConflict[] = [];
    const groups = new Map<string, DataBlockIdentityConflict['blocks']>();
    const identities = new Map<string, DataBlockIdentityConflict['blocks']>();
    const originals = new Map(vanilla.map(row => [`${row.type}:${row.id}`, row]));
    for (const entry of entries) {
        const stableId = entry.id.split('#', 1)[0]!;
        if (!parseStableContentId(stableId)) throw Error(`Invalid stable DataBlock id: ${entry.id}`);
        const number = issuedContentId(entry.id, entry.type);
        const block = {
            id: entry.id,
            type: entry.type,
            persistentID: number,
            name: entry.name ?? entry.id,
            owner: entry.owner ?? parseStableContentId(stableId)!.pack,
            ...(entry.source ? {source: entry.source} : {})
        };
        const key = entry.type + ':' + number,
            rows = groups.get(key) ?? [];
        rows.push(block);
        groups.set(key, rows);
        const claims = identities.get(entry.id) ?? [];
        claims.push(block);
        identities.set(entry.id, claims);
        const original = originals.get(`${entry.type}:${number}`);
        if (original) {
            const other = `vanilla:${entry.type}/${number}`;
            rejected.push({
                code: 'content-id-collision',
                entry: entry.id,
                other,
                detail: `${entry.id} conflicts with ${other}.`,
                blocks: [
                    block,
                    {
                        id: other,
                        type: entry.type,
                        persistentID: number,
                        name: original.name ?? other,
                        owner: original.owner ?? t('authoringMessages.contentPack.original')
                    }
                ]
            });
        }
    }
    for (const rows of groups.values())
        if (rows.length > 1)
            for (const row of rows) {
                const ids = rows.map(value => value.id).sort();
                const other = ids.filter(value => value !== row.id).join(',');
                rejected.push({
                    code: 'content-id-collision',
                    entry: row.id,
                    other,
                    detail: `${ids.join(' and ')} derive ${row.type} persistentID ${row.persistentID}; all are rejected.`,
                    blocks: rows
                });
            }
    // A stable identity owns one row, including across the UInt16 and UInt32 namespaces.
    // The native Rundown reader rejects duplicate stable IDs before materializing references.
    for (const [id, rows] of identities)
        if (new Set(rows.map(row => row.type)).size > 1)
            for (let count = rows.length; count > 0; count--)
                rejected.push({
                    code: 'content-id-collision',
                    entry: id,
                    other: id,
                    detail: `${id} is claimed by multiple block types; all are rejected.`,
                    blocks: rows
                });
    return rejected.sort((a, b) => (a.entry < b.entry ? -1 : a.entry > b.entry ? 1 : 0));
}

/** `<团队>-<包名>`：包身份，也是 manifest.json 依赖里的名字部分。 */
export function contentPackId(team: string, name: string): string {
    if (
        typeof team !== 'string' ||
        typeof name !== 'string' ||
        contentPackNamePattern.exec(team)?.[0] !== team ||
        contentPackNamePattern.exec(name)?.[0] !== name
    )
        throw Error(t('contentPack.error.packName'));
    return team + '-' + name;
}
export function stableContentId(pack: string, entry: string): string {
    if (typeof pack !== 'string' || packIdPattern.exec(pack)?.[0] !== pack) throw Error(t('contentPack.error.packName'));
    if (typeof entry !== 'string' || contentEntryIdPattern.exec(entry)?.[0] !== entry) throw Error(t('contentPack.error.entryId'));
    return pack + '/' + entry;
}
interface ContentPackNameConflict {
    package: string;
    other: string;
}
/** Export-set policy only. Distinct installed namespaces may share a technical name. */
export function validateExportContentPackNames(packages: readonly string[]): ContentPackNameConflict[] {
    const names = new Map<string, string[]>();
    for (const pack of [...new Set(packages)].sort()) {
        if (typeof pack !== 'string' || packIdPattern.exec(pack)?.[0] !== pack) throw Error('Invalid export package identity: ' + pack);
        const name = pack.slice(pack.indexOf('-') + 1).toLowerCase(),
            rows = names.get(name) ?? [];
        rows.push(pack);
        names.set(name, rows);
    }
    return [...names.values()]
        .filter(rows => rows.length > 1)
        .flatMap(rows => rows.map(pack => ({package: pack, other: rows.filter(other => other !== pack).join(',')})))
        .sort((a, b) => (a.package < b.package ? -1 : a.package > b.package ? 1 : 0));
}
export class ContentPackNameError extends Error {
    readonly code = 'content-package-name-collision';
    constructor(readonly conflicts: readonly ContentPackNameConflict[]) {
        super(
            t('authoringMessages.englisherrors.packageConflict') +
                '\n' +
                conflicts.map(row => row.package).join(t('authoringMessages.contentPack.conflictsWith'))
        );
        this.name = 'ContentPackNameError';
    }
}
export function assertUniqueContentPackNames(packages: readonly string[]): void {
    const conflicts = validateExportContentPackNames(packages);
    if (conflicts.length) throw new ContentPackNameError(conflicts);
}

export interface ContentEntry {
    id: string;
    domain: ContentPackDomain;
    name: string;
    /** 这条条目用到的其他条目的稳定 ID；别的包的条目只能经由 manifest.json 的精确依赖引用。 */
    references: string[];
    content: {[key: string]: JsonValue};
}
/** Read only the shared native identity header; the owning domain validates the complete payload.
 * Headerless discovery records retain their generic identity, but cannot prove native registration. */
export function contentEntryDataBlockIdentities(entry: Pick<ContentEntry, 'id' | 'domain' | 'content'>): {id: string; type: string}[] {
    if ((entry.domain !== 'enemy' && entry.domain !== 'weapon') || !Object.hasOwn(entry.content, 'blocks')) return [];
    const blocks = entry.content.blocks;
    if (!Array.isArray(blocks) || blocks.length < 1 || blocks.length > 64) throw Error('Native block header must contain 1–64 blocks.');
    const rows: {id: string; type: string}[] = [],
        ids = new Set<string>();
    for (const block of blocks) {
        const childPrefix = isRecord(block) && typeof block.type === 'string' ? `${entry.id}#${block.type}` : '';
        const childKey =
            isRecord(block) && typeof block.id === 'string' && block.id.startsWith(childPrefix + ':') ? block.id.slice(childPrefix.length + 1) : null;
        if (
            !isRecord(block) ||
            typeof block.id !== 'string' ||
            typeof block.type !== 'string' ||
            /^[A-Za-z][A-Za-z0-9]{0,63}$/.exec(block.type)?.[0] !== block.type ||
            ids.has(block.id) ||
            (block.id !== entry.id && block.id !== childPrefix && (childKey === null || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(childKey)))
        )
            throw Error('Invalid native block header.');
        ids.add(block.id);
        rows.push({id: block.id, type: block.type});
    }
    const primary = rows.filter(block => block.id === entry.id);
    if (primary.length !== 1) throw Error('Native block header requires exactly one primary block.');
    if (entry.domain === 'enemy' ? primary[0].type !== 'Enemy' : !['PlayerOfflineGear', 'Item'].includes(primary[0].type))
        throw Error('Native block header has an invalid primary type for ' + entry.domain + '.');
    return rows;
}
/** Every native block of an entry gets its readable game name (`nativeBlockName`: author ID, work name, issued number); the game
 *  publishes the block under it and finds it by number. Call after the numbers are issued. */
export function nameContentEntryBlocks(entry: ContentEntry, authorId: string): ContentEntry {
    const blocks = entry.content.blocks;
    if (!Array.isArray(blocks) || !contentEntryDataBlockIdentities(entry).length) return entry;
    return {
        ...entry,
        content: {
            ...entry.content,
            blocks: blocks.map(block =>
                !isRecord(block) || typeof block.id !== 'string' || typeof block.type !== 'string' || !isRecord(block.fields)
                    ? block
                    : {
                          ...block,
                          fields: {...block.fields, name: nativeBlockName(block.type, undefined, entry.name, issuedContentId(block.id, block.type), authorId)}
                      }
            )
        }
    };
}
/** A native entry has its primary block's real number, never a second generic content number. */
export function issuedContentEntryId(entry: Pick<ContentEntry, 'id' | 'domain' | 'content'>): number {
    const primary = contentEntryDataBlockIdentities(entry).find(block => block.id === entry.id);
    return issuedContentId(entry.id, primary?.type ?? '');
}

export interface ContentPackDescription {
    /** `<团队>-<包名>` */
    package: string;
    version: string;
    /** manifest.json 的依赖，逐字相同：`<团队>-<包名>-<三段版本>`。 */
    dependencies: string[];
    entries: ContentEntry[];
    /** Site-issued numbers by stable entry or block id, one per block the entries declare. */
    ids?: Readonly<Record<string, number>>;
    /** Explicit Thunderstore additions, separate from the verified Forge source closure. */
    extraDependencyLocks?: readonly ExtraDependencyLock[];
}

export const contentRejectionCodes = contentErrorCodes;
type ContentRejectionCode = (typeof contentRejectionCodes)[keyof typeof contentRejectionCodes];
interface ContentRejection {
    code: ContentRejectionCode;
    entry: string;
    detail: string;
    other?: string;
}
interface ContentValidation {
    accepted: {id: string; persistentId: number}[];
    rejections: ContentRejection[];
}

const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Iterative passes mirror native startup cycle membership without recursive stack growth. A self reference
 *  uses the entry's own derived identity; only cycles between distinct entries are refused. */
function contentReferenceCycles(references: ReadonlyMap<string, readonly string[]>): Set<string>[] {
    const edges = new Map(
        [...references].map(([id, refs]) => [id, [...new Set(refs.filter(next => next !== id && references.has(next)))].sort(ordinal)] as const)
    );
    const inverse = new Map<string, string[]>([...references.keys()].map(id => [id, []]));
    for (const [id, targets] of edges) for (const target of targets) inverse.get(target)!.push(id);
    const visited = new Set<string>(),
        finished: string[] = [];
    for (const root of [...references.keys()].sort(ordinal)) {
        const pending: {id: string; finish: boolean}[] = [{id: root, finish: false}];
        while (pending.length) {
            const step = pending.pop()!;
            if (step.finish) {
                finished.push(step.id);
                continue;
            }
            if (visited.has(step.id)) continue;
            visited.add(step.id);
            pending.push({id: step.id, finish: true});
            for (const target of [...edges.get(step.id)!].reverse()) if (!visited.has(target)) pending.push({id: target, finish: false});
        }
    }
    const assigned = new Set<string>(),
        cycles: Set<string>[] = [];
    for (const root of finished.reverse()) {
        if (assigned.has(root)) continue;
        assigned.add(root);
        const component = new Set<string>(),
            pending = [root];
        while (pending.length) {
            const id = pending.pop()!;
            component.add(id);
            for (const target of inverse.get(id)!)
                if (!assigned.has(target)) {
                    assigned.add(target);
                    pending.push(target);
                }
        }
        if (component.size > 1) cycles.push(component);
    }
    return cycles.sort((a, b) => ordinal([...a].sort(ordinal)[0]!, [...b].sort(ordinal)[0]!));
}

/** 一组包放在一起时哪些条目能用。规则与模组加载逐条相同：
 *  1. 同一个包出现两次、条目 id 不合语法或不属于自己的包、同一个稳定 ID 出现两次、引用拼写不合语法 → `content-invalid`；
 *  2. 两个不同的稳定 ID 在同一原生块类型（非原生条目共用内容身份空间）派生出同一个数字 → 双方都 `content-id-collision`，`other` 点名对方，不按顺序让一方胜出；
 *     撞的是本机号段的号 → 撞号各包的全部条目都 `content-id-local-collision`，`other` 点名对方包；
 *  3. 引用别的包：manifest.json 没声明这个包、声明了但没有这个包、或装的不是声明的版本 → `content-dependency-missing`；
 *  4. 引用条目不存在 → `content-entry-missing`；不同条目组成循环 → `content-reference-cycle`，自引用保留。
 *  5. 目标条目自己被拒 → `content-entry-missing`（逐轮传递到不动点）。
 *  每条条目最多一条拒绝（按上面顺序取第一条），结果按稳定 ID ordinal 排序。
 *  `published`：导出写下的社区作品依赖（精确版本），不在这组包里时算作已有，它的条目在安装处核对。 */
export function validateContentPacks(packs: readonly ContentPackDescription[], published: ReadonlySet<string> = new Set()): ContentValidation {
    const rejected = new Map<string, ContentRejection>();
    const reject = (code: ContentRejectionCode, entry: string, detail: string, other?: string) => {
        if (!rejected.has(entry)) rejected.set(entry, {code, entry, detail, ...(other !== undefined ? {other} : {})});
    };
    const packCount = new Map<string, number>();
    for (const pack of packs) packCount.set(pack.package, (packCount.get(pack.package) ?? 0) + 1);
    const idCount = new Map<string, number>();
    for (const pack of packs) for (const entry of pack.entries) idCount.set(entry.id, (idCount.get(entry.id) ?? 0) + 1);
    const installed = new Map<string, ContentPackDescription>();
    for (const pack of packs) {
        if (packCount.get(pack.package) !== 1) {
            for (const entry of pack.entries) reject(contentRejectionCodes.invalid, entry.id, `Package ${pack.package} is installed more than once.`);
            continue;
        }
        installed.set(pack.package, pack);
        try {
            readExtraDependencyLocks(
                pack.extraDependencyLocks,
                pack.package,
                pack.dependencies,
                pack.entries.flatMap(entry => entry.references)
            );
        } catch (error) {
            for (const entry of pack.entries) reject(contentRejectionCodes.invalid, entry.id, errorMessage(error));
        }
        for (const entry of pack.entries) {
            const parsed = parseStableContentId(entry.id);
            if (!parsed || parsed.pack !== pack.package || /[^A-Za-z0-9_/-]/.test(entry.id))
                reject(contentRejectionCodes.invalid, entry.id, `Entry id does not belong to package ${pack.package}.`);
            else if (idCount.get(entry.id) !== 1) reject(contentRejectionCodes.invalid, entry.id, 'The same stable id is declared more than once.');
            else if (entry.references.some(reference => !parseStableContentId(reference) || /[^A-Za-z0-9_/-]/.test(reference)))
                reject(contentRejectionCodes.invalid, entry.id, 'A reference is not a stable content id.');
        }
    }
    const nativeIdentities = new Map<string, {id: string; type: string}[]>();
    for (const pack of packs)
        try {
            for (const entry of pack.entries) {
                if (rejected.has(entry.id)) continue;
                nativeIdentities.set(entry.id, contentEntryDataBlockIdentities(entry));
            }
        } catch (error) {
            // A malformed header rejects its whole package, as native discovery does, so it cannot hide a collision.
            for (const entry of pack.entries) reject(contentRejectionCodes.invalid, entry.id, errorMessage(error));
        }
    // Each entry takes the numbers its own pack issued; a missing or out-of-range number rejects that entry alone.
    const byNumber = new Map<string, {id: string; owner: string; type: string; number: number}[]>();
    const issuedBlocks = new Map<string, IssuedContentId[]>();
    for (const pack of packs)
        for (const entry of pack.entries) {
            if (rejected.has(entry.id)) continue;
            const declared = nativeIdentities.get(entry.id)!,
                wanted = declared.length ? declared : [{id: entry.id, type: ''}];
            const rows: IssuedContentId[] = [];
            let problem = '';
            for (const block of wanted) {
                const number = pack.ids?.[block.id];
                if (number === undefined) {
                    problem = `Package ${pack.package} issues no number for ${block.id}.`;
                    break;
                }
                if (!contentIdInRange(block.type, number)) {
                    problem = `Issued number ${number} for ${block.id} is outside the ${block.type || 'content'} range.`;
                    break;
                }
                rows.push({id: block.id, type: block.type, number});
            }
            if (problem) {
                reject(contentRejectionCodes.invalid, entry.id, problem);
                continue;
            }
            issuedBlocks.set(entry.id, rows);
            for (const row of rows) {
                const key = row.type + ':' + row.number;
                byNumber.set(key, [...(byNumber.get(key) ?? []), {id: row.id, owner: entry.id, type: row.type, number: row.number}]);
            }
        }
    for (const rows of byNumber.values()) {
        if (rows.length < 2) continue;
        const ids = rows.map(row => row.id).sort(ordinal),
            named = [...new Set(ids.map(id => id.slice(0, id.indexOf('/'))))];
        const {type, number} = rows[0]!;
        // A local-band number was never registered by the site, so neither pack owns it: both packages are refused whole.
        if (isLocalContentId(type, number)) {
            const detail = `${named.length === 1 ? 'Package' : 'Packages'} ${named.join(' and ')} carry the same local ${type ? type + ' ' : ''}persistentID ${number} for ${ids.join(' and ')}; none of these packages is loaded.`;
            for (const pack of packs.filter(pack => named.includes(pack.package)))
                for (const entry of pack.entries)
                    reject(contentRejectionCodes.localCollision, entry.id, detail, named.filter(name => name !== pack.package).join(',') || pack.package);
            continue;
        }
        for (const row of [...rows].sort((a, b) => ordinal(a.id, b.id))) {
            const others = ids.filter(other => other !== row.id).join(',');
            reject(
                contentRejectionCodes.collision,
                row.owner,
                `${named.length === 1 ? 'Package' : 'Packages'} ${named.join(' and ')} are issued the same ${row.type ? row.type + ' ' : ''}persistentID ${row.number} for ${ids.join(' and ')}; none of these entries is loaded.`,
                others
            );
        }
    }
    const entryIn = (pack: ContentPackDescription, id: string) => pack.entries.some(entry => entry.id === id);
    const owner = new Map<string, ContentPackDescription>();
    for (const pack of installed.values()) for (const entry of pack.entries) owner.set(entry.id, pack);
    for (const pack of installed.values())
        for (const entry of pack.entries) {
            if (rejected.has(entry.id)) continue;
            for (const reference of entry.references) {
                const target = parseStableContentId(reference)!;
                if (target.pack === pack.package) {
                    if (!entryIn(pack, reference)) {
                        reject(contentRejectionCodes.entryMissing, entry.id, `Package ${pack.package} has no entry ${reference}.`, reference);
                        break;
                    }
                    continue;
                }
                const declared = pack.dependencies.find(dependency => dependencyNamePattern.exec(dependency)?.[1] === target.pack);
                if (!declared) {
                    reject(
                        contentRejectionCodes.dependencyMissing,
                        entry.id,
                        `${reference} belongs to ${target.pack}, which manifest.json does not declare as a dependency.`,
                        target.pack
                    );
                    break;
                }
                const present = installed.get(target.pack),
                    wanted = declared.slice(target.pack.length + 1);
                if (!present) {
                    // A published community package the export pinned is checked entry by entry where it is installed (publication admission, the game).
                    if (published.has(declared)) continue;
                    reject(contentRejectionCodes.dependencyMissing, entry.id, `Dependency ${declared} is not installed.`, target.pack);
                    break;
                }
                if (present.version !== wanted) {
                    reject(
                        contentRejectionCodes.dependencyMissing,
                        entry.id,
                        `Dependency ${declared} is required but ${target.pack}-${present.version} is installed.`,
                        target.pack
                    );
                    break;
                }
                if (!entryIn(present, reference)) {
                    reject(contentRejectionCodes.entryMissing, entry.id, `Package ${target.pack} has no entry ${reference}.`, reference);
                    break;
                }
            }
        }
    const active = new Map(
        [...installed.values()]
            .flatMap(pack => pack.entries)
            .filter(entry => !rejected.has(entry.id))
            .map(entry => [entry.id, entry] as const)
    );
    const references = new Map([...active].map(([id, entry]) => [id, entry.references] as const));
    for (const component of contentReferenceCycles(references))
        for (const id of [...component].sort(ordinal)) {
            const other = active
                .get(id)!
                .references.filter(reference => reference !== id && component.has(reference))
                .sort(ordinal)[0]!;
            reject(contentRejectionCodes.referenceCycle, id, 'Content references form a cycle.', other);
        }
    // 一条条目依赖的条目被拒，它自己也不能用：逐轮传递，直到没有新的拒绝。
    for (let changed = true; changed; ) {
        changed = false;
        for (const pack of installed.values())
            for (const entry of pack.entries) {
                if (rejected.has(entry.id)) continue;
                const blocked = entry.references.find(reference => owner.has(reference) && rejected.has(reference));
                if (blocked) {
                    reject(contentRejectionCodes.entryMissing, entry.id, `Referenced entry ${blocked} was rejected.`, blocked);
                    changed = true;
                }
            }
    }
    const accepted = packs
        .flatMap(pack => pack.entries)
        .filter(entry => !rejected.has(entry.id))
        .map(entry => ({id: entry.id, persistentId: issuedBlocks.get(entry.id)!.find(row => row.id === entry.id)!.number}))
        .sort((a, b) => ordinal(a.id, b.id));
    return {accepted, rejections: [...rejected.values()].sort((a, b) => ordinal(a.entry, b.entry))};
}

/** 包内文件落在 `BepInEx/plugins/<团队>-<包名>/` 下：每个内容包一个插件目录，两个包手动合并安装也不会互相覆盖。 */
export const contentPackFolder = (pack: string) => 'BepInEx/plugins/' + pack;
export const contentPackIdentityPath = (pack: string) => contentPackFolder(pack) + '/forge/content/pack.forge';
export const contentEntryPath = (pack: string, entry: ContentEntry) =>
    `${contentPackFolder(pack)}/forge/content/${entry.domain}/${parseStableContentId(entry.id)!.entry}.forge`;
/** 单个条目文件与一次安装的上限，与模组侧 `ContentPackDiscovery` 相同；导出从不比加载宽。 */
export const contentPackBudget = {
    maxEntryBytes: packageLimits.maximumPublishedBytes,
    maxEntries: 1024,
    maxCombinedBytes: packageLimits.maximumPublishedBytes
} as const;

/** 编译出来随包发出的文件（行为计划、它们引用的音频资源），路径按编译器的惯例写在 `mapPluginFolder` 下。 */
export interface CompiledContentFiles {
    /** Local authoring module roots, associated with final filenames by the consumer compiler; sounds are the bytes of their `.ogg` file. */
    files: Record<string, string | Uint8Array>;
    dependencies: readonly string[];
    providerIds: readonly string[];
    attachmentKinds: readonly string[];
}
/** 每份随包计划由作者明确声明它依赖的内容条目；空数组明确表示计划独立于内容条目。
 *  file 是 forge/plans/ 内精确的文件名，不含目录，且等于计划的 planId + '.plan.forge'。 */
export interface ContentPlanReference {
    file: string;
    references: string[];
}
export interface ContentPackRequest {
    team: string;
    name: string;
    version: string;
    description: string;
    displayName?: string;
    extraDependencies?: readonly string[];
    entries: ContentEntry[];
    /** Published community packages the entries may reference; a referenced one becomes an exact dependency. */
    communityPackages?: readonly CommunityPackage[];
    compiled: CompiledContentFiles;
    /** The imported models' descriptor, mesh and texture files (`importedModelUseFiles`), under `mapPluginFolder` like `compiled`. */
    importedModels?: Record<string, string | Uint8Array>;
    /** 有计划时必填并完整覆盖；没有计划时可省略，身份文件仍明确写 plans:[]。 */
    planReferences?: ContentPlanReference[];
    /** 注册这些条目的领域包所拥有的挂载种类（武器 `gear-block`、敌人 `enemy-type`）：条目没有计划时，
     *  注册它的基础包仍是依赖。 */
    ownerKinds: readonly string[];
    icon: Uint8Array;
    language: string;
    /** The numbers the work document keeps for its stable ids (`WorkContentIds`): `known` for the issuer. */
    contentIds?: Readonly<WorkContentIds>;
}
export interface ContentPackOutput {
    extraDependencyLocks?: readonly ExtraDependencyLock[];
    pack: string;
    version: string;
    files: Record<string, string | Uint8Array>;
    entries: {id: string; domain: ContentPackDomain; persistentId: number}[];
    dependencies: string[];
    /** Every stable id this pack carries and its number: the work document keeps it as its `contentIds`. */
    contentIds: WorkContentIds;
}

/** Added native models enter the same resource traversal used by the unified catalog. */
export async function resolveContentPackResources<T extends {originalReferences: {type: string; id: number}[]}>(
    content: T
): Promise<T & {originalResources?: ReturnType<typeof resolveOriginalResourceClosure>['originalResources']}> {
    const roots = addedPartResourceRoots(content as unknown as Record<string, unknown>);
    if (!roots.length) return content;
    const closure = resolveOriginalResourceClosure(roots, await loadNativeSchema(), await loadOriginalResourceBlocks());
    const originals = new Map([...content.originalReferences, ...closure.originalReferences].map(row => [row.type + '/' + row.id, row]));
    if (originals.size > 256 || closure.originalResources.length > 768) throw Error('weapon-content-closure-budget: original reference budget exceeded');
    return {
        ...content,
        originalReferences: [...originals.values()].sort((a, b) => ordinal(a.type, b.type) || a.id - b.id),
        originalResources: closure.originalResources
    };
}

export async function validateContentPackResources(entries: readonly ContentEntry[]) {
    for (const entry of entries) {
        const modelsPresent = ['modelAssemblies', 'nativeBindings', 'modelDependencies', 'resourceDefinitions', 'resourceScope', 'resourcePackages'].some(
            field => Object.hasOwn(entry.content, field)
        );
        if (entry.domain === 'enemy') {
            if (modelsPresent) throw Error('Enemy model content must be owned by an Enemy block.');
            const models = entry.content.models;
            if (models === undefined) continue;
            if (!Array.isArray(models)) throw Error('Enemy model content must be a list.');
            const enemyIds = new Set(
                    contentEntryDataBlockIdentities(entry)
                        .filter(block => block.type === 'Enemy')
                        .map(block => block.id)
                ),
                seen = new Set<string>();
            for (const row of models) {
                if (
                    !isRecord(row) ||
                    Object.keys(row).some(
                        key => !['enemy', 'modelAssemblies', 'nativeBindings', 'resourceDefinitions', 'resourceScope', 'resourcePackages'].includes(key)
                    ) ||
                    !isRecord(row.enemy) ||
                    row.enemy.$ref !== 'block' ||
                    typeof row.enemy.id !== 'string' ||
                    !enemyIds.has(row.enemy.id) ||
                    seen.has(row.enemy.id)
                )
                    throw Error('Enemy model content has an invalid owner.');
                seen.add(row.enemy.id);
                await assertCompiledModelCatalog(row, 'enemy');
            }
        } else if (entry.domain === 'weapon' && modelsPresent) await assertCompiledModelCatalog(entry.content, 'weapon');
    }
    const weapons = entries.filter(entry => entry.domain === 'weapon');
    if (!weapons.length) return;
    const schema = await loadNativeSchema();
    for (const entry of weapons) {
        const roots = addedPartResourceRoots(entry.content),
            closure = resolveOriginalResourceClosure(roots, schema, roots.length ? await loadOriginalResourceBlocks() : () => undefined);
        const declared = entry.content.originalReferences;
        const required = [...authoredOriginalResourceRoots(entry.content, schema), ...closure.originalReferences];
        for (const reference of required)
            if (!Array.isArray(declared) || !declared.some(row => isRecord(row) && row.type === reference.type && row.id === reference.id))
                throw Error('weapon-content-closure-reference: ' + reference.type + '/' + reference.id);
        if (Array.isArray(declared)) {
            const used = new Set(required.map(row => row.type + '/' + row.id)),
                seen = new Set<string>();
            for (const row of declared) {
                if (!isRecord(row) || Object.keys(row).length !== 2 || typeof row.type !== 'string' || typeof row.id !== 'number')
                    throw Error('weapon-content-closure-type: invalid original declaration');
                const key = row.type + '/' + row.id;
                if (seen.has(key)) throw Error('weapon-content-closure-reference: duplicate original declaration');
                seen.add(key);
                if (!used.has(key)) throw Error('weapon-content-closure-unused: ' + key);
            }
        }
        const assets = entry.content.originalResources ?? [];
        const expected = closure.originalResources.map(originalAssetKey).sort(ordinal);
        if (!Array.isArray(assets)) throw Error('weapon-content-closure-asset: invalid installed-game resource declarations');
        const actual = assets.map(asset => originalAssetKey(readOriginalAssetReference(asset)));
        const duplicate = actual.find((key, index) => actual.indexOf(key) !== index);
        if (duplicate !== undefined) throw Error('weapon-content-closure-asset: duplicate installed-game resource declaration: ' + duplicate);
        const missing = expected.find(key => !actual.includes(key));
        if (missing !== undefined) throw Error('weapon-content-closure-asset: missing or changed installed-game resource declaration: ' + missing);
        const unused = actual.filter(key => !expected.includes(key)).sort(ordinal)[0];
        if (unused !== undefined) throw Error('weapon-content-closure-unused: unused installed-game resource declaration: ' + unused);
    }
}

export const contentPackIdentityJson = (
    pack: Pick<ContentPackDescription, 'package' | 'version' | 'dependencies' | 'extraDependencyLocks' | 'ids'>,
    plans: readonly ContentPlanReference[] = []
) =>
    jsonFileText({
        format: 'forge-content-pack',
        minBasePackageVersion: minBasePackageVersion(pack.dependencies),
        package: pack.package,
        version: pack.version,
        dependencies: pack.dependencies,
        plans,
        ids: pack.ids ?? {},
        ...(pack.extraDependencyLocks?.length ? {extraDependencyLocks: pack.extraDependencyLocks} : {})
    });
export function contentEntryJson(entry: ContentEntry): string {
    // Display names are limited to 120 UTF-16 units without splitting a code point; empty names use the entry ID.
    let shown = '';
    for (const character of entry.name.trim()) {
        if (shown.length + character.length > 120) break;
        shown += character;
    }
    return jsonFileText({
        format: 'forge-content-entry',
        id: entry.id,
        domain: entry.domain,
        name: shown || entry.id,
        references: entry.references,
        content: entry.content
    });
}

/** 与内容包加载器相同的跨平台 basename 边界；不限制计划身份为 hash，也不改变普通计划的命名。 */
export function isContentPlanFileName(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.length <= 255 &&
        value.endsWith('.plan.forge') &&
        /^[A-Za-z0-9_][A-Za-z0-9._-]*\.plan\.forge$/.test(value) &&
        isRelativeFile(value)
    );
}
function invalidContentPlan(entry: string, detail: string): never {
    throw Error(t('contentPack.error.rejected.content-invalid', {entry, other: '', detail}));
}
/** Identity and source locks are builder-owned, including when no external closure or plan exists.
 * No project, extra-file or derived callback may supply a second admission declaration. */
export function assertNoCallerContentIdentity(files: Readonly<Record<string, unknown>>): void {
    for (const path of Object.keys(files)) {
        // The no-source writer must obey the same portable path grammar as a source bundle.
        // Otherwise Windows trailing-dot/space aliases can become a reserved identity on install.
        if (!isRelativeFile(path) || path.length > 1024 || path.includes('\u007f') || path.normalize('NFC') !== path)
            throw Error('behavior-content-unverified: caller-owned content path ' + path);
        if (/\/forge\/content\/pack\.forge$/i.test(path)) throw Error('behavior-content-unverified: caller-owned content identity ' + path);
    }
}
/** Read compiler output paths before moving them under a content package. Plan-like aliases and
 *  noncanonical paths must fail here instead of escaping the explicit declaration. */
function compiledContentPlanFiles(compiled: CompiledContentFiles): string[] {
    assertNoCallerContentIdentity(compiled.files);
    const names: string[] = [],
        paths = new Set<string>();
    for (const [path, contents] of Object.entries(compiled.files)) {
        if (!path.startsWith(mapPluginFolder + '/') || !isRelative(path) || /[\u0000-\u001f\u007f]/.test(path))
            invalidContentPlan(path, 'Invalid compiled content path.');
        const relative = path.slice(mapPluginFolder.length + 1),
            content = /^forge\/content\/(behavior|enemy|weapon)\/([^/]+)\.forge$/.exec(relative);
        if (/^forge\/content(?:\/|$)/i.test(relative) && (!content || !parseStableContentId('Author-Source/' + content[2])))
            invalidContentPlan(path, 'Noncanonical compiled content entry path.');
        const foldedPath = path.toLowerCase();
        if (paths.has(foldedPath)) invalidContentPlan(path, 'Compiled content paths have a case-insensitive alias.');
        paths.add(foldedPath);
        if (!/\.plan\.forge$/i.test(path) && !/\/forge\/plans(?:\/|$)/i.test(path)) continue;
        const file = path.slice(forgePlansFolder.length + 1);
        if (!path.startsWith(forgePlansFolder + '/') || !isContentPlanFileName(file)) invalidContentPlan(path, 'Invalid content plan filename.');
        if (typeof contents !== 'string') invalidContentPlan(file, 'Content plan is not text.');
        assertForgePlanBudget([{name: file, bytes: new TextEncoder().encode(contents).byteLength}]);
        let plan: unknown;
        try {
            plan = JSON.parse(contents);
        } catch {
            invalidContentPlan(file, 'Content plan is not valid JSON.');
        }
        const planId = isRecord(plan) ? plan.planId : undefined;
        if (typeof planId !== 'string' || file !== planId + '.plan.forge') invalidContentPlan(file, 'Content plan filename does not match its planId.');
        names.push(file);
    }
    return names.sort(ordinal);
}
/** The exporting editor supplies the stable entry IDs it owns. Neither mounts, numeric IDs nor
 *  handlers are used to infer this relationship. Resources receive no plan declaration. */
export function contentPlanReferences(compiled: CompiledContentFiles, references: readonly string[]): ContentPlanReference[] {
    return compiledContentPlanFiles(compiled).map(file => {
        return {file, references: [...references].sort(ordinal)};
    });
}
function validateContentPlanReferences(request: ContentPackRequest): ContentPlanReference[] {
    const files = compiledContentPlanFiles(request.compiled),
        input: unknown = request.planReferences === undefined ? (files.length ? undefined : []) : request.planReferences;
    if (!Array.isArray(input)) invalidContentPlan('plans', 'An explicit list of content plans is required.');
    const available = new Set(files),
        declared = new Set<string>(),
        entries = new Set(request.entries.map(entry => entry.id)),
        plans: ContentPlanReference[] = [];
    for (const row of input) {
        if (
            row === null ||
            typeof row !== 'object' ||
            Array.isArray(row) ||
            Object.keys(row).length !== 2 ||
            !Object.hasOwn(row, 'file') ||
            !Object.hasOwn(row, 'references') ||
            !isContentPlanFileName(row.file) ||
            !Array.isArray(row.references) ||
            row.references.length > 1024
        )
            invalidContentPlan('plans', 'Invalid content plan declaration.');
        if (declared.has(row.file.toLowerCase()))
            invalidContentPlan(row.file, 'A content plan is declared more than once, including a case-insensitive alias.');
        declared.add(row.file.toLowerCase());
        if (!available.delete(row.file)) invalidContentPlan(row.file, 'Declared content plan file is not present with this exact spelling.');
        const references = new Set<string>();
        for (const reference of row.references) {
            if (typeof reference !== 'string' || /[\u0000-\u001f\u007f]/.test(reference) || !parseStableContentId(reference) || references.has(reference))
                invalidContentPlan(row.file, 'Content plan references must be unique stable content IDs.');
            references.add(reference);
            if (!entries.has(reference))
                throw Error(
                    t('contentPack.error.rejected.content-entry-missing', {
                        entry: row.file,
                        other: reference,
                        detail: `Referenced content entry ${reference} is not present in this package.`
                    })
                );
        }
        plans.push({file: row.file, references: [...references].sort(ordinal)});
    }
    if (available.size) invalidContentPlan([...available].sort(ordinal)[0]!, 'A content plan has no explicit declaration.');
    return plans.sort((a, b) => ordinal(a.file, b.file));
}

/** 包图标 PNG 的宽高（IHDR）；不是 PNG 或字节不够就是 null。 */
export function packIconSize(icon: unknown): {width: number; height: number} | null {
    if (!(icon instanceof Uint8Array) || icon.length < 24 || !icon.slice(0, 8).every((byte, index) => byte === [137, 80, 78, 71, 13, 10, 26, 10][index]))
        return null;
    const header = new DataView(icon.buffer, icon.byteOffset, icon.byteLength);
    return {width: header.getUint32(16), height: header.getUint32(20)};
}
/** 组一个内容包的全部文件：manifest.json、icon.png、README.md、CHANGELOG.md 在包根，身份文件、条目、
 *  计划与资源在插件目录下，最后是逐文件 sha256 的导出报告。校验在写任何文件之前完成：撞号、缺依赖、
 *  引用不存在的条目都用与加载相同的规则拒绝，拒绝的包不产出。 */
export async function buildContentPack(request: ContentPackRequest): Promise<ContentPackOutput> {
    request = structuredClone(request);
    const pack = contentPackId(request.team, request.name);
    if (forgeRelease.packages.some(base => base.packageName.toLowerCase() === pack.toLowerCase())) throw Error(t('workshop.pack.reservedName'));
    assertUniqueContentPackNames([pack]);
    if (typeof request.version !== 'string' || contentPackVersionPattern.exec(request.version)?.[0] !== request.version)
        throw Error(t('contentPack.error.version'));
    if (request.description.length > 250) throw Error(t('contentPack.error.description'));
    if (!request.entries.length) throw Error(t('contentPack.error.empty'));
    const iconSize = packIconSize(request.icon);
    if (iconSize?.width !== 256 || iconSize.height !== 256) throw Error(t('contentPack.error.icon'));
    await preloadDataResources(editorDataResources);
    await validateContentPackResources(request.entries);
    const community = communityDependencyPins(
        pack,
        request.entries.flatMap(entry => entry.references),
        request.communityPackages ?? []
    );
    const required = contentPackDependencies(request.compiled, request.ownerKinds, community);
    const dependencies = [...required];
    for (const pin of request.extraDependencies ?? []) {
        const match = dependencyNamePattern.exec(pin);
        if (!match || match[0] !== pin || match[1].split('-').some(name => name.length > 128) || match[1].toLowerCase() === pack.toLowerCase())
            throw Error(t('workshop.pack.invalid', {field: t('workshop.pack.extraDependencies')}));
        const existing = dependencies.find(value => dependencyNamePattern.exec(value)![1].toLowerCase() === match[1].toLowerCase());
        if (existing && existing !== pin) throw Error(t('workshop.pack.dependencyConflict', {dependency: pin}));
        if (!existing) dependencies.push(pin);
    }
    const extraDependencyLocks = readExtraDependencyLocks(
        authorExtraDependencyLocks(request.extraDependencies ?? [], pack, dependencies, required),
        pack,
        dependencies,
        request.entries.flatMap(entry => entry.references)
    );
    // The site issues every number once; the pack carries them and the loader reads them back.
    const issuedRows = request.entries.flatMap(entry => {
        const blocks = contentEntryDataBlockIdentities(entry);
        return blocks.length ? blocks : [{id: entry.id, type: ''}];
    });
    await ensureContentIds(issuedRows, request.contentIds);
    const ids = contentIdsTable(issuedRows);
    request.entries = request.entries.map(entry => nameContentEntryBlocks(entry, request.team));
    const validation = validateContentPacks(
        [{package: pack, version: request.version, dependencies, entries: request.entries, extraDependencyLocks, ids}],
        new Set(community)
    );
    const refused = validation.rejections[0];
    if (refused) throw Error(t('contentPack.error.rejected.' + refused.code, {entry: refused.entry, other: refused.other ?? '', detail: refused.detail}));
    const plans = validateContentPlanReferences(request);

    const folder = contentPackFolder(pack),
        files: Record<string, string | Uint8Array> = {};
    const place = (path: string, contents: string | Uint8Array) => {
        const taken = Object.keys(files).find(existing => existing.toLowerCase() === path.toLowerCase());
        if (taken !== undefined && (taken !== path || files[taken] !== contents)) throw Error(t('contentPack.error.pathCollision', {path}));
        files[path] = contents;
    };
    const identity = contentPackIdentityJson({package: pack, version: request.version, dependencies, extraDependencyLocks, ids}, plans);
    const identityBytes = new TextEncoder().encode(identity).byteLength;
    if (identityBytes > packageLimits.maximumPublishedBytes) throw Error(t('contentPack.error.budget'));
    place(contentPackIdentityPath(pack), identity);
    let combined = 0;
    for (const entry of [...request.entries].sort((a, b) => ordinal(a.id, b.id))) {
        const text = contentEntryJson(entry);
        const bytes = new TextEncoder().encode(text).byteLength;
        combined += bytes;
        if (bytes > contentPackBudget.maxEntryBytes) throw Error(t('contentPack.error.entrySize', {entry: entry.id}));
        const path = contentEntryPath(pack, entry);
        assertNoCallerContentIdentity({[path]: text});
        place(path, text);
    }
    if (request.entries.length > contentPackBudget.maxEntries || combined > contentPackBudget.maxCombinedBytes) throw Error(t('contentPack.error.budget'));
    // 编译器把计划与资源写在 mapPluginFolder 下；内容包的插件目录是它自己的名字，只换前缀，文件名不动。
    for (const [path, contents] of Object.entries({...request.compiled.files, ...request.importedModels})) {
        if (!path.startsWith(mapPluginFolder + '/')) throw Error(t('contentPack.error.pathCollision', {path}));
        place(folder + path.slice(mapPluginFolder.length), contents);
    }
    // Count the final owned entry inventory, including any caller-supplied compiled content path,
    // so overlays cannot hide bytes from either Discovery's old limits or the shared payload cap.
    const ownedEntryBytes = Object.entries(files)
        .filter(([path]) => path.startsWith(folder + '/forge/content/') && path !== contentPackIdentityPath(pack))
        .map(([, contents]) => (typeof contents === 'string' ? new TextEncoder().encode(contents).byteLength : contents.byteLength));
    const installedEntryBytes = ownedEntryBytes.reduce((sum, bytes) => sum + bytes, 0);
    if (
        ownedEntryBytes.length > contentPackBudget.maxEntries ||
        ownedEntryBytes.some(bytes => bytes > contentPackBudget.maxEntryBytes) ||
        installedEntryBytes > contentPackBudget.maxCombinedBytes ||
        identityBytes + installedEntryBytes > packageLimits.maximumPublishedBytes
    )
        throw Error(t('contentPack.error.budget'));
    const entries = request.entries
        .map(entry => ({id: entry.id, domain: entry.domain, persistentId: issuedContentEntryId(entry)}))
        .sort((a, b) => ordinal(a.id, b.id));
    const language = request.language;
    const contentPackReadmeKeys = {
        'readme.summary': 'contentPack.readme.summary',
        'readme.entriesHeading': 'contentPack.readme.entriesHeading',
        'readme.entryLine': 'contentPack.readme.entryLine',
        'readme.reuseHeading': 'contentPack.readme.reuseHeading',
        'readme.reuse': 'contentPack.readme.reuse',
        'readme.dependenciesHeading': 'contentPack.readme.dependenciesHeading',
        'readme.installHeading': 'contentPack.readme.installHeading',
        'readme.install': 'contentPack.readme.install',
        'changelog.first': 'contentPack.changelog.first'
    } as const;
    const contentPackDomainKeys = {behavior: 'contentPack.domain.behavior', enemy: 'contentPack.domain.enemy', weapon: 'contentPack.domain.weapon'} as const;
    const text = (copyKey: keyof typeof contentPackReadmeKeys, params: Record<string, unknown> = {}) => t(contentPackReadmeKeys[copyKey], params, language);
    const manifestProblem = thunderstoreManifestProblem({
        team: request.team,
        name: request.name,
        version: request.version,
        description: request.description,
        websiteUrl: '',
        dependencies
    });
    if (manifestProblem)
        throw Error(
            t(
                manifestProblem === 'version'
                    ? 'contentPack.error.version'
                    : manifestProblem === 'description'
                      ? 'contentPack.error.description'
                      : manifestProblem === 'dependencies'
                        ? 'workshop.pack.invalid'
                        : 'workshop.pack.identityNotSaved',
                {field: t('workshop.pack.extraDependencies')}
            )
        );
    files['manifest.json'] = thunderstoreManifestText({
        name: request.name,
        version: request.version,
        websiteUrl: '',
        description: request.description,
        dependencies
    });
    files['README.md'] =
        [
            `# ${request.displayName ?? request.name}`,
            t('workshop.pack.readmeIdentity', {author: request.team, name: request.name, version: request.version}, language),
            request.description,
            text('readme.summary', {count: request.entries.length}),
            `## ${text('readme.entriesHeading')}`,
            request.entries
                .map(entry => text('readme.entryLine', {name: entry.name, id: entry.id, domain: t(contentPackDomainKeys[entry.domain], {}, language)}))
                .join('\n'),
            `## ${text('readme.reuseHeading')}`,
            text('readme.reuse', {dependency: pack + '-' + request.version}),
            `## ${text('readme.dependenciesHeading')}`,
            dependencies.map(dependency => '- ' + dependency).join('\n'),
            `## ${text('readme.installHeading')}`,
            text('readme.install')
        ].join('\n\n') + '\n';
    files['CHANGELOG.md'] = `## ${request.version}\n\n- ${text('changelog.first')}\n`;
    files['icon.png'] = request.icon;
    assertPlayerPackageFiles(Object.keys(files));
    await assertPackageResources(files);
    const packed: {path: string; bytes: number; sha256: string}[] = [];
    for (const path of Object.keys(files).sort()) {
        const contents = files[path];
        const bytes = typeof contents === 'string' ? new TextEncoder().encode(contents) : contents;
        packed.push({path, bytes: bytes.length, sha256: await sha256Bytes(bytes)});
    }
    files[folder + '/export-report.forge'] = jsonFileText({
        format: 'forge-content-pack-report',
        package: pack,
        version: request.version,
        gameTested: false,
        entries,
        dependencies,
        files: packed
    });
    return {pack, version: request.version, files, entries, dependencies, contentIds: ids, ...(extraDependencyLocks.length ? {extraDependencyLocks} : {})};
}
