import {prepareCoordinateMigration} from '../../../forge/map/map-coordinate-migration.ts';
import {openRecycleBin, keepInRecycleBin} from '../../../forge/storage/recycle-bin.ts';
import {isRecord} from '../../../forge/json.ts';
import {parseRundown} from '../../../forge/map/map-rundown.ts';
import {stageExpeditionTransfer} from '../../../forge/map/map-expedition-transfer.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {confirm} from '../../../shared/ui/alert-dialog.tsx';
import {notifyWorkDeleted, type RecycleBinSource} from '../../../shared/ui/recycle-bin.tsx';
import {impactCodes} from '../../../forge/map/map-object-delete.ts';
import {levelRemoveImpact} from '../../../forge/map/commands/map-rundown-commands.ts';
import type {MapState} from '../state/map-state.ts';

const kind = 'rundown-level';
/** 共用回收区，按所属 Rundown 列出关卡；快照包含恢复所需的房间引用。 */
export function levelRecycleSource(state: MapState): RecycleBinSource {
    const key = state.doc.documentId;
    return {
        async listTrash() {
            const bin = await openRecycleBin();
            try {
                return (await bin.list(kind))
                    .filter(row => isRecord(row.payload) && row.payload.rundownKey === key)
                    .map(row => ({trashId: row.trashId, id: row.workId, name: row.name, deletedAt: row.deletedAt}));
            } finally {
                bin.close();
            }
        },
        async restoreTrash(trashId) {
            const bin = await openRecycleBin();
            try {
                const row = await bin.get(trashId),
                    current = state.doc.rundown;
                if (!key || !row || row.kind !== kind || !isRecord(row.payload) || row.payload.rundownKey !== key || state.doc.documentId !== key || !current)
                    throw Error(t('map.changedProject'));
                const resolver = state.doc.roomResolver;
                if (!resolver) throw Error(t('map.changedProject'));
                if (!(await state.saveNow())) throw Error(t('map.changedProject'));
                const stored = await state.doc.readStoredRundown(key);
                if (!stored || state.doc.documentId !== key) throw Error(t('map.changedProject'));
                await prepareCoordinateMigration(row.payload.rundown);
                const revision = state.doc.revision,
                    snapshot = parseRundown(JSON.stringify(row.payload.rundown)),
                    entry = snapshot.expeditions[0];
                if (!entry) throw Error(t('map.changedProject'));
                // 闭包从持久化快照收集，随后才附上预览元数据；不把运行态的临时模型别名写回工程。
                const staged = stageExpeditionTransfer(
                    snapshot,
                    stored,
                    entry.id,
                    stored.expeditions.some(level => level.id === entry.id) ? 'copy' : 'move',
                    () => crypto.randomUUID()
                );
                const restored = await resolver.open(staged.destinationAfter),
                    incoming = restored.expeditions.find(level => level.id === staged.transferred.id)!;
                if (state.doc.documentId !== key || state.doc.revision !== revision) throw Error(t('map.changedProject'));
                if (
                    !state.editRundown(next => {
                        next.expeditions.push(incoming);
                        next.roomLibrary = restored.roomLibrary;
                    })
                )
                    throw Error(t('map.changedProject'));
                await bin.remove(trashId);
                return staged.transferred.id;
            } catch (error) {
                if (import.meta.env.DEV) console.warn('map.level.restore.failed', error);
                throw Error(t('map.levelModal.restoreFailed'), {cause: error});
            } finally {
                bin.close();
            }
        },
        async purgeTrash(trashId) {
            const bin = await openRecycleBin();
            try {
                const row = await bin.get(trashId);
                if (row?.kind === kind && isRecord(row.payload) && row.payload.rundownKey === key) await bin.remove(trashId);
            } finally {
                bin.close();
            }
        }
    };
}

export async function recycleLevel(state: MapState, id: string): Promise<boolean> {
    const key = state.doc.documentId,
        live = state.doc.rundown?.expeditions.find(entry => entry.id === id);
    if (!key || !live) return false;
    await state.loadRoomParts(live.project.rooms);
    if (!(await state.saveNow())) return false;
    const rundown = await state.doc.readStoredRundown(key),
        entry = rundown?.expeditions.find(level => level.id === id);
    if (!rundown || !entry) return false;
    if (
        !(await confirm({
            title: t('map.levelModal.deleteTitle', {name: entry.project.name}),
            message: t('map.levelModal.deleteHelp'),
            confirmLabel: t('map.deleteExpedition'),
            danger: true
        }))
    )
        return false;
    const bin = await openRecycleBin();
    try {
        const trashId = await keepInRecycleBin(() => Promise.resolve(bin), {
            kind,
            workId: id,
            name: entry.project.name,
            payload: {rundownKey: key, rundown: {...structuredClone(rundown), expeditions: [structuredClone(entry)]}}
        });
        if (state.doc.documentId !== key || !state.doc.rundown?.expeditions.some(level => level.id === id)) {
            await bin.remove(trashId);
            throw Error(t('map.changedProject'));
        }
        if (!state.command('level.remove', {level: id, confirm: impactCodes(levelRemoveImpact(entry))})) {
            await bin.remove(trashId);
            return false;
        }
        notifyWorkDeleted(levelRecycleSource(state), entry.project.name, trashId);
        return true;
    } finally {
        bin.close();
    }
}
