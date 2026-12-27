// 敌人的部位：右栏选中一个部位时是它的全部数，「部位参数」宽弹窗里每个部位一张卡片。两处用同一组一项一行的控件：
// 框里是现在的值，对这个部位不起作用的数（普通部位的受伤倍率、不可破坏部位的耐久）灰着不让改，原版值还在等游戏采集的格
// 只读写明。有核心加肢体的敌人（克拉肯这类）是采集到的真实肢体：类型与倍率。
import type {ReactNode} from 'react';
import {Crosshair, Shield, Trash2, Undo2} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {NumberField} from '../../shared/ui/number-field.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {
    enemyField,
    enemyFieldEnabled,
    enemyFieldHelp,
    enemyFieldText,
    enemyNumberRule,
    enemyOptionText,
    enemyPartControls
} from '../../forge/enemy/enemy-fields.ts';
import {
    combatDefaults,
    combatValue,
    ENEMY_PART_IDS,
    partNativeDamageCap,
    partReferenceValue,
    partType,
    partValue,
    type EnemyPartId,
    type EnemyPartNumericValue,
    type EnemyPartType,
    type EnemyRemovablePart
} from '../../forge/enemy/enemy-editor-model.ts';
import {sourceEnemyId} from '../../forge/enemy/enemy-authoring-fields.ts';
import {nativeEnemyLimbs, nativeLimbValue, type NativeEnemyLimbType} from '../../forge/enemy/enemy-native-limbs.ts';
import {vanillaEnemyField, vanillaTerminalText, type VanillaFieldValue} from '../../forge/vanilla-values.ts';
import {fieldId, type EnemyEdit} from './enemy-editing.ts';
import {numberRefusal, numberText, partName, PendingValue, fieldHelp} from './enemy-field-rows.tsx';

const TYPE_FIELD = () => enemyField('enemy.forge.eec.Model.Limb.Limbs.LimbType');
export const partTypeText = (type: EnemyPartType) => enemyOptionText(TYPE_FIELD().editor.options!.find(option => option.value === type)!);
export const PART_TYPES = () => TYPE_FIELD().editor.options!.map(option => option.value as EnemyPartType);
const control = (key: string) => enemyPartControls().find(field => field.editor.control === key)!;
const partOriginal = (work: EnemyEdit, part: EnemyPartId, key: string) => {
    const definition = control(key);
    return 'id' in definition
        ? vanillaEnemyField(sourceEnemyId(work.currentPrototype(), work.draft.sourceVariant), definition.id, undefined, {
              part,
              otherParts: ENEMY_PART_IDS.filter(id => id !== part)
          })
        : undefined;
};
const NUMBER_FORMAT: Intl.NumberFormatOptions = {maximumFractionDigits: 4, useGrouping: false};
/** 只有 Forge 自己的默认、没有原版值的部位数。 */
const FORGE_ONLY: ReadonlySet<EnemyPartNumericValue> = new Set(['weight', 'maxDamage', 'armorMultiplier']);

/** 部位类型的图标：弱点是红色准星，护甲是蓝色盾，普通部位不画。 */
export function PartTypeIcon({type, className}: {type: EnemyPartType | undefined; className?: string}) {
    if (type === 'weakspot') return <Crosshair aria-hidden="true" data-part-type="weakspot" className={cn('size-3.5 shrink-0 text-danger-ink', className)} />;
    if (type === 'armored') return <Shield aria-hidden="true" data-part-type="armored" className={cn('size-3.5 shrink-0 text-info-ink', className)} />;
    return <span aria-hidden="true" className={cn('size-3.5 shrink-0', className)} />;
}

/** 一个部位现在的类型、可破坏与原版的样子。 */
export function partFacts(work: EnemyEdit, part: EnemyPartId) {
    const draft = work.draft,
        prototype = work.currentPrototype(),
        own = draft.partOverrides?.[part];
    const originalWeakspot = partReferenceValue(draft, prototype, part, 'weakspot'),
        originalArmored = partReferenceValue(draft, prototype, part, 'armored');
    const vanillaType =
        originalWeakspot === undefined || originalArmored === undefined ? undefined : partType({weakspot: originalWeakspot, armored: originalArmored});
    const originalBreakable = partReferenceValue(draft, prototype, part, 'breakable');
    const breakable = own?.breakable ?? originalBreakable ?? partValue(draft, prototype, part, 'breakable'),
        type = partType({
            weakspot: own?.weakspot ?? originalWeakspot ?? partValue(draft, prototype, part, 'weakspot'),
            armored: own?.armored ?? originalArmored ?? partValue(draft, prototype, part, 'armored')
        });
    return {
        type,
        vanillaType,
        breakable,
        originalBreakable,
        originalType: partOriginal(work, part, 'type'),
        breakableBaseline: partOriginal(work, part, 'breakable'),
        typeKnown: vanillaType !== undefined || own?.weakspot !== undefined || own?.armored !== undefined,
        breakKnown: originalBreakable !== undefined || own?.breakable !== undefined,
        edited: !!own
    };
}

/** 部位的一个数：现在的值、原版值、能不能改。 */
function partNumber(work: EnemyEdit, part: EnemyPartId, field: EnemyPartNumericValue) {
    const facts = partFacts(work, part),
        vanilla = partReferenceValue(work.draft, work.currentPrototype(), part, field),
        own = work.draft.partOverrides?.[part]?.[field];
    const nativeCap = field === 'maxDamage' ? partNativeDamageCap(work.draft, work.currentPrototype(), part) : undefined;
    const inheritedField =
        field === 'health'
            ? 'BodypartHealth'
            : field === 'armorMultiplier'
              ? 'ArmorDamageMulti'
              : field === 'damageMultiplier'
                ? facts.type === 'weakspot'
                    ? 'WeakspotDamageMulti'
                    : 'ArmorDamageMulti'
                : undefined;
    const current =
        inheritedField && Object.hasOwn(work.draft.values, 'balancing.Health.' + inheritedField)
            ? partValue(work.draft, work.currentPrototype(), part, field)
            : vanilla;
    return {
        value: own ?? nativeCap ?? current,
        vanilla,
        own,
        nativeCap,
        original: partOriginal(work, part, field),
        enabled: enemyFieldEnabled(control(field).editor, {breakable: facts.breakable, type: facts.type})
    };
}
const originalText = (field: EnemyPartNumericValue, vanilla: number | undefined, original?: VanillaFieldValue, native = false) =>
    vanilla === undefined
        ? (vanillaTerminalText(original) ?? t('enemy.pendingCapture'))
        : !native && FORGE_ONLY.has(field)
          ? t('enemy.forgeDefaultValue', {value: numberText(vanilla)})
          : numberText(vanilla);

/** 部位一个数的框；原版值未知时框是空的，留空就用原版。 */
function PartNumberControl({work, part, field}: {work: EnemyEdit; part: EnemyPartId; field: EnemyPartNumericValue}) {
    const definition = control(field),
        {value, enabled, nativeCap} = partNumber(work, part, field),
        rule = enemyNumberRule(definition);
    // 框不夹数：读取器不收的数（如部位耐久 ≤ 0）不写并说明，其余照写；清空回到原版。
    return (
        <span className="grid min-w-0">
            <NumberField
                inline
                value={value ?? null}
                validate={next => numberRefusal(rule, next, `${partName(part)} · ${enemyFieldText(definition)}`)}
                step={definition.step ?? 0.05}
                largeStep={1}
                format={NUMBER_FORMAT}
                disabled={!enabled}
                onValueChange={next => {
                    if (next === null) work.resetPartField(part, field);
                    else work.setPartNumber(part, field, next);
                }}
            />
            {nativeCap !== undefined && (
                <span data-native-damage-cap={nativeCap} className="text-ui-xs text-fg-3">
                    {t('enemy.nativeDamageCap', {value: numberText(nativeCap)})}
                </span>
            )}
        </span>
    );
}

/** 部位类型三选一。 */
function PartTypeControl({work, part, label}: {work: EnemyEdit; part: EnemyPartId; label: string}) {
    const {type, typeKnown, originalType} = partFacts(work, part);
    if (!typeKnown) return <PendingValue original={originalType} />;
    return (
        <ToggleGroup
            size="sm"
            variant="segmented"
            className="w-full"
            value={[type]}
            aria-label={label}
            onValueChange={value => {
                const next = value[0] as EnemyPartType | undefined;
                if (next && next !== type) work.applyPartType(part, next);
            }}
        >
            {TYPE_FIELD().editor.options!.map(option => (
                <ToggleGroupItem key={option.value} value={option.value} className="flex-1 gap-1">
                    <PartTypeIcon type={option.value as EnemyPartType} className={option.value === 'normal' ? 'hidden' : ''} />
                    {enemyOptionText(option)}
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    );
}

/** 部位数的顺序：类型、跟类型走的倍率、可破坏、跟可破坏走的耐久与护甲倍率，最后是单次伤害上限。 */
const PART_FIELDS = ['type', 'damageMultiplier', 'breakable', 'health', 'armorMultiplier', 'maxDamage'] as const;
type PartField = (typeof PART_FIELDS)[number];

/** 部位的一项：名字、改没改过与那一行。 */
interface PartFieldRow {
    key: PartField;
    label: string;
    edited: boolean;
    render: () => ReactNode;
}

export function partFieldRows(work: EnemyEdit, part: EnemyPartId): PartFieldRow[] {
    const facts = partFacts(work, part);
    return PART_FIELDS.map(key => {
        const definition = control(key),
            label = enemyFieldText(definition),
            help = enemyFieldHelp(definition) || undefined;
        if (key === 'type') {
            const changed = facts.typeKnown && facts.vanillaType !== undefined && facts.type !== facts.vanillaType;
            return {
                key,
                label,
                edited: changed,
                render: () => (
                    <div key={key} {...editorField(fieldId.partField(part, 'type'))} className="min-w-0 rounded-control">
                        <PropertyRow
                            label={label}
                            help={help}
                            width="stacked"
                            changed={changed}
                            original={changed ? partTypeText(facts.vanillaType!) : undefined}
                            restoreLabel={t('enemy.restoreField', {field: label})}
                            onRestore={() => {
                                if (facts.vanillaType) work.applyPartType(part, facts.vanillaType);
                            }}
                        >
                            <PartTypeControl work={work} part={part} label={label} />
                        </PropertyRow>
                    </div>
                )
            };
        }
        if (key === 'breakable') {
            const changed = facts.breakKnown && facts.originalBreakable !== undefined && facts.breakable !== facts.originalBreakable;
            return {
                key,
                label,
                edited: changed,
                render: () => (
                    <div key={key} {...editorField(fieldId.partField(part, 'breakable'))} className="min-w-0 rounded-control">
                        <PropertyRow
                            label={label}
                            help={help}
                            changed={changed}
                            original={changed ? t(facts.originalBreakable ? 'enemy.value.enabled' : 'enemy.value.disabled') : undefined}
                            restoreLabel={t('enemy.restoreField', {field: label})}
                            onRestore={() => work.resetPartField(part, 'breakable')}
                        >
                            {facts.breakKnown ? (
                                <Switch inline checked={facts.breakable} onCheckedChange={checked => work.setPartBreakable(part, checked)} />
                            ) : (
                                <PendingValue original={facts.breakableBaseline} />
                            )}
                        </PropertyRow>
                    </div>
                )
            };
        }
        const number = partNumber(work, part, key),
            {own, vanilla, original, nativeCap} = number,
            disabled = !number.enabled;
        return {
            key,
            label,
            edited: own !== undefined,
            render: () => (
                <div
                    key={key}
                    {...editorField(fieldId.partField(part, key))}
                    data-part-field={key}
                    className={cn('min-w-0 rounded-control', work.ui.invalid.has(`part.${part}.${key}`) && 'outline-1 outline-solid outline-danger')}
                >
                    <PropertyRow
                        label={label}
                        help={fieldHelp(
                            [
                                help,
                                nativeCap !== undefined ? t('enemy.nativeDamageCapHelp') : '',
                                vanilla === undefined ? (vanillaTerminalText(original) ?? t('enemy.unknownVanillaHelp')) : '',
                                disabled ? t(key === 'health' ? 'enemy.partDisabled.health' : 'enemy.partDisabled.multiplier') : ''
                            ],
                            [{label: '', original}]
                        )}
                        changed={own !== undefined}
                        original={own !== undefined ? originalText(key, vanilla, original, nativeCap !== undefined) : undefined}
                        restoreLabel={t('enemy.restoreField', {field: label})}
                        onRestore={() => work.resetPartField(part, key)}
                    >
                        <PartNumberControl work={work} part={part} field={key} />
                    </PropertyRow>
                </div>
            )
        };
    });
}

/** 整只共用的背面受伤倍率。 */
export function CombatRow({work}: {work: EnemyEdit}) {
    const prototype = work.currentPrototype(),
        field = 'backDamageMultiplier' as const,
        definition = enemyField('enemy.forge.enemyCombat.BackDamageMultiplier'),
        label = enemyFieldText(definition);
    const value = combatValue(work.draft, prototype, field),
        vanilla = combatDefaults(prototype, sourceEnemyId(prototype, work.draft.sourceVariant))[field];
    const changed = work.draft.combatOverrides?.[field] !== undefined;
    return (
        <div {...editorField(fieldId.combat(field))} data-combat-profile="" className="min-w-0 rounded-control">
            <PropertyRow
                label={label}
                help={t('enemy.combatProfileHelp')}
                changed={changed}
                original={changed ? numberText(vanilla) : undefined}
                restoreLabel={t('enemy.restoreField', {field: label})}
                onRestore={() => work.resetCombatField(field)}
            >
                <NumberField
                    inline
                    value={value}
                    validate={next => numberRefusal(enemyNumberRule(definition), next, label)}
                    step={definition.editor.step}
                    format={NUMBER_FORMAT}
                    onValueChange={next => {
                        if (next !== null) work.applyCombatEdit(field, next);
                    }}
                />
            </PropertyRow>
        </div>
    );
}

export const limbPartType = (value: NativeEnemyLimbType): EnemyPartType => (value === 'armor' ? 'armored' : value);
export const partLimbType = (value: EnemyPartType): NativeEnemyLimbType => (value === 'armored' ? 'armor' : value);

/** 一块采集到的真实肢体的两项：类型与倍率（右栏和「部位参数」共用）。 */
export function limbFieldRows(work: EnemyEdit, id: number): {key: 'type' | 'multiplier'; label: string; edited: boolean; render: () => ReactNode}[] {
    const limb = nativeEnemyLimbs(work.draft, work.currentPrototype()).find(row => row.id === id);
    if (!limb) return [];
    const {type, multiplier} = nativeLimbValue(work.draft, limb),
        own = work.draft.nativeLimbOverrides?.[String(id)];
    const typeLabel = t('enemy.nativeLimb.type'),
        multiplierLabel = t('enemy.nativeLimb.multiplier');
    return [
        {
            key: 'type',
            label: typeLabel,
            edited: own?.type !== undefined,
            render: () => (
                <PropertyRow key="type" {...editorField('native-limb.' + id + '.type')} label={typeLabel}>
                    <SelectField
                        inline
                        label={typeLabel}
                        value={type}
                        items={(['normal', 'weakspot', 'armor'] as const).map(value => ({
                            value,
                            label: partTypeText(limbPartType(value)),
                            icon: <PartTypeIcon type={limbPartType(value)} />
                        }))}
                        onValueChange={value => work.applyNativeLimb(id, 'type', value as NativeEnemyLimbType)}
                    />
                </PropertyRow>
            )
        },
        {
            key: 'multiplier',
            label: multiplierLabel,
            edited: own?.multiplier !== undefined,
            render: () => (
                <PropertyRow
                    key="multiplier"
                    {...editorField('native-limb.' + id + '.multiplier')}
                    label={multiplierLabel}
                    help={type === 'normal' ? t('enemy.nativeLimb.multiplierDisabled') : undefined}
                >
                    <NumberField
                        inline
                        value={multiplier ?? null}
                        min={0}
                        disabled={type === 'normal'}
                        format={NUMBER_FORMAT}
                        validate={value => (Number.isFinite(Math.fround(value)) ? undefined : t('enemy.nativeLimb.invalidMultiplier'))}
                        onValueChange={value => work.applyNativeLimb(id, 'multiplier', value ?? undefined)}
                    />
                </PropertyRow>
            )
        }
    ];
}

// ---- 底部栏「部位」表 ----

const TABLE_NUMBERS = ['damageMultiplier', 'health', 'armorMultiplier', 'maxDamage'] as const;
/** 部位表：一行一个部位，类型、倍率、可破坏、耐久、护甲倍率与单次上限直接在格子里改，和检查器是同一个字段。点部位名选中它。
 *  采集到肢体编号的敌人按肢体列（类型与倍率）。 */
export function PartsTable({work}: {work: EnemyEdit}) {
    const selected = work.context.selection.at(-1) ?? null,
        limbs = work.limbs();
    const head = 'px-2 py-1 text-left text-label font-medium text-fg-3';
    if (limbs.length)
        return (
            <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3" data-enemy-parts-table="limbs">
                {limbs.map(limb => {
                    const id = 'limb:' + limb.id;
                    return (
                        <div
                            key={limb.id}
                            className={cn(
                                'grid min-w-0 gap-0.5 rounded-control border border-line p-2',
                                selected === id && 'border-accent-line bg-accent-soft/40'
                            )}
                        >
                            <button
                                type="button"
                                className="justify-self-start text-ui font-medium text-fg-1 hover:text-accent-ink"
                                onClick={() => work.selectObject(id)}
                            >
                                {t('enemy.nativeLimb.name', {number: limb.id})}
                            </button>
                            {limbFieldRows(work, limb.id).map(row => (
                                <div key={row.key}>{row.render()}</div>
                            ))}
                        </div>
                    );
                })}
            </div>
        );
    const labels = Object.fromEntries(PART_FIELDS.map(key => [key, enemyFieldText(control(key))]));
    return (
        <div className="min-w-0 overflow-x-auto" data-enemy-parts-table="parts">
            <table className="w-full min-w-[760px] border-collapse text-ui">
                <thead>
                    <tr className="border-b border-line">
                        <th className={head}>{t('enemy.selectedPart')}</th>
                        <th className={head}>{labels.type}</th>
                        <th className={head}>{labels.damageMultiplier}</th>
                        <th className={head}>{labels.breakable}</th>
                        {TABLE_NUMBERS.slice(1).map(key => (
                            <th key={key} className={head}>
                                {labels[key]}
                            </th>
                        ))}
                        <th className={head} />
                    </tr>
                </thead>
                <tbody>
                    {work.partIds().map(part => {
                        if (work.isRemoved(part))
                            return (
                                <tr
                                    key={part}
                                    data-part-row={part}
                                    data-part-removed=""
                                    className={cn('border-b border-line/60', selected === part && 'bg-accent-soft/40')}
                                >
                                    <td className="px-2 py-1">
                                        <button
                                            type="button"
                                            className="font-medium text-fg-3 line-through hover:text-accent-ink"
                                            onClick={() => work.selectObject(part)}
                                        >
                                            {partName(part)}
                                        </button>
                                    </td>
                                    <td colSpan={TABLE_NUMBERS.length + 2} className="px-2 py-1" />
                                    <td className="w-10 px-2 py-1">
                                        <IconButton
                                            variant="ghost"
                                            size="icon-xs"
                                            label={t('enemy.removedParts.restore') + ' · ' + partName(part)}
                                            icon={<Undo2 />}
                                            data-action="restore-part"
                                            onClick={() => {
                                                work.restorePart(part as EnemyRemovablePart);
                                                work.context.seal();
                                            }}
                                        />
                                    </td>
                                </tr>
                            );
                        const facts = partFacts(work, part);
                        return (
                            <tr key={part} data-part-row={part} className={cn('border-b border-line/60', selected === part && 'bg-accent-soft/40')}>
                                <td className="px-2 py-1">
                                    <button
                                        type="button"
                                        className="flex items-center gap-1.5 font-medium text-fg-1 hover:text-accent-ink"
                                        onClick={() => work.selectObject(part)}
                                    >
                                        <PartTypeIcon type={facts.typeKnown ? facts.type : undefined} />
                                        {partName(part)}
                                    </button>
                                </td>
                                <td className="w-60 px-2 py-1">
                                    <PartTypeControl work={work} part={part} label={`${partName(part)} · ${labels.type}`} />
                                </td>
                                <td className="w-28 px-2 py-1">
                                    <PartNumberControl work={work} part={part} field="damageMultiplier" />
                                </td>
                                <td className="px-2 py-1">
                                    {facts.breakKnown ? (
                                        <Switch
                                            checked={facts.breakable}
                                            aria-label={`${partName(part)} · ${labels.breakable}`}
                                            onCheckedChange={checked => work.setPartBreakable(part, checked)}
                                        />
                                    ) : (
                                        <span className="text-fg-4">—</span>
                                    )}
                                </td>
                                {TABLE_NUMBERS.slice(1).map(key => (
                                    <td key={key} className="w-28 px-2 py-1">
                                        <PartNumberControl work={work} part={part} field={key} />
                                    </td>
                                ))}
                                <td className="w-10 px-2 py-1">
                                    {work.removable(part) && (
                                        <IconButton
                                            variant="destructive-ghost"
                                            size="icon-xs"
                                            label={t('enemy.removedParts.remove') + ' · ' + partName(part)}
                                            icon={<Trash2 />}
                                            data-action="remove-part"
                                            onClick={() => {
                                                work.removePart(part as EnemyRemovablePart);
                                                work.context.seal();
                                            }}
                                        />
                                    )}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
