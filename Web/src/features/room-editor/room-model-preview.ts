import type {RoomModelAttachment} from '../../forge/model-assembly.ts';
import {useMemo} from 'react';
import {useModelAttachmentPreviews, type ModelAttachmentPreviewAssembly} from '../../shared/render/model-attachment/model-attachment-preview.ts';
import type {RoomSceneModel, RoomScenePart} from './room-editor-scene.ts';

export function useRoomModelPreview(attachments: readonly RoomModelAttachment[]) {
    const {status, assemblies} = useModelAttachmentPreviews(attachments);
    return useMemo(() => ({status, ...previewScene(assemblies)}), [status, assemblies]);
}

function previewScene(assemblies: readonly ModelAttachmentPreviewAssembly[]): {parts: RoomScenePart[]; models: RoomSceneModel[]; missingParts: number} {
    const parts: RoomScenePart[] = [],
        models: RoomSceneModel[] = [];
    let missingParts = 0;
    for (const assembly of assemblies) {
        missingParts += assembly.missingParts;
        assembly.parts.forEach((part, index) => {
            const id = 'room-decoration:' + assembly.id + ':' + index,
                assetId = 'room-model:' + part.file + '@' + part.revision;
            models.push({id: assetId, assetId, name: assembly.name, lowId: assetId, file: part.file, revision: part.revision, available: true});
            parts.push({
                id,
                parent: null,
                assetId,
                label: assembly.name,
                local: assembly.transform,
                geometryTransform: part.matrix,
                available: true,
                ...(part.appearance ? {appearance: part.appearance} : {})
            });
        });
    }
    return {parts, models, missingParts};
}
