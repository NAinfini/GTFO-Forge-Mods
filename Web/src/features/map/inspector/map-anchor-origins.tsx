import {t} from '../../../shared/i18n/i18n.ts';
import {PanelWarning, SummaryRow} from '../../../shared/ui/panel-section.tsx';
import {scanViewId} from '../../../forge/map/map-scan-coverage.ts';
import {startingWaveAuthorPrefix, waveReferences} from '../../../forge/map/map-waves.ts';
import {startingWaveSchedules} from '../../../forge/map/map-starting-waves.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {scanOrigins, scanOriginLabel, openScanOrigin, type ScanOrigin} from '../map-scan-origins.ts';
import {openWaveHost} from '../level/map-wave-list.tsx';
import {wavePlaceText, wavePlaces} from '../../../forge/map/map-wave-places.ts';
import type {MapState} from '../state/map-state.ts';
import {NativeAuthoring} from './map-native-editor.tsx';
import {notify} from '../../../shared/ui/toast.tsx';

function OriginRows({store, project, origins}: {store: MapState; project: MapProject; origins: ScanOrigin[]}) {
    return (
        <>
            {origins.map((origin, index) => (
                <SummaryRow
                    key={index}
                    label={t('mapFlow.scan.backToSource')}
                    value={scanOriginLabel(project, origin)}
                    onClick={() => openScanOrigin(store, origin)}
                />
            ))}
        </>
    );
}

/** Point selection keeps the canonical puzzle/component/index address, including scene and task scans. */
export function ScanPointOrigins({store, puzzle}: {store: MapState; puzzle: string}) {
    return (
        <NativeAuthoring store={store}>
            {({project, game, data}) => {
                const id = scanViewId(game, puzzle),
                    origins = id === undefined ? [] : scanOrigins(project, game, data, id);
                return origins.length ? (
                    <OriginRows store={store} project={project} origins={origins} />
                ) : (
                    <PanelWarning>{t('mapFlow.scan.sourceMissing')}</PanelWarning>
                );
            }}
        </NativeAuthoring>
    );
}

/** The selected anchor opens its exact wave using the existing editor and writer; host links use live references. */
export function WavePointOrigins({store, waveId}: {store: MapState; waveId: string}) {
    return (
        <NativeAuthoring store={store}>
            {({project, game, data}) => {
                const wave = project.waves?.find(wave => wave.id === waveId);
                if (!wave) return <PanelWarning>{t('mapShell.waveSpawn.missing')}</PanelWarning>;
                const hosts = wavePlaces(waveReferences(project, game, waveId, data));
                const origins = hosts.flatMap(host =>
                    host.kind === 'scan' || host.kind === 'chained-puzzle' ? scanOrigins(project, game, data, host.id) : []
                );
                return (
                    <div className="grid gap-1" data-wave-point-origins="">
                        <SummaryRow
                            label={t('mapFlow.wave.backToWave')}
                            value={wave.name}
                            onClick={() => void store.setSelection({type: 'level-row', id: 'reinforcements/' + waveId})}
                        />
                        <OriginRows store={store} project={project} origins={origins} />
                        {hosts
                            .filter(host => host.kind !== 'scan' && host.kind !== 'chained-puzzle')
                            .map((host, index) => (
                                <SummaryRow
                                    key={index}
                                    label={t('mapFlow.wave.backToSource')}
                                    value={wavePlaceText(project, game, data, host)}
                                    onClick={() => openHost(store, game, data, host)}
                                />
                            ))}
                    </div>
                );
            }}
        </NativeAuthoring>
    );
}
function openHost(store: MapState, game: NativeEditingDocument, data: NativeGameData, host: Parameters<typeof openWaveHost>[3]): void {
    if (host.kind === 'scout') {
        void store.setSelection({type: 'level-row', id: 'reinforcements/scouts'});
        return;
    }
    if (host.kind === 'starting') {
        const project = store.doc.project,
            objective = blockFor(game, data, 'WardenObjective', host.id);
        const schedules = project && objective ? startingWaveSchedules(project, game, data, objective) : [];
        const schedule = host.effectId
            ? schedules.find(row => row.id === startingWaveAuthorPrefix + host.effectId)
            : schedules.find(row => host.index !== undefined && row.indices.includes(host.index));
        if (schedule) {
            void store.setSelection({type: 'level-row', id: 'reinforcements/' + schedule.id});
            return;
        }
    }
    if (!openWaveHost(store, game, data, host)) notify(t('mapFlow.wave.sourceMissing'));
}
