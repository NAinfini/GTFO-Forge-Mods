import {capabilityKinds, type CapabilityDefinition, type CapabilityGraphContract, type CapabilityUnavailable, type ForgeRegistrySeed} from './contracts.ts';
import {forgeEngineManifest} from './runtime-manifest.ts';
import {assertForgeJson, isRecord} from './json.ts';
import {ForgeRegistry} from './registry.ts';
import {defineDataResource} from './lib/data-resource.ts';

/** The catalog row is the only contract. Every capability the authoring editor offers is one
 *  catalog row; this module wraps the whole vocabulary and never declares a port, parameter or
 *  domain of its own. Which of those rows a release actually runs is a separate fact: it comes
 *  from the tracked release set (catalog/forge-release/runtime-manifest.json), never from here. */
export const logicContractVersion = '1.0.0';
const combatOwner = 'forge.contract.combat',
    triggerOwner = 'forge.contract.trigger',
    logicOwner = 'forge.contract.logic';
interface CatalogRow {
    id: string;
    category: CapabilityDefinition['kind'];
    labelZh: string;
    labelEn: string;
    descriptionZh: string;
    descriptionEn: string;
    graph: CapabilityGraphContract;
    unavailable?: CapabilityUnavailable;
}
function requireCatalog(ok: unknown, message: string): asserts ok {
    if (!ok) throw Error(message);
}
function assertCatalogRows(value: unknown): asserts value is CatalogRow[] {
    assertForgeJson(value, 'capability catalog');
    requireCatalog(Array.isArray(value), 'Invalid capability catalog vocabulary');
    for (const row of value) {
        requireCatalog(
            isRecord(row) &&
                typeof row.id === 'string' &&
                typeof row.labelZh === 'string' &&
                typeof row.labelEn === 'string' &&
                typeof row.descriptionZh === 'string' &&
                typeof row.descriptionEn === 'string' &&
                capabilityKinds.some(kind => kind === row.category) &&
                isRecord(row.graph),
            'Invalid capability catalog row'
        );
        requireCatalog(row.unavailable === undefined || isRecord(row.unavailable), 'Invalid capability availability');
    }
}
function readCatalogRows(value: unknown): readonly CatalogRow[] {
    assertCatalogRows(value);
    return value;
}
/** Every trigger shape the runtime publishes has one owner, the runtime's own trigger contract
 *  provider; the domain packages only bind those ids to their own observation. The combat contract
 *  provider owns exactly the rows the release set registers under it (an id prefix does not decide
 *  that: `forge.action.effect.cancel` is combat's, `forge.action.combat.stagger` is not), and every
 *  other logic row belongs to the authoring vocabulary. Nothing here is hand-listed. */
const ownerOf = (id: string, combatRows: ReadonlySet<string>) =>
    id.startsWith('forge.trigger.') ? triggerOwner : combatRows.has(id) ? combatOwner : logicOwner;
/** Authoring copy travels with the capability as data, not as a message key: the catalog carries
 *  both languages for every row, while `logic.node.*` keeps the hand-written depth copy. The site
 *  reads only the fields used here (data/authoring/site-capabilities.json, projected from the catalog by
 *  Tools/Forge/build-site-capabilities.ts); every definition below copies what it keeps. */
const projection = defineDataResource('data/authoring/site-capabilities.json', value => {
    const catalogRows = readCatalogRows((value as {capabilities: unknown}).capabilities);
    const combatRows = new Set(
        forgeEngineManifest()
            .registry.capabilities.filter(row => row.owner === combatOwner)
            .map(row => row.id)
    );
    const seed = new ForgeRegistry({
        providers: [
            {id: logicOwner, kind: 'native', version: '1.0.0', dependencies: []},
            {id: combatOwner, kind: 'native', version: '1.0.0', dependencies: []},
            {id: triggerOwner, kind: 'native', version: '1.0.0', dependencies: []}
        ],
        capabilities: catalogRows.map(row => ({
            id: row.id,
            owner: ownerOf(row.id, combatRows),
            kind: row.category,
            label: row.labelZh,
            labelEn: row.labelEn,
            version: logicContractVersion,
            parameters: {
                description: row.descriptionZh,
                summary: row.descriptionZh,
                summaryEn: row.descriptionEn,
                labelEn: row.labelEn,
                support: 'authoring-contract-only'
            },
            graph: row.graph,
            // The step's withhold reason travels with the contract, so the editor and the export gate
            // read the same sentence the catalog carries instead of a status with no explanation.
            ...(row.unavailable ? {unavailable: row.unavailable} : {})
        })),
        bindings: []
    }).seed;
    return {seed, versions: new Map(seed.capabilities.map(row => [row.id, row]))};
});
/** The catalog row that defines one capability, for a caller that holds a node's locked revision.
 *  There is one catalog revision — `logicContractVersion` is the whole vocabulary's, not a per-row
 *  field — so the locked revision is never compared against it: a row is found by its canonical id.
 *  What a registration carries is its own version, and the plan pins that separately. */
export function logicPrimitiveVersion(id: string, _version?: string): CapabilityDefinition | undefined {
    return projection.get().versions.get(id);
}
export function logicPrimitiveSeed(): ForgeRegistrySeed {
    return projection.get().seed;
}
