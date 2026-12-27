import {createFileRoute} from '@tanstack/react-router';
import {SettingsPage} from '../features/settings/settings-ui.tsx';

export const Route = createFileRoute('/settings')({
    component: () => (
        <div className="settings-content h-full" data-page="settings" data-router-page="settings">
            <SettingsPage />
        </div>
    )
});
