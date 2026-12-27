import {createFileRoute} from '@tanstack/react-router';
import ToolboxPage from '../features/toolbox/toolbox-page.tsx';

export const Route = createFileRoute('/tools')({
    component: () => (
        <div className="h-full" data-router-page="tools">
            <ToolboxPage />
        </div>
    )
});
