import './map-balance-helper.css';
import {BalanceDiagnostics} from './map-balance-diagnostics.tsx';
import {BalanceAlarmTable, BalanceEstimateNote, BalanceThresholdAnswers, BalanceThresholdReasons} from './map-balance-thresholds.tsx';
import {useMemo, useRef, useState, type ReactNode} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {InlineNotice} from '../../../shared/ui/inline-notice.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {NumberInput} from '../inspector/map-fields.tsx';
import type {BalancePool} from './map-balance-combat.ts';
import {presetPartLabel} from '../../workshop/enemy-preset-copy.ts';
import {balanceHitParts, balanceHitSource} from '../../../forge/map/map-balance-report.ts';
import {changePartShare} from '../../../forge/map/map-balance-settings.ts';
import {
    balancePools,
    planBalance,
    playerAmmo,
    usesPerPack,
    type BalanceCase,
    type BalancePlan,
    type BalanceTier,
    type BalanceVerdict,
    type BalanceZoneLine
} from './map-balance-plan.ts';
import {enemyRange, type BalanceAnalysis} from './map-balance.ts';
import type {BalanceSupplyKind} from './map-balance-inventory.ts';
import type {MapBalanceAssumptions} from '../../../forge/map/map-balance-settings.ts';

/** 平衡辅助：左边选「整关」或某个区域，右边看它的弹药收支。假设改了即时重算（距离除外，它要重跑分析）。 */

const tx = (key: string, params?: Record<string, unknown>) => t('mapBalanceUi.helper.' + key, params as never);
const decimal = (value: number | null, digits = 1) =>
    value === null || !Number.isFinite(value) ? '—' : String(Math.round(value * 10 ** digits) / 10 ** digits);
/** 弹药一律折成「次」：一次弹药包（或工具包）使用补一名玩家该种弹药上限的 20%。 */
const uses = (pool: BalancePool, units: number | null) => decimal(units === null ? null : units / playerAmmo[pool].perUse);
const demandUses = (pool: BalancePool, row: {demand: number | null; knownDemand: number}) =>
    row.demand === null ? tx('partialDemand', {value: uses(pool, row.knownDemand)}) : uses(pool, row.demand);
const poolLabel = (pool: BalancePool) => tx('pool.' + pool);
const supplyLabel = (kind: BalanceSupplyKind) => tx('supply.' + kind);
/** 表格行首用的名字（英文首字母大写）；句中用 `supplyLabel`。 */
const supplyName = (kind: BalanceSupplyKind) => tx('supplyName.' + kind);
const supplyKinds: BalanceSupplyKind[] = ['WeaponAmmo', 'ToolAmmo', 'Health', 'Disinfection'];

function Verdict({verdict}: {verdict: BalanceVerdict}) {
    return (
        <span className="map-balance-verdict" data-verdict={verdict}>
            {tx('verdict.' + verdict)}
        </span>
    );
}
/** 表格单元：React 不渲染 null/true，所以先归一化成文字。 */
const cell = (value: ReactNode) => (value === null || value === undefined ? '—' : typeof value === 'boolean' ? String(value) : value);
export function BalanceTable({headers, rows, label, coverage = false}: {headers: ReactNode[]; rows: ReactNode[][]; label?: string; coverage?: boolean}) {
    return (
        <div className="map-balance-scroll">
            <table className="map-balance-table" aria-label={label} data-room-navigation-coverage={coverage ? true : undefined}>
                <thead>
                    <tr>
                        {headers.map((header, index) => (
                            <th key={index}>{header}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row, index) => (
                        <tr key={index}>
                            {row.map((value, column) => (
                                <td key={column}>{cell(value)}</td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export interface BalanceHelperProps {
    analysis: BalanceAnalysis;
    assumptions: MapBalanceAssumptions;
    onChange: (next: MapBalanceAssumptions) => boolean | void;
    selectZone: (id: string) => void;
    calculating?: boolean;
    calculationError?: boolean;
}
export function BalanceHelper({analysis, assumptions, onChange, selectZone, calculating = false, calculationError = false}: BalanceHelperProps) {
    const [tier, setTier] = useState<BalanceTier>('cheap'),
        [which, setWhich] = useState<BalanceCase>('average');
    const [focus, setFocus] = useState<string>('level');
    const plan = useMemo(() => planBalance(analysis, assumptions, tier, which), [analysis, assumptions, tier, which]);
    // A Save can commit several field drafts before new props arrive. Merge only
    // accepted writes; a refused or throwing callback must leave the draft pending.
    const accepted = useRef({props: assumptions, value: assumptions});
    if (accepted.current.props !== assumptions) accepted.current = {props: assumptions, value: assumptions};
    const set = (patch: Partial<MapBalanceAssumptions>) => {
        const next = {...accepted.current.value, ...patch};
        if (onChange(next) === false) return false;
        accepted.current.value = next;
        return true;
    };
    const setMelee = (zoneId: string, value: number | null) => {
        const zoneMeleeShare = {...accepted.current.value.zoneMeleeShare};
        if (value === null) delete zoneMeleeShare[zoneId];
        else zoneMeleeShare[zoneId] = value;
        return set({zoneMeleeShare});
    };
    const zone = plan.zones.find(row => row.id === focus) ?? null;
    return (
        <div className="map-balance-helper" data-balance-results="">
            <section className="map-balance-assumptions" aria-label={tx('assumptions')}>
                <div className="map-balance-assumption-grid">
                    <NumberInput
                        label={tx('accuracy')}
                        value={Math.round(assumptions.accuracy * 100)}
                        min={1}
                        max={100}
                        onCommit={value => set({accuracy: value / 100})}
                    />
                    <NumberInput
                        label={tx('melee')}
                        value={Math.round(assumptions.meleeShare * 100)}
                        min={0}
                        max={100}
                        onCommit={value => set({meleeShare: value / 100})}
                    />
                    <NumberInput
                        label={tx('sentry')}
                        value={Math.round(assumptions.sentryShare * 100)}
                        min={0}
                        max={100}
                        onCommit={value => set({sentryShare: value / 100})}
                    />
                    <NumberInput
                        label={tx('special')}
                        value={Math.round(assumptions.specialShare * 100)}
                        min={0}
                        max={100}
                        onCommit={value => set({specialShare: value / 100})}
                    />
                    <NumberInput label={tx('players')} value={assumptions.players} min={1} max={4} integer onCommit={value => set({players: value})} />
                    <NumberInput label={tx('distance')} value={assumptions.distance} min={0} max={1000} onCommit={value => set({distance: value})} />
                </div>
                <details className="map-balance-missing">
                    <summary className="flex items-center gap-1">
                        {tx('hitParts')}
                        <FieldHelp text={tx('hitPartsHelp') + ' ' + tx('hitPartsSource', {revision: balanceHitSource.gameRevision})} />
                    </summary>
                    {analysis.enemies.map(enemy =>
                        enemy.preset ? (
                            <fieldset key={enemy.key} className="border-0 p-0">
                                <legend>{enemy.name}</legend>
                                <p className="map-help">
                                    {tx('hitPartsTotal', {
                                        total: decimal(Object.values(assumptions.hitShares[enemy.key]!).reduce((a, b) => a + b, 0) * 100, 4)
                                    })}
                                </p>
                                <div className="map-balance-assumption-grid">
                                    {balanceHitParts(enemy.preset, assumptions.hitShares[enemy.key]!).map(part => (
                                        <NumberInput
                                            key={part.id}
                                            label={tx('partShare', {part: presetPartLabel(part, !enemy.authored), multiplier: decimal(part.multiplier, 3)})}
                                            value={part.share * 100}
                                            min={0}
                                            max={100}
                                            help={part.weakspot ? tx('partWeakspot') : undefined}
                                            onCommit={value => {
                                                const hitShares = {
                                                    ...accepted.current.value.hitShares,
                                                    [enemy.key]: changePartShare(accepted.current.value.hitShares[enemy.key]!, part.id, value / 100)
                                                };
                                                return set({hitShares});
                                            }}
                                        />
                                    ))}
                                </div>
                            </fieldset>
                        ) : (
                            <p key={enemy.key} className="map-help">
                                {tx('hitPartsUnavailable', {enemy: enemy.name})}
                            </p>
                        )
                    )}
                </details>
                <div className="map-balance-switches">
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        aria-label={tx('tier')}
                        value={[tier]}
                        onValueChange={next => {
                            if (next[0] === 'cheap' || next[0] === 'costly') setTier(next[0]);
                        }}
                    >
                        <ToggleGroupItem value="cheap">{tx('tierCheap')}</ToggleGroupItem>
                        <ToggleGroupItem value="costly">{tx('tierCostly')}</ToggleGroupItem>
                    </ToggleGroup>
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        aria-label={tx('case')}
                        value={[which]}
                        onValueChange={next => {
                            if (next[0] === 'average' || next[0] === 'max') setWhich(next[0]);
                        }}
                    >
                        <ToggleGroupItem value="average">{tx('caseAverage')}</ToggleGroupItem>
                        <ToggleGroupItem value="max">{tx('caseMax')}</ToggleGroupItem>
                    </ToggleGroup>
                </div>
            </section>
            {calculating ? (
                <p role="status" className="map-help">
                    {tx(calculationError ? 'hitPartsFailed' : 'hitPartsCalculating')}
                </p>
            ) : (
                <div className="map-balance-split">
                    <nav className="map-balance-nav" aria-label={tx('views')}>
                        <button type="button" aria-current={focus === 'level' ? 'true' : undefined} onClick={() => setFocus('level')}>
                            <span>{tx('level')}</span>
                            <Verdict verdict={plan.verdict} />
                        </button>
                        {plan.zones.map(row => (
                            <button key={row.id} type="button" aria-current={focus === row.id ? 'true' : undefined} onClick={() => setFocus(row.id)}>
                                <span>{row.name}</span>
                                <Verdict verdict={row.verdict} />
                            </button>
                        ))}
                    </nav>
                    <div className="map-balance-detail">
                        {zone ? (
                            <ZoneView plan={plan} zone={zone} analysis={analysis} assumptions={assumptions} onChange={setMelee} selectZone={selectZone} />
                        ) : (
                            <LevelView plan={plan} analysis={analysis} assumptions={assumptions} focusZone={setFocus} selectZone={selectZone} />
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function verdictNotice(plan: BalancePlan): {tone: 'ok' | 'warn' | 'danger' | 'info'; title: string} {
    if (plan.verdict === 'unknown') return {tone: 'warn', title: tx('unknownDemand')};
    if (plan.firstShort) return {tone: 'danger', title: tx('shortAt', {zone: plan.firstShort.zoneName, pool: poolLabel(plan.firstShort.pool)})};
    if (plan.verdict === 'tight') {
        const zone = plan.zones.find(row => row.verdict === 'tight');
        return {tone: 'warn', title: tx('tightAt', {zone: zone?.name ?? ''})};
    }
    if (plan.verdict === 'none') return {tone: 'info', title: tx('noDemand')};
    return {tone: 'ok', title: tx('enough')};
}

function LevelView({
    plan,
    analysis,
    assumptions,
    focusZone,
    selectZone
}: {
    plan: BalancePlan;
    analysis: BalanceAnalysis;
    assumptions: MapBalanceAssumptions;
    focusZone: (id: string) => void;
    selectZone: (id: string) => void;
}) {
    const notice = verdictNotice(plan);
    const noModel = analysis.enemies.filter(enemy => enemy.hp === null).map(enemy => enemy.name);
    const weapon = (pool: BalancePool) => plan.loadout[pool]?.name ?? '—';
    return (
        <>
            <InlineNotice
                tone={notice.tone}
                title={notice.title}
                description={tx('evaluatedWith', {
                    tier: tx(plan.tier === 'cheap' ? 'tierCheap' : 'tierCostly'),
                    case: tx(plan.case === 'max' ? 'caseMax' : 'caseAverage')
                })}
            />
            <BalanceDiagnostics diagnostics={plan.diagnostics} />
            <div className="map-balance-answers">
                <BalanceThresholdAnswers plan={plan} assumptions={assumptions} />
                <div className="map-balance-answer">
                    <span>{tx('kills')}</span>
                    <strong>{decimal(plan.kills, 0)}</strong>
                    <small>{plan.uncounted > 0 ? tx('uncounted', {count: decimal(plan.uncounted, 0)}) : tx('allCounted')}</small>
                </div>
            </div>
            <BalanceEstimateNote plan={plan} />
            <BalanceThresholdReasons plan={plan} assumptions={assumptions} />
            <section className="map-balance-block">
                <h3 className="flex items-center gap-1">
                    {tx('alarmsTitle')}
                    <FieldHelp text={tx('alarmsHelp')} />
                </h3>
                <BalanceAlarmTable alarms={analysis.alarms} />
            </section>
            <section className="map-balance-block">
                <h3 className="flex items-center gap-1">
                    {tx('ammoLedger')}
                    <FieldHelp text={tx('usesExplained')} />
                </h3>
                <BalanceTable
                    label={tx('ammoLedger')}
                    headers={[tx('pool.title'), tx('weaponUsed'), tx('start'), tx('supplied'), tx('spent'), tx('left')]}
                    rows={balancePools.map(pool => {
                        const row = plan.totals[pool];
                        return [
                            poolLabel(pool),
                            weapon(pool),
                            uses(pool, row.start),
                            uses(pool, row.supply),
                            demandUses(pool, row),
                            <span className="map-balance-number" data-negative={row.end !== null && row.end < 0 ? 'true' : undefined}>
                                {uses(pool, row.end)}
                            </span>
                        ];
                    })}
                />
            </section>
            {!!plan.suggestions.length && (
                <section className="map-balance-block">
                    <h3 className="flex items-center gap-1">
                        {tx('suggestions')}
                        <FieldHelp text={tx('suggestionsHelp')} />
                    </h3>
                    <ul className="map-balance-suggestions">
                        {plan.suggestions.map(row => (
                            <li key={row.kind}>
                                <span>
                                    {row.suggested === null
                                        ? tx('suggestPacks', {zone: row.zoneName, kind: supplyLabel(row.kind), packs: decimal(row.extraPacks, 2)})
                                        : tx('suggestMultiplier', {
                                              zone: row.zoneName,
                                              kind: supplyLabel(row.kind),
                                              from: decimal(row.multiplier ?? 0, 2),
                                              to: decimal(Math.ceil(row.suggested * 20) / 20, 2),
                                              packs: decimal(row.extraPacks, 2)
                                          })}
                                </span>
                                <Button variant="ghost" size="sm" onClick={() => focusZone(row.zoneId)}>
                                    {tx('openZone')}
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => selectZone(row.zoneId)}>
                                    {tx('locate')}
                                </Button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            <section className="map-balance-block">
                <h3>{tx('otherSupplies')}</h3>
                <BalanceTable
                    label={tx('otherSupplies')}
                    headers={[tx('supply.title'), tx('packs'), tx('usesTotal'), tx('usesPerPlayer')]}
                    rows={(['Health', 'Disinfection'] as const).map(kind => [
                        supplyName(kind),
                        decimal(plan.packs[kind], 2),
                        decimal(plan.packs[kind] * usesPerPack),
                        decimal((plan.packs[kind] * usesPerPack) / assumptions.players)
                    ])}
                />
                {analysis.fog && (
                    <p className="map-help">
                        {tx('fog', {name: analysis.fog.name, height: decimal(analysis.fog.height), infection: decimal(analysis.fog.infection, 3)})}
                    </p>
                )}
            </section>
            {(!!plan.estimates.length || !!noModel.length || !!plan.notes.length) && (
                <section className="map-balance-block">
                    <h3>{tx('notCounted')}</h3>
                    <ul className="map-balance-notes">
                        {!!plan.estimates.length && <li>{tx('estimatesNotCounted')}</li>}
                        {!!noModel.length && <li>{tx('noModel', {enemies: noModel.join('、')})}</li>}
                        {plan.notes.map(note => (
                            <li key={note}>{tx('note.' + note)}</li>
                        ))}
                    </ul>
                </section>
            )}
            <details className="map-balance-missing">
                <summary>{tx('weaponsTitle')}</summary>
                <BalanceTable
                    headers={[tx('weapon'), tx('pool.title'), tx('status')]}
                    rows={analysis.weapons.map(row => [
                        row.name,
                        row.pool ? poolLabel(row.pool) : tx('pool.none'),
                        row.problem ? tx('problem.' + row.problem) : row.pool ? tx('counted') : tx('notAmmo')
                    ])}
                />
                {!analysis.weapons.length && <p className="map-help">{tx('noWeapons')}</p>}
            </details>
            <details className="map-balance-missing">
                <summary>{tx('howItWorks')}</summary>
                <ul>
                    {['enemies', 'kills', 'accuracy', 'sentry', 'pool', 'supply', 'order'].map(key => (
                        <li key={key}>{tx('model.' + key)}</li>
                    ))}
                </ul>
            </details>
            {!!analysis.missing.length && (
                <details className="map-balance-missing">
                    <summary>{tx('missing', {count: analysis.missing.length})}</summary>
                    <ul>
                        {analysis.missing.map((reason, index) => (
                            <li key={index}>{reason}</li>
                        ))}
                    </ul>
                </details>
            )}
        </>
    );
}

function ZoneView({
    plan,
    zone,
    analysis,
    assumptions,
    onChange,
    selectZone
}: {
    plan: BalancePlan;
    zone: BalanceZoneLine;
    analysis: BalanceAnalysis;
    assumptions: MapBalanceAssumptions;
    onChange: (zoneId: string, value: number | null) => boolean | void;
    selectZone: (id: string) => void;
}) {
    const facts = analysis.zones.find(row => row.id === zone.id);
    const overridden = Object.hasOwn(assumptions.zoneMeleeShare, zone.id);
    const setMelee = (value: number | null) => onChange(zone.id, value);
    const shortPool = balancePools.find(pool => zone.pools[pool].verdict === 'short');
    return (
        <>
            <header className="map-balance-zone-head">
                <h3>{zone.name}</h3>
                <Verdict verdict={zone.verdict} />
                <Button variant="ghost" size="sm" onClick={() => selectZone(zone.id)}>
                    {tx('locate')}
                </Button>
            </header>
            {shortPool && (
                <InlineNotice
                    tone="danger"
                    title={tx('zoneShort', {pool: poolLabel(shortPool), missing: uses(shortPool, -(zone.pools[shortPool].after ?? 0))})}
                />
            )}
            <BalanceDiagnostics diagnostics={zone.diagnostics} />
            <div className="map-balance-zone-melee">
                <NumberInput label={tx('zoneMelee')} value={Math.round(zone.melee * 100)} min={0} max={100} onCommit={value => setMelee(value / 100)} />
                <span className="map-help">{overridden ? tx('zoneMeleeOverride') : tx('zoneMeleeGlobal')}</span>
                {overridden && (
                    <Button variant="destructive-ghost" size="sm" onClick={() => setMelee(null)}>
                        {tx('zoneMeleeReset')}
                    </Button>
                )}
            </div>
            <section className="map-balance-block">
                <h3>{tx('zoneLedger')}</h3>
                <BalanceTable
                    label={tx('zoneLedger')}
                    headers={[tx('pool.title'), tx('arrive'), tx('zoneSupply'), tx('zoneSpent'), tx('leave'), tx('status')]}
                    rows={balancePools.map(pool => {
                        const row = zone.pools[pool];
                        return [
                            poolLabel(pool),
                            uses(pool, row.before),
                            uses(pool, row.supply),
                            demandUses(pool, row),
                            <span className="map-balance-number" data-negative={row.after !== null && row.after < 0 ? 'true' : undefined}>
                                {uses(pool, row.after)}
                            </span>,
                            <Verdict verdict={row.verdict} />
                        ];
                    })}
                />
            </section>
            <section className="map-balance-block">
                <h3>{tx('zoneEnemies', {count: decimal(zone.kills, 0)})}</h3>
                {zone.enemies.length ? (
                    <BalanceTable
                        label={tx('zoneEnemies', {count: decimal(zone.kills, 0)})}
                        headers={[tx('enemy'), tx('count'), tx('hp'), tx('shotsPerKill', {weapon: plan.loadout.standard?.name ?? '—'}), tx('usesPerKill')]}
                        rows={zone.enemies.map(enemy => [
                            enemy.name || tx('unresolvedEnemy'),
                            (enemy.min || enemy.max || !enemy.fixed ? enemyRange(enemy) : '') +
                                (enemy.fixed ? (enemy.min || enemy.max ? ' + ' : '') + tx('fixed', {count: enemy.fixed}) : ''),
                            decimal(analysis.enemies.find(row => row.key === enemy.key)?.hp ?? null, 0),
                            decimal(enemy.shots),
                            enemy.ammo === null ? '—' : uses('standard', enemy.ammo)
                        ])}
                    />
                ) : (
                    <p className="map-help">{tx('zoneNoEnemies')}</p>
                )}
                {facts && Object.keys(facts.sources).length > 0 && (
                    <p className="map-help" data-zone-enemy-sources="">
                        {tx('sources', {
                            list: Object.entries(facts.sources)
                                .map(([source, range]) => tx('source.' + source) + ' ' + enemyRange(range))
                                .join(' · ')
                        })}
                    </p>
                )}
            </section>
            <section className="map-balance-block">
                <h3>{tx('zoneSupplies')}</h3>
                <BalanceTable
                    label={tx('zoneSupplies')}
                    headers={[tx('supply.title'), tx('perZone'), tx('multiplier'), tx('randomPacks'), tx('fixedPacks'), tx('usesTotal')]}
                    rows={supplyKinds.map(kind => {
                        const row = facts?.supply[kind],
                            packs = zone.packs[kind];
                        return [
                            supplyName(kind),
                            decimal(row?.base ?? null, 2),
                            decimal(row?.multiplier ?? null, 2),
                            decimal(row?.random ?? null, 2),
                            decimal(row?.fixed ?? 0, 2),
                            decimal(packs === null ? null : packs * usesPerPack)
                        ];
                    })}
                />
                {!!facts?.consumables.length &&
                    facts.consumables.map((row, index) => (
                        <p key={index} className="map-help">
                            {tx('consumables', {count: decimal(row.spawns, 0), items: row.items.join('、') || '—'})}
                        </p>
                    ))}
            </section>
        </>
    );
}
