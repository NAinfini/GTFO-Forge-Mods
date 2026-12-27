import {ArrowDown, ArrowUp, Copy, Plus, Trash2} from 'lucide-react';
import {useContext, useEffect, useState, type ReactNode} from 'react';
import type {JsonValue} from '../../../forge/contracts.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {nativeFieldsOf, nativeEnum, loadNativeSchema, type NativeSchemaField} from '../../../forge/map/native-schema.ts';
import {nativeSingleMax} from '../../../forge/native-single.ts';
import {fixedItemName} from '../../../forge/map/map-fixed-placement.ts';
import type {MapState} from '../state/map-state.ts';
import {SpecificTerminalDetails} from './map-specific-terminal.tsx';
import {hasMessage, t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {PropertyGroup, type PropertyGroupProps} from '../../../shared/ui/property-row.tsx';
import {CheckField, ChoiceField, MapDraftContext, NumberInput, TextField, type Choice} from './map-fields.tsx';
import {
    createNativeZoneListEntry,
    editNativeZoneList,
    nativeZoneListEntries,
    nativeZoneListTypes,
    type NativeZoneListName,
    type NativeZoneListEdit
} from '../../../forge/map/map-native-zone-lists.ts';
import {errorMessage} from '../../../forge/json.ts';

const tr = (key: string) => t('map.moreSettings.list.' + key);
const label = (name: string) => tr(name);
/** 原生列表头：标题、条数、说明、新增按钮，以及上一次编辑失败的提示。 */
export function NativeListHead({
    title,
    count,
    help,
    failure,
    addAttr,
    onAdd
}: {
    title: string;
    count: number;
    help: ReactNode;
    failure: string;
    addAttr: Record<string, string>;
    onAdd: () => void;
}) {
    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 flex items-center gap-1 text-ui font-semibold">
                    {title} <span className="font-mono font-normal text-fg-3">{count}</span>
                    {help}
                </h3>
                <Button type="button" size="sm" variant="secondary" {...addAttr} onClick={onAdd}>
                    <Plus aria-hidden="true" />
                    {t('mapOutline.addCategory')}
                </Button>
            </div>
            {failure ? (
                <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {failure}
                </p>
            ) : null}
        </>
    );
}
/** 一个列表项：标题「第 n 项」，上移、下移、复制、删除四个按钮在标题行，成员缩进在卡片里。 */
export function NativeListEntry({
    index,
    count,
    onMove,
    onDuplicate,
    onRemove,
    children,
    ...props
}: Omit<PropertyGroupProps, 'title' | 'actions'> & {
    index: number;
    count: number;
    onMove: (to: number) => void;
    onDuplicate: () => void;
    onRemove: () => void;
}) {
    const entry = t('map.moreSettings.list.entry', {n: index + 1});
    const action = (key: 'map.moveUp' | 'map.moveDown' | 'mapOutline.outlineDuplicate' | 'map.delete') => t(key) + ' · ' + entry;
    return (
        <PropertyGroup
            {...props}
            title={entry}
            actions={
                <>
                    <IconButton
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        icon={<ArrowUp />}
                        label={action('map.moveUp')}
                        disabled={index === 0}
                        onClick={() => onMove(index - 1)}
                    />
                    <IconButton
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        icon={<ArrowDown />}
                        label={action('map.moveDown')}
                        disabled={index === count - 1}
                        onClick={() => onMove(index + 1)}
                    />
                    <IconButton
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        icon={<Copy />}
                        label={action('mapOutline.outlineDuplicate')}
                        onClick={onDuplicate}
                    />
                    <IconButton type="button" size="icon-xs" variant="destructive-ghost" icon={<Trash2 />} label={action('map.delete')} onClick={onRemove} />
                </>
            }
        >
            {children}
        </PropertyGroup>
    );
}
/** The native enum value names by type ([value, name] rows), read once from the native schema; empty until it has loaded. */
export function useNativeEnumNames(): Record<string, [number, string][]> {
    const [names, setNames] = useState<Record<string, [number, string][]>>({});
    useEffect(() => {
        let live = true;
        void loadNativeSchema().then(schema => {
            if (live) setNames(Object.fromEntries(Object.entries(schema.names).map(([type, index]) => [type, index.rows])));
        });
        return () => {
            live = false;
        };
    }, []);
    return names;
}
/** 原生列表的一笔改动：先收起本面板别的字段草稿（`act`），`write` 写不进或抛错时把原因放进列表头（`failure`）。 */
export function useNativeListCommit<E>(write: (edit: E) => boolean) {
    const drafts = useContext(MapDraftContext),
        [failure, setFailure] = useState('');
    const commit = (edit: E) => {
        try {
            const ok = write(edit);
            setFailure(ok ? '' : t('mapPlacement.list.saveFailed'));
            return ok;
        } catch (error) {
            setFailure(errorMessage(error));
            return false;
        }
    };
    const act = (run: () => boolean) => {
        if (!drafts || drafts.commitAll().ok) run();
    };
    return {failure, setFailure, commit, act};
}

/** Edits the actual native request rows through MoreSettings' existing native transaction. */
export function NativeZoneList({
    field,
    title,
    value,
    view,
    data,
    write,
    modify,
    zoneContext,
    close
}: {
    zoneContext?: {store: MapState; zoneId: string};
    close: () => void;
    modify?: (edit: (current: JsonValue | undefined) => JsonValue) => boolean;
    field: NativeZoneListName;
    title: string;
    value: JsonValue | undefined;
    view: NativeEditingDocument;
    data: NativeGameData;
    write: (next: JsonValue) => boolean;
}) {
    const rows = nativeZoneListEntries(value);
    const names = useNativeEnumNames();
    const {failure, setFailure, commit, act} = useNativeListCommit((edit: NativeZoneListEdit) =>
        modify ? modify(current => editNativeZoneList(field, current, edit)) : write(editNativeZoneList(field, value, edit))
    );
    const add = () =>
        act(() => {
            try {
                return commit({kind: 'add', entry: createNativeZoneListEntry(field, data)});
            } catch (error) {
                setFailure(errorMessage(error));
                return false;
            }
        });
    const members = nativeFieldsOf(nativeZoneListTypes[field]).filter(member => member.kind !== 'object' && member.kind !== 'list');
    return (
        <section className="col-span-full grid min-w-0 gap-2" aria-label={title} data-native-zone-list={field}>
            <NativeListHead
                title={title}
                count={rows.length}
                failure={failure}
                addAttr={{'data-native-list-add': field}}
                onAdd={add}
                help={
                    <FieldHelp
                        text={[
                            tr(field === 'StaticSpawnDataContainers' ? 'staticHelp' : 'specificHelp'),
                            field === 'StaticSpawnDataContainers' ? tr('distributionHelp') : ''
                        ]
                            .filter(Boolean)
                            .join(' ')}
                    />
                }
            />
            <div className="grid min-w-0">
                {rows.map((row, index) => {
                    const id = typeof row.authorId === 'string' ? row.authorId : undefined;
                    return (
                        <NativeListEntry
                            key={id ?? index}
                            data-native-list-entry={index}
                            data-native-list-id={id}
                            index={index}
                            count={rows.length}
                            onMove={to => act(() => commit({kind: 'move', index, id, to}))}
                            onDuplicate={() => act(() => commit({kind: 'duplicate', index, id}))}
                            onRemove={() => act(() => commit({kind: 'remove', index, id}))}
                        >
                            {members.map(member => (
                                <NativeListField
                                    key={member.name}
                                    field={member}
                                    value={row[member.name]}
                                    names={names}
                                    view={view}
                                    data={data}
                                    write={next => commit({kind: 'value', index, id, field: member.name, value: next})}
                                />
                            ))}
                            {field === 'SpecificTerminalSpawnDatas' && zoneContext && id ? (
                                <SpecificTerminalDetails {...zoneContext} id={id} close={close} />
                            ) : null}
                        </NativeListEntry>
                    );
                })}
            </div>
        </section>
    );
}

/** 原版枚举成员的玩家名：有翻译用翻译，没有就用成员自己的英文名。 */
const enumMemberText = (type: string, value: number, member: string | null) => {
    const key = `mapInspector.moreSettings.enum.${type}.${member}`;
    return member && hasMessage(key) ? t(key) : member || String(value);
};
/** 一个列表项里的一个原生成员的编辑框；`name` 缺省时取这张列表固有的名字（区域列表），通用列表由字段表给名字。 */
export function NativeListField({
    field,
    value,
    view,
    data,
    names,
    write,
    name
}: {
    field: NativeSchemaField;
    value: JsonValue | undefined;
    view: NativeEditingDocument;
    data: NativeGameData;
    names: Record<string, [number, string][]>;
    write: (next: JsonValue) => boolean;
    name?: string;
}) {
    const title = name ?? label(field.name);
    if (field.kind === 'ref') {
        const options = new Map<number, string>(names[field.type] ?? []);
        for (const block of [...(data[field.type]?.Blocks ?? []), ...(view.blocks[field.type] ?? [])])
            options.set(block.persistentID, block.name ?? String(block.persistentID));
        const current = typeof value === 'number' ? value : 0;
        const choices: Choice[] = [
            ['0', t('mapInspector.moreSettings.noneRef')],
            ...[...options]
                .filter(([id]) => id !== 0)
                .map(
                    ([id, name]): Choice => [
                        String(id),
                        field.type === 'Item'
                            ? fixedItemName({itemId: id, name})
                            : field.type === 'StaticSpawn' && hasMessage('map.moreSettings.list.static.' + id)
                              ? tr('static.' + id)
                              : name
                    ]
                )
        ];
        if (current !== 0 && !options.has(current)) choices.push([String(current), t('mapInspector.moreSettings.unknownValue') + ' · ' + current]);
        return <ChoiceField searchable label={title} value={String(current)} choices={choices} onCommit={next => write(Number(next))} />;
    }
    if (field.kind === 'enum') {
        const choices: Choice[] = (nativeEnum(field.type)?.members ?? []).map(member => [
            String(member.value),
            name ? enumMemberText(field.type, member.value, member.name) : tr('distribution.' + member.value)
        ]);
        const current = Number(value ?? 0);
        if (!choices.some(choice => Array.isArray(choice) && choice[0] === String(current)))
            choices.push([String(current), t('mapInspector.moreSettings.unknownValue') + ' · ' + current]);
        return <ChoiceField label={title} value={String(current)} choices={choices} onCommit={next => write(Number(next))} />;
    }
    if (field.type === 'Boolean') return <CheckField label={title} checked={value === true} onCommit={write} />;
    if (field.type === 'String') return <TextField label={title} value={typeof value === 'string' ? value : ''} maxLength={null} onCommit={write} />;
    if (field.type === 'Single') return <PreciseNativeNumber label={title} value={typeof value === 'number' ? value : 0} write={write} />;
    return <NumberInput label={title} value={typeof value === 'number' ? value : 0} min={-2147483648} max={2147483647} integer onCommit={write} />;
}
/** NumberInput displays four decimals; native weights must keep sub-four-decimal precision. */
function PreciseNativeNumber({label, value, write}: {label: string; value: number; write: (value: number) => boolean}) {
    return (
        <TextField
            label={label}
            value={String(value)}
            maxLength={null}
            validate={text =>
                !text.trim() || !Number.isFinite(Number(text))
                    ? t('mapInspector.numberRequired')
                    : Math.abs(Number(text)) > nativeSingleMax
                      ? t('mapInspector.numberRange', {min: -nativeSingleMax, max: nativeSingleMax})
                      : null
            }
            onCommit={text => write(Number(text))}
        />
    );
}
