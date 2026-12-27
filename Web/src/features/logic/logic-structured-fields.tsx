import {forgeEngineSetWidth} from '../../forge/generated/wire.ts';
import {useState, type ReactNode} from 'react';
import {Ellipsis, Plus} from 'lucide-react';
import type {JsonValue} from '../../forge/contracts.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {DialogShell, useDialogNav} from '../../shared/editor/dialog-shell.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    MenuActionItems,
    type MenuAction
} from '../../shared/ui/menu.tsx';
import {NumberField} from '../../shared/ui/number-field.tsx';
import {PanelWarning, SummaryRow} from '../../shared/ui/panel-section.tsx';
import {PairCells, PropertyRow, PropertyText, usePropertyControl} from '../../shared/ui/property-row.tsx';
import {SortableList} from '../../shared/ui/sortable-list.tsx';
import {notify} from '../../shared/ui/toast.tsx';

// 行为编辑器里一个值的那一行（「侧栏、检查器与弹窗」）：标签在左、控件在右，ⓘ 是唯一的说明；改成输入、清除这类
// 针对这个值的动作在行尾「⋯」里；必填没填写时下面一行警告。卡片参数、要填的空与模板的值都用它。
// 计划里存成一个文字或 JSON 的值，在这里用玩家认得的控件编辑：三格的方向、取色器、可拖动排序的列表与射线表；
// 存下来的写法就是模组读的那一种，没有第二种格式。

const text = (key: string, params?: Record<string, unknown>) => t('logic.structuredField.' + key, params);

/** 行为工坊弹窗的高度上限：最多视口的 80%（内容少时按内容高度，正文自己滚动）。 */
export const logicDialogCap = 'max-h-[min(80dvh,860px)]';

/** 在弹窗里面时为真：要再开弹窗的值（目标筛选、射线表）改成就地展开，不叠第二层。 */
export function useInDialog(): boolean {
    try {
        useDialogNav();
        return true;
    } catch {
        return false;
    }
}

export interface FieldRowProps {
    label: ReactNode;
    help?: string;
    /** 行尾「⋯」里针对这个值的动作。 */
    menu?: readonly MenuAction[];
    menuLabel?: string;
    /** 必填未填之类的一行警告。 */
    warning?: string;
    /** "info" reads the line as guidance (a choice still to make) rather than a warning. */
    warningTone?: 'info';
    width?: 'default' | 'wide' | 'stacked';
    /** 行下面跟着的内容：列表的各项。 */
    below?: ReactNode;
    children: ReactNode;
    className?: string;
    data?: Record<`data-${string}`, string | undefined>;
}
/** 一个值的一行：PropertyRow 加上行尾「⋯」和警告。 */
export function FieldRow({label, help, menu, menuLabel, warning, warningTone, width, below, children, className, data}: FieldRowProps) {
    return (
        <div className={cn('grid min-w-0', className)} {...data}>
            <PropertyRow label={label} help={help} width={width}>
                <div className="flex w-full min-w-0 items-center justify-end gap-0.5">
                    <div className="flex min-w-0 flex-1 items-center justify-end">{children}</div>
                    {menu && menu.length > 0 && <RowMenu actions={menu} label={menuLabel ?? t('editorShell.moreActions')} />}
                </div>
            </PropertyRow>
            {warning && <PanelWarning tone={warningTone}>{warning}</PanelWarning>}
            {below}
        </div>
    );
}

/** 一行的「⋯」：图标按钮加对象菜单（不可用项写短原因）。 */
export function RowMenu({actions, label}: {actions: readonly MenuAction[]; label: string}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<IconButton size="icon-xs" label={label} icon={<Ellipsis />} className="shrink-0 text-fg-3" data-field-menu="" />} />
            <DropdownMenuContent align="end">
                <MenuActionItems actions={actions} />
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** 三个数的方向或偏移 `[x, y, z]`：一行三格，没有加减按钮，按住格子前的字母左右拖可以微调。已有值时清空一格不写入，
 *  提示每一轴都要有数（不替作者填 0）；整个值清掉走行尾「⋯」。还没有值时填一格，另两轴从 0 起，显示在格子里。 */
export function Vector3Field({
    value,
    disabled,
    onChange,
    axes = ['X', 'Y', 'Z']
}: {
    value: JsonValue | undefined;
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
    axes?: readonly [string, string, string];
}) {
    const row = usePropertyControl();
    const current = Array.isArray(value) && value.length === 3 && value.every(item => typeof item === 'number') ? (value as number[]) : null;
    const write = (axis: number, next: number | null) => {
        if (next === null && current) {
            notify(text('axisRequired'), {id: 'logic-vector-axis'});
            return;
        }
        const vector = [...(current ?? [0, 0, 0])];
        vector[axis] = next ?? 0;
        onChange(next === null && !current ? undefined : vector);
    };
    return (
        <div className="grid w-full min-w-0 grid-cols-3 gap-1" role="group" aria-labelledby={row?.labelledBy} data-vector3-field="">
            {axes.map((axis, index) => (
                <NumberField
                    key={axis}
                    inline
                    disabled={disabled}
                    prefix={<span className="text-fg-3">{axis}</span>}
                    id={index === 0 ? row?.id : undefined}
                    aria-labelledby={row?.labelledBy}
                    value={current ? current[index] : null}
                    onValueChange={next => write(index, next)}
                />
            ))}
        </div>
    );
}

/** 一个封闭选项集里的几项，按选项集自己的顺序存。控件是一个下拉，里面逐项勾选；没勾就是没填，可选的没填等于全部。 */
export function MultiChoiceField({
    members,
    value,
    memberLabel,
    required,
    disabled,
    onChange
}: {
    members: readonly string[];
    value: JsonValue | undefined;
    memberLabel: (member: string) => string;
    required: boolean;
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
}) {
    const row = usePropertyControl();
    const chosen = Array.isArray(value) ? members.filter(member => value.includes(member)) : [];
    const write = (next: readonly string[]) => onChange(next.length ? members.filter(member => next.includes(member)) : undefined);
    const shown =
        chosen.length === 0
            ? required
                ? text('setRequired')
                : text('setAll')
            : chosen.length <= 2
              ? chosen.map(memberLabel).join(text('listSeparator'))
              : text('setChosen', {count: chosen.length, total: members.length});
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        variant="outline"
                        id={row?.id}
                        aria-labelledby={row?.labelledBy}
                        disabled={disabled}
                        data-enum-set-field=""
                        data-enum-set-state={chosen.length ? 'some' : 'all'}
                        className={cn('h-field w-full min-w-0 justify-start px-2 font-normal', !chosen.length && required && 'text-warn')}
                    />
                }
            >
                <span className="min-w-0 truncate">{shown}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                {members.map(member => (
                    <DropdownMenuCheckboxItem
                        key={member}
                        data-enum-set-member={member}
                        closeOnClick={false}
                        checked={chosen.includes(member)}
                        onCheckedChange={checked => write(checked ? [...chosen, member] : chosen.filter(item => item !== member))}
                    >
                        {memberLabel(member)}
                    </DropdownMenuCheckboxItem>
                ))}
                {chosen.length > 0 && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="danger" onClick={() => write([])}>
                            {text('clear')}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** 同一种值的几项，按排列顺序存。每项一行（标签「第 N 项」、控件在右），拖动把手排序（指针、触屏、键盘都行），
 *  行尾删除；「＋」在标题行。删掉最后一项就是没填；计划的集合上限约束项数。 */
export function ListField({
    value,
    label,
    help,
    menu,
    required,
    disabled,
    blank,
    renderItem,
    onChange,
    data
}: {
    value: JsonValue | undefined;
    label: ReactNode;
    help?: string;
    menu?: readonly MenuAction[];
    required: boolean;
    disabled: boolean;
    /** 新加一项的初始值。 */
    blank: () => JsonValue;
    /** 一项的控件（`inline`，借用这一项所在行的标签）。 */
    renderItem: (item: JsonValue, set: (next: JsonValue) => void) => ReactNode;
    onChange: (value: JsonValue | undefined) => void;
    data?: Record<`data-${string}`, string | undefined>;
}) {
    const items: readonly JsonValue[] = Array.isArray(value) ? value : [];
    const rows = items.map((item, index) => ({item, index}));
    const write = (next: readonly JsonValue[]) => onChange(next.length ? [...next] : undefined);
    const name = (index: number) => text('item', {number: index + 1});
    return (
        <FieldRow
            label={label}
            help={help}
            menu={menu}
            data={{'data-list-field': '', ...data}}
            warning={!items.length && required ? text('listRequired') : undefined}
            below={
                items.length > 0 && (
                    <SortableList
                        items={rows}
                        getId={row => String(row.index)}
                        itemLabel={row => name(row.index)}
                        disabled={disabled}
                        label={typeof label === 'string' ? label : text('itemCount', {count: items.length})}
                        onReorder={next => write(next.map(row => row.item))}
                        onRemove={row => write(items.filter((_, at) => at !== row.index))}
                        renderItem={row => (
                            <div data-list-row={row.index}>
                                <PropertyRow label={name(row.index)}>
                                    {renderItem(row.item, next => write(items.map((entry, at) => (at === row.index ? next : entry))))}
                                </PropertyRow>
                            </div>
                        )}
                    />
                )
            }
        >
            <span className="flex min-w-0 items-center gap-1">
                <PropertyText className="text-fg-2">{items.length ? text('itemCount', {count: items.length}) : t('logic.unset')}</PropertyText>
                <IconButton
                    size="icon-xs"
                    label={text('addItem')}
                    icon={<Plus />}
                    data-list-add=""
                    disabled={disabled || items.length >= forgeEngineSetWidth}
                    onClick={() => write([...items, blank()])}
                />
            </span>
        </FieldRow>
    );
}

/** 模组的射线写法 `"x y, x y, …"`（度）；容量沿用文本与执行预算。 */
function readPairs(value: JsonValue | undefined): [number, number][] {
    if (typeof value !== 'string' || !value.trim()) return [];
    return value
        .split(',')
        .map(pair => pair.trim().split(/\s+/).map(Number))
        .filter(pair => pair.length === 2 && pair.every(Number.isFinite)) as [number, number][];
}
const writePairs = (pairs: readonly [number, number][]): JsonValue | undefined => (pairs.length ? pairs.map(([x, y]) => `${x} ${y}`).join(', ') : undefined);

/** 散射样式：每条射线一行（水平、垂直偏离准星的度数）。侧栏里是一行摘要，射线表在弹窗里；已经在弹窗里就地展开。 */
export function AnglePairsField({
    value,
    label,
    title,
    help,
    menu,
    disabled,
    onChange
}: {
    value: JsonValue | undefined;
    label: string;
    /** 弹窗标题的「对象 · 」那一半。 */
    title: string;
    help?: string;
    menu?: readonly MenuAction[];
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
}) {
    const [open, setOpen] = useState(false),
        inDialog = useInDialog();
    const pairs = readPairs(value);
    const axisCell = (index: number, axis: 0 | 1) => (
        <NumberField
            inline
            unit="°"
            disabled={disabled}
            value={pairs[index][axis]}
            onValueChange={next =>
                onChange(
                    writePairs(
                        pairs.map((pair, at) => (at === index ? ((axis === 0 ? [next ?? 0, pair[1]] : [pair[0], next ?? 0]) as [number, number]) : pair))
                    )
                )
            }
        />
    );
    const add = (
        <IconButton size="icon-sm" label={text('addRay')} icon={<Plus />} disabled={disabled} onClick={() => onChange(writePairs([...pairs, [0, 0]]))} />
    );
    const list = (
        <SortableList
            items={pairs.map((pair, index) => ({pair, index}))}
            getId={row => String(row.index)}
            itemLabel={row => text('item', {number: row.index + 1})}
            disabled={disabled}
            label={label}
            empty={<p className="m-0 py-2 text-ui-sm text-fg-3">{text('noRays')}</p>}
            onReorder={next => onChange(writePairs(next.map(row => row.pair)))}
            onRemove={row => onChange(writePairs(pairs.filter((_, at) => at !== row.index)))}
            renderItem={row => (
                <PropertyRow label={text('item', {number: row.index + 1})}>
                    <PairCells labels={[text('horizontal'), text('vertical')]} separator="·">
                        {[axisCell(row.index, 0), axisCell(row.index, 1)]}
                    </PairCells>
                </PropertyRow>
            )}
        />
    );
    if (inDialog)
        return (
            <FieldRow label={label} help={help} menu={menu} data={{'data-angle-pairs-field': ''}} below={list}>
                {add}
            </FieldRow>
        );
    return (
        <div data-angle-pairs-field="" className="flex min-w-0 items-center gap-0.5">
            <SummaryRow
                className={cn('w-auto flex-1', menu?.length && 'mr-0')}
                label={label}
                value={pairs.length ? text('rayCount', {count: pairs.length}) : text('noRaysShort')}
                onClick={() => setOpen(true)}
            />
            {menu && menu.length > 0 && <RowMenu actions={menu} label={t('editorShell.moreActions')} />}
            <DialogShell open={open} onOpenChange={setOpen} size="md" className={logicDialogCap} title={title + ' · ' + label} actions={add}>
                {list}
            </DialogShell>
        </div>
    );
}
