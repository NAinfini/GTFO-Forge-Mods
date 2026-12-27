import {useMemo} from 'react';
import * as THREE from 'three';
import type {MapTeleportArea} from '../../../forge/map/map-teleport-areas.ts';
import {t} from '../../../shared/i18n/i18n.ts';

/** The preview and top projection use the same volume as the exported area. Short capsules become spheres;
 * the authored height is retained, just as AreaFieldDefinition.Contains retains it. */
export function teleportAreaGeometry(area: MapTeleportArea): THREE.BufferGeometry {
    const [x, y, z] = area.size;
    return area.shape === 'box'
        ? new THREE.BoxGeometry(x, y, z)
        : area.shape === 'sphere'
          ? new THREE.SphereGeometry(x / 2, 24, 16)
          : area.shape === 'cylinder'
            ? new THREE.CylinderGeometry(x / 2, x / 2, y, 32)
            : new THREE.CapsuleGeometry(x / 2, Math.max(0, y - x), 8, 24);
}

type Point = [number, number];
/** Top projection of the rotated volume, including pitch and roll. */
function footprint(area: MapTeleportArea): Point[] {
    const geometry = teleportAreaGeometry(area),
        vertices = geometry.getAttribute('position');
    const rotation = new THREE.Euler(...area.rotation),
        points: Point[] = [],
        seen = new Set<string>();
    for (let i = 0; i < vertices.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(vertices, i).applyEuler(rotation),
            key = point.x + ',' + point.z;
        if (!seen.has(key)) {
            seen.add(key);
            points.push([point.x + area.position[0], -point.z - area.position[2]]);
        }
    }
    geometry.dispose();
    points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const turn = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const half = (rows: Point[]) => {
        const hull: Point[] = [];
        for (const point of rows) {
            while (hull.length > 1 && turn(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) hull.pop();
            hull.push(point);
        }
        return hull.slice(0, -1);
    };
    return [...half(points), ...half([...points].reverse())];
}

/** An X/Z measuring plane in this room, drawn in the view's frame (room centre at the origin, X mirrored): the caller passes the area in that frame.
 *  It only shows where the area is: position and size are set with the number boxes and in 3D. */
export function TeleportAreaPlan({area, roomSize}: {area: MapTeleportArea; roomSize: readonly number[]}) {
    const outline = useMemo(() => footprint(area), [area]);
    const frame = useMemo(() => {
        const points = footprint(area),
            rx = roomSize[0] / 2,
            rz = roomSize[2] / 2;
        const left = Math.min(-rx, ...points.map(p => p[0])),
            right = Math.max(rx, ...points.map(p => p[0]));
        const top = Math.min(-rz, ...points.map(p => p[1])),
            bottom = Math.max(rz, ...points.map(p => p[1]));
        const pad = Math.max(right - left, bottom - top) * 0.1;
        return [left - pad, top - pad, right - left + pad * 2, bottom - top + pad * 2];
    }, [area, roomSize]);
    return (
        <svg
            className="h-80 w-full bg-canvas text-accent max-sm:h-56"
            viewBox={frame.join(' ')}
            data-teleport-area-plan=""
            data-teleport-area-plan-shape={area.shape}
            role="img"
            aria-label={t('mapShell.teleportAreas.planLabel')}
        >
            <rect
                x={-roomSize[0] / 2}
                y={-roomSize[2] / 2}
                width={roomSize[0]}
                height={roomSize[2]}
                fill="var(--ui-surface)"
                stroke="var(--ui-line-strong)"
                vectorEffect="non-scaling-stroke"
            />
            <path
                d={`M${frame[0]},0H${frame[0] + frame[2]}M0,${frame[1]}V${frame[1] + frame[3]}`}
                stroke="var(--ui-line)"
                fill="none"
                vectorEffect="non-scaling-stroke"
            />
            <polygon
                points={outline.map(point => point.join(',')).join(' ')}
                fill="var(--ui-accent-soft)"
                stroke="currentColor"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
            >
                <title>{area.name}</title>
            </polygon>
        </svg>
    );
}
