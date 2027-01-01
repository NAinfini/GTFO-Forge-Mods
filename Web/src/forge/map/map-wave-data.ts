/** Pure wave data boundaries; reading an exported document does not load an editor transaction. */
import type {MapProject, MapWave, MapWaveRosterRow, MapWaveStart, NativeBlock} from './map-types.ts';
import type {NativeGameDocument} from './map-native-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {deepCopyForgeJson, isRecord, isFiniteNumber, jsonEqual} from '../json.ts';
import {sha256Text} from '../lib/hash.ts';

export type MapWaveHostKind = 'chained-puzzle' | 'scan' | 'event' | 'reactor' | 'scout' | 'starting' | 'objective';
export interface MapWaveHost {
    kind: MapWaveHostKind;
    type: string;
    id: number;
    /** Stable owner retained only for an unresolved reference in the repair UI. */
    owner?: string;
    /** Event group or stable source-row identity for an objective/reactor list. */
    effectId?: string;
    path?: (string | number)[];
    wave?: number;
    enemy?: number;
    index?: number;
    /** ChainedPuzzle component/core index, zero based; never an activation counter. */
    scanIndex?: number;
    alarm?: boolean;
    delay?: number;
    field?: 'WavesOnActivate' | 'WavesOnGotoWin';
}
export interface MapWaveAssignment {
    host: Omit<MapWaveHost, 'id'> & {owner: string};
    waves: string[];
}

/** Summaries read authored compositions, never their native carrier rows. An exact roster is
 * its own count; a random wave's count is only a native estimate. */
export function waveCompositionSummary(wave: MapWave, enemyName: (id: number) => string, randomSummary: () => string): string {
    if (wave.mode === 'exact')
        return (wave.roster ?? []).map(row => t('mapWaves.list.rosterValue', {count: row.count, enemy: enemyName(row.enemy)})).join(' · ');
    return randomSummary();
}
/** The saved start of every list entry; entry 0 always starts with its host. */
export function normalizedWaveStarts(starts: readonly MapWaveStart[] | undefined, length: number): MapWaveStart[] {
    return Array.from({length}, (_, index) => (index === 0 ? {kind: 'together'} : deepCopyForgeJson(starts?.[index] ?? {kind: 'together'})));
}
export const waveStartValid = (start: unknown): start is MapWaveStart =>
    isRecord(start) &&
    (start.kind === 'together' || start.kind === 'after-exhausted' || start.kind === 'after-cleared'
        ? Object.keys(start).length === 1
        : start.kind === 'after-start' && Object.keys(start).length === 2 && isFiniteNumber(start.seconds) && start.seconds >= 0);
/** What starts list entry `ordinal`: the host's own trigger, or a fact of an earlier entry.
 *  Only the leading run of 「同时」 entries starts with the host; an entry after a chained one starts with that one. */
export interface MapWaveAnchor {
    ordinal: number;
    when: 'started' | 'exhausted' | 'cleared';
    seconds: number;
}
export function waveStepAnchors(starts: readonly MapWaveStart[] | undefined, length: number): (MapWaveAnchor | undefined)[] {
    let chained = false;
    return normalizedWaveStarts(starts, length).map((start, index) => {
        if (index === 0 || (start.kind === 'together' && !chained)) return undefined;
        chained = true;
        return {
            ordinal: index - 1,
            when: start.kind === 'after-exhausted' ? 'exhausted' : start.kind === 'after-cleared' ? 'cleared' : 'started',
            seconds: start.kind === 'after-start' ? start.seconds : 0
        };
    });
}
/** One host's saved starts, keyed like its assignment; a host with only 「同时」 stores nothing. */
export function storedWaveStarts(project: MapProject, host: MapWaveAssignment['host'], length: number): MapWaveStart[] {
    const key = waveHostKey(host);
    return normalizedWaveStarts(project.waveStarts?.find(row => waveHostKey(row.host) === key)?.starts, length);
}
export function setWaveStarts(project: MapProject, host: MapWaveAssignment['host'], starts: readonly MapWaveStart[]): void {
    for (const start of starts) if (!waveStartValid(start)) throw Error(t('mapProject.wave_start'));
    const key = waveHostKey(host),
        rest = (project.waveStarts ?? []).filter(row => waveHostKey(row.host) !== key);
    const kept = starts.some((start, index) => index > 0 && start.kind !== 'together')
        ? [{host: deepCopyForgeJson(host), starts: normalizedWaveStarts(starts, starts.length)}]
        : [];
    project.waveStarts = [...rest, ...kept];
    if (!project.waveStarts.length) delete project.waveStarts;
}

/** A native occurrence is addressed by its existing author identity. Untouched imported
 * rows have only a positional path until their first explicit write allocates an authorId. */
export function nativeWaveListHost(host: MapWaveHost, row: NativeBlock, index: number): MapWaveHost {
    const target = {...host, ...(host.kind === 'reactor' ? {enemy: index} : {index})};
    delete target.effectId;
    delete target.path;
    if (typeof row.authorId === 'string') target.effectId = row.authorId;
    else target.path = host.kind === 'reactor' ? ['ReactorWaves', host.wave!, 'EnemyWaves', index] : [host.field ?? 'WavesOnActivate', index];
    return target;
}

/** Prefixes name authored lists; an exact authorId names a native row. A stable identity
 * that disappeared is missing, even if another row now occupies its former array index. */
export function waveListNativeRows(
    host: MapWaveAssignment['host'],
    rows: readonly NativeBlock[],
    allowUnassignedIndex = false,
    requireOwned = false
): NativeBlock[] {
    const prefix = `wave-host/${waveHostKey(host)}/`,
        owned = rows.filter(row => typeof row.authorId === 'string' && row.authorId.startsWith(prefix));
    if (owned.length) return owned;
    if (requireOwned) return [];
    if (host.effectId) return rows.filter(row => row.authorId === host.effectId);
    const index = host.kind === 'reactor' ? host.enemy : host.index,
        row = rows[index ?? -1];
    if (host.path) {
        const path = host.kind === 'reactor' ? ['ReactorWaves', host.wave, 'EnemyWaves', index] : [host.field ?? 'WavesOnActivate', index];
        return jsonEqual(host.path, path) && row && !(typeof row.authorId === 'string' && row.authorId.startsWith('wave-host/')) ? [row] : [];
    }
    return allowUnassignedIndex && row && !(typeof row.authorId === 'string' && row.authorId.startsWith('wave-host/')) ? [row] : [];
}

export interface WaveListHost {
    host: MapWaveHost;
    row: NativeBlock;
    index: number;
    authored: boolean;
}
/** Native carrier positions never replace the saved identity of an authored list. */
export function waveListHosts(project: MapProject, game: NativeGameDocument, target: MapWaveHost, rows: readonly NativeBlock[]): WaveListHost[] {
    const hosts = storedWaveAssignments(project).flatMap(assignment => {
        if (
            assignment.host.kind !== target.kind ||
            assignment.host.type !== target.type ||
            assignment.host.wave !== target.wave ||
            (target.kind === 'objective' && (assignment.host.field ?? 'WavesOnActivate') !== (target.field ?? 'WavesOnActivate'))
        )
            return [];
        try {
            const host = restoreWaveHost(game, assignment.host);
            return host.id === target.id ? [{host, prefix: `wave-host/${waveHostKey(assignment.host)}/`}] : [];
        } catch {
            return [];
        } // 已存的宿主在当前原版文档里还原不了：该宿主不认领行，行回到下面的原版位置归属，不凭空造出归属。
    });
    const seen = new Set<string>();
    return rows.flatMap((row, index) => {
        const saved = hosts.find(({prefix}) => typeof row.authorId === 'string' && row.authorId.startsWith(prefix));
        if (saved) {
            if (seen.has(saved.prefix)) return [];
            seen.add(saved.prefix);
        }
        return [{host: saved?.host ?? nativeWaveListHost(target, row, index), row, index, authored: !!saved}];
    });
}
function reactorWaveListHosts(project: MapProject, game: NativeGameDocument, objectiveId: number, round: number, rows: readonly NativeBlock[]): WaveListHost[] {
    return waveListHosts(project, game, {kind: 'reactor', type: 'WardenObjective', id: objectiveId, wave: round}, rows);
}

/** How many native sub-waves one library wave compiles to. */
export const waveMemberCount = (wave: MapWave): number => (wave.mode === 'exact' ? (wave.roster?.length ?? 0) : 1);
/** Native projection support, shared by authoring and the export checklist. */
export function hostWavesNative(host: MapWaveHost, waves: readonly MapWave[]): boolean {
    if (host.kind === 'scan') return false;
    if (host.kind === 'chained-puzzle' || host.kind === 'scout') return waves.reduce((rows, wave) => rows + waveMemberCount(wave), 0) <= 1;
    return true;
}

interface WaveHostBindingIndex {
    layouts: ReadonlyMap<number, string>;
    blocks: ReadonlyMap<string, ReadonlyMap<number, string>>;
}
/** A single read owns this snapshot. Mutable authoring/export writes must build a new one
 * on their next read, never cache it by game or bindings identity. First Object.entries
 * match wins, including numeric owner-key ordering and duplicate native addresses. */
export function createWaveHostBindingIndex(game: NativeGameDocument): WaveHostBindingIndex {
    const layouts = new Map<number, string>(),
        blocks = new Map<string, Map<number, string>>();
    for (const [owner, row] of Object.entries(game.bindings?.layouts ?? {})) if (!Number.isNaN(row.id) && !layouts.has(row.id)) layouts.set(row.id, owner);
    for (const [owner, row] of Object.entries(game.bindings?.blocks ?? {})) {
        if (Number.isNaN(row.id)) continue; // Strict equality in the live lookup never matches NaN.
        let byId = blocks.get(row.type);
        if (!byId) {
            byId = new Map();
            blocks.set(row.type, byId);
        }
        if (!byId.has(row.id)) byId.set(row.id, owner);
    }
    return {layouts, blocks};
}

export function storedWaveHost(game: NativeGameDocument, host: MapWaveHost, bindings?: WaveHostBindingIndex): MapWaveAssignment['host'] {
    const {id, owner: unresolvedOwner, ...rest} = host;
    const owner =
        unresolvedOwner ??
        (host.type === 'Rundown'
            ? 'level'
            : host.type === 'LevelLayout'
              ? bindings
                  ? bindings.layouts.get(id)
                  : Object.entries(game.bindings?.layouts ?? {}).find(([, row]) => row.id === id)?.[0]
              : bindings
                ? bindings.blocks.get(host.type)?.get(id)
                : Object.entries(game.bindings?.blocks ?? {}).find(([, row]) => row.type === host.type && row.id === id)?.[0]);
    // A scheduled group has a stable identity; its first array index can change on a wave list edit.
    if (rest.kind === 'starting' && rest.effectId) delete rest.index;
    if (rest.kind === 'event' && rest.effectId) delete rest.path;
    if ((rest.kind === 'reactor' || rest.kind === 'objective') && rest.effectId) {
        delete rest.enemy;
        delete rest.index;
        delete rest.path;
    }
    return {...rest, owner: owner ?? `native:${host.type}:${id}`};
}
export function waveHostKey(host: MapWaveAssignment['host']): string {
    return JSON.stringify([
        host.kind,
        host.type,
        host.owner,
        host.effectId ?? null,
        host.path ?? null,
        host.wave ?? null,
        host.enemy ?? null,
        host.index ?? null,
        host.field ?? null,
        host.scanIndex ?? null
    ]);
}
/** The locator a wave resource address hashes: a library wave, a host's composition list, or a native origin's host path. */
export const libraryWaveLocator = (waveId: string): string => 'library/' + waveId;
export const compositionWaveLocator = (hostKey: string): string => 'composition/' + hostKey;
/** A wave resource address: the level, a digest of the locator (nested hosts can exceed Runtime's 256-character text limit) and the ordinal. */
export const waveResourceAddress = (levelId: string, locator: string, ordinal: number): string =>
    formatWaveResourceAddress({levelId, digest: sha256Text(locator), ordinal});
export const formatWaveResourceAddress = (address: {levelId: string; digest: string; ordinal: number}): string =>
    `forge.wave/${address.levelId}/${address.digest}/${address.ordinal}`;
export function parseWaveResourceAddress(text: string): {levelId: string; digest: string; ordinal: number} | null {
    const match = /^forge\.wave\/([^/]+)\/([0-9a-f]{64})\/(0|[1-9]\d*)$/.exec(text);
    return match ? {levelId: match[1]!, digest: match[2]!, ordinal: Number(match[3])} : null;
}
export function restoreWaveHost(game: NativeGameDocument, stored: MapWaveAssignment['host']): MapWaveHost {
    const {owner, ...host} = stored;
    const binding = game.bindings?.blocks[owner];
    const id =
        host.type === 'Rundown' && owner === 'level'
            ? 0
            : host.type === 'LevelLayout'
              ? game.bindings?.layouts[owner]?.id
              : binding?.type === host.type
                ? binding.id
                : undefined;
    const native = owner.match(/^native:([^:]+):(\d+)$/);
    const resolved = id ?? (native?.[1] === host.type ? Number(native[2]) : undefined);
    if (resolved === undefined) throw Error(t('mapProject.wave_host_missing'));
    return {...host, id: resolved};
}
export function waveAssignment(project: MapProject, game: NativeGameDocument, host: MapWaveHost): MapWaveAssignment | undefined {
    if (host.kind === 'event') return undefined;
    const key = waveHostKey(storedWaveHost(game, host));
    return project.waveHosts?.find(row => waveHostKey(row.host) === key);
}

/** Event references live in the effect rows. Obsolete event copies are never read or migrated. */
export function storedWaveAssignments(project: MapProject): MapWaveAssignment[] {
    return (project.waveHosts ?? []).filter(row => row.host.kind !== 'event');
}

/** A block left the level: the wave lists it held go with it, with their saved starts and the zone effects that started one of them. */
export function dropWaveHostsOf(project: MapProject, owner: string): void {
    const keys = new Set((project.waveHosts ?? []).filter(row => row.host.owner === owner).map(row => waveHostKey(row.host))),
        startsDropped = (host: string | undefined) => host !== undefined && (keys.has(host) || host.startsWith(owner + '/'));
    if (project.waveHosts) project.waveHosts = project.waveHosts.filter(row => row.host.owner !== owner);
    if (project.waveStarts) project.waveStarts = project.waveStarts.filter(row => row.host.owner !== owner);
    if (project.zoneEvents?.some(row => row.effects.some(effect => startsDropped(effect.waveResource?.host))))
        project.zoneEvents = project.zoneEvents
            .map(row => ({...row, effects: row.effects.filter(effect => !startsDropped(effect.waveResource?.host))}))
            .filter(row => row.effects.length);
    if (!project.waveHosts?.length) delete project.waveHosts;
    if (!project.waveStarts?.length) delete project.waveStarts;
}

/** Inferred list origins stay on export resources. Saving their transient locator beside
 * newly assigned row identities would duplicate one native start on the next compilation. */
export function exportWaveAssignments(project: MapProject, inferred: readonly MapWaveAssignment[]): MapWaveAssignment[] {
    const explicit = new Set(storedWaveAssignments(project).map(row => waveHostKey(row.host)));
    return inferred.filter(row => !['objective', 'reactor'].includes(row.host.kind) || explicit.has(waveHostKey(row.host)));
}

/** Each native event reference keeps all its expanded rows; missing library entries remain visible to repair callers. */
export function eventWaveGroups(events: readonly NativeBlock[]): NativeBlock[][] {
    const groups = new Map<string, {ordinal: number; rows: NativeBlock[]}>();
    events.forEach((event, index) => {
        const match = typeof event.authorId === 'string' ? event.authorId.match(/^fx\/([^/]+)\/reinforcements\/(\d+)\/\d+$/) : null;
        const key = match ? `${match[1]}/${match[2]}` : `imported:${index}`,
            ordinal = match ? Number(match[2]) : index;
        const group = groups.get(key) ?? {ordinal, rows: []};
        group.rows.push(event);
        groups.set(key, group);
    });
    return [...groups.values()].sort((a, b) => a.ordinal - b.ordinal).map(group => group.rows);
}

/** One library reference per authored ordinal, including repetitions and runtime-only carrier rows. */
export function eventWaveIds(events: readonly NativeBlock[], resolve: (settings: NativeBlock[string] | undefined) => string | undefined): string[] {
    return eventWaveGroups(events).flatMap(rows => {
        const row = rows[0];
        if (typeof row.authorId !== 'string' || !/^fx\/[^/]+\/reinforcements\/\d+\/\d+$/.test(row.authorId)) return [];
        const node = row.EnemyWaveData,
            wave = resolve(isRecord(node) ? node.WaveSettings : undefined);
        return wave ? [wave] : [];
    });
}

/** 精确名单每行只数的上界：原版点数是 Single，整数到 2^24 才能精确表示，再大总点数会被舍入，不是人为限制。 */
export const waveRosterCountMax = 2 ** 24;
export const waveRosterCountValid = (count: unknown): count is number =>
    typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= waveRosterCountMax;
/** 精确名单：至少一行，每行一种敌人、只数为正整数，同一种敌人只占一行。 */
export function checkedWaveRoster(roster: readonly MapWaveRosterRow[] | undefined): MapWaveRosterRow[] {
    if (!Array.isArray(roster) || !roster.length) throw Error(t('mapProject.wave_roster'));
    if (
        roster.some(
            row =>
                !isRecord(row) ||
                Object.keys(row).some(key => !['enemy', 'count', 'endless', 'settings'].includes(key)) ||
                !Number.isSafeInteger(row.enemy) ||
                (row.enemy as number) < 1 ||
                (row.enemy as number) > 0xffffffff ||
                !waveRosterCountValid(row.count) ||
                (row.endless !== undefined && row.endless !== true) ||
                (row.settings !== undefined && !waveRowSettingsValid(row.settings))
        )
    )
        throw Error(t('mapProject.wave_roster_row'));
    if (new Set(roster.map(row => row.enemy)).size !== roster.length) throw Error(t('mapProject.wave_roster_duplicate'));
    return roster.map(row => ({
        enemy: row.enemy,
        count: row.count,
        ...(row.endless ? {endless: true as const} : {}),
        ...(row.settings && Object.keys(row.settings).length ? {settings: {...row.settings}} : {})
    }));
}
/** 精确名单每行可单独覆盖的原版节奏字段（其余字段由编译器按只数固定）：数字或开关。 */
export const waveRowSettingKeys = [
    'm_pauseBeforeStart',
    'm_wavePauseMin',
    'm_wavePauseMax',
    'm_wavePauseMin_atCost',
    'm_wavePauseMax_atCost',
    'm_populationPointsPerGroupStart',
    'm_populationPointsMinPerGroup',
    'm_chanceToRandomizeSpawnDirectionPerWave',
    'm_chanceToRandomizeSpawnDirectionPerGroup',
    'm_overrideWaveSpawnType',
    'm_survivalWaveSpawnType'
] as const;
/** 一行覆盖是否合法：只含可覆盖字段，值是有限数字或开关。 */
export const waveRowSettingsValid = (settings: unknown): boolean =>
    isRecord(settings) &&
    Object.entries(settings).every(
        ([key, value]) => (waveRowSettingKeys as readonly string[]).includes(key) && (typeof value === 'boolean' || isFiniteNumber(value))
    );
/** A structural problem in the saved host lists; `code` is a `mapProject.*` issue code. */
type WaveAssignmentIssueCode = 'wave_host_list' | 'wave_host_invalid' | 'wave_host_duplicate' | 'wave_missing';
/** Structural/read boundary only. Native existence and scan indices are checked with the game data. */
export function waveAssignmentIssues(project: MapProject): {path: string; code: WaveAssignmentIssueCode}[] {
    if (project.waveHosts === undefined) return [];
    if (!Array.isArray(project.waveHosts)) return [{path: 'waveHosts', code: 'wave_host_list'}];
    const ids = new Set((project.waves ?? []).map(wave => wave.id)),
        seen = new Set<string>();
    const issues: {path: string; code: WaveAssignmentIssueCode}[] = [];
    for (const [index, row] of project.waveHosts.entries()) {
        const path = `waveHosts[${index}]`;
        if (row?.host?.kind === 'event') continue;
        if (!row || Object.keys(row).some(key => !['host', 'waves'].includes(key)) || !row.host || typeof row.host !== 'object' || Array.isArray(row.host)) {
            issues.push({path, code: 'wave_host_invalid'});
            continue;
        }
        const host = row.host;
        if (
            Object.keys(host).some(
                key => !['kind', 'type', 'owner', 'effectId', 'path', 'wave', 'enemy', 'index', 'scanIndex', 'field', 'alarm', 'delay'].includes(key)
            ) ||
            !['chained-puzzle', 'scan', 'event', 'reactor', 'scout', 'starting', 'objective'].includes(host.kind) ||
            typeof host.type !== 'string' ||
            !host.type ||
            typeof host.owner !== 'string' ||
            !host.owner ||
            (['chained-puzzle', 'scan'].includes(host.kind) && host.type !== 'ChainedPuzzle') ||
            (host.kind === 'scout' && (host.type !== 'Rundown' || host.owner !== 'level')) ||
            (host.kind === 'scan' && (!Number.isInteger(host.scanIndex) || host.scanIndex! < 0)) ||
            (host.kind !== 'scan' && host.scanIndex !== undefined) ||
            ['wave', 'enemy', 'index'].some(key => {
                const value = host[key as 'wave'];
                return value !== undefined && (!Number.isInteger(value) || value < 0);
            }) ||
            (host.path !== undefined &&
                (!Array.isArray(host.path) ||
                    host.path.some(key => typeof key !== 'string' && (typeof key !== 'number' || !Number.isInteger(key) || key < 0)))) ||
            (host.effectId !== undefined && (typeof host.effectId !== 'string' || !host.effectId)) ||
            (host.field !== undefined && !['WavesOnActivate', 'WavesOnGotoWin'].includes(host.field)) ||
            (host.alarm !== undefined && typeof host.alarm !== 'boolean') ||
            (host.delay !== undefined && (typeof host.delay !== 'number' || !Number.isFinite(host.delay)))
        )
            issues.push({path: path + '.host', code: 'wave_host_invalid'});
        const key = waveHostKey(host);
        if (seen.has(key)) issues.push({path, code: 'wave_host_duplicate'});
        seen.add(key);
        if (!Array.isArray(row.waves) || row.waves.some(id => typeof id !== 'string' || !ids.has(id)))
            issues.push({path: path + '.waves', code: 'wave_missing'});
    }
    return issues;
}
