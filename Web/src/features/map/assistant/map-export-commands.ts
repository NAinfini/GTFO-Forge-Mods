import {t} from '../../../shared/i18n/i18n.ts';
import {cloneForgeSnapshot, errorMessage} from '../../../forge/json.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import {collectExportReceipt} from '../../../shared/editor/export-receipt.ts';
import {desktopHost} from '../../../shared/desktop-host.ts';
import {textOf, toolDone, toolRefused, type AssistantToolResult} from '../../../shared/editor/assistant/assistant-workshop.ts';
import type {ExportDefinition, ExportDestinationId} from '../../../shared/editor/export-stepper.tsx';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {MapState} from '../state/map-state.ts';
import type {MapPackageUi} from '../export/map-package-dialog.tsx';

// The page tools export_check, export_package and export_lastReload (Web/src/forge/map/commands/map-export-tools.ts):
// they export through the export dialog's own definition, which the open map editor registers here, so a script or the player's AI
// exports exactly as the dialog does, without a second path.

interface MapExportEntry {
    definition: ExportDefinition<MapRundown>;
    /** The dialog's own choices for a scope (profile, save without a dialog). */
    ui: (scope: string | null) => MapPackageUi;
    /** A level page: the dialog offers the whole Rundown or this level. */
    levelScoped: boolean;
    /** The dialog's check of the game package, on reads it awaits itself (the author's enemy works read as reviewed, as opening the dialog
     *  does; equipment, sentry tools and level resources read fresh), so a read still in flight is never reported as a result. */
    check: (rundown: MapRundown, scope: string | null) => Promise<EditorProblem[]>;
    /** Why the package cannot be named yet (no team, a bad name, the version used up), as the dialog's package step says it; null when it can. */
    packageProblem: (rundown: MapRundown, scope: string | null, reload: boolean) => string | null;
}
const entries = new WeakMap<MapState, MapExportEntry>();

/** The open map editor's export definition, as its export dialog uses it; returns the unregister. */
export function registerMapExport(state: MapState, entry: MapExportEntry): () => void {
    entries.set(state, entry);
    return () => {
        if (entries.get(state) === entry) entries.delete(state);
    };
}

const stepText = (name: string) => t(('mapEditor.assistantStep.' + name) as never);
const modeDestination: Record<string, ExportDestinationId> = {reload: 'reload', package: 'mod', backup: 'backup'};
const problemRow = (problem: EditorProblem) => ({
    id: problem.id,
    severity: problem.severity,
    message: problem.message,
    ...(typeof problem.where === 'string' ? {where: problem.where} : {})
});

export function mapExportReads(state: MapState): Record<string, (input: Record<string, unknown>) => Promise<AssistantToolResult>> {
    const entry = () => entries.get(state);
    const scopeOf = (input: Record<string, unknown>, current: MapExportEntry): string | null => {
        const scope = textOf(input.scope) || 'rundown';
        return current.levelScoped ? scope : null;
    };
    /** The export check, with the package step's naming problem first (a script names the package with rundown_setPackage). A row still
     *  reading its data (readState loading) is waiting, not a blocker, as forge.check() reports it. */
    async function check(current: MapExportEntry, rundown: MapRundown, scope: string | null, reload: boolean) {
        const problems = await current.check(rundown, scope),
            named = current.packageProblem(rundown, scope, reload);
        const rows = named ? [{id: 'rundown:package-identity', severity: 'blocker' as const, message: named}, ...problems] : problems;
        const pending = (problem: EditorProblem) => problem.readState === 'loading';
        return {
            waiting: rows.filter(pending),
            blocking: rows.filter(problem => !pending(problem) && problem.severity === 'blocker'),
            warnings: rows.filter(problem => !pending(problem) && problem.severity !== 'blocker')
        };
    }
    const noExport = (name: string) => toolRefused('NO_DOCUMENT', 'No Rundown or level is open in the map editor', stepText(name));

    return {
        export_check: async input => {
            const current = entry(),
                rundown = state.doc.rundown;
            if (!current || !rundown) return noExport('export_check');
            let result;
            try {
                result = await check(current, rundown, scopeOf(input, current), false);
            } catch (error) {
                return toolRefused('FAILED', errorMessage(error), stepText('export_check'));
            }
            return toolDone(
                {
                    waiting: result.waiting.length ? result.waiting.map(problem => problem.message) : null,
                    blocking: result.blocking.map(problemRow),
                    warnings: result.warnings.map(problemRow)
                },
                stepText('export_check')
            );
        },
        export_package: async input => {
            const name = 'export_package';
            const current = entry(),
                rundown = state.doc.rundown;
            if (!current || !rundown) return noExport(name);
            const destination = modeDestination[textOf(input.mode)];
            if (!destination) return toolRefused('BAD_ARGS', 'mode is reload, package or backup', stepText(name));
            const target = current.definition.destinations[destination];
            if (!target) return toolRefused('UNAVAILABLE', t('mapPackageUi.reloadWorkshopOnly'), stepText(name));
            const scope = scopeOf(input, current),
                ui = current.ui(scope);
            if (destination === 'reload') {
                const host = desktopHost();
                if (!host) return toolRefused('UNAVAILABLE', t('mapPackageUi.reloadWorkshopOnly'), stepText(name));
                const profile = textOf(input.profile) || (await host.reloadProfiles()).profile;
                if (!profile) return toolRefused('NO_PROFILE', t('mapPackageUi.reloadNoProfile'), stepText(name));
                ui.profile = profile;
            }
            // The dialog refuses to export while its check is running or has blockers; so does the command. A backup is never checked.
            if (destination !== 'backup') {
                let result;
                try {
                    result = await check(current, rundown, scope, destination === 'reload');
                } catch (error) {
                    return toolRefused('FAILED', errorMessage(error), stepText(name));
                }
                const lines = (rows: readonly EditorProblem[]) => rows.map(problem => problem.message).join('\n');
                if (result.waiting.length) return toolRefused('WAITING', lines(result.waiting), stepText(name));
                if (result.blocking.length) return toolRefused('BLOCKED', lines(result.blocking), stepText(name));
            }
            const ask = ui.ask;
            ui.ask = false;
            try {
                const receipt = await collectExportReceipt(() => target.run(cloneForgeSnapshot(rundown), scope));
                return toolDone(
                    {
                        files: receipt.files,
                        dependencies: receipt.dependencies,
                        removedResources: receipt.removedResources.map(row => row.id),
                        reload: receipt.reload
                    },
                    stepText(name)
                );
            } catch (error) {
                return toolRefused('FAILED', errorMessage(error), stepText(name));
            } finally {
                ui.ask = ask;
            }
        },
        export_lastReload: async () => {
            const host = desktopHost();
            if (!host) return toolRefused('UNAVAILABLE', t('mapPackageUi.reloadWorkshopOnly'), stepText('export_lastReload'));
            return toolDone(await host.lastReload(), stepText('export_lastReload'));
        }
    };
}
