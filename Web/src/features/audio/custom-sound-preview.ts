import {useCallback, useEffect, useRef, useState} from 'react';
import {base64ToBytes} from '../../forge/base64.ts';
import type {CustomSound} from '../../forge/custom-sound.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {soundData} from '../../shared/storage/resource-bytes.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {audioPlayback} from './audio-playback.ts';
import {errorMessage} from '../../forge/json.ts';

/** 试听只需要声音的身份与 Ogg 字节；社区里还没存进作品的声音也能用。 */
export type CustomSoundSource = Pick<CustomSound, 'reference' | 'data'>;

const soundKey = (sound: CustomSoundSource) => sound.reference.id + '@' + sound.reference.revision;
/** 试听一段自定义声音：浏览器直接播放 Ogg 字节，同一时间只听一段，也不与游戏声音库的播放器同时响。离开页面就停。 */
export function useCustomSoundPreview() {
    const [active, setActive] = useState<string | null>(null);
    const run = useRef<{audio: HTMLAudioElement; url: string} | null>(null);
    const stop = useCallback(() => {
        const current = run.current;
        run.current = null;
        if (current) {
            current.audio.onended = null;
            current.audio.onerror = null;
            current.audio.pause();
            URL.revokeObjectURL(current.url);
        }
        setActive(null);
    }, []);
    useEffect(() => stop, [stop]);
    const asked = useRef(0);
    const toggle = useCallback(
        async (sound: CustomSoundSource) => {
            const key = soundKey(sound),
                ask = ++asked.current;
            if (active === key) {
                stop();
                return;
            }
            stop();
            audioPlayback().pause();
            // 只留引用的声音现取；被删了就说被删了，取不到是可重试的错误。
            let data: string | null = sound.data;
            if (!data)
                try {
                    data = await soundData(sound.reference);
                    if (!data) notify(t('sharedUi.resource.audioPreviewRemoved'), {id: 'custom-sound-preview-error'});
                } catch (error) {
                    notify(errorMessage(error), {id: 'custom-sound-preview-error'});
                    data = null;
                }
            if (!data || ask !== asked.current) return;
            const url = URL.createObjectURL(new Blob([base64ToBytes(data)], {type: 'audio/ogg'})),
                audio = new Audio(url),
                entry = {audio, url};
            run.current = entry;
            setActive(key);
            const fail = () => {
                if (run.current !== entry) return;
                stop();
                notify(t('customAudio.preview.decode-failed'), {id: 'custom-sound-preview-error'});
            };
            audio.onended = () => {
                if (run.current === entry) stop();
            };
            audio.onerror = fail;
            audio.play().catch(fail);
        },
        [active, stop]
    );
    return {playing: (sound: CustomSoundSource) => active === soundKey(sound), toggle, stop};
}
