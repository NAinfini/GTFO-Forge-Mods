import {useEffect, useRef, useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import {LoaderCircle, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX} from 'lucide-react';
import {IconButton} from '../../shared/ui/button.tsx';
import {Slider} from '../../shared/ui/slider.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {audioPlayback} from './audio-playback.ts';
import {audioSource} from './audio-data.ts';
import {Waveform, useWaveform} from './audio-waveform.tsx';

const clock = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
const sliderValue = (value: number | readonly number[]) => (typeof value === 'number' ? value : value[0]);

type AudioPlayerProps = {
    /**
     * The sound the reader picked; absent until they pick one, and the bar then says nothing is
     * selected instead of showing whatever the shared preview last held.
     * `name` is a node because the page hands it down already wrapped in its tooltip; `action` is
     * shown under it (the audio library's download).
     */
    track?: {name: ReactNode; meta?: string; action?: ReactNode; icon?: ReactNode};
    onPrevious: () => void;
    onNext: () => void;
    hasPrevious: boolean;
    hasNext: boolean;
};

/**
 * The audio library's transport bar over the shared preview playback. It is the page's last row,
 * so it stays in view while the list scrolls. Columns follow the page: the track sits under the
 * category list, the transport under the sound list, the volume at the end.
 */
export function AudioPlayer({track, onPrevious, onNext, hasPrevious, hasNext}: AudioPlayerProps) {
    const playback = audioPlayback(),
        state = useSyncExternalStore(playback.subscribe, playback.getSnapshot),
        previousVolume = useRef(1);
    useLanguage();
    useEffect(() => {
        if (state.error) notify(t('audio.playbackFailed'), {id: 'audio-playback-error'});
    }, [state.error]);
    const volume = Math.round(state.volume * 100);
    const loaded = !!track && !!state.clip,
        time = loaded ? state.time : 0,
        length = loaded ? state.duration : 0;
    const peaks = useWaveform(loaded && state.clip ? audioSource(state.clip) : null);
    return (
        <div
            data-audio-player=""
            className="grid w-full grid-cols-[calc(var(--ui-left-w)-24px)_minmax(0,1fr)_12rem] items-center gap-6 px-6 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] max-[1050px]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] max-[1050px]:gap-x-4 max-[1050px]:gap-y-1 max-[1050px]:px-4 max-[760px]:grid-cols-[minmax(0,1fr)_auto] max-[760px]:gap-x-3 max-[760px]:px-3"
        >
            <div data-audio-track={track ? 'selected' : 'none'} className="flex min-w-0 items-center gap-3 max-[1050px]:col-start-1 max-[1050px]:row-start-1">
                {track?.icon ?? (
                    <span
                        aria-hidden
                        className={cn(
                            'grid size-10 shrink-0 place-items-center rounded-control max-[760px]:hidden',
                            track ? 'bg-accent-soft text-accent-soft-ink' : 'border border-dashed border-line-strong text-fg-3'
                        )}
                    >
                        <Volume2 className="size-5" />
                    </span>
                )}
                {track ? (
                    <div className="min-w-0">
                        <strong data-audio-track-name="" className="block text-ui font-semibold text-fg-1">
                            {track.name}
                        </strong>
                        {track.meta && (
                            <span data-audio-track-meta="" className="mt-0.5 block text-ui-sm text-fg-3 [overflow-wrap:anywhere]">
                                {track.meta}
                            </span>
                        )}
                        {track.action}
                    </div>
                ) : (
                    <div className="min-w-0" data-audio-track-empty="">
                        <strong className="block text-ui font-medium text-fg-2">{t('audio.nothingSelected')}</strong>
                        <span className="mt-0.5 block text-ui-sm text-fg-3">{t('audio.nothingSelectedHelp')}</span>
                    </div>
                )}
            </div>
            <div
                data-audio-transport=""
                className="flex min-w-0 items-center gap-4 max-[1050px]:col-start-2 max-[1050px]:row-span-2 max-[1050px]:row-start-1 max-[760px]:col-span-2 max-[760px]:col-start-1 max-[760px]:row-span-1 max-[760px]:row-start-2 max-[760px]:gap-2"
            >
                <div className="flex shrink-0 items-center gap-1">
                    <IconButton label={t('audio.previousSound')} icon={<SkipBack />} disabled={!hasPrevious} onClick={onPrevious} />
                    <IconButton
                        data-audio-play=""
                        variant="default"
                        size="icon-lg"
                        className="rounded-full"
                        label={state.playing ? t('audio.pause') : t('audio.play')}
                        disabled={!loaded}
                        onClick={() => playback.toggle()}
                        icon={loaded && state.loading ? <LoaderCircle className="motion-safe:animate-spin" /> : loaded && state.playing ? <Pause /> : <Play />}
                    />
                    <IconButton label={t('audio.nextSound')} icon={<SkipForward />} disabled={!hasNext} onClick={onNext} />
                </div>
                <div className="flex min-w-0 flex-1 items-center gap-3 font-mono text-ui-sm text-fg-3 tabular-nums">
                    <span data-audio-time="" className="w-9 shrink-0">
                        {clock(time)}
                    </span>
                    {/* 波形就是这段录音真实的响度轮廓，画在进度条底下；解码出来之前只有普通进度条。 */}
                    <div
                        className={cn(
                            'relative flex h-10 min-w-0 flex-1 items-center',
                            peaks && '[&_[data-slot=slider-track]]:bg-transparent [&_[data-slot=slider-range]]:bg-transparent'
                        )}
                    >
                        {peaks && <Waveform peaks={peaks} progress={length ? time / length : 0} className="absolute inset-x-0 inset-y-2 h-6 w-full" />}
                        <Slider
                            data-audio-progress=""
                            thumbLabels={[t('audio.progress')]}
                            min={0}
                            max={length || 1}
                            step={0.01}
                            value={Math.min(time, length)}
                            disabled={!loaded}
                            onValueChange={value => playback.seek(sliderValue(value))}
                            className="relative"
                        />
                    </div>
                    <span className="w-9 shrink-0 text-right">{clock(length)}</span>
                </div>
            </div>
            <div
                data-audio-volume=""
                className="flex w-full max-w-48 min-w-0 items-center gap-2 justify-self-end text-fg-3 max-[1050px]:col-start-1 max-[1050px]:row-start-2 max-[1050px]:justify-self-start max-[760px]:col-start-2 max-[760px]:row-start-1 max-[760px]:w-32"
            >
                <IconButton
                    size="icon-sm"
                    label={state.volume === 0 ? t('audio.unmute') : t('audio.mute')}
                    icon={state.volume === 0 ? <VolumeX /> : <Volume2 />}
                    onClick={() => {
                        if (state.volume) {
                            previousVolume.current = state.volume;
                            playback.setVolume(0);
                        } else playback.setVolume(previousVolume.current);
                    }}
                />
                <Slider
                    thumbLabels={[t('audio.volumeLabel')]}
                    min={0}
                    max={100}
                    step={1}
                    value={volume}
                    onValueChange={value => playback.setVolume(sliderValue(value) / 100)}
                />
                <span className="w-9 shrink-0 text-right font-mono text-ui-sm tabular-nums">{volume}%</span>
            </div>
        </div>
    );
}
