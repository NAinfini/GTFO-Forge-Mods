/** 枪声噪声半径：先衰减起点、后传播上限；未修改的检测表端点只是自定义参考，工程只在作者改了规则时保留成对的半径。 */
import * as React from 'react';
import {nativeNumberLimits, weaponField} from '../../forge/equipment/weapon-fields.ts';
import {vanillaWeaponField} from '../../forge/vanilla-values.ts';
import {equipmentCellsHelp, equipmentReadingHelp} from './equipment-reading.tsx';
import {helpBody} from '../../shared/ui/help-body.tsx';
import {PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PairCells, PropertyRow} from '../../shared/ui/property-row.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {
    fireNoisePaths,
    fireNoiseDefaultProblem,
    fireNoiseHints,
    originalFireNoise,
    withFireNoiseDefault,
    type FireNoisePath
} from '../../forge/equipment/weapon-fire-noise.ts';
import type {WorkshopState} from './workshop-types.ts';
import {StatNumber, useCommitNumber} from './workshop-number.tsx';

type Props = {state: WorkshopState; disabled: boolean; onChange: (next: WorkshopState) => void};

export function FireNoiseFields({state, disabled, onChange}: Props) {
    const original = originalFireNoise(state.templateId),
        effective = {...original, ...state.fireNoise};
    const changed = fireNoisePaths.some(path => effective[path] !== original[path]);
    const label = t('workshop.fireNoise.title');
    const problemId = React.useId();
    // 格子里还没收下的草稿有问题时，那句问题写在这一行下面（先于工程里已存的问题）。
    const [drafts, setDrafts] = React.useState<Partial<Record<FireNoisePath, string>>>({});
    const [reset, setReset] = React.useState(0);
    const report = React.useCallback(
        (path: FireNoisePath, problem: string | undefined) => setDrafts(current => (current[path] === problem ? current : {...current, [path]: problem})),
        []
    );
    const labels = fireNoisePaths.map(path => t(`workshop.fireNoise.${path}`)) as [string, string];
    const cells = fireNoisePaths.map((path, index) => (
        <span key={path} className="grid min-w-0 content-start gap-1">
            <span aria-hidden="true" className="text-ui-sm leading-snug text-fg-2">
                {labels[index]}
            </span>
            <FireNoiseCell key={reset} path={path} state={state} disabled={disabled} onChange={onChange} onProblem={report} problemId={problemId} />
        </span>
    )) as [React.ReactNode, React.ReactNode];
    const stored = fireNoisePaths
        .map(path => {
            const value = state.fireNoise?.[path];
            return value === undefined ? null : fireNoiseDefaultProblem(state.templateId, state.fireNoise, path, value);
        })
        .find(Boolean);
    const problem = fireNoisePaths.map(path => drafts[path]).find(Boolean) ?? stored;
    // 原版各端点的读数在 ⓘ 里，每格一张小表，不在格子下面常驻。
    const readings = equipmentCellsHelp(
        fireNoisePaths.map((path, index) => ({
            label: labels[index]!,
            help: equipmentReadingHelp(vanillaWeaponField(state.templateId, 'weapon.forge.fireNoise.' + path))
        }))
    );
    const help = helpBody({...readings, lead: [t('workshop.fireNoise.help', {min: original.radiusMin, max: original.radiusMax}), ...(readings.lead ?? [])]});
    return (
        <PanelSection title={t('workshop.inspector.noise')} data-fire-noise="">
            <div {...editorField('fireNoise')} className="min-w-0">
                <PropertyRow
                    label={label}
                    help={help}
                    width="wide"
                    className="[&>div]:grid-cols-1"
                    changed={changed}
                    restoreLabel={t('workshop.diff.resetField', {field: label})}
                    restoreDisabled={disabled}
                    onRestore={() => {
                        onChange({...state, fireNoise: undefined});
                        setReset(current => current + 1);
                    }}
                >
                    <PairCells labels={labels}>{cells}</PairCells>
                </PropertyRow>
                {problem && (
                    <PanelWarning id={problemId} tone="danger">
                        {problem}
                    </PanelWarning>
                )}
                {!problem &&
                    fireNoiseHints(state.fireNoise).map(hint => (
                        <PanelWarning key={hint} tone="info" data-fire-noise-hint="">
                            {hint}
                        </PanelWarning>
                    ))}
            </div>
        </PanelSection>
    );
}

/** 一格半径：回车或失焦提交；清空就回到原版端点；校验不过时留着草稿。 */
function FireNoiseCell({
    path,
    state,
    disabled,
    onChange,
    onProblem,
    problemId
}: {path: FireNoisePath; onProblem: (path: FireNoisePath, problem: string | undefined) => void; problemId: string} & Props) {
    const values = state.fireNoise,
        original = originalFireNoise(state.templateId),
        value = values?.[path] ?? original[path];
    const writable = weaponField('weapon.forge.fireNoise.' + path).editor.writable;
    const input = useCommitNumber(
        value,
        next => onChange({...state, fireNoise: withFireNoiseDefault(state.templateId, values, path, next)}),
        next => fireNoiseDefaultProblem(state.templateId, values, path, next)
    );
    React.useEffect(() => onProblem(path, input.problem), [onProblem, path, input.problem]);
    return (
        <span className="block min-w-0">
            <StatNumber
                id={'fire-noise-' + path}
                name={'fire-noise-' + path}
                aria-describedby={input.problem ? problemId : undefined}
                data={{'data-vanilla-value': String(original[path])}}
                value={input.value}
                onValueChange={input.onValueChange}
                onValueCommitted={input.onValueCommitted}
                pending={input.pending}
                refused={input.refused}
                invalid={!!input.problem}
                disabled={disabled || !writable}
                {...nativeNumberLimits('number')}
                unit={t('workshop.tool.unitMeters')}
                format={{useGrouping: false, maximumFractionDigits: 3}}
            />
        </span>
    );
}
