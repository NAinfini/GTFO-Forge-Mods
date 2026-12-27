import {editorsHere} from '../../shared/desktop-host.ts';
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Bell, History, Info, TriangleAlert} from 'lucide-react';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {ToneBadge} from '../../shared/visual/pieces.tsx';
import {publicationNotificationsQuery, shareDetailsQuery} from './community-api.ts';
import type {Share} from '../../shared/api/published-projects.ts';
import {LinkButton, sourcePath, tr} from './community-parts.tsx';
import {governanceFailure, governanceText as copy} from './community-governance-copy.ts';

const bodyClass = 'm-0 text-ui-sm text-fg-3 [overflow-wrap:anywhere]';

/** Both the card and deep-linked preview use this panel, without loading project bytes. */
function PublicationDetails({id}: {id: string}) {
    const details = useQuery(shareDetailsQuery(id));
    if (details.isPending) return <Skeleton className="h-16" />;
    if (details.error)
        return (
            <InlineNotice
                tone="danger"
                title={governanceFailure(details.error)}
                action={
                    <Button variant="outline" size="sm" onClick={() => void details.refetch()}>
                        {tr('retry')}
                    </Button>
                }
            />
        );
    const removed = details.data.removedResources;
    const packageLine = details.data.package ? null : (
        <p data-publication-no-package="" className={bodyClass}>
            {copy('noPackage')}
        </p>
    );
    if (!removed.length)
        return (
            <div className="grid gap-2">
                <p data-publication-details={id} className={bodyClass}>
                    {copy('noRemoved')}
                </p>
                {packageLine}
            </div>
        );
    return (
        <section data-publication-details={id} aria-label={copy('removedResources')} className="grid min-w-0 gap-3 border-l-2 border-warn pl-3">
            <h3 className="m-0 text-section font-semibold text-fg-1">{copy('removedResources')}</h3>
            <p className={bodyClass}>{copy('removedHelp')}</p>
            <ul className="m-0 grid list-none gap-1 p-0">
                {removed.map(item => (
                    <li key={item.id} data-removed-resource={item.id} className="text-ui-sm text-fg-2 [overflow-wrap:anywhere]">
                        {item.name || copy('unnamed')}
                    </li>
                ))}
            </ul>
            {packageLine}
        </section>
    );
}

export function PublicationDetailsButton({id, title, label}: {id: string; title: string; label?: string}) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
                <Info />
                {label ?? copy('details')}
            </Button>
            {open && (
                <DialogShell open onOpenChange={setOpen} size="lg" title={title + ' · ' + copy('details')}>
                    <PublicationDetails id={id} />
                </DialogShell>
            )}
        </>
    );
}

/** In a preview this is a disclosure, so no second window or duplicate preview is opened. */
export function PublicationDetailsDisclosure({id}: {id: string}) {
    const [open, setOpen] = useState(false);
    return (
        <details onToggle={event => setOpen(event.currentTarget.open)} className="border-t border-line pt-4">
            <summary className="cursor-pointer text-ui font-semibold text-fg-1">{copy('details')}</summary>
            {open && (
                <div className="pt-4">
                    <PublicationDetails id={id} />
                </div>
            )}
        </details>
    );
}

export function PublicationNotifications({shares}: {shares: Share[]}) {
    const notifications = useQuery(publicationNotificationsQuery);
    return (
        <section aria-label={copy('notifications')} data-publication-notifications="" className="mb-6 grid min-w-0 gap-3">
            <h2 className="m-0 flex items-center gap-2 text-section font-semibold text-fg-1">
                <Bell className="size-4" />
                {copy('notifications')}
            </h2>
            {notifications.isPending && <Skeleton className="h-16" />}
            {notifications.error && (
                <InlineNotice
                    tone="danger"
                    title={governanceFailure(notifications.error)}
                    action={
                        <Button variant="outline" size="sm" onClick={() => void notifications.refetch()}>
                            {tr('retry')}
                        </Button>
                    }
                />
            )}
            {notifications.data && !notifications.data.items.length && <p className={bodyClass}>{copy('noNotifications')}</p>}
            <ul className="m-0 grid list-none gap-0 p-0">
                {notifications.data?.items.map(item => {
                    const share = shares.find(share => share.id === item.projectId);
                    if (item.type === 'reexport') {
                        return (
                            <li
                                key={'reexport:' + item.projectId}
                                data-publication-notification="reexport"
                                className="grid min-w-0 gap-2 border-b border-line py-3"
                            >
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-ui font-semibold text-fg-1">{item.title}</span>
                                    <ToneBadge tone="warn" icon={History}>
                                        {copy('reexport')}
                                    </ToneBadge>
                                </div>
                                <p className={bodyClass}>{copy('reexportHelp')}</p>
                                <div className="flex flex-wrap gap-2">
                                    <PublicationDetailsButton id={item.projectId} title={item.title} label={copy('locate')} />
                                    {editorsHere() && share?.source_document_id && <LinkButton href={sourcePath(share)}>{tr('openSource')}</LinkButton>}
                                </div>
                            </li>
                        );
                    }
                    return (
                        <li
                            key={'removed:' + item.projectId + ':' + item.resourceId}
                            data-publication-notification="resource-removed"
                            className="grid min-w-0 gap-2 border-b border-line py-3"
                        >
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-ui font-semibold text-fg-1">{item.title}</span>
                                <ToneBadge tone="warn" icon={TriangleAlert}>
                                    {copy('resourceRemoved')}
                                </ToneBadge>
                            </div>
                            <p className={bodyClass}>{item.name || copy('unnamed')}</p>
                            <p className={bodyClass}>{copy('removedHelp')}</p>
                            <div className="flex flex-wrap gap-2">
                                <PublicationDetailsButton id={item.projectId} title={item.title} label={copy('locate')} />
                                {editorsHere() && share?.source_document_id && <LinkButton href={sourcePath(share)}>{tr('openSource')}</LinkButton>}
                            </div>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
