import {getLanguage} from '../../../shared/i18n/i18n.ts';
import {loadRundownEquipment, loadRundownEquipmentCatalog} from '../../../shared/storage/rundown-equipment.ts';
import {balanceAssumptions} from '../../../forge/map/map-balance-settings.ts';
import {persistRundownRooms} from '../../../forge/map/map-room-references.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {startBalanceAnalysis} from './map-balance-task.ts';
import {planBalance, type BalanceCase, type BalancePlan, type BalanceTier} from './map-balance-plan.ts';

const round = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100);
/** One plan as the balance page shows it, without the rows that only draw the table. */
const planView = (plan: BalancePlan) => ({
    verdict: plan.verdict,
    requiredAccuracy: round(plan.requiredAccuracy),
    firstShort: plan.firstShort && {zone: plan.firstShort.zoneId, name: plan.firstShort.zoneName, pool: plan.firstShort.pool},
    loadout: Object.fromEntries(Object.entries(plan.loadout).map(([pool, weapon]) => [pool, weapon?.name ?? null])),
    kills: round(plan.kills),
    uncounted: round(plan.uncounted),
    totals: plan.totals,
    zones: plan.zones.map(zone => ({
        zone: zone.id,
        name: zone.name,
        verdict: zone.verdict,
        melee: zone.melee,
        kills: round(zone.kills),
        packs: zone.packs,
        pools: Object.fromEntries(
            Object.entries(zone.pools).map(([pool, line]) => [
                pool,
                {verdict: line.verdict, demand: round(line.demand), supply: round(line.supply), before: round(line.before), after: round(line.after)}
            ])
        ),
        enemies: zone.enemies.map(enemy => ({name: enemy.name, count: enemy.count, ammo: round(enemy.ammo), ...(enemy.counted ? {} : {counted: false})}))
    })),
    suggestions: plan.suggestions.map(({zoneName: _name, zoneId, ...row}) => ({zone: zoneId, ...row})),
    notes: plan.notes,
    notCounted: plan.estimates
});

/** The balance page's ammo estimate of one level: with the weapons that spend least (cheap) and most (costly), for the average or the largest number of enemies. */
export async function levelBalance(rundown: MapRundown, expeditionId: string, data: NativeGameData, signal: AbortSignal) {
    const project = rundown.expeditions.find(entry => entry.id === expeditionId)!.project,
        assumptions = balanceAssumptions(project.balance),
        snapshot = persistRundownRooms(rundown),
        catalog = await loadRundownEquipmentCatalog(signal),
        equipment = await loadRundownEquipment(catalog, snapshot, signal);
    const task = startBalanceAnalysis({
            rundown: snapshot,
            expeditionId,
            data,
            catalog,
            assumptions: {distance: assumptions.distance, equipment},
            language: getLanguage()
        }),
        cancel = () => task.cancel();
    signal.addEventListener('abort', cancel, {once: true});
    try {
        const analysis = await task.promise,
            plan = (tier: BalanceTier, which: BalanceCase) => planView(planBalance(analysis, assumptions, tier, which));
        return {
            cheap: plan('cheap', 'average'),
            costly: plan('costly', 'average'),
            worst: plan('costly', 'max'),
            assumptions
        };
    } finally {
        signal.removeEventListener('abort', cancel);
    }
}
