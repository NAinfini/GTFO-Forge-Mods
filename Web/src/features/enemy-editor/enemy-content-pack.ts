import {browserExportResources} from '../../shared/storage/resource-bytes.ts';
import {noteExportRemovedResources} from '../../shared/editor/export-receipt.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {editorDataResources} from '../../forge/lib/data-resource-paths.ts';

import {collectBehaviorUsage, compileForgeBehaviorPlans, createBehaviorUsage} from '../../forge/map/map-forge-plans.ts';
import {enemyProfileResource, prototypeById, validateDraft, type EnemyDraft, type EnemyProfile} from '../../forge/enemy/enemy-editor-model.ts';
import {authoredEnemyVariant, type AuthoredEnemyVariantOptions} from '../../forge/enemy/enemy-native-blocks.ts';
import {loadEnemyMapVariantWithSources, storedEnemySpawningDrafts} from './enemy-map-variant.ts';
import {canonicalizeNativeValue, loadNativeSchema} from '../../forge/map/native-schema.ts';
import {buildContentPack, contentPlanReferences, stableContentId, contentPackId, type ContentPackOutput} from '../../forge/content-pack.ts';
import {ensureContentIds, issuedContentId} from '../../forge/content-ids.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import type {ContentPackageMetadata} from '../../forge/content-identity.ts';
import type {NativeModelBindingResolver} from '../../forge/model-assembly.ts';
import {assertForgeJson} from '../../forge/json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {compileEnemySpawningClosure, enemySpawningDraftClosure} from '../../forge/enemy/enemy-spawning-export.ts';
import {compiledImportedModelUses, importedModelUseFiles} from '../../forge/imported-model.ts';
import {mapPluginFolder} from '../../forge/map/map-plugin-folder.ts';
import {formatVersion} from '../../forge/forge-version.ts';

// Enemy content uses the same original-block compiler and Forge profile shape as Rundown-owned enemies.
// The primary Enemy block is the stable entry; each changed linked table is entry#type. Numeric IDs appear
// only as original source references. Runtime derives authored numbers and validates the source links.
export interface EnemyContentPackRequest extends ContentPackageMetadata {
    team: string;
    name: string;
    entry: string;
    version: string;
    draft: EnemyDraft;
    icon: Uint8Array;
    language: string;
    signal?: AbortSignal;
    /** Offline callers provide the same original profile and block snapshot the browser loads. */
    nativeInputs?: {profile: EnemyProfile} & Pick<AuthoredEnemyVariantOptions, 'enemyBlock' | 'linkedBlocks'>;
    /** Tests/offline callers can provide the exact same-pack closure and its pinned native sources. */
    spawningDrafts?: readonly EnemyDraft[];
    spawningNativeInputs?: Readonly<Record<string, Pick<AuthoredEnemyVariantOptions, 'enemyBlock' | 'linkedBlocks'>>>;
    /** Tests may inject an adapter; production resolves the published native catalog. */
    modelBindingResolver?: NativeModelBindingResolver;
}
export async function exportEnemyContentPack({
    team,
    name,
    entry,
    version,
    draft,
    icon,
    language,
    displayName: shownName,
    description,
    extraDependencies,
    signal,
    nativeInputs,
    spawningDrafts,
    spawningNativeInputs,
    modelBindingResolver
}: EnemyContentPackRequest): Promise<ContentPackOutput> {
    await preloadDataResources(editorDataResources, signal);
    // Keep the consumer fixed while native reads are in flight.
    draft = structuredClone(draft);
    const id = stableContentId(contentPackId(team, name), entry);
    const profile = nativeInputs?.profile ?? (await loadProfile());
    const candidates = spawningDrafts ? [...spawningDrafts] : await storedEnemySpawningDrafts(draft, profile);
    const drafts = enemySpawningDraftClosure(draft, candidates);
    for (const row of drafts) {
        const validation = validateDraft(row, profile);
        if (!validation.valid) throw Error(validation.issues.map(issue => issue.detail || issue.code).join('\n'));
    }
    const prepared = [];
    for (const row of drafts) {
        const prototype = prototypeById(profile, row.prototypeId);
        if (!prototype) throw Error('Enemy prototype is unavailable: ' + row.prototypeId);
        const supplied = row === draft ? nativeInputs : spawningNativeInputs?.[row.id];
        const loaded = supplied
            ? {
                  variant: await authoredEnemyVariant({
                      draft: row,
                      prototype,
                      enemyBlock: supplied.enemyBlock,
                      linkedBlocks: supplied.linkedBlocks,
                      modelBindingResolver
                  })
              }
            : await loadEnemyMapVariantWithSources(row, prototype, signal, modelBindingResolver);
        prepared.push({draft: row, variant: loaded.variant});
    }
    const closure = await compileEnemySpawningClosure(id, draft.id, prepared);
    await loadNativeSchema();
    // Shipped native rows leave in the schema's wire form (an unset text is id 0, a vector has only its components).
    const blocks = closure.blocks.map(block => {
        const fields = block.fields;
        canonicalizeNativeValue(block.type, fields);
        return {...block, fields};
    });
    const behaviorInputs = drafts.map(row => row.behaviors);
    const usage = await createBehaviorUsage(...behaviorInputs);
    await ensureContentIds(
        blocks.map(block => ({id: block.id, type: block.type})),
        draft.contentIds
    );
    for (const row of drafts) {
        const enemyId = closure.enemyIds.get(row.id);
        if (!enemyId) throw Error(t('enemy.spawning.missing', {name: row.name}));
        collectBehaviorUsage(usage, row.behaviors, 'enemy', [{kind: 'enemy-type', reference: String(issuedContentId(enemyId, 'Enemy'))}]);
    }
    const resources = browserExportResources();
    const compiled = await compileForgeBehaviorPlans(usage.values(), {
        resources,
        extraAudio: prepared.flatMap(({variant}) => variant.enemy.audio ?? []),
        extraAnimations: prepared.flatMap(({variant}) => variant.enemy.animations ?? [])
    });
    const importedFiles = await importedModelUseFiles(
        compiledImportedModelUses(prepared.flatMap(({variant}) => (variant.enemy.models ? [variant.enemy.models] : []))),
        mapPluginFolder,
        resources
    );
    noteExportRemovedResources(resources.ledger.removedResources());
    const models = [];
    for (const {draft: row, variant} of prepared) {
        if (!variant.enemy.models?.modelAssemblies.length) continue;
        const enemy = closure.enemyIds.get(row.id);
        if (!enemy) throw Error(t('enemy.spawning.missing', {name: row.name}));
        models.push({enemy: {$ref: 'block' as const, id: enemy}, ...variant.enemy.models});
    }
    const displayName = shownName ?? draft.name;
    const content = {
        schemaVersion: formatVersion,
        blocks,
        ...(closure.profiles.length ? {profiles: closure.profiles as unknown as JsonValue} : {}),
        ...(models.length ? {models: models as unknown as JsonValue} : {})
    };
    assertForgeJson(content, 'enemy content');
    return buildContentPack({
        team,
        name,
        version,
        displayName,
        description: description ?? displayName.slice(0, 250),
        extraDependencies,
        entries: [{id, domain: 'enemy', name: displayName, references: [], content: content as {[key: string]: JsonValue}}],
        compiled,
        importedModels: importedFiles,
        planReferences: contentPlanReferences(compiled, [id]),
        ownerKinds: ['enemy-type'],
        icon,
        language,
        ...(draft.contentIds ? {contentIds: draft.contentIds} : {})
    });
}

async function loadProfile(): Promise<EnemyProfile> {
    return enemyProfileResource.load();
}
