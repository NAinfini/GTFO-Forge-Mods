import {t} from '../../../shared/i18n/i18n.ts';
import {ChoiceField} from './map-fields.tsx';
import {SummaryRow} from '../../../shared/ui/panel-section.tsx';
import {placeFixedObjectiveBattery, setFixedContainerLock} from '../../../forge/map/map-fixed-placement.ts';
import {fixedTaskObjective} from '../../../forge/map/map-fixed-task-objects.ts';
import {planObjectives} from '../../../forge/map/map-objective-zones.ts';
import {zoneLayer} from '../../../forge/map/map-objective-layers.ts';
import type {MapFixedItem, MapRoom} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';

export function FixedContainerCargo({store, room, item}: {store: MapState; room: MapRoom; item: Extract<MapFixedItem, {kind: 'container'}>}) {
    const project = store.doc.project!;
    const batteries = planObjectives(project)
        .filter(row => row.type === 7 && row.context.layer === zoneLayer(project, room.zoneId))
        .flatMap((row, chain) => {
            const count = Number(fixedTaskObjective(project, row.context)?.fields.PowerCellsToDistribute);
            return Number.isSafeInteger(count) && count > 0
                ? Array.from({length: count}, (_, index) => ({
                      value: JSON.stringify({...row.context, index, containerId: item.id}),
                      label: t('mapPlacement.cargo.battery', {task: chain + 1, n: index + 1})
                  }))
                : [];
        });
    return (
        <>
            <ChoiceField
                label={t('mapPlacement.container.lock')}
                value={item.lock?.weakLockType ?? 'None'}
                choices={(['None', 'Melee', 'Hackable'] as const).map(value => ({value, label: t('mapPlacement.container.lock' + value)}))}
                onCommit={value => {
                    if (value === 'None' || value === 'Melee' || value === 'Hackable')
                        store.change(project => setFixedContainerLock(project, item.id, {lockedFromStart: value !== 'None', weakLockType: value}));
                }}
            />
            {batteries.length ? (
                <ChoiceField
                    label={t('mapPlacement.cargo.add')}
                    value="none"
                    help={t('mapPlacement.cargo.help')}
                    choices={[{value: 'none', label: t('mapPlacement.cargo.choose')}, ...batteries]}
                    onCommit={value => {
                        if (value !== 'none') store.change(project => placeFixedObjectiveBattery(project, room.id, JSON.parse(value), item.position));
                    }}
                />
            ) : null}
        </>
    );
}
export function FixedBatteryCargo({item}: {item: Extract<MapFixedItem, {kind: 'item'}>}) {
    return item.objectiveCargo ? (
        <SummaryRow label={t('mapPlacement.cargo.native')} value={t('mapPlacement.cargo.number', {n: item.objectiveCargo.index + 1})} />
    ) : null;
}
