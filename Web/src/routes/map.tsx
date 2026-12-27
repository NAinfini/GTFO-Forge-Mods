import {createFileRoute, useLocation} from '@tanstack/react-router';
import {MapPage} from '../features/map/map-page.tsx';
import {PageLoading} from '../shared/ui/loading-state.tsx';
import {mapLocation} from '../forge/page-routes.ts';
import {t} from '../shared/i18n/i18n.ts';

// 地址指向一份 Rundown 或一关时，等页面期间画编辑器外壳形状的骨架，不画作品库的卡片网格。
function MapPending() {
    const search = useLocation({select: location => location.searchStr});
    return mapLocation(search).screen === 'projects' ? (
        <PageLoading immediate label={t('loading.opening')} className="h-full" />
    ) : (
        <PageLoading editor immediate label={t('loading.opening')} />
    );
}

export const Route = createFileRoute('/map')({component: MapPage, pendingComponent: MapPending});
