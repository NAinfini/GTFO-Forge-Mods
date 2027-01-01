import {lazy, Suspense} from 'react';
import {createFileRoute} from '@tanstack/react-router';
import {SiteHome} from '../features/home/site-home.tsx';
import {editorsHere} from '../shared/desktop-host.ts';
import {t} from '../shared/i18n/i18n.ts';
import {PageLoading} from '../shared/ui/loading-state.tsx';
import {ScrollArea} from '../shared/ui/scroll-area.tsx';

// 工坊的首页列本机作品，要带上各编辑器的读档代码；网站用不到，所以只在工坊里才下载。
const HomePage = lazy(() => import('../features/home/home-page.tsx').then(module => ({default: module.HomePage})));

export const Route = createFileRoute('/')({
    component: () => (
        <div className="h-full" data-page="home" data-router-page="home">
            {editorsHere() ? (
                <Suspense fallback={<PageLoading label={t('loading.opening')} />}>
                    <HomePage />
                </Suspense>
            ) : (
                <ScrollArea className="h-full">
                    <SiteHome />
                </ScrollArea>
            )}
        </div>
    )
});
