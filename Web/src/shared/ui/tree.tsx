import * as React from 'react';
import {useVirtualizer} from '@tanstack/react-virtual';
import {ChevronDown, ChevronRight, MoreHorizontal} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {DropdownMenuItem, DropdownMenuSeparator, PointMenu} from './menu.tsx';
import {Kbd} from './kbd.tsx';
import {categoryClickSelection, categoryMenuSelection} from './tree-selection.ts';
import {t} from '../i18n/i18n.ts';

// The structure trees: room parts, model parts, rig nodes (FORGE-FRAMEWORK §3.6). The rows are flattened from the
// caller's data and virtualized with @tanstack/react-virtual; open state, focus, selection and the keyboard are here.
//
// Row height defaults to one h-row line (30px); touch actions can request a taller row. Every reader-facing string comes
// from the caller: `getLabel` for the name, `getMeta` for the secondary text, `label` for the tree.

/** The row line height the design fixes (h-row / --ui-row-h). */
const ROW_HEIGHT = 30;

/** One row of a node's menu; `'separator'` draws a divider. `shortcut` is the key text shown at the right. */
type TreeMenuItem =
    | {
          id: string;
          label: string;
          icon?: React.ReactNode;
          shortcut?: string;
          danger?: boolean;
          disabled?: boolean;
          /** See DropdownMenuItem: a ≤6-character reason at the right of a disabled row, and its full sentence. */
          reason?: string;
          reasonDetail?: string;
          run: () => void;
      }
    | 'separator';

type TreeProps<T> = {
    data: readonly T[];
    /** Row identity. Also the reported id of onSelect. */
    getId: (item: T) => string;
    getLabel: (item: T) => string;
    /** Children of an item, or null for a leaf. An empty array means "a node that can open". */
    getChildren?: (item: T) => readonly T[] | null;
    /** Optional leading icon (a lucide icon at 14px). */
    getIcon?: (item: T) => React.ReactNode;
    /** Optional secondary text at the end of the row, e.g. a room kind or a part count. */
    getMeta?: (item: T) => React.ReactNode;
    /** `origin.menu` is true when the row was selected only because its menu was opened on it: the consumer keeps
     *  the tree where it is (no panel switch), or the menu would close with it. */
    onSelect?: (id: string | null, origin: SelectOrigin) => void;
    /** Re-selects this row whenever it changes; undefined clears the selection. */
    selection?: string;
    /** Several rows can be selected: a click selects one, Ctrl or Cmd click toggles a row (and moves the anchor to it),
     *  Shift click selects the rows from the anchor to the clicked one in the order they are shown. `onSelect` then
     *  reports the first selected row; use `onSelectIds` for all of them. */
    multiple?: boolean;
    /** With `multiple`: the rows shown selected, in the order the consumer keeps them (the last is the primary one, which is
     *  scrolled into view). Replaces `selection`. */
    selectedIds?: readonly string[];
    /** With `multiple`: every change the user makes to the selection, all selected rows in the order they are shown. */
    onSelectIds?: (ids: string[], origin: SelectOrigin) => void;
    /** Also opens the row menu (`getMenu`) on right click, at the pointer. A row outside the selection is selected first;
     *  a row inside it keeps the whole selection, so the menu acts on all of it. */
    contextMenu?: boolean;
    /** With `multiple` and `selectedIds`: the ids of a category row's members, or null for a row that is an object itself. A click on a category
     *  selects all its members (Ctrl toggles them one by one); a right click selects them too, so the row's menu acts on the whole category. */
    getCategory?: (item: T) => readonly string[] | null;
    /** A row drawn dimmed (a hidden part): still selectable, its trailing controls stay bright. */
    isDimmed?: (item: T) => boolean;
    /** Height of the tree viewport in pixels; the rows inside it are virtualized. */
    height: number;
    rowHeight?: number;
    indent?: number;
    /** Whether a node starts open (default true). While a search is on, every node starts open. */
    openByDefault?: boolean;
    /** Shows only the rows whose name contains it, with their parents. It does not touch the data. */
    searchTerm?: string;
    /** Accessible name of the tree. */
    label: string;
    className?: string;
    /** A node's object menu. Rows with items get a `…` button; Shift+F10, the Menu key and a touch long press open
     *  the same menu on the focused or pressed row, which is selected first. Right click stays with the page. */
    getMenu?: (item: T) => readonly TreeMenuItem[];
    /** Accessible name of a row's `…` button. */
    menuLabel?: (item: T) => string;
};

type SelectOrigin = {menu: boolean};
type Point = {x: number; y: number};
const LONG_PRESS = 500,
    PRESS_SLOP = 8,
    TYPE_AHEAD_RESET = 600;

type Row<T> = {id: string; item: T; level: number; parent: string | null; internal: boolean; open: boolean};
type Selection = {ids: ReadonlySet<string>; anchor: string | null; recent: string | null};
const noSelection: Selection = {ids: new Set(), anchor: null, recent: null};

type TreeRowProps<T> = {
    row: Row<T>;
    top: number;
    height: number;
    indent: number;
    selected: boolean;
    /** A category row whose members are all selected is drawn selected, without being selected itself. */
    categorySelected: boolean;
    focused: boolean;
    getLabel: (item: T) => string;
    getIcon?: (item: T) => React.ReactNode;
    getMeta?: (item: T) => React.ReactNode;
    menu: boolean;
    menuLabel?: (item: T) => string;
    openMenu: (id: string, point: Point) => void;
    contextMenu?: boolean;
    /** Set when this row is a category row: the click that chooses the whole category. */
    chooseCategory?: (additive: boolean) => void;
    dimmed?: boolean;
    onToggle: () => void;
    onClick: (event: React.MouseEvent) => void;
};

function TreeRow<T>({
    row,
    top,
    height,
    indent,
    selected,
    categorySelected,
    focused,
    getLabel,
    getIcon,
    getMeta,
    menu,
    menuLabel,
    openMenu,
    contextMenu,
    chooseCategory,
    dimmed,
    onToggle,
    onClick
}: TreeRowProps<T>) {
    const element = React.useRef<HTMLDivElement>(null);
    const press = React.useRef<{timer: ReturnType<typeof setTimeout>; x: number; y: number; id: number} | null>(null);
    const cancelPress = () => {
        if (press.current) {
            clearTimeout(press.current.timer);
            press.current = null;
        }
    };
    React.useEffect(() => cancelPress, []);
    React.useEffect(() => {
        if (focused) element.current?.focus({preventScroll: true});
    }, [focused]);
    const name = getLabel(row.item);
    return (
        <div
            ref={element}
            role="treeitem"
            aria-level={row.level + 1}
            aria-selected={selected}
            aria-expanded={row.internal ? row.open : undefined}
            tabIndex={-1}
            data-tree-node={row.id}
            style={{position: 'absolute', top, left: 0, width: '100%', height}}
            // A row taking focus is the tree's own focus move; the tree's focus handler is for focus arriving from outside.
            onFocus={event => event.stopPropagation()}
            onPointerDown={
                menu
                    ? event => {
                          if (event.pointerType !== 'touch') return;
                          cancelPress();
                          const {clientX: x, clientY: y} = event;
                          press.current = {
                              x,
                              y,
                              id: event.pointerId,
                              timer: setTimeout(() => {
                                  press.current = null;
                                  openMenu(row.id, {x, y});
                              }, LONG_PRESS)
                          };
                      }
                    : undefined
            }
            onPointerMove={event => {
                const held = press.current;
                if (held && held.id === event.pointerId && Math.hypot(event.clientX - held.x, event.clientY - held.y) > PRESS_SLOP) cancelPress();
            }}
            onPointerUp={cancelPress}
            onPointerCancel={cancelPress}
            onClick={event => {
                // The row's own buttons (twisty, fly, hide …) keep their meaning; Shift keeps the range select.
                if (chooseCategory && !event.shiftKey && !(event.target as Element).closest('button,[role="button"],input'))
                    chooseCategory(event.ctrlKey || event.metaKey);
                else onClick(event);
            }}
            onContextMenu={
                menu
                    ? event => {
                          if ((event.nativeEvent as PointerEvent).pointerType === 'touch') {
                              event.preventDefault();
                              return;
                          }
                          if (!contextMenu) return;
                          event.preventDefault();
                          event.stopPropagation();
                          openMenu(row.id, {x: event.clientX, y: event.clientY});
                      }
                    : undefined
            }
            className={cn(
                // The old rows were drag sources, which kept a Shift click from selecting their text; the rows keep that.
                'group/tree-row flex items-center gap-1 pr-2 text-ui select-none',
                selected || categorySelected ? 'bg-accent-soft text-accent-soft-ink' : 'text-fg-1 hover:bg-hover/50',
                focused ? 'outline-2 -outline-offset-2 outline-accent' : 'outline-none'
            )}
        >
            {Array.from({length: row.level}, (_, level) => (
                <span key={level} aria-hidden className="h-full shrink-0 border-l border-line" style={{width: indent}} />
            ))}
            {row.internal ? (
                // The row's keyboard toggles with Left/Right/Space; the twisty is the same toggle by name for pointer and
                // accessibility-tree users, kept out of the Tab order.
                <span
                    role="button"
                    tabIndex={-1}
                    aria-label={row.open ? t('sharedUi.tree.collapse', {name}) : t('sharedUi.tree.expand', {name})}
                    onClick={event => {
                        event.stopPropagation();
                        onToggle();
                    }}
                    className="flex size-4 shrink-0 cursor-default items-center justify-center text-fg-3"
                >
                    {row.open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                </span>
            ) : (
                <span aria-hidden className="size-4 shrink-0" />
            )}
            {getIcon && (
                <span
                    data-slot="tree-icon"
                    className={cn("flex size-4 shrink-0 items-center justify-center text-fg-3 [&_svg:not([class*='size-'])]:size-3.5", dimmed && 'opacity-40')}
                >
                    {getIcon(row.item)}
                </span>
            )}
            <span data-slot="tree-label" data-dimmed={dimmed || undefined} className={cn('min-w-0 flex-1 truncate', dimmed && 'opacity-40')}>
                {name}
            </span>
            {getMeta && (
                <span data-slot="tree-meta" className="max-w-[40%] shrink-0 truncate pl-2 text-ui-sm text-fg-3">
                    {getMeta(row.item)}
                </span>
            )}
            {/* The keyboard reaches the menu with Shift+F10 on the row, so the button stays out of the tab order. */}
            {menu && (
                <button
                    type="button"
                    tabIndex={-1}
                    data-slot="tree-menu"
                    aria-label={menuLabel?.(row.item)}
                    title={menuLabel?.(row.item)}
                    className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded-control text-fg-3 hover:bg-hover hover:text-fg-1 [&_svg]:size-3.5',
                        selected ? 'opacity-100' : 'opacity-0 group-hover/tree-row:opacity-100 pointer-coarse:opacity-100'
                    )}
                    onPointerDown={event => event.stopPropagation()}
                    onClick={event => {
                        event.stopPropagation();
                        const rect = event.currentTarget.getBoundingClientRect();
                        openMenu(row.id, {x: rect.left, y: rect.bottom});
                    }}
                >
                    <MoreHorizontal />
                </button>
            )}
        </div>
    );
}

/**
 * The pixel height the tree asks for, measured from the box the tree is meant to fill. A panel
 * that sizes itself by flex has no height until it is laid out, so the height is observed rather than
 * assumed, and it stays 0 until the first measurement: a tree rendered against a guessed viewport
 * would virtualize the wrong rows and then have to redo them.
 *
 * Pass the ref to the element the tree fills, and render the tree only while the height is above 0.
 */
function useTreeHeight(): readonly [(node: HTMLElement | null) => void, number] {
    const [height, setHeight] = React.useState(0);
    const observer = React.useRef<ResizeObserver | null>(null);
    const ref = React.useCallback((node: HTMLElement | null) => {
        observer.current?.disconnect();
        observer.current = null;
        if (!node) {
            setHeight(0);
            return;
        }
        setHeight(node.clientHeight);
        observer.current = new ResizeObserver(entries => {
            const entry = entries[0];
            if (entry) setHeight(Math.round(entry.contentRect.height));
        });
        observer.current.observe(node);
    }, []);
    return [ref, height] as const;
}

/** Tab leaves the tree for the next (or previous) focusable element of the page, never a control inside a row. */
function focusBeside(tree: HTMLElement, step: 1 | -1) {
    const focusable = Array.from(
        document.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled]), details:not([disabled]), summary:not(:disabled)'
        )
    ).filter(element => element === tree || !tree.contains(element));
    focusable[focusable.indexOf(tree) + step]?.focus();
}

/** A structure tree: rows open and close, one or (with `multiple`) several are selected, and each can carry a menu. */
function Tree<T>({
    data,
    getId,
    getLabel,
    getChildren,
    getIcon,
    getMeta,
    onSelect,
    selection,
    multiple,
    selectedIds,
    onSelectIds,
    contextMenu,
    getCategory,
    isDimmed,
    height,
    rowHeight = ROW_HEIGHT,
    indent = 24,
    openByDefault = true,
    searchTerm,
    label,
    className,
    getMenu,
    menuLabel
}: TreeProps<T>) {
    const host = React.useRef<HTMLDivElement>(null),
        scroller = React.useRef<HTMLDivElement>(null);
    const term = searchTerm?.trim().toLocaleLowerCase() ?? '';
    // Open state while browsing, and separately while a search is on (where every node starts open); the search one ends with the search.
    const [opened, setOpened] = React.useState<{browse: Readonly<Record<string, boolean>>; search: Readonly<Record<string, boolean>>}>({
        browse: {},
        search: {}
    });
    React.useEffect(() => {
        if (!term) setOpened(state => (Object.keys(state.search).length ? {...state, search: {}} : state));
    }, [term]);
    const isOpen = (id: string) => (term ? (opened.search[id] ?? true) : (opened.browse[id] ?? openByDefault));
    // Every node's parent, open or not: a row picked elsewhere is revealed by opening its parents.
    const parents = React.useMemo(() => {
        const map = new Map<string, string | null>();
        const walk = (items: readonly T[], parent: string | null) => {
            for (const item of items) {
                const id = getId(item);
                map.set(id, parent);
                const children = getChildren?.(item);
                if (children) walk(children, id);
            }
        };
        walk(data, null);
        return map;
    }, [data, getId, getChildren]);
    const rows = React.useMemo(() => {
        const kept = new Set<string>();
        if (term) {
            const mark = (items: readonly T[]) => {
                for (const item of items) {
                    const id = getId(item);
                    if (getLabel(item).toLocaleLowerCase().includes(term))
                        for (let at: string | null | undefined = id; at && !kept.has(at); at = parents.get(at)) kept.add(at);
                    const children = getChildren?.(item);
                    if (children) mark(children);
                }
            };
            mark(data);
        }
        const list: Row<T>[] = [];
        const collect = (items: readonly T[], level: number, parent: string | null) => {
            for (const item of items) {
                const id = getId(item),
                    children = getChildren?.(item) ?? null,
                    open = !!children && isOpen(id);
                if (!term || kept.has(id)) list.push({id, item, level, parent, internal: !!children, open});
                if (open) collect(children, level + 1, id);
            }
        };
        collect(data, 0, null);
        return list;
        // isOpen reads `opened`, `term` and `openByDefault`.
    }, [data, getId, getLabel, getChildren, parents, term, opened, openByDefault]);
    const indexOf = React.useMemo(() => new Map(rows.map((row, index) => [row.id, index])), [rows]);
    const rowOf = (id: string | null | undefined) => (id ? rows[indexOf.get(id) ?? -1] : undefined);

    const virtual = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scroller.current,
        estimateSize: () => rowHeight,
        getItemKey: index => rows[index]!.id,
        overscan: 2
    });

    // Opening a row's parents changes the rows, so the scroll to it waits for the next layout.
    const pendingScroll = React.useRef<string | null>(null);
    React.useLayoutEffect(() => {
        const id = pendingScroll.current,
            index = id ? indexOf.get(id) : undefined;
        if (index === undefined) return;
        pendingScroll.current = null;
        virtual.scrollToIndex(index, {align: 'auto'});
    });
    const setOpen = (ids: readonly string[], open: boolean) =>
        setOpened(state => {
            const key = term ? 'search' : 'browse',
                next = {...state[key]};
            for (const id of ids) next[id] = open;
            return {...state, [key]: next};
        });
    const scrollTo = (id: string) => {
        const closed: string[] = [];
        for (let at = parents.get(id); at; at = parents.get(at)) if (!isOpen(at)) closed.push(at);
        if (closed.length) setOpen(closed, true);
        pendingScroll.current = id;
    };

    const [focus, setFocusState] = React.useState<{id: string | null; on: boolean}>({id: null, on: false});
    const focusRow = (row: Row<T> | undefined) => {
        if (!row) return;
        setFocusState({id: row.id, on: true});
        scrollTo(row.id);
    };

    const [selected, setSelected] = React.useState<Selection>(noSelection);
    const origin = React.useRef<SelectOrigin>({menu: false});
    /** A selection the user made: keep it and report it, every selected row in the order it is shown. */
    const choose = (next: Selection, scrollId?: string | null) => {
        setSelected(next);
        if (scrollId) scrollTo(scrollId);
        const ids = [...next.ids].filter(id => indexOf.has(id)).sort((left, right) => indexOf.get(left)! - indexOf.get(right)!);
        onSelectIds?.(ids, origin.current);
        onSelect?.(ids[0] ?? null, origin.current);
    };
    const selectOne = (id: string) => {
        setFocusState({id, on: true});
        choose({ids: new Set([id]), anchor: id, recent: id}, id);
    };
    const visibleSelected = () => [...selected.ids].filter(id => indexOf.has(id));
    const between = (from: string | null, to: string | null) => {
        if (!from || !to) return [];
        const end = indexOf.get(to);
        if (end === undefined) return [];
        // 锚点不在可见行里（折叠或筛掉了）：只算终点这一行，不从第一行一路选下来。
        const start = indexOf.get(from) ?? end;
        return rows.slice(Math.min(start, end), Math.max(start, end) + 1).map(row => row.id);
    };
    const addOne = (id: string) => {
        setFocusState({id, on: true});
        choose({ids: new Set([...visibleSelected(), id]), anchor: id, recent: id}, id);
    };
    const extendTo = (id: string) => {
        setFocusState({id, on: true});
        const drop = new Set(between(selected.anchor, selected.recent));
        choose(
            {ids: new Set([...visibleSelected().filter(other => !drop.has(other)), ...between(selected.anchor, id)]), anchor: selected.anchor, recent: id},
            id
        );
    };
    const removeOne = (id: string) => choose({...selected, ids: new Set(visibleSelected().filter(other => other !== id))});
    const clickRow = (row: Row<T>, event: React.MouseEvent) => {
        origin.current = {menu: false};
        if (multiple && (event.metaKey || event.ctrlKey)) {
            if (selected.ids.has(row.id)) removeOne(row.id);
            else addOne(row.id);
        } else if (multiple && event.shiftKey) extendTo(row.id);
        else selectOne(row.id);
    };

    // A controlled single selection: select (and reveal) the row the consumer names, without reporting it back.
    const single = !(multiple && selectedIds);
    React.useEffect(() => {
        if (!single) return;
        if (selection) {
            setSelected({ids: new Set([selection]), anchor: selection, recent: selection});
            scrollTo(selection);
        } else setSelected(noSelection);
        // Only a new `selection` re-applies it.
    }, [single, selection]);
    // A controlled multi-selection: show what the consumer holds, among the rows that are shown. The primary row (the last) is
    // scrolled to; one under a collapsed parent (picked in the viewport) is revealed first and selected once its row exists.
    const primary = React.useRef<string | undefined>(undefined);
    React.useEffect(() => {
        if (single || !selectedIds) return;
        const ids = selectedIds.filter(id => indexOf.has(id)),
            last = ids.at(-1) ?? null;
        setSelected(current =>
            ids.length === current.ids.size && ids.every(id => current.ids.has(id))
                ? current
                : {ids: new Set(ids), anchor: current.anchor && ids.includes(current.anchor) ? current.anchor : last, recent: last}
        );
        const next = selectedIds.at(-1);
        if (next === primary.current) return;
        if (!next || indexOf.has(next)) primary.current = next;
        if (next) scrollTo(next);
    }, [single, selectedIds, indexOf]);

    const categoryOn = !!getCategory && !!multiple && !!selectedIds;
    const selectedSet = React.useMemo(() => new Set(selectedIds), [selectedIds]);
    // A category is chosen by its members, which the consumer holds; the report goes straight to the consumer.
    const report = (ids: readonly string[], from: SelectOrigin) => {
        onSelectIds?.([...ids], from);
        onSelect?.(ids[0] ?? null, from);
    };

    const [menu, setMenu] = React.useState<{id: string; point: Point} | null>(null);
    const hasMenu = (item: T) => !!getMenu && getMenu(item).length > 0;
    const openMenu = (id: string, point: Point) => {
        const row = rowOf(id);
        if (!row || !hasMenu(row.item)) return;
        const members = categoryOn ? getCategory!(row.item) : null;
        if (members && selectedIds) {
            const next = categoryMenuSelection(selectedIds, members);
            if (next !== selectedIds) report(next, {menu: true});
        } else if (!selected.ids.has(id)) {
            origin.current = {menu: true};
            selectOne(id);
            origin.current = {menu: false};
        }
        setMenu({id, point});
    };
    const menuRow = menu ? rowOf(menu.id) : undefined;
    const menuItems = menuRow && getMenu ? getMenu(menuRow.item) : [];
    const closeMenu = () => {
        const id = menu?.id;
        setMenu(null);
        // The menu had no trigger to hand focus back to; the row it was opened on takes it.
        requestAnimationFrame(() => {
            if (id && (document.activeElement === document.body || !document.activeElement))
                host.current?.querySelector<HTMLElement>(`[data-tree-node="${CSS.escape(id)}"]`)?.focus();
        });
    };

    const typed = React.useRef({text: '', timer: undefined as ReturnType<typeof setTimeout> | undefined});
    React.useEffect(() => () => clearTimeout(typed.current.timer), []);
    function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
        // Keys typed into a field inside the tree stay with the field.
        const target = event.target as Element;
        if (target !== event.currentTarget && target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
        const current = rowOf(focus.id),
            at = current ? indexOf.get(current.id)! : -1;
        origin.current = {menu: false};
        if (getMenu && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) {
            const row = current ?? rowOf(selected.recent);
            if (!row) return;
            const box = host.current?.querySelector(`[data-tree-node="${CSS.escape(row.id)}"]`)?.getBoundingClientRect();
            event.preventDefault();
            event.stopPropagation();
            openMenu(row.id, box ? {x: box.left + 24, y: box.bottom} : {x: 0, y: 0});
            return;
        }
        switch (event.key) {
            case 'Tab':
                event.preventDefault();
                focusBeside(event.currentTarget, event.shiftKey ? -1 : 1);
                return;
            case 'ArrowDown':
            case 'ArrowUp': {
                event.preventDefault();
                const next = current ? rows[at + (event.key === 'ArrowDown' ? 1 : -1)] : undefined;
                if (event.key === 'ArrowDown' && event.metaKey) {
                    if (current) selectOne(current.id);
                } else if (!event.shiftKey || !multiple) focusRow(next);
                else if (current && next) {
                    if (selected.ids.has(current.id)) extendTo(next.id);
                    else addOne(next.id);
                }
                return;
            }
            case 'ArrowRight':
                if (current?.internal) {
                    if (current.open) focusRow(rows[at + 1]);
                    else setOpen([current.id], true);
                }
                return;
            case 'ArrowLeft':
                if (!current) return;
                if (current.internal && current.open) setOpen([current.id], false);
                else focusRow(rowOf(current.parent));
                return;
            case 'Home':
            case 'End':
                event.preventDefault();
                focusRow(event.key === 'Home' ? rows[0] : rows.at(-1));
                return;
            case 'PageUp':
            case 'PageDown': {
                event.preventDefault();
                const top = scroller.current?.scrollTop ?? 0,
                    start = Math.floor(top / rowHeight),
                    stop = Math.min(rows.length - 1, Math.floor((top + height - 1) / rowHeight)),
                    page = stop - start,
                    index = Math.max(at, 0);
                if (event.key === 'PageUp') focusRow(rows[index > start ? start : Math.max(start - page, 0)]);
                else focusRow(rows[index < stop ? stop : Math.min(index + page, rows.length - 1)]);
                return;
            }
            case ' ':
                event.preventDefault();
                if (!current) return;
                if (current.internal) setOpen([current.id], !current.open);
                else selectOne(current.id);
                return;
            case '*': {
                if (!current) return;
                const siblings = rows.filter(row => row.parent === current.parent && row.internal).map(row => row.id);
                setOpen(siblings, !current.open);
                scrollTo(current.id);
                return;
            }
        }
        if (event.key === 'a' && (event.metaKey || event.ctrlKey)) {
            if (!multiple) return;
            event.preventDefault();
            const last = rows.at(-1);
            choose({ids: new Set(rows.map(row => row.id)), anchor: rows[0]?.id ?? null, recent: last?.id ?? null});
            if (last) setFocusState({id: last.id, on: true});
            return;
        }
        // Typing a name moves the focus to the first row that starts with what was typed.
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        clearTimeout(typed.current.timer);
        typed.current.text += event.key.toLocaleLowerCase();
        typed.current.timer = setTimeout(() => (typed.current.text = ''), TYPE_AHEAD_RESET);
        focusRow(rows.find(row => getLabel(row.item).toLocaleLowerCase().startsWith(typed.current.text)));
    }

    return (
        <div ref={host} data-slot="tree" className={cn('h-full w-full', className)}>
            <div
                ref={scroller}
                role="tree"
                aria-label={label}
                aria-multiselectable={multiple || undefined}
                tabIndex={0}
                style={{height}}
                className="relative min-h-0 min-w-0 overflow-x-hidden overflow-y-auto outline-none"
                onFocus={event => {
                    if (event.currentTarget.contains(event.relatedTarget)) return;
                    setFocusState(state => ({id: rowOf(state.id)?.id ?? rows[0]?.id ?? null, on: true}));
                }}
                onBlur={event => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setFocusState(state => ({...state, on: false}));
                }}
                onClick={event => {
                    // A click below the last row clears the selection.
                    if (event.target !== event.currentTarget) return;
                    origin.current = {menu: false};
                    choose(noSelection);
                }}
                onKeyDown={onKeyDown}
            >
                <div style={{height: virtual.getTotalSize()}} className="relative w-full">
                    {virtual.getVirtualItems().map(item => {
                        const row = rows[item.index]!;
                        const members = categoryOn ? getCategory!(row.item) : null;
                        return (
                            <TreeRow<T>
                                key={row.id}
                                row={row}
                                top={item.start}
                                height={rowHeight}
                                indent={indent}
                                selected={selected.ids.has(row.id)}
                                categorySelected={!!members?.length && members.every(id => selectedSet.has(id))}
                                focused={focus.on && focus.id === row.id}
                                getLabel={getLabel}
                                getIcon={getIcon}
                                getMeta={getMeta}
                                menu={hasMenu(row.item)}
                                menuLabel={menuLabel}
                                openMenu={openMenu}
                                contextMenu={contextMenu}
                                chooseCategory={
                                    members && selectedIds
                                        ? additive => report(categoryClickSelection(selectedIds, members, additive), {menu: false})
                                        : undefined
                                }
                                dimmed={isDimmed?.(row.item)}
                                onToggle={() => setOpen([row.id], !row.open)}
                                onClick={event => clickRow(row, event)}
                            />
                        );
                    })}
                </div>
            </div>
            {getMenu && (
                <PointMenu
                    open={!!menu && menuItems.length > 0}
                    point={menu?.point ?? null}
                    onOpenChange={open => {
                        if (!open) closeMenu();
                    }}
                >
                    {menuItems.map((item, index) =>
                        item === 'separator' ? (
                            <DropdownMenuSeparator key={'separator-' + index} />
                        ) : (
                            <DropdownMenuItem
                                key={item.id}
                                data-tree-menu-item={item.id}
                                variant={item.danger ? 'danger' : 'default'}
                                disabled={item.disabled}
                                reason={item.reason}
                                reasonDetail={item.reasonDetail}
                                shortcut={item.shortcut ? <Kbd>{item.shortcut}</Kbd> : undefined}
                                onClick={() => item.run()}
                            >
                                {item.icon}
                                <span className="min-w-0 truncate">{item.label}</span>
                            </DropdownMenuItem>
                        )
                    )}
                </PointMenu>
            )}
        </div>
    );
}

export {Tree, useTreeHeight};
export type {TreeMenuItem};
