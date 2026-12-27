/** 终端摆放行搬到另一个区域：一台终端的命令、日志和事件都写在所属区域 `nativeFields.TerminalPlacements` 的那一行里，
 *  所以终端换区就是这一行换区，行的身份（`authorId`）和里面的命令原样保留。
 *
 *  用「先规划、再应用」两步，让调用方能在改动之前核对结果：规划只读，遇到冲突直接抛诊断码（不静默覆盖、不改指别处）；
 *  应用不再抛错。凡是按「区域 + 序号」或「区域引用」指着这些行的记录一起改：定点终端的角色、按终端选择的原生字段、
 *  门锁里的终端条件（序号随源区域少了几行而前移）。按摆放身份认终端的记录（具名对象、行为挂载）不用动。 */
import type {FixedItemProject} from './map-fixed-placement.ts';
import type {MapProject, MapZone, NativeBlock} from './map-types.ts';
import {nativeObjects} from './map-native-values.ts';
import {isRecord} from '../json.ts';

interface TerminalTransfer {
    from: MapZone;
    to: MapZone;
    ids: ReadonlySet<string>;
}

const rowsOf = (zone: MapZone): NativeBlock[] => nativeObjects(zone.nativeFields.TerminalPlacements);
/** 按终端选择的原生字段：`TerminalIndex` 是终端引用，兄弟字段 `LocalIndex` 是它所在的区域。 */
const terminalSelection = (value: unknown, ids: ReadonlySet<string>): value is Record<string, unknown> => {
    if (!isRecord(value)) return false;
    const ref = value.TerminalIndex;
    return isRecord(ref) && (ref.$ref === 'terminal' || ref.$ref === 'only-terminal') && typeof ref.id === 'string' && ids.has(ref.id);
};
function eachSelection(project: MapProject, ids: ReadonlySet<string>, visit: (selection: Record<string, unknown>) => void): void {
    const walk = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (const child of value) walk(child);
            return;
        }
        if (!isRecord(value)) return;
        if (terminalSelection(value, ids)) visit(value);
        for (const child of Object.values(value)) walk(child);
    };
    walk(project.native);
    for (const zone of project.zones) walk(zone.nativeFields);
}

/** 规划把 `ids` 这些摆放行从 `fromId` 区域搬到 `toId` 区域。源区域里每个身份必须恰好有一行；目标区域已有同身份的行、
 *  或「只有一台终端」的引用会因目标区域已有别的终端而不再成立时，都拒绝。不改工程。 */
export function planTerminalTransfer(project: MapProject, fromId: string, toId: string, ids: ReadonlySet<string>): TerminalTransfer {
    const from = project.zones.find(zone => zone.id === fromId),
        to = project.zones.find(zone => zone.id === toId);
    if (!from || !to || from === to || !ids.size) throw Error('fixed_object_role_missing');
    const rows = rowsOf(from);
    for (const id of ids) {
        const count = rows.filter(row => row.authorId === id).length;
        if (count === 0) throw Error('fixed_object_role_missing');
        if (count > 1) throw Error('fixed_object_terminal_ambiguous');
    }
    const target = rowsOf(to);
    if (target.some(row => typeof row.authorId === 'string' && ids.has(row.authorId))) throw Error('fixed_object_role_duplicate');
    if (target.length) {
        let only = false;
        eachSelection(project, ids, selection => {
            only ||= isRecord(selection.TerminalIndex) && selection.TerminalIndex.$ref === 'only-terminal';
        });
        if (only) throw Error('fixed_object_terminal_ambiguous');
    }
    return {from, to, ids};
}

/** 规划完成后两个区域各自的摆放行，不改工程；移动校验用它在改动之前按真实规则核对目标位置。 */
export function projectTerminalTransfer<P extends FixedItemProject>(project: P, {from, to, ids}: TerminalTransfer): P {
    const moved = rowsOf(from).filter(row => typeof row.authorId === 'string' && ids.has(row.authorId));
    const withRows = (zone: MapZone, rows: NativeBlock[]) => ({...zone, nativeFields: {...zone.nativeFields, TerminalPlacements: rows}});
    return {
        ...project,
        zones: project.zones.map(zone =>
            zone === from
                ? withRows(
                      zone,
                      rowsOf(zone).filter(row => !moved.includes(row))
                  )
                : zone === to
                  ? withRows(zone, [...rowsOf(zone), ...moved])
                  : zone
        )
    };
}

/** 应用一份规划：行换区（目标区域的行接在后面），定点终端的角色改指目标区域，选择它们的原生字段改指目标区域，
 *  门锁里的终端条件跟着行走，并按源区域剩下的行重排序号。条件指向不存在的序号时保持原样，留给门锁校验点名。 */
export function applyTerminalTransfer(project: MapProject, {from, to, ids}: TerminalTransfer): void {
    const before = rowsOf(from),
        moved = before.filter(row => typeof row.authorId === 'string' && ids.has(row.authorId));
    const kept = before.filter(row => !moved.includes(row)),
        base = rowsOf(to);
    const destination = new Map<NativeBlock, {zoneId: string; index: number}>([
        ...kept.map((row, index) => [row, {zoneId: from.id, index}] as const),
        ...moved.map((row, index) => [row, {zoneId: to.id, index: base.length + index}] as const)
    ]);
    from.nativeFields.TerminalPlacements = kept;
    to.nativeFields.TerminalPlacements = [...base, ...moved];
    for (const room of project.rooms)
        for (const item of room.fixedItems ?? [])
            if (item.kind === 'terminal' && item.role.zoneId === from.id && ids.has(item.role.placementId)) item.role = {...item.role, zoneId: to.id};
    eachSelection(project, ids, selection => {
        selection.LocalIndex = {$ref: 'zone', id: to.id};
    });
    for (const door of project.doors)
        for (const condition of door.locks?.conditions ?? []) {
            if (condition.kind !== 'terminal' || condition.zoneId !== from.id) continue;
            const next = destination.get(before[condition.terminalIndex]!);
            if (next) {
                condition.zoneId = next.zoneId;
                condition.terminalIndex = next.index;
            }
        }
}
