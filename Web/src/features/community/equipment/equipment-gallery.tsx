import {Component, useEffect, useRef, useState, type ReactNode} from 'react';
import {Eye, FilePen, ImageOff, LoaderCircle} from 'lucide-react';
import {languageTag} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {Card, CardBody, CardMedia, CardMeta, CardTitle} from '../../../shared/ui/card.tsx';
import {InlineNotice} from '../../../shared/ui/inline-notice.tsx';
import {contentLooks, slotLooks} from '../../../shared/visual/kinds.ts';
import {SectionHeader, ToneBadge} from '../../../shared/visual/pieces.tsx';
import {ResourceStats} from '../community-usage.tsx';
import type {Share} from '../../../shared/api/published-projects.ts';
import {editorsHere} from '../../../shared/desktop-host.ts';
import {LinkButton, PreviewDialog, ReasonAction, groupLabel, openEditorPath, tr} from '../community-parts.tsx';
import {communityGroups} from '../../../forge/community-groups.ts';
import {galleryStats, type GalleryStat} from './equipment-shares.ts';
import type {GalleryPreviewResult} from './equipment-preview.ts';
import './equipment-gallery.css';

type PreviewRequest = (id: string, signal: AbortSignal) => Promise<GalleryPreviewResult>;
const slotLook = (group: string | undefined) => slotLooks[group as keyof typeof slotLooks] ?? contentLooks.weapon;

/** 卡片真正露出来才加载模型和截图；整页共用一条串行队列，离开社区作品页就释放。 */
function usePreviewRequests() {
    const [request, setRequest] = useState<PreviewRequest | null>(null);
    useEffect(() => {
        type Queue = ReturnType<typeof import('./equipment-preview.ts').createGalleryPreviewQueue>;
        let disposed = false,
            queue: Queue | undefined,
            pending: Promise<Queue> | undefined;
        const read: PreviewRequest = async (id, signal) => {
            if (disposed || signal.aborted) throw new DOMException('Aborted', 'AbortError');
            pending ??= import('./equipment-preview.ts').then(module => {
                if (disposed) throw new DOMException('Aborted', 'AbortError');
                queue = module.createGalleryPreviewQueue();
                return queue;
            });
            const active = await pending;
            if (disposed || signal.aborted) throw new DOMException('Aborted', 'AbortError');
            return active.request(id, signal);
        };
        setRequest(() => read);
        return () => {
            disposed = true;
            queue?.dispose();
        };
    }, []);
    return request;
}

function GalleryCard({
    item,
    root,
    request,
    onOpen,
    onReport
}: {
    item: Share;
    root: HTMLElement | null;
    request: PreviewRequest | null;
    onOpen: () => void;
    onReport?: (reason: string) => Promise<void>;
}) {
    const language = useLanguage(),
        host = useRef<HTMLLIElement>(null);
    const [visible, setVisible] = useState(false),
        [preview, setPreview] = useState<GalleryPreviewResult | null>(null);
    const [imageUrl, setImageUrl] = useState(''),
        [imageFailed, setImageFailed] = useState(false),
        [stats, setStats] = useState<GalleryStat[] | null>(null);
    useEffect(() => {
        const node = host.current;
        if (!root || !node) return;
        const observer = new IntersectionObserver(entries => setVisible(entries.some(entry => entry.isIntersecting)), {root, rootMargin: '0px'});
        observer.observe(node);
        return () => observer.disconnect();
    }, [root]);
    useEffect(() => {
        // 离开视口就放掉结果；渲染器只留一小段最近结果的缓存。
        setPreview(null);
        setImageFailed(false);
        if (!visible || !request) return;
        const controller = new AbortController();
        void request(item.id, controller.signal)
            .then(result => {
                if (!controller.signal.aborted) setPreview(result);
            })
            .catch(() => {
                /* 单张卡片读不出：该卡显示无图占位，不逐张弹通知 */ if (!controller.signal.aborted) setPreview({});
            });
        return () => controller.abort();
    }, [visible, request, item.id]);
    const blob = visible ? preview?.blob : undefined;
    useEffect(() => {
        if (!blob) {
            setImageUrl('');
            return;
        }
        const url = URL.createObjectURL(blob);
        setImageUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [blob]);
    useEffect(() => {
        let active = true;
        setStats(null);
        if (!preview) return;
        if (!preview.project || !preview.catalog) {
            setStats([]);
            return;
        }
        void galleryStats(preview.catalog, preview.project)
            .then(values => {
                if (active) setStats(values);
            })
            .catch(() => {
                /* 数值摘要是卡片附属信息，读不出时该卡不显示它 */ if (active) setStats([]);
            });
        return () => {
            active = false;
        };
    }, [preview, language]);
    const look = slotLook(item.group),
        title = item.title || tr('untitled'),
        noImage = preview !== null && (!preview.blob || imageFailed);
    return (
        <li ref={host} className="min-w-0" data-share={item.id} data-group={item.group}>
            <Card padding="none" className="h-full w-full hover:border-line-strong">
                <CardMedia className="gallery-work-media relative aspect-[4/3]">
                    <button
                        type="button"
                        aria-label={tr('galleryOpen', {title})}
                        onClick={onOpen}
                        className="absolute inset-0 z-1 cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                    />
                    {imageUrl && !imageFailed && (
                        <img
                            src={imageUrl}
                            alt={tr('galleryImageAlt', {title})}
                            className="object-contain"
                            decoding="async"
                            onError={() => setImageFailed(true)}
                        />
                    )}
                    {(!imageUrl || imageFailed) && (
                        <span className="gallery-image-state" role="status">
                            {noImage ? <ImageOff aria-hidden="true" /> : <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />}
                            <span>{tr(noImage ? 'galleryNoPreview' : 'galleryPreviewLoading')}</span>
                        </span>
                    )}
                    {item.group && (
                        <span className="absolute top-3 left-3">
                            <ToneBadge tone={look.tone} icon={look.icon}>
                                {groupLabel('weapon', item.group)}
                            </ToneBadge>
                        </span>
                    )}
                </CardMedia>
                <CardBody className="gallery-work-body gap-3 p-4">
                    <CardTitle className="whitespace-normal [overflow-wrap:anywhere]">{title}</CardTitle>
                    {item.author && <CardMeta className="[overflow-wrap:anywhere]">{tr('galleryAuthor', {author: item.author})}</CardMeta>}
                    {item.description && <p className="m-0 line-clamp-2 text-ui-sm text-fg-2 [overflow-wrap:anywhere]">{item.description}</p>}
                    <ResourceStats counts={item} />
                    <div className="gallery-stat-section" aria-label={tr('galleryStats')}>
                        {stats === null ? (
                            <span className="text-ui-sm text-fg-3">{tr('galleryStatsLoading')}</span>
                        ) : stats.length ? (
                            <dl className="gallery-stats">
                                {stats.map(stat => (
                                    <div key={stat.id}>
                                        <dt>{stat.label}</dt>
                                        <dd>{stat.value}</dd>
                                    </div>
                                ))}
                            </dl>
                        ) : (
                            <span className="text-ui-sm text-fg-3">{tr('galleryStatsUnavailable')}</span>
                        )}
                    </div>
                    <div className="gallery-work-footer">
                        <time dateTime={new Date(item.created).toISOString()}>
                            {new Date(item.created).toLocaleDateString(languageTag(), {year: 'numeric', month: 'short', day: 'numeric'})}
                        </time>
                        <span className="flex flex-wrap items-center gap-1">
                            {editorsHere() && (
                                <LinkButton href={openEditorPath(item.kind, item.id)} variant="ghost">
                                    <FilePen />
                                    {tr('openEditor')}
                                </LinkButton>
                            )}
                            <Button variant="ghost" size="sm" data-share-preview="" onClick={onOpen}>
                                <Eye />
                                {tr('preview')}
                            </Button>
                        </span>
                        {onReport && (
                            <ReasonAction
                                className="basis-full"
                                title="report"
                                onSubmit={async reason => {
                                    await onReport(reason);
                                    return 'reportSent';
                                }}
                            />
                        )}
                    </div>
                </CardBody>
            </Card>
        </li>
    );
}

class DetailBoundary extends Component<{children: ReactNode; onClose: () => void}, {failed: boolean}> {
    state = {failed: false};
    static getDerivedStateFromError() {
        return {failed: true};
    }
    render() {
        return this.state.failed ? (
            <InlineNotice
                tone="danger"
                title={tr('galleryDetailFailed')}
                action={
                    <Button variant="outline" onClick={this.props.onClose}>
                        {tr('cancel')}
                    </Button>
                }
            />
        ) : (
            this.props.children
        );
    }
}

/** 社区作品选到「武器装备」时的画廊：带预览图和关键属性的卡片。没选二级分类时按槽位分段，段标题的数是社区里这一类的总数；
 *  点开是和其他作品同一个详情对话框。 */
export function EquipmentGallery({
    items,
    group,
    totals,
    root,
    onReport
}: {
    items: readonly Share[];
    group: string;
    totals: Record<string, number> | undefined;
    root: HTMLElement | null;
    onReport?: (item: Share, reason: string) => Promise<void>;
}) {
    const request = usePreviewRequests(),
        [selected, setSelected] = useState<Share | null>(null);
    const grid = (rows: readonly Share[]) => (
        <ul data-share-list="" className="gallery-grid">
            {rows.map(item => (
                <GalleryCard
                    key={item.id}
                    item={item}
                    root={root}
                    request={request}
                    onOpen={() => setSelected(item)}
                    onReport={onReport ? reason => onReport(item, reason) : undefined}
                />
            ))}
        </ul>
    );
    const slots = communityGroups().weapon;
    const sections = group
        ? null
        : [...slots, '']
              .map(slot => ({
                  slot,
                  rows: items.filter(item => (slot ? item.group === slot : !item.group || !slots.includes(item.group as (typeof slots)[number])))
              }))
              .filter(section => section.rows.length);
    return (
        <div className="equipment-gallery" data-equipment-gallery="">
            {sections
                ? sections.map(({slot, rows}) => {
                      const look = slotLook(slot);
                      return (
                          <section key={slot || 'other'} aria-labelledby={'gallery-' + (slot || 'other')} className="grid gap-3">
                              <SectionHeader
                                  id={'gallery-' + (slot || 'other')}
                                  icon={look.icon}
                                  tone={look.tone}
                                  title={slot ? groupLabel('weapon', slot) : tr('groupOther')}
                                  count={slot ? (totals?.[slot] ?? rows.length) : rows.length}
                              />
                              {grid(rows)}
                          </section>
                      );
                  })
                : grid(items)}
            {selected && (
                <DetailBoundary key={selected.id} onClose={() => setSelected(null)}>
                    <PreviewDialog item={selected} published onClose={() => setSelected(null)} />
                </DetailBoundary>
            )}
        </div>
    );
}
