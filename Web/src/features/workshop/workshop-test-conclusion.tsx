import {staleRunText, useStoredRun} from '../../shared/editor/use-stored-run.ts';
import {storedRunVerdict} from '../../shared/storage/pack-test-results.ts';
import {languageTag, t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {LoadingCard} from '../../shared/ui/loading-state.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {equipmentText} from './equipment-copy.ts';

/** The latest script result imported for this work's package. Only the whole equipment owns this verdict; part selection never inherits it. */
export function WorkshopTestConclusion({projectKey}: {projectKey: string}) {
    const {view, refresh} = useStoredRun('weapon:' + projectKey);
    return (
        <PanelSection title={equipmentText('testConclusionTitle')} data-workshop-test-conclusion={view.kind}>
            {view.kind === 'loading' ? (
                <LoadingCard label={equipmentText('testConclusionLoading')} className="min-h-0 py-2" />
            ) : view.kind === 'found' ? (
                <>
                    <p className="m-0 text-ui text-fg-1" data-workshop-test-verdict={storedRunVerdict(view.stored.run)}>
                        {t('packTest.run.verdict.' + storedRunVerdict(view.stored.run))}
                    </p>
                    <p className="m-0 text-ui-sm text-fg-3">
                        {t('packTest.run.summary', view.stored.run.summary)}{' '}
                        {t('equipmentAuthoring.testConclusionTime', {time: new Date(view.stored.importedAt).toLocaleString(languageTag())})}
                    </p>
                    {view.stored.run.rows.some(row => !row.ok) && (
                        <ul className="m-0 grid gap-1 pl-4 text-ui-sm text-fg-2">
                            {view.stored.run.rows
                                .filter(row => !row.ok)
                                .slice(0, 5)
                                .map(row => (
                                    <li key={row.line}>
                                        <code>{row.text}</code>
                                    </li>
                                ))}
                        </ul>
                    )}
                </>
            ) : (
                <p role="status" className="m-0 text-ui-sm text-fg-3">
                    {view.kind === 'stale' ? staleRunText(view) : t('equipmentAuthoring.testConclusion.' + view.kind)}
                </p>
            )}
            <Button variant="outline" size="sm" onClick={refresh}>
                {equipmentText('testConclusionRefresh')}
            </Button>
        </PanelSection>
    );
}
