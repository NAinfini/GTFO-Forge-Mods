import {createFileRoute} from '@tanstack/react-router';
import PrivacyPage from '../features/legal/privacy-page.tsx';

export const Route = createFileRoute('/privacy')({
    component: () => (
        <div className="h-full" data-router-page="privacy">
            <PrivacyPage />
        </div>
    )
});
