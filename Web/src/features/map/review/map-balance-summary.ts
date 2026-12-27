import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {BalancePlan} from './map-balance-plan.ts';

export interface RundownBalanceTotal {
    levels: {id: string; name: string; verdict: BalancePlan['verdict'] | null; kills: number | null; notes: number; diagnostics: BalancePlan['diagnostics']}[];
    assessed: number;
    short: number;
    tight: number;
    ok: number;
    none: number;
    unknown: number;
    kills: number;
}
/** A summary of actual per-level balance plans. Missing analyses stay unknown, never count as a pass. */
export function rundownBalanceTotal(rundown: MapRundown, plans: ReadonlyMap<string, BalancePlan>, expeditionId?: string): RundownBalanceTotal {
    const levels = rundown.expeditions
        .filter(entry => (expeditionId ? entry.id === expeditionId : entry.exportEnabled !== false))
        .map(entry => {
            const plan = plans.get(entry.id);
            return {
                id: entry.id,
                name: entry.project.name,
                verdict: plan?.verdict ?? null,
                kills: plan?.kills ?? null,
                notes: plan?.notes.length ?? 0,
                diagnostics: plan?.diagnostics ?? []
            };
        });
    return {
        levels,
        assessed: levels.filter(row => row.verdict !== null).length,
        short: levels.filter(row => row.verdict === 'short').length,
        tight: levels.filter(row => row.verdict === 'tight').length,
        ok: levels.filter(row => row.verdict === 'ok').length,
        none: levels.filter(row => row.verdict === 'none').length,
        unknown: levels.filter(row => row.verdict === null || row.verdict === 'unknown' || row.diagnostics.length > 0).length,
        kills: levels.reduce((sum, row) => sum + (row.kills ?? 0), 0)
    };
}
