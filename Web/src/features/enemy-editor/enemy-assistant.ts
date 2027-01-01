import {t} from '../../shared/i18n/i18n.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {
    afterStepFrames,
    recordOf,
    summaryBytes,
    textOf,
    toolDone,
    toolRefused,
    workshopRun,
    type AssistantToolResult,
    type AssistantWorkshop
} from '../../shared/editor/assistant/assistant-workshop.ts';
import {errorMessage, isRecord, jsonEqual} from '../../forge/json.ts';
import {degreesFromQuaternion} from '../../forge/rotation.ts';
import {base64ToBytes} from '../../forge/base64.ts';
import {resolveGraphContract} from '../../forge/graph-schema.ts';
import {accountName} from '../../shared/api/community-resources.ts';
import {openMountedBehavior} from '../../shared/editor/assistant/open-behavior.ts';
import {commandOfTool, toolName} from '../../forge/assistant/assistant-tools.ts';
import {enemyAssistantTools} from '../../forge/enemy/commands/enemy-assistant-tools.ts';
import {fieldKind} from '../../forge/enemy/commands/enemy-commands.ts';
import {enemyNumberRule, enemyPartFieldText, nativeEnemyField} from '../../forge/enemy/enemy-fields.ts';
import {
    draftEditableIds,
    draftValue,
    editableParameters,
    editedCount,
    editKind,
    ENEMY_PART_IDS,
    partType,
    partValue,
    vectorAxes,
    type EnemyDraft,
    type EnemyPartId,
    type EnemyPartType
} from '../../forge/enemy/enemy-editor-model.ts';
import {nativeLimbValue} from '../../forge/enemy/enemy-native-limbs.ts';
import {ENEMY_ACTION_SLOTS, enemyActionCatalog, enemyActionIsCustom, enemyActionRefusalText, type EnemyActionChoice} from '../../forge/enemy/enemy-actions.ts';
import {ENEMY_SOUND_SLOTS, enemySoundIsCustom, enemySoundParameter, type EnemySoundSlot} from '../../forge/enemy/enemy-sounds.ts';
import {listAudioLibrary} from '../../shared/storage/audio-library.ts';
import {listAnimationLibrary} from '../../shared/storage/animation-library.ts';
import {audioCatalog, audioPurposePool} from '../audio/audio-selection.ts';
import {loadAudioCatalog} from '../audio/audio-data.ts';
import {loadAudioNames} from '../audio/audio-names.ts';
import {baseChoices, currentChoice, rebaseEnemy} from './enemy-rebase-draft.ts';
import {loadModelPartsLibrary} from '../../forge/model-parts-library.ts';
import {defaultEnemyModelHit, enemyAttachmentHittable, type EnemyModelAttachment} from '../../forge/model-assembly.ts';
import {listComposedModels} from '../../shared/storage/composed-models.ts';
import {modelAttachmentSourceName, searchModelSources} from '../../shared/editor/model-source-picker.tsx';
import {mountableBehaviors} from '../logic/behavior-sources.ts';
import {unitText} from '../logic/commands/behavior-fields.ts';
import {behaviorInputLabel, forgeTemplates} from '../logic/template-catalog.ts';
import {enemyAssistantView} from './enemy-assistant-view.ts';
import {enemyRemedies} from './enemy-assistant-remedies.ts';
import {spawnFits} from './enemy-spawn-space.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {behaviorDocument} from '../../forge/behavior-library.ts';
import {documentSentence} from '../../forge/behavior-summary.ts';
import {EnemyEdit, ENEMY_PAGE, enemyBehaviorLock, fieldId, groupLabel, type EnemyUi} from './enemy-editing.ts';
import {parameterGroup} from '../../forge/enemy/enemy-groups.ts';
import {prototypeName} from './enemy-choice-labels.ts';
import {documentKeyId} from '../../shared/storage/document-store.ts';
import {differenceRows, forgeFieldLabel, parameterLabel, parameterValueText} from './enemy-difference.tsx';
import {forgeFieldShown, numberText, partName} from './enemy-field-rows.tsx';
import {partTypeText} from './enemy-parts.tsx';
import {locateEnemyProblem} from './enemy-locate.ts';
import {enemySpawningAbilityKind, enemySpawningChoiceName, vanillaSpawnEnemies, vanillaSpawnGroups} from '../../forge/enemy/enemy-spawning.ts';
import type {NativeEnemyAbility} from '../../forge/enemy/enemy-authoring-reference.ts';
import {attackCardOf, attackForm, attackSlotValues, attackSlotVanilla, attackStartingRow, enemyAttackCardsFor} from '../../forge/enemy/enemy-attack-forms.ts';
import {abilitySelectionIds, draftAttacks} from '../../forge/enemy/enemy-attack-list.ts';
import {ENEMY_ATTACK_EFFECTS, ENEMY_DAMAGED_REGENERATION_TEMPLATE, mountedEffects} from '../../forge/enemy/enemy-attack-effects.ts';
import {
    behaviorGateProbabilityField,
    behaviorInputTargetValue,
    graphDocumentRegistry,
    type BehaviorInputDefinition,
    type GraphDocument
} from '../../forge/graph-document.ts';
import {
    ENEMY_ANIM_HANDLE_BLOCK,
    enemyForgeFields,
    enemyForgeOriginal,
    enemyForgeDefault,
    type EnemyControllerOverride,
    type EnemyForgeScalar
} from '../../forge/enemy/enemy-forge-fields.ts';
import {enemyOptionText} from '../../forge/enemy/enemy-fields.ts';
import {ABILITIES_ID, enemyReference, sourceEnemyId} from '../../forge/enemy/enemy-authoring-fields.ts';
import {abilitySlotLabel, appearanceModelName} from './enemy-choice-labels.ts';
import {attackFormLabel, attackName} from './enemy-ability-options.ts';

/** The enemy workshop for page commands: tool calls run as the same commands the inspector uses, the touched part or field is selected and brought into view. */
export interface EnemyAssistantHost {
    /** The latest editor context; only its stable members (edit, select, locate) are relied on while a turn runs. */
    context(): EditorContext<EnemyDraft>;
    ui(): EnemyUi;
    documentKey: string;
    signal: AbortSignal;
}

/** The export dialog's backup and site_backup: the enemy as a backup file on this computer. */
export async function downloadEnemyBackup(documentKey: string, draft: EnemyDraft) {
    const {downloadWorkBackup} = await import('../../shared/storage/all-backup.ts');
    await downloadWorkBackup({kind: 'enemy', id: documentKeyId(documentKey), draft}, draft.name);
}
const fieldLimit = 15;
const optionLimit = 40;
/** One page of a list, as every list of these tools is returned: `offset` and `limit` of the call read on. */
const page = <T>(rows: readonly T[], input: Record<string, unknown>) => {
    const offset = typeof input.offset === 'number' ? input.offset : 0;
    return {total: rows.length, offset, items: rows.slice(offset, offset + (typeof input.limit === 'number' ? input.limit : fieldLimit))};
};
/** Degrees as the placement commands take them. */
const degrees = (rotation: readonly number[]) => degreesFromQuaternion(rotation).map(value => Math.round(value * 100) / 100);
/** What a number of a mounted behavior takes: its unit and limits, read from the card field it fills. */
function numberFacts(document: GraphDocument, input: BehaviorInputDefinition) {
    const target = input.targets[0]!,
        node = document.graph.nodes.find(row => row.id === target.node),
        meta = node && graphDocumentRegistry(document).getCapability(node.capabilityId)?.graph;
    if (!node || !meta) return {};
    const contract = resolveGraphContract(meta, node.parameters, node.promotions),
        field =
            target.kind === 'gate'
                ? behaviorGateProbabilityField
                : (target.kind === 'input' ? contract.inputs : contract.parameters).find(row => row.id === target.name);
    return {
        ...(target.kind === 'gate' ? {unit: 'chance, 0 to 1'} : field?.unit ? {unit: unitText(field.unit)} : {}),
        ...(field?.minimum !== undefined ? {min: field.minimum} : {}),
        ...(field?.maximum !== undefined ? {max: field.maximum} : {})
    };
}

/** The bytes of a file handed over as base64 text; null when it is not base64. */
const fileBytes = (value: unknown): ArrayBuffer | null => {
    try {
        return base64ToBytes(textOf(value)).buffer;
    } catch {
        return null;
    }
};

const stepText = (key: string, values?: Record<string, string | number>) => t(('enemy.assistantStep.' + key) as never, values as never);

/** The kinds of field, as the tool results name them. */
const unitOf = (unit: {symbol?: string} | undefined) =>
    unit?.symbol && !['unknown', 'unverified', 'probability', 'bool'].includes(unit.symbol) ? unit.symbol : undefined;

/** The name of attack number `index` in the draft, as the inspector shows it. */
function attackLabel(work: EnemyEdit, index: unknown): string {
    const row = typeof index === 'number' ? draftAttacks(work.draft, work.currentPrototype())[index] : undefined;
    return row ? attackName(row) : stepText('unknownAttack');
}
const effectName = (key: unknown) =>
    ENEMY_ATTACK_EFFECTS.some(effect => effect.key === key) ? t(`enemy.attackEffects.${String(key)}` as never) : stepText('unknownField');
const describePart = (id: unknown) =>
    (ENEMY_PART_IDS as readonly string[]).includes(textOf(id)) ? partName(textOf(id) as EnemyPartId) : stepText('unknownPart');

export function createEnemyAssistant(host: EnemyAssistantHost): AssistantWorkshop {
    const reading = () => new EnemyEdit(host.context(), host.ui());
    /** The work as it is right now, read-only: the editor's newest document, so a step the page has not drawn yet is still seen. */
    const live = (): EnemyEdit => EnemyEdit.reading(host.context().latest(), host.ui());
    const fieldName = (work: EnemyEdit, id: unknown) => {
        const parameter = work.parameter(textOf(id));
        return parameter ? parameterLabel(parameter) : stepText('unknownField');
    };

    /** One short line in the player's language: what the tool call does. */
    function describe(work: EnemyEdit, name: string, input: Record<string, unknown>): string {
        const part = describePart(input.part),
            value = typeof input.value === 'number' ? numberText(input.value) : '';
        switch (name) {
            case 'enemy_setNumber':
                return stepText('setNumber', {field: fieldName(work, input.field), value: typeof input.value === 'number' ? numberText(input.value) : ''});
            case 'enemy_setSwitch':
                return stepText(input.on === true ? 'setSwitchOn' : 'setSwitchOff', {field: fieldName(work, input.field)});
            case 'enemy_setRange':
                return stepText('setRange', {
                    field: fieldName(work, input.field),
                    min: typeof input.min === 'number' ? numberText(input.min) : '',
                    max: typeof input.max === 'number' ? numberText(input.max) : ''
                });
            case 'enemy_setChoice': {
                const parameter = work.parameter(textOf(input.field));
                return stepText('setChoice', {
                    field: fieldName(work, input.field),
                    option: parameter
                        ? parameterValueText(parameter, Number.isNaN(Number(input.option)) ? textOf(input.option) : Number(input.option), work.sources.profile)
                        : ''
                });
            }
            case 'enemy_resetField':
                return stepText('resetField', {field: fieldName(work, input.field)});
            case 'enemy_setPartValue':
                return stepText('setPartValue', {
                    part,
                    field: enemyPartFieldText(textOf(input.field)),
                    value: typeof input.amount === 'number' ? numberText(input.amount) : ''
                });
            case 'enemy_setPartBreakable':
                return stepText(input.breakable === true ? 'setPartBreakableOn' : 'setPartBreakableOff', {part});
            case 'enemy_setPartType':
                return stepText('setPartType', {part, type: partTypeText(textOf(input.type) as EnemyPartType)});
            case 'enemy_setPartRemoved':
                return stepText(input.removed === true ? 'removePart' : 'restorePart', {part});
            case 'enemy_resetPartField':
                return stepText('resetPartField', {part, field: enemyPartFieldText(textOf(input.field))});
            case 'enemy_resetPart':
                return stepText('resetPart', {part});
            case 'enemy_setCombat':
                return stepText('setCombat', {value});
            case 'enemy_resetAll':
                return stepText('resetAll');
            case 'enemy_rename':
                return stepText('rename', {name: textOf(input.name)});
            case 'enemy_addAttack': {
                const card = attackCardOf(textOf(input.attack));
                return stepText('addAttack', {
                    name: card
                        ? attackName(attackStartingRow(card, sourceEnemyId(work.currentPrototype(), work.draft.sourceVariant)))
                        : stepText('unknownAttack')
                });
            }
            case 'enemy_removeAttack':
                return stepText('removeAttack', {name: attackLabel(work, input.index)});
            case 'enemy_moveAttack':
                return stepText('moveAttack', {name: attackLabel(work, input.index)});
            case 'enemy_setAttack':
                return stepText('setAttack', {name: attackLabel(work, input.index)});
            case 'enemy_fillAttackReach':
                return stepText('fillAttackReach', {name: attackLabel(work, input.index)});
            case 'enemy_setAttackConditions':
                return stepText('setAttackConditions', {name: attackLabel(work, input.index)});
            case 'enemy_setAttackEffect':
                return stepText(input.on === true ? 'setAttackEffectOn' : 'setAttackEffectOff', {effect: effectName(input.effect)});
            case 'enemy_setAttackEffectValue':
                return stepText('setAttackEffectValue', {
                    effect: effectName(input.effect),
                    value: typeof input.value === 'number' ? numberText(input.value) : ''
                });
            case 'enemy_setInvisible':
                return stepText(input.on === true ? 'setInvisibleOn' : 'setInvisibleOff');
            case 'enemy_setLook':
                return stepText('setLook', {part: input.target === 'full' ? t('enemy.appearanceWhole') : part});
            case 'enemy_setPlacement':
                return stepText('setPlacement', {part: input.target === 'full' ? t('enemy.appearanceWhole') : describePart(input.target)});
            case 'enemy_setRegionModel':
                return stepText('setRegionModel', {part: input.region === 'full' ? t('enemy.appearanceWhole') : describePart(input.region)});
            case 'enemy_setVector':
                return stepText('setVector', {field: fieldName(work, input.field)});
            case 'enemy_setGaits':
                return stepText('setGaits', {field: fieldName(work, input.field)});
            case 'enemy_setSpawnSource':
                return stepText('setSpawnSource', {name: attackLabel(work, input.attack)});
            case 'enemy_setNativeLimb':
                return stepText('setNativeLimb', {limb: typeof input.limb === 'number' ? input.limb : ''});
            case 'enemy_setMaterialFloat':
                return stepText('setMaterialFloat', {value});
            case 'enemy_addModelPart':
                return stepText('addModelPart');
            case 'enemy_mountBehavior':
                return stepText('mountBehavior');
            case 'enemy_unmountBehavior':
                return stepText('unmountBehavior');
            case 'enemy_setForgeField':
            case 'enemy_resetForgeField': {
                const field = enemyForgeFields().find(row => `enemy.${row.block}.${row.path}` === textOf(input.field));
                return stepText(name === 'enemy_setForgeField' ? 'setForgeField' : 'resetForgeField', {
                    field: field ? forgeFieldLabel(field) : stepText('unknownField')
                });
            }
            default:
                return stepText(name);
        }
    }
    /** Selects the touched part and, where the columns are side by side, brings its field into the inspector. A failure here does not undo the step. */
    function focus(work: EnemyEdit, command: string, input: Record<string, unknown>, value: unknown) {
        try {
            const context = host.context(),
                wide = context.tier === 'wide' || context.tier === 'medium';
            const part = textOf(input.part);
            const target =
                command === 'enemy.setPartValue' || command === 'enemy.resetPartField'
                    ? fieldId.partField(
                          part as EnemyPartId,
                          textOf(input.field) === 'weakspot' || textOf(input.field) === 'armored' ? 'type' : textOf(input.field)
                      )
                    : command === 'enemy.setPartBreakable'
                      ? fieldId.partField(part as EnemyPartId, 'breakable')
                      : command === 'enemy.setPartType'
                        ? fieldId.partField(part as EnemyPartId, 'type')
                        : command === 'enemy.setPartRemoved'
                          ? 'removed.' + part
                          : command === 'enemy.setNumber' ||
                              command === 'enemy.setSwitch' ||
                              command === 'enemy.setRange' ||
                              command === 'enemy.setChoice' ||
                              command === 'enemy.resetField'
                            ? fieldId.parameter(textOf(input.field))
                            : command === 'enemy.setCombat'
                              ? fieldId.combat('backDamageMultiplier')
                              : null;
            const touchedPart =
                command === 'enemy.addModelPart'
                    ? textOf(recordOf(value).part)
                    : [
                            'enemy.moveModelPart',
                            'enemy.setModelPartHit',
                            'enemy.setModelPartLook',
                            'enemy.replaceModelPart',
                            'enemy.setModelPartDeform',
                            'enemy.setSkinOffset'
                        ].includes(command)
                      ? textOf(input.part)
                      : '';
            if (command === 'enemy.copyModelPart') {
                context.select((recordOf(value).parts as string[]).map(id => 'attachment:' + id));
                return;
            }
            if (touchedPart) {
                context.select('attachment:' + touchedPart);
                return;
            }
            if (command === 'enemy.setSpawnSource') {
                const rows = draftAttacks(EnemyEdit.reading(context.latest(), host.ui()).draft, work.currentPrototype());
                context.select(abilitySelectionIds(rows)[Number(input.attack)] ?? null);
                return;
            }
            if (
                command === 'enemy.addAttack' ||
                command === 'enemy.setAttack' ||
                command === 'enemy.fillAttackReach' ||
                command === 'enemy.moveAttack' ||
                command === 'enemy.setAttackConditions'
            ) {
                const rows = draftAttacks(EnemyEdit.reading(context.latest(), host.ui()).draft, work.currentPrototype()),
                    at = command === 'enemy.addAttack' ? rows.length - 1 : Number(command === 'enemy.moveAttack' ? input.to : input.index);
                context.select(abilitySelectionIds(rows)[at] ?? null);
                return;
            }
            if (command === 'enemy.setLook' || command === 'enemy.setPlacement' || command === 'enemy.setRegionModel') {
                const target = textOf(input.target) || textOf(input.region);
                context.select((ENEMY_PART_IDS as readonly string[]).includes(target) ? target : null);
                return;
            }
            // Side by side, the inspector follows the change (and selects its object); on a narrow screen only the part is selected.
            if (target && wide) locateEnemyProblem(work, {object: part || null, page: ENEMY_PAGE, field: target});
            else context.select(part || null);
        } catch {
            /* the change is in the work; the view stays where it was */
        }
    }

    function fields(input: Record<string, unknown>): AssistantToolResult {
        const work = live(),
            prototype = work.currentPrototype(),
            draft = work.draft,
            env = work.commandEnv();
        const editable = draftEditableIds(prototype, draft.sourceVariant);
        const rows = editableParameters(prototype)
            .filter(parameter => editable.has(parameter.id))
            .flatMap(parameter => {
                try {
                    return [{parameter, name: parameterLabel(parameter), group: groupLabel(parameterGroup(parameter.id)), kind: fieldKind(env, parameter)}];
                } catch {
                    return [];
                }
            });
        const forgeRows = enemyForgeFields()
            .filter(field => forgeFieldShown(work, field))
            .map(field => ({
                field,
                id: `enemy.${field.block}.${field.path}`,
                name: forgeFieldLabel(field),
                group:
                    field.group === 'wake'
                        ? t('enemy.panel.wake')
                        : field.group === 'marker'
                          ? t('enemy.section.marker')
                          : t(`enemy.forgeFields.group.${field.group}` as never)
            }));
        const query = textOf(input.query).trim().toLowerCase();
        if (!query && input.changed !== true) {
            const counts = new Map<string, number>();
            for (const row of [...rows, ...forgeRows]) counts.set(row.group, (counts.get(row.group) ?? 0) + 1);
            return toolDone({groups: [...counts].map(([name, count]) => ({name, count}))}, stepText('enemy_fields'));
        }
        const matches = rows.filter(
            row =>
                (input.changed !== true || Object.hasOwn(draft.values, row.parameter.id)) &&
                (row.name.toLowerCase().includes(query) || row.group.toLowerCase().includes(query) || row.parameter.id.toLowerCase().includes(query))
        );
        const forgeMatches = forgeRows.filter(
            row =>
                (input.changed !== true || draft.forgeFields?.[row.field.block]?.[row.field.path] !== undefined) &&
                (row.name.toLowerCase().includes(query) || row.group.toLowerCase().includes(query) || row.id.toLowerCase().includes(query))
        );
        const optionOffset = typeof input.optionOffset === 'number' ? input.optionOffset : 0,
            withOptions = matches.length + forgeMatches.length <= 3;
        const nativeItem = (row: (typeof rows)[number]) => {
            const {parameter} = row,
                value = draftValue(draft, parameter),
                original = Object.hasOwn(draft.baseValues, parameter.id) ? draft.baseValues[parameter.id] : parameter.value;
            const definition = nativeEnemyField(parameter.id),
                rule = definition ? enemyNumberRule(definition) : undefined;
            return {
                id: parameter.id,
                name: row.name,
                group: row.group,
                kind: row.kind ?? 'other',
                ...(row.kind
                    ? {
                          set: toolName(
                              row.kind === 'switch'
                                  ? 'enemy.setSwitch'
                                  : row.kind === 'number'
                                    ? 'enemy.setNumber'
                                    : row.kind === 'range'
                                      ? 'enemy.setRange'
                                      : row.kind === 'vector'
                                        ? 'enemy.setVector'
                                        : row.kind === 'gaits'
                                          ? 'enemy.setGaits'
                                          : 'enemy.setChoice'
                          )
                      }
                    : {}),
                ...(unitOf(parameter.unit) ? {unit: unitOf(parameter.unit)} : {}),
                value: row.kind === 'choice' ? parameterValueText(parameter, value, work.sources.profile) : value,
                original: row.kind === 'choice' ? parameterValueText(parameter, original, work.sources.profile) : original,
                changed: Object.hasOwn(draft.values, parameter.id),
                ...(rule && (row.kind === 'number' || row.kind === 'range')
                    ? {
                          rule: {
                              integer: rule.integer,
                              ...(rule.min !== undefined ? {min: rule.min, ...(rule.exclusiveMin ? {exclusiveMin: true} : {})} : {}),
                              ...(rule.max !== undefined ? {max: rule.max} : {})
                          }
                      }
                    : {}),
                ...(row.kind === 'choice' || row.kind === 'gaits'
                    ? withOptions
                        ? {
                              optionsTotal: (env.choices(parameter.id) ?? []).length,
                              options: (env.choices(parameter.id) ?? [])
                                  .slice(optionOffset, optionOffset + optionLimit)
                                  .map(option => ({value: option.value, label: option.label}))
                          }
                        : {options: 'shown when three fields or fewer match; ask with this id'}
                    : {}),
                ...(row.kind === 'vector'
                    ? {
                          note:
                              vectorAxes[editKind(parameter.valueShape) as 'vector2' | 'vector3'].length +
                              ' numbers in order ' +
                              vectorAxes[editKind(parameter.valueShape) as 'vector2' | 'vector3'].join(', ')
                      }
                    : {})
            };
        };
        const sourceId = sourceEnemyId(prototype, draft.sourceVariant);
        const forgeItem = ({field, id, name, group}: (typeof forgeRows)[number]) => {
            const stored = draft.forgeFields?.[field.block]?.[field.path] as EnemyForgeScalar | undefined,
                baseline = enemyForgeOriginal(sourceId, field);
            const original = baseline?.status === 'no-vanilla' ? enemyForgeDefault(field) : (baseline?.value as EnemyForgeScalar | undefined);
            const gaits = field.block === ENEMY_ANIM_HANDLE_BLOCK ? (baseline?.variants ?? []) : [];
            return {
                id,
                name,
                group,
                kind: 'forge-' + field.type,
                set: toolName('enemy.setForgeField'),
                ...(field.unit ? {unit: field.unit} : {}),
                ...(gaits.length
                    ? {
                          gaits: gaits.map(row => ({
                              gait: row.animationController,
                              original: row.value,
                              value:
                                  (stored as EnemyControllerOverride[] | undefined)?.find(entry => entry.animationController === row.animationController)
                                      ?.value ?? row.value
                          }))
                      }
                    : {value: stored ?? original, original}),
                changed: stored !== undefined,
                ...(field.min !== undefined
                    ? {rule: {min: field.min, ...(field.exclusiveMin ? {exclusiveMin: true} : {}), ...(field.max !== undefined ? {max: field.max} : {})}}
                    : {}),
                ...(field.type === 'choice'
                    ? {options: (field.editor.options ?? []).map(option => ({value: option.value, label: enemyOptionText(option)}))}
                    : {}),
                ...(field.type === 'color' && field.channel
                    ? {note: '4 values: red, green, blue and ' + (field.channel === 'alpha' ? 'alpha' : 'brightness')}
                    : {}),
                ...(field.parts ? {note: '2 values: ' + field.parts.join(', ')} : {}),
                ...(field.type === 'timing' ? {note: '3 values: total, damage start, damage end (seconds)'} : {}),
                ...(field.requires || field.editor.visibleWhen?.field
                    ? {needs: `enemy.${field.block}.${field.requires ?? field.editor.visibleWhen?.field}`}
                    : {})
            };
        };
        const found = page([...matches.map(row => () => nativeItem(row)), ...forgeMatches.map(row => () => forgeItem(row))], input);
        return toolDone({...found, items: found.items.map(item => item())}, stepText('enemy_fields'));
    }

    /** What a spawning attack spawns and how often; nothing for the other attacks. */
    function spawnInfo(work: EnemyEdit, row: NativeEnemyAbility, index: number) {
        const {draft} = work;
        if (!enemySpawningAbilityKind(row)) return {};
        const attack = draft.spawningAttacks?.find(entry => entry.abilityIndex === index && (entry.waveIndex ?? 0) === 0);
        if (!attack) return {spawns: true, spawnSource: 'original'};
        const choice = attack.choice;
        return {
            spawns: true,
            spawnSource: {
                from: choice.kind === 'group' ? 'group' : choice.enemy.kind === 'vanilla' ? 'enemy' : 'draft',
                id: choice.kind === 'group' ? String(choice.groupId) : choice.enemy.kind === 'vanilla' ? String(choice.enemy.enemyId) : choice.enemy.draftId,
                name: enemySpawningChoiceName(choice),
                ...(attack.count !== undefined ? {count: attack.count} : {}),
                ...(attack.delay !== undefined ? {delay: attack.delay} : {}),
                ...(attack.interval !== undefined ? {interval: attack.interval} : {})
            },
            // The inspector's line under the source: whether each spawned enemy fits the space this enemy spawns in.
            fits: spawnFits(draft, work.currentPrototype(), attack, [draft, ...work.ui.workspace.rows.map(entry => entry.draft)], work.sources.profile)
        };
    }

    function attacks(input: Record<string, unknown>): AssistantToolResult {
        const work = live(),
            prototype = work.currentPrototype(),
            draft = work.draft,
            rows = draftAttacks(draft, prototype),
            ownId = sourceEnemyId(prototype, draft.sourceVariant);
        const names = enemyReference().enums.AbilityCondition,
            originals = (draft.baseValues[ABILITIES_ID] ?? work.parameter(ABILITIES_ID)?.value ?? []) as unknown as typeof rows;
        const query = textOf(input.query).trim().toLowerCase();
        const addable = enemyAttackCardsFor(ownId)
            .map(card => ({card, row: attackStartingRow(card, ownId)}))
            .map(({card, row}) => ({
                id: card.base,
                name: attackName(row),
                form: attackFormLabel(card.form),
                cooldown: row.Cooldown,
                slots: card.slots.map(slot => ({id: slot, name: abilitySlotLabel(slot)})),
                alreadyHas: rows.some(item => item.AbilityPrefab === card.prefab)
            }))
            .filter(
                item => !query || item.name.toLowerCase().includes(query) || item.form.toLowerCase().includes(query) || item.id.toLowerCase().includes(query)
            );
        const effects = ENEMY_ATTACK_EFFECTS.map(effect => {
            const mounted = mountedEffects(draft.behaviors).find(row => effect.templates.includes(row.templateId)),
                document = mounted?.document ?? forgeTemplates().find(row => row.id === effect.templates[0])?.document;
            return {
                effect: effect.key,
                name: t(`enemy.attackEffects.${effect.key}` as never),
                on: !!mounted,
                ...(mounted ? {mount: mounted.referenceId} : {}),
                ...(effect.key === 'regeneration' && mounted ? {interrupted: mounted.templateId === ENEMY_DAMAGED_REGENERATION_TEMPLATE} : {}),
                numbers: effect.basic.map(id => {
                    const row = document?.inputs?.find(item => item.id === id);
                    if (!document || !row) return {input: id};
                    return {
                        input: id,
                        name: behaviorInputLabel(row),
                        [mounted ? 'value' : 'valueWhenSwitchedOn']: behaviorInputTargetValue(document, row.targets[0]!),
                        ...(effect.steps?.[id]
                            ? {values: effect.steps[id].map(([value, key]) => ({value, name: t(`enemy.attackEffects.${key}` as never)}))}
                            : numberFacts(document, row))
                    };
                })
            };
        });
        const value = {
            attacks: rows.map((row, index) => {
                const form = attackForm(row.AbilityPrefab),
                    original = originals[index]?.AbilityPrefab === row.AbilityPrefab ? originals[index] : undefined;
                return {
                    index,
                    name: attackName(row),
                    ...(form ? {form: attackFormLabel(form)} : {}),
                    enabled: row.Enabled,
                    cooldown: row.Cooldown,
                    slot: {id: row.AbilityType, name: abilitySlotLabel(row.AbilityType)},
                    slots: attackSlotValues().map(slot => ({
                        id: slot,
                        name: abilitySlotLabel(slot),
                        ...(slot === 1 || slot === 2 || attackSlotVanilla(row.AbilityPrefab, slot) ? {} : {unusedInCombat: true})
                    })),
                    conditions: (row.AbilityConditions ?? []).map(condition => names.find(item => item.value === condition)?.name ?? String(condition)),
                    ...spawnInfo(work, row, index),
                    changed:
                        !original ||
                        original.Enabled !== row.Enabled ||
                        original.Cooldown !== row.Cooldown ||
                        original.AbilityType !== row.AbilityType ||
                        !jsonEqual(original.AbilityConditions ?? [], row.AbilityConditions ?? [])
                };
            }),
            conditionNames: names.filter(item => item.name.startsWith('Boss')).map(item => item.name),
            addable: page(addable, input),
            effects
        };
        return toolDone(value, stepText('enemy_attacks'));
    }

    function look(input: Record<string, unknown>): AssistantToolResult {
        const work = live(),
            draft = work.draft,
            appearance = draft.appearance;
        const query = textOf(input.query).trim().toLowerCase(),
            profile = work.sources.profile;
        const named = (model: string | null) => (model === null ? 'follow' : work.modelChoices().find(row => row.model === model)?.entry);
        const modelName = (model: string | null) => {
            const entry = named(model);
            return typeof entry === 'string' || entry === undefined ? entry : appearanceModelName(entry, profile);
        };
        const models = work
            .modelChoices()
            .map(row => ({id: row.model, name: appearanceModelName(row.entry, profile)}))
            .filter(row => !query || row.name.toLowerCase().includes(query) || row.id.toLowerCase().includes(query));
        const value = {
            invisible: work.invisible(),
            assembles: work.appearanceAssembles(),
            glow: {color: appearance?.glowColor ?? null, transition: appearance?.glowTransition ?? null},
            looks: (appearance?.looks ?? []).map(row => ({target: row.target, tint: row.tint, glow: row.glow, invisible: row.invisible})),
            placement: Object.fromEntries(
                Object.entries(appearance?.placement ?? {}).map(([target, transform]) => [
                    target,
                    {position: transform!.position, rotation: degrees(transform!.rotation), scale: transform!.scale}
                ])
            ),
            regions: (['full', 'head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const).map(region => ({
                region,
                shape: modelName(work.regionModel('parts', region)) ?? 'follow',
                skin: modelName(work.regionModel('materials', region)) ?? 'follow'
            })),
            pulses: (appearance?.pulses ?? []).map((pulse, index) => ({index, ...pulse})),
            materialFloats: {
                supported: work.supportedMaterialFloats().supported.map(row => ({name: row.name, original: row.baseline, seen: row.values})),
                set: (appearance?.materialFloats ?? []).map(row => ({name: row.name, value: row.value}))
            },
            models: page(models, input)
        };
        return toolDone(value, stepText('enemy_look'));
    }

    /** What plays at one moment of the enemy: the original, a game sound (its number and name) or a sound of the player's library. */

    function soundRow(draft: EnemyDraft, work: EnemyEdit, slot: EnemySoundSlot, names: ReadonlyMap<string, string>) {
        const choice = draft.sounds?.[slot],
            parameterId = enemySoundParameter(slot),
            parameter = parameterId ? work.parameter(parameterId) : undefined,
            field = parameter ? draftValue(draft, parameter) : undefined;

        const event = choice && !enemySoundIsCustom(choice) ? choice.gameEvent : typeof field === 'number' && field ? field : undefined;

        const original = parameter ? (draft.baseValues[parameter.id] ?? parameter.value) : undefined;

        const game = (id: unknown) => (typeof id === 'number' && id ? {gameEvent: id, name: names.get('event:' + id) ?? null} : null);

        return {
            slot,

            plays: enemySoundIsCustom(choice) ? {mine: choice.reference.id, name: choice.name} : event !== undefined ? {game: game(event)} : 'original',

            ...(parameter && (Object.hasOwn(draft.values, parameter.id) || choice) ? {original: game(original) ?? 'none'} : {})
        };
    }

    const actionPlays = (choice: EnemyActionChoice) =>
        enemyActionIsCustom(choice) ? {mine: choice.reference.id, name: choice.name} : {game: {enemy: choice.game.enemy, clip: choice.game.clip}};

    const clipRows = (clips: readonly {clip: string; category: string; duration: number}[]) =>
        clips.map(row => ({clip: row.clip, category: row.category, seconds: row.duration}));

    async function soundsRead(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const words = textOf(input.query).trim().toLowerCase().split(/\s+/).filter(Boolean),
            matches = (...values: string[]) => words.every(word => values.some(value => value.toLowerCase().includes(word))),
            line = stepText('enemy_sounds');
        if (input.from === 'community') {
            const {listCommunitySounds} = await import('../audio/sound-files.ts'),
                found = await listCommunitySounds(textOf(input.query).trim(), host.signal, textOf(input.after));
            return toolDone(
                {
                    slots: ENEMY_SOUND_SLOTS,
                    community: found.items.map(row => ({id: row.id, name: row.name, author: accountName(row.author)})),
                    ...(found.next ? {next: found.next} : {})
                },
                line
            );
        }
        const game = audioPurposePool(audioCatalog(await loadAudioCatalog()), 'sound')
            .filter(option => matches(option.displayName, option.name, ...option.searchNames))
            .map(option => ({gameEvent: option.id, name: option.displayName}));
        const mine = (await listAudioLibrary()).clips.filter(clip => matches(clip.name)).map(clip => ({id: clip.reference.id, name: clip.name}));
        return toolDone(
            {
                slots: ENEMY_SOUND_SLOTS,
                ...(input.from === 'mine' ? {} : {gameSounds: page(game, input)}),
                ...(input.from === 'game' ? {} : {mine: page(mine, input)}),
                note: 'What plays now at each moment is in enemy_read sounds'
            },
            line
        );
    }

    async function actionsRead(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const work = live(),
            words = textOf(input.query).trim().toLowerCase().split(/\s+/).filter(Boolean),
            line = stepText('enemy_actions');
        if (input.from === 'community') {
            const {listCommunityAnimations} = await import('../animation/animation-files.ts'),
                found = await listCommunityAnimations(textOf(input.query).trim(), host.signal, textOf(input.after));
            return toolDone(
                {
                    slots: ENEMY_ACTION_SLOTS,
                    community: found.items.map(row => ({
                        id: row.id,
                        name: row.name,
                        author: accountName(row.author),
                        seconds: Math.round((row.frames / row.rate) * 100) / 100
                    })),
                    ...(found.next ? {next: found.next} : {})
                },
                line
            );
        }
        const own = enemyActionCatalog(work.currentPrototype().actions);
        const lenders = work.sources.profile.prototypes.flatMap(row => {
            const catalog = enemyActionCatalog(row.actions);
            return catalog.refusal !== 'no-humanoid-body' && catalog.enemy && catalog.clips.length
                ? [{enemy: catalog.enemy, name: prototypeName(row), clips: catalog.clips}]
                : [];
        });
        const found = lenders.filter(row => words.every(word => row.name.toLowerCase().includes(word)));
        const detail = typeof input.enemy === 'number' ? lenders.find(row => row.enemy === input.enemy) : undefined;
        if (typeof input.enemy === 'number' && !detail)
            return toolRefused('NOT_FOUND', 'No enemy ' + input.enemy + ' that can lend its motions; find one with query', line);
        const mine = (await listAnimationLibrary()).map(animation => ({id: animation.reference.id, name: animation.name}));
        return toolDone(
            {
                slots: ENEMY_ACTION_SLOTS,
                ...(own.refusal ? {thisEnemyCannotTakeMotions: enemyActionRefusalText(own.refusal)} : {}),
                thisEnemy: {enemy: own.enemy, clips: clipRows(own.clips)},
                enemies: page(
                    found.map(row => ({enemy: row.enemy, name: row.name, clips: row.clips.length})),
                    input
                ),
                ...(detail ? {clipsOf: {enemy: detail.enemy, name: detail.name, clips: clipRows(detail.clips)}} : {}),
                mine,
                note: 'What plays now in each group is in enemy_read actions'
            },
            line
        );
    }

    /** The upload dialogs of the sound and motion pickers: the file goes into the player's library on this computer. */
    async function addSound(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const line = stepText('enemy_addSound'),
            bytes = fileBytes(input.file);
        if (!bytes) return toolRefused('BAD_ARGS', 'file must be the content of the audio file as base64 text', line);
        try {
            const {sound, existing} = await (await import('../audio/sound-files.ts')).addSoundFile(textOf(input.name).trim(), bytes);
            return toolDone({id: sound.reference.id, name: sound.name, ...(existing ? {alreadyThere: true} : {})}, line);
        } catch (error) {
            return toolRefused('INVALID', 'The sound could not be added: ' + errorMessage(error), line);
        }
    }
    async function addAction(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const line = stepText('enemy_addAction'),
            bytes = fileBytes(input.file);
        if (!bytes) return toolRefused('BAD_ARGS', 'file must be the content of the animation file as base64 text', line);
        try {
            const [{readAnimationSource}, {keepAnimation}] = await Promise.all([
                import('../animation/animation-source.ts'),
                import('../animation/animation-files.ts')
            ]);
            const fileName = textOf(input.fileName),
                source = await readAnimationSource(fileName, bytes),
                clips = source.clips.map((clip, index) => ({clip: index, name: clip.name, seconds: Math.round(clip.duration * 100) / 100})),
                at = typeof input.clip === 'number' ? input.clip : 0;
            if (at >= clips.length) return toolRefused('NOT_FOUND', 'No clip ' + at + '; the file has ' + JSON.stringify(clips), line);
            const made = await keepAnimation(source, at, (textOf(input.name).trim() || fileName.replace(/\.[^.]+$/, '')).slice(0, 80));
            return toolDone({id: made.reference.id, name: made.name, seconds: clips[at]!.seconds, ...(clips.length > 1 ? {clips} : {})}, line);
        } catch (error) {
            const {AnimationSourceError} = await import('../animation/animation-source.ts');
            if (!(error instanceof AnimationSourceError)) return toolRefused('INVALID', 'The animation could not be added: ' + errorMessage(error), line);
            const why = {
                format: 'the file name must end in .fbx, .glb, .gltf or .bvh',
                unreadable: 'the file cannot be read as the format its name says',
                'no-clip': 'the file has no motion in it',
                skeleton: 'its skeleton is not a known humanoid; missing bones: ' + error.missing.join(', ')
            }[error.code];
            return toolRefused('INVALID', 'The animation could not be added: ' + why, line);
        }
    }

    function basesRead(input: Record<string, unknown>): AssistantToolResult {
        const work = live(),
            words = textOf(input.query).trim().toLowerCase().split(/\s+/).filter(Boolean);

        const rows = baseChoices(work.sources.profile).filter(row => words.every(word => row.label.toLowerCase().includes(word)));

        return toolDone(
            {
                current: currentChoice(work.draft, work.currentPrototype()),

                ...page(
                    rows.map(row => ({base: row.value, name: row.label})),
                    input
                )
            },

            stepText('enemy_bases')
        );
    }

    async function rebase(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const work = live(),
            choice = textOf(input.base),
            label = baseChoices(work.sources.profile).find(row => row.value === choice)?.label,
            line = stepText('enemy_rebase');

        if (!label) return toolRefused('NOT_FOUND', 'Base ' + choice + ' not found; list them with enemy_bases', line);

        if (choice === currentChoice(work.draft, work.currentPrototype())) return toolRefused('BAD_ARGS', 'The enemy already has this base', line);

        const [prototypeId, variantId] = choice.split('|') as [string, string];

        try {
            const name = textOf(input.name).trim() || t('enemy.rebase.defaultName', {name: work.draft.name, base: label}),
                result = rebaseEnemy(work.sources, work.draft, prototypeId, variantId, name);

            const key = await work.ui.workspace.import(result.draft, result.draft.origin, host.signal);

            return toolDone({work: key, name: result.draft.name, carried: result.carried, dropped: result.dropped}, line);
        } catch (error) {
            return toolRefused('FAILED', errorMessage(error), line, errorMessage(error));
        }
    }

    async function read(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const work = live(),
            names = await loadAudioNames().catch(() => new Map<string, string>()),
            prototype = work.currentPrototype(),
            draft = work.draft,
            env = work.commandEnv();
        const parts = env.limbLayout
            ? []
            : env.partIds.map(id => ({
                  id,
                  name: partName(id),
                  type: partType({weakspot: partValue(draft, prototype, id, 'weakspot'), armored: partValue(draft, prototype, id, 'armored')}),
                  breakable: partValue(draft, prototype, id, 'breakable'),
                  health: partValue(draft, prototype, id, 'health'),
                  damageMultiplier: partValue(draft, prototype, id, 'damageMultiplier'),
                  armorMultiplier: partValue(draft, prototype, id, 'armorMultiplier'),
                  weight: partValue(draft, prototype, id, 'weight'),
                  maxDamage: partValue(draft, prototype, id, 'maxDamage'),
                  changed: !!draft.partOverrides?.[id]
              }));
        const raw = {
            forgeFields: draft.forgeFields ?? {},
            attacks: draftAttacks(draft, prototype),
            spawningAttacks: draft.spawningAttacks ?? [],
            appearance: draft.appearance ?? {}
        };
        return toolDone(
            {
                name: draft.name,
                basedOn: prototypeName(prototype),
                changes: editedCount(draft),
                ...(env.limbLayout ? {partsNote: 'This enemy is made of numbered limbs; its parts cannot be changed by name'} : {parts}),
                removed: work.removedParts(),
                sounds: ENEMY_SOUND_SLOTS.map(slot => soundRow(draft, work, slot, names)),
                actions: ENEMY_ACTION_SLOTS.map(slot => ({slot, plays: draft.actions?.[slot] ? actionPlays(draft.actions[slot]!) : 'original'})),
                ...(env.limbLayout
                    ? {
                          limbs: work.limbs().map(limb => {
                              const now = nativeLimbValue(draft, limb);
                              return {limb: limb.id, type: now.type, multiplier: now.multiplier, changed: !!draft.nativeLimbOverrides?.[String(limb.id)]};
                          })
                      }
                    : {}),
                ...(Array.isArray(input.raw) ? {raw: Object.fromEntries((input.raw as (keyof typeof raw)[]).map(key => [key, raw[key]]))} : {}),
                note: 'enemy_changes lists every difference from the original'
            },
            stepText('enemy_read')
        );
    }

    function spawnSources(input: Record<string, unknown>): AssistantToolResult {
        const work = live(),
            query = textOf(input.query).trim().toLowerCase();
        const matches = (...values: string[]) => !query || values.some(value => value.toLowerCase().includes(query));
        const groups = vanillaSpawnGroups()
            .map(row => ({id: String(row.id), name: row.name, members: row.members.length}))
            .filter(row => matches(row.name, row.id));
        const enemies = vanillaSpawnEnemies()
            .map(row => ({id: String(row.id), name: work.commandEnv().enemyName(row.id)}))
            .filter(row => matches(row.name, row.id));
        const drafts = work
            .commandEnv()
            .spawnDrafts()
            .filter(row => matches(row.name, row.id));
        return toolDone(
            {
                groups: page(groups, input),
                enemies: page(enemies, input),
                drafts: page(drafts, input)
            },
            stepText('enemy_spawnSources')
        );
    }

    async function attachmentsRead(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const work = live(),
            query = textOf(input.query).trim().toLowerCase();
        const models = await searchModelSources(
            await loadModelPartsLibrary(host.signal),
            async () => (await listComposedModels()).models.map(row => row.model),
            {query, kind: input.kind},
            'canHang'
        );
        /** Where a part hangs: the place and, when it hangs on a bone, that bone's name under the place (the first place whose bones hold it; a shoulder is a torso bone even though the left arm owns it). */
        const located = (row: EnemyModelAttachment): {hangsOn: string; bone?: string} => {
            if (row.host.childPath.length)
                for (const choice of work.hostChoices()) {
                    const bone = choice.value ? work.boneRows(choice.value)?.find(entry => jsonEqual(entry.host, row.host)) : undefined;
                    if (bone) return {hangsOn: choice.value, bone: bone.id};
                }
            return {hangsOn: work.attachmentHost(row) ?? 'whole'};
        };
        const numbers = (row: EnemyModelAttachment) => {
            const own = work.attachmentNumbers(row);
            return own ? {partNumber: own.first, ...(own.count > 1 ? {lastPartNumber: own.first + own.count - 1} : {})} : {};
        };
        const parts = work.attachments().map(row => ({
            id: row.id,
            model: modelAttachmentSourceName(row.source),
            ...located(row),
            ...numbers(row),
            followsBones: !!row.deform || !!row.skin,
            ...(row.skin ? {skinBones: row.skin.links.slice(1).map(link => ({bone: link.model, offset: link.offset}))} : {}),
            position: row.transform.position,
            rotation: degrees(row.transform.rotation),
            scale: row.transform.scale,
            hit: enemyAttachmentHittable(row) ? {...(row.hit ?? defaultEnemyModelHit()), replaces: row.replaces ?? null} : 'the original body under this skin',
            look: row.appearance ?? null
        }));
        return toolDone(
            {
                parts,
                places: work.hostChoices().map(row => ({
                    id: row.value === '' ? 'whole' : row.value,
                    name: row.label,
                    ...(textOf(input.place) === row.value && row.value
                        ? {bones: work.boneRows(row.value)?.map(bone => ({id: bone.id, name: bone.name, depth: bone.depth})) ?? null}
                        : {})
                })),
                models: page(models, input)
            },
            stepText('enemy_attachments')
        );
    }
    async function behaviorsRead(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const work = live(),
            draft = work.draft,
            request = {query: textOf(input.query), offset: input.offset as number | undefined, limit: (input.limit as number | undefined) ?? fieldLimit};
        const target = {host: {kind: 'enemy'} as const, name: draft.name, lock: enemyBehaviorLock(draft, host.ui().documentKey)};
        const mounted = (draft.behaviors?.references ?? []).map(reference => {
            const document = behaviorDocument(draft.behaviors, reference.id);
            return {
                mount: reference.id,
                name: document ? behaviorDisplayName(document, undefined, draft.name) : reference.id,
                ...(document ? {summary: documentSentence(document)} : {}),
                ...(document?.nameSource?.kind === 'template' ? {template: document.nameSource.id} : {})
            };
        });
        return toolDone(
            {
                mounted,
                templates: await mountableBehaviors(target, {from: 'template', ...request}, host.signal),
                saved: await mountableBehaviors(target, {from: 'saved', ...request}, host.signal)
            },
            stepText('enemy_behaviors')
        );
    }

    const editing = () => {
        const context = host.context();
        return new EnemyEdit({...context, document: context.latest()}, host.ui());
    };
    function changesRead(input: Record<string, unknown>): AssistantToolResult {
        const query = textOf(input.query).trim().toLowerCase(),
            rows = differenceRows(live()).filter(row => !query || [row.id, row.label, row.where].some(value => value.toLowerCase().includes(query)));
        return toolDone(
            page(
                rows.map(row => ({
                    change: row.id,
                    name: row.label,
                    where: row.where,
                    original: row.original,
                    now: row.changed,
                    ...(row.field.object ? {object: row.field.object.replace(/^attachment:/, '')} : {})
                })),
                input
            ),
            stepText('enemy_changes')
        );
    }
    /** The restore button of one row of the changes list. */
    async function resetChange(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const id = textOf(input.change),
            row = differenceRows(editing()).find(entry => entry.id === id);
        if (!row) return toolRefused('NOT_FOUND', 'No change ' + id + '; list them with enemy_changes', stepText('enemy_resetChange'));
        const line = stepText('resetField', {field: row.label});
        host.context().seal();
        row.reset();
        host.context().seal();
        await afterStepFrames(host.signal);
        const left = differenceRows(live());
        if (left.some(entry => entry.id === id && entry.changed === row.changed && entry.original === row.original))
            return toolRefused('INVALID', 'This change could not be put back by itself; enemy_fields and enemy_look name the tool that sets it', line);
        return toolDone({change: id, changesLeft: left.length}, line);
    }
    async function usageRead(): Promise<AssistantToolResult> {
        const draft = host.context().latest();
        const [{loadWhereUsed}, {readStoredRunForWork, storedRunVerdict}] = await Promise.all([
            import('../where-used/where-used.ts'),
            import('../../shared/storage/pack-test-results.ts')
        ]);
        const {hits, unreadable} = await loadWhereUsed({kind: 'enemy', draftId: draft.id}),
            work = await readStoredRunForWork('enemy:' + host.documentKey);
        return toolDone(
            {
                usedIn: hits.map(hit => ({rundown: hit.rundownName, level: hit.slot, name: hit.name, zones: hit.zones ?? []})),
                ...(unreadable.length ? {unreadableRundowns: unreadable} : {}),
                lastGameTest: work
                    ? {
                          result: storedRunVerdict(work.stored.run),
                          testedVersion: work.stored.version,
                          ofTheVersionLastExported: work.kind === 'current',
                          readIn: new Date(work.stored.importedAt).toISOString(),
                          ...work.stored.run.summary
                      }
                    : null
            },
            stepText('enemy_usage')
        );
    }
    async function openBehavior(input: Record<string, unknown>): Promise<AssistantToolResult> {
        const mount = textOf(input.mount),
            draft = host.context().latest(),
            document = behaviorDocument(draft.behaviors, mount),
            line = stepText('enemy_openBehavior');
        if (!document) return toolRefused('NOT_FOUND', 'No behavior ' + mount + ' on this enemy; list them with enemy_behaviors', line);
        return openMountedBehavior(
            {mount, behavior: document.id, name: behaviorDisplayName(document, undefined, draft.name)},
            host.context().openBehavior,
            line,
            host.signal
        );
    }
    const view = enemyAssistantView({context: () => host.context(), ui: () => host.ui(), work: live, signal: host.signal});
    async function updatePicture(): Promise<AssistantToolResult> {
        const line = stepText('enemy_updatePreviewShot');
        await view.ready!(AbortSignal.any([host.signal, AbortSignal.timeout(60000)]));
        const saved = await editing().savePreviewShot(() => host.ui().preview()?.capture() ?? Promise.resolve(null));
        return saved
            ? toolDone({updated: true}, line)
            : toolRefused('INVALID', 'The 3D view shows no model to take a picture of; look with view_capture', line);
    }

    /** The work as the running command found it: the attack and part it touched are found in it. */
    let before!: EnemyEdit;
    return {
        workshop: 'enemy',
        signal: host.signal,
        documentKey: () => (host.ui().documentKey === host.documentKey ? host.documentKey : null),
        title: () => host.context().latest().name,
        prepare: async () => true,
        batch: (steps, group) => new EnemyEdit(host.context(), host.ui()).batch(steps, {group}),
        backup: () => downloadEnemyBackup(host.documentKey, host.context().latest()),
        summary: async () => {
            const work = reading(),
                prototype = work.currentPrototype(),
                draft = work.draft,
                env = work.commandEnv();
            const lines = [`Enemy "${draft.name}", based on ${prototypeName(prototype)}. ${editedCount(draft)} changes from the original.`];
            const health = work.parameter('balancing.Health.HealthMax');
            if (health) lines.push(`Health: ${String(draftValue(draft, health))}.`);
            const selected = work.selected();
            lines.push(selected.kind === 'part' ? `Selected: part ${selected.part}.` : 'Selected: the whole enemy.');
            if (env.limbLayout) lines.push('Made of numbered limbs; its parts cannot be changed by name.');
            else {
                lines.push(`Parts (${env.partIds.length}):`);
                for (const id of env.partIds) {
                    const row =
                        `- ${id}: ${partType({weakspot: partValue(draft, prototype, id, 'weakspot'), armored: partValue(draft, prototype, id, 'armored')})}, ` +
                        (partValue(draft, prototype, id, 'breakable')
                            ? `breakable, health ${numberText(partValue(draft, prototype, id, 'health'))}`
                            : 'not breakable') +
                        (draft.partOverrides?.[id] ? ', changed' : '');
                    if (lines.join('\n').length + row.length > summaryBytes) {
                        lines.push('- more parts: use enemy_read');
                        break;
                    }
                    lines.push(row);
                }
                const removed = work.removedParts();
                if (removed.length) lines.push(`Cut off: ${removed.join(', ')}.`);
            }
            return `[Open work]\n${lines.join('\n')}\n\n[Request]`;
        },
        view,
        remedies: problem => enemyRemedies(live(), problem),
        registry: enemyAssistantTools.registry,
        run: workshopRun({
            spec: enemyAssistantTools,
            reads: {
                enemy_fields: fields,
                enemy_read: read,
                enemy_attacks: attacks,
                enemy_look: look,
                enemy_spawnSources: spawnSources,
                enemy_attachments: attachmentsRead,
                enemy_sounds: soundsRead,
                enemy_actions: actionsRead,
                enemy_bases: basesRead,
                enemy_rebase: rebase,
                enemy_behaviors: behaviorsRead,
                enemy_changes: changesRead,
                enemy_usage: usageRead,
                enemy_resetChange: resetChange,
                enemy_openBehavior: openBehavior,
                enemy_addSound: addSound,
                enemy_addAction: addAction,
                enemy_updatePreviewShot: updatePicture
            },
            line: (name, input) => describe(reading(), name, input),
            unknown: () => stepText('unknownTool'),
            command: async (id, input, group) => {
                before = reading();
                if (id === 'enemy.rename' && !textOf(input.name).trim())
                    return {ok: false, error: {code: 'BAD_ARGS', message: 'name must not be empty', path: 'args.name'}};
                const result = await new EnemyEdit(host.context(), host.ui()).commandAsync(id, input, {group});
                if (result.ok) return result;
                // An error without a step index met the work as a whole: when the edit threw, its message is the original error (the same one the inspector shows).
                // The editor turning the edit away (STALE) has no sentence of its own for the author; the row then only says the step was not done.
                const {error} = result;
                return {ok: false, error, reason: error.index === undefined && error.code === 'FAILED' ? error.message : undefined};
            },
            show: async (id, input, value) => {
                focus(before, id, input, value);
                await afterStepFrames(host.signal);
                return () => focus(reading(), id, input, value);
            },
            thrown: (error, name) => ({
                line: stepText(enemyAssistantTools.commands.includes(commandOfTool(name)) ? 'unknownField' : 'unknownTool'),
                reason: errorMessage(error)
            })
        })
    };
}
