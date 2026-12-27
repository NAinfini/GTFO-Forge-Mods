import {createFileRoute} from '@tanstack/react-router';
import {HomePage} from '../features/home/home-page.tsx';
import {SiteHome} from '../features/home/site-home.tsx';
import {editorsHere} from '../shared/desktop-host.ts';
import {ScrollArea} from '../shared/ui/scroll-area.tsx';

export const Route = createFileRoute('/')({
    component: () => (
        <div className="h-full" data-page="home" data-router-page="home">
            {editorsHere() ? (
                <HomePage />
            ) : (
                <ScrollArea className="h-full">
                    <SiteHome />
                </ScrollArea>
            )}
        </div>
    )
});
