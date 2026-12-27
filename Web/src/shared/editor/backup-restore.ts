import {confirm} from '../ui/alert-dialog.tsx';
import {dismiss, notify} from '../ui/toast.tsx';
import {t} from '../i18n/i18n.ts';
import type {ConfirmBackupNumberRemap, WorkRestoreResult} from '../storage/all-backup.ts';
import {errorMessage} from '../../forge/json.ts';

/** 读备份失败时给作者看的话：格式与大小两种拒绝换成人话，其余原样。 */
export function backupErrorText(error: unknown): string {
    const message = errorMessage(error);
    return message === 'INVALID_BACKUP' ? t('settings.allBackupInvalid') : message === 'BACKUP_TOO_LARGE' ? t('settings.allBackupTooLarge') : message;
}
const confirmRemap: ConfirmBackupNumberRemap = mapping =>
    !mapping.length
        ? Promise.resolve(true)
        : confirm({
              title: t('settings.backupRemapTitle'),
              message: t('settings.backupRemapHelp', {rows: mapping.map(row => row.name + '：' + row.from + ' → ' + row.to).join('\n')}),
              confirmLabel: t('settings.backupRemapConfirm')
          });
/** 设置页、各工坊「导入」与 Rundown 作品库共用的恢复：同一个读取器与合并恢复；换装备编号先问（设置页另带一份恢复预览）；
 *  本机已有同一作品的另一版本时问要不要导入为副本。返回 null 表示作者取消。 */
export async function restoreBackupWithPrompts(file: File, confirmNumbers: ConfirmBackupNumberRemap = confirmRemap): Promise<WorkRestoreResult | null> {
    // A large backup is read and checked for a while with the page busy: a notice stays up until the restore ends either way.
    const running = notify(t('settings.restoreRunning'), {type: 'info', id: 'backup-restoring', timeout: 30 * 60_000});
    let result: WorkRestoreResult;
    try {
        const {restoreBackupFile, isBackupCollision} = await import('../storage/all-backup.ts');
        try {
            result = await restoreBackupFile(file, {confirmNumbers});
        } catch (error) {
            if (!isBackupCollision(error)) throw error;
            if (
                !(await confirm({title: t('settings.restoreAsCopyTitle'), message: t('settings.restoreAsCopyHelp'), confirmLabel: t('settings.restoreAsCopy')}))
            )
                return null;
            result = await restoreBackupFile(file, {confirmNumbers, copies: true});
        }
    } finally {
        if (running !== undefined) dismiss(running);
    }
    if (result.cancelled) return null;
    const skipped = Object.values(result.skipped ?? {}).reduce((sum, count) => sum + count, 0);
    notify(
        t('settings.restoreSummary', result.counts) +
            (skipped ? '\n' + t('settings.restoreSkipped', {count: skipped}) : '') +
            (result.equipmentRepairs.length ? '\n' + t('settings.restoreEquipmentRepair') : ''),
        {type: result.equipmentRepairs.length ? 'warning' : 'success', id: 'backup-restored'}
    );
    return result;
}
