import {bulkheadOptionTotal} from '../../../forge/map/map-objective-layers.ts';
import {bulkheadKeys} from '../../../forge/map/map-fixed-placement.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {bulkheadKeyRowPrefix} from '../../../forge/map/map-spawn-lists.ts';
import type {MapState} from '../state/map-state.ts';

/** 隔离门控制台检查器里的钥匙清单：整关提供几把钥匙、控制台一共开几扇门（原版按整关计数，不分层）；每把钥匙一行，写明所在区域与随机还是定点，
 *  点一行跳到那把钥匙（随机的在它区域的随机列表里，定点的在它的房间里）。数量与次序读 `bulkheadKeys`，不另算。 */
export function BulkheadControllerKeys({store}: {store: MapState}) {
    const project = store.doc.project!,
        keys = ([0, 1, 2] as const).flatMap(layer => bulkheadKeys(project, layer)),
        options = bulkheadOptionTotal(project);
    const open = (key: (typeof keys)[number]) => {
        const room = key.fixedItemId ? project.rooms.find(row => row.fixedItems?.some(item => item.id === key.fixedItemId)) : undefined;
        void store.setSelection(
            room
                ? {type: 'fixed-item', id: key.fixedItemId!, roomId: room.id}
                : {type: 'random-item', id: bulkheadKeyRowPrefix + key.id, zoneId: key.zoneIds[0]}
        );
    };
    return (
        <div className="grid min-w-0 gap-1" data-bulkhead-keys="">
            <p className="m-0 text-ui-sm text-fg-2">{t('mapInspector.bulkheadKeys.title', {keys: keys.length, options})}</p>
            {keys.length ? (
                keys.map(key => (
                    <Button key={key.id} size="sm" variant="secondary" className="justify-start" onClick={() => open(key)}>
                        {t(key.fixedItemId ? 'mapInspector.bulkheadKeys.fixed' : 'mapInspector.bulkheadKeys.random', {
                            zone: key.zoneIds.map(id => zoneTitle(project, id)).join(' / ')
                        })}
                    </Button>
                ))
            ) : (
                <p className="m-0 text-ui-sm text-fg-3">{t('mapInspector.bulkheadKeys.none')}</p>
            )}
        </div>
    );
}
