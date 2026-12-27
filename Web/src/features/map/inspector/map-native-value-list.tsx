/** 通用原版列表编辑：任何原生列表（结构体列表或数值列表）都在这里逐项增删、移动、复制，每一项的成员按原生结构展开。
 *  区域里有专门编辑器的列表仍走各自的编辑器；这里只接没有专门入口的列表。成员的玩家名取字段表，
 *  字段表没登记的成员不显示，原值随原件保留。 */
import type {JsonValue} from '../../../forge/contracts.ts';
import {isRecord} from '../../../forge/json.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {nativeClassFieldsOf, type NativeSchemaField} from '../../../forge/map/native-schema.ts';
import {editNativeValueList, type NativeValueListEdit} from './map-native-value-list-model.ts';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {NativeListEntry, NativeListField, NativeListHead, useNativeEnumNames, useNativeListCommit} from './map-more-settings-lists.tsx';

export function NativeValueList({
    title,
    help,
    field,
    value,
    view,
    data,
    write,
    labelOf
}: {
    title: string;
    help?: string;
    field: NativeSchemaField;
    value: JsonValue | undefined;
    view: NativeEditingDocument;
    data: NativeGameData;
    write: (next: JsonValue) => boolean;
    /** 结构体成员在字段表里的玩家名；没登记的成员返回 undefined，不显示。 */
    labelOf: (itemType: string, member: string) => string | undefined;
}) {
    const item = field.item;
    const names = useNativeEnumNames();
    const {failure, commit, act} = useNativeListCommit((edit: NativeValueListEdit) => write(editNativeValueList(item!, value, edit)));

    if (!item) return null;
    const rows: JsonValue[] = Array.isArray(value) ? value : [];
    const members =
        item.kind === 'object'
            ? nativeClassFieldsOf(item.type).filter(
                  member => member.kind !== 'object' && member.kind !== 'list' && labelOf(item.type, member.name) !== undefined
              )
            : [];
    return (
        <section className="col-span-full grid min-w-0 gap-2" aria-label={title} data-native-value-list={field.name}>
            <NativeListHead
                title={title}
                count={rows.length}
                failure={failure}
                addAttr={{'data-native-value-list-add': field.name}}
                onAdd={() => act(() => commit({kind: 'add'}))}
                help={help ? <FieldHelp text={help} /> : null}
            />
            <div className="grid min-w-0">
                {rows.map((row, index) => (
                    <NativeListEntry
                        key={index}
                        data-native-value-list-entry={index}
                        index={index}
                        count={rows.length}
                        onMove={to => act(() => commit({kind: 'move', index, to}))}
                        onDuplicate={() => act(() => commit({kind: 'duplicate', index}))}
                        onRemove={() => act(() => commit({kind: 'remove', index}))}
                    >
                        {item.kind === 'object' ? (
                            members.map(member => (
                                <NativeListField
                                    key={member.name}
                                    field={member}
                                    name={labelOf(item.type, member.name)}
                                    value={isRecord(row) ? (row as Record<string, JsonValue>)[member.name] : undefined}
                                    names={names}
                                    view={view}
                                    data={data}
                                    write={next => commit({kind: 'member', index, member: member.name, value: next})}
                                />
                            ))
                        ) : (
                            <NativeListField
                                field={item}
                                name={title}
                                value={row}
                                names={names}
                                view={view}
                                data={data}
                                write={next => commit({kind: 'member', index, value: next})}
                            />
                        )}
                    </NativeListEntry>
                ))}
            </div>
        </section>
    );
}
