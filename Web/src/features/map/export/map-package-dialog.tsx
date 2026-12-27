import {DataBlockIdentityError} from '../../../forge/content-pack.ts';
import {rundownEquipmentIssue, RundownEquipmentReferenceError} from '../../../forge/rundown-equipment-reference.ts';
import {EquipmentPackageValidationError} from '../../workshop/package-writer.ts';
import {noteExportRemovedResources, noteExportDependencies, noteExportFile, noteExportPackageInstallation} from '../../../shared/editor/export-receipt.ts';
import type {ExportPackageInstallation} from '../../../forge/package-documents.ts';
import {useState} from 'react';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {Checkbox} from '../../../shared/ui/checkbox.tsx';
import {downloadPackZip} from '../../../shared/editor/export-file.ts';
import {readPublicationPackIdentity, type StoredPackIdentity} from '../../../forge/content-identity.ts';
import {contentPackZipFilename} from '../../../forge/content-pack-transport.ts';
import {drawPackageIcon} from '../../../shared/render/map-logo.ts';
import type {NativeGameCatalog} from '../../../forge/map/map-native-types.ts';
import type {NativeBlock, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {rundownPackageError, rundownPackageInfo} from '../../../forge/map/rundown-package.ts';
import {loadRundownEquipmentCatalog, loadRundownEquipment} from '../../../shared/storage/rundown-equipment.ts';
import type {MapPackageResult} from '../map-package.ts';
import type {MapExportStage, MapExportWorkerRequest} from './map-export-worker.ts';
import {runMapExportWorker, restoreMapExportFailure} from './map-export-worker-client.ts';
import {installForReload, shareHostWithWorker} from '../../../shared/desktop-ports.ts';
import {desktopHost, inWorkshop} from '../../../shared/desktop-host.ts';

declare global {
    interface Window {
        showSaveFilePicker?: (options: {
            suggestedName: string;
            startIn: string | FileSystemHandle;
            types: {description: string; accept: Record<string, string[]>}[];
        }) => Promise<FileSystemFileHandle>;
    }
}

/** 打包要用的安装包信息，全部来自 Rundown 上存的那一份（`rundownPackageInfo`）。身份还不合格时为 null，`problem` 是要给作者看的原因。 */
export interface PackageExportFields {
    identity: StoredPackIdentity | null;
    problem: string | null;
    websiteUrl: string;
    readme: string | null;
}
/** `kind` is what the package carries: a whole Rundown, or one level ('map'); it picks the default icon. `saveAs` (website), `reload` and
 *  `ask` (local workshop) are the choices made inside the export dialog or by the page command. */
export interface MapPackageDraft {
    kind: 'rundown' | 'map';
    fields: PackageExportFields;
    icon: Uint8Array<ArrayBuffer> | null;
    saveAs: boolean;
    /** Direct reload in the local workshop: installed into this profile and handed to its game; not recorded as an export (the version
     *  stays where it was). */
    reload?: {profile: string};
    /** In the local workshop: false saves the package into the workshop's exports folder without the save dialog (a page command). */
    ask: boolean;
}
export interface PackageSubmission {
    archive: Uint8Array<ArrayBuffer>;
    filename: string;
    snapshot: MapRundown;
    report: MapPackageResult['report'];
    installation: ExportPackageInstallation;
    /** The stable-id ledger the build used; the editor stores it back in the work document. */
    contentIds: NonNullable<MapRundown['contentIds']>;
    removedResources: MapPackageResult['removedResources'];
    resourceAttributions: MapPackageResult['resourceAttributions'];
}
export interface PackageSubmitOptions {
    rundown: MapRundown;
    source: NativeBlock | null;
    nativeCatalog: NativeGameCatalog | null;
    templates: NativeRoomTemplate[];
    request: ReturnType<typeof packageExportRequest>;
    icon: Uint8Array<ArrayBuffer>;
    signal: AbortSignal;
}

export function packageExportRequest(fields: PackageExportFields) {
    if (!fields.identity) throw Error(t(fields.problem ?? 'mapExport.package.authorMissing'));
    const identity = readPublicationPackIdentity(fields.identity);
    return {
        name: identity.name,
        team: identity.team,
        displayName: identity.displayName,
        extraDependencies: [...(identity.extraDependencies ?? [])],
        version: identity.version,
        description: identity.description!,
        websiteUrl: fields.websiteUrl,
        readme: fields.readme?.trim() ? fields.readme : null
    };
}
/** 封面在 Rundown 里存成 256×256 的 PNG 数据地址；打包要的是字节。 */
function coverBytes(cover: string): Uint8Array<ArrayBuffer> {
    const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(cover);
    if (!match) throw Error(t('mapExport.iconFailed'));
    return Uint8Array.from(atob(match[1]!), char => char.charCodeAt(0));
}
/** 每次导出时现读 Rundown 上的安装包信息，所以在概览里改了以后重新导出就是新的；导出窗口自己的选择在 `ui` 里。`reload`：
 *  直接热加载，身份用上次导出的版本（`reloadIdentity`），装进 `ui.profile`。 */
export function createMapPackageDraft(rundown: MapRundown, kind: MapPackageDraft['kind'], ui: MapPackageUi, reload = false): MapPackageDraft {
    const info = rundownPackageInfo(rundown);
    const identity = reload ? info.reloadIdentity : info.identity;
    const problem = identity
        ? null
        : !info.author
          ? 'mapExport.package.authorMissing'
          : rundownPackageError('author', info.author) || rundownPackageError('name', info.name)
            ? 'mapExport.package.nameInvalid'
            : 'mapExport.package.versionUsed';
    return {
        kind,
        fields: {identity, problem, websiteUrl: info.websiteUrl, readme: info.readme},
        icon: info.icon ? coverBytes(info.icon) : null,
        saveAs: ui.saveAs,
        ask: ui.ask,
        ...(reload ? {reload: {profile: ui.profile ?? ''}} : {})
    };
}

async function defaultMapPackageIcon(title: string, kind: MapPackageDraft['kind']): Promise<Uint8Array<ArrayBuffer>> {
    const canvas = document.createElement('canvas');
    drawPackageIcon(canvas, title, kind);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw Error(t('mapExport.iconFailed'));
    return new Uint8Array(await blob.arrayBuffer());
}

/** Errors reject into the shared ExportStepper's visible confirmation notice. */
async function submitPackageExport({signal, ...options}: PackageSubmitOptions, onProgress?: (stage: MapExportStage) => void): Promise<PackageSubmission> {
    signal.throwIfAborted();
    onProgress?.('equipment');
    const catalog = await loadRundownEquipmentCatalog(signal),
        equipment = await loadRundownEquipment(catalog, options.rundown, signal);
    signal.throwIfAborted();
    const request: MapExportWorkerRequest = {...options, kind: 'export', catalog, equipment, language: getLanguage()};
    const submission = await runMapExportWorker(request, signal, {
        createWorker: () => shareHostWithWorker(new Worker(new URL('./map-export-worker.ts', import.meta.url), {type: 'module', name: 'map-package-export'})),
        readEquipment: data => loadRundownEquipment(catalog, data.rundown, signal),
        progress: onProgress,
        workerFailure: () => t('mapExport.workerFailed'),
        messageDecodeFailure: () => t('mapExport.workerMessageDecodeFailed'),
        failure: data =>
            restoreMapExportFailure(data, {
                identity: failure => new DataBlockIdentityError(failure.conflicts!),
                equipment: failure => new EquipmentPackageValidationError(failure.issues!),
                reference: failure => {
                    const issue = rundownEquipmentIssue({issue: failure.equipmentIssue});
                    return issue ? new RundownEquipmentReferenceError(issue) : null;
                }
            })
    });
    signal.throwIfAborted();
    return {...submission, filename: contentPackZipFilename({pack: options.request.team + '-' + options.request.name, version: options.request.version})};
}

export async function savePackageSubmission(submission: PackageSubmission, saveAs: boolean, ask = true): Promise<void> {
    // The local workshop saves the file itself: where the author picks, or (a page command) into its exports folder.
    const host = desktopHost();
    if (host) {
        const path = await host.saveFile(submission.archive, submission.filename, ask);
        if (path === null) throw Error(t('mapPackageUi.saveCancelled'));
        noteExportFile(path);
        return;
    }
    if (saveAs && window.showSaveFilePicker) {
        try {
            const handle = await window.showSaveFilePicker({
                suggestedName: submission.filename,
                startIn: 'downloads',
                types: [{description: 'Mod ZIP', accept: {'application/zip': ['.zip']}}]
            });
            const stream = await handle.createWritable();
            await stream.write(submission.archive);
            await stream.close();
            noteExportFile(handle.name);
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') throw Error(t('mapPackageUi.saveCancelled'));
            throw error;
        }
    } else {
        await downloadPackZip(submission.archive, submission.filename);
    }
}

/** 安装包信息在「方式」一步的摘要与 Rundown 概览里改；这里是导出自己的选项：另存为（网站）、直接热加载装进的档案，
 *  以及页面命令不弹保存框（`ask` false）。 */
export interface MapPackageUi {
    saveAs: boolean;
    profile: string | null;
    ask: boolean;
}
export function MapPackageOptions({ui}: {ui: MapPackageUi}) {
    const [saving, setSaving] = useState(ui.saveAs);
    return (
        <div className="grid gap-3" data-map-package-fields="">
            {typeof window !== 'undefined' && window.showSaveFilePicker && !inWorkshop() && (
                <label className="flex items-center gap-2 text-ui-sm">
                    <Checkbox
                        checked={saving}
                        aria-label={t('mapPackageUi.saveZipAs')}
                        onCheckedChange={checked => {
                            ui.saveAs = checked === true;
                            setSaving(ui.saveAs);
                        }}
                    />
                    {t('mapPackageUi.saveZipAs')}
                </label>
            )}
        </div>
    );
}

/** 打出地图 / Rundown 游戏包：下载到本机与发布到社区用的是同一份。 */
export async function buildMapPackage(
    options: Omit<PackageSubmitOptions, 'request' | 'icon'>,
    draft: MapPackageDraft,
    onProgress?: (stage: MapExportStage) => void
): Promise<PackageSubmission> {
    return submitPackageExport(
        {...options, request: packageExportRequest(draft.fields), icon: draft.icon ?? (await defaultMapPackageIcon(options.rundown.name, draft.kind))},
        onProgress
    );
}
export async function deliverMapPackage(
    submission: PackageSubmission,
    draft: MapPackageDraft,
    onProgress?: (stage: MapExportStage) => void
): Promise<MapRundown> {
    onProgress?.('download');
    noteExportDependencies(submission.report.package.dependencies);
    noteExportRemovedResources(submission.removedResources);
    noteExportPackageInstallation(submission.installation);
    if (draft.reload) await installForReload(submission.archive, submission.filename, draft.reload.profile, submission.report.package.dependencies);
    else await savePackageSubmission(submission, draft.saveAs, draft.ask);
    return submission.snapshot;
}
