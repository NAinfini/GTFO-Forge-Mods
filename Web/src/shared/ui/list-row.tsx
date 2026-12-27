import * as React from 'react';
import {cn} from '../lib/utils.ts';

// One entry of a list: a room in the map's explorer, a sound in the audio library, a part in the
// weapon's catalogue (FORGE-FRAMEWORK §3.6). Row height, the hover surface and the selected look are
// written once here, so every list in the site picks the same way.
// Selection is `aria-selected` when the row is one of a set the reader is choosing from, and the
// visual is the amber left bar of §7; a row that merely opens something is not "selected" at all.

type ListRowProps = Omit<React.ComponentProps<'button'>, 'children' | 'title'> & {
    icon?: React.ReactNode;
    /** A picture of the thing itself — a model's thumbnail — at 28px, before the icon slot. */
    media?: React.ReactNode;
    /** The row's name; it truncates rather than wrapping, so a list keeps one row per entry. */
    title: React.ReactNode;
    /** Second line: the original name, the path, the id. */
    secondary?: React.ReactNode;
    /** At the right end: a count, a duration, a status badge. */
    trailing?: React.ReactNode;
    /** Inside a Tree or a nested list: one step is 12px. */
    depth?: number;
    /** Present makes the row part of a selectable set; its value is whether this row is chosen. */
    selected?: boolean;
    /** Replaces the <button>, e.g. with a router Link. */
    render?: React.ReactElement;
};

function ListRow({icon, media, title, secondary, trailing, depth = 0, selected, render, className, style, ...props}: ListRowProps) {
    const classes = cn(
        'group/list-row relative flex w-full min-w-0 items-center gap-2 rounded-control pr-2 text-left text-ui text-fg-1 outline-none transition-colors duration-(--ui-dur-fast) ease-standard',
        secondary != null || media != null ? 'min-h-row py-1' : 'h-row',
        'hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent',
        'aria-selected:bg-accent-soft aria-selected:text-accent-soft-ink',
        'before:pointer-events-none before:absolute before:inset-y-0.5 before:left-0 before:w-0.5 before:rounded-key before:bg-accent before:opacity-0 aria-selected:before:opacity-100',
        'disabled:pointer-events-none disabled:text-fg-4',
        "[&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
    );
    const rowStyle = {paddingLeft: 8 + depth * 12, ...style};
    const content = (
        <>
            {media != null && (
                <span
                    data-slot="list-row-media"
                    aria-hidden="true"
                    className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-key bg-stage-3d"
                >
                    {media}
                </span>
            )}
            {icon != null && (
                <span
                    data-slot="list-row-icon"
                    aria-hidden="true"
                    className="flex size-4 shrink-0 items-center justify-center text-fg-3 group-aria-selected/list-row:text-accent-soft-ink"
                >
                    {icon}
                </span>
            )}
            <span data-slot="list-row-body" className="flex min-w-0 flex-1 flex-col">
                <span data-slot="list-row-title" className="min-w-0 truncate">
                    {title}
                </span>
                {secondary != null && (
                    <span data-slot="list-row-secondary" className="min-w-0 truncate text-ui-sm text-fg-3">
                        {secondary}
                    </span>
                )}
            </span>
            {trailing != null && (
                <span data-slot="list-row-trailing" className="flex shrink-0 items-center gap-1 text-ui-sm text-fg-3">
                    {trailing}
                </span>
            )}
        </>
    );
    const shared = {'data-slot': 'list-row', 'data-depth': depth, 'aria-selected': selected};
    if (render)
        return React.cloneElement(
            render as React.ReactElement<Record<string, unknown>>,
            {...shared, className: cn(classes, (render.props as {className?: string}).className), style: rowStyle, ...props},
            content
        );
    return (
        <button type="button" {...shared} className={classes} style={rowStyle} {...props}>
            {content}
        </button>
    );
}

export {ListRow};
export type {ListRowProps};
