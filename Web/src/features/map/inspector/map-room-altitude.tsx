import {ArrowDown, ArrowUp} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {CellNumber} from './map-fields.tsx';
import {nativeSingleMax} from '../../../forge/native-single.ts';

/** 高差：一个数值框，两侧是按房间楼层一档（通常 6 米）的下降 / 上升按钮；也可以直接键入米数。 */
export function HeightStepper({
    label,
    value,
    step,
    altitude,
    onCommit
}: {
    label: string;
    value: number;
    step: number | null;
    altitude?: number;
    onCommit: (value: number) => void;
}) {
    return (
        <div className="map-room-stepper" data-room-altitude="" data-placement-altitude={altitude}>
            <IconButton
                size="icon-sm"
                icon={<ArrowDown />}
                label={t('mapInspector.roomHeight.lower', {step: step ?? '—'})}
                data-room-lower=""
                disabled={step === null}
                onClick={() => step !== null && onCommit(value - step)}
            />
            <CellNumber label={label} value={value} min={-nativeSingleMax} max={nativeSingleMax} onCommit={onCommit} />
            <span className="map-room-stepper-unit" aria-hidden="true">
                m
            </span>
            <IconButton
                size="icon-sm"
                icon={<ArrowUp />}
                label={t('mapInspector.roomHeight.raise', {step: step ?? '—'})}
                data-room-raise=""
                disabled={step === null}
                onClick={() => step !== null && onCommit(value + step)}
            />
        </div>
    );
}

/** 整区升降：没有数值框，区里各间房的高度各不相同，只能一起加减一档。 */
export function ZoneAltitudeControls({onShift}: {onShift: (steps: number) => boolean | void}) {
    return (
        <PropertyRow label={t('mapInspector.roomHeight.zoneTitle')} help={t('mapInspector.roomHeight.zoneHelp')} data-zone-altitude="">
            <IconButton
                size="icon-sm"
                variant="secondary"
                icon={<ArrowDown />}
                label={t('mapInspector.roomHeight.zoneLower')}
                data-zone-lower=""
                onClick={() => onShift(-1)}
            />
            <IconButton
                size="icon-sm"
                variant="secondary"
                className="ml-1"
                icon={<ArrowUp />}
                label={t('mapInspector.roomHeight.zoneRaise')}
                data-zone-raise=""
                onClick={() => onShift(1)}
            />
        </PropertyRow>
    );
}
