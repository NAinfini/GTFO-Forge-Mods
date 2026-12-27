import {staleRunText, useStoredRun, type StoredRunView} from '../../shared/editor/use-stored-run.ts';
import {storedRunVerdict} from '../../shared/storage/pack-test-results.ts';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Popover, PopoverContent, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {cn} from '../../shared/lib/utils.ts';
import * as React from 'react';

/** 作品概览「来源」行右边的「游戏测试」：一个状态点加一个词，点开是最近一次导入的脚本结果。 */
export function EnemyTestBadge({documentKey}: {documentKey: string}) {
    const {view, refresh} = useStoredRun('enemy:' + documentKey),
        verdict = view.kind === 'found' ? storedRunVerdict(view.stored.run) : null;
    const tone = verdict === 'pass' ? 'ok' : verdict === 'fail' ? 'danger' : 'neutral';
    return (
        <Popover>
            <PopoverTrigger
                render={
                    <Button
                        variant="ghost"
                        size="sm"
                        data-slot="enemy-test-badge"
                        data-status={view.kind}
                        data-tone={tone}
                        aria-label={t('enemy.testConclusion.badge')}
                        className="gap-1.5"
                    />
                }
            >
                <span
                    aria-hidden="true"
                    className={cn('size-2 shrink-0 rounded-full', tone === 'ok' ? 'bg-ok' : tone === 'danger' ? 'bg-danger' : 'bg-fg-4')}
                />
                {t('enemy.testConclusion.badge')}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80">
                <p className="m-0 mb-2 text-ui font-medium text-fg-1">{t('enemy.testConclusion.title')}</p>
                <EnemyConclusionView view={view} onRefresh={refresh} />
            </PopoverContent>
        </Popover>
    );
}

function EnemyConclusionView({view, onRefresh}: {view: StoredRunView; onRefresh: () => void}) {
    const language = React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    return (
        <div className="grid gap-2 text-ui-sm" data-enemy-test-conclusion={view.kind} aria-busy={view.kind === 'loading'}>
            {view.kind === 'found' ? (
                <>
                    <p className="m-0 text-fg-1">
                        {t('enemy.testConclusion.previous', {verdict: t('packTest.run.verdict.' + storedRunVerdict(view.stored.run))})}
                    </p>
                    <p className="m-0 text-fg-3">{t('enemy.testConclusion.finished', {time: new Date(view.stored.importedAt).toLocaleString(language)})}</p>
                </>
            ) : (
                <p className="m-0 text-fg-2" role="status">
                    {view.kind === 'loading'
                        ? t('enemy.testConclusion.loading')
                        : view.kind === 'stale'
                          ? staleRunText(view)
                          : view.kind === 'empty'
                            ? t('enemy.testConclusion.empty')
                            : t('enemy.testConclusion.read-error')}
                </p>
            )}
            <Button variant="ghost" size="sm" className="justify-self-start" onClick={onRefresh}>
                {t('enemy.testConclusion.refresh')}
            </Button>
        </div>
    );
}
