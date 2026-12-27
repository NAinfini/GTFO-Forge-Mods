import {useEffect, useRef, useState} from 'react';
import {X} from 'lucide-react';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {VariableResourceKind} from '../../../forge/map/map-variables.ts';
import {loadResourceKind} from '../../logic/resource-data.ts';
import {resourceEntryLabel, showResourcePickerDialog} from '../../logic/resource-picker-dialog.tsx';
import type {ResourceReference} from '../../logic/resource-selection.ts';
import {errorMessage} from '../../../forge/json.ts';

/** The default choice of a level value that holds an enemy, weapon or tool type: the same picker the behavior cards use,
 *  showing the chosen row by its game name. */
export function LevelGlobalResourceDefault({
    kind,
    label,
    value,
    project,
    onChange
}: {
    kind: VariableResourceKind;
    label: string;
    value: ResourceReference | null;
    project: MapProject;
    onChange: (value: ResourceReference | null) => void;
}) {
    const [named, setNamed] = useState(''),
        own = useRef(new AbortController()),
        language = getLanguage();
    useEffect(() => () => own.current.abort(), []);
    useEffect(() => {
        if (!value) {
            setNamed('');
            return;
        }
        let live = true;
        void loadResourceKind(kind, {level: project}).then(
            table => {
                const entry = table?.entries.find(row => row.id === value.id);
                if (live) setNamed(entry ? resourceEntryLabel(entry, kind, language) : value.id);
            },
            () => {
                if (live) setNamed(value.id);
            }
        );
        return () => {
            live = false;
        };
    }, [kind, value?.id, value?.revision, language]); // eslint-disable-line react-hooks/exhaustive-deps
    const choose = async () => {
        const next = await showResourcePickerDialog({kind, name: label, value: value ?? undefined, signal: own.current.signal, project});
        if (next) onChange(next);
    };
    return (
        <div className="flex items-center gap-2" data-level-global-resource={kind}>
            <Button variant="secondary" onClick={() => void choose().catch(error => notify(errorMessage(error)))}>
                {value ? named || value.id : t('mapLevel.levelGlobalResourceUnset')}
            </Button>
            {value ? (
                <IconButton variant="ghost" size="icon-sm" label={t('mapLevel.levelGlobalResourceClear')} icon={<X />} onClick={() => onChange(null)} />
            ) : null}
        </div>
    );
}
