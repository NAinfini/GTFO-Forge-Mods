import {graphResourceKinds, type GraphResourceKind} from '../../forge/generated/wire.ts';
import {evictOnFailure, settled} from '../../forge/storage/transaction-settle.ts';
import {readPublicData} from '../../forge/public-data.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {createContext} from 'react';
import {type GraphParameter, type GraphPort, type JsonValue} from '../../forge/contracts.ts';
import {assertForgeJson, isRecord, errorMessage} from '../../forge/json.ts';
import {resourceHash} from '../../forge/resource-schema.ts';
import {assetPaths} from '../../forge/asset-paths.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {computeLevelWaveFacts, levelWaveContext, type LevelWaveFacts, type LevelWaveFactsReader} from './level-wave-facts.ts';
import {loadNativeSchema} from '../../forge/map/native-schema.ts';
import {openLibraryDocuments, readSavedRundowns} from '../../shared/storage/document-library.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {authoredResourcePickerSource} from '../../forge/logic/authored-resource-source.ts';
import type {WeaponPropertyProfileProject} from '../../forge/weapon/weapon-property-profiles.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {
    awaitWaveResourceRead,
    createWaveResourceCache,
    createWaveResourcePublicationOrder,
    freezeWaveResourceFacts,
    waveResourceInputs,
    type WaveResourceReadOptions
} from './resource-wave-cache.ts';
import {createLevelResourceScopeRegistry, type LevelResourceSource as SavedLevel} from './level-resource-scopes.ts';
import {mountDefinition} from '../../forge/map/map-mounts.ts';
import {missingLevelResources, type LevelResourceScope, type LevelResourceCatalog, type LevelWaveReadState} from './level-resource-problems.ts';
import {mapLocation} from '../../forge/page-routes.ts';
import {levelObjectiveLayerChoices} from './logic-objective-choices.ts';
import {nativeItemName} from '../../forge/equipment/native-item-name.ts';
import {authoredItemResourceEntries} from '../../forge/map/map-item-resource-entries.ts';
import {carryItemResourceEntries} from '../../forge/map/map-carry-items.ts';
import {authoredGearResourceEntries, vanillaGearResourceEntries, type GearResourceKind} from '../../forge/map/map-gear-resource-entries.ts';
import type {GearTypeName} from '../../forge/equipment/gear-type-name.ts';
import {mapRundownEquipmentReferences} from '../../forge/map/map-consumables.ts';
import {resolveRundownEquipmentSources} from '../../forge/rundown-equipment-reference.ts';
import {authoredEnemyResources, authoredScanResources, enemyFamilyResources} from '../../forge/map/map-native-resource-references.ts';
import {enemyReference} from '../../forge/enemy/enemy-authoring-fields.ts';
import {listedEnemyAbilityResources} from '../../forge/enemy/enemy-ability-resources.ts';
import {formatVersion} from '../../forge/forge-version.ts';

// The published vanilla resource tables an author picks a `{id, revision}` reference from. A kind
// with no vanilla source in this step is published with an empty list and `vanillaSource: null`: the
// picker says so instead of offering an id nothing can resolve, and the kind's own rows stay
// authorable by hand.
export interface ResourceCatalogEntry {
    /** Listed for diagnosis, but cannot be selected or submitted. */
    unreadable?: string;
    /** `family`: one kind of enemy, listed only where a card compares an enemy with a list (`enemyKindPort`). */
    group?: 'level' | 'vanilla' | 'family';
    /** The id the game side resolves inside this kind — never a display name. */
    id: string;
    /** SHA-256 of the vanilla content this entry names. */
    revision: string;
    name: string;
    /** Localized game text, or a reviewed description of an unnamed native category/model. */
    nameZh?: string;
    /** Original game wording and the guide's names, for searching in either language. */
    aliases?: string[];
    /** Weapons and tools: the game's own type name (Burst Rifle / 连发步枪), not the model name (`gearTypeName`). */
    typeName?: GearTypeName;
    /** Items: one checked sentence on what it does, both languages. */
    summary?: {zh: string; en: string};
}
export interface ResourceCatalogKind {
    kind: GraphResourceKind;
    vanillaSource: string | null;
    entries: ResourceCatalogEntry[];
    /** Saved levels whose waves could not be listed, or an authored resource whose level identity is unavailable. */
    unavailable?: {level: string; reason: string}[];
}
export interface ResourceCatalog {
    format: 'infini-gtfo-forge-resources';
    version: typeof formatVersion;
    kinds: ResourceCatalogKind[];
}

const kindSet = new Set<string>(graphResourceKinds);
const resourceKind = (value: unknown): value is GraphResourceKind => typeof value === 'string' && kindSet.has(value);
function readResourceCatalogEntry(value: unknown): ResourceCatalogEntry {
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        !value.id ||
        typeof value.revision !== 'string' ||
        !resourceHash.test(value.revision) ||
        typeof value.name !== 'string' ||
        !value.name.trim() ||
        (value.nameZh !== undefined && (typeof value.nameZh !== 'string' || !value.nameZh.trim())) ||
        (value.aliases !== undefined && (!Array.isArray(value.aliases) || !value.aliases.every(alias => typeof alias === 'string' && !!alias.trim()))) ||
        (value.summary !== undefined && (!isRecord(value.summary) || typeof value.summary.zh !== 'string' || typeof value.summary.en !== 'string'))
    )
        throw Error('RESOURCE_CATALOG_INVALID');
    const nameZh = typeof value.nameZh === 'string' ? value.nameZh : undefined;
    const aliases = Array.isArray(value.aliases) ? (value.aliases as string[]) : undefined;
    const summary = isRecord(value.summary) ? {zh: value.summary.zh as string, en: value.summary.en as string} : undefined;
    return {
        id: value.id,
        revision: value.revision,
        name: value.name,
        ...(nameZh === undefined ? {} : {nameZh}),
        ...(aliases === undefined ? {} : {aliases}),
        ...(summary ? {summary} : {})
    };
}
export function readResourceCatalog(value: unknown): ResourceCatalog {
    assertForgeJson(value, 'resource catalog');
    if (!isRecord(value) || value.format !== 'infini-gtfo-forge-resources' || value.version !== formatVersion || !Array.isArray(value.kinds))
        throw Error('RESOURCE_CATALOG_INVALID');
    const kinds: ResourceCatalogKind[] = value.kinds.map(row => {
        if (!isRecord(row) || !resourceKind(row.kind) || (row.vanillaSource !== null && typeof row.vanillaSource !== 'string') || !Array.isArray(row.entries))
            throw Error('RESOURCE_CATALOG_INVALID');
        const vanillaSource = typeof row.vanillaSource === 'string' ? row.vanillaSource : null;
        return {kind: row.kind, vanillaSource, entries: row.entries.map(readResourceCatalogEntry)};
    });
    if (new Set(kinds.map(row => row.kind)).size !== kinds.length) throw Error('RESOURCE_CATALOG_INVALID');
    return {format: 'infini-gtfo-forge-resources', version: formatVersion, kinds};
}

// Every row a picker has read stays known for this page, so a card prints the name of what it holds (a wave's
// address or a table id never reaches the player). A card that needs a name not read yet asks for its table once.
const knownEntries = new Map<string, ResourceCatalogEntry>(),
    entryListeners = createListeners();
let entriesVersion = 0;
const entriesChanged = () => {
    entriesVersion++;
    entryListeners.emit();
};
const entryKey = (kind: string, id: string) => kind + '\n' + id;
function rememberEntries(kind: GraphResourceKind, entries: readonly ResourceCatalogEntry[]) {
    let changed = false;
    for (const entry of entries)
        if (knownEntries.get(entryKey(kind, entry.id)) !== entry) {
            knownEntries.set(entryKey(kind, entry.id), entry);
            changed = true;
        }
    if (changed) entriesChanged();
}
/** A level's areas are listed whole: an area id of that level the new list no longer holds was deleted, so its name is forgotten. */
function replaceLevelEntries(kind: GraphResourceKind, prefix: string, entries: readonly ResourceCatalogEntry[]) {
    const kept = new Set(entries.map(entry => entry.id));
    let changed = false;
    for (const key of [...knownEntries.keys()])
        if (key.startsWith(entryKey(kind, prefix)) && !kept.has(key.slice(kind.length + 1))) {
            knownEntries.delete(key);
            changed = true;
        }
    if (changed) entriesChanged();
    rememberEntries(kind, entries);
}
export const knownResourceEntry = (kind: string, id: string) => knownEntries.get(entryKey(kind, id));
let savedWaveEntries: readonly {id: string}[] | undefined;
let savedAreaEntries: readonly ResourceCatalogEntry[] | undefined,
    savedAreaRead: LevelWaveReadState = {status: 'loading'},
    savedAreaGeneration = 0;
export const unhostedLevelResources = (): LevelResourceCatalog => ({wave: savedWaveEntries, area_field: savedAreaEntries, areaRead: savedAreaRead});
export const resourceEntriesVersion = () => entriesVersion;
export const subscribeResourceEntries = entryListeners.subscribe;
const waveRequests = new WeakMap<object, Promise<unknown>>(),
    areaRequests = new WeakMap<object, Promise<unknown>>(),
    scanRequests = new WeakMap<object, Promise<unknown>>(),
    savedLevels = {};
/** Reads the table a card's value comes from, once per page (per open level for waves, areas and scans); failures stay with the picker. */
export function requestResourceEntries(kind: GraphResourceKind, host: MapProject | null) {
    if (kind === 'chained-puzzle' && host) {
        // Undo can reuse the exact project object. Its current registration, rather than an old
        // successful read of that object, owns the card-name publication for this lifetime.
        const owner = resourceScopes.lookup(host)?.scope ?? host;
        if (!scanRequests.has(owner)) {
            // 失败留给选择器呈现，这里只让下次重试
            const pending = evictOnFailure(loadScanResourceCatalog(host), () => {
                if (scanRequests.get(owner) === pending) scanRequests.delete(owner);
            });
            scanRequests.set(owner, pending);
        }
        return scanRequests.get(owner);
    }
    if (kind === 'area_field') {
        const owner = host ? (resourceScopes.lookup(host)?.scope ?? host) : savedLevels;
        if (!areaRequests.has(owner)) {
            const pending = evictOnFailure(loadAreaResourceCatalog(host), () => {
                if (areaRequests.get(owner) === pending) areaRequests.delete(owner);
            });
            areaRequests.set(owner, pending);
        }
        return areaRequests.get(owner);
    }
    if (kind === 'enemy') {
        void settled(loadEnemyResourceCatalog(host, true));
        return;
    }
    if (kind === 'ability') {
        void settled(loadAbilityResourceCatalog());
        return;
    }
    if (kind !== 'wave') {
        void settled(loadResourceCatalog());
        return;
    }
    const owner = host ?? savedLevels;
    if (!waveRequests.has(owner))
        waveRequests.set(
            owner,
            evictOnFailure(loadWaveResourceCatalog(host), () => waveRequests.delete(owner))
        );
}

/** The canvas uses this selection for resource-name reads. Authored scan names follow the host
 * even when already known; trigger string parameters and declared many-inputs carry references too. */
export function cardResourceKinds(
    fields: readonly (readonly [GraphParameter | GraphPort, JsonValue | undefined])[],
    host: MapProject | null
): GraphResourceKind[] {
    const kinds = new Set<GraphResourceKind>();
    for (const [field, value] of fields) {
        const kind = field.resourceKind;
        if (!kind || kind === 'item' || kind === 'weapon' || kind === 'tool') continue;
        const values = 'cardinality' in field && field.cardinality === 'many' && Array.isArray(value) ? value : [value];
        for (const literal of values) {
            if (kind === 'chained-puzzle') {
                const id = typeof literal === 'string' ? literal : isRecord(literal) && typeof literal.id === 'string' ? literal.id : undefined;
                if (id && ((host && !/^[1-9][0-9]*$/.test(id)) || !knownResourceEntry(kind, id))) kinds.add(kind);
            } else if (
                isRecord(literal) &&
                typeof literal.id === 'string' &&
                (!knownResourceEntry(kind, literal.id) || (kind === 'enemy' && host && !/^[1-9][0-9]*$/.test(literal.id)))
            )
                kinds.add(kind);
        }
    }
    return [...kinds];
}

/** 传送玩家与移动敌人共用已导出的区域体积；只在这两张卡的范围入口列出本关区域。
 *  武器属性档案仍只读这把武器的档案。其余资源入口不因资源种类相同就自动获得宿主资源。 */
const authoredResourceCards: Readonly<Record<string, {kind: 'area_field' | 'profile'; port: string}>> = {
    'forge.action.player.teleport': {kind: 'area_field', port: 'area'},
    'forge.action.enemy.move_to': {kind: 'area_field', port: 'area'},
    'forge.action.weapon.property_profile': {kind: 'profile', port: 'profile'}
};
export function authoredResourceKind(capabilityId: string | undefined, port: string | undefined, kind: GraphResourceKind): 'area_field' | 'profile' | null {
    const card = capabilityId ? authoredResourceCards[capabilityId] : undefined;
    return card && card.port === port && card.kind === kind ? card.kind : null;
}
/** 行为挂在哪把武器上：装备工坊的行为覆盖层提供它，档案选择器从这里读这把武器的属性档案。 */
export const HostWeaponContext = createContext<WeaponPropertyProfileProject | null>(null);
/** 一个资源字段在哪里被选：它所在的卡与入口、行为所在的关卡或武器。 */
export interface ResourceFieldHost {
    level?: MapProject | null;
    source?: SavedLevel;
    weapon?: WeaponPropertyProfileProject | null;
    capabilityId?: string;
    port?: string;
}
/** Reopening a standalone behaviour resolves its creation identity to one saved owner, never a name. */
export async function savedLevelForScan(id: string, sources?: readonly SavedLevel[]): Promise<MapProject | null> {
    const matches = (
        await Promise.all(
            (sources ?? (await savedLevelsOf(null))).map(async row =>
                (await authoredScanResources(row.level.project)).some(entry => entry.id === id) ? row.level.project : null
            )
        )
    ).filter((row): row is MapProject => row !== null);
    return matches.length === 1 ? matches[0] : null;
}
/** 一个资源字段的候选表：波次读本关波次，传送与移动卡的范围读本关区域，档案卡读这把武器的档案，扫描同时读本关与原版，其余读原版表。 */
export function loadResourceKind(kind: GraphResourceKind, host: ResourceFieldHost): Promise<ResourceCatalogKind | null> {
    if (kind === 'item') return loadItemResourceCatalog(host.level ?? null, host.source);
    if (kind === 'weapon' || kind === 'tool') return loadGearResourceCatalog(kind, host.level ?? null, host.source);
    if (kind === 'wave') return loadWaveResourceCatalog(host.level);
    if (kind === 'chained-puzzle') return loadScanResourceCatalog(host.level ?? null);
    if (kind === 'enemy' && (host.level || enemyKindPort(host))) return loadEnemyResourceCatalog(host.level ?? null, enemyKindPort(host));
    if (kind === 'ability') return loadAbilityResourceCatalog();
    const authored = authoredResourceKind(host.capabilityId, host.port, kind);
    if (authored === 'area_field') return loadAreaResourceCatalog(host.level ?? null);
    if (authored === 'profile') return loadProfileResourceCatalog(host.weapon ?? null);
    return loadResourceCatalog().then(catalog => {
        const table = catalog.kinds.find(row => row.kind === kind) ?? null;
        if (kind !== 'objective' || !table) return table;
        // The set card and the read card name a world-event condition slot through the same port.
        const conditionSlot = host.port === 'condition_slot' && /^forge\.(action|query)\.map\.world_event_condition$/.test(host.capabilityId ?? '');
        const entries = table.entries.filter(row => (conditionSlot ? /^world-event-condition:(?:[0-9]|1[0-5])$/.test(row.id) : row.id.startsWith('layer:')));
        if (conditionSlot || !host.level) return {...table, entries};
        const names = new Map(levelObjectiveLayerChoices(host.level, 'en').map(row => ['layer:' + row.value, row.label]));
        const chinese = new Map(levelObjectiveLayerChoices(host.level, 'zh').map(row => ['layer:' + row.value, row.label]));
        return {...table, entries: entries.filter(row => names.has(row.id)).map(row => ({...row, name: names.get(row.id)!, nameZh: chinese.get(row.id)}))};
    });
}

/** The Rundown's equipment a saved level carries: the work an authored resource list is read from. Null when the level is not saved. */
async function levelEquipment(host: MapProject, selectedSource?: SavedLevel) {
    const source = selectedSource ?? (await savedLevelsOf(host))[0];
    if (selectedSource && selectedSource.level.project !== host) throw Error(t('logic.authoredResource.levelUnsaved'));
    if (!source) return null;
    const {loadRundownEquipment, loadRundownEquipmentCatalog} = await import('../../shared/storage/rundown-equipment.ts');
    const catalog = await loadRundownEquipmentCatalog(),
        items = await loadRundownEquipment(catalog, source.rundown);
    return {
        catalog,
        carryItems: source.rundown.carryItems,
        sources: resolveRundownEquipmentSources({weapons: mapRundownEquipmentReferences(source.rundown)}, items)
    };
}

/** Native and authored Item rows share the same resource reference writer; only this work's declared closure
 * contributes authored candidates. An unrelated local workshop document is never a resource candidate. */
export async function loadItemResourceCatalog(host: MapProject | null, selectedSource?: SavedLevel): Promise<ResourceCatalogKind> {
    const native = (await loadResourceCatalog()).kinds.find(row => row.kind === 'item');
    const entries = (native?.entries ?? []).map(row => ({
        ...row,
        group: 'vanilla' as const,
        aliases: [...(row.aliases ?? []), nativeItemName(Number(row.id), row.name, 'en'), nativeItemName(Number(row.id), row.nameZh ?? row.name, 'zh')]
    }));
    if (!host) return {kind: 'item', vanillaSource: native?.vanillaSource ?? null, entries};
    const equipment = await levelEquipment(host, selectedSource);
    if (!equipment) return {kind: 'item', vanillaSource: native?.vanillaSource ?? null, entries};
    const authored = [...(await authoredItemResourceEntries(equipment.sources, equipment.catalog)), ...(await carryItemResourceEntries(equipment.carryItems))];
    if (authored.some(row => entries.some(native => native.id === row.id))) throw Error(t('logic.authoredResource.itemConflict'));
    rememberEntries('item', authored);
    return {kind: 'item', vanillaSource: native?.vanillaSource ?? null, entries: [...authored, ...entries]};
}

/** The game's own weapons or tools, then the ones this Rundown carries, each under the identity the export maps to a game block. */
export async function loadGearResourceCatalog(kind: GearResourceKind, host: MapProject | null, selectedSource?: SavedLevel): Promise<ResourceCatalogKind> {
    const {loadRundownEquipmentCatalog} = await import('../../shared/storage/rundown-equipment.ts');
    const vanilla = await vanillaGearResourceEntries(kind, await loadRundownEquipmentCatalog());
    const equipment = host ? await levelEquipment(host, selectedSource) : null;
    const authored = equipment ? await authoredGearResourceEntries(kind, equipment.sources, equipment.catalog) : [];
    if (authored.some(row => vanilla.some(native => native.id === row.id))) throw Error(t('logic.authoredResource.gearConflict'));
    const entries = [...authored, ...vanilla];
    rememberEntries(kind, entries);
    return {kind, vanillaSource: 'PlayerOfflineGear.persistentID', entries};
}
/** Reopening a gear reference resolves its creation identity to the one saved level that carries that work. */
/** The one saved level (one per Rundown) whose carried works produce an entry with this identity; none or several is null. */
async function matchingSavedLevel(
    id: string,
    revision: string,
    sources: readonly SavedLevel[] | undefined,
    entriesOf: (
        rundown: MapRundown,
        selected: ReturnType<typeof resolveRundownEquipmentSources>,
        catalog: Awaited<ReturnType<typeof import('../../shared/storage/rundown-equipment.ts').loadRundownEquipmentCatalog>>
    ) => Promise<readonly {id: string; revision?: string}[]>
): Promise<SavedLevel | null> {
    const {loadRundownEquipment, loadRundownEquipmentCatalog} = await import('../../shared/storage/rundown-equipment.ts');
    const catalog = await loadRundownEquipmentCatalog();
    const seen = new Set<MapRundown>(),
        candidates = (sources ?? (await savedLevelsOf(null))).filter(source => !seen.has(source.rundown) && seen.add(source.rundown));
    const found = await Promise.all(
        candidates.map(async source => {
            const items = await loadRundownEquipment(catalog, source.rundown);
            const selected = resolveRundownEquipmentSources({weapons: mapRundownEquipmentReferences(source.rundown)}, items);
            return (await entriesOf(source.rundown, selected, catalog)).some(row => row.id === id && row.revision === revision);
        })
    );
    const matches = candidates.filter((_, index) => found[index]);
    return matches.length === 1 ? matches[0]! : null;
}
export function savedLevelForGear(kind: GearResourceKind, id: string, revision: string, sources?: readonly SavedLevel[]): Promise<SavedLevel | null> {
    return matchingSavedLevel(id, revision, sources, (_rundown, selected, catalog) => authoredGearResourceEntries(kind, selected, catalog));
}
export async function savedLevelForItem(id: string, revision: string, sources?: readonly SavedLevel[]): Promise<SavedLevel | null> {
    if ((await loadResourceCatalog()).kinds.find(row => row.kind === 'item')?.entries.some(row => row.id === id)) return null;
    return matchingSavedLevel(id, revision, sources, async (rundown, selected, catalog) => [
        ...(await authoredItemResourceEntries(selected, catalog)),
        ...(await carryItemResourceEntries(rundown.carryItems))
    ]);
}

const knownLevelScans = new Map<string, Set<string>>();
/** Only this level's authored scans join the published native table. Liveness is captured before
 * hashing or loading, so an old level read cannot republish names after an edit, close or reopen. */
export async function loadScanResourceCatalog(host: MapProject | null, signal?: AbortSignal): Promise<ResourceCatalogKind> {
    signal?.throwIfAborted();
    const registration = host ? resourceScopes.lookup(host) : null;
    const current = () => (registration ? registration.current() : !host || resourceScopes.lookup(host) === null);
    const [catalog, authored] = await awaitWaveResourceRead(Promise.all([loadResourceCatalog(), host ? authoredScanResources(host) : Promise.resolve([])]), {
        signal,
        current
    });
    const native = catalog.kinds.find(row => row.kind === 'chained-puzzle');
    if (host) {
        const level = registration?.scope.id ?? host.id,
            kept = new Set(authored.map(row => row.id));
        let changed = false;
        for (const id of knownLevelScans.get(level) ?? [])
            if (!kept.has(id)) {
                changed = knownEntries.delete(entryKey('chained-puzzle', id)) || changed;
            }
        knownLevelScans.set(level, kept);
        if (changed) entriesChanged();
        rememberEntries('chained-puzzle', authored);
    }
    return {
        kind: 'chained-puzzle',
        vanillaSource: native?.vanillaSource ?? null,
        entries: [...authored.map(row => ({...row, group: 'level' as const})), ...(native?.entries ?? []).map(row => ({...row, group: 'vanilla' as const}))]
    };
}

/** A card that compares an enemy with a list also takes whole kinds of enemy (`family:<id>`), which the export expands. */
export const enemyKindPort = (host: Pick<ResourceFieldHost, 'capabilityId' | 'port'>): boolean =>
    host.capabilityId === 'forge.query.enemy.type_in' && host.port === 'types';
/** Enemies a behavior can name: the kinds of enemy when `families` (see `enemyKindPort`), this level's own Enemy Workshop works, then the vanilla enemies. */
export async function loadEnemyResourceCatalog(host: MapProject | null, families = false): Promise<ResourceCatalogKind> {
    if (families) await preloadDataResources(['data/authoring/enemy-types.json', 'data/catalogs/map-enemy-names.json']);
    const [catalog, authored, kinds] = await Promise.all([
        loadResourceCatalog(),
        host ? authoredEnemyResources(host) : Promise.resolve([]),
        families ? enemyFamilyResources() : Promise.resolve([])
    ]);
    const native = catalog.kinds.find(row => row.kind === 'enemy');
    rememberEntries('enemy', [...kinds, ...authored]);
    return {
        kind: 'enemy',
        vanillaSource: native?.vanillaSource ?? null,
        entries: [
            ...kinds.map(row => ({...row, group: 'family' as const})),
            ...authored.map(row => ({...row, group: 'level' as const})),
            ...(native?.entries ?? []).map(row => ({...row, group: 'vanilla' as const}))
        ]
    };
}

/** Ability choices are the enabled component positions real vanilla enemies expose. The base catalog row keeps
 * the native enum's bilingual label and revision lock; its bare kind id is metadata only and is never pickable. */
export async function loadAbilityResourceCatalog(): Promise<ResourceCatalogKind> {
    await preloadDataResources(['data/authoring/enemy-authoring-reference.json']);
    const catalog = await loadResourceCatalog(),
        native = catalog.kinds.find(row => row.kind === 'ability');
    if (!native) throw Error('RESOURCE_CATALOG_INVALID');
    const bases = new Map(native.entries.map(entry => [entry.id, entry]));
    const entries = listedEnemyAbilityResources(enemyReference().enemies.map(enemy => enemy.abilities)).map(identity => {
        const base = bases.get(identity.id);
        if (!base) throw Error('RESOURCE_CATALOG_INVALID');
        const ordinal = identity.ordinal + 1,
            suffix = ' · #' + ordinal;
        return {...base, id: identity.resourceId, name: base.name + suffix, nameZh: (base.nameZh ?? base.name) + suffix};
    });
    let changed = false;
    for (const key of [...knownEntries.keys()])
        if (key.startsWith(entryKey('ability', ''))) {
            knownEntries.delete(key);
            changed = true;
        }
    if (changed) entriesChanged();
    rememberEntries('ability', entries);
    return {...native, entries};
}

let request: Promise<ResourceCatalog> | undefined;
export function loadResourceCatalog(): Promise<ResourceCatalog> {
    return (request ??= (async () => {
        const catalog = readResourceCatalog(await readPublicData(`${assetPaths.catalogs}/resources.json`));
        for (const row of catalog.kinds) if (row.kind !== 'ability') rememberEntries(row.kind, row.entries);
        return catalog;
    })().catch(error => {
        request = undefined;
        throw error;
    }));
}

const resourceScopes = createLevelResourceScopeRegistry(entriesChanged);
export const levelResourceScope = (project: MapProject) => resourceScopes.scope(project);
/** Only a live MapState registers/retires a document. One-off callers may register one immutable
 * document with its own identity; private export reads never call this function.
 * `reader` 是这件作品的后台线程：它的关卡的波次表在那里读，页面线程不编原生规则。 */
export function registerLevelResourceScopes(rundown: MapRundown, owner: object = rundown, root?: MapRundown | null, reader?: LevelWaveFactsReader): void {
    resourceScopes.register(rundown, owner, root, reader);
}
export function releaseLevelResourceScopes(owner: object): void {
    resourceScopes.release(owner);
}
const waveResourceReads = createWaveResourceCache<LevelWaveFacts>();
/** Both consumers request one immutable native projection and one enumeration. It is intentionally
 * not an export/check cache: no editable native view, project, or validation result leaves it. */
async function readLevelWaveResources(
    {rundown, level}: SavedLevel,
    project: MapProject,
    options: WaveResourceReadOptions = {},
    reader?: LevelWaveFactsReader
): Promise<LevelWaveFacts> {
    options.signal?.throwIfAborted();
    const context = await awaitWaveResourceRead(levelWaveContext(), options);
    const request = {levelId: level.id, project, library: rundown.roomLibrary ?? project.roomLibrary, language: getLanguage()};
    const inputs = waveResourceInputs(request.levelId, project, request.library, request.language, context);
    return waveResourceReads.read(
        inputs,
        async () => freezeWaveResourceFacts(await (reader ? reader(request) : computeLevelWaveFacts(request, context))),
        options
    );
}
/** A mounted graph's references trigger the read; an empty graph never inserts a false empty result
 * into the shared cache. Adding a reference later reads the same catalog as the picker. */
export async function loadLevelResourceScope(rundown: MapRundown, levelId: string, signal?: AbortSignal): Promise<LevelResourceScope> {
    const scope = await resourceScopes.read(
        rundown,
        levelId,
        async ({source, scope, reader}, options) => {
            const project = source.level.project;
            const documents = (project.mounts ?? []).flatMap(mount => {
                const document = mountDefinition(project, mount.behavior)?.document;
                return document ? [document] : [];
            });
            if (!documents.some(document => missingLevelResources(document, scope).some(row => row.kind === 'wave'))) return undefined;
            options.begin();
            return (await readLevelWaveResources(source, project, options, reader)).waves;
        },
        signal
    );
    if (!scope) throw Error(t('mapExport.projectMissing'));
    return scope;
}
/** The same native origins the map exporter writes; an open level supplies its latest edits.
 * Locked rooms and native projection are resolved by the shared resource read, without export preparation. */
/** 关卡身份属于 Rundown 条目；布局、名称与引用的资源都不能代替它。 */
export function levelResourceSource(rundown: MapRundown, levelId: string): SavedLevel | null {
    const level = rundown.expeditions.find(row => row.id === levelId);
    return level ? {rundown, level} : null;
}
/** 宿主关卡由当前地图地址中的作品 ID + 关卡 ID 定位；独立行为的波次列表读取所有已保存的关卡。 */
export async function savedLevelsOf(host: MapProject | null | undefined, options: {strict?: boolean} = {}): Promise<SavedLevel[]> {
    const current = host ? resourceScopes.lookup(host)?.source : undefined;
    if (current) return [current];
    const owner = host ? mapLocation(typeof location === 'undefined' ? '' : location.search) : null;
    if (host && (!owner?.documentId || !owner.expeditionId)) return [];
    if (!owner) {
        const {saved, unreadable} = await readSavedRundowns();
        // 打开时被拒的总是报出来；库列表已判坏或已经没有的，只在 strict 时报。
        const refused = unreadable.find(row => row.error !== undefined) ?? (options.strict ? unreadable[0] : undefined);
        if (refused) throw refused.error ?? Error(t('logic.authoredResource.savedLevelUnreadable', {name: refused.name}));
        return saved.flatMap(({rundown}) => rundown.expeditions.map(level => ({rundown, level})));
    }
    const store = await openLibraryDocuments('rundown');
    try {
        const record = (await store.list()).find(row => row.id === owner.documentId);
        if (!record || record.valid === false || record.error || !owner.expeditionId) return [];
        const rundown = await store.get(record.key),
            source = rundown && levelResourceSource(rundown, owner.expeditionId);
        return source ? [source] : [];
    } finally {
        store.close();
    }
}
const savedWavePublication = createWaveResourcePublicationOrder();
/** Inspector and picker consume the same immutable enumeration, including the author's wave identity.
 * A name or settings block alone cannot distinguish two waves or two assignments. */
export async function loadAuthoredWaveResources(host: MapProject, authorWaveId: string, signal?: AbortSignal): Promise<readonly ResourceCatalogEntry[]> {
    const registration = resourceScopes.lookup(host);
    const current = () => (registration ? registration.current() : resourceScopes.lookup(host) === null);
    const catalog = await loadWaveResourceCatalog(host, signal);
    const sources = registration ? [registration.source] : await savedLevelsOf(host);
    const source = sources[0];
    if (!source) return [];
    const facts = await readLevelWaveResources(source, host, {signal, current}, registration?.reader);
    const addresses = new Set(facts.waves.filter(row => row.authorWaveId === authorWaveId).map(row => row.id));
    return catalog.entries.filter(row => addresses.has(row.id));
}
export async function loadWaveResourceCatalog(host?: MapProject | null, signal?: AbortSignal): Promise<ResourceCatalogKind> {
    signal?.throwIfAborted();
    // Capture source and liveness together before awaiting. A new archive may register the same
    // project object while source lookup yields; its token must not authorize the old source.
    const registration = host ? resourceScopes.lookup(host) : null;
    const current = () => (registration ? registration.current() : !host || resourceScopes.lookup(host) === null);
    const publishSaved = host ? undefined : savedWavePublication();
    const selected = await awaitWaveResourceRead(registration ? Promise.resolve([registration.source]) : savedLevelsOf(host), {signal, current});
    signal?.throwIfAborted();
    if (!current()) throw new DOMException('Resource request superseded', 'AbortError');
    if (!selected.length) {
        if (publishSaved?.()) {
            savedWaveEntries = [];
            entriesChanged();
        }
        return {kind: 'wave', vanillaSource: null, entries: []};
    }
    const entries: ResourceCatalogEntry[] = [],
        unavailable: {level: string; reason: string}[] = [];
    for (const source of selected) {
        try {
            const facts = await readLevelWaveResources(source, host ?? source.level.project, {signal, current}, registration?.reader);
            entries.push(...facts.entries);
        } catch (error) {
            signal?.throwIfAborted();
            if ((error instanceof DOMException && error.name === 'AbortError') || !current()) throw error;
            if (host) throw error;
            unavailable.push({level: `${source.rundown.name} · ${source.level.project.name}`, reason: errorMessage(error)});
        }
    }
    signal?.throwIfAborted();
    if (!current()) throw new DOMException('Resource request superseded', 'AbortError');
    if (host) replaceLevelEntries('wave', 'forge.wave/' + selected[0].level.id + '/', entries);
    else if (publishSaved?.()) {
        savedWaveEntries = entries;
        entriesChanged();
        rememberEntries('wave', entries);
    }
    return {kind: 'wave', vanillaSource: null, entries, ...(unavailable.length ? {unavailable} : {})};
}

// Name publication follows the live host. A saved-directory read cannot rename or remove
// areas currently displayed from an open, possibly unsaved level.
const hostedAreaNames = new Map<string, () => boolean>();
function publishSavedAreaNames(entries: readonly ResourceCatalogEntry[]) {
    for (const [prefix, current] of hostedAreaNames) if (!current()) hostedAreaNames.delete(prefix);
    const protectedName = (id: string) => [...hostedAreaNames.keys()].some(prefix => id.startsWith(prefix));
    const retained = [...knownEntries.entries()]
        .filter(([key, entry]) => key.startsWith(entryKey('area_field', 'teleport-area:')) && protectedName(entry.id))
        .map(([, entry]) => entry);
    replaceLevelEntries('area_field', 'teleport-area:', [...entries.filter(entry => !protectedName(entry.id)), ...retained]);
}
/** 本关区域在生成前就可选择。作者修订由区域本身决定；包 writer 按实际房间定位重新固化运行修订。
 *  身份读当前 Rundown 条目，不能以重复的布局 id、显示名字或是否打开过行为编辑器代替。 */
export async function loadAreaResourceCatalog(host: MapProject | null, readSources?: () => Promise<readonly SavedLevel[]>): Promise<ResourceCatalogKind> {
    if (host) {
        const registration = resourceScopes.lookup(host),
            current = () => (registration ? registration.current() : resourceScopes.lookup(host) === null);
        const [saved] = await awaitWaveResourceRead(readSources ? readSources() : savedLevelsOf(host), {current});
        if (!saved) throw Error(t('logic.authoredResource.levelUnsaved'));
        const source = await awaitWaveResourceRead(authoredResourcePickerSource('area_field', {level: {id: saved.level.id, project: host}}), {current});
        const prefix = 'teleport-area:' + saved.level.id + ':';
        if (registration?.live) hostedAreaNames.set(prefix, current);
        replaceLevelEntries('area_field', prefix, source.entries);
        return source;
    }
    // A reusable behavior can choose from saved levels, but an unreadable owner is not deletion
    // evidence. Publish only a complete directory and keep read failure distinct from loading.
    const generation = ++savedAreaGeneration,
        current = () => generation === savedAreaGeneration;
    savedAreaRead = {status: 'loading'};
    savedAreaEntries = undefined;
    entriesChanged();
    try {
        const sources = await (readSources ? readSources() : savedLevelsOf(null, {strict: true}));
        const entries: ResourceCatalogEntry[] = [],
            ids = new Set<string>();
        for (const source of sources) {
            const table = await authoredResourcePickerSource('area_field', {level: {id: source.level.id, project: source.level.project}});
            for (const entry of table.entries) {
                if (ids.has(entry.id)) throw Error(t('logic.authoredResource.areaSourceAmbiguous', {name: entry.name}));
                ids.add(entry.id);
                const prefix = source.rundown.name + ' · ' + source.level.project.name + ' · ';
                entries.push({
                    ...entry,
                    group: 'level',
                    name: prefix + entry.name,
                    nameZh: prefix + ('nameZh' in entry && typeof entry.nameZh === 'string' ? entry.nameZh : entry.name)
                });
            }
        }
        if (current()) {
            savedAreaEntries = entries;
            savedAreaRead = {status: 'ready'};
            publishSavedAreaNames(entries);
            entriesChanged();
        }
        return {kind: 'area_field', vanillaSource: null, entries};
    } catch (error) {
        if (current()) {
            savedAreaEntries = undefined;
            savedAreaRead = {status: 'failed', error};
            entriesChanged();
        }
        throw error;
    }
}

/** 「武器属性档案」的档案：这把武器自己的属性档案，与武器包导出同一份资源身份。没有宿主武器时是空表。 */
export async function loadProfileResourceCatalog(weapon: WeaponPropertyProfileProject | null): Promise<ResourceCatalogKind> {
    if (!weapon) return {kind: 'profile', vanillaSource: null, entries: []};
    const source = await authoredResourcePickerSource('profile', {weapon, schema: await loadNativeSchema()});
    rememberEntries('profile', source.entries);
    return source;
}
