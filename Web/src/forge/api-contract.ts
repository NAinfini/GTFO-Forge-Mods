import {z} from 'zod';
import {assertForgeJson, isRecord} from './json.ts';
import {packIdPattern, contentPackVersionPattern} from './content-identity.ts';
import {formatVersion} from './forge-version.ts';
import {assetAssemblyPath} from './asset-assembly.ts';

const API_PREFIX = '/api/v1' as const;
/**
 * Every refusal of `schema` is the one stable code `code`, thrown as Error(code) like the server's other refusals: zod reports
 * issues, the API answers with a code. A coded schema inside keeps its own code and throws where zod reaches it, so a schema whose
 * input can break two codes reads them in stages (`.transform`/`.pipe`) in the order that decides which code wins.
 */
function coded<T extends z.ZodType>(code: string, schema: T) {
    return z.any().transform((value): z.output<T> => {
        const result = schema.safeParse(value);
        if (!result.success) throw Error(code);
        return result.data;
    });
}
/** A value that is not plain JSON is refused with the JSON checker's own error before any field is read. */
const forgeJson = (path: string) => z.unknown().refine(value => (assertForgeJson(value, path), true));
const count = z.int().min(0);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const strings = z.array(z.string());
const integers = z.array(z.int());
const unique = <T>(items: readonly T[], key: (item: T) => unknown) => new Set(items.map(key)).size === items.length;
const audioCategorySchema = z.object({id: z.string(), zh: z.string(), en: z.string(), count, bytes: count});
export type AudioCategory = z.infer<typeof audioCategorySchema>;
/** id identifies the logical clip; bytes describe its shared contentHash-addressed Ogg file. */
const audioClipSchema = z.object({
    id: sha256,
    contentHash: sha256,
    name: z.string(),
    category: z.string(),
    duration: z.number().min(0),
    bytes: count,
    channels: z.int().min(1),
    eventIds: integers,
    dialogueIds: integers
});
export type AudioClip = z.infer<typeof audioClipSchema>;
/** Which id space an audio parameter stores. A sound and a stop name a Wwise event id, a dialogue
 *  and a voice line name a PlayerDialog id. The catalogue itself is AudioCatalog below. */
export type GraphAudioPurpose = 'sound' | 'dialogue' | 'voice' | 'stop';
// 发布的音频目录带着作者选声音需要的事实：是否循环、哪个事件停止它、游戏是否把它放进世界。发布时
// 确认不了的字段就不写：没有 previewIds 就没有可试听的，没有 positioning 就是位置未知。
// The published audio catalogue; a field the publication could not establish is absent, never reported as a value.
const audioReferenceSchema = z.object({
    id: z.int(),
    name: z.string(),
    category: z.string(),
    clipIds: strings,
    previewIds: strings.optional(),
    modes: strings.optional(),
    alternatives: z.array(integers).optional(),
    loop: z.boolean().optional(),
    stopEvent: z.int().optional(),
    positioning: z.enum(['2d', '3d']).optional()
});
export type AudioReference = z.infer<typeof audioReferenceSchema>;
const audioGroupSchema = z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(['event', 'dialogue', 'recording']),
    category: z.string(),
    referenceIds: integers,
    eventIds: integers.optional(),
    clipIds: strings.optional(),
    previewIds: strings.optional(),
    partIds: strings.optional(),
    ordered: z.boolean().optional(),
    /** A published label is a list of parts the page turns into words; each version of an entry has at most one. */
    variantLabels: z.record(sha256, strings).optional()
});
export type AudioGroup = z.infer<typeof audioGroupSchema>;
/** Where the audio tool publishes the whole-file SHA-256 of every shared Ogg, keyed by contentHash. Only the server and the
 *  asset checks read it (the data/audio collection index pins it); no page loads it. */
export const audioFileHashesPath = 'data/audio/file-hashes.json';
export const audioFileHashesSchema = coded(
    'AUDIO_CATALOG_INVALID',
    z.object({format: z.literal('forge-audio-file-hashes'), version: z.literal(formatVersion), hashes: z.record(sha256, sha256)})
).transform(value => new Map(Object.entries(value.hashes)));
/** Browser and server consume the same generated catalogue through this boundary. Clips that share a contentHash share one file,
 *  so they must agree on its size and channels. */
export const audioCatalogSchema = forgeJson('audio catalog').pipe(
    coded(
        'AUDIO_CATALOG_INVALID',
        z
            .object({
                format: z.literal('infini-gtfo-audio'),
                version: z.literal(formatVersion),
                categories: z.array(audioCategorySchema),
                clips: z.array(audioClipSchema),
                previews: z.array(audioClipSchema),
                events: z.array(audioReferenceSchema),
                dialogues: z.array(audioReferenceSchema),
                groups: z.array(audioGroupSchema),
                bytes: count
            })
            .refine(catalog => {
                const content = new Map<string, AudioClip>();
                for (const clip of [...catalog.clips, ...catalog.previews]) {
                    const shared = content.get(clip.contentHash);
                    if (shared && (shared.bytes !== clip.bytes || shared.channels !== clip.channels)) return false;
                    content.set(clip.contentHash, clip);
                }
                return true;
            })
    )
);
export type AudioCatalog = z.output<typeof audioCatalogSchema>;
export {assetAssemblyMissing} from './asset-assembly.ts';
/** `GET /api/v1/models/:id/download`: authorizes and counts the download. The GLB is never sent by this call;
 * the saved copy must be the public preview file whose SHA-256 is `sha256`, saved under `filename`. */
export const endpoints = {
    config: `${API_PREFIX}/config`,
    session: `${API_PREFIX}/me`,
    discordStart: `${API_PREFIX}/auth/discord/start`,
    discordCallback: `${API_PREFIX}/auth/discord/callback`,
    steamStart: `${API_PREFIX}/auth/steam/start`,
    steamCallback: `${API_PREFIX}/auth/steam/callback`,
    identities: `${API_PREFIX}/auth/identities`,
    accountName: `${API_PREFIX}/account/name`,
    accountDelete: `${API_PREFIX}/account/delete`,
    accountExport: `${API_PREFIX}/account/export`,
    clientError: `${API_PREFIX}/diagnostics/client-error`,
    logout: `${API_PREFIX}/auth/logout`,
    modelExports: `${API_PREFIX}/model-exports`,
    /** `POST {assets:["<id>@<revision>" | "<sha256>"]}` (1..4096 names, no repeats) -> `application/vnd.forge.asset-stream`: one segment per name in request order,
     * `[name length: u8][name: latin1][byte length: u32 BE][the published file's raw bytes]`. A name the server does not publish gets a segment whose byte
     * length is `assetAssemblyMissing` and no bytes, and the other names are still answered. The whole response is <=96 MiB (413 `ASSET_BATCH_TOO_LARGE` otherwise). */
    assetAssembly: assetAssemblyPath,
    audio: `${API_PREFIX}/audio`,
    models: `${API_PREFIX}/models`,
    community: `${API_PREFIX}/community`,
    passkeys: `${API_PREFIX}/passkeys`,
    communityReports: `${API_PREFIX}/community/reports`,
    /** Problem reports the author confirmed (site_report): see `problemReportSchema`. */
    problemReports: `${API_PREFIX}/community/problem-reports`,
    lounge: `${API_PREFIX}/lounge`,
    loungeProfile: `${API_PREFIX}/lounge/profile`,
    loungePresence: `${API_PREFIX}/lounge/presence`,
    loungeEvents: `${API_PREFIX}/lounge/events`,
    loungeRooms: `${API_PREFIX}/lounge/rooms`,
    loungeTerminal: `${API_PREFIX}/lounge/terminal`,
    loungeHackingStart: `${API_PREFIX}/lounge/hacking/start`,
    loungeHackingSubmit: `${API_PREFIX}/lounge/hacking/submit`,
    loungePresenceMove: `${API_PREFIX}/lounge/presence/move`,
    loungePresenceEnter: `${API_PREFIX}/lounge/presence/enter`,
    loungePresenceHeartbeat: `${API_PREFIX}/lounge/presence/heartbeat`,
    loungePresenceLeave: `${API_PREFIX}/lounge/presence/leave`,
    loungePosts: `${API_PREFIX}/lounge/posts`,
    loungePostsMine: `${API_PREFIX}/lounge/posts/mine`,
    loungeGuestPosts: `${API_PREFIX}/lounge/posts/guest`
} as const;
/** The page whose command set a call uses: the open work's workshop, else the page with commands of its own, else the site's. */
export type CommandScope =
    | 'site'
    | 'map'
    | 'enemy'
    | 'room'
    | 'behavior'
    | 'model'
    | 'equipment'
    | 'library'
    | 'community'
    | 'guide'
    | 'tools'
    | 'audio'
    | 'settings'
    | 'docs'
    | 'install'
    | 'lounge';
/**
 * Lounge HTTP/SSE contract. Presence, events and recruitment listings allow guests;
 * account preferences, own posts and all recruitment mutations require a live,
 * unblocked signed-in session. POST requires canonical Origin and bounded JSON;
 * account writes require X-CSRF-Token, guest presence writes the stream guestToken.
 * GET /lounge/profile -> LoungeProfile; POST LoungeProfileUpdate -> LoungeProfile.
 * GET /lounge/members/:id/prefix -> LoungePrefixResult, administrators/owner only;
 * POST LoungePrefixUpdate -> LoungePrefixResult. Only the write needs a registered passkey and recent verification. Read
 * supplies the target's expectedVersion without revealing its private preferences.
 * GET /lounge/presence -> LoungePresenceSnapshot; GET /lounge/events opens SSE:
 * ready=LoungeStreamReady, presence=LoungePresenceSnapshot, heartbeat={at:number},
 * lounge={revision:number} invalidates recruitment data for a fresh GET.
 * POST /lounge/presence/enter takes LoungePresenceEnter -> LoungePresenceLease;
 * /heartbeat takes LoungePresenceHeartbeat -> LoungePresenceHeartbeatResult;
 * /leave takes LoungePresenceLeave -> {ok:true}. Even a private reader renews its
 * stream with an increasing sequence every 10s. Public presence additionally needs
 * the persisted opt-in and an explicit enter; stream creation never opts a user in.
 * Anonymous ready frames include guestNumber, participantId ('guest:'+guestNumber)
 * and an owner-only guestToken together, only on the originating connection. Match
 * participantId against loungeParticipantId(member) and pair invitation targetId;
 * never guess self from snapshot order. Account ready frames omit all three fields.
 * Guests enter explicitly, have no account/profile identity, and never persist.
 * Guest enter/heartbeat may supply appearance and/or equipment in the same JSON
 * formats as account preferences; omission uses woods/empty equipment on entry and
 * preserves the current selection on renewal. These are unverified display values,
 * including published references: they grant no ownership or publication access and
 * do not trigger account/catalogue/private-document lookups. All guest selections
 * die with the connection. Account presence never accepts these overrides and keeps
 * its existing durable profile and asset/ownership validation. Guest enter/heartbeat
 * JSON is bounded by loungeLimits.profileBytes; account presence writes and every
 * leave retain their 1 KiB limit.
 * Logged-in private readers stay invisible; they never fall back to guest presence.
 * guideLevel is an optional format-checked code, only in terminal; null clears it,
 * leaving terminal clears it, and neither accounts nor guests retain guide history.
 * Clients close SSE and send leave on visibilitychange/pagehide. Each return opens
 * a new stream; closed/expired streams cannot be revived by delayed requests. Lost
 * leave messages fall back to the 30s lease expiry; SSE keepalives do not renew it.
 * Presence enter/heartbeat may carry a normalized zone-local position or null to clear it,
 * and one whitelisted bodyAction or null. Omission preserves same-zone state; changing
 * zone clears old coordinates. Heartbeat interaction accepts only preset emotes or
 * pair proposal/accept/reject/cancel commands; no chat, mood, score or scan claims.
 * Pair commands use loungeParticipantId, require live same-zone actors, expire, and
 * an accepted pair receives one server-selected startsAt. Pending invitations do
 * not freeze ordinary body actions; acceptance replaces them with one pair action.
 * bodyAction:null only clears ordinary actions; use pair-cancel to end a pair.
 * Only the account's winning presence lease may send body or interaction updates.
 * A heartbeat must not combine interaction with zone or bodyAction; move first,
 * then send the interaction on the next increasing sequence. Public snapshots carry
 * games; SSE games carries the same state and interaction carries short-lived events.
 * Drop scan progress and participants are server-derived from the circle and leases.
 * Only account members carry badges, derived afresh from current public map/weapon
 * publication records; guests have no badges and never trigger account lookups.
 * Hacking verification is the lease-bound room protocol described below; local
 * animation alone never grants access to a locked container.
 * GET /lounge/posts?before=:id&region=:region -> LoungePostsResponse (region narrows the list to one of
 * loungeRegions; an unknown one is LOUNGE_REGION_INVALID); /posts/mine -> LoungePost|null.
 * GET /lounge/rooms -> LoungeRoomsSnapshot. SSE starts with rooms, then one room
 * delta per changed room. Deltas carry fromRevision/revision, member upserts and
 * removals; occupancy/container/carry/marker arrays replace that room's values.
 * A revision gap requires a new rooms snapshot; backpressure may require reconnect.
 * POST /lounge/presence/move takes LoungePresenceMove -> heartbeat result, using the
 * same winning lease/capability and increasing sequence. Complete position/heading/
 * walking is required, zone is forbidden, accepted motion is at most 5 Hz. This
 * request has a dedicated movement allowance, separate from lease heartbeats.
 * Clients report heading/start/stop changes and at most 5 Hz while walking.
 * Coalesce changes within 200 ms, keeping the latest pose (including a final stop);
 * do not send redundant stationary poses. Idle lease heartbeats remain necessary.
 * Heading is radians in [0,2π), 0 faces +v. Enter/heartbeat optionally carry paired
 * heading/walking; position-only input defaults to heading 0, walking false. Server
 * floor checks reject void, cut corners and sealed space. This is bounded reported
 * movement, not a speed, swept collision or pathfinding simulation.
 * Heartbeat roomCommand cannot be combined with zone, position, motion, bodyAction
 * or interaction. Claims reserve one server-known seat/bed/terminal, first accepted
 * arrival wins; explicit release, leaving its reach, zone/lease change or disconnect
 * releases it. Guests may claim and use unlocked food/drink resources. One item can
 * be carried; consume requires a kitchen point. Stocks/refills are server-owned.
 * Locked containers refuse pickup until a winning lease completes its server
 * challenge at that container. The resulting unlock is shared by everyone in reach
 * for five minutes from successful submission, then relocks on the existing refresh.
 * relockAt is that server deadline only for a temporarily unlocked container; initially
 * open and currently locked containers use null. Refills neither relock nor extend it.
 * Process restart/clear restores the initial lock.
 * No browser success flag is accepted.
 * POST /lounge/hacking/start takes LoungeHackingStartRequest -> LoungeHackingStartResult;
 * /submit takes LoungeHackingSubmitRequest -> LoungeHackingSubmitResult. Both use
 * the existing stream/lease identity and increasing sequence. Challenges are private
 * response data, never room/SSE broadcast data. Submit sends only strictly increasing
 * keyTimes in milliseconds relative to startedAt; the server rejects future times
 * and replays the seed-derived window sequence and pause rules. A valid incomplete
 * attempt returns failed; only a completed replay unlocks the shared container. Challenge ownership
 * and submission are winning-lease-bound; the unlocked state is not personal. Moving
 * away, lease replacement, disconnect or round expiry invalidates the challenge.
 * POST /lounge/terminal takes LoungeTerminalRequest -> LoungeTerminalResult. It
 * requires a live winning lease at its owned terminal point. HELP, LIST USERS,
 * LIST GAMES [BEFORE <cursor>], LIST RESOURCES and QUERY <target> read current public
 * state only; game lists include next. PING <target> creates a short-lived marker
 * for any public participant, including guests. Unqualified duplicate
 * names are refused as ambiguous. Every target is re-resolved against live authority.
 * POST /lounge/posts takes LoungePostInput -> LoungePost (201). POST /posts/:id/update
 * takes LoungePostUpdate -> LoungePost; /renew takes LoungePostMutation -> LoungePost;
 * /close takes LoungePostMutation -> {ok:true}; /withdraw takes LoungePostWithdrawal
 * -> {ok:true}, using the existing projects.moderate staff-write/passkey permission.
 * Posts are separate from presence: creation/renewal grants 10min, full or closed
 * posts leave the listing immediately, and neither visibility nor opt-out renews or
 * closes a post. One open post per account; each new post has a new report target ID.
 * gameMode is explicit: vanilla has no mods field; modded requires at least one
 * exact-version package. Untagged pre-release payloads are invalid, never inferred.
 * Signed-out guests post through POST /lounge/posts/guest, which takes a
 * LoungeGuestPostRequest (the hacking/terminal identity streamId, leaseId, increasing
 * sequence and guestToken, plus one of create/update/renew/close/mine) ->
 * LoungeGuestPostResult. The post is the same LoungePost, signed by
 * {kind:'guest',guestNumber} (shown as "visitor N"), and runs the same content checks
 * (readLoungePostInput), 10min lifetime, statuses, optimistic expectedUpdated and
 * listing/terminal visibility as an account post. Guest posts live in process memory
 * only: no account row, nothing is persisted, and a server restart drops them. One
 * open post per guest identity; only that same live stream (guest number) may
 * update/renew/close it, and signed-in callers are refused with LOUNGE_POST_GUEST_ONLY.
 * Guest creation is limited separately and more strictly (loungeGuestPostRules): at
 * most 2 creates per guest identity and 4 per anonymized network per 10 minutes,
 * refused with LOUNGE_POST_LIMIT. A post whose guest left keeps its listing until it
 * expires or is withdrawn. Staff /withdraw and POST /community/reports work on guest
 * posts exactly as on account posts; their report resource carries no account.
 * Report with LoungeReportRequest at POST /community/reports -> {id,state:'open'} (201).
 * Errors retain ApiErrorBody. Invalid input is 400; stale version/lease/post is 409;
 * authentication, staff/passkey, CSRF and quota errors reuse the site's existing codes.
 */
export const loungeZones = ['drop', 'lounge', 'mapping', 'armory', 'containment', 'terminal', 'storage', 'broadcast', 'community'] as const;
export type LoungeZone = (typeof loungeZones)[number];
export const loungeEquipmentSlots = ['main', 'special', 'tool', 'melee'] as const;
export type LoungeEquipmentSlot = (typeof loungeEquipmentSlots)[number];
/** The wearable vanity slots of the vanilla ClothesType (Helmet, Torso, Legs, Backpack); Palette and Face are not offered. */
export const loungeVanitySlots = ['helmet', 'torso', 'legs', 'backpack'] as const;
export type LoungeVanitySlot = (typeof loungeVanitySlots)[number];
/**
 * The vanilla VanityItemsTemplate rows per slot as [persistentID, name], exactly the wearable rows of
 * catalog/native/native-schema.json names.VanityItemsTemplate (slot from the row name: Headgear, Torso, Legs, Backpack);
 * lounge-appearance.test.ts keeps the two equal. Nothing outside this table is a lounge outfit part.
 */
const loungeVanityTemplates: Readonly<Record<LoungeVanitySlot, readonly (readonly [number, string])[]>> = Object.freeze({
    helmet: [
        [5, 'Headgear001'],
        [18, 'Headgear005Bishop'],
        [19, 'Headgear004Dauda'],
        [20, 'Headgear002Hackett'],
        [21, 'Headgear003Woods'],
        [33, 'Headgear007'],
        [34, 'Headgear008'],
        [35, 'Headgear009'],
        [42, 'Headgear002HackettB'],
        [45, 'Headgear002HackettOriginal'],
        [46, 'Headgear003WoodsOriginal'],
        [47, 'Headgear004DaudaOriginal'],
        [48, 'Headgear005BishopOriginal'],
        [60, 'Headgear011'],
        [65, 'Headgear012'],
        [66, 'Headgear010'],
        [72, 'Headgear006'],
        [79, 'Headgear013Lab'],
        [83, 'Headgear014Garden'],
        [84, 'Headgear015Construction'],
        [85, 'Headgear016Security'],
        [108, 'Headgear016SecurityHalloween'],
        [110, 'Headgear011Black'],
        [111, 'Headgear013LabB'],
        [112, 'Headgear014GardenB'],
        [113, 'Headgear015ConstructionB'],
        [118, 'Headgear016SecurityB'],
        [119, 'Headgear015ConstructionSantonian'],
        [123, 'Headgear012B'],
        [125, 'Headgear022'],
        [134, 'Headgear011Split'],
        [135, 'Headgear012C'],
        [136, 'Headgear022B'],
        [137, 'Headgear022C'],
        [140, 'Headgear014GardenC'],
        [141, 'Headgear013LabC'],
        [142, 'Headgear012D'],
        [149, 'Headgear017'],
        [150, 'Headgear018'],
        [151, 'Headgear019'],
        [152, 'Headgear020'],
        [153, 'Headgear021'],
        [154, 'Headgear017B'],
        [155, 'Headgear018B'],
        [157, 'Headgear020B'],
        [158, 'Headgear021B']
    ],
    torso: [
        [2, 'Torso001'],
        [9, 'Torso002Hackett'],
        [12, 'Torso004Dauda'],
        [17, 'Torso003Woods'],
        [24, 'Torso005Bishop'],
        [40, 'Torso001b'],
        [41, 'Torso001c'],
        [67, 'Torso006'],
        [69, 'Torso007Security'],
        [73, 'Torso008Construction'],
        [77, 'Torso009Lab'],
        [87, 'Torso010Garden'],
        [100, 'Torso011Garden'],
        [103, 'Torso012Gamescom'],
        [115, 'Torso007SecurityB'],
        [130, 'Torso003WoodsB'],
        [131, 'Torso005BishopB']
    ],
    legs: [
        [4, 'Legs001'],
        [10, 'Legs002Hackett'],
        [13, 'Legs004Dauda'],
        [16, 'Legs003Woods'],
        [23, 'Legs005Bishop'],
        [43, 'Legs005BishopB'],
        [49, 'Legs003WoodsB'],
        [68, 'Legs007Security'],
        [71, 'Legs006'],
        [75, 'Legs008Construction'],
        [78, 'Legs009Lab'],
        [86, 'Legs010Garden'],
        [101, 'Legs011Garden'],
        [102, 'Legs012Gamescom'],
        [114, 'Legs007SecurityB'],
        [132, 'Legs003WoodsC'],
        [143, 'Legs005BishopC']
    ],
    backpack: [
        [3, 'Backpack001'],
        [11, 'Backpack002Hackett'],
        [14, 'Backpack004Dauda'],
        [15, 'Backpack003Woods'],
        [22, 'Backpack005Bishop'],
        [36, 'Backpack007'],
        [37, 'Backpack008'],
        [38, 'Backpack009'],
        [70, 'Backpack013Security'],
        [74, 'Backpack010'],
        [76, 'Backpack011Lab'],
        [80, 'Backpack014Security'],
        [81, 'Backpack015Construction'],
        [82, 'Backpack012Garden'],
        [105, 'Backpack016Gamescom'],
        [116, 'Backpack013SecurityB'],
        [121, 'Backpack014SecurityB'],
        [122, 'Backpack015ConstructionSantonian'],
        [138, 'Backpack012GardenB'],
        [139, 'Backpack011LabB']
    ]
});
const loungeOriginalPrisoners = ['woods', 'dauda', 'hackett', 'bishop'] as const;
/** Every selectable layer ID. Original outfit cut-outs are ordinary items alongside the 100 VanityItemsTemplate rows. */
const loungeVanityItems = Object.freeze(
    Object.fromEntries(
        loungeVanitySlots.map(slot => [
            slot,
            Object.freeze([
                ...loungeOriginalPrisoners.map(who => [`original-${who}-${slot}`, `${who}-${slot}`] as const),
                ...loungeVanityTemplates[slot].map(([id, name]) => [`vanity-${id}`, name] as const)
            ])
        ])
    )
) as Readonly<Record<LoungeVanitySlot, readonly (readonly [string, string])[]>>;
/**
 * A figure's look on the shared lounge character. Every slot names one independently rendered wardrobe layer.
 * Only the declared colour groups may be overridden; an absent override preserves the item's original colour.
 */
export const loungeColorGroups = ['jacket', 'trousers', 'jacket_panels', 'gloves_boots', 'backpack', 'trousers_panels', 'mask_a', 'mask_b'] as const;
export type LoungeColorGroup = (typeof loungeColorGroups)[number];
export type LoungeColors = Partial<Record<LoungeColorGroup, string>>;
/** Definitions are owned by the server room catalogue, never supplied by a command. A lean spot is floor in front of a wall or
 * the side of a piece of furniture: whoever claims it stands on it with their back or shoulder to that surface, facing `heading`. */
export const loungeRoomPointKinds = ['seat', 'bed', 'terminal', 'kitchen', 'lean'] as const;
export type LoungeTerminalCommand =
    | {kind: 'help'}
    | {kind: 'list'; target: 'users' | 'resources'}
    | {kind: 'list'; target: 'games'; before?: string}
    | {kind: 'query' | 'ping'; target: string};
/** Existing presence refresh drives resource deadlines and marker expiry; no extra timer. */
export const loungeRoomRules = Object.freeze({
    moveMinIntervalMs: 200,
    interactionDistanceMeters: 0.8,
    refillMs: 60000,
    relockMs: 300000,
    containerCapacity: 3,
    markerMs: 5000,
    terminalCommandLength: 160
});
/** The cursor starts at cell 0 moving forward, bounces at 0/19, advances every
 * 25ms and resets on every stage entry/retry. Start returns only seed + initial windows.
 * Integer random upper bounds and window ends are exclusive: start is selected
 * from [0,cells-width), hence start+width=end<=19. Stage two/three misses pause
 * 800ms, fall back one stage and redraw only that target stage using the next draw.
 * First-stage misses pause 500ms and retry without drawing. Hits do not draw.
 * Draw indices are zero-based: 0/1/2 create the initial stages, then each rollback
 * consumes exactly one successive value from the same round seed. Seed 0 is valid.
 * Cursor: ticks=floor(stageElapsedMs/stepMs), phase=ticks%38,
 * cell=phase<=19?phase:38-phase. Successful completion includes a final 1000ms pause. */
export const loungeHackingRules = Object.freeze({
    cells: 20,
    stepMs: 25,
    widths: Object.freeze([9, 6, 3] as const),
    stagePauseMs: 800,
    firstMissPauseMs: 500,
    completionPauseMs: 1000,
    durationMs: 60000,
    maxPresses: 256
});
export type LoungeHackingStage = 0 | 1 | 2;
/** Shared client/server seed expansion. Draw 0 is the first LCG value after seed:
 * state=(Math.imul(state,1664525)+1013904223)>>>0. Affine squaring jumps directly
 * to drawIndex+1 without shared random state or an unbounded linear-time loop.
 * The stage chooses only the width; it never changes which seed value is consumed. */
export function drawLoungeHackingWindow(seed: number, drawIndex: number, stage: LoungeHackingStage): LoungeHackingWindow {
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('Lounge hacking seed must be a uint32.');
    if (!Number.isSafeInteger(drawIndex) || drawIndex < 0) throw new RangeError('Lounge hacking draw index must be a nonnegative safe integer.');
    if (!Number.isSafeInteger(stage) || stage < 0 || stage > 2) throw new RangeError('Lounge hacking stage must be 0, 1 or 2.');
    let state = seed,
        multiplier = 1664525,
        increment = 1013904223,
        remaining = drawIndex + 1;
    while (remaining > 0) {
        if (remaining % 2 === 1) state = (Math.imul(multiplier, state) + increment) >>> 0;
        increment = (Math.imul(multiplier, increment) + increment) >>> 0;
        multiplier = Math.imul(multiplier, multiplier) >>> 0;
        remaining = Math.floor(remaining / 2);
    }
    const width = loungeHackingRules.widths[stage],
        start = Math.floor((state / 0x100000000) * (loungeHackingRules.cells - width));
    return {start, end: start + width};
}
/** The server chooses the seed; this shared function only expands the first three draws. */
export function createLoungeHackingPattern(seed: number): LoungeHackingPattern {
    return {seed, windows: [drawLoungeHackingWindow(seed, 0, 0), drawLoungeHackingWindow(seed, 1, 1), drawLoungeHackingWindow(seed, 2, 2)]};
}
export const loungeBodyActions = ['stand', 'walk', 'sit', 'sleep', 'eat', 'drink', 'type', 'lean', 'idle'] as const;
export const loungeEmotes = ['wave', 'thumbs-up', 'cheer', 'shrug', 'laughing', 'clapping', 'talking', 'dancing'] as const;
export const loungePairActions = ['high-five', 'fist-bump'] as const;
/** These mean a currently available public work, not an independently tracked lifetime achievement. */
export const loungeBadges = ['map-publisher', 'weapon-publisher'] as const;
export type LoungeBodyActionId = (typeof loungeBodyActions)[number];
/** What claiming each kind of point does to the body; a kitchen is not claimed (eating and drinking are consumed there). */
export const loungePointBodyActions = Object.freeze({seat: 'sit', bed: 'sleep', terminal: 'type', lean: 'lean'} as const);
/** Body actions only a room command starts: claiming a seat, bed, terminal or lean spot, or eating and drinking at a kitchen. */
export const loungeCommandBodyActions: readonly LoungeBodyActionId[] = [...Object.values(loungePointBodyActions), 'eat', 'drink'];
export type LoungeEmoteId = (typeof loungeEmotes)[number];
export type LoungePairActionId = (typeof loungePairActions)[number];
export type LoungeBadge = (typeof loungeBadges)[number];
/** Public account IDs are namespaced only for game participation; guest IDs are already namespaced. */
export const loungeParticipantId = (member: Pick<LoungePresenceMember, 'kind' | 'id'>): string => (member.kind === 'guest' ? member.id : 'member:' + member.id);
/** Positions are [0,1] coordinates within each zone, no asset-pixel assumptions. All timers are server time;
 * there are no moods, scores or rewards. The scan circle moves every round (loungeScanSpot); rendering and the
 * server use that same spot. */
export const loungeGameRules = Object.freeze({
    bodyActionMs: Object.freeze({stand: 10000, walk: 10000, sit: 30000, sleep: 30000, eat: 4000, drink: 4000, type: 10000, lean: 30000, idle: 10000}),
    pairOfferMs: 15000,
    pairStartDelayMs: 1000,
    pairDurationMs: 4000,
    eventLifetimeMs: 5000,
    emoteCooldownMs: 1500,
    scanSoloMs: 20000,
    scanDecayMs: 10000,
    scanResetMs: 4000,
    positionBounds: Object.freeze({min: 0, max: 1}),
    /** The scan circle's radius in metres, the same in every room. */
    scanRadiusMeters: 1,
    /** Every place the scan circle can appear, as [0,1] coordinates within a room. The list is derived from the lounge
     * geometry (whole circle on open, reachable floor, clear of walls, glass, the drop pit, doorways, furniture and the
     * room names; up to three spots per room, a diameter apart) and a layout check keeps it equal to that derivation. */
    scanSpots: Object.freeze([
        {zone: 'drop', x: 0.8462, y: 0.8077},
        {zone: 'drop', x: 0.8269, y: 0.1731},
        {zone: 'drop', x: 0.2308, y: 0.8846},
        {zone: 'lounge', x: 0.3061, y: 0.5221},
        {zone: 'lounge', x: 0.5357, y: 0.2157},
        {zone: 'lounge', x: 0.1786, y: 0.2157},
        {zone: 'mapping', x: 0.25, y: 0.75},
        {zone: 'armory', x: 0.5625, y: 0.4063},
        {zone: 'armory', x: 0.8438, y: 0.5625},
        {zone: 'armory', x: 0.2813, y: 0.5},
        {zone: 'containment', x: 0.6111, y: 0.5625},
        {zone: 'containment', x: 0.3889, y: 0.7813},
        {zone: 'containment', x: 0.8056, y: 0.3125},
        {zone: 'terminal', x: 0.5455, y: 0.6},
        {zone: 'storage', x: 0.55, y: 0.4722},
        {zone: 'storage', x: 0.65, y: 0.9167},
        {zone: 'storage', x: 0.65, y: 0.0833},
        {zone: 'broadcast', x: 0.5, y: 0.65},
        {zone: 'community', x: 0.6471, y: 0.5455},
        {zone: 'community', x: 0.2059, y: 0.1364},
        {zone: 'community', x: 0.2059, y: 0.8636}
    ] as {readonly zone: LoungeZone; readonly x: number; readonly y: number}[])
});
/**
 * The scan spot of `round`: a seeded pick every page and the server make alike, so everyone sees one spot. Rooms
 * alternate between two fixed halves of the room list (even and odd positions in loungeZones) round by round, so
 * the next spot is always in another room; the seed picks the spot within the half.
 */
export function loungeScanSpot(round: number) {
    const half = loungeGameRules.scanSpots.filter(spot => loungeZones.indexOf(spot.zone) % 2 === round % 2);
    let h = Math.imul(round, 0x9e3779b1) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    return half[h % half.length];
}
/** Where a group plays, so readers find a nearby server: one fixed list, the same in every language. */
export const loungeRegions = ['north-america', 'south-america', 'europe', 'asia', 'oceania', 'africa', 'middle-east'] as const;
export type LoungeRegion = (typeof loungeRegions)[number];
export const isLoungeGuestAuthor = (author: LoungePostAuthor): author is LoungeGuestAuthor => 'kind' in author && author.kind === 'guest';
/** Guest creation allowance per period: per guest identity and per anonymized network key. */
export const loungeGuestPostRules = Object.freeze({perGuest: 2, perNetwork: 4, periodMs: 600000});
export interface LoungeReportRequest {
    kind: 'lounge';
    targetId: string;
    reason: string;
}
const loungePostPath = (id: string) => `${endpoints.loungePosts}/${encodeURIComponent(id)}`;
export const loungePostUpdatePath = (id: string) => `${loungePostPath(id)}/update`;
export const loungePostRenewPath = (id: string) => `${loungePostPath(id)}/renew`;
export const loungePostClosePath = (id: string) => `${loungePostPath(id)}/close`;
export const loungePostWithdrawPath = (id: string) => `${loungePostPath(id)}/withdraw`;
export const loungePrefixPath = (id: string) => `${endpoints.lounge}/members/${encodeURIComponent(id)}/prefix`;
export const loungeLimits = Object.freeze({
    profileBytes: 8192,
    postBytes: 16384,
    level: 120,
    guideLevel: 16,
    mods: 32,
    roomCode: 20,
    chatUrl: 512,
    description: 120,
    prefix: 24,
    localName: 80,
    postLifetimeMs: 600000
});
const loungeHex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const loungeIdText = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/);
const lower = (value: string) => value.toLowerCase();
const trim = (value: string) => value.trim();
const nfcTrim = (value: string) => value.normalize('NFC').trim();
/** Single-line display text: at least `min` visible characters, at most `max` UTF-16 units, no control or format characters. */
const loungeText = (max: number, min = 1) =>
    z
        .string()
        .max(max)
        .refine(value => value.trim().length >= min && !/[\p{Cc}\p{Cf}]/u.test(value));
// Moderation shares community-input.text's existing multiline reason contract; names remain single-line.
const loungeReason = z
    .string()
    .max(1000)
    .refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value));
const loungeTime = count;
const loungeParticipant = z
    .string()
    .refine(
        value =>
            /^member:[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value) || (/^guest:[1-9][0-9]{0,15}$/.test(value) && Number.isSafeInteger(Number(value.slice(6))))
    );
const loungeParticipantList = z
    .array(loungeParticipant)
    .max(256)
    .refine(ids => unique(ids, id => id));
const loungeRoomId = z.enum(loungeZones);
const loungeObjectId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const loungeHeading = z
    .number()
    .min(0)
    .lt(2 * Math.PI);
const loungeResource = z.enum(['food', 'drink']);
export type LoungeResourceKind = z.infer<typeof loungeResource>;
/** Replaces `position` by the checked point: the rest of the object has been read first, so its own refusal wins. */
const withPosition = <T extends {position?: unknown}>(value: T) => ({...value, position: loungePositionSchema.parse(value.position)});
const vanityPart = (slot: LoungeVanitySlot) => z.enum(loungeVanityItems[slot].map(([id]) => id) as [string, ...string[]]);
const loungeColor = loungeHex.transform(lower).optional();
export const loungeAppearanceSchema = coded(
    'LOUNGE_APPEARANCE_INVALID',
    z.strictObject({
        parts: z.strictObject({helmet: vanityPart('helmet'), torso: vanityPart('torso'), legs: vanityPart('legs'), backpack: vanityPart('backpack')}),
        colors: z
            .strictObject(Object.fromEntries(loungeColorGroups.map(group => [group, loungeColor])) as Record<LoungeColorGroup, typeof loungeColor>)
            .optional()
    })
).transform(({parts, colors}): {parts: typeof parts; colors?: LoungeColors} => ({parts, ...(colors && Object.keys(colors).length ? {colors} : {})}));
/**
 * A figure's look on the shared lounge character. Every slot names one independently rendered wardrobe layer.
 * Only the declared colour groups may be overridden; an absent override preserves the item's original colour.
 */
export type LoungeAppearance = z.output<typeof loungeAppearanceSchema>;
const gearId = z.int().min(1).max(2147483647);
/** Local work is an unverified display summary, never a publication, rights assertion or model URL. */
const loungeEquipmentSelection = z
    .discriminatedUnion('source', [
        z.strictObject({source: z.literal('builtin'), gearId}),
        z.strictObject({source: z.literal('local'), projectId: loungeIdText, name: loungeText(loungeLimits.localName).transform(trim), baseGearId: gearId}),
        z.strictObject({source: z.literal('published'), publicationId: uuid, baseGearId: gearId})
    ])
    .nullable();
export const loungeEquipmentSchema = coded(
    'LOUNGE_EQUIPMENT_INVALID',
    z.strictObject({main: loungeEquipmentSelection, special: loungeEquipmentSelection, tool: loungeEquipmentSelection, melee: loungeEquipmentSelection})
);
export type LoungeEquipment = z.output<typeof loungeEquipmentSchema>;
export type LoungeEquipmentSelection = NonNullable<LoungeEquipment[LoungeEquipmentSlot]>;
export const loungeProfileUpdateSchema = coded(
    'LOUNGE_PROFILE_INVALID',
    z.strictObject({
        presenceVisible: z.boolean(),
        nameColor: loungeHex.transform(lower),
        appearance: z.unknown().optional(),
        equipment: z.unknown().optional(),
        expectedVersion: count
    })
).transform(value => ({...value, appearance: loungeAppearanceSchema.parse(value.appearance), equipment: loungeEquipmentSchema.parse(value.equipment)}));
export type LoungeProfileUpdate = z.output<typeof loungeProfileUpdateSchema>;
export const loungePrefixUpdateSchema = coded(
    'LOUNGE_PREFIX_INVALID',
    z.strictObject({prefix: loungeText(loungeLimits.prefix, 0).transform(trim), reason: loungeText(1000).transform(trim), expectedVersion: count})
);
const loungeMemberShape = {id: loungeIdText, name: loungeText(120, 0), nameColor: loungeHex, prefix: loungeText(loungeLimits.prefix, 0)};
const loungeMemberSchema = z.object(loungeMemberShape);
export type LoungeMember = z.infer<typeof loungeMemberSchema>;
const loungeMemberRecordSchema = coded('INVALID_RESPONSE', loungeMemberSchema);
export const loungePublicProfileSchema = coded('INVALID_RESPONSE', z.looseObject(loungeMemberShape)).transform(
    ({id, name, nameColor, prefix, appearance, equipment}) => ({
        id,
        name,
        nameColor,
        prefix,
        appearance: loungeAppearanceSchema.parse(appearance),
        equipment: loungeEquipmentSchema.parse(equipment)
    })
);
export type LoungePublicProfile = z.output<typeof loungePublicProfileSchema>;
export const loungeProfileSchema = coded('INVALID_RESPONSE', z.looseObject({presenceVisible: z.boolean(), version: count, updated: count})).transform(
    value => ({
        ...loungePublicProfileSchema.parse(value),
        presenceVisible: value.presenceVisible,
        version: value.version,
        updated: value.updated
    })
);
export type LoungeProfile = z.output<typeof loungeProfileSchema>;
export const loungePrefixResultSchema = coded('INVALID_RESPONSE', z.looseObject({version: count, updated: count})).transform(value => ({
    ...loungeMemberRecordSchema.parse(value),
    version: value.version,
    updated: value.updated
}));
export type LoungePrefixResult = z.output<typeof loungePrefixResultSchema>;
/** Same code syntax as the guide source, bounded for display; no catalogue/existence lookup. */
export const loungeGuideLevelSchema = coded(
    'LOUNGE_GUIDE_LEVEL_INVALID',
    z
        .string()
        .max(loungeLimits.guideLevel)
        .regex(/^R\d[A-E](?:\d+|X)$/)
);
const loungeUnit = z.number().min(loungeGameRules.positionBounds.min).max(loungeGameRules.positionBounds.max);
/** One zone-local normalized point. The server derives circle membership from this point;
 * no client-supplied inside/progress/participant or achievement claim is accepted. */
export const loungePositionSchema = coded('LOUNGE_POSITION_INVALID', z.strictObject({x: loungeUnit, y: loungeUnit}));
export type LoungePosition = z.output<typeof loungePositionSchema>;
/** Heading is radians counter-clockwise from above, 0 faces +v; inputs use [0,2π).
 * Heading and walking travel together. x/y remain the sole zone-local position. */
export const loungeMotionSchema = coded('LOUNGE_MOVEMENT_INVALID', z.strictObject({heading: loungeHeading, walking: z.boolean()}));
export type LoungeMotion = z.output<typeof loungeMotionSchema>;
export type LoungeMovement = LoungeMotion & {position: LoungePosition};
/** The stream identity every lease-bound command carries. */
const loungeCommandIdentity = {streamId: uuid, leaseId: uuid, sequence: z.int().min(1), guestToken: uuid.optional()};
export const loungePresenceMoveSchema = coded(
    'LOUNGE_MOVEMENT_INVALID',
    z.strictObject({...loungeCommandIdentity, position: z.unknown().optional(), heading: loungeHeading, walking: z.boolean()})
).transform(withPosition);
export const loungeRoomCommandSchema = coded(
    'LOUNGE_ROOM_COMMAND_INVALID',
    z.discriminatedUnion('kind', [
        z.strictObject({kind: z.enum(['claim', 'consume']), pointId: loungeObjectId}),
        z.strictObject({kind: z.literal('release')}),
        z.strictObject({kind: z.literal('take'), containerId: loungeObjectId, resource: loungeResource})
    ])
);
export type LoungeRoomCommand = z.output<typeof loungeRoomCommandSchema>;
/** Definitions are owned by the server room catalogue, never supplied by a command. */
const loungeRoomPointSchema = coded(
    'INVALID_RESPONSE',
    z.strictObject({id: loungeObjectId, roomId: loungeRoomId, kind: z.enum(loungeRoomPointKinds), position: z.unknown().optional(), heading: loungeHeading})
).transform(withPosition);
export type LoungeRoomPoint = z.output<typeof loungeRoomPointSchema>;
const loungeRoomOccupancySchema = z.strictObject({pointId: loungeObjectId, participantId: loungeParticipant});
const loungeStock = z.int().min(0).max(loungeRoomRules.containerCapacity);
/** relockAt is the server deadline of a temporarily unlocked container only; a locked one has none. */
const loungeResourceContainerSchema = coded(
    'INVALID_RESPONSE',
    z
        .strictObject({
            id: loungeObjectId,
            roomId: loungeRoomId,
            position: z.unknown().optional(),
            locked: z.boolean(),
            stock: z.strictObject({food: loungeStock, drink: loungeStock}),
            refillAt: loungeTime.nullable(),
            relockAt: loungeTime.nullable()
        })
        .refine(container => container.relockAt === null || !container.locked)
).transform(withPosition);
export type LoungeResourceContainer = z.output<typeof loungeResourceContainerSchema>;
const loungeCarriedResourceSchema = z.strictObject({participantId: loungeParticipant, resource: loungeResource, containerId: loungeObjectId});
export type LoungeCarriedResource = z.infer<typeof loungeCarriedResourceSchema>;
const loungePingMarkerSchema = coded(
    'INVALID_RESPONSE',
    z
        .strictObject({
            id: uuid,
            actorId: loungeParticipant,
            targetId: z.union([loungeParticipant, loungeObjectId]),
            roomId: loungeRoomId,
            position: z.unknown().optional(),
            createdAt: loungeTime,
            expiresAt: loungeTime
        })
        .refine(marker => marker.expiresAt > marker.createdAt)
).transform(withPosition);
export type LoungePingMarker = z.output<typeof loungePingMarkerSchema>;
/** The four state arrays of one room; a room delta replaces each of them whole. */
const loungeRoomState = {
    occupancies: z.array(loungeRoomOccupancySchema).max(128),
    containers: z.array(loungeResourceContainerSchema).max(64),
    carried: z.array(loungeCarriedResourceSchema).max(128),
    markers: z.array(loungePingMarkerSchema).max(128)
};
const loungeRoomStateValid = (room: {roomId: LoungeZone} & {[K in keyof typeof loungeRoomState]: z.output<(typeof loungeRoomState)[K]>}) =>
    unique(room.occupancies, item => item.pointId) &&
    unique(room.occupancies, item => item.participantId) &&
    unique(room.containers, item => item.id) &&
    unique(room.carried, item => item.participantId) &&
    unique(room.markers, item => item.id) &&
    room.containers.every(item => item.roomId === room.roomId) &&
    room.markers.every(item => item.roomId === room.roomId);
/** Parse only the lounge terminal grammar. Query targets are inert labels, never SQL,
 * URLs, shell arguments or an instruction to fetch private account information. */
function loungeTerminalGrammar(value: string): LoungeTerminalCommand | undefined {
    const command = value.trim(),
        upper = command.toUpperCase();
    if (upper === 'HELP') return {kind: 'help'};
    const list = /^LIST +(USERS|RESOURCES)$/i.exec(command);
    if (list) return {kind: 'list', target: list[1].toLowerCase() as 'users' | 'resources'};
    const games = /^LIST +GAMES(?: +BEFORE +([0-9a-f-]+))?$/i.exec(command);
    if (games && (!games[1] || uuid.safeParse(games[1].toLowerCase()).success))
        return {kind: 'list', target: 'games', ...(games[1] ? {before: games[1].toLowerCase()} : {})};
    const target = /^(QUERY|PING) +(.+)$/i.exec(command);
    if (target && loungeText(loungeRoomRules.terminalCommandLength).safeParse(target[2]).success)
        return {kind: target[1].toLowerCase() as 'query' | 'ping', target: target[2].trim()};
    return undefined;
}
const loungeTerminalText = loungeText(loungeRoomRules.terminalCommandLength);
export const loungeTerminalCommandSchema = coded(
    'LOUNGE_TERMINAL_COMMAND_INVALID',
    loungeTerminalText.transform(loungeTerminalGrammar).pipe(z.custom<LoungeTerminalCommand>(command => command !== undefined))
);
export const loungeTerminalRequestSchema = coded(
    'LOUNGE_TERMINAL_COMMAND_INVALID',
    z.strictObject({...loungeCommandIdentity, command: loungeTerminalText.refine(value => loungeTerminalGrammar(value) !== undefined).transform(trim)})
);
const loungeHeartbeatShape = {expiresAt: count, sequence: count, leaseId: uuid.optional()};
export const loungePresenceHeartbeatResultSchema = coded('INVALID_RESPONSE', z.strictObject(loungeHeartbeatShape));
export type LoungePresenceHeartbeatResult = z.output<typeof loungePresenceHeartbeatResultSchema>;
export const loungePresenceLeaseSchema = coded('INVALID_RESPONSE', z.strictObject({...loungeHeartbeatShape, leaseId: uuid}));
export type LoungePresenceLease = z.output<typeof loungePresenceLeaseSchema>;
/** Shared client/server pattern check: the windows are exactly the seed's first three draws. */
const loungeHackingPatternSchema = coded(
    'LOUNGE_HACKING_INVALID',
    z
        .strictObject({
            seed: z.int().min(0).max(0xffffffff),
            windows: z.array(z.strictObject({start: z.int(), end: z.int()})).length(3)
        })
        // A range or length refusal does not stop zod's later checks; the draw runs only on a seed and windows that passed them.
        .refine(
            ({seed, windows}) =>
                createLoungeHackingPattern(seed).windows.every(
                    (expected, index) => windows[index].start === expected.start && windows[index].end === expected.end
                ),
            {when: payload => payload.issues.length === 0}
        )
);
export type LoungeHackingWindow = {start: number; end: number};
export type LoungeHackingPattern = {seed: number; windows: [LoungeHackingWindow, LoungeHackingWindow, LoungeHackingWindow]};
const loungeHackingChallengeSchema = coded(
    'INVALID_RESPONSE',
    z
        .strictObject({
            roundId: uuid,
            containerId: loungeObjectId,
            seed: z.unknown().optional(),
            startedAt: loungeTime,
            expiresAt: loungeTime,
            windows: z.unknown().optional()
        })
        .refine(challenge => challenge.expiresAt - challenge.startedAt === loungeHackingRules.durationMs)
).transform(({seed, windows, ...challenge}) => ({...challenge, ...(loungeHackingPatternSchema.parse({seed, windows}) as LoungeHackingPattern)}));
export type LoungeHackingChallenge = z.output<typeof loungeHackingChallengeSchema>;
const loungeHackingResultSchema = z
    .strictObject({
        roundId: uuid,
        containerId: loungeObjectId,
        status: z.enum(['unlocked', 'failed']),
        stage: z.literal([0, 1, 2]),
        completedAt: loungeTime.nullable()
    })
    .refine(result => (result.status === 'failed' ? result.completedAt === null : result.stage === 2 && result.completedAt !== null));
export type LoungeHackingResult = z.infer<typeof loungeHackingResultSchema>;
export const loungeHackingStartRequestSchema = coded('LOUNGE_HACKING_INVALID', z.strictObject({...loungeCommandIdentity, containerId: loungeObjectId}));
export const loungeHackingSubmitRequestSchema = coded(
    'LOUNGE_HACKING_INVALID',
    z.strictObject({
        ...loungeCommandIdentity,
        roundId: uuid,
        keyTimes: z
            .array(z.int().min(0).max(loungeHackingRules.durationMs))
            .max(loungeHackingRules.maxPresses)
            .refine(times => times.every((time, index) => index === 0 || time > times[index - 1]))
    })
);
export const loungeHackingStartResultSchema = coded('INVALID_RESPONSE', z.strictObject({...loungeHeartbeatShape, hacking: loungeHackingChallengeSchema}));
export type LoungeHackingStartResult = z.output<typeof loungeHackingStartResultSchema>;
export const loungeHackingSubmitResultSchema = coded('INVALID_RESPONSE', z.strictObject({...loungeHeartbeatShape, hacking: loungeHackingResultSchema}));
export type LoungeHackingSubmitResult = z.output<typeof loungeHackingSubmitResultSchema>;
/** Client body input cannot claim a pair or scan animation, time, or achievement. */
export const loungeBodyActionIdSchema = coded('LOUNGE_BODY_ACTION_INVALID', z.enum(loungeBodyActions));
/** One visual body action. A scheduled pair may have a future startedAt; render only during [startedAt,endsAt). */
const loungeBodyActionSchema = z
    .union([
        z.strictObject({id: z.enum([...loungeBodyActions, 'scan-celebrate']), startedAt: loungeTime, endsAt: loungeTime, pairId: z.never().optional()}),
        z.strictObject({id: z.enum(loungePairActions), startedAt: loungeTime, endsAt: loungeTime, pairId: uuid})
    ])
    .refine(action => action.endsAt > action.startedAt);
export type LoungeBodyAction = z.infer<typeof loungeBodyActionSchema>;
export const loungeBadgesSchema = coded(
    'INVALID_RESPONSE',
    z
        .array(z.enum(loungeBadges))
        .max(loungeBadges.length)
        .refine(badges => unique(badges, badge => badge))
);
/** A single strict discriminant prevents free text, arbitrary animation names and client scan claims. */
export const loungeInteractionCommandSchema = coded(
    'LOUNGE_INTERACTION_INVALID',
    z.discriminatedUnion('kind', [
        z.strictObject({kind: z.literal('emote'), emoteId: z.enum(loungeEmotes)}),
        z.strictObject({kind: z.literal('pair-propose'), actionId: z.enum(loungePairActions), targetId: loungeParticipant}),
        z.strictObject({kind: z.enum(['pair-accept', 'pair-reject', 'pair-cancel']), pairId: uuid})
    ])
);
export type LoungeInteractionCommand = z.output<typeof loungeInteractionCommandSchema>;
const loungePairBase = {
    id: uuid,
    actionId: z.enum(loungePairActions),
    proposerId: loungeParticipant,
    targetId: loungeParticipant,
    zone: z.enum(loungeZones),
    proposedAt: loungeTime,
    expiresAt: loungeTime
};
/** Pending reserves an invitation slot without freezing ordinary actions. Active includes the synchronized approach delay. */
const loungePairStateSchema = z
    .discriminatedUnion('status', [
        z.strictObject({...loungePairBase, status: z.literal('pending')}),
        z.strictObject({...loungePairBase, status: z.literal('active'), startsAt: loungeTime, endsAt: loungeTime})
    ])
    .refine(
        pair =>
            pair.proposerId !== pair.targetId &&
            pair.expiresAt > pair.proposedAt &&
            (pair.status === 'pending' || (pair.startsAt >= pair.proposedAt && pair.endsAt > pair.startsAt))
    );
export type LoungePairState = z.infer<typeof loungePairStateSchema>;
/** Progress is [0,1], transient and server-derived; participant IDs use loungeParticipantId. */
const loungeScanStateSchema = z.strictObject({
    round: loungeTime,
    progress: z.number().min(0).max(1),
    participantIds: loungeParticipantList,
    updatedAt: loungeTime,
    resetAt: loungeTime.nullable()
});
export type LoungeScanState = z.infer<typeof loungeScanStateSchema>;
export const loungeGamesSnapshotSchema = coded(
    'INVALID_RESPONSE',
    z.strictObject({revision: loungeTime, pairs: z.array(loungePairStateSchema).max(128), scan: loungeScanStateSchema}).refine(
        ({pairs}) =>
            unique(pairs, pair => pair.id) &&
            unique(
                pairs.flatMap(pair => [pair.proposerId, pair.targetId]),
                id => id
            )
    )
);
export type LoungeGamesSnapshot = z.output<typeof loungeGamesSnapshotSchema>;
const loungeEventBase = {id: z.int().min(1), at: loungeTime, expiresAt: loungeTime};
export const loungeInteractionEventSchema = coded(
    'INVALID_RESPONSE',
    z
        .discriminatedUnion('kind', [
            z.strictObject({...loungeEventBase, kind: z.literal('emote'), actorId: loungeParticipant, emoteId: z.enum(loungeEmotes)}),
            z
                .strictObject({...loungeEventBase, kind: z.enum(['pair-proposed', 'pair-started']), pair: loungePairStateSchema})
                .refine(event => (event.kind === 'pair-proposed') === (event.pair.status === 'pending')),
            z.strictObject({
                ...loungeEventBase,
                kind: z.literal('pair-ended'),
                pair: loungePairStateSchema,
                reason: z.enum(['rejected', 'cancelled', 'timeout', 'left', 'zone-changed', 'replaced', 'complete', 'scan-complete', 'moved-away'])
            }),
            z.strictObject({
                ...loungeEventBase,
                kind: z.literal('scan-complete'),
                participantIds: loungeParticipantList.refine(ids => ids.length > 0),
                round: loungeTime
            })
        ])
        .refine(event => event.expiresAt > event.at)
);
export type LoungeInteractionEvent = z.output<typeof loungeInteractionEventSchema>;
export type LoungePairEndReason = Extract<LoungeInteractionEvent, {kind: 'pair-ended'}>['reason'];
/** Where a figure stands and what it does. Motion travels with a position; a guide level only in the terminal room. */
const loungePresencePose = {
    zone: z.enum(loungeZones),
    guideLevel: loungeGuideLevelSchema.optional(),
    position: loungePositionSchema.optional(),
    heading: loungeHeading.optional(),
    walking: z.boolean().optional(),
    bodyAction: loungeBodyActionSchema.optional()
};
const loungePresenceMemberSchema = coded('INVALID_RESPONSE', z.looseObject({zone: z.enum(loungeZones)}))
    .pipe(
        coded(
            'LOUNGE_MOVEMENT_INVALID',
            z
                .looseObject({heading: loungeHeading.optional(), walking: z.boolean().optional()})
                .refine(item => (item.heading === undefined) === (item.walking === undefined))
        )
    )
    .pipe(
        coded(
            'INVALID_RESPONSE',
            z
                .discriminatedUnion('kind', [
                    /** Identity and unverified display selections live only as long as this connection. No account fields. */
                    z
                        .strictObject({
                            kind: z.literal('guest'),
                            id: z.string(),
                            name: z.string(),
                            guestNumber: z.int().min(1),
                            appearance: loungeAppearanceSchema,
                            equipment: loungeEquipmentSchema,
                            ...loungePresencePose
                        })
                        .refine(guest => guest.id === 'guest:' + guest.guestNumber && guest.name === 'guest ' + guest.guestNumber),
                    z.strictObject({
                        ...loungeMemberShape,
                        appearance: loungeAppearanceSchema,
                        equipment: loungeEquipmentSchema,
                        kind: z.literal('member'),
                        ...loungePresencePose,
                        badges: loungeBadgesSchema
                    })
                ])
                .refine(item => (item.heading === undefined || item.position !== undefined) && (item.guideLevel === undefined || item.zone === 'terminal'))
        )
    );
export type LoungePresenceMember = z.output<typeof loungePresenceMemberSchema>;
export type LoungePresenceAccount = Extract<LoungePresenceMember, {kind: 'member'}>;
export type LoungePresenceGuest = Extract<LoungePresenceMember, {kind: 'guest'}>;
export const loungePresenceSnapshotSchema = coded(
    'INVALID_RESPONSE',
    z
        .object({revision: count, members: z.array(loungePresenceMemberSchema).max(256), games: loungeGamesSnapshotSchema})
        .refine(snapshot => unique(snapshot.members, loungeParticipantId))
);
export type LoungePresenceSnapshot = z.output<typeof loungePresenceSnapshotSchema>;
const loungeRoomSnapshotSchema = z
    .strictObject({
        roomId: loungeRoomId,
        revision: loungeTime,
        members: z.array(loungePresenceMemberSchema).max(128),
        points: z.array(loungeRoomPointSchema).max(128),
        ...loungeRoomState
    })
    .refine(room => {
        const memberIds = new Set(room.members.map(loungeParticipantId)),
            pointIds = new Set(room.points.filter(point => point.kind !== 'kitchen').map(point => point.id));
        return (
            memberIds.size === room.members.length &&
            unique(room.points, point => point.id) &&
            loungeRoomStateValid(room) &&
            room.members.every(member => member.zone === room.roomId) &&
            room.points.every(point => point.roomId === room.roomId) &&
            room.occupancies.every(item => memberIds.has(item.participantId) && pointIds.has(item.pointId)) &&
            room.carried.every(item => memberIds.has(item.participantId))
        );
    });
export type LoungeRoomSnapshot = z.infer<typeof loungeRoomSnapshotSchema>;
/** Every room once; members, points, containers and markers are unique across rooms, and a carried item names a real container. */
export const loungeRoomsSnapshotSchema = coded(
    'INVALID_RESPONSE',
    z.strictObject({rooms: z.array(loungeRoomSnapshotSchema).max(loungeZones.length)}).refine(({rooms}) => {
        const containers = rooms.flatMap(room => room.containers),
            containerIds = new Set(containers.map(container => container.id)),
            markers = rooms.flatMap(room => room.markers);
        return (
            rooms.length === loungeZones.length &&
            unique(rooms, room => room.roomId) &&
            unique(
                rooms.flatMap(room => room.members),
                loungeParticipantId
            ) &&
            unique(
                rooms.flatMap(room => room.points),
                point => point.id
            ) &&
            containerIds.size === containers.length &&
            rooms.every(room => room.carried.every(item => containerIds.has(item.containerId))) &&
            unique(markers, marker => marker.id) &&
            unique(markers, marker => marker.actorId)
        );
    })
);
export type LoungeRoomsSnapshot = z.output<typeof loungeRoomsSnapshotSchema>;
/** One changed room only. Member arrays are incremental; the four state arrays replace
 * their previous room values. A revision gap requires a fresh /lounge/rooms snapshot. */
export const loungeRoomDeltaSchema = coded(
    'INVALID_RESPONSE',
    z
        .strictObject({
            roomId: loungeRoomId,
            fromRevision: loungeTime,
            revision: loungeTime,
            upsertMembers: z.array(loungePresenceMemberSchema).max(128),
            removedParticipantIds: loungeParticipantList,
            ...loungeRoomState
        })
        .refine(
            delta =>
                delta.revision > delta.fromRevision &&
                unique(delta.upsertMembers, loungeParticipantId) &&
                delta.upsertMembers.every(member => member.zone === delta.roomId && !delta.removedParticipantIds.includes(loungeParticipantId(member))) &&
                loungeRoomStateValid(delta)
        )
);
export type LoungeRoomDelta = z.output<typeof loungeRoomDeltaSchema>;
/** Guest self identity and capability are an indivisible, connection-only ready projection. */
const loungeReadyBase = {streamId: uuid, heartbeatMs: z.int().min(1), leaseMs: z.int(), expiresAt: count, sequence: count};
export const loungeStreamReadySchema = coded(
    'INVALID_RESPONSE',
    z
        .union([
            z.strictObject({...loungeReadyBase, guestToken: z.never().optional(), guestNumber: z.never().optional(), participantId: z.never().optional()}),
            z.strictObject({...loungeReadyBase, guestToken: uuid, guestNumber: z.int().min(1), participantId: z.string()})
        ])
        .refine(ready => ready.leaseMs > ready.heartbeatMs && (!('guestNumber' in ready) || ready.participantId === 'guest:' + ready.guestNumber))
);
const loungeModRequirementSchema = z
    .strictObject({author: z.string(), name: z.string(), version: z.string().max(32).regex(contentPackVersionPattern)})
    .refine(mod => packIdPattern.test(mod.author + '-' + mod.name));
export type LoungeModRequirement = z.infer<typeof loungeModRequirementSchema>;
/** The discriminated requirement is stored intact; no missing-mode compatibility inference. */
export const loungeGameRequirementSchema = coded('LOUNGE_MODS_INVALID', z.strictObject({gameMode: z.unknown().optional(), mods: z.unknown().optional()}))
    .pipe(coded('LOUNGE_GAME_MODE_INVALID', z.looseObject({gameMode: z.enum(['vanilla', 'modded'])})))
    .pipe(
        coded(
            'LOUNGE_MODS_INVALID',
            z.discriminatedUnion('gameMode', [
                z.strictObject({gameMode: z.literal('vanilla')}),
                z.strictObject({
                    gameMode: z.literal('modded'),
                    mods: z
                        .array(loungeModRequirementSchema)
                        .min(1)
                        .max(loungeLimits.mods)
                        .refine(mods => unique(mods, mod => (mod.author + '-' + mod.name).toLowerCase()))
                })
            ])
        )
    );
export type LoungeGameRequirement = z.output<typeof loungeGameRequirementSchema>;
export const isLoungeRegion = (value: unknown): value is LoungeRegion => typeof value === 'string' && (loungeRegions as readonly string[]).includes(value);
const loungeChatHosts = new Set(['discord.gg', 'discord.com', 'discordapp.com', 'kook.top', 'kookapp.cn', 'www.kookapp.cn', 'kaiheila.cn', 'www.kaiheila.cn']);
/** One field of a post and the code its refusal answers with, read in the order below. */
const loungePostFields = {
    level: coded('LOUNGE_LEVEL_INVALID', loungeText(loungeLimits.level).transform(nfcTrim)),
    region: coded('LOUNGE_REGION_INVALID', z.enum(loungeRegions)),
    // Links go only in chatUrl, whose hosts are allow-listed; the description carries no outside link.
    description: coded(
        'LOUNGE_DESCRIPTION_INVALID',
        z.union([z.literal(''), loungeText(loungeLimits.description).refine(value => !/(?:[a-z][a-z0-9+.-]*:\/\/|\bwww\.)/i.test(value))]).transform(nfcTrim)
    ),
    players: coded(
        'LOUNGE_PLAYER_COUNT_INVALID',
        z.object({capacity: z.int().min(1).max(4), current: z.int().min(1)}).refine(players => players.current <= players.capacity)
    ),
    roomCode: coded('LOUNGE_ROOM_CODE_INVALID', z.string().regex(/^\d{1,20}$/)),
    chatUrl: coded(
        'LOUNGE_CHAT_URL_INVALID',
        loungeText(loungeLimits.chatUrl)
            .transform(value => URL.parse(value))
            .pipe(
                z.custom<URL>(
                    url =>
                        url instanceof URL &&
                        url.protocol === 'https:' &&
                        !url.username &&
                        !url.password &&
                        !url.port &&
                        loungeChatHosts.has(url.hostname) &&
                        !url.hash &&
                        url.href.length <= loungeLimits.chatUrl
                )
            )
            .transform(url => url.href)
            .nullish()
            .transform(value => value ?? null)
    )
};
/** HTTP converts these stable LOUNGE_* errors into 400 responses; no client-supplied URLs are fetched. `description` is a short free
 *  note (may be empty), shown in the list and covered by reports like the rest of the post. */
export const loungePostInputSchema = coded(
    'LOUNGE_POST_INVALID',
    z.strictObject({
        gameMode: z.unknown().optional(),
        level: z.unknown().optional(),
        region: z.unknown().optional(),
        description: z.unknown().optional(),
        capacity: z.unknown().optional(),
        current: z.unknown().optional(),
        mods: z.unknown().optional(),
        roomCode: z.unknown().optional(),
        chatUrl: z.unknown().optional()
    })
).transform(({level, region, description, capacity, current, roomCode, chatUrl, ...game}) => ({
    ...loungeGameRequirementSchema.parse(game),
    level: loungePostFields.level.parse(level),
    region: loungePostFields.region.parse(region),
    description: loungePostFields.description.parse(description),
    ...loungePostFields.players.parse({capacity, current}),
    roomCode: loungePostFields.roomCode.parse(roomCode),
    chatUrl: loungePostFields.chatUrl.parse(chatUrl)
}));
export type LoungePostInput = z.output<typeof loungePostInputSchema>;
/** A guest author is only a connection number; it has no account, name colour or prefix. */
const loungeGuestAuthorSchema = z.strictObject({kind: z.literal('guest'), guestNumber: z.int().min(1)});
export type LoungeGuestAuthor = z.infer<typeof loungeGuestAuthorSchema>;
const loungeGuestAuthorRecordSchema = coded('INVALID_RESPONSE', loungeGuestAuthorSchema);
/** `kind: 'guest'` makes an author a guest; anything else must be a member. */
const loungePostAuthorSchema = coded('INVALID_RESPONSE', z.looseObject({kind: z.unknown().optional()})).transform((author): LoungeGuestAuthor | LoungeMember =>
    author.kind === 'guest' ? loungeGuestAuthorRecordSchema.parse(author) : loungeMemberRecordSchema.parse(author)
);
export type LoungePostAuthor = z.output<typeof loungePostAuthorSchema>;
const loungePostStatuses = ['open', 'closed', 'full', 'expired', 'withdrawn', 'removed'] as const;
export const loungePostSchema = coded(
    'INVALID_RESPONSE',
    z
        .looseObject({id: uuid, created: count, updated: z.int(), expires: count, status: z.enum(loungePostStatuses), reason: loungeReason})
        .refine(post => post.updated >= post.created)
).transform(({id, author, created, updated, expires, status, reason, ...input}) => ({
    ...loungePostInputSchema.parse(input),
    id,
    author: loungePostAuthorSchema.parse(author),
    created,
    updated,
    expires,
    status,
    reason
}));
export type LoungePost = z.output<typeof loungePostSchema>;
/** Identity as for hacking/terminal; the post content goes through the same loungePostInputSchema as account posts. */
const loungeGuestPostTarget = {postId: uuid, expectedUpdated: count};
export const loungeGuestPostRequestSchema = coded(
    'LOUNGE_POST_INVALID',
    z.discriminatedUnion('action', [
        z.strictObject({...loungeCommandIdentity, action: z.literal('create'), post: z.unknown().nonoptional()}),
        z.strictObject({...loungeCommandIdentity, action: z.literal('update'), ...loungeGuestPostTarget, post: z.unknown().nonoptional()}),
        z.strictObject({...loungeCommandIdentity, action: z.enum(['renew', 'close']), ...loungeGuestPostTarget}),
        z.strictObject({...loungeCommandIdentity, action: z.literal('mine')})
    ])
).transform(request => ('post' in request ? {...request, post: loungePostInputSchema.parse(request.post)} : request));
export type LoungeGuestPostRequest = z.output<typeof loungeGuestPostRequestSchema>;
export type LoungeGuestPostAction = LoungeGuestPostRequest extends infer R ? (R extends unknown ? Omit<R, keyof typeof loungeCommandIdentity> : never) : never;
/** `post` is the affected post (the closed one after close), or the guest's latest post / null for mine. */
export const loungeGuestPostResultSchema = coded('INVALID_RESPONSE', z.strictObject({...loungeHeartbeatShape, post: loungePostSchema.nullable()}));
export const loungePostsResponseSchema = coded('INVALID_RESPONSE', z.object({items: z.array(loungePostSchema).max(100), next: uuid.nullable()}));
export type LoungePostsResponse = z.output<typeof loungePostsResponseSchema>;
const loungeTerminalOutputSchema = z.discriminatedUnion('kind', [
    z.strictObject({kind: z.literal('help'), commands: z.array(loungeTerminalText).max(16)}),
    z.strictObject({
        kind: z.literal('users'),
        users: z
            .array(loungePresenceMemberSchema)
            .max(128)
            .refine(users => unique(users, loungeParticipantId))
    }),
    z.strictObject({
        kind: z.literal('games'),
        games: z
            .array(loungePostSchema)
            .max(100)
            .refine(games => unique(games, game => game.id)),
        next: uuid.nullable()
    }),
    z.strictObject({
        kind: z.literal('resources'),
        resources: z
            .array(loungeResourceContainerSchema)
            .max(64)
            .refine(resources => unique(resources, resource => resource.id))
    }),
    z.strictObject({kind: z.literal('user'), user: loungePresenceMemberSchema}),
    z.strictObject({kind: z.literal('game'), game: loungePostSchema}),
    z.strictObject({kind: z.literal('resource'), resource: loungeResourceContainerSchema}),
    z.strictObject({kind: z.literal('ping'), marker: loungePingMarkerSchema})
]);
export type LoungeTerminalOutput = z.infer<typeof loungeTerminalOutputSchema>;
export const loungeTerminalResultSchema = coded('INVALID_RESPONSE', z.strictObject({...loungeHeartbeatShape, output: loungeTerminalOutputSchema}));
export type LoungeTerminalResult = z.output<typeof loungeTerminalResultSchema>;
const permissionSchema = z.enum(['projects.moderate', 'members.read', 'members.suspend', 'audit.read', 'audit.export', 'problems.read']);
export type Permission = z.infer<typeof permissionSchema>;
const permissionsSchema = z.array(permissionSchema);
const roleSchema = z.object({
    id: z.string(),
    name: z.string(),
    builtin: z.int().optional(),
    permissions: permissionsSchema.optional(),
    version: z.int().optional()
});
export type Role = z.infer<typeof roleSchema>;
const loginIdentitySchema = z.object({provider: z.enum(['discord', 'steam']), subject: z.string(), name: z.string()});
export type LoginIdentity = z.infer<typeof loginIdentitySchema>;
export type LoginProvider = LoginIdentity['provider'];
export const loginIdentitiesSchema = coded(
    'INVALID_RESPONSE',
    z
        .array(loginIdentitySchema)
        .max(2)
        .refine(identities => unique(identities, identity => identity.provider))
);
export const sessionResponseSchema = coded(
    'INVALID_RESPONSE',
    z
        .object({
            csrf: z.string(),
            user: z.object({
                id: z.string(),
                name: z.string(),
                avatarUrl: z.string().nullable(),
                owner: z.boolean(),
                role: z.enum(['owner', 'administrator', 'moderator', 'member']),
                roles: z.array(roleSchema),
                permissions: permissionsSchema,
                accessVersion: z.int(),
                overrides: z.object({allow: permissionsSchema, deny: permissionsSchema}),
                passkeys: count,
                verified: z.boolean()
            })
        })
        .nullable()
);
export type SessionResponse = NonNullable<z.output<typeof sessionResponseSchema>>;
export type SessionUser = SessionResponse['user'];
export const siteConfigSchema = coded(
    'INVALID_RESPONSE',
    z.object({
        discordLogin: z.boolean(),
        steamLogin: z.boolean(),
        sharing: z.boolean(),
        mapWorkshop: z.boolean(),
        downloadLimits: z.object({perMinute: count, bytesPerDay: count, dayReset: z.literal('UTC')})
    })
);
export type SiteConfig = z.output<typeof siteConfigSchema>;
export type ProjectKind = 'weapon' | 'map' | 'room' | 'rundown' | 'behavior' | 'behavior-module' | 'enemy' | 'model';
/** 作者项目种类：行为文档与复合模块都是行为文档，只是模块体额外带自己的接口，社区里因此分开分类。 */
export const authoringProjectKinds = ['behavior', 'behavior-module', 'room', 'enemy'] as const satisfies readonly ProjectKind[];
export type AuthoringProjectKind = (typeof authoringProjectKinds)[number];
export function isAuthoringProjectKind(kind: string): kind is AuthoringProjectKind {
    return (authoringProjectKinds as readonly string[]).includes(kind);
}
export interface ProjectPublicationVersion {
    id: string;
    kind: ProjectKind;
    title: string;
    source_document_id: string | null;
    document_id: string | null;
}
/** 站内作品通知。 */
export type PublicationNotification =
    /** A single resource this work uses was deleted or taken down; the work lost its exported package until its author publishes again. */
    | {type: 'resource-removed'; projectId: string; title: string; resourceKind: string; resourceId: string; name: string}
    /** After a Forge major upgrade: the work's published package depends on a Forge version this release no longer provides, so it must be exported again. */
    | {type: 'reexport'; projectId: string; title: string};
export interface PublicationStoragePolicy {
    version: number;
    storageBytes: number | null;
    publicationsPerWork: number | null;
    paused: boolean;
}
export interface PublicationStoragePolicyUpdate {
    expectedVersion: number;
    storageBytes: number | null;
    publicationsPerWork: number | null;
    paused: boolean;
    reason: string;
}
export interface PublicationAccountStorage {
    id: string;
    name: string;
    usedBytes: number;
    limitBytes: number;
    overLimit: boolean;
    suspected: boolean;
    signals: ('UPLOAD_VOLUME' | 'UPLOAD_LIMIT' | 'PUBLICATION_RATE_LIMIT')[];
    dailyUploads: number;
    policy: PublicationStoragePolicy;
    effective: {storageBytes: number; publicationsPerWork: number; publicationWindowMs: number};
}
export interface PublicationStorageOverview {
    site: {usedBytes: number; limitBytes: number; warning: boolean; full: boolean; byKind: PublicationStorageByKind};
    items: PublicationAccountStorage[];
    next: string | null;
}
/** Site community bytes (stored, brotli) by kind; the model kind has its own quota and is not part of an account's figure. */
export interface PublicationStorageByKind {
    project: number;
    audio: number;
    image: number;
    model: number;
}
/** Y13 non-UI endpoints, all under /api/v1/community:
 * GET /storage?filter=all|over-limit|suspected|restricted&after=:account -> PublicationStorageOverview.
 * filter=usage ranks the 50 accounts holding the most stored bytes (largest first, no paging).
 * GET /members/:id/storage -> PublicationAccountStorage. Both administrative reads require members.read.
 * POST /members/:id/storage PublicationStoragePolicyUpdate -> PublicationAccountStorage, requires
 * members.suspend and recent passkey verification, rechecked in the write transaction. Policies replace
 * the previous overrides; null inherits the server default. Stale policy versions are STATE_CHANGED.
 * POST /members/:id/passkeys-reset {reason,expectedVersion} -> {ok:true}: owner only, recent passkey verification, never the owner or
 * the caller, never an erased account; audit action member.passkeys-reset. An erased account's name is the empty string.
 * POST /members/:id/withdraw-all {reason} -> {ok,shares,audio,images,models,animations}. GET /reports?state=&after=:cursor -> {items,next}.
 * Rejections: INVALID_STORAGE_POLICY, INVALID_STORAGE_FILTER, INVALID_CURSOR, USER_NOT_FOUND,
 * OWNER_PROTECTED, OWNER_REQUIRED, SELF_REVIEW (moderating or resolving a report on one's own work), STAFF_REQUIRED, PASSKEY_REQUIRED, VERIFY_REQUIRED,
 * SIGN_IN_REQUIRED, CSRF_INVALID, SELF_TARGET (a staff action on the caller's own account); publication gates: PUBLICATION_PAUSED, STORAGE_LIMIT,
 * UPLOAD_LIMIT, PUBLICATION_RATE_LIMIT. Existing content remains downloadable.
 * POST /shares {…,replaces?:id} publishes a new work, or replaces the author's own work of the same kind in place.
 * DELETE /shares/:id (author) deletes the row and its bytes for real; POST /shares/:id/moderate {reason} takes it down and bans its hashes.
 * GET /shares/:id/metadata includes removedResources:RemovedResource[]; contentPackage is absent once a used resource is gone.
 * DELETE /{audio,images,models}/:id (author) and POST /{audio,images,models}/:id/moderate {reason} leave a tombstone:
 * metadata answers 200 with its name and status, download answers 410 RESOURCE_REMOVED {name}.
 * POST /resources/status {ids:[…≤512]} -> {items:CommunityResourceState[]}, open to anonymous callers.
 * GET /notifications -> {items:PublicationNotification[]}.
 */
/** A publication's exported package. */
export const communityContentPackageRecordSchema = forgeJson('community content package').pipe(
    coded(
        'INVALID_RESPONSE',
        z.strictObject({
            publicationId: uuid,
            package: z.string(),
            version: z.string(),
            archiveSha256: sha256,
            bytes: z
                .int()
                .min(1)
                .max(64 * 1024 * 1024)
        })
    )
);
export type CommunityContentPackageRecord = z.output<typeof communityContentPackageRecordSchema>;
export const communityContentPackageDownloadPath = (source: Pick<CommunityContentPackageRecord, 'publicationId' | 'archiveSha256'>) =>
    `${endpoints.community}/shares/${encodeURIComponent(source.publicationId)}/download?contentPack=1&archiveSha256=${encodeURIComponent(source.archiveSha256)}`;
export function apiPath(path: string): string {
    return `${API_PREFIX}/${path.replace(/^\/+/, '')}`;
}

/** 作品用到、但已经没有了的单件资源（Server/published-store.cts）；从没存在过的 ID 名字为空。 */
const removedResourceSchema = z.object({kind: z.string(), id: z.string(), name: z.string()});
export type RemovedResource = z.infer<typeof removedResourceSchema>;
export const removedResourcesSchema = coded('INVALID_RESPONSE', z.array(removedResourceSchema));
/** 批量查询里一个资源的现状；没有这行的 ID 是 deleted，名字为空。 */
const resourceStatusSchema = z.enum(['published', 'deleted', 'removed', 'unavailable']);
export type CommunityResourceStatus = z.infer<typeof resourceStatusSchema>;
export const communityResourceStatesSchema = coded(
    'INVALID_RESPONSE',
    z.object({items: z.array(z.object({id: z.string(), kind: z.string(), status: resourceStatusSchema, name: z.string()}))})
).transform(value => value.items);
export type CommunityResourceState = z.output<typeof communityResourceStatesSchema>[number];
const resourceCounts = {usage_count: count, download_count: count};
export const communityResourceCountsSchema = coded('INVALID_RESPONSE', z.object(resourceCounts));
export type CommunityResourceCounts = z.output<typeof communityResourceCountsSchema>;
export type CommunitySort = 'newest' | 'usage' | 'downloads';
/** Fields every community resource carries; the rights record is copied, never shared with the response. */
const communityResource = {
    ...resourceCounts,
    id: z.string(),
    revision: z.string(),
    name: z.string(),
    author: z.string(),
    created: z.int(),
    status: resourceStatusSchema
};
const rights = z
    .unknown()
    .optional()
    .transform(value => structuredClone(value));
/** 被审核下架的资源只留墓碑（字节、尺寸清零）：它的下限是 0，其余都 ≥1。 */
const floor = (resource: {status: CommunityResourceStatus}) => (resource.status === 'removed' ? 0 : 1);
/** 一段社区音频资源（Server/resources/community-resources.cts）：作品按 `{id, revision}` 引用它。 */
export const communityAudioResourceSchema = coded('INVALID_RESPONSE', z.object({...communityResource, bytes: z.int(), rights}));
export type CommunityAudioResource = z.output<typeof communityAudioResourceSchema>;
/** A community image is always the validated PNG snapshot used by game packages. */
export const communityImageResourceSchema = coded(
    'INVALID_RESPONSE',
    z
        .object({...communityResource, format: z.literal('png'), width: z.int().max(16384), height: z.int().max(16384), bytes: z.int(), rights})
        .refine(image => image.width >= floor(image) && image.height >= floor(image) && image.bytes >= floor(image))
);
export type CommunityImageResource = z.output<typeof communityImageResourceSchema>;
/** 一段社区人形动作：作品按 {id, revision} 引用它，字节是规范人形的动作文件（glb，`animation-glb.ts`）。 */
export const communityAnimationResourceSchema = coded(
    'INVALID_RESPONSE',
    z
        .object({...communityResource, frames: z.int(), rate: z.number(), bytes: z.int(), rights})
        .refine(animation => animation.frames >= floor(animation) && animation.bytes >= floor(animation))
);
export type CommunityAnimationResource = z.output<typeof communityAnimationResourceSchema>;
/** 一个社区导入模型（Server/resources/community-model.cts）：作品按 {id, revision} 引用它；revision 是描述符的 sha256，blobs 是取字节用的
 *  各块哈希（描述符、mesh、贴图）。玩家上传的源 glb 只对作者和审核员开放，不在这里列出。`size` 是包围盒尺寸（米），写进引用的快照，
 *  模型被删后用来画占位框。 */
export const communityModelResourceSchema = coded(
    'INVALID_RESPONSE',
    z.object({
        ...communityResource,
        bytes: z.int(),
        rights,
        faces: z.int(),
        materials: z.int(),
        size: z.tuple([z.number(), z.number(), z.number()]),
        blobs: z.array(z.object({role: z.enum(['descriptor', 'mesh', 'texture']), hash: sha256, bytes: z.int()}))
    })
);
export type CommunityModelResource = z.output<typeof communityModelResourceSchema>;
/** 网站存档里的一个玩家基础包版本（Server/resources/base-packages.cts）。 */
export const basePackageRecordSchema = coded('INVALID_RESPONSE', z.object({packageName: z.string(), version: z.string(), sha256, bytes: z.int()}));
export type BasePackageRecord = z.output<typeof basePackageRecordSchema>;
/** 发布或上传回执里的提示（代码字符串）：不拦发布，只告诉作者；没有这个字段就是没有提示。 */
export const receiptWarningsSchema = coded(
    'INVALID_RESPONSE',
    z.preprocess(value => (isRecord(value) ? value.warnings : undefined), strings.optional()).transform(warnings => warnings ?? [])
);
/** `GET /community/roles`: every role and the permissions a role can grant. */
export const communityRolesSchema = coded('INVALID_RESPONSE', z.object({items: z.array(roleSchema), permissions: permissionsSchema}));
/** `GET /community/reports`: one open report and, when it still exists, the work or post it names. */
export const communityReportSchema = forgeJson('community report').pipe(
    coded(
        'INVALID_RESPONSE',
        z.object({
            id: z.string(),
            kind: z.string(),
            target_id: z.string(),
            reason: z.string(),
            reporter: z.string(),
            created: z.number(),
            updated: z.number(),
            resource: z.object({id: z.string(), title: z.string(), kind: z.string(), status: z.string()}).nullable().optional()
        })
    )
);
export type CommunityReport = z.output<typeof communityReportSchema>;
/** A problem report (site_report, contract §3.7): what the author's AI wrote and what was gathered beside it, redacted on the author's computer
 *  (Web/src/forge/problem-report.ts) and shown to the author in full before it is sent. Each gathered item is its value, or
 *  `{unavailable: why}` when it could not be read. Work content is not part of it.
 *  `POST problemReports` ProblemReport (signed in) -> {id}; `GET problemReports?after=<created>.<id>` ->
 *  {items: ProblemReportRow[], next} and `GET problemReports/<id>` -> problemReportDetailSchema need `problems.read`.
 *  Rejections: SIGN_IN_REQUIRED, CSRF_INVALID, INVALID_PROBLEM_REPORT, STAFF_REQUIRED, INVALID_CURSOR, NOT_FOUND; the body is bounded by the
 *  server's JSON request ceiling (FILE_TOO_LARGE). */
export const problemReportSchema = z.strictObject({
    summary: z.string().trim().min(1),
    steps: z.array(z.string()),
    expected: z.string(),
    actual: z.string(),
    works: z.array(z.string()),
    gathered: z.record(z.string(), z.unknown())
});
export type ProblemReport = z.output<typeof problemReportSchema>;
const problemReportRowShape = {id: uuid, summary: z.string(), reporter: z.string(), created: z.number()};
export const problemReportRowSchema = forgeJson('problem report').pipe(coded('INVALID_RESPONSE', z.object(problemReportRowShape)));
export type ProblemReportRow = z.output<typeof problemReportRowSchema>;
export const problemReportDetailSchema = forgeJson('problem report').pipe(
    coded('INVALID_RESPONSE', z.object({...problemReportRowShape, report: problemReportSchema}))
);
/** `GET /community/members`: one account as staff see it. Registration time; the newest login of a session still kept (null when there
 *  is none); published works, audio, images and models. */
export const communityMemberSchema = forgeJson('community member').pipe(
    coded(
        'INVALID_RESPONSE',
        z.object({
            id: z.string(),
            name: z.string(),
            blocked: z.number(),
            created: z.number(),
            lastLogin: z.number().nullable(),
            works: z.int(),
            role: z.string(),
            roles: z.array(roleSchema),
            accessVersion: z.int(),
            overrides: z.object({allow: permissionsSchema, deny: permissionsSchema}),
            actions: z.object({withdrawAll: z.boolean()})
        })
    )
);
export type CommunityMember = z.output<typeof communityMemberSchema>;
/** `GET /community/audit`: one audit event; `details` is the action's own record, copied as it is. */
export const auditEventSchema = forgeJson('audit event').pipe(
    coded(
        'INVALID_RESPONSE',
        z.object({
            id: z.string(),
            action: z.string(),
            actor_id: z.string(),
            target: z.string(),
            outcome: z.string(),
            request_id: z.string(),
            details: z
                .unknown()
                .optional()
                .transform(value => structuredClone(value)),
            created: z.number(),
            actor: z.string().optional(),
            reason: z.string().optional()
        })
    )
);
export type AuditEvent = z.output<typeof auditEventSchema>;
