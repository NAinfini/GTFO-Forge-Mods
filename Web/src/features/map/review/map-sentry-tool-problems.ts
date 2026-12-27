import {resolveRundownEquipment, type WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import {isSentryTool, sentryToolLockValid} from '../../../forge/map/map-sentry-equipment.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {WorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {encodeSelection} from '../state/map-selection.ts';
import type {MapProblemRow} from './map-problems.ts';

interface MapSentryToolLibrary {
    catalog: WorkshopCatalog;
    items: WorkshopEquipmentItem[];
}
export interface MapSentryToolLibraryState {
    library?: MapSentryToolLibrary;
    loading: boolean;
    error?: unknown;
}
export function mapSentryToolProblems(project: MapProject, state: MapSentryToolLibraryState, language: string): MapProblemRow[] {
    return (project.systemObjects ?? []).flatMap(object => {
        const lock = object.tool;
        if (!lock || !sentryToolLockValid(lock)) return [];
        let code: string | undefined,
            detail = '';
        if (state.loading) code = 'sentryGearLoading';
        else if (state.error || !state.library) {
            code = 'sentryGearError';
            detail = state.error instanceof Error ? state.error.message : '';
        } else {
            try {
                const work = resolveRundownEquipment({weapons: [lock.reference]}, state.library.items)[0];
                code = !isSentryTool(work, state.library.catalog) ? 'problem.sentry_tool_kind' : undefined;
            } catch {
                code = 'problem.sentry_tool_missing';
            }
        }
        return code
            ? [
                  {
                      code: 'sentry-tool:' + code,
                      text: t('mapShell.systemObjects.' + code, {name: lock.name, detail}, language),
                      objectId: object.id,
                      severity: 'blocker' as const,
                      where: object.name,
                      field: {
                          object: encodeSelection({id: object.id, type: 'system-object', roomId: object.roomId}),
                          page: 'settings' as const,
                          field: 'system.sentry.gearId'
                      }
                  }
              ]
            : [];
    });
}
