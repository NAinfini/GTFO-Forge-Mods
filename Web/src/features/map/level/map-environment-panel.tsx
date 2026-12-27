import {mapControl, mapControlText, mapControlChoices, mapControlsVisible} from '../../../forge/map/map-fields.ts';

import {MapField, type FieldBaselineValue} from '../inspector/map-fields.tsx';
import {useEffect, useMemo, useState} from 'react';
import {fogLook, type FogLook} from '../../../forge/map/map-fog-look.ts';
import {FogPicker, fogOptions} from '../environment/map-fog-picker.tsx';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {defaultInfectionPerSecond, type FogSettings} from '../../../forge/map/map-environment.ts';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {InputGroup} from '../../../shared/ui/input-group.tsx';
import {NumberInput} from '../inspector/map-fields.tsx';
import {Switch} from '../../../shared/ui/switch.tsx';
import {defaultGlobalLight, nativeLightMaximum} from '../../../forge/map/map-global-light.ts';

import type {MapProject} from '../../../forge/map/map-types.ts';
import {type NativeDataBlock, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {readNativeFog, setStartFogPreset, writeNativeFog} from '../../../forge/map/map-native-fog.ts';

/** 初始雾面板。表单改动一律经 `update` 走地图的 change()。 */
type MapEnvironment = MapProject['environment'];
type MapUpdate = (fn: (environment: MapEnvironment) => void) => boolean;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
/** 颜色：色块打开系统取色器，旁边是可直接改的十六进制值；两处改的是同一份草稿，失焦或回车提交，写错的值退回原值。 */
export function FogColorField({
    value,
    onCommit,
    label = mapControlText('environment.fogColor'),
    baseline
}: {
    value: string;
    onCommit: (value: string) => boolean | void;
    label?: string;
    baseline?: FieldBaselineValue;
}) {
    const [draft, setDraft] = useState(value);
    useEffect(() => {
        setDraft(value);
    }, [value]);
    const valid = HEX_COLOR.test(draft);
    const commit = () => {
        if (!valid) setDraft(value);
        else if (draft.toLowerCase() !== value.toLowerCase()) onCommit(draft.toLowerCase());
    };
    const enter = (event: {key: string; preventDefault: () => void}) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            commit();
        }
    };
    return (
        <PropertyRow label={label} width="wide" changed={baseline?.changed} original={baseline?.original} onRestore={baseline?.onRestore}>
            <InputGroup
                invalid={!valid}
                className="w-full"
                leading={
                    <input
                        type="color"
                        className="map-color-swatch"
                        aria-label={label}
                        value={valid ? draft : value}
                        onChange={event => setDraft(event.target.value)}
                        onBlur={commit}
                        onKeyDown={enter}
                    />
                }
            >
                <Input
                    inline
                    className="font-mono"
                    value={draft}
                    maxLength={mapControl('environment.fogColor').maxLength ?? undefined}
                    spellCheck={false}
                    onChange={event => setDraft(event.target.value)}
                    onBlur={commit}
                    onKeyDown={enter}
                />
            </InputGroup>
        </PropertyRow>
    );
}

/** 和原版起点比较的字段：一项一个，`fogChanges` 数改了几项，`FogFields` 逐行标出并能单项恢复。 */
const fogKeys = [
    'enabled',
    'color',
    'density',
    'lowDensity',
    'height',
    'lowRange',
    'toxic',
    'infectionPerSecond',
    'flowSpeed',
    'patchSize',
    'flowDirection'
] as const;
type FogKey = (typeof fogKeys)[number];
const fogValue = (fog: FogSettings, key: FogKey) =>
    key === 'flowSpeed' || key === 'patchSize' ? (fog[key] ?? 0) : key === 'flowDirection' ? (fog.flowDirection ?? [0, 0, 0]).join(',') : fog[key];
/** 感染速度只在两边都有毒时才算一项：关掉毒性只算「有毒雾」这一项。 */
export const fogChanges = (fog: FogSettings, base: FogSettings) =>
    fogKeys.filter(key => (key !== 'infectionPerSecond' || (fog.toxic && base.toxic)) && fogValue(fog, key) !== fogValue(base, key)).length;

/** 原版单层雾的全部作者字段（`FogSettings`）：开局雾和「切换雾 / 循环雾」效果共用这一套。
 *  原版只有一种颜色与一组感染参数；「分层」靠整体浓度加上低处加浓（高度与过渡范围）表达，所以这里能调的
 *  每一个组合都能原样导出。关掉雾不清空数值，重新打开还是原来的设置。`base` 是起点原版雾：改过的行亮条、可单项恢复。 */
export function FogFields({fog, onCommit, base}: {fog: FogSettings; onCommit: (next: FogSettings) => boolean | void; base?: FogSettings}) {
    const set = (patch: Partial<FogSettings>) => {
        const {preset: _preset, ...custom} = fog;
        return onCommit({...custom, ...patch});
    };
    const mark = (...keys: FogKey[]): FieldBaselineValue | undefined =>
        base
            ? {
                  changed: keys.some(key => fogValue(fog, key) !== fogValue(base, key)),
                  original: keys.length === 1 ? fogValue(base, keys[0]) : undefined,
                  onRestore: () => {
                      set(Object.fromEntries(keys.map(key => [key, base[key]])));
                  }
              }
            : undefined;
    const axis = (index: number): FieldBaselineValue | undefined =>
        base
            ? {
                  changed: (fog.flowDirection ?? [0, 0, 0])[index] !== (base.flowDirection ?? [0, 0, 0])[index],
                  original: (base.flowDirection ?? [0, 0, 0])[index],
                  onRestore: () => {
                      set({
                          flowDirection: Object.assign([...(fog.flowDirection ?? [0, 0, 0])], {[index]: (base.flowDirection ?? [0, 0, 0])[index]}) as [
                              number,
                              number,
                              number
                          ]
                      });
                  }
              }
            : undefined;
    return (
        <div className="map-fog-fields grid min-w-0 gap-0.5" data-fog-fields data-enabled={fog.enabled}>
            <MapField control="map-environment-panel.fogEnabled" value={fog.enabled} baseline={mark('enabled')} onCommit={enabled => set({enabled})} />
            {mapControlsVisible('map-environment-panel.visible.1', {fog}) ? (
                <>
                    <FogColorField value={fog.color} baseline={mark('color')} onCommit={color => set({color})} />
                    <MapField control="map-environment-panel.fogDensity" value={fog.density} baseline={mark('density')} onCommit={density => set({density})} />
                    <div className="map-field-trio">
                        <MapField
                            control="map-environment-panel.fogLowDensity"
                            value={fog.lowDensity}
                            baseline={mark('lowDensity')}
                            onCommit={lowDensity => set({lowDensity})}
                        />
                        <MapField control="map-environment-panel.fogHeight" value={fog.height} baseline={mark('height')} onCommit={height => set({height})} />
                        <MapField
                            control="map-environment-panel.fogLowRange"
                            value={fog.lowRange}
                            baseline={mark('lowRange')}
                            onCommit={lowRange => set({lowRange})}
                        />
                    </div>
                    {/* 打开毒性时感染速度还是 0 就补成原版常见值，界面上立刻看得到，导出与界面一致。 */}
                    <MapField
                        control="map-environment-panel.fogToxic"
                        value={fog.toxic}
                        baseline={mark('toxic', 'infectionPerSecond')}
                        onCommit={toxic =>
                            set({toxic, infectionPerSecond: toxic && fog.infectionPerSecond <= 0 ? defaultInfectionPerSecond : fog.infectionPerSecond})
                        }
                    />
                    {mapControlsVisible('map-environment-panel.visible.2', {fog}) ? (
                        <MapField
                            control="map-environment-panel.infectionRate"
                            value={fog.infectionPerSecond}
                            baseline={mark('infectionPerSecond')}
                            onCommit={infectionPerSecond => set({infectionPerSecond})}
                        />
                    ) : null}
                    <MapField
                        control="map-environment-panel.fogFlowSpeed"
                        value={fog.flowSpeed ?? 0}
                        baseline={mark('flowSpeed')}
                        onCommit={flowSpeed => set({flowSpeed})}
                    />
                    <MapField
                        control="map-environment-panel.fogPatchSize"
                        value={fog.patchSize ?? 0}
                        baseline={mark('patchSize')}
                        onCommit={patchSize => set({patchSize})}
                    />
                    <div className="map-field-trio">
                        {(['X', 'Y', 'Z'] as const).map((name, index) => (
                            <MapField
                                key={name}
                                control={'map-environment-panel.fogFlow' + name}
                                value={(fog.flowDirection ?? [0, 0, 0])[index]}
                                baseline={axis(index)}
                                onCommit={value =>
                                    set({flowDirection: Object.assign([...(fog.flowDirection ?? [0, 0, 0])], {[index]: value}) as [number, number, number]})
                                }
                            />
                        ))}
                    </div>
                </>
            ) : null}
        </div>
    );
}

/** 作者雾的示意：按导出的同一份换算写成原版块再看。 */
export const authoredFogLook = (fog: FogSettings) => {
    const block: NativeBlock = {};
    writeNativeFog(block, fog);
    return fogLook(block);
};

/** 一处原版雾引用（开局、维度、目标落地 / 撤离）的选择器：画廊选原版；能调整的地方，调整后标出改了几项、可一键回到原版。 */
export function NativeFogPicker({
    label,
    data,
    blocks,
    value,
    none,
    fog,
    base,
    onPick,
    onTune,
    onRevert
}: {
    label: string;
    data: NativeGameData;
    blocks?: readonly NativeDataBlock[];
    value: number;
    none?: {label: string; look?: FogLook};
    fog?: FogSettings;
    base?: FogSettings;
    onPick: (id: number) => void;
    onTune?: (block: NativeDataBlock) => void;
    onRevert?: () => void;
}) {
    const options = useMemo(
        () => fogOptions([...new Map([...(data.FogSettings?.Blocks ?? []), ...(blocks ?? [])].map(row => [row.persistentID, row])).values()]),
        [data, blocks]
    );
    const block = options.find(row => row.id === value)?.block as NativeDataBlock | undefined;
    return (
        <FogPicker
            label={label}
            options={options}
            value={value}
            none={none}
            customized={fog && base ? {changes: fogChanges(fog, base), look: authoredFogLook(fog)} : undefined}
            onPick={onPick}
            onTune={onTune && block ? () => onTune(block) : undefined}
            onRevert={onRevert}
        />
    );
}
export function GlobalLightFields({environment, update}: {environment: MapEnvironment; update: MapUpdate}) {
    return (
        <div className="grid min-w-0 gap-0.5">
            <PropertyRow label={t('mapEnvironment.global_light.enabled')}>
                <Switch
                    aria-label={t('mapEnvironment.global_light.enabled')}
                    checked={environment.globalLight !== undefined}
                    onCheckedChange={enabled =>
                        update(draft => {
                            if (enabled) draft.globalLight = {...defaultGlobalLight};
                            else delete draft.globalLight;
                        })
                    }
                />
            </PropertyRow>
            {environment.globalLight ? (
                <div data-global-light>
                    <NumberInput
                        label={t('mapEnvironment.global_light.brightness')}
                        help={t('mapEnvironment.global_light.help')}
                        value={environment.globalLight.brightness}
                        min={0}
                        max={nativeLightMaximum}
                        onCommit={brightness =>
                            update(draft => {
                                draft.globalLight!.brightness = brightness;
                            })
                        }
                    />
                    <FogColorField
                        label={t('mapEnvironment.global_light.color_label')}
                        value={environment.globalLight.color}
                        onCommit={color =>
                            update(draft => {
                                draft.globalLight!.color = color;
                            })
                        }
                    />
                </div>
            ) : null}
        </div>
    );
}

/** 开局雾：整关进关那一刻的原版单层雾。 */
export function InitialFogFields({environment, update, data}: {environment: MapEnvironment; update: MapUpdate; data: NativeGameData}) {
    const fog = environment.fog,
        vanilla = (id: number) => {
            const block = data.FogSettings?.Blocks.find(row => row.persistentID === id);
            if (!block) throw Error(t('map.changedProject'));
            return readNativeFog(block);
        };
    const baseBlock = fog.base !== undefined ? data.FogSettings?.Blocks.find(row => row.persistentID === fog.base) : undefined,
        base = baseBlock ? readNativeFog(baseBlock) : undefined;
    const custom = mapControlChoices('environment.preset.FogSettings')[0]?.label ?? '';
    return (
        <div className="grid min-w-0 gap-0.5">
            <NativeFogPicker
                label={mapControlText('environment.preset.FogSettings')}
                data={data}
                value={fog.preset ?? fog.base ?? 0}
                none={{label: custom, ...(fog.preset === undefined && fog.base === undefined ? {look: authoredFogLook(fog)} : {})}}
                fog={fog}
                base={base}
                onPick={id => update(draft => setStartFogPreset(draft, data, id))}
                onTune={block =>
                    update(draft => {
                        draft.fog = {...readNativeFog(block), base: block.persistentID};
                    })
                }
                onRevert={() =>
                    update(draft => {
                        if (fog.base !== undefined) draft.fog = {...vanilla(fog.base), preset: fog.base};
                    })
                }
            />
            {fog.preset === undefined ? (
                <FogFields
                    fog={fog}
                    base={base}
                    onCommit={next =>
                        update(draft => {
                            draft.fog = base && fog.base !== undefined && !fogChanges(next, base) ? {...vanilla(fog.base), preset: fog.base} : next;
                        })
                    }
                />
            ) : null}
        </div>
    );
}
