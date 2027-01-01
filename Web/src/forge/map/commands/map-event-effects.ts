import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {deepCopyForgeJson, errorMessage} from '../../json.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import type {CustomSound} from '../../custom-sound.ts';
import {authorText, authorTextBlank, authorTextParam, type AuthorText} from '../../text-resource.ts';
import type {JsonValue} from '../../contracts.ts';
import {nativeSingleMax} from '../../native-single.ts';
import {mapControlChoices} from '../map-fields.ts';
import {mapAuthoringLanguage} from '../map-authoring-language.ts';
import {
    behaviorOnlyActions,
    controlEvents,
    effectActionGroups,
    sceneObjectNames,
    terminalActions,
    triggerSourceNames,
    type ControlEventOptions
} from '../map-native-commands.ts';
import {nativeAchievementKeys} from '../map-native-achievements.ts';
import {readNativeFog, writeNativeFog} from '../map-native-fog.ts';
import {blockFor} from '../map-native-lookup.ts';
import {nativeTextResource} from '../map-native-text.ts';
import {nativeNumber, nativeObject} from '../map-native-values.ts';
import {roomRoot, turnPoint} from '../map-room-layout.ts';
import {libraryWaveLocator} from '../map-wave-data.ts';
import type {MapWaveResource} from '../map-wave-resources.ts';
import {noiseRadiusDefault, zoneEventActions} from '../map-zone-events.ts';
import type {NativeEditingDocument, NativeGameData} from '../map-native-types.ts';
import type {MapProject, NativeBlock} from '../map-types.ts';
import {behaviorWhen, eventTimings, type EventCell} from './map-event-lists.ts';

/** What an event can do, in the words the event commands take: each effect of the event dialog's menu, the settings it uses, and how a setting is
 *  written to and read from the dialog's own effect options (`ControlEventOptions`). */
export interface EffectContext {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    origin: EventCell['origin'];
    /** At one of the timings exported as a behavior (enterZone and the like). */
    behavior: boolean;
    /** The level with every room on its grid place, for positions. */
    grid(): MapProject;
    clip?: CustomSound;
    waves?: readonly MapWaveResource[];
}
const seconds = (about: string) => z.number().min(0).max(nativeSingleMax).describe(about);
const bad = (field: string, message: string) => new CommandFailure('BAD_ARGS', message, 'args.' + field);
const resource = (value: AuthorText) => (authorTextBlank(value) ? undefined : (authorText(value, mapAuthoringLanguage()) as unknown as JsonValue));
const words = (value: JsonValue | undefined, {game, data}: EffectContext) => {
    const texts = nativeTextResource(game, data, value)?.texts;
    return texts && Object.values(texts).some(text => text?.trim()) ? texts : undefined;
};
const zoneIdAt = ({game}: EffectContext, layer: number, dimension: number, index: number | undefined) =>
    Object.entries(game.bindings.zones).find(([, zone]) => {
        const layout = game.bindings.layouts[zone.layoutId];
        return zone.index === index && layout?.layer === layer && layout.dimension === dimension;
    })?.[0];
function placeOf(ctx: EffectContext, id: string, field: string) {
    const zone = ctx.game.bindings.zones[id],
        layout = zone && ctx.game.bindings.layouts[zone.layoutId];
    if (!zone || !layout) throw new CommandFailure('NOT_FOUND', 'Zone ' + id + ' not found; level/zones lists the zones', 'args.' + field);
    return {index: zone.index, layer: layout.layer, dimension: layout.dimension};
}
const switchParam = (about: string) =>
    z
        .strictObject({
            index: z.number().int().min(0).max(15).describe('Level switch 0-15; every switch starts off'),
            on: z.boolean().describe('true = on')
        })
        .describe(about);
const wavePatch = (options: ControlEventOptions, patch: NonNullable<ControlEventOptions['waveData']>) => ({waveData: {...options.waveData, ...patch}});
/** `fogValues`: the start fog's fields, changed from the preset `fog` names (or the fog the effect already has). */
const fogValuesParam = z
    .strictObject({
        color: z
            .string()
            .regex(/^#[0-9a-f]{6}$/i)
            .describe('#rrggbb')
            .optional(),
        density: z.number().min(0).describe('Thickness everywhere; vanilla fogs stay around 0.0005-0.03').optional(),
        lowDensity: z.number().min(0).describe('Extra thickness at the bottom').optional(),
        height: z.number().describe('Altitude in metres where the low fog sits').optional(),
        lowRange: z.number().describe('Metres over which the low fog thins out').optional(),
        toxic: z.boolean().describe('Whether it infects').optional(),
        infectionPerSecond: z.number().min(0).describe('Infection per second when toxic, 0.03 = 3% a second').optional(),
        flowSpeed: z.number().describe('Drift speed; 0 = still').optional(),
        patchSize: z.number().describe('Size of the denser patches; larger = bigger patches').optional()
    })
    .describe('Own fog for this effect: only the values to change, the others stay as in the preset. Not at the behavior timings');

interface FieldSpec {
    param: z.ZodType;
    write(value: never, ctx: EffectContext, before: ControlEventOptions): Partial<ControlEventOptions>;
    read(options: ControlEventOptions, ctx: EffectContext): unknown;
}
const field = <T>(
    param: z.ZodType<T>,
    write: (value: T, ctx: EffectContext, before: ControlEventOptions) => Partial<ControlEventOptions>,
    read: FieldSpec['read']
): FieldSpec => ({param, write: write as FieldSpec['write'], read});
const text = (about: string) => authorTextParam(about) as unknown as z.ZodType<AuthorText>;

export const effectFieldSpecs = {
    delay: field(
        seconds('Seconds after the timing before the effect runs. Default 0'),
        delay => ({delay}),
        o => o.delay || undefined
    ),
    message: field(
        text('A line shown on screen when it runs, for any effect; "" removes it. The effect "message" is only this line'),
        value => ({message: resource(value)}),
        (o, ctx) => words(o.message, ctx)
    ),
    onlyWhen: field(
        switchParam('Run only while this level switch (set by the effect set-switch) has this state; null = always').nullable(),
        value => ({when: value ?? undefined}),
        o => o.when
    ),
    source: field(
        z
            .string()
            .min(1)
            .describe('Only for the timing trigger: the name of the room object that is triggered; catalog/events/sources lists the names vanilla uses'),
        source => ({source}),
        o => o.source
    ),
    waves: field(
        z.array(z.string().describe('Wave id')).min(1).describe('Wave ids of the wave list (level/waves, wave_add), in the order they come'),
        (waveIds, {project}) => {
            waveIds.forEach((id, at) => {
                if (!project.waves?.some(row => row.id === id))
                    throw new CommandFailure('NOT_FOUND', 'Wave ' + id + ' not found (read level/waves)', 'args.waves.' + at);
            });
            return {waveIds: [...waveIds]};
        },
        o => o.waveIds
    ),
    spawnDelay: field(
        seconds('Seconds between the wave being called and its enemies appearing. Default 0'),
        (SpawnDelay, _ctx, before) => wavePatch(before, {SpawnDelay}),
        o => o.waveData?.SpawnDelay
    ),
    areaDistance: field(
        z.number().int().min(0).describe('How many room areas away from the players the enemies appear. Default 1; vanilla uses 1-5'),
        (AreaDistance, _ctx, before) => wavePatch(before, {AreaDistance}),
        o => o.waveData?.AreaDistance
    ),
    alarm: field(
        z.boolean().describe('Whether the wave also sounds the alarm. Default false'),
        (TriggerAlarm, _ctx, before) => wavePatch(before, {TriggerAlarm}),
        o => o.waveData?.TriggerAlarm
    ),
    waveText: field(
        text('A line shown on screen when the wave comes; "" removes it'),
        (value, _ctx, before) => wavePatch(before, {IntelMessage: resource(value) ?? 0}),
        (o, ctx) => words(o.waveData?.IntelMessage, ctx)
    ),
    spawnPoint: field(
        z.string().describe('Name of a spawn point object built into a room, from which the wave comes; "" = the usual spawning'),
        (WorldEventObjectFilterSpawnPoint, _ctx, before) => wavePatch(before, {WorldEventObjectFilterSpawnPoint}),
        o => o.waveData?.WorldEventObjectFilterSpawnPoint || undefined
    ),
    enemy: field(
        z.number().int().min(1).describe('Enemy data block id (EnemyID): site_catalog kind enemies lists them with names'),
        (enemyId, {game, data}) => {
            if (!blockFor(game, data, 'Enemy', enemyId))
                throw new CommandFailure('NOT_FOUND', 'Enemy ' + enemyId + ' not found (site_catalog kind enemies)', 'args.enemy');
            return {enemyId};
        },
        o => o.enemyId
    ),
    count: field(
        z.number().int().min(1).max(2147483647).describe('spawn-on-point: how many enemies. step-objective: how many steps the objective advances. Default 1'),
        count => ({count}),
        o => o.count
    ),
    position: field(
        z
            .strictObject({
                room: z.string().describe('Room id, in the same layer and dimension as the event'),
                at: z.array(z.number()).length(3).describe('A point [x,y,z] of that room as map_read "floor/<room id>" gives it, metres')
            })
            .describe('Where: a point of a room. It is stored as a place in the level: set it again after the room is moved'),
        ({room: id, at}, ctx) => {
            const room = ctx.grid().rooms.find(row => row.id === id);
            if (!room) throw new CommandFailure('NOT_FOUND', 'Room ' + id + ' not found; level/rooms lists the rooms', 'args.position.room');
            const zone = placeOf(ctx, room.zoneId, 'position.room');
            if (zone.layer !== ctx.origin.layer || zone.dimension !== ctx.origin.dimension)
                throw bad('position.room', 'The room must be in the same layer and dimension as the event');
            if (!room.tile)
                throw bad('position.room', 'This room has no place in the level yet: its connection to the start room is broken (map_read "problems")');
            const point = turnPoint(at, room.tile.rotation),
                [x, y, z] = roomRoot(room.tile);
            return {position: [x + point[0], y + point[1], z + point[2]]};
        },
        o => (o.position?.some(Boolean) ? {inLevel: o.position} : undefined)
    ),
    object: field(
        z
            .string()
            .min(1)
            .describe(
                'Name of an object built into a vanilla room, which has to be in the level: catalog/events/effects/<effect> lists the names vanilla uses with that effect. For spawn-on-point: enemies appear at it instead of at position. For dimension-flash and dimension-warp: the landing spot, optional'
            ),
        object => ({object}),
        o => o.object
    ),
    on: field(
        z.boolean().describe('lights-zone: on or off. animation: play or reset. nav-marker, light-object, terminal-command: show or hide. Default true'),
        enabled => ({enabled}),
        o => o.enabled
    ),
    seconds: field(
        seconds(
            'lights-cycle: how long the blackout lasts, default 5. lights-zone: how long the change takes, default 0. timer-add: seconds added, default 60. dimension-flash: seconds until the team is brought back, default 10'
        ),
        (value, _ctx, before) => (before.action === 'lights-cycle' ? {blackoutDuration: value} : {seconds: value}),
        o => (o.action === 'lights-cycle' ? o.blackoutDuration : o.seconds)
    ),
    targetZone: field(
        z
            .string()
            .describe(
                'Zone id. Doors: the zone whose entry door it is, also one of another layer in reality. Zone lights: a zone of the same layer and dimension'
            ),
        (id, ctx, before) => {
            const place = placeOf(ctx, id, 'targetZone'),
                door = before.action.endsWith('-door');
            if (place.dimension !== ctx.origin.dimension || (place.layer !== ctx.origin.layer && (!door || ctx.behavior || place.dimension !== 0)))
                throw bad(
                    'targetZone',
                    door && !ctx.behavior
                        ? 'The door must be in the same dimension as the event, or in another layer of reality when the event is in reality'
                        : 'The zone must be in the same layer and dimension as the event'
                );
            return {targetZone: place.index, doorLayer: place.layer === ctx.origin.layer ? undefined : place.layer};
        },
        (o, ctx) => zoneIdAt(ctx, o.doorLayer ?? ctx.origin.layer, ctx.origin.dimension, o.targetZone) ?? o.targetZone
    ),
    startScan: field(
        z
            .string()
            .describe(
                'For the effect scan: id of a scan placed in the level (map_read "scans", scan_add). A scan that an event starts waits for it instead of being there from the start'
            ),
        sceneScanId => ({sceneScanId}),
        o => o.sceneScanId
    ),
    fixedScanPoints: field(
        z.boolean().describe('Let the scan use the scan points built into the zone. Default false'),
        staticPoints => ({staticPoints}),
        o => o.staticPoints || undefined
    ),
    fog: field(
        z
            .number()
            .int()
            .min(1)
            .describe('Fog preset (FogSettings block id): map_fields with the exact id WardenObjective.FogTransitionDataOnGotoWin lists them'),
        (fogId, {game, data}) => {
            if (!blockFor(game, data, 'FogSettings', fogId)) throw new CommandFailure('NOT_FOUND', 'Fog preset ' + fogId + ' not found', 'args.fog');
            return {fogId, fog: undefined};
        },
        o => o.fogId
    ),
    fogValues: field(
        fogValuesParam,
        (values, {game, data}, before) => {
            const base =
                before.fog ?? blockFor(game, data, 'FogSettings', before.fogId || (nativeNumber(nativeObject(game.level.Expedition)?.FogSettings) ?? 0));
            if (!base) throw bad('fogValues', 'Give fog too: the preset these values start from');
            const own = deepCopyForgeJson(base) as NativeBlock;
            writeNativeFog(own, {...readNativeFog(base), ...values});
            return {fog: own};
        },
        (o, {game}) => {
            const own = game.blocks.FogSettings?.find(row => row.persistentID === o.fogId);
            return own && readNativeFog(own);
        }
    ),
    transition: field(
        seconds('Seconds the fog change takes. Default 3'),
        fogTransition => ({fogTransition}),
        o => o.fogTransition
    ),
    cycle: field(
        z
            .strictObject({
                slot: z.number().int().min(0).max(3).describe('Slot 0-3: stop-cycle stops the cycle of the same slot. Default 0').optional(),
                states: z.number().int().min(-1).describe('How many times the fog switches; -1 (default) = until stopped').optional(),
                seconds: z.number().positive().max(nativeSingleMax).describe('Seconds of each state. Default 30').optional(),
                startDelay: seconds('Seconds before the first switch. Default 0').optional()
            })
            .describe('The repetition of fog-cycle; stop-cycle uses only slot'),
        (cycle, _ctx, before) => ({cycle: {...(before.cycle ?? cycleDefault), ...cycle}}),
        o => o.cycle
    ),
    terminalCommand: field(
        z
            .number()
            .int()
            .min(1)
            .max(43)
            .describe('Which command of the terminal; catalog/events/terminalCommands lists them (38-42 = its own commands 1-5). Default 38'),
        terminalCommand => ({terminalCommand}),
        o => o.terminalCommand
    ),
    usage: field(
        z.enum(['repeatable', 'once', 'onceThenRemoved']).describe('How often the shown command can run. Default repeatable'),
        value => ({terminalRule: usages.indexOf(value)}),
        o => usages[o.terminalRule ?? 0]
    ),
    dimension: field(
        z.string().describe('Dimension id (level/dimensions), or "reality"'),
        (id, {game}) => {
            const found = id === 'reality' ? {index: 0} : game.bindings.dimensions[id];
            if (!found)
                throw new CommandFailure(
                    'NOT_FOUND',
                    'Dimension ' + id + ' not found; level/dimensions lists them, "reality" is the way back',
                    'args.dimension'
                );
            return {dimension: found.index, landingZone: undefined};
        },
        (o, {game}) => (o.dimension ? (Object.entries(game.bindings.dimensions).find(([, row]) => row.index === o.dimension)?.[0] ?? o.dimension) : 'reality')
    ),
    landingZone: field(
        z.string().describe('Zone id of that dimension where the team lands; omitted = where the game puts it'),
        (id, ctx, before) => {
            const place = placeOf(ctx, id, 'landingZone');
            if (place.dimension !== before.dimension) throw bad('landingZone', 'The landing zone must be in the dimension the effect goes to');
            return {landingZone: place.index};
        },
        (o, ctx) => (o.landingZone === undefined ? undefined : (zoneIdAt(ctx, ctx.origin.layer, o.dimension ?? 0, o.landingZone) ?? o.landingZone))
    ),
    clearDimension: field(
        z.boolean().describe('Remove the enemies there first. Default false'),
        clearDimension => ({clearDimension}),
        o => o.clearDimension || undefined
    ),
    returnMessage: field(
        text('A line shown when the team is brought back'),
        value => ({returnMessage: resource(value)}),
        (o, ctx) => words(o.returnMessage, ctx)
    ),
    title: field(
        text('Heading of the sub-objective'),
        value => ({header: resource(value)}),
        (o, ctx) => words(o.header, ctx)
    ),
    text: field(
        text('Text of the sub-objective'),
        value => ({subObjective: resource(value)}),
        (o, ctx) => words(o.subObjective, ctx)
    ),
    sound: field(
        z.number().int().min(1).max(4294967295).describe('Game sound event id (site_catalog kind sounds)'),
        soundId => ({soundId, subtitleId: 0, audioClip: undefined, audioSource: undefined}),
        o => o.soundId || undefined
    ),
    subtitle: field(
        z.number().int().min(0).describe('Text block id of the subtitle shown with the sound; 0 = none'),
        subtitleId => ({subtitleId}),
        o => o.subtitleId || undefined
    ),
    audio: field(
        z.string().describe("Id of one of the player's own sounds (catalog/ownSounds). Only at the behavior timings (enterZone, leaveZone, terminalLogin…)"),
        (id, {clip}) => {
            if (!clip) throw new CommandFailure('NOT_FOUND', 'Own sound ' + id + ' not found on this computer', 'args.audio');
            return {audioClip: clip, audioSource: 'mine', soundId: 0, subtitleId: 0};
        },
        o => o.audioClip?.reference.id
    ),
    dialogue: field(
        z.number().int().min(1).describe('Character line id (PlayerDialog block id): catalog/dialogues lists them'),
        dialogueId => ({dialogueId}),
        o => o.dialogueId
    ),
    targetLayer: field(
        z.literal([0, 1, 2]).describe('Layer whose objective is completed: 0 main, 1 secondary, 2 overload'),
        layer => ({layer, doorLayer: layer}),
        o => o.doorLayer ?? o.layer
    ),
    achievement: field(
        z.string().describe('Achievement key; catalog/events/achievements lists them'),
        (achievementKey, {data}) => {
            if (!nativeAchievementKeys(data).includes(achievementKey))
                throw new CommandFailure('NOT_FOUND', 'Achievement ' + achievementKey + ' not found (catalog/events/achievements)', 'args.achievement');
            return {achievementKey};
        },
        o => o.achievementKey
    ),
    switch: field(
        switchParam('The level switch that set-switch sets'),
        switchState => ({switchState}),
        o => o.switchState
    ),
    radius: field(
        z.number().positive().max(nativeSingleMax).describe('Metres within which enemies hear the noise. Default 50'),
        noiseRadius => ({noiseRadius}),
        o => o.noiseRadius
    ),
    radiusMin: field(
        z.number().min(0).max(nativeSingleMax).describe('Enemies nearer than this many metres do not hear it. Default 0'),
        noiseRadiusMin => ({noiseRadiusMin}),
        o => o.noiseRadiusMin || undefined
    ),
    startWave: field(
        z.string().describe('The wave start-wave calls: an id of catalog/waves, or a wave id of level/waves'),
        (id, {waves}) => {
            const row = waves?.find(entry => entry.address === id) ?? waves?.find(entry => !entry.assignment && entry.composition?.id === id);
            if (!row) throw new CommandFailure('NOT_FOUND', 'Wave ' + id + ' not found; catalog/waves lists the waves', 'args.startWave');
            if (row.unreadable) throw new CommandFailure('FAILED', row.unreadable, 'args.startWave');
            return {waveResource: {host: row.host, ordinal: row.ordinal}};
        },
        ({waveResource}) => (waveResource?.host.startsWith(libraryWaveLocator('')) ? waveResource.host.slice(libraryWaveLocator('').length) : waveResource)
    )
} as const satisfies Record<string, FieldSpec>;
export type EffectField = keyof typeof effectFieldSpecs;
export type EffectValues = {[K in EffectField]?: unknown};
const usages: string[] = ['repeatable', 'once', 'onceThenRemoved'];
const cycleDefault = {slot: 0, states: -1, seconds: 30, startDelay: 0};
export const effectFieldNames = Object.keys(effectFieldSpecs) as EffectField[];
export const effectFieldParams = Object.fromEntries(effectFieldNames.map(name => [name, effectFieldSpecs[name].param.optional()])) as unknown as {
    [K in EffectField]: z.ZodOptional<z.ZodType>;
};

const common: readonly EffectField[] = ['delay', 'message', 'onlyWhen', 'source'];
const waveFields: readonly EffectField[] = ['waves', 'spawnDelay', 'areaDistance', 'alarm', 'waveText', 'spawnPoint'];
/** The settings each effect uses beside the common ones; `needs` are the ones it cannot run without (`a|b` = one of them). */
const effectUse: Readonly<Record<string, {fields: readonly EffectField[]; needs?: readonly string[]}>> = {
    reinforcements: {fields: waveFields, needs: ['waves']},
    'stop-wave': {fields: []},
    'spawn-on-point': {fields: ['enemy', 'count', 'object', 'position'], needs: ['enemy', 'object|position']},
    noise: {fields: ['radius', 'radiusMin']},
    'start-wave': {fields: ['startWave'], needs: ['startWave']},
    'open-door': {fields: ['targetZone'], needs: ['targetZone']},
    'unlock-door': {fields: ['targetZone'], needs: ['targetZone']},
    'lock-door': {fields: ['targetZone'], needs: ['targetZone']},
    scan: {fields: ['startScan', 'fixedScanPoints'], needs: ['startScan']},
    'lights-off': {fields: []},
    'lights-on': {fields: []},
    'lights-cycle': {fields: ['seconds']},
    'lights-zone': {fields: ['targetZone', 'on', 'seconds'], needs: ['targetZone']},
    'lights-zone-toggle': {fields: ['targetZone'], needs: ['targetZone']},
    fog: {fields: ['fog', 'fogValues', 'transition'], needs: ['fog|fogValues']},
    'fog-cycle': {fields: ['fog', 'fogValues', 'transition', 'cycle'], needs: ['fog|fogValues']},
    'stop-cycle': {fields: ['cycle']},
    animation: {fields: ['object', 'on'], needs: ['object']},
    'nav-marker': {fields: ['object', 'on'], needs: ['object']},
    'light-object': {fields: ['object', 'on'], needs: ['object']},
    'terminal-command': {fields: ['object', 'terminalCommand', 'on', 'usage'], needs: ['object']},
    'dimension-flash': {fields: ['dimension', 'seconds', 'landingZone', 'object', 'clearDimension', 'returnMessage'], needs: ['dimension']},
    'dimension-warp': {fields: ['dimension', 'landingZone', 'object', 'clearDimension'], needs: ['dimension']},
    'clear-dimension': {fields: ['dimension'], needs: ['dimension']},
    sound: {fields: ['sound', 'subtitle', 'audio'], needs: ['sound|audio']},
    dialogue: {fields: ['dialogue'], needs: ['dialogue']},
    message: {fields: [], needs: ['message']},
    'sub-objective': {fields: ['title', 'text'], needs: ['title|text']},
    'step-objective': {fields: ['count']},
    'timer-add': {fields: ['seconds']},
    'reset-timer': {fields: []},
    'complete-objective': {fields: ['targetLayer'], needs: ['targetLayer']},
    win: {fields: []},
    'win-on-death': {fields: []},
    achievement: {fields: ['achievement'], needs: ['achievement']},
    'set-switch': {fields: ['switch'], needs: ['switch']},
    'event-break': {fields: []}
};
export const effectNames = Object.keys(effectUse) as [string, ...string[]];
/** What only the native event lists can hold; a timing exported as a behavior has no place for it. */
const nativeOnly: readonly EffectField[] = ['object', 'landingZone', 'clearDimension', 'returnMessage', 'fogValues', 'subtitle', 'source', 'fixedScanPoints'];
const inBehavior = (action: string) => (zoneEventActions as readonly string[]).includes(action);
export const effectFieldsOf = (action: string, behavior: boolean): EffectField[] =>
    [...common, ...(effectUse[action]?.fields ?? [])].filter(name => (behavior ? !nativeOnly.includes(name) : name !== 'audio'));
/** What the event dialog starts a new effect with. */
function effectDefaults(action: string): Partial<ControlEventOptions> {
    return {
        ...(action === 'timer-add' ? {seconds: 60} : action === 'dimension-flash' ? {seconds: 10} : action === 'lights-zone' ? {seconds: 0} : {}),
        ...(action === 'spawn-on-point' || action === 'step-objective' ? {count: 1} : {}),
        ...(['lights-zone', 'animation', 'nav-marker', 'light-object', 'terminal-command'].includes(action) ? {enabled: true} : {}),
        ...(action === 'terminal-command' ? {terminalCommand: 38, terminalRule: 0} : {}),
        ...(action === 'fog-cycle' || action === 'stop-cycle' ? {cycle: {...cycleDefault}} : {}),
        ...(action === 'noise' ? {noiseRadius: noiseRadiusDefault, noiseRadiusMin: 0} : {}),
        ...(action === 'reinforcements' ? {waveData: {AreaDistance: 1, SpawnDelay: 0, TriggerAlarm: false}} : {})
    };
}
/** The effect with the given settings written over what it had; a new effect (or a change to another one) starts from the dialog's defaults. */
export function effectOptions(ctx: EffectContext, action: string, values: EffectValues, before: ControlEventOptions | null): ControlEventOptions {
    if (ctx.behavior && !inBehavior(action))
        throw bad(
            'effect',
            `The effect ${action} is not available at the behavior timings (${Object.keys(behaviorWhen).join(', ')}); there: ${zoneEventActions.join(', ')}`
        );
    if (!ctx.behavior && behaviorOnlyActions.has(action))
        throw bad(
            'effect',
            `The effect ${action} runs only at the behavior timings (${Object.keys(behaviorWhen).join(', ')})` +
                (action === 'start-wave' ? '; here use reinforcements' : '')
        );
    const allowed = effectFieldsOf(action, ctx.behavior),
        given = effectFieldNames.filter(name => values[name] !== undefined);
    const stray = given.find(name => !allowed.includes(name));
    if (stray) throw bad(stray, `The effect ${action} does not use ${stray} here; it uses ${allowed.join(', ')}`);
    const same = before?.action === action;
    let options: ControlEventOptions = {
        ...effectDefaults(action),
        ...(same ? before : before ? {effectId: before.effectId, delay: before.delay, message: before.message, when: before.when, source: before.source} : {}),
        action,
        project: ctx.project,
        zoneIndex: ctx.origin.index,
        layer: ctx.origin.layer
    };
    // At a behavior timing `layer` itself is the layer the effect completes; in a native list it is always the list's own layer.
    if (same && before && ctx.behavior) options.layer = before.layer;
    for (const name of given) options = {...options, ...(effectFieldSpecs[name] as FieldSpec).write(values[name] as never, ctx, options)};
    if (action === 'complete-objective' && !ctx.behavior) options.layer = ctx.origin.layer;
    // On a change the effect already holds what it needs; what is missing on a new one is named with every way to give it.
    if (!same)
        for (const row of effectUse[action]?.needs ?? []) {
            const ways = row.split('|').filter(name => allowed.includes(name as EffectField));
            if (!ways.some(name => values[name as EffectField] !== undefined)) throw bad(ways[0]!, `The effect ${action} needs ${ways.join(' or ')}`);
        }
    return options;
}
/** The native events of an effect, carrying the trigger value the list runs them at. */
export function encodeEffect(ctx: EffectContext, options: ControlEventOptions, trigger: number): NativeBlock[] {
    try {
        return controlEvents(ctx.game, ctx.data, ctx.origin.layoutId, options).map(event => ({...event, Trigger: trigger}));
    } catch (error) {
        if (error instanceof CommandFailure) throw error;
        throw new CommandFailure('FAILED', errorMessage(error), 'args.effect');
    }
}
/** An effect in the words event_add takes. */
export function effectView(options: ControlEventOptions, ctx: EffectContext): Record<string, unknown> {
    return {
        effect: options.action,
        ...Object.fromEntries(
            effectFieldsOf(options.action, ctx.behavior).flatMap(name => {
                const value = (effectFieldSpecs[name] as FieldSpec).read(options, ctx);
                return value === undefined ? [] : [[name, value]];
            })
        )
    };
}

/** Which vanilla event types name a room object, so the names vanilla uses can be offered per effect. */
const objectTypes: Readonly<Record<string, readonly number[]>> = {
    'spawn-on-point': [16],
    animation: [15],
    'nav-marker': [17],
    'light-object': [15, 17, 23],
    'terminal-command': [21],
    'dimension-flash': [7, 8],
    'dimension-warp': [7, 8]
};
/** `catalog/events`: everything the event commands take, read from the same tables they check against. */
export function eventCatalog(game: NativeEditingDocument, data: NativeGameData) {
    return {
        effects: effectActionGroups.flatMap(([group, actions]) =>
            actions.map(id => {
                const definition = terminalActions.find(row => row[0] === id)!,
                    native = !behaviorOnlyActions.has(id);
                return {
                    id,
                    name: t(definition[1] as never),
                    group: t(group as never),
                    uses: effectFieldsOf(id, !native),
                    needs: effectUse[id]?.needs ?? [],
                    where: native ? (inBehavior(id) ? 'every timing' : 'every timing except the behavior timings') : 'only the behavior timings',
                    ...(objectTypes[id] ? {objects: sceneObjectNames(game, data, objectTypes[id])} : {})
                };
            })
        ),
        settings: effectFieldNames.map(id => ({id, about: effectFieldSpecs[id].param.description ?? ''})),
        timings: eventTimings.map(row => ({...row, needs: [...row.needs], ...(row.id in behaviorWhen ? {behavior: true} : {})})),
        terminalCommands: mapControlChoices('map-effect-fields.terminalCommand').map(row => ({id: Number(row.value), name: row.label})),
        achievements: nativeAchievementKeys(data).map(id => ({id})),
        sources: triggerSourceNames(game, data).map(id => ({id}))
    };
}
