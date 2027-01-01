import {useEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {DimensionWizardSession} from '../level/map-dimension-journey.tsx';
import {LandingCreateDialog} from '../inspector/map-dimension-landings.tsx';
import {TeleportAreaCreateSession} from '../level/map-teleport-areas.tsx';
import {RespawnSackCreateSession} from '../inspector/map-respawn-sacks.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {PropertyRow, PropertyText} from '../../../shared/ui/property-row.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {ChoiceField, NumberInput, TextField} from '../inspector/map-fields.tsx';
import {carryItemBaseKeys, type CarryItem, type CarryItemBase} from '../../../forge/device/carry-item.ts';
import {addCarryItem, mapCarryItemId} from '../../../forge/map/map-carry-items.ts';
import {CarryItemDialog} from './map-carry-item-dialog.tsx';
import {defaultFixedItemAmount} from '../../../forge/map/map-fixed-placement.ts';
import type {ModelAttachmentSource} from '../../../forge/model-assembly.ts';
import {placedModelRuleMaximumCount} from '../../../forge/map/map-placed-model-rules.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {placedModelPrototypes} from '../../../forge/map/map-placed-model.ts';
import {ModelSourcePicker, modelAttachmentSourceName} from '../../../shared/editor/model-source-picker.tsx';
import {openDoorKeyFlow} from '../inspector/map-door-conditions.tsx';
import {MapAddCatalog} from './map-place-panel.tsx';
import {MechanismPlaceDialog} from '../mechanism/mechanism-form.tsx';
import {
    chooseTaskRole,
    paletteEntryModes,
    paletteRoomIds,
    placePaletteEntry,
    placeRandomEntry,
    placesDirectly,
    type PaletteEntry,
    type PlaceMode,
    type TaskRolePick
} from './map-place-actions.tsx';
import {showMapMediaDialog} from './map-media-dialog.tsx';
import {addRequestCurrent, closeAdd, type MapAddRequest} from './map-add-context.ts';

import type {MapProject} from '../../../forge/map/map-types.ts';
import {taskRoles} from '../../../forge/map/map-task-roles.ts';
import {requestTaskSetup} from '../map-task-context.ts';
import {errorMessage} from '../../../forge/json.ts';
import {sameEdition} from '../state/edition.ts';
const tr = (key: string) => t('mapAdd.' + key);
/** Mounted beside the viewport, so changing drawers or viewport width does not discard a creation draft. */
export function MapAddDialog({store}: {store: MapState}) {
    useMapStore(store, s => [s.view.addRequest, s.doc.project] as const);
    const request = store.view.addRequest;
    if (!request || !addRequestCurrent(store, request)) return null;
    const point = request.specialPoint,
        close = () => closeAdd(store);
    if (request.journey) return <DimensionWizardSession key={request.token} store={store} {...request.journey} close={close} />;
    if (point?.kind === 'dimension-landing') return <LandingCreateDialog key={request.token} store={store} dimensionId={point.dimensionId} close={close} />;
    if (point?.kind === 'teleport-area') return <TeleportAreaCreateSession key={request.token} store={store} close={close} />;
    if (point?.kind === 'respawn-sack') return <RespawnSackCreateSession key={request.token} store={store} zoneId={point.zoneId} close={close} />;
    return <AddSession key={request.token} store={store} request={request} />;
}
function defaultRoom(store: MapState, zoneId: string | undefined): string {
    const project = store.doc.project;
    if (!project || !zoneId) return '';
    const placeable = paletteRoomIds(project);
    return project.rooms.find(room => room.zoneId === zoneId && placeable.has(room.id))?.id ?? '';
}
function AddSession({store, request}: {store: MapState; request: MapAddRequest}) {
    const [entry, setEntry] = useState<PaletteEntry | null>(request.entry ?? null),
        [mode, setMode] = useState<PlaceMode>(request.mode ?? 'fixed');
    // 从一个区域打开时（右键区域「在这里添加」、选中了区域）定点直接落在这个区域第一间能放东西的房间，不再要作者选一次房间。
    const [roomId, setRoomId] = useState(() => request.roomId ?? defaultRoom(store, request.zoneId)),
        [zoneId, setZoneId] = useState(request.zoneId ?? '');
    const [appearance, setAppearance] = useState('new'),
        [existingId, setExistingId] = useState(''),
        [prototypeId, setPrototypeId] = useState('station-control');
    const [error, setError] = useState(''),
        [busy, setBusy] = useState(false),
        [modelCount, setModelCount] = useState(1);
    const [sourcePicker, setSourcePicker] = useState<'model' | 'interaction' | 'carry' | null>(
        entry?.kind === 'model-picker' ? 'model' : entry?.kind === 'carry-item-new' ? 'carry' : null
    );
    // 入口已经定了怎么放、放哪里（区域面板的「＋」、底栏的「加敌人」）：选了东西就直接放，不把同样的问题再问一次。
    const wantedMode = request.mode ?? (request.position ? 'fixed' : undefined);
    const [carry, setCarry] = useState<{name: string; base: CarryItemBase; source?: ModelAttachmentSource}>({name: '', base: 'cargo'});
    const carryPicked = useRef(false),
        [carryEdit, setCarryEdit] = useState(false);
    const [mediaToPick, setMediaToPick] = useState<Extract<PaletteEntry, {kind: 'text-sign' | 'image-board'}> | null>(
        entry && (entry.kind === 'text-sign' || entry.kind === 'image-board') && !entry.media ? entry : null
    );
    useEffect(() => {
        if (!mediaToPick) return;
        let live = true;
        void showMapMediaDialog(mediaToPick.kind, store.signal)
            .then(media => {
                if (!live || !addRequestCurrent(store, request)) return;
                setEntry(media ? {...mediaToPick, media} : null);
                setMediaToPick(null);
            })
            .catch(error => {
                if (live) {
                    setError(errorMessage(error));
                    setMediaToPick(null);
                    setEntry(null);
                }
            });
        return () => {
            live = false;
        };
    }, [mediaToPick, store, request]);
    useEffect(() => {
        const initial = request.entry;
        if (initial?.kind === 'door-key-flow') {
            closeAdd(store);
            void openDoorKeyFlow(store, initial.doorId);
        }
    }, [store, request]);
    const project = store.doc.project;
    if (!project) return null;
    const close = () => closeAdd(store),
        placeable = paletteRoomIds(project);
    const modes = entry ? paletteEntryModes(store, entry) : [],
        effectiveMode = modes.includes(mode) ? mode : (modes[0] ?? 'fixed');
    const fixed = effectiveMode === 'fixed',
        room = project.rooms.find(row => row.id === roomId),
        zone = project.zones.find(row => row.id === zoneId);
    const availableModels = (project.placedModels ?? []).filter(
        model => !(project.interactionPoints ?? []).some(point => point.appearance?.placedModelId === model.id)
    );
    const usingExisting = entry?.kind === 'interaction' && appearance === 'existing';
    const existing = availableModels.find(model => model.id === existingId);
    const choose = (next: PaletteEntry) => {
        setError('');
        if (next.kind === 'door-key-flow') {
            close();
            void openDoorKeyFlow(store, next.doorId);
            return;
        }
        if (next.kind === 'model-picker') {
            setSourcePicker('model');
            return;
        }
        if (next.kind === 'carry-item-new') {
            carryPicked.current = false;
            setCarry({name: '', base: 'cargo'});
            setEntry(next);
            setSourcePicker('carry');
            return;
        }
        if ((next.kind === 'text-sign' || next.kind === 'image-board') && !next.media) {
            setMediaToPick(next);
            return;
        }
        setEntry(next);
        if (direct(next)) void submit(next, wantedMode!);
    };
    if (mediaToPick) return null;
    if (entry?.kind === 'mechanism')
        return <MechanismPlaceDialog store={store} mechanismId={entry.mechanismId} roomId={roomId || undefined} back={() => setEntry(null)} close={close} />;
    // 选中模型后选择器还会报一次关闭；这时的 carry 还是旧值，所以用 carryPicked 记下本次已选，关闭时不把新建表单一起退掉。
    if (sourcePicker)
        return (
            <ModelSourcePicker
                importedAllowed={sourcePicker !== 'carry'}
                open
                onOpenChange={open => {
                    if (!open) {
                        setSourcePicker(null);
                        if (entry?.kind === 'model-picker' || (entry?.kind === 'carry-item-new' && !carry.source && !carryPicked.current)) setEntry(null);
                    }
                }}
                title={tr(sourcePicker === 'interaction' ? 'chooseAppearance' : 'chooseModel')}
                onChoose={source => {
                    if (sourcePicker === 'carry') {
                        carryPicked.current = true;
                        setCarry(draft => ({...draft, source, name: draft.name || modelAttachmentSourceName(source)}));
                    } else if (sourcePicker === 'interaction')
                        setEntry({kind: 'interaction', id: 'device:interaction-source', title: tr('interaction'), source});
                    else setEntry({kind: 'model', id: 'model-source:' + source.kind, title: modelAttachmentSourceName(source), source});
                    setSourcePicker(null);
                }}
            />
        );
    // 新建任务品存进整份 Rundown，物品目录重读后它就是一件普通的任务物品，接着照常选随机或定点。
    const createCarry = async () => {
        if (!carry.source || !carry.name.trim() || busy) return;
        setBusy(true);
        setError('');
        try {
            await store.doc.loadItemCatalog();
            let item: CarryItem | undefined;
            const source = carry.source;
            if (
                !store.editRundown(rundown => {
                    item = addCarryItem(rundown, carry.name, carry.base, source, store.doc.itemData);
                }) ||
                !item
            )
                return;
            await store.doc.reloadItemCatalog();
            if (!addRequestCurrent(store, request)) return;
            const itemId = mapCarryItemId(item);
            setEntry({kind: 'item', id: 'item:' + itemId, itemId, amount: defaultFixedItemAmount({kind: 'none'}), title: item.name});
        } catch (failure) {
            setError(errorMessage(failure));
        } finally {
            setBusy(false);
        }
    };
    if (entry?.kind === 'carry-item-new')
        return (
            <DialogShell
                open
                onOpenChange={open => {
                    if (!open) close();
                }}
                title={entry.title}
                size="md"
                back={() => {
                    setEntry(null);
                    setError('');
                }}
                primary={{
                    label: tr('createCarryItem'),
                    disabled: !carry.source || !carry.name.trim() || busy,
                    onClick: () => void createCarry(),
                    data: {'data-map-add-confirm': ''}
                }}
            >
                <div className="grid min-w-0 gap-3" data-map-add-choice={entry.id}>
                    <Button variant="outline" onClick={() => setSourcePicker('carry')} data-carry-model="">
                        {carry.source ? modelAttachmentSourceName(carry.source) : tr('chooseModel')}
                    </Button>
                    <TextField label={tr('carryName')} value={carry.name} required maxLength={64} onCommit={name => setCarry(draft => ({...draft, name}))} />
                    <ChoiceField
                        label={tr('carryBaseLabel')}
                        help={tr('carryBaseHelp')}
                        value={carry.base}
                        choices={carryItemBaseKeys.map(base => ({value: base, label: tr('carryBase.' + base)}))}
                        onCommit={base => setCarry(draft => ({...draft, base: base as CarryItemBase}))}
                    />
                    {error ? (
                        <p role="alert" className="m-0 text-ui-sm text-danger">
                            {error}
                        </p>
                    ) : null}
                </div>
            </DialogShell>
        );
    const carryItemNumber =
        entry?.kind === 'item' && (store.doc.rundown?.carryItems ?? []).some(row => mapCarryItemId(row) === entry.itemId) ? entry.itemId : null;
    // 设置里可能改了名字：回来时放置条目的标题跟着任务品现在的名字。
    const leaveCarryEdit = () => {
        const name = (store.doc.rundown?.carryItems ?? []).find(row => mapCarryItemId(row) === carryItemNumber)?.name;
        setCarryEdit(false);
        if (name) setEntry(current => (current?.kind === 'item' ? {...current, title: name} : current));
    };
    if (carryEdit && carryItemNumber !== null) return <CarryItemDialog store={store} itemId={carryItemNumber} back={leaveCarryEdit} close={close} />;
    const selectRoom = (id: string) => {
        setRoomId(id);
        const target = project.rooms.find(row => row.id === id);
        if (target) setZoneId(target.zoneId);
    };
    const ready = !!entry && (usingExisting ? !!existing : fixed ? !!room && placeable.has(room.id) : !!zone);
    /** 选了就能放：放法入口已定而且这件东西支持，地方只有一个，也没有外形、数量等要填的。 */
    function direct(next: PaletteEntry): boolean {
        const project = store.doc.project;
        if (!project || !wantedMode || !paletteEntryModes(store, next).includes(wantedMode)) return false;
        return placesDirectly(project, next, wantedMode, {roomId, zoneId}) && (wantedMode === 'random' || roomSettled(project));
    }
    /** 房间是作者点来的，或者这个区域只有这一间能放：不是替作者先填的一间。 */
    function roomSettled(project: MapProject): boolean {
        const placeable = paletteRoomIds(project);
        return !!request.roomId || project.rooms.filter(row => row.zoneId === zoneId && placeable.has(row.id)).length === 1;
    }
    async function submit(entry: PaletteEntry, mode: PlaceMode) {
        const project = store.doc.project,
            fixed = mode === 'fixed';
        if (!project || busy || !addRequestCurrent(store, request)) return;
        setBusy(true);
        setError('');
        let next: PaletteEntry = entry;
        if (entry.kind === 'interaction') next = usingExisting ? {...entry, placedModelId: existing!.id} : {...entry, prototypeId};
        else if (entry.kind === 'model' && entry.source) next = {...entry, count: modelCount};
        let taskRole: TaskRolePick | undefined;
        if (next.kind === 'task' && next.device !== 'generator' && fixed) {
            if (!taskRoles(project, next.device).length) {
                close();
                await requestTaskSetup(store, next.device, roomId);
                return;
            }
            // Keep the add session alive while its purpose view is open; unmounting it would cancel that view.
            const picked = await chooseTaskRole(store, next.device, roomId, undefined, {roleKey: request.taskRoleKey});
            if (!addRequestCurrent(store, request)) return;
            if (!picked) {
                if (store.view.taskPlacement) close();
                else setBusy(false);
                return;
            }
            if (!sameEdition(store.doc.project, project)) {
                setBusy(false);
                setError(t('map.changedProject'));
                return;
            }
            taskRole = picked;
        }
        // Retire this window before point-based creation can open its purpose picker.
        flushSync(close);
        const done =
            mode === 'random'
                ? await placeRandomEntry(store, next, zoneId)
                : await placePaletteEntry(store, next, {
                      roomId: usingExisting ? existing!.roomId : roomId,
                      position: request.position,
                      taskRoleKey: request.taskRoleKey,
                      taskRole
                  });
        if (done === false && !store.signal.aborted) store.report(Error(tr('notAdded')));
    }
    // 标题写明加到哪；入口定了放法时连放法一起写。
    const where = [
        zone ? zoneTitle(project, zone.id) : '',
        room && wantedMode !== 'random' && roomSettled(project) ? roomTitle(project, room, store.doc.nativeTemplates) : ''
    ].filter(Boolean);
    const titleKey = wantedMode === 'random' ? 'titleRandom' : wantedMode ? 'titleFixed' : 'titleTo';
    const listTitle = where.length ? t('mapAdd.' + titleKey, {where: where.join(' · ')}) : tr('title');
    return (
        <DialogShell
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            title={entry ? entry.title : listTitle}
            size={entry ? 'md' : 'lg'}
            back={
                entry
                    ? () => {
                          setEntry(null);
                          setError('');
                      }
                    : undefined
            }
            primary={
                entry
                    ? {
                          label: usingExisting || !fixed || request.position ? tr('confirm') : tr('pickPoint'),
                          disabled: !ready || busy,
                          onClick: () => entry && ready && void submit(entry, effectiveMode),
                          data: {'data-map-add-confirm': ''}
                      }
                    : undefined
            }
        >
            {!entry ? (
                <MapAddCatalog store={store} category={request.category} onChoose={choose} />
            ) : (
                <div className="grid min-w-0 gap-3" data-map-add-choice={entry.id}>
                    {entry.kind === 'interaction' ? (
                        <>
                            <ChoiceField
                                label={tr('appearance')}
                                value={appearance}
                                choices={[
                                    {value: 'new', label: tr('newAppearance')},
                                    {value: 'existing', label: tr('existingAppearance')}
                                ]}
                                onCommit={setAppearance}
                            />
                            {usingExisting ? (
                                <ChoiceField
                                    searchable
                                    label={tr('chooseExisting')}
                                    value={existingId}
                                    choices={availableModels.map(model => ({
                                        value: model.id,
                                        label: model.name,
                                        group: project.rooms.find(room => room.id === model.roomId)
                                            ? roomTitle(project, project.rooms.find(room => room.id === model.roomId)!, store.doc.nativeTemplates)
                                            : undefined
                                    }))}
                                    onCommit={setExistingId}
                                />
                            ) : (
                                <>
                                    {entry.source ? (
                                        <p className="m-0 text-ui-sm text-fg-2">{modelAttachmentSourceName(entry.source)}</p>
                                    ) : (
                                        <ChoiceField
                                            label={tr('chooseAppearance')}
                                            value={prototypeId}
                                            choices={placedModelPrototypes.map(row => ({
                                                value: row.id,
                                                label: t('mapInspector.placedModel.prototype.' + row.id)
                                            }))}
                                            onCommit={setPrototypeId}
                                        />
                                    )}
                                    <Button variant="outline" onClick={() => setSourcePicker('interaction')}>
                                        {tr('chooseModel')}
                                    </Button>
                                </>
                            )}
                        </>
                    ) : null}
                    {carryItemNumber !== null ? (
                        <Button variant="outline" onClick={() => setCarryEdit(true)} data-carry-edit-open="">
                            {tr('editCarryItem')}
                        </Button>
                    ) : null}
                    {!usingExisting ? (
                        <PropertyRow label={tr('method')}>
                            {modes.length > 1 ? (
                                <ToggleGroup
                                    variant="segmented"
                                    value={[effectiveMode]}
                                    onValueChange={values => {
                                        if (values[0] === 'fixed' || values[0] === 'random') setMode(values[0]);
                                    }}
                                    aria-label={tr('method')}
                                    data-add-method={effectiveMode}
                                >
                                    <ToggleGroupItem value="fixed">{tr('fixed')}</ToggleGroupItem>
                                    <ToggleGroupItem value="random">{tr('random')}</ToggleGroupItem>
                                </ToggleGroup>
                            ) : entry?.kind === 'enemy' && fixed ? (
                                // 原版区域随机刷怪不收的敌人（噩梦崽子、噩梦大壮、大肉球……）：只能定点，原因写在旁边。
                                <PropertyText className="flex items-center gap-1 text-left">
                                    {tr('fixedOnly')}
                                    <FieldHelp text={tr('fixedOnlyEnemy')} />
                                </PropertyText>
                            ) : (
                                <PropertyText className="text-left">{tr(fixed ? 'fixed' : 'random')}</PropertyText>
                            )}
                        </PropertyRow>
                    ) : null}
                    {!usingExisting && fixed ? (
                        <ChoiceField
                            searchable
                            label={tr('room')}
                            value={roomId}
                            choices={[
                                {value: '', label: tr('selectRoom')},
                                ...project.rooms.map(row => ({
                                    value: row.id,
                                    label: roomTitle(project, row, store.doc.nativeTemplates),
                                    group: zoneTitle(project, row.zoneId),
                                    disabled: !placeable.has(row.id),
                                    hint: !placeable.has(row.id) ? t('mapShell.place.roomUnavailableShort') : undefined
                                }))
                            ]}
                            onCommit={selectRoom}
                        />
                    ) : !usingExisting ? (
                        <ChoiceField
                            searchable
                            label={tr('zone')}
                            value={zoneId}
                            choices={[{value: '', label: tr('selectZone')}, ...project.zones.map(row => ({value: row.id, label: zoneTitle(project, row.id)}))]}
                            onCommit={setZoneId}
                        />
                    ) : null}
                    {entry.kind === 'model' && entry.source && !fixed ? (
                        <NumberInput
                            label={tr('modelCount')}
                            help={tr('modelCountHelp')}
                            value={modelCount}
                            min={1}
                            max={placedModelRuleMaximumCount}
                            integer
                            onCommit={setModelCount}
                        />
                    ) : null}
                    {request.position && fixed ? (
                        <p className="m-0 text-ui-sm text-fg-2">
                            {tr('position')} · {request.position.map(value => value.toFixed(2)).join(', ')} m
                        </p>
                    ) : null}
                    {error ? (
                        <p role="alert" className="m-0 text-ui-sm text-danger">
                            {error}
                        </p>
                    ) : null}
                </div>
            )}
        </DialogShell>
    );
}
