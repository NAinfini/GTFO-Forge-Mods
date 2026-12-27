/** 区域的检查器内容：设置首屏（身份）、外观（灯光与环境）和原生区域字段。 */
import type {ReactNode} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {Switch} from '../../shared/ui/switch.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {MapZoneNative} from './inspector/map-zone-native.tsx';
import {ZoneWeakLockField} from './inspector/map-door-build.tsx';
import {TagEditor, NumberInput} from './inspector/map-fields.tsx';
import {ZoneEnvironment} from './inspector/map-zone-environment.tsx';
import {defaultGlobalLight, nativeLightMaximum} from '../../forge/map/map-global-light.ts';
import {useMapSpawnData} from './state/map-panel-data.ts';
import {FogColorField} from './level/map-environment-panel.tsx';
import {LightPicker, LightRows, lightChanges, lightRowsOf} from './environment/map-light-picker.tsx';
import {chooseZoneLightPreset, setZoneLight, zoneLightChoice} from '../../forge/map/map-zone-light.ts';
import {generationRooms} from '../../forge/map/map-room-layout.ts';
import type {MapState} from './state/map-state.ts';
import type {MapZone} from '../../forge/map/map-types.ts';
import {setZoneNumber, setZoneNumberStart, zoneAliases, zoneNumberStart} from '../../forge/map/map-zone-alias.ts';

/**
 * 区域灯光：从原版 LightSettings 块里选一个；「以它为起点调整」展开这个块的全部类别设置，改过的字段有标记、可恢复，
 * 改回与原版相同就自动回到直接引用原版块。没选过的区域沿用模板房间原有的灯光。
 */
function ZoneLight({store, zone}: {store: MapState; zone: MapZone}) {
    const {data} = useMapSpawnData(store);
    const blocks = data?.LightSettings?.Blocks ?? [],
        spec = zone.light;
    const chosen = zoneLightChoice(zone, data, generationRooms(store.doc.project!, zone.id)[0]?.sourcePrefab);
    const baseRows = lightRowsOf(blocks.find(row => row.persistentID === spec?.base));
    const choose = (id: number) => store.change(next => chooseZoneLightPreset(next, zone.id, id));
    return (
        <PanelSection title={t('mapInspector.zoneLighting')} data-zone-light={zone.id}>
            {data ? (
                <LightPicker
                    label={t('mapInspector.zoneLightPreset')}
                    blocks={blocks}
                    value={chosen}
                    none={{label: t('mapInspector.zoneLightTemplate')}}
                    customized={spec ? {changes: lightChanges(spec.rows, baseRows), block: {LightCategorySettings: spec.rows}} : undefined}
                    onPick={choose}
                    onTune={
                        chosen
                            ? () =>
                                  store.change(next => {
                                      setZoneLight(next, zone.id, {
                                          base: chosen,
                                          rows: structuredClone(lightRowsOf(blocks.find(row => row.persistentID === chosen)))
                                      });
                                  })
                            : undefined
                    }
                    onRevert={spec ? () => choose(spec.base) : undefined}
                />
            ) : null}
            {spec ? (
                <LightRows
                    rows={spec.rows}
                    base={baseRows}
                    onCommit={rows =>
                        store.change(next => {
                            if (lightChanges(rows, baseRows)) setZoneLight(next, zone.id, {base: spec.base, rows});
                            else choose(spec.base);
                        })
                    }
                />
            ) : null}
        </PanelSection>
    );
}
/** 区域号：默认跟着生成顺序（层起始号加区域在层里的序号）；作者填了别的数字就固定为它（`AliasOverride`），填回自动编号恢复。 */
function ZoneNumber({store, zone}: {store: MapState; zone: MapZone}) {
    const project = store.doc.project!,
        alias = zoneAliases(project).get(zone.id),
        layout = project.native?.layouts.find(row => row.id === zone.layoutId);
    if (alias === undefined) return null;
    return (
        <>
            <NumberInput
                label={t('mapInspector.zoneNumber')}
                help={t('mapInspector.zoneNumberHelp')}
                value={alias}
                min={0}
                integer
                onCommit={value => store.change(next => setZoneNumber(next, zone.id, value))}
            />
            {layout && !layout.dimensionId ? (
                <NumberInput
                    label={t('mapInspector.zoneNumberStart')}
                    help={t('mapInspector.zoneNumberStartHelp')}
                    value={zoneNumberStart(project, layout.layer)}
                    min={0}
                    integer
                    onCommit={value => store.change(next => setZoneNumberStart(next, layout.layer, value))}
                />
            ) : null}
        </>
    );
}

export function MapZoneSummary({store, boundary}: {store: MapState; boundary?: ReactNode}) {
    const project = store.doc.project,
        zone = project?.zones.find(candidate => candidate.id === store.sel.zoneId);
    if (!project || !zone) return null;
    return (
        <PanelSection data-map-zone-summary={zone.id}>
            {/* 区域在游戏里只有编号，没有名字：名字就是属性面板头部的「ZONE N」。 */}
            <ZoneNumber store={store} zone={zone} />
            {boundary}
            <ZoneWeakLockField store={store} zone={zone} />
            <TagEditor
                tags={zone.tags}
                onChange={tags =>
                    store.change(next => {
                        next.zones.find(candidate => candidate.id === zone.id)!.tags = tags;
                    })
                }
            />
        </PanelSection>
    );
}

/** 区域的敌人重生、传送房间、发电机组与场景扫描（原生区域字段）。 */
export function MapZoneRespawnAndScans({store}: {store: MapState}) {
    const zone = store.doc.project?.zones.find(candidate => candidate.id === store.sel.zoneId);
    return zone ? <MapZoneNative store={store} zone={zone} /> : null;
}

/** 区域「外观」页：整关全局灯光的覆盖、区域灯光；环境（感染喷口、卵囊、尸体、消毒站）是一行摘要，由检查器组装。 */
export function MapZoneAppearance({store}: {store: MapState}) {
    const project = store.doc.project,
        zone = project?.zones.find(candidate => candidate.id === store.sel.zoneId);
    if (!project || !zone) return null;
    return (
        <>
            <PanelSection title={t('mapEnvironment.global_light.override_title')}>
                <PropertyRow label={t('mapEnvironment.global_light.override_brightness')}>
                    <Switch
                        aria-label={t('mapEnvironment.global_light.override_brightness')}
                        checked={zone.globalLight?.brightness !== undefined}
                        onCheckedChange={enabled =>
                            store.change(next => {
                                const row = next.zones.find(z => z.id === zone.id)!;
                                if (enabled)
                                    row.globalLight = {
                                        ...row.globalLight,
                                        brightness: next.environment.globalLight?.brightness ?? defaultGlobalLight.brightness
                                    };
                                else {
                                    delete row.globalLight?.brightness;
                                    if (!row.globalLight?.color) delete row.globalLight;
                                }
                            })
                        }
                    />
                </PropertyRow>
                {zone.globalLight?.brightness !== undefined ? (
                    <NumberInput
                        label={t('mapEnvironment.global_light.brightness')}
                        value={zone.globalLight.brightness}
                        min={0}
                        max={nativeLightMaximum}
                        onCommit={brightness =>
                            store.change(next => {
                                next.zones.find(z => z.id === zone.id)!.globalLight!.brightness = brightness;
                            })
                        }
                    />
                ) : null}
                <PropertyRow label={t('mapEnvironment.global_light.override_color')}>
                    <Switch
                        aria-label={t('mapEnvironment.global_light.override_color')}
                        checked={zone.globalLight?.color !== undefined}
                        onCheckedChange={enabled =>
                            store.change(next => {
                                const row = next.zones.find(z => z.id === zone.id)!;
                                if (enabled) row.globalLight = {...row.globalLight, color: next.environment.globalLight?.color ?? defaultGlobalLight.color};
                                else {
                                    delete row.globalLight?.color;
                                    if (row.globalLight?.brightness === undefined) delete row.globalLight;
                                }
                            })
                        }
                    />
                </PropertyRow>
                {zone.globalLight?.color !== undefined ? (
                    <FogColorField
                        label={t('mapEnvironment.global_light.color_label')}
                        value={zone.globalLight.color}
                        onCommit={color =>
                            store.change(next => {
                                next.zones.find(z => z.id === zone.id)!.globalLight!.color = color;
                            })
                        }
                    />
                ) : null}
            </PanelSection>
            <ZoneLight store={store} zone={zone} />
        </>
    );
}

/** 区域环境：感染喷口、卵囊、尸体、消毒站。 */
export function MapZoneEnvironment({store}: {store: MapState}) {
    const zone = store.doc.project?.zones.find(candidate => candidate.id === store.sel.zoneId);
    return zone ? <ZoneEnvironment store={store} zone={zone} /> : null;
}
