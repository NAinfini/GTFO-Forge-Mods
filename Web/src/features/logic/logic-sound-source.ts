import {t} from '../../shared/i18n/i18n.ts';
import {pinGraphBindings, removeDanglingGraphEdges, writeBehaviorInputValue, type GraphDocument} from '../../forge/graph-document.ts';
import {customSoundReference, referencedCustomSounds, type CustomSound} from '../../forge/custom-sound.ts';
import type {AudioPick, AudioPickerDialogOptions} from '../audio/audio-picker-dialog.tsx';
import type {AudioSource} from '../../forge/resource-contracts.ts';
import {LogicNotice} from './logic-errors.ts';
import {loadAudioFieldIndex} from '../../forge/audio-field-index.ts';

const playCapability = 'forge.action.presentation.audio_play';
/** The game sound names, read once per session; the inspector picker and the card both name a chosen sound from it. */
export const audioFieldIndexQuery = {
    queryKey: ['audio-field-index'],
    queryFn: ({signal}: {signal: AbortSignal}) => loadAudioFieldIndex(signal),
    staleTime: Infinity,
    gcTime: Infinity
};

/** A custom sound replaces the sound of a play card: the sound goes to `clip` and the behavior carries it. It is a literal
 *  value, so a wire into either port gives way to the choice. An exposed value that feeds several play cards is written
 *  on every card it edits. */
export function selectLogicCustomSound(document: GraphDocument, nodeId: string, sound: CustomSound, source: AudioSource): GraphDocument {
    const next = structuredClone(document);
    if (next.graph.nodes.find(row => row.id === nodeId)?.capabilityId !== playCapability) throw new LogicNotice(t('logic.soundSource.cardChanged'));
    writeBehaviorInputValue(next, {node: nodeId, kind: 'input', name: 'sound'}, undefined);
    writeBehaviorInputValue(next, {node: nodeId, kind: 'input', name: 'clip'}, {...sound.reference, source});
    next.graph.edges = next.graph.edges.filter(edge => edge.to.node !== nodeId || !['clip', 'sound'].includes(edge.to.port));
    next.audio = [...(next.audio ?? []).filter(row => row.reference.id !== sound.reference.id), sound];
    next.audio = referencedCustomSounds(next);
    return pinGraphBindings(removeDanglingGraphEdges(next).document);
}

/** A game sound and a custom sound are the two sources of a play card's sound, and only one holds at a time: picking a game
 *  sound (or clearing it) drops the custom sound, and the behavior stops carrying a sound nothing references. One undoable edit. */
export function selectLogicGameSound(document: GraphDocument, nodeId: string, soundId: number | undefined): GraphDocument {
    const next = structuredClone(document);
    if (next.graph.nodes.find(row => row.id === nodeId)?.capabilityId !== playCapability) throw new LogicNotice(t('logic.soundSource.cardChanged'));
    writeBehaviorInputValue(next, {node: nodeId, kind: 'input', name: 'sound'}, soundId);
    writeBehaviorInputValue(next, {node: nodeId, kind: 'input', name: 'clip'}, undefined);
    next.audio = referencedCustomSounds(next);
    return pinGraphBindings(removeDanglingGraphEdges(next).document);
}
/** Whether an input edit is the game-sound side of a play card's sound source. */
export const isPlayCardSound = (capabilityId: string, portId: string) => capabilityId === playCapability && portId === 'sound';
export type LogicSoundSource = 'game' | 'custom';
/** Which source a play card's sound comes from: a picked custom sound wins, then a picked game sound, then the side the author
 *  switched to before picking anything. Any other card has no sound source. */
export function logicSoundSource(
    capabilityId: string,
    inputs: Readonly<Record<string, unknown>> | undefined,
    chosen: LogicSoundSource | undefined
): LogicSoundSource | null {
    if (capabilityId !== playCapability) return null;
    return inputs?.clip !== undefined ? 'custom' : inputs?.sound !== undefined ? 'game' : (chosen ?? 'game');
}

/** The dialog is the only injected boundary; edits use the same production command in Node and the browser. */
export async function pickLogicAudio(
    document: GraphDocument,
    nodeId: string,
    portId: string,
    options: {
        signal: AbortSignal;
        source?: 'mine';
        current: () => GraphDocument;
        pick: (options: AudioPickerDialogOptions) => Promise<AudioPick | null>;
        change: (document: GraphDocument, mergeKey?: string) => void;
    }
) {
    const node = document.graph.nodes.find(row => row.id === nodeId);
    const chosen = customSoundReference(node?.inputs?.[portId]);
    const picked = await options.pick({
        signal: options.signal,
        tabs: ['mine', 'community'],
        tab: options.source ?? chosen?.source,
        carried: document.audio ?? [],
        chosen
    });
    const current = options.current();
    if (picked?.kind !== 'sound' || current.id !== document.id) return;
    options.change(selectLogicCustomSound(current, nodeId, picked.sound, picked.source), 'input:' + nodeId + ':clip');
}
