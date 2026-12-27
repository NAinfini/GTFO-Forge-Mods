/**
 * 「在哪用到」按钮：武器、行为等编辑器顶部共用。按钮上是数量，点开列出每一处，点一处跳到地图编辑器对应的 Rundown / 关卡。
 * 房间、敌人的作品卡用同一份列表（`showWhereUsed`）与删除前提示（`whereUsedBeforeDelete`）。查询本身在 `where-used.ts`。
 */
import {useQuery} from '@tanstack/react-query';
import {useRouter} from '@tanstack/react-router';
import {MapPin} from 'lucide-react';
import {Button} from '../../shared/ui/button.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import type {RemovalImpact} from '../../shared/ui/recycle-bin.tsx';
import {DialogShellBody, openDialogShell} from '../../shared/editor/dialog-shell.tsx';
import {usePlaceInLevelHost} from '../../shared/editor/use-in-level.tsx';
import type {UseHit, UseTarget} from './where-used.ts';
import {errorMessage} from '../../forge/json.ts';

const loadWhereUsed = async (target: UseTarget) => (await import('./where-used.ts')).loadWhereUsed(target);
const whereUsedQueryKey = (target: UseTarget) => ['where-used', target] as const;

/** 一处引用的两行文字：在哪（Rundown 之后的部分）与细节（几间、挂了几个、刷在哪些区域）。作品卡的「用在哪」也用它。 */
export function hitText(hit: UseHit) {
    const where = hit.place === 'loadout' ? t('glance.uses.loadout') : (hit.slot ? hit.slot + ' ' : '') + (hit.name || t('glance.uses.unnamedLevel'));
    const equipment = hit.equipmentUse
        ? [
              t('glance.uses.' + hit.equipmentUse, {count: hit.count ?? 0}),
              hit.objectName,
              hit.roomName,
              hit.zones?.join(t('glance.listSeparator')),
              hit.sharedItemId ? t('glance.uses.sharedItemId') : ''
          ]
              .filter(Boolean)
              .join(' · ')
        : '';
    const detail =
        equipment ||
        (hit.count
            ? t('glance.uses.roomCount', {count: hit.count})
            : hit.mounts
              ? t('glance.uses.mountCount', {count: hit.mounts})
              : hit.placed
                ? t('glance.uses.modelCount', {count: hit.placed})
                : hit.zones
                  ? hit.zones.length
                      ? t('glance.uses.zones', {zones: hit.zones.join(t('glance.listSeparator'))})
                      : t('glance.uses.noZone')
                  : '');
    return {where, detail};
}

/** 每一处一行链接，点一处跳到地图编辑器；`onNavigate` 缺省时按普通链接整页跳转（弹窗里用）。 */
function UseList({hits, onNavigate}: {hits: readonly UseHit[]; onNavigate?: (href: string) => void}) {
    return (
        <ul className="m-0 grid max-h-72 list-none gap-0.5 overflow-auto p-0">
            {hits.map((hit, index) => {
                const {where, detail} = hitText(hit);
                return (
                    <li key={index}>
                        <a
                            href={hit.href}
                            data-use-href={hit.href}
                            className="grid rounded-key px-2 py-1 hover:bg-hover"
                            onClick={
                                onNavigate
                                    ? event => {
                                          event.preventDefault();
                                          onNavigate(hit.href);
                                      }
                                    : undefined
                            }
                        >
                            <span className="truncate text-ui text-fg-1">
                                {hit.rundownName} · {where}
                            </span>
                            {detail && <span className="truncate text-ui-sm text-fg-3">{detail}</span>}
                        </a>
                    </li>
                );
            })}
        </ul>
    );
}

/** 作品卡的「用在哪」：打开时读一次本机 Rundown，弹窗列出每一处。 */
export async function showWhereUsed(target: UseTarget, name: string, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return;
    const result = await loadWhereUsed(target).catch(error => {
        if (signal?.aborted) return undefined;
        throw error;
    });
    if (!result || signal?.aborted) return;
    const {hits, unreadable, incompleteEquipment} = result,
        controller = signal ? undefined : new AbortController();
    try {
        await openDialogShell(
            signal ?? controller!.signal,
            finish => (
                <DialogShellBody title={t('site.worksUsedWhere', {name})} onCancel={() => finish(null)}>
                    <div className="grid gap-2" data-work-references={hits.length}>
                        {hits.length ? (
                            <UseList hits={hits} />
                        ) : (
                            <p className="text-ui-sm text-fg-3">
                                {t(incompleteEquipment || unreadable.length ? 'glance.uses.noneConfirmed' : 'site.worksUnused')}
                            </p>
                        )}
                        {incompleteEquipment && <p className="text-ui-sm text-warn">{t('glance.uses.incompleteEquipment')}</p>}
                        {unreadable.length > 0 && (
                            <p className="text-ui-sm text-warn">{t('glance.uses.unreadable', {names: unreadable.join(t('glance.listSeparator'))})}</p>
                        )}
                    </div>
                </DialogShellBody>
            ),
            {size: 'md'}
        );
    } finally {
        controller?.abort();
    }
}

/** 删除前要让作者看到的引用：每处一段；读不出的 Rundown 也写出来，因为那里可能也用了它。没有任何一处时为 null。 */
export async function whereUsedBeforeDelete(target: UseTarget): Promise<string | null> {
    const {hits, unreadable, incompleteEquipment} = await loadWhereUsed(target);
    if (!hits.length && !unreadable.length && !incompleteEquipment) return null;
    const lines = hits.map(hit => {
        const {where, detail} = hitText(hit);
        return [hit.rundownName, where, detail].filter(Boolean).join(' · ');
    });
    if (incompleteEquipment) lines.push(t('glance.uses.incompleteEquipment'));
    if (unreadable.length) lines.push(t('glance.uses.unreadable', {names: unreadable.join(t('glance.listSeparator'))}));
    return lines.join(t('glance.itemSeparator'));
}
/** The same references as a delete impact (`WorkRemoval.impact`): empty when nothing uses the work. */
export async function usesImpact(target: UseTarget): Promise<RemovalImpact[]> {
    const locations = await whereUsedBeforeDelete(target);
    return locations ? [{code: 'in-use', text: locations}] : [];
}

/**
 * 顶栏的「用在哪 N」：按钮上是数量，浮层列出每一处，最底下是「放进关卡…」。`target` 为 null 表示还没有可被引用的身份
 * （没保存过的草稿），按钮照样在，数量写「–」，浮层说明为什么。同一处顶栏工具条里的 `UseInLevelButton` 会自己放进
 * 浮层最底下（use-in-level.tsx 的 PlaceInLevelSlot）。
 */
export function WhereUsed({target}: {target: UseTarget | null}) {
    const router = useRouter();
    const query = useQuery({
        queryKey: target ? whereUsedQueryKey(target) : ['where-used', 'none'],
        queryFn: () => loadWhereUsed(target!),
        enabled: !!target,
        staleTime: 15_000
    });
    const placeHost = usePlaceInLevelHost();
    const hits = query.data?.hits ?? [],
        unreadable = query.data?.unreadable ?? [],
        incompleteEquipment = query.data?.incompleteEquipment ?? false;
    const pending = !!target && query.isPending;
    const count = !target || query.isError ? '–' : pending ? '…' : String(hits.length);
    const detail = !target
        ? t('glance.uses.notSaved')
        : pending
          ? t('glance.uses.loading')
          : query.isError
            ? t('glance.uses.failed')
            : hits.length
              ? t('glance.uses.count', {count: hits.length})
              : t(incompleteEquipment || unreadable.length ? 'glance.uses.noneConfirmed' : 'glance.uses.none');
    return (
        <Popover
            onOpenChange={open => {
                if (open && target) void query.refetch();
            }}
        >
            <PopoverTrigger
                render={
                    <Button
                        size="sm"
                        variant="outline"
                        className="min-w-0 shrink"
                        title={detail}
                        aria-label={t('editorShell.usedWhere') + ' · ' + detail}
                        data-glance-uses={!target ? 'unsaved' : pending ? 'loading' : hits.length}
                    />
                }
            >
                <MapPin />
                <span className="max-sm:sr-only">{t('editorShell.usedWhere')}</span>
                <span className="font-mono text-fg-2">{count}</span>
            </PopoverTrigger>
            <PopoverContent align="end" className="grid w-80 gap-2">
                <PopoverTitle>{t('glance.uses.title')}</PopoverTitle>
                {!target && <p className="m-0 text-ui-sm text-fg-3">{t('glance.uses.notSaved')}</p>}
                {query.isError && <p className="m-0 text-ui-sm text-danger-ink">{errorMessage(query.error)}</p>}
                {target && !query.isPending && !query.isError && !hits.length && (
                    <Empty
                        variant="inline"
                        className="px-0 py-3"
                        title={t(incompleteEquipment || unreadable.length ? 'glance.uses.noneConfirmed' : 'glance.uses.emptyHelp')}
                    />
                )}
                {hits.length > 0 && <UseList hits={hits} onNavigate={href => void router.navigate({href})} />}
                {incompleteEquipment && <p className="m-0 text-ui-sm text-warn">{t('glance.uses.incompleteEquipment')}</p>}
                {unreadable.length > 0 && (
                    <p className="m-0 text-ui-sm text-warn">{t('glance.uses.unreadable', {names: unreadable.join(t('glance.listSeparator'))})}</p>
                )}
                {placeHost && <div ref={placeHost} data-slot="where-used-place" className={placeClass} />}
            </PopoverContent>
        </Popover>
    );
}
/** 浮层底部「放进关卡…」：分隔线下一整行。 */
const placeClass = '-mx-1 border-t border-line px-0 pt-2 [&>span]:flex [&_[data-use-in-level]]:w-full [&_[data-use-in-level]]:justify-start';
