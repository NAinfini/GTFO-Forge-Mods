import * as React from 'react';
import {Check, ChevronDown, Eye, FilePlus2, FolderOpen, MoreHorizontal, Pencil, RefreshCw, Trash2, TriangleAlert, Upload, UsersRound, X} from 'lucide-react';
import {contentArt, projectLook, type Look} from '../visual/kinds.ts';
import {toneInk} from '../visual/tone.ts';
import {IconTile} from '../visual/pieces.tsx';
import {EmptyIllustration, type EmptyArt} from '../visual/empty-state.tsx';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {projectKindLabel} from '../storage/project-kinds.ts';
import {DialogShell} from '../editor/dialog-shell.tsx';
import {blankStart, useAssistantStarter} from '../editor/assistant/assistant-host.ts';
import type {SiteWorkshop} from '../../forge/assistant/site-assistant-tools.ts';
import {Button, IconButton} from './button.tsx';
import {Card, CardBody, CardMedia, CardMeta, CardTitle} from './card.tsx';
import {ContinueCard} from './continue-card.tsx';
import {Empty} from './empty.tsx';
import {StatusPage} from './status-page.tsx';
import {HoverCard, HoverCardContent, HoverCardTrigger} from './hover-card.tsx';
import {Input} from './input.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from './menu.tsx';
import {RecycleBinDialog, type RecycleBinSource, type WorkRemoval} from './recycle-bin.tsx';
import {ScrollArea} from './scroll-area.tsx';
import {SearchInput} from './search-input.tsx';
import {PublishedWorkSource} from './published-work-source.tsx';
import {Skeleton, useSkeletonEntrance} from './skeleton.tsx';
import {ToggleGroup, ToggleGroupItem} from './toggle-group.tsx';
import {relativeTime, useLocaleTag} from './work-card.tsx';

// 六个工坊共用的着陆页（规范 §3.5，地图作品库也用它）：
//   抬头：工坊图标方块和工坊名，右边「导入」（描边，全页只出现这一次）和唯一的琥珀主按钮（开始新作品）。
//   继续上次：本工坊最近改过的一件，和首页同一张继续卡（没有作品时不出现）。
//   我的作品：其余作品的卡片网格（不重复「继续上次」那一件），固定按最近编辑排序；超过 12 件才出现搜索。
//   回收区：抬头右侧始终有「回收区」按钮（有没有作品、手机宽度都在，回收区空时点开写「空」）。
//   没有作品时整块不显示，主按钮从抬头挪到页面中间的空状态里（一句话 + 这个按钮）。
// 主按钮打开「原版 / 空白 / 社区」选择器；工坊只有一种起点时直接开始，不弹选择器。模板只在选择器里出现。

type DataAttributes = {[key: `data-${string}`]: string | undefined};

interface WorkAction {
    id: string;
    label: string;
    icon?: React.ReactNode;
    danger?: boolean;
    disabled?: boolean;
    data?: DataAttributes;
    onSelect: () => void;
}

interface WorkItem {
    key: string;
    name: string;
    sourcePublication?: string;
    /** 名字下面一行：基于什么、多大。 */
    meta?: React.ReactNode;
    metaMultiline?: boolean;
    /** 卡片上方的图，通常是 `PreviewImage`。 */
    media: React.ReactNode;
    data?: DataAttributes;
    onOpen?: () => void;
    /** 「继续上次」的去处（地图：上次编辑的那一关）；不给就同 `onOpen`。 */
    onContinue?: () => void;
    /** 给了就在卡片菜单里出现「重命名」，原地改。 */
    onRename?: (name: string) => void;
    /** Saves this work as a backup file on this computer (the same file as the work menu's download); the page commands' site_export calls it.
     *  Rejects with the reason when the file cannot be made; the caller reports it, so it shows no toast of its own. */
    onBackup?: () => Promise<void>;
    /** Makes a copy of this work (the same function as the work menu's copy item); the page commands' site_duplicate calls it. Rejects with the reason when the copy fails. */
    onDuplicate?: () => Promise<void>;
    /** This work's deletion (the work menu's delete item asks and runs it through `removeWithConfirm`); the page commands' site_delete calls it. */
    removal?: WorkRemoval;
    actions?: readonly WorkAction[];
    /** 上次保存的时间（毫秒）：卡片上写相对时间，「继续上次」取最近的一件。 */
    updatedAt?: number;
    /** 工坊读这件作品时给出的打不开的原因；给了，「继续上次」就写「格式不支持」，不给「继续」。 */
    unreadable?: string | null;
}

interface WorkTemplate {
    key: string;
    title: string;
    meta?: React.ReactNode;
    media: React.ReactNode;
    data?: DataAttributes;
    onUse: () => void;
    /** 只读预览，不建作品。 */
    onPreview?: () => void;
    /** 悬停卡片时的几行补充。 */
    detail?: React.ReactNode;
    /** 同一模板的其他起点（原版的几个版本）。 */
    actions?: {label: string; items: readonly WorkAction[]};
}

interface WorksHomeProps {
    /** 这个工坊做的作品种类（rundown、weapon、enemy、room、behavior、model）：决定抬头、插画和继续卡的颜色。 */
    kind?: string;
    /** 元素 id 前缀：`${id}-new`、`${id}-import`、`${id}-works-title`。 */
    id: string;
    /** 工坊名（抬头上的字，也是整块区域的名字）。 */
    title: string;
    /** 主按钮的字，按工坊写（「从原版敌人开始」）；不给就是「新建」加作品种类（「新建装备」）。 */
    newLabel?: string;
    /** 空白起点；不给就没有「空白」页。 */
    onNew?: () => void;
    /** The page commands' way to the blank new work, without the new button's dialog: named `name`, or the workshop's default name. */
    onNewNamed?: (name?: string) => void;
    /** A page command starts from a choice this page may not be showing now (filtered, paged, another kind). True when it took the choice. */
    commandStart?: (key: string, name?: string) => boolean;
    /** 读不出来、不在卡片里的作品（页面另有一条提示列着它们）：页面命令的删除也认得。 */
    broken?: readonly {key: string; name: string; removal: WorkRemoval}[];
    /** 工坊自己的几种空白起点（房间的空房间与预制件）：给了就替代「空白」页里的单张卡。 */
    blank?: React.ReactNode;
    onImport: () => void;
    /** 工坊自己的导入入口，排在「导入文件」前面（模型工坊的「导入模型」）。 */
    headerExtra?: React.ReactNode;
    /** 拖到页面上的文件按「导入」处理。 */
    onDropFile?: (file: File) => void;
    /** 「空白」页上空白卡下面的其他起点（例如最近用过的零件）。 */
    blankExtra?: React.ReactNode;
    /** 社区起点：选择器「社区」页里的内容；不给就没有这一页。 */
    community?: React.ReactNode;
    /** 回收区（抬头上始终可见的按钮）。 */
    recycleBin?: {source: RecycleBinSource; onRestored?: (id: string) => void};
    busy?: boolean;
    /** 本机作品还在读。 */
    loading?: boolean;
    /** 本机作品读不出来：页面只写这一句。 */
    error?: string;
    /** 列表前必须先看到的一条提示（例如有记录读不出来）。 */
    notice?: React.ReactNode;
    works: readonly WorkItem[];
    worksEmpty?: string;
    worksData?: DataAttributes;
    /** 原版起点：选择器「原版」页的卡片。 */
    templates: readonly WorkTemplate[];
    /** 「原版」页右上角的数量或切换。 */
    templatesAside?: React.ReactNode;
    /** 「原版」页网格上方的搜索与筛选。 */
    templatesToolbar?: React.ReactNode;
    /** 「原版」页网格之后（分页状态）。 */
    templatesFooter?: React.ReactNode;
    templatesEmpty?: React.ReactNode;
    templatesData?: DataAttributes;
    /** 「原版」页的滚动容器（调用方按滚动加载更多）。 */
    templatesViewportRef?: React.Ref<HTMLDivElement>;
    className?: string;
    data?: DataAttributes;
    /** 属于这一页的弹窗和隐藏的文件输入。 */
    children?: React.ReactNode;
}

/** 卡片上的图：有图用图，没有就用这一项的图标。`contain` 让方形的发布缩略图完整放进 4:3 的框。 */
function PreviewImage({src, fit = 'cover', placeholder}: {src?: string | null; fit?: 'cover' | 'contain'; placeholder: React.ReactNode}) {
    const [failed, setFailed] = React.useState<string | null>(null);
    if (!src || failed === src)
        return (
            <span data-preview="placeholder" className="grid size-full place-items-center text-fg-4 [&_svg]:size-1/4 [&_svg]:max-h-10 [&_svg]:max-w-10">
                {placeholder}
            </span>
        );
    return (
        <img
            data-preview="image"
            src={src}
            alt=""
            width={384}
            height={288}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(src)}
            className={cn('size-full', fit === 'contain' ? 'object-contain' : 'object-cover')}
        />
    );
}

/** 作品的图：编辑器截过图就用截图；还没有时用它所基于的原版模板的缩略图；两样都没有才用图标。
 *  截图失败的原因写在图上，借来的或旧的图不会把它盖住。 */
function WorkPreviewImage({
    capture,
    basedOn,
    failure,
    placeholder
}: {
    capture?: string | null;
    basedOn?: string | null;
    failure?: string;
    placeholder: React.ReactNode;
}) {
    return (
        <span className="relative block size-full" data-work-preview={capture ? 'capture' : basedOn ? 'template' : 'placeholder'}>
            <PreviewImage src={capture ?? basedOn} fit={capture ? 'cover' : 'contain'} placeholder={placeholder} />
            {failure && (
                <span
                    data-preview-failure=""
                    title={failure}
                    className="absolute inset-x-1.5 bottom-1.5 flex min-w-0 items-center gap-1 rounded bg-chrome/90 px-1.5 py-0.5 text-ui-sm text-warn"
                >
                    <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
                    <span className="truncate">{t('site.worksCaptureFailed', {reason: failure})}</span>
                </span>
            )}
        </span>
    );
}

/** 手机两列，其余按 200px 一列铺满。 */
const cardGrid = 'grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))]';
/** The works list reading from this device: shown with the same entrance as every other loading placeholder. */
function WorksLoading() {
    const entrance = useSkeletonEntrance();
    return (
        <div className={cn('grid gap-6', entrance)} aria-busy="true">
            <Skeleton className="h-52 w-full rounded-overlay" />
            <div className={cardGrid}>
                {Array.from({length: 4}, (_, index) => (
                    <Skeleton key={index} className="h-52" />
                ))}
            </div>
        </div>
    );
}

const KindContext = React.createContext<Look | null>(null);

function PreviewCard({
    media,
    title,
    meta,
    metaMultiline,
    data,
    busy,
    onOpen
}: {
    media: React.ReactNode;
    title: string;
    meta?: React.ReactNode;
    metaMultiline?: boolean;
    data?: DataAttributes;
    busy: boolean;
    onOpen?: () => void;
}) {
    const look = React.useContext(KindContext);
    return (
        <Card {...data} behaviour={onOpen ? 'interactive' : 'static'} disabled={busy} className="size-full min-h-24" onClick={onOpen}>
            <CardMedia className={cn('aspect-[4/3]', look && cn('[&_[data-preview=placeholder]]:text-inherit', toneInk[look.tone]))}>{media}</CardMedia>
            <CardBody>
                <CardTitle title={title}>{title}</CardTitle>
                {meta != null && <CardMeta className={metaMultiline ? 'block whitespace-normal' : 'block truncate'}>{meta}</CardMeta>}
            </CardBody>
        </Card>
    );
}

function UpdatedAt({at}: {at: number}) {
    const locale = useLocaleTag();
    return (
        <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString(locale)} className="block tabular-nums text-fg-3">
            {t('projects.workshopHome.updated', {time: relativeTime(at, Date.now(), locale)})}
        </time>
    );
}

/** 作品卡（规范 C33）：顶边 2px 工坊色、图、名字、基于、相对时间，「⋯」浮在图上，和卡片按钮是兄弟，不嵌套。 */
function WorkCard({item, busy}: {item: WorkItem; busy: boolean}) {
    const [draft, setDraft] = React.useState<string | null>(null);
    if (draft !== null) {
        const commit = () => {
            const name = draft.trim();
            setDraft(null);
            if (name && name !== item.name) item.onRename?.(name);
        };
        return (
            <li className="min-w-0">
                <Card className="size-full">
                    <CardMedia className="aspect-[4/3]">{item.media}</CardMedia>
                    <form
                        className="flex min-w-0 items-center gap-1 p-2"
                        onSubmit={event => {
                            event.preventDefault();
                            commit();
                        }}
                    >
                        <Input
                            autoFocus
                            aria-label={t('site.worksName')}
                            value={draft}
                            disabled={busy}
                            onChange={event => setDraft(event.target.value)}
                            onKeyDown={event => {
                                if (event.key === 'Escape') setDraft(null);
                            }}
                        />
                        <IconButton type="submit" size="icon-sm" label={t('site.worksRenameConfirm')} icon={<Check />} disabled={busy || !draft.trim()} />
                        <IconButton type="button" size="icon-sm" label={t('site.worksCancel')} icon={<X />} onClick={() => setDraft(null)} />
                    </form>
                </Card>
            </li>
        );
    }
    return (
        <li className="relative min-w-0 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-[1] before:h-0.5 before:rounded-t-overlay before:bg-hue-current">
            <PreviewCard
                media={item.media}
                title={item.name}
                meta={
                    <>
                        {item.sourcePublication && <PublishedWorkSource id={item.sourcePublication} />} {item.meta}
                        {item.unreadable && <span className="block text-fg-3">{t('sharedUi.continue.unreadableHint')}</span>}
                        {item.updatedAt != null && <UpdatedAt at={item.updatedAt} />}
                    </>
                }
                metaMultiline={item.metaMultiline || item.updatedAt != null}
                data={item.data}
                busy={busy}
                onOpen={item.onOpen}
            />
            <WorkMenu item={item} busy={busy} className="absolute top-2 right-2" size="icon-sm" onRename={() => setDraft(item.name)} />
        </li>
    );
}

/** 一件作品的「⋯」：改名（给了 onRename 才有）和它自己的动作。作品卡和继续卡共用，所以「继续上次」那一件也能改名、删除。 */
function WorkMenu({
    item,
    busy,
    className,
    size,
    onRename
}: {
    item: Pick<WorkItem, 'name' | 'onRename' | 'actions'>;
    busy: boolean;
    className?: string;
    size: 'icon-sm' | 'icon-lg';
    onRename?: () => void;
}) {
    const actions = item.actions ?? [],
        renamable = !!item.onRename && !!onRename;
    if (!renamable && !actions.length) return null;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <IconButton
                        data-action="work-menu"
                        variant="secondary"
                        size={size}
                        className={className}
                        label={t('site.worksActions', {name: item.name})}
                        icon={<MoreHorizontal />}
                        disabled={busy}
                    />
                }
            />
            <DropdownMenuContent align="end" className="w-48">
                {renamable && (
                    <DropdownMenuItem data-action="rename-work" onClick={onRename}>
                        <Pencil />
                        {t('site.worksRename')}
                    </DropdownMenuItem>
                )}
                {actions.map(action => (
                    <DropdownMenuItem
                        key={action.id}
                        {...action.data}
                        variant={action.danger ? 'danger' : 'default'}
                        disabled={busy || action.disabled}
                        onClick={action.onSelect}
                    >
                        {action.icon}
                        {action.label}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** 选择器里的一张原版起点。 */
function TemplateCard({template, busy}: {template: WorkTemplate; busy: boolean}) {
    const card = <PreviewCard media={template.media} title={template.title} meta={template.meta} data={template.data} busy={busy} onOpen={template.onUse} />;
    if (!template.actions && !template.onPreview && template.detail == null) return card;
    const inner = (
        <>
            {card}
            {template.onPreview && (
                <IconButton
                    data-action="template-preview"
                    className="absolute top-2 left-2"
                    variant="secondary"
                    size="icon-sm"
                    label={t('common.preview')}
                    icon={<Eye />}
                    disabled={busy}
                    onClick={template.onPreview}
                />
            )}
            {template.actions && (
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <Button data-action="template-menu" variant="secondary" size="sm" className="absolute top-1.5 right-1.5" disabled={busy}>
                                {template.actions.label}
                                <ChevronDown />
                            </Button>
                        }
                    />
                    <DropdownMenuContent align="end" className="w-48">
                        {template.actions.items.map(action => (
                            <DropdownMenuItem
                                key={action.id}
                                {...action.data}
                                variant={action.danger ? 'danger' : 'default'}
                                disabled={busy || action.disabled}
                                onClick={action.onSelect}
                            >
                                {action.icon}
                                {action.label}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
        </>
    );
    if (template.detail == null) return <div className="relative min-w-0">{inner}</div>;
    return (
        <HoverCard>
            <HoverCardTrigger render={<div className="relative min-w-0" />}>{inner}</HoverCardTrigger>
            <HoverCardContent side="right" className="grid w-72 gap-1.5 p-3">
                <span className="text-ui font-semibold text-fg-1">{template.title}</span>
                <div className="grid gap-1 text-ui-sm text-fg-2">{template.detail}</div>
            </HoverCardContent>
        </HoverCard>
    );
}

type StartPage = 'vanilla' | 'blank' | 'community';
const startMemory = new Map<string, StartPage>();

/** 「原版 / 空白 / 社区」选择器（lg）：只画这个工坊有的页；记住上次停在哪一页。 */
function StartPicker({
    props,
    pages,
    open,
    onOpenChange,
    label,
    fallbackLabel
}: {
    props: WorksHomeProps;
    pages: readonly StartPage[];
    open: boolean;
    onOpenChange: (open: boolean) => void;
    label: string;
    fallbackLabel: string;
}) {
    const [page, setPage] = React.useState<StartPage>(() => {
        const last = startMemory.get(props.id);
        return last && pages.includes(last) ? last : pages[0]!;
    });
    const choose = (next: StartPage) => {
        setPage(next);
        startMemory.set(props.id, next);
    };
    const busy = props.busy ?? false,
        look = React.useContext(KindContext);
    const icons = {vanilla: FolderOpen, blank: FilePlus2, community: UsersRound} as const;
    // 只有一页、也没有页旁小控件时不画这条工具条，免得标题下空着一条。
    const bar = pages.length > 1 || (page === 'vanilla' && props.templatesAside != null);
    return (
        <DialogShell
            open={open}
            onOpenChange={onOpenChange}
            title={page === 'vanilla' ? label : fallbackLabel}
            size="lg"
            flush
            bodyClassName={cn('grid min-h-0', bar ? 'grid-rows-[auto_minmax(0,1fr)]' : 'grid-rows-[minmax(0,1fr)]')}
        >
            {bar && (
                <div className="flex min-w-0 flex-wrap items-center gap-3 border-b border-line px-5 py-2.5">
                    {pages.length > 1 && (
                        <ToggleGroup
                            variant="segmented"
                            aria-label={label}
                            value={[page]}
                            onValueChange={value => {
                                const next = value[0] as StartPage | undefined;
                                if (next) choose(next);
                            }}
                        >
                            {pages.map(id => {
                                const Icon = icons[id];
                                return (
                                    <ToggleGroupItem key={id} value={id} data-start-page={id}>
                                        <Icon />
                                        {t('site.worksStart.' + id)}
                                    </ToggleGroupItem>
                                );
                            })}
                        </ToggleGroup>
                    )}
                    <span className="flex-1" />
                    {page === 'vanilla' && props.templatesAside}
                </div>
            )}
            {page === 'vanilla' && (
                <div
                    ref={props.templatesViewportRef}
                    data-start-body="vanilla"
                    className="grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain px-5 py-4"
                >
                    {props.templatesToolbar}
                    {props.templates.length ? (
                        <div {...props.templatesData} className={cardGrid}>
                            {props.templates.map(template => (
                                <TemplateCard key={template.key} template={template} busy={busy} />
                            ))}
                        </div>
                    ) : (
                        (props.templatesEmpty ?? <Empty variant="inline" title={t('site.worksTemplatesEmpty')} />)
                    )}
                    {props.templatesFooter}
                </div>
            )}
            {page === 'blank' && props.blank != null && (
                <div
                    data-start-body="blank"
                    className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4"
                    onClick={event => {
                        if (event.target instanceof Element && event.target.closest('[data-start-choice]')) onOpenChange(false);
                    }}
                >
                    {props.blank}
                </div>
            )}
            {page === 'blank' && props.blank == null && (
                <div data-start-body="blank" className="grid min-h-0 content-center justify-items-center gap-6 overflow-y-auto overscroll-contain p-6">
                    <button
                        type="button"
                        data-action="start-blank"
                        disabled={busy}
                        onClick={() => {
                            onOpenChange(false);
                            props.onNew?.();
                        }}
                        className="grid w-56 justify-items-center gap-3 rounded-overlay border border-line bg-raised p-5 text-fg-1 outline-none transition-colors duration-(--ui-dur-fast) hover:border-accent hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
                    >
                        {look ? <EmptyIllustration compact art={contentArt(props.kind!)} tone={look.tone} /> : <FilePlus2 className="size-10 text-fg-3" />}
                        <span className="text-ui font-semibold">{t('site.worksStart.blankTitle')}</span>
                    </button>
                    {props.blankExtra}
                </div>
            )}
            {page === 'community' && (
                <div data-start-body="community" className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
                    {props.community}
                </div>
            )}
        </DialogShell>
    );
}

/** The workshop of each kind, as the page commands names it. */
const commandWorkshop: Readonly<Record<string, SiteWorkshop>> = {
    rundown: 'map',
    weapon: 'equipment',
    enemy: 'enemy',
    room: 'room',
    behavior: 'behavior',
    model: 'model'
};

function WorksHome(props: WorksHomeProps) {
    const {id, busy = false, loading = false, works} = props;
    // Page commands open works and starts new ones through the same cards and actions as the author.
    const commandKind = props.kind ? commandWorkshop[props.kind] : undefined;
    useAssistantStarter(
        commandKind && !loading && props.error == null
            ? {
                  workshop: commandKind,
                  create: (key, name) => {
                      if (busy) return false;
                      if (props.commandStart?.(key, name)) return true;
                      if (key === blankStart && props.onNew) {
                          if (props.onNewNamed) props.onNewNamed(name?.trim() || undefined);
                          else props.onNew();
                          return true;
                      }
                      const template = props.templates.find(row => row.key === key);
                      template?.onUse();
                      return !!template;
                  },
                  open: key => {
                      const item = works.find(row => row.key === key);
                      if (!item?.onOpen || busy) return false;
                      item.onOpen();
                      return true;
                  },
                  backup: key => {
                      const item = works.find(row => row.key === key);
                      if (!item?.onBackup || busy) return Promise.resolve(false);
                      return item.onBackup().then(() => true);
                  },
                  rename: (key, name) => {
                      const item = works.find(row => row.key === key);
                      if (!item?.onRename || busy || !name.trim()) return false;
                      item.onRename(name.trim());
                      return true;
                  },
                  duplicate: async key => {
                      const item = works.find(row => row.key === key);
                      if (!item?.onDuplicate || busy) return false;
                      await item.onDuplicate();
                      return true;
                  },
                  removal: key => {
                      const item = works.find(row => row.key === key) ?? props.broken?.find(row => row.key === key);
                      return item?.removal && !busy ? {name: item.name, ...item.removal} : null;
                  },
                  importFile: file => {
                      if (!props.onDropFile || busy) return false;
                      props.onDropFile(file);
                      return true;
                  },
                  trash: () => (props.recycleBin ? {source: props.recycleBin.source, restored: id => props.recycleBin!.onRestored?.(id)} : null)
              }
            : null
    );
    const look = props.kind ? projectLook(props.kind) : null;
    const [query, setQuery] = React.useState('');
    const [picking, setPicking] = React.useState(false);
    const [recycleOpen, setRecycleOpen] = React.useState(false);
    const pages: StartPage[] = [
        ...(props.templates.length || props.templatesToolbar ? ['vanilla' as const] : []),
        ...(props.onNew || props.blank != null ? ['blank' as const] : []),
        ...(props.community != null ? ['community' as const] : [])
    ];
    const defaultLabel = props.kind ? t('site.worksNewKind', {kind: projectKindLabel(props.kind)}) : t('site.worksNew');
    const newLabel = props.newLabel ?? defaultLabel;
    const start = () => {
        // 只有「空白」一页且有直接新建时一步到位；空白页是调用方自己的内容（`blank`）时照常打开选择框。
        if (pages.length === 1 && pages[0] === 'blank' && props.onNew) props.onNew();
        else setPicking(true);
    };
    const sorted = React.useMemo(() => [...works].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)), [works]);
    const latest = sorted.find(item => item.updatedAt != null) ?? sorted[0];
    const term = query.trim().toLocaleLowerCase();
    const matching = term ? sorted.filter(item => item.name.toLocaleLowerCase().includes(term)) : sorted;
    const hasWorks = works.length > 0;
    // 「继续上次」那一件不在「我的作品」里重复；搜索时按名字找全部作品。除了它没有别的作品时，「我的作品」整块不画。
    const listed = term ? matching : matching.filter(item => item !== latest);
    const showList = !!term || listed.length > 0;
    const drop = props.onDropFile
        ? (event: React.DragEvent) => {
              const file = event.dataTransfer.files[0];
              if (!file) return;
              event.preventDefault();
              props.onDropFile!(file);
          }
        : undefined;
    const primary = (className?: string) =>
        pages.length > 0 && (
            <Button id={`${id}-new`} size="lg" className={className} disabled={busy || loading} onClick={start}>
                {newLabel}
            </Button>
        );
    const emptyArt: EmptyArt = props.kind ? contentArt(props.kind) : 'works';
    const body =
        props.error != null ? (
            <StatusPage
                size="area"
                kind="failed"
                title={t('site.worksLoadFailed')}
                body={props.error}
                actions={
                    <Button onClick={() => window.location.reload()}>
                        <RefreshCw />
                        {t('status.client.reload')}
                    </Button>
                }
            />
        ) : loading ? (
            <WorksLoading />
        ) : !hasWorks ? (
            <>
                {props.notice}
                <div data-slot="works-empty" className="grid justify-items-center gap-4 py-16 text-center">
                    {look ? <EmptyIllustration art={emptyArt} tone={look.tone} /> : <FolderOpen className="size-12 text-fg-4" />}
                    <p className="m-0 text-ui text-fg-2">{props.worksEmpty ?? t('site.worksEmpty')}</p>
                    {primary()}
                </div>
            </>
        ) : (
            <>
                {props.notice}
                {latest && (
                    <section aria-labelledby={`${id}-continue-title`} className="grid gap-3">
                        <div className="flex min-w-0 items-center gap-2">
                            <h2 id={`${id}-continue-title`} className="m-0 flex-1 text-ui font-semibold text-fg-2">
                                {t('site.worksContinue')}
                            </h2>
                        </div>
                        <ContinueCard
                            name={latest.name}
                            kind={props.kind ?? 'rundown'}
                            kindLabel={props.kind ? projectKindLabel(props.kind) : props.title}
                            media={latest.media}
                            updatedAt={latest.updatedAt}
                            unreadable={latest.unreadable}
                            onOpen={latest.onContinue ?? latest.onOpen}
                            actions={<WorkMenu item={latest} busy={busy} size="icon-lg" />}
                        />
                    </section>
                )}
                {showList && (
                    <section aria-labelledby={`${id}-works-title`} className="grid gap-3">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <h2 id={`${id}-works-title`} className="m-0 text-ui font-semibold text-fg-2">
                                {t('site.worksMine')}
                            </h2>
                            <span className="font-mono text-ui-sm text-fg-3 tabular-nums">{listed.length}</span>
                            <span className="flex-1" />
                            {works.length > 12 && (
                                <SearchInput
                                    value={query}
                                    onValueChange={setQuery}
                                    label={t('site.worksSearch')}
                                    clearLabel={t('site.worksClearSearch')}
                                    placeholder={t('site.worksSearch')}
                                    className="w-64 max-sm:w-full"
                                />
                            )}
                        </div>
                        {listed.length ? (
                            <ul {...props.worksData} className={cn(cardGrid, 'm-0 list-none p-0')}>
                                {listed.map(item => (
                                    <WorkCard key={item.key} item={item} busy={busy} />
                                ))}
                            </ul>
                        ) : (
                            <Empty
                                variant="inline"
                                icon={look ? <EmptyIllustration compact art="search" tone={look.tone} /> : <FolderOpen />}
                                title={t('site.worksNoMatch')}
                            />
                        )}
                    </section>
                )}
            </>
        );
    return (
        <KindContext.Provider value={look}>
            <section
                {...props.data}
                {...(look ? {'data-hue': look.tone} : {})}
                className={cn('works-home flex min-h-0 flex-1 flex-col bg-page', props.className)}
                aria-label={props.title}
                aria-busy={busy || loading}
                onDragOver={
                    drop
                        ? event => {
                              event.preventDefault();
                              event.dataTransfer.dropEffect = 'copy';
                          }
                        : undefined
                }
                onDrop={drop}
            >
                <ScrollArea className="min-h-0 flex-1" viewportClassName="pb-10 sm:pb-12">
                    {/* 抬头 72：工坊色从左向右淡出，工坊图标方块与名字；右边导入与唯一主按钮（没有作品时主按钮在空状态里）。 */}
                    <div data-slot="works-band" className="border-b border-line bg-[linear-gradient(90deg,var(--ui-hue-current-soft),transparent_60%)]">
                        <div className="mx-auto flex min-h-18 w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 sm:px-8">
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                                {look && <IconTile icon={look.icon} tone={look.tone} size="lg" />}
                                <p className="m-0 min-w-0 truncate text-title text-fg-1">{props.title}</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <div className="contents max-sm:hidden">
                                    {props.headerExtra}
                                    <Button id={`${id}-import`} variant="outline" size="lg" disabled={busy || loading} onClick={props.onImport}>
                                        <Upload />
                                        {t('site.worksImport')}
                                    </Button>
                                    {hasWorks && primary()}
                                </div>
                                {props.recycleBin && (
                                    <Button id={`${id}-recycle-bin`} variant="ghost" size="lg" disabled={busy} onClick={() => setRecycleOpen(true)}>
                                        <Trash2 />
                                        {t('site.recycleBin')}
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 pt-6 sm:px-8">{body}</div>
                </ScrollArea>
                {pages.length > 0 && picking && (
                    <StartPicker props={props} pages={pages} open={picking} onOpenChange={setPicking} label={newLabel} fallbackLabel={defaultLabel} />
                )}
                {props.recycleBin && (
                    <RecycleBinDialog
                        open={recycleOpen}
                        onOpenChange={setRecycleOpen}
                        source={props.recycleBin.source}
                        onRestored={props.recycleBin.onRestored}
                    />
                )}
                {props.children}
            </section>
        </KindContext.Provider>
    );
}

export {WorksHome, PreviewImage, WorkPreviewImage, WorkMenu};
export type {WorkAction};
