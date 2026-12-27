import {useEffect, useState} from 'react';
import {cn} from '../../shared/lib/utils.ts';

// The audition bar's waveform: the real loudness envelope of the clip being played, drawn behind the
// progress slider. It is read from the same content-addressed file the player streams (an immutable URL,
// so the browser serves it from cache) and decoded at a low sample rate: only its shape is needed.
// Nothing is drawn until the clip has decoded, and a clip the browser cannot decode simply keeps the
// plain slider; the waveform is never a fake or a placeholder.

const bars = 144;
const cache = new Map<string, Float32Array>();
const cacheLimit = 24;

async function readPeaks(src: string, signal: AbortSignal) {
    const cached = cache.get(src);
    if (cached) return cached;
    const response = await fetch(src, {signal});
    if (!response.ok) throw Error(String(response.status));
    const context = new OfflineAudioContext(1, 1, 8000);
    const decoded = await context.decodeAudioData(await response.arrayBuffer());
    const peaks = new Float32Array(bars),
        channels = Array.from({length: decoded.numberOfChannels}, (_, index) => decoded.getChannelData(index));
    const step = Math.max(1, Math.floor(decoded.length / bars));
    let loudest = 0;
    for (let bar = 0; bar < bars; bar++) {
        let peak = 0;
        for (const data of channels)
            for (let index = bar * step, end = Math.min(data.length, index + step); index < end; index++) {
                const value = Math.abs(data[index]!);
                if (value > peak) peak = value;
            }
        peaks[bar] = peak;
        if (peak > loudest) loudest = peak;
    }
    // Scaled to the clip's own loudest moment, so a quiet ambience still shows its shape.
    if (loudest > 0) for (let bar = 0; bar < bars; bar++) peaks[bar] = peaks[bar]! / loudest;
    if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value!);
    cache.set(src, peaks);
    return peaks;
}

/** The decoded envelope of `src`, or null while it loads, when it fails, or with no source. */
export function useWaveform(src: string | null) {
    const [state, setState] = useState<{src: string; peaks: Float32Array} | null>(null);
    useEffect(() => {
        if (!src || typeof OfflineAudioContext === 'undefined') return;
        const controller = new AbortController();
        readPeaks(src, controller.signal).then(
            peaks => {
                if (!controller.signal.aborted) setState({src, peaks});
            },
            () => {}
        );
        return () => controller.abort();
    }, [src]);
    return state && state.src === src ? state.peaks : null;
}

/** The envelope as bars; the part already played is amber like the slider's filled track. */
export function Waveform({peaks, progress, className}: {peaks: Float32Array; progress: number; className?: string}) {
    const played = Math.round(Math.max(0, Math.min(1, progress)) * bars);
    return (
        <svg aria-hidden="true" data-audio-waveform="" viewBox={`0 0 ${bars} 32`} preserveAspectRatio="none" className={cn('pointer-events-none', className)}>
            {Array.from(peaks, (peak, index) => {
                const height = Math.max(1.5, peak * 30);
                return (
                    <rect
                        key={index}
                        x={index + 0.15}
                        y={16 - height / 2}
                        width=".7"
                        height={height}
                        rx=".35"
                        fill={index < played ? 'var(--ui-accent)' : 'var(--ui-fg-3)'}
                        opacity={index < played ? 1 : 0.4}
                    />
                );
            })}
        </svg>
    );
}
