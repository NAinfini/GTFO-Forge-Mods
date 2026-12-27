import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {toneInk, toneSoft, type Tone} from '../../shared/visual/tone.ts';
import {localText} from '../../shared/i18n/local-text.ts';
import {guidePrimitive, primitivesOf, type GuidePrimitive, type PrimitiveId} from './guide-primitives.ts';
import {glyphIcons} from './map-glyphs.ts';
import type {Act} from './map-journey.ts';

// 动画图例：这一段动画用到了哪些基础动作（同一套图标与配色）；正在演的那几项高亮。走路不列（处处都有）。

const tones: Record<GuidePrimitive['tone'], Tone> = {accent: 'accent', info: 'info', ok: 'ok', warn: 'warn', danger: 'danger', sleep: 'info', muted: 'neutral'};
const HIDDEN = new Set<PrimitiveId>(['move.walk', 'item.carry']);

const priority: GuidePrimitive['tone'][] = ['danger', 'warn', 'accent', 'info', 'sleep', 'ok', 'muted'];

/** 归到同一类的动作：凡是带扫描圈的（警报扫描、安全门扫描、全队扫描……）都算「扫描」一类，只列一个。 */
const topicOf = (primitive: GuidePrimitive) => (primitive.params.includes('scan') ? 'scan' : primitive.family);

/** limit：最多列几项。每类动作（扫描、门、敌人……）只取最要紧的一项，按这一步里出现的先后取前几类。 */
export function PrimitiveLegend({acts, active, className, limit}: {acts: readonly Act[]; active?: number | null; className?: string; limit?: number}) {
    let ids = [...new Set(acts.flatMap(act => primitivesOf(act)))].filter(id => !HIDDEN.has(id));
    if (limit !== undefined) {
        const families = new Map<string, PrimitiveId>();
        for (const id of ids) {
            const primitive = guidePrimitive(id),
                topic = topicOf(primitive),
                held = families.get(topic);
            if (!held || priority.indexOf(primitive.tone) < priority.indexOf(guidePrimitive(held).tone)) families.set(topic, id);
        }
        ids = [...families.values()].slice(0, limit);
    }
    if (!ids.length) return null;
    const current = new Set(active !== null && active !== undefined && acts[active] ? primitivesOf(acts[active]) : []);
    return (
        <ul
            aria-label={t('levelGuide.animation.legend')}
            data-guide-primitives={ids.join(' ')}
            className={cn('m-0 flex list-none flex-wrap gap-1.5 p-0', className)}
        >
            {ids.map(id => {
                const primitive = guidePrimitive(id),
                    Icon = glyphIcons[primitive.glyph],
                    tone = tones[primitive.tone],
                    on = current.has(id);
                return (
                    <li
                        key={id}
                        data-primitive={id}
                        data-active={on || undefined}
                        title={localText(primitive.covers)}
                        className={cn(
                            'inline-flex items-center gap-1.5 rounded-key border px-1.5 py-0.5 text-ui-sm transition-colors duration-(--ui-dur-fast)',
                            on ? cn('border-current', toneSoft[tone], toneInk[tone]) : 'border-line text-fg-2'
                        )}
                    >
                        <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', toneInk[tone])} />
                        {localText(primitive.label)}
                    </li>
                );
            })}
        </ul>
    );
}
