import {behaviorDocument} from '../../../forge/behavior-library.ts';
import {behaviorDisplayName} from '../../../forge/behavior-name.ts';
import {openMountedBehavior} from '../../../shared/editor/assistant/open-behavior.ts';
import {hasMessage, t} from '../../../shared/i18n/i18n.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import {
    commandRefused,
    recordOf,
    summaryBytes,
    textOf,
    toolDone,
    toolRefused,
    workshopRun,
    type AssistantToolResult,
    type AssistantWorkshop
} from '../../../shared/editor/assistant/assistant-workshop.ts';
import {errorMessage} from '../../../forge/json.ts';
import {mapExportReads} from './map-export-commands.ts';
import {mapLevelTransferReads} from './map-level-transfer-commands.ts';
import {isTextResource} from '../../../forge/text-resource.ts';
import {mapAssistantTools} from '../../../forge/map/commands/map-assistant-tools.ts';
import type {MapCommandTarget} from '../../../forge/map/commands/map-command-context.ts';
import {zoneNamedTitle} from '../../../forge/map/map-zone-alias.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {levelProjection, levelText} from './map-level-projection.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {serializeRundown} from '../../../forge/map/map-rundown.ts';
import {createMapReader} from '../state/map-reader.ts';
import {mapAssistantView} from './map-assistant-view.ts';
import {mapRemedies} from './map-assistant-remedies.ts';
import {levelWorkId} from './map-assistant-catalog.ts';
import {settingById, settingName} from '../../../forge/map/commands/map-settings.ts';
import {readSettings} from '../../../forge/map/commands/map-settings-read.ts';
import {loadSpawnData} from '../state/map-panel-data.ts';
import type {MapSelection} from '../state/map-selection.ts';
import type {MapState} from '../state/map-state.ts';

/** The map workshop for page commands: tool calls run as page commands on the open level, the touched object is selected and framed. */
const stepText = (key: string, values?: Record<string, string | number>) => t(('mapEditor.assistantStep.' + key) as never, values as never);
/** 读不到玩家作品名单时步骤行改显示编号，原因进提示，不当成没有作品。 */
const reportWorksError = (error: unknown): never[] => {
    notify(errorMessage(error), {id: 'map-assistant-works'});
    return [];
};
const namedRooms = 3;
const blockLabel = (type: string) =>
    hasMessage('map.nativeBlocks.type.' + type)
        ? t(('map.nativeBlocks.type.' + type) as never)
        : hasMessage('mapEditor.assistantStep.block.' + type)
          ? stepText('block.' + type)
          : type;
const layerName = (layer: unknown) => stepText('objectiveLayer.' + (layer === 1 || layer === 2 ? layer : 0));

/** The step line of one call, in the author's words: which room, zone, door or key it concerns, by the name the map shows. `project` is the level
 *  before the call, so what the call removes is still named. An id the level does not have reads "a room" / "a zone": the call fails and says so. */
function stepLine(state: MapState, works: readonly {id: string; name: string}[], name: string, input: Record<string, unknown>): string {
    const {project, nativeTemplates} = state.doc;
    const roomOf = (find: (row: MapProject['rooms'][number]) => boolean) => {
        const row = project?.rooms.find(find);
        return project && row ? roomTitle(project, row, nativeTemplates) : stepText('someRoom');
    };
    const room = (id: unknown) => roomOf(row => row.id === id);
    const zone = (id: unknown) => (project?.zones.some(row => row.id === id) ? zoneNamedTitle(project, textOf(id)) : stepText('someZone'));
    const door = (id: unknown) => project?.doors.find(row => row.id === id)?.name || stepText('someDoor');
    const key = (id: unknown) => project?.pickups.find(row => row.id === id)?.name || stepText('someKey');
    /** The setting with the object it belongs to, as the panel shows it: "Zone 3 · Relative weight". Settings of the whole level carry no owner. */
    const settingLabel = (input: Record<string, unknown>) => {
        try {
            const setting = settingById(textOf(input.setting)),
                label = settingName(setting);
            switch (setting.scope) {
                case 'zone':
                    return zone(input.zone) + ' · ' + label;
                case 'block':
                    return setting.block === 'ExpeditionBalance' && input.block === undefined
                        ? label
                        : blockLabel(setting.block) + ' ' + String(input.block ?? '') + ' · ' + label;
                case 'objective':
                    return layerName(input.layer) + (input.chain ? ' ' + textOf(input.chain) : '') + ' · ' + label;
                case 'warp':
                    return textOf(input.dimension) + ' · ' + label;
                default:
                    return label;
            }
        } catch {
            return stepText('someSetting');
        }
    };
    const entry = (index: unknown) => (typeof index === 'number' ? index + 1 : 0);
    const area = (id: unknown) => project?.teleportAreas?.find(row => row.id === id || row.name === id)?.name || textOf(id) || stepText('someTarget');
    const sackRoom = (id: unknown) => roomOf(row => !!row.respawnSacks?.some(sack => sack.id === id));
    const ruleZone = (id: unknown) => zone(project?.zones.find(row => row.enemies.some(rule => rule.id === id))?.id);
    const deviceName = (device: unknown) => t(('mapProject.fixed_object_label_' + textOf(device).replace('-', '_')) as never);
    switch (name) {
        case 'room_add': {
            const template =
                nativeTemplates.find(row => row.id === input.template)?.name ?? works.find(row => row.id === input.template)?.name ?? textOf(input.template);
            const from = recordOf(input.from);
            return from.room
                ? stepText('room_addFrom', {room: room(from.room), template})
                : stepText('room_add', {zone: zone(input.zone ?? project?.rooms[0]?.zoneId), template});
        }
        case 'room_remove': {
            const ids = Array.isArray(input.rooms) ? [...new Set(input.rooms)] : [],
                names = ids.slice(0, namedRooms).map(room).join('、');
            return stepText('room_remove', {rooms: ids.length > namedRooms ? stepText('roomsMore', {names, count: ids.length - namedRooms}) : names});
        }
        case 'room_rename':
            return stepText(input.name ? name : 'room_clearName', {room: room(input.room), name: textOf(input.name)});
        case 'room_setAltitude':
            return stepText(name, {room: room(input.room), altitude: typeof input.altitude === 'number' ? input.altitude : 0});
        case 'room_moveToZone':
            return stepText(name, {room: room(input.room), zone: zone(input.zone)});
        case 'room_setConnectionStyle':
        case 'extraction_useRoom':
            return stepText(name, {room: room(input.room)});
        case 'zone_rename':
            return textOf(input.name)
                ? stepText(name, {zone: zone(input.zone), name: textOf(input.name)})
                : stepText('zone_clearName', {zone: zone(input.zone)});
        case 'terminal_remove':
            return stepText(typeof input.command === 'number' ? 'terminal_removeCommand' : name, {zone: zone(input.zone)});
        case 'zone_remove':
        case 'terminal_add':
        case 'enemy_addZoneRule':
            return stepText(name, {zone: zone(input.zone)});
        case 'enemy_useWork':
            return stepText(name, {zone: zone(input.zone), enemy: works.find(row => row.id === input.work)?.name ?? stepText('someEnemy')});
        case 'door_setCondition':
            return stepText(name, {
                door: door(input.door),
                condition: stepText(
                    'doorCondition.' + (['open', 'key', 'powered', 'sealed'].includes(textOf(input.condition)) ? textOf(input.condition) : 'open')
                )
            });
        case 'door_rename':
            return stepText(name, {door: door(input.door), name: textOf(input.name)});
        case 'door_setPower':
            return typeof input.cells === 'number'
                ? stepText(name, {door: door(input.door), cells: input.cells})
                : stepText('door_setPowerZones', {door: door(input.door)});
        case 'terminal_place':
            return stepText(name, {zone: zone(input.zone), room: room(input.room)});
        case 'enemy_removeZoneRule':
            return stepText(name, {zone: zone(project?.zones.find(row => row.enemies.some(rule => rule.id === input.id))?.id)});
        case 'enemy_place':
        case 'enemy_move':
            return stepText(name, {room: room(input.room)});
        case 'enemy_remove':
            return stepText(name, {room: roomOf(row => row.enemySpawns.some(enemy => enemy.id === input.id))});
        case 'key_add':
            return input.zone ? stepText(name, {zone: zone(input.zone)}) : stepText('key_addAnywhere');
        case 'key_remove':
        case 'key_set':
            return stepText(name, {key: key(input.id)});
        case 'requirement_move':
            return input.kind === 'power'
                ? stepText('requirement_movePower', {door: door(input.id), zone: zone(input.zone)})
                : stepText(name, {key: key(input.id), zone: zone(input.zone)});
        case 'item_add':
        case 'item_move':
            return stepText(name, {room: room(input.room)});
        case 'door_setLocks':
            return stepText(Array.isArray(input.conditions) && input.conditions.length ? name : 'door_clearLocks', {
                door: door(input.door),
                count: Array.isArray(input.conditions) ? input.conditions.length : 0
            });
        case 'item_remove':
            return stepText(name, {room: roomOf(row => !!row.fixedItems?.some(item => item.id === input.id))});
        case 'extraction_move':
            return stepText(name, {room: room(input.room)});
        case 'extraction_setRadius':
            return typeof input.radius === 'number' ? stepText(name, {radius: input.radius}) : stepText('extraction_defaultRadius');
        case 'objective_setType':
            return stepText(name, {layer: stepText('objectiveLayer.' + (input.layer === 1 || input.layer === 2 ? input.layer : 0))});
        case 'level_copyTo':
        case 'level_moveTo':
            return stepText(name);
        case 'level_rename':
            return stepText(name, {name: isTextResource(input.name) ? input.name.texts[input.name.primaryLanguage]! : textOf(input.name)});
        case 'model_place':
        case 'sign_add':
        case 'imageBoard_add':
        case 'trigger_add':
        case 'sentry_add':
        case 'container_add':
        case 'scan_add':
            return stepText(name, {room: room(input.room)});
        case 'missionDevice_add':
            return stepText(name, {room: room(input.room), device: deviceName(input.device)});
        case 'missionDevice_setRole':
            return stepText(name, {device: deviceName(input.device), room: room(input.room)});
        case 'interaction_add':
            return input.existingModel ? stepText('interaction_addOnModel') : stepText(name, {room: room(input.room)});
        case 'model_set':
            return stepText(name, {name: project?.placedModels?.find(row => row.id === input.id)?.name || stepText('someModel')});
        case 'model_remove':
            return stepText(name, {room: roomOf(row => !!project?.placedModels?.some(model => model.id === input.id && model.roomId === row.id))});
        case 'interaction_set':
        case 'interaction_remove':
            return stepText(name, {room: roomOf(row => !!project?.interactionPoints?.some(point => point.id === input.id && point.roomId === row.id))});
        case 'trigger_set':
        case 'trigger_remove':
            return stepText(name, {room: roomOf(row => !!project?.triggerZones?.some(zone => zone.id === input.id && zone.roomId === row.id))});
        case 'sentry_set':
        case 'sentry_remove':
            return stepText(name, {room: roomOf(row => !!project?.systemObjects?.some(object => object.id === input.id && object.roomId === row.id))});
        case 'scan_set':
        case 'scan_remove':
        case 'level_setBriefing':
            return stepText(name);
        case 'behavior_create':
        case 'behavior_mount':
        case 'behavior_unmount':
            return stepText(name);
        case 'terminalCommand_add':
        case 'terminalCommand_set':
        case 'terminalLog_add':
        case 'terminalLog_set':
        case 'terminalLog_remove':
            return stepText(name, {zone: zone(input.zone)});
        case 'map_read':
        case 'map_fields':
        case 'extraction_setArea':
        case 'extraction_setColors':
        case 'extraction_useElevator':
            return stepText(name);
        case 'native_setNumber':
        case 'native_setColor':
        case 'native_setOption':
        case 'native_setText':
            return stepText(name, {setting: settingLabel(input), value: String(input.value)});
        case 'native_setVector':
            return stepText(name, {setting: settingLabel(input), x: String(input.x), y: String(input.y), z: String(input.z)});
        case 'native_setRow':
            return stepText(name, {
                setting: settingLabel(input),
                slot: typeof input.slot === 'number' && input.slot >= 0 && input.slot <= 4 ? stepText('enemyClass.' + input.slot) : String(input.slot),
                value: String(input.value)
            });
        case 'native_listAdd':
            return stepText(name, {setting: settingLabel(input)});
        case 'native_listSet':
        case 'native_listRemove':
            return stepText(name, {setting: settingLabel(input), n: entry(input.index)});
        case 'native_listMove':
            return stepText(name, {setting: settingLabel(input), n: entry(input.index), to: entry(input.to)});
        case 'teleport_add':
            return stepText(name, {room: room(input.room), name: textOf(input.name)});
        case 'teleport_set':
        case 'teleport_remove':
            return stepText(name, {area: area(input.area)});
        case 'sack_add':
        case 'sack_move':
            return stepText(name, {room: room(input.room)});
        case 'sack_set':
        case 'sack_remove':
            return stepText(name, {room: sackRoom(input.id)});
        case 'enemy_addCompanion':
        case 'enemy_setCompanion':
        case 'enemy_removeCompanion':
            return stepText(name, {zone: ruleZone(input.rule)});
        case 'native_setToggle':
            return stepText(input.value === false ? 'native_setToggleOff' : name, {setting: settingLabel(input)});
        case 'event_add':
        case 'event_set':
        case 'event_remove':
            return stepText(name, {
                where: input.zone ? zone(input.zone) : input.layer === undefined ? stepText('someTarget') : layerName(input.layer)
            });
        case 'generation_set': {
            const what =
                input.scope === 'rooms' || input.scope === 'connections'
                    ? room(input.target)
                    : input.scope === 'zones'
                      ? zone(input.target)
                      : textOf(input.target) || stepText('someTarget');
            return stepText(input.options && Object.keys(recordOf(input.options)).length ? name : 'generation_clear', {what});
        }
        default:
            return hasMessage('mapEditor.assistantStep.' + name)
                ? stepText(name, {room: room(input.room), zone: zone(input.zone), door: door(input.door), layer: layerName(input.layer)})
                : stepText('unknown');
    }
}

/** The work's own sentence when the batch was refused as a whole (no step index): the commit's validation or stale-work message, already in the author's language. */
const wholeReason = (error: {index?: number; message: string}) => (error.index === undefined ? error.message : undefined);

/** What the model is told about the open level at the start of a turn: the level text of the structural projection (`map-level-projection.ts`)
 *  and what is selected. Ids are exact; long lists are cut and say how to read the rest. */
async function summaryOf(state: MapState): Promise<string> {
    const projection = await levelProjection(state);
    if (!projection || !state.doc.rundown) return 'No level is open.';
    const selection = state.sel.selection;
    const selected = selection
        ? `Selected: ${selection.type} ${selection.id}${selection.roomId ? ` (room ${selection.roomId})` : ''}.`
        : 'Nothing is selected.';
    return `[Open work]\n${levelText(projection, summaryBytes)}\n${selected}\n\n[Request]`;
}

/** The whole Rundown, with the rooms and equipment it uses, as a backup file on this computer: the export dialog's backup, the editor menu's and site_backup.
 *  `current` throws when the work changed while the file was built. */
export async function downloadRundownBackup(rundown: MapRundown, current: () => void = () => {}) {
    const [{backupWork, backupFileName}, {downloadBlob}] = await Promise.all([
        import('../../../shared/storage/all-backup.ts'),
        import('../../../shared/lib/download-blob.ts')
    ]);
    const file = await backupWork({kind: 'rundown', rundown});
    current();
    downloadBlob(file, backupFileName(rundown.name, 'rundown'));
}

export function createMapAssistant(state: MapState): AssistantWorkshop {
    const openBehavior = async (input: Record<string, unknown>) => {
        const id = textOf(input.behavior),
            document = behaviorDocument(state.doc.project?.behaviors, id);
        if (!document)
            return toolRefused('NOT_FOUND', 'No behavior ' + id + ' in this level; list them with map_read catalog/behaviors', stepText('behavior_open'));
        return openMountedBehavior(
            {mount: id, behavior: document.id, name: behaviorDisplayName(document)},
            target => state.openBehaviorOverlay(target),
            stepText('behavior_open'),
            state.signal
        );
    };
    const reader = createMapReader(state);
    const {documentId, expeditionId} = state.doc;
    const documentKey = () =>
        documentId && expeditionId && state.doc.documentId === documentId && state.doc.expeditionId === expeditionId
            ? levelWorkId(documentId, expeditionId)
            : null;
    const read = async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
        const options: {depth?: number; offset?: number; limit?: number; query?: string; tags?: string[]} = {};
        for (const key of ['depth', 'offset', 'limit'] as const) if (typeof input[key] === 'number') options[key] = input[key];
        if (typeof input.query === 'string') options.query = input.query;
        if (Array.isArray(input.tags)) options.tags = input.tags.filter((tag): tag is string => typeof tag === 'string');
        const result = await reader.read(textOf(input.path), options);
        return result.ok ? toolDone(result.value, stepText('map_read')) : commandRefused(stepText('map_read'), result.error, wholeReason(result.error));
    };
    const fields = async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
        const project = state.doc.project;
        if (!project) {
            const noLevel = {code: 'NO_DOCUMENT', message: 'No level is open'} as const;
            return commandRefused(stepText('map_fields'), noLevel, wholeReason(noLevel));
        }
        const number = (key: string) => (typeof input[key] === 'number' ? (input[key] as number) : undefined);
        const value = readSettings(project, await loadSpawnData(state), {
            query: textOf(input.query),
            ...(number('limit') !== undefined ? {limit: number('limit')} : {}),
            ...(number('offset') !== undefined ? {offset: number('offset')} : {}),
            ...(textOf(input.zone) ? {zone: textOf(input.zone)} : {}),
            ...(number('block') !== undefined ? {block: number('block')} : {}),
            ...(textOf(input.chain) ? {chain: textOf(input.chain)} : {}),
            ...(textOf(input.dimension) ? {dimension: textOf(input.dimension)} : {}),
            ...(input.layer === 0 || input.layer === 1 || input.layer === 2 ? {layer: input.layer} : {})
        });
        return toolDone(value, stepText('map_fields'));
    };
    const line = (name: string, input: Record<string, unknown>, works: readonly {id: string; name: string}[] = []) => stepLine(state, works, name, input);
    /** The player's own works a call names by id, so its line shows their names. */
    const worksOf = async (name: string): Promise<{id: string; name: string}[]> => {
        if (name === 'room_add') return state.savedRooms();
        if (name !== 'enemy_useWork') return [];
        const {readEnemyWorks} = await import('../../enemy-editor/enemy-map-library.ts');
        return (await readEnemyWorks(state.signal)).works.map(work => ({id: work.key, name: work.draft.name}));
    };
    const runEdits = async (steps: unknown, group: string) => {
        const {documentId, expeditionId} = state.doc;
        let target: MapCommandTarget | undefined;
        const result = await state.commandBatch(steps, {
            report: false,
            group,
            onTarget: value => {
                target = value;
            }
        });
        const committed = target;
        if (!result.ok || !committed) return {result};
        const stillOpen = () => !state.signal.aborted && documentId === state.doc.documentId && expeditionId === state.doc.expeditionId;
        const show = async () => {
            const project = state.doc.project;
            if (!project || !stillOpen()) return false;
            try {
                const value = typeof committed === 'function' ? committed(project) : committed;
                if (!value || !state.describeSelection(project, value)) return false;
                if (!(await state.setSelection(value, {revealInspector: false})) || !stillOpen()) return false;
                state.revealViewport();
                state.view.frameView();
                return true;
            } catch (error) {
                notify(errorMessage(error), {id: 'map-assistant-focus'});
                return false;
            }
        };
        return {result, locate: (await show()) ? () => void show() : undefined};
    };
    return {
        workshop: 'map',
        signal: state.signal,
        documentKey,
        title: () => state.doc.project?.name ?? '',
        prepare: () => state.prepareContextChange(),
        summary: () => summaryOf(state),
        batch: async (steps, group) => (await runEdits(steps, group)).result,
        backup: () => state.downloadBackup(),
        exportText: () => serializeRundown(state.doc.rundown!),
        view: mapAssistantView(state),
        remedies: problem => mapRemedies(state.doc.project, problem),
        mark: () => state.sel.selection,
        restore: async mark => {
            const selection = mark as MapSelection | null;
            if (!selection) return state.clearSelection();
            if (!(await state.setSelection(selection, {revealInspector: false}))) return false;
            state.view.frameView();
            return true;
        },
        registry: mapAssistantTools.registry,
        run: workshopRun({
            spec: mapAssistantTools,
            documentKey,
            reads: {map_read: read, map_fields: fields, behavior_open: openBehavior, ...mapExportReads(state), ...mapLevelTransferReads(state)},
            // The step line names objects as they were before the call; a quiet call (forge.run) only needs it when it fails, when nothing changed.
            line: async (name, input) => line(name, input, await worksOf(name).catch(reportWorksError)),
            unknown: () => stepText('unknown'),
            command: async (id, input, group) => {
                const {result, locate} = await runEdits([{command: id, args: input}], group);
                return result.ok
                    ? {ok: true, value: result.value[0], warnings: result.warnings, locate}
                    : {ok: false, error: result.error, reason: wholeReason(result.error)};
            },
            thrown: (error, name, input) => ({line: line(name, input), reason: errorMessage(error)})
        })
    };
}
