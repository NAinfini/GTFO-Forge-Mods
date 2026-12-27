/** 整把枪与原版零件的表面：颜色、发光与不透明度（四个工坊共用的外观面板）。零件没写的项沿用整把枪。
 *  游戏端还没接上这一项时，节标题旁挂「游戏内暂未生效」（级别查 `forge/game-support.ts`）。 */
import type {ModelPartAppearance} from '../../forge/composed-model.ts';
import {gameSupportLevel, type GameSupportCapability} from '../../forge/game-support.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {GameSupportMark} from '../../shared/ui/game-support-mark.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {ModelLookFields} from '../../shared/editor/model-appearance-fields.tsx';

export function GearSurfaceSection({
    title,
    field,
    capability,
    look,
    inherited,
    disabled,
    onChange
}: {
    title: string;
    field: string;
    capability: GameSupportCapability;
    look: ModelPartAppearance | undefined;
    inherited?: ModelPartAppearance;
    disabled: boolean;
    onChange: (next: ModelPartAppearance | undefined) => void;
}) {
    const restore = (name: string) => t('workshop.diff.resetField', {field: name});
    return (
        <PanelSection
            data-gear-surface={field}
            {...editorField(field)}
            title={
                <span className="inline-flex items-center gap-2">
                    {title}
                    <GameSupportMark level={gameSupportLevel(capability)} />
                </span>
            }
        >
            <fieldset disabled={disabled} className="m-0 grid min-w-0 gap-0.5 border-0 p-0">
                <ModelLookFields look={look} inherited={inherited} restoreLabel={restore} onChange={onChange} />
            </fieldset>
        </PanelSection>
    );
}
