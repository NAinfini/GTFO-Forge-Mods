import {ColorField, ColorSwatch} from '../../shared/ui/color-field.tsx';
import {CommitInput} from '../../shared/ui/commit-input.tsx';
// 敌人工坊检查器的「外观」页。范围跟着选中的东西：没选是整只，选了部位是那一段。
// 页上依次是外形与材质来源（两行，点开在图块里挑）、摆放（位置、旋转、缩放直接在右栏里改，也可以在模型上拖手柄）、
// 选中部位的颜色与发光；整只时还有命中材质、款式、隐形、整体着色，以及发光、头顶标记、追踪器上的点、材质数值都直接画在右栏里，只有脉冲还是弹窗。
import {useEffect, useState, type ReactNode} from 'react';
import {degreesFromQuaternion, quaternionFromDegrees} from '../../forge/rotation.ts';
import {Check, Layers, Plus, RotateCcw, Skull, Trash2} from 'lucide-react';
import {ModelLookFields} from '../../shared/editor/model-appearance-fields.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {NumberField, XYZField, type XYZValue} from '../../shared/ui/number-field.tsx';
import {PanelBody, PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {Tooltip, TooltipContent, TooltipTrigger} from '../../shared/ui/tooltip.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {notify, showUndoToast} from '../../shared/ui/toast.tsx';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {enemyField, enemyFieldText, enemyFieldHelp, enemyOptionText, enemyControlIds, enemySurfaceFields} from '../../forge/enemy/enemy-fields.ts';
import {enemyForgeFields, enemyForgeGroupEdited} from '../../forge/enemy/enemy-forge-fields.ts';
import {
    ENEMY_LIMB_REGIONS,
    ENEMY_MATERIAL_ID,
    ENEMY_PULSE_MODES,
    GLOW_TRANSITION_RULE,
    glowPatternProblem,
    PULSE_DURATION_RULE,
    type EnemyAppearanceRegion,
    type EnemyGlowPulse,
    type EnemyMaterialFloat,
    type EnemyPartId,
    type EnemyPlacementTarget
} from '../../forge/enemy/enemy-editor-model.ts';
import {CUSTOMIZATION_ID, sourceEnemyId} from '../../forge/enemy/enemy-authoring-fields.ts';
import {vanillaEnemyField} from '../../forge/vanilla-values.ts';
import type {EnemyVisualEntry} from '../../forge/enemy/enemy-visual-library.ts';
import {identityTransform} from './enemy-appearance-sources.ts';
import {resolvedRegionModel, resolvedMaterialModel, enemyEntryForModel} from './enemy-appearance-resolution.ts';
import {enemyMaterialPropertyLabel, materialPropertyDraftForScope, type EnemyMaterialPropertyDraft} from './enemy-material-properties.ts';
import type {EnemyEdit} from './enemy-editing.ts';
import {
    acceptColor,
    acceptNumber,
    ForgeRow,
    forgeFieldShown,
    numberText,
    ParameterRow,
    partName,
    PendingValue,
    fieldHelp,
    vanillaInlineText
} from './enemy-field-rows.tsx';
import {toHex} from '../../forge/lib/color-value.ts';
import {MARKER_LAYOUT} from './enemy-page-layout.ts';
import {MarkerSection, TrackerSection} from './enemy-marker-section.tsx';
import {appearanceModelName} from './enemy-choice-labels.ts';
import {leftoverSection, nativeParameter, SectionView} from './enemy-sections.tsx';
import {deepCopyForgeJson, jsonEqual} from '../../forge/json.ts';

const toQuaternion = quaternionFromDegrees;
/** q 与 -q 是同一个朝向。 */
const sameRotation = (a: ResourceTransform['rotation'], b: ResourceTransform['rotation']) =>
    Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) > 1 - 1e-9;
const degrees = degreesFromQuaternion;
const regionLabel = (region: EnemyAppearanceRegion) => partName(region === 'full' ? null : region);
const ASSEMBLY_REGIONS: readonly EnemyAppearanceRegion[] = ['full', ...ENEMY_LIMB_REGIONS];
const guardOf = (work: EnemyEdit) => (action: () => void) => {
    try {
        action();
    } catch (error) {
        work.ui.report(error);
    }
};
const thumbOf = (entry: Pick<EnemyVisualEntry, 'thumbnail'> | undefined) => (entry?.thumbnail ? '/' + entry.thumbnail : null);

/** 来源敌人的小图：模型库发布的官方卡片图；没有图时画一个骷髅。 */
function Thumb({src, className}: {src: string | null; className?: string}) {
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [src]);
    return (
        <span
            aria-hidden="true"
            className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-key border border-line bg-stage-3d', className)}
        >
            {src && !failed ? (
                <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-contain" onError={() => setFailed(true)} />
            ) : (
                <Skull className="size-3/5 text-fg-4" />
            )}
        </span>
    );
}

// ---- 拼装 ----

type AssemblyList = 'parts' | 'materials';
interface AssemblyCell {
    list: AssemblyList;
    region: EnemyAppearanceRegion;
}

/**
 * 外形与材质来源：一个格子是来源敌人的小图与官方名（没换时是灰字「原版外形」「跟随整只」），点开在图块里挑。
 * 检查器的外观页与画布区的部位表共用这一份，各自摆格子、各自挂一个挑选弹窗（`picker`）。
 */
function useAssembly(work: EnemyEdit) {
    const profile = work.sources.profile,
        [picking, setPicking] = useState<AssemblyCell | null>(null);
    const listLabel = (list: AssemblyList) =>
        enemyFieldText(
            enemyField(list === 'parts' ? 'enemy.forge.eec.Model.ModelRef.ModelRefs.CreateFromPath' : 'enemy.forge.eec.Model.Material.MaterialSets.To')
        );
    const own = work.ownModel(),
        ownEntry = work.sources.visualLibrary.entries.find(entry => entry.actorId === work.currentPrototype().rig.actorId) ?? null;
    const resolvedEntry = (target: AssemblyCell, inherit = false) => {
        if (!own) return undefined;
        const appearance = inherit
            ? {...work.draft.appearance, [target.list]: work.draft.appearance?.[target.list]?.filter(row => row.region !== target.region)}
            : work.draft.appearance;
        const model =
            target.list === 'parts' ? resolvedRegionModel(appearance?.parts, target.region, own) : resolvedMaterialModel(appearance, target.region, own);
        return enemyEntryForModel(work.sources.visualLibrary, model, ownEntry) ?? undefined;
    };
    const follow = (target: AssemblyCell) => {
        const entry = resolvedEntry(target, true),
            name = entry ? appearanceModelName(entry, profile) : t('enemy.previewUnavailable');
        const followsShape = target.list === 'materials' && !work.regionModel('materials', 'full');
        return t(
            target.region !== 'full'
                ? followsShape
                    ? 'enemy.appearanceFollowShape'
                    : 'enemy.appearanceFollowResolved'
                : target.list === 'parts'
                  ? 'enemy.appearanceOwnModelResolved'
                  : 'enemy.appearanceOwnMaterialResolved',
            {name}
        );
    };
    const cell = (target: AssemblyCell) => {
        const model = work.regionModel(target.list, target.region),
            entry = resolvedEntry(target);
        const name = model ? (entry ? appearanceModelName(entry, profile) : t('enemy.previewUnavailable')) : follow(target),
            label = `${regionLabel(target.region)} · ${listLabel(target.list)}`;
        return (
            <button
                type="button"
                onClick={() => setPicking(target)}
                title={`${label}: ${name}`}
                aria-label={`${label}: ${name}`}
                data-assembly-cell={`${target.region}.${target.list}`}
                data-changed={model ? '' : undefined}
                className={cn(
                    'flex min-h-10 w-full min-w-0 items-center gap-1.5 rounded-control border bg-raised px-1 text-left text-ui-sm outline-none hover:border-line-strong focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-solid focus-visible:outline-accent pointer-coarse:min-h-touch',
                    model ? 'border-accent-line text-fg-1' : 'border-line text-fg-3'
                )}
            >
                <Thumb src={thumbOf(entry)} className={cn('size-6', !model && 'opacity-70')} />
                <span className="min-w-0 flex-1 whitespace-normal break-words">{name}</span>
            </button>
        );
    };
    const picker = (
        <ModelPicker
            work={work}
            cell={picking}
            follow={picking ? follow(picking) : ''}
            title={picking ? `${regionLabel(picking.region)} · ${listLabel(picking.list)}` : ''}
            ownThumb={picking ? thumbOf(resolvedEntry(picking, true)) : null}
            onClose={() => setPicking(null)}
        />
    );
    return {listLabel, cell, picker};
}

/** 挑一块的来源：图块网格，第一块是不换（原版或跟随整只），其余是能拼的原版人形敌人。点一下就换上并关掉。 */
function ModelPicker({
    work,
    cell,
    follow,
    title,
    ownThumb,
    onClose
}: {
    work: EnemyEdit;
    cell: AssemblyCell | null;
    follow: string;
    title: string;
    ownThumb: string | null;
    onClose: () => void;
}) {
    const profile = work.sources.profile,
        current = cell ? work.regionModel(cell.list, cell.region) : null;
    const ownEntry = work.sources.visualLibrary.entries.find(entry => entry.actorId === work.currentPrototype().rig.actorId) ?? null;
    const choices = work
        .modelChoices()
        .map(row => {
            const entry = enemyEntryForModel(work.sources.visualLibrary, row.model, ownEntry) ?? row.entry;
            return {...row, entry, name: appearanceModelName(entry, profile)};
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    const choose = (model: string | null) => {
        if (!cell) return;
        guardOf(work)(() => work.setRegionModel(cell.list, cell.region, model));
        onClose();
    };
    const tile = (key: string, name: string, thumb: ReactNode, on: boolean, pick: () => void) => (
        <button
            key={key}
            type="button"
            onClick={pick}
            aria-pressed={on}
            data-model-choice={key}
            className={cn(
                'relative grid min-w-0 content-start gap-1 rounded-control border bg-raised p-1.5 text-left text-ui-sm outline-none hover:border-line-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent',
                on ? 'border-accent ring-1 ring-accent' : 'border-line'
            )}
        >
            {thumb}
            <span className={cn('min-w-0 truncate', on ? 'font-semibold text-accent-soft-ink' : 'text-fg-1')} title={name}>
                {name}
            </span>
            {on && <Check aria-hidden="true" className="absolute top-1 right-1 size-4 rounded-full bg-accent p-0.5 text-accent-contrast" />}
        </button>
    );
    return (
        <DialogShell
            open={!!cell}
            onOpenChange={open => {
                if (!open) onClose();
            }}
            size="lg"
            title={title}
        >
            <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2" data-model-picker="">
                {tile(
                    'follow',
                    follow,
                    <span className="grid aspect-square w-full place-items-center overflow-hidden rounded-key border border-dashed border-line-strong bg-stage-3d">
                        {ownThumb ? (
                            <img src={ownThumb} alt="" className="size-full object-contain opacity-80" />
                        ) : (
                            <Layers aria-hidden="true" className="size-8 text-fg-4" />
                        )}
                    </span>,
                    current === null,
                    () => choose(null)
                )}
                {choices.map(row =>
                    tile(row.model, row.name, <Thumb src={thumbOf(row.entry)} className="aspect-square size-auto w-full" />, current === row.model, () =>
                        choose(row.model)
                    )
                )}
            </div>
        </DialogShell>
    );
}

/** 选中那一块的外形与材质来源，两行；改过的有一个一键还原。 */
function AssemblyRows({work, assembly}: {work: EnemyEdit; assembly: ReturnType<typeof useAssembly>}) {
    const region = work.appearanceRegion();
    const anyChanged = ASSEMBLY_REGIONS.some(row => work.regionModel('parts', row) !== null || work.regionModel('materials', row) !== null);
    return (
        <PanelSection
            title={t('enemy.assembly.title')}
            help={t('enemy.assembly.help')}
            data-appearance-scope="part"
            {...editorField('appearance:part')}
            data-field-ids={[enemyControlIds('appearance', 'parts'), enemyControlIds('appearance', 'materials')].join(' ')}
            actions={
                anyChanged ? (
                    <IconButton
                        variant="destructive-ghost"
                        size="icon-xs"
                        label={t('enemy.assembly.reset')}
                        icon={<RotateCcw />}
                        data-action="assembly-reset"
                        onClick={() =>
                            guardOf(work)(() => {
                                for (const row of ASSEMBLY_REGIONS)
                                    for (const list of ['parts', 'materials'] as const)
                                        if (work.regionModel(list, row) !== null) work.setRegionModel(list, row, null);
                            })
                        }
                    />
                ) : undefined
            }
        >
            {region ? (
                (['parts', 'materials'] as const).map(list => (
                    <div key={list} className="grid min-w-0 gap-1 pb-1">
                        <span className="text-ui-sm font-medium text-fg-2">{assembly.listLabel(list)}</span>
                        {assembly.cell({list, region})}
                    </div>
                ))
            ) : (
                <PanelWarning tone="info">{t('enemy.placementUnavailable')}</PanelWarning>
            )}
        </PanelSection>
    );
}

// ---- 摆放 ----

/** 选中那一块的位置、朝向与缩放精确值：整只相对原位，选中的肢体或肿瘤相对整只。拖动在模型上用 W / E / R。 */
function PlacementBody({work}: {work: EnemyEdit}) {
    const target = work.placementTarget(),
        region = target ?? 'full';
    // 作者输入的角度原样显示。四元数反推欧拉角在 Y 超过 ±90° 时会换成另一组等价角度，失焦时再拿那组 X/Z
    // 和作者的 Y 拼起来提交，朝向就被改错了。输入后还没换成别的作品样子时时间戳不变；撤销、重置改掉朝向时才从作品反推。
    const live = work.ui.stageTransform,
        local = live?.target === region ? live.value : work.appearanceTransform(region),
        stamp = work.draft.updatedAt;
    const [typed, setTyped] = useState<{region: EnemyPlacementTarget; angles: XYZValue; stamp: number | undefined} | null>(null);
    const rotation =
        typed && typed.region === region && ((!live && typed.stamp === stamp) || sameRotation(toQuaternion(typed.angles), local.rotation))
            ? typed.angles
            : degrees(local.rotation);
    const write = (next: ResourceTransform) => {
        try {
            work.applyAppearanceTransform(region, next);
        } catch (error) {
            work.ui.report(error);
        }
    };
    const update = (kind: 'position' | 'rotation' | 'scale', value: XYZValue, label: string) => {
        if (!value.every(Number.isFinite)) return;
        if (kind === 'scale' && value.some(axis => axis === 0)) {
            notify(t('enemy.valueRefused', {field: label, reason: t('enemy.refused.zeroScale')}), {type: 'warning', id: 'enemy-number-refused'});
            return;
        }
        const next = deepCopyForgeJson(local);
        if (kind === 'rotation') {
            setTyped({region, angles: value, stamp});
            next.rotation = toQuaternion(value);
        } else next[kind] = value;
        write(next);
    };
    const identity = identityTransform();
    return (
        <div className="grid min-w-0 gap-0.5" data-enemy-placement="" data-placement-slot={target ?? 'none'}>
            {enemySurfaceFields('placement')
                .filter(definition => definition.editor.control !== 'part')
                .map(definition => {
                    const label = enemyFieldText(definition);
                    if (definition.type === 'boolean')
                        return (
                            <PropertyRow key={definition.id} label={label} help={enemyFieldHelp(definition) || undefined} data-field-ids={definition.id}>
                                <PropertyText>{t(definition.editor.default === true ? 'enemy.value.enabled' : 'enemy.value.disabled')}</PropertyText>
                            </PropertyRow>
                        );
                    const kind = definition.editor.control as 'position' | 'rotation' | 'scale',
                        value = kind === 'rotation' ? rotation : ([...local[kind]] as XYZValue);
                    const original: XYZValue = kind === 'scale' ? [1, 1, 1] : [0, 0, 0];
                    const edited =
                        kind === 'rotation' ? !sameRotation(local.rotation, identity.rotation) : local[kind].some((axis, index) => axis !== original[index]);
                    return (
                        <div
                            key={definition.id}
                            data-placement-kind={kind}
                            {...editorField('placement:' + kind)}
                            data-field-ids={enemyControlIds('placement', kind)}
                            className="min-w-0 rounded-control"
                        >
                            <PropertyRow
                                label={label}
                                help={enemyFieldHelp(definition) || undefined}
                                width="wide"
                                changed={edited}
                                original={original.map(numberText).join(' / ')}
                                restoreLabel={t('enemy.restoreField', {field: label})}
                                onRestore={() => {
                                    const next = deepCopyForgeJson(local);
                                    next[kind] = deepCopyForgeJson(identity[kind]) as never;
                                    if (kind === 'rotation') setTyped(null);
                                    write(next);
                                }}
                            >
                                <XYZField
                                    inline
                                    disabled={!!live}
                                    value={value}
                                    onValueChange={next => update(kind, next, label)}
                                    step={definition.editor.step!}
                                    format={{maximumFractionDigits: 3, useGrouping: false}}
                                />
                            </PropertyRow>
                        </div>
                    );
                })}
        </div>
    );
}

/** 位置、旋转、缩放直接在右栏里改（拖数值、点步进、或在画布上拖手柄），预览立即跟着变；完整的说明在 ⓘ 里。 */
function PlacementSection({work}: {work: EnemyEdit}) {
    const part = work.activePart(),
        target = work.placementTarget(),
        changed = !!target && work.placed(target);
    const title = t('enemy.placementTitle', {part: partName(part)});
    return (
        <PanelSection
            title={title}
            help={t('enemy.partPlacementRuntimeBoundary')}
            data-enemy-content="placement"
            {...editorField('appearance:placement')}
            actions={
                changed ? (
                    <IconButton
                        size="icon-xs"
                        label={t('enemy.restoreField', {field: title})}
                        icon={<RotateCcw />}
                        data-action="placement-reset"
                        onClick={() => {
                            if (target) work.applyAppearanceTransform(target, identityTransform());
                        }}
                    />
                ) : undefined
            }
        >
            {target ? <PlacementBody work={work} /> : <p className="m-0 py-1 text-ui-sm text-fg-3">{t('enemy.placementUnavailable')}</p>}
        </PanelSection>
    );
}

/** 选中部位的颜色、发光与不透明度（0 是这一块不画，肉瘤也算一个部位）：和位置放在一起。没单独设过就沿用整只并标出来，单独设过以部位的值为准，一键交还给整只。 */
function PartLookSection({work, part}: {work: EnemyEdit; part: EnemyPartId}) {
    return (
        <PanelSection
            title={t('enemy.partLook.title')}
            help={t('enemy.partLook.help')}
            data-enemy-content="part-look"
            {...editorField('appearance:look')}
            data-field-ids={enemyControlIds('appearance', 'look')}
        >
            <ModelLookFields
                look={work.partLook(part)}
                inherited={work.wholeLook()}
                restoreLabel={field => t('enemy.restoreField', {field})}
                onChange={next => guardOf(work)(() => work.setPartLook(part, next))}
                fieldId={row => ({...editorField('appearance:look:' + row)})}
            />
        </PanelSection>
    );
}

// ---- 整只的样子 ----

/** 命中材质、敌人类型、原版款式与隐形、整体颜色（连同亮度）。 */
function WholeLook({work}: {work: EnemyEdit}) {
    const prototype = work.currentPrototype(),
        guard = guardOf(work);
    const customization = nativeParameter(work, CUSTOMIZATION_ID),
        hitMaterial = prototype.parameters.find(parameter => parameter.id === ENEMY_MATERIAL_ID);
    const enemyType = nativeParameter(work, 'enemyData.EnemyType');
    return (
        <div className="grid min-w-0 gap-0.5" data-appearance-scope="whole">
            {hitMaterial && <ParameterRow work={work} parameter={hitMaterial} />}
            {enemyType && <ParameterRow work={work} parameter={enemyType} />}
            {customization && <ParameterRow work={work} parameter={customization} />}
            {customization && (
                <div data-appearance-invisible="" {...editorField('appearance:invisible')} className="min-w-0 rounded-control">
                    <PropertyRow label={t('enemy.invisible')} help={t('enemy.invisibleHelp')}>
                        <Switch inline checked={work.invisible()} onCheckedChange={on => guard(() => work.setInvisible(on))} />
                    </PropertyRow>
                </div>
            )}
            <div
                data-appearance-tint-color=""
                {...editorField('appearance:tint')}
                data-field-ids={enemyControlIds('appearance', 'look')}
                className="min-w-0 rounded-control"
            >
                <ModelLookFields
                    whole
                    look={work.partLook('full')}
                    restoreLabel={field => t('enemy.restoreField', {field})}
                    onChange={next => guard(() => work.setPartLook('full', next))}
                    fieldId={row => ({...editorField('appearance:look:' + row)})}
                />
            </div>{' '}
        </div>
    );
}

// ---- 材质数值 ----

/** 材质数值属性：支持的属性清单跟着实际用到的材质来源，不猜着色器名。 */
function FloatsBody({work}: {work: EnemyEdit}) {
    const entries = work.draft.appearance?.materialFloats ?? [];
    const [pendingDraft, setPendingDraft] = useState<EnemyMaterialPropertyDraft | null>(null);
    const {fields, supported} = work.supportedMaterialFloats(),
        available = supported.filter(property => !entries.some(entry => entry.name === property.name));
    const scope = JSON.stringify([fields.map(({model, source}) => [model, source]), supported.map(({name, values, baseline}) => [name, values, baseline])]);
    const currentDraft = materialPropertyDraftForScope(pendingDraft, scope),
        pending = currentDraft?.name ?? '',
        pendingValue = currentDraft?.value ?? null;
    const pendingProperty = available.find(property => property.name === pending);
    const commit = (next: EnemyMaterialFloat[]) => guardOf(work)(() => work.setMaterialFloats(next));
    const valueLabel = t('enemy.materialFloat.value'),
        unit = t('enemy.materialFloat.unitUnknown');
    const add = () => {
        if (!pendingProperty || pendingValue === null || !Number.isFinite(pendingValue)) return;
        commit([...entries, {name: pendingProperty.name, value: pendingValue}]);
        setPendingDraft(null);
    };
    return (
        <div
            {...editorField('appearance:materialFloats')}
            data-appearance-material-floats=""
            data-field-ids={enemyControlIds('appearance', 'materialFloats')}
            className="grid min-w-0 gap-1 rounded-control"
        >
            {!supported.length && <PanelWarning data-material-properties-unavailable="">{t('enemy.materialFloat.unavailable')}</PanelWarning>}
            {entries.map((entry, index) => {
                const property = supported.find(row => row.name === entry.name);
                return (
                    <div key={entry.name} data-material-float={index} className="grid min-w-0 gap-1">
                        <PropertyRow label={enemyMaterialPropertyLabel(entry.name, index)} help={unit} width="wide">
                            <div className="flex min-w-0 items-center gap-1">
                                <NumberField
                                    inline
                                    value={entry.value}
                                    step={0.05}
                                    format={{maximumFractionDigits: 4, useGrouping: false}}
                                    aria-label={`${valueLabel} ${enemyMaterialPropertyLabel(entry.name, index)}`}
                                    onValueChange={next => {
                                        if (next !== null && Number.isFinite(next))
                                            commit(entries.map((row, at) => (at === index ? {...row, value: next} : row)));
                                    }}
                                />
                                <IconButton
                                    variant="destructive-ghost"
                                    size="icon-xs"
                                    label={`${t('enemy.materialFloat.remove')} ${enemyMaterialPropertyLabel(entry.name, index)}`}
                                    icon={<Trash2 />}
                                    onClick={() => commit(entries.filter((_, at) => at !== index))}
                                />
                            </div>
                        </PropertyRow>
                        {!property && <PanelWarning>{t('enemy.materialFloat.unsupportedSaved')}</PanelWarning>}
                    </div>
                );
            })}
            {!entries.length && !!supported.length && <p className="m-0 py-1 text-ui-sm text-fg-3">{t('enemy.none')}</p>}
            {!!available.length && (
                <form
                    className="grid min-w-0 gap-1 border-t border-line pt-2"
                    onSubmit={event => {
                        event.preventDefault();
                        add();
                    }}
                >
                    <PropertyRow label={t('enemy.materialFloat.choose')} width="wide" help={unit}>
                        <SelectField
                            inline
                            searchable
                            label={t('enemy.materialFloat.choose')}
                            value={pending}
                            items={available.map((property, index) => ({
                                value: property.name,
                                label: enemyMaterialPropertyLabel(property.name, index),
                                hint: unit
                            }))}
                            onValueChange={name => setPendingDraft({scope, name, value: available.find(property => property.name === name)?.baseline ?? null})}
                        />
                    </PropertyRow>
                    {pendingProperty && (
                        <PropertyRow
                            label={valueLabel}
                            width="wide"
                            help={t('enemy.materialFloat.observed', {values: pendingProperty.values.map(numberText).join(' / ')})}
                        >
                            <div className="flex min-w-0 items-center gap-1">
                                <NumberField
                                    inline
                                    value={pendingValue}
                                    step={0.05}
                                    format={{maximumFractionDigits: 4, useGrouping: false}}
                                    onValueChange={value => setPendingDraft({scope, name: pending, value})}
                                />
                                <IconButton
                                    type="submit"
                                    size="icon-sm"
                                    label={t('enemy.materialFloat.add')}
                                    icon={<Plus />}
                                    data-action="material-float-add"
                                    disabled={pendingValue === null}
                                />
                            </div>
                        </PropertyRow>
                    )}
                </form>
            )}
        </div>
    );
}

/** 材质数值：就在右栏里，一项一行加一个添加表单。 */
function FloatsSection({work}: {work: EnemyEdit}) {
    const entries = work.draft.appearance?.materialFloats ?? [],
        title = t('enemy.materialFloat.title');
    return (
        <PanelSection
            title={title}
            help={t('enemy.materialFloat.help')}
            count={entries.length || undefined}
            data-enemy-content="floats"
            actions={
                entries.length ? (
                    <IconButton
                        variant="destructive-ghost"
                        size="icon-xs"
                        label={t('enemy.restoreField', {field: title})}
                        icon={<RotateCcw />}
                        onClick={() => guardOf(work)(() => work.setMaterialFloats([]))}
                    />
                ) : undefined
            }
        >
            <FloatsBody work={work} />
        </PanelSection>
    );
}

// ---- 发光 ----

/** 发光：默认颜色与过渡时间（外观拼装里的值）、各状态的颜色（Forge 字段）。 */
function GlowBody({work}: {work: EnemyEdit}) {
    const prototype = work.currentPrototype(),
        appearance = work.draft.appearance,
        glow = appearance?.glowColor,
        guard = guardOf(work);
    const sourceId = sourceEnemyId(prototype, work.draft.sourceVariant);
    const glowBaseline = vanillaEnemyField(sourceId, 'enemy.forge.eec.Model.Glow.DefaultColor');
    const originalGlow = glowBaseline?.value as number[] | undefined;
    const transitionBaseline = vanillaEnemyField(sourceId, 'enemy.forge.eec.Model.Glow.Transition');
    const originalTransition = transitionBaseline?.value;
    const glowTransition = appearance?.glowTransition ?? (typeof originalTransition === 'number' ? originalTransition : undefined);
    const glowField = enemyField('enemy.forge.eec.Model.Glow.DefaultColor'),
        glowLabel = enemyFieldText(glowField),
        transitionLabel = enemyFieldText(enemyField('enemy.forge.eec.Model.Glow.Transition'));
    const shown = glow ?? originalGlow;
    const states = enemyForgeFields().filter(field => field.group === 'glow' && forgeFieldShown(work, field));
    return (
        <div className="grid min-w-0 gap-0.5" data-appearance-scope="glow">
            <div
                data-appearance-glow=""
                {...editorField('appearance:glow')}
                data-field-ids={[enemyControlIds('appearance', 'glowColor'), enemyControlIds('appearance', 'glowTransition')].join(' ')}
                className="grid min-w-0 gap-0.5 rounded-control"
                onFocusCapture={() => work.ui.setGlowState(null)}
                onPointerDownCapture={() => work.ui.setGlowState(null)}
            >
                <PropertyRow
                    label={glowLabel}
                    help={fieldHelp([enemyFieldHelp(glowField)], [{label: '', original: glowBaseline, color: true}])}
                    changed={!!glow}
                    original={originalGlow ? toHex(originalGlow) : vanillaInlineText(glowBaseline)}
                    width="wide"
                    restoreLabel={t('enemy.restoreField', {field: glowLabel})}
                    onRestore={() => guard(() => work.setGlow(null, null))}
                >
                    {shown ? (
                        <ColorField
                            label={glowLabel}
                            value={[...shown]}
                            edited={!!glow}
                            valid={value => [3, 4].includes(value.length) && acceptColor(value, glowLabel)}
                            onCommit={next =>
                                guard(() => {
                                    const same = jsonEqual(next, originalGlow);
                                    work.setGlow(same ? null : (next as [number, number, number, number]), same ? null : undefined);
                                })
                            }
                        />
                    ) : (
                        <PendingValue original={glowBaseline} />
                    )}
                </PropertyRow>
                <PropertyRow
                    label={transitionLabel}
                    help={fieldHelp([], [{label: '', original: transitionBaseline}])}
                    changed={appearance?.glowTransition !== undefined}
                    original={typeof originalTransition === 'number' ? numberText(originalTransition) + ' s' : vanillaInlineText(transitionBaseline)}
                    restoreLabel={t('enemy.restoreField', {field: transitionLabel})}
                    onRestore={() => {
                        if (shown) guard(() => work.setGlow(glow ?? null, null));
                    }}
                >
                    <NumberField
                        inline
                        value={glowTransition ?? null}
                        step={0.1}
                        largeStep={1}
                        format={{maximumFractionDigits: 2, useGrouping: false}}
                        unit="s"
                        disabled={!shown}
                        onValueChange={next => {
                            if (next !== null && shown && acceptNumber(GLOW_TRANSITION_RULE(), next, transitionLabel))
                                guard(() => work.setGlow(shown as [number, number, number, number], next));
                        }}
                    />
                </PropertyRow>
            </div>
            {/* 点一个状态的发光色，预览就换成那个状态的颜色。 */}
            {states.map(field => (
                <div
                    key={field.path}
                    data-glow-state={field.path}
                    data-glow-previewing={work.ui.glowState === field.path ? '' : undefined}
                    onFocusCapture={() => work.ui.setGlowState(field.path)}
                    onPointerDownCapture={() => work.ui.setGlowState(field.path)}
                >
                    <ForgeRow work={work} field={field} />
                </div>
            ))}
        </div>
    );
}

/** 整只的默认发光（颜色、过渡、各状态的颜色）：就在检查器里。这只敌人没有可改的发光时整段不出现。 */
function GlowSection({work}: {work: EnemyEdit}) {
    const appearance = work.draft.appearance,
        glow = appearance?.glowColor;
    const states = enemyForgeFields().filter(field => field.group === 'glow');
    const edited = !!glow || appearance?.glowTransition !== undefined || enemyForgeGroupEdited(work.draft.forgeFields, ['glow']);
    const baseline = vanillaEnemyField(sourceEnemyId(work.currentPrototype(), work.draft.sourceVariant), 'enemy.forge.eec.Model.Glow.DefaultColor');
    if (!states.length && !glow && !Array.isArray(baseline?.value)) return null;
    return (
        <PanelSection
            title={t('enemy.glow.title')}
            data-enemy-content="glow"
            actions={
                edited ? (
                    <IconButton
                        variant="destructive-ghost"
                        size="icon-xs"
                        label={t('enemy.restoreField', {field: t('enemy.glow.title')})}
                        icon={<RotateCcw />}
                        onClick={() =>
                            guardOf(work)(() => {
                                work.setGlow(null, null);
                                work.setForgeFields(states.map(field => ({block: field.block, path: field.path, value: undefined})));
                            })
                        }
                    />
                ) : undefined
            }
        >
            <GlowBody work={work} />
        </PanelSection>
    );
}

/** 图案的示意：一步一根竖条，高度是亮度；- 是停顿，+ 把前一步多留一格。 */
function patternSteps(pattern: string): number[] {
    const steps: number[] = [];
    for (const char of pattern) {
        if (char === '+') {
            if (steps.length) steps.push(steps[steps.length - 1]!);
        } else if (char === '-') steps.push(0);
        else if (char === 'f' || char === 'F') steps.push(1);
        else if (/[0-9]/.test(char)) steps.push(Number(char) / 10);
    }
    return steps;
}
function PatternStrip({pulse}: {pulse: EnemyGlowPulse}) {
    const steps = patternSteps(pulse.pattern).slice(0, 32),
        hex = toHex(pulse.color);
    return (
        <span aria-hidden="true" className="flex h-4 shrink-0 items-end gap-px" data-pulse-strip={steps.length}>
            {steps.map((level, index) => (
                <span
                    key={index}
                    className="w-1 rounded-[1px]"
                    style={{height: `${Math.max(2, level * 16)}px`, background: level ? hex : 'var(--color-line)'}}
                />
            ))}
        </span>
    );
}

// ---- 脉冲 ----

/**
 * 脉冲发光：列表里一段一行（色样、图案示意、时长、在哪些状态里播），点一行在同一个弹窗里进入这一段的编辑，标题栏「＋」加一段。
 * 图案按模组的写法：0–9 是亮度 0.0–0.9，f 是全亮，- 是停顿，+ 把前一步多留一格；至少两步。每一段要选至少一个状态。
 */
const pulseName = (index: number) => t('enemy.pulse.entry', {index: index + 1});
/** 脉冲发光一段一行，点一行在右边改这一段；「＋」加一段。底部栏「脉冲」页。 */
export function PulsesTable({work}: {work: EnemyEdit}) {
    const [selected, setSelected] = useState<number | null>(null),
        pulses = work.draft.appearance?.pulses ?? [];
    const flags = enemySurfaceFields('appearance', 'pulses').filter(field => field.type === 'boolean');
    const target = enemyField('enemy.forge.eec.Model.Glow.PulseEffects.Target'),
        colorLabel = enemyFieldText(enemyField('enemy.forge.eec.Model.Glow.PulseEffects.GlowColor'));
    const patternLabel = enemyFieldText(enemyField('enemy.forge.eec.Model.Glow.PulseEffects.GlowRawPattern')),
        durationLabel = enemyFieldText(enemyField('enemy.forge.eec.Model.Glow.PulseEffects.Duration'));
    const commit = (next: EnemyGlowPulse[]) => guardOf(work)(() => work.setPulses(next));
    const change = (index: number, patch: Partial<EnemyGlowPulse>) =>
        commit(
            pulses.map((row, at) => {
                if (at !== index) return row;
                const next = {...row, ...patch};
                for (const key of ['alwaysPulse', 'keepOnDead', 'randomizeTime'] as const) if (!next[key]) delete next[key];
                return next;
            })
        );
    const patternProblem = (text: string) => {
        const code = glowPatternProblem(text);
        return code ? t('enemy.pulse.patternProblem.' + code) : null;
    };
    const modeText = (mode: string) => enemyOptionText(target.editor.options!.find(option => option.value === mode)!);
    const remove = (index: number) => {
        const removed = pulses[index]!;
        commit(pulses.filter((_, at) => at !== index));
        setSelected(null);
        showUndoToast({
            message: t('enemy.pulse.removed', {name: pulseName(index)}),
            undoLabel: t('common.action.undo'),
            onUndo: () => guardOf(work)(() => work.reinsertPulse(index, removed))
        });
    };
    const editing = selected !== null && selected < pulses.length ? selected : null,
        current = editing === null ? undefined : pulses[editing];
    const add = () =>
        guardOf(work)(() => {
            work.setPulses([...pulses, {color: [1, 1, 1], pattern: 'f0', duration: 1, modes: ['Agressive']}]);
            setSelected(pulses.length);
        });
    const editor =
        current && editing !== null ? (
            <div data-pulse={editing} className="grid min-w-0 content-start gap-0.5">
                <PropertyRow label={colorLabel} width="wide">
                    <ColorField
                        label={`${pulseName(editing)} ${colorLabel}`}
                        value={[...current.color]}
                        valid={value => acceptColor(value, colorLabel)}
                        onCommit={next => change(editing, {color: [next[0]!, next[1]!, next[2]!]})}
                    />
                </PropertyRow>
                <PropertyRow label={patternLabel} width="wide">
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                        <CommitInput
                            value={current.pattern}
                            label={patternLabel}
                            problem={patternProblem}
                            commit={pattern => change(editing, {pattern})}
                            className="font-mono"
                        />
                        <PatternStrip pulse={current} />
                    </div>
                </PropertyRow>
                <PropertyRow label={durationLabel}>
                    <NumberField
                        inline
                        value={current.duration}
                        step={0.1}
                        largeStep={1}
                        format={{maximumFractionDigits: 2, useGrouping: false}}
                        unit="s"
                        onValueChange={next => {
                            if (next !== null && acceptNumber(PULSE_DURATION_RULE(), next, durationLabel)) change(editing, {duration: next});
                        }}
                    />
                </PropertyRow>
                <div className="mt-2 text-ui-sm font-semibold text-fg-2">{enemyFieldText(target)}</div>
                <div role="group" aria-label={enemyFieldText(target)} className="flex min-w-0 flex-wrap gap-1" data-pulse-modes="">
                    {ENEMY_PULSE_MODES().map(mode => {
                        const on = current.modes.includes(mode),
                            last = on && current.modes.length === 1;
                        return (
                            <button
                                key={mode}
                                type="button"
                                aria-pressed={on}
                                disabled={last}
                                title={last ? t('enemy.pulse.lastMode') : undefined}
                                onClick={() =>
                                    change(editing, {modes: ENEMY_PULSE_MODES().filter(item => (item === mode ? !on : current.modes.includes(item)))})
                                }
                                className={cn(
                                    'inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-ui-sm outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent disabled:cursor-not-allowed',
                                    on ? 'border-accent bg-accent-soft text-accent-soft-ink' : 'border-line bg-raised text-fg-2 hover:bg-hover'
                                )}
                            >
                                {on && <Check aria-hidden="true" className="size-3.5" />}
                                {modeText(mode)}
                            </button>
                        );
                    })}
                </div>
                <div className="mt-2" />
                {flags.map(field => {
                    const key = field.editor.component as 'alwaysPulse' | 'keepOnDead' | 'randomizeTime';
                    return (
                        <PropertyRow key={key} label={enemyFieldText(field)} help={enemyFieldHelp(field) || undefined}>
                            <Switch
                                inline
                                checked={current[key] === true}
                                onCheckedChange={checked => change(editing, {[key]: checked || undefined} as Partial<EnemyGlowPulse>)}
                            />
                        </PropertyRow>
                    );
                })}
                <div className="mt-3 flex justify-end">
                    <Button variant="destructive-ghost" size="sm" data-action="pulse-remove" onClick={() => remove(editing)}>
                        <Trash2 />
                        {t('enemy.pulse.remove')}
                    </Button>
                </div>
            </div>
        ) : null;
    const list = (
        <div
            {...editorField('appearance:pulses')}
            data-appearance-pulses=""
            data-field-ids={enemyControlIds('appearance', 'pulses')}
            className="grid min-w-0 gap-1 rounded-control"
        >
            {!pulses.length && (
                <div className="flex items-center gap-2 py-2 text-ui-sm text-fg-3">
                    <span>{t('enemy.pulse.empty')}</span>
                    <Button variant="outline" size="sm" data-action="pulse-add" onClick={add}>
                        <Plus />
                        {t('enemy.pulse.add')}
                    </Button>
                </div>
            )}
            {pulses.map((pulse, index) => (
                <div
                    key={index}
                    data-pulse-row={index}
                    className="group/pulse flex min-w-0 items-center gap-1 rounded-control border border-line bg-raised pr-0.5"
                >
                    <button
                        type="button"
                        aria-pressed={editing === index}
                        onClick={() => setSelected(index)}
                        title={t('enemy.pulse.edit', {name: pulseName(index)})}
                        className="grid min-w-0 flex-1 gap-0.5 rounded-control border-0 bg-transparent px-1.5 py-1 text-left outline-none hover:bg-hover aria-pressed:bg-accent-soft focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                    >
                        <span className="flex min-w-0 items-center gap-1.5 text-ui-sm">
                            <ColorSwatch value={pulse.color} />
                            <span className="font-medium text-fg-1">{pulseName(index)}</span>
                            <PatternStrip pulse={pulse} />
                            <span className="ml-auto shrink-0 tabular-nums text-fg-3">{numberText(pulse.duration)} s</span>
                        </span>
                        <span className="min-w-0 truncate text-label text-fg-3">{pulse.modes.map(modeText).join(t('enemy.listSeparator'))}</span>
                    </button>
                    <IconButton
                        variant="destructive-ghost"
                        size="icon-xs"
                        label={`${t('enemy.pulse.remove')} ${pulseName(index)}`}
                        icon={<Trash2 />}
                        onClick={() => remove(index)}
                    />
                </div>
            ))}
            {pulses.length > 0 && (
                <Button variant="ghost" size="sm" className="justify-self-start" data-action="pulse-add" onClick={add}>
                    <Plus />
                    {t('enemy.pulse.add')}
                </Button>
            )}
        </div>
    );
    return (
        <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]" data-enemy-pulses="">
            {list}
            {editor}
        </div>
    );
}

// ---- 一页 ----

const prototypeNameOf = (work: EnemyEdit) => {
    const entry = work.sources.visualLibrary.entries.find(row => row.actorId === work.currentPrototype().rig.actorId);
    return entry ? appearanceModelName(entry, work.sources.profile) : work.draft.name;
};

/** 「外观」一页：选中部位时只有它的外形、材质与摆放；整只时再加上整体的样子。 */
export function AppearancePanelBody({work}: {work: EnemyEdit}) {
    const part = work.activePart(),
        region = work.appearanceRegion(),
        assembly = useAssembly(work);
    const leftover = leftoverSection(work, 'appearance', [
        ...MARKER_LAYOUT,
        {id: 'markerIcon', entries: ['forge.eec.Model.Marker.Icon']},
        {id: 'placed', entries: ['enemyData.EnemyType']}
    ]);
    return (
        <PanelBody className="relative" {...editorField('group:appearance')} data-appearance-region={region ?? 'none'} data-enemy-group="appearance">
            <PanelSection title={t('enemy.content.model')} data-enemy-content="model">
                {work.appearanceAssembles() ? (
                    <AssemblyRows work={work} assembly={assembly} />
                ) : (
                    <Tooltip>
                        <TooltipTrigger
                            render={
                                <Button variant="outline" aria-disabled="true" className="w-full opacity-50" data-assembly-unavailable="">
                                    {t('enemy.assembly.title')}
                                </Button>
                            }
                        />
                        <TooltipContent>{t('enemy.assembly.unavailable', {name: prototypeNameOf(work)})}</TooltipContent>
                    </Tooltip>
                )}
            </PanelSection>
            <PlacementSection work={work} />
            {part && <PartLookSection work={work} part={part} />}
            {!part && (
                <>
                    <PanelSection title={t('enemy.content.material')} data-enemy-content="material">
                        <WholeLook work={work} />
                    </PanelSection>
                    <GlowSection work={work} />
                    <MarkerSection work={work} />
                    <TrackerSection work={work} />
                    <FloatsSection work={work} />
                    <PanelSection data-enemy-content="effects">{leftover && <SectionView work={work} section={leftover} />}</PanelSection>
                </>
            )}
            {assembly.picker}
        </PanelBody>
    );
}
