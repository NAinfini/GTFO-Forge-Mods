import * as React from 'react';
import type {ComposedModel} from '../../forge/composed-model.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {useAssistantLink} from '../../shared/editor/assistant/assistant-host.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import type {ModelCommandEnv} from './commands/model-command-context.ts';
import {createModelAssistant} from './model-assistant.ts';

/** Hands the open work of the model workshop to the page commands. The shell makes a new context on every change,
 *  so the assistant reads the newest one through a ref. */
export function ModelAssistantLink({
    context,
    env,
    signal,
    library,
    names,
    frame
}: {
    context: EditorContext<ComposedModel>;
    env: ModelCommandEnv;
    signal: AbortSignal;
    library: readonly ModelLibraryEntry[];
    names: (model: ComposedModel) => ReadonlyMap<string, string>;
    frame: () => void;
}) {
    const naming = useModelPartNames();
    const latest = React.useRef({context, env, library, names, frame, name: naming.name});
    latest.current = {context, env, library, names, frame, name: naming.name};
    const workshop = React.useMemo(
        () =>
            createModelAssistant({
                context: () => latest.current.context,
                signal,
                env: {
                    entry: id => latest.current.env.entry(id),
                    placement: () => latest.current.env.placement(),
                    box: id => latest.current.env.box(id),
                    loadWork: id => latest.current.env.loadWork(id)
                },
                library: () => latest.current.library,
                names: model => latest.current.names(model),
                entryName: entry => latest.current.name(entry),
                frame: () => latest.current.frame()
            }),
        [signal]
    );
    useAssistantLink(workshop);
    return null;
}
