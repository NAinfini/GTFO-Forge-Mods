import * as React from 'react';
import {Collapsible as CollapsiblePrimitive} from '@base-ui/react/collapsible';
import {ChevronDown, ChevronRight, CircleAlert, Info, TriangleAlert} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {Button} from './button.tsx';
import {collapsiblePanelClass} from './collapsible.tsx';
import {FieldHelp} from './field-help.tsx';
import {Switch} from './switch.tsx';

// The pieces of a side panel besides the property row (the panel redesign, rules 1, 4 and 6):
//   PanelBody    — the column of sections; 18px between sections, nothing else separates them.
//   PanelSection — a title row (count, ⓘ, a switch for a toggle-gated group, icon-only ＋ / ⋯) and its rows.
//                  No divider, no inset box; only an "advanced" group may collapse, closed by default, never nested.
//   SummaryRow   — label, one-line value and ›: the whole row opens the dialog that holds the long content.
//   PanelWarning — an icon and one wrapping sentence: the only notice a panel keeps (warning, error or a neutral hint).

/** The panel's column of sections. The inspector page already pads it; the left edge of every label
 *  lines up with the panel header's. */
export function PanelBody({className, ...props}: React.ComponentProps<'div'>) {
    return <div data-slot="panel-body" className={cn('grid min-w-0 content-start gap-3', className)} {...props} />;
}

interface PanelSectionToggle {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    disabled?: boolean;
}

export interface PanelSectionProps extends Omit<React.ComponentProps<'section'>, 'title' | 'ref'> {
    /** Leave out for the first, unnamed group of a panel. */
    title?: React.ReactNode;
    /** How many rows or items the group holds, small and muted after the title. */
    count?: React.ReactNode;
    /** The ⓘ after the title: a string, or a `HelpBody`. */
    help?: React.ReactNode;
    /** A toggle-gated group: the switch sits in the title row and the rows show only while it is on. */
    toggle?: PanelSectionToggle;
    /** Icon-only buttons (＋, ⋯) at the right end of the title row. */
    actions?: React.ReactNode;
    /** Only for an "advanced"-type group: it collapses, closed unless `defaultOpen`. */
    collapsible?: boolean;
    defaultOpen?: boolean;
    /** Visual surface: `plain` matches flat panels/dialogs; `card` frames a group in the right inspector. */
    variant?: 'plain' | 'card';
}

const titleClass = 'flex min-h-[26px] min-w-0 items-center gap-1.5 text-label font-semibold text-fg-1';
const cardTitleClass = 'flex min-h-8 min-w-0 items-center gap-1.5 border-b border-line/50 bg-chrome/35 px-2.5 py-1 text-ui-sm font-medium text-fg-2';

/** One group of a panel. */
export function PanelSection({
    title,
    count,
    help,
    toggle,
    actions,
    collapsible = false,
    defaultOpen = false,
    variant = 'plain',
    className,
    children,
    ...props
}: PanelSectionProps) {
    const card = variant === 'card';
    const sectionClass = card ? 'grid min-w-0 overflow-hidden rounded-control border border-line/70 bg-raised/35' : 'grid min-w-0 gap-0.5';
    const headerClass = card ? cardTitleClass : titleClass;
    const titleId = React.useId();
    const heading = title != null && (
        <h3 id={titleId} className="m-0 min-w-0 whitespace-normal [overflow-wrap:anywhere] text-inherit">
            {title}
        </h3>
    );
    const extras = (
        <>
            {count != null && (
                <span data-slot="panel-section-count" className="shrink-0 font-normal tabular-nums text-fg-4">
                    {count}
                </span>
            )}
            {help != null && <FieldHelp text={help} />}
        </>
    );
    const trailing = (actions != null || toggle) && (
        <span className="ml-auto flex shrink-0 items-center gap-0.5">
            {actions}
            {toggle && (
                <Switch
                    size="sm"
                    checked={toggle.checked}
                    disabled={toggle.disabled}
                    aria-labelledby={title != null ? titleId : undefined}
                    onCheckedChange={checked => toggle.onCheckedChange(checked)}
                    className="ml-1"
                />
            )}
        </span>
    );
    const rows = (
        <div data-slot="panel-section-rows" className={cn('grid min-w-0', card ? 'gap-1.5 p-2.5' : 'gap-0.5')}>
            {children}
        </div>
    );
    if (collapsible)
        return (
            <CollapsiblePrimitive.Root
                defaultOpen={defaultOpen}
                render={<section />}
                data-slot="panel-section"
                data-collapsible=""
                data-variant={variant}
                aria-labelledby={title != null ? titleId : undefined}
                className={cn(sectionClass, className)}
                {...props}
            >
                <div className={headerClass}>
                    <CollapsiblePrimitive.Trigger className="group/section -mx-1 flex min-w-0 items-center gap-1 rounded-control px-1 text-left text-inherit outline-none hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent">
                        {heading}
                        <ChevronDown
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-fg-4 transition-transform duration-(--ui-dur-fast) ease-standard group-data-panel-open/section:rotate-180"
                        />
                    </CollapsiblePrimitive.Trigger>
                    {extras}
                    {trailing}
                </div>
                <CollapsiblePrimitive.Panel className={collapsiblePanelClass}>{rows}</CollapsiblePrimitive.Panel>
            </CollapsiblePrimitive.Root>
        );
    return (
        <section
            data-slot="panel-section"
            data-variant={variant}
            aria-labelledby={title != null ? titleId : undefined}
            className={cn(sectionClass, className)}
            {...props}
        >
            {(title != null || trailing) && (
                <div className={headerClass}>
                    {heading}
                    {extras}
                    {trailing}
                </div>
            )}
            {(!toggle || toggle.checked) && rows}
        </section>
    );
}

export interface SummaryRowProps extends Omit<React.ComponentProps<'button'>, 'children' | 'value'> {
    label: React.ReactNode;
    /** The current value in one line — counts and problems go here (「3 圈 · 警报」「24 项 · 填了 1 项」). */
    value?: React.ReactNode;
    /** `warn` colours the value when what it summarises has a problem. */
    tone?: 'default' | 'warn';
}

/** A row that stands for content kept in a dialog: label, value, ›. The whole row is the button. */
export function SummaryRow({label, value, tone = 'default', className, ...props}: SummaryRowProps) {
    return (
        <button
            type="button"
            data-slot="summary-row"
            className={cn(
                '-mx-1.5 grid min-h-8 w-[calc(100%+0.75rem)] min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-control px-1.5 text-left text-ui outline-none',
                'transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent',
                'disabled:pointer-events-none disabled:opacity-45 pointer-coarse:min-h-touch',
                className
            )}
            {...props}
        >
            <span data-slot="summary-row-label" className="min-w-0 whitespace-normal [overflow-wrap:anywhere] text-fg-2">
                {label}
            </span>
            <span data-slot="summary-row-value" className={cn('min-w-0 truncate text-right tabular-nums', tone === 'warn' ? 'text-warn' : 'text-fg-1')}>
                {value}
            </span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-3" />
        </button>
    );
}

export interface PanelWarningProps {
    /** One sentence; it wraps on a narrow panel instead of being cut off. */
    children: string;
    /** `info` is a neutral hint about a value (a game limit, a rounding), not a problem. */
    tone?: 'warn' | 'danger' | 'info';
    /** One way out, e.g. 定位 or 恢复原位: a small link-style button at the end of the first line. */
    action?: {label: string; onClick: () => void; disabled?: boolean};
    className?: string;
}

const panelNoticeTone = {
    warn: {Icon: TriangleAlert, ink: 'text-warn'},
    danger: {Icon: CircleAlert, ink: 'text-danger-ink'},
    info: {Icon: Info, ink: 'text-info-ink'}
} as const;

/** The one notice a panel keeps under a row: a warning, an error or a short neutral hint. The icon and the
 *  action stay on the first line; the sentence wraps beside them. */
export function PanelWarning({children, tone = 'warn', action, className, ...props}: PanelWarningProps & Omit<React.ComponentProps<'div'>, 'children'>) {
    const {Icon, ink} = panelNoticeTone[tone];
    return (
        <div
            data-slot="panel-warning"
            data-tone={tone}
            role={tone === 'danger' ? 'alert' : 'status'}
            className={cn('flex min-h-row min-w-0 items-start gap-1.5 py-[calc((var(--spacing-row)_-_1lh)/2)] text-ui-sm', ink, className)}
            {...props}
        >
            <span aria-hidden="true" className="flex h-[1lh] shrink-0 items-center">
                <Icon className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
            {action && (
                <Button variant="link" size="xs" className="h-[1lh] shrink-0 text-ui-sm" disabled={action.disabled} onClick={action.onClick}>
                    {action.label}
                </Button>
            )}
        </div>
    );
}
