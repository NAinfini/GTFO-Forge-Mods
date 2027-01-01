import {ENEMY_SOUND_SLOTS, enemySoundIsCustom} from '../../forge/enemy/enemy-sounds.ts';
import {ENEMY_ACTION_SLOTS, enemyActionName} from '../../forge/enemy/enemy-actions.ts';
import {resolvedRegionModel, resolvedMaterialModel, enemyEntryForModel} from './enemy-appearance-resolution.ts';
// 敌人工坊的「检查」与「改动」：检查给外壳的问题列表（带字段 id，点「定位」跳过去）；改动是左栏「改动」面板里的
// 列表，列出和原版不一样的每一项、它在哪个面板（耐久、攻击、外观……），可以一行一行还原。导出确认的汇总也读它。
import {behaviorCount} from '../../forge/behavior-library.ts';
import {degreesFromQuaternion} from '../../forge/rotation.ts';
import type {EditorProblem, ProblemField} from '../../shared/editor/problems.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {enemyExportGaps} from '../../forge/enemy/enemy-native-blocks.ts';
import {nativeEnemyLimbs, type NativeEnemyLimbType} from '../../forge/enemy/enemy-native-limbs.ts';
import {partTypeText} from './enemy-parts.tsx';
import {
    ENEMY_ANIM_HANDLE_BLOCK,
    ENEMY_TIMING_MEMBERS,
    enemyForgeField,
    type EnemyForgeField,
    type EnemyControllerOverride
} from '../../forge/enemy/enemy-forge-fields.ts';
import {
    combatDefaults,
    draftValue,
    ENEMY_PART_IDS,
    ENEMY_MATERIAL_ID,
    isEdited,
    partNativeDamageCap,
    partReferenceValue,
    prototypeById,
    validateDraft,
    type EnemyCombatValue,
    type EnemyDraft,
    type EnemyPartId,
    type EnemyPartProfile,
    type EnemyPartValue,
    type EnemyProfile,
    type ProfileParameter,
    type ProfilePrototype,
    type EnemyPlacementTarget
} from '../../forge/enemy/enemy-editor-model.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {
    enemyField,
    enemyFieldText,
    nativeEnemyField,
    enemyPartFieldText,
    enemyPartControls,
    enemyFields,
    enemyOptionText,
    enemyOutsideObserved,
    enemySurfaceFields,
    type EnemyObservedRange
} from '../../forge/enemy/enemy-fields.ts';
import {choiceValueText, hitMaterialOptions, appearanceModelName, abilityLabel, abilitySlotLabel} from './enemy-choice-labels.ts';
import {ENEMY_PAGE, fieldId, groupLabel, type EnemyEdit} from './enemy-editing.ts';
import {panelGroup, parameterGroup, type EnemyGroup} from '../../forge/enemy/enemy-groups.ts';
import type {EnemySources} from './enemy-workspace.ts';
import {checkEnemyBirthCap, enemySpawningAbilities} from '../../forge/enemy/enemy-birth-cap.ts';
import type {EnemyBirthLevels} from './enemy-birth-levels.ts';
import {unfinishedBehaviorProblems} from '../workshop/hosted-triggers.tsx';
import {vanillaEnemyField, vanillaReadingText} from '../../forge/vanilla-values.ts';
import {draftAttacks, unreachableAttacks} from '../../forge/enemy/enemy-attack-list.ts';
import {attackName} from './enemy-ability-options.ts';
import {sourceEnemyId, ABILITIES_ID, vanillaAbilityOptions, enemyReference} from '../../forge/enemy/enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from '../../forge/enemy/enemy-authoring-reference.ts';
import {identityTransform} from './enemy-appearance-sources.ts';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {formatNumber} from '../../shared/i18n/format.ts';
import {deepCopyForgeJson, jsonEqual} from '../../forge/json.ts';

const numberText = (value: number) => formatNumber(value, {maximumFractionDigits: 4});
const plainText = (value: unknown): string => {
    if (typeof value === 'number') return numberText(value);
    if (typeof value === 'boolean') return t(value ? 'enemy.value.enabled' : 'enemy.value.disabled');
    if (Array.isArray(value)) return value.map(plainText).join(' / ');
    if (value && typeof value === 'object') return Object.values(value).map(plainText).join(' / ');
    return value == null || value === '' ? '—' : String(value);
};
/** 字段的可读名：中文用档案里的名字，英文用对照表。 */
export const parameterLabel = (parameter: ProfileParameter) => {
    const field = nativeEnemyField(parameter.id);
    return field ? enemyFieldText(field) : parameter.label;
};
/** 原生字段的一个值写成字：命中材质与下拉项用名字，其余是数。 */
export const parameterValueText = (parameter: ProfileParameter, value: JsonValue | undefined, profile: EnemyProfile) =>
    parameter.id === ENEMY_MATERIAL_ID
        ? (hitMaterialOptions(profile).find(row => row.value === String(value))?.label ?? t('enemy.valueUnknown'))
        : (choiceValueText(parameter, value, profile) ?? plainText(value));

/** 一项 Forge 字段的名字：头顶标记与唤醒各有自己的说法，其余按块与路径取。 */
export function forgeFieldLabel(field: Pick<EnemyForgeField, 'block' | 'path'>): string {
    return enemyFieldText(enemyField('enemy.' + field.block + '.' + field.path));
}
/** Forge 字段在左栏哪个面板：字段表里写着；摆放与外观同一页。 */
function forgePanel(block: string, path: string): EnemyGroup {
    return panelGroup(enemyForgeField(block, path)?.editor.group ?? 'attack');
}
/** 原版没有这一项时模组用的默认值（字段表里的 default），颜色是逗号分开的分量。 */
function forgeDefaultOf(block: string, path: string): unknown {
    const value: unknown = enemyField(`enemy.${block}.${path}`).default;
    if (typeof value === 'string' && enemyForgeField(block, path)?.type === 'color') {
        const channels = value.split(',').map(Number);
        return channels.length >= 3 && channels.every(Number.isFinite) ? channels : undefined;
    }
    return value ?? undefined;
}
/** 部位的一格在右栏的定位 id：弱点与护甲两个开关合成一个「类型」。 */
const partCell = (part: EnemyPartId, field: EnemyPartValue) => fieldId.partField(part, field === 'weakspot' || field === 'armored' ? 'type' : field);

const settings = (field: string, object: string | null = null): ProblemField => ({object, page: ENEMY_PAGE, field});

/** 原版用过的范围写成字：「0.5–2」「≥ 0」「≤ 10」；没有记录时为 null。 */
export function observedText(range: EnemyObservedRange | undefined, unit?: string): string | null {
    if (!range || (range.min === undefined && range.max === undefined)) return null;
    const suffix = unit ? ' ' + unit : '';
    return range.min !== undefined && range.max !== undefined
        ? `${numberText(range.min)}–${numberText(range.max)}${suffix}`
        : range.min !== undefined
          ? `≥ ${numberText(range.min)}${suffix}`
          : `≤ ${numberText(range.max!)}${suffix}`;
}

/** 超出原版用过的范围的字段：仍会导出，只是提醒。 */
function outsideVanilla(prototype: ProfilePrototype, draft: EnemyDraft): ProfileParameter[] {
    return prototype.parameters.filter(parameter => {
        if (!parameter.observed || !isEdited(draft, parameter.id)) return false;
        const value = draftValue(draft, parameter);
        const numbers =
            typeof value === 'number'
                ? [value]
                : value && typeof value === 'object'
                  ? Object.values(value).filter((entry): entry is number => typeof entry === 'number')
                  : [];
        return numbers.some(number => enemyOutsideObserved(parameter.observed!, number));
    });
}

/** 这件敌人作品现在的全部问题。 */
export function enemyProblems(sources: EnemySources, draft: EnemyDraft, birthLevels?: EnemyBirthLevels, drafts: readonly EnemyDraft[] = []): EditorProblem[] {
    const prototype = prototypeById(sources.profile, draft.prototypeId),
        problems: EditorProblem[] = [];
    for (const [index, issue] of validateDraft(draft, sources.profile).issues.entries()) {
        const parameter = prototype?.parameters.find(row => row.id === issue.parameterId);
        problems.push({
            id: `issue:${issue.code}:${index}`,
            severity: 'blocker',
            message: issue.detail || issue.code,
            where: parameter ? parameterLabel(parameter) : undefined,
            field: parameter ? settings(fieldId.parameter(parameter.id)) : undefined
        });
    }
    // 带原生封顶的部位（肿瘤、自定义部位）单次伤害最多是部位血量 + 1：写得更高的值游戏不会采用。
    if (prototype)
        for (const part of ENEMY_PART_IDS) {
            const cap = partNativeDamageCap(draft, prototype, part),
                authored = draft.partOverrides?.[part]?.maxDamage;
            if (cap !== undefined && typeof authored === 'number' && authored > cap)
                problems.push({
                    id: 'max-damage:' + part,
                    severity: 'warning',
                    message: t('enemy.maxDamageOverCap', {cap: numberText(cap)}),
                    where: `${t(`enemy.part.${part}`)} · ${enemyPartFieldText('maxDamage')}`,
                    field: settings(partCell(part, 'maxDamage'), part)
                });
        }
    // 命中权重本来就只喂装备工坊的伤害估算，改它不是问题；其余写不进游戏的部位值才提醒。
    for (const gap of enemyExportGaps(draft)) {
        const shown = gap.fields.filter(field => field !== 'weight');
        if (!shown.length) continue;
        const fields = shown.map(field => enemyPartFieldText(field)).join(t('enemy.listSeparator'));
        problems.push({
            id: 'gap:' + gap.part,
            severity: 'warning',
            message: t('enemy.partGap'),
            where: `${t(`enemy.part.${gap.part}`)} · ${fields}`,
            field: settings(fieldId.part(gap.part), gap.part)
        });
    }
    if (prototype)
        for (const parameter of outsideVanilla(prototype, draft))
            problems.push({
                id: 'range:' + parameter.id,
                severity: 'warning',
                message: t('enemy.outsideObserved', {range: observedText(parameter.observed)}),
                where: parameterLabel(parameter),
                field: settings(fieldId.parameter(parameter.id))
            });
    if (prototype)
        for (const row of unreachableAttacks(draft, prototype))
            problems.push({
                id: 'attack-reach:' + row.index,
                severity: 'warning',
                message: t('enemy.attackReach.zero'),
                where: `${attackName(draftAttacks(draft, prototype)[row.index]!)} · ${parameterLabel(prototype.parameters.find(entry => entry.id === row.field)!)}`,
                field: settings(fieldId.parameter(row.field))
            });
    // 生成空间只是作者写给别人看的说明，不拿来挡摆放，所以这里不再因为算不出高度而提醒。
    const spawning = prototype ? enemySpawningAbilities(prototype, draft) : [];
    if (prototype && spawning.length) {
        const fallbackField = settings(fieldId.parameter(ABILITIES_ID));
        if (!birthLevels || birthLevels.status !== 'ready' || !birthLevels.levels.length)
            problems.push({
                id: 'birth-cap-unavailable',
                severity: 'warning',
                field: fallbackField,
                message: t(
                    birthLevels?.status === 'loading'
                        ? 'enemy.birthCap.loading'
                        : birthLevels?.status === 'unavailable'
                          ? 'enemy.birthCap.loadFailed'
                          : 'enemy.birthCap.noLevel'
                )
            });
        else
            for (const level of birthLevels.levels)
                for (const [index, result] of checkEnemyBirthCap(
                    prototype,
                    draft,
                    level.project,
                    birthLevels.data,
                    drafts,
                    sources.profile.prototypes
                ).entries()) {
                    if (result.status === 'within-cap') continue;
                    const option = vanillaAbilityOptions().find(row => row.type === result.abilityType && row.prefab === result.ability);
                    const ability = option
                        ? abilityLabel(result.abilityType, option.users, sources.profile, result.ability)
                        : abilitySlotLabel(result.abilityType);
                    const phase = result.kind === 'kraken' ? t('enemy.spawning.wave', {index: (result.waveIndex ?? 0) + 1}) : null;
                    const field = settings(fieldId.parameter(ABILITIES_ID));
                    const missing = result.missing.map(key => t('enemy.birthCap.missing.' + key)).join(t('enemy.listSeparator'));
                    problems.push({
                        id: `birth-cap:${level.id}:${result.abilityIndex}:${result.waveIndex ?? 'birth'}:${index}`,
                        severity: 'warning',
                        field,
                        where: [level.name, ability, phase].filter(Boolean).join(' · '),
                        message:
                            result.status === 'unavailable'
                                ? result.count !== null && result.childCost !== null && result.totalCost !== null
                                    ? t('enemy.birthCap.missingWithTotal', {
                                          count: result.count,
                                          cost: result.childCost,
                                          total: result.totalCost,
                                          items: missing
                                      })
                                    : t('enemy.birthCap.missing', {items: missing})
                                : t('enemy.birthCap.exceeded', {count: result.count, cost: result.childCost, total: result.totalCost, cap: result.cap})
                    });
                }
    }
    return [...problems, ...unfinishedBehaviorProblems(draft.behaviors, 'enemy', draft.name)];
}

/** 「改动」里的一行：改了什么、在哪个面板、原版、现在，以及把它还原。field 是跳过去的地方：左栏字段只有 id，部位与行为带着要选中的对象与右栏的页。 */
export interface DifferenceRow {
    id: string;
    label: string;
    where: string;
    /** 「改动」按它分组：左栏的哪一页，行为单列。 */
    group: EnemyGroup | 'behaviors';
    original: string;
    changed: string;
    /** 颜色改动两边各画一块色样（CSS 颜色）。 */
    swatch?: string;
    originalSwatch?: string;
    /** 攻击方式的槽位（AgentAbility 值），行前画它的图标。 */
    ability?: number;
    field: ProblemField;
    reset: () => void;
}

const colorHex = (value: readonly number[], channel?: EnemyForgeField['channel']) => {
    const scale = channel === 'intensity' ? Math.max(value[3] ?? 1, 1e-6) : 1;
    return (
        '#' +
        value
            .slice(0, 3)
            .map(number =>
                Math.round(Math.max(0, Math.min(1, number / scale)) * 255)
                    .toString(16)
                    .padStart(2, '0')
            )
            .join('')
    );
};
const colorText = (value: readonly number[], channel?: EnemyForgeField['channel']) => {
    const color = colorHex(value, channel);
    return channel === 'intensity'
        ? t('enemy.colorBrightness', {color, value: numberText(value[3] ?? 1)})
        : value.length > 3
          ? t('enemy.colorOpacity', {color, value: numberText(value[3]!)})
          : color;
};

/** 原生能力逐项对照；改变冷却不能只留下两个完全相同的槽位名字。 */
function abilityDifferences(edit: EnemyEdit, parameter: ProfileParameter): DifferenceRow[] {
    const rows: DifferenceRow[] = [],
        draft = edit.draft;
    const original = (draft.baseValues[parameter.id] ?? parameter.value ?? []) as unknown as NativeEnemyAbility[];
    const current = draftValue(draft, parameter) as unknown as NativeEnemyAbility[];
    const name = (row: NativeEnemyAbility) => {
        const option = vanillaAbilityOptions().find(option => option.type === row.AbilityType && option.prefab === row.AbilityPrefab);
        return option ? abilityLabel(row.AbilityType, option.users, edit.sources.profile, row.AbilityPrefab) : abilitySlotLabel(row.AbilityType);
    };
    const conditionText = (values: number[] | undefined) =>
        (values ?? [])
            .map(value => {
                const native = enemyReference().enums.AbilityCondition.find(row => row.value === value)?.name;
                return native ? t('enemy.abilityCondition.' + native) : String(value);
            })
            .join(t('enemy.listSeparator')) || t('enemy.choiceNone');
    for (let index = 0; index < Math.max(original.length, current.length); index++) {
        const before = original[index],
            after = current[index],
            shown = after ?? before!,
            label = t('enemy.changeAbilityNamed', {index: index + 1, name: name(shown)});
        const row = (field: string, original: string, changed: string, reset: () => void) =>
            rows.push({
                id: `ability.${index}.${field}`,
                label: `${label} · ${field === 'source' ? t('enemy.abilityPrefab') : field === 'Enabled' ? t('enemy.abilityEnabled') : field === 'Cooldown' ? t('enemy.abilityCooldown') : t('enemy.abilityConditions')}`,
                group: 'attack',
                where: groupLabel('attack'),
                original,
                changed,
                ability: shown.AbilityType,
                field: settings(fieldId.parameter(parameter.id)),
                reset
            });
        if (!before || !after) {
            row(
                'source',
                before ? choiceValueText(parameter, [before] as unknown as JsonValue, edit.sources.profile)! : t('enemy.choiceNone'),
                after ? choiceValueText(parameter, [after] as unknown as JsonValue, edit.sources.profile)! : t('enemy.choiceNone'),
                () => {
                    const next = deepCopyForgeJson(current);
                    if (!before) next.splice(index, 1);
                    else next.splice(index, 0, deepCopyForgeJson(before));
                    edit.applyNativeEdit(ABILITIES_ID, next as unknown as JsonValue);
                }
            );
            continue;
        }
        const restore = (patch: Partial<NativeEnemyAbility>) =>
            edit.applyNativeEdit(ABILITIES_ID, current.map((row, at) => (at === index ? {...row, ...patch} : row)) as unknown as JsonValue);
        if (before.AbilityType !== after.AbilityType || before.AbilityPrefab !== after.AbilityPrefab)
            row('source', name(before), name(after), () => restore({AbilityType: before.AbilityType, AbilityPrefab: before.AbilityPrefab}));
        if (before.Enabled !== after.Enabled) row('Enabled', plainText(before.Enabled), plainText(after.Enabled), () => restore({Enabled: before.Enabled}));
        if (before.Cooldown !== after.Cooldown)
            row('Cooldown', plainText(before.Cooldown), plainText(after.Cooldown), () => restore({Cooldown: before.Cooldown}));
        if (!jsonEqual(before.AbilityConditions ?? [], after.AbilityConditions ?? []))
            row('conditions', conditionText(before.AbilityConditions), conditionText(after.AbilityConditions), () => {
                const next = deepCopyForgeJson(current);
                if (before.AbilityConditions) next[index]!.AbilityConditions = deepCopyForgeJson(before.AbilityConditions);
                else delete next[index]!.AbilityConditions;
                edit.applyNativeEdit(ABILITIES_ID, next as unknown as JsonValue);
            });
    }
    return rows;
}

/** 外形、材质、调色、发光和摆放各自列出实际保存的值，单行还原不影响其他改动。 */
function appearanceDifferences(edit: EnemyEdit): DifferenceRow[] {
    const rows: DifferenceRow[] = [],
        appearance = edit.draft.appearance;
    if (!appearance) return rows;
    const original = t('enemy.originalAppearanceValue'),
        profile = edit.sources.profile;
    const scope = (part: string) => (part === 'full' ? t('enemy.appearanceWhole') : t('enemy.part.' + part));
    const ownEntry = edit.sources.visualLibrary.entries.find(entry => entry.actorId === edit.currentPrototype().rig.actorId) ?? null;
    const modelName = (model: string | null) => {
        const entry = model ? enemyEntryForModel(edit.sources.visualLibrary, model, ownEntry) : null;
        return entry ? appearanceModelName(entry, profile) : t('enemy.valueUnknown');
    };
    const add = (
        id: string,
        label: string,
        before: string,
        changed: string,
        field: string,
        reset: () => void,
        part: EnemyPartId | null = null,
        swatch?: string,
        originalSwatch?: string
    ) =>
        rows.push({
            id: 'appearance.' + id,
            label,
            group: 'appearance',
            where: groupLabel('appearance'),
            original: before,
            changed,
            swatch,
            originalSwatch,
            field: settings(field, part),
            reset
        });
    for (const list of ['parts', 'materials'] as const)
        for (const entry of appearance[list] ?? []) {
            const part = entry.region === 'full' ? null : entry.region;
            const own = edit.ownModel(),
                inherited = {...appearance, [list]: appearance[list]?.filter(row => row !== entry)};
            const fallback = own
                ? list === 'parts'
                    ? resolvedRegionModel(inherited.parts, entry.region, own)
                    : resolvedMaterialModel(inherited, entry.region, own)
                : null;
            const followsShape = list === 'materials' && !inherited.materials?.some(row => row.region === 'full');
            const before = t(
                entry.region === 'full'
                    ? list === 'parts'
                        ? 'enemy.appearanceOwnModelResolved'
                        : 'enemy.appearanceOwnMaterialResolved'
                    : followsShape
                      ? 'enemy.appearanceFollowShape'
                      : 'enemy.appearanceFollowResolved',
                {name: modelName(fallback)}
            );
            add(
                `${list}.${entry.region}`,
                t(list === 'parts' ? 'enemy.changeShape' : 'enemy.changeMaterial', {part: scope(entry.region)}),
                before,
                modelName(entry.model),
                'appearance:part',
                () => edit.setRegionModel(list, entry.region, null),
                part
            );
        }
    for (const look of appearance.looks ?? []) {
        const {target, ...own} = look,
            part = target === 'full' ? null : target;
        if (own.tint) {
            const {tint: _tint, ...rest} = own;
            add(
                `looks.${target}.tint`,
                `${scope(target)} · ${t('modelWorkshop.tint')}`,
                original,
                colorText(own.tint),
                'appearance:look:tint',
                () => edit.setPartLook(target, rest),
                part,
                colorHex(own.tint)
            );
        }
        if (own.glow) {
            const {glow: _glow, ...rest} = own;
            add(
                `looks.${target}.glow`,
                `${scope(target)} · ${t('modelWorkshop.glowColor')}`,
                original,
                `${colorText(own.glow.color)} × ${plainText(own.glow.brightness)}`,
                'appearance:look:glow',
                () => edit.setPartLook(target, rest),
                part,
                colorHex(own.glow.color)
            );
        }
        if (own.invisible) {
            const {invisible: _invisible, ...rest} = own;
            add(
                `looks.${target}.invisible`,
                `${scope(target)} · ${t('modelWorkshop.invisible')}`,
                plainText(false),
                plainText(true),
                'appearance:look:invisible',
                () => edit.setPartLook(target, rest),
                part
            );
        }
    }
    const source = sourceEnemyId(edit.currentPrototype(), edit.draft.sourceVariant);
    const glowBaseline = vanillaEnemyField(source, 'enemy.forge.eec.Model.Glow.DefaultColor'),
        glow = glowBaseline?.value;
    if (appearance.glowColor)
        add(
            'glowColor',
            enemyFieldText(enemyField('enemy.forge.eec.Model.Glow.DefaultColor')),
            Array.isArray(glow) ? colorText(glow as number[]) : (vanillaReadingText(glowBaseline) ?? original),
            colorText(appearance.glowColor),
            'appearance:glow',
            () => edit.setGlow(null),
            null,
            colorHex(appearance.glowColor),
            Array.isArray(glow) ? colorHex(glow as number[]) : undefined
        );
    if (appearance.glowTransition !== undefined)
        add(
            'glowTransition',
            enemyFieldText(enemyField('enemy.forge.eec.Model.Glow.Transition')),
            plainText(
                vanillaEnemyField(source, 'enemy.forge.eec.Model.Glow.Transition')?.value ??
                    vanillaReadingText(vanillaEnemyField(source, 'enemy.forge.eec.Model.Glow.Transition')) ??
                    original
            ),
            plainText(appearance.glowTransition),
            'appearance:glow',
            () => edit.setGlow(appearance.glowColor ?? null, 0)
        );
    const target = enemyField('enemy.forge.eec.Model.Glow.PulseEffects.Target');
    for (const [index, pulse] of (appearance.pulses ?? []).entries()) {
        const modes = pulse.modes
            .map(mode => target.editor.options?.find(option => option.value === mode))
            .filter(option => option !== undefined)
            .map(enemyOptionText)
            .join(t('enemy.listSeparator'));
        const flags = enemyFields()
            .filter(field => field.editor.component && pulse[field.editor.component as 'alwaysPulse' | 'keepOnDead' | 'randomizeTime'] === true)
            .map(enemyFieldText)
            .join(t('enemy.listSeparator'));
        add(
            `pulses.${index}`,
            `${t('enemy.pulse.title')} · ${t('enemy.pulse.entry', {index: index + 1})}`,
            t('enemy.choiceNone'),
            t('enemy.changePulse', {color: colorText(pulse.color), pattern: pulse.pattern, duration: pulse.duration, modes}) + (flags ? ' · ' + flags : ''),
            'appearance:pulses',
            () => edit.setPulses(appearance.pulses!.filter((_, at) => at !== index)),
            null,
            colorHex(pulse.color)
        );
    }
    for (const [index, entry] of (appearance.materialFloats ?? []).entries())
        add(`materialFloats.${index}`, `${t('enemy.materialFloat.title')} · ${entry.name}`, original, plainText(entry.value), 'appearance:materialFloats', () =>
            edit.setMaterialFloats(appearance.materialFloats!.filter((_, at) => at !== index))
        );
    for (const [index, entry] of (appearance.attachments ?? []).entries())
        add(
            `attachments.${index}`,
            t('enemy.changeAttachment', {index: index + 1}),
            t('enemy.choiceNone'),
            t('enemy.changeAttachmentPlacement', {
                position: plainText(entry.transform.position),
                rotation: plainText(degreesFromQuaternion(entry.transform.rotation)),
                scale: plainText(entry.transform.scale)
            }),
            'appearance:part',
            () => edit.removeAppearanceAttachment(index)
        );
    for (const [part, transform] of Object.entries(appearance.placement ?? {}) as [EnemyPlacementTarget, ResourceTransform][]) {
        const identity = identityTransform(),
            selected = part === 'full' ? null : (part as EnemyPartId);
        for (const kind of ['position', 'rotation', 'scale'] as const) {
            if (kind === 'rotation' ? Math.abs(transform.rotation[3]) > 1 - 1e-9 : transform[kind].every((value, index) => value === identity[kind][index]))
                continue;
            const definition = enemySurfaceFields('placement').find(field => field.editor.control === kind)!;
            const value = kind === 'rotation' ? degreesFromQuaternion(transform.rotation) : transform[kind];
            add(
                `placement.${part}.${kind}`,
                `${scope(part)} · ${enemyFieldText(definition)}`,
                plainText(kind === 'rotation' ? [0, 0, 0] : identity[kind]),
                plainText(value),
                'placement:' + kind,
                () => edit.applyAppearanceTransform(part, {...transform, [kind]: deepCopyForgeJson(identity[kind])}),
                selected
            );
        }
    }
    return rows;
}

export function differenceRows(edit: EnemyEdit): DifferenceRow[] {
    const draft = edit.draft,
        prototype = edit.currentPrototype(),
        rows: DifferenceRow[] = [];
    for (const parameter of prototype.parameters) {
        if (!isEdited(draft, parameter.id)) continue;
        if (parameter.id === ABILITIES_ID) {
            rows.push(...abilityDifferences(edit, parameter));
            continue;
        }
        rows.push({
            id: parameter.id,
            label: parameterLabel(parameter),
            group: panelGroup(parameterGroup(parameter.id)),
            where: groupLabel(panelGroup(parameterGroup(parameter.id))),
            original: parameterValueText(parameter, draft.baseValues[parameter.id] ?? parameter.value, edit.sources.profile),
            changed: parameterValueText(parameter, draftValue(draft, parameter), edit.sources.profile),
            field: settings(fieldId.parameter(parameter.id)),
            reset: () => edit.resetParameter(parameter.id)
        });
    }
    for (const [field, changed] of Object.entries(draft.combatOverrides ?? {}) as Array<[EnemyCombatValue, number]>)
        rows.push({
            id: 'combat.' + field,
            label: enemyFieldText(enemyField('enemy.forge.enemyCombat.BackDamageMultiplier')),
            group: 'parts',
            where: groupLabel('parts'),
            original: plainText(combatDefaults(prototype, sourceEnemyId(prototype, draft.sourceVariant))[field]),
            changed: plainText(changed),
            field: settings(fieldId.combat(field)),
            reset: () => edit.resetCombatField(field)
        });
    const gaps = enemyExportGaps(draft);
    const nativeLimbs = nativeEnemyLimbs(draft, prototype);
    const nativeTypeText = (type: NativeEnemyLimbType) => partTypeText(type === 'armor' ? 'armored' : type);
    for (const [id, values] of Object.entries(draft.nativeLimbOverrides ?? {})) {
        const limb = nativeLimbs.find(limb => String(limb.id) === id);
        for (const [key, changed] of Object.entries(values)) {
            const type = values.type ?? limb?.type;
            const original =
                key === 'type'
                    ? limb
                        ? nativeTypeText(limb.type)
                        : t('enemy.pendingCapture')
                    : plainText(type === 'weakspot' ? limb?.weakspotMultiplier : limb?.armorMultiplier);
            rows.push({
                id: `native-limb.${id}.${key}`,
                label: `${t('enemy.nativeLimb.name', {number: Number(id)})} · ${t(key === 'type' ? 'enemy.nativeLimb.type' : 'enemy.nativeLimb.multiplier')}`,
                group: 'parts',
                where: groupLabel('parts'),
                original,
                changed: key === 'type' ? nativeTypeText(changed as NativeEnemyLimbType) : plainText(changed),
                field: {object: 'limb:' + id, page: 'values', field: 'native-limb.' + id + '.' + key},
                reset: () => edit.applyNativeLimb(Number(id), key as 'type' | 'multiplier', undefined)
            });
        }
    }
    for (const [part, values] of Object.entries(draft.partOverrides ?? {}) as Array<[EnemyPartId, Partial<EnemyPartProfile>]>)
        for (const [field, changed] of Object.entries(values) as Array<[EnemyPartValue, EnemyPartProfile[EnemyPartValue]]>) {
            const gap = gaps.some(row => row.part === part && row.fields.includes(field));
            const definition = enemyPartControls().find(row => row.editor.control === (field === 'weakspot' || field === 'armored' ? 'type' : field));
            const baseline =
                definition && 'id' in definition
                    ? vanillaEnemyField(sourceEnemyId(prototype, draft.sourceVariant), definition.id, undefined, {
                          part,
                          otherParts: ENEMY_PART_IDS.filter(id => id !== part)
                      })
                    : undefined;
            rows.push({
                id: `part.${part}.${field}`,
                label: `${t(`enemy.part.${part}`)} · ${enemyPartFieldText(field)}`,
                group: 'parts',
                where: gap ? t('enemy.previewOnlyPath') : groupLabel('parts'),
                original:
                    partReferenceValue(draft, prototype, part, field) === undefined
                        ? (vanillaReadingText(baseline) ?? t('enemy.pendingCapture'))
                        : plainText(partReferenceValue(draft, prototype, part, field)),
                changed: plainText(changed),
                field: settings(partCell(part, field), part),
                reset: () => edit.resetPartField(part, field)
            });
        }
    for (const part of edit.removedParts())
        rows.push({
            id: 'removed.' + part,
            label: t(`enemy.part.${part}`),
            group: 'parts',
            where: groupLabel('parts'),
            original: t('enemy.removedParts.present'),
            changed: t('enemy.removedParts.gone'),
            field: {object: part, page: ENEMY_PAGE, field: 'removed.' + part},
            reset: () => edit.restorePart(part)
        });
    for (const slot of ENEMY_ACTION_SLOTS) {
        const action = draft.actions?.[slot];
        if (!action) continue;
        rows.push({
            id: 'action.' + slot,
            label: t('enemy.actions.slot.' + slot),
            group: 'action',
            where: groupLabel('action'),
            original: t('enemy.actions.original'),
            changed: enemyActionName(action),
            field: {object: null, page: ENEMY_PAGE, field: 'action.' + slot},
            reset: () => edit.clearAction(slot)
        });
    }
    for (const slot of ENEMY_SOUND_SLOTS) {
        const sound = draft.sounds?.[slot];
        if (!sound) continue;
        rows.push({
            id: 'sound.' + slot,
            label: t('enemy.sounds.slot.' + slot),
            group: 'sound',
            where: groupLabel('sound'),
            original: t('enemy.sounds.original'),
            changed: enemySoundIsCustom(sound) ? sound.name : String(sound.gameEvent),
            field: {object: null, page: ENEMY_PAGE, field: 'sound.' + slot},
            reset: () => edit.clearSound(slot)
        });
    }
    const behaviors = behaviorCount(draft.behaviors);
    if (behaviors)
        rows.push({
            id: 'behaviors',
            label: t('enemy.behaviorGraph'),
            group: 'behaviors',
            where: t('enemy.behaviorPage'),
            original: '0',
            changed: String(behaviors),
            field: {object: null, page: ENEMY_PAGE, field: 'behaviors'},
            reset: () => edit.clearBehaviors()
        });
    rows.push(...appearanceDifferences(edit));
    for (const [block, values] of Object.entries(draft.forgeFields ?? {}))
        for (const [path, value] of Object.entries(values)) {
            const baseline = vanillaEnemyField(sourceEnemyId(prototype, draft.sourceVariant), `enemy.${block}.${path}`);
            if (block === ENEMY_ANIM_HANDLE_BLOCK) {
                for (const entry of value as EnemyControllerOverride[]) {
                    const index = baseline?.variants?.findIndex(row => row.animationController === entry.animationController) ?? -1;
                    const original = baseline?.variants?.[index]?.value;
                    const label = path === 'WalkSpeed' ? t('enemy.cell.walk') : path === 'RunSpeed' ? t('enemy.cell.run') : forgeFieldLabel({block, path});
                    const target = settings(fieldId.forge(block, path, baseline?.variants?.length === 1 ? undefined : entry.animationController));
                    if (path === 'MeleeAttackBwd' && Array.isArray(entry.value) && Array.isArray(original)) {
                        const changed = entry.value,
                            originalTiming = original as number[];
                        changed.forEach((value, member) => {
                            if (value === original[member]) return;
                            rows.push({
                                id: `forge.${block}.${path}.${entry.animationController}.${member}`,
                                label: `${t('enemy.gaitShort', {index: index + 1})} ${label} ${t('enemy.forgeFields.pair.timing' + ENEMY_TIMING_MEMBERS[member])}`,
                                group: forgePanel(block, path),
                                where: groupLabel(forgePanel(block, path)),
                                original: plainText(original[member]),
                                changed: plainText(value),
                                field: target,
                                reset: () => {
                                    const next = changed.map((part, at) => (at === member ? originalTiming[at]! : part));
                                    edit.setForgeControllerField(
                                        path,
                                        entry.animationController,
                                        next.every((part, at) => part === originalTiming[at]) ? undefined : next
                                    );
                                }
                            });
                        });
                        continue;
                    }
                    rows.push({
                        id: `forge.${block}.${path}.${entry.animationController}`,
                        label: `${t('enemy.gaitShort', {index: index + 1})} ${label}`,
                        group: forgePanel(block, path),
                        where: groupLabel(forgePanel(block, path)),
                        original: plainText(original),
                        changed: plainText(entry.value),
                        field: target,
                        reset: () => edit.setForgeControllerField(path, entry.animationController, undefined)
                    });
                }
                continue;
            }
            const definition = enemyForgeField(block, path),
                color = definition?.type === 'color',
                format = (value: unknown) => (color && Array.isArray(value) ? colorText(value as number[], definition!.channel) : plainText(value));
            // 原版没有这一项时写出模组的默认值本身，而不是一句「默认」。
            const fallback = baseline?.status === 'no-vanilla' ? forgeDefaultOf(block, path) : undefined;
            const before = baseline?.value !== undefined ? baseline.value : fallback;
            const original =
                baseline?.value !== undefined
                    ? format(baseline.value)
                    : (vanillaReadingText(baseline, format) ??
                      (baseline?.variants
                          ?.map(row => format(row.value))
                          .filter((item, index, all) => all.indexOf(item) === index)
                          .join(' · ') ||
                          (fallback !== undefined
                              ? t('enemy.forgeDefaultValue', {value: format(fallback)})
                              : t(baseline?.status === 'no-vanilla' ? 'enemy.forgeDefault' : 'enemy.pendingCapture'))));
            rows.push({
                id: `forge.${block}.${path}`,
                label: forgeFieldLabel({block, path}),
                group: forgePanel(block, path),
                where: groupLabel(forgePanel(block, path)),
                original,
                changed: format(value),
                swatch: color && Array.isArray(value) ? colorHex(value as number[], definition!.channel) : undefined,
                originalSwatch: color && Array.isArray(before) ? colorHex(before as number[], definition!.channel) : undefined,
                field: settings(fieldId.forge(block, path)),
                reset: () => edit.setForgeField(block, path, undefined)
            });
        }
    return rows;
}
