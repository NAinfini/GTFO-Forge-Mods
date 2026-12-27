import {getLanguage, t} from '../../i18n/i18n.ts';
import {desktopHost, type GameLogLine, type GameLogView} from '../../desktop-host.ts';
import {recentErrors} from '../../lib/recent-errors.ts';
import {getSession} from '../../lib/session.ts';
import {errorMessage} from '../../../forge/json.ts';
import {redactReport} from '../../../forge/problem-report.ts';
import type {ProblemReport} from '../../../forge/api-contract.ts';
import {textOf, toolDone, toolRefused, type AssistantToolResult} from './assistant-workshop.ts';
import {showProblemReport} from './problem-report-dialog.tsx';

// site_report and site_gameLog (contract §3.7). site_report gathers what this page and the local workshop can tell about a problem, takes the
// private parts out (Web/src/forge/problem-report.ts) and opens the window where the author reads all of it; only that window sends it, when
// the author presses Send (problem-report-dialog.tsx). site_gameLog reads the game log of the workshop's chosen profile, read only.

declare const __FORGE_VERSION__: string;

/** How many game-log lines a report carries, newest last: the size of the excerpt, not a limit on the log. */
const reportGameLines = 200;
const unavailable = (why: string) => ({unavailable: why});
const notInWorkshop = () => unavailable(t('assistant.report.notInWorkshop'));
/** A Forge line that names a diagnostic code: a token of the registry's code form (`authoring.layout-record-failed`, `gen-cell-owner-conflict`)
 *  at its start, or right after the plugin's own name. */
const codeLine = /(?:^|^[\w ]+:\s)[A-Za-z][A-Za-z0-9]*(?:[._-][A-Za-z0-9]+)+(?=[:\s=]|$)/;
const severe = (line: GameLogLine) => line.level === 'Fatal' || line.level === 'Error';
/** The lines a report and site_gameLog keep: errors, warnings, and the Forge lines that carry a diagnostic code. */
const kept = (line: GameLogLine, level: 'error' | 'warning' | 'all' = 'warning') =>
    severe(line) ||
    (level !== 'error' && line.level === 'Warning') ||
    (level !== 'error' && /forge/i.test(line.source) && (level === 'all' || codeLine.test(line.text)));

/** The build of the page: its version and the file name of the bundle it runs (a deployment's hashed entry). */
function siteBuild() {
    let build: string;
    try {
        build = new URL(import.meta.url).pathname.split('/').pop() || import.meta.url;
    } catch {
        build = import.meta.url;
    }
    return {version: __FORGE_VERSION__, build, page: location.pathname, language: getLanguage(), userAgent: navigator.userAgent};
}

/** What the workshop's side of the report holds, or why each part is missing. */
async function workshopSide() {
    const host = desktopHost();
    if (!host) return {workshop: notInWorkshop(), mods: notInWorkshop(), workshopLog: notInWorkshop(), gameLog: notInWorkshop()};
    let materials;
    try {
        materials = await host.reportMaterials();
    } catch (error) {
        const why = unavailable(t('assistant.report.hostFailed', {reason: errorMessage(error)}));
        return {workshop: why, mods: why, workshopLog: why, gameLog: why};
    }
    const game = materials.gameLog;
    const gameLog =
        'unavailable' in game
            ? game
            : game.profile === null
              ? unavailable(t('assistant.report.noProfile'))
              : !game.exists
                ? unavailable(t('assistant.report.noGameLog', {log: game.log}))
                : {
                      log: game.log,
                      written: game.written,
                      stale: game.stale,
                      verdicts: game.verdicts,
                      lines: game.lines.filter(line => kept(line)).slice(-reportGameLines)
                  };
    return {workshop: materials.workshop, mods: materials.mods, workshopLog: materials.appLog, gameLog};
}

/** site_report: prepares the report and opens its window. Never throws; sends nothing. */
export async function prepareProblemReport(input: Record<string, unknown>): Promise<AssistantToolResult & {change: boolean}> {
    const text = t('assistant.report.step');
    const summary = textOf(input.summary).trim();
    if (!summary) return {change: false, ...toolRefused('BAD_ARGS', 'summary must say what went wrong', text, t('assistant.report.noSummary'))};
    const list = (value: unknown) => (Array.isArray(value) ? value.map(textOf).filter(Boolean) : []);
    const session = await getSession().catch(() => null);
    const gathered = {site: siteBuild(), ...(await workshopSide()), recentErrors: recentErrors()};
    // The account's name is taken out too; the workshop already took out this computer's user name and home folder.
    const report: ProblemReport = redactReport(
        {
            summary,
            steps: list(input.steps),
            expected: textOf(input.expected),
            actual: textOf(input.actual),
            works: list(input.works),
            gathered
        },
        {names: session?.user.name ? [session.user.name] : []}
    );
    showProblemReport(report);
    const missing = Object.fromEntries(
        Object.entries(gathered).flatMap(([key, value]) => (value && typeof value === 'object' && 'unavailable' in value ? [[key, value.unavailable]] : []))
    );
    return {
        change: false,
        ...toolDone(
            {
                prepared: true,
                awaiting: 'the player reads the whole report in the window that opened and presses Send, or closes it; nothing is sent before that',
                signedIn: !!session,
                ...(Object.keys(missing).length ? {unavailable: missing} : {})
            },
            t('assistant.report.prepared')
        )
    };
}

/** site_gameLog: the chosen profile's game log, read only. Never throws. */
export async function readGameLog(input: Record<string, unknown>): Promise<AssistantToolResult & {change: boolean}> {
    const text = t('assistant.report.gameLogStep');
    const host = desktopHost();
    if (!host)
        return {
            change: false,
            ...toolRefused('UNAVAILABLE', 'The game log is read by the local map workshop only.', text, t('assistant.report.notInWorkshop'))
        };
    let game: GameLogView;
    try {
        game = await host.gameLog();
    } catch (error) {
        return {change: false, ...toolRefused('FAILED', errorMessage(error), text, errorMessage(error))};
    }
    if (game.profile === null)
        return {change: false, ...toolRefused('NO_PROFILE', 'No game profile is chosen in the workshop settings.', text, t('assistant.report.noProfile'))};
    const level = input.level === 'error' || input.level === 'all' ? input.level : 'warning';
    const limit = typeof input.limit === 'number' && input.limit > 0 ? Math.floor(input.limit) : 100;
    const lines = game.lines.filter(line => kept(line, level));
    return {
        change: false,
        ...toolDone(
            {
                profile: game.profile,
                log: game.log,
                exists: game.exists,
                written: game.written,
                stale: game.stale,
                verdicts: game.verdicts,
                total: lines.length,
                lines: lines.slice(-limit)
            },
            text
        )
    };
}
