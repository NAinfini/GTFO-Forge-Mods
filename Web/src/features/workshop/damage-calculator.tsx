import React, {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {ArrowUpRight} from 'lucide-react';
import {Button} from '@/shared/ui/button.tsx';
import {LoadingCard} from '@/shared/ui/loading-state.tsx';
import {SelectField} from '@/shared/ui/select.tsx';
import {Switch} from '@/shared/ui/switch.tsx';
import {PanelBody, PanelSection, PanelWarning} from '@/shared/ui/panel-section.tsx';
import {PropertyRow} from '@/shared/ui/property-row.tsx';
import {StatNumber} from './workshop-number.tsx';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '@/shared/ui/tabs.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '@/shared/ui/table.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {documentKeyId, type DocumentListEntry, type DocumentStore} from '../../shared/storage/document-store.ts';
import {openLibraryDocuments} from '../../shared/storage/document-library.ts';
import {enemyProjectIds} from '../../shared/storage/enemy-drafts.ts';
import {BaseMetrics, DistanceComparison, TargetResults, TimingMetrics, formatDamage, useDamageResults, type DamageInput} from './damage-readout.tsx';
import {presetLabel, presetPartLabel} from './enemy-preset-copy.ts';
import {scenarioParts, scenarioPartId, type WeaponScenario} from './weapon-scenario.ts';
import {builtinEnemyPresets} from '../../forge/enemy/enemy-defaults.ts';
import {enemyBackMultiplier, validateEnemyPreset, type EnemyPreset} from '../../forge/enemy/enemy-presets.ts';
import type {WorkshopState} from '../../forge/equipment/workshop-data.ts';
import {notify} from '../../shared/ui/toast.tsx';
import type {WeaponCalculationContext} from './weapon-context.ts';
import type {MeleeCalculationContext} from './melee-calculator.ts';
import {finiteSingle} from '../../forge/map/map-room-point.ts';
import {nativeSingleMax} from '../../forge/native-single.ts';
import {cn} from '../../shared/lib/utils.ts';
import {formatNumber} from '../../shared/i18n/format.ts';
import {errorMessage} from '../../forge/json.ts';

const tr = (key: string, params?: Record<string, string | number>) => t('workshop.calculator.' + key, params);

type NumericProps = {id: string; label: string; max?: number; min?: number; unit?: string} & (
    | {allowEmpty: true; value: number | undefined; onChange: (value: number | undefined) => void}
    | {allowEmpty?: false; value: number; onChange: (value: number) => void}
);
/** 场景里的一个数：一行一个，超出范围的值照样收下并标红（计算会说明为什么算不出来）。 */
function Numeric(props: NumericProps) {
    const {id, label, max = nativeSingleMax, min = 0, value, unit} = props,
        invalid = value !== undefined && (!finiteSingle(value) || value < min || value > max);
    const change = (next: number | null) => {
        if (next === null) {
            if (props.allowEmpty) props.onChange(undefined);
            else props.onChange(Number.NaN);
        } else props.onChange(next);
    };
    return (
        <PropertyRow label={label}>
            <StatNumber
                id={id}
                value={value === undefined || Number.isNaN(value) ? null : value}
                min={min}
                max={max}
                unit={unit}
                invalid={invalid}
                format={{useGrouping: false, maximumFractionDigits: 6}}
                onValueChange={change}
            />
        </PropertyRow>
    );
}

/** 同一装备的数值表现：共享场景常驻，只有当前结果页参与渲染。敌人预设在敌人工坊编辑。 */
export function DamageCalculator({
    stats,
    kind,
    context,
    melee,
    combat,
    equipmentName,
    renderOverview,
    renderKills
}: {
    stats: WorkshopState['stats'];
    kind: string;
    context: WeaponCalculationContext;
    melee?: MeleeCalculationContext;
    combat: WeaponScenario;
    equipmentName: string;
    renderOverview: (sleeping: boolean) => React.ReactNode;
    renderKills: () => React.ReactNode;
}) {
    useSyncExternalStore(onLanguageChange, getLanguage);
    // 场景与选中的敌人是工坊共用的一份（`weapon-scenario.ts`），性能面板上的那一行结果读的是同一个。
    const {scenario, enemyKey: selected, preset} = combat;
    const [initialization, setInitialization] = useState(0),
        [ready, setReady] = useState(false),
        [rows, setRows] = useState<DocumentListEntry[]>([]),
        [linked, setLinked] = useState<ReadonlySet<string>>(new Set());
    const [tab, setTab] = useState('metrics');
    const targetEnabled = kind === 'weapon' || kind === 'melee' || kind === 'sentry';
    const calculationContext = {...context, ...combat.optionsFor(context)},
        {ammoCapacity, fps} = calculationContext;
    const store = useRef<DocumentStore<EnemyPreset> | null>(null),
        generation = useRef(0),
        selectionRequest = useRef(0);
    const [targetSleeping, setTargetSleeping] = useState(false);
    const builtins = builtinEnemyPresets.map(p => ({key: 'builtin:' + p.id, name: p.name, preset: p}));
    // 计算器只用敌人工程生成的投影（I-ENEMY-PRESET）：没有对应敌人工程的预设记录不作为选项。
    const enemyLabel = (row: {key: string; name: string}) => {
        const found = builtins.find(item => item.key === row.key);
        return found ? presetLabel(found.preset) : row.name || tr('untitled');
    };
    const choices = [...builtins, ...rows.filter(row => linked.has(documentKeyId(row.key)))];
    const backMultiplier = enemyBackMultiplier(preset);
    const fail = (value: unknown) => notify(errorMessage(value), {id: 'damage-calculator-error'});
    const presetOf = (value: unknown): EnemyPreset | undefined => {
        if (value == null) return;
        try {
            return validateEnemyPreset(value);
        } catch {
            return;
        }
    };
    async function select(id: string) {
        const request = ++selectionRequest.current,
            epoch = generation.current,
            raw = builtins.find(row => row.key === id)?.preset ?? (await store.current?.get(id));
        if (epoch !== generation.current || request !== selectionRequest.current) return;
        const value = presetOf(raw);
        if (!value) throw Error(tr('invalidPreset'));
        combat.setEnemy(id, value);
    }
    const update = (change: (value: {scenario: typeof scenario}) => {scenario: typeof scenario}) => combat.setScenario(change({scenario}).scenario);
    useEffect(() => {
        if (!targetEnabled) return;
        let disposed = false,
            off: (() => void) | undefined;
        void (async () => {
            try {
                const value = await openLibraryDocuments('enemy-preset');
                if (disposed) {
                    value.close();
                    return;
                }
                store.current = value;
                const list = await value.list();
                if (disposed) return;
                setRows(list);
                // 预设与敌人工程共用 id：只有这台设备上真有这个敌人工程，才给“编辑”链接。
                const relink = () =>
                    enemyProjectIds().then(
                        ids => {
                            if (!disposed) setLinked(ids);
                        },
                        () => {}
                    );
                void relink();
                off = value.subscribe(entry => {
                    if (disposed || !entry) return;
                    void relink();
                    setRows(old => {
                        const at = old.findIndex(row => row.key === entry.key),
                            row: DocumentListEntry = {
                                key: entry.key,
                                id: entry.id,
                                name: entry.name,
                                updatedAt: entry.updatedAt,
                                source: at >= 0 ? old[at].source : ''
                            };
                        return at < 0 ? [...old, row] : old.map((current, index) => (index === at ? row : current));
                    });
                });
            } catch (error) {
                if (!disposed) fail(error);
            } finally {
                if (!disposed) setReady(true);
            }
        })();
        return () => {
            disposed = true;
            generation.current++;
            off?.();
            store.current?.close();
            store.current = null;
        };
    }, [initialization, targetEnabled]);
    const available = scenarioParts(preset, scenario),
        partId = scenarioPartId(preset, scenario);
    const input: DamageInput = {
        stats,
        kind,
        preset,
        scenario: {...scenario, partId},
        context: calculationContext,
        melee,
        sleeping: targetSleeping,
        backMultiplier
    };
    const results = useDamageResults(input);
    const fmt = formatDamage;
    const chooseMode = (mode: 'body' | 'weakspot' | 'custom') => update(value => ({...value, scenario: {...value.scenario, mode, partId: ''}}));
    const hitPart = available.find(part => part.id === partId);
    const scenarioLine = (
        <p data-calculator-context="" aria-live="polite" className="m-0 flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1 py-3 text-ui-sm text-fg-3">
            <strong data-calculator-equipment="" className="text-ui font-medium text-fg-1">
                {equipmentName}
            </strong>
            {targetEnabled && preset && (
                <>
                    <span>{selected.startsWith('builtin:') ? presetLabel(preset) : preset.name}</span>
                    <span>
                        {[
                            scenario.mode === 'custom' ? tr('mode-custom') : hitPart ? presetPartLabel(hitPart, selected.startsWith('builtin:')) : '',
                            ...(melee ? [] : [fmt(scenario.distance) + ' m']),
                            fmt(scenario.accuracy) + '%'
                        ].join(' · ')}
                    </span>
                </>
            )}
        </p>
    );
    return (
        <Tabs value={tab} onValueChange={value => setTab(String(value))} className="h-full min-h-0 gap-0">
            <header className="min-w-0 shrink-0 border-b border-line px-3">
                {scenarioLine}
                <TabsList aria-label={t('workshop.stats.performance')} className="shrink-0 gap-4 overflow-x-auto">
                    <TabsTrigger value="metrics" className="px-0">
                        {tr('weaponMetrics')}
                    </TabsTrigger>
                    {targetEnabled && !melee && (
                        <TabsTrigger value="distance" className="px-0">
                            {tr('distanceComparison')}
                        </TabsTrigger>
                    )}
                </TabsList>
            </header>
            <div
                className={cn(
                    'damage-calculator grid flex-1 min-h-0 auto-rows-max grid-cols-[minmax(0,1fr)] overflow-y-auto overscroll-contain md:auto-rows-auto md:grid-rows-[minmax(0,1fr)] md:overflow-hidden',
                    targetEnabled && 'md:grid-cols-[280px_minmax(0,1fr)]'
                )}
            >
                {targetEnabled && (
                    <PanelBody
                        data-calculator-pane="scenario"
                        aria-label={tr('scenarioSettings')}
                        className="calculator-settings min-h-0 min-w-0 content-start border-b border-line bg-page p-3 md:overflow-y-auto md:overscroll-contain md:border-r md:border-b-0"
                    >
                        {!ready ? (
                            <LoadingCard label={tr('loading')} />
                        ) : (
                            <>
                                {!store.current && (
                                    <Button variant="outline" onClick={() => setInitialization(value => value + 1)}>
                                        {t('documents.retry')}
                                    </Button>
                                )}
                                {/* 目标敌人就是敌人预设：所有武器共用，生命值和部位统一到敌人编辑器里改。 */}
                                <PanelSection
                                    title={tr('scenarioSettings')}
                                    help={tr(scenario.mode === 'custom' ? 'distributionHelp' : 'accuracyHelp')}
                                    actions={
                                        <Button
                                            variant="link"
                                            size="xs"
                                            nativeButton={false}
                                            render={
                                                <a
                                                    href={
                                                        selected && linked.has(documentKeyId(selected))
                                                            ? `/enemy-editor?project=${encodeURIComponent(documentKeyId(selected))}`
                                                            : '/enemy-editor'
                                                    }
                                                    data-action="edit-enemy-presets"
                                                />
                                            }
                                        >
                                            {t('workshop.numbers.editTarget')}
                                            <ArrowUpRight />
                                        </Button>
                                    }
                                >
                                    <PropertyRow label={tr('preset')} help={t('workshop.presets.help')}>
                                        <SelectField
                                            inline
                                            popupClassName="enemy-preset-popup max-h-[min(20rem,var(--available-height))]"
                                            id="enemy-preset"
                                            label={tr('preset')}
                                            value={selected}
                                            disabled={!choices.length}
                                            onValueChange={id => {
                                                if (choices.some(row => row.key === id)) void select(id).catch(fail);
                                            }}
                                            items={choices.map(row => ({
                                                value: row.key,
                                                label: enemyLabel(row),
                                                group: row.key.startsWith('builtin:') ? tr('builtin') : tr('custom')
                                            }))}
                                        />
                                    </PropertyRow>
                                    {kind === 'sentry' && (
                                        <PropertyRow label={tr('sentryAim')} help={tr('sentryAimHelp')}>
                                            <span data-sentry-aim={context.sentryAimTarget ?? 'unknown'}>
                                                {tr(
                                                    context.sentryAimTarget === 'head'
                                                        ? 'sentryAimHead'
                                                        : context.sentryAimTarget === 'body'
                                                          ? 'sentryAimBody'
                                                          : 'sentryAimUnknown'
                                                )}
                                            </span>
                                        </PropertyRow>
                                    )}
                                    {preset && (
                                        <>
                                            <PropertyRow label={tr('mode')}>
                                                <SelectField
                                                    inline
                                                    id="enemy-mode"
                                                    label={tr('mode')}
                                                    value={scenario.mode}
                                                    onValueChange={value => {
                                                        if (value === 'body' || value === 'weakspot' || value === 'custom') chooseMode(value);
                                                    }}
                                                    items={['body', 'weakspot', 'custom'].map(value => ({value, label: tr('mode-' + value)}))}
                                                />
                                            </PropertyRow>
                                            {scenario.mode === 'custom' && (
                                                <HitWeightTable preset={preset} builtin={selected.startsWith('builtin:')} combat={combat} />
                                            )}
                                            {scenario.mode !== 'custom' && (
                                                <PropertyRow label={tr('hitPart')}>
                                                    <SelectField
                                                        inline
                                                        id="enemy-part"
                                                        label={tr('hitPart')}
                                                        value={partId}
                                                        disabled={!available.length}
                                                        onValueChange={value => {
                                                            if (available.some(part => part.id === value))
                                                                update(lib => ({...lib, scenario: {...lib.scenario, partId: value}}));
                                                        }}
                                                        items={available.map(part => ({
                                                            value: part.id,
                                                            label: presetPartLabel(part, selected.startsWith('builtin:')) || tr('untitled')
                                                        }))}
                                                    />
                                                </PropertyRow>
                                            )}
                                            {!melee && (
                                                <Numeric
                                                    id="enemy-distance"
                                                    label={tr('distance')}
                                                    unit="m"
                                                    value={scenario.distance}
                                                    onChange={distance => update(value => ({...value, scenario: {...value.scenario, distance}}))}
                                                />
                                            )}
                                            <Numeric
                                                id="enemy-accuracy"
                                                label={tr('accuracy')}
                                                unit="%"
                                                value={scenario.accuracy}
                                                max={100}
                                                onChange={accuracy => update(value => ({...value, scenario: {...value.scenario, accuracy}}))}
                                            />
                                            {melee && (
                                                <PropertyRow label={tr('targetSleeping')}>
                                                    <Switch inline id="melee-target-sleeping" checked={targetSleeping} onCheckedChange={setTargetSleeping} />
                                                </PropertyRow>
                                            )}
                                        </>
                                    )}
                                </PanelSection>
                                {!melee && (
                                    <PanelSection title={tr('calculationSettings')} help={tr('capacityHelp')}>
                                        <Numeric id="calculator-fps" label={tr('fps')} value={fps} min={1} max={1000} onChange={combat.setFps} />
                                        <Numeric
                                            id="calculator-capacity"
                                            label={tr('ammoCapacity')}
                                            allowEmpty
                                            value={ammoCapacity}
                                            onChange={value => combat.setAmmoCapacity(context, value)}
                                        />
                                    </PanelSection>
                                )}
                            </>
                        )}
                    </PanelBody>
                )}
                <section data-calculator-pane="results" aria-label={tr('weaponMetrics')} className="calculator-output min-h-0 min-w-0 bg-panel p-5 md:p-6">
                    {targetEnabled && combat.error && <PanelWarning role="status">{tr(combat.error)}</PanelWarning>}
                    {/* 「武器指标」一页从上到下：当前目标（正面与背面同一张表）、基础性能、和原版比、各原版敌人、射击节奏。 */}
                    <TabsContent
                        value="metrics"
                        className="min-h-0 pt-4 md:flex-1 md:overflow-y-auto md:overscroll-contain md:pr-3 md:[scrollbar-gutter:stable]"
                        data-calculator-metrics=""
                    >
                        {targetEnabled && (
                            <>
                                {(preset || (melee ? results.swing?.error !== undefined : !!results.result.error)) && (
                                    <TargetResults results={results} melee={!!melee} sleeping={targetSleeping} />
                                )}
                                <BaseMetrics results={results} melee={!!melee} />
                            </>
                        )}
                        <section className={cn(targetEnabled && 'mt-6')} aria-label={t('workshop.numbers.overview')} data-calculator-section="overview">
                            {tab === 'metrics' && renderOverview(targetSleeping)}
                        </section>
                        {targetEnabled && (
                            <section className="mt-6" aria-labelledby="calculator-kills-title" data-calculator-section="kills">
                                <div className="mb-1 flex items-center gap-1.5">
                                    <h4 id="calculator-kills-title" className="text-ui font-medium text-fg-1">
                                        {t('workshop.numbers.kills')}
                                    </h4>
                                    <FieldHelp text={t('glance.kills.help')} />
                                </div>
                                {tab === 'metrics' && renderKills()}
                            </section>
                        )}
                        {targetEnabled && <TimingMetrics results={results} stats={stats} melee={!!melee} />}
                    </TabsContent>
                    <TabsContent value="distance" className="min-h-0 pt-4 md:flex md:flex-1 md:flex-col">
                        {tab === 'distance' && (
                            <DistanceComparison
                                input={input}
                                onDistance={distance => update(value => ({...value, scenario: {...value.scenario, distance}}))}
                                className="distance-comparison min-h-0 md:flex-1 md:overflow-y-auto md:pr-3 md:[scrollbar-gutter:stable]"
                            />
                        )}
                    </TabsContent>
                </section>
            </div>
        </Tabs>
    );
}

/** 自定义命中分布的权重表：每个部位一行，权重只存在这台浏览器里（不进敌人作品，也不进装备作品）；占比按权重算。 */
function HitWeightTable({preset, builtin, combat}: {preset: EnemyPreset; builtin: boolean; combat: WeaponScenario}) {
    const total = preset.parts.reduce((sum, part) => sum + part.weight, 0);
    const share = (weight: number) => (total > 0 ? formatNumber(weight / total, {style: 'percent', maximumFractionDigits: 1}) : '—');
    return (
        <div data-hit-weights="" className="grid min-w-0 gap-1 pt-1">
            <Table aria-label={tr('hitWeights')} className="table-fixed" containerProps={{className: 'min-w-0'}}>
                <colgroup>
                    <col />
                    <col className="w-[6.5rem]" />
                    <col className="w-[3.5rem]" />
                </colgroup>
                <TableHeader>
                    <TableRow className="hover:bg-transparent">
                        <TableHead className="h-7 pl-0 text-ui-sm">{tr('hitPart')}</TableHead>
                        <TableHead className="h-7 text-ui-sm">{tr('hitWeight')}</TableHead>
                        <TableHead className="h-7 pr-0 text-right text-ui-sm">{tr('hitShare')}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {preset.parts.map(part => {
                        const label = presetPartLabel(part, builtin) || tr('untitled');
                        return (
                            <TableRow key={part.id} data-hit-weight={part.id} className="hover:bg-transparent">
                                <TableHead scope="row" className="py-1 pl-0 text-ui-sm font-normal text-fg-2">
                                    <span className="block truncate" title={label}>
                                        {label}
                                    </span>
                                </TableHead>
                                <TableCell className="py-1">
                                    <StatNumber
                                        aria-label={tr('hitWeightFor', {part: label})}
                                        value={part.weight}
                                        min={0}
                                        step={1}
                                        smallStep={0.1}
                                        format={{useGrouping: false, maximumFractionDigits: 3}}
                                        invalid={!Number.isFinite(part.weight) || part.weight < 0}
                                        onValueChange={value =>
                                            combat.setHitWeight(part.id, value === null || !Number.isFinite(value) || value < 0 ? 1 : value)
                                        }
                                    />
                                </TableCell>
                                <TableCell className="py-1 pr-0 text-right font-mono text-ui-sm tabular-nums text-fg-3">{share(part.weight)}</TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
            {total <= 0 && <PanelWarning tone="danger">{tr('zeroWeight')}</PanelWarning>}
        </div>
    );
}
