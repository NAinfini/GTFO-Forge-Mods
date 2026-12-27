// A single expedition published as a map project records its source document as `expedition:<id>`.
const prefix = 'expedition:';

export function expeditionSourceId(id: string) {
    return prefix + id;
}

export function expeditionIdFromSource(value: string | null | undefined) {
    return typeof value === 'string' && value.startsWith(prefix) && value.length > prefix.length ? value.slice(prefix.length) : null;
}
