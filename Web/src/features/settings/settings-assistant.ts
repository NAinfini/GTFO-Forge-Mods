import {t, getLanguage, languages, setLanguage} from '../../shared/i18n/i18n.ts';
import {getPreferences, setPreference} from '../../shared/lib/preferences.ts';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';
import type {localWorkSizes} from '../../shared/storage/local-works.ts';
import {errorMessage} from '../../forge/json.ts';
import {saveAllBackup} from './settings-data.ts';

// The settings page's tools for page commands: the display and controls settings. Each one is set by the function the page's own control calls
// (setPreference, setLanguage, the theme request), and the backup of every work. Restore, clearing the recycle bin, saved-data deletion and the lounge profile stay
// with the page's buttons.

const theme = () => document.documentElement.dataset.themePreference || 'dark';
const shown = () => {
    const preferences = getPreferences();
    return {
        language: getLanguage(),
        theme: theme(),
        textSize: preferences.textScale,
        comfortable: preferences.density === 'comfortable',
        fps: preferences.lowPower ? 30 : preferences.fps,
        lowPower: preferences.lowPower,
        autoplay: preferences.autoplay,
        rotateSpeed: preferences.rotateSpeed,
        zoomSpeed: preferences.zoomSpeed,
        reducedMotion: preferences.reducedMotion,
        backupReminderDays: preferences.backupReminderDays
    };
};
/** Setting name of the page tool to the preference it changes. */
const preferenceOf = {
    textSize: 'textScale',
    fps: 'fps',
    lowPower: 'lowPower',
    autoplay: 'autoplay',
    rotateSpeed: 'rotateSpeed',
    zoomSpeed: 'zoomSpeed',
    reducedMotion: 'reducedMotion',
    backupReminderDays: 'backupReminderDays'
} as const;
/** How many of the largest works settings_read names. */
const largestWorks = 10;
/** What the page of the local workshop knows of the works on this computer; the website's page keeps none. */
interface LocalWorks {
    storage(): Promise<{works: Awaited<ReturnType<typeof localWorkSizes>>; recycleBin: {count: number; bytes: number}; lastBackup: number | null}>;
}
async function storageFacts(local: LocalWorks) {
    const facts = await local.storage().catch((error: unknown) => ({unavailable: errorMessage(error)}));
    if ('unavailable' in facts) return facts;
    const {works, recycleBin, lastBackup} = facts,
        kinds = Object.values(works.usage);
    return {
        works: {count: kinds.reduce((sum, row) => sum + row.count, 0), bytes: kinds.reduce((sum, row) => sum + row.bytes, 0), byKind: works.usage},
        largest: works.works.slice(0, largestWorks).map(({kind, name, bytes}) => ({kind, name, bytes})),
        ...(works.failed ? {incomplete: 'One kind of work could not be read, so its numbers are missing'} : {}),
        recycleBin,
        lastBackup: lastBackup && new Date(lastBackup).toISOString()
    };
}

export function useSettingsAssistant(local?: LocalWorks) {
    useAssistantPage({
        page: 'settings',
        summary: async () => '[Open page]\nSettings page. Display and controls now: ' + JSON.stringify(shown()) + '.\n\n[Request]',
        data: shown,
        run: async ({name, input}) => {
            const line = t('assistant.page.' + name.replace('_', '.'));
            if (name === 'settings_read' || name === 'settings_backupAll')
                try {
                    if (name === 'settings_read') return toolDone({...shown(), ...(local ? {storage: await storageFacts(local)} : {})}, line);
                    if (!local) return toolRefused('INVALID', 'The website keeps no works to back up; they are in the local map workshop', line);
                    const {file, bytes, counts} = await saveAllBackup();
                    return toolDone({file, bytes, works: counts}, line);
                } catch (error) {
                    return toolRefused('FAILED', errorMessage(error), line);
                }
            if (name !== 'settings_set') return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, line);
            try {
                if (input.language !== undefined) {
                    if (!languages.some(row => row.code === input.language))
                        return toolRefused('BAD_ARGS', 'language must be one of ' + languages.map(row => row.code).join(', '), line);
                    await setLanguage(input.language);
                }
                if (input.theme !== undefined) {
                    if (input.theme !== 'dark' && input.theme !== 'light' && input.theme !== 'system')
                        return toolRefused('BAD_ARGS', 'theme must be dark, light or system', line);
                    window.dispatchEvent(new CustomEvent('forge-theme-request', {detail: input.theme}));
                }
                if (typeof input.comfortable === 'boolean') setPreference('density', input.comfortable ? 'comfortable' : 'compact');
                for (const [key, preference] of Object.entries(preferenceOf)) if (input[key] !== undefined) setPreference(preference, input[key]);
            } catch (error) {
                return toolRefused('FAILED', errorMessage(error), line);
            }
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
            return toolDone(shown(), line);
        }
    });
}
