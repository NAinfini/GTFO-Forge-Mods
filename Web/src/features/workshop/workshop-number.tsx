// 装备工坊面板里的数字格与成组的表：共享面板组件的 `NumberField inline` 不能在失焦时才提交、也不能由调用方标红，
// 原版数值又常常要「填了但先不收」（换算、校验不过时留着草稿），所以这里按同一个外观自己包一层；表格同理——
// 工坊的成对数值（轻击 / 重击、下限 / 上限、标记倍率）用 ValueTable，支持每格定位 id、标红和禁用。
import * as React from 'react';
import {createPortal} from 'react-dom';
import {NumberField as NumberFieldPrimitive} from '@base-ui/react/number-field';
import {ChevronsLeftRight, RotateCcw} from 'lucide-react';
import {cn} from '../../shared/lib/utils.ts';
import {languageTag, t} from '../../shared/i18n/i18n.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {usePropertyControl} from '../../shared/ui/property-row.tsx';
import {editFormat, renderNumberInput} from '../../shared/ui/number-field.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '../../shared/ui/table.tsx';

export interface StatNumberProps {
    value: number | null;
    /** 每敲一个字都报上来（数值字段即改即生效）。 */
    onValueChange?: (value: number | null) => void;
    /** 失焦或回车时报上来；返回 false 表示本次输入被拒绝，仍只在控件里，不能当作已保存。 */
    onValueCommitted?: (value: number | null) => boolean | void;
    onBlur?: () => void;
    min?: number;
    max?: number;
    step?: number;
    smallStep?: number;
    largeStep?: number;
    format?: Intl.NumberFormatOptions;
    unit?: string;
    disabled?: boolean;
    invalid?: boolean;
    /** Local draft ownership comes from the caller, so a keyed input remount cannot lose it. */
    pending?: boolean;
    refused?: boolean;
    id?: string;
    name?: string;
    'aria-labelledby'?: string;
    'aria-label'?: string;
    'aria-describedby'?: string;
    className?: string;
    /** 测试与定位用的钩子，挂在输入框上。 */
    data?: Record<`data-${string}`, string>;
}

/** 数字框里能敲的字符：数字、小数点与分组符、正负号、科学计数的 e、空格。 */
const NUMBER_KEY = /^[\d.,，\-+eE\s]$/;

const scrubCursor = (
    <NumberFieldPrimitive.ScrubAreaCursor
        data-slot="number-field-scrub-cursor"
        className="pointer-events-none flex size-6 items-center justify-center rounded-control border border-line bg-popover text-fg-2 shadow-e2"
    >
        <ChevronsLeftRight className="size-3.5" />
    </NumberFieldPrimitive.ScrubAreaCursor>
);

/** 属性行或表格里的一格数字：外观与共享的 inline 数字格一样（拖属性行的名字也能改），多了失焦提交与标红。
 *  打进去的数从不被夹回 `min`–`max`（那只管步进按钮与拖动）：照原样交给调用方，由调用方的校验决定收不收、说明原因。 */
export function StatNumber({
    value,
    onValueChange,
    onValueCommitted,
    onBlur,
    min,
    max,
    step,
    smallStep,
    largeStep,
    format,
    unit,
    disabled = false,
    invalid = false,
    pending = false,
    refused: ownedRefusal,
    id,
    name,
    className,
    data,
    ...aria
}: StatNumberProps) {
    const row = usePropertyControl(),
        generated = React.useId();
    const scrubSlot = row?.scrubSlot ?? null;
    const current = React.useRef({value, edited: false});
    const pendingRevision = React.useRef({value, pending, token: {}}),
        committedRevision = React.useRef<object | null>(null);
    if (!Object.is(pendingRevision.current.value, value) || pendingRevision.current.pending !== pending) pendingRevision.current = {value, pending, token: {}};
    const revision = pendingRevision.current.token;
    const [committed, setCommitted] = React.useState<'accepted' | 'refused' | undefined>(undefined);
    // 数字框拦下字母等字符时不吭声；这里说一句「只能填数字」，过一会儿自己消失。
    const [rejected, setRejected] = React.useState(false),
        rejectTimer = React.useRef(0);
    React.useEffect(() => () => window.clearTimeout(rejectTimer.current), []);
    const reject = () => {
        setRejected(true);
        window.clearTimeout(rejectTimer.current);
        rejectTimer.current = window.setTimeout(() => setRejected(false), 2400);
    };
    // Local validation clears when a corrected commit or an external reset takes effect. Source-owned
    // invalid content never sets this marker merely because the caller renders aria-invalid.
    React.useEffect(() => {
        if (!invalid) setCommitted(current => (current === 'refused' ? undefined : current));
    }, [invalid]);
    current.current.value = value;
    const commit = (explicit = false) => {
        if (disabled || (!explicit && !current.current.edited && (!pending || committedRevision.current === revision))) return;
        current.current.edited = false;
        // Empty-input blur can report both input-clear and blur before React rerenders. The caller's
        // pending draft needs one commit for this render, even when this input was just remounted.
        committedRevision.current = revision;
        setCommitted(onValueCommitted?.(current.current.value) === false ? 'refused' : 'accepted');
        onBlur?.();
    };
    return (
        <NumberFieldPrimitive.Root
            data-slot="number-field"
            data-inline=""
            data-refused={(ownedRefusal ?? committed === 'refused') ? '' : undefined}
            data-commit-accepted={committed === 'accepted' ? '' : undefined}
            id={id ?? row?.id ?? generated}
            value={value}
            name={name}
            onValueChange={(next, details) => {
                if (details.reason === 'input-blur') {
                    details.cancel();
                    return;
                }
                current.current = {value: next, edited: true};
                setCommitted(undefined);
                onValueChange?.(next);
            }}
            onValueCommitted={(_next, details) => {
                if (details.reason !== 'input-blur') commit();
            }}
            min={min}
            max={max}
            step={step}
            smallStep={smallStep}
            largeStep={largeStep}
            format={editFormat(format)}
            locale={languageTag()}
            allowOutOfRange
            disabled={disabled}
            className={cn('relative w-full min-w-0', className)}
        >
            {scrubSlot &&
                !disabled &&
                createPortal(
                    <NumberFieldPrimitive.ScrubArea
                        data-slot="number-field-scrub-area"
                        className="pointer-events-auto absolute inset-0 cursor-ew-resize select-none"
                    >
                        {scrubCursor}
                    </NumberFieldPrimitive.ScrubArea>,
                    scrubSlot
                )}
            <NumberFieldPrimitive.Group
                data-slot="number-field-group"
                className={cn(
                    'flex h-field w-full min-w-0 items-stretch overflow-hidden rounded-control border bg-raised pointer-coarse:min-h-touch',
                    'focus-within:outline-2 focus-within:outline-solid focus-within:-outline-offset-1 focus-within:outline-accent data-disabled:opacity-45',
                    invalid ? 'border-danger' : 'border-line-strong'
                )}
            >
                <NumberFieldPrimitive.Input
                    render={renderNumberInput(format)}
                    data-slot="number-field-input"
                    {...data}
                    aria-labelledby={aria['aria-labelledby'] ?? (aria['aria-label'] ? undefined : row?.labelledBy)}
                    aria-label={aria['aria-label']}
                    aria-describedby={aria['aria-describedby']}
                    aria-invalid={invalid || undefined}
                    onBlur={() => {
                        setRejected(false);
                        commit();
                    }}
                    onKeyDown={event => {
                        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && !NUMBER_KEY.test(event.key)) reject();
                        if (event.key === 'Enter' && !event.defaultPrevented) {
                            event.preventDefault();
                            commit(true);
                        }
                    }}
                    onPaste={event => {
                        const text = event.clipboardData.getData('text').trim();
                        if (text && !Number.isFinite(Number(text.replace(/[\s,，]/g, '')))) reject();
                    }}
                    className="h-full w-full min-w-0 flex-1 bg-transparent px-1.5 text-left text-ui tabular-nums text-fg-1 outline-none placeholder:text-fg-4"
                />
                {unit !== undefined && (
                    <span data-slot="number-field-unit" className="pointer-events-none flex select-none items-center pr-1.5 text-ui-sm text-fg-3">
                        {unit}
                    </span>
                )}
            </NumberFieldPrimitive.Group>
            {rejected && (
                <span
                    role="status"
                    data-number-rejected=""
                    className="pointer-events-none absolute top-full left-0 z-20 mt-1 rounded-key border border-line bg-popover px-2 py-0.5 text-ui-sm whitespace-nowrap text-warn shadow-e2"
                >
                    {t('workshop.number.digitsOnly')}
                </span>
            )}
        </NumberFieldPrimitive.Root>
    );
}

/**
 * 失焦才提交的数字：打字时只改草稿，离开或回车时校验，过了才交给 `commit`；不过就留着草稿并给出那句问题。
 * 清空表示「回到原版」，交给 `commit(undefined)`。
 */
export function useCommitNumber(
    value: number | undefined,
    commit: (next: number | undefined) => void,
    validate?: (next: number | undefined) => string | null | undefined
) {
    const [draft, setDraft] = React.useState<number | null | undefined>(undefined);
    const [problem, setProblem] = React.useState<string | undefined>(undefined);
    React.useEffect(() => {
        setDraft(undefined);
        setProblem(undefined);
    }, [value]);
    return {
        value: draft !== undefined ? draft : (value ?? null),
        problem,
        pending: draft !== undefined,
        refused: problem !== undefined,
        onValueChange: (next: number | null) => setDraft(next),
        onValueCommitted: (next: number | null) => {
            const candidate = next === null ? undefined : next,
                message = validate?.(candidate);
            if (message) {
                setDraft(next);
                setProblem(message);
                return false;
            }
            setDraft(undefined);
            setProblem(undefined);
            if (candidate !== value) commit(candidate);
            return true;
        }
    };
}

/** 一格文字：失焦或回车提交，Esc 恢复本次输入。 */
export function CommitText({
    value,
    onCommit,
    disabled,
    invalid,
    placeholder,
    maxLength,
    className,
    ...rest
}: {
    value: string;
    onCommit: (value: string) => void;
    disabled?: boolean;
    invalid?: (draft: string) => boolean;
    placeholder?: string;
    maxLength?: number;
    className?: string;
    id?: string;
    'aria-label'?: string;
    'aria-labelledby'?: string;
}) {
    const [draft, setDraft] = React.useState(value);
    const [accepted, setAccepted] = React.useState(false);
    React.useEffect(() => setDraft(value), [value]);
    const bad = invalid?.(draft) ?? false;
    const commit = () => {
        if (!bad) {
            setAccepted(true);
            if (draft !== value) onCommit(draft);
        }
    };
    return (
        <Input
            inline
            {...rest}
            value={draft}
            disabled={disabled}
            placeholder={placeholder}
            maxLength={maxLength}
            title={value || undefined}
            aria-invalid={bad || undefined}
            data-refused={bad && draft !== value ? '' : undefined}
            data-commit-accepted={accepted ? '' : undefined}
            className={className}
            onChange={event => {
                setAccepted(false);
                setDraft(event.target.value);
            }}
            onBlur={commit}
            onKeyDown={event => {
                if (event.key === 'Enter') commit();
                if (event.key === 'Escape') {
                    event.preventDefault();
                    setAccepted(true);
                    setDraft(value);
                }
            }}
        />
    );
}

// ---- 成对数值的表 ----

export interface ValueColumn {
    id: string;
    header: string;
}
export interface ValueRow {
    id: string;
    label: string;
    help?: string;
    /** 这一行有格子和原版不同：行名前一个琥珀点，行尾出现恢复。 */
    changed?: boolean;
    onRestore?: () => void;
    restoreLabel?: string;
    /** 每列一格；`labelledBy` 是行名与列头的 id，格子里的控件拿它当读屏名字。空格子给 null。 */
    cells: readonly ((labelledBy: string) => React.ReactNode)[];
}

/** 一张小表：第一列是行名，其余每列一格控件，行尾是恢复。面板窄时整张表横向滚，不挤坏数字。 */
export function ValueTable({
    label,
    columns,
    rows,
    rowHeader = '',
    className
}: {
    label: string;
    columns: readonly ValueColumn[];
    rows: readonly ValueRow[];
    rowHeader?: string;
    className?: string;
}) {
    const base = React.useId();
    const headId = (column: string) => base + '-head-' + column,
        rowId = (row: string) => base + '-row-' + row;
    return (
        <Table
            aria-label={label}
            className="w-full table-fixed"
            containerProps={{'data-slot': 'value-table', className: cn('min-w-0 overflow-x-auto', className)} as React.ComponentProps<'div'>}
        >
            {/* 列越多每格越窄：左栏 270px 里两列时行名还留得下「弱点倍率」和 ⓘ。 */}
            <colgroup>
                <col />
                {columns.map(column => (
                    <col key={column.id} className={columns.length >= 3 ? 'w-[3.75rem]' : columns.length === 2 ? 'w-[4.25rem]' : 'w-[5.5rem]'} />
                ))}
                <col className="w-6" />
            </colgroup>
            <TableHeader>
                <TableRow className="hover:bg-transparent">
                    <TableHead className="h-7 px-0 text-ui-sm font-normal text-fg-3">{rowHeader}</TableHead>
                    {columns.map(column => (
                        <TableHead key={column.id} id={headId(column.id)} className="h-7 px-1 text-ui-sm font-medium text-fg-2">
                            {column.header}
                        </TableHead>
                    ))}
                    <TableHead className="h-7 px-0">
                        <span className="sr-only">{t('common.action.restore')}</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map(row => (
                    <TableRow
                        key={row.id}
                        data-value-row={row.id}
                        data-changed={row.changed || undefined}
                        className="group/value h-auto border-0 hover:bg-transparent"
                    >
                        <TableHead scope="row" className="h-row px-0 font-normal">
                            <span className="flex min-w-0 items-center gap-1">
                                {row.changed && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />}
                                <span id={rowId(row.id)} className="min-w-0 whitespace-normal [overflow-wrap:anywhere] text-ui text-fg-2">
                                    {row.label}
                                </span>
                                {row.help && <FieldHelp text={row.help} />}
                            </span>
                        </TableHead>
                        {columns.map((column, index) => (
                            <TableCell key={column.id} className="px-1 py-0.5">
                                {row.cells[index]?.(rowId(row.id) + ' ' + headId(column.id)) ?? null}
                            </TableCell>
                        ))}
                        <TableCell className="px-0 py-0.5">
                            {row.changed && row.onRestore && (
                                <span className="flex opacity-0 transition-opacity duration-(--ui-dur-fast) group-hover/value:opacity-100 group-focus-within/value:opacity-100 pointer-coarse:opacity-100">
                                    <IconButton
                                        size="icon-xs"
                                        label={row.restoreLabel ?? t('common.action.restore')}
                                        icon={<RotateCcw />}
                                        onClick={row.onRestore}
                                    />
                                </span>
                            )}
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
