import * as React from 'react';
import * as THREE from 'three';
import type {LucideIcon} from 'lucide-react';
import {cn} from '../../shared/lib/utils.ts';
import type {RoomSceneHandle} from './room-editor-scene.ts';
import {mainThreadBudget} from '../../forge/lib/main-thread-budget.ts';
import type {RoomPlacementCategory} from '../../forge/room/room-placement-markers.ts';

/** One placement point drawn over the 3D view: room-local Unity metres and a yaw in degrees. */
export interface RoomPin {
    id: string;
    label: string;
    icon: LucideIcon;
    color: string;
    category: RoomPlacementCategory;
    position: readonly [number, number, number];
    yaw: number;
}

// 摆放位图钉：画在视口上层的小圆钉加一根朝向短线；地面上是这一类原版物品的半透明实物（场景里画，见 room-marker-ghosts.ts），钉子浮在它头顶。
// 点一下选中，按住拖动贴着地面走（0.5 米一格），幽灵跟着走，松手才写进作品。
// 场景把文件 X 取反显示，投影前同样取反。

const DRAG_START = 4,
    SHADE_DELAY = 150;

export const RoomPlacementPins = React.memo(function RoomPlacementPins({
    pins,
    selected,
    scene,
    layout,
    onSelect,
    onMove
}: {
    pins: readonly RoomPin[];
    selected: string | null;
    scene: React.RefObject<RoomSceneHandle | null>;
    /** 画布在相机变化时调用它重新摆钉。 */
    layout: React.RefObject<(() => void) | null>;
    /** 不给就只能点选、不能拖（手机上只读）。 */
    onSelect: (id: string) => void;
    onMove?: (id: string, position: [number, number, number]) => void;
}) {
    const host = React.useRef<HTMLDivElement>(null);
    const drag = React.useRef<{id: string; x: number; y: number; moved: boolean; position: [number, number, number] | null} | null>(null);
    const [dragging, setDragging] = React.useState<{id: string; position: [number, number, number]} | null>(null);
    const positionOf = (pin: RoomPin) => (dragging?.id === pin.id ? dragging.position : pin.position);
    const shading = React.useRef(0),
        shadeTimer = React.useRef(0);
    const place = React.useCallback(() => {
        const handle = scene.current,
            element = host.current;
        if (!handle || !element) return;
        const width = element.clientWidth,
            height = element.clientHeight,
            camera = handle.camera;
        camera.updateMatrixWorld(true);
        for (const node of element.querySelectorAll<HTMLElement>('[data-room-pin]')) {
            const x = Number(node.dataset.x),
                y = Number(node.dataset.y),
                z = Number(node.dataset.z),
                yaw = (Number(node.dataset.yaw) * Math.PI) / 180;
            const at = new THREE.Vector3(-x, y + 0.05, z).project(camera);
            // Unity yaw 0 faces +Z; the mirrored scene keeps Z, so the facing tip is (−sin, 0, cos) after mirroring X.
            const tip = new THREE.Vector3(-(x + Math.sin(yaw) * 0.9), y + 0.05, z + Math.cos(yaw) * 0.9).project(camera);
            const visible = at.z > -1 && at.z < 1;
            node.style.display = visible ? '' : 'none';
            if (!visible) continue;
            const px = ((at.x + 1) / 2) * width,
                py = ((1 - at.y) / 2) * height,
                tx = ((tip.x + 1) / 2) * width - px,
                ty = ((1 - tip.y) / 2) * height - py;
            node.style.transform = `translate(${px}px,${py}px)`;
            const arrow = node.querySelector<HTMLElement>('[data-room-pin-arrow]');
            if (arrow) {
                arrow.style.width = Math.hypot(tx, ty).toFixed(1) + 'px';
                arrow.style.transform = `rotate(${Math.atan2(ty, tx)}rad)`;
            }
            // 有幽灵时钉子浮在幽灵头顶，一根细线连回地面上的点，不挡住幽灵本身。
            const lift = handle.markerGhostTop(node.dataset.roomPin!),
                head = lift > 0 ? new THREE.Vector3(-x, y + lift + 0.4, z).project(camera) : at;
            const hx = ((head.x + 1) / 2) * width - px,
                hy = ((1 - head.y) / 2) * height - py;
            const button = node.querySelector<HTMLElement>('[data-room-pin-head]'),
                stem = node.querySelector<HTMLElement>('[data-room-pin-stem]');
            if (button) button.style.translate = `${hx.toFixed(1)}px ${hy.toFixed(1)}px`;
            if (stem) {
                stem.style.width = Math.hypot(hx, hy).toFixed(1) + 'px';
                stem.style.transform = `rotate(${Math.atan2(hy, hx)}rad)`;
                stem.hidden = lift <= 0;
            }
        }
        // 被墙或屋顶挡住的钉子画成虚线淡色，不让它看起来贴在墙外。挡没挡要对整间房打一条射线，几百个钉子不能每帧、每次重绘都打：
        // 视角停下 SHADE_DELAY 毫秒后再分片补算，相机一动就作废重来。
        const generation = ++shading.current;
        window.clearTimeout(shadeTimer.current);
        shadeTimer.current = window.setTimeout(
            () =>
                void (async () => {
                    const budget = mainThreadBudget();
                    for (const node of element.querySelectorAll<HTMLElement>('[data-room-pin]')) {
                        if (generation !== shading.current || scene.current !== handle) return;
                        if (node.style.display === 'none') continue;
                        node.dataset.occluded = handle.occluded([Number(node.dataset.x), Number(node.dataset.y), Number(node.dataset.z)]) ? 'true' : 'false';
                        if (budget.exhausted()) await budget.yield();
                    }
                })(),
            SHADE_DELAY
        );
    }, [scene]);
    // Pins move with the camera (the canvas calls `layout`) and when their points change; other renders leave them where they are.
    React.useLayoutEffect(() => {
        layout.current = place;
        place();
        return () => {
            if (layout.current === place) layout.current = null;
        };
    }, [place, pins, dragging, layout]);
    React.useEffect(
        () => () => {
            shading.current++;
            window.clearTimeout(shadeTimer.current);
        },
        []
    );
    React.useEffect(() => {
        const handle = scene.current;
        if (!handle) return;
        handle.setMarkerGhosts(
            pins.map(pin => ({
                id: pin.id,
                category: pin.category,
                position: dragging?.id === pin.id ? dragging.position : pin.position,
                yaw: pin.yaw,
                selected: pin.id === selected,
                color: pin.color
            }))
        );
    }, [pins, selected, dragging, scene]);
    React.useEffect(() => () => scene.current?.setMarkerGhosts([]), [scene]);
    React.useEffect(() => {
        const element = host.current;
        if (!element) return;
        const observer = new ResizeObserver(() => place());
        observer.observe(element);
        return () => observer.disconnect();
    }, [place]);
    const point = (event: React.PointerEvent) => {
        const rect = host.current!.getBoundingClientRect();
        return {x: event.clientX - rect.left, y: event.clientY - rect.top};
    };
    return (
        <div ref={host} className="pointer-events-none absolute inset-0 z-(--ui-z-sticky) overflow-hidden" data-room-pins="">
            {pins.map(pin => {
                const [x, y, z] = positionOf(pin),
                    Icon = pin.icon,
                    active = pin.id === selected;
                return (
                    <div
                        key={pin.id}
                        data-room-pin={pin.id}
                        data-x={x}
                        data-y={y}
                        data-z={z}
                        data-yaw={pin.yaw}
                        className="group absolute left-0 top-0 size-0"
                        style={{color: pin.color}}
                    >
                        <span
                            data-room-pin-arrow=""
                            aria-hidden="true"
                            className="absolute left-0 top-0 h-0.5 origin-left rounded-full bg-current opacity-80 group-data-[occluded=true]:opacity-30"
                        />
                        <span
                            data-room-pin-stem=""
                            aria-hidden="true"
                            hidden
                            className="absolute left-0 top-0 h-px origin-left bg-current opacity-70 group-data-[occluded=true]:opacity-30"
                        />
                        <button
                            type="button"
                            data-room-pin-head=""
                            aria-label={pin.label}
                            aria-pressed={active}
                            title={pin.label}
                            style={{color: pin.color}}
                            className={cn(
                                'pointer-events-auto absolute -left-3 -top-3 grid size-6 place-items-center rounded-full p-0 border-2 border-current bg-popover shadow-e2 outline-none focus-visible:ring-2 focus-visible:ring-accent',
                                onMove ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                                active
                                    ? 'scale-125 bg-current [&>svg]:text-popover'
                                    : 'group-data-[occluded=true]:border-dashed group-data-[occluded=true]:opacity-45 group-data-[occluded=true]:shadow-none'
                            )}
                            onPointerDown={event => {
                                if (event.button !== 0) return;
                                event.stopPropagation();
                                event.currentTarget.setPointerCapture(event.pointerId);
                                const at = point(event);
                                drag.current = {id: pin.id, x: at.x, y: at.y, moved: false, position: null};
                            }}
                            onPointerMove={event => {
                                const current = drag.current;
                                if (!current || current.id !== pin.id || !onMove) return;
                                const at = point(event);
                                if (!current.moved && Math.hypot(at.x - current.x, at.y - current.y) < DRAG_START) return;
                                current.moved = true;
                                const next = scene.current?.placementAt(at, {horizontal: 0.5, vertical: 0}, true) ?? null;
                                if (next) {
                                    current.position = next;
                                    setDragging({id: pin.id, position: next});
                                }
                            }}
                            onPointerUp={event => {
                                const current = drag.current;
                                drag.current = null;
                                event.currentTarget.releasePointerCapture(event.pointerId);
                                if (!current) return;
                                setDragging(null);
                                if (current.moved && current.position) onMove?.(pin.id, current.position);
                                else onSelect(pin.id);
                            }}
                            onPointerCancel={() => {
                                drag.current = null;
                                setDragging(null);
                            }}
                            onClick={event => {
                                if (event.detail === 0) onSelect(pin.id);
                            }}
                        >
                            <Icon className="size-3.5" aria-hidden="true" />
                        </button>
                    </div>
                );
            })}
        </div>
    );
});
