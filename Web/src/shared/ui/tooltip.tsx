import * as React from 'react';
import {Tooltip as TooltipPrimitive} from '@base-ui/react/tooltip';
import type {LucideIcon} from 'lucide-react';
import {cn} from '../lib/utils.ts';

// Base UI Tooltip in the design's popover surface (FORGE-FRAMEWORK §3.6). One provider per surface shares
// the open delay, so moving along a toolbar shows the next tooltip at once.
//
// A tooltip carries facts, and several facts are a list, not a sentence. The editor used to hand one
// string to a single shared popup, so anything with more than one thing to say arrived as
// "A · B · C" — a block of text nobody reads. `rows` is the answer: one fact per line, each with its
// own icon and its own severity, truncated rather than wrapped. Two or more facts of the same kind
// belong in `rows`; joining them into one string is what this replaces.
//
// Every word here comes from the caller. This module never reads the dictionary, because the caller
// knows which namespace its wording lives in and a kit module that guessed would need all of them.

type TooltipTone = 'default' | 'info' | 'warn' | 'error';

/** One fact: what it is on the left, and — when there is one — its value at the right end. */
interface TooltipRow {
    /** A lucide icon at 16px, coloured by the row's own tone. */
    icon?: LucideIcon;
    label: React.ReactNode;
    value?: React.ReactNode;
    /** Defaults to the tooltip's tone, so a list of problems does not have to repeat it per row. */
    tone?: TooltipTone;
}

/** Rows past this are not shown: a tooltip is read at a glance, and a list of forty is not read at all. */
const MAX_ROWS = 8;

const TONE_TEXT: Record<TooltipTone, string> = {
    default: 'text-fg-2',
    info: 'text-info-ink',
    warn: 'text-warn',
    error: 'text-danger-ink'
};
const TONE_ICON: Record<TooltipTone, string> = {
    default: 'text-fg-3',
    info: 'text-info',
    warn: 'text-warn',
    error: 'text-danger'
};

function TooltipProvider({delay = 500, ...props}: TooltipPrimitive.Provider.Props) {
    return <TooltipPrimitive.Provider delay={delay} {...props} />;
}

// A tooltip anchors to the element its trigger renders, and closes when the pointer leaves that
// element. Wrapping a control that already has a tooltip (every `IconButton` does) hands the outer
// trigger a component instead of an element: the popup then has nothing to anchor to and nothing to
// leave, so it appears away from the button and stays there. The nesting is always the bug, so say
// so where it happens instead of leaving a stuck popup on screen.
const InTooltip = React.createContext(false);
// Whether the open tooltip was opened by the pointer. Only then may a rich popup take the pointer (to
// be scrolled or have its text selected): one opened by keyboard focus has no pointer to hold it, so a
// popup that took the pointer would swallow the click on whatever it covers — a press on the side rail
// lands on the popup, the trigger keeps its focus, and the tooltip stays over the rail until Escape.
// Letting that press through makes it an outside press, which closes the tooltip and reaches the rail.
const OpenedByPointer = React.createContext(false);
// Controlled click-open help does not call Root.onOpenChange. Track the actual trigger interaction
// too, including a pointer taking over a tooltip that was already opened by keyboard focus.
const PointerInteraction = React.createContext<(pointer: boolean) => void>(() => {});

function Tooltip({onOpenChange, ...props}: TooltipPrimitive.Root.Props) {
    if (React.useContext(InTooltip)) throw new Error('A tooltip cannot wrap a control that already has one: give that control the title and rows instead.');
    // Pressing a trigger leaves the focus on it. When the press opened a dialog, closing that dialog
    // hands the focus back, Base UI reads the focus as "the keyboard arrived here" and shows the
    // tooltip again — with the pointer long gone, so nothing ever leaves the trigger and the tooltip
    // stays on screen. A control that has just been used does not have to explain itself: after a
    // press it no longer opens on focus, until the pointer hovers it again.
    const used = React.useRef(false);
    const [byPointer, setByPointer] = React.useState(false);
    const change = (open: boolean, details: TooltipPrimitive.Root.ChangeEventDetails) => {
        if (details.reason === 'trigger-press') used.current = true;
        if (details.reason === 'trigger-hover') used.current = false;
        if (open && used.current && details.reason === 'trigger-focus') {
            details.cancel();
            return;
        }
        onOpenChange?.(open, details);
        if (!details.isCanceled) setByPointer(open && details.reason === 'trigger-hover');
    };
    return (
        <InTooltip value={true}>
            <OpenedByPointer value={byPointer}>
                <PointerInteraction value={setByPointer}>
                    <TooltipPrimitive.Root data-slot="tooltip" onOpenChange={change} {...props} />
                </PointerInteraction>
            </OpenedByPointer>
        </InTooltip>
    );
}

function TooltipTrigger({onPointerEnter, onClick, ...props}: TooltipPrimitive.Trigger.Props) {
    const setByPointer = React.useContext(PointerInteraction);
    return (
        <TooltipPrimitive.Trigger
            data-slot="tooltip-trigger"
            data-tooltip-local
            {...props}
            onPointerEnter={event => {
                setByPointer(event.pointerType !== 'touch');
                onPointerEnter?.(event);
            }}
            onClick={event => {
                setByPointer(event.detail > 0);
                onClick?.(event);
            }}
        />
    );
}

type TooltipContentProps = Omit<TooltipPrimitive.Popup.Props, 'title' | 'tabIndex'> &
    Pick<TooltipPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset' | 'collisionBoundary'> & {
        /** Plain hints stay compact; rich help uses the structured, scrollable reading layout. */
        layout?: 'plain' | 'rich';
        /** The semantic icon of the whole tooltip, beside the title; coloured by `tone`. */
        icon?: LucideIcon;
        /** One line naming what is being described, e.g. "3 个问题". */
        title?: React.ReactNode;
        /** A small picture: a thumbnail, a colour chip, a preview of the thing. */
        media?: React.ReactNode;
        /** The facts, one per line. */
        rows?: readonly TooltipRow[];
        /** Last line: a shortcut, a hint, or how many rows were left out. */
        footer?: React.ReactNode;
        tone?: TooltipTone;
        /**
         * The wording for the rows that did not fit, e.g. `hidden=>t('more',{count:hidden})`. Required
         * once `rows` is longer than eight: the kit knows how many were dropped, not how to say it.
         */
        moreLabel?: (hidden: number) => React.ReactNode;
    };

/**
 * The tooltip's surface. Passing `children` writes one line of plain text; `title`, `media`, `rows`
 * and `footer` build the list. A caller may use both — the text then sits under the rows as the tail
 * of the description.
 */
function TooltipContent({
    className,
    side = 'top',
    sideOffset = 6,
    align = 'center',
    alignOffset = 0,
    collisionBoundary,
    layout = 'plain',
    icon: Icon,
    title,
    media,
    rows,
    footer,
    tone = 'default',
    moreLabel,
    children,
    ...props
}: TooltipContentProps) {
    const all = rows ?? [];
    if (all.length > MAX_ROWS && !moreLabel) throw new Error('A tooltip with more than ' + MAX_ROWS + ' rows must say how many it left out: pass moreLabel');
    const shown = all.slice(0, MAX_ROWS),
        hidden = all.length - shown.length;
    const structured = Icon != null || title != null || media != null || shown.length > 0 || footer != null || hidden > 0;
    const rich = layout === 'rich' || structured,
        byPointer = React.useContext(OpenedByPointer);
    return (
        <TooltipPrimitive.Portal>
            <TooltipPrimitive.Positioner
                align={align}
                alignOffset={alignOffset}
                side={side}
                sideOffset={sideOffset}
                collisionBoundary={collisionBoundary}
                collisionPadding={12}
                className={cn(
                    'isolate z-(--ui-z-popup) data-closed:pointer-events-none data-anchor-hidden:pointer-events-none data-anchor-hidden:invisible',
                    rich && byPointer ? 'pointer-events-auto' : 'pointer-events-none'
                )}
            >
                <TooltipPrimitive.Popup
                    role="tooltip"
                    data-slot="tooltip-content"
                    data-tone={tone}
                    data-layout={rich ? 'rich' : 'plain'}
                    className={cn(
                        'w-max max-h-(--available-height) max-w-[min(360px,var(--available-width))] origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-control border border-line-strong/60 bg-menu text-ui-sm text-fg-1 shadow-e3',
                        'transition-none duration-(--ui-dur-fast) ease-standard data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
                        rich
                            ? 'grid'
                            : 'inline-flex max-w-[min(240px,var(--available-width))] items-center gap-2 px-2 py-1 whitespace-pre-line [overflow-wrap:anywhere]',
                        className
                    )}
                    {...props}
                >
                    {(Icon != null || title != null) && (
                        <div
                            data-slot="tooltip-title"
                            className={cn('flex min-w-0 items-start gap-2 border-b border-line bg-raised px-3 py-2 font-medium', TONE_TEXT[tone])}
                        >
                            {Icon != null && <Icon aria-hidden="true" className={cn('size-4 shrink-0', TONE_ICON[tone])} />}
                            {title != null && <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>}
                        </div>
                    )}
                    {media != null && (
                        <div data-slot="tooltip-media" className="mx-3 mt-3 overflow-hidden rounded-key">
                            {media}
                        </div>
                    )}
                    {shown.length > 0 && (
                        <ul data-slot="tooltip-rows" className="grid min-w-0 divide-y divide-line px-3 py-1">
                            {shown.map((row, index) => {
                                const RowIcon = row.icon,
                                    rowTone = row.tone ?? tone;
                                return (
                                    <li key={index} data-slot="tooltip-row" data-tone={rowTone} className="flex min-w-0 items-start gap-2 py-1.5">
                                        {RowIcon != null && <RowIcon aria-hidden="true" className={cn('size-4 shrink-0', TONE_ICON[rowTone])} />}
                                        <span data-slot="tooltip-row-label" className={cn('min-w-0 flex-1 [overflow-wrap:anywhere]', TONE_TEXT[rowTone])}>
                                            {row.label}
                                        </span>
                                        {row.value != null && (
                                            <span
                                                data-slot="tooltip-row-value"
                                                className="max-w-[45%] shrink-0 text-right tabular-nums text-fg-3 [overflow-wrap:anywhere]"
                                            >
                                                {row.value}
                                            </span>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {children != null && (
                        <div
                            data-slot="tooltip-text"
                            className={rich ? 'min-w-0 px-3 py-2 leading-relaxed text-fg-2 whitespace-pre-line [overflow-wrap:anywhere]' : undefined}
                        >
                            {children}
                        </div>
                    )}
                    {(footer != null || hidden > 0) && (
                        <div
                            data-slot="tooltip-footer"
                            className="flex min-w-0 items-start justify-between gap-2 border-t border-line px-3 py-2 text-label text-fg-3"
                        >
                            {footer != null && <span className="min-w-0 [overflow-wrap:anywhere]">{footer}</span>}
                            {hidden > 0 && (
                                <span data-slot="tooltip-more" className="shrink-0">
                                    {moreLabel!(hidden)}
                                </span>
                            )}
                        </div>
                    )}
                </TooltipPrimitive.Popup>
            </TooltipPrimitive.Positioner>
        </TooltipPrimitive.Portal>
    );
}

/** The common case: a trigger element with a one-line label (and optional shortcut) above it. */
function SimpleTooltip({
    label,
    shortcut,
    side,
    children
}: {
    label: React.ReactNode;
    shortcut?: React.ReactNode;
    side?: TooltipContentProps['side'];
    children: React.ReactElement;
}) {
    return (
        <Tooltip>
            <TooltipTrigger render={children} />
            <TooltipContent layout="plain" side={side}>
                {label}
                {shortcut}
            </TooltipContent>
        </Tooltip>
    );
}

/** A trigger with a list of facts above it; the shape the editors' badges and ports use. */
function RichTooltip({
    children,
    side,
    ...content
}: Omit<TooltipContentProps, 'children' | 'layout'> & {side?: TooltipContentProps['side']; children: React.ReactElement}) {
    return (
        <Tooltip>
            <TooltipTrigger render={children} />
            <TooltipContent {...content} layout="rich" side={side} />
        </Tooltip>
    );
}

export {Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, SimpleTooltip, RichTooltip};
export type {TooltipContentProps};
