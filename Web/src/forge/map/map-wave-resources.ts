import {sha256Bytes} from '../lib/hash.ts';
import {behaviorDisplayName} from '../behavior-name.ts';
import {readyLanguage, t, localized, getLanguage} from '../../shared/i18n/i18n.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {nativeDependencies, walkReferences} from './map-native-references.ts';
import {nativeObject, nativeNumber, nativeObjects} from './map-native-values.ts';
import {type NativeEditingDocument, type NativeGameData, type NativeDataBlock} from './map-native-types.ts';
import {collectNativeEvents} from './map-native-event-index.ts';
import {copyEditedReferrers, submitNativeEdit} from './map-native-authoring.ts';
import {copyNativeAuthoredValue} from './map-native-codec.ts';
import {createWaveBlockIdAllocator} from './map-native-ids.ts';
import type {MapProject, MapWave, MapWaveMember, MapWaveRole, NativeBlock} from './map-types.ts';
import {requireWave, viewSettingsId, waveAssignments, waveCarrierOwners, waveNativeRows, wavePrimarySettingsId, waveStandardMissing} from './map-waves.ts';
import {
    checkedWaveRoster,
    restoreWaveHost,
    storedWaveHost,
    waveHostKey,
    type MapWaveAssignment,
    type MapWaveHost,
    createWaveHostBindingIndex,
    exportWaveAssignments,
    nativeWaveListHost,
    storedWaveStarts,
    waveListHosts,
    waveStepAnchors,
    type MapWaveAnchor,
    compositionWaveLocator,
    libraryWaveLocator,
    waveResourceAddress
} from './map-wave-data.ts';
import {waveHostNativeRows, waveHostAuthorName, waveHostLabels} from './map-wave-hosts.ts';
import {waveHostRequiresRuntime} from './map-wave-program.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import type {JsonValue} from '../contracts.ts';
import {graphDocumentRegistry} from '../graph-document.ts';
import {resolveGraphContract} from '../graph-schema.ts';
import type {ForgeBehaviorSource} from './map-forge-plans.ts';
import {selectWaveExportResources} from './map-wave-export.ts';
import {validateProject} from './map-project.ts';
import {formatIssue} from './map-issues.ts';
import {errorMessage, jsonEqual, deepCopyForgeJson} from '../json.ts';

export const mapWaveResourceDocumentPath = mapPluginFolder + '/forge/wave-resources.forge';
export interface MapWaveResource {
    address: string;
    name: string;
    nameZh: string;
    revision: string;
    host: string;
    ordinal: number;
    ownerType: string;
    ownerId: number;
    path: (string | number)[];
    settingsKey: string;
    populationKey: string;
    settingsId: number;
    populationId: number;
    settingsOwner?: string;
    populationOwner?: string;
    cloneOwner?: string;
    puzzleId?: number;
    puzzleOwner?: string;
    composition?: MapWave;
    assignment?: MapWaveAssignment;
    members?: MapWaveResource[];
    /** Export-only private sub-wave copies of a resource no native carrier starts. */
    syntheticMembers?: MapWaveResource[];
    /** Set when an earlier entry of the same host list starts this one; such an entry has no native start. */
    after?: MapWaveAnchor;
    enemyMembers?: MapWaveMember[];
    /** An authored wave with invalid member or host data cannot be edited. */
    unreadable?: string;
}
export interface WaveResourceRow {
    address: string;
    level: string;
    settingsId: number;
    populationId: number;
    revision?: string;
    composition?: {kind: MapWave['mode']};
    members?: {settingsId: number; populationId: number}[];
}

/** Resolve wave literals against this package before a plan can leave the authoring boundary. */
export function assertWaveResourceLiterals(behaviors: Iterable<ForgeBehaviorSource>, resources: readonly WaveResourceRow[]): void {
    const available = new Map(resources.map(row => [row.address, row]));
    for (const behavior of behaviors) {
        const registry = graphDocumentRegistry(behavior.document);
        const levels = behavior.attachments.filter(row => row.kind === 'level').map(row => row.reference);
        const check = (value: JsonValue | undefined) => {
            if (value === undefined) return; // Required, unfilled inputs are diagnosed by the graph compiler.
            const address = typeof value === 'string' ? value : nativeObject(value)?.id;
            const wave = typeof address === 'string' ? available.get(address) : undefined;
            if (!wave || levels.some(level => level !== wave.level))
                throw Error(behaviorDisplayName(behavior.document) + ': ' + t('authoringMessages.mapWaveResources.choose_a_wave_from_this_3f886f'));
        };
        for (const node of behavior.document.graph.nodes) {
            const graph = registry.getCapability(node.capabilityId)?.graph;
            if (!graph) continue;
            const contract = resolveGraphContract(graph, node.parameters, node.promotions);
            for (const parameter of contract.parameters)
                if (parameter.type === 'resource' && parameter.resourceKind === 'wave') check(node.parameters[parameter.id]);
            for (const input of contract.inputs) if (input.type === 'resource' && input.resourceKind === 'wave') check(node.inputs?.[input.id]);
        }
    }
}

async function digest(text: string): Promise<string> {
    return sha256Bytes(new TextEncoder().encode(text));
}
async function exportBlockOwner(identity: string): Promise<string> {
    const hash = await digest(identity);
    return `block:${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
const at = (root: NativeBlock, path: readonly (string | number)[]): NativeBlock => {
    let value: JsonValue | undefined = root;
    for (const key of path) value = (value as Record<string, JsonValue>)[key];
    const object = nativeObject(value);
    if (!object) throw Error(t('authoringMessages.englisherrors.waveEventMissing'));
    return object;
};
const blockOwner = (game: NativeEditingDocument, type: string, id: number) =>
    Object.entries(game.bindings.blocks).find(([, row]) => row.type === type && row.id === id)?.[0];

export const waveMemberFields = ['WaveRoleWeakling', 'WaveRoleStandard', 'WaveRoleSpecial', 'WaveRoleMiniBoss', 'WaveRoleBoss'] as const;

/** Strict read: unsupported or missing data is an error, never an empty population. */
function readWaveMembers(wave: MapWaveResource, game: NativeEditingDocument, data: NativeGameData): MapWaveMember[] {
    if (wave.unreadable) throw Error(wave.unreadable);
    const settings = blockFor(game, data, 'SurvivalWaveSettings', wave.settingsId);
    if (
        !settings ||
        (settings.m_filterType !== 0 && settings.m_filterType !== 1) ||
        !Array.isArray(settings.m_populationFilter) ||
        settings.m_populationFilter.some(role => typeof role !== 'number' || !Number.isInteger(role) || role < 0 || role > 4)
    )
        throw Error(t('enemy.waveSettingsUnreadable'));
    let pool: {enemy: number; role: MapWaveRole}[];
    if (wave.composition && waveStandardMissing(game, data, wave.composition)) throw Error(t('mapProject.wave_standard'));
    if (wave.composition?.mode === 'exact') pool = checkedWaveRoster(wave.composition.roster).map(row => ({enemy: row.enemy, role: 1}));
    else {
        const population = blockFor(game, data, 'SurvivalWavePopulation', wave.populationId);
        if (!population) throw Error(t('enemy.wavePopulationUnreadable'));
        pool = waveMemberFields.flatMap((field, index) => {
            const enemy = population[field];
            if (typeof enemy !== 'number' || !Number.isSafeInteger(enemy) || enemy < 0 || enemy > 0xffffffff) throw Error(t('enemy.wavePopulationUnreadable'));
            return enemy ? [{enemy, role: index as MapWaveRole}] : [];
        });
    }
    const result: MapWaveMember[] = [];
    for (const row of pool) {
        const enemy = blockFor(game, data, 'Enemy', row.enemy);
        if (!enemy) throw Error(t('enemy.waveEnemyMissing'));
        const owner = blockOwner(game, 'Enemy', row.enemy) ?? `native:Enemy:${row.enemy}`;
        const id = wave.address + '/enemy/' + encodeURIComponent(owner),
            existing = result.find(member => member.id === id);
        if (existing) existing.roles.push(row.role);
        else result.push({id, enemy: row.enemy, roles: [row.role], name: String(enemy.name ?? row.enemy)});
    }
    return result;
}

interface MapWaveResourceOptions {
    /** `listed` exposes authored definitions and host occurrences. Export uses `all` to retain
     * their native carriers when allocating private settings; imported vanilla waves are excluded. */
    origins?: 'listed' | 'all';
}

/** Authored wave addresses are independent of exported numbers and live EventIDs.
 * Callers provide a read-stable project/game snapshot for this asynchronous enumeration. */
export async function mapWaveResources(
    levelId: string,
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    options: MapWaveResourceOptions = {}
): Promise<MapWaveResource[]> {
    await Promise.all([readyLanguage('zh'), readyLanguage('en')]);
    const resources: MapWaveResource[] = [],
        listed = options.origins !== 'all';
    if (!project.waves?.length) {
        for (const assignment of project.waveHosts ?? []) for (const waveId of assignment.waves) requireWave(project, waveId);
        return resources;
    }
    // Read-local only: export adds bindings after this enumeration has completed.
    // A later read rebuilds after authoring writes, even when bindings were mutated in place.
    const bindings = createWaveHostBindingIndex(game),
        originsByHost = new Map<string, MapWaveResource[]>();
    const zoneIndex = new Map(project.zones.map(zone => [zone.id, zone]));
    const inspect = (type: string, id: number, block: NativeBlock) => {
        const events = collectNativeEvents(type, id, block);
        const owner =
            type === 'Rundown'
                ? 'level'
                : type === 'LevelLayout'
                  ? (bindings.layouts.get(id) ?? `${type}:${id}`)
                  : (bindings.blocks.get(type)?.get(id) ?? `${type}:${id}`);
        const add = (path: (string | number)[], settingsKey = 'WaveSettings', populationKey = 'WavePopulation', wave = at(block, path), puzzleId?: number) => {
            const settingsId = nativeNumber(wave[settingsKey]) ?? 0,
                populationId = nativeNumber(wave[populationKey]) ?? 0;
            const library = project.waves!.find(row => waveCarrierOwners(row).some(owner => game.bindings.blocks[owner]?.id === settingsId));
            // Native references stay in their imported hosts; only authored waves become resources.
            if (!library) return;
            const originPath = path.at(-1) === 'EnemyWaveData' ? path.slice(0, -1) : path;
            const ordinal = typeof originPath.at(-1) === 'number' ? originPath.at(-1) : 0;
            // Stable authored ancestor IDs replace layout/terminal array positions in the host address.
            let cursor: JsonValue | undefined = block;
            const host = originPath.slice(0, typeof originPath.at(-1) === 'number' ? -1 : undefined).map(key => {
                cursor = (cursor as Record<string, JsonValue>)[key];
                return typeof key === 'number' && nativeObject(cursor)?.authorId ? String(nativeObject(cursor)!.authorId) : String(key);
            });
            // Zones[i] 的 authorId 就是工程区域 id：名字带上它在游戏里的 ZONE 号。
            const zoneAt =
                type === 'LevelLayout' && path[0] === 'Zones' && typeof path[1] === 'number'
                    ? nativeObject(nativeObjects(block.Zones)[path[1]])?.authorId
                    : undefined;
            const zone = typeof zoneAt === 'string' && zoneIndex.has(zoneAt) ? zoneTitle(project, zoneAt) : undefined;
            const resourceHost = waveResourceHost({ownerType: type, ownerId: id, path, puzzleId}, project, game, data);
            const storedHost = storedWaveHost(game, resourceHost, bindings);
            const entry = events.find(event => jsonEqual(event.path, originPath));
            const title = (locale: string) => {
                const wave = library?.name ?? t('authoringMessages.mapWaveResources.wave_b6fdfb', {}, locale);
                const context = waveHostLabels(project, storedHost, entry, locale);
                const where = [entry?.zoneId ? undefined : zone, context.object, context.trigger].filter(Boolean).join(' · ');
                return t('mapWaves.resourceName', {level: project.name, wave, where}, locale);
            };
            const resource: MapWaveResource = {
                address: '',
                host: [owner, ...host].join('/'),
                ordinal: Number(ordinal),
                name: title('en'),
                nameZh: title('zh'),
                revision: '',
                ownerType: type,
                ownerId: id,
                path,
                settingsKey,
                populationKey,
                settingsId,
                populationId,
                ...(puzzleId ? {puzzleId} : {}),
                settingsOwner: bindings.blocks.get('SurvivalWaveSettings')?.get(settingsId),
                populationOwner: bindings.blocks.get('SurvivalWavePopulation')?.get(populationId)
            };
            resources.push(resource);
            const key = waveHostKey(storedHost),
                origins = originsByHost.get(key);
            if (origins) origins.push(resource);
            else originsByHost.set(key, [resource]);
        };
        for (const event of events) if (nativeObject(event.event.EnemyWaveData) && event.event.Type === 9) add([...event.path, 'EnemyWaveData']);
        for (const field of ['WavesOnElevatorLand', 'WavesOnActivate', 'WavesOnGotoWin'])
            nativeObjects(block[field]).forEach((_, index) => add([field, index]));
        nativeObjects(block.ReactorWaves).forEach((round, ri) =>
            nativeObjects(round.EnemyWaves).forEach((_, wi) => add(['ReactorWaves', ri, 'EnemyWaves', wi]))
        );
        // A scan preset can be shared by several doors or objective phases. Its references are
        // distinct event hosts; the shared preset itself is not a wave origin.
        walkReferences(block, type, (target, puzzleId, _parent, _key, path) => {
            if (target !== 'ChainedPuzzle') return;
            const puzzle = blockFor(game, data, target, puzzleId);
            if (puzzle) add(path, 'SurvivalWaveSettings', 'SurvivalWavePopulation', puzzle, puzzleId);
        });
        if (type === 'Rundown' && nativeObject(block.Expedition)) add(['Expedition'], 'ScoutWaveSettings', 'ScoutWavePopulation');
    };
    inspect('Rundown', 0, game.level);
    for (const row of nativeDependencies(game, data).blocks) inspect(row.type, row.id, row.block);
    const addresses = new Set<string>();
    for (const row of resources) {
        // Hash only the canonical host locator: level and ordinal stay explicit, and no exported number or epoch enters it.
        row.address = waveResourceAddress(levelId, row.host, row.ordinal);
        if (addresses.has(row.address)) throw Error(t('authoringMessages.englisherrors.waveDuplicate'));
        addresses.add(row.address);
        row.revision = await digest(
            JSON.stringify({
                address: row.address,
                host: row.ownerType === 'Rundown' ? game.level : blockFor(game, data, row.ownerType, row.ownerId),
                settings: blockFor(game, data, 'SurvivalWaveSettings', row.settingsId),
                population: blockFor(game, data, 'SurvivalWavePopulation', row.populationId)
            })
        );
    }
    const compositions: MapWaveResource[] = [],
        consumed = new Set<string>();
    for (const assignment of waveAssignments(project, game, data)) {
        const key = waveHostKey(assignment.host);
        let host: MapWaveHost = {...assignment.host, id: 0},
            entry: ReturnType<typeof waveHostNativeRows>[number]['event'],
            unreadable: string | undefined;
        try {
            host = restoreWaveHost(game, assignment.host);
            entry = waveHostNativeRows(host, game, data, project)[0]?.event;
        } catch {
            unreadable = t('enemy.waveHostUnreadable');
        }
        const origins = originsByHost.get(key) ?? [],
            anchors = waveStepAnchors(storedWaveStarts(project, assignment.host, assignment.waves.length), assignment.waves.length);
        for (const [ordinal, waveId] of assignment.waves.entries()) {
            const after = anchors[ordinal];
            const wave = requireWave(project, waveId);
            const settingsId = wavePrimarySettingsId(game, wave) ?? 0;
            // One native origin per sub-wave, in roster order; a host without carriers has none.
            const members = after
                ? []
                : waveCarrierOwners(wave).flatMap(owner => {
                      const row = origins.find(row => !consumed.has(row.address) && row.settingsOwner === owner);
                      if (row) consumed.add(row.address);
                      return row ? [row] : [];
                  });
            members.forEach(row => consumed.add(row.address));
            const address = waveResourceAddress(levelId, compositionWaveLocator(key), ordinal);
            const name = (locale: string) => {
                const context = waveHostLabels(project, assignment.host, entry, locale);
                return t('mapWaves.resourceName', {level: project.name, wave: wave.name, where: [context.object, context.trigger].join(' · ')}, locale);
            };
            compositions.push({
                address,
                host: key,
                ordinal,
                name: name('en'),
                nameZh: name('zh'),
                revision: await digest(
                    JSON.stringify({
                        address,
                        wave,
                        assignment,
                        after,
                        host: members.map(row => row.revision),
                        settings: blockFor(game, data, 'SurvivalWaveSettings', settingsId),
                        population: wave.mode === 'random' ? blockFor(game, data, 'SurvivalWavePopulation', wave.population ?? 0) : wave.roster,
                        members: waveCarrierOwners(wave).map(owner => blockFor(game, data, 'SurvivalWaveSettings', viewSettingsId(game, owner) ?? 0))
                    })
                ),
                ownerType: host.type,
                ownerId: host.id,
                path: [],
                settingsKey: 'WaveSettings',
                populationKey: 'WavePopulation',
                settingsId,
                populationId: members[0]?.populationId ?? wave.population ?? 0,
                settingsOwner: waveCarrierOwners(wave)[0],
                composition: deepCopyForgeJson(wave),
                assignment: deepCopyForgeJson(assignment),
                members,
                ...(after ? {after} : {}),
                ...(unreadable ? {unreadable} : {})
            });
        }
    }
    // The named list is also a behavior resource library. Its stable addresses exist before a
    // native host uses a wave, and survive later assignment/removal without inventing a start.
    const library: MapWaveResource[] = [];
    for (const wave of project.waves ?? []) {
        const settingsId = wavePrimarySettingsId(game, wave) ?? 0,
            populationId = wave.population ?? 0;
        const address = waveResourceAddress(levelId, libraryWaveLocator(wave.id), 0);
        const title = (locale: string) => t('mapWaves.libraryResourceName', {level: project.name, wave: wave.name}, locale);
        library.push({
            address,
            host: libraryWaveLocator(wave.id),
            ordinal: 0,
            name: title('en'),
            nameZh: title('zh'),
            revision: await digest(
                JSON.stringify({
                    address,
                    wave,
                    settings: blockFor(game, data, 'SurvivalWaveSettings', settingsId),
                    population: wave.mode === 'random' ? blockFor(game, data, 'SurvivalWavePopulation', populationId) : wave.roster,
                    members: waveCarrierOwners(wave).map(owner => blockFor(game, data, 'SurvivalWaveSettings', viewSettingsId(game, owner) ?? 0))
                })
            ),
            ownerType: 'SurvivalWaveSettings',
            ownerId: settingsId,
            path: [],
            settingsKey: 'WaveSettings',
            populationKey: 'WavePopulation',
            settingsId,
            populationId,
            settingsOwner: waveCarrierOwners(wave)[0],
            composition: deepCopyForgeJson(wave),
            members: []
        });
    }
    const all = [...resources, ...compositions, ...library];
    const issues = validateProject(project).errors;
    for (const row of all) {
        const paths = [
            ...(row.composition ? [`waves[${project.waves!.findIndex(wave => wave.id === row.composition!.id)}]`] : []),
            ...(row.assignment
                ? (project.waveHosts ?? []).flatMap((host, index) =>
                      waveHostKey(host.host) === waveHostKey(row.assignment!.host) ? [`waveHosts[${index}]`] : []
                  )
                : [])
        ];
        if (
            !row.unreadable &&
            issues.some(issue => paths.some(path => issue.path === path || issue.path.startsWith(path + '.') || issue.path.startsWith(path + '[')))
        )
            row.unreadable = t('enemy.waveUnreadable');
        try {
            row.enemyMembers = readWaveMembers(row, game, data);
            row.revision = await digest(
                JSON.stringify({revision: row.revision, enemies: row.enemyMembers.map(member => blockFor(game, data, 'Enemy', member.enemy))})
            );
        } catch (error) {
            row.unreadable = errorMessage(error);
        }
    }
    return listed ? listedMapWaveResources(project, all) : all;
}

/** Pickers expose only project definitions and their authored host occurrences. Native carriers
 * stay private to reference checking/export; no catalogue wave becomes a choice. */
export function listedMapWaveResources(project: MapProject, resources: readonly MapWaveResource[]): MapWaveResource[] {
    const authored = new Set((project.waves ?? []).map(wave => wave.id));
    return resources.filter(row => row.composition && authored.has(row.composition.id));
}

export function waveResourceHost(
    row: Pick<MapWaveResource, 'ownerType' | 'ownerId' | 'path' | 'puzzleId'>,
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData
): MapWaveHost {
    if (row.puzzleId) return {kind: 'chained-puzzle', type: 'ChainedPuzzle', id: row.puzzleId};
    const block = row.ownerType === 'Rundown' ? game.level : blockFor(game, data, row.ownerType, row.ownerId)!;
    const head = row.path[0];
    if (head === 'ReactorWaves' || head === 'WavesOnActivate' || head === 'WavesOnGotoWin') {
        const native = at(block, row.path),
            host: MapWaveHost =
                head === 'ReactorWaves'
                    ? {kind: 'reactor', type: row.ownerType, id: row.ownerId, wave: Number(row.path[1]), enemy: Number(row.path[3])}
                    : {kind: 'objective', type: row.ownerType, id: row.ownerId, index: Number(row.path[1]), field: head};
        const group = waveListHosts(project, game, host, [native])[0];
        return group?.authored ? group.host : nativeWaveListHost(host, native, host.kind === 'reactor' ? host.enemy! : host.index!);
    }
    if (head === 'Expedition') return {kind: 'scout', type: 'Rundown', id: 0};
    if (head === 'WavesOnElevatorLand') {
        const event = at(block, row.path),
            effectId = typeof event.authorId === 'string' ? event.authorId.match(/^startup:scheduled:(.+):\d+$/)?.[1] : undefined;
        return {kind: 'starting', type: row.ownerType, id: row.ownerId, index: Number(row.path[1]), ...(effectId ? {effectId} : {})};
    }
    const path = row.path.at(-1) === 'EnemyWaveData' ? row.path.slice(0, -1) : row.path,
        event = at(block, path);
    const effectId = typeof event.authorId === 'string' ? event.authorId.match(/^fx\/([^/]+)\//)?.[1] : undefined;
    return {kind: 'event', type: row.ownerType, id: row.ownerId, ...(effectId ? {effectId} : {path})};
}

/** Export-only copy-on-write gives each event origin a distinct settings ID. The package writer then
 * numbers these ordinary authored blocks through its existing UInt16 allocator. The saved project is untouched. */
export async function prepareWaveResourceExport(
    levelId: string,
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    language = getLanguage(),
    referenced: ReadonlySet<string> = new Set()
): Promise<{project: MapProject; resources: MapWaveResource[]}> {
    const resources = selectWaveExportResources(await mapWaveResources(levelId, project, game, data, {origins: 'all'}), referenced);
    const unreadable = resources.filter(row => row.unreadable);
    if (unreadable.length) throw Error(unreadable.map(row => `${localized({zh: row.nameZh, en: row.name}, language)}: ${row.unreadable}`).join('\n'));
    if (!resources.length) return {project, resources};
    const draft = deepCopyForgeJson(game),
        allocateWaveId = createWaveBlockIdAllocator(draft, data);
    for (const row of resources) {
        if (row.composition && row.members?.length && row.members.length === waveCarrierOwners(row.composition).length) {
            row.cloneOwner = row.members[0].cloneOwner;
            row.populationOwner = row.members[0].populationOwner;
            continue;
        }
        if (row.composition) {
            // No native carrier starts this resource: each sub-wave gets its own private settings copy, started by wave_start.
            const pairs = waveNativeRows(draft, data, row.composition, allocateWaveId),
                members: MapWaveResource[] = [];
            for (const [index, pair] of pairs.entries()) {
                const source = blockFor(draft, data, 'SurvivalWaveSettings', pair.settings);
                if (!source) throw Error(t('authoringMessages.englisherrors.waveMissing'));
                const id = allocateWaveId('SurvivalWaveSettings'),
                    owner = await exportBlockOwner(index ? `${row.address}#${index}` : row.address);
                (draft.blocks.SurvivalWaveSettings ??= []).push({...copyNativeAuthoredValue(source, owner), persistentID: id});
                draft.bindings.blocks[owner] = {type: 'SurvivalWaveSettings', id};
                members.push({
                    ...row,
                    address: `${row.address}#${index}`,
                    members: undefined,
                    composition: undefined,
                    assignment: undefined,
                    settingsId: pair.settings,
                    populationId: pair.population,
                    cloneOwner: owner
                });
            }
            row.syntheticMembers = members;
            row.cloneOwner = members[0].cloneOwner;
            row.populationId = members[0].populationId;
            continue;
        }
        const source = blockFor(game, data, 'SurvivalWaveSettings', row.settingsId);
        if (!source) throw Error(t('authoringMessages.englisherrors.waveMissing'));
        const id = allocateWaveId('SurvivalWaveSettings');
        const owner = await exportBlockOwner(row.address);
        (draft.blocks.SurvivalWaveSettings ??= []).push({...copyNativeAuthoredValue(source, owner), persistentID: id});
        draft.bindings.blocks[owner] = {type: 'SurvivalWaveSettings', id};
        row.cloneOwner = owner;
        let root: NativeBlock = draft.level;
        if (row.ownerType !== 'Rundown') {
            const blocks = (draft.blocks[row.ownerType] ??= []);
            root =
                blocks.find(block => block.persistentID === row.ownerId) ??
                (deepCopyForgeJson(blockFor(game, data, row.ownerType, row.ownerId)!) as NativeDataBlock);
            if (!blocks.includes(root as NativeDataBlock)) blocks.push(root as NativeDataBlock);
        }
        if (row.puzzleId) {
            const sourcePuzzle = blockFor(game, data, 'ChainedPuzzle', row.puzzleId)!;
            let puzzleId = 3_000_000;
            while (blockFor(draft, data, 'ChainedPuzzle', puzzleId)) puzzleId++;
            // A private copy owns its scan rounds too; retaining their identities collides with the source.
            row.puzzleOwner = await exportBlockOwner(row.address + '/puzzle');
            (draft.blocks.ChainedPuzzle ??= []).push({
                ...copyNativeAuthoredValue(sourcePuzzle, row.puzzleOwner),
                persistentID: puzzleId,
                [row.settingsKey]: id
            });
            draft.bindings.blocks[row.puzzleOwner] = {type: 'ChainedPuzzle', id: puzzleId};
            at(root, row.path.slice(0, -1))[row.path.at(-1)!] = puzzleId;
        } else at(root, row.path)[row.settingsKey] = id;
    }
    // A mixed host is started entirely by its ordinary behavior, including its points rows.
    // Keep the rows as resource roots, but close every native start to avoid a second spawn.
    for (const assignment of waveAssignments(project, game, data)) {
        const key = waveHostKey(assignment.host),
            rows = resources.filter(row => row.assignment && waveHostKey(row.assignment.host) === key);
        const host = restoreWaveHost(game, assignment.host);
        if (host.kind === 'scan' || !waveHostRequiresRuntime(rows)) continue;
        if (host.kind !== 'scout' && !draft.blocks[host.type]?.some(block => block.persistentID === host.id)) {
            const source = blockFor(game, data, host.type, host.id);
            if (!source) throw Error(t('mapProject.wave_host_missing'));
            (draft.blocks[host.type] ??= []).push(deepCopyForgeJson(source));
        }
        for (const {node} of waveHostNativeRows(host, draft, data, project)) {
            if (host.kind === 'event') node.Type = 0;
            else if (host.kind === 'chained-puzzle') {
                node.SurvivalWaveSettings = 0;
                node.SurvivalWavePopulation = 0;
            } else if (host.kind === 'scout') {
                node.ScoutWaveSettings = 0;
                node.ScoutWavePopulation = 0;
            } else {
                node.WaveSettings = 0;
                node.WavePopulation = 0;
            }
        }
    }
    // Whole-alarm native resources may own an export-only scan copy. Per-scan triggers must name that copy too.
    for (const row of resources)
        if (row.assignment && ['scan', 'chained-puzzle'].includes(row.assignment.host.kind)) {
            const host = restoreWaveHost(game, row.assignment.host),
                copies = [
                    ...new Set(
                        resources
                            .filter(origin => origin.puzzleId === host.id)
                            .map(origin => origin.puzzleOwner)
                            .filter((id): id is string => !!id)
                    )
                ];
            if (
                copies.length > 1 &&
                waveHostRequiresRuntime(
                    resources.filter(origin => origin.assignment && waveHostKey(origin.assignment.host) === waveHostKey(row.assignment!.host))
                )
            )
                throw Error(t('mapWaves.hostRuntimeSharedScan', {where: waveHostAuthorName(host)}));
            if (copies.length === 1) row.puzzleOwner = copies[0];
        }
    copyEditedReferrers(draft, data);
    // The authoring commit creates IDs for newly private native referrers. Give those export-only
    // copies deterministic identities too, so exporting the same source twice produces the same bytes.
    for (const [type, blocks] of Object.entries(draft.blocks))
        for (const block of blocks) {
            if (
                blockOwner(draft, type, block.persistentID) ||
                (type === 'LevelLayout' && Object.values(draft.bindings.layouts).some(row => row.id === block.persistentID))
            )
                continue;
            draft.bindings.blocks[await exportBlockOwner(`${levelId}/native/${type}/${block.persistentID}`)] = {type, id: block.persistentID};
        }
    for (const row of resources)
        for (const member of row.syntheticMembers ?? []) member.populationOwner = blockOwner(draft, 'SurvivalWavePopulation', member.populationId);
    for (const row of resources) if (row.syntheticMembers) row.populationOwner = row.syntheticMembers[0].populationOwner;
    // Inferred objective/reactor origins remain resource metadata, not saved author lists.
    // Their native rows receive authorIds on submission; persisting the old positional locator
    // would create a second list identity on the next compilation.
    const assignments = exportWaveAssignments(project, waveAssignments(project, game, data));
    const prepared = {...submitNativeEdit(project, game, draft, data, levelId), ...(resources.some(row => row.composition) ? {waveHosts: assignments} : {})};
    // Coverage belongs to the same private native puzzle the host now generates, including authored routes.
    if (prepared.scanCoverage)
        prepared.scanCoverage = prepared.scanCoverage.map(entry => {
            const source = game.bindings.blocks[entry.puzzle];
            const copies = [...new Set(resources.filter(row => row.puzzleId === source?.id && row.puzzleOwner).map(row => row.puzzleOwner!))];
            if (copies.length > 1) throw Error(t('mapProject.scan_coverage_route_shared', {block: entry.puzzle}, language));
            return copies.length === 1 ? {...entry, puzzle: copies[0]} : entry;
        });
    const validation = validateProject(prepared);
    if (!validation.valid) throw Error(validation.errors.map(issue => formatIssue(issue, language)).join('\n'));
    return {project: prepared, resources};
}

export function exportedWaveResources(
    resources: readonly MapWaveResource[],
    level: string,
    game: NativeEditingDocument,
    ids: ReadonlyMap<string, number>,
    data: NativeGameData
): WaveResourceRow[] {
    // Only an unchanged imported block keeps its own number; every other block must have been numbered
    // by the package writer, otherwise the game would be handed an ID that is not in its tables.
    const exported = (type: string, id: number) => {
        const mapped = ids.get(`${type}:${id}`);
        if (mapped !== undefined) return mapped;
        const vanilla = nativeDataBlock(data, type, id),
            own = game.blocks[type]?.find(row => row.persistentID === id);
        if (!vanilla || (own && JSON.stringify(own) !== JSON.stringify(vanilla))) throw Error(`波次导出缺少包内编号：${type} ${id}`);
        return id;
    };
    const parts = new Set(resources.flatMap(row => (row.members ?? []).map(member => member.address)));
    return resources
        .filter(row => !parts.has(row.address))
        .map(row => {
            const settings = row.cloneOwner && game.bindings.blocks[row.cloneOwner]?.id;
            if (!settings) throw Error(t('authoringMessages.englisherrors.waveExportMissing'));
            const population = row.populationOwner ? game.bindings.blocks[row.populationOwner]?.id : row.populationId;
            if (!population) throw Error(t('authoringMessages.englisherrors.waveEnemiesMissing'));
            const result: WaveResourceRow = {
                address: row.address,
                level,
                settingsId: exported('SurvivalWaveSettings', settings),
                populationId: exported('SurvivalWavePopulation', population)
            };
            const wave = row.composition;
            if (wave) {
                result.revision = row.revision;
                result.composition = {kind: wave.mode};
                result.members = (row.syntheticMembers ?? (row.members?.length ? row.members : [row])).map(member => ({
                    settingsId: exported('SurvivalWaveSettings', game.bindings.blocks[member.cloneOwner!]!.id),
                    populationId: exported(
                        'SurvivalWavePopulation',
                        member.populationOwner ? game.bindings.blocks[member.populationOwner]!.id : member.populationId
                    )
                }));
            }
            return result;
        });
}
