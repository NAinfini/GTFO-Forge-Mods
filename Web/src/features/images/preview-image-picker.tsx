import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {z} from 'zod';
import {loadVerifiedDataResource} from '../../forge/lib/data-resource.ts';
import {assetPaths} from '../../forge/asset-paths.ts';
import {lockVanillaPreview, workPreviewImage, isWorkPreviewShot} from '../../forge/map/map-preview-image.ts';
import type {BoardPicture} from '../../forge/map/map-board-picture.ts';
import {useEnemyMapLibrary} from '../enemy-editor/enemy-map-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {LoadingGrid} from '../../shared/ui/loading-state.tsx';
import {errorMessage} from '../../forge/json.ts';

const text = (key: string, params?: Record<string, unknown>) => t('customImage.preview.' + key, params);
const catalog = z.object({entries: z.array(z.object({actorId: z.string(), name: z.string(), thumbnail: z.string().nullable()}))});
const vanillaQuery = {
    queryKey: ['board-picture', 'vanilla-enemy-previews'],
    staleTime: Infinity,
    queryFn: async ({signal}: {signal: AbortSignal}) =>
        catalog
            .parse((await loadVerifiedDataResource(`${assetPaths.catalogs}/enemy-visual-catalog.json`, signal)).value)
            .entries.flatMap(entry => (entry.thumbnail ? [{id: entry.actorId, name: entry.name, thumbnail: entry.thumbnail}] : []))
};

/** The model library's published picture of each native enemy, cut from that enemy's own 3D preview. */
export function VanillaPreviewPicker({signal, onChoose}: {signal: AbortSignal; onChoose: (picture: BoardPicture) => void}) {
    useLanguage();
    const query = useQuery(vanillaQuery),
        [busy, setBusy] = useState<string | null>(null),
        [failure, setFailure] = useState<string | null>(null);
    async function choose(entry: {id: string; name: string; thumbnail: string}) {
        setBusy(entry.id);
        setFailure(null);
        try {
            const preview = await lockVanillaPreview(entry, signal);
            if (!signal.aborted) onChoose({kind: 'preview', preview, name: entry.name});
        } catch (error) {
            if (!signal.aborted) setFailure(errorMessage(error));
        } finally {
            if (!signal.aborted) setBusy(null);
        }
    }
    return (
        <section className="grid gap-3" data-vanilla-preview-picker="" aria-label={text('vanillaTab')}>
            <p className="m-0 text-ui-sm text-fg-2">{text('vanillaHelp')}</p>
            {query.isPending ? <LoadingGrid label={t('customImage.loading')} count={3} /> : null}
            {query.error ? <InlineNotice tone="danger" title={t('customImage.failed')} /> : null}
            <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
                {(query.data ?? []).map(entry => (
                    <li key={entry.id} data-vanilla-preview-choice={entry.id} className="grid min-w-0 gap-1 border border-line p-2">
                        <img src={'/' + entry.thumbnail} alt="" className="aspect-[4/3] w-full object-contain" />
                        <strong className="truncate text-ui-sm text-fg-1">{entry.name}</strong>
                        <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void choose(entry)}>
                            {t(busy === entry.id ? 'customImage.reading' : 'customImage.choose')}
                        </Button>
                    </li>
                ))}
            </ul>
            {failure ? <InlineNotice tone="danger" title={t('customImage.failed')} description={failure} /> : null}
        </section>
    );
}

/** The pictures the author's enemy workshop saved with each enemy. A picture taken before the enemy last changed is
 *  shown as outdated and cannot be chosen. */
export function WorkPreviewPicker({onChoose}: {onChoose: (picture: BoardPicture) => void}) {
    useLanguage();
    const {library, loading, error} = useEnemyMapLibrary(),
        works = library?.works ?? [];
    return (
        <section className="grid gap-3" data-work-preview-picker="" aria-label={text('workTab')}>
            <p className="m-0 text-ui-sm text-fg-2">{text('workHelp')}</p>
            {loading && !library ? <LoadingGrid label={t('customImage.loading')} count={3} /> : null}
            {error ? <InlineNotice tone="danger" title={t('customImage.failed')} /> : null}
            {library && !works.length ? <p className="m-0 text-ui-sm text-fg-3">{text('workEmpty')}</p> : null}
            <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
                {works.map(work => {
                    const shot = isWorkPreviewShot(work.draft.previewShot) ? work.draft.previewShot : undefined,
                        fresh = !!shot && shot.digest === work.stamp.digest;
                    return (
                        <li
                            key={work.draft.id}
                            data-work-preview-choice={work.draft.id}
                            data-work-preview-state={!shot ? 'none' : fresh ? 'fresh' : 'outdated'}
                            className="grid min-w-0 gap-1 border border-line p-2"
                        >
                            {shot ? (
                                <img
                                    src={`data:image/webp;base64,${shot.data}`}
                                    alt=""
                                    className={'aspect-[4/3] w-full object-contain' + (fresh ? '' : ' opacity-40')}
                                />
                            ) : (
                                <div className="aspect-[4/3] w-full bg-surface-2" />
                            )}
                            <strong className="truncate text-ui-sm text-fg-1">{work.draft.name}</strong>
                            {!shot ? (
                                <small className="text-ui-sm text-fg-3">{text('noShot')}</small>
                            ) : !fresh ? (
                                <small className="text-ui-sm text-fg-3">{text('outdated')}</small>
                            ) : null}
                            <Button
                                size="sm"
                                variant="outline"
                                disabled={!fresh}
                                onClick={() => onChoose({kind: 'preview', name: work.draft.name, preview: workPreviewImage({id: work.draft.id}, shot!)})}
                            >
                                {t('customImage.choose')}
                            </Button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
