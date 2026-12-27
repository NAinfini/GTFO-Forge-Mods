const numbered = new Set(['take', 'num', 'copy', 'more', 'letter', 'code']);
/** The locale key (inside the `audio` namespace) that words one published label part; `join` has none. */
export function variantPartKey(part: string): string | undefined {
    const [kind, value = ''] = part.split(':');
    if (kind === 'join') return undefined;
    return numbered.has(kind) ? `variant.${kind}` : `variant.${kind}.${value}`;
}
