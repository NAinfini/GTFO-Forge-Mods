import type {ModelPartAppearance} from '../../forge/composed-model.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {ModelLookFields} from '../../shared/editor/model-appearance-fields.tsx';

/** Drops empty members so an untouched look is no look at all (the part keeps its original surface). */
export function compactRoomLook(look: ModelPartAppearance | undefined): ModelPartAppearance | undefined {
    if (!look) return undefined;
    const next: ModelPartAppearance = {};
    if (look.tint) next.tint = [...look.tint];
    if (look.glow) next.glow = {color: [...look.glow.color], brightness: look.glow.brightness};
    if (look.invisible === true) next.invisible = true;
    return Object.keys(next).length ? next : undefined;
}

/** 颜色、发光与隐形：零件、铺件和装饰共用。 */
export function RoomSurfaceSection({
    look,
    field,
    onChange,
    onSeal
}: {
    look: ModelPartAppearance | undefined;
    field: string;
    onChange: (next: ModelPartAppearance | undefined, merge?: string) => void;
    onSeal?: () => void;
}) {
    const restore = (label: string) => t('roomEditorPage.surface.restore', {field: label});
    return (
        <PanelSection title={t('roomEditorPage.surface.title')}>
            <ModelLookFields
                look={look}
                onChange={next => {
                    onChange(compactRoomLook(next));
                    onSeal?.();
                }}
                restoreLabel={restore}
                fieldId={row => editorField(`${field}:${row}`)}
            />
        </PanelSection>
    );
}
