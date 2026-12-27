import type {MapSelection} from '../state/map-selection.ts';
import {nativeObjects} from '../../../forge/map/map-native-values.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';

/** 随机物品按区域里的池条目选中；同一种物品在别的区域仍是另一行。 */
export function outlineSelectionId(selection: MapSelection | null | undefined, project?: MapProject): string | undefined {
    if (!selection) return undefined;
    if (selection.type === 'model' && project) {
        const linked = (project.interactionPoints ?? []).filter(point => point.appearance?.placedModelId === selection.id);
        if (linked.length === 1) return `interaction-point:${linked[0].id}`;
    }
    if (selection.type === 'fixed-item' && project) {
        const room = project.rooms.find(row => row.fixedItems?.some(item => item.id === selection.id)),
            item = room?.fixedItems?.find(row => row.id === selection.id);
        if (item?.kind === 'terminal') {
            const placements = nativeObjects(project.zones.find(row => row.id === item.role.zoneId)?.nativeFields.TerminalPlacements),
                index = placements.findIndex(row => row.authorId === item.role.placementId);
            if (index >= 0) return `terminal:${item.role.zoneId}:${index}`;
        }
    }
    if (selection.type === 'terminal') return `terminal:${selection.roomId}:${selection.id}`;
    if (selection.type === 'random-item') return selection.zoneId ? `random-item:${selection.zoneId}:${selection.id}` : undefined;
    return `${selection.type}:${selection.id}`;
}

/** 树键带区域身份，导航仍使用原来的池条目 id 与真实所属区域。 */
export function randomItemOutlineTarget(zoneId: string, id: string): {id: string; selection: MapSelection} {
    const selection: MapSelection = {id, type: 'random-item', zoneId};
    return {id: outlineSelectionId(selection)!, selection};
}
