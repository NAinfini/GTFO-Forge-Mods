import {mapControl, mapControlProps} from '../../../forge/map/map-fields.ts';
import {copyNativeText} from '../../../forge/map/map-native-text.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {TextResourceContract} from '../../../forge/text-resource.ts';
import {TextResourceField} from './text-resource-field.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {ZoneTextReference} from './map-zone-text-reference.tsx';
import {errorMessage} from '../../../forge/json.ts';

/** Native references and authored copy share the existing per-language editor. */
export function MapNativeTextField({
    control,
    label,
    help,
    className,
    colors,
    value,
    view,
    data,
    onCommit,
    project
}: {
    control?: string;
    label?: string;
    help?: string;
    className?: string;
    colors?: boolean;
    value: unknown;
    view: NativeEditingDocument;
    data: NativeGameData;
    onCommit: (text: TextResourceContract) => unknown;
    project?: MapProject;
}) {
    const definition = control ? mapControl(control) : undefined,
        metadata = control ? mapControlProps(control) : undefined;
    const title = label ?? metadata?.label ?? '',
        description = help ?? metadata?.help;
    let text: TextResourceContract | undefined, error: string | undefined;
    try {
        text = copyNativeText(view, data, value);
    } catch (reason) {
        error = errorMessage(reason);
    }
    return (
        <div
            className={['map-property col-span-full grid min-w-0 gap-1 py-1', className].filter(Boolean).join(' ')}
            data-editor-field={control}
            data-map-control={control}
            data-field-group={definition?.group}
            data-field-tier={definition?.tier}
        >
            <div className="flex min-w-0 items-center gap-1 text-ui text-fg-2">
                <span>{title}</span>
                {description ? <FieldHelp text={description} /> : null}
            </div>
            {error ? (
                <p role="alert" className="map-help text-danger-ink">
                    {error}
                </p>
            ) : (
                <TextResourceField
                    label={title}
                    value={text}
                    colors={colors}
                    onChange={onCommit}
                    renderAfterText={project ? (copy, commit) => <ZoneTextReference project={project} text={copy} onCommit={commit} /> : undefined}
                />
            )}
        </div>
    );
}
