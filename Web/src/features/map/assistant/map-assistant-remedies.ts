import type {ProblemRemedy} from '../../../shared/editor/assistant/assistant-workshop.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {parseObjectiveKey} from '../../../forge/map/map-objective-zones.ts';
import {bulkheadDoorZone, zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {decodeSelection, type MapSelection} from '../state/map-selection.ts';

/** What a remedy can know about a problem: its code, the object it is on, and that object's zone and objective layer. */
interface Fault {
    code: string;
    at: MapSelection | null;
    zone?: string;
    /** The objective the problem is about, as the tools take it. */
    objective?: {layer: 0 | 1 | 2; chain?: string};
}
type Remedies = (fault: Fault) => ProblemRemedy[];
const call = (tool: string, args?: Record<string, unknown>): ProblemRemedy => (args && Object.keys(args).length ? {tool, args} : {tool});
const zone = ({zone: id}: Fault) => (id ? {zone: id} : {});
const id = ({at}: Fault) => (at ? {id: at.id} : {});
const read = (path: string) => call('map_read', {path});
const fields = (fault: Fault, query: string) => call('map_fields', {query, ...fault.objective});

/** The tools that change one placed object, by what it is. */
const moves: Partial<Record<MapSelection['type'], string>> = {
    enemy: 'enemy_move',
    'fixed-item': 'item_move',
    model: 'model_set',
    'interaction-point': 'interaction_set',
    'trigger-zone': 'trigger_set',
    'system-object': 'sentry_set',
    'dimension-landing': 'landing_set'
};
const removes: Partial<Record<MapSelection['type'], string>> = {
    enemy: 'enemy_remove',
    'fixed-item': 'item_remove',
    model: 'model_remove',
    'interaction-point': 'interaction_remove',
    'trigger-zone': 'trigger_remove',
    'system-object': 'systemObject_remove',
    'dimension-landing': 'landing_remove',
    'enemy-budget': 'enemy_removeZoneRule',
    'model-rule': 'modelRule_remove'
};
const move: Remedies = fault => {
    const tool = fault.at && moves[fault.at.type];
    return tool ? [...(fault.at!.roomId ? [read('floor/' + fault.at!.roomId)] : []), call(tool, id(fault))] : [];
};
const remove: Remedies = fault => {
    const tool = fault.at && removes[fault.at.type];
    return tool ? [call(tool, id(fault))] : [];
};
const chooseZones: Remedies = fault => [call('objective_setPlacements', fault.objective)];
const form: Remedies = fault => [call('objective_setForm', fault.objective)];
const reactorWave: Remedies = fault => [read('objectiveRounds'), call('reactorWave_set', fault.objective)];
const door: Remedies = fault => {
    const target = fault.at?.type === 'door' ? {door: fault.at.id} : {};
    return [call('door_setCondition', target), call('door_setLocks', target)];
};
const waves: Remedies = fault => [
    read('level/waves'),
    call('wave_set', fault.at?.type === 'level-row' ? {wave: fault.at.id.slice(fault.at.id.indexOf('/') + 1)} : {})
];
const behavior: Remedies = () => [read('catalog/behaviors'), call('behavior_replace'), call('behavior_remove')];
const mechanism: Remedies = () => [read('level/features'), call('mechanism_setSlot')];

/** The map tools that settle each kind of problem, first match first. A problem with no row is one the tools cannot settle: a check of the
 *  game's own data, or one whose message is only information. */
const table: readonly (readonly [RegExp, Remedies])[] = [
    [/^(rundown:)?menu-slot/, () => [call('rundown_setPackage')]],
    [/^(rundown:)?package-identity/, () => [call('rundown_setPackage')]],
    [/^(rundown:)?(level-required|no-expedition|empty)/, () => [call('level_add'), call('level_setExport')]],
    // Objectives (`map-objective-checks.ts`)
    [/^objective-event-/, fault => [call('objective_repairEvents', fault.objective)]],
    [/^objective-(missing|type)$/, fault => [call('objective_setType', fault.objective)]],
    [
        /^objective-(reactor-room|hsu-activation-room)$/,
        () => [call('map_read', {path: 'catalog/rooms', query: 'objective'}), call('room_add'), call('room_replaceTemplate')]
    ],
    [/^objective-item-allocation$/, fault => [call('zone_setItemRuleAttached', zone(fault)), ...chooseZones(fault)]],
    [/^objective-generators-missing$/, () => [read('catalog/devices'), call('missionDevice_add', {device: 'generator'})]],
    [/^objective-(terminal-unavailable|terminals-missing|uplink-terminal-unavailable)$/, fault => [call('terminal_add', zone(fault))]],
    [/^objective-reactor-verify-terminal$/, fault => [call('terminal_add', zone(fault)), ...reactorWave(fault)]],
    [
        /^objective-(zone-|item-zones-auto|download-zone-auto|hsu-missing|hsu-zone-auto|reactor-zone-auto|generator-cluster|power-cell-supply|uplink-)/,
        chooseZones
    ],
    [/^objective-reactor-waves$/, fault => [call('reactorWave_add', fault.objective)]],
    [/^(objective-)?reactor-/, reactorWave],
    [/^objective-round-/, fault => [read('objectiveRounds'), call('objective_setRound', fault.objective)]],
    [/^objective-(item-missing|retrieve-items)$/, fault => [read('catalog/items'), ...form(fault)]],
    [/^objective-(retrieve-unmarked|hsu-item-source|sequence-filter)$/, fault => [...form(fault), fields(fault, 'WardenObjective')]],
    [
        /^objective-(count-|terminal-count|item-count|item-capacity|terminal-command|power-cell-count|survival-|download-)/,
        fault => [...form(fault), fields(fault, 'WardenObjective')]
    ],
    [/^generator-fog-duration$|^generator-objective-count$|^item-objective-count$/, form],
    [/^objective-(command-empty|terminal-placement)$/, fault => [...form(fault), ...chooseZones(fault)]],
    [/^item-objective-/, fault => [read('catalog/items'), ...form(fault)]],
    [/^objective-start-item/, () => [read('catalog/items'), call('objective_setForm')]],
    // Doors, keys and bulkheads
    [/^door-sealed-no-opener$/, fault => [call('event_add', {effect: 'unlock-door', ...targetZone(fault)}), ...door(fault)]],
    [/^door-(opener|password)-behind$/, fault => [read('events'), call('terminal_setLock'), ...door(fault)]],
    [/^door-(sealed-key|combination|apex-condition)$|^door_contract$/, door],
    [/^key-behind-door$|^behind-door$/, fault => [call('key_set', fault.at?.type === 'key' ? id(fault) : {}), ...door(fault)]],
    [/^door[-_]unattached$/, fault => [call('room_reattach'), ...door(fault)]],
    [/^bulkhead-key|^bulkhead_key/, fault => [call('bulkheadKey_add', zone(fault)), call('bulkheadKey_move')]],
    [/^bulkhead-(controller|entrance)/, fault => [call('zone_setBulkheadController', zone(fault))]],
    [/^bulkhead-(door-no-opener|unlock-ignored)$/, fault => [...door(fault), call('zone_setBulkheadController', zone(fault))]],
    [/^error-alarm-no-shutoff$/, fault => [call('event_add', {effect: 'stop-wave'}), ...door(fault)]],
    [/^scan-no-rounds$/, () => [read('catalog/scans'), call('scan_set')]],
    [/^terminal-command-|^terminal-start-state$/, fault => [call('terminalCommand_set', zone(fault)), call('terminal_setStart', zone(fault))]],
    [/^terminal-forbidden$/, fault => [fields(fault, 'ForbidTerminalsInZone'), call('terminal_remove', zone(fault))]],
    [/^password-/, fault => [call('map_read', {path: 'catalog/objects', query: 'terminal'}), call('terminal_setLock', zone(fault))]],
    [/^event-target-missing$/, () => [read('events'), call('event_set'), call('event_remove')]],
    [/^pickup-/, door],
    [/^battery-allocation$/, fault => [call('door_setPower', fault.at?.type === 'door' ? {door: fault.at.id} : {})]],
    // Rooms and zones
    [/^room-(too-close|too-far|detached|unplaced|door-blocked|connection|bulkhead-source|generation)|^connect(ion|or)-/, roomTools],
    [/^room-(area|native|standalone)|^room_unlocatable$|^room_parts_changed$/, fault => [call('room_replaceTemplate', roomArg(fault))]],
    [/^zone-(empty|disconnected|unreachable)|^zone_parent_required$/, fault => [call('room_add', zone(fault)), call('zone_remove', zone(fault))]],
    [/^terminal-capacity|^uplink-terminal-zone-forbidden$/, fault => [call('terminal_remove', zone(fault)), call('room_add', zone(fault))]],
    [/^item_no_terminal/, fault => [call('terminal_add', zone(fault))]],
    // Start, extraction, dimensions
    [/^entry-landing|^entry_landing/, () => [call('entryLanding_set')]],
    [/^entry_missing$|^entry-(required|room|duplicate|functional|shaft)/, () => [read('catalog/entries'), call('room_replaceTemplate')]],
    [/^extraction|^exit_missing$/, () => [call('extraction_useRoom'), call('extraction_move'), call('extraction_useElevator')]],
    [/^dimension[-_]landing/, fault => [read('level/rooms'), call('landing_add'), ...move(fault)]],
    [/^journey:/, () => [call('dimension_addJourney'), call('dimension_setCountdown')]],
    [/^dimension_sandstorm_indoor$/, () => [call('dimension_setWeather')]],
    // Waves and enemies
    [
        /^wave_host_missing$/,
        fault => [call('wave_set', {...(fault.at?.type === 'level-row' ? {wave: fault.at.id.slice(fault.at.id.indexOf('/') + 1)} : {}), removeMissing: true})]
    ],
    [/^wave_|wave_/, waves],
    [/^enemy-version|^enemy-library|^enemy_type_variant_missing$/, () => [read('catalog/enemies'), call('enemy_useWork')]],
    [/^fixed_enemy_/, fault => [read('catalog/enemies'), call('enemy_set', id(fault)), ...remove(fault)]],
    [/^enemy_budget|enemyBudget|^native-allocation|^zone-enemy-unresolved/, fault => [call('enemy_setZoneRule', budget(fault)), ...remove(fault)]],
    [/^alarm_/, fault => [read('events'), ...door(fault)]],
    // Behaviors, mechanisms, level values
    [/^behavior_unmounted$|^behavior-unmounted/, () => [call('behavior_mount'), call('behavior_remove')]],
    [/^mount_/, () => [read('catalog/behaviors'), call('behavior_unmount'), call('behavior_mount')]],
    [/^message_/, () => [read('level/features'), call('mechanism_setMessage')]],
    [/^feature_/, mechanism],
    [/^variable/, fault => [read('level/variables'), call('behavior_bindVariable'), call('levelVariable_set', id(fault))]],
    [/^behavior|^level_resource_|^native-behavior/, behavior],
    // Placed objects
    [/^equipment:fixed-source|^fixed_item_unknown$|^item_missing$/, fault => [read('catalog/equipment'), call('item_setSource', id(fault)), ...remove(fault)]],
    [/^equipment:/, () => [read('catalog/equipment'), call('rundown_setLoadout')]],
    [/^sentry-tool|^sentry_gear/, fault => [read('catalog/sentries'), call('sentry_set', id(fault))]],
    [/^fixed_object_|^fixed_task_/, fault => [read('catalog/devices'), call('missionDevice_setRole', id(fault)), ...remove(fault)]],
    [/^fixed_sack/, () => [call('sack_set'), call('sack_remove')]],
    [/^fixed_(item|container)_/, fault => [call('item_set', id(fault)), ...remove(fault)]],
    [/^scan_coverage/, () => [read('level/scanCoverage'), call('scan_setCoverage')]],
    [/^image|image_|^sign_/, fault => [read('catalog/images'), call('model_set', id(fault)), ...remove(fault)]],
    [
        /outside-footprint|outside-room|outside|ground-unverified|interaction_point|position_range|vector|size|trigger|placed_model/,
        fault => [...move(fault), ...remove(fault)]
    ],
    [
        /text/,
        fault => [
            ...(fault.at?.type === 'terminal' || fault.at?.type === 'terminal-command' ? [call('terminalCommand_set', zone(fault))] : []),
            ...remove(fault)
        ]
    ]
];
function targetZone(fault: Fault) {
    return fault.zone ? {targetZone: fault.zone} : {};
}
function roomArg({at}: Fault) {
    const room = at?.type === 'room' ? at.id : at?.roomId;
    return room ? {room} : {};
}
function budget(fault: Fault) {
    return fault.at?.type === 'enemy-budget' ? id(fault) : {};
}
function roomTools(fault: Fault) {
    const room = roomArg(fault);
    return [
        call('room_reattach', room),
        call('room_setAltitude', room),
        call('room_replaceTemplate', room),
        call('room_remove', room.room ? {rooms: [room.room]} : {})
    ];
}

/** The code inside a problem's id: the level check's rows keep it as the second entry of a JSON list, the others as a part between colons. */
function codesOf(problem: EditorProblem): string[] {
    const own = (problem as {code?: unknown}).code;
    if (typeof own === 'string') return [own];
    const list = problem.id.indexOf('[');
    if (list >= 0)
        try {
            const row: unknown = JSON.parse(problem.id.slice(list));
            if (Array.isArray(row) && typeof row[1] === 'string') return [row[1]];
        } catch {
            /* not a row of the level check */
        }
    const parts = problem.id.split(':');
    return parts.map((_, index) => parts.slice(index).join(':'));
}

function zoneOfSelection(project: MapProject, at: MapSelection): string | undefined {
    if (at.type === 'zone') return at.id;
    if (at.type === 'door') return bulkheadDoorZone(project, at.id) ?? zoneForDoor(project, at.id) ?? undefined;
    // A terminal keeps its zone where other objects keep their room.
    if (at.type === 'terminal') return at.roomId;
    return at.zoneId ?? project.rooms.find(room => room.id === (at.type === 'room' ? at.id : at.roomId))?.zoneId;
}
/** `project` is null on a Rundown page: what a problem says about an object of a level is then left out. */
export function mapRemedies(project: MapProject | null, problem: EditorProblem): ProblemRemedy[] {
    const at = project && problem.field?.object ? decodeSelection(problem.field.object) : null,
        zoneId = project && at ? zoneOfSelection(project, at) : undefined,
        context = at?.type === 'objective' ? parseObjectiveKey(at.id) : null,
        objective = context && {layer: context.layer, ...(context.chainId ? {chain: context.chainId} : {})};
    for (const code of codesOf(problem)) {
        const row = table.find(([pattern]) => pattern.test(code));
        if (row) return row[1]({code, at, ...(zoneId ? {zone: zoneId} : {}), ...(objective ? {objective} : {})});
    }
    return [];
}
