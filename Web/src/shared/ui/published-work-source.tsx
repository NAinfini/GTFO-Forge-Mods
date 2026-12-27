import {useQuery} from '@tanstack/react-query';
import {publishedProjectMetadata} from '../api/published-projects.ts';
import {t} from '../i18n/i18n.ts';

/** Resolve the actual source. A removed or inaccessible publication has no source line. */
export function PublishedWorkSource({id}: {id: string | undefined}) {
    const source = useQuery({
        queryKey: ['work-source', id],
        enabled: !!id,
        retry: false,
        staleTime: 0,
        queryFn: ({signal}) => publishedProjectMetadata(id!, signal)
    });
    if (!source.isSuccess || source.data.status !== 'published') return null;
    return (
        <span data-based-on="community" className="block whitespace-normal text-ui-sm text-fg-3">
            {t('common.basedOn.community', {name: source.data.title, author: source.data.author})}
        </span>
    );
}
