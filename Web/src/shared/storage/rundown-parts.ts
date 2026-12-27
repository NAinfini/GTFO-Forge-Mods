// A saved Rundown is kept as a head row plus its document text in parts (text-parts.ts), so a save writes only
// the parts that changed.
import {isRecord} from '../../forge/json.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';

/** The head row of a Rundown kept in parts: what a list needs to show it, and how many parts hold its text. */
export interface StoredRundownHead {
    id: string;
    name: string;
    updatedAt: number;
    revision: string;
    parts: number;
    /** The text's UTF-8 bytes; heads saved before it was kept have none. */ bytes?: number;
    /** 作品库卡片要的关卡数与社区状态，与正文同一次写入，列表只读头；之前存下的头没有，列表按正文算。 */
    levels?: number;
    community?: MapRundown['community'];
    /** 主菜单位置（「只显示这一份」时没有），作品库「用空位置」要看。 */
    menuSlot?: number;
}

export function storedRundownHead(value: unknown): StoredRundownHead | null {
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        typeof value.name !== 'string' ||
        !value.name.trim() ||
        typeof value.updatedAt !== 'number' ||
        !Number.isFinite(value.updatedAt) ||
        typeof value.revision !== 'string' ||
        !Number.isInteger(value.parts) ||
        (value.parts as number) < 0 ||
        Object.hasOwn(value, 'json')
    )
        return null;
    return {id: value.id, name: value.name, updatedAt: value.updatedAt, revision: value.revision, parts: value.parts as number};
}

/** The part rows of one Rundown from `from` on, keyed `[id, index]`. */
export const rundownPartRange = (id: string, from = 0) => IDBKeyRange.bound([id, from], [id, Infinity]);

export interface PartReads {
    getAll(range: IDBKeyRange): Promise<unknown[]>;
}

/** A stored row as every reader sees it: a head is joined back into the row that holds its text as `json`; any other row
 *  (an older single-row save, a damaged row kept as it is) comes back unchanged. `texts` are the parts, for the next diff. */
export async function joinStoredRow(row: unknown, parts: PartReads): Promise<{row: unknown; texts?: string[]}> {
    const head = storedRundownHead(row);
    if (!head) return {row};
    const texts = await parts.getAll(rundownPartRange(head.id));
    // A head whose parts are missing stays a head: it reads as the damaged row it is.
    if (texts.length !== head.parts || !texts.every((text): text is string => typeof text === 'string')) return {row};
    return {row: {id: head.id, name: head.name, updatedAt: head.updatedAt, revision: head.revision, json: texts.join('')}, texts};
}
