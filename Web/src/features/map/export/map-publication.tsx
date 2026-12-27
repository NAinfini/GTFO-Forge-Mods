import {useState} from 'react';
import {selectPublication, type MapPublicationKind} from '../../../forge/publication-scope.ts';
import {projectPost} from '../../../shared/storage/project-library.ts';
import {fetchCommunityAccount} from '../../../shared/api/published-projects.ts';
import {endpoints, receiptWarningsSchema} from '../../../forge/api-contract.ts';
import {getSession} from '../../../shared/lib/session.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {notifyPublishWarnings} from '../../../shared/ui/publish-warnings.ts';
import {expeditionSourceId} from '../../../forge/map/map-expedition-source.ts';
import {Input, Textarea} from '../../../shared/ui/input.tsx';
import {assertForgeJson, isRecord} from '../../../forge/json.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {publicationStopped} from '../../../shared/storage/community-image.ts';
import {PublishConsentFields, consentOf, newConsentDraft, publishConsentWork, type ConsentDraft} from '../../../shared/editor/publish-consent.tsx';
import type {PublishConsent} from '../../../shared/api/community-publish.ts';
import type {ResourceRights} from '../../../forge/resource-rights.ts';
import {withoutImageData} from '../../../forge/published-content.ts';
import {equipmentReferenceKey} from '../../../forge/rundown-equipment-reference.ts';
import {mapRundownEquipmentReferences, projectEquipmentReferences} from '../../../forge/map/map-consumables.ts';
import {loadRundownEquipmentCatalog, loadRundownEquipment} from '../../../shared/storage/rundown-equipment.ts';
import {packageExportRequest, type MapPackageDraft, type PackageSubmission} from './map-package-dialog.tsx';
import {readPublicationPackIdentity} from '../../../forge/content-identity.ts';
import {notePublished} from '../../../shared/editor/export-receipt.ts';

type PublicationProject = ReturnType<typeof selectPublication>;
interface CheckedPublication {
    kind: MapPublicationKind;
    project: PublicationProject;
}
export interface PublisherSubmission extends CheckedPublication {
    title: string;
    description: string;
    sourceDocumentId?: string;
    replaces?: string;
    /** 每件本机资源公开时选的来源，编辑器写回作品。 */
    rights: Map<string, ResourceRights>;
}
function publicationSubmission(
    checked: CheckedPublication,
    title: string,
    description: string,
    sourceDocumentId: string | undefined,
    replaces: string,
    rights: Map<string, ResourceRights>
): PublisherSubmission {
    return {...checked, title, description, ...(sourceDocumentId ? {sourceDocumentId} : {}), ...(replaces ? {replaces} : {}), rights};
}
export interface MapPublicationDraft {
    title: string;
    description: string;
    consent: ConsentDraft;
}
export function createMapPublicationDraft(rundown: MapRundown, expeditionId?: string): MapPublicationDraft {
    return {
        title: expeditionId ? (rundown.expeditions.find(entry => entry.id === expeditionId)?.project.name ?? rundown.name) : rundown.name,
        description: rundown.description ?? '',
        consent: newConsentDraft()
    };
}
const publicationScope = (rundown: MapRundown, expeditionId?: string) =>
    expeditionId ? rundown.expeditions.find(entry => entry.id === expeditionId)?.project : rundown;

/** 这个工程已经发布过就覆盖原来那一件：作品没有版本，自己的作品按工程身份找到。 */
async function publishedShare(kind: MapPublicationKind, sourceDocumentId: string, signal: AbortSignal): Promise<string> {
    const {shares} = await fetchCommunityAccount(signal);
    return shares.find(row => row.kind === kind && row.source_document_id === sourceDocumentId)?.id ?? '';
}

/** Fields are mounted below the community choice in the shared export confirmation step. */
export function MapPublicationFields({
    draft,
    expeditionId,
    rundown
}: {
    draft: MapPublicationDraft;
    documentId: string;
    expeditionId?: string;
    rundown: MapRundown;
}) {
    const [value, setValue] = useState({...draft});
    const scope = publicationScope(rundown, expeditionId);
    const change = (key: 'title' | 'description', next: string) => {
        draft[key] = next;
        setValue({...draft});
    };
    return (
        <div className="grid gap-3" data-map-publication-fields="">
            {scope ? (
                <PublishConsentFields draft={draft.consent} project={scope} />
            ) : (
                <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {t('map.projectMissing')}
                </p>
            )}
            <label className="grid gap-1 text-ui-sm">
                {t('mapPublication.title')}
                <Input value={value.title} required onChange={event => change('title', event.currentTarget.value)} />
            </label>
            <label className="grid gap-1 text-ui-sm">
                {t('mapPublication.description')}
                <Textarea value={value.description} maxLength={2000} onChange={event => change('description', event.currentTarget.value)} />
            </label>
        </div>
    );
}

/** Publication reads the pool and everything the levels hold, because the work carries a copy of them. */
function mapPublicationEquipmentReferences(rundown: MapRundown) {
    const references = new Map(mapRundownEquipmentReferences(rundown).map(reference => [equipmentReferenceKey(reference), reference]));
    for (const entry of rundown.expeditions)
        for (const reference of projectEquipmentReferences(entry.project)) references.set(equipmentReferenceKey(reference), reference);
    return [...references.values()];
}

/** Publish exactly the scoped, checked snapshot; server checks and save failures reject into ExportStepper. */
/** 发布带上的游戏包：与「下载游戏包」同一个导出器按 Rundown 上存的安装包信息打出来。 */
export interface MapPublicationPackage {
    draft: MapPackageDraft;
    build: () => Promise<Pick<PackageSubmission, 'archive' | 'contentIds'>>;
}
export async function publishMap(
    rundown: MapRundown,
    documentId: string,
    expeditionId: string | undefined,
    draft: MapPublicationDraft,
    signal: AbortSignal,
    pack: MapPublicationPackage
): Promise<PublisherSubmission> {
    if (!draft.title.trim()) throw Error(t('mapExport.titleRequired'));
    // 安装包信息没填好时，按导出同一句原因拒绝。
    packageExportRequest(pack.draft.fields);
    const packageIdentity = readPublicationPackIdentity(pack.draft.fields.identity);
    const session = await getSession(true, {strict: true});
    if (!session) throw Error(t('mapPublication.login'));
    signal.throwIfAborted();
    const kind: MapPublicationKind = expeditionId ? 'map' : 'rundown',
        sourceDocumentId = expeditionId ? expeditionSourceId(expeditionId) : documentId;
    const snapshot = structuredClone(rundown),
        scope: MapProject | MapRundown = expeditionId ? (snapshot.expeditions.find(entry => entry.id === expeditionId)?.project ?? snapshot) : snapshot;
    if (expeditionId && scope === snapshot) throw Error(t('map.projectMissing'));
    consentOf(draft.consent);
    if (expeditionId && snapshot.packageSettings?.menuMode === 'mtfo') throw Error(t('mapExport.mtfoPublishRundown'));
    const references = mapPublicationEquipmentReferences(snapshot);
    const catalog = await loadRundownEquipmentCatalog(signal),
        equipment = await loadRundownEquipment(catalog, {weapons: references}, signal);
    signal.throwIfAborted();
    // Fail on missing equipment before uploading.
    selectPublication(snapshot, {kind, expeditionId}, equipment);
    let publishedResources: string[] = [],
        rights = new Map<string, ResourceRights>();
    const replaces = await publishedShare(kind, sourceDocumentId, signal);
    try {
        // 关卡用到的本机图片、声音、动作与导入模型先一起公开，作品只带引用。
        let consent: PublishConsent;
        if (expeditionId) {
            const entry = snapshot.expeditions.find(row => row.id === expeditionId);
            if (!entry) throw Error(t('map.projectMissing'));
            const prepared = await publishConsentWork(draft.consent, entry.project, session.csrf, signal);
            entry.project = prepared.project;
            publishedResources = prepared.completed;
            consent = prepared.consent;
            rights = prepared.rights;
        } else {
            const prepared = await publishConsentWork(draft.consent, snapshot, session.csrf, signal);
            Object.assign(snapshot, prepared.project);
            publishedResources = prepared.completed;
            consent = prepared.consent;
            rights = prepared.rights;
        }
        const {archive, contentIds} = await pack.build();
        signal.throwIfAborted();
        if (kind === 'rundown') snapshot.contentIds = contentIds;
        const project = withoutImageData(selectPublication(snapshot, {kind, expeditionId}, equipment));
        const checked: CheckedPublication = {kind, project};
        const response = await projectPost(endpoints.community + '/check', checked, session.user.id, signal);
        assertForgeJson(response, 'publication check response');
        if (!isRecord(response) || !isRecord(response.checks) || !Array.isArray(response.checks.checks)) throw Error(t('mapPublication.loadFailed'));
        const submission = publicationSubmission(checked, draft.title.trim(), draft.description, sourceDocumentId, replaces, rights);
        const result = await projectPost(
            endpoints.community + '/shares',
            {...submission, packageIdentity, contentPackage: {archive}, ...consent},
            session.user.id,
            signal
        );
        if (!isRecord(result) || typeof result.id !== 'string') throw Error(t('mapPublication.loadFailed'));
        notePublished({id: result.id, kind});
        notifyPublishWarnings(receiptWarningsSchema.parse(result));
        return submission;
    } catch (error) {
        throw publicationStopped(draft.title, publishedResources, error);
    }
}
