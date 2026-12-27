import {ID} from './map-project-base.ts';
import {type MapIssue, issue} from './map-issues.ts';
import {isRecord} from '../json.ts';

export function fields(value: unknown, allowed: readonly string[], path: string | undefined, errors: MapIssue[]): value is Record<string, unknown> {
    if (!isRecord(value)) {
        errors.push(issue('object', path));
        return false;
    }
    for (const field of Object.keys(value)) if (!allowed.includes(field)) errors.push(issue('unknown_field', path ? `${path}.${field}` : field, {field}));
    return true;
}

export function validText(
    value: unknown,
    field: string,
    path: string | undefined,
    errors: MapIssue[],
    {id = false, empty = false, max = Number.POSITIVE_INFINITY}: {id?: boolean; empty?: boolean; max?: number} = {}
): value is string {
    const valid =
        typeof value === 'string' &&
        (empty || value.trim().length > 0) &&
        value.length <= (id ? 64 : max) &&
        !/[\u0000-\u001f\u007f]/.test(value) &&
        (!id || ID.test(value));
    if (!valid) errors.push(issue(id ? 'id' : 'text', path, {field}));
    return valid;
}

export function vector(
    value: unknown,
    field: string,
    path: string | undefined,
    errors: MapIssue[],
    constraint: '' | 'positive' | 'nonzero' = ''
): value is number[] {
    if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
        errors.push(issue('vector', path, {field}));
        return false;
    }
    if (constraint === 'positive' && !value.every(number => number > 0)) errors.push(issue('size', path));
    if (constraint === 'nonzero' && value.some(number => number === 0)) errors.push(issue('scale', path));
    return true;
}

export function array(value: unknown, field: string, path: string | undefined, errors: MapIssue[]): value is unknown[] {
    if (Array.isArray(value)) return true;
    errors.push(issue('array', path, {field}));
    return false;
}

export function validateTags(value: unknown, field: string, path: string | undefined, errors: MapIssue[], objectIds: string[], roomIds: string[] = []): void {
    if (!array(value, field, path, errors)) return;
    const seen = new Set();
    for (const [index, tag] of value.entries()) {
        if (typeof tag !== 'string' || !tag.trim() || /[\u0000-\u001f\u007f]/.test(tag)) errors.push(issue('tag', `${path}[${index}]`, {}, objectIds, roomIds));
        else if (seen.has(tag)) errors.push(issue('tag_duplicate', `${path}[${index}]`, {tag}, objectIds, roomIds));
        else seen.add(tag);
    }
}

export function uniqueIds(values: readonly unknown[], field: string, errors: MapIssue[]): Set<string> {
    const ids = new Set<string>();
    for (const [index, value] of values.entries()) {
        if (!isRecord(value) || typeof value.id !== 'string' || !validText(value.id, `${field} id`, `${field}[${index}].id`, errors, {id: true})) continue;
        if (ids.has(value.id)) errors.push(issue('duplicate_id', `${field}[${index}].id`, {field, id: value.id}, [value.id]));
        ids.add(value.id);
    }
    return ids;
}

export function uniqueReferences(values: readonly unknown[], field: string, path: string, errors: MapIssue[]): void {
    const seen = new Set<unknown>();
    for (const [index, value] of values.entries()) {
        if (seen.has(value)) errors.push(issue('duplicate_reference', `${path}[${index}]`, {field, id: value}, [String(value)]));
        seen.add(value);
    }
}
