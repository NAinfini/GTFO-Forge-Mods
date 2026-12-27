import {sameContentProjectRecord} from './content-project-restore.ts';
/** A JSON archive must never silently coerce or drop part of an opaque stored row. */
export function opaqueBackupRow(value: unknown): string {
    const raw = JSON.stringify(value);
    if (raw === undefined || !sameContentProjectRecord(value, JSON.parse(raw))) throw Error('Opaque draft cannot be backed up losslessly');
    return raw;
}
// Local backup bookkeeping: when each kind of backup was last taken. Shared by the settings page and the map export.
export type BackupKind = 'equipment' | 'rundown' | 'all';
export function lastBackup(kind: BackupKind, storage = localStorage): number | null {
    const value = Number(storage.getItem('gtfo-forge-backup-' + kind));
    return Number.isFinite(value) && value > 0 && value <= Date.now() ? value : null;
}
export function recordBackup(kind: BackupKind, storage = localStorage, now = Date.now()) {
    storage.setItem('gtfo-forge-backup-' + kind, String(now));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('forge-backup-changed'));
}
export function backupDue(count: number, days: number, last: number | null, now = Date.now()) {
    return count > 0 && days > 0 && (last === null || now - last >= days * 86400000);
}
