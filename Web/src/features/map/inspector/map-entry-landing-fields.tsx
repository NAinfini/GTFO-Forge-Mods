import {useState} from 'react';
import {
    clearEntryLanding,
    clearPlayerLandings,
    entryLandingId,
    entryLandingPoint,
    landingZoneAllowed,
    setEntryLanding,
    startLandingMode,
    type StartLandingMode
} from '../../../forge/map/map-entry-landing.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {ChoiceField, NumberInput, VectorField} from './map-fields.tsx';
import {MapFieldHeading} from '../map-info.tsx';
import {roomPlacementGround} from '../place/map-ground-picker.tsx';
import {roomChoiceOptions} from '../../../forge/map/map-room-title.ts';
import {defaultGroundPoint} from '../../../forge/map/map-placement-ground.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {DimensionLandingsPanel} from './map-dimension-landings.tsx';
import {mainLandingDimension} from '../../../forge/map/map-dimension-landings.ts';

/** 让全队开局降落在这间房：点落在这间房离中心最近的一块空地上（房间原点可能在房间外面，所以不用原点），朝向沿用原来的。
 *  地面读不出或房间没有一块空地时不落点，照实提示，不默认到房间原点。 */
export function landPartyInRoom(store: MapState, roomId: string): boolean {
    const target = store.doc.project?.rooms.find(row => row.id === roomId);
    if (!target) return false;
    const current = store.beginMoveIntent();
    void roomPlacementGround(store, target)
        .then(ground => {
            const point = defaultGroundPoint(target, ground);
            if (current())
                store.change(
                    next => {
                        setEntryLanding(next, point, next.entryLanding?.yaw ?? 0, roomId);
                    },
                    {select: {id: roomId, type: 'room', roomId}}
                );
        })
        .catch(() => {
            if (current()) store.report(Error(t('mapExtraction.landingNoGround', {room: target.name})));
        });
    return true;
}

/** 「降落位置」：开局全队离座站在哪间房的哪个点、朝哪边。房间可以是主维度里的任意一间（不必是电梯井那间），
 *  点用数值输入，可悬空或在井内，不吸附也不投影。降落方式三选一：电梯原位、整队落在一个点、每位玩家各自的落点
 *  （维度落点的同一套四点设置，主维度一组；设了点的玩家离座后站在自己的点上，没设点的落在电梯原位）。
 *  只出现被选中那一种的设置和 3D 标记，选另一种时这一种的数据一并清掉（撤销可找回）。
 *  出现在进入房间和降落房间的侧栏里；换房间时点先落到新房间的地面上。 */
export function EntryLandingFields({store, roomId}: {store: MapState; roomId: string}) {
    useMapStore(store, s => [s.doc.project] as const);
    // 刚选了「每人落点」、还没放第一个点：数据上与电梯原位相同，面板先停在这一项上。
    const [pickedPlayers, setPickedPlayers] = useState(false);
    const project = store.doc.project;
    if (!project) return null;
    const landing = entryLandingPoint(project);
    const stored = startLandingMode(project),
        mode: StartLandingMode = stored === 'elevator' && pickedPlayers ? 'players' : stored;
    const allowed = new Set(project.rooms.filter(room => room.tile && landingZoneAllowed(project, room.zoneId)).map(room => room.id));
    if (project.entryRoomId !== roomId && landing?.roomId !== roomId)
        // 其余房间（主维度里已落格的）：一键让全队在这里开局；选了每人落点时不出现，要先在进入房间的降落方式里改。
        return allowed.has(roomId) && mode !== 'players' ? (
            <div className="grid min-w-0" data-entry-landing-here="">
                <SimpleTooltip label={t('mapExtraction.landHereHelp')}>
                    <Button size="sm" variant="secondary" className="w-full" onClick={() => landPartyInRoom(store, roomId)}>
                        {t('mapExtraction.landHere')}
                    </Button>
                </SimpleTooltip>
            </div>
        ) : null;
    // 从 3D 里点中降落点时改字段，选中留在降落点上。
    const select =
        store.sel.selection?.type === 'entry-landing'
            ? {id: entryLandingId, type: 'entry-landing' as const, roomId: landing?.roomId ?? roomId}
            : {id: roomId, type: 'room' as const, roomId};
    const dropInto = (targetId: string) => landPartyInRoom(store, targetId);
    const rooms = roomChoiceOptions(project, store.doc.nativeTemplates, zoneId => zoneTitle(project, zoneId)).filter(row => allowed.has(row.value));
    return (
        <section className="grid min-w-0 gap-1" data-entry-landing="" aria-label={t('mapExtraction.landingTitle')}>
            <MapFieldHeading title={t('mapExtraction.landingTitle')} />
            <ChoiceField
                label={t('mapExtraction.landingStyle')}
                help={t('mapExtraction.landingHelp')}
                value={mode}
                choices={[
                    ['elevator', t('mapExtraction.landingNative')],
                    ['team', t('mapExtraction.landingStyleTeam')],
                    ['players', t('mapExtraction.landingStylePlayers')]
                ]}
                onCommit={next => {
                    if (next === mode) return true;
                    setPickedPlayers(next === 'players');
                    if (next === 'team') return dropInto(project.entryRoomId ?? roomId);
                    store.change(
                        draft => {
                            clearEntryLanding(draft);
                            if (next === 'elevator') clearPlayerLandings(draft);
                        },
                        {select}
                    );
                    return true;
                }}
            />
            {mode === 'team' && landing ? (
                <>
                    <ChoiceField
                        label={t('mapExtraction.landingRoom')}
                        value={landing.roomId}
                        choices={rooms}
                        searchable
                        onCommit={next => next === landing.roomId || dropInto(next)}
                    />
                    <VectorField
                        label={t('map.position')}
                        help={t('map.placeTypedPosition')}
                        value={landing.position}
                        onCommit={position => {
                            store.change(
                                next => {
                                    setEntryLanding(next, position, next.entryLanding?.yaw ?? 0);
                                },
                                {select}
                            );
                            return true;
                        }}
                    />
                    <NumberInput
                        label={t('mapExtraction.landingFacing')}
                        help={t('mapExtraction.landingFacingHelp')}
                        value={Number(landing.yaw.toFixed(4))}
                        step={1}
                        unit="°"
                        onCommit={degrees => {
                            if (!Number.isFinite(degrees)) return false;
                            store.change(
                                next => {
                                    setEntryLanding(next, next.entryLanding?.position ?? [0, 0, 0], degrees);
                                },
                                {select}
                            );
                            return true;
                        }}
                    />
                    <div className="grid min-w-0 pt-1" data-entry-landing-preview="">
                        <SimpleTooltip label={t('mapExtraction.landingPreviewHelp')}>
                            <Button
                                size="sm"
                                variant="secondary"
                                className="w-full"
                                onClick={() => void store.showIn3D({id: entryLandingId, type: 'entry-landing', roomId: landing.roomId})}
                            >
                                {t('mapExtraction.landingShow')}
                            </Button>
                        </SimpleTooltip>
                    </div>
                </>
            ) : null}
            {mode === 'players' ? <DimensionLandingsPanel store={store} dimensionId={mainLandingDimension} /> : null}
        </section>
    );
}
