import '../../../forge/lib/zod-jitless.ts';
import {setLanguage, t} from '../../../shared/i18n/i18n.ts';
import {preloadDataResources} from '../../../forge/lib/data-resource.ts';
import {editorDataResources} from '../../../forge/lib/data-resource-paths.ts';
import {freezeForgeJson, errorMessage, jsonEqual} from '../../../forge/json.ts';
import {mapRundownEquipmentReferences} from '../../../forge/map/map-consumables.ts';
import {exportInstallSection} from '../../../shared/editor/export-receipt.ts';
import type {ExportPackageInstallation} from '../../../forge/package-documents.ts';
import {DataBlockIdentityError, type DataBlockIdentityConflict} from '../../../forge/content-pack.ts';
import {EquipmentPackageValidationError, type EquipmentPackageIssue} from '../../workshop/package-writer.ts';
import {
    resolveRundownEquipmentSources,
    rundownEquipmentIssue,
    RundownEquipmentReferenceError,
    type RundownEquipmentIssue
} from '../../../forge/rundown-equipment-reference.ts';
import {loadRundownEquipmentCatalog} from '../../../shared/storage/rundown-equipment.ts';
import type {WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import type {WorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {loadNativeTable} from '../../../forge/map/editor-game-data.ts';
import {validateNativeGameData, validateNativeGameCatalog} from '../../../forge/map/map-native-document.ts';
import type {NativeDataFile, NativeGameCatalog, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {PackageMapValidationError, type MapPackageValidationIssue} from '../map-package-errors.ts';
import {buildPackageReview} from '../map-package-review.ts';
import type {PackageSubmission, PackageSubmitOptions} from './map-package-dialog.tsx';
import {MapExportProgress, type MapExportProgressEvent} from '../../../forge/map/map-export-progress.ts';
import {loadVanillaContentIds, processContentIdIssuer, setContentIdIssuer} from '../../../forge/content-ids.ts';
import {isTrialPackage} from '../../../forge/map/rundown-package.ts';
import {getCurrentDataResourceLoader} from '../../../forge/lib/data-resource.ts';
import {serverContentIdIssuer} from '../../../shared/api/content-id-issuer.ts';
import {exportMapPackage} from '../map-package.ts';
import {BehaviorDocumentReadError, behaviorDocumentReadFailureText, type BehaviorLibrary} from '../../../forge/behavior-library.ts';
import {MapEnemyBehaviorError, MapEnemyBehaviorErrors} from '../../../forge/map/map-enemy-behavior-usage.ts';

import {installWorkerHostPorts} from '../../../shared/desktop-ports.ts';

// The worker has its own module registry: it asks the site for numbers itself, with the same session cookie.
setContentIdIssuer(serverContentIdIssuer);
// In the local workshop the page lends this worker its work files (equipment, imported models and audio the export reads).
installWorkerHostPorts();

export type MapExportStage = 'check' | 'save' | 'rooms' | 'equipment' | 'data' | 'compile' | 'validate' | 'refresh' | 'download';
export type MapExportWorkerRequest = Omit<PackageSubmitOptions, 'signal'> & {
    kind: 'export';
    language: string;
    catalog: WorkshopCatalog;
    equipment: WorkshopEquipmentItem[];
};
export type MapExportWorkerEquipment =
    | {kind: 'equipment'; equipment: WorkshopEquipmentItem[]}
    | {kind: 'equipment-failure'; message: string; equipmentIssue?: RundownEquipmentIssue};
export type MapExportWorkerReply =
    | {kind: 'progress'; progress: MapExportProgressEvent}
    | {kind: 'read-equipment'; rundown: Pick<MapRundown, 'weapons'>}
    | {kind: 'done'; submission: Omit<PackageSubmission, 'filename' | 'snapshot'>}
    | {
          kind: 'failure';
          message: string;
          name: string;
          stack?: string;
          code?: DataBlockIdentityError['code'];
          conflicts?: readonly DataBlockIdentityConflict[];
          issues?: readonly EquipmentPackageIssue[];
          mapIssues?: MapPackageValidationIssue[];
          equipmentIssue?: RundownEquipmentIssue;
      };

const scope = globalThis as unknown as {
    postMessage: (message: MapExportWorkerReply, transfer?: Transferable[]) => void;
    onmessage: (event: MessageEvent<MapExportWorkerRequest | MapExportWorkerEquipment>) => void;
};
// Use the existing compiler, source readers, package writer and review unchanged. Their
// JSON traversal, hashing and deterministic ZIP writer run on this worker's thread.
let refreshedEquipment: ((reply: MapExportWorkerEquipment) => void) | undefined;
scope.onmessage = ({data}) => {
    if (data.kind !== 'export') {
        refreshedEquipment?.(data);
        return;
    }
    void compile(data).then(
        submission => {
            scope.postMessage({kind: 'done', submission}, [submission.archive.buffer]);
        },
        (error: unknown) =>
            scope.postMessage({
                kind: 'failure',
                message: errorMessage(error),
                name: error instanceof Error ? error.name : 'Error',
                ...(error instanceof Error && error.stack ? {stack: error.stack} : {}),
                ...(error instanceof DataBlockIdentityError ? {code: error.code, conflicts: error.conflicts} : {}),
                ...(error instanceof EquipmentPackageValidationError ? {issues: error.issues} : {}),
                ...(error instanceof PackageMapValidationError ? {mapIssues: error.issues} : {}),
                ...(rundownEquipmentIssue(error) ? {equipmentIssue: rundownEquipmentIssue(error)!} : {})
            })
    );
};
async function readGameData(catalog: NativeGameCatalog | null): Promise<NativeGameData> {
    if (!catalog) throw Error(t('mapExport.nativeUnavailable'));
    validateNativeGameCatalog(catalog);
    const entries = await Promise.all(
        Object.keys(catalog.files).map(
            async (type): Promise<[string, NativeDataFile]> => [
                type,
                // The exports read the catalog's own files, whole text table included; any trouble is worded for the export page.
                await loadNativeTable(catalog, type, {
                    fail: (problem, cause) =>
                        Error(t(problem === 'unavailable' ? 'mapExport.dataUnavailable' : 'mapExport.dataInvalid'), cause ? {cause} : undefined)
                })
            ]
        )
    );
    const data: unknown = Object.fromEntries(entries);
    validateNativeGameData(data);
    return freezeForgeJson(data);
}
/** 行为读不出、敌人行为编不出：带上关卡与对象的位置，导出失败页才能直接定位。 */
function locatedPackageFailure(error: unknown, rundown: MapRundown, equipment: readonly WorkshopEquipmentItem[]): unknown {
    const reference = rundownEquipmentIssue(error);
    if (reference) return error instanceof RundownEquipmentReferenceError ? error : new RundownEquipmentReferenceError(reference);
    const enemies = error instanceof MapEnemyBehaviorErrors ? error.errors : error instanceof MapEnemyBehaviorError ? [error] : [];
    if (enemies.length)
        return new PackageMapValidationError(
            enemies.map(failure => ({
                id: failure.levelId,
                messages: [failure.message],
                where: [rundown.expeditions.find(level => level.id === failure.levelId)?.project.name, failure.enemyName].filter(Boolean).join(' · '),
                location: {levelId: failure.levelId, enemyId: failure.enemyId}
            }))
        );
    let cause = error;
    while (cause instanceof Error && !(cause instanceof BehaviorDocumentReadError)) cause = cause.cause;
    if (!(cause instanceof BehaviorDocumentReadError)) return error;
    const {documentId} = cause.context,
        message = behaviorDocumentReadFailureText(cause.context),
        rows: MapPackageValidationIssue[] = [];
    const holds = (library: BehaviorLibrary | undefined) => !!library?.definitions?.some(row => row.document?.id === documentId);
    for (const {id, project} of rundown.expeditions)
        if (holds(project.behaviors))
            for (const reference of project.behaviors!.references)
                if (reference.behavior === documentId)
                    for (const mount of project.mounts)
                        if (mount.behavior === reference.id)
                            rows.push({
                                id,
                                messages: [message],
                                where: [project.name, project.levelObjects.find(host => host.id === mount.host)?.name].filter(Boolean).join(' · '),
                                location: {levelId: id, behaviorId: reference.id, hostId: mount.host}
                            });
    for (const item of resolveRundownEquipmentSources({weapons: mapRundownEquipmentReferences(rundown)}, equipment))
        if (holds(item.state.behaviors))
            rows.push({id: 'equipment', messages: [message], where: item.state.name, location: {equipmentReference: item.reference}});
    return new PackageMapValidationError(rows.length ? rows : [{id: 'behavior', messages: [message]}]);
}
async function compile({
    rundown,
    source,
    nativeCatalog,
    templates,
    request,
    icon,
    language,
    catalog,
    equipment
}: MapExportWorkerRequest): Promise<Omit<PackageSubmission, 'filename' | 'snapshot'>> {
    const diagnostics = new MapExportProgress({onProgress: event => scope.postMessage({kind: 'progress', progress: event})});
    const data = await diagnostics.run('data', 1, async () => {
        await Promise.all([setLanguage(language), preloadDataResources(editorDataResources)]);
        return readGameData(nativeCatalog);
    });
    // 试装包只在这台电脑上用：编号取本机号段，不向网站登记它的包名。
    if (isTrialPackage(request)) setContentIdIssuer(processContentIdIssuer('local', await loadVanillaContentIds(getCurrentDataResourceLoader())));
    const signal = new AbortController().signal;
    // postMessage already isolates this worker's input from the editor.
    const snapshot = rundown;
    if (snapshot.roomLibrary) freezeForgeJson(snapshot.roomLibrary);
    const selectedRevision = JSON.stringify(resolveRundownEquipmentSources({weapons: mapRundownEquipmentReferences(snapshot)}, equipment));
    const {
        files,
        report,
        archive,
        persisted,
        equipment: shippedEquipment,
        contentIds,
        removedResources,
        resourceAttributions
    } = await exportMapPackage(snapshot, data, catalog, {
        ...request,
        equipment,
        icon,
        source,
        nativeCatalog,
        templates,
        language,
        progress: diagnostics.reference()
    }).catch((failure: unknown) => {
        throw locatedPackageFailure(failure, snapshot, equipment);
    });
    await diagnostics.run('validate', 1, async () =>
        buildPackageReview(files, report, shippedEquipment, persisted, data, catalog, snapshot, language, templates)
    );
    // The writer already verified and recorded the supplied source identities. Preserve its exact
    // finalized README install instructions and export language instead of reconstructing steps in the UI.
    const installation: ExportPackageInstallation = {
        kind: 'manager-package',
        document: 'README.md',
        instructions: exportInstallSection(files.text('README.md'), [t('mapPackageUi.installStepsHeading', {}, language)])
    };
    const refreshStep = diagnostics.start('refresh', 1);
    try {
        const latestCatalog = await loadRundownEquipmentCatalog(signal);
        if (!jsonEqual(latestCatalog, catalog)) throw Error(t('mapPackageUi.workshopDataChangedReturnAndRefreshThePreviewBef'));
        const latestItems = await new Promise<WorkshopEquipmentItem[]>((resolve, reject) => {
            refreshedEquipment = reply => {
                refreshedEquipment = undefined;
                if (reply.kind === 'equipment') resolve(reply.equipment);
                else {
                    const issue = rundownEquipmentIssue({issue: reply.equipmentIssue});
                    reject(issue ? new RundownEquipmentReferenceError(issue) : Error(reply.message));
                }
            };
            scope.postMessage({kind: 'read-equipment', rundown: {weapons: mapRundownEquipmentReferences(snapshot)}});
        });
        if (JSON.stringify(resolveRundownEquipmentSources({weapons: mapRundownEquipmentReferences(snapshot)}, latestItems)) !== selectedRevision)
            throw Error(t('mapPackageUi.workshopDataChangedReturnAndRefreshThePreviewBef'));
        refreshStep.finish();
    } catch (error) {
        refreshStep.fail();
        throw error;
    }
    if (!contentIds) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !contentIds`});
    return {archive, report, installation, contentIds, removedResources, resourceAttributions};
}
