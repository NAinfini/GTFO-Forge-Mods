import {cloneForgeSnapshot, errorMessage} from '../../forge/json.ts';
import {collectExportReceipt, type ExportReceipt} from './export-receipt.ts';
import {hasBlocker, type EditorProblem} from './problems.tsx';
import {preparePackDraft, savePackDraft} from './content-pack-draft.ts';
import type {ExportDefinition, ExportDestination, ExportDestinationId, ExportProgress} from './export-stepper.tsx';

// A page command exports through the export dialog's own definition, so a script or the player's AI exports exactly as the dialog does, with its
// check and its run: the same function for every editor that uses the shell's dialog (the map's own `export_package` stays with the map for its
// profile and scope choices). What the author must still confirm in the dialog (the community destination) is only opened here, never run.

/** What a command may fill in on a content pack's identity, the fields the dialog's pack step shows. */
export interface PackIdentityInput {
    team?: string;
    name?: string;
    displayName?: string;
    description?: string;
    entry?: string;
    version?: string;
}
const identityFields = ['team', 'name', 'displayName', 'description', 'entry', 'version'] as const;

/** The editor's export dialog as a page command reaches it. */
export interface ShellExports {
    /** Whether the dialog offers this destination for the open work. */
    has(destination: ExportDestinationId): boolean;
    /** Opens the dialog on the destination; the author confirms in it. */
    open(destination: ExportDestinationId): void;
    /** The dialog's check and run of one destination, with the identity fields given filled in first. */
    run(destination: ExportDestinationId, signal: AbortSignal, identity?: PackIdentityInput): Promise<ExportOutcome>;
}
export type ExportOutcome = {ok: true; receipt: ExportReceipt} | {ok: false; code: 'UNAVAILABLE' | 'WAITING' | 'BLOCKED' | 'FAILED'; message: string};

/** The check every destination without its own check shares: the definition's, else the editor's. The dialog and the commands both call it. */
export function defaultExportProblems<D>(
    definition: ExportDefinition<D>,
    document: D,
    scope: string | null,
    editorCheck: (document: D) => readonly EditorProblem[]
): readonly EditorProblem[] {
    return definition.check ? definition.check(document, scope) : editorCheck(document);
}

/** The run both the dialog and the commands make: export a copy of the document, collect the receipt, and hand the content ids the run assigned back
 *  to the editor. */
export function runExport<D>(
    definition: ExportDefinition<D>,
    target: ExportDestination<D>,
    document: D,
    scope: string | null,
    onEdit: ((change: (document: D) => D) => void) | undefined,
    onProgress?: (progress: ExportProgress) => void
): Promise<ExportReceipt> {
    const keep = definition.keepContentIds;
    return collectExportReceipt(
        () => target.run(cloneForgeSnapshot(document), scope, onProgress),
        ({contentIds}) => {
            if (contentIds && keep) onEdit?.(current => keep(current, contentIds));
        }
    );
}

/** Checks and runs one destination of a shell editor's export definition. A backup is never checked, as in the dialog. */
export async function runDestination<D>(
    definition: ExportDefinition<D>,
    destination: ExportDestinationId,
    document: D,
    editorCheck: (document: D) => readonly EditorProblem[],
    signal: AbortSignal,
    onEdit: (change: (document: D) => D) => void,
    identity?: PackIdentityInput,
    onProgress?: (progress: ExportProgress) => void
): Promise<ExportOutcome> {
    const target = definition.destinations[destination];
    if (!target) return {ok: false, code: 'UNAVAILABLE', message: 'This work is not exported to ' + destination};
    if (target.unavailable) return {ok: false, code: 'UNAVAILABLE', message: target.unavailable};
    try {
        if (destination !== 'backup') {
            if (target.loading !== undefined) return {ok: false, code: 'WAITING', message: target.loading};
            const problems = target.check ? await target.check(document, null, signal) : defaultExportProblems(definition, document, null, editorCheck);
            if (hasBlocker(problems))
                return {
                    ok: false,
                    code: 'BLOCKED',
                    message: problems
                        .filter(problem => problem.severity === 'blocker')
                        .map(problem => problem.message)
                        .join('\n')
                };
        }
        if (identity && target.identity) {
            const {draft, itemName, domain} = target.identity(document);
            for (const field of identityFields) {
                const value = identity[field];
                if (value !== undefined) draft[field] = value;
            }
            preparePackDraft(draft, itemName, domain);
            savePackDraft(draft);
        }
        return {ok: true, receipt: await runExport(definition, target, document, null, onEdit, onProgress)};
    } catch (error) {
        return {ok: false, code: 'FAILED', message: errorMessage(error)};
    }
}
