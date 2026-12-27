// 画布取色的唯一入口：pixi 2D 图、three 场景、攻略图从这里拿令牌的数值色，不再各自读 getComputedStyle。
// 值第一次读取时从 :root 算出，按主题缓存；site-theme.ts 在主题切换时发 forge-theme-changed，缓存随之清空。
// 名单用字面量联合类型约束；Tests/Architecture/Contracts/design-tokens.test.ts 核对名单里的每个名字都在 ui.css 里。

export const uiColorTokens = [
    '--ui-bg-screen',
    '--ui-bg-chrome',
    '--ui-bg-page',
    '--ui-bg-panel',
    '--ui-bg-inset',
    '--ui-bg-stage',
    '--ui-bg-stage-3d',
    '--ui-stage-ink-2',
    '--ui-bg-raised',
    '--ui-bg-popover',
    '--ui-bg-menu',
    '--ui-bg-active',
    '--ui-fg-1',
    '--ui-fg-2',
    '--ui-fg-3',
    '--ui-fg-4',
    '--ui-line',
    '--ui-line-strong',
    '--ui-line-accent',
    '--ui-accent',
    '--ui-accent-ink',
    '--ui-accent-soft',
    '--ui-primary',
    '--ui-focus',
    '--ui-ok',
    '--ui-warn',
    '--ui-danger',
    '--ui-info',
    '--ui-ok-ink',
    '--ui-warn-ink',
    '--ui-danger-ink',
    '--ui-info-ink',
    '--ui-hue-map',
    '--ui-hue-room',
    '--ui-hue-enemy',
    '--ui-hue-weapon',
    '--ui-hue-behavior',
    '--ui-hue-model',
    '--ui-hue-audio',
    '--ui-hue-mechanism',
    '--ui-hue-guide',
    '--ui-hue-community',
    '--ui-zone-1',
    '--ui-zone-2',
    '--ui-zone-3',
    '--ui-zone-4',
    '--ui-zone-5',
    '--ui-zone-6',
    '--ui-zone-7',
    '--ui-zone-8',
    '--ui-cat-weak',
    '--ui-cat-armor',
    '--ui-tier-1',
    '--ui-tier-2',
    '--ui-tier-3',
    '--ui-tier-4',
    '--ui-tier-5',
    '--ui-objective-main',
    '--ui-objective-secondary',
    '--ui-objective-overload',
    '--ui-axis-x',
    '--ui-axis-y',
    '--ui-axis-z',
    '--ui-kind-trigger',
    '--ui-kind-selector',
    '--ui-kind-condition',
    '--ui-kind-action',
    '--ui-kind-flow',
    '--ui-kind-module',
    '--ui-kind-vector',
    '--ui-kind-number',
    '--ui-port-idle',
    '--ui-port-exec',
    '--ui-port-target',
    '--ui-port-number',
    '--ui-port-bool',
    '--ui-port-pos',
    '--ui-port-text',
    '--ui-port-other'
] as const;
export type UiColorToken = (typeof uiColorTokens)[number];

export interface TokenColor {
    /** 浏览器能直接用的颜色字符串（rgb() 形式）。 */
    css: string;
    /** 0–1 的 sRGB 分量与不透明度，three / pixi 直接用。 */
    rgb: readonly [number, number, number];
    alpha: number;
    /** 0xRRGGBB，pixi 的 tint 与 three 的 setHex 用。 */
    hex: number;
}

const cache = new Map<string, TokenColor>();
let probe: HTMLElement | null = null;
if (typeof window !== 'undefined') window.addEventListener('forge-theme-changed', () => cache.clear());

/** 把任意 CSS 颜色（含 oklch()、color-mix()）解析成 sRGB：交给浏览器算，读回计算后的 rgb()。 */
function resolve(value: string): TokenColor {
    if (!probe) {
        probe = document.createElement('span');
        probe.style.display = 'none';
        document.documentElement.append(probe);
    }
    probe.style.color = '';
    probe.style.color = value;
    const computed = getComputedStyle(probe).color;
    const parts = computed.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
    let [r, g, b] = parts,
        a = parts[3] ?? 1;
    if (computed.startsWith('color(srgb')) {
        r *= 255;
        g *= 255;
        b *= 255;
    } else if (computed.startsWith('oklch') || computed.startsWith('oklab')) {
        // 部分浏览器把 oklch 计算值原样返回：用 canvas 再转一次。
        const context = document.createElement('canvas').getContext('2d');
        if (context) {
            context.fillStyle = computed;
            context.fillRect(0, 0, 1, 1);
            const data = context.getImageData(0, 0, 1, 1).data;
            [r, g, b] = [data[0], data[1], data[2]];
            a = data[3] / 255;
        }
    }
    const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    const [R, G, B] = [clamp(r), clamp(g), clamp(b)];
    return {css: `rgb(${R} ${G} ${B} / ${a})`, rgb: [R / 255, G / 255, B / 255], alpha: a, hex: (R << 16) | (G << 8) | B};
}

/** 令牌的当前数值色。 */
export function tokenColor(token: UiColorToken): TokenColor {
    return cssVarColor(token);
}
/** 定义在 :root 的颜色变量（令牌或页面自己的别名，如攻略的 --guide-layer-*）的当前数值色，与令牌同一份按主题缓存。 */
export function cssVarColor(name: `--${string}`): TokenColor {
    const cached = cache.get(name);
    if (cached) return cached;
    if (typeof document === 'undefined') return {css: 'rgb(0 0 0)', rgb: [0, 0, 0], alpha: 1, hex: 0};
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const color = resolve(raw || 'transparent');
    cache.set(name, color);
    return color;
}
/** 已读出的任意 CSS 颜色写法 → 0xRRGGBB；空值给 fallback。用于只在某个元素上定义的变量（不缓存）。 */
export function cssColorHex(value: string, fallback = 0x808080): number {
    const text = value.trim();
    return text && typeof document !== 'undefined' ? resolve(text).hex : fallback;
}
