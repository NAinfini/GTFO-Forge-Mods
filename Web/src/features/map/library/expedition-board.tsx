// Rundown「关卡」页：原版 A–E 每个层级一条泳道，每关一张卡片（或对齐的列表一行）。唯一存储的位置是关卡数组在层级内的顺序，
// 读写都走 map-rundown 的帮助函数（positionExpedition），这里不另存一份顺序。拖卡片换顺序或换层级；卡片的 ⋯ 和右键是
// 同一份菜单定义（`menu`）。编号按层级和顺序自动生成，只显示在卡片角上，不进名字。
import {useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode} from 'react';
import {Ellipsis, LayoutGrid, Layers, Pencil, Plus, Skull, Trash2} from 'lucide-react';
import {expeditionTiers, groupExpeditionsByTier} from '../../../forge/map/map-rundown.ts';
import type {MapExpedition, MapRundown} from '../../../forge/map/map-document.ts';
import type {NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {enemyRangeText, levelsEnemyTotal} from '../review/map-balance.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuTrigger,
    DefinedMenu,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
    type MenuDefinition
} from '../../../shared/ui/menu.tsx';
import {CommitField} from './commit-field.tsx';
import {LevelPlan, levelLayers} from './level-plan.tsx';

const MOVE_TYPE = 'application/x-forge-level';
/** 一关现在的状态：还在检查、刚开始（只有电梯）、有问题、可以导出。 */
export type LevelStatus = {kind: 'checking'} | {kind: 'fresh'; missing: number} | {kind: 'problems'; count: number; first: string} | {kind: 'ready'};
type Text = (key: string, params?: Record<string, string | number>) => string;

export interface ExpeditionBoardProps {
    rundown: Pick<MapRundown, 'expeditions' | 'tiers'>;
    templates: readonly NativeRoomTemplate[];
    /** 原版数据：敌人只数读区域平衡账本要用；还没读到时为 null，只数写「—」。 */
    data: NativeGameData | null;
    view: 'cards' | 'list';
    status: (id: string) => LevelStatus;
    text: Text;
    move: (id: string, tier: string, position: number, control: string) => void;
    open: (id: string) => void;
    rename: (id: string, name: string) => boolean;
    /** 一关的菜单：卡片的 ⋯ 和右键用同一份。`startRename` 让卡片进入就地改名。 */
    menu: (id: string, startRename: () => void) => MenuDefinition;
    addToTier: (tier: string) => void;
    removeTier: (tier: string) => void;
    /** 挪动之后焦点回到哪一关。 */
    focus: {id: string; control: string} | null;
}

/** 卡片在一行里换行排列：指针落在哪张卡片中线之前，就插在哪张之前（1 基，拖动的那张不算）。 */
function cardDropPosition(
    cards: readonly {id: string; rect: {left: number; top: number; width: number; height: number}}[],
    draggingId: string,
    x: number,
    y: number
): number {
    let position = 1;
    for (const {id, rect} of cards) {
        if (id === draggingId) continue;
        const before = rect.top + rect.height < y || (y >= rect.top && rect.left + rect.width / 2 < x);
        if (!before) break;
        position++;
    }
    return position;
}

/** 关卡卡片与列表的规模；敌人只数读区域平衡账本（与地图区卡片同一来源），读不出来写「—」。 */
export const levelCounts = (entry: MapExpedition, data: NativeGameData | null) => ({
    zones: entry.project.zones.length,
    rooms: entry.project.rooms.length,
    enemies: enemyRangeText(levelsEnemyTotal([entry.project], data))
});
const tierVar = (tier: string) => `var(--ui-tier-${expeditionTiers.indexOf(tier) + 1})`;
const layerKeys = ['main', 'secondary', 'overload'] as const;

function LayerChips({layers, text, className}: {layers: readonly number[]; text: Text; className?: string}) {
    return (
        <span className={cn('flex items-center gap-1', className)}>
            {layers.map(layer => (
                <SimpleTooltip key={layer} label={text('levelBoard.layer.' + layerKeys[layer])}>
                    <span
                        style={{'--layer': `var(--ui-z-${layerKeys[layer]})`} as React.CSSProperties}
                        className="grid size-[22px] place-items-center rounded-full border border-(--layer)/60 bg-[color-mix(in_oklab,var(--layer)_22%,var(--ui-bg-stage))] text-[11px] font-semibold leading-none text-(--layer)"
                    >
                        {text('levelBoard.layerShort.' + layerKeys[layer])}
                    </span>
                </SimpleTooltip>
            ))}
        </span>
    );
}

function StatusLine({status, text}: {status: LevelStatus; text: Text}) {
    const badge = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-ui-sm font-medium';
    switch (status.kind) {
        case 'checking':
            return (
                <span className={cn(badge, 'bg-raised text-fg-3')} data-level-status="checking">
                    {text('levelBoard.status.checking')}
                </span>
            );
        case 'fresh':
            return (
                <span className={cn(badge, 'bg-warn-soft text-warn')} data-level-status="fresh">
                    {text('levelBoard.status.fresh', {count: status.missing})}
                </span>
            );
        case 'ready':
            return (
                <span className={cn(badge, 'bg-ok-soft text-ok-ink')} data-level-status="ready">
                    {text('levelBoard.status.ready')}
                </span>
            );
        case 'problems':
            return (
                <span className="flex min-w-0 items-center gap-2" data-level-status="problems">
                    <span className={cn(badge, 'bg-danger-soft text-danger-ink')}>{text('levelBoard.status.problems', {count: status.count})}</span>
                    <SimpleTooltip label={status.first}>
                        <span className="min-w-0 truncate text-ui-sm text-fg-3">{status.first}</span>
                    </SimpleTooltip>
                </span>
            );
    }
}

function LevelMenuButton({menu, label}: {menu: MenuDefinition; label: string}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<IconButton size="icon-sm" variant="ghost" label={label} icon={<Ellipsis />} data-level-menu="" />} />
            <DropdownMenuContent align="end">
                <DefinedMenu menu={menu} />
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** 名字：平时是文字，悬停出铅笔；点铅笔、F2 或菜单「改名」时就地变成输入框，回车或失焦写入，Esc 放弃。 */
function LevelName({
    entry,
    editing,
    setEditing,
    rename,
    text,
    className
}: {
    entry: MapExpedition;
    editing: boolean;
    setEditing: (on: boolean) => void;
    rename: (id: string, name: string) => boolean;
    text: Text;
    className?: string;
}) {
    const box = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (editing) box.current?.querySelector('input')?.select();
    }, [editing]);
    if (editing)
        return (
            <span
                ref={box}
                className={cn('block min-w-0', className)}
                onKeyDown={event => {
                    event.stopPropagation();
                    if (event.key === 'Escape' || event.key === 'Enter') setTimeout(() => setEditing(false), 0);
                }}
                onBlur={() => setEditing(false)}
                onClick={event => event.stopPropagation()}
            >
                <CommitField
                    inline
                    label={text('projectName')}
                    value={entry.project.name}
                    required
                    onCommit={value => rename(entry.id, value)}
                    className="w-full min-w-0"
                />
            </span>
        );
    return (
        <span className={cn('group/name flex min-w-0 items-center gap-1', className)}>
            <span className="min-w-0 truncate" data-level-name="">
                {entry.project.name}
            </span>
            <IconButton
                size="icon-xs"
                variant="ghost"
                label={text('levelBoard.rename')}
                icon={<Pencil />}
                data-level-rename=""
                className="shrink-0 opacity-0 transition-opacity group-hover/name:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                onClick={event => {
                    event.stopPropagation();
                    setEditing(true);
                }}
            />
        </span>
    );
}

export function ExpeditionBoard({rundown, templates, data, view, status, text, move, open, rename, menu, addToTier, removeTier, focus}: ExpeditionBoardProps) {
    const [dragging, setDragging] = useState<string | null>(null);
    const [drop, setDrop] = useState<{tier: string; index: number} | null>(null);
    const [editing, setEditing] = useState<string | null>(null);
    const cards = useRef(new Map<string, HTMLElement>());
    const groups = groupExpeditionsByTier(rundown);
    // 还没有任何层级时也画出层级 A：在那里新建第一关。
    const lanes = groups.length ? groups : [{tier: 'A', entries: []}];
    useEffect(() => {
        if (focus) cards.current.get(focus.id)?.focus();
    }, [focus]);
    const clear = () => {
        setDragging(null);
        setDrop(null);
    };
    const measured = (ids: readonly string[]) =>
        ids.flatMap(id => {
            const node = cards.current.get(id);
            return node ? [{id, rect: node.getBoundingClientRect()}] : [];
        });
    const keys = (event: KeyboardEvent, entry: MapExpedition, tier: string, index: number, count: number, startRename: () => void) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            open(entry.id);
            return;
        }
        if (event.key === 'F2') {
            event.preventDefault();
            startRename();
            return;
        }
        if (!event.altKey) return;
        // Alt+← / → 在层级里挪一位，Alt+↑ / ↓ 换到上一个或下一个层级的末尾。
        const at = expeditionTiers.indexOf(tier);
        if (event.key === 'ArrowLeft' && index > 0) {
            event.preventDefault();
            move(entry.id, tier, index, 'card');
        } else if (event.key === 'ArrowRight' && index < count - 1) {
            event.preventDefault();
            move(entry.id, tier, index + 2, 'card');
        } else if ((event.key === 'ArrowUp' && at > 0) || (event.key === 'ArrowDown' && at < expeditionTiers.length - 1)) {
            event.preventDefault();
            const next = expeditionTiers[at + (event.key === 'ArrowUp' ? -1 : 1)]!;
            move(entry.id, next, (groups.find(row => row.tier === next)?.entries.length ?? 0) + 1, 'card');
        }
    };
    const dropHandlers = (tier: string, ids: readonly string[]) => ({
        onDragOver: (event: DragEvent<HTMLElement>) => {
            if (!dragging) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            // The drop position skips the dragged card; the line is drawn among all cards of the row, the dragged one included.
            const skipped = cardDropPosition(measured(ids), dragging, event.clientX, event.clientY) - 1,
                from = ids.indexOf(dragging),
                index = from >= 0 && skipped >= from ? skipped + 1 : skipped;
            setDrop(current => (current?.tier === tier && current.index === index ? current : {tier, index}));
        },
        onDrop: (event: DragEvent<HTMLElement>) => {
            if (!dragging) return;
            event.preventDefault();
            const id = dragging,
                position = cardDropPosition(measured(ids), id, event.clientX, event.clientY);
            clear();
            move(id, tier, position, 'tier:' + tier);
        }
    });
    const dropLine = (
        <span
            key="drop-line"
            data-drop-line=""
            aria-hidden="true"
            className="w-1 shrink-0 self-stretch rounded-full bg-accent shadow-[0_0_0_3px_var(--ui-accent-soft)]"
        />
    );

    if (view === 'list')
        return (
            <ListView
                lanes={lanes}
                templates={templates}
                data={data}
                status={status}
                text={text}
                open={open}
                rename={rename}
                menu={menu}
                editing={editing}
                setEditing={setEditing}
                cards={cards}
                keys={keys}
            />
        );

    return (
        <div className="grid min-w-0 gap-3" data-level-board="cards">
            {lanes.map(({tier, entries}) => {
                const ids = entries.map(({entry}) => entry.id),
                    line = drop?.tier === tier ? drop.index : null,
                    items: ReactNode[] = [];
                entries.forEach(({entry, slot}, index) => {
                    if (line === index) items.push(dropLine);
                    const counts = levelCounts(entry, data),
                        startRename = () => setEditing(entry.id),
                        definition = menu(entry.id, startRename);
                    items.push(
                        <ContextMenu key={entry.id}>
                            <ContextMenuTrigger
                                render={<article />}
                                tabIndex={0}
                                data-level-card={entry.id}
                                data-location-key={entry.id}
                                aria-label={slot + ' ' + entry.project.name}
                                ref={(node: HTMLElement | null) => {
                                    if (node) cards.current.set(entry.id, node);
                                    else cards.current.delete(entry.id);
                                }}
                                draggable={editing !== entry.id}
                                onDragStart={(event: DragEvent<HTMLElement>) => {
                                    setDragging(entry.id);
                                    event.dataTransfer?.setData(MOVE_TYPE, entry.id);
                                    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                                }}
                                onDragEnd={clear}
                                onDoubleClick={() => open(entry.id)}
                                onKeyDown={(event: KeyboardEvent) => keys(event, entry, tier, index, entries.length, startRename)}
                                className={cn(
                                    'group/card relative flex w-[236px] shrink-0 cursor-grab flex-col overflow-hidden rounded-overlay border border-line bg-panel text-left outline-none transition-[border-color,box-shadow,opacity] duration-150 select-none',
                                    'hover:border-line-strong hover:shadow-e2 focus-visible:border-accent focus-visible:shadow-[0_0_0_2px_var(--ui-accent-soft)] active:cursor-grabbing max-sm:w-full',
                                    dragging === entry.id && 'opacity-40'
                                )}
                            >
                                <div className="relative h-[132px]">
                                    <LevelPlan project={entry.project} templates={templates} className="absolute inset-0" />
                                    <span
                                        aria-hidden="true"
                                        className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-panel via-panel/70 to-transparent"
                                    />
                                    <span
                                        className="absolute top-2.5 left-2.5 rounded-key px-1.5 py-0.5 font-mono text-ui-sm font-bold text-[var(--ui-bg-page)]"
                                        style={{background: tierVar(tier)}}
                                        data-level-code=""
                                    >
                                        {slot}
                                    </span>
                                    <LayerChips layers={levelLayers(entry.project)} text={text} className="absolute top-2.5 right-2.5" />
                                    <button
                                        type="button"
                                        tabIndex={-1}
                                        onClick={() => open(entry.id)}
                                        className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-line-strong bg-menu/90 px-3 py-1 text-ui-sm font-medium text-fg-1 opacity-0 shadow-e2 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100"
                                    >
                                        {text('levelBoard.open')}
                                    </button>
                                    <LevelName
                                        entry={entry}
                                        editing={editing === entry.id}
                                        setEditing={on => setEditing(on ? entry.id : null)}
                                        rename={rename}
                                        text={text}
                                        className="absolute inset-x-3 bottom-2 text-ui font-semibold text-fg-1 [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]"
                                    />
                                </div>
                                <div className="grid gap-2 px-3 pt-2 pb-2.5">
                                    <span className="flex items-center gap-3 text-ui-sm whitespace-nowrap text-fg-2 tabular-nums">
                                        <SimpleTooltip label={text('zones')}>
                                            <span className="flex items-center gap-1">
                                                <Layers className="size-3.5 text-fg-3" />
                                                {text('levelBoard.zones', {count: counts.zones})}
                                            </span>
                                        </SimpleTooltip>
                                        <SimpleTooltip label={text('rooms')}>
                                            <span className="flex items-center gap-1">
                                                <LayoutGrid className="size-3.5 text-fg-3" />
                                                {text('levelBoard.rooms', {count: counts.rooms})}
                                            </span>
                                        </SimpleTooltip>
                                        <SimpleTooltip label={text('levelModal.enemies')}>
                                            <span className="flex items-center gap-1">
                                                <Skull className="size-3.5 text-fg-3" />
                                                {text('levelBoard.enemies', {count: counts.enemies})}
                                            </span>
                                        </SimpleTooltip>
                                    </span>
                                    <span className="flex min-w-0 items-center gap-2">
                                        <span className="min-w-0 flex-1">
                                            <StatusLine status={status(entry.id)} text={text} />
                                        </span>
                                        <LevelMenuButton menu={definition} label={text('levelTable.actions')} />
                                    </span>
                                </div>
                                {entry.publicationId && (
                                    <a
                                        className="absolute right-3 bottom-[68px] text-label text-accent-ink underline-offset-4 hover:underline"
                                        href={'/community#publication-' + encodeURIComponent(entry.publicationId)}
                                        onClick={event => event.stopPropagation()}
                                    >
                                        {text('communitySource')}
                                    </a>
                                )}
                            </ContextMenuTrigger>
                            <ContextMenuContent>
                                <DefinedMenu menu={definition} />
                            </ContextMenuContent>
                        </ContextMenu>
                    );
                });
                if (line !== null && line >= entries.length) items.push(dropLine);
                const next = tier + (entries.length + 1);
                return (
                    <section
                        key={tier}
                        data-tier={tier}
                        aria-label={text('tierLabel', {tier})}
                        style={{'--tier': tierVar(tier)} as React.CSSProperties}
                        className="grid min-w-0 grid-cols-[104px_minmax(0,1fr)] gap-4 border-b border-line pb-3 last:border-b-0 max-sm:grid-cols-1 max-sm:gap-2"
                    >
                        <header className="relative flex flex-col items-center overflow-hidden rounded-overlay border border-line bg-[linear-gradient(180deg,color-mix(in_oklab,var(--tier)_14%,var(--ui-bg-panel)),var(--ui-bg-panel))] px-2 pt-3 pb-4 max-sm:flex-row max-sm:gap-3 max-sm:py-2">
                            <span className="text-[44px] leading-none font-bold text-(--tier) max-sm:text-[28px]" aria-hidden="true">
                                {tier}
                            </span>
                            <span className="mt-2 text-ui-sm text-fg-3 max-sm:mt-0">
                                {entries.length ? text('tierCount', {count: entries.length}) : text('levelBoard.tierEmpty')}
                            </span>
                            <span aria-hidden="true" className="absolute inset-x-5 bottom-2 h-0.5 rounded-full bg-(--tier)/50 max-sm:hidden" />
                        </header>
                        {entries.length ? (
                            <div
                                className={cn('flex min-w-0 flex-wrap content-start gap-4 rounded-overlay p-0.5', drop?.tier === tier && 'bg-accent-soft/40')}
                                {...dropHandlers(tier, ids)}
                                onDragLeave={event => {
                                    if (!event.currentTarget.contains(event.relatedTarget as Node))
                                        setDrop(current => (current?.tier === tier ? null : current));
                                }}
                            >
                                {items}
                                <button
                                    type="button"
                                    data-add-level={tier}
                                    onClick={() => addToTier(tier)}
                                    className="group/add grid min-h-[236px] w-[236px] shrink-0 place-content-center justify-items-center gap-2 rounded-overlay border border-dashed border-(--tier)/45 bg-[color-mix(in_oklab,var(--tier)_5%,transparent)] p-4 text-center transition-colors hover:border-(--tier) hover:bg-[color-mix(in_oklab,var(--tier)_10%,transparent)] max-sm:min-h-24 max-sm:w-full"
                                >
                                    <span className="grid size-10 place-items-center rounded-full bg-[color-mix(in_oklab,var(--tier)_22%,transparent)] text-(--tier)">
                                        <Plus className="size-5" />
                                    </span>
                                    <span className="text-ui font-medium text-fg-1">{text('levelBoard.addInTier', {tier})}</span>
                                    <span className="text-ui-sm text-fg-3">{text('levelBoard.codeWillBe', {code: next})}</span>
                                </button>
                            </div>
                        ) : (
                            <div
                                {...dropHandlers(tier, ids)}
                                onDragLeave={() => setDrop(current => (current?.tier === tier ? null : current))}
                                className={cn(
                                    'flex min-h-24 min-w-0 flex-wrap items-center gap-4 rounded-overlay border border-dashed border-line-strong px-5 py-4',
                                    drop?.tier === tier && 'border-accent bg-accent-soft'
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    className="grid size-12 place-items-center rounded-control border border-dashed border-(--tier) text-(--tier)"
                                >
                                    <Plus className="size-6" />
                                </span>
                                <span className="grid min-w-0 flex-1 gap-0.5">
                                    <span className="text-ui font-semibold text-fg-1">{text('levelBoard.emptyTierTitle')}</span>
                                    <span className="text-ui-sm text-fg-3">{text('levelBoard.emptyTierHelp', {tier})}</span>
                                </span>
                                <Button size="sm" variant="secondary" data-add-level={tier} onClick={() => addToTier(tier)}>
                                    <Plus />
                                    {text('levelBoard.addInTierShort', {tier})}
                                </Button>
                                {groups.some(row => row.tier === tier) && (
                                    <Button size="sm" variant="destructive-ghost" onClick={() => removeTier(tier)}>
                                        <Trash2 />
                                        {text('deleteTier')}
                                    </Button>
                                )}
                            </div>
                        )}
                    </section>
                );
            })}
        </div>
    );
}

/** 列表视图：给关卡多的作者对比用。一张表，列在所有行之间对齐；层级是组标题行。 */
const LIST_GRID =
    'grid grid-cols-[3.25rem_minmax(12rem,1.6fr)_7rem_4.5rem_4.5rem_4.5rem_minmax(11rem,1.4fr)_2.25rem] items-center gap-x-3 max-lg:grid-cols-[3.25rem_minmax(10rem,1fr)_minmax(9rem,1fr)_2.25rem]';
const WIDE = 'max-lg:hidden';
function ListView({
    lanes,
    templates,
    data,
    status,
    text,
    open,
    rename,
    menu,
    editing,
    setEditing,
    cards,
    keys
}: {
    lanes: ReturnType<typeof groupExpeditionsByTier>;
    templates: readonly NativeRoomTemplate[];
    data: NativeGameData | null;
    status: (id: string) => LevelStatus;
    text: Text;
    open: (id: string) => void;
    rename: (id: string, name: string) => boolean;
    menu: ExpeditionBoardProps['menu'];
    editing: string | null;
    setEditing: (id: string | null) => void;
    cards: React.RefObject<Map<string, HTMLElement>>;
    keys: (event: KeyboardEvent, entry: MapExpedition, tier: string, index: number, count: number, startRename: () => void) => void;
}) {
    return (
        <div
            role="table"
            aria-label={text('expeditionsTab')}
            data-level-board="list"
            className="min-w-0 overflow-hidden rounded-overlay border border-line bg-panel"
        >
            <div role="row" className={cn(LIST_GRID, 'border-b border-line bg-raised px-3 py-2 text-ui-sm text-fg-3')}>
                <span role="columnheader">{text('levelTable.code')}</span>
                <span role="columnheader">{text('projectName')}</span>
                <span role="columnheader" className={WIDE}>
                    {text('levelModal.layers')}
                </span>
                <span role="columnheader" className={cn(WIDE, 'text-right')}>
                    {text('zones')}
                </span>
                <span role="columnheader" className={cn(WIDE, 'text-right')}>
                    {text('rooms')}
                </span>
                <span role="columnheader" className={cn(WIDE, 'text-right')}>
                    {text('levelModal.enemies')}
                </span>
                <span role="columnheader">{text('levelBoard.statusColumn')}</span>
                <span role="columnheader" />
            </div>
            {lanes.map(({tier, entries}) => (
                <div key={tier} role="rowgroup" data-tier={tier}>
                    <div
                        role="row"
                        className="flex items-center gap-2 border-b border-line bg-stage px-3 py-1.5 text-ui-sm"
                        style={{'--tier': tierVar(tier)} as React.CSSProperties}
                    >
                        <span role="rowheader" className="text-ui font-bold text-(--tier)">
                            {text('tierLabel', {tier})}
                        </span>
                        <span className="text-fg-3">{entries.length ? text('tierCount', {count: entries.length}) : text('levelBoard.tierEmpty')}</span>
                    </div>
                    {entries.map(({entry, slot}, index) => {
                        const counts = levelCounts(entry, data),
                            startRename = () => setEditing(entry.id),
                            definition = menu(entry.id, startRename);
                        return (
                            <ContextMenu key={entry.id}>
                                <ContextMenuTrigger
                                    render={<div />}
                                    role="row"
                                    tabIndex={0}
                                    data-level-row={entry.id}
                                    data-location-key={entry.id}
                                    ref={(node: HTMLElement | null) => {
                                        if (node) cards.current.set(entry.id, node);
                                        else cards.current.delete(entry.id);
                                    }}
                                    onDoubleClick={() => open(entry.id)}
                                    onKeyDown={(event: KeyboardEvent) => keys(event, entry, tier, index, entries.length, startRename)}
                                    className={cn(
                                        LIST_GRID,
                                        'min-h-14 border-b border-line px-3 py-1.5 outline-none last:border-b-0 hover:bg-hover focus-visible:bg-hover focus-visible:shadow-[inset_3px_0_0_var(--ui-accent)]'
                                    )}
                                >
                                    <span role="cell" className="font-mono text-ui font-bold" style={{color: tierVar(tier)}} data-level-code="">
                                        {slot}
                                    </span>
                                    <span role="cell" className="flex min-w-0 items-center gap-3">
                                        <LevelPlan
                                            project={entry.project}
                                            templates={templates}
                                            className="h-10 w-16 shrink-0 rounded-key border border-line"
                                        />
                                        <LevelName
                                            entry={entry}
                                            editing={editing === entry.id}
                                            setEditing={on => setEditing(on ? entry.id : null)}
                                            rename={rename}
                                            text={text}
                                            className="min-w-0 flex-1 text-ui text-fg-1"
                                        />
                                    </span>
                                    <span role="cell" className={WIDE}>
                                        <LayerChips layers={levelLayers(entry.project)} text={text} />
                                    </span>
                                    <span role="cell" className={cn(WIDE, 'text-right tabular-nums text-fg-2')}>
                                        {counts.zones}
                                    </span>
                                    <span role="cell" className={cn(WIDE, 'text-right tabular-nums text-fg-2')}>
                                        {counts.rooms}
                                    </span>
                                    <span role="cell" className={cn(WIDE, 'text-right tabular-nums text-fg-2')}>
                                        {counts.enemies}
                                    </span>
                                    <span role="cell" className="min-w-0">
                                        <StatusLine status={status(entry.id)} text={text} />
                                    </span>
                                    <span role="cell">
                                        <LevelMenuButton menu={definition} label={text('levelTable.actions')} />
                                    </span>
                                </ContextMenuTrigger>
                                <ContextMenuContent>
                                    <DefinedMenu menu={definition} />
                                </ContextMenuContent>
                            </ContextMenu>
                        );
                    })}
                </div>
            ))}
        </div>
    );
}
