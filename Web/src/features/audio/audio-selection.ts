import type {AudioCategory, AudioClip, AudioGroup, AudioReference, GraphAudioPurpose} from '../../forge/api-contract.ts';
import {getLanguage} from '../../shared/i18n/i18n.ts';
import {audioEntryName, audioSearchNames} from './audio-data.ts';

/**
 * The catalogue slice the selection layer reads, so a fixture is a plain object of that
 * shape. The groups are what tells a row its own name: the publication names the entry
 * an author picks, and a dialogue that exposes the same audio as an event shares one.
 */
interface AudioCatalogSource {
    categories: AudioCategory[];
    clips: AudioClip[];
    previews: AudioClip[];
    events: AudioReference[];
    dialogues: AudioReference[];
    groups?: AudioGroup[];
}

export interface AudioOption {
    /** Stable identity: kind plus the native catalog id. */
    key: string;
    kind: 'event' | 'dialogue';
    /** Wwise event id for an event, PlayerDialog id for a dialogue. */
    id: number;
    /** The published catalogue name, which is a Wwise id rather than a word. */
    name: string;
    /** The name a reader sees, in the language the picker was opened in. */
    displayName: string;
    /** Every name a search can match: both languages and the published name. */
    searchNames: string[];
    category: string /** Reported only when the catalogue states it; absent means the catalogue does not know. */;
    loop?: boolean;
    positioning?: '2d' | '3d';
    /** The loop this option stops, and the event that stops it. */
    stopEvent?: number;
    stopName?: string;
    /** The variant used when a row has no rendered preview to play. */
    clips: AudioClip[];
    previews: AudioClip[];
    /** Dialogue only: one entry per character variant, each a list of line event ids. */
    alternatives: {lines: number[]}[];
}

export interface AudioFilter {
    /** The picker's own value: the all sentinel, the uncategorized sentinel, or one catalogue id. */
    category?: string;
    query?: string;
}

const normalize = (value: string) => value.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
const matchText = (value: unknown) => normalize(String(value ?? ''));

/**
 * The catalogue is the only source of these two answers, so an entry that does not
 * state them stays unknown instead of being reported as a non-loop or a 2D sound.
 * The publication also records a loop's pairing on the entry that starts it, and a paired
 * stop event is proof by itself that the entry loops: there would be nothing to stop
 * otherwise. That pairing, not the published flag, is what makes such an entry a loop here.
 */
export const loopingAudio = (option: AudioOption) => option.kind === 'event' && (option.loop === true || option.stopEvent !== undefined);
/** Only the pairing decides whether an entry can be named by the stop action. */
export const stoppableAudio = (option: AudioOption) => option.kind === 'event' && option.stopEvent !== undefined;

export function audioCatalog(catalog: AudioCatalogSource): AudioOption[] {
    const clips = new Map(catalog.clips.map(clip => [clip.id, clip])),
        previews = new Map(catalog.previews.map(clip => [clip.id, clip]));
    const collect = (ids: string[]) => [...new Set(ids)].map(id => clips.get(id)).filter((clip): clip is AudioClip => !!clip);
    const rendered = (ids: string[]) => [...new Set(ids)].map(id => previews.get(id)).filter((clip): clip is AudioClip => !!clip);
    const events = catalog.events.map(reference => ({...reference, kind: 'event' as const}));
    const dialogues = catalog.dialogues.map(reference => ({...reference, kind: 'dialogue' as const}));
    const names = new Map(catalog.events.map(event => [event.id, event.name]));
    // The row's own name belongs to the group the publication made of it: a stop event is
    // named through the loop it ends, and a dialogue that shares its audio with an event
    // is the same entry, so both read the one name.
    const owner = new Map<string, string>();
    for (const group of catalog.groups ?? []) for (const id of [...group.referenceIds, ...(group.eventIds ?? [])]) owner.set(`${group.kind}:${id}`, group.id);
    const entryOf = (kind: string, id: number) => owner.get(`${kind}:${id}`) ?? `${kind}:${id}`;
    return [...events, ...dialogues].map((reference): AudioOption => {
        const entry = entryOf(reference.kind, reference.id);
        return {
            key: `${reference.kind}:${reference.id}`,
            kind: reference.kind,
            id: reference.id,
            name: reference.name,
            category: reference.category,
            displayName: audioEntryName({id: entry, name: reference.name}),
            searchNames: audioSearchNames({id: entry, name: reference.name}),
            ...(reference.loop === undefined ? {} : {loop: reference.loop}),
            ...(reference.positioning === undefined ? {} : {positioning: reference.positioning}),
            ...(reference.stopEvent === undefined ? {} : {stopEvent: reference.stopEvent}),
            ...(reference.stopEvent === undefined ? {} : {stopName: names.get(reference.stopEvent) ?? matchedStopName(catalog.events, reference.stopEvent)}),
            clips: collect(reference.clipIds),
            previews: rendered(reference.previewIds ?? []),
            alternatives: reference.kind === 'dialogue' ? dialogueVariants(reference) : []
        };
    });
}

const catalogOptions = new WeakMap<object, {language: string; options: AudioOption[]}>();
/** `audioCatalog` once per catalogue object and language, for readers that only look (every sound card on the canvas asks); callers must not change the result. */
export function readableAudioCatalog(catalog: AudioCatalogSource): AudioOption[] {
    const language = getLanguage(),
        kept = catalogOptions.get(catalog);
    if (kept?.language === language) return kept.options;
    const options = audioCatalog(catalog);
    catalogOptions.set(catalog, {language, options});
    return options;
}

/** One entry per character variant: the list of line events the game may choose from. */
function dialogueVariants(reference: AudioReference) {
    return (reference.alternatives ?? []).map(lines => ({lines: [...lines]}));
}

/** Locale text for a catalogue field that carries both languages; the current one wins. */
const catalogText = (record: AudioCategory, language: string) => record[language as 'zh' | 'en'] ?? record.en ?? record.zh;
export const audioCategoryName = (catalog: AudioCatalogSource, category: string, language: string) => {
    const record = catalog.categories.find(row => row.id === category);
    return record ? catalogText(record, language) : category;
};

/** A loop's stop event is searchable under the loop, which is the name the author knows. */
function searchText(option: AudioOption) {
    return [option.id, ...option.searchNames, option.category, option.stopName, option.stopEvent, ...option.alternatives.flatMap(variant => variant.lines)]
        .map(matchText)
        .join(' ');
} /** A loop names its stop event; a stop event's name lives in the catalogue as an entry of its own. */
const matchedStopName = (events: AudioReference[], stopEvent: number | undefined) => events.find(event => event.id === stopEvent)?.name;

export function audioPurposeKinds(purpose: GraphAudioPurpose): AudioOption['kind'][] {
    return purpose === 'dialogue' || purpose === 'voice' ? ['dialogue'] : ['event'];
}
/** A stop event is a control entry, never a row an author picks: it is named through the loop it stops. */
const pickableAudioOptions = (options: AudioOption[]) => {
    const stops = new Set(options.flatMap(option => (option.stopEvent === undefined ? [] : [option.stopEvent])));
    return options.filter(option => !stops.has(option.id));
};
/** What the picker lists and what the editor can name: the purpose decides both. */
export function audioPurposePool(options: AudioOption[], purpose: GraphAudioPurpose): AudioOption[] {
    if (purpose === 'stop') return options.filter(stoppableAudio);
    const kinds = audioPurposeKinds(purpose);
    return pickableAudioOptions(options.filter(option => kinds.includes(option.kind)));
}
/**
 * The dropdown's own two special values. `all` is a real choice an author can read and
 * return to, and an entry the publication could not classify is reached through its own
 * uncategorized choice instead of hiding behind every named one.
 */
export const allAudioCategories = '*';
export const uncategorizedAudioCategory = '-';
const matchesCategory = (option: AudioOption, category: string | undefined) =>
    category === undefined || category === allAudioCategories || (category === uncategorizedAudioCategory ? !option.category : option.category === category);
/** Search and category filter over the whole catalogue. */
export function filterAudioOptions(options: AudioOption[], purpose: GraphAudioPurpose, filter: AudioFilter = {}): AudioOption[] {
    const query = normalize(filter.query ?? '');
    return audioPurposePool(options, purpose).filter(option => matchesCategory(option, filter.category) && (!query || searchText(option).includes(query)));
}

/** The row an authored value already names, in the id space its purpose stores. */
export function resolveAudioSelection(options: AudioOption[], purpose: GraphAudioPurpose, value: number | undefined) {
    if (value === undefined || !Number.isFinite(value)) return undefined;
    return audioPurposePool(options, purpose).find(option => (purpose === 'stop' ? option.stopEvent === value : option.id === value));
}

/** The id a parameter stores: an event id for a sound, a PlayerDialog id for a dialogue, a stop event id for a stop. */
export function audioSelectionId(option: AudioOption, purpose: GraphAudioPurpose): number {
    if (purpose !== 'stop') return option.id;
    if (option.stopEvent === undefined) throw Error('AUDIO_OPTION_NOT_STOPPABLE');
    return option.stopEvent;
}

/** Reading an authored value back into a row; anything else is left for the author to replace. */
export function audioIdFromValue(value: unknown): number | undefined {
    if (typeof value === 'number') return Number.isSafeInteger(value) ? value : undefined;
    if (typeof value !== 'string' || !value.trim()) return undefined;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : undefined;
}

/** The action rows whose audio parameter names an id in that row's own audio id space. An event id,
 *  a dialogue id, a voice line and a loop's paired stop event are four different native lists, so the
 *  row decides which one the picker shows — and the field name decides which field of that row it is. */
const AUDIO_CAPABILITIES: Record<string, {parameter: string; purpose: GraphAudioPurpose}> = {
    'forge.action.presentation.audio_play': {parameter: 'sound', purpose: 'sound'},
    'forge.action.presentation.audio_stop': {parameter: 'sound', purpose: 'stop'},
    'forge.action.player.voice': {parameter: 'voice', purpose: 'voice'},
    // 日志附带的原版录音（TerminalLogFileData.AttachedAudioFile），与地图工坊终端日志的「语音」同一种声音。
    'forge.action.map.terminal_content': {parameter: 'sound', purpose: 'sound'}
};

/** The one rule that turns an audio field into a picker purpose: only that row's own audio id field
 *  opens a picker, so a subtitle or a filter on the same row stays a plain text field. */
export function audioParameterPurpose(capabilityId: string, parameter: {id: string; type: string}): GraphAudioPurpose | null {
    const declared = AUDIO_CAPABILITIES[capabilityId];
    return declared && declared.parameter === parameter.id ? declared.purpose : null;
}
