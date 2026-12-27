import {
    compileModelAttachments,
    readModelAttachments,
    type ModelAssemblyDomain,
    type ModelAttachment,
    type NativeModelBindingResolver
} from '../../forge/model-assembly.ts';
import {errorMessage} from '../../forge/json.ts';

export interface ModelAttachmentIssue {
    id: string;
    reason: 'preview-only' | 'invalid' | 'unavailable';
}

/** Authoring preflight uses the export compiler, including composed snapshots and exact native evidence. */
export async function checkModelAttachments(
    attachments: readonly ModelAttachment[],
    domain: ModelAssemblyDomain,
    resolveBinding?: NativeModelBindingResolver
): Promise<ModelAttachmentIssue[]> {
    const issues: ModelAttachmentIssue[] = [];
    for (const attachment of attachments) {
        try {
            readModelAttachments([attachment], domain);
        } catch {
            issues.push({id: attachment.id, reason: 'invalid'});
            continue;
        }
        try {
            await compileModelAttachments([attachment], domain, resolveBinding);
        } catch (error) {
            const message = errorMessage(error);
            issues.push({
                id: attachment.id,
                reason: message.startsWith('model-native-unverified:') ? 'preview-only' : message.startsWith('model-') ? 'invalid' : 'unavailable'
            });
        }
    }
    return issues;
}
