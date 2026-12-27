import * as React from 'react';
import {ContextMenu as ContextMenuPrimitive} from '@base-ui/react/context-menu';
import {Menu as MenuPrimitive} from '@base-ui/react/menu';
import {Check, ChevronRight} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {useFloatingLayer} from './floating-layers.ts';
import {Kbd, KbdGroup} from './kbd.tsx';
import {Tooltip, TooltipContent, TooltipTrigger} from './tooltip.tsx';

// Every menu of the site (FORGE-FRAMEWORK §3.6): menu background, row-height items, overlay radius and
// menu elevation. Item styling is written once here; the context menu renders the same item
// components, because Base UI's context menu and menu parts are the same components.

// The menubar builds its menus from these same two surfaces, so a menu looks the same whether it
// hangs off a button or off a bar.
const menuPositionerClass = 'isolate z-(--ui-z-popup) outline-none';

// A menu is 12–18rem wide and every row is one line (the panel redesign's menu rule): a long reason goes
// into the row's `reason` (≤6 characters) and its tooltip, never into the row itself.
const menuPopupClass =
    'ui-dropdown-popup w-max min-w-48 max-w-72 origin-(--transform-origin) overflow-x-hidden overflow-y-auto overscroll-contain rounded-overlay border border-line bg-menu p-1 text-fg-1 shadow-e3 outline-none ease-standard duration-(--ui-dur-popover) data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95';

const itemClass =
    "relative flex min-h-row min-w-0 cursor-default items-center gap-2 rounded-control px-2 py-1 text-ui whitespace-normal outline-none select-none [overflow-wrap:anywhere] pointer-coarse:min-h-touch data-disabled:pointer-events-none data-disabled:text-fg-4 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";
const itemVariant = {
    default: 'text-fg-1 data-highlighted:bg-hover',
    // Red before the pointer arrives, solid red under it — the same signal as the destructive buttons.
    danger: 'text-danger-ink data-disabled:text-danger-ink data-disabled:opacity-45 data-highlighted:bg-danger data-highlighted:text-danger-contrast data-highlighted:[&_[data-slot=dropdown-menu-shortcut]]:text-danger-contrast'
} as const;

function itemClasses(variant: keyof typeof itemVariant, className?: string) {
    return cn(itemClass, itemVariant[variant], className);
}

// Base UI also accepts a state function for className; these rows are composed here, so the wrappers
// take text and the state form stays with the raw Base UI parts.
type MenuItemProps = Omit<MenuPrimitive.Item.Props, 'className'> & {
    className?: string;
    variant?: keyof typeof itemVariant;
    shortcut?: React.ReactNode;
    /** Why a disabled row cannot be used, in at most six characters, muted at the right end (「缺入口门」). */
    reason?: string;
    /** The full explanation and the way out, shown in a tooltip while the pointer or focus is on the row. */
    reasonDetail?: string;
};
type MenuCheckboxItemProps = Omit<MenuPrimitive.CheckboxItem.Props, 'className'> & {className?: string};
type MenuRadioItemProps = Omit<MenuPrimitive.RadioItem.Props, 'className'> & {className?: string};
type MenuSubTriggerProps = Omit<MenuPrimitive.SubmenuTrigger.Props, 'className'> & {className?: string};

// Every menu root registers with floating-layers while open, so a dialog that opens closes it (a menu sits above dialogs).
function DropdownMenu({open, defaultOpen, onOpenChange, ...props}: MenuPrimitive.Root.Props) {
    const layer = useFloatingLayer<MenuPrimitive.Root.Actions, MenuPrimitive.Root.ChangeEventDetails>(open, onOpenChange, defaultOpen);
    return (
        <MenuPrimitive.Root
            data-slot="dropdown-menu"
            open={open}
            defaultOpen={defaultOpen}
            {...props}
            actionsRef={layer.actionsRef}
            onOpenChange={layer.onOpenChange}
        />
    );
}

function DropdownMenuTrigger({...props}: MenuPrimitive.Trigger.Props) {
    return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

function DropdownMenuContent({
    className,
    align = 'start',
    alignOffset = 0,
    side = 'bottom',
    sideOffset = 4,
    ...props
}: MenuPrimitive.Popup.Props & Pick<MenuPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'>) {
    return (
        <MenuPrimitive.Portal>
            <MenuPrimitive.Positioner
                align={align}
                alignOffset={alignOffset}
                side={side}
                sideOffset={sideOffset}
                collisionPadding={8}
                className={menuPositionerClass}
            >
                <MenuPrimitive.Popup data-slot="dropdown-menu-content" className={cn(menuPopupClass, className)} {...props} />
            </MenuPrimitive.Positioner>
        </MenuPrimitive.Portal>
    );
}

/** A row of the menu. `variant="danger"` marks the one destructive choice; `shortcut` takes keycaps.
 *  A disabled row with a `reason` says why at its right end; `reasonDetail` adds the tooltip with the
 *  whole explanation, and keeps the row hoverable and reachable by the arrow keys so the tooltip can open
 *  under the pointer and under keyboard focus. */
function DropdownMenuItem({className, variant = 'default', shortcut, reason, reasonDetail, children, ...props}: MenuItemProps) {
    const disabled = props.disabled === true,
        explained = disabled && reason != null,
        detailed = disabled && reasonDetail != null;
    const row = (
        <MenuPrimitive.Item
            data-slot="dropdown-menu-item"
            data-variant={variant}
            data-reason={explained || detailed || undefined}
            className={itemClasses(variant, cn(detailed && 'data-disabled:pointer-events-auto', className))}
            {...props}
        >
            {children}
            {explained ? (
                <span data-slot="dropdown-menu-reason" className="ml-auto shrink-0 pl-4 text-ui-sm whitespace-nowrap text-fg-4">
                    {reason}
                </span>
            ) : (
                shortcut && (
                    <span data-slot="dropdown-menu-shortcut" className="ml-auto flex shrink-0 items-center gap-1 pl-4 text-fg-3">
                        {shortcut}
                    </span>
                )
            )}
        </MenuPrimitive.Item>
    );
    return detailed ? <ReasonTooltip row={row} detail={reasonDetail} /> : row;
}

/** The whole reason of a disabled row, beside the menu, while the pointer or keyboard focus is on the row. */
function ReasonTooltip({row, detail}: {row: React.ReactElement; detail: React.ReactNode}) {
    return (
        <Tooltip>
            <TooltipTrigger render={row} />
            <TooltipContent side="right" layout="rich">
                {detail}
            </TooltipContent>
        </Tooltip>
    );
}

/** One object-level action for a ⋯ menu: the shape the inspector header, list rows and trees share. */
interface MenuAction {
    id: string;
    label: string;
    icon?: React.ReactNode;
    shortcut?: React.ReactNode;
    /** Destructive: always listed last, after a separator. */
    danger?: boolean;
    disabled?: boolean;
    /** See DropdownMenuItem: at most six characters, and the full sentence in `reasonDetail`. */
    reason?: string;
    reasonDetail?: string;
    run: () => void;
    /** Hooks for tests and page styles, e.g. `{'data-room-delete-part':''}`. */
    data?: Record<`data-${string}`, string>;
}

/** The rows of a ⋯ menu from a list of actions: the safe ones in the given order, then a separator and
 *  the destructive ones, so a caller cannot put 删除 in the middle of a menu. */
function MenuActionItems({actions}: {actions: readonly MenuAction[]}) {
    const safe = actions.filter(action => !action.danger),
        danger = actions.filter(action => action.danger);
    const row = (action: MenuAction) => (
        <DropdownMenuItem
            key={action.id}
            {...action.data}
            data-menu-action={action.id}
            variant={action.danger ? 'danger' : 'default'}
            disabled={action.disabled}
            reason={action.reason}
            reasonDetail={action.reasonDetail}
            shortcut={action.shortcut}
            onClick={() => action.run()}
        >
            {action.icon}
            <span className="min-w-0 truncate">{action.label}</span>
        </DropdownMenuItem>
    );
    return (
        <>
            {safe.map(row)}
            {safe.length > 0 && danger.length > 0 && <DropdownMenuSeparator />}
            {danger.map(row)}
        </>
    );
}

/** One row of a menu written as data, so the same definition builds the same menu wherever the object is
 *  right-clicked (a tree row and the canvas). A row either runs (`run`), cannot run and says why (`blocked`),
 *  or opens a submenu (`children`). */
interface MenuItemDefinition {
    type?: 'item';
    id: string;
    label: string;
    icon?: React.ReactNode;
    /** Keys at the end of the row, written as the reader presses them: 'F', 'Ctrl+D', 'Del'. */
    shortcut?: string;
    run?: () => void;
    /** Why the row cannot be used, as a whole sentence with the way out. The row stays in the menu, greyed,
     *  and shows this while the pointer or keyboard focus is on it. */
    blocked?: string;
    /** At most six characters at the row's end for a blocked row (「缺入口门」); without it the end keeps the shortcut. */
    blockedShort?: string;
    danger?: boolean;
    /** A choice that is on now (the current door type): a check at the row's end. */
    checked?: boolean;
    children?: readonly MenuEntryDefinition[];
    /** Hooks for tests and page styles. */
    data?: Record<`data-${string}`, string>;
}
interface MenuSeparatorDefinition {
    type: 'separator';
    id?: string;
}
type MenuEntryDefinition = MenuItemDefinition | MenuSeparatorDefinition;
/** A whole menu: an optional heading line (「已选 2 个房间 · 区域 5、区域 6」) and its rows. */
interface MenuDefinition {
    header?: {title: string; detail?: string; icon?: React.ReactNode};
    entries: readonly MenuEntryDefinition[];
}

const isSeparator = (entry: MenuEntryDefinition): entry is MenuSeparatorDefinition => entry.type === 'separator';

/** Rows left out by a condition leave their separators behind: drop the ones at either end and the doubled ones. */
function tidyEntries(entries: readonly MenuEntryDefinition[]): MenuEntryDefinition[] {
    const out: MenuEntryDefinition[] = [];
    for (const entry of entries) if (!isSeparator(entry) || (out.length > 0 && !isSeparator(out.at(-1)!))) out.push(entry);
    while (out.length && isSeparator(out.at(-1)!)) out.pop();
    return out;
}

function ShortcutKeys({shortcut}: {shortcut: string}) {
    return (
        <KbdGroup>
            {shortcut.split('+').map((key, index) => (
                <Kbd key={index}>{key.trim()}</Kbd>
            ))}
        </KbdGroup>
    );
}

/** The heading line of a menu: what the menu acts on. Not a row, so the arrow keys pass it by. */
function MenuHeader({title, detail, icon}: {title: string; detail?: string; icon?: React.ReactNode}) {
    return (
        <div
            data-slot="menu-header"
            className="-mx-1 -mt-1 mb-1 flex min-w-0 items-center gap-2 border-b border-line px-3 py-2 text-ui-sm [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-fg-3"
        >
            {icon}
            <span className="shrink-0 font-semibold text-fg-1">{title}</span>
            {detail && <span className="min-w-0 truncate text-fg-3">{detail}</span>}
        </div>
    );
}

function DefinedRow({entry}: {entry: MenuItemDefinition}) {
    const blocked = entry.blocked !== undefined;
    if (!blocked && !entry.children && !entry.run) throw Error(`Menu entry ${entry.id} has neither run, blocked nor children`);
    if (entry.children && !blocked)
        return (
            <DropdownMenuSub>
                <DropdownMenuSubTrigger {...entry.data} data-menu-entry={entry.id}>
                    {entry.icon}
                    <span className="min-w-0 truncate">{entry.label}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                    <MenuEntries entries={entry.children} />
                </DropdownMenuSubContent>
            </DropdownMenuSub>
        );
    const run = () => {
        if (blocked) throw Error(`Blocked menu entry ${entry.id} was invoked`);
        entry.run?.();
    };
    const end = entry.checked ? <Check className="size-3.5 text-accent-ink" /> : entry.shortcut ? <ShortcutKeys shortcut={entry.shortcut} /> : undefined;
    return (
        <DropdownMenuItem
            {...entry.data}
            data-menu-entry={entry.id}
            role={entry.checked !== undefined ? 'menuitemradio' : undefined}
            aria-checked={entry.checked}
            variant={entry.danger ? 'danger' : 'default'}
            disabled={blocked}
            reason={entry.blockedShort}
            reasonDetail={entry.blocked}
            shortcut={end}
            onClick={run}
        >
            {entry.icon}
            <span className="min-w-0 truncate">{entry.label}</span>
        </DropdownMenuItem>
    );
}

/** The rows of a menu definition, inside any menu surface (ContextMenuContent, PointMenu, DropdownMenuContent).
 *  Rows keep the definition's order; separators come from the definition. */
function MenuEntries({entries}: {entries: readonly MenuEntryDefinition[]}) {
    return (
        <>
            {tidyEntries(entries).map((entry, index) =>
                isSeparator(entry) ? <DropdownMenuSeparator key={entry.id ?? 'separator:' + index} /> : <DefinedRow key={entry.id} entry={entry} />
            )}
        </>
    );
}

/** A whole menu definition: the heading line, then the rows. */
function DefinedMenu({menu}: {menu: MenuDefinition}) {
    return (
        <>
            {menu.header && <MenuHeader {...menu.header} />}
            <MenuEntries entries={menu.entries} />
        </>
    );
}

// A group label is only a label if something is labelled: Base UI throws when `GroupLabel` is
// rendered outside a `Group`. A menu whose every row belongs to one list still wants a heading, so
// the heading brings its own group rather than making every caller remember one.
const MenuGrouped = React.createContext(false);

/** Groups items under one label; Base UI needs the group for the label and the checkbox items. */
function DropdownMenuGroup({...props}: MenuPrimitive.Group.Props) {
    return (
        <MenuGrouped value={true}>
            <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
        </MenuGrouped>
    );
}

function DropdownMenuLabel({className, ...props}: MenuPrimitive.GroupLabel.Props) {
    const label = (
        <MenuPrimitive.GroupLabel
            data-slot="dropdown-menu-label"
            className={cn('px-2 py-1 text-label uppercase tracking-wide text-fg-4 [overflow-wrap:anywhere]', className)}
            {...props}
        />
    );
    return React.useContext(MenuGrouped) ? label : <MenuPrimitive.Group data-slot="dropdown-menu-group">{label}</MenuPrimitive.Group>;
}

function DropdownMenuSeparator({className, ...props}: MenuPrimitive.Separator.Props) {
    return <MenuPrimitive.Separator data-slot="dropdown-menu-separator" className={cn('-mx-1 my-1 h-px bg-line', className)} {...props} />;
}

function DropdownMenuCheckboxItem({className, children, ...props}: MenuCheckboxItemProps) {
    return (
        <MenuPrimitive.CheckboxItem data-slot="dropdown-menu-checkbox-item" className={itemClasses('default', cn('pr-8', className))} {...props}>
            {children}
            <MenuPrimitive.CheckboxItemIndicator
                data-slot="dropdown-menu-checkbox-item-indicator"
                className="absolute right-2 flex items-center text-accent-ink"
            >
                <Check className="size-3.5" />
            </MenuPrimitive.CheckboxItemIndicator>
        </MenuPrimitive.CheckboxItem>
    );
}

function DropdownMenuRadioGroup({...props}: MenuPrimitive.RadioGroup.Props) {
    return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}

function DropdownMenuRadioItem({className, children, ...props}: MenuRadioItemProps) {
    return (
        <MenuPrimitive.RadioItem data-slot="dropdown-menu-radio-item" className={itemClasses('default', cn('pr-8', className))} {...props}>
            {children}
            <MenuPrimitive.RadioItemIndicator data-slot="dropdown-menu-radio-item-indicator" className="absolute right-2 flex items-center text-accent-ink">
                <Check className="size-3.5" />
            </MenuPrimitive.RadioItemIndicator>
        </MenuPrimitive.RadioItem>
    );
}

function DropdownMenuSub({...props}: MenuPrimitive.SubmenuRoot.Props) {
    return <MenuPrimitive.SubmenuRoot {...props} />;
}

function DropdownMenuSubTrigger({className, children, ...props}: MenuSubTriggerProps) {
    return (
        <MenuPrimitive.SubmenuTrigger
            data-slot="dropdown-menu-sub-trigger"
            className={itemClasses('default', cn('data-popup-open:bg-hover', className))}
            {...props}
        >
            {children}
            <ChevronRight className="ml-auto size-3.5 text-fg-3" />
        </MenuPrimitive.SubmenuTrigger>
    );
}

function DropdownMenuSubContent({className, ...props}: MenuPrimitive.Popup.Props) {
    return (
        <DropdownMenuContent
            data-slot="dropdown-menu-sub-content"
            side="right"
            alignOffset={-4}
            sideOffset={0}
            className={cn('min-w-36', className)}
            {...props}
        />
    );
}

function ContextMenu({open, defaultOpen, onOpenChange, ...props}: ContextMenuPrimitive.Root.Props) {
    const layer = useFloatingLayer<ContextMenuPrimitive.Root.Actions, ContextMenuPrimitive.Root.ChangeEventDetails>(open, onOpenChange, defaultOpen);
    return (
        <ContextMenuPrimitive.Root
            data-slot="context-menu"
            open={open}
            defaultOpen={defaultOpen}
            {...props}
            actionsRef={layer.actionsRef}
            onOpenChange={layer.onOpenChange}
        />
    );
}

/** The right-click area. Base UI opens the menu at the pointer on right click and on long press. */
function ContextMenuTrigger({className, ...props}: ContextMenuPrimitive.Trigger.Props) {
    return <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" className={cn('select-none', className)} {...props} />;
}

/** Renders the DropdownMenu* items; Base UI's context menu parts are the menu parts. */
function ContextMenuContent({
    className,
    align = 'start',
    alignOffset = 0,
    side = 'bottom',
    sideOffset = 4,
    ...props
}: ContextMenuPrimitive.Popup.Props & Pick<ContextMenuPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'>) {
    return (
        <ContextMenuPrimitive.Portal>
            <ContextMenuPrimitive.Positioner
                align={align}
                alignOffset={alignOffset}
                side={side}
                sideOffset={sideOffset}
                collisionPadding={8}
                className={menuPositionerClass}
            >
                <ContextMenuPrimitive.Popup data-slot="context-menu-content" className={cn(menuPopupClass, className)} {...props} />
            </ContextMenuPrimitive.Positioner>
        </ContextMenuPrimitive.Portal>
    );
}

/** A zero-size virtual element at a screen point: the anchor Base UI positions a popup against. */
export type PointAnchor = {
    getBoundingClientRect: () => {x: number; y: number; width: number; height: number; top: number; right: number; bottom: number; left: number};
};
export function pointAnchor(point: {x: number; y: number}): PointAnchor {
    const {x, y} = point;
    return {getBoundingClientRect: () => ({x, y, width: 0, height: 0, top: y, right: x, bottom: y, left: x})};
}

/** A menu opened at a screen point: a viewport reports the coordinates, this shows the menu there.
 *  It is a context menu without a trigger: a plain triggerless menu root gets no floating-tree node, so Base UI
 *  takes its submenus for sibling menus and closes the root as soon as one opens. */
function PointMenu({
    open,
    onOpenChange,
    point,
    children
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    point: {x: number; y: number} | null;
    children: React.ReactNode;
}) {
    const lastPoint = React.useRef(point);
    React.useEffect(() => {
        if (point) lastPoint.current = point;
    }, [point]);
    // The closing animation keeps the last point, otherwise the menu loses its anchor while leaving.
    const anchor = point ?? lastPoint.current;
    const layer = useFloatingLayer<ContextMenuPrimitive.Root.Actions, ContextMenuPrimitive.Root.ChangeEventDetails>(open, next => onOpenChange(next));
    return (
        <ContextMenuPrimitive.Root open={open} actionsRef={layer.actionsRef} onOpenChange={layer.onOpenChange}>
            {anchor ? (
                <ContextMenuPrimitive.Portal>
                    <ContextMenuPrimitive.Positioner
                        anchor={() => pointAnchor(anchor)}
                        align="start"
                        side="bottom"
                        sideOffset={4}
                        collisionPadding={8}
                        className={menuPositionerClass}
                    >
                        <ContextMenuPrimitive.Popup data-slot="point-menu-content" className={menuPopupClass}>
                            {children}
                        </ContextMenuPrimitive.Popup>
                    </ContextMenuPrimitive.Positioner>
                </ContextMenuPrimitive.Portal>
            ) : null}
        </ContextMenuPrimitive.Root>
    );
}

export {
    menuPopupClass,
    menuPositionerClass,
    ContextMenu,
    ContextMenuContent,
    ContextMenuTrigger,
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
    DefinedMenu,
    MenuActionItems,
    PointMenu
};
export type {MenuAction, MenuDefinition, MenuEntryDefinition, MenuItemDefinition};
