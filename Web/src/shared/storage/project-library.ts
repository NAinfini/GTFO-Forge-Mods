import {loadRoomSources} from '../../forge/room/room-library-sources.ts';
import {verifyMapRoomLibrary} from '../../forge/map/map-room-library.ts';
import {decodeRoomArchive, writeRoomArchiveValue} from '../../forge/room/room-library-model.ts';
import {toRundownDocument, parseRundown, validateRundown} from '../../forge/map/map-rundown.ts';
import {persistMapDocument} from '../../forge/map/map-room-references.ts';
import {assertProjectFileSize} from './project-file.ts';
import {equipmentProjectSchema} from '../../forge/equipment/workshop-data.ts';
import {parseProject, readMapProject} from '../../forge/map/map-project.ts';
import {requestJson, ApiError} from '../api/api.ts';
import {errorBody} from '../api/response-error.ts';
import {endpoints, isAuthoringProjectKind, type ProjectKind, type ProjectPublicationVersion} from '../../forge/api-contract.ts';
import {submitPublication} from '../api/publish-job.ts';
import {getSession} from '../lib/session.ts';
import {preloadMapLevelData} from '../lib/map-level-data.ts';
import {t} from '../i18n/i18n.ts';
import {readGraphDocument} from '../../forge/graph-document.ts';
import {isBehaviorModule} from '../../forge/behavior-module.ts';
import {sharedRoomRoot, loadEnemySources, validateAuthoringProject} from '../../forge/authoring-projects.ts';
import {authoringProjectId} from '../../forge/authoring-project-id.ts';
import {verifyModelPublicationSources} from '../../forge/published-project-source.ts';
import {workOriginOf, type WorkOrigin} from '../../forge/published-project-identity.ts';
import {readPublicationMetadata, type PublishedProjectMetadata} from '../../forge/publication-metadata.ts';
import {isRecord, errorMessage} from '../../forge/json.ts';
import {sha256Bytes} from '../../forge/lib/hash.ts';
import {readComposedModel, sealComposedModel, verifyComposedModel} from '../../forge/composed-model.ts';
import {isProjectKind} from './project-kinds.ts';
import {formatVersion} from '../../forge/forge-version.ts';
export type LibraryProject = {
    id: string;
    kind: ProjectKind;
    name: string;
    project: unknown;
    sourceDocumentId?: string;
    owner?: string;
    error?: string;
    origin?: WorkOrigin;
};
/** 一类条目的只读预览：归条目所属的功能，由调用方传进项目中心与发布选择器。Mounts a read-only preview; returns its disposer. */
export type ProjectPreview = (host: HTMLElement, item: LibraryProject) => () => void;
const projectJson = (value: unknown) => {
    const json = JSON.stringify(value);
    if (!json) throw Error(t('projects.invalid'));
    return json;
};
export function publishedCopies(item: LibraryProject, shares: ProjectPublicationVersion[]) {
    const documentId = item.kind === 'model' ? readComposedModel(item.project).reference.id : authoringProjectId(item.kind, item.project),
        sourceDocumentId = item.sourceDocumentId ?? item.id;
    return shares.filter(row => row.kind === item.kind && (documentId ? row.document_id === documentId : row.source_document_id === sourceDocumentId));
}
export function projectsFromData(data: unknown): LibraryProject[] {
    const text = projectJson(data);
    assertProjectFileSize(new TextEncoder().encode(text).byteLength, 'library');
    if (!isRecord(data)) throw Error(t('projects.invalid'));
    if (data.format === 'gtfo-forge-behavior') {
        const project = readGraphDocument(data);
        return [{id: project.id, kind: isBehaviorModule(project) ? ('behavior-module' as const) : ('behavior' as const), name: project.name, project}];
    }
    if (data.format === 'gtfo-forge-room-library') {
        const archive = decodeRoomArchive(data),
            root = sharedRoomRoot(archive);
        return [{id: root.reference.id, kind: 'room', name: root.document.name, project: archive}];
    }
    if (data.schemaVersion === formatVersion && isRecord(data.reference) && typeof data.reference.id === 'string' && data.reference.id.startsWith('model:')) {
        const model = readComposedModel(data);
        return [{id: model.reference.id, kind: 'model', name: model.name, project: model}];
    }
    if (data.format === 'forge-enemy-definition-draft' && typeof data.id === 'string' && typeof data.name === 'string')
        return [{id: data.id, kind: 'enemy', name: data.name, project: data}];
    if (data.format === 'infini-gtfo-rundown') {
        const id = crypto.randomUUID();
        try {
            const project = parseRundown(text);
            return [{id, kind: 'rundown', name: project.name, project}];
        } catch (error) {
            return [
                {
                    id,
                    kind: 'rundown',
                    name: typeof data.name === 'string' ? data.name : t('map.unreadableRundownName'),
                    project: data,
                    error: errorMessage(error)
                }
            ];
        }
    }
    const workshop = equipmentProjectSchema.safeParse(data);
    // 没有内在文档身份的单文件每次导入都是一件新作品；不能让所有文件共享 "project" 而互相覆盖发布。
    if (workshop.success) return [{id: crypto.randomUUID(), kind: 'weapon', name: workshop.data.name, project: workshop.data}];
    if (data.format === 'gtfo-forge-map') {
        const project = parseProject(text);
        return [{id: crypto.randomUUID(), kind: 'map', name: project.name, project}];
    }
    throw Error(t('projects.invalid'));
}
export async function projectSession(owner?: string) {
    const session = await getSession(true, {strict: true});
    if (!session || (owner && session.user.id !== owner)) throw Error(t('projects.changed'));
    return session;
}
export async function projectPost(url: string, body: unknown, owner?: string, signal?: AbortSignal) {
    if (!isRecord(body)) throw Error(t('projects.invalid'));
    let payload: Record<string, unknown> = structuredClone(body);
    signal?.throwIfAborted();
    const account = await projectSession(owner);
    signal?.throwIfAborted();
    const kind = typeof payload.kind === 'string' && isProjectKind(payload.kind) ? payload.kind : null;
    if (!kind) throw Error(t('projects.invalid'));
    const field = payload.project !== undefined ? 'project' : 'data',
        input = payload[field];
    if (kind === 'rundown') {
        const value = validateRundown(input);
        await verifyMapRoomLibrary(value, await loadRoomSources({signal}));
        payload = {...payload, [field]: toRundownDocument(value)};
    } else if (kind === 'map') {
        const value = readMapProject(input, 'community map publication');
        await verifyMapRoomLibrary(value, await loadRoomSources({signal}));
        payload = {...payload, [field]: persistMapDocument(value)};
    } else if (kind === 'room') {
        // 房间条目的载荷与下载端、存档走同一种写法：存档行写法。服务端与下载端因此读同一份字节。
        const archive = await validateAuthoringProject('room', input, {roomSources: () => loadRoomSources({signal})});
        payload = {...payload, [field]: writeRoomArchiveValue(archive)};
    } else if (kind === 'model') payload = {...payload, [field]: await verifyComposedModel(input)};
    else if (kind === 'behavior' || kind === 'behavior-module')
        payload = {
            ...payload,
            [field]: await validateAuthoringProject(kind, input, {roomSources: () => loadRoomSources({signal}), enemySources: () => loadEnemySources(signal)})
        };
    else if (kind === 'enemy')
        payload = {
            ...payload,
            [field]: await validateAuthoringProject('enemy', input, {
                roomSources: () => loadRoomSources({signal}),
                enemySources: () => loadEnemySources(signal)
            })
        };
    else payload = {...payload, [field]: equipmentProjectSchema.parse(input)};
    await verifyModelPublicationSources(kind, payload[field]);
    const session = await projectSession(account.user.id);
    signal?.throwIfAborted();
    try {
        return await submitPublication(url, payload, session.csrf, signal);
    } catch (error) {
        if (url === endpoints.community + '/check' && error instanceof ApiError && error.code === 'INVALID_PROJECT') {
            const report = await errorBody(error.response);
            if (isRecord(report) && isRecord(report.error) && typeof report.error.detail === 'string')
                error.message += '\n' + report.error.detail.slice(0, 1000);
        }
        throw error;
    }
}
/** A community publication as downloaded: the validated project and its exact response text.
 *  Publication checks hash that text. A read-only preview trusts the server's publication check bound to the entry's hash:
 *  bytes that do not match it are refused, and the room and authoring checks are not run again here (import runs them). */
export async function communityPublication(
    id: string,
    expectedKind?: string,
    signal?: AbortSignal,
    download = false,
    preview = false
): Promise<{item: LibraryProject; payload: string}> {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error(t('projects.invalid'));
    // One metadata request per read, shared by the receipt, the kind and a model's origin.
    let metadataRequest: Promise<PublishedProjectMetadata> | undefined;
    const metadata = () => (metadataRequest ??= requestJson(endpoints.community + '/shares/' + id + '/metadata', {signal}, readPublicationMetadata));
    const receipt = preview ? await metadata() : undefined;
    expectedKind ??= (await metadata()).kind;
    const response = await fetch(endpoints.community + '/shares/' + id + '/download' + (download ? '?download=1' : ''), {
        credentials: 'same-origin',
        cache: 'no-store',
        signal
    });
    const bytes = await (response.ok ? response : response.clone()).arrayBuffer();
    if (receipt && response.ok && (bytes.byteLength !== receipt.checks.bytes || (await sha256Bytes(bytes)) !== receipt.checks.sha256))
        throw Error(t('publishedProjects.receiptMismatch'));
    let payload: string, data: unknown;
    // Preserve every valid UTF-8 byte on re-encoding: BOMs remain visible to JSON.parse,
    // and malformed UTF-8 must not be silently replaced before the receipt check.
    try {
        payload = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
        data = JSON.parse(payload);
    } catch {
        throw new ApiError(response, response.ok ? 'INVALID_RESPONSE' : 'REQUEST_FAILED');
    }
    if (!response.ok) {
        const error = isRecord(data) && isRecord(data.error) ? data.error : null;
        throw new ApiError(
            response,
            typeof error?.code === 'string' ? error.code : 'REQUEST_FAILED',
            typeof error?.requestId === 'string' ? error.requestId : undefined
        );
    }
    // 读地图与 Rundown 要校验原版关卡：社区页只预载核心数据，这里补齐（与地图编辑器同一个入口）。
    if (expectedKind === 'map' || expectedKind === 'rundown') await preloadMapLevelData(signal);
    const projects = projectsFromData(data);
    if (projects.length !== 1) throw Error(t('projects.invalid'));
    let project = projects[0];
    if (!project) throw Error(t('projects.invalid'));
    if (project.error) throw Error(project.error);
    if (!preview && (project.kind === 'map' || project.kind === 'rundown')) {
        const document = project.kind === 'map' ? parseProject(projectJson(project.project)) : validateRundown(project.project);
        await verifyMapRoomLibrary(document, await loadRoomSources({signal}));
        project = {...project, project: document};
    }
    if (project.kind === 'model') {
        project = {...project, project: await verifyComposedModel(project.project), origin: workOriginOf(await metadata())};
    }
    if (expectedKind && project.kind !== expectedKind) throw Error(t('projects.invalid'));
    if (!preview && isAuthoringProjectKind(project.kind))
        project = {
            ...project,
            project: await validateAuthoringProject(project.kind, project.project, {
                roomSources: () => loadRoomSources({signal}),
                enemySources: () => loadEnemySources(signal)
            })
        };
    signal?.throwIfAborted();
    return {item: {...project, id}, payload};
}
export async function communityProject(id: string, expectedKind?: string, signal?: AbortSignal, download = false, preview = false): Promise<LibraryProject> {
    return (await communityPublication(id, expectedKind, signal, download, preview)).item;
}
/** 下载社区模型：存成 `模型名.model.forge` 备份，在模型工坊导入。根换成新的本机作品，写上署名。 */
export async function downloadModelBackup(item: LibraryProject) {
    if (item.kind !== 'model') throw Error(t('projects.invalid'));
    if (item.error) throw Error(item.error);
    const original = await verifyComposedModel(item.project);
    const model = item.origin
        ? await sealComposedModel({
              ...structuredClone(original),
              reference: {id: 'model:' + crypto.randomUUID(), revision: '0'.repeat(64)},
              origin: structuredClone(item.origin)
          })
        : original;
    const {downloadWorkBackup} = await import('./all-backup.ts');
    await downloadWorkBackup({kind: 'model', model}, item.name);
}
