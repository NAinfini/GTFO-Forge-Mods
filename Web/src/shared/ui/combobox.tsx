import * as React from 'react';
import {Combobox as ComboboxPrimitive} from '@base-ui/react/combobox';
import {Check, ChevronDown, X} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {panelBoundary} from './floating-layers.ts';

// The picker for long lists (FORGE-FRAMEWORK §3.6): the audio library and the resource pickers. One row per
// entry shows the name the author reads, the original name in small text, and whatever icon or badge
// the caller needs on either side; typing filters the same rows.
//
// `preview` adds a panel beside the list that follows the highlighted row — pointer or keyboard — and
// otherwise shows the pick, e.g. a thumbnail of the entry.
//
// `multiple` turns it into the "any of these" picker: the picks sit in the field as chips, in the order
// they were made, each with a button that takes it back out; the list keeps a tick beside every pick.

export interface ComboboxOption {
    value: string;
    /** The main row text; also the text typed to filter unless `itemToString` says otherwise. */
    label: string;
    /** Rich row content; filtering and the input still use the plain label. */
    displayLabel?: React.ReactNode;
    /** Second line, e.g. the original English name. */
    secondary?: React.ReactNode;
    /** Shown before the text. */
    icon?: React.ReactNode;
    /** Shown after the text, e.g. a duration. */
    trailing?: React.ReactNode;
    /** Options sharing a group are listed together, in the order the groups first appear. */
    group?: string;
    disabled?: boolean;
    title?: string;
}

interface ComboboxGroupData {
    value: string;
    items: ComboboxOption[];
}

/** Groups options by their `group` text, keeping first-seen order; options without one share ''. */
function groupComboboxOptions(items: ComboboxOption[]): ComboboxGroupData[] {
    const groups = new Map<string, ComboboxOption[]>();
    for (const item of items) {
        const key = item.group ?? '';
        const bucket = groups.get(key);
        if (bucket) bucket.push(item);
        else groups.set(key, [item]);
    }
    return [...groups].map(([value, groupItems]) => ({value, items: groupItems}));
}

interface ComboboxBaseProps {
    items: ComboboxOption[];
    /** Visible field label; it also names the input. */
    label: string;
    placeholder: string;
    /** Shown in the list when the typed text matches nothing. */
    emptyText: string;
    /** Text used for filtering and for the input after a pick; defaults to `label`. */
    itemToString?: (item: ComboboxOption) => string;
    /** Accessible names of the two icon-only buttons. */
    clearLabel: string;
    openLabel: string;
    /** Panel beside the list for the highlighted option (the pick when nothing is highlighted). */
    preview?: (item: ComboboxOption) => React.ReactNode;
    /** The typed text, when the caller builds items from it — e.g. an "add this" row for a new tag. */
    inputValue?: string;
    onInputValueChange?: (value: string) => void;
    disabled?: boolean;
    id?: string;
    className?: string;
    hideLabel?: boolean;
    clearable?: boolean;
    name?: string;
    required?: boolean;
    popupClassName?: string;
    portalContainer?: HTMLElement;
}

type ComboboxProps = ComboboxBaseProps &
    (
        | {
              multiple?: false;
              value: string | null;
              onValueChange: (value: string | null) => void;
          }
        | {
              multiple: true;
              value: string[];
              onValueChange: (value: string[]) => void;
              /** Accessible name of a chip's remove button, e.g. "移除". */
              removeLabel: string;
          }
    );

const iconButtonClasses =
    'flex size-5 items-center justify-center rounded-key text-fg-3 outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent pointer-coarse:size-touch [&_svg]:pointer-events-none [&_svg]:shrink-0';

const isGroupData = (entry: unknown): entry is ComboboxGroupData => Array.isArray((entry as ComboboxGroupData)?.items);

/** 默认的选项文字；放在组件外，选项集合的记忆化不会因为它每次渲染换新而失效。 */
const optionLabel = (item: ComboboxOption) => item.label;
function Combobox(props: ComboboxProps) {
    const {
        items,
        label,
        placeholder,
        emptyText,
        itemToString,
        clearLabel,
        openLabel,
        preview,
        inputValue,
        onInputValueChange,
        disabled = false,
        id,
        className,
        hideLabel = false,
        clearable = true,
        name,
        required,
        popupClassName,
        portalContainer
    } = props;
    // Typed text is only handed to the root when the caller owns it; the first match is highlighted
    // then, so Enter takes it — the caller's "add this" row when nothing else matches.
    const typing = onInputValueChange ? {inputValue, onInputValueChange, autoHighlight: true} : {};
    const [highlighted, setHighlighted] = React.useState<string | undefined>();
    const field = React.useRef<HTMLDivElement>(null),
        [boundary, setBoundary] = React.useState<ReturnType<typeof panelBoundary>>();
    const openChange = (open: boolean) => {
        if (open) setBoundary(panelBoundary(field.current));
        else setHighlighted(undefined);
    };
    const previewed = items.find(item => item.value === (highlighted ?? (props.multiple ? props.value.at(-1) : props.value)));
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const getLabel = itemToString ?? optionLabel;
    // The list is flat unless the caller groups it; both shapes go through one collection, whose
    // selection value is the option's `value`, so the root's value stays a plain id.
    const data = React.useMemo(() => (items.some(item => item.group !== undefined) ? groupComboboxOptions(items) : items), [items]);
    const collection = React.useMemo(
        () => ComboboxPrimitive.createItems<ComboboxOption, string>(data, {getValue: item => item.value, getLabel}),
        [data, getLabel]
    );
    const renderItem = (item: ComboboxOption) => (
        <ComboboxPrimitive.Item
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            title={item.title}
            data-slot="combobox-item"
            className="flex min-h-row w-full cursor-default items-center gap-2 rounded-control px-2 py-1 text-ui outline-none select-none pointer-coarse:min-h-touch data-highlighted:bg-hover data-disabled:cursor-not-allowed data-disabled:text-fg-4"
        >
            {item.icon !== undefined && (
                <span
                    data-slot="combobox-item-icon"
                    className="flex min-h-4 min-w-4 shrink-0 items-center justify-center text-fg-3 [&_svg:not([class*='size-'])]:size-4"
                >
                    {item.icon}
                </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col">
                <span data-slot="combobox-item-label" className="whitespace-normal text-fg-1 [overflow-wrap:anywhere]">
                    {item.displayLabel ?? item.label}
                </span>
                {item.secondary !== undefined && (
                    <span data-slot="combobox-item-secondary" className="whitespace-normal text-ui-sm text-fg-3 [overflow-wrap:anywhere]">
                        {item.secondary}
                    </span>
                )}
            </span>
            {item.trailing !== undefined && (
                <span
                    data-slot="combobox-item-trailing"
                    className="max-w-[45%] shrink-0 whitespace-normal text-ui-sm text-fg-3 tabular-nums [overflow-wrap:anywhere]"
                >
                    {item.trailing}
                </span>
            )}
            <ComboboxPrimitive.ItemIndicator
                data-slot="combobox-item-indicator"
                keepMounted
                className="flex size-4 shrink-0 not-data-selected:invisible items-center justify-center text-accent-ink [&_svg:not([class*='size-'])]:size-3.5"
            >
                <Check />
            </ComboboxPrimitive.ItemIndicator>
        </ComboboxPrimitive.Item>
    );
    const input = (
        <ComboboxPrimitive.Input
            id={inputId}
            aria-label={label}
            data-slot="combobox-input"
            placeholder={placeholder}
            className={cn(
                'min-w-0 bg-transparent text-ui text-fg-1 outline-none placeholder:text-fg-4',
                props.multiple
                    ? 'h-6 flex-1'
                    : cn(
                          'h-full w-full pl-2',
                          clearable ? 'pr-12 pointer-coarse:pr-[calc(var(--ui-touch)*2+2px)]' : 'pr-7 pointer-coarse:pr-[calc(var(--ui-touch)+2px)]'
                      )
            )}
        />
    );
    // One chip per pick, in the order of `value`: a chip finds itself by its position among its
    // siblings, so the two orders have to agree for Backspace and the remove button to take the
    // right one out.
    const chips = props.multiple ? (
        <ComboboxPrimitive.Chips
            data-slot="combobox-chips"
            className="flex w-full flex-wrap items-center gap-1 py-1 pr-12 pl-1.5 pointer-coarse:pr-[calc(var(--ui-touch)*2+2px)]"
        >
            {props.value.map(picked => {
                const item = items.find(candidate => candidate.value === picked);
                return (
                    <ComboboxPrimitive.Chip
                        key={picked}
                        data-slot="combobox-chip"
                        className="flex h-6 items-center gap-1 rounded-key bg-hover pr-0.5 pl-1.5 text-ui-sm text-fg-1 outline-none data-highlighted:bg-selected"
                    >
                        <span className="truncate">{item ? getLabel(item) : picked}</span>
                        <ComboboxPrimitive.ChipRemove
                            data-slot="combobox-chip-remove"
                            aria-label={props.removeLabel}
                            className="flex size-4 shrink-0 items-center justify-center rounded-key text-fg-3 transition-colors duration-(--ui-dur-fast) ease-standard hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent"
                        >
                            <X className="size-3" />
                        </ComboboxPrimitive.ChipRemove>
                    </ComboboxPrimitive.Chip>
                );
            })}
            {input}
        </ComboboxPrimitive.Chips>
    ) : (
        input
    );
    const list = (
        <>
            <ComboboxPrimitive.Empty data-slot="combobox-empty" className="block p-0">
                <div className="px-2 py-3 text-ui-sm text-fg-3">{emptyText}</div>
            </ComboboxPrimitive.Empty>
            <ComboboxPrimitive.List
                data-slot="combobox-list"
                className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain scroll-py-1 outline-none"
            >
                {(entry: ComboboxOption | ComboboxGroupData) =>
                    isGroupData(entry) ? (
                        <ComboboxPrimitive.Group key={entry.value} items={entry.items} data-slot="combobox-group" className="block">
                            {entry.value !== '' && (
                                <ComboboxPrimitive.GroupLabel
                                    data-slot="combobox-group-label"
                                    className="px-2 py-1 text-label text-fg-3 whitespace-normal select-none [overflow-wrap:anywhere]"
                                >
                                    {entry.value}
                                </ComboboxPrimitive.GroupLabel>
                            )}
                            <ComboboxPrimitive.Collection>{(item: ComboboxOption) => renderItem(item)}</ComboboxPrimitive.Collection>
                        </ComboboxPrimitive.Group>
                    ) : (
                        renderItem(entry)
                    )
                }
            </ComboboxPrimitive.List>
        </>
    );
    const body = (
        <>
            <div data-slot="combobox" className={cn('grid min-w-0 gap-1', className)}>
                {!hideLabel && (
                    <label data-slot="combobox-label" htmlFor={inputId} className="text-label text-fg-3">
                        {label}
                    </label>
                )}
                <ComboboxPrimitive.InputGroup
                    ref={field}
                    data-slot="combobox-input-group"
                    className={cn(
                        'relative flex min-w-0 items-center rounded-control border border-line-strong bg-raised transition-[background-color,border-color] duration-(--ui-dur-fast) ease-standard focus-within:outline-2 focus-within:outline-solid focus-within:-outline-offset-1 focus-within:outline-accent has-data-disabled:opacity-45 pointer-coarse:min-h-touch',
                        props.multiple ? 'min-h-field' : 'h-field'
                    )}
                >
                    {chips}
                    <span
                        className={cn(
                            'absolute right-1 flex items-center gap-0.5 pointer-coarse:right-0',
                            props.multiple ? 'top-1.5 pointer-coarse:top-0' : 'inset-y-0'
                        )}
                    >
                        {clearable && (
                            <ComboboxPrimitive.Clear data-slot="combobox-clear" aria-label={clearLabel} className={iconButtonClasses}>
                                <X className="size-3.5" />
                            </ComboboxPrimitive.Clear>
                        )}
                        <ComboboxPrimitive.Trigger data-slot="combobox-trigger" aria-label={openLabel} className={iconButtonClasses}>
                            <ChevronDown className="size-4" />
                        </ComboboxPrimitive.Trigger>
                    </span>
                </ComboboxPrimitive.InputGroup>
            </div>
            <ComboboxPrimitive.Portal container={portalContainer}>
                <ComboboxPrimitive.Positioner
                    sideOffset={4}
                    align="start"
                    collisionPadding={8}
                    collisionBoundary={boundary ?? 'clipping-ancestors'}
                    className="isolate z-(--ui-z-popup) outline-none"
                >
                    <ComboboxPrimitive.Popup
                        data-slot="combobox-content"
                        className={cn(
                            'ui-dropdown-popup flex w-(--anchor-width) flex-col origin-(--transform-origin) overflow-hidden rounded-overlay border border-line bg-popover p-1 text-fg-1 shadow-e3',
                            'duration-(--ui-dur-popover) ease-standard data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
                            preview && 'w-[calc(var(--anchor-width)+10rem)] flex-row gap-1 [--ui-dropdown-max:calc(var(--anchor-width)+10rem)]',
                            popupClassName
                        )}
                    >
                        {preview ? (
                            <>
                                <div className="flex min-h-0 min-w-0 flex-1 flex-col">{list}</div>
                                <div
                                    data-slot="combobox-preview"
                                    aria-hidden="true"
                                    className="hidden w-40 shrink-0 overflow-y-auto border-l border-line pl-1 sm:block"
                                >
                                    {previewed && preview(previewed)}
                                </div>
                            </>
                        ) : (
                            list
                        )}
                    </ComboboxPrimitive.Popup>
                </ComboboxPrimitive.Positioner>
            </ComboboxPrimitive.Portal>
        </>
    );
    // The two modes differ in the shape of the value, so each gets the root typed for it rather than
    // one root with a widened value.
    return props.multiple ? (
        <ComboboxPrimitive.Root
            items={collection}
            multiple
            value={props.value}
            onValueChange={props.onValueChange}
            onItemHighlighted={setHighlighted}
            onOpenChange={openChange}
            disabled={disabled}
            name={name}
            required={required}
            {...typing}
        >
            {body}
        </ComboboxPrimitive.Root>
    ) : (
        <ComboboxPrimitive.Root
            items={collection}
            value={props.value}
            onValueChange={props.onValueChange}
            onItemHighlighted={setHighlighted}
            onOpenChange={openChange}
            disabled={disabled}
            name={name}
            required={required}
            {...typing}
        >
            {body}
        </ComboboxPrimitive.Root>
    );
}

export {Combobox};
