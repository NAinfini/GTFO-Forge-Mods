import {formatMapObjectReference, interiorDoorObjectId, parseInteriorDoorObjectId, parseMapObjectReference} from '../map-object-address.ts';
import type {MapProject} from './map-types.ts';
import {defaultRoomPartIdentity} from '../room/room-resolution.ts';
import {sha256Text} from '../lib/hash.ts';
import {deepCopyForgeJson} from '../json.ts';
import {compositionWaveLocator, formatWaveResourceAddress, libraryWaveLocator, parseWaveResourceAddress, waveHostKey} from './map-wave-data.ts';

/** Instance IDs only: locked definition part/connector IDs and published resource identities are not instances.
 *  A default room part identity is derived from its room (`defaultRoomPartIdentity`), not an instance of its own:
 *  it is left out, so it follows the room's new identity (spelled around it) and stays out of the file. */
export function mapObjectIdentityIds(project: MapProject): Set<string> {
    const ids = new Set<string>();
    const add = (rows: readonly {id: string}[] | undefined) => {
        for (const row of rows ?? []) ids.add(row.id);
    };
    add(project.zones);
    add(project.doors);
    add(project.rooms);
    add(project.pickups);
    add(project.triggerZones);
    add(project.interactionPoints);
    add(project.teleportAreas);
    add(project.placedModels);
    add(project.placedModelRules);
    add(project.systemObjects);
    add(project.levelObjects);
    add(project.mounts);
    add(project.features);
    add(project.waves);
    if (project.behaviors) {
        add(project.behaviors.references);
        for (const row of project.behaviors.definitions) ids.add(row.document.id);
    }
    add(project.native?.layouts);
    add(project.native?.blocks);
    add(project.native?.dimensions);
    for (const zone of project.zones) add(zone.enemies);
    for (const room of project.rooms) {
        const derived = new Set<string>();
        for (const [part, id] of Object.entries(room.bindings?.parts ?? {}))
            if (id === defaultRoomPartIdentity(room.id, part)) derived.add(id);
            else ids.add(id);
        for (const item of room.items ?? []) if (!derived.has(item.id)) ids.add(item.id);
        add(room.overrides?.items?.added);
        add(room.enemySpawns);
        add(room.fixedItems);
        add(room.respawnSacks);
        add(room.dimensionLandings);
    }
    const visit = (value: unknown): void => {
        if (!value || typeof value !== 'object') return;
        if ('authorId' in value && typeof value.authorId === 'string') ids.add(value.authorId);
        for (const child of Object.values(value)) visit(child);
    };
    visit(project.native);
    for (const zone of project.zones) visit(zone.nativeFields);
    return ids;
}
/** The random part of an identity: a UUID or a run of 12 or more hex digits. Everything around it is spelling, kept as it is: the kind
 *  prefix (`terminal-`, `room:`, `sentry-`) and every form that embeds the identity in another string (`fx/<effect>/…`,
 *  `startup:scheduled:<effect>:<n>`, `weak-door:<room>`, `ForgeScan_<placement>`, `teleport-area:<level>:<area>`,
 *  `generated:EnemyGroup:<budget>`, `<room>.<part digest>`, `library/<wave>`, the URL-encoded `map-object/<level>/<category>/<object>`).
 *  Renewing the random part renews the identity together with every reference spelled around it. Only two forms hide it: an interior
 *  door id hex-encodes its room (`interiorDoorObjectId`), and a wave resource address hashes its locator (`waveResourceAddress`). */
const identityCore = /(?<![0-9a-f])(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{12,})(?![0-9a-f])/g;
function freshCore(core: string): string {
    if (core.length === 36 && core[8] === '-') return crypto.randomUUID();
    let hex = '';
    while (hex.length < core.length) hex += crypto.randomUUID().replace(/-/g, '');
    return hex.slice(0, core.length);
}
/** A new identity of the same kind: the random part renewed, the rest kept. An identity without one keeps its `kind:` or `kind-` prefix. */
export function newMapObjectIdentity(id: string): string {
    const renewed = id.replace(identityCore, freshCore);
    if (renewed !== id) return renewed;
    if (!id.includes(':')) return (/^[A-Za-z]+-/.exec(id)?.[0] ?? '') + crypto.randomUUID();
    const prefix = id.split(':')[0];
    return (/^[A-Za-z0-9][A-Za-z0-9._-]{0,25}$/.test(prefix) ? prefix : 'author') + ':' + crypto.randomUUID();
}

/** How identities change: each random part to its new one (`cores`), and each identity without one, whole (`whole`). */
export interface IdentityRenewal {
    cores: Map<string, string>;
    whole: Map<string, string>;
}
/** New identities for `ids`: each random part is renewed once and shared by every identity that spells it, so derived identities stay
 *  paired with what they derive from; an identity without one is replaced whole (`newMapObjectIdentity`). `keep` keeps its identities and
 *  every random part they spell. */
export function renewIdentities(ids: Iterable<string>, keep: Iterable<string> = []): IdentityRenewal {
    const renewal: IdentityRenewal = {cores: new Map(), whole: new Map()},
        kept = new Set(keep);
    for (const id of ids) {
        if (kept.has(id)) continue;
        const found = id.match(identityCore);
        if (!found) renewal.whole.set(id, newMapObjectIdentity(id));
        for (const core of found ?? []) if (!renewal.cores.has(core)) renewal.cores.set(core, freshCore(core));
    }
    for (const id of kept) for (const core of id.match(identityCore) ?? []) renewal.cores.delete(core);
    return renewal;
}
/** The renewal that turns each key of `ids` into its value. A pair that differs only in its random parts renews those parts, so every
 *  form spelled around them follows; any other pair, or one whose random part another pair takes elsewhere, is replaced whole. */
export function identityChanges(ids: ReadonlyMap<string, string>): IdentityRenewal {
    const renewal: IdentityRenewal = {cores: new Map(), whole: new Map()},
        clash = new Set<string>();
    for (const [from, to] of ids) {
        if (from === to) continue;
        const a = from.match(identityCore) ?? [],
            b = to.match(identityCore) ?? [];
        if (!a.length || a.length !== b.length || from.replace(identityCore, '\0') !== to.replace(identityCore, '\0')) {
            renewal.whole.set(from, to);
            continue;
        }
        a.forEach((core, index) => {
            if (renewal.cores.has(core) && renewal.cores.get(core) !== b[index]) clash.add(core);
            renewal.cores.set(core, b[index]!);
        });
    }
    if (clash.size) {
        for (const core of clash) renewal.cores.delete(core);
        for (const [from, to] of ids) if ((from.match(identityCore) ?? []).some(core => clash.has(core))) renewal.whole.set(from, to);
    }
    return renewal;
}
/** Keys whose values are not this level's instances: room definitions and community origins are external identities, names and notes are text. */
const notInstanceKeys = new Set([
    'reference',
    'origin',
    'roomLibrary',
    'sourceArea',
    'portals',
    'connectors',
    'contracts',
    'content',
    'name',
    'label',
    'notes'
]);
/** `value` with every identity of `renewal` rewritten wherever it is spelled: a whole value, a key, a map-object reference (its level and
 *  object), an interior door id, a wave resource address, and any text that embeds it. `names` gives a rewritten reference the saved name
 *  of its new object (keyed by the new object id); `digests` maps a wave locator's old digest to its renewed one. Returns a new value. */
export function rewriteIdentities<T>(
    value: T,
    renewal: IdentityRenewal,
    {names, digests, inPlace = false}: {names?: ReadonlyMap<string, string>; digests?: ReadonlyMap<string, string>; inPlace?: boolean} = {}
): T {
    const {cores, whole} = renewal;
    // An identity without a random part (older or hand-written data) is replaced wherever it stands as a whole token, longest first.
    // A `-` continues a token: `<room>-surface-1` is a room definition's part key, not this room.
    const embedded = whole.size
        ? new RegExp(
              '(?<![A-Za-z0-9-])(?:' +
                  [...whole.keys()]
                      .sort((a, b) => b.length - a.length)
                      .map(id => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
                      .join('|') +
                  ')(?![A-Za-z0-9_-])',
              'g'
          )
        : null;
    const spelled = (text: string): string => {
        const renewed = cores.size ? text.replace(identityCore, core => cores.get(core) ?? core) : text;
        return embedded ? renewed.replace(embedded, id => whole.get(id)!) : renewed;
    };
    const renew = (text: string): string => {
        const exact = whole.get(text);
        if (exact !== undefined) return exact;
        const wave = parseWaveResourceAddress(text);
        if (wave) return formatWaveResourceAddress({...wave, levelId: renew(wave.levelId), digest: digests?.get(wave.digest) ?? wave.digest});
        const reference = parseMapObjectReference(text);
        if (reference) {
            const objectId = renew(reference.objectId);
            return formatMapObjectReference({...reference, levelId: renew(reference.levelId), objectId, name: names?.get(objectId) ?? reference.name});
        }
        const interior = parseInteriorDoorObjectId(text);
        if (interior) return interiorDoorObjectId(renew(interior.roomId), interior.connectorId);
        return spelled(text);
    };
    // A room's part bindings are keyed by its definition's part ids: only their values are instances.
    const walk = (child: unknown, parent = ''): unknown => {
        if (typeof child === 'string') return renew(child);
        if (!child || typeof child !== 'object') return child;
        const key = (name: string) => (parent === 'parts' ? name : renew(name));
        if (inPlace) {
            if (Array.isArray(child)) child.forEach((row, index) => (child[index] = walk(row)));
            else
                for (const [name, row] of Object.entries(child)) {
                    const next = key(name),
                        renewed = notInstanceKeys.has(name) ? row : walk(row, name);
                    if (next !== name) delete (child as Record<string, unknown>)[name];
                    (child as Record<string, unknown>)[next] = renewed;
                }
            return child;
        }
        if (Array.isArray(child)) return child.map(row => walk(row));
        return Object.fromEntries(
            Object.entries(child).map(([name, row]) => [key(name), notInstanceKeys.has(name) ? deepCopyForgeJson(row) : walk(row, name)])
        );
    };
    return walk(value) as T;
}
/** `rewriteIdentities` on `value` itself: objects and arrays the caller still holds stay the same objects. */
export const rewriteIdentitiesInPlace = (value: object, renewal: IdentityRenewal): void => void rewriteIdentities(value, renewal, {inPlace: true});
/** The new identity of `id` under `renewal`. */
export const renewedIdentity = (id: string, renewal: IdentityRenewal): string => rewriteIdentities(id, renewal);

/** A Rundown entry with every identity of its level renewed (`renewIdentities`): the entry, the level, and each instance
 *  `mapObjectIdentityIds` lists. Native block ids keep their value, and so does every identity that shares their random part: a block's
 *  game number is derived from its id (`nativeBlockIdentity`) and the level refers to that number (a wave's population, an enemy work's
 *  blocks), and two levels holding the same block id is no conflict, since export numbers each level's blocks on its own. Layouts are
 *  renewed: the Rundown's generation plan holds every level's layouts together. */
export function copyExpeditionIdentities<T extends {id: string; project: MapProject}>(entry: T, createId: () => string): T {
    const {project} = entry,
        native = (project.native?.blocks ?? []).map(row => row.id);
    const renewal = renewIdentities([...mapObjectIdentityIds(project), entry.id, project.id], native);
    if (renewal.whole.has(entry.id)) renewal.whole.set(entry.id, createId());
    if (renewal.whole.has(project.id)) renewal.whole.set(project.id, 'level:' + crypto.randomUUID());
    // A wave address hashes its locator: a library wave, a host's composition list (stored in `waveHosts`, and spelled by the native rows
    // it starts as `wave-host/<host key>/<n>`). Each locator is renewed like any other text and hashed again.
    const locators = [
        ...(project.waves ?? []).map(wave => libraryWaveLocator(wave.id)),
        ...(project.waveHosts ?? []).map(row => compositionWaveLocator(waveHostKey(row.host)))
    ];
    const collect = (value: unknown): void => {
        const host = typeof value === 'string' && /^wave-host\/(.+)\/(?:0|[1-9]\d*)$/.exec(value);
        if (host) locators.push(compositionWaveLocator(host[1]!));
        else if (value && typeof value === 'object') for (const child of Object.values(value)) collect(child);
    };
    collect(project.native);
    const digests = new Map(locators.map(locator => [sha256Text(locator), sha256Text(rewriteIdentities(locator, renewal))]));
    return rewriteIdentities(entry, renewal, {digests});
}
