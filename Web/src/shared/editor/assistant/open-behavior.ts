import {currentLink, waitFor} from './assistant-host.ts';
import {toolDone, toolRefused, type AssistantToolResult} from './assistant-workshop.ts';

/** The page-command key of a behavior opened on top of its host work, by the behavior document's id. */
export const hostedBehaviorKey = (behavior: string) => JSON.stringify(['hosted-behavior', behavior]);

/** Opens a behavior mounted on the open work, as its row does, and returns once the behavior tools answer for it. */
export async function openMountedBehavior(
    mounted: {mount: string; behavior: string; name: string},
    open: (mount: string) => void,
    line: string,
    signal: AbortSignal
): Promise<AssistantToolResult> {
    open(mounted.mount);
    const key = hostedBehaviorKey(mounted.behavior);
    const link = await waitFor(() => (currentLink()?.workshop.documentKey() === key ? true : null), 30000, signal);
    if (!link) return toolRefused('FAILED', 'The behavior editor did not open within 30 seconds; call the same tool again', line);
    return toolDone({opened: true, scope: 'behavior', mount: mounted.mount, name: mounted.name}, line);
}
