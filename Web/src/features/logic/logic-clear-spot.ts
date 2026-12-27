import {useLayoutEffect, useState, type RefObject} from 'react';

/** Where a floating note sits on the canvas, in pixels from the stage's top-left corner. */
export interface ClearSpot {
    left: number;
    top: number;
}

/**
 * Places a floating note (a connection hint, a repair choice, a getting-started notice) where it covers no card,
 * canvas control or the pointer, and keeps it there while that spot stays clear. Otherwise it takes the first free
 * spot along the preferred edge, then the other edge, then row by row, else the least covered one. The note itself
 * and anything inside it never count as something it covers. Until the first measurement the note is unplaced
 * (`null`), so the caller can keep it invisible rather than flash it over a card.
 */
export function useClearSpot(
    stage: RefObject<HTMLElement | null>,
    box: RefObject<HTMLElement | null>,
    pointer: RefObject<{x: number; y: number} | null>,
    prefer: 'top' | 'bottom' = 'top'
): ClearSpot | null {
    const [at, setAt] = useState<ClearSpot | null>(null);
    useLayoutEffect(() => {
        const note = box.current,
            host = stage.current;
        if (!note || !host) {
            if (at) setAt(null);
            return;
        }
        const frame = host.getBoundingClientRect(),
            width = note.offsetWidth,
            height = note.offsetHeight,
            point = pointer.current,
            gap = 6;
        const blocks = [...host.querySelectorAll('.logic-node,.react-flow__minimap,[data-canvas-obstacle]')]
            .filter(node => node !== note && !note.contains(node) && !node.contains(note))
            .map(node => node.getBoundingClientRect())
            .map(rect => ({
                left: rect.left - frame.left - gap,
                top: rect.top - frame.top - gap,
                right: rect.right - frame.left + gap,
                bottom: rect.bottom - frame.top + gap
            }));
        if (point)
            blocks.push({left: point.x - frame.left - 32, top: point.y - frame.top - 32, right: point.x - frame.left + 32, bottom: point.y - frame.top + 32});
        const covered = (left: number, top: number) =>
            blocks.reduce(
                (sum, block) =>
                    sum +
                    Math.max(0, Math.min(left + width, block.right) - Math.max(left, block.left)) *
                        Math.max(0, Math.min(top + height, block.bottom) - Math.max(top, block.top)),
                0
            );
        const span = Math.max(12, frame.width - width - 12),
            xs = [(frame.width - width) / 2, ...Array.from({length: Math.floor((span - 12) / 24) + 1}, (_, index) => 12 + index * 24)];
        // A spot that is still clear keeps the note where the author last saw it.
        if (at && at.left + width <= frame.width && at.top + height <= frame.height && !covered(at.left, at.top)) return;
        const bottom = Math.max(12, frame.height - height - 12),
            rows = Array.from({length: Math.max(0, Math.floor((bottom - 36) / 24))}, (_, index) => 36 + index * 24);
        const ys = prefer === 'bottom' ? [bottom, 12, ...rows.reverse()] : [12, bottom, ...rows];
        let best = {left: Math.round(xs[0]), top: ys[0]},
            least = Infinity;
        search: for (const top of ys)
            for (const left of xs) {
                const area = covered(left, top);
                if (area < least) {
                    least = area;
                    best = {left: Math.round(left), top: Math.round(top)};
                }
                if (!area) break search;
            }
        if (best.left !== at?.left || best.top !== at?.top) setAt(best);
    });
    return at;
}
