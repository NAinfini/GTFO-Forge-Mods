import {
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    PointMenu
} from '../../shared/ui/menu.tsx';

export interface MenuEntry {
    id: string;
    label: string;
    /** Unavailable right now (a taken seat, an opened box); `reason` says why in a few characters. */
    disabled?: boolean;
    reason?: string;
    run?: () => void;
    /** A nested list (emotes, rooms to walk to). */
    entries?: readonly MenuEntry[];
}
export interface LoungeMenuModel {
    title: string;
    /** A short state line under the title (when a hacked box locks again). */
    note?: string;
    entries: readonly MenuEntry[];
    x: number;
    y: number;
}

function Rows({entries}: {entries: readonly MenuEntry[]}) {
    return (
        <>
            {entries.map(entry =>
                entry.entries ? (
                    <DropdownMenuSub key={entry.id}>
                        <DropdownMenuSubTrigger disabled={entry.disabled}>{entry.label}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                            <Rows entries={entry.entries} />
                        </DropdownMenuSubContent>
                    </DropdownMenuSub>
                ) : (
                    <DropdownMenuItem key={entry.id} disabled={entry.disabled} reason={entry.disabled ? entry.reason : undefined} onClick={() => entry.run?.()}>
                        {entry.label}
                    </DropdownMenuItem>
                )
            )}
        </>
    );
}

/**
 * The right-click / long-press menu of the scene, opened at the pointer (page coordinates). It lists only what
 * the object or person really supports; choosing an entry walks there first (see interactions.ts).
 */
export function LoungeMenu({menu, onClose}: {menu: LoungeMenuModel | null; onClose: () => void}) {
    return (
        <PointMenu
            open={!!menu}
            onOpenChange={open => {
                if (!open) onClose();
            }}
            point={menu ? {x: menu.x, y: menu.y} : null}
        >
            {menu && (
                <>
                    <DropdownMenuGroup>
                        <DropdownMenuLabel>
                            {menu.title}
                            {menu.note && <span className="block text-ui-sm font-normal text-fg-3">{menu.note}</span>}
                        </DropdownMenuLabel>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <Rows entries={menu.entries} />
                </>
            )}
        </PointMenu>
    );
}
