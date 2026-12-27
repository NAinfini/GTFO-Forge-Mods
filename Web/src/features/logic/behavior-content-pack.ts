import {
    assertExportableGraphDocument,
    assertGraphAudioReferences,
    graphDocumentRevision,
    graphDocumentRegistry,
    readGraphDocument,
    type GraphDocument
} from '../../forge/graph-document.ts';
import {expandBehaviorModules, isBehaviorModule} from '../../forge/behavior-module.ts';
import {customSoundResourceFiles, referencedCustomSounds} from '../../forge/custom-sound.ts';
import {browserExportResources} from '../../shared/storage/resource-bytes.ts';
import {noteExportRemovedResources} from '../../shared/editor/export-receipt.ts';
import {mapPluginFolder} from '../../forge/map/map-plugin-folder.ts';
import {buildContentPack, stableContentId, contentPackId, type ContentPackOutput} from '../../forge/content-pack.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {inspectBehavior} from '../../forge/behavior-library.ts';
import {pendingChoices, pendingIssue, type PendingChoice} from '../../forge/behavior-pending-inputs.ts';
import {ForgeGraphValidationError} from '../../forge/graph.ts';
import type {ContentPackageMetadata} from '../../forge/content-identity.ts';

export interface BehaviorContentPackRequest extends ContentPackageMetadata {
    team: string;
    name: string;
    entry: string;
    version: string;
    document: GraphDocument;
    icon: Uint8Array;
    language: string;
}
export async function exportBehaviorContentPack({
    team,
    name,
    entry,
    version,
    document,
    icon,
    language,
    displayName: shownName,
    description,
    extraDependencies
}: BehaviorContentPackRequest): Promise<ContentPackOutput> {
    // The work's own numbers are `known` for the issuer; they do not ship.
    const id = stableContentId(contentPackId(team, name), entry),
        {contentIds: known, ...checked} = readGraphDocument(document);
    let content: {[key: string]: JsonValue},
        shipped: GraphDocument,
        pending: PendingChoice[] = [];
    if (isBehaviorModule(checked)) {
        shipped = checked;
        assertGraphAudioReferences(shipped);
        content = {kind: 'module', revision: await graphDocumentRevision(checked), document: checked as unknown as JsonValue};
    } else {
        shipped = expandBehaviorModules(checked);
        assertExportableGraphDocument(shipped);
        // An exposed input nobody has chosen yet is filled by the level that uses the behavior, so it ships as a parameter.
        // Every other issue still stops the export; the level that mounts the behavior refuses any input it leaves unchosen.
        pending = pendingChoices(shipped);
        const inspection = inspectBehavior(shipped, shipped.graph.domain, {complete: true}),
            rest = inspection.issues.filter(row => !(row.issue && pendingIssue(row.issue, pending, shipped.graph.edges)));
        if (!inspection.compilable && rest.length) {
            const issues = rest.flatMap(row => (row.issue ? [row.issue] : []));
            if (issues.length) throw new ForgeGraphValidationError(issues);
            throw Error(rest[0]?.detail);
        }
        content = {kind: 'behavior', revision: await graphDocumentRevision(shipped), document: shipped as unknown as JsonValue};
    }
    const audio = referencedCustomSounds(shipped),
        resources = browserExportResources(),
        files: Record<string, string | Uint8Array> = await customSoundResourceFiles(audio, mapPluginFolder, resources);
    noteExportRemovedResources(resources.ledger.removedResources());
    const usage = graphDocumentRegistry(shipped).resolveUsage(
        shipped.graph.nodes.filter(node => node.bindingId).map(node => ({capabilityId: node.capabilityId, bindingId: node.bindingId}))
    );
    const displayName = shownName ?? behaviorDisplayName(checked, language);
    return buildContentPack({
        team,
        name,
        version,
        displayName,
        description: description ?? displayName.slice(0, 250),
        extraDependencies,
        entries: [{id, domain: 'behavior', name: displayName, references: [], content}],
        compiled: {files, dependencies: usage.dependencies, providerIds: usage.providerIds, attachmentKinds: []},
        planReferences: [],
        ownerKinds: audio.length ? ['level'] : [],
        icon,
        language,
        ...(known ? {contentIds: known} : {})
    });
}
