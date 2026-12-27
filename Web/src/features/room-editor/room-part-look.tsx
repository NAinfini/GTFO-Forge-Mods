import type {ModelPartAppearance} from '../../forge/composed-model.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {GameSupportMark, type GameSupportLevel} from '../../shared/ui/game-support-mark.tsx';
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

/**
 * 颜色、发光与隐形：零件、铺件和装饰共用。`support` 说明游戏里是否已经照这个样子画，
 * 没有生效时标题旁标出来，作者仍可在预览里看到效果，导出不受影响。
 */
export function RoomSurfaceSection({
    look,
    support,
    field,
    onChange,
    onSeal
}: {
    look: ModelPartAppearance | undefined;
    support?: GameSupportLevel;
    field: string;
    onChange: (next: ModelPartAppearance | undefined, merge?: string) => void;
    onSeal?: () => void;
}) {
    const restore = (label: string) => t('roomEditorPage.surface.restore', {field: label});
    return (
        <PanelSection
            title={
                <span className="inline-flex flex-wrap items-center gap-1.5">
                    {t('roomEditorPage.surface.title')}
                    {support && <GameSupportMark level={support} />}
                </span>
            }
        >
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
