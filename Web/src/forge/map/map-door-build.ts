import {t} from '../../shared/i18n/i18n.ts';
/** 门的建造设置（合同 §4.2.11：弱锁类型、开局强开与安全门翻面归 Zone 的进入条件）。三项都不是原版数据块字段，
 *  由 ForgeMap 在关卡生成时写进门对象，所以网站把它们写成 `forge/map-fields/door-build.forge`，形状照模组
 *  `MapFieldDocuments.cs`：`{entries:[{block,target:{level,object},fields}]}`。
 *
 *  - 开局强开、安全门翻面：`forge.vanilla.door.gate`，目标是区域的入口安全门 `door/<d>/<l>/<z>/security`；
 *  - 弱锁类型：`forge.vanilla.door.weaklock`，目标是区域 `gtfo.zone:<d>:<l>:<z>`，作用于两侧都在这个区域里的每一扇弱门
 *    （弱门自己的编号每局不同，写不出单扇）。 */
import {mapPluginFolder} from './map-plugin-folder.ts';
import {mapObjectDoorAddress, type MapObjectAddressSource} from './map-object-address.ts';
import type {MapProject, MapZone} from './map-types.ts';

export const mapDoorBuildDocumentPath = mapPluginFolder + '/forge/map-fields/door-build.forge';
const doorGateBlock = 'forge.vanilla.door.gate';
const doorWeakLockBlock = 'forge.vanilla.door.weaklock';
/** `eWeakLockType`：0 不上锁、1 近战可砸、2 可黑入。 */
const weakLockTypes = Object.freeze([0, 1, 2] as const);
export type WeakLockType = (typeof weakLockTypes)[number];

/** 区域上作者写过的门建造设置；没写的项留给游戏自己决定，整项没写就不存。 */
export interface ZoneDoorBuild {
    openAtStart?: true;
    flipSecurity?: true;
    weakLock?: WeakLockType;
}

export function isWeakLockType(value: unknown): value is WeakLockType {
    return weakLockTypes.includes(value as WeakLockType);
}

/** 改一个区域的门建造设置：`false` / `null` 清掉这一项，全部清空时删掉整项。 */
export function setZoneDoorBuild(
    project: MapProject,
    zoneId: string,
    patch: {openAtStart?: boolean; flipSecurity?: boolean; weakLock?: WeakLockType | null}
): MapProject {
    const zone = project.zones.find(row => row.id === zoneId);
    if (!zone) throw Error(t('authoringMessages.mapDoorBuild.unknown_zone_b8732c') + zoneId);
    const next: ZoneDoorBuild = {...zone.doorBuild};
    if (patch.openAtStart !== undefined) {
        if (patch.openAtStart) next.openAtStart = true;
        else delete next.openAtStart;
    }
    if (patch.flipSecurity !== undefined) {
        if (patch.flipSecurity) next.flipSecurity = true;
        else delete next.flipSecurity;
    }
    if (patch.weakLock !== undefined) {
        if (patch.weakLock === null) delete next.weakLock;
        else if (isWeakLockType(patch.weakLock)) next.weakLock = patch.weakLock;
        else throw Error(t('authoringMessages.mapDoorBuild.invalid_weak_lock_type_e8d57e') + String(patch.weakLock));
    }
    if (Object.keys(next).length) zone.doorBuild = next;
    else delete zone.doorBuild;
    return project;
}

/** 入口门的两项只有有入口门的区域才有：出生区域没有入口门。 */
export function zoneHasEntranceGate(zone: Pick<MapZone, 'parentZoneId'>): boolean {
    return zone.parentZoneId !== null;
}

export interface DoorBuildLevel extends MapObjectAddressSource {
    reference: string;
}
interface DoorBuildEntry {
    block: string;
    target: {level: string; object: string};
    fields: Record<string, boolean | number>;
}

/** 整份 Rundown 的门建造文档行。地址用导出绑定渲染，与行为挂载的门地址同一处；渲染不出（出生区域、层间大门、
 *  坐标不确定）就是导出错误，报出区域与原因，而不是丢掉这一项。 */
export function doorBuildEntries(levels: readonly DoorBuildLevel[]): DoorBuildEntry[] {
    const entries: DoorBuildEntry[] = [];
    for (const level of levels)
        for (const zone of level.project.zones) {
            const build = zone.doorBuild;
            if (!build) continue;
            const gate: Record<string, boolean> = {};
            if (build.openAtStart) gate.ForceOpenFromStart = true;
            if (build.flipSecurity) gate.ForceSecurityFlip = true;
            if (Object.keys(gate).length)
                entries.push({block: doorGateBlock, target: {level: level.reference, object: mapObjectDoorAddress(level, zone.id)}, fields: gate});
            if (build.weakLock !== undefined) {
                const binding = level.bindings.zones?.[zone.id],
                    layout = binding ? level.bindings.layouts?.[binding.layoutId] : undefined;
                if (!binding || !layout) throw Error(t('authoringMessages.mapDoorBuild.zone_has_no_exported_coordinates_2a1bb7') + zone.id);
                entries.push({
                    block: doorWeakLockBlock,
                    target: {level: level.reference, object: `gtfo.zone:${layout.dimension}:${layout.layer}:${binding.index}`},
                    fields: {eWeakLockType: build.weakLock}
                });
            }
        }
    return entries;
}
