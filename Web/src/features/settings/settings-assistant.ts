import {t, getLanguage, languages, setLanguage} from '../../shared/i18n/i18n.ts';
import {getPreferences, setPreference} from '../../shared/lib/preferences.ts';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';
import {errorMessage} from '../../forge/json.ts';

// The settings page's tools for page commands: the display and controls settings only. Each one is set by the function the page's own control calls
// (setPreference, setLanguage, the theme request). Backup, restore, the recycle bin, saved-data deletion and the lounge profile stay with the page's buttons.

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
        reducedMotion: preferences.reducedMotion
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
    reducedMotion: 'reducedMotion'
} as const;

export function useSettingsAssistant() {
    useAssistantPage({
        page: 'settings',
        summary: async () => '[Open page]\nSettings page. Display and controls now: ' + JSON.stringify(shown()) + '.\n\n[Request]',
        data: shown,
        run: async ({name, input}) => {
            const line = t('assistant.page.' + name.replace('_', '.'));
            if (name === 'settings_read') return toolDone(shown(), line);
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
