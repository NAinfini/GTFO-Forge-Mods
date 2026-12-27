import {preloadMapLevelData} from '../../shared/lib/map-level-data.ts';
import {useEffect, useId, useRef, useState, useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {loadMapPreviewModels} from '../../shared/render/low-model-catalog.ts';
import {mapConsumables} from '../../forge/map/map-consumables.ts';
import {loadGameCatalog, loadNativeTable} from '../../forge/map/editor-game-data.ts';
import {mapPreviewRooms} from '../../forge/map/map-preview-rooms.ts';
import {RoomResolver} from '../../forge/room/room-resolution.ts';
import {readMapProject} from '../../forge/map/map-project.ts';
import {validateRundown} from '../../forge/map/map-rundown.ts';
import {roomWorldPlacements} from '../../forge/map/map-room-layout.ts';
import {nativeRoomCenters} from '../../forge/map/map-room-locators.ts';
import {loadRoomSources} from '../../forge/room/room-library-sources.ts';
import {WebGLUnavailableError} from '../../shared/render/webgl-error.ts';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {MapSelectField as SelectField} from './inspector/map-select-field.tsx';
import type {LibraryProject} from '../../shared/storage/project-library.ts';
import type {MapProject, NativeRoomTemplate} from '../../forge/map/map-types.ts';
import type {MapView} from '../../shared/render/map-view.ts';
import {withConsumableModels} from './viewport/map-preview-models.ts';
import {errorMessage} from '../../forge/json.ts';

// 地图与 Rundown 条目的只读预览：社区页、发布框与社区导入共用。3D 视图直接读工程自己的格位
// （`room.tile`，与平面图同一来源），房间不再只有一间、也不由视图自己挑。
// 界面是 React 组件；`mountMapProjectPreview` 只是按 DOM 宿主挂载的适配器（社区页与项目中心的
// 预览契约是 `(host, item) => dispose`），没有命令式的界面代码。

/** 视图对象：`stats` 由 `map-view.ts` 用 getter 挂上去，类型上补出来。 */
type PreviewView = MapView;
interface PreviewExpedition {
    id: string;
    name: string;
    project: MapProject;
}
interface PreviewSource {
    view: PreviewView;
    resolver: RoomResolver;
    templates: NativeRoomTemplate[];
    expeditions: PreviewExpedition[];
}

/** 社区页与项目中心的只读预览入口：建一个 React 根，返回它的卸载函数。 */
export function mountMapProjectPreview(host: HTMLElement, item: LibraryProject) {
    const root = createRoot(host);
    root.render(<MapProjectPreview item={item} />);
    return () => root.unmount();
}

/** 地图 / Rundown 条目的只读预览。Rundown 带一关选择器，地图只有一关。 */
export function MapProjectPreview({item}: {item: LibraryProject}) {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const expeditionSelectId = useId();
    const stage = useRef<HTMLDivElement | null>(null),
        loaded = useRef<PreviewSource | null>(null),
        ticket = useRef(0);
    const [expeditions, setExpeditions] = useState<PreviewExpedition[]>([]);
    const [selectedId, setSelectedId] = useState('');
    const [status, setStatus] = useState(() => t('community.loading'));
    const [error, setError] = useState('');
    const failure = (value: unknown) => {
        const message = value instanceof WebGLUnavailableError ? value.message : errorMessage(value);
        setError(message);
        if (!(value instanceof WebGLUnavailableError)) notify(message, {id: 'community-project-preview-error'});
    };
    // 加载一次：房间档案、模型目录与视图；视图在卸载时释放。
    useEffect(() => {
        const controller = new AbortController();
        let view: PreviewView | null = null,
            live = true;
        void (async () => {
            try {
                // 校验原版关卡要读的数据：社区页只预载核心数据，这里与编辑器预取走同一个入口。
                const [sources] = await Promise.all([loadRoomSources({signal: controller.signal}), preloadMapLevelData(controller.signal)]);
                const document =
                    item.kind === 'rundown'
                        ? validateRundown(item.project)
                        : item.kind === 'map'
                          ? readMapProject(item.project, 'map preview project')
                          : (() => {
                                throw Error(t('authoringMessages.englisherrors.previewKind'));
                            })();
                // 只读预览不打开整份工程：这里只认房间档案，每一关的房间在选中那一关时才解析（见下一个 effect）。
                const resolver = new RoomResolver(sources);
                resolver.adopt(document.roomLibrary);
                let models = await loadMapPreviewModels(controller.signal);
                if (!live) return;
                const project = document;
                const rows: PreviewExpedition[] =
                    project.format === 'infini-gtfo-rundown'
                        ? project.expeditions.map(entry => ({id: entry.id, name: entry.project.name || entry.id, project: entry.project}))
                        : [{id: 'project', name: item.name, project}];
                const carried = project.carriedEquipment ?? [];
                if (carried.length) {
                    const itemInput = await loadNativeTable(await loadGameCatalog(controller.signal), 'Item', {signal: controller.signal});
                    const resolved = mapConsumables(
                        carried.map(row => ({
                            reference: {kind: 'workshop' as const, documentKey: row.documentKey},
                            source: 'user' as const,
                            name: '',
                            state: row.state
                        })),
                        {Item: itemInput}
                    );
                    models = withConsumableModels(
                        models,
                        resolved.map(row => row.state)
                    );
                }
                if (!live || !stage.current) return;
                const {createMapView} = await import('../../shared/render/map-view.ts');
                if (!live || !stage.current) return;
                view = createMapView(stage.current, {models, readOnly: true});
                const templates: NativeRoomTemplate[] = sources.templates.map(template => ({
                    id: template.id,
                    name: template.name,
                    kind: template.kind,
                    ...(template.sourcePrefab ? {sourcePrefab: template.sourcePrefab} : {}),
                    ...(template.coverage ? {coverage: template.coverage} : {})
                }));
                loaded.current = {view, resolver, templates, expeditions: rows};
                setExpeditions(rows);
                setSelectedId(rows[0]?.id ?? '');
            } catch (value) {
                if (live) failure(value);
            }
        })();
        return () => {
            live = false;
            controller.abort();
            ticket.current++;
            loaded.current = null;
            view?.dispose();
            view?.renderer.forceContextLoss();
        };
    }, []);
    // 换一关：只展开这一关引用到的房间，再让视图按格位重画并适配。
    useEffect(() => {
        const source = loaded.current,
            expedition = source?.expeditions.find(row => row.id === selectedId);
        if (!source || !expedition) return;
        const mine = ++ticket.current,
            controller = new AbortController();
        void (async () => {
            try {
                setStatus(t('community.loading'));
                // 只解析这一关：它引用的房间接到原版目录，部件按定义投影成视图自己的副本（与地图工坊视口同一个接口）。
                const opened = await source.resolver.open(expedition.project);
                const project = {...opened, rooms: await mapPreviewRooms(opened.rooms, source.resolver, controller.signal)};
                if (mine !== ticket.current) return;
                // 3D 与平面图同一份格位：房间落点由工程自己的 `tile` 给出（视口不再自己挑房间、
                // 也不自己推算位置），足迹中心取原生房间目录里那条 prefab 的中心。
                const placements = roomWorldPlacements(project.rooms, nativeRoomCenters(source.templates));
                await source.view.sync(project, {placements});
                if (mine !== ticket.current) return;
                source.view.frame();
                const stats = source.view.stats;
                setStatus(stats.failed ? t('community.previewMissing') : !stats.total ? t('community.emptyPreview') : t('community.readOnly'));
            } catch (value) {
                if (mine === ticket.current && !controller.signal.aborted) failure(value);
            }
        })();
        return () => controller.abort();
    }, [selectedId, expeditions]);
    return (
        <>
            {expeditions.length > 1 ? (
                <label htmlFor={expeditionSelectId}>
                    {t('community.previewExpedition')}
                    <SelectField
                        searchable
                        id={expeditionSelectId}
                        label={t('community.previewExpedition')}
                        value={selectedId}
                        onValueChange={setSelectedId}
                        items={expeditions.map(row => ({value: row.id, label: row.name}))}
                    />
                </label>
            ) : null}
            <div className="community-preview-stage" ref={stage} />
            {error ? (
                <p className="webgl-unavailable-notice" role="status">
                    {error}
                </p>
            ) : null}
            <p role="status">{status}</p>
        </>
    );
}
