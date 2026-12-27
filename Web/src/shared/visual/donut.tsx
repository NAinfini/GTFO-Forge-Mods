// 部分与整体：一组数加起来是一个整体时，画成一个分段甜甜圈，不给每一项各画一根条。
// 每一段用自己的含义色，段上写百分比；每段旁边有同色的标注（名称、数量、百分比，可带一句说明），
// 标注左右两列各占一半（四段就是左二右二），每段按中点所在一侧分边、每列按高度从上到下排，用同色引线连到段上。
// 段的顺序由调用方按顺时针给出，想让某个标注落在某个角，就把它的段排到那里。容器窄于 640px 时标注排到圆环下面，颜色配对不变。
import {useId, type CSSProperties} from 'react';
import {cn} from '../lib/utils.ts';
import {toneColor, toneEdge, toneInk, type Tone} from './tone.ts';

export interface DonutPart {
    key: string;
    label: string;
    count: number;
    tone: Tone;
    description?: string;
}

const width = 620,
    ring = 92,
    inner = 58,
    calloutWidth = 176,
    gapAngle = 0.018;
const percent = (count: number, total: number) => Math.round((count / total) * 100);
const point = (cx: number, cy: number, radius: number, angle: number) => [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)] as const;
function arc(cx: number, cy: number, start: number, end: number) {
    const large = end - start > Math.PI ? 1 : 0;
    const [x0, y0] = point(cx, cy, ring, start),
        [x1, y1] = point(cx, cy, ring, end),
        [x2, y2] = point(cx, cy, inner, end),
        [x3, y3] = point(cx, cy, inner, start);
    return `M${x0} ${y0}A${ring} ${ring} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${inner} ${inner} 0 ${large} 0 ${x3} ${y3}Z`;
}
/** 同一侧的标注按想要的高度排开，相邻至少隔 gap，整体留在图里。 */
function spread(rows: {y: number}[], height: number, gap: number) {
    rows.sort((a, b) => a.y - b.y);
    const placed = rows.map(row => row.y);
    for (let index = 0; index < placed.length; index++) placed[index] = Math.max(placed[index]!, index ? placed[index - 1]! + gap : gap / 2);
    for (let index = placed.length - 1; index >= 0; index--)
        placed[index] = Math.min(placed[index]!, index < placed.length - 1 ? placed[index + 1]! - gap : height - gap / 2);
    return placed;
}

function Callout({part, total, className, style}: {part: DonutPart; total: number; className?: string; style?: CSSProperties}) {
    return (
        <div style={style} className={cn('grid min-w-0 gap-0.5 border-l-4 py-0.5 pl-2.5', toneEdge[part.tone], className)}>
            <span className={cn('text-ui font-semibold', toneInk[part.tone])}>{part.label}</span>
            <span className="font-mono text-ui-sm text-fg-1 tabular-nums">
                {part.count} · {percent(part.count, total)}%
            </span>
            {part.description && <span className="text-ui-sm leading-[1.45] text-fg-3">{part.description}</span>}
        </div>
    );
}

export function Donut({
    label,
    parts,
    center,
    className
}: {
    label: string;
    parts: readonly DonutPart[];
    center?: {value: string | number; caption: string};
    className?: string;
}) {
    const titleId = useId();
    const shown = parts.filter(part => part.count > 0),
        total = shown.reduce((sum, part) => sum + part.count, 0);
    if (!total) return null;
    let angle = -Math.PI / 2;
    const arcs = shown.map(part => {
        const sweep = (part.count / total) * Math.PI * 2,
            start = angle,
            end = angle + sweep;
        angle = end;
        const mid = (start + end) / 2;
        return {
            part,
            start: start + (shown.length > 1 ? gapAngle : 0),
            end: end - (shown.length > 1 ? gapAngle : 0),
            mid,
            share: part.count / total,
            right: Math.cos(mid) >= 0,
            anchor: mid
        };
    });
    // 左右两列各放一半标注：每段先按中点落在哪一侧分边；一侧多出来的，把中点最靠近 12 点或 6 点的那几段挪到另一侧，
    // 引线改从该段靠近那一侧的端点引出。每列再按段的高度从上到下排。
    for (;;) {
        const right = arcs.filter(row => row.right),
            left = arcs.filter(row => !row.right);
        const heavy = right.length - left.length > 1 ? right : left.length - right.length > 1 ? left : null;
        if (!heavy) break;
        const move = heavy.reduce((best, row) => (Math.abs(Math.cos(row.mid)) < Math.abs(Math.cos(best.mid)) ? row : best));
        move.right = !move.right;
        const sign = move.right ? 1 : -1;
        move.anchor = sign * Math.cos(move.start) >= sign * Math.cos(move.end) ? move.start : move.end;
    }
    // 标注带说明时更高，相邻标注的最小间距跟着放大；图高至少容得下最挤那一侧。
    const gap = shown.some(part => part.description) ? 92 : 56,
        crowded = Math.max(arcs.filter(row => row.right).length, arcs.filter(row => !row.right).length);
    const height = Math.max(2 * ring + 32, crowded * gap + 8),
        cx = width / 2,
        cy = height / 2;
    const segments = arcs.map(row => ({...row, y: cy + ring * Math.sin(row.anchor)}));
    const placement = new Map<string, number>();
    for (const right of [true, false]) {
        const rows = segments.filter(row => row.right === right);
        const ys = spread(rows, height, gap);
        rows.forEach((row, index) => placement.set(row.part.key, ys[index]!));
    }
    const summary = label + ': ' + shown.map(part => `${part.label} ${part.count} (${percent(part.count, total)}%)`).join(', ');
    const ringSvg = (withLeaders: boolean) => (
        <svg
            viewBox={withLeaders ? `0 0 ${width} ${height}` : `${cx - ring - 4} ${cy - ring - 4} ${2 * ring + 8} ${2 * ring + 8}`}
            role="img"
            aria-labelledby={titleId}
            className={withLeaders ? 'absolute inset-0 size-full overflow-visible' : 'mx-auto block size-[200px]'}
        >
            <title id={titleId}>{summary}</title>
            {segments.map(row => {
                const [tx, ty] = point(cx, cy, (ring + inner) / 2, row.mid);
                return (
                    <g key={row.part.key}>
                        <path
                            d={
                                shown.length === 1
                                    ? `M${cx} ${cy - ring}A${ring} ${ring} 0 1 1 ${cx - 0.01} ${cy - ring}L${cx - 0.01} ${cy - inner}A${inner} ${inner} 0 1 0 ${cx} ${cy - inner}Z`
                                    : arc(cx, cy, row.start, row.end)
                            }
                            fill={toneColor[row.part.tone]}
                            stroke="none"
                        />
                        {row.share >= 0.06 && (
                            <text
                                stroke="none"
                                x={tx}
                                y={ty}
                                textAnchor="middle"
                                dominantBaseline="central"
                                fill="var(--ui-bg-page)"
                                style={{font: '600 var(--ui-text-label) var(--ui-font-mono)'}}
                            >
                                {percent(row.part.count, total)}%
                            </text>
                        )}
                    </g>
                );
            })}
            {center && (
                <>
                    <text
                        stroke="none"
                        x={cx}
                        y={cy - 8}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="var(--ui-fg-1)"
                        style={{font: '600 var(--ui-text-title) var(--ui-font-mono)'}}
                    >
                        {center.value}
                    </text>
                    <text
                        stroke="none"
                        x={cx}
                        y={cy + 16}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="var(--ui-fg-3)"
                        style={{font: '400 var(--ui-text-label) var(--ui-font-sans)'}}
                    >
                        {center.caption}
                    </text>
                </>
            )}
            {withLeaders &&
                segments.map(row => {
                    const [ax, ay] = point(cx, cy, ring + 3, row.anchor),
                        y = placement.get(row.part.key)!,
                        sign = row.right ? 1 : -1;
                    const elbow = cx + sign * (ring + 16),
                        end = cx + sign * (ring + 32);
                    return (
                        <polyline
                            key={row.part.key}
                            points={`${ax},${ay} ${elbow},${y} ${end},${y}`}
                            fill="none"
                            stroke={toneColor[row.part.tone]}
                            strokeWidth={1.5}
                        />
                    );
                })}
        </svg>
    );
    return (
        <figure className={cn('@container m-0 min-w-0', className)}>
            <div className="relative @max-[639px]:hidden" style={{width, height}}>
                {ringSvg(true)}
                {segments.map(row => {
                    const y = placement.get(row.part.key)!,
                        left = row.right ? cx + ring + 36 : cx - ring - 36 - calloutWidth;
                    return (
                        <Callout
                            key={row.part.key}
                            part={row.part}
                            total={total}
                            className="absolute -translate-y-1/2"
                            style={{top: y, left, width: calloutWidth}}
                        />
                    );
                })}
            </div>
            <div className="hidden gap-4 @max-[639px]:grid">
                {ringSvg(false)}
                <div className="grid grid-cols-2 items-start gap-x-4">
                    {[false, true].map(right => (
                        <div key={String(right)} className="grid gap-3">
                            {segments
                                .filter(row => row.right === right)
                                .sort((a, b) => placement.get(a.part.key)! - placement.get(b.part.key)!)
                                .map(row => (
                                    <Callout key={row.part.key} part={row.part} total={total} />
                                ))}
                        </div>
                    ))}
                </div>
            </div>
        </figure>
    );
}
