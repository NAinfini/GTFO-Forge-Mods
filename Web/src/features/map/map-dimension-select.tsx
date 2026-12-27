import {Globe} from 'lucide-react';
import {dimensionName} from '../../forge/map/map-dimensions.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {SelectField} from '../../shared/ui/select.tsx';
import type {MapState} from './state/map-state.ts';

const REALITY = 'reality';

export function MapDimensionSelect({store}: {store: MapState}) {
    const project = store.doc.project;
    if (!project?.native?.dimensions.length) return null;
    return (
        <SelectField
            className="w-full"
            label={t('mapShell.environment.dimensions')}
            value={store.dimensionId ?? REALITY}
            onValueChange={value => void store.selectDimension(value === REALITY ? null : value)}
            items={[
                {value: REALITY, label: t('mapShell.realityDimension'), icon: <Globe />},
                ...project.native.dimensions.map(row => ({value: row.id, label: dimensionName(project, row.id)}))
            ]}
        />
    );
}
