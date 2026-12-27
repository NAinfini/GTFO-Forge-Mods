import {enemyHostNote, type EnemyModelAttachment} from '../../forge/model-assembly.ts';
import {enemyHostFrame} from '../../forge/enemy/enemy-host-frame.ts';
import {flattenComposedModel} from '../../forge/composed-model.ts';
import type {EditorProblem} from '../../shared/editor/problems.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import type {EnemyEdit} from './enemy-editing.ts';
import {checkModelAttachments, type ModelAttachmentIssue} from '../../shared/editor/model-attachment-check.ts';
import {modelAttachmentSourceName} from '../../shared/editor/model-source-picker.tsx';

export function enemyModelProblems(attachments: readonly EnemyModelAttachment[], issues: readonly ModelAttachmentIssue[] | null): EditorProblem[] {
    if (!attachments.length) return [];
    if (issues === null)
        return [
            {
                id: 'enemy-model-checking',
                severity: 'blocker',
                message: t('enemy.modelAttachment.checking'),
                field: {object: null, page: 'appearance', field: 'appearance:attachments'}
            }
        ];
    return issues.map(issue => {
        const index = attachments.findIndex(row => row.id === issue.id),
            row = attachments[index];
        return {
            id: 'enemy-model:' + issue.id,
            severity: 'blocker',
            message: t('enemy.modelAttachment.export.' + issue.reason),
            where: t('enemy.modelAttachment.numberedName', {
                number: index + 1,
                name: row ? modelAttachmentSourceName(row.source) : t('enemy.modelAttachment.title')
            }),
            field: {object: null, page: 'appearance', field: 'appearance:attachment:' + issue.id}
        };
    });
}
/** 附加物挂在已删的部位上：挂点没了，要作者自己改挂，导出前挡住。 */
export function removedHostProblems(work: EnemyEdit): EditorProblem[] {
    return work.attachmentsOnRemoved().map(({row, part}) => ({
        id: 'enemy-removed-host:' + row.id,
        severity: 'blocker',
        message: t('enemy.removedParts.hostGone', {part: t(`enemy.part.${part}`)}),
        where: t('enemy.modelAttachment.numberedName', {
            number: work.attachments().findIndex(value => value.id === row.id) + 1,
            name: modelAttachmentSourceName(row.source)
        }),
        field: {object: null, page: 'appearance', field: 'appearance:attachment:' + row.id}
    }));
}
/** 附加物在游戏里的位置与预览有出入（挂的骨头比例三个方向不一样，或没有对照数据）：只提示，不挡导出；与导出时的记录是同一个判定。 */
export function hostPlacementHints(work: EnemyEdit): EditorProblem[] {
    const model = work.ownModel();
    if (!model) return [];
    const actor = work.currentPrototype().rig.actorId,
        vanilla = work.vanillaProportions();
    return work.attachments().flatMap((row, index) => {
        if (!row.host.childPath.length) return [];
        let native = row.source.kind === 'native';
        if (row.source.kind === 'composed')
            try {
                native = flattenComposedModel(row.source.snapshot).parts.length > 0;
            } catch {
                // 装配本身无效时由「必须修改」那条说明，这里不再提示。
                return [];
            }
        const note = enemyHostNote(row, enemyHostFrame(model, actor, row.host, vanilla), native);
        if (!note) return [];
        return [
            {
                id: 'enemy-host-placement:' + row.id,
                severity: 'info' as const,
                message:
                    note.code === 'model-enemy-host-approximate'
                        ? t('enemy.modelAttachment.hostApproximate', {millimetres: note.deviationMillimetres})
                        : t('enemy.modelAttachment.hostUnconverted'),
                where: t('enemy.modelAttachment.numberedName', {number: index + 1, name: modelAttachmentSourceName(row.source)}),
                field: {object: null, page: 'appearance' as const, field: 'appearance:attachment:' + row.id}
            }
        ];
    });
}
export async function checkEnemyModels(attachments: readonly EnemyModelAttachment[]): Promise<EditorProblem[]> {
    return enemyModelProblems(attachments, await checkModelAttachments(attachments, 'enemy'));
}
