import {Matrix4, type Object3D} from 'three';
import {useEffect, useMemo, useState} from 'react';
import {flattenComposedModel, nestedModelAppearance, type ModelPartAppearance, type NativeModelSource} from '../../../forge/composed-model.ts';
import type {ModelAssemblyHost, ModelAttachment} from '../../../forge/model-assembly.ts';
import type {ResourceTransform} from '../../../forge/resource-contracts.ts';
import {loadNativeModelParts, modelLibrarySourcePart} from '../../../forge/model-parts-library.ts';
import {nativeHierarchyIdentity} from './model-hierarchy.ts';
import {modelPartSourceName, useModelPartNames} from './model-part-copy.ts';
import {modelMatrixToPreview} from './model-preview-matrix.ts';
import {importedModelPreviewFile} from '../imported-model-scene.ts';
export {modelMatrixToPreview} from './model-preview-matrix.ts';

// Synchronous host previews require geometry before their first call; names load independently.
await loadNativeModelParts();

/** `appearance` is the leaf's authored colour and glow; host previews paint it with `paintModelPart`, as the game does. */
interface ModelAttachmentPreviewPart {
    file: string;
    revision: string;
    matrix: number[];
    appearance?: ModelPartAppearance;
}
export interface ModelAttachmentPreviewAssembly {
    id: string;
    name: string;
    host: ModelAssemblyHost;
    transform: ResourceTransform;
    parts: ModelAttachmentPreviewPart[];
    missingParts: number;
}

/** Preview files of vanilla room parts, read once when a model that holds some is first drawn. */
let roomPartFiles: ReadonlyMap<string, {file: string; revision: string}> | null = null,
    roomPartLoad: Promise<void> | null = null;
function ensureRoomPartFiles(onReady: () => void) {
    roomPartLoad ??= import('../../../forge/room/room-library-sources.ts')
        .then(async module => {
            roomPartFiles = await module.loadRoomPartPreviews();
        })
        .catch((error: unknown) => {
            // 没读到：这些零件按缺失计数（`missingParts`），下次打开预览时重读；原因记下来，不悄悄吞掉。
            console.error(error);
            roomPartLoad = null;
        });
    void roomPartLoad.then(onReady);
}

/** Expand locked model sources for editor previews without asking the runtime-binding gate used by game export. */
export function modelAttachmentPreviewAssemblies(
    attachments: readonly ModelAttachment[],
    space: 'gltf-right-handed-meters' | 'unity-left-handed-meters' = 'gltf-right-handed-meters'
): ModelAttachmentPreviewAssembly[] {
    return attachments.map(attachment => {
        const flatModel = attachment.source.kind === 'composed' ? flattenComposedModel(attachment.source.snapshot) : null;
        const roomRows = (flatModel?.roomParts ?? []).flatMap(part => {
            const found = roomPartFiles?.get(part.locator.assetId),
                appearance = nestedModelAppearance(attachment.appearance, part.appearance);
            return found
                ? [
                      {
                          file: found.file,
                          revision: found.revision,
                          matrix: space === 'gltf-right-handed-meters' ? modelMatrixToPreview(part.matrix) : [...part.matrix],
                          ...(appearance ? {appearance} : {})
                      }
                  ]
                : [];
        });
        // An imported model is found through the same file and revision address: this device's library, else the community by id, else a box of its snapshot's size.
        const importedRows = (flatModel?.importedParts ?? []).map(part => {
            const appearance = nestedModelAppearance(attachment.appearance, part.appearance);
            return {
                file: importedModelPreviewFile(part.resource, part.snapshot?.size),
                revision: part.resource.revision,
                matrix: space === 'gltf-right-handed-meters' ? modelMatrixToPreview(part.matrix) : [...part.matrix],
                ...(appearance ? {appearance} : {})
            };
        });
        const rows: {source: NativeModelSource; matrix: Matrix4; appearance?: ModelPartAppearance}[] =
            attachment.source.kind === 'native'
                ? [{source: attachment.source, matrix: new Matrix4(), ...(attachment.appearance ? {appearance: attachment.appearance} : {})}]
                : flatModel!.parts.map(part => {
                      const appearance = nestedModelAppearance(attachment.appearance, part.appearance);
                      return {
                          source: {kind: 'native' as const, resource: part.resource, locator: part.locator, selection: part.selection},
                          matrix: new Matrix4().fromArray(part.matrix),
                          ...(appearance ? {appearance} : {})
                      };
                  });
        const parts = [
            ...rows.flatMap(row => {
                const found = modelLibrarySourcePart(row.source)?.preview;
                return found
                    ? [
                          {
                              file: found.model,
                              revision: found.revision,
                              matrix: space === 'gltf-right-handed-meters' ? modelMatrixToPreview(row.matrix.elements) : [...row.matrix.elements],
                              ...(row.appearance ? {appearance: row.appearance} : {})
                          }
                      ]
                    : [];
            }),
            ...roomRows,
            ...importedRows
        ];
        const name = attachment.source.kind === 'composed' ? attachment.source.snapshot.name : modelPartSourceName(attachment.source);
        return {
            id: attachment.id,
            name,
            host: structuredClone(attachment.host),
            transform: structuredClone(attachment.transform),
            parts,
            missingParts: rows.length + (flatModel?.roomParts.length ?? 0) + importedRows.length - parts.length
        };
    });
}

/** Subscribe to label updates while synchronous geometry is already available. */
export function useModelAttachmentPreviews(
    attachments: readonly ModelAttachment[],
    space: 'gltf-right-handed-meters' | 'unity-left-handed-meters' = 'gltf-right-handed-meters'
) {
    const naming = useModelPartNames();
    const [roomFilesReady, setRoomFilesReady] = useState(roomPartFiles !== null);
    const holdsRoomParts = useMemo(
        () => attachments.some(row => row.source.kind === 'composed' && flattenComposedModel(row.source.snapshot).roomParts.length > 0),
        [attachments]
    );
    useEffect(() => {
        if (holdsRoomParts && !roomFilesReady) ensureRoomPartFiles(() => setRoomFilesReady(roomPartFiles !== null));
    }, [holdsRoomParts, roomFilesReady]);
    const assemblies = useMemo(() => modelAttachmentPreviewAssemblies(attachments, space), [attachments, space, naming.status, naming.data, roomFilesReady]);
    return {status: naming.status, assemblies};
}

/** Published GLBs wrap the exact native root in one scene node; paths start at that native root, as the runtime does. */
function publishedPreviewRoot(container: Object3D): Object3D {
    const scene = container.userData.workshopPart ? (container.children[0] ?? container) : container;
    return scene.children.length === 1 ? scene.children[0]! : scene;
}
/**
 * The preview node that is the native transform named by `path` (and `indices` when given). The identity a node carries is
 * the whole address, so the node is found by that identity anywhere below the native root: a published model keeps only the
 * skeleton it draws, and its glTF tree need not repeat every native intermediate transform. The same transform carried by
 * more than one preview node (a second skeleton copy in the file) resolves to the first; two different transforms never do.
 */
export function resolveRigidPreviewPath(container: Object3D, path: readonly string[], indices?: readonly number[]): Object3D | null {
    if (indices && indices.length !== path.length) return null;
    if (!path.length) return container;
    const wanted = path.join('/'),
        matches: {node: Object3D; key: string}[] = [];
    publishedPreviewRoot(container).traverse(candidate => {
        const identity = nativeHierarchyIdentity(candidate);
        if (identity?.path === wanted && (!indices || identity.indices.every((index, at) => index === indices[at])))
            matches.push({node: candidate, key: identity.indices.join('.')});
    });
    return matches.length && matches.every(match => match.key === matches[0]!.key) ? matches[0]!.node : null;
}
