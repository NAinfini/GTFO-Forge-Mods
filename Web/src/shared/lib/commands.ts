// Every action a reader can reach without hunting for its button (FORGE-FRAMEWORK §3.6): the Ctrl K
// palette lists these, the `?` sheet shows the ones that have a chord, and shortcuts.ts runs them
// from the keyboard. The registry is a module-level store rather than a context, because the site
// shell and an editor register into the same list from opposite ends of the tree.
//
// A command carries its own words. Nothing here reads the dictionary: the caller knows which
// namespace its wording lives in, and a kit module that guessed would have to know all of them.

export interface Command {
    /** Stable name of the action, e.g. `map.toggleExplorer`; registering the same id again replaces it. */
    id: string;
    /** What the reader sees in the palette and in the shortcut sheet. */
    label: string;
    /** Heading this command is listed under, already in the reader's language. */
    group: string;
    /** Extra words the palette's search matches, e.g. an older name for the same action. */
    keywords?: string;
    /** The chord that runs it, spelled as shortcuts.ts reads it ("Ctrl+K", "Shift+Delete", "?"). */
    shortcut?: string;
    /** Why it cannot run right now. Its presence disables the row, and the palette shows the reason. */
    disabledReason?: string;
    /** Destructive commands use the same danger variant as menu and palette rows. */
    variant?: 'default' | 'danger';
    run: () => void;
}

const byId = new Map<string, Command>();

/**
 * Add commands for as long as the caller keeps them; the returned function takes them back out.
 * Only the exact objects that were added are removed, so a second registration of the same id
 * survives the first one's cleanup.
 */
export function registerCommands(commands: readonly Command[]): () => void {
    for (const command of commands) byId.set(command.id, command);
    return () => {
        for (const command of commands) if (byId.get(command.id) === command) byId.delete(command.id);
    };
}
