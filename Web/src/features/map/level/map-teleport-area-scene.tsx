import {useEffect, useRef, useState} from 'react';
import {tokenColor} from '../../../shared/visual/token-color.ts';
import {MousePointer2, Move3d, Rotate3d, Scaling} from 'lucide-react';
import * as THREE from 'three';
import type {MapView, MapViewTransform} from '../../../shared/render/map-view.ts';
import type {MapTeleportArea} from '../../../forge/map/map-teleport-areas.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import type {Point, ViewportAction} from '../../../shared/ui/viewport-input/actions.ts';
import {useViewportInput} from '../../../shared/ui/viewport-input/use-viewport-input.ts';
import type {MapState} from '../state/map-state.ts';
import {teleportAreaGeometry, TeleportAreaPlan} from './map-teleport-area-plan.tsx';
import {withConsumableModels} from '../viewport/map-preview-models.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import {errorMessage} from '../../../forge/json.ts';
import {mapRoomCenter} from '../../../forge/map/map-room-locators.ts';
import {toGameFrame, toViewFrame} from '../../../forge/map/map-view-frame.ts';

/** 传送区域在它所在房间里的 3D 样子：只画这一个房间与这一个区域，区域选中后带移动 / 旋转 / 缩放把手，
 *  区域体积由这里管理，房间仍由同一场景加载器绘制。区域不登记为触发区。 */

type Tool = 'select' | 'translate' | 'rotate' | 'scale';
const tools: readonly {id: Tool; icon: React.ReactNode}[] = [
    {id: 'select', icon: <MousePointer2 />},
    {id: 'translate', icon: <Move3d />},
    {id: 'rotate', icon: <Rotate3d />},
    {id: 'scale', icon: <Scaling />}
];
const round = (value: number) => Number(value.toFixed(3));

/** 把手的一次改动换算回区域：位置与旋转照收；缩放乘到尺寸上（球只有一个直径，取变化最大的那个轴），换算后由调用方校验。 */
function transformedTeleportArea(area: MapTeleportArea, change: MapViewTransform): MapTeleportArea {
    const next: MapTeleportArea = {
        ...area,
        position: change.position.slice(0, 3).map(round) as MapTeleportArea['position'],
        rotation: change.rotation.slice(0, 3).map(round) as MapTeleportArea['rotation'],
        size: [...area.size]
    };
    const scale = change.scale;
    if (!scale) return next;
    if (area.shape === 'sphere') {
        const factor = scale.reduce((best, value) => (Math.abs(value - 1) > Math.abs(best - 1) ? value : best), 1),
            diameter = round(area.size[0] * factor);
        next.size[0] = diameter;
    } else if (area.shape === 'capsule' || area.shape === 'cylinder') {
        const radial = Math.abs(scale[0] - 1) >= Math.abs(scale[2] - 1) ? scale[0] : scale[2],
            diameter = round(area.size[0] * radial);
        next.size = [diameter, round(area.size[1] * scale[1]), area.size[2]];
    } else next.size = [0, 1, 2].map(index => round(area.size[index] * scale[index])) as MapTeleportArea['size'];
    return next;
}

export function TeleportAreaScene({store, area, onChange}: {store: MapState; area: MapTeleportArea; onChange: (next: MapTeleportArea) => boolean}) {
    const host = useRef<HTMLDivElement>(null),
        view = useRef<MapView | null>(null);
    const volume = useRef<THREE.Group | null>(null);
    const latest = useRef({area, onChange});
    latest.current = {area, onChange};
    const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading'),
        [attempt, setAttempt] = useState(0),
        [tool, setTool] = useState<Tool>('translate');
    const [mode, setMode] = useState<'2d' | '3d'>('2d');
    const toolRef = useRef(tool);
    toolRef.current = tool;
    const roomId = area.roomId;
    // 区域存的是游戏坐标；场景里房间中心在原点、X 镜像（视图帧），画与收都经这一个中心换算。
    const center = () =>
        mapRoomCenter(
            store.doc.project?.rooms.find(row => row.id === roomId),
            store.doc.nativeTemplates
        );
    const clearVolume = () => {
        view.current?.setEditingObject(null);
        const group = volume.current;
        if (!group) return;
        group.removeFromParent();
        group.traverse(object => {
            if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
                object.geometry.dispose();
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                materials.forEach(material => material.dispose());
            }
        });
        volume.current = null;
    };
    const rayAt = (at: Point) => {
        const current = view.current;
        if (!current) return null;
        const rect = current.renderer.domElement.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const ray = new THREE.Raycaster();
        ray.firstHitOnly = true;
        ray.setFromCamera(new THREE.Vector2((at.x / rect.width) * 2 - 1, (-at.y / rect.height) * 2 + 1), current.camera);
        return ray;
    };
    const draw = () => {
        const current = view.current;
        if (!current || !host.current) return;
        const shown = latest.current.area;
        clearVolume();
        const group = new THREE.Group(),
            geometry = teleportAreaGeometry(shown),
            color = new THREE.Color(tokenColor('--ui-accent-ink').hex);
        group.position.fromArray(toViewFrame.point(shown.position, center()));
        group.rotation.set(...toViewFrame.euler(shown.rotation));
        group.userData.mapEntity = {id: shown.id, type: 'trigger-zone', roomId: shown.roomId};
        const mesh = new THREE.Mesh(
            geometry,
            new THREE.MeshBasicMaterial({color, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide})
        );
        const outline = new THREE.LineSegments(
            new THREE.EdgesGeometry(geometry),
            new THREE.LineBasicMaterial({color, transparent: true, opacity: 0.85, depthTest: false})
        );
        outline.renderOrder = 10;
        group.add(mesh, outline);
        volume.current = group;
        current.scene.add(group);
        current.setTool(toolRef.current);
        current.setEditingObject(group);
    };
    const directDrag = useRef<{at: THREE.Vector3; area: MapTeleportArea} | null>(null);
    const finishDirectDrag = (cancel: boolean) => {
        const active = directDrag.current,
            group = volume.current;
        directDrag.current = null;
        if (!active || !group) return;
        if (
            cancel ||
            !latest.current.onChange({
                ...active.area,
                position: toGameFrame.point(group.position.toArray(), center()).map(round) as MapTeleportArea['position']
            })
        ) {
            group.position.fromArray(toViewFrame.point(active.area.position, center()));
            view.current?.requestRender();
        }
    };
    const directMove = (action: Extract<ViewportAction, {type: 'move'}>) => {
        const current = view.current,
            group = volume.current;
        if (action.phase === 'cancel') {
            finishDirectDrag(true);
            current?.handleInput(action);
            return;
        }
        if (!current || !group || toolRef.current !== 'translate' || action.id !== latest.current.area.id) return;
        if (action.phase === 'start') {
            const start = {x: action.at.x - action.totalDx, y: action.at.y - action.totalDy},
                ray = rayAt(start);
            const point = ray?.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -latest.current.area.position[1]), new THREE.Vector3());
            if (!point) return;
            directDrag.current = {at: point, area: structuredClone(latest.current.area)};
        }
        const active = directDrag.current,
            ray = rayAt(action.at);
        if (!active || !ray) return;
        const point = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -active.area.position[1]), new THREE.Vector3());
        if (point) {
            group.position.fromArray(toViewFrame.point(active.area.position, center())).add(point.sub(active.at));
            current.requestRender();
        }
        if (action.phase === 'end') finishDirectDrag(false);
    };
    const input = useViewportInput({
        mode: '3d',
        camera: 'scene',
        boxSelect: false,
        hitTest: at => {
            const current = view.current,
                group = volume.current,
                object = current?.transform.object,
                axis = current?.transform.axis;
            if (object && axis) return {kind: 'handle', id: object.userData.mapEntity?.id ?? object.uuid, axis};
            if (group && rayAt(at)?.intersectObject(group, true).length) return {kind: 'object', id: latest.current.area.id, selected: true};
            return {kind: 'empty'};
        },
        hasSelection: () => !!volume.current,
        onAction: action => {
            const current = view.current;
            if (action.type === 'tool') {
                setTool(action.tool === 'move' ? 'translate' : action.tool);
                return;
            }
            if (action.type === 'select') {
                if (action.id === latest.current.area.id && volume.current) current?.setEditingObject(volume.current);
                return;
            }
            if (action.type === 'move') {
                if (action.handle) {
                    current?.handleInput(action);
                    return;
                }
                directMove(action);
                return;
            }
            if (action.type === 'cancel' && directDrag.current) finishDirectDrag(true);
            current?.handleInput(action);
        }
    });
    useEffect(() => {
        let cancelled = false,
            current: MapView | undefined;
        const room = store.doc.project?.rooms.find(row => row.id === roomId);
        if (mode !== '3d') return;
        if (!room) {
            setStatus('failed');
            return;
        }
        setStatus('loading');
        void (async () => {
            await store.doc.loadItemCatalog();
            const expanded = await store.doc.expandedRoom(room);
            const {createMapView} = await import('../../../shared/render/map-view.ts');
            if (cancelled || !host.current) return;
            current = createMapView(host.current, {
                externalInput: true,
                models: withConsumableModels(
                    store.doc.catalog,
                    store.doc.consumables.map(row => row.state)
                ),
                onTransform: change => {
                    const shown = latest.current.area;
                    if (change.type !== 'trigger-zone' || change.id !== shown.id) return;
                    // 被拒绝的改动不留在场景里：按工程里那一份重画。
                    if (!latest.current.onChange(transformedTeleportArea(shown, change))) draw();
                },
                onStatus: next => {
                    if (!cancelled && ['loadError', 'catalogError', 'contextLost'].includes(next.key)) setStatus('failed');
                }
            });
            view.current = current;
            input.viewportRef(current.renderer.domElement);
            await current.sync(
                {...store.doc.project!, rooms: [expanded], triggerZones: [], interactionPoints: [], scanCoverage: [], waves: []},
                {placements: new Map([[room.id, {position: [0, 0, 0], rotation: 0, center: center()}]])}
            );
            draw();
            if (cancelled) return;
            if (current.stats.failed) {
                setStatus('failed');
                return;
            }
            // 从上方稍斜着看这个区域，周围留出几倍于区域的地面：整间房太远时几米的区域只剩几个像素，贴着区域又看不出它在房间哪里；
            // 机位放低了会被房间里的岩壁挡住。房间放在原点、不转，房间局部坐标就是场景坐标。
            const shown = latest.current.area,
                reach = Math.max(...shown.size) * 2 + 10,
                at = toViewFrame.point(shown.position, center());
            current.setCameraPose([at[0], at[1] + reach, at[2] + reach * 0.4], at);
            setStatus('ready');
        })().catch(error => {
            if (!cancelled) {
                setStatus('failed');
                notify(errorMessage(error), {id: 'map-teleport-area-scene'});
            }
        });
        return () => {
            cancelled = true;
            input.viewportRef(null);
            directDrag.current = null;
            clearVolume();
            view.current = null;
            current?.dispose();
        };
        // 改尺寸与位置不重建场景、不重置机位；换房间或重试才重建。
    }, [roomId, attempt, mode]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (status === 'ready') draw();
    }, [area]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        view.current?.setTool(tool);
    }, [tool]);
    const room = store.doc.project?.rooms.find(row => row.id === roomId);
    return (
        <div className="grid min-w-0 gap-2" data-teleport-area-scene={area.id} data-teleport-area-scene-status={status}>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
                <ToggleGroup
                    variant="segmented"
                    size="sm"
                    aria-label={t('mapShell.teleportAreas.view')}
                    value={[mode]}
                    onValueChange={next => {
                        if (next[0]) setMode(next[0] as '2d' | '3d');
                    }}
                >
                    <ToggleGroupItem value="2d" data-teleport-area-view="2d">
                        2D
                    </ToggleGroupItem>
                    <ToggleGroupItem value="3d" data-teleport-area-view="3d">
                        3D
                    </ToggleGroupItem>
                </ToggleGroup>
                {mode === '3d' ? (
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        aria-label={t('mapShell.teleportAreas.tool')}
                        value={[tool]}
                        onValueChange={next => {
                            if (next[0]) setTool(next[0] as Tool);
                        }}
                    >
                        {tools.map(row => (
                            <ToggleGroupItem
                                key={row.id}
                                value={row.id}
                                data-teleport-area-tool={row.id}
                                aria-label={row.id === 'select' ? t('editorShell.viewportRow.toolSelect') : t('mapShell.teleportAreas.tools.' + row.id)}
                            >
                                {row.icon}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                ) : null}
                <p role="status" className="m-0 min-w-0 basis-full text-ui-sm text-fg-3">
                    {t(
                        'mapShell.teleportAreas.' +
                            (mode === '2d' ? 'planHelp' : status === 'loading' ? 'sceneLoading' : status === 'failed' ? 'sceneFailed' : 'sceneHelp')
                    )}
                </p>
            </div>
            {mode === '2d' && room ? (
                <TeleportAreaPlan
                    area={{...area, position: toViewFrame.point(area.position, center()), rotation: toViewFrame.euler(area.rotation)}}
                    roomSize={room.size}
                />
            ) : (
                <div ref={host} className="relative h-80 min-w-0 overflow-hidden bg-stage-3d text-accent max-sm:h-56" data-teleport-area-viewport="" />
            )}
            {mode === '3d' && status === 'failed' && (
                <Button type="button" size="sm" variant="secondary" className="w-fit" onClick={() => setAttempt(value => value + 1)}>
                    {t('forge.retry')}
                </Button>
            )}
        </div>
    );
}
