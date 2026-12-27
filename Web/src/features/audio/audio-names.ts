import {getLanguage} from '../../shared/i18n/i18n.ts';

/** 音频库给每条声音和角色对话起的名字（音频页同一行的名字），按语言缓存一份；只读音频页的小清单。 */
const audioNames = new Map<string, Promise<Map<string, string>>>();
export function loadAudioNames(): Promise<Map<string, string>> {
    const language = getLanguage();
    if (!audioNames.has(language))
        audioNames.set(
            language,
            (async () => {
                const [{loadAudioBrowseCatalog}, {audioEntryName}] = await Promise.all([import('./audio-browse-data.ts'), import('./audio-data.ts')]);
                const {entries} = await loadAudioBrowseCatalog();
                return new Map(
                    entries.flatMap(entry => entry.references.map(row => [`${row.kind}:${row.id}`, audioEntryName({id: entry.key, name: row.name})] as const))
                );
            })()
        );
    return audioNames.get(language)!;
}
