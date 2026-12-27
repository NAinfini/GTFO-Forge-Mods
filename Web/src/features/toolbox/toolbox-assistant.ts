import {useEffect, useRef} from 'react';
import {useNavigate} from '@tanstack/react-router';
import {t} from '../../shared/i18n/i18n.ts';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';

// The tools page's tools for page commands. Each tool on the page hands over a handle while it is mounted (the calculator, the randomizer); the page's
// host sets them through it, as the page's own pickers and buttons do, and reads back what the page now shows.

/** What the damage calculator offers page commands: its choices, a change of any of its inputs, and its result as on screen. */
export interface DamageHandle {
    options(query: string): unknown;
    /** Sets what is given and returns what it did not know (an unknown weapon, enemy or part), or null. */
    set(input: Record<string, unknown>): string | null;
    result(): unknown;
}
export interface RollHandle {
    roll(): void;
    result(): unknown;
}
type Handles = {damage: DamageHandle | null; randomizer: RollHandle | null};
const handles: Handles = {damage: null, randomizer: null};

/** A tool's half: its handle while it is mounted; the latest render answers. */
export function useToolHandle<K extends keyof Handles>(tool: K, handle: NonNullable<Handles[K]>) {
    const latest = useRef(handle);
    latest.current = handle;
    useEffect(() => {
        const own = {
            ...Object.fromEntries(
                Object.keys(handle).map(key => [
                    key,
                    (...args: unknown[]) => (latest.current as unknown as Record<string, (...args: unknown[]) => unknown>)[key]!(...args)
                ])
            )
        } as unknown as NonNullable<Handles[K]>;
        handles[tool] = own;
        return () => {
            if (handles[tool] === own) handles[tool] = null;
        };
    }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Two frames: the page has drawn what was just set. */
const drawn = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
/** The tool's handle once its tab is shown (after the page moved there), or null. */
async function handleOf<K extends keyof Handles>(tool: K, signal: AbortSignal): Promise<Handles[K]> {
    for (let tries = 0; tries < 100 && !handles[tool] && !signal.aborted; tries++) await new Promise(resolve => setTimeout(resolve, 100));
    return handles[tool];
}

/** The tools page's half: its tools, while the page is open. `tool` is the tab on screen. */
export function useToolboxAssistant(tool: keyof Handles) {
    const navigate = useNavigate();
    const show = async <K extends keyof Handles>(target: K, signal: AbortSignal): Promise<Handles[K]> => {
        if (tool !== target) await navigate({to: '/tools', search: {tool: target}});
        return handleOf(target, signal);
    };
    useAssistantPage({
        page: 'tools',
        summary: async () => '[Open page]\nTools page, ' + (tool === 'damage' ? 'damage calculator' : 'randomizer') + ' shown.\n\n[Request]',
        data: () => (tool === 'damage' ? (handles.damage?.result() ?? null) : (handles.randomizer?.result() ?? null)),
        run: async ({name, input}, signal) => {
            const line = t('assistant.page.' + name.replace('_', '.'));
            if (name === 'tools_options' || name === 'tools_damage') {
                const damage = await show('damage', signal);
                if (!damage) return toolRefused('FAILED', 'The damage calculator did not open', line, t('assistant.site.notReady'));
                if (name === 'tools_options') return toolDone(damage.options(typeof input.query === 'string' ? input.query : ''), line);
                // A new weapon or enemy starts the calculator over: its distance and accuracy are set once it is back.
                const {distance, accuracy, sleeping, part, ...pair} = input;
                let unknown = damage.set(pair);
                if (!unknown) {
                    await drawn();
                    unknown = (await handleOf('damage', signal))?.set({distance, accuracy, sleeping, part}) ?? null;
                }
                if (unknown) return toolRefused('NOT_FOUND', unknown, line);
                await drawn();
                return toolDone(handles.damage?.result() ?? null, line);
            }
            if (name === 'tools_roll') {
                const randomizer = await show('randomizer', signal);
                if (!randomizer) return toolRefused('FAILED', 'The randomizer did not open', line, t('assistant.site.notReady'));
                randomizer.roll();
                await drawn();
                return toolDone(handles.randomizer?.result() ?? null, line);
            }
            return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, line);
        }
    });
}
