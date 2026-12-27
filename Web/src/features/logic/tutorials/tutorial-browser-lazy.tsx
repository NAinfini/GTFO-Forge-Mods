import {lazy, Suspense, type ComponentProps} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';

// The lesson browser is only needed once a guide is opened; the three places that open it share this one lazy load.
const Browser = lazy(() => import('./tutorial-browser.tsx').then(module => ({default: module.TutorialBrowser})));

export function LazyTutorialBrowser(props: ComponentProps<typeof Browser>) {
    return (
        <Suspense fallback={<LoadingCard label={t('logic.resourceLoading')} />}>
            <Browser {...props} />
        </Suspense>
    );
}
