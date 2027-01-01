import {Plus} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {Kbd, KbdGroup} from '../../../shared/ui/kbd.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import type {MapState} from '../state/map-state.ts';
import {openAdd} from './map-add-context.ts';

/** 画布左上角的「添加」：平面图与 3D 同一个位置、同一个窗口，加到当前选中的房间或区域。快捷键在命令表里登记。 */
export function MapAddButton({store}: {store: MapState}) {
    return (
        <SimpleTooltip
            label={t('mapAdd.openHelp')}
            shortcut={
                <KbdGroup>
                    <Kbd>Shift</Kbd>
                    <Kbd>A</Kbd>
                </KbdGroup>
            }
        >
            <Button variant="secondary" onClick={() => openAdd(store)} data-canvas-add="">
                <Plus />
                {t('mapAdd.title')}
            </Button>
        </SimpleTooltip>
    );
}
