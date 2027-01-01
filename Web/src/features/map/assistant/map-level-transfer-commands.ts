import {t} from '../../../shared/i18n/i18n.ts';
import {errorMessage} from '../../../forge/json.ts';
import {textOf, toolDone, toolRefused, type AssistantToolResult} from '../../../shared/editor/assistant/assistant-workshop.ts';
import type {MapState} from '../state/map-state.ts';
import {roomIdentity} from '../../../forge/room/room-library-model.ts';
import {portableRoomArchive} from '../../../forge/room/room-library-sources.ts';
import {levelRecycleSource} from '../library/map-level-recycle.ts';

// The page tools level_copyTo and level_moveTo (Web/src/forge/map/commands/map-level-transfer-tools.ts): the level board's own
// `MapState.transferExpedition`, so a script or the player's AI copies and moves between Rundowns exactly as the board's dialog does.

const stepText = (name: string) => t(('mapEditor.assistantStep.' + name) as never);

export function mapLevelTransferReads(state: MapState): Record<string, (input: Record<string, unknown>) => Promise<AssistantToolResult>> {
    const transfer =
        (mode: 'copy' | 'move', name: string) =>
        async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
            const line = stepText(name),
                {documentId: sourceKey, expeditionId} = state.doc,
                level = textOf(input.level) || expeditionId,
                targetKey = textOf(input.rundown);
            const current = () => !state.closed && state.doc.documentId === sourceKey && state.doc.expeditionId === expeditionId;
            if (!sourceKey || !state.doc.rundown) return toolRefused('NO_DOCUMENT', 'No Rundown is open in the map editor', line);
            if (!level || !state.doc.rundown.expeditions.some(entry => entry.id === level))
                return toolRefused('NOT_FOUND', 'Level ' + (level || '(none open)') + ' not found in this Rundown', line);
            if (!state.doc.projectsLoaded) await state.doc.refreshWorkshop();
            if (!current()) return toolRefused('STALE', 'The open work changed', line);
            if (targetKey === sourceKey) return toolRefused('BAD_ARGS', 'rundown is the open Rundown; give another one', line);
            if (!state.doc.savedProjects.some(record => record.key === targetKey))
                return toolRefused('NOT_FOUND', 'Rundown ' + targetKey + ' not found; copy an id from site_open {workshop:"map"}', line);
            let reason = '';
            try {
                const transferred = await state.transferExpedition(level, targetKey, mode, text => (reason = text));
                if (!transferred) return toolRefused('FAILED', reason || t('map.levelModal.transferFailed'), line, reason);
                // A moved level leaves the Rundown the open editor holds: back to that Rundown's page, as the board does after a move.
                const left = mode === 'move' && current() && expeditionId === level;
                if (left) state.openRundown(sourceKey);
                return toolDone({level: transferred, rundown: targetKey, work: targetKey + '/' + transferred, ...(left ? {leftEditor: true} : {})}, line);
            } catch (error) {
                return toolRefused('FAILED', errorMessage(error), line);
            }
        };
    const restore = async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
        const line = stepText('level_restore'),
            source = levelRecycleSource(state),
            trash = textOf(input.trash);
        try {
            if (!(await source.listTrash()).some(row => row.trashId === trash))
                return toolRefused('NOT_FOUND', 'Deleted level ' + trash + ' not found; map_read recycledLevels lists them', line);
            const level = await source.restoreTrash(trash);
            return toolDone({level, work: state.doc.documentId + '/' + level}, line);
        } catch (error) {
            return toolRefused('FAILED', errorMessage(error), line);
        }
    };
    const roomToWorkshop = async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
        const line = stepText('room_toWorkshop'),
            {rundown, project} = state.doc,
            room = project?.rooms.find(row => row.id === input.room);
        if (!rundown || !room) return toolRefused('NOT_FOUND', 'Room ' + textOf(input.room) + ' not found in the open level', line);
        const reference = room.reference,
            record = reference && rundown.roomLibrary?.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
        if (!record || !Reflect.has(room, 'build'))
            return toolRefused('BAD_ARGS', 'This is a vanilla room: it has no work to edit. room_replaceTemplate swaps it for another room', line);
        try {
            const opened = await state.doc.roomForWorkshop(record, portableRoomArchive(rundown.roomLibrary!, [record.reference]));
            return toolDone({work: opened.id, separate: opened.separate}, line);
        } catch (error) {
            return toolRefused('FAILED', errorMessage(error), line);
        }
    };
    return {
        level_copyTo: transfer('copy', 'level_copyTo'),
        level_moveTo: transfer('move', 'level_moveTo'),
        level_restore: restore,
        room_toWorkshop: roomToWorkshop
    };
}
