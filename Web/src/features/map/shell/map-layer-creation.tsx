import {useState} from 'react';
import {DoorOpen} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {DialogShellBody, openDialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {exitDoorOptions, roomExitStates} from '../../../forge/map/map-room-layout.ts';
import {freeBulkheadLayer} from '../../../forge/map/map-objective-layers.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {MapState} from '../state/map-state.ts';
import {sameEdition} from '../state/edition.ts';

/** 建下一个还没建的目标层（先次要层、再附加层）：选一个能接隔离门的空门洞（次要层只从主要层接，附加层从主要层或次要层接，
 *  由门洞的隔离门选项判定），再走现有的接房路径接第一间房；接好后那条路径会接着让作者选这一层的任务。 */
export async function createObjectiveLayer(store: MapState): Promise<void> {
    const project = store.doc.project,
        target = project ? freeBulkheadLayer(project) : null;
    if (!project?.native || target === null) return;
    const grid = store.doc.grid() ?? project;
    const exits = grid.rooms.flatMap(room =>
        roomExitStates(grid, room, store.doc.roomProfile)
            .exits.filter(
                exit =>
                    exit.state === 'free' &&
                    exitDoorOptions(grid, {roomId: room.id, doorwayId: exit.exit.doorway.id}, store.doc.roomProfile).some(
                        option => option.kind === 'bulkhead' && option.available
                    )
            )
            .map(exit => ({
                roomId: room.id,
                doorwayId: exit.exit.doorway.id,
                label: roomTitle(project, room, store.doc.nativeTemplates) + ' · ' + t('mapCanvas.exitSide.' + exit.exit.side)
            }))
    );
    const from = await openDialogShell<{roomId: string; doorwayId: string}>(
        store.signal,
        finish => <LayerEntrance target={target} exits={exits} finish={finish} />,
        {size: 'md'}
    );
    if (!from) return;
    if (!sameEdition(store.doc.project, project)) throw Error(t('map.changedProject'));
    await store.addRoomFromLibrary({from, doorKind: 'bulkhead'});
}

function LayerEntrance({
    target,
    exits,
    finish
}: {
    target: 1 | 2;
    exits: {roomId: string; doorwayId: string; label: string}[];
    finish: (value: {roomId: string; doorwayId: string} | null) => void;
}) {
    const [selected, setSelected] = useState<number | null>(exits.length === 1 ? 0 : null);
    return (
        <DialogShellBody
            title={t(target === 1 ? 'mapShell.createSecondaryLayer' : 'mapShell.createThirdLayer')}
            help={t('mapShell.secondaryEntranceHelp')}
            onCancel={() => finish(null)}
            primary={{
                label: t('mapShell.secondaryChooseRoom'),
                disabled: selected === null,
                onClick: () => {
                    if (selected !== null) finish(exits[selected]);
                }
            }}
        >
            <div className="grid min-w-0 gap-1" role="listbox" aria-label={t('mapShell.secondaryEntrance')}>
                {exits.map((exit, index) => (
                    <ListRow
                        key={exit.roomId + '/' + exit.doorwayId}
                        role="option"
                        selected={selected === index}
                        icon={<DoorOpen />}
                        title={exit.label}
                        onClick={() => setSelected(index)}
                    />
                ))}
                {!exits.length ? (
                    <p role="status" className="text-ui-sm text-fg-2">
                        {t(target === 1 ? 'mapShell.secondaryNoExit' : 'mapShell.thirdNoExit')}
                    </p>
                ) : null}
            </div>
        </DialogShellBody>
    );
}
