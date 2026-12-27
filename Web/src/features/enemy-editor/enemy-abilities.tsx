// 攻击方式：原生 AI_Abilities 按顺序排的列表，每条是一种攻击形式（挥击、触手、射弹……）。
// 「加攻击」的选择框按攻击形式分类，同一个预制件只出一张卡；检查器里选中一条时：启用、冷却、用作直接改，
// 原版有使用条件时条件是一排可点的标签；这种攻击自己的参数接在后面。攻击列表是底部栏「攻击」页。
import {getEnemyBirthReference} from '../../forge/enemy/enemy-birth-cap.ts';
import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {BellRing, Check, Crosshair, DoorOpen, Egg, HeartPulse, Plus, Radar, RotateCcw, Shield, Swords, TriangleAlert, Users, Zap} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {AddPicker} from '../../shared/ui/add-picker.tsx';
import {IconButton} from '../../shared/ui/button.tsx';
import {NumberField} from '../../shared/ui/number-field.tsx';
import {PanelBody, PanelSection} from '../../shared/ui/panel-section.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {SortableList} from '../../shared/ui/sortable-list.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {notify, showUndoToast} from '../../shared/ui/toast.tsx';
import {toneInk, toneSoft} from '../../shared/visual/tone.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {
    automaticEnemySpawnSpace,
    createDraft,
    draftValue,
    isEdited,
    prototypeById,
    type EnemyDraft,
    type ProfilePrototype
} from '../../forge/enemy/enemy-editor-model.ts';
import {ABILITIES_ID, agentAbilityName, enemyReference, sourceEnemyId, sourceUsesAbility} from '../../forge/enemy/enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from '../../forge/enemy/enemy-authoring-reference.ts';
import {
    ATTACK_FORM_VALUES,
    attackCardOf,
    attackForm,
    attackSlotValues,
    attackSlotVanilla,
    attackStartingRow,
    type EnemyAttackSectionRef
} from '../../forge/enemy/enemy-attack-forms.ts';
import type {EnemyNumberRule} from '../../forge/enemy/enemy-fields.ts';
import {abilitySlotLabel, enemyBlockName, prototypeName} from './enemy-choice-labels.ts';
import {forgeFieldLabel, parameterLabel} from './enemy-difference.tsx';
import {abilitySelectionIds, ENEMY_DIALOGS, fieldId, type EnemyEdit} from './enemy-editing.ts';
import {acceptNumber, numberText} from './enemy-field-rows.tsx';
import {layoutFields, PAGE_LAYOUT} from './enemy-page-layout.ts';
import {entryRows, forgeFieldByKey, SectionView} from './enemy-sections.tsx';
import {
    abilityConditionOptions,
    attackFormHelp,
    attackFormLabel,
    attackName,
    attackPickedRow,
    attackPickerCategories,
    attackPickerItems,
    FORM_LOOK,
    toggleAbilityCondition,
    type AttackFace
} from './enemy-ability-options.ts';
import {
    compareEnemySpawnSpace,
    enemySpawningAbilityKind,
    krakenSpawnDefault,
    vanillaSpawnEnemies,
    vanillaSpawnGroups,
    type EnemySpawnChoice,
    type EnemySpawningAttack
} from '../../forge/enemy/enemy-spawning.ts';
import type {SpawnRequirements} from '../../forge/spawn-space.ts';
import {jsonEqual} from '../../forge/json.ts';

/** 一种能力槽的图标与颜色：近战红、远程与警报黄、防御与侦测蓝、治疗与刷小怪绿、强化同伴紫。只在不知道是哪种攻击形式时用。 */
const SLOT_ICONS: Record<string, {icon: typeof Swords; tone: string; soft: string}> = {
    Melee: {icon: Swords, tone: 'text-danger-ink', soft: 'bg-danger-soft'},
    Ranged: {icon: Crosshair, tone: 'text-warn', soft: 'bg-warn-soft'},
    Alarm: {icon: BellRing, tone: 'text-warn', soft: 'bg-warn-soft'},
    Defensive: {icon: Shield, tone: 'text-info-ink', soft: 'bg-info-soft'},
    Detection: {icon: Radar, tone: 'text-info-ink', soft: 'bg-info-soft'},
    Healing: {icon: HeartPulse, tone: 'text-ok-ink', soft: 'bg-ok-soft'},
    SpawnChildren: {icon: Egg, tone: 'text-ok-ink', soft: 'bg-ok-soft'},
    GroupEnhance: {icon: Users, tone: 'text-accent-ink', soft: 'bg-accent-soft'},
    DoorBreaker: {icon: DoorOpen, tone: 'text-fg-2', soft: 'bg-hover'}
};
const slotOf = (type: number) => SLOT_ICONS[agentAbilityName(type) ?? ''] ?? {icon: Zap, tone: 'text-fg-3', soft: 'bg-hover'};
/** 一条攻击的图标：给了预制件就按攻击形式，否则按槽位。 */
function lookOf(type: number, prefab?: string) {
    const form = prefab ? attackForm(prefab) : undefined;
    if (form) {
        const look = FORM_LOOK[form];
        return {icon: look.icon, tone: toneInk[look.tone], soft: toneSoft[look.tone]};
    }
    const slot = slotOf(type);
    return {icon: slot.icon, tone: slot.tone, soft: slot.soft};
}
export function AbilityIcon({type, prefab, className}: {type: number; prefab?: string; className?: string}) {
    const look = lookOf(type, prefab),
        Icon = look.icon;
    return <Icon aria-hidden="true" className={cn('size-4 shrink-0', look.tone, className)} />;
}
/** 卡片首的圆形章：这种攻击形式的底色与图标。 */
function FormBadge({ability}: {ability: Pick<NativeEnemyAbility, 'AbilityType' | 'AbilityPrefab'>}) {
    return (
        <span
            aria-hidden="true"
            className={cn('flex size-7 shrink-0 items-center justify-center rounded-full', lookOf(ability.AbilityType, ability.AbilityPrefab).soft)}
        >
            <AbilityIcon type={ability.AbilityType} prefab={ability.AbilityPrefab} />
        </span>
    );
}

const conditionName = (value: number) => {
    const native = enemyReference().enums.AbilityCondition.find(row => row.value === value)?.name;
    return native ? t('enemy.abilityCondition.' + native) : t('enemy.abilityConditionOther', {value});
};
const conditionsText = (values: readonly number[] | undefined) => (values ?? []).map(conditionName).join(t('enemy.listSeparator'));
/** 冷却只要是有限的数：负数游戏照样读（等于没有冷却），改成负数时用通知提醒一下。 */
const COOLDOWN_RULE: EnemyNumberRule = {integer: false};
const sameAbility = (a: Pick<NativeEnemyAbility, 'AbilityType' | 'AbilityPrefab'>, b: Pick<NativeEnemyAbility, 'AbilityType' | 'AbilityPrefab'>) =>
    a.AbilityType === b.AbilityType && a.AbilityPrefab === b.AbilityPrefab;

export function draftAbilities(draft: EnemyDraft, prototype: ProfilePrototype): readonly NativeEnemyAbility[] {
    const parameter = prototype.parameters.find(row => row.id === ABILITIES_ID);
    const value = parameter ? draftValue(draft, parameter) : [];
    return Array.isArray(value) ? (value as unknown as NativeEnemyAbility[]) : [];
}
/** 改一条攻击的几项（启用、冷却、槽位、条件）：条件清空时整项去掉。 */
function changeAbility(work: EnemyEdit, index: number, patch: Partial<NativeEnemyAbility>) {
    const rows = draftAbilities(work.draft, work.currentPrototype());
    work.applyNativeEdit(
        ABILITIES_ID,
        rows.map((row, i) => {
            if (i !== index) return row;
            const next = {...row, ...patch};
            if (patch.AbilityConditions && !patch.AbilityConditions.length) delete next.AbilityConditions;
            return next;
        }) as unknown as JsonValue
    );
}
/** 这一条在原版里的样子：同一位置原版也是同一个预制件时才算它的原版（改了槽位仍然算）。 */
function abilityOriginal(work: EnemyEdit, index: number): NativeEnemyAbility | undefined {
    const rows = draftAbilities(work.draft, work.currentPrototype()),
        current = rows[index];
    const originals = (work.draft.baseValues[ABILITIES_ID] ?? work.parameter(ABILITIES_ID)?.value ?? []) as unknown as NativeEnemyAbility[];
    return current && originals[index] && originals[index]!.AbilityPrefab === current.AbilityPrefab ? originals[index] : undefined;
}
/** 一条攻击的名字：攻击形式的玩家叫法。 */
export function abilityName(_work: EnemyEdit, ability: NativeEnemyAbility): string {
    return attackName(ability);
}
const ownEnemy = (work: EnemyEdit) => sourceEnemyId(work.currentPrototype(), work.draft.sourceVariant);

/** 一条攻击的一项。 */
interface AbilityFieldRow {
    id: string;
    label: string;
    edited: boolean;
    render: () => ReactNode;
}
const sectionOf = (ref: EnemyAttackSectionRef) => PAGE_LAYOUT[ref.group]?.find(section => section.id === ref.id);
/** 一条攻击能改的各项：启用、冷却、槽位、生出什么，以及这种攻击自己的参数（生崽、雾球、扑抓）。 */
function abilityFieldRows(work: EnemyEdit, index: number): AbilityFieldRow[] {
    const current = draftAbilities(work.draft, work.currentPrototype())[index];
    if (!current) return [];
    const original = abilityOriginal(work, index),
        change = (patch: Partial<NativeEnemyAbility>) => changeAbility(work, index, patch);
    const enabledLabel = t('enemy.abilityEnabled'),
        cooldownLabel = t('enemy.abilityCooldown'),
        slotLabel = t('enemy.attackSlot');
    const rows: AbilityFieldRow[] = [
        {
            id: 'enabled',
            label: enabledLabel,
            edited: !!original && original.Enabled !== current.Enabled,
            render: () => (
                <PropertyRow
                    key="enabled"
                    label={enabledLabel}
                    changed={!!original && original.Enabled !== current.Enabled}
                    original={original ? t(original.Enabled ? 'enemy.abilityOn' : 'enemy.abilityOff') : undefined}
                    onRestore={() => original && change({Enabled: original.Enabled})}
                    restoreLabel={t('enemy.restoreField', {field: enabledLabel})}
                >
                    <Switch inline checked={current.Enabled} onCheckedChange={checked => change({Enabled: checked})} />
                </PropertyRow>
            )
        },
        {
            id: 'cooldown',
            label: cooldownLabel,
            edited: !!original && original.Cooldown !== current.Cooldown,
            render: () => (
                <PropertyRow
                    key="cooldown"
                    label={cooldownLabel}
                    help={t('enemy.abilityCooldownHelp')}
                    changed={!!original && original.Cooldown !== current.Cooldown}
                    original={original ? numberText(original.Cooldown) : undefined}
                    onRestore={() => original && change({Cooldown: original.Cooldown})}
                    restoreLabel={t('enemy.restoreField', {field: cooldownLabel})}
                >
                    <NumberField
                        inline
                        value={current.Cooldown}
                        step={0.1}
                        largeStep={1}
                        format={{maximumFractionDigits: 3, useGrouping: false}}
                        onValueChange={next => {
                            if (next === null || !acceptNumber(COOLDOWN_RULE, next, cooldownLabel)) return;
                            if (next < 0) notify(t('enemy.abilityCooldownNegative'), {type: 'warning', id: 'enemy-cooldown-negative'});
                            change({Cooldown: next});
                        }}
                    />
                </PropertyRow>
            )
        },
        {
            id: 'slot',
            label: slotLabel,
            edited: !!original && original.AbilityType !== current.AbilityType,
            render: () => (
                <PropertyRow
                    key="slot"
                    label={slotLabel}
                    help={t('enemy.attackSlotHelp')}
                    changed={!!original && original.AbilityType !== current.AbilityType}
                    original={original ? abilitySlotLabel(original.AbilityType) : undefined}
                    onRestore={() => original && change({AbilityType: original.AbilityType})}
                    restoreLabel={t('enemy.restoreField', {field: slotLabel})}
                >
                    <SelectField
                        inline
                        id={`enemy-attack-slot-${index}`}
                        label={slotLabel}
                        value={String(current.AbilityType)}
                        items={attackSlotValues().map(slot => ({
                            value: String(slot),
                            label: attackSlotVanilla(current.AbilityPrefab, slot)
                                ? abilitySlotLabel(slot)
                                : abilitySlotLabel(slot) + ' · ' + t('enemy.attackPick.needsTest')
                        }))}
                        onValueChange={next => change({AbilityType: Number(next)})}
                    />
                </PropertyRow>
            )
        }
    ];
    if (enemySpawningAbilityKind(current))
        rows.push({
            id: 'spawning',
            label: t('enemy.spawning.source'),
            edited: !!work.draft.spawningAttacks?.some(row => row.abilityIndex === index),
            render: () => <SpawningAttackSettings key="spawning" work={work} ability={current} abilityIndex={index} />
        });
    for (const section of abilityOwnSections(current, 'attack'))
        for (const entry of section.entries) {
            const row = entryRows(work, entry);
            if (row == null) continue;
            const keys = layoutFields(entry),
                label = typeof entry === 'string' ? entryLabel(work, entry) : t('enemy.' + entry.label);
            rows.push({
                id: keys.join(' '),
                label,
                edited: keys.some(key => {
                    const field = forgeFieldByKey(key);
                    return !!field && work.draft.forgeFields?.[field.block]?.[field.path] !== undefined;
                }),
                render: () => row
            });
        }
    return rows;
}
const entryLabel = (work: EnemyEdit, key: string) => {
    const field = forgeFieldByKey(key);
    if (field) return forgeFieldLabel(field);
    const parameter = work.parameter(key);
    return parameter ? parameterLabel(parameter) : key;
};
/** 这条攻击自己的参数节（生崽、雾球、扑抓；侦测是触须与尖叫，在感知页的排法里）。`group` 限定取哪一页的。 */
function abilityOwnSections(ability: Pick<NativeEnemyAbility, 'AbilityPrefab'>, group: EnemyAttackSectionRef['group']) {
    const form = attackForm(ability.AbilityPrefab);
    return form ? ATTACK_FORM_VALUES[form].own.filter(ref => ref.group === group).flatMap(ref => sectionOf(ref) ?? []) : [];
}

/** 检查器：选中的那一条攻击。 */
export function AbilityInspector({work}: {work: EnemyEdit}) {
    const rows = draftAbilities(work.draft, work.currentPrototype()),
        index = abilitySelectionIds(rows).indexOf(work.context.selection.at(-1) ?? '');
    if (index < 0) return null;
    return <AbilitySettings work={work} index={index} />;
}

// ---- 原版敌人的名字与缩略图 ----

/** 原版敌人（数据块编号）的名字与缩略图：同一原型的几个版本共用一张脸。 */
function enemyFaces(work: EnemyEdit): (enemyId: string) => AttackFace {
    const profile = work.sources.profile,
        library = work.sources.visualLibrary,
        faces = new Map<string, AttackFace>();
    for (const enemy of enemyReference().enemies) {
        const prototype = profile.prototypes.find(row => row.variants.some(variant => variant.enemyIdText === enemy.id)) ?? null;
        const thumb = prototype ? library.entries.find(entry => entry.actorId === prototype.rig.actorId)?.thumbnail : undefined;
        faces.set(enemy.id, {name: prototype ? prototypeName(prototype) : enemyBlockName(enemy.id, profile), thumb: thumb ? '/' + thumb : null});
    }
    return id => faces.get(id) ?? {name: enemyBlockName(id, profile), thumb: null};
}

// ---- 攻击列表（「攻击」分组页） ----

/** 攻击方式：一行一张小卡，拖动换序，行尾删除；「＋」打开「加攻击」选择框（和「组成」里的「＋」同一个）。 */
export function AbilitiesSection({work}: {work: EnemyEdit}) {
    const parameter = work.parameter(ABILITIES_ID);
    const [flash, setFlash] = useState<number | null>(null);
    const setAdding = (open: boolean) => work.ui.openDialog(open ? ENEMY_DIALOGS.addAttack : null);
    const list = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (flash === null) return;
        list.current?.querySelector(`[data-ability="${flash}"]`)?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
        const timer = window.setTimeout(() => setFlash(null), 1600);
        return () => window.clearTimeout(timer);
    }, [flash]);
    if (!parameter) return null;
    const label = parameterLabel(parameter),
        source = ownEnemy(work);
    const rows = (Array.isArray(draftValue(work.draft, parameter)) ? draftValue(work.draft, parameter) : []) as unknown as NativeEnemyAbility[];
    const originals = (work.draft.baseValues[ABILITIES_ID] ?? parameter.value ?? []) as unknown as NativeEnemyAbility[];
    const commit = (next: NativeEnemyAbility[]) => work.applyNativeEdit(ABILITIES_ID, next as unknown as JsonValue);
    const change = (index: number, patch: Partial<NativeEnemyAbility>) =>
        commit(
            rows.map((row, at) => {
                if (at !== index) return row;
                const next = {...row, ...patch};
                if (patch.AbilityConditions && !patch.AbilityConditions.length) delete next.AbilityConditions;
                return next;
            })
        );
    // 同一种能力出现两次时以出现次数区分；结构变更不能用旧序号暗中选到另一项。
    const ids = abilitySelectionIds(rows);
    const edited = isEdited(work.draft, ABILITIES_ID);
    const remove = (index: number) => {
        const removed = rows[index]!,
            undo = commit(rows.filter((_, at) => at !== index));
        if (!undo) return;
        showUndoToast({
            message: t('enemy.abilityRemoved', {name: attackName(removed)}),
            undoLabel: t('common.action.undo'),
            onUndo: () => {
                if (work.reinsertAbility(index, removed, undo)) setFlash(index);
            }
        });
    };
    return (
        <PanelSection
            title={label}
            count={rows.length}
            {...editorField(fieldId.parameter(ABILITIES_ID))}
            data-ability-list=""
            actions={
                <>
                    {edited && (
                        <IconButton
                            variant="destructive-ghost"
                            size="icon-xs"
                            label={t('enemy.restoreField', {field: label})}
                            icon={<RotateCcw />}
                            onClick={() => work.resetParameter(ABILITIES_ID)}
                        />
                    )}
                    <IconButton size="icon-xs" label={t('enemy.abilityAdd')} icon={<Plus />} data-action="ability-add" onClick={() => setAdding(true)} />
                </>
            }
        >
            <div ref={list} className="min-w-0">
                <SortableList
                    items={rows.map((row, index) => ({row, index}))}
                    getId={item => ids[item.index]!}
                    itemLabel={item => attackName(item.row)}
                    label={label}
                    empty={
                        <button
                            type="button"
                            onClick={() => setAdding(true)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-control border border-dashed border-line-strong bg-transparent py-3 text-ui-sm text-fg-3 hover:bg-hover hover:text-fg-1"
                        >
                            <Plus aria-hidden="true" className="size-4" />
                            {t('enemy.abilityEmptyAdd')}
                        </button>
                    }
                    onReorder={next => {
                        // 拖完后亮一下挪得最远的那一行（就是被拖的那张卡）。
                        const moved = next.reduce((best, item, at) => (Math.abs(item.index - at) > Math.abs(next[best]!.index - best) ? at : best), 0);
                        commit(next.map(item => item.row));
                        setFlash(moved);
                    }}
                    onRemove={item => remove(item.index)}
                    renderItem={({row, index}) => {
                        const vanilla = originals[index] && sameAbility(originals[index]!, row) ? originals[index] : undefined;
                        const cooldownChanged = vanilla !== undefined && vanilla.Cooldown !== row.Cooldown,
                            conditions = conditionsText(row.AbilityConditions),
                            form = attackForm(row.AbilityPrefab);
                        return (
                            <div
                                data-ability={index}
                                data-flash={flash === index ? '' : undefined}
                                className={cn(
                                    'flex min-w-0 items-center gap-1.5 rounded-control py-0.5 transition-colors duration-700',
                                    (flash === index || work.context.selection.includes(ids[index]!)) && 'bg-accent-soft',
                                    !row.Enabled && 'opacity-60'
                                )}
                            >
                                <FormBadge ability={row} />
                                <button
                                    type="button"
                                    onClick={() => work.selectObject(ids[index]!)}
                                    aria-pressed={work.context.selection.includes(ids[index]!)}
                                    title={t('enemy.abilityEdit', {name: attackName(row)})}
                                    className="grid min-w-0 flex-1 gap-0 rounded-control border-0 bg-transparent px-0.5 text-left outline-none aria-pressed:text-accent-ink hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                                >
                                    <span className={cn('flex min-w-0 items-center gap-1 text-ui', !row.Enabled && 'line-through decoration-fg-4')}>
                                        <span className="min-w-0 truncate font-medium">{attackName(row)}</span>
                                        <AbilityUnverifiedMarker source={source} ability={row} />
                                    </span>
                                    <span className="flex min-w-0 items-center gap-1 text-label text-fg-3 tabular-nums" data-ability-cooldown={row.Cooldown}>
                                        {form && <span className="min-w-0 shrink truncate">{attackFormLabel(form)} ·</span>}
                                        <span className={cn('shrink-0', cooldownChanged && 'font-semibold text-accent-ink')}>
                                            {t('enemy.abilityCooldownShort', {value: numberText(row.Cooldown)})}
                                        </span>
                                        {cooldownChanged && <span className="shrink-0 text-fg-4 line-through">{numberText(vanilla!.Cooldown)}</span>}
                                        {conditions && (
                                            <span className="min-w-0 truncate" title={conditions}>
                                                · {conditions}
                                            </span>
                                        )}
                                    </span>
                                </button>
                                <Switch
                                    size="sm"
                                    checked={row.Enabled}
                                    aria-label={`${attackName(row)} ${t('enemy.abilityEnabled')}`}
                                    onCheckedChange={checked => change(index, {Enabled: checked})}
                                />
                            </div>
                        );
                    }}
                />
            </div>
        </PanelSection>
    );
}

// ---- 加攻击 ----

/** 「加攻击」弹窗：「组成」的「＋」、右键菜单与攻击列表的「＋」都开它；一张卡一种攻击，点一张加一条并选中新的那一条。 */
export function AbilityAddDialog({work}: {work: EnemyEdit}) {
    const open = work.ui.dialog?.id === ENEMY_DIALOGS.addAttack,
        language = useLanguage();
    const parameter = work.parameter(ABILITIES_ID);
    const ownId = ownEnemy(work),
        rows = draftAbilities(work.draft, work.currentPrototype());
    const categories = useMemo(() => attackPickerCategories(), [language]); // eslint-disable-line react-hooks/exhaustive-deps
    const items = useMemo(() => attackPickerItems({ownId, current: rows, face: enemyFaces(work)}), [ownId, rows, work.sources, language]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!parameter) return null;
    const add = (item: {id: string}) => {
        const row = attackPickedRow(item.id, ownId);
        if (!row) return false;
        const next = [...rows, row];
        work.applyNativeEdit(ABILITIES_ID, next as unknown as JsonValue);
        work.context.seal();
        work.selectObject(abilitySelectionIds(next)[next.length - 1]!);
        return true;
    };
    return (
        <AddPicker
            open={open}
            onOpenChange={next => work.ui.openDialog(next ? ENEMY_DIALOGS.addAttack : null)}
            title={t('enemy.attackPick.title')}
            categories={categories}
            items={items}
            onAdd={add}
            memoryKey="enemy-attack"
            searchPlaceholder={t('enemy.attackPick.search')}
        />
    );
}

// ---- 检查器里的一条攻击与使用条件 ----

const conditionListText = (values: readonly number[] | undefined) => (values?.length ? conditionsText(values) : t('enemy.abilityCondition.None'));
const conditionsChanged = (original: NativeEnemyAbility | undefined, ability: NativeEnemyAbility) =>
    !!original && !jsonEqual(original.AbilityConditions ?? [], ability.AbilityConditions ?? []);
/** 使用条件这一行：相对原版的改动、原版条件与恢复入口。 */
function ConditionRow({
    work,
    index,
    ability,
    label = t('enemy.abilityConditions'),
    help = true,
    width,
    children
}: {
    work: EnemyEdit;
    index: number;
    ability: NativeEnemyAbility;
    label?: string;
    help?: boolean;
    width?: 'default' | 'wide' | 'stacked';
    children: ReactNode;
}) {
    const original = abilityOriginal(work, index);
    return (
        <PropertyRow
            label={label}
            help={help ? t('enemy.abilityConditionsHelp') : undefined}
            width={width}
            changed={conditionsChanged(original, ability)}
            original={original ? conditionListText(original.AbilityConditions) : undefined}
            onRestore={() => original && changeAbility(work, index, {AbilityConditions: [...(original.AbilityConditions ?? [])]})}
            restoreLabel={t('enemy.restoreField', {field: t('enemy.abilityConditions')})}
        >
            {children}
        </PropertyRow>
    );
}
/** 全部可选条件：点一下开关一项；首领条件可新增，已有的其他条件也显示并保留。 */
function ConditionToggles({work, index, ability}: {work: EnemyEdit; index: number; ability: NativeEnemyAbility}) {
    return (
        <div role="group" aria-label={t('enemy.abilityConditions')} className="flex min-w-0 flex-wrap gap-1.5" data-ability-conditions="">
            {abilityConditionOptions(ability.AbilityConditions).map(condition => {
                const on = (ability.AbilityConditions ?? []).includes(condition.value);
                return (
                    <button
                        key={condition.value}
                        type="button"
                        aria-pressed={on}
                        data-condition={condition.name}
                        onClick={() => changeAbility(work, index, {AbilityConditions: toggleAbilityCondition(ability.AbilityConditions, condition.value)})}
                        className={cn(
                            'inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-ui-sm outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent',
                            on ? 'border-accent bg-accent-soft text-accent-soft-ink' : 'border-line bg-raised text-fg-2 hover:bg-hover'
                        )}
                    >
                        {on && <Check aria-hidden="true" className="size-3.5" />}
                        {conditionName(condition.value)}
                    </button>
                );
            })}
        </div>
    );
}
/** 检查器里的一条攻击：形式与原版用法一张小卡；启用、冷却、用作直接改，原版有条件时条件是一排标签；然后是这种攻击自己的参数。 */
function AbilitySettings({work, index}: {work: EnemyEdit; index: number}) {
    const current = draftAbilities(work.draft, work.currentPrototype())[index];
    if (!current) return <PanelBody />;
    const source = ownEnemy(work),
        form = attackForm(current.AbilityPrefab),
        card = attackCardOf(current.AbilityPrefab),
        values = form ? ATTACK_FORM_VALUES[form] : undefined;
    const fields = abilityFieldRows(work, index);
    const vanilla = card ? attackStartingRow(card, source) : undefined;
    const showConditions = form === 'kraken' || !!current.AbilityConditions?.length;
    const own = [...abilityOwnSections(current, 'attack'), ...(values?.own.filter(ref => ref.group === 'senses').flatMap(ref => sectionOf(ref) ?? []) ?? [])];
    // 这种攻击做什么、原版怎么用，都在名字旁的 ⓘ 里，不在卡片里常驻。
    const about = [
        form ? attackFormHelp(form) : '',
        vanilla
            ? t('enemy.abilityVanillaUse', {
                  cooldown: numberText(vanilla.Cooldown),
                  conditions: conditionsText(vanilla.AbilityConditions) || t('enemy.abilityCondition.None')
              })
            : ''
    ]
        .filter(Boolean)
        .join('\n');
    return (
        <PanelBody>
            <div className="grid min-w-0 gap-0.5" data-ability-editor={index}>
                <div className="mb-2 flex min-w-0 items-center gap-2 rounded-control border border-line bg-raised p-2">
                    <FormBadge ability={current} />
                    <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="min-w-0 truncate text-ui font-medium text-fg-1">{form ? attackFormLabel(form) : attackName(current)}</span>
                        {about && <FieldHelp text={about} />}
                        <AbilityUnverifiedMarker source={source} ability={current} withLabel />
                    </span>
                </div>
                {fields.filter(field => field.id === 'enabled' || field.id === 'cooldown' || field.id === 'slot').map(field => field.render())}
                {showConditions && (
                    <div data-ability-condition-row="">
                        <ConditionRow work={work} index={index} ability={current} width="stacked">
                            <ConditionToggles work={work} index={index} ability={current} />
                        </ConditionRow>
                    </div>
                )}
                <SpawningAttackSettings work={work} ability={current} abilityIndex={index} />
                {own.map(section => (
                    <SectionView key={section.id} work={work} section={section} className="mt-2 border-t border-line pt-2" />
                ))}
            </div>
        </PanelBody>
    );
}
const completeSpace = (draft: EnemyDraft, prototype: ProfilePrototype): SpawnRequirements | undefined => {
    if (draft.spawnRequirements) return draft.spawnRequirements;
    const automatic = automaticEnemySpawnSpace(prototype, draft);
    return automatic && automatic.height !== null ? {...automatic, height: automatic.height, navProfile: '', requiredTags: [], excludedTags: []} : undefined;
};
/** 出生空间检查的一行：跟在「刷什么」下面，说明哪些敌人放不进母体的出生位置；不是页面横幅。 */
function SpaceNote({result, names}: {result: 'different' | 'unknown' | 'compatible'; names: string}) {
    const warn = result !== 'compatible';
    return (
        <p data-spawn-space={result} className={cn('m-0 flex items-start gap-1.5 py-1 text-ui-sm', warn ? 'text-warn' : 'text-fg-3')}>
            {warn && <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />}
            <span className="min-w-0">
                {t(
                    result === 'different'
                        ? 'enemy.spawning.spaceDifferent'
                        : result === 'compatible'
                          ? 'enemy.spawning.spaceCompatible'
                          : 'enemy.spawning.spaceUnknown',
                    {names}
                )}
            </span>
        </p>
    );
}
function SpawningAttackSettings({work, ability, abilityIndex}: {work: EnemyEdit; ability: NativeEnemyAbility; abilityIndex: number}) {
    const kind = enemySpawningAbilityKind(ability);
    if (!kind) return null;
    const waveIndex = 0,
        attack = work.draft.spawningAttacks?.find(row => row.abilityIndex === abilityIndex && (row.waveIndex ?? 0) === waveIndex);
    const drafts = [work.draft, ...work.ui.workspace.rows.map(row => row.draft).filter(row => row.id !== work.draft.id)];
    const value =
        attack?.choice.kind === 'group'
            ? `group:${attack.choice.groupId}`
            : attack?.choice.enemy.kind === 'vanilla'
              ? `enemy:${attack.choice.enemy.enemyId}`
              : attack
                ? `draft:${attack.choice.enemy.draftId}`
                : '';
    const items = [
        {value: '', label: t('enemy.spawning.original'), hint: t('enemy.spawning.originalHelp')},
        ...vanillaSpawnGroups().map(row => ({value: `group:${row.id}`, label: row.name, hint: t('enemy.spawning.vanillaGroup')})),
        ...vanillaSpawnEnemies().map(row => ({
            value: `enemy:${row.id}`,
            label: enemyBlockName(String(row.id), work.sources.profile),
            hint: t('enemy.spawning.vanillaEnemy')
        })),
        ...drafts.map(row => ({value: `draft:${row.id}`, label: row.name, hint: t('enemy.spawning.authoredEnemy')}))
    ];
    const choose = (selected: string) => {
        if (!selected) {
            work.setSpawningAttack(undefined, abilityIndex, waveIndex);
            return;
        }
        let choice: EnemySpawnChoice | undefined;
        const [type, id] = selected.split(':', 2);
        if (type === 'group') {
            const row = vanillaSpawnGroups().find(group => String(group.id) === id);
            if (row) choice = {kind: 'group', groupId: row.id, name: row.name};
        } else if (type === 'enemy') {
            const row = vanillaSpawnEnemies().find(enemy => String(enemy.id) === id);
            if (row) choice = {kind: 'enemy', enemy: {kind: 'vanilla', enemyId: row.id, name: enemyBlockName(String(row.id), work.sources.profile)}};
        } else if (type === 'draft') {
            const row = drafts.find(draft => draft.id === id);
            if (row) choice = {kind: 'enemy', enemy: {kind: 'draft', draftId: row.id, name: row.name}};
        }
        if (choice)
            work.setSpawningAttack(
                {...attack, abilityIndex, ...(kind === 'kraken' ? {waveIndex} : {}), choice} as EnemySpawningAttack,
                abilityIndex,
                waveIndex
            );
    };
    const change = (patch: Partial<EnemySpawningAttack>) => attack && work.setSpawningAttack({...attack, ...patch}, abilityIndex, waveIndex);
    const native = kind === 'kraken' ? krakenSpawnDefault(ability.AbilityPrefab, waveIndex) : undefined,
        nativeBirthCount =
            kind === 'birthing' ? getEnemyBirthReference().birthAbilities.find(row => row.prefab === ability.AbilityPrefab)?.childrenPerBirth : undefined;
    const parent = completeSpace(work.draft, work.currentPrototype());
    const vanillaSpace = (enemyId: number) => {
        const prototype = work.sources.profile.prototypes.find(row => row.variants.some(variant => variant.enemyIdText === String(enemyId)));
        const variant = prototype?.variants.find(row => row.enemyIdText === String(enemyId));
        if (!prototype || !variant) return 'unknown' as const;
        const child = createDraft({profile: work.sources.profile, prototypeId: prototype.id, variant, id: 'spawn-space', now: 0});
        return compareEnemySpawnSpace(parent, completeSpace(child, prototype));
    };
    let spaces: {name: string; result: 'unknown' | 'different' | 'compatible'}[] = [];
    if (attack?.choice.kind === 'enemy') {
        const target = attack.choice.enemy;
        if (target.kind === 'draft') {
            const child = drafts.find(row => row.id === target.draftId),
                prototype = child && prototypeById(work.sources.profile, child.prototypeId);
            spaces = [{name: target.name, result: child && prototype ? compareEnemySpawnSpace(parent, completeSpace(child, prototype)) : 'unknown'}];
        } else {
            spaces = [{name: target.name, result: vanillaSpace(target.enemyId)}];
        }
    } else if (attack?.choice.kind === 'group') {
        const groupId = attack.choice.groupId,
            group = vanillaSpawnGroups().find(row => row.id === groupId);
        spaces = group?.members.length
            ? group.members.map(row => ({name: enemyBlockName(String(row.id), work.sources.profile), result: vanillaSpace(row.id)}))
            : [{name: attack.choice.name, result: 'unknown'}];
    }
    const spaceResults: {result: 'different' | 'unknown' | 'compatible'; names: string}[] = (['different', 'unknown'] as const).flatMap(result => {
        const names = spaces.filter(row => row.result === result).map(row => row.name);
        return names.length ? [{result, names: names.join(t('enemy.listSeparator'))}] : [];
    });
    if (!spaceResults.length && spaces.length) spaceResults.push({result: 'compatible', names: spaces.map(row => row.name).join(t('enemy.listSeparator'))});
    return (
        <div className="mt-2 grid min-w-0 gap-0.5 border-t border-line pt-2" data-spawning-attack={kind}>
            <PropertyRow label={t('enemy.spawning.source')} help={t('enemy.spawning.sourceHelp')}>
                <SelectField
                    id={`enemy-spawning-source-${abilityIndex}`}
                    inline
                    searchable
                    label={t('enemy.spawning.source')}
                    value={value}
                    items={items}
                    onValueChange={choose}
                />
            </PropertyRow>
            {attack && (
                <>
                    <PropertyRow label={t('enemy.spawning.count')} help={t('enemy.spawning.countHelp')}>
                        <NumberField
                            id={`enemy-spawning-count-${abilityIndex}`}
                            inline
                            value={attack.count ?? native?.count ?? nativeBirthCount ?? null}
                            min={0}
                            step={1}
                            largeStep={5}
                            format={{maximumFractionDigits: 0, useGrouping: false}}
                            onValueChange={next => {
                                if (next !== null && Number.isSafeInteger(next) && next >= 0) change({count: next});
                            }}
                        />
                    </PropertyRow>
                    {kind === 'kraken' && (
                        <PropertyRow label={t('enemy.spawning.delay')} help={t('enemy.spawning.delayHelp')}>
                            <NumberField
                                id={`enemy-spawning-delay-${abilityIndex}`}
                                inline
                                value={attack.delay ?? native?.delay ?? null}
                                step={0.1}
                                largeStep={1}
                                format={{maximumFractionDigits: 3, useGrouping: false}}
                                onValueChange={next => {
                                    if (next !== null && Number.isFinite(next)) change({delay: next});
                                }}
                            />
                        </PropertyRow>
                    )}
                    <PropertyRow label={t('enemy.spawning.interval')} help={t('enemy.spawning.intervalHelp')}>
                        <NumberField
                            id={`enemy-spawning-interval-${abilityIndex}`}
                            inline
                            value={attack.interval ?? null}
                            step={0.1}
                            largeStep={1}
                            format={{maximumFractionDigits: 3, useGrouping: false}}
                            onValueChange={next => {
                                if (next !== null && Number.isFinite(next)) change({interval: next});
                            }}
                        />
                    </PropertyRow>
                </>
            )}
            {attack && spaceResults.map(row => <SpaceNote key={row.result} result={row.result} names={row.names} />)}
        </div>
    );
}

/** 列表与检查器共用的来源核对标记：原版这只敌人没有这种能力时一个小提醒。 */
function AbilityUnverifiedMarker({
    source,
    ability,
    withLabel
}: {
    source: string;
    ability: Pick<NativeEnemyAbility, 'AbilityType' | 'AbilityPrefab'>;
    withLabel?: boolean;
}) {
    if (sourceUsesAbility(source, ability)) return null;
    return (
        <span
            role="img"
            aria-label={t('enemy.abilityUnverified')}
            title={t('enemy.abilityUnverified')}
            data-ability-unverified=""
            className={cn('flex shrink-0 items-center gap-1 text-ui-sm text-warn', withLabel && 'rounded-full bg-warn-soft px-1.5')}
        >
            <TriangleAlert aria-hidden="true" className="size-3.5" />
            {withLabel && t('enemy.attackPick.needsTest')}
        </span>
    );
}
