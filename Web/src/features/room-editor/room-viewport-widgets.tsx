// 房间视口角落的两件小东西：方位小控件与触控提示（FORGE-FRAMEWORK §3.6）。只有房间视口用它们。
import * as React from 'react';
import {cn} from '../../shared/lib/utils.ts';

/** The six directions the gizmo can align the view with. */
type AxisDirection = 'x' | '-x' | 'y' | '-y' | 'z' | '-z';

type AxisProjection = {
    axis: AxisDirection;
    /** Horizontal position in the gizmo: -1 (left) … 1 (right). */
    x: number;
    /** Vertical position: -1 (up) … 1 (down), following the CSS screen direction. */
    y: number;
    /** Toward the viewer: larger is nearer. The renderer draws larger depth later. */
    depth: number;
};

const AXIS_DIRECTIONS: [AxisDirection, [number, number, number]][] = [
    ['x', [1, 0, 0]],
    ['-x', [-1, 0, 0]],
    ['y', [0, 1, 0]],
    ['-y', [0, -1, 0]],
    ['z', [0, 0, 1]],
    ['-z', [0, 0, -1]]
];

/**
 * Project the three world axes onto the gizmo for a camera that looks at the origin with
 * `yaw` (turned around the world's vertical axis) and `pitch` (tilted up/down), in radians.
 * Screen x is right and screen y is down; `depth` says how far each direction points toward the
 * viewer. The result is sorted back to front (painter's order), so drawing it in order gives the
 * near axes over the far ones. `leftHanded` labels a left-handed world (Unity / GTFO data) drawn by a
 * right-handed renderer that negates X: the world's +X then points along the renderer's -X.
 */
function projectAxes(yaw: number, pitch: number, leftHanded = false): AxisProjection[] {
    const cosYaw = Math.cos(yaw),
        sinYaw = Math.sin(yaw),
        cosPitch = Math.cos(pitch),
        sinPitch = Math.sin(pitch);
    // World → camera for a camera whose forward is -Z and whose up is +Y: rotate by yaw around Y,
    // then by pitch around the camera's own X.
    function toCamera([x, y, z]: [number, number, number]): [number, number, number] {
        const right = x * cosYaw + z * sinYaw;
        const back = -x * sinYaw + z * cosYaw;
        return [right, y * cosPitch - back * sinPitch, y * sinPitch + back * cosPitch];
    }
    return AXIS_DIRECTIONS.map(([axis, direction]) => {
        const [x, y, z] = toCamera(leftHanded ? [-direction[0], direction[1], direction[2]] : direction);
        return {axis, x, y: -y, depth: z};
    }).sort((a, b) => a.depth - b.depth);
}

/** Colour per world axis: X red, Y green, Z blue (FORGE-FRAMEWORK §3.6). */
const AXIS_COLOR: Record<'x' | 'y' | 'z', string> = {x: 'text-danger', y: 'text-ok', z: 'text-kind-action'};

const GIZMO_SIZE = 100;
const GIZMO_CENTER = GIZMO_SIZE / 2;
const GIZMO_RADIUS = 32;
const GIZMO_LABEL_GAP = 9;
const GIZMO_HIT_RADIUS = 9;

type ViewportGizmoProps = {
    /** Camera yaw in radians, as the stage reports it. */
    yaw: number;
    /** Camera pitch in radians. */
    pitch: number;
    /** Called with the direction to align the view with. */
    onSelectAxis: (axis: AxisDirection) => void;
    /** The labelled world is left-handed and the renderer negates its X (see projectAxes). */
    leftHanded?: boolean;
    /** Accessible name of one endpoint ("X 轴", "向后"); the caller supplies the wording. */
    axisLabel: (axis: AxisDirection) => string;
    /** Use it to place the gizmo, e.g. "absolute right-3 top-3" over a stage. */
    className?: string;
};

/**
 * Axis widget of a 3D stage (FORGE-FRAMEWORK §3.6): pure SVG, drawn from `projectAxes`, with one
 * focusable button per axis endpoint. Selecting one aligns the camera with that direction.
 */
function ViewportGizmo({yaw, pitch, leftHanded = false, onSelectAxis, axisLabel, className}: ViewportGizmoProps) {
    const projections = React.useMemo(() => projectAxes(yaw, pitch, leftHanded), [yaw, pitch, leftHanded]);
    return (
        <svg data-slot="viewport-gizmo" viewBox={`0 0 ${GIZMO_SIZE} ${GIZMO_SIZE}`} className={cn('size-24 shrink-0 select-none', className)}>
            <circle data-slot="viewport-gizmo-origin" cx={GIZMO_CENTER} cy={GIZMO_CENTER} r={2} className="fill-fg-3" />
            {projections.map(projection => {
                const positive = projection.axis.length === 1;
                const axis = (positive ? projection.axis : projection.axis.slice(1)) as 'x' | 'y' | 'z';
                const x = GIZMO_CENTER + projection.x * GIZMO_RADIUS;
                const y = GIZMO_CENTER + projection.y * GIZMO_RADIUS;
                return (
                    <g
                        key={projection.axis}
                        data-slot="viewport-gizmo-axis"
                        data-axis={projection.axis}
                        role="button"
                        tabIndex={0}
                        aria-label={axisLabel(projection.axis)}
                        onClick={() => onSelectAxis(projection.axis)}
                        onKeyDown={event => {
                            if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                onSelectAxis(projection.axis);
                            }
                        }}
                        className={cn('group cursor-pointer outline-none', AXIS_COLOR[axis])}
                    >
                        {positive ? (
                            <>
                                <line x1={GIZMO_CENTER} y1={GIZMO_CENTER} x2={x} y2={y} stroke="currentColor" strokeWidth={1.5} />
                                <text
                                    x={GIZMO_CENTER + projection.x * (GIZMO_RADIUS + GIZMO_LABEL_GAP)}
                                    y={GIZMO_CENTER + projection.y * (GIZMO_RADIUS + GIZMO_LABEL_GAP)}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                    fontSize={11}
                                    fontWeight={600}
                                    fill="currentColor"
                                    className="pointer-events-none"
                                >
                                    {axis.toUpperCase()}
                                </text>
                            </>
                        ) : (
                            <circle cx={x} cy={y} r={2} strokeWidth={1.5} className="fill-none stroke-current opacity-60" />
                        )}
                        <circle
                            data-slot="viewport-gizmo-hit"
                            cx={x}
                            cy={y}
                            r={GIZMO_HIT_RADIUS}
                            strokeWidth={2}
                            className="fill-transparent stroke-transparent group-focus-visible:stroke-accent"
                        />
                    </g>
                );
            })}
        </svg>
    );
}

export {ViewportGizmo};
export type {AxisDirection};
