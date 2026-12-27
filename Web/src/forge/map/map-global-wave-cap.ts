import {t} from '../../shared/i18n/i18n.ts';
import {defineDataResource} from '../lib/data-resource.ts';
const referenceResource = defineDataResource(
    'data/catalogs/enemy-birth-reference.json',
    value => value as {costSuppliers: {costs: {enemyType: number; cost: number}[]}[]}
);
import {vanillaEnemySpawnCost} from '../enemy/enemy-spawning.ts';
import {isRecord, isFiniteNumber} from '../json.ts';
import {authoredEnemyBlock, authoredEnemyReference, budgetEnemyTarget, budgetRuleType} from './map-enemy-mounts.ts';
import {nativeBlockIdentity} from './map-native-identity.ts';
import {systemValue} from './map-system-objects.ts';
import type {MapProject} from './map-types.ts';
import type {NativeGameData} from './map-native-types.ts';

/** 同屏点数只作平衡提醒；人口表的选组预算不是单只敌人的同屏点数。 */
export function globalWaveCapWarnings(project: MapProject, language?: string, data?: NativeGameData): {code: string; objectId: string; text: string}[] {
    const waves = project.systemObjects?.filter(row => row.kind === 'global-wave') ?? [];
    if (!waves.length) return [];
    let cost = 0;
    const add = (value: unknown) => {
        if (isFiniteNumber(value) && value >= 0) cost = Math.max(cost, value);
    };
    const enemy = (value: unknown) => {
        const ref = authoredEnemyReference(value),
            block = ref ? authoredEnemyBlock(project, ref.id) : undefined;
        if (ref) {
            const tuning = block?.profile?.blocks['forge.enemySpawn'];
            if (isRecord(tuning) && Object.hasOwn(tuning, 'CostTowardsCap')) {
                add(tuning.CostTowardsCap);
                return;
            }
            const native = referenceResource.get().costSuppliers.map(row => row.costs.find(cost => cost.enemyType === block?.fields.EnemyType)?.cost);
            if (native.every(cost => cost === native[0])) add(native[0]);
        } else if (typeof value === 'string' || typeof value === 'number') {
            add(vanillaEnemySpawnCost(Number(value)));
        }
    };
    for (const room of project.rooms) for (const spawn of room.enemySpawns) enemy(spawn.typeId);
    for (const zone of project.zones)
        for (const row of zone.enemies) {
            if (!(row.count > 0)) continue;
            const {target} = budgetEnemyTarget(project, budgetRuleType(row.enemyId, row.typeId), row.enemyId);
            if (target) enemy(target.reference);
        }
    const blocks = project.native?.blocks.filter(row => row.type === 'Enemy') ?? [];
    for (const wave of project.waves ?? [])
        for (const row of wave.roster ?? []) {
            const block = blocks.find(block => nativeBlockIdentity('Enemy', block.id.replace(/^generated:Enemy:/, ''), {}, new Set()) === row.enemy);
            enemy(block ? {$ref: 'block', id: block.id} : row.enemy);
        }
    for (const wave of project.waves ?? []) {
        if (wave.mode !== 'random') continue;
        const authored = project.native?.blocks.find(
            block =>
                block.type === 'SurvivalWavePopulation' &&
                nativeBlockIdentity(block.type, block.id.replace(/^generated:SurvivalWavePopulation:/, ''), {}, new Set()) === wave.population
        );
        const population = authored?.fields ?? data?.SurvivalWavePopulation?.Blocks.find(row => row.persistentID === wave.population);
        if (population)
            for (const role of ['WaveRoleWeakling', 'WaveRoleStandard', 'WaveRoleSpecial', 'WaveRoleMiniBoss', 'WaveRoleBoss']) enemy(population[role]);
    }
    return waves.flatMap(object => {
        const value = systemValue(object, 'allowedTotalCost');
        if (typeof value !== 'number' || !Number.isFinite(value)) return [];
        const code = value === 0 ? 'zero' : value > 0 && value < cost ? 'below-enemy' : null;
        return code
            ? [{code: 'global-wave-cap:' + code, objectId: object.id, text: t('mapShell.systemObjects.capWarning.' + code, {points: value, cost}, language)}]
            : [];
    });
}
