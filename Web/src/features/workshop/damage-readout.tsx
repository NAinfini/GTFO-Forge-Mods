import React, {useMemo, useState} from 'react';
import {Columns3} from 'lucide-react';
import {Badge} from '@/shared/ui/badge.tsx';
import {Button} from '@/shared/ui/button.tsx';
import {PanelWarning} from '@/shared/ui/panel-section.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@/shared/ui/table.tsx';
import {ToggleGroup, ToggleGroupItem} from '@/shared/ui/toggle-group.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import type {CombatScenario, EnemyPreset} from '../../forge/enemy/enemy-presets.ts';
import {calculateWeapon, calculateDistanceComparison} from './weapon-calculator.ts';
import {calculateMelee, type MeleeAttack, type MeleeCalculationContext} from './melee-calculator.ts';
import type {WeaponCalculationContext} from './weapon-context.ts';
import {weaponTimeline} from './weapon-timing.ts';
import {formatNumber} from '../../shared/i18n/format.ts';
import {isFiniteNumber} from '../../forge/json.ts';

/**
 * 伤害显示器的结果部分：装备工坊的「数值表现」与攻略的伤害估算共用这一份。
 * 场景（打谁、打哪、多远、命中率）由各自的页面给出；这里只算和画。
 * 结果分三层：KillVerdict（几发几秒杀、弹匣够不够）→ KillSupport（撑起结论的数）→ 基础性能、射击节奏、距离表。
 */
const tr = (key: string, params?: Record<string, string | number>) => t('workshop.calculator.' + key, params);
const comparisonColumns = [
    'column-falloff',
    'column-expectedShotDamage',
    'targetDps',
    'targetSustainedDps',
    'column-shots',
    'column-ttk',
    'reloads',
    'resource'
];

export interface DamageInput {
    stats: Record<string, unknown>;
    kind: string;
    preset: EnemyPreset | undefined;
    /** partId 已解析为当前敌人上真实存在的部位。 */
    scenario: CombatScenario;
    context: WeaponCalculationContext & {fps: number};
    melee?: MeleeCalculationContext;
    sleeping?: boolean;
    /** 背面一列用的敌人背部倍率；没有就不算背面。 */
    backMultiplier?: number;
}

export const formatDamage = (value: number | null | undefined) =>
    value == null || !Number.isFinite(value)
        ? '—'
        : formatNumber(value, {maximumFractionDigits: 3, notation: Math.abs(value) >= 1e9 ? 'scientific' : 'standard'});

/** 一次场景的全部计算：正面、背面、射击节奏、近战两种出手。 */
export function useDamageResults(input: DamageInput) {
    const {stats, kind, preset, scenario, context, melee, sleeping = false, backMultiplier} = input;
    const key = JSON.stringify([stats, preset, scenario, kind, context, melee, sleeping, backMultiplier]);
    return useMemo(() => {
        const back = backMultiplier === undefined ? undefined : {...context, backDamageMultiplier: backMultiplier};
        const result = calculateWeapon(stats, preset, scenario, kind, context);
        const backResult = back ? calculateWeapon(stats, preset, scenario, kind, back) : undefined;
        const timing =
            !result.error && !result.timingReason && result.effectiveClipSize !== undefined && result.reloadTime !== undefined
                ? weaponTimeline(
                      result.effectiveClipSize,
                      Math.max(Number(stats.ShotDelay), 1 / context.fps),
                      result.reloadTime,
                      String(stats.FireMode),
                      Number(stats.SpecialChargetupTime),
                      Number(stats.SpecialCooldownTime),
                      Number(stats.BurstShotCount),
                      Number(stats.BurstDelay)
                  )
                : null;
        const swing = melee ? calculateMelee(stats, preset, scenario, {...melee, sleeping}) : null;
        const backSwing =
            melee && backMultiplier !== undefined ? calculateMelee(stats, preset, scenario, {...melee, backDamageMultiplier: backMultiplier, sleeping}) : null;
        return {result, backResult, timing, swing, backSwing};
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
}
export type DamageResults = ReturnType<typeof useDamageResults>;

function Metric({id, value, unit = ''}: {id: string; value: number | null | undefined; unit?: string}) {
    return (
        <div className="flex min-w-0 items-baseline justify-between gap-4 border-b border-line py-2">
            <dt className="text-ui-sm text-fg-2">{tr(id)}</dt>
            <dd data-calculator-metric={id} className="m-0 shrink-0 text-right font-mono text-ui text-fg-1 tabular-nums">
                {formatDamage(value)}
                {value != null && unit ? ' ' + unit : ''}
            </dd>
        </div>
    );
}

/** 发数与换弹次数是按命中分布算的平均值：显示向上取整的整数，平均值放在悬停提示里。 */
export function wholeCount(value: number | null | undefined) {
    const average = isFiniteNumber(value) && !Number.isInteger(value);
    return {text: average ? String(Math.ceil(value)) : formatDamage(value), title: average ? tr('expectedAverage', {value: formatDamage(value)}) : undefined};
}
/** 这些弹药够杀几只：按向上取整后的击杀发数算。 */
const killsPer = (ammo: number | null | undefined, shots: number | undefined) =>
    isFiniteNumber(ammo) && shots !== undefined && Number.isFinite(shots) && shots > 0 ? Math.floor(ammo / Math.ceil(shots)) : undefined;

type Kill = {shots: number; ttk: number | null};
/** 一格击杀结论的三档字号：枪械正面是全页最大的数，背面次之；近战两行同档。 */
const pairSize = {
    hero: {count: 'leading-none font-semibold text-fg-1', time: 'text-readout text-fg-1'},
    large: {count: 'text-readout-lg text-fg-1', time: 'text-section text-fg-2'},
    medium: {count: 'text-readout text-fg-2', time: 'text-ui text-fg-2'}
} as const;
/** 一格击杀结论：几发（刀）、几秒。 */
function KillPair({kill, size, unit, metric, label}: {kill: Kill | undefined; size: keyof typeof pairSize; unit: string; metric: string; label: string}) {
    const count = wholeCount(kill?.shots),
        look = pairSize[size];
    return (
        <div role="group" aria-label={label} className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span
                data-calculator-metric={metric + 'Shots'}
                title={count.title}
                className={cn(
                    'whitespace-nowrap font-mono tabular-nums',
                    look.count,
                    size === 'hero' &&
                        (count.text.length <= 3
                            ? 'text-[calc(52px*var(--ui-text-scale))]'
                            : count.text.length <= 6
                              ? 'text-[calc(40px*var(--ui-text-scale))]'
                              : 'text-display')
                )}
            >
                {count.text}
                {kill && <span className="ml-1 font-sans text-ui font-normal text-fg-3">{unit}</span>}
            </span>
            <span data-calculator-metric={metric + 'Ttk'} className={cn('font-mono tabular-nums', look.time)}>
                {formatDamage(kill?.ttk)}
                {kill?.ttk != null && <span className="ml-0.5 font-sans text-ui-sm font-normal text-fg-3">{tr('unitSeconds')}</span>}
            </span>
        </div>
    );
}

/**
 * 结果第一层：打这个部位要几发、几秒，正面和背后各一组；枪械再答一个弹匣够不够。
 * 近战轻击、满蓄力各一行。装备工坊与攻略伤害估算共用。
 */
export function KillVerdict({results, melee}: {results: DamageResults; melee: boolean}) {
    const {result, backResult, swing, backSwing} = results;
    if (melee && (!swing || swing.error !== undefined)) return <PanelWarning role="status">{tr(swing?.error ?? 'meleeTimingUnavailable')}</PanelWarning>;
    if (!melee && result.error) return <PanelWarning role="status">{tr(result.error)}</PanelWarning>;
    const meleeBack = backSwing && backSwing.error === undefined ? backSwing : undefined;
    const rows =
        melee && swing && swing.error === undefined
            ? (['light', 'charged'] as MeleeAttack[]).map(attack => ({
                  id: attack,
                  label: tr(attack === 'light' ? 'meleeLight' : 'meleeCharged'),
                  front: swing[attack].kill,
                  back: meleeBack?.[attack].kill,
                  reasons: [swing[attack].killReason, meleeBack?.[attack].killReason]
              }))
            : [{id: '', label: '', front: result.kill, back: backResult?.kill, reasons: [result.killReason, backResult?.killReason]}];
    const hasBack = melee ? !!meleeBack : !!backResult,
        unit = tr(melee ? 'unitHits' : 'unitShots');
    const perMagazine = killsPer(result.effectiveClipSize, result.kill?.shots);
    const magazine =
        melee || !result.kill
            ? undefined
            : result.kill.reloads > 0
              ? {tone: 'warn' as const, text: tr('needsReload', {count: wholeCount(result.kill.reloads).text})}
              : perMagazine
                ? {tone: 'ok' as const, text: tr('magazineKills', {count: perMagazine})}
                : undefined;
    const reasons = [
        ...new Set(
            rows
                .flatMap(({reasons: [front, back]}) => [front && tr(front), back && back !== front ? tr('back') + ' · ' + tr(back) : undefined])
                .filter((reason): reason is string => !!reason)
        )
    ];
    const columns = melee
        ? hasBack
            ? 'grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]'
            : 'grid-cols-[auto_minmax(0,1fr)]'
        : hasBack
          ? 'grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]'
          : 'grid-cols-1';
    return (
        <section aria-label={tr('targetResults')} aria-live="polite" data-kill-verdict="" className="grid min-w-0 content-start gap-3">
            <div className={cn('grid min-w-0 items-baseline gap-x-6 gap-y-2', columns)}>
                {melee && <span aria-hidden="true" />}
                <span className="text-ui-sm text-fg-3">{tr('front')}</span>
                {hasBack && <span className="text-ui-sm text-fg-3">{tr('back')}</span>}
                {rows.map(row => (
                    <React.Fragment key={row.id || 'gun'}>
                        {melee && <span className="text-ui-sm font-medium text-fg-2">{row.label}</span>}
                        <KillPair
                            kill={row.front}
                            size={melee ? 'large' : 'hero'}
                            unit={unit}
                            metric={row.id ? row.id + 'Front' : 'front'}
                            label={[row.label, tr('front')].filter(Boolean).join(' · ')}
                        />
                        {hasBack && (
                            <KillPair
                                kill={row.back}
                                size={melee ? 'medium' : 'large'}
                                unit={unit}
                                metric={row.id ? row.id + 'Back' : 'back'}
                                label={[row.label, tr('back')].filter(Boolean).join(' · ')}
                            />
                        )}
                    </React.Fragment>
                ))}
            </div>
            {(magazine || (!melee && result.samples)) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    {magazine && (
                        <Badge variant={magazine.tone} size="md" data-calculator-metric="magazineVerdict">
                            {magazine.text}
                        </Badge>
                    )}
                    {!melee && result.samples && <span className="text-ui-sm text-fg-3">{tr('simulated')}</span>}
                </div>
            )}
            {reasons.map(reason => (
                <PanelWarning key={reason} tone="info">
                    {reason}
                </PanelWarning>
            ))}
        </section>
    );
}

/** 第二层的一格：标签在上，正面数值；有背面时跟一个小号的背面值。 */
export function SupportCell({
    label,
    value,
    back,
    metric,
    title
}: {
    label: string;
    value: React.ReactNode;
    back?: React.ReactNode;
    metric?: string;
    title?: string;
}) {
    return (
        <div className="min-w-0">
            <dt className="text-ui-sm text-fg-3">{label}</dt>
            <dd className="m-0 mt-0.5 flex flex-wrap items-baseline gap-x-2 tabular-nums" data-calculator-metric={metric} title={title}>
                <span className="font-mono text-section font-medium text-fg-1">{value}</span>
                {back != null && (
                    <span className="text-ui-sm text-fg-3">
                        {tr('back')} <span className="font-mono">{back}</span>
                    </span>
                )}
            </dd>
        </div>
    );
}
export function SupportGrid({children, className}: {children: React.ReactNode; className?: string}) {
    return (
        <dl data-calculator-support="" className={cn('m-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-x-6 gap-y-4', className)}>
            {children}
        </dl>
    );
}

/** 结果第二层：撑起结论的数。children 由页面接在后面（例如敌人生命与部位倍率）。 */
export function KillSupport({
    results,
    melee,
    sleeping = false,
    children
}: {
    results: DamageResults;
    melee: boolean;
    sleeping?: boolean;
    children?: React.ReactNode;
}) {
    const {result, backResult, swing, backSwing} = results;
    if (melee) {
        if (!swing || swing.error !== undefined) return children ? <SupportGrid>{children}</SupportGrid> : null;
        const back = backSwing && backSwing.error === undefined ? backSwing : undefined;
        return (
            <SupportGrid>
                {(['light', 'charged'] as MeleeAttack[]).flatMap(attack => {
                    const name = tr(attack === 'light' ? 'meleeLight' : 'meleeCharged');
                    return [
                        <SupportCell
                            key={attack + '-damage'}
                            label={name + ' · ' + tr(sleeping ? 'meleeOpeningDamage' : 'meleeHitDamage')}
                            metric={attack + 'FrontDamage'}
                            value={formatDamage(swing[attack].expectedShotDamage)}
                            back={back && formatDamage(back[attack].expectedShotDamage)}
                        />,
                        <SupportCell
                            key={attack + '-dps'}
                            label={name + ' · ' + tr('targetDps')}
                            metric={attack + 'FrontDps'}
                            value={formatDamage(swing[attack].targetDps)}
                            back={back && formatDamage(back[attack].targetDps)}
                        />
                    ];
                })}
                {children}
            </SupportGrid>
        );
    }
    if (result.error) return children ? <SupportGrid>{children}</SupportGrid> : null;
    const reloads = wholeCount(result.kill?.reloads),
        ammoKills = killsPer(result.totalAmmo, result.kill?.shots);
    return (
        <SupportGrid>
            <SupportCell
                label={tr('column-expectedShotDamage')}
                metric="frontDamage"
                value={formatDamage(result.expectedShotDamage)}
                back={backResult && formatDamage(backResult.expectedShotDamage)}
            />
            <SupportCell
                label={tr('targetDps')}
                metric="frontDps"
                value={formatDamage(result.targetDps)}
                back={backResult && formatDamage(backResult.targetDps)}
            />
            <SupportCell
                label={tr('targetSustainedDps')}
                metric="frontSustainedDps"
                value={formatDamage(result.targetSustainedDps)}
                back={backResult && formatDamage(backResult.targetSustainedDps)}
            />
            <SupportCell
                label={tr('reloads')}
                metric="reloads"
                title={reloads.title}
                value={reloads.text}
                back={backResult && wholeCount(backResult.kill?.reloads).text}
            />
            <SupportCell label={tr('falloff')} metric="falloff" value={formatDamage(result.falloff)} />
            <SupportCell label={tr('effectiveClipSize')} metric="effectiveClipSize" value={formatDamage(result.effectiveClipSize)} />
            <SupportCell label={tr('totalAmmoKills')} metric="totalAmmoKills" value={formatDamage(ammoKills)} />
            {children}
        </SupportGrid>
    );
}

/** 装备工坊的当前目标结果：结论在上，支撑数在下。 */
export function TargetResults({results, melee, sleeping = false}: {results: DamageResults; melee: boolean; sleeping?: boolean}) {
    return (
        <div className="grid gap-5 border-b border-line pb-5">
            <KillVerdict results={results} melee={melee} />
            <KillSupport results={results} melee={melee} sleeping={sleeping} />
        </div>
    );
}

/** 与敌人无关的基础性能：枪械的输出、弹匣与备弹，近战两种出手的伤害与每秒伤害。 */
export function BaseMetrics({results, melee}: {results: DamageResults; melee: boolean}) {
    const {result, swing} = results;
    if (melee && (!swing || swing.error !== undefined)) return null;
    if (!melee && result.error) return null;
    return (
        <section className="mt-6" aria-labelledby="calculator-base-metrics-title">
            <div className="mb-1 flex items-center gap-1.5">
                <h4 id="calculator-base-metrics-title" className="text-ui font-medium text-fg-1">
                    {tr('baseMetrics')}
                </h4>
                <FieldHelp
                    text={
                        melee
                            ? [tr('meleeRules'), tr('meleeTiming')].join('\n\n')
                            : [tr('rules'), tr('timing'), tr('limitations'), result.timingNote ? tr(result.timingNote) : ''].filter(Boolean).join('\n\n')
                    }
                />
            </div>
            {melee && swing && swing.error === undefined ? (
                <dl className="calculator-base-grid m-0 grid gap-x-6">
                    <Metric id="meleeLightDamage" value={swing.light.hitDamage} />
                    <Metric id="meleeLightDps" value={swing.light.dps} />
                    <Metric id="meleeChargedDamage" value={swing.charged.hitDamage} />
                    <Metric id="meleeChargedDps" value={swing.charged.dps} />
                </dl>
            ) : (
                <>
                    <dl className="calculator-base-grid m-0 grid gap-x-6">
                        <Metric id="theoreticalDps" value={result.theoreticalDps} />
                        <Metric id="sustainedDps" value={result.sustainedDps} />
                        <Metric id="magazineDamage" value={result.magazineDamage} />
                        <Metric id="effectiveClipSize" value={result.effectiveClipSize} />
                        <Metric id="reserveAmmo" value={result.reserveAmmo} />
                        <Metric id="reserveDamage" value={result.reserveDamage} />
                        <Metric id="totalAmmo" value={result.totalAmmo} />
                        <Metric id="totalDamage" value={result.totalDamage} />
                    </dl>
                    {result.timingReason && <p className="m-0 mt-2 text-ui-sm text-fg-3">{tr(result.timingReason)}</p>}
                </>
            )}
        </section>
    );
}

/** 射击节奏（枪械）或出手节奏（近战）。 */
export function TimingMetrics({results, stats, melee}: {results: DamageResults; stats: Record<string, unknown>; melee: boolean}) {
    const {result, timing, swing} = results;
    return (
        <section className="mt-6" aria-labelledby="calculator-timing-title" data-calculator-section="timing">
            <div className="mb-1 flex items-center gap-1.5">
                <h4 id="calculator-timing-title" className="text-ui font-medium text-fg-1">
                    {t(melee ? 'workshop.numbers.meleeTiming' : 'workshop.numbers.timing')}
                </h4>
                <FieldHelp text={tr(melee ? 'meleeTiming' : 'timing')} />
            </div>
            {melee ? (
                swing?.error === undefined && swing ? (
                    <dl className="calculator-base-grid m-0 grid gap-x-6">
                        <Metric id="meleeLightInterval" value={swing.timing.lightInterval} unit="s" />
                        <Metric id="meleeChargedFirst" value={swing.timing.chargedFirst} unit="s" />
                        <Metric id="meleeChargedInterval" value={swing.timing.chargedInterval} unit="s" />
                    </dl>
                ) : (
                    <PanelWarning>{tr(swing?.error ?? 'meleeTimingUnavailable')}</PanelWarning>
                )
            ) : timing ? (
                <dl className="calculator-base-grid m-0 grid gap-x-6">
                    <Metric id="firstShotTime" value={Number(stats.SpecialChargetupTime)} unit="s" />
                    <Metric id="shotInterval" value={timing.interval} unit="s" />
                    <Metric id="magazineCycle" value={timing.cycle} unit="s" />
                    <Metric id="reloadFillTime" value={result.reloadFillTime} unit="s" />
                    <Metric id="reloadTime" value={result.reloadTime} unit="s" />
                </dl>
            ) : (
                <PanelWarning>{tr(result.error ?? result.timingReason ?? 'invalidWeapon')}</PanelWarning>
            )}
            {!melee && result.timingNote && <PanelWarning tone="info">{tr(result.timingNote)}</PanelWarning>}
        </section>
    );
}

/** 距离表现对比：固定几档距离加衰减起止点与当前距离，正面 / 背面切换，列可选。点距离把它设成当前距离。 */
export function DistanceComparison({input, onDistance, className}: {input: DamageInput; onDistance: (distance: number) => void; className?: string}) {
    const [side, setSide] = useState('front'),
        [shown, setShown] = useState(['column-expectedShotDamage', 'targetDps', 'column-shots', 'column-ttk']);
    const {stats, kind, preset, scenario, context, backMultiplier} = input;
    const key = JSON.stringify([stats, kind, preset, scenario, context, backMultiplier]);
    const front = useMemo(() => calculateDistanceComparison(stats, preset, scenario, kind, context), [key]);
    const back = useMemo(
        () =>
            backMultiplier === undefined ? [] : calculateDistanceComparison(stats, preset, scenario, kind, {...context, backDamageMultiplier: backMultiplier}),
        [key]
    );
    const columns = comparisonColumns.filter(column => shown.includes(column));
    return (
        <>
            <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-3">
                <ToggleGroup
                    variant="segmented"
                    aria-label={tr('direction')}
                    value={[side]}
                    onValueChange={values => {
                        if (values[0]) setSide(String(values[0]));
                    }}
                >
                    {['front', 'back'].map(value => (
                        <ToggleGroupItem key={value} value={value} disabled={value === 'back' && backMultiplier === undefined}>
                            {tr(value)}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
                <div role="group" aria-label={tr('visibleColumns')} className="flex min-w-0 flex-wrap items-center gap-2" data-comparison-columns="">
                    <span className="inline-flex items-center gap-1 text-ui-sm text-fg-3">
                        <Columns3 aria-hidden="true" className="size-3.5" />
                        {tr('visibleColumns')}
                    </span>
                    <ToggleGroup
                        multiple
                        size="sm"
                        aria-label={tr('visibleColumns')}
                        className="flex-wrap"
                        value={shown}
                        onValueChange={values => setShown(values.map(String))}
                    >
                        {comparisonColumns.map(column => (
                            <ToggleGroupItem key={column} value={column} data-comparison-column={column}>
                                {tr(column)}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </div>
            </div>
            <Table
                className="calculator-distance-table"
                containerProps={{className: className ?? 'distance-comparison', tabIndex: 0, 'aria-label': tr('distanceComparison')}}
            >
                <caption className="sr-only">
                    {tr('distanceComparison')} · {tr(side)}
                </caption>
                <TableHeader>
                    <TableRow className="hover:bg-transparent">
                        <TableHead>{tr('column-distance')}</TableHead>
                        {columns.map(column => (
                            <TableHead key={column} className="text-right">
                                {tr(column)}
                            </TableHead>
                        ))}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {(side === 'back' ? back : front).map(({distance, result: row}) => {
                        const reasons = [
                            ...new Set([row.error, row.killReason, row.timingReason].filter((reason): reason is string => typeof reason === 'string'))
                        ];
                        const cells: Record<string, string> = {
                            'column-falloff': formatDamage(row.falloff),
                            'column-expectedShotDamage': formatDamage(row.expectedShotDamage),
                            targetDps: formatDamage(row.targetDps),
                            targetSustainedDps: formatDamage(row.targetSustainedDps),
                            'column-shots': formatDamage(row.kill?.shots),
                            'column-ttk': formatDamage(row.kill?.ttk) + (row.kill?.ttk != null ? ' s' : ''),
                            reloads: formatDamage(row.kill?.reloads),
                            resource: formatDamage(row.kill?.resource)
                        };
                        const current = distance === scenario.distance;
                        return (
                            <React.Fragment key={distance}>
                                <TableRow
                                    data-comparison-distance={distance}
                                    data-state={current ? 'selected' : undefined}
                                    className={current ? 'distance-current' : undefined}
                                >
                                    <TableHead scope="row" className="p-0">
                                        <Button
                                            variant="ghost"
                                            className="h-auto w-full justify-start gap-2 rounded-none px-3 py-3 text-left font-mono text-ui text-inherit tabular-nums aria-pressed:bg-transparent aria-pressed:text-inherit"
                                            aria-label={tr('useDistance', {distance: formatDamage(distance)})}
                                            aria-pressed={current}
                                            onClick={() => onDistance(distance)}
                                        >
                                            {formatDamage(distance)} m
                                            {current && <span className="font-sans text-ui-sm text-accent-soft-ink">{tr('currentDistance')}</span>}
                                        </Button>
                                    </TableHead>
                                    {columns.map(column => (
                                        <TableCell
                                            key={column}
                                            data-comparison-metric={column}
                                            className="whitespace-nowrap py-3 text-right font-mono tabular-nums"
                                        >
                                            {cells[column]}
                                        </TableCell>
                                    ))}
                                </TableRow>
                                {reasons.length > 0 && (
                                    <TableRow className="hover:bg-transparent">
                                        <TableCell colSpan={columns.length + 1} className="py-2 text-ui-sm text-fg-3">
                                            {reasons.map(reason => tr(reason)).join(' ')}
                                        </TableCell>
                                    </TableRow>
                                )}
                            </React.Fragment>
                        );
                    })}
                </TableBody>
            </Table>
        </>
    );
}
