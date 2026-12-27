import {mapGroupProps} from '../../../forge/map/map-fields.ts';
import {nativeNumber, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type ScanCoverageHost} from '../../../forge/map/map-scan-coverage.ts';
import {type MapWaveHost} from '../../../forge/map/map-wave-data.ts';
import {wavesForHost} from '../../../forge/map/map-waves.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {HostWaveList} from '../level/map-wave-list.tsx';
import {assignScanWaves, wavePickerRows} from '../../../forge/map/map-wave-picker.ts';
import {MapFieldHeading} from '../map-info.tsx';
import type {NativeMutate} from './map-native-editor-model.ts';
import type {MapState} from '../state/map-state.ts';

/** 门和场景扫描都从本关清单选择整套与逐扫描波次。首次编辑先为真实宿主复制扫描，
 *  再在同一笔工程事务里写清单和原生投影，保留其它宿主共用的原版预设。 */
export function ScanWaveLists({
    store,
    project,
    game,
    data,
    scan,
    owner,
    mutate,
    ...attrs
}: {
    store?: MapState;
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    scan: NativeDataBlock;
    owner: ScanCoverageHost;
    mutate: NativeMutate;
    [key: `data-${string}`]: string | undefined;
}) {
    const whole: MapWaveHost = {kind: 'chained-puzzle', type: 'ChainedPuzzle', id: scan.persistentID};
    const wholeWaves = wavePickerRows(project, game, data, whole),
        components = nativeObjects(scan.ChainedPuzzle).length;
    const assign = (draft: NativeEditingDocument, edited: MapProject, scanIndex: number | null, waveIds: string[]) =>
        assignScanWaves(edited, draft, data, owner, scanIndex, waveIds);
    const write = (scanIndex: number | null, waveIds: string[]) => mutate((draft, edited) => assign(draft, edited, scanIndex, waveIds));
    const vanilla = !wholeWaves.length && !!nativeNumber(scan.SurvivalWaveSettings);
    return (
        <section className="map-panel-section grid gap-3" {...attrs} data-alarm-waves={wholeWaves.map(wave => wave.id).join(' ')}>
            <MapFieldHeading {...mapGroupProps('mapInspector.doorAlarm.enemies')} />
            <HostWaveList
                store={store}
                project={project}
                game={game}
                data={data}
                host={whole}
                waves={wholeWaves}
                mutate={mutate}
                label={t('mapWaves.hostList.wholeScan')}
                stack
                assign={(draft, edited, ids) => assign(draft, edited, null, ids)}
                onChange={ids => write(null, ids)}
                data-alarm-whole=""
            >
                {vanilla ? (
                    <p className="map-help m-0" data-alarm-vanilla="">
                        {t('mapWaves.hostList.vanillaAlarm')}
                    </p>
                ) : null}
            </HostWaveList>
            {Array.from({length: components}, (_, index) => {
                const host: MapWaveHost = {kind: 'scan', type: 'ChainedPuzzle', id: scan.persistentID, scanIndex: index};
                return (
                    <HostWaveList
                        key={index}
                        store={store}
                        project={project}
                        game={game}
                        data={data}
                        host={host}
                        waves={wavesForHost(project, game, data, host)}
                        mutate={mutate}
                        assign={(draft, edited, ids) => assign(draft, edited, index, ids)}
                        label={t('mapWaves.host.scan', {n: index + 1})}
                        onChange={ids => write(index, ids)}
                        data-alarm-scan={String(index)}
                    />
                );
            })}
        </section>
    );
}
