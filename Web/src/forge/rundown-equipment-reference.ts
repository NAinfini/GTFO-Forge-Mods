// Rundown equipment reference contract. A Rundown persists the reference only; the state comes from the
// author's own workshop document at the time of use. A community weapon is copied into the workshop first.
export type RundownEquipmentReference = {kind: 'workshop'; documentKey: string; /** Display-only snapshot; never an identity. */ displayName?: string};
/** A published Rundown or level carries its equipment. Importing copies these into the importer's workshop. */
export interface CarriedEquipment {
    documentKey: string;
    state: unknown;
}
import {equipmentProjectSchema, type EquipmentProject} from './equipment/workshop-data.ts';
import {equipmentNameSchema} from './equipment/equipment-authoring.ts';
import {t} from '../shared/i18n/i18n.ts';
import type {MapRundown} from './map/map-document.ts';
import {isRecord} from './json.ts';
type RundownEquipmentSource = 'native' | 'mod' | 'user';
export interface RundownEquipmentPackIdentity {
    team: string;
    name: string;
    entry: string;
    version: string;
    displayName: string;
}
export interface WorkshopEquipmentItem {
    reference: RundownEquipmentReference;
    source: RundownEquipmentSource;
    name: string;
    state: unknown | null;
    error?: string;
    packageIdentity?: RundownEquipmentPackIdentity;
}
export interface ResolvedRundownEquipment {
    reference: RundownEquipmentReference;
    state: EquipmentProject;
    packageIdentity?: RundownEquipmentPackIdentity;
}

const maxDocumentKey = 1024,
    maxResourceId = 512;
const workshopKeys: readonly string[] = ['kind', 'documentKey'];
// C0/C1 controls, DEL and unpaired surrogates never survive as persisted text.
const rawText = (value: unknown, max: number): value is string =>
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    !/[\u0000-\u001f\u007f-\u009f]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);
// Persisted identities are written as given; surrounding whitespace is a different string.
const exactText = (value: unknown, max: number): value is string => rawText(value, max) && value.trim() === value;
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]) => {
    const own = Object.keys(value);
    return own.length === keys.length && keys.every(key => Object.hasOwn(value, key));
};

// The workshop document key is the DocumentStore's canonical JSON [owner,id] key, so a key this
// contract accepts is exactly the key the store already owns. The re-serialized pair has to be
// byte-identical: that rejects escapes, key order, padding, extra elements and lost surrogates.
function validDocumentKey(value: unknown): value is string {
    if (!exactText(value, maxDocumentKey)) return false;
    let pair: unknown;
    try {
        pair = JSON.parse(value);
    } catch {
        return false;
    }
    return (
        Array.isArray(pair) &&
        pair.length === 2 &&
        (pair[0] === null || rawText(pair[0], maxResourceId)) &&
        exactText(pair[1], maxResourceId) &&
        JSON.stringify(pair) === value
    );
}
function validReference(value: unknown): value is RundownEquipmentReference {
    if (!isRecord(value) || value.kind !== 'workshop') return false;
    if (
        !exactKeys(value, Object.hasOwn(value, 'displayName') ? [...workshopKeys, 'displayName'] : workshopKeys) ||
        (Object.hasOwn(value, 'displayName') && !equipmentNameSchema.safeParse(value.displayName).success)
    )
        return false;
    return validDocumentKey(value.documentKey);
}
function referenceKey(reference: RundownEquipmentReference): string {
    return JSON.stringify(['workshop', reference.documentKey]);
}
// Throws for anything that is not a reference, so callers that only hold an untyped value cannot
// build a lookup with an unchecked key.
function requiredKey(value: unknown): string {
    if (!validReference(value)) throw Error('Invalid rundown equipment reference');
    return referenceKey(value);
}
function referenceLabel(reference: unknown): string {
    if (!validReference(reference)) return 'invalid reference';
    return `workshop ${reference.documentKey}`;
}
// UI and lookup key: derived on demand, never persisted in a Rundown document. The reference is
// validated first, so an unchecked value can never produce a key that silently mismatches a lookup.
export function equipmentReferenceKey(reference: unknown): string {
    return requiredKey(reference);
}

/** Copy a verified display name without changing the reference or block identity. */
export function namedEquipmentReference(reference: RundownEquipmentReference, name: string): RundownEquipmentReference {
    requiredKey(reference);
    return {...structuredClone(reference), displayName: equipmentNameSchema.parse(name)};
}

/** The record id of a canonical local workshop document key; a remote owner's or a malformed key has none. */
export function localWorkshopDocumentId(documentKey: string): string | undefined {
    if (!validDocumentKey(documentKey)) return undefined;
    const pair = JSON.parse(documentKey) as [string | null, string];
    return pair[0] === null ? pair[1] : undefined;
}

export type RundownEquipmentIssueCode = 'unavailable' | 'invalid-state' | 'ambiguous';
/** Plain data so the export UI can carry the problem across a worker boundary without parsing an English error. */
export interface RundownEquipmentIssue {
    code: RundownEquipmentIssueCode;
    reference: RundownEquipmentReference;
    displayName?: string;
    /** Technical identity and original failure, shown only in a separate diagnostics disclosure. */
    diagnostic: string;
}
interface RundownEquipmentIssueContext {
    rundownName?: string;
    uses?: readonly string[];
}
export function formatRundownEquipmentIssue(issue: RundownEquipmentIssue, context: RundownEquipmentIssueContext = {}) {
    const name = issue.displayName ?? t('mapExport.equipmentIssue.unknown');
    const uses = context.uses ?? [];
    const where = [context.rundownName, ...uses].filter(Boolean).join(' · ');
    return {
        name,
        message: t('mapExport.equipmentIssue.' + issue.code, {name}),
        where,
        action: t('mapExport.equipmentIssue.reselect'),
        diagnostic: issue.diagnostic
    };
}
export class RundownEquipmentReferenceError extends Error {
    readonly issue: RundownEquipmentIssue;
    constructor(issue: RundownEquipmentIssue) {
        const formatted = formatRundownEquipmentIssue(issue);
        super(formatted.message + ' ' + formatted.action);
        this.name = 'RundownEquipmentReferenceError';
        this.issue = structuredClone(issue);
    }
}
export function rundownEquipmentIssue(value: unknown): RundownEquipmentIssue | null {
    if (!isRecord(value) || !isRecord(value.issue)) return null;
    const issue = value.issue;
    if (
        !['unavailable', 'invalid-state', 'ambiguous'].includes(String(issue.code)) ||
        !validReference(issue.reference) ||
        typeof issue.diagnostic !== 'string' ||
        (issue.displayName !== undefined && !equipmentNameSchema.safeParse(issue.displayName).success)
    )
        return null;
    return {
        code: issue.code as RundownEquipmentIssueCode,
        reference: structuredClone(issue.reference),
        ...(typeof issue.displayName === 'string' ? {displayName: issue.displayName} : {}),
        diagnostic: issue.diagnostic
    };
}
function referenceFailure(
    code: RundownEquipmentIssueCode,
    reference: RundownEquipmentReference,
    diagnostic: string,
    item?: WorkshopEquipmentItem
): RundownEquipmentReferenceError {
    const candidate = item?.name ?? reference.displayName;
    const displayName = equipmentNameSchema.safeParse(candidate).success ? candidate : reference.displayName;
    return new RundownEquipmentReferenceError({
        code,
        reference: structuredClone(reference),
        ...(displayName ? {displayName} : {}),
        diagnostic: referenceLabel(reference) + '; ' + diagnostic
    });
}

export function validateWeaponReferences(value: unknown): asserts value is RundownEquipmentReference[] {
    if (!Array.isArray(value)) throw Error('Invalid rundown weapon references');
    const keys = new Set<string>();
    for (const entry of value) {
        if (!validReference(entry)) throw Error('Invalid rundown weapon reference');
        const key = referenceKey(entry);
        if (keys.has(key)) throw Error(`Duplicate rundown weapon reference: ${referenceLabel(entry)}`);
        keys.add(key);
    }
}

/** The shape of a published work's carried equipment. */
export function validateCarriedEquipment(value: unknown): asserts value is CarriedEquipment[] {
    if (!Array.isArray(value)) throw Error('Invalid carried equipment');
    const keys = new Set<string>();
    for (const row of value) {
        if (
            !isRecord(row) ||
            !exactKeys(row, ['documentKey', 'state']) ||
            !validDocumentKey(row.documentKey) ||
            keys.has(row.documentKey) ||
            !equipmentProjectSchema.safeParse(row.state).success
        )
            throw Error('Invalid carried equipment');
        keys.add(row.documentKey);
    }
}

// Resolve at the time of use. Rundown documents never own workshop weapon data, so an unresolved
// reference always fails closed instead of falling back to another document.
export function resolveRundownEquipment(rundown: Pick<MapRundown, 'weapons'>, items: readonly WorkshopEquipmentItem[]): EquipmentProject[] {
    return resolveRundownEquipmentSources(rundown, items).map(row => row.state);
}

/** Keep source and saved package identity beside the state across worker and compiler boundaries. */
export function resolveRundownEquipmentSources(rundown: Pick<MapRundown, 'weapons'>, items: readonly WorkshopEquipmentItem[]): ResolvedRundownEquipment[] {
    const references = rundown?.weapons ?? [];
    validateWeaponReferences(references);
    if (!Array.isArray(items)) throw Error('Invalid rundown equipment items');
    const requested = new Set(references.map(referenceKey));
    const available = new Map<string, {item: WorkshopEquipmentItem}>();
    for (const item of items) {
        // A broken unrelated candidate cannot poison this export. Only a valid item whose exact
        // reference was selected participates in resolution.
        if (!validReference(item.reference)) continue;
        const key = requiredKey(item.reference);
        if (!requested.has(key)) continue;
        const existing = available.get(key);
        if (existing && existing.item !== item) throw referenceFailure('ambiguous', item.reference, 'More than one source supplied the same reference', item);
        available.set(key, {item});
    }
    const seenBlockIds = new Map<string, string>();
    return references.map(reference => {
        const key = requiredKey(reference);
        const found = available.get(key);
        if (!found) {
            throw referenceFailure('unavailable', reference, 'No source supplied this reference');
        }
        const {item} = found;
        // The stored reference is the only identity that may resolve; a supplied item is never consulted
        // through the blockId, the name or the position of another reference.
        if (item.error) throw referenceFailure('unavailable', reference, item.error, item);
        if (item.state === null || item.state === undefined) throw referenceFailure('unavailable', reference, 'The source supplied no state', item);
        const parsed = equipmentProjectSchema.safeParse(item.state);
        if (!parsed.success) {
            const issue = parsed.error.issues[0],
                field = issue?.path.join('.') || 'state';
            throw referenceFailure('invalid-state', reference, field + ': ' + (issue?.message ?? 'unknown field'), item);
        }
        const state = parsed.data;
        if (!Number.isSafeInteger(state.blockId)) throw referenceFailure('invalid-state', reference, 'No safe integer blockId', item);
        const blockKey = ('item' in state ? 'Item:' : 'PlayerOfflineGear:') + state.blockId;
        const sourceLabel = equipmentName(item, reference) + ' (' + referenceLabel(reference) + ')',
            previous = seenBlockIds.get(blockKey);
        if (previous && !('item' in state)) throw Error(`Duplicate weapon ID: ${state.blockId}: ${previous} / ${sourceLabel}`);
        seenBlockIds.set(blockKey, sourceLabel);
        // Each resolved entry is an independent clone: the caller cannot mutate workshop state, and the
        // returned states never share structure with each other.
        try {
            return structuredClone({reference, state, ...(item.packageIdentity ? {packageIdentity: item.packageIdentity} : {})});
        } catch {
            throw referenceFailure('invalid-state', reference, 'The source supplied an uncloneable state', item);
        }
    });
}

function equipmentName(item: WorkshopEquipmentItem, reference: RundownEquipmentReference): string {
    return typeof item.name === 'string' && item.name.trim() ? item.name : referenceLabel(reference);
}

/** 本 Rundown 的装备选择：作品写 `work:<key>`、原版装备写 `official:<id>`。已在的作品保留原引用，新作品用作品库那一行的引用
 *  （读得出的作品带名字快照）。装备页与 `rundown.setLoadout` 共用；作品库里找不到的新作品不加，返回它们的 key。 */
export function setRundownEquipment(
    rundown: Pick<MapRundown, 'weapons' | 'loadout'>,
    chosen: readonly string[],
    works: readonly {key: string; reference: RundownEquipmentReference; name?: string}[]
): string[] {
    const current = new Map((rundown.weapons ?? []).map(reference => [equipmentReferenceKey(reference), reference]));
    const missing: string[] = [];
    rundown.weapons = chosen
        .filter(id => id.startsWith('work:'))
        .flatMap(id => {
            const key = id.slice(5),
                kept = current.get(key);
            if (kept) return [kept];
            const row = works.find(entry => entry.key === key);
            if (!row) {
                missing.push(key);
                return [];
            }
            return [structuredClone(row.name !== undefined ? namedEquipmentReference(row.reference, row.name) : row.reference)];
        });
    rundown.loadout = {...rundown.loadout, officialGear: chosen.filter(id => id.startsWith('official:')).map(id => Number(id.slice(9)))};
    return missing;
}
/** 这一关用上一件自制装备时把它记进本 Rundown 的装备引用（已有就不动）。放置面板与地图命令共用。 */
export function ensureRundownEquipmentReference(rundown: Pick<MapRundown, 'weapons'>, reference: RundownEquipmentReference): void {
    const references = (rundown.weapons ??= []);
    if (!references.some(ref => equipmentReferenceKey(ref) === equipmentReferenceKey(reference))) references.push(structuredClone(reference));
}
