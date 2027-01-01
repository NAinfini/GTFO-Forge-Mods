/** 触发区（裁定 112 / 119）：地图编辑器里的一个对象，不是渲染物。形状、尺寸、位姿、盯谁与
 *  「阻挡玩家」都存在对象上，导出成一个包文档 `BepInEx/plugins/<包>/forge/trigger-zones.forge`；
 *  运行期由主机每 tick 用同一套形状数学测玩家/敌人位置，维护区内集合，发
 *  `forge.trigger.spatial.entered` / `forge.trigger.spatial.exited`，事件带上 `zone`（区这个地图对象）
 *  与 `target`（进出的实体）。
 *
 *  这个文档的语法在模组仓 `Mods/ForgeEngine/Map/Triggers/TriggerZoneContract.cs`：根是 `{schemaVersion:"1.0.0",zones:[...]}`，
 *  一条区写 `id / level / room / shape / size / position / rotation / who / blocksPlayers`，再加可选的
 *  `appearance / label / enabled / visible / group / route`（外观、文字、状态、分组与路线），多一个字段整份
 *  文档就会被拒（模组按未知字段拒绝，不猜）。所以本文件写下的字段拼写就是跨仓合同：
 *  - `room` 是区所在房间的定位符，与 `forge-project.forge.objectReferences` 里那条房间引用逐字同形
 *    （`unique-geomorph-in-zone`：作者区域 id、那个区域的原生三元定位 `dimension / layer / localIndex`、
 *    房间定义 id 与 revision、原版 prefab 身份）。模组侧解析不了作者区域 id，所以区域的原生定位必须写在定位符
 *    上：模组先按三元定位定区域，再在该区域内找唯一的同源房间（裁定 152.2）；
 *  - `size` 是米的全长：盒读三条棱，球读一个直径，胶囊读直径与含两端球帽的总高；
 *  - `rotation` 是 `x y z w` 顺序的单位四元数（工程存 Unity 欧拉角（度），导出时换算一次）；
 *  - `who` 是 `player|enemy|both`，只在区对象上，节点自己没有这个参数（裁定 119.3）；
 *  - `level` 是关卡在包里的槽位拼写 `<Rundown块id>:<tier>:<序号>`，与 `level` 挂载同一种写法。
 *
 *  位姿是**房间局部坐标**：编辑器一次只画一个房间，物品与敌人也存局部位姿，区必须读得懂同一个
 *  坐标系，作者才可能把轮廓放在自己看到的位置上。房间的世界位姿只有游戏生成完那一关才有答案，所以模组
 *  侧在关卡生成后按同一个房间引用解析房间的世界位姿，再把区的位置与旋转换算成世界（裁定 123）：区行不带
 *  房间，或房间在工程里定位不到，都不能导出——一个没换算过的位姿就是一个位置错的体积。
 *
 *  工程存的就是游戏坐标：**预制体根 Unity 局部**（米），转动是 Unity 欧拉角（度）——`TriggerZoneContract.cs` 的`
 *  `TriggerZoneRoomPose.Point` 直接把它当房间局部坐标，导出原样写出；定位符由 `map-room-locators.ts` 从编译后的关卡与
 *  原生房间目录推导，与定点物品、定点敌人读同一份。
 *
 *  诊断只给码与参数，文案由 `site/locales/<语言>/mapTriggerZone.ts` 拥有——同一条问题在面板、导出
 *  闸门和工程校验里说的是同一句话。
 */
import {formatVersion} from '../forge-version.ts';
import {unityQuaternion} from '../rotation.ts';
import {mapObjectAttachments} from './map-forge-plans.ts';
import {readTextResource, textResourceLiteral, type TextResourceContract} from '../text-resource.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {finiteSingle} from './map-room-point.ts';
import {nativeSingleMax} from '../native-single.ts';
import type {ForgePlanAttachment} from '../runtime-contracts.ts';
import {triggerZoneAddress} from './map-object-address.ts';
import {mapObjectGroupValid} from './map-object-groups.ts';
import {parseMapObjectAddress} from '../map-object-address.ts';
import type {RuntimeRoomLocator} from './map-balance-report.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {placementRoomLocatable} from './map-room-locators.ts';
import type {PlacementRoom, PlacementRoomFacts} from './map-room-locators.ts';
import {isFiniteNumber, isRecord, deepCopyForgeJson} from '../json.ts';

/** 形状、盯谁与挂载类别都是封闭集合：模组侧按名字读，网站侧按名字写，两边不各自造一套拼写。 */
export const mapTriggerZoneShapes = ['box', 'sphere', 'capsule', 'cylinder'] as const;
export type MapTriggerZoneShape = (typeof mapTriggerZoneShapes)[number];
export const mapTriggerZoneWhos = ['player', 'enemy', 'both'] as const;
export type MapTriggerZoneWho = (typeof mapTriggerZoneWhos)[number];

/** 一个包一份文档，路径与模组 `TriggerZoneData` 扫描的 `plugins/<一个目录>/forge/<名字>` 一致。 */
const mapTriggerZoneDocumentFile = 'trigger-zones.forge';
export const mapTriggerZoneDocumentPath = mapPluginFolder + '/forge/' + mapTriggerZoneDocumentFile;

/** 文档预算和身份格式与模组一致；位姿和尺寸只检查原生数值表示。 */
export const mapTriggerZoneLimits = {
    minSize: -nativeSingleMax,
    maxSize: nativeSingleMax,
    maxPosition: nativeSingleMax,
    maxZones: 512,
    maxIdLength: 128
} as const;
const mapTriggerZoneDefault = {
    shape: 'box' as MapTriggerZoneShape,
    size: [2, 2, 2] as [number, number, number],
    who: 'both' as MapTriggerZoneWho,
    blocksPlayers: false,
    enabled: true,
    visible: true
};

export const triggerZoneAppearanceStyles = ['outline', 'solid', 'sensor'] as const;
export const triggerZoneRouteModes = ['once', 'pingpong', 'loop'] as const;
export interface TriggerZoneAppearance {
    style: (typeof triggerZoneAppearanceStyles)[number];
    color: string;
    opacity: number;
    glow: number;
}
interface TriggerZoneLabel {
    text: TextResourceContract;
    offset: number;
}
export interface TriggerZoneRoute {
    points: [number, number, number][];
    speed: number;
    mode: (typeof triggerZoneRouteModes)[number];
    autoStart: boolean;
}

export interface MapTriggerZone {
    id: string;
    name: string;
    /** `MapProject.rooms[].id`：区的位姿就是这个房间的局部坐标。 */
    roomId: string;
    shape: MapTriggerZoneShape;
    /** 米，沿局部轴的整体尺寸：盒是 xyz 全长，球是直径（x），胶囊是直径（x）与含两端球帽的总高（y）。 */
    size: [number, number, number];
    /** 米，游戏坐标（预制体根 Unity 局部），指形状中心。 */
    position: [number, number, number];
    /** Unity 欧拉角（度，与工程里其他物件同一套写法），导出时换算成四元数。 */
    rotation: [number, number, number];
    /** 区盯谁：玩家、敌人或两者。缺省 `both`，因为它是唯一藏不住目标的取值。 */
    who: MapTriggerZoneWho;
    /** 勾上就按包数据在各机生成 layer 13 的实体碰撞体，只挡玩家，不改导航。 */
    blocksPlayers: boolean;
    /** 可选外观：各机按包数据绘制，不参与判定；
     *  没有这一项，区在游戏里看不见。红圈样式是 sensor 外观的球形触发区。 */
    appearance?: TriggerZoneAppearance;
    label?: TriggerZoneLabel;
    enabled?: boolean;
    visible?: boolean;
    group?: string;
    route?: TriggerZoneRoute;
    /** 按身体判定：站立玩家大小的胶囊碰到区就算在里面；关着只看脚下那一点。细的区（激光）要开。 */
    bodyHit?: boolean;
}

/** 包里的一条区：字段与顺序由模组那份语法的 `Known` 决定，多一个都会被拒。`room` 是区所在房间的定位符，
 *  与 `forge-project.forge.objectReferences` 的房间引用逐字同形——区的位置与旋转是它的局部坐标。
 *  `appearance` 缺失时不绘制范围。 */
type TriggerZonePackageRow = {
    id: string;
    level: string;
    room: RuntimeRoomLocator;
    shape: string;
    size: number[];
    position: number[];
    rotation: number[];
    who: string;
    blocksPlayers: boolean;
    enabled: boolean;
    visible: boolean;
    appearance?: TriggerZoneAppearance;
    label?: {text: string; offset: number};
    group?: string;
    route?: TriggerZoneRoute;
    bodyHit?: boolean;
};

/** 显示颜色的写法：模组 `TriggerZoneDisplay.TryParse` 只读 `#RRGGBB`。 */
const appearanceColorPattern = /^#[0-9A-Fa-f]{6}$/;
/** 红圈样式的示例预设：半径 2.3 米、只感应玩家，红色半透明体积与圆面。
 *  这是 Forge 的外观预设，不是原版 R8 传感器。 */
export const redCircleStyleDefaults = {radius: 2.3, color: '#FF3B30', opacity: 0.3, glow: 0.25} as const;

/** 范围外观的绘制规则，游戏里的 `ZoneVolume`（ForgeCore）按同样的数字画：不透明度 0–1；发光 0–`glowCeiling`，颜色乘 1+发光；
 *  `sensor` 样式的柱身只画不透明度的 `sensorBodyShare`，地面圆盘用全值，其余样式整体用全值。编辑器预览读这里。 */
export const triggerZoneLook = {glowCeiling: 4, sensorBodyShare: 0.25} as const;

/** 预览用的画法：颜色已乘好发光（0–1 夹取，与游戏里的白化上限一致），柱身与地面圆盘的不透明度。 */
export function triggerZonePaint(a: TriggerZoneAppearance): {rgb: [number, number, number]; body: number; floor: number} {
    const opacity = Math.min(Math.max(a.opacity, 0), 1),
        gain = 1 + Math.min(Math.max(a.glow, 0), triggerZoneLook.glowCeiling),
        channel = (at: number) => Math.min(1, (parseInt(a.color.slice(at, at + 2), 16) / 255) * gain);
    return {rgb: [channel(1), channel(3), channel(5)], body: a.style === 'sensor' ? opacity * triggerZoneLook.sensorBodyShare : opacity, floor: opacity};
}

/** 新建「红圈样式」：就是使用 sensor 外观、只盯玩家的球形触发区，挂载、导出与判定都走触发区的同一条路径。 */
export function createRedCircleStyleZone(id: string, name: string, roomId: string, position: [number, number, number] = [0, 0, 0]): MapTriggerZone {
    const diameter = redCircleStyleDefaults.radius * 2;
    return createTriggerZone(id, name, roomId, {
        shape: 'sphere',
        size: [diameter, diameter, diameter],
        position,
        who: 'player',
        appearance: {style: 'sensor', color: redCircleStyleDefaults.color, opacity: redCircleStyleDefaults.opacity, glow: redCircleStyleDefaults.glow}
    });
}

/** 一条诊断：`code` 是 `mapTriggerZone.problem.<code>` 的尾段，`params` 填文案里的占位符。 */
export interface TriggerZoneProblem {
    path: string;
    code: string;
    params: Record<string, string | number>;
    severity?: 'note';
}

const shapes: readonly string[] = mapTriggerZoneShapes,
    whos: readonly string[] = mapTriggerZoneWhos;
const tuple = (value: unknown, fallback: readonly [number, number, number]): [number, number, number] =>
    [0, 1, 2].map(index => (isFiniteNumber((value as number[])?.[index]) ? (value as number[])[index] : fallback[index])) as [number, number, number];
const axes = ['x', 'y', 'z'] as const;

/** 区的 id 生成：**不能**用 `makeId`——它写的是 `prefix:uuid`，而模组那份语法的 id 不允许 `:`
 *  与 `/`，一个冒号就会让整份文档被拒。区 id 同时是行为挂载的地址与事实里的区名，只有一处拼写。 */
export function makeTriggerZoneId(): string {
    const suffix = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    return 'trigger-zone-' + suffix;
}

export function createTriggerZone(id: string, name: string, roomId: string, overrides: Partial<MapTriggerZone> = {}): MapTriggerZone {
    const zone: MapTriggerZone = {
        id,
        name,
        roomId,
        shape: overrides.shape && shapes.includes(overrides.shape) ? overrides.shape : mapTriggerZoneDefault.shape,
        size: tuple(overrides.size, mapTriggerZoneDefault.size),
        position: tuple(overrides.position, [0, 0, 0]),
        rotation: tuple(overrides.rotation, [0, 0, 0]),
        who: overrides.who && whos.includes(overrides.who) ? overrides.who : mapTriggerZoneDefault.who,
        blocksPlayers: overrides.blocksPlayers === true,
        enabled: overrides.enabled ?? true,
        visible: overrides.visible ?? true,
        ...(overrides.appearance ? {appearance: {...overrides.appearance}} : {}),
        ...(overrides.label ? {label: {text: deepCopyForgeJson(overrides.label.text), offset: overrides.label.offset}} : {}),
        ...(overrides.group !== undefined ? {group: overrides.group} : {}),
        ...(overrides.route ? {route: deepCopyForgeJson(overrides.route)} : {}),
        ...(overrides.bodyHit ? {bodyHit: true} : {})
    };
    if (zone.route?.points.length) zone.position = [...zone.route.points[0]];
    return zone;
}

/** 形状自己的量：盒读全长，球与胶囊读半径，胶囊的高度是含球帽的总高。导出与轮廓共用这一处换算。 */
function triggerZoneMeasures(zone: Pick<MapTriggerZone, 'shape' | 'size'>): {radius: number; height: number; extents: [number, number, number]} {
    const [x, y, z] = tuple(zone.size, [1, 1, 1]);
    return {radius: x / 2, height: y, extents: [x, y, z]};
}

/** 一个区的毛病，逐条给出路径与码；空的数组就是合法。`rooms` 给了就一起核对房间（编辑期的
 *  `placementRoomLocatable`）——房间不存在与房间定位不到是两条不同的毛病，模组在关卡生成后拒绝的是后者。
 *  这里挡下的每一条都是模组那份文档语法会拒的：数值表示、
 *  id 的字符集与长度、`who` 的取值、房间定位符的取值。 */
export function triggerZoneProblems(zone: MapTriggerZone, rooms?: ReadonlyMap<string, PlacementRoomFacts & {name?: string}>): TriggerZoneProblem[] {
    const problems: TriggerZoneProblem[] = [];
    const id = typeof zone?.id === 'string' ? zone.id : '';
    if (!id || id.trim() !== id || id.length > mapTriggerZoneLimits.maxIdLength || id.includes(':') || id.includes('/') || /[\x00-\x1f\x7f]/.test(id))
        problems.push({path: 'id', code: 'id_invalid', params: {id, max: mapTriggerZoneLimits.maxIdLength}});
    if (typeof zone?.name !== 'string' || !zone.name.trim()) problems.push({path: 'name', code: 'name_missing', params: {}});
    if (rooms) {
        const room = rooms.get(zone?.roomId);
        if (!room) problems.push({path: 'roomId', code: 'room_missing', params: {room: String(zone?.roomId)}});
        else if (!placementRoomLocatable(room)) problems.push({path: 'roomId', code: 'room_unlocatable', params: {room: room.name || String(room.id)}});
    }
    if (!shapes.includes(zone?.shape)) problems.push({path: 'shape', code: 'shape_unknown', params: {shape: String(zone?.shape)}});
    for (const [index, axis] of axes.entries()) {
        const size = zone?.size?.[index];
        if (!finiteSingle(size)) problems.push({path: `size.${axis}`, code: 'size_range', params: {axis, value: String(size)}});
    }
    for (const [index, axis] of axes.entries()) {
        const value = zone?.position?.[index];
        if (!finiteSingle(value)) problems.push({path: `position.${axis}`, code: 'position_range', params: {axis, value: String(value)}});
        if (!finiteSingle(zone?.rotation?.[index]))
            problems.push({path: `rotation.${axis}`, code: 'rotation_invalid', params: {axis, value: String(zone?.rotation?.[index])}});
    }
    if (!whos.includes(zone?.who)) problems.push({path: 'who', code: 'who_unknown', params: {who: String(zone?.who)}});
    if (typeof zone?.blocksPlayers !== 'boolean') problems.push({path: 'blocksPlayers', code: 'blocks_players_type', params: {}});
    const push = (path: string, code: string) => problems.push({path, code, params: {}});
    const known = (value: unknown, keys: readonly string[]) => isRecord(value) && Object.keys(value).every(key => keys.includes(key));
    if (
        !known(zone, [
            'id',
            'name',
            'roomId',
            'shape',
            'size',
            'position',
            'rotation',
            'who',
            'blocksPlayers',
            'appearance',
            'label',
            'enabled',
            'visible',
            'group',
            'route',
            'bodyHit'
        ])
    )
        push('', 'field_unknown');
    if (zone.enabled !== undefined && typeof zone.enabled !== 'boolean') push('enabled', 'boolean');
    if (zone.visible !== undefined && typeof zone.visible !== 'boolean') push('visible', 'boolean');
    if (zone.bodyHit !== undefined && typeof zone.bodyHit !== 'boolean') push('bodyHit', 'boolean');
    if (zone.group !== undefined && !mapObjectGroupValid(zone.group)) push('group', 'group_invalid');
    if (zone.appearance !== undefined) {
        const a = zone.appearance;
        if (
            !known(a, ['style', 'color', 'opacity', 'glow']) ||
            !a ||
            !triggerZoneAppearanceStyles.includes(a.style) ||
            typeof a.color !== 'string' ||
            !appearanceColorPattern.test(a.color) ||
            !finiteSingle(a.opacity) ||
            !finiteSingle(a.glow)
        )
            push('appearance', 'appearance_invalid');
    }
    if (zone.label !== undefined) {
        let textValid = true;
        try {
            readTextResource(zone.label?.text);
        } catch {
            textValid = false;
        }
        if (!known(zone.label, ['text', 'offset']) || !textValid || !finiteSingle(zone.label?.offset)) push('label', 'label_invalid');
    }
    if (zone.route !== undefined) {
        const r = zone.route;
        if (
            !known(r, ['points', 'speed', 'mode', 'autoStart']) ||
            !r ||
            !Array.isArray(r.points) ||
            r.points.length < 2 ||
            r.points.some(point => !Array.isArray(point) || point.length !== 3 || !point.every(finiteSingle)) ||
            !finiteSingle(r.speed) ||
            !triggerZoneRouteModes.includes(r.mode) ||
            typeof r.autoStart !== 'boolean'
        )
            push('route', 'route_invalid');
    }
    return problems;
}

/** 只给提示，不进入工程或导出拒绝清单；作者原值始终保存。 */
export function triggerZoneNotes(zone: MapTriggerZone): TriggerZoneProblem[] {
    const a = zone.appearance;
    return a && finiteSingle(a.opacity) && finiteSingle(a.glow) && (a.opacity < 0 || a.opacity > 1 || a.glow < 0 || a.glow > triggerZoneLook.glowCeiling)
        ? [{path: 'appearance', code: 'appearance_saturates', params: {}, severity: 'note'}]
        : [];
}

/** 一条诊断的玩家文案：面板、导出闸门与工程校验都从这里取同一句话。`locale` 只有调用方按别的语言
 *  重新渲染一条既有诊断时才给（工程校验的错误对象只存码与参数，检查面板按当前语言现取）。 */
export function triggerZoneProblemText(problem: TriggerZoneProblem, locale?: string): string {
    return t('mapTriggerZone.problem.' + problem.code, problem.params, locale);
}

/** 工程级校验：区数上限、重复 id 与逐个区的问题。导出前与 `validateProject` 读的是同一份结论。 */
export function triggerZoneIssues(project: {
    rooms?: readonly (PlacementRoomFacts & {name?: string})[];
    triggerZones?: readonly MapTriggerZone[];
}): TriggerZoneProblem[] {
    const zones = project.triggerZones ?? [],
        issues: TriggerZoneProblem[] = [];
    if (zones.length > mapTriggerZoneLimits.maxZones)
        issues.push({path: 'triggerZones', code: 'too_many', params: {count: zones.length, max: mapTriggerZoneLimits.maxZones}});
    const rooms = project.rooms ? new Map(project.rooms.map(room => [room.id, room])) : undefined;
    const seen = new Set<string>();
    for (const [index, zone] of zones.entries()) {
        if (seen.has(zone?.id)) issues.push({path: `triggerZones[${index}]`, code: 'duplicate_id', params: {id: String(zone?.id)}});
        seen.add(zone?.id);
        for (const problem of triggerZoneProblems(zone, rooms)) issues.push({...problem, path: `triggerZones[${index}].${problem.path}`});
    }
    return issues;
}

function triggerZoneById(level: {project?: {triggerZones?: readonly MapTriggerZone[]}}, id: string): MapTriggerZone | null {
    return (level.project?.triggerZones ?? []).find(zone => zone.id === id) ?? null;
}

/** 一个关卡在包里的一面：`reference` 是关卡挂载与 `rundownLevelSlots` 的同一份拼写；`rooms` 是这一关能换算
 *  位姿的房间（`map-room-locators.ts` 的 `placementRooms`：定位符与房间中心）；`triggerZones` 是作者放下的区。 */
export interface TriggerZoneLevel {
    id: string;
    reference: string;
    rooms: ReadonlyMap<string, PlacementRoom>;
    project: {triggerZones?: readonly MapTriggerZone[]};
}

/** 一个区的房间：找不到可换算的房间就没有位姿，导出在这里停下，而不是写一条指向别处的区。 */
function triggerZoneRoomOf(level: TriggerZoneLevel, zone: MapTriggerZone): PlacementRoom {
    const room = level.rooms.get(zone.roomId);
    if (!room) throw Error(t('mapTriggerZone.roomUnlocatable', {room: String(zone.roomId)}));
    return room;
}

/** 导出进包数据的那一条：房间定位符、形状与盯谁都在对象上，关卡作用域单独写清楚。位置与旋转是预制体根
 *  Unity 局部坐标（工程存的就是这一帧），模组拿到房间的世界位姿后再换算成世界（裁定 123）。 */
export function triggerZonePackageRow(level: TriggerZoneLevel, zone: MapTriggerZone): TriggerZonePackageRow {
    const {extents} = triggerZoneMeasures(zone),
        room = triggerZoneRoomOf(level, zone);
    return {
        id: zone.id,
        level: level.reference,
        room: deepCopyForgeJson(room.locator),
        shape: zone.shape,
        size: [...extents],
        position: [...(zone.route?.points[0] ?? tuple(zone.position, [0, 0, 0]))] as [number, number, number],
        rotation: unityQuaternion(tuple(zone.rotation, [0, 0, 0])),
        who: zone.who,
        blocksPlayers: zone.blocksPlayers,
        enabled: zone.enabled ?? true,
        visible: zone.visible ?? true,
        ...(zone.appearance ? {appearance: {...zone.appearance, color: zone.appearance.color.toUpperCase()}} : {}),
        ...(zone.label ? {label: {...zone.label, text: textResourceLiteral(zone.label.text)}} : {}),
        ...(zone.group !== undefined ? {group: zone.group} : {}),
        ...(zone.route ? {route: {...zone.route, points: zone.route.points.map(point => [...point] as [number, number, number])}} : {}),
        ...(zone.bodyHit ? {bodyHit: true} : {})
    };
}

/** 一个包的那份文档：整包一个文件（一份 Rundown 里的每一关都写进同一个 `zones` 数组，用 `level`
 *  区分）。区的毛病在这里变成导出闸门——不合法就不写半份文档，也不写一条指向别处的区。
 *  重复 id 直接停下：模组按 id 认区，一份文档里同一个 id 出现两次整份都会被拒。 */
export function triggerZoneDocument(levels: readonly TriggerZoneLevel[]): {schemaVersion: string; zones: TriggerZonePackageRow[]} {
    const zones: TriggerZonePackageRow[] = [],
        seen = new Set<string>();
    for (const level of levels) {
        const problems = triggerZoneIssues({triggerZones: level.project.triggerZones}).filter(problem => problem.severity !== 'note');
        if (problems.length)
            throw Error(
                t('mapTriggerZone.exportRefused', {
                    level: level.id,
                    problems: problems.map(problem => `${problem.path}: ${triggerZoneProblemText(problem)}`).join('; ')
                })
            );
        for (const zone of level.project.triggerZones ?? []) {
            if (seen.has(zone.id)) throw Error(t('mapTriggerZone.exportDuplicate', {id: zone.id, level: level.id}));
            seen.add(zone.id);
            zones.push(triggerZonePackageRow(level, zone));
        }
    }
    if (zones.length > mapTriggerZoneLimits.maxZones) throw Error(t('mapTriggerZone.exportTooMany', {count: zones.length, max: mapTriggerZoneLimits.maxZones}));
    return {schemaVersion: formatVersion, zones};
}

/** 包里要写的那个文件。阻挡玩家的区即使没有行为挂在上面也必须进包，所以导出的是整包的区，
 *  不是「被计划引用到的那几个」。 */
export function collectTriggerZoneDocuments(levels: readonly TriggerZoneLevel[]): Record<string, string> {
    return {[mapTriggerZoneDocumentPath]: JSON.stringify(triggerZoneDocument(levels), null, 2) + '\n'};
}

/** 挂在区上的行为导出的挂载目标：`map-object` + 类别 `trigger_zone` + 地址（裁定 166.2）。地址的键
 *  就是区自己的作者 id，两个仓用同一份拼写；模组按整条地址解析挂载，所以这里写出去的必须是地址，
 *  而不是区 id 本身。区 id 写不进地址（空、带 `:` 或 `/`）时导出停下，不写一条解析不了的挂载。
 *  类别由地址自己说出（`mapObjectAttachments`）；不新增挂载种类，也不新增资源种类（裁定 119.2）。 */
export function mapTriggerZoneAttachments(zoneId: string): ForgePlanAttachment[] {
    const address = triggerZoneAddress(zoneId);
    if (address === null) throw Error(t('mapTriggerZone.problem.id_invalid', {id: String(zoneId), max: mapTriggerZoneLimits.maxIdLength}));
    return mapObjectAttachments(address);
}

/** 行为上写下的区地址必须落在本关真实存在的那个区上：地址解析不出触发区、或它指的区不在这关，
 *  导出就停下，不能带走一个指向别的东西（或已经不存在的区）的挂载。 */
export function assertTriggerZoneMounts(
    level: {project: {triggerZones?: readonly MapTriggerZone[]}},
    uses: readonly {behavior: string; reference: string}[]
): void {
    for (const use of uses) {
        const parsed = parseMapObjectAddress(use.reference);
        const zone = parsed?.category === 'trigger_zone' ? triggerZoneById(level, parsed.zoneId) : null;
        if (!zone) throw Error(t('mapTriggerZone.referenceUnknown', {behavior: use.behavior, id: use.reference}));
        const problems = triggerZoneProblems(zone).filter(problem => problem.severity !== 'note');
        if (problems.length)
            throw Error(
                t('mapTriggerZone.referenceRefused', {
                    behavior: use.behavior,
                    id: use.reference,
                    problems: problems.map(problem => triggerZoneProblemText(problem)).join('; ')
                })
            );
    }
}
