/** 通用原版列表的纯编辑规则：新一项的初值，以及增、删、复制、移动、改成员各自产生的新列表。 */
import type {JsonValue} from '../../../forge/contracts.ts';
import {isRecord} from '../../../forge/json.ts';
import {copyNativeAuthoredValue} from '../../../forge/map/map-native-codec.ts';
import {nativeClassFieldsOf, nativeDefaultFor, type NativeSchemaField} from '../../../forge/map/native-schema.ts';
import {t} from '../../../shared/i18n/i18n.ts';
/** 新一项的初值：结构体取每个成员的原生默认值，缺默认值的数值/开关/文字取零值。 */
export function newNativeListItem(item: NativeSchemaField): JsonValue {
    if (item.kind === 'object') {
        const entry: Record<string, JsonValue> = {};
        for (const member of nativeClassFieldsOf(item.type)) {
            const value = nativeDefaultFor(item.type, [member.name]);
            entry[member.name] = (value ??
                (member.kind === 'scalar' && member.type === 'Boolean'
                    ? false
                    : member.kind === 'scalar' && member.type === 'String'
                      ? ''
                      : member.kind === 'list'
                        ? []
                        : 0)) as JsonValue;
        }
        return entry;
    }
    return item.kind === 'scalar' && item.type === 'Boolean' ? false : item.kind === 'scalar' && item.type === 'String' ? '' : 0;
}

export type NativeValueListEdit = {kind: 'add' | 'duplicate' | 'remove' | 'move' | 'member'; index?: number; to?: number; member?: string; value?: JsonValue};
/** 只动被选中的一项，其余项与它们的身份原样保留；复制出来的项取新身份。 */
export function editNativeValueList(item: NativeSchemaField, value: JsonValue | undefined, edit: NativeValueListEdit): JsonValue[] {
    if (value !== undefined && !Array.isArray(value)) throw Error(t('map.changedProject'));
    const rows = structuredClone((value ?? []) as JsonValue[]),
        at = edit.index ?? -1;
    if (edit.kind === 'add') {
        rows.push(newNativeListItem(item));
        return rows;
    }
    if (!Number.isInteger(at) || at < 0 || at >= rows.length) throw Error(t('map.changedProject'));
    if (edit.kind === 'remove') rows.splice(at, 1);
    else if (edit.kind === 'duplicate')
        rows.splice(at + 1, 0, isRecord(rows[at]) ? copyNativeAuthoredValue(rows[at] as Record<string, JsonValue>) : structuredClone(rows[at]));
    else if (edit.kind === 'move') {
        const to = edit.to ?? -1;
        if (!Number.isInteger(to) || to < 0 || to >= rows.length) throw Error(t('map.changedProject'));
        rows.splice(to, 0, rows.splice(at, 1)[0]);
    } else {
        if (item.kind === 'object') {
            if (!isRecord(rows[at]) || !edit.member) throw Error(t('map.changedProject'));
            (rows[at] as Record<string, JsonValue>)[edit.member] = edit.value as JsonValue;
        } else rows[at] = edit.value as JsonValue;
    }
    return rows;
}
