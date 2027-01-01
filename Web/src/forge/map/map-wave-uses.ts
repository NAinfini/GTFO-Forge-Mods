/** 从一条波次出发，把它挂到刷怪的地方（开局增援、侦察兵增援、门的警报），以及哪些波次还没有任何地方用到。
 *  写法与各处自己的面板是同一份：开局走 `assignWaves`，侦察兵走 `writeHostWaves`，门走 `assignScanWaves`。 */
import {isRecord} from '../json.ts';
import {sha256Text} from '../lib/hash.ts';
import {applyScanMode, doorEntrance, doorScanMode, editDoorAlarm, setDoorScanSource, type DoorScanMode} from './map-native-door.ts';
import {blockFor} from './map-native-lookup.ts';
import {nativeNumber, nativeObjects} from './map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import {scanForHost, type ScanCoverageHost} from './map-scan-coverage.ts';
import {mainObjective} from './map-starting-waves.ts';
import type {MapProject, MapWave} from './map-types.ts';
import {libraryWaveLocator, parseWaveResourceAddress, type MapWaveHost} from './map-wave-data.ts';
import {assignScanWaves, resolveWavePickerIds, wavePickerRows} from './map-wave-picker.ts';
import {assignWaves, waveCarrierOwners, writeHostWaves} from './map-waves.ts';

export interface WaveDoor {
    zoneId: string;
    name: string;
    mode: DoorScanMode;
    /** 这扇门整套扫描现在刷的波次。 */
    waves: string[];
}
const doorOwner = (game: NativeEditingDocument, zoneId: string): Extract<ScanCoverageHost, {kind: 'door'}> => ({kind: 'door', ...doorEntrance(game, zoneId)});
const wholeScan = (id: number): MapWaveHost => ({kind: 'chained-puzzle', type: 'ChainedPuzzle', id});

/** 能放警报的门，按区域顺序；出生区域没有入口门。 */
export function waveDoors(project: MapProject, game: NativeEditingDocument, data: NativeGameData): WaveDoor[] {
    return project.zones.flatMap(zone => {
        const door = project.doors.find(row => row.id === zone.entryDoorId);
        if (!door) return [];
        const id = scanForHost(game, data, doorOwner(game, zone.id)),
            scan = id ? blockFor(game, data, 'ChainedPuzzle', id) : undefined;
        return [
            {
                zoneId: zone.id,
                name: door.name,
                mode: doorScanMode(scan),
                waves: scan ? wavePickerRows(project, game, data, wholeScan(id!)).map(wave => wave.id) : []
            }
        ];
    });
}

/** 原版门上用得最多的警报扫描；没有扫描的门第一次挂波次时用它。 */
function commonDoorAlarm(data: NativeGameData): number | undefined {
    const counts = new Map<number, number>();
    for (const layout of data.LevelLayout?.Blocks ?? [])
        for (const zone of nativeObjects(layout.Zones)) {
            const id = nativeNumber(zone.ChainedPuzzleToEnter);
            if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
        }
    const alarms = new Set((data.ChainedPuzzle?.Blocks ?? []).filter(scan => doorScanMode(scan) === 'alarm').map(scan => scan.persistentID));
    return [...counts].filter(([id]) => alarms.has(id)).sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** 这扇门的警报再刷一条。已经是警报：排在现有波次后面。没有扫描：先用原版最常见的门警报；普通扫描：改成警报。
 *  后两种只刷这一条，不带原版默认的敌人。 */
export function addDoorAlarmWave(edited: MapProject, draft: NativeEditingDocument, data: NativeGameData, zoneId: string, waveId: string): void {
    const owner = doorOwner(draft, zoneId),
        door = waveDoors(edited, draft, data).find(row => row.zoneId === zoneId)!;
    if (door.mode === 'none') {
        const preset = commonDoorAlarm(data);
        if (preset === undefined) throw Error('No vanilla door alarm in the game data');
        setDoorScanSource(draft, data, owner.layoutId, owner.zoneIndex, edited, {mode: 'vanilla', preset});
    } else if (door.mode === 'scan') editDoorAlarm(draft, data, owner.layoutId, owner.zoneIndex, 'scan', scan => applyScanMode(scan, data, 'alarm'));
    const kept = door.mode === 'alarm' || door.mode === 'error' ? door.waves : [];
    assignScanWaves(edited, draft, data, owner, null, [...kept, waveId]);
}

/** 新加一组开局增援，落地后立刻刷。 */
export function addStartingWave(edited: MapProject, draft: NativeEditingDocument, data: NativeGameData, waveId: string): void {
    const main = mainObjective(draft, data)!,
        effectId = crypto.randomUUID();
    const host: MapWaveHost = {kind: 'starting', type: 'WardenObjective', id: main.objectiveId, effectId, delay: 0, alarm: false};
    edited.waveHosts = assignWaves(edited, draft, data, host, [waveId]).waveHosts;
}

const scoutHost: MapWaveHost = {kind: 'scout', type: 'Rundown', id: 0};
export const scoutWaveIds = (project: MapProject, game: NativeEditingDocument, data: NativeGameData): string[] =>
    wavePickerRows(project, game, data, scoutHost).map(wave => wave.id);
/** 侦察兵叫来的增援再加一条。关卡已经写着的一对收进清单接着刷；还没写时换掉的是原版默认那一波（与增援面板一致）。 */
export function addScoutWave(edited: MapProject, draft: NativeEditingDocument, data: NativeGameData, waveId: string): void {
    const shown = wavePickerRows(edited, draft, data, scoutHost);
    writeHostWaves(edited, draft, data, scoutHost, resolveWavePickerIds(edited, draft, data, shown, [...shown.map(wave => wave.id), waveId]));
}

/** 没有任何地方用到的波次：不在刷怪处的清单里，工程其余部分（事件、机关、行为、侦察兵）也没提到它。只读工程，不需要原生数据。 */
export function unusedWaves(project: MapProject): MapWave[] {
    const listed = new Set((project.waveHosts ?? []).flatMap(row => row.waves)),
        rest = (project.waves ?? []).filter(wave => !listed.has(wave.id));
    if (!rest.length) return [];
    const own = new Set((project.waves ?? []).flatMap(wave => [wave.settings, ...waveCarrierOwners(wave)]));
    const named = new Set<string>();
    const walk = (value: unknown): void => {
        if (typeof value === 'string') named.add(parseWaveResourceAddress(value)?.digest ?? value);
        else if (Array.isArray(value)) value.forEach(walk);
        else if (isRecord(value)) for (const key in value) walk(value[key]);
    };
    // 房间库、每间房的零件清单与零件绑定只有几何和资源，提不到波次；一间大房就有几万行，不走。
    const {waves: _waves, roomLibrary: _library, rooms, native, ...others} = project;
    walk(others);
    for (const {items: _items, bindings: _bindings, ...room} of rooms) walk(room);
    if (native) walk({...native, blocks: native.blocks.filter(block => !own.has(block.id))});
    // 行为里的波次写成资源地址，地址里是波次定位的摘要。
    return rest.filter(
        wave => !named.has(wave.id) && !named.has(sha256Text(libraryWaveLocator(wave.id))) && !waveCarrierOwners(wave).some(owner => named.has(owner))
    );
}
