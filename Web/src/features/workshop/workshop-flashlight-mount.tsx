import {Switch} from '../../shared/ui/switch.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import type {XYZValue} from '../../shared/ui/number-field.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {flashlightLightDefault, withFlashlightMount} from '../../forge/equipment/flashlight-mount.ts';
import {PoseRow} from './workshop-parts.tsx';
import type {WorkshopState} from './workshop-types.ts';

/**
 * 手电那一栏里光的位置：光还是原版手电配件的原版光（亮度、颜色、角度照上面的原版设置），这里只决定它从哪里、朝哪里射出，
 * 以及原版手电外壳画不画。没改过就是原版挂点；改任何一格就写下完整的位置与朝向，预览里的光锥跟着动。
 */
export function FlashlightMountFields({state, disabled, onChange}: {state: WorkshopState; disabled: boolean; onChange: (next: WorkshopState) => void}) {
    const mount = state.flashlightMount ?? {},
        light = mount.light,
        hidden = mount.hideShell === true;
    const position = (light?.position ?? flashlightLightDefault.position) as XYZValue,
        rotation = (light?.rotation ?? flashlightLightDefault.rotation) as XYZValue;
    const original = t('workshop.diff.nativePose');
    const hideLabel = t('workshop.flashlight.hideShell'),
        positionLabel = t('workshop.flashlight.lightPosition'),
        rotationLabel = t('workshop.flashlight.lightRotation');
    const set = (next: Parameters<typeof withFlashlightMount>[1]) => onChange(withFlashlightMount(state, next) as WorkshopState);
    return (
        <>
            <PropertyRow
                data-flashlight-mount="hideShell"
                label={hideLabel}
                help={t('workshop.flashlight.hideShellHelp')}
                changed={hidden}
                original={t('workshop.diff.off')}
                restoreLabel={t('workshop.transform.resetField', {field: hideLabel})}
                restoreDisabled={disabled}
                onRestore={() => set({...mount, hideShell: false})}
            >
                <Switch inline checked={hidden} disabled={disabled} onCheckedChange={checked => set({...mount, hideShell: checked})} />
            </PropertyRow>
            <PoseRow
                id="flashlightLightPosition"
                label={positionLabel}
                help={t('workshop.flashlight.lightPositionHelp')}
                value={position}
                step={0.001}
                changed={!!light}
                original={original}
                restoreLabel={t('workshop.transform.resetField', {field: positionLabel})}
                disabled={disabled}
                onChange={next => set({...mount, light: {position: next, rotation}})}
                onRestore={() => set({...mount, light: undefined})}
            />
            <PoseRow
                id="flashlightLightRotation"
                label={rotationLabel}
                help={t('workshop.flashlight.lightRotationHelp')}
                value={rotation}
                step={1}
                degrees
                changed={!!light}
                original={original}
                restoreLabel={t('workshop.transform.resetField', {field: rotationLabel})}
                disabled={disabled}
                onChange={next => set({...mount, light: {position, rotation: next}})}
                onRestore={() => set({...mount, light: undefined})}
            />
        </>
    );
}
