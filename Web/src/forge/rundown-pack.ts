import {packageLimits, resourceDomains, type GraphResourceKind, type ResourceDomain} from './generated/wire.ts';
import {asFileReader, type PackageFileReader} from './lib/zip-codec.ts';
import {GenerationRefusal, readMapGenerationPlan, mapGenerationPath, type MapGenerationPlan} from './map/map-generation-plan.ts';
import {preloadDataResources} from './lib/data-resource.ts';
import {editorDataResources} from './lib/data-resource-paths.ts';
import {remapGenerationBundle, generationExportFiles} from './map/map-generation-package.ts';
import {generationRefusalIssue, type MapGenerationIssue} from './map/map-generation-checks.ts';
import type {MapProject} from './map/map-types.ts';
import type {MapContentId, MapPackageSettings} from './map/map-document.ts';
import {mtfoTables} from './mtfo.ts';
import {readExtraDependencyLocks, type ExtraDependencyLock} from './extra-dependency-locks.ts';
import {isTextResourceLiteral, type TextLanguage} from './text-resource.ts';
import {rewriteRundownGearJSON} from './rundown-gear-json.ts';
import {getLanguage, t} from '../shared/i18n/i18n.ts';
import {contentIdInRange, contentIdsTable, ensureContentIds, issuedContentId, readIssuedIds, recordContentIds} from './content-ids.ts';
import {
    assertNoCallerContentIdentity,
    contentEntryDataBlockIdentities,
    contentEntryJson,
    contentEntryPath,
    contentPackId,
    DataBlockIdentityError,
    issuedContentEntryId,
    stableContentId,
    validateContentPackResources,
    validateContentPacks,
    validateDataBlockIdentities,
    type DataBlockIdentity,
    type CompiledContentFiles,
    type ContentPlanReference,
    type ContentPackDescription,
    type ContentEntry,
    contentPackBudget,
    nameContentEntryBlocks
} from './content-pack.ts';
import {contentPackVersionPattern, parseStableContentId, assertPackageFormatFields, dependencyNamePattern, packageFormatFields} from './content-identity.ts';
import {nativeBlockName as exportBlockName} from './map/map-native-identity.ts';
import {minBasePackageVersion} from './base-packages.ts';
import {assertForgePlanBudget} from './map/map-forge-plans.ts';
import {furnishingFileExtension, readRoomBuildReferences, roomFileExtension} from './room/room-build-document.ts';
import {EXPEDITION_NATIVE_TYPE, canonicalizeNativeValue, nativeField, nativeRefTarget, nativeBlockName, loadNativeSchema} from './map/native-schema.ts';
import {walkReferences} from './map/map-native-references.ts';
import {type NativeDataBlock, type NativeDataFile, type NativeGameData, type NativeOwnedBlock} from './map/map-native-types.ts';
import type {WorkshopCatalog} from './equipment/workshop-data.ts';
import {forgePlanId} from './graph-document.ts';
import {forgeEnginePlanInputPorts} from './runtime-compiler.ts';
import {forgeEngineManifest} from './runtime-manifest.ts';
import {attachmentKey} from './runtime-schema.ts';
import {runtimeOrder, runtimeFields} from './runtime-fields.ts';
import type {ForgePlanAttachment} from './runtime-contracts.ts';
import {cloneForgeSnapshot, isRecord, jsonEqual} from './json.ts';
import {type JsonValue} from './contracts.ts';
import {
    createForgeEngineResource,
    runtimeResourceFileName,
    verifyForgeEngineResource,
    writeForgeEngineResource,
    type ForgeEngineResource
} from './runtime-resources.ts';
import {mapPluginFolder} from './map/map-plugin-folder.ts';

const oldFolder = mapPluginFolder;
const tablePattern = new RegExp('^' + mapPluginFolder + '/GameData_([A-Za-z0-9]+)DataBlock_bin\\.json$');
// Package-owned runtime JSON is compact before file pins are calculated; source archives keep their original bytes.
const stringify = (value: unknown) => JSON.stringify(value) + '\n';
const token = (type: string, id: number) => `${type}:${id}`;
/** The final number of a temporary native number. Built outside buildRundownPack: the returned closure outlives the build,
 *  and a closure created inside it would keep the whole build scope (its input files and vanilla tables) alive with it. */
function issuedNumbers(authored: ReadonlyMap<string, string>): (type: string, id: number) => number {
    return (type, id) => {
        const stable = authored.get(token(type, id));
        return stable ? issuedContentId(stable, type) : id;
    };
}
function rejectText(reason: string): never {
    throw new Error(t('authoringMessages.englisherrors.packageInvalid'), {cause: new Error(reason)});
}
const exactDependencyPins = (value: unknown): Map<string, string> => {
    if (!Array.isArray(value)) throw Error('content-dependency-missing: package dependencies');
    const pins = new Map<string, string>();
    for (const pin of value) {
        if (typeof pin !== 'string') throw Error('content-dependency-missing: dependency');
        const match = dependencyNamePattern.exec(pin),
            key = match?.[1].toLowerCase();
        if (!key || match![0] !== pin || pins.has(key)) throw Error('content-dependency-conflict: ' + pin);
        pins.set(key, pin);
    }
    return pins;
};
/** Equipment labels do not identify native tables: a tool can be backed by Item or PlayerOfflineGear.
 * Keep the native table and delivered number together for every package consumer. */
export function equipmentNativeIdentity(
    project: {blockId: number; item?: number},
    numberFor?: (type: string, id: number) => number
): {type: 'Item' | 'PlayerOfflineGear'; id: number} {
    const type = 'item' in project ? 'Item' : 'PlayerOfflineGear';
    return {type, id: numberFor ? numberFor(type, project.blockId) : project.blockId};
}
/** A plan resource reference's id as the game block spells it. An item names an `Item` block; a weapon or a tool names a
 * `PlayerOfflineGear` block. An authored work's alias becomes its exported number and a vanilla block keeps its own; any other
 * kind, or a non-numeric id, is not a block number and is left to the resource table. */
function nativeResourceId(kind: GraphResourceKind, id: string, numberFor: (type: string, id: number) => number): string | null {
    if (!/^[1-9][0-9]*$/.test(id)) return null;
    const type = kind === 'item' ? 'Item' : kind === 'weapon' || kind === 'tool' ? 'PlayerOfflineGear' : null;
    return type ? String(numberFor(type, Number(id))) : null;
}
/** An Item component can share its author's number with the gear that owns it. Only a
 * project or content entry identifies the primary host when both native tables match. */
function equipmentAttachmentType(reference: number, nativeTypes: readonly string[], primaryTypes: readonly string[] = []): 'Item' | 'PlayerOfflineGear' {
    const candidates = [...new Set(primaryTypes.length ? primaryTypes : nativeTypes)];
    if (candidates.length > 1) throw Error('equipment-attachment-ambiguous: ' + reference + ' (' + candidates.join(', ') + ')');
    const type = candidates[0];
    if ((type !== 'Item' && type !== 'PlayerOfflineGear') || !nativeTypes.includes(type)) throw Error('equipment-attachment-missing: ' + reference);
    return type;
}
const object = (value: unknown, where: string): Record<string, unknown> => {
    if (!isRecord(value)) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
    return value;
};

/** A local non-Item work compiled through the same content compiler as standalone export. The authoring
 * number only joins the pre-package native fragments to this compiler-owned stable entry. */
export interface RundownOwnedContent {
    authoringId: number;
    entry: ContentEntry;
}
interface RundownPackInput {
    generationProjects?: readonly MapProject[];
    /** `slot`（缺省）替换 `menuSlot` 那一格；`single` 主菜单只出现这一份，不写 `menuSlot`。 */
    menuMode?: MapPackageSettings['menuMode'];
    name: string;
    team: string;
    menuSlot?: number;
    version: string;
    title: string;
    dependencies: string[];
    extraDependencyLocks?: readonly ExtraDependencyLock[];
    defaultTextLanguage?: TextLanguage;
    /** Package files other than native tables. */
    files: Record<string, string>;
    /** The complete native tables after the weapon merge, and the map's own tables before it. Read only: a row this
     *  pack claims is copied before it is rewritten. */
    tables: Readonly<Record<string, NativeDataFile>>;
    mapTables: Readonly<Record<string, NativeDataFile>>;
    ownedDataBlocks: readonly NativeOwnedBlock[];
    vanilla: NativeGameData;
    weaponCatalog?: WorkshopCatalog;
    playerOverrides?: Record<string, number | boolean>;
    /** Original compiler proof, checked against assembled files before any trusted remapping. */
    compiled?: CompiledContentFiles;
    ownedContent?: readonly RundownOwnedContent[];
    /** The selected equipment works: their native table names the primary host of a `gear-block` mount. */
    equipment?: readonly {blockId: number; item?: number}[];
    /** The work document's ledger of map-owned stable ids ({@link MapRundown.contentIds}). */
    contentIds?: Readonly<Record<string, MapContentId>>;
}
export interface RundownPackResult {
    /** The ledger to store back in the work document: the input rows plus every stable id this export used. */
    contentIds: Record<string, MapContentId>;
    generationChecks: {projectId: string; issue: MapGenerationIssue}[];
    files: Record<string, string>;
    folder: string;
    rundownId: string;
    rundownNumber: number;
    numberFor: (type: string, id: number) => number;
}

/** Where a map-owned row came from inside the work: its level, table and compile-time number. */
const contentSourceKey = (row: NativeOwnedBlock) => `${row.type}:${row.expeditionId ?? ''}:${row.sourceId}`;
const contentSourceExpedition = (source: string) => source.split(':')[1] ?? '';
const slotPattern = /^(.+)-([1-9][0-9]*)$/;
/** Give every map-owned row a stable id `<pack>/<table>-<n>`: the one the ledger records for its source, else a stable id
 *  of the same table and the same level whose source is gone from this export (lowest n first), else the next n. A level that is not part of this export (single-level export, export switched off) keeps every id it holds. New sources take ids in
 *  source order, so the assignment never depends on the order the export visits the rows. */
export function assignContentSlots(
    pack: string,
    ledger: Readonly<Record<string, MapContentId>>,
    rows: readonly {key: string; type: string; source: string}[]
): Map<string, string> {
    const own = Object.entries(ledger).flatMap(([id, row]) => {
        // A row with no source only keeps a number for an id the pack carries; it is not a slot to hand out.
        if (!row.source) return [];
        const entry = parseStableContentId(id),
            match = entry?.pack === pack ? slotPattern.exec(entry.entry) : null;
        return match && match[1] === row.type.toLowerCase() ? [{id, type: row.type, source: row.source, n: Number(match[2])}] : [];
    });
    const bySource = new Map(own.map(row => [row.type + '\n' + row.source, row.id])),
        present = new Set(rows.map(row => row.type + '\n' + row.source));
    const result = new Map<string, string>(),
        used = new Set<string>(),
        waiting: (typeof rows)[number][] = [];
    for (const row of rows) {
        const id = bySource.get(row.type + '\n' + row.source);
        if (id && !used.has(id)) {
            result.set(row.key, id);
            used.add(id);
        } else waiting.push(row);
    }
    const next = new Map<string, number>();
    for (const row of own) next.set(row.type, Math.max(next.get(row.type) ?? 0, row.n));
    waiting.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
    for (const row of waiting) {
        const free = own
            .filter(
                slot =>
                    slot.type === row.type &&
                    !used.has(slot.id) &&
                    contentSourceExpedition(slot.source) === contentSourceExpedition(row.source) &&
                    !present.has(slot.type + '\n' + slot.source)
            )
            .sort((a, b) => a.n - b.n)[0];
        let id = free?.id;
        if (!id) {
            const n = (next.get(row.type) ?? 0) + 1;
            next.set(row.type, n);
            id = stableContentId(pack, `${row.type.toLowerCase()}-${n}`);
        }
        result.set(row.key, id);
        used.add(id);
    }
    return result;
}

/** The shipped instructions (the install half of README.md) name the visible title and describe explicit menu positions. */
export function finalizeRundownInstall(install: string, packageName: string, language: string, single = false): string {
    const step = t(
        single ? 'authoringMessages.rundownPack.single_rundown_step' : 'authoringMessages.rundownPack.in_the_rundown_selection_screen_3c2fbb',
        {value1: packageName, value2: packageName},
        language
    );
    const missing = t('authoringMessages.rundownPack.is_missing_in_game_check_946d63', {value1: packageName, value2: packageName}, language);
    const lines = install.split('\n');
    const stepIndex = lines.findIndex(line => line.startsWith('5. '));
    const missingIndex = lines.findIndex(line => line.includes('same Rundown slot') || line.includes('替换同一 Rundown 槽位'));
    if (stepIndex < 0 || missingIndex < 0) throw Error(t('authoringMessages.englisherrors.packageInstructionsChanged'));
    lines[stepIndex] = step;
    lines[missingIndex] = missing;
    const note = t(
        single ? 'authoringMessages.rundownPack.single_rundown_note' : 'authoringMessages.rundownPack.forge_sorts_enabled_rundown_packs_62ce5e',
        {},
        language
    );
    const heading = t('authoringMessages.rundownPack.multiple_rundown_packs_e027e7', {}, language);
    return lines.join('\n').trimEnd() + `\n\n${heading}\n\n${note}\n`;
}

/** Project the shipped declaration into native rows for the package review's existing dependency walker. */
export function materializeRundownPackForReview(
    text: string,
    given: PackageFileReader | Readonly<Record<string, string | Uint8Array>> = {}
): {rundownId: number; blocks: Record<string, NativeDataBlock[]>} {
    const files = asFileReader(given),
        document = object(JSON.parse(text), 'Rundown package');
    if (
        document.format !== 'forge-rundown-pack' ||
        typeof document.package !== 'string' ||
        typeof document.rundown !== 'string' ||
        !Array.isArray(document.blocks) ||
        (document.menuMode === 'single'
            ? document.menuSlot !== undefined
            : (document.menuMode !== undefined && document.menuMode !== 'slot') ||
              !Number.isInteger(document.menuSlot) ||
              Number(document.menuSlot) < 1 ||
              Number(document.menuSlot) > 8)
    )
        throw Error(t('authoringMessages.englisherrors.packageInvalid'));
    const entries = document.blocks.map((value, index) => {
        const row = object(value, `Rundown block ${index}`);
        if (typeof row.id !== 'string' || typeof row.type !== 'string' || !isRecord(row.data) || 'persistentID' in row.data)
            throw Error(t('authoringMessages.englisherrors.packageInvalid'));
        return {id: row.id, type: row.type, data: row.data};
    });
    const ownContentRows: {id: string; type: string; data: Record<string, unknown>}[] = [];
    const read = (path: string) => {
        if (!files.has(path)) throw Error('content-dependency-missing: ' + path);
        return object(JSON.parse(files.text(path)), path);
    };
    const readPack = (path: string): ContentPackDescription => {
        const identity = read(path);
        runtimeFields(identity, ['format', 'package', 'version', 'dependencies', 'plans', 'ids'], 'dependency identity', [
            'extraDependencyLocks',
            ...packageFormatFields
        ]);
        assertPackageFormatFields(identity, 'dependency identity');
        if (
            identity.format !== 'forge-content-pack' ||
            typeof identity.package !== 'string' ||
            typeof identity.version !== 'string' ||
            /[^A-Za-z0-9_-]/.test(identity.package) ||
            !parseStableContentId(identity.package + '/entry') ||
            contentPackVersionPattern.exec(identity.version)?.[0] !== identity.version ||
            !Array.isArray(identity.plans) ||
            path !== `BepInEx/plugins/${identity.package}/forge/content/pack.forge` ||
            !Array.isArray(identity.dependencies) ||
            !identity.dependencies.every(pin => typeof pin === 'string')
        )
            throw Error('content-dependency-invalid: ' + path);
        exactDependencyPins(identity.dependencies);
        const extraDependencyLocks = readExtraDependencyLocks(identity.extraDependencyLocks, identity.package, identity.dependencies as string[]);
        const prefix = `BepInEx/plugins/${identity.package}/forge/content/`,
            contentEntries: ContentEntry[] = [];
        for (const file of files.paths().filter(file => file.startsWith(prefix) && file !== path)) {
            const suffix = file.slice(prefix.length),
                match = /^(weapon|enemy|room|behavior)\/([^/]+)\.forge$/.exec(suffix);
            if (!match) throw Error('content-dependency-invalid: ' + file);
            const entry = read(file);
            runtimeFields(entry, ['format', 'id', 'domain', 'name', 'references', 'content'], 'dependency entry');
            if (
                entry.format !== 'forge-content-entry' ||
                typeof entry.id !== 'string' ||
                typeof entry.name !== 'string' ||
                entry.domain !== match[1] ||
                entry.id !== identity.package + '/' + match[2] ||
                !Array.isArray(entry.references) ||
                !entry.references.every(id => typeof id === 'string') ||
                !isRecord(entry.content)
            )
                throw Error('content-entry-missing: ' + file);
            contentEntries.push(entry as unknown as ContentEntry);
        }
        return {
            package: identity.package,
            version: identity.version,
            dependencies: identity.dependencies as string[],
            extraDependencyLocks,
            entries: contentEntries,
            ids: readIssuedIds(identity.ids)
        };
    };
    const ownIdentityPath = `BepInEx/plugins/${document.package}/forge/content/pack.forge`;
    const ownPackage = files.has(ownIdentityPath) ? readPack(ownIdentityPath) : null;
    if (ownPackage) {
        if (ownPackage.version !== document.version || JSON.stringify(ownPackage.dependencies) !== JSON.stringify(document.dependencies))
            throw Error('content-dependency-invalid: ' + ownIdentityPath);
        for (const entry of ownPackage.entries) {
            const identities = contentEntryDataBlockIdentities(entry),
                rows = entry.content.blocks;
            if (rows === undefined) continue;
            if (!Array.isArray(rows) || rows.length !== identities.length) throw Error('content-entry-missing: ' + entry.id);
            for (const value of rows) {
                if (
                    !isRecord(value) ||
                    typeof value.id !== 'string' ||
                    typeof value.type !== 'string' ||
                    !isRecord(value.fields) ||
                    'persistentID' in value.fields
                )
                    throw Error('content-entry-missing: ' + entry.id);
                ownContentRows.push({id: value.id, type: value.type, data: value.fields});
            }
            if (entry.domain === 'weapon' && identities.find(row => row.id === entry.id)?.type !== 'PlayerOfflineGear')
                throw Error('content-dependency-invalid: owned Item entry');
        }
    }
    exactDependencyPins(document.dependencies);
    const paths = new Set<string>();
    for (const path of files.paths()) {
        const key = path.toLowerCase();
        if (paths.has(key)) throw Error('content-dependency-conflict: ' + path);
        paths.add(key);
    }
    if (ownPackage) {
        const contentRejection = validateContentPacks([ownPackage]).rejections[0];
        if (contentRejection)
            throw Error(
                contentRejection.code +
                    ': ' +
                    contentRejection.entry +
                    (contentRejection.other ? ' / ' + contentRejection.other : '') +
                    ': ' +
                    contentRejection.detail
            );
    }
    const conflicts = validateDataBlockIdentities(
        [...entries, ...ownContentRows].map(row => ({...row, name: typeof row.data.name === 'string' ? row.data.name : row.type}))
    );
    if (conflicts.length) throw new DataBlockIdentityError(conflicts);
    const rundowns = entries.filter(row => row.type === 'Rundown');
    if (
        rundowns.length !== 1 ||
        rundowns[0].id !== document.rundown ||
        entries.some(row => !row.id.startsWith(`${document.package}/`) || row.type === 'Player' || row.type === 'GameSetup')
    )
        throw Error(t('authoringMessages.englisherrors.packageInvalid'));
    // The website issued every number; the package carries exactly one per block, in rundown.forge and in its own pack.forge.
    const declared = readIssuedIds(document.ids),
        issuedNumbers = {...ownPackage?.ids, ...declared};
    if (Object.keys(declared).length !== document.blocks.length) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
    const allRows = [...entries, ...ownContentRows],
        numbers = new Map(
            allRows.map(row => {
                const number = issuedNumbers[row.id];
                if (number === undefined || !contentIdInRange(row.type, number)) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
                return [row.id, number] as const;
            })
        );
    recordContentIds(allRows.map(row => ({id: row.id, type: row.type, number: numbers.get(row.id)!})));
    return {rundownId: numbers.get(document.rundown)!, blocks: resolveNativeRows(document.package, allRows, numbers, ownContentRows)};
}

type OwnedRow = {id: string; type: string; data: Record<string, unknown>};

function resolveNativeRows(pack: string, allRows: OwnedRow[], numbers: Map<string, number>, ownContentRows: OwnedRow[] = []) {
    const types = new Map(allRows.map(row => [row.id, row.type]));
    const contentRows = new Set(ownContentRows);
    const resolve = (value: unknown, type: string, path: (string | number)[] = [], content = false): unknown => {
        if (Array.isArray(value)) return value.map((child, index) => resolve(child, type, [...path, index], content));
        if (!isRecord(value)) return value;
        if ('$ref' in value) {
            const id = content && value.$ref === 'block' ? value.id : value.$ref;
            const target = nativeRefTarget(type, path);
            if (typeof id !== 'string' || !numbers.has(id) || (content ? Object.keys(value).length !== 2 : Object.keys(value).length !== 1))
                throw Error(t('authoringMessages.englisherrors.packageInvalid'));
            if (content && target && types.get(id) !== target) throw Error('content-entry-missing: ' + id);
            if (!content && !id.startsWith(pack + '/')) throw Error('content-entry-missing: ' + id);
            return numbers.get(id);
        }
        return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolve(child, type, [...path, key], content)]));
    };
    const ownItemNumbers = new Set(allRows.filter(row => row.type === 'Item').map(row => numbers.get(row.id)!));
    const resolveGearComponent = (target: string | null, value: unknown): number => {
        if (typeof value === 'number') {
            if (target === 'Item' && value !== 0 && !ownItemNumbers.has(value) && nativeBlockName('Item', value) === null)
                throw Error('content-entry-missing: numeric foreign Item in GearJSON');
            return value;
        }
        if (!target || !isRecord(value) || Object.keys(value).length !== 1 || typeof value.$ref !== 'string')
            throw Error('content-entry-missing: invalid GearJSON reference');
        const id = value.$ref;
        if (!numbers.has(id) || types.get(id) !== target || !id.startsWith(pack + '/')) throw Error('content-entry-missing: ' + id);
        return numbers.get(id)!;
    };
    const blocks: Record<string, NativeDataBlock[]> = {};
    for (const row of allRows) {
        const content = contentRows.has(row),
            data = structuredClone(row.data);
        if (row.type === 'Rundown') {
            for (const tier of ['A', 'B', 'C', 'D', 'E'])
                if (Array.isArray(data['Tier' + tier]))
                    data['Tier' + tier] = (data['Tier' + tier] as unknown[]).map(level => resolve(level, EXPEDITION_NATIVE_TYPE));
        }
        const resolved = row.type === 'Rundown' ? data : (resolve(data, row.type, [], content) as Record<string, unknown>);
        if (row.type === 'Rundown' && isRecord(data.StorytellingData))
            resolved.StorytellingData = resolve(data.StorytellingData, row.type, ['StorytellingData']);
        if (row.type === 'PlayerOfflineGear') {
            if (content) {
                if (!isRecord(resolved.GearJSON)) throw Error('content-entry-missing: invalid GearJSON packet');
                resolved.GearJSON = JSON.stringify(resolved.GearJSON);
            } else rewriteRundownGearJSON(resolved, resolveGearComponent);
        }
        (blocks[row.type] ??= []).push({
            ...resolved,
            name: typeof row.data.name === 'string' ? row.data.name : row.id,
            persistentID: numbers.get(row.id)!
        } as NativeDataBlock);
    }
    return blocks;
}

/** Convert complete native editing tables into one package-owned declaration after the weapon merge. */
export async function buildRundownPack(value: RundownPackInput): Promise<RundownPackResult> {
    const {compiled, tables, mapTables, ...plain} = value;
    const input: RundownPackInput = {...cloneForgeSnapshot(plain), tables, mapTables, ...(compiled ? {compiled: structuredClone(compiled)} : {})};
    await preloadDataResources(editorDataResources);
    assertNoCallerContentIdentity(input.files);
    if (typeof input.version !== 'string' || contentPackVersionPattern.exec(input.version)?.[0] !== input.version)
        throw Error('behavior-content-invalid: Rundown version');
    exactDependencyPins(input.dependencies);
    if (input.menuMode !== undefined && input.menuMode !== 'slot' && input.menuMode !== 'single' && input.menuMode !== 'mtfo')
        throw Error(t('authoringMessages.englisherrors.packageInvalid'));
    if ((input.menuMode ?? 'slot') === 'slot' && (!Number.isInteger(input.menuSlot) || input.menuSlot! < 1 || input.menuSlot! > 8))
        throw Error(t('mapExport.menuSlotRequired'));
    const pack = contentPackId(input.team, input.name),
        folder = `BepInEx/plugins/${pack}`;
    const ownedContent = (input.ownedContent ?? []).map(row => {
        if (
            !Number.isSafeInteger(row.authoringId) ||
            row.authoringId <= 0 ||
            row.entry.domain !== 'weapon' ||
            parseStableContentId(row.entry.id)?.pack !== pack
        )
            throw Error('content-invalid: owned weapon identity');
        const blocks = contentEntryDataBlockIdentities(row.entry),
            primary = blocks.find(block => block.id === row.entry.id);
        if (primary?.type !== 'PlayerOfflineGear') throw Error('content-invalid: Rundown-owned Item must keep its existing ownership path');
        return {...row, blocks, primary};
    });
    if (new Set(ownedContent.map(row => row.authoringId)).size !== ownedContent.length) throw Error('content-invalid: duplicate owned weapon source');
    // The numbers the work document holds: the site answers its own registry, the local issuer (signed out or offline) keeps them.
    const known = Object.fromEntries(Object.entries(input.contentIds ?? {}).map(([id, row]) => [id, row.number]));
    await ensureContentIds(
        ownedContent.flatMap(row => row.blocks),
        known
    );
    for (const row of ownedContent) row.entry = nameContentEntryBlocks(row.entry, input.team);
    const ownedEntries = ownedContent.map(row => row.entry);
    await validateContentPackResources(ownedEntries);
    const extraDependencyLocks = readExtraDependencyLocks(input.extraDependencyLocks ?? [], pack, input.dependencies);

    const finalReferences = new Map<string, ContentPlanReference>();
    const ownContentBlocks = ownedEntries.flatMap(entry => {
        const blocks = contentEntryDataBlockIdentities(entry);
        return blocks.length ? blocks : [{id: entry.id, type: ''}];
    });
    await ensureContentIds(ownContentBlocks, known);
    const rejection = validateContentPacks([
        {package: pack, version: input.version, dependencies: input.dependencies, entries: ownedEntries, ids: contentIdsTable(ownContentBlocks)}
    ]).rejections[0];
    if (rejection) throw Error(rejection.code + ': ' + rejection.entry + (rejection.other ? ' / ' + rejection.other : '') + ': ' + rejection.detail);
    for (const path of Object.keys(input.files))
        if (tablePattern.test(path)) throw Error('behavior-content-conflict: native table given as a file ' + path);
        else if (/\/forge\/content(?:\/|$)/i.test(path) || (/^BepInEx\/plugins\//i.test(path) && !path.startsWith(oldFolder + '/')))
            throw Error('behavior-content-conflict: caller-owned source path ' + path);
    await loadNativeSchema();
    const rundownId = stableContentId(pack, 'rundown');
    const authored = new Map<string, string>(),
        sourceRows = new Map<string, NativeOwnedBlock>();
    const owner = (kind: 'level' | 'equipment') =>
        t(kind === 'level' ? 'authoringMessages.rundownPack.ownerLevel' : 'authoringMessages.rundownPack.ownerEquipment', {title: input.title});
    for (const row of input.ownedDataBlocks) {
        const key = token(row.type, row.id);
        if (authored.has(key)) {
            const blocks = (input.mapTables[row.type]?.Blocks ?? []).filter(block => block.persistentID === row.id);
            const claims = [sourceRows.get(key)!, row].map((source, index) => ({
                id: authored.get(key)!,
                type: row.type,
                name: blocks[index]?.name ?? blocks[0]?.name ?? row.type,
                owner: owner('level'),
                source: {nativeId: source.id, sourceId: source.sourceId, ...(source.expeditionId ? {expeditionId: source.expeditionId} : {})}
            }));
            throw new DataBlockIdentityError(validateDataBlockIdentities(claims));
        }
        if (row.type === 'Rundown') authored.set(key, rundownId);
        sourceRows.set(key, row);
    }
    // The ledger only says which source keeps which stable id; the number always comes from the issuer (ensureContentIds below),
    // and a ledger number that disagrees with it is replaced when the ledger is written back.
    // Map-owned rows keep the stable id the work document recorded for them; a row whose source changed takes a freed
    // stable id of its table before a new one is registered, so edits never consume new site numbers.
    const slots = assignContentSlots(
        pack,
        input.contentIds ?? {},
        [...sourceRows].filter(([, row]) => row.type !== 'Rundown').map(([key, row]) => ({key, type: row.type, source: contentSourceKey(row)}))
    );
    for (const [key, id] of slots) authored.set(key, id);
    if (authored.get(token('Rundown', input.ownedDataBlocks.find(row => row.type === 'Rundown')?.id ?? 0)) !== rundownId)
        throw Error(t('authoringMessages.englisherrors.packageInvalid'));
    const generatedKeys = new Set(authored.keys()),
        contentBlockIds = new Set<string>();
    for (const owner of ownedContent)
        for (const block of owner.blocks) {
            const key = token(block.type, owner.authoringId);
            if (authored.has(key) || contentBlockIds.has(block.id)) throw Error('content-dependency-conflict: ' + block.id);
            authored.set(key, block.id);
            contentBlockIds.add(block.id);
        }

    const vanillaText = input.vanilla.Text,
        textNames = new Map<string, string>(),
        textIds = new Set<number>();
    for (const block of vanillaText?.Blocks ?? []) {
        if (!Number.isInteger(block.persistentID) || block.persistentID < 1 || block.persistentID > 0xffffffff || typeof block.name !== 'string' || !block.name)
            rejectText('text-source-invalid: vanilla Text identity');
        if (textIds.has(block.persistentID)) rejectText('text-id-conflict: vanilla Text ' + block.persistentID);
        if (textNames.has(block.name))
            rejectText('text-name-conflict: ' + block.name + ' / ' + textNames.get(block.name) + ' / vanilla Text ' + block.persistentID);
        textIds.add(block.persistentID);
        textNames.set(block.name, 'vanilla Text ' + block.persistentID);
    }
    // The package carries only the author's own Text rows; the vanilla table stays the game's.
    const vanillaRows = new Map<string, Map<number, NativeDataBlock>>(),
        catalogOriginals = new Map<string, Set<number>>();
    for (const [type, file] of Object.entries(input.vanilla)) if (file) vanillaRows.set(type, new Map(file.Blocks.map(row => [row.persistentID, row])));
    for (const [type, raw] of Object.entries(input.weaponCatalog?.exportBlocks ?? {})) {
        const rows = object(raw, `vanilla ${type}`).Blocks;
        if (!Array.isArray(rows)) continue;
        catalogOriginals.set(type, new Set(rows.flatMap(row => (isRecord(row) && typeof row.persistentID === 'number' ? [row.persistentID] : []))));
        const known = vanillaRows.get(type) ?? new Map<number, NativeDataBlock>();
        for (const row of rows) if (isRecord(row) && typeof row.persistentID === 'number') known.set(row.persistentID, row as NativeDataBlock);
        vanillaRows.set(type, known);
    }
    const mergedTables = new Map<string, NativeDataFile>();
    const ownedEntryNumbers = new Map(ownedEntries.map(entry => [String(issuedContentEntryId(entry)), entry.id]));
    const ownedPlanReferences = (text: string) => {
        const plan = object(JSON.parse(text), 'mounted plan'),
            references: string[] = [];
        for (const attachment of Array.isArray(plan.attachments) ? plan.attachments : []) {
            if (!isRecord(attachment) || attachment.kind !== 'gear-block' || typeof attachment.reference !== 'string') continue;
            const reference = ownedEntryNumbers.get(attachment.reference);
            if (reference) references.push(reference);
        }
        return references;
    };
    const hasContentIdentity = extraDependencyLocks.length > 0 || ownedEntries.length > 0;
    for (const [type, file] of Object.entries(input.tables)) mergedTables.set(type, {...file, Blocks: [...file.Blocks]});
    // Weapon merging starts from its own vanilla table. Restore map-owned rows when Item (or a later
    // shared table) is written by both editors, and reject a same-number disagreement explicitly.
    for (const [type, source] of Object.entries(input.mapTables)) {
        if (!input.ownedDataBlocks.some(row => row.type === type)) continue;
        const merged = mergedTables.get(type);
        if (!merged) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
        for (const owned of input.ownedDataBlocks.filter(row => row.type === type)) {
            const block = source.Blocks.find(row => row.persistentID === owned.id);
            if (!block) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
            const current = merged.Blocks.find(row => row.persistentID === owned.id);
            if (current && !jsonEqual(current, block))
                throw new DataBlockIdentityError(
                    validateDataBlockIdentities([
                        {
                            id: authored.get(token(type, owned.id))!,
                            type,
                            name: current.name ?? type,
                            owner: owner('equipment'),
                            source: {nativeId: owned.id, sourceId: owned.id}
                        },
                        {
                            id: authored.get(token(type, owned.id))!,
                            type,
                            name: block.name ?? type,
                            owner: owner('level'),
                            source: {nativeId: owned.id, sourceId: owned.sourceId, ...(owned.expeditionId ? {expeditionId: owned.expeditionId} : {})}
                        }
                    ])
                );
            if (!current) merged.Blocks.push(block);
        }
    }
    const ownRows: OwnedRow[] = [];
    const origins = new Map<(typeof ownRows)[number], {key: string; generated: boolean}>();
    for (const [type, file] of mergedTables) {
        if (type === 'Player') continue;
        const original = vanillaRows.get(type);
        for (const block of file.Blocks) {
            const key = token(type, block.persistentID);
            let id = authored.get(key);
            if (
                !id &&
                input.weaponCatalog?.exportBlocks[type as keyof typeof input.weaponCatalog.exportBlocks] !== undefined &&
                !jsonEqual(original?.get(block.persistentID), block)
            ) {
                id = stableContentId(pack, `${type.toLowerCase()}-${block.persistentID}`);
                authored.set(key, id);
            }
            if (!id) continue;
            // A claimed row is rewritten in place below: take a JSON copy, as the shipped declaration holds it.
            const {persistentID: removed, ...data} = JSON.parse(JSON.stringify(block)) as NativeDataBlock;
            if (removed !== block.persistentID) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
            const row = {id, type, data};
            ownRows.push(row);
            origins.set(row, {key, generated: generatedKeys.has(key)});
        }
    }
    if (ownRows.filter(row => row.type === 'Rundown').length !== 1) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
    const ownIds = new Set(ownRows.map(row => row.id));
    for (const [, id] of authored) if (!ownIds.has(id)) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
    if (!vanillaText && ownRows.some(row => row.type === 'Text')) rejectText('text-source-missing: complete vanilla Text table is required');
    const vanilla = [...vanillaRows].flatMap(([type, rows]) => [...rows].map(([id, row]) => ({type, id, name: row.name})));
    const named = (rows: typeof ownRows): DataBlockIdentity[] =>
        rows.map(row => {
            const origin = origins.get(row)!,
                source = sourceRows.get(origin.key),
                nativeId = Number(origin.key.slice(origin.key.indexOf(':') + 1));
            return {
                id: row.id,
                type: row.type,
                name: typeof row.data.name === 'string' ? row.data.name : row.type,
                owner: owner(origin.generated ? 'level' : 'equipment'),
                source: {nativeId, sourceId: source?.sourceId ?? nativeId, ...(source?.expeditionId ? {expeditionId: source.expeditionId} : {})}
            };
        });
    // The site issues every number once (wave expansion included), so the rows are unique per native table without any renaming.
    await ensureContentIds(
        ownRows.map(row => ({id: row.id, type: row.type})),
        known
    );
    // Every block is published in the game under its readable name (`nativeBlockName`: `<author ID>_<work name>_<number>`) and found by
    // number. A name the map export wrote ends in the pre-pack number, which follows the package's own; any other row (an equipment
    // table copy) is named here from its own name.
    for (const row of ownRows) {
        if (row.type === 'Rundown') continue;
        const oldNumber = origins.get(row)!.key.slice(row.type.length + 1),
            name = row.data.name,
            suffix = `_${oldNumber}`,
            number = issuedContentId(row.id, row.type);
        row.data.name =
            typeof name === 'string' && name.startsWith(input.team + '_') && name.endsWith(suffix)
                ? name.slice(0, -suffix.length) + `_${number}`
                : exportBlockName(row.type, undefined, name, number, input.team);
    }
    for (const row of ownRows.filter(row => row.type === 'Text')) {
        const name = row.data.name as string;
        if (textNames.has(name)) rejectText('text-name-conflict: ' + name + ' / ' + textNames.get(name));
        textNames.set(name, row.id);
    }
    const contentIds: Record<string, MapContentId> = {...input.contentIds};
    // Every other id the pack carries keeps its number too (source ''), so an offline export numbers it the same next time.
    for (const row of [...ownRows, ...ownContentBlocks])
        contentIds[row.id] = {type: row.type, source: contentIds[row.id]?.source ?? '', number: issuedContentId(row.id, row.type)};
    for (const [key, id] of slots) {
        const row = sourceRows.get(key)!;
        contentIds[id] = {type: row.type, source: contentSourceKey(row), number: issuedContentId(id, row.type)};
    }
    // A repeated semantic source is a real conflict, even when its temporary native numbers differ.
    const byId = new Map<string, typeof ownRows>();
    for (const row of ownRows) {
        const group = byId.get(row.id) ?? [];
        group.push(row);
        byId.set(row.id, group);
    }
    const duplicates = [...byId.values()].filter(rows => rows.length > 1).flat();
    if (duplicates.length) throw new DataBlockIdentityError(validateDataBlockIdentities(named(duplicates), vanilla));
    const refused = validateDataBlockIdentities(named(ownRows), vanilla);
    if (refused.length) throw new DataBlockIdentityError(refused);
    const numberFor = issuedNumbers(authored);
    const refFor = (type: string, id: number) => {
        const stable = authored.get(token(type, id));
        if (!stable) return id;
        // Forge documents and native LocalizedText fields read Text by its final number, so a Text reference
        // is always that number and never a `$ref`.
        return type === 'Text' || contentBlockIds.has(stable) ? issuedContentId(stable, type) : {$ref: stable};
    };
    // Native fields and Forge documents share the same final Text identities.
    const rewriteText = (part: unknown): unknown => {
        if (typeof part === 'string') {
            if (part.startsWith('forge:text:') && !isTextResourceLiteral(part)) throw Error('Invalid text resource reference');
            const match = /^forge:text:([1-9][0-9]*)(@[A-Za-z_]+)$/.exec(part);
            return match ? 'forge:text:' + numberFor('Text', Number(match[1])) + match[2] : part;
        }
        if (Array.isArray(part)) for (let index = 0; index < part.length; index++) part[index] = rewriteText(part[index]);
        else if (isRecord(part)) for (const [key, child] of Object.entries(part)) part[key] = rewriteText(child);
        return part;
    };
    /** `<tier>:<index>` of a level whose name has several languages → the final number of its Text block. */
    const levelNames: Record<string, number> = {};
    const replaceNative = (value: Record<string, unknown>, type: string) => {
        if (type !== 'Text') rewriteText(value);
        const visit = (target: string, id: number, parent: Record<string, unknown> | unknown[], key: string | number) => {
            (parent as Record<string | number, unknown>)[key] = refFor(target, id);
        };
        if (type === 'Rundown') {
            for (const tier of ['A', 'B', 'C', 'D', 'E'])
                for (const level of Array.isArray(value[`Tier${tier}`]) ? (value[`Tier${tier}`] as unknown[]) : [])
                    if (isRecord(level)) walkReferences(level as JsonValue, 'Rundown', visit);
        } else walkReferences(value as JsonValue, type, visit);
        // walkReferences intentionally skips inactive native fields. They still carry owned IDs in
        // the delivered declaration, so convert those typed references too.
        // A native LocalizedText field reads a number as a Text block id and any string as inline display
        // text, so an authored `forge:text:<id>@<Language>` literal becomes the final Text block number here.
        // rewriteText has already renumbered the literal, so the number is final and is not mapped again.
        // A plain native String field (a password hint) cannot hold a block number, so it takes the author's
        // primary-language column of that block as its display text.
        const textBlockId = (schemaType: string, at: (string | number)[], child: unknown): number | string | null => {
            const match = isTextResourceLiteral(child) ? /^forge:text:([0-9]+)@([A-Za-z_]+)/.exec(child) : null;
            if (!match) return null;
            const number = Number(match[1]);
            if (nativeRefTarget(schemaType, at) === 'Text') return number;
            const field = nativeField(schemaType, at),
                plain = field?.kind === 'list' ? field.item : field;
            if (plain?.kind !== 'scalar' || plain.type !== 'String') return null;
            const row = ownRows.find(candidate => candidate.type === 'Text' && issuedContentId(candidate.id, 'Text') === number),
                column = row?.data[match[2]];
            const text = match[2] === 'English' ? column : isRecord(column) ? column.Translation : undefined;
            if (typeof text !== 'string')
                throw Error('text-reference-unresolved: ' + schemaType + '/' + at.join('/') + ' has no ' + match[2] + ' text in Text ' + number);
            return text;
        };
        const scan = (part: unknown, schemaType: string, path: (string | number)[] = []): void => {
            if (Array.isArray(part)) {
                part.forEach((child, index) => {
                    const at = [...path, index],
                        target = nativeRefTarget(schemaType, at),
                        literal = textBlockId(schemaType, at, child);
                    if (literal !== null) part[index] = literal;
                    else if (target && typeof child === 'number' && child !== 0) part[index] = refFor(target, child);
                    else if (Array.isArray(child) || (isRecord(child) && !('$ref' in child))) scan(child, schemaType, at);
                });
                return;
            }
            if (!isRecord(part)) return;
            for (const [key, child] of Object.entries(part)) {
                const at = [...path, key],
                    target = nativeRefTarget(schemaType, at),
                    literal = textBlockId(schemaType, at, child);
                if (literal !== null) part[key] = literal;
                else if (target && typeof child === 'number' && child !== 0) part[key] = refFor(target, child);
                else if (Array.isArray(child) || (isRecord(child) && !('$ref' in child))) scan(child, schemaType, at);
            }
        };
        if (type === 'Rundown') {
            for (const tier of ['A', 'B', 'C', 'D', 'E'])
                for (const [index, level] of (Array.isArray(value[`Tier${tier}`]) ? (value[`Tier${tier}`] as unknown[]) : []).entries())
                    if (isRecord(level)) {
                        // The level name ships as its primary-language text; the Text block it came from is listed apart.
                        const name = isRecord(level.Descriptive) ? level.Descriptive.PublicName : undefined;
                        if (isTextResourceLiteral(name)) levelNames[`${tier}:${index}`] = Number(/^forge:text:([0-9]+)@/.exec(name)![1]);
                        scan(level, EXPEDITION_NATIVE_TYPE);
                    }
            if (isRecord(value.StorytellingData)) scan(value.StorytellingData, type, ['StorytellingData']);
        } else scan(value, type);
        if (type === 'PlayerOfflineGear')
            rewriteRundownGearJSON(value, (target, component) => {
                // Authoring IDs may exceed UInt16 before remapping, but a caller cannot supply its own stable-ref proof.
                if (typeof component !== 'number' || !Number.isSafeInteger(component) || component < 0 || component > 0xffffffff)
                    throw Error('content-entry-missing: invalid authored GearJSON component');
                const reference = target ? refFor(target, component) : component;
                if (
                    target === 'Item' &&
                    typeof reference === 'number' &&
                    reference !== 0 &&
                    nativeBlockName('Item', reference) === null &&
                    !ownRows.some(row => row.type === 'Item' && issuedContentId(row.id, row.type) === reference)
                )
                    throw Error('content-entry-missing: numeric foreign Item in GearJSON');
                return reference;
            });
    };
    const ownedFields = new Map<string, Record<string, unknown>>();
    for (const owner of ownedContent)
        for (const value of owner.entry.content.blocks as unknown[]) {
            if (!isRecord(value) || typeof value.id !== 'string' || typeof value.type !== 'string' || !isRecord(value.fields))
                throw Error('content-invalid: owned weapon block');
            const row = ownRows.find(candidate => candidate.id === value.id && candidate.type === value.type);
            if (!row || ownedFields.has(value.id)) throw Error('content-invalid: owned weapon differs from merged native source ' + value.id);
            ownedFields.set(value.id, value.fields);
        }
    // Content rows already use the standalone compiler's `{$ref:'block',id}` and object GearJSON protocol.
    // Other Rundown rows keep the Rundown protocol and use final numbers when they point into that content.
    for (const row of ownRows) {
        const fields = ownedFields.get(row.id);
        if (fields) row.data = rewriteText(structuredClone(fields)) as typeof row.data;
        else {
            replaceNative(row.data, row.type);
            canonicalizeNativeValue(row.type, row.data);
        }
    }
    // Every native LocalizedText must now be a Text block number the game can resolve; a leftover
    // `forge:text:` string would be shown to the player as its own characters.
    const ownTextNumbers = new Set(ownRows.filter(row => row.type === 'Text').map(row => issuedContentId(row.id, 'Text')));
    const unresolvedText: string[] = [],
        nativeTextRead = new Set<number>();
    const checkText = (part: unknown, schemaType: string, where: string, path: (string | number)[] = []): void => {
        const entries: [string | number, unknown][] = Array.isArray(part)
            ? part.map((child, index) => [index, child])
            : isRecord(part)
              ? Object.entries(part)
              : [];
        for (const [key, child] of entries) {
            const at = [...path, key],
                target = nativeRefTarget(schemaType, at);
            if (typeof child === 'string' && child.startsWith('forge:text:')) unresolvedText.push(`${where}/${at.join('/')} = ${child}`);
            else if (target === 'Text') {
                if (typeof child === 'number' && child !== 0 && ownTextNumbers.has(child)) nativeTextRead.add(child);
                else if (typeof child === 'number' && child !== 0 && nativeBlockName('Text', child) === null)
                    unresolvedText.push(`${where}/${at.join('/')} = Text ${child} (no such block)`);
            } else if (Array.isArray(child) || (isRecord(child) && !('$ref' in child))) checkText(child, schemaType, where, at);
        }
    };
    for (const row of ownRows) {
        if (row.type === 'Text' || ownedFields.has(row.id)) continue;
        if (row.type === 'Rundown') {
            for (const tier of ['A', 'B', 'C', 'D', 'E'])
                for (const level of Array.isArray(row.data[`Tier${tier}`]) ? (row.data[`Tier${tier}`] as unknown[]) : [])
                    if (isRecord(level)) checkText(level, EXPEDITION_NATIVE_TYPE, row.type + ' ' + row.id);
            if (isRecord(row.data.StorytellingData)) checkText(row.data.StorytellingData, row.type, row.type + ' ' + row.id, ['StorytellingData']);
        } else checkText(row.data, row.type, row.type + ' ' + row.id);
    }
    for (const [level, number] of Object.entries(levelNames))
        if (ownTextNumbers.has(number)) nativeTextRead.add(number);
        else unresolvedText.push(`levelNames/${level} = Text ${number} (no such block)`);
    if (unresolvedText.length)
        throw Error(
            'text-reference-unresolved: ' + unresolvedText.slice(0, 5).join('; ') + (unresolvedText.length > 5 ? ` (+${unresolvedText.length - 5} more)` : '')
        );
    ownRows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const files: Record<string, string> = {};
    const oldRundown = input.ownedDataBlocks.find(row => row.type === 'Rundown')!.id;
    const levelReference = (value: string) =>
        value.replace(new RegExp(`^${oldRundown}:([A-E]):([0-9]+)$`), (_, tier, index) => `${numberFor('Rundown', oldRundown)}:${tier}:${index}`);
    const rewriteLevels = (value: unknown): void => {
        if (Array.isArray(value)) {
            value.forEach(rewriteLevels);
            return;
        }
        if (!isRecord(value)) return;
        for (const [key, child] of Object.entries(value)) {
            if (key === 'level' && typeof child === 'string') value[key] = levelReference(child);
            else rewriteLevels(child);
        }
    };
    // 本作品资源在原生关卡编号落定后才固化。来源包的资源不在 input.files 中，仍保留原始版本。
    const resourceFiles = new Map<string, ForgeEngineResource>(),
        resourcesById = new Map<string, ForgeEngineResource>();
    for (const [path, text] of Object.entries(input.files))
        if (path.startsWith(oldFolder + '/forge/resources/') && path.endsWith('.resource.forge')) {
            const original = await verifyForgeEngineResource(JSON.parse(text)),
                payload = structuredClone(original.payload);
            rewriteLevels(payload);
            rewriteText(payload);
            const resource = jsonEqual(payload, original.payload) ? original : await createForgeEngineResource(original.reference.id, original.kind, payload);
            const key = resource.kind + '\0' + resource.reference.id,
                previous = resourcesById.get(key);
            if (previous && previous.reference.revision !== resource.reference.revision) throw Error(t('authoringMessages.englisherrors.packageConflict'));
            resourcesById.set(key, resource);
            resourceFiles.set(path, resource);
        }
    const pinResource = (kind: GraphResourceKind, value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(row => pinResource(kind, row));
        if (!isRecord(value) || typeof value.id !== 'string' || typeof value.revision !== 'string') return value;
        const native = nativeResourceId(kind, value.id, numberFor);
        if (native !== null) return {...value, id: native};
        const current = resourcesById.get(kind + '\0' + value.id);
        return current ? {...current.reference} : value;
    };
    const rewriteAux = async (relative: string, contents: string): Promise<string> => {
        // A room or furnishing file is named by its own hash and holds no package number or level (room-build.forge and
        // room-furnishings.forge do), so it passes unchanged.
        if (
            !relative.startsWith('forge/') ||
            !relative.endsWith('.forge') ||
            relative.endsWith(roomFileExtension) ||
            relative.endsWith(furnishingFileExtension)
        )
            return contents;
        const value: unknown = JSON.parse(contents);
        rewriteLevels(value);
        rewriteText(value);
        if (!isRecord(value)) return contents;
        if (/^forge\/plans\/[^/]+\.plan\.forge$/.test(relative) && Array.isArray(value.attachments))
            for (const item of value.attachments) {
                if (!isRecord(item) || typeof item.reference !== 'string') continue;
                if (item.kind === 'level' || item.kind === 'player') item.reference = levelReference(item.reference);
                else if (item.kind === 'enemy-type' && /^[1-9][0-9]*$/.test(item.reference))
                    item.reference = String(numberFor('Enemy', Number(item.reference)));
                else if (item.kind === 'gear-block' && /^[1-9][0-9]*$/.test(item.reference)) {
                    const alias = Number(item.reference);
                    const nativeTypes = ['Item', 'PlayerOfflineGear'].filter(type => authored.has(token(type, alias)) || vanillaRows.get(type)?.has(alias));
                    const primaryTypes = [
                        ...ownedContent.filter(row => row.authoringId === alias).map(row => row.primary.type),
                        ...(input.equipment ?? []).filter(state => state.blockId === alias).map(state => equipmentNativeIdentity(state).type)
                    ];
                    const type = equipmentAttachmentType(alias, nativeTypes, primaryTypes);
                    item.reference = String(numberFor(type, alias));
                }
            }
        if (/^forge\/plans\/[^/]+\.plan\.forge$/.test(relative)) {
            for (const entry of Array.isArray(value.entrypoints) ? value.entrypoints.filter(isRecord) : [])
                for (const step of Array.isArray(entry.steps) ? entry.steps.filter(isRecord) : []) {
                    const literals = Array.isArray(step.inputs) ? step.inputs.filter(isRecord).filter(input => Object.hasOwn(input, 'value')) : [];
                    if (!literals.length) continue;
                    // The plan carries no port description: the kind of a resource literal is its block's own input port.
                    const ports = forgeEnginePlanInputPorts(value.bindings, step, forgeEngineManifest());
                    if (!ports) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
                    for (const input of literals) {
                        const port = typeof input.slot === 'number' ? ports[input.slot] : undefined;
                        if (port?.type === 'resource' && port.resourceKind) input.value = pinResource(port.resourceKind, input.value);
                    }
                }
            if (
                typeof value.domain !== 'string' ||
                !resourceDomains.includes(value.domain as ResourceDomain) ||
                !isRecord(value.resource) ||
                typeof value.resource.id !== 'string' ||
                typeof value.resource.revision !== 'string' ||
                !Array.isArray(value.attachments)
            )
                throw Error(t('authoringMessages.englisherrors.packageInvalid'));
            const attachments = value.attachments as ForgePlanAttachment[];
            attachments.sort((a, b) => runtimeOrder(attachmentKey(a), attachmentKey(b)));
            value.planId = await forgePlanId(value.domain as ResourceDomain, {id: value.resource.id, revision: value.resource.revision}, attachments);
        }
        const rows = (key: string) => (Array.isArray(value[key]) ? value[key].filter(isRecord) : []);
        if (relative === 'forge/enemies/authored.forge')
            for (const row of rows('enemies')) {
                if (typeof row.enemyType === 'number') row.enemyType = numberFor('Enemy', row.enemyType);
                const spawning = isRecord(row.blocks) && isRecord(row.blocks['forge.enemySpawning']) ? row.blocks['forge.enemySpawning'] : undefined;
                if (spawning === undefined) continue;
                if (!Array.isArray(spawning.Attacks)) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
                for (const attack of spawning.Attacks) {
                    if (!isRecord(attack)) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
                    for (const [field, type] of Object.entries({
                        Group: 'EnemyGroup',
                        Population: 'EnemyPopulation',
                        WaveSettings: 'SurvivalWaveSettings',
                        WavePopulation: 'SurvivalWavePopulation'
                    })) {
                        const id = attack[field];
                        if (id === undefined && field !== 'Group') continue;
                        if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) throw Error(t('authoringMessages.englisherrors.packageInvalid'));
                        attack[field] = numberFor(type, id);
                    }
                }
            }
        if (relative === 'forge/scan-coverage.forge' || relative === 'forge/scan-placements.forge')
            for (const row of rows('scans')) if (typeof row.chainedPuzzleId === 'number') row.chainedPuzzleId = numberFor('ChainedPuzzle', row.chainedPuzzleId);
        if (relative === 'forge/objective-rounds.forge')
            for (const row of rows('objectives')) {
                if (typeof row.objective === 'number') row.objective = numberFor('WardenObjective', row.objective);
                for (const list of ['uplink', 'timed'])
                    for (const round of Array.isArray(row[list]) ? (row[list] as unknown[]).filter(isRecord) : [])
                        if (typeof round.endScan === 'number') round.endScan = numberFor('ChainedPuzzle', round.endScan);
            }
        if (relative === 'forge/carry-on-back.forge')
            for (const level of rows('levels'))
                for (const item of Array.isArray(level.items) ? level.items.filter(isRecord) : [])
                    if (typeof item.itemId === 'number') item.itemId = numberFor('Item', item.itemId);
        if (relative === 'forge/wave-anchors.forge')
            for (const row of rows('anchors')) if (typeof row.settingsId === 'number') row.settingsId = numberFor('SurvivalWaveSettings', row.settingsId);
        if (relative === 'forge/room-build.forge') {
            const references = readRoomBuildReferences(JSON.stringify(value));
            for (const room of references.rooms) room.resourceSetIds = room.resourceSetIds.map(id => numberFor('ComplexResourceSet', id));
            return JSON.stringify(references) + '\n';
        }
        if (relative === 'forge/fixed-items.forge')
            for (const row of rows('items')) {
                if (typeof row.itemId === 'number') row.itemId = numberFor('Item', row.itemId);
                if (Array.isArray(row.acceptItems)) row.acceptItems = row.acceptItems.map(id => (typeof id === 'number' ? numberFor('Item', id) : id));
            }
        if (relative === 'forge/fixed-enemies.forge')
            for (const row of rows('enemies')) if (typeof row.typeId === 'number') row.typeId = numberFor('Enemy', row.typeId);
        if (relative === 'forge/spawn-rules.forge')
            for (const row of rows('rules')) if (typeof row.itemId === 'number') row.itemId = numberFor('Item', row.itemId);
        if (relative === 'forge/carry-items.forge')
            for (const row of rows('items')) if (typeof row.itemId === 'number') row.itemId = numberFor('Item', row.itemId);
        if (relative === 'forge/map-fields/system-objects.forge')
            for (const row of rows('entries'))
                if (isRecord(row.fields) && typeof row.fields.PlayerOfflineGearDBId === 'number')
                    row.fields.PlayerOfflineGearDBId = numberFor('PlayerOfflineGear', row.fields.PlayerOfflineGearDBId);
        if (/^forge\/weapons\/[^/]+\.forge$/.test(relative))
            for (const row of rows('weapons')) {
                if (typeof row.offlineId === 'number') row.offlineId = numberFor('PlayerOfflineGear', row.offlineId);
                if (typeof row.itemId === 'number') row.itemId = numberFor('Item', row.itemId);
                const blocks = isRecord(row.blocks) ? row.blocks : null,
                    flashlight = blocks && isRecord(blocks['forge.vanilla.flashlight']) ? blocks['forge.vanilla.flashlight'] : null;
                if (flashlight && typeof flashlight.m_settingsID === 'number')
                    flashlight.m_settingsID = numberFor('FlashlightSettings', flashlight.m_settingsID);
                const sentry = blocks && isRecord(blocks['forge.etc.Sentry']) ? blocks['forge.etc.Sentry'] : null;
                if (sentry && typeof sentry.ArchetypeID === 'number') sentry.ArchetypeID = numberFor('Archetype', sentry.ArchetypeID);
            }
        return stringify(value);
    };
    for (const [path, contents] of Object.entries(input.files)) {
        if (path === oldFolder + '/' + mapGenerationPath || path.startsWith(oldFolder + '/forge/generation-inputs/')) continue;
        let target = path,
            text = contents;
        if (path === oldFolder + '/TERMINAL-GUIDE.md')
            text = contents.replace(/(任务激活扫描：)([0-9]+)(。)/g, (_, prefix, id, suffix) => `${prefix}${numberFor('ChainedPuzzle', Number(id))}${suffix}`);
        if (path.startsWith(oldFolder + '/')) {
            let relative = path.slice(oldFolder.length + 1);
            const weapon = relative.match(/^forge\/weapons\/(item-)?([0-9]+)\.forge$/);
            if (weapon) relative = `forge/weapons/${weapon[1] ?? ''}${numberFor(weapon[1] ? 'Item' : 'PlayerOfflineGear', Number(weapon[2]))}.forge`;
            const resource = resourceFiles.get(path);
            if (resource) {
                relative = runtimeResourceFileName(resource.reference);
                text = writeForgeEngineResource(resource);
            } else text = await rewriteAux(path.slice(oldFolder.length + 1), text);
            if (/^forge\/plans\/[^/]+\.plan\.forge$/.test(relative)) {
                const file = String(object(JSON.parse(text), 'mounted plan').planId) + '.plan.forge';
                if (finalReferences.has(file.toLowerCase())) throw Error('behavior-content-conflict: remapped plan ' + file);
                const references = ownedPlanReferences(text);
                if (hasContentIdentity) finalReferences.set(file.toLowerCase(), {file, references: [...new Set(references)].sort(runtimeOrder)});
                relative = 'forge/plans/' + file;
            }
            target = folder + '/' + relative;
        }
        if (files[target] !== undefined && files[target] !== text) throw Error(t('authoringMessages.englisherrors.packageConflict'));
        files[target] = text;
    }
    // Authored text ships only when a delivered document, a native block or a generation input reads it;
    // text that lives in the author's library but is not attached to this rundown stays out of the package.
    const textRead = new Set<number>(),
        nonTextRows = JSON.stringify([ownRows.filter(row => row.type !== 'Text'), input.playerOverrides ?? null]);
    const readLiterals = (text: string) => {
        for (const match of text.matchAll(/forge:text:([1-9][0-9]*)@/g)) {
            const id = Number(match[1]);
            textRead.add(id);
            textRead.add(numberFor('Text', id));
        }
    };
    for (const text of Object.values(files)) readLiterals(text);
    readLiterals(nonTextRows);
    nativeTextRead.forEach(id => textRead.add(id));
    for (const [path, text] of Object.entries(input.files))
        if (path === oldFolder + '/' + mapGenerationPath || path.startsWith(oldFolder + '/forge/generation-inputs/')) readLiterals(text);
    const authoredTextIds = new Set(ownRows.filter(row => row.type === 'Text').map(row => row.id));
    ownRows.splice(
        0,
        ownRows.length,
        ...ownRows.filter(row => row.type !== 'Text' || textRead.has(issuedContentId(row.id, 'Text')) || nonTextRows.includes(row.id))
    );
    const rundownRows = ownRows.filter(row => !contentBlockIds.has(row.id));
    if (input.menuMode === 'mtfo') {
        if (Object.keys(input.files).length || ownedContent.length || Object.keys(input.playerOverrides ?? {}).length)
            throw Error(t('mapExport.mtfoExtension'));
        const numbers = new Map(Object.entries(contentIdsTable(rundownRows)));
        const blocks = resolveNativeRows(pack, rundownRows, numbers);
        const rundownNumber = numbers.get(rundownId)!;
        return {files: mtfoTables(pack, rundownNumber, blocks), folder, rundownId, rundownNumber, numberFor, generationChecks: [], contentIds};
    }
    // ForgeEngine admits package-owned layouts from the generation plan.
    // Do not claim MTFO's single global CustomPath or let it preload a refused package.
    files[folder + '/forge/rundown.forge'] = stringify({
        format: 'forge-rundown-pack',
        minBasePackageVersion: minBasePackageVersion(input.dependencies),
        package: pack,
        ...(input.menuMode === 'single' ? {menuMode: 'single'} : {menuSlot: input.menuSlot}),
        version: input.version,
        title: input.title,
        dependencies: input.dependencies,
        rundown: rundownId,
        blocks: rundownRows,
        ids: contentIdsTable(rundownRows),
        ...(input.defaultTextLanguage !== undefined ? {defaultTextLanguage: input.defaultTextLanguage} : {}),
        // PublicName holds the primary-language text every machine hashes into the level checksum; ForgeEngine shows
        // each player's own language from the listed Text block.
        ...(Object.keys(levelNames).length ? {levelNames} : {}),
        ...(input.playerOverrides && Object.keys(input.playerOverrides).length ? {playerOverrides: input.playerOverrides} : {})
    });
    const generationChecks: RundownPackResult['generationChecks'] = [],
        generationText = input.files[oldFolder + '/' + mapGenerationPath];
    if (generationText !== undefined) {
        let plan: MapGenerationPlan | undefined;
        try {
            plan = readMapGenerationPlan(new TextEncoder().encode(generationText));
            for (const project of input.generationProjects ?? [])
                if (
                    project.rooms.length &&
                    (!plan.levels.some(level => level.id === project.id) || project.rooms.some(room => !plan!.rooms.some(row => row.id === room.id)))
                )
                    throw new GenerationRefusal('gen-layout-owner', project.entryRoomId ?? project.rooms[0].id);
            const captures = Object.fromEntries(
                plan.nativeInputs.map(row => {
                    const text = input.files[oldFolder + '/' + row.path];
                    if (text === undefined) throw new GenerationRefusal('gen-reference-missing', row.path);
                    return [row.path, text];
                })
            );
            const generation = await remapGenerationBundle(
                {plan, files: captures},
                {
                    packageId: pack,
                    version: input.version,
                    numberFor,
                    referenceFor: levelReference,
                    rewriteNative: (value, kind) => {
                        const result = structuredClone(value);
                        replaceNative(result, kind);
                        return result;
                    }
                }
            );
            for (const [path, contents] of Object.entries(generationExportFiles(generation, folder))) files[path] = contents;
        } catch (error) {
            if (!(error instanceof GenerationRefusal)) throw error;
            const projects = input.generationProjects?.filter(project => !plan || plan.levels.some(level => level.id === project.id)) ?? [];
            const project = projects[0] ?? {rooms: [], zones: []};
            throw Error(generationRefusalIssue(error, project, plan, getLanguage()).message, {cause: error});
        }
    }
    // Authored Text is read by number (see refFor); a leftover `$ref` to it would reach the game unresolved.
    const textRefLeftoverCode = 'text-ref-leftover';
    for (const [path, text] of Object.entries(files)) {
        if (!path.startsWith(folder + '/forge/') || (!path.endsWith('.forge') && !path.endsWith('.json'))) continue;
        for (const match of text.matchAll(/"\$ref"\s*:\s*"([^"]+)"/g))
            if (authoredTextIds.has(match[1])) throw Error(textRefLeftoverCode + ': ' + path + ' references Text ' + match[1] + ' by $ref');
    }
    if (hasContentIdentity) {
        const plans = [...finalReferences.values()].sort((left, right) => runtimeOrder(left.file, right.file));
        const identity = stringify({
            format: 'forge-content-pack',
            minBasePackageVersion: minBasePackageVersion(input.dependencies),
            package: pack,
            version: input.version,
            dependencies: input.dependencies,
            plans,
            ids: contentIdsTable(ownContentBlocks),
            ...(extraDependencyLocks.length ? {extraDependencyLocks} : {})
        });
        const identityBytes = new TextEncoder().encode(identity).byteLength;
        if (identityBytes > packageLimits.maximumPublishedBytes) throw Error(t('contentPack.error.budget'));
        const localEntries = ownedEntries,
            localFiles = localEntries.map(entry => ({id: entry.id, path: contentEntryPath(pack, entry), text: contentEntryJson(entry)}));
        const localSizes = localFiles.map(file => new TextEncoder().encode(file.text).byteLength),
            localBytes = localSizes.reduce((sum, bytes) => sum + bytes, 0);
        if (
            localEntries.length > contentPackBudget.maxEntries ||
            localSizes.some(bytes => bytes > contentPackBudget.maxEntryBytes) ||
            localBytes > contentPackBudget.maxCombinedBytes
        )
            throw Error(t('contentPack.error.budget'));
        if (identityBytes + localBytes > packageLimits.maximumPublishedBytes) throw Error(t('contentPack.error.budget'));
        files[folder + '/forge/content/pack.forge'] = identity;
        for (const entry of localFiles) {
            if (files[entry.path] !== undefined) throw Error('content-invalid: owned entry path collision ' + entry.path);
            files[entry.path] = entry.text;
        }
    }
    // Validate every final plan, including Rundowns without a content-source identity.
    assertForgePlanBudget(
        Object.entries(files)
            .filter(([path]) => path.startsWith(folder + '/forge/plans/') && path.endsWith('.plan.forge'))
            .map(([path, text]) => ({name: path.slice((folder + '/forge/plans/').length), bytes: new TextEncoder().encode(text).byteLength}))
    );
    return {files, folder, rundownId, rundownNumber: numberFor('Rundown', oldRundown), numberFor, generationChecks, contentIds};
}
