import type {EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {extraSlotKey} from '../../forge/equipment/workshop-data.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {EditorCommand} from '../../shared/editor/commands.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import type {EquipmentCommandEnv} from './commands/equipment-command-context.ts';
import {runEquipmentCommand, runEquipmentSteps} from './equipment-command-run.ts';

/** 装备编辑器（武器与消耗品）共用的几条快捷键命令：F 取景、Delete 或 Backspace 删除、Ctrl+D 复制、Ctrl+A 全选。
 *  对象指新加的模型与部件（槽位里的原版部件只能换，不能删）；做的事和检查器抬头「⋯」里的移除、复制是同一批装备命令。 */
export function equipmentObjectCommands<T extends EquipmentProject>(options: {
    context: EditorContext<T>;
    env: EquipmentCommandEnv;
    locked: boolean;
    frame: () => void;
}): EditorCommand[] {
    const {context, env, locked, frame} = options,
        edit = t('workshop.commands.edit'),
        models = context.document.modelAttachments ?? [],
        extras = (context.document as {extraParts?: readonly {id: string}[]}).extraParts ?? [];
    const duplicable = context.selection.filter(key => models.some(row => row.id === key)),
        removable = [...duplicable, ...context.selection.filter(key => extras.some(row => extraSlotKey(row.id) === key))];
    const why = (ids: readonly string[]) => (ids.length ? (locked ? t('workshop.commands.editLocked') : undefined) : t('editorShell.nothingSelected'));
    return [
        {id: 'workshop.frame', label: t('mapShell.cmdFrameView'), group: t('workshop.commands.view'), shortcuts: ['F'], run: frame},
        {
            id: 'workshop.remove',
            label: t('workshop.commands.removeSelected'),
            variant: 'danger',
            group: edit,
            shortcuts: ['Delete', 'Backspace'],
            disabledReason: why(removable),
            run: () => {
                if (runEquipmentCommand(context, env, 'equipment.removeObjects', {objects: removable})) context.select(null);
            }
        },
        {
            id: 'workshop.duplicate',
            label: t('workshop.commands.duplicateSelected'),
            group: edit,
            shortcuts: ['Ctrl+D'],
            disabledReason: why(duplicable),
            run: () => {
                const done = runEquipmentSteps(context, env, [{command: 'equipment.duplicateObjects', args: {objects: duplicable}}]);
                if (done) context.select((done[0] as {objects: string[]}).objects);
            }
        },
        {
            id: 'workshop.selectAll',
            label: t('editorShell.viewportRow.selectAll'),
            group: edit,
            shortcuts: ['Ctrl+A'],
            run: () => context.select([...models.map(row => row.id), ...extras.map(row => extraSlotKey(row.id))])
        }
    ];
}
