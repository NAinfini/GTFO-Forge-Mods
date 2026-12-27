import * as React from 'react';
import {RotateCcw} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {propertyValueText} from '../../forge/property-value.ts';
import {IconButton} from './button.tsx';
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from './collapsible.tsx';
import {FieldHelp} from './field-help.tsx';

// One property of an object in a side panel or a field browser (the panel redesign, rule 3): the label on
// the left, the control on the right at about 46% (never under 112px), one item per row. A row under
// 216px wide — a panel under 240px — stacks the label above the control. The control renders bare: the
// shared NumberField, XYZField, SelectField, Switch and Input take `inline` and then borrow the row's id
// and label instead of drawing their own, and a number field's label is the row's label, so dragging
// the label sideways scrubs the value.
//
// The "changed" mark is optional and only for objects that have a vanilla baseline (weapons, enemies,
// rooms, Rundown player values): the accent bar at the row's left edge, and a restore icon while the row
// is hovered or focused. The restore icon floats at a fixed spot at the end of the label cell and takes no
// width, so changing a value never moves or rewraps the label. The vanilla value is named by the restore
// icon (「恢复原版：…（改回 …）」); there is no text mark, no extra line and no row tint. Nothing explains a field under its row: the explanation is the ⓘ beside the label.
//
// A PropertyGroup holds the rows of one item of a list (scan 2 of a door, one point of a route, a switch and the
// fields that hang on it): a titled card whose rows are indented under a coloured rule. Every row inside it puts
// its control in one shared column, whatever its `width`, so the controls of one item line up.

/** Inside a PropertyGroup: how far (px) the rows sit inside the outermost group from its left (`indent`) and right
 *  (`inset`) edge. Both are also written as `--property-indent` and `--property-inset`: rows size their control column
 *  from them so that controls of nested groups start at one x, and a page that gives labels a fixed width (the map
 *  editor's dialogs) takes the indent off its label column. Null outside any group. */
const PropertyAligned = React.createContext<{indent: number; inset: number} | null>(null);
/** A group's border plus side padding, and its rule plus the rows' padding. */
const groupFrameInset = 13,
    groupRowsInset = 14;
const alignedVars = (at: {indent: number; inset: number}) =>
    ({'--property-indent': at.indent + 'px', '--property-inset': at.inset + 'px'}) as React.CSSProperties;

interface PropertyControlContext {
    /** The id the control puts on its focusable element; the row's `<label>` points at it. */
    id: string;
    /** Space-separated ids that name the control (the row label, plus a cell label inside a pair). */
    labelledBy: string;
    /** Where a number field portals its scrub area: the row's label cell. Null for cells of a pair. */
    scrubSlot: HTMLElement | null;
}
const PropertyControl = React.createContext<PropertyControlContext | null>(null);

/** What an `inline` control inside a PropertyRow uses for its id, its name and its scrub area. */
export function usePropertyControl(): PropertyControlContext | null {
    return React.useContext(PropertyControl);
}

export interface PropertyRowProps extends Omit<React.ComponentProps<'div'>, 'children'> {
    label: React.ReactNode;
    /** The ⓘ beside the label: the only place a property explains itself. A string, or a `HelpBody`. */
    help?: React.ReactNode;
    /** The control, rendered `inline`, or a PropertyText for a read-only fact. */
    children: React.ReactNode;
    /** `wide` gives the control about 62% of the row (x · y · z vectors, long read-only values) and stacks
     *  the row below 272px; `stacked` always puts the control on its own line under the label (three-way segmented choices). */
    width?: 'default' | 'wide' | 'stacked';
    /** Only where a vanilla baseline exists: the value differs from it. */
    changed?: boolean;
    /** The vanilla value or a formatted choice label, named by the restore icon; native data is formatted at this boundary. */
    original?: unknown;
    /** Puts the vanilla value back; the icon shows on hover and focus while `changed`, without taking label width. */
    onRestore?: () => void;
    /** Accessible name of the restore icon; defaults to 「恢复原版」. */
    restoreLabel?: string;
    /** Disables the restore icon, e.g. while the object is locked. */
    restoreDisabled?: boolean;
}

/** A label-left, control-right property row. Spread `editorField(id)` onto it for problem locate. */
export function PropertyRow({
    label,
    help,
    children,
    width = 'default',
    changed = false,
    original,
    onRestore,
    restoreLabel,
    restoreDisabled = false,
    className,
    ...props
}: PropertyRowProps) {
    const originalValue = changed && original != null ? propertyValueNode(original) : null;
    const restoreName = restoreLabel ?? t('common.action.restore');
    const id = React.useId(),
        labelId = id + '-label';
    const [scrubSlot, setScrubSlot] = React.useState<HTMLElement | null>(null);
    const context = React.useMemo<PropertyControlContext>(() => ({id, labelledBy: labelId, scrubSlot}), [id, labelId, scrubSlot]);
    const aligned = React.useContext(PropertyAligned) !== null;
    return (
        <div
            data-slot="property-row"
            data-width={width}
            data-changed={changed || undefined}
            className={cn(
                'group/property @container/property relative min-w-0 data-changed:before:pointer-events-none data-changed:before:absolute data-changed:before:inset-y-0.5 data-changed:before:-left-3 data-changed:before:w-0.5 data-changed:before:bg-accent',
                className
            )}
            {...props}
        >
            <div
                className={cn(
                    'grid min-h-row items-center gap-x-2 gap-y-1 @max-[216px]/property:grid-cols-1',
                    // A wide row stacks earlier: below 272px its three cells and its label no longer both fit.
                    width === 'stacked'
                        ? 'grid-cols-1'
                        : aligned
                          ? // In a group every row, wide or not, starts its control at the middle of the outermost group:
                            // half its own width, corrected by how much deeper it sits on the left than on the right.
                            'grid-cols-[minmax(0,1fr)_minmax(112px,calc(50%_+_(var(--property-indent)_-_var(--property-inset))_/_2))]'
                          : width === 'wide'
                            ? 'grid-cols-[minmax(0,1fr)_minmax(9rem,62%)] @max-[300px]/property:grid-cols-1'
                            : 'grid-cols-[minmax(0,1fr)_minmax(112px,46%)]'
                )}
            >
                {/* Label and ⓘ. The restore icon floats in a fixed spot at the right end of this cell and shows only on
                hover or focus: it takes no width, so the label wraps the same way changed or not. */}
                <div data-slot="property-row-label" className="relative flex min-w-0 items-center gap-1">
                    <label id={labelId} htmlFor={id} className="min-w-0 whitespace-normal [overflow-wrap:anywhere] text-ui text-fg-2">
                        {label}
                    </label>
                    {help != null && help !== '' && (
                        <span className="relative z-[2] flex shrink-0">
                            <FieldHelp text={help} />
                        </span>
                    )}
                    {changed && onRestore && (
                        <span
                            data-slot="property-row-restore-slot"
                            className="absolute top-1/2 right-0 z-[2] flex -translate-y-1/2 opacity-0 transition-opacity duration-(--ui-dur-fast) group-hover/property:opacity-100 group-focus-within/property:opacity-100 pointer-coarse:opacity-100"
                        >
                            <IconButton
                                size="icon-xs"
                                data-slot="property-row-restore"
                                label={
                                    typeof originalValue === 'string' || typeof originalValue === 'number'
                                        ? t('common.action.restoreValue', {label: restoreName, value: String(originalValue)})
                                        : restoreName
                                }
                                icon={<RotateCcw />}
                                disabled={restoreDisabled}
                                onClick={onRestore}
                            />
                        </span>
                    )}
                    {/* A number field portals its scrub area here, over the label text but under ⓘ and restore. */}
                    <span ref={setScrubSlot} data-slot="property-row-scrub" className="pointer-events-none absolute inset-0 z-[1]" />
                </div>
                {/* `relative` puts the control above the label cell (itself positioned, for the restore icon and scrub area): a
                control wider than its column (a segmented choice) reaches into the label cell, and without it the transparent
                label cell took every click on that part of the control. */}
                <div
                    data-slot="property-row-control"
                    className={cn(
                        'relative flex min-w-0 items-center justify-end @max-[216px]/property:justify-start',
                        width === 'stacked' && 'justify-start',
                        width === 'wide' && '@max-[272px]/property:justify-start',
                        // In a group a number field fills the column like a choice or a text box, so their left edges line up.
                        aligned && '[&>[data-slot=number-field]]:flex-1'
                    )}
                >
                    <PropertyControl value={context}>{children}</PropertyControl>
                </div>
            </div>
        </div>
    );
}

/** A read-only value: `value` formats native data; `children` preserves authored JSX composition. */
export function PropertyText({value, children, mono = false, className}: {value?: unknown; children?: React.ReactNode; mono?: boolean; className?: string}) {
    return (
        <span
            data-slot="property-text"
            className={cn(
                'min-w-0 whitespace-normal [overflow-wrap:anywhere] text-right text-ui tabular-nums text-fg-1 @max-[216px]/property:text-left',
                mono && 'font-mono text-mono',
                className
            )}
        >
            {value === undefined ? propertyContentNode(children) : propertyValueNode(value)}
        </span>
    );
}

export interface PropertyGroupProps extends Omit<React.ComponentProps<'section'>, 'title' | 'ref'> {
    /** What the item is (「扫描 2」); bold. */
    title?: React.ReactNode;
    /** A short muted summary after the title (「第 1 轮 · 小圈」), so a closed card still says what it holds. */
    meta?: React.ReactNode;
    /** The ⓘ after the title. */
    help?: React.ReactNode;
    /** Icon-only buttons at the right end of the title line. */
    actions?: React.ReactNode;
    /** A row standing in for the title: a switch whose dependent fields are the group's rows. */
    head?: React.ReactNode;
    /** The card opens and closes from its title; open unless `defaultOpen` is false. */
    collapsible?: boolean;
    defaultOpen?: boolean;
}

/** One item of a list as a titled card: its rows indented under a rule in the group colour (`--group`, else a line), with
 *  every control in one column. Groups nest (a cluster of scans holding each scan). */
export function PropertyGroup({title, meta, help, actions, head, collapsible = false, defaultOpen = true, className, children, ...props}: PropertyGroupProps) {
    const label = <PropertyGroupTitle title={title} meta={meta} />;
    const extras = (
        <>
            {help != null && help !== '' && <FieldHelp text={help} />}
            {actions != null && <span className="ml-auto flex shrink-0 items-center gap-0.5">{actions}</span>}
        </>
    );
    const outer = React.useContext(PropertyAligned) ?? {indent: 0, inset: 0};
    const headAt = {indent: outer.indent + groupFrameInset, inset: outer.inset + groupFrameInset},
        rowsAt = {indent: headAt.indent + groupRowsInset, inset: headAt.inset};
    // A switch with no dependent field showing is a group of one line: no empty rule under it.
    const rows = children != null && children !== false && (
        <div
            data-slot="property-group-rows"
            style={alignedVars(rowsAt)}
            className="grid min-w-0 gap-0.5 border-l-2 border-[color:var(--group,var(--ui-line-strong))] pb-1 pl-3"
        >
            <PropertyAligned value={rowsAt}>{children}</PropertyAligned>
        </div>
    );
    const frame = cn('my-1 grid min-w-0 rounded-control border border-line bg-stage/60 px-3 py-0.5', className);
    if (collapsible)
        return (
            <Collapsible defaultOpen={defaultOpen} render={<section />} data-slot="property-group" className={frame} {...props}>
                <div className="flex min-h-row min-w-0 items-center gap-1.5">
                    <CollapsibleTrigger className="-ml-2 w-auto min-w-0 flex-1 gap-2 text-ui">{label}</CollapsibleTrigger>
                    {extras}
                </div>
                <CollapsibleContent>{rows}</CollapsibleContent>
            </Collapsible>
        );
    return (
        <section data-slot="property-group" className={frame} {...props}>
            {head != null ? (
                <div className="min-w-0" style={alignedVars(headAt)}>
                    <PropertyAligned value={headAt}>{head}</PropertyAligned>
                </div>
            ) : (
                <div className="flex min-h-row min-w-0 items-center gap-1.5 text-ui">
                    {label}
                    {extras}
                </div>
            )}
            {rows}
        </section>
    );
}

/** The title line of an item card: the bold title and the muted summary after it. Shared by PropertyGroup and the
 *  card rows of SortableList, so every list item reads the same. */
export function PropertyGroupTitle({title, meta, className}: {title?: React.ReactNode; meta?: React.ReactNode; className?: string}) {
    return (
        <span className={cn('flex min-w-0 items-baseline gap-2', className)}>
            {title != null && <span className="shrink-0 font-semibold text-fg-1">{title}</span>}
            {meta != null && <span className="min-w-0 truncate text-ui-sm font-normal text-fg-3">{meta}</span>}
        </span>
    );
}

/** Preserve authored React labels; captured records must never become raw React children. */
function propertyValueNode(value: unknown): React.ReactNode {
    if (React.isValidElement(value) || isPortal(value)) return value;
    if (Array.isArray(value) && hasElement(value)) return propertyContentNode(value);
    return propertyValueText(value);
}
function propertyContentNode(value: unknown, ancestors = new Set<unknown>()): React.ReactNode {
    if (Array.isArray(value)) {
        if (ancestors.has(value)) return '↻';
        ancestors.add(value);
        try {
            return value.map(item => propertyContentNode(item, ancestors));
        } finally {
            ancestors.delete(value);
        }
    }
    if (value == null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return value;
    return propertyValueNode(value);
}
function isPortal(value: unknown): value is React.ReactPortal {
    return value !== null && typeof value === 'object' && '$$typeof' in value && value.$$typeof === Symbol.for('react.portal');
}
function hasElement(value: unknown, ancestors = new Set<unknown>()): boolean {
    if (React.isValidElement(value) || isPortal(value)) return true;
    if (!Array.isArray(value) || ancestors.has(value)) return false;
    ancestors.add(value);
    try {
        return value.some(item => hasElement(item, ancestors));
    } finally {
        ancestors.delete(value);
    }
}

/** Two cells in one row: a minimum and a maximum, a light and a charged value. Each child is an `inline`
 *  control; `labels` names each cell for screen readers (「下限」「上限」). No stepper buttons. */
export function PairCells({
    labels,
    separator = '–',
    children
}: {
    labels: readonly [string, string];
    separator?: string;
    children: readonly [React.ReactNode, React.ReactNode];
}) {
    const row = usePropertyControl(),
        base = React.useId();
    // `relative` keeps the absolutely positioned sr-only cell names inside the row, not at the scroll root.
    return (
        <div data-slot="pair-cells" className="relative grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1">
            {([0, 1] as const).map(index => (
                <React.Fragment key={index}>
                    {index === 1 && (
                        <span aria-hidden="true" className="text-ui-sm text-fg-4">
                            {separator}
                        </span>
                    )}
                    <span className="contents">
                        <span id={base + '-' + index} className="sr-only">
                            {labels[index]}
                        </span>
                        <PropertyControl
                            value={{
                                id: index === 0 && row ? row.id : base + '-control-' + index,
                                labelledBy: [row?.labelledBy, base + '-' + index].filter(Boolean).join(' '),
                                scrubSlot: index === 0 ? (row?.scrubSlot ?? null) : null
                            }}
                        >
                            {children[index]}
                        </PropertyControl>
                    </span>
                </React.Fragment>
            ))}
        </div>
    );
}
