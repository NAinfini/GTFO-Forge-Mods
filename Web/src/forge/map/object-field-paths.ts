import {nativeClassFieldsOf, nativeFieldsOf, type NativeSchemaField} from './native-schema.ts';
import type {PublishedMapField as ObjectField} from './map-field-projection.ts';
import {mapRoomControls} from './map-fields.ts';

/** 对象上的一个原版字段：在对象里的路径、它在哪个结构里声明、它自己的 schema 描述。 */
export interface ObjectSchemaRow {
    path: string[];
    declaringType: string;
    field: NativeSchemaField;
}

/** 一个原版对象（区域、终端……）的全部字段，按游戏自己的顺序；嵌套的对象字段展开成子路径，列表不展开
 *  （列表的每一项属于专门的编辑器）。原件查看可以读全表；玩家的编辑入口另按可见投影筛选。 */
export function objectSchemaRows(rootType: string, maxDepth = 3): ObjectSchemaRow[] {
    const rows: ObjectSchemaRow[] = [];
    const visit = (type: string, prefix: string[], seen: ReadonlySet<string>, nested = false) => {
        for (const field of nested ? nativeClassFieldsOf(type) : nativeFieldsOf(type)) {
            const path = [...prefix, field.name];
            if (field.kind === 'object' && prefix.length + 1 < maxDepth && !seen.has(field.type) && nativeClassFieldsOf(field.type).length) {
                visit(field.type, path, new Set([...seen, field.type]), true);
                continue;
            }
            rows.push({path, declaringType: type, field});
        }
    };
    visit(rootType, [], new Set([rootType]));
    return rows;
}

/** 字段表给玩家看的名字、说明与层级：先按对象上的完整路径找（区域字段记在 `LevelLayout` + `Zones.<路径>` 下），
 *  再按声明它的结构与字段名找。字段表没有这一行时返回 undefined，不据此自动开放编辑。 */
export function objectFieldLookup(fields: readonly ObjectField[], rootType: string): (row: ObjectSchemaRow) => ObjectField | undefined {
    const byKey = new Map<string, ObjectField>();
    for (const field of fields) {
        if (field.host !== 'map' || field.block.startsWith('forge.')) continue;
        byKey.set(`${field.block}:${field.path}`, field);
        if (field.block === 'LevelLayout' && field.path.startsWith('Zones.')) byKey.set(`ExpeditionZoneData:${field.path.slice(6)}`, field);
    }
    return row => byKey.get(`${rootType}:${row.path.join('.')}`) ?? byKey.get(`${row.declaringType}:${row.field.name}`);
}

let projectedControls: ReadonlySet<string> | undefined;
/** 只接收已投影的控件；未投影的原生字段保留在原件里，不生成 schema 控件。 */
export function objectFieldControl(rootType: string, row: ObjectSchemaRow, field: ObjectField | undefined): string | null {
    const key = field ? 'native.' + field.id : `schema.${rootType}.${row.path.join('.')}`;
    projectedControls ??= new Set(mapRoomControls().map(control => control.key));
    return projectedControls.has(key) ? key : null;
}

/** 按路径读值；中途不是对象就是没有。 */
export function readPath(value: unknown, path: readonly string[]): unknown {
    let current = value;
    for (const key of path) {
        if (current === null || typeof current !== 'object' || Array.isArray(current)) return undefined;
        current = (current as Record<string, unknown>)[key];
    }
    return current;
}
/** 按路径写值，缺的中间对象补上。 */
export function writePath(value: Record<string, unknown>, path: readonly string[], next: unknown): void {
    let current: Record<string, unknown> = value;
    for (const key of path.slice(0, -1)) {
        const child = current[key];
        if (child === null || typeof child !== 'object' || Array.isArray(child)) current[key] = {};
        current = current[key] as Record<string, unknown>;
    }
    current[path.at(-1)!] = next;
}
