import {readJson, type CommandResult} from '../../../forge/lib/page-commands.ts';
import {errorMessage} from '../../../forge/json.ts';
import {templateCopy} from '../../../forge/template-library.ts';
import {mechanismResourceMany, mechanismValueDefault} from '../../../forge/mechanism-library.ts';
import {mechanismCatalog} from '../mechanism-catalog.ts';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {placedModelPrototypes} from '../../../forge/map/map-placed-model.ts';
import {roleZones, taskDeviceKinds, taskRoles, taskRolesAt} from '../../../forge/map/map-task-roles.ts';
import {fixedScanPlacements} from '../../../forge/map/map-scan-placement.ts';
import {mountDefinition, mountHostName} from '../../../forge/map/map-mounts.ts';
import {behaviorDisplayName} from '../../../forge/behavior-name.ts';
import {scanTypeLabel} from '../../../forge/map/map-scan-names.ts';
import {rundownTiers} from '../../../forge/map/map-rundown.ts';
import {rundownPackageInfo} from '../../../forge/map/rundown-package.ts';
import {carryItemUsed, mapCarryItemId} from '../../../forge/map/map-carry-items.ts';
import {equipmentReferenceKey} from '../../../forge/rundown-equipment-reference.ts';
import {mapReadLevelLists, type MapCatalogName} from '../../../forge/map/commands/map-read-paths.ts';
import {roomFactTags, roomFacts, type RoomFacts} from '../../../forge/map/map-room-labels.ts';
import type {MapState} from './map-state.ts';
import {matchCatalog, type CatalogEntry, type CatalogTagNames} from '../../../forge/lib/catalog-entry.ts';
import type {SiteCatalogKind} from '../../../forge/assistant/site-assistant-tools.ts';
import {assistantContentCatalog} from '../../../shared/editor/assistant/assistant-host.ts';

const ok = <T>(value: T): CommandResult<T> => ({ok: true, value, warnings: []});
type ReadOptions = {depth?: number; offset?: number; limit?: number; query?: string; tags?: string[]};
/** The map catalogs whose rows the content catalog also lists, by its kind (the row id is the entry id). */
const catalogKinds: Partial<Record<MapCatalogName, SiteCatalogKind>> = {
    enemies: 'enemies',
    items: 'items',
    scans: 'scans',
    sentries: 'sentries',
    containers: 'containers',
    devices: 'devices',
    models: 'looks',
    interactions: 'looks',
    templates: 'templates',
    mechanisms: 'mechanisms',
    modelSources: 'models'
};
/** catalog/enemies lists families (enemy_addZoneRule's family): one entry per family from the content catalog's enemies, with the tags of all of them. */
function enemyFamilyEntries(entries: readonly CatalogEntry[], names: CatalogTagNames | undefined): Map<string, CatalogEntry> {
    const families = new Map<string, CatalogEntry>();
    for (const entry of entries) {
        const family = String(entry.facts?.family ?? ''),
            known = families.get(family);
        if (known) known.tags = [...new Set([...known.tags, ...entry.tags])];
        else
            families.set(family, {
                kind: 'enemies',
                id: family,
                name: names?.get('family:' + family) ?? entry.name,
                ...(entry.summary ? {summary: entry.summary} : {}),
                tags: [...entry.tags]
            });
    }
    return families;
}

/** How the open work is read by path: the read tool (`map_read`) of `window.forge.run`. `window.forge.read` reads the stored file instead. */
export function createMapReader(state: MapState) {
    const root = () => {
        const rundown = state.doc.rundown,
            project = state.doc.project;
        return {
            rundown: rundown
                ? {
                      name: rundown.name,
                      description: rundown.description ?? '',
                      defaultTextLanguage: rundown.defaultTextLanguage ?? '',
                      story: rundown.story ?? {},
                      tierUnlock: rundown.tierUnlock ?? {},
                      package: rundownPackageInfo(rundown),
                      player: rundown.player ?? {},
                      loadout: rundown.loadout,
                      works: (rundown.weapons ?? []).map(equipmentReferenceKey),
                      tiers: rundownTiers(rundown),
                      carryItems: (rundown.carryItems ?? []).map(item => ({
                          ...item,
                          item: mapCarryItemId(item),
                          used: carryItemUsed(rundown, item.id)
                      })),
                      levels: rundown.expeditions.map(entry => ({
                          id: entry.id,
                          name: entry.project.name,
                          tier: entry.project.native?.tier ?? null,
                          unlock: entry.unlock ?? {when: 'open'},
                          exported: entry.exportEnabled !== false
                      }))
                  }
                : null,
            // The lists the help names read as empty before the level has one (the stored file leaves them out).
            level: project && {...Object.fromEntries(mapReadLevelLists.map(name => [name, []])), ...project},
            levels: Object.fromEntries((rundown?.expeditions ?? []).map(entry => [entry.id, entry.project]))
        };
    };
    /** The player's saved rooms (source mine) first, then the original templates: the ids room.add and level.add take. Each row carries the room's
     *  facts in short (`roomFacts`: shape, exits, door sizes, environment, size, areas, role, what the build measured on its floor), its fact tags
     *  and its hand-written note; room/<room id> and the tags filter read the same facts. */
    const rooms = async (entry: boolean) => {
        const templates = state.doc.nativeTemplates;
        const [{entryTemplates}, {roomExpansionCandidate}, {loadRoomMarkerPrototypes}, {roomFactSheet}] = await Promise.all([
            import('../../../forge/map/commands/map-rundown-commands.ts'),
            import('../../../forge/room/room-door-match.ts'),
            import('../../../forge/room/room-marker-prototypes.ts'),
            import('../../../forge/map/map-catalog.ts')
        ]);
        const vanilla = entry ? entryTemplates(templates) : templates.filter(roomExpansionCandidate),
            [placements, sheet] = await Promise.all([loadRoomMarkerPrototypes(), roomFactSheet.load(state.signal)]);
        return [
            ...(await state.savedRooms()).map(row => ({id: row.id, name: row.name, ...factRow(roomFacts(row.template)), source: 'mine'})),
            ...vanilla.map(row => ({
                id: row.id,
                name: row.name,
                kind: row.kind,
                sourcePrefab: row.sourcePrefab ?? null,
                ...factRow(roomFacts(row, (row.sourcePrefab && placements.get(row.sourcePrefab)?.categories) || [], undefined, sheet.get(row.id))),
                source: 'vanilla'
            }))
        ];
    };
    /** A catalog row's facts: the short form (area count, not the list), the fact tags and the note. */
    const factRow = (full: RoomFacts) => {
        const {areas, note, ...facts} = full;
        return {facts: {...facts, areas: Math.max(1, areas.length)}, tags: roomFactTags(full), ...(note ? {note} : {})};
    };
    /** The player's enemy works (source mine, by the id the enemy workshop and enemy.useWork use) first, then the vanilla families (enemy.addZoneRule's family). */
    const enemies = async () => {
        const {readEnemyWorks} = await import('../../enemy-editor/enemy-map-library.ts');
        return [
            ...(await readEnemyWorks(state.signal)).works.map(work => ({id: work.key, name: work.draft.name, source: 'mine'})),
            ...state.doc.catalog.filter(model => model.group === 'enemies').map(model => ({id: model.familyId, name: model.name, source: 'vanilla'}))
        ];
    };
    /** Vanilla pickups that item.add places, by the name the placement panel shows. */
    const items = async () => {
        const [{loadSpawnData}, {fixedItemCatalog, fixedItemName, fixedItemUsesText}] = await Promise.all([
            import('./map-panel-data.ts'),
            import('../../../forge/map/map-fixed-placement.ts')
        ]);
        return fixedItemCatalog((await loadSpawnData(state)).Item?.Blocks).map(row => ({
            id: row.itemId,
            name: fixedItemName(row),
            kind: row.category,
            uses: fixedItemUsesText(row.amount)
        }));
    };
    /** Placeable models and what looks can carry an interaction point: ids the placement commands take. */
    const models = () => placedModelPrototypes.map(row => ({id: row.id, name: t('mapInspector.placedModel.prototype.' + row.id)}));
    const interactions = () => ({
        looks: models(),
        models: (state.doc.project?.placedModels ?? [])
            .filter(model => !state.doc.project!.interactionPoints?.some(point => point.appearance?.placedModelId === model.id))
            .map(model => ({id: model.id, name: model.name, room: model.roomId}))
    });
    const containers = () => [
        {id: 'box', name: t('mapPlacement.container.box')},
        {id: 'locker', name: t('mapPlacement.container.locker')}
    ];
    /** Task devices and the roles each can take; a role's zones say which zone the room must be in. */
    const devices = () => {
        const project = state.doc.project;
        if (!project) return [];
        return taskDeviceKinds.map(device => {
            const independent =
                device === 'generator'
                    ? project.zones.flatMap(zone => {
                          const room = project.rooms.find(row => row.zoneId === zone.id);
                          return room ? taskRolesAt(project, device, room.id).filter(role => role.createPlacement) : [];
                      })
                    : [];
            return {
                device,
                name: t('mapProject.fixed_object_label_' + device.replace('-', '_')),
                roles: [...taskRoles(project, device), ...independent].map(role => ({
                    key: role.key,
                    title: role.title,
                    group: role.group,
                    zones: roleZones(project, role),
                    placedInRoom: role.placedRoomId
                }))
            };
        });
    };
    const images = () => (state.doc.project?.images ?? []).map(image => ({id: image.reference.id, name: image.name, width: image.width, height: image.height}));
    const scanPresets = async () => {
        const {loadSpawnData} = await import('./map-panel-data.ts');
        return ((await loadSpawnData(state)).ChainedPuzzle?.Blocks ?? []).map(row => ({
            id: row.persistentID,
            name: scanTypeLabel(String(row.name ?? row.persistentID))
        }));
    };
    /** Vanilla guns by equipment id, and the player's own sentry tools by key: what sentry.add takes as gear or tool. */
    const sentries = async () => {
        const gear = await state.commandEnv().sentryGear();
        return {vanilla: gear.vanilla.map(row => ({id: row.id, name: row.name})), mine: gear.mine.map(row => ({id: row.key, name: row.name}))};
    };
    /** The player's equipment works (weapons, tools, consumables, sentries): what rundown_setLoadout and item_setSource take by key. */
    const equipment = async () =>
        (await state.commandEnv().equipmentWorks()).map(row => ({
            id: row.key,
            name: row.item.name,
            kind: row.kind,
            ...(row.item.error ? {why: row.item.error} : {})
        }));
    /** Models from the model library and the player's saved models: what model.place takes as source. */
    const modelSources = async () =>
        (await state.commandEnv().modelChoices()).map(row => ({
            id: row.id,
            name: row.name,
            kind: row.kind,
            canPlace: row.canPlace,
            ...(row.why ? {why: row.why} : {})
        }));
    /** The level's behavior library with the objects each is mounted on: what behavior.mount, behavior.mountValue and behavior.unmount
     *  take, with each behavior's value ids and the values each attachment gives itself. */
    const behaviors = async () => {
        const project = state.doc.project;
        if (!project?.behaviors) return [];
        const {behaviorInputLabel} = await import('../../logic/template-catalog.ts');
        return project.behaviors.references.map(reference => {
            const document = mountDefinition(project, reference.id)?.document;
            return {
                id: reference.id,
                name: document ? behaviorDisplayName(document) : reference.id,
                values: (document?.inputs ?? []).map(input => ({id: input.id, name: behaviorInputLabel(input)})),
                mounts: (project.mounts ?? [])
                    .filter(mount => mount.behavior === reference.id)
                    .map(mount => {
                        const host = (project.levelObjects ?? []).find(row => row.id === mount.host);
                        return {
                            id: mount.id,
                            category: host?.category,
                            target: host?.target,
                            host: host ? mountHostName(host) : mount.host,
                            ...(mount.inputs ? {values: mount.inputs} : {})
                        };
                    })
            };
        });
    };
    /** The official templates the template picker lists: the id and value ids behavior.create takes. */
    const templates = async () => {
        const {pickableTemplates} = await import('../../logic/template-catalog.ts');
        return pickableTemplates().map(row => ({
            id: row.id,
            name: templateCopy(row.label),
            values: row.parameters.map(value => ({id: value.id, name: templateCopy(value.label), ...(value.value === undefined ? {} : {default: value.value})}))
        }));
    };
    /** The mechanisms that can be placed, with the slots, values and messages mechanism.place takes. */
    const mechanisms = () =>
        mechanismCatalog().mechanisms.map(row => ({
            id: row.id,
            name: templateCopy(row.label),
            description: templateCopy(row.description),
            slots: row.slots.map(slot => ({
                id: slot.id,
                name: templateCopy(slot.label),
                accepts: slot.accepts,
                many: !!slot.many,
                ...(slot.optional ? {optional: true} : {}),
                ...(slot.order ? {ordered: true} : {})
            })),
            values: row.values.map(value => {
                const initial = mechanismValueDefault(mechanismCatalog(), row, value);
                return {
                    id: value.id,
                    name: templateCopy(value.label),
                    kind: value.resource
                        ? value.resource
                        : value.choices
                          ? 'choice'
                          : typeof initial === 'number'
                            ? 'number'
                            : typeof initial === 'boolean'
                              ? 'flag'
                              : 'text',
                    ...(value.choices ? {choices: value.choices.map(choice => ({id: choice.id, name: templateCopy(choice.label)}))} : {}),
                    ...(value.optional ? {optional: true} : {}),
                    ...(mechanismResourceMany(value.resource) ? {many: true} : {}),
                    ...(value.unit ? {unit: 'seconds'} : {}),
                    ...(initial === undefined ? {} : {default: initial})
                };
            }),
            messages: row.messages.filter(message => message.scope === 'choice').map(message => ({id: message.id, name: templateCopy(message.label)})),
            ...(row.rows
                ? {
                      rows: {
                          name: templateCopy(row.rows.label),
                          ordered: row.rows.index !== undefined,
                          kinds: row.rows.kinds.map(kind => ({
                              id: kind.id,
                              name: templateCopy(kind.label),
                              accepts: kind.accepts,
                              values: kind.values.map(value => ({id: value.id, name: templateCopy(value.label)}))
                          })),
                          extras: row.rows.extras.map(extra => ({
                              id: extra.id,
                              name: templateCopy(extra.label),
                              ...(extra.accepts ? {accepts: extra.accepts} : {kind: 'text'})
                          }))
                      }
                  }
                : {})
        }));
    /** Objects of the open level a mechanism slot or row takes: the category and id (target) mechanism_place wants, with the name the form shows.
     *  Then the rooms, zones and waves (category room, zone, wave), so a query also finds them; every row carries the author tags and the roles
     *  the level projection derives (`projectionSearchRows`), which the query matches too. */
    const objects = async () => {
        const project = state.doc.project;
        if (!project) return [];
        const [{mapObjectChoices}, {levelProjection, projectionSearchRows}] = await Promise.all([
            import('../../../forge/map/map-object-choices.ts'),
            import('../assistant/map-level-projection.ts')
        ]);
        const projection = await levelProjection(state),
            searched = projection ? projectionSearchRows(projection) : [];
        const known = new Map(searched.map(row => [row.category + ':' + row.id, row]));
        const choices = mapObjectChoices(project).map(row => {
            const extra = known.get(row.category + ':' + row.objectId);
            known.delete(row.category + ':' + row.objectId);
            return {
                category: row.category,
                id: row.objectId,
                name: row.name ?? extra?.name ?? row.objectId,
                zone: row.zone,
                ...(extra ? {tags: extra.tags, roles: extra.roles} : {})
            };
        });
        return [...choices, ...known.values()];
    };
    /** The waves of this level: the id and revision a wave value of a mechanism takes. */
    const waves = async () => {
        const {loadWaveResourceCatalog} = await import('../../logic/resource-data.ts');
        return (await loadWaveResourceCatalog(state.doc.project, state.signal)).entries
            .filter(row => !row.unreadable)
            .map(row => ({id: row.id, revision: row.revision, name: row.name}));
    };
    const placedScans = async () => {
        const {loadSpawnData} = await import('./map-panel-data.ts');
        const project = state.doc.project;
        return project
            ? fixedScanPlacements(project, await loadSpawnData(state)).map(row => ({
                  id: row.id,
                  room: row.roomId,
                  zone: row.zoneId,
                  position: row.position,
                  scan: row.scan
              }))
            : [];
    };
    /** The native data of the open level as the event commands see it: the project with the game data its panels loaded. */
    const nativeLevel = async () => {
        const project = state.doc.project;
        if (!project?.native) return null;
        const [{createNativeEditingView}, data] = await Promise.all([import('../../../forge/map/map-native-authoring.ts'), state.commandEnv().gameData()]);
        return {project, data, game: createNativeEditingView(project, data)};
    };
    const events = async () => {
        const level = await nativeLevel();
        if (!level) return null;
        return (await import('../../../forge/map/commands/map-event-effects.ts')).eventCatalog(level.game, level.data);
    };
    const levelEvents = async () => {
        const level = await nativeLevel();
        if (!level) return [];
        return (await import('../../../forge/map/commands/map-event-commands.ts')).readLevelEvents(level.project, level.data, state.commandEnv());
    };
    const objectiveRounds = async () => {
        const level = await nativeLevel();
        if (!level) return [];
        return (await import('../../../forge/map/commands/map-objective-round-commands.ts')).readObjectiveRounds(level.project, level.game, level.data);
    };
    const dialogues = async () => {
        const level = await nativeLevel();
        if (!level) return [];
        const {nativeAudioCatalog} = await import('../../../forge/map/map-native-audio.ts');
        return nativeAudioCatalog(level.data, level.game).dialogues.map(row => ({id: row.id, name: row.name, ...(row.caption ? {caption: row.caption} : {})}));
    };
    const ownSounds = async () =>
        (await (await import('../../../shared/storage/audio-library.ts')).listAudioLibrary()).clips.map(clip => ({id: clip.reference.id, name: clip.name}));
    const catalogs: Record<MapCatalogName, () => unknown> = {
        rooms: () => rooms(false),
        entries: () => rooms(true),
        enemies,
        items,
        models,
        interactions,
        containers,
        devices,
        images,
        scans: scanPresets,
        sentries,
        equipment,
        modelSources,
        behaviors,
        templates,
        mechanisms,
        objects,
        waves,
        events,
        dialogues,
        ownSounds
    };
    /** A catalog read with the content catalog's words: rows of a kind the content catalog also lists carry its summary and tags, and
     *  `query` / `tags` filter by the same rule as site_catalog (`matchCatalog`: both names, aliases, summary, tag names). A catalog that
     *  is an object of lists (interactions, sentries) filters each list. */
    const searchedCatalog = async (name: MapCatalogName, rows: unknown, options: ReadOptions): Promise<unknown> => {
        const kind = catalogKinds[name];
        let byId = new Map<string, CatalogEntry>(),
            tagNames: CatalogTagNames | undefined;
        if (kind)
            try {
                const content = await assistantContentCatalog(kind, state.signal);
                byId = new Map(content.entries.map(entry => [entry.id, entry]));
                tagNames = content.tagNames;
            } catch (error) {
                console.info('map-read-catalog-words-skipped', name, error);
            }
        const language = getLanguage(),
            families = name === 'enemies' ? enemyFamilyEntries([...byId.values()], tagNames) : null;
        const entryOf = (row: Record<string, unknown>): CatalogEntry => {
            const id = String(row.id ?? row.device ?? ''),
                source = typeof row.source === 'string' ? ['source:' + row.source] : [];
            // A row that carries its own tags, derived roles, note or category (rooms, zones, objects) is searched by them too.
            const own = [...source, ...[row.tags, row.roles].flatMap(list => (Array.isArray(list) ? list.filter(tag => typeof tag === 'string') : []))],
                note = [row.note, row.category].filter((text): text is string => typeof text === 'string' && !!text);
            const known = (row.source === 'mine' ? undefined : families?.get(id)) ?? (families ? undefined : byId.get(id));
            if (known) return {...known, tags: [...new Set([...known.tags, ...own])]};
            const shown = String(row.name ?? id);
            return {kind: name, id, name: {zh: shown, en: shown}, tags: [...new Set(own)], ...(note.length ? {aliases: note} : {})};
        };
        const search = (list: readonly Record<string, unknown>[]) =>
            matchCatalog(list, entryOf, {text: options.query, tags: options.tags}, tagNames).map(row => {
                const entry = entryOf(row);
                return {
                    ...row,
                    ...(entry.summary ? {summary: language.startsWith('zh') ? entry.summary.zh : entry.summary.en} : {}),
                    ...(entry.tags.length ? {tags: entry.tags} : {})
                };
            });
        if (Array.isArray(rows)) return search(rows as Record<string, unknown>[]);
        if (rows && typeof rows === 'object')
            return Object.fromEntries(
                Object.entries(rows).map(([key, value]) => [key, Array.isArray(value) ? search(value as Record<string, unknown>[]) : value])
            );
        return rows;
    };
    /** What the check panel lists for the open level (the same rows, without the export-time wave and equipment passes), blockers first. */
    const problems = async () => {
        const project = state.doc.project,
            rundown = state.doc.rundown;
        if (!project || !rundown) return [];
        const [{mapProblemRows, mapProblemsFromRows}, {mapCarryItemIds}, {rundownLevelProject}, {getLanguage}] = await Promise.all([
            import('../review/map-problems.ts'),
            import('../../../forge/map/map-carry-items.ts'),
            import('../../../forge/map/map-rundown.ts'),
            import('../../../shared/i18n/i18n.ts')
        ]);
        const level = rundownLevelProject(rundown, {project}),
            templates = state.doc.nativeTemplates;
        const rows = mapProblemRows(
            level,
            templates,
            getLanguage(),
            rundown.roomLibrary,
            undefined,
            undefined,
            undefined,
            undefined,
            mapCarryItemIds(rundown.carryItems)
        );
        const rank = {blocker: 0, warning: 1, info: 2} as const;
        return mapProblemsFromRows(level, rows, templates)
            .sort((left, right) => rank[left.severity] - rank[right.severity])
            .map(row => ({severity: row.severity, text: row.message, ...(row.where ? {where: row.where} : {})}));
    };
    /** The level holding a room: the current level first, then the whole rundown. */
    const levelWithRoom = (roomId: string) =>
        state.doc.project?.rooms.some(row => row.id === roomId)
            ? state.doc.project
            : state.doc.rundown?.expeditions.find(entry => entry.project.rooms.some(row => row.id === roomId))?.project;
    const roomMissing = (roomId: string, path: string): CommandResult<never> => ({
        ok: false,
        error: {code: 'NOT_FOUND', message: 'Room ' + roomId + ' not found', path}
    });
    const roomFailure = (message: string, path: string): CommandResult<never> => ({ok: false, error: {code: 'FAILED', message, path}});
    /** Which vanilla rooms fit a room's free exits (one exit with `doorwayId`), through which of their doorways, per door kind. The judgement
     *  is the one room.add and the room picker use (`attachDoorwayChoices` on the same candidate profile), so a listed pair attaches.
     *  `query` keeps the rooms whose name or id holds every word. */
    const fits = async (roomId: string, doorwayId: string | undefined, options: ReadOptions) => {
        const query = options.query;
        const project = levelWithRoom(roomId),
            path = ['fits', roomId, ...(doorwayId ? [doorwayId] : [])].join('/');
        if (!project) return roomMissing(roomId, path);
        const [layout, {roomDoorProfile, roomExpansionCandidate}] = await Promise.all([
            import('../../../forge/map/map-room-layout.ts'),
            import('../../../forge/room/room-door-match.ts')
        ]);
        const profileOf = state.doc.roomProfile,
            grid = layout.withResolvedPlacements(project, profileOf),
            room = grid.rooms.find(row => row.id === roomId);
        if (!room) return roomMissing(roomId, path);
        const exits = layout.roomExitStates(grid, room, profileOf).exits.filter(row => !doorwayId || row.exit.doorway.id === doorwayId);
        if (doorwayId && !exits.length) return {ok: false, error: {code: 'NOT_FOUND', message: 'Doorway ' + doorwayId + ' not found', path}} as const;
        const words = (query ?? '').toLowerCase().split(/\s+/).filter(Boolean),
            templates = state.doc.nativeTemplates.filter(
                template => roomExpansionCandidate(template) && words.every(word => (template.name + ' ' + template.id).toLowerCase().includes(word))
            );
        const rows = exits.map(row => {
            const from = {roomId, doorwayId: row.exit.doorway.id};
            const options = layout.exitDoorOptions(grid, from, profileOf),
                kinds = options.filter(option => option.available && option.kind !== 'bulkhead').map(option => option.kind);
            // A doorway nothing can attach to says why (pressed against another room, already linked, door kinds unavailable).
            if (!kinds.length)
                return {
                    doorway: from.doorwayId,
                    side: row.exit.side,
                    reason: t(options[0]!.reason as never),
                    ...(row.state !== 'free' ? {room: row.roomId} : {}),
                    rooms: []
                };
            const rooms = templates.flatMap(template => {
                const candidate = layout.attachCandidateProfile(grid, from, roomDoorProfile(template), 0, profileOf);
                // Most rooms already fail on the doorway pair itself; only those that fit are asked again per door kind.
                if (!layout.exitFits(grid, [room], candidate, profileOf, from.doorwayId).fits.length) return [];
                const doors = kinds.flatMap(kind => {
                    const doorways = layout.attachDoorwayChoices(grid, {...from, kind}, candidate, profileOf).doorways;
                    return doorways.length ? [[kind, doorways] as const] : [];
                });
                return doors.length ? [{template: template.id, name: template.name, doorways: Object.fromEntries(doors)}] : [];
            });
            return {doorway: from.doorwayId, side: row.exit.side, rooms};
        });
        // fits/<room> is the overview (each exit with how many rooms fit); fits/<room>/<doorway> pages through that exit's rooms.
        return doorwayId ? readJson(rows[0]!.rooms, '', {depth: 3, ...options}) : readJson(rows, '', {depth: 1, ...options});
    };
    /** The exits of a room: the doorway ids, which are free, which door kinds a free one accepts, and for a doorway meeting another room's
     *  doorway whether it is sealed or joined into a loop (`meets`). The current level is searched first, then the whole rundown. */
    const exits = async (roomId: string) => {
        const project = levelWithRoom(roomId);
        const missing = () => roomMissing(roomId, 'exits/' + roomId);
        if (!project) return missing();
        const [{exitDoorOptions, withResolvedPlacements}, {roomExitLinkStates}] = await Promise.all([
            import('../../../forge/map/map-room-layout.ts'),
            import('../../../forge/map/map-room-links.ts')
        ]);
        const grid = withResolvedPlacements(project, state.doc.roomProfile),
            room = grid.rooms.find(row => row.id === roomId);
        if (!room) return missing();
        return ok(
            roomExitLinkStates(project, grid, room, state.doc.roomProfile).exits.map(row => ({
                doorway: row.exit.doorway.id,
                side: row.exit.side,
                state: row.state,
                // linked: the room on the other side; covered: the room pressed against the doorway; misaligned: the room it should meet.
                ...(row.state !== 'free' ? {room: row.roomId} : {}),
                // A doorway meeting another room's doorway: sealed by default, or joined into a loop (open or weak door) once the author chose it.
                ...(row.link ? {meets: {room: row.link.roomId, doorway: row.link.doorwayId, choice: row.link.choice}} : {}),
                doors:
                    row.state === 'free'
                        ? exitDoorOptions(grid, {roomId, doorwayId: row.exit.doorway.id}, state.doc.roomProfile)
                              .filter(option => option.available)
                              .map(option => option.kind)
                        : []
            }))
        );
    };
    /** Free floor points of a room, 2 m apart, nearest the room centre first, from the floor the editor reads for placement (render geometry,
     *  not the game's navigation mesh: a pick to place on, which the map view then shows). */
    const floor = async (roomId: string, options: ReadOptions) => {
        const room = levelWithRoom(roomId)?.rooms.find(row => row.id === roomId);
        if (!room) return roomMissing(roomId, 'floor/' + roomId);
        const [{roomPlacementGround}, {freeFloorPoints}] = await Promise.all([
            import('../place/map-ground-picker.tsx'),
            import('../../../forge/map/map-placement-ground.ts')
        ]);
        let ground;
        try {
            ground = await roomPlacementGround(state, room);
        } catch (error) {
            return roomFailure('The floor of this room could not be read: ' + errorMessage(error), 'floor/' + roomId);
        }
        return readJson(freeFloorPoints(ground, undefined, 2), '', {depth: 2, ...options});
    };
    const slots = async (roomId: string, options: ReadOptions) => {
        const project = levelWithRoom(roomId),
            room = project?.rooms.find(row => row.id === roomId);
        if (!project || !room) return roomMissing(roomId, 'slots/' + roomId);
        const [{ensureNativeRoomSlots}, {mapRoomSlots}] = await Promise.all([import('../map-slot-loader.ts'), import('../../../forge/map/map-room-slots.ts')]);
        await ensureNativeRoomSlots({...project, rooms: [room]}, state.doc.nativeTemplates);
        const rows = mapRoomSlots(project, room, state.doc.rundown?.roomLibrary);
        if (!rows) return roomFailure('The placement slots of this room cannot be read', 'slots/' + roomId);
        return readJson(
            rows.map(({roomId: _room, ...row}) => row),
            '',
            {depth: 3, ...options}
        );
    };
    const balance = async () => {
        const {rundown, expeditionId} = state.doc;
        if (!rundown || !expeditionId) return null;
        try {
            return await (await import('../review/map-balance-run.ts')).levelBalance(rundown, expeditionId, await state.commandEnv().gameData(), state.signal);
        } catch (error) {
            console.warn('map-read-balance-failed', error);
            const cause = error instanceof Error && error.cause !== undefined ? ' (' + errorMessage(error.cause) + ')' : '';
            throw Error(errorMessage(error) + cause, {cause: error});
        }
    };
    const recycledLevels = async () =>
        (await (await import('../library/map-level-recycle.ts')).levelRecycleSource(state).listTrash()).map(row => ({
            trash: row.trashId,
            level: row.id,
            name: row.name,
            deletedAt: row.deletedAt
        }));
    /** One room of a level read for a reader without eyes: its template, the facts of the room (`roomFacts` with this room's own door profile and
     *  areas) as facts and tags, the hand-written note, the areas wave_set and extraction_setArea take, its exits and whether it can hold the extraction. */
    const room = async (roomId: string) => {
        const path = 'room/' + roomId,
            project = levelWithRoom(roomId),
            room = project?.rooms.find(row => row.id === roomId);
        if (!project || !room) return roomMissing(roomId, path);
        const [{loadRoomMarkerPrototypes}, {templateTitle}, {authoredWaveAreas}, extraction, {placementRoomFacts}, {roomTitle}, {roomFactSheet}] =
            await Promise.all([
                import('../../../forge/room/room-marker-prototypes.ts'),
                import('../../../forge/map/map-room-labels.ts'),
                import('../../../forge/map/map-wave-spawn.ts'),
                import('../../../forge/map/map-extraction.ts'),
                import('../../../forge/map/map-validation-placement.ts'),
                import('../../../forge/map/map-room-title.ts'),
                import('../../../forge/map/map-catalog.ts')
            ]);
        const templates = state.doc.nativeTemplates,
            template = room.sourcePrefab ? templates.find(row => row.sourcePrefab === room.sourcePrefab && !row.sourceArea) : undefined;
        const placements = template?.sourcePrefab ? ((await loadRoomMarkerPrototypes()).get(template.sourcePrefab)?.categories ?? []) : [],
            measured = template ? (await roomFactSheet.load(state.signal)).get(template.id) : undefined;
        const facts = {
            ...roomFacts(
                template ?? {id: room.id, name: room.name, kind: 'room', room: {id: room.id, name: room.name, size: room.size}},
                placements,
                state.doc.roomProfile(room),
                measured
            ),
            areas: [...authoredWaveAreas({...project, roomLibrary: state.doc.rundown?.roomLibrary ?? project.roomLibrary}, roomId)]
        };
        const {note, ...rest} = facts;
        const doorways = await exits(roomId);
        return ok({
            id: room.id,
            name: roomTitle(project, room, templates),
            template: template ? {id: template.id, name: templateTitle(template)} : room.reference ? {id: room.reference.id, name: room.name} : null,
            // Geometry the room build did not measure (an authored room, or a floor it could not read) is said so, never filled in.
            facts: {...rest, geometry: rest.geometry ?? 'not measured' + (measured?.unmeasured ? ': ' + measured.unmeasured : '')},
            tags: roomFactTags(facts),
            ...(note ? {note} : {}),
            authorTags: room.tags ?? [],
            areas: facts.areas,
            exits: doorways.ok
                ? doorways.value.map(row => ({doorway: row.doorway, side: row.side, state: row.state, ...(row.doors.length ? {doors: row.doors} : {})}))
                : doorways.error.message,
            extraction: {
                vanillaExit: extraction.nativeExitRooms(project).some(row => row.id === room.id),
                point: extraction.extractionRoomLocatable(placementRoomFacts(project), roomId)
            }
        });
    };
    /** `graph`, `level/rooms`, `level/zones` and `level/waves` read the level projection (`map-level-projection.ts`); a path inside one row of
     *  rooms or zones (`level/rooms/<n>/items`) reads the stored level, where every field is. */
    const projected = async (parts: readonly string[], path: string, options: ReadOptions): Promise<CommandResult<unknown> | null> => {
        const which = parts[0] === 'graph' ? 'graph' : parts[0] === 'level' && parts.length === 2 ? parts[1] : null;
        if (!which || !['graph', 'rooms', 'zones', 'waves'].includes(which)) return null;
        const {levelProjection, graphRead, waveRows} = await import('../assistant/map-level-projection.ts');
        const projection = await levelProjection(state);
        if (!projection) return {ok: false, error: {code: 'NO_DOCUMENT', message: 'No level is open', path}};
        const value =
            which === 'graph' ? graphRead(projection) : which === 'rooms' ? projection.rooms : which === 'zones' ? projection.zones : waveRows(projection);
        return readJson(which === 'graph' ? {graph: value} : {level: {[which]: value}}, path, {depth: 4, ...options});
    };
    /** `path` is `rundown`, `level`, `levels/<id>`, or one of the paths `map-read-paths.ts` lists in the help (`catalog/<name>`, `scans`, `problems`, `exits/<room id>`,
     *  `room/<room id>`, `graph`, `fits/<room id>[/<doorway id>]`), then any path inside those. */
    const read = async (path: string, options: ReadOptions): Promise<CommandResult<unknown>> => {
        await state.prepareEditor();
        const parts = path.split('/').filter(Boolean);
        if (parts[0] === 'exits') return parts[1] ? exits(parts[1]) : {ok: false, error: {code: 'BAD_ARGS', message: 'exits/<roomId>', path}};
        if (parts[0] === 'connections') {
            const project = levelWithRoom(parts[1] ?? ''),
                value = project && (await import('../../../forge/map/map-connection-style.ts')).connectionStyleRead(project, parts[1]!, state.doc.roomProfile);
            return value ? readJson(value, '', {depth: 3, ...options}) : roomMissing(parts[1] ?? '', path);
        }
        if (parts[0] === 'floor') return parts[1] ? floor(parts[1], options) : {ok: false, error: {code: 'BAD_ARGS', message: 'floor/<roomId>', path}};
        if (parts[0] === 'slots') return parts[1] ? slots(parts[1], options) : {ok: false, error: {code: 'BAD_ARGS', message: 'slots/<roomId>', path}};
        if (parts[0] === 'room') return parts[1] ? room(parts[1]) : {ok: false, error: {code: 'BAD_ARGS', message: 'room/<roomId>', path}};
        const fromProjection = await projected(parts, path, options);
        if (fromProjection) return fromProjection;
        if (parts[0] === 'fits')
            return parts[1] ? fits(parts[1], parts[2], options) : {ok: false, error: {code: 'BAD_ARGS', message: 'fits/<roomId>[/<doorwayId>]', path}};
        const catalog = parts[0] === 'catalog' && parts[1] ? catalogs[parts[1] as MapCatalogName] : undefined;
        if (catalog)
            return readJson({catalog: {[parts[1]!]: await searchedCatalog(parts[1] as MapCatalogName, await catalog(), options)}}, path, {
                depth: 4,
                ...options
            });
        if (parts[0] === 'scans') return readJson({scans: await placedScans()}, path, options);
        if (parts[0] === 'events') return readJson({events: await levelEvents()}, path, {depth: 4, ...options});
        if (parts[0] === 'objectiveRounds') return readJson({objectiveRounds: await objectiveRounds()}, path, {depth: 5, ...options});
        if (parts[0] === 'balance') return readJson({balance: await balance()}, path, {depth: 5, ...options});
        if (parts[0] === 'recycledLevels') return readJson({recycledLevels: await recycledLevels()}, path, {depth: 3, ...options});
        if (parts[0] === 'problems') return readJson({problems: await problems()}, path, options);
        return readJson(root(), path, options);
    };
    return {read, exits};
}
