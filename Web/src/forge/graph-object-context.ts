import type {JsonValue} from './contracts.ts';
import type {GraphDocument} from './graph-document.ts';
import {parseMapObjectReference} from './map-object-address.ts';

/** Domain callers own resolution and key the current dependencies of this document. */
interface GraphObjectReferenceContext {
    cacheKey(document: GraphDocument): string;
    resolve(document: GraphDocument): GraphDocument;
}
export interface GraphObjectContext {
    objectReferences?: GraphObjectReferenceContext;
}
export interface MapObjectReferenceLiteral {
    node: string;
    parameter?: string;
    value: string;
    host?: true;
}
const sourceGroupPrefix = 'group:';
/** One trigger source written as `group:<name>`: the group's name, or null for any other entry. */
export const sourceGroupName = (value: unknown): string | null =>
    typeof value === 'string' && value.startsWith(sourceGroupPrefix) && value.length > sourceGroupPrefix.length ? value.slice(sourceGroupPrefix.length) : null;
export const sourceGroupValue = (group: string): string => sourceGroupPrefix + group;
/** Every group a trigger's source filter names, by card. The level export expands each into its members. */
export function sourceGroupReferences(document: GraphDocument): {node: string; group: string}[] {
    return document.graph.nodes.flatMap(node =>
        (node.gate?.source ?? []).flatMap(value => {
            const group = sourceGroupName(value);
            return group === null ? [] : [{node: node.id, group}];
        })
    );
}
/** Includes nested input values, trigger sources and expanded module cards, without interpreting ordinary text. */
export function mapObjectReferenceLiterals(document: GraphDocument): MapObjectReferenceLiteral[] {
    const rows: MapObjectReferenceLiteral[] = [];
    const visit = (value: JsonValue, node: string, parameter: string) => {
        if (typeof value === 'string' && parseMapObjectReference(value)) rows.push({node, parameter, value});
        else if (Array.isArray(value)) for (const child of value) visit(child, node, parameter);
        else if (value && typeof value === 'object') for (const child of Object.values(value)) visit(child, node, parameter);
    };
    for (const node of document.graph.nodes) {
        for (const [key, value] of Object.entries(node.parameters ?? {})) visit(value, node.id, key);
        for (const [key, value] of Object.entries(node.inputs ?? {})) visit(value, node.id, key);
        for (const value of node.gate?.source ?? []) visit(value, node.id, 'gate.source');
    }
    const host = document.layout.host;
    if (host?.kind === 'map' && parseMapObjectReference(host.ref)) rows.push({node: host.trigger, value: host.ref, host: true});
    return rows;
}

export function resolveGraphObjectReferences(document: GraphDocument, context: GraphObjectContext = {}): GraphDocument {
    if (!mapObjectReferenceLiterals(document).length && !sourceGroupReferences(document).length) return document;
    if (!context.objectReferences) throw Error('map-object-context: Author object references require their level object context');
    return context.objectReferences.resolve(document);
}
