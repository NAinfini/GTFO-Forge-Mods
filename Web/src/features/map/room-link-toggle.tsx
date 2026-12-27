import {t} from '../../shared/i18n/i18n.ts';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import type {RoomLinkChoice} from '../../forge/map/map-room-links.ts';

const choices: readonly RoomLinkChoice[] = ['sealed', 'none', 'weak'];
export const roomLinkChoiceText = (choice: RoomLinkChoice) => t('mapCanvas.graph.kind.' + choice);

/** 一对对齐门洞的选择：封住（默认）、无门回环、弱门回环。连接图的回环弹窗与房间检查器共用这一个开关。 */
export function RoomLinkToggle({value, onChange}: {value: RoomLinkChoice; onChange: (choice: RoomLinkChoice) => void}) {
    return (
        <ToggleGroup
            variant="segmented"
            aria-label={t('mapCanvas.graph.loop')}
            value={[value]}
            onValueChange={next => {
                const choice = choices.find(row => row === next[0]);
                if (choice && choice !== value) onChange(choice);
            }}
        >
            {choices.map(choice => (
                <ToggleGroupItem key={choice} value={choice} data-room-link-choice={choice}>
                    {roomLinkChoiceText(choice)}
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    );
}
