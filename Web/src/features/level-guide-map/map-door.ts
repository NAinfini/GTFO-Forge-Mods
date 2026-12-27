import type {LayoutZone} from '../../forge/level-guide/guide-layout.ts';
import type {Point, ZoneSide} from './map-types.ts';
import {alarmTag, textWidth} from './map-format.ts';

const DOOR_SIZE = 46;
/** 绘制与绕线使用同一份门体、锁、血门角标和警报牌尺寸。 */
export function doorMarker(door: NonNullable<LayoutZone['door']>, point: Point, side: ZoneSide) {
    const half = DOOR_SIZE / 2,
        horizontal = side === 'top' || side === 'bottom';
    const alarm = door.scan?.alarm ? alarmTag(door.scan.alarmClass) : null;
    const width = alarm === null ? 0 : 28 + (alarm ? textWidth(alarm, 16) + 6 : 0);
    const tag = {x: horizontal ? point.x + half + 5 : point.x - width / 2, y: horizontal ? point.y - 13 : point.y + half + 4, width};
    const keyTag =
        door.lock.kind === 'keycard'
            ? {x: point.x - half - 5, y: point.y + half + 4 + (!horizontal && alarm !== null ? 30 : 0), width: DOOR_SIZE + 10, height: 20}
            : null;
    const locked = door.lock.kind !== 'none';
    const left = Math.min(point.x - half - (door.bloodDoor ? 9 : 0), alarm === null ? Infinity : tag.x, keyTag?.x ?? Infinity);
    const right = Math.max(point.x + half + (locked ? 11 : 0), alarm === null ? -Infinity : tag.x + width, keyTag ? keyTag.x + keyTag.width : -Infinity);
    const top = Math.min(point.y - half - (locked ? 11 : door.bloodDoor ? 9 : 0), alarm === null ? Infinity : tag.y);
    const bottom = Math.max(point.y + half, alarm === null ? -Infinity : tag.y + 26, keyTag ? keyTag.y + keyTag.height : -Infinity);
    return {alarm, tag, keyTag, bounds: {x: left - 4, y: top - 4, width: right - left + 8, height: bottom - top + 8}};
}
