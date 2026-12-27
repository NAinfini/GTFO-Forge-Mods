import * as React from 'react';
import {Autocomplete as AutocompletePrimitive} from '@base-ui/react/autocomplete';
import {Search} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {Popover, PopoverContent} from './popover.tsx';
import {pointAnchor} from './menu.tsx';

// The search lists of the site (FORGE-FRAMEWORK §3.6): the Ctrl K palette and the "search and place"
// panel the 2D/3D viewports open with Space. Both use the same list parts, so an item looks the same
// everywhere. The caller supplies every string.
//
// Built on Base UI's Autocomplete, always open and inline: the input keeps the focus, Up and Down move the
// highlighted row, Enter or a click picks it. The rows keep the caller's order; typing hides the rows whose
// value and keywords do not contain the typed letters in order.

type CommandContextValue = {query: string; setQuery: (query: string) => void; pick?: () => void};
const CommandContext = React.createContext<CommandContextValue>({query: '', setQuery: () => {}});

/** True when every typed letter appears in the text in the same order (spaces in the query are ignored). */
function matchesQuery(text: string, query: string) {
    let at = 0;
    for (const letter of query.replace(/\s+/g, '').toLocaleLowerCase()) {
        at = text.indexOf(letter, at) + 1;
        if (!at) return false;
    }
    return true;
}

function Command({className, children, pick, ...props}: React.ComponentProps<'div'> & {pick?: () => void}) {
    const [query, setQuery] = React.useState('');
    const context = React.useMemo(() => ({query, setQuery, pick}), [query, pick]);
    return (
        <CommandContext.Provider value={context}>
            <AutocompletePrimitive.Root inline open mode="none" autoHighlight="always" keepHighlight loopFocus={false} value={query} onValueChange={setQuery}>
                <div
                    data-slot="command"
                    className={cn('flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-overlay bg-popover text-ui text-fg-1', className)}
                    {...props}
                >
                    {children}
                </div>
            </AutocompletePrimitive.Root>
        </CommandContext.Provider>
    );
}

/** The field owns its search icon; the icon sits in the padding, never on the text. With `value` the caller owns the text. */
function CommandInput({
    className,
    value,
    onValueChange,
    ...props
}: Omit<React.ComponentProps<'input'>, 'value' | 'onChange'> & {value?: string; onValueChange?: (value: string) => void}) {
    const {setQuery} = React.useContext(CommandContext);
    React.useLayoutEffect(() => {
        if (value !== undefined) setQuery(value);
    }, [value, setQuery]);
    return (
        <div data-slot="command-input-wrapper" className="relative flex shrink-0 items-center border-b border-line">
            <Search data-slot="command-input-icon" aria-hidden className="pointer-events-none absolute left-3 size-4 text-fg-3" />
            <AutocompletePrimitive.Input
                data-slot="command-input"
                className={cn('h-touch w-full bg-transparent pr-3 pl-9 text-ui text-fg-1 outline-none placeholder:text-fg-4 disabled:opacity-45', className)}
                onChange={event => onValueChange?.(event.currentTarget.value)}
                {...props}
            />
        </div>
    );
}

/** The scrolling list; it shows its `CommandEmpty` only while no row is shown. */
function CommandList({className, ...props}: React.ComponentProps<'div'>) {
    return (
        <AutocompletePrimitive.List
            data-slot="command-list"
            className={cn(
                'min-h-0 flex-1 scroll-py-1 overflow-x-hidden overflow-y-auto overscroll-contain p-1 outline-none [&:has([data-slot=command-item])>[data-slot=command-empty]]:hidden',
                className
            )}
            {...props}
        />
    );
}

function CommandEmpty({className, ...props}: React.ComponentProps<'div'>) {
    return <div data-slot="command-empty" role="presentation" className={cn('px-3 py-6 text-center text-ui-sm text-fg-3', className)} {...props} />;
}

/** A titled run of rows; it disappears while none of its rows is shown. */
function CommandGroup({className, heading, children, ...props}: React.ComponentProps<'div'> & {heading?: React.ReactNode}) {
    return (
        <AutocompletePrimitive.Group
            data-slot="command-group"
            className={cn('overflow-hidden p-0.5 text-fg-1 [&:not(:has([data-slot=command-item]))]:hidden', className)}
            {...props}
        >
            {heading && <AutocompletePrimitive.GroupLabel className="px-2 py-1 text-label text-fg-4">{heading}</AutocompletePrimitive.GroupLabel>}
            {children}
        </AutocompletePrimitive.Group>
    );
}

function CommandShortcut({className, ...props}: React.ComponentProps<'span'>) {
    return <span data-slot="command-shortcut" className={cn('ml-auto flex items-center gap-1 pl-3 text-fg-3', className)} {...props} />;
}

type CommandItemProps = Omit<React.ComponentProps<'div'>, 'onSelect'> & {
    /** The text the typed letters are matched against, with `keywords`. */
    value: string;
    keywords?: readonly string[];
    disabled?: boolean;
    /** Picking the row: a click, or Enter while it is highlighted. */
    onSelect?: () => void;
    icon?: React.ReactNode;
    description?: React.ReactNode;
    shortcut?: React.ReactNode;
    variant?: 'default' | 'danger';
};

// A destructive row matches the menu's danger row: red at rest, solid red while it is the highlighted row.
const commandItemVariant = {
    default: 'text-fg-1 data-highlighted:bg-hover',
    danger: 'text-danger-ink data-disabled:text-danger-ink data-disabled:opacity-45 data-highlighted:bg-danger data-highlighted:text-danger-contrast data-highlighted:[&_[data-slot=command-item-description]]:text-danger-contrast data-highlighted:[&_[data-slot=command-shortcut]]:text-danger-contrast'
} as const;

/** A row of the list: an optional icon, the name, an optional second line and optional keycaps. */
function CommandItem({className, value, keywords, disabled, onSelect, icon, description, shortcut, variant = 'default', children, ...props}: CommandItemProps) {
    const {query, pick} = React.useContext(CommandContext);
    if (query && !matchesQuery([value, ...(keywords ?? [])].join(' ').toLocaleLowerCase(), query)) return null;
    return (
        <AutocompletePrimitive.Item
            data-slot="command-item"
            data-variant={variant}
            value={value}
            disabled={disabled}
            onClick={() => {
                if (disabled) return;
                onSelect?.();
                pick?.();
            }}
            className={cn(
                "relative flex min-h-row cursor-default items-center gap-2.5 rounded-control px-2 py-1 text-ui outline-none select-none pointer-coarse:min-h-touch data-disabled:pointer-events-none data-disabled:text-fg-4 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                commandItemVariant[variant],
                className
            )}
            {...props}
        >
            {icon}
            <span className="flex min-w-0 flex-1 flex-col">
                <span data-slot="command-item-label" className="whitespace-normal [overflow-wrap:anywhere]">
                    {children}
                </span>
                {description && (
                    <span data-slot="command-item-description" className="whitespace-normal text-ui-sm text-fg-3 [overflow-wrap:anywhere]">
                        {description}
                    </span>
                )}
            </span>
            {shortcut && <CommandShortcut>{shortcut}</CommandShortcut>}
        </AutocompletePrimitive.Item>
    );
}

/** Space in a viewport: the search opens at the pointer and the picked entry is placed there.
 * Multi-step pickers own their final close explicitly; ordinary callers close on every pick. */
function PlacementSearch({
    open,
    onOpenChange,
    point,
    label,
    children,
    closeOnPick = true
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    point: {x: number; y: number} | null;
    label: string;
    children: React.ReactNode;
    closeOnPick?: boolean;
}) {
    const lastPoint = React.useRef(point);
    React.useEffect(() => {
        if (point) lastPoint.current = point;
    }, [point]);
    // Keep the last point while the panel closes, or the leaving panel loses its anchor.
    const anchor = point ?? lastPoint.current;
    const pick = React.useCallback(() => {
        if (closeOnPick) onOpenChange(false);
    }, [closeOnPick, onOpenChange]);
    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            {anchor ? (
                <PopoverContent anchor={() => pointAnchor(anchor)} side="bottom" align="start" sideOffset={4} aria-label={label} className="w-80 p-0">
                    <Command pick={pick}>{children}</Command>
                </PopoverContent>
            ) : null}
        </Popover>
    );
}

export {Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, PlacementSearch};
