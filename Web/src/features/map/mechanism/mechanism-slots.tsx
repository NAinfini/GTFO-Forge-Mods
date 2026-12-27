import {useMemo} from 'react';
import {Crosshair, Plus, X} from 'lucide-react';
import type {MechanismSlot} from '../../../forge/mechanism-library.ts';
import {templateCopy} from '../../../forge/template-library.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {mapObjectChoiceLabel} from '../../logic/logic-address-field.tsx';
import {mechanismObjectChoices, pickMechanismObject} from './mechanism-pick.tsx';
import type {MapState} from '../state/map-state.ts';

/** 格子里的一项：已有的具名对象，或「放下机关时就地放一个新的」（只有交互装置）。 */
export type SlotItem = {kind: 'object'; category: string; target: string; name: string; gone?: boolean} | {kind: 'new'};
const tr = (key: string, params?: Record<string, unknown>) => t('mapFeatures.' + key, params as never);

/** 一个格子：已选的几项（单选格子只有一项），下面三个入口：选已有、在地图上点、放一个新的。
 *  表单和机关面板共用；面板里 `allowNew` 为假（装置只在放下和复制时新建）。 */
export function SlotField({
    store,
    slot,
    items,
    onChange,
    allowNew,
    disabled,
    hint,
    onPicking
}: {
    store: MapState;
    slot: MechanismSlot;
    items: readonly SlotItem[];
    onChange: (items: SlotItem[]) => void;
    allowNew: boolean;
    disabled?: boolean;
    hint?: string;
    /** 拾取开始与结束时通知调用方收起或放回自己的弹窗。 */
    onPicking: (picking: boolean) => void;
}) {
    const label = templateCopy(slot.label),
        project = store.doc.project!;
    const choices = useMemo(() => mechanismObjectChoices(store).filter(row => slot.accepts.includes(row.category)), [store, project, slot]);
    const labelOf = (row: (typeof choices)[number]) => mapObjectChoiceLabel(row, String);
    const add = (item: SlotItem) => onChange(slot.many ? [...items, item] : [item]);
    const chosen = (category: string, target: string) => items.some(row => row.kind === 'object' && row.category === category && row.target === target);
    const canNew = allowNew && slot.accepts.includes('interaction_point') && (slot.many || !items.some(row => row.kind === 'new'));
    const pick = () => {
        onPicking(true);
        void pickMechanismObject(store, label, slot.accepts)
            .then(spec => {
                const row = spec && choices.find(choice => choice.category === spec.category && choice.objectId === spec.target);
                if (spec) add({kind: 'object', category: spec.category, target: spec.target, name: row ? labelOf(row) : spec.name});
            })
            .finally(() => onPicking(false));
    };
    return (
        <div className="grid min-w-0 gap-1" data-mechanism-slot={slot.id}>
            <span className="text-ui-sm font-medium text-fg-2">
                {label}
                {slot.optional ? <span className="ml-1 font-normal text-fg-3">{tr('slotOptional')}</span> : null}
            </span>
            {slot.order ? <p className="m-0 text-ui-sm text-fg-3">{tr('slotOrdered')}</p> : null}
            {items.map((item, index) => (
                <div
                    key={index}
                    className="flex min-w-0 items-center gap-1 rounded-control bg-raised/50 px-2 py-1 text-ui-sm"
                    data-mechanism-slot-item={item.kind === 'new' ? 'new' : item.target}
                >
                    {slot.order ? <span className="shrink-0 tabular-nums text-fg-3">{index + 1}.</span> : null}
                    <span className={item.kind === 'object' && item.gone ? 'min-w-0 flex-1 truncate text-danger-ink' : 'min-w-0 flex-1 truncate text-fg-1'}>
                        {item.kind === 'new' ? tr('slotNewItem') : item.name}
                    </span>
                    {item.kind === 'object' && item.gone ? <span className="shrink-0 text-danger-ink">{tr('slotGone')}</span> : null}
                    {!disabled && (slot.many || slot.optional || item.kind === 'new') ? (
                        <IconButton
                            variant="ghost"
                            size="icon-xs"
                            label={tr('slotRemove', {name: item.kind === 'new' ? tr('slotNewItem') : item.name})}
                            icon={<X />}
                            data-mechanism-slot-remove=""
                            onClick={() => onChange(items.filter((_, at) => at !== index))}
                        />
                    ) : null}
                </div>
            ))}
            {hint ? <p className="m-0 text-ui-sm text-warn">{hint}</p> : null}
            {!disabled ? (
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                    <div className="min-w-40 flex-1" data-mechanism-slot-choose={slot.id}>
                        <SelectField
                            searchable
                            label={tr('slotChoose')}
                            value=""
                            items={choices.map(row => ({
                                value: JSON.stringify([row.category, row.objectId]),
                                label: labelOf(row),
                                disabled: chosen(row.category, row.objectId)
                            }))}
                            onValueChange={value => {
                                const [category, target] = JSON.parse(value) as [string, string],
                                    row = choices.find(choice => choice.category === category && choice.objectId === target);
                                if (row) add({kind: 'object', category, target, name: labelOf(row)});
                            }}
                        />
                    </div>
                    <Button size="sm" variant="outline" data-mechanism-slot-pick={slot.id} onClick={pick}>
                        <Crosshair />
                        {tr('slotPick')}
                    </Button>
                    {canNew ? (
                        <Button size="sm" variant="outline" data-mechanism-slot-new={slot.id} onClick={() => add({kind: 'new'})}>
                            <Plus />
                            {tr('slotNew')}
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
