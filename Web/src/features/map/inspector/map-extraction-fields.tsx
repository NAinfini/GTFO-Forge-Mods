import {useEffect, useState} from 'react';
import {Box, PlaneLanding} from 'lucide-react';
import {extractionAreas, extractionPoint, extractionRadiusValid, type MapExtractionExit} from '../../../forge/map/map-extraction.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {Slider} from '../../../shared/ui/slider.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {roomDropPoint} from '../place/map-ground-picker.tsx';
import {paletteRoomIds} from '../place/map-place-actions.tsx';
import {useMapStore, type MapState} from '../state/map-state.ts';
import type {MapSelection} from '../state/map-selection.ts';
import {CheckField, ChoiceField, NumberInput, VectorField} from './map-fields.tsx';
import {ScanColorFields} from './map-scan-appearance.tsx';

/** 一个新开的撤离扫描圈的起点：作者打开「自定义半径」时从这里开始。 */
const startRadius = 5;
const sliderRange = {min: 1, max: 30, step: 0.5};

/** 撤离点的侧栏：房间、位置、撤离扫描的半径与颜色。 */
export function ExtractionPointFields({store}: {store: MapState}) {
    useMapStore(store, s => [s.doc.project] as const);
    const project = store.doc.project,
        point = project ? extractionPoint(project) : null;
    if (!project || !point) return null;
    const archive = store.doc.rundown?.roomLibrary;
    const locatable = paletteRoomIds(project),
        rooms = project.rooms.filter(room => locatable.has(room.id) && extractionAreas(project, room.id, archive).length > 0);
    const room = project.rooms.find(row => row.id === point.roomId);
    const areas = extractionAreas(project, point.roomId, archive);
    const select = {id: 'extraction', type: 'extraction-point' as const, roomId: point.roomId};
    return (
        <div className="grid min-w-0 gap-1" data-extraction-fields="">
            <ChoiceField
                searchable
                label={t('mapExtraction.room')}
                value={point.roomId}
                choices={rooms.map(row => [row.id, roomTitle(project, row, store.doc.nativeTemplates)] as [string, string])}
                onCommit={roomId => {
                    const target = project.rooms.find(row => row.id === roomId);
                    if (!target) return;
                    const current = store.beginMoveIntent();
                    void roomDropPoint(store, target).then(at => {
                        if (current())
                            store.command('extraction.move', {room: roomId, position: [at[0] ?? 0, at[1] ?? 0, at[2] ?? 0]}, {select: {...select, roomId}});
                    });
                }}
            />
            <ChoiceField
                searchable
                label={t('mapExtraction.area')}
                help={t('mapExtraction.areaHelp')}
                value={point.areaId}
                choices={areas.map((area, index) => [area.id, area.name || t('mapExtraction.areaNumber', {number: index + 1})] as [string, string])}
                onCommit={areaId => {
                    if (!areas.some(area => area.id === areaId)) return;
                    store.command('extraction.setArea', {area: areaId}, {select});
                }}
            />
            <VectorField
                label={t('map.position')}
                help={t('map.placeTypedPosition')}
                value={point.position}
                onCommit={position => {
                    store.command('extraction.move', {room: point.roomId, position: [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0]}, {select});
                    return true;
                }}
            />
            <NumberInput
                label={t('mapExtraction.facing')}
                help={t('mapExtraction.facingHelp')}
                value={Number(point.yaw.toFixed(4))}
                step={1}
                unit="°"
                onCommit={degrees => {
                    if (!Number.isFinite(degrees)) return false;
                    return store.command('extraction.move', {room: point.roomId, position: point.position, yaw: degrees}, {select});
                }}
            />
            <ExtractionScanFields store={store} exit={point} select={select} />
            <div className="flex flex-wrap gap-1 pt-1">
                <Button size="sm" variant="secondary" data-extraction-replace-3d="" onClick={() => store.beginExtractionPlacement(point.roomId)}>
                    <Box />
                    {t('mapExtraction.replace3d')}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    data-extraction-to-elevator=""
                    onClick={() =>
                        store.command(
                            'extraction.useElevator',
                            {},
                            project.entryRoomId ? {select: {id: project.entryRoomId, type: 'room', roomId: project.entryRoomId}} : {}
                        )
                    }
                >
                    <PlaneLanding />
                    {t('mapExtraction.useElevator')}
                </Button>
            </div>
            <p className="m-0 pt-1 text-ui-sm text-fg-3">
                {room ? t('mapExtraction.inRoom', {room: roomTitle(project, room, store.doc.nativeTemplates)}) : null} {t('mapExtraction.mainLayerOnly')}
            </p>
        </div>
    );
}

/** 撤离扫描的半径与颜色：撤离点的侧栏和「用这间房的原版撤离」共用。半径有滑块也有输入框，互相同步：拖滑块或填数字时
 *  平面图与 3D 里的半径圈跟着变，松手、失焦或回车才写进工程。 */
export function ExtractionScanFields({store, exit, select}: {store: MapState; exit: MapExtractionExit; select?: MapSelection}) {
    const [sliderDraft, setSliderDraft] = useState<number | null>(null);
    useEffect(() => () => store.setExtractionRadiusDraft(null), [store]);
    const shown = sliderDraft ?? exit.radius ?? startRadius;
    const options = select ? {select} : {};
    const setRadius = (radius: number | undefined) => {
        store.command('extraction.setRadius', radius === undefined ? {} : {radius}, options);
    };
    return (
        <>
            <CheckField
                label={t('mapExtraction.customRadius')}
                help={t('mapExtraction.radiusHelp')}
                checked={exit.radius !== undefined}
                onCommit={on => {
                    setRadius(on ? startRadius : undefined);
                    return true;
                }}
            />
            {exit.radius !== undefined ? (
                <>
                    <PropertyRow label={t('mapExtraction.radius')} width="wide">
                        <Slider
                            className="min-w-0 flex-1"
                            thumbLabels={[t('mapExtraction.radius')]}
                            min={sliderRange.min}
                            max={sliderRange.max}
                            step={sliderRange.step}
                            value={Math.min(sliderRange.max, shown)}
                            onValueChange={next => {
                                const value = Number(next);
                                setSliderDraft(value);
                                store.setExtractionRadiusDraft(value);
                            }}
                            onValueCommitted={next => {
                                const value = Number(next);
                                setSliderDraft(null);
                                store.setExtractionRadiusDraft(null);
                                if (value !== exit.radius) setRadius(value);
                            }}
                        />
                    </PropertyRow>
                    <NumberInput
                        label={t('mapExtraction.radiusExact')}
                        value={sliderDraft ?? exit.radius}
                        step={0.5}
                        unit="m"
                        onPreview={store.setExtractionRadiusDraft}
                        onCommit={value => {
                            if (!extractionRadiusValid(value)) return false;
                            setRadius(value);
                            return true;
                        }}
                    />
                </>
            ) : null}
            <ScanColorFields colors={exit.colors} defaults={[]} onChange={next => store.command('extraction.setColors', next ? {colors: next} : {}, options)} />
        </>
    );
}
