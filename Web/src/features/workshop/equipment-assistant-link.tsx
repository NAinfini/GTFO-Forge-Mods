import * as React from 'react';
import type {EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {useAssistantLink} from '../../shared/editor/assistant/assistant-host.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import type {EquipmentCommandEnv} from './commands/equipment-command-context.ts';
import {createEquipmentAssistant} from './equipment-assistant.ts';

/** Hands the open work of the equipment workshop (weapons and consumables) to the page commands. The shell makes a new
 *  context on every change, so the assistant reads the newest one through a ref. */
export function EquipmentAssistantLink<T extends EquipmentProject>({
    context,
    env,
    documentKey,
    signal,
    locate,
    backup
}: {
    context: EditorContext<T>;
    env: EquipmentCommandEnv;
    documentKey: string;
    signal: AbortSignal;
    locate: (field: string) => void;
    backup: (state: T) => Promise<void>;
}) {
    const latest = React.useRef({context, locate, backup});
    latest.current = {context, locate, backup};
    const workshop = React.useMemo(
        () =>
            createEquipmentAssistant({
                // Commands keep the item's kind (a weapon stays a weapon), so the editor of one kind hands its context to the shared assistant.
                context: () => latest.current.context as unknown as EditorContext<EquipmentProject>,
                env,
                signal,
                documentKey,
                locate: field => latest.current.locate(field),
                backup: () => latest.current.backup(latest.current.context.latest())
            }),
        [env, signal, documentKey]
    );
    useAssistantLink(workshop);
    return null;
}
