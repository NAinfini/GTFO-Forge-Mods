import {scanSeconds} from '../../map/map-scan-preview.ts';
import {doorScanMode} from '../../map/map-native-door.ts';
import {defaultWavePopulationId, vanillaWavePresets} from '../../map/map-waves.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from '../../map/map-native-values.ts';
import {enemyGroupTypes} from '../../map/map-zone-population.ts';
import {enemyAmount, spawnEnemyGroups} from '../../map/zone-enemy-estimate.ts';
import {
    waveAliveCostCap,
    waveEnemiesPerMinute,
    waveEnemiesWithin,
    wavePlan,
    waveRoleCosts,
    waveRoleNames,
    waveSpawnStepSeconds,
    type Range
} from '../../survival-wave.ts';
import type {NativeDataBlock, NativeGameData} from '../../map/map-native-types.ts';
import type {ManualTopic} from './manual-types.ts';
import {
    blockOf,
    blocksOf,
    call,
    doorMode,
    doorPuzzle,
    enemyName,
    fmt,
    idsNote,
    levelCountNote,
    nameOf,
    num,
    quantile,
    rowOf,
    scanFacts,
    span,
    table,
    tally,
    vanillaDoors,
    vanillaLevels,
    vanillaZones
} from './manual-data.ts';

const range = (value: Range | null, digits = 0): string => (value ? span(value, digits) : '-');
const secondsOf = (block: NativeDataBlock, players: number): number | null => {
    try {
        return scanSeconds(block, players);
    } catch {
        return null; // the scan circle facts are not loaded
    }
};
const secondsText = (block: NativeDataBlock, players: number): string => {
    const value = secondsOf(block, players);
    return value === null ? '-' : fmt(value, 0);
};
const typeName = (data: NativeGameData, id: number): string => nameOf(blockOf(data, 'ChainedPuzzleType', id)).replace(/^SecurityScan[._]?/, '');
const steps = (block: NativeDataBlock): number[] => nativeObjects(block.ChainedPuzzle).map(step => num(step.PuzzleType));
/** What one alarm scan brings while the team stands on it. */
const scanEnemies = (data: NativeGameData, block: NativeDataBlock, players: number): Range | null => {
    const settings = blockOf(data, 'SurvivalWaveSettings', nativeNumber(block.SurvivalWaveSettings)),
        seconds = secondsOf(block, players);
    return settings && seconds !== null
        ? waveEnemiesWithin(wavePlan(settings, blockOf(data, 'SurvivalWavePopulation', nativeNumber(block.SurvivalWavePopulation))), seconds)
        : null;
};
const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const classOf = (block: NativeDataBlock): string | undefined => /^Class ([IVX]+)\b/.exec(nativeString(block.PublicAlarmName)?.trim() ?? '')?.[1];

function alarms(data: NativeGameData): string {
    const doors = vanillaDoors(data),
        modes = new Map(tally(doors.map(zone => doorMode(data, zone)))),
        used = new Map(tally(doors.map(zone => num(zone.ChainedPuzzleToEnter)))),
        presets = blocksOf(data, 'ChainedPuzzle'),
        blood = vanillaZones(data).filter(zone => nativeObject(zone.ActiveEnemyWave)?.HasActiveEnemyWave === true),
        errorDoors = doors.filter(zone => doorMode(data, zone) === 'error');
    const classes = romans.map(roman => {
        const all = presets.filter(block => classOf(block) === roman && doorScanMode(block) === 'alarm');
        const best = [...all].sort((a, b) => (used.get(b.persistentID) ?? 0) - (used.get(a.persistentID) ?? 0) || a.persistentID - b.persistentID)[0];
        if (!best) return [roman, '-', '-', '-', '-', '-'];
        const counts = all.map(block => steps(block).length);
        return [
            roman,
            span({min: Math.min(...counts), max: Math.max(...counts)}),
            `${best.persistentID} (${nameOf(best)})`,
            steps(best).join(', '),
            `${num(best.SurvivalWaveSettings)} / ${num(best.SurvivalWavePopulation)}`,
            `${secondsText(best, 1)} / ${secondsText(best, 4)}`,
            range(scanEnemies(data, best, 4))
        ];
    });
    const pairs = tally(
        doors
            .filter(zone => doorMode(data, zone) === 'alarm')
            .map(zone => doorPuzzle(data, zone)!)
            .map(block => num(block.SurvivalWaveSettings) + ' / ' + num(block.SurvivalWavePopulation))
    ).slice(0, 5);
    const wave = (pair: string) => {
        const [settings, population] = pair.split(' / ').map(Number);
        return `${pair} (${nameOf(blockOf(data, 'SurvivalWaveSettings', settings))} + ${nameOf(blockOf(data, 'SurvivalWavePopulation', population))})`;
    };
    const errorPresets = tally(errorDoors.map(zone => num(zone.ChainedPuzzleToEnter)))
        .slice(0, 5)
        .map(([id, count]) => {
            const block = blockOf(data, 'ChainedPuzzle', id)!,
                plan = wavePlan(
                    rowOf(data, 'SurvivalWaveSettings', num(block.SurvivalWaveSettings)),
                    blockOf(data, 'SurvivalWavePopulation', num(block.SurvivalWavePopulation))
                );
            return [
                id,
                nameOf(block),
                `${num(block.SurvivalWaveSettings)} / ${num(block.SurvivalWavePopulation)}`,
                range(waveEnemiesPerMinute(plan), 1),
                count
            ];
        });
    const bloodGroups = (field: string) =>
        tally(blood.map(zone => num(nativeObject(zone.ActiveEnemyWave)?.[field])).filter(id => id > 0))
            .slice(0, 4)
            .map(([id, count]) => `${id} ${nameOf(blockOf(data, 'EnemyGroup', id))} (${count}x)`)
            .join(', ');
    return `${idsNote}

A zone's entry door has one scan (a ChainedPuzzle block) or none. Two switches of that block make it an alarm:

${table(
    ['mode', 'TriggerAlarmOnActivate', 'DisableSurvivalWaveOnComplete', 'what happens', 'vanilla doors'],
    [
        ['none', '-', '-', 'press the button, the door opens', modes.get('none') ?? 0],
        ['scan', 'off', '-', 'stand in the circles, no enemies are called', modes.get('scan') ?? 0],
        ['alarm', 'on', 'on', 'waves from the first circle until the last one is done', modes.get('alarm') ?? 0],
        ['error', 'on', 'off', 'the door opens but the waves go on until something stops them', modes.get('error') ?? 0]
    ]
)}

${levelCountNote(data)} Zone 0 of a layer has no such door and is not counted.

## Alarm classes

The class is only the name on the door (PublicAlarmName). In vanilla it is mostly the number of steps; the danger comes from the time spent in the circles and from the wave. Most used preset of each class:

${table(['class', 'steps', 'preset', 'step types', 'wave settings / population', 'seconds 1 / 4 players', 'enemies while 4 stand'], classes)}

Seconds are standing time only, without walking between circles or fighting. The enemy column is an estimate for exactly that time; a real alarm lasts longer. Letters in other names: S = sustained circles (they lose progress while empty), M = moving circles.

At the same class, circles far apart are harder than bundled ones, and lists of bullrush or shadows harder than the usual mix.

Put one on a door:
${call('scan_setSource', {host: {door: 'DOOR'}, source: 'vanilla', preset: classes[2]![2] === '-' ? 0 : parseInt(String(classes[2]![2]))})}

Waves on vanilla alarm doors: ${pairs.map(([pair, count]) => `${wave(pair)} ${count} doors`).join('; ')}. To send other enemies, make a wave and give it to the scan (topic waves):
${call('scan_setWaves', {host: {door: 'DOOR'}, scan: null, waves: ['WAVE']})}
Take the scan off the door again:
${call('scan_setSource', {host: {door: 'DOOR'}, source: 'none'})}

## Error alarms

A short scan, then a trickle that never ends. Always give the team a way to stop it, or a short way to the exit. Vanilla: ${errorDoors.length} doors, ${errorDoors.filter(zone => zone.TurnOffAlarmOnTerminal === true).length} of them can be switched off at a terminal.

${table(['preset', 'name', 'wave', 'enemies per minute', 'doors'], errorPresets)}

${call('scan_setSource', {host: {door: 'DOOR'}, source: 'vanilla', preset: errorPresets[0]?.[0] ?? 0})}
Stop it at a terminal (the terminal's own command DEACTIVATE_ALARMS): switch it on for the zone behind the door, then choose the zone (its number in the options of map_fields) and the terminal index there. Pick a zone the team reaches with the alarm running:
${call('native_setToggle', {setting: 'LevelLayout.Zones.TurnOffAlarmOnTerminal', zone: 'ZONE', value: true})}
${call('native_setOption', {setting: 'LevelLayout.Zones.TerminalPuzzleZone.LocalIndex', zone: 'ZONE', value: 2})}
Or stop it with an event, for example when a later door opens:
${call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'stop-wave', message: 'Alarm stopped'})}
stop-wave ends every running wave of the level, not only this one.

## Blood doors

A door with enemies waiting behind it, awake as soon as it opens; no scan is needed. ${blood.length} vanilla zones. Groups right at the door: ${bloodGroups('EnemyGroupInfrontOfDoor')}. Deeper inside: ${bloodGroups('EnemyGroupInArea')}. EnemyGroupsInArea says how many of the deeper group.
${call('native_setToggle', {setting: 'ActiveEnemyWaveData.HasActiveEnemyWave', zone: 'ZONE', value: true})}
${call('native_setOption', {setting: 'ActiveEnemyWaveData.EnemyGroupInfrontOfDoor', zone: 'ZONE', value: tally(blood.map(zone => num(nativeObject(zone.ActiveEnemyWave)?.EnemyGroupInfrontOfDoor)).filter(id => id > 0))[0]?.[0] ?? 0})}`;
}

function scans(data: NativeGameData): string {
    const facts = scanFacts(),
        doors = vanillaDoors(data),
        used = tally(
            doors.flatMap(zone => {
                const block = doorPuzzle(data, zone);
                return block ? steps(block) : [];
            })
        );
    const rows = used.slice(0, 16).map(([id, count]) => {
        const fact = facts.find(row => row.id === id),
            scanner = fact?.scanners[0],
            speeds = scanner?.speeds ?? [];
        const cluster = (fact?.clusterCount ?? 1) > 1;
        return [
            id,
            typeName(data, id),
            count,
            scanner ? fmt(scanner.radius, 1) : '-',
            cluster ? fact!.clusterCount : 1,
            scanner?.players === 1 ? 'whole team' : cluster ? 'one per point' : 'anyone',
            speeds.length ? [0, 1, 2, 3].map(index => fmt(1 / speeds[Math.min(index, speeds.length - 1)]!, 0)).join(' / ') : '-',
            fact?.cores.some(core => core.movable) ? 'yes' : ''
        ];
    });
    const exits = tally(
        vanillaLevels(data).flatMap(level =>
            level.layers.flatMap(layer => (num(layer.objective?.ChainedPuzzleAtExit) ? [num(layer.objective!.ChainedPuzzleAtExit)] : []))
        )
    );
    const quiet = [...tally(doors.filter(zone => doorMode(data, zone) === 'scan').map(zone => num(zone.ChainedPuzzleToEnter))).map(([id]) => id)].slice(0, 5),
        sample = blockOf(data, 'ChainedPuzzle', 3) ?? blocksOf(data, 'ChainedPuzzle')[0]!;
    return `${idsNote}

A scan is a ChainedPuzzle block: a list of steps done one after the other, each step a ChainedPuzzleType (one circle, or a cluster of small ones done in any order). The next step appears when the last one is full.

## Step types on vanilla doors

${table(['type', 'name', 'used', 'radius m', 'points', 'who', 'seconds with 1 / 2 / 3 / 4 inside', 'moves'], rows)}

- More players inside = faster; the four numbers are the time for that many. In a cluster each point is one small circle, so four players do four points at once.
- "whole team" (red, FULL TEAM on the ring): it only moves on while every living player stands inside. "anyone": it runs from one player on.
- Sustained types are long and lose progress while the team is not inside; ordinary circles keep what they have.
- Moving types travel; the team walks along inside them.
- Seconds are for the circle itself. Walking between circles comes on top, and grows with WantedDistanceBetweenPuzzleComponents (metres between steps) and WantedDistanceFromStartPos (from the door).

Quiet presets most used on vanilla doors: ${quiet.map(id => `${id} ${nameOf(blockOf(data, 'ChainedPuzzle', id))}`).join('; ')}. Exit scan: ${exits
        .slice(0, 3)
        .map(([id, count]) => `${id} ${nameOf(blockOf(data, 'ChainedPuzzle', id))} (${count}x)`)
        .join('; ')}. site_catalog lists all with their steps and times:
${call('site_catalog', {kind: 'scans', tags: ['scan:silent'], limit: 10})}

## Change the steps

Start from the vanilla preset that is closest, then edit its block by number. The first edit makes the level's own copy, the hosts that use the preset in this level follow, and the answer returns the new block number: use that number from then on. Preset ${sample.persistentID} has the steps ${steps(sample).join(', ')}.
${call('scan_setSource', {host: {door: 'DOOR'}, source: 'vanilla', preset: sample.persistentID})}
Add a step at the end, change step 0, remove step 1:
${call('native_listAdd', {setting: 'ChainedPuzzle.ChainedPuzzle', block: sample.persistentID, values: [{field: 'PuzzleType', number: 6}]})}
${call('native_listSet', {setting: 'ChainedPuzzle.ChainedPuzzle', block: 'BLOCK', index: 0, field: 'PuzzleType', number: 4})}
${call('native_listRemove', {setting: 'ChainedPuzzle.ChainedPuzzle', block: 'BLOCK', index: 1})}
Bring the circles closer together, and rename the alarm:
${call('native_setNumber', {setting: 'ChainedPuzzle.WantedDistanceBetweenPuzzleComponents', block: 'BLOCK', value: 5})}
${call('native_setText', {setting: 'ChainedPuzzle.PublicAlarmName', block: 'BLOCK', value: 'Class V Alarm'})}

## Change one circle

scan_setCoverage writes size, speed, who has to stand inside, a route, a fixed place or lost progress for single circles. component counts every point: a cluster of four takes four numbers. teamSpeeds multiply the vanilla speed for 1 to 4 players: 2 = half the time.
${call('scan_setCoverage', {host: {door: 'DOOR'}, rows: [{component: 0, coverage: 'radius', radius: 5, teamSpeeds: [0.5, 0.75, 1, 1.5], players: {rule: 'team'}, reduceSpeed: 0.02}]})}
coverage room or zone makes the whole room or zone the circle.

## Scans in a room

A scene scan stands anywhere on the floor and does nothing by itself: an event starts it and another one runs when it is done. Get a floor point from map_read floor/ROOM first.
${call('scan_add', {room: 'ROOM', scan: quiet[0] ?? 4, position: [0, 0, 0]})}
${call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'scan', startScan: 'SCAN'})}
${call('event_add', {when: 'sceneScanDone', scan: 'SCAN', effect: 'unlock-door', targetZone: 'ZONE'})}`;
}

function waves(data: NativeGameData): string {
    const population = blockOf(data, 'SurvivalWavePopulation', defaultWavePopulationId),
        presets = vanillaWavePresets(data);
    const usedBy = new Map(
        tally([
            ...vanillaDoors(data).flatMap(zone => (doorPuzzle(data, zone) ? [num(doorPuzzle(data, zone)!.SurvivalWaveSettings)] : [])),
            ...vanillaLevels(data).flatMap(level =>
                level.layers.flatMap(layer =>
                    ['WavesOnActivate', 'WavesOnGotoWin'].flatMap(field => nativeObjects(layer.objective?.[field]).map(row => num(row.WaveSettings)))
                )
            )
        ])
    );
    const rows = (['alarm', 'error', 'surge', 'finite'] as const).flatMap(group =>
        presets
            .filter(preset => preset.group === group)
            .sort((a, b) => (usedBy.get(b.id) ?? 0) - (usedBy.get(a.id) ?? 0) || a.id - b.id)
            .slice(0, group === 'surge' ? 1 : 4)
            .map(preset => {
                const plan = wavePlan(blockOf(data, 'SurvivalWaveSettings', preset.id)!, population);
                return [
                    preset.id,
                    preset.name,
                    group,
                    range(plan.perGroup),
                    fmt(plan.groupPause),
                    plan.groupsPerWave ? range(plan.groupsPerWave) : 'no end',
                    plan.wavePause.stalls ? '-' : range(plan.wavePause),
                    plan.event ? range(plan.event.enemies) + ' then stops' : 'endless',
                    plan.event ? '-' : range(waveEnemiesPerMinute(plan), 1)
                ];
            })
    );
    const lists = tally(
        vanillaDoors(data).flatMap(zone => {
            const block = doorPuzzle(data, zone);
            return block?.TriggerAlarmOnActivate === true ? [num(block.SurvivalWavePopulation)] : [];
        })
    )
        .slice(0, 7)
        .map(([id]) => {
            const block = rowOf(data, 'SurvivalWavePopulation', id);
            return [
                id,
                nameOf(block),
                ...waveRoleNames.slice(0, 4).map(role => (num(block['WaveRole' + role]) ? enemyName(data, num(block['WaveRole' + role])) : '-'))
            ];
        });
    const apex = rowOf(data, 'SurvivalWaveSettings', 1),
        scout = tally(vanillaLevels(data).map(level => num(nativeObject(level.expedition.Expedition)?.ScoutWaveSettings)))[0]!,
        scoutPlan = wavePlan(rowOf(data, 'SurvivalWaveSettings', scout[0]), population);
    return `${idsNote}

A wave is two blocks: SurvivalWaveSettings = the rhythm (how many points, how often), SurvivalWavePopulation = the list (which enemy each tier is). Alarm doors, objectives, events, reactors and scouts all use the same pair. Waves come awake and know where the team is.

## How the rhythm runs

1. Wait SpawnDelay + m_pauseBeforeStart.
2. Send a group: m_populationPointsPerGroupStart rising to ...End over m_populationRampOverTime seconds. Costs: ${waveRoleNames.map((name, index) => `${name} ${waveRoleCosts[index]}`).join(', ')}. One enemy every ${waveSpawnStepSeconds} s. m_populationFilter picks the tiers (m_filterType 1 = all but these).
3. Wait m_pauseBetweenGroups, next group, until m_populationPointsPerWave... is spent.
4. Pause m_wavePauseMin to m_wavePauseMax: short when few enemies live (cost up to m_wavePauseMin_atCost), stopped while many do (from m_wavePauseMax_atCost). Killing fast brings the next wave sooner.
5. m_populationPointsTotal above 0 ends the wave for good when spent; -1 goes on until stopped.

At most ${waveAliveCostCap} points of awake enemies live at once in a dimension: groups wait until there is room. The Boss tier never comes from a wave's points; send bosses as an exact wave.

## Vanilla rhythms (with the list ${defaultWavePopulationId} ${nameOf(population)})

${table(['id', 'name', 'kind', 'per group', 'seconds between groups', 'groups per wave', 'pause s', 'total', 'per minute at most'], rows)}

"Per minute" ignores the limit of living enemies, so its upper end is a ceiling. Rhythm 1 (${nameOf(apex)}) ramps up over ${num(apex.m_populationRampOverTime)} s: slow teams get bigger waves. More: site_catalog {"kind":"waveRhythms","text":"..."}.

## Vanilla lists most used on alarm doors

${table(['id', 'name', 'Weakling', 'Standard', 'Special', 'MiniBoss'], lists)}

## Make and use waves

Exact: these enemies, this many. Enemy ids: site_catalog {"kind":"enemies","text":"shooter"}.
${call('wave_add', {
    name: 'Two bigs and ten strikers',
    mode: 'exact',
    roster: [
        {enemy: 13, count: 10},
        {enemy: 16, count: 2}
    ]
})}
Random: a vanilla rhythm and list.
${call('wave_add', {name: 'Mixed alarm', mode: 'random', preset: 1, population: lists[1]?.[0] ?? 1})}
Tune it (row = the enemy's place in an exact list; leave row out for a random wave):
${call('wave_row', {wave: 'WAVE', row: 0, endless: false, count: 12, group: 4, interval: 8, wait: 2})}
Where it comes from: default = areaDistance room areas from the closest living player; or a zone, an area or a point:
${call('wave_set', {wave: 'WAVE', spawn: {kind: 'zone', zone: 'ZONE'}})}
Use it: scan_setWaves (doors and scans), objective_setWaves (start and exit), reactorWave_set, or an event:
${call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'reinforcements', waves: ['WAVE'], areaDistance: 2, spawnDelay: 5, alarm: true, message: 'They are coming'})}
Stop: the effect stop-wave (all waves of the level), finishing an alarm scan, or the switch WardenObjective.StopAllWavesBeforeGotoWin for the way out.
${call('native_setToggle', {setting: 'WardenObjective.StopAllWavesBeforeGotoWin', layer: 0, value: true})}

## Scout waves

A scout that sees the team screams and calls a wave: rhythm ${scout[0]} (${nameOf(blockOf(data, 'SurvivalWaveSettings', scout[0]))}) in ${scout[1]} of ${vanillaLevels(data).length} vanilla levels, ${range(scoutPlan.event?.enemies ?? null)} enemies. Your own, for all scouts or one zone:
${call('level_setScoutWaves', {waves: ['WAVE'], zones: [{zone: 'ZONE', wave: 'WAVE'}]})}

## Judge the difficulty

Enemies = per minute x minutes the team has to stand there. Four players in a good corner hold a plain alarm; big enemies, shadows or chargers count for several, and two waves at once add up. Then read map_read balance to see whether the ammo lasts (topic resources).`;
}

function enemies(data: NativeGameData): string {
    const groups = blocksOf(data, 'EnemyGroup'),
        population = tally(vanillaLevels(data).map(level => num(nativeObject(level.expedition.Expedition)?.EnemyPopulation)))[0]?.[0] ?? 1,
        roles = nativeObjects(blockOf(data, 'EnemyPopulation', population)?.RoleDatas),
        perZone = num(blockOf(data, 'ExpeditionBalance', 1)?.EnemyPopulationPerZone),
        spawns = vanillaZones(data).map(zone => nativeObjects(zone.EnemySpawningInZone)),
        difficulties = ['Easy', 'Medium', 'Hard', 'MiniBoss', 'Boss', 'MegaBoss', 'Shadows', 'Big shadows'];
    const rows = tally(spawns.flat().map(row => num(row.GroupType) + ':' + num(row.Difficulty)))
        .slice(0, 12)
        .map(([key, count]) => {
            const [type, difficulty] = key.split(':').map(Number) as [number, number],
                own = spawns.flat().filter(row => num(row.GroupType) === type && num(row.Difficulty) === difficulty),
                values = own.filter(row => num(row.Distribution) === 2).map(row => num(row.DistributionValue));
            const value = values.length ? quantile(values, 0.5) : null,
                row = {GroupType: type, Difficulty: difficulty, Distribution: value === null ? 1 : 2, DistributionValue: value ?? 1};
            const amount = enemyAmount(row, spawnEnemyGroups(row, groups), roles, perZone);
            const kinds = [
                ...new Set(
                    spawnEnemyGroups(row, groups).flatMap(group =>
                        nativeObjects(group.Roles as never).flatMap(role =>
                            roles.filter(entry => entry.Role === role.Role && entry.Difficulty === difficulty).map(entry => enemyName(data, num(entry.Enemy)))
                        )
                    )
                )
            ];
            return [
                type,
                difficulty,
                `${enemyGroupTypes[type]} ${difficulties[difficulty] ?? ''}`,
                kinds.slice(0, 4).join(', '),
                count,
                value === null ? 'one group' : fmt(value),
                amount.kind === 'estimate' ? span(amount) : '-'
            ];
        });
    const filled = spawns.filter(list => list.length),
        respawn = vanillaZones(data).filter(zone => zone.EnemyRespawning === true);
    const scoutLevels = vanillaLevels(data).map(
        level => level.layers.flatMap(layer => layer.zones).filter(zone => nativeObjects(zone.EnemySpawningInZone).some(row => num(row.GroupType) === 3)).length
    );
    const times = respawn.map(zone => num(zone.EnemyRespawnTimeInterval));
    return `${idsNote}

Sleeping enemies are what the team sneaks past or kills between alarms. Noise, light on them, shots and touching wake them, and one that wakes can wake those around it.

## The zone's own population (EnemySpawningInZone)

Each row = group type + difficulty + how much. Mode 2 (relative): budget = value x ${perZone} (EnemyPopulationPerZone). The game draws a fitting EnemyGroup at random, takes its MaxScore off (up to a fifth more), and draws again until 3 or less is left; it always places one group. A group shares its score over its roles; an enemy costs its Cost in EnemyPopulation ${population}, so ${roles
        .filter(role => role.Role === 0 && role.Difficulty === 1)
        .map(role => `${enemyName(data, num(role.Enemy))} costs ${num(role.Cost)}`)
        .join(', ')}. Mode 1 = exactly one group, mode 0 = nothing.

${levelCountNote(data)} ${filled.length} of ${spawns.length} zones have rows. The most used:

${table(['groupType', 'difficulty', 'meaning', 'enemies', 'rows', 'usual value', 'enemies at that value'], rows)}

${call('zone_setPopulation', {
    zone: 'ZONE',
    rows: [
        {groupType: 0, difficulty: 0, distribution: 2, value: 0.5},
        {groupType: 3, difficulty: 0, distribution: 1, value: 1}
    ]
})}
Two rows of different kinds read better than one big row. Leave the first zone empty or nearly so, and leave room to walk: many sleepers in a small zone cannot be sneaked.

## Exact numbers

A count of one family anywhere in the zone (families: map_read catalog/enemies; spawn:random):
${call('enemy_addZoneRule', {zone: 'ZONE', family: 'striker', count: 8})}
One enemy at one place, asleep:
${call('enemy_place', {room: 'ROOM', family: 'big-striker'})}

## Scouts

They walk, feel for players with their tentacles and call a wave when they touch one. ${scoutLevels.filter(count => count > 0).length} of ${scoutLevels.length} vanilla levels have them, usually in ${fmt(
        quantile(
            scoutLevels.filter(count => count > 0),
            0.5
        )
    )} zones; put them where the team must pass. A scout with its own wave:
${call('enemy_place', {room: 'ROOM', family: 'scout'})}
${call('enemy_set', {ids: ['ENEMY'], intent: 'scout', scoutWave: 'WAVE'})}

## Bosses

Tank and Mother families are found asleep or come as an exact wave. Give a big room with cover, ammo before it, and no other alarm at the same time. bossDeath of the zone can open the way on:
${call('enemy_place', {room: 'ROOM', family: 'tank'})}
${call('event_add', {when: 'bossDeath', zone: 'ZONE', effect: 'unlock-door', targetZone: 'ZONE'})}

## Respawning zones

The zone fills again after a while when no player is near (respawn sacks on the walls show it). ${respawn.length} vanilla zones; interval ${span({min: Math.min(...times), max: Math.max(...times)})} s, usually ${tally(times)[0]?.[0] ?? '-'} s, amount x${tally(respawn.map(zone => num(zone.EnemyRespawnCountMultiplier)))[0]?.[0] ?? '-'}. Good for ways walked twice.
${call('native_setToggle', {setting: 'LevelLayout.Zones.EnemyRespawning', zone: 'ZONE', value: true})}
${call('native_setNumber', {setting: 'LevelLayout.Zones.EnemyRespawnTimeInterval', zone: 'ZONE', value: tally(times)[0]?.[0] ?? 0})}
${call('native_setNumber', {setting: 'LevelLayout.Zones.EnemyRespawnCountMultiplier', zone: 'ZONE', value: 2})}`;
}

export const combatTopics: readonly ManualTopic[] = [
    {
        id: 'alarms',
        title: 'Alarm doors, error alarms and blood doors',
        summary: 'Plain scans, alarm classes I-X with their steps and waves, alarms that never stop and how to stop them, blood doors.',
        text: alarms
    },
    {id: 'scans', title: 'Scans', summary: 'Every scan circle, how steps chain, changing steps and single circles, scans in a room.', text: scans},
    {
        id: 'waves',
        title: 'Waves',
        summary: 'How rhythm and enemy list work together, making, using and stopping waves, scout waves, judging difficulty.',
        text: waves
    },
    {id: 'enemies', title: 'Sleeping enemies, scouts and bosses', summary: 'How a zone is filled, exact placement, scouts, bosses, respawning.', text: enemies}
];
