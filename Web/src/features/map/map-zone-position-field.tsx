/** 区域内位置偏好的一个字段：先选靠入口 / 中段 / 深处 / 不限，需要时再展开三段比例细调。
 *  原数据的混合比例原样显示，直到作者改选。终端、目标候选区域和区域补给都用它。 */
import {useState} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {zonePositionOf, zonePositions, zonePositionWeights, zoneWeights, type ZoneWeights} from '../../forge/map/map-zone-position.ts';
import {ChoiceField, NumberInput} from './inspector/map-fields.tsx';

const ts = (key: string) => t('mapShell.zonePosition.' + key);
const parts = ['Start', 'Middle', 'End'] as const;

/** 选「自定义比例」或数据本来就是混合比例时，下面多三行：入口段、中段、深处各占多少。 */
export function ZonePositionField({
    weights,
    onCommit,
    label = ts('label')
}: {
    weights: JsonValue | undefined;
    onCommit: (weights: ZoneWeights) => void;
    label?: string;
}) {
    const position = zonePositionOf(weights),
        current = zoneWeights(weights);
    const [custom, setCustom] = useState(false),
        showRatio = custom || position === 'custom';
    const choices = [...zonePositions.map(key => [key, ts(key)] as const), ['custom', ts('custom')] as const];
    return (
        <div className="grid gap-0.5" data-zone-position={position}>
            <ChoiceField
                searchable
                label={label}
                help={ts('help')}
                value={showRatio ? 'custom' : position}
                choices={choices}
                onCommit={value => {
                    if (value === 'custom') {
                        setCustom(true);
                        return;
                    }
                    setCustom(false);
                    onCommit(zonePositionWeights(value as never));
                }}
            />
            {showRatio
                ? parts.map(part => (
                      <NumberInput
                          key={part}
                          label={ts('part.' + part)}
                          min={0}
                          value={current[part]}
                          onCommit={value => onCommit({...current, [part]: value})}
                      />
                  ))
                : null}
        </div>
    );
}
