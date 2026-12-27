import * as React from 'react';
import {ArrowDown, ArrowUp, Plus, X, type LucideIcon} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {toneInk, toneSoft, type Tone} from '../visual/tone.ts';
import {IconButton} from './button.tsx';
import {SearchInput} from './search-input.tsx';

// 穿梭列表（§2.3，代替 Rundown 装备页）：左边是已选，右边是全部可选；两栏各自滚动。
// 加入一件时它从右栏消失；左栏把它放到自己组的末尾、高亮一下并只在左栏里滚到它。移出后它回到右栏。
// 键盘：↑↓ 在一栏里移动，←→ 换栏，Enter / 空格 加入（右栏）或移出（左栏），
// Delete 移出，Alt + ↑↓ 在左栏里调顺序。

// ---- 纯逻辑：已选的顺序 ----

/** 加入（已在就不动）。 */
function transferAdd(selected: readonly string[], id: string): string[] {
    return selected.includes(id) ? [...selected] : [...selected, id];
}
/** 移出（不在就不动）。 */
function transferRemove(selected: readonly string[], id: string): string[] {
    return selected.filter(entry => entry !== id);
}
/** 在同组里上移或下移一格：`groupOf` 给出每一项的组，跨组不移动；到头了不动。 */
function transferMove(selected: readonly string[], id: string, offset: -1 | 1, groupOf: (id: string) => string): string[] {
    const group = groupOf(id),
        peers = selected.filter(entry => groupOf(entry) === group);
    const at = peers.indexOf(id),
        target = peers[at + offset];
    if (at < 0 || target === undefined) return [...selected];
    const next = [...selected],
        from = next.indexOf(id),
        to = next.indexOf(target);
    next[from] = target;
    next[to] = id;
    return next;
}
/** 左栏的显示顺序：按组的顺序分组，组内按加入的顺序。 */
function transferSelectedOrder<T extends {id: string; group: string}>(items: readonly T[], selected: readonly string[], groupIds: readonly string[]): T[] {
    const byId = new Map(items.map(item => [item.id, item]));
    const rows = selected.map(id => byId.get(id)).filter((item): item is T => !!item);
    return groupIds.flatMap(group => rows.filter(item => item.group === group));
}

// ---- 组件 ----

export interface TransferItem {
    id: string;
    name: string;
    group: string;
    thumbnail?: string | null;
    /** 名字下面的一行短字。 */
    detail?: string;
}
export interface TransferGroup {
    id: string;
    label: string;
    icon: LucideIcon;
    tone: Tone;
}

export interface TransferListProps {
    items: readonly TransferItem[];
    groups: readonly TransferGroup[];
    selected: readonly string[];
    onSelectedChange: (selected: string[]) => void;
    selectedTitle: string;
    availableTitle: string;
    /** 左栏空着时的一句话。 */
    emptySelected?: string;
    /** 两栏的高度（默认 28rem）；每栏在里面自己滚。 */
    heightClassName?: string;
    className?: string;
}

type Side = 'selected' | 'available';

function Thumb({item, group}: {item: TransferItem; group: TransferGroup | undefined}) {
    const Icon = group?.icon;
    return (
        <span
            aria-hidden="true"
            className={cn(
                'relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-control border border-line bg-stage',
                group && toneInk[group.tone]
            )}
        >
            {Icon && <Icon className="size-4" />}
            {item.thumbnail && (
                <img src={item.thumbnail} alt="" width={40} height={40} loading="lazy" decoding="async" className="absolute inset-0 size-full object-contain" />
            )}
        </span>
    );
}

/** 已选 / 可选两栏。 */
export function TransferList({
    items,
    groups,
    selected,
    onSelectedChange,
    selectedTitle,
    availableTitle,
    emptySelected,
    heightClassName = 'h-[28rem]',
    className
}: TransferListProps) {
    const [query, setQuery] = React.useState('');
    const [fresh, setFresh] = React.useState<string | null>(null);
    const [active, setActive] = React.useState<{side: Side; id: string} | null>(null);
    const lists = {selected: React.useRef<HTMLDivElement | null>(null), available: React.useRef<HTMLDivElement | null>(null)};
    const groupById = React.useMemo(() => new Map(groups.map(group => [group.id, group])), [groups]);
    const groupIds = React.useMemo(() => groups.map(group => group.id), [groups]);
    const byId = React.useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
    const chosen = new Set(selected);
    const left = transferSelectedOrder(items, selected, groupIds);
    const needle = query.trim().toLowerCase();
    // 已经加入的不再列在右栏：右栏只放还能添加的。
    const right = items.filter(item => !chosen.has(item.id) && (!needle || (item.name + ' ' + (item.detail ?? '')).toLowerCase().includes(needle)));
    const order = {selected: left.map(item => item.id), available: groupIds.flatMap(group => right.filter(item => item.group === group).map(item => item.id))};

    // 只在一栏自己的滚动框里把一行滚进来；不用 scrollIntoView，那会连页面一起滚。
    const reveal = React.useCallback((side: Side, id: string, focus: boolean) => {
        const box = lists[side].current,
            row = box?.querySelector<HTMLElement>(`[data-transfer-row="${CSS.escape(id)}"]`);
        if (!box || !row) return;
        // 滚动框是 relative，行的 offsetTop 就是它在框里的位置；往上滚时让开组标题（sticky）。
        const top = row.offsetTop,
            bottom = top + row.offsetHeight;
        if (top - 36 < box.scrollTop) box.scrollTop = top - 36;
        else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 8;
        if (focus) row.focus({preventScroll: true});
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const pending = React.useRef<{side: Side; id: string; focus: boolean} | null>(null);
    React.useLayoutEffect(() => {
        const next = pending.current;
        if (next) {
            pending.current = null;
            reveal(next.side, next.id, next.focus);
        }
    });
    React.useEffect(() => {
        if (!fresh) return;
        const timer = window.setTimeout(() => setFresh(null), 1600);
        return () => window.clearTimeout(timer);
    }, [fresh]);

    const add = (id: string) => {
        if (chosen.has(id)) return;
        onSelectedChange(transferAdd(selected, id));
        setFresh(id);
        pending.current = {side: 'selected', id, focus: false};
    };
    const remove = (id: string, side: Side) => {
        const list = order.selected,
            at = list.indexOf(id);
        onSelectedChange(transferRemove(selected, id));
        if (side === 'selected') {
            const neighbour = list[at + 1] ?? list[at - 1];
            if (neighbour) {
                setActive({side, id: neighbour});
                pending.current = {side, id: neighbour, focus: true};
            } else {
                setActive({side: 'available', id});
                pending.current = {side: 'available', id, focus: true};
            }
        }
    };
    const onKeyDown = (event: React.KeyboardEvent, side: Side, id: string) => {
        const list = order[side],
            at = list.indexOf(id);
        const go = (next: string | undefined, nextSide: Side = side) => {
            if (!next) return;
            event.preventDefault();
            setActive({side: nextSide, id: next});
            pending.current = {side: nextSide, id: next, focus: true};
        };
        if (event.altKey && side === 'selected' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            event.preventDefault();
            onSelectedChange(transferMove(selected, id, event.key === 'ArrowUp' ? -1 : 1, entry => byId.get(entry)?.group ?? ''));
            pending.current = {side, id, focus: true};
            return;
        }
        switch (event.key) {
            case 'ArrowDown':
                go(list[at + 1]);
                break;
            case 'ArrowUp':
                go(list[at - 1]);
                break;
            case 'Home':
                go(list[0]);
                break;
            case 'End':
                go(list.at(-1));
                break;
            case 'ArrowRight':
                if (side === 'selected') go(order.available.includes(id) ? id : order.available[0], 'available');
                break;
            case 'ArrowLeft':
                if (side === 'available') go(order.selected.includes(id) ? id : order.selected[0], 'selected');
                break;
            case 'Enter':
            case ' ':
                event.preventDefault();
                if (side === 'available') add(id);
                else remove(id, side);
                break;
            case 'Delete':
            case 'Backspace':
                if (side === 'selected') {
                    event.preventDefault();
                    remove(id, side);
                }
                break;
        }
    };
    // 每栏只有一行在 Tab 顺序里：上次停在这栏的那一行，否则第一行。
    const tabStop = (side: Side) => (active?.side === side && order[side].includes(active.id) ? active.id : order[side][0]);

    const column = (side: Side) => {
        const rows = side === 'selected' ? left : right,
            stop = tabStop(side);
        const visibleGroups = groups.filter(group => rows.some(item => item.group === group.id));
        return (
            <div
                ref={lists[side]}
                role="listbox"
                aria-label={side === 'selected' ? selectedTitle : availableTitle}
                aria-multiselectable={side === 'available' || undefined}
                data-transfer-column={side}
                className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5"
            >
                {rows.length === 0 ? (
                    <p className="m-0 grid h-full place-items-center px-6 text-center text-ui-sm text-fg-3">
                        {side === 'selected' ? (emptySelected ?? t('sharedUi.transfer.emptySelected')) : t('sharedUi.transfer.noMatch')}
                    </p>
                ) : (
                    visibleGroups.map(group => {
                        const Icon = group.icon,
                            groupRows = rows.filter(item => item.group === group.id);
                        return (
                            <div key={group.id} role="group" aria-label={group.label} className="mb-2 last:mb-0">
                                <div className="sticky top-0 z-[1] flex items-center gap-1.5 bg-panel/95 px-2 py-1 text-label text-fg-3 backdrop-blur-sm">
                                    <span
                                        aria-hidden="true"
                                        className={cn('flex size-5 items-center justify-center rounded-key', toneSoft[group.tone], toneInk[group.tone])}
                                    >
                                        <Icon className="size-3" />
                                    </span>
                                    {group.label}
                                    <span className="font-mono tabular-nums text-fg-4">{groupRows.length}</span>
                                </div>
                                {groupRows.map((item, index) => {
                                    const isFresh = side === 'selected' && fresh === item.id;
                                    return (
                                        <div
                                            key={item.id}
                                            role="option"
                                            tabIndex={stop === item.id ? 0 : -1}
                                            aria-selected={side === 'selected'}
                                            data-transfer-row={item.id}
                                            data-fresh={isFresh || undefined}
                                            onFocus={() => setActive({side, id: item.id})}
                                            onKeyDown={event => onKeyDown(event, side, item.id)}
                                            onClick={() => (side === 'available' ? add(item.id) : undefined)}
                                            className={cn(
                                                'group/row flex min-h-14 cursor-default items-center gap-3 rounded-control px-2 py-1.5 outline-none transition-[background-color,box-shadow] duration-500 ease-standard',
                                                'focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent',
                                                side === 'available' && 'cursor-pointer hover:bg-hover',
                                                isFresh && 'bg-accent-soft shadow-[inset_2px_0_0_var(--ui-accent)]'
                                            )}
                                        >
                                            <Thumb item={item} group={groupById.get(item.group)} />
                                            <span className="grid min-w-0 flex-1 gap-0.5">
                                                <span className="truncate text-ui text-fg-1">{item.name}</span>
                                                {item.detail && <span className="truncate text-ui-sm text-fg-3">{item.detail}</span>}
                                            </span>
                                            {side === 'available' ? (
                                                <span
                                                    aria-hidden="true"
                                                    className="flex size-7 shrink-0 items-center justify-center rounded-full border border-line text-fg-3 group-hover/row:border-line-strong group-hover/row:text-fg-1"
                                                >
                                                    <Plus className="size-4" />
                                                </span>
                                            ) : (
                                                <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100">
                                                    <IconButton
                                                        size="icon-xs"
                                                        tabIndex={-1}
                                                        label={t('sharedUi.transfer.moveUp')}
                                                        icon={<ArrowUp />}
                                                        disabled={index === 0}
                                                        onClick={() => {
                                                            onSelectedChange(transferMove(selected, item.id, -1, entry => byId.get(entry)?.group ?? ''));
                                                        }}
                                                    />
                                                    <IconButton
                                                        size="icon-xs"
                                                        tabIndex={-1}
                                                        label={t('sharedUi.transfer.moveDown')}
                                                        icon={<ArrowDown />}
                                                        disabled={index === groupRows.length - 1}
                                                        onClick={() => {
                                                            onSelectedChange(transferMove(selected, item.id, 1, entry => byId.get(entry)?.group ?? ''));
                                                        }}
                                                    />
                                                    <IconButton
                                                        size="icon-xs"
                                                        tabIndex={-1}
                                                        variant="destructive-ghost"
                                                        label={t('sharedUi.transfer.remove')}
                                                        icon={<X />}
                                                        onClick={() => remove(item.id, side)}
                                                    />
                                                </span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        );
                    })
                )}
            </div>
        );
    };

    const freshName = fresh ? byId.get(fresh)?.name : undefined;
    return (
        <div data-slot="transfer-list" className={cn('grid min-w-0 grid-cols-2 gap-4 max-md:grid-cols-1', className)}>
            <section className={cn('flex min-h-0 min-w-0 flex-col overflow-hidden rounded-overlay border border-line bg-panel max-md:h-80', heightClassName)}>
                <header className="flex min-h-12 shrink-0 items-center gap-2 border-b border-line px-3">
                    <h3 className="m-0 min-w-0 flex-1 truncate text-ui font-semibold text-fg-1">{selectedTitle}</h3>
                    <span className="font-mono text-ui-sm text-fg-3 tabular-nums">{t('sharedUi.transfer.count', {count: left.length})}</span>
                </header>
                {column('selected')}
            </section>
            <section className={cn('flex min-h-0 min-w-0 flex-col overflow-hidden rounded-overlay border border-line bg-panel max-md:h-96', heightClassName)}>
                <header className="flex min-h-12 shrink-0 items-center gap-3 border-b border-line px-3 py-2">
                    <h3 className="m-0 shrink-0 text-ui font-semibold text-fg-1">{availableTitle}</h3>
                    <SearchInput
                        value={query}
                        onValueChange={setQuery}
                        label={t('sharedUi.transfer.search')}
                        placeholder={t('sharedUi.transfer.search')}
                        clearLabel={t('sharedUi.clearSearch')}
                        className="ml-auto max-w-56 min-w-0"
                    />
                </header>
                {column('available')}
            </section>
            <span aria-live="polite" className="sr-only">
                {freshName ? t('sharedUi.transfer.added', {name: freshName}) : ''}
            </span>
        </div>
    );
}
