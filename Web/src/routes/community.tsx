import {createFileRoute} from '@tanstack/react-router';
import {CommunityPage} from '../features/community/community-page.tsx';
import {readBrowseSearch} from '../features/community/community-categories.ts';

export const Route = createFileRoute('/community')({
    validateSearch: readBrowseSearch,
    component: () => (
        <div id="community-page" className="h-full" data-page="community" data-router-page="community">
            <CommunityPage />
        </div>
    )
});
