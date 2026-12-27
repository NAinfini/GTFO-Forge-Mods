import {mapControlsIn, mapGroupProps} from '../../../forge/map/map-fields.ts';
import {MapField} from './map-fields.tsx';
import {Plus, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {PanelSection} from '../../../shared/ui/panel-section.tsx';
import {nativeNumber, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {placementMode, placementWeights, setZoneStaticCount, zonePlacementModes, zoneStaticCount} from '../../../forge/map/map-field-settings.ts';
import type {MapZone} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';
import {useMapSpawnData} from '../state/map-panel-data.ts';

/** 区域环境：感染喷口、卵囊与尸体的数量一组；消毒站一组，＋直接加一个（位置默认「任意」，在行里改）。 */
export function ZoneEnvironment({store, zone}: {store: MapState; zone: MapZone}) {
    const {data} = useMapSpawnData(store);
    const edit = (change: (zone: MapZone) => void) =>
        store.change(next => {
            change(next.zones.find(row => row.id === zone.id)!);
        });
    const stations = nativeObjects(zone.nativeFields.DisinfectionStationPlacements);
    const environment = mapGroupProps('mapInspector.environmentFields.title'),
        stationGroup = mapGroupProps('mapInspector.environmentFields.stations');
    return (
        <div className="grid min-w-0 gap-[18px]" data-zone-environment>
            <PanelSection title={environment.title} help={t('mapInspector.environmentFields.countHelp')}>
                {data
                    ? mapControlsIn('environment.spawns').map(control => {
                          const id = Number(control.path);
                          return (
                              <MapField
                                  key={control.key}
                                  control={control.key}
                                  value={zoneStaticCount(zone, id)}
                                  onCommit={count => edit(row => setZoneStaticCount(row, id, count, data))}
                              />
                          );
                      })
                    : null}
                <MapField
                    control="map-zone-environment.environmentFields.corpses"
                    value={String(nativeNumber(zone.nativeFields.CorpsesInZone) ?? 0)}
                    onCommit={value =>
                        edit(row => {
                            row.nativeFields.CorpsesInZone = Number(value);
                        })
                    }
                />
            </PanelSection>
            <PanelSection
                title={stationGroup.title}
                help={stationGroup.help || undefined}
                count={stations.length || undefined}
                actions={
                    <IconButton
                        size="icon-xs"
                        label={t('mapInspector.environmentFields.addStation')}
                        icon={<Plus />}
                        onClick={() =>
                            edit(row => {
                                row.nativeFields.DisinfectionStationPlacements = [
                                    ...nativeObjects(row.nativeFields.DisinfectionStationPlacements),
                                    {PlacementWeights: placementWeights('any'), AreaSeedOffset: 0, MarkerSeedOffset: 0}
                                ];
                            })
                        }
                    />
                }
            >
                {stations.map((station, index) => (
                    <div className="flex min-w-0 items-center gap-1" key={index} data-disinfection-station={index}>
                        <div className="min-w-0 flex-1">
                            <MapField
                                control="map-zone-environment.environmentFields.stationPosition"
                                params={{n: index + 1}}
                                value={placementMode(station)}
                                choices={[
                                    ...(placementMode(station) === 'custom' ? [['custom', t('mapInspector.environmentFields.custom')] as const] : []),
                                    ...zonePlacementModes.map(mode => [mode, t('mapInspector.environmentFields.position.' + mode)] as const)
                                ]}
                                onCommit={mode =>
                                    edit(row => {
                                        nativeObjects(row.nativeFields.DisinfectionStationPlacements)[index].PlacementWeights = placementWeights(mode);
                                    })
                                }
                            />
                        </div>
                        <IconButton
                            variant="destructive-ghost"
                            size="icon-xs"
                            label={t('map.delete')}
                            icon={<Trash2 />}
                            onClick={() =>
                                edit(row => {
                                    row.nativeFields.DisinfectionStationPlacements = nativeObjects(row.nativeFields.DisinfectionStationPlacements).filter(
                                        (_, i) => i !== index
                                    );
                                })
                            }
                        />
                    </div>
                ))}
            </PanelSection>
        </div>
    );
}
