import {browserExportResources} from '../../shared/storage/resource-bytes.ts';
import {noteExportRemovedResources} from '../../shared/editor/export-receipt.ts';
import {collectBehaviorUsage, compileForgeBehaviorPlans, createBehaviorUsage} from '../../forge/map/map-forge-plans.ts';
import {equipmentDomain} from '../../forge/equipment/equipment-authoring.ts';
import {validateState, type EquipmentProject, type WorkshopCatalog} from '../../forge/equipment/workshop-data.ts';
import {
    buildContentPack,
    resolveContentPackResources,
    contentPlanReferences,
    issuedContentEntryId,
    stableContentId,
    contentPackId,
    type ContentPackOutput,
    type ContentPackRequest
} from '../../forge/content-pack.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {compiledWeaponContent} from './weapon-content-native.ts';
import {weaponPropertyProfilePackageFiles} from './weapon-package-files.ts';
import {mapPluginFolder} from '../../forge/map/map-plugin-folder.ts';
import {compiledImportedModelUses, importedModelUseFiles} from '../../forge/imported-model.ts';
import {authoredResourceExportScopes} from '../../forge/logic/authored-resource-source.ts';
import type {ContentPackageMetadata} from '../../forge/content-identity.ts';
import type {NativeModelBindingResolver} from '../../forge/model-assembly.ts';

// A Workshop weapon as a content pack (contract §3.2 I-PACK「内容包」): one entry under
// forge/content/weapon/, its behaviours compiled into forge/plans/ and mounted on the entry's own derived
// persistentID. Native blocks and Forge fields come from the same exporter as Rundown weapons;
// owned identities and references use stable IDs instead of editor block numbers.
export interface WeaponContentPackRequest extends ContentPackageMetadata {
    team: string;
    name: string;
    entry: string;
    version: string;
    state: EquipmentProject;
    catalog: WorkshopCatalog;
    icon: Uint8Array;
    language: string;
    /** Tests may inject an adapter; production resolves the published native catalog. */
    modelBindingResolver?: NativeModelBindingResolver;
}
/** Standalone exports and direct Rundown selection compile the same owned content. */
export async function compileWeaponContentPack({
    team,
    name,
    entry,
    version,
    state,
    catalog,
    language,
    displayName: shownName,
    description,
    extraDependencies,
    modelBindingResolver
}: Omit<WeaponContentPackRequest, 'icon'>): Promise<Omit<ContentPackRequest, 'icon'>> {
    state = structuredClone(state);
    const validation = validateState(catalog, state);
    if (!validation.valid) throw Error(`${state.name}：\n${validation.errors.join('\n')}`);
    const id = stableContentId(contentPackId(team, name), entry);
    const content = await resolveContentPackResources(await compiledWeaponContent(id, catalog, state, modelBindingResolver));
    const nativeEntry = {id, domain: 'weapon' as const, content: content as unknown as {[key: string]: JsonValue}};
    const usage = await createBehaviorUsage(state.behaviors);
    collectBehaviorUsage(usage, state.behaviors, equipmentDomain(state), [{kind: 'gear-block', reference: String(issuedContentEntryId(nativeEntry))}]);
    const profiles = await weaponPropertyProfilePackageFiles(mapPluginFolder, [state]);
    const resources = browserExportResources();
    const compiled = await compileForgeBehaviorPlans(usage.values(), {projectResources: authoredResourceExportScopes(profiles), resources});
    const models = await importedModelUseFiles(
        compiledImportedModelUses(content.modelAssemblies ? [{modelAssemblies: content.modelAssemblies}] : []),
        mapPluginFolder,
        resources
    );
    noteExportRemovedResources(resources.ledger.removedResources());
    const displayName = shownName ?? state.name;
    return {
        team,
        name,
        version,
        displayName,
        description: description ?? displayName.slice(0, 250),
        extraDependencies,
        entries: [{...nativeEntry, name: displayName, references: []}],
        compiled: {...compiled, files: {...compiled.files, ...profiles}},
        importedModels: models,
        planReferences: contentPlanReferences(compiled, [id]),
        ownerKinds: ['gear-block'],
        language,
        ...(state.contentIds ? {contentIds: state.contentIds} : {})
    };
}
export async function exportWeaponContentPack(request: WeaponContentPackRequest): Promise<ContentPackOutput> {
    return buildContentPack({...(await compileWeaponContentPack(request)), icon: request.icon});
}
