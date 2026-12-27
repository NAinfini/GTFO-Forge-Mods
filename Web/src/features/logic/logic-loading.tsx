import {t} from '../../shared/i18n/i18n.ts';
import {LoadingCard, PageLoading} from '../../shared/ui/loading-state.tsx';

/** While a behavior or the behavior library is being read: the landing or editor skeleton for the page,
 *  a quiet card when it fills a smaller space (the behavior overlay inside another editor). */
export function LogicLoading({shape = 'page'}: {shape?: 'page' | 'editor' | 'card'}) {
    return shape === 'card' ? (
        <LoadingCard className="min-h-0 flex-1" label={t('logic.loading')} />
    ) : (
        <PageLoading editor={shape === 'editor'} label={t('logic.loading')} />
    );
}
