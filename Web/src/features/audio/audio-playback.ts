import type {AudioClip} from '../../forge/api-contract.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {audioSource} from './audio-data.ts';
interface AudioPlaybackState {
    clip: AudioClip | null;
    playing: boolean;
    loading: boolean;
    error: boolean;
    time: number;
    duration: number;
    volume: number;
}
interface AudioPlaybackListState {
    clip: AudioClip | null;
    playing: boolean;
}
const volumeKey = 'gtfo-forge-audio-volume';
class AudioPlayback {
    private state: AudioPlaybackState = {clip: null, playing: false, loading: false, error: false, time: 0, duration: 0, volume: 1};
    private listState: AudioPlaybackListState = {clip: null, playing: false};
    private listeners = createListeners();
    private generation = 0;
    constructor(
        private audio: HTMLAudioElement,
        private storage: Pick<Storage, 'getItem' | 'setItem'> | null
    ) {
        try {
            const saved = storage?.getItem(volumeKey);
            if (saved !== null && saved !== undefined && Number.isFinite(Number(saved))) this.state.volume = Math.max(0, Math.min(1, Number(saved)));
        } catch {
            /* 浏览器存储不可用：用默认音量 */
        }
        audio.volume = this.state.volume;
        audio.preload = 'none';
        audio.addEventListener('timeupdate', () => this.update({time: audio.currentTime}));
        audio.addEventListener('durationchange', () => {
            if (Number.isFinite(audio.duration)) this.update({duration: audio.duration});
        });
        audio.addEventListener('play', () => this.update({playing: true, loading: false, error: false}));
        audio.addEventListener('pause', () => this.update({playing: false}));
        audio.addEventListener('ended', () => this.update({playing: false, time: audio.duration}));
        audio.addEventListener('waiting', () => this.update({loading: true}));
        audio.addEventListener('playing', () => this.update({loading: false}));
        audio.addEventListener('error', () => {
            if (this.state.clip) this.update({playing: false, loading: false, error: true});
        });
    }
    private update(change: Partial<AudioPlaybackState>) {
        this.state = {...this.state, ...change};
        if (this.listState.clip !== this.state.clip || this.listState.playing !== this.state.playing)
            this.listState = {clip: this.state.clip, playing: this.state.playing};
        this.listeners.emit();
    }
    getSnapshot = () => this.state;
    // The library only needs selection and play/pause. Keep this object stable across time, volume
    // and waveform updates so a playing clip does not rerender every visible catalogue row.
    getListSnapshot = () => this.listState;
    subscribe = this.listeners.subscribe;
    selectClip(clip: AudioClip) {
        // Re-selecting the clip that just failed is the retry the failure message asks for: a
        // media element keeps its error until its source is set again, so returning early here
        // made the second press replay the same failed element and never reload the file.
        const failed = this.state.clip?.id === clip.id && this.state.error;
        if (this.state.clip?.id === clip.id && !failed) return;
        this.pause();
        this.audio.src = audioSource(clip);
        this.update({clip, time: 0, duration: clip.duration, error: false});
    }
    async playClip(clip: AudioClip) {
        this.selectClip(clip);
        const generation = ++this.generation;
        this.update({loading: true});
        try {
            await this.audio.play();
        } catch {
            if (generation === this.generation) this.update({playing: false, loading: false, error: true});
        }
    }
    toggle() {
        if (this.state.playing) this.pause();
        else if (this.state.clip) void this.playClip(this.state.clip);
    }
    pause() {
        ++this.generation;
        this.audio.pause();
        this.update({playing: false, loading: false});
    }
    seek(time: number) {
        if (!this.state.clip || !Number.isFinite(time)) return;
        const value = Math.max(0, Math.min(this.state.duration, time));
        this.audio.currentTime = value;
        this.update({time: value});
    }
    setVolume(volume: number, persist = true) {
        if (!Number.isFinite(volume)) return;
        volume = Math.max(0, Math.min(1, volume));
        this.audio.volume = volume;
        this.update({volume});
        if (persist)
            try {
                this.storage?.setItem(volumeKey, String(volume));
            } catch {
                /* 浏览器存储不可用：音量只对本次访问有效 */
            }
    }
}
let shared: AudioPlayback;
export function audioPlayback() {
    if (!shared) {
        let storage = null;
        try {
            storage = localStorage;
        } catch {
            /* 浏览器存储不可用：不持久化音量 */
        }
        shared = new AudioPlayback(new Audio(), storage);
        window.addEventListener('storage', event => {
            if (event.key === volumeKey && event.newValue !== null) shared.setVolume(Number(event.newValue), false);
        });
    }
    return shared;
}
