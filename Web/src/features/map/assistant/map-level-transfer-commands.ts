import {t} from '../../../shared/i18n/i18n.ts';
import {errorMessage} from '../../../forge/json.ts';
import {textOf, toolDone, toolRefused, type AssistantToolResult} from '../../../shared/editor/assistant/assistant-workshop.ts';
import type {MapState} from '../state/map-state.ts';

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
    return {level_copyTo: transfer('copy', 'level_copyTo'), level_moveTo: transfer('move', 'level_moveTo')};
}
