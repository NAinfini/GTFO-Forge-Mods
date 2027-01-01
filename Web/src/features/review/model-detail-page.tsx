import {useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject} from 'react';
import {useQuery} from '@tanstack/react-query';
import {downloadBlob} from '../../shared/lib/download-blob.ts';
import {Link, Navigate, useNavigate} from '@tanstack/react-router';
import {ArrowLeft, Box, Download, Grid3x3, LogIn, Wrench} from 'lucide-react';
import {Button} from '../../shared/ui/button.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {HeadingWithHelp} from '../../shared/ui/help-popover.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {IconTile} from '../../shared/visual/pieces.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {languageTag, t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {useSession} from '../../shared/api/queries.ts';
import {fetchSceneJson, SceneLoadProgress, trackRoomDetails} from '../../shared/render/load-progress.ts';
import {ViewportLoadProgress} from '../../shared/render/viewport-load-progress.tsx';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {downloadResponse} from '../../shared/lib/model-downloads.ts';
import {sha256Bytes} from '../../forge/lib/hash.ts';
import {assetPaths} from '../../forge/asset-paths.ts';
import {endpoints} from '../../forge/api-contract.ts';
import {detailLevels, modelCategoryUse, type ReviewFamily, type ReviewModel, type ReviewRoomModel} from '../../forge/review-catalog.ts';
import type {LibraryCard} from '../../forge/library-cards.ts';
import {loadNativeModelParts} from '../../forge/model-parts-library.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {libraryCatalogQuery, libraryDetailsQuery, hasListView, modelUseBlocked, rememberListView, reportLoad} from './library-data.ts';
import {ModelStage, type StageAction} from './model-stage.ts';
import {cardName, categoryLabel, categoryLook, enemyFamilyName, LoadFailed, nativeLabel} from './library-look.tsx';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import type {AssistantView} from '../../shared/editor/assistant/assistant-view.ts';
import {afterStepFrames, toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';
import {formatBytes} from '../../shared/i18n/format.ts';
import {errorMessage} from '../../forge/json.ts';
import {editorsHere, inWorkshop} from '../../shared/desktop-host.ts';

// /models/<模型标识>：模型库里一个模型的整页详情，整页放在一屏里（宽屏不滚动）。
// 顶上一行：返回、分类图标、名字，右端「用于作品」「下载」（不能用于作品时，按钮上直接写原因）。下面左边是 3D 预览，预览下方是细节等级（低 / 原版）
// 和一排基本信息；右边是按分类浏览的动作与姿势。只显示数据里真有的东西：没有的项不写，缺的档不能选。
// 预览默认低档，原版只在这里明确选择后才读取；下载低档或原版都要登录，并由服务端计数。

export type ModelTier = keyof typeof detailLevels;
// The local map workshop carries the Low tier only (FORGE-FRAMEWORK §3.7).
const tiers: readonly ModelTier[] = inWorkshop() ? ['low'] : ['low', 'original'];
const roomAssetsUrl = `/${assetPaths.maps}/room-assets.json`;
// 房间预览要按门型配对门洞，读的是同步数据；进房间详情前先备好。
const roomPreviewResources = ['data/native/room-door-facts.json'];
const useNumber = () => {
    const language = useLanguage();
    return (value: number) => value.toLocaleString(languageTag(language));
};
const metres = (value: number) => Number(value.toFixed(value < 10 ? 2 : 1)).toLocaleString();
const dimensions = (size: readonly number[]) => `${metres(size[0]!)} × ${metres(size[1]!)} × ${metres(size[2]!)} m`;

// —— 动作分类：分类就是数据里每个动作自带的 category，姿势单列一类；排列按玩家找东西的顺序 ——
const categoryOrder = [
    'pose',
    'meme',
    'locomotion',
    'movement',
    'attack',
    'melee',
    'rifle',
    'pistol',
    'hit',
    'detection',
    'hibernate',
    'special',
    'equipment',
    'consumable',
    'interaction',
    'recovery',
    'animation',
    'other'
];
const categoryKey = (category: string) => (categoryOrder.includes(category) ? category : 'other');
const categoryName = (category: string) => t('review.actionCategory.' + category);
/** 游戏里的动画名就是真名：下划线和驼峰拆成空格，原样保留每个词。 */
const readableName = (name: string) =>
    name
        .replace(/_/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/\s+/g, ' ')
        .trim();
function actionName(action: StageAction): string {
    if (action.label) return t(action.label);
    return action.name ? readableName(action.name) : categoryName(categoryKey(action.category));
}

// —— 版面 ——

interface Fact {
    label: string;
    value: ReactNode;
    mono?: boolean;
    wide?: boolean;
}
interface ShellProps {
    card: LibraryCard | undefined;
    name: string;
    stage: ReactNode;
    tools?: ReactNode;
    tierPicker?: ReactNode;
    actions: ReactNode;
    facts: Fact[];
    list?: ReactNode;
}

function Facts({facts}: {facts: Fact[]}) {
    if (!facts.length) return null;
    return (
        <dl data-model-facts="" className="m-0 flex min-w-0 flex-wrap gap-x-6 gap-y-2">
            {facts.map(fact => (
                <div key={fact.label} className={cn('grid min-w-0 gap-0.5', fact.wide && 'max-w-full')}>
                    <dt className="text-label text-fg-3">{fact.label}</dt>
                    <dd
                        className={cn('m-0 min-w-0 truncate text-ui text-fg-1', fact.mono && 'font-mono text-ui-sm tabular-nums')}
                        title={typeof fact.value === 'string' ? fact.value : undefined}
                    >
                        {fact.value}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

function DetailShell({card, name, stage, tools, tierPicker, actions, facts, list}: ShellProps) {
    const look = card ? categoryLook(card.category) : null;
    return (
        <div className="flex min-h-full w-full flex-col gap-3 px-6 pt-3 pb-5 min-[1051px]:h-full max-[1050px]:px-4 max-[760px]:px-3">
            <header className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                    <BackLink card={card} />
                    <span aria-hidden="true" className="h-6 w-px shrink-0 bg-line" />
                    {look && <IconTile icon={look.icon} tone={look.tone} size="sm" />}
                    <h1 id="model-detail-name" data-asset-id={card?.id} className="m-0 min-w-0 truncate text-section text-fg-1" title={name}>
                        {name}
                    </h1>
                </div>
                <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 max-[760px]:w-full max-[760px]:items-start max-[760px]:justify-stretch max-[760px]:[&>*]:flex-1">
                    {actions}
                </div>
            </header>
            <div className={cn('grid min-h-0 flex-1 gap-4', list && 'min-[1051px]:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]')}>
                <div className="flex min-h-0 min-w-0 flex-col gap-3">
                    <section
                        aria-label={t('review.ui.interactive3dModelAria')}
                        data-model-detail={card?.id}
                        className="relative isolate min-h-[300px] flex-1 overflow-hidden rounded-panel border border-line bg-stage-3d max-[1050px]:h-[min(60vh,520px)] max-[1050px]:flex-none max-[760px]:h-[min(52vh,360px)] max-[760px]:min-h-[260px]"
                    >
                        {stage}
                        {tools && <div className="pointer-events-none absolute inset-x-3 top-3 z-[3] flex items-start justify-end gap-2">{tools}</div>}
                    </section>
                    {(tierPicker || facts.length > 0) && (
                        <div className="grid shrink-0 gap-3 rounded-panel border border-line bg-panel px-4 py-3">
                            {tierPicker}
                            <Facts facts={facts} />
                        </div>
                    )}
                </div>
                {list}
            </div>
        </div>
    );
}

/** 3D 区：画布、读取进度，以及它需要说的一句话（没有预览、打开失败、浏览器不支持）。 */
function Stage({host, progress, message}: {host: RefObject<HTMLDivElement | null>; progress: SceneLoadProgress; message: string | null}) {
    return (
        <div className="absolute inset-0 overflow-hidden">
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-[radial-gradient(ellipse_at_50%_100%,rgb(255_255_255/.06),transparent_70%)]"
            />
            <div
                ref={host}
                role="region"
                aria-label={t('review.ui.interactive3dModelAria')}
                data-library-stage=""
                className="absolute inset-0 [&>canvas]:block [&>canvas]:touch-none"
            />
            {message && (
                <p
                    role="status"
                    className="pointer-events-none absolute inset-0 z-[2] m-0 grid place-items-center bg-stage-3d p-6 text-center text-ui whitespace-pre-line text-stage-ink-2"
                >
                    {message}
                </p>
            )}
            <ViewportLoadProgress progress={progress} />
        </div>
    );
}

const stageButton =
    'pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-key px-2.5 text-ui-sm font-medium text-stage-ink-2 transition-colors duration-(--ui-dur-fast) ' +
    'hover:bg-[rgb(255_255_255/.08)] hover:text-white aria-pressed:bg-[rgb(255_255_255/.14)] aria-pressed:text-white outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent';
const stagePill =
    'pointer-events-auto flex items-center gap-0.5 rounded-control border border-[rgb(255_255_255/.10)] bg-[rgb(20_24_27/.72)] p-0.5 shadow-e2 backdrop-blur-sm';

function StageTools({stage, wire}: {stage: ModelStage; wire: boolean}) {
    return (
        <>
            <div role="group" aria-label={t('review.ui.cameraViews')} className={stagePill}>
                {(['front', 'side', 'back'] as const).map(side => (
                    <button key={side} type="button" className={stageButton} data-stage-view={side} onClick={() => stage.view3d(side)}>
                        {t('review.ui.' + side)}
                    </button>
                ))}
            </div>
            <div className={stagePill}>
                <button type="button" className={stageButton} aria-pressed={wire} data-stage-wire="" onClick={() => stage.setWire(!wire)}>
                    <Grid3x3 className="size-3.5" />
                    {t('review.ui.wireframe')}
                </button>
            </div>
        </>
    );
}

/** 细节等级：预览下方一排两档，每档写面数；数据里没有的档不能选。 */
function TierPicker({family, tier, onChange}: {family: ReviewFamily<ReviewModel>; tier: ModelTier; onChange: (tier: ModelTier) => void}) {
    const number = useNumber();
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <span className="shrink-0 text-ui-sm font-medium text-fg-2">
                <HeadingWithHelp help={t('review.ui.detailPurpose.' + tier)}>{t('review.ui.detailLevelHeading')}</HeadingWithHelp>
            </span>
            <div
                role="radiogroup"
                aria-label={t('review.ui.modelDetailLevelAria')}
                data-model-tiers=""
                className={cn(
                    '@container grid min-w-0 flex-1 gap-1 rounded-control border border-line bg-raised p-0.5 max-[760px]:basis-full',
                    tiers.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                )}
            >
                {tiers.map(level => {
                    const model = family.levels[level],
                        checked = level === tier;
                    return (
                        <button
                            key={level}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            disabled={!model}
                            data-tier={level}
                            title={model ? undefined : t('review.lib.tierMissing')}
                            onClick={() => onChange(level)}
                            className={cn(
                                'flex min-w-0 items-baseline justify-center gap-2 rounded-key px-2 py-1.5 whitespace-nowrap transition-[background-color,box-shadow] duration-(--ui-dur-fast)',
                                'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent @max-[620px]:flex-col @max-[620px]:items-center @max-[620px]:gap-0',
                                checked ? 'bg-accent-soft shadow-[inset_0_0_0_1px_var(--ui-accent-line)]' : 'hover:bg-hover',
                                !model && 'cursor-not-allowed opacity-45 hover:bg-transparent'
                            )}
                        >
                            <span className={cn('text-ui font-semibold', checked ? 'text-accent-soft-ink' : 'text-fg-1')}>{t(detailLevels[level])}</span>
                            <span className={cn('truncate font-mono text-label tabular-nums', checked ? 'text-accent-soft-ink' : 'text-fg-3')}>
                                {model ? t('review.page.tierTriangles', {triangles: number(model.triangles)}) : t('review.lib.tierMissing')}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

/** Downloads one detail level of a model: the button's and download. Throws with the reason in the reader's words. */
async function downloadModel(target: ReviewModel) {
    const response = await downloadResponse(endpoints.models + '/' + encodeURIComponent(target.id) + '/download');
    const data = new Uint8Array(await response.arrayBuffer()),
        expected = response.headers.get('X-Forge-Sha256');
    if (!expected || (await sha256Bytes(data)) !== expected) throw Error(t('downloads.failed'));
    const filename = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? target.id + '.glb';
    downloadBlob(new Blob([data], {type: 'model/gltf-binary'}), filename);
}
function DownloadButton({model, signedIn}: {model: ReviewModel | undefined; signedIn: boolean}) {
    const [busy, setBusy] = useState(false);
    async function download(target: ReviewModel) {
        setBusy(true);
        try {
            await downloadModel(target);
        } catch (error) {
            notify(errorMessage(error), {id: 'model-download', type: 'error'});
        } finally {
            setBusy(false);
        }
    }
    if (!model)
        return (
            <Button variant="outline" data-library-download="" disabled disabledReason={t('review.lib.downloadNone')}>
                <Download />
                {t('review.lib.download')}
            </Button>
        );
    if (!signedIn)
        return (
            <Button variant="outline" nativeButton={false} data-library-download="" data-library-signin="" render={<Link to="/account" />}>
                <LogIn />
                {t('review.lib.downloadSignIn')}
            </Button>
        );
    return (
        <Button data-library-download="" data-download-level={model.level} loading={busy} onClick={() => void download(model)}>
            <Download />
            {t('review.lib.download')}
        </Button>
    );
}

/** 「用于作品」：能用就是去工坊的链接；不能用时按钮本身就写着为什么不能用。 */
function UseButton({href, reason}: {href?: string; reason?: string}) {
    if (href && !reason)
        return (
            <Button variant="secondary" nativeButton={false} data-library-use="" render={<a href={href} />}>
                <Wrench />
                {t('review.ui.useInWork')}
            </Button>
        );
    return (
        <Button variant="secondary" data-library-use="" data-library-use-reason="" disabled>
            <Wrench />
            {reason}
        </Button>
    );
}

// —— 动作与姿势 ——

interface ActionRow {
    action: StageAction;
    name: string;
    category: string;
}
const chip =
    'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-ui-sm font-medium transition-colors duration-(--ui-dur-fast) outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent';

/** `needle` in lower case, trimmed. */
const actionMatches = (row: ActionRow, needle: string) => !needle || (row.name + ' ' + (row.action.name ?? '')).toLowerCase().includes(needle);

function ActionsPanel({rows, selected, onChoose}: {rows: ActionRow[]; selected: string | null; onChoose: (key: string) => void}) {
    const number = useNumber();
    const [query, setQuery] = useState(''),
        [category, setCategory] = useState<string | null>(null);
    const groups = useMemo(() => {
        const map = new Map<string, ActionRow[]>();
        for (const row of rows) {
            const list = map.get(row.category) ?? [];
            list.push(row);
            map.set(row.category, list);
        }
        return categoryOrder.filter(key => map.has(key)).map(key => ({key, rows: map.get(key)!}));
    }, [rows]);
    const needle = query.trim().toLowerCase();
    const shown = groups
        .filter(group => !category || group.key === category)
        .map(group => ({...group, rows: group.rows.filter(row => actionMatches(row, needle))}))
        .filter(group => group.rows.length);
    const flat = !!category || groups.length < 2;
    return (
        <section
            aria-labelledby="model-actions-title"
            data-library-actions=""
            className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-panel max-[1050px]:h-[min(70vh,560px)]"
        >
            <div className="grid shrink-0 gap-2 border-b border-line px-3 pt-3 pb-2.5">
                <h2 id="model-actions-title" className="m-0 text-ui font-semibold text-fg-1">
                    {t('review.ui.actionsAndPosesAria')}
                </h2>
                {rows.length > 12 && (
                    <SearchInput
                        value={query}
                        onValueChange={setQuery}
                        label={t('review.ui.searchActionsAndPosesAria')}
                        clearLabel={t('review.ui.clearSearch')}
                        placeholder={t('review.ui.searchActionsPlaceholder')}
                    />
                )}
                {groups.length > 1 && (
                    <div role="group" aria-label={t('review.ui.actionCategoryLabel')} data-action-categories="" className="flex flex-wrap gap-1.5">
                        {[
                            {key: null, label: t('review.ui.allActions'), count: rows.length},
                            ...groups.map(group => ({key: group.key, label: categoryName(group.key), count: group.rows.length}))
                        ].map(item => {
                            const on = category === item.key;
                            return (
                                <button
                                    key={item.key ?? 'all'}
                                    type="button"
                                    aria-pressed={on}
                                    data-action-category={item.key ?? 'all'}
                                    onClick={() => setCategory(item.key)}
                                    className={cn(
                                        chip,
                                        on ? 'border-accent-line bg-accent-soft text-accent-soft-ink' : 'border-line text-fg-2 hover:bg-hover hover:text-fg-1'
                                    )}
                                >
                                    {item.label}
                                    <span className={cn('font-mono text-label tabular-nums', on ? 'text-accent-soft-ink' : 'text-fg-3')}>
                                        {number(item.count)}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
            <div
                role="group"
                aria-label={t('review.ui.actionsAndPosesAria')}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-2 [scrollbar-width:thin]"
            >
                {shown.length ? (
                    shown.map(group => (
                        <div key={group.key} role="group" aria-label={categoryName(group.key)}>
                            {!flat && (
                                <h3 className="sticky top-0 z-[1] m-0 flex h-7 items-center gap-2 bg-panel px-2 text-label font-semibold text-fg-3">
                                    {categoryName(group.key)}
                                </h3>
                            )}
                            {group.rows.map(({action, name}) => (
                                <ListRow
                                    key={action.key}
                                    data-action-key={action.key}
                                    selected={selected === action.key}
                                    onClick={() => onChoose(action.key)}
                                    title={<span title={action.name && action.name !== name ? action.name : undefined}>{name}</span>}
                                    className="h-7 text-ui-sm"
                                    trailing={
                                        action.type !== 'pose' && action.duration !== undefined ? (
                                            <span className="font-mono tabular-nums">{action.duration.toFixed(2)} s</span>
                                        ) : undefined
                                    }
                                />
                            ))}
                        </div>
                    ))
                ) : (
                    <p className="m-0 px-2 py-3 text-ui-sm text-fg-3">{t('review.action.noMatchingActions')}</p>
                )}
            </div>
        </section>
    );
}

/** How long a page command waits for the model or room to be on screen. */
const shownWait = 60000;
const assistantLine = (tool: string) => t('assistant.page.library' + tool.slice('library_'.length).replace(/^./, letter => letter.toUpperCase()));
const searchOnList = 'Searching works on the list page; go there with site_go {page:"library"}';
/** The one object a library page shows: the view tools take its id or nothing. */
const ownOnly = (id: string, objects: readonly string[] | null) => !objects || objects.every(row => row === id);

// —— 模型 ——

function ModelBody({card, family, tier, onTier}: {card: LibraryCard; family: ReviewFamily<ReviewModel>; tier: ModelTier; onTier: (tier: ModelTier) => void}) {
    const naming = useModelPartNames(),
        number = useNumber(),
        language = useLanguage();
    const signedIn = !!useSession().data;
    const [stage] = useState(() => new ModelStage(reportLoad));
    useEffect(() => () => stage.dispose(), [stage]);
    const snapshot = useSyncExternalStore(stage.subscribe, stage.getSnapshot);
    // 没有这一档时退到最轻的那一档显示，切换条照实标出哪档缺。
    const model = family.levels[tier] ?? tiers.map(level => family.levels[level]).find(Boolean);
    const shownTier = (model?.level ?? tier) as ModelTier;
    const host = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        stage.attach(host.current!);
        return () => stage.detach();
    }, [stage]);
    // 换档只换几何，正在放的动作留着。
    useEffect(() => {
        if (model) void stage.load(model, stage.getSnapshot().selected);
    }, [model, stage]);
    const use = modelCategoryUse(card.category);
    const availability = useQuery({
        queryKey: ['model-library-availability', family.id, family.available],
        staleTime: Infinity,
        enabled: use === 'free',
        queryFn: async ({signal}) => {
            await loadNativeModelParts(signal);
            return {blocked: modelUseBlocked(card.category, family.id, family.available)};
        }
    });
    const loaded = snapshot.status === 'ready' && snapshot.modelId === model?.id;
    const rows = useMemo<ActionRow[]>(
        () =>
            loaded
                ? snapshot.actions.map(action => ({action, name: actionName(action), category: action.type === 'pose' ? 'pose' : categoryKey(action.category)}))
                : [],
        [loaded, snapshot.actions, language]
    );
    const useReason =
        use === 'technical'
            ? t('review.lib.useTechnical')
            : availability.isPending
              ? t('review.ui.checkingAvailability')
              : availability.data?.blocked === null
                ? undefined
                : t(availability.data?.blocked ?? 'review.lib.useNotInWorkshop');
    const message =
        snapshot.status === 'empty'
            ? t('review.lib.noPreview')
            : snapshot.status === 'failed'
              ? t('review.lib.previewFailed')
              : snapshot.status === 'webgl'
                ? snapshot.webgl
                : null;
    const name = enemyFamilyName(card.category, family.id) ?? nativeLabel(card, naming.name(family));
    const facts: Fact[] = [];
    if (model) {
        facts.push({label: t('review.stat.triangles'), value: number(model.triangles), mono: true});
        if (model.textureCount !== undefined)
            facts.push({
                label: t('review.page.textures'),
                mono: true,
                value:
                    model.textureCount === 0
                        ? t('review.stat.none')
                        : model.textureMax
                          ? t('review.page.textureFacts', {count: number(model.textureCount), size: model.textureMax})
                          : number(model.textureCount)
            });
        facts.push({label: t('review.stat.fileSize'), value: formatBytes(model.bytes), mono: true});
        if (model.materials) facts.push({label: t('review.stat.materials'), value: number(model.materials), mono: true});
        if (model.drawParts) facts.push({label: t('review.stat.drawParts'), value: number(model.drawParts), mono: true});
        if (model.joints) facts.push({label: t('review.stat.rigJoints'), value: number(model.joints), mono: true});
        if (model.name) facts.push({label: t('review.stat.nativeName'), value: model.name, mono: true, wide: true});
    }
    const navigate = useNavigate(),
        useHref = '/model-workshop?part=' + encodeURIComponent(family.id);
    const levels = tiers.filter(level => family.levels[level]);
    const factRows = () => facts.map(fact => ({label: fact.label, value: String(fact.value)}));
    // 看图命令用的就是屏幕上的这个舞台；视角、线框走按钮的同一个函数。
    const view: AssistantView = {
        stage: () => stage.shot(),
        bounds: objects => (ownOnly(family.id, objects) ? stage.box() : null),
        get front() {
            return stage.front();
        },
        ready: async signal => {
            if (!model) throw Error(t('review.lib.noPreview'));
            await stage.whenShown(model.id, signal);
        },
        async focus(objects) {
            if (!ownOnly(family.id, objects)) return false;
            stage.frameWhole();
            await afterStepFrames(new AbortController().signal, 0);
            return true;
        },
        controls: () => {
            const now = stage.playing();
            return {
                side: {
                    summary: 'Turns the camera on screen to the front, the side or the back of the model, as its buttons do.',
                    values: ['front', 'side', 'back'],
                    // The camera turns freely afterwards, so there is no value to read back.
                    get: () => null,
                    set: value => stage.view3d(value as 'front' | 'side' | 'back')
                },
                wire: {
                    summary: 'Draws the model as wireframe.',
                    values: [true, false],
                    get: () => stage.getSnapshot().wire,
                    set: value => stage.setWire(value as boolean)
                },
                ...(now
                    ? {
                          playing: {
                              summary: 'Plays or pauses the action library_action started.',
                              values: [true, false],
                              get: () => stage.playing()?.playing ?? null,
                              set: (value: string | number | boolean) => stage.setPlaying(value as boolean)
                          },
                          time: {
                              summary: 'The moment of the action that is shown; setting it pauses there, so a picture shows exactly that pose.',
                              values: {min: 0, max: Math.floor(now.duration * 1000) / 1000, unit: 's'},
                              get: () => Math.round((stage.playing()?.time ?? 0) * 1000) / 1000,
                              set: (value: string | number | boolean) => stage.holdAt(value as number)
                          }
                      }
                    : {})
            };
        }
    };
    const actionRow = ({action, name, category}: ActionRow) => ({
        id: action.key,
        name,
        category,
        ...(action.type === 'pose' || action.duration === undefined ? {} : {seconds: Math.round(action.duration * 100) / 100})
    });
    /** The rows of the model on screen now, not of the render these tools were made in. */
    const actionRows = (): ActionRow[] =>
        stage
            .getSnapshot()
            .actions.map(action => ({action, name: actionName(action), category: action.type === 'pose' ? 'pose' : categoryKey(action.category)}));
    /** Waits for the model on screen; the reason when it cannot be shown. */
    const settled = (id: string) => stage.whenShown(id, AbortSignal.timeout(shownWait)).then(() => null, errorMessage);
    useAssistantPage({
        page: 'library',
        summary: async () =>
            '[Open page]\nModel library, model "' +
            name +
            '" (id ' +
            family.id +
            ', ' +
            categoryLabel(card.category) +
            '). Detail levels: ' +
            levels.join(', ') +
            '; shown: ' +
            shownTier +
            '.\n\n[Request]',
        data: () => ({id: family.id, name, category: card.category, levels, shown: shownTier, facts: factRows(), actions: actionRows().map(actionRow)}),
        view,
        run: async ({name: tool, input}) => {
            const line = assistantLine(tool);
            switch (tool) {
                case 'library_model': {
                    const {
                        query = '',
                        actionCategory,
                        offset = 0,
                        limit = 40
                    } = input as {query?: string; actionCategory?: string; offset?: number; limit?: number};
                    await loadNativeModelParts();
                    const blocked = modelUseBlocked(card.category, family.id, family.available),
                        noPreview = model ? await settled(model.id) : t('review.lib.noPreview'),
                        all = noPreview ? [] : actionRows(),
                        counts = new Map<string, number>(),
                        needle = query.trim().toLowerCase();
                    for (const row of all) counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
                    if (actionCategory && !counts.has(actionCategory))
                        return toolRefused('NOT_FOUND', 'No actions of this category; this model has ' + ([...counts.keys()].join(', ') || 'none'), line);
                    const found = all.filter(row => (!actionCategory || row.category === actionCategory) && actionMatches(row, needle));
                    return toolDone(
                        {
                            id: family.id,
                            name,
                            category: categoryLabel(card.category),
                            levels,
                            shown: shownTier,
                            facts: factRows(),
                            canUse: !blocked,
                            ...(blocked ? {whyNot: t(blocked)} : {}),
                            ...(noPreview ? {noPreview} : {}),
                            playing: stage.getSnapshot().selected,
                            actionCategories: [...counts].map(([id, count]) => ({id, name: categoryName(id), count})),
                            actions: {total: found.length, items: found.slice(offset, offset + limit).map(actionRow)}
                        },
                        line
                    );
                }
                case 'library_action': {
                    const noPreview = model ? await settled(model.id) : t('review.lib.noPreview');
                    if (noPreview) return toolRefused('FAILED', noPreview, line, noPreview);
                    if (input.action === undefined) {
                        await stage.stop();
                        return toolDone({playing: stage.getSnapshot().selected}, line);
                    }
                    const row = actionRows().find(entry => entry.action.key === input.action);
                    if (!row) return toolRefused('NOT_FOUND', 'This model has no such action; library_model lists them (actions, id)', line);
                    await stage.choose(row.action.key);
                    if (stage.getSnapshot().selected !== row.action.key)
                        return toolRefused('FAILED', 'The action did not start: its file could not be read, or another action was chosen meanwhile', line);
                    return toolDone({playing: actionRow(row)}, line);
                }
                case 'library_level': {
                    const level = tiers.find(row => row === input.level);
                    if (!level || !family.levels[level])
                        return toolRefused('NOT_FOUND', 'This model has no such detail level', line, t('review.lib.tierMissing'));
                    if (level !== shownTier) onTier(level);
                    const why = await settled(family.levels[level].id);
                    return why ? toolRefused('FAILED', why, line, why) : toolDone({shown: level}, line);
                }
                case 'library_download':
                    if (!model) return toolRefused('NOT_FOUND', 'This model has no file to download', line, t('review.lib.downloadNone'));
                    if (!signedIn) return toolRefused('FAILED', 'The player is not signed in; downloads need an account', line, t('review.lib.downloadSignIn'));
                    try {
                        await downloadModel(model);
                        return toolDone({downloaded: true, level: shownTier}, line);
                    } catch (error) {
                        const why = errorMessage(error);
                        return toolRefused('FAILED', why, line, why);
                    }
                case 'library_use': {
                    if (!editorsHere()) return toolRefused('INVALID', 'The editors are in the local map workshop', line);
                    await loadNativeModelParts();
                    const blocked = modelUseBlocked(card.category, family.id, family.available);
                    if (blocked) return toolRefused('INVALID', t(blocked), line, t(blocked));
                    void navigate({href: useHref});
                    return {...toolDone({opened: 'model workshop'}, line), opens: 'model'};
                }
                default:
                    return toolRefused('NOT_FOUND', searchOnList, line);
            }
        }
    });
    return (
        <DetailShell
            card={card}
            name={name}
            stage={<Stage host={host} progress={stage.progress} message={message} />}
            tools={loaded ? <StageTools stage={stage} wire={snapshot.wire} /> : undefined}
            tierPicker={<TierPicker family={family} tier={shownTier} onChange={onTier} />}
            actions={
                <>
                    {editorsHere() && <UseButton href={useHref} reason={useReason} />}
                    <DownloadButton model={model} signedIn={signedIn} />
                </>
            }
            facts={facts}
            list={
                rows.length > 0 ? <ActionsPanel key={family.id} rows={rows} selected={snapshot.selected} onChoose={key => void stage.choose(key)} /> : undefined
            }
        />
    );
}

// —— 房间 ——

type RoomViewer = ReturnType<(typeof import('../../shared/render/map-room-viewer.ts'))['mountRoomViewer']>;

function RoomBody({card, model}: {card: LibraryCard; model: ReviewRoomModel}) {
    const language = useLanguage(),
        number = useNumber(),
        host = useRef<HTMLDivElement>(null);
    const progress = useMemo(() => new SceneLoadProgress(), [model.id]);
    const [parts, setParts] = useState<number | null>(null),
        [failed, setFailed] = useState(false);
    const viewer = useRef<RoomViewer | null>(null);
    /** Whether the room is drawn, or why it cannot be: what the view tools wait for. */
    const shown = useRef<'loading' | 'ready' | Error>('loading');
    const assets = useQuery({
        queryKey: ['library', 'room-assets'],
        staleTime: Infinity,
        queryFn: async ({signal}) => ((await fetchSceneJson(roomAssetsUrl, signal)) as {models: unknown[]}).models
    });
    useEffect(() => {
        if (!assets.error) return;
        shown.current = assets.error;
        reportLoad(assets.error);
    }, [assets.error]);
    // 房间预览自己写一份文字，换语言时重新挂一次。
    useEffect(() => {
        const node = host.current!;
        let live = true,
            mounted: RoomViewer | null = null;
        shown.current = 'loading';
        setParts(null);
        setFailed(false);
        progress.begin();
        if (!assets.data)
            return () => {
                live = false;
                progress.cancel();
                node.replaceChildren();
            };
        (async () => {
            const [{mountRoomViewer}, {loadNativeRoom}] = await Promise.all([
                import('../../shared/render/map-room-viewer.ts'),
                import('../../shared/api/native-room-detail.ts'),
                preloadDataResources(roomPreviewResources)
            ]);
            if (!live) return;
            node.replaceChildren();
            mounted = mountRoomViewer(node, assets.data, {preview: true, loadProgress: progress});
            viewer.current = mounted;
            mounted.clear();
            const template = await trackRoomDetails(progress, () => loadNativeRoom(model.roomTemplate));
            if (!live) return;
            setParts(template.room?.items?.length ?? null);
            await mounted.show(template);
            if (!live) return;
            progress.finish();
            shown.current = 'ready';
        })().catch(error => {
            if (live) {
                mounted?.clear();
                viewer.current = null;
                node.replaceChildren();
                progress.cancel();
                setFailed(true);
                reportLoad(error);
                shown.current = error instanceof Error ? error : Error(String(error));
            }
        });
        return () => {
            live = false;
            progress.cancel();
            mounted?.dispose();
            viewer.current = null;
            node.replaceChildren();
            node.classList.remove('map-room-viewer', 'map-room-viewer-preview');
        };
    }, [model, assets.data, language, progress]);
    const size = model.roomTemplate.room?.size,
        areas = (model.roomTemplate.areas as unknown as unknown[] | undefined)?.length ?? 0;
    const facts: Fact[] = [];
    if (size && size.length >= 3) facts.push({label: t('review.stat.roomSize'), value: dimensions(size), mono: true});
    if (areas) facts.push({label: t('review.stat.areas'), value: number(areas), mono: true});
    if (parts !== null) facts.push({label: t('review.stat.roomParts'), value: number(parts), mono: true});
    const account = () => ({
        id: card.id,
        name: model.name,
        category: categoryLabel(card.category),
        facts: facts.map(fact => ({label: fact.label, value: String(fact.value)}))
    });
    useAssistantPage({
        page: 'library',
        summary: async () => '[Open page]\nModel library, room "' + model.name + '" (id ' + card.id + ', ' + categoryLabel(card.category) + ').\n\n[Request]',
        data: account,
        view: {
            stage: () => viewer.current?.scene()?.shot() ?? null,
            bounds: objects => (ownOnly(card.id, objects) ? (viewer.current?.scene()?.boundsOf(null) ?? null) : null),
            // As on the map: looking along +Z from the south.
            front: [0, 1],
            async ready(signal) {
                while (shown.current === 'loading' || viewer.current?.scene()?.stats.loading) {
                    signal.throwIfAborted();
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
                if (shown.current instanceof Error) throw shown.current;
            },
            async focus(objects) {
                if (!ownOnly(card.id, objects)) return false;
                viewer.current?.scene()?.frame();
                await afterStepFrames(new AbortController().signal, 0);
                return true;
            }
        },
        run: async ({name: tool}) => {
            const line = assistantLine(tool);
            if (tool === 'library_model')
                return toolDone({...account(), canUse: true, use: {tool: 'site_create', args: {workshop: 'room', start: 'native:' + card.id}}}, line);
            if (tool === 'library_use')
                return toolRefused(
                    'INVALID',
                    'A room starts a work in the room workshop: site_create {workshop:"room", start:"native:' +
                        card.id +
                        '"}. To place it in a level, use room_add in the map workshop',
                    line
                );
            if (tool === 'library_search') return toolRefused('NOT_FOUND', searchOnList, line);
            return toolRefused('INVALID', 'This is a room: it has no detail levels, download or actions. view_capture shows it', line);
        }
    });
    return (
        <DetailShell
            card={card}
            name={model.name}
            stage={<Stage host={host} progress={progress} message={failed ? t('review.lib.previewFailed') : null} />}
            actions={
                <Button variant="secondary" nativeButton={false} data-library-use="" render={<Link to="/room-editor" />}>
                    <Wrench />
                    {t('review.lib.useRoom')}
                </Button>
            }
            facts={facts}
        />
    );
}

// —— 页面 ——

function Detail({card, level}: {card: LibraryCard; level: ModelTier | undefined}) {
    const details = useQuery(libraryDetailsQuery(card.category));
    const navigate = useNavigate();
    const family = details.data?.find(row => row.id === card.id);
    const setTier = (tier: ModelTier) =>
        void navigate({to: '/models/$modelId', params: {modelId: card.id}, search: tier === 'low' ? {} : {level: tier}, replace: true, resetScroll: false});
    // An address naming a tier this program does not carry (Original in the workshop) shows the Low tier and says why.
    const unavailable = level !== undefined && !tiers.includes(level);
    useEffect(() => {
        if (unavailable) notify(t('review.lib.workshopLowOnly'), {id: 'workshop-low-only'});
    }, [unavailable]);
    if (unavailable) level = 'low';
    if (details.isError) return <LoadFailed title={t('review.lib.loadFailed')} retry={() => void details.refetch()} />;
    if (!family)
        return (
            <DetailShell
                card={card}
                name={cardName(card)}
                stage={<Skeleton className="absolute inset-0 rounded-none bg-stage-3d" aria-label={t('review.ui.preparingPreview')} />}
                tierPicker={card.levels.length ? <Skeleton className="h-9" /> : undefined}
                actions={<Skeleton className="h-control w-40" />}
                facts={[]}
            />
        );
    if (family.model.roomTemplate) return <RoomBody key={card.id} card={card} model={family.model as ReviewRoomModel} />;
    return <ModelBody key={card.id} card={card} family={family as ReviewFamily<ReviewModel>} tier={level ?? 'low'} onTier={setTier} />;
}

function BackLink({card}: {card: LibraryCard | undefined}) {
    // 回模型库：列表若记着离开时的样子就照原样摆回；直接打开详情的，回到这个模型所在的分类并把它滚进视野。
    const back = () => {
        if (card && !hasListView()) rememberListView({category: card.category, query: '', searchCategory: null, scrollTop: null, opened: card.id});
    };
    return (
        <Button variant="ghost" size="sm" nativeButton={false} data-model-back="" render={<Link to="/models" onClick={back} />} className="-ml-2.5 shrink-0">
            <ArrowLeft />
            {t('review.page.library')}
        </Button>
    );
}

/** The /models/<id> page. */
export function ModelDetailPage({modelId, level}: {modelId: string; level: ModelTier | undefined}) {
    useLanguage();
    const catalog = useQuery(libraryCatalogQuery);
    const card = catalog.data?.byId.get(modelId);
    // 地址写的是某一档的编号时，换成这个模型本身的地址，并停在那一档。
    if (card && card.id !== modelId) {
        const variant = /-(low|original)$/.exec(modelId)?.[1] as ModelTier | undefined;
        return <Navigate to="/models/$modelId" params={{modelId: card.id}} search={variant && variant !== 'low' ? {level: variant} : {}} replace />;
    }
    return (
        <div
            data-router-page="library"
            data-page="library"
            data-model-page={modelId}
            aria-busy={catalog.isPending}
            data-ready={card ? 'true' : undefined}
            className="h-full min-h-0 w-full min-w-0 overflow-y-auto overscroll-contain text-ui text-fg-1"
        >
            {card && catalog.data ? (
                <Detail key={card.id} card={card} level={level} />
            ) : catalog.isError ? (
                <LoadFailed title={t('review.lib.catalogFailed')} retry={() => void catalog.refetch()} />
            ) : catalog.data ? (
                <div className="grid gap-3 px-6 pt-3 max-[760px]:px-3">
                    <div>
                        <BackLink card={undefined} />
                    </div>
                    <Empty
                        className="min-h-[50vh]"
                        icon={<EmptyIllustration compact art="search" tone="neutral" />}
                        title={t('review.page.notFound')}
                        actions={
                            <Button variant="outline" nativeButton={false} render={<Link to="/models" />}>
                                <Box />
                                {t('review.page.library')}
                            </Button>
                        }
                    />
                </div>
            ) : (
                <DetailShell
                    card={undefined}
                    name=""
                    stage={<Skeleton className="absolute inset-0 rounded-none bg-stage-3d" />}
                    tierPicker={<Skeleton className="h-9" />}
                    actions={<Skeleton className="h-control w-40" />}
                    facts={[]}
                />
            )}
        </div>
    );
}
