import React from 'react';
import {Select as SelectPrimitive} from '@base-ui/react/select';
import {Check, ChevronDown} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {t} from '../i18n/i18n.ts';
import {Combobox} from './combobox.tsx';
import {usePropertyControl} from './property-row.tsx';
import {panelBoundary} from './floating-layers.ts';

// The one select of the site (FORGE-FRAMEWORK §3.6) on Base UI: field height, control border, raised
// surface, amber focus ring. There is a single set of styles here — the composition parts below and
// the `SelectField` convenience wrapper both read the same class constants, so a select looks the
// same whether a screen builds it part by part or hands over a list of items.

// The chosen value is never cut to「…」: a label longer than the trigger wraps and the trigger grows
// from the field height, so the reader always sees the whole value they picked.
const triggerClass =
    "flex min-h-field w-full min-w-0 items-center justify-between gap-2 rounded-control border border-line-strong bg-raised px-2 py-0.5 text-left text-ui leading-snug text-fg-1 outline-none select-none transition-[background-color,border-color] duration-(--ui-dur-fast) ease-standard hover:bg-hover data-popup-open:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-danger pointer-coarse:min-h-touch data-placeholder:text-fg-4 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";
const valueClass = 'flex min-w-0 flex-1 items-center gap-2 text-left [overflow-wrap:anywhere]';
const positionerClass = 'isolate z-(--ui-z-popup) outline-none';
const popupClass =
    'ui-dropdown-popup w-(--anchor-width) origin-(--transform-origin) overflow-x-hidden overflow-y-auto overscroll-contain rounded-overlay border border-line bg-popover p-1 text-fg-1 shadow-e3 duration-(--ui-dur-popover) ease-standard data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0';
const itemClass =
    "relative flex min-h-row w-full cursor-default items-center gap-2 rounded-control py-1 pr-7 pl-2 text-ui text-fg-1 outline-none select-none pointer-coarse:min-h-touch data-highlighted:bg-hover data-disabled:cursor-not-allowed data-disabled:text-fg-4 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";
const itemTextClass = 'flex min-w-0 flex-1 items-center gap-2 whitespace-normal [overflow-wrap:anywhere]';
const groupLabelClass = 'px-2 py-1 text-label text-fg-3 whitespace-normal [overflow-wrap:anywhere]';
const indicatorClass = 'pointer-events-none absolute right-2 flex size-4 items-center justify-center text-accent-ink';

/** Select root. Pass `items` plus the selected `value` and `onValueChange`. */
const Select = SelectPrimitive.Root;

function SelectValue({className, ...props}: SelectPrimitive.Value.Props) {
    return <SelectPrimitive.Value data-slot="select-value" className={cn(valueClass, className)} {...props} />;
}

/** The closed control: field height, control border, raised surface. */
function SelectTrigger({className, children, ...props}: SelectPrimitive.Trigger.Props) {
    return (
        <SelectPrimitive.Trigger data-slot="select-trigger" className={cn(triggerClass, className)} {...props}>
            {children}
            <SelectPrimitive.Icon data-slot="select-icon" className="shrink-0 text-fg-3">
                <ChevronDown />
            </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
    );
}

type SelectContentProps = SelectPrimitive.Popup.Props &
    Pick<SelectPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset' | 'alignItemWithTrigger'>;
/** The open list. It opens below the trigger by default and keeps the trigger's width. */
function SelectContent({
    className,
    children,
    side = 'bottom',
    sideOffset = 4,
    align = 'start',
    alignOffset = 0,
    alignItemWithTrigger = false,
    ...props
}: SelectContentProps) {
    return (
        <SelectPrimitive.Portal>
            <SelectPrimitive.Positioner
                side={side}
                sideOffset={sideOffset}
                align={align}
                alignOffset={alignOffset}
                alignItemWithTrigger={alignItemWithTrigger}
                collisionPadding={8}
                className={positionerClass}
            >
                <SelectPrimitive.Popup data-slot="select-content" className={cn(popupClass, className)} {...props}>
                    <SelectPrimitive.List>{children}</SelectPrimitive.List>
                </SelectPrimitive.Popup>
            </SelectPrimitive.Positioner>
        </SelectPrimitive.Portal>
    );
}

/** One option. Named `SelectOption` because `SelectItem` in this file is the item shape of `SelectField`. */
function SelectOption({className, children, ...props}: SelectPrimitive.Item.Props) {
    return (
        <SelectPrimitive.Item data-slot="select-item" className={cn(itemClass, className)} {...props}>
            <SelectPrimitive.ItemText data-slot="select-item-text" className={itemTextClass}>
                {children}
            </SelectPrimitive.ItemText>
            <SelectPrimitive.ItemIndicator data-slot="select-item-indicator" render={<span className={indicatorClass} />}>
                <Check />
            </SelectPrimitive.ItemIndicator>
        </SelectPrimitive.Item>
    );
}

export interface SelectItem {
    value: string;
    label: React.ReactNode;
    icon?: React.ReactNode;
    group?: string;
    disabled?: boolean;
    /**
     * A short reason or unit shown at the right end of the row, e.g. why this option cannot be picked.
     * It is printed in the row rather than hidden behind hover, because the row that needs explaining
     * is usually the disabled one, and a disabled row takes no pointer events to hover with.
     */
    hint?: React.ReactNode;
    /** A second, smaller line under the label in the open list (e.g. every member a label sums up); it wraps instead of widening the list. */
    description?: React.ReactNode;
}
export interface SelectFieldProps {
    items: SelectItem[];
    value: string;
    onValueChange: (value: string) => void;
    id?: string;
    name?: string;
    label: string;
    disabled?: boolean;
    required?: boolean;
    className?: string;
    popupClassName?: string;
    portalContainer?: HTMLElement;
    /** Always search content directories, even while they contain fewer than eleven entries. */ searchable?: boolean;
    /** Bare control for a PropertyRow, named by the row's label; a choice longer than the row's control column wraps like any other. */
    inline?: boolean;
}

function labelText(label: React.ReactNode): string {
    if (typeof label === 'string' || typeof label === 'number') return String(label);
    if (Array.isArray(label)) return label.map(labelText).join('');
    if (React.isValidElement<{children?: React.ReactNode}>(label)) return labelText(label.props.children);
    return '';
}

/**
 * The same select from a list of items, for callers that only need one line of code. Items with a
 * `group` start a new labelled run. `portalContainer` keeps the list inside a modal dialog's top layer.
 */
export function SelectField({
    items,
    value,
    onValueChange,
    id,
    name,
    label,
    disabled = false,
    required = false,
    className,
    popupClassName,
    portalContainer,
    searchable = false,
    inline = false
}: SelectFieldProps) {
    const row = usePropertyControl(),
        fieldId = id ?? (inline ? row?.id : undefined),
        labelledBy = inline ? row?.labelledBy : undefined;
    const trigger = React.useRef<HTMLButtonElement>(null),
        [boundary, setBoundary] = React.useState<ReturnType<typeof panelBoundary>>();
    // Keep one public field API: every long list gets the existing searchable picker, including
    // callers maintained by another editor. Empty-string options are picks, never a clear action.
    if (searchable || items.length > 10)
        return (
            <Combobox
                items={items.map(item => ({
                    ...item,
                    label: labelText(item.label),
                    displayLabel: item.label,
                    secondary: item.description,
                    trailing: item.disabled ? undefined : item.hint,
                    title: item.disabled && typeof item.hint === 'string' ? item.hint : undefined
                }))}
                value={value}
                onValueChange={next => {
                    if (next !== null) onValueChange(next);
                }}
                label={label}
                placeholder={label}
                emptyText={t('roomEditorPage.noMatch')}
                clearLabel={t('site.worksClearSearch')}
                openLabel={label}
                clearable={false}
                hideLabel
                id={fieldId}
                name={name}
                required={required}
                disabled={disabled}
                className={cn(inline && 'w-full', className)}
                popupClassName={cn(inline && 'w-max min-w-[max(var(--anchor-width),14rem)] max-w-80', popupClassName)}
                portalContainer={portalContainer}
            />
        );
    const selected = items.find(item => item.value === value);
    const content = (item: SelectItem | undefined) => (
        <>
            {item?.icon}
            <span className="min-w-0 [overflow-wrap:anywhere]">{item?.label}</span>
        </>
    );
    return (
        <SelectPrimitive.Root
            items={items}
            value={value}
            onValueChange={next => {
                if (next !== null) onValueChange(next);
            }}
            onOpenChange={open => {
                if (open) setBoundary(panelBoundary(trigger.current));
            }}
            disabled={disabled}
            required={required}
            name={name}
        >
            <SelectPrimitive.Trigger
                ref={trigger}
                id={fieldId}
                data-slot="select-trigger"
                data-inline={inline || undefined}
                aria-label={labelledBy ? undefined : label}
                aria-labelledby={labelledBy}
                className={cn(triggerClass, className)}
            >
                <SelectPrimitive.Value data-slot="select-value" className={valueClass}>
                    {content(selected)}
                </SelectPrimitive.Value>
                <SelectPrimitive.Icon data-slot="select-icon" className="shrink-0 text-fg-3">
                    <ChevronDown />
                </SelectPrimitive.Icon>
            </SelectPrimitive.Trigger>
            <SelectPrimitive.Portal container={portalContainer}>
                <SelectPrimitive.Positioner
                    className={positionerClass}
                    sideOffset={6}
                    align="start"
                    alignItemWithTrigger={false}
                    collisionPadding={8}
                    collisionBoundary={boundary ?? 'clipping-ancestors'}
                >
                    <SelectPrimitive.Popup
                        data-slot="select-content"
                        className={cn(popupClass, inline && 'w-max min-w-[max(var(--anchor-width),12rem)] max-w-72', popupClassName)}
                    >
                        <SelectPrimitive.List>
                            {items.map((item, index) => (
                                <React.Fragment key={item.value}>
                                    {item.group && item.group !== items[index - 1]?.group && (
                                        <div data-slot="select-group-label" className={groupLabelClass} role="presentation">
                                            {item.group}
                                        </div>
                                    )}
                                    <SelectPrimitive.Item
                                        value={item.value}
                                        disabled={item.disabled}
                                        title={item.disabled && typeof item.hint === 'string' ? item.hint : undefined}
                                        data-slot="select-item"
                                        className={itemClass}
                                    >
                                        {item.description == null ? (
                                            <SelectPrimitive.ItemText data-slot="select-item-text" className={itemTextClass}>
                                                {content(item)}
                                            </SelectPrimitive.ItemText>
                                        ) : (
                                            <span className="flex min-w-0 flex-1 flex-col">
                                                <SelectPrimitive.ItemText data-slot="select-item-text" className={itemTextClass}>
                                                    {content(item)}
                                                </SelectPrimitive.ItemText>
                                                <span data-slot="select-item-description" className="text-label text-fg-3 [overflow-wrap:anywhere]">
                                                    {item.description}
                                                </span>
                                            </span>
                                        )}
                                        {!item.disabled && item.hint != null && (
                                            <span
                                                data-slot="select-item-hint"
                                                className="max-w-[45%] shrink-0 text-right text-label text-fg-3 whitespace-normal [overflow-wrap:anywhere]"
                                            >
                                                {item.hint}
                                            </span>
                                        )}
                                        <SelectPrimitive.ItemIndicator data-slot="select-item-indicator" render={<span className={indicatorClass} />}>
                                            <Check />
                                        </SelectPrimitive.ItemIndicator>
                                    </SelectPrimitive.Item>
                                </React.Fragment>
                            ))}
                        </SelectPrimitive.List>
                    </SelectPrimitive.Popup>
                </SelectPrimitive.Positioner>
            </SelectPrimitive.Portal>
        </SelectPrimitive.Root>
    );
}

export {Select, SelectTrigger, SelectValue, SelectContent, SelectOption};
