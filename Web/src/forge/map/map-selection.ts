import type {MapProject} from './map-types.ts';
import {parseTerminalObjectTarget, type LevelObjectSpec} from './map-level-objects.ts';
import {nativeObjects} from './map-native-values.ts';
import {mapItemRules} from './map-spawn-rules.ts';
import {distributionRowId} from './map-spawn-lists.ts';

export const mapSelectionTypes = [
    'room',
    'zone',
    'door',
    'connector',
    'model',
    'enemy',
    'enemy-budget',
    'random-item',
    'model-rule',
    'enemy-rule',
    'native-event',
    'terminal-command',
    'fixed-item',
    'dimension-landing',
    'extraction-point',
    'entry-landing',
    'key',
    'power',
    'terminal',
    'trigger-zone',
    'interaction-point',
    'scan-point',
    'wave-point',
    'objective',
    'system-object',
    'level-row'
] as const;
export type MapSelectionType = (typeof mapSelectionTypes)[number];
/** 终端的 `id` 是它在所属区域里的序号，区域放在 `roomId`。移动扫描的路线点（`scan-point`）：`id` 是路线点 id，`roomId` 是点所在的房间。
 *  波次的指定出怪点（`wave-point`）：`id` 是波次 id。目标（`objective`）：`id` 是层号加链上作者 id。
 *  左栏清单的一行（`level-row`，例如一条波次）：`id` 是「面板/行」，详情显示在右栏（见 inspector/map-inspector-slot.ts）。 */
export interface MapSelection {
    id: string;
    type: MapSelectionType;
    roomId?: string;
    zoneId?: string;
}

export const levelRowId = (panel: string, row: string) => panel + '/' + row;

export function sceneScanSelection(project: MapProject, id: string): MapSelection | undefined {
    const zone = project.zones.find(row => nativeObjects(row.nativeFields.WorldEventChainedPuzzleDatas).some(scan => scan.authorId === id));
    if (zone) return {type: 'level-row', id: levelRowId('scans', id), zoneId: zone.id};
}

export function systemObjectSelection(project: MapProject, id: string): MapSelection | undefined {
    const object = project.systemObjects?.find(row => row.id === id);
    if (object) return {type: 'system-object', id, roomId: object.roomId, zoneId: object.zoneId};
}

/** 具名对象在画布里对应的选中（整关、全体玩家没有）；找不到落点的对象是 undefined。 */
export function levelObjectSelection(project: MapProject, spec: Pick<LevelObjectSpec, 'category' | 'target' | 'locator'>): MapSelection | undefined {
    if (spec.category === 'level' || spec.category === 'player') return;
    if (spec.category === 'item-rule') {
        const rule = mapItemRules(project).find(row => row.id === spec.target);
        if (rule) return {type: 'random-item', id: distributionRowId('BigPickupDistribution', rule.itemId), zoneId: rule.zoneId};
        return;
    }
    if (spec.category === 'wave') {
        const wave = project.waves?.find(row => row.id === spec.target);
        if (!wave) return;
        return wave.spawn.kind === 'point'
            ? {type: 'wave-point', id: wave.id, roomId: wave.spawn.roomId}
            : {type: 'level-row', id: levelRowId('reinforcements', wave.id)};
    }
    if (spec.category === 'zone' || spec.category === 'model-rule' || spec.category === 'enemy-rule') return {type: spec.category, id: spec.target};
    if (spec.category === 'sentry' || spec.category === 'shuttlebox') return systemObjectSelection(project, spec.target);
    if (spec.category === 'interaction_point')
        return {type: 'interaction-point', id: spec.target, roomId: project.interactionPoints?.find(row => row.id === spec.target)?.roomId};
    if (spec.category === 'trigger_zone')
        return {type: 'trigger-zone', id: spec.target, roomId: project.triggerZones?.find(row => row.id === spec.target)?.roomId};
    if (spec.category === 'item' || spec.category === 'generator')
        return {type: 'fixed-item', id: spec.target, roomId: project.rooms.find(room => room.fixedItems?.some(row => row.id === spec.target))?.id};
    if (spec.category === 'model') return {type: 'model', id: spec.target, roomId: project.placedModels?.find(row => row.id === spec.target)?.roomId};
    if (spec.category === 'door') return {type: 'door', id: spec.target};
    if (spec.category === 'enemy')
        return {type: 'enemy', id: spec.target, roomId: project.rooms.find(room => room.enemySpawns.some(row => row.id === spec.target))?.id};
    if (spec.category === 'terminal') {
        const placed = project.rooms.find(room => room.fixedItems?.some(item => item.kind === 'terminal' && item.role.placementId === spec.target));
        if (placed)
            return {
                type: 'fixed-item',
                id: placed.fixedItems!.find(item => item.kind === 'terminal' && item.role.placementId === spec.target)!.id,
                roomId: placed.id
            };
        const terminal = parseTerminalObjectTarget(project, spec.target);
        if (terminal) return {type: 'terminal', id: String(terminal.placementIndex), roomId: terminal.zoneId};
    }
    if (spec.locator) return {type: 'zone', id: spec.locator.zoneId};
    return;
}
