import {parseInteriorDoorObjectId} from './map-interior-doors.ts';
import {behaviorDisplayName} from '../behavior-name.ts';
import type {MapProject} from './map-types.ts';
import {BehaviorDocumentReadError, inspectBehavior, readBehaviorLibrary, type BehaviorLibrary} from '../behavior-library.ts';
import {behaviorHostMisfitParams, behaviorHostMisfitText, graphDocumentRegistry, idleTriggers, loopWholeListUses} from '../graph-document.ts';
import {forgeGraphIssueCodes, type ForgeGraphIssue} from '../graph.ts';
import {nativeResourceReferenceProblems} from './map-native-resource-references.ts';
import {nodeNames, nodePortLabel, nodeTerm} from '../logic-node-copy.ts';
import {officialEnemyType} from './map-enemy-mounts.ts';
import {mapLevelObjectCategories, mapLevelObjectNameLimit, parseTerminalObjectTarget, namedObjectRef} from './map-level-objects.ts';
import {authoringAddressSource} from './map-object-choices.ts';
import {createMapObjectReferenceContext, mapObjectReferenceLiterals, mapObjectReferenceMemo, mapObjectReferenceProblems} from './map-object-references.ts';
import {
    variableInitialMatches,
    variableNeedsOwner,
    variableScopeLifetimes,
    variableScopes,
    variableValueTypes,
    unregisteredSharedLevelNames,
    levelGlobalRegistrationProblems
} from './map-variables.ts';
import {runtimeDeclarationId} from '../runtime-schema.ts';
import {mechanismTokenPattern} from '../mechanism-library.ts';
import {
    mapMountHostAllowed,
    mapMountHostCategories,
    mapMountLimit,
    levelObjectTargetGone,
    mountDefinition,
    mountedDocument,
    mountMisfit,
    unmountedBehaviors
} from './map-mounts.ts';
import {messageIndex} from './map-message-index.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {freezeForgeJson, isImmutableForgeJson} from '../json.ts';
import {errorMessage, isRecord} from '../json.ts';
import {type MapIssue, issue} from './map-issues.ts';
import {nativeNumber} from './map-native-values.ts';
import {parseMapObjectReference} from '../map-object-address.ts';
import {fields, validText, array} from './map-validation-fields.ts';

/** 保存只核形状与使用领域；未接完的行为仍是可重开的草稿，执行校验由检查和导出负责。 */
export function validateBehaviorDraft(input: unknown, domain: 'map' | 'enemy'): BehaviorLibrary {
    // A level's behaviors are a frozen branch that most edits leave untouched: read each one once per domain.
    const reusable = isImmutableForgeJson(input),
        known = reusable ? readLibraries.get(input as object)?.get(domain) : undefined;
    if (known) return known;
    const library = readBehaviorLibrary(input);
    for (const {document} of library.definitions) {
        if (document.graph.domain !== 'logic' && document.graph.domain !== domain) throw Error(t('authoringMessages.englisherrors.behaviorContext'));
    }
    if (reusable) {
        let rows = readLibraries.get(input as object);
        if (!rows) readLibraries.set(input as object, (rows = new Map()));
        rows.set(domain, freezeForgeJson(library));
    }
    return library;
}
const readLibraries = new WeakMap<object, Map<string, BehaviorLibrary>>();

/** Execution problems block export, while the same documents remain valid editable drafts. */
export function behaviorDraftIssues(library: BehaviorLibrary, domain: 'map' | 'enemy', path: string, project?: MapProject): MapIssue[] {
    const addressSources = project ? [authoringAddressSource(project)] : [];
    const addressLevels = project ? [project.id] : [],
        memo = mapObjectReferenceMemo();
    const inspectionContext = project ? {...createMapObjectReferenceContext(addressSources, addressLevels, memo), complete: true} : {};
    return library.references.flatMap(reference => {
        const source = library.definitions.find(row => row.document.id === reference.behavior)?.document;
        if (!source) return [];
        const mounts = project?.mounts.filter(mount => mount.behavior === reference.id) ?? [];
        const documents = (mounts.length ? mounts.map(mount => mountedDocument(source, mount)) : [source]).map(document => freezeForgeJson(document));
        const referenceIssues: MapIssue[] = project
            ? documents.flatMap(document => {
                  if (!mapObjectReferenceLiterals(document).length) return [];
                  return mapObjectReferenceProblems(document, addressSources, addressLevels, memo).map(({literal, message}) => ({
                      ...issue('map_object_reference', path, {detail: message}),
                      behavior: {id: reference.id, node: literal.node, ...(literal.parameter ? {parameter: literal.parameter} : {})}
                  }));
              })
            : [];
        if (project && !mounts.length) return referenceIssues;
        if (referenceIssues.length) return referenceIssues;
        return [
            ...referenceIssues,
            ...documents.flatMap(document => {
                const failures = inspectBehavior(document, domain, inspectionContext).issues;
                const registry = graphDocumentRegistry(document),
                    names = nodeNames(document.graph.nodes, id => registry.getCapability(id), document.layout.nodeNames);
                const fieldOf = (target: {node?: string; port?: ForgeGraphIssue['port']; parameter?: string}) => {
                    const node = document.graph.nodes.find(row => row.id === target.node),
                        capability = node && registry.getCapability(node.capabilityId);
                    const port = target.port && capability?.graph?.[target.port.side].find(row => row.id === target.port!.id);
                    return {
                        port,
                        parameter: target.parameter ? capability?.graph?.parameters.find(row => row.id === target.parameter) : undefined,
                        label:
                            port && node
                                ? nodePortLabel(port, node.capabilityId)
                                : target.parameter
                                  ? nodeTerm('parameter', target.parameter)
                                  : t('mapProject.behaviorCardSettings')
                    };
                };
                // A saved enemy or scan choice is resolved the way the export resolves it, so a choice the export would refuse is named here.
                const resourceIssue = (target: {node: string; port?: ForgeGraphIssue['port']; parameter?: string}, reason: string): MapIssue => ({
                    ...issue('behavior_resource_reference', path, {
                        behavior: behaviorDisplayName(document),
                        card: names.get(target.node) ?? t('logic.unknownCard'),
                        field: fieldOf(target).label,
                        reason
                    }),
                    behavior: {id: reference.id, ...target}
                });
                const resourceIssues = project
                    ? nativeResourceReferenceProblems(document, addressSources, addressLevels).map(row => resourceIssue(row.target, row.message))
                    : [];
                // The alarm command refuses start on the whole level at run time (Mods/ForgeEngine/Map/Native/Waves/AlarmActions.cs, LevelStartUnsupportedCode): the game has no
                // native call that raises the whole level, only one that clears it, so the card would do nothing.
                const cardIssues: MapIssue[] = document.graph.nodes
                    .filter(node => node.capabilityId === 'forge.action.map.alarm' && node.parameters.scope === 'level' && node.parameters.mode === 'start')
                    .map(node => ({
                        ...issue('alarm_level_start', path, {
                            behavior: String(behaviorDisplayName(document)),
                            card: names.get(node.id) ?? t('logic.unknownCard')
                        }),
                        behavior: {id: reference.id, node: node.id}
                    }));
                if (project) cardIssues.push(...alarmTargetIssues(project, document, names, reference.id, path));
                cardIssues.push(...resourceIssues);
                if (!failures.length) return cardIssues;
                return [
                    ...cardIssues,
                    ...failures.map(failure => {
                        const problem = failure.issue ?? {code: forgeGraphIssueCodes.format, path, params: {}, diagnostic: failure.detail};
                        const {port, parameter, label: field} = fieldOf(problem);
                        // A resource value the card cannot read was not picked from its list (a script or an old save wrote it).
                        if (
                            problem.node &&
                            (port?.type === 'resource' || parameter?.type === 'resource') &&
                            (problem.code === forgeGraphIssueCodes.inputInvalid || problem.code === forgeGraphIssueCodes.parameterInvalid)
                        )
                            return resourceIssue(
                                {
                                    node: problem.node,
                                    ...(problem.port ? {port: problem.port} : {}),
                                    ...(problem.parameter ? {parameter: problem.parameter} : {})
                                },
                                t('mapProject.behaviorResourceUnreadable')
                            );
                        const code =
                            problem.code === forgeGraphIssueCodes.inputRequired
                                ? 'behavior_input_required'
                                : problem.code === forgeGraphIssueCodes.parameterMissing
                                  ? 'behavior_parameter_required'
                                  : 'behavior_graph';
                        return {
                            ...issue(code, path, {
                                behavior: behaviorDisplayName(document),
                                card: problem.node ? (names.get(problem.node) ?? t('logic.unknownCard')) : t('mapProject.behaviorCardSettings'),
                                field
                            }),
                            graphIssue: problem,
                            behavior: {
                                id: reference.id,
                                ...(problem.node ? {node: problem.node} : {}),
                                ...(problem.port ? {port: problem.port} : {}),
                                ...(problem.parameter ? {parameter: problem.parameter} : {})
                            }
                        };
                    })
                ];
            })
        ];
    });
}

/** The alarm command reads the puzzle of the door its target names (the zone's entry door, or the door itself) and answers
 *  `alarm-not-found` when that door has no scan (Mods/ForgeEngine/Map/Native/Waves/AlarmActions.cs `Resolve`): a door or zone
 *  wired straight into an alarm card whose entry door has no scan can never raise or clear anything. Targets computed at run time are not judged. */
function alarmTargetIssues(
    project: MapProject,
    document: ReturnType<typeof mountedDocument>,
    names: ReadonlyMap<string, string>,
    behavior: string,
    path: string
): MapIssue[] {
    const nodes = new Map(document.graph.nodes.map(node => [node.id, node]));
    return document.graph.nodes.flatMap(node => {
        if (node.capabilityId !== 'forge.action.map.alarm' || node.parameters.scope === 'level') return [];
        return document.graph.edges.flatMap(edge => {
            const source = edge.to.node === node.id && edge.to.port === 'targets' ? nodes.get(edge.from.node) : undefined;
            const target = source?.capabilityId === 'forge.selector.target.map_object' ? parseMapObjectReference(source.parameters.address) : null;
            if (!target || target.levelId !== project.id) return [];
            const zone =
                target.category === 'zone'
                    ? project.zones.find(row => row.id === target.objectId)
                    : target.category === 'door'
                      ? project.zones.find(row => row.entryDoorId === target.objectId)
                      : undefined;
            // The door's scan is a vanilla block number or, once the export owns a copy, a block reference; 0 or nothing is no scan.
            const enter = zone?.nativeFields.ChainedPuzzleToEnter;
            if (!zone || nativeNumber(enter) || (enter !== null && typeof enter === 'object')) return [];
            return [
                {
                    ...issue('alarm_target_no_alarm', path, {
                        behavior: String(behaviorDisplayName(document)),
                        card: names.get(node.id) ?? t('logic.unknownCard'),
                        target: target.name
                    }),
                    behavior: {id: behavior, node: node.id}
                }
            ];
        });
    });
}

/** 作者敌人变体自己的行为：行为挂在变体块上（合同 §4.1「敌人行为只在敌人编辑器里挂」），所以校验
 *  落在 `native.blocks` 里那一块 Enemy 的 `behaviors` 上——地图工程不再有第二份敌人挂载表。
 *  这里严格核对存储形状与敌人域；未完成的行为仍能保存。执行就绪性由检查和导出共用的
 *  实际依赖闭包校验，留在工程里但不再使用的敌人作品不生成挂载。 */
export function validateVariantBehaviors(project: MapProject, errors: MapIssue[]): void {
    for (const [index, block] of (project.native?.blocks ?? []).entries()) {
        if (!isRecord(block) || block.behaviors === undefined) continue;
        try {
            validateBehaviorDraft(block.behaviors, 'enemy');
            // Stored work copies can outlive their last placement. Execution readiness belongs
            // to the shared check/export dependency closure, which knows whether this Enemy ships.
        } catch (error) {
            errors.push(
                issue('behavior_document', 'native.blocks[' + index + '].behaviors', {
                    detail: errorMessage(error),
                    ...(error instanceof BehaviorDocumentReadError ? error.context : {})
                })
            );
        }
    }
}

/** 具名对象层：一行是「一个名字指向工程里的某个目标」。名字在工程内唯一，改名不影响 target；
 *  目标的形状随类别固定，缺目标或目标不存在都在这里报错，而不是留到导出期才炸。 */
export function validateLevelObjects(project: MapProject, errors: MapIssue[], warnings: MapIssue[]): void {
    if (!array(project.levelObjects, 'levelObjects', 'levelObjects', errors)) return;
    const names = new Set(),
        ids = new Set();
    for (const [index, row] of project.levelObjects.entries()) {
        const path = `levelObjects[${index}]`;
        if (!fields(row, ['id', 'name', 'category', 'target', 'locator'], path, errors)) continue;
        if (validText(row.id, 'id', `${path}.id`, errors, {id: true})) {
            if (ids.has(row.id)) errors.push(issue('duplicate_id', `${path}.id`, {field: 'named object', id: row.id}, [row.id]));
            ids.add(row.id);
        }
        if (!validText(row.name, 'named object name', `${path}.name`, errors, {max: mapLevelObjectNameLimit})) continue;
        if (names.has(row.name)) errors.push(issue('level_object_name', `${path}.name`, {name: row.name}));
        names.add(row.name);
        if (!mapLevelObjectCategories.includes(row.category)) {
            errors.push(issue('enum', `${path}.category`, {field: 'named object category', value: row.category}));
            continue;
        }
        if (typeof row.target !== 'string') {
            errors.push(issue('level_object_target', `${path}.target`, {name: row.name, category: row.category}));
            continue;
        }
        if (row.category === 'level' || row.category === 'player') {
            // 关卡与全体玩家各自只有一份身份，目标就是类别自己的名字。
            if (row.target !== row.category) errors.push(issue('level_object_target', `${path}.target`, {name: row.name, category: row.category}));
        } else if (row.category === 'terminal') {
            validText(row.target, 'target', `${path}.target`, errors, {id: true});
        } else if (row.category === 'reactor' || row.category === 'uplink') {
            if (
                !row.locator ||
                !fields(row.locator, ['zoneId', 'serial'], `${path}.locator`, errors) ||
                typeof row.locator.zoneId !== 'string' ||
                !Number.isSafeInteger(row.locator.serial) ||
                row.locator.serial < 0
            )
                errors.push(issue('level_object_target', `${path}.target`, {name: row.name, category: row.category}));
        } else if (
            !(row.category === 'door' && parseInteriorDoorObjectId(row.target)) &&
            !validText(row.target, 'target', `${path}.target`, errors, {id: true})
        ) {
            // 具体存在性由后面按类别比对，这里只管拼写。
        }
    }
    for (const [index, row] of project.levelObjects.entries()) {
        if (!isRecord(row) || typeof row.target !== 'string') continue;
        const path = `levelObjects[${index}].target`;
        if (row.category === 'door' && levelObjectTargetGone(project, row))
            warnings.push(issue('level_object_missing', path, {name: row.name}, [row.id, row.target]));
        if (row.category === 'zone' && !project.zones.some(zone => zone.id === row.target))
            warnings.push(issue('level_object_missing', path, {name: row.name}, [row.id, row.target]));
        if (row.category === 'wave' && !project.native?.blocks?.some(block => block.id === row.target))
            errors.push(issue('reference', path, {field: 'wave', id: row.target}, [row.id, row.target]));
        if (row.category === 'generator' && !project.rooms.some(room => room.fixedItems?.some(item => item.kind === 'generator' && item.id === row.target)))
            warnings.push(issue('level_object_missing', path, {name: String(row.name)}, [row.id]));
        if (row.category === 'terminal') {
            const target = parseTerminalObjectTarget(project, row.target);
            if (!target) warnings.push(issue('level_object_missing', path, {name: row.name}, [row.id]));
        }
        // 触发区、定点物品与传送箱删掉时挂载随它一起回收（`pruneLevelObjects`）；这里挡住仍指向已删对象的工程，免得导出才报错。
        if (
            (row.category === 'enemy' ||
                row.category === 'trigger_zone' ||
                row.category === 'interaction_point' ||
                row.category === 'item' ||
                row.category === 'shuttlebox' ||
                row.category === 'sentry') &&
            levelObjectTargetGone(project, row)
        )
            warnings.push(issue('level_object_missing', path, {name: String(row.name)}, [row.id]));
    }
}

/** 变量声明层：作用域决定生命周期，所以工程里不写第二份 lifetime；`owner` 只在 object/enemy 上
 *  出现，指向具名对象或官方敌人类型。 */
export function validateVariables(project: MapProject, errors: MapIssue[]): void {
    if (!array(project.variables, 'variables', 'variables', errors)) return;
    const names = new Set(),
        ids = new Set(),
        objectIds = new Set(project.levelObjects.filter(isRecord).map(row => row.id));
    for (const [index, row] of project.variables.entries()) {
        const path = `variables[${index}]`;
        if (!fields(row, ['id', 'name', 'scope', 'type', 'initial', 'owner', 'bindings'], path, errors)) continue;
        if (validText(row.id, 'id', `${path}.id`, errors, {id: true})) {
            // This declaration identity is stable; registered level storage additionally includes
            // the owning package and expedition at compilation, never the display name.
            if (!runtimeDeclarationId(row.id)) errors.push(issue('id', `${path}.id`, {field: 'variable id'}));
            if (ids.has(row.id)) errors.push(issue('duplicate_id', `${path}.id`, {field: 'variable', id: row.id}, [row.id]));
            ids.add(row.id);
        }
        // Saved bindings are structural authoring data. Missing targets and duplicate claims remain
        // editable and are checked by the registration/export resolver, not native picker admission.
        if (row.bindings !== undefined && array(row.bindings, 'variable bindings', `${path}.bindings`, errors)) {
            for (const [bindingIndex, binding] of row.bindings.entries()) {
                const at = `${path}.bindings[${bindingIndex}]`;
                if (!fields(binding, ['behavior', 'node'], at, errors)) continue;
                if (validText(binding.behavior, 'behavior identity', `${at}.behavior`, errors, {max: 256}) && binding.behavior.trim() !== binding.behavior)
                    errors.push(issue('id', `${at}.behavior`, {field: 'behavior identity'}));
                if (validText(binding.node, 'declaration card', `${at}.node`, errors, {max: 128}) && !/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(binding.node))
                    errors.push(issue('id', `${at}.node`, {field: 'declaration card'}));
            }
        }
        if (!validText(row.name, 'variable name', `${path}.name`, errors)) continue;
        if (names.has(row.name)) errors.push(issue('duplicate_id', `${path}.name`, {field: 'variable name', id: row.name}));
        names.add(row.name);
        if (!variableScopes.includes(row.scope)) {
            errors.push(issue('enum', `${path}.scope`, {field: 'variable scope', value: row.scope}));
            continue;
        }
        if (!variableValueTypes.includes(row.type)) {
            errors.push(issue('enum', `${path}.type`, {field: 'variable type', value: row.type}));
            continue;
        }
        if (!variableInitialMatches(row.type, row.initial)) errors.push(issue('variable_initial', `${path}.initial`, {name: row.name, type: row.type}));
        if (variableNeedsOwner(row.scope)) {
            if (typeof row.owner !== 'string' || !row.owner) errors.push(issue('variable_scope_owner', `${path}.owner`, {name: row.name, scope: row.scope}));
            else if (row.scope === 'object' && !objectIds.has(row.owner))
                errors.push(issue('reference', `${path}.owner`, {field: 'named object', id: row.owner}, [row.id, row.owner]));
            else if (row.scope === 'enemy' && !officialEnemyType(row.owner)) errors.push(issue('enemy_type_unknown', `${path}.owner`, {enemyId: row.owner}));
        } else if (row.owner !== undefined) errors.push(issue('variable_scope_owner', `${path}.owner`, {name: row.name, scope: row.scope}));
        if (!(row.scope in variableScopeLifetimes)) errors.push(issue('enum', `${path}.scope`, {field: 'variable scope', value: row.scope}));
    }
}

/** 机关实例层：实例号唯一，记下的挂载和变量必须还在（删除机关靠它们回收，断链就回收不了）。格子里的物品被删不算这里的错：
 *  挂载的校验会点名，面板标红，重选即修复。定义在不在目录里也不查：工程的读取不依赖目录。 */
export function validateFeatures(project: MapProject, errors: MapIssue[], purpose: 'check' | 'read' | 'resource-read' = 'check'): void {
    if (!array(project.features, 'features', 'features', errors)) return;
    const ids = new Set(),
        tokens = new Set();
    for (const [index, row] of project.features.entries()) {
        const path = `features[${index}]`;
        if (!fields(row, ['id', 'name', 'mechanism', 'token', 'mounts', 'created'], path, errors)) continue;
        if (validText(row.id, 'id', `${path}.id`, errors, {id: true})) {
            if (ids.has(row.id)) errors.push(issue('duplicate_id', `${path}.id`, {field: 'feature', id: row.id}, [row.id]));
            ids.add(row.id);
        }
        validText(row.name, 'feature name', `${path}.name`, errors);
        validText(row.mechanism, 'id', `${path}.mechanism`, errors, {id: true});
        if (typeof row.token !== 'string' || !mechanismTokenPattern.test(row.token) || tokens.has(row.token))
            errors.push(issue('feature_token', `${path}.token`, {feature: String(row.name)}, [row.id]));
        tokens.add(row.token);
        const created = (field: string, id: unknown) =>
            errors.push(issue('feature_created', path, {feature: String(row.name), field, id: String(id)}, [row.id, String(id)]));
        if (array(row.mounts, 'mounts', `${path}.mounts`, errors))
            for (const [place, mount] of row.mounts.entries()) {
                if (!fields(mount, ['id', 'part'], `${path}.mounts[${place}]`, errors)) continue;
                if (purpose !== 'resource-read' && !project.mounts.some(value => isRecord(value) && value.id === mount.id)) created('mount', mount.id);
            }
        if (!fields(row.created, ['variables', 'objects'], `${path}.created`, errors)) continue;
        if (array(row.created.variables, 'variables', `${path}.created.variables`, errors))
            for (const id of row.created.variables) if (!project.variables.some(variable => variable.id === id)) created('variable', id);
        array(row.created.objects, 'objects', `${path}.created.objects`, errors);
    }
}

/** 挂载层：一条挂载指向库里的一个行为引用和一个具名对象。引用或对象不在、对象类别没有运行侧挂载目标、
 *  同一份行为在同一个宿主上挂两次，都在这里报错。库里没被任何挂载用到的行为不导出，报成警告。 */
export function validateMounts(
    project: Pick<MapProject, 'behaviors' | 'mounts' | 'levelObjects' | 'variables'>,
    errors: MapIssue[],
    warnings: MapIssue[]
): void {
    if (!array(project.mounts, 'mounts', 'mounts', errors)) return;
    if (project.mounts.length > mapMountLimit) errors.push(issue('mount_limit', 'mounts', {limit: mapMountLimit}));
    const ids = new Set(),
        pairs = new Set(),
        references = new Set((project.behaviors?.references ?? []).map(row => row.id));
    for (const [index, row] of project.mounts.entries()) {
        const path = `mounts[${index}]`;
        if (!fields(row, ['id', 'behavior', 'host', 'inputs'], path, errors)) continue;
        if (validText(row.id, 'id', `${path}.id`, errors, {id: true})) {
            if (ids.has(row.id)) errors.push(issue('duplicate_id', `${path}.id`, {field: 'mount', id: row.id}, [row.id]));
            ids.add(row.id);
        }
        if (typeof row.behavior !== 'string' || !references.has(row.behavior))
            errors.push(issue('mount_behavior', `${path}.behavior`, {behavior: String(row.behavior)}, [row.id]));
        const host = project.levelObjects.find(value => isRecord(value) && value.id === row.host);
        if (!host) errors.push(issue('mount_host', `${path}.host`, {host: String(row.host)}, [row.id]));
        else if (!mapMountHostAllowed(host.category))
            errors.push(
                issue(
                    'mount_host_category',
                    `${path}.host`,
                    {host: namedObjectRef(host), hosts: mapMountHostCategories.map(value => t('mapLevelObjects.category.' + value)).join(' / ')},
                    [row.id]
                )
            );
        else if (typeof row.behavior === 'string') {
            const document = mountDefinition(project, row.behavior)?.document,
                misfit = document && mountMisfit(host.category, document);
            if (misfit) {
                const params = behaviorHostMisfitParams(misfit, document, String(host.name));
                errors.push({...issue('mount_misfit', `${path}.host`, {...params}, [row.id]), message: behaviorHostMisfitText(params, 'zh')});
            }
            if (document && idleTriggers(document).length) warnings.push(issue('mount_idle', `${path}.host`, {}, [row.id]));
            if (document && loopWholeListUses(document).length)
                warnings.push(issue('mount_loop_whole_list', `${path}.host`, {behavior: String(behaviorDisplayName(document))}, [row.id]));
        }
        // 这处挂载自己填的值：只能填行为声明过的空，写进卡字段后行为仍要读得通。
        if (row.inputs !== undefined) {
            const document = typeof row.behavior === 'string' ? mountDefinition(project, row.behavior)?.document : undefined;
            const unknown =
                !isRecord(row.inputs) || Array.isArray(row.inputs)
                    ? ['inputs']
                    : Object.keys(row.inputs).filter(id => !document?.inputs?.some(input => input.id === id));
            if (unknown.length)
                errors.push(
                    issue(
                        'mount_input',
                        `${path}.inputs`,
                        {behavior: document ? String(behaviorDisplayName(document)) : String(row.behavior), input: unknown.join(', ')},
                        [row.id]
                    )
                );
            else if (document) {
                try {
                    mountedDocument(document, row);
                } catch (error) {
                    errors.push(
                        issue('mount_input_value', `${path}.inputs`, {behavior: String(behaviorDisplayName(document)), detail: errorMessage(error)}, [row.id])
                    );
                }
            }
        }
        const pair = row.behavior + '\0' + row.host + '\0' + JSON.stringify(row.inputs);
        if (pairs.has(pair))
            errors.push(issue('mount_duplicate', path, {behavior: String(row.behavior), host: host ? namedObjectRef(host) : String(row.host)}, [row.id]));
        pairs.add(pair);
    }
    for (const id of unmountedBehaviors(project)) warnings.push(issue('behavior_unmounted', 'behaviors', {behavior: behaviorName(project, id)}, [id]));
    validateMessages(project, warnings);
    for (const name of unregisteredSharedLevelNames(project)) warnings.push(issue('variable_unregistered_shared', 'variables', {name}));
    // The registrations the export gate resolves: a draft keeps them for repair, so the check names them as blocking (mapExportBlockingWarningCodes).
    for (const {variable, text} of levelGlobalRegistrationProblems(project))
        warnings.push(issue('variable_registration', 'variables', {detail: text}, [variable]));
}
/** 消息两头对不上只是提醒（武器行为发的消息这里看不到，不阻断）；两段不同原文撞成同一个内部名则导出拒绝（mapExportBlockingWarningCodes）。
 *  机关自己的消息（`mech.<实例号>.`）发了没人收是作者没接这一头或没装那个可选部件，不算问题。 */
function validateMessages(project: Pick<MapProject, 'behaviors' | 'mounts'>, warnings: MapIssue[]): void {
    const {rows, collisions} = messageIndex(project);
    for (const row of rows) {
        const internal = row.text.startsWith('mech.') && mechanismTokenPattern.test(row.text.split('.')[1] ?? '');
        const missing = row.senders.length ? (row.receivers.length || internal ? undefined : row.senders[0]) : row.receivers[0],
            code = row.senders.length ? 'message_unheard' : 'message_unsent';
        if (missing) warnings.push({...issue(code, 'mounts', {message: row.text}, [missing.mount]), behavior: {id: missing.behavior, node: missing.node}});
    }
    for (const {texts} of collisions) warnings.push(issue('message_collision', 'mounts', {first: texts[0], second: texts[1]}));
}
/** 警告里点名行为用文档名：引用 id 是随机串，作者认不出来。 */
function behaviorName(project: Pick<MapProject, 'behaviors' | 'mounts'>, id: string) {
    const document = mountDefinition(project, id)?.document;
    return document ? behaviorDisplayName(document) : id;
}
