import {t} from '../../../shared/i18n/i18n.ts';
import {layoutReasonKey, type DoorGap, type RoomExitState} from '../../../forge/map/map-room-layout.ts';
import {doorwayUse, type DoorwayMarks} from '../../../forge/room/room-door-match.ts';
import type {RoomLinkChoice} from '../../../forge/map/map-room-links.ts';

const metres = (value: number) => Math.round(Math.abs(value) * 10) / 10;
/** 没对上的差值：东西、南北各差几米，还要转几度。 */
export function doorGapText(gap: DoorGap): string {
    const shift = t('mapShell.layoutReason.gap', {dx: metres(gap.dx), dz: metres(gap.dz)});
    return gap.turn ? shift + ' · ' + t('mapShell.layoutReason.turn', {turn: gap.turn}) : shift;
}
/** 对齐门洞现在的状态：封住（可改成回环），或已和对面房间连成回环（无门 / 弱门）。 */
export function exitLinkText(choice: RoomLinkChoice, room: string): string {
    return t('mapShell.exitLink.' + choice, {room});
}
/** 出口为什么不能再接房间：已接上、外面贴着别的房间，或登记了连接却没对上（有差值就写差值）；给了房间的门洞标记时，
 *  空闲却没标成出口的门洞也说明原因（doorwayUse）。能接时返回 null。 */
export function exitStateText(state: RoomExitState, marks?: DoorwayMarks): string | null {
    if (state.state === 'free') return marks && !doorwayUse(marks, state.exit.doorway.id).leadOn ? t(layoutReasonKey('exit-not-marked')) : null;
    if (state.state === 'linked') return t(layoutReasonKey('exit-linked'));
    if (state.state === 'covered') return t(layoutReasonKey('exit-covered'));
    return state.gap ? t('mapShell.layoutReason.exit-misaligned') + ' ' + doorGapText(state.gap) : t(layoutReasonKey(state.reason ?? 'exit-misaligned'));
}
