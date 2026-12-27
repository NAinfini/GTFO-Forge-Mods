import {createContext, useContext, useEffect, useId, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode} from 'react';
import {Input, Textarea} from '../../../shared/ui/input.tsx';
import {SimpleTooltip, Tooltip, TooltipContent, TooltipTrigger} from '../../../shared/ui/tooltip.tsx';
import {Switch} from '../../../shared/ui/switch.tsx';
import {PropertyRow, PropertyText} from '../../../shared/ui/property-row.tsx';
import {FieldRow as SharedFieldRow} from '../../../shared/editor/field-control.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {usualRangeHint} from '../../../forge/usual-range.ts';
import {MapSelectField as SelectField} from './map-select-field.tsx';
import {Combobox, type ComboboxOption} from '../../../shared/ui/combobox.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {Pencil} from 'lucide-react';
import {mapControl, mapControlChoices, mapControlProps} from '../../../forge/map/map-fields.ts';
import {applyGameColor, hasGameColor} from '../../../forge/game-rich-text.ts';
import {GameColorBar, GameText} from '../../../shared/editor/game-text-color.tsx';

/** 地图编辑器的表单控件。文本与数字在失焦或回车时提交一次命令，输入中的值只是草稿：草稿登记在
 *  `MapDrafts` 里，保存（Ctrl+S、离开页面）先提交全部有效草稿，任何一个无效就点名它并拒绝保存；
 *  Esc 或 `MapDrafts.discardAll()` 把草稿丢回已提交值，不写工程。选择框与勾选框没有中间态，改了就提交。 */

import {MapDrafts, type MapDraft} from '../state/map-drafts.ts';
export const MapDraftContext = createContext<MapDrafts | null>(null);

type Commit<T> = (value: T) => boolean | void;
/** 单行与多行控件共用的那部分 DOM 接口：草稿逻辑不关心是哪一个。 */
type DraftControl = HTMLElement & {setCustomValidity(message: string): void; reportValidity(): boolean; focus(): void};
/** 一个登记成草稿的输入：`parse` 把文字变成值，返回 null 表示无效（附带说明）。 */
function useDraftInput<T, E extends DraftControl = HTMLInputElement>(
    value: T,
    format: (value: T) => string,
    parse: (text: string) => {value: T} | {error: string},
    onCommit: Commit<T>
) {
    const drafts = useContext(MapDraftContext),
        id = useRef(Symbol()),
        input = useRef<E | null>(null);
    const [text, setText] = useState(() => format(value));
    const [error, setError] = useState('');
    const state = useRef({text, value, format, parse, onCommit});
    state.current = {text, value, format, parse, onCommit};
    useEffect(() => {
        const next = state.current.format(value);
        state.current.text = next;
        setText(next);
        setError('');
        input.current?.setCustomValidity('');
    }, [value]);
    const draft = useRef<MapDraft>(null as never);
    draft.current ??= {
        dirty: () => state.current.text !== state.current.format(state.current.value),
        invalid: () => 'error' in state.current.parse(state.current.text),
        focus: () => {
            const parsed = state.current.parse(state.current.text);
            if ('error' in parsed) {
                setError(parsed.error);
                input.current?.setCustomValidity(parsed.error);
            }
            input.current?.focus();
        },
        // Esc 回到已提交值：`state.current.text` 和 React 状态一起改，脏标记不会和屏幕上的文字错开一帧。
        discard: () => {
            const s = state.current,
                next = s.format(s.value);
            input.current?.setCustomValidity('');
            setError('');
            s.text = next;
            setText(next);
        },
        commit: () => {
            const s = state.current,
                parsed = s.parse(s.text);
            if ('error' in parsed) {
                setError(parsed.error);
                input.current?.setCustomValidity(parsed.error);
                return false;
            }
            setError('');
            input.current?.setCustomValidity('');
            if (s.format(parsed.value) === s.format(s.value)) return true;
            if (s.onCommit(parsed.value) === false) return false;
            s.value = parsed.value;
            return true;
        }
    };
    useEffect(() => drafts?.register(id.current, draft.current), [drafts]);
    const onChange = (next: string) => {
        state.current.text = next;
        input.current?.setCustomValidity('');
        setError('');
        setText(next);
        drafts?.touch();
    };
    const commit = () => {
        draft.current.commit();
        drafts?.touch();
    };
    const discard = () => {
        const dirty = draft.current.dirty();
        draft.current.discard();
        if (dirty) drafts?.touch();
    };
    return {
        input,
        text,
        error,
        onChange,
        commit,
        discard,
        /** 单行输入框的共用属性：Esc 只丢弃这一个字段的草稿，不让外层把这次 Esc 当成关闭 / 取消；输入法组合中的 Enter 不是提交。 */
        inputProps: {
            ref: input,
            value: text,
            'aria-invalid': error ? (true as const) : undefined,
            onChange: (event: {target: {value: string}}) => onChange(event.target.value),
            onBlur: commit,
            onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    discard();
                    return;
                }
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    commit();
                }
            }
        }
    };
}

/** 有原版起点的字段（以原版雾为起点的雾）：和起点不同时左侧亮条，悬停给出恢复。 */
export interface FieldBaselineValue {
    changed: boolean;
    original?: unknown;
    onRestore: () => void;
}
const FieldBaseline = createContext<FieldBaselineValue | null>(null);
/** 给里面的字段套上起点比较（改过的行亮条、可恢复），用于没有控件编号的字段。 */
export function WithBaseline({baseline, children}: {baseline?: FieldBaselineValue; children: ReactNode}) {
    return baseline ? <FieldBaseline value={baseline}>{children}</FieldBaseline> : <>{children}</>;
}

/** 一行字段：共用的 FieldRow，带上地图的原版起点比较（`WithBaseline`）与草稿输错时行下的一句说明。`help` 是这个字段在游戏里具体做什么的
 *  一句说明，放在标签旁的 ⓘ 里；输错时说明在这一行下面，控件标红。 */
function FieldRow({
    label,
    help,
    children,
    className,
    error,
    hints,
    wide = false
}: {
    label: ReactNode;
    help?: string;
    children: ReactNode;
    className?: string;
    error?: string;
    /** 不阻断的提示（超出原版常见范围）：值照样提交，提示写在这一行下面。 */ hints?: readonly string[];
    wide?: boolean;
}) {
    const baseline = useContext(FieldBaseline);
    return (
        <SharedFieldRow
            wrapper={{'data-invalid': error ? '' : undefined}}
            wrapperClassName={['map-property', className].filter(Boolean).join(' ')}
            label={label}
            help={help || undefined}
            width={wide ? 'wide' : 'default'}
            changed={baseline?.changed}
            original={baseline?.original}
            onRestore={baseline?.onRestore}
            notes={error ? undefined : hints?.map(hint => ({text: hint, tone: 'info', data: {'data-slot': 'field-hint'}}))}
            below={
                error && (
                    <p data-slot="field-error" className="m-0 pb-1 text-right text-ui-sm text-danger-ink">
                        {error}
                    </p>
                )
            }
        >
            {children}
        </SharedFieldRow>
    );
}

/** 长文字（简报、说明）：标签在上、文本框占整行——多行文字放不进右边那一栏。 */
function StackedRow({label, children, className, error}: {label: ReactNode; children: (id: string) => ReactNode; className?: string; error?: string}) {
    const id = useId();
    return (
        <div
            data-slot="map-stacked-row"
            className={['map-property grid min-w-0 gap-1 py-1', className].filter(Boolean).join(' ')}
            data-invalid={error ? '' : undefined}
        >
            <label htmlFor={id} className="text-ui text-fg-2">
                {label}
            </label>
            {children(id)}
            {error && (
                <p data-slot="field-error" className="m-0 text-ui-sm text-danger-ink">
                    {error}
                </p>
            )}
        </div>
    );
}

/** `maxLength` 不给或为 null 表示不限长度；只有格式或游戏确实收不下的字段才给。
 *  `validate` 返回一句错误说明时这次输入不提交，说明显示在字段下面。 */
export function TextField({
    label,
    help,
    value,
    onCommit,
    maxLength,
    placeholder,
    required = false,
    validate,
    className,
    id,
    heading = false,
    stacked = false
}: {
    label: ReactNode;
    help?: string;
    value: string;
    onCommit: Commit<string>;
    maxLength?: number | null;
    placeholder?: string;
    required?: boolean;
    validate?: (text: string) => string | null;
    className?: string;
    id?: string;
    heading?: boolean;
    /** 名称这类长短不定的文字：标签在上、输入框占整行。 */ stacked?: boolean;
}) {
    const field = useDraftInput(
        value ?? '',
        text => text,
        text => {
            if (required && !text.trim()) return {error: t('map.nameRequired')};
            const error = validate?.(text);
            return error ? {error} : {value: text};
        },
        onCommit
    );
    if (heading)
        return (
            <span className="relative min-w-0 flex-1">
                <Input
                    {...field.inputProps}
                    aria-label={String(label)}
                    maxLength={maxLength ?? undefined}
                    required={required}
                    title={field.error || field.text}
                    className="-mx-1 h-7 w-[calc(100%+0.5rem)] truncate border-transparent bg-transparent pr-6 pl-1 text-section font-semibold hover:border-line focus-visible:border-line-strong focus-visible:bg-raised aria-invalid:border-danger"
                />
                <Pencil aria-hidden="true" className="pointer-events-none absolute top-1/2 right-1 size-3 -translate-y-1/2 text-fg-3" />
                {field.error && (
                    <span role="alert" className="block text-ui-sm text-danger-ink">
                        {field.error}
                    </span>
                )}
            </span>
        );
    const input = (rowId?: string) => (
        <Input inline {...field.inputProps} id={id ?? rowId} maxLength={maxLength ?? undefined} placeholder={placeholder} required={required} />
    );
    if (stacked)
        return (
            <StackedRow label={label} className={className} error={field.error}>
                {input}
            </StackedRow>
        );
    return (
        <FieldRow label={label} help={help} className={className} error={field.error} wide>
            {input()}
        </FieldRow>
    );
}

/** 多行文本：回车换行，所以只在失焦时提交；Esc 丢弃草稿，草稿与单行文本一样登记在 `MapDraftContext`。 */
function TextAreaField({
    label,
    value,
    onCommit,
    rows = 3,
    placeholder,
    className,
    colors = false
}: {
    label: ReactNode;
    value: string;
    onCommit: Commit<string>;
    rows?: number;
    placeholder?: string;
    className?: string;
    /** 游戏里按原版富文本显示的文字：选中一段就能着色，有颜色时下面画出游戏里的样子。 */ colors?: boolean;
}) {
    const field = useDraftInput<string, HTMLTextAreaElement>(
        value ?? '',
        text => text,
        text => ({value: text}),
        onCommit
    );
    const paint = (color: string | null) => {
        const area = field.input.current;
        if (!area) return;
        const next = applyGameColor(field.text, area.selectionStart, area.selectionEnd, color);
        if (next.text === field.text) return;
        field.onChange(next.text);
        field.commit();
        requestAnimationFrame(() => {
            area.setSelectionRange(next.start, next.end);
            area.focus();
        });
    };
    return (
        <StackedRow label={label} className={className} error={field.error}>
            {id => (
                <>
                    <Textarea
                        ref={field.input}
                        id={id}
                        value={field.text}
                        rows={rows}
                        placeholder={placeholder}
                        onChange={event => field.onChange(event.target.value)}
                        onBlur={field.commit}
                        onKeyDown={event => {
                            if (event.key === 'Escape') {
                                event.stopPropagation();
                                field.discard();
                            }
                        }}
                    />
                    {colors ? <GameColorBar onColor={paint} /> : null}
                    {colors && hasGameColor(field.text) ? <GameText text={field.text} data-text-color-preview="" /> : null}
                </>
            )}
        </StackedRow>
    );
}

export interface NumberOptions {
    min?: number;
    max?: number;
    step?: number | 'any';
    integer?: boolean;
}
function numberParser({min, max, integer}: NumberOptions) {
    return (text: string): {value: number} | {error: string} => {
        const value = Number(text);
        if (!text.trim() || !Number.isFinite(value)) return {error: t('mapInspector.numberRequired')};
        if (integer && !Number.isInteger(value)) return {error: t('mapInspector.numberRequired')};
        if ((min !== undefined && value < min) || (max !== undefined && value > max))
            return {error: t('mapInspector.numberRange', {min: min ?? '−∞', max: max ?? '∞'})};
        return {value};
    };
}
const formatNumber = (value: number) => (Number.isFinite(value) ? String(Number(value.toFixed(4))) : '');
/** 原版常见范围：越过只提示，值照样提交；`min` / `max` 才是不提交的硬边界。 */
export interface UsualRangeOptions {
    warnMin?: number;
    warnMax?: number;
}
/** 输入框里正在填的数超出常见范围时的一句提示（不点名字段：提示就贴在这一格旁边）。 */
const draftHint = (text: string, {warnMin, warnMax}: UsualRangeOptions, label?: string) =>
    text.trim() ? usualRangeHint(label, {min: warnMin, max: warnMax}, Number(text)) : undefined;
/** 格子没有行下空间：超出常见范围时格子描蓝边，提示在悬停里（输错的红边与说明优先）。 */
const cellHintClass = (error: string, hint: string | undefined) => (!error && hint ? ' border-info' : '');

/** `onPreview` 给半径、范围这类要在画面上实时看到的数值：每填一个有效的数就交出来，无效或提交、放弃之后交出 null；
 *  写进工程仍然只在失焦或回车时发生一次。 */
export function NumberInput({
    label,
    help,
    value,
    onCommit,
    onPreview,
    min,
    max,
    warnMin,
    warnMax,
    step = 'any',
    integer = false,
    className,
    unit
}: {
    label: ReactNode;
    help?: string;
    value: number;
    onCommit: Commit<number>;
    onPreview?: (value: number | null) => void;
    className?: string;
    unit?: string;
} & NumberOptions &
    UsualRangeOptions) {
    const parse = numberParser({min, max, integer});
    const field = useDraftInput(value, formatNumber, parse, onCommit);
    const hint = draftHint(field.text, {warnMin, warnMax}),
        unitId = useId();
    const preview = useRef(onPreview);
    preview.current = onPreview;
    useEffect(() => () => preview.current?.(null), []);
    const finish = (run: () => void) => {
        run();
        preview.current?.(null);
    };
    return (
        <FieldRow label={label} help={help} className={className} error={field.error} hints={hint ? [hint] : undefined}>
            <Input
                inline
                ref={field.input}
                type="number"
                inputMode="decimal"
                value={field.text}
                min={min}
                max={max}
                step={step}
                aria-invalid={field.error ? true : undefined}
                aria-describedby={unit ? unitId : undefined}
                className="text-right tabular-nums"
                onChange={event => {
                    const text = event.target.value;
                    field.onChange(text);
                    if (preview.current) {
                        const parsed = parse(text);
                        preview.current('value' in parsed ? parsed.value : null);
                    }
                }}
                onBlur={() => finish(field.commit)}
                onKeyDown={event => {
                    if (event.key === 'Escape') {
                        event.stopPropagation();
                        finish(field.discard);
                        return;
                    }
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        finish(field.commit);
                    }
                }}
            />
            {unit ? (
                <span id={unitId} data-field-unit="" className="ml-1 shrink-0 text-ui-sm text-fg-3">
                    {unit}
                </span>
            ) : null}
        </FieldRow>
    );
}

/** 表格里的一格数字：行首与列头已经说了它是什么，所以不再显示标签，`label` 是读屏读的完整名字。
 *  草稿、校验与提交和 `NumberInput` 是同一套；输错时格子标红，超出原版常见范围时描蓝边，说明都在悬停提示里。 */
export function CellNumber({
    label,
    value,
    onCommit,
    min,
    max,
    warnMin,
    warnMax,
    step = 'any',
    integer = false,
    className
}: {label: string; value: number; onCommit: Commit<number>; className?: string} & NumberOptions & UsualRangeOptions) {
    const field = useDraftInput(value, formatNumber, numberParser({min, max, integer}), onCommit);
    const hint = draftHint(field.text, {warnMin, warnMax}, label);
    return (
        <Tooltip disabled={!(field.error || hint)}>
            <TooltipTrigger
                render={
                    <Input
                        {...field.inputProps}
                        aria-label={label}
                        data-usual-range={!field.error && hint ? '' : undefined}
                        type="number"
                        inputMode="decimal"
                        min={min}
                        max={max}
                        step={step}
                        className={'h-control-sm text-right tabular-nums ' + (className ?? '') + cellHintClass(field.error, hint)}
                    />
                }
            />
            <TooltipContent>{field.error || hint}</TooltipContent>
        </Tooltip>
    );
}

/** 三个轴各自是一个草稿数字；提交一个轴就提交整个向量。角度字段存的就是 Unity 欧拉角（度），只换步长。一行：标签 + x · y · z 三格。 */
export function VectorField({
    label,
    help,
    value,
    onCommit,
    degrees = false,
    positive = false,
    nonZero = false
}: {
    label: ReactNode;
    help?: string;
    value: readonly number[];
    onCommit: Commit<number[]>;
    degrees?: boolean;
    positive?: boolean;
    nonZero?: boolean;
}) {
    const labelId = useId();
    // 三格各占整行的三分之一：侧栏一栏只有 300 px 左右，标签占一半时每格只剩 40 px，三位数就被截掉。标签放在格子上面。
    return (
        <div data-slot="map-stacked-row" className="map-property grid min-w-0 gap-1 py-1" data-vector-field="">
            <div className="flex min-w-0 items-center gap-1 text-ui text-fg-2">
                <span id={labelId} className="min-w-0 [overflow-wrap:anywhere]">
                    {label}
                </span>
                {help ? <FieldHelp text={help} /> : null}
            </div>
            <div role="group" aria-labelledby={labelId} className="grid w-full min-w-0 grid-cols-3 gap-1">
                {[0, 1, 2].map(axis => (
                    <AxisCell
                        key={axis}
                        axis={mapControlProps('common.axis.' + ['X', 'Y', 'Z'][axis]).label}
                        name={typeof label === 'string' ? label : ''}
                        value={Number((value[axis] ?? 0).toFixed(4))}
                        step={mapControl(degrees ? 'common.rotationAxis' : 'common.axis.X').step}
                        min={positive ? mapControl('common.axis.X').min : undefined}
                        onCommit={next => {
                            if (nonZero && next === 0) return false;
                            const result = [...value];
                            result[axis] = next;
                            return onCommit(result);
                        }}
                    />
                ))}
            </div>
        </div>
    );
}
/** 向量的一格：轴名写在格子里，读屏念「位置 X」。 */
function AxisCell({
    axis,
    name,
    value,
    onCommit,
    min,
    step
}: {
    axis: string;
    name: string;
    value: number;
    onCommit: Commit<number>;
    min?: number;
    step?: number | 'any';
}) {
    const field = useDraftInput(value, formatNumber, numberParser({min}), onCommit);
    return (
        <Tooltip disabled={!field.error}>
            <TooltipTrigger render={<span className="relative min-w-0" />}>
                <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1.5 -translate-y-1/2 text-ui-sm text-fg-4">
                    {axis}
                </span>
                <Input
                    {...field.inputProps}
                    aria-label={(name ? name + ' ' : '') + axis}
                    type="number"
                    inputMode="decimal"
                    min={min}
                    step={step ?? 'any'}
                    className="pl-5 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
            </TooltipTrigger>
            <TooltipContent>{field.error}</TooltipContent>
        </Tooltip>
    );
}

export type Choice = readonly [value: string, label: string] | {value: string; label: string; disabled?: boolean; group?: string; hint?: ReactNode};

/** Field kind, copy and constraints come from the checked projection; handlers still own document edits. */
export function MapField<T extends string | number | boolean | readonly number[]>({
    control,
    params,
    value,
    onCommit,
    ...props
}: {
    control: string;
    params?: Record<string, unknown>;
    value: T;
    onCommit: Commit<T>;
    choices?: readonly Choice[];
    searchable?: boolean;
    disabled?: boolean;
    className?: string;
    id?: string;
    popupClassName?: string;
    placeholder?: string;
    /** 数字字段才有：换掉控件表里的单位文字（如把「秒」换成带原版值的说明）。 */
    unit?: string;
    validate?: (text: string) => string | null;
    list?: string;
    help?: string;
    min?: number;
    max?: number;
    step?: number | 'any';
    integer?: boolean;
    maxLength?: number | null;
    required?: boolean;
    rows?: number;
    degrees?: boolean;
    positive?: boolean;
    nonZero?: boolean;
    stacked?: boolean;
    heading?: boolean;
    /** 多行文字才有：游戏里按原版富文本显示，可以给选中的字着色。 */ colors?: boolean;
    /** 数字字段才有：填的数实时交给画面预览，见 `NumberInput`。 */
    onPreview?: (value: number | null) => void;
    /** 有原版起点时：是否改过、起点值、恢复。 */ baseline?: FieldBaselineValue;
}) {
    const definition = mapControl(control),
        metadata = mapControlProps(control, params),
        {stacked, baseline, ...rest} = props,
        shared = {...metadata, ...rest};
    let field: ReactNode;
    switch (definition.type) {
        case 'boolean':
            field = <CheckField {...shared} checked={value as boolean} onCommit={next => onCommit(next as T)} />;
            break;
        case 'number':
            field = <NumberInput {...shared} value={value as number} onCommit={next => onCommit(next as T)} />;
            break;
        case 'text':
            field = <TextField {...shared} stacked={stacked} value={value as string} onCommit={next => onCommit(next as T)} />;
            break;
        case 'textarea':
            field = <TextAreaField {...shared} value={value as string} onCommit={next => onCommit(next as T)} />;
            break;
        case 'vector':
            field = <VectorField {...shared} value={value as readonly number[]} onCommit={next => onCommit(next as unknown as T)} />;
            break;
        case 'choice':
            field = (
                <ChoiceField
                    {...shared}
                    choices={props.choices ?? (definition.options ? mapControlChoices(control) : [])}
                    value={value as string}
                    onCommit={next => onCommit(next as T)}
                />
            );
            break;
        default:
            throw Error(`Structural map control requires its own editor: ${control}`);
    }
    const Wrap = props.heading ? 'span' : 'div';
    return (
        <Wrap className="contents" data-editor-field={control} data-map-control={control} data-field-group={definition.group} data-field-tier={definition.tier}>
            {baseline ? <FieldBaseline value={baseline}>{field}</FieldBaseline> : field}
        </Wrap>
    );
}
export function ChoiceField({
    label,
    help,
    value,
    choices,
    onCommit,
    searchable = false,
    disabled = false,
    className,
    id,
    popupClassName
}: {
    label: string;
    help?: string;
    value: string;
    choices: readonly Choice[];
    onCommit: Commit<string>;
    searchable?: boolean;
    disabled?: boolean;
    className?: string;
    id?: string;
    popupClassName?: string;
}) {
    const items = choices.map(choice =>
        Array.isArray(choice) ? {value: choice[0], label: choice[1]} : (choice as {value: string; label: string; disabled?: boolean; group?: string})
    );
    return (
        <FieldRow label={label} help={help} className={['map-choice-field', className].filter(Boolean).join(' ')} wide>
            <SelectField
                inline
                id={id}
                label={label}
                value={value ?? ''}
                items={items}
                searchable={searchable}
                disabled={disabled}
                popupClassName={['map-choice-popup', popupClassName].filter(Boolean).join(' ')}
                onValueChange={next => {
                    if (next !== value) onCommit(next);
                }}
            />
        </FieldRow>
    );
}

/** 开关：一行，标签在左、开关在右。 */
export function CheckField({
    label,
    help,
    checked,
    onCommit,
    disabled = false
}: {
    label: ReactNode;
    help?: string;
    checked: boolean;
    onCommit: Commit<boolean>;
    disabled?: boolean;
}) {
    return (
        <FieldRow label={label} help={help}>
            <Switch inline checked={checked} disabled={disabled} onCheckedChange={next => onCommit(next === true)} />
        </FieldRow>
    );
}

/** 在弹窗里选的一项（门的扫描、目标类型）在侧栏的样子：一行标签与名字，名字后面是换一项的图标按钮。 */
export function PickedSummary({label, value, action, ...props}: Omit<ComponentProps<'div'>, 'children'> & {label: string; value: string; action: ReactNode}) {
    return (
        <PropertyRow label={label} {...props}>
            <span className="flex min-w-0 items-center gap-1">
                <SimpleTooltip label={value}>
                    <span className="min-w-0">
                        <PropertyText>{value}</PropertyText>
                    </span>
                </SimpleTooltip>
                {action}
            </span>
        </PropertyRow>
    );
}

/** 标签：多选组合框。已选的标签是框里的芯片，列表里是常用标签和已有标签；
 *  输入列表里没有的名字时多出一行“添加”，回车或点它就新建。 */
const NEW_TAG = '\u0000new:';
export function TagEditor({tags, onChange}: {tags: readonly string[]; onChange: (tags: string[]) => void}) {
    const [query, setQuery] = useState('');
    const typed = query.trim();
    const known = [...new Set([...mapControlChoices('common.tags').map(row => row.label), ...tags])];
    const items: ComboboxOption[] = [
        ...known.map(tag => ({value: tag, label: tag})),
        ...(typed && !known.includes(typed) ? [{value: NEW_TAG + typed, label: t('mapInspector.addTag', {tag: typed})}] : [])
    ];
    return (
        <PropertyRow label={mapControlProps('common.tags').label} width="wide">
            <Combobox
                multiple
                hideLabel
                label={mapControlProps('common.tags').label}
                placeholder={t('mapInspector.customTag')}
                emptyText={t('mapInspector.tagsEmpty')}
                clearLabel={t('mapInspector.clearTags')}
                openLabel={t('mapInspector.showTags')}
                removeLabel={t('mapInspector.removeTag')}
                items={items}
                value={[...tags]}
                inputValue={query}
                onInputValueChange={setQuery}
                onValueChange={next => {
                    onChange([...new Set(next.map(value => (value.startsWith(NEW_TAG) ? value.slice(NEW_TAG.length) : value)))]);
                    setQuery('');
                }}
            />
        </PropertyRow>
    );
}
