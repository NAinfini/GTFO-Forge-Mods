import {CustomSoundError, customSoundMaxSeconds, readOggVorbis} from '../../forge/custom-sound.ts';

/** 浏览器解码输出的采样率；解码器会把任何来源重采样到这个率。 */
const decodeRate = 48000;
const blockFrames = 65536;
const vorbisQuality = 5;

/** 作者交来的任意普通音频（WAV、MP3、FLAC、OGG、M4A 等浏览器能解码的格式）转成 Ogg Vorbis 字节。已经是合规
 *  Ogg Vorbis（单声道或立体声）的原样保留，不二次编码；其余在浏览器内解码成 PCM，再用 WebAssembly 的 Vorbis 编码器
 *  编码，超过两个声道的取前两个。转码不改变响度，不截断长度；超过最长时长直接拒绝。编码器第一次用到才加载。 */
export async function transcodeToOgg(source: ArrayBuffer): Promise<Uint8Array<ArrayBuffer>> {
    const original = new Uint8Array(source);
    try {
        readOggVorbis(original);
        return original;
    } catch (error) {
        if (!(error instanceof CustomSoundError) || error.code === 'audio-too-long') throw error;
    }
    let decoded: AudioBuffer;
    try {
        decoded = await new OfflineAudioContext(2, 1, decodeRate).decodeAudioData(source.slice(0));
    } catch {
        throw new CustomSoundError('audio-decode');
    }
    if (decoded.length === 0) throw new CustomSoundError('audio-empty');
    if (decoded.duration > customSoundMaxSeconds) throw new CustomSoundError('audio-too-long', String(Math.round(decoded.duration)));
    const channels = decoded.numberOfChannels >= 2 ? 2 : 1;
    const {createOggEncoder} = await import('wasm-media-encoders');
    const encoder = await createOggEncoder();
    encoder.configure({channels, sampleRate: decoded.sampleRate, vbrQuality: vorbisQuality});
    const planes = Array.from({length: channels}, (_, index) => decoded.getChannelData(index));
    const parts: Uint8Array[] = [];
    for (let start = 0; start < decoded.length; start += blockFrames) {
        const part = encoder.encode(planes.map(plane => plane.subarray(start, Math.min(plane.length, start + blockFrames))));
        if (part.length) parts.push(part.slice());
    }
    parts.push(encoder.finalize().slice());
    const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let at = 0;
    for (const part of parts) {
        bytes.set(part, at);
        at += part.length;
    }
    readOggVorbis(bytes);
    return bytes;
}
