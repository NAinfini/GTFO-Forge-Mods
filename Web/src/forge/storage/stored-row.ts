import {isRecord, isFiniteNumber} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';

// 设备上一行作品记录的外壳（id、名字、保存时间……）对不对，以及不对时具体是哪一项。作品库的列表按行读：外壳不对的
// 那一行带着这句原因留在列表里、照样能按 id 删除，不连累别的作品，也不被说成笼统的「损坏」。

/** 这一行的外壳哪里不对；原因已写成当前语言。 */
export class StoredRowError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'StoredRowError';
    }
}

type FieldKind = 'string' | 'number';
type RowField = 'id' | 'name' | 'updatedAt' | 'revision' | 'json' | 'data';

/** 外壳符合要求返回 null，否则返回具体哪一项缺失或无效。`fields` 是必须有的项及其类型。 */
export function storedRowProblem(value: unknown, fields: Partial<Record<RowField, FieldKind>>): string | null {
    if (!isRecord(value)) return t('site.worksRowNotRecord');
    for (const [key, kind] of Object.entries(fields) as [RowField, FieldKind][]) {
        const item = value[key],
            field = () => t(('site.worksRowField.' + key) as 'site.worksRowField.id');
        if (item === undefined) return t('site.worksRowMissing', {field: field()});
        if (typeof item !== kind || (kind === 'number' && !Number.isFinite(item)) || (key === 'id' && !(item as string).trim()))
            return t('site.worksRowInvalid', {field: field()});
    }
    return null;
}

/** 列表里留给外壳不对的那一行用的元数据：能读出的项照用，读不出的退到 id、0。 */
export function storedRowHead(value: unknown, id: string): {id: string; name: string; updatedAt: number} {
    const row = isRecord(value) ? value : {};
    return {
        id,
        name: typeof row.name === 'string' && row.name.trim() ? row.name : id,
        updatedAt: isFiniteNumber(row.updatedAt) ? row.updatedAt : 0
    };
}
