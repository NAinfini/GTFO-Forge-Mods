import {useEffect, useState, useSyncExternalStore} from 'react';
import {Box, TriangleAlert, X} from 'lucide-react';
import {t, getLanguage, onLanguageChange} from '../i18n/i18n.ts';
import {Button, IconButton} from '../ui/button.tsx';
import type {LoadPhase, SceneLoadProgress} from './load-progress.ts';
import './viewport-load-progress.css';
import {formatBytes, formatNumber} from '../i18n/format.ts';

const phaseKeys: Record<LoadPhase, string> = {
    catalog: 'sceneCatalog',
    rooms: 'sceneRooms',
    components: 'sceneComponents',
    models: 'sceneModels',
    textures: 'sceneTextures',
    build: 'sceneBuild',
    ready: 'sceneReady'
};
/** With `onRetry` the page lists each failure itself (its problem list): the panel keeps to one counted line and a retry button. */
export function ViewportLoadProgress({
    progress,
    onCancel,
    onRetry,
    failedLabel
}: {
    progress: SceneLoadProgress;
    onCancel?: () => void;
    onRetry?: () => void;
    failedLabel?: (count: number) => string;
}) {
    const state = useSyncExternalStore(progress.subscribe, progress.getSnapshot, progress.getSnapshot);
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const [dismissed, setDismissed] = useState(false);
    useEffect(() => {
        if (state.active) setDismissed(false);
    }, [state.active, progress]);
    if (!state.active && !state.finished) return null;
    const amount = formatBytes(state.downloadedBytes) + (state.totalBytes === null ? '' : ' / ' + formatBytes(state.totalBytes));
    // 失败数在加载中和加载完都按同一个数（没加载成的资源数）报。
    const failedCount = failedLabel?.(state.failed) ?? t('loading.sceneFailed', {count: state.failed});
    const failures = onRetry ? failedCount : [t('loading.sceneFailed', {count: state.failed}), ...state.errors].join(' ');
    return (
        <>
            {state.active && (
                <div
                    className="viewport-load-overlay"
                    data-scene-load=""
                    data-load-state="loading"
                    data-completed={state.completed}
                    data-total={state.total}
                    data-failed={state.failed}
                    data-downloaded-bytes={state.downloadedBytes}
                    data-total-bytes={state.totalBytes ?? ''}
                >
                    <section className="viewport-load-panel" aria-label={t('loading.sceneTitle')} aria-busy={state.active}>
                        <div className="viewport-load-heading">
                            <span className="viewport-load-symbol" aria-hidden="true">
                                <Box />
                            </span>
                            <div className="viewport-load-titles">
                                <strong>{t('loading.sceneTitle')}</strong>
                                <span role="status">{t('loading.' + phaseKeys[state.phase])}</span>
                            </div>
                            {onCancel && state.active && <IconButton size="icon-sm" label={t('common.action.cancel')} icon={<X />} onClick={onCancel} />}
                        </div>
                        <div className="viewport-load-measure">
                            <span>{t('loading.sceneDownloaded')}</span>
                            <strong>{amount}</strong>
                        </div>
                        <div
                            className="viewport-load-bar"
                            role="progressbar"
                            aria-label={t('loading.sceneTitle')}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={state.percentage ?? undefined}
                            aria-valuetext={state.percentage === null ? t('loading.sceneUnknown') : t('loading.scenePercent', {percent: state.percentage})}
                            data-indeterminate={state.percentage === null ? 'true' : undefined}
                        >
                            <span style={state.percentage === null ? undefined : {transform: `scaleX(${state.percentage / 100})`}} />
                        </div>
                        <div className="viewport-load-counts">
                            <span>{t('loading.sceneCount', {done: formatNumber(state.completed), total: formatNumber(state.total)})}</span>
                            <strong>{state.percentage === null ? t('loading.sceneUnknown') : t('loading.scenePercent', {percent: state.percentage})}</strong>
                        </div>
                        {state.errors.length > 0 && (
                            <p className="viewport-load-failed" role="status">
                                {onRetry ? failedCount : state.errors.join(' ')}
                            </p>
                        )}
                    </section>
                </div>
            )}
            {!state.active && state.finished && state.failed > 0 && !dismissed && (
                <div className="viewport-load-summary" role="status">
                    <TriangleAlert aria-hidden="true" />
                    <span>{failures}</span>
                    {onRetry && (
                        <Button size="sm" variant="outline" data-scene-load-retry="" onClick={onRetry}>
                            {t('common.action.retry')}
                        </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setDismissed(true)}>
                        {t('common.action.close')}
                    </Button>
                </div>
            )}
        </>
    );
}
