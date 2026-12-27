import {X} from 'lucide-react';
import type {JsonValue} from '../../../forge/contracts.ts';
import {officialEnemyType} from '../../../forge/map/map-enemy-mounts.ts';
import {fixedEnemyTypeLabel} from '../../../forge/map/map-fixed-placement.ts';
import type {MechanismValueResource} from '../../../forge/mechanism-library.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {useResourceName} from '../../logic/logic-inspector.tsx';
import {showResourcePickerDialog} from '../../logic/resource-picker-dialog.tsx';
import {resourceReferenceFromValue, type ResourceReference} from '../../logic/resource-selection.ts';
import type {MapState} from '../state/map-state.ts';

type ResourceFieldProps = {
    store: MapState;
    /** 维度不在这里选（`MechanismValueField` 按本关的维度列表选）。 */
    kind: Exclude<MechanismValueResource, 'dimension'>;
    /** 选一组（`mechanismResourceMany`）：值是资源引用的列表。 */
    many: boolean;
    optional: boolean;
    label: string;
    current: JsonValue | undefined;
    onCommit: (next: JsonValue) => void;
};
/** 一种资源在选择器和名字读取里的入口：一类敌人是敌人表里的种类那一组，读名字和选都经过收种类的那张卡的列表入口；
 *  机关里的扫描是作者在本关放的场景扫描，不列原版扫描预设。 */
function resourceEntry(store: MapState, kind: ResourceFieldProps['kind'], label: string) {
    const project = store.doc.project!,
        table = kind === 'enemy-kind' ? 'enemy' : kind,
        card = kind === 'enemy-kind' ? {capabilityId: 'forge.query.enemy.type_in', port: 'types'} : {};
    const pick = (chosen: ResourceReference | null, then: (next: ResourceReference) => void) =>
        void showResourcePickerDialog({
            kind: table,
            name: label,
            value: chosen?.revision ? chosen : undefined,
            project,
            ...card,
            groups: kind === 'chained-puzzle' ? ['level'] : kind === 'enemy-kind' ? ['family'] : undefined,
            signal: store.signal
        })
            .then(next => {
                if (next) then({id: next.id, revision: next.revision});
            })
            .catch(store.report);
    return {project, table, card, pick};
}

/** 机关里要选资源的值：和行为里的资源字段同一个选择器，交回选中的 `{id, revision}`；选一组的值列出已选的、逐个移除，
 *  「添加」再开同一个选择器。敌人列本关自建的和原版的；「一类敌人」只列种类（和「敌人是不是其中一种」卡的列表同一份，
 *  导出时展开成这一类的全部敌人）。可选的值多一个「不选」。选择器进入调用方这扇弹窗里换页，所以弹窗不收起。随行为编辑器一起按需加载。 */
export default function MechanismResourceField(props: ResourceFieldProps) {
    return props.many ? <ResourceListField {...props} /> : <SingleResourceField {...props} />;
}
function ResourceListField({store, kind, label, current, onCommit}: ResourceFieldProps) {
    const entry = resourceEntry(store, kind, label),
        chosen = Array.isArray(current) ? current.flatMap(row => resourceReferenceFromValue(row) ?? []) : [];
    return (
        <PropertyRow label={label}>
            <span className="flex min-w-0 flex-wrap items-center gap-1" data-mechanism-resource-list={label}>
                {chosen.length ? (
                    chosen.map(row => (
                        <ResourceListItem key={row.id} entry={entry} chosen={row} onRemove={() => onCommit(chosen.filter(other => other.id !== row.id))} />
                    ))
                ) : (
                    <span className="text-ui-sm text-warn" data-mechanism-resource-empty="">
                        {t('mapFeatures.valueListEmpty')}
                    </span>
                )}
                <Button
                    size="sm"
                    variant="outline"
                    data-mechanism-resource-add={label}
                    onClick={() => entry.pick(null, next => onCommit(chosen.some(row => row.id === next.id) ? chosen : [...chosen, next]))}
                >
                    {t('mapFeatures.valueAdd')}
                </Button>
            </span>
        </PropertyRow>
    );
}
function ResourceListItem({entry, chosen, onRemove}: {entry: ReturnType<typeof resourceEntry>; chosen: ResourceReference; onRemove: () => void}) {
    // 原版敌人用所有选择器共用的叫法（「白皮 · 休眠」），不露游戏编号。
    const name = useResourceName(entry.table, chosen, entry.project, false, entry.card),
        named = (entry.table === 'enemy' && officialEnemyType(chosen.id) ? fixedEnemyTypeLabel(chosen.id) : name) || chosen.id;
    return (
        <span
            className="inline-flex h-control-xs min-w-0 items-center gap-0.5 rounded-key border border-line bg-raised pr-0.5 pl-1.5 text-ui-sm text-fg-2"
            data-mechanism-resource-item={chosen.id}
        >
            <span className="truncate">{named}</span>
            <IconButton variant="ghost" size="icon-xs" label={t('mapFeatures.valueRemove', {value: named})} icon={<X />} onClick={onRemove} />
        </span>
    );
}
function SingleResourceField({store, kind, optional, label, current, onCommit}: ResourceFieldProps) {
    const entry = resourceEntry(store, kind, label),
        chosen = resourceReferenceFromValue(current) ?? null,
        named = useResourceName(entry.table, chosen, entry.project, false, entry.card);
    const pick = () => entry.pick(chosen, onCommit);
    return (
        <PropertyRow label={label}>
            <span className="flex min-w-0 items-center gap-1">
                <Button size="sm" variant="outline" data-mechanism-resource={label} onClick={pick}>
                    {named || (chosen ? chosen.id : t(optional ? 'mapFeatures.valueNone' : 'mapFeatures.valueChoose'))}
                </Button>
                {optional && chosen ? (
                    <IconButton
                        variant="ghost"
                        size="icon-xs"
                        label={t('mapFeatures.valueClear', {value: label})}
                        icon={<X />}
                        data-mechanism-resource-clear={label}
                        onClick={() => onCommit(null)}
                    />
                ) : null}
            </span>
        </PropertyRow>
    );
}
