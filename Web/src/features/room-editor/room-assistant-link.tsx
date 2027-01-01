import * as React from 'react';
import {useAssistantLink} from '../../shared/editor/assistant/assistant-host.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {roomAssistantView, type RoomViewHost} from './room-assistant-view.ts';
import type {RoomCommandEnv} from '../../forge/room/commands/room-command-context.ts';
import type {RoomDraftSource} from './room-draft-source.ts';
import {createRoomAssistant} from './room-assistant.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';

/** Hands the open work of the room workshop to the page commands. The shell makes a new context on every change,
 *  so the assistant reads the newest one through a ref. */
export function RoomAssistantLink({
    context,
    source,
    signal,
    canvas,
    flyToMarker,
    shown,
    modelBox,
    exportModel,
    backup
}: {
    context: EditorContext<RoomDocument>;
    source: RoomDraftSource;
    signal: AbortSignal;
    canvas: RoomViewHost['canvas'];
    flyToMarker: RoomViewHost['flyToMarker'];
    shown: RoomViewHost['shown'];
    modelBox: RoomCommandEnv['modelBox'];
    exportModel: (document: RoomDocument, ids: readonly string[]) => Promise<{model: string; name: string}>;
    backup: (document: RoomDocument) => Promise<void>;
}) {
    const {name} = useModelPartNames();
    const latest = React.useRef({context, exportModel, name, backup, canvas, flyToMarker, shown});
    latest.current = {context, exportModel, name, backup, canvas, flyToMarker, shown};
    const workshop = React.useMemo(
        () =>
            createRoomAssistant({
                source,
                signal,
                context: () => latest.current.context,
                modelBox,
                view: roomAssistantView({
                    document: () => source.latest(),
                    canvas: () => latest.current.canvas(),
                    select: ids => latest.current.context.select(ids),
                    flyToMarker: id => latest.current.flyToMarker(id),
                    shown: {get: () => latest.current.shown.get(), set: value => latest.current.shown.set(value)}
                }),
                exportModel: ids => latest.current.exportModel(source.latest(), ids),
                partName: entry => latest.current.name(entry),
                backup: () => latest.current.backup(source.latest())
            }),
        [source, signal, modelBox]
    );
    useAssistantLink(workshop);
    return null;
}
