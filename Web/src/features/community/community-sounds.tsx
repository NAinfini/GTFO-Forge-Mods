import {useEffect, useMemo, useRef, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useLocation, useRouter} from '@tanstack/react-router';
import {Archive, MapPin, Trash2, Upload} from 'lucide-react';
import type {SessionResponse} from '../../forge/api-contract.ts';
import {editorsHere} from '../../shared/desktop-host.ts';
import {placeInLevel} from '../../shared/editor/use-in-level.tsx';
import {removeFromAudioLibrary, renameInAudioLibrary} from '../../shared/storage/audio-library.ts';
import {t, languageTag} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {failureText} from '../../shared/api/community-resources.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {confirm} from '../../shared/ui/alert-dialog.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '../../shared/ui/table.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {statusLooks} from '../../shared/visual/kinds.ts';
import {ToneBadge} from '../../shared/visual/pieces.tsx';
import {BrowseMain} from '../../shared/ui/browse-layout.tsx';
import {CustomSoundError, type CustomSound} from '../../forge/custom-sound.ts';
import {audioLibraryQuery} from '../audio/audio-library-query.ts';
import {CustomSoundPlayer} from '../audio/custom-sound-player.tsx';
import {communityKeys, ownSharesQuery} from './community-api.ts';
import {showResourcePublishDialog} from '../../shared/editor/publish-consent.tsx';
import {publishLocalResource} from '../../shared/storage/work-resources.ts';
import {SearchField, Toolbar, communityBody} from './community-browse.tsx';

const text = (key: string, params?: Record<string, unknown>) => t('customAudio.' + key, params);
const refusalText = (failure: unknown) => (failure instanceof CustomSoundError ? text('error.' + failure.code) : failureText(failure));
const sizeText = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** 一段声音在社区里的状态：本机没有发布过就是「仅本机」。 */
type Published = 'local' | 'published' | 'deleted' | 'removed' | 'unavailable';
const publishedLook = {
    local: statusLooks.local,
    published: statusLooks.published,
    deleted: {tone: 'neutral' as const, icon: Archive},
    removed: {tone: 'danger' as const, icon: Archive},
    unavailable: {tone: 'neutral' as const, icon: Archive}
};

/** 社区作品页的「我的声音」：这台电脑上保存的声音。上传、试听、改名、发布到社区、用到关卡和删除都在这一张表里；
 *  声音只存在本机，所以没登录也能用，发布到社区才需要登录。 */
export function SoundsView({session}: {session: SessionResponse | null}) {
    useLanguage();
    const client = useQueryClient(),
        router = useRouter(),
        library = useQuery(audioLibraryQuery),
        own = useQuery({...ownSharesQuery, enabled: !!session});
    const [search, setSearch] = useState(''),
        [busy, setBusy] = useState<string | null>(null),
        [failure, setFailure] = useState<string | null>(null);
    const local = useLocation({select: location => (location.search as {local?: string}).local ?? null});
    const lifetime = useRef<AbortController | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        lifetime.current = controller;
        return () => {
            controller.abort();
            if (lifetime.current === controller) lifetime.current = null;
        };
    }, []);
    const published = useMemo(() => new Map((own.data?.audio ?? []).map(item => [item.id + '@' + item.revision, item.status as Published])), [own.data]);
    const needle = search.trim().toLocaleLowerCase(),
        clips = (library.data?.clips ?? []).filter(clip => clip.name.toLocaleLowerCase().includes(needle));
    const refresh = () => client.invalidateQueries({queryKey: audioLibraryQuery.queryKey});
    const run = async (key: string, task: () => Promise<void>) => {
        setBusy(key);
        setFailure(null);
        try {
            await task();
        } catch (error) {
            setFailure(refusalText(error));
        } finally {
            setBusy(null);
        }
    };
    useEffect(() => {
        if (local) document.querySelector(`[data-sound-row="${CSS.escape(local)}"]`)?.scrollIntoView({block: 'nearest'});
    }, [local, library.data]);

    async function upload() {
        const signal = lifetime.current?.signal;
        if (!signal) return;
        const {showSoundUploadDialog} = await import('../audio/sound-upload-dialog.tsx');
        const clip = await showSoundUploadDialog(signal);
        if (clip && !signal.aborted) {
            await refresh();
            notify(text('upload.done', {name: clip.name}), {type: 'success', id: 'sound-upload'});
        }
    }
    function rename(clip: CustomSound, name: string) {
        const next = name.trim();
        if (next === clip.name) return;
        if (next.length < 1 || next.length > 80) {
            setFailure(text('error.audio-name'));
            return;
        }
        void run(clip.reference.id, async () => {
            await renameInAudioLibrary(clip.reference.id, next);
            await refresh();
        });
    }
    async function remove(clip: CustomSound) {
        await confirm({
            title: text('removeTitle'),
            message: text('removeBody', {name: clip.name}),
            confirmLabel: text('deletePermanently'),
            danger: true,
            onConfirm: async () => {
                try {
                    await removeFromAudioLibrary(clip.reference.id);
                    await refresh();
                } catch (error) {
                    setFailure(refusalText(error));
                }
            }
        });
    }
    async function removeUnreadable() {
        const ids = library.data?.unreadable ?? [];
        await confirm({
            title: text('removeUnreadable'),
            message: text('removeUnreadableBody', {count: ids.length}),
            confirmLabel: text('deletePermanently'),
            danger: true,
            onConfirm: async () => {
                try {
                    for (const id of ids) await removeFromAudioLibrary(id);
                    await refresh();
                } catch (error) {
                    setFailure(refusalText(error));
                }
            }
        });
    }
    async function publish(clip: CustomSound) {
        if (!session) return;
        const signal = lifetime.current?.signal;
        if (!signal) return;
        const rights = await showResourcePublishDialog(signal, {name: clip.name, ...(clip.rights ? {stored: clip.rights} : {})});
        if (!rights) return;
        await run(clip.reference.id, async () => {
            const {existing} = await publishLocalResource('audio', clip as unknown as Record<string, unknown>, rights, session.csrf, signal);
            await Promise.all([client.invalidateQueries({queryKey: communityKeys.all}), refresh()]);
            notify(text(existing ? 'sounds.publishedExisting' : 'sounds.published', {name: clip.name}), {type: 'success', id: 'sound-publish'});
        });
    }
    async function useInLevel(clip: CustomSound) {
        const signal = lifetime.current?.signal;
        if (!signal) return;
        try {
            const back = new URL(location.href);
            back.search = '';
            back.hash = 'sounds';
            back.searchParams.set('local', clip.reference.id);
            await placeInLevel(router, {
                work: {kind: 'audio', ...clip.reference, name: clip.name},
                signal,
                back: back.pathname + back.search + back.hash
            });
        } catch (error) {
            if (!signal.aborted) setFailure(failureText(error));
        }
    }

    const total = library.data?.clips.length ?? 0;
    return (
        <BrowseMain
            aria-label={t('community.sounds')}
            className="min-h-0 flex-1"
            data-community-sounds=""
            toolbar={
                <Toolbar className="mb-0 w-full" onSubmit={() => undefined}>
                    <SearchField id="sounds-search" label={text('searchLabel')} value={search} onChange={setSearch} />
                    {library.data && (
                        <span role="status" className="ml-auto shrink-0 font-mono text-label text-fg-3 tabular-nums">
                            {text('sounds.count', {count: total.toLocaleString(languageTag())})}
                        </span>
                    )}
                    <Button data-sound-upload="" type="button" onClick={() => void upload().catch(error => setFailure(refusalText(error)))}>
                        <Upload />
                        {text('sounds.upload')}
                    </Button>
                </Toolbar>
            }
            bodyClassName={communityBody}
        >
            {failure && <InlineNotice tone="danger" className="mb-3" title={text('failed')} description={failure} />}
            {library.data && library.data.unreadable.length > 0 && (
                <InlineNotice
                    tone="warn"
                    className="mb-3"
                    title={text('unreadable', {count: library.data.unreadable.length})}
                    action={
                        <Button size="sm" variant="destructive" onClick={() => void removeUnreadable()}>
                            <Trash2 />
                            {text('removeUnreadable')}
                        </Button>
                    }
                />
            )}
            {library.isPending ? (
                <div aria-busy="true" className="grid gap-2">
                    <Skeleton className="h-14" />
                    <Skeleton className="h-14" />
                    <Skeleton className="h-14" />
                </div>
            ) : library.error ? (
                <InlineNotice
                    tone="danger"
                    title={text('libraryUnavailable', {reason: library.error.message})}
                    action={
                        <Button size="sm" variant="outline" onClick={() => void library.refetch()}>
                            {t('audio.retry')}
                        </Button>
                    }
                />
            ) : !clips.length ? (
                <Empty
                    icon={<EmptyIllustration art={total ? 'search' : 'audio'} tone="audio" />}
                    className="my-4"
                    title={text(total ? 'sounds.noMatch' : 'sounds.empty')}
                    actions={
                        total ? (
                            <Button variant="secondary" size="sm" onClick={() => setSearch('')}>
                                {t('community.uploadsClear')}
                            </Button>
                        ) : (
                            <Button size="sm" onClick={() => void upload().catch(error => setFailure(refusalText(error)))}>
                                <Upload />
                                {text('sounds.upload')}
                            </Button>
                        )
                    }
                />
            ) : (
                <div className="overflow-hidden rounded-control border border-line bg-panel">
                    <Table aria-label={text('title')} data-sounds-table="">
                        <TableHeader>
                            <TableRow className="h-row hover:bg-transparent">
                                <TableHead className="w-12">
                                    <span className="sr-only">{text('play')}</span>
                                </TableHead>
                                <TableHead>{text('nameLabel')}</TableHead>
                                <TableHead className="w-24 max-[1050px]:hidden">{text('sounds.size')}</TableHead>
                                <TableHead className="w-44 max-[1050px]:hidden">{text('sounds.source')}</TableHead>
                                <TableHead className="w-28 max-[760px]:hidden">{text('sounds.status')}</TableHead>
                                <TableHead className="w-28">
                                    <span className="sr-only">{text('sounds.actions')}</span>
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {clips.flatMap(clip => {
                                const key = clip.reference.id,
                                    state: Published = published.get(key + '@' + clip.reference.revision) ?? 'local',
                                    look = publishedLook[state];
                                const rowBusy = busy === key,
                                    publishReason = !session
                                        ? text('sounds.signInToPublish')
                                        : state === 'published'
                                          ? text('sounds.alreadyPublished')
                                          : undefined;
                                const row = (
                                    <TableRow key={key} data-sound-row={key} data-state={local === key ? 'selected' : undefined} className="h-14">
                                        <TableCell>
                                            <CustomSoundPlayer sound={clip} />
                                        </TableCell>
                                        <TableCell className="min-w-0">
                                            <span className="flex items-center gap-1">
                                                <Input
                                                    key={clip.name}
                                                    data-custom-audio-name={key}
                                                    aria-label={text('nameLabel')}
                                                    defaultValue={clip.name}
                                                    maxLength={80}
                                                    disabled={rowBusy}
                                                    className="h-8 border-transparent bg-transparent px-2 hover:border-line focus:border-line"
                                                    onBlur={event => rename(clip, event.currentTarget.value)}
                                                    onKeyDown={event => {
                                                        if (event.nativeEvent.isComposing) return;
                                                        if (event.key === 'Enter') {
                                                            event.preventDefault();
                                                            event.currentTarget.blur();
                                                        } else if (event.key === 'Escape') {
                                                            event.currentTarget.value = clip.name;
                                                            event.currentTarget.blur();
                                                        }
                                                    }}
                                                />
                                            </span>
                                            <span className="mt-0.5 hidden items-center gap-1 px-1 max-[760px]:flex">
                                                <ToneBadge tone={look.tone} icon={look.icon}>
                                                    {text('sounds.state.' + state)}
                                                </ToneBadge>
                                            </span>
                                        </TableCell>
                                        <TableCell className="font-mono text-ui-sm text-fg-2 tabular-nums max-[1050px]:hidden">
                                            {sizeText(clip.bytes)}
                                        </TableCell>
                                        <TableCell className="text-ui-sm text-fg-2 max-[1050px]:hidden">
                                            {clip.rights ? t('community.publishConsent.rights.' + clip.rights.statement) : '—'}
                                        </TableCell>
                                        <TableCell data-state={state} className="max-[760px]:hidden">
                                            <ToneBadge tone={look.tone} icon={look.icon}>
                                                {text('sounds.state.' + state)}
                                            </ToneBadge>
                                        </TableCell>
                                        <TableCell>
                                            <span className="flex items-center justify-end gap-0.5">
                                                <IconButton
                                                    size="icon-sm"
                                                    variant="ghost"
                                                    data-sound-publish={key}
                                                    label={text('sounds.publish')}
                                                    icon={<Upload />}
                                                    disabled={rowBusy || !!publishReason}
                                                    disabledReason={publishReason}
                                                    onClick={() => void publish(clip)}
                                                />
                                                {editorsHere() && (
                                                    <IconButton
                                                        size="icon-sm"
                                                        variant="ghost"
                                                        data-use-audio-in-level={key}
                                                        label={t('useInLevel.use')}
                                                        icon={<MapPin />}
                                                        disabled={rowBusy}
                                                        onClick={() => void useInLevel(clip)}
                                                    />
                                                )}
                                                <IconButton
                                                    size="icon-sm"
                                                    variant="destructive-ghost"
                                                    data-custom-audio-remove={key}
                                                    label={text('remove')}
                                                    icon={<Trash2 />}
                                                    disabled={rowBusy}
                                                    onClick={() => void remove(clip)}
                                                />
                                            </span>
                                        </TableCell>
                                    </TableRow>
                                );
                                return [row];
                            })}
                        </TableBody>
                    </Table>
                </div>
            )}
        </BrowseMain>
    );
}
