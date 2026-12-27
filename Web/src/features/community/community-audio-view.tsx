import type {ReactNode} from 'react';
import {useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {Package, Play, Square} from 'lucide-react';
import type {CommunityAudioResource} from '../../forge/api-contract.ts';
import {ResourceStats, ResourceDetailsButton, ResourceDownloadButton} from './community-usage.tsx';
import {fetchCommunityAudioBytes} from '../audio/community-audio-download.ts';
import {bytesToBase64} from '../../forge/base64.ts';
import {Button} from '../../shared/ui/button.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {useCustomSoundPreview} from '../audio/custom-sound-preview.ts';
import {contentLooks} from '../../shared/visual/kinds.ts';
import {AuthorName, CommunityCard, DeleteAction, KindBadge, ReasonAction, RelativeTime, stateText, tr} from './community-parts.tsx';

const sizeText = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** 试听一段社区声音：点开时才取字节，浏览器直接播放。 */
export function AudioPlayButton({item}: {item: Pick<CommunityAudioResource, 'id' | 'name'>}) {
    const preview = useCustomSoundPreview(),
        client = useQueryClient(),
        [loading, setLoading] = useState(false);
    const source = {reference: {id: item.id, revision: ''}, data: ''},
        playing = preview.playing(source);
    async function toggle() {
        if (playing) {
            preview.stop();
            return;
        }
        setLoading(true);
        try {
            const data = await client.fetchQuery({
                queryKey: ['community-audio-bytes', item.id],
                staleTime: Infinity,
                queryFn: async ({signal}) => bytesToBase64(await fetchCommunityAudioBytes(item.id, signal))
            });
            preview.toggle({...source, data});
        } catch {
            notify(t('customAudio.preview.decode-failed'), {id: 'community-audio-preview-error'});
        } finally {
            setLoading(false);
        }
    }
    return (
        <Button variant="outline" size="sm" disabled={loading} data-community-audio-play={item.id} onClick={() => void toggle()}>
            {playing ? <Square className="fill-current" /> : <Play />}
            {tr('audioPlay')}
        </Button>
    );
} /** 一段社区音频，和作品卡同一种卡：音频色图标方块、名字、大小，下面是原作者和时间，再下面是读者能做的事。
 *  `status` 给了就在名字旁边放发布状态徽章（我的上传）；没给时不在发布中的状态写进作者行。 */
export function AudioCard({
    item,
    status,
    onReport,
    onDelete
}: {
    item: CommunityAudioResource;
    status?: ReactNode;
    onReport?: (reason: string) => Promise<void>;
    onDelete?: () => Promise<void>;
}) {
    const live = item.status === 'published',
        look = contentLooks.audio;
    const secondary = (
        <>
            {onDelete && live && <DeleteAction help={tr('deleteResourceHelp')} onDelete={onDelete} />}
            {onReport && live && (
                <ReasonAction
                    className="open:basis-full"
                    title="reportAudio"
                    onSubmit={async reason => {
                        await onReport(reason);
                        return 'reportSent';
                    }}
                />
            )}
        </>
    );
    return (
        <CommunityCard
            data-community-audio={item.id}
            tone={look.tone}
            icon={look.icon}
            title={item.name}
            badges={
                <>
                    <KindBadge kind="audio" />
                    {status}
                </>
            }
            meta={
                <>
                    {item.author && <AuthorName name={item.author} />}
                    <RelativeTime value={item.created} />
                    <span className="inline-flex items-center gap-1 font-mono">
                        <Package aria-hidden="true" className="size-3.5 text-fg-3" />
                        {sizeText(item.bytes)}
                    </span>
                    {!live && !status && <span>{stateText(item.status)}</span>}
                </>
            }
            footer={
                live || item.status === 'unavailable' ? (
                    <>
                        <AudioPlayButton item={item} />
                        <ResourceDownloadButton kind="audio" id={item.id} name={item.name} />
                        <ResourceDetailsButton kind="audio" id={item.id} name={item.name} author={item.author} />
                        <span aria-hidden="true" className="flex-1" />
                        {secondary}
                    </>
                ) : undefined
            }
        >
            <ResourceStats counts={item} />
        </CommunityCard>
    );
}
