import {useMemo, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ChevronsUpDown} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {Badge} from '../../shared/ui/badge.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {SelectField, type SelectItem} from '../../shared/ui/select.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '../../shared/ui/table.tsx';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '../../shared/ui/tabs.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {enemyBackMultiplier, type CombatScenario, type EnemyPart, type EnemyPreset} from '../../forge/enemy/enemy-presets.ts';
import {createState} from '../../forge/equipment/workshop-data.ts';
import {localText} from '../../shared/i18n/local-text.ts';
import {Thumb} from '../level-guide/guide-parts.tsx';
import {guideCombatAllowsSleeping, type GuideCombatEquipment, type GuideCombatEnemy} from '../level-guide/guide-combat-data.ts';
import {guideCombatQuery, type GuideCombatReference} from '../level-guide/guide-combat-reference.ts';
import {CombatEnemyDetails, CombatFields, combatNumber as number, combatPanel as panel} from '../level-guide/guide-combat-parts.tsx';
import {guideEnemyPartName, guideEnemyStatsCopy} from '../level-guide/guide-enemy-stats.ts';
import {calculateWeapon} from '../workshop/weapon-calculator.ts';
import {calculateMelee} from '../workshop/melee-calculator.ts';
import {
    BaseMetrics,
    DistanceComparison,
    KillSupport,
    KillVerdict,
    SupportCell,
    TimingMetrics,
    formatDamage,
    useDamageResults,
    wholeCount,
    type DamageInput
} from '../workshop/damage-readout.tsx';
import {StatSheet} from '../workshop/workshop-stats.tsx';
import {weaponKillTable} from '../workshop/weapon-glance.ts';
import {WeaponKillTable} from '../workshop/weapon-kill-table.tsx';
import {useToolHandle} from './toolbox-assistant.ts';

// 伤害计算器：任选一把原版武器或近战、一个原版敌人，看几发几秒杀、打哪个部位最快，以及各部位、各距离、全部敌人的完整数据。
// 与装备工坊里跟着正在改的枪联动的伤害估算不同，这里只读原版数值；命中结算全部交给工坊的同一套计算器。

const tr = (key: string, options?: Record<string, unknown>) => t('toolbox.damage.' + key, options);
const calc = (key: string) => t('workshop.calculator.' + key);
const cell = (value: number | null | undefined, unit = '') => formatDamage(value) + (value != null && Number.isFinite(value) && unit ? ' ' + unit : '');
const scenarioFor = (part: EnemyPart, distance: number, accuracy: number): CombatScenario => ({
    mode: part.weakspot ? 'weakspot' : 'body',
    partId: part.id,
    distance,
    accuracy
});

function partLabel(part: EnemyPart, enemy: GuideCombatEnemy) {
    return localText(guideEnemyPartName(enemy, part)) + (part.id === 'head' && !part.weakspot ? ' · ' + localText(guideEnemyStatsCopy.noPrecision) : '');
}

/** 打一个部位的结果。枪械一项；近战轻击、满蓄力两项。 */
interface Outcome {
    damage?: number;
    shots?: number;
    ttk?: number | null;
}
interface PartRow {
    part: EnemyPart;
    front: Outcome[];
    back?: Outcome[];
}

/** 同一把武器、同一距离与命中率，逐个部位算正面与背面：部位选择与各部位明细共用。 */
function usePartRows(input: DamageInput): PartRow[] {
    const {stats, kind, preset, scenario, context, melee, sleeping, backMultiplier} = input;
    return useMemo(
        () =>
            (preset?.parts ?? []).map(part => {
                const hit = scenarioFor(part, scenario.distance, scenario.accuracy);
                if (melee) {
                    const swing = (back: boolean): Outcome[] => {
                        const value = calculateMelee(stats, preset, hit, {
                            ...melee,
                            sleeping,
                            ...(back && backMultiplier !== undefined ? {backDamageMultiplier: backMultiplier} : {})
                        });
                        return (['light', 'charged'] as const).map(attack =>
                            value.error === undefined
                                ? {damage: value[attack].expectedShotDamage, shots: value[attack].kill?.shots, ttk: value[attack].kill?.ttk}
                                : {}
                        );
                    };
                    return {part, front: swing(false), back: backMultiplier === undefined ? undefined : swing(true)};
                }
                const shot = (back: boolean): Outcome[] => {
                    const value = calculateWeapon(
                        stats,
                        preset,
                        hit,
                        kind,
                        back && backMultiplier !== undefined ? {...context, backDamageMultiplier: backMultiplier} : context
                    );
                    return [{damage: value.expectedShotDamage, shots: value.kill?.shots, ttk: value.kill?.ttk}];
                };
                return {part, front: shot(false), back: backMultiplier === undefined ? undefined : shot(true)};
                // eslint-disable-next-line react-hooks/exhaustive-deps
            }),
        [JSON.stringify([stats, kind, preset, scenario.distance, scenario.accuracy, context, melee, sleeping, backMultiplier])]
    );
}

/**
 * 选部位就是看哪个部位最快：每个部位一行，条越长越快（按正面击杀发数），最快的标绿，选中的标琥珀。
 * 近战按轻击排，后面跟重击刀数。
 */
function PartPicker({
    rows,
    enemy,
    selected,
    onSelect,
    melee
}: {
    rows: PartRow[];
    enemy: GuideCombatEnemy;
    selected: string;
    onSelect: (id: string) => void;
    melee: boolean;
}) {
    const lead = (row: PartRow) => row.front[0]?.shots;
    const counts = rows.map(lead).filter((value): value is number => value !== undefined && Number.isFinite(value) && value > 0);
    // 最快的标绿条；只有一个部位最快时再加「最快」，几个并列时绿条已经说明了。
    const best = counts.length ? Math.min(...counts) : undefined,
        uniform = counts.length === rows.length && counts.every(value => value === best);
    const single = counts.filter(value => value === best).length === 1;
    const unit = calc(melee ? 'unitHits' : 'unitShots');
    return (
        <div role="group" aria-label={tr('choosePart')} data-part-picker="" className="grid min-w-0 content-start gap-1">
            <span aria-hidden="true" className="mb-1 text-ui-sm text-fg-3">
                {tr('choosePart')}
            </span>
            {rows.map(row => {
                const shots = lead(row),
                    chosen = row.part.id === selected,
                    known = shots !== undefined && Number.isFinite(shots) && shots > 0;
                const fastest = !uniform && known && shots === best,
                    charged = melee ? row.front[1]?.shots : undefined;
                return (
                    <button
                        key={row.part.id}
                        type="button"
                        aria-pressed={chosen}
                        data-part={row.part.id}
                        onClick={() => onSelect(row.part.id)}
                        className={cn(
                            'grid min-h-control w-full grid-cols-[minmax(0,11rem)_minmax(3rem,1fr)_minmax(5.5rem,auto)] items-center gap-3 rounded-control border px-3 py-1.5 text-left transition-colors duration-(--ui-dur-fast) outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent max-[480px]:grid-cols-[minmax(0,7rem)_minmax(2rem,1fr)_auto]',
                            chosen ? 'border-accent-line bg-accent-soft' : 'border-transparent hover:bg-hover'
                        )}
                    >
                        <span className="flex min-w-0 items-baseline gap-2">
                            <span title={partLabel(row.part, enemy)} className={cn('truncate text-ui text-fg-1', chosen && 'font-semibold')}>
                                {partLabel(row.part, enemy)}
                            </span>
                            <span className="shrink-0 font-mono text-ui-sm text-fg-3 tabular-nums">×{number(row.part.multiplier)}</span>
                        </span>
                        <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-inset">
                            <span
                                className={cn('block h-full rounded-full', fastest ? 'bg-ok' : chosen ? 'bg-accent' : 'bg-line-strong')}
                                style={{width: known && best ? Math.max(4, (best / shots) * 100) + '%' : '0%'}}
                            />
                        </span>
                        <span className="flex items-baseline justify-end gap-2 whitespace-nowrap font-mono tabular-nums">
                            {fastest && single && (
                                <Badge variant="ok" size="sm" className="self-center font-sans">
                                    {tr('fastestPart')}
                                </Badge>
                            )}
                            <span className="text-ui font-medium text-fg-1">
                                {wholeCount(shots).text}
                                <span className="ml-0.5 font-sans text-ui-sm font-normal text-fg-3">{known ? unit : ''}</span>
                            </span>
                            {melee && (
                                <span className="text-ui-sm text-fg-3">
                                    <span className="font-sans">{tr('chargedShort')}</span> {wholeCount(charged).text}
                                </span>
                            )}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

/** 各部位明细：倍率、耐久与正面 / 背面的每枪伤害、发数、时间。 */
function PartTable({rows, enemy, selected, melee}: {rows: PartRow[]; enemy: GuideCombatEnemy; selected: string; melee: boolean}) {
    const metrics = melee
        ? ([
              {label: calc('meleeHits'), key: 'shots', unit: ''},
              {label: calc('column-ttk'), key: 'ttk', unit: 's'}
          ] as const)
        : ([
              {label: calc('column-expectedShotDamage'), key: 'damage', unit: ''},
              {label: calc('shots'), key: 'shots', unit: ''},
              {label: calc('ttk'), key: 'ttk', unit: 's'}
          ] as const);
    const groups = melee
        ? ([
              [0, false],
              [0, true],
              [1, false],
              [1, true]
          ] as const)
        : ([
              [0, false],
              [0, true]
          ] as const);
    const groupLabel = ([attack, back]: readonly [number, boolean]) =>
        (melee ? calc(attack ? 'meleeCharged' : 'meleeLight') + ' · ' : '') + calc(back ? 'back' : 'front');
    return (
        <Table className="min-w-[46rem]" containerProps={{className: 'rounded-control border border-line bg-panel overscroll-x-contain'}} data-part-table="">
            <TableHeader>
                <TableRow className="hover:bg-transparent">
                    <TableHead rowSpan={2} className="sticky left-0 z-20 min-w-40 bg-panel align-bottom">
                        {tr('choosePart')}
                    </TableHead>
                    <TableHead rowSpan={2} className="whitespace-nowrap text-right align-bottom">
                        {tr('partMultiplier')}
                    </TableHead>
                    <TableHead rowSpan={2} className="whitespace-nowrap text-right align-bottom">
                        {tr('partHealth')}
                    </TableHead>
                    {groups.map(group => (
                        <TableHead key={groupLabel(group)} colSpan={metrics.length} className="whitespace-nowrap border-l border-line text-center text-fg-1">
                            {groupLabel(group)}
                        </TableHead>
                    ))}
                </TableRow>
                <TableRow className="hover:bg-transparent">
                    {groups.flatMap(group =>
                        metrics.map((metric, index) => (
                            <TableHead
                                key={groupLabel(group) + metric.label}
                                className={cn('whitespace-nowrap text-right', index === 0 && 'border-l border-line')}
                            >
                                {metric.label}
                            </TableHead>
                        ))
                    )}
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map(row => (
                    <TableRow key={row.part.id} data-part={row.part.id} data-state={row.part.id === selected ? 'selected' : undefined}>
                        <TableCell className="sticky left-0 z-10 whitespace-nowrap bg-panel font-medium text-fg-2">{partLabel(row.part, enemy)}</TableCell>
                        <TableCell className="whitespace-nowrap text-right font-mono tabular-nums">{cell(row.part.multiplier, '×')}</TableCell>
                        <TableCell className="whitespace-nowrap text-right font-mono tabular-nums">
                            {row.part.hp === undefined ? '—' : cell(row.part.hp, 'HP')}
                        </TableCell>
                        {groups.flatMap(([attack, back]) =>
                            metrics.map((metric, index) => (
                                <TableCell
                                    key={attack + String(back) + metric.key}
                                    className={cn('whitespace-nowrap text-right font-mono tabular-nums', index === 0 && 'border-l border-line')}
                                >
                                    {cell((back ? row.back : row.front)?.[attack]?.[metric.key], metric.unit)}
                                </TableCell>
                            ))
                        )}
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

/**
 * 默认部位：躯干能正常击杀就选躯干；躯干倍率极低（护甲本体）或击杀发数比最快部位多出 4 倍以上
 * （再打下去也不会有人去打它，如母体的护甲身体对肿瘤），就选击杀最快的部位。
 */
function defaultPartId(rows: PartRow[]): string {
    const shots = (row: PartRow) => row.front[0]?.shots,
        killable = rows.filter(row => {
            const value = shots(row);
            return value !== undefined && Number.isFinite(value) && value > 0;
        });
    if (!killable.length) return rows[0]!.part.id;
    const fastest = killable.reduce((best, row) => (shots(row)! < shots(best)! ? row : best));
    const body = killable.find(row => row.part.id === 'body');
    return body && body.part.multiplier >= 0.1 && shots(body)! <= shots(fastest)! * 4 ? body.part.id : fastest.part.id;
}

/** 主角选择卡：大图 + 大号名字；整张卡片是一个可搜索的下拉，透明的下拉铺满卡片接收点击与键盘。 */
function HeroPicker({
    thumbnail,
    alt,
    name,
    sub,
    label,
    value,
    onChange,
    items
}: {
    thumbnail: string | null;
    alt: string;
    name: string;
    sub?: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    items: SelectItem[];
}) {
    return (
        <div
            className={cn(
                panel,
                'group relative grid min-h-36 min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-5 p-3 pr-5 transition-colors hover:border-line-strong focus-within:outline-2 focus-within:outline-solid focus-within:outline-accent max-[600px]:min-h-28 max-[600px]:gap-3'
            )}
            data-hero-picker=""
        >
            <Thumb src={thumbnail} alt={alt} size="hero" />
            <div className="grid min-w-0 gap-1">
                <span className="text-[1.75rem] font-semibold leading-tight text-fg-1 [overflow-wrap:anywhere] max-[600px]:text-xl">{name}</span>
                {sub && <span className="text-ui text-fg-3 [overflow-wrap:anywhere]">{sub}</span>}
            </div>
            <ChevronsUpDown aria-hidden="true" className="size-5 text-fg-3 group-hover:text-fg-1" />
            <SelectField
                searchable
                label={label}
                value={value}
                onValueChange={onChange}
                items={items}
                className="absolute inset-0 z-10 opacity-0 [&_[data-slot=combobox-input-group]]:h-full [&_[data-slot=combobox-input]]:cursor-pointer [&_[data-slot=combobox]]:h-full"
                popupClassName="max-h-[min(28rem,70vh)]"
            />
        </div>
    );
}

function DamageComparison({data}: {data: GuideCombatReference}) {
    const equipment = [...data.guns, ...data.melee],
        targets = data.enemies.filter(enemy => enemy.preset?.parts.length);
    const [equipmentId, setEquipmentId] = useState('');
    const [enemyId, setEnemyId] = useState('');
    const [partId, setPartId] = useState('');
    // 距离、命中率、睡眠和部位一样放在这里：换武器或敌人时 CalculatorBody 会重新挂载，放在它里面的值会回到默认。
    const [distance, setDistance] = useState('10'),
        [accuracy, setAccuracy] = useState('100'),
        [sleeping, setSleeping] = useState(false);
    const selected = equipment.find(row => String(row.id) === equipmentId) ?? equipment[0];
    const enemy = targets.find(row => row.id === enemyId) ?? targets[0];
    if (!selected || !enemy?.preset) return null;
    const thumb = (src: string | null, alt: string) => <Thumb src={src} alt={alt} size="mini" />;
    return (
        <>
            <div className="mb-4 grid grid-cols-2 gap-3 max-[700px]:grid-cols-1" data-calculator-matchup="">
                <HeroPicker
                    thumbnail={selected.models[0]!.thumbnail}
                    alt={selected.models[0]!.name}
                    name={localText(selected.name)}
                    sub={selected.models[0]!.name}
                    label={tr('chooseWeapon')}
                    value={String(selected.id)}
                    onChange={setEquipmentId}
                    items={equipment.map(row => ({
                        value: String(row.id),
                        label: localText(row.name) + ' · ' + row.models[0]!.name,
                        icon: thumb(row.models[0]!.thumbnail, row.models[0]!.name),
                        group: t('toolbox.slot.' + row.slot)
                    }))}
                />
                <HeroPicker
                    thumbnail={enemy.thumbnail}
                    alt={localText(enemy.name)}
                    name={localText(enemy.name)}
                    label={tr('chooseEnemy')}
                    value={enemy.id}
                    onChange={setEnemyId}
                    items={targets.map(row => ({value: row.id, label: localText(row.name), icon: thumb(row.thumbnail, localText(row.name))}))}
                />
            </div>
            <CalculatorBody
                key={selected.id + '|' + enemy.id}
                manualPartId={partId}
                onPart={setPartId}
                scenarioInput={{distance, accuracy, sleeping, setDistance, setAccuracy, setSleeping}}
                data={data}
                selected={selected}
                enemy={enemy}
                preset={enemy.preset}
                choices={{equipment, targets, onEquipment: setEquipmentId, onEnemy: setEnemyId}}
            />
        </>
    );
}

/**
 * 选定武器与敌人之后：
 * 第一层 结论卡——左边几发几秒杀、弹匣够不够，右边按击杀快慢排好的部位（点它就换部位）；距离与命中率在卡顶。
 * 第二层 卡底一排支撑数：每枪伤害、对敌 DPS、换弹、距离系数、弹匣、满弹药能杀几只、敌人生命与部位倍率。
 * 第三层 分页的完整数据：各部位明细、各距离、各原版敌人、输出与节奏、武器与敌人的全部数值。
 */
interface Choices {
    equipment: readonly GuideCombatEquipment[];
    targets: readonly GuideCombatEnemy[];
    onEquipment: (id: string) => void;
    onEnemy: (id: string) => void;
}
function CalculatorBody({
    data,
    selected,
    enemy,
    preset,
    manualPartId,
    onPart,
    scenarioInput,
    choices
}: {
    manualPartId: string;
    onPart: (id: string) => void;
    scenarioInput: {
        distance: string;
        accuracy: string;
        sleeping: boolean;
        setDistance: (value: string) => void;
        setAccuracy: (value: string) => void;
        setSleeping: (value: boolean) => void;
    };
    data: GuideCombatReference;
    selected: GuideCombatEquipment;
    enemy: GuideCombatEnemy;
    preset: EnemyPreset;
    choices: Choices;
}) {
    const {distance, accuracy, setDistance, setAccuracy, setSleeping} = scenarioInput;
    const melee = selected.kind === 'melee',
        canSleep = guideCombatAllowsSleeping(enemy),
        sleeping = scenarioInput.sleeping && canSleep;
    const meters = melee ? 0 : Number(distance),
        percent = Number(accuracy);
    const validDistance = melee || (distance.trim() !== '' && Number.isFinite(meters) && meters >= 0 && Number.isFinite(Math.fround(meters)));
    const validAccuracy = accuracy.trim() !== '' && Number.isFinite(percent) && percent >= 0 && percent <= 100;
    const template = data.catalog.templates.find(row => row.id === selected.id);
    const state = useMemo(() => (template ? createState(data.catalog, template.id) : undefined), [data.catalog, template]);
    const context = {...(selected.calculationContext ?? {clipMultiplier: 1, reloadMultiplier: 1}), fps: 144};
    const base: DamageInput = {
        stats: selected.stats,
        kind: selected.kind,
        preset,
        scenario: scenarioFor(preset.parts[0]!, validDistance ? meters : 0, validAccuracy ? percent : 100),
        context,
        melee: selected.meleeContext,
        sleeping: melee && sleeping,
        backMultiplier: enemyBackMultiplier(preset)
    };
    // 手动选过的部位在换武器后保留；换到没有这个部位的敌人就回到默认规则。
    const rows = usePartRows(base),
        part = preset.parts.find(row => row.id === manualPartId) ?? preset.parts.find(row => row.id === defaultPartId(rows))!;
    const input: DamageInput = {...base, scenario: scenarioFor(part, base.scenario.distance, base.scenario.accuracy)};
    const results = useDamageResults(input);
    const kills = useMemo(() => (template && state ? weaponKillTable(data.catalog, template, state, state) : undefined), [data.catalog, template, state]);
    useToolHandle('damage', {
        options: query => {
            const words = query.trim().toLowerCase(),
                match = (text: string) => !words || text.toLowerCase().includes(words);
            return {
                weapons: choices.equipment
                    .filter(row => match(localText(row.name) + ' ' + row.models[0]!.name))
                    .slice(0, 60)
                    .map(row => ({id: String(row.id), name: localText(row.name), melee: row.kind === 'melee'})),
                enemies: choices.targets
                    .filter(row => match(localText(row.name)))
                    .slice(0, 60)
                    .map(row => ({id: row.id, name: localText(row.name)}))
            };
        },
        set: input => {
            if (input.weapon !== undefined) {
                const id = String(input.weapon);
                if (!choices.equipment.some(row => String(row.id) === id)) return 'No such weapon; list them with tools_options';
                choices.onEquipment(id);
            }
            if (input.enemy !== undefined) {
                const id = String(input.enemy);
                if (!choices.targets.some(row => row.id === id)) return 'No such enemy; list them with tools_options';
                choices.onEnemy(id);
            }
            if (typeof input.part === 'string') {
                // 同一次调用里换了敌人时，部位要按新敌人校验。
                const parts = (input.enemy === undefined ? preset : choices.targets.find(row => row.id === String(input.enemy))?.preset)?.parts;
                if (!parts?.some(row => row.id === input.part)) return 'This enemy has no such part; read the parts from a result';
                onPart(input.part);
            }
            if (typeof input.distance === 'number') setDistance(String(input.distance));
            if (typeof input.accuracy === 'number') setAccuracy(String(input.accuracy));
            if (typeof input.sleeping === 'boolean') setSleeping(input.sleeping);
            return null;
        },
        result: () => ({
            weapon: localText(selected.name),
            enemy: localText(enemy.name),
            distance: melee ? null : meters,
            accuracy: percent,
            part: {id: part.id, name: partLabel(part, enemy)},
            parts: rows.map(row => ({id: row.part.id, name: partLabel(row.part, enemy), front: row.front, ...(row.back ? {back: row.back} : {})}))
        })
    });
    const scales = !melee && !context.error ? {DefaultClipSize: context.clipMultiplier, DefaultReloadTime: context.reloadMultiplier} : undefined;
    const calculable = validDistance && validAccuracy;
    const tabs = [
        {id: 'parts', label: tr('byPart'), body: calculable && <PartTable rows={rows} enemy={enemy} selected={part.id} melee={melee} />},
        ...(!melee
            ? [
                  {
                      id: 'distance',
                      label: tr('byDistance'),
                      body: calculable && <DistanceComparison input={input} onDistance={value => setDistance(String(value))} />
                  }
              ]
            : []),
        ...(kills ? [{id: 'kills', label: tr('byEnemy'), body: <WeaponKillTable table={kills} />}] : []),
        {
            id: 'performance',
            label: tr('performance'),
            body: calculable && (
                <div className="grid grid-cols-2 gap-x-8 max-[900px]:grid-cols-1 [&>section]:mt-0 max-[900px]:[&>section+section]:mt-6">
                    <BaseMetrics results={results} melee={melee} />
                    <TimingMetrics results={results} stats={selected.stats} melee={melee} />
                </div>
            )
        },
        {
            id: 'weapon',
            label: tr('weaponData'),
            body: (
                <>
                    {template && state ? (
                        <StatSheet state={state} template={template} scales={scales} missing={t('levelGuide.reference.noData')} />
                    ) : (
                        <p className="m-0 text-ui-sm text-fg-3">{t('levelGuide.reference.noData')}</p>
                    )}
                    {melee && (
                        <div className="mt-5">
                            <CombatFields fields={selected.fields.filter(field => field.id === 'chargeTime' || field.id === 'autoAttackTime')} missing />
                        </div>
                    )}
                </>
            )
        },
        {
            id: 'enemy',
            label: tr('enemyData'),
            body: (
                <div className="grid gap-4">
                    <CombatEnemyDetails enemy={enemy} missing />
                </div>
            )
        }
    ];
    return (
        <>
            <section aria-label={calc('results')} data-calculator-result="" className={cn(panel, '@container overflow-hidden')}>
                <div className="flex items-end gap-x-4 gap-y-3 border-b border-line bg-raised px-5 py-3 max-[600px]:gap-x-3 max-[600px]:px-3">
                    {!melee && (
                        <label className="grid w-36 min-w-0 gap-1 text-ui-sm text-fg-3 max-[600px]:w-auto max-[600px]:flex-1">
                            {tr('distance')}
                            <Input
                                type="number"
                                min={0}
                                step="any"
                                value={distance}
                                aria-invalid={!validDistance}
                                onChange={event => setDistance(event.target.value)}
                            />
                        </label>
                    )}
                    <label className="grid w-36 min-w-0 gap-1 text-ui-sm text-fg-3 max-[600px]:w-auto max-[600px]:flex-1">
                        {tr('accuracy')}
                        <Input
                            type="number"
                            min={0}
                            max={100}
                            step="any"
                            value={accuracy}
                            aria-invalid={!validAccuracy}
                            onChange={event => setAccuracy(event.target.value)}
                        />
                    </label>
                    {melee && (
                        <span className="flex items-center gap-1">
                            <Button variant="outline" aria-pressed={sleeping && canSleep} disabled={!canSleep} onClick={() => setSleeping(!sleeping)}>
                                {tr('sleeping')}
                            </Button>
                            {!canSleep && <FieldHelp text={tr('scoutAwake')} />}
                        </span>
                    )}
                    <span className="ml-auto self-center">
                        <FieldHelp text={tr('help')} />
                    </span>
                </div>
                {!calculable ? (
                    <div className="grid gap-2 p-5">
                        {!validDistance && <InlineNotice tone="danger" title={tr('distanceInvalid')} />}
                        {!validAccuracy && <InlineNotice tone="danger" title={tr('accuracyInvalid')} />}
                    </div>
                ) : (
                    <>
                        <div className="grid gap-x-8 gap-y-6 p-5 max-[600px]:p-3 @[46rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                            <div className="grid min-w-0 content-start gap-3">
                                <h3 className="m-0 text-ui font-semibold text-fg-1">
                                    {localText(enemy.name)} · {partLabel(part, enemy)}
                                </h3>
                                <KillVerdict results={results} melee={melee} />
                            </div>
                            <PartPicker rows={rows} enemy={enemy} selected={part.id} onSelect={onPart} melee={melee} />
                        </div>
                        <div className="border-t border-line px-5 py-4 max-[600px]:px-3">
                            <KillSupport results={results} melee={melee} sleeping={melee && sleeping}>
                                <SupportCell label={calc('hp')} metric="enemyHealth" value={cell(preset.hp, 'HP')} />
                                <SupportCell label={tr('partMultiplier')} metric="partMultiplier" value={'×' + number(part.multiplier)} />
                                {part.hp !== undefined && <SupportCell label={tr('partHealth')} metric="partHealth" value={cell(part.hp, 'HP')} />}
                            </KillSupport>
                        </div>
                    </>
                )}
            </section>
            <Tabs defaultValue="parts" className="mt-8 gap-0" data-calculator-details="">
                <TabsList aria-label={tr('details')} className="overflow-x-auto overflow-y-hidden">
                    {tabs.map(tab => (
                        <TabsTrigger key={tab.id} value={tab.id}>
                            {tab.label}
                        </TabsTrigger>
                    ))}
                </TabsList>
                {tabs.map(tab => (
                    <TabsContent key={tab.id} value={tab.id} className="min-w-0 pt-5" data-calculator-section={tab.id}>
                        {tab.body}
                    </TabsContent>
                ))}
            </Tabs>
        </>
    );
}

export function DamageTool() {
    const query = useQuery(guideCombatQuery);
    return (
        <div id="toolbox-damage" data-toolbox-tool="damage">
            {query.isError ? (
                <InlineNotice tone="danger" title={t('levelGuide.reference.loadFailed')} />
            ) : !query.data ? (
                <LoadingRows label={t('levelGuide.loading')} />
            ) : (
                <DamageComparison data={query.data} />
            )}
        </div>
    );
}
