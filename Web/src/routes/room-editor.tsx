import {createFileRoute, useLocation} from '@tanstack/react-router';
import {RoomEditorPage} from '../features/room-editor/room-editor-page.tsx';
import {PageLoading} from '../shared/ui/loading-state.tsx';
import {t} from '../shared/i18n/i18n.ts';

// 地址指向一间房时，等页面期间画编辑器外壳形状的骨架，页面接手时是同一块。
function RoomEditorPending() {
    const opening = useLocation({select: location => new URLSearchParams(location.searchStr).has('document')});
    return <PageLoading editor={opening} immediate label={t('loading.opening')} className="h-full" />;
}

export const Route = createFileRoute('/room-editor')({
    component: () => (
        <div data-router-page="room-editor" className="h-full">
            <RoomEditorPage />
        </div>
    ),
    pendingComponent: RoomEditorPending
});
