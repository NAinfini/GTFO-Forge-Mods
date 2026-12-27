import {t} from '../../../shared/i18n/i18n.ts';
import {Badge} from '../../../shared/ui/badge.tsx';

/** Objective tabs count configured entries. Keep the unit visible and the full count accessible. */
export function ObjectivePhaseCount({count}: {count: number}) {
    if (count <= 0) return null;
    const label = t('mapInspector.inspectorCount', {count});
    return (
        <Badge data-slot="objective-phase-count" aria-label={label} className="tabular-nums">
            {label}
        </Badge>
    );
}
