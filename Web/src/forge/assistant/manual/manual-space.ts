import {fogLook} from '../../map/map-fog-look.ts';
import {nativeObject, nativeObjects, nativeString} from '../../map/map-native-values.ts';
import type {NativeBlock} from '../../map/map-types.ts';
import type {NativeGameData} from '../../map/map-native-types.ts';
import type {ManualTopic} from './manual-types.ts';
import {
    blockOf,
    blocksOf,
    call,
    doorMode,
    fmt,
    idsNote,
    itemName,
    levelCountNote,
    nameOf,
    num,
    quantile,
    rowOf,
    spread,
    table,
    tally,
    vanillaDoors,
    vanillaLevels,
    vanillaZones
} from './manual-data.ts';

const share = (part: number, whole: number): string => (whole ? Math.round((part / whole) * 100) + '%' : '-');

function layout(data: NativeGameData): string {
    const levels = vanillaLevels(data);
    const byTier = ['A', 'B', 'C', 'D', 'E'].map(tier => {
        const own = levels.filter(level => level.tier === tier),
            mains = own.map(level => level.layers[0]!.zones);
        return [
            tier,
            own.length,
            spread(mains.map(zones => zones.length)),
            fmt(
                quantile(
                    mains.map(zones => zones.filter(zone => ['alarm', 'error'].includes(doorMode(data, zone))).length),
                    0.5
                )
            ),
            fmt(
                quantile(
                    mains.map(zones => zones.filter(zone => num(nativeObject(zone.ProgressionPuzzleToEnter)?.PuzzleType) !== 0).length),
                    0.5
                )
            ),
            share(own.filter(level => level.layers.length > 1).length, own.length)
        ];
    });
    const children = (zones: readonly NativeBlock[]) => {
        const counts = new Map<number, number>();
        for (const zone of zones) if (num(zone.LocalIndex)) counts.set(num(zone.BuildFromLocalIndex), (counts.get(num(zone.BuildFromLocalIndex)) ?? 0) + 1);
        return counts;
    };
    const mains = levels.map(level => level.layers[0]!.zones);
    const depth = (zones: readonly NativeBlock[]): number => {
        const parent = new Map(zones.map(zone => [num(zone.LocalIndex), num(zone.BuildFromLocalIndex)]));
        return Math.max(
            0,
            ...zones.map(zone => {
                let at = num(zone.LocalIndex),
                    steps = 0;
                while (at !== 0 && steps < zones.length) {
                    at = parent.get(at) ?? 0;
                    steps++;
                }
                return steps;
            })
        );
    };
    const ends = mains.map(zones => {
        const counts = children(zones);
        return zones.length ? zones.filter(zone => !counts.get(num(zone.LocalIndex))).length : 0;
    });
    const hubs = mains.map(zones => Math.max(0, ...children(zones).values()));
    const cover = vanillaZones(data).flatMap(zone => (nativeObject(zone.CoverageMinMax) ? [nativeObject(zone.CoverageMinMax)!] : []));
    const layerSize = (layer: number) => spread(levels.flatMap(level => level.layers.filter(row => row.layer === layer).map(row => row.zones.length)));
    return `${idsNote} TEMPLATE from map_read catalog/rooms, DOORWAY from exits/ROOM.

A level is rooms joined at doorways. Rooms joined without a security door are one zone; a security or apex door starts the next zone. Doors, keys, enemies, supplies and events all belong to zones, so plan zones first, rooms second.

## What vanilla does

${levelCountNote(data)} Three numbers = lowest / median / highest.

${table(['tier', 'levels', 'zones in the main layer', 'alarm doors', 'locked doors', 'with a side objective'], byTier)}

- Secondary layers have ${layerSize(1)} zones, overload layers ${layerSize(2)}.
- The deepest zone of the main layer is ${spread(mains.map(depth))} doors from the start. Zones that lead nowhere further: ${spread(ends)}; most doors out of one zone: ${spread(hubs)}. So: one way in, a hub that opens into two or three zones, branches that end with a key, a cell or an item, and the goal deep inside.
- Zone size in the vanilla generator (CoverageMinMax, floor area in its own unit): from ${fmt(
        quantile(
            cover.map(row => num(row.x)),
            0.5
        )
    )} to ${fmt(
        quantile(
            cover.map(row => num(row.y)),
            0.5
        )
    )} in the middle case. Here you choose the rooms yourself: one or two ordinary rooms make a normal zone, a small corridor room makes a link, three rooms make a big one.

A good shape: quiet first zone -> hub -> branch with the key -> locked door with an alarm -> rest zone with supplies -> goal -> way back made different (enemies, fog, lights out). Do not put two alarm doors in a row without supplies between them.

## Find a room and attach it

Tags: env: (refinery, mining, storage, dig-site, lab, tech, data-center, floodways, gardens, reactor, portal), shape: (hub, corridor, junction, deadEnd), exits:N, place: (terminal, generator, generator-cluster, hsu, container, bulkhead-controller, ...), role:extraction, size:small.
${call('map_read', {path: 'catalog/rooms', tags: ['env:refinery', 'shape:hub'], limit: 10})}
Which rooms fit a free exit, and through which doorway:
${call('map_read', {path: 'exits/ROOM'})}
${call('map_read', {path: 'fits/ROOM/DOORWAY', limit: 20})}
${call('room_add', {template: 'TEMPLATE', from: {room: 'ROOM', doorway: 'DOORWAY'}, door: 'security', doorway: 'NEW_DOORWAY'})}
door: none or weak = same zone; security or apex = new zone; bulkhead = next objective layer.

- hub: the centre. corridor: links and stealth. deadEnd: the end of a branch. junction: three ways.
- Keep the look of one env per part of the level, change it at a security door.
- One storey up or down: altitude in room_add, or map_read level/rooms shows each room's height.

## Loops and closed openings

Where two rooms already touch at a doorway it is sealed. Open it for a short way back, inside one zone:
${call('room_link', {room: 'ROOM', doorway: 'DOORWAY', choice: 'weak'})}

## Check

${call('map_read', {path: 'problems'})}
${call('view_capture', {angle: 'top'})}
Look at the picture before going on: rooms must not lie on top of each other, and the exit has to be reachable.`;
}

function doors(data: NativeGameData): string {
    const all = vanillaDoors(data),
        lock = new Map(tally(all.map(zone => num(nativeObject(zone.ProgressionPuzzleToEnter)?.PuzzleType)))),
        powered = all.filter(zone => num(nativeObject(zone.ProgressionPuzzleToEnter)?.PuzzleType) === 2),
        cells = powered.map(zone => num(nativeObject(zone.ProgressionPuzzleToEnter)?.PlacementCount)).filter(count => count > 0),
        keyZones = all
            .filter(zone => num(nativeObject(zone.ProgressionPuzzleToEnter)?.PuzzleType) === 1)
            .map(zone => nativeObjects(nativeObject(zone.ProgressionPuzzleToEnter)?.ZonePlacementData).length);
    const balance = rowOf(data, 'ExpeditionBalance', 1),
        weights = ['NoLock', 'MeleeLock', 'HackableLock'].map(name => num(balance['WeakDoorChanceLockWeight' + name])),
        total = weights.reduce((sum, value) => sum + value, 0),
        levels = vanillaLevels(data),
        controllers = levels.map(level => nativeObjects(level.layers[0]!.data.BulkheadDoorControllerPlacements).length).filter(count => count > 0);
    return `${idsNote}

## Kinds of doors

- none: an open passage. weak: a door inside a zone, opened by hand, broken by enemies; it can be locked.
- security: between zones; carries the lock, the scan and most events. Enemies do not come through while it is shut.
- apex: the big gate, works like security. ${all.filter(zone => num(zone.SecurityGateToEnter) === 1).length} vanilla zones have one; keep it for the big moments.
- bulkhead: the first door of the secondary or overload layer.
${call('room_setDoorKind', {room: 'ROOM', kind: 'apex'})}

## Locks

A lock comes before the scan: first the key or cell, then the scan or alarm, then the door opens. ${levelCountNote(data)}

${table(
    ['lock', 'condition', 'vanilla doors', 'opens with'],
    [
        ['none', 'open', lock.get(0) ?? 0, 'the button, or its scan'],
        ['key card', 'key', lock.get(1) ?? 0, 'a coloured key found in another zone'],
        ['power', 'powered', lock.get(2) ?? 0, 'power cells carried to the generator by the door'],
        ['no key', 'sealed', lock.get(3) ?? 0, 'only an event: a terminal command, an objective, a trigger']
    ]
)}

Key: lock the door, then say in which zones the card may lie (vanilla offers ${spread(keyZones)} zones). Read the key id at level/doors (keyId).
${call('door_setCondition', {door: 'DOOR', condition: 'key'})}
${call('key_set', {id: 'KEY', zones: ['ZONE']})}
Or at one exact place:
${call('key_place', {door: 'DOOR', room: 'ROOM'})}
Power (vanilla: ${spread(cells)} cells):
${call('door_setCondition', {door: 'DOOR', condition: 'powered'})}
${call('door_setPower', {door: 'DOOR', cells: 1, zones: ['ZONE']})}
Sealed, and the event that opens it. unlock-door leaves the scan on the door, open-door opens it at once:
${call('door_setCondition', {door: 'DOOR', condition: 'sealed'})}
${call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'unlock-door', targetZone: 'ZONE', message: 'A door has been unlocked'})}
Say on the door what it waits for:
${call('door_set', {door: 'DOOR', lockText: 'terminal'})}

Never put a key, a cell or the unlocking terminal behind the door it opens; map_read problems finds that. The place must be reachable with the doors the team can open by then.

## Bulkheads

The door of a side layer opens at a bulkhead controller with a bulkhead key. ${controllers.length} of ${levels.length} vanilla levels have controllers (${spread(controllers)}). The zone of the controller needs a room with place:bulkhead-controller.
${call('zone_setBulkheadController', {zone: 'ZONE', layer: 'secondary', on: true})}
${call('bulkheadKey_add', {zone: 'ZONE'})}
One key per bulkhead door, in zones reached before the controller is needed.

## Checkpoints and weak locks

A checkpoint door sets the place the team starts again from: ${all.filter(zone => zone.IsCheckpointDoor === true).length} in vanilla, in long levels before the hard part.
${call('door_set', {door: 'DOOR', checkpoint: true})}
Weak doors are drawn: ${['no lock', 'melee lock', 'hack lock'].map((name, index) => `${name} ${share(weights[index]!, total)}`).join(', ')}. For a whole zone (0 none, 1 melee, 2 hack, null = drawn):
${call('zone_setWeakLock', {zone: 'ZONE', lock: 2})}`;
}

function terminals(data: NativeGameData): string {
    const zones = vanillaZones(data),
        placed = zones.map(zone => nativeObjects(zone.TerminalPlacements)),
        all = placed.flat(),
        locked = all.map(terminal => nativeObject(terminal.StartingStateData) ?? {}).filter(state => state.PasswordProtected === true),
        rules = tally(all.flatMap(terminal => nativeObjects(terminal.UniqueCommands).map(command => num(command.SpecialCommandRule))));
    const rule = (id: number) => rules.find(([value]) => value === id)?.[1] ?? 0;
    return `${idsNote} Terminals of a zone are counted from 0.

Every terminal knows LIST, QUERY, PING, LOGS, READ, HELP and COMMANDS. That is how players find things: LIST ZONE_12 names what lies in a zone, PING makes it sound. So a zone the team has to search needs a terminal before it, not only inside.

${levelCountNote(data)} Terminals per zone: ${spread(placed.map(list => list.length))}; ${all.filter(terminal => nativeObjects(terminal.LocalLogFiles).length).length} of ${all.length} have logs, ${all.filter(terminal => nativeObjects(terminal.UniqueCommands).length).length} have a command of their own, ${locked.length} have a password.
${call('terminal_add', {zone: 'ZONE'})}
A terminal stands at a random spot of the zone that can hold one. Pin it when the place matters (PLACEMENT is the id terminal_add returned):
${call('terminal_place', {zone: 'ZONE', placement: 'PLACEMENT', room: 'ROOM', position: [0, 0, 0], yaw: 90})}

## Commands of your own

Up to five per terminal. First the command, then what it does (command = the index the first call returned):
${call('terminalCommand_add', {zone: 'ZONE', terminal: 0, name: 'OPEN_GATE', description: 'Unlocks the storage gate', usage: 'onceThenRemoved', outputs: [{text: 'Unlocking...', kind: 'spinning', seconds: 3}, {text: 'Gate unlocked'}]})}
${call('event_add', {when: 'terminalCommand', zone: 'ZONE', terminal: 0, command: 0, effect: 'unlock-door', targetZone: 'ZONE', delay: 3})}
${call('event_add', {when: 'terminalCommand', zone: 'ZONE', terminal: 0, command: 0, effect: 'reinforcements', waves: ['WAVE'], delay: 6, message: 'Security breach'})}
usage: repeatable (vanilla ${rule(0)}), once (${rule(1)}), onceThenRemoved (${rule(2)}). A repeatable command that starts a wave can be typed again and again.
Any command typed anywhere in the zone (also LIST and the like):
${call('event_add', {when: 'terminalCommandTyped', zone: 'ZONE', effect: 'message', message: 'They heard that'})}

## Logs

Story and hints. Keep lines short; players read them under pressure. Tell the players' next step here when it cannot be seen.
${call('terminalLog_add', {zone: 'ZONE', terminal: 0, name: 'SHIFT_REPORT', content: 'The gate override moved to the lab. Password is on the storage terminal.'})}

## Passwords

fixed = your word, which you must tell somewhere (a log). generated = the game makes it and writes the parts on other terminals; showPartPositions helps to put several parts in order. Vanilla uses ${spread(locked.map(state => num(state.PasswordPartCount)))} parts.
${call('terminal_setLock', {zone: 'ZONE', terminal: 0, mode: 'generated', parts: [[{zone: 'ZONE'}]], showLength: true})}
${call('terminal_setLock', {zone: 'ZONE', terminal: 0, mode: 'fixed', password: 'ECHO7', hint: 'See the shift report'})}
The terminal that holds a part must be reachable without the locked one.

## Terminals as objectives

Task terminal (type 5), uplink (8), corrupted uplink (13), download (12), timed sequence (15). Set them with objective_setType and objective_setForm (topic objectives), not with terminalCommand_add. The rounds of an uplink or a timed sequence, once the objective has that type:
${call('map_read', {path: 'objectiveRounds'})}
${call('objective_setRound', {layer: 0, round: 0, seconds: 120, confirmSeconds: 15})}

## Alarm switched off at a terminal

An error alarm door can name a terminal that stops it: topic alarms.`;
}

const lightNames = ['General', 'Special', 'Emergency', 'Independent', 'Door', 'Sign', 'Important door'];
function lights(data: NativeGameData): string {
    const levels = vanillaLevels(data),
        fogs = levels.flatMap(level => {
            const block = blockOf(data, 'FogSettings', num(nativeObject(level.expedition.Expedition)?.FogSettings));
            return block ? [block] : [];
        });
    const lightRows = tally(
            vanillaZones(data)
                .map(zone => num(zone.LightSettings))
                .filter(id => id > 0)
        ).slice(0, 14),
        toxic = fogs.filter(block => num(block.Infection) > 0);
    const strength = ['none', 'very thin', 'thin', 'medium', 'thick'],
        layered = ['', 'light', 'dense', 'very dense'];
    const picked = tally(fogs.map(block => block.persistentID))
        .slice(0, 40)
        .map(([id]) => blockOf(data, 'FogSettings', id)!);
    const sample = [...picked.filter(block => num(block.Infection) > 0).slice(0, 4), ...picked.filter(block => num(block.Infection) <= 0).slice(0, 6)];
    const fogRows = sample.map(block => {
        const look = fogLook(block);
        return [
            block.persistentID,
            nameOf(block),
            strength[look.strength]!,
            look.layer ? `${layered[look.layer.strength]} ${look.layer.side === 'down' ? 'below' : 'above'} ${fmt(look.layer.height, 1)} m` : 'even',
            look.toxic ? fmt(look.infection * 100, 1) + '% per s' : ''
        ];
    });
    const changes = blocksOf(data, 'WardenObjective').filter(block => num(block.FogTransitionDataOnGotoWin) > 0).length;
    const thick = [...picked].sort((a, b) => num(b.DensityHeightMaxBoost) - num(a.DensityHeightMaxBoost))[0];
    return `${idsNote}

## Lights

Each zone takes a LightSettings preset; it colours and dims the lamps the rooms have. The names say what you get. Most used in vanilla zones: ${lightRows.map(([id, count]) => `${id} ${nameOf(blockOf(data, 'LightSettings', id))} (${count})`).join(', ')}.
${call('zone_setLight', {zone: 'ZONE', preset: lightRows[0]?.[0] ?? 0})}
Lights off in one zone, or for the whole level at the start:
${call('zone_setLight', {zone: 'ZONE', dark: true})}
${call('level_setStartup', {light: 'off'})}
Tune class by class. Classes: ${lightNames.map((name, index) => `${index} ${name}`).join(', ')}. Chance = chance that a lamp is on, ChanceBroken = chance that it flickers, IntensityMul = brightness. rows replaces the whole list, so read it back at level/zones/N/light and send it all:
${call('zone_setLight', {zone: 'ZONE', tune: true, rows: [{Category: 0, On: true, Chance: 0.6, ChanceBroken: 0.1, Weight: 1, IntensityMul: 0.7, Color: {r: 1, g: 0.5, b: 0.3, a: 0}}]})}
The level's ambient light in one zone (independent of lamps):
${call('zone_setGlobalLight', {zone: 'ZONE', brightness: 0.4, color: '#88aaff'})}
Change the mood between parts of the level: a colour per area helps players find their way; dark suits stealth, red suits an alarm. Pitch black needs glow sticks or flashlights near by.

## Fog

One fog for the whole level (or dimension). FogDensity is the fog everywhere; on top lies a dense layer: DensityHeightAltitude is its height in metres, DensityHeightRange how softly it ends (a negative range turns it over: dense above), DensityHeightMaxBoost how thick it is. Heights count from the start room's floor, so rooms below the altitude stand in fog and rooms above are clear.

${table(['id', 'name', 'everywhere', 'layer', 'infection'], fogRows)}

${toxic.length} of ${fogs.length} vanilla levels start in infectious fog. Infection caps health; disinfection packs and stations take it away. With toxic fog give both, and a dry way for most of the level.
${call('level_setStartup', {fog: toxic[0]?.persistentID ?? 0})}
Your own numbers (start fog): map_fields query "FogSettings." lists them.
${call('native_setNumber', {setting: 'FogSettings.DensityHeightAltitude', value: -2})}
${call('native_setNumber', {setting: 'FogSettings.DensityHeightMaxBoost', value: 0.05})}
Change it during play; transition is the time to blend in seconds. Slow rising fog (minutes) is pressure, a fast one is a shock:
${call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'fog', fog: thick?.persistentID ?? 0, transition: 120, message: 'The fog is rising'})}
On the way out: ${changes} vanilla objectives change the fog then; use when "win".

Against fog: the Fog Repeller (${itemName(data, 117)}, item 117) clears a bubble for a while where it is thrown; the turbine (item 133, ${itemName(data, 133)}) is carried and clears around its carrier; stations clean infection.
${call('zone_setRandomItem', {zone: 'ZONE', item: 117, amount: 1, total: 2})}
${call('item_add', {room: 'ROOM', item: 133})}
${call('zone_setEnvironment', {zone: 'ZONE', stations: ['start']})}

## Dimensions

Another place the team warps to, with its own sky, light and fog. Build one, say how players get in and out:
${call('dimension_add', {name: 'Desert', space: 'site'})}
${call('dimension_setWeather', {dimension: 'DIMENSION', sky: 'dusk', sandstorm: 'light'})}
${call('dimension_addJourney', {dimension: 'DIMENSION', entry: {kind: 'terminal', zone: 'ZONE', command: 'OPEN_PORTAL'}, mode: 'timed', seconds: 60})}`;
}

function resources(data: NativeGameData): string {
    const player = rowOf(data, 'Player', blocksOf(data, 'Player')[0]?.persistentID),
        balance = rowOf(data, 'ExpeditionBalance', 1),
        zones = vanillaZones(data);
    const kinds = [
        ['Health', 'MediPack', 102],
        ['WeaponAmmo', 'Ammo Pack', 101],
        ['ToolAmmo', 'Tool Refill Pack', 127],
        ['Disinfection', 'Disinfection Pack', 132]
    ] as const;
    const usePart = 0.2,
        uses = 1 / usePart;
    const rows = kinds.map(([kind, name, item]) => {
        const perZone = num(balance[kind + 'PerZone']),
            multis = zones.map(zone => num(zone[kind + 'Multi'])),
            median = quantile(multis, 0.5);
        return [
            `${name} (${item})`,
            `${kind}Multi`,
            fmt(perZone),
            fmt(quantile(multis, 0.1)),
            fmt(median),
            fmt(quantile(multis, 0.9)),
            fmt(median * perZone * uses, 1),
            fmt(perZone * uses, 1)
        ];
    });
    const ammo = [
        ['main', 'Standard'],
        ['special', 'Special'],
        ['tool', 'Class']
    ].map(([label, key]) => [
        label!,
        num(player['Ammo' + key + 'Initial']),
        num(player['Ammo' + key + 'MaxCap']),
        fmt(num(player['Ammo' + key + 'MaxCap']) * usePart)
    ]);
    const spawns = tally(zones.map(zone => num(zone.ConsumableDistributionInZone)).filter(id => id > 0));
    const draws = spawns.slice(0, 4).map(([id, count]) => {
        const block = rowOf(data, 'ConsumableDistribution', id),
            list = nativeObjects(block.SpawnData),
            total = list.reduce((sum, row) => sum + num(row.Weight), 0);
        return [
            id,
            nameOf(block),
            count,
            num(block.SpawnsPerZone),
            [...list]
                .sort((a, b) => num(b.Weight) - num(a.Weight))
                .slice(0, 5)
                .map(row => `${itemName(data, num(row.ItemID))} ${share(num(row.Weight), total)}`)
                .join(', ')
        ];
    });
    return `${idsNote}

## Packs per zone

Each zone gets multiplier x the level's amount per zone, split into packs that lie in boxes and lockers. 1 full pack = ${fmt(uses)} uses. ${levelCountNote(data)}

${table(['pack', 'zone setting', 'amount per zone at 1', 'low (10%)', 'median', 'high (90%)', 'uses at the median', 'uses at 1'], rows)}

Uses are shared by the whole team. ${share(zones.filter(zone => !num(zone.HealthMulti) && !num(zone.WeaponAmmoMulti) && !num(zone.ToolAmmoMulti)).length, zones.length)} of the vanilla zones give nothing at all.
${call('native_setNumber', {setting: 'LevelLayout.Zones.WeaponAmmoMulti', zone: 'ZONE', value: 0.6})}
${call('native_setNumber', {setting: 'LevelLayout.Zones.HealthMulti', zone: 'ZONE', value: 0.4})}
Or say it in uses (packs 101, 102, 127, 132):
${call('zone_setRandomItem', {zone: 'ZONE', item: 101, amount: 4})}
One pack at an exact place, half full:
${call('item_add', {room: 'ROOM', item: 102, amount: 0.5})}
A zone needs containers for random packs: rooms with place:container, or container_add.

## Ammo budget

Per player; one use of an ammo pack fills main and special together, a tool pack only the tool.

${table(['ammo', 'at the start', 'most carried', 'one use gives'], ammo)}

Health ${num(player.health)}; it comes back by itself only up to ${share(num(player.healthRegenRelMax), 1)}. Rules of thumb: a big fight or an alarm door costs each player one or two ammo uses; put ammo before it, health after it. Tool ammo runs sentries, mines and foam: give it before a place to be defended.

## Read the balance page

${call('map_read', {path: 'balance'})}
cheap = the team uses the weapons that waste least, costly = the ones that waste most. For each: verdict (ok, tight, short), requiredAccuracy (the share of bullets that must hit), firstShort (the first zone where ammo runs out), zones with packs and pools (start, supply, demand, end). notCounted lists alarms and endless waves with an estimate only: they are not in the verdict, so leave a reserve for them.
It assumes how the team plays; say so when you know better:
${call('balance_set', {accuracy: 0.6, meleeShare: 0.3, sentryShare: 0.15, players: 4})}
Short: more ammo in the zone before firstShort, fewer big enemies, or a weaker wave. Far too much left: take supplies away, not enemies in.

## Consumables and tools

Drawn from a list per zone (ConsumableDistributionInZone): so many draws, each item by its weight. Most used lists:

${table(['id', 'name', 'zones', 'draws', 'items'], draws)}

${call('native_setOption', {setting: 'LevelLayout.Zones.ConsumableDistributionInZone', zone: 'ZONE', value: spawns[0]?.[0] ?? 0})}
Add one item to a zone's own draw (amount = weight, total = draws):
${call('zone_setRandomItem', {zone: 'ZONE', item: 115, amount: 3, total: 4})}
Give what the level asks for: lock melters with many locks, fog repellers with fog, glow sticks in the dark, foam and mines before a defence.`;
}

export const layoutTopic: ManualTopic = {
    id: 'layout',
    title: 'Layout and pace',
    summary: 'How big vanilla levels are, zones and rooms, hubs, branches, loops, finding and attaching rooms.',
    text: layout
};
export const spaceTopics: readonly ManualTopic[] = [
    {
        id: 'doors-keys',
        title: 'Doors, keys, power and bulkheads',
        summary: 'Kinds of doors, key cards, power cells, doors only events open, bulkhead controllers, checkpoints, weak locks.',
        text: doors
    },
    {id: 'terminals', title: 'Terminals', summary: 'Own commands with effects, logs, passwords, terminal objectives.', text: terminals},
    {
        id: 'lights-fog',
        title: 'Lights, fog and dimensions',
        summary: 'Light presets and classes, fog height and density, infectious fog, repellers, warp dimensions.',
        text: lights
    },
    {
        id: 'resources',
        title: 'Supplies and ammo',
        summary: 'How multipliers become packs, the ammo budget, consumables, reading the balance page.',
        text: resources
    }
];
