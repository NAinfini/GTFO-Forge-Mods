import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useQueries, useQueryClient} from '@tanstack/react-query';
import {
    loungeEmotes,
    loungeGameRules,
    loungePairActions,
    loungeParticipantId,
    loungeZones,
    type LoungeEquipment,
    type LoungeEquipmentSelection,
    type LoungeHackingChallenge,
    type LoungePairActionId,
    type LoungePairState,
    type LoungePresenceMember
} from '../../forge/api-contract.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';
import {Lamp} from '../../shared/ui/status-badge.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {ActorWorld, SELF_ID, type Actor, type Anchor, type LookPatch, type SelfLook} from './actors.ts';
import {KeyHints, PersonBubbles, ScanReadout, ZoomTools, type ZoomState} from './lounge-stage.tsx';
import {
    MeTab,
    PanelStatus,
    PanelStrip,
    PanelTabs,
    PersonCard,
    PostsTab,
    Roster,
    memberName,
    useConnection,
    type Connection,
    type PanelTab,
    type PersonActions
} from './lounge-panel.tsx';
import {defaultAppearance, emptyEquipment, guestNameColor, readGuestLook} from './appearance.ts';
import {LoungeGeometry} from '../../forge/lounge/geometry.ts';
import {
    Interactor,
    FACE_TO_FACE,
    PAIR_REACH,
    buildInteractables,
    carriedBy,
    pointHolder,
    reachOf,
    roomContainer,
    roomPlaces,
    takesPlace,
    type Interactable,
    type InteractionSpot,
    type RoomPlace
} from './interactions.ts';
import {loungeLayout, type PropUse} from '../../forge/lounge/layout.ts';
import {BoardDialog, useBoardPosts} from './lounge-board.tsx';
import {LookDialog} from './lounge-look.tsx';
import {sendInteraction, useIdleBehaviour} from './lounge-actions.tsx';
import {HackingOverlay} from './lounge-hacking.tsx';
import {LoungeMenu, type LoungeMenuModel, type MenuEntry} from './lounge-menu.tsx';
import {isAdministrator, PrefixDialog} from './lounge-prefix.tsx';
import {ShowcaseDialog, showcaseSpriteSet, useShowcaseEnemies} from './lounge-showcase.tsx';
import {TerminalDialog, mmss} from './lounge-terminal.tsx';
import {loungeFailure} from './lounge-api.ts';
import {LoungeNavigation} from '../../forge/lounge/navigation.ts';
import {placeProps, type PlacedProp} from '../../forge/lounge/props.ts';
import {PresenceRefusal, type LoungeRoomsView} from './presence.ts';
import {loungeRoomCatalogue} from '../../forge/lounge/room-catalogue.ts';
import {inScanArea, scanArea, scanSpot} from './scan-circle.ts';
import {LoungeScene, type SceneTarget} from './scene.ts';
import {restingDepth} from './depth.ts';
import {furnitureOf} from '../../forge/lounge/furniture.ts';
import {loungePresence} from './site-presence.ts';
import {loungeDisplayedGearSelection, loungeGearSpriteKey, loungeGearWorkKey, SpriteLibrary, type LoungeGearAssetMap} from './sprites.ts';
import {publishedGearRenderRequest} from './gear.ts';
import {LoungeSync} from './sync.ts';
import {useSession} from '../../shared/api/queries.ts';
import {loungeKeys, lt, shownName, usePresenceView, useProfile, useNowUntil, zoneName} from './use-lounge.ts';
import {reducedMotion, useReducedMotion} from '../../shared/lib/preferences.ts';

type ObjectPanel = PropUse | 'terminal';
/** Everything an object can offer: its own panel, or a use of the server place it stands for. */
type Use = PropUse | 'sit' | 'sleep' | 'type' | 'lean' | 'eat' | 'drink' | 'take-food' | 'take-drink' | 'hack';
/** One thing an object offers; `placeId` names the exact place when the object offers several by name (the two bunks). */
interface UseRow {
    use: Use;
    label: string;
    disabled?: boolean;
    reason?: string;
    placeId?: string;
}
interface LoungeWorld {
    geometry: LoungeGeometry;
    props: PlacedProp[];
    nav: LoungeNavigation;
}
let world: LoungeWorld | null = null;
/** The layout's geometry, props and walk grid: built once per page load. */
function loungeWorld(): LoungeWorld {
    if (world) return world;
    const geometry = new LoungeGeometry(loungeLayout),
        props = placeProps(geometry);
    const nav = new LoungeNavigation(
        geometry,
        props.filter(prop => !prop.walkable).map(prop => prop.footprint)
    );
    world = {geometry, props, nav};
    return world;
}
/**
 * Where a figure holding a server place is put: on the seat or bed itself, drawn at the depth of the point it rests on
 * among that furniture's pieces (`restingDepth`); on a lean spot, against the surface behind it; at a terminal, on its floor spot.
 */
function anchorOf(place: RoomPlace): Anchor {
    const at: Anchor = {u: place.u, v: place.v, yaw: place.heading, z: place.z};
    if (place.surface !== undefined) at.lean = place.surface;
    if (place.kind === 'seat' || place.kind === 'bed') {
        at.depth = restingDepth(place.u, place.v, place.z);
        if (place.kind === 'bed' && place.propId) {
            const prop = loungeWorld().props.find(row => row.id === place.propId);
            if (prop) {
                const size = furnitureOf(prop.slug).size;
                at.bed = [size[0], size[1]];
            }
        }
    }
    return at;
}
/** The server's room catalogue (points and containers) never changes while the page is open: one key for it. */
const catalogueKey = (rooms: LoungeRoomsView | null) =>
    rooms
        ? Object.values(rooms)
              .flatMap(room => [...room.points.map(point => point.id), ...room.containers.map(container => container.id)])
              .sort()
              .join(',')
        : '';
/**
 * The most each container held of food and of drink since the page opened: a kind it never held (the drop
 * zone's water crate holds no food) is not offered at all.
 */
const stocked = new Map<string, {food: number; drink: number}>();
/** The panel's open or collapsed state is the one thing the page remembers, in this browser only. */
const PANEL_KEY = 'forge.lounge.panel';
const readPanelOpen = () => {
    try {
        return localStorage.getItem(PANEL_KEY) !== 'collapsed';
    } catch {
        return true;
    }
};
const writePanelOpen = (open: boolean) => {
    try {
        localStorage.setItem(PANEL_KEY, open ? 'open' : 'collapsed');
    } catch {
        /* not remembered */
    }
};
const PHONE = '(max-width: 47.99rem)';
/** Phones: the panel's tabs become views that swap with the scene in place (no drawer). */
function usePhone() {
    const [phone, setPhone] = useState(() => typeof window !== 'undefined' && matchMedia(PHONE).matches);
    useEffect(() => {
        const query = matchMedia(PHONE),
            update = () => setPhone(query.matches);
        query.addEventListener('change', update);
        return () => query.removeEventListener('change', update);
    }, []);
    return phone;
}
const touchScreen = () => matchMedia('(pointer: coarse)').matches;
/** A person who left stays on their card, marked "left", this long before the card goes back to the list. */
const GONE_MS = 3000;
/** E / Enter uses an object whose spot is this close; it is highlighted with the key from here on. */
const USE_REACH = 1.5;
/** "Lean here" on the floor offers a free lean spot this close to the click. */
const LEAN_HERE = 1.5;
/** A free lean spot is chosen by the walk there among this many nearest by straight line. */
const LEAN_CANDIDATES = 6;
/** An idle figure leans only on something this close (metres); it does not cross the lounge to find a wall. */
const IDLE_LEAN_REACH = 6;
/** How far an idle figure steps away from a lean spot when it is done leaning. */
const LEAN_STEP_OFF = 1.2;
/** A lean spot as a place to walk to: the figure stands on the spot itself, facing away from the surface. */
const leanSpotOf = (place: RoomPlace): InteractionSpot => ({u: place.u, v: place.v, yaw: place.heading, zone: place.zone, place});
/** The menu title of an object: what it is for, or the piece of furniture it is. */
const titleOf = (object: Interactable) =>
    lt(
        'prop.' +
            (object.uses.includes('board') ? 'board' : object.uses.includes('showcase') ? 'showcase' : object.uses.includes('rack') ? 'rack' : object.prop.slug)
    );
const movementKeys: Record<string, [number, number]> = {
    w: [0, -1],
    arrowup: [0, -1],
    s: [0, 1],
    arrowdown: [0, 1],
    a: [-1, 0],
    arrowleft: [-1, 0],
    d: [1, 0],
    arrowright: [1, 0]
};
const typing = (element: Element | null) =>
    !!element &&
    (element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement ||
        element instanceof HTMLSelectElement ||
        (element as HTMLElement).isContentEditable);

export function LoungePage() {
    const language = useLanguage();
    const session = useSession().data,
        signedIn = !!session,
        accountId = session?.user.id ?? null;
    const view = usePresenceView(),
        profile = useProfile(accountId),
        reduced = useReducedMotion();
    const queryClient = useQueryClient(),
        posts = useBoardPosts();
    const listed = (posts.data?.pages.flatMap(page => page.items) ?? []).filter(post => post.status === 'open'),
        now = useNowUntil(listed.map(post => post.expires));
    const openPosts = listed.filter(post => post.expires > now).length;
    const phone = usePhone(),
        connection = useConnection(view);
    const [tab, setTab] = useState<PanelTab>('online');
    /** Phones: which view fills the page under the switch, the scene or one of the panel's tabs. */
    const [phoneView, setPhoneView] = useState<'scene' | PanelTab>('scene');
    const [panelOpen, setPanelOpenState] = useState(readPanelOpen);
    const setPanelOpen = useCallback((open: boolean) => {
        setPanelOpenState(open);
        writePanelOpen(open);
    }, []);
    const [objectPanel, setObjectPanel] = useState<ObjectPanel | null>(null);
    const [hacking, setHacking] = useState<{containerId: string; challenge: LoungeHackingChallenge} | null>(null);
    const [menu, setMenu] = useState<LoungeMenuModel | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    /** The selected person's last known entry, kept for GONE_MS after they leave so the card can say so. */
    const [gone, setGone] = useState<LoungePresenceMember | null>(null);
    const [prefixFor, setPrefixFor] = useState<string | null>(null);
    const [level, setLevel] = useState<ZoomState | null>(null);
    const [follow, setFollow] = useState(false);
    const [preparing, setPreparing] = useState(false);
    /** The rack's unsaved look, so its selected published display gear resolves before it is saved. */
    const [previewEquipment, setPreviewEquipment] = useState<LoungeEquipment | null>(null);
    // Missing art is diagnosed; figures and furniture never use substitute drawings.
    const [art, setArt] = useState<'loading' | 'ready' | 'unpublished' | 'missing' | 'failed'>('loading');
    const [artRevision, setArtRevision] = useState(0),
        [architectureFailed, setArchitectureFailed] = useState(false),
        [sceneFailed, setSceneFailed] = useState(false);
    const hostRef = useRef<HTMLDivElement | null>(null),
        stageRef = useRef<HTMLDivElement | null>(null);
    const sceneRef = useRef<LoungeScene | null>(null),
        interactorRef = useRef<Interactor | null>(null),
        syncRef = useRef<LoungeSync | null>(null);
    const portrait = useCallback(() => sceneRef.current?.portrait(SELF_ID) ?? null, []);
    const spritesRef = useRef<SpriteLibrary | null>(null);
    /** Dragging the map stops following until the re-centre button. */
    const unfollowed = useRef(false);
    const members = useMemo(() => view.snapshot?.members ?? [], [view.snapshot]);
    // Who the reader is comes from the session (accounts) or the stream's ready frame (visitors), never from snapshot order.
    const ownId = view.accountId ?? view.guestId;
    const readerIdentity = accountId ? `member:${accountId}` : (view.guestId ?? 'guest:pending');
    const previousIdentity = useRef(readerIdentity);
    const ownMember = ownId ? (members.find(member => member.id === ownId) ?? null) : null;
    const selfParticipant = view.accountId ? loungeParticipantId({kind: 'member', id: view.accountId}) : view.guestId;
    const games = view.games,
        rooms = view.rooms;
    const {geometry} = loungeWorld();
    // Where everyone stands, faces and walks comes from the rooms (the snapshot carries it only with other changes).
    const roomMembers = useMemo(() => new Map(Object.values(rooms ?? {}).flatMap(room => room.members.map(member => [member.id, member] as const))), [rooms]);
    const placed = useMemo(() => members.map(member => roomMembers.get(member.id) ?? member), [members, roomMembers]);
    const placesCache = useRef<{key: string; places: RoomPlace[]}>({key: '', places: []}),
        catalogue = catalogueKey(rooms);
    if (rooms && placesCache.current.key !== catalogue) placesCache.current = {key: catalogue, places: roomPlaces(geometry, rooms, loungeRoomCatalogue())};
    const places = placesCache.current.places;
    const interactables = useMemo(() => {
        const {props, nav} = loungeWorld();
        return buildInteractables(geometry, props, nav, places);
    }, [geometry, places]);
    const byId = useMemo(() => new Map(interactables.map(row => [row.id, row])), [interactables]);
    /** Who sits, lies or types where: the figure is drawn on the point itself. */
    const seats = useMemo(() => {
        const out = new Map<string, Anchor>(),
            byPlace = new Map(places.map(place => [place.id, place]));
        for (const room of Object.values(rooms ?? {}))
            for (const row of room.occupancies) {
                const place = byPlace.get(row.pointId);
                if (place) out.set(row.participantId, anchorOf(place));
            }
        return out;
    }, [rooms, places]);
    const carriedResources = useMemo(
        () => new Map(Object.values(rooms ?? {}).flatMap(room => room.carried.map(row => [row.participantId, row.resource] as const))),
        [rooms]
    );
    const openBoxes = useMemo(
        () =>
            new Map(
                Object.values(rooms ?? {}).flatMap(room =>
                    room.containers.filter(container => !container.locked).map(container => [container.id, container.relockAt] as const)
                )
            ),
        [rooms]
    );
    const carried = carriedBy(rooms, selfParticipant);
    useEffect(() => {
        for (const room of Object.values(rooms ?? {}))
            for (const container of room.containers) {
                const seen = stocked.get(container.id) ?? {food: 0, drink: 0};
                stocked.set(container.id, {food: Math.max(seen.food, container.stock.food), drink: Math.max(seen.drink, container.stock.drink)});
            }
    }, [rooms]);
    const live = useRef({rooms, interactables, byId, selfParticipant, places, connection});
    live.current = {rooms, interactables, byId, selfParticipant, places, connection};
    const showcase = useShowcaseEnemies(3);

    // The reader's own figure exists only after this tab has a matching public account lease or a numbered guest lease.
    const selfLook = useMemo<SelfLook | null>(() => {
        if (session === undefined) return null;
        if (session) {
            const data = profile.data;
            if (!data?.presenceVisible || !view.optedIn || !view.shown || view.accountId !== session.user.id) return null;
            return {
                participantId: 'member:' + session.user.id,
                kind: 'member',
                guestNumber: null,
                name: data.name,
                nameColor: data.nameColor,
                prefix: data.prefix,
                badges: ownMember?.kind === 'member' ? ownMember.badges : [],
                appearance: data.appearance,
                equipment: data.equipment,
                guideLevel: null
            };
        }
        if (view.accountId !== null || !view.guestId || !view.shown) return null;
        const look = readGuestLook();
        const guestNumber = Number(view.guestId.slice('guest:'.length));
        if (!Number.isInteger(guestNumber) || guestNumber < 1) return null;
        return {
            participantId: view.guestId,
            kind: 'guest',
            guestNumber,
            name: '',
            nameColor: guestNameColor,
            prefix: '',
            badges: [],
            appearance: look?.appearance ?? ownMember?.appearance ?? defaultAppearance(),
            equipment: look?.equipment ?? ownMember?.equipment ?? emptyEquipment(),
            guideLevel: null
        };
    }, [session, profile.data, ownMember, view.accountId, view.guestId, view.optedIn, view.shown]);
    const selfLookRef = useRef(selfLook);
    selfLookRef.current = selfLook;
    const publishedDisplayGear = useMemo(() => {
        const found = new Map<string, Extract<LoungeEquipmentSelection, {source: 'published'}>>();
        for (const selection of [
            ...members.map(member => loungeDisplayedGearSelection(member.equipment)),
            selfLook && loungeDisplayedGearSelection(selfLook.equipment),
            previewEquipment && loungeDisplayedGearSelection(previewEquipment)
        ])
            if (selection?.source === 'published') found.set(loungeGearWorkKey(selection), selection);
        return [...found.values()];
    }, [members, selfLook, previewEquipment]);
    const publishedDisplayQueries = useQueries({
        queries: publishedDisplayGear.map(selection => ({
            queryKey: ['lounge', 'gear-preview', loungeGearWorkKey(selection)],
            queryFn: ({signal}) => publishedGearRenderRequest(selection, signal),
            staleTime: 300000
        }))
    });
    /** Absent means still loading; null means the checked public work was rejected. */
    const publishedGearAssets = useMemo<LoungeGearAssetMap>(() => {
        const assets = new Map<string, string | null>();
        publishedDisplayQueries.forEach((query, index) => {
            const selection = publishedDisplayGear[index];
            if (!selection) return;
            if (query.isSuccess) assets.set(loungeGearWorkKey(selection), query.data.assetKey);
            else if (query.isError) assets.set(loungeGearWorkKey(selection), null);
        });
        return assets;
    }, [publishedDisplayGear, publishedDisplayQueries]);

    const say = useCallback((key: string) => notify(lt(key), {type: 'warning', id: 'lounge-walk'}), []);
    // Watching the lounge keeps the presence stream open even for an account that is not shown.
    useEffect(() => {
        const client = loungePresence(),
            stop = client.watch();
        const offPosts = client.onPostsChanged(() => {
            void queryClient.invalidateQueries({queryKey: loungeKeys.posts});
            void queryClient.invalidateQueries({queryKey: loungeKeys.mine});
        });
        const offEvents = client.onInteraction(event => {
            sceneRef.current?.actors.applyEvent(event);
            // A finished scan: everyone who stood in the circle hears about it (the circle itself flashes for all).
            if (event.kind === 'scan-complete' && live.current.selfParticipant && event.participantIds.includes(live.current.selfParticipant))
                notify(lt('scan.complete', {count: event.participantIds.length}), {type: 'success', id: 'lounge-scan'});
        });
        const offRefusal = client.onRefusal(code => notify(loungeFailure(new PresenceRefusal(code)), {id: 'lounge-interaction'}));
        return () => {
            offPosts();
            offEvents();
            offRefusal();
            stop();
            syncRef.current?.leave();
        };
    }, [queryClient]);

    /** Start moving: follow the figure unless the reader dragged the map away. */
    const startMoving = useCallback(() => {
        const scene = sceneRef.current;
        if (!scene || unfollowed.current) return;
        scene.setFollow(true);
        setFollow(true);
    }, []);
    /** Walk to a floor point (a click on the floor); any use in progress ends. */
    const walkTo = useCallback(
        (u: number, v: number) => {
            const scene = sceneRef.current,
                actor = scene?.actors.self(),
                {nav} = loungeWorld();
            if (!scene || !actor) return;
            const point = nav.walkable(u, v) ? ([u, v] as [number, number]) : nav.nearestWalkable(u, v);
            if (!point || Math.hypot(point[0] - u, point[1] - v) > 0.8) {
                say('walk.noFloor');
                return;
            }
            interactorRef.current?.stop();
            if (!scene.actors.walkTo(actor, point, null, null)) {
                say('walk.noPath');
                return;
            }
            scene.setDestination(point);
            startMoving();
        },
        [say, startMoving]
    );

    /**
     * What an object offers now. A prop's own panel always; a server place by its live state: a seat, bed or
     * terminal unless someone else holds it, eating or drinking at the kitchen what the reader carries, taking
     * what a container has left, or hacking it while it is locked.
     */
    const usesOf = useCallback((object: Interactable): UseRow[] => {
        const rows = placeUses(object);
        // Without a live connection nothing that needs the server can be done; the menu says so instead of failing later.
        return live.current.connection === 'live' ? rows : rows.map(row => ({...row, disabled: true, reason: lt('menu.connecting')}));
    }, []);
    const placeUses = (object: Interactable): UseRow[] => {
        const place = object.spot.place,
            {rooms: state, selfParticipant: me} = live.current;
        if (!place) return object.uses.map(use => ({use, label: lt('use.' + use)}));
        if (takesPlace(place)) {
            const use: Use = place.kind === 'seat' ? 'sit' : place.kind === 'bed' ? 'sleep' : 'type';
            if (use === 'sleep' && !sceneRef.current?.canSleep(anchorOf(place).bed ?? null)) return [];
            const free = (spot: InteractionSpot) => {
                const holder = pointHolder(state, spot.place!.id);
                return !holder || holder === me;
            };
            // A bunk bed offers each bunk by name; a sofa or a bench seats the reader on its nearest free seat.
            if (use === 'sleep' && object.spots.length > 1)
                return object.spots.map(spot => {
                    const id = spot.place!.id;
                    return {use, placeId: id, label: lt('use.sleep-' + id.slice(id.lastIndexOf('-') + 1)), disabled: !free(spot), reason: lt('menu.taken')};
                });
            return [{use, label: lt('use.' + use), disabled: !object.spots.some(free), reason: lt('menu.taken')}];
        }
        const held = carriedBy(state, me);
        if (place.kind === 'kitchen') {
            if (!held) return [{use: 'eat', label: lt('use.eat'), disabled: true, reason: lt('menu.carryNothing')}];
            const use: Use = held.resource === 'food' ? 'eat' : 'drink';
            return [{use, label: lt('use.' + use)}];
        }
        const container = roomContainer(state, place.id);
        if (!container) return [];
        if (container.locked) return [{use: 'hack', label: lt('use.hack')}];
        const seen = stocked.get(container.id) ?? container.stock;
        return (['food', 'drink'] as const)
            .filter(kind => seen[kind] > 0 || container.stock[kind] > 0)
            .map(kind => ({
                use: `take-${kind}` as const,
                label: lt('use.take-' + kind, {count: container.stock[kind]}),
                disabled: !!held || container.stock[kind] < 1,
                reason: held ? lt('menu.carrying') : lt('menu.empty')
            }));
    };
    /**
     * Where a use happens: the named place, the nearest free seat or bed to the reader's figure, or the object's
     * one spot.
     */
    const spotFor = useCallback((object: Interactable, use: Use, placeId?: string): InteractionSpot | null => {
        if (placeId) return object.spots.find(spot => spot.place?.id === placeId) ?? null;
        if (use !== 'sit' && use !== 'sleep' && use !== 'type') return object.spot;
        const {rooms: state, selfParticipant: me} = live.current,
            self = sceneRef.current?.actors.self();
        let best: InteractionSpot | null = null,
            bestDistance = Infinity;
        for (const spot of object.spots) {
            const holder = pointHolder(state, spot.place!.id);
            if (holder && holder !== me) continue;
            const d = self ? Math.hypot(spot.place!.u - self.u, spot.place!.v - self.v) : 0;
            if (d < bestDistance) {
                bestDistance = d;
                best = spot;
            }
        }
        return best;
    }, []);
    /** What using an object does once the figure stands at it; the returned function undoes it on leaving. */
    const perform = useCallback(
        (spot: InteractionSpot, use: Use) => (): (() => void) => {
            const actors = sceneRef.current!.actors,
                sync = syncRef.current!,
                place = spot.place;
            let left = false;
            const refused = (error: unknown) => {
                if (left) return;
                notify(loungeFailure(error), {type: 'warning', id: 'lounge-use'});
                interactorRef.current?.stop();
            };
            if (!place) {
                const panel = use as PropUse;
                setObjectPanel(panel);
                return () => setObjectPanel(current => (current === panel ? null : current));
            }
            if (use === 'sit' || use === 'sleep' || use === 'type' || use === 'lean') {
                // Onto the seat, bed, terminal chair or lean spot itself; others see it once the server has the claim.
                actors.placeSelf(anchorOf(place));
                actors.setSelfBody(use);
                sync.claim(place.id).then(() => {
                    if (!left && use === 'type') setObjectPanel('terminal');
                }, refused);
                return () => {
                    left = true;
                    const self = actors.self();
                    // Standing up (not walking off): step back onto the floor in front of it.
                    if (self && !self.path?.length && !actors.selfMoving()) actors.placeSelf({u: spot.u, v: spot.v, yaw: spot.yaw});
                    actors.setSelfBody(null);
                    setObjectPanel(current => (current === 'terminal' ? null : current));
                    sync.release().catch(error => notify(loungeFailure(error), {type: 'warning', id: 'lounge-use'}));
                };
            }
            if (use === 'eat' || use === 'drink') {
                sync.consume(place.id).then(() => {
                    if (!left) actors.setSelfBody(use, loungeGameRules.bodyActionMs[use]);
                }, refused);
                return () => {
                    left = true;
                    actors.setSelfBody(null);
                };
            }
            if (use === 'take-food' || use === 'take-drink') {
                const resource = use === 'take-food' ? 'food' : 'drink';
                sync.take(place.id, resource).then(() => notify(lt('take.' + resource), {type: 'success', id: 'lounge-use'}), refused);
                return () => {
                    left = true;
                };
            }
            if (use === 'hack') {
                sync.startHack(place.id).then(challenge => {
                    if (!left) setHacking({containerId: place.id, challenge});
                }, refused);
                return () => {
                    left = true;
                    setHacking(current => (current?.containerId === place.id ? null : current));
                };
            }
            return () => {
                left = true;
            };
        },
        []
    );
    const useObject = useCallback(
        (object: Interactable, use: Use, placeId?: string) => {
            const interactor = interactorRef.current,
                scene = sceneRef.current,
                row = usesOf(object).find(entry => entry.use === use && entry.placeId === placeId);
            if (!interactor || !scene) return;
            const spot = row && !row.disabled ? spotFor(object, use, placeId) : null;
            if (!row || !spot) {
                notify(row?.reason ?? lt('walk.taken'), {type: 'warning', id: 'lounge-walk'});
                return;
            }
            const result = interactor.use(spot, perform(spot, use));
            if (result === 'unreachable') {
                say('walk.noPath');
                return;
            }
            scene.setDestination([spot.u, spot.v]);
            startMoving();
        },
        [perform, say, spotFor, startMoving, usesOf]
    );
    /** A click, a second tap or E: an object with one thing to do does it; otherwise its menu opens. */
    const activate = useCallback(
        (object: Interactable, x: number, y: number) => {
            const open = usesOf(object).filter(row => !row.disabled);
            if (open.length === 1) {
                useObject(object, open[0].use, open[0].placeId);
                return;
            }
            callbacks.current.openMenu({kind: 'object', id: object.id}, x, y);
        },
        [useObject, usesOf]
    );
    /**
     * The free lean spot within `within` metres of (u, v) that the reader's figure walks to the shortest way, among the
     * few nearest by straight line; null when there is none.
     */
    const freeLean = useCallback((u: number, v: number, within = Infinity): InteractionSpot | null => {
        const self = sceneRef.current?.actors.self();
        if (!self) return null;
        const {rooms: state, selfParticipant: me, places: all} = live.current,
            {nav} = loungeWorld();
        const near = all
            .filter(place => {
                if (place.kind !== 'lean') return false;
                const holder = pointHolder(state, place.id);
                return !holder || holder === me;
            })
            .map(place => ({place, d: Math.hypot(place.u - u, place.v - v)}))
            .filter(row => row.d <= within)
            .sort((a, b) => a.d - b.d)
            .slice(0, LEAN_CANDIDATES);
        let best: RoomPlace | null = null,
            bestLength = Infinity;
        for (const {place, d} of near) {
            const path = nav.findPath([self.u, self.v], [place.u, place.v]);
            let length = path ? 0 : d * 2,
                from: readonly [number, number] = [self.u, self.v];
            for (const point of path ?? []) {
                length += Math.hypot(point[0] - from[0], point[1] - from[1]);
                from = point;
            }
            if (length < bestLength) {
                bestLength = length;
                best = place;
            }
        }
        return best && leanSpotOf(best);
    }, []);
    /** Walk to a lean spot and lean there. */
    const leanAt = useCallback(
        (spot: InteractionSpot) => {
            const interactor = interactorRef.current,
                scene = sceneRef.current;
            if (!interactor || !scene) return;
            const result = interactor.use(spot, perform(spot, 'lean'));
            if (result === 'unreachable') {
                say('walk.noPath');
                return;
            }
            scene.setDestination([spot.u, spot.v]);
            startMoving();
        },
        [perform, say, startMoving]
    );
    /** Idle: walk to the nearest free seat or bed, or lean on something nearby. */
    const rest = useCallback(
        (use: 'sit' | 'sleep' | 'lean') => {
            const scene = sceneRef.current,
                self = scene?.actors.self(),
                interactor = interactorRef.current;
            if (!scene || !self || interactor?.walking) return false;
            if (use === 'lean') {
                const spot = freeLean(self.u, self.v, IDLE_LEAN_REACH);
                if (!spot) return false;
                leanAt(spot);
                return true;
            }
            const moveFromSeat = use === 'sleep' && self.body.kind === 'pose' && self.body.pose === 'sit';
            if (interactor?.busy && !moveFromSeat) return false;
            let best: Interactable | null = null,
                bestDistance = Infinity;
            let bestRow: UseRow | null = null;
            for (const object of live.current.interactables) {
                const row = usesOf(object).find(entry => entry.use === use && !entry.disabled);
                if (!row) continue;
                const d = reachOf(object, self.u, self.v);
                if (d < bestDistance) {
                    bestDistance = d;
                    best = object;
                    bestRow = row;
                }
            }
            if (!best || !bestRow) return false;
            if (moveFromSeat) interactor?.stop();
            useObject(best, use, bestRow.placeId);
            return true;
        },
        [freeLean, leanAt, useObject, usesOf]
    );
    /** An idle lean is over: stand up and step off the spot, away from what was leaned on. */
    const stopLeaning = useCallback(() => {
        const scene = sceneRef.current,
            self = scene?.actors.self();
        if (!scene || !self || self.body.kind !== 'pose' || self.body.pose !== 'lean') return;
        interactorRef.current?.stop();
        const to: [number, number] = [self.u + Math.sin(self.yaw) * LEAN_STEP_OFF, self.v + Math.cos(self.yaw) * LEAN_STEP_OFF];
        if (loungeWorld().nav.walkable(to[0], to[1])) scene.actors.walkTo(self, to, null, null);
    }, []);
    useIdleBehaviour(!!selfLook, rest, stopLeaning);

    const near = useCallback((targetId: string, reach = FACE_TO_FACE) => {
        const actors = sceneRef.current?.actors,
            self = actors?.self(),
            other = actors?.actors.get(targetId);
        return !!actors && !!self && !!other && actors.withinReach(self, other, reach);
    }, []);
    const approach = useCallback(
        (targetId: string, then: () => void, reach = FACE_TO_FACE) => {
            const result = interactorRef.current?.approach(targetId, then, reach);
            if (result === 'unreachable') say('walk.noPath');
            else if (result === 'walking') startMoving();
        },
        [say, startMoving]
    );
    /** Accept an already-near invitation only when its exact measured pose has clear floor. */
    const acceptPair = useCallback((pairId: string, proposerId: string, actionId: (typeof loungePairActions)[number]) => {
        // A pending invitation is already server-validated as side by side; walking before accepting would cancel it.
        // Standing up is local and reports the resulting stopped point before the queued accept request.
        interactorRef.current?.stop();
        const actors = sceneRef.current?.actors,
            targetId = actors?.self()?.participantId;
        if (!spritesRef.current) {
            notify(lt('hud.preparing'), {type: 'warning', id: 'lounge-pair'});
            return;
        }
        if (!actors || !targetId || !actors.canPair(actionId, pairId, proposerId, targetId)) {
            notify(lt('pair.noSpace'), {type: 'warning', id: 'lounge-pair'});
            return;
        }
        void sendInteraction({kind: 'pair-accept', pairId});
    }, []);

    /**
     * What the reader can do with a person: walk over, wave (once shown), invite to a pair action when one can start now (the
     * server pairs people side by side in one room, so from afar the walk brings the reader there first). Null without a figure.
     */
    const personActions = useCallback(
        (actorId: string): Omit<PersonActions, 'locate' | 'prefix'> | null => {
            const self = sceneRef.current?.actors.self(),
                other = sceneRef.current?.actors.actors.get(actorId);
            if (!self || !other) return null;
            const shown = loungePresence().current.shown && live.current.connection === 'live';
            const side = near(actorId, PAIR_REACH),
                sameRoom = !side || geometry.zoneAt(self.u, self.v) === geometry.zoneAt(other.u, other.v);
            const pairBusy = (participantId: string) =>
                games?.pairs.some(pair => pair.proposerId === participantId || pair.targetId === participantId) ?? false;
            const celebrating = (actor: Actor) => actor.body.kind === 'pose' && actor.body.pose === 'scan-celebrate';
            const canInvite =
                art === 'ready' &&
                shown &&
                !!other.participantId &&
                !!self.participantId &&
                sameRoom &&
                !other.path?.length &&
                !other.drift &&
                self.body.kind !== 'pair' &&
                other.body.kind !== 'pair' &&
                !pairBusy(self.participantId) &&
                !pairBusy(other.participantId) &&
                !celebrating(self) &&
                !celebrating(other);
            return {
                walk: () => approach(actorId, () => undefined),
                wave: shown
                    ? () =>
                          approach(actorId, () => {
                              interactorRef.current?.stop();
                              sceneRef.current?.actors.cancelSelfPair();
                              void sendInteraction({kind: 'emote', emoteId: 'wave'});
                          })
                    : null,
                pair: canInvite
                    ? (action: LoungePairActionId) =>
                          approach(actorId, () => void sendInteraction({kind: 'pair-propose', actionId: action, targetId: other.participantId}), PAIR_REACH)
                    : null
            };
        },
        [approach, art, games?.pairs, geometry, near]
    );
    /** Pick a person (scene, list or menu): their card opens in the panel; from the list the camera goes to them too. */
    const pickPerson = useCallback(
        (actorId: string, moveCamera: boolean) => {
            setSelected(actorId);
            setGone(null);
            if (phone) {
                setPhoneView('scene');
                moveCamera = true;
            }
            if (moveCamera) sceneRef.current?.focusActor(actorId);
        },
        [phone]
    );
    /** The context menu of whatever was right-clicked (or long-pressed, or chosen with the keyboard). */
    const openMenu = useCallback(
        (target: SceneTarget, x: number, y: number) => {
            const scene = sceneRef.current,
                self = scene?.actors.self(),
                rect = hostRef.current?.getBoundingClientRect();
            if (!scene || !rect) return;
            setMenu(null);
            const at = {x: rect.left + x, y: rect.top + y},
                shown = loungePresence().current.shown;
            const emote = (id: (typeof loungeEmotes)[number]): MenuEntry => ({
                id: 'emote-' + id,
                label: lt('emote.' + id),
                run: () => {
                    interactorRef.current?.stop();
                    sceneRef.current?.actors.cancelSelfPair();
                    void sendInteraction({kind: 'emote', emoteId: id});
                }
            });
            const zonesEntry: MenuEntry | null = self
                ? {
                      id: 'zones',
                      label: lt('menu.goTo'),
                      entries: loungeZones.map(zone => ({
                          id: 'zone-' + zone,
                          label: zoneName(zone),
                          run: () => {
                              const spot = loungeWorld().nav.zoneSpots(zone)[0];
                              if (spot) walkTo(spot.u, spot.v);
                          }
                      }))
                  }
                : null;
            if (target.kind === 'object') {
                const object = live.current.byId.get(target.id);
                if (!object) return;
                const rows = usesOf(object);
                if (!rows.length) return;
                if (!self) {
                    notify(lt('menu.noFigure'), {type: 'warning', id: 'lounge-use'});
                    return;
                }
                // What cannot be done right now stays in the list, greyed, with the reason in a few words.
                const entries = rows.map<MenuEntry>(row => ({
                    id: row.placeId ?? row.use,
                    label: row.label,
                    disabled: row.disabled,
                    reason: row.reason,
                    run: () => useObject(object, row.use, row.placeId)
                }));
                const relockAt = object.spot.place ? (roomContainer(live.current.rooms, object.spot.place.id)?.relockAt ?? null) : null;
                setMenu({
                    title: titleOf(object),
                    note: relockAt === null ? undefined : lt('box.relock', {time: mmss(relockAt - loungePresence().serverNow())}),
                    entries,
                    ...at
                });
                return;
            }
            if (target.kind === 'actor' && target.id !== SELF_ID) {
                const other = scene.actors.actors.get(target.id);
                if (!other) return;
                const entries: MenuEntry[] = [];
                const actions = personActions(target.id);
                if (actions) {
                    // From afar every entry says it walks over first ("walk over and high-five").
                    const far = !near(target.id),
                        toThem = (entry: MenuEntry): MenuEntry => (!entry.run ? entry : {...entry, run: () => approach(target.id, entry.run!)});
                    if (actions.wave)
                        entries.push(
                            {...toThem(emote('wave')), label: far ? lt('menu.walkAnd', {action: lt('emote.wave')}) : lt('emote.wave')},
                            {id: 'emotes', label: lt('menu.emotes'), entries: loungeEmotes.filter(id => id !== 'wave').map(id => toThem(emote(id)))}
                        );
                    if (actions.pair)
                        for (const action of loungePairActions)
                            entries.push({
                                id: 'pair-' + action,
                                label: far ? lt('menu.walkAnd', {action: lt('pair.' + action)}) : lt('pair.propose.' + action),
                                run: () => actions.pair!(action)
                            });
                    if (far) entries.push({id: 'approach', label: lt('menu.walkToPerson'), run: actions.walk});
                }
                entries.push({id: 'info', label: lt('menu.info'), run: () => pickPerson(target.id, false)});
                setMenu({title: lt('menu.person', {name: shownName(other)}), entries, ...at});
                return;
            }
            if (target.kind === 'actor') {
                const entries: MenuEntry[] = shown ? [{id: 'emotes', label: lt('menu.emotes'), entries: loungeEmotes.map(emote)}] : [];
                if (self && self.body.kind !== 'idle')
                    entries.push({
                        id: 'stand',
                        label: lt('menu.standUp'),
                        run: () => {
                            interactorRef.current?.stop();
                            scene.actors.cancelSelfPair();
                        }
                    });
                if (self && self.body.kind === 'idle') {
                    const spot = freeLean(self.u, self.v);
                    if (spot) entries.push({id: 'lean', label: lt('menu.lean'), run: () => leanAt(spot)});
                }
                if (zonesEntry) entries.push(zonesEntry);
                setMenu({title: lt('menu.you'), entries, ...at});
                return;
            }
            const round = games?.scan.round,
                area = round === undefined ? null : scanArea(geometry, round),
                inScan = !!area && inScanArea(geometry, area, target.u, target.v);
            const entries: MenuEntry[] = self
                ? [
                      {
                          id: 'walk',
                          label: inScan ? lt('menu.joinScan') : lt('menu.walkHere'),
                          run: () => {
                              if (inScan && round !== undefined) {
                                  const spot = scanSpot(geometry, loungeWorld().nav, round, Math.floor(Math.random() * 8));
                                  if (spot) walkTo(spot[0], spot[1]);
                              } else walkTo(target.u, target.v);
                          }
                      }
                  ]
                : [];
            // A free lean spot right where the reader clicked: "lean here" walks over and leans on it.
            const leanSpot = self ? freeLean(target.u, target.v, LEAN_HERE) : null;
            if (leanSpot) entries.push({id: 'lean-here', label: lt('menu.leanHere'), run: () => leanAt(leanSpot)});
            if (zonesEntry) entries.push(zonesEntry);
            if (!entries.length) return;
            setMenu({title: geometry.zoneAt(target.u, target.v) ? zoneName(geometry.zoneAt(target.u, target.v)!) : lt('menu.corridor'), entries, ...at});
        },
        [approach, freeLean, games?.scan.round, geometry, leanAt, near, personActions, pickPerson, useObject, usesOf, walkTo]
    );
    const tapped = useCallback(
        (target: SceneTarget, x: number, y: number) => {
            if (target.kind === 'floor') {
                walkTo(target.u, target.v);
                return;
            }
            // A click on an object (on phones the second tap) uses it; a click on a person opens their card (the camera stays).
            const object = target.kind === 'object' ? live.current.byId.get(target.id) : undefined;
            if (object) {
                activate(object, x, y);
                return;
            }
            if (target.kind === 'actor' && target.id !== SELF_ID) {
                setSelected(target.id);
                setGone(null);
                return;
            }
            if (target.kind === 'actor') openMenu(target, x, y);
        },
        [activate, openMenu, walkTo]
    );
    /** The usable object the reader stands next to (E / Enter), if any. */
    const reachable = useCallback((): Interactable | null => {
        const self = sceneRef.current?.actors.self();
        if (!self || self.path?.length) return null;
        let best: Interactable | null = null,
            bestDistance = USE_REACH;
        const {rooms: state, selfParticipant: me} = live.current;
        for (const object of live.current.interactables) {
            // The seat or bed the reader is on offers nothing more: no "sit" hint over their own chair.
            if (me && object.spots.some(spot => (spot.place?.kind === 'seat' || spot.place?.kind === 'bed') && pointHolder(state, spot.place.id) === me))
                continue;
            if (!usesOf(object).some(row => !row.disabled)) continue;
            const d = reachOf(object, self.u, self.v);
            if (d < bestDistance) {
                bestDistance = d;
                best = object;
            }
        }
        return best;
    }, [usesOf]);
    /** The hint over an object, in the player's words: what using it does (a box just says "take something"). */
    const actionOf = useCallback(
        (id: string): string | null => {
            const object = live.current.byId.get(id),
                rows = object ? usesOf(object) : [];
            const row = rows.find(entry => !entry.disabled);
            if (!row) return null;
            return row.use.startsWith('take-') ? lt('hint.take') : lt('use.' + row.use);
        },
        [usesOf]
    );
    const callbacks = useRef({tapped, openMenu, reachable, actionOf});
    callbacks.current = {tapped, openMenu, reachable, actionOf};
    const debugUse = useRef(useObject);
    debugUse.current = useObject;
    const debugActivate = useRef(activate);
    debugActivate.current = activate;
    const debugUses = useRef(usesOf);
    debugUses.current = usesOf;
    const debugLean = useRef(leanAt);
    debugLean.current = leanAt;

    useEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        const {geometry, props, nav} = loungeWorld(),
            presence = loungePresence();
        const spotFacing = (u: number, v: number) => {
            for (const {spots} of live.current.interactables) for (const spot of spots) if (Math.hypot(spot.u - u, spot.v - v) < 0.35) return spot.yaw;
            return null;
        };
        const actors = new ActorWorld(geometry, nav, spotFacing);
        const interactor = new Interactor(actors),
            sync = new LoungeSync(presence, geometry);
        interactorRef.current = interactor;
        syncRef.current = sync;
        actors.onSelfStop = actor => sync.track(actor, false);
        actors.onPairLeave = pairId => {
            void sendInteraction({kind: 'pair-cancel', pairId});
        };
        let lastHighlight: string | null = null;
        const scene = new LoungeScene(
            host,
            geometry,
            props,
            actors,
            {
                zone: zoneName,
                name: (actor: Actor) => (actor.self && !actor.name ? lt('menu.you') : shownName(actor)),
                emote: id => lt('emote.' + id),
                badge: id => lt('badge.' + id),
                workUnavailable: () => lt('actor.workDisplayUnavailable'),
                action: id => callbacks.current.actionOf(id),
                // On a touch screen there is no key: the hint says to tap (the second tap uses it).
                useKey: () => (touchScreen() ? lt('hint.tap') : lt('hint.key'))
            },
            {
                tapped: (target, x, y) => callbacks.current.tapped(target, x, y),
                contextMenu: (target, x, y) => callbacks.current.openMenu(target, x, y),
                levelChanged: (_next, index, count) => setLevel({index, count}),
                followChanged: on => {
                    setFollow(on);
                    if (!on) unfollowed.current = true;
                },
                preparing: setPreparing,
                artFailure: () => setArchitectureFailed(true),
                frame: () => {
                    interactor.tick();
                    const self = actors.self();
                    if (self) {
                        sync.track(self, actors.selfMoving());
                        if (!self.path?.length) scene.setDestination(null);
                        const object = callbacks.current.reachable(),
                            id = object?.id ?? null;
                        if (id !== lastHighlight) {
                            lastHighlight = id;
                            scene.setHighlight(id);
                        }
                    }
                }
            },
            null,
            reducedMotion(),
            () => presence.serverNow()
        );
        sceneRef.current = scene;
        // Browser evidence (dev server only): the scripted walk-through of every object reads the scene from here.
        if (import.meta.env.DEV)
            (window as unknown as {loungeDebug?: unknown}).loungeDebug = {
                scene,
                actors,
                interactor,
                geometry,
                props,
                objects: () => live.current.interactables,
                uses: (id: string) => {
                    const object = live.current.byId.get(id);
                    return object ? debugUses.current(object) : [];
                },
                use: (id: string, use: string, placeId?: string) => {
                    const object = live.current.byId.get(id);
                    if (object) debugUse.current(object, use as Use, placeId);
                },
                activate: (id: string) => {
                    const object = live.current.byId.get(id);
                    if (object) debugActivate.current(object, 0, 0);
                },
                leanSpots: () => live.current.places.filter(place => place.kind === 'lean'),
                lean: (placeId: string) => {
                    const place = live.current.places.find(row => row.id === placeId && row.kind === 'lean');
                    if (place) debugLean.current(leanSpotOf(place));
                }
            };
        scene.actors.setReducedMotion(reducedMotion());
        void scene.start().catch(error => {
            console.error('Lounge scene failed to start', error);
            setSceneFailed(true);
        });
        const abort = new AbortController();
        SpriteLibrary.load(
            () => {},
            abort.signal,
            () => {
                if (!abort.signal.aborted) {
                    setArt('failed');
                    setArtRevision(value => value + 1);
                }
            }
        ).then(
            library => {
                if (abort.signal.aborted) {
                    library?.destroy();
                    return;
                }
                spritesRef.current = library;
                scene.setSprites(library);
                library?.prefetch(defaultAppearance());
                setArt(!library ? 'unpublished' : library.characterSet() && library.publishes(defaultAppearance()) ? 'ready' : 'missing');
            },
            error => {
                if (!abort.signal.aborted) {
                    spritesRef.current = null;
                    scene.setSprites(null);
                    console.error('Lounge sprites failed to load', error);
                    setArt('failed');
                }
            }
        );
        return () => {
            abort.abort();
            interactor.stop();
            scene.destroy();
            spritesRef.current = null;
            sceneRef.current = null;
            interactorRef.current = null;
        };
    }, []);
    useEffect(() => {
        sceneRef.current?.setReducedMotion(reduced);
    }, [reduced]);
    useEffect(() => {
        sceneRef.current?.setPublishedGearAssets(publishedGearAssets);
    }, [publishedGearAssets]);
    const hadSelf = useRef(false);
    useEffect(() => {
        sceneRef.current?.actors.setSelf(selfLook, loungePresence().current.zone);
        if (!selfLook) {
            interactorRef.current?.stop();
            setObjectPanel(null);
            setHacking(null);
            setMenu(null);
        }
        // Once the reader's own figure appears the camera follows it (smoothly; at once under reduced motion).
        if (selfLook && !hadSelf.current && !unfollowed.current) {
            sceneRef.current?.setFollow(true);
            setFollow(true);
        }
        hadSelf.current = !!selfLook;
    }, [selfLook]);
    useEffect(() => {
        sceneRef.current?.setStale(connection === 'reconnecting' || connection === 'offline');
    }, [connection]);
    // Disconnected for good: one notice with a way to try again (the panel says the same in its status line).
    useEffect(() => {
        if (connection === 'offline')
            notify(lt('status.offlineNotice'), {
                type: 'warning',
                id: 'lounge-offline',
                action: {label: lt('status.retry'), onClick: () => loungePresence().retryNow()}
            });
    }, [connection]);
    useEffect(() => {
        sceneRef.current?.actors.applySnapshot(placed, ownId, games, seats, carriedResources);
    }, [placed, ownId, games, seats, carriedResources]);
    useEffect(() => {
        const marks = Object.values(rooms ?? {}).flatMap(room =>
            room.markers.map(marker => {
                const [u, v] = geometry.fromZoneLocal(room.roomId, marker.position.x, marker.position.y);
                return {id: marker.id, u, v, until: marker.expiresAt};
            })
        );
        sceneRef.current?.setPings(marks);
    }, [geometry, rooms]);
    useEffect(() => {
        sceneRef.current?.setShowcase(showcase.enemies.map(showcaseSpriteSet));
    }, [showcase.enemies]);
    useEffect(() => {
        sceneRef.current?.setScan(games?.scan ?? null);
    }, [games]);
    useEffect(() => {
        sceneRef.current?.select(selected);
    }, [selected]);
    useEffect(() => {
        sceneRef.current?.setOpenBoxes(openBoxes);
    }, [openBoxes]);
    // Everything that can be used carries the scene's quiet outline: the same list that E, clicks and menus use.
    useEffect(() => {
        sceneRef.current?.setUsable(new Set(interactables.filter(object => usesOf(object).some(row => !row.disabled)).map(object => object.id)));
    }, [art, interactables, rooms, selfParticipant, usesOf]);
    // A person who leaves while their card is open: the card says so for a moment, then the list comes back.
    const lastSelected = useRef<LoungePresenceMember | null>(null);
    useEffect(() => {
        if (!selected || selected === SELF_ID) {
            lastSelected.current = null;
            return;
        }
        const member = members.find(row => row.id === selected);
        if (member) {
            lastSelected.current = member;
            return;
        }
        const left = lastSelected.current;
        if (!left) {
            setSelected(null);
            return;
        }
        setGone(left);
        const id = window.setTimeout(() => {
            setSelected(null);
            setGone(null);
        }, GONE_MS);
        return () => window.clearTimeout(id);
    }, [members, selected]);

    // Direct control: WASD / arrows walk (Shift runs), E or Enter uses what the figure stands next to, the
    // context-menu key opens the menu. Never while typing; inside an object's dialog the movement keys walk
    // away (which closes it).
    useEffect(() => {
        const held = new Set<string>();
        let shift = false;
        const steer = () => {
            const actors = sceneRef.current?.actors;
            if (!actors) return;
            let x = 0,
                y = 0;
            for (const key of held) {
                const d = movementKeys[key];
                if (d) {
                    x += d[0];
                    y += d[1];
                }
            }
            if (x || y) {
                const interactor = interactorRef.current;
                if (interactor?.walking || interactor?.busy || actors.self()?.path?.length) interactor?.stop();
                sceneRef.current?.setDestination(null);
                startMoving();
                actors.setInput({x, y, run: shift});
            } else actors.setInput(null);
        };
        const sceneFocus = (element: Element | null) => !element || element === document.body || element === hostRef.current;
        const inObjectUi = (element: Element | null) => !!element?.closest('[data-lounge-object-ui]');
        const down = (event: KeyboardEvent) => {
            if (event.altKey || event.ctrlKey || event.metaKey || typing(event.target as Element)) return;
            const key = event.key.toLowerCase(),
                active = document.activeElement;
            if (key === 'shift') {
                shift = true;
                if (held.size) steer();
                return;
            }
            if (movementKeys[key]) {
                if (!sceneFocus(active) && !inObjectUi(active)) return;
                event.preventDefault();
                if (!held.has(key)) {
                    held.add(key);
                    steer();
                }
                return;
            }
            if (!sceneFocus(active)) return;
            const scene = sceneRef.current,
                self = scene?.actors.self();
            if (!scene) return;
            if (key === 'e' || key === 'enter' || key === 'contextmenu' || (key === 'f10' && event.shiftKey)) {
                event.preventDefault();
                const object = callbacks.current.reachable(),
                    rect = hostRef.current!.getBoundingClientRect();
                if (object) {
                    const anchor = scene.anchorOf(object.id) ?? [rect.width / 2, rect.height / 2];
                    if (key === 'e' || key === 'enter') activate(object, anchor[0], anchor[1]);
                    else callbacks.current.openMenu({kind: 'object', id: object.id}, anchor[0], anchor[1]);
                } else if (self && key !== 'e' && key !== 'enter') callbacks.current.openMenu({kind: 'actor', id: SELF_ID}, rect.width / 2, rect.height / 2);
                return;
            }
            const keys: Record<string, () => void> = {
                '+': () => scene.zoomBy(1),
                '=': () => scene.zoomBy(1),
                '-': () => scene.zoomBy(-1),
                home: () => scene.fit(),
                f: () => recentre(),
                escape: () => setSelected(null)
            };
            const action = keys[key];
            if (!action) return;
            event.preventDefault();
            action();
        };
        const up = (event: KeyboardEvent) => {
            const key = event.key.toLowerCase();
            if (key === 'shift') {
                shift = false;
                if (held.size) steer();
                return;
            }
            if (held.delete(key)) steer();
        };
        const blur = () => {
            held.clear();
            shift = false;
            sceneRef.current?.actors.setInput(null);
        };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        window.addEventListener('blur', blur);
        return () => {
            window.removeEventListener('keydown', down);
            window.removeEventListener('keyup', up);
            window.removeEventListener('blur', blur);
        };
    }, [activate, startMoving]);

    const recentre = () => {
        const scene = sceneRef.current;
        if (!scene) return;
        unfollowed.current = false;
        if (scene.actors.self()) {
            scene.setFollow(true);
            setFollow(true);
            scene.focusActor(SELF_ID);
        }
    };
    const preview = useCallback((patch: LookPatch | null) => {
        setPreviewEquipment(patch?.equipment ?? null);
        const actors = sceneRef.current?.actors;
        if (!actors) return;
        if (patch) actors.previewSelf(patch);
        else actors.setSelf(selfLookRef.current, loungePresence().current.zone);
    }, []);
    useEffect(() => {
        if (previousIdentity.current === readerIdentity) return;
        previousIdentity.current = readerIdentity;
        interactorRef.current?.stop();
        preview(null);
        setObjectPanel(null);
        setHacking(null);
        setMenu(null);
        setSelected(null);
        setPrefixFor(null);
    }, [preview, readerIdentity]);
    /** The server replays the presses and decides; the box shows open once its container is unlocked for everyone. */
    const hackFinished = useCallback(async (challenge: LoungeHackingChallenge, presses: readonly number[]) => {
        try {
            const result = await syncRef.current!.submitHack(challenge.roundId, presses);
            if (result.status === 'unlocked') notify(lt('hack.opened'), {type: 'success', id: 'lounge-hack'});
            else notify(lt('hack.refused'), {type: 'warning', id: 'lounge-hack'});
        } catch (error) {
            notify(loungeFailure(error), {type: 'warning', id: 'lounge-hack'});
        } finally {
            interactorRef.current?.stop();
        }
    }, []);
    const describeTarget = useCallback(
        (participantId: string) => {
            const member = placed.find(row => loungeParticipantId(row) === participantId);
            return member ? memberName(member) : null;
        },
        [placed]
    );
    const runTerminal = useCallback((command: string) => syncRef.current!.terminal(command), []);
    const selectedMember = selected && selected !== SELF_ID ? (members.find(member => member.id === selected) ?? null) : null;
    const hackBox = hacking?.containerId ?? null;
    const hackAnchor = useCallback(() => (hackBox ? (sceneRef.current?.anchorOf(hackBox) ?? null) : null), [hackBox]);
    const closeObjectPanel = useCallback(() => {
        interactorRef.current?.stop();
        setObjectPanel(null);
    }, []);
    // The wardrobe and the rack show the figure from its sharpest drawing: the camera moves in while they are open.
    const lookOpen = objectPanel === 'wardrobe' || objectPanel === 'rack';
    // A phone shows the whole map too small to read: the first time the reader's figure is there, the camera moves one level in.
    const phoneZoomed = useRef(false);
    useEffect(() => {
        if (phone && selfLook && level && level.count > 1 && level.index === 0 && !phoneZoomed.current) {
            phoneZoomed.current = true;
            sceneRef.current?.zoomBy(1);
        }
    }, [phone, selfLook, level]);
    useEffect(() => {
        sceneRef.current?.closeUp(lookOpen);
    }, [lookOpen]);

    /**
     * Art that could not be read, by kind: one notice per kind ("3 people's clothes could not be read"), not a standing list.
     * Nothing is reported while the connection is down, so a network failure never reads as missing art.
     */
    const artProblems = useMemo(() => {
        const problems: {key: string; message: string}[] = [],
            sprites = spritesRef.current;
        if (sceneFailed) problems.push({key: 'scene', message: lt('scene.art.sceneFailed')});
        if (architectureFailed) problems.push({key: 'architecture', message: lt('scene.art.architectureFailed')});
        if (art !== 'loading' && art !== 'ready') problems.push({key: 'art', message: lt('scene.art.' + art)});
        if (sprites) {
            const enemies = showcase.enemies.filter(enemy => {
                const set = showcaseSpriteSet(enemy);
                return !sprites.enemyPreviewSet(set) || sprites.unavailableSet(set);
            }).length;
            if (enemies) problems.push({key: 'enemies', message: lt('art.enemies', {count: enemies})});
            const people = [
                ...members.map(member => ({appearance: member.appearance, equipment: member.equipment})),
                ...(selfLook ? [{appearance: selfLook.appearance, equipment: previewEquipment ?? selfLook.equipment}] : [])
            ];
            const clothes = people.filter(person => sprites.unavailableOutfitParts(person.appearance).length > 0).length;
            // Only the gear a figure shows in hand is drawn, and only art that is published but did not load counts here: gear
            // that has no in-hand picture at all (most tools) or a work that cannot be shown is explained on the person card.
            const gear = new Set(
                people.flatMap(person => {
                    const key = loungeGearSpriteKey(loungeDisplayedGearSelection(person.equipment), publishedGearAssets);
                    return key !== undefined && (sprites.loadFailed('held-character-' + key) || sprites.loadFailed('gear-icon-' + key)) ? [key] : [];
                })
            ).size;
            if (clothes) problems.push({key: 'clothes', message: lt('art.clothes', {count: clothes})});
            if (gear) problems.push({key: 'gear', message: lt('art.gear', {count: gear})});
            const props = new Set(
                loungeWorld()
                    .props.map(prop => prop.slug)
                    .filter(slug => sprites.unavailableSet(slug))
            ).size;
            if (props) problems.push({key: 'props', message: lt('art.props', {count: props})});
            if (
                (['food', 'drink'] as const).some(resource => {
                    const set = sprites.resourceSet(resource);
                    return !set || sprites.unavailableSet(set);
                })
            )
                problems.push({key: 'resources', message: lt('art.resources')});
        }
        return problems;
    }, [language, art, artRevision, architectureFailed, sceneFailed, showcase.enemies, members, selfLook, previewEquipment, publishedGearAssets]);
    const reported = useRef(new Set<string>());
    useEffect(() => {
        if (connection !== 'live') return;
        for (const problem of artProblems) {
            const key = problem.key + '|' + problem.message;
            if (reported.current.has(key)) continue;
            reported.current.add(key);
            notify(problem.message, {type: 'warning', id: 'lounge-art-' + problem.key});
        }
    }, [artProblems, connection]);

    const walkToUse = useCallback(
        (use: PropUse) => {
            const self = sceneRef.current?.actors.self();
            if (!self) return;
            let best: Interactable | null = null,
                bestDistance = Infinity;
            for (const object of live.current.interactables) {
                if (!object.uses.includes(use)) continue;
                const d = reachOf(object, self.u, self.v);
                if (d < bestDistance) {
                    bestDistance = d;
                    best = object;
                }
            }
            if (best) useObject(best, use);
        },
        [useObject]
    );
    const goScan =
        games && connection === 'live' && view.shown
            ? () => {
                  const spot = scanSpot(geometry, loungeWorld().nav, games.scan.round, Math.floor(Math.random() * 8));
                  if (spot) walkTo(spot[0], spot[1]);
              }
            : null;
    const identity = useMemo(() => {
        if (session && !view.optedIn) return {text: lt('status.private'), private: true};
        if (session) return {text: profile.data?.name ?? session.user.name ?? '', private: false};
        const number = view.guestId ? Number(view.guestId.slice('guest:'.length)) : NaN;
        return {text: Number.isInteger(number) && number > 0 ? lt('online.guest', {number}) : lt('status.guestPending'), private: false};
    }, [session, view.optedIn, view.guestId, profile.data?.name]);
    const shownMembers = connection === 'offline' ? [] : members;
    useAssistantPage({
        page: 'lounge',
        summary: async () =>
            '[Open page]\nLounge, ' + lt('status.' + connection) + ', ' + shownMembers.length + ' online, ' + openPosts + ' open posts.\n\n[Request]',
        data: () => ({connection, online: shownMembers.length, openPosts}),
        run: async ({name}) => {
            const line = t('assistant.page.lounge.read');
            if (name !== 'lounge_read') return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, line);
            const open = (posts.data?.pages.flatMap(page => page.items) ?? []).filter(post => post.status === 'open' && post.expires > Date.now());
            return toolDone(
                {
                    connection,
                    online: shownMembers.map(member => member.name),
                    posts: open.map(post => ({
                        level: post.level,
                        region: post.region,
                        mode: post.gameMode,
                        seats: post.current + '/' + post.capacity,
                        description: post.description
                    }))
                },
                line
            );
        }
    });
    const personMember = selectedMember ?? (selected && gone?.id === selected ? gone : null);
    const fullActions = (actorId: string): PersonActions => {
        const base = personActions(actorId);
        return {
            walk: base?.walk ?? (() => say('menu.noFigure')),
            wave: base?.wave ?? null,
            pair: base?.pair ?? null,
            locate: () => sceneRef.current?.focusActor(actorId),
            prefix: isAdministrator(session) ? () => setPrefixFor(actorId) : null
        };
    };
    const personCard = (compact: boolean) =>
        personMember && (
            <PersonCard
                member={personMember}
                gone={!selectedMember}
                gearAssets={publishedGearAssets}
                sprites={spritesRef.current}
                actions={fullActions(personMember.id)}
                compact={compact}
            />
        );
    const openTab = (next: PanelTab) => {
        setTab(next);
        setSelected(null);
        setGone(null);
        if (phone) setPhoneView(next);
        else setPanelOpen(true);
    };
    const tabBody = (which: PanelTab) =>
        which === 'online' ? (
            <Roster
                members={shownMembers}
                ownId={ownId}
                connection={connection}
                selected={selected}
                onPick={id => pickPerson(id === ownId ? SELF_ID : id, true)}
            />
        ) : which === 'posts' ? (
            <PostsTab
                canGo={!!selfLook}
                onGoBoard={() => {
                    if (phone) setPhoneView('scene');
                    walkToUse('board');
                }}
            />
        ) : (
            <MeTab
                session={session}
                profile={profile.data}
                profileError={profile.error}
                canWalk={!!selfLook}
                onWardrobe={() => {
                    if (phone) setPhoneView('scene');
                    walkToUse('wardrobe');
                }}
                onRack={() => {
                    if (phone) setPhoneView('scene');
                    walkToUse('rack');
                }}
            />
        );
    const actorOf = useCallback((participantId: string) => {
        if (participantId === live.current.selfParticipant) return SELF_ID;
        for (const actor of sceneRef.current?.actors.actors.values() ?? []) if (actor.participantId === participantId) return actor.id;
        return null;
    }, []);
    const nameOf = useCallback((participantId: string) => describeTarget(participantId) ?? lt('terminal.someone'), [describeTarget]);
    const sceneOf = useCallback(() => sceneRef.current, []);

    return (
        <div className="relative flex h-full min-h-0 max-md:flex-col">
            {phone && (
                <PhoneSwitch
                    connection={connection}
                    view={phoneView}
                    online={shownMembers.length}
                    posts={openPosts}
                    onView={next => {
                        setPhoneView(next);
                        if (next !== 'scene') {
                            setTab(next);
                            setSelected(null);
                        }
                    }}
                />
            )}
            <div ref={stageRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-stage-3d">
                <div className="relative min-h-0 flex-1">
                    <div
                        ref={hostRef}
                        tabIndex={0}
                        role="application"
                        aria-label={lt('scene.label')}
                        onFocus={() => sceneRef.current?.setFocused(true)}
                        onBlur={() => sceneRef.current?.setFocused(false)}
                        className="absolute inset-0 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                    />
                    <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-2">
                        <ZoomTools
                            zoom={level}
                            follow={follow}
                            canFollow={!!selfLook}
                            preparing={preparing}
                            reduced={reduced}
                            phone={phone}
                            onZoom={step => sceneRef.current?.zoomBy(step)}
                            onFit={() => sceneRef.current?.fit()}
                            onFollow={recentre}
                        />
                        <ScanReadout scan={games?.scan ?? null} onGo={goScan} />
                    </div>
                    <PersonBubbles
                        scene={sceneOf}
                        pairs={games?.pairs ?? []}
                        selfParticipant={selfParticipant}
                        actorOf={actorOf}
                        nameOf={nameOf}
                        carried={carried?.resource ?? null}
                        serverNow={() => loungePresence().serverNow()}
                        card={phone && personMember ? {actorId: personMember.id, node: personCard(true), onClose: () => setSelected(null)} : null}
                        onAccept={(pair: LoungePairState) => acceptPair(pair.id, pair.proposerId, pair.actionId)}
                        onReject={pair => void sendInteraction({kind: 'pair-reject', pairId: pair.id})}
                        onCancel={pair => void sendInteraction({kind: 'pair-cancel', pairId: pair.id})}
                    />
                    {hacking && (
                        <HackingOverlay
                            key={hacking.challenge.roundId}
                            pattern={hacking.challenge}
                            anchor={hackAnchor}
                            onFinished={presses => void hackFinished(hacking.challenge, presses)}
                            onCancel={() => interactorRef.current?.stop()}
                        />
                    )}
                    {phone && phoneView !== 'scene' && (
                        <div className="absolute inset-0 z-10 overflow-y-auto overscroll-contain bg-panel p-4">{tabBody(phoneView)}</div>
                    )}
                </div>
                {!phone && <KeyHints />}
            </div>
            {!phone &&
                (panelOpen ? (
                    <aside
                        id="lounge-panel"
                        aria-label={lt('panel.label')}
                        className="flex w-inspector min-h-0 shrink-0 flex-col border-l border-line bg-panel"
                    >
                        <PanelStatus
                            connection={connection}
                            identity={identity}
                            onMe={() => openTab('me')}
                            className="h-control shrink-0 border-b border-line px-3"
                        />
                        <PanelTabs
                            tab={tab}
                            onTab={openTab}
                            online={shownMembers.length}
                            posts={openPosts}
                            person={!!personMember}
                            onBack={() => {
                                setSelected(null);
                                setGone(null);
                            }}
                            onCollapse={() => setPanelOpen(false)}
                        />
                        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">{personMember ? personCard(false) : tabBody(tab)}</div>
                    </aside>
                ) : (
                    <PanelStrip connection={connection} online={shownMembers.length} posts={openPosts} onOpen={openTab} />
                ))}
            <div data-lounge-object-ui="">
                <LookDialog
                    key={'look:' + readerIdentity}
                    panel={objectPanel === 'wardrobe' || objectPanel === 'rack' ? objectPanel : null}
                    onClose={closeObjectPanel}
                    profile={profile.data}
                    signedIn={signedIn}
                    preview={preview}
                    portrait={portrait}
                    sprites={spritesRef.current}
                    spriteStatus={art}
                />
                <BoardDialog key={'board:' + readerIdentity} open={objectPanel === 'board'} onClose={closeObjectPanel} session={session} />
                <ShowcaseDialog open={objectPanel === 'showcase'} onClose={closeObjectPanel} sprites={spritesRef.current} />
                {/* Closing the terminal stands the figure up from it. */}
                <TerminalDialog
                    key={'terminal:' + readerIdentity}
                    open={objectPanel === 'terminal'}
                    onClose={() => interactorRef.current?.stop()}
                    run={runTerminal}
                    describeTarget={describeTarget}
                />
            </div>
            <LoungeMenu menu={menu} onClose={() => setMenu(null)} />
            {isAdministrator(session) && (
                <PrefixDialog key={'prefix:' + readerIdentity} memberId={prefixFor} operatorId={accountId} onClose={() => setPrefixFor(null)} />
            )}
        </div>
    );
}

/** Phones: one row at the top swaps the view in place (scene, online, find people, me), with the connection lamp first. */
function PhoneSwitch({
    connection,
    view,
    online,
    posts,
    onView
}: {
    connection: Connection;
    view: 'scene' | PanelTab;
    online: number;
    posts: number;
    onView: (view: 'scene' | PanelTab) => void;
}) {
    const tone = connection === 'live' ? 'ok' : connection === 'reconnecting' ? 'warn' : connection === 'offline' ? 'danger' : 'neutral';
    return (
        <div className="flex h-touch shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
            <span title={lt('status.' + connection)}>
                <Lamp tone={tone} />
                <span className="sr-only">{lt('status.' + connection)}</span>
            </span>
            <ToggleGroup
                variant="segmented"
                className="min-w-0 flex-1 *:min-w-0 *:flex-1 *:px-1"
                aria-label={lt('panel.label')}
                value={[view]}
                onValueChange={values => {
                    const next = values[0];
                    if (next === 'scene' || next === 'online' || next === 'posts' || next === 'me') onView(next);
                }}
            >
                <ToggleGroupItem value="scene">{lt('phone.scene')}</ToggleGroupItem>
                <ToggleGroupItem value="online">
                    {lt('tab.online')} <span className="font-mono text-fg-3">{online}</span>
                </ToggleGroupItem>
                <ToggleGroupItem value="posts">
                    {lt('tab.board')} <span className="font-mono text-fg-3">{posts}</span>
                </ToggleGroupItem>
                <ToggleGroupItem value="me">{lt('tab.me')}</ToggleGroupItem>
            </ToggleGroup>
        </div>
    );
}
