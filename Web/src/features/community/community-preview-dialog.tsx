import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {shareDetailsQuery} from './community-api.ts';
import {downloadCommunityWork} from './community-download.ts';
import {ResourceUsageDetails} from './community-usage.tsx';
import {PublicationDetailsDisclosure} from './community-publication.tsx';
import {useRouter} from '@tanstack/react-router';
import {Download} from 'lucide-react';
import {Button} from '../../shared/ui/button.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {failureText} from '../../shared/api/community-resources.ts';
import {errorDetails} from '../../shared/lib/error-details.ts';
import {editorsHere, workshopOmits} from '../../shared/desktop-host.ts';
import {openEditorPath, tr, type PreviewDialogProps} from './community-parts.tsx';

export function CommunityPreviewDialog({item, published, downloadable = true, onClose}: PreviewDialogProps) {
    const client = useQueryClient(),
        host = useRef<HTMLDivElement>(null),
        [downloading, setDownloading] = useState(false),
        router = useRouter();
    const [loadAttempt, setLoadAttempt] = useState(0);
    const identity = useMemo(() => ({id: item.id, kind: item.kind, title: item.title}), [item.id, item.kind, item.title, loadAttempt]);
    const activeItem = useRef<typeof identity | null>(identity);
    activeItem.current = identity;
    const [loadFailure, setLoadFailure] = useState<{identity: typeof identity; message: string} | null>(null);
    const projectFailure = loadFailure?.identity === identity ? loadFailure.message : '';
    const close = () => {
        activeItem.current = null;
        onClose();
    };
    const retryProject = () => {
        if (activeItem.current !== identity || !projectFailure) return;
        activeItem.current = null;
        setLoadFailure(null);
        setLoadAttempt(attempt => attempt + 1);
    };
    useLayoutEffect(() => {
        activeItem.current = identity;
        return () => {
            activeItem.current = null;
        };
    }, [identity]);
    useEffect(() => {
        const controller = new AbortController();
        let dispose = () => {};
        setLoadFailure(null);
        void Promise.all([
            import('../../shared/storage/project-library.ts').then(library => library.communityProject(item.id, item.kind, controller.signal, false, true)),
            import('./community-project-preview.ts')
        ])
            .then(([project, {mountProjectPreview}]) => {
                if (!controller.signal.aborted && activeItem.current === identity && host.current) dispose = mountProjectPreview(host.current, project);
            })
            .catch(error => {
                if (!controller.signal.aborted && activeItem.current === identity) {
                    setLoadFailure({identity, message: failureText(error)});
                    notify(failureText(error), {id: 'community-project-load-error', details: errorDetails(error)});
                }
            });
        // A nested preview root must unmount after the dialog commit, with its own DOM intact.
        return () => {
            controller.abort();
            queueMicrotask(dispose);
        };
    }, [identity, item.id, item.kind]);
    const pack = useQuery({...shareDetailsQuery(item.id), enabled: item.kind !== 'model'}).data?.package;
    const download = async () => {
        setDownloading(true);
        try {
            await downloadCommunityWork(client, item);
        } catch (error) {
            notify(failureText(error), {id: 'community-error', details: errorDetails(error)});
        } finally {
            setDownloading(false);
        }
    };
    const downloads = downloadable ? (
        <Button variant="outline" disabled={downloading} onClick={download}>
            <Download />
            {tr('download')}
        </Button>
    ) : undefined;
    return (
        <DialogShell
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            size="lg"
            title={item.title}
            description={item.description || undefined}
            secondary={downloads}
            primary={
                published && editorsHere()
                    ? {
                          label: tr('openEditor'),
                          onClick: () => {
                              close();
                              void router.navigate({href: openEditorPath(item.kind, item.id)});
                          }
                      }
                    : undefined
            }
        >
            <div className="grid gap-3" data-community-preview="">
                <div
                    key={item.id + ':' + loadAttempt}
                    ref={host}
                    role="status"
                    aria-label={tr('previewView')}
                    className={
                        'community-project-preview min-h-60 min-w-0 empty:animate-pulse empty:rounded-lg empty:border empty:border-line empty:bg-raised [&_.community-preview-stage]:h-[clamp(240px,55vh,600px)] [&.map-room-viewer]:h-[clamp(300px,58vh,620px)] [&_canvas]:max-w-full' +
                        (projectFailure ? ' hidden' : '')
                    }
                />
                {projectFailure && (
                    <InlineNotice
                        tone="danger"
                        title={projectFailure}
                        action={
                            <Button variant="outline" size="sm" onClick={retryProject}>
                                {tr('retry')}
                            </Button>
                        }
                    />
                )}
                {pack && (
                    <section className="grid gap-1.5" data-community-package-dependencies="">
                        <div className="flex items-center justify-between gap-3">
                            <h3 className="m-0 text-ui font-semibold text-fg-1">{tr('dependencies')}</h3>
                            {!workshopOmits('install') && (
                                <a className="text-ui-sm text-accent underline" href="/install">
                                    {tr('howToInstall')}
                                </a>
                            )}
                        </div>
                        {pack.dependencies.length === 0 ? (
                            <p className="m-0 text-ui-sm text-fg-3">{tr('dependenciesNone')}</p>
                        ) : (
                            <ul className="m-0 grid list-none gap-1 p-0">
                                {pack.dependencies.map(dependency => {
                                    const cut = dependency.lastIndexOf('-');
                                    return (
                                        <li key={dependency} data-dependency={dependency} className="flex justify-between gap-3 text-ui-sm">
                                            <span className="min-w-0 text-fg-1 [overflow-wrap:anywhere]">{dependency.slice(0, cut)}</span>
                                            <span className="shrink-0 font-mono text-fg-2">{dependency.slice(cut + 1)}</span>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>
                )}
                <ResourceUsageDetails kind="project" id={item.id} />
                <PublicationDetailsDisclosure id={item.id} />
            </div>
        </DialogShell>
    );
}
