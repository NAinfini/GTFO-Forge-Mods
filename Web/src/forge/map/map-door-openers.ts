import {collectNativeEvents} from './map-native-event-index.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from './map-native-types.ts';
import {passwordParts, terminalPasswordMode, type TerminalAddress} from './map-terminal-password.ts';
import type {MapProject, NativeBlock} from './map-types.ts';

/** eWardenObjectiveEventType：1 打开安全门、2 解锁安全门。 */
const OPENING_TYPES = new Set([1, 2]);
/** eProgressionPuzzleType：3 锁死，只能由事件打开。 */
const SEALED_PUZZLE = 3;

/** 一处会打开这扇门的原版事件：它挂在谁身上（终端指令、目标阶段、区域或扫描时机、维度）。 */
export interface DoorOpener {
    source: 'terminal' | 'objective' | 'zone' | 'scan' | 'dimension';
    ownerType: string;
    ownerId: number;
    path: (string | number)[];
    /** 事件所在的区域（区域、终端与扫描时机才有）。 */
    zoneId?: string;
    /** 终端指令：指令名、它所在终端的区域序号与在区域里的编号（只有布局里摆放的终端才有编号）。 */
    command?: string;
    terminalZoneIndex?: number;
    terminalIndex?: number;
    /** 1 打开、2 解锁。 */
    type: number;
    /** 事件指向的层与维度（0 是现实世界）。 */
    layer: number;
    dimension: number;
}

/** 一批块里所有会打开或解锁安全门的原版事件，按目标门（`层:维度:门后区域序号`）分好。 */
export function openersByDoor(blocks: Iterable<{type: string; block: NativeDataBlock}>): Map<string, DoorOpener[]> {
    const doors = new Map<string, DoorOpener[]>();
    for (const {type: ownerType, block} of blocks)
        for (const entry of collectNativeEvents(ownerType, block.persistentID, block)) {
            const type = nativeNumber(entry.event.Type) ?? -1,
                zoneIndex = nativeNumber(entry.event.LocalIndex);
            if (!OPENING_TYPES.has(type) || zoneIndex === undefined) continue;
            const layer = nativeNumber(entry.event.Layer) ?? 0,
                dimension = nativeNumber(entry.event.DimensionIndex) ?? 0;
            const row: DoorOpener = {
                source: entry.source as DoorOpener['source'],
                ownerType,
                ownerId: block.persistentID,
                path: entry.path,
                zoneId: entry.zoneId,
                type,
                layer,
                dimension
            };
            if (entry.source === 'terminal' && ownerType === 'LevelLayout') {
                const [, zoneRow, list, terminalIndex, , commandIndex] = entry.path;
                const zone = nativeObjects(block.Zones)[Number(zoneRow)],
                    terminal = nativeObjects(zone?.[String(list)])[Number(terminalIndex)];
                row.command = nativeString(nativeObjects(terminal?.UniqueCommands)[Number(commandIndex)]?.Command);
                if (list === 'TerminalPlacements') {
                    row.terminalZoneIndex = nativeNumber(zone?.LocalIndex);
                    row.terminalIndex = Number(terminalIndex);
                }
            }
            const key = doorKey(layer, dimension, zoneIndex),
                rows = doors.get(key) ?? [];
            rows.push(row);
            doors.set(key, rows);
        }
    return doors;
}
export const doorKey = (layer: number, dimension: number, zoneIndex: number) => layer + ':' + dimension + ':' + zoneIndex;

/** 会打开或解锁这扇门（某层某维度里门后区域的序号 `zoneIndex`）的原版事件。 */
export function doorOpeners(view: NativeEditingDocument, zoneIndex: number, layer: number, dimension: number): DoorOpener[] {
    const blocks = Object.entries(view.blocks).flatMap(([type, rows]) => rows.map(block => ({type, block})));
    return openersByDoor(blocks).get(doorKey(layer, dimension, zoneIndex)) ?? [];
}

/** 这扇门后面的区域（门后区域本身与它的全部子区域）：开门的终端不能放在里面，否则玩家到不了它。 */
export function zonesBehindDoor(project: Pick<MapProject, 'zones'>, zoneId: string): Set<string> {
    const behind = new Set([zoneId]);
    for (let grew = true; grew; ) {
        grew = false;
        for (const zone of project.zones)
            if (zone.parentZoneId && behind.has(zone.parentZoneId) && !behind.has(zone.id)) {
                behind.add(zone.id);
                grew = true;
            }
    }
    return behind;
}
/** 新指令名：大写英文，同一区域的终端里不能重名。 */
export function freeCommandName(existing: ReadonlySet<string>, base = 'UNLOCK_DOOR'): string {
    if (!existing.has(base)) return base;
    for (let n = 2; ; n++) if (!existing.has(base + '_' + n)) return base + '_' + n;
}
/** 同一件事在原版布局上：门后区域与经 `BuildFromLocalIndex` 从它长出去的全部区域。 */
function nativeZonesBehind(zones: readonly NativeBlock[], zoneIndex: number): Set<number> {
    const behind = new Set([zoneIndex]);
    for (let grew = true; grew; ) {
        grew = false;
        for (const zone of zones) {
            const index = nativeNumber(zone.LocalIndex),
                parent = nativeNumber(zone.BuildFromLocalIndex);
            if (index !== undefined && index !== 0 && parent !== undefined && behind.has(parent) && !behind.has(index)) {
                behind.add(index);
                grew = true;
            }
        }
    }
    return behind;
}

/** 锁死门上原版用得最多的提示（`ProgressionPuzzleToEnter.CustomText` 里的文本编号，原版是 972
 *  “门处于紧急封锁状态，无法操作”）：从原版布局里数出来，数据里没有锁死门就是 0（游戏自己的空提示）。 */
export function defaultLockTextId(data: NativeGameData): number {
    const counts = new Map<number, number>();
    for (const layout of data.LevelLayout?.Blocks ?? [])
        for (const zone of nativeObjects(layout.Zones)) {
            const puzzle = nativeObject(zone.ProgressionPuzzleToEnter),
                id = nativeNumber(puzzle?.CustomText);
            if (nativeNumber(puzzle?.PuzzleType) === SEALED_PUZZLE && id) counts.set(id, (counts.get(id) ?? 0) + 1);
        }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}
/** 写明在哪解锁的提示，句式照原版文本 1371（“Door can be unlocked from ZONE 147”）。 */
export function unlockZoneLockText(zones: readonly string[]): string {
    return `<color=red>://ERROR: Door in emergency lockdown. Door can be unlocked from <color=orange>${zones.join(', ')}</color>.</color>`;
}
/** 能解锁这扇门的终端所在的区域序号（去重、按序号排）。 */
export function unlockTerminalZones(openers: readonly DoorOpener[]): number[] {
    return [...new Set(openers.flatMap(row => (row.terminalZoneIndex === undefined ? [] : [row.terminalZoneIndex])))].sort((a, b) => a - b);
}

type DoorSoftlockIssue =
    | {code: 'door-sealed-no-opener'; zoneIndex: number}
    | {code: 'door-opener-behind'; zoneIndex: number; terminal: TerminalAddress}
    | {code: 'door-password-behind'; zoneIndex: number; owner: TerminalAddress; part: number; every: boolean};
/** 一层现实世界里锁死的门会不会把玩家卡住：
 *  没有任何事件打开它（原版也有故意封着的死路，所以只是提醒）；
 *  能打开它的只有门后的终端；
 *  能打开它的只有一台上了密码的终端，而那台终端的某段密码写在这扇门后面。 */
export function doorSoftlockIssues(
    zones: readonly NativeBlock[],
    layer: number,
    openers: ReadonlyMap<string, DoorOpener[]>,
    behaviorDoors: ReadonlySet<string> = new Set()
): DoorSoftlockIssue[] {
    const issues: DoorSoftlockIssue[] = [];
    for (const zone of zones) {
        const zoneIndex = nativeNumber(zone.LocalIndex);
        const puzzle = zone.ProgressionPuzzleToEnter;
        if (
            zoneIndex === undefined ||
            zoneIndex === 0 ||
            !puzzle ||
            typeof puzzle !== 'object' ||
            Array.isArray(puzzle) ||
            nativeNumber(puzzle.PuzzleType) !== SEALED_PUZZLE
        )
            continue;
        // A behavior is another opener; native terminals are no longer the only possible path.
        if (behaviorDoors.has(`door/0/${layer}/${zoneIndex}/security`)) continue;
        const rows = openers.get(doorKey(layer, 0, zoneIndex)) ?? [];
        if (!rows.length) {
            issues.push({code: 'door-sealed-no-opener', zoneIndex});
            continue;
        }
        // 只看摆在这份布局里的终端：其它来源（目标阶段、区域时机、维度）没有“在门哪一侧”的判断。
        const terminals = rows.every(row => row.terminalZoneIndex !== undefined && row.terminalIndex !== undefined)
            ? rows.map(row => ({zoneIndex: row.terminalZoneIndex!, terminalIndex: row.terminalIndex!}))
            : null;
        if (!terminals) continue;
        const behind = nativeZonesBehind(zones, zoneIndex);
        if (terminals.every(row => behind.has(row.zoneIndex))) {
            issues.push({code: 'door-opener-behind', zoneIndex, terminal: terminals[0]});
            continue;
        }
        const only = terminals[0];
        if (terminals.some(row => row.zoneIndex !== only.zoneIndex || row.terminalIndex !== only.terminalIndex)) continue;
        const terminal = nativeObjects(zones.find(row => nativeNumber(row.LocalIndex) === only.zoneIndex)?.TerminalPlacements)[only.terminalIndex];
        if (!terminal || terminalPasswordMode(terminal) !== 'generated') continue;
        passwordParts(terminal).forEach((candidates, part) => {
            const hidden = candidates.filter(candidate => behind.has(candidate.zoneIndex)).length;
            if (hidden) issues.push({code: 'door-password-behind', zoneIndex, owner: only, part, every: hidden === candidates.length});
        });
    }
    return issues;
}
