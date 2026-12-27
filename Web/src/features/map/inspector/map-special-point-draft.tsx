import {t} from '../../../shared/i18n/i18n.ts';
import {Input} from '../../../shared/ui/input.tsx';
import {Tooltip, TooltipContent, TooltipTrigger} from '../../../shared/ui/tooltip.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {finiteSingle} from '../../../forge/map/map-room-point.ts';

/** 新增点位保持空草稿，坐标由作者明确填写；零是合法的真实输入。 */
export function readPointPositionDraft(value: readonly string[]): [number, number, number] | null {
    if (value.length !== 3 || value.some(axis => !axis.trim() || !finiteSingle(Number(axis)))) return null;
    return [Number(value[0]), Number(value[1]), Number(value[2])];
}
export function readPointNumberDraft(value: string): number | null {
    return value.trim() && finiteSingle(Number(value)) ? Number(value) : null;
}
export function PointNumberDraft({
    label,
    value,
    onChange,
    positive = false
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    positive?: boolean;
}) {
    const number = readPointNumberDraft(value),
        invalid = !!value && (number === null || (positive && number <= 0));
    return (
        <PropertyRow label={label}>
            <Tooltip disabled={!invalid}>
                <TooltipTrigger
                    render={
                        <Input
                            inline
                            type="number"
                            step="any"
                            value={value}
                            aria-invalid={invalid || undefined}
                            onChange={event => onChange(event.currentTarget.value)}
                        />
                    }
                />
                <TooltipContent>{t('mapInspector.numberRequired')}</TooltipContent>
            </Tooltip>
        </PropertyRow>
    );
}
export function PointPositionDraft({value, onChange}: {value: string[]; onChange: (value: string[]) => void}) {
    return (
        <PropertyRow label={t('map.position')} width="wide">
            <div className="grid min-w-0 grid-cols-3 gap-1">
                {['X', 'Y', 'Z'].map((axis, index) => (
                    <Input
                        key={axis}
                        type="number"
                        step="any"
                        aria-label={t('map.position') + ' ' + axis}
                        value={value[index] ?? ''}
                        placeholder={axis}
                        onChange={event => onChange(value.map((old, current) => (current === index ? event.currentTarget.value : old)))}
                    />
                ))}
            </div>
        </PropertyRow>
    );
}
