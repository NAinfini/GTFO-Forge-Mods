import {createFileRoute} from '@tanstack/react-router';
import {LoungePage} from '../features/lounge/lounge-page.tsx';

export const Route = createFileRoute('/lounge')({
    component: () => (
        <div id="lounge-page" className="h-full" data-page="lounge" data-router-page="lounge">
            <LoungePage />
        </div>
    )
});
