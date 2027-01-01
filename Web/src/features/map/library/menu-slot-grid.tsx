// Rundown 概况页「主菜单位置」的 8 个格子：两行四列按阅读顺序排 1–8（窄屏四行两列，顺序不变）。
// 格子上的数字就是导出写进 rundown.forge 的 menuSlot，游戏把它当作原版主菜单第 N 个 Rundown 按钮（下标 N−1）。
import {Check, WandSparkles} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {editRundownPackage} from '../../../forge/map/rundown-package.ts';
import {createRundown} from '../../../forge/map/map-rundown.ts';
import type {MapRundown, StoredProjectRecord} from '../../../forge/map/map-document.ts';
import type {MapState} from '../state/map-state.ts';

export const menuSlots = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/** 本机别的 Rundown 已经选了的位置（位置 → 作品名）。玩家装了哪些别人的包网站看不到，这里只看本机作品。 */
export function takenMenuSlots(state: MapState): Map<number, string> {
    const taken = new Map<number, string>();
    for (const record of state.doc.savedProjects)
        if (record.key !== state.doc.documentId && record.menuSlot !== undefined && !taken.has(record.menuSlot)) taken.set(record.menuSlot, record.name);
    return taken;
}

/** 新作品自动占的位置：第一个本机作品都没占的；八个都有作品时，和最久没改的那件共用（`shared` 是它的名字）。 */
function defaultMenuSlot(works: readonly StoredProjectRecord[]): {slot: number; shared?: string} {
    const [{slot, holder}] = menuSlots
        .map(slot => ({slot, holder: works.filter(work => work.menuSlot === slot).sort((a, b) => b.updatedAt - a.updatedAt)[0]}))
        .sort((a, b) => (a.holder?.updatedAt ?? 0) - (b.holder?.updatedAt ?? 0)) as [{slot: number; holder?: StoredProjectRecord}];
    return {slot, shared: holder?.name};
}
/** 给还没存的新作品（新建或复制出来的）选好主菜单位置；返回说明替换哪个原版位置的提示，作品存好后再调用。 */
export function assignMenuSlot(next: MapRundown, works: readonly StoredProjectRecord[]): () => void {
    const {slot, shared} = defaultMenuSlot(works);
    editRundownPackage(next, {menuSlot: slot});
    return () => {
        const place = t('mapExport.menuSlot' + slot);
        if (shared === undefined) notify(t('map.rundownOverview.menuSlotAuto', {place}), {type: 'success', id: 'menu-slot-auto'});
        else notify(t('map.rundownOverview.menuSlotAutoShared', {place, name: shared}), {type: 'warning', id: 'menu-slot-auto'});
    };
}
/** 新建一份 Rundown 并打开它，主菜单位置自动选好、说明替换哪个原版位置。新建窗口与页面命令走这一份。 */
export async function createRundownWork(state: MapState, name: string): Promise<void> {
    const store = state.doc.projectStore;
    if (!store) throw Error(t('map.storageUnavailable'));
    const next = createRundown();
    next.name = name;
    const announceSlot = assignMenuSlot(next, await store.list());
    if (await state.createStoredProject(next)) announceSlot();
}

/** 一键用空位置：选第一个本机别的作品没占的位置；八格都占了就说明，不替作者挤掉别人。 */
export function FreeMenuSlotButton({state, onDone}: {state: MapState; onDone?: () => void}) {
    return (
        <Button
            size="sm"
            variant="outline"
            className="justify-self-start"
            data-menu-slot-free=""
            onClick={() => {
                const taken = takenMenuSlots(state),
                    slot = menuSlots.find(row => !taken.has(row));
                if (slot === undefined) {
                    notify(t('map.rundownOverview.menuSlotAllTaken'), {id: 'menu-slot-free'});
                    return;
                }
                if (!state.setRundownField(next => editRundownPackage(next, {menuSlot: slot}))) return;
                notify(t('map.rundownOverview.menuSlotFreeChosen', {slot}), {type: 'success', id: 'menu-slot-free'});
                onDone?.();
            }}
        >
            <WandSparkles />
            {t('map.rundownOverview.menuSlotFree')}
        </Button>
    );
}

export function MenuSlotGrid({value, taken, onChoose}: {value: number | undefined; taken: ReadonlyMap<number, string>; onChoose: (slot: number) => void}) {
    return (
        <div role="radiogroup" aria-label={t('mapExport.menuSlotTitle')} data-menu-slot-map="" className="grid grid-cols-4 gap-2 max-sm:grid-cols-2">
            {menuSlots.map(slot => {
                const chosen = slot === value,
                    owner = taken.get(slot);
                return (
                    <button
                        key={slot}
                        type="button"
                        role="radio"
                        aria-checked={chosen}
                        aria-label={t('mapExport.menuSlot' + slot)}
                        data-menu-slot={slot}
                        onClick={() => onChoose(slot)}
                        className={cn(
                            'group relative flex min-h-[4.5rem] min-w-0 flex-col items-start justify-between gap-1 rounded-control border px-3 py-2.5 text-left outline-none transition-[background-color,border-color,box-shadow] focus-visible:ring-2 focus-visible:ring-accent',
                            chosen
                                ? 'border-accent bg-accent-soft text-accent-soft-ink shadow-[0_0_0_1px_var(--ui-accent)]'
                                : 'border-line bg-raised text-fg-2 hover:border-accent-line hover:bg-hover hover:text-fg-1'
                        )}
                    >
                        <span className="flex h-7 w-full min-w-0 items-center gap-2">
                            <span className={cn('text-title font-bold leading-none tabular-nums', chosen ? 'text-accent-soft-ink' : 'text-fg-1')}>{slot}</span>
                            {chosen && (
                                <span
                                    className="ml-auto grid size-6 shrink-0 place-items-center rounded-full bg-accent text-accent-contrast"
                                    title={t('map.rundownOverview.menuSlotMine')}
                                >
                                    <Check className="size-4" strokeWidth={3} aria-hidden="true" />
                                </span>
                            )}
                        </span>
                        <span
                            className={cn(
                                'w-full truncate text-ui-sm',
                                chosen ? 'text-accent-soft-ink/80 line-through decoration-1' : owner ? 'text-warn' : 'text-fg-3 group-hover:text-fg-2'
                            )}
                            title={owner ? t('map.rundownOverview.menuSlotTakenBy', {name: owner}) : undefined}
                        >
                            {owner && !chosen ? t('map.rundownOverview.menuSlotTakenBy', {name: owner}) : t('map.rundownOverview.menuSlotShort.' + slot)}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
