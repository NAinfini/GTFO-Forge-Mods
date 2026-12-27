import * as React from 'react';
import {Crosshair, Flame, Hammer, Skull, Sword, Target, Zap, type LucideIcon} from 'lucide-react';
import {nativeNumberLimits, weaponEditorText, weaponUnitText} from '../../forge/equipment/weapon-fields.ts';
import {builtinEnemyPresets} from '../../forge/enemy/enemy-defaults.ts';
import {usualRange, usualRangeHint} from '../../forge/usual-range.ts';
import {
    equipmentBehavior,
    meleeAnimationSetOf,
    meleeStyles,
    statDefinitions,
    statLabel,
    statHelp,
    statOptionLabel,
    statOptions,
    statNumberType,
    statValueHints,
    statValueProblem,
    statVisible,
    statsForTemplate,
    type StatDefinition,
    type WorkshopCatalog
} from '../../forge/equipment/workshop-data.ts';
import {toolBlocksFor, toolFieldShown, weaponToolLabel, weaponToolOriginal, type WeaponToolField} from '../../forge/equipment/weapon-tool-fields.ts';
import {SelectField} from '../../shared/ui/select.tsx';
import {FieldControl, FieldRow, type FieldInput} from '../../shared/editor/field-control.tsx';
import {PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PairCells, PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '../../shared/ui/table.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {languageTag, t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {killCell, killScenario, noWeakspot, type KillCell} from './weapon-glance.ts';
import type {WorkshopState, WorkshopTemplate} from './workshop-types.ts';
import {calculateWeapon, gameClipSize} from './weapon-calculator.ts';
import {baseClipSize, baseReloadTime} from './weapon-context.ts';
import {ammoRounds, costForRounds, type AmmoSupply} from './player-ammo.ts';
import {calculateMelee, type MeleeCalculationContext} from './melee-calculator.ts';
import {presetLabel} from './enemy-preset-copy.ts';
import {scenarioPartId, type WeaponScenario} from './weapon-scenario.ts';
import type {WeaponCalculationContext} from './weapon-context.ts';
import {StatNumber, ValueTable, useCommitNumber, type ValueRow} from './workshop-number.tsx';
import {formatNumber} from '../../shared/i18n/format.ts';
import {isFiniteNumber} from '../../forge/json.ts';

/** 组标题旁带说明的分组（说明写的是不显眼的规则，不是界面本身）。 */
const helpGroups = new Set(['aim', 'recoil', 'effects', 'bonus', 'reach', 'stamina']);
const definition = (key: string) => statDefinitions().find(field => field.key === key)!;
const differs = (a: unknown, b: unknown) => a !== b && !(Number.isNaN(a) && Number.isNaN(b));
const applicable = (field: StatDefinition, template: WorkshopTemplate, state: WorkshopState, includeHidden: boolean) =>
    Object.hasOwn(state.stats, field.key) &&
    (field.group !== 'sentry' || template.kind === 'sentry') &&
    (includeHidden ? !field.editor.kinds || field.editor.kinds.includes(template.kind) : statVisible(field, template, state.stats));

/** 依附字段在原版里没有生效（开关原本就是关的）时，它原版的数（如弹片数 0）只是占位，不是作者可以「恢复」的取值：
 *  行上不标原版值、不给还原钮；开关那一行照常标出「原版：关」并负责还原。 */
const baselineInactive = (field: StatDefinition, original: WorkshopState) => {
    const condition = field.editor.visibleWhen;
    return !!condition && !condition.values.some(value => value === original.stats[condition.field]);
};

export type StatPanel = {key: string; label: string; groups: [string, string[]][]; fields: string[]};

/**
 * 调校拆成的几张面板：常用参数一张，射击 / 操控 / 哨戒（近战是加成 / 范围）各一张。只列这把武器真的用得上的字段。
 * 改过的字段留在原来那一组里，只多一个琥珀点。
 */
export function statPanels(state: WorkshopState, template: WorkshopTemplate, includeHidden = false): StatPanel[] {
    // 模板有、这件作品里还没有的字段（后来才开放的，比如近战噪音）照样列出来，空着等作者选；校验会指到这一行。
    const shown = {
        ...state,
        stats: {...Object.fromEntries(Object.keys(statsForTemplate(template)).map(key => [key, undefined])), ...state.stats}
    } as WorkshopState;
    const panels: StatPanel[] = [];
    for (const field of statDefinitions().filter(field => applicable(field, template, shown, includeHidden))) {
        const {panel, group} = field.editor;
        let target = panels.find(item => item.key === panel);
        if (!target) {
            target = {key: panel!, label: weaponEditorText(field.editor, 'panel')!, groups: [], fields: []};
            panels.push(target);
        }
        let bucket = target.groups.find(([key]) => key === group);
        if (!bucket) {
            bucket = [group!, []];
            target.groups.push(bucket);
        }
        bucket[1].push(field.key);
        target.fields.push(field.key);
    }
    return panels;
}

function formatValue(field: StatDefinition, value: unknown) {
    if (field.type === 'boolean') return t(value ? 'workshop.diff.on' : 'workshop.diff.off');
    if (field.type === 'enum') return statOptionLabel(field, value);
    return isFiniteNumber(value) ? formatNumber(value, {useGrouping: false, maximumSignificantDigits: 21}) : '—';
}

/** 只读的数值清单：与数值面板同一套字段、分节与单位。`scales` 是弹匣倍率，容量与换弹时间按游戏里的数显示；读不到的数写 `missing`。 */
export function StatSheet({
    state,
    template,
    scales,
    missing
}: {
    state: WorkshopState;
    template: WorkshopTemplate;
    scales?: Partial<Record<string, number>>;
    missing: string;
}) {
    return (
        <div className="grid gap-5">
            {statPanels(state, template).map(panel => (
                <section key={panel.key} data-stat-sheet={panel.key}>
                    <h4 className="m-0 mb-1 text-ui font-semibold text-fg-1">{panel.label}</h4>
                    <dl className="m-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-x-6">
                        {panel.fields.map(key => {
                            const field = definition(key),
                                raw = state.stats[key],
                                scale = scales?.[key];
                            const value =
                                scale !== undefined && isFiniteNumber(raw) ? (key === 'DefaultClipSize' ? gameClipSize(raw, scale) : tidy(raw * scale)) : raw;
                            const known =
                                field.type === 'boolean'
                                    ? typeof value === 'boolean'
                                    : field.type === 'enum'
                                      ? typeof value === 'string' && value !== ''
                                      : isFiniteNumber(value);
                            const unit = field.type === 'number' ? weaponUnitText(field.unit) : undefined;
                            return (
                                <div key={key} className="flex min-w-0 items-baseline justify-between gap-4 border-b border-line py-2">
                                    <dt className="min-w-0 text-ui-sm text-fg-2">{statLabel(field)}</dt>
                                    <dd
                                        data-stat-value={key}
                                        className={cn('m-0 shrink-0 text-right font-mono text-ui tabular-nums', known ? 'text-fg-1' : 'text-fg-3')}
                                    >
                                        {known ? formatValue(field, value) + (unit ? ' ' + unit : '') : missing}
                                    </dd>
                                </div>
                            );
                        })}
                    </dl>
                </section>
            ))}
        </div>
    );
}

/** 弹匣容量与换弹时间按游戏里看到的数填：`now` 是当前弹匣的倍率，`before` 是原版那把枪的。 */
export type StatScale = {now: number; before: number};

type StatChange = (key: string, value: WorkshopState['stats'][string]) => void;
type CellProps = {
    field: StatDefinition;
    state: WorkshopState;
    original: WorkshopState;
    disabled: boolean;
    scale?: StatScale;
    onChange: StatChange;
    onCommit: () => void;
    /** 装备种类：有的选项只对某些种类成立（哨戒没有半自动点射）。 */
    kind?: WorkshopTemplate['kind'];
};

const tidy = (value: number) => Math.round(value * 1e6) / 1e6;

/** 一个字段此刻显示的数、原版的数、改没改、问题：属性行与表格格子共用。 */
function useStatValue({field, state, original, scale}: Pick<CellProps, 'field' | 'state' | 'original' | 'scale'>) {
    const {key} = field,
        raw = state.stats[key],
        clip = key === 'DefaultClipSize';
    // 按游戏里的数显示：容量是基础值乘倍率向上取整，时间是基础值乘倍率。
    const inGame = (input: unknown, multiplier: number) =>
        isFiniteNumber(input) ? (clip ? gameClipSize(input, multiplier) : tidy(input * multiplier)) : input;
    const value = scale ? inGame(raw, scale.now) : raw,
        base = scale ? inGame(original.stats[key], scale.before) : original.stats[key];
    const toBase = (shown: number) => (!scale ? shown : clip ? baseClipSize(shown, scale.now) : baseReloadTime(shown, scale.now));
    const problem = statValueProblem(field, raw);
    return {
        raw,
        value,
        base,
        toBase,
        changed: differs(value, base) && !baselineInactive(field, original),
        problem,
        hints: problem ? [] : statValueHints(field, raw, state.stats)
    };
}

/** 数字框的步进边界只到原生类型（Int32 / Single）；打进去的数从不被夹回。 */
const statLimits = (field: StatDefinition) => nativeNumberLimits(statNumberType(field));

/** 一格数字：普通字段即改即生效（失焦封口成一笔撤销）；按游戏里的数填的字段先打草稿，失焦才换算成基础值写回。 */
function StatInput({
    field,
    state,
    original,
    disabled,
    scale,
    onChange,
    onCommit,
    onTyped,
    labelledBy
}: CellProps & {onTyped?: (typed: number | null) => void; labelledBy?: string}) {
    const {key} = field,
        {value, toBase, problem} = useStatValue({field, state, original, scale});
    const [draft, setDraft] = React.useState<number | null | undefined>(undefined);
    const numberValue = draft !== undefined ? draft : isFiniteNumber(value) ? value : null;
    const limits = statLimits(field);
    return (
        <StatNumber
            value={numberValue}
            name={key}
            id={labelledBy ? undefined : 'stat-' + key}
            aria-labelledby={labelledBy}
            disabled={disabled || !field.editor.writable}
            invalid={!!problem}
            min={limits.min}
            max={limits.max}
            step={field.step === 1 ? 1 : undefined}
            smallStep={field.step}
            unit={weaponUnitText(field.unit)}
            format={{useGrouping: false, maximumSignificantDigits: scale ? 9 : 21}}
            onValueChange={next => {
                if (scale) setDraft(next);
                else onChange(key, next === null ? NaN : next);
            }}
            onValueCommitted={next => {
                if (!scale) return;
                setDraft(undefined);
                onTyped?.(key === 'DefaultClipSize' && next !== null ? next : null);
                onChange(key, next === null ? NaN : toBase(next));
                onCommit();
            }}
            onBlur={scale ? undefined : onCommit}
        />
    );
}

/** 原版模板里的数字只作参照，不是合法输入边界；零值也不能用倍数衡量偏离程度。「全部参数」表格一行一个也用它。 */
export function StatRow({field, range, ...props}: CellProps & {range?: {min: number; max: number}}) {
    const {state, original, scale, onChange, onCommit} = props;
    const disabled = props.disabled || !field.editor.writable;
    const {key} = field,
        label = statLabel(field);
    const {raw, value, base, toBase, changed, problem, hints} = useStatValue({field, state, original, scale});
    const [typed, setTyped] = React.useState<number | null>(null);
    const shownRange = range && scale ? {min: range.min * scale.now, max: range.max * scale.now} : range;
    const reference =
        field.type === 'number' && shownRange
            ? shownRange.min === shownRange.max
                ? t('workshop.stats.referenceValue', {value: formatValue(field, shownRange.min)})
                : t('workshop.stats.referenceRange', {min: formatValue(field, shownRange.min), max: formatValue(field, shownRange.max)})
            : undefined;
    // 原版同类装备的取值是 ⓘ 里的参照；超出时照样写入，字段下只留一句提示（与字段里显示的数同一口径），不再叠加全部原版的常见范围。
    const outside =
        reference !== undefined && !problem && changed && typeof value === 'number' && !!shownRange && (value < shownRange.min || value > shownRange.max);
    const usual = shownRange ? usualRangeHint(statLabel(field), usualRange(field), raw) : undefined;
    const notes = shownRange ? hints.filter(hint => hint !== usual) : hints;
    const outsideText = outside
        ? shownRange!.min === shownRange!.max
            ? t('workshop.stats.outsideValue', {value: formatValue(field, shownRange!.min)})
            : t('workshop.stats.outsideRange', {min: formatValue(field, shownRange!.min), max: formatValue(field, shownRange!.max)})
        : undefined;
    const rounded = typed !== null && typeof value === 'number' && value !== typed;
    const write = (next: WorkshopState['stats'][string]) => {
        onChange(key, next);
        onCommit();
    };
    const input: FieldInput =
        field.type === 'number'
            ? {kind: 'custom', control: <StatInput {...props} field={field} onTyped={setTyped} />}
            : field.type === 'enum'
              ? {
                    kind: 'choice',
                    value: String(value ?? ''),
                    items: statOptions(field, props.kind, value)!.map(option => ({value: option.value, label: statOptionLabel(field, option.value)})),
                    onChange: write
                }
              : {kind: 'switch', checked: !!value, onChange: write};
    return (
        <FieldRow
            wrapper={{id: 'stat-row-' + key, 'data-stat': key, 'data-field-tier': field.tier, ...editorField('stat:' + key)}}
            label={label}
            help={[statHelp(field), reference].filter(Boolean).join(' ') || undefined}
            changed={changed}
            original={formatValue(field, base)}
            restoreDisabled={disabled}
            restoreLabel={t('workshop.diff.resetField', {field: label})}
            onRestore={() => {
                setTyped(null);
                write(scale && typeof base === 'number' ? toBase(base) : (base as WorkshopState['stats'][string]));
            }}
            notes={[
                problem && {text: problem, tone: 'danger'},
                ...notes.map(hint => ({text: hint, tone: 'info' as const, data: {'data-stat-hint': key}})),
                rounded && {
                    text: t('workshop.stats.clipRounded', {typed: formatValue(field, typed), actual: formatValue(field, value)}),
                    data: {'data-stat-rounded': key}
                },
                outsideText && {text: outsideText, tone: 'info', data: {'data-stat-reference': key, 'data-outside': ''}}
            ]}
        >
            <FieldControl input={input} label={label} disabled={disabled} id={'stat-' + key} name={key} />
        </FieldRow>
    );
}

// ---- 成对与成组的数值：表格与一行两格 ----

/** 轻击 / 重击、三种出手的体力、哨戒炮对标记目标的六个倍率：同一种量按列排成一张表。 */
interface StatTableLayout {
    id: string;
    groups: readonly string[];
    columns: readonly string[];
    rows: readonly {id: string; keys: readonly string[]}[];
}
const STAT_TABLES: readonly StatTableLayout[] = [
    {
        id: 'meleeAttack',
        groups: ['light', 'charged'],
        columns: ['light', 'charged'],
        rows: [
            {id: 'damage', keys: ['LightAttackDamage', 'ChargedAttackDamage']},
            {id: 'precision', keys: ['LightPrecisionMulti', 'ChargedPrecisionMulti']},
            {id: 'stagger', keys: ['LightStaggerMulti', 'ChargedStaggerMulti']}
        ]
    },
    {
        id: 'meleeBonus',
        groups: ['bonus'],
        columns: ['light', 'charged'],
        rows: [
            {id: 'backstab', keys: ['LightBackstabberMulti', 'ChargedBackstabberMulti']},
            {id: 'sleeper', keys: ['LightSleeperMulti', 'ChargedSleeperMulti']},
            {id: 'environment', keys: ['LightEnvironmentMulti', 'ChargedEnvironmentMulti']}
        ]
    },
    {
        id: 'stamina',
        groups: ['stamina'],
        columns: ['light', 'charged', 'push'],
        rows: [
            {
                id: 'stamina',
                keys: [
                    'LightAttackStaminaCost.baseStaminaCostInCombat',
                    'ChargedAttackStaminaCost.baseStaminaCostInCombat',
                    'PushStaminaCost.baseStaminaCostInCombat'
                ]
            }
        ]
    },
    {
        id: 'sentryTag',
        groups: ['tagged'],
        columns: ['multiplier'],
        rows: [
            {id: 'startFireDelay', keys: ['Sentry_StartFireDelayTagMulti']},
            {id: 'rotationSpeed', keys: ['Sentry_RotationSpeedTagMulti']},
            {id: 'tagDamage', keys: ['Sentry_DamageTagMulti']},
            {id: 'staggerDamage', keys: ['Sentry_StaggerDamageTagMulti']},
            {id: 'costOfBullet', keys: ['Sentry_CostOfBulletTagMulti']},
            {id: 'shotDelay', keys: ['Sentry_ShotDelayTagMulti']}
        ]
    }
];
/** 下限与上限、起点与终点：一行两格。 */
const STAT_PAIRS: readonly {id: string; keys: readonly [string, string]; cells: readonly [string, string]}[] = [
    {id: 'damageFalloff', keys: ['DamageFalloff.x', 'DamageFalloff.y'], cells: ['start', 'end']},
    {id: 'casingSpeed', keys: ['ShellCasingSpeedRange.x', 'ShellCasingSpeedRange.y'], cells: ['min', 'max']}
];
const TABLE_KEYS = new Set(STAT_TABLES.flatMap(layout => layout.rows.flatMap(row => row.keys)));

type GroupProps = Omit<CellProps, 'field' | 'scale'> & {scales?: Partial<Record<string, StatScale>>};

/** 一张数值表：每格各自定位（`stat:<key>`），每行一起恢复，有问题的格子标红、问题写在表下。 */
function StatTable({layout, keys, ...props}: GroupProps & {layout: StatTableLayout; keys: ReadonlySet<string>}) {
    const {state, original, disabled, onChange, onCommit} = props;
    const rows = layout.rows.filter(row => row.keys.some(key => keys.has(key)));
    const shown = rows.flatMap(row => row.keys.filter(key => keys.has(key)));
    const problems = shown.flatMap(key => {
        const problem = statValueProblem(definition(key), state.stats[key]);
        return problem ? [problem] : [];
    });
    const hints = [
        ...new Set(
            shown.flatMap(key => (statValueProblem(definition(key), state.stats[key]) ? [] : statValueHints(definition(key), state.stats[key], state.stats)))
        )
    ];
    const valueRows: ValueRow[] = rows.map(row => {
        const fields = row.keys.map(key => (keys.has(key) ? definition(key) : null));
        const label = t(`workshop.table.row.${row.id}`);
        const changed = fields.some(field => field && differs(state.stats[field.key], original.stats[field.key]));
        return {
            id: row.id,
            label,
            help: (fields.find(Boolean) && statHelp(fields.find(Boolean)!)) || undefined,
            changed,
            restoreLabel: t('workshop.diff.resetField', {field: label}),
            onRestore: () => {
                for (const field of fields)
                    if (field && differs(state.stats[field.key], original.stats[field.key])) onChange(field.key, original.stats[field.key]);
                onCommit();
            },
            cells: fields.map(field =>
                field
                    ? (labelledBy: string) => (
                          <span
                              id={'stat-row-' + field.key}
                              data-stat={field.key}
                              {...editorField('stat:' + field.key)}
                              title={
                                  differs(state.stats[field.key], original.stats[field.key])
                                      ? t('workshop.diff.original', {value: formatValue(field, original.stats[field.key])})
                                      : undefined
                              }
                              className="block min-w-0"
                          >
                              <StatInput
                                  field={field}
                                  state={state}
                                  original={original}
                                  disabled={disabled}
                                  onChange={onChange}
                                  onCommit={onCommit}
                                  labelledBy={labelledBy}
                              />
                          </span>
                      )
                    : () => null
            )
        };
    });
    return (
        <>
            <ValueTable
                label={t(`workshop.table.${layout.id}`)}
                columns={layout.columns.map(column => ({id: column, header: t(`workshop.table.${column}`)}))}
                rows={valueRows}
            />
            {problems.map(problem => (
                <PanelWarning key={problem} tone="danger">
                    {problem}
                </PanelWarning>
            ))}
            {hints.map(hint => (
                <PanelWarning key={hint} tone="info" data-stat-hint={layout.id}>
                    {hint}
                </PanelWarning>
            ))}
        </>
    );
}

/** 成对字段的一格：失焦提交；只有游戏存不下的数留在草稿里不写回。两端反着填照样写入（原生照常运行），提示写在行下。 */
function StatPairInput({
    field,
    state,
    original,
    disabled,
    onChange,
    onCommit,
    onProblem,
    problemId
}: CellProps & {onProblem: (key: string, problem: string | undefined) => void; problemId: string}) {
    const value = {...original.stats, ...state.stats}[field.key];
    const input = useCommitNumber(
        typeof value === 'number' ? value : undefined,
        next => {
            onChange(field.key, next!);
            onCommit();
        },
        next => statValueProblem(field, next)
    );
    React.useEffect(() => onProblem(field.key, input.problem), [field.key, input.problem, onProblem]);
    const limits = statLimits(field);
    return (
        <span className="grid min-w-0 gap-1">
            <StatNumber
                id={'stat-' + field.key}
                name={field.key}
                aria-describedby={input.problem ? problemId : undefined}
                value={input.value}
                onValueChange={input.onValueChange}
                onValueCommitted={input.onValueCommitted}
                pending={input.pending}
                refused={input.refused}
                invalid={!!input.problem}
                disabled={disabled || !field.editor.writable}
                min={limits.min}
                max={limits.max}
                smallStep={field.step}
                unit={weaponUnitText(field.unit)}
                format={{useGrouping: false, maximumSignificantDigits: 21}}
            />
        </span>
    );
}

/** 两个字段合成一行两格：每格各自定位，整行一起恢复。 */
function StatPairRow({pair, ...props}: GroupProps & {pair: (typeof STAT_PAIRS)[number]}) {
    const [draftProblems, setDraftProblems] = React.useState<Record<string, string | undefined>>({}),
        problemId = React.useId();
    const report = React.useCallback(
        (key: string, problem: string | undefined) => setDraftProblems(current => (current[key] === problem ? current : {...current, [key]: problem})),
        []
    );
    const {state, original, disabled, onChange, onCommit} = props;
    const fields = pair.keys.map(definition) as [StatDefinition, StatDefinition];
    const label = t(`workshop.pair.${pair.id}`),
        changed = fields.some(field => differs(state.stats[field.key], original.stats[field.key]));
    const problems = fields.flatMap(field => {
        const problem = statValueProblem(field, state.stats[field.key]);
        return problem ? [problem] : [];
    });
    const effective = {...original.stats, ...state.stats};
    const hints = [
        ...new Set(fields.flatMap(field => (statValueProblem(field, effective[field.key]) ? [] : statValueHints(field, effective[field.key], effective))))
    ];
    return (
        <div data-stat-pair={pair.id} className="min-w-0">
            <PropertyRow
                label={label}
                width="wide"
                help={fields.map(statHelp).filter(Boolean).join(' ') || undefined}
                changed={changed}
                original={fields.map(field => formatValue(field, original.stats[field.key])).join(' – ')}
                restoreLabel={t('workshop.diff.resetField', {field: label})}
                onRestore={() => {
                    for (const field of fields) onChange(field.key, original.stats[field.key]);
                    onCommit();
                }}
            >
                <PairCells labels={[t(`workshop.cell.${pair.cells[0]}`), t(`workshop.cell.${pair.cells[1]}`)]}>
                    {
                        fields.map(field => (
                            <span key={field.key} id={'stat-row-' + field.key} data-stat={field.key} {...editorField('stat:' + field.key)} className="contents">
                                <StatPairInput
                                    field={field}
                                    state={state}
                                    original={original}
                                    disabled={disabled}
                                    onChange={onChange}
                                    onCommit={onCommit}
                                    onProblem={report}
                                    problemId={problemId}
                                />
                            </span>
                        )) as [React.ReactNode, React.ReactNode]
                    }
                </PairCells>
            </PropertyRow>
            <div id={problemId} className="grid gap-1">
                {[...new Set([...problems, ...Object.values(draftProblems).filter((problem): problem is string => !!problem)])].map(problem => (
                    <PanelWarning key={problem} tone="danger">
                        {problem}
                    </PanelWarning>
                ))}
                {hints.map(hint => (
                    <PanelWarning key={hint} tone="info" data-stat-hint={pair.id}>
                        {hint}
                    </PanelWarning>
                ))}
            </div>
        </div>
    );
}

type StyleProps = {
    catalog: WorkshopCatalog;
    template: WorkshopTemplate;
    state: WorkshopState;
    original: WorkshopState;
    disabled: boolean;
    onChange: (next: WorkshopState) => void;
};

/**
 * 近战的挥击方式：锤、刀、矛、棍四种原版动作（连同原版配的挥击声音）任选一种，和部件怎么拼无关。
 * 选回模板自己的那种就去掉这项改动，工程里不留一个等于原版的值。
 */
export function MeleeStyleRow({catalog, template, state, original, disabled, onChange}: StyleProps) {
    const styles = meleeStyles(catalog),
        own = meleeAnimationSetOf(template, {}),
        value = meleeAnimationSetOf(template, state),
        base = meleeAnimationSetOf(template, original);
    const label = t('workshop.melee.style'),
        changed = value !== base;
    const name = (id: number | undefined) => {
        const style = styles.find(item => item.animationSet === id);
        return style ? t('workshop.melee.styles.' + style.name, {defaultValue: style.name}) : '—';
    };
    const choose = (id: number | undefined) => onChange({...state, meleeAnimationSet: id === undefined || id === own ? undefined : id});
    return (
        <PropertyRow
            id="stat-row-meleeStyle"
            data-stat="meleeStyle"
            {...editorField('stat:meleeStyle')}
            label={label}
            help={t('workshop.melee.styleHelp')}
            changed={changed}
            original={name(base)}
            restoreDisabled={disabled}
            restoreLabel={t('workshop.diff.resetField', {field: label})}
            onRestore={() => choose(base)}
        >
            <SelectField
                inline
                id="melee-style"
                name="meleeStyle"
                label={label}
                value={String(value ?? '')}
                disabled={disabled}
                onValueChange={next => choose(Number(next))}
                items={styles.map(style => ({value: String(style.animationSet), label: name(style.animationSet)}))}
            />
        </PropertyRow>
    );
}

type FieldsProps = GroupProps & {
    panel: StatPanel;
    /** Rows that are not native stats but belong at the top of this panel, such as the melee swing style. */
    lead?: React.ReactNode;
    /** Sections that are not native stats but belong after this panel's own groups, such as the fire noise radius. */
    trail?: React.ReactNode;
    /** 原版同类装备每个数字字段的取值范围。 */
    ranges?: ReadonlyMap<string, {min: number; max: number}>;
    /** 跟在「每发弹药消耗」后面的备弹发数换算。 */
    ammo?: React.ReactNode;
};

/** 左栏一页数值面板：一组一节，组里一项一行；成对的量排成一行两格，成组的量排成表。 */
export function StatFields({panel, lead, trail, ranges, ammo, ...props}: FieldsProps) {
    const {scales, ...cell} = props;
    const keys = new Set(panel.fields);
    const groupTitle = (group: string, keys: string[]) =>
        group === 'light' || group === 'charged' ? t('workshop.table.meleeAttack') : weaponEditorText(definition(keys[0]!).editor, 'group');
    const rows = (list: string[]) =>
        list.map(key => {
            if (TABLE_KEYS.has(key)) return null;
            // 一对里的第二格跟着第一格画；只剩一格时照常一行。
            const second = STAT_PAIRS.find(pair => pair.keys[1] === key);
            if (second && keys.has(second.keys[0])) return null;
            const pair = STAT_PAIRS.find(entry => entry.keys[0] === key);
            if (pair && keys.has(pair.keys[1])) return <StatPairRow key={key} pair={pair} {...props} />;
            return (
                <React.Fragment key={key}>
                    <StatRow field={definition(key)} scale={scales?.[key]} range={ranges?.get(key)} {...cell} />
                    {key === 'CostOfBullet' && ammo}
                </React.Fragment>
            );
        });
    const sections: React.ReactNode[] = [];
    for (const [group, list] of panel.groups) {
        const layout = STAT_TABLES.find(entry => entry.groups.includes(group));
        // 表格占的组：第一组画整张表（和这几组里不进表的行），后面几组跳过。
        if (layout && layout.groups[0] !== group && panel.groups.some(([other]) => other === layout.groups[0])) continue;
        const groupKeys = layout ? panel.groups.filter(([other]) => layout.groups.includes(other)).flatMap(([, entries]) => entries) : list;
        // 节的第一组和节同名开头（「射击」下的「射击与蓄力」）时不再重复一个组标题。
        const title = panel.groups.length > 1 || helpGroups.has(group) ? groupTitle(group, groupKeys) : undefined;
        const repeated = !sections.length && !lead && typeof title === 'string' && title.startsWith(panel.label) && !helpGroups.has(group);
        sections.push(
            <PanelSection
                key={group}
                title={repeated ? undefined : title}
                help={helpGroups.has(group) ? t('workshop.inspector.' + group + 'Help') : undefined}
                data-stat-group={group}
            >
                {rows(groupKeys)}
                {layout && <StatTable layout={layout} keys={keys} {...props} />}
            </PanelSection>
        );
    }
    return (
        <>
            {lead && <PanelSection data-stat-group="lead">{lead}</PanelSection>}
            {sections}
            {trail}
        </>
    );
}

/** 备弹按「发」：框里是现在能带的发数，改发数就反算每发消耗；下面一行是一个满弹药包补几发。 */
export function AmmoRounds({supply, cost, disabled, onCost}: {supply: AmmoSupply; cost: unknown; disabled: boolean; onCost: (cost: number) => void}) {
    const rounds = ammoRounds(supply, cost);
    const number = useCommitNumber(
        rounds?.reserve,
        next => {
            if (next !== undefined) {
                const value = costForRounds(supply, next);
                if (value !== null) onCost(value);
            }
        },
        next => (next === undefined || costForRounds(supply, next) === null ? t('workshop.stats.ammoRoundsInvalid') : undefined)
    );
    if (!rounds)
        return (
            <PropertyRow label={t('workshop.stats.reserveRounds')} data-ammo-rounds="">
                <PropertyText className="text-fg-3">{t('workshop.stats.ammoRoundsNone')}</PropertyText>
            </PropertyRow>
        );
    return (
        <div data-ammo-rounds="" className="grid min-w-0 gap-0.5">
            <PropertyRow label={t('workshop.stats.reserveRounds')}>
                <StatNumber
                    id="stat-ammo-rounds"
                    {...number}
                    invalid={!!number.problem}
                    disabled={disabled}
                    min={1}
                    step={1}
                    format={{useGrouping: false, maximumFractionDigits: 0}}
                    unit={t('workshop.summary.roundsUnit')}
                />
            </PropertyRow>
            {number.problem && <PanelWarning tone="danger">{number.problem}</PanelWarning>}
            <PropertyRow label={t('workshop.stats.packRounds')}>
                <PropertyText>
                    {rounds.pack} {t('workshop.summary.roundsUnit')}
                </PropertyText>
            </PropertyRow>
        </div>
    );
}

// ---- 性能 ----

const outcome = (value: number | null | undefined, unit = '') =>
    value == null || !Number.isFinite(value)
        ? '—'
        : formatNumber(value, {maximumFractionDigits: 3, notation: Math.abs(value) >= 1e9 ? 'scientific' : 'standard'}) + (unit ? ' ' + unit : '');

type PerformanceInput = {
    state: WorkshopState;
    original: WorkshopState;
    kind: WorkshopTemplate['kind'];
    combat: WeaponScenario;
    /** Shooting templates only: without a context the block stops at the live readout. */
    context?: WeaponCalculationContext;
    originalContext: WeaponCalculationContext;
    /** Melee templates: light and fully charged swings against the same scenario; the vanilla swing may use another animation set. */
    melee?: MeleeCalculationContext;
    meleeOriginal?: MeleeCalculationContext;
    sleeping?: boolean;
    /** 工具按自己的原版字段显示结果；工具弹药上限来自当前 Player 数据。 */
    tool?: ToolPerformanceInput;
};
interface ToolPerformanceInput {
    template: WorkshopTemplate;
    ammo?: AmmoSupply;
}

/** 性能页与 3D 预览下方的速览共用同一个计算入口；视口状态、姿态和语言变化不重跑计算器。 */
function usePerformanceResults({state, original, kind, context, originalContext, melee, meleeOriginal, sleeping, combat, tool}: PerformanceInput) {
    const {scenario, preset} = combat;
    // This is the raw Player pool. calculateWeapon converts each sentry shot
    // through its own Item factor, CostOfBullet and projectile count exactly once.
    const classAmmo = kind === 'sentry' ? tool?.ammo?.max : undefined;
    const liveContext = context && classAmmo !== undefined ? {...context, ammoCapacity: classAmmo} : context;
    const baseContext = classAmmo !== undefined ? {...originalContext, ammoCapacity: classAmmo} : originalContext;
    const options = liveContext ? combat.optionsFor(liveContext) : undefined;
    return React.useMemo(() => {
        const partId = scenarioPartId(preset, scenario),
            hitScenario = {...scenario, partId};
        return {
            part: preset?.parts.find(item => item.id === partId),
            result: liveContext ? calculateWeapon(state.stats, preset, hitScenario, kind, {...liveContext, ...options}) : null,
            baseline: liveContext ? calculateWeapon(original.stats, preset, hitScenario, kind, {...baseContext, ...options}) : null,
            swing: melee ? calculateMelee(state.stats, preset, hitScenario, {...melee, sleeping}) : null,
            swingBase: melee ? calculateMelee(original.stats, preset, hitScenario, {...(meleeOriginal ?? melee), sleeping}) : null
        };
    }, [
        state.stats,
        original.stats,
        kind,
        context,
        originalContext,
        melee,
        meleeOriginal,
        sleeping,
        preset,
        scenario,
        options?.fps,
        options?.ammoCapacity,
        options && Object.hasOwn(options, 'ammoCapacity'),
        classAmmo
    ]);
}

const summaryNumber = (value: number | null | undefined) => {
    if (value == null || !Number.isFinite(value)) return '—';
    const scientific = Math.abs(value) >= 1e4 || (value !== 0 && Math.abs(value) < 0.001);
    return formatNumber(value, {useGrouping: false, maximumSignificantDigits: scientific ? 2 : 4, notation: scientific ? 'scientific' : 'standard'});
};

interface ToolMetricRow {
    id: string;
    label: string;
    value?: string;
    base?: string;
    reason?: string;
}
interface ToolNumber {
    value?: number;
    reason?: string;
    omit?: boolean;
}

const toolNumberText = (value: number, unit?: string) => formatNumber(value, {useGrouping: false, maximumSignificantDigits: 12}) + (unit ? ' ' + unit : '');
const toolUnavailable = () => t('equipmentAuthoring.toolMetricUnavailable');

function toolNumber(state: WorkshopState, itemId: number, block: string, field: WeaponToolField): ToolNumber {
    const authored = state.toolFields?.[block]?.[field.path],
        original = weaponToolOriginal(itemId, block, field);
    if (authored === undefined && original?.status === 'not-applicable') return {omit: true};
    const raw = authored ?? original?.value;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return {reason: toolUnavailable()};
    const shown = toolFieldShown(field, raw);
    return isFiniteNumber(shown) ? {value: shown} : {reason: t('equipmentAuthoring.toolMetricInvalid')};
}

function singleToolMetric(
    id: string,
    block: string,
    field: WeaponToolField,
    state: WorkshopState,
    original: WorkshopState,
    itemId: number
): ToolMetricRow | null {
    const now = toolNumber(state, itemId, block, field),
        base = toolNumber(original, itemId, block, field);
    if (now.omit) return null;
    const unit = weaponUnitText(field.unit);
    return {
        id,
        label: weaponToolLabel(block, field.path),
        value: now.value === undefined ? undefined : toolNumberText(now.value, unit),
        base: base.value === undefined ? undefined : toolNumberText(base.value, unit),
        reason: now.reason
    };
}

/** Unity's Mathf.RoundToInt rounds an exact half to the even integer. Tool counts only use non-negative values. */
const toolRoundToInt = (value: number) => {
    const lower = Math.floor(value),
        fraction = value - lower;
    return fraction === 0.5 ? (lower % 2 === 0 ? lower : lower + 1) : Math.round(value);
};

function mineCarryMetric(state: WorkshopState, original: WorkshopState, template: WorkshopTemplate, ammo: AmmoSupply | undefined): ToolMetricRow {
    const factor = (project: WorkshopState) => project.nativeTables?.Item?.ClassAmmoCostFactor ?? template.baseItem.ClassAmmoCostFactor;
    const count = (project: WorkshopState): ToolNumber => {
        if (!ammo || typeof ammo.max !== 'number' || !Number.isFinite(ammo.max) || ammo.max < 0) return {reason: t('equipmentAuthoring.toolAmmoUnavailable')};
        const cost = factor(project);
        if (typeof cost !== 'number' || !Number.isFinite(cost) || cost <= 0) return {reason: t('equipmentAuthoring.toolAmmoCostInvalid')};
        const value = toolRoundToInt(ammo.max / cost);
        return Number.isSafeInteger(value) ? {value} : {reason: t('equipmentAuthoring.toolAmmoCostInvalid')};
    };
    const now = count(state),
        base = count(original);
    return {
        id: 'mine-carry',
        label: t('equipmentAuthoring.toolMetricCarry'),
        value: now.value === undefined ? undefined : toolNumberText(now.value),
        base: base.value === undefined ? undefined : toolNumberText(base.value),
        reason: now.reason
    };
}

function toolPerformanceMetrics(state: WorkshopState, original: WorkshopState, {template, ammo}: ToolPerformanceInput): ToolMetricRow[] {
    const behavior = equipmentBehavior(template).key,
        itemId = template.baseItem.persistentID;
    const fields = toolBlocksFor(behavior).flatMap(group => group.fields.map(field => ({block: group.block, field})));
    const find = (block: string, path: string) => fields.find(row => row.block === block && row.field.path === path);
    if (behavior === 'mine') {
        const damageBase = find('forge.etc.MineDeployer', 'DamageMin'),
            damageBonus = find('forge.etc.MineDeployer', 'DamageMax');
        const rows: ToolMetricRow[] = [];
        if (damageBase && damageBonus) {
            const base = toolNumber(state, itemId, damageBase.block, damageBase.field),
                bonus = toolNumber(state, itemId, damageBonus.block, damageBonus.field);
            const vanillaBase = toolNumber(original, itemId, damageBase.block, damageBase.field),
                vanillaBonus = toolNumber(original, itemId, damageBonus.block, damageBonus.field);
            const range = (first: ToolNumber, extra: ToolNumber) => {
                if (first.value === undefined || extra.value === undefined) return undefined;
                const close = first.value + extra.value;
                return Number.isFinite(close) ? ([Math.min(first.value, close), Math.max(first.value, close)] as const) : undefined;
            };
            const now = range(base, bonus),
                vanilla = range(vanillaBase, vanillaBonus),
                unit = t('workshop.summary.damageUnit');
            if (!base.omit && !bonus.omit)
                rows.push({
                    id: 'mine-damage',
                    label: t('equipmentAuthoring.toolMetricBlastDamage'),
                    value: now ? `${toolNumberText(now[0])}–${toolNumberText(now[1])} ${unit}` : undefined,
                    base: vanilla ? `${toolNumberText(vanilla[0])}–${toolNumberText(vanilla[1])} ${unit}` : undefined,
                    reason: base.reason ?? bonus.reason ?? (!now ? t('equipmentAuthoring.toolMetricInvalid') : undefined)
                });
        }
        for (const [block, path] of [
            ['forge.etc.MineDeployer', 'Radius'],
            ['forge.etc.MineDeployer', 'Delay']
        ] as const) {
            const row = find(block, path),
                metric = row && singleToolMetric('mine-' + path, block, row.field, state, original, itemId);
            if (metric) rows.push(metric);
        }
        rows.push(mineCarryMetric(state, original, template, ammo));
        return rows;
    }
    return fields
        .filter(row => row.field.type !== 'color')
        .flatMap(({block, field}) => {
            const metric = singleToolMetric(block + '.' + field.path, block, field, state, original, itemId);
            return metric ? [metric] : [];
        });
}

function ToolPerformance({state, original, tool}: {state: WorkshopState; original: WorkshopState; tool: ToolPerformanceInput}) {
    const rows = toolPerformanceMetrics(state, original, tool);
    return (
        <PanelSection title={t('workshop.stats.live')} data-tool-performance={equipmentBehavior(tool.template).key}>
            {rows.length ? (
                rows.map(row => (
                    <PropertyRow
                        key={row.id}
                        data-tool-metric={row.id}
                        label={row.label}
                        changed={row.value !== undefined && row.base !== undefined && row.value !== row.base}
                        original={row.base}
                    >
                        <PropertyText mono={row.value !== undefined}>{row.value ?? row.reason ?? toolUnavailable()}</PropertyText>
                    </PropertyRow>
                ))
            ) : (
                <PanelWarning>{t('equipmentAuthoring.toolMetricsUnavailable')}</PanelWarning>
            )}
        </PanelSection>
    );
}

/** 速览里有计算的装备：枪、近战与哨戒炮。其余工具没有计算，不出现速览。 */
const hasPerformanceStrip = (kind: WorkshopTemplate['kind']) => kind === 'weapon' || kind === 'melee' || kind === 'sentry';
// Native sentry timing is not modeled. Applicability is shared by both views,
// independent of whether an otherwise supported calculation succeeds.
const performanceMetricApplicable = (kind: WorkshopTemplate['kind'], key: string) =>
    kind !== 'sentry' || !['theoreticalDps', 'frontTtk', 'sustainedDps', 'reloads'].includes(key);

type Better = 'high' | 'low';
interface StripMetric {
    id: string;
    icon: LucideIcon;
    label: string;
    value: number | null | undefined;
    base: number | null | undefined;
    unit: string;
    better: Better;
    reason?: string;
}

/** 速览「几发打死」打的原版敌人：最常碰到的白皮。发数和「击杀所需发数」表同一套算法（0 米、全中）。 */
const STRIP_ENEMY = builtinEnemyPresets.find(preset => preset.id === 'striker');
type KillMode = 'body' | 'weakspot';
const failed = (reason: string): KillCell => ({shots: null, reason});
const killReason = (cell: KillCell) =>
    cell.reason ? (cell.reason === 'noWeakspot' ? t('glance.kills.noWeakspot') : t('workshop.calculator.' + cell.reason)) : undefined;

function useStripKills({state, original, kind, context, originalContext, melee, meleeOriginal}: PerformanceInput) {
    return React.useMemo(() => {
        const cell = (mode: KillMode) => {
            const preset = STRIP_ENEMY;
            if (!preset) return {now: failed('selectPart'), before: failed('selectPart')};
            const scenario = killScenario(preset, mode),
                missing = mode === 'weakspot' ? noWeakspot : failed('selectPart');
            const shoot = (stats: WorkshopState['stats'], calculation: WeaponCalculationContext) =>
                scenario ? killCell(calculateWeapon(stats, preset, scenario, kind, calculation)) : missing;
            const swing = (stats: WorkshopState['stats'], calculation: MeleeCalculationContext) => {
                if (!scenario) return missing;
                const result = calculateMelee(stats, preset, scenario, calculation);
                return result.error !== undefined ? failed(result.error) : killCell(result.charged);
            };
            return {
                now: melee ? swing(state.stats, melee) : context ? shoot(state.stats, context) : failed('unsupportedTool'),
                before: melee ? swing(original.stats, meleeOriginal ?? melee) : context ? shoot(original.stats, originalContext) : failed('unsupportedTool')
            };
        };
        return {body: cell('body'), weakspot: cell('weakspot')};
    }, [state.stats, original.stats, kind, context, originalContext, melee, meleeOriginal]);
}

function useReadoutMetrics(input: PerformanceInput): StripMetric[] {
    const {result, baseline, swing, swingBase} = usePerformanceResults(input);
    const kills = useStripKills(input),
        {kind} = input,
        language = languageTag();
    const calculatedMetrics = React.useMemo(() => {
        const damage = t('workshop.summary.damageUnit'),
            dps = t('workshop.summary.dpsUnit');
        const enemy = STRIP_ENEMY ? presetLabel(STRIP_ENEMY) : '';
        const unit = kind === 'melee' ? t('workshop.summary.hitsUnit') : t('workshop.summary.roundsUnit');
        const kill = (mode: KillMode): StripMetric => ({
            id: 'kill-' + mode,
            icon: mode === 'body' ? Skull : Crosshair,
            label: t(mode === 'body' ? 'workshop.summary.killBody' : 'workshop.summary.killWeakspot', {enemy}),
            value: kills[mode].now.shots,
            base: kills[mode].before.shots,
            unit,
            better: 'low',
            reason: killReason(kills[mode].now)
        });
        if (kind === 'melee') {
            const now = swing?.error === undefined ? swing : undefined,
                before = swingBase?.error === undefined ? swingBase : undefined;
            return [
                {id: 'lightDps', icon: Sword, label: t('workshop.summary.lightDps'), value: now?.light.dps, base: before?.light.dps, unit: dps, better: 'high'},
                {
                    id: 'chargedDps',
                    icon: Hammer,
                    label: t('workshop.summary.chargedDps'),
                    value: now?.charged.dps,
                    base: before?.charged.dps,
                    unit: dps,
                    better: 'high'
                },
                kill('body'),
                kill('weakspot')
            ] satisfies StripMetric[];
        }
        return [
            kind === 'weapon'
                ? {
                      id: 'theoreticalDps',
                      icon: Zap,
                      label: t('workshop.summary.dps'),
                      value: result?.theoreticalDps,
                      base: baseline?.theoreticalDps,
                      unit: dps,
                      better: 'high'
                  }
                : {
                      id: 'shotDamage',
                      icon: Target,
                      label: t('workshop.summary.shotDamage'),
                      value: result?.shotDamage,
                      base: baseline?.shotDamage,
                      unit: damage,
                      better: 'high'
                  },
            {
                id: 'magazineDamage',
                icon: Flame,
                label: t('workshop.summary.magazineDamage'),
                value: result?.magazineDamage,
                base: baseline?.magazineDamage,
                unit: damage,
                better: 'high'
            },
            kill('body'),
            kill('weakspot')
        ] satisfies StripMetric[];
    }, [kind, result, baseline, swing, swingBase, kills, language]);
    return calculatedMetrics.filter(metric => performanceMetricApplicable(kind, metric.id));
}

/**
 * 数值模式顶上的读数：最常看的几个数和它们比原版的增减，两列排开；整块是一个按钮，点开底部「数值表现」。
 * 和数值表现走同一个计算入口，拖姿态、换外观不重算。
 */
export function WeaponReadout({onOpen, ...input}: PerformanceInput & {onOpen: () => void}) {
    if (!hasPerformanceStrip(input.kind)) return null;
    return <ReadoutGrid onOpen={onOpen} {...input} />;
}

function ReadoutGrid({onOpen, ...input}: PerformanceInput & {onOpen: () => void}) {
    const metrics = useReadoutMetrics(input);
    return (
        <button
            type="button"
            data-performance-summary=""
            aria-label={t('workshop.summary.open')}
            onClick={onOpen}
            className="grid w-full min-w-0 grid-cols-2 gap-x-3 gap-y-2 rounded-control border border-line bg-raised px-3 py-2.5 text-left outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:border-line-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
        >
            {metrics.map(metric => (
                <ReadoutCell key={metric.id} metric={metric} />
            ))}
        </button>
    );
}

/** 读数里的一格：名字一行，数值、单位与增减一行。 */
function ReadoutCell({metric}: {metric: StripMetric}) {
    const {id, label, value, base, unit, better, reason} = metric;
    const available = isFiniteNumber(value),
        comparable = available && isFiniteNumber(base);
    const delta = comparable ? value - base : 0,
        changed = comparable && delta !== 0,
        stronger = changed && (better === 'high' ? delta > 0 : delta < 0);
    const vanilla = summaryNumber(base) + ' ' + unit;
    return (
        <span
            data-summary-metric={id}
            data-changed={changed}
            title={available ? (changed ? t('glance.vanillaValue', {value: vanilla}) : undefined) : reason}
            className="grid min-w-0 gap-0.5"
        >
            <span className="truncate text-ui-sm text-fg-3">{label}</span>
            <span className="flex min-w-0 items-baseline gap-1 whitespace-nowrap">
                <span data-summary-value={id} className="font-mono text-[1.0625rem] font-semibold tabular-nums text-fg-1">
                    {summaryNumber(value)}
                </span>
                {available && <span className="text-ui-sm text-fg-3">{unit}</span>}
                {changed && (
                    <span
                        data-summary-delta={id}
                        data-stronger={stronger}
                        aria-hidden="true"
                        className={cn('font-mono text-ui-sm tabular-nums', stronger ? 'text-ok-ink' : 'text-danger-ink')}
                    >
                        {delta > 0 ? '↑' : '↓'}
                        {summaryNumber(Math.abs(delta))}
                    </span>
                )}
            </span>
            {changed && (
                <span className="sr-only">
                    {t(stronger ? 'workshop.summary.stronger' : 'workshop.summary.weaker', {
                        delta: (delta > 0 ? '+' : '−') + summaryNumber(Math.abs(delta)) + ' ' + unit,
                        vanilla
                    })}
                </span>
            )}
            {!available && reason && <span className="sr-only">{reason}</span>}
        </span>
    );
}

interface MetricRow {
    key: string;
    label: string;
    value: number | null | undefined;
    base: number | null | undefined;
    better: Better;
    unit?: string;
}

/** 数值表现的总览页；场景、对比选择与其他计算页共用面板外壳。 */
export function WeaponPerformance({state, original, kind, context, originalContext, melee, meleeOriginal, sleeping, combat, tool}: PerformanceInput) {
    const {result, baseline, swing, swingBase} = usePerformanceResults({
        state,
        original,
        kind,
        context,
        originalContext,
        melee,
        meleeOriginal,
        sleeping,
        combat,
        tool
    });
    const swingFailure = swing?.error !== undefined ? swing.error : undefined;
    const calculated = !!(context || melee);
    const reason =
        combat.error ??
        result?.error ??
        result?.killReason ??
        swingFailure ??
        (swing && swing.error === undefined ? (swing.light.killReason ?? swing.charged.killReason) : undefined) ??
        (!calculated ? (originalContext.error ?? 'invalidCalculationContext') : undefined);
    const swingOf = (value: typeof swing, attack: 'light' | 'charged') => (value && value.error === undefined ? value[attack] : undefined);
    const calculatedRows: MetricRow[] = swing
        ? (['light', 'charged'] as const).flatMap(attack => {
              const now = swingOf(swing, attack),
                  before = swingOf(swingBase, attack);
              return [
                  {key: attack + 'Dps', label: t('workshop.melee.' + attack + 'Dps'), value: now?.dps, base: before?.dps, better: 'high'},
                  {key: attack + 'Ttk', label: t('workshop.melee.' + attack + 'Ttk'), value: now?.kill?.ttk, base: before?.kill?.ttk, better: 'low', unit: 's'},
                  {key: attack + 'Hits', label: t('workshop.melee.' + attack + 'Hits'), value: now?.kill?.shots, base: before?.kill?.shots, better: 'low'}
              ] satisfies MetricRow[];
          })
        : result
          ? [
                {key: 'theoreticalDps', label: t('workshop.results.dps'), value: result.theoreticalDps, base: baseline?.theoreticalDps, better: 'high'},
                {key: 'frontTtk', label: 'TTK', value: result.kill?.ttk, base: baseline?.kill?.ttk, better: 'low', unit: 's'},
                {key: 'sustainedDps', label: t('workshop.calculator.sustainedDps'), value: result.sustainedDps, base: baseline?.sustainedDps, better: 'high'},
                {
                    key: 'magazineDamage',
                    label: t('workshop.calculator.magazineDamage'),
                    value: result.magazineDamage,
                    base: baseline?.magazineDamage,
                    better: 'high'
                },
                {key: 'totalAmmo', label: t('workshop.results.capacity'), value: result.totalAmmo, base: baseline?.totalAmmo, better: 'high'},
                {key: 'reloads', label: t('workshop.calculator.reloads'), value: result.kill?.reloads, base: baseline?.kill?.reloads, better: 'low'}
            ]
          : [];
    const rows = calculatedRows.filter(row => performanceMetricApplicable(kind, row.key));
    if (kind === 'tool') return tool ? <ToolPerformance state={state} original={original} tool={tool} /> : null;
    return (
        <>
            {tool && <ToolPerformance state={state} original={original} tool={tool} />}
            {(rows.length > 0 || reason) && (
                <PanelSection title={t('workshop.results.title')}>
                    {rows.length > 0 && <PerformanceTable rows={rows} />}
                    {reason && <PanelWarning tone="danger">{t('workshop.calculator.' + reason)}</PanelWarning>}
                </PanelSection>
            )}
        </>
    );
}

/** 指标一行：现在的数与第二列（原版或对比对象）；现在这一格按「比第二列强 / 弱」着绿 / 红。 */
function PerformanceTable({rows}: {rows: readonly MetricRow[]}) {
    return (
        <Table aria-label={t('workshop.results.title')} className="w-full table-fixed" containerProps={{className: 'min-w-0'}}>
            <colgroup>
                <col />
                <col className="w-[30%]" />
                <col className="w-[30%]" />
            </colgroup>
            <TableHeader>
                <TableRow className="hover:bg-transparent">
                    <TableHead className="h-7 px-0">
                        <span className="sr-only">{t('workshop.results.metric')}</span>
                    </TableHead>
                    <TableHead className="h-7 px-1 text-right text-ui-sm font-medium text-fg-2">{t('workshop.results.now')}</TableHead>
                    <TableHead className="h-7 px-0 text-right text-ui-sm font-medium text-fg-3">
                        <span className="block truncate">{t('workshop.compare.vanilla')}</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map(row => {
                    const second = row.base;
                    const comparable = isFiniteNumber(row.value) && isFiniteNumber(second) && outcome(row.value) !== outcome(second);
                    const ours = comparable && (row.better === 'high' ? row.value! > second! : row.value! < second!);
                    return (
                        <TableRow
                            key={row.key}
                            data-stronger={comparable ? (ours ? 'ours' : 'rival') : undefined}
                            className="h-auto border-0 hover:bg-transparent"
                        >
                            <TableHead scope="row" className="h-row px-0 text-ui font-normal text-fg-2">
                                <span className="block truncate" title={row.label}>
                                    {row.label}
                                </span>
                            </TableHead>
                            <TableCell
                                data-performance-metric={row.key}
                                className={cn(
                                    'px-1 py-0.5 text-right font-mono text-ui tabular-nums',
                                    comparable ? (ours ? 'text-ok-ink' : 'text-danger-ink') : 'text-fg-1'
                                )}
                            >
                                {outcome(row.value, row.unit)}
                                {comparable && <span className="sr-only"> {t(ours ? 'workshop.compare.stronger' : 'workshop.compare.weaker')}</span>}
                            </TableCell>
                            <TableCell data-performance-vanilla={row.key} className="px-0 py-0.5 text-right font-mono text-ui-sm tabular-nums text-fg-3">
                                {outcome(second, row.unit)}
                            </TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </Table>
    );
}
