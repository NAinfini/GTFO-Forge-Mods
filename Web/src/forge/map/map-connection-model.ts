import type {MapProject} from './map-types.ts';
import type {LevelObjectSpec} from './map-level-objects.ts';
import {parseMapObjectReference, type MapObjectReference} from '../map-object-address.ts';
import type {GraphDocument} from '../graph-document.ts';
import {mountDefinition, mountHostName} from './map-mounts.ts';
import {behaviorDisplayName} from '../behavior-name.ts';
import {messageIndex, type MessageEnd} from './map-message-index.ts';
import {hasMessage, t} from '../../shared/i18n/i18n.ts';

// What is connected to what in one level, computed from the mounts, the object references written in behaviors and the
// message cards. Nothing here is stored: the relations page and the message field read these functions.

/** 一份文档或一组填的值里点名的对象（只认带类型的对象引用：显示名、碰巧相同的字符串都不算）。 */
export function referencedObjects(value: unknown, levelId: string, out: Map<string, MapObjectReference> = new Map()): Map<string, MapObjectReference> {
    const reference = parseMapObjectReference(value);
    if (reference) {
        if (reference.levelId === levelId) out.set(reference.objectId, reference);
    } else if (Array.isArray(value)) for (const row of value) referencedObjects(row, levelId, out);
    else if (value && typeof value === 'object') for (const row of Object.values(value)) referencedObjects(row, levelId, out);
    return out;
}
export interface BehaviorReference {
    key: string;
    name: string;
    host: LevelObjectSpec;
    documentId: string;
}
const hostSpec = (host: MapProject['levelObjects'][number]): LevelObjectSpec => ({category: host.category, target: host.target, name: host.name});
interface MountView {
    mount: MapProject['mounts'][number];
    host: MapProject['levelObjects'][number];
    document: GraphDocument;
}
/** 本关每条挂载：宿主对象和它跑的那份行为文档（挂在已不存在的宿主或库里没有文档的不算）。 */
function mountViews(project: MapProject): MountView[] {
    return project.mounts.flatMap(mount => {
        const document = mountDefinition(project, mount.behavior)?.document,
            host = project.levelObjects.find(row => row.id === mount.host);
        return document && host ? [{mount, host, document}] : [];
    });
}
const mountReferences = (project: MapProject, view: MountView): Map<string, MapObjectReference> =>
    referencedObjects(view.mount.inputs, project.id, referencedObjects(view.document, project.id));
/** 在行为里点名了这个对象的挂载：行为卡片里写了它的地址，或这处挂载要填的空填了它。 */
export function behaviorReferences(project: MapProject, ids: ReadonlySet<string>): BehaviorReference[] {
    if (!ids.size) return [];
    return mountViews(project).flatMap(view =>
        [...mountReferences(project, view).keys()].some(id => ids.has(id))
            ? [{key: view.mount.id, name: behaviorDisplayName(view.document), host: hostSpec(view.host), documentId: view.document.id}]
            : []
    );
}
/** 内置消息名显示成作者读得懂的话（`messageNames.<内部名>`），查不到就是作者写的原文。 */
export function messageLabel(text: string, language?: string): string {
    const key = 'messageNames.' + text;
    return hasMessage(key, language) ? t(key, {}, language) : text;
}

/** 消息名在界面里怎么叫：内置名用文案表，机关内的消息（`mech.<实例号>.<id>`）写成「机关名 · id」，其余是作者写的原文。 */
export function connectionMessageName(project: Pick<MapProject, 'features'>, text: string): string {
    const match = /^mech\.([a-z][a-z0-9]{5})\.(.+)$/.exec(text),
        feature = match && (project.features ?? []).find(row => row.token === match[1]);
    return feature ? feature.name + ' · ' + match[2] : messageLabel(text);
}

/** 消息的一端在界面里怎么叫：「宿主 · 行为名」，以及点开它要用的宿主和行为。 */
export interface MessageEndView {
    key: string;
    mount: string;
    hostId?: string;
    label: string;
    host?: LevelObjectSpec;
    documentId?: string;
}
export function messageEndView(project: MapProject, end: MessageEnd): MessageEndView {
    const mount = project.mounts.find(row => row.id === end.mount),
        host = project.levelObjects.find(row => row.id === mount?.host);
    const reference = project.behaviors?.references.find(row => row.id === end.behavior);
    const document = project.behaviors?.definitions.find(row => row.document.id === reference?.behavior)?.document;
    const name = document ? behaviorDisplayName(document) : '';
    return {
        key: end.mount + '/' + end.node,
        mount: end.mount,
        ...(host ? {hostId: host.id} : {}),
        label: [host?.name, name].filter(Boolean).join(' · '),
        ...(host ? {host: hostSpec(host)} : {}),
        ...(document ? {documentId: document.id} : {})
    };
}

/** 一条消息：谁发、谁收（只算本关已挂载的行为）。 */
export interface ConnectionMessage {
    text: string;
    label: string;
    senders: MessageEndView[];
    receivers: MessageEndView[];
}
export function connectionMessages(project: MapProject): ConnectionMessage[] {
    return messageIndex(project).rows.map(row => ({
        text: row.text,
        label: connectionMessageName(project, row.text),
        senders: row.senders.map(end => messageEndView(project, end)),
        receivers: row.receivers.map(end => messageEndView(project, end))
    }));
}

/** 一个物品上的行为发什么、收什么，以及对端是谁。 */
export interface ObjectMessage {
    text: string;
    label: string;
    sends: boolean;
    listens: boolean;
    senders: MessageEndView[];
    receivers: MessageEndView[];
}
export function objectMessages(project: MapProject, ids: ReadonlySet<string>): ObjectMessage[] {
    const hosted = new Set(project.levelObjects.filter(object => ids.has(object.target) || ids.has(object.id)).map(object => object.id));
    return connectionMessages(project).flatMap(row => {
        const sends = row.senders.some(end => end.hostId && hosted.has(end.hostId)),
            listens = row.receivers.some(end => end.hostId && hosted.has(end.hostId));
        return sends || listens ? [{...row, sends, listens}] : [];
    });
}

export type ConnectionNodeKind = 'object' | 'feature' | 'level' | 'players' | 'nobody-listens' | 'nobody-sends';
/** `spec` 是点节点要选中的对象；机关节点没有，点它是展开。 */
export interface ConnectionNode {
    id: string;
    kind: ConnectionNodeKind;
    label: string;
    spec?: LevelObjectSpec;
    featureId?: string;
    count?: number;
}
export type ConnectionEdgeKind = 'target' | 'message' | 'variable';
/** 一条边点开的那份行为：宿主和行为文档；变量边没有。`warn` 是消息没人收或没人发。 */
export interface ConnectionEdge {
    id: string;
    kind: ConnectionEdgeKind;
    from: string;
    to: string;
    label: string;
    host?: LevelObjectSpec;
    documentId?: string;
    warn?: boolean;
}
export interface MapConnections {
    nodes: ConnectionNode[];
    edges: ConnectionEdge[];
}

/** 一关里的连接：谁的行为对谁做（挂载加行为里点名的对象）、消息从谁到谁、共用变量连着谁。每次打开时算，不存。
 *  机关（`project.features`）默认折成一个节点，`expanded` 里的机关展开成它的各个物品。 */
export function mapConnections(project: MapProject, expanded: ReadonlySet<string> = new Set()): MapConnections {
    const views = mountViews(project),
        byObject = new Map<string, MapProject['levelObjects'][number]>();
    for (const row of project.levelObjects) byObject.set(row.id, row).set(row.target, byObject.get(row.target) ?? row);
    const referenced = new Map(views.map(view => [view.mount.id, mountReferences(project, view)]));
    // 属于机关的物品：机关挂载的宿主，以及这些挂载里点名的对象；同一个物品只归先到的机关。
    const featureOf = new Map<string, string>();
    for (const feature of project.features ?? [])
        for (const row of feature.mounts) {
            const view = views.find(value => value.mount.id === row.id);
            if (!view) continue;
            for (const id of [view.host.id, ...[...referenced.get(row.id)!.keys()].map(key => byObject.get(key)?.id ?? key)])
                if (!featureOf.has(id)) featureOf.set(id, feature.id);
        }
    const nodes = new Map<string, ConnectionNode>(),
        edges = new Map<string, ConnectionEdge>();
    const nodeOf = (objectId: string, spec: LevelObjectSpec | undefined, name: string): string => {
        const known = byObject.get(objectId),
            id = known?.id ?? objectId,
            featureId = featureOf.get(id);
        if (featureId && !expanded.has(featureId)) {
            const feature = project.features.find(row => row.id === featureId)!,
                key = 'feature:' + featureId;
            if (!nodes.has(key))
                nodes.set(key, {
                    id: key,
                    kind: 'feature',
                    label: feature.name,
                    featureId,
                    count: [...featureOf].filter(([, value]) => value === featureId).length
                });
            return key;
        }
        const key = 'object:' + id;
        if (!nodes.has(key))
            nodes.set(key, {
                id: key,
                kind: spec?.category === 'level' ? 'level' : spec?.category === 'player' ? 'players' : 'object',
                label: spec ? mountHostName(spec) : name,
                ...(spec ? {spec} : {}),
                ...(featureId ? {featureId} : {})
            });
        return key;
    };
    const special = (kind: 'nobody-listens' | 'nobody-sends'): string => {
        if (!nodes.has(kind))
            nodes.set(kind, {id: kind, kind, label: t(kind === 'nobody-listens' ? 'mapLevel.connections.nobodyListens' : 'mapLevel.connections.nobodySends')});
        return kind;
    };
    const link = (edge: Omit<ConnectionEdge, 'id'>): void => {
        if (edge.from === edge.to) return;
        const id = [edge.kind, edge.from, edge.to, edge.label, edge.documentId ?? ''].join('|');
        if (!edges.has(id)) edges.set(id, {id, ...edge});
    };
    const hostNode = (view: {host?: LevelObjectSpec; hostId?: string}): string | null =>
        view.host && view.hostId ? nodeOf(view.hostId, view.host, view.host.name) : null;
    for (const view of views) {
        const from = nodeOf(view.host.id, hostSpec(view.host), view.host.name),
            name = behaviorDisplayName(view.document);
        for (const reference of referenced.get(view.mount.id)!.values()) {
            const known = byObject.get(reference.objectId);
            if (known?.id === view.host.id) continue;
            link({
                kind: 'target',
                from,
                to: nodeOf(reference.objectId, known && hostSpec(known), reference.name),
                label: name,
                host: hostSpec(view.host),
                documentId: view.document.id
            });
        }
    }
    for (const message of connectionMessages(project)) {
        const open = message.senders.find(end => end.host && end.documentId) ?? message.receivers.find(end => end.host && end.documentId);
        const base = {kind: 'message' as const, label: message.label, host: open?.host, documentId: open?.documentId};
        const from = message.senders.map(hostNode).filter((id): id is string => !!id),
            to = message.receivers.map(hostNode).filter((id): id is string => !!id);
        if (!to.length) for (const source of from) link({...base, from: source, to: special('nobody-listens'), warn: true});
        else if (!from.length) for (const target of to) link({...base, from: special('nobody-sends'), to: target, warn: true});
        else for (const source of from) for (const target of to) link({...base, from: source, to: target});
    }
    for (const variable of project.variables ?? []) {
        const hosts = [
            ...new Set(
                views
                    .filter(view => (variable.bindings ?? []).some(binding => binding.behavior === view.document.id))
                    .map(view => nodeOf(view.host.id, hostSpec(view.host), view.host.name))
            )
        ];
        for (let at = 1; at < hosts.length; at++) link({kind: 'variable', from: hosts[at - 1]!, to: hosts[at]!, label: variable.name});
    }
    return {nodes: [...nodes.values()], edges: [...edges.values()]};
}
