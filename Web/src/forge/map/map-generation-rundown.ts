import {remapGenerationForExport, mergeGenerationForExport} from './map-generation-package.ts';
import {nativeExportNumbering} from './map-game.ts';
import {rundownLevelSlots} from './map-rundown.ts';
import {rundownGenerationSignature} from './map-design-signature.ts';
import type {MapProject} from './map-types.ts';
import type {MapRundown} from './map-document.ts';
import type {MapGenerationIssue} from './map-generation-checks.ts';
import type {NativeGameDocument, NativeGameData} from './map-native-types.ts';
import {mapPackageId} from './map-plugin-folder.ts';

/** Checklist uses the same package numbering, canonical merge and refusal adapter as export. */
export async function rundownGenerationIssues(
    rundown: MapRundown,
    levels: readonly {id: string; project: MapProject; game: NativeGameDocument}[],
    data: NativeGameData,
    language: string
) {
    const numbering = nativeExportNumbering(data),
        slots = rundownLevelSlots(rundown),
        entries = [],
        issues: {projectId: string; issue: MapGenerationIssue}[] = [];
    for (const level of levels) {
        const {ids} = numbering.forLevel(level.game),
            bundle = level.game.rules?.generation;
        if (!bundle) continue;
        const result = await remapGenerationForExport(
            level.project,
            bundle,
            {
                packageId: mapPackageId,
                version: '1.0.0',
                numberFor: (kind, id) => ids.get(kind + ':' + id) ?? id,
                referenceFor: () => slots.get(level.id)!.reference
            },
            language
        );
        if (result.generation) entries.push({project: level.project, bundle: result.generation});
        issues.push(...result.issues);
    }
    return [
        ...issues,
        ...(await mergeGenerationForExport(entries, {id: 'rundown:' + rundown.name, revision: await rundownGenerationSignature(rundown)}, language)).issues
    ];
}
