import {t} from '../../../shared/i18n/i18n.ts';
import {balanceAssumptions, type MapBalanceAssumptions} from '../../../forge/map/map-balance-settings.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {rundownBalanceTotal} from './map-balance-summary.ts';
import {balancePools, playerAmmo, type BalancePlan} from './map-balance-plan.ts';
import {BalanceDiagnostics} from './map-balance-diagnostics.tsx';
import type {BalanceAlarm} from './map-balance-encounters.ts';
import {enemyRange} from './map-balance.ts';

const tx = (key: string, params?: Record<string, unknown>) => t('mapBalanceUi.helper.' + key, params);
const percent = (value: number) => Math.ceil(value * 1000 - 1e-9) / 10 + '%';
export interface BalanceThresholdAnswer {
    state: 'unknown' | 'none' | 'short' | 'tight' | 'ok';
    text: string;
}
const unknown = (): BalanceThresholdAnswer => ({state: 'unknown', text: tx('thresholdUnknown')});
const noAccuracy = (): BalanceThresholdAnswer => ({state: 'none', text: tx('noAccuracyNeeded')});

/** null is either an unneeded threshold or an unresolved cost. Infinity is a known
 * impossible threshold, never an absent estimate. Keep those meanings in both views. */
function balanceAccuracyAnswer(plan: BalancePlan, value: number | null, accuracy: number): BalanceThresholdAnswer {
    if (value === null) {
        if (plan.diagnostics.length || balancePools.some(pool => plan.totals[pool].demand === null)) return unknown();
        return noAccuracy();
    }
    if (value > 1) return {state: 'short', text: tx('accuracyImpossible')};
    if (!Number.isFinite(value) || value < 0) return unknown();
    if (value === 0) return noAccuracy();
    return {state: value > accuracy ? 'tight' : 'ok', text: '≥ ' + percent(value)};
}
/** Stateless presentation shared by the actual editor and export report. */
export function BalanceThresholdAnswers({plan, assumptions}: {plan: BalancePlan; assumptions: MapBalanceAssumptions}) {
    const accuracy = balanceAccuracyAnswer(plan, plan.requiredAccuracy, assumptions.accuracy);
    return (
        <>
            {[{id: 'accuracy', label: tx('requiredAccuracy'), answer: accuracy, context: tx('atHitShares')}].map(row => (
                <div key={row.id} className="map-balance-answer flex flex-col" data-balance-threshold={row.id} data-state={row.answer.state}>
                    <span>{row.label}</span>
                    <strong>{row.answer.text}</strong>
                    <small>{row.context}</small>
                </div>
            ))}
        </>
    );
}

/** Explain the first real shortage in each pool, including a shortage before later
 * supplies arrive. Zero supplies alone never imply that the starting stock is short. */
export function BalanceThresholdReasons({plan, assumptions}: {plan: BalancePlan; assumptions: MapBalanceAssumptions}) {
    const shortfalls = balancePools.flatMap(pool => {
        let supply = 0,
            demand = 0,
            incomplete = false;
        for (const zone of plan.zones) {
            const row = zone.pools[pool];
            supply += row.supply;
            demand += row.knownDemand;
            incomplete ||= row.demand === null;
            const start = plan.totals[pool].start,
                balance = start + supply - demand;
            if (!Number.isFinite(balance) || balance >= 0) continue;
            const uses = (value: number) => String(Math.round((value / playerAmmo[pool].perUse) * 100) / 100);
            return [
                {
                    pool,
                    text: tx(incomplete ? 'thresholdShortLedgerPartial' : 'thresholdShortLedger', {
                        zone: zone.name,
                        pool: tx('pool.' + pool),
                        start: uses(start),
                        supply: uses(supply),
                        demand: uses(demand),
                        balance: uses(balance)
                    })
                }
            ];
        }
        return [];
    });
    const accuracy = balanceAccuracyAnswer(plan, plan.requiredAccuracy, assumptions.accuracy);
    const toolShort = shortfalls.some(row => row.pool === 'tool');
    const messages = [
        ...shortfalls.map(row => row.text),
        ...(toolShort ? [tx('thresholdToolShort')] : []),
        ...(!toolShort && accuracy.state === 'short' ? [tx('thresholdAccuracyShort')] : []),
        ...(accuracy.state === 'unknown' ? [tx('thresholdUnknownHelp')] : [])
    ];
    return (
        <>
            {messages.length > 0 && (
                <ul className="map-balance-notes" data-balance-threshold-reasons="">
                    {messages.map((message, index) => (
                        <li key={index}>{message}</li>
                    ))}
                </ul>
            )}
        </>
    );
}

/** 警报级数照原版写成罗马数字（Class III）。 */
function roman(value: number): string {
    let text = '';
    for (const [size, mark] of [
        [10, 'X'],
        [9, 'IX'],
        [5, 'V'],
        [4, 'IV'],
        [1, 'I']
    ] as const)
        for (; value >= size; value -= size) text += mark;
    return text;
}
const whole = (value: number) => String(Math.round(value));
interface AlarmGroup {
    key: string;
    kind: BalanceAlarm['kind'];
    level: number;
    label: string;
    places: number;
    counted: boolean;
    basis: BalanceAlarm['basis'];
    enemies: {min: number; max: number} | null;
    perMinute: {min: number; max: number} | null;
    seconds: number | null;
}
/** 警报按玩家的叫法分类：扫描警报按级数（几轮扫描）、无限警报、血门、反应堆、其他；同类同口径合成一行。 */
function alarmGroups(alarms: readonly BalanceAlarm[]): AlarmGroup[] {
    const groups = new Map<string, AlarmGroup>();
    for (const alarm of alarms) {
        const label = alarm.kind === 'scan' && alarm.level ? tx('alarmKind.scanLevel', {level: roman(alarm.level)}) : tx('alarmKind.' + alarm.kind);
        const key = label + '|' + alarm.counted + '|' + alarm.basis;
        const group = groups.get(key) ?? {
            key,
            kind: alarm.kind,
            level: alarm.level ?? 0,
            label,
            places: 0,
            counted: alarm.counted,
            basis: alarm.basis,
            enemies: null,
            perMinute: null,
            seconds: null
        };
        group.places++;
        if (alarm.enemies) group.enemies = {min: (group.enemies?.min ?? 0) + alarm.enemies.min, max: (group.enemies?.max ?? 0) + alarm.enemies.max};
        // 无限警报各处各刷各的：写每处每分钟的范围，不相加。
        if (alarm.basis === 'perMinute' && alarm.perMinute)
            group.perMinute = {
                min: Math.min(group.perMinute?.min ?? Infinity, alarm.perMinute.min),
                max: Math.max(group.perMinute?.max ?? 0, alarm.perMinute.max)
            };
        if (alarm.seconds !== null) group.seconds = (group.seconds ?? 0) + alarm.seconds;
        groups.set(key, group);
    }
    const order = ['scan', 'endless', 'bloodDoor', 'reactor', 'other'];
    return [...groups.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.level - b.level || Number(b.counted) - Number(a.counted));
}
function alarmAmount(group: AlarmGroup): string {
    if (group.basis === 'perMinute' && group.perMinute) return tx('alarmPerMinute', {count: enemyRange(group.perMinute)});
    if (!group.enemies) return tx('alarmUnknown');
    return tx(group.counted ? 'alarmCount' : 'alarmAbout', {count: enemyRange(group.enemies)});
}
// 算进判定的只有名单、敌群和总点数三种口径；其余口径都是估算或读不到。
const countedBasis: Partial<Record<BalanceAlarm['basis'], string>> = {
    exact: 'alarmBasis.counted.exact',
    groups: 'alarmBasis.counted.groups',
    points: 'alarmBasis.counted.points'
};
const estimateBasis: Partial<Record<BalanceAlarm['basis'], string>> = {perMinute: 'alarmBasis.perMinute', points: 'alarmBasis.points'};
const alarmBasis = (group: AlarmGroup) =>
    !group.counted && group.basis === 'scanTime'
        ? tx('alarmBasis.scanTime', {seconds: whole(group.seconds ?? 0)})
        : tx((group.counted ? countedBasis : estimateBasis)[group.basis] ?? 'alarmBasis.unknown');

/** 警报与刷怪一览：编辑器整关视图里的表。 */
export function BalanceAlarmTable({alarms}: {alarms: readonly BalanceAlarm[]}) {
    if (!alarms.length) return <p className="map-help">{tx('noAlarms')}</p>;
    return (
        <table className="map-balance-table" aria-label={tx('alarmsTitle')} data-balance-alarms="">
            <thead>
                <tr>
                    <th>{tx('alarmKind.title')}</th>
                    <th>{tx('alarmPlaces')}</th>
                    <th>{tx('alarmEnemies')}</th>
                    <th>{tx('alarmHow')}</th>
                </tr>
            </thead>
            <tbody>
                {alarmGroups(alarms).map(group => (
                    <tr key={group.key} data-balance-alarm={group.counted ? 'counted' : 'estimate'}>
                        <th scope="row">{group.label}</th>
                        <td>{group.places}</td>
                        <td>{alarmAmount(group)}</td>
                        <td>{alarmBasis(group)}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
/** 一句话写明判定没算进去的估算项；编辑器与导出页读同一份 `plan.estimates`。 */
export function BalanceEstimateNote({plan}: {plan: BalancePlan}) {
    if (!plan.estimates.length) return null;
    const list = alarmGroups(plan.estimates)
        .map(group => group.label + ' ' + alarmAmount(group))
        .join(tx('listSeparator'));
    return (
        <p className="m-0 text-ui-sm text-fg-3" data-balance-estimates="">
            {tx('estimatesNote', {list})}
        </p>
    );
}

/** Render the same thresholds and causes as the editor after each level finishes. */
export function RundownBalanceReport({
    rundown,
    plans,
    errors,
    running,
    expeditionId
}: {
    rundown: MapRundown;
    plans: ReadonlyMap<string, BalancePlan>;
    errors: ReadonlyMap<string, string>;
    running: boolean;
    expeditionId?: string;
}) {
    const summary = rundownBalanceTotal(rundown, plans, expeditionId);
    return (
        <div className="grid gap-3" data-map-balance-overview="">
            <p className="m-0 text-ui-sm text-fg-2" role="status">
                {running
                    ? t('mapExport.balanceRunning')
                    : t('mapExport.balanceSummary', {assessed: summary.assessed, total: summary.levels.length, short: summary.short, unknown: summary.unknown})}
            </p>
            <div className="overflow-x-auto">
                <table className="w-full text-left text-ui-sm tabular-nums">
                    <thead>
                        <tr>
                            <th>{t('mapExport.level')}</th>
                            <th>{t('mapExport.balanceVerdict')}</th>
                            <th>{t('mapExport.enemies')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {summary.levels.map(level => {
                            const plan = plans.get(level.id),
                                entry = rundown.expeditions.find(entry => entry.id === level.id),
                                assumptions = balanceAssumptions(entry?.project.balance);
                            return (
                                <tr key={level.id}>
                                    <th>{level.name}</th>
                                    <td>
                                        {errors.get(level.id) ??
                                            t(level.verdict ? 'mapBalanceUi.helper.verdict.' + level.verdict : 'mapExport.verdict.pending')}
                                        <BalanceDiagnostics diagnostics={level.diagnostics} />
                                        {plan && <BalanceEstimateNote plan={plan} />}
                                        {plan && (
                                            <div className="grid gap-2" data-export-balance-thresholds="">
                                                <BalanceThresholdAnswers plan={plan} assumptions={assumptions} />
                                                <BalanceThresholdReasons plan={plan} assumptions={assumptions} />
                                            </div>
                                        )}
                                    </td>
                                    <td>{level.kills == null ? '—' : Math.round(level.kills)}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {summary.kills > 0 && <p className="m-0 text-ui-sm text-fg-3">{t('mapExport.balanceKills', {count: Math.round(summary.kills)})}</p>}
        </div>
    );
}
