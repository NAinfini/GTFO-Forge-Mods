import {ReactFlowProvider} from '@xyflow/react';
import {EditorShell} from '../../shared/editor/shell.tsx';
import type {DocumentStore} from '../../shared/storage/document-store.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import {LogicSessionProvider, useBehaviorDefinition, useLogicSession, type LogicSession} from './logic-editor.tsx';

export function BehaviorEditor({
    store,
    documentKey,
    files,
    signal,
    onBack
}: {
    store: DocumentStore<GraphDocument>;
    documentKey: string;
    files: LogicSession['files'];
    signal: AbortSignal;
    onBack: () => void;
}) {
    const session = useLogicSession(documentKey, signal, files);
    const definition = useBehaviorDefinition(store, documentKey, session, onBack);
    return (
        <ReactFlowProvider>
            <LogicSessionProvider value={session}>
                <EditorShell definition={definition} />
            </LogicSessionProvider>
        </ReactFlowProvider>
    );
}
