import {createFileRoute} from '@tanstack/react-router';
import InstallPage from '../features/install/install-page.tsx';

export const Route = createFileRoute('/install')({
    component: () => (
        <div className="h-full" data-router-page="install">
            <InstallPage />
        </div>
    )
});
