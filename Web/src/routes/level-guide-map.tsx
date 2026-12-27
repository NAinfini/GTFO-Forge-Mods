import {createFileRoute} from '@tanstack/react-router';
import LevelGuideMapPage from '../features/level-guide-map/level-guide-map-page.tsx';

export const Route = createFileRoute('/level-guide-map')({
    component: () => (
        <div className="h-full" data-router-page="level-guide-map">
            <LevelGuideMapPage />
        </div>
    )
});
