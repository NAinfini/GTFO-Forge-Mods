import type {MapProject} from './map-types.ts';
import {mountDefinition, mountedDocument} from './map-mounts.ts';
import {forgeMessageInternalName, forgeVariableCapabilityIds} from '../variable-lowering.ts';

/** One card that sends or listens for a message: which mount runs it, which stored behavior it is in, and the card. */
export interface MessageEnd {
    mount: string;
    behavior: string;
    node: string;
}
/** A message as the author wrote it, with everything that sends it and everything that listens for it in this level. */
export interface MessageRow {
    text: string;
    internal: string;
    senders: MessageEnd[];
    receivers: MessageEnd[];
}
/** Two different texts that became the same internal name: the one case in which two messages would silently merge. */
export interface MessageCollision {
    internal: string;
    texts: string[];
}
export interface MessageIndex {
    rows: MessageRow[];
    collisions: MessageCollision[];
}

const sending = new Set<string>([forgeVariableCapabilityIds.emit]);
const listening = new Set<string>([forgeVariableCapabilityIds.messageReceived, forgeVariableCapabilityIds.wait]);

/** Every message the mounted behaviors of this level send or wait for (modules included), keyed by what the author wrote. Computed on
 *  demand from the mounts; nothing is stored. A message a weapon behavior sends is not seen here, so "nobody sends this" is only
 *  true of the behaviors on this level's objects. */
export function messageIndex(project: Pick<MapProject, 'behaviors' | 'mounts'>): MessageIndex {
    const byInternal = new Map<string, Map<string, MessageRow>>();
    for (const mount of project.mounts ?? []) {
        const stored = mountDefinition(project, mount.behavior)?.document;
        if (!stored) continue;
        let document;
        try {
            document = mountedDocument(stored, mount);
        } catch {
            continue;
        }
        for (const node of [...document.graph.nodes, ...(document.modules ?? []).flatMap(module => module.graph.nodes)]) {
            const isSender = sending.has(node.capabilityId),
                isListener = listening.has(node.capabilityId),
                message = node.parameters?.message;
            if ((!isSender && !isListener) || typeof message !== 'string') continue;
            const text = message.trim().normalize('NFC');
            if (!text) continue;
            const internal = forgeMessageInternalName(text),
                texts = byInternal.get(internal) ?? new Map<string, MessageRow>();
            byInternal.set(internal, texts);
            const row = texts.get(text) ?? {text, internal, senders: [], receivers: []};
            texts.set(text, row);
            (isSender ? row.senders : row.receivers).push({mount: mount.id, behavior: mount.behavior, node: node.id});
        }
    }
    const rows = [...byInternal.values()].flatMap(texts => [...texts.values()]).sort((a, b) => a.text.localeCompare(b.text));
    return {rows, collisions: [...byInternal].filter(([, texts]) => texts.size > 1).map(([internal, texts]) => ({internal, texts: [...texts.keys()]}))};
}
