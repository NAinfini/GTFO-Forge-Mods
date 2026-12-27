import type {WeaponModelAttachment} from '../../forge/model-assembly.ts';
import type {EditorProblem} from '../../shared/editor/problems.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {checkModelAttachments, type ModelAttachmentIssue} from '../../shared/editor/model-attachment-check.ts';
import {modelAttachmentSourceName} from '../../shared/editor/model-source-picker.tsx';

export function workshopModelProblems(attachments: readonly WeaponModelAttachment[], issues: readonly ModelAttachmentIssue[] | null): EditorProblem[] {
    if (!attachments.length) return [];
    const field = {object: null, page: 'settings', field: 'modelAttachments'} as const;
    if (issues === null) return [{id: 'workshop-model-checking', severity: 'blocker', message: t('workshop.modelAttachment.checking'), field}];
    return issues.map(issue => {
        const index = attachments.findIndex(row => row.id === issue.id),
            row = attachments[index];
        return {
            id: 'workshop-model:' + issue.id,
            severity: 'blocker',
            message: t('workshop.modelAttachment.export.' + issue.reason),
            where: t('workshop.modelAttachment.numberedName', {
                number: index + 1,
                name: row ? modelAttachmentSourceName(row.source) : t('workshop.modelAttachment.title')
            }),
            field
        };
    });
}

export async function checkWorkshopModels(attachments: readonly WeaponModelAttachment[]): Promise<EditorProblem[]> {
    return workshopModelProblems(attachments, await checkModelAttachments(attachments, 'weapon'));
}
