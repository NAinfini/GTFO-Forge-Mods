import {useState} from 'react';
import type {JsonValue} from '../../../forge/contracts.ts';
import {mechanismFormOfValue} from '../../../forge/map/commands/map-mechanism-commands.ts';
import {mapFeatureMessage, mapFeatureRows, mapFeatureValue, mechanismOf, type MapFeature} from '../../../forge/map/map-features.ts';
import {MechanismRowsField, newRowDraft, rowArgsOf, rowDraftsComplete, rowDraftsOf, type RowDraft} from './mechanism-rows.tsx';
import {
    mechanismGate,
    mechanismSlotAsked,
    mechanismValueAsked,
    mechanismValueDefault,
    mechanismValueFilled,
    type ForgeMechanism
} from '../../../forge/mechanism-library.ts';
import {templateCopy} from '../../../forge/template-library.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {ChoiceField, TextField} from '../inspector/map-fields.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {paletteRoomIds} from '../place/map-place-actions.tsx';
import {mechanismCatalog} from '../mechanism-catalog.ts';
import type {MapState} from '../state/map-state.ts';
import {MechanismMessageField, MechanismValueField, ReactorEventWaveLine} from './mechanism-fields.tsx';
import {reactorEventWaveMechanism} from '../../../forge/map/map-objective-checks.ts';
import {SlotField, type SlotItem} from './mechanism-slots.tsx';

const tr = (key: string, params?: Record<string, unknown>) => t('mapFeatures.' + key, params as never);
/** 放下一个机关，或把已放下的复制到别的地方（`copyOf`）：同一张表单，格子、数值、对外消息一次填完，确认后一笔提交。
 *  复制时设备类格子默认「放一个新的」，门和区域必须重选；数值和消息范围预填原来的。 */
export function MechanismPlaceDialog({
    store,
    mechanismId,
    copyOf,
    roomId,
    back,
    close
}: {
    store: MapState;
    mechanismId: string;
    copyOf?: MapFeature;
    roomId?: string;
    back?: () => void;
    close: () => void;
}) {
    const project = store.doc.project!,
        catalog = mechanismCatalog(),
        mechanism = mechanismOf(catalog, mechanismId);
    const [name, setName] = useState(() => {
        if (copyOf) return tr('copyName', {name: copyOf.name});
        const same = (project.features ?? []).filter(row => row.mechanism === mechanism.id).length;
        return templateCopy(mechanism.label) + (same ? ' ' + (same + 1) : '');
    });
    const [slots, setSlots] = useState<Record<string, SlotItem[]>>(() =>
        Object.fromEntries(
            mechanism.slots.map(slot => [
                slot.id,
                // 有先后的一组装置默认先放三个新的；可选格子默认空着。
                slot.optional || !slot.accepts.includes('interaction_point') ? [] : Array.from({length: slot.order ? 3 : 1}, () => ({kind: 'new'}) as SlotItem)
            ])
        )
    );
    const original = (value: ForgeMechanism['values'][number]) =>
        copyOf ? mapFeatureValue(project, copyOf, value, mechanism) : mechanismValueDefault(catalog, mechanism, value);
    const [values, setValues] = useState<Record<string, JsonValue>>(() =>
        Object.fromEntries(
            mechanism.values.flatMap(value => {
                // 维度先选本关第一个维度。
                const now = original(value) ?? (value.resource === 'dimension' ? project.native?.dimensions[0]?.index : undefined);
                return now === undefined ? [] : [[value.id, now]];
            })
        )
    );
    const choiceMessages = mechanism.messages.filter(row => row.scope === 'choice');
    const [messages, setMessages] = useState<Record<string, string | null>>(() =>
        Object.fromEntries(
            choiceMessages.map(row => {
                const now = copyOf ? mapFeatureMessage(project, copyOf, row) : null;
                return [row.id, now && now.scope === 'level' ? now.name : null];
            })
        )
    );
    const [rows, setRows] = useState<RowDraft[]>(() =>
        !mechanism.rows ? [] : copyOf ? rowDraftsOf(mapFeatureRows(project, copyOf, mechanism)) : [newRowDraft(catalog, mechanism)]
    );
    const placeable = paletteRoomIds(project);
    const [room, setRoom] = useState(
        () =>
            project.rooms.find(row => row.id === roomId && placeable.has(row.id))?.id ??
            project.rooms.find(row => row.id !== project.entryRoomId && placeable.has(row.id))?.id ??
            project.rooms.find(row => placeable.has(row.id))?.id ??
            ''
    );
    const [picking, setPicking] = useState(false),
        [busy, setBusy] = useState(false);
    // 只问这次会装的部件要的格子：触发方式选了门就不问终端。
    const askedSlots = mechanism.slots.filter(slot => mechanismSlotAsked(mechanism, slot, id => values[id]));
    const needsRoom = askedSlots.some(slot => slots[slot.id]!.some(item => item.kind === 'new'));
    const missing = askedSlots.find(slot => !slot.optional && !slots[slot.id]!.length);
    const unnamed = choiceMessages.find(row => messages[row.id] !== null && !messages[row.id]!.trim());
    // 只问这次会装的部件要的值：「击杀怎么算」不是「指定一种敌人」时不问敌人。
    const asked = mechanism.values.filter(value => mechanismValueAsked(mechanism, value, id => values[id]));
    const unchosen = asked.find(value => value.resource && !value.optional && !mechanismValueFilled(value, values[value.id]));
    const reason = !name.trim()
        ? tr('nameRequired')
        : missing
          ? tr('slotEmpty', {slot: templateCopy(missing.label)})
          : needsRoom && !room
            ? tr('roomRequired')
            : unnamed
              ? tr('messageNameRequired', {message: templateCopy(unnamed.label)})
              : unchosen
                ? tr('valueEmpty', {value: templateCopy(unchosen.label)})
                : mechanism.rows && !rowDraftsComplete(rows)
                  ? tr('rowIncomplete', {rows: templateCopy(mechanism.rows.label)})
                  : undefined;
    const submit = () => {
        const objects = (items: SlotItem[]) => items.flatMap(item => (item.kind === 'object' ? [{category: item.category, target: item.target}] : []));
        const devices = Object.fromEntries(
            askedSlots.flatMap(slot => {
                const count = slots[slot.id]!.filter(item => item.kind === 'new').length;
                return count ? [[slot.id, Array.from({length: count}, () => ({room}))]] : [];
            })
        );
        const changed = Object.fromEntries(
            mechanism.values.flatMap(value => {
                const next = values[value.id];
                // 没改的值不送：放下时用模板里各语言齐全的默认，复制时沿用原来的。
                return next !== undefined && JSON.stringify(next) !== JSON.stringify(original(value)) ? [[value.id, next]] : [];
            })
        );
        const levelMessages = Object.fromEntries(choiceMessages.flatMap(row => (messages[row.id] === null ? [] : [[row.id, messages[row.id]!.trim()]])));
        const args = {
            name: name.trim(),
            slots: Object.fromEntries(askedSlots.map(slot => [slot.id, objects(slots[slot.id]!)])),
            ...(Object.keys(devices).length ? {devices} : {}),
            ...(Object.keys(changed).length
                ? {valueSet: Object.fromEntries(Object.entries(changed).map(([id, next]) => [id, mechanismFormOfValue(next)]))}
                : {}),
            ...(Object.keys(levelMessages).length ? {messages: levelMessages} : {}),
            ...(mechanism.rows ? {rows: rowArgsOf(rows)} : {})
        };
        // New devices land on the floor of the room, which loads first: a command that reads resources runs as a batch.
        if (busy) return;
        setBusy(true);
        void store
            .commandBatch([
                {command: copyOf ? 'mechanism.copy' : 'mechanism.place', args: copyOf ? {feature: copyOf.id, ...args} : {mechanism: mechanism.id, ...args}}
            ])
            .then(result => {
                if (result.ok) close();
            })
            .finally(() => setBusy(false));
    };
    const valueField = (value: ForgeMechanism['values'][number]) => (
        <MechanismValueField
            key={value.id}
            store={store}
            value={value}
            current={values[value.id]}
            onCommit={next => setValues(current => ({...current, [value.id]: next}))}
        />
    );
    return (
        <DialogShell
            open={!picking}
            onOpenChange={open => {
                if (!open) close();
            }}
            size="md"
            title={copyOf ? tr('copyTitle', {name: copyOf.name}) : templateCopy(mechanism.label)}
            help={templateCopy(mechanism.description)}
            back={back}
            primary={{
                label: copyOf ? tr('copyConfirm') : tr('placeConfirm'),
                disabled: !!reason,
                disabledReason: reason,
                onClick: submit,
                data: {'data-mechanism-confirm': ''}
            }}
        >
            <div className="grid min-w-0 gap-3" data-mechanism-form={mechanism.id}>
                <div data-mechanism-name="">
                    <TextField stacked required label={tr('name')} value={name} maxLength={64} onCommit={setName} />
                </div>
                {asked.filter(mechanismGate).map(valueField)}
                {askedSlots.map(slot => (
                    <SlotField
                        key={slot.id}
                        store={store}
                        slot={slot}
                        items={slots[slot.id]!}
                        allowNew
                        onPicking={setPicking}
                        onChange={items => setSlots(current => ({...current, [slot.id]: items}))}
                    />
                ))}
                {needsRoom ? (
                    <ChoiceField
                        searchable
                        label={tr('newRoom')}
                        help={tr('newRoomHelp')}
                        value={room}
                        choices={project.rooms.map(row => ({
                            value: row.id,
                            label: roomTitle(project, row, store.doc.nativeTemplates),
                            group: zoneTitle(project, row.zoneId),
                            disabled: !placeable.has(row.id)
                        }))}
                        onCommit={setRoom}
                    />
                ) : null}
                {asked.filter(value => !mechanismGate(value)).map(valueField)}
                {mechanism.id === reactorEventWaveMechanism ? (
                    <ReactorEventWaveLine store={store} objective={values.objective} wave={values.wave} leave={close} />
                ) : null}
                {mechanism.rows ? <MechanismRowsField store={store} catalog={catalog} mechanism={mechanism} rows={rows} onChange={setRows} /> : null}
                {choiceMessages.map(message => (
                    <MechanismMessageField
                        key={message.id}
                        message={message}
                        name={messages[message.id]!}
                        locked={!!copyOf && mapFeatureMessage(project, copyOf, message)?.scope === 'level'}
                        onChange={next => setMessages(current => ({...current, [message.id]: next}))}
                    />
                ))}
            </div>
        </DialogShell>
    );
}
