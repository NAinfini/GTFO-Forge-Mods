import {lazy, Suspense} from 'react';
import {createFileRoute} from '@tanstack/react-router';
import {SiteSettings} from '../features/settings/site-settings.tsx';
import {editorsHere} from '../shared/desktop-host.ts';
import {t} from '../shared/i18n/i18n.ts';
import {PageLoading} from '../shared/ui/loading-state.tsx';

// 工坊的设置管作品、备份和回收区，代码和数据都多，网站用不到，所以只在工坊里才下载。
const WorkshopSettings = lazy(() => import('../features/settings/workshop-settings.tsx').then(module => ({default: module.WorkshopSettings})));

export const Route = createFileRoute('/settings')({
    component: () => (
        <div className="settings-content h-full" data-page="settings" data-router-page="settings">
            {editorsHere() ? (
                <Suspense fallback={<PageLoading label={t('loading.opening')} />}>
                    <WorkshopSettings />
                </Suspense>
            ) : (
                <SiteSettings />
            )}
        </div>
    )
});
