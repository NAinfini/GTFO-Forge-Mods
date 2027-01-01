/** The paths `map_read` lists in its help: one table, read by the help text and by the reader (`features/map/state/map-reader.ts`), so a listed path is a readable path.
 *  `level/<list>` is a list of the open level and reads as empty when the level has none yet; `catalog/<name>` is a catalog the reader builds. */
export const mapReadPaths = [
    ['level', 'the open level; use depth'],
    [
        'rundown',
        'the rundown settings: description, text language, story, tier unlocks, package and menu info, player values, loadout and equipment works, tiers, and each level with its unlock, whether it is exported'
    ],
    [
        'level/rooms',
        'each room with id, map name, template, zone, altitude, plan position (at), size, the connection it is entered through, free exits, areas, counts of its enemies and items, author tags and derived roles (start, zone-entry, hub, dead-end, extraction, extraction-route, high, low, loop-end, has-terminal, has-generator, has-keycard, has-mission-device, fixed-enemies); level/rooms/<n>/<field> reads the stored room'
    ],
    [
        'level/zones',
        'each zone with number, layer, depth, parent, its door (kind, badges key/cells/sealed/alarm/scan/blood), enemy range, contents, author tags and roles (spawn, leaf, main-route, bypassed, unreachable); level/zones/<n>/<field> reads the stored zone (nativeFields, light, doorBuild)'
    ],
    ['level/doors'],
    ['level/pickups', 'key cards: id, name, candidate zones'],
    ['graph', 'the level structure as the 2D graph draws it: zones with rooms and inner doors, zone doors with badges, loops'],
    [
        'room/<room id>',
        'one room of the level: template, facts (shape, exits, door sizes, environment, region, size, placements, built-in parts, role, measured floor), fact tags, note, the areas wave_set and extraction_setArea take, exits, and whether it can hold the extraction'
    ],
    ['exits/<room id>', 'free exits of a room and the doors each can take'],
    [
        'connections/<room id>',
        "the connection prefabs room_setConnectionStyle takes for the door a room is entered through: opening, description, pinned, Automatic's pick"
    ],
    [
        'fits/<room id>[/<doorway id>]',
        'which room templates attach to a free exit, through which of their doorways, per door kind; with a doorway, its rooms page by page'
    ],
    [
        'floor/<room id>',
        "free floor points of a room as [x,y,z], 2 m apart, nearest the room centre first: positions to place enemies, items and devices on (read from the room's floor geometry, not the game's navigation mesh)"
    ],
    [
        'slots/<room id>',
        "the room's own placement slots, the spots the game puts things on: id, category (what goes there), position [x,y,z] in the room and yaw; item_move, model_set and the other placement tools take them"
    ],
    [
        'catalog/rooms',
        "the player's saved rooms with source mine, then the room templates that can be added, each with its facts (shape, exits, door sizes, environment, size, area count, placements, role, measured floor), fact tags (env:, shape:, exits:N, door:, region:, place:, role:, has:ladder, size:) and note; filter with tags"
    ],
    ['catalog/entries', 'start rooms'],
    ['catalog/enemies', "the player's enemy works with source mine, then the vanilla enemy families"],
    ['catalog/items', 'pickups item_add can place: id, name, kind, uses'],
    ['problems', 'what the check panel lists for the open level: severity, text, where'],
    [
        'balance',
        'the ammo estimate of the balance page, per zone and for the level: verdict (ok, tight, short), demand and supply of each ammo pool, packs, enemies, where it first runs short, how many more packs would fix it. cheap = the weapons that spend least, costly = the ones that spend most, worst = costly with the largest number of enemies; assumptions are what balance_set changes. Takes some seconds'
    ],
    ['recycledLevels', 'levels of this rundown the player deleted and can get back: level_restore takes their trash id'],
    ['catalog/models', 'room-part model ids'],
    ['catalog/modelSources', 'library and saved models: model_place, model_set and interaction_add take them as source'],
    ['catalog/behaviors', 'the level behavior library and where each is mounted: behavior_mount, behavior_unmount, behavior_remove'],
    ['catalog/templates', 'official behavior templates behavior_create takes: id, name, values'],
    ['level/variables', 'the level variables behavior_bindVariable takes'],
    [
        'catalog/mechanisms',
        'mechanisms that can be placed, with their slots, values, messages and the row kinds and extras of a mechanism with rows: mechanism_place; read catalog/mechanisms/<id> for all of one'
    ],
    [
        'catalog/objects',
        'the objects of the level a slot or row takes: category and id; then rooms, zones and waves, each with author tags and derived roles the query matches'
    ],
    [
        'events',
        'every effect of the level that runs when something happens: its id (event, what event_set and event_remove take), when and where it runs, the effect and its settings'
    ],
    [
        'catalog/events',
        'what event_add takes: effects (each with the settings it uses and needs, and the room objects vanilla names with it), settings (what each means), timings (each with what it needs), terminalCommands, achievements, sources; read one list, e.g. catalog/events/effects'
    ],
    [
        'objectiveRounds',
        'the waves of a reactor startup, the rounds of an uplink and of a timed terminal sequence, with the values reactorWave_set and objective_setRound change'
    ],
    ['catalog/dialogues', 'character lines an event plays: id, name'],
    ['catalog/ownSounds', "the player's own sounds an event plays (setting audio): id, name"],
    ['level/features', 'the placed mechanisms'],
    ['catalog/waves', 'the waves of this level a mechanism value can take: id and revision'],
    [
        'level/waves',
        'the wave list: wave_set, wave_remove and event_add take these ids; each with mode, endless, how it spawns, where it is used (hosts) and unused'
    ],
    ['catalog/interactions', 'looks for interaction_add and placed models that can become one'],
    ['catalog/containers'],
    ['catalog/devices', 'task devices and the role keys missionDevice_add takes'],
    ['catalog/scans', 'scan presets for scan_add'],
    ['catalog/sentries', 'guns for sentry_add: vanilla ids as gear, the own sentry tools of the player as tool'],
    ['catalog/images', 'uploaded pictures for imageBoard_add and model_set image'],
    ['catalog/equipment', "the player's equipment works by key and kind (consumable, sentry, gear): rundown_setLoadout and item_setSource take them"],
    [
        'scans',
        "scans placed in the level; scan is the scan's own data block, whose steps are the list setting ChainedPuzzle.ChainedPuzzle that native_listAdd / native_listSet / native_listRemove change with that block"
    ],
    ['level/scanCoverage', 'what the scans changed with scan_setCoverage cover, row by row'],
    ['level/placedModels'],
    ['level/triggerZones'],
    ['level/interactionPoints'],
    ['level/systemObjects', 'sentries, dumbwaiters, supply rules, elevator cargo'],
    ['level/placedModelRules', 'random model rules'],
    ['level/roomLinks', 'doorway pairs turned into loops']
] as const satisfies readonly (readonly [string] | readonly [string, string])[];

type MapReadPath = (typeof mapReadPaths)[number][0];
/** Every `catalog/<name>` the help lists: the reader must build each (its catalog table is keyed by this). */
export type MapCatalogName = Extract<MapReadPath, `catalog/${string}`> extends `catalog/${infer Name}` ? Name : never;
/** The lists of the open level the help lists; a level that has none yet answers an empty list, not NOT_FOUND. */
export const mapReadLevelLists: readonly string[] = mapReadPaths
    .map(row => row[0] as string)
    .filter(path => path.startsWith('level/'))
    .map(path => path.slice('level/'.length));

/** The path list of the `map_read` help. */
export const mapReadPathsHelp = mapReadPaths.map(([path, about]: readonly [string, string?]) => (about ? `${path} (${about})` : path)).join(', ');
