/** 波次「用在哪里」的说法：波次清单、锚点来源与给 AI 读的关卡投影共用（不依赖界面）。 */
import {t} from '../../shared/i18n/i18n.ts';
import {blockFor} from './map-native-lookup.ts';
import {nativeObjects, nativeString} from './map-native-values.ts';
import {zoneTitle} from './map-zone-alias.ts';
import type {MapWaveHost} from './map-wave-data.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {MapProject, NativeBlock} from './map-types.ts';

/** 一处用到这条波次的地方，用玩家认得的说法。扫描从 1 数（数据里从 0 数）。 */
export function waveHostText(host: MapWaveHost): string {
    const label = (key: string, params: Record<string, unknown> = {}) => t('mapWaves.host.' + key, params);
    switch (host.kind) {
        case 'scout':
            return label('scout');
        case 'starting':
            return label('starting');
        case 'objective':
            return label(host.field === 'WavesOnGotoWin' ? 'exit' : 'activate');
        case 'reactor':
            return label('reactor', {round: (host.wave ?? 0) + 1});
        case 'chained-puzzle':
            return label('alarmScan');
        case 'scan':
            return label('scan', {n: (host.scanIndex ?? 0) + 1});
        case 'event':
            return label(host.type === 'WardenObjective' ? 'objectiveEvent' : 'event');
    }
}
/** 「用在哪里」里的一处：终端指令里的效果写出是哪条指令，其余同 `waveHostText`。 */
export function wavePlaceText(project: MapProject, game: NativeEditingDocument, data: NativeGameData, host: MapWaveHost): string {
    const terminal = eventTerminal(game, data, host);
    if (!terminal) return waveHostText(host);
    const zoneId = nativeString(terminal.zone.authorId),
        command = t('mapWaves.host.terminalCommand', {command: terminal.command});
    return zoneId ? t('mapShell.terminal.terminalIn', {zone: zoneTitle(project, zoneId), n: terminal.terminal + 1}) + ' · ' + command : command;
}
/** 关卡事件宿主若在某台终端的某条指令里：那台终端（区域、第几台）和指令名。 */
export function eventTerminal(
    game: NativeEditingDocument,
    data: NativeGameData,
    host: MapWaveHost
): {zone: NativeBlock; terminal: number; command: string} | undefined {
    if (host.kind !== 'event' || host.type !== 'LevelLayout') return undefined;
    const zones = nativeObjects(blockFor(game, data, 'LevelLayout', host.id)?.Zones);
    const found = (zone: NativeBlock | undefined, terminal: number, row: NativeBlock | undefined) => {
        const command = nativeString(row?.Command);
        return zone && command !== undefined ? {zone, terminal, command} : undefined;
    };
    if (!host.effectId) {
        // 原版行按路径找：Zones/<区>/TerminalPlacements/<台>/UniqueCommands/<条>/CommandEvents/…
        const path = host.path ?? [],
            at = path.indexOf('UniqueCommands'),
            zone = path[1],
            terminal = path[at - 1],
            command = path[at + 1];
        if (at < 0 || typeof zone !== 'number' || typeof terminal !== 'number' || typeof command !== 'number') return undefined;
        return found(zones[zone], terminal, nativeObjects(nativeObjects(zones[zone]?.TerminalPlacements)[terminal]?.UniqueCommands)[command]);
    }
    const marker = `"fx/${host.effectId}/`;
    for (const zone of zones)
        for (const [terminal, placement] of nativeObjects(zone.TerminalPlacements).entries())
            for (const row of nativeObjects(placement.UniqueCommands))
                if (JSON.stringify(row.CommandEvents ?? []).includes(marker)) return found(zone, terminal, row);
    return undefined;
}
/** 用到这条波次的地方：开局增援一组有好几行（每只敌人一行），算一处。 */
export function wavePlaces(hosts: readonly MapWaveHost[]): MapWaveHost[] {
    const seen = new Set<string>();
    return hosts.filter(host => {
        const key = host.kind === 'starting' && host.effectId ? `starting:${host.type}:${host.id}:${host.effectId}` : JSON.stringify(host);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}
/** 一条波次用在哪些地方的一行：同一处出现几次写「×N」。 */
export function usageText(hosts: readonly MapWaveHost[]): string {
    const counts = new Map<string, number>();
    for (const host of wavePlaces(hosts)) {
        const text = waveHostText(host);
        counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    return [...counts].map(([text, count]) => (count > 1 ? `${text} ×${count}` : text)).join(' · ');
}
