import {createFileRoute} from '@tanstack/react-router';
import LevelGuidePage from '../features/level-guide/level-guide-page.tsx';

export const Route = createFileRoute('/level-guides')({
    component: () => (
        <div className="h-full" data-router-page="level-guides">
            <LevelGuidePage />
        </div>
    )
});
