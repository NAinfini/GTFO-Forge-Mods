import {useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {carryItemBaseKeys, carryTerminalNamePattern, type CarryItem, type CarryItemBase} from '../../../forge/device/carry-item.ts';
import {carryItemUsed, editCarryItem, mapCarryItemId, removeCarryItem, takenTerminalNames, type CarryItemEdit} from '../../../forge/map/map-carry-items.ts';
import {AttachmentTransformFields} from '../../../shared/editor/model-attachment-fields.tsx';
import {ModelLookFields} from '../../../shared/editor/model-appearance-fields.tsx';
import {ModelSourcePicker, modelAttachmentSourceName} from '../../../shared/editor/model-source-picker.tsx';
import {CheckField, ChoiceField, TextField, VectorField} from '../inspector/map-fields.tsx';
import {useMapStore, type MapState} from '../state/map-state.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('mapAdd.' + key, params as never);

/** 一只手的握点：开着才覆盖底座物品自己的握点，向量在物品根的局部坐标里。 */
function GripField({hand, item, edit}: {hand: 'left' | 'right'; item: CarryItem; edit: (change: CarryItemEdit) => void}) {
    const value = item.grip?.[hand];
    const write = (next: [number, number, number] | undefined) => {
        const grip = {...item.grip, [hand]: next};
        if (next === undefined) delete grip[hand];
        edit({grip: Object.keys(grip).length ? grip : null});
    };
    return (
        <>
            <CheckField label={tr('carryGrip.' + hand)} checked={!!value} onCommit={enabled => write(enabled ? [0, 0, 0] : undefined)} />
            {value ? <VectorField label={tr('carryGrip.' + hand)} value={value} onCommit={vector => write([vector[0]!, vector[1]!, vector[2]!])} /> : null}
        </>
    );
}

/** 创建之后改一件任务品：即改即存，改的是整份 Rundown 上的定义，所有用到它的关一起变。 */
export function CarryItemDialog({store, itemId, back, close}: {store: MapState; itemId: number; back: () => void; close: () => void}) {
    useMapStore(store, s => [s.doc.rundown] as const);
    const [picking, setPicking] = useState(false);
    const items = store.doc.rundown?.carryItems ?? [],
        item = items.find(row => mapCarryItemId(row) === itemId);
    if (!item) return null;
    const edit = (change: CarryItemEdit) => {
        if (!store.editRundown(rundown => editCarryItem(rundown.carryItems, item.id, change))) return false;
        void store.doc.reloadItemCatalog().catch(store.report);
        return true;
    };
    const used = carryItemUsed(store.doc.rundown!, item.id);
    const remove = () => {
        if (!store.editRundown(rundown => removeCarryItem(rundown, item.id))) return;
        void store.doc.reloadItemCatalog().catch(store.report);
        close();
    };
    if (picking)
        return (
            <ModelSourcePicker
                open
                onOpenChange={setPicking}
                title={tr('chooseModel')}
                onChoose={source => {
                    setPicking(false);
                    edit({source});
                }}
            />
        );
    return (
        <DialogShell
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            title={item.name}
            size="md"
            back={back}
            secondary={
                <Button variant="outline" disabled={used} disabledReason={used ? tr('carryInUse') : undefined} onClick={remove} data-carry-delete="">
                    {tr('carryDelete')}
                </Button>
            }
        >
            <div className="grid min-w-0 gap-3" data-carry-edit={item.id}>
                <Button variant="outline" onClick={() => setPicking(true)} data-carry-model="">
                    {modelAttachmentSourceName(item.source)}
                </Button>
                <TextField label={tr('carryName')} value={item.name} required maxLength={64} onCommit={name => edit({name})} />
                <TextField
                    label={tr('carryTerminalName')}
                    value={item.terminalName}
                    required
                    validate={text =>
                        !carryTerminalNamePattern.test(text)
                            ? tr('carryTerminalNameFormat')
                            : takenTerminalNames(store.doc.itemData, items, item.id).has(text)
                              ? tr('carryTerminalNameTaken')
                              : null
                    }
                    onCommit={terminalName => edit({terminalName})}
                />
                <ChoiceField
                    label={tr('carryBaseLabel')}
                    help={tr('carryBaseHelp')}
                    value={item.base}
                    choices={carryItemBaseKeys.map(base => ({value: base, label: tr('carryBase.' + base)}))}
                    onCommit={base => edit({base: base as CarryItemBase})}
                />
                <CheckField
                    label={tr('carryNoInsert')}
                    help={tr('carryNoInsertHelp')}
                    checked={!!item.noInsert}
                    onCommit={noInsert => edit({noInsert: noInsert || null})}
                />
                <CheckField
                    label={tr('carryNoInteract')}
                    help={tr('carryNoInteractHelp')}
                    checked={!!item.noInteract}
                    onCommit={noInteract => edit({noInteract: noInteract || null})}
                />
                <CheckField label={tr('carryAutoFit')} checked={item.autoFit} onCommit={autoFit => edit({autoFit})} />
                <AttachmentTransformFields transform={item.transform} onChange={transform => void edit({transform})} />
                <GripField hand="left" item={item} edit={edit} />
                <GripField hand="right" item={item} edit={edit} />
                <ModelLookFields
                    look={item.appearance}
                    onChange={appearance => void edit({appearance: appearance ?? null})}
                    restoreLabel={field => t('modelWorkshop.restoreLook', {field})}
                />
            </div>
        </DialogShell>
    );
}
