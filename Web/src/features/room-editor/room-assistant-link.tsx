import * as React from 'react';
import {useAssistantLink} from '../../shared/editor/assistant/assistant-host.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import type {RoomDraftSource} from './room-draft-source.ts';
import {createRoomAssistant} from './room-assistant.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';

/** Hands the open work of the room workshop to the page commands. The shell makes a new context on every change,
 *  so the assistant reads the newest one through a ref. */
export function RoomAssistantLink({
    context,
    source,
    signal,
    frame,
    drawn,
    exportModel,
    backup
}: {
    context: EditorContext<RoomDocument>;
    source: RoomDraftSource;
    signal: AbortSignal;
    frame: (ids: string[] | null) => void;
    drawn: (id: string) => boolean;
    exportModel: (document: RoomDocument, ids: readonly string[]) => Promise<string>;
    backup: (document: RoomDocument) => Promise<void>;
}) {
    const {name} = useModelPartNames();
    const latest = React.useRef({context, frame, drawn, exportModel, name, backup});
    latest.current = {context, frame, drawn, exportModel, name, backup};
    const workshop = React.useMemo(
        () =>
            createRoomAssistant({
                source,
                signal,
                context: () => latest.current.context,
                frame: ids => latest.current.frame(ids),
                drawn: id => latest.current.drawn(id),
                exportModel: ids => latest.current.exportModel(source.latest(), ids),
                partName: entry => latest.current.name(entry),
                backup: () => latest.current.backup(source.latest())
            }),
        [source, signal]
    );
    useAssistantLink(workshop);
    return null;
}
