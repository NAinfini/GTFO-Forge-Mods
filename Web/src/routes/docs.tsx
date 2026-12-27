import {createFileRoute} from '@tanstack/react-router';
import DeveloperDocs from '../features/docs/developer-docs.tsx';

export const Route = createFileRoute('/docs')({
    component: () => (
        <div data-router-page="docs" className="h-full">
            <DeveloperDocs />
        </div>
    )
});
