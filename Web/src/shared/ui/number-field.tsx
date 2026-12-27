import * as React from 'react';
import {createPortal} from 'react-dom';
import {NumberField as NumberFieldPrimitive} from '@base-ui/react/number-field';
import {Slider as SliderPrimitive} from '@base-ui/react/slider';
import {ChevronsLeftRight, Link2, Link2Off, RotateCcw} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {languageTag, t} from '../i18n/i18n.ts';
import {evaluateNumberExpression, isExpression, type UnitFamily} from '../lib/number-expression.ts';
import {IconButton} from './button.tsx';
import {usePropertyControl} from './property-row.tsx';
import {formatNumber} from '../i18n/format.ts';

// 数值框（C04）：检查器里的全部数值都用它。全站只有一种改数的方式——打字、方向键步进（Shift ×10、Alt ×0.1）、
// 按住标签横拖；不放 −／＋ 按钮（§3.6）。
// - 数字等宽右对齐，单位是框内右侧的后缀。
// - 可以输入算式和单位（`2*1.5`、`30cm`、`90°`），回车或失焦求值；算不出就留在框里说原因，不提交。
// - 原生范围（min / max）硬拦并说原因；常用范围（suggested）只提醒，不拦。
// - 滑块只在有限范围、需要手感时出现（亮度、概率、透明度）：`slider`。
// - 已修改：框左侧 2px 琥珀线，悬停看原版值，旁边出现「恢复」图标。
// - 输入时实时预览，回车或失焦提交，算一笔撤销（调用方用 onValueCommitted / seal）。

interface VanillaNumber {
    value: number;
    label?: string;
    resetLabel?: string;
}

type NumberFieldChangeHandler = (value: number | null, eventDetails?: NumberFieldPrimitive.Root.ChangeEventDetails) => void;

const blurChange = (details?: NumberFieldPrimitive.Root.ChangeEventDetails) =>
    !!details && (details.reason === 'input-blur' || details.event.type === 'focusout' || details.event.type === 'blur');

const shownLimit = (limit: number) =>
    formatNumber(limit, {useGrouping: false, maximumSignificantDigits: 9, notation: Math.abs(limit) >= 1e9 ? 'scientific' : 'standard'});

/** 为什么这个数不能收；能收时 undefined。`min` / `max` 是原生的真实范围，不是「常用」范围。 */
function numberFieldRefusal(value: number, {min, max, format}: {min?: number; max?: number; format?: Intl.NumberFormatOptions}): string | undefined {
    if (min !== undefined && value < min)
        return max !== undefined
            ? t('editorShell.kit.numberBetween', {min: shownLimit(min), max: shownLimit(max)})
            : t('editorShell.kit.numberAtLeast', {min: shownLimit(min)});
    if (max !== undefined && value > max)
        return min !== undefined
            ? t('editorShell.kit.numberBetween', {min: shownLimit(min), max: shownLimit(max)})
            : t('editorShell.kit.numberAtMost', {max: shownLimit(max)});
    if (format?.maximumFractionDigits === 0 && !Number.isInteger(value)) return t('editorShell.kit.numberWhole');
    return undefined;
}

/** 键入的数超出范围时留在框里、不交给调用方，并说原因；步进与拖动照常停在边界。 */
function useGuardedChange(
    commit: NumberFieldChangeHandler | undefined,
    limits: {min?: number; max?: number; format?: Intl.NumberFormatOptions},
    value: number | null | undefined,
    validate?: NumberFieldBaseProps['validate']
) {
    const [refused, setRefused] = React.useState<{reason: string; value: number} | undefined>(undefined);
    React.useEffect(() => setRefused(undefined), [value]);
    const onValueChange: NumberFieldChangeHandler = (next, details) => {
        if (blurChange(details)) {
            details!.cancel();
            return;
        }
        const reason = next === null ? undefined : (numberFieldRefusal(next, limits) ?? validate?.(next));
        setRefused(reason ? {reason, value: next!} : undefined);
        if (reason) {
            details?.cancel();
            return;
        }
        commit?.(next, details);
    };
    const refuse = (reason: string) => setRefused({reason, value: Number.NaN});
    const refusal = refused
        ? Number.isNaN(refused.value)
            ? refused.reason
            : (numberFieldRefusal(refused.value, limits) ?? validate?.(refused.value) ?? t('editorShell.saveState.unapplied'))
        : undefined;
    return {onValueChange, refuse, refusal, held: refused && !Number.isNaN(refused.value) ? refused.value : null};
}

const roundingOptions = new Set([
    'minimumFractionDigits',
    'maximumFractionDigits',
    'minimumSignificantDigits',
    'maximumSignificantDigits',
    'roundingIncrement',
    'roundingMode',
    'roundingPriority'
]);
/** Base UI 用 format 做校验也做显示：编辑时去掉取整，多打的位数不会改掉存下的精度。 */
export const editFormat = (format: Intl.NumberFormatOptions | undefined) => ({
    maximumSignificantDigits: 21,
    ...Object.fromEntries(Object.entries(format ?? {}).filter(([key]) => !roundingOptions.has(key)))
});

/** 字段单位 → 单位族：框里写的单位按这一族换算到字段自己的单位。 */
function unitFamilyOf(unit: string | undefined): UnitFamily {
    if (unit === undefined) return 'none';
    if (unit === 'm' || unit === '米') return 'length';
    if (unit === '°' || unit === '度') return 'angle';
    if (unit === 's' || unit === '秒') return 'time';
    return 'none';
}

interface ExpressionHooks {
    family: UnitFamily;
    onValue: (value: number) => void;
    onRefuse: (reason: string) => void;
    /** 回车或失焦才提交：打字全部先留在框里，Esc 丢掉；算不出的文字静默还原，不提示。 */
    deferred?: boolean;
    /** 一次输入提交完（回车、失焦）后调用，调用方在这里封口，下一次输入另起一步撤销。 */
    onSettled?: () => void;
}

/**
 * 数值框里的输入框。聚焦不改写文字（否则全选后键入会接在展开的长数字后面）；打字时显示作者自己的文字。
 * 出现算式或单位字符时进入「算式」模式：这些键不交给 Base UI（它会拦掉非数字键），回车或失焦求值。
 */
const PrecisionInput = React.forwardRef<
    HTMLInputElement,
    React.ComponentPropsWithoutRef<'input'> & {
        numericValue: number | null;
        format?: Intl.NumberFormatOptions;
        held?: number | null;
        expression?: ExpressionHooks;
    }
>(function PrecisionInput({numericValue, format, held = null, expression, onFocus, onBlur, onInput, onChange, onKeyDown, ...props}, ref) {
    const [typing, setTyping] = React.useState(false);
    const [draft, setDraft] = React.useState<string | null>(null);
    const shown =
        draft ??
        (typing ? props.value : held !== null ? formatNumber(held, editFormat(format)) : numericValue == null ? '' : formatNumber(numericValue, format));
    const settle = () => {
        if (draft === null || !expression) return false;
        const result = evaluateNumberExpression(draft, expression.family);
        setDraft(null);
        if (result.ok) {
            if (result.value !== numericValue) expression.onValue(result.value);
        } else if (!expression.deferred) expression.onRefuse(t('editorShell.kit.expression.' + result.reason));
        expression.onSettled?.();
        return true;
    };
    return (
        <input
            {...props}
            ref={ref}
            value={shown}
            aria-valuetext={String(shown ?? '')}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            onFocus={onFocus}
            onBlur={event => {
                settle();
                setTyping(false);
                onBlur?.(event);
            }}
            onKeyDown={event => {
                if (draft !== null) {
                    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') setDraft(null);
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        settle();
                        return;
                    }
                    if (event.key === 'Escape') {
                        event.preventDefault();
                        event.stopPropagation();
                        setDraft(null);
                        return;
                    }
                    if (
                        event.key.length === 1 ||
                        event.key === 'Backspace' ||
                        event.key === 'Delete' ||
                        (event.key.startsWith('Arrow') && !event.key.endsWith('Up') && !event.key.endsWith('Down'))
                    )
                        return;
                }
                if (expression && event.key.length === 1 && !event.ctrlKey && !event.metaKey && /[*/()°%a-z一-鿿×÷]/i.test(event.key)) return;
                onKeyDown?.(event);
            }}
            onInput={event => {
                const text = event.currentTarget.value;
                if (expression && (expression.deferred || isExpression(text))) {
                    setDraft(text);
                    return;
                }
                if (draft !== null) setDraft(null);
                setTyping(true);
                onInput?.(event);
                onChange?.(event as React.ChangeEvent<HTMLInputElement> & typeof event);
            }}
        />
    );
});
export const renderNumberInput =
    (format: Intl.NumberFormatOptions | undefined, held: number | null = null, expression?: ExpressionHooks) =>
    (props: React.ComponentPropsWithRef<'input'>, state: NumberFieldPrimitive.Input.State) => (
        <PrecisionInput {...props} numericValue={state.value} format={format} held={held} expression={expression} />
    );

interface NumberFieldBaseProps {
    value?: number | null;
    defaultValue?: number;
    onValueChange?: NumberFieldChangeHandler;
    onValueCommitted?: React.ComponentProps<typeof NumberFieldPrimitive.Root>['onValueCommitted'];
    /** min/max 表达不了的规则（严格为正、成对有序）。拒收时数字留在框里，不调用 onValueChange。 */
    validate?: (value: number) => string | undefined;
    min?: number;
    max?: number;
    step?: number;
    smallStep?: number;
    largeStep?: number;
    /** 常用范围：超出只提醒（框下一行 warn 文字），不拦。 */
    suggested?: {min?: number; max?: number};
    format?: Intl.NumberFormatOptions;
    disabled?: boolean;
    readOnly?: boolean;
    id?: string;
    name?: string;
    /** 占位里的示例值，例如「例如 30」。 */
    placeholder?: string;
    /** 框上方的标签；按住它横拖改值。放在检查器属性行里时不给，标签由行提供。 */
    label?: React.ReactNode;
    /** 框内右侧的单位后缀，例如 米、°、秒、%。 */
    unit?: string;
    /** 有原版基线时给：值不同就画琥珀线，悬停看原版值，`resetLabel` 加恢复图标。 */
    vanilla?: VanillaNumber;
    /** 有限范围里需要手感的数（亮度、概率、透明度）：框后跟一条滑块。要求 min 与 max。 */
    slider?: boolean;
    /** 放进检查器属性行：不画自己的标签，借行的 id、名字与横拖区。 */
    inline?: boolean;
    /** 打字先留在框里，回车或失焦才提交一次，Esc 还原；方向键、横拖仍然实时。 */
    deferred?: boolean;
    /** 一次输入提交完（回车、失焦、一次步进或拖动结束）后调用。 */
    onCommit?: () => void;
    /** 框内数字前的横拖把手（XYZ 每一格的轴字母）。 */
    prefix?: React.ReactNode;
    /** XYZ 框的一格：底边一条 2px 轴色线。 */
    axis?: 0 | 1 | 2;
    className?: string;
    'aria-labelledby'?: string;
    'aria-label'?: string;
}
type NumberFieldProps = NumberFieldBaseProps;

/** XYZ 每格底边的轴色线。 */
const axisUnderline = ['after:bg-axis-x', 'after:bg-axis-y', 'after:bg-axis-z'] as const;

const scrubCursor = (
    <NumberFieldPrimitive.ScrubAreaCursor
        data-slot="number-field-scrub-cursor"
        className="pointer-events-none flex size-6 items-center justify-center rounded-control border border-line bg-popover text-fg-2 shadow-e2"
    >
        <ChevronsLeftRight className="size-3.5" />
    </NumberFieldPrimitive.ScrubAreaCursor>
);

function NumberRefusal({id, text, tone = 'danger'}: {id: string; text: string; tone?: 'danger' | 'warn'}) {
    return (
        <span
            id={id}
            role={tone === 'danger' ? 'alert' : undefined}
            data-slot="number-field-refusal"
            data-tone={tone}
            className={cn('block min-w-0 text-ui-sm leading-snug [overflow-wrap:anywhere]', tone === 'danger' ? 'text-danger-ink' : 'text-warn-ink')}
        >
            {text}
        </span>
    );
}

/** 一个数值框。受控用法（给 value）才能比较原版值。 */
function NumberField(props: NumberFieldProps) {
    const {
        value,
        defaultValue,
        onValueChange,
        min,
        max,
        step,
        smallStep,
        largeStep,
        format,
        disabled = false,
        readOnly = false,
        id,
        name,
        placeholder,
        label,
        unit,
        vanilla,
        slider = false,
        suggested,
        className,
        inline = false,
        prefix,
        axis
    } = props;
    const controlled = Object.hasOwn(props, 'value');
    const generatedId = React.useId();
    const row = usePropertyControl();
    const current = controlled ? value : defaultValue;
    const guard = useGuardedChange(onValueChange, {min, max, format}, current, props.validate);
    const fieldId = id ?? (inline ? row?.id : undefined) ?? generatedId,
        refusalId = fieldId + '-refusal';
    const modified = vanilla !== undefined && current != null && current !== vanilla.value;
    const shown = controlled ? (value ?? vanilla?.value ?? null) : undefined;
    const expression: ExpressionHooks = {
        family: unitFamilyOf(unit),
        onValue: next => guard.onValueChange(next),
        onRefuse: guard.refuse,
        deferred: props.deferred,
        onSettled: props.onCommit
    };
    const outsideUsual =
        !guard.refusal &&
        current != null &&
        suggested &&
        ((suggested.min !== undefined && current < suggested.min) || (suggested.max !== undefined && current > suggested.max));
    const scrubSlot = inline && prefix === undefined ? (row?.scrubSlot ?? null) : null;
    const labelledBy = props['aria-labelledby'] ?? (inline && !props['aria-label'] ? row?.labelledBy : undefined);

    const group = (
        <NumberFieldPrimitive.Group
            data-slot="number-field-group"
            className={cn(
                // 和文字框、下拉框同一块底（bg-raised）：浅色主题下是白底加描边，不再是像「禁用」的灰色实底。
                'relative flex h-field min-w-0 flex-1 items-stretch rounded-control border bg-raised pointer-coarse:min-h-touch',
                'transition-[border-color] duration-(--ui-dur-fast) ease-standard hover:border-fg-4',
                'focus-within:border-focus focus-within:outline-1 focus-within:outline-solid focus-within:-outline-offset-2 focus-within:outline-focus',
                'data-disabled:border-line data-disabled:bg-transparent data-disabled:text-fg-4',
                // XYZ 的一格不画整圈描边，只有底边那条 2px 轴色线（悬停、聚焦时才出现描边）。
                guard.refusal ? 'border-danger' : axis !== undefined ? 'border-transparent hover:border-line-strong' : 'border-line-strong',
                modified && 'before:absolute before:inset-y-[-1px] before:left-[-1px] before:w-0.5 before:bg-accent',
                axis !== undefined && cn('after:absolute after:inset-x-[-1px] after:bottom-[-1px] after:h-0.5', axisUnderline[axis])
            )}
        >
            {prefix !== undefined && (
                <NumberFieldPrimitive.ScrubArea
                    data-slot="number-field-scrub-area"
                    className="flex shrink-0 cursor-ew-resize select-none items-center pl-2 font-mono text-mono"
                >
                    {prefix}
                    {scrubCursor}
                </NumberFieldPrimitive.ScrubArea>
            )}
            <NumberFieldPrimitive.Input
                render={renderNumberInput(format, guard.held, expression)}
                data-slot="number-field-input"
                aria-label={props['aria-label']}
                aria-labelledby={props['aria-label'] ? undefined : labelledBy}
                aria-invalid={guard.refusal ? true : undefined}
                aria-describedby={guard.refusal ? refusalId : undefined}
                placeholder={placeholder}
                className="h-full w-full min-w-[5ch] flex-1 bg-transparent px-2 text-right font-mono text-mono text-fg-1 outline-none placeholder:font-sans placeholder:text-ui-sm placeholder:text-fg-4"
            />
            {unit !== undefined && (
                <span
                    data-slot="number-field-unit"
                    className="pointer-events-none flex max-w-[45%] shrink-0 select-none items-center truncate whitespace-nowrap pr-2 text-ui-sm text-fg-3"
                >
                    {unit}
                </span>
            )}
        </NumberFieldPrimitive.Group>
    );

    const vanillaTip = modified && vanilla.label !== undefined ? vanilla.label : undefined;
    return (
        <NumberFieldPrimitive.Root
            data-slot="number-field"
            data-inline={inline ? '' : undefined}
            data-modified={modified || undefined}
            data-refused={guard.refusal ? '' : undefined}
            id={fieldId}
            value={shown}
            defaultValue={defaultValue}
            onValueChange={guard.onValueChange}
            onValueCommitted={(next, details) => {
                props.onValueCommitted?.(next, details);
                props.onCommit?.();
            }}
            allowOutOfRange
            min={min}
            max={max}
            step={step}
            smallStep={smallStep ?? (step !== undefined ? step / 10 : undefined)}
            largeStep={largeStep ?? (step !== undefined ? step * 10 : undefined)}
            format={editFormat(format)}
            locale={languageTag()}
            disabled={disabled}
            readOnly={readOnly}
            name={name}
            className={cn('grid min-w-0 gap-1', className)}
        >
            {scrubSlot &&
                !disabled &&
                !readOnly &&
                createPortal(
                    <NumberFieldPrimitive.ScrubArea
                        data-slot="number-field-scrub-area"
                        className="pointer-events-auto absolute inset-0 cursor-ew-resize select-none"
                    >
                        {scrubCursor}
                    </NumberFieldPrimitive.ScrubArea>,
                    scrubSlot
                )}
            {label !== undefined && (
                <NumberFieldPrimitive.ScrubArea data-slot="number-field-scrub-area" className="min-w-0 cursor-ew-resize select-none">
                    <label htmlFor={fieldId} className="block cursor-ew-resize text-label text-fg-2 [overflow-wrap:anywhere]">
                        {label}
                    </label>
                    {scrubCursor}
                </NumberFieldPrimitive.ScrubArea>
            )}
            <div className="flex min-w-0 items-center gap-1.5" title={vanillaTip}>
                {group}
                {slider && min !== undefined && max !== undefined && (
                    <NumberSlider
                        value={current ?? vanilla?.value ?? min}
                        min={min}
                        max={max}
                        step={step}
                        disabled={disabled || readOnly}
                        label={props['aria-label']}
                        labelledBy={labelledBy}
                        onChange={next => guard.onValueChange(next)}
                    />
                )}
                {modified && vanilla.resetLabel !== undefined && (
                    <IconButton
                        size="icon-xs"
                        data-slot="number-field-reset"
                        label={vanilla.resetLabel}
                        icon={<RotateCcw />}
                        onClick={() => onValueChange?.(vanilla.value)}
                    />
                )}
            </div>
            {guard.refusal && <NumberRefusal id={refusalId} text={guard.refusal} />}
            {outsideUsual && (
                <NumberRefusal
                    id={refusalId + '-usual'}
                    tone="warn"
                    text={t('editorShell.kit.numberUnusual', {
                        min: suggested.min !== undefined ? shownLimit(suggested.min) : '…',
                        max: suggested.max !== undefined ? shownLimit(suggested.max) : '…'
                    })}
                />
            )}
        </NumberFieldPrimitive.Root>
    );
}

/** 数值框旁的滑块：一条 2px 轨道，琥珀只在已填的一段与拇指上。 */
function NumberSlider({
    value,
    min,
    max,
    step,
    disabled,
    label,
    labelledBy,
    onChange
}: {
    value: number;
    min: number;
    max: number;
    step?: number;
    disabled?: boolean;
    label?: string;
    labelledBy?: string;
    onChange: (value: number) => void;
}) {
    return (
        <SliderPrimitive.Root
            data-slot="number-slider"
            value={Math.min(max, Math.max(min, value))}
            min={min}
            max={max}
            step={step ?? (max - min) / 100}
            disabled={disabled}
            onValueChange={next => onChange(Array.isArray(next) ? next[0]! : next)}
            className="w-24 shrink-0 data-disabled:opacity-45"
        >
            <SliderPrimitive.Control className="flex h-field cursor-pointer touch-none items-center select-none">
                <SliderPrimitive.Track className="relative h-0.5 w-full rounded-full bg-line-strong">
                    <SliderPrimitive.Indicator className="rounded-full bg-accent" />
                    <SliderPrimitive.Thumb
                        aria-label={label}
                        aria-labelledby={label ? undefined : labelledBy}
                        className="size-3 rounded-[1px] border border-primary-edge bg-primary shadow-e1 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    />
                </SliderPrimitive.Track>
            </SliderPrimitive.Control>
        </SliderPrimitive.Root>
    );
}

// ---- XYZ 框 ----

type AxisIndex = 0 | 1 | 2;
export type XYZValue = [number, number, number];

/** 改一轴；`together`（Shift 横拖）时另外两轴移动同样的量。 */
function applyAxisChange(current: XYZValue, axis: AxisIndex, next: number, together: boolean): XYZValue {
    const delta = next - current[axis];
    const result: XYZValue = [current[0], current[1], current[2]];
    result[axis] = next;
    if (together) for (const other of [0, 1, 2] as const) if (other !== axis) result[other] = current[other] + delta;
    return result;
}
/** 等比锁：改一轴时另外两轴按同一倍数缩放（缩放用）。 */
function applyProportional(current: XYZValue, axis: AxisIndex, next: number): XYZValue {
    const base = current[axis];
    if (base === 0) return applyAxisChange(current, axis, next, false);
    const ratio = next / base;
    return [current[0] * ratio, current[1] * ratio, current[2] * ratio];
}
const isTogetherScrub = (eventDetails?: NumberFieldPrimitive.Root.ChangeEventDetails) =>
    eventDetails?.reason === 'scrub' && eventDetails.event.shiftKey === true;
const defaultAxisLabels: [string, string, string] = ['X', 'Y', 'Z'];
/** 三维手柄与 XYZ 框共用的轴色。 */
const axisInk = ['text-axis-x', 'text-axis-y', 'text-axis-z'] as const;

interface VanillaXYZ {
    value: XYZValue;
    label: string;
    resetLabel?: string;
}

interface XYZFieldProps {
    value: XYZValue;
    onValueChange: (value: XYZValue, eventDetails?: NumberFieldPrimitive.Root.ChangeEventDetails) => void;
    /** 整组的名字，例如「位置」。放在属性行里时不给。 */
    label?: string;
    axisLabels?: [string, string, string];
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    format?: Intl.NumberFormatOptions;
    disabled?: boolean;
    readOnly?: boolean;
    vanilla?: VanillaXYZ;
    /** 缩放：显示等比锁，锁上时改一轴三轴同比。 */
    proportional?: {locked: boolean; onLockedChange: (locked: boolean) => void; lockLabel: string; unlockLabel: string};
    inline?: boolean;
    /** 每一格都是回车或失焦才提交（见 NumberField 的 deferred）。 */
    deferred?: boolean;
    /** 一次输入提交完后调用。 */
    onCommit?: () => void;
    className?: string;
}

/** 三格数值，每轴一条 2px 轴色线；按住轴字母横拖改那一轴，Shift 横拖三轴一起动。 */
function XYZField(props: XYZFieldProps) {
    const {
        value,
        onValueChange,
        label,
        axisLabels = defaultAxisLabels,
        min,
        max,
        step,
        unit,
        format,
        disabled = false,
        readOnly = false,
        vanilla,
        proportional,
        inline = false,
        deferred,
        onCommit,
        className
    } = props;
    const valueRef = React.useRef(value);
    valueRef.current = value;
    const row = usePropertyControl(),
        base = React.useId();
    const modified = vanilla !== undefined && (value[0] !== vanilla.value[0] || value[1] !== vanilla.value[1] || value[2] !== vanilla.value[2]);
    const change = (axis: AxisIndex) => (next: number | null, eventDetails?: NumberFieldPrimitive.Root.ChangeEventDetails) => {
        if (next === null) return;
        const current = valueRef.current;
        onValueChange(
            proportional?.locked ? applyProportional(current, axis, next) : applyAxisChange(current, axis, next, isTogetherScrub(eventDetails)),
            eventDetails
        );
    };
    // 单位只在三格后面写一次；每格仍按单位解析表达式（「2m」「50cm」）。
    const cells = (
        <div className="grid min-w-0 flex-1 grid-cols-3 gap-1 [&_[data-slot=number-field-input]]:px-1 [&_[data-slot=number-field-scrub-area]]:pl-1.5 [&_[data-slot=number-field-unit]]:hidden">
            {([0, 1, 2] as const).map(axis => (
                <NumberField
                    key={axis}
                    inline
                    axis={axis}
                    id={axis === 0 && inline && row ? row.id : base + '-' + axis}
                    aria-labelledby={[label === undefined ? row?.labelledBy : undefined, base + '-axis-' + axis].filter(Boolean).join(' ')}
                    prefix={
                        <span id={base + '-axis-' + axis} data-slot="xyz-field-axis" data-axis={axis} className={cn('font-medium', axisInk[axis])}>
                            {axisLabels[axis]}
                        </span>
                    }
                    value={value[axis]}
                    onValueChange={change(axis)}
                    unit={unit}
                    min={min}
                    max={max}
                    step={step}
                    largeStep={step}
                    format={format}
                    disabled={disabled}
                    readOnly={readOnly}
                    deferred={deferred}
                    onCommit={onCommit}
                />
            ))}
        </div>
    );
    return (
        <div
            data-slot="xyz-field"
            data-inline={inline ? '' : undefined}
            data-modified={modified || undefined}
            role="group"
            aria-labelledby={label === undefined ? row?.labelledBy : undefined}
            aria-label={label}
            className={cn('grid min-w-0 gap-1', className)}
        >
            {label !== undefined && !inline && (
                <span data-slot="xyz-field-label" className="text-label text-fg-2">
                    {label}
                </span>
            )}
            <div
                className={cn(
                    'relative flex min-w-0 items-center gap-1',
                    modified && 'pl-1.5 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-accent'
                )}
                title={modified ? vanilla?.label : undefined}
            >
                {cells}
                {unit !== undefined && (
                    <span data-slot="xyz-field-unit" className="shrink-0 text-ui-sm text-fg-3">
                        {unit}
                    </span>
                )}
                {proportional && (
                    <IconButton
                        size="icon-xs"
                        aria-pressed={proportional.locked}
                        label={proportional.locked ? proportional.unlockLabel : proportional.lockLabel}
                        icon={proportional.locked ? <Link2 /> : <Link2Off />}
                        onClick={() => proportional.onLockedChange(!proportional.locked)}
                    />
                )}
                {modified && vanilla?.resetLabel !== undefined && (
                    <IconButton size="icon-xs" label={vanilla.resetLabel} icon={<RotateCcw />} onClick={() => onValueChange(vanilla.value)} />
                )}
            </div>
        </div>
    );
}

export {NumberField, XYZField};
export type {NumberFieldProps, XYZFieldProps};
