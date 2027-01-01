import {defineDataResource} from '../../forge/lib/data-resource.ts';
import {useInfiniteQuery, useQuery} from '@tanstack/react-query';
import {ExternalLink, RefreshCw, Skull} from 'lucide-react';
import {useEffect, useState} from 'react';
import type {EnemySourceContext} from '../../forge/authoring-projects.ts';
import {loungeRenderRequest, loungeWorkIdentity, type LoungeEnemyDisplay} from '../../forge/lounge/work-display-contract.ts';
import {isRecord} from '../../forge/json.ts';
import {getLanguage, localized} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {LoadingGrid} from '../../shared/ui/loading-state.tsx';
import {cn} from '../../shared/lib/utils.ts';
import type {SpriteLibrary} from './sprites.ts';
import {LoungeIssues} from './lounge-issues.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {lt} from './use-lounge.ts';
import {editorsHere} from '../../shared/desktop-host.ts';
import {evictOnFailure} from '../../forge/storage/transaction-settle.ts';

/** One checked community enemy. `enemyId` only names its vanilla base; `assetKey` alone selects its published art. */
export interface ShowcaseEnemy {
    id: string;
    title: string;
    author: string;
    enemyId: string;
    assetKey: string;
}
interface ShowcasePage {
    items: ShowcaseEnemy[];
    next: string | null;
    skipped: number;
}

// The vanilla Enemy blocks and the official family names, read from the same files the map workshop uses.

/**
 * The content-addressed pixel set for this exact published work. The caller checks the manifest and draws nothing when B06 has
 * not published it; a vanilla family sprite is never substituted.
 */
export function showcaseSpriteSet(work: Pick<ShowcaseEnemy, 'assetKey'>): string {
    return work.assetKey;
}

/** The player-facing name of the vanilla enemy a work is built on: the official family name, in the reader's language. */
function showcaseBaseName(enemyId: string): string {
    const type = enemyTypes.get().get(enemyId);
    if (!type) return lt('showcase.baseUnknown');
    const names: unknown = type.family ? (enemyNames.get().families as Record<string, unknown>)[type.family] : undefined;
    const name = isRecord(names) ? localized(names as Record<string, string>) : undefined;
    return typeof name === 'string' ? name : type.name;
}

// A work has to be downloaded and checked to know its base enemy, and each check reads the enemy profile, so a few at a time.
const CONCURRENCY = 3;
let sources: Promise<EnemySourceContext> | null = null;
function enemySources() {
    if (!sources) {
        const pending = import('../../forge/authoring-projects.ts').then(module => module.loadEnemySources());
        sources = pending;
        // A failed read is retried on the next request instead of being remembered.
        void evictOnFailure(pending, () => {
            if (sources === pending) sources = null;
        });
    }
    return sources;
}
const resolved = new Map<string, Promise<ShowcaseEnemy>>();

async function readEnemy(id: string): Promise<ShowcaseEnemy> {
    const [{loadPublishedProject}, {prototypeById}, {sourceEnemyId}, {validateAuthoringProject}, sourceContext] = await Promise.all([
        import('../../shared/api/published-projects.ts'),
        import('../../forge/enemy/enemy-editor-model.ts'),
        import('../../forge/enemy/enemy-authoring-fields.ts'),
        import('../../forge/authoring-projects.ts'),
        enemySources()
    ]);
    const {item, metadata} = await loadPublishedProject(id, 'enemy');
    const draft = await validateAuthoringProject('enemy', item.project, {enemySources: async () => sourceContext});
    const prototype = prototypeById(sourceContext.profile, draft.prototypeId);
    if (!prototype) throw Error('INVALID_RESPONSE');
    const identity = loungeWorkIdentity(metadata);
    if (identity.kind !== 'enemy') throw Error('INVALID_RESPONSE');
    const appearance: LoungeEnemyDisplay['appearance'] = {
        prototypeId: draft.prototypeId,
        sourceVariant: structuredClone(draft.sourceVariant),
        values: structuredClone(draft.values),
        ...(draft.appearance === undefined ? {} : {appearance: structuredClone(draft.appearance)}),
        ...(draft.nativeLimbOverrides === undefined ? {} : {nativeLimbOverrides: structuredClone(draft.nativeLimbOverrides)}),
        ...(draft.partOverrides === undefined ? {} : {partOverrides: structuredClone(draft.partOverrides)}),
        ...(draft.forgeFields === undefined ? {} : {forgeFields: structuredClone(draft.forgeFields)})
    };
    const display: LoungeEnemyDisplay = {kind: 'enemy', identity: {...identity, kind: 'enemy'}, appearance};
    const request = await loungeRenderRequest(display);
    return {id, title: metadata.title, author: metadata.author, enemyId: sourceEnemyId(prototype, draft.sourceVariant), assetKey: request.assetKey};
}
function enemy(id: string) {
    let pending = resolved.get(id);
    if (!pending) {
        pending = readEnemy(id);
        resolved.set(id, pending);
        // A failed read is retried on the next request instead of being remembered.
        void evictOnFailure(pending, () => resolved.delete(id)); // 失败随 pending 返回给调用方（readEnemies 会计入 skipped）
    }
    return pending;
}

/** Reads the listed works a few at a time, in list order, until `want` of them are readable. A work that cannot be read is counted in `skipped`. */
async function readEnemies(ids: readonly string[], want: number) {
    const items: ShowcaseEnemy[] = [];
    let skipped = 0;
    for (let start = 0; start < ids.length && items.length < want; start += CONCURRENCY) {
        for (const result of await Promise.allSettled(ids.slice(start, start + CONCURRENCY).map(enemy))) {
            if (result.status === 'rejected') skipped++;
            else if (items.length < want) items.push(result.value);
        }
    }
    return {items, skipped};
}

async function listEnemies(before: string | undefined, want: number, signal?: AbortSignal): Promise<ShowcasePage> {
    const {listPublishedProjects} = await import('../../shared/api/published-projects.ts');
    const page = await listPublishedProjects('enemy', '', before, signal);
    return {
        ...(await readEnemies(
            page.items.map(item => item.id),
            want
        )),
        next: page.next
    };
}

/**
 * The newest community enemies, up to `limit`, for the containment lab's glass cases. `skipped` counts listed works that could
 * not be read (they are left out, not hidden: the lab shows a notice); `error` is set when the community list itself fails.
 */
export function useShowcaseEnemies(limit: number) {
    const query = useQuery({
        queryKey: ['lounge', 'showcase', 'enemies', limit],
        staleTime: 300000,
        queryFn: async ({signal}) => {
            const items: ShowcaseEnemy[] = [];
            let before: string | undefined,
                skipped = 0;
            while (items.length < limit) {
                const page = await listEnemies(before, limit - items.length, signal);
                items.push(...page.items);
                skipped += page.skipped;
                if (!page.next) break;
                before = page.next;
            }
            return {items, skipped};
        }
    });
    return {
        enemies: query.data?.items ?? [],
        skipped: query.data?.skipped ?? 0,
        loading: query.isPending,
        error: query.isError ? query.error : null,
        refetch: query.refetch
    };
}

/** A community enemy's own published pixels, or a plain silhouette while it has none (never a vanilla family sprite). */
function ShowcaseArt({work, sprites}: {work: ShowcaseEnemy; sprites: SpriteLibrary | null}) {
    const set = sprites?.enemyPreviewSet(showcaseSpriteSet(work)),
        preview = set ? sprites?.preview(set) : undefined;
    const [failed, setFailed] = useState(false);
    if (!preview || failed) return <Skull aria-hidden className="size-8 text-stage-ink-2/50" />;
    const scale = Math.max(1, Math.floor(Math.min(88 / preview.width, 88 / preview.height)));
    return (
        <img
            src={preview.src}
            alt=""
            draggable={false}
            onError={() => setFailed(true)}
            className="max-w-none"
            style={{width: preview.width * scale, height: preview.height * scale, imageRendering: 'pixelated'}}
        />
    );
}

/** The community enemies as a wall of glass cases; picking one opens its details in place, right under its row. */
export function ShowcaseDialog({open, onClose, sprites}: {open: boolean; onClose: () => void; sprites: SpriteLibrary | null}) {
    const [selected, setSelected] = useState<string | null>(null);
    useEffect(() => {
        if (!open) setSelected(null);
    }, [open]);
    const list = useInfiniteQuery({
        queryKey: ['lounge', 'showcase', 'dialog'],
        initialPageParam: undefined as string | undefined,
        enabled: open,
        staleTime: 60000,
        queryFn: ({pageParam, signal}) => listEnemies(pageParam, Infinity, signal),
        getNextPageParam: page => page.next ?? undefined
    });
    const pages = list.data?.pages ?? [],
        items = pages.flatMap(page => page.items),
        skipped = pages.reduce((sum, page) => sum + page.skipped, 0);
    // The height follows the cases up to the lg frame's height, then the body scrolls.
    return (
        <DialogShell
            open={open}
            onOpenChange={next => {
                if (!next) onClose();
            }}
            title={lt('showcase.title')}
            size="lg"
            className="sm:h-auto sm:max-h-[min(80dvh,680px)]"
            actions={skipped > 0 ? <span className="pr-1 text-ui-sm text-warn">{lt('showcase.skipped', {count: skipped})}</span> : undefined}
            bodyClassName="grid content-start gap-4"
        >
            {list.isPending && <LoadingGrid label={lt('showcase.loading')} count={4} />}
            {list.isError && (
                <LoungeIssues
                    messages={[lt('showcase.failed')]}
                    action={
                        <Button variant="outline" size="sm" onClick={() => void list.refetch()}>
                            <RefreshCw />
                            {lt('retry')}
                        </Button>
                    }
                />
            )}
            {list.isSuccess && !items.length && (
                <Empty
                    variant="inline"
                    className="py-3"
                    title={lt('showcase.empty')}
                    actions={
                        editorsHere() && (
                            <Button nativeButton={false} render={<a href="/enemy-editor" />}>
                                {lt('showcase.goWorkshop')}
                            </Button>
                        )
                    }
                />
            )}
            {!!items.length && (
                <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 p-0" aria-label={lt('showcase.listLabel')}>
                    {items.flatMap(work => {
                        const on = selected === work.id;
                        const card = (
                            <li key={work.id} className="min-w-0">
                                <button
                                    type="button"
                                    aria-expanded={on}
                                    onClick={() => setSelected(on ? null : work.id)}
                                    className={cn(
                                        'grid w-full min-w-0 gap-1.5 rounded-control border p-1.5 text-left outline-none hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
                                        on ? 'border-accent bg-accent-soft' : 'border-line bg-raised'
                                    )}
                                >
                                    <span className="grid h-24 place-items-center overflow-hidden rounded-key bg-stage-3d">
                                        <ShowcaseArt work={work} sprites={sprites} />
                                    </span>
                                    <span className="truncate px-0.5 text-ui-sm font-medium text-fg-1">{work.title}</span>
                                    <span className="truncate px-0.5 text-label text-fg-3">{work.author}</span>
                                </button>
                            </li>
                        );
                        return on
                            ? [
                                  card,
                                  <li
                                      key={work.id + ':details'}
                                      className="col-span-full flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-line bg-panel px-3 py-2.5"
                                  >
                                      <span className="min-w-0 text-ui font-semibold text-fg-1 [overflow-wrap:anywhere]">{work.title}</span>
                                      <span className="text-ui-sm text-fg-2">{lt('showcase.author', {name: work.author})}</span>
                                      <span className="text-ui-sm text-fg-2">{lt('showcase.base', {name: showcaseBaseName(work.enemyId)})}</span>
                                      <Button
                                          className="ml-auto"
                                          size="sm"
                                          variant="outline"
                                          nativeButton={false}
                                          render={<a href={'/community?work=' + encodeURIComponent(work.id) + '#browse'} />}
                                      >
                                          <ExternalLink />
                                          {lt('showcase.view')}
                                      </Button>
                                  </li>
                              ]
                            : [card];
                    })}
                </ul>
            )}
            {list.hasNextPage && (
                <Button className="justify-self-center" variant="ghost" size="sm" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                    {lt('showcase.more')}
                </Button>
            )}
        </DialogShell>
    );
}

const enemyNames = defineDataResource('data/catalogs/map-enemy-names.json', value => value as {families: Record<string, {zh: string; en: string}>});

const enemyTypes = defineDataResource(
    'data/authoring/enemy-types.json',
    value => new Map((value as {types: {id: string; name: string; family?: string}[]}).types.map(type => [type.id, type]))
);
