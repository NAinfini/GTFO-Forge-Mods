import type {AudioCatalog} from './api-contract.ts';
import {isRecord} from './json.ts';
import {defineDataResource} from './lib/data-resource.ts';
import {formatVersion} from './forge-version.ts';

/** Same ids, names, loop pairs and first audition as the full catalog. Only closed behavior fields use this index. The publication
 *  builds it from the schema-checked full catalog (Tools/Forge/build-editor-catalogs.ts), so the page checks the header only. */
const audioFieldIndex = defineDataResource('data/catalogs/audio-field-index.json', value => {
    if (
        !isRecord(value) ||
        value.format !== 'forge.audio-field-index' ||
        value.version !== formatVersion ||
        typeof value.sourceSha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(value.sourceSha256)
    )
        throw Error('AUDIO_FIELD_INDEX_INVALID');
    return value.catalog as AudioCatalog;
});
export const loadAudioFieldIndex = audioFieldIndex.load;

/** The game's stop event ids: all a behavior check needs, published apart so editors do not wait for the field index. */
const audioStopEvents = defineDataResource('data/catalogs/audio-stop-events.json', value => {
    if (!Array.isArray(value) || !value.every(id => Number.isSafeInteger(id))) throw Error('AUDIO_FIELD_INDEX_INVALID');
    return new Set(value as number[]);
});
export const getAudioStopEvents = audioStopEvents.get;
