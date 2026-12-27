// 导出清单里的真实区域预览。缩略图与 3D 视图都来自工程自己的房间、物件落点与区域边界：
// 没有拓扑草图、色块或猜出来的模板替身，没有生成房间的区域直接说明原因。缩略图交给既有房间渲染器，
// 3D 视图复用共享房间查看器；这个模块不新建渲染器，也不改写交给它的工程。
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {LoadingCard, StageLoading} from '../../../shared/ui/loading-state.tsx';
import {lowModelCatalog, type MapModelSource} from '../../../forge/map/map-catalog.ts';
import type {MapProject, MapRoom} from '../../../forge/map/map-types.ts';
import type {RoomPoseVector} from '../../../forge/map/room-pose.ts';
import {errorMessage} from '../../../forge/json.ts';
import {serialQueue} from '../../../forge/storage/transaction-settle.ts';

interface RegionSource {
    id: string;
    name: string;
    project: MapProject;
}
/** 一张区域卡片要说的全部事实：房间与物件数量，以及它能不能预览。 */
export interface PackageRegion {
    id: string;
    name: string;
    rooms: number;
    items: number;
    available: boolean;
}

/** 区域卡片的形状。只有真的有物件落点的区域才给预览，其余明确标成不可预览。 */
function packageRegions(project: MapProject): PackageRegion[] {
    return project.zones.map(zone => {
        const rooms = project.rooms.filter(room => room.zoneId === zone.id);
        return {
            id: zone.id,
            name: zoneTitle(project, zone.id),
            rooms: rooms.length,
            items: rooms.reduce((total, room) => total + (room.items?.length ?? 0), 0),
            available: rooms.some(room => (room.items?.length ?? 0) > 0)
        };
    });
}

/** 区域预览只放这个区域自己的房间；区域树与门仍来自工程本身，于是区域门会画进它自己的房间，
 *  其它区域因为没有房间而不会出现在预览里。 */
function regionSource(project: MapProject, region: PackageRegion): RegionSource {
    return {
        id: region.id,
        name: region.name,
        project: {
            ...project,
            rooms: project.rooms.filter(room => room.zoneId === region.id).map(room => structuredClone(room)),
            doors: structuredClone(project.doors),
            zones: structuredClone(project.zones)
        }
    };
}

// 每页一份预览目录，和编辑器视口加载的是同一份（同一个数据加载器）。加载失败不缓存，后面的区域可以重试。
const previewCatalog = (): Promise<MapModelSource[]> => lowModelCatalog.load();

// 渲染串行：长清单不会一次把整个库拉起来。
const thumbnailQueue = serialQueue();
const message = (value: unknown) => errorMessage(value);

/** 区域清单本体。每个区域一张卡片：缩略图在滚进视野时排队渲染，3D 视图按需打开。
 *  `roomCenters` 是原生房间目录里每条 prefab 的房间中心：3D 按格位摆放房间时的足迹偏移。 */
export function PackageRegions({project, roomCenters}: {project: MapProject; roomCenters?: ReadonlyMap<string, RoomPoseVector>}) {
    const regions = useMemo(() => packageRegions(project), [project]);
    return (
        <div className="map-package-regions">
            {regions.map(region => (
                <RegionCard key={region.id} project={project} region={region} roomCenters={roomCenters} />
            ))}
        </div>
    );
}

function RegionCard({project, region, roomCenters}: {project: MapProject; region: PackageRegion; roomCenters?: ReadonlyMap<string, RoomPoseVector>}) {
    const [rendering, setRendering] = useState(false),
        [thumbnail, setThumbnail] = useState(''),
        [expanded, setExpanded] = useState(false);
    const element = useRef<HTMLElement | null>(null),
        source = useRef<RegionSource | null>(null),
        prepared = useRef<Promise<MapRoom[]> | null>(null),
        started = useRef(false);
    const [page] = useState(() => new AbortController());
    useEffect(() => () => page.abort(), [page]);
    const sourceOf = useCallback(() => (source.current ??= regionSource(project, region)), [project, region]);
    // 几何最多准备一次：缩略图和 3D 视图共用同一份。
    const prepare = useCallback(
        () =>
            (prepared.current ??= (async () => {
                const {loadRoomPreviewGeometry} = await import('../../../shared/render/map-door-preview.ts');
                return loadRoomPreviewGeometry(sourceOf().project);
            })()),
        [sourceOf]
    );
    useEffect(() => {
        if (!region.available) return;
        const target = element.current;
        if (!target) return;
        const renderThumbnail = async () => {
            if (page.signal.aborted) return;
            try {
                const [{renderRoomThumbnail}, catalogue, geometry] = await Promise.all([
                    import('../canvas/map-room-thumbnail.ts'),
                    previewCatalog(),
                    prepare()
                ]);
                if (page.signal.aborted) return;
                const own = sourceOf(),
                    webp = await renderRoomThumbnail({name: own.name, project: {...own.project, rooms: geometry}}, catalogue);
                if (page.signal.aborted) return;
                setThumbnail(`data:image/webp;base64,${webp}`);
                setRendering(false);
            } catch (error) {
                if (!page.signal.aborted) {
                    setRendering(false);
                    notify(t('mapPackagePreviewUi.thumbnailUnavailable2') + message(error), {id: 'map-package-thumbnail-error'});
                }
            }
        };
        const observer = new IntersectionObserver(
            entries => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    observer.unobserve(entry.target);
                    if (started.current) continue;
                    started.current = true;
                    setRendering(true);
                    void thumbnailQueue(renderThumbnail);
                }
            },
            {rootMargin: '200px'}
        );
        observer.observe(target);
        return () => observer.disconnect();
    }, [page, prepare, project, region, sourceOf]);
    return (
        <article ref={element} className={'map-package-region-card' + (region.available ? '' : ' map-package-region-card-unavailable')}>
            <div className="map-package-region-thumb-slot">
                <img
                    className="map-package-region-thumb"
                    src={thumbnail || undefined}
                    alt={t('mapPackagePreviewUi.zoneRenderedRegionAlt', {name: region.name})}
                    hidden={!thumbnail}
                    loading="lazy"
                    decoding="async"
                />
                {region.available ? (
                    rendering ? (
                        <LoadingCard label={t('mapPackagePreviewUi.renderingThumbnail2')} className="min-h-0 p-2" />
                    ) : null
                ) : (
                    <p className="map-package-region-status" role="status">
                        {t('mapPackagePreviewUi.noGeneratedGeometryYetCannotPreview2')}
                    </p>
                )}
            </div>
            <div className="map-package-region-body">
                <h3 className="map-package-region-name">{region.name}</h3>
                <p className="map-package-region-meta">
                    {t('mapPackagePreviewUi.roomsAndObjects', {
                        roomCount: t('mapPackagePreviewUi.roomCount', {count: region.rooms}),
                        objectCount: t('mapPackagePreviewUi.objectCount', {count: region.items})
                    })}
                </p>
                {region.available ? (
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="map-package-region-open"
                        aria-expanded={expanded}
                        onClick={() => setExpanded(value => !value)}
                    >
                        {expanded ? t('mapPackagePreviewUi.close2') : t('mapPackagePreviewUi.previewRegion2')}
                    </Button>
                ) : null}
            </div>
            {expanded && <RegionViewer project={project} region={region} geometry={prepare()} roomCenters={roomCenters} signal={page.signal} />}
        </article>
    );
}

/** 一个区域的 3D 预览。查看器自己带标记，这里只改它进入区域那一个按钮的说法。 */
function RegionViewer({
    project,
    region,
    geometry,
    roomCenters,
    signal
}: {
    project: MapProject;
    region: PackageRegion;
    geometry: Promise<MapRoom[]>;
    roomCenters?: ReadonlyMap<string, RoomPoseVector>;
    signal: AbortSignal;
}) {
    const [preparing, setPreparing] = useState(true);
    const host = useRef<HTMLDivElement | null>(null),
        viewer = useRef<{dispose: () => void} | null>(null);
    useEffect(() => {
        let disposed = false;
        void (async () => {
            try {
                const [{mountRoomViewer}, catalogue, rooms] = await Promise.all([
                    import('../../../shared/render/map-room-viewer.ts'),
                    previewCatalog(),
                    geometry
                ]);
                if (disposed || signal.aborted || !host.current) return;
                const active = mountRoomViewer(host.current, catalogue);
                viewer.current = active;
                const enter = host.current.querySelector<HTMLButtonElement>('.map-room-viewer-controls .map-primary');
                if (enter) enter.textContent = t('mapPackagePreviewUi.enterRegion2');
                const source = regionSource(project, region);
                await active.show({name: source.name, project: {...source.project, rooms}, roomCenters});
                if (disposed || signal.aborted) return;
                setPreparing(false);
            } catch (error) {
                if (!disposed && !signal.aborted) {
                    setPreparing(false);
                    notify(t('mapPackagePreviewUi.regionPreviewFailed2') + message(error), {id: 'map-package-region-error'});
                }
            }
        })();
        return () => {
            disposed = true;
            viewer.current?.dispose();
            viewer.current = null;
        };
    }, [geometry, project, region, signal]);
    return (
        <section aria-label={region.name} className="col-span-full min-w-0">
            <div className="relative">
                <div className="map-package-region-viewer h-[min(360px,45vh)]" ref={host} />
                {preparing && (
                    <div className="pointer-events-none absolute inset-0 z-10">
                        <StageLoading label={t('mapPackagePreviewUi.preparingRegionPreview2')} />
                    </div>
                )}
            </div>
        </section>
    );
}
