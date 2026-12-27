import * as React from 'react';
import {t} from '../i18n/i18n.ts';
import {Button} from '../ui/button.tsx';
import {Empty} from '../ui/empty.tsx';

type WorkshopPage = 'settings' | 'triggers' | 'relations';

export function WorkshopInspectorEmpty({page, description}: {page: WorkshopPage; description?: React.ReactNode}) {
    return <Empty variant="inline" title={t('editorShell.inspectorEmpty.' + page)} description={description} />;
}

function InspectorContent({page, render}: {page: WorkshopPage; render: () => React.ReactNode}) {
    return render() ?? <WorkshopInspectorEmpty page={page} />;
}

/** One editor panel that failed to render shows a retry in its place instead of taking the whole editor down;
 *  `onFailure` lets the shell also move away from a remembered panel that keeps failing. */
export class PanelFailure extends React.Component<{children: React.ReactNode; retry: () => void; onFailure?: (error: Error) => void}, {failed: boolean}> {
    state = {failed: false};
    static getDerivedStateFromError() {
        return {failed: true};
    }
    componentDidCatch(error: Error, info: React.ErrorInfo) {
        console.error('Editor panel could not render', error, info.componentStack);
        this.props.onFailure?.(error);
    }
    render() {
        return this.state.failed ? (
            <div role="alert">
                <Empty
                    variant="inline"
                    title={t('editorShell.inspectorFailed')}
                    actions={
                        <Button variant="outline" size="sm" onClick={this.props.retry}>
                            {t('documents.retry')}
                        </Button>
                    }
                />
            </div>
        ) : (
            this.props.children
        );
    }
}

export function WorkshopInspector({page, render, scopeName}: {page: WorkshopPage; render: () => React.ReactNode; scopeName?: string}) {
    const [attempt, retry] = React.useReducer((value: number) => value + 1, 0);
    return (
        <div data-workshop-inspector-page={page} className="min-w-0">
            {page !== 'settings' && scopeName && (
                <p data-inspector-scope="whole" className="mb-3 text-ui-sm text-fg-3">
                    {t('editorShell.inspectorWholeWork', {name: scopeName})}
                </p>
            )}
            <PanelFailure key={attempt} retry={retry}>
                <InspectorContent page={page} render={render} />
            </PanelFailure>
        </div>
    );
}
