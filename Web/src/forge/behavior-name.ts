import {getLanguage, hasMessage, t, localized} from '../shared/i18n/i18n.ts';
import {parseMapObjectTarget as parseMapObjectAddress} from './map-object-address.ts';
import type {BehaviorNameSource} from './behavior-name-source.ts';
import {logicPrimitiveVersion} from './logic-primitives.ts';
import {nodeCopy} from './logic-node-copy.ts';

export function behaviorTemplateName(
    value: {nameSource?: BehaviorNameSource},
    templates: readonly {id: string; label: Readonly<Record<string, string>>}[],
    language = getLanguage()
): string | null {
    const source = value.nameSource,
        template = source?.kind === 'template' ? templates.find(row => row.id === source.id) : undefined;
    return template ? localized(template.label, language) : null;
}

/** The part of a behaviour's cards its default name is read from. */
interface NameGraph {
    entrypoints: readonly string[];
    nodes: readonly {id: string; capabilityId: string}[];
    edges: readonly {from: {node: string}; to: {node: string}}[];
}
export interface BehaviorName {
    name: string;
    nameSource?: BehaviorNameSource;
    graph?: NameGraph;
    layout?: {host?: {kind: string; ref: string}; nodeNames?: Record<string, string>};
}
/** What an unnamed behaviour does, read from its cards: its first trigger and the first action that trigger reaches,
 *  as `开门时 → 显示提示`. Card names the author gave win over the library's. No trigger with an action behind it
 *  says nothing yet, and the caller keeps its other default. */
function contentName(value: BehaviorName, language: string): string | null {
    const graph = value.graph;
    if (!graph) return null;
    const byId = new Map(graph.nodes.map(node => [node.id, node])),
        kind = (id: string) => {
            const node = byId.get(id);
            return node && logicPrimitiveVersion(node.capabilityId)?.kind;
        };
    const trigger = graph.entrypoints.find(id => kind(id) === 'trigger');
    if (!trigger) return null;
    const custom = value.layout?.nodeNames ?? {};
    // A library name's closing aside (`（命中 / 打在世界 / 落空）`) is detail a short title leaves out.
    const name = (id: string) =>
        custom[id] || nodeCopy(logicPrimitiveVersion(byId.get(id)!.capabilityId)!, language).name.replace(/\s*[（(][^（()）]*[）)]$/, '');
    const next = new Map<string, string[]>();
    for (const edge of graph.edges) next.set(edge.from.node, [...(next.get(edge.from.node) ?? []), edge.to.node]);
    const seen = new Set([trigger]),
        queue = [trigger];
    for (let at = 0; at < queue.length; at++)
        for (const id of next.get(queue[at]) ?? []) {
            if (seen.has(id)) continue;
            seen.add(id);
            if (kind(id) === 'action') return `${name(trigger)} → ${name(id)}`;
            queue.push(id);
        }
    return null;
}
/** Authored names are literal. Defaults follow their source and the current language; a behaviour with no source
 *  is named by its trigger and first action once it has both, so behaviours on one object read apart. */
export function behaviorDisplayName(value: BehaviorName | string, language = getLanguage(), hostName?: string): string {
    if (typeof value === 'string') return value;
    if (value.name) return value.name;
    const source = value.nameSource;
    if (source?.kind === 'template' && hasMessage('behaviorNames.template.' + source.id, language))
        return t('behaviorNames.template.' + source.id, {}, language);
    if (source?.kind === 'card') {
        const card = logicPrimitiveVersion(source.id);
        if (card) return nodeCopy(card, language).name;
    }
    if (source?.kind === 'module') return t('behaviorModule.untitledName', {}, language);
    const content = contentName(value, language);
    if (content) return content;
    const host = value.layout?.host;
    if (host) {
        const address = host.kind === 'map' ? parseMapObjectAddress(host.ref) : null;
        const number =
            address &&
            ('placementIndex' in address
                ? address.placementIndex + 1
                : 'ordinal' in address
                  ? address.ordinal + 1
                  : 'serial' in address
                    ? address.serial
                    : 'zone' in address
                      ? address.zone
                      : '');
        // 地图对象的地址里是原生区域序号（LocalIndex），不是玩家看到的 ZONE 号；有宿主名时用宿主名。
        const name = hostName ?? t('behaviorNames.host.' + (address?.category ?? host.kind), {number: number ?? ''}, language);
        return t('logicShell.hostedName', {name}, language);
    }
    return t('logic.newName', {}, language);
}
