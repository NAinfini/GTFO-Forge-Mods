import type {ManualExample} from './manual-types.ts';

// Three small finished works, built from nothing call by call. The browser test runs every step on the real page, so what stands here works
// as written. An id comes from a step before it; a number written out is a vanilla one, and its step says which read lists it.

/** The rooms of the level. Doorway ids are the template id plus "-portal-<n>"; exits/<room id> and fits/<room id>/<doorway id> list them. */
const room = {
    start: 'native-refinery-elevator-02',
    hub: 'native-geo-781c5e0ff6791690',
    deadEnd: 'native-geo-ab6cdab1f259cf9d',
    bend: 'native-geo-f38a7915b91f7183',
    dropOff: 'native-geo-e4f7601c26daba5e',
    junction: 'native-geo-33fc1c334867bb24'
} as const;
const door = (template: keyof typeof room, number: number) => `${room[template]}-portal-${number}`;

const level: ManualExample = {
    id: 'level',
    title: 'A small level: alarm door, key door, carry a crate home',
    summary:
        'Seven rooms in three zones round one hub: an alarm door guards the key card, the key door guards a cargo crate, opening it cuts the lights and calls a wave, and the crate goes back to the elevator.',
    steps: [
        {
            why: 'Start a Rundown with one empty level. It opens with the start elevator room already placed.',
            command: 'forge.createWork',
            args: {workshop: 'map', start: '$blank', name: 'Forge Example'}
        },
        {
            why: 'Read the rooms: the only one is the start elevator. Its id is where the level grows from.',
            command: 'map_read',
            args: {path: 'level/rooms'},
            keep: {start: 'items/0/id', zone1: 'items/0/zone/id'}
        },
        {
            why: 'See which doorways of the start room are free and which doors each takes.',
            command: 'map_read',
            args: {path: 'exits/$start'},
            keep: {startExit: '0/doorway'}
        },
        {
            why: 'Look for a hub: a room with four exits lets the level branch instead of running in a line. Stay in one environment (env:refinery, the start room has it) so the level looks like one place.',
            command: 'map_read',
            args: {path: 'catalog/rooms', tags: ['env:refinery', 'shape:hub'], limit: 60}
        },
        {
            why: `Put the hub on the start room's exit with no door, still in zone 1. Several of its doorways fit, so the call names one (the refusal without it lists them).`,
            command: 'room_add',
            args: {template: room.hub, from: {room: '$start', doorway: '$startExit'}, door: 'none', doorway: door('hub', 1)},
            keep: {hub: 'roomId'}
        },
        {
            why: 'Read the exits of the hub: which side each doorway points to. Three are free: right, left and forward.',
            command: 'map_read',
            args: {path: 'exits/$hub'},
            keep: {hubRight: '1/doorway', hubLeft: '2/doorway', hubForward: '3/doorway'}
        },
        {
            why: 'A side room behind a weak door: an optional dead end of zone 1 that pays for looking around. Template from catalog/rooms with tags shape:deadEnd; it has one doorway, so none has to be named.',
            command: 'room_add',
            args: {template: room.deadEnd, from: {room: '$hub', doorway: '$hubRight'}, door: 'weak'},
            keep: {sideRoom: 'roomId'}
        },
        {
            why: 'A security door opens a new zone. Zone 2 goes left of the hub; this door will get the alarm.',
            command: 'room_add',
            args: {template: room.bend, from: {room: '$hub', doorway: '$hubLeft'}, door: 'security', doorway: door('bend', 1), doorName: 'Alarm door'},
            keep: {zone2Room: 'roomId', zone2: 'zoneId', alarmDoor: 'doorId'}
        },
        {
            why: 'The second room of zone 2, through a weak door (weak doors stay inside the zone). The key card can lie here, so the team has to clear the whole zone.',
            command: 'room_add',
            args: {template: room.dropOff, from: {room: '$zone2Room', doorway: door('bend', 3)}, door: 'weak'},
            keep: {keyRoom: 'roomId'}
        },
        {
            why: 'Zone 3 goes forward from the hub, so the team walks back through the hub with the key: the same room is crossed twice, as vanilla levels do.',
            command: 'room_add',
            args: {template: room.junction, from: {room: '$hub', doorway: '$hubForward'}, door: 'security', doorway: door('junction', 1), doorName: 'Key door'},
            keep: {zone3Room: 'roomId', zone3: 'zoneId', keyDoor: 'doorId'}
        },
        {
            why: 'The last room of zone 3, a dead end: the crate and its guard go here.',
            command: 'room_add',
            args: {template: room.deadEnd, from: {room: '$zone3Room', doorway: door('junction', 2)}, door: 'weak'},
            keep: {crateRoom: 'roomId'}
        },
        {
            why: 'Look at the plan from above: seven rooms that join, a branch on each side of the hub, no straight line.',
            command: 'view_capture',
            args: {angle: 'top'}
        },
        {
            why: 'A picture switches the canvas to 3D. Go back to the 2D plan while editing: 3D redraws the whole level after every edit.',
            command: 'view_set',
            args: {control: 'layout', value: '2d'}
        },
        {
            why: 'List the scans a door can ask for. A name with "Alarm" calls waves until the circles are done; the number after x is how many rounds.',
            command: 'map_fields',
            args: {query: 'LevelLayout.Zones.ChainedPuzzleToEnter'}
        },
        {
            why: 'Give the door into zone 2 the two-round alarm (126, "Single x2 - Alarm" in the list just read). The setting belongs to the zone the door leads to.',
            command: 'native_setOption',
            args: {setting: 'LevelLayout.Zones.ChainedPuzzleToEnter', zone: '$zone2', value: 126}
        },
        {
            why: 'Lock the door into zone 3 with a key card. This makes the card too and returns its id.',
            command: 'door_setCondition',
            args: {door: '$keyDoor', condition: 'key'},
            keep: {key: 'keyId'}
        },
        {
            why: 'Let the card spawn in zone 2, behind the alarm. Never in the zone it opens: the level could not be finished.',
            command: 'key_set',
            args: {id: '$key', zones: ['$zone2'], name: 'Storage key'}
        },
        {
            why: 'A few sleepers in zone 1, so the way back is not empty. A zone rule is random: the game picks the spots.',
            command: 'enemy_addZoneRule',
            args: {zone: '$zone1', family: 'striker', count: 4}
        },
        {
            why: 'Zone 2 is the main fight against sleepers. Family ids come from map_read catalog/enemies.',
            command: 'enemy_addZoneRule',
            args: {zone: '$zone2', family: 'striker', count: 10}
        },
        {
            why: 'Mix in some shooters: two kinds of enemy ask for two ways to clear a room.',
            command: 'enemy_addZoneRule',
            args: {zone: '$zone2', family: 'shooter', count: 4}
        },
        {
            why: 'Fewer in zone 3: the wave comes on top of them.',
            command: 'enemy_addZoneRule',
            args: {zone: '$zone3', family: 'striker', count: 6}
        },
        {
            why: 'One fixed Big Striker guards the crate room. Without position it stands on a free spot of the floor.',
            command: 'enemy_place',
            args: {room: '$crateRoom', family: 'big-striker'},
            keep: {guard: 'id'}
        },
        {
            why: 'Look up the enemies a wave can send: the entries named "Wave" are the ones vanilla waves use. Their id is the number the roster takes.',
            command: 'site_catalog',
            args: {kind: 'enemies', text: 'wave', tags: ['spawn:wave'], limit: 20}
        },
        {
            why: 'A wave of an exact list: 8 Strikers (13) and 2 Shooters (11), both from the list just read.',
            command: 'wave_add',
            args: {
                name: 'Storage ambush',
                mode: 'exact',
                roster: [
                    {enemy: 13, count: 8},
                    {enemy: 11, count: 2}
                ]
            },
            keep: {ambush: 'id'}
        },
        {
            why: 'When the key door opens, all lights go out and a line says so. The time of an effect is a door, a scan, a command or an objective; catalog/events lists them.',
            command: 'event_add',
            args: {when: 'openDoor', zone: '$zone3', effect: 'lights-off', message: 'Power failure. Something is moving.'}
        },
        {
            why: 'Three seconds later the wave comes, from two areas away so nobody sees it appear.',
            command: 'event_add',
            args: {when: 'openDoor', zone: '$zone3', effect: 'reinforcements', waves: ['$ambush'], delay: 3, areaDistance: 2, alarm: false}
        },
        {
            why: 'See the objective types by name and number.',
            command: 'map_fields',
            args: {query: 'WardenObjective.Type', layer: 0}
        },
        {
            why: 'Main objective: retrieve items (6). The game marks them and counts them in the extraction scan.',
            command: 'objective_setType',
            args: {layer: 0, type: 6}
        },
        {
            why: 'Look up what can be carried home.',
            command: 'map_read',
            args: {path: 'catalog/items', query: 'cargo crate'}
        },
        {
            why: 'One High Security Cargo Crate (154 in catalog/items). Carrying it takes both hands, so the way back matters.',
            command: 'objective_setForm',
            args: {layer: 0, retrieve: {items: [154]}}
        },
        {
            why: 'The crate spawns at the far end of zone 3: one list of zones for each item of the objective.',
            command: 'objective_setPlacements',
            args: {layer: 0, groups: [[{zone: '$zone3', where: 'end'}]]}
        },
        {
            why: 'Extract at the start elevator. The team carries the crate back through the hub.',
            command: 'extraction_useElevator',
            args: {}
        },
        {
            why: 'Send the same kind of pressure on the way out: this wave comes once the crate is picked up and the team heads home.',
            command: 'objective_setWaves',
            args: {layer: 0, phase: 'exit', waves: ['$ambush'], distance: 2, message: 'They know you have it.'}
        },
        {
            why: 'Supplies of zone 1. Ammo (101) is the total uses spread over the zone; 5 uses are one full pack.',
            command: 'zone_setRandomItem',
            args: {zone: '$zone1', item: 101, amount: 5}
        },
        {why: 'Medipacks (102) for zone 1.', command: 'zone_setRandomItem', args: {zone: '$zone1', item: 102, amount: 4}},
        {
            why: 'More ammo in zone 2: the alarm costs the most.',
            command: 'zone_setRandomItem',
            args: {zone: '$zone2', item: 101, amount: 8}
        },
        {why: 'Tool refills (127) for zone 2, for the turrets used at the alarm.', command: 'zone_setRandomItem', args: {zone: '$zone2', item: 127, amount: 5}},
        {why: 'Ammo for zone 3 and the way home.', command: 'zone_setRandomItem', args: {zone: '$zone3', item: 101, amount: 6}},
        {why: 'Medipacks for zone 3.', command: 'zone_setRandomItem', args: {zone: '$zone3', item: 102, amount: 4}},
        {
            why: 'The reward of the side room: a full ammo pack that always lies there. Without position it lies on a free spot of the floor.',
            command: 'item_add',
            args: {room: '$sideRoom', item: 101},
            keep: {reward: 'id'}
        },
        {
            why: 'A terminal in zone 1, so the team can look up where the key and the crate are (LIST, QUERY, PING).',
            command: 'terminal_add',
            args: {zone: '$zone1'},
            keep: {terminal: 'index'}
        },
        {
            why: 'A log on it tells the story and warns of the ambush.',
            command: 'terminalLog_add',
            args: {
                zone: '$zone1',
                terminal: '$terminal',
                name: 'SHIFT-LOG',
                content: 'The storage door shares its breaker with the lights. Open it and the whole block goes dark. Keep the generator crew away from it.'
            }
        },
        {
            why: 'List the vanilla light sets by name and number.',
            command: 'map_fields',
            args: {query: 'LevelLayout.Zones.LightSettings'}
        },
        {
            why: 'One colour per zone tells players where they are. Zone 1 is warm: Monochrome_Orange (18).',
            command: 'zone_setLight',
            args: {zone: '$zone1', preset: 18}
        },
        {why: 'Zone 2 is cold: Monochrome_iceblue (36).', command: 'zone_setLight', args: {zone: '$zone2', preset: 36}},
        {why: 'Zone 3 is the danger: Monochrome_Red (20).', command: 'zone_setLight', args: {zone: '$zone3', preset: 20}},
        {
            why: 'A thin haze over the whole level gives the flashlights a beam. Vanilla densities are tiny, around 0.0005; much more blinds the team.',
            command: 'native_setNumber',
            args: {setting: 'FogSettings.FogDensity', value: 0.0006}
        },
        {why: 'Tint the haze to match the rust of the refinery.', command: 'native_setColor', args: {setting: 'Environment.Fog.color', value: '#8a6a55'}},
        {why: 'Name the level: it stands on the rundown screen.', command: 'level_rename', args: {name: 'Cold Storage'}},
        {
            why: 'The briefing says what to do and where to go, in two sentences.',
            command: 'level_setBriefing',
            args: {
                field: 'ExpeditionDescription',
                text: 'A cargo crate was left behind in the refinery storage. Find the key past the alarm door, take the crate and carry it back to the elevator.'
            }
        },
        {
            why: 'Look at the guard in its room: it has to stand on the floor and not in a wall.',
            command: 'view_capture',
            args: {objects: ['$guard'], angle: 'corner'}
        },
        {
            why: 'Look at the ammo pack in the side room the same way.',
            command: 'view_capture',
            args: {objects: ['$reward'], angle: 'corner'}
        },
        {why: 'Stand in the hub at eye height, where a player comes in.', command: 'view_set', args: {control: 'insideRoom', value: '$hub'}},
        {why: 'See what the player sees.', command: 'view_capture', args: {angle: 'current'}},
        {why: 'Back to the plan.', command: 'view_set', args: {control: 'layout', value: '2d'}},
        {
            why: 'Ask whether the ammo is enough. "short" names the zone where it runs out: raise its zone_setRandomItem amount.',
            command: 'map_read',
            args: {path: 'balance', depth: 3}
        },
        {why: 'Read the problems. blocking must be 0; every problem names the tool that settles it in fix.', command: 'forge.check', args: {}},
        {
            why: 'Check it the way the export does. blocking must be empty and waiting null; then export_package {mode: "reload"} installs it into the game.',
            command: 'export_check',
            args: {mode: 'reload'}
        }
    ]
};

const weapon: ManualExample = {
    id: 'weapon',
    title: 'A rifle that sets its target on fire',
    summary: 'A vanilla rifle with slower, harder shots, other parts, a rust finish with a glowing magazine, and damage over time after a hit.',
    steps: [
        {why: 'List the vanilla weapons to start from; each row has the id start takes.', command: 'forge.createWork', args: {workshop: 'equipment'}},
        {
            why: "Start from the Malatack LX (main:12), an automatic rifle. Firing, hits, ammo and network play stay the game's own.",
            command: 'forge.createWork',
            args: {workshop: 'equipment', start: 'main:12', name: 'Cinder Rifle'}
        },
        {
            why: 'Read the numbers of the gun: id, value now, and the range the vanilla guns use.',
            command: 'equipment_fields',
            args: {section: 'stats'}
        },
        {why: 'See what the gun does now, as a base to compare with: damage per second and hits to kill.', command: 'equipment_performance', args: {limit: 3}},
        {why: 'Harder shots: 2.19 becomes 3.6 per bullet.', command: 'equipment_setNumber', args: {field: 'stat:Damage', value: 3.6}},
        {
            why: 'Slower fire pays for it: 0.14 s between shots, about 430 a minute. Change damage and rate together, or the gun is only better.',
            command: 'equipment_setNumber',
            args: {field: 'stat:ShotDelay', value: 0.14}
        },
        {why: 'A smaller magazine: 24 rounds.', command: 'equipment_setNumber', args: {field: 'stat:DefaultClipSize', value: 24}},
        {
            why: 'Each shot also costs more of the ammo reserve, so the total damage of a full pack stays near that of the vanilla rifle.',
            command: 'equipment_setNumber',
            args: {field: 'stat:CostOfBullet', value: 2.3}
        },
        {
            why: 'A sight for longer range needs little recoil: 0.85 of the original.',
            command: 'equipment_setNumber',
            args: {field: 'stat:RecoilScale', value: 0.85}
        },
        {
            why: 'The description on the loadout screen says what is special about the gun.',
            command: 'equipment_setText',
            args: {field: 'description', text: 'Slow, heavy rounds that keep burning after the hit.'}
        },
        {why: 'List the barrels that fit.', command: 'equipment_parts', args: {target: 'front', query: 'precision'}},
        {
            why: 'The long barrel of a precision rifle (front:19 in the list just read).',
            command: 'equipment_setPart',
            args: {target: 'front', part: 'front:19'}
        },
        {why: 'List the stocks that fit.', command: 'equipment_parts', args: {target: 'stock', query: 'precision'}},
        {why: 'The stock that goes with it (stock:12).', command: 'equipment_setPart', args: {target: 'stock', part: 'stock:12'}},
        {
            why: 'List the magazines.',
            command: 'equipment_parts',
            args: {target: 'mag'}
        },
        {
            why: 'The box magazine 762 number 3 (mag:3). A part changes only the look here: the capacity stays the number set above.',
            command: 'equipment_setPart',
            args: {target: 'mag', part: 'mag:3'}
        },
        {
            why: 'A rust colour on barrel and stock. Colours are red, green, blue from 0 to 1; the receiver keeps its metal, so the gun does not look dipped in paint.',
            command: 'equipment_setLook',
            args: {targets: ['front', 'stock'], tint: [0.62, 0.3, 0.16]}
        },
        {
            why: 'The magazine glows like embers: it shows what the gun does.',
            command: 'equipment_setLook',
            args: {targets: ['mag'], tint: [0.4, 0.12, 0.05], glow: [1, 0.3, 0.05], glowBrightness: 0.35}
        },
        {
            why: 'Look for a ready behavior that burns. Each row says whether it fits this item and which values it takes.',
            command: 'equipment_behaviors',
            args: {from: 'template', query: 'damage over time'},
            keep: {burn: 'items/0/id'}
        },
        {
            why: 'Hang it on the gun with its own numbers: 4 pulses of 1.2 damage. Values are JSON text; tick_interval counts ticks, 30 to the second, so 20 is two thirds of a second.',
            command: 'equipment_mountBehavior',
            args: {from: 'template', id: '$burn', values: {tick_interval: '20', tick_count: '4', tick_damage: '1.2'}},
            keep: {mount: 'mount'}
        },
        {why: 'Compare with the original again: now stands beside original in every row.', command: 'equipment_performance', args: {limit: 3}},
        {why: 'Look at the gun from the side: every part has to meet the next one.', command: 'view_capture', args: {angle: 'left'}},
        {why: 'And from the corner, for the colours.', command: 'view_capture', args: {angle: 'corner'}},
        {why: 'Aim down the sight: nothing may stand in the way.', command: 'view_set', args: {control: 'camera', value: 'zoom'}},
        {why: 'The picture the player has when aiming.', command: 'view_capture', args: {angle: 'current'}},
        {why: 'Back to the view around the gun.', command: 'view_set', args: {control: 'camera', value: 'overview'}},
        {why: 'Read the list of changes once more: only what was meant to change.', command: 'equipment_read', args: {section: 'changes'}},
        {why: 'blocking must be 0. The gun is then ready for a loadout (rundown_setLoadout in a map) or site_package.', command: 'forge.check', args: {}}
    ]
};

const enemy: ManualExample = {
    id: 'enemy',
    title: 'A burning Striker that makes you bleed, placed in a level',
    summary:
        'A Striker with more health, a larger body, a Charger head and an ember glow; its hits bleed and its death wakes the room. Then it goes into a level.',
    steps: [
        {why: 'List the vanilla enemies to start from.', command: 'forge.createWork', args: {workshop: 'enemy'}},
        {
            why: "Start from the Striker. Walking, sensing, sounds and network play stay the game's own.",
            command: 'forge.createWork',
            args: {workshop: 'enemy', start: 'striker', name: 'Ember Striker'}
        },
        {
            why: 'Find the field for health. The result names the tool that sets it.',
            command: 'enemy_fields',
            args: {query: 'total health'},
            keep: {health: 'items/0/id'}
        },
        {why: 'From 20 to 45 health: between a Striker and a Big Striker.', command: 'enemy_setNumber', args: {field: '$health', value: 45}},
        {why: 'Find the size.', command: 'enemy_fields', args: {query: 'SizeRange'}, keep: {size: 'items/0/id'}},
        {
            why: 'A larger body shows it is the tougher one. The two numbers are the smallest and largest scale; each enemy gets one between them.',
            command: 'enemy_setVector',
            args: {field: '$size', values: [1.2, 1.3]}
        },
        {
            why: 'Find the running speed. It has one value for each walking style (gait).',
            command: 'enemy_fields',
            args: {query: 'Run speed'},
            keep: {runSpeed: 'items/0/id'}
        },
        {
            why: 'Slower than the vanilla 7 m/s in the first style (gait 4): more health and full speed at once would only be unfair.',
            command: 'enemy_setForgeField',
            args: {field: '$runSpeed', gait: 4, number: 5.5}
        },
        {why: 'Find the model of the Charger, to borrow its head.', command: 'enemy_look', args: {query: 'charger'}, keep: {charger: 'models/items/0/id'}},
        {
            why: 'Give it the spiked head: players must tell it from a Striker by its outline, also in the dark.',
            command: 'enemy_setRegionModel',
            args: {list: 'parts', region: 'head', model: '$charger'}
        },
        {why: 'Burnt skin over the whole body.', command: 'enemy_setLook', args: {target: 'full', tint: [0.35, 0.08, 0.05]}},
        {why: 'The colour it glows with while nothing else sets a glow.', command: 'enemy_setGlow', args: {color: [1, 0.35, 0.05]}},
        {why: 'Read its attacks and the effects they can carry, each with its numbers.', command: 'enemy_attacks', args: {limit: 5}},
        {why: 'Its hits make the player bleed.', command: 'enemy_setAttackEffect', args: {effect: 'bleed', on: true}},
        {
            why: 'Less than the ready 2 damage per tick: it comes in groups.',
            command: 'enemy_setAttackEffectValue',
            args: {effect: 'bleed', input: 'bleed_damage', value: 1}
        },
        {
            why: 'Find a behavior for its death.',
            command: 'enemy_behaviors',
            args: {query: 'dying scream'},
            keep: {scream: 'templates/items/0/id'}
        },
        {
            why: 'When it dies it wakes the sleepers within 10 m: killing it quietly takes a plan. Values are JSON text.',
            command: 'enemy_mountBehavior',
            args: {from: 'template', id: '$scream', values: {wake_radius: '10'}}
        },
        {why: 'Show the appearance page: the glow is drawn only there.', command: 'view_set', args: {control: 'mode', value: 'appearance'}},
        {why: 'Look at it standing.', command: 'view_capture', args: {angle: 'front'}},
        {why: 'Play its run. view_read lists the motions.', command: 'view_set', args: {control: 'animation', value: 'RU_Run_Fwd'}},
        {why: 'Stop at one moment of the run, 0.3 s in.', command: 'view_set', args: {control: 'time', value: 0.3}},
        {why: 'Look at that pose: the head has to follow the neck and no limb may tear.', command: 'view_capture', args: {angle: 'corner'}},
        {why: 'Compare every change with the original.', command: 'enemy_changes', args: {}},
        {why: 'blocking must be 0.', command: 'forge.check', args: {}},
        {
            why: 'Now a level to put it in. With a level already made, forge.open it; coming from one, site_return goes back to it.',
            command: 'forge.createWork',
            args: {workshop: 'map', start: '$blank', name: 'Ember Test'}
        },
        {
            why: 'The start room, where the level grows from.',
            command: 'map_read',
            args: {path: 'level/rooms'},
            keep: {start: 'items/0/id', zone: 'items/0/zone/id'}
        },
        {why: 'Its free doorway.', command: 'map_read', args: {path: 'exits/$start'}, keep: {exit: '0/doorway'}},
        {
            why: 'One open room to meet the enemy in (from catalog/rooms, tags env:refinery and shape:deadEnd).',
            command: 'room_add',
            args: {template: room.deadEnd, from: {room: '$start', doorway: '$exit'}, door: 'none'},
            keep: {arena: 'roomId'}
        },
        {
            why: 'The own enemies stand first in the enemy catalog, with source mine.',
            command: 'map_read',
            args: {path: 'catalog/enemies', query: 'Ember Striker'},
            keep: {ember: 'items/0/id'}
        },
        {why: 'Three of them asleep anywhere in the zone, as random enemies.', command: 'enemy_useWork', args: {zone: '$zone', work: '$ember', count: 3}},
        {why: 'And one at a fixed place in the room.', command: 'enemy_place', args: {room: '$arena', work: '$ember'}, keep: {placed: 'id'}},
        {
            why: 'Look at it in place: feet on the floor, room around it. The map draws the vanilla body it was made from; its own look shows in the Enemy workshop and in the game.',
            command: 'view_capture',
            args: {objects: ['$placed'], angle: 'corner'}
        },
        {why: 'Extraction at the elevator, so the level can end.', command: 'extraction_useElevator', args: {}},
        {why: 'blocking must be 0 here too.', command: 'forge.check', args: {}},
        {why: 'The export check also reads the enemy work the level uses.', command: 'export_check', args: {mode: 'reload'}}
    ]
};

export const manualExamples: readonly ManualExample[] = [level, weapon, enemy];
