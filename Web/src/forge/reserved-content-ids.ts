import rows from '../../../catalog/forge-release/reserved-content-ids.json' with {type: 'json'};

// Numbers of the built-in packs that ship with the release or the test profiles (V1 levels), as
// stable id → [native type, number]. The site registers them as built-in at start, so no community work is issued the
// same number in the same table. Tools/builtin-content-ids.ts adds a row the first time a built-in export needs an id.
// Rows are never removed: a retired pack (the old test map, NAinfini-Forge_TestMap) keeps its rows, so its numbers and
// namespace are never issued again.
export const reservedContentIds = rows as unknown as Readonly<Record<string, readonly [type: string, number: number]>>;
