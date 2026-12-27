import {useState, type ReactNode} from 'react';
import {useInfiniteQuery, useQueryClient} from '@tanstack/react-query';
import {Download, Eye, Users} from 'lucide-react';
import type {CommunityResourceCounts} from '../../forge/api-contract.ts';
import {t, languageTag} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Pager} from '../../shared/ui/pager.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {downloadFile} from '../../shared/lib/model-downloads.ts';
import {accountName, failureText} from '../../shared/api/community-resources.ts';
import {errorDetails} from '../../shared/lib/error-details.ts';
import {communityKeys, resourceUsageQuery} from './community-api.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('community.' + key, params);
type ResourceKind = 'project' | 'audio' | 'image';

/** Primary: distinct authors using the resource. Secondary: distinct signed-in downloaders. */
export function ResourceStats({counts, expanded = false}: {counts: CommunityResourceCounts; expanded?: boolean}) {
    const usage = tr('usageAuthors', {count: counts.usage_count}),
        downloads = tr('resourceDownloads', {count: counts.download_count});
    return (
        <div data-resource-stats="" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ui-sm tabular-nums">
            <span data-community-usage={counts.usage_count} title={usage} aria-label={usage} className="inline-flex items-center gap-1.5 font-medium text-fg-2">
                <Users aria-hidden="true" className="size-3.5 shrink-0" />
                {expanded ? usage : counts.usage_count.toLocaleString(languageTag())}
            </span>
            <span
                data-community-downloads={counts.download_count}
                title={downloads}
                aria-label={downloads}
                className="inline-flex items-center gap-1.5 text-fg-3"
            >
                <Download aria-hidden="true" className="size-3.5 shrink-0" />
                {expanded ? downloads : counts.download_count.toLocaleString(languageTag())}
            </span>
        </div>
    );
}

export function ResourceUsageDetails({kind, id}: {kind: ResourceKind; id: string}) {
    const usage = useInfiniteQuery(resourceUsageQuery(kind, id)),
        first = usage.data?.pages[0];
    const works = usage.data?.pages.flatMap(page => page.items) ?? [];
    return (
        <section aria-label={tr('usingWorks')} className="grid min-w-0 gap-3 border-t border-line pt-4" data-resource-usage-detail="">
            {first && <ResourceStats counts={first} expanded />}
            <p className="m-0 max-w-prose text-ui-sm text-fg-3">
                {tr('usageHelp')} {tr('downloadHelp')}
            </p>
            <h3 className="mt-2 mb-0 text-ui font-semibold text-fg-1">{tr('usingWorks')}</h3>
            {usage.isPending ? <Skeleton className="h-12" /> : null}
            {usage.error && (
                <InlineNotice
                    tone="danger"
                    title={failureText(usage.error)}
                    action={
                        <Button variant="outline" size="sm" onClick={() => void usage.refetch()}>
                            {tr('retry')}
                        </Button>
                    }
                />
            )}
            {first && !works.length && !usage.error && <p className="m-0 text-ui-sm text-fg-3">{tr('usingWorksEmpty')}</p>}
            {works.length > 0 && (
                <ul className="m-0 grid list-none gap-0 p-0">
                    {works.map(work => (
                        <li key={work.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line py-2">
                            <a
                                href={'/community?work=' + encodeURIComponent(work.id) + '#browse'}
                                className="min-w-0 text-ui font-medium text-fg-1 underline-offset-4 hover:underline [overflow-wrap:anywhere]"
                            >
                                {work.title}
                            </a>
                            <span className="text-ui-sm text-fg-3 [overflow-wrap:anywhere]">{tr('galleryAuthor', {author: accountName(work.author)})}</span>
                        </li>
                    ))}
                </ul>
            )}
            <Pager
                mode="more"
                hasMore={!!usage.hasNextPage}
                loading={usage.isFetchingNextPage}
                onLoadMore={() => void usage.fetchNextPage()}
                moreLabel={tr('more')}
                loadingLabel={tr('loading')}
                doneLabel=""
            />
        </section>
    );
}

/** Only an explicit attachment action is counted; loading a preview or playing audio is free of popularity events. */
export function ResourceDownloadButton({kind, id, name}: {kind: 'audio' | 'image'; id: string; name: string}) {
    const client = useQueryClient(),
        [busy, setBusy] = useState(false);
    const download = async () => {
        setBusy(true);
        try {
            await downloadFile(
                '/api/v1/community/' + (kind === 'image' ? 'images' : 'audio') + '/' + encodeURIComponent(id) + '/download?download=1',
                name + (kind === 'image' ? '.png' : '.ogg')
            );
            await client.invalidateQueries({queryKey: communityKeys.all});
        } catch (error) {
            notify(failureText(error), {id: 'community-download-error', details: errorDetails(error)});
        } finally {
            setBusy(false);
        }
    };
    return (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void download()}>
            <Download />
            {tr('download')}
        </Button>
    );
}

export function ResourceDetailsButton({
    kind,
    id,
    name,
    author,
    children
}: {
    kind: 'audio' | 'image';
    id: string;
    name: string;
    author: string;
    children?: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
                <Eye />
                {tr('resourceDetails')}
            </Button>
            {open && (
                <DialogShell
                    open
                    onOpenChange={setOpen}
                    size="lg"
                    title={name}
                    description={tr('galleryAuthor', {author})}
                    secondary={<ResourceDownloadButton kind={kind} id={id} name={name} />}
                >
                    <div className="grid min-w-0 gap-4">
                        {children}
                        <ResourceUsageDetails kind={kind} id={id} />
                    </div>
                </DialogShell>
            )}
        </>
    );
}
