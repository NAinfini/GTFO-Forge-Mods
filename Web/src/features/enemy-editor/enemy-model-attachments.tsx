// 挂上的部件：挂在敌人某个部位上的装饰、护甲、弱点或普通命中模型。它在「组成」里是那个部位下面的一行，选中时右栏是它的
// 挂在哪个部位、位置旋转大小（直接在右栏里改，画布上也能拖手柄）、颜色与发光、被打中时的样子；
// 部位参数弹窗里有命中设置的那几个也各占一张卡片。
import * as React from 'react';
import type {ReactNode} from 'react';
import {Box, Component, Plus, X} from 'lucide-react';
import type {EnemyModelAttachment, EnemyModelHit, EnemyReplaceablePart} from '../../forge/model-assembly.ts';
import {defaultEnemyModelHit, ENEMY_REPLACEABLE_PARTS, enemyAttachmentHittable, enemyAttachmentLimbs, maximumCrackStages} from '../../forge/model-assembly.ts';
import {nativeEnemyLimbCount} from '../../forge/enemy/enemy-native-limbs.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {NumberField} from '../../shared/ui/number-field.tsx';
import {PanelBody, PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {Slider} from '../../shared/ui/slider.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {AttachmentTransformFields, ReplacesField} from '../../shared/editor/model-attachment-fields.tsx';
import {ModelLookFields} from '../../shared/editor/model-appearance-fields.tsx';
import {modelAttachmentSourceName} from '../../shared/editor/model-source-picker.tsx';
import {deformRefusalText, ENEMY_DIALOGS, type EnemyEdit} from './enemy-editing.ts';

const hitItems = [
    {value: 'normal', label: () => t('enemy.modelAttachment.normal')},
    {value: 'armor', label: () => t('enemy.modelAttachment.armor')},
    {value: 'weakpoint', label: () => t('enemy.modelAttachment.weakpoint')}
];
const attachmentHittable = enemyAttachmentHittable;
/** 命中方式的说法：没设置时按普通部位受击；随骨骼变形的皮由它盖住的原版身体受击。 */
export const hitText = (row: EnemyModelAttachment) =>
    attachmentHittable(row) ? hitItems.find(item => item.value === (row.hit?.type ?? 'normal'))!.label() : t('enemy.modelAttachment.skinHit');
export const attachmentName = (row: EnemyModelAttachment) => modelAttachmentSourceName(row.source);
export function AttachmentIcon({row}: {row: EnemyModelAttachment}) {
    return row.source.kind === 'composed' ? (
        <Component aria-hidden="true" className="size-3.5 text-model-ink" />
    ) : (
        <Box aria-hidden="true" className="size-3.5 text-model-ink" />
    );
}

/** 挂在哪个部位：整只与这只敌人的各部位；模型还没加载好时找不到骨骼，不让改。 */
function HostRow({work, row}: {work: EnemyEdit; row: EnemyModelAttachment}) {
    const label = t('enemy.composition.hostedOn'),
        current = work.attachmentHost(row) ?? '';
    const items = work.hostChoices();
    if (current.startsWith('limb:') && !items.some(item => item.value === current))
        items.push({value: current, label: work.limbHostName(Number(current.slice('limb:'.length)))});
    return (
        <PropertyRow label={label} help={t('enemy.composition.hostedOnHelp')} {...editorField('attachment.' + row.id + '.host')}>
            <SelectField
                inline
                label={label}
                value={current}
                items={items}
                onValueChange={value => {
                    try {
                        work.reattach([row.id], value || null);
                    } catch (error) {
                        work.ui.report(error);
                    }
                }}
            />
        </PropertyRow>
    );
}

/** 挂在哪一段骨骼：部位之下的细选，选项是模型里真实的骨骼层级；默认是部位的主骨骼。 */
function BoneRow({work, row}: {work: EnemyEdit; row: EnemyModelAttachment}) {
    const choices = work.boneChoices(row);
    if (!choices) return null;
    const label = t('enemy.composition.bone');
    return (
        <>
            <PropertyRow label={label} help={t('enemy.composition.boneHelp')} {...editorField('attachment.' + row.id + '.bone')}>
                <SelectField
                    inline
                    label={label}
                    value={choices.current < 0 ? '' : String(choices.current)}
                    items={choices.items}
                    onValueChange={value => {
                        try {
                            work.reattachBone([row.id], choices.hosts[Number(value)]!);
                        } catch (error) {
                            work.ui.report(error);
                        }
                    }}
                />
            </PropertyRow>
            {choices.current < 0 && <PanelWarning>{t('enemy.composition.boneMissing')}</PanelWarning>}
        </>
    );
}

/** 随骨骼变形：整只原版敌人模型跟着这只敌人自己的骨骼动，而不是挂在一个点上不动。只在两套骨架之间有核对过的
 *  骨骼映射时能打开；不能时开关关着并说明原因，已经打开的仍可关掉。 */
function DeformRow({work, row}: {work: EnemyEdit; row: EnemyModelAttachment}) {
    const label = t('enemy.modelAttachment.deform');
    // 带骨架的导入模型总是跟着骨骼动。
    if (row.skin)
        return (
            <PropertyRow
                label={label}
                help={t('enemy.modelAttachment.skinFollowHelp')}
                {...editorField('attachment.' + row.id + '.deform')}
                data-attachment-deform="skin"
            >
                <Switch inline checked disabled onCheckedChange={() => {}} />
            </PropertyRow>
        );
    const refusal = work.deformRefusal(row);
    const reason = refusal ? deformRefusalText(refusal) : null;
    return (
        <PropertyRow
            label={label}
            help={reason ?? t('enemy.modelAttachment.deformHelp')}
            {...editorField('attachment.' + row.id + '.deform')}
            data-attachment-deform={refusal?.kind ?? 'mapped'}
        >
            <Switch inline checked={!!row.deform} disabled={!row.deform && !!refusal} onCheckedChange={on => work.setDeform(row.id, on)} />
        </PropertyRow>
    );
}

/** 套在骨架上的模型：选一根骨头，调它的位置（米，模型自己的坐标；它下面的骨头和蒙在上面的皮一起动）。髋骨不调，整只的位置用上面的摆放。 */
function SkinOffsetRows({work, row}: {work: EnemyEdit; row: EnemyModelAttachment}) {
    const links = row.skin?.links.slice(1) ?? [],
        [picked, setPicked] = React.useState(0);
    const link = links[Math.min(picked, links.length - 1)];
    if (!link) return null;
    const label = t('enemy.modelAttachment.skinBone'),
        offsetLabel = t('enemy.modelAttachment.skinOffset');
    return (
        <>
            <PropertyRow label={label} help={t('enemy.modelAttachment.skinBoneHelp')} {...editorField('attachment.' + row.id + '.skinBone')}>
                <SelectField
                    inline
                    label={label}
                    value={String(Math.min(picked, links.length - 1))}
                    items={links.map((value, index) => ({value: String(index), label: value.model}))}
                    onValueChange={value => setPicked(Number(value))}
                />
            </PropertyRow>
            <PropertyRow label={offsetLabel} help={t('enemy.modelAttachment.skinOffsetHelp')} width="wide" data-attachment-skin-offset={link.model}>
                <span className="grid w-full min-w-0 grid-cols-3 gap-1">
                    {(['x', 'y', 'z'] as const).map((axis, at) => (
                        <NumberField
                            key={axis}
                            inline
                            value={link.offset[at]!}
                            step={0.01}
                            largeStep={0.1}
                            unit="m"
                            aria-label={offsetLabel + ' ' + axis}
                            format={{maximumFractionDigits: 3, useGrouping: false}}
                            onValueChange={value => {
                                if (value === null) return;
                                const next = [...link.offset] as typeof link.offset;
                                next[at] = value;
                                work.setSkinOffset(row.id, link.model, next);
                            }}
                        />
                    ))}
                </span>
            </PropertyRow>
        </>
    );
}

/** 裂纹阶段：一排百分比，血量降到这些值时出现一档裂纹；从高到低，最多四档，每一档夹在相邻两档之间。 */
function CrackStages({stages, onChange}: {stages: readonly number[]; onChange: (next: number[]) => void}) {
    const last = stages.at(-1),
        next = last === undefined ? 66 : Math.floor(last / 2);
    const canAdd = stages.length < maximumCrackStages && next >= 1;
    return (
        <div data-crack-stages="" className="grid w-full min-w-0 gap-1">
            {stages.map((stage, index) => (
                <div key={index} data-crack-stage={index} className="flex min-w-0 items-center gap-1">
                    <span className="w-14 shrink-0 text-ui-sm text-fg-3">{t('enemy.modelAttachment.crackStage', {number: index + 1})}</span>
                    <NumberField
                        inline
                        value={stage}
                        unit="%"
                        min={(stages[index + 1] ?? 0) + 1}
                        max={(stages[index - 1] ?? 100) - 1}
                        step={1}
                        largeStep={10}
                        format={{maximumFractionDigits: 0, useGrouping: false}}
                        aria-label={t('enemy.modelAttachment.crackStageLabel', {number: index + 1})}
                        onValueChange={value => {
                            if (value !== null && Number.isInteger(value)) onChange(stages.map((old, at) => (at === index ? value : old)));
                        }}
                    />
                    <IconButton
                        variant="destructive-ghost"
                        size="icon-xs"
                        label={t('enemy.modelAttachment.crackRemove', {number: index + 1})}
                        icon={<X />}
                        onClick={() => onChange(stages.filter((_, at) => at !== index))}
                    />
                </div>
            ))}
            <Button
                variant="ghost"
                size="sm"
                className="justify-self-start"
                disabled={!canAdd}
                data-action="crack-add"
                onClick={() => onChange([...stages, next])}
            >
                <Plus />
                {t('enemy.modelAttachment.crackAdd')}
            </Button>
        </div>
    );
}

/** 命中设置的各项：命中方式与顶替的原版部位；再加受伤倍率（弱点、护甲）、血量、能否打坏与裂纹阶段。
 *  随骨骼变形的皮自己不受击，没有这些项。右栏和「部位参数」共用。 */
function attachmentHitRows(work: EnemyEdit, row: EnemyModelAttachment): {id: string; label: string; edited: boolean; render: () => ReactNode}[] {
    if (!attachmentHittable(row)) return [];
    // 套在骨架上的模型的受击块是同一件模型的各个区域：不能单独打坏，也没有裂纹。
    const pieces = !!row.skin;
    const hit = row.hit ?? defaultEnemyModelHit(),
        setHit = (next: EnemyModelHit) => work.updateAttachment(row.id, value => ({...value, hit: next}));
    const typeLabel = t('enemy.modelAttachment.hitType'),
        multiplierLabel = t('enemy.modelAttachment.multiplier'),
        healthLabel = t('enemy.modelAttachment.health');
    const breakLabel = t('enemy.modelAttachment.breakable'),
        crackLabel = t('enemy.modelAttachment.crack'),
        replacesLabel = t('workshop.modelAttachment.replaces');
    const parts = work.partIds() as readonly string[],
        replaceItems = ENEMY_REPLACEABLE_PARTS.filter(part => parts.includes(part)).map(part => ({value: part, label: t(`enemy.part.${part}`)}));
    const rows: {id: string; label: string; edited: boolean; render: () => ReactNode}[] = [
        {
            id: 'type',
            label: typeLabel,
            edited: hit.type !== 'normal',
            render: () => (
                <PropertyRow key="type" label={typeLabel} help={t('enemy.modelAttachment.hitTypeHelp')} {...editorField('attachment.' + row.id + '.hit')}>
                    <SelectField
                        inline
                        label={typeLabel}
                        value={hit.type}
                        items={hitItems.map(item => ({value: item.value, label: item.label()}))}
                        onValueChange={value => setHit({...hit, type: value as EnemyModelHit['type'], multiplier: value === 'normal' ? null : hit.multiplier})}
                    />
                </PropertyRow>
            )
        }
    ];
    rows.push({
        id: 'replaces',
        label: replacesLabel,
        edited: !!row.replaces,
        render: () => (
            <ReplacesField
                key="replaces"
                value={row.replaces}
                parts={replaceItems}
                fieldId={'attachment.' + row.id + '.replaces'}
                onChange={part => work.setReplaces(row.id, part as EnemyReplaceablePart | null)}
            />
        )
    });
    if (hit.type !== 'normal')
        rows.push({
            id: 'multiplier',
            label: multiplierLabel,
            edited: hit.multiplier !== null,
            render: () => (
                <PropertyRow key="multiplier" label={multiplierLabel} help={t('enemy.modelAttachment.multiplierHelp')}>
                    <NumberField
                        inline
                        value={hit.multiplier}
                        min={0}
                        step={0.1}
                        largeStep={1}
                        unit="×"
                        placeholder={t('enemy.modelAttachment.original')}
                        format={{maximumFractionDigits: 3, useGrouping: false}}
                        onValueChange={multiplier => setHit({...hit, multiplier})}
                    />
                </PropertyRow>
            )
        });
    if (pieces)
        rows.push({
            id: 'health',
            label: healthLabel,
            edited: hit.health !== null,
            render: () => (
                <PropertyRow key="health" label={healthLabel} help={t('enemy.modelAttachment.healthHelp')}>
                    <NumberField
                        inline
                        value={hit.health}
                        min={0.001}
                        step={1}
                        placeholder={t('enemy.modelAttachment.followPart')}
                        format={{maximumFractionDigits: 3, useGrouping: false}}
                        onValueChange={health => setHit({...hit, health})}
                    />
                </PropertyRow>
            )
        });
    else
        rows.push(
            {
                id: 'health',
                label: healthLabel,
                edited: hit.health !== null,
                render: () => (
                    <PropertyRow key="health" label={healthLabel} help={t('enemy.modelAttachment.healthHelp')}>
                        <NumberField
                            inline
                            value={hit.health}
                            min={0.001}
                            step={1}
                            placeholder={t('enemy.modelAttachment.followPart')}
                            format={{maximumFractionDigits: 3, useGrouping: false}}
                            onValueChange={health => setHit({...hit, health})}
                        />
                    </PropertyRow>
                )
            },
            {
                id: 'breakable',
                label: breakLabel,
                edited: hit.breakable,
                render: () => (
                    <PropertyRow key="breakable" label={breakLabel} help={t('enemy.modelAttachment.breakableHelp')}>
                        <Switch inline checked={hit.breakable} onCheckedChange={breakable => setHit({...hit, breakable})} />
                    </PropertyRow>
                )
            },
            {
                id: 'crack',
                label: crackLabel,
                edited: hit.crackAt.length > 0,
                render: () => (
                    <PropertyRow key="crack" label={crackLabel} help={t('enemy.modelAttachment.crackHelp')} width="wide" data-attachment-crack="">
                        <CrackStages stages={hit.crackAt} onChange={crackAt => setHit({...hit, crackAt})} />
                    </PropertyRow>
                )
            }
        );
    return rows;
}

/** 「预览裂纹」：拖一下就在画布上看到这个部件裂到第几档（只是看，不进作品）；离开这个部件时回到完好。 */
function CrackPreview({work, row}: {work: EnemyEdit; row: EnemyModelAttachment}) {
    const count = row.hit?.crackAt.length ?? 0,
        setCrack = work.ui.setCrack,
        active = work.ui.crack?.id === row.id ? work.ui.crack.stage : 0;
    React.useEffect(() => () => setCrack(null), [row.id, setCrack]);
    React.useEffect(() => {
        if (active > count) setCrack(count ? {id: row.id, stage: count} : null);
    }, [active, count, row.id, setCrack]);
    if (!count) return null;
    const label = t('enemy.modelAttachment.crackPreview');
    return (
        <PropertyRow label={label} help={t('enemy.modelAttachment.crackPreviewHelp')} width="wide" data-attachment-crack-preview="">
            <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <Slider
                    min={0}
                    max={count}
                    step={1}
                    value={active}
                    thumbLabels={[label]}
                    onValueChange={value => {
                        const next = Array.isArray(value) ? value[0] : value;
                        if (typeof next === 'number') setCrack(next > 0 ? {id: row.id, stage: next} : null);
                    }}
                />
                <span className="min-w-12 text-right text-ui-sm tabular-nums text-fg-3">
                    {active ? t('enemy.modelAttachment.crackStage', {number: active}) : t('enemy.modelAttachment.crackIntact')}
                </span>
            </div>
        </PropertyRow>
    );
}

/** 附加物的模型、挂在哪、摆放与表面；拖动时读同一份临时位姿，松手后读作品。 */
export function AttachmentAppearance({work, row}: {work: EnemyEdit; row: EnemyModelAttachment}) {
    const setLook = (next: EnemyModelAttachment['appearance']) =>
        work.updateAttachment(row.id, value => {
            const {appearance: _old, ...rest} = value;
            return next ? {...rest, appearance: next} : rest;
        });
    const live = work.ui.stageTransform,
        transform = live?.target === 'attachment:' + row.id ? live.value : row.transform;
    return (
        <PanelBody data-enemy-attachment={row.id} {...editorField('appearance:attachment:' + row.id)}>
            <PanelSection>
                <PropertyRow label={t('enemy.modelAttachment.model')} width="wide">
                    <span className="flex min-w-0 items-center justify-end gap-1.5">
                        <PropertyText className="min-w-0 truncate">{attachmentName(row)}</PropertyText>
                        <Button
                            variant="outline"
                            size="sm"
                            data-action="attachment-replace"
                            onClick={() => work.ui.openDialog(ENEMY_DIALOGS.replace, undefined, [row.id])}
                        >
                            {t('enemy.composition.replaceShort')}
                        </Button>
                    </span>
                </PropertyRow>
            </PanelSection>
            <PanelSection title={t('enemy.composition.placeSection')} help={t('enemy.placementFullHelp')}>
                <HostRow work={work} row={row} />
                <BoneRow work={work} row={row} />
                <DeformRow work={work} row={row} />
                <SkinOffsetRows work={work} row={row} />
                <AttachmentTransformFields
                    transform={transform}
                    disabled={!!live}
                    onChange={transform => {
                        try {
                            work.applyStageTransform(`attachment:${row.id}`, transform);
                        } catch (error) {
                            work.ui.report(error);
                        }
                    }}
                />
            </PanelSection>
            <PanelSection title={t('enemy.partLook.title')} help={t('enemy.partLook.attachmentHelp')} data-enemy-content="attachment-look">
                <ModelLookFields
                    look={row.appearance}
                    onChange={setLook}
                    restoreLabel={field => t('enemy.restoreField', {field})}
                    fieldId={id => editorField('attachment.' + row.id + '.look.' + id)}
                />
            </PanelSection>
        </PanelBody>
    );
}

/** 这个部件在行为里的部位编号：原版部位数加上它在作者命中部件里的顺位。 */
function PartNumberRow({work, row}: {work: EnemyEdit; row: EnemyModelAttachment}) {
    const base = nativeEnemyLimbCount(work.draft, work.currentPrototype()),
        rows = work.attachments(),
        at = rows.findIndex(value => value.id === row.id);
    const count = enemyAttachmentLimbs(row);
    if (base === null || at < 0 || !count) return null;
    // 前面每个部件占它的受击块数（套在骨架上的模型每块一个编号）。
    const first = base + rows.slice(0, at).reduce((sum, value) => sum + enemyAttachmentLimbs(value), 0);
    return (
        <PropertyRow label={t('enemy.modelAttachment.partNumber')} help={t('enemy.modelAttachment.partNumberHelp')} data-attachment-part-number="">
            <PropertyText>{count > 1 ? first + '–' + (first + count - 1) : first}</PropertyText>
        </PropertyRow>
    );
}

/** 附加物的命中设置：每个部件都受击（隐形也一样），有部位编号、命中方式、顶替部位、倍率、血量、能否打坏与裂纹；随骨骼变形的皮只说明由原版身体受击。 */
export function AttachmentInspector({work, row}: {work: EnemyEdit; row: EnemyModelAttachment}) {
    const hittable = attachmentHittable(row);
    return (
        <PanelBody>
            <PanelSection title={t('enemy.composition.hitSection')} help={t('enemy.modelAttachment.help')}>
                {hittable ? <PartNumberRow work={work} row={row} /> : <PanelWarning>{t('enemy.modelAttachment.skinHitHelp')}</PanelWarning>}
                {attachmentHitRows(work, row).map(field => field.render())}
                <CrackPreview work={work} row={row} />
            </PanelSection>
        </PanelBody>
    );
}
