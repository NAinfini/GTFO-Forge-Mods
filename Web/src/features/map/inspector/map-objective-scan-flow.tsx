import {useState} from 'react';
import {Plus, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {nativeNumber} from '../../../forge/map/map-native-values.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {chooseScanSource, clearScanSource, type ScanSourceChoice} from '../../../forge/map/map-scan-source.ts';
import {ownScan, scanForHost, scanViewId, setScanCoverage, type ObjectiveScanField, type ScanCoverageHost} from '../../../forge/map/map-scan-coverage.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {ScanSource, pickNewScan} from './map-scan-picker.tsx';
import {ScanCoverageFields} from './map-scan-coverage-fields.tsx';
import {ScanWaveLists} from './map-scan-waves.tsx';
import {applyScanMode, doorScanMode, type DoorScanMode} from '../../../forge/map/map-native-door.ts';
import {ChoiceField} from './map-fields.tsx';
import {MapField} from './map-fields.tsx';
import {MapNativeTextField} from './map-native-text-field.tsx';
import type {NativeMutate} from './map-native-editor-model.ts';
import type {MapState} from '../state/map-state.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {objectiveScanLabel} from '../map-scan-origins.ts';

/** Task stages share the door/scene source, coverage and wave editors, with no second authoring payload. */
export function ObjectiveScanFlow({
    store,
    project,
    game,
    data,
    objectiveId,
    field,
    layoutId,
    mutate,
    signal
}: {
    store?: MapState;
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    objectiveId: number;
    field: Exclude<ObjectiveScanField, 'ChainedPuzzleAtExit'>;
    layoutId: number;
    mutate: NativeMutate;
    signal: AbortSignal;
}) {
    const host: ScanCoverageHost = {kind: 'objective', objectiveId, field};
    const scanId = scanForHost(game, data, host),
        scan = scanId ? blockFor(game, data, 'ChainedPuzzle', scanId) : undefined;
    const title = objectiveScanLabel(field),
        mode = doorScanMode(scan),
        [roomId, setRoomId] = useState('');
    const rooms = project.rooms.filter(room => {
        const zone = game.bindings.zones[room.zoneId];
        return zone && game.bindings.layouts[zone.layoutId]?.id === layoutId;
    });
    const choose = (choice: ScanSourceChoice) =>
        mutate((draft, edited) =>
            editNativeBlock(draft, data, 'WardenObjective', objectiveId, row => {
                chooseScanSource(
                    edited,
                    draft,
                    data,
                    nativeNumber(row[field]),
                    choice,
                    id => {
                        row[field] = id;
                    },
                    title
                );
            })
        );
    const edit = (update: (row: NativeDataBlock) => void) =>
        mutate((draft, edited) => {
            const puzzle = ownScan(edited, draft, data, host);
            editNativeBlock(draft, data, 'ChainedPuzzle', scanViewId(draft, puzzle)!, update);
        });
    // 加扫描直接打开原版扫描清单；要自己逐轮搭，点清单底栏的「改用自定义扫描」。
    const add = () =>
        void pickNewScan(signal, game, data, title).then(choice => {
            if (choice === 'custom') choose({mode: 'custom'});
            else if (choice !== null) choose({mode: 'vanilla', preset: choice});
        });
    return (
        <section className="map-objective-group grid gap-2" data-objective-scan={field}>
            <header>
                <h4 className="m-0 text-ui-sm font-semibold">{title}</h4>
                {scan ? (
                    <IconButton
                        size="icon-xs"
                        variant="destructive-ghost"
                        icon={<Trash2 />}
                        label={t('mapInspector.scanSource.remove')}
                        onClick={() =>
                            mutate((draft, edited) =>
                                editNativeBlock(draft, data, 'WardenObjective', objectiveId, row =>
                                    clearScanSource(edited, draft, data, nativeNumber(row[field]), id => {
                                        row[field] = id;
                                    })
                                )
                            )
                        }
                    />
                ) : (
                    <IconButton size="icon-xs" icon={<Plus />} label={t('mapFlow.scan.add')} onClick={add} />
                )}
            </header>
            {scan ? (
                <ScanSource
                    game={game}
                    data={data}
                    scan={scan}
                    signal={signal}
                    choose={choose}
                    edit={edit}
                    waves={
                        mode !== 'scan' ? (
                            <ScanWaveLists store={store} project={project} game={game} data={data} scan={scan} owner={host} mutate={mutate} />
                        ) : null
                    }
                >
                    <MapField
                        control="map-native-scenes.scanSource.kind"
                        value={mode}
                        onCommit={value => edit(row => applyScanMode(row, data, value as Exclude<DoorScanMode, 'none'>))}
                    />
                    <MapNativeTextField
                        control="map-door-alarm.doorAlarm.alarmName"
                        value={scan.PublicAlarmName}
                        view={game}
                        data={data}
                        project={project}
                        onCommit={value =>
                            edit(row => {
                                row.PublicAlarmName = value;
                            })
                        }
                    />
                    <MapField
                        control="map-door-alarm.scanHudNearOnly"
                        value={scan.OnlyShowHUDWhenPlayerIsClose === true}
                        onCommit={value =>
                            edit(row => {
                                row.OnlyShowHUDWhenPlayerIsClose = value;
                            })
                        }
                    />
                    <ChoiceField
                        label={t('mapFlow.scan.routeRoom')}
                        value={rooms.some(room => room.id === roomId) ? roomId : ''}
                        choices={[
                            ['', t('mapFlow.scan.chooseRoom')],
                            ...rooms.map(room => [room.id, roomTitle(project, room, store?.doc.nativeTemplates ?? [])] as const)
                        ]}
                        onCommit={setRoomId}
                    />
                    <ScanCoverageFields
                        store={store}
                        project={project}
                        view={game}
                        scan={scan}
                        entryRoomId={rooms.some(room => room.id === roomId) ? roomId : undefined}
                        selectRoutePoint={store ? (id, roomId) => void store.setSelection({type: 'scan-point', id, roomId}) : undefined}
                        commit={rows => {
                            let puzzle = '';
                            const ok = mutate((draft, edited) => {
                                puzzle = ownScan(edited, draft, data, host);
                                setScanCoverage(edited, draft, data, puzzle, rows);
                            });
                            return ok ? puzzle : null;
                        }}
                    />
                </ScanSource>
            ) : scanId ? (
                <p role="alert" className="map-help">
                    {t('mapFlow.scan.missingDefinition')}
                </p>
            ) : null}
        </section>
    );
}
