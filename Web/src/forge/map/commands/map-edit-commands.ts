import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {MapCommand} from './map-command-context.ts';
import {isRecord} from '../../json.ts';

/** How the editor's panels write: a panel hands back the changed work, `workEdits` turns the difference into path edits, and `rundown.edit`
 *  applies them on the command draft, so a panel's write is a registry command like any other (validated and committed by the same host, one undo step).
 *  A path starts at the Rundown (`expeditions/<level id>/project/...` for a level); in an array, a string picks the item with that id, a number the index. */
export type EditPath = readonly (string | number)[];
export type WorkEdit = {op: 'set'; path: EditPath; value: unknown} | {op: 'insert'; path: EditPath; value: unknown} | {op: 'remove'; path: EditPath};

type Node = Record<string, unknown> | unknown[];
const idOf = (value: unknown) => (isRecord(value) && typeof value.id === 'string' ? value.id : null);
/** The ids of an array whose every item has its own id, or null. */
function ids(rows: readonly unknown[]): string[] | null {
    const list = rows.map(idOf);
    return list.every(id => id !== null) && new Set(list).size === list.length ? (list as string[]) : null;
}

/** The edits that take `before` to `after`. Unchanged branches are the same objects (immer keeps them), so only changed branches are walked.
 *  Arrays of items with ids are edited item by item while the kept items stay in order; any other changed array is set whole. */
export function workEdits(before: unknown, after: unknown, path: EditPath = []): WorkEdit[] {
    if (before === after) return [];
    if (Array.isArray(before) && Array.isArray(after)) {
        const old = ids(before),
            next = ids(after);
        if (old && next) {
            const kept = new Set(next),
                known = new Map(old.map((id, index) => [id, before[index]]));
            const order = (list: string[], other: {has(id: string): boolean}) => list.filter(id => other.has(id)).join('\u0000');
            if (order(old, kept) === order(next, known)) {
                const edits: WorkEdit[] = old.filter(id => !kept.has(id)).map(id => ({op: 'remove', path: [...path, id]}));
                after.forEach((row, index) => {
                    const id = next[index]!;
                    edits.push(
                        ...(known.has(id) ? workEdits(known.get(id), row, [...path, id]) : [{op: 'insert' as const, path: [...path, index], value: row}])
                    );
                });
                return edits;
            }
        } else if (!old && !next && before.length === after.length) return after.flatMap((row, index) => workEdits(before[index], row, [...path, index]));
        return [{op: 'set', path, value: after}];
    }
    if (isRecord(before) && isRecord(after)) {
        const edits: WorkEdit[] = [],
            has = (row: Record<string, unknown>, key: string) => Object.hasOwn(row, key) && row[key] !== undefined;
        // A key set to undefined is gone: the stored document has no undefined values.
        for (const key of Object.keys(before)) if (has(before, key) && !has(after, key)) edits.push({op: 'remove', path: [...path, key]});
        for (const [key, value] of Object.entries(after))
            if (value !== undefined)
                edits.push(...(has(before, key) ? workEdits(before[key], value, [...path, key]) : [{op: 'set' as const, path: [...path, key], value}]));
        return edits;
    }
    if (!path.length) throw Error('The work must stay an object');
    return [{op: 'set', path, value: after}];
}

const bad = (index: number, message: string) => new CommandFailure('BAD_ARGS', message, 'edits[' + index + ']');
const missing = (index: number, path: EditPath) => new CommandFailure('NOT_FOUND', 'Nothing at ' + path.join('/'), 'edits[' + index + '].path');
/** Where a segment points in `node`: an array item by id or index, or an object key. -1 / undefined when it is not there. */
function slot(node: Node, segment: string | number): number | string | undefined {
    if (Array.isArray(node)) {
        const at = typeof segment === 'number' ? segment : node.findIndex(row => idOf(row) === segment);
        return at >= 0 && at < node.length ? at : undefined;
    }
    return typeof segment === 'string' && Object.hasOwn(node, segment) ? segment : undefined;
}
function child(node: unknown, segment: string | number): unknown {
    if (!node || typeof node !== 'object') return undefined;
    const at = slot(node as Node, segment);
    return at === undefined ? undefined : (node as Record<string | number, unknown>)[at];
}

/** Applies the edits in order to the rundown of a command draft. */
export function applyWorkEdits(root: Record<string, unknown>, edits: unknown): void {
    if (!Array.isArray(edits)) throw new CommandFailure('BAD_ARGS', 'edits must be an array', 'edits');
    edits.forEach((edit: unknown, index) => {
        if (
            !isRecord(edit) ||
            !Array.isArray(edit.path) ||
            !edit.path.length ||
            !edit.path.every(part => typeof part === 'string' || (Number.isInteger(part) && (part as number) >= 0))
        )
            throw bad(index, 'Each edit is {op, path: [key or id or index, ...], value}');
        const path = edit.path as EditPath,
            last = path.at(-1)!;
        let parent: unknown = root;
        for (const segment of path.slice(0, -1)) {
            parent = child(parent, segment);
            if (!parent || typeof parent !== 'object') throw missing(index, path);
        }
        const node = parent as Node;
        if (edit.op === 'set') {
            if (!('value' in edit) || edit.value === undefined) throw bad(index, 'set needs a value');
            const at = Array.isArray(node) ? slot(node, last) : typeof last === 'string' ? last : undefined;
            if (at === undefined) throw missing(index, path);
            (node as Record<string | number, unknown>)[at] = edit.value;
        } else if (edit.op === 'insert') {
            if (!Array.isArray(node) || typeof last !== 'number' || last > node.length)
                throw bad(index, 'insert takes an index in an array, at most its length');
            if (edit.value === undefined) throw bad(index, 'insert needs a value');
            node.splice(last, 0, edit.value);
        } else if (edit.op === 'remove') {
            const at = slot(node, last);
            if (at === undefined) throw missing(index, path);
            if (Array.isArray(node)) node.splice(at as number, 1);
            else delete (node as Record<string, unknown>)[at];
        } else throw bad(index, 'op is set, insert or remove');
    });
}

export const editCommands: readonly MapCommand[] = [
    {
        id: 'rundown.edit',
        workshop: 'map',
        summary:
            'Change the work by path, as the editor panels do: set, insert or remove values. A path starts at the rundown (expeditions/<level id>/project/... for a level, as forge.read shows it); in an array a string picks the item with that id, a number the index. The work is checked as a whole when the batch commits.',
        params: z.strictObject({edits: z.unknown().nonoptional().describe('[{op:"set"|"insert"|"remove", path:[...], value}] in order')}),
        example: {edits: [{op: 'set', path: ['description'], value: 'Two levels under the lab'}]},
        run: (draft, args: {edits: unknown}) => {
            applyWorkEdits(draft.rundown as unknown as Record<string, unknown>, args.edits);
            return null;
        }
    }
];
