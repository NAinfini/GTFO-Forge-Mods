import {Cloudy, Copy, Lightbulb, SunMedium} from 'lucide-react';
import {t} from '../../../../shared/i18n/i18n.ts';
import {Button} from '../../../../shared/ui/button.tsx';
import {MapDimensionSelect} from '../../map-dimension-select.tsx';
import {dimensionName} from '../../../../forge/map/map-dimensions.ts';
import {
    applyDimensionEnvironmentPreset,
    authoredDimensionSettings,
    dimensionEnvironmentPreset,
    dimensionSettings,
    ownDimensionSettings,
    setDimensionEnvironment,
    type DimensionEnvironmentGroup
} from '../../../../forge/map/map-dimension-environment.ts';
import {mapControl, mapControlChoices, mapControlText} from '../../../../forge/map/map-fields.ts';
import type {JsonValue} from '../../../../forge/contracts.ts';
import {validateNativeAuthoring} from '../../../../forge/map/map-native-authoring.ts';
import {nativeNumber, nativeObject} from '../../../../forge/map/map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../../forge/map/map-native-types.ts';
import {MoreSettings, NativeColorField} from '../../inspector/map-more-settings.tsx';
import {writePath} from '../../../../forge/map/object-field-paths.ts';
import type {MapProject} from '../../../../forge/map/map-types.ts';
import {authoringFields, useMapStore, type MapState} from '../../state/map-state.ts';
import {NativeAuthoring} from '../../inspector/map-native-editor.tsx';
import {MapField} from '../../inspector/map-fields.tsx';
import {GlobalLightFields} from '../map-environment-panel.tsx';
import {OwnedFogField} from '../../environment/map-owned-fog.tsx';
import {mutateNative} from '../../state/map-panel-data.ts';
import {editNativeBlock} from '../../../../forge/map/map-native-document.ts';
import {blockFor} from '../../../../forge/map/map-native-lookup.ts';
import {FogStagesCard} from '../../environment/map-fog-stages.tsx';
import {StartupLightPanel} from '../map-level-settings.tsx';
import {MapBriefingPanel} from './map-briefing-panel.tsx';
import {FactLine, PanelCard, PanelStack} from './map-panel-card.tsx';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);

/** 「灯光与环境」：每个维度开局时的样子，改了马上在画布上看到。顶上切维度（关卡里另有维度时才有）；现实维度是
 *  「全局灯光」（电梯落地时的灯、亮度和颜色）和「雾」（开局与关卡里每次换雾）两张卡；其他维度是这个维度自己的雾。区域自己的灯和雾
 *  在区域检查器里。 */
export function MapLightingPanel({store}: {store: MapState}) {
    useMapStore(store, s => [...authoringFields(s), s.sel.selection, s.dimensionId] as const);
    const project = store.doc.project;
    if (!project) return null;
    const current = store.dimensionId;
    return (
        <PanelStack data-panel="environment">
            <MapBriefingPanel store={store} nested />
            <MapDimensionSelect store={store} />
            {current ? (
                <NativeAuthoring store={store}>
                    {({data, game}) => (
                        <>
                            <DimensionWeatherCard store={store} project={project} dimension={current} data={data} />
                            <DimensionFogCard store={store} project={project} dimension={current} data={data} game={game} />
                        </>
                    )}
                </NativeAuthoring>
            ) : (
                <>
                    <PanelCard icon={Lightbulb} tone="warn" title={t('mapLevel.globalLights')} data-level-section="global-light">
                        <StartupLightPanel store={store} />
                        <GlobalLightFields environment={project.environment} update={edit => store.change(next => edit(next.environment))} />
                    </PanelCard>
                    <NativeAuthoring store={store}>
                        {({data}) => (
                            <FogStagesCard store={store} project={project} data={data} update={edit => store.change(next => edit(next.environment))} />
                        )}
                    </NativeAuthoring>
                </>
            )}
        </PanelStack>
    );
}

/** 一个维度的雾：作者自己建的维度选原版雾方案（写进这个维度的数据）；原版静态维度的雾跟原版走，只读。 */
function DimensionFogCard({
    store,
    project,
    dimension,
    data,
    game
}: {
    store: MapState;
    project: MapProject;
    dimension: string;
    data: NativeGameData;
    game: NativeEditingDocument;
}) {
    const row = project.native?.dimensions.find(entry => entry.id === dimension);
    if (!row) return null;
    const reference = nativeObject(row.fields.DimensionData),
        block = reference ? project.native?.blocks.find(entry => entry.id === reference.id) : undefined;
    const name = dimensionName(project, dimension);
    if (block) {
        const viewId = game.bindings.blocks[block.id]?.id,
            fog = nativeNumber(nativeObject(blockFor(game, data, 'Dimension', viewId ?? 0)?.DimensionData)?.DimensionFogData) ?? 0;
        return (
            <PanelCard icon={Cloudy} tone="info" title={ts('environment.dimensionFog', {name})} data-dimension-fog={dimension}>
                <OwnedFogField
                    label={ts('environment.fogPreset')}
                    none={{label: ts('environment.fogNone')}}
                    game={game}
                    data={data}
                    value={fog}
                    mutate={edit => {
                        void mutateNative(store, edit).catch(store.report);
                        return true;
                    }}
                    write={(draft, id) =>
                        editNativeBlock(draft, data, 'Dimension', viewId!, target => {
                            const settings = nativeObject(target.DimensionData);
                            if (!settings) throw Error(t('map.changedProject'));
                            settings.DimensionFogData = id;
                        })
                    }
                />
                <p className="m-0 px-1 text-ui-sm text-fg-3">{ts('environment.dimensionFogHint')}</p>
                <MoreSettings
                    rootType="DimensionData"
                    value={nativeObject(block.fields.DimensionData) ?? {}}
                    view={game}
                    data={data}
                    owner={{type: 'Dimension', id: 0}}
                    basePath={['DimensionData']}
                    write={(path, next) =>
                        store.change(draft => {
                            validateNativeAuthoring(draft);
                            const settings = nativeObject(draft.native.blocks.find(entry => entry.id === block.id)?.fields.DimensionData);
                            if (!settings) throw Error(t('map.changedProject'));
                            writePath(settings, path, next);
                        })
                    }
                />
            </PanelCard>
        );
    }
    const vanilla = data.Dimension?.Blocks.find(entry => entry.persistentID === nativeNumber(row.fields.DimensionData));
    const fog = nativeNumber(nativeObject(vanilla?.DimensionData)?.DimensionFogData) ?? 0;
    return (
        <PanelCard icon={Cloudy} tone="info" title={ts('environment.dimensionFog', {name})} data-dimension-fog={dimension}>
            <FactLine
                label={ts('environment.fogPreset')}
                value={fog ? t('mapNativeLibrary.environmentPresets.FogSettings.' + fog) : ts('environment.fogNone')}
            />
            <p className="m-0 px-1 text-ui-sm text-fg-3">{ts('environment.staticDimension')}</p>
        </PanelCard>
    );
}

const skyDetails = ['IsOutside', 'LightAzimuth', 'LightElevation', 'LightIntensity', 'AmbientIntensity', 'Exposure', 'AtmosphereDensity', 'CloudsCoverage'],
    sandstormDetails = ['SandstormEdgeA', 'SandstormEdgeB', 'SandstormMinFog', 'DustColor', 'DustAlphaBoost', 'DustTurbulence'];

/** 一个维度的天色与沙暴：最上面是两个预设（值从原版场景抄），下面收着细调；其余大气与云的参数在「更多原版设置」。
 *  自建维度可改；引用原版的维度先「复制一份来改」（`ownDimensionSettings`），之后同样可改。运行中换天色、起沙暴用「修改维度室外环境」卡。 */
function DimensionWeatherCard({store, project, dimension, data}: {store: MapState; project: MapProject; dimension: string; data: NativeGameData}) {
    const settings = dimensionSettings(project, dimension, data);
    if (!settings) return null;
    const editable = authoredDimensionSettings(project, dimension) !== undefined;
    const preset = (group: DimensionEnvironmentGroup) => dimensionEnvironmentPreset(settings, data, group) ?? 'custom',
        control = (group: DimensionEnvironmentGroup) => 'map-lighting-panel.' + group + 'Preset';
    const presetField = (group: DimensionEnvironmentGroup) => {
        const current = preset(group),
            choices = mapControlChoices(control(group)).filter(choice => choice.value !== 'custom' || current === 'custom');
        if (!editable) return <FactLine label={mapControlText(control(group))} value={choices.find(choice => choice.value === current)?.label ?? ''} />;
        return (
            <MapField
                control={control(group)}
                value={current}
                choices={choices}
                onCommit={next => store.change(draft => applyDimensionEnvironmentPreset(draft, dimension, data, group, next))}
            />
        );
    };
    const details = (fields: readonly string[]) =>
        fields.map(field => {
            const key = 'schema.DimensionData.' + field,
                write = (next: JsonValue) => store.change(draft => setDimensionEnvironment(draft, dimension, {[field]: next}));
            return mapControl(key).type === 'color' ? (
                <NativeColorField key={field} label={mapControlText(key)} value={settings[field]} write={next => write(next as JsonValue)} />
            ) : (
                <MapField
                    key={field}
                    control={key}
                    value={(settings[field] ?? (mapControl(key).type === 'boolean' ? false : 0)) as number | boolean}
                    onCommit={next => write(next)}
                />
            );
        });
    return (
        <PanelCard icon={SunMedium} tone="warn" title={ts('environment.weather', {name: dimensionName(project, dimension)})} data-dimension-weather={dimension}>
            {!editable ? (
                <>
                    <p className="m-0 px-1 text-ui-sm text-fg-2">{ts('environment.vanillaDimension')}</p>
                    <Button
                        size="sm"
                        variant="secondary"
                        className="justify-self-start"
                        data-dimension-own=""
                        onClick={() => store.change(draft => ownDimensionSettings(draft, dimension, data))}
                    >
                        <Copy />
                        {ts('environment.ownDimension')}
                    </Button>
                </>
            ) : null}
            {presetField('sky')}
            {editable ? (
                <details className="grid gap-1" data-dimension-weather-details="sky">
                    <summary className="cursor-pointer px-1 text-ui-sm text-fg-3">{ts('environment.weatherSkyDetails')}</summary>
                    {details(skyDetails)}
                </details>
            ) : null}
            {presetField('sandstorm')}
            {editable ? (
                <details className="grid gap-1" data-dimension-weather-details="sandstorm">
                    <summary className="cursor-pointer px-1 text-ui-sm text-fg-3">{ts('environment.weatherSandstormDetails')}</summary>
                    {details(sandstormDetails)}
                </details>
            ) : null}
            <p className="m-0 px-1 text-ui-sm text-fg-3">{ts('environment.weatherHint')}</p>
        </PanelCard>
    );
}
