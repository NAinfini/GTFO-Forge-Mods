import type {ProblemRemedy} from '../../shared/editor/assistant/assistant-workshop.ts';
import type {EditorProblem} from '../../shared/editor/problems.tsx';
import {BlankRoomRecipeError, blankRoomRecipeProblems} from '../../forge/room/blank-room-recipe.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';

/** The room tools that settle a problem of the check list (`roomProblems` names them), with the ids it is about. */
export function roomRemedies(document: RoomDocument, problem: EditorProblem): ProblemRemedy[] {
    const [kind, ...rest] = problem.id.split(':'),
        subject = rest.join(':'),
        object = problem.field?.object ?? null;
    if (kind === 'name') return [{tool: 'room_rename'}];
    if (kind === 'no-parts') return [{tool: 'room_laySegment'}];
    if (kind === 'decoration') return [{tool: 'room_removePart', args: {parts: [subject]}}, {tool: 'room_models'}, {tool: 'room_addModel'}];
    if (kind === 'door' && object)
        return [
            {tool: 'room_movePart', args: {part: object}},
            {tool: 'room_removePart', args: {parts: [object]}},
            {tool: 'room_read', args: {section: 'areas'}}
        ];
    if (kind === 'open-line' && object) return [{tool: 'room_fillDoorWalls', args: {door: object}}, {tool: 'room_addWall'}];
    if (kind === 'marker-source' && object)
        return [
            {tool: 'room_setMarker', args: {marker: object}},
            {tool: 'room_removePart', args: {parts: [object]}}
        ];
    if (kind !== 'blank' || !document.build) return [];
    const found = blankRoomRecipeProblems(document.build).find(row => row instanceof BlankRoomRecipeError && row.code === subject),
        pieces = found instanceof BlankRoomRecipeError ? [...found.pieces] : [];
    switch (subject) {
        case 'no-area':
            return [{tool: 'room_laySegment'}];
        case 'floor-off-grid':
            return [
                {tool: 'room_moveParts', args: {parts: pieces, offset: [2, 0, 2]}},
                {tool: 'room_snapParts', args: {parts: pieces}}
            ];
        case 'scale':
            return pieces.map(part => ({tool: 'room_movePart', args: {part, scale: [1, 1, 1]}}));
        case 'marker-area':
            return pieces.map(marker => ({
                tool: 'room_setMarker',
                args: {marker, position: [...document.build!.markers!.find(row => row.id === marker)!.position]}
            }));
        default:
            return [
                {tool: 'room_replacePart', args: {parts: pieces}},
                {tool: 'room_removePart', args: {parts: pieces}}
            ];
    }
}
