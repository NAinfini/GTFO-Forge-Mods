import type {PlanFamily, PlanLayer} from './plan-types.ts';
import {srgbToLinear} from '../../../forge/lib/color-value.ts';
import {cssColorHex} from '../../../shared/visual/token-color.ts';

/** 从宿主元素读出 plan.css 的 --plan-* 变量，换成 pixi 用的 0xRRGGBB。换主题时重新读一次。 */
export interface PlanTheme {
    stage: number;
    panel: number;
    popover: number;
    line: number;
    lineStrong: number;
    fg1: number;
    fg2: number;
    fg3: number;
    accent: number;
    danger: number;
    ok: number;
    family: Record<PlanFamily, number>;
    layer: Record<PlanLayer, number>;
    zone: readonly number[];
    player: readonly number[];
    /** 区域方块填色比例（00：18%–24%）；浅色主题更淡一些。 */
    zoneFill: number;
    /** 深色主题为 true。 */
    dark: boolean;
    fontSans: string;
    fontMono: string;
}

const luminance = (color: number) => {
    const channel = (value: number) => srgbToLinear(value / 255);
    return 0.2126 * channel((color >> 16) & 255) + 0.7152 * channel((color >> 8) & 255) + 0.0722 * channel(color & 255);
};

export function readPlanTheme(host: HTMLElement): PlanTheme {
    const style = getComputedStyle(host),
        read = (name: string) => cssColorHex(style.getPropertyValue('--plan-' + name));
    const stage = read('stage'),
        dark = luminance(stage) < 0.2;
    return {
        stage,
        panel: read('panel'),
        popover: read('popover'),
        line: read('line'),
        lineStrong: read('line-strong'),
        fg1: read('fg-1'),
        fg2: read('fg-2'),
        fg3: read('fg-3'),
        accent: read('accent'),
        danger: read('danger'),
        ok: read('ok'),
        family: {
            map: read('hue-map'),
            room: read('hue-room'),
            enemy: read('hue-enemy'),
            weapon: read('hue-weapon'),
            behavior: read('hue-behavior'),
            model: read('hue-model'),
            mechanism: read('hue-mechanism'),
            guide: read('hue-guide'),
            danger: read('danger'),
            ok: read('ok'),
            neutral: read('fg-2')
        },
        layer: {main: read('objective-main'), secondary: read('objective-secondary'), overload: read('objective-overload')},
        zone: [1, 2, 3, 4, 5, 6, 7, 8].map(index => read('zone-' + index)),
        player: [1, 2, 3, 4].map(index => read('player-' + index)),
        zoneFill: dark ? 0.22 : 0.18,
        dark,
        fontSans: style.getPropertyValue('--plan-font-sans').trim() || 'system-ui, sans-serif',
        fontMono: style.getPropertyValue('--plan-font-mono').trim() || 'ui-monospace, monospace'
    };
}

/** 两色按比例混合（t=0 取 a）。 */
export function mix(a: number, b: number, t: number): number {
    const lerp = (shift: number) => Math.round(((a >> shift) & 255) + (((b >> shift) & 255) - ((a >> shift) & 255)) * t);
    return (lerp(16) << 16) | (lerp(8) << 8) | lerp(0);
}

/** 主题变化：站点的 data-theme 属性或系统深浅色。 */
export function watchTheme(onChange: () => void): () => void {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const observer = new MutationObserver(onChange);
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme', 'class', 'style']});
    media.addEventListener('change', onChange);
    return () => {
        observer.disconnect();
        media.removeEventListener('change', onChange);
    };
}

/** 减少动画：系统设置或站点设置。 */
export function prefersReducedMotion(): boolean {
    return document.documentElement.dataset.reducedMotion === 'true' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
export function watchReducedMotion(onChange: (reduced: boolean) => void): () => void {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)'),
        fire = () => onChange(prefersReducedMotion());
    const observer = new MutationObserver(fire);
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ['data-reduced-motion']});
    media.addEventListener('change', fire);
    return () => {
        observer.disconnect();
        media.removeEventListener('change', fire);
    };
}
