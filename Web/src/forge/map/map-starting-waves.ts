/** Starting-wave hosts retain their ordered wave IDs, delay and alarm fields. */
import {nativeNumber, nativeObject, nativeString} from './map-native-values.ts';
import type {NativeGameData, NativeGameDocument, NativeEditingDocument} from './map-native-types.ts';
import {assignWaves, deleteWave, requireWave, startingWaveAuthorPrefix, waveForSettingsId} from './map-waves.ts';
import {type MapWaveHost, storedWaveHost, waveAssignment, waveHostKey} from './map-wave-data.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import type {JsonValue} from '../contracts.ts';
import {jsonEqual, deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {createObjective} from './map-native-authoring.ts';
import {decodeNativeFields} from './map-native-codec.ts';
import {listObjectiveContexts, resolveObjectiveContext, type ObjectiveContext} from './map-native-objective-context.ts';

/** 面板里的一条开局波次：`id` 是作者组（`startup:scheduled:<组 id>`，原版行是 `imported:<下标>`），
 *  `indices` 是这一组在真实数组里的下标（只给界面定位用），`rows` 是读时的行快照——原版行没有身份，
 *  增删时按它认行。 */
export interface StartingWaveSchedule {
    id: string;
    indices: number[];
    rows: NativeBlock[];
    delay: number;
    alarm: boolean;
    custom: boolean;
    /** 这一组按顺序刷的波次清单条目（原版行没有）。 */
    waveIds?: string[];
}

/** 真实行数组：字段不是数组时按空处理。读取与增删都只用它，不用 `nativeObjects()` 的副本。 */
const startingRows = (objective: NativeBlock): JsonValue[] => (Array.isArray(objective.WavesOnElevatorLand) ? objective.WavesOnElevatorLand : []);
const groupOf = (row: NativeBlock): string | undefined => nativeString(row.authorId)?.match(/^startup:scheduled:([^:]+):\d+$/)?.[1];
/** 这一行属不属于面板里那一条：作者组按 `authorId` 前缀，原版行按快照内容。 */
const inGroup = (row: NativeBlock, schedule: StartingWaveSchedule): boolean =>
    schedule.custom ? nativeString(row.authorId)?.startsWith(`${schedule.id}:`) === true : schedule.rows.some(candidate => jsonEqual(candidate, row));

/** 写入落点：`assignWave` 改的是 `game.blocks` 里的那一块，本文件也只能改同一块。传进来的 `objective`
 *  只用来认目标（`persistentID`）；它和 `game` 里那一块不是同一个对象时（例如传了一份 detached 克隆），
 *  两边各写一份会分叉——删的行没人读、展开的行没人看，所以这里统一取 `game` 里那一块。 */
function startingOwner(game: NativeGameDocument, objective: NativeBlock): NativeBlock {
    const id = nativeNumber(objective.persistentID),
        owner = id === undefined ? undefined : game.blocks.WardenObjective?.find(block => block.persistentID === id);
    if (!owner) throw Error(t('mapProject.wave_host_missing', {host: `WardenObjective:${String(objective.persistentID)}`}));
    return owner;
}
/** 把面板里那一条的行从真实数组里就地删掉。作者组整组按前缀；原版组每个快照最多对掉一行，别的原版行
 *  不动。字段不是数组时什么都不用做。 */
function removeStartingRows(owner: NativeBlock, schedule: StartingWaveSchedule): void {
    const value = owner.WavesOnElevatorLand;
    if (!Array.isArray(value)) return;
    const pending = schedule.custom ? [] : schedule.rows.map(row => JSON.stringify(row));
    for (let index = value.length - 1; index >= 0; index--) {
        const row = nativeObject(value[index]);
        if (!row) continue;
        if (schedule.custom) {
            if (nativeString(row.authorId)?.startsWith(`${schedule.id}:`) === true) value.splice(index, 1);
            continue;
        }
        const match = pending.lastIndexOf(JSON.stringify(row));
        if (match < 0) continue;
        pending.splice(match, 1);
        value.splice(index, 1);
    }
}
/** 面板里那一条对应的库波次：从它自己那一组行里现取 settings 反查。行删掉之前先问，删完就问不出来了。 */
function startingWave(project: MapProject, game: NativeGameDocument, owner: NativeBlock, schedule: StartingWaveSchedule) {
    const assignment = schedule.custom
        ? waveAssignment(project, game, {
              kind: 'starting',
              type: 'WardenObjective',
              id: Number(owner.persistentID),
              effectId: schedule.id.slice(startingWaveAuthorPrefix.length)
          })
        : undefined;
    if (assignment) return assignment.waves[0] ? requireWave(project, assignment.waves[0]) : undefined;
    const settingsId = nativeNumber(
        startingRows(owner)
            .map(value => nativeObject(value))
            .find(row => row !== undefined && inGroup(row, schedule))?.WaveSettings
    );
    return settingsId === undefined ? undefined : waveForSettingsId(game, project, settingsId);
}

/** 开局波次列表。库引用按宿主身份读回；没有库条目的原版行保持可显示和采纳。 */
export function startingWaveSchedules(project: MapProject, game: NativeGameDocument, data: NativeGameData, objective: NativeBlock): StartingWaveSchedule[] {
    const rows = startingRows(objective),
        groups = new Map<string, number[]>();
    rows.forEach((value, index) => {
        const row = nativeObject(value);
        if (!row) return;
        const group = groupOf(row),
            key = group ? `${startingWaveAuthorPrefix}${group}` : `imported:${index}`;
        groups.set(key, [...(groups.get(key) ?? []), index]);
    });
    return [...groups].map(([id, indices]) => {
        const group = indices.map(index => nativeObject(rows[index])).filter((row): row is NativeBlock => row !== undefined),
            first = group[0];
        const schedule: StartingWaveSchedule = {
            id,
            indices,
            rows: deepCopyForgeJson(group),
            delay: 0,
            alarm: first.TriggerAlarm === true,
            custom: id.startsWith(startingWaveAuthorPrefix)
        };
        const wave = startingWave(project, game, objective, schedule);
        const times = [...new Set(group.map(row => nativeNumber(row.SpawnDelay) ?? 0))].sort((a, b) => a - b);
        const assignment = schedule.custom
            ? waveAssignment(project, game, {
                  kind: 'starting',
                  type: 'WardenObjective',
                  id: Number(objective.persistentID),
                  effectId: schedule.id.slice(startingWaveAuthorPrefix.length)
              })
            : undefined;
        return {...schedule, ...(wave ? {waveIds: assignment?.waves ?? [wave.id]} : {}), delay: times[0] ?? 0};
    });
}

/** 一次替换开局宿主的整份有序列表（`rows` 改延迟与警报）：作者组沿用（原版行第一次换才新建）；原来的波次不再有人用时
 *  仍留在清单里，由作者决定删不删。返回值与草稿一起交给 submitWaveEdit。 */
export function switchStartingWaves(
    project: MapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    objective: NativeBlock,
    previous: StartingWaveSchedule,
    waveIds: readonly string[],
    rows: {delay?: number; alarm?: boolean} = {}
): MapProject {
    waveIds.forEach(id => requireWave(project, id));
    const owner = startingOwner(game, objective),
        objectiveId = nativeNumber(owner.persistentID);
    if (objectiveId === undefined) throw Error(t('mapProject.wave_host_missing', {host: 'WardenObjective'}));
    removeStartingRows(owner, previous);
    return assignWaves(
        project,
        game,
        data,
        {
            kind: 'starting',
            type: 'WardenObjective',
            id: objectiveId,
            effectId: previous.custom ? previous.id.slice(startingWaveAuthorPrefix.length) : crypto.randomUUID(),
            alarm: rows.alarm ?? previous.alarm,
            delay: rows.delay ?? previous.delay
        },
        waveIds
    );
}

/** 删一条开局波次：先在真实数组上删掉它的行（`deleteWave` 要看引用，行还在就删不掉），再删没有别的
 *  宿主的库条目；库条目仍有别处引用时保留并交回引用列表。 */
export function deleteStartingWaveSchedule(
    project: MapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    objective: NativeBlock,
    previous: StartingWaveSchedule
): {deleted: boolean; references: MapWaveHost[]} {
    const owner = startingOwner(game, objective),
        wave = startingWave(project, game, owner, previous);
    removeStartingRows(owner, previous);
    if (previous.custom) {
        const key = waveHostKey(
            storedWaveHost(game, {
                kind: 'starting',
                type: 'WardenObjective',
                id: Number(owner.persistentID),
                effectId: previous.id.slice(startingWaveAuthorPrefix.length)
            })
        );
        project.waveHosts = (project.waveHosts ?? []).filter(row => waveHostKey(row.host) !== key);
    }
    return wave ? deleteWave(project, game, data, wave.id) : {deleted: true, references: []};
}

/** 开局增援在原版属于目标。替换时由作者选保留或移除；保留沿用库引用和行身份，不复制第二份波次。
 *  宿主列表跟着行走：保留时开局列表改挂到新目标，移除时一起撤掉；其余挂在旧目标上的列表随 `createObjective` 撤掉。 */
export function replaceObjectiveStartingWaves(
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    context: ObjectiveContext,
    type: Parameters<typeof createObjective>[2],
    keep: boolean
) {
    const previous = resolveObjectiveContext(game, data, context).objective,
        previousId = nativeNumber(previous?.persistentID);
    const fields = decodeNativeFields({WavesOnElevatorLand: deepCopyForgeJson(startingRows(previous ?? {}))}, 'WardenObjective', game.bindings);
    const previousOwner = previousId === undefined ? undefined : storedWaveHost(game, {kind: 'starting', type: 'WardenObjective', id: previousId}).owner;
    const starting = <T extends {host: {kind: string; owner: string}}>(rows: readonly T[] | undefined) =>
        (rows ?? []).filter(row => row.host.kind === 'starting' && row.host.owner === previousOwner);
    const hosts = starting(project.waveHosts),
        starts = starting(project.waveStarts);
    const owner = createObjective(project, context, type);
    project.waveHosts = project.waveHosts?.filter(row => !hosts.includes(row));
    project.waveStarts = project.waveStarts?.filter(row => !starts.includes(row));
    if (keep) {
        owner.fields.WavesOnElevatorLand = fields.WavesOnElevatorLand;
        const moved = <T extends {host: {owner: string}}>(row: T): T => ({...row, host: {...row.host, owner: owner.id}});
        if (hosts.length) project.waveHosts = [...(project.waveHosts ?? []), ...hosts.map(moved)];
        if (starts.length) project.waveStarts = [...(project.waveStarts ?? []), ...starts.map(moved)];
    }
    if (!project.waveHosts?.length) delete project.waveHosts;
    if (!project.waveStarts?.length) delete project.waveStarts;
    return owner;
}

/** 主目标（第一层、无链）：开局增援与开局灯光写在它落地时的波次与事件里。增援面板、关卡设置与关卡命令共用。 */
export function mainObjective(game: NativeEditingDocument, data: NativeGameData) {
    const main = listObjectiveContexts(game, data).find(entry => entry.layer === 0 && !entry.context.chainId);
    const objectiveId = nativeNumber(main?.reference?.DataBlockId);
    return main?.objective && objectiveId !== undefined ? {objective: main.objective, objectiveId} : null;
}
