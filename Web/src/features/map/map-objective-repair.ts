import type {MapObjectiveIssue} from '../../forge/map/map-objective-checks.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {objectiveKey} from '../../forge/map/map-objective-zones.ts';
import type {MapAddContext} from './place/map-add-context.ts';
import {taskRoles} from '../../forge/map/map-task-roles.ts';
import {taskRoleObjective} from './map-task-context.ts';
import {t} from '../../shared/i18n/i18n.ts';

export type ObjectiveRepair = {label: string; field?: string} & (
    | {kind: 'task' | 'placement' | 'allocation' | 'settings' | 'waves' | 'timing'}
    | {kind: 'device'; device: 'generator' | 'terminal'}
    | {kind: 'room'; room: 'reactor' | 'hsu-activation'}
);
export const objectiveRepairField = (issue: MapObjectiveIssue) =>
    'map-objective-repair:' + JSON.stringify([issue.code, issue.objectiveIndex, issue.objectId, issue.path ?? null]);

/** Route each authored omission to an existing editor. Game-only uncertainty has no pretend repair. */
export function objectiveRepair(issue: MapObjectiveIssue, language: string): ObjectiveRepair | null {
    const code = issue.code.replace(/^objective-/, ''),
        label = (key: string, params: Record<string, unknown> = {}) => t('mapNativeChecks.fix.' + key, params, language);
    if (['native-data-loading', 'completion-unverified', 'sequence-source-unverified'].includes(code)) return null;
    if (code === 'missing' || code === 'type') return {kind: 'task', label: label('chooseTask')};
    if (code.startsWith('event-')) return {kind: 'timing', label: label('eventTiming')};
    if (code === 'reactor-room' || code === 'hsu-activation-room') {
        const room = code === 'reactor-room' ? 'reactor' : 'hsu-activation';
        return {kind: 'room', room, label: label('addRoom', {room: label('room.' + room)})};
    }
    if (code === 'item-allocation') return issue.objectId ? {kind: 'allocation', label: label('allowItems')} : null;
    if (code === 'generators-missing') return {kind: 'device', device: 'generator', label: label('addDevice', {device: label('device.generator')})};
    if (['terminal-unavailable', 'terminals-missing', 'reactor-verify-terminal', 'uplink-terminal-unavailable'].includes(code))
        return {kind: 'device', device: 'terminal', label: label('addDevice', {device: label('device.terminal')})};
    if (
        [
            'zone-reference',
            'zone-empty',
            'zone-missing',
            'item-zones-auto',
            'download-zone-auto',
            'hsu-missing',
            'generator-cluster',
            'power-cell-supply',
            'hsu-zone-auto',
            'reactor-zone-auto',
            'uplink-zones-missing',
            'uplink-overlap'
        ].includes(code)
    )
        return {kind: 'placement', label: label('chooseZones')};
    if (code.startsWith('reactor-wave') || code.startsWith('reactor-verify')) return {kind: 'waves', label: label('editWaves')};
    if (code === 'retrieve-items') return {kind: 'settings', label: label('chooseItem'), field: 'retrieve-item-list'};
    if (code === 'item-missing') return {kind: 'settings', label: label('chooseItem')};
    if (
        code.startsWith('count-') ||
        [
            'terminal-count',
            'item-count',
            'item-capacity',
            'terminal-command',
            'retrieve-unmarked',
            'power-cell-count',
            'hsu-item-source',
            'survival-time',
            'survival-instant',
            'download-count',
            'download-command',
            'sequence-filter'
        ].includes(code)
    )
        return {kind: 'settings', label: label('editSettings')};
    return null;
}

/** Repair enters the same add flow with its actual device and objective slot already chosen. */
export function objectiveDeviceAddContext(project: MapProject, issue: MapObjectiveIssue, type: number | null, device: 'generator' | 'terminal'): MapAddContext {
    const kind = device === 'generator' ? 'generator' : type === 12 ? 'download-terminal' : type === 8 || type === 13 ? 'uplink-terminal' : 'terminal';
    const title = t(kind === 'terminal' ? 'mapNativePlacementUi.ordinaryTerminal' : 'mapProject.fixed_object_label_' + kind.replace('-', '_'));
    const role = taskRoles(project, kind).find(row => {
        const context = taskRoleObjective(row);
        return context && objectiveKey(context) === objectiveKey(issue.context) && (!issue.objectId || row.zoneIds.includes(issue.objectId));
    });
    return {
        category: 'devices',
        zoneId: issue.objectId ?? undefined,
        entry: kind === 'terminal' ? {kind: 'terminal', id: 'device:terminal', title} : {kind: 'task', id: 'task:' + kind, device: kind, title},
        ...(role ? {taskRoleKey: role.key} : {})
    };
}
