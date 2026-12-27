import {useEffect, useState, type ReactNode} from 'react';
import {useInfiniteQuery} from '@tanstack/react-query';
import type {CommunityAnimationResource, CommunityAudioResource, CommunityImageResource, CommunityModelResource} from '../../forge/api-contract.ts';
import type {SingleResourceKind} from '../../forge/resource-snapshot.ts';
import {communityAnimationQuery, communityAudioQuery, communityImageQuery, communityModelQuery, failureText} from '../api/community-resources.ts';
import {t} from '../i18n/i18n.ts';
import {useLanguage} from '../i18n/use-language.ts';
import {Button} from './button.tsx';
import {InlineNotice} from './inline-notice.tsx';
import {ListRow} from './list-row.tsx';
import {Pager} from './pager.tsx';
import {Skeleton} from './skeleton.tsx';
import {contentLooks} from '../visual/kinds.ts';
import {toneInk} from '../visual/tone.ts';

// 工坊选资源时的「社区」页：模型、声音、图片共用这一份分页搜索的列表，选中只写引用，不把字节存到本机。

export interface CommunityResourceOf {
    model: CommunityModelResource;
    audio: CommunityAudioResource;
    image: CommunityImageResource;
    animation: CommunityAnimationResource;
}
const queries = {model: communityModelQuery, audio: communityAudioQuery, image: communityImageQuery, animation: communityAnimationQuery};

export function CommunityResourceList<K extends SingleResourceKind>({
    kind,
    search,
    label,
    enabled = true,
    selected,
    onSelect,
    detail,
    trailing,
    below,
    empty
}: {
    kind: K;
    search: string;
    label: string;
    enabled?: boolean;
    selected?: string | null;
    onSelect?: (row: CommunityResourceOf[K]) => void;
    detail: (row: CommunityResourceOf[K]) => string;
    trailing?: (row: CommunityResourceOf[K]) => ReactNode;
    /** 这一行下面的内容（预览）。 */ below?: (row: CommunityResourceOf[K]) => ReactNode;
    empty: string;
}) {
    useLanguage();
    const [typed, setTyped] = useState(search);
    useEffect(() => {
        const timer = setTimeout(() => setTyped(search.trim()), 300);
        return () => clearTimeout(timer);
    }, [search]);
    // 三种资源的查询形状相同，只有行的类型不同。
    const query = useInfiniteQuery({...(queries[kind](typed) as unknown as ReturnType<typeof communityModelQuery>), enabled});
    const rows = (query.data?.pages.flatMap(page => page.items) ?? []) as unknown as CommunityResourceOf[K][];
    if (query.isPending)
        return (
            <div className="grid gap-1 p-2" role="status" aria-label={t('community.loading')}>
                {Array.from({length: 5}, (_, index) => (
                    <Skeleton key={index} className="h-10" />
                ))}
            </div>
        );
    if (query.error)
        return (
            <InlineNotice
                tone="danger"
                title={failureText(query.error)}
                action={
                    <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                        {t('community.retry')}
                    </Button>
                }
            />
        );
    if (!rows.length)
        return (
            <p className="m-0 p-4 text-center text-ui-sm text-fg-3" data-community-resource-empty="">
                {empty}
            </p>
        );
    const Icon = contentLooks.community.icon;
    return (
        <ul
            aria-label={label}
            data-community-resources={kind}
            className="m-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain rounded-control border border-line bg-panel p-0"
        >
            {rows.map(row => (
                <li key={row.id} data-community-resource={row.id} data-selected={selected === row.id || undefined} className="border-b border-line/60">
                    <ListRow
                        selected={selected === row.id}
                        className="cursor-default rounded-none py-0.5 pr-1"
                        onClick={onSelect ? () => onSelect(row) : undefined}
                        render={
                            <div
                                role={onSelect ? 'button' : undefined}
                                tabIndex={onSelect ? 0 : undefined}
                                onKeyDown={
                                    onSelect
                                        ? event => {
                                              if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                                                  event.preventDefault();
                                                  onSelect(row);
                                              }
                                          }
                                        : undefined
                                }
                            />
                        }
                        icon={<Icon className={toneInk.community} />}
                        title={row.name}
                        secondary={detail(row)}
                        trailing={trailing?.(row)}
                    />
                    {below?.(row)}
                </li>
            ))}
            {query.hasNextPage && (
                <li>
                    <Pager
                        mode="more"
                        hasMore
                        loading={query.isFetchingNextPage}
                        className="p-2"
                        onLoadMore={() => void query.fetchNextPage()}
                        moreLabel={t('community.more')}
                        loadingLabel={t('community.loading')}
                        doneLabel=""
                    />
                </li>
            )}
        </ul>
    );
}
