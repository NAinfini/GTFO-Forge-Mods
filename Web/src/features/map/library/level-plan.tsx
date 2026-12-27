// 关卡的俯视缩略图：按房间所在的格子画出整关的平面——每间房一个方块，颜色是它所在的目标层（主要 / 次要 / 附加），
// 房间之间的连接画成连线，电梯房间带白框，撤离房间带一个绿点。只有电梯一间房时，画电梯房间自己的渲染图。
// 只读工程里已有的事实（格位、连接、区域所属的层），不猜也不另存。
import {useId} from 'react';
import type {MapProject, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {extractionRoomId} from '../../../forge/map/map-extraction.ts';

const layerColor = ['var(--ui-objective-main)', 'var(--ui-objective-secondary)', 'var(--ui-objective-overload)'] as const;
const thumbnailUrl = (path: string | null | undefined) => (path ? (path.startsWith('/') ? path : '/' + path) : null);

/** 这一关用到的目标层：0 主要、1 次要、2 附加（只算有区域的层）。 */
export function levelLayers(project: MapProject): number[] {
    const layouts = new Map((project.native?.layouts ?? []).map(layout => [layout.id, layout.layer]));
    return [...new Set(project.zones.map(zone => layouts.get(zone.layoutId) ?? 0))].filter(layer => layer >= 0 && layer <= 2).sort();
}

/** 电梯房间的渲染图（找不到时 null）。 */
function entryRoomThumbnail(project: MapProject, templates: readonly NativeRoomTemplate[]): string | null {
    const source = project.rooms.find(room => room.id === project.entryRoomId)?.sourcePrefab;
    return source ? thumbnailUrl(templates.find(row => row.sourcePrefab === source)?.thumbnail) : null;
}

export function LevelPlan({project, templates, className}: {project: MapProject; templates: readonly NativeRoomTemplate[]; className?: string}) {
    const tiled = project.rooms.filter(room => room.tile),
        grid = useId();
    const image = entryRoomThumbnail(project, templates);
    if (tiled.length < 2)
        return (
            <div data-level-plan="room" className={cn('relative overflow-hidden bg-stage', className)}>
                {image ? (
                    <img src={image} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full scale-110 object-cover" />
                ) : (
                    <span
                        aria-hidden="true"
                        className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,color-mix(in_oklab,var(--ui-hue-map)_22%,transparent),transparent_65%)]"
                    />
                )}
            </div>
        );
    const layouts = new Map((project.native?.layouts ?? []).map(layout => [layout.id, layout.layer]));
    const zoneLayer = new Map(project.zones.map(zone => [zone.id, layouts.get(zone.layoutId) ?? 0]));
    const xs = tiled.map(room => room.tile!.x),
        zs = tiled.map(room => -room.tile!.z);
    const minX = Math.min(...xs),
        maxX = Math.max(...xs),
        minZ = Math.min(...zs),
        maxZ = Math.max(...zs);
    const pad = 0.7,
        width = maxX - minX + 1 + pad * 2,
        height = maxZ - minZ + 1 + pad * 2;
    const at = new Map(tiled.map(room => [room.id, {x: room.tile!.x - minX + pad + 0.5, y: -room.tile!.z - minZ + pad + 0.5}]));
    const exits = new Set([extractionRoomId(project)]);
    return (
        <div data-level-plan="plan" className={cn('relative overflow-hidden bg-stage', className)}>
            {image && (
                <img src={image} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full scale-125 object-cover opacity-25 blur-[1px]" />
            )}
            <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" className="absolute inset-0 size-full">
                <defs>
                    <pattern id={grid} width="1" height="1" patternUnits="userSpaceOnUse" x={pad % 1} y={pad % 1}>
                        <path d="M1 0H0V1" fill="none" stroke="var(--ui-line)" strokeWidth="0.02" />
                    </pattern>
                </defs>
                <rect width={width} height={height} fill={`url(#${CSS.escape(grid)})`} opacity="0.6" />
                {tiled.map(room => {
                    const from = room.connection?.fromRoomId ? at.get(room.connection.fromRoomId) : undefined,
                        to = at.get(room.id)!;
                    return from ? (
                        <line
                            key={'link:' + room.id}
                            x1={from.x}
                            y1={from.y}
                            x2={to.x}
                            y2={to.y}
                            stroke="var(--ui-fg-3)"
                            strokeWidth="0.09"
                            strokeLinecap="round"
                        />
                    ) : null;
                })}
                {tiled.map(room => {
                    const point = at.get(room.id)!,
                        color = layerColor[zoneLayer.get(room.zoneId) ?? 0] ?? layerColor[0],
                        entry = room.id === project.entryRoomId;
                    return (
                        <g key={room.id}>
                            <rect
                                x={point.x - 0.4}
                                y={point.y - 0.4}
                                width="0.8"
                                height="0.8"
                                rx="0.12"
                                fill={`color-mix(in oklab, ${color} 34%, var(--ui-bg-stage))`}
                                stroke={entry ? 'var(--ui-fg-1)' : color}
                                strokeWidth={entry ? 0.07 : 0.05}
                            />
                            {exits.has(room.id) && <circle cx={point.x} cy={point.y} r="0.13" fill="var(--ui-ok)" />}
                            {entry && <rect x={point.x - 0.12} y={point.y - 0.12} width="0.24" height="0.24" rx="0.04" fill="var(--ui-fg-1)" />}
                        </g>
                    );
                })}
            </svg>
        </div>
    );
}
