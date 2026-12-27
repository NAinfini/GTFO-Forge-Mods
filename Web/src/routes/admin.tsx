import {createFileRoute} from '@tanstack/react-router';
import {AdminPage} from '../features/community/admin-page.tsx';

export const Route = createFileRoute('/admin')({
    component: () => (
        <div id="admin-page" className="h-full" data-page="admin" data-router-page="admin">
            <AdminPage />
        </div>
    )
});
