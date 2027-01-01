import {withContentIds} from '../../forge/content-ids.ts';
import * as React from 'react';
import {GearUseInLevelButton} from './workshop-use-in-level.tsx';
import {useRouter} from '@tanstack/react-router';
import {
    Box,
    Boxes,
    Crosshair,
    Download,
    History,
    MousePointer2,
    Move,
    PackagePlus,
    Plus,
    RotateCcw,
    RotateCw,
    Scaling,
    Sword,
    Target,
    Trash2,
    Wrench
} from 'lucide-react';
import {ChangeSummary} from './change-summary.tsx';
import {ProblemList, type EditorProblem, type ProblemField} from '../../shared/editor/problems.tsx';
import {EditorShell} from '../../shared/editor/shell.tsx';
import {isPhone} from '../../shared/editor/layout.ts';
import {ReadOnly} from '../../shared/ui/read-only.tsx';
import {editorField, type SelectedObject} from '../../shared/editor/inspector.tsx';
import {WorkshopInspector} from '../../shared/editor/workshop-inspector.tsx';
import type {EditorContext, EditorDefinition} from '../../shared/editor/definition.ts';
import type {EditorBottomPanel} from '../../shared/editor/bottom-panel.tsx';
import type {EditorDocumentSource} from '../../shared/editor/document.ts';
import type {EditorCommand} from '../../shared/editor/commands.ts';
import type {ExportStep} from '../../shared/editor/export-stepper.tsx';
import type {MenuAction} from '../../shared/ui/menu.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {PanelBody, PanelSection, SummaryRow} from '../../shared/ui/panel-section.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {weaponAimPose, type WeaponAimMode} from '../../forge/equipment/weapon-aim.ts';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {ChangeList, type ChangeListGroup} from '../../shared/editor/change-list.tsx';
import {ToolbarButton, ToolbarGroup, ToolbarSeparator} from '../../shared/ui/toolbar.tsx';
import {ViewportTools, ViewportViewBar} from '../../shared/ui/viewport-toolbar.tsx';
import {confirm} from '../../shared/ui/alert-dialog.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {Textarea} from '../../shared/ui/input.tsx';
import {modeLooks} from '../../shared/visual/kinds.ts';
import {cn} from '../../shared/lib/utils.ts';
import {useSession} from '../../shared/api/queries.ts';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {documentKeyId, type DocumentStore} from '../../shared/storage/document-store.ts';
import {reportWorkCaptureFailure, workCaptures} from '../../forge/storage/work-captures.ts';
import {cleanEquipmentDescription, equipmentDomain} from '../../forge/equipment/equipment-authoring.ts';
import {
    changeStat,
    defaultEquipmentType,
    extraIdOf,
    extraSlotKey,
    effectiveStats,
    equipmentBehavior,
    extraPartLabel,
    equipmentType,
    equipmentTypeAllowed,
    equipmentTypes,
    templateSlots,
    statDefinitions,
    statLabel,
    templateRecoil,
    validateState,
    vanillaStatRanges,
    isConsumableProject,
    borrowKinds,
    type EquipmentProject
} from '../../forge/equipment/workshop-data.ts';
import {toolBlocksFor, weaponToolChecks} from '../../forge/equipment/weapon-tool-fields.ts';
import {fireNoiseChecks, hasFireNoise} from '../../forge/equipment/weapon-fire-noise.ts';
import {gearPartTransformFor, withGearPartTransform} from '../../forge/equipment/gear-part-transforms.ts';
import {WhereUsed} from '../where-used/where-used-button.tsx';
import {equipmentText, equipmentTypeLabel} from './equipment-copy.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import {CommunityFields, PackFields, exportPack, publishToCommunity} from '../../shared/editor/export-destinations.tsx';
import {createCommunityDraft, type CommunityDraft} from '../../shared/editor/community-draft.ts';
import {createPackDraft, type PackDraft} from '../../shared/editor/content-pack-draft.ts';
import {equipmentDocumentSource, equipmentTriggerHost, hostedBehaviorOverlay, unfinishedBehaviorProblems, checkWeaponBehaviors} from './hosted-triggers.tsx';
import {weaponCalculationContext} from './weapon-context.ts';
import {gameClipSize} from './weapon-calculator.ts';
import {meleeCalculationContext} from './melee-calculator.ts';
import {useVanillaAmmo, type AmmoSupplies} from './player-ammo.ts';
import {BorrowRows, borrowRowsPresent, HandShapeRows} from './workshop-borrow.tsx';
import {RecoilFields, originalRecoil} from './workshop-recoil.tsx';
import {weaponRecoilChecks} from '../../forge/equipment/weapon-recoil-fields.ts';
import {useWeaponScenario, type WeaponScenario} from './weapon-scenario.ts';
import {DamageCalculator} from './damage-calculator.tsx';
import {WorkshopStage, WorkshopViewControls, noticeText, type StageHandle, type StagePose, type StageStatus, type StageTool} from './workshop-stage.tsx';
import {WorkshopTestConclusion} from './workshop-test-conclusion.tsx';
import {FlashlightMountFields} from './workshop-flashlight-mount.tsx';
import {PoseFields, partDisplayName, partFor, slotChanged, slotLabel, visualParts} from './workshop-parts.tsx';
import {ExtraParentRow, ExtraPoseFields, extraPosed, withExtraPart} from './workshop-extras.tsx';
import {AddModelAttachment, ModelAttachmentFields, modelAttachmentKindLabel} from './workshop-model-attachments.tsx';
import {modelAttachmentSourceName} from '../../shared/editor/model-source-picker.tsx';
import {OutlineRoot, OutlineRow, applicableSlots} from './workshop-slots.tsx';
import {PartGrid, TemplatePickerDialog} from './workshop-part-picker.tsx';
import {AmmoRounds, MeleeStyleRow, StatFields, WeaponPerformance, WeaponReadout, statPanels, type StatPanel} from './workshop-stats.tsx';
import {FireNoiseFields} from './workshop-fire-noise.tsx';
import {ThermalSightFields} from './workshop-thermal-sight.tsx';
import {hasThermalSight} from '../../forge/equipment/weapon-thermal-sight.ts';
import {WorkshopProfiles, weaponProfilesFull} from './workshop-profiles.tsx';
import {weaponProfileChecks} from '../../forge/equipment/weapon-profiles.ts';
import {NativeFields, ToolFields, nativeFieldsPresent} from './workshop-more-settings.tsx';
import {GearSurfaceSection} from './workshop-surface-fields.tsx';
import {withGearSurface} from './workshop-surfaces.ts';
import {FlowStages} from './workshop-flow-stages.tsx';
import {EquipmentAssistantLink} from './equipment-assistant-link.tsx';
import {downloadEquipmentBackup, downloadEquipmentModel, weaponPackBuilder} from './equipment-assistant.ts';
import {equipmentObjectCommands} from './equipment-object-commands.ts';
import {addEquipmentModel, editEquipment, runEquipmentCommand, useEquipmentCommandEnv} from './equipment-command-run.ts';
import type {EquipmentCommandEnv} from './commands/equipment-command-context.ts';
import type {WorkshopCatalog, WorkshopNotice, WorkshopState, WorkshopTemplate} from './workshop-types.ts';
import {
    AIM_FIELDS,
    FEEL_FIELDS,
    FLASHLIGHT_FIELDS,
    HANDLING_ADVANCED_FIELDS,
    HANDLING_FIELDS,
    HIDDEN_STATS,
    MELEE_ADVANCED_FIELDS,
    MELEE_FIELDS,
    SOUND_FIELDS,
    TOOL_ITEM_FIELDS,
    keepMagazine,
    originals,
    templateOf,
    weaponChanges,
    type WeaponChange
} from './weapon-editing.ts';
import {weaponKillTable} from './weapon-glance.ts';
import {WeaponKillTable} from './weapon-kill-table.tsx';
import {WorkshopBehaviors} from './workshop-behaviors.tsx';
import {errorMessage} from '../../forge/json.ts';

/** Viewport tools, their labels and the Q/W/E/R keys every 3D editor uses (FORGE-FRAMEWORK §3.6). */
const stageTools: [StageTool, string, React.ReactNode, string][] = [
    ['select', 'workshop.preview.toolSelect', <MousePointer2 />, 'Q'],
    ['translate', 'workshop.preview.toolMove', <Move />, 'W'],
    ['rotate', 'workshop.preview.toolRotate', <RotateCw />, 'E'],
    ['scale', 'workshop.preview.toolScale', <Scaling />, 'R']
];

/** A project the page can open: its document key and state (a weapon or a consumable). */
export interface OpenedProject {
    key: string;
    state: EquipmentProject;
}

/** Checks that name a stat by their own wording. */
const knownFields: Record<string, string> = {
    'workshop.warning.penetrationLimit': 'PiercingDamageCountLimit',
    'workshop.warning.autoCharge': 'SpecialCooldownTime',
    'workshop.warning.sentryShotgun': 'Shotgun',
    'workshop.validation.shotgunPellets': 'ShotgunBulletCount'
};

/** One library row from a stored or open project. */

/** 只关乎网站预览摆放的装配提示：网站的模型里缺了这个部件的安装点，预览暂按部件原点摆。 */
const PREVIEW_ONLY_NOTICES: ReadonlySet<string> = new Set(['workshop.model.missingAnchor', 'workshop.model.fallbackOrigin']);
const previewOnlyNotice = (notice: WorkshopNotice): notice is Exclude<WorkshopNotice, string> =>
    typeof notice !== 'string' && PREVIEW_ONLY_NOTICES.has(notice.key);
/** 预览里位置是估算的部件名（同一个部件缺几个安装点只算一次）。 */
const approximateParts = (notices: readonly WorkshopNotice[]) => [
    ...new Set(
        notices
            .filter(previewOnlyNotice)
            .map(notice => String(notice.params?.part ?? ''))
            .filter(Boolean)
    )
];

// ---- 原版表里的字段各住在哪一节 ----

const AIM_MODES: readonly WeaponAimMode[] = ['zoom', 'hip', 'relaxed'];
/** 成表的组整组放在节里，不拆进「高级」。 */
const TABLE_GROUPS: ReadonlySet<string> = new Set(['light', 'charged', 'bonus', 'stamina', 'tagged']);

const nativeKey = (field: string) => (field.startsWith('native:') ? field.slice(7) : null);
const soundField = (field: string) => {
    const key = nativeKey(field);
    return !!key && (SOUND_FIELDS as readonly string[]).includes(key);
};

/** 一个字段住在哪个模式：检查器内容随模式变，定位先切模式。 */
function weaponFieldMode(field: string): string {
    if (field === 'behaviors' || field.startsWith('behavior:')) return 'triggers';
    if (field === 'borrow:flashlight') return 'stats';
    if (
        field.startsWith('part:') ||
        field.startsWith('pose:') ||
        field.startsWith('surface') ||
        field.startsWith('borrow') ||
        field.startsWith('handShape') ||
        soundField(field) ||
        ['equipmentType', 'template', 'description', 'modelAttachments', 'name'].includes(field)
    )
        return 'appearance';
    return 'stats';
}

// ---- 作品上的纯函数：出厂样子、改动、问题、右栏抬头 ----

/**
 * 这件武器的全部问题。校验按当前语言写出句子，每一条在同一时刻、按同一语言对回它说的字段，所以问题里带的是
 * 结构化的字段地址（`stat:Damage`、`part:sight`……）：换了语言重算一次，「定位」照样到那个字段。
 */
function weaponProblems(
    catalog: WorkshopCatalog,
    state: WorkshopState,
    stageWarnings: readonly string[],
    approximate: readonly string[],
    sources?: ReadonlyMap<string, GraphDocument>
): EditorProblem[] {
    const result = validateState(catalog, state),
        template = templateOf(catalog, state);
    const slots = template ? templateSlots(catalog, template) : [];
    // 问题与提示都按校验用的同一份原版上下文分到字段：后坐力比模板原版块，工具成对数值补这件装备原版物品的值。
    const all = (checks: {errors: string[]; warnings: string[]}) => [...checks.errors, ...checks.warnings];
    const tools = new Set<string>(),
        noise = new Set<string>(),
        recoilMessages = new Set(template ? all(weaponRecoilChecks(state.recoil, templateRecoil(catalog, template))) : []);
    const profileMessages = new Set(all(weaponProfileChecks(catalog, template, state.propertyProfiles)));
    const borrowMessages = new Map(borrowKinds.map(({key}) => [t('workshop.validation.borrow', {what: t(`workshop.borrow.${key}`)}), key]));
    if (template) {
        try {
            for (const message of all(weaponToolChecks(equipmentBehavior(template).key, state.toolFields, template.baseItem.persistentID))) tools.add(message);
        } catch {
            /* 没有工具行为 */
        }
        for (const message of all(fireNoiseChecks(state.fireNoise, hasFireNoise(template.kind, state.equipmentType)))) noise.add(message);
    }
    // 名字长的先比：「伤害衰减起点」里也有「伤害」。
    const stats = statDefinitions()
        .map(field => ({key: field.key, label: statLabel(field)}))
        .sort((a, b) => b.label.length - a.label.length);
    const values = (field: string): ProblemField => ({object: null, page: 'values', field});
    const looks = (field: string, object: string | null = null): ProblemField => ({object, page: 'appearance', field});
    const fieldOf = (message: string): ProblemField | undefined => {
        const known = Object.entries(knownFields).find(([key]) => message === t(key))?.[1];
        if (known) return values('stat:' + known);
        if (message === t('workshop.validation.equipmentType')) return looks('equipmentType');
        if (message === t('workshop.validation.name')) return looks('name');
        if (message === t('workshop.validation.meleeStyle')) return values('stat:meleeStyle');
        if (message === t('workshop.validation.description')) return looks('description');
        if (message.includes(t('workshop.modelAttachment.title'))) return looks('modelAttachments');
        const borrowed = borrowMessages.get(message);
        if (borrowed) return looks('borrow:' + borrowed);
        if (recoilMessages.has(message)) return values('recoil');
        if (profileMessages.has(message)) return values('profiles');
        if (tools.has(message)) return values('tools');
        if (noise.has(message)) return values('fireNoise');
        const stat = stats.find(entry => message.includes(entry.label));
        if (stat) return values('stat:' + stat.key);
        // 从后往前找新加部件：「新加部件 1」是「新加部件 10」的前缀。
        const extras = state.extraParts ?? [];
        for (let index = extras.length - 1; index >= 0; index--)
            if (message.includes(extraPartLabel(index))) {
                const key = extraSlotKey(extras[index]!.id);
                return looks('part:' + key, key);
            }
        const slot = slots.find(slot => message.includes(slotLabel(slot)) || visualParts(catalog, slot).some(part => message.includes(part.name)));
        if (slot) return looks('part:' + slot.key, slot.key);
        return undefined;
    };
    const seen = new Set<string>(),
        list: EditorProblem[] = [];
    const add = (severity: EditorProblem['severity'], message: string, field: ProblemField | undefined = fieldOf(message)) => {
        const id = severity + ':' + message;
        if (seen.has(id)) return;
        seen.add(id);
        list.push({id, severity, message, field});
    };
    for (const message of result.errors) add('blocker', message);
    for (const message of [...result.warnings, ...stageWarnings]) add('warning', message);
    if (approximate.length) add('info', t('workshop.preview.approximateHelp', {parts: approximate.join(t('workshop.export.listSeparator'))}), undefined);
    return [...list, ...unfinishedBehaviorProblems(state.behaviors, equipmentDomain(state), state.name, sources)];
}

/** 多选或别处问到选中时的抬头（右栏抬头由 `weaponHeader` 给）。 */
function describeSelection(catalog: WorkshopCatalog, state: WorkshopState, id: string) {
    const template = templateOf(catalog, state);
    if (!template) return null;
    const attachment = state.modelAttachments?.find(entry => entry.id === id);
    if (attachment)
        return {type: t('workshop.modelAttachment.title'), name: modelAttachmentSourceName(attachment.source), facts: [modelAttachmentKindLabel(attachment)]};
    const extras = state.extraParts ?? [],
        index = extras.findIndex(extra => extraSlotKey(extra.id) === id);
    if (index >= 0)
        return {type: t('workshop.extra.title'), name: extraPartLabel(index), facts: [partFor(catalog, extras[index]!.part)?.name ?? extras[index]!.part]};
    const slot = templateSlots(catalog, template).find(slot => slot.key === id);
    return slot
        ? {type: t('workshop.ui.slot'), name: slotLabel(slot), facts: [partFor(catalog, state.parts[slot.key])?.name ?? t('workshop.ui.emptySlot')]}
        : null;
}

/** 装备用途的图标：主武器、特殊武器、近战、工具各一个。 */
const TYPE_ICONS: Record<string, React.ReactNode> = {main: <Crosshair />, special: <Target />, melee: <Sword />, tool: <Wrench />};

/** 游戏里的弹匣容量（按当前弹匣的倍率）；算不出时是 undefined。 */
function magazineCapacity(catalog: WorkshopCatalog, state: WorkshopState, template: WorkshopTemplate) {
    const calculation = weaponCalculationContext(catalog, state, template);
    const capacity = calculation.error ? undefined : gameClipSize(Number(effectiveStats(template, state.stats).DefaultClipSize), calculation.clipMultiplier);
    return Number.isFinite(capacity) ? capacity : undefined;
}

/** 右栏抬头：整件武器（直接改名），或外观模式里选中的部位、旧新加部件、模型附件（⋯ 里恢复、重置与移除）。
 *  数值与触发属于整件装备：这两个模式里抬头总是整件。 */
function weaponHeader(ui: WeaponUi, context: WeaponContext): SelectedObject | null {
    const {catalog} = ui,
        state = context.document,
        template = templateOf(catalog, state);
    if (!template) return null;
    const key = context.mode === 'appearance' ? context.selection.at(-1) : undefined,
        disabled = editLocked(ui, context);
    const attachment = state.modelAttachments?.find(entry => entry.id === key);
    if (attachment) {
        const name = modelAttachmentSourceName(attachment.source);
        return {
            type: t('workshop.modelAttachment.title'),
            name,
            icon: <Boxes />,
            facts: [modelAttachmentKindLabel(attachment)],
            menu: [
                {
                    id: 'remove',
                    label: t('workshop.modelAttachment.remove', {name}),
                    icon: <Trash2 />,
                    danger: true,
                    disabled,
                    data: {'data-remove-model-attachment': ''},
                    run: () => {
                        if (runEquipmentCommand(context, ui.env, 'equipment.removeObjects', {objects: [attachment.id]})) context.select(null);
                    }
                }
            ]
        };
    }
    const extras = state.extraParts ?? [],
        index = extras.findIndex(extra => extraSlotKey(extra.id) === key);
    const unposed = t('workshop.menu.reasonUnposed');
    if (index >= 0) {
        const extra = extras[index]!,
            label = extraPartLabel(index);
        return {
            type: t('workshop.extra.title'),
            name: label,
            icon: <PackagePlus />,
            facts: [partFor(catalog, extra.part)?.name ?? extra.part],
            menu: [
                {
                    id: 'reset-pose',
                    label: t('workshop.menu.resetPose'),
                    icon: <RotateCcw />,
                    disabled: disabled || !extraPosed(extra),
                    reason: !extraPosed(extra) ? unposed : undefined,
                    run: () => {
                        runEquipmentCommand(context, ui.env, 'equipment.reset', {fields: ['pose:' + extraSlotKey(extra.id)]});
                        context.seal();
                    }
                },
                {
                    id: 'remove',
                    label: t('workshop.extra.remove', {label}),
                    icon: <Trash2 />,
                    danger: true,
                    disabled,
                    data: {'data-remove-extra-part': ''},
                    run: () => {
                        if (runEquipmentCommand(context, ui.env, 'equipment.removeObjects', {objects: [extraSlotKey(extra.id)]})) context.select(null);
                    }
                }
            ]
        };
    }
    const slot = templateSlots(catalog, template).find(entry => entry.key === key);
    if (slot) {
        const original = ui.originalOf(state),
            partChanged = (state.parts[slot.key] ?? null) !== (original.parts[slot.key] ?? null),
            posed = !!gearPartTransformFor(state, slot.component);
        return {
            type: t('workshop.ui.slot'),
            name: slotLabel(slot),
            icon: <Box />,
            menu: [
                {
                    id: 'restore-part',
                    label: t('workshop.menu.restorePart'),
                    icon: <RotateCcw />,
                    disabled: disabled || !partChanged,
                    reason: !partChanged ? t('workshop.menu.reasonUnchanged') : undefined,
                    run: () => runEquipmentCommand(context, ui.env, 'equipment.reset', {fields: ['part:' + slot.key]})
                },
                {
                    id: 'reset-pose',
                    label: t('workshop.menu.resetPose'),
                    icon: <RotateCcw />,
                    disabled: disabled || !posed,
                    reason: !posed ? unposed : undefined,
                    run: () => runEquipmentCommand(context, ui.env, 'equipment.reset', {fields: ['pose:' + slot.key]})
                }
            ]
        };
    }
    const type = equipmentType(state).key;
    return {
        type: equipmentText('wholeItem'),
        name: state.name,
        icon: TYPE_ICONS[type] ?? <Box />,
        rename: {
            value: state.name,
            label: t('workshop.export.name'),
            required: true,
            disabled,
            field: 'name',
            data: {'data-weapon-name': ''},
            onValueChange: name => {
                runEquipmentCommand(context, ui.env, 'equipment.rename', {name}, {merge: 'name'});
            },
            onCommit: context.seal
        }
    };
}

/** 下载带材质的组装模型（GLB）。 */
async function exportModel(ui: WeaponUi, state: WorkshopState) {
    ui.setModelBusy(true);
    try {
        await downloadEquipmentModel(name => ui.stageRef.current!.exportModel(name), state);
        notify(t('workshop.export.modelReady'), {type: 'success', id: 'workshop-export'});
    } catch (error) {
        ui.report(error);
    } finally {
        ui.setModelBusy(false);
    }
}

/** 顶栏这一块：用在哪里、用于关卡、改了几项（点开底部「改动」）。 */
function WeaponToolbar({context}: {context: WeaponContext}) {
    const ui = useWeaponUi();
    const count = weaponChanges(ui.catalog, context.document, ui.originalOf(context.document)).length;
    return (
        <>
            <WhereUsed target={{kind: 'weapon', documentKey: ui.projectKey}} />
            <GearUseInLevelButton catalog={ui.catalog} document={context.document} source={ui.source} store={ui.store} documentKey={ui.projectKey} />
            {count > 0 && (
                <Button variant="ghost" size="sm" data-workshop-change-count={count} onClick={() => ui.showDock('changes')}>
                    {t('workshop.changes.count', {count})}
                </Button>
            )}
        </>
    );
}

const exportBlocked = (context: WeaponContext) => context.problems.some(problem => problem.severity === 'blocker');
/** 现在不能下载 3D 模型的原因：要登录、预览装好、没有阻止导出的问题。菜单和页面命令共用。 */
const modelBlocked = (ui: WeaponUi, context: WeaponContext) =>
    !ui.signedIn
        ? t('workshop.menu.reasonSignIn')
        : ui.modelBusy
          ? t('workshop.menu.reasonBusy')
          : ui.stage.busy || !ui.stage.ready
            ? t('workshop.menu.reasonLoading')
            : exportBlocked(context)
              ? t('workshop.menu.reasonProblems')
              : undefined;

/** 顶栏「导出 ▾」里追加的「下载 3D 模型」。 */
function weaponExportMenu(ui: WeaponUi, context: WeaponContext): MenuAction[] {
    const blocked = exportBlocked(context),
        modelReason = modelBlocked(ui, context);
    return [
        {
            id: 'download-model',
            label: t('workshop.export.model'),
            icon: <Download />,
            disabled: !!modelReason,
            reason: modelReason,
            reasonDetail: blocked && ui.signedIn && !ui.modelBusy ? t('workshop.menu.reasonProblemsDetail') : undefined,
            data: {'data-download-model': ''},
            run: () => void exportModel(ui, context.document)
        }
    ];
}

// ---- 导出 ----

/** 社区与发布检查读的这一件作品。 */
export const libraryItem = (key: string, state: EquipmentProject) => ({
    id: key,
    sourceDocumentId: key,
    kind: 'weapon' as const,
    name: state.name,
    project: structuredClone(state)
});

/** 装备编辑器共用的两个导出去处：私有备份与社区发布。 */
export function equipmentBackupAndCommunity(
    catalog: WorkshopCatalog,
    store: DocumentStore<EquipmentProject>,
    projectKey: string,
    drafts: {packDraft: PackDraft; communityDraft: CommunityDraft},
    signedIn: boolean,
    signal: AbortSignal
) {
    return {
        backup: {run: (state: EquipmentProject) => downloadEquipmentBackup(store, projectKey, state)},
        community: {
            unavailable: signedIn ? undefined : t('workshop.publish.signIn'),
            details: (state: EquipmentProject) => (
                <CommunityFields
                    draft={drafts.communityDraft}
                    packDraft={drafts.packDraft}
                    item={() => libraryItem(projectKey, state)}
                    build={weaponPackBuilder(catalog, state)}
                />
            ),
            run: async (state: EquipmentProject) => {
                await publishToCommunity(drafts.communityDraft, libraryItem(projectKey, state), signal);
            }
        }
    };
}

/** 返回工坊列表（清掉当前打开的项目）。 */
export const backToWorkshop = (router: ReturnType<typeof useRouter>) => ({
    label: t('workshop.editor.back'),
    run: () => void router.navigate({to: '/workshop', search: (previous: Record<string, unknown>) => ({...previous, project: undefined})})
});

/** 导出前的确认：名字、类别、起始枪、全部改动、射击预设。 */
function weaponExportSteps(catalog: WorkshopCatalog, state: WorkshopState, original: WorkshopState): ExportStep[] {
    const changes = weaponChanges(catalog, state, original),
        template = templateOf(catalog, state);
    return [
        {
            id: 'review',
            title: t('workshop.export.review'),
            render: () => (
                <div className="grid gap-3">
                    <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-ui-sm">
                        <dt className="text-fg-3">{t('workshop.export.name')}</dt>
                        <dd className="m-0 text-fg-1">{state.name}</dd>
                        <dt className="text-fg-3">{t('workshop.equipment.label')}</dt>
                        <dd className="m-0 text-fg-1">{equipmentTypeLabel(equipmentType(state).key)}</dd>
                        {template && (
                            <>
                                <dt className="text-fg-3">{t('workshop.export.basedOn')}</dt>
                                <dd className="m-0 text-fg-1">{t('workshop.export.basedOnVanilla', {name: template.name})}</dd>
                            </>
                        )}
                        {!!state.propertyProfiles?.length && (
                            <>
                                <dt className="text-fg-3">{t('workshop.profiles.title')}</dt>
                                <dd className="m-0 text-fg-1 [overflow-wrap:anywhere]" data-export-profiles={state.propertyProfiles.length}>
                                    {state.propertyProfiles.map(profile => profile.name).join(t('workshop.export.listSeparator'))}
                                </dd>
                            </>
                        )}
                    </dl>
                    <ChangeSummary rows={changes} />
                </div>
            )
        }
    ];
}

// ---- 编辑器 ----

type EditorProps = {catalog: WorkshopCatalog; store: DocumentStore<EquipmentProject>; projectKey: string};
type WeaponContext = EditorContext<WorkshopState>;
type DockTab = 'changes' | 'performance' | 'profiles';

/** 视口与两栏共用、不进作品的东西：工具、和原版比、指着哪个部位、换零件时的预览、装配状态、计算场景、底部栏。 */
interface WeaponUi {
    catalog: WorkshopCatalog;
    projectKey: string;
    signal: AbortSignal;
    signedIn: boolean;
    originalOf: (state: WorkshopState) => WorkshopState;
    /** Outside inputs of the equipment commands: inspector actions and the assistant run the same commands. */
    env: EquipmentCommandEnv;
    stageRef: React.RefObject<StageHandle | null>;
    tool: StageTool;
    setTool: (tool: StageTool) => void;
    compare: boolean;
    setCompare: React.Dispatch<React.SetStateAction<boolean>>;
    /** 预览的第一人称视角：null 是平常的环绕总览；不进作品。 */
    aim: WeaponAimMode | null;
    setAim: (mode: WeaponAimMode | null) => void;
    highlighted: string | null;
    setHighlighted: (slot: string | null) => void;
    stageHovered: string | null;
    setStageHovered: (slot: string | null) => void;
    /** 零件网格里悬停的那一件：视口里临时换上，不进撤销。 */
    preview: {slot: string; part: string | null} | null;
    setPreview: (preview: {slot: string; part: string | null} | null) => void;
    stage: StageStatus;
    setStage: (status: StageStatus) => void;
    modelBusy: boolean;
    setModelBusy: (busy: boolean) => void;
    combat: WeaponScenario;
    report: (error: unknown) => void;
    store: DocumentStore<EquipmentProject>;
    source: EditorDocumentSource<WorkshopState>;
    /** 原版玩家块里的备弹上限与弹药包补给量；读不到时是 null。 */
    ammo: AmmoSupplies | null;
    dock: {tab: DockTab; open: boolean};
    setDock: React.Dispatch<React.SetStateAction<{tab: DockTab; open: boolean}>>;
    showDock: (tab: DockTab) => void;
}
const WeaponUiContext = React.createContext<WeaponUi | null>(null);
function useWeaponUi() {
    const value = React.useContext(WeaponUiContext);
    if (!value) throw Error('useWeaponUi outside WorkshopEditor');
    return value;
}

/** 不能改作品的时候：模型在忙，或在手机上（外壳整页只读，只留查看用的页签、视角与按住看原版）。 */
const editLocked = (ui: WeaponUi, context: WeaponContext) => ui.modelBusy || context.tier === 'phone';

/** 换成变换工具时回到外观模式，位置与朝向的数字跟着把手走。 */
function chooseTool(ui: WeaponUi, context: WeaponContext, tool: StageTool) {
    ui.setTool(tool);
    if (tool !== 'select' && context.mode !== 'appearance') context.showLibrary('appearance');
}

function weaponCommands(ui: WeaponUi, context: WeaponContext): EditorCommand[] {
    const view = t('workshop.commands.view'),
        pages = t('workshop.commands.pages');
    return [
        ...stageTools.map(
            ([value, labelKey, , key]): EditorCommand => ({
                id: 'workshop.tool.' + value,
                label: t(labelKey),
                group: view,
                shortcuts: [key],
                run: () => chooseTool(ui, context, value)
            })
        ),
        {
            id: 'workshop.selectTool',
            label: t('workshop.commands.leaveTool'),
            group: view,
            shortcuts: ['Escape'],
            disabledReason: ui.tool === 'select' ? t('workshop.commands.alreadySelect') : undefined,
            run: () => ui.setTool('select')
        },
        {id: 'workshop.center', label: t('workshop.ui.resetView'), group: view, shortcuts: ['Home'], run: () => ui.stageRef.current?.center()},
        {id: 'workshop.performance', label: t('workshop.stats.performance'), group: pages, run: () => ui.showDock('performance')},
        {id: 'workshop.changes', label: t('workshop.panels.showChanges'), group: pages, run: () => ui.showDock('changes')},
        ...equipmentObjectCommands({context, env: ui.env, locked: editLocked(ui, context), frame: () => ui.stageRef.current?.frame()})
    ];
}

const ModeIcon = ({mode}: {mode: 'appearance' | 'stats' | 'triggers'}) => {
    const Icon = modeLooks[mode].icon;
    return <Icon />;
};

/** /workshop?project=…：一件武器在统一编辑器外壳里。作品、撤销、检查、导出确认都由外壳管；这里给出武器的那一份定义。 */
export function WorkshopEditor({catalog, store, projectKey}: EditorProps) {
    const router = useRouter();
    const language = React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const [tool, setTool] = React.useState<StageTool>('select');
    const [compare, setCompare] = React.useState(false);
    const [aim, setAim] = React.useState<WeaponAimMode | null>(null);
    const [highlighted, setHighlighted] = React.useState<string | null>(null);
    const [stageHovered, setStageHovered] = React.useState<string | null>(null);
    const [preview, setPreview] = React.useState<{slot: string; part: string | null} | null>(null);
    const [stage, setStage] = React.useState<StageStatus>({busy: true, ready: false, warnings: [], loading: null, failed: []});
    const [modelBusy, setModelBusy] = React.useState(false);
    const signedIn = !!useSession().data;
    const [dock, setDock] = React.useState<{tab: DockTab; open: boolean}>({tab: 'changes', open: false});
    const combat = useWeaponScenario();
    const stageRef = React.useRef<StageHandle>(null);
    const [lifetime] = React.useState(() => new AbortController());
    const ammo = useVanillaAmmo(lifetime.signal);
    React.useEffect(() => () => lifetime.abort(), [lifetime]);
    const report = React.useCallback(
        (error: unknown) => {
            if (!lifetime.signal.aborted) notify(errorMessage(error), {id: 'workshop-error'});
        },
        [lifetime]
    );
    const originalOf = React.useMemo(() => originals(catalog), [catalog]);
    const equipmentEnv = useEquipmentCommandEnv(catalog, originalOf, projectKey, lifetime.signal);
    const source = React.useMemo(
        () => equipmentDocumentSource(store, projectKey, (value): value is WorkshopState => !isConsumableProject(value)),
        [store, projectKey]
    );
    const [packDraft] = React.useState(() => createPackDraft('weapon:' + projectKey));
    const [communityDraft] = React.useState(createCommunityDraft);
    const behaviorHost = React.useMemo(() => hostedBehaviorOverlay<WorkshopState>(document => document), []);
    const triggerHost = React.useMemo(() => equipmentTriggerHost<WorkshopState>(projectKey), [projectKey, language]);

    // 每次落盘都从台上取一张卡片图（和原版比着看、悬停预览零件时不取）。
    const comparing = React.useRef(false);
    comparing.current = compare || !!preview;
    React.useEffect(() => {
        store.setCapture(projectKey, async () => (comparing.current ? null : ((await stageRef.current?.capture()) ?? null)));
        return () => store.setCapture(projectKey, null);
    }, [store, projectKey]);
    // 从没生成过截图的作品：装配一在台上就绪，补一张，直接进预览图库。
    const backfilled = React.useRef(false);
    React.useEffect(() => {
        if (!stage.ready || stage.busy || compare || backfilled.current) return;
        backfilled.current = true;
        const id = documentKeyId(projectKey);
        void (async () => {
            try {
                if ((await workCaptures.list('weapon')).has(id)) return;
                const image = await stageRef.current?.capture();
                if (image) await workCaptures.put('weapon', id, image);
            } catch (error) {
                reportWorkCaptureFailure('weapon', id, error);
            }
        })();
    }, [stage.ready, stage.busy, compare, projectKey]);

    // 网站模型里找不到安装点的部件只影响预览里的摆放：不算作品的警告，列为一条提示。
    const warnings = React.useMemo(() => stage.warnings.filter(notice => !previewOnlyNotice(notice)).map(noticeText), [stage.warnings]);
    const warningKey = warnings.join('\n');
    const approximateKey = approximateParts(stage.warnings).join('\n');
    const showDock = React.useCallback((tab: DockTab) => setDock({tab, open: true}), []);
    const ui: WeaponUi = {
        catalog,
        projectKey,
        signal: lifetime.signal,
        signedIn,
        originalOf,
        env: equipmentEnv,
        stageRef,
        tool,
        setTool,
        compare,
        setCompare,
        aim,
        setAim,
        highlighted,
        setHighlighted,
        stageHovered,
        setStageHovered,
        preview,
        setPreview,
        stage,
        setStage,
        modelBusy,
        setModelBusy,
        combat,
        report,
        store,
        source,
        ammo,
        dock,
        setDock,
        showDock
    };
    const uiRef = React.useRef(ui);
    uiRef.current = ui;

    const definition = React.useMemo<EditorDefinition<WorkshopState>>(() => {
        const split = (key: string) => (key ? key.split('\n') : []);
        const problems = (state: WorkshopState, sources?: ReadonlyMap<string, GraphDocument>) =>
            weaponProblems(catalog, state, split(warningKey), split(approximateKey), sources);
        return {
            kind: 'weapon',
            label: t('site.workshop'),
            back: backToWorkshop(router),

            name: state => state.name,
            document: source,
            toolbar: context => <WeaponToolbar context={context} />,
            exportMenu: context => weaponExportMenu(uiRef.current, context),
            check: state => problems(state),
            describe: (state, id) => describeSelection(catalog, state, id),
            header: context => weaponHeader(uiRef.current, context),
            fieldMode: field => weaponFieldMode(field),
            checkPanel: 'problems',
            // 左侧栏只有部件组成一页，三种模式都看得到；外观、数值、触发只切检查器和中央区，模式栏在最右、紧贴检查器。
            library: [
                {id: 'outline', label: t('workshop.composition.title'), icon: <Boxes />, render: context => <AppearanceOutline context={context} />},
                {id: 'problems', label: t('workshop.problems.title'), icon: <Box />, render: context => <ProblemsPage context={context} />}
            ],
            assistant: context => (
                <EquipmentAssistantLink
                    context={context}
                    env={equipmentEnv}
                    documentKey={projectKey}
                    signal={lifetime.signal}
                    backup={state => downloadEquipmentBackup(store, projectKey, state)}
                    downloadModel={async state => {
                        const reason = modelBlocked(uiRef.current, context);
                        if (reason) throw Error(reason);
                        await downloadEquipmentModel(name => stageRef.current!.exportModel(name), state);
                    }}
                    locate={field => {
                        if (field.startsWith('profile:')) uiRef.current.showDock('profiles');
                        const anchor = /^(recoil|fireNoise):/.exec(field)?.[1] ?? (field.startsWith('profile:') ? 'profiles' : field);
                        context.locate({object: null, page: weaponFieldMode(anchor) === 'stats' ? 'values' : 'appearance', field: anchor});
                    }}
                    view={() => ({
                        stage: () => stageRef.current,
                        overview: () => {
                            uiRef.current.setAim(null);
                            if (context.mode !== 'appearance') context.showLibrary('appearance');
                        },
                        controls: () => ({
                            page: {
                                summary: 'What the editor shows: appearance, stats (numbers and damage) or triggers',
                                values: ['appearance', 'stats', 'triggers'],
                                get: () => context.mode ?? null,
                                set: value => context.showLibrary(String(value))
                            },
                            original: {
                                summary: 'Show the original weapon as a wireframe instead of the edited one, to compare',
                                values: [true, false],
                                get: () => uiRef.current.compare,
                                set: value => uiRef.current.setCompare(value === true)
                            },
                            ...(templateOf(catalog, context.latest())?.kind === 'weapon'
                                ? {
                                      camera: {
                                          summary:
                                              'overview looks around the gun; zoom (aiming down the sight), hip and relaxed show it in first person as the player holds it: take the picture with view_capture angle current',
                                          values: ['overview', ...AIM_MODES],
                                          get: () => uiRef.current.aim ?? 'overview',
                                          set: value => uiRef.current.setAim(AIM_MODES.find(mode => mode === value) ?? null)
                                      }
                                  }
                                : {})
                        })
                    })}
                />
            ),
            modes: [
                {id: 'appearance', label: t('editorShell.page.appearance'), icon: <ModeIcon mode="appearance" />},
                {id: 'stats', label: t('editorShell.page.values'), icon: <ModeIcon mode="stats" />},
                {id: 'triggers', label: t('editorShell.page.triggers'), icon: <ModeIcon mode="triggers" />}
            ],
            inspector: context =>
                context.mode === 'triggers'
                    ? [
                          {
                              id: 'triggers',
                              render: () => (
                                  <WorkshopInspector
                                      page="triggers"
                                      render={() => (
                                          <>
                                              <FlowStages context={context} className="pb-4" />
                                              <WorkshopBehaviors context={context} env={equipmentEnv} host={triggerHost} signal={lifetime.signal} />
                                          </>
                                      )}
                                  />
                              )
                          }
                      ]
                    : context.mode === 'stats'
                      ? [{id: 'values', render: () => <WorkshopInspector page="settings" render={() => <ValuesSide context={context} />} />}]
                      : [{id: 'appearance', render: () => <WorkshopInspector page="settings" render={() => <AppearancePage context={context} />} />}],
            viewport: context => <WeaponViewport context={context} />,
            commands: context => weaponCommands(uiRef.current, context),
            bottomPanel: context => weaponBottomPanel(uiRef.current, context),
            behaviorHost,
            export: {
                packTest: true,
                steps: state => weaponExportSteps(catalog, state, originalOf(state)),
                keepContentIds: withContentIds,
                destinations: {
                    pack: {
                        identity: state => ({draft: packDraft, itemName: state.name, domain: 'weapon'}),
                        details: state => <PackFields draft={packDraft} itemName={state.name} domain="weapon" build={weaponPackBuilder(catalog, state)} />,
                        check: async (state, _scope, signal) => {
                            const check = await checkWeaponBehaviors(state);
                            return [...problems(state, check.sources), ...check.problems];
                        },
                        run: state => exportPack(packDraft, state.name, 'weapon', weaponPackBuilder(catalog, state))
                    },
                    ...equipmentBackupAndCommunity(catalog, store, projectKey, {packDraft, communityDraft}, signedIn, lifetime.signal)
                }
            }
        };
        // language：文字随语言换；tool 与 compare：命令表；modelBusy 与 stage：抬头菜单；dock：底部栏的页。
    }, [
        router,
        source,
        catalog,
        warningKey,
        approximateKey,
        signedIn,
        language,
        tool,
        compare,
        modelBusy,
        stage.busy,
        stage.ready,
        behaviorHost,
        triggerHost,
        originalOf,
        equipmentEnv,
        packDraft,
        communityDraft,
        projectKey,
        lifetime,
        dock
    ]);

    return (
        <WeaponUiContext.Provider value={ui}>
            <EditorShell definition={definition} className="workshop-editor" />
        </WeaponUiContext.Provider>
    );
}

// ---- 底部栏：改动、数值表现、射击预设 ----

function weaponBottomPanel(ui: WeaponUi, context: WeaponContext): EditorBottomPanel {
    const state = context.document,
        template = templateOf(ui.catalog, state);
    const changes = weaponChanges(ui.catalog, state, ui.originalOf(state));
    const profiles = template?.kind === 'weapon' && !!state.propertyProfiles?.length;
    return {
        title: t('workshop.dock.title'),
        // 计算器左列（场景设置）整列放得下，不用滚动。
        height: 420,
        tabs: [
            {id: 'changes', label: t('workshop.diff.title'), count: changes.length, render: () => <ChangesTable context={context} />},
            ...(template
                ? [{id: 'performance', label: t('workshop.stats.performance'), render: () => <PerformancePanel context={context} template={template} />}]
                : []),
            ...(profiles && template
                ? [
                      {
                          id: 'profiles',
                          label: t('workshop.profiles.title'),
                          count: state.propertyProfiles!.length,
                          render: () => <ProfilesPanel context={context} template={template} />
                      }
                  ]
                : [])
        ],
        tab: ui.dock.tab,
        open: ui.dock.open,
        onTabChange: tab => ui.setDock(current => ({...current, tab: tab as DockTab})),
        onOpenChange: open => ui.setDock(current => ({...current, open})),
        actions:
            ui.dock.tab === 'changes' && changes.length > 0 ? (
                <Button
                    variant="destructive-ghost"
                    size="xs"
                    data-action="reset-all"
                    disabled={editLocked(ui, context)}
                    onClick={() => {
                        runEquipmentCommand(context, ui.env, 'equipment.reset', {fields: ['all']});
                        context.seal();
                    }}
                >
                    <RotateCcw />
                    {t('workshop.changes.resetAll')}
                </Button>
            ) : ui.dock.tab === 'profiles' && template && profiles ? (
                <IconButton
                    size="icon-sm"
                    label={t('workshop.profiles.add')}
                    icon={<Plus />}
                    disabled={editLocked(ui, context) || weaponProfilesFull(state)}
                    data-action="add-profile"
                    onClick={() => {
                        runEquipmentCommand(context, ui.env, 'equipment.addProfile', {});
                        context.seal();
                    }}
                />
            ) : undefined
    };
}

/** 「改动」：按外观 / 数值分组，用全站共用的改动列表（与敌人工坊同一写法）；点名字跳到那个字段。 */
function ChangesTable({context}: {context: WeaponContext}) {
    const ui = useWeaponUi(),
        changes = weaponChanges(ui.catalog, context.document, ui.originalOf(context.document));
    const restore = (list: readonly WeaponChange[]) => {
        runEquipmentCommand(context, ui.env, 'equipment.reset', {fields: list.map(change => change.id)});
        context.seal();
    };
    const modeOf = (change: WeaponChange) => {
        const mode = weaponFieldMode(change.target.field);
        return mode === 'stats' || mode === 'triggers' ? mode : 'appearance';
    };
    const groups = (['appearance', 'stats', 'triggers'] as const).map((mode): ChangeListGroup => {
        const own = changes.filter(change => modeOf(change) === mode);
        const title = t('editorShell.page.' + (mode === 'stats' ? 'values' : mode));
        return {
            id: mode,
            title,
            icon: <ModeIcon mode={mode} />,
            restoreLabel: t('workshop.changes.restoreGroup', {group: title}),
            onRestore: () => restore(own),
            rows: own.map(change => ({
                id: change.id,
                label: change.label,
                original: change.original,
                value: change.value,
                locateLabel: t('workshop.changes.locate', {field: change.label}),
                onLocate: () => context.locate({object: change.target.object, page: mode === 'stats' ? 'values' : 'appearance', field: change.target.field}),
                restoreLabel: t('workshop.diff.resetField', {field: change.label}),
                onRestore: () => restore([change])
            }))
        };
    });
    return <ChangeList groups={groups} disabled={editLocked(ui, context)} className="max-w-[52rem] px-3 pb-3" data-workshop-changes={changes.length} />;
}

/** 击杀表对全部原版敌人各算两遍；只在装备或模板变了才重算，拖滑块这类只改场景的重渲不再重算。 */
function KillTable({
    catalog,
    template,
    state,
    original
}: {
    catalog: WorkshopCatalog;
    template: WorkshopTemplate;
    state: WorkshopState;
    original: WorkshopState;
}) {
    const table = React.useMemo(() => weaponKillTable(catalog, template, state, original), [catalog, template, state, original]);
    return <WeaponKillTable table={table} />;
}
/** 「数值表现」：伤害计算器。只在这一页开着时算各分页。 */
function PerformancePanel({context, template}: {context: WeaponContext; template: WorkshopTemplate}) {
    const {ui, catalog, state, original, calculation} = useWeaponValues(context, template);
    return (
        <div className="workshop-calculator-dock flex h-full min-h-0 flex-col">
            <DamageCalculator
                context={
                    template.kind === 'sentry' && ui.ammo?.GearClass?.max !== undefined
                        ? {...calculation.context, ammoCapacity: ui.ammo.GearClass.max}
                        : calculation.context
                }
                melee={calculation.meleeContext}
                combat={ui.combat}
                stats={calculation.stats.stats}
                kind={template.kind}
                equipmentName={state.name}
                renderOverview={sleeping => (
                    <WeaponPerformance
                        state={calculation.stats}
                        original={original}
                        kind={template.kind}
                        context={calculation.shooting ? calculation.context : undefined}
                        tool={template.kind === 'tool' || template.kind === 'sentry' ? {template, ammo: ui.ammo?.GearClass} : undefined}
                        originalContext={calculation.originalContext}
                        melee={calculation.meleeContext}
                        meleeOriginal={calculation.meleeOriginal}
                        combat={ui.combat}
                        sleeping={sleeping}
                    />
                )}
                renderKills={() => <KillTable catalog={catalog} template={template} state={state} original={original} />}
            />
        </div>
    );
}

function ProfilesPanel({context, template}: {context: WeaponContext; template: WorkshopTemplate}) {
    const ui = useWeaponUi(),
        state = context.document;
    return (
        <div className="min-w-0 px-3 pb-3" data-workshop-profiles="">
            <WorkshopProfiles
                catalog={ui.catalog}
                template={template}
                state={state}
                disabled={editLocked(ui, context)}
                onChange={next => {
                    editEquipment(context, ui.env, next);
                    context.seal();
                    if (!next.propertyProfiles?.length) ui.setDock({tab: 'changes', open: false});
                }}
            />
        </div>
    );
}

// ---- 左侧栏 ----

/** 左栏一页的外框：留边、跳过来的字段短暂标亮。 */
function LibraryPanel({id, className, children}: {id: string; className?: string; children: React.ReactNode}) {
    return (
        <PanelBody data-side-panel={id} className={cn('p-3 pb-6 [&_[data-located=true]]:rounded-control [&_[data-located=true]]:bg-accent-soft', className)}>
            {children}
        </PanelBody>
    );
}

/** 外观模式的左栏：整件、部位、模型附件与旧新加部件。点一行就选中，检查器跟着换。 */
function AppearanceOutline({context}: {context: WeaponContext}) {
    const ui = useWeaponUi(),
        {catalog} = ui,
        state = context.document,
        template = templateOf(catalog, state);
    if (!template) return null;
    const all = templateSlots(catalog, template),
        slots = applicableSlots(catalog, template, state, all),
        key = context.selection.at(-1) ?? '',
        disabled = editLocked(ui, context);
    const original = ui.originalOf(state),
        extras = state.extraParts ?? [],
        attachments = state.modelAttachments ?? [];
    // 数值、触发模式里点部件：和视口里点部件一样回到外观模式，检查器显示这个部件。
    const row = {
        disabled,
        hovered: false,
        onSelect: (id: string) => {
            context.select(id);
            if (context.mode !== 'appearance') context.showLibrary('appearance');
        },
        onHighlight: ui.setHighlighted
    };
    // 读不出模型的部件：对照原版时不提示；只有它们自己标红，其余部件照常装在预览里。
    const failedSlots = new Set(ui.compare ? [] : ui.stage.failed.map(entry => entry.slot));
    return (
        <LibraryPanel id="outline" className="workshop-slots">
            <OutlineRoot name={state.name} thumbnail={template.thumbnail} selected={!key} onSelect={() => context.select(null)} />
            <PanelSection
                title={t('workshop.parts.title')}
                count={slots.length}
                {...editorField('modelAttachments')}
                actions={
                    <>
                        {failedSlots.size > 0 && (
                            <IconButton
                                size="icon-sm"
                                className="text-danger-ink"
                                data-action="retry-parts"
                                label={t('workshop.parts.retryFailed', {count: failedSlots.size})}
                                icon={<RotateCw />}
                                onClick={() => ui.stageRef.current?.retryParts()}
                            />
                        )}
                        <AddModelAttachment
                            disabled={disabled}
                            label={t('workshop.modelAttachment.add')}
                            onChoose={source =>
                                void addEquipmentModel(context, ui.env, source).then(id => {
                                    if (id) {
                                        context.seal();
                                        context.select(id);
                                    }
                                })
                            }
                        />
                    </>
                }
            >
                <div role="list" aria-label={t('workshop.parts.title')} className="-mx-1.5 grid gap-0.5">
                    {slots.map(slot => (
                        <OutlineRow
                            key={slot.key}
                            {...row}
                            rowKey={slot.key}
                            label={slotLabel(slot)}
                            part={partFor(catalog, state.parts[slot.key])}
                            changed={slotChanged(state, original, slot) || !!state.surfaces?.parts?.[slot.key]}
                            failed={failedSlots.has(slot.key)}
                            active={key === slot.key}
                            hovered={ui.stageHovered === slot.key}
                        />
                    ))}
                    {attachments.map(attachment => (
                        <OutlineRow
                            key={attachment.id}
                            {...row}
                            rowKey={attachment.id}
                            label={modelAttachmentKindLabel(attachment)}
                            part={undefined}
                            value={modelAttachmentSourceName(attachment.source)}
                            changed
                            active={key === attachment.id}
                        />
                    ))}
                    {extras.map((extra, index) => {
                        const rowKey = extraSlotKey(extra.id);
                        return (
                            <OutlineRow
                                key={rowKey}
                                {...row}
                                rowKey={rowKey}
                                label={extraPartLabel(index)}
                                part={partFor(catalog, extra.part)}
                                changed
                                active={key === rowKey}
                                hovered={ui.stageHovered === rowKey}
                            />
                        );
                    })}
                </div>
            </PanelSection>
        </LibraryPanel>
    );
}

/** 数值模式里的各节（左栏的节索引与检查器用同一份）。 */
interface ValueChapter {
    id: string;
    label: string;
}
function valueChapters(catalog: WorkshopCatalog, state: WorkshopState, template: WorkshopTemplate): ValueChapter[] {
    const stats = {...state, stats: effectiveStats(template, state.stats)};
    const chapters: ValueChapter[] = statPanels(stats, template)
        .filter(panel => panel.fields.some(key => !HIDDEN_STATS.has(key)))
        .map(panel => ({id: panel.key, label: panel.label}));
    const present = (fields: readonly string[]) => nativeFieldsPresent(catalog, template, state, fields) > 0;
    const behavior = toolBehavior(template);
    if ((behavior && toolBlocksFor(behavior).length) || present(TOOL_ITEM_FIELDS)) chapters.push({id: 'tools', label: t('workshop.chapter.tools')});
    if (present(FLASHLIGHT_FIELDS)) chapters.push({id: 'flashlight', label: t('workshop.chapter.flashlight')});
    if (present(FEEL_FIELDS) || present(AIM_FIELDS) || originalRecoil(catalog, template)) chapters.push({id: 'feel', label: t('workshop.chapter.feel')});
    return chapters;
}
const chapterId = (id: string) => 'workshop-values-' + id;

/** 数值表单顶上吸顶的节锚点：点一节滚到那一节；滚动时当前节高亮。 */
function ValuesNav({chapters, scroller}: {chapters: readonly ValueChapter[]; scroller: React.RefObject<HTMLDivElement | null>}) {
    const [active, setActive] = React.useState(chapters[0]?.id ?? '');
    React.useEffect(() => {
        const root = scroller.current;
        if (!root) return;
        const update = () => {
            const top = root.getBoundingClientRect().top + 56;
            let current = chapters[0]?.id ?? '';
            for (const chapter of chapters) {
                const node = document.getElementById(chapterId(chapter.id));
                if (node && node.getBoundingClientRect().top <= top) current = chapter.id;
            }
            setActive(current);
        };
        update();
        root.addEventListener('scroll', update, {passive: true});
        return () => root.removeEventListener('scroll', update);
    }, [chapters, scroller]);
    const go = (id: string) => {
        const node = document.getElementById(chapterId(id));
        if (node instanceof HTMLDetailsElement) node.open = true;
        node?.scrollIntoView({block: 'start', behavior: 'smooth'});
    };
    return (
        <nav
            aria-label={t('workshop.chapter.index')}
            data-values-nav=""
            className="sticky top-0 z-10 flex min-w-0 gap-1 overflow-x-auto border-b border-line bg-panel/95 px-6 py-2 backdrop-blur-sm"
        >
            {chapters.map(chapter => (
                <button
                    key={chapter.id}
                    type="button"
                    data-values-index={chapter.id}
                    aria-current={active === chapter.id ? 'true' : undefined}
                    onClick={() => go(chapter.id)}
                    className="shrink-0 rounded-full px-3 py-1 text-ui text-fg-2 outline-none hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent aria-[current]:bg-accent-soft aria-[current]:text-accent-soft-ink"
                >
                    {chapter.label}
                </button>
            ))}
        </nav>
    );
}

/** 底部「问题」：游戏实测结论在上，检查出的问题在下；点「定位」跳到字段。 */
function ProblemsPage({context}: {context: WeaponContext}) {
    const ui = useWeaponUi();
    return (
        <div className="grid min-w-0 gap-2 p-2" data-workshop-check="">
            <WorkshopTestConclusion projectKey={ui.projectKey} />
            <ProblemList
                problems={context.problems}
                onLocate={problem => {
                    if (problem.field) context.locate(problem.field);
                }}
            />
        </div>
    );
}

// ---- 检查器：数值 ----

/** 数值各节共用的：算好的性能、改一个数、整件替换、弹匣倍率。 */
function useWeaponValues(context: WeaponContext, template: WorkshopTemplate) {
    const ui = useWeaponUi(),
        {catalog} = ui,
        state = context.document,
        original = ui.originalOf(state);
    const calculation = useCalculation(catalog, state, original, template);
    const disabled = editLocked(ui, context);
    // 连着敲的数字并成一笔撤销，离开这一格才封口。
    const setStat = (key: string, value: WorkshopState['stats'][string]) => {
        const current = context.latest();
        editEquipment(context, ui.env, {...current, stats: changeStat(current.stats, key, value, ui.originalOf(current).stats)}, {merge: 'stat:' + key});
    };
    const whole = (next: WorkshopState) => {
        editEquipment(context, ui.env, next);
        context.seal();
    };
    // 弹匣容量与换弹时间按游戏里看到的数填：当前弹匣的倍率与原版那把枪的倍率。
    const scales =
        template.kind === 'weapon' && !calculation.context.error && !calculation.originalContext.error
            ? {
                  DefaultClipSize: {now: calculation.context.clipMultiplier, before: calculation.originalContext.clipMultiplier},
                  DefaultReloadTime: {now: calculation.context.reloadMultiplier, before: calculation.originalContext.reloadMultiplier}
              }
            : undefined;
    return {ui, catalog, state, original, calculation, disabled, setStat, whole, scales};
}

const toolBehavior = (template: WorkshopTemplate) => {
    try {
        return equipmentBehavior(template).key;
    } catch {
        return '';
    }
};
const statDiffers = (a: unknown, b: unknown) => a !== b && !(Number.isNaN(a) && Number.isNaN(b));

/** 一节里的数：常用节整节直接摆；其余节基础项直接摆，进阶项收进节内「高级」（成表的组不拆）。藏起来的数不画。 */
function splitPanel(panel: StatPanel): {basic: StatPanel; advanced: StatPanel} {
    const tier = new Map(statDefinitions().map(field => [field.key, field.tier]));
    const pick = (advanced: boolean) => {
        const groups: [string, string[]][] = [];
        for (const [group, keys] of panel.groups) {
            const shown = keys.filter(
                key => !HIDDEN_STATS.has(key) && (panel.key === 'common' || TABLE_GROUPS.has(group) ? !advanced : (tier.get(key) === 'advanced') === advanced)
            );
            if (shown.length) groups.push([group, shown]);
        }
        return {...panel, groups, fields: groups.flatMap(([, keys]) => keys)};
    };
    return {basic: pick(false), advanced: pick(true)};
}

/** 一节：标题加内容；`collapsible` 的节默认收起，里面有改过的项就打开。 */
function Chapter({
    id,
    title,
    collapsible = false,
    open = false,
    children
}: {
    id: string;
    title: string;
    collapsible?: boolean;
    open?: boolean;
    children: React.ReactNode;
}) {
    const head = <span className="text-ui font-semibold text-fg-1">{title}</span>;
    const frame = 'grid min-w-0 gap-3 border-t border-line pt-4 first:border-t-0 first:pt-0 scroll-mt-16';
    if (collapsible)
        return (
            <details id={chapterId(id)} data-values-chapter={id} open={open || undefined} className={cn(frame, 'group/chapter')}>
                <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-control outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent">
                    {head}
                    <span aria-hidden className="text-fg-4 transition-transform group-open/chapter:rotate-90">
                        ›
                    </span>
                </summary>
                <div className="grid min-w-0 gap-3 pt-3">{children}</div>
            </details>
        );
    return (
        <section id={chapterId(id)} data-values-chapter={id} aria-label={title} className={frame}>
            {head}
            {children}
        </section>
    );
}

/** 数值模式的中央区：吸顶节锚点，下面按节排表单；宽时每节的行排成两列。 */
function ValuesBoard({context, template}: {context: WeaponContext; template: WorkshopTemplate}) {
    const {catalog} = useWeaponUi(),
        scroller = React.useRef<HTMLDivElement>(null);
    const chapters = valueChapters(catalog, context.document, template);
    return (
        <div ref={scroller} data-values-board="" className="@container/board relative size-full min-h-0 overflow-y-auto bg-panel">
            <ValuesNav chapters={chapters} scroller={scroller} />
            <div
                className={cn(
                    'mx-auto w-full max-w-[1120px] px-6 pt-4 pb-10 [&_[data-located=true]]:rounded-control [&_[data-located=true]]:bg-accent-soft',
                    '@min-[760px]/board:[&_[data-slot=panel-section-rows]]:grid-cols-2 @min-[760px]/board:[&_[data-slot=panel-section-rows]]:gap-x-10',
                    '@min-[760px]/board:[&_[data-slot=panel-section-rows]>*:has(table)]:col-span-2 @min-[760px]/board:[&_[data-slot=panel-section-rows]>[data-slot=panel-warning]]:col-span-2'
                )}
            >
                {/* 手机上编辑器只读：中央区的表单和检查器一样不能改。 */}
                <ReadOnly reason={isPhone() ? t('editorShell.phoneReadOnly') : null} className="m-0 min-w-0 border-0 p-0">
                    <ValuesBody context={context} template={template} />
                </ReadOnly>
            </div>
        </div>
    );
}

/** 数值模式的检查器：改数时一直看得到的表现，读数加完整表现表；点读数打开底部「数值表现」。 */
function ValuesSide({context}: {context: WeaponContext}) {
    const ui = useWeaponUi(),
        template = templateOf(ui.catalog, context.document);
    if (!template) return null;
    return <ValuesSideBody context={context} template={template} />;
}
function ValuesSideBody({context, template}: {context: WeaponContext; template: WorkshopTemplate}) {
    const {ui, original, calculation} = useWeaponValues(context, template);
    const input = {
        state: calculation.stats,
        original,
        kind: template.kind,
        combat: ui.combat,
        context: calculation.shooting ? calculation.context : undefined,
        originalContext: calculation.originalContext,
        melee: calculation.meleeContext,
        meleeOriginal: calculation.meleeOriginal
    };
    return (
        <div data-values-side="" className="grid min-w-0 gap-3">
            <WeaponReadout {...input} onOpen={() => ui.showDock('performance')} />
            <WeaponPerformance {...input} tool={template.kind === 'tool' || template.kind === 'sentry' ? {template, ammo: ui.ammo?.GearClass} : undefined} />
        </div>
    );
}

/** 整件的数值：按节一项一行；每个数只出现一次。 */
function ValuesBody({context, template}: {context: WeaponContext; template: WorkshopTemplate}) {
    const {ui, catalog, state, original, calculation, disabled, setStat, whole, scales} = useWeaponValues(context, template);
    const panels = statPanels(calculation.stats, template);
    const ranges = vanillaStatRanges(catalog, template.kind);
    const slot = equipmentType(state).inventorySlot,
        supply = slot === 'GearStandard' || slot === 'GearSpecial' || slot === 'GearClass' ? ui.ammo?.[slot] : undefined;
    const ammo =
        supply && calculation.shooting ? (
            <AmmoRounds
                supply={supply}
                cost={state.stats.CostOfBullet}
                disabled={disabled}
                onCost={cost => whole({...state, stats: {...state.stats, CostOfBullet: cost}})}
            />
        ) : undefined;
    const ammoPlaced = panels.some(panel => panel.fields.includes('CostOfBullet'));
    const cell = {state: calculation.stats, original, disabled, onChange: setStat, onCommit: context.seal, scales, ranges, kind: template.kind};
    const nativeProps = {catalog, template, state, disabled, onChange: whole};
    const native = (fields: readonly string[]) =>
        nativeFieldsPresent(catalog, template, state, fields) > 0 ? (
            <PanelSection>
                <NativeFields {...nativeProps} fields={fields} />
            </PanelSection>
        ) : null;
    const changedIn = (fields: readonly string[]) =>
        fields.some(key => {
            const [block, path] = key.split(':') as [string, string];
            return state.nativeTables?.[block]?.[path] !== undefined;
        });
    const behavior = toolBehavior(template),
        chapters = new Set(valueChapters(catalog, state, template).map(chapter => chapter.id));
    const melee = template.kind === 'melee';
    const profiles =
        template.kind === 'weapon' ? (
            <PropertyRow {...editorField('profiles')} data-values-profiles="" label={t('workshop.profiles.title')} help={t('workshop.profiles.help')}>
                {state.propertyProfiles?.length ? (
                    <Button variant="outline" size="sm" onClick={() => ui.showDock('profiles')}>
                        {t('workshop.values.profileCount', {count: state.propertyProfiles.length})}
                    </Button>
                ) : (
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={disabled || weaponProfilesFull(state)}
                        data-action="add-profile-empty"
                        onClick={() => {
                            runEquipmentCommand(context, ui.env, 'equipment.addProfile', {});
                            context.seal();
                            ui.showDock('profiles');
                        }}
                    >
                        <Plus />
                        {t('workshop.profiles.add')}
                    </Button>
                )}
            </PropertyRow>
        ) : null;
    return (
        <div data-workshop-values="" className="grid min-w-0 gap-4">
            {panels.map(panel => {
                const {basic, advanced} = splitPanel(panel);
                if (!basic.fields.length && !advanced.fields.length) return null;
                const advancedNative: readonly string[] =
                    melee && panel.key === 'reach' ? MELEE_ADVANCED_FIELDS : panel.key === 'handling' ? HANDLING_ADVANCED_FIELDS : [];
                const advancedOpen = advanced.fields.some(key => statDiffers(calculation.stats.stats[key], original.stats[key])) || changedIn(advancedNative);
                const hasAdvanced = advanced.fields.length > 0 || nativeFieldsPresent(catalog, template, state, advancedNative) > 0;
                return (
                    <Chapter key={panel.key} id={panel.key} title={panel.label}>
                        <StatFields
                            panel={basic}
                            {...cell}
                            ammo={basic.fields.includes('CostOfBullet') ? ammo : undefined}
                            lead={
                                melee && panel.key === 'common' ? (
                                    <MeleeStyleRow
                                        catalog={catalog}
                                        template={template}
                                        state={state}
                                        original={original}
                                        disabled={disabled}
                                        onChange={whole}
                                    />
                                ) : undefined
                            }
                        />
                        {panel.key === 'common' && ammo && !ammoPlaced && <PanelSection data-stat-group="ammo">{ammo}</PanelSection>}
                        {melee && panel.key === 'common' && native(MELEE_FIELDS)}
                        {panel.key === 'firing' && hasFireNoise(template.kind, state.equipmentType) && (
                            <div {...editorField('fireNoise')}>
                                <FireNoiseFields state={state} disabled={disabled} onChange={whole} />
                            </div>
                        )}
                        {panel.key === 'firing' && profiles && <PanelSection>{profiles}</PanelSection>}
                        {panel.key === 'handling' && native(HANDLING_FIELDS)}
                        {hasAdvanced && (
                            <PanelSection collapsible defaultOpen={advancedOpen} title={t('workshop.values.advanced')} data-values-advanced={panel.key}>
                                {advanced.fields.length > 0 && (
                                    <StatFields panel={advanced} {...cell} ammo={advanced.fields.includes('CostOfBullet') ? ammo : undefined} />
                                )}
                                {advancedNative.length > 0 && <NativeFields {...nativeProps} fields={advancedNative} />}
                            </PanelSection>
                        )}
                    </Chapter>
                );
            })}
            {chapters.has('tools') && (
                <Chapter id="tools" title={t('workshop.chapter.tools')}>
                    {behavior && toolBlocksFor(behavior).length > 0 && (
                        <ToolFields
                            tool={behavior}
                            itemId={template.baseItem.persistentID}
                            values={state.toolFields}
                            disabled={disabled}
                            onChange={toolFields => {
                                const {toolFields: _old, ...others} = state;
                                whole(toolFields ? {...others, toolFields} : others);
                            }}
                        />
                    )}
                    {native(TOOL_ITEM_FIELDS)}
                </Chapter>
            )}
            {chapters.has('flashlight') && (
                <Chapter id="flashlight" title={t('workshop.chapter.flashlight')}>
                    <PanelSection>
                        <NativeFields {...nativeProps} fields={FLASHLIGHT_FIELDS} />
                        <BorrowRows {...nativeProps} kinds={['flashlight']} />
                        <FlashlightMountFields state={state} disabled={disabled} onChange={whole} />
                    </PanelSection>
                </Chapter>
            )}
            {chapters.has('feel') && (
                <Chapter
                    id="feel"
                    title={t('workshop.chapter.feel')}
                    collapsible
                    open={!!state.recoil || changedIn(FEEL_FIELDS) || changedIn(AIM_FIELDS) || ui.aim !== null}
                >
                    {template.kind === 'weapon' && nativeFieldsPresent(catalog, template, state, AIM_FIELDS) > 0 && (
                        <PanelSection title={t('workshop.aim.title')} data-aim-section="">
                            <ToggleGroup
                                variant="segmented"
                                size="sm"
                                aria-label={t('workshop.aim.view')}
                                value={[ui.aim ?? 'overview']}
                                onValueChange={values => {
                                    const next = values[0];
                                    ui.setAim(AIM_MODES.find(mode => mode === next) ?? null);
                                }}
                            >
                                <ToggleGroupItem value="overview" data-aim-mode="overview">
                                    {t('workshop.aim.overview')}
                                </ToggleGroupItem>
                                {AIM_MODES.map(mode => (
                                    <ToggleGroupItem key={mode} value={mode} data-aim-mode={mode}>
                                        {t('workshop.aim.' + mode)}
                                    </ToggleGroupItem>
                                ))}
                            </ToggleGroup>
                            <NativeFields {...nativeProps} fields={AIM_FIELDS} />
                        </PanelSection>
                    )}
                    {originalRecoil(catalog, template) && (
                        <PanelSection title={t('workshop.recoil.summary')} {...editorField('recoil')}>
                            <RecoilFields {...nativeProps} />
                        </PanelSection>
                    )}
                    {native(FEEL_FIELDS)}
                </Chapter>
            )}
        </div>
    );
}

// ---- 检查器：外观 ----

/** 「选装备界面说明」：直接在检查器里写，失焦提交；清空就回到原版说明。 */
function DescriptionField({value, disabled, onCommit}: {value: string | undefined; disabled: boolean; onCommit: (value: string | undefined) => void}) {
    const [draft, setDraft] = React.useState(value ?? '');
    React.useEffect(() => setDraft(value ?? ''), [value]);
    const commit = () => {
        const next = cleanEquipmentDescription(draft);
        if (next !== value) onCommit(next);
    };
    return (
        <Textarea
            rows={3}
            aria-label={t('workshop.description.label')}
            placeholder={t('workshop.description.vanilla')}
            value={draft}
            disabled={disabled}
            onChange={event => setDraft(event.currentTarget.value)}
            onBlur={commit}
        />
    );
}

function AppearancePage({context}: {context: WeaponContext}) {
    const ui = useWeaponUi(),
        template = templateOf(ui.catalog, context.document);
    if (!template) return null;
    const key = context.selection.at(-1);
    return key ? <SelectedAppearance context={context} template={template} id={key} /> : <WholeAppearance context={context} template={template} />;
}

/** 整件装备的外观：来源、声音、借用原版、整枪表面。 */
function WholeAppearance({context, template}: {context: WeaponContext; template: WorkshopTemplate}) {
    const ui = useWeaponUi(),
        {catalog} = ui,
        state = context.document,
        disabled = editLocked(ui, context);
    const [picking, setPicking] = React.useState(false);
    const locked = equipmentTypes.filter(type => !equipmentTypeAllowed(template, type.key)).map(type => type.key);
    const typeItems = equipmentTypes.map(type => ({
        value: type.key,
        label: equipmentTypeLabel(type.key),
        disabled: locked.includes(type.key),
        hint: locked.includes(type.key) ? t('workshop.equipment.locked') : undefined
    }));
    const nativeType = defaultEquipmentType(template).key;
    const typeHelp = t(locked.length ? 'workshop.equipment.helpLocked' : 'workshop.equipment.help', {original: equipmentTypeLabel(nativeType)});
    function changeType(value: string) {
        const classification = equipmentTypes.find(type => type.key === value)?.key;
        if (!classification || classification === equipmentType(state).key) return;
        if (!equipmentTypeAllowed(template, classification)) {
            notify(t('workshop.validation.equipmentType'), {id: 'workshop-error'});
            return;
        }
        runEquipmentCommand(context, ui.env, 'equipment.setChoice', {field: 'equipmentType', option: classification});
    }
    // 重选起始枪：先确认，再选。零件与数值换成那把枪的；名字、编号、说明、行为、射击预设、模型附件、整枪表面和发布信息是作者的，留着。
    async function repick() {
        if (ui.signal.aborted) return;
        if (
            !(await confirm({
                title: t('workshop.source.repickTitle'),
                message: t('workshop.source.repickMessage'),
                confirmLabel: t('workshop.source.repickConfirm')
            }))
        )
            return;
        if (!ui.signal.aborted) setPicking(true);
    }
    function replaceTemplate(target: WorkshopTemplate) {
        if (ui.signal.aborted || target.id === state.templateId) return;
        if (runEquipmentCommand(context, ui.env, 'equipment.setTemplate', {template: target.id})) context.seal();
    }
    const nativeProps = {
        catalog,
        template,
        state,
        disabled,
        onChange: (next: WorkshopState) => {
            editEquipment(context, ui.env, next);
            context.seal();
        }
    };
    const sounds = nativeFieldsPresent(catalog, template, state, SOUND_FIELDS) + borrowRowsPresent(catalog, template, state, ['sound']);
    const borrowed = borrowRowsPresent(catalog, template, state, ['muzzleFlash', 'casing', 'grip']);
    const soundsOpen =
        weaponChanges(catalog, state, ui.originalOf(state)).some(change => soundField(change.target.field)) ||
        context.problems.some(problem => !!problem.field && soundField(problem.field.field));
    return (
        <PanelBody>
            <PanelSection title={t('workshop.source.title')} data-whole-settings="">
                <SummaryRow
                    {...editorField('template')}
                    data-weapon-template=""
                    label={t('workshop.whole.template')}
                    value={template.name}
                    disabled={disabled}
                    onClick={() => void repick()}
                />
                <PropertyRow
                    {...editorField('equipmentType')}
                    label={t('workshop.equipment.label')}
                    help={typeHelp}
                    changed={state.equipmentType !== nativeType}
                    original={equipmentTypeLabel(nativeType)}
                    restoreLabel={t('workshop.diff.resetField', {field: t('workshop.equipment.label')})}
                    onRestore={() => changeType(nativeType)}
                    restoreDisabled={disabled}
                >
                    <SelectField
                        inline
                        id="workshop-equipment-type"
                        label={t('workshop.equipment.label')}
                        value={equipmentType(state).key}
                        onValueChange={changeType}
                        items={typeItems}
                        disabled={disabled}
                    />
                </PropertyRow>
                <div {...editorField('description')} data-weapon-description="" className="grid min-w-0 gap-1 pt-1">
                    <PropertyRow
                        label={t('workshop.description.label')}
                        help={t('workshop.description.help')}
                        width="wide"
                        changed={state.description !== undefined}
                        restoreLabel={t('workshop.description.reset')}
                        onRestore={() => runEquipmentCommand(context, ui.env, 'equipment.reset', {fields: ['description']})}
                    >
                        <span />
                    </PropertyRow>
                    <DescriptionField
                        value={state.description}
                        disabled={disabled}
                        onCommit={description => runEquipmentCommand(context, ui.env, 'equipment.setText', {field: 'description', text: description ?? ''})}
                    />
                </div>
            </PanelSection>
            {/* 声音一格一串芯片，展开会占满整栏：默认收起；改过声音或声音有问题时展开，点改动 / 问题能直接跳到那一格。 */}
            {sounds > 0 && (
                <PanelSection title={t('workshop.sound.title')} count={sounds} collapsible data-workshop-sounds="" defaultOpen={soundsOpen}>
                    <NativeFields {...nativeProps} fields={SOUND_FIELDS} />
                    <BorrowRows {...nativeProps} kinds={['sound']} />
                </PanelSection>
            )}
            {borrowed > 0 && (
                <PanelSection title={t('workshop.borrow.title')} help={t('workshop.borrow.help')} data-workshop-borrow="">
                    <BorrowRows {...nativeProps} kinds={['muzzleFlash', 'casing', 'grip']} />
                    <HandShapeRows {...nativeProps} />
                </PanelSection>
            )}
            <GearSurfaceSection
                title={t('workshop.surface.whole')}
                field="surface"
                capability="gear.surface.whole"
                look={state.surfaces?.whole}
                disabled={disabled}
                onChange={look => editEquipment(context, ui.env, withGearSurface(context.latest(), null, look), {merge: 'surface:whole'})}
            />
            <TemplatePickerDialog
                catalog={catalog}
                current={state.templateId}
                open={picking}
                onOpenChange={setPicking}
                onPick={target => {
                    setPicking(false);
                    replaceTemplate(target);
                }}
            />
        </PanelBody>
    );
}

/** 选中一个对象时的外观：部位是零件（原位网格）、位置与朝向、表面；旧新加部件另有挂靠；模型附件是挂点与姿态。 */
function SelectedAppearance({context, template, id}: {context: WeaponContext; template: WorkshopTemplate; id: string}) {
    const ui = useWeaponUi(),
        {catalog} = ui,
        state = context.document,
        disabled = editLocked(ui, context);
    const [gridOpen, setGridOpen] = React.useState(false);
    React.useEffect(() => setGridOpen(false), [id]);
    const slots = templateSlots(catalog, template);
    const change = (merge?: string) => (next: WorkshopState) =>
        editEquipment(context, ui.env, keepMagazine(catalog, context.latest(), next), merge ? {merge} : undefined);
    const attachment = state.modelAttachments?.find(entry => entry.id === id);
    if (attachment)
        return (
            <PanelBody>
                <ModelAttachmentFields
                    catalog={catalog}
                    state={state}
                    slots={slots}
                    attachment={attachment}
                    disabled={disabled}
                    onChange={next => editEquipment(context, ui.env, next)}
                />
            </PanelBody>
        );
    const original = ui.originalOf(state);
    const partSection = (
        label: string,
        part: ReturnType<typeof partFor>,
        partSlot: string | undefined,
        current: string | null,
        vanilla: string | null,
        pick: (part: string | null) => void,
        preview: boolean
    ) => {
        const slot = slots.find(entry => entry.key === partSlot);
        const choices = slot ? visualParts(catalog, slot) : [];
        return (
            <PanelSection title={t('workshop.parts.part')} help={equipmentText('partScope')}>
                <SummaryRow
                    {...editorField('part:' + id)}
                    data-part-summary={id}
                    label={label}
                    value={part ? partDisplayName(part) : t('workshop.ui.emptySlot')}
                    disabled={disabled}
                    aria-expanded={gridOpen}
                    onClick={() => setGridOpen(open => !open)}
                />
                {gridOpen && (
                    <PartGrid
                        parts={choices}
                        current={current}
                        vanilla={vanilla}
                        disabled={disabled}
                        onPreview={next => ui.setPreview(preview && next !== undefined ? {slot: id, part: next} : null)}
                        onPick={pick}
                        onClose={() => setGridOpen(false)}
                    />
                )}
            </PanelSection>
        );
    };
    const surface = (key: string, capability: 'gear.surface.part' | 'gear.surface.extra') => (
        <GearSurfaceSection
            title={t('workshop.surface.title')}
            field={'surface:' + key}
            capability={capability}
            look={state.surfaces?.parts?.[key]}
            disabled={disabled}
            inherited={state.surfaces?.whole}
            onChange={look => editEquipment(context, ui.env, withGearSurface(context.latest(), key, look), {merge: 'surface:' + key})}
        />
    );
    const extras = state.extraParts ?? [],
        index = extras.findIndex(extra => extraSlotKey(extra.id) === id);
    if (index >= 0) {
        const extra = extras[index]!,
            part = partFor(catalog, extra.part);
        return (
            <PanelBody>
                {partSection(
                    extraPartLabel(index),
                    part,
                    part?.slot,
                    extra.part,
                    null,
                    next => {
                        if (next && runEquipmentCommand(context, ui.env, 'equipment.setPart', {target: extraSlotKey(extra.id), part: next})) context.seal();
                    },
                    false
                )}
                <PanelSection>
                    <ExtraParentRow catalog={catalog} state={state} slots={slots} extra={extra} disabled={disabled} onChange={change()} />
                </PanelSection>
                <ExtraPoseFields key={extra.id} state={state} extra={extra} index={index} disabled={disabled} onChange={change('pose:' + id)} />
                {surface(id, 'gear.surface.extra')}
            </PanelBody>
        );
    }
    const slot = slots.find(slot => slot.key === id);
    if (!slot) return null;
    const part = partFor(catalog, state.parts[slot.key]),
        capacity = slot.key === 'mag' ? magazineCapacity(catalog, state, template) : undefined;
    return (
        <PanelBody>
            {partSection(
                slotLabel(slot),
                part,
                slot.key,
                state.parts[slot.key] ?? null,
                original.parts[slot.key] ?? null,
                next => {
                    if (
                        next === (original.parts[slot.key] ?? null)
                            ? runEquipmentCommand(context, ui.env, 'equipment.reset', {fields: ['part:' + slot.key]})
                            : runEquipmentCommand(context, ui.env, 'equipment.setPart', {target: slot.key, part: next ?? 'none'})
                    )
                        context.seal();
                },
                true
            )}
            {slot.key === 'mag' && (
                <PanelSection>
                    <SummaryRow
                        data-magazine-capacity=""
                        label={t('workshop.stat.DefaultClipSize')}
                        value={capacity !== undefined ? t('workshop.parts.capacityFact', {capacity}) : equipmentText('magazineCapacityUnknown')}
                        onClick={() => context.locate({object: null, page: 'values', field: 'stat:DefaultClipSize'})}
                    />
                </PanelSection>
            )}
            {/* 空部位没有可摆的零件：不给位置与朝向，也不给表面。 */}
            {part && (
                <div {...editorField('pose:' + slot.key)}>
                    <PoseFields key={slot.key} state={state} slot={slot} onChange={(next, merge) => change(merge)(next)} disabled={disabled} />
                </div>
            )}
            {slot.key === 'sight' && hasThermalSight(template.kind, state.equipmentType) && (
                <ThermalSightFields state={state} disabled={disabled} onChange={change('thermalSight')} />
            )}
            {part && surface(slot.key, 'gear.surface.part')}
        </PanelBody>
    );
}

function useCalculation(catalog: WorkshopCatalog, state: WorkshopState, original: WorkshopState, template: WorkshopTemplate) {
    const values = React.useMemo(() => effectiveStats(template, state.stats), [template, state.stats]);
    const stats = React.useMemo(() => ({...state, stats: values}), [state, values]);
    const melee = template.kind === 'melee',
        shooting = template.kind === 'weapon' || template.kind === 'sentry';
    // 上下文读取部件、瞄准数值、装备分类和原生表覆盖；拖外观姿态不让性能计算重新开始。
    const context = React.useMemo(
        () => weaponCalculationContext(catalog, state, template),
        [catalog, state.parts, state.stats, state.equipmentType, state.nativeTables, template]
    );
    const originalContext = React.useMemo(() => weaponCalculationContext(catalog, original, template), [catalog, original, template]);
    const meleeContext = React.useMemo(
        () => (melee ? meleeCalculationContext(catalog, template, {meleeAnimationSet: state.meleeAnimationSet, nativeTables: state.nativeTables}) : undefined),
        [melee, catalog, template, state.meleeAnimationSet, state.nativeTables]
    );
    const meleeOriginal = React.useMemo(() => (melee ? meleeCalculationContext(catalog, template, original) : undefined), [melee, catalog, template, original]);
    return {stats, melee, shooting, context, originalContext, meleeContext, meleeOriginal};
}

// ---- 视口 ----

function WeaponViewport({context}: {context: WeaponContext}) {
    const {catalog, stageRef} = useWeaponUi(),
        template = templateOf(catalog, context.document);
    // 数值模式：3D 缩成顶上一条，表单拿走其余高度；模型不重装，进出数值模式后重新取全貌。
    const values = context.mode === 'stats';
    React.useEffect(() => {
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => stageRef.current?.center());
        });
        return () => cancelAnimationFrame(frame);
    }, [values, stageRef]);
    if (!template) return null;
    return (
        <div className="flex size-full min-h-0 flex-col">
            <div
                data-stage-compact={values || undefined}
                className={cn('relative min-h-0', values ? 'h-[clamp(140px,24%,220px)] shrink-0 border-b border-line' : 'flex-1')}
            >
                <WeaponStageView context={context} />
            </div>
            {values && (
                <div className="min-h-0 flex-1">
                    <ValuesBoard context={context} template={template} />
                </div>
            )}
        </div>
    );
}

/** 「按住看原版」：按住（鼠标、触摸、空格或回车）时视口画原版，松开回到改后；和敌人工坊同一个说法。
 *  外形没改过（只改了数值或触发）时按住看不出差别，按钮不可用。 */
const HoldOriginal = React.forwardRef<HTMLButtonElement, React.ComponentProps<typeof Button> & {changed: boolean}>(function HoldOriginal(
    {changed, ...props},
    ref
) {
    const ui = useWeaponUi(),
        set = ui.setCompare;
    return (
        <Button
            {...props}
            ref={ref}
            id="compare-original"
            variant="ghost"
            size="sm"
            title={t('workshop.preview.holdOriginal')}
            aria-pressed={ui.compare}
            disabled={ui.modelBusy || !changed}
            data-action="hold-original"
            className="select-none aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-ink"
            onPointerDown={event => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                set(true);
            }}
            onPointerUp={() => set(false)}
            onPointerCancel={() => set(false)}
            onLostPointerCapture={() => set(false)}
            onKeyDown={event => {
                props.onKeyDown?.(event);
                if (event.key === ' ' || event.key === 'Enter') {
                    event.preventDefault();
                    set(true);
                }
            }}
            onKeyUp={() => set(false)}
            onBlur={() => set(false)}
        >
            <History />
            <span className="@max-[640px]:sr-only">{t('workshop.preview.holdOriginal')}</span>
        </Button>
    );
});

function WeaponStageView({context}: {context: WeaponContext}) {
    const ui = useWeaponUi(),
        {catalog, tool} = ui,
        state = context.document,
        original = ui.originalOf(state);
    const appearance = context.mode === 'appearance';
    const key = appearance ? (context.selection.at(-1) ?? null) : null;
    // 零件网格里悬停的那一件临时装上；对照原版时显示原版外形。
    const shown = React.useMemo(
        () => (ui.compare ? original : ui.preview ? {...state, parts: {...state.parts, [ui.preview.slot]: ui.preview.part}} : state),
        [ui.compare, original, ui.preview, state]
    );
    const stageTemplate = templateOf(catalog, state);
    const aimPose = React.useMemo(
        () => (ui.aim && stageTemplate ? (weaponAimPose(catalog, stageTemplate, shown, ui.aim) ?? null) : null),
        [ui.aim, catalog, stageTemplate, shown]
    );
    /** 拖一次把手是一笔编辑；拖回原版姿态就把这项姿态去掉。 */
    function poseFromStage({slot, component, pose}: StagePose) {
        const current = context.latest(),
            extraId = extraIdOf(slot);
        if (extraId !== null) {
            editEquipment(
                context,
                ui.env,
                withExtraPart(current, extraId, extra => ({...extra, ...pose}))
            );
            return;
        }
        const {children, enabled} = gearPartTransformFor(current, component) ?? {};
        const vanilla =
            pose.localPosition.every(value => value === 0) && pose.localEulerAngles.every(value => value === 0) && pose.localScale.every(value => value === 1);
        editEquipment(
            context,
            ui.env,
            withGearPartTransform(
                current,
                component,
                vanilla && !children && enabled === undefined ? null : {...(enabled === undefined ? {} : {enabled}), ...pose, ...(children ? {children} : {})}
            )
        );
    }
    return (
        <section aria-label={t('workshop.preview.sectionAria')} className="workshop-stage @container relative size-full min-h-0 overflow-hidden bg-stage-3d">
            <WorkshopStage
                ref={ui.stageRef}
                className="absolute inset-0"
                catalog={catalog}
                state={shown}
                highlightedSlot={ui.highlighted ?? ui.stageHovered}
                wire={ui.compare}
                selectedSlot={key}
                tool={appearance ? tool : 'select'}
                editable={appearance && !ui.compare && !editLocked(ui, context) && !ui.preview}
                onTool={next => chooseTool(ui, context, next)}
                onSelectSlot={slot => {
                    context.select(slot);
                    if (slot && !appearance) context.showLibrary('appearance');
                }}
                onHoverSlot={ui.setStageHovered}
                onPose={poseFromStage}
                onStatus={ui.setStage}
                onError={ui.report}
                aim={aimPose}
            />
            {/* 数值模式里 3D 只是顶上一条预览：不放视图按钮，免得盖住模型。 */}
            {context.mode !== 'stats' && (
                <ViewportViewBar label={t('workshop.ui.controls')}>
                    <WorkshopViewControls stageRef={ui.stageRef} />
                    <ToolbarSeparator />
                    <ToolbarGroup label={t('workshop.diff.title')}>
                        <ToolbarButton
                            render={
                                <HoldOriginal
                                    changed={weaponChanges(catalog, state, original).some(
                                        change => !['stats', 'triggers'].includes(weaponFieldMode(change.target.field))
                                    )}
                                />
                            }
                        />
                    </ToolbarGroup>
                </ViewportViewBar>
            )}
            {ui.compare && (
                <p className="pointer-events-none absolute top-15 left-1/2 m-0 -translate-x-1/2 rounded-key bg-popover/85 px-2 py-1 text-ui-sm text-fg-2">
                    {t('workshop.preview.showingOriginal')}
                </p>
            )}
            {/* 视口底部：正中是变换工具，只在外观模式出现；旋转把手按住 Shift 才吸附。 */}
            {appearance && (
                <ViewportTools
                    label={t('workshop.preview.tools')}
                    value={tool}
                    onValueChange={value => chooseTool(ui, context, value)}
                    className="@max-[480px]:hidden"
                    tools={stageTools.map(([value, labelKey, icon, shortcut]) => ({
                        value,
                        label: t(labelKey),
                        icon,
                        shortcut,
                        disabled: value !== 'select' && (ui.compare || editLocked(ui, context))
                    }))}
                />
            )}
        </section>
    );
}
