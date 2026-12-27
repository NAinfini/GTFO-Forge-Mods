import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Ban, Check, Ellipsis, ImageOff, RotateCcw} from 'lucide-react';
import {
    loungeColorGroups,
    loungeEquipmentSlots,
    loungeVanitySlots,
    type LoungeAppearance,
    type LoungeColorGroup,
    type LoungeEquipment,
    type LoungeProfile,
    type LoungeVanitySlot
} from '../../forge/api-contract.ts';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '../../shared/ui/tabs.tsx';
import {Badge} from '../../shared/ui/badge.tsx';
import {IconButton} from '../../shared/ui/button.tsx';
import {ColorField} from '../../shared/ui/color-field.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '../../shared/ui/menu.tsx';
import {LoadingCard} from '../../shared/ui/loading-state.tsx';
import {LoungeIssues} from './lounge-issues.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {SimpleTooltip} from '../../shared/ui/tooltip.tsx';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {cn} from '../../shared/lib/utils.ts';
import {fromHex, toHex} from '../../forge/lib/color-value.ts';
import {getSession} from '../../shared/lib/session.ts';
import {clothingSwatches, defaultAppearance, emptyEquipment, readGuestLook, saveGuestLook} from './appearance.ts';
import type {LookPatch} from './actors.ts';
import {ownSharesQuery} from '../community/community-api.ts';
import {ownGear, publishedGear, publishedGearRenderRequest, sameSelection, stockGear, type GearChoice} from './gear.ts';
import {workSpriteIcon} from './work-sprite-icon.ts';
import {loungeApi, loungeFailure} from './lounge-api.ts';
import {SpriteLibrary, loungeDisplayedGearSlot, vanityChoices, type SpritePreview} from './sprites.ts';
import {loungePresence} from './site-presence.ts';
import {useSession} from '../../shared/api/queries.ts';
import {loungeKeys, loungeProfileKey, lt} from './use-lounge.ts';

export type LookPanel = 'wardrobe' | 'rack';
type SpriteStatus = 'loading' | 'ready' | 'unpublished' | 'missing' | 'failed';
/** A look being edited: outfit, gear, and (accounts only) the name colour; null keeps the saved one. */
export interface LoungeLook {
    appearance: LoungeAppearance;
    equipment: LoungeEquipment;
    nameColor: string | null;
}
type Look = LoungeLook;
const defaultLook = (): Look => ({appearance: defaultAppearance(), equipment: emptyEquipment(), nameColor: null});

/**
 * Stock gear, the reader's own weapon works on this device and, for a signed-in reader, their own published weapons,
 * loaded once per page. `published.failed` is true when the list of uploads or any published weapon could not be read.
 */
export function useGearChoices(enabled: boolean, signedIn = false) {
    const session = useSession().data,
        accountId = signedIn ? (session?.user.id ?? null) : null;
    const stock = useQuery({queryKey: ['lounge', 'gear', 'stock'], queryFn: ({signal}) => stockGear(signal), staleTime: Infinity, enabled});
    const own = useQuery({queryKey: ['lounge', 'gear', 'own'], queryFn: ownGear, staleTime: 30000, enabled});
    const uploads = useQuery({
        ...ownSharesQuery,
        queryKey: ['lounge', 'gear', 'uploads', ...(accountId ? [accountId] : [])],
        queryFn: async context => {
            if ((await getSession(true, {strict: true}))?.user.id !== accountId) throw Error('STATE_CHANGED');
            const shares = await ownSharesQuery.queryFn!(context);
            if ((await getSession(true, {strict: true}))?.user.id !== accountId) throw Error('STATE_CHANGED');
            return shares;
        },
        enabled: enabled && !!accountId,
        staleTime: 30000
    });
    const ids = useMemo(() => (uploads.data?.shares ?? []).filter(share => share.kind === 'weapon').map(share => share.id), [uploads.data]);
    const works = useQuery({
        queryKey: ['lounge', 'gear', 'published', accountId, ids],
        queryFn: ({signal}) => publishedGear(ids, signal),
        staleTime: 60000,
        enabled: enabled && !!accountId && !!uploads.data && ids.length > 0
    });
    const published = {
        choices: signedIn ? (works.data?.choices ?? []) : [],
        failed: signedIn && (uploads.isError || works.isError || (works.data?.failed ?? 0) > 0)
    };
    return {stock, own, published};
}

/** The wardrobe or the weapon rack itself, without a dialog or a save button (the settings page embeds it too). */
export function LookSheet({
    kind,
    look,
    onChange,
    signedIn,
    sprites,
    spriteStatus
}: {
    kind: LookPanel;
    look: LoungeLook;
    onChange: (look: LoungeLook) => void;
    signedIn: boolean;
    sprites?: SpriteLibrary | null;
    spriteStatus?: SpriteStatus;
}) {
    // null means the scene is still loading; only undefined (settings) owns a library.
    const [library, setLibrary] = useState<{art: SpriteLibrary | null; failed: boolean} | null>(null);
    useEffect(() => {
        if (sprites !== undefined) return;
        const abort = new AbortController();
        let owned: SpriteLibrary | null = null;
        setLibrary(null);
        void SpriteLibrary.load(() => {}, abort.signal).then(
            loaded => {
                if (abort.signal.aborted) {
                    loaded?.destroy();
                    return;
                }
                owned = loaded;
                setLibrary({art: loaded, failed: false});
            },
            () => {
                if (!abort.signal.aborted) setLibrary({art: null, failed: true});
            }
        );
        return () => {
            abort.abort();
            owned?.destroy();
        };
    }, [sprites]);
    const art = sprites === undefined ? library?.art : sprites;
    const status =
        sprites === undefined
            ? library
                ? library.failed
                    ? 'failed'
                    : library.art
                      ? 'ready'
                      : 'unpublished'
                : 'loading'
            : (spriteStatus ?? (sprites ? 'ready' : 'loading'));
    return (
        <>
            {!art && status === 'loading' && <LoadingCard label={lt(kind + '.loading')} />}
            {!art && status === 'failed' && <LoungeIssues messages={[lt(kind === 'rack' ? 'rack.previewFailed' : 'wardrobe.failed')]} />}
            {!art && (status === 'unpublished' || status === 'missing') && (
                <LoungeIssues warning messages={[lt(kind === 'rack' ? 'rack.previewUnavailable' : 'wardrobe.unavailable')]} />
            )}
            {art && kind === 'wardrobe' && <Wardrobe look={look} onChange={onChange} sprites={art} />}
            {art && kind === 'rack' && <Rack look={look} onChange={onChange} signedIn={signedIn} sprites={art} />}
        </>
    );
}

/**
 * The reader's own figure, as the scene draws it right now (the unsaved choice included): the mirror of the
 * wardrobe and the rack. `portrait` hands over the drawn sprite at one pixel per sprite pixel; it is scaled up
 * by a whole number so every pixel stays square.
 */
function Mirror({portrait}: {portrait: () => HTMLCanvasElement | null}) {
    const canvas = useRef<HTMLCanvasElement>(null),
        [empty, setEmpty] = useState(false);
    useEffect(() => {
        let frame = 0,
            last = 0,
            alive = true;
        // The drawn cell carries empty margins. Scale and place are fixed once per cell size and box size, from what the
        // figure covers at that moment: another piece, a tab or an idle animation never moves or resizes the figure.
        let fixed: {w: number; h: number; bw: number; bh: number; scale: number; cx: number; cy: number} | null = null;
        const draw = (time: number) => {
            if (!alive) return;
            frame = requestAnimationFrame(draw);
            if (time - last < 120) return;
            last = time;
            const target = canvas.current,
                box = target?.parentElement;
            if (!target || !box) return;
            const source = portrait();
            setEmpty(!source);
            if (!source) return;
            const bw = box.clientWidth,
                bh = box.clientHeight;
            if (!bw || !bh) return;
            if (!fixed || fixed.w !== source.width || fixed.h !== source.height || fixed.bw !== bw || fixed.bh !== bh) {
                const pixels = source.getContext('2d', {willReadFrequently: true})?.getImageData(0, 0, source.width, source.height).data;
                let x0 = source.width,
                    y0 = source.height,
                    x1 = 0,
                    y1 = 0;
                if (pixels)
                    for (let y = 0; y < source.height; y++)
                        for (let x = 0; x < source.width; x++)
                            if (pixels[(y * source.width + x) * 4 + 3] > 8) {
                                if (x < x0) x0 = x;
                                if (x + 1 > x1) x1 = x + 1;
                                if (y < y0) y0 = y;
                                if (y + 1 > y1) y1 = y + 1;
                            }
                if (x1 <= x0 || y1 <= y0) {
                    x0 = 0;
                    y0 = 0;
                    x1 = source.width;
                    y1 = source.height;
                }
                // Some of the box stays free round the figure for taller pieces; whole-number steps keep every sprite pixel square.
                const fit = Math.min((bw * 0.88) / (x1 - x0), (bh * 0.88) / (y1 - y0)),
                    scale = fit >= 1 ? Math.floor(fit) : Math.max(0.1, fit);
                fixed = {w: source.width, h: source.height, bw, bh, scale, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2};
            }
            const ratio = window.devicePixelRatio || 1;
            if (target.width !== Math.round(bw * ratio) || target.height !== Math.round(bh * ratio)) {
                target.width = Math.round(bw * ratio);
                target.height = Math.round(bh * ratio);
            }
            const context = target.getContext('2d');
            if (!context) return;
            context.imageSmoothingEnabled = false;
            context.clearRect(0, 0, target.width, target.height);
            const step = fixed.scale * ratio;
            context.drawImage(
                source,
                Math.round((bw / 2 - fixed.cx * fixed.scale) * ratio),
                Math.round((bh / 2 - fixed.cy * fixed.scale) * ratio),
                source.width * step,
                source.height * step
            );
        };
        frame = requestAnimationFrame(draw);
        return () => {
            alive = false;
            cancelAnimationFrame(frame);
        };
    }, [portrait]);
    return (
        <div className="relative grid min-h-0 place-items-center overflow-hidden rounded-control border border-line bg-stage-3d max-sm:h-56 sm:h-full">
            <canvas ref={canvas} aria-hidden className={cn('absolute inset-0 size-full [image-rendering:pixelated]', empty && 'hidden')} />
            {empty && <span className="text-ui-sm text-stage-ink-2">{lt('wardrobe.noMirror')}</span>}
        </div>
    );
}

/**
 * The wardrobe and the weapon rack. An account saves through its lounge profile; a signed-out visitor keeps
 * the look in this browser and it travels with the visitor's own presence entry. While the dialog is open
 * the reader's figure wears the unsaved choice, and the mirror on the left shows that figure.
 */
export function LookDialog({
    panel,
    onClose,
    profile,
    signedIn,
    preview,
    portrait,
    sprites,
    spriteStatus
}: {
    panel: LookPanel | null;
    onClose: () => void;
    profile: LoungeProfile | undefined;
    signedIn: boolean;
    /** Shows a choice on the reader's own figure; null withdraws it. */
    preview: (patch: LookPatch | null) => void;
    /** The reader's figure as drawn now (Mirror). */
    portrait: () => HTMLCanvasElement | null;
    sprites?: SpriteLibrary | null;
    spriteStatus?: SpriteStatus;
}) {
    const queryClient = useQueryClient();
    const saved = useMemo<Look>(() => {
        if (signedIn) return profile ? {appearance: profile.appearance, equipment: profile.equipment, nameColor: profile.nameColor} : defaultLook();
        const guest = readGuestLook();
        return guest ? {...guest, nameColor: null} : defaultLook();
    }, [signedIn, profile, panel]);
    const [draft, setDraft] = useState<Look>(saved);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        if (panel) setDraft(saved);
    }, [panel, saved]);
    const change = (next: Look) => {
        setDraft(next);
        preview({appearance: next.appearance, equipment: next.equipment, ...(next.nameColor ? {nameColor: next.nameColor} : {})});
    };
    const close = () => {
        preview(null);
        onClose();
    };
    const save = async () => {
        setBusy(true);
        try {
            if (signedIn) {
                if (!profile || (await getSession())?.user.id !== profile.id) throw Error('STATE_CHANGED');
                const next = await loungeApi.saveProfile(
                    {
                        presenceVisible: profile.presenceVisible,
                        nameColor: draft.nameColor ?? profile.nameColor,
                        appearance: draft.appearance,
                        equipment: draft.equipment,
                        expectedVersion: profile.version
                    },
                    profile.id
                );
                if (!next) {
                    close();
                    return;
                }
                queryClient.setQueryData(loungeProfileKey(profile.id), next);
                notify(lt('saved'), {type: 'success', id: 'lounge-look'});
            } else {
                if (!saveGuestLook({appearance: draft.appearance, equipment: draft.equipment})) throw Error('generic');
                loungePresence().guestLookChanged();
                notify(lt('savedLocal'), {type: 'success', id: 'lounge-look'});
            }
            // The figure keeps the saved look until the next snapshot carries it.
            onClose();
        } catch (error) {
            notify(loungeFailure(error), {id: 'lounge-look'});
            if (signedIn) await queryClient.invalidateQueries({queryKey: loungeKeys.profile});
        } finally {
            setBusy(false);
        }
    };
    // The last open panel stays on screen while the dialog fades out.
    const shown = useRef<LookPanel>('wardrobe');
    if (panel) shown.current = panel;
    const kind = shown.current;
    const recoloured = !!draft.appearance.colors && Object.keys(draft.appearance.colors).length > 0;
    const resetColours = () => {
        const next = {...draft.appearance};
        delete next.colors;
        change({...draft, appearance: next});
    };
    // The dialog keeps its fixed height: the mirror fills the left column and never follows the right one, which scrolls on its own.
    return (
        <DialogShell
            open={panel !== null}
            onOpenChange={next => {
                if (!next) close();
            }}
            size="lg"
            title={lt(kind + '.title')}
            actions={
                <>
                    {!signedIn && (
                        <span className="grid size-7 place-items-center">
                            <FieldHelp text={lt('look.local')} label={lt('look.local')} />
                        </span>
                    )}
                    {kind === 'wardrobe' && (
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<IconButton label={lt('hud.more')} icon={<Ellipsis />} size="icon-sm" />} />
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem disabled={!recoloured} onClick={resetColours}>
                                    <RotateCcw />
                                    {lt('wardrobe.resetColors')}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </>
            }
            onCancel={close}
            primary={{label: lt('look.wear'), onClick: () => void save(), disabled: busy || (signedIn && !profile)}}
            bodyClassName="grid min-w-0 grid-cols-1 content-start gap-4 sm:grid-cols-[300px_minmax(0,1fr)] sm:grid-rows-[minmax(0,1fr)] sm:content-stretch sm:overflow-hidden"
        >
            <Mirror portrait={portrait} />
            <div className="grid min-h-0 min-w-0 content-start gap-4 sm:-mr-3 sm:overflow-x-hidden sm:overflow-y-auto sm:overscroll-contain sm:pr-3 sm:[scrollbar-gutter:stable]">
                <LookSheet kind={kind} look={draft} onChange={change} signedIn={signedIn} sprites={sprites} spriteStatus={spriteStatus} />
            </div>
        </DialogShell>
    );
}

/** The colour groups a piece in each slot shows (Tools/Pixel/mask-wardrobe.json): a hood is part of its helmet, gloves and boots span the torso and the legs. */
const slotColours = {
    helmet: ['mask_a', 'mask_b'],
    torso: ['jacket', 'jacket_panels', 'gloves_boots'],
    legs: ['trousers', 'trousers_panels', 'gloves_boots'],
    backpack: ['backpack']
} as const satisfies Record<LoungeVanitySlot, readonly LoungeColorGroup[]>;

/**
 * Every published layer is an ordinary item on the one lounge character, including the four prisoners' original
 * pieces. The manifest supplies both the available layer and its public vanilla name. Under the pieces sit the
 * colour groups the chosen slot shows, each one colour field; the round arrow puts the piece's own colour back.
 */
function Wardrobe({look, onChange, sprites}: {look: Look; onChange: (look: Look) => void; sprites: SpriteLibrary}) {
    const appearance = look.appearance,
        choices = vanityChoices(sprites.manifest);
    const slots = loungeVanitySlots.filter(slot => choices[slot].length > 0);
    useLanguage();
    const english = lt('wardrobe.showNames') === 'yes';
    // One scale per slot: the largest picture of the slot just fills its tile, so every piece fits whole and pieces keep their sizes.
    const extents = Object.fromEntries(
        loungeVanitySlots.map(slot => [
            slot,
            Math.max(
                1,
                ...choices[slot].flatMap(([item]) => {
                    const preview = sprites.preview('lounge-character-item-' + item);
                    return preview ? [preview.width, preview.height] : [];
                })
            )
        ])
    ) as Record<LoungeVanitySlot, number>;
    const [tab, setTab] = useState<LoungeVanitySlot | null>(null),
        shown = tab && slots.includes(tab) ? tab : slots[0];
    const setPart = (slot: LoungeVanitySlot, item: string) => onChange({...look, appearance: {...appearance, parts: {...appearance.parts, [slot]: item}}});
    const setColour = (group: LoungeColorGroup, colour: string | null) => {
        const next = {...appearance},
            colors = {...appearance.colors};
        if (colour) colors[group] = colour;
        else delete colors[group];
        if (Object.keys(colors).length) next.colors = colors;
        else delete next.colors;
        onChange({...look, appearance: next});
    };
    if (!shown) return <LoungeIssues warning messages={[lt('wardrobe.unavailable')]} />;
    return (
        <Tabs value={shown} onValueChange={value => setTab(value as LoungeVanitySlot)} className="min-w-0 gap-3">
            <TabsList>
                {slots.map(slot => (
                    <TabsTrigger key={slot} value={slot}>
                        {lt('wardrobe.slot.' + slot)}
                    </TabsTrigger>
                ))}
            </TabsList>
            {slots.map(slot => (
                <TabsContent key={slot} value={slot} className="grid min-w-0 gap-4">
                    <div role="group" aria-label={lt('wardrobe.slot.' + slot)} className="grid grid-cols-5 gap-1.5">
                        {choices[slot].map(([item, name], index) => {
                            const on = appearance.parts[slot] === item;
                            // Wardrobe names are the game's English vanity names; they are shown only to English readers, and below the tile.
                            const tile = (
                                <button
                                    key={item}
                                    type="button"
                                    aria-pressed={on}
                                    aria-label={english ? name : lt('wardrobe.item', {slot: lt('wardrobe.slot.' + slot), number: index + 1})}
                                    onClick={() => setPart(slot, item)}
                                    className={cn(
                                        'relative aspect-square rounded-control border bg-raised outline-none hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
                                        on ? 'border-accent bg-accent-soft' : 'border-line'
                                    )}
                                >
                                    <span className="absolute inset-1.5 grid place-items-center">
                                        <ItemPreview preview={sprites.preview('lounge-character-item-' + item)} extent={extents[slot]} />
                                    </span>
                                    {on && <Check aria-hidden className="absolute top-0.5 right-0.5 size-3 text-accent-ink" />}
                                </button>
                            );
                            return english ? (
                                <SimpleTooltip key={item} label={name} side="bottom">
                                    {tile}
                                </SimpleTooltip>
                            ) : (
                                tile
                            );
                        })}
                    </div>
                    <div className="grid gap-2" role="group" aria-label={lt('wardrobe.colors')}>
                        {(slotColours[slot] as readonly LoungeColorGroup[])
                            .filter(group => loungeColorGroups.includes(group))
                            .map(group => {
                                const value = appearance.colors?.[group];
                                return (
                                    <div key={group} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,12rem)_auto] items-center gap-2">
                                        <span className="truncate text-ui-sm text-fg-2">{lt('wardrobe.color.' + group)}</span>
                                        <ColorField
                                            label={lt('wardrobe.color.' + group)}
                                            hdr={false}
                                            edited={!!value}
                                            value={value ? fromHex(value) : undefined}
                                            palette={clothingSwatches}
                                            valid={() => true}
                                            onCommit={next => setColour(group, toHex(next))}
                                        />
                                        <IconButton
                                            label={lt('wardrobe.resetColor')}
                                            icon={<RotateCcw />}
                                            size="icon-sm"
                                            disabled={!value}
                                            onClick={() => setColour(group, null)}
                                        />
                                    </div>
                                );
                            })}
                    </div>
                </TabsContent>
            ))}
        </Tabs>
    );
}

/** A picture that failed to load waits here until the reader asks for another try from the notice. */
const previewRetries = new EventTarget();
let previewRound = 0;
const retryPreviews = () => {
    previewRound++;
    previewRetries.dispatchEvent(new Event('retry'));
};
/** One notice for every picture that failed, with a retry; a second failure keeps the same notice. */
const previewFailed = (retry = retryPreviews) =>
    notify(lt('previewFailed'), {type: 'warning', id: 'lounge-preview-failed', action: {label: lt('retry'), onClick: retry}});

/**
 * An item picture. With `extent` it is sized against the slot's largest picture so it fits its tile whole; otherwise it is
 * drawn at `scale`, a whole number so every sprite pixel stays a square block. A missing or failed picture shows a placeholder.
 */
function ItemPreview({preview, scale = 1, extent}: {preview: SpritePreview | undefined; scale?: number; extent?: number}) {
    const [round, setRound] = useState(previewRound),
        [failed, setFailed] = useState(false);
    useEffect(() => {
        const again = () => {
            setRound(previewRound);
            setFailed(false);
        };
        previewRetries.addEventListener('retry', again);
        return () => previewRetries.removeEventListener('retry', again);
    }, []);
    if (!preview) return <ImageOff aria-label={lt('previewUnavailable')} className="size-4 text-fg-4" />;
    if (failed) return <ImageOff aria-label={lt('previewFailed')} className="size-4 text-warn" />;
    const src = round ? preview.src + (preview.src.includes('?') ? '&' : '?') + 'retry=' + round : preview.src;
    const size = extent
        ? {width: (preview.width / extent) * 100 + '%', height: (preview.height / extent) * 100 + '%'}
        : {width: preview.width * scale, height: preview.height * scale};
    return (
        <img
            src={src}
            width={preview.width}
            height={preview.height}
            alt=""
            draggable={false}
            className="max-w-none shrink-0"
            style={{...size, imageRendering: 'pixelated'}}
            onError={() => {
                setFailed(true);
                previewFailed();
            }}
        />
    );
}
function GearPreview({choice, sprites}: {choice: GearChoice; sprites: SpriteLibrary}) {
    const selection = choice.selection;
    const icon = useQuery({
        queryKey: ['lounge', 'work-icon', selection],
        enabled: selection.source === 'published',
        staleTime: 300000,
        queryFn: async ({signal}) =>
            selection.source === 'published' ? ((await workSpriteIcon(await publishedGearRenderRequest(selection, signal), signal)) ?? null) : null
    });
    const {isError, refetch} = icon;
    useEffect(() => {
        if (isError)
            previewFailed(() => {
                void refetch();
                retryPreviews();
            });
    }, [isError, refetch]);
    const preview = selection.source === 'builtin' ? sprites.preview('gear-icon-' + selection.gearId) : (icon.data ?? undefined);
    if (isError) return <ImageOff aria-label={lt('previewFailed')} className="size-4 text-warn" />;
    return <ItemPreview key={preview?.src ?? choice.key} preview={preview} scale={2} />;
}
const groupKey = (choice: Pick<GearChoice, 'own' | 'selection'>) => (choice.selection.source === 'published' ? 'published' : choice.own ? 'own' : 'stock');

/** One gear tile: the picture, the name on hover; amber when chosen. */
function GearTile({label, on, note, onClick, children}: {label: string; on: boolean; note?: string; onClick: () => void; children: ReactNode}) {
    return (
        <button
            type="button"
            aria-pressed={on}
            aria-label={note ? label + ' · ' + note : label}
            title={note ? label + ' · ' + note : label}
            onClick={onClick}
            className={cn(
                'relative grid h-14 min-w-0 place-items-center overflow-hidden rounded-control border bg-raised px-1.5 outline-none hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
                on ? 'border-accent bg-accent-soft' : 'border-line',
                note && !on && 'opacity-70'
            )}
        >
            {children}
            {on && <Check aria-hidden className="absolute top-0.5 right-0.5 size-3 text-accent-ink" />}
        </button>
    );
}

/**
 * The rack: one section per slot, each a row of gear (nothing first, then the reader's own works, their published ones
 * and stock gear). The slot others see in the reader's hand carries the 「展示中」 badge instead of a written rule.
 */
function Rack({look, onChange, signedIn, sprites}: {look: Look; onChange: (look: Look) => void; signedIn: boolean; sprites: SpriteLibrary}) {
    const {stock, own, published} = useGearChoices(true, signedIn);
    if (stock.isPending) return <LoadingCard label={lt('rack.loading')} />;
    if (stock.isError) return <LoungeIssues messages={[lt('rack.failed')]} />;
    const choices = [...(own.data ?? []), ...published.choices, ...stock.data];
    const displayed = loungeDisplayedGearSlot(look.equipment);
    return (
        <div className="grid gap-4">
            {loungeEquipmentSlots.map(slot => {
                const options = choices.filter(choice => choice.slot === slot),
                    current = look.equipment[slot];
                const match = options.find(choice => sameSelection(choice.selection, current));
                // A saved choice that is no longer offered (a deleted local work) stays visible until changed.
                const kept: GearChoice | null =
                    current && !match
                        ? {
                              key: 'kept:' + slot,
                              slot,
                              name: current.source === 'local' ? current.name : lt('rack.unavailable'),
                              thumbnail: null,
                              selection: current,
                              own: current.source === 'local'
                          }
                        : null;
                const list = kept ? [kept, ...options] : options;
                const ordered = (['own', 'published', 'stock'] as const).flatMap(group => list.filter(choice => groupKey(choice) === group));
                return (
                    <section key={slot} className="grid gap-1.5" aria-labelledby={'lounge-rack-' + slot}>
                        <h3 id={'lounge-rack-' + slot} className="flex items-center gap-2 text-ui-sm font-medium text-fg-1">
                            {lt('slot.' + slot)}
                            {displayed === slot && <Badge variant="accent">{lt('rack.shown')}</Badge>}
                        </h3>
                        <div role="group" aria-label={lt('slot.' + slot)} className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1.5">
                            <GearTile label={lt('rack.none')} on={!current} onClick={() => onChange({...look, equipment: {...look.equipment, [slot]: null}})}>
                                <Ban className="size-4 text-fg-3" />
                            </GearTile>
                            {ordered.map(choice => (
                                <GearTile
                                    key={choice.key}
                                    label={choice.name}
                                    on={sameSelection(choice.selection, current)}
                                    note={groupKey(choice) === 'own' ? lt('rack.localOnly') : undefined}
                                    onClick={() => onChange({...look, equipment: {...look.equipment, [slot]: choice.selection}})}
                                >
                                    <GearPreview choice={choice} sprites={sprites} />
                                </GearTile>
                            ))}
                        </div>
                    </section>
                );
            })}
            {own.isError && <LoungeIssues warning messages={[lt('rack.ownFailed')]} />}
            {published.failed && <LoungeIssues warning messages={[lt('rack.publishedFailed')]} />}
        </div>
    );
}
