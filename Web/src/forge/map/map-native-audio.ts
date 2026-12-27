import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {blockFor} from './map-native-lookup.ts';
import type {NativeDataBlock, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import type {NativeBlock} from './map-types.ts';
import {isRecord} from '../json.ts';

export const doorTriggers = [
    ['EventsOnApproachDoor', 'mapNativeAudio.approachSecurityDoor'],
    ['EventsOnDoorScanStart', 'mapNativeAudio.startDoorScan'],
    ['EventsOnDoorScanDone', 'mapNativeAudio.completeDoorScan'],
    ['EventsOnUnlockDoor', 'mapNativeAudio.unlockSecurityDoor'],
    ['EventsOnOpenDoor', 'mapNativeAudio.openSecurityDoor']
] as const;
/** 不依附入口门的区域事件表（起始区域也有）；`EventsOnTrigger` 的每条事件另带触发源物体名。 */
export const zoneTriggers = [
    ['EventsOnPortalWarp', 'mapNativeAudio.portalWarp'],
    ['EventsOnBossDeath', 'mapNativeAudio.bossDeath'],
    ['EventsOnTerminalDeactivateAlarm', 'mapNativeAudio.terminalAlarmOff'],
    ['EventsOnTrigger', 'mapNativeAudio.objectTriggered']
] as const;

interface NativeAudioCatalogEntry {
    id: number;
    name: string;
    subtitleId?: number;
    caption?: string;
}
interface NativeAudioCatalog {
    sounds: NativeAudioCatalogEntry[];
    dialogues: NativeAudioCatalogEntry[];
}
type NativeAudioEvent = NativeBlock & {Type: number; Delay: number; SoundID: number; SoundSubtitle: number; DialogueID: number};
interface NativeAudioEventOptions {
    action: 'sound' | 'dialogue';
    soundId?: number;
    subtitleId?: number;
    dialogueId?: number;
    delay?: number;
    layer?: number;
    dimension?: number;
    zoneIndex?: number;
}

const combinedBlocks = (data: NativeGameData, game: NativeGameDocument, type: string): NativeDataBlock[] => [
    ...(data[type]?.Blocks ?? []),
    ...(game.blocks[type] ?? [])
];

export function nativeAudioCatalog(data: NativeGameData, game: NativeGameDocument): NativeAudioCatalog {
    const texts = new Map(combinedBlocks(data, game, 'Text').map(block => [block.persistentID, block]));
    const subtitle = (id: unknown): string => {
        if (typeof id !== 'number') return '';
        const text = texts.get(id)?.English;
        return typeof text === 'string' ? text : '';
    };
    const sounds = new Map<string, NativeAudioCatalogEntry>();
    const visit = (value: unknown, origin: string): void => {
        if (Array.isArray(value)) {
            for (const child of value) visit(child, origin);
            return;
        }
        if (!isRecord(value)) return;
        const sound = isRecord(value.Sound) ? value.Sound.SoundEvent : undefined;
        const id = typeof value.SoundID === 'number' ? value.SoundID : sound;
        const caption = typeof value.SoundSubtitle === 'number' ? value.SoundSubtitle : 0;
        if (Number.isInteger(id) && Number(id) > 0) {
            const numericId = Number(id),
                key = `${numericId}:${caption}`;
            if (!sounds.has(key)) sounds.set(key, {id: numericId, subtitleId: caption, name: subtitle(caption) || origin});
        }
        for (const child of Object.values(value)) visit(child, origin);
    };
    for (const type of ['LevelLayout', 'WardenObjective']) {
        const blocks = new Map(combinedBlocks(data, game, type).map(block => [block.persistentID, block]));
        for (const block of blocks.values()) visit(block, typeof block.name === 'string' ? block.name : String(block.persistentID));
    }
    const dialogs = new Map(combinedBlocks(data, game, 'PlayerDialog').map(block => [block.persistentID, block]));
    const dialogueCaption = (block: NativeDataBlock): string => {
        if (!Array.isArray(block.dialogAlternatives)) return '';
        const captions: string[] = [];
        for (const alternative of block.dialogAlternatives) {
            if (!isRecord(alternative) || !isRecord(alternative.structure) || !Array.isArray(alternative.structure.lines)) continue;
            for (const line of alternative.structure.lines) {
                if (isRecord(line)) {
                    const text = subtitle(line.Subtitle);
                    if (text) captions.push(text);
                }
            }
        }
        return captions.join(' / ');
    };
    return {
        sounds: [...sounds.values()],
        dialogues: [...dialogs.values()]
            .filter(block => block.internalEnabled !== false)
            .map(block => ({
                id: block.persistentID,
                name: typeof block.name === 'string' ? block.name : String(block.persistentID),
                caption: dialogueCaption(block)
            }))
    };
}

export function createAudioEvent(
    game: NativeGameDocument,
    data: NativeGameData,
    {action, soundId = 0, subtitleId = 0, dialogueId = 0, delay = 0, layer = 0, dimension = 0, zoneIndex = 0}: NativeAudioEventOptions
): NativeAudioEvent {
    if (action !== 'sound' && action !== 'dialogue') throw Error(authoringText('authoringMessages.mapNativeAudio.choose_a_sound_or_character_4f5ce7', {}));
    if (!Number.isFinite(delay) || delay < 0) throw Error(authoringText('authoringMessages.mapNativeAudio.the_playback_delay_must_be_0f010e', {}));
    const id = action === 'sound' ? soundId : dialogueId;
    if (!Number.isInteger(id) || id <= 0 || id > 4294967295)
        throw Error(authoringText('authoringMessages.mapNativeAudio.choose_a_valid_voice_resource_747805', {}));
    if (action === 'dialogue' && !blockFor(game, data, 'PlayerDialog', id))
        throw Error(authoringText('authoringMessages.mapNativeAudio.the_character_dialogue_preset_does_1433c0', {}));
    if (
        action === 'sound' &&
        (!Number.isInteger(subtitleId) || subtitleId < 0 || subtitleId > 4294967295 || (subtitleId && !blockFor(game, data, 'Text', subtitleId)))
    )
        throw Error(authoringText('authoringMessages.mapNativeAudio.the_sound_subtitle_does_not_1a0e15', {}));
    return {
        Type: action === 'sound' ? 5 : 28,
        Condition: {ConditionIndex: -1, IsTrue: false},
        Trigger: 0,
        Layer: layer,
        DimensionIndex: dimension,
        LocalIndex: zoneIndex,
        Delay: delay,
        Duration: 0,
        SoundID: action === 'sound' ? soundId : 0,
        SoundSubtitle: action === 'sound' ? subtitleId : 0,
        DialogueID: action === 'dialogue' ? dialogueId : 0
    };
}
