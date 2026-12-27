import {mapGroupProps} from '../../../forge/map/map-fields.ts';
import {MapField} from './map-fields.tsx';
import {useState} from 'react';
import {Plus, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {openDialog} from '../../../shared/ui/dialog-host.tsx';
import {DialogShellBody} from '../../../shared/editor/dialog-shell.tsx';
import {effectDialogClass} from './map-zone-event-dialog.tsx';
import {
    sceneScanStartEvents,
    sceneScans,
    listSceneScanHosts,
    createSceneScan,
    editSceneScan,
    removeSceneScan,
    replaceSceneScanEvents,
    setSceneScanSource,
    type AuthoredSceneScanPlacement,
    type SceneScanRow
} from '../../../forge/map/map-native-scene-scan.ts';
import {controlEvents} from '../../../forge/map/map-native-commands.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {PanelSection} from '../../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {ChoiceField, type Choice} from './map-fields.tsx';
import {MapSavedEffects} from './map-effect-fields.tsx';
import {ScanSource, pickScanPreset} from './map-scan-picker.tsx';
import {paletteRoomIds} from '../place/map-place-actions.tsx';
import {openAdd} from '../place/map-add-context.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {MapState} from '../state/map-state.ts';
import {groundPoint, placementGround} from '../../../forge/map/map-placement-ground.ts';
import {scanSourceMode} from '../../../forge/map/map-scan-source.ts';
import {ScanAlarmFields, type MapDoorAlarmProps} from './map-door-alarm.tsx';
import {ScanCoverageFields} from './map-scan-coverage-fields.tsx';
import {applyScanMode, doorScanMode, type DoorScanMode} from '../../../forge/map/map-native-door.ts';
import {ScanWaveLists} from './map-scan-waves.tsx';
import {ownScan, setScanCoverage} from '../../../forge/map/map-scan-coverage.ts';
import {zoneEntryRoom} from '../../../forge/map/map-room-topology.ts';
import {TerminalCommandEditor, type NativeEditorScope, type RunTask} from './map-native-zone.tsx';
import type {NativeMapProject} from '../../../forge/map/map-types.ts';
import {nativeFieldLabel, type NativeMutate} from './map-native-editor-model.ts';
import type {NativeEventEntry} from '../../../forge/map/map-native-event-index.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';

/** 场景扫描：原有扫描点或作者地面位置共用原生场景扫描行。扫描和门一样是“原版扫描 / 自定义扫描”二选一
 *  （`ScanSource`）；自定义扫描的方式与警报、站位、轮数、覆盖和警报敌人就地改。完成时的效果和门上一样列成一条条，
 *  看不懂的原生事件交给检查器。门、终端和别的效果用「启动扫描」启动它。 */

type ScanMode = Exclude<DoorScanMode, 'none'>;
/** Where a start event lives, in the words the sequence page uses: the zone (or the level) and the native
 *  trigger it belongs to. The owner's datablock number is never shown. */
const startOrigin = (project: NativeMapProject, entry: NativeEventEntry) =>
    `${entry.zoneId && project.zones.some(zone => zone.id === entry.zoneId) ? zoneTitle(project, entry.zoneId) : project.name} · ${nativeFieldLabel(entry.collection)}`;
type EditScan = (update: (row: NativeDataBlock) => void) => boolean;

/** 打开一条原生事件：属主类型、属主编号和事件在属主里的路径。 */
type InspectNativeEvent = (ownerType: string, ownerId: number, path: (string | number)[]) => void;
export interface SceneScanEditorProps {
    store?: MapState;
    project: NativeMapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    zoneIndex: number;
    mutate: NativeMutate;
    run: RunTask;
    signal: AbortSignal;
    inspect: InspectNativeEvent;
    selectRoutePoint: MapDoorAlarmProps['selectRoutePoint'];
    /** 装上一个场景扫描之后提示下一步（它要有东西来启动）。 */
    created: () => void;
}
export function SceneScanEditor({
    store,
    project,
    game,
    data,
    layoutId,
    zoneIndex,
    mutate,
    run,
    signal,
    inspect,
    selectRoutePoint,
    created
}: SceneScanEditorProps) {
    const candidates = listSceneScanHosts(project, game, data, layoutId, zoneIndex),
        available = candidates.filter(row => row.available);
    const [host, setHost] = useState<string>(() => String(available[0]?.key ?? ''));
    const placements = sceneScans(game, data).filter(
        (row): row is SceneScanRow & {placement: AuthoredSceneScanPlacement} =>
            row.layoutId === layoutId && row.zoneIndex === zoneIndex && typeof row.placement.authorId === 'string'
    );
    const hostChoices: Choice[] = available.map((row, index): Choice => [row.key, t('mapNativeSceneScanUi.originalPoint', {n: index + 1})]);
    // 新装的扫描先用这个扫描点在原版关卡里用的那个原版预设（原版扫描）；要换预设或自己排轮次，在它自己的扫描区里改。
    const chosen = available.find(row => row.key === host) ?? available[0];
    const zoneId = Object.entries(game.bindings.zones).find(([, row]) => row.index === zoneIndex && game.bindings.layouts[row.layoutId]?.id === layoutId)?.[0];
    const placeable = paletteRoomIds(project),
        rooms = project.rooms.filter(room => room.zoneId === zoneId && placeable.has(room.id));
    const [selectedRoom, setSelectedRoom] = useState('');
    const room = rooms.find(row => row.id === selectedRoom) ?? rooms[0];
    const layout = blockFor(game, data, 'LevelLayout', layoutId);
    if (!layout) throw Error('Scene scan layout no longer exists');
    // 一组：标题行的 ＋ 在选中的扫描宿主上装一个扫描；宿主不止一个时上面多一行选宿主。每个已装的扫描是一行，点开就地编辑。
    const group = mapGroupProps('mapNativeEventIndexUi.sceneScans');
    return (
        <PanelSection
            title={group.title}
            help={group.help || undefined}
            count={placements.length || undefined}
            data-scene-scans={zoneIndex}
            actions={
                <IconButton
                    size="icon-xs"
                    icon={<Plus />}
                    label={t('mapNativeSceneScanUi.createIndependentSceneScan')}
                    disabled={!chosen}
                    disabledReason={chosen ? undefined : t('mapNativeSceneScanUi.noUnusedUniquelyMatchedHostChooseA')}
                    onClick={() =>
                        run(() => {
                            if (
                                chosen &&
                                mutate(draft => {
                                    createSceneScan(project, draft, data, {layoutId, zoneIndex, hostKey: chosen.key, scanId: chosen.scanId});
                                })
                            )
                                created();
                        })
                    }
                />
            }
        >
            {store && room ? (
                <div className="contents" data-scan-placement="">
                    <ChoiceField
                        label={t('mapNativeSceneScanUi.room')}
                        value={room.id}
                        choices={rooms.map(row => [row.id, roomTitle(project, row, store.doc.nativeTemplates)] as const)}
                        onCommit={setSelectedRoom}
                    />
                    <PropertyRow label="">
                        <span className="flex items-center gap-1">
                            <Button
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                    run(async () => {
                                        const preset = await pickScanPreset(signal, game, data, 0);
                                        if (preset !== null)
                                            openAdd(store, {
                                                entry: {kind: 'scan', id: crypto.randomUUID(), scanId: preset, title: t('mapNativeSceneScanUi.placeAtPoint')},
                                                roomId: room.id
                                            });
                                    })
                                }
                            >
                                {t('mapNativeSceneScanUi.placeAtPoint')}
                            </Button>
                            <FieldHelp text={t('mapNativeSceneScanUi.floorRequired')} />
                        </span>
                    </PropertyRow>
                </div>
            ) : null}
            {!chosen && !room ? (
                <p role="status" className="map-help" data-scene-scan-unavailable="">
                    {t('mapNativeSceneScanUi.noUnusedUniquelyMatchedHostChooseA')}
                </p>
            ) : null}
            {available.length > 1 ? (
                <MapField control="map-native-scenes.existingHost" value={chosen?.key ?? ''} choices={hostChoices} onCommit={setHost} />
            ) : null}
            {placements.map(({placement}) => (
                <SceneScanGroup
                    key={placement.authorId}
                    {...{store, project, game, data, layoutId, layout, zoneIndex, placement, mutate, run, signal, inspect, selectRoutePoint}}
                />
            ))}
        </PanelSection>
    );
}

/** 一个已放置的场景扫描：扫描方式与警报、站位、轮数与覆盖、警报敌人、完成时的效果、谁来启动它，以及删除。 */
function SceneScanGroup({
    store,
    project,
    game,
    data,
    layoutId,
    layout,
    zoneIndex,
    placement,
    mutate,
    run,
    signal,
    inspect,
    selectRoutePoint
}: {
    store?: MapState;
    project: NativeMapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    layout: NativeDataBlock;
    zoneIndex: number;
    placement: AuthoredSceneScanPlacement;
    mutate: NativeMutate;
    run: RunTask;
    signal: AbortSignal;
    inspect: InspectNativeEvent;
    selectRoutePoint: MapDoorAlarmProps['selectRoutePoint'];
}) {
    const id = placement.authorId,
        scan = typeof placement.ChainedPuzzle === 'number' ? blockFor(game, data, 'ChainedPuzzle', placement.ChainedPuzzle) : undefined;
    const starts = sceneScanStartEvents(game, data, id);
    // 这个扫描所在的工程区域：画移动路线时第一批点放在它的入口房间。
    const zoneId = Object.entries(game.bindings.zones).find(([, row]) => row.index === zoneIndex && game.bindings.layouts[row.layoutId]?.id === layoutId)?.[0];
    const zoneRow = nativeObjects(layout.Zones).findIndex(row => row.LocalIndex === zoneIndex);
    const scanRow = nativeObjects(nativeObjects(layout.Zones)[zoneRow]?.WorldEventChainedPuzzleDatas).findIndex(row => row.authorId === id);
    const edit: EditScan = update => mutate(draft => editSceneScan(draft, data, id, update));
    const own = (draft: NativeEditingDocument, edited: NativeMapProject) => ownScan(edited, draft, data, {kind: 'scene', placementId: id});
    /** 效果编辑窗口：`scope` 决定是加到完成时的效果里，还是给别处加一条启动这个扫描的事件。 */
    const open = (title: string, scope: NativeEditorScope) =>
        void openDialog(
            signal,
            finish => (
                <DialogShellBody title={title} flush>
                    <TerminalCommandEditor
                        project={project}
                        game={game}
                        data={data}
                        layoutId={layoutId}
                        layout={layout}
                        state={{}}
                        scope={scope}
                        onCancel={() => finish(null)}
                        run={run}
                        mutate={operation => {
                            const ok = mutate(operation);
                            if (ok) finish(null);
                            return ok;
                        }}
                    />
                </DialogShellBody>
            ),
            {size: 'lg', className: effectDialogClass}
        );
    const solved = t('mapNativeSceneScanUi.thisScanIsSolved');
    const mode = doorScanMode(scan) as ScanMode;
    return (
        <details className="map-scene-scan" data-scene-scan={id}>
            <summary>
                <strong>{t(placement.authorPlacement ? 'mapNativeSceneScanUi.placedScan' : 'mapNativeSceneScanUi.originalPoint', {n: scanRow + 1})}</strong>
                <span>
                    {!scan
                        ? ''
                        : scanSourceMode(data, scan.persistentID) === 'custom'
                          ? t('mapInspector.scanSource.custom')
                          : String(scan.name ?? scan.persistentID)}
                </span>
            </summary>
            <div className="map-scene-scan-body">
                <ScanSource
                    game={game}
                    data={data}
                    signal={signal}
                    scan={scan}
                    edit={edit}
                    choose={choice => mutate((draft, edited) => setSceneScanSource(edited, draft, data, id, choice))}
                    waves={
                        scan && mode !== 'scan' ? (
                            <ScanWaveLists
                                project={project}
                                game={game}
                                data={data}
                                scan={scan}
                                owner={{kind: 'scene', placementId: id}}
                                mutate={mutate}
                                data-scene-scan-enemies=""
                            />
                        ) : null
                    }
                >
                    {scan ? (
                        <>
                            <MapField
                                control="map-native-scenes.scanSource.kind"
                                value={mode}
                                onCommit={value => edit(row => applyScanMode(row, data, value as ScanMode))}
                            />
                            <ScanAlarmFields game={game} project={project} data={data} scan={scan} mode={mode} edit={edit} />
                            {placement.authorPlacement ? (
                                <p className="map-help">
                                    {t('mapNativeSceneScanUi.position', {point: placement.authorPlacement.position.map(n => n.toFixed(2)).join(', ')})}
                                </p>
                            ) : (
                                <ScenePosition scan={scan} edit={edit} />
                            )}
                            <ScanCoverageFields
                                store={store}
                                project={project}
                                view={game}
                                scan={scan}
                                entryRoomId={placement.authorPlacement?.roomId ?? (zoneId ? zoneEntryRoom(project, zoneId)?.id : undefined)}
                                selectRoutePoint={selectRoutePoint}
                                commit={rows => {
                                    let puzzle = '';
                                    const ok = mutate((draft, edited) => {
                                        puzzle = own(draft, edited as NativeMapProject);
                                        const previous = edited.scanCoverage?.find(entry => entry.puzzle === puzzle)?.rows ?? [];
                                        const placed = placement.authorPlacement;
                                        const grounded = rows.map(row => {
                                            if (!placed || !row.route || previous.some(old => old.component === row.component && old.route)) return row;
                                            const room = edited.rooms.find(room => room.id === placed.roomId),
                                                floor = room && placementGround(room);
                                            const end =
                                                room && floor && groundPoint(room, floor, placed.position[0] + 2, placed.position[2], placed.position[1]);
                                            if (!end) throw Error(t('mapNativeSceneScanUi.floorRequired'));
                                            return {
                                                ...row,
                                                route: {
                                                    ...row.route,
                                                    points: [
                                                        {roomId: placed.roomId, position: [...placed.position] as [number, number, number]},
                                                        {roomId: placed.roomId, position: end}
                                                    ]
                                                }
                                            };
                                        });
                                        setScanCoverage(edited, draft, data, puzzle, grounded);
                                    });
                                    return ok ? puzzle : null;
                                }}
                            />
                        </>
                    ) : null}
                </ScanSource>
                <section className="map-door-effect-group">
                    <header>
                        <h4>{solved}</h4>
                        <IconButton
                            label={t('mapShell.addEffect') + ' · ' + solved}
                            icon={<Plus />}
                            size="icon-xs"
                            onClick={() =>
                                open(solved, {
                                    zoneIndex,
                                    triggerRows: [['done', solved]],
                                    triggers: ['done'],
                                    add: (draft, options) => replaceSceneScanEvents(draft, data, id, () => false, controlEvents(draft, data, layoutId, options))
                                })
                            }
                        />
                    </header>
                    <MapSavedEffects
                        project={project}
                        game={game}
                        data={data}
                        layoutId={layoutId}
                        events={nativeObjects(placement.EventsOnScanDone)}
                        waves={{type: 'LevelLayout', id: layoutId, mutate}}
                        onInspect={index =>
                            inspect('LevelLayout', layoutId, ['Zones', zoneRow, 'WorldEventChainedPuzzleDatas', scanRow, 'EventsOnScanDone', index])
                        }
                        onReplace={(member, value) =>
                            mutate((draft, edited) =>
                                replaceSceneScanEvents(
                                    draft,
                                    data,
                                    id,
                                    member,
                                    value ? controlEvents(draft, data, layoutId, {...value, zoneIndex, project: edited}) : []
                                )
                            )
                        }
                    />
                </section>
                <section className="map-door-effect-group">
                    <header>
                        <h4>{t('mapNativeSceneScanUi.startedBy')}</h4>
                        <IconButton
                            label={t('mapNativeSceneScanUi.addStart')}
                            icon={<Plus />}
                            size="icon-xs"
                            onClick={() => open(t('mapNativeSceneScanUi.addStart'), {zoneIndex, sceneScanId: id})}
                        />
                    </header>
                    {starts.length ? (
                        <div className="map-saved-effects">
                            {starts.map(entry => (
                                <section className="map-saved-effect" key={entry.ownerType + entry.ownerId + entry.path.join('/')}>
                                    <div className="map-saved-effect-row">
                                        <button type="button" onClick={() => inspect(entry.ownerType, entry.ownerId, entry.path)}>
                                            <strong>{t('mapNativeCommands.startScan')}</strong>
                                            <span>{startOrigin(project, entry)}</span>
                                        </button>
                                    </div>
                                </section>
                            ))}
                        </div>
                    ) : (
                        <p className="map-help">{t('mapNativeSceneScanUi.noStart')}</p>
                    )}
                </section>
                <Button
                    size="sm"
                    variant="destructive-ghost"
                    className="justify-self-start"
                    onClick={() => run(() => mutate((draft, edited) => removeSceneScan(edited, draft, data, id)))}
                >
                    <Trash2 />
                    {t('mapNativeSceneScanUi.removeThisScanPlacementRetainStartEvents')}
                </Button>
            </div>
        </details>
    );
}

/** 扫描圈放在哪：就在扫描宿主上，或在宿主所在区域里按距离随机挑点（原版 `UseRandomPositions` 与两个距离）。
 *  区域里预先摆好的固定扫描点是启动事件自己的开关，在「启动扫描」效果里选。 */
function ScenePosition({scan, edit}: {scan: NativeDataBlock; edit: EditScan}) {
    const random = scan.UseRandomPositions === true;
    return (
        <section className="map-panel-section" data-scene-scan-position={random ? 'random' : 'host'}>
            <MapField
                control="map-native-scenes.doorAlarm.where"
                value={random ? 'random' : 'host'}
                onCommit={value =>
                    edit(row => {
                        row.UseRandomPositions = value === 'random';
                    })
                }
            />
            {random ? (
                <div className="map-field-pair">
                    <MapField
                        control="map-native-scenes.fromHost"
                        value={nativeNumber(scan.WantedDistanceFromStartPos) ?? 0}
                        onCommit={value =>
                            edit(row => {
                                row.WantedDistanceFromStartPos = value;
                            })
                        }
                    />
                    <MapField
                        control="map-native-scenes.doorAlarm.between"
                        value={nativeNumber(scan.WantedDistanceBetweenPuzzleComponents) ?? 0}
                        onCommit={value =>
                            edit(row => {
                                row.WantedDistanceBetweenPuzzleComponents = value;
                            })
                        }
                    />
                </div>
            ) : null}
        </section>
    );
}
