const acronyms = new Map([
    ['id', 'ID'],
    ['led', 'LED'],
    ['lod', 'LOD'],
    ['sfx', 'SFX'],
    ['uv', 'UV']
]);
export const readableName = (value: string) => {
    const words = value
        .replace(/\(Clone\)$/i, '')
        .replace(/(?:_meshligh(?:t)?on)+/gi, '')
        .replace(/(?:_lod\d+)+$/gi, '')
        .replace(/^[a-z]_(?=[a-z])/i, '')
        .replace(/([a-z\d])([A-Z])/g, '$1 $2')
        .replace(/[_./-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ');
    return words
        .map(
            (word, index) =>
                acronyms.get(word.toLocaleLowerCase()) ??
                (/^[a-z]$/i.test(word) || /^\d/.test(word) ? word.toLocaleUpperCase() : index ? word : word[0]?.toLocaleUpperCase() + word.slice(1))
        )
        .join(' ');
};

/** Number duplicate labels without colliding with an existing numbered label. */
export function uniqueModelPartNames(entries: readonly {id: string; name: string}[]): ReadonlyMap<string, string> {
    const totals = new Map<string, number>(),
        ordinals = new Map<string, number>(),
        reserved = new Set(entries.map(entry => entry.name));
    for (const entry of entries) totals.set(entry.name, (totals.get(entry.name) ?? 0) + 1);
    return new Map(
        entries.map(entry => {
            let name = entry.name;
            if (totals.get(name)! > 1) {
                let number = ordinals.get(name) ?? 0;
                while (reserved.has(`${name} ${++number}`)) {}
                ordinals.set(name, number);
                name += ` ${number}`;
                reserved.add(name);
            }
            return [entry.id, name];
        })
    );
}

/** Missing canonical source names are a catalogue error, never a readable-name fallback. */
export function requireNativeSourceName(names: ReadonlyMap<string, string>, id: string): string {
    const name = names.get(id);
    if (!name) throw Error('Missing native source in model library naming catalogue: ' + id);
    return name;
}
