import type {MapHoverTarget} from '../../../shared/render/map-hover-link.ts';
import {sameMapHoverTarget} from '../../../shared/render/map-hover-link.ts';
import {MapSlice} from './map-slice.ts';
import {mapSelectionTypes, type MapSelection, type MapSelectionType} from '../../../forge/map/map-selection.ts';

export type {MapSelection, MapSelectionType} from '../../../forge/map/map-selection.ts';

/** 地图页的选中片：现在看的是谁（对象、所在区域与房间）、画布作用域、悬停、右栏停在哪一页、正在定点摆放的对象。
 *  选中不进作品；撤销时由共享外壳恢复到那一笔发生时的选中（`encodeSelection` 是外壳里那一份的写法）。 */

export type MapScope = 'map' | 'zone' | 'room';
const selectionTypes: ReadonlySet<string> = new Set(mapSelectionTypes);

/** 右侧旧 Inspector 的页签词表（W7 之前）：选中对象的设置页，加上「行为」（`when`）与「关联」。 */
const inspectorSettingsPageIds = [
    'settings',
    'basic',
    'lockPuzzle',
    'install',
    'password',
    'commands',
    'logs',
    'shape',
    'waves',
    'contents',
    'appearance',
    'weights',
    'text'
] as const;
export type InspectorSettingsPageId = (typeof inspectorSettingsPageIds)[number];
export type InspectorPageId = InspectorSettingsPageId | 'when' | 'relations';

/** 共享外壳的选中是一串字符串：地图的一个选中写成一个稳定的键，撤销时外壳原样还回来。 */
export function encodeSelection(value: MapSelection): string {
    return JSON.stringify([value.type, value.id, value.roomId ?? null, value.zoneId ?? null]);
}
export function decodeSelection(key: string): MapSelection | null {
    try {
        const row: unknown = JSON.parse(key);
        if (!Array.isArray(row) || row.length !== 4 || typeof row[0] !== 'string' || !selectionTypes.has(row[0]) || typeof row[1] !== 'string') return null;
        return {
            type: row[0] as MapSelectionType,
            id: row[1],
            ...(typeof row[2] === 'string' ? {roomId: row[2]} : {}),
            ...(typeof row[3] === 'string' ? {zoneId: row[3]} : {})
        };
    } catch {
        return null;
    }
}
export function sameSelection(a: MapSelection | null, b: MapSelection | null): boolean {
    return a === b || (!!a && !!b && a.type === b.type && a.id === b.id && a.roomId === b.roomId && a.zoneId === b.zoneId);
}

export class MapSelectionSlice extends MapSlice {
    selection: MapSelection | null = null;
    zoneId: string | null = null;
    roomId: string | null = null;
    /** 正在看的维度在这一关里没有区域（引用原版的维度）时，它的 id；选中任何对象就清掉。 */
    dimensionOnly: string | null = null;
    scope: MapScope = 'map';
    hover: MapHoverTarget | null = null;
    /** 旧 Inspector 当前的页；null 是选中对象的第一页，换了选中就复位。 */
    inspectorTab: InspectorPageId | null = null;
    /** 画布上点中的关系线；换了选中就清掉。 */
    relationKey: string | null = null;
    /** 正在 3D 里定点摆放的对象。 */
    pointPlacement: MapSelection | null = null;

    setHover = (target: MapHoverTarget | null): void => {
        if (sameMapHoverTarget(this.hover, target)) return;
        this.hover = target;
        this.emit();
    };
    /** 打开另一件作品或另一关：选中从头来。 */
    reset(): void {
        this.selection = null;
        this.zoneId = null;
        this.roomId = null;
        this.dimensionOnly = null;
        this.scope = 'map';
        this.hover = null;
        this.inspectorTab = null;
        this.relationKey = null;
        this.pointPlacement = null;
    }
}
