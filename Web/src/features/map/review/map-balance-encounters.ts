import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {collectNativeEvents} from '../../../forge/map/map-native-event-index.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {objectiveLayerKeys} from '../../../forge/map/map-native-objective-context.ts';
import {isObjectiveLocation, objectiveKey, planObjectives} from '../../../forge/map/map-objective-zones.ts';
import {bloodDoorOf} from '../../../forge/map/map-blood-door.ts';
import {enemyAmount, enemyGroupCount, spawnEnemyGroups} from '../../../forge/map/zone-enemy-estimate.ts';
import {scanSeconds} from '../../../forge/map/map-scan-preview.ts';
import {viewSettingsId} from '../../../forge/map/map-waves.ts';
import {waveEnemiesPerMinute, waveEnemiesWithin, wavePlan, type Range} from '../../../forge/survival-wave.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {projectExpeditionBlock} from '../../../forge/map/map-spawn-lists.ts';

/** 平衡里固定和随机敌人以外的刷怪：原版敌群投放行、血门、反应堆、各种警报与波次。全部从游戏真源数据读
 *  （EnemyGroup、EnemyPopulation、SurvivalWaveSettings / Population、扫描预设的速度表），算法用共用的
 *  `zone-enemy-estimate.ts`（区域敌群与敌群只数）和 `survival-wave.ts`（生存波）。
 *
 *  数量确定的进账本：敌群行与血门按敌群预算，反应堆按波次总点数，精确名单的波次按作者写的只数。
 *  按时间或人口点数持续刷的只给估算，不进「够不够」的判定：扫描警报按站着扫完所需的时间，有总点数的
 *  波次按总点数，不停刷的（无限警报）只给每分钟大约几只。 */

export type BalanceAlarmKind = 'scan' | 'endless' | 'bloodDoor' | 'reactor' | 'other';
export type BalanceAlarmBasis = 'exact' | 'points' | 'groups' | 'scanTime' | 'perMinute' | 'unknown';
export interface BalanceAlarm {
    kind: BalanceAlarmKind;
    /** 扫描警报的级数：这套扫描有几轮。 */
    level: number | null;
    zoneId: string | null;
    /** 数量确定、算进了弹药账本与判定。 */
    counted: boolean;
    basis: BalanceAlarmBasis;
    enemies: Range | null;
    perMinute: Range | null;
    /** 估算用的扫描时长（秒）。 */
    seconds: number | null;
}
/** 算进账本的敌人来源；`random`、`fixed` 是区域里的随机与定点敌人。 */
export type BalanceEnemySource = 'random' | 'fixed' | 'groups' | 'bloodDoor' | 'reactor' | 'waves';
export interface BalanceEncounterEnemy {
    zoneId: string | null;
    source: Exclude<BalanceEnemySource, 'random' | 'fixed'>;
    typeId: number;
    min: number;
    max: number;
}

interface WaveUse {
    kind: Exclude<BalanceAlarmKind, 'bloodDoor' | 'endless'>;
    zoneId: string | null;
    settings: number;
    population: number;
    spawnDelay: number;
    /** 扫描警报：触发它的那套扫描。 */
    scan?: NativeDataBlock;
}

export function collectBalanceEncounters(
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    players: number,
    missing: string[]
): {alarms: BalanceAlarm[]; enemies: BalanceEncounterEnemy[]} {
    const alarms: BalanceAlarm[] = [],
        enemies: BalanceEncounterEnemy[] = [];
    // 人口表与每区人口预算和结构图读同一处（本关引用，否则来源关卡，否则原版 1 号）。
    const roles = nativeObjects(projectExpeditionBlock(project, data, 'EnemyPopulation')?.RoleDatas),
        groups = [...new Map([...(data.EnemyGroup?.Blocks ?? []), ...(game.blocks.EnemyGroup ?? [])].map(group => [group.persistentID, group])).values()];
    const perZone = nativeNumber(projectExpeditionBlock(project, data, 'ExpeditionBalance')?.EnemyPopulationPerZone);
    const add = (zoneId: string | null, source: BalanceEncounterEnemy['source'], mix: ReadonlyMap<number, number>, range: Range) => {
        for (const [typeId, share] of mix) enemies.push({zoneId, source, typeId, min: range.min * share, max: range.max * share});
    };
    const layouts = new Set(game.editingModuleLayouts ?? []),
        viewLayouts = (game.blocks.LevelLayout ?? []).filter(layout => layouts.has(layout.persistentID));
    const viewZones = viewLayouts.flatMap(layout => nativeObjects(layout.Zones));
    const zoneName = (id: string) => zoneTitle(project, id);

    // 原版敌群投放行：只数用结构图同一个估算，构成按匹配敌群的相对权重平均。
    for (const zone of viewZones) {
        const zoneId = nativeString(zone.authorId);
        if (!zoneId) continue;
        nativeObjects(zone.EnemySpawningInZone).forEach((spawn, index) => {
            if (spawn.Distribution === 0) return;
            let matched: NativeDataBlock[] = [],
                amount;
            try {
                matched = spawnEnemyGroups(spawn, groups) as NativeDataBlock[];
                amount = perZone === undefined ? null : enemyAmount(spawn, matched, roles, perZone);
            } catch {
                amount = null;
            }
            if (!amount || amount.kind !== 'estimate') {
                missing.push(t('mapBalanceUi.helper.groupRowUnknown', {zone: zoneName(zoneId), n: index + 1}));
                return;
            }
            const mix = new Map<number, number>();
            let weight = 0;
            for (const group of matched) {
                const counted = enemyGroupCount(group, roles),
                    relative = Number(group.RelativeWeight);
                if ('problem' in counted) continue;
                weight += relative;
                for (const [enemy, share] of counted.mix) mix.set(enemy, (mix.get(enemy) ?? 0) + share * relative);
            }
            for (const [enemy, share] of mix) mix.set(enemy, share / weight);
            if (amount.max > 0) add(zoneId, 'groups', mix, amount);
        });
        // 血门：门前一组，门后那一组按次数重复。
        const door = bloodDoorOf(zone);
        if (door.enabled) {
            const total = {min: 0, max: 0};
            let known = true;
            for (const [id, times] of [
                [door.front, 1],
                [door.area?.group ?? null, door.area?.count ?? 0]
            ] as const) {
                if (id === null || !times) continue;
                const block = blockFor(game, data, 'EnemyGroup', id),
                    counted = block ? enemyGroupCount(block, roles) : null;
                if (!counted || 'problem' in counted) {
                    known = false;
                    continue;
                }
                const range = {min: counted.min * times, max: counted.max * times};
                add(zoneId, 'bloodDoor', counted.mix, range);
                total.min += range.min;
                total.max += range.max;
            }
            alarms.push({
                kind: 'bloodDoor',
                level: null,
                zoneId,
                counted: known,
                basis: known ? 'groups' : 'unknown',
                enemies: known ? total : null,
                perMinute: null,
                seconds: null
            });
        }
    }

    // 波次：扫描警报、区域事件、目标（反应堆、目标波次与目标事件）。
    const uses: WaveUse[] = [];
    const scanUse = (id: number | undefined, zoneId: string | null) => {
        const scan = id ? blockFor(game, data, 'ChainedPuzzle', id) : undefined;
        if (!scan || scan.TriggerAlarmOnActivate !== true) return;
        uses.push({
            kind: 'scan',
            zoneId,
            settings: nativeNumber(scan.SurvivalWaveSettings) ?? 0,
            population: nativeNumber(scan.SurvivalWavePopulation) ?? 0,
            spawnDelay: 0,
            scan
        });
    };
    const eventUse = (event: NativeBlock, zoneId: string | null) => {
        const wave = nativeObject(event.EnemyWaveData);
        if (nativeNumber(event.Type) !== 9 || !nativeNumber(wave?.WaveSettings)) return;
        uses.push({
            kind: 'other',
            zoneId,
            settings: nativeNumber(wave!.WaveSettings)!,
            population: nativeNumber(wave!.WavePopulation) ?? 0,
            spawnDelay: nativeNumber(wave!.SpawnDelay) ?? 0
        });
    };
    for (const zone of viewZones) {
        const zoneId = nativeString(zone.authorId) ?? null;
        scanUse(nativeNumber(zone.ChainedPuzzleToEnter), zoneId);
        for (const row of nativeObjects(zone.WorldEventChainedPuzzleDatas)) scanUse(nativeNumber(row.ChainedPuzzle), zoneId);
    }
    for (const layout of viewLayouts)
        for (const entry of collectNativeEvents('LevelLayout', layout.persistentID, layout)) eventUse(entry.event, entry.zoneId ?? null);
    const objectiveZones = new Map(
        planObjectives(project).map(row => [row.key, row.zones.find(zone => isObjectiveLocation(zone.role))?.zoneId ?? row.zoneIds[0] ?? null])
    );
    for (const layer of [0, 1, 2] as const) {
        if (layer === 1 && !game.level.SecondaryLayerEnabled) continue;
        if (layer === 2 && !game.level.ThirdLayerEnabled) continue;
        const layerData = nativeObject(game.level[objectiveLayerKeys[layer]]);
        const references = [
            {key: objectiveKey({layer}), reference: nativeObject(layerData?.ObjectiveData)},
            ...nativeObjects(layerData?.ChainedObjectiveData).map(entry => ({
                key: objectiveKey({layer, chainId: nativeString(entry.authorId) ?? ''}),
                reference: entry
            }))
        ];
        for (const {key, reference} of references) {
            const id = nativeNumber(reference?.DataBlockId),
                objective = id ? blockFor(game, data, 'WardenObjective', id) : undefined;
            if (!objective) continue;
            const zoneId = objectiveZones.get(key) ?? null;
            for (const wave of nativeObjects(objective.ReactorWaves))
                for (const row of nativeObjects(wave.EnemyWaves))
                    if (nativeNumber(row.WaveSettings))
                        uses.push({
                            kind: 'reactor',
                            zoneId,
                            settings: nativeNumber(row.WaveSettings)!,
                            population: nativeNumber(row.WavePopulation) ?? 0,
                            spawnDelay: 0
                        });
            for (const [field, value] of Object.entries(objective)) {
                if (field === 'ReactorWaves') continue;
                if (/^ChainedPuzzle/.test(field)) scanUse(nativeNumber(value), zoneId);
                else
                    for (const row of nativeObjects(value))
                        if (nativeNumber(row.WaveSettings))
                            uses.push({
                                kind: 'other',
                                zoneId,
                                settings: nativeNumber(row.WaveSettings)!,
                                population: nativeNumber(row.WavePopulation) ?? 0,
                                spawnDelay: nativeNumber(row.SpawnDelay) ?? 0
                            });
            }
            for (const entry of collectNativeEvents('WardenObjective', id!, objective)) eventUse(entry.event, zoneId);
        }
    }

    // 精确名单的波次：作者写的只数就是游戏里的只数。
    const exact = new Set<number>();
    for (const wave of project.waves ?? [])
        if (wave.mode === 'exact')
            (wave.members ?? []).forEach((owner, index) => {
                const id = viewSettingsId(game, owner);
                if (id !== undefined && !wave.roster?.[index]?.endless) exact.add(id);
            });
    for (const use of uses) {
        const settings = blockFor(game, data, 'SurvivalWaveSettings', use.settings),
            wavePopulation = blockFor(game, data, 'SurvivalWavePopulation', use.population);
        const level = use.scan ? nativeObjects(use.scan.ChainedPuzzle).length : null;
        if (!settings) {
            alarms.push({kind: use.kind, level, zoneId: use.zoneId, counted: false, basis: 'unknown', enemies: null, perMinute: null, seconds: null});
            continue;
        }
        const plan = wavePlan(settings, wavePopulation, use.spawnDelay),
            perMinute = waveEnemiesPerMinute(plan);
        const counted = !!plan.event && (use.kind === 'reactor' || exact.has(use.settings));
        if (counted) {
            const mix = new Map<number, number>();
            for (const role of plan.roles) mix.set(role.enemy, (mix.get(role.enemy) ?? 0) + 1 / plan.roles.length);
            add(use.zoneId, use.kind === 'reactor' ? 'reactor' : 'waves', mix, plan.event!.enemies);
        }
        const base = {level, zoneId: use.zoneId, counted, perMinute, seconds: null};
        if (plan.event) alarms.push({...base, kind: use.kind, basis: exact.has(use.settings) ? 'exact' : 'points', enemies: plan.event.enemies});
        else if (use.scan && use.scan.DisableSurvivalWaveOnComplete === true) {
            // 扫完就停：按站着扫完所需的时间里能刷出的组数估。
            const seconds = scanSeconds(use.scan, players),
                enemies = seconds === null ? null : waveEnemiesWithin(plan, seconds);
            alarms.push({...base, kind: 'scan', basis: enemies ? 'scanTime' : 'unknown', enemies, seconds});
        }
        // 一直刷：只给每分钟只数；反应堆的波次仍归反应堆一类。
        else alarms.push({...base, kind: use.kind === 'reactor' ? 'reactor' : 'endless', basis: perMinute ? 'perMinute' : 'unknown', enemies: null});
    }
    return {alarms, enemies};
}
