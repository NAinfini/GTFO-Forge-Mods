import * as React from 'react';
import {useVirtualizer} from '@tanstack/react-virtual';
import {Check, Info, LayoutGrid, Plus, type LucideIcon} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {DialogShell} from '../editor/dialog-shell.tsx';
import {toneColor, toneInk, toneSoft, type Tone} from '../visual/tone.ts';
import {Button} from './button.tsx';
import {HoverCard, HoverCardContent, HoverCardTrigger} from './hover-card.tsx';
import {SearchInput} from './search-input.tsx';
import {Skeleton} from './skeleton.tsx';

// 添加选择器（§2.3）：每个工坊「添加任何东西」都用这一个大弹窗——顶上搜索，左边彩色分类，右边按档位分组的
// 大缩略图网格，悬停一张出数据卡。点一张就加一件，弹窗不关，底栏写「已添加 3 项 · 完成」。
// 同一个 `memoryKey` 记住上次的分类、搜索和每个分类的滚动位置，下次打开回到原处。
// 数据接口是通用的：地图、房间、敌人、装备、行为、模型、声音都把自己的目录换成 PickerItem 交进来。
// 键盘：打开时焦点在搜索；↓ 进网格；方向键在网格里走，Enter / 空格 添加；在网格里直接打字回到搜索；
// 分类栏 ↑↓ 换分类；Esc 关闭。
// 选择模式（mode:'choose'）是同一个弹窗的单选：标出当前选中，点一张就关闭并交回，可以有「空」选项。调用方可以在搜索上方放一条
// header（摆放方式、目标区域）、在搜索旁放 filters（开关），给 preview 时右边（窄屏在下方）是悬停那一项的大预览。

// ---- 数据 ----

export interface PickerTier {
    id: string;
    label: string;
}
export interface PickerCategory {
    id: string;
    label: string;
    icon: LucideIcon;
    tone: Tone;
    /** 这一类的档位（常见 / 精英 / 特殊），按这个顺序分组；不给就不分组。 */
    tiers?: readonly PickerTier[];
    /** 这一类一件都没有（并且没在搜索）时，空状态里放在文字下面的内容，例如去哪里添加。 */
    empty?: React.ReactNode;
    /** 这一类不是卡片网格，而是自己的面板（按页搜索社区）；搜索框的字交给它。 */
    panel?: (query: string) => React.ReactNode;
}
interface PickerFact {
    label: string;
    value: string;
}
/** 卡片左上角的小标签，例如「原版」。 */
interface PickerBadge {
    label: string;
    tone?: Tone;
    /** 一句话说明，显示为徽标里的 info 图标提示。 */ hint?: string;
}
export interface PickerItem {
    id: string;
    category: string;
    tier?: string;
    name: string;
    /** 名字下面的一行短字。 */
    detail?: string;
    /** 真实缩略图的地址；没有时显示分类图标。 */
    thumbnail?: string | null;
    /** 没有现成缩略图、要现画的一张（由很多网格拼成的整件）：卡片第一次露出来时才画，画好前显示分类图标。 */
    drawThumbnail?: () => Promise<string | null>;
    /** 另外能搜到它的词（别名、原名）。 */
    keywords?: string;
    /** 悬停数据卡里的几行数据。 */
    facts?: readonly PickerFact[];
    /** 现在不能添加的原因；有它时这一张变灰，原因写在数据卡里。 */
    disabledReason?: string;
    /** 卡片上的标签（「原版」「可进游戏」）。 */
    badges?: readonly PickerBadge[];
}

/** 「全部」这一类的 id。 */
export const pickerAll = '*';

// ---- 记忆（纯逻辑）----

interface PickerMemoryState {
    category: string | null;
    query: string;
    scroll: Readonly<Record<string, number>>;
}
export interface PickerMemory {
    read: (key: string) => PickerMemoryState;
    write: (key: string, patch: Partial<Omit<PickerMemoryState, 'scroll'>> & {scroll?: {category: string; top: number}}) => void;
}
/** 一份按 `memoryKey` 分开的记忆。页面里用同一份（`pickerMemory`）；测试自己建一份。 */
function createPickerMemory(): PickerMemory {
    const store = new Map<string, PickerMemoryState>();
    const empty: PickerMemoryState = {category: null, query: '', scroll: {}};
    return {
        read: key => store.get(key) ?? empty,
        write: (key, {scroll, ...patch}) => {
            const current = store.get(key) ?? empty;
            store.set(key, {...current, ...patch, scroll: scroll ? {...current.scroll, [scroll.category]: Math.max(0, scroll.top)} : current.scroll});
        }
    };
}
export const pickerMemory = createPickerMemory();

// ---- 分组（纯逻辑）----

interface PickerSection {
    id: string;
    label?: string;
    tone?: Tone;
    icon?: LucideIcon;
    items: PickerItem[];
}

const matches = (item: PickerItem, terms: readonly string[]) => {
    if (!terms.length) return true;
    const text = (item.name + ' ' + (item.detail ?? '') + ' ' + (item.keywords ?? '')).toLowerCase();
    return terms.every(term => text.includes(term));
};
const pickerTerms = (query: string) => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** 搜索词在当前分类里一件都没有、别处有时，改搜「全部」：不让人对着空分类以为库里没有。其余情况留在当前分类。 */
export function pickerSearchCategory(items: readonly PickerItem[], category: string, query: string): string {
    const terms = pickerTerms(query);
    if (category === pickerAll || !terms.length || items.some(item => item.category === category && matches(item, terms))) return category;
    return items.some(item => matches(item, terms)) ? pickerAll : category;
}

/** 现在要画的几组：「全部」按分类分组，某一类按它的档位分组。`counts` 是每一类（和「全部」）命中的数量。 */
function pickerSections(
    items: readonly PickerItem[],
    categories: readonly PickerCategory[],
    category: string,
    query: string
): {sections: PickerSection[]; counts: Map<string, number>} {
    const terms = pickerTerms(query),
        hits = items.filter(item => matches(item, terms));
    const counts = new Map<string, number>([[pickerAll, hits.length]]);
    for (const item of hits) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    if (category === pickerAll) {
        return {
            counts,
            sections: categories
                .map(entry => ({id: entry.id, label: entry.label, tone: entry.tone, icon: entry.icon, items: hits.filter(item => item.category === entry.id)}))
                .filter(section => section.items.length)
        };
    }
    const own = hits.filter(item => item.category === category),
        tiers = categories.find(entry => entry.id === category)?.tiers;
    if (!tiers?.length) return {counts, sections: own.length ? [{id: category, items: own}] : []};
    const known = new Set(tiers.map(tier => tier.id));
    const sections: PickerSection[] = tiers.map(tier => ({id: tier.id, label: tier.label, items: own.filter(item => item.tier === tier.id)}));
    sections.push({id: '', items: own.filter(item => !item.tier || !known.has(item.tier))});
    return {counts, sections: sections.filter(section => section.items.length)};
}

/** 网格的行：组标题一行，其余每行 `columns` 张。 */
type PickerRow = {kind: 'header'; section: PickerSection} | {kind: 'items'; section: PickerSection; items: PickerItem[]};
function pickerRows(sections: readonly PickerSection[], columns: number): PickerRow[] {
    const rows: PickerRow[] = [];
    for (const section of sections) {
        if (section.label) rows.push({kind: 'header', section});
        for (let at = 0; at < section.items.length; at += columns) rows.push({kind: 'items', section, items: section.items.slice(at, at + columns)});
    }
    return rows;
}

/** 方向键走到哪一张：左右按顺序，上下换到上一行 / 下一行的同一列（那一行短就停在它最后一张）。 */
function pickerStep(rows: readonly PickerRow[], id: string, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'): string | undefined {
    const itemRows = rows.filter((row): row is Extract<PickerRow, {kind: 'items'}> => row.kind === 'items');
    const flat = itemRows.flatMap(row => row.items);
    if (key === 'Home') return flat[0]?.id;
    if (key === 'End') return flat.at(-1)?.id;
    const rowAt = itemRows.findIndex(row => row.items.some(item => item.id === id));
    if (rowAt < 0) return flat[0]?.id;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
        const at = flat.findIndex(item => item.id === id);
        return flat[at + (key === 'ArrowRight' ? 1 : -1)]?.id;
    }
    const column = itemRows[rowAt]!.items.findIndex(item => item.id === id),
        target = itemRows[rowAt + (key === 'ArrowDown' ? 1 : -1)];
    return target ? target.items[Math.min(column, target.items.length - 1)]?.id : undefined;
}

// ---- 组件 ----

interface AddPickerCommon {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** 弹窗标题：「添加到区域 2」。 */
    title: string;
    categories: readonly PickerCategory[];
    items: readonly PickerItem[];
    /** 记忆按它分开：同一个工坊同一种添加用同一个键。 */
    memoryKey: string;
    /** 没有记忆时先看哪一类；默认第一类。 */
    initialCategory?: string;
    loading?: boolean;
    /** 目录读不出来时的一句话。 */
    error?: string;
    searchPlaceholder?: string;
    /** 搜索框右边的筛选或工具控件，例如「只看能进游戏的」开关。状态归调用方。 */
    filters?: React.ReactNode;
    /** 搜索上方的一条：摆放方式、目标房间或区域，接房间时的区域、门型、高度……状态归调用方，选择器只管布局；
     *  连续添加时它的值不变（选择器不重置它）。 */
    header?: React.ReactNode;
    /** 悬停或键盘停在一项上时的大预览（例如房间预览）：宽屏在网格右边一栏，窄屏在列表下方。没有悬停时传 null
     *  （选择模式下是当前选中的那一项）。给了预览就不再弹悬停数据卡，数据请画进预览里。 */
    preview?: (item: PickerItem | null) => React.ReactNode;
}
/** 连续添加（默认）：点一张加一件，弹窗不关，底栏「已添加 N 项 · 完成」。 */
interface AddPickerAddProps extends AddPickerCommon {
    /** Embedded in an editor layout, leaving its canvas available while adding. */
    inline?: boolean;
    mode?: 'add';
    /** 加一件。返回 false 表示没加上（不计数）。 */
    onAdd: (item: PickerItem) => boolean | void;
}
/** 选择模式：单选。当前选中那张标出来，点一张就关闭并交回它；底栏写「当前：…」，可以有一个「空」选项。 */
interface AddPickerChooseProps extends AddPickerCommon {
    mode: 'choose';
    /** 当前选中的 id；null 是「空」。 */
    value: string | null;
    /** 交回选中的一项；选「空」时是 null。调用后弹窗自己关闭。 */
    onChoose: (item: PickerItem | null) => void;
    /** 「空」选项（「不用模型」）；不给就没有。 */
    emptyOption?: {label: string};
}
export type AddPickerProps = AddPickerAddProps | AddPickerChooseProps;

const textBlock = 66,
    gap = 10,
    headerHeight = 40,
    compactRow = 72;

function Badges({badges}: {badges: readonly PickerBadge[]}) {
    return (
        <span data-slot="picker-badges" className="absolute top-1.5 left-1.5 flex max-w-[calc(100%-2.5rem)] flex-wrap gap-1">
            {badges.map(badge => (
                <span
                    key={badge.label}
                    className={cn(
                        'inline-flex h-5 items-center rounded-full px-1.5 text-ui-sm font-medium shadow-e1',
                        toneSoft[badge.tone ?? 'neutral'],
                        toneInk[badge.tone ?? 'neutral']
                    )}
                >
                    {badge.label}
                    {badge.hint && (
                        <Info className="size-3" role="img" aria-label={badge.hint}>
                            <title>{badge.hint}</title>
                        </Info>
                    )}
                </span>
            ))}
        </span>
    );
}

/** The card's picture: its address, else the one drawn for it when the card first renders (the grid renders only visible rows). */
function useTileThumbnail(item: PickerItem): string | null {
    const [drawn, setDrawn] = React.useState<string | null>(null);
    const draw = item.thumbnail ? undefined : item.drawThumbnail;
    // 按卡片 id 画一次：调用方每次渲染都可能交来一个新的画图函数，同一张卡不因此反复重画。
    const drawing = draw !== undefined;
    React.useEffect(() => {
        if (!draw) return;
        let live = true;
        draw().then(
            value => {
                if (live) setDrawn(value);
            },
            () => {
                /* 画不出来就留分类图标 */
            }
        );
        return () => {
            live = false;
        };
    }, [item.id, drawing]);
    return item.thumbnail ?? (draw ? drawn : null);
}

function Tile({
    item,
    category,
    count,
    active,
    chosen,
    choosing,
    hoverCard,
    compact,
    onAdd,
    onKeyDown,
    onFocus,
    onHover
}: {
    item: PickerItem;
    category: PickerCategory | undefined;
    count: number;
    active: boolean;
    chosen: boolean;
    choosing: boolean;
    hoverCard: boolean;
    compact: boolean;
    onAdd: () => void;
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
    onFocus: () => void;
    onHover: () => void;
}) {
    const tone = category?.tone ?? 'neutral',
        Icon = category?.icon ?? LayoutGrid,
        disabled = !!item.disabledReason;
    const [broken, setBroken] = React.useState(false);
    const thumbnail = useTileThumbnail(item);
    const image =
        thumbnail && !broken ? (
            <img
                src={thumbnail}
                alt=""
                width={160}
                height={160}
                loading="lazy"
                decoding="async"
                onError={() => setBroken(true)}
                className="relative size-full object-cover transition-transform duration-(--ui-dur-fast) ease-standard motion-safe:group-hover/tile:scale-105"
            />
        ) : null;
    const button = (
        <button
            type="button"
            data-picker-item={item.id}
            data-picker-chosen={chosen || undefined}
            tabIndex={active ? 0 : -1}
            aria-disabled={disabled || undefined}
            aria-current={chosen || undefined}
            aria-label={item.name + (chosen ? ' · ' + t('sharedUi.picker.chosen') : '') + (count ? ' · ' + t('sharedUi.picker.addedTimes', {count}) : '')}
            onClick={() => {
                if (!disabled) onAdd();
            }}
            onKeyDown={onKeyDown}
            onFocus={onFocus}
            onPointerEnter={onHover}
            style={{'--tone': toneColor[tone]} as React.CSSProperties}
            className={cn(
                'group/tile relative flex size-full min-w-0 overflow-hidden rounded-overlay border bg-(--ui-dialog-card) text-left outline-none',
                compact ? 'flex-row' : 'flex-col',
                'transition-[border-color,box-shadow] duration-(--ui-dur-fast) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent',
                chosen
                    ? 'border-accent shadow-[0_0_0_1px_var(--ui-accent)]'
                    : count
                      ? 'border-[color-mix(in_oklab,var(--ui-ok)_55%,var(--ui-line))]'
                      : 'border-line',
                disabled ? 'cursor-default opacity-50' : 'cursor-pointer hover:border-[color-mix(in_oklab,var(--ui-accent)_60%,var(--ui-line))] hover:shadow-e2'
            )}
        >
            <span
                className={cn(
                    'relative grid place-items-center overflow-hidden',
                    compact ? 'size-[4.5rem] shrink-0' : 'aspect-square w-full',
                    'bg-[color-mix(in_oklab,var(--tone)_9%,var(--ui-bg-stage))]',
                    toneInk[tone]
                )}
            >
                <Icon aria-hidden="true" className={cn('absolute size-8', image && 'opacity-0')} />
                {image}
                {!!item.badges?.length && <Badges badges={item.badges} />}
                {chosen && (
                    <span
                        data-slot="picker-chosen"
                        aria-hidden="true"
                        className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-accent text-accent-contrast shadow-e1"
                    >
                        <Check className="size-3" />
                    </span>
                )}
                {count > 0 && (
                    <span
                        data-slot="picker-added"
                        aria-hidden="true"
                        className="absolute top-1.5 right-1.5 inline-flex h-5 items-center gap-0.5 rounded-full bg-ok-soft px-1.5 text-ui-sm font-semibold text-ok-ink tabular-nums shadow-e1"
                    >
                        <Check className="size-3" />
                        {count > 1 ? '×' + count : null}
                    </span>
                )}
                {!disabled && !choosing && (
                    <span
                        aria-hidden="true"
                        className="absolute right-1.5 bottom-1.5 flex size-7 items-center justify-center rounded-full bg-accent text-accent-contrast opacity-0 shadow-e2 transition-opacity duration-(--ui-dur-fast) group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100"
                    >
                        <Plus className="size-4" />
                    </span>
                )}
            </span>
            <span
                className={cn('grid min-w-0 content-center gap-0.5 border-line px-2.5', compact ? 'flex-1 border-l py-1' : 'border-t')}
                style={compact ? undefined : {height: textBlock}}
            >
                <span className="line-clamp-2 text-ui leading-snug font-medium text-fg-1 [overflow-wrap:anywhere]" title={item.name}>
                    {item.name}
                </span>
                {/* 灰着的一项在原来写分类的位置直接写为什么不能选，不用等悬停卡片。 */}
                {(item.disabledReason ?? item.detail) && (
                    <span
                        data-picker-reason={item.disabledReason ? '' : undefined}
                        title={item.disabledReason}
                        className={compact ? 'line-clamp-2 text-ui-sm leading-snug text-fg-3 [overflow-wrap:anywhere]' : 'truncate text-ui-sm text-fg-3'}
                    >
                        {item.disabledReason ?? item.detail}
                    </span>
                )}
            </span>
        </button>
    );
    if (!hoverCard) return button;
    return (
        <HoverCard>
            <HoverCardTrigger delay={600} closeDelay={80} render={button} />
            <HoverCardContent side="right" align="start" className="pointer-events-none w-72 p-0">
                <div
                    className={cn(
                        'grid aspect-[4/3] place-items-center overflow-hidden border-b border-line bg-[color-mix(in_oklab,var(--tone)_9%,var(--ui-bg-stage))]',
                        toneInk[tone]
                    )}
                    style={{'--tone': toneColor[tone]} as React.CSSProperties}
                >
                    {thumbnail && !broken ? (
                        <img src={thumbnail} alt="" width={288} height={216} decoding="async" className="size-full object-cover" />
                    ) : (
                        <Icon aria-hidden="true" className="size-10" />
                    )}
                </div>
                <div className="grid gap-2 p-3">
                    <div className="grid gap-0.5">
                        <span className="text-ui font-semibold text-fg-1">{item.name}</span>
                        {category && (
                            <span className={cn('text-ui-sm', toneInk[tone])}>
                                {category.label}
                                {item.detail ? ' · ' + item.detail : ''}
                            </span>
                        )}
                        {!!item.badges?.length && <span className="text-ui-sm text-fg-3">{item.badges.map(badge => badge.label).join(' · ')}</span>}
                    </div>
                    {!!item.facts?.length && (
                        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-ui-sm">
                            {item.facts.map(fact => (
                                <React.Fragment key={fact.label}>
                                    <dt className="text-fg-3">{fact.label}</dt>
                                    <dd className="m-0 truncate text-right font-mono text-fg-1 tabular-nums">{fact.value}</dd>
                                </React.Fragment>
                            ))}
                        </dl>
                    )}
                    {item.disabledReason && <p className="m-0 text-ui-sm text-warn">{item.disabledReason}</p>}
                </div>
            </HoverCardContent>
        </HoverCard>
    );
}

type BodyProps = Pick<
    AddPickerCommon,
    'categories' | 'items' | 'memoryKey' | 'initialCategory' | 'loading' | 'error' | 'searchPlaceholder' | 'filters' | 'header' | 'preview'
> & {
    inline?: boolean;
    added: ReadonlyMap<string, number>;
    onAdd: (item: PickerItem) => void;
    /** 选择模式下当前选中的 id；连续添加时 undefined。 */
    chosen?: string | null;
};

function PickerBody({
    inline,
    categories,
    items,
    memoryKey,
    initialCategory,
    loading,
    error,
    searchPlaceholder,
    filters,
    header,
    preview,
    added,
    onAdd,
    chosen
}: BodyProps) {
    const choosing = chosen !== undefined;
    const remembered = pickerMemory.read(memoryKey);
    const known = (id: string | null | undefined) => id === pickerAll || categories.some(entry => entry.id === id);
    const [category, setCategory] = React.useState(() =>
        known(remembered.category) ? remembered.category! : known(initialCategory) ? initialCategory! : (categories[0]?.id ?? pickerAll)
    );
    const [query, setQuery] = React.useState(remembered.query);
    const [activeId, setActiveId] = React.useState<string | null>(() => chosen ?? null);
    const [hoverId, setHoverId] = React.useState<string | null>(null);
    const [width, setWidth] = React.useState(0);
    const scroller = React.useRef<HTMLDivElement | null>(null),
        search = React.useRef<HTMLDivElement | null>(null),
        categoryList = React.useRef<HTMLDivElement | null>(null);
    const pendingFocus = React.useRef<string | null>(null);

    const byCategory = React.useMemo(() => new Map(categories.map(entry => [entry.id, entry])), [categories]);
    const {sections, counts} = React.useMemo(() => pickerSections(items, categories, category, query), [items, categories, category, query]);
    const compact = width > 0 && width < 480,
        minTile = compact ? 100 : 132;
    const columns = compact ? 1 : Math.max(1, Math.floor((Math.max(width, minTile) + gap) / (minTile + gap)));
    const tileWidth = width ? (width - gap * (columns - 1)) / columns : minTile;
    const rows = React.useMemo(() => pickerRows(sections, columns), [sections, columns]);
    const flat = React.useMemo(() => rows.flatMap(row => (row.kind === 'items' ? row.items : [])), [rows]);
    const current = activeId && flat.some(item => item.id === activeId) ? activeId : (flat[0]?.id ?? null);

    const virtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scroller.current,
        overscan: 3,
        estimateSize: index => (rows[index]?.kind === 'header' ? headerHeight : (compact ? compactRow : tileWidth + textBlock) + gap),
        getItemKey: index => {
            const row = rows[index]!;
            return row.kind === 'header' ? 'h:' + row.section.id : 'r:' + row.section.id + ':' + row.items[0]!.id;
        }
    });
    React.useLayoutEffect(() => {
        virtualizer.measure();
    }, [tileWidth, compact, rows, virtualizer]);

    // 网格宽度：用它算列数；弹窗变宽变窄时跟着重排。
    React.useLayoutEffect(() => {
        const element = scroller.current;
        if (!element) return;
        const measure = () => setWidth(Math.max(0, element.clientWidth - 24));
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    // 换分类（或刚打开）时回到这一类上次的滚动位置；改了搜索回到顶上。
    const restored = React.useRef<string | null>(null);
    React.useLayoutEffect(() => {
        const element = scroller.current;
        if (!element || !width) return;
        const scope = category + '\u0000' + query;
        if (restored.current === scope) return;
        const first = restored.current === null;
        restored.current = scope;
        element.scrollTop = first || !query ? (pickerMemory.read(memoryKey).scroll[category] ?? 0) : 0;
    }, [category, query, width, memoryKey]);
    React.useEffect(() => {
        pickerMemory.write(memoryKey, {category, query});
    }, [memoryKey, category, query]);
    // 打开时焦点放在搜索框（弹窗自己会先把焦点放到第一个按钮上）。
    React.useEffect(() => {
        const frame = requestAnimationFrame(() => search.current?.querySelector('input')?.focus());
        return () => cancelAnimationFrame(frame);
    }, []);
    React.useLayoutEffect(() => {
        const id = pendingFocus.current;
        if (!id) return;
        const element = scroller.current?.querySelector<HTMLElement>(`[data-picker-item="${CSS.escape(id)}"]`);
        if (element) {
            pendingFocus.current = null;
            element.focus({preventScroll: true});
        }
    });

    const moveTo = (id: string | undefined) => {
        if (!id) return;
        setActiveId(id);
        pendingFocus.current = id;
        const rowIndex = rows.findIndex(row => row.kind === 'items' && row.items.some(item => item.id === id));
        if (rowIndex >= 0) virtualizer.scrollToIndex(rowIndex, {align: 'auto'});
    };
    const onTileKey = (event: React.KeyboardEvent<HTMLButtonElement>, id: string) => {
        if (
            event.key === 'ArrowLeft' ||
            event.key === 'ArrowRight' ||
            event.key === 'ArrowUp' ||
            event.key === 'ArrowDown' ||
            event.key === 'Home' ||
            event.key === 'End'
        ) {
            const next = pickerStep(rows, id, event.key);
            event.preventDefault();
            if (next) moveTo(next);
            else if (event.key === 'ArrowUp') search.current?.querySelector('input')?.focus();
            return;
        }
        // 在网格里直接打字：回到搜索框接着打。
        if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            searchFor(query + event.key);
            search.current?.querySelector('input')?.focus();
        }
    };
    const chooseCategory = (id: string) => {
        setCategory(id);
        setActiveId(null);
        setHoverId(null);
    };
    const searchFor = (value: string) => {
        setQuery(value);
        setActiveId(null);
        const next = byCategory.get(category)?.panel ? category : pickerSearchCategory(items, category, value);
        if (next !== category) chooseCategory(next);
    };
    const onCategoryKey = (event: React.KeyboardEvent, index: number, list: readonly string[]) => {
        const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const next = list[(index + step + list.length) % list.length]!;
        chooseCategory(next);
        categoryList.current?.querySelector<HTMLElement>(`[data-picker-category="${CSS.escape(next)}"]`)?.focus({preventScroll: true});
    };
    // 当前分类始终在分类栏里看得见（窄屏它是一排横滑）：打开时和换分类后只滚这一栏自己，不动弹窗和页面。
    // 分类栏是 relative，分类按钮的 offset 就是它在栏内容里的位置，弹窗打开动画的缩放不影响。
    React.useLayoutEffect(() => {
        const list = categoryList.current,
            tab = list?.querySelector<HTMLElement>(`[data-picker-category="${CSS.escape(category)}"]`);
        if (!list || !tab) return;
        const margin = 8,
            left = tab.offsetLeft,
            top = tab.offsetTop;
        if (left < list.scrollLeft) list.scrollLeft = left - margin;
        else if (left + tab.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = left + tab.offsetWidth - list.clientWidth + margin;
        if (top < list.scrollTop) list.scrollTop = top - margin;
        else if (top + tab.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + tab.offsetHeight - list.clientHeight + margin;
    }, [category]);

    const categoryIds = [pickerAll, ...categories.map(entry => entry.id)];
    const searching = pickerTerms(query).length > 0;
    const total = counts.get(pickerAll) ?? 0,
        here = counts.get(category) ?? 0;
    const tabId = React.useId();
    // 预览：悬停的那一张，否则键盘停着的那一张，选择模式下再退到当前选中。
    const previewItem = preview ? (items.find(item => item.id === (hoverId ?? activeId ?? chosen ?? null)) ?? null) : null;
    return (
        <div data-slot="add-picker" data-picker-mode={choosing ? 'choose' : 'add'} className="flex min-h-0 flex-1 flex-col">
            {header != null && (
                <div
                    data-slot="picker-header"
                    className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-(--ui-dialog-chrome) px-5 py-2.5 max-sm:px-3"
                >
                    {header}
                </div>
            )}
            <div ref={search} className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line px-5 py-3 max-sm:px-3">
                <SearchInput
                    value={query}
                    onValueChange={searchFor}
                    label={t('sharedUi.picker.search')}
                    placeholder={searchPlaceholder ?? t('sharedUi.picker.search')}
                    clearLabel={t('sharedUi.clearSearch')}
                    count={
                        searching ? (
                            <span className="shrink-0 px-1 text-ui-sm text-fg-3 tabular-nums">{t('sharedUi.picker.results', {count: here})}</span>
                        ) : undefined
                    }
                    onKeyDown={event => {
                        if ((event.key === 'ArrowDown' || event.key === 'Enter') && current) {
                            event.preventDefault();
                            moveTo(current);
                        }
                    }}
                    className="max-w-xl min-w-48 flex-1"
                />
                {filters != null && (
                    <div data-slot="picker-filters" className="flex shrink-0 flex-wrap items-center gap-2">
                        {filters}
                    </div>
                )}
            </div>
            <div
                data-slot="picker-content"
                className={cn(
                    'grid min-h-0 flex-1 max-sm:grid-cols-1',
                    preview
                        ? 'grid-cols-[16rem_minmax(0,1fr)_minmax(16rem,22rem)] max-sm:grid-rows-[auto_minmax(0,1fr)_auto]'
                        : 'grid-cols-[16rem_minmax(0,1fr)] max-sm:grid-rows-[auto_minmax(0,1fr)]'
                )}
            >
                <div
                    ref={categoryList}
                    role="tablist"
                    aria-orientation={inline ? 'horizontal' : 'vertical'}
                    aria-label={t('sharedUi.picker.categories')}
                    className="relative flex min-h-0 flex-col gap-1 overflow-y-auto border-r border-line bg-(--ui-dialog-rail) p-2 max-sm:flex-row max-sm:overflow-x-auto max-sm:border-r-0 max-sm:border-b max-sm:[scrollbar-width:none]"
                >
                    {categoryIds.map((id, index) => {
                        const entry = byCategory.get(id),
                            selected = id === category,
                            Icon = entry?.icon ?? LayoutGrid,
                            tone = entry?.tone ?? 'neutral';
                        const count = entry?.panel
                            ? null
                            : searching
                              ? (counts.get(id) ?? 0)
                              : id === pickerAll
                                ? items.length
                                : items.filter(item => item.category === id).length;
                        return (
                            <button
                                key={id}
                                type="button"
                                role="tab"
                                id={tabId + id}
                                aria-selected={selected}
                                aria-controls={tabId + 'panel'}
                                tabIndex={selected ? 0 : -1}
                                data-picker-category={id}
                                onClick={() => chooseCategory(id)}
                                onKeyDown={event => onCategoryKey(event, index, categoryIds)}
                                style={{'--tone': toneColor[tone]} as React.CSSProperties}
                                className={cn(
                                    'flex min-h-11 shrink-0 items-center gap-2.5 rounded-control border border-transparent px-2 text-left text-ui outline-none',
                                    'transition-colors duration-(--ui-dur-fast) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent max-sm:min-h-9 max-sm:whitespace-nowrap',
                                    selected
                                        ? 'border-[color-mix(in_oklab,var(--ui-accent)_45%,transparent)] bg-[color-mix(in_oklab,var(--ui-accent)_14%,var(--ui-dialog-body))] font-semibold text-fg-1'
                                        : 'text-fg-2 hover:bg-hover hover:text-fg-1',
                                    searching && count === 0 && !selected && 'opacity-45'
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        'flex size-7 shrink-0 items-center justify-center rounded-control max-sm:size-6',
                                        toneSoft[tone],
                                        toneInk[tone]
                                    )}
                                >
                                    <Icon className="size-4" />
                                </span>
                                <span className="min-w-0 flex-1 truncate">{entry?.label ?? t('sharedUi.picker.all')}</span>
                                {count != null && <span className="shrink-0 font-mono text-ui-sm font-normal text-fg-4 tabular-nums">{count}</span>}
                            </button>
                        );
                    })}
                </div>
                <div
                    ref={scroller}
                    id={tabId + 'panel'}
                    role="tabpanel"
                    aria-labelledby={tabId + category}
                    data-picker-grid=""
                    onScroll={event => pickerMemory.write(memoryKey, {scroll: {category, top: event.currentTarget.scrollTop}})}
                    onPointerLeave={() => setHoverId(null)}
                    className="relative min-h-0 overflow-y-auto overscroll-contain px-3 pt-1 pb-3 max-sm:px-3"
                >
                    {byCategory.get(category)?.panel ? (
                        byCategory.get(category)!.panel!(query)
                    ) : error ? (
                        <p className="m-0 grid h-full place-items-center text-ui text-danger-ink">{error}</p>
                    ) : loading && !items.length ? (
                        <div
                            aria-busy="true"
                            aria-label={t('sharedUi.picker.loading')}
                            className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2.5 pt-3"
                        >
                            {Array.from({length: 12}, (_, index) => (
                                <Skeleton key={index} className="aspect-[4/5] rounded-overlay" />
                            ))}
                        </div>
                    ) : !flat.length ? (
                        <div className="grid h-full place-items-center content-center gap-3 text-center">
                            <p className="m-0 text-ui text-fg-2">{t('sharedUi.picker.empty')}</p>
                            {!searching && category !== pickerAll && here === 0 && categories.find(entry => entry.id === category)?.empty}
                            {searching && category !== pickerAll && total > 0 && (
                                <Button variant="outline" onClick={() => chooseCategory(pickerAll)}>
                                    {t('sharedUi.picker.searchAll', {count: total})}
                                </Button>
                            )}
                        </div>
                    ) : (
                        <div className="relative w-full" style={{height: virtualizer.getTotalSize()}}>
                            {virtualizer.getVirtualItems().map(virtual => {
                                const row = rows[virtual.index]!;
                                if (row.kind === 'header') {
                                    const tone = row.section.tone,
                                        Icon = row.section.icon;
                                    return (
                                        <div
                                            key={virtual.key}
                                            className="absolute inset-x-0 flex items-end gap-2 pb-2"
                                            style={{top: virtual.start, height: headerHeight}}
                                        >
                                            {Icon && tone && (
                                                <span
                                                    aria-hidden="true"
                                                    className={cn('flex size-5 items-center justify-center rounded-key', toneSoft[tone], toneInk[tone])}
                                                >
                                                    <Icon className="size-3" />
                                                </span>
                                            )}
                                            <h3 className="m-0 text-ui font-semibold text-fg-1">{row.section.label}</h3>
                                            <span className="font-mono text-ui-sm text-fg-4 tabular-nums">{row.section.items.length}</span>
                                            <span aria-hidden="true" className="mb-2 h-px flex-1 bg-line" />
                                        </div>
                                    );
                                }
                                return (
                                    <div
                                        key={virtual.key}
                                        className="absolute inset-x-0 grid"
                                        style={{
                                            top: virtual.start,
                                            height: compact ? compactRow : tileWidth + textBlock,
                                            gap,
                                            gridTemplateColumns: `repeat(${columns},minmax(0,1fr))`
                                        }}
                                    >
                                        {row.items.map(item => (
                                            <Tile
                                                key={item.id}
                                                item={item}
                                                category={byCategory.get(item.category)}
                                                count={added.get(item.id) ?? 0}
                                                active={item.id === current}
                                                chosen={choosing && item.id === chosen}
                                                choosing={choosing}
                                                hoverCard={!preview}
                                                compact={compact}
                                                onAdd={() => {
                                                    setActiveId(item.id);
                                                    onAdd(item);
                                                }}
                                                onKeyDown={event => onTileKey(event, item.id)}
                                                onFocus={() => setActiveId(item.id)}
                                                onHover={() => setHoverId(item.id)}
                                            />
                                        ))}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
                {preview && (
                    <aside
                        data-slot="picker-preview"
                        aria-live="polite"
                        className="min-h-0 min-w-0 overflow-y-auto overscroll-contain border-l border-line bg-(--ui-dialog-rail) p-3 max-sm:max-h-[30dvh] max-sm:border-t max-sm:border-l-0"
                    >
                        {preview(previewItem)}
                    </aside>
                )}
            </div>
        </div>
    );
}

/** 添加选择器：连续添加（默认）或选择模式（`mode:'choose'`）。 */
export function AddPicker(props: AddPickerProps) {
    const {open, onOpenChange, title, ...rest} = props;
    const body = {
        categories: rest.categories,
        items: rest.items,
        memoryKey: rest.memoryKey,
        initialCategory: rest.initialCategory,
        loading: rest.loading,
        error: rest.error,
        inline: props.mode !== 'choose' && props.inline,
        searchPlaceholder: rest.searchPlaceholder,
        filters: rest.filters,
        header: rest.header,
        preview: rest.preview
    };
    // 每次打开重新计数：「已添加 N 项」只说这一次打开加了几件。
    const [session, setSession] = React.useState({open, added: new Map<string, number>(), last: ''});
    if (session.open !== open) setSession({open, added: open ? new Map() : session.added, last: ''});
    if (props.mode === 'choose') {
        const {value, onChoose, emptyOption, items} = props;
        const choose = (item: PickerItem | null) => {
            onChoose(item);
            onOpenChange(false);
        };
        const currentName = value === null ? emptyOption?.label : items.find(item => item.id === value)?.name;
        return (
            <DialogShell
                open={open}
                onOpenChange={onOpenChange}
                title={title}
                size="xl"
                flush
                footer
                className="sm:h-[min(46rem,calc(100dvh-2rem))]"
                note={currentName ? <span data-slot="picker-current">{t('sharedUi.picker.current', {name: currentName})}</span> : undefined}
                secondary={
                    emptyOption ? (
                        <Button
                            variant={value === null ? 'secondary' : 'outline'}
                            aria-pressed={value === null}
                            data-picker-empty=""
                            onClick={() => choose(null)}
                        >
                            {emptyOption.label}
                        </Button>
                    ) : undefined
                }
            >
                <PickerBody {...body} chosen={value} added={new Map()} onAdd={choose} />
            </DialogShell>
        );
    }
    const {onAdd} = props;
    const total = [...session.added.values()].reduce((sum, count) => sum + count, 0);
    const add = (item: PickerItem) => {
        if (onAdd(item) === false) return;
        setSession(current => {
            const added = new Map(current.added);
            added.set(item.id, (added.get(item.id) ?? 0) + 1);
            return {...current, added, last: item.name};
        });
    };
    if (props.inline)
        return open ? (
            <section
                aria-label={title}
                className="flex size-full min-h-0 min-w-0 flex-col bg-panel"
                data-picker-inline=""
                onKeyDown={event => {
                    if (event.key === 'Escape') {
                        event.stopPropagation();
                        onOpenChange(false);
                    }
                }}
            >
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2">
                    <h3 className="m-0 min-w-0 flex-1 text-ui font-semibold text-fg-1">{title}</h3>
                    {total > 0 && (
                        <span className="text-ui-sm text-ok-ink" data-slot="picker-added-count">
                            {t('sharedUi.picker.added', {count: total})}
                        </span>
                    )}
                    <Button size="sm" variant="outline" data-picker-done="" onClick={() => onOpenChange(false)}>
                        {t('sharedUi.picker.done')}
                    </Button>
                </div>
                <PickerBody {...body} added={session.added} onAdd={add} />
                <span aria-live="polite" className="sr-only">
                    {session.last ? t('sharedUi.picker.addedOne', {name: session.last}) : ''}
                </span>
            </section>
        ) : null;
    return (
        <DialogShell
            open={open}
            onOpenChange={onOpenChange}
            title={title}
            size="xl"
            flush
            hideCancel
            className="sm:h-[min(46rem,calc(100dvh-2rem))]"
            note={
                total ? (
                    <span data-slot="picker-added-count" className="font-medium text-ok-ink">
                        {t('sharedUi.picker.added', {count: total})}
                    </span>
                ) : undefined
            }
            primary={{label: t('sharedUi.picker.done'), onClick: () => onOpenChange(false), data: {'data-picker-done': ''}}}
        >
            <PickerBody {...body} added={session.added} onAdd={add} />
            <span aria-live="polite" className="sr-only">
                {session.last ? t('sharedUi.picker.addedOne', {name: session.last}) : ''}
            </span>
        </DialogShell>
    );
}
