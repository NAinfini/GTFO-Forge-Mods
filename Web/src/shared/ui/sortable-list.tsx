import * as React from 'react';
import {
    DndContext,
    KeyboardSensor,
    PointerSensor,
    closestCenter,
    useSensor,
    useSensors,
    type Announcements,
    type DragEndEvent,
    type UniqueIdentifier
} from '@dnd-kit/core';
import {SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy} from '@dnd-kit/sortable';
import {CSS} from '@dnd-kit/utilities';
import {GripVertical, Trash2} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {IconButton} from './button.tsx';
import {PropertyGroupTitle} from './property-row.tsx';

// An ordered list whose order means something (objective order, attack abilities, list parameters,
// Rundown levels): every row has a grip, a body and a trash icon (the panel redesign, rule 2 and the list
// rule). Dragging is dnd-kit's — pointer and touch through the grip, and the keyboard: focus the grip,
// Space or Enter picks the row up, the arrow keys move it, Space or Enter drops it, Esc puts it back.
// There are no up / down buttons. An optional fixed first row (「主目标」) sits above and never moves.
// Items that hold several fields take `itemHead`: each row becomes a card whose title line carries the grip, the
// title and summary, any extra icon buttons and the trash icon, with the fields below it.

export interface SortableListProps<T> {
    items: readonly T[];
    /** Stable identity of an item; it survives reordering. */
    getId: (item: T) => string;
    /** How the item is read aloud: the grip, the trash icon and the drag announcements use it. */
    itemLabel: (item: T) => string;
    /** The whole list in its new order, plus where the moved item came from and went to. */
    onReorder: (next: T[], move: {from: number; to: number}) => void;
    /** The row's body between the grip and the trash icon: name, a short value, an inline select. */
    renderItem: (item: T, index: number) => React.ReactNode;
    /** A card title line per item (「第 2 行」 · what it holds, plus icon buttons before the trash icon); the body goes below. */
    itemHead?: (item: T, index: number) => SortableItemHead;
    /** Given, every row ends in a trash icon. */
    onRemove?: (item: T, index: number) => void;
    /** A row that is always first and cannot be moved or removed. */
    fixedFirst?: React.ReactNode;
    /** Accessible name of the list. */
    label: string;
    disabled?: boolean;
    /** Shown instead of the rows when there are none. */
    empty?: React.ReactNode;
    className?: string;
}

export interface SortableItemHead {
    title: React.ReactNode;
    meta?: React.ReactNode;
    actions?: React.ReactNode;
}

const rowClass = 'grid min-h-[34px] min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-control px-1 text-ui text-fg-1';

/** A list reordered by drag (pointer, touch or keyboard) with a trailing trash icon per row. */
export function SortableList<T>({
    items,
    getId,
    itemLabel,
    onReorder,
    renderItem,
    itemHead,
    onRemove,
    fixedFirst,
    label,
    disabled = false,
    empty,
    className
}: SortableListProps<T>) {
    const sensors = useSensors(
        useSensor(PointerSensor, {activationConstraint: {distance: 4}}),
        useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates})
    );
    const ids = React.useMemo(() => items.map(getId), [items, getId]);
    const nameOf = (id: UniqueIdentifier) => {
        const item = items[ids.indexOf(String(id))];
        return item === undefined ? String(id) : itemLabel(item);
    };
    const position = (id: UniqueIdentifier | undefined) => (id === undefined ? 0 : ids.indexOf(String(id)) + 1);
    const announcements: Announcements = {
        onDragStart: ({active}) => t('editorShell.kit.dragPicked', {name: nameOf(active.id), position: position(active.id), count: ids.length}),
        onDragOver: ({active, over}) =>
            over ? t('editorShell.kit.dragOver', {name: nameOf(active.id), position: position(over.id), count: ids.length}) : undefined,
        onDragEnd: ({active, over}) =>
            over ? t('editorShell.kit.dragDropped', {name: nameOf(active.id), position: position(over.id), count: ids.length}) : undefined,
        onDragCancel: ({active}) => t('editorShell.kit.dragCancelled', {name: nameOf(active.id)})
    };
    const end = ({active, over}: DragEndEvent) => {
        if (!over || active.id === over.id) return;
        const from = ids.indexOf(String(active.id)),
            to = ids.indexOf(String(over.id));
        if (from < 0 || to < 0) return;
        onReorder(arrayMove([...items], from, to), {from, to});
    };
    return (
        <div data-slot="sortable-list" role="list" aria-label={label} className={cn('grid min-w-0 gap-0.5', className)}>
            {fixedFirst != null && (
                <div role="listitem" data-slot="sortable-list-fixed" className={cn(rowClass, 'text-fg-3')}>
                    <span aria-hidden="true" className="size-6" />
                    <div className="min-w-0">{fixedFirst}</div>
                    <span aria-hidden="true" />
                </div>
            )}
            {items.length === 0 && empty}
            <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={end}
                accessibility={{announcements, screenReaderInstructions: {draggable: t('editorShell.kit.dragInstructions')}}}
            >
                <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={disabled}>
                    {items.map((item, index) => (
                        <SortableRow
                            key={ids[index]}
                            id={ids[index]!}
                            name={itemLabel(item)}
                            disabled={disabled}
                            head={itemHead?.(item, index)}
                            onRemove={onRemove && (() => onRemove(item, index))}
                        >
                            {renderItem(item, index)}
                        </SortableRow>
                    ))}
                </SortableContext>
            </DndContext>
        </div>
    );
}

function SortableRow({
    id,
    name,
    disabled,
    head,
    onRemove,
    children
}: {
    id: string;
    name: string;
    disabled: boolean;
    head?: SortableItemHead;
    onRemove?: () => void;
    children: React.ReactNode;
}) {
    const {attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging} = useSortable({id, disabled});
    const grip = (
        <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            data-slot="sortable-list-handle"
            aria-label={t('editorShell.kit.reorder', {name})}
            disabled={disabled}
            className="flex size-6 cursor-grab touch-none items-center justify-center rounded-key text-fg-4 outline-none hover:bg-hover hover:text-fg-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent active:cursor-grabbing disabled:cursor-default disabled:opacity-45 pointer-coarse:size-touch"
        >
            <GripVertical aria-hidden="true" className="size-4" />
        </button>
    );
    const trash = onRemove ? (
        <IconButton
            variant="destructive-ghost"
            size="icon-xs"
            label={t('editorShell.kit.removeItem', {name})}
            icon={<Trash2 />}
            disabled={disabled}
            onClick={onRemove}
        />
    ) : null;
    const style = {transform: CSS.Translate.toString(transform), transition},
        lifted = isDragging && 'relative z-[1] bg-hover shadow-e2 outline-1 outline-dashed outline-line-strong';
    if (head)
        return (
            <div
                ref={setNodeRef}
                role="listitem"
                data-slot="sortable-list-row"
                data-card=""
                data-dragging={isDragging || undefined}
                style={style}
                className={cn('grid min-w-0 rounded-control border border-line bg-stage/60 px-1 pb-1 text-ui text-fg-1', lifted)}
            >
                <div className="flex min-h-row min-w-0 items-center gap-1.5">
                    {grip}
                    <PropertyGroupTitle title={head.title} meta={head.meta} className="flex-1" />
                    {(head.actions != null || trash) && (
                        <span className="ml-auto flex shrink-0 items-center gap-0.5">
                            {head.actions}
                            {trash}
                        </span>
                    )}
                </div>
                <div className="min-w-0 pr-1 pl-7.5">{children}</div>
            </div>
        );
    return (
        <div
            ref={setNodeRef}
            role="listitem"
            data-slot="sortable-list-row"
            data-dragging={isDragging || undefined}
            style={style}
            className={cn(rowClass, 'bg-transparent', lifted)}
        >
            {grip}
            <div className="min-w-0">{children}</div>
            {trash ?? <span aria-hidden="true" />}
        </div>
    );
}
