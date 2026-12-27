import {createFileRoute} from '@tanstack/react-router';
import HelpPage from '../features/help/help-page.tsx';

export const Route = createFileRoute('/help')({
    component: () => (
        <div className="h-full" data-router-page="help">
            <HelpPage />
        </div>
    )
});
