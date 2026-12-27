import {pairNumber, PAIR_FAMILIES} from './plan-canvas.ts';
import {planGlyphSvg} from './plan-glyphs.ts';
import type {PlanFamily} from './plan-types.ts';

/** 图例的一项：图标 + 两三个字。只列这张图上出现了的符号。 */
export interface PlanLegendEntry {
    glyph: string;
    family: PlanFamily | 'fg';
    text: string;
    pair?: number;
    /** 游戏内预览图（站内 URL）：给了就代替图标，与图上的角标、图钉是同一张。 */
    image?: string;
    /** 实心标签（入口、撤离）：照画布上的样子画成一块带字标签。 */
    chip?: 'entry' | 'exit';
    /** 和图上同一个样子：pin 是关键物件的图钉（底盘 + 含义色环，配对号在右上角），badge 是门上的角标（危险与配对角标反色实心）。 */
    look?: 'pin' | 'badge';
    /** 门：照图上的样子画成方牌，里面是这种门的预览图（没有图时是门图标）。 */
    door?: 'weak' | 'security' | 'apex' | 'bulkhead';
}

const colorOf = (family: PlanFamily | 'fg') =>
    family === 'fg'
        ? 'var(--plan-fg-3)'
        : family === 'danger'
          ? 'var(--plan-danger)'
          : family === 'ok'
            ? 'var(--plan-ok)'
            : family === 'neutral'
              ? 'var(--plan-fg-2)'
              : `var(--plan-hue-${family})`;

/** 图例：图下方一行（窄屏自动换行）。图标 16–18 px，图钉和角标照图上的样子画。返回卸载函数。 */
export function createPlanLegend(container: HTMLElement, entries: readonly PlanLegendEntry[]): () => void {
    const list = document.createElement('ul');
    list.className = 'plan-legend';
    for (const entry of entries) {
        const item = document.createElement('li');
        const family = entry.pair ? PAIR_FAMILIES[(entry.pair - 1) % PAIR_FAMILIES.length]! : entry.family;
        const icon = document.createElement('span');
        icon.className = 'plan-legend-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = (planGlyphSvg(entry.glyph) ?? '').replaceAll('#ffffff', 'currentColor');
        icon.style.setProperty('--plan-legend-hue', colorOf(family));
        if (entry.door) icon.dataset.door = entry.door;
        if (entry.image) {
            const picture = document.createElement('img');
            picture.src = entry.image;
            picture.alt = '';
            picture.addEventListener('error', () => picture.remove());
            icon.replaceChildren(picture);
        }
        if (entry.chip) {
            item.className = 'plan-legend-chip';
            item.dataset.tone = entry.chip;
        } else if (entry.look) {
            icon.dataset.look = entry.look;
            if (entry.look === 'badge' && (entry.family === 'danger' || entry.pair)) icon.dataset.solid = 'true';
        }
        if (entry.pair && entry.look === 'pin') {
            const dot = document.createElement('span');
            dot.className = 'plan-legend-pair';
            dot.textContent = String(entry.pair);
            icon.append(dot);
        }
        const text = document.createElement('span');
        text.textContent = entry.pair && entry.look !== 'pin' ? `${entry.text} ${pairNumber(entry.pair)}` : entry.text;
        item.append(icon, text);
        list.append(item);
    }
    container.append(list);
    return () => list.remove();
}
