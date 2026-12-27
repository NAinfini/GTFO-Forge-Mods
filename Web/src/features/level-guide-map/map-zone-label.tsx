import {t} from '../../shared/i18n/i18n.ts';
import {SimpleTooltip} from '../../shared/ui/tooltip.tsx';
import type {ZoneTacticView} from './map-tactics.ts';
import {adviceIcon, tacticIcons} from './map-symbols.ts';

export function ZoneTacticIcons({tactic, advice = false}: {tactic?: ZoneTacticView; advice?: boolean}) {
    const Advice = adviceIcon,
        Glyph = tactic && true && tacticIcons[tactic.kind];
    const label = tactic
        ? [t('levelGuide.zoneTactic.' + tactic.kind), tactic.conditional ? t('levelGuide.zoneTactic.conditional') : ''].filter(Boolean).join(' · ')
        : '';
    return (
        <>
            {advice && (
                <SimpleTooltip label={t('levelGuide.zoneAdvice.sneakRecommended')}>
                    <button type="button" className="gm-tactic-icon" data-tactic="advice" aria-label={t('levelGuide.zoneAdvice.sneakRecommended')}>
                        <Advice aria-hidden="true" />
                    </button>
                </SimpleTooltip>
            )}
            {Glyph && tactic && (
                <SimpleTooltip label={label}>
                    <button type="button" className="gm-tactic-icon" data-tactic={tactic.kind} aria-label={label}>
                        <Glyph aria-hidden="true" />
                    </button>
                </SimpleTooltip>
            )}
        </>
    );
}
