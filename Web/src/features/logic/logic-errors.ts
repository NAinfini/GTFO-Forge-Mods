import type {GraphEntityKind} from '../../forge/generated/wire.ts';
import {entityKindsText} from '../../forge/binding-selection.ts';
import {BehaviorDocumentReadError, behaviorDocumentReadFailureText} from '../../forge/behavior-library.ts';
import {ProjectFileExtension, ProjectFileTooLarge} from '../../shared/storage/project-file.ts';
import {StoredRowError} from '../../forge/storage/stored-row.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import {graphAudioStopIssueCode, graphBindingRefusal, graphDocumentRegistry, resolvedDocumentContracts, staleGraphItem} from '../../forge/graph-document.ts';
import {
    ForgeGraphValidationError,
    forgeGraphCrossTriggerCode,
    forgeGraphDamageDoorAmountCode,
    forgeGraphDamageInputRangeCode,
    forgeGraphDamageInputUnsupportedCode,
    forgeGraphDamageInstigatorCode,
    forgeGraphDamageReceiverKindCode,
    forgeGraphEffectInputRequiredCode,
    forgeGraphEffectInputUnsupportedCode,
    forgeGraphEffectSizeCode,
    forgeGraphTeleportDestinationCode,
    forgeGraphEffectHandleUncancellableCode,
    forgeGraphHudCombinationCode,
    forgeGraphInputPairConflictCode,
    forgeGraphInputPairMissingCode,
    forgeGraphIssueCodes,
    forgeGraphMessageEmptyCode,
    forgeGraphAudioSourceRequiredCode,
    forgeGraphAudioSourceConflictCode,
    forgeGraphAudioTargetConflictCode,
    forgeGraphModelTransformAxisMissingCode,
    forgeGraphOutsideEntryCode,
    forgeGraphProjectileSpeedRequiredCode,
    forgeGraphRecipientRequiredCode,
    forgeGraphSettingCombinationCode,
    forgeGraphVariableSubjectCode,
    type ForgeGraphIssue
} from '../../forge/graph.ts';
import {forgeEngineCompileIssueCodes} from '../../forge/runtime-compiler.ts';
import {forgeVariableIssueCodes} from '../../forge/variable-lowering.ts';
import {CustomSoundError} from '../../forge/custom-sound.ts';
import {BehaviorModuleCardError} from '../../forge/behavior-module.ts';
import {behaviorInputLabel} from './template-catalog.ts';
import {hasMessage, languages, t} from '../../shared/i18n/i18n.ts';
import {nodeNames, nodeOptionLabel, nodeParameterLabel, nodePortLabel, nodeTerm} from '../../forge/logic-node-copy.ts';
import {errorMessage} from '../../forge/json.ts';

/** A refusal the editor itself words for the author (already in the current language), shown as written. */
export class LogicNotice extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'LogicNotice';
    }
}

/** The refusals whose sentences name the receiver and the input. */
const forgeGraphDamageCodes: ReadonlySet<string> = new Set([
    forgeGraphDamageReceiverKindCode,
    forgeGraphDamageDoorAmountCode,
    forgeGraphDamageInstigatorCode,
    forgeGraphDamageInputUnsupportedCode,
    forgeGraphDamageInputRangeCode
]);
const forgeGraphEffectCodes: ReadonlySet<string> = new Set([forgeGraphEffectInputRequiredCode, forgeGraphEffectInputUnsupportedCode, forgeGraphEffectSizeCode]);

const graphFailureKeys: Readonly<Record<string, string>> = {
    [graphAudioStopIssueCode]: 'audioStop',
    [forgeGraphIssueCodes.format]: 'format',
    [forgeGraphIssueCodes.empty]: 'empty',
    [forgeGraphIssueCodes.entrypoints]: 'structure',
    [forgeGraphIssueCodes.capabilityUnknown]: 'binding',
    [forgeGraphIssueCodes.capabilityVersion]: 'binding',
    [forgeGraphIssueCodes.capabilityContract]: 'divergent',
    [forgeGraphIssueCodes.nodePlacement]: 'contract',
    [forgeGraphIssueCodes.bindingMismatch]: 'binding',
    [forgeGraphIssueCodes.bindingRole]: 'binding',
    [forgeGraphIssueCodes.bindingUsage]: 'binding',
    [forgeGraphIssueCodes.parameterPromotion]: 'parameterValue',
    [forgeGraphIssueCodes.parameterUnknown]: 'parameterValue',
    [forgeGraphIssueCodes.parameterMissing]: 'parameter',
    [forgeGraphIssueCodes.parameterInvalid]: 'parameterValue',
    [forgeGraphIssueCodes.optionShape]: 'cardOption',
    [forgeGraphIssueCodes.optionInvalid]: 'cardOption',
    [forgeGraphIssueCodes.inputUnknown]: 'input',
    [forgeGraphIssueCodes.inputInvalid]: 'input',
    [forgeGraphIssueCodes.entrypointNotTrigger]: 'structure',
    [forgeGraphIssueCodes.triggerUnregistered]: 'structure',
    [forgeGraphIssueCodes.edgePort]: 'ports',
    [forgeGraphIssueCodes.edgeDuplicate]: 'connected',
    [forgeGraphIssueCodes.edgeDriver]: 'connected',
    [forgeGraphIssueCodes.edgePresent]: 'ports',
    [forgeGraphIssueCodes.edgeIncompatible]: 'ports',
    [forgeGraphIssueCodes.inputDriverLiteral]: 'connected',
    [forgeGraphIssueCodes.inputRequired]: 'input',
    [forgeGraphIssueCodes.triggerExecutionInput]: 'ports',
    [forgeGraphIssueCodes.cycle]: 'cycle',
    [forgeGraphIssueCodes.nodeUnreachable]: 'unreachable',
    [forgeGraphIssueCodes.nodeOrphan]: 'orphan',
    [forgeGraphCrossTriggerCode]: 'dataEdgeCrossTrigger',
    [forgeGraphOutsideEntryCode]: 'dataEdgeOutsideEntry',
    [forgeGraphInputPairConflictCode]: 'cardInputPairConflict',
    [forgeGraphInputPairMissingCode]: 'cardInputPairMissing',
    [forgeGraphModelTransformAxisMissingCode]: 'modelTransformAxis',
    [forgeGraphAudioSourceRequiredCode]: 'audioSourceRequired',
    [forgeGraphAudioSourceConflictCode]: 'audioSourceConflict',
    [forgeGraphAudioTargetConflictCode]: 'audioTarget',
    [forgeGraphProjectileSpeedRequiredCode]: 'projectileSpeed',
    [forgeGraphRecipientRequiredCode]: 'recipientRequired',
    [forgeGraphVariableSubjectCode]: 'variableSubject',
    [forgeGraphMessageEmptyCode]: 'messageEmpty',
    [forgeGraphDamageReceiverKindCode]: 'damageReceiverKind',
    [forgeGraphDamageDoorAmountCode]: 'damageDoorAmount',
    [forgeGraphDamageInstigatorCode]: 'damageInstigator',
    [forgeGraphDamageInputUnsupportedCode]: 'damageInput.refused',
    [forgeGraphDamageInputRangeCode]: 'damageRange',
    [forgeGraphEffectInputRequiredCode]: 'effectInputRequired',
    [forgeGraphEffectInputUnsupportedCode]: 'effectInputUnsupported',
    [forgeGraphEffectSizeCode]: 'effectSize',
    [forgeGraphTeleportDestinationCode]: 'teleportDestination',
    [forgeGraphEffectHandleUncancellableCode]: 'effectHandleUncancellable',
    [forgeGraphHudCombinationCode]: 'hudCombination',
    [forgeEngineCompileIssueCodes.failure]: 'compile',
    [forgeEngineCompileIssueCodes.binding]: 'binding',
    [forgeEngineCompileIssueCodes.structure]: 'structure',
    [forgeEngineCompileIssueCodes.control]: 'structure',
    [forgeEngineCompileIssueCodes.frameBudget]: 'frameBudget',
    [forgeEngineCompileIssueCodes.frameSlotBudget]: 'frameBudget',
    [forgeEngineCompileIssueCodes.executionFanout]: 'executionFanout',
    [forgeEngineCompileIssueCodes.port]: 'ports',
    [forgeEngineCompileIssueCodes.mount]: 'mount',
    [forgeEngineCompileIssueCodes.emptyEntrypoint]: 'emptyEntry',
    [forgeEngineCompileIssueCodes.entrypointBudget]: 'budget',
    [forgeEngineCompileIssueCodes.stringBudget]: 'budget',
    [forgeEngineCompileIssueCodes.stepsBudget]: 'budget',
    [forgeEngineCompileIssueCodes.totalStepsBudget]: 'budget',
    [forgeEngineCompileIssueCodes.commandBudget]: 'budget',
    [forgeVariableIssueCodes.identity]: 'variableIdentity',
    [forgeVariableIssueCodes.identityBudget]: 'variableIdentityBudget',
    [forgeVariableIssueCodes.type]: 'variableType',
    [forgeVariableIssueCodes.scope]: 'variableScope',
    [forgeVariableIssueCodes.initial]: 'variableInitial',
    [forgeVariableIssueCodes.undeclared]: 'variableUndeclared',
    [forgeVariableIssueCodes.value]: 'variableValue',
    [forgeVariableIssueCodes.count]: 'variableCount',
    'variable-declare': 'variableIdentity',
    'duplicate-variable': 'variableIdentity',
    'variable-conflict': 'variableConflict',
    'variable-contract-mismatch': 'variableContract'
};
/** A card the compiler refuses by a named rule (action-shape, wait-event-unsupported ...) gets that rule's own sentence instead of the generic one. */
function structureFailureKey(issue: ForgeGraphIssue): string | undefined {
    if (issue.code !== forgeEngineCompileIssueCodes.structure) return undefined;
    const rule = /^([a-z]+(?:-[a-z]+)+): /.exec(issue.diagnostic ?? '')?.[1],
        key = rule && 'structure.' + rule;
    return key && hasMessage('logic.failure.' + key) ? key : undefined;
}
const graphIssue = (error: unknown): ForgeGraphIssue | undefined =>
    error instanceof ForgeGraphValidationError
        ? error.issues[0]
        : error !== null &&
            typeof error === 'object' &&
            typeof (error as ForgeGraphIssue).code === 'string' &&
            typeof (error as ForgeGraphIssue).diagnostic === 'string'
          ? (error as ForgeGraphIssue)
          : undefined;

function endpointLabel(value: string, side: 'inputs' | 'outputs', document: GraphDocument, names: ReadonlyMap<string, string>): string {
    const split = value.lastIndexOf('.'),
        nodeId = split < 0 ? value : value.slice(0, split),
        portId = split < 0 ? '' : value.slice(split + 1),
        node = document.graph.nodes.find(row => row.id === nodeId);
    let port;
    try {
        port = resolvedDocumentContracts(document, graphDocumentRegistry(document))
            .get(nodeId)
            ?.[side].find(row => row.id === portId);
    } catch {
        /* The issue already names the invalid card; fall back to its stable port id. */
    }
    return `${names.get(nodeId) ?? nodeId}${portId ? ' · ' + (port && node ? nodePortLabel(port, node.capabilityId) : nodeTerm('port', portId)) : ''}`;
}
function issueParams(issue: ForgeGraphIssue, document?: GraphDocument): Record<string, string> {
    const params = {...issue.params};
    if (issue.code === forgeGraphIssueCodes.nodeOrphan && params.reason === 'unusedOutput')
        params.consumer = [nodeTerm('type', params.type || 'result'), params.cardinality === 'many' && nodeTerm('cardinality', 'many')]
            .filter(Boolean)
            .join(' · ');
    if (forgeGraphDamageCodes.has(issue.code)) {
        const damageName = (kind: string) => t('logic.option.damage_kind.' + kind);
        params.damage = damageName(params.damage ?? '');
        if (params.receiver) params.receiver = entityKindsText([params.receiver as GraphEntityKind]);
        if (params.allowed) params.allowed = params.allowed.split(',').map(damageName).join(t('logic.wiring.kindSeparator'));
        if (params.amounts) params.amounts = params.amounts.split(',').join(t('logic.wiring.kindSeparator'));
        // The one instigator sentence ends in the damage types that would do without one, when there are any.
        if (params.problem === 'instigator') params.choice = params.allowed ? t('logic.failure.damageInstigatorChoice', {allowed: params.allowed}) : '';
        if (params.problem === 'range')
            params.range =
                params.above !== undefined
                    ? t('logic.failure.damageRangeAbove', {min: params.above})
                    : params.max !== undefined
                      ? t('logic.failure.damageRangeBetween', {min: params.min ?? '', max: params.max})
                      : t('logic.failure.damageRangeFrom', {min: params.min ?? ''});
    }
    if (forgeGraphEffectCodes.has(issue.code)) params.preset = nodeOptionLabel({id: 'preset'}, params.preset ?? '', 'forge.action.presentation.effect_play');
    if ((forgeGraphDamageCodes.has(issue.code) || forgeGraphEffectCodes.has(issue.code) || issue.code === forgeGraphSettingCombinationCode) && issue.port)
        params.field = document ? targetLabel(issue, document) : nodeTerm('port', issue.port.id);
    if (issue.code === forgeGraphHudCombinationCode) {
        const option = (field: string, value: string | undefined) => nodeOptionLabel({id: field}, value ?? '', 'forge.action.presentation.hud_value');
        params.value = option(params.field ?? '', params.value);
        params.placement = option('placement', params.placement);
    }
    if (!document) return params;
    const registry = graphDocumentRegistry(document),
        names = nodeNames(document.graph.nodes, id => registry.getCapability(id), document.layout.nodeNames);
    if (params.from) params.from = endpointLabel(params.from, 'outputs', document, names);
    if (params.to) params.to = endpointLabel(params.to, 'inputs', document, names);
    return params;
}
function targetLabel(issue: Pick<ForgeGraphIssue, 'node' | 'port' | 'parameter'>, document: GraphDocument): string {
    const node = document.graph.nodes.find(row => row.id === issue.node);
    let contract;
    const exposed = document.inputs?.find(input =>
        input.targets.some(
            target =>
                target.node === issue.node &&
                (issue.parameter
                    ? target.kind === 'parameter' && target.name === issue.parameter
                    : issue.port?.side === 'inputs' && target.kind === 'input' && target.name === issue.port.id)
        )
    );
    if (exposed) return behaviorInputLabel(exposed);
    try {
        contract = issue.node ? resolvedDocumentContracts(document, graphDocumentRegistry(document)).get(issue.node) : undefined;
    } catch {
        /* An invalid structural parameter can prevent port resolution; its own id remains actionable. */
    }
    if (issue.parameter) return node ? nodeParameterLabel(node.capabilityId, issue.parameter) : nodeTerm('parameter', issue.parameter);
    if (issue.port) {
        const port = contract?.[issue.port.side].find(row => row.id === issue.port!.id);
        return port && node ? nodePortLabel(port, node.capabilityId) : nodeTerm('port', issue.port.id);
    }
    return '';
}

/** The card (and field) an issue points at, for a row that shows it on its own line. */
export function logicIssueWhere(issue: ForgeGraphIssue, document: GraphDocument): string | undefined {
    if (!issue.node) return undefined;
    const registry = graphDocumentRegistry(document),
        name = nodeNames(document.graph.nodes, id => registry.getCapability(id), document.layout.nodeNames).get(issue.node) ?? issue.node;
    const field = targetLabel(issue, document);
    return field ? `${name} · ${field}` : name;
}

/** Keep diagnostic text in errors; translate structured authoring codes only at the UI boundary. A row that names
 *  the card on its own line (`located`) leaves the trailing「卡片：…」out of the message. */
export function logicErrorMessage(error: unknown, document?: GraphDocument, options: {located?: boolean} = {}): string {
    return specificLogicErrorMessage(error, document, options) ?? t('logic.failure.unknown');
}
/** The author-facing sentence for an error this editor can word, or null when it can only say「操作失败」. */
function specificLogicErrorMessage(error: unknown, document: GraphDocument | undefined, {located = false}: {located?: boolean}): string | null {
    const message = errorMessage(error);
    if (error instanceof LogicNotice) return message;
    if (error instanceof ProjectFileExtension || error instanceof ProjectFileTooLarge || error instanceof StoredRowError) return message;
    if (error instanceof BehaviorDocumentReadError) return behaviorDocumentReadFailureText(error.context);
    if (error instanceof CustomSoundError) return t('customAudio.error.' + error.code);
    if (error instanceof SyntaxError) return t('logic.failure.json');
    if (error instanceof BehaviorModuleCardError) {
        let result = t('logic.failure.module.' + error.field.reason);
        if (document) {
            const registry = graphDocumentRegistry(document),
                names = nodeNames(document.graph.nodes, id => registry.getCapability(id), document.layout.nodeNames);
            const field = error.field.port ? targetLabel({node: error.node, port: error.field.port}, document) : '';
            result += ` ${t('logic.nodeTab')}: ${names.get(error.node) ?? error.node}${field ? ' · ' + field : ''}`;
        }
        return result;
    }
    const issue = graphIssue(error);
    if (issue) {
        const registry = document && graphDocumentRegistry(document),
            names = document && nodeNames(document.graph.nodes, id => registry!.getCapability(id), document.layout.nodeNames);
        if (document && issue.code === forgeGraphIssueCodes.inputRequired && issue.node && issue.port)
            return t('logicShell.requiredInputProblem', {
                node: names?.get(issue.node) ?? issue.node,
                port: targetLabel(issue, document)
            });
        const stale = document && staleGraphItem(document, issue);
        if (stale) {
            const field = targetLabel(issue, document!),
                value = issue.parameter ? document!.graph.nodes.find(row => row.id === issue.node)?.parameters[issue.parameter] : undefined;
            const sentence =
                stale === 'option'
                    ? t('logic.failure.staleOption', {field, value: String(value)})
                    : t(issue.code === forgeGraphIssueCodes.edgePort ? 'logic.failure.staleWire' : 'logic.failure.staleField', {field});
            return located || !issue.node ? sentence : `${sentence} ${t('logic.nodeTab')}: ${names?.get(issue.node) ?? issue.node}`;
        }
        if (issue.code === 'forge.behavior.capability.unavailable')
            return t('logic.cardcheck.unavailable', {
                node: names?.get(issue.node ?? '') ?? t('logic.unknownCard'),
                reason: issue.params.reason || t('logic.authoringStatus.mod-not-implemented')
            });
        if (issue.code === forgeGraphIssueCodes.bindingMismatch && issue.node)
            return t('logic.cardcheck.bindingMissing', {
                node: names?.get(issue.node) ?? t('logic.unknownCard'),
                reason: document ? graphBindingRefusal(document, issue.node) : ''
            });
        // The group refuses one of its steps by id; the sentence names that step's card, not the group.
        const ownerStep = /^group-owner-step: .*: (\S+)$/.exec(issue.diagnostic ?? '')?.[1];
        if (ownerStep) return t('logic.failure.structure.group-owner-step', {node: names?.get(ownerStep) ?? t('logic.unknownCard')});
        const key =
            issue.code === forgeGraphIssueCodes.nodeOrphan && issue.params.reason === 'unusedOutput'
                ? 'unusedOutput'
                : issue.code === forgeGraphDamageInputUnsupportedCode
                  ? 'damageInput.' + issue.params.problem
                  : issue.code === forgeGraphSettingCombinationCode
                    ? 'settingCombination.' + issue.params.rule
                    : (structureFailureKey(issue) ?? graphFailureKeys[issue.code]);
        if (!key) return null;
        let result = t('logic.failure.' + key, issueParams(issue, document));
        if (document && issue.node && !located) {
            const field = targetLabel(issue, document);
            result += ` ${t('logic.nodeTab')}: ${names?.get(issue.node) ?? issue.node}${field ? ' · ' + field : ''}`;
        }
        return result;
    }
    const uiKeys = [
        'logic.fileSize',
        'logic.previewSize',
        'logic.missingDocument',
        'logic.createFirst',
        'logic.importGraphManifest',
        'logic.error',
        'documents.missing',
        'documents.corrupt',
        'documents.invalid',
        'documents.navigationBlocked'
    ];
    const uiKey = uiKeys.find(key => languages.some(locale => t(key, {}, locale.code) === message));
    if (uiKey) return t(uiKey);
    return null;
}

/** Why a saved behavior cannot be opened, for its library card: always the read failure itself, never the generic
 *  「操作失败」. Errors that already have their own sentence (named old-format fields, JSON, graph issues) keep it;
 *  any other strict-reader rejection is worded from its reason with the card's name. Display only: nothing is read again. */
export function logicReadFailureMessage(error: unknown, behaviorName: string): string {
    const known = specificLogicErrorMessage(error, undefined, {});
    if (known !== null) return known;
    const {context} = new BehaviorDocumentReadError(null, 0, error);
    return behaviorDocumentReadFailureText({...context, behaviorName});
}

/** Where a graph error points on the canvas and in the inspector. */
export interface LogicErrorTarget {
    node: string;
    port?: {side: 'inputs' | 'outputs'; id: string};
    edge?: number;
    parameter?: string;
}
export function logicErrorTarget(error: unknown, _document?: GraphDocument): LogicErrorTarget | undefined {
    if (error instanceof BehaviorModuleCardError) return {node: error.node, ...(error.field.port ? {port: error.field.port} : {})};
    const issue = graphIssue(error);
    if (!issue?.node) return undefined;
    return {
        node: issue.node,
        ...(issue.port ? {port: issue.port} : {}),
        ...(issue.edge !== undefined ? {edge: issue.edge} : {}),
        ...(issue.parameter ? {parameter: issue.parameter} : {})
    };
}
