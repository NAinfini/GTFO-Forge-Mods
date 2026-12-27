import type {ComposedModel} from '../../forge/composed-model.ts';
import type {ConvertedImportedModel} from '../../forge/imported-model-convert.ts';
import type {CommunityModelOrigin} from '../../forge/community-model.ts';
import {ImportedModelError, importedMeshSize, importedModelAdvice} from '../../forge/imported-model-format.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {notifyPublishWarnings} from '../../shared/ui/publish-warnings.ts';
import {newComposedModel, saveComposedModel} from '../../shared/storage/composed-models.ts';
import {saveImportedModel} from '../../shared/storage/imported-models.ts';
import {identityPose} from './model-workshop-works.ts';
import type {ModelImportReply, ModelImportRequest} from './model-import-worker.ts';

// 「导入模型」：一个 `.glb` 在后台线程转成导入模型包（只转一次），包存进本机库，我的模型里多出一个只有这一个零件的作品。

function convertInWorker(bytes: Uint8Array<ArrayBuffer>, name: string): Promise<ConvertedImportedModel> {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./model-import-worker.ts', import.meta.url), {type: 'module', name: 'forge-model-import'});
        const fail = (error: Error) => {
            worker.terminate();
            reject(error);
        };
        worker.onmessage = ({data}: MessageEvent<ModelImportReply>) => {
            worker.terminate();
            if ('model' in data) resolve(data.model);
            else reject(data.code === 'unreadable' ? Error(data.message) : new ImportedModelError(data.code, data.params));
        };
        worker.onerror = event => fail(Error(event.message || 'Model import worker failed'));
        worker.onmessageerror = () => fail(Error('Model import reply could not be decoded'));
        worker.postMessage({bytes, name} satisfies ModelImportRequest, [bytes.buffer]);
    });
}

/** Imports one `.glb` and returns the saved one-part work. Everything is refused by name before anything is stored. */
export async function importGlbModel(file: File, origin?: CommunityModelOrigin): Promise<ComposedModel> {
    const converted = await convertInWorker(new Uint8Array(await file.arrayBuffer()), file.name);
    const model = newComposedModel(converted.package.name);
    model.parts.push({
        id: 'part:' + crypto.randomUUID(),
        source: {
            kind: 'imported',
            reference: structuredClone(converted.package.reference),
            snapshot: {name: converted.package.name, size: importedMeshSize(converted.package.mesh, converted.package.descriptor)}
        },
        transform: structuredClone(identityPose)
    });
    try {
        await saveImportedModel(converted, origin);
        const saved = await saveComposedModel(model);
        notifyPublishWarnings(importedModelAdvice(converted.package.descriptor));
        return saved;
    } catch (error) {
        // The file was fine; this device could not keep it. A package stored before the failure stays and is reused by the next try.
        console.error('Model import save failed:', error);
        throw new ImportedModelError('save-failed');
    }
}

/** The reason a file was refused, in the reader's words; anything that is not a named refusal reads as a damaged file. */
export function importModelErrorText(error: unknown): string {
    const key = 'modelWorkshop.importModelError.' + (error instanceof ImportedModelError ? error.code : 'unreadable');
    const text = error instanceof ImportedModelError ? t(key, error.params) : key;
    // A code without its own sentence (a package that no longer verifies) reads as a damaged file.
    return text === key ? t('modelWorkshop.importModelError.unreadable') : text;
}
