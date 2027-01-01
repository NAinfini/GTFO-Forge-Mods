import type {EditorContext} from '../../shared/editor/definition.ts';
import {
    afterStepFrames,
    recordOf,
    summaryBytes,
    toolDone,
    toolFailed,
    workshopRun,
    type AssistantToolResult,
    type AssistantWorkshop
} from '../../shared/editor/assistant/assistant-workshop.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {errorMessage, isFiniteNumber} from '../../forge/json.ts';
import {roomAssistantTools} from '../../forge/room/commands/room-assistant-tools.ts';
import type {BlankRoomPiece} from '../../forge/room/blank-room-design.ts';
import {expandGroups, type RoomCommandEnv} from '../../forge/room/commands/room-command-context.ts';
import {blankRoomToolKit, blankRoomToolMissing, type BlankRoomTool} from '../../forge/room/blank-room-tools.ts';
import type {AssistantView} from '../../shared/editor/assistant/assistant-view.ts';
import {roomSceneObjects} from './room-assistant-view.ts';
import {roomRemedies} from './room-assistant-remedies.ts';
import {doorwayFacts, readAreas, readCells, readSeals} from './room-assistant-spaces.ts';
import {roomTagLabel} from './room-component-filters.tsx';
import {blankRoomBounds, blankRoomGridBounds} from '../../forge/room/blank-room-design.ts';
import {blankRoomGroupChain} from '../../forge/room/blank-room-groups.ts';
import {blankRoomPieceEntry, blankRoomPieceKind, blankRoomPieceKinds, blankRoomPieceRenderBox} from '../../forge/room/blank-room-parts.ts';
import {isRoomDoorRecipe, roomComponentAddedBox, roomComponentAddReason} from '../../forge/room/room-component-add.ts';
import {filterRoomComponents, roomComponentById, roomComponentTags, type RoomComponentEntry} from '../../forge/room/room-component-catalog.ts';
import {loadRoomComponentPieces} from '../../forge/room/room-component-pieces.ts';
import type {RoomDocument, RoomLibraryArchive} from '../../forge/room/room-library-model.ts';
import {placementName} from './room-placement-editor.tsx';
import type {RoomPlacementPick} from '../../forge/room/room-placement.ts';
import {pickerCatalog, roomComponentName} from './room-component-picker.tsx';
import type {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {roomCommandEnv, roomCommandFailureText, runRoomCommandAsync} from './room-command-run.ts';
import {loadModelPartsLibrary} from '../../forge/model-parts-library.ts';
import {degreesFromQuaternion} from '../../forge/rotation.ts';
import {listComposedModels} from '../../shared/storage/composed-models.ts';
import {modelAttachmentSourceName, searchModelSources} from '../../shared/editor/model-source-picker.tsx';
import {runPageBatch} from '../../shared/editor/page-command-run.ts';
import {roomCommands} from '../../forge/room/commands/room-commands.ts';
import {roomErrorText} from './room-editor-library.ts';
import type {RoomDraftSource} from './room-draft-source.ts';
import {componentKind} from './room-surface.tsx';
import {roomFactTags, roomFacts, type RoomFactSource} from '../../forge/map/map-room-labels.ts';

// 房间工坊的聊天助手：模型的每次工具调用都是房间命令（和界面按钮、视口拖放同一份执行），立即写进作品，
// 被改的东西随即选中并框在视口里，聊天里多一行短句。读工具只读，答案来自作品的最新样子。

/** More new pieces than this are not all selected (a whole lit hall is hundreds): the view frames the room instead. */
const selectLimit = 120;
/** How long a step waits for the scene to draw what it touched before framing it (a component still downloading has no size yet). */
const drawWait = 3000;

const stepText = (key: string, values?: Record<string, unknown>) => t(('roomEditorPage.assistantStep.' + key) as never, values as never);
const round = (values: readonly number[]) => values.map(value => Math.round(value * 100) / 100);
type Label = (entry: RoomComponentEntry | undefined, fallback: string) => string;
const facingOf = (yaw: number) => (['south', 'east', 'north', 'west'] as const)[Math.round((((yaw % 360) + 360) % 360) / 90) % 4]!;
const metres = (value: unknown) => (isFiniteNumber(value) ? Math.round(value * 100) / 100 : '?');

/** The step line of one call, in the author's words: what was laid, placed, moved or swapped, never an id. `document` is the room before the call. */
function stepLine(name: string, input: Record<string, unknown>, document: RoomDocument, componentLabel: Label): string {
    const design = document.build,
        somePart = () => stepText('somePart');
    const partName = (id: unknown) => {
        if (typeof id !== 'string') return somePart();
        if (design?.exits.some(row => row.id === id) || design?.interiorDoors?.some(row => row.id === id)) return stepText('doorway');
        const piece = design?.parts.find(row => row.id === id);
        return piece ? componentLabel(blankRoomPieceEntry(piece), somePart()) : somePart();
    };
    const component = (id: unknown) => componentLabel(typeof id === 'string' ? roomComponentById.get(id) : undefined, somePart());
    const markerName = (category: unknown) => (typeof category === 'string' ? placementName(category as RoomPlacementPick) : somePart());
    const count = (value: unknown) => (Array.isArray(value) ? new Set(value).size : 0);
    switch (name) {
        case 'room_laySegment':
            return stepText(name, {width: metres(input.width), length: metres(input.length), height: metres(input.height)});
        case 'room_addLights':
            return stepText(name, {spacing: metres(input.spacing)});
        case 'room_addWall':
            return stepText(name, {length: typeof input.from === 'number' && typeof input.to === 'number' ? metres(Math.abs(input.to - input.from)) : '?'});
        case 'room_addStairs':
            return stepText(name, {height: metres(input.height)});
        case 'room_addPiece':
            return stepText(name, {name: component(input.component)});
        case 'room_movePart':
            return stepText(name, {name: partName(input.part)});
        case 'room_attachPart':
        case 'room_moveParts':
        case 'room_snapParts':
            return stepText(name, {count: count(input.parts)});
        case 'room_mirrorModels':
            return stepText(name, {count: count(input.models)});
        case 'room_replacePart':
            return stepText(name, {count: count(input.parts), name: component(input.component)});
        case 'room_copyParts':
            return stepText(name, {count: count(input.parts)});
        case 'room_removePart':
            return stepText(name, {count: count(input.parts)});
        case 'room_addMarker':
            return stepText(name, {name: markerName(input.category)});
        case 'room_setMarker':
            return stepText(name, {name: markerName(design?.markers?.find(row => row.id === input.marker)?.category)});
        case 'room_groupParts':
            return stepText(name, {count: count(input.parts)});
        case 'room_ungroupParts':
            return stepText(name, {count: count(input.objects)});
        case 'room_renameObject':
            return stepText(name, {name: typeof input.name === 'string' ? input.name : somePart()});
        case 'room_exportModel':
            return stepText(name, {count: count(input.parts)});
        case 'room_rename':
            return stepText(name, {name: typeof input.name === 'string' ? input.name : ''});
        case 'room_addModel':
            return stepText(name);
        case 'room_setTransform':
        case 'room_setLook':
        case 'room_setCollision':
        case 'room_flipPiece':
        case 'room_setDoor':
            return stepText(name, {name: partName(input.object ?? input.piece ?? input.door)});
        case 'room_addInteriorDoor':
            return stepText(name);
        case 'room_read':
        case 'room_components':
        case 'room_models':
        case 'room_addExit':
        case 'room_setEntrance':
        case 'room_setExit':
        case 'room_fillDoorWalls':
            return stepText(name);
        default:
            return stepText('unknown');
    }
}

/** What the model is told about the open room at the start of a turn. */
function summaryOf(document: RoomDocument, selection: readonly string[]): string {
    const design = document.build;
    const lines = [`Room "${document.name}".`];
    if (design) {
        const span = blankRoomGridBounds(design);
        const kinds = new Map<string, number>();
        for (const piece of design.parts) {
            const kind = blankRoomPieceKind(piece);
            kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
        }
        lines.push(
            `Room made of pieces. Laid floor ${span ? `${span.max[0] - span.min[0]} x ${span.max[1] - span.min[1]} m` : 'none yet'}.`,
            `Pieces (${design.parts.length}): ${[...kinds].map(([kind, count]) => `${kind} ${count}`).join(', ') || 'none'}.`
        );
        const doorways = design.exits.map(
            exit =>
                `- doorway ${exit.id}${design.entrance === exit.id ? ' (entrance)' : design.exitMarks?.includes(exit.id) ? ' (exit)' : ''} at ${round(exit.position).join(', ')}, rotation ${[exit.pitch ?? 0, exit.yaw, exit.roll ?? 0].join(', ')}, ${exit.size}`
        );
        const interior = (design.interiorDoors ?? []).map(
            door => `- room door ${door.id} at ${round(door.position).join(', ')}, rotation ${door.rotation.join(', ')}, ${door.size}`
        );
        lines.push(
            `Doorways (${doorways.length}):`,
            ...doorways.slice(0, 12),
            ...(doorways.length > 12 ? ['- more: read openings'] : []),
            ...(interior.length ? [`Interior doors (${interior.length}):`, ...interior.slice(0, 6)] : [])
        );
        if (design.markers?.length) lines.push(`Placement markers: ${design.markers.length}.`);
    }
    lines.push(
        selection.length
            ? `Selected: ${selection.slice(0, 8).join(', ')}${selection.length > 8 ? ` and ${selection.length - 8} more` : ''}.`
            : 'Nothing is selected.'
    );
    const text = lines.join('\n');
    return `[Open work]\n${text.length > summaryBytes ? text.slice(0, summaryBytes) + '\n...' : text}\n\n[Request]`;
}

/** What a command touched, for selecting and framing: the ids to select and the scene ids to frame (the doorways are drawn under their own scene ids). */
function touched(command: string, input: Record<string, unknown>, value: unknown, before: RoomDocument, after: RoomDocument): string[] {
    const added = () => {
        const known = new Set((before.build?.parts ?? []).map(piece => piece.id));
        return (after.build?.parts ?? []).filter(piece => !known.has(piece.id)).map(piece => piece.id);
    };
    switch (command) {
        case 'room.laySegment':
        case 'room.addLights':
        case 'room.addWall':
        case 'room.addStairs':
        case 'room.fillDoorWalls':
            return added();
        case 'room.copyParts':
            return (recordOf(value).parts as string[]).slice();
        case 'room.addExit':
            return [String(recordOf(value).exit)];
        case 'room.addPiece':
            return (recordOf(value).pieces as string[] | undefined)?.slice() ?? [String(recordOf(value).piece)];
        case 'room.movePart':
            return [String(input.part)];
        case 'room.addModel':
            return [String(recordOf(value).model)];
        case 'room.setTransform':
        case 'room.setLook':
        case 'room.setCollision':
            return [String(input.object)];
        case 'room.flipPiece':
            return [String(input.piece)];
        case 'room.setDoor':
        case 'room.setEntrance':
        case 'room.setExit':
            return typeof input.door === 'string' ? [input.door] : [];
        case 'room.addInteriorDoor':
            return [String(recordOf(value).door)];
        case 'room.mirrorModels':
            return (input.models as string[]).slice();
        case 'room.attachPart':
        case 'room.moveParts':
        case 'room.snapParts':
            return (input.parts as string[]).slice();
        case 'room.addMarker':
            return [String(recordOf(value).marker)];
        case 'room.setMarker':
            return [String(input.marker)];
        case 'room.groupParts':
            return (input.parts as string[]).slice();
        case 'room.replacePart':
            return (input.parts as string[]).slice();
        default:
            return [];
    }
}

export interface RoomAssistantHost {
    source: RoomDraftSource;
    /** The editor's newest context (the shell makes a new one on every change). */
    context(): EditorContext<RoomDocument>;
    signal: AbortSignal;
    /** The room's viewport: pictures, framing and its switches. */
    view: AssistantView;
    modelBox: RoomCommandEnv['modelBox'];
    /** Saves these pieces and attached models as a new model in the Model workshop; resolves to its name. */
    exportModel(ids: readonly string[]): Promise<{model: string; name: string}>;
    /** The model library's names of vanilla parts (the ones the inspector shows). */
    partName: ReturnType<typeof useModelPartNames>['name'];
    /** The export dialog's backup of the open room (site_backup). */
    backup(): Promise<void>;
}

/** The export dialog's backup and site_backup: the room archive as a backup file on this computer. */
export async function downloadRoomBackup(archive: RoomLibraryArchive, name: string) {
    const [{backupWork, backupFileName}, {downloadBlob}] = await Promise.all([
        import('../../shared/storage/all-backup.ts'),
        import('../../shared/lib/download-blob.ts')
    ]);
    downloadBlob(await backupWork({kind: 'room', archive}), backupFileName(name, 'room'));
}

export function createRoomAssistant(host: RoomAssistantHost): AssistantWorkshop {
    const {source} = host;
    const componentLabel: Label = (entry, fallback) => (entry ? roomComponentName(entry, undefined, host.partName) : fallback);
    const sized = (box: {min: readonly number[]; max: readonly number[]} | null | undefined) =>
        box ? {sizeMetres: round(box.max.map((value, axis) => value - box.min[axis]!)), box: {min: round(box.min), max: round(box.max)}} : {};
    /** The solid attached models, as far as they are drawn. */
    const solidModels = (document: RoomDocument) =>
        (document.modelAttachments ?? []).flatMap(row => {
            const box = row.collision === 'native' ? host.modelBox([row]) : null;
            return box ? [{id: row.id, ...box}] : [];
        });
    const readRoom = async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
        const document = source.latest(),
            design = document.build!;
        const section = String(input.section),
            offset = typeof input.offset === 'number' ? Math.max(0, input.offset) : 0,
            limit = Math.max(1, Math.min(100, typeof input.limit === 'number' ? input.limit : 40));
        let value: unknown;
        if (section === 'overview') {
            const kinds = Object.fromEntries(
                blankRoomPieceKinds.map(kind => [kind, design.parts.filter(piece => blankRoomPieceKind(piece) === kind).length]).filter(([, count]) => count)
            );
            // The pieces whose boxes reach each side of the room's bounds: the ones to move or swap when the room is wider than meant.
            const bounds = blankRoomBounds(design),
                boxes = design.parts.flatMap(piece => {
                    const box = blankRoomPieceRenderBox(piece);
                    return box ? [{id: piece.id, box}] : [];
                });
            const reaching = (axis: 0 | 2, end: 'min' | 'max') =>
                bounds
                    ? boxes
                          .filter(({box}) => Math.abs(box[end][axis]! - bounds[end][axis === 0 ? 0 : 1]) < 0.05)
                          .slice(0, 8)
                          .map(row => row.id)
                    : [];
            const laid = blankRoomGridBounds(design),
                missing = (Object.keys(blankRoomToolKit) as BlankRoomTool[]).flatMap(tool => {
                    const parts = blankRoomToolMissing(tool);
                    return parts.length ? [[tool, parts] as const] : [];
                });
            value = {
                name: document.name,
                kind: 'part-list',
                sizeMetres: round(document.size),
                ...(bounds
                    ? {
                          boundsMetres: {min: round(bounds.min), max: round(bounds.max)},
                          piecesAtEdges: {west: reaching(0, 'min'), east: reaching(0, 'max'), north: reaching(2, 'min'), south: reaching(2, 'max')}
                      }
                    : {}),
                pieces: design.parts.length,
                pieceKinds: kinds,
                laidFloorMetres: laid ? {width: laid.max[0] - laid.min[0], length: laid.max[1] - laid.min[1]} : null,
                // The building tools whose vanilla pieces the component catalog lacks.
                ...(missing.length ? {toolsUnavailable: Object.fromEntries(missing)} : {}),
                models: document.modelAttachments?.length ?? 0,
                doorways: design.exits.length,
                interiorDoors: design.interiorDoors?.length ?? 0,
                markers: design.markers?.length ?? 0,
                // The facts and tags the map workshop's catalog/rooms lists for this room once it is saved.
                tags: roomFactTags(roomFacts({...document, id: document.name, kind: 'room'} as RoomFactSource))
            };
        } else if (section === 'areas') value = readAreas(document, solidModels(document));
        else if (section === 'cells') value = readCells(document, solidModels(document), input.blocked === true, offset, limit);
        else if (section === 'seals') value = readSeals();
        else if (section === 'uses') {
            const {hits, unreadable} = await (await import('../where-used/where-used.ts')).loadWhereUsed({kind: 'room', referenceId: document.id});
            value = {uses: hits.map(hit => ({rundown: hit.rundownName, level: hit.slot, name: hit.name, rooms: hit.count})), unreadableRundowns: unreadable};
        } else if (section === 'pieces') {
            const rows = design.parts.filter(
                piece =>
                    (typeof input.kind !== 'string' || blankRoomPieceKind(piece) === input.kind) &&
                    (typeof input.component !== 'string' || piece.component === input.component)
            );
            value = {
                total: rows.length,
                offset,
                items: rows.slice(offset, offset + limit).map(piece => {
                    return {
                        id: piece.id,
                        kind: blankRoomPieceKind(piece),
                        name: componentLabel(blankRoomPieceEntry(piece), piece.component ?? 'vanilla part'),
                        component: piece.component,
                        ...(piece.group ? {group: piece.group} : {}),
                        position: round(piece.position),
                        rotation: round(piece.rotation),
                        scale: round(piece.scale),
                        ...(piece.host ? {hangsOn: piece.host} : {}),
                        ...(piece.appearance ? {look: piece.appearance} : {}),
                        ...sized(blankRoomPieceRenderBox(piece))
                    };
                })
            };
        } else if (section === 'models') {
            const rows = document.modelAttachments ?? [];
            value = {
                total: rows.length,
                items: rows.slice(offset, offset + limit).map(row => ({
                    id: row.id,
                    model: modelAttachmentSourceName(row.source),
                    position: round(row.transform.position),
                    rotationDegrees: round(degreesFromQuaternion(row.transform.rotation)),
                    scale: round(row.transform.scale),
                    ...sized(host.modelBox([row])),
                    solid: row.collision === 'native',
                    look: row.appearance ?? null
                }))
            };
        } else if (section === 'groups') {
            const members = new Map<string, BlankRoomPiece[]>();
            for (const piece of design.parts)
                for (const group of blankRoomGroupChain(design, piece.group)) members.set(group, [...(members.get(group) ?? []), piece]);
            const groupBox = (pieces: readonly BlankRoomPiece[]) => {
                const boxes = pieces.flatMap(piece => blankRoomPieceRenderBox(piece) ?? []);
                return boxes.length
                    ? {
                          min: [0, 1, 2].map(axis => Math.min(...boxes.map(box => box.min[axis]!))),
                          max: [0, 1, 2].map(axis => Math.max(...boxes.map(box => box.max[axis]!)))
                      }
                    : null;
            };
            value = {
                groups: (design.groups ?? []).map(group => ({
                    id: group.id,
                    name: group.name,
                    ...(group.parent ? {parent: group.parent} : {}),
                    pieces: members.get(group.id)?.length ?? 0,
                    ...sized(groupBox(members.get(group.id) ?? []))
                }))
            };
        } else {
            value = {
                doorways: design.exits.map(exit => ({
                    id: exit.id,
                    position: round(exit.position),
                    rotation: [exit.pitch ?? 0, exit.yaw, exit.roll ?? 0],
                    size: exit.size,
                    ...doorwayFacts(document, exit.id),
                    ...(design.entrance === exit.id ? {entrance: true} : {}),
                    ...(design.exitMarks?.includes(exit.id) ? {exit: true} : {})
                })),
                interiorDoors: (design.interiorDoors ?? []).map(door => ({
                    id: door.id,
                    position: door.position,
                    rotation: door.rotation,
                    size: door.size,
                    kind: door.kind ?? 'random'
                })),
                markers: (design.markers ?? []).map(marker => ({
                    id: marker.id,
                    category: marker.category,
                    position: round(marker.position),
                    facing: facingOf(marker.yaw),
                    yaw: marker.yaw,
                    area: marker.area,
                    ...(marker.category === 'event' ? {name: marker.key} : {})
                }))
            };
        }
        return toolDone(value, stepText('room_read'));
    };
    const searchComponents = (input: Record<string, unknown>): AssistantToolResult => {
        const design = source.latest().build!,
            limit = Math.min(40, typeof input.limit === 'number' ? input.limit : 15),
            offset = typeof input.offset === 'number' ? input.offset : 0;
        const tagIds = Array.isArray(input.tags) ? input.tags.map(String) : undefined;
        const found = filterRoomComponents(pickerCatalog, {query: String(input.query ?? ''), ...(tagIds ? {tagIds} : {})}).filter(
            entry =>
                !isRoomDoorRecipe(entry.id) &&
                roomComponentAddReason(design, entry) === null &&
                (typeof input.kind !== 'string' || componentKind(entry) === input.kind)
        );
        if (typeof input.tagGroup === 'string') {
            const counts = new Map<string, number>();
            for (const entry of found) for (const tag of entry.tagIds) counts.set(tag, (counts.get(tag) ?? 0) + 1);
            const tags = roomComponentTags.filter(tag => tag.group === input.tagGroup && counts.has(tag.id));
            return toolDone({tags: tags.map(tag => ({id: tag.id, name: roomTagLabel(tag), components: counts.get(tag.id)}))}, stepText('room_components'));
        }
        const items = found.slice(offset, offset + limit).map(entry => {
            const box = roomComponentAddedBox(entry);
            return {
                id: entry.id,
                name: componentLabel(entry, entry.id),
                kind: componentKind(entry),
                tagIds: entry.tagIds,
                // Where the piece reaches from the position room_addPiece puts it at, with yaw 0: vanilla pivots sit anywhere in the model.
                ...(box ? {sizeMetres: round(box.max.map((value, axis) => value - box.min[axis]!)), addedBox: {min: round(box.min), max: round(box.max)}} : {})
            };
        });
        return toolDone({total: found.length, offset, items}, stepText('room_components'));
    };
    const searchModels = async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
        const limit = Math.min(40, typeof input.limit === 'number' ? input.limit : 15),
            offset = typeof input.offset === 'number' ? input.offset : 0;
        const items = await searchModelSources(
            await loadModelPartsLibrary(host.signal),
            async () => (await listComposedModels()).models.map(row => row.model),
            {
                query: String(input.query ?? '')
                    .trim()
                    .toLowerCase(),
                kind: input.kind
            },
            'canHang'
        );
        return toolDone({total: items.length, offset, items: items.slice(offset, offset + limit)}, stepText('room_models'));
    };
    const exportModel = async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
        const build = source.latest().build,
            ids = build ? expandGroups(build, (input.parts as string[]) ?? []) : [],
            line = stepLine('room_exportModel', input, source.latest(), componentLabel);
        const document = source.latest(),
            known = new Set([...(document.build?.parts ?? []).map(piece => piece.id), ...(document.modelAttachments ?? []).map(row => row.id)]);
        const missing = ids.find(id => !known.has(id));
        if (missing)
            return toolFailed(line, {
                error: {code: 'NOT_FOUND', message: 'Piece or attached model ' + missing + ' not found; read the room for the ids it has'}
            });
        try {
            return toolDone(await host.exportModel(ids), line);
        } catch (error) {
            return toolFailed(line, {error: {code: 'FAILED', message: errorMessage(error)}}, error instanceof Error ? error.message : undefined);
        }
    };
    /** room.addPiece reads a prefab's parts synchronously: load them for every step that places one before the steps run (a single call or a batch). */
    const loadPieces = (steps: readonly {command: string; args?: Record<string, unknown>}[]) =>
        loadRoomComponentPieces(
            steps.filter(step => step.command === 'room.addPiece').map(step => roomComponentById.get(String(step.args?.component))),
            host.signal
        );
    /** The room as the running command found it: what it added is told by the pieces it did not have. */
    let before!: RoomDocument;
    return {
        workshop: 'room',
        signal: host.signal,
        documentKey: () => source.latest().id,
        title: () => source.latest().name,
        prepare: async () => true,
        summary: async () => summaryOf(source.latest(), host.context().selection),
        batch: async (steps, group) => {
            if (Array.isArray(steps))
                try {
                    await loadPieces(steps.filter(step => step && typeof step === 'object'));
                } catch (error) {
                    return {ok: false, error: {code: 'FAILED', message: 'The parts of a prefab could not be loaded: ' + errorMessage(error)}};
                }
            return runPageBatch(roomCommands, host.context(), roomCommandEnv, steps, {group});
        },
        backup: () => host.backup(),
        view: host.view,
        remedies: problem => roomRemedies(source.latest(), problem),
        registry: roomAssistantTools.registry,
        run: workshopRun({
            spec: roomAssistantTools,
            reads: {room_read: readRoom, room_components: searchComponents, room_models: searchModels, room_exportModel: exportModel},
            line: (name, input) => stepLine(name, input, source.latest(), componentLabel),
            unknown: () => stepText('unknown'),
            command: async (id, input, group) => {
                await loadPieces([{command: id, args: input}]);
                before = source.latest();
                const run = await runRoomCommandAsync(host.context(), id, input, {group});
                if (!run) return {ok: false, error: {code: 'FAILED', message: 'The editor did not take the change'}};
                // The error the domain function threw is worded for the author (the same sentence the buttons toast); the model reads the registry's message and path.
                return run.ok ? run : {ok: false, error: run.error, reason: run.thrown ? roomCommandFailureText(run, 'roomEditorPage.editFailed') : undefined};
            },
            show: async (id, input, value) => {
                const document = source.latest(),
                    ids = document.build ? expandGroups(document.build, touched(id, input, value, before, document)) : [],
                    shown = ids.length && ids.length <= selectLimit && roomSceneObjects(document, ids) ? ids : null;
                host.context().select(shown);
                // Framing a part before its component has loaded frames empty space, so wait (briefly) until the scene has drawn it.
                for (const until = Date.now() + drawWait; ; ) {
                    await afterStepFrames(host.signal, 0);
                    if (!shown || host.view.bounds!(shown) || Date.now() >= until || host.signal.aborted) break;
                }
                await host.view.focus(shown);
                return shown && (() => void host.view.focus(shown));
            },
            thrown: (error, name, input) => ({
                line: stepLine(name, input, source.latest(), componentLabel),
                reason: roomErrorText(error, 'roomEditorPage.editFailed')
            })
        })
    };
}
