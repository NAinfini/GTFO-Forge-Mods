/** 出怪锚点文档（合同 §4.2.10）：每个 `spawn.kind !== 'default'` 的库波次写一行 `forge/wave-anchors.forge`，
 *  形状照模组 `WaveAnchorDocument.cs` 的 `TryParse`：
 *
 *  - 根 `{schemaVersion: "1.0.0", anchors: [...]}`；
 *  - 行 `{settingsId, level, kind, zone?, area?, point?}`，`level` 与定点文档同一种 `<rundown>:<tier>:<index>`；
 *  - `settingsId` 是**导出重编号之后**写进包的 settings 块 id（`nativeExportNumbering` 的结果），不是编辑期 id；
 *  - `zone` 是关卡自己的三元定位（`nativeZoneCoordinates`，与区域地址、房间定位符同一处）；
 *  - `area` 是 `{roomId,areaId}`，精确引用作者房间中的区块；原生字母不是稳定身份；
 *  - `point` 是房间定位符 + 预制体根 Unity 局部点，与定点敌人导出同一换算。
 *
 *  解析不出、settings id 不在 1–65535、同一关卡同一 settingsId 两行都是导出错误（作者级文案）。
 *  Reactor 波次行的 `SpawnType` 只能是 0 / 1（其它值原版不刷），也在这里挡住。 */
import {formatVersion} from '../forge-version.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {nativeDependencies, walkReferences} from './map-native-references.ts';
import {blockFor} from './map-native-lookup.ts';
import {zoneTitle} from './map-zone-alias.ts';
import type {JsonValue} from '../contracts.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import type {NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {nativeZoneCoordinates} from './map-native-authoring.ts';
import {viewSettingsId, waveCarrierOwners} from './map-waves.ts';
import type {MapWaveResource} from './map-wave-resources.ts';
import {placementRoomFacts} from './map-validation-placement.ts';
import {zoneOrder} from './map-zone-tree.ts';
import {placementRoomLocatable, type PlacementRoom} from './map-room-locators.ts';
import type {RuntimeRoomLocator} from './map-balance-report.ts';
import type {MapProject, MapWave, MapWaveSpawn, NativeBlock} from './map-types.ts';
import {authoredWaveAreas, validNamedWaveSpawn} from './map-wave-spawn.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isFiniteNumber} from '../json.ts';

export const mapWaveAnchorDocumentPath = mapPluginFolder + '/forge/wave-anchors.forge';
/** 波对象只存 16 位 settings id：文档里的 `settingsId` 必须落在这个窗口里。 */
const mapWaveAnchorSettingsLimit = 65_535;

/** 一关写锚点要读到的全部事实：关卡槽位、能换算位姿的房间、工程、编译出的原生文档，以及这一关自己的
 *  导出重编号（`nativeExportNumbering(data).forLevel(game).ids`）。编号按关卡取，不能在关卡之间共用一张表：
 *  同一个视图编号在两关会导出成不同的数。 */
interface WaveAnchorLevel {
    id: string;
    reference: string;
    rooms: ReadonlyMap<string, PlacementRoom>;
    project: MapProject;
    game: NativeGameDocument;
    data: NativeGameData;
    exportedIds: ReadonlyMap<string, number>;
    /** 导出为每个宿主复制 settings 后，锚点直接跟随这份来源映射；不再校验已退出依赖闭包的旧块。 */
    waveOrigins?: readonly Pick<MapWaveResource, 'settingsOwner' | 'cloneOwner'>[];
}

interface WaveAnchorPackageRow {
    settingsId: number;
    level: string;
    kind: 'zone' | 'area' | 'point' | 'named';
    name?: string;
    zone?: {dimension: number; layer: number; localIndex: number};
    area?: {roomId: string; areaId: string};
    point?: {locator: RuntimeRoomLocator; p_u: number[]};
}
interface WaveAnchorPackageDocument {
    schemaVersion: string;
    anchors: WaveAnchorPackageRow[];
}

const vector3 = (value: unknown): value is [number, number, number] =>
    Array.isArray(value) && value.length === 3 && value.every(entry => isFiniteNumber(entry));
/** 导出 id：编辑期 id 经包级重编号换算；不在映射里就原样（原版 / 未改动块）。 */
const exportedNativeId = (exportedIds: ReadonlyMap<string, number>, type: string, id: number): number => exportedIds.get(`${type}:${id}`) ?? id;

/** 作者名称与实际导出字段一起返回；不翻译、不修改输入，检查面板与导出共用这条编号闸门。 */
interface WaveAnchorSettingsProblem {
    waveId: string;
    waveName: string;
    field: 'settingsId';
    code: 'missing' | 'out-of-range';
    value: number | undefined;
    minimum: 1;
    maximum: number;
}
type AnchorSettingsLevel = Pick<WaveAnchorLevel, 'project' | 'game' | 'exportedIds' | 'waveOrigins'>;
/** 一条波次的每个承载块各写一行锚点：精确名单每个成员一块，随机波次就是波次自己的那一块。 */
function anchorSettingsOwners(level: AnchorSettingsLevel, wave: MapWave): (string | undefined)[] {
    const carriers = waveCarrierOwners(wave);
    if (level.waveOrigins === undefined) return carriers;
    const origins = level.waveOrigins.filter(origin => origin.settingsOwner !== undefined && carriers.includes(origin.settingsOwner));
    const owners = origins.flatMap(origin => (origin.cloneOwner === undefined ? [] : [origin.cloneOwner]));
    // 检查阶段的来源还没经导出准备、没有复制：直接核对波次自己的承载块。
    if (origins.length && !owners.length) return carriers;
    for (const carrier of carriers) {
        const source = viewSettingsId(level.game, carrier);
        if (source !== undefined && level.exportedIds.has(`SurvivalWaveSettings:${source}`)) owners.push(carrier);
    }
    return [...new Set(owners)];
}
function exportedAnchorSettingsId(level: AnchorSettingsLevel, owner: string | undefined): number | undefined {
    const view = owner === undefined ? undefined : viewSettingsId(level.game, owner);
    return view === undefined ? undefined : exportedNativeId(level.exportedIds, 'SurvivalWaveSettings', view);
}
export function waveAnchorSettingsProblems(level: AnchorSettingsLevel): WaveAnchorSettingsProblem[] {
    return (level.project.waves ?? [])
        .filter(wave => wave.spawn.kind !== 'default')
        .flatMap(wave =>
            anchorSettingsOwners(level, wave).flatMap(owner => {
                const value = exportedAnchorSettingsId(level, owner);
                return value !== undefined && Number.isSafeInteger(value) && value >= 1 && value <= mapWaveAnchorSettingsLimit
                    ? []
                    : [
                          {
                              waveId: wave.id,
                              waveName: wave.name,
                              field: 'settingsId' as const,
                              code: value === undefined ? ('missing' as const) : ('out-of-range' as const),
                              value,
                              minimum: 1 as const,
                              maximum: mapWaveAnchorSettingsLimit
                          }
                      ];
            })
        );
}

/** 出怪点所在房间在游戏里定位不到的波次（起始电梯、没接好的房间）：导出写锚点时会因 `wave_anchor_point_room` 停下，
 *  检查面板与波次清单提前按波次标出来。区域、区块与坐标本身不合法时工程校验已经拒绝保存，不在这里重复。 */
export function unlocatableSpawnRooms(project: MapProject): {wave: MapWave; roomId: string}[] {
    const facts = new Map(placementRoomFacts(project).map(room => [room.id, room]));
    return (project.waves ?? []).flatMap(wave =>
        wave.spawn.kind === 'point' && !placementRoomLocatable(facts.get(wave.spawn.roomId)) ? [{wave, roomId: wave.spawn.roomId}] : []
    );
}

/** 每个库波次（`spawn.kind !== 'default'`）一行。同一关卡里 settingsId 唯一；解析不出即整次导出停下。
 *  `wave.settings` 是作者块 id：先经 `game.bindings.blocks` 换成视图编号，再经这一关的 `exportedIds` 换成包内编号。 */
export function waveAnchorDocument(levels: readonly WaveAnchorLevel[]): WaveAnchorPackageDocument {
    const anchors: WaveAnchorPackageRow[] = [];
    for (const level of levels) {
        const problem = waveAnchorSettingsProblems(level)[0];
        if (problem?.code === 'missing')
            throw Error(t('mapProject.wave_anchor_settings_missing', {level: level.project.name || level.id, wave: problem.waveName}));
        if (problem)
            throw Error(
                t('mapProject.wave_anchor_settings_id', {
                    level: level.project.name || level.id,
                    wave: problem.waveName,
                    settings: String(problem.value ?? ''),
                    minimum: problem.minimum,
                    maximum: problem.maximum
                })
            );
        const coordinates = nativeZoneCoordinates(level.project, {moduleOrder: zoneOrder(level.project)});
        const seen = new Set<number>();
        for (const [index, wave] of (level.project.waves ?? []).entries()) {
            const spawn = wave.spawn;
            if (spawn.kind === 'default') continue;
            for (const owner of anchorSettingsOwners(level, wave)) {
                const settingsId = anchorSettingsId(level, wave.name, owner);
                if (seen.has(settingsId)) throw Error(t('mapProject.wave_anchor_duplicate', {level: level.project.name || level.id, settings: settingsId}));
                seen.add(settingsId);
                anchors.push(waveAnchorRow(level, `waves[${index}]`, wave.name, settingsId, spawn, coordinates));
            }
        }
        for (const problem of reactorSpawnTypeProblems(level)) throw Error(problem);
    }
    return {schemaVersion: formatVersion, anchors};
}

/** 锚点行的 settings 编号：作者块 id → 编译视图编号 → 这一关的导出重编号。块解析不到、编号不在 16 位窗口内、
 *  或 settings 块写着 `m_overrideWaveSpawnType: true`（会覆盖锚点传入的出怪类型）都是作者级导出错误。 */
function anchorSettingsId(level: WaveAnchorLevel, waveId: string, authorId: string | undefined): number {
    const viewId = authorId === undefined ? undefined : viewSettingsId(level.game, authorId),
        block = viewId === undefined ? undefined : level.game.blocks.SurvivalWaveSettings?.find(row => row.persistentID === viewId);
    if (viewId === undefined || !block)
        throw Error(t('mapProject.wave_anchor_settings_missing', {level: level.project.name || level.id, wave: waveId, settings: String(authorId ?? '')}));
    if (block.m_overrideWaveSpawnType !== false)
        throw Error(t('mapProject.wave_anchor_override_spawn_type', {level: level.project.name || level.id, wave: waveId, settings: viewId}));
    const settingsId = exportedNativeId(level.exportedIds, 'SurvivalWaveSettings', viewId);
    return settingsId;
}

function waveAnchorRow(
    level: WaveAnchorLevel,
    path: string,
    waveId: string,
    settingsId: number,
    spawn: Exclude<MapWaveSpawn, {kind: 'default'}>,
    coordinates: Map<string, {dimension: number; layer: number; localIndex: number}>
): WaveAnchorPackageRow {
    if (spawn.kind === 'named') {
        if (!validNamedWaveSpawn(spawn)) throw Error(t('mapShell.waveSpawn.namedRequired'));
        return {settingsId, level: level.reference, kind: 'named', name: spawn.name};
    }
    const zoneOf = (zoneId: string | undefined): {dimension: number; layer: number; localIndex: number} => {
        const row = zoneId === undefined ? undefined : coordinates.get(zoneId);
        if (!row) throw Error(t('mapProject.wave_anchor_zone', {level: level.project.name || level.id, wave: waveId, path, zone: String(zoneId ?? '')}));
        return {dimension: row.dimension, layer: row.layer, localIndex: row.localIndex};
    };
    if (spawn.kind === 'zone') return {settingsId, level: level.reference, kind: 'zone', zone: zoneOf(spawn.zoneId)};
    if (spawn.kind === 'area') {
        const room = level.project.rooms.find(row => row.id === spawn.roomId);
        if (!room || !authoredWaveAreas(level.project, room.id).some(area => area.id === spawn.areaId))
            throw Error(t('mapProject.wave_anchor_area', {level: level.project.name || level.id, wave: waveId, path}));
        const generated = level.game.rules?.generation?.plan,
            planned = generated?.rooms.find(row => row.id === room.id);
        if (!generated || !planned || !generated.resources[planned.resource].descriptor.areas.some(area => area.id === spawn.areaId))
            throw Error(t('mapProject.wave_anchor_area', {level: level.project.name || level.id, wave: waveId, path}));
        return {settingsId, level: level.reference, kind: 'area', zone: zoneOf(room.zoneId), area: {roomId: room.id, areaId: spawn.areaId}};
    }
    if (!vector3(spawn.position)) throw Error(t('mapProject.wave_anchor_point', {level: level.project.name || level.id, wave: waveId, path}));
    const pose = level.rooms.get(spawn.roomId);
    if (!pose) throw Error(t('mapProject.wave_anchor_point_room', {level: level.project.name || level.id, wave: waveId, path, room: spawn.roomId}));
    const zone = {dimension: pose.locator.dimension, layer: pose.locator.layer, localIndex: pose.locator.localIndex};
    return {
        settingsId,
        level: level.reference,
        kind: 'point',
        zone,
        point: {locator: structuredClone(pose.locator), p_u: [...spawn.position] as [number, number, number]}
    };
}

/** Reactor 每一波敌人行的 `SpawnType`（合同 §4.2.10）：0 = 离反应堆最近且玩家不在中间，1 = 电梯 Zone。
 *  其它值原版不刷，导出前必须挡住，运行时拒绝只能如实报告「该波未刷出」。 */
function reactorSpawnTypeProblems(level: Pick<WaveAnchorLevel, 'project' | 'game' | 'data'>): string[] {
    const problems: string[] = [];
    const seen = new Set<string>();
    const inspect = (type: string, block: NativeBlock): void => {
        if (type !== 'WardenObjective') return;
        const id = nativeNumber(block.persistentID);
        if (id === undefined) return;
        const token = `${type}:${id}`;
        if (seen.has(token)) return;
        seen.add(token);
        for (const [waveIndex, row] of nativeObjects(block.ReactorWaves).entries())
            for (const [enemyIndex, enemy] of nativeObjects(row.EnemyWaves).entries()) {
                const spawnType = nativeNumber(enemy.SpawnType);
                if (spawnType === 0 || spawnType === 1) continue;
                problems.push(
                    t('mapProject.reactor_spawn_type', {
                        level: level.project.name || 'level',
                        objective: id,
                        wave: waveIndex,
                        enemy: enemyIndex,
                        value: String(spawnType)
                    })
                );
            }
    };
    for (const block of level.game.blocks.WardenObjective ?? []) inspect('WardenObjective', block);
    for (const {type, block} of nativeDependencies(level.game, level.data).blocks) inspect(type, block);
    return problems;
}

/** Only an actual native spawn-point request aimed at a wholly authored zone needs this advisory.
 * Settings override the caller's type in SurvivalWave.OnSpawn; other selected types stay silent.
 * Reads the existing reference closure and compiled zone addresses, without inventing spawn markers. */
export function waveSpawnWarnings(
    level: Pick<WaveAnchorLevel, 'project' | 'game' | 'data' | 'waveOrigins'>,
    language?: string
): {id: string; zoneId: string; text: string}[] {
    const {project, game, data} = level,
        rooms = placementRoomFacts(project);
    const builtZones = new Set(
        project.zones
            .filter(zone => {
                const members = rooms.filter(room => room.zoneId === zone.id);
                return (
                    members.length > 0 &&
                    members.every(
                        room =>
                            room.reference &&
                            project.roomLibrary?.rooms.some(
                                record =>
                                    record.reference.id === room.reference!.id &&
                                    record.reference.revision === room.reference!.revision &&
                                    !!record.document.build
                            )
                    )
                );
            })
            .map(zone => zone.id)
    );
    if (!builtZones.size) return [];
    const coordinates = new Map(
        Object.entries(game.bindings?.zones ?? {}).flatMap(([id, zone]) => {
            const layout = game.bindings?.layouts[zone.layoutId];
            return layout ? [[[layout.dimension, layout.layer, zone.index].join(':'), id] as const] : [];
        })
    );
    const warnings = new Map<string, {id: string; zoneId: string; text: string}>();
    const inspect = (type: string, block: NativeBlock) =>
        walkReferences(block, type, (target, id, parent, _key, path) => {
            if (target !== 'SurvivalWaveSettings') return;
            const settings = blockFor(game, data, target, id);
            if (!settings) return;
            const row = Array.isArray(parent) ? undefined : parent;
            const owner = Object.entries(game.bindings?.blocks ?? {}).find(([, row]) => row.type === target && row.id === id)?.[0];
            const sourceOwner = owner === undefined ? undefined : (level.waveOrigins?.find(row => row.cloneOwner === owner)?.settingsOwner ?? owner);
            const wave = project.waves?.find(wave => sourceOwner !== undefined && waveCarrierOwners(wave).includes(sourceOwner));
            if (wave?.spawn.kind === 'named') return;
            const selected = wave?.spawn;
            const callerType =
                selected && selected.kind !== 'default' ? (selected.kind === 'zone' ? 2 : selected.kind === 'area' ? 3 : 4) : nativeNumber(row?.SpawnType);
            const spawnType = settings.m_overrideWaveSpawnType === true ? nativeNumber(settings.m_survivalWaveSpawnType) : callerType;
            if (spawnType !== 5) return;
            if (typeof row?.WorldEventObjectFilterSpawnPoint === 'string' && row.WorldEventObjectFilterSpawnPoint.length) return;
            let zoneId =
                selected?.kind === 'zone'
                    ? selected.zoneId
                    : selected?.kind === 'area' || selected?.kind === 'point'
                      ? project.rooms.find(room => room.id === selected.roomId)?.zoneId
                      : undefined;
            let node: JsonValue = block;
            for (const key of path) {
                const object = nativeObject(node);
                if (object) {
                    if (typeof object.WorldEventObjectFilterSpawnPoint === 'string' && object.WorldEventObjectFilterSpawnPoint.length) return;
                    if (typeof object.authorId === 'string' && project.zones.some(zone => zone.id === object.authorId)) zoneId = object.authorId;
                    if (nativeNumber(object.Layer) !== undefined && nativeNumber(object.LocalIndex) !== undefined)
                        zoneId = coordinates.get([nativeNumber(object.DimensionIndex) ?? 0, object.Layer, object.LocalIndex].join(':'));
                }
                node = (node as Record<string, JsonValue>)[key];
            }
            if (!zoneId || !builtZones.has(zoneId)) return;
            const key = (wave?.id ?? id) + ':' + zoneId;
            warnings.set(key, {
                id: key,
                zoneId,
                text: t('mapProject.wave_spawn_points_missing', {wave: wave?.name ?? String(settings.name ?? ''), zone: zoneTitle(project, zoneId)}, language)
            });
        });
    inspect('Rundown', game.level);
    for (const entry of nativeDependencies(game, data).blocks) inspect(entry.type, entry.block);
    return [...warnings.values()];
}
