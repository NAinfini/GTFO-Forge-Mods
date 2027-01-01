import {deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {MapProject} from './map-types.ts';
import {nativeObjects, nativeString} from './map-native-values.ts';

// 具名对象层是工程里的一句引用，不是新实体：它给门/终端/发电机/容器/哨戒炮/反应堆/上行终端/区域/关卡/波次起一个
// 工程内唯一、改名不影响目标的名字，导出时名字再解析成既有的 map-object 地址拼写。运行侧因此
// 看不到名字，地址格式不变。终端引用摆放时分配的作者身份，区域和序号只在导出时解析。

export const mapLevelObjectCategories = [
    'door',
    'terminal',
    'generator',
    'enemy',
    'trigger_zone',
    'interaction_point',
    'model',
    'zone',
    'level',
    'player',
    'wave',
    'item',
    'shuttlebox',
    'sentry',
    'reactor',
    'uplink',
    'item-rule',
    'enemy-rule',
    'model-rule'
] as const;
export type MapLevelObjectCategory = (typeof mapLevelObjectCategories)[number];
const mapLevelObjectCategoryKeys = {
    door: 'mapLevelObjects.category.door',
    terminal: 'mapLevelObjects.category.terminal',
    generator: 'mapLevelObjects.category.generator',
    enemy: 'map.fixedEnemy',
    trigger_zone: 'mapLevelObjects.category.trigger_zone',
    interaction_point: 'mapLevelObjects.category.interaction_point',
    model: 'mapLevelObjects.category.model',
    zone: 'mapLevelObjects.category.zone',
    level: 'mapLevelObjects.category.level',
    player: 'mapLevelObjects.category.player',
    wave: 'mapLevelObjects.category.wave',
    item: 'mapLevelObjects.category.item',
    shuttlebox: 'mapLevelObjects.category.shuttlebox',
    sentry: 'mapLevelObjects.category.sentry',
    reactor: 'mapLevelObjects.category.reactor',
    uplink: 'mapLevelObjects.category.uplink',
    'item-rule': 'mapLevelObjects.category.item-rule',
    'enemy-rule': 'mapLevelObjects.category.enemy-rule',
    'model-rule': 'mapLevelObjects.category.model-rule'
} as const satisfies Record<MapLevelObjectCategory, string>;

/** `target` 保存作者身份：门、终端、发电机、哨戒炮、传送箱、区域和波次都引用已有对象的 id；
 *  按游戏记录登记的对象引用本声明的 id，所属区域与原生编号另存在 locator 中。
 *  关卡的 `level`、全体玩家的 `player`、定点物品与敌人的作者 id。名字与目标分离。
 *  容器不把作者名字或资源分配条目当作实例；游戏编号的跨生成稳定性尚未验证。 */
export interface MapLevelObject {
    id: string;
    name: string;
    category: MapLevelObjectCategory;
    target: string;
    /** A registered native instance belongs to a stable zone, never to a saved zone number. */
    locator?: {zoneId: string; serial: number};
}

export const mapLevelObjectNameLimit = 60;

interface TerminalObjectTarget {
    zoneId: string;
    placementIndex: number;
}
export function terminalObjectTarget(project: Pick<MapProject, 'zones'>, zoneId: string, placementIndex: number): string {
    const zone = project.zones.find(row => row.id === zoneId),
        terminal = nativeObjects(zone?.nativeFields.TerminalPlacements)[placementIndex];
    if (typeof terminal?.authorId !== 'string' || !terminal.authorId) throw Error('Terminal has no author identity');
    return terminal.authorId;
}
/** The current zone and ordinal are a view of the placement identity, never a saved reference. */
export function parseTerminalObjectTarget(project: Pick<MapProject, 'zones'>, target: unknown): TerminalObjectTarget | null {
    if (typeof target !== 'string') return null;
    for (const zone of project.zones) {
        const placementIndex = nativeObjects(zone.nativeFields.TerminalPlacements).findIndex(row => row.authorId === target);
        if (placementIndex >= 0) return {zoneId: zone.id, placementIndex};
    }
    return null;
}
/** 终端的自定义指令名，按 UniqueCommands 顺序（地图里每条指令一个「效果」入口，行为编辑器按这个顺序列指令位）。 */
export function terminalCommands(project: Pick<MapProject, 'zones'>, target: string): string[] {
    const parsed = parseTerminalObjectTarget(project, target);
    if (!parsed) return [];
    const zone = project.zones.find(row => row.id === parsed.zoneId),
        placement = nativeObjects(zone?.nativeFields.TerminalPlacements)[parsed.placementIndex];
    return nativeObjects(placement?.UniqueCommands).flatMap(row => {
        const command = nativeString(row.Command);
        return command ? [command] : [];
    });
}
/** 同一个目标只该有一个名字：门、终端、区域、关卡在工程里各自只有一份身份，重复起名会让
 *  「加在哪个对象上」变得没有答案。 */
export function levelObjectFor(project: {levelObjects?: readonly MapLevelObject[]}, category: MapLevelObjectCategory, target: string): MapLevelObject | null {
    return (project.levelObjects ?? []).find(row => row.category === category && row.target === target) ?? null;
}
export interface LevelObjectSpec {
    category: MapLevelObjectCategory;
    target: string;
    name: string;
    locator?: MapLevelObject['locator'];
}
/** 选中对象 → 加功能时按需落一个具名对象：作者不需要先起名再回来加功能，名字冲突由这里收口。 */
export function ensureLevelObject(project: {levelObjects?: MapLevelObject[]}, spec: LevelObjectSpec): MapLevelObject {
    const rows = (project.levelObjects ??= []);
    const existing = rows.find(
        row =>
            row.category === spec.category &&
            (row.target === spec.target || (spec.locator && row.locator?.zoneId === spec.locator.zoneId && row.locator.serial === spec.locator.serial))
    );
    if (existing) return existing;
    const base = (spec.name || spec.target).slice(0, mapLevelObjectNameLimit);
    let name = base,
        index = 1;
    while (rows.some(row => row.name === name)) {
        const suffix = ` (${++index})`;
        name = base.slice(0, mapLevelObjectNameLimit - suffix.length) + suffix;
    }
    const created: MapLevelObject = {
        id: spec.locator ? spec.target : `object:${crypto.randomUUID()}`,
        name,
        category: spec.category,
        target: spec.target,
        ...(spec.locator ? {locator: deepCopyForgeJson(spec.locator)} : {})
    };
    rows.push(created);
    return created;
}
/** 引用话术：解析失败时作者要看到名字，所以消息统一从这一处生成。 */
export function namedObjectRef(object: Pick<MapLevelObject, 'name' | 'category'>): string {
    return t('mapLevelObjects.ref', {name: object.name, category: t(mapLevelObjectCategoryKeys[object.category])});
}
