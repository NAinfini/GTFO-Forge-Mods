import {t} from '../../shared/i18n/i18n.ts';
import {nativeFieldLabel, nativeTypeLabel} from './map-native-labels.ts';
import type {MapProject, MapZone, MapRoom, NativeRoomTemplate, NativeBlock} from './map-types.ts';
import {zoneOrder} from './map-zone-tree.ts';
import {nativeZoneCoordinates} from './map-native-authoring.ts';
import {nativeBlockIdentity} from './map-native-identity.ts';
import {nativeEnum, nativeEnumLabel, nativeField, EXPEDITION_NATIVE_TYPE} from './native-schema.ts';
import {roomProfiles} from './map-room-layout.ts';
import type {RoomDoorProfile} from '../room/room-door-match.ts';
import {matchRoomProfiles} from '../room/room-seam.ts';
import {buildMapReferenceIndex, referencesTo, type ObjectRef} from './map-references.ts';
import {isNativeBlock} from './map-native-values.ts';
import type {NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {generatedNativeDifficultySource, withNativeDifficultyScan} from './map-native-population-plan.ts';
import type {JsonValue} from '../contracts.ts';
import {isRecord, errorMessage} from '../json.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {respawnSackCount, respawnSackProblem} from './map-respawn-sacks.ts';

// GTFO 专用检查：只读工程文档与已加载的房间／原生数据，产出可跳转、可本地化的问题。
// 这里不写第二套判定：门口的配对用 `site/room-door-match.ts`（与房间挑选器同一处），区域编号用
// `site/map-native-authoring.ts` 的 `nativeZoneCoordinates`，块标识用 `site/map-native-identity.ts`。

type GtfoCheckSeverity = 'error' | 'warning';
export interface GtfoCheckIssue {
    code: string;
    severity: GtfoCheckSeverity;
    message: string;
    path: string;
    /** `mapExportIssueTarget` 能解析的对象 id；解析不到目标时为 null。 */
    objectId: string | null;
    params: Record<string, unknown>;
    /** Diagnostic provenance only. A generated value is not an exemption from native validation. */
    native?: {type: string; id: number | null; path: readonly (string | number)[]; value: number; generatedDifficulty?: {budgetId: string; zoneId: string}};
}

const code = (name: string) => 'gtfo.' + name;
const gtfoCheckCodes = Object.freeze({
    expansionBlocked: code('expansion-blocked'),
    expansionUnverified: code('expansion-unverified'),
    expansionDoorwaysExhausted: code('expansion-doorways-exhausted'),
    zoneLocalIndexDuplicate: code('zone-local-index-duplicate'),
    zoneLocalIndexUnverified: code('zone-local-index-unverified'),
    persistentIdConflict: code('persistent-id-conflict'),
    unknownEnumValue: code('unknown-enum-value'),
    respawnSackWithoutRespawning: code('respawn-sack-without-respawning')
} as const);

/** 导出闸门拦住的码：数据本身已经坏掉、编译都过不去的那些（块标识撞号、区域索引重复）。
 *  扩展方向只在导出报告与检查面板里报：门口配对数据不完整时 `matchRoomProfiles`
 *  也会给出 `cannot-connect`，所以它够不上「拦住一次导出」的证据强度。 */
export const gtfoBlockingCodes = Object.freeze([gtfoCheckCodes.persistentIdConflict, gtfoCheckCodes.zoneLocalIndexDuplicate]) as readonly string[];

/** 门口配对的原因码 → 本地化文案的键；原因码本身是 `site/room-door-match.ts` 的稳定拼写。 */
const reasonMessages: Record<string, string> = {
    'door-opening': 'reasonDoorOpening',
    'no-plug-doorway': 'reasonNoPlugDoorway',
    'drop-unsupported': 'reasonDropUnsupported',
    'door-tilt': 'reasonDoorTilt',
    'entrance-door-opening': 'reasonEntranceDoorOpening',
    'entrance-drop-unsupported': 'reasonEntranceDrop',
    'entrance-door-tilt': 'reasonEntranceDoorTilt',
    'entrance-no-fit': 'reasonEntranceNoFit',
    overlap: 'reasonOverlap',
    'no-facing-doorway': 'reasonNoFacingDoorway',
    'room-terrain-facts-missing': 'reasonTerrainFactsMissing',
    'door-opening-unmeasured': 'reasonOpeningUnmeasured',
    'doorway-geometry-missing': 'reasonDoorwayGeometryMissing',
    'no-doorway': 'reasonNoDoorway',
    'source-doorway-not-plug': 'reasonSourceDoorwayNotPlug'
};
function reasonText(reason: string, language: string, params: Record<string, unknown> = {}): string {
    const key = reasonMessages[reason];
    return key ? t('mapGtfoChecks.' + key, params, language) : reason;
}
/** 一条问题的文案按码现取，所以检查面板、面板与导出闸门说的是同一句话。 */
function gtfoCheckText(issue: {code?: unknown; params?: unknown}, language = 'zh'): string {
    const name = String(issue?.code ?? '').replace(/^gtfo\./, ''),
        params = isRecord(issue?.params) ? issue.params : {};
    const key: Record<string, string> = {
        'expansion-blocked': 'expansionBlocked',
        'expansion-unverified': 'expansionUnverified',
        'expansion-doorways-exhausted': 'expansionDoorwaysExhausted',
        'zone-local-index-duplicate': 'zoneLocalIndexDuplicate',
        'zone-local-index-unverified': 'zoneLocalIndexUnverified',
        'persistent-id-conflict': 'persistentIdConflict',
        'unknown-enum-value': params.field ? 'unknownEnumValue' : 'unknownEnumValueUnnamed',
        'respawn-sack-without-respawning': 'respawnSackWithoutRespawning'
    };
    return t('mapGtfoChecks.' + (key[name] ?? name), params, language);
}
function issue(
    name: string,
    severity: GtfoCheckSeverity,
    path: string,
    objectId: string | null,
    params: Record<string, unknown>,
    language = 'zh'
): GtfoCheckIssue {
    const value = {code: code(name), severity, path, objectId, params};
    return {...value, message: gtfoCheckText(value, language)};
}

function indexError(project: MapProject): string {
    try {
        nativeZoneCoordinates(project, {moduleOrder: zoneOrder(project)});
        return '';
    } catch (error) {
        return errorMessage(error);
    }
}

// ── 1. 扩展方向：相对父区域还有没有可用连接口 ───────────────────────────────────────────────
/** 房间的门洞档案：与平面图、房间选择器和导出同一个查找（`roomProfiles`，按 prefab 找发布模板，找不到时按房间自身），
 *  所以门洞尺寸与 SubComplex 和接房间时用的是同一份。没有门洞按「没有数据」处理：抽取缺门口不能当成算出来的死路。 */
function expansionProfile(room: MapRoom, profileOf: (room: MapRoom) => RoomDoorProfile): RoomDoorProfile | null {
    const profile = profileOf(room);
    return profile.doors.length ? profile : null;
}
const plugDoorways = (profile: RoomDoorProfile) => profile.doors.filter(door => door.expander === 'plug').length;
function zoneObjectId(project: MapProject, zone: MapZone): string | null {
    return zone && project.zones.some(row => row.id === zone.id) ? zone.id : null;
}

/** 每个非出生区域相对父区域的可用连接口：两两配不上就是算出来的「没有出口」（error），
 *  连接口数据缺失或只能配出 insufficient 时给 warning 并写明依据。 */
function expansionDirectionIssues(
    project: MapProject,
    {templates = [], language = 'zh'}: {templates?: NativeRoomTemplate[]; language?: string} = {}
): GtfoCheckIssue[] {
    const issues: GtfoCheckIssue[] = [],
        roomsOf = (zoneId: string) => project.rooms.filter(room => room.zoneId === zoneId),
        profileOf = roomProfiles(templates);
    for (const zone of project.zones) {
        if (!zone.parentZoneId) continue;
        const parent = project.zones.find(row => row.id === zone.parentZoneId);
        if (!parent) continue;
        const parentRooms = roomsOf(parent.id),
            childRooms = roomsOf(zone.id);
        const path = `zones[${project.zones.indexOf(zone)}]`;
        const unverified = (reason: string, params: Record<string, unknown> = {}, zoneId: string | null = zone.id) =>
            issues.push(issue('expansion-unverified', 'warning', path, zoneId, {zone: zoneTitle(project, zone.id), reason}, language));
        if (!parentRooms.length) {
            unverified(t('mapGtfoChecks.reasonNoRooms', {zone: zoneTitle(project, parent.id)}, language), {}, zone.id);
            continue;
        }
        if (!childRooms.length) {
            unverified(t('mapGtfoChecks.reasonNoRooms', {zone: zoneTitle(project, zone.id)}, language), {}, zone.id);
            continue;
        }
        const parentProfiles = parentRooms.map(room => expansionProfile(room, profileOf)),
            childProfiles = childRooms.map(room => expansionProfile(room, profileOf));
        const missing = parentRooms.filter((room, index) => !parentProfiles[index]).concat(childRooms.filter((room, index) => !childProfiles[index]));
        if (missing.length) {
            unverified(t('mapGtfoChecks.reasonConnectorDataMissing', {room: missing[0].name}, language), {room: missing[0].name});
            continue;
        }
        let connects = false,
            unverifiedReason = '',
            reasons = new Map<string, number>();
        const completeParents = parentProfiles.filter((profile): profile is RoomDoorProfile => profile !== null);
        const completeChildren = childProfiles.filter((profile): profile is RoomDoorProfile => profile !== null);
        for (const from of completeParents)
            for (const to of completeChildren) {
                const match = matchRoomProfiles(from, to, true);
                if (match.status === 'connects') {
                    connects = true;
                    break;
                }
                if (match.status === 'insufficient') {
                    unverifiedReason = unverifiedReason || match.reason;
                    continue;
                }
                reasons.set(match.reason, (reasons.get(match.reason) ?? 0) + 1);
            }
        if (connects) continue;
        if (reasons.size) {
            const [reason] = [...reasons].sort((left, right) => right[1] - left[1])[0];
            const text = reasonText(reason, language);
            issues.push(
                issue(
                    'expansion-blocked',
                    'error',
                    path,
                    zone.id,
                    {zone: zoneTitle(project, zone.id), parent: zoneTitle(project, parent.id), reason: text},
                    language
                )
            );
        } else unverified(reasonText(unverifiedReason || 'no-doorway', language));
    }
    // 门口预算：父区域房间的插头门口要同时供区域内串联、接它的父区域和它的每个子区域使用。
    for (const parent of project.zones) {
        const children = project.zones.filter(row => row.parentZoneId === parent.id);
        if (!children.length) continue;
        const profiles = roomsOf(parent.id).map(room => expansionProfile(room, profileOf));
        const complete = profiles.filter((profile): profile is RoomDoorProfile => profile !== null);
        if (!profiles.length || complete.length !== profiles.length) continue;
        const available =
            complete.reduce((total, profile) => total + plugDoorways(profile), 0) - Math.max(0, complete.length - 1) - (parent.parentZoneId ? 1 : 0);
        if (children.length > available)
            issues.push(
                issue(
                    'expansion-doorways-exhausted',
                    'warning',
                    `zones[${project.zones.indexOf(parent)}].parentZoneId`,
                    parent.id,
                    {parent: zoneTitle(project, parent.id), available: Math.max(0, available), count: children.length},
                    language
                )
            );
    }
    return issues;
}

// ── 3. 复制区域之后的 LocalIndex 重复 ────────────────────────────────────────────────────
const storedIndex = (zone: MapZone): number | null => {
    const value = zone.nativeFields.LocalIndex;
    return typeof value === 'number' && Number.isInteger(value) ? value : null;
};
/** 指向这个区域的引用数；统计失败时带原因返回，警告里写明「引用数未能统计」，不冒充 0。 */
function zoneReferences(project: MapProject, zoneId: string): {count: number} | {error: string} {
    try {
        return {count: referencesTo(buildMapReferenceIndex(project), {type: 'zone', id: zoneId} as ObjectRef).length};
    } catch (error) {
        return {error: errorMessage(error)};
    }
}
/** 同一个布局里两个区域记着同一个 LocalIndex，按索引引用区域的事件就有两个候选目标。
 *  只改重复的后来者：改索引本身与它的子区域的 `BuildFromLocalIndex`；别的引用不改，也不猜作者指的是哪一个。 */
export function zoneLocalIndexIssues(project: MapProject, {language = 'zh'}: {language?: string} = {}): GtfoCheckIssue[] {
    const issues: GtfoCheckIssue[] = [];
    const broken = indexError(project);
    if (broken) issues.push(issue('zone-local-index-unverified', 'warning', 'zones', project.zones[0]?.id ?? null, {detail: broken}, language));
    const byLayout = new Map<string, Map<number, MapZone>>();
    for (const zone of project.zones) {
        const index = storedIndex(zone);
        if (index === null) continue;
        const seen = byLayout.get(zone.layoutId) ?? new Map<number, MapZone>();
        byLayout.set(zone.layoutId, seen);
        const first = seen.get(index);
        if (!first) {
            seen.set(index, zone);
            continue;
        }
        const found = zoneReferences(project, zone.id),
            references = 'count' in found ? found.count : null;
        const value = {
            code: gtfoCheckCodes.zoneLocalIndexDuplicate,
            severity: 'error' as const,
            path: `zones[${project.zones.indexOf(zone)}]`,
            objectId: zoneObjectId(project, zone),
            params: {zone: zoneTitle(project, zone.id), first: zoneTitle(project, first.id), index, references}
        };
        const suffix =
            'error' in found
                ? ' ' + t('mapGtfoChecks.zoneLocalIndexReferencesUnknown', {detail: found.error}, language)
                : found.count
                  ? ' ' + t('mapGtfoChecks.zoneLocalIndexDuplicateRefs', {zone: zoneTitle(project, zone.id), count: found.count}, language)
                  : '';
        issues.push({...value, message: gtfoCheckText(value, language) + suffix});
    }
    return issues;
}
// ── 3b. 随机卵荚请求落在没开重生的区域 ──────────────────────────────────────────────────
/** 原版 `StaticSpawnDataBlock` 6 的 `SpawnConstraints = AlwaysAndOnlySpawnInRespawnerZones`：Zone 没开
 *  `EnemyRespawning` 时这些请求落不了地；原版对此静默跳过、不崩溃，所以只提醒不拦导出。判定本身在 `site/map-respawn-sacks.ts`，这里只把它翻成可跳转的问题。 */
function respawnSackIssues(project: MapProject, {language = 'zh'}: {language?: string} = {}): GtfoCheckIssue[] {
    return project.zones.flatMap((zone, index) => {
        if (!respawnSackProblem(zone)) return [];
        const value = {
            code: gtfoCheckCodes.respawnSackWithoutRespawning,
            severity: 'warning' as const,
            path: `zones[${index}]`,
            objectId: zoneObjectId(project, zone),
            params: {zone: zoneTitle(project, zone.id), count: respawnSackCount(zone)}
        };
        return [{...value, message: gtfoCheckText(value, language)}];
    });
}

// ── 4. persistentID 冲突 ────────────────────────────────────────────────────────────────
interface GtfoRundownEntry {
    id: string;
    name?: string;
    project: MapProject;
}
/** 没有叫法的类型统称「游戏数据」，不把类型名本身给作者看。 */
const nativeTypeText = (type: string, language: string): string => nativeTypeLabel(type, language) ?? t('mapGtfoChecks.gameData', {}, language);
interface GeneratedOwner {
    levelId: string;
    levelName: string;
    ownerKind: 'layout' | 'block';
    ownerId: string;
    type: string;
    id: number;
    objectId: string | null;
}
const ownerKeyOf = (block: {type: string; id: string}): string => {
    const prefix = 'generated:' + block.type + ':';
    return typeof block.id === 'string' && block.id.startsWith(prefix) ? block.id.slice(prefix.length) : String(block.id);
};
/** 编译期块标识：`nativeStructuralBindings` 用的同一个函数与同一个 owner 拼写。 */
const generatedId = (type: string, owner: string): number => nativeBlockIdentity(type, owner, {}, new Set<string>());
function rootZoneId(project: MapProject, layoutId: string): string | null {
    const layout = project.native?.layouts.find(row => row.id === layoutId);
    if (layout?.rootZoneId) return layout.rootZoneId;
    return project.zones.find(zone => zone.layoutId === layoutId)?.id ?? null;
}
function generatedOwners(entry: GtfoRundownEntry): GeneratedOwner[] {
    const project = entry.project,
        rows: GeneratedOwner[] = [];
    (project.native?.layouts ?? []).forEach(layout => {
        rows.push({
            levelId: entry.id,
            levelName: entry.name ?? project.name,
            ownerKind: 'layout',
            ownerId: layout.id,
            type: 'LevelLayout',
            id: generatedId('LevelLayout', layout.id),
            objectId: rootZoneId(project, layout.id)
        });
    });
    (project.native?.blocks ?? []).forEach(block =>
        rows.push({
            levelId: entry.id,
            levelName: entry.name ?? project.name,
            ownerKind: 'block',
            ownerId: block.id,
            type: block.type,
            id: generatedId(block.type, ownerKeyOf(block)),
            objectId: block.layoutId ? rootZoneId(project, block.layoutId) : null
        })
    );
    return rows;
}
/** 块标识冲突。判定范围就是它真正出问题的范围：一关内编译出的标识（同一编译里两个块撞上会直接抛错）
 *  与原版数据块。跨关的同名标识不是冲突——导出会给每关重新分配编号（`site/map-game.ts` 的 `allocate`，
 *  分配时避开原版编号），所以这里不把两关同源当成错误；基础包不带原生数据块，没有第三张表要核对。 */
export function persistentIdIssues(entries: GtfoRundownEntry[], data: NativeGameData, {language = 'zh'}: {language?: string} = {}): GtfoCheckIssue[] {
    const issues: GtfoCheckIssue[] = [],
        reported = new Set<string>();
    for (const entry of entries) {
        const owners = generatedOwners(entry),
            vanilla = new Map<string, Set<number>>(),
            seen = new Map<string, GeneratedOwner>();
        for (const owner of owners) {
            let vanillaIds = vanilla.get(owner.type);
            if (!vanillaIds) {
                vanillaIds = new Set((data[owner.type]?.Blocks ?? []).map(block => block.persistentID));
                vanilla.set(owner.type, vanillaIds);
            }
            const key = owner.type + ':' + owner.id,
                first = seen.get(key),
                vanillaHit = vanillaIds.has(owner.id);
            if (!first) seen.set(key, owner);
            const origin = first ? 'within-level' : vanillaHit ? 'vanilla' : null;
            if (!origin) continue;
            if (reported.has(entry.id + '\\0' + owner.ownerId)) continue;
            reported.add(entry.id + '\\0' + owner.ownerId);
            const path = 'native.' + (owner.ownerKind === 'layout' ? 'layouts' : 'blocks') + '[' + owner.ownerId + ']';
            issues.push(
                issue(
                    'persistent-id-conflict',
                    'error',
                    path,
                    owner.objectId,
                    {
                        scope: owner.levelName,
                        kind: nativeTypeText(owner.type, language),
                        origin: t('mapGtfoChecks.origin' + (origin === 'within-level' ? 'WithinLevel' : 'Vanilla'), {}, language)
                    },
                    language
                )
            );
        }
    }
    return issues;
}

// ── 5. 枚举字段里的未知数值 ──────────────────────────────────────────────────────────────
/**
 * 枚举字段里的未知数值。作者可以用通用字段编辑器往枚举字段写任意数字，游戏只读原始 int，
 * 所以按 dbs 的规则只警告（终端指令规则已由 `map-native-checks` 的 `terminal-command-rule`
 * 按 error 报，这里不重复）。原版 revision-34873 快照中的枚举值都在成员表内，但作者编辑和当前
 * 生成器的私有 Difficulty 都可能产生未知值；作者未知值照常警告。仅当前全 Rundown 分配计划核实无冲突的生成 8–255 槽位免于通用枚举提示；
 * 依据是实际写入的 owner / 路径 / 对象身份与分配计划，不是数字相等，也不代表游戏选怪验证。`open` 枚举按 dbs 的规则放行整数。
 */
export function unknownEnumIssues(game: NativeGameDocument | null | undefined, {language = 'zh'}: {language?: string} = {}): GtfoCheckIssue[] {
    if (!game) return [];
    return withNativeDifficultyScan(game, allocatedDifficulty => {
        const issues: GtfoCheckIssue[] = [];
        const known = (name: string, value: number): boolean => {
            const definition = nativeEnum(name);
            if (!definition) return true;
            if (definition.members.some(member => member.value === value)) return true;
            if (definition.open && Number.isInteger(value)) return true;
            return definition.isFlags && nativeEnumLabel(name, value) !== null;
        };
        const fieldPath = (steps: readonly (string | number)[]) => steps.map(step => (typeof step === 'number' ? '[' + step + ']' : step)).join('.');
        const inspect = (block: NativeBlock, type: string, label: string, where: string) => {
            const visit = (value: JsonValue, path: (string | number)[]) => {
                if (Array.isArray(value)) {
                    value.forEach((child, index) => visit(child, [...path, index]));
                    return;
                }
                if (!isNativeBlock(value)) return;
                for (const [key, child] of Object.entries(value)) {
                    const target = [...path, key];
                    if (child !== null && typeof child === 'object') {
                        visit(child, target);
                        continue;
                    }
                    if (typeof child !== 'number' || key === 'SpecialCommandRule') continue;
                    const field = nativeField(type, target);
                    if (!field || field.kind !== 'enum' || known(field.type, child)) continue;
                    const id = typeof block.persistentID === 'number' ? block.persistentID : null;
                    if (field.type === 'eEnemyRoleDifficulty' && allocatedDifficulty(value, type, id, target)) continue;
                    const generated = field.type === 'eEnemyRoleDifficulty' ? generatedNativeDifficultySource(game, value, type, id, target) : undefined;
                    const named = nativeFieldLabel(target, language);
                    issues.push({
                        ...issue(
                            'unknown-enum-value',
                            'warning',
                            'native.' + label + '.' + fieldPath(target),
                            null,
                            {where, field: named ?? '', value: child},
                            language
                        ),
                        native: {
                            type,
                            id,
                            path: target,
                            value: child,
                            ...(generated?.budgetId && generated.zoneId ? {generatedDifficulty: {budgetId: generated.budgetId, zoneId: generated.zoneId}} : {})
                        }
                    });
                }
            };
            visit(block, []);
        };
        inspect(game.level, EXPEDITION_NATIVE_TYPE, 'level', t('mapGtfoChecks.levelSettings', {}, language));
        for (const [type, blocks] of Object.entries(game.blocks))
            for (const block of blocks) inspect(block, type, type + ' ' + block.persistentID, nativeTypeText(type, language));
        return issues;
    });
}

// ── 导入文本诊断 ────────────────────────────────────────────────────────────────────────
interface ImportDiagnostic {
    ok: boolean;
    value?: unknown;
    code?: 'trailing-comma' | 'comment' | 'syntax';
    line?: number;
    column?: number;
    message?: string;
}
function lineColumn(text: string, position: number): {line: number; column: number} {
    const upto = text.slice(0, Math.max(0, position)),
        lines = upto.split('\n');
    return {line: lines.length, column: (lines[lines.length - 1] ?? '').length + 1};
}
/** JSON.parse 报的位置之外再认一次尾逗号与注释：这两类是手写导入文件最常见的错，
 *  报出准确的行列号比「Unexpected token」有用。 */
function scanJsonHazard(text: string): {code: 'trailing-comma' | 'comment'; position: number} | null {
    let inString = false,
        escaped = false;
    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        if (inString) {
            if (escaped) escaped = false;
            else if (char === '\\') escaped = true;
            else if (char === '"') inString = false;
            continue;
        }
        if (char === '"') {
            inString = true;
            continue;
        }
        if (char === '/' && (text[index + 1] === '/' || text[index + 1] === '*')) return {code: 'comment', position: index};
        if (char === ',') {
            let next = index + 1;
            while (next < text.length && /\s/.test(text[next])) next++;
            if (text[next] === '}' || text[next] === ']') return {code: 'trailing-comma', position: index};
        }
    }
    return null;
}
/** 导入任何 JSON 文本都走这一处：失败时给出行列号与明确文案，成功时返回解析值。 */
export function importJsonDiagnostics(text: string, language = 'zh'): ImportDiagnostic {
    try {
        return {ok: true, value: JSON.parse(text)};
    } catch (error) {
        const detail = errorMessage(error);
        const match = /at position (\d+)/.exec(detail),
            position = match ? Number(match[1]) : null;
        const hazard = scanJsonHazard(text);
        const at = hazard ? hazard.position : position;
        if (at === null) return {ok: false, code: 'syntax', line: 0, column: 0, message: t('mapGtfoChecks.importUnreadable', {detail}, language)};
        const {line, column} = lineColumn(text, at);
        const kind = hazard?.code ?? 'syntax';
        const key = kind === 'trailing-comma' ? 'importTrailingComma' : kind === 'comment' ? 'importComment' : 'importSyntax';
        return {ok: false, code: kind, line, column, message: t('mapGtfoChecks.' + key, {line, column, detail}, language)};
    }
}

/** 一关的 GTFO 专用检查：扩展方向、区域 LocalIndex、随机卵荚请求。 */
export function inspectGtfoProject(
    project: MapProject,
    {templates = [], language = 'zh'}: {templates?: NativeRoomTemplate[]; language?: string} = {}
): GtfoCheckIssue[] {
    return [
        ...expansionDirectionIssues(project, {templates, language}),
        ...zoneLocalIndexIssues(project, {language}),
        ...respawnSackIssues(project, {language})
    ];
}
