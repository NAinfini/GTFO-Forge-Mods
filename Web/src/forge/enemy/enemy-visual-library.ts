import {isRecord} from '../json.ts';
import {sha256Bytes} from '../lib/hash.ts';
import {ForgeContentCatalog} from '../model-library-catalog.ts';
import {ForgeRegistry} from '../registry.ts';
import {validateResourceDefinition} from '../resource-schema.ts';
import type {ResourceDefinition} from '../resource-contracts.ts';
import {assetPaths, modelFile} from '../asset-paths.ts';
import {formatVersion} from '../forge-version.ts';

export interface EnemyVisualNode {
    nodeIndex: number;
    name: string;
    meshIndex: number;
    skinIndex: number | null;
}
export interface EnemyVisualEntry {
    actorId: string;
    assetId: string;
    name: string;
    cacheRevision: string;
    textures: string[];
    nodes: EnemyVisualNode[];
    anatomy: 'humanoid' | 'flying' | 'squid' | 'body';
    /** One skin names ForgeEnemy's 19 core bones, so parts and materials can move to and from this model. */
    coreSkeleton: boolean;
    defaultAnimation: string | null;
    resource: ResourceDefinition;
    /** The model library's published thumbnail of this native enemy: the picture of its official template card. */
    thumbnail: string | null;
}
export interface EnemyVisualLibrary {
    entries: EnemyVisualEntry[];
    catalog: ForgeContentCatalog;
}
export async function enemyBytesHash(bytes: Uint8Array): Promise<string> {
    return sha256Bytes(bytes);
}
/** The site-owned catalog is authority; uploaded resource metadata cannot grant access. */
export function readEnemyVisualLibrary(text: string, profileSha256: string): EnemyVisualLibrary {
    if (new TextEncoder().encode(text).byteLength > 2 * 1024 * 1024) throw Error('Enemy visual catalog exceeds metadata budget');
    return parseEnemyVisualLibrary(JSON.parse(text), profileSha256);
}
export function parseEnemyVisualLibrary(input: unknown, profileSha256: string): EnemyVisualLibrary {
    if (!isRecord(input)) throw Error('Enemy visual catalog is stale or invalid');
    const value = input;
    if (value.schemaVersion !== formatVersion || value.profileSha256 !== profileSha256 || !Array.isArray(value.entries) || value.entries.length > 64)
        throw Error('Enemy visual catalog is stale or invalid');
    const seen = new Set<string>();
    for (const entry of value.entries as EnemyVisualEntry[]) {
        validateResourceDefinition(entry.resource);
        if (
            seen.has(entry.actorId) ||
            !/^[a-z0-9-]+$/.test(entry.actorId) ||
            !/^[a-z0-9-]+$/.test(entry.assetId) ||
            !/^[a-f0-9]{12,64}$/.test(entry.cacheRevision) ||
            entry.resource.source.kind !== 'native' ||
            entry.resource.source.sourceId !== entry.actorId ||
            entry.resource.preview?.location.path !== modelFile(entry.assetId) ||
            !Array.isArray(entry.textures) ||
            entry.textures.some(
                path => !path.startsWith(assetPaths.textures + '/') || !/^[a-f0-9]{64}\.ktx2$/.test(path.slice(assetPaths.textures.length + 1))
            ) ||
            !['humanoid', 'flying', 'squid', 'body'].includes(entry.anatomy) ||
            (entry.thumbnail !== null &&
                !(
                    typeof entry.thumbnail === 'string' &&
                    /^[a-z0-9-]+\.webp$/.test(entry.thumbnail.slice(assetPaths.thumbnails.length + 1)) &&
                    entry.thumbnail.startsWith(assetPaths.thumbnails + '/')
                )) ||
            typeof entry.coreSkeleton !== 'boolean' ||
            !Array.isArray(entry.nodes) ||
            !entry.nodes.length ||
            entry.nodes.length > 1024 ||
            new Set(entry.nodes.map(node => node.nodeIndex)).size !== entry.nodes.length ||
            entry.nodes.some(
                node =>
                    !Number.isSafeInteger(node.nodeIndex) ||
                    node.nodeIndex < 0 ||
                    typeof node.name !== 'string' ||
                    !Number.isSafeInteger(node.meshIndex) ||
                    node.meshIndex < 0
            )
        )
            throw Error('Invalid enemy visual entry');
        seen.add(entry.actorId);
    }
    const entries = value.entries as EnemyVisualEntry[];
    const catalog = new ForgeContentCatalog(
        {
            packages: [],
            profiles: [],
            assets: [],
            resources: entries.map(entry => ({label: entry.name, kind: 'enemy', access: 'public', resource: entry.resource}))
        },
        new ForgeRegistry({providers: [], capabilities: [], bindings: []})
    );
    return {entries, catalog};
}
