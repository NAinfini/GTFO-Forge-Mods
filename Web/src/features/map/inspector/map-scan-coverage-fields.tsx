import {useSyncExternalStore} from 'react';
import {ArrowDown, ArrowUp, Plus, Route, Trash2} from 'lucide-react';
import {mapControlsVisible, mapGroupProps} from '../../../forge/map/map-fields.ts';
import {placementGroundRevision, subscribePlacementGround} from '../../../forge/map/map-placement-ground.ts';
import {
    scanExpandedTypes,
    scanCoverageMinimumRoutePoints,
    scanRequiredItemLimit,
    scanRounds,
    withScanGroupPoints
} from '../../../forge/map/map-scan-coverage.ts';
import {
    scanComponentMoves,
    scanRouteLength,
    scanRoutePointId,
    scanRouteWarnings,
    withRoutePointAdded,
    withRoutePointChanged,
    withRoutePointRemoved,
    withRouteSpeed,
    withScanRoute,
    withoutScanRoute
} from '../../../forge/map/map-scan-route.ts';
import {hasScanSettings, scanShapeRadius} from '../../../forge/map/map-scan-appearance.ts';
import {nativeScanFacts, scanNativeSeconds, scanPreviewPoint} from '../../../forge/map/map-scan-preview.ts';
import {scanTypeLabel} from '../../../forge/map/map-scan-names.ts';
import type {NativeDataBlock, NativeEditingDocument} from '../../../forge/map/map-native-types.ts';
import type {MapProject, MapScanCoverage, MapScanMovement} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {XYZField} from '../../../shared/ui/number-field.tsx';
import {PropertyGroup, PropertyRow} from '../../../shared/ui/property-row.tsx';
import {roomTitleById} from '../../../forge/map/map-room-title.ts';
import {MapField} from './map-fields.tsx';
import {MapSelectField} from './map-select-field.tsx';
import {ScanAppearanceFields} from './map-scan-appearance.tsx';
import {formatNumber} from '../../../shared/i18n/format.ts';
/** 扫描覆盖：每个扫描组件按原版扫描圈判定，或改成自定义半径、整个房间、整个区域（站在房间或区域里任何地方都算在扫）；
 *  会移动的扫描还可以画自己的移动路线。改动先把这扇门的扫描复制成本工程自己的一份，不改原版或别的门共用的预设。
 *  房间 / 区域判定与路线的游戏效果尚未实测。 */
/** 秒数输入的上界：存储的倍率与回退速度都是 Single，秒数的倒数不能超出 Single 的范围。 */
const singleMax = 3.4028234663852886e38;
/** 路线长度一行：同房间的段给出米数，跨房间的段单独说明（要看游戏生成的房间位置）。 */
function RouteLength({route}: {route: NonNullable<MapScanCoverage['route']>}) {
    const {metres, crossRoom} = scanRouteLength(route);
    const length = t('mapInspector.scanRoute.length', {metres: formatNumber(metres, {maximumFractionDigits: 1})});
    return (
        <p className="map-help" data-scan-route-length={metres.toFixed(2)}>
            {crossRoom ? `${length} ${t('mapInspector.scanRoute.lengthCrossRoom', {count: crossRoom})}` : length}
        </p>
    );
}

export function ScanCoverageFields({
    store,
    project,
    view,
    scan,
    entryRoomId,
    selectRoutePoint,
    commit
}: {
    store?: MapState;
    project: MapProject;
    view: NativeEditingDocument;
    scan: NativeDataBlock;
    entryRoomId: string | undefined;
    selectRoutePoint: ((id: string, roomId: string) => void) | undefined;
    commit: (rows: MapScanCoverage[]) => string | null;
}) {
    useSyncExternalStore(subscribePlacementGround, placementGroundRevision, placementGroundRevision);
    const puzzle = Object.entries(view.bindings.blocks ?? {}).find(([, row]) => row.type === 'ChainedPuzzle' && row.id === scan.persistentID)?.[0];
    const rows = (puzzle ? project.scanCoverage?.find(entry => entry.puzzle === puzzle)?.rows : undefined) ?? [];
    const types = scanExpandedTypes(scan, rows),
        count = types.length,
        rounds = scanRounds(scan, rows);
    // 只有大件能作为必须带的物品：原版 iWardenObjectiveItem 由可搬运的大件实现。
    const bigItems = new Set(store?.doc.itemCatalog?.filter(entry => entry.category === 'carry').map(entry => entry.itemId));
    const carriable = project.rooms.flatMap(room =>
        (room.fixedItems ?? []).flatMap(item =>
            item.kind === 'item' && bigItems.has(item.itemId)
                ? [{id: item.id, room: roomTitleById(project, store?.doc.nativeTemplates ?? [], room.id) ?? room.id, itemId: item.itemId}]
                : []
        )
    );
    const itemName = (itemId: number) => store?.doc.itemCatalog?.find(entry => entry.itemId === itemId)?.publicName ?? String(itemId);
    if (!count) return null;
    const write = (component: number, next: MapScanCoverage | null) => {
        commit([...rows.filter(row => row.component !== component), ...(next ? [next] : [])].sort((a, b) => a.component - b.component));
    };
    const roomName = (id: string) => roomTitleById(project, store?.doc.nativeTemplates ?? [], id) ?? id;
    const typeName = (type: number) => scanTypeLabel(nativeScanFacts.get().presets.find(preset => preset.id === type)?.name ?? String(type));
    const rooms = project.rooms.map(room => ({value: room.id, label: roomName(room.id)}));
    const coordinates = {step: 0.1, format: {useGrouping: false, maximumSignificantDigits: 21}} as const;
    // 每个扫描一张卡，卡里是它自己的设置；集群那一轮再套一张卡，整轮共用的点数写在轮卡上、各个点的卡外面。
    const scanCard = (component: number, meta: string) => {
        const row = rows.find(item => item.component === component),
            mode = !row || row.coverage === 'preset' ? 'default' : row.coverage;
        const route = row?.route,
            teamSpeeds = row?.teamSpeeds,
            nativeSeconds = puzzle ? scanNativeSeconds(project, puzzle, component) : undefined,
            movement = row?.movement,
            moves = scanComponentMoves(types[component]);
        const {component: _component, coverage: _coverage, radius: _radius, shape: _shape, ...keep} = row ?? {};
        const required = row?.requiredItems ?? [],
            position = row?.position;
        // 团队倍率、移动方式与覆盖、路线互不影响：都关掉时，只剩原版判定的那一行整行删掉。
        const edit = (change: (base: MapScanCoverage) => void) => {
            const base: MapScanCoverage = row ? {...row} : {component, coverage: 'preset'};
            change(base);
            write(component, hasScanSettings(base) ? base : null);
        };
        const setTeamSpeeds = (next: [number, number, number, number] | undefined) =>
            edit(base => {
                if (next) base.teamSpeeds = next;
                else delete base.teamSpeeds;
            });
        const addPoint = (index: number, offset: readonly [number, number, number]) => {
            const id = commit(withRoutePointAdded(rows, component, index, offset));
            if (id && route) selectRoutePoint?.(scanRoutePointId({puzzle: id, component, index: index + 1}), route.points[index].roomId);
        };
        return (
            <PropertyGroup
                key={component}
                collapsible
                title={t('mapInspector.scanCoverage.component', {n: component + 1})}
                meta={meta}
                data-scan-component={component}
            >
                <div className="map-field-pair">
                    <MapField
                        control="map-door-alarm.scanCoverage.component"
                        params={{n: component + 1}}
                        value={mode}
                        onCommit={value =>
                            write(
                                component,
                                value === 'default'
                                    ? Object.keys(keep).length
                                        ? {component, coverage: 'preset', ...keep}
                                        : null
                                    : value === 'radius'
                                      ? {component, coverage: 'radius', radius: row?.radius ?? 4, ...keep}
                                      : {component, coverage: value as 'room' | 'zone', ...keep}
                            )
                        }
                    />
                    {row?.coverage === 'radius' ? (
                        <MapField
                            control="map-door-alarm.scanCoverage.radiusValue"
                            value={row.radius ?? 4}
                            onPreview={radius => store?.setScanRadiusDraft(radius === null || !puzzle ? null : {puzzle, component, radius})}
                            onCommit={value =>
                                edit(base => {
                                    base.radius = value;
                                    if (base.shape) {
                                        const ratio = value / scanShapeRadius(base.shape);
                                        base.shape = {...base.shape, width: base.shape.width * ratio, depth: base.shape.depth * ratio};
                                    }
                                })
                            }
                        />
                    ) : null}
                </div>
                <ScanAppearanceFields
                    row={row}
                    type={types[component]}
                    edit={edit}
                    select={
                        puzzle && row && selectRoutePoint
                            ? () => {
                                  const point = scanPreviewPoint(project, puzzle, row);
                                  if (point) selectRoutePoint(scanRoutePointId({puzzle, component, index: -1}), point.roomId);
                              }
                            : undefined
                    }
                />
                {!route ? (
                    <div className="grid gap-0.5" data-scan-position={component}>
                        <MapField
                            control="map-door-alarm.scanCoverage.fixedPosition"
                            value={!!position}
                            disabled={!entryRoomId}
                            onCommit={on =>
                                edit(base => {
                                    if (on && entryRoomId) base.position = {roomId: entryRoomId, position: [0, 0, 0]};
                                    else delete base.position;
                                })
                            }
                        />
                        {position ? (
                            <>
                                <PropertyRow label={t('mapInspector.scanRoute.room')}>
                                    <MapSelectField
                                        inline
                                        label={t('mapInspector.scanRoute.room')}
                                        value={position.roomId}
                                        items={rooms}
                                        onValueChange={roomId => {
                                            if (roomId)
                                                edit(base => {
                                                    base.position = {...position, roomId};
                                                });
                                        }}
                                    />
                                </PropertyRow>
                                <PropertyRow label={t('mapInspector.scanRoute.coordinates')} width="wide">
                                    <XYZField
                                        inline
                                        label={t('mapInspector.scanRoute.coordinates')}
                                        value={position.position}
                                        {...coordinates}
                                        onValueChange={next =>
                                            edit(base => {
                                                base.position = {...position, position: next};
                                            })
                                        }
                                    />
                                </PropertyRow>
                            </>
                        ) : null}
                    </div>
                ) : null}
                <div className="grid gap-0.5" data-scan-required-items={component}>
                    <MapField
                        control="map-door-alarm.scanCoverage.requiredItemAdd"
                        value=""
                        disabled={required.length >= scanRequiredItemLimit}
                        choices={[
                            {
                                value: '',
                                label: t(carriable.length ? 'mapInspector.scanCoverage.requiredItemPlaceholder' : 'mapInspector.scanCoverage.requiredItemNone'),
                                disabled: true
                            },
                            ...carriable
                                .filter(item => !required.includes(item.id))
                                .map(item => ({value: item.id, label: `${itemName(item.itemId)} · ${item.room}`}))
                        ]}
                        onCommit={value => {
                            if (value)
                                edit(base => {
                                    base.requiredItems = [...required, value];
                                });
                        }}
                    />
                    {required.map(id => {
                        const item = carriable.find(entry => entry.id === id);
                        return (
                            <PropertyRow
                                key={id}
                                label={
                                    <span className={item ? undefined : 'text-danger'}>
                                        {item ? `${itemName(item.itemId)} · ${item.room}` : t('mapInspector.scanCoverage.requiredItemMissing')}
                                    </span>
                                }
                            >
                                <IconButton
                                    variant="destructive-ghost"
                                    size="icon-xs"
                                    label={t('mapInspector.scanCoverage.requiredItemRemove')}
                                    icon={<Trash2 />}
                                    onClick={() =>
                                        edit(base => {
                                            const next = required.filter(entry => entry !== id);
                                            if (next.length) base.requiredItems = next;
                                            else delete base.requiredItems;
                                        })
                                    }
                                />
                            </PropertyRow>
                        );
                    })}
                </div>
                <div className="map-field-pair" data-scan-reduce={component}>
                    <MapField
                        control="map-door-alarm.scanCoverage.reduceOn"
                        value={!!row?.reduceSpeed}
                        onCommit={on =>
                            edit(base => {
                                if (on) base.reduceSpeed = 0.01;
                                else delete base.reduceSpeed;
                            })
                        }
                    />
                    {row?.reduceSpeed ? (
                        <MapField
                            control="map-door-alarm.scanCoverage.reduceSeconds"
                            value={1 / row.reduceSpeed}
                            min={1 / singleMax}
                            max={singleMax}
                            onCommit={value =>
                                edit(base => {
                                    base.reduceSpeed = 1 / value;
                                })
                            }
                        />
                    ) : null}
                </div>
                <div className="grid gap-1" data-scan-team-speeds={component}>
                    <MapField
                        control="map-door-alarm.scanCoverage.teamSpeeds"
                        value={!!teamSpeeds}
                        disabled={!nativeSeconds && !teamSpeeds}
                        onCommit={on => setTeamSpeeds(on ? [1, 1, 1, 1] : undefined)}
                    />
                    {teamSpeeds && nativeSeconds
                        ? teamSpeeds.map((factor, index) => (
                              <MapField
                                  control="map-door-alarm.scanCoverage.teamSize"
                                  params={{n: index + 1}}
                                  key={index}
                                  value={nativeSeconds[index]! / factor}
                                  min={nativeSeconds[index]! / singleMax}
                                  max={singleMax}
                                  unit={t('mapInspector.scanCoverage.secondsVanilla', {
                                      seconds: formatNumber(nativeSeconds[index]!, {maximumFractionDigits: 1})
                                  })}
                                  onCommit={value =>
                                      setTeamSpeeds(
                                          teamSpeeds.map((entry, at) => (at === index ? nativeSeconds[index]! / value : entry)) as [
                                              number,
                                              number,
                                              number,
                                              number
                                          ]
                                      )
                                  }
                              />
                          ))
                        : null}
                </div>
                {mapControlsVisible('map-door-alarm.visible.7', {moves}) ? (
                    <MapField
                        control="map-door-alarm.scanCoverage.movement"
                        value={movement ?? ''}
                        choices={[
                            {value: '', label: t('mapInspector.scanRoute.movementDefault')},
                            {value: 'None', label: t('mapInspector.scanRoute.movementNone')},
                            {value: 'Directional', label: t('mapInspector.scanRoute.movementDirectional')},
                            {value: 'Circular', label: t('mapInspector.scanRoute.movementCircular')}
                        ]}
                        help={t('mapInspector.scanRoute.movementHelp')}
                        onCommit={value =>
                            edit(base => {
                                if (value) base.movement = value as MapScanMovement;
                                else delete base.movement;
                            })
                        }
                    />
                ) : null}
                {mapControlsVisible('map-door-alarm.visible.8', {moves}) ? (
                    route ? (
                        <PropertyGroup {...mapGroupProps('mapInspector.scanRoute.title')} data-scan-route={component}>
                            <p className="map-help">{t('mapInspector.scanRoute.free3dHelp')}</p>
                            <MapField
                                control="map-door-alarm.scanRoute.speed"
                                value={route.speed}
                                onCommit={value => {
                                    commit(withRouteSpeed(rows, component, value));
                                }}
                            />
                            {route.points.map((point, index) => (
                                <PropertyGroup
                                    key={index}
                                    data-scan-route-point={index}
                                    title={
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="-ml-2 min-w-0 justify-start"
                                            disabled={!puzzle || !selectRoutePoint}
                                            onClick={() => puzzle && selectRoutePoint?.(scanRoutePointId({puzzle, component, index}), point.roomId)}
                                        >
                                            {t('mapInspector.scanRoute.point', {n: index + 1, room: roomName(point.roomId)})}
                                        </Button>
                                    }
                                    actions={
                                        <>
                                            <IconButton
                                                size="icon-xs"
                                                label={t('mapInspector.scanRoute.addAfter')}
                                                icon={<Plus />}
                                                onClick={() => addPoint(index, [2, 0, 0])}
                                            />
                                            <IconButton
                                                size="icon-xs"
                                                label={t('mapInspector.scanRoute.addAbove')}
                                                icon={<ArrowUp />}
                                                onClick={() => addPoint(index, [0, 2, 0])}
                                            />
                                            <IconButton
                                                size="icon-xs"
                                                label={t('mapInspector.scanRoute.addBelow')}
                                                icon={<ArrowDown />}
                                                onClick={() => addPoint(index, [0, -2, 0])}
                                            />
                                            <IconButton
                                                variant="destructive-ghost"
                                                size="icon-xs"
                                                label={t('mapInspector.scanRoute.remove')}
                                                icon={<Trash2 />}
                                                disabled={route.points.length <= scanCoverageMinimumRoutePoints}
                                                onClick={() => {
                                                    commit(withRoutePointRemoved(rows, component, index));
                                                }}
                                            />
                                        </>
                                    }
                                >
                                    <PropertyRow label={t('mapInspector.scanRoute.room')}>
                                        <MapSelectField
                                            inline
                                            label={t('mapInspector.scanRoute.room')}
                                            value={point.roomId}
                                            items={rooms}
                                            onValueChange={roomId => {
                                                if (roomId) commit(withRoutePointChanged(rows, component, index, {...point, roomId}));
                                            }}
                                        />
                                    </PropertyRow>
                                    <PropertyRow label={t('mapInspector.scanRoute.coordinates')} width="wide">
                                        <XYZField
                                            inline
                                            label={t('mapInspector.scanRoute.coordinates')}
                                            value={point.position}
                                            {...coordinates}
                                            onValueChange={position => {
                                                commit(withRoutePointChanged(rows, component, index, {...point, position}));
                                            }}
                                        />
                                    </PropertyRow>
                                </PropertyGroup>
                            ))}
                            <p className="map-help" data-scan-route-height-note="">
                                {t('mapInspector.scanRoute.heightNote')}
                            </p>
                            {row?.coverage === 'room' || row?.coverage === 'zone' ? (
                                <p role="alert" className="map-help" data-scan-route-membership="">
                                    {t('mapInspector.scanRoute.membershipNote')}
                                </p>
                            ) : null}
                            {scanRouteWarnings(project, puzzle ?? '', route).map(warning => (
                                <p role="alert" className="map-help" key={`${warning.index}:${warning.code}`} data-scan-route-warning={warning.code}>
                                    {t(`mapInspector.scanRoute.warning.${warning.code}`, {
                                        n: warning.index + 1,
                                        room: roomName(route.points[warning.index].roomId)
                                    })}
                                </p>
                            ))}
                            <RouteLength route={route} />
                            <Button
                                size="sm"
                                variant="destructive-ghost"
                                className="justify-self-start"
                                onClick={() => {
                                    commit(withoutScanRoute(rows, component));
                                }}
                            >
                                {t('mapInspector.scanRoute.clear')}
                            </Button>
                        </PropertyGroup>
                    ) : (
                        <Button
                            size="sm"
                            variant="secondary"
                            className="justify-self-start"
                            disabled={!entryRoomId}
                            disabledReason={entryRoomId ? undefined : t('mapInspector.scanRoute.noRoom')}
                            data-scan-route-start={component}
                            onClick={() => {
                                if (!entryRoomId) return;
                                const id = commit(withScanRoute(rows, component, entryRoomId));
                                if (id) selectRoutePoint?.(scanRoutePointId({puzzle: id, component, index: 0}), entryRoomId);
                            }}
                        >
                            <Route />
                            {t('mapInspector.scanRoute.start')}
                        </Button>
                    )
                ) : null}
            </PropertyGroup>
        );
    };
    return (
        <section className="map-panel-section" data-scan-coverage="">
            {rounds.map((round, index) => {
                const roundTitle = t('mapDoorInspector.roundNumber', {round: index + 1});
                if (!round.group) return scanCard(round.first, `${roundTitle} · ${typeName(round.type)}`);
                return (
                    <PropertyGroup
                        key={'round' + round.first}
                        title={`${roundTitle} · ${typeName(round.type)}`}
                        meta={t('mapInspector.scanCoverage.roundPoints', {points: round.count})}
                        data-scan-round={index}
                    >
                        <MapField
                            control="map-door-alarm.scanCoverage.groupPoints"
                            value={round.count}
                            onCommit={value => {
                                commit(withScanGroupPoints(rows, round, value));
                            }}
                        />
                        {Array.from({length: round.count}, (_, point) =>
                            scanCard(round.first + point, t('mapInspector.scanCoverage.roundPoint', {n: point + 1}))
                        )}
                    </PropertyGroup>
                );
            })}
            {scan.OnlyShowHUDWhenPlayerIsClose === true && rows.some(row => row.coverage === 'room' || row.coverage === 'zone' || row.coverage === 'radius') ? (
                <p role="alert" className="map-help" data-scan-hud-hidden="">
                    {t('mapInspector.scanCoverage.hudNearOnly')}
                </p>
            ) : null}
        </section>
    );
}
