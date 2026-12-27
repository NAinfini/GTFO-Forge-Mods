import * as React from 'react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {Empty} from '../ui/empty.tsx';
import {FieldHelp} from '../ui/field-help.tsx';
import {PropertyGroup} from '../ui/property-row.tsx';
import {SearchInput} from '../ui/search-input.tsx';
import {ToggleGroup, ToggleGroupItem} from '../ui/toggle-group.tsx';
import {useDialogNav} from './dialog-shell.tsx';

// 弹窗的几种正文布局（「侧栏、检查器与弹窗」）。都放在 DialogShell 里；字段浏览要 `flush`，
// 自己安排边距和滚动。子表从摘要行进入：`useDialogNav().push({id,title})`，布局按 `subview(id)` 画出那一层，
// 标题栏出现返回——同一个弹窗里进入与返回，不叠第二层。
//   DialogList     — 列表：一行一项（行尾删除、可排序时用 SortableList）。宽 560。
//   FieldBrowser   — 字段浏览：搜索、「只看改过的 / 已填写的」、左边分组目录、右边按组分卡的三列属性行（可连成一列滚动、带底部摘要）。宽 1120。
// 表格、选择浏览与向导（ExportStepper）直接放进外壳，选择器与向导用外壳的底栏。

/** 进入了子层就画那一层，否则画 `children`。布局里已经用了它；自定义正文要子表时也包一层。
 *  没有子表时不读弹窗导航，所以 `FieldBrowser` 等布局也能整页铺开（不在弹窗里）。 */
export function DialogNavOutlet({subview, children}: {subview?: (id: string) => React.ReactNode; children: React.ReactNode}) {
    return subview ? <SubviewOutlet subview={subview}>{children}</SubviewOutlet> : <>{children}</>;
}
function SubviewOutlet({subview, children}: {subview: (id: string) => React.ReactNode; children: React.ReactNode}) {
    const nav = useDialogNav(),
        top = nav.stack.at(-1);
    const inner = top && !top.id.startsWith(detailPrefix) ? subview(top.id) : undefined;
    return inner !== undefined ? (
        <div data-slot="dialog-subview" data-view={top!.id} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
            {inner}
        </div>
    ) : (
        <>{children}</>
    );
}

/** 列表：一行一项。空的时候写 `empty`。 */
export function DialogList({
    empty,
    children,
    className,
    subview,
    ...props
}: React.ComponentProps<'div'> & {empty?: React.ReactNode; subview?: (id: string) => React.ReactNode}) {
    const count = React.Children.toArray(children).length;
    return (
        <DialogNavOutlet subview={subview}>
            <div data-slot="dialog-list" className={cn('grid min-w-0 content-start gap-0.5', className)} {...props}>
                {count ? children : (empty ?? <Empty variant="inline" title={t('editorShell.kit.listEmpty')} />)}
            </div>
        </DialogNavOutlet>
    );
}

const detailPrefix = 'list-detail:';

export interface FieldBrowserField {
    id: string;
    /** 分组 id，对应 `groups` 里的一项。 */
    group: string;
    /** 搜索按它（和 `keywords`）找。 */
    label: string;
    keywords?: string;
    /** 改过（有原版基线时）或已填写（地图）：「只看…」打开时只留这些。 */
    flagged?: boolean;
    /** 依附关系：开关与依附在它上面的字段共用同一个值（开关自己的 `id`）。开关带着依附字段排成一个小分组，
     *  依附字段紧跟在开关下面；开关关掉、依附字段不在时，分组里只剩开关这一行。不给就是普通字段。 */
    cluster?: string;
    /** 横跨整张分组卡的一块（行内表格、几张单选卡、比例条……），不进三列网格；其余字段照旧排三列。 */
    wide?: boolean;
    /** 这一项：一行 PropertyRow，或进入子表的 SummaryRow，`wide` 时是任意一块。 */
    render: () => React.ReactNode;
}

/** 分组色：站内类别色、层色或状态色的名字（对应 `--ui-hue-*`、`--ui-z-*`、`--ui-ok/warn/danger/info`），不另造色值。 */
export type FieldBrowserHue = (typeof groupHues)[number] | 'objective-main' | 'objective-secondary' | 'objective-overload' | 'ok' | 'warn' | 'danger' | 'info';

export interface FieldBrowserGroup {
    id: string;
    label: string;
    /** 这一组的颜色；不给时按分组顺序轮流取类别色。 */
    hue?: FieldBrowserHue;
    /** 卡片标题后面的一小段（「1 组 · 10 点」）；不给时是这一组的项数。 */
    meta?: React.ReactNode;
    /** 卡片标题旁 ⓘ 里的说明。 */
    help?: string;
    /** 卡片标题栏右端一个并进标题行的小控件（「刷 [1] 次」）。 */
    aside?: React.ReactNode;
    /** 左栏目录里的计数文字（「1 组」）；不给时是项数。搜索或「只看…」时总是命中的项数。 */
    count?: string;
    /** 左栏目录在这一组前画一条分隔线，把几组分成一段。 */
    divider?: boolean;
}

export interface FieldBrowserProps {
    groups: readonly FieldBrowserGroup[];
    fields: readonly FieldBrowserField[];
    /** 「只看改过的」（武器、敌人、房间）或「只看已填写的」（地图）。 */
    flaggedLabel: string;
    /** 子表：SummaryRow 用 `useDialogNav().push({id,title})` 进入，这里按 id 画出那一层。 */
    subview?: (id: string) => React.ReactNode;
    /** 打开时先看哪一组（`groups` 里的 id）；不给或不认识时是第一组。只在挂载时读一次，之后由读者自己切换。 */
    initialGroup?: string;
    /** `paged`（默认）：右边只放选中的那一组。`scroll`：各组从上到下排成一列，点目录滚到那张卡，滚动时目录跟着亮。 */
    layout?: 'paged' | 'scroll';
    /** 有 `flagged` 项的组在目录里带一个琥珀点（「改过的组」）。 */
    markFlaggedGroups?: boolean;
    /** 工具条右端：改动数、「全部恢复原版」这类。 */
    toolbarEnd?: React.ReactNode;
    /** 底部固定的一条摘要，写出结果（「血门 · 门口 10 点 · 门后 12 点 × 1 次」）。 */
    summary?: React.ReactNode;
}

/** 分组配色：按分组顺序轮流取站内的类别色，目录色点、选中底色、组标题色条与卡片边都用同一色，分组一眼分得开。 */
const groupHues = ['weapon', 'enemy', 'map', 'behavior', 'room', 'audio', 'mechanism', 'guide', 'model', 'community'] as const;
const statusHues: readonly string[] = ['ok', 'warn', 'danger', 'info'];
// 原始色板变量（--ui-hue-* 等）一直存在；Tailwind 的 --color-hue-* 只在类名里用到时才输出，内联样式取不到。
const hueVar = (hue: FieldBrowserHue) => (hue.startsWith('layer-') || statusHues.includes(hue) ? `var(--ui-${hue})` : `var(--ui-hue-${hue})`);
const groupHue = (entry: FieldBrowserGroup, index: number) =>
    ({'--group': entry.hue ? hueVar(entry.hue) : `var(--ui-hue-${groupHues[index % groupHues.length]})`}) as React.CSSProperties;

const FieldCell = ({field, last = false}: {field: FieldBrowserField; last?: boolean}) => (
    <div data-slot="field-cell" className={cn('min-w-0 py-0.5', !last && 'border-b border-line')}>
        {field.render()}
    </div>
);

/** 一组里的排列：普通字段按原顺序；开关带着依附字段成一个小分组（`children` 非空），开关不带依附字段时也是分组（只有开关一行）。
 *  开关不在这一组可见项里（被搜索或过滤掉了）时，依附字段按普通字段列出。 */
function arrangeCells(list: readonly FieldBrowserField[]): {field: FieldBrowserField; children: FieldBrowserField[] | null}[] {
    const heads = new Map(list.filter(field => field.cluster === field.id).map(field => [field.id, [] as FieldBrowserField[]]));
    const placed: {field: FieldBrowserField; children: FieldBrowserField[] | null}[] = [];
    for (const field of list) {
        const members = field.cluster !== undefined && field.cluster !== field.id ? heads.get(field.cluster) : undefined;
        if (members) members.push(field);
        else placed.push({field, children: heads.get(field.id) ?? null});
    }
    return placed;
}

/** 字段浏览：顶上搜索与「全部 / 只看…」，左边分组目录（窄屏改成一排可横滑的分组），右边按组分卡片、三列排的属性行；
 *  可选：分组色、卡片标题栏的说明或小控件、横跨整卡的块、工具条右端、底部摘要、各组连成一列滚动。 */
export function FieldBrowser({
    groups,
    fields,
    flaggedLabel,
    subview,
    initialGroup,
    layout = 'paged',
    markFlaggedGroups = false,
    toolbarEnd,
    summary
}: FieldBrowserProps) {
    const [query, setQuery] = React.useState(''),
        [flaggedOnly, setFlaggedOnly] = React.useState(false);
    const [group, setGroup] = React.useState(() => groups.find(entry => entry.id === initialGroup)?.id ?? groups[0]?.id ?? '');
    const scrolling = layout === 'scroll';
    // 连成一列时，打开就滚到起始的那一组；点目录也走这一条。
    const [jump, setJump] = React.useState<string | null>(() =>
        scrolling && initialGroup !== undefined && groups.some(entry => entry.id === initialGroup) ? initialGroup : null
    );
    const body = React.useRef<HTMLDivElement | null>(null);
    // 当前分组在目录里可能排得靠后（窄屏是一排横滑的分组）：只滚目录自己，把它露出来，不动弹窗和页面。
    const directory = React.useRef<HTMLElement | null>(null);
    React.useLayoutEffect(() => {
        const list = directory.current,
            button = list?.querySelector<HTMLElement>('[aria-current]');
        if (!list || !button) return;
        const listBox = list.getBoundingClientRect(),
            box = button.getBoundingClientRect();
        if (box.top < listBox.top || box.bottom > listBox.bottom) list.scrollTop += box.top - listBox.top - (listBox.height - box.height) / 2;
        if (box.left < listBox.left || box.right > listBox.right) list.scrollLeft += box.left - listBox.left - (listBox.width - box.width) / 2;
    }, [group]);
    React.useLayoutEffect(() => {
        if (jump === null) return;
        const scroller = body.current,
            section = scroller?.querySelector<HTMLElement>(`[data-field-group="${CSS.escape(jump)}"]`);
        if (scroller && section) scroller.scrollTop += section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
        setJump(null);
    }, [jump]);
    const needle = query.trim().toLowerCase();
    const visible = fields.filter(
        field => (!flaggedOnly || field.flagged) && (!needle || (field.label + ' ' + (field.keywords ?? '')).toLowerCase().includes(needle))
    );
    const counts = new Map<string, number>();
    for (const field of visible) counts.set(field.group, (counts.get(field.group) ?? 0) + 1);
    // 搜索或「只看…」时按分组列出全部命中；否则只列选中的那一组（连成一列时列出全部）。
    const filtering = needle !== '' || flaggedOnly;
    const shownGroups = filtering ? groups.filter(entry => counts.get(entry.id)) : scrolling ? groups : groups.filter(entry => entry.id === group);
    /** 连成一列时，目录亮起顶边已滚过的最后一组；滚到底时，刚点的那组只要还看得见就保持亮着。 */
    const followScroll = () => {
        const scroller = body.current;
        if (!scrolling || filtering || !scroller) return;
        const sections = [...scroller.querySelectorAll<HTMLElement>('[data-field-group]')],
            frame = scroller.getBoundingClientRect();
        if (!sections.length) return;
        let current = sections[0]!;
        for (const section of sections) if (section.getBoundingClientRect().top - frame.top <= 48) current = section;
        if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
            const kept = sections.find(section => section.dataset.fieldGroup === group);
            current = kept && kept.getBoundingClientRect().top < frame.bottom ? kept : sections.at(-1)!;
        }
        if (current.dataset.fieldGroup !== group) setGroup(current.dataset.fieldGroup!);
    };
    const choose = (id: string) => {
        setGroup(id);
        setQuery('');
        setFlaggedOnly(false);
        if (scrolling) setJump(id);
    };
    return (
        <DialogNavOutlet subview={subview}>
            <div data-slot="field-browser" data-layout={layout} className="flex min-h-0 flex-1 flex-col">
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-5 py-2">
                    <SearchInput
                        value={query}
                        onValueChange={setQuery}
                        label={t('editorShell.kit.searchFields', {count: fields.length})}
                        placeholder={t('editorShell.kit.searchFields', {count: fields.length})}
                        clearLabel={t('editorShell.kit.clearSearch')}
                        className="max-w-72 min-w-40 flex-1"
                    />
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        value={[flaggedOnly ? 'flagged' : 'all']}
                        onValueChange={value => setFlaggedOnly(value[0] === 'flagged')}
                    >
                        <ToggleGroupItem value="all">{t('editorShell.kit.all')}</ToggleGroupItem>
                        <ToggleGroupItem value="flagged">{flaggedLabel}</ToggleGroupItem>
                    </ToggleGroup>
                    {toolbarEnd != null && (
                        <div data-slot="field-browser-toolbar-end" className="ml-auto flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-ui-sm text-fg-3">
                            {toolbarEnd}
                        </div>
                    )}
                </div>
                <div className="grid min-h-0 flex-1 grid-cols-[fit-content(220px)_minmax(0,1fr)] max-sm:grid-cols-1 max-sm:grid-rows-[auto_minmax(0,1fr)]">
                    <nav
                        ref={directory}
                        aria-label={t('editorShell.kit.groups')}
                        className="flex min-w-[150px] flex-col gap-0.5 overflow-y-auto border-r border-line bg-stage py-2 pr-2 pl-2 max-sm:flex-row max-sm:overflow-x-auto max-sm:border-r-0 max-sm:border-b max-sm:[scrollbar-width:none]"
                    >
                        {groups.map((entry, index) => {
                            const total = fields.filter(field => field.group === entry.id),
                                count = filtering ? (counts.get(entry.id) ?? 0) : total.length,
                                current = !filtering && entry.id === group;
                            const changed = markFlaggedGroups && total.some(field => field.flagged);
                            return (
                                <React.Fragment key={entry.id}>
                                    {entry.divider && index > 0 && (
                                        <span
                                            role="separator"
                                            aria-hidden="true"
                                            className="mx-1 my-1 h-px shrink-0 bg-line max-sm:mx-0.5 max-sm:my-1.5 max-sm:h-auto max-sm:w-px"
                                        />
                                    )}
                                    <button
                                        type="button"
                                        data-field-group-link={entry.id}
                                        aria-current={current || undefined}
                                        disabled={filtering && !count}
                                        onClick={() => choose(entry.id)}
                                        style={groupHue(entry, index)}
                                        className="flex min-h-row shrink-0 items-center gap-2 rounded-control border-l-[3px] border-transparent px-2 text-left text-ui text-fg-2 outline-none hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent aria-current:border-(--group) aria-current:bg-[color-mix(in_oklab,var(--group)_16%,transparent)] aria-current:font-medium aria-current:text-fg-1 disabled:opacity-45 max-sm:whitespace-nowrap"
                                    >
                                        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-(--group)" />
                                        <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                                        {changed && (
                                            <span data-slot="field-group-changed" aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />
                                        )}
                                        <span className="shrink-0 text-ui-sm tabular-nums text-fg-4">
                                            {filtering || entry.count === undefined ? count : entry.count}
                                        </span>
                                    </button>
                                </React.Fragment>
                            );
                        })}
                    </nav>
                    <div ref={body} onScroll={followScroll} data-slot="field-browser-body" className="min-h-0 overflow-y-auto overscroll-contain px-5 py-3">
                        {shownGroups.length === 0 ? (
                            <Empty variant="inline" title={t('editorShell.kit.noMatch')} />
                        ) : (
                            shownGroups.map(entry => (
                                <section
                                    key={entry.id}
                                    data-field-group={entry.id}
                                    aria-label={entry.label}
                                    style={groupHue(entry, groups.indexOf(entry))}
                                    className="mb-4 overflow-hidden rounded-overlay border border-line border-t-[3px] border-t-(--group) bg-raised"
                                >
                                    <header
                                        data-slot="field-group-header"
                                        className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-[color-mix(in_oklab,var(--group)_18%,transparent)] px-3 py-1.5"
                                    >
                                        <h3 className="m-0 flex min-w-0 items-center gap-2 text-ui font-semibold text-fg-1">
                                            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-(--group)" />
                                            {entry.label}
                                        </h3>
                                        <span className="text-ui-sm font-normal tabular-nums text-fg-4">
                                            {entry.meta ?? visible.filter(field => field.group === entry.id).length}
                                        </span>
                                        {entry.help != null && <FieldHelp text={entry.help} />}
                                        {entry.aside != null && (
                                            <div
                                                data-slot="field-group-aside"
                                                className="ml-auto flex min-w-0 flex-wrap items-center gap-2 text-ui-sm text-fg-3"
                                            >
                                                {entry.aside}
                                            </div>
                                        )}
                                    </header>
                                    <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-6 px-3 py-1">
                                        {arrangeCells(visible.filter(field => field.group === entry.id)).map(cell =>
                                            cell.children === null ? (
                                                cell.field.wide ? (
                                                    <div
                                                        key={cell.field.id}
                                                        data-slot="field-block"
                                                        data-field={cell.field.id}
                                                        className="col-span-full min-w-0 py-2"
                                                    >
                                                        {cell.field.render()}
                                                    </div>
                                                ) : (
                                                    <FieldCell key={cell.field.id} field={cell.field} />
                                                )
                                            ) : (
                                                <PropertyGroup
                                                    key={cell.field.id}
                                                    data-cluster={cell.field.id}
                                                    className="col-span-full"
                                                    head={<FieldCell field={cell.field} last={cell.children.length === 0} />}
                                                >
                                                    {cell.children.length > 0 && (
                                                        <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-6">
                                                            {cell.children.map((child, index, all) => (
                                                                <FieldCell key={child.id} field={child} last={index === all.length - 1} />
                                                            ))}
                                                        </div>
                                                    )}
                                                </PropertyGroup>
                                            )
                                        )}
                                    </div>
                                </section>
                            ))
                        )}
                    </div>
                </div>
                {summary != null && (
                    <div
                        data-slot="field-browser-summary"
                        className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-line bg-chrome px-5 py-2.5 text-ui-sm text-fg-2"
                    >
                        {summary}
                    </div>
                )}
            </div>
        </DialogNavOutlet>
    );
}
