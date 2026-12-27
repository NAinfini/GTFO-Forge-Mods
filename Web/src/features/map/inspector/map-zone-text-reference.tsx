import {useState} from 'react';
import {Plus} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {zoneAliases, zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {resolveZoneText, zoneTextReference} from '../../../forge/map/map-text-references.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {MapSelectField} from './map-select-field.tsx';
import {errorMessage} from '../../../forge/json.ts';

/** The picker shows game numbers; stable author identities stay inside the inserted reference. */
export function ZoneTextReference({project, text, onCommit}: {project: MapProject; text: string; onCommit: (text: string) => unknown}) {
    const [chosen, setChosen] = useState(''),
        [failure, setFailure] = useState(''),
        aliases = zoneAliases(project);
    const choices = project.zones
        .filter(zone => aliases.has(zone.id))
        .map(zone => {
            const layout = project.native?.layouts.find(layout => layout.id === zone.layoutId);
            const dimension = layout?.dimensionId ? project.native?.dimensions.find(dimension => dimension.id === layout.dimensionId) : undefined;
            const group = t(['mapNativeChecks.main', 'mapNativeChecks.secondary', 'mapNativeChecks.overload'][layout?.layer ?? 0]);
            return {
                value: zone.id,
                label: zoneTitle(project, zone.id),
                group: dimension ? group + ' · ' + t('mapExport.terminalGuide.dimension', {dimension: dimension.index}) : group
            };
        });
    const selected = choices.some(({value}) => value === chosen) ? chosen : (choices[0]?.value ?? '');
    let preview: string | undefined, error: string | undefined;
    try {
        if (text.includes('{zone:')) preview = resolveZoneText(text, zoneAliases(project));
    } catch (reason) {
        error = errorMessage(reason);
    }
    return (
        <div className="grid min-w-0 gap-1" data-zone-text-reference="">
            <div className="flex min-w-0 items-end gap-1">
                <div className="min-w-0 flex-1">
                    <MapSelectField label={t('mapInspector.textReferenceZone')} value={selected} items={choices} onValueChange={setChosen} />
                </div>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!selected}
                    title={t('mapInspector.zoneReferenceHelp')}
                    onClick={() => {
                        const accepted = onCommit(text + (text && !/\s$/.test(text) ? ' ' : '') + zoneTextReference(selected));
                        setFailure(accepted === false ? t('mapInspector.zoneReferenceSaveFailed') : '');
                    }}
                >
                    <Plus />
                    {t('mapInspector.insertZoneReference')}
                </Button>
            </div>

            {preview && (
                <p className="map-help" data-zone-text-preview="">
                    {t('mapInspector.zoneReferencePreview', {text: preview.replace(/<\/?[a-z]+(?:=[^>]*)?>/gi, '')})}
                </p>
            )}
            {error && (
                <p role="alert" className="map-help">
                    {error}
                </p>
            )}
            {failure && (
                <p role="alert" className="map-help">
                    {failure}
                </p>
            )}
        </div>
    );
}
