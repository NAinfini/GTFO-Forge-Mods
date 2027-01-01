import {useMemo, useRef} from 'react';
import {useAssistantLink} from '../../shared/editor/assistant/assistant-host.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import type {WeaponPropertyProfileProject} from '../../forge/weapon/weapon-property-profiles.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {createBehaviorAssistant} from './logic-assistant.ts';
import type {LogicWorkspaceState} from './logic-workspace.tsx';

/** What the link reads of the open behavior's session: the behavior workshop's own session, or the map's behavior overlay, whose context
 *  writes back into the host work through the host's one write. The overlay names the level it edits in; the workshop names the
 *  behavior as it was opened, which a module body's changes are counted against. */
interface BehaviorAssistantSession {
    key: string;
    signal: AbortSignal;
    bus: {get(): {ws: LogicWorkspaceState; level?: MapProject | null; weapon?: WeaponPropertyProfileProject | null; baseline?: GraphDocument | null} | null};
}

/** Hands the open behavior to the page commands. */
export function BehaviorAssistantLink({context, session}: {context: EditorContext<GraphDocument>; session: BehaviorAssistantSession}) {
    const contextRef = useRef(context),
        sessionRef = useRef(session),
        live = useRef(context.document);
    contextRef.current = context;
    sessionRef.current = session;
    live.current = context.document;
    const workshop = useMemo(
        () =>
            createBehaviorAssistant({
                key: session.key,
                signal: session.signal,
                live,
                context: () => contextRef.current,
                workspace: () => sessionRef.current.bus.get()?.ws,
                weapon: () => sessionRef.current.bus.get()?.weapon ?? null,
                level: () => sessionRef.current.bus.get()?.level ?? null,
                baseline: () => sessionRef.current.bus.get()?.baseline ?? null
            }),
        [session.key, session.signal]
    );
    useAssistantLink(workshop);
    return null;
}
