import * as React from 'react';
import {ArrowDownToLine, ChevronRight, Compass, Crosshair} from 'lucide-react';
import type {ComposedModel, ComposedModelPart} from '../../forge/composed-model.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {NumberField, XYZField} from '../../shared/ui/number-field.tsx';
import {PanelBody, PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {Slider} from '../../shared/ui/slider.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {rotationDegrees} from './model-workshop-editing.ts';
import {ModelPartLook} from './model-look.tsx';
import {identityPose} from './model-workshop-works.ts';
import {runModelCommand} from './model-command-run.ts';
import type {ModelCommandEnv} from './commands/model-command-context.ts';
import {nativeSingleMax} from '../../forge/native-single.ts';

type Context = EditorContext<ComposedModel>;
type Vector = [number, number, number];
type Fixed = readonly [number, number, number];

// 游戏能表示的最大数（单精度浮点）：超过它的位姿存不进作品，输入框当场拒绝。
const format: Intl.NumberFormatOptions = {maximumFractionDigits: 3, useGrouping: false};
// The slider is a convenient range, not a limit: the number boxes take any size the game can store except 0 (a negative size mirrors the part).
const SCALE_SLIDER_MIN = 0.05,
    SCALE_SLIDER_MAX = 4;

function PoseRow({
    label,
    value,
    original,
    step,
    onChange,
    onRestore
}: {
    label: string;
    value: Fixed;
    original: Fixed;
    step: number;
    onChange: (next: Vector) => void;
    onRestore: () => void;
}) {
    const changed = value.some((number, index) => number !== original[index]);
    return (
        <PropertyRow
            label={label}
            width="wide"
            changed={changed}
            original={original.join(' / ')}
            restoreLabel={t('modelWorkshop.restorePose', {field: label})}
            onRestore={onRestore}
        >
            <XYZField
                inline
                value={[...value]}
                step={step}
                min={-nativeSingleMax}
                max={nativeSingleMax}
                format={format}
                onValueChange={next => onChange([...next] as Vector)}
            />
        </PropertyRow>
    );
}

/** 大小：一条等比滑条和数值框；三轴分开的大小收在下面的展开里。 */
function ScaleRow({scale, onChange, onCommit, onRestore}: {scale: Fixed; onChange: (next: Vector) => void; onCommit: () => void; onRestore: () => void}) {
    const uniform = scale.every(value => value === scale[0]),
        changed = scale.some(value => value !== 1);
    const ratio = (next: number): Vector => {
        const base = scale[0] || 1;
        return scale.map(value => (value / base) * next) as Vector;
    };
    return (
        <>
            <PropertyRow
                label={t('modelWorkshop.scale')}
                width="wide"
                changed={changed}
                original="1"
                restoreLabel={t('modelWorkshop.restorePose', {field: t('modelWorkshop.scale')})}
                onRestore={onRestore}
            >
                <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-3" data-model-scale="">
                    <Slider
                        min={SCALE_SLIDER_MIN}
                        max={SCALE_SLIDER_MAX}
                        step={0.01}
                        value={Math.min(Math.max(scale[0], SCALE_SLIDER_MIN), SCALE_SLIDER_MAX)}
                        thumbLabels={[t('modelWorkshop.scale')]}
                        onValueChange={value => {
                            const next = Array.isArray(value) ? value[0] : value;
                            if (typeof next === 'number') onChange(ratio(next));
                        }}
                        onValueCommitted={onCommit}
                    />
                    <NumberField
                        inline
                        value={uniform ? scale[0] : null}
                        placeholder={uniform ? undefined : t('modelWorkshop.lookMixed')}
                        min={-nativeSingleMax}
                        max={nativeSingleMax}
                        step={0.1}
                        smallStep={0.01}
                        largeStep={1}
                        format={format}
                        onValueChange={next => {
                            if (next !== null) {
                                onChange(uniform ? [next, next, next] : ratio(next));
                                onCommit();
                            }
                        }}
                    />
                </div>
            </PropertyRow>
            <details className="group min-w-0" data-model-scale-axes="" open={!uniform || undefined}>
                <summary className="flex cursor-pointer list-none items-center gap-1 py-1 text-ui-sm text-fg-3 hover:text-fg-1 [&::-webkit-details-marker]:hidden">
                    <ChevronRight aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
                    {t('modelWorkshop.scaleAxes')}
                </summary>
                <XYZField
                    inline
                    value={[...scale]}
                    step={0.01}
                    min={-nativeSingleMax}
                    max={nativeSingleMax}
                    format={format}
                    onValueChange={next => {
                        onChange([...next] as Vector);
                        onCommit();
                    }}
                />
            </details>
        </>
    );
}

/** 对齐：对着原点或另一个零件，按外形中心和底面算；三个一次性动作。 */
function AlignRow({context, env, part, names}: {context: Context; env: ModelCommandEnv; part: ComposedModelPart; names: ReadonlyMap<string, string>}) {
    const [target, setTarget] = React.useState('');
    const others = context.document.parts.filter(row => row.id !== part.id);
    const chosen = others.some(row => row.id === target) ? target : '';
    const align = (how: 'center' | 'floor' | 'rotation') => {
        const run = runModelCommand(context, env, 'model.align', {part: part.id, to: chosen, how});
        if (run?.ok) context.seal();
        else if (run) notify(run.thrown instanceof Error ? run.thrown.message : run.error.message, {id: 'model-align'});
    };
    const actions = [
        {id: 'center', icon: <Crosshair />, label: t('modelWorkshop.alignCenter'), run: () => align('center')},
        {id: 'floor', icon: <ArrowDownToLine />, label: t('modelWorkshop.alignFloor'), run: () => align('floor')},
        {id: 'rotation', icon: <Compass />, label: t('modelWorkshop.alignRotation'), run: () => align('rotation')}
    ];
    return (
        <PanelSection title={t('modelWorkshop.align')}>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2" data-model-align="">
                <SelectField
                    label={t('modelWorkshop.alignTarget')}
                    value={chosen}
                    onValueChange={setTarget}
                    items={[{value: '', label: t('modelWorkshop.origin')}, ...others.map(row => ({value: row.id, label: names.get(row.id) ?? row.id}))]}
                />
                <div className="flex gap-1">
                    {actions.map(action => (
                        <IconButton
                            key={action.id}
                            variant="outline"
                            size="icon-sm"
                            label={action.label}
                            icon={action.icon}
                            data-model-align-action={action.id}
                            onClick={action.run}
                        />
                    ))}
                </div>
            </div>
        </PanelSection>
    );
}

/**
 * 右栏：选中零件的「摆放 / 表面 / 对齐」。拖画布手柄和改这里是同一份数据，一笔撤销。
 * `selected` 是全部选中的零件，最后一个是主选中 `part`；表面作用于全部选中。
 */
export function ModelPartSettings({
    context,
    env,
    part,
    selected,
    names
}: {
    context: Context;
    env: ModelCommandEnv;
    part: ComposedModelPart;
    selected: readonly ComposedModelPart[];
    names: ReadonlyMap<string, string>;
}) {
    const pose = part.transform;
    const move = (field: 'position' | 'rotation' | 'scale', value: Vector) => {
        const run = runModelCommand(context, env, 'model.movePart', {part: part.id, [field]: value}, {merge: `pose:${part.id}:${field}`});
        // A refused value (a size of 0, a number beyond the game's range) is said, never dropped quietly.
        if (run && !run.ok) notify(run.thrown instanceof Error ? run.thrown.message : run.error.message, {id: 'model-pose'});
    };
    const restore = (field: 'position' | 'rotation' | 'scale') => {
        if (runModelCommand(context, env, 'model.resetPose', {part: part.id, field})?.ok) context.seal();
    };
    return (
        <PanelBody data-model-part-settings="">
            <PanelSection title={t('modelWorkshop.pose')}>
                <PoseRow
                    label={t('modelWorkshop.position')}
                    value={pose.position}
                    original={identityPose.position}
                    step={0.1}
                    onChange={position => move('position', position)}
                    onRestore={() => restore('position')}
                />
                <PoseRow
                    label={t('modelWorkshop.rotation')}
                    value={rotationDegrees(pose.rotation)}
                    original={[0, 0, 0]}
                    step={15}
                    onChange={degrees => move('rotation', degrees)}
                    onRestore={() => restore('rotation')}
                />
                <ScaleRow scale={pose.scale} onChange={scale => move('scale', scale)} onCommit={context.seal} onRestore={() => restore('scale')} />
            </PanelSection>
            <ModelPartLook context={context} env={env} parts={selected} />
            <AlignRow context={context} env={env} part={part} names={names} />
        </PanelBody>
    );
}
