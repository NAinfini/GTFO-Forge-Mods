// 敌人工坊里一行一行的字段：原生字段与 Forge 块字段都是共享面板组件的属性行（标签在左、控件在右，一项一行）。
// 成对的数（下限 / 上限、开始 / 结束、走路 / 跑步）一行两格，近战时机是总时长一行加伤害时段一行，三维一行三格，都不放加减按钮。
// 改过的字段由属性行标出（左侧竖条、悬停恢复，恢复图标的名字带原版值）；字段下面不放说明，说明与原版读数都在 ⓘ 里。
// 原版读数和作者覆写分开，未知初值不阻止完整颜色覆写。
// 每一行外层挂着 `editorField` 的 id，检查、「改动」与搜索点一行时跳到这里。
import {ColorField} from '../../shared/ui/color-field.tsx';
import {Fragment, type ReactNode} from 'react';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {helpBody, HelpColor, type HelpBodyProps, type HelpTable} from '../../shared/ui/help-body.tsx';
import {editorField} from '../../shared/editor/inspector.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {propertyValueText} from '../../forge/property-value.ts';
import {NumberField, XYZField, type XYZValue} from '../../shared/ui/number-field.tsx';
import {PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PairCells, PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {FieldControl, FieldRow, type FieldInput} from '../../shared/editor/field-control.tsx';
import type {JsonValue} from '../../forge/contracts.ts';
import {isRecord, jsonEqual} from '../../forge/json.ts';
import {
    vanillaReading,
    vanillaReadingHead,
    vanillaTerminalText,
    vanillaValueText,
    type VanillaFieldValue,
    type VanillaReading,
    type VanillaValue
} from '../../forge/vanilla-values.ts';
import {
    ENEMY_ANIM_HANDLE_BLOCK,
    ENEMY_SCANNER_BLOCK,
    ENEMY_TIMING_MEMBERS,
    enemyForgeFields,
    enemyForgeOriginal,
    enemyForgeDefault,
    enemyForgeDisplayValue,
    enemyForgeEditedValue,
    enemyForgeNumber,
    enemyForgeScalarProblem,
    type EnemyForgeField,
    type EnemyForgeScalar,
    type EnemyControllerOverride
} from '../../forge/enemy/enemy-forge-fields.ts';
import {
    enemyField,
    enemyFields,
    enemyFieldHelp,
    enemyFieldVisible,
    enemyNumberProblem,
    enemyNumberRule,
    enemyOptionText,
    enemyOutsideObserved,
    nativeEnemyField,
    nativeEnemyFields,
    type EnemyNumberRule
} from '../../forge/enemy/enemy-fields.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {Combobox} from '../../shared/ui/combobox.tsx';
import {
    draftValue,
    editKind,
    enemyControllerBits,
    ENEMY_MATERIAL_ID,
    isEdited,
    rangeOf,
    type EnemyPartId,
    type ProfileParameter
} from '../../forge/enemy/enemy-editor-model.ts';
import {ABILITIES_ID, sourceEnemyId} from '../../forge/enemy/enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from '../../forge/enemy/enemy-authoring-reference.ts';
import {choiceOptions, hitMaterialOptions} from './enemy-choice-labels.ts';
import {forgeFieldLabel, observedText, parameterLabel, parameterValueText} from './enemy-difference.tsx';
import {fieldId, type EnemyEdit} from './enemy-editing.ts';
import {formatNumber} from '../../shared/i18n/format.ts';

export const numberText = (value: number) => (Number.isFinite(value) ? formatNumber(value, {maximumFractionDigits: 4}) : String(value));
export const partName = (part: EnemyPartId | null) => (part ? t(`enemy.part.${part}`) : t('enemy.appearanceWhole'));
/** 一格里的数：最多四位小数，不分组。 */
const NUMBER_FORMAT: Intl.NumberFormatOptions = {maximumFractionDigits: 4, useGrouping: false};
/** 这两个二维值的 x/y 其实是下限/上限。 */
const orderedVector = (id: string) => nativeEnemyFields().some(field => field.editor.ordered && field.editor.parameterId === id);
const unitOf = (parameter: ProfileParameter) =>
    parameter.unit?.symbol && !['unknown', 'unverified', 'probability', 'bool'].includes(parameter.unit.symbol) ? parameter.unit.symbol : undefined;
/** 标签放不下时省略，悬停看全名。 */
const labelOf = (text: string) => <span title={text}>{text}</span>;

/** 行内只说明结果（「按原版规则取值」）；规则与各情境的读数在 ⓘ 里。 */
export function vanillaInlineText(original: VanillaFieldValue | undefined): string {
    const terminal = vanillaTerminalText(original);
    if (terminal) return terminal;
    if (original && ['from-code', 'found-offline'].includes(original.status)) return t('enemy.readingSummary.rule');
    if (original?.status === 'found-ingame' && original.value === undefined && original.runtimeReadings?.length) return t('enemy.readingSummary.context');
    return t('enemy.pendingCaptureShort');
}
/** 原版未知时显示准确的短结果，不放一个假值或整段规则。 */
export function PendingValue({original}: {original?: VanillaFieldValue} = {}) {
    const terminal = vanillaTerminalText(original);
    if (terminal)
        return (
            <PropertyText className="text-fg-3">
                <span data-vanilla-terminal={original!.status}>{terminal}</span>
            </PropertyText>
        );
    if (original && ['from-code', 'found-offline'].includes(original.status))
        return (
            <PropertyText className="text-fg-3">
                <span data-vanilla-rule="">{vanillaInlineText(original)}</span>
            </PropertyText>
        );
    if (original?.status === 'found-ingame' && original.value === undefined && original.runtimeReadings?.length)
        return <PropertyText className="text-fg-3">{vanillaInlineText(original)}</PropertyText>;
    return (
        <PropertyText className="text-fg-3">
            <span data-needs-capture="" title={t('enemy.pendingCapture')}>
                {t('enemy.pendingCaptureShort')}
            </span>
        </PropertyText>
    );
}
/** 一项（或一组状态）的原版读数；`color` 的值画成色块。 */
interface ReadingInput {
    label: string;
    original: VanillaFieldValue | undefined;
    color?: boolean;
}
/**
 * 原版规则与读数并进该字段的 ⓘ：每种情境一行的小表，列名写明按什么分行（时机、状态、部位）。几项字段的读数完全相同时只列一次；
 * 只有字段之间读数不同、要分表时，表名才写是哪几项（「平时、醒来时相同」）。规则的补充说明去重后折进「详情」。合并展示不改动原始证据。
 */
export function readingHelp(readings: readonly ReadingInput[]): Pick<HelpBodyProps, 'lead' | 'tables' | 'details'> {
    const groups: {key: string; labels: string[]; reading: VanillaReading; color: boolean}[] = [];
    for (const row of readings) {
        const reading = vanillaReading(row.original);
        if (!reading || (!reading.rows.length && !reading.lead.length && !reading.notes.length)) continue;
        const key = JSON.stringify([reading, !!row.color]),
            group = groups.find(item => item.key === key);
        if (group) group.labels.push(row.label);
        else groups.push({key, labels: [row.label], reading, color: !!row.color});
    }
    const lead: string[] = [],
        details: string[] = [],
        tables: HelpTable[] = [];
    // Name the fields only when the ⓘ covers several and they do not all read the same; one shared reading needs no name.
    const allNamed = readings.filter(row => row.label).length;
    for (const {labels, reading, color} of groups) {
        const named = labels.filter(Boolean);
        const caption =
            groups.length === 1 && named.length === allNamed
                ? undefined
                : named.length > 1
                  ? t('common.vanilla.sameFor', {labels: new Intl.ListFormat(getLanguage(), {type: 'conjunction'}).format(named)})
                  : named[0];
        if (reading.rows.length) {
            tables.push({
                caption,
                head: vanillaReadingHead(reading),
                rows: reading.rows.map(row => ({label: row.label, value: row.text ?? readingValue(row.value!, color)}))
            });
            details.push(...reading.lead);
        } else lead.push(...reading.lead.map(line => (caption ? caption + '：' + line : line)));
        details.push(...reading.notes);
    }
    return {lead, tables, details};
}
/** 一个字段的 ⓘ：先是字段自己的说明，再是原版读数的小表。 */
export function fieldHelp(lead: readonly (string | undefined)[], readings: readonly ReadingInput[] = []): ReactNode | undefined {
    const reading = readingHelp(readings);
    return helpBody({lead: [...lead.filter((line): line is string => !!line), ...(reading.lead ?? [])], tables: reading.tables, details: reading.details});
}
const readingValue = (value: VanillaValue, color: boolean): ReactNode =>
    color && Array.isArray(value) && value.length >= 3 && value.every(part => typeof part === 'number') ? (
        <HelpColor value={value as number[]} />
    ) : (
        vanillaValueText(value)
    );
/** 原版用过的范围之外的数：仍会导出，只在行下提醒。 */
function outsideObserved(parameter: ProfileParameter, value: JsonValue | undefined): boolean {
    const range = parameter.observed;
    if (!range) return false;
    const numbers =
        typeof value === 'number' ? [value] : isRecord(value) ? Object.values(value).filter((item): item is number => typeof item === 'number') : [];
    return numbers.some(number => enemyOutsideObserved(range, number));
}

/** 游戏能读的数写成一句话：「不小于 0 的整数」「大于 0 的数」。 */
function numberRuleText(rule: EnemyNumberRule): string {
    const shape =
        rule.min !== undefined && rule.max !== undefined
            ? 'between'
            : rule.min !== undefined
              ? rule.exclusiveMin
                  ? 'above'
                  : 'min'
              : rule.max !== undefined
                ? 'max'
                : 'none';
    return t(`enemy.numberRule.${rule.integer ? 'integer' : 'number'}.${shape}`, {min: numberText(rule.min ?? 0), max: numberText(rule.max ?? 0)});
}

/** The same native rule names the inline refusal and non-input action warning. */
export function numberRefusal(rule: EnemyNumberRule, value: number, field: string): string | undefined {
    return enemyNumberProblem(rule, value) ? t('enemy.numberRefused', {field, rule: numberRuleText(rule)}) : undefined;
}
/** 输入的数游戏读不了时不写进作品，并说清楚游戏收什么；能写时返回 true。 */
export function acceptNumber(rule: EnemyNumberRule, value: number, field: string): boolean {
    const reason = numberRefusal(rule, value, field);
    if (!reason) return true;
    notify(reason, {type: 'warning', id: 'enemy-number-refused'});
    return false;
}
/** 外观拼装里的颜色：每个分量是有限的数就收（可以超过 1）。 */
export function acceptColor(value: readonly number[], field: string): boolean {
    if (value.every(Number.isFinite)) return true;
    notify(t('enemy.valueRefused', {field, reason: t('enemy.refused.color')}), {type: 'warning', id: 'enemy-number-refused'});
    return false;
}
const forgeRule = (field: EnemyForgeField): EnemyNumberRule => ({
    integer: field.type === 'integer',
    ...(field.min !== undefined ? {min: field.min} : {}),
    ...(field.exclusiveMin ? {exclusiveMin: true} : {}),
    ...(field.max !== undefined ? {max: field.max} : {})
});
/** Forge 字段的值游戏读不了时不写，并说为什么；能写时返回 true。 */
function forgeRefusal(field: EnemyForgeField, value: unknown, label: string, fields?: Readonly<Record<string, unknown>>): string | undefined {
    const code = enemyForgeScalarProblem(field, value, fields);
    if (!code) return undefined;
    const reason = ['number', 'integer', 'range'].includes(code) ? numberRuleText(forgeRule(field)) : t('enemy.refused.' + code);
    return t('enemy.valueRefused', {field: label, reason});
}
function acceptForge(field: EnemyForgeField, value: unknown, label: string, fields?: Readonly<Record<string, unknown>>): boolean {
    const reason = forgeRefusal(field, value, label, fields);
    if (!reason) return true;
    notify(reason, {type: 'warning', id: 'enemy-number-refused'});
    return false;
}

/** 两头都有的「原版用过的范围」才有参考价值；只有一头（「≥ 0」）的不写。 */
const usefulRange = (range: string | null) => (range && range.includes('–') ? range : null);

/** 原生字段的说明：字段表里的话、原版用过的范围、三维的联动拖动。原版值不写（还原按钮上就有），
 *  游戏能读的数也不写（填了读不了的数会直接提示）。 */
function parameterHelp(parameter: ProfileParameter): string | undefined {
    const field = nativeEnemyField(parameter.id)!,
        range = usefulRange(observedText(parameter.observed, unitOf(parameter))),
        kind = editKind(parameter.valueShape);
    return (
        [enemyFieldHelp(field), range ? t('enemy.tooltipRangeText', {range}) : '', kind === 'vector3' ? t('enemy.tooltipShift') : '']
            .filter(Boolean)
            .join(' ') || undefined
    );
}

/** 原生字段的值与原版值。 */
function nativeState(work: EnemyEdit, parameter: ProfileParameter) {
    const draft = work.draft;
    return {
        value: draftValue(draft, parameter),
        vanilla: Object.hasOwn(draft.baseValues, parameter.id) ? draft.baseValues[parameter.id] : parameter.value,
        edited: isEdited(draft, parameter.id)
    };
}

/** 一个原生字段的控件（行里或一对里的一格）。 */
const nativeControl = (work: EnemyEdit, parameter: ProfileParameter) => <FieldControl input={nativeInput(work, parameter)} label={parameterLabel(parameter)} />;
function nativeInput(work: EnemyEdit, parameter: ProfileParameter): FieldInput {
    const {value} = nativeState(work, parameter),
        label = parameterLabel(parameter),
        definition = nativeEnemyField(parameter.id)!;
    const kind = editKind(parameter.valueShape),
        apply = (next: JsonValue) => work.applyNativeEdit(parameter.id, next);
    if (!definition.editor.writable) return {kind: 'readonly', value: parameterValueText(parameter, value, work.sources.profile)};
    if (parameter.id === ENEMY_MATERIAL_ID) {
        const options = hitMaterialOptions(work.sources.profile);
        return {
            kind: 'choice',
            searchable: true,
            value: String(value),
            items: options,
            onChange: next => {
                if (options.some(row => row.value === next)) work.setChoice(parameter.id, next);
            }
        };
    }
    if (kind === 'bool') return {kind: 'switch', checked: value === true, onChange: checked => work.setSwitch(parameter.id, checked)};
    // 框不夹数：游戏读不了的数（类型或读取器的硬要求）不写并说明，原版没用过的数照写、行下提醒。
    const rule = enemyNumberRule(definition),
        validate = (next: number) => numberRefusal(rule, next, label);
    if (kind === 'number' && typeof value === 'number') {
        const integer = rule.integer;
        return {
            kind: 'number',
            value,
            validate,
            onValueChange: next => {
                if (next !== null) work.setNumber(parameter.id, next);
            },
            step: integer ? 1 : 0.01,
            smallStep: integer ? 1 : 0.01,
            largeStep: integer ? 10 : 0.1,
            format: NUMBER_FORMAT,
            unit: unitOf(parameter)
        };
    }
    if (kind === 'range') {
        const current = rangeOf(value);
        const change = (bound: 'Min' | 'Max', next: number | null) => {
            if (next === null) return;
            work.setRange(parameter.id, bound === 'Min' ? next : current.min, bound === 'Max' ? next : current.max);
        };
        const cell = (bound: 'Min' | 'Max') => (
            <NumberField
                inline
                value={bound === 'Min' ? current.min : current.max}
                validate={validate}
                onValueChange={next => change(bound, next)}
                step={0.01}
                largeStep={0.1}
                format={NUMBER_FORMAT}
                unit={unitOf(parameter)}
            />
        );
        return {kind: 'custom', control: <PairCells labels={[t('enemy.cell.min'), t('enemy.cell.max')]}>{[cell('Min'), cell('Max')]}</PairCells>};
    }
    if (kind === 'vector2') {
        const current = isRecord(value) ? value : {},
            ordered = orderedVector(parameter.id);
        const axis = (name: 'x' | 'y') => (typeof current[name] === 'number' ? current[name] : 0);
        const cell = (name: 'x' | 'y') => (
            <NumberField
                inline
                value={axis(name)}
                validate={validate}
                onValueChange={next => {
                    if (next !== null) apply({...current, [name]: next});
                }}
                step={0.01}
                format={NUMBER_FORMAT}
            />
        );
        return {
            kind: 'custom',
            control: <PairCells labels={ordered ? [t('enemy.cell.min'), t('enemy.cell.max')] : ['X', 'Y']}>{[cell('x'), cell('y')]}</PairCells>
        };
    }
    if (kind === 'vector3') {
        const current = isRecord(value) ? value : {},
            axes: XYZValue = [current.x, current.y, current.z].map(axis => (typeof axis === 'number' ? axis : 0)) as XYZValue;
        return {
            kind: 'custom',
            control: (
                <XYZField
                    inline
                    value={axes}
                    onValueChange={next => {
                        if (next.every(value => acceptNumber(rule, value, label))) apply({...current, x: next[0], y: next[1], z: next[2]});
                    }}
                    step={0.01}
                    format={NUMBER_FORMAT}
                />
            )
        };
    }
    if (kind === 'controllers' && typeof value === 'number') {
        const options = choiceOptions(parameter, work.sources.profile)!,
            bits = enemyControllerBits(parameter.id),
            vanilla = nativeState(work, parameter).vanilla;
        const change = (next: string[]) => {
            const sum = next.reduce((total, item) => total | Number(item), 0);
            // 一个都不选游戏没得挑，保持原样；选回原版那一组就写回原版的原值（带符号扩展的高位），作品里不留改动。
            if (sum === 0) return;
            apply(typeof vanilla === 'number' && sum === (vanilla & bits) ? vanilla : sum);
        };
        return {
            kind: 'custom',
            control: (
                <Combobox
                    multiple
                    hideLabel
                    label={label}
                    placeholder={t('enemy.gait.add')}
                    emptyText={t('enemy.gait.none')}
                    clearLabel={t('enemy.gait.clear')}
                    openLabel={t('enemy.gait.show')}
                    removeLabel={t('enemy.gait.remove')}
                    items={options.map(row => ({value: row.value, label: row.label}))}
                    clearable={false}
                    value={options.filter(row => (value & Number(row.value)) !== 0).map(row => row.value)}
                    onValueChange={change}
                />
            )
        };
    }
    if (kind === 'choice') {
        // 脚步声存的是原生声音 ID（数字），外观定制存的是路径（文字）；选项统一用文字做值，提交时换回原来的类型。
        const options = choiceOptions(parameter, work.sources.profile)!;
        return {
            kind: 'choice',
            searchable: options.length > 8,
            value: String(value),
            items: options.map(row => ({value: row.value, label: row.label, hint: row.detail || undefined})),
            onChange: next => work.setChoice(parameter.id, next)
        };
    }
    return {kind: 'readonly', className: 'text-warn', value: t('enemy.unsupportedShape', {shape: parameter.valueShape})};
}

/** 一个原生字段一行：标签与说明、控件、改过时的原版值与恢复；超出原版用过的范围时下面一行提醒。 */
export function ParameterRow({work, parameter}: {work: EnemyEdit; parameter: ProfileParameter}) {
    const {value, vanilla, edited} = nativeState(work, parameter),
        label = parameterLabel(parameter),
        definition = nativeEnemyField(parameter.id)!;
    const kind = editKind(parameter.valueShape),
        vanillaText = parameterValueText(parameter, vanilla, work.sources.profile) + (unitOf(parameter) && kind === 'number' ? ' ' + unitOf(parameter) : '');
    const sound = ['enemyData.EnemySpottedDialogId', 'enemyData.SFXDataId'].includes(parameter.id);
    return (
        <FieldRow
            wrapper={{
                ...editorField(fieldId.parameter(parameter.id)),
                'data-parameter': parameter.id,
                'data-field-ids': enemyFields()
                    .filter(field => field.editor.parameterId === parameter.id)
                    .map(field => field.id)
                    .join(' ')
            }}
            wrapperClassName={cn('rounded-control', work.ui.invalid.has(parameter.id) && 'outline-1 outline-solid outline-danger')}
            label={labelOf(label)}
            help={
                [parameterHelp(parameter), sound ? t('enemy.originalSound', {name: parameterValueText(parameter, vanilla, work.sources.profile)}) : '']
                    .filter(Boolean)
                    .join(' ') || undefined
            }
            width={kind === 'vector3' || kind === 'controllers' || (kind === 'range' && unitOf(parameter)) ? 'wide' : 'default'}
            changed={edited}
            original={edited ? vanillaText : undefined}
            restoreLabel={t('enemy.restoreField', {field: label})}
            onRestore={() => work.resetParameter(parameter.id)}
            restoreDisabled={!definition.editor.writable}
            notes={[
                outsideObserved(parameter, value) && {
                    text: t('enemy.outsideObserved', {range: observedText(parameter.observed, unitOf(parameter))}),
                    data: {'data-outside-observed': ''}
                }
            ]}
        >
            {nativeControl(work, parameter)}
        </FieldRow>
    );
}

/** 两个原生字段合成一行两格（枪声唤醒的最近 / 最远、轻伤 / 重伤推动力度）：每格各自定位，整行一起还原。 */
export function NativePairRow({
    work,
    parameters,
    label,
    cells,
    separator = '–',
    help
}: {
    work: EnemyEdit;
    parameters: readonly [ProfileParameter, ProfileParameter];
    label: string;
    cells: readonly [string, string];
    separator?: string;
    help?: string;
}) {
    const states = parameters.map(parameter => nativeState(work, parameter));
    const edited = states.some(state => state.edited);
    const original = parameters
        .map((parameter, index) => parameterValueText(parameter, states[index]!.vanilla, work.sources.profile))
        .join(' ' + separator + ' ');
    return (
        <div data-native-pair={parameters.map(parameter => parameter.id).join(' ')} className="min-w-0">
            <PropertyRow
                label={labelOf(label)}
                width={parameters.some(parameter => unitOf(parameter)) ? 'wide' : 'default'}
                help={
                    help ??
                    (parameters
                        .map(parameter => parameterHelp(parameter))
                        .filter(Boolean)
                        .join(' ') ||
                        undefined)
                }
                changed={edited}
                original={edited ? original : undefined}
                restoreLabel={t('enemy.restoreField', {field: label})}
                onRestore={() => {
                    for (const parameter of parameters) if (isEdited(work.draft, parameter.id)) work.resetParameter(parameter.id);
                }}
            >
                <PairCells labels={[cells[0], cells[1]]} separator={separator}>
                    {
                        [0, 1].map(index => (
                            <span key={index} className="grid min-w-0" {...editorField(fieldId.parameter(parameters[index]!.id))}>
                                {nativeControl(work, parameters[index]!)}
                            </span>
                        )) as [ReactNode, ReactNode]
                    }
                </PairCells>
            </PropertyRow>
            {[
                ...new Set(
                    parameters
                        .filter((parameter, index) => outsideObserved(parameter, states[index]!.value))
                        .map(parameter => observedText(parameter.observed, unitOf(parameter)))
                )
            ].map(range => (
                <PanelWarning key={range} data-outside-observed="">
                    {t('enemy.outsideObserved', {range})}
                </PanelWarning>
            ))}
        </div>
    );
}

// ---- Forge 块字段 ----

/** 这一项现在显示吗：它的前提（同一块里的另一项、攻击方式里的某种能力）成立时才显示。 */
export function forgeFieldShown(work: EnemyEdit, field: EnemyForgeField): boolean {
    const rule = field.editor.visibleWhen;
    const visibleWhen = rule && (rule.ability !== undefined || rule.prefab !== undefined) ? rule : undefined;
    return enemyFieldVisible({...field.editor, requires: undefined, visibleWhen}, work.draft.forgeFields?.[field.block] ?? {}, abilitiesOf(work));
}
const abilitiesOf = (work: EnemyEdit) => (work.draft.values[ABILITIES_ID] ?? work.draft.baseValues[ABILITIES_ID] ?? []) as unknown as NativeEnemyAbility[];

const forgeValueText = (item: unknown): string =>
    propertyValueText(item, {number: numberText, boolean: value => t(value ? 'enemy.value.enabled' : 'enemy.value.disabled')});

/** 一项 Forge 字段现在的样子：作品里的值、游戏的值（或 Forge 默认）、按步态不同的几个原版值、能不能改、怎么写。 */
interface ForgeState {
    field: EnemyForgeField;
    original?: VanillaFieldValue;
    value: EnemyForgeScalar | undefined;
    /** 当前控制器的原版值；没有真源时留空。 */
    fallback: EnemyForgeScalar | undefined;
    /** 当前作品实际使用的值；颜色覆盖可能使未写大小走 Forge 默认。 */
    display: {value: EnemyForgeScalar | undefined; forgeDefault: boolean};
    /** 原版按出场用法有多个值，仅用于单值设置旁的说明。 */
    variants: readonly EnemyForgeScalar[];
    /** 保留所有控制器身份，原值相同的步态也不合并。 */
    controllers: readonly {animationController: number; value: EnemyForgeScalar}[];
    animationController?: number;
    edited: boolean;
    noVanilla: boolean;
    /** 依赖的另一项满足了才能改。 */
    enabled: boolean;
    /** 同一块里作品已经写的值（检查依赖与先后）。 */
    fields: Readonly<Record<string, unknown>> | undefined;
    set: (next: EnemyForgeScalar | undefined) => void;
}
export function forgeState(work: EnemyEdit, field: EnemyForgeField, controller?: number): ForgeState {
    const fields = work.draft.forgeFields?.[field.block],
        stored = fields?.[field.path];
    const sourceId = sourceEnemyId(work.currentPrototype(), work.draft.sourceVariant);
    const baseline = enemyForgeOriginal(sourceId, field);
    const controllers =
        field.block === ENEMY_ANIM_HANDLE_BLOCK
            ? (baseline?.variants ?? []).map(row => ({animationController: row.animationController, value: row.value as EnemyForgeScalar}))
            : [];
    const animationController = controller ?? controllers[0]?.animationController;
    const fallback = controllers.length
        ? controllers.find(row => row.animationController === animationController)?.value
        : baseline?.status === 'no-vanilla'
          ? enemyForgeDefault(field)
          : (baseline?.value as EnemyForgeScalar | undefined);
    const value = controllers.length
        ? (stored as EnemyControllerOverride[] | undefined)?.find(row => row.animationController === animationController)?.value
        : (stored as EnemyForgeScalar | undefined);
    const defaults = Object.fromEntries(
        enemyForgeFields()
            .filter(row => row.block === field.block)
            .map(row => {
                const original = enemyForgeOriginal(sourceId, row);
                return [row.path, original?.status === 'no-vanilla' ? enemyForgeDefault(row) : original?.value];
            })
    );
    const contexts = controllers.length ? [] : fallback === undefined ? (baseline?.contexts ?? []).map(row => row.value as EnemyForgeScalar) : [];
    const variants = contexts.filter((row, index, all) => all.findIndex(other => jsonEqual(other, row)) === index);
    // 普通字段写回原版值就去掉覆盖；追踪器大小保留显式输入，去掉它可能激活颜色覆盖后的 Forge 默认。
    const set = (next: EnemyForgeScalar | undefined) => {
        const changed = enemyForgeEditedValue(field, next, fallback);
        if (field.block === ENEMY_ANIM_HANDLE_BLOCK) {
            if (animationController !== undefined) work.setForgeControllerField(field.path, animationController, changed);
        } else work.setForgeField(field.block, field.path, changed);
    };
    return {
        field,
        original: baseline,
        value,
        fallback,
        display: enemyForgeDisplayValue(field, value, fallback, fields),
        variants,
        controllers,
        animationController,
        edited: stored !== undefined,
        noVanilla: baseline?.status === 'no-vanilla',
        enabled: enemyFieldVisible(
            field.editor,
            field.block === ENEMY_SCANNER_BLOCK && field.requires ? (fields ?? {}) : {...defaults, ...fields},
            abilitiesOf(work)
        ),
        fields,
        set
    };
}
/** 改过的 Forge 字段旁注的原版值（没有原版时写 Forge 默认）。 */
function forgeOriginal(state: ForgeState): string | undefined {
    if (state.value === undefined) return undefined;
    if (state.fallback !== undefined) return forgeValueText(state.fallback);
    return state.variants.length ? state.variants.map(forgeValueText).join(' · ') : vanillaInlineText(state.original);
}
const forgeUnit = (field: EnemyForgeField) => (field.unit ? t('enemy.forgeFields.unit.' + field.unit) : undefined);
const forgeNumeric = (field: EnemyForgeField) => field.type === 'number' || field.type === 'integer';
const forgeHelp = (state: ForgeState) => {
    const field = state.field;
    // 步态各行只是同一项按步态拆开，没有要额外说明的。
    if (field.block === ENEMY_ANIM_HANDLE_BLOCK) return undefined;
    const range = forgeNumeric(field) ? usefulRange(observedText(field.observed, forgeUnit(field))) : null;
    return (
        [
            enemyFieldHelp(enemyField(`enemy.${field.block}.${field.path}`)),
            state.fallback === undefined && !state.variants.length && !state.noVanilla ? t('enemy.unknownVanillaHelp') : '',
            state.variants.length ? t('enemy.sharedContextValue', {values: state.variants.map(forgeValueText).join(' · ')}) : '',
            state.display.forgeDefault && typeof state.display.value === 'number' ? t('enemy.forgeDefaultValue', {value: numberText(state.display.value)}) : '',
            range ? t('enemy.tooltipRangeText', {range}) : ''
        ]
            .filter(Boolean)
            .join(' ') || undefined
    );
};
/** 作者写的数在原版用过的范围之外：照样导出，只提醒。 */
const forgeOutsideObserved = (state: ForgeState) =>
    forgeNumeric(state.field) && typeof state.value === 'number' && enemyOutsideObserved(state.field.observed, state.value);

/**
 * 一项 Forge 字段的控件：开关、颜色、一对数、近战时机三段、文字或一个数。框里总是游戏会用的值（改过的，或原版）；
 * 原版值未知时框是空的，留空就用原版。`shown` 是没改时显示的值，按步态不同的那几行各自传进来。
 */
function ForgeControl({
    state,
    shown = state.display.value,
    label,
    members,
    labelledBy
}: {
    state: ForgeState;
    shown?: EnemyForgeScalar;
    label: string;
    /** 表格里的格子没有属性行，用行名与列名的 id 给框起名字。 */
    labelledBy?: string;
    /** 一组数里这一行管哪几个（近战时机：总时长一行，伤害时段一行两格）。 */
    members?: readonly number[];
}) {
    return <FieldControl input={forgeInput(state, state.value ?? shown, label, members)} label={label} disabled={!state.enabled} labelledBy={labelledBy} />;
}
function forgeInput(state: ForgeState, current: EnemyForgeScalar | undefined, label: string, members: readonly number[] | undefined): FieldInput {
    const {field, value, enabled, fields, set} = state;
    // 原版值未知时照样能填：数、文字和开关留空就是原版；成组的数不能只填一半，仍只读。
    if (current === undefined && (field.type === 'pair' || field.type === 'timing'))
        return {kind: 'custom', control: <PendingValue original={state.original} />};
    if (field.type === 'boolean' && typeof current !== 'boolean')
        return {
            kind: 'choice',
            value: 'original',
            items: [
                {value: 'original', label: current === undefined ? t('enemy.value.original') : vanillaValueText(current)},
                {value: 'true', label: t('enemy.value.enabled')},
                {value: 'false', label: t('enemy.value.disabled')}
            ],
            onChange: next => set(next === 'original' ? undefined : next === 'true')
        };
    const disabled = !enabled;
    if (field.type === 'boolean') return {kind: 'switch', checked: current === true, onChange: next => set(next)};
    if (field.type === 'color')
        return {
            kind: 'custom',
            control: (
                <ColorField
                    value={current as number[] | undefined}
                    channel={field.channel}
                    label={label}
                    disabled={disabled}
                    edited={value !== undefined}
                    valid={next => acceptForge(field, next, label)}
                    onCommit={set}
                />
            )
        };
    if (field.type === 'pair' || field.type === 'timing') {
        const names: readonly string[] = field.type === 'timing' ? ENEMY_TIMING_MEMBERS.map(member => 'timing' + member) : (field.parts ?? ['0', '1']);
        const numbers = current as number[],
            shownMembers = members ?? names.map((_, index) => index);
        const candidate = (index: number, next: number) => numbers.map((item, at) => (at === index ? next : item));
        const cell = (index: number) => (
            <NumberField
                inline
                value={numbers[index] ?? null}
                validate={next => forgeRefusal(field, candidate(index, next), label)}
                disabled={disabled}
                step={0.01}
                largeStep={0.1}
                format={NUMBER_FORMAT}
                unit={forgeUnit(field)}
                onValueChange={next => {
                    if (next !== null) set(candidate(index, next));
                }}
            />
        );
        const [first, second] = shownMembers;
        return {
            kind: 'custom',
            control:
                second === undefined ? (
                    cell(first!)
                ) : (
                    <PairCells
                        labels={[t(`enemy.forgeFields.pair.${names[first!]}`), t(`enemy.forgeFields.pair.${names[second]}`)]}
                        separator={field.type === 'timing' ? '–' : '·'}
                    >
                        {[cell(first!), cell(second)]}
                    </PairCells>
                )
        };
    }
    if (field.type === 'choice')
        return {
            kind: 'choice',
            value: typeof current === 'string' ? current : '',
            items: (field.editor.options ?? []).map(option => ({value: option.value, label: enemyOptionText(option)})),
            onChange: next => set(next)
        };
    const numeric = enemyForgeNumber(current);
    // 没有统一原版值时框是空的，占位写「原版值」：留空就是原版。Forge 默认值的来历在 ⓘ 里。
    return {
        kind: 'number',
        value: numeric,
        validate: next => forgeRefusal(field, next, label, fields),
        step: field.type === 'integer' ? 1 : 0.01,
        largeStep: field.type === 'integer' ? 10 : 0.1,
        format: NUMBER_FORMAT,
        unit: forgeUnit(field),
        placeholder: numeric === null ? t('enemy.value.original') : undefined,
        onValueChange: next => set(next === null ? undefined : next)
    };
}

/**
 * 一项 Forge 字段一行；`label` 换掉字段表里的名字（成组排在一节里时更短）。近战时机是两行：总时长一行，伤害时段一行两格。
 * 每个控制器始终保留独立行，单格编辑只写该控制器。
 */
export function ForgeRow({work, field, label: named}: {work: EnemyEdit; field: EnemyForgeField; label?: string}) {
    const state = forgeState(work, field),
        label = named ?? forgeFieldLabel(field),
        definition = enemyField(`enemy.${field.block}.${field.path}`);
    const rows = (cell: ForgeState, rowLabel: string) => {
        const own = {
            changed: cell.value !== undefined,
            original: forgeOriginal(cell),
            restoreLabel: t('enemy.restoreField', {field: rowLabel}),
            onRestore: () => cell.set(undefined),
            help: fieldHelp([forgeHelp(cell)], [{label: '', original: cell.original, color: field.type === 'color'}])
        };
        if (field.type === 'timing' && (cell.value ?? cell.fallback) !== undefined)
            return (
                <>
                    <PropertyRow label={labelOf(rowLabel)} {...own}>
                        <ForgeControl state={cell} label={rowLabel} members={[0]} />
                    </PropertyRow>
                    <PropertyRow className="pl-3" width="wide" label={labelOf(t('enemy.cell.damageWindow'))}>
                        <ForgeControl state={cell} label={rowLabel} members={[1, 2]} />
                    </PropertyRow>
                </>
            );
        return (
            <PropertyRow label={labelOf(rowLabel)} width={field.type === 'pair' && field.unit ? 'wide' : 'default'} {...own}>
                <ForgeControl state={cell} label={rowLabel} />
            </PropertyRow>
        );
    };
    return (
        <div
            {...editorField(fieldId.forge(field.block, field.path))}
            data-forge-field={field.path}
            data-field-ids={definition.id}
            className="min-w-0 rounded-control"
        >
            {state.controllers.length > 1 ? (
                <>
                    <PropertyRow
                        label={labelOf(label)}
                        help={forgeHelp(state)}
                        changed={state.edited}
                        restoreLabel={t('enemy.restoreField', {field: label})}
                        onRestore={() => work.setForgeField(field.block, field.path, undefined)}
                    >
                        <PropertyText className="text-fg-3">{t('enemy.variesByGait')}</PropertyText>
                    </PropertyRow>
                    <div className="grid min-w-0 gap-0.5 pl-3">
                        {state.controllers.map((gait, index) => (
                            <div
                                key={gait.animationController}
                                data-animation-controller={gait.animationController}
                                {...editorField(fieldId.forge(field.block, field.path, gait.animationController))}
                            >
                                {rows(forgeState(work, field, gait.animationController), t('enemy.gaitShort', {index: index + 1}))}
                            </div>
                        ))}
                    </div>
                </>
            ) : (
                rows(state, label)
            )}
            {forgeOutsideObserved(state) && (
                <PanelWarning data-outside-observed="">{t('enemy.outsideObserved', {range: observedText(field.observed, forgeUnit(field))})}</PanelWarning>
            )}
        </div>
    );
}

/** 两个 Forge 字段合成一行两格（雾的开始 / 结束、冲刺冷却的下限 / 上限、伤害时段）：每格各自定位，整行一起还原。 */
export function ForgeCellsRow({
    work,
    fields,
    label,
    cells,
    separator = '–',
    help,
    className
}: {
    work: EnemyEdit;
    fields: readonly [EnemyForgeField, EnemyForgeField];
    label: string;
    cells: readonly [string, string];
    separator?: string;
    help?: string;
    className?: string;
}) {
    const states = fields.map(field => forgeState(work, field)),
        edited = states.some(state => state.edited);
    const original = states
        .map(state =>
            state.controllers.length > 1
                ? state.controllers.map(row => forgeValueText(row.value)).join(' · ')
                : state.fallback !== undefined
                  ? forgeValueText(state.fallback)
                  : state.variants.length
                    ? state.variants.map(forgeValueText).join(' · ')
                    : vanillaInlineText(state.original)
        )
        .join(' ' + separator + ' ');
    const varying = states.every(state => state.controllers.length > 1);
    const controls = (rowLabel: string, locate: boolean) =>
        states.map((state, index) => (
            <span
                key={index}
                className="grid min-w-0"
                {...(locate ? editorField(fieldId.forge(fields[index]!.block, fields[index]!.path)) : {})}
                data-forge-field={fields[index]!.path}
            >
                <ForgeControl state={state} label={rowLabel + ' ' + cells[index]} />
            </span>
        ));
    const help_ =
        help ??
        fieldHelp(
            states.map(forgeHelp),
            states.map((state, index) => ({label: cells[index]!, original: state.original, color: fields[index]!.type === 'color'}))
        );
    const restore = {
        changed: edited,
        original: edited ? original : undefined,
        restoreLabel: t('enemy.restoreField', {field: label}),
        onRestore: () => work.setForgeFields(fields.map(field => ({block: field.block, path: field.path, value: undefined})))
    };
    if (varying) {
        // 小表：左列步态，右边两列各一项；格子用「步态 + 列名」读名字。
        const base = `forge-cells-${fields[0].path}`,
            gaits = states[0]!.controllers;
        return (
            <div data-forge-cells={fields.map(field => field.path).join(' ')} className={cn('min-w-0 rounded-control', className)}>
                <PropertyRow label={labelOf(label)} help={help_} {...restore}>
                    <PropertyText className="text-fg-3">{t('enemy.variesByGait')}</PropertyText>
                </PropertyRow>
                <div
                    role="group"
                    aria-label={label}
                    className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-1.5 gap-y-0.5 pl-3"
                >
                    <span />
                    {cells.map((cell, index) => (
                        <span key={index} id={`${base}-c${index}`} className="truncate text-label text-fg-3">
                            {cell}
                        </span>
                    ))}
                    {gaits.map((gait, row) => {
                        const rowId = `${base}-g${gait.animationController}`;
                        return (
                            <Fragment key={gait.animationController}>
                                <span id={rowId} className="truncate pr-1 text-ui-sm text-fg-2">
                                    {t('enemy.gaitShort', {index: row + 1})}
                                </span>
                                {fields.map((field, index) => {
                                    const state = forgeState(work, field, gait.animationController);
                                    return (
                                        <span
                                            key={index}
                                            className="grid min-w-0"
                                            data-forge-field={field.path}
                                            data-animation-controller={gait.animationController}
                                            data-changed={state.value !== undefined || undefined}
                                            {...editorField(fieldId.forge(field.block, field.path, gait.animationController))}
                                        >
                                            {row === 0 && <span {...editorField(fieldId.forge(field.block, field.path))} />}
                                            <ForgeControl state={state} label={label + ' ' + cells[index]} labelledBy={`${rowId} ${base}-c${index}`} />
                                        </span>
                                    );
                                })}
                            </Fragment>
                        );
                    })}
                </div>
            </div>
        );
    }
    const single = controls(label, true);
    return (
        <div data-forge-cells={fields.map(field => field.path).join(' ')} className={cn('min-w-0 rounded-control', className)}>
            <PropertyRow
                label={labelOf(label)}
                width={fields.some(field => field.unit || field.type === 'color') ? 'wide' : 'default'}
                help={help_}
                {...restore}
            >
                <PairCells labels={cells} separator={separator}>
                    {[single[0], single[1]]}
                </PairCells>
            </PropertyRow>
        </div>
    );
}
/** 控制器身份不同的两项不能按行配对；改动与否不改变布局。 */
export function forgeCellsSplit(states: readonly ForgeState[]): boolean {
    return new Set(states.map(state => JSON.stringify(state.controllers.map(row => row.animationController)))).size > 1;
}
