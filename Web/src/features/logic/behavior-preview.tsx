import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider} from '@xyflow/react';
import {useLogicWorkspace} from './logic-workspace.tsx';
import {LogicCanvas} from './logic-canvas.tsx';
import {LogicInspector} from './logic-inspector.tsx';
import {logicErrorMessage} from './logic-errors.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import {validateAuthoringProject} from '../../forge/authoring-projects.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {mountAuthoringPreview} from '../../shared/ui/authoring-preview.ts';
import type {LibraryProject} from '../../shared/storage/project-library.ts';
import {documentKeyId} from '../../shared/storage/document-store.ts';

/** A shared behaviour, read-only: the same canvas and inspector as the editor. */
function BehaviorPreview(props: {document: GraphDocument; signal: AbortSignal}) {
    return (
        <ReactFlowProvider>
            <BehaviorPreviewView {...props} />
        </ReactFlowProvider>
    );
}
function BehaviorPreviewView({document, signal}: {document: GraphDocument; signal: AbortSignal}) {
    const [selected, onSelect] = useState<string | null>(null);
    const ws = useLogicWorkspace({
        document,
        disabled: true,
        selected,
        onSelect,
        onChange: () => {},
        onError: error => notify(logicErrorMessage(error, document), {id: 'logic-error'}),
        signal,
        // A separate React root without the router: opening a module body is an ordinary page load of the behaviour editor.
        onOpenDocument: key => location.assign('/logic?document=' + encodeURIComponent(documentKeyId(key)))
    });
    return (
        <div className="logic-editor authoring-behavior-preview h-auto!">
            <div className="logic-preview-frame [&_[data-slot=inspector]]:border-l [&_[data-slot=inspector]]:border-edge-hair">
                <div className="logic-preview-stage">
                    <LogicCanvas ws={ws} />
                </div>
                <LogicInspector ws={ws} />
            </div>
        </div>
    );
}
/** 行为与复合模块条目的只读预览：社区页、发布框与已发布条目选择器共用。 */
export function mountBehaviorPreview(host: HTMLElement, item: LibraryProject) {
    return mountAuthoringPreview(host, async (host, signal, own) => {
        if (item.kind !== 'behavior' && item.kind !== 'behavior-module') throw Error('Invalid behavior project kind');
        const graphDocument = await validateAuthoringProject(item.kind, item.project);
        signal.throwIfAborted();
        host.replaceChildren();
        const canvas = window.document.createElement('div');
        host.append(canvas);
        const root = createRoot(canvas);
        // The caller may itself be unmounting React. Keep this root's DOM intact
        // until that commit finishes, even if the caller clears its own host.
        own(() => {
            canvas.remove();
            queueMicrotask(() => root.unmount());
        });
        root.render(<BehaviorPreview document={graphDocument} signal={signal} />);
    });
}
