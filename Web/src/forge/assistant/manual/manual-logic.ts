import {behaviorWhen, eventTimings} from '../../map/commands/map-event-lists.ts';
import {effectFieldsOf, effectNames} from '../../map/commands/map-event-effects.ts';
import {behaviorOnlyActions, terminalActions} from '../../map/map-native-commands.ts';
import {eventMoments} from '../../map/map-event-timing.ts';
import {nativeObject, nativeObjects} from '../../map/map-native-values.ts';
import type {NativeBlock} from '../../map/map-types.ts';
import type {NativeGameData} from '../../map/map-native-types.ts';
import type {ManualTopic} from './manual-types.ts';
import {blocksOf, call, fmt, idsNote, num, quantile, table, tally} from './manual-data.ts';

const common = ['delay', 'message', 'onlyWhen', 'source'];
const settingsOf = (effect: string): string =>
    effectFieldsOf(effect, behaviorOnlyActions.has(effect))
        .filter(field => !common.includes(field))
        .join(', ');

/** Every event of the vanilla levels and objectives, whatever list it is in: a row with a Type, a Trigger and a Delay. */
function vanillaEvents(data: NativeGameData): NativeBlock[] {
    const found: NativeBlock[] = [];
    const walk = (value: unknown): void => {
        if (Array.isArray(value)) return value.forEach(walk);
        if (!value || typeof value !== 'object') return;
        const row = value as NativeBlock;
        if ('Type' in row && 'Trigger' in row && 'Delay' in row) found.push(row);
        for (const inner of Object.values(row)) walk(inner);
    };
    walk(blocksOf(data, 'LevelLayout'));
    walk(blocksOf(data, 'WardenObjective'));
    return found;
}

function events(data: NativeGameData): string {
    const all = vanillaEvents(data),
        names = new Map(terminalActions.filter(([id]) => !['lights-cycle', 'wave', 'enemy-wave'].includes(id)).map(([id, , type]) => [type, id])),
        used = tally(all.map(event => names.get(num(event.Type)) ?? '')).filter(([name]) => name),
        fogTimes = all
            .filter(event => num(event.Type) === 6)
            .map(event => num(event.FogTransitionDuration))
            .filter(seconds => seconds > 0),
        waveDelays = all
            .filter(event => num(event.Type) === 9)
            .map(event => num(nativeObject(event.EnemyWaveData)?.AreaDistance))
            .filter(value => value > 0);
    const moments = (row: Readonly<Record<string, number>>) => Object.keys(row).join(', ');
    const native = eventTimings.filter(row => !(row.id in behaviorWhen)),
        behavior = eventTimings.filter(row => row.id in behaviorWhen);
    const timing = (row: (typeof eventTimings)[number]) => `- ${row.id} (${row.needs.join(' + ')}): ${row.about.split(':')[0]}`;
    return `${idsNote}

An event = when + effect. One call adds one effect; several effects at the same timing are several calls and run side by side, each after its own delay. Most used in the vanilla data: ${used
        .slice(0, 10)
        .map(([name, count]) => `${name} ${count}`)
        .join(', ')}.

## When

"The zone's door" is the door you enter that zone by; the first zone has none, so use elevatorLand or activate there. Zone 3's openDoor runs when the door INTO zone 3 opens.

${native.map(timing).join('\n')}

Not in the vanilla lists (exported as a behavior), with fewer effects:
${behavior.map(timing).join('\n')}

- reactorWave needs moment: ${moments(eventMoments.ReactorWaves)}. activateHsu needs moment: ${moments(eventMoments.ActivateHSU_Events)}. Without one the effect never runs. objective_repairEvents mends old levels.
- win: runs at once when the objective is done, or only when the exit scan makes progress (WardenObjective.EventsOnGotoWinTrigger 0 or 1).
- Door timings run once: a door opens once.

## Effects and their settings

Common to all: delay (seconds), message (a line on screen), onlyWhen {index 0-15, on} (a level switch set by set-switch), source (only for the timing trigger).

${effectNames
    .filter(effect => effect !== 'event-break')
    .map(effect => `${effect}${settingsOf(effect) ? ` (${settingsOf(effect)})` : ''}`)
    .join('; ')}.

What each setting means and what an effect cannot do without: map_read {"path":"catalog/events"}. noise and start-wave exist only at the behavior timings; there, use start-wave in place of reinforcements.

## Recipes

Open a door and enemies come from ${fmt(quantile(waveDelays, 0.5))} areas away, five seconds later:
${call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'reinforcements', waves: ['WAVE'], areaDistance: 2, delay: 5})}
Lights out, and on again after 40 seconds:
${call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'lights-off', message: 'Power failure'})}
${call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'lights-on', delay: 40})}
The fog rises (vanilla blends in ${fmt(quantile(fogTimes, 0.5))} s in the middle case):
${call('event_add', {when: 'doorScanDone', zone: 'ZONE', effect: 'fog', fog: 30, transition: 60})}
A command opens another zone's door:
${call('event_add', {when: 'terminalCommand', zone: 'ZONE', terminal: 0, command: 0, effect: 'unlock-door', targetZone: 'ZONE'})}
Alarm off when the objective is done:
${call('event_add', {when: 'win', layer: 0, effect: 'stop-wave'})}
A line of text when someone steps in, and the first line of the level:
${call('event_add', {when: 'enterZone', zone: 'ZONE', effect: 'message', message: 'Something moves in the dark'})}
${call('event_add', {when: 'elevatorLand', layer: 0, effect: 'message', message: 'Find the generator', delay: 4})}
Only if a switch was set before:
${call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'set-switch', switch: {index: 0, on: true}})}
${call('event_add', {when: 'win', layer: 0, effect: 'lights-off', onlyWhen: {index: 0, on: true}})}
Read back, change, remove (EVENT = the id event_add returns):
${call('map_read', {path: 'events'})}
${call('event_set', {event: 'EVENT', delay: 10})}`;
}

function behaviors(data: NativeGameData): string {
    const native = vanillaEvents(data).length,
        zones = blocksOf(data, 'LevelLayout').flatMap(layout => nativeObjects(layout.Zones)).length;
    return `${idsNote}

A behavior is a small graph: when something happens (trigger), if some condition holds, do something (action) to somebody (target). It is attached to a thing: the level, all players, a door, a terminal, a trigger zone, an interaction point, a model, an item, an enemy rule.

## Which way to choose

${table(
    ['need', 'use'],
    [
        ['door opened, objective done, command typed -> wave, lights, fog, door, text, sound, warp', 'an event (event_add): the game does it itself'],
        ['a known puzzle: counter door, two buttons, laser room, time bomb, door chain, error alarm with cancel', 'a mechanism (mechanism_place)'],
        ['one ready piece of play on an object: supply point, oxygen, countdown, boss phases, everyone inside', 'a template (behavior_create with template)'],
        ['anything with counting, "if", repeating, per player health, speed, damage', 'a behavior of your own cards']
    ]
)}

The vanilla levels do everything with events: ${native} of them over the ${zones} zones in the game's data. Try an event first; it is easier to read and to check. Take a behavior when no effect does it, not because it looks more powerful.

## Mechanism

Read its slots and values, fill every slot, then place. wave values have no default.
${call('map_read', {path: 'catalog/mechanisms', limit: 20})}
${call('interaction_add', {room: 'ROOM', prompt: 'Hold to release the lock'})}
${call('mechanism_place', {mechanism: 'm-door-chain', name: 'Ambush', slots: {door: [{category: 'door', target: 'DOOR'}], terminal: [{category: 'terminal', target: 'TERMINAL'}]}, valueSet: {first_wave: {resource: {id: 'WAVE', revision: 'REVISION'}}, second_wave: {resource: {id: 'WAVE', revision: 'REVISION'}}, first_delay: {number: 20}, command: {text: 'ABORT'}}})}
${call('mechanism_place', {mechanism: 'm-two-button-door', name: 'Two buttons', slots: {button_a: [{category: 'interaction_point', target: 'POINT'}], button_b: [{category: 'interaction_point', target: 'POINT'}], door: [{category: 'door', target: 'DOOR'}]}, valueSet: {window: {number: 5}}})}
A slot takes objects as category + target, a value takes number, text, flag or resource. WAVE and REVISION: id and revision of a wave in map_read catalog/waves. TERMINAL is the placement id terminal_add returned, POINT an interaction point (two different ones for the buttons).

## Template

${call('site_catalog', {kind: 'templates', text: 'supply', limit: 5})}
On an object (category and target from catalog/objects; values are texts, also numbers):
${call('behavior_create', {template: 't-supply-point-ammo', category: 'interaction_point', target: 'POINT', values: {uses: '4'}})}
${call('trigger_add', {room: 'ROOM', name: 'Lift', shape: 'box', size: [6, 3, 6], who: 'player'})}
${call('behavior_create', {template: 't-zone-all-players', category: 'trigger_zone', target: 'TRIGGER'})}
On the whole level:
${call('behavior_create', {template: 't-countdown', values: {total_seconds: '90'}})}

A template often waits for a message or sends one ("countdown.start", "countdown.finished"). Two behaviors work together when one sends the message the other waits for; the names must be the same, letter by letter.

## Your own cards

behavior_create without template gives a blank one on the level with the card "expedition started". Its document is at level/behaviors/definitions/N/document: nodes (cards: id, capabilityId, parameters) and edges (wires). Change it and give the whole document back with behavior_replace (its help shows the shape). Building card by card with search is easier in the behavior workshop (site_create {"workshop":"behavior"}): behavior_findCards, behavior_addCard, behavior_connect, behavior_read for problems.
${call('behavior_create', {name: 'Heartbeat'})}
${call('map_read', {path: 'level/behaviors/definitions/0/document', depth: 6})}
Put the same behavior on more things, each with its own values:
${call('behavior_mount', {behavior: 'BEHAVIOR', category: 'level', target: 'level'})}

Rules: one trigger, one job per behavior. Say who gets the effect (the player who did it, everyone in the zone, the whole team); an action without a target does nothing. Repeating cards need an end. Values shared by several behaviors are level variables (behavior_bindVariable). After each change read map_read problems.`;
}

export const eventsTopic: ManualTopic = {
    id: 'events',
    title: 'Events: when and what',
    summary: 'Every timing and when it runs, every effect with its settings, delays and switches, ready recipes.',
    text: events
};
export const behaviorsTopic: ManualTopic = {
    id: 'behaviors',
    title: 'Behaviors, mechanisms and templates',
    summary: 'When an event is not enough: mechanisms, templates, own cards, and where to attach them.',
    text: behaviors
};
