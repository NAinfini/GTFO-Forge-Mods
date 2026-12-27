import {useEffect, useMemo} from 'react';
import {useQuery} from '@tanstack/react-query';
import {workResourceUses, type ResourceUse} from '../../forge/resource-snapshot.ts';
import {isRemovedResource, resourceState} from '../api/community-resources.ts';
import {t} from '../i18n/i18n.ts';
import {importedModelStored} from '../storage/imported-models.ts';
import {InlineNotice} from './inline-notice.tsx';
import {notify} from './toast.tsx';

const nothing: readonly ResourceUse[] = [];
const lineKey = {
    model: 'sharedUi.resource.modelRemoved',
    audio: 'sharedUi.resource.audioRemoved',
    image: 'sharedUi.resource.imageRemoved',
    animation: 'sharedUi.resource.animationRemoved'
} as const;
/** 「模型已被移除：名字」。 */
export const removedResourceLine = (use: Pick<ResourceUse, 'kind' | 'name'>) => t(lineKey[use.kind], {name: use.name || t('sharedUi.resource.unnamed')});

const seenRemoved = new Set<string>();
/** 已经问到被删除的模型；给不在 React 里算的名字（零件表）用。 */
export const isKnownRemoved = (id: string) => seenRemoved.has(id);

/** 这份内容引用的单件资源里已被删除的那些。一批问一次；问不到（离线）当作还在，不算错。这台电脑本机库里有字节的模型不问。 */
export function useRemovedResources(work: unknown): readonly ResourceUse[] {
    const uses = useMemo(() => workResourceUses(work), [work]),
        key = uses
            .map(use => use.id)
            .sort()
            .join(',');
    const removed = useQuery({
        queryKey: ['removed-resources', key],
        enabled: uses.length > 0,
        staleTime: 30_000,
        retry: false,
        queryFn: async () =>
            (
                await Promise.all(
                    uses.map(async use => {
                        if (use.kind === 'model' && (await importedModelStored(use.id))) return null;
                        return isRemovedResource(await resourceState(use.id)) ? use : null;
                    })
                )
            )
                .filter(use => use !== null)
                .map(use => {
                    seenRemoved.add(use.id);
                    return use;
                })
    });
    return removed.data ?? nothing;
}

/** 打开一件作品时说一声它用到的哪些资源没了。 */
export function useRemovedResourcesNotice(work: unknown) {
    const removed = useRemovedResources(work),
        lines = removed.map(removedResourceLine).join(t('sharedUi.resource.removedSeparator'));
    useEffect(() => {
        if (lines) notify(lines, {type: 'warning', id: 'removed-resources'});
    }, [lines]);
}

/** 属性栏里的一条：这个对象引用的资源已被移除。 */
export function RemovedResourceNote({work}: {work: unknown}) {
    const removed = useRemovedResources(work);
    return removed.length ? (
        <div data-removed-resource-note="" className="grid gap-1">
            {removed.map(use => (
                <InlineNotice key={use.id} tone="warn" title={removedResourceLine(use)} />
            ))}
        </div>
    ) : null;
}
