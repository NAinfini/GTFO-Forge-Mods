import {deepCopyForgeJson, jsonEqual} from '../json.ts';
/** 波次库（合同 §4.2.10）：一关的每个波次定义都活在 `MapProject.waves` 里，宿主只引用库条目。
 *
 *  只有一种波次（合同 M18）：原版 SurvivalWave。库条目独占一份从作者选的原版预设复制来的
 *  `SurvivalWaveSettings`，不做字段去重，所以「改一个宿主不影响共用同一预设的其它宿主」是结构上的事实。
 *  按预算直接用这块和五档名单；精确名单每行编译成一块独占的单种类子波次设置（`members`）。
 *  事件引用只从效果行派生；没有事件行的宿主以 `waveHosts` 为作者输入。原生投影和「用在」列表都不成为第二份事件引用。
 *
 *  `MapWave.settings` 存的是**作者块 id**（`project.native.blocks[].id`，`game.bindings.blocks` 的键），
 *  不是编译编号：新建 settings 块时同时登记 `block:<uuid>` binding，`submitNativeEdit` 看到已有
 *  binding 就不再造第二个，所以保存一次后作者块 id 与它的编译编号都不变。数值编号永远现取：
 *  `waveSettingsBlockId(game,wave.settings)`。
 *
 *  出怪位置是库条目自己的属性（`spawn`），导出写 `forge/wave-anchors.forge`；本文件只做库的读写，
 *  锚点文档在 `map-wave-anchors.ts`。
 *
 *  本文件不 import `map-native-commands.ts`：事件组的生成仍由 `controlEvents` 的 `enemy-wave` 路径负责，
 *  库只提供 settings 块与原版角色池，避免两个模块互相依赖。 */
import {blockFor} from './map-native-lookup.ts';
import {visitGameBlocks} from './map-native-references.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import {assignNativeAuthorIds, copyNativeAuthoredValue, type NativeBindings} from './map-native-codec.ts';
import type {NativeEditingDocument, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {collectNativeEvents} from './map-native-event-index.ts';
import {nextWaveBlockId, type WaveBlockIdAllocator} from './map-native-ids.ts';
import {nativeBlockIdentity} from './map-native-identity.ts';
import type {MapProject, MapWave, MapWaveRosterRow, MapWaveSpawn, NativeBlock} from './map-types.ts';
import {validNamedWaveSpawn} from './map-wave-spawn.ts';
import {waveAliveCostCap, waveGroupSpawnSeconds, wavePlan} from '../survival-wave.ts';
import {referenceWaveHost, waveHostNativeRows, waveHostPresent} from './map-wave-hosts.ts';
import {
    checkedWaveRoster,
    eventWaveGroups,
    eventWaveIds,
    restoreWaveHost,
    setWaveStarts,
    storedWaveAssignments,
    storedWaveHost,
    storedWaveStarts,
    waveStepAnchors,
    waveAssignment,
    waveHostKey,
    waveListNativeRows,
    waveListHosts,
    nativeWaveListHost,
    type MapWaveAssignment,
    type MapWaveHost,
    type MapWaveHostKind
} from './map-wave-data.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {CatalogEntry, CatalogText} from '../lib/catalog-entry.ts';

/** 原版「Finite 1 B」：没选预设时新波次的节奏。 */
export const defaultWavePresetId = 329;
/** 原版「Baseline」五档名单：按预算没选敌人时的默认名单。 */
export const defaultWavePopulationId = 1;
const populationRoles = ['WaveRoleWeakling', 'WaveRoleStandard', 'WaveRoleSpecial', 'WaveRoleMiniBoss', 'WaveRoleBoss'] as const;

function wavesOf(project: MapProject): MapWave[] {
    return project.waves ?? [];
}
/** 检查面板定位一条波次用的字段 id：「刷怪节奏」波次清单里那一行带着它。 */
export const waveListField = (waveId: string): string => 'wave-list:' + waveId;
export function waveById(project: MapProject, waveId: string): MapWave | undefined {
    return wavesOf(project).find(wave => wave.id === waveId);
}
export function requireWave(project: MapProject, waveId: string): MapWave {
    const wave = waveById(project, waveId);
    if (!wave) throw Error(t('mapProject.wave_missing', {wave: waveId}));
    return wave;
}

/** 作者块 id → 编辑期编译编号；解析不到就是 `undefined`（调用方决定是拒绝还是跳过）。 */
export function viewSettingsId(game: NativeGameDocument, authorId: string): number | undefined {
    const binding = game.bindings?.blocks?.[authorId];
    return binding?.type === 'SurvivalWaveSettings' ? binding.id : undefined;
}
/** 库条目的 settings 数值编号：编译视图里现取，解析不到即作者级错误（不回退、不猜）。 */
function waveSettingsBlockId(game: NativeGameDocument, authorId: string): number {
    const id = viewSettingsId(game, authorId);
    if (id === undefined) throw Error(t('mapProject.wave_settings_missing', {id: authorId}));
    return id;
}
/** 视图编号写着的 settings 属于哪条库波次：反向查找（`controlEffectGroups` 的往返与写时复用）。 */
export function waveForSettingsId(game: NativeGameDocument, project: MapProject, settingsId: number): MapWave | undefined {
    return wavesOf(project).find(wave => waveCarrierOwners(wave).some(owner => viewSettingsId(game, owner) === settingsId));
}
/** The author blocks a wave's native rows carry, in row order: the wave block itself, or one block per roster row. */
export function waveCarrierOwners(wave: MapWave): string[] {
    return wave.mode === 'exact' ? [...(wave.members ?? [])] : [wave.settings];
}
/** The block the first native row of a wave carries; host discovery reads it. */
export function wavePrimarySettingsId(game: NativeGameDocument, wave: MapWave): number | undefined {
    const owner = waveCarrierOwners(wave)[0];
    return owner === undefined ? undefined : viewSettingsId(game, owner);
}
/** Every row of one native group belongs to the same library wave (an exact wave has one row per enemy). */
function oneWaveGroup(game: NativeGameDocument, project: MapProject, rows: readonly NativeBlock[]): boolean {
    const ids = rows.map(row => nativeNumber(nativeObject(row.EnemyWaveData)?.WaveSettings));
    if (new Set(ids).size === 1) return true;
    const waves = new Set(ids.map(id => (id === undefined ? undefined : waveForSettingsId(game, project, id)?.id)));
    // An authored group being rewritten may still carry blocks its wave is retiring in the same edit.
    if (/^fx\/[^/]+\/reinforcements\/\d+\/\d+$/.test(nativeString(rows[0]?.authorId) ?? '')) {
        waves.delete(undefined);
        return waves.size <= 1;
    }
    return waves.size === 1 && !waves.has(undefined);
}
/** 新 settings 块登记的作者块 id：`submitNativeEdit` 只给没有 binding 的编译块造新身份，所以这个键就是
 *  这份 settings 在工程里的稳定身份。 */
function bindWaveSettings(game: NativeGameDocument, id: number): string {
    const bindings = (game as {bindings?: NativeBindings}).bindings;
    if (!bindings) throw Error(t('authoringMessages.englisherrors.mapDataMissing'));
    const key = `block:${crypto.randomUUID()}`;
    bindings.blocks[key] = {type: 'SurvivalWaveSettings', id};
    return key;
}

/** 开局波次行的作者组前缀：`startup:scheduled:<组 id>:<序号>`，组 id 就是宿主的 `effectId`。 */
export const startingWaveAuthorPrefix = 'startup:scheduled:';
/** Host identity and the native settings/population fields it owns. */
const sameHost = (a: MapWaveHost, b: MapWaveHost): boolean =>
    a.kind === b.kind &&
    a.type === b.type &&
    a.id === b.id &&
    a.effectId === b.effectId &&
    a.wave === b.wave &&
    ((a.kind === 'reactor' && a.effectId !== undefined) || a.enemy === b.enemy) &&
    ((['starting', 'objective'].includes(a.kind) && a.effectId !== undefined) || a.index === b.index) &&
    a.field === b.field &&
    a.scanIndex === b.scanIndex &&
    jsonEqual(a.path, b.path);
const settingsKey = (kind: MapWaveHostKind): string =>
    kind === 'chained-puzzle' || kind === 'scan' ? 'SurvivalWaveSettings' : kind === 'scout' ? 'ScoutWaveSettings' : 'WaveSettings';
const populationKey = (kind: MapWaveHostKind): string =>
    kind === 'chained-puzzle' || kind === 'scan' ? 'SurvivalWavePopulation' : kind === 'scout' ? 'ScoutWavePopulation' : 'WavePopulation';

/** 精确名单：作者写的只数、每次几只、每次间隔就是游戏里的结果，不经预算模型估算（预算模式走 `survival-wave.ts`）。
 *  编译成只筛普通档的单种类子波次：普通档每只扣 1 点、组剩余不足 1 点收尾，总点数 = 只数。节奏只靠组间等待：每波上限设到
 *  刷不满的值，这一行从头到尾是同一波、一组接一组；有限行由原版 StartWave 的 Min(每波, 总点数 − 已花) 截到只数，花满总点数时
 *  TryEndEvent 收尾。不能靠波间停顿：原版波间计时从 m_wavePauseMax 起，每帧扣 m_wavePauseMax / Lerp(min, max, t) × 帧时长，
 *  减到 < 0 才开下一波；max 为 0 时 0/0 得 NaN（min 也为 0）或速度为 0，计时永远不到期，这一行只刷第一波（见 `survival-wave.ts` 的 stalls）。
 *  波间冻结线设到在场成本到不了的值，开组门槛设为 0；组间等待短于一组刷完的时间会在花费记上之前多开一组，所以抬到刷完所需再留余量。 */
const exactGroupMargin = 0.5;
/** 在场成本到不了这里：波间计时不会因场上敌人多而冻结。 */
const exactNeverFreezeCost = 10000;
/** 每波上限：一行刷不满它，所以不进波间停顿（原版 R8E1 Hybrids 预设 267 同样把每波写成刷不满的 1000）。 */
const exactNeverEndWave = 1000000;
/** 万一真花满了每波上限，波间停顿 min = max = 1 秒：速度恒为 1，计时 1 秒后到期，不会出现 0/0。 */
const exactWavePause = 1;
/** 作者写的一组只数与间隔；没单独写间隔时取底稿的组间等待。 */
export function exactRowTiming(base: NativeBlock, row: MapWaveRosterRow): {group: number; interval: number; actual: number; spawnSeconds: number} {
    const own = row.settings ?? {};
    const wanted = Math.max(1, Math.floor(nativeNumber(own.m_populationPointsPerGroupStart ?? base.m_populationPointsPerGroupStart) ?? 1)),
        group = row.endless ? wanted : Math.min(row.count, wanted);
    const interval = Math.max(0, nativeNumber(own.m_wavePauseMax) ?? nativeNumber(base.m_pauseBetweenGroups) ?? 0),
        spawnSeconds = waveGroupSpawnSeconds(group);
    return {group, interval, actual: interval > spawnSeconds ? interval : spawnSeconds + exactGroupMargin, spawnSeconds};
}
export function exactMemberFields(base: NativeBlock, row: MapWaveRosterRow, spawnLocked = false): NativeBlock {
    const {persistentID: _id, authorId: _author, name: _name, ...fields} = deepCopyForgeJson(base);
    const merged: NativeBlock = {...fields, ...deepCopyForgeJson(row.settings ?? {})},
        {group, actual} = exactRowTiming(base, row);
    return {
        ...merged,
        m_filterType: 0,
        m_populationFilter: [1],
        m_pauseBetweenGroups: actual,
        m_wavePauseMin: exactWavePause,
        m_wavePauseMax: exactWavePause,
        m_wavePauseMin_atCost: 0,
        m_wavePauseMax_atCost: exactNeverFreezeCost,
        m_populationPointsMinPerGroup: 0,
        m_populationPointsTotal: row.endless ? -1 : row.count,
        m_populationPointsPerWaveStart: exactNeverEndWave,
        m_populationPointsPerWaveEnd: exactNeverEndWave,
        m_populationPointsPerGroupStart: group,
        m_populationPointsPerGroupEnd: group,
        m_populationRampOverTime: 0,
        ...(spawnLocked ? {m_overrideWaveSpawnType: false} : {})
    };
}
/** 检测：精确行编译出的原版块按原版算法推演，必须正好刷作者写的只数、每组只数与间隔；会刷超、档位单价不唯一、
 *  会进波间停顿（一波刷得满）或停顿永不结束都报错。 */
export function verifyExactMember(fields: NativeBlock, row: MapWaveRosterRow, expected: {group: number; actual: number}): void {
    // 只数很大时按等价缩小的名单推演：保持组大小和余数、只留 4 组，事件递归深度不随只数增长。
    const reduced = !row.endless && row.count > expected.group * 4 ? expected.group * 3 + (((row.count - 1) % expected.group) + 1) : row.count;
    const plan = wavePlan(reduced === row.count ? fields : {...fields, m_populationPointsTotal: reduced}),
        fail = (reason: 'cost' | 'group' | 'overspawn' | 'interval' | 'count') => {
            throw Error(t(`mapProject.wave_exact_${reason}`));
        };
    if (new Set(plan.roles.map(role => role.cost)).size !== 1) fail('cost');
    if (plan.perGroup.min !== expected.group || plan.perGroup.max !== expected.group) fail('group');
    if (plan.overspawns) fail('overspawn');
    if (plan.groupsPerWave || plan.wavePause.stalls || plan.groupPause !== expected.actual || plan.wavePause.atCost.max <= waveAliveCostCap) fail('interval');
    if (row.endless ? plan.event !== null : plan.event?.enemies.min !== reduced || plan.event.enemies.max !== reduced) fail('count');
}
/** 精确名单一行里编译器固定、作者不能改的原版字段（界面里只读显示）。 */
export const exactFixedFields = [
    'm_pauseBetweenGroups',
    'm_populationPointsTotal',
    'm_populationPointsPerWaveStart',
    'm_populationPointsPerWaveEnd',
    'm_populationPointsPerGroupEnd',
    'm_populationRampOverTime',
    'm_populationFilter',
    'm_filterType',
    'm_wavePauseMin',
    'm_wavePauseMax',
    'm_wavePauseMin_atCost',
    'm_wavePauseMax_atCost',
    'm_populationPointsMinPerGroup'
] as const;
/** 精确名单的编译块与名单同序同长：多了的块和它的 binding 一起删，少了就新建，字段每次按底稿重算。 */
function syncExactMembers(game: NativeGameDocument, data: NativeGameData, wave: MapWave): void {
    if (wave.mode !== 'exact') return;
    const roster = checkedWaveRoster(wave.roster),
        base = game.blocks.SurvivalWaveSettings?.find(row => row.persistentID === waveSettingsBlockId(game, wave.settings));
    if (!base) throw Error(t('mapProject.wave_settings_missing', {id: wave.settings}));
    const members = [...(wave.members ?? [])];
    for (const owner of members.splice(roster.length)) dropSettingsBlock(game, owner);
    roster.forEach((row, index) => {
        const fields = exactMemberFields(base, row, wave.spawn.kind !== 'default'),
            name = `${nativeString(base.name) ?? ''} · ${index + 1}`;
        verifyExactMember(fields, row, exactRowTiming(base, row));
        const owner = members[index],
            id = owner === undefined ? undefined : viewSettingsId(game, owner);
        const block = id === undefined ? undefined : game.blocks.SurvivalWaveSettings?.find(item => item.persistentID === id);
        if (block) {
            for (const key of Object.keys(block)) if (key !== 'persistentID' && key !== 'authorId') delete block[key];
            Object.assign(block, fields, {name});
        } else members[index] = allocateWaveSettings(game, data, fields, name);
    });
    wave.members = members;
}
function dropSettingsBlock(game: NativeGameDocument, owner: string): void {
    const id = viewSettingsId(game, owner);
    if (id !== undefined) game.blocks.SurvivalWaveSettings = (game.blocks.SurvivalWaveSettings ?? []).filter(block => block.persistentID !== id);
    const bindings = (game as {bindings?: NativeBindings}).bindings;
    if (bindings) delete bindings.blocks[owner];
}
/** 单种类名单：普通档是这种敌人，其余档为空（筛选只留普通档）。同内容的块复用，作者没法从这里改到别的波次。 */
function exactPopulation(game: NativeGameDocument, data: NativeGameData, enemy: number, allocate?: WaveBlockIdAllocator): number {
    const fields: NativeBlock = {internalEnabled: true, ...Object.fromEntries(populationRoles.map(role => [role, role === 'WaveRoleStandard' ? enemy : 0]))};
    const existing = game.blocks.SurvivalWavePopulation?.find(row => populationRoles.every(role => row[role] === fields[role]));
    if (existing) return existing.persistentID;
    const id = allocate ? allocate('SurvivalWavePopulation') : nextWaveBlockId(game, data, 'SurvivalWavePopulation');
    (game.blocks.SurvivalWavePopulation ??= []).push({...fields, persistentID: id, name: `Forge ${enemy}`});
    return id;
}
/** 普通档为空时原版会退回刷固定的 16 号敌人：两种刷法同一条检查。 */
export function waveStandardMissing(game: NativeGameDocument, data: NativeGameData, wave: MapWave): boolean {
    if (wave.mode === 'exact') return !wave.roster?.length || wave.roster.some(row => !blockFor(game, data, 'Enemy', row.enemy));
    const population = blockFor(game, data, 'SurvivalWavePopulation', wave.population ?? 0);
    return !population || !nativeNumber(population.WaveRoleStandard);
}
const requireStandard = (game: NativeGameDocument, data: NativeGameData, wave: MapWave): void => {
    if (wave.mode === 'random' && waveStandardMissing(game, data, wave)) throw Error(t('mapProject.wave_standard'));
    if (wave.mode === 'exact')
        for (const row of checkedWaveRoster(wave.roster)) if (!blockFor(game, data, 'Enemy', row.enemy)) throw Error(t('mapProject.wave_enemy_missing'));
};

/** 一块新的库 settings 块：`map-native-ids.ts` 分配 1–65535 的编号，不做字段去重。返回作者块 id。 */
export function allocateWaveSettings(game: NativeGameDocument, data: NativeGameData, fields: NativeBlock, name: string): string {
    const id = nextWaveBlockId(game, data, 'SurvivalWaveSettings');
    (game.blocks.SurvivalWaveSettings ??= []).push({...fields, persistentID: id, name});
    return bindWaveSettings(game, id);
}

export interface CreateWaveOptions {
    name: string;
    mode: MapWave['mode'];
    preset?: number;
    population?: number;
    roster?: MapWaveRosterRow[];
}
export interface MapWavePatch {
    name?: string;
    spawn?: MapWaveSpawn;
    mode?: MapWave['mode'];
    population?: number;
    populationFields?: NativeBlock;
    settingsFields?: NativeBlock;
    roster?: MapWaveRosterRow[];
}

/** 清单里还没用过的名字：`base`、`base 2`、`base 3`…（新建与写时复制都用它，玩家一眼分得清）。 */
export function nextWaveName(project: MapProject, base: string): string {
    const taken = new Set(wavesOf(project).map(wave => wave.name));
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}
const finiteName = (name: string): string => {
    const trimmed = name.trim();
    if (!trimmed) throw Error(t('mapProject.wave_name'));
    return trimmed;
};
const requirePopulation = (game: NativeGameDocument, data: NativeGameData, id: number): number => {
    if (!blockFor(game, data, 'SurvivalWavePopulation', id)) throw Error(t('mapProject.wave_population_missing_block', {id}));
    return id;
};

/** 建一条库波次：节奏从原版 `preset` 原样复制一块独占 settings（含它的出怪方式覆盖）。按预算记下五档
 *  名单；精确名单记下敌人 × 只数并编译子波次块。返回新波次 id。 */
export function createWave(project: MapProject, game: NativeGameDocument, data: NativeGameData, options: CreateWaveOptions): string {
    if (Object.keys(options).some(key => !['name', 'mode', 'preset', 'population', 'roster'].includes(key)) || !['exact', 'random'].includes(options.mode))
        throw Error(t('mapProject.wave_mode', {mode: String(options.mode)}));
    const name = finiteName(options.name);
    const preset = options.preset ?? defaultWavePresetId,
        source = blockFor(game, data, 'SurvivalWaveSettings', preset);
    if (!source) throw Error(t('mapProject.wave_source_missing', {id: preset}));
    const {persistentID: _id, authorId: _author, ...fields} = deepCopyForgeJson(source);
    const wave: MapWave =
        options.mode === 'exact'
            ? {
                  id: `wave:${crypto.randomUUID()}`,
                  name,
                  mode: 'exact',
                  settings: '',
                  roster: checkedWaveRoster(options.roster),
                  members: [],
                  spawn: {kind: 'default'}
              }
            : {
                  id: `wave:${crypto.randomUUID()}`,
                  name,
                  mode: 'random',
                  settings: '',
                  population: requirePopulation(game, data, options.population ?? defaultWavePopulationId),
                  spawn: {kind: 'default'}
              };
    requireStandard(game, data, wave);
    wave.settings = allocateWaveSettings(game, data, fields, name);
    syncExactMembers(game, data, wave);
    (project.waves ??= []).push(wave);
    return wave.id;
}

/** 宿主当前写着的一对 settings+population 落点：事件宿主按作者组返回组内每个事件的对象。 */
function hostNodes(project: MapProject, game: NativeGameDocument, data: NativeGameData | undefined, host: MapWaveHost): NativeBlock[] {
    const key = settingsKey(host.kind);
    if (host.kind === 'scout') {
        const expedition = nativeObject(game.level.Expedition);
        return expedition ? [expedition] : [];
    }
    const block = blockFor(game, data ?? ({} as NativeGameData), host.type, host.id);
    if (!block) throw Error(t('mapProject.wave_host_missing', {host: `${host.type}:${host.id}`}));
    if (host.kind === 'chained-puzzle' || host.kind === 'scan') return [block];
    if (host.kind === 'reactor' || host.kind === 'objective') {
        const owner = host.kind === 'reactor' ? nativeObjects(block.ReactorWaves)[host.wave ?? -1] : block;
        const rows = nativeObjects(owner?.[host.kind === 'reactor' ? 'EnemyWaves' : (host.field ?? 'WavesOnActivate')]);
        return waveListNativeRows(storedWaveHost(game, host), rows, !waveAssignment(project, game, host), !!waveAssignment(project, game, host));
    }
    if (host.kind === 'starting') {
        if (host.effectId)
            return nativeObjects(block.WavesOnElevatorLand).filter(row =>
                nativeString(row.authorId)?.startsWith(`${startingWaveAuthorPrefix}${host.effectId}:`)
            );
        const row = nativeObjects(block.WavesOnElevatorLand)[host.index ?? -1];
        if (!row) throw Error(t('mapProject.wave_host_missing', {host: `${host.type}:${host.id}`}));
        return [row];
    }
    if (host.kind === 'event') {
        const rows: NativeBlock[] = [];
        for (const entry of collectNativeEvents(host.type, host.id, block))
            if (host.effectId ? authorGroup(entry.event) === host.effectId : jsonEqual(entry.path, host.path)) {
                const enemyWave = nativeObject(entry.event.EnemyWaveData);
                if (enemyWave) rows.push(enemyWave);
            }
        return rows;
    }
    throw Error(t('mapProject.wave_host_unsupported', {host: String(key)}));
}
const authorGroup = (event: NativeBlock): string | undefined => nativeString(event.authorId)?.match(/^fx\/([^/]+)\//)?.[1];

/** 所有引用这条波次 settings 的宿主：门警报 ChainedPuzzle、事件 `EnemyWaveData.WaveSettings`、
 *  `ReactorWaves[].EnemyWaves[].WaveSettings`、侦察 `ScoutWaveSettings`、开局 / 目标波次行。 */
export function waveReferences(project: MapProject, game: NativeGameDocument, waveId: string, data?: NativeGameData): MapWaveHost[] {
    requireWave(project, waveId);
    const hosts = waveAssignments(project, game, data)
        .filter(row => row.waves.includes(waveId))
        .map(row => referenceWaveHost(game, row.host));
    const hasScoutOverride =
        project.zones.some(zone => zone.scoutWave === waveId) ||
        project.rooms.some(room => room.enemySpawns.some(enemy => enemy.scoutWave === waveId)) ||
        Object.values(project.scoutTypeWaves ?? {}).includes(waveId);
    if (hasScoutOverride && !hosts.some(h => h.kind === 'scout')) hosts.push({kind: 'scout', type: 'Rundown', id: 0});
    return hosts;
}
/** 整份清单一次走完：每条库波次 → 用到它的宿主（波次清单的「用在」与「没用到」都读它，不按条目各走一遍文档）。 */
export function waveUsage(project: MapProject, game: NativeGameDocument, data: NativeGameData): Map<string, MapWaveHost[]> {
    const assignments = waveAssignments(project, game, data);
    const scoutUsed = new Set<string>([
        ...project.zones.flatMap(zone => (zone.scoutWave ? [zone.scoutWave] : [])),
        ...project.rooms.flatMap(room => room.enemySpawns.flatMap(enemy => (enemy.scoutWave ? [enemy.scoutWave] : []))),
        ...Object.values(project.scoutTypeWaves ?? {})
    ]);
    return new Map(
        wavesOf(project).map(wave => {
            const hosts = assignments.filter(row => row.waves.includes(wave.id)).map(row => referenceWaveHost(game, row.host));
            if (scoutUsed.has(wave.id) && !hosts.some(h => h.kind === 'scout')) hosts.push({kind: 'scout', type: 'Rundown', id: 0});
            return [wave.id, hosts];
        })
    );
}
function settingsHosts(
    game: NativeGameDocument,
    data: NativeGameData | undefined,
    wanted: ReadonlySet<number>,
    project?: MapProject
): Map<number, MapWaveHost[]> {
    const result = new Map<number, MapWaveHost[]>();
    const add = (settings: number | undefined, host: MapWaveHost) => {
        if (settings === undefined || !wanted.has(settings)) return;
        const hosts = result.get(settings) ?? [];
        if (!hosts.some(row => sameHost(row, host))) hosts.push(host);
        result.set(settings, hosts);
    };
    const inspect = (type: string, block: NativeBlock): void => {
        const id = nativeNumber(block.persistentID);
        if (id === undefined) return;
        const authoredHost = (row: NativeBlock, host: MapWaveHost): MapWaveHost => {
            const group = project ? waveListHosts(project, game, host, [row])[0] : undefined;
            return group?.authored ? group.host : nativeWaveListHost(host, row, host.kind === 'reactor' ? host.enemy! : host.index!);
        };
        if (type === 'ChainedPuzzle') add(nativeNumber(block.SurvivalWaveSettings), {kind: 'chained-puzzle', type, id});
        for (const entry of collectNativeEvents(type, id, block)) {
            if (entry.event.Type !== 9 && !nativeString(entry.event.authorId)?.match(/^fx\/[^/]+\/reinforcements\//)) continue;
            const effectId = authorGroup(entry.event);
            add(nativeNumber(nativeObject(entry.event.EnemyWaveData)?.WaveSettings), {
                kind: 'event',
                type,
                id,
                ...(effectId ? {effectId} : {path: entry.path})
            });
        }
        for (const [waveIndex, row] of nativeObjects(block.ReactorWaves).entries())
            for (const [enemyIndex, enemy] of nativeObjects(row.EnemyWaves).entries())
                add(nativeNumber(enemy.WaveSettings), authoredHost(enemy, {kind: 'reactor', type, id, wave: waveIndex, enemy: enemyIndex}));
        for (const [index, row] of nativeObjects(block.WavesOnElevatorLand).entries()) {
            const group = nativeString(row.authorId)?.startsWith(startingWaveAuthorPrefix)
                ? nativeString(row.authorId)!.slice(startingWaveAuthorPrefix.length).replace(/:\d+$/, '')
                : undefined;
            add(nativeNumber(row.WaveSettings), {kind: 'starting', type, id, index, ...(group ? {effectId: group} : {})});
        }
        for (const field of ['WavesOnActivate', 'WavesOnGotoWin'] as const)
            for (const [index, row] of nativeObjects(block[field]).entries())
                add(nativeNumber(row.WaveSettings), authoredHost(row, {kind: 'objective', type, id, index, field}));
    };
    inspect('Rundown', game.level);
    add(nativeNumber(nativeObject(game.level.Expedition)?.ScoutWaveSettings), {kind: 'scout', type: 'Rundown', id: 0});
    visitGameBlocks(game, data, inspect);
    return result;
}

/** 把一条原版点数波次的一对 settings/population 写到宿主。 */
function assignSingleWave(project: MapProject, game: NativeGameDocument, data: NativeGameData, host: MapWaveHost, waveId: string): void {
    const wave = requireWave(project, waveId);
    const settings = waveSettingsBlockId(game, wave.settings),
        nodes = hostNodes(project, game, data, host);
    if (!nodes.length) throw Error(t('mapProject.wave_host_missing', {host: `${host.type}:${host.id}`}));
    for (const node of nodes) {
        node[settingsKey(host.kind)] = settings;
        node[populationKey(host.kind)] = wave.population ?? 0;
    }
}

/** Current waveredo projects infer their single reference from settings. No older local format is read. */
export function waveAssignments(project: MapProject, game: NativeGameDocument, data?: NativeGameData): MapWaveAssignment[] {
    const assignments = deepCopyForgeJson(storedWaveAssignments(project)),
        seen = new Set(assignments.map(row => waveHostKey(row.host)));
    const hosts = settingsHosts(
        game,
        data,
        new Set(
            wavesOf(project).flatMap(wave => {
                const id = wavePrimarySettingsId(game, wave);
                return id === undefined ? [] : [id];
            })
        ),
        project
    );
    for (const wave of wavesOf(project)) {
        const settings = wavePrimarySettingsId(game, wave);
        if (settings === undefined) continue;
        for (const host of hosts.get(settings) ?? []) {
            const stored = storedWaveHost(game, host),
                key = waveHostKey(stored);
            if (seen.has(key)) continue;
            const waves = host.kind === 'event' ? eventGroupWaves(project, game, data, host) : [];
            assignments.push({host: stored, waves: waves.length ? waves : [wave.id]});
            seen.add(key);
        }
    }
    return assignments;
}
/** The library waves of one authored event group in list order, read from its rows' `fx/<effect>/reinforcements/<ordinal>/<row>` identities. */
function eventGroupWaves(project: MapProject, game: NativeGameDocument, data: NativeGameData | undefined, host: MapWaveHost): string[] {
    if (host.kind !== 'event' || !host.effectId) return [];
    const block = game.blocks[host.type]?.find(row => row.persistentID === host.id) ?? (data ? blockFor(game, data, host.type, host.id) : undefined);
    if (!block) return [];
    return eventWaveIds(
        collectNativeEvents(host.type, host.id, block)
            .filter(entry => authorGroup(entry.event) === host.effectId)
            .map(entry => entry.event),
        value => (typeof value === 'number' ? waveForSettingsId(game, project, value)?.id : undefined)
    );
}
export function wavesForHost(project: MapProject, game: NativeGameDocument, data: NativeGameData, host: MapWaveHost): MapWave[] {
    if (host.kind === 'event' && host.effectId) return eventGroupWaves(project, game, data, host).map(id => requireWave(project, id));
    const assignment = waveAssignment(project, game, host);
    if (assignment) return assignment.waves.map(id => requireWave(project, id));
    // A scan component has no native wave of its own; the puzzle-wide pair belongs to the whole-alarm host.
    if (host.kind === 'scan') return [];
    const ids = new Set(hostNodes(project, game, data, host).map(node => nativeNumber(node[settingsKey(host.kind)])));
    return wavesOf(project).filter(wave => ids.has(wavePrimarySettingsId(game, wave)));
}

/** Returns the new project metadata and edits the native draft. Use submitWaveEdit to commit together. */
export function assignWaves(
    project: MapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    host: MapWaveHost,
    waveIds: readonly string[],
    sourceIndices?: readonly (number | null)[]
): MapProject {
    waveIds.forEach(id => requireWave(project, id));
    if (host.kind === 'event' && !host.effectId) host = {...host, effectId: crypto.randomUUID()};
    const assignments = deepCopyForgeJson(storedWaveAssignments(project)),
        stored = storedWaveHost(game, host),
        key = waveHostKey(stored);
    const assignment = {host: stored, waves: [...waveIds]},
        index = assignments.findIndex(row => waveHostKey(row.host) === key);
    projectWaveHost(project, game, data, host, waveIds, sourceIndices);
    if (host.kind !== 'event') {
        if (index < 0) assignments.push(assignment);
        else assignments[index] = assignment;
    }
    return {...project, waveHosts: assignments.filter(row => row.host.kind !== 'event')};
}
/** The same assignment inside a native edit transaction (`NativeEdit`): the transaction's project copy takes the
 *  ordered list, and the one `submitNativeEdit` of that edit commits it together with the native projection. */
export function writeHostWaves(
    project: MapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    host: MapWaveHost,
    waveIds: readonly string[],
    sourceIndices?: readonly (number | null)[]
): void {
    waveIds.forEach(id => requireWave(project, id));
    const present =
        (host.kind === 'reactor' || host.kind === 'objective') && !waveAssignment(project, game, host)
            ? hostNodes(project, game, data, host).length > 0
            : waveHostPresent(host, game, data, project);
    if (!present) {
        const key = waveHostKey(storedWaveHost(game, host)),
            saved = storedWaveAssignments(project).find(row => waveHostKey(row.host) === key);
        // A missing owner is a removal-only repair target. Never silently accept a new assignment.
        const remaining = [...(saved?.waves ?? [])];
        if (
            !saved ||
            waveIds.some(id => {
                const at = remaining.indexOf(id);
                if (at < 0) return true;
                remaining.splice(at, 1);
                return false;
            })
        )
            throw Error(t('mapProject.wave_host_missing'));
        project.waveHosts = storedWaveAssignments(project).flatMap(row =>
            waveHostKey(row.host) !== key ? [row] : waveIds.length ? [{...row, waves: [...waveIds]}] : []
        );
        return;
    }
    // An explicit old position distinguishes equal repeated references and preserves each one's native fields.
    if (host.kind === 'event' && sourceIndices === undefined) {
        const previous = eventWaveGroups(waveHostNativeRows(host, game as NativeEditingDocument, data).map(row => row.node)).map(rows => {
                const settings = nativeNumber(nativeObject(rows[0].EnemyWaveData)?.WaveSettings);
                return settings === undefined ? undefined : waveForSettingsId(game, project, settings)?.id;
            }),
            used = new Set<number>();
        sourceIndices = waveIds.map(id => {
            const at = previous.findIndex((old, index) => old === id && !used.has(index));
            if (at < 0) return null;
            used.add(at);
            return at;
        });
    }
    // Each entry's start follows it to its new position; a new entry starts 「同时」.
    const stored = storedWaveHost(game, host),
        oldStarts = project.waveStarts?.find(row => waveHostKey(row.host) === waveHostKey(stored))?.starts;
    if (oldStarts)
        setWaveStarts(
            project,
            stored,
            waveIds.map((_, index) => {
                const from = sourceIndices ? sourceIndices[index] : index;
                return from === null || from === undefined ? {kind: 'together' as const} : (oldStarts[from] ?? {kind: 'together' as const});
            })
        );
    // Empty lists close the native start through the same assignment path, but export no program.
    project.waveHosts = assignWaves(project, game, data, host, waveIds, sourceIndices).waveHosts?.filter(row => row.waves.length);
}

/** Resolve an explicitly selected native row before adoption; never interpret its position
 * as the key of a saved list. Opening a picker allocates nothing. */
export function writeNativeWaveList(
    project: MapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    host: MapWaveHost,
    expected: NativeBlock | undefined,
    waveIds: readonly string[]
): void {
    if (host.kind !== 'reactor' && host.kind !== 'objective') throw Error(t('mapProject.wave_host_invalid'));
    waveIds.forEach(id => requireWave(project, id));
    ownWaveHostBlock(game, data, host);
    const block = blockFor(game, data, host.type, host.id)!,
        owner = host.kind === 'reactor' ? nativeObjects(block.ReactorWaves)[host.wave ?? -1] : block;
    if (!owner) throw Error(t('mapProject.wave_host_missing'));
    const rows = nativeObjects(owner[host.kind === 'reactor' ? 'EnemyWaves' : (host.field ?? 'WavesOnActivate')]);
    if (!expected) {
        if (rows.length) throw Error(t('map.changedProject'));
        project.waveHosts = assignWaves(project, game, data, host, waveIds).waveHosts?.filter(row => row.waves.length);
        return;
    }
    const node =
        typeof expected.authorId === 'string'
            ? rows.find(row => row.authorId === expected.authorId)
            : rows[host.kind === 'reactor' ? (host.enemy ?? -1) : (host.index ?? -1)];
    if (!node || JSON.stringify(node) !== JSON.stringify(expected)) throw Error(t('map.changedProject'));
    if (nativeString(node.authorId)?.startsWith('wave-host/')) throw Error(t('mapProject.wave_host_missing'));
    assignNativeAuthorIds({rows: [node]});
    writeHostWaves(project, game, data, {...host, effectId: nativeString(node.authorId), path: undefined}, waveIds);
}

/** Normalize the native projection of the selected effects; no event reference list is stored. */
export function assignEventWaveLists(project: MapProject, game: NativeGameDocument, data: NativeGameData, effectIds: readonly string[]): void {
    const rows = waveAssignments(project, game, data).filter(row => row.host.kind === 'event' && effectIds.includes(row.host.effectId ?? ''));
    for (const row of rows) writeHostWaves(project, game, data, restoreWaveHost(game, row.host), row.waves);
}

/** The identity prefix of the rows an objective or reactor list expanded into (`authorId`). */
const hostRowPrefix = (game: NativeGameDocument, host: MapWaveHost): string => `wave-host/${waveHostKey(storedWaveHost(game, host))}/`;

/** Copy a round and its owned lists together. Native authoring's existing copy operation
 * allocates fresh row identities; copied carriers then receive only their new list prefix. */
export function appendReactorRound(project: MapProject, game: NativeGameDocument, objectiveId: number): void {
    const block = game.blocks.WardenObjective?.find(row => row.persistentID === objectiveId);
    if (!block) throw Error(t('mapProject.wave_host_missing'));
    const rounds = nativeObjects(block.ReactorWaves),
        last = rounds.at(-1),
        round = rounds.length;
    if (!last) {
        block.ReactorWaves = [
            {Warmup: 20, WarmupFail: 20, Wave: 60, Verify: 45, VerifyFail: 45, VerifyInOtherZone: false, ZoneForVerification: 0, EnemyWaves: [], Events: []}
        ];
        return;
    }
    const {authorEventVerify: _verifiedByEvent, ...kept} = last;
    const copied = copyNativeAuthoredValue({...kept, Events: [], VerifyInOtherZone: false, ZoneForVerification: 0});
    const source = nativeObjects(last.EnemyWaves),
        rows = nativeObjects(copied.EnemyWaves),
        next: MapWaveAssignment[] = [];
    const target: MapWaveHost = {kind: 'reactor', type: 'WardenObjective', id: objectiveId, wave: round - 1};
    const groups = waveListHosts(project, game, target, source).filter(group => group.authored);
    for (const assignment of storedWaveAssignments(project)) {
        let host: MapWaveHost;
        try {
            host = restoreWaveHost(game, assignment.host);
        } catch {
            continue;
        }
        if (host.kind !== 'reactor' || host.type !== 'WardenObjective' || host.id !== objectiveId || host.wave !== round - 1) continue;
        const from = hostRowPrefix(game, host),
            group = groups.find(group => waveHostKey(storedWaveHost(game, group.host)) === waveHostKey(assignment.host));
        if (!group) throw Error(t('mapProject.wave_host_missing'));
        const moved = storedWaveHost(game, {...host, wave: round, effectId: nativeString(rows[group.index].authorId)}),
            to = `wave-host/${waveHostKey(moved)}/`;
        source.forEach((row, index) => {
            const id = nativeString(row.authorId);
            if (id?.startsWith(from)) rows[index].authorId = to + id.slice(from.length);
        });
        next.push({...deepCopyForgeJson(assignment), host: moved});
        const starts = project.waveStarts?.find(row => waveHostKey(row.host) === waveHostKey(assignment.host));
        if (starts) (project.waveStarts ??= []).push({host: moved, starts: deepCopyForgeJson(starts.starts)});
    }
    block.ReactorWaves = [...rounds, copied];
    project.waveHosts = [...storedWaveAssignments(project), ...next];
}

/** Removes reactor round `round` (from 0): its list goes with it, and every later round's list follows
 *  its round to the new position — the assignment and the identity of the rows it expanded. */
export function removeReactorRound(project: MapProject, game: NativeGameDocument, objectiveId: number, round: number): void {
    const block = game.blocks.WardenObjective?.find(row => row.persistentID === objectiveId),
        next: MapWaveAssignment[] = [];
    if (block) block.ReactorWaves = nativeObjects(block.ReactorWaves).filter((_, index) => index !== round);
    const startsOf = new Map((project.waveStarts ?? []).map(row => [waveHostKey(row.host), row]));
    for (const assignment of project.waveHosts ?? []) {
        let host: MapWaveHost;
        try {
            host = restoreWaveHost(game, assignment.host);
        } catch {
            next.push(assignment);
            continue;
        }
        if (host.kind !== 'reactor' || host.id !== objectiveId || host.wave === undefined || host.wave < round) {
            next.push(assignment);
            continue;
        }
        const starts = startsOf.get(waveHostKey(assignment.host));
        if (host.wave === round) {
            if (starts) project.waveStarts = project.waveStarts!.filter(row => row !== starts);
            continue;
        }
        const moved = storedWaveHost(game, {...host, wave: host.wave - 1}),
            from = `wave-host/${waveHostKey(assignment.host)}/`,
            to = `wave-host/${waveHostKey(moved)}/`;
        if (starts) starts.host = moved;
        for (const row of nativeObjects(nativeObjects(block?.ReactorWaves)[host.wave - 1]?.EnemyWaves)) {
            const id = nativeString(row.authorId);
            if (id?.startsWith(from)) row.authorId = to + id.slice(from.length);
        }
        next.push({...assignment, host: moved});
    }
    project.waveHosts = next;
}

/** Native lists carry points waves directly. Runtime-only entries carry no native start;
 * their complete definition and start actions are exported as wave resources/host composition; every entry starts with the host unless its saved start chains it to an earlier entry (`waveStepAnchors`).
 */
function projectWaveHost(
    project: MapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    host: MapWaveHost,
    waveIds: readonly string[],
    sourceIndices?: readonly (number | null)[]
): void {
    const before = referencedPopulations(game);
    writeWaveHost(project, game, data, host, waveIds, sourceIndices);
    const after = referencedPopulations(game);
    dropDetachedPopulations(
        project,
        game,
        [...before].filter(id => !after.has(id))
    );
}
function referencedPopulations(game: NativeGameDocument): Set<number> {
    const ids = new Set<number>();
    eachNativeObject(game, row => {
        for (const [key, value] of Object.entries(row)) if (key.endsWith('Population') && typeof value === 'number') ids.add(value);
    });
    return ids;
}
function ownWaveHostBlock(game: NativeGameDocument, data: NativeGameData, host: MapWaveHost): void {
    if (host.kind !== 'scout' && !game.blocks[host.type]?.some(block => block.persistentID === host.id)) {
        const source = blockFor(game, data, host.type, host.id);
        if (!source) throw Error(t('mapProject.wave_host_missing'));
        (game.blocks[host.type] ??= []).push(deepCopyForgeJson(source));
        if (game.bindings && host.type !== 'LevelLayout') game.bindings.blocks[`native:${host.type}:${host.id}`] = {type: host.type, id: host.id};
    }
}
function writeWaveHost(
    project: MapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    host: MapWaveHost,
    waveIds: readonly string[],
    sourceIndices?: readonly (number | null)[]
): void {
    // An entry started by an earlier entry's fact has no native start: event rows stay as Type 0, list hosts project only the host-started entries.
    const chained = waveStepAnchors(storedWaveStarts(project, storedWaveHost(game, host), waveIds.length), waveIds.length).map(anchor => !!anchor);
    const listed = waveIds.map(id => requireWave(project, id)),
        waves = host.kind === 'event' ? listed : listed.filter((_, index) => !chained[index]);
    ownWaveHostBlock(game, data, host);
    if (host.kind === 'scan') {
        const block = blockFor(game, data, host.type, host.id);
        if (
            host.type !== 'ChainedPuzzle' ||
            !block ||
            !Number.isInteger(host.scanIndex) ||
            host.scanIndex! < 0 ||
            host.scanIndex! >= nativeObjects(block.ChainedPuzzle).length
        )
            throw Error(t('mapProject.wave_scan_missing'));
        // The vanilla puzzle-wide pair is not also started beside per-scan waves; an authored whole-alarm list keeps its own projection.
        const wholeKey = waveHostKey(storedWaveHost(game, {kind: 'chained-puzzle', type: 'ChainedPuzzle', id: host.id}));
        const whole = waveAssignments(project, game, data).find(row => waveHostKey(row.host) === wholeKey);
        if (whole?.waves.length) projectWaveHost(project, game, data, restoreWaveHost(game, whole.host), whole.waves);
        else {
            block.SurvivalWaveSettings = 0;
            block.SurvivalWavePopulation = 0;
        }
        return;
    }
    // Authored starting groups use list projection even for one points wave: a new group has no rows yet,
    // and replacing a longer list must remove its old carriers. Imported index-addressed rows still update in place.
    if (
        waves.length === 1 &&
        host.kind !== 'event' &&
        host.kind !== 'objective' &&
        host.kind !== 'reactor' &&
        waves[0].mode === 'random' &&
        (host.kind !== 'starting' || !host.effectId)
    ) {
        assignSingleWave(project, game, data, host, waves[0].id);
        return;
    }
    const block = host.kind === 'scout' ? game.level : blockFor(game, data, host.type, host.id);
    if (!block) throw Error(t('mapProject.wave_host_missing', {host: `${host.type}:${host.id}`}));
    if (host.kind === 'event') {
        const entries = collectNativeEvents(host.type, host.id, block).filter(
            entry => (host.effectId && authorGroup(entry.event) === host.effectId) || (host.path && jsonEqual(entry.path, host.path))
        );
        if (!entries.length) throw Error(t('mapProject.wave_host_missing'));
        const template = entries[0].event,
            parent = parentArray(block, entries[0].path.slice(0, -1));
        if (!parent || entries.some(entry => JSON.stringify(entry.path.slice(0, -1)) !== JSON.stringify(entries[0].path.slice(0, -1))))
            throw Error(t('mapProject.wave_host_invalid'));
        const start = Number(entries[0].path.at(-1)),
            indices = entries.map(entry => Number(entry.path.at(-1)));
        const references = eventWaveGroups(entries.map(entry => entry.event));
        if (references.some(rows => !oneWaveGroup(game, project, rows))) throw Error(t('mapProject.wave_host_invalid'));
        if (
            sourceIndices &&
            (sourceIndices.length !== waves.length ||
                sourceIndices.some(index => index !== null && (!Number.isInteger(index) || index < 0 || index >= references.length)) ||
                new Set(sourceIndices.filter(index => index !== null)).size !== sourceIndices.filter(index => index !== null).length)
        )
            throw Error(t('mapProject.wave_host_invalid'));
        const used = new Set<number>(),
            effectId = host.effectId ?? crypto.randomUUID();
        const emitted = waves.flatMap((wave, ordinal) => {
            const native = waveNativeRows(game, data, wave),
                settings = native[0]?.settings;
            const source = sourceIndices
                ? sourceIndices[ordinal]
                : references.findIndex((rows, index) => !used.has(index) && nativeNumber(nativeObject(rows[0].EnemyWaveData)?.WaveSettings) === settings);
            if (source !== null && source >= 0) used.add(source);
            const old = source !== null && source >= 0 ? references[source] : undefined;
            // Unchanged sub-waves keep every native field of their rows; a changed roster re-emits from the first row.
            if (
                sourceIndices &&
                old &&
                old.length === native.length &&
                old.every(
                    (row, index) =>
                        nativeNumber(nativeObject(row.EnemyWaveData)?.WaveSettings) === native[index].settings &&
                        nativeNumber(nativeObject(row.EnemyWaveData)?.WavePopulation) === native[index].population
                )
            )
                return old.map((row, index) => ({
                    ...deepCopyForgeJson(row),
                    Type: chained[ordinal] ? 0 : 9,
                    authorId: `fx/${effectId}/reinforcements/${ordinal}/${index}`
                }));
            const first = old?.[0] ?? template,
                delay = Math.min(...(old ?? [template]).map(row => nativeNumber(row.Delay) ?? 0));
            return native.map((row, index) => {
                const original = old?.[index] ?? first;
                return {
                    ...deepCopyForgeJson(original),
                    Type: chained[ordinal] ? 0 : 9,
                    EnemyWaveData: {
                        ...deepCopyForgeJson(nativeObject(original.EnemyWaveData) ?? {}),
                        WaveSettings: row.settings,
                        WavePopulation: row.population
                    },
                    Delay: delay + row.delay,
                    WardenIntel: index === 0 ? ((old ? first.WardenIntel : ordinal === 0 ? template.WardenIntel : 0) ?? 0) : 0,
                    authorId: `fx/${effectId}/reinforcements/${ordinal}/${index}`
                };
            });
        });
        for (const index of indices.sort((a, b) => b - a)) parent.splice(index, 1);
        parent.splice(start, 0, ...emitted);
        return;
    }
    if (host.kind === 'starting' || host.kind === 'objective' || host.kind === 'reactor') {
        const field = host.kind === 'starting' ? 'WavesOnElevatorLand' : host.kind === 'objective' ? (host.field ?? 'WavesOnActivate') : 'EnemyWaves';
        const owner = host.kind === 'reactor' ? nativeObjects(block.ReactorWaves)[host.wave ?? -1] : block;
        if (!owner) throw Error(t('mapProject.wave_host_missing'));
        const source = nativeObjects(owner[field]);
        const ownPrefix = hostRowPrefix(game, host),
            saved = waveAssignment(project, game, host);
        const selected =
            host.kind === 'starting'
                ? source.filter((row, index) =>
                      host.effectId ? nativeString(row.authorId)?.startsWith(`${startingWaveAuthorPrefix}${host.effectId}:`) : index === host.index
                  )
                : waveListNativeRows(storedWaveHost(game, host), source, !saved, !!saved);
        const first = selected[0];
        if (
            !first &&
            (host.kind === 'starting'
                ? !host.effectId
                : saved || host.effectId || host.path || (source.length > 0 && (host.kind === 'reactor' ? host.enemy : host.index) !== source.length))
        )
            throw Error(t('mapProject.wave_host_missing'));
        // A list started on an empty phase or reactor round takes the game's own default row fields.
        const template =
            first ??
            (host.kind === 'reactor'
                ? {AreaDistance: 2, SpawnTimeRel: 0, SpawnType: 0}
                : {AreaDistance: 2, SpawnDelay: host.delay ?? 0, TriggerAlarm: host.alarm === true, IntelMessage: 0});
        let ordinal = 0;
        const emitted = waves.flatMap(wave =>
            waveNativeRows(game, data, wave).map(row => ({
                ...deepCopyForgeJson(template),
                WaveSettings: row.settings,
                WavePopulation: row.population,
                ...(host.kind !== 'reactor' ? {SpawnDelay: (host.delay ?? nativeNumber(template.SpawnDelay) ?? 0) + row.delay} : {}),
                ...(host.kind === 'starting'
                    ? {TriggerAlarm: host.alarm ?? template.TriggerAlarm, authorId: `${startingWaveAuthorPrefix}${host.effectId}:${ordinal++}`}
                    : {authorId: `${ownPrefix}${ordinal++}`})
            }))
        );
        // An emptied phase or reactor list leaves no row behind; a starting group keeps one row so the schedule stays addressable.
        if (!emitted.length && host.kind === 'starting')
            emitted.push({
                ...deepCopyForgeJson(template),
                WaveSettings: 0,
                WavePopulation: 0,
                SpawnDelay: host.delay ?? nativeNumber(template.SpawnDelay) ?? 0,
                TriggerAlarm: host.alarm ?? template.TriggerAlarm,
                authorId: `${startingWaveAuthorPrefix}${host.effectId}:0`
            });
        const matches = (row: NativeBlock) => selected.includes(row);
        let placed = false;
        owner[field] = source.flatMap((row, index) => {
            if (!matches(row)) return [row];
            if (placed) return [];
            placed = true;
            return emitted;
        });
        if (!placed) owner[field] = [...nativeObjects(owner[field]), ...emitted];
        return;
    }
    // A puzzle/scout cannot natively carry a list. One wave keeps the original carrier and therefore its
    // complete native request; a longer list is handled by the scan-triggered runtime path.
    const rows = waves.flatMap(wave => waveNativeRows(game, data, wave)),
        native = rows.length === 1 ? rows[0] : undefined;
    for (const node of hostNodes(project, game, data, host)) {
        node[settingsKey(host.kind)] = native?.settings ?? 0;
        node[populationKey(host.kind)] = native?.population ?? 0;
    }
}
/** The native sub-waves one library wave compiles to, in row order: one pair for a random wave, one single-kind
 *  pair per roster row for an exact wave. They start together. */
export function waveNativeRows(
    game: NativeGameDocument,
    data: NativeGameData,
    wave: MapWave,
    allocate?: WaveBlockIdAllocator
): {settings: number; population: number; delay: number}[] {
    if (wave.mode === 'random')
        return [{settings: waveSettingsBlockId(game, wave.settings), population: requirePopulation(game, data, wave.population ?? 0), delay: 0}];
    const roster = checkedWaveRoster(wave.roster),
        members = wave.members ?? [];
    if (members.length !== roster.length) throw Error(t('mapProject.wave_members'));
    return roster.map((row, index) => ({
        settings: waveSettingsBlockId(game, members[index]),
        population: exactPopulation(game, data, row.enemy, allocate),
        delay: 0
    }));
}

/** 编辑库波次。节奏只改独占的 settings 块；名单、刷法或节奏一变，用到它的每一处按同一次投影重写。 */
export function editWave(project: MapProject, game: NativeGameDocument, data: NativeGameData, waveId: string, patch: MapWavePatch): void {
    if (Object.keys(patch).some(key => !['name', 'spawn', 'mode', 'population', 'populationFields', 'settingsFields', 'roster'].includes(key)))
        throw Error(t('mapProject.wave_mode', {mode: 'unknown'}));
    const wave = requireWave(project, waveId);
    // Resolve every user before any carrier changes: an edited roster can retire the blocks rows are found by.
    const users = waveAssignments(project, game, data)
        .filter(row => row.waves.includes(waveId))
        .map(row => {
            // A saved list whose owner is gone stays for the check to report; it does not block editing the wave.
            const host = referenceWaveHost(game, row.host);
            return {host, waves: row.waves, stored: host.kind === 'event' || !!waveAssignment(project, game, host)};
        });
    if (patch.name !== undefined) wave.name = finiteName(patch.name);
    if (patch.spawn !== undefined) {
        if (patch.spawn.kind === 'named' && !validNamedWaveSpawn(patch.spawn)) throw Error(t('mapShell.waveSpawn.namedRequired'));
        Object.assign(wave, {spawn: deepCopyForgeJson(patch.spawn)});
    }
    const detached: number[] = [],
        retired: string[] = [];
    const mode = patch.mode ?? wave.mode;
    if (mode !== 'exact' && mode !== 'random') throw Error(t('mapProject.wave_mode', {mode: String(mode)}));
    if (mode === 'exact' && (patch.population !== undefined || patch.populationFields !== undefined)) throw Error(t('mapProject.wave_mode', {mode}));
    if (mode === 'random' && patch.roster !== undefined) throw Error(t('mapProject.wave_mode', {mode}));
    if (mode !== wave.mode) {
        if (mode === 'exact') {
            if (wave.population !== undefined) detached.push(wave.population);
            delete wave.population;
            wave.mode = 'exact';
            wave.roster = checkedWaveRoster(patch.roster);
            wave.members = [];
        } else {
            retired.push(...(wave.members ?? []));
            delete wave.roster;
            delete wave.members;
            wave.mode = 'random';
            wave.population = requirePopulation(game, data, patch.population ?? defaultWavePopulationId);
        }
    } else if (patch.roster !== undefined) wave.roster = checkedWaveRoster(patch.roster);
    if (wave.mode === 'random') {
        if (patch.population !== undefined && mode === wave.mode) {
            const previous = wave.population;
            wave.population = requirePopulation(game, data, patch.population);
            if (previous !== undefined && previous !== wave.population) detached.push(previous);
        }
        if (patch.populationFields !== undefined) {
            const original = wave.population ?? 0,
                source = blockFor(game, data, 'SurvivalWavePopulation', original);
            if (!source) throw Error(t('mapProject.wave_population_missing_block', {id: original}));
            if (Object.keys(patch.populationFields).some(key => !populationRoles.includes(key as (typeof populationRoles)[number])))
                throw Error(t('mapProject.wave_population_fields'));
            for (const value of Object.values(patch.populationFields))
                if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || (value !== 0 && !blockFor(game, data, 'Enemy', value)))
                    throw Error(t('mapProject.wave_enemy_missing'));
            const owner = `block:${crypto.randomUUID()}`,
                used = new Set(Object.entries(game.blocks).flatMap(([type, rows]) => rows.map(row => `${type}:${row.persistentID}`)));
            const id = nativeBlockIdentity('SurvivalWavePopulation', owner, data, used),
                {persistentID: _id, authorId: _author, ...fields} = deepCopyForgeJson(source);
            (game.blocks.SurvivalWavePopulation ??= []).push({...fields, ...deepCopyForgeJson(patch.populationFields), persistentID: id});
            if (!game.bindings) throw Error(t('authoringMessages.englisherrors.mapDataMissing'));
            game.bindings.blocks[owner] = {type: 'SurvivalWavePopulation', id};
            wave.population = id;
            detached.push(original);
        }
    }
    requireStandard(game, data, wave);
    if (patch.settingsFields !== undefined) {
        const id = waveSettingsBlockId(game, wave.settings),
            block = game.blocks.SurvivalWaveSettings?.find(row => row.persistentID === id);
        if (!block) throw Error(t('mapProject.wave_settings_missing', {id: wave.settings}));
        Object.assign(block, deepCopyForgeJson(patch.settingsFields));
    }
    // 选了出怪点的波次不能让刷怪设置自己规定出怪位置（它会盖掉锚点）：设置块是这条波次独占的，直接关掉。
    if (patch.spawn !== undefined && wave.spawn.kind !== 'default') {
        const id = waveSettingsBlockId(game, wave.settings),
            block = game.blocks.SurvivalWaveSettings?.find(row => row.persistentID === id);
        if (!block) throw Error(t('mapProject.wave_settings_missing', {id: wave.settings}));
        block.m_overrideWaveSpawnType = false;
    }
    if (wave.mode === 'exact') {
        const before = [...(wave.members ?? [])];
        wave.members = before.slice(0, checkedWaveRoster(wave.roster).length);
        retired.push(...before.slice(wave.members.length));
        syncExactMembers(game, data, wave);
    }
    for (const user of users) {
        if (user.stored || wave.mode === 'exact') {
            if (waveHostPresent(user.host, game, data, project))
                writeHostWaves(project, game, data, user.host, user.waves, user.host.kind === 'event' ? user.waves.map((_, index) => index) : undefined);
            continue;
        }
        // An unadopted native row only changes its own pair; reading it does not turn it into an authored list.
        for (const node of hostNodes(project, game, data, user.host))
            if (nativeNumber(node[settingsKey(user.host.kind)]) === waveSettingsBlockId(game, wave.settings))
                node[populationKey(user.host.kind)] = wave.population ?? 0;
    }
    for (const owner of retired) dropSettingsBlock(game, owner);
    dropDetachedPopulations(project, game, detached);
}

/** 复制一份原版刷怪设置的节奏字段给库条目用（换节奏只换节奏，不换敌人；出怪方式覆盖照原版）。 */
export function wavePresetFields(game: NativeGameDocument, data: NativeGameData, preset: number): NativeBlock {
    const source = blockFor(game, data, 'SurvivalWaveSettings', preset);
    if (!source) throw Error(t('mapProject.wave_source_missing', {id: preset}));
    const {persistentID: _id, authorId: _author, name: _name, ...fields} = deepCopyForgeJson(source);
    return fields;
}

/** 拖动一条波次的指定出怪点（画布上的移动）：换房间或换位置。波次不是指定点出怪、房间不存在或坐标无效就返回 false。 */
export function moveWaveSpawnPoint(project: MapProject, waveId: string, roomId: string, position: readonly number[]): boolean {
    const wave = waveById(project, waveId);
    if (wave?.spawn.kind !== 'point' || !project.rooms.some(room => room.id === roomId) || position.length !== 3 || !position.every(Number.isFinite))
        return false;
    wave.spawn = {kind: 'point', roomId, position: [position[0], position[1], position[2]]};
    return true;
}

/** 删库波次：仍被引用就拒绝并交出引用列表，不静默把宿主留在一个不存在的块上。删掉库条目时同时删掉那条
 *  settings 块与它的 binding，不留一个没有归属的作者块。 */
export function deleteWave(
    project: MapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    waveId: string,
    options: {removeFromUsers?: boolean} = {}
): {deleted: boolean; references: MapWaveHost[]} {
    const wave = requireWave(project, waveId),
        references = waveReferences(project, game, waveId, data);
    if (references.length && !options.removeFromUsers) return {deleted: false, references};
    const edited = deepCopyForgeJson(project),
        draft = deepCopyForgeJson(game);
    // Resolve all users before writing any, including missing-owner repair lists. Native failure discards both copies.
    const before = referencedPopulations(draft),
        carriers = new Set(waveCarrierOwners(wave).map(owner => viewSettingsId(draft, owner)));
    const users = references
        .map(host => ({
            host,
            positional: !!host.path && ['reactor', 'objective'].includes(host.kind) && !waveAssignment(edited, draft, host),
            ids:
                host.kind === 'event'
                    ? []
                    : wavesForHost(edited, draft, data, host)
                          .map(row => row.id)
                          .filter(id => id !== waveId)
        }))
        .sort(
            (a, b) =>
                Number(b.positional) - Number(a.positional) ||
                (b.host.enemy ?? b.host.index ?? (typeof b.host.path?.at(-1) === 'number' ? Number(b.host.path.at(-1)) : 0)) -
                    (a.host.enemy ?? a.host.index ?? (typeof a.host.path?.at(-1) === 'number' ? Number(a.host.path.at(-1)) : 0))
        );
    for (const {host, ids} of users) {
        if (host.kind !== 'event') {
            writeHostWaves(edited, draft, data, host, ids);
            continue;
        }
        const block = blockFor(draft, data, host.type, host.id);
        if (!block) throw Error(t('mapProject.wave_host_missing'));
        const entries = collectNativeEvents(host.type, host.id, block).filter(entry =>
            host.effectId ? authorGroup(entry.event) === host.effectId : jsonEqual(entry.path, host.path)
        );
        const parent = entries.length ? parentArray(block, entries[0].path.slice(0, -1)) : null;
        if (!parent || entries.some(entry => JSON.stringify(entry.path.slice(0, -1)) !== JSON.stringify(entries[0].path.slice(0, -1))))
            throw Error(t('mapProject.wave_host_invalid'));
        if (eventWaveGroups(entries.map(entry => entry.event)).some(rows => !oneWaveGroup(draft, edited, rows))) throw Error(t('mapProject.wave_host_invalid'));
        // Remove just this library reference. Other rows may still be unadopted native pairs.
        const remove = new Set(
            entries.filter(entry => carriers.has(nativeNumber(nativeObject(entry.event.EnemyWaveData)?.WaveSettings))).map(entry => entry.event)
        );
        for (let index = parent.length - 1; index >= 0; index--) if (remove.has(parent[index])) parent.splice(index, 1);
    }
    edited.waves = (edited.waves ?? []).filter(row => row.id !== waveId);
    for (const zone of edited.zones) if (zone.scoutWave === waveId) delete zone.scoutWave;
    for (const room of edited.rooms) for (const enemy of room.enemySpawns) if (enemy.scoutWave === waveId) delete enemy.scoutWave;
    if (edited.scoutTypeWaves) {
        for (const [k, v] of Object.entries(edited.scoutTypeWaves)) if (v === waveId) delete edited.scoutTypeWaves[k];
        if (!Object.keys(edited.scoutTypeWaves).length) delete edited.scoutTypeWaves;
    }
    for (const owner of [wave.settings, ...(wave.members ?? [])]) dropSettingsBlock(draft, owner);
    const after = referencedPopulations(draft);
    dropDetachedPopulations(
        edited,
        draft,
        [...before].filter(id => !after.has(id))
    );
    Object.assign(project, edited);
    Object.assign(game, draft);
    return {deleted: true, references};
}

function parentArray(block: NativeBlock, path: (string | number)[]): NativeBlock[] | null {
    let current: unknown = block;
    for (const key of path) {
        if (Array.isArray(current) && typeof key === 'number') current = current[key];
        else if (current !== null && typeof current === 'object') current = (current as NativeBlock)[key];
        else return null;
    }
    return Array.isArray(current) ? (current as NativeBlock[]) : null;
}
/** Every object in the level and the project's own blocks, for row and reference scans. */
function eachNativeObject(game: NativeGameDocument, visit: (row: NativeBlock) => void): void {
    const walk = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === 'object') {
            visit(value as NativeBlock);
            Object.values(value).forEach(walk);
        }
    };
    walk(game.level);
    for (const blocks of Object.values(game.blocks)) walk(blocks);
}
/** A projection block an edit left behind is removed once no row, puzzle or points wave still names it,
 *  so a removed enemy does not stay in the exported data through it. */
function dropDetachedPopulations(project: MapProject, game: NativeGameDocument, ids: readonly number[]): void {
    if (!ids.length) return;
    const used = referencedPopulations(game);
    for (const wave of wavesOf(project)) if (wave.mode === 'random' && wave.population !== undefined) used.add(wave.population);
    const dropped = new Set(ids.filter(id => !used.has(id)));
    if (!dropped.size) return;
    game.blocks.SurvivalWavePopulation = (game.blocks.SurvivalWavePopulation ?? []).filter(block => !dropped.has(block.persistentID));
    const bindings = (game as {bindings?: NativeBindings}).bindings;
    if (bindings)
        for (const [owner, row] of Object.entries(bindings.blocks))
            if (row.type === 'SurvivalWavePopulation' && dropped.has(row.id)) delete bindings.blocks[owner];
}

export type WavePresetGroup = 'alarm' | 'error' | 'surge' | 'finite' | 'other';
/** 原版节奏预设：游戏自带的全部 SurvivalWaveSettings，按原版命名分成警报 / 错误警报 / 激增 / 有限分组 / 其他。 */
export function vanillaWavePresets(data: NativeGameData): {id: number; name: string; group: WavePresetGroup}[] {
    const group = (name: string): WavePresetGroup =>
        /^apex/i.test(name) ? 'alarm' : /trickle/i.test(name) ? 'error' : /^surge/i.test(name) ? 'surge' : /^finite/i.test(name) ? 'finite' : 'other';
    const order: WavePresetGroup[] = ['alarm', 'error', 'surge', 'finite', 'other'];
    return (data.SurvivalWaveSettings?.Blocks ?? [])
        .filter(block => block.internalEnabled !== false)
        .map(block => {
            const name = nativeString(block.name) ?? String(block.persistentID);
            return {id: block.persistentID, name, group: group(name)};
        })
        .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}

const rangeFact = (range: {min: number; max: number} | null) => (range ? (range.min === range.max ? range.min : [range.min, range.max]) : null);
/** 内容库的原版波次节奏（`wave_add` / `wave_set` 的 `preset`）：每一套原版 SurvivalWaveSettings 一条，按原版名字分组，数值是 `wavePlan`
 *  用 Baseline 五档名单预测的一组几只、隔多久、每波几组、波间停顿，以及有没有总点数（有总点数就会刷完停下）。标签 `rhythm:<分组>`、
 *  `wave:endless|finite`。 */
export function waveRhythmCatalogEntries(data: NativeGameData): {entries: CatalogEntry[]; tagNames: Map<string, CatalogText>} {
    const population = data.SurvivalWavePopulation?.Blocks.find(block => block.persistentID === defaultWavePopulationId),
        tagNames = new Map<string, CatalogText>();
    const entries = vanillaWavePresets(data).map(preset => {
        const settings = data.SurvivalWaveSettings!.Blocks.find(block => block.persistentID === preset.id)!,
            plan = wavePlan(settings, population),
            total = nativeNumber(settings.m_populationPointsTotal) ?? -1;
        tagNames.set('rhythm:' + preset.group, {
            zh: t('mapWaves.edit.presetGroup.' + preset.group, {}, 'zh'),
            en: t('mapWaves.edit.presetGroup.' + preset.group, {}, 'en')
        });
        return {
            kind: 'waveRhythms',
            id: String(preset.id),
            name: {zh: preset.name, en: preset.name},
            tags: ['rhythm:' + preset.group, total > 0 ? 'wave:finite' : 'wave:endless'],
            facts: {
                totalPoints: total > 0 ? total : null,
                pointsPerGroup: [nativeNumber(settings.m_populationPointsPerGroupStart), nativeNumber(settings.m_populationPointsPerGroupEnd)],
                pointsPerWave: [nativeNumber(settings.m_populationPointsPerWaveStart), nativeNumber(settings.m_populationPointsPerWaveEnd)],
                enemiesPerGroup: rangeFact(plan.perGroup),
                groupsPerWave: rangeFact(plan.groupsPerWave),
                secondsBetweenGroups: plan.groupPause,
                secondsBetweenWaves: rangeFact(plan.wavePause),
                secondsBeforeFirstGroup: plan.startDelay,
                eventEnemies: plan.event ? rangeFact(plan.event.enemies) : null,
                estimatedWith: 'population ' + defaultWavePopulationId + ' (Baseline)'
            },
            use: 'wave_add / wave_set preset (a random wave copies this timing)'
        };
    });
    return {entries, tagNames};
}

/** 内容库的原版五档名单（随机波次的 `population`）：每档刷哪只敌人（EnemyID 与名字）。标签 `family:<家族>` 是它会刷的敌人家族。 */
export function wavePopulationCatalogEntries(data: NativeGameData, enemyName: (enemyId: number) => {zh: string; en: string; family?: string}): CatalogEntry[] {
    return (data.SurvivalWavePopulation?.Blocks ?? [])
        .filter(block => block.internalEnabled !== false)
        .map(block => {
            const roles = populationRoles.flatMap(role => {
                const enemy = nativeNumber(block[role]);
                return enemy ? [{role: role.slice('WaveRole'.length), enemy, ...enemyName(enemy)}] : [];
            });
            const name = nativeString(block.name) ?? String(block.persistentID);
            return {
                kind: 'wavePopulations',
                id: String(block.persistentID),
                name: {zh: name, en: name},
                tags: [...new Set(roles.flatMap(row => (row.family ? ['family:' + row.family] : [])))],
                facts: {tiers: roles.map(row => ({tier: row.role, enemyId: row.enemy, name: {zh: row.zh, en: row.en}}))},
                use: 'wave_add / wave_set population (random waves)'
            };
        });
}

/** 优先级 2：设置或清除某一区域内触手的默认波次。 */
export function setZoneScoutWave(project: MapProject, zoneId: string, waveId: string | null): void {
    const zone = project.zones.find(row => row.id === zoneId);
    if (!zone) throw Error('zone_missing');
    if (!waveId) delete zone.scoutWave;
    else {
        requireWave(project, waveId);
        zone.scoutWave = waveId;
    }
}

/** 优先级 3：按触手敌种设置或清除波次覆盖（键为原版 enemyId 十进制串或作者敌人块 id）。 */
export function setScoutTypeWave(project: MapProject, enemyTypeKey: string, waveId: string | null): void {
    if (!enemyTypeKey) throw Error('scout_enemy_type_empty');
    if (!waveId) {
        if (!project.scoutTypeWaves) return;
        delete project.scoutTypeWaves[enemyTypeKey];
        if (!Object.keys(project.scoutTypeWaves).length) delete project.scoutTypeWaves;
        return;
    }
    requireWave(project, waveId);
    project.scoutTypeWaves ??= {};
    project.scoutTypeWaves[enemyTypeKey] = waveId;
}
