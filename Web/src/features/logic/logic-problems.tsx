import {useEffect, useMemo, useSyncExternalStore} from 'react';
import {
    absentActorRoles,
    graphDocumentManifest,
    graphDocumentRegistry,
    graphHostPorts,
    loopWholeListUses,
    resolvedDocumentContracts,
    staleGraphItem,
    type GraphDocument
} from '../../forge/graph-document.ts';
import {ForgeGraphValidationError, forgeGraphIssueCodes, type ForgeGraphIssue} from '../../forge/graph.ts';
import {inspectBehavior} from '../../forge/behavior-library.ts';
import type {CapabilityDefinition} from '../../forge/contracts.ts';
import {BehaviorModuleCardError, expandBehaviorModulesTraced, moduleOriginIssue} from '../../forge/behavior-module.ts';
import {nodeNames, nodeTerm} from '../../forge/logic-node-copy.ts';
import {customSoundKey, customSoundReference} from '../../forge/custom-sound.ts';

import {logicErrorMessage, logicErrorTarget, logicIssueWhere, type LogicErrorTarget} from './logic-errors.ts';
import {cardOptionIssueText} from './logic-card-option-rows.ts';
import type {CardOptionIssue} from '../../forge/card-options.ts';
import {logicText as text} from './logic-copy.ts';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {onWorkshopSaved} from '../../shared/lib/workshop-change.ts';
import type {EditorProblem, ProblemSeverity} from '../../shared/editor/problems.tsx';
import {permissionGroups} from '../../shared/editor/permission-copy.ts';
import {mountDefinition, mountMisfit} from '../../forge/map/map-mounts.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {pendingChoices, pendingIssue} from '../../forge/behavior-pending-inputs.ts';
import {behaviorInputLabel} from './template-catalog.ts';
import {authoringAddressSource} from '../../forge/map/map-object-choices.ts';
import {mapObjectReferenceProblems, resolveMapObjectReferences} from '../../forge/map/map-object-references.ts';
import {missingLevelResources, levelResourceProblemText, type LevelResourceScope} from './level-resource-problems.ts';
import {levelResourceScope, loadAreaResourceCatalog, resourceEntriesVersion, subscribeResourceEntries, unhostedLevelResources} from './resource-data.ts';
import {useBehaviorHostName} from './behavior-fit.ts';
import {hasNativeScanResources, nativeResourceReferenceProblems} from '../../forge/map/map-native-resource-references.ts';
import type {MapObjectAddressSource} from '../../forge/map/map-object-address.ts';
import {Button} from '../../shared/ui/button.tsx';

// 一份行为的全部问题（FORGE-FRAMEWORK §4.5 W3）：只读这份行为本身，所以行为编辑器的「检查」、导出确认与
// 覆盖层里的问题数读的是同一份。卡片上的红点、画布的下一步提示也从这里取。

type Severity = 'error' | 'warning' | 'info';
/** A problem opens its card, port or wire when it has a target; one without only reads. */
export interface LogicProblem {
    id: string;
    severity: Severity;
    message: string;
    code?: string;
    where?: string;
    target?: LogicErrorTarget;
    update?: boolean;
    fixSound?: string;
    /** A value the author exposed as a behavior input and has not chosen yet (or a check that waits for it): guidance, not a mistake. */
    pending?: boolean;
    /** An item the card no longer has (`staleGraphItem`): the issue `removeStaleGraphItem` takes to drop exactly that item. */
    stale?: ForgeGraphIssue;
}

/** What the cards of this behaviour may change in the game, read from the release the site ships (a document's own
 *  manifest is not read any more), so the settings page and the check say the same thing. */
export function behaviorPermissions(document: GraphDocument): string[] {
    const registry = graphDocumentRegistry(document),
        manifest = graphDocumentManifest(document);
    let bindingIds: string[] = [];
    try {
        bindingIds = registry.resolveUsage(
            document.graph.nodes.filter(node => node.bindingId).map(node => ({capabilityId: node.capabilityId, bindingId: node.bindingId}))
        ).bindingIds;
    } catch {
        /* The structured blocker already explains why the binding closure cannot resolve. */
    }
    return [...new Set(bindingIds.flatMap(id => manifest.bindingSupport.find(row => row.bindingId === id)?.requiredPermissions ?? []))].sort();
}
function compileInfo(document: GraphDocument, hostName: string, compiledPermissions?: readonly string[]) {
    const permissions = compiledPermissions ?? behaviorPermissions(document);
    return {changes: permissionGroups(permissions), mount: hostName};
}
/** One row per issue: a path such as `graph` is shared by every card an issue names, so the card, port and wire it points at keep rows apart. */
const issueKey = (prefix: string, issue: ForgeGraphIssue) =>
    [prefix, issue.code, issue.path, issue.node ?? '', issue.port ? issue.port.side + '.' + issue.port.id : '', issue.parameter ?? '', issue.edge ?? ''].join(
        ':'
    );
function graphProblem(issue: ForgeGraphIssue, document: GraphDocument, names: ReadonlyMap<string, string>): LogicProblem {
    const target = logicErrorTarget(issue, document);
    const option =
        issue.code === forgeGraphIssueCodes.optionInvalid
            ? ({
                  block: issue.params.block,
                  field: issue.params.field,
                  code: issue.params.optionCode
              } as CardOptionIssue)
            : null;
    return {
        id: issueKey('graph', issue),
        code: issue.code,
        severity: 'error',
        message:
            option && issue.node
                ? shell('optionProblem', {node: names.get(issue.node) ?? issue.node, reason: cardOptionIssueText(option)})
                : logicErrorMessage(issue, document, {located: true}),
        where: logicIssueWhere(issue, document),
        target,
        ...(staleGraphItem(document, issue) ? {stale: issue} : {})
    };
}

/** Everything that keeps the behaviour from exporting or should be looked at, one row each. */
export function behaviorProblems(
    document: GraphDocument,
    level: MapProject | null = null,
    resources: LevelResourceScope | null = null,
    hostName = t('glance.behavior.lockedHostUnavailable')
): LogicProblem[] {
    const registry = graphDocumentRegistry(document);
    let resolved: ReturnType<typeof resolvedDocumentContracts>;
    try {
        resolved = resolvedDocumentContracts(document, registry);
    } catch {
        resolved = new Map();
    }
    const names = nodeNames(document.graph.nodes, id => registry.getCapability(id), document.layout.nodeNames);
    const metas = new Map<string, CapabilityDefinition | undefined>(
        document.graph.nodes.map(node => {
            const definition = registry.getCapability(node.capabilityId);
            const contract = resolved.get(node.id);
            return [node.id, definition?.graph && contract ? {...definition, graph: contract} : definition];
        })
    );
    const name = (id: string) => names.get(id) ?? id;
    const rows: LogicProblem[] = [];
    // Every entry trigger in a hosted behaviour has to report that host. A second trigger that cannot hear it would compile a plan that never runs there.
    const host = document.layout.host;
    if (host)
        for (const id of document.graph.entrypoints) {
            const node = document.graph.nodes.find(row => row.id === id),
                capability = node && registry.getCapability(node.capabilityId);
            if (node && capability?.kind === 'trigger' && !graphHostPorts(capability, host).length)
                rows.push({
                    id: 'host-event:' + node.id,
                    severity: 'error',
                    message: t('logic.behaviorInputs.hostEventMismatch', {node: name(node.id), host: hostName}),
                    where: names.get(node.id),
                    target: {node: node.id}
                });
        }
    // 提醒，不阻断：逐个处理里对整个列表做动作，每一轮都会重复一次。
    for (const use of loopWholeListUses(document))
        rows.push({
            id: 'loop-whole-list:' + use.loop + ':' + use.node + ':' + use.port,
            severity: 'warning',
            message: t('logic.loopWholeList', {loop: name(use.loop), node: name(use.node), item: nodeTerm('port', 'item')}),
            where: names.get(use.node),
            target: {node: use.node, port: {side: 'inputs', id: use.port}}
        });
    // 提醒，不阻断：触发卡带不出的事件角色，读出来永远是空的。
    for (const use of absentActorRoles(document))
        rows.push({
            id: 'absent-role:' + use.node,
            severity: 'warning',
            message: t('logic.absentActorRole', {trigger: name(use.trigger), node: name(use.node), role: t(`logic.anchor.${use.role}`)}),
            where: names.get(use.node),
            target: {node: use.node}
        });
    // 导入或复用的行为可能没有宿主锁；实际挂载表仍决定它必须听到哪个对象。
    for (const mount of level?.mounts ?? []) {
        if (mountDefinition(level!, mount.behavior)?.document.id !== document.id) continue;
        const object = level!.levelObjects.find(row => row.id === mount.host);
        const misfit = object && mountMisfit(object.category, document);
        if (!object || misfit?.code !== 'trigger' || rows.some(row => row.id === 'host-event:' + misfit.node)) continue;
        rows.push({
            id: 'host-event:' + misfit.node,
            severity: 'error',
            message: t('logic.behaviorInputs.hostEventMismatch', {node: name(misfit.node), host: object.name}),
            where: names.get(misfit.node),
            target: {node: misfit.node}
        });
    }
    // An audio pack a card still names after the author removed it from this behaviour is a problem at that port.
    const clips = new Set((document.audio ?? []).map(clip => customSoundKey(clip.reference)));
    for (const node of document.graph.nodes)
        for (const port of metas.get(node.id)?.graph?.inputs ?? []) {
            if (port.resourceKind !== 'audio' || !Object.hasOwn(node.inputs ?? {}, port.id)) continue;
            const reference = customSoundReference(node.inputs?.[port.id]);
            if (reference && clips.has(customSoundKey(reference))) continue;
            rows.push({
                id: 'audio:' + node.id + '.' + port.id,
                severity: 'error',
                message: t('logic.customAudio.missingProblem', {node: name(node.id)}),
                where: names.get(node.id),
                target: {node: node.id, port: {side: 'inputs', id: port.id}}
            });
        }
    for (const row of missingLevelResources(document, resources ?? (level ? levelResourceScope(level) : null), level ? undefined : unhostedLevelResources()))
        rows.push({
            id: 'level-resource:' + row.target.node + ':' + cardField(row.target),
            code: 'level_resource_' + row.state,
            severity: 'error',
            message: levelResourceProblemText(document, row),
            where: names.get(row.target.node),
            target: row.target
        });
    let permissions: readonly string[] | undefined;
    {
        // The compiler reads the expanded graph; a problem on a card that came out of a module card points back at that card.
        let origins: ReadonlyMap<string, string> = new Map();
        try {
            const traced = expandBehaviorModulesTraced(document);
            origins = traced.origins;
            // Scan identities need only the saved project, not native layout allocation. Report
            // their card/field first: an invalid native structure (including duplicate scan ids)
            // must not replace this actionable diagnostic with a generic address-binding error.
            const scanSources: MapObjectAddressSource[] = level ? [{project: level, bindings: {layouts: {}, zones: {}, blocks: {}, dimensions: {}}}] : [];
            // A reusable source has no consumer level. The consumer still runs this exact identity,
            // scope and type check before it can write a playable plan; an empty owner set is not deletion evidence.
            const scanProblems = level ? nativeResourceReferenceProblems(traced.document, scanSources, [level.id]) : [];
            if (!level && hasNativeScanResources(traced.document))
                rows.push({id: 'scan-resource:consumer', severity: 'info', message: t('mapPackageUi.authoredScanConsumerPending')});
            for (const {target, message} of scanProblems) {
                const node = origins.get(target.node) ?? target.node,
                    located = node === target.node ? target : {node};
                rows.push({
                    id: 'scan-resource:' + target.node + ':' + cardField(target),
                    code: 'native_scan_reference',
                    severity: 'error',
                    message,
                    where: names.get(node),
                    target: located
                });
            }
            const sources = level ? [authoringAddressSource(level)] : [];
            const problems = mapObjectReferenceProblems(traced.document, sources, level ? [level.id] : undefined);
            for (const {literal, message} of problems) {
                const node = origins.get(literal.node) ?? literal.node;
                rows.push({id: 'map-object:' + node + ':' + (literal.parameter ?? 'host'), severity: 'error', message, where: names.get(node), target: {node}});
            }
            if (!problems.length && !scanProblems.length) {
                const resolved = resolveMapObjectReferences(traced.document, sources, level ? [level.id] : undefined);
                const inspection = inspectBehavior(resolved, document.graph.domain, {complete: true});
                permissions = inspection.permissions;
                // Without a level an empty field is still to choose, and a wire that only cannot be typed until then waits for
                // that choice instead of reading as a second mistake. With a level, a field every mount of this behaviour fills
                // (a mechanism part's terminal or wave) holds the mount's value, which the level check reads per mount; any
                // other empty field is a real gap.
                const mounts = (level?.mounts ?? []).filter(mount => mountDefinition(level!, mount.behavior)?.document.id === document.id);
                const choices = pendingChoices(document).filter(
                    choice => !level || (mounts.length > 0 && mounts.every(mount => Object.hasOwn(mount.inputs ?? {}, choice.input.id)))
                );
                const pendingRow = (issue: ForgeGraphIssue, edgeIndex: number | undefined): LogicProblem | 'mounted' | null => {
                    // The module trace drops the wire's index from the issue, so it is passed in from the compiler's own row.
                    const found = pendingIssue(issue, choices, resolved.graph.edges, edgeIndex);
                    if (found && level) return 'mounted';
                    if (found?.kind === 'field')
                        return {
                            id: 'pending-input:' + issue.node + ':' + found.choice.kind + ':' + found.choice.name,
                            code: issue.code,
                            severity: 'info',
                            pending: true,
                            message: shell('pendingInput', {input: behaviorInputLabel(found.choice.input)}),
                            where: logicIssueWhere(issue, document),
                            target: logicErrorTarget(issue, document)
                        };
                    return found
                        ? {
                              id: 'pending-wait:' + found.edge,
                              severity: 'info',
                              pending: true,
                              message: shell('pendingWait', {node: name(issue.node!), input: behaviorInputLabel(found.choice.input)}),
                              where: logicIssueWhere(issue, document),
                              target: logicErrorTarget(issue, document)
                          }
                        : null;
                };
                for (const [index, failure] of inspection.issues.entries()) {
                    if (failure.issue) {
                        const issue = moduleOriginIssue(failure.issue, origins),
                            pending = pendingRow(issue, failure.issue.edge);
                        if (pending !== 'mounted') rows.push(pending ?? graphProblem(issue, document, names));
                    } else
                        rows.push({id: 'check:' + failure.code + ':' + index, severity: 'error', message: logicErrorMessage(Error(failure.detail), document)});
                }
            }
        } catch (error) {
            if (error instanceof ForgeGraphValidationError)
                rows.push(
                    ...error.issues.map(issue => {
                        let located = moduleOriginIssue(issue, origins);
                        // A step the compiler lowered on its own has no card of its own on the canvas.
                        if (located.node !== undefined && !document.graph.nodes.some(node => node.id === located.node)) {
                            const {node: _node, port: _port, parameter: _parameter, ...rest} = located;
                            located = rest;
                        }
                        return {...graphProblem(located, document, names), id: issueKey('compile', issue)};
                    })
                );
            else if (error instanceof BehaviorModuleCardError)
                rows.push({
                    id: 'compile:module:' + error.node,
                    severity: 'error',
                    message: logicErrorMessage(error, document),
                    where: names.get(error.node),
                    target: logicErrorTarget(error, document)
                });
            else rows.push({id: 'compile:error', severity: 'error', message: logicErrorMessage(error, document)});
        }
    }
    if (document.graph.nodes.length) {
        const info = compileInfo(document, hostName, permissions);
        // A behavior that changes nothing outside its own cards says nothing; the mount line only means something once it is on an object.
        if (info.changes.length) rows.push({id: 'compile:changes', severity: 'info', message: `${text('permissions')}: ${info.changes.join(' · ')}`});
        if (document.layout.host) rows.push({id: 'compile:mount', severity: 'info', message: `${shell('compileMounts')}: ${info.mount}`});
    }
    return rows;
}

/** 同一份问题，文字随语言重读。 */
export function useBehaviorProblems(document: GraphDocument, level: MapProject | null = null) {
    const language = useLanguage();
    const hostName = useBehaviorHostName(document.layout.host);
    const resourcesVersion = useSyncExternalStore(subscribeResourceEntries, resourceEntriesVersion, resourceEntriesVersion);
    const needsAreas = useMemo(() => !level && missingLevelResources(document, null).some(row => row.kind === 'area_field'), [document, level]);
    useEffect(() => {
        if (!needsAreas) return;
        // Refresh after returning from editing another work. The existing source directory publishes loading/failure to the same gate.
        const refresh = () => {
            void loadAreaResourceCatalog(null).catch(() => {
                /* 失败由资源目录的加载状态呈现 */
            });
        };
        refresh();
        return onWorkshopSaved(refresh);
    }, [needsAreas, document.id]);
    return useMemo(() => behaviorProblems(document, level, null, hostName), [document, level, language, resourcesVersion, hostName]);
}

const severities: Record<Severity, ProblemSeverity> = {error: 'blocker', warning: 'warning', info: 'info'};
/** 右栏里一张卡的字段地址，与检查器的 `editorField` 标记共用同一套。 */
export const cardField = (target: LogicErrorTarget) =>
    target.parameter ? `parameter:${target.parameter}` : target.port ? `port:${target.port.side}:${target.port.id}` : 'card';
/** 共享编辑器层的问题：有卡的问题点「定位」就选中那张卡、切到「设置」页并聚焦那个端口。 */
export function editorProblems(rows: readonly LogicProblem[], removeStale?: (issue: ForgeGraphIssue) => void): EditorProblem[] {
    return rows.map(row => ({
        id: row.id,
        severity: severities[row.severity],
        message: row.message,
        where: row.where,
        ...(row.target ? {field: {object: row.target.node, page: 'settings' as const, field: cardField(row.target)}} : {}),
        ...(row.stale && removeStale
            ? {
                  fixAction: {
                      kind: 'content' as const,
                      content: (
                          <Button size="sm" variant="outline" data-logic-stale-remove={row.id} onClick={() => removeStale(row.stale!)}>
                              {t('logic.staleRemove')}
                          </Button>
                      )
                  }
              }
            : {})
    }));
}
