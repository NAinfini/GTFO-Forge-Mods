import type {LayoutTier} from './definition.ts';

// 编辑器按自己的宽度 E 分档（规范 §3.3.2）。数值全部来自 ui.css 的令牌，这里不写第二份字面量：
//   宽    E ≥ 模式栏 + 左侧栏 + 检查器 + 视口下限            左 280 · 检查器 340
//   中    E ≥ 模式栏 + 左侧栏最小 + 检查器最小 + 视口下限      先压检查器到 296，再压左侧栏到 232
//   合并  E ≥ 模式栏 + 检查器最小 + 视口下限                  左侧栏并入检查器栏（分段切换）
//   叠放  其余                                              左侧栏与检查器放到视口下方
//   手机  屏宽 < 600                                         只读属性在视口下方
// 「模式栏」是两侧模式栏的宽度之和：左侧栏的页签栏在最左，检查器的模式栏在最右（只有一页的那侧不画）。
// 没有模式栏或没有左侧栏的编辑器，阈值里就不算那一栏。检查器收起时，右侧有模式栏就由它当收起条，不再另算窄条。

export interface LayoutTokens {
    rail: number;
    left: number;
    leftMin: number;
    leftMax: number;
    inspector: number;
    inspectorMin: number;
    inspectorMax: number;
    viewportMin: number;
    strip: number;
}

const FALLBACK: LayoutTokens = {
    rail: 56,
    left: 280,
    leftMin: 232,
    leftMax: 400,
    inspector: 340,
    inspectorMin: 296,
    inspectorMax: 480,
    viewportMin: 640,
    strip: 40
};

/** 读令牌（宽度令牌是 px，不随文字缩放）。 */
export function layoutTokens(): LayoutTokens {
    if (typeof document === 'undefined') return FALLBACK;
    const style = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: number) => {
        const value = parseFloat(style.getPropertyValue(name));
        return Number.isFinite(value) && value > 0 ? value : fallback;
    };
    return {
        rail: read('--ui-rail-w', FALLBACK.rail),
        left: read('--ui-left-w', FALLBACK.left),
        leftMin: read('--ui-left-w-min', FALLBACK.leftMin),
        leftMax: read('--ui-left-w-max', FALLBACK.leftMax),
        inspector: read('--ui-inspector-w', FALLBACK.inspector),
        inspectorMin: read('--ui-inspector-w-min', FALLBACK.inspectorMin),
        inspectorMax: read('--ui-inspector-w-max', FALLBACK.inspectorMax),
        viewportMin: read('--ui-viewport-min', FALLBACK.viewportMin),
        strip: read('--ui-strip-w', FALLBACK.strip)
    };
}

export interface LayoutShape {
    leftRail: boolean;
    left: boolean;
    rightRail: boolean;
}

const railsWidth = (shape: LayoutShape, tokens: LayoutTokens) => (shape.leftRail ? tokens.rail : 0) + (shape.rightRail ? tokens.rail : 0);

/** 手机宽度：屏宽 < 600，不论指针。这么窄放不下三栏也点不准手柄，只有这一档只读。 */
export function isPhone(): boolean {
    return typeof window !== 'undefined' && window.innerWidth < 600;
}

export function layoutTier(width: number, shape: LayoutShape, tokens = layoutTokens()): LayoutTier {
    if (isPhone()) return 'phone';
    const rail = railsWidth(shape, tokens);
    const left = shape.left ? tokens.left : 0,
        leftMin = shape.left ? tokens.leftMin : 0;
    if (width >= rail + left + tokens.inspector + tokens.viewportMin) return 'wide';
    if (width >= rail + leftMin + tokens.inspectorMin + tokens.viewportMin) return 'medium';
    if (shape.left && width >= rail + tokens.inspectorMin + tokens.viewportMin) return 'merge';
    return 'stack';
}

/** 宽、中两档里左侧栏与检查器的实际宽度：先用读者拖出来的宽度，放不下时先压检查器、再压左侧栏，视口不小于下限。 */
export function columnWidths(
    width: number,
    shape: LayoutShape & {leftOpen: boolean; inspectorOpen: boolean},
    stored: {left: number; inspector: number},
    tokens = layoutTokens()
): {left: number; inspector: number} {
    const rail = railsWidth(shape, tokens);
    let left = shape.left && shape.leftOpen ? Math.min(tokens.leftMax, Math.max(tokens.leftMin, stored.left)) : 0;
    let inspector = shape.inspectorOpen ? Math.min(tokens.inspectorMax, Math.max(tokens.inspectorMin, stored.inspector)) : 0;
    let over = rail + left + (shape.inspectorOpen ? inspector : shape.rightRail ? 0 : tokens.strip) + tokens.viewportMin - width;
    if (over > 0 && shape.inspectorOpen) {
        const give = Math.min(over, inspector - tokens.inspectorMin);
        inspector -= give;
        over -= give;
    }
    if (over > 0 && left > 0) {
        const give = Math.min(over, left - tokens.leftMin);
        left -= give;
    }
    return {left, inspector};
}

/** 合并档里检查器栏的宽度：296–340 之间，保证视口不小于下限。 */
export function mergedWidth(width: number, shape: LayoutShape, tokens = layoutTokens()): number {
    const rail = railsWidth(shape, tokens);
    return Math.max(tokens.inspectorMin, Math.min(tokens.inspector, width - rail - tokens.viewportMin));
}
