/** 地图工坊的系统对象（合同 §4.5 C1 / C2 / C5）：原版预制件与 Forge 自己加的系统功能，在地图工坊里是“对象 + 字段”，
 *  运行时只用通用的触发与动作，不为它们新增卡。
 *
 *  三种作用域：
 *  - **摆在房间里**（关卡哨戒炮）：对象有房间与位姿（游戏坐标，即预制体根 Unity 局部，米；`yaw` 是绕 +Y 的 Unity 度数），区域由房间推出；
 *  - **区域里**（传送箱、物品生成修正）：只属于一个区域，一个区域可以有多个；
 *  - **整关一份**（全局波次、电梯货物）：每关至多一份。
 *
 *  传送箱是原版 Dumbwaiter：它的字段就是原版 `ExpeditionZoneData.DumbwaiterPlacements` 的一行（区域里的起 / 中 / 末
 *  权重与两个种子偏移），由导出器直接写进 LevelLayout 的区域（`zoneDumbwaiterPlacements`），不进下面的块字段文档。
 *  原版没有定点位姿、箱内物品、颜色与装饰的成员，这些不做；投入物品后的反应是挂在传送箱上的行为。
 *
 *  红圈样式与维度跃迁的搬运规则不是这里的对象：
 *  - 红圈样式是一个触发区外观预设（`map-trigger-zone.ts` 的 `createRedCircleStyleZone`：只盯玩家的球、使用 sensor 外观），
 *    挂载、导出与模组判定走触发区的同一条路径。原版 R8 的传感器是烤在 R8 专用房间里的世界事件对象，没有能单独放下的预制体；
 *  - 维度跃迁的搬运规则是维度自己的原版字段 `DimensionData.ForbidCarryItemWarps` / `LeaveDeployablesOnWarp`，
 *    在左栏该维度的「进出这个维度」里改（`DimensionWarpRules`），直接写进那个维度的原生块（`setDimensionWarpRule`），
 *    随原生块导出，游戏自己读。传送本身是维度旅程向导生成的原版 `DimensionWarpTeam` 事件，落点是 C4 的维度落点。
 *
 *  其余字段的块 id 与 path 逐字取自 `catalog/authoring/object-fields.json`（`map.<block>.<path>`）。被 `catalog/authoring/block-review.json`
 *  判 no 的字段不在这里；由对象身份推出的字段（哨戒炮的维度）也不让作者手填，它们由对象所在的区域给出
 *  （§4.2.1：区域编号由工程分配）。
 *
 *  导出写成 ForgeMap 读的块字段文档 `forge/map-fields/system-objects.forge`，形状照模组 `Fields/MapFieldDocuments.cs`：
 *  `{entries:[{block,target,fields}]}`。整关对象的目标只有 `level`；区域规则与房间对象的目标是 `object`（对象自己的
 *  作者 id）加 `zone`（`gtfo.zone:<d>:<l>:<z>`），房间对象再带 `room`（与触发区、定点物品同一份房间定位符），
 *  它的 `Position` 是预制体根 Unity 局部坐标（米），`Rotation` 是 Unity 欧拉角（度，只有绕 +Y 一项）。
 *  日志按 `object` 回指到这里的对象。 */
import {t} from '../../shared/i18n/i18n.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import type {PlacementRoom} from './map-room-locators.ts';
import type {RuntimeRoomLocator} from './map-balance-report.ts';
import type {NativeBindings} from './map-native-codec.ts';
import {nativeSingleMax} from '../native-single.ts';
import {isRecord, isFiniteNumber, jsonEqual, deepCopyForgeJson} from '../json.ts';
import {sentryToolLockValid, type SentryToolLock} from './map-sentry-equipment.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import type {MapProject, NativeBlock} from './map-types.ts';

const nativeInt32Min = -2147483648,
    nativeInt32Max = 2147483647;

export const mapSystemObjectDocumentPath = mapPluginFolder + '/forge/map-fields/system-objects.forge';

const mapSystemObjectKinds = ['shuttlebox', 'sentry', 'item-spawn', 'global-wave', 'elevator-cargo'] as const;
export type MapSystemObjectKind = (typeof mapSystemObjectKinds)[number];
type MapSystemObjectScope = 'room' | 'zone' | 'level';
export const mapSystemObjectScope: Readonly<Record<MapSystemObjectKind, MapSystemObjectScope>> = Object.freeze({
    shuttlebox: 'zone',
    sentry: 'room',
    'item-spawn': 'zone',
    'global-wave': 'level',
    'elevator-cargo': 'level'
});
/** 摆在区域里、在“放置 · 系统对象”里新增的种类（房间对象与区域对象）。 */
export const mapZoneToolSystemObjectKinds = mapSystemObjectKinds.filter(kind => mapSystemObjectScope[kind] !== 'level');
/** 不写进块字段文档、由导出器直接写进原版 LevelLayout 的种类。 */
const layoutSystemObjectKinds: ReadonlySet<MapSystemObjectKind> = new Set(['shuttlebox']);

/** 物品生成修正的两种规则：按比例补给资源包（原版平衡的倍数），或保证某件消耗品一定生成。 */
const itemSpawnModes = ['resource', 'force'] as const;
export type ItemSpawnMode = (typeof itemSpawnModes)[number];

export type SystemValue = boolean | number | string | readonly number[] | readonly string[];
type SystemFieldType = 'boolean' | 'integer' | 'number' | 'enum' | 'item' | 'number-list' | 'item-list';

/** 一个字段：`key` 是对象 `values` 里的键（同一种对象里唯一），`block`/`path` 是它在字段表与导出文档里的拼写。
 *  `optional` 的字段没写就不导出（游戏用它自己的值）；其余字段总有值，缺省值就是字段表的缺省值。 */
export interface SystemFieldSpec {
    key: string;
    block: string;
    path: string;
    type: SystemFieldType;
    default?: SystemValue;
    optional?: boolean;
    min?: number;
    max?: number;
    members?: readonly string[];
    length?: number;
    maxItems?: number;
    /** 这个字段只在某种模式下存在（物品生成修正的两种规则）。 */
    mode?: string;
}

/** 传送箱字段写的是原版 LevelLayout 区域上的 DumbwaiterPlacements 一行。 */
const dumbwaiterBlock = 'LevelLayout.Zones.DumbwaiterPlacements';
const sentryBlock = 'forge.eosext.LevelSpawnedSentry';
const globalWaveBlock = 'forge.globalWave.Settings';
const elevatorBlock = 'forge.advancements.Elevator';

/** 原版 `eEnemyType` 的五类，按游戏自己的顺序：全局波次的三张表都按这个顺序各写五个数。 */
export const enemyTypeSlots = ['weakling', 'standard', 'special', 'miniBoss', 'boss'] as const;

const resourcePackTypes = ['Health', 'AmmoWeapon', 'AmmoTool', 'Disinfection'] as const;
/** 电梯货物的三种说法：保持原版、整箱不带、按清单替换。 */
const elevatorCargoModes = ['vanilla', 'disabled', 'override'] as const;
export type ElevatorCargoMode = (typeof elevatorCargoModes)[number];

const flag = (key: string, block: string, path: string, value: boolean, extra: Partial<SystemFieldSpec> = {}): SystemFieldSpec => ({
    key,
    block,
    path,
    type: 'boolean',
    default: value,
    ...extra
});

// Ranges are the native type's (Int32, finite float) and ForgeMap adds no cap of its own (Mods/ForgeEngine/Map/Fields/MapFields.SystemObjects.cs).
// Sentry ammo is a multiple of the owner's class pool; the game stores it as plain floats (SentryGunInstance.Ammo / AmmoMaxCap), so only >= 0 is held.
// Editor ranges are closed, so the open lower end of Amount is held at 0.01 here.
const mapSystemObjectFieldsResource = defineDataResource('data/catalogs/enemy-birth-reference.json', value => {
    const reference = value as {costSuppliers: {name: string; allowedTotalCost: number}[]};
    const fields: Readonly<Record<MapSystemObjectKind, readonly SystemFieldSpec[]>> = Object.freeze({
        shuttlebox: [
            {key: 'weightStart', block: dumbwaiterBlock, path: 'PlacementWeights.Start', type: 'number', default: 1, min: 0, max: nativeSingleMax},
            {key: 'weightMiddle', block: dumbwaiterBlock, path: 'PlacementWeights.Middle', type: 'number', default: 1, min: 0, max: nativeSingleMax},
            {key: 'weightEnd', block: dumbwaiterBlock, path: 'PlacementWeights.End', type: 'number', default: 1, min: 0, max: nativeSingleMax},
            {key: 'areaSeed', block: dumbwaiterBlock, path: 'AreaSeedOffset', type: 'integer', default: 0, min: nativeInt32Min, max: nativeInt32Max},
            {key: 'markerSeed', block: dumbwaiterBlock, path: 'MarkerSeedOffset', type: 'integer', default: 0, min: nativeInt32Min, max: nativeInt32Max}
        ],
        sentry: [
            {key: 'gearId', block: sentryBlock, path: 'PlayerOfflineGearDBId', type: 'integer', default: 0, min: 0, max: 0xffffffff},
            {key: 'initialAmmo', block: sentryBlock, path: 'InitialAmmo', type: 'number', default: 0.5, min: 0, max: nativeSingleMax},
            {key: 'ammoCap', block: sentryBlock, path: 'AmmoCap', type: 'number', default: 1, min: 0, max: nativeSingleMax}
        ],
        'item-spawn': [
            {
                key: 'packType',
                block: 'forge.itemSpawn.ResourceSpawns',
                path: 'PackType',
                type: 'enum',
                default: 'Health',
                members: resourcePackTypes,
                mode: 'resource'
            },
            {
                key: 'amount',
                block: 'forge.itemSpawn.ResourceSpawns',
                path: 'Amount',
                type: 'number',
                default: 1,
                min: 0.01,
                max: nativeSingleMax,
                mode: 'resource'
            },
            {key: 'copies', block: 'forge.itemSpawn.PreferEmpty', path: 'Count', type: 'integer', default: 1, min: 1, max: nativeInt32Max, mode: 'resource'},
            {key: 'forceItem', block: 'forge.itemSpawn.ForceSpawn', path: 'ItemID', type: 'item', default: 0, mode: 'force'},
            {key: 'forceCount', block: 'forge.itemSpawn.ForceSpawn', path: 'Count', type: 'integer', default: 1, min: 1, max: nativeInt32Max, mode: 'force'},
            {
                key: 'forceWeights',
                block: 'forge.itemSpawn.ForceSpawn',
                path: 'PlacementWeights',
                type: 'number-list',
                default: [1, 1, 1],
                length: 3,
                min: 0,
                max: nativeSingleMax,
                mode: 'force'
            }
        ],
        'global-wave': [
            {
                key: 'allowedTotalCost',
                block: globalWaveBlock,
                path: 'AllowedTotalCost',
                type: 'number',
                optional: true,
                default: reference.costSuppliers.find(row => row.name === 'EnemyCost_Normal')!.allowedTotalCost,
                min: 0,
                max: nativeSingleMax
            },
            {key: 'heatCooldown', block: globalWaveBlock, path: 'HeatCooldownSpeed', type: 'number', optional: true, default: 25, min: 0, max: nativeSingleMax},
            {key: 'maxHeat', block: globalWaveBlock, path: 'MaxHeat', type: 'number', optional: true, default: 200, min: 0, max: nativeSingleMax},
            {
                key: 'baseWeights',
                block: globalWaveBlock,
                path: 'BaseWeights',
                type: 'number-list',
                optional: true,
                default: [1, 1, 1, 1, 1],
                length: 5,
                min: 0,
                max: nativeSingleMax
            },
            {
                key: 'heatsAtStart',
                block: globalWaveBlock,
                path: 'HeatsAtStart',
                type: 'number-list',
                optional: true,
                default: [0, 0, 0, 0, 0],
                length: 5,
                min: 0,
                max: nativeSingleMax
            }
        ],
        'elevator-cargo': [
            flag('disable', elevatorBlock, 'DisableElevatorCargo', false),
            flag('override', elevatorBlock, 'OverrideCargoItems', false),
            {key: 'items', block: elevatorBlock, path: 'CargoItems', type: 'item-list', default: [], maxItems: 16}
        ]
    });
    return fields;
});
const mapSystemObjectFields = (): Readonly<Record<MapSystemObjectKind, readonly SystemFieldSpec[]>> => mapSystemObjectFieldsResource.get();

export interface MapSystemObject {
    id: string;
    kind: MapSystemObjectKind;
    name: string;
    /** 房间对象：它所在的房间（区域由房间推出）。 */
    roomId?: string;
    /** 区域规则：它属于的区域。 */
    zoneId?: string;
    /** 房间对象的位置（房间发布帧，米）与绕 +Y 的朝向（弧度）。 */
    position?: [number, number, number];
    yaw?: number;
    /** 物品生成修正选的是哪一种规则。 */
    mode?: ItemSpawnMode;
    /** 预放哨戒炮引用工坊工具的确切版本；存在时不使用原版型号。 */
    tool?: SentryToolLock;
    values: Record<string, SystemValue>;
}

const mapSystemObjectLimits = {maxObjects: 256, maxName: 60, maxPosition: nativeSingleMax} as const;
// 模组按作者 id 语法读它（DocumentReading.AuthorId：最长 64 个字符）。
const idPattern = /^[a-z][a-z-]*-[0-9a-z-]{8,48}$/;

function makeSystemObjectId(kind: MapSystemObjectKind): string {
    const suffix = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    return kind + '-' + suffix;
}

/** 一种对象在某种模式下的字段；模式无关的字段总在。 */
export function systemObjectFields(object: Pick<MapSystemObject, 'kind' | 'mode' | 'values'>): SystemFieldSpec[] {
    const mode = object.kind === 'item-spawn' ? (object.mode ?? 'resource') : undefined;
    return mapSystemObjectFields()[object.kind].filter(field => !field.mode || field.mode === mode);
}
export function systemFieldSpec(kind: MapSystemObjectKind, key: string): SystemFieldSpec | undefined {
    return mapSystemObjectFields()[kind].find(field => field.key === key);
}
/** 字段当前的值：没写过就是缺省值；可选字段没写过是 undefined（不导出）。 */
export function systemValue(object: Pick<MapSystemObject, 'kind' | 'values'>, key: string): SystemValue | undefined {
    const spec = systemFieldSpec(object.kind, key);
    if (!spec) return undefined;
    if (Object.hasOwn(object.values, key)) return object.values[key];
    return spec.optional ? undefined : spec.default;
}

/** 新建一个对象：只写模式与位置，字段一律取缺省值（`values` 为空）。 */
export function createSystemObject(kind: MapSystemObjectKind, name: string, where: {roomId?: string; zoneId?: string} = {}): MapSystemObject {
    const scope = mapSystemObjectScope[kind];
    const object: MapSystemObject = {id: makeSystemObjectId(kind), kind, name: name.slice(0, mapSystemObjectLimits.maxName), values: {}};
    if (scope === 'room') {
        object.roomId = where.roomId ?? '';
        object.position = [0, 0, 0];
        object.yaw = 0;
    }
    if (scope === 'zone') object.zoneId = where.zoneId ?? '';
    if (kind === 'item-spawn') object.mode = 'resource';
    return object;
}

/** 写一个字段：值不合字段就拒绝（抛出带文案的错误），写回缺省值就删掉这一项，工程里只存作者真正改过的值。 */
export function setSystemValue(object: MapSystemObject, key: string, value: SystemValue | undefined): void {
    const spec = systemFieldSpec(object.kind, key);
    if (!spec) throw Error(t('mapShell.systemObjects.problem.field_unknown', {field: key}));
    if (value === undefined) {
        delete object.values[key];
        return;
    }
    const problem = valueProblem(spec, value);
    if (problem) throw Error(systemObjectProblemText({path: key, code: problem.code, params: {kind: object.kind, field: key, ...problem.params}}));
    if (!spec.optional && jsonEqual(value, spec.default)) delete object.values[key];
    else object.values[key] = Array.isArray(value) ? ([...value] as SystemValue) : value;
}

export interface SystemObjectProblem {
    path: string;
    code: string;
    params: Record<string, string | number>;
}

function valueProblem(spec: SystemFieldSpec, value: unknown): {code: string; params: Record<string, string | number>} | null {
    const range = (number: number): {code: string; params: Record<string, string | number>} | null =>
        (spec.min !== undefined && number < spec.min) || (spec.max !== undefined && number > spec.max)
            ? {code: 'range', params: {min: spec.min ?? '-', max: spec.max ?? '-', value: number}}
            : null;
    switch (spec.type) {
        case 'boolean':
            return typeof value === 'boolean' ? null : {code: 'type', params: {}};
        case 'integer':
        case 'item':
            if (!isFiniteNumber(value) || !Number.isSafeInteger(value)) return {code: 'type', params: {}};
            return spec.type === 'item' ? (value < 0 ? {code: 'range', params: {min: 0, max: '-', value}} : null) : range(value);
        case 'number':
            if (spec.block === globalWaveBlock && spec.key === 'allowedTotalCost' && isFiniteNumber(value) && value < 0)
                return {code: 'cap_negative', params: {}};
            return isFiniteNumber(value) ? range(value) : {code: 'type', params: {}};
        case 'enum':
            return typeof value === 'string' && spec.members?.includes(value) ? null : {code: 'enum', params: {}};
        default: {
            if (!Array.isArray(value)) return {code: 'type', params: {}};
            if (spec.length !== undefined && value.length !== spec.length) return {code: 'length', params: {length: spec.length}};
            if (spec.maxItems !== undefined && value.length > spec.maxItems) return {code: 'too_many_items', params: {max: spec.maxItems}};
            for (const item of value) {
                if (!isFiniteNumber(item)) return {code: 'type', params: {}};
                if (spec.type === 'item-list') {
                    if (!Number.isSafeInteger(item) || item <= 0) return {code: 'item_missing', params: {}};
                    continue;
                }
                const problem = range(item);
                if (problem) return problem;
            }
            return null;
        }
    }
}

/** 一个对象的毛病：结构、字段值与只能在导出时成立的条件（物品已选、哨戒炮装备号、投入物与投入结果一一对应）。
 *  `rooms` / `zones` 给了就一起核对对象的房间与区域还在不在。 */
export function systemObjectProblems(object: MapSystemObject, where?: {rooms: ReadonlySet<string>; zones: ReadonlySet<string>}): SystemObjectProblem[] {
    const problems: SystemObjectProblem[] = [];
    const push = (path: string, code: string, params: Record<string, string | number> = {}) => problems.push({path, code, params});
    if (!mapSystemObjectKinds.includes(object?.kind)) {
        push('kind', 'kind_unknown', {kind: String(object?.kind)});
        return problems;
    }
    if (typeof object.id !== 'string' || !idPattern.test(object.id) || !object.id.startsWith(object.kind + '-'))
        push('id', 'id_invalid', {id: String(object.id)});
    if (typeof object.name !== 'string' || !object.name.trim() || object.name.length > mapSystemObjectLimits.maxName)
        push('name', 'name_invalid', {max: mapSystemObjectLimits.maxName});
    const scope = mapSystemObjectScope[object.kind];
    const allowed = new Set([
        'id',
        'kind',
        'name',
        'values',
        ...(scope === 'room' ? ['roomId', 'position', 'yaw'] : scope === 'zone' ? ['zoneId'] : []),
        ...(object.kind === 'item-spawn' ? ['mode'] : []),
        ...(object.kind === 'sentry' ? ['tool'] : [])
    ]);
    for (const key of Object.keys(object)) if (!allowed.has(key)) push(key, 'member_unknown', {member: key});
    if (object.tool !== undefined && (!sentryToolLockValid(object.tool) || Object.hasOwn(object.values ?? {}, 'gearId'))) push('tool', 'sentry_tool_lock');
    if (scope === 'room') {
        if (typeof object.roomId !== 'string' || !object.roomId || (where && !where.rooms.has(object.roomId)))
            push('roomId', 'room_missing', {room: String(object.roomId)});
        if (
            !Array.isArray(object.position) ||
            object.position.length !== 3 ||
            !object.position.every(value => isFiniteNumber(value) && Math.abs(value) <= mapSystemObjectLimits.maxPosition)
        )
            push('position', 'position', {max: mapSystemObjectLimits.maxPosition});
        if (!isFiniteNumber(object.yaw)) push('yaw', 'type');
    }
    if (scope === 'zone') {
        if (typeof object.zoneId !== 'string' || !object.zoneId || (where && !where.zones.has(object.zoneId)))
            push('zoneId', 'zone_missing', {zone: String(object.zoneId)});
    }
    if (object.kind === 'item-spawn' && !itemSpawnModes.includes(object.mode as ItemSpawnMode)) push('mode', 'enum');
    if (!object.values || typeof object.values !== 'object' || Array.isArray(object.values)) {
        push('values', 'type');
        return problems;
    }
    const active = new Set(systemObjectFields(object).map(field => field.key));
    for (const [key, value] of Object.entries(object.values)) {
        const spec = systemFieldSpec(object.kind, key);
        if (!spec) {
            push(`values.${key}`, 'field_unknown', {field: key});
            continue;
        }
        // 另一种模式的字段不留在对象上：切换模式时由 `setSystemObjectMode` 清掉，留下来就是会被导出误读的值。
        if (!active.has(key)) {
            push(`values.${key}`, 'field_inactive', {kind: object.kind, field: key});
            continue;
        }
        const problem = valueProblem(spec, value);
        if (problem) push(`values.${key}`, problem.code, {kind: object.kind, field: key, ...problem.params});
    }
    return problems;
}

/** 导出条件：草稿可以先摆放再补，导出时这些必须成立。 */
export function systemObjectExportProblems(object: MapSystemObject): SystemObjectProblem[] {
    const problems: SystemObjectProblem[] = [];
    const value = (key: string) => systemValue(object, key);
    if (object.kind === 'sentry' && !object.tool && !(Number(value('gearId')) > 0)) problems.push({path: 'values.gearId', code: 'sentry_gear', params: {}});
    if (object.kind === 'item-spawn' && object.mode === 'force' && !(Number(value('forceItem')) > 0))
        problems.push({path: 'values.forceItem', code: 'item_missing', params: {}});
    if (object.kind === 'elevator-cargo' && value('override') === true && !((value('items') as readonly number[] | undefined) ?? []).length)
        problems.push({path: 'values.items', code: 'cargo_empty', params: {}});
    return problems;
}

/** 工程级：对象数上限、重复 id、整关对象每关一份，以及逐个对象的毛病（路径带上数组下标）。 */
export function systemObjectIssues(project: Pick<MapProject, 'systemObjects' | 'rooms' | 'zones'>): SystemObjectProblem[] {
    const objects = project.systemObjects ?? [],
        issues: SystemObjectProblem[] = [];
    if (objects.length > mapSystemObjectLimits.maxObjects)
        issues.push({path: 'systemObjects', code: 'too_many', params: {count: objects.length, max: mapSystemObjectLimits.maxObjects}});
    const where = {rooms: new Set(project.rooms.map(room => room.id)), zones: new Set(project.zones.map(zone => zone.id))};
    const seen = new Set<string>(),
        levelKinds = new Set<string>();
    for (const [index, object] of objects.entries()) {
        const path = `systemObjects[${index}]`;
        if (seen.has(object?.id)) issues.push({path, code: 'duplicate_id', params: {id: String(object?.id)}});
        seen.add(object?.id);
        if (mapSystemObjectScope[object?.kind] === 'level') {
            if (levelKinds.has(object.kind)) issues.push({path, code: 'level_duplicate', params: {kind: object.kind}});
            levelKinds.add(object.kind);
        }
        for (const problem of systemObjectProblems(object, where)) issues.push({...problem, path: `${path}.${problem.path}`});
    }
    return issues;
}

/** 诊断说给作者听：参数里的 `kind` + `field` 换成字段在界面上的名字，不把字段表里的拼写露给玩家。 */
export function systemObjectProblemText(problem: SystemObjectProblem, locale?: string): string {
    const {kind, field} = problem.params;
    const params =
        typeof kind === 'string' && typeof field === 'string'
            ? {...problem.params, field: t(`mapShell.systemObjects.fields.${kind}.${field}`, {}, locale)}
            : problem.params;
    return t('mapShell.systemObjects.problem.' + problem.code, params, locale);
}

/** 物品生成修正换一种规则：另一种规则的字段一并清掉，对象上只留当前规则的值。 */
export function setSystemObjectMode(object: MapSystemObject, mode: ItemSpawnMode): void {
    if (object.kind !== 'item-spawn') throw Error(t('mapShell.systemObjects.problem.kind_unknown', {kind: object.kind}));
    object.mode = mode;
    for (const key of Object.keys(object.values))
        if (systemFieldSpec(object.kind, key)?.mode && systemFieldSpec(object.kind, key)?.mode !== mode) delete object.values[key];
}
/** 电梯货物的模式由两个原版开关组合出来；换模式同时写两个开关，替换清单只在“按清单替换”时保留。 */
export function elevatorCargoMode(object: Pick<MapSystemObject, 'kind' | 'values'>): ElevatorCargoMode {
    return systemValue(object, 'disable') === true ? 'disabled' : systemValue(object, 'override') === true ? 'override' : 'vanilla';
}
export function setElevatorCargoMode(object: MapSystemObject, mode: ElevatorCargoMode): void {
    setSystemValue(object, 'disable', mode === 'disabled');
    setSystemValue(object, 'override', mode === 'override');
    if (mode !== 'override') setSystemValue(object, 'items', []);
}

/** 房间对象所在的区域。 */
export function systemObjectZoneId(project: Pick<MapProject, 'rooms'>, object: MapSystemObject): string | null {
    if (mapSystemObjectScope[object.kind] === 'zone') return object.zoneId ?? null;
    if (mapSystemObjectScope[object.kind] === 'room') return project.rooms.find(room => room.id === object.roomId)?.zoneId ?? null;
    return null;
}
export function systemObjectsOfZone(project: Pick<MapProject, 'systemObjects' | 'rooms'>, zoneId: string): MapSystemObject[] {
    return (project.systemObjects ?? []).filter(object => systemObjectZoneId(project, object) === zoneId);
}
export function levelSystemObject(project: Pick<MapProject, 'systemObjects'>, kind: MapSystemObjectKind): MapSystemObject | undefined {
    return (project.systemObjects ?? []).find(object => object.kind === kind);
}
/** 删房间 / 删区域时随之删掉的对象：对象只属于那个房间或区域，没有别处引用它。 */
export function removeSystemObjectsOf(project: MapProject, {roomIds = [], zoneIds = []}: {roomIds?: readonly string[]; zoneIds?: readonly string[]}): void {
    if (!project.systemObjects) return;
    const rooms = new Set(roomIds),
        zones = new Set(zoneIds);
    project.systemObjects = project.systemObjects.filter(
        object => !(object.roomId && rooms.has(object.roomId)) && !(object.zoneId && zones.has(object.zoneId))
    );
}

/** 一个关卡在包里的一面：`reference` 是关卡槽位拼写，`rooms` 是能换算位姿的房间（定位符与房间中心），
 *  `bindings` 给出区域在导出后的维度 / 层 / 区域号。 */
export interface SystemObjectLevel {
    id: string;
    reference: string;
    rooms: ReadonlyMap<string, PlacementRoom>;
    bindings: NativeBindings;
    project: MapProject;
}
interface SystemObjectTarget {
    level: string;
    object?: string;
    zone?: string;
    room?: RuntimeRoomLocator;
}
interface SystemObjectEntry {
    block: string;
    target: SystemObjectTarget;
    fields: Record<string, SystemValue | number[]>;
}

function zoneAddress(level: SystemObjectLevel, zoneId: string, object: MapSystemObject): string {
    const binding = level.bindings.zones?.[zoneId],
        layout = binding ? level.bindings.layouts?.[binding.layoutId] : undefined;
    if (!binding || !layout) throw Error(t('mapShell.systemObjects.exportZone', {name: object.name}));
    return `gtfo.zone:${layout.dimension}:${layout.layer}:${binding.index}`;
}
const unityYawDegrees = (yaw: number): number => (yaw === 0 ? 0 : Number(yaw.toFixed(4)));
const round = (value: number): number => {
    const next = Number(value.toFixed(4));
    return next === 0 ? 0 : next;
};

function refuseExport(object: MapSystemObject): void {
    const problems = [...systemObjectProblems(object), ...systemObjectExportProblems(object)];
    if (problems.length)
        throw Error(
            t('mapShell.systemObjects.exportRefused', {name: object.name, problems: problems.map(problem => systemObjectProblemText(problem)).join('; ')})
        );
}

/** 原版 `DumbwaiterPlacementData`：一个传送箱在它区域里的放置。 */
type DumbwaiterPlacement = {PlacementWeights: {Start: number; Middle: number; End: number}; AreaSeedOffset: number; MarkerSeedOffset: number};
/** 一个区域的 `DumbwaiterPlacements`：区域里的传送箱按工程里的先后各写一行。行的先后就是模组给传送箱编的序号
 *  （地址 `shuttlebox/<维>/<层>/<区>/<序号>`）——游戏按这个顺序生成是待游戏确认的一条（§4.5 C2 的 V1 探测点）。 */
export function zoneDumbwaiterPlacements(project: Pick<MapProject, 'systemObjects' | 'rooms'>, zoneId: string): DumbwaiterPlacement[] {
    return systemObjectsOfZone(project, zoneId)
        .filter(object => object.kind === 'shuttlebox')
        .map(object => {
            refuseExport(object);
            const number = (key: string) => Number(systemValue(object, key));
            return {
                PlacementWeights: {Start: number('weightStart'), Middle: number('weightMiddle'), End: number('weightEnd')},
                AreaSeedOffset: number('areaSeed'),
                MarkerSeedOffset: number('markerSeed')
            };
        });
}

/** 一个对象写成的文档行：每个块一行，只写当前模式的字段与作者写过的可选字段。写进 LevelLayout 的种类没有文档行。 */
function systemObjectEntries(level: SystemObjectLevel, object: MapSystemObject, toolGearIds: ReadonlyMap<string, number> = new Map()): SystemObjectEntry[] {
    refuseExport(object);
    if (object.tool && !toolGearIds.has(object.id)) throw Error(t('mapShell.systemObjects.problem.sentry_tool_missing', {name: object.tool.name}));
    if (layoutSystemObjectKinds.has(object.kind)) return [];
    const scope = mapSystemObjectScope[object.kind],
        target: SystemObjectTarget = {level: level.reference};
    const blocks = new Map<string, Record<string, SystemValue | number[]>>();
    const field = (block: string, path: string, value: SystemValue | number[]) => {
        let fields = blocks.get(block);
        if (!fields) blocks.set(block, (fields = {}));
        fields[path] = value;
    };
    if (scope !== 'level') {
        const zoneId = systemObjectZoneId(level.project, object);
        if (!zoneId) throw Error(t('mapShell.systemObjects.exportZone', {name: object.name}));
        target.object = object.id;
        target.zone = zoneAddress(level, zoneId, object);
    }
    if (scope === 'room') {
        const room = level.rooms.get(object.roomId!);
        if (!room) throw Error(t('mapShell.systemObjects.exportRoom', {name: object.name}));
        target.room = deepCopyForgeJson(room.locator);
        const block = mapSystemObjectFields()[object.kind][0].block;
        field(block, 'Position', object.position!.map(round));
        field(block, 'Rotation', [0, unityYawDegrees(object.yaw ?? 0), 0]);
    }
    for (const spec of systemObjectFields(object)) {
        const value = object.tool && spec.key === 'gearId' ? toolGearIds.get(object.id) : systemValue(object, spec.key);
        if (value === undefined) continue;
        // 物品号在字段表里有两种写法：电梯写数字；强制生成的 `ItemID` 是字符串（字段表 type=string）。
        field(
            spec.block,
            spec.path,
            spec.block === 'forge.itemSpawn.ForceSpawn' && spec.path === 'ItemID' ? String(value) : Array.isArray(value) ? ([...value] as SystemValue) : value
        );
    }
    return [...blocks].map(([block, fields]) => ({block, target: deepCopyForgeJson(target), fields}));
}

/** 整份 Rundown 的系统对象文档行：逐关逐对象，同一个 id 在包里出现两次就停下。 */
export function systemObjectDocumentEntries(levels: readonly SystemObjectLevel[], toolGearIds?: ReadonlyMap<string, number>): SystemObjectEntry[] {
    const entries: SystemObjectEntry[] = [],
        seen = new Set<string>();
    for (const level of levels) {
        const issues = systemObjectIssues(level.project);
        if (issues.length)
            throw Error(
                t('mapShell.systemObjects.exportRefused', {
                    name: level.project.name,
                    problems: issues.map(problem => `${problem.path}: ${systemObjectProblemText(problem)}`).join('; ')
                })
            );
        for (const object of level.project.systemObjects ?? []) {
            if (seen.has(object.id)) throw Error(t('mapShell.systemObjects.problem.duplicate_id', {id: object.id}));
            seen.add(object.id);
            entries.push(...systemObjectEntries(level, object, toolGearIds));
        }
    }
    return entries;
}

// ---- 维度跃迁（合同 §4.5 C5）：搬运规则是目标维度自己的原版字段 -------------------------------------------------

/** 原版 `DimensionData` 的两项搬运规则（`native-schema.json` 的 DimensionData 有这两个 Boolean；dump.cs:556749–556751
 *  是 0x53 / 0x54 两个字节），由跃迁时的 `IWarpableObject.OnWarp` 读（GameAssembly 反汇编，课程节点 +0x28 是维度、维度 +0x28 是 DimensionData）：
 *  - `ForbidCarryItemWarps`：`ItemInLevel.OnWarp`（RVA 0x147BC40）只对 `InventorySlot.InLevelCarry`（双手搬运的大件）读 +0x53，
 *    物品原所在维度或目的维度任一打开即生效；
 *  - `LeaveDeployablesOnWarp`：`SentryGunInstance.OnWarp`（RVA 0x1418940）读出发维度与目的维度的 +0x54，任一打开即生效。
 *  所以它们是每个维度自己的设置，影响进出这个维度的跃迁。原版只有 R6 的猎犬竞技场（DimensionDataBlock 14）把两项都打开。 */
export const dimensionWarpRules = ['ForbidCarryItemWarps', 'LeaveDeployablesOnWarp'] as const;
export type DimensionWarpRule = (typeof dimensionWarpRules)[number];
/** 两项的原版默认：新维度复制的 DimensionDataBlock 2 与字段类型的缺省都是关。 */
export const dimensionWarpVanilla: Readonly<Record<DimensionWarpRule, boolean>> = Object.freeze({ForbidCarryItemWarps: false, LeaveDeployablesOnWarp: false});

/** 一个维度的原生 `DimensionData`：维度行引用的那份原生块里的对象；维度不引用工程里的原生块时是 null（无从编辑）。 */
function dimensionData(project: Pick<MapProject, 'native'>, dimensionId: string): NativeBlock | null {
    const dimension = project.native?.dimensions.find(row => row.id === dimensionId);
    const reference = dimension && isRecord(dimension.fields.DimensionData) ? dimension.fields.DimensionData : null;
    const block = reference && typeof reference.id === 'string' ? project.native?.blocks.find(row => row.id === reference.id) : undefined;
    const data = block?.fields.DimensionData;
    return isRecord(data) ? (data as NativeBlock) : null;
}

/** 每个维度的两项搬运规则：`editable` 为 false 表示这个维度的原生块不在工程里，界面只读。缺字段按原版缺省（关）读。 */
export function dimensionWarpSettings(
    project: Pick<MapProject, 'native'>
): {dimensionId: string; index: number; editable: boolean; values: Record<DimensionWarpRule, boolean>}[] {
    return (project.native?.dimensions ?? []).map(dimension => {
        const data = dimensionData(project, dimension.id);
        const values = Object.fromEntries(dimensionWarpRules.map(rule => [rule, data?.[rule] === true])) as Record<DimensionWarpRule, boolean>;
        return {dimensionId: dimension.id, index: dimension.index, editable: data !== null, values};
    });
}

/** 写一项搬运规则到这个维度的原生块上；原生块不在工程里就拒绝，不改别处。 */
export function setDimensionWarpRule(project: Pick<MapProject, 'native'>, dimensionId: string, rule: DimensionWarpRule, value: boolean): void {
    if (!dimensionWarpRules.includes(rule)) throw Error(t('mapShell.systemObjects.problem.field_unknown', {field: rule}));
    const data = dimensionData(project, dimensionId);
    if (!data) throw Error(t('mapShell.systemObjects.warpDimensionMissing'));
    data[rule] = value;
}
