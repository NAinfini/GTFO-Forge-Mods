import {MapProjectReadError} from './map-project-read-error.ts';
import {behaviorDocumentReadFailureText} from '../behavior-library.ts';
import {behaviorHostMisfitText, type BehaviorHostMisfitParams} from '../graph-document.ts';
import type {ForgeGraphIssue} from '../graph.ts';
import {formatEnvironmentIssue} from './map-environment.ts';
import type {EnvironmentIssue} from './map-environment.ts';
import {hasMessage, getLanguage, t} from '../../shared/i18n/i18n.ts';
import {triggerZoneProblemText} from './map-trigger-zone.ts';
import type {TriggerZoneProblem} from './map-trigger-zone.ts';
import {interactionPointProblemText} from './map-interaction-point.ts';
import type {InteractionPointProblem} from './map-interaction-point.ts';
import {systemObjectProblemText, type SystemObjectProblem} from './map-system-objects.ts';

interface FormattableIssue {
    code: string;
    message?: string;
    path?: string;
    params?: Record<string, unknown>;
}

export interface MapIssue {
    code: string;
    message?: string;
    path: string;
    params: Record<string, unknown>;
    objectIds: string[];
    roomIds: string[];
    graphIssue?: ForgeGraphIssue;
    /** Authoring diagnostics retain stable identities for navigation; visible text uses card and port names. */
    behavior?: {id: string; node?: string; port?: ForgeGraphIssue['port']; parameter?: string};
}
export function issue(code: string, path = '', params: Record<string, unknown> = {}, objectIds: string[] = [], roomIds: string[] = []): MapIssue {
    return {code, message: t('mapProject.' + code, params, 'zh'), path, params, objectIds, roomIds};
}

/** A level that fails its read check is a save refusal, not an export refusal: say that in the save wording. */
export const saveRefusal = (error: unknown): unknown => (error instanceof MapProjectReadError ? Error(t('mapProject.saveRejected')) : error);

/** Keep named strict-read context and its classification when a parent document rejects it. */
export function mapProjectReadError(issues: readonly MapIssue[]): MapProjectReadError {
    return new MapProjectReadError(issues, issues.map(value => formatIssue(value, getLanguage())).join('\n'));
}

// Issue objects from other producers carry their own message instead of a locale
// key; the same {name} fill keeps those rendering exactly as before.
function formatMessage(template: string, params: Record<string, unknown> = {}) {
    return template.replace(/\{(\w+)\}/g, (_, key: string | number) => String(params[key] ?? `{${key}}`));
}

/** 触发区诊断在工程校验里的码前缀：`trigger_zone.<`site/map-trigger-zone.ts` 的 problem 码>`。 */
export const mapTriggerZoneIssuePrefix = 'trigger_zone.';
/** 编辑期只是警告（草稿照样能存）、导出却会拒绝的问题：触发区和交互点所在房间必须有定位符。
 *  定点物品与敌人的定位检查由问题面板和定点导出器共用的 placementRoomLocatable 负责。 */
export const mapInteractionPointIssuePrefix = 'interaction_point.';
export const mapPlacementExportBlockingWarningCodes: ReadonlySet<string> = new Set([
    'fixed_object_generator_identity_missing',
    'fixed_object_generator_ambiguous',
    'fixed_object_role_missing',
    'fixed_object_room_zone'
]);
/** 指向的对象在游戏里必然落空的引用（警报卡指向没扫描的门、扫描圈必带物品不是本关可拿起的定点物品）：文档照常读入和保存，
 *  问题面板报必须修改，导出拒绝（地图原生规则校验与放置类一起拦）。 */
export const mapReferenceExportBlockingWarningCodes: ReadonlySet<string> = new Set(['alarm_target_no_alarm', 'scan_coverage_required_item']);
export const mapExportBlockingWarningCodes: ReadonlySet<string> = new Set([
    mapTriggerZoneIssuePrefix + 'room_unlocatable',
    mapInteractionPointIssuePrefix + 'room_unlocatable',
    'behavior_input_required',
    'behavior_parameter_required',
    'behavior_graph',
    'behavior_resource_reference',
    'message_collision',
    'map_object_reference',
    'level_object_missing',
    'variable_registration',
    ...mapPlacementExportBlockingWarningCodes,
    ...mapReferenceExportBlockingWarningCodes
]);
/** 一条工程校验里的触发区诊断还原成 `triggerZoneProblemText` 读的那条：码在前缀后面，参数原样。 */
function triggerZoneProblemOf(issue: {code?: unknown; path?: unknown; params?: unknown}): TriggerZoneProblem {
    return {
        path: String(issue?.path ?? ''),
        code: String(issue?.code ?? '').slice(mapTriggerZoneIssuePrefix.length),
        params: (issue?.params ?? {}) as TriggerZoneProblem['params']
    };
}
function interactionPointProblemOf(issue: {code?: unknown; path?: unknown; params?: unknown}): InteractionPointProblem {
    return {
        path: String(issue?.path ?? ''),
        code: String(issue?.code ?? '').slice(mapInteractionPointIssuePrefix.length),
        params: (issue?.params ?? {}) as InteractionPointProblem['params']
    };
}

/** 系统对象诊断的码前缀：system_object.<map-system-objects.ts 的 problem 码>。 */
export const mapSystemObjectIssuePrefix = 'system_object.';
const systemObjectProblemOf = (issue: {code?: unknown; path?: unknown; params?: unknown}): SystemObjectProblem => ({
    path: String(issue?.path ?? ''),
    code: String(issue?.code ?? '').slice(mapSystemObjectIssuePrefix.length),
    params: (issue?.params ?? {}) as SystemObjectProblem['params']
});

export function formatIssue(value: EnvironmentIssue | FormattableIssue, language = 'zh'): string {
    if (value.code === 'behavior_document' && typeof value.params?.readReason === 'string') return behaviorDocumentReadFailureText(value.params, language);
    if (value.code === 'room_tile') return t('mapNativeChecks.issue.roomTile', {}, language);
    if (value.code === 'enemy_budget_count') return t('mapNativeChecks.issue.enemyBudgetCount', {}, language);
    if (value.code === 'mount_idle') return t('mapNativeChecks.issue.mountIdle', {}, language);
    if (value.code.startsWith(mapSystemObjectIssuePrefix)) return systemObjectProblemText(systemObjectProblemOf(value), language);
    if (value.code.startsWith('environment.')) return formatEnvironmentIssue({code: value.code, path: value.path ?? '', params: value.params}, language);
    if (value.code.startsWith(mapTriggerZoneIssuePrefix)) return triggerZoneProblemText(triggerZoneProblemOf(value), language);
    if (value.code.startsWith(mapInteractionPointIssuePrefix)) return interactionPointProblemText(interactionPointProblemOf(value), language);
    if (value.code === 'mount_misfit') return behaviorHostMisfitText(value.params as unknown as BehaviorHostMisfitParams, language);
    const key = 'mapProject.' + value.code;
    if (hasMessage(key, language)) return t(key, value.params || {}, language);
    return formatMessage(('message' in value ? value.message : undefined) || value.code, value.params || {});
}
