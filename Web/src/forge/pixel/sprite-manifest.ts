import {z} from 'zod';
import {jsonEqual} from '../json.ts';

/**
 * Pixel sprite manifest shared by the level guide (three.js) and the lounge (PixiJS).
 * Built by `pnpm ts Tools/Pixel/build-sprites.ts`; `--check` proves it matches the files.
 *
 * Layout: every tier has one or more lossless pages (indexed-colour PNG for guide sprites, WebP for lounge layers; one page per action where the actions
 * are large, so a page loads only when its action is drawn). Inside a page every action is a block of
 * cells: rows = directions, columns = frames. A cell's `foot` is the ground point (the point that sits on
 * the object's world position) in cell pixels; it may be fractional and may lie outside the cell.
 *
 * Held overlays (kind `held`): a weapon in hand. A held set names the character set it `drawsOver`; it has
 * a subset of that set's actions with the same tiers, directions, frames and timing. Draw the overlay cell
 * of the same action, direction and frame after the character cell, at the same ground point: together
 * they are the character holding the weapon, occlusion by the body included.
 *
 * Vanity layers (kind `layer`): one worn item (helmet, torso, legs, backpack) cut to the cells of the character set it
 * `drawsOver` -- the same tiers, actions, timing and cell sizes and feet, cell for cell. That base is the figure without vanity
 * items (`lounge-character-base`); a dressed figure combines the base and chosen layers of the same action, direction and frame
 * at the same ground point. Wardrobe/base `depth.encoding` is `visibility-rank`: R/G encode a per-pixel visibility rank
 * (1..number of co-rendered layers, base included), derived by stable ordering of all layers' co-rendered native Z, rather than a material-override metric depth.
 * B=1 clothing surface, 4 body surface, 2 artificial outline, 3 ground shadow; A is binary coverage. Body and clothing
 * surfaces have equal priority, followed by outlines and shadows. Within a priority the lower visibility rank wins.
 * Native masks and their Z must come from the same render and snapped camera-space pixels. Slot order is never draw order.
 * The base and its layers carry the dressed figure's palette slots (vanilla clothing takes its colours
 * from the worn palette), so one colour choice recolours every layer. `vanity` names the slot and, for vanilla items, the VanityItemsTemplate persistentID and public name.
 *
 * In the published file the cells of held overlays and vanity layers leave out `foot` for every action their base set also
 * has: those cells share the base's feet, and `readSpriteManifest` fills them in, so a parsed manifest always has them.
 *
 * Seated actions name `hipHeightM`: the height of the underside of the hips above the floor the clip was grounded on (its
 * lowest point), median over the frames -- the seat top the clip sits on. On a seat of another height, move the figure's
 * ground point by the difference so the hips land on the cushion. They also name `feetTopM`: the highest either ankle comes above
 * that floor over the clip (a crossed leg or a boot up on the knee lifts one). Lying actions name `lieM` instead: the body's
 * [length along the facing, width] over the clip, with the ground point in the middle of that footprint, so a bed centres the
 * body on its mattress; their lowest point rests on the mattress. Leaning actions name `lean`: the side the body rests on
 * (`back` or `right`) and, per 0.1 m band up from the floor, how far that side reaches from the ground point.
 * Seated, lying and leaning actions draw no ground shadow.
 *
 * Weapons on the back: a character action that carries the weapon on the back names `back`, a single-frame action of the
 * weapon's held overlay (one per posture: standing, seated), and its cells carry a `back` point per direction and frame (the
 * spine). Draw that overlay cell after the character cell with its foot on the `back` point (`backCarryFrame`); the body's
 * occlusion is already cut out of it. Lying actions name no back pose.
 *
 * Prop pieces: a prop people sit or lie on names `pieces` (an arm, a backrest, a rail, a bench, the upper bunk), each with
 * `boundsM`, the box its geometry fills in direction 0 ([min, max] of [along glTF +X, along glTF +Z, height] metres from the
 * foot). Its actions carry per piece the same cells holding only that piece's pixels (`pieceFrame`). The whole prop (`cells`)
 * is drawn under the figures resting on it; each piece is drawn again over it, covering a resting figure when the piece's point
 * nearest that figure is nearer the camera than the figure, so a backrest between the camera and a sitter covers them and one
 * beyond them is covered. Pieces never overlap each other on screen. A view that ignores pieces draws `cells` alone.
 *
 * Surfaces (kind `surface`): one tileable floor or wall module drawn straight on, not through the shared camera --
 * the module's face seen along its thin axis (a floor from above: cell x = glTF +X, cell y = glTF +Z). The cell is
 * exactly the module's grid pitch (sizeM [width, depth, thickness]), so it repeats seamlessly; map it onto the scene by
 * world position.
 *
 * Directions: direction k shows the object turned k * 360 / directions degrees counter-clockwise (seen
 * from above) from direction 0. In direction 0 the object faces glTF / three.js +Z, which the shared
 * camera (orthographic, pitch 60 deg, yaw 45 deg) shows as screen down-left. A view rotated by quarter
 * turns subtracts its own rotation before picking a direction.
 *
 * Tiers: `mapPxPerMetre` is the scene zoom (screen pixels per world metre) a tier is drawn at;
 * `artPxPerMetre` is the scale of its pixels (null for icons, which have a fixed pixel size). Characters
 * and enemies share one native-scale art set and are enlarged against the floor by
 * artPxPerMetre / mapPxPerMetre, so their relative heights stay native; doors and props are drawn at
 * world size (artPxPerMetre = mapPxPerMetre).
 *
 * `source` fields record which game model or clip a sprite was rendered from. They are for checking
 * only and never shown to players.
 */

export const pixelAssetRoot = 'assets/pixel';
export const spriteKinds = ['character', 'enemy', 'prop', 'surface', 'held', 'layer', 'icon', 'effect'] as const;
/** Vanity slots, in drawing order over the base figure. */
export const vanitySlots = ['legs', 'torso', 'backpack', 'helmet'] as const;
/** A palette slot is a ramp of this many consecutive palette entries, darkest first. */
const paletteRampLength = 6;
/** Largest atlas edge; WebGL1-class devices are guaranteed 4096. */
export const maxAtlasEdge = 4096;

const finite = z.number().finite();
const positiveInt = z.number().int().positive();
const point = z.tuple([finite, finite]);
const hex = z.string().regex(/^#[0-9a-f]{6}$/);
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const fileName = z.string().regex(/^[a-z0-9][a-z0-9.@-]*\.(?:png|webp)$/);
const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

const pageSchema = z
    .object({
        image: fileName,
        width: positiveInt,
        height: positiveInt,
        sha256,
        /** Same cells with a red outer outline: an enemy that is awake. */
        alert: z.object({image: fileName, sha256}).strict().optional(),
        /** Wardrobe/base RG16 visibility rank; B=1 clothing / 4 body (equal priority), 2 outline, 3 shadow; binary A. */
        depth: z
            .object({image: fileName, sha256, encoding: z.literal('visibility-rank').optional()})
            .strict()
            .optional(),
        /** Sorted raster spans restoring palette indices where one RGB represents different colours or shades. */
        colourOverrides: z.array(z.tuple([z.number().int().nonnegative(), positiveInt, z.number().int().min(1).max(255)])).optional()
    })
    .strict()
    .superRefine((page, ctx) => {
        let end = 0;
        for (const [index, [start, length]] of (page.colourOverrides ?? []).entries()) {
            if (start < end || start + length > page.width * page.height)
                ctx.addIssue({
                    code: 'custom',
                    path: ['colourOverrides', index],
                    message: 'Colour override spans must be ordered, disjoint and inside the page'
                });
            end = start + length;
        }
    });

const tierSchema = z
    .object({
        mapPxPerMetre: z.number().positive(),
        artPxPerMetre: z.number().positive().nullable(),
        pages: z.array(pageSchema).min(1)
    })
    .strict();

const cellsSchema = z
    .object({
        /** Index into the tier's pages. */
        page: z.number().int().nonnegative(),
        x: z.number().int().nonnegative(),
        y: z.number().int().nonnegative(),
        cellW: positiveInt,
        cellH: positiveInt,
        /** [direction][frame] ground point inside the cell. */
        foot: z.array(z.array(point).min(1)).min(1),
        /** Named points (muzzle, laser origin) per direction, inside the cell. */
        points: z.record(id, z.array(point).min(1)).optional(),
        /** Actions with `back`: [direction][frame] point the back-carried weapon is pinned to (the spine), in cell pixels. */
        back: z.array(z.array(point).min(1)).min(1).optional()
    })
    .strict();

const actionSchema = z
    .object({
        directions: positiveInt,
        frames: positiveInt,
        /** Frames per second; null for a single still frame. */
        fps: z.number().positive().nullable(),
        loop: z.boolean(),
        /** Median world height of the pose over its frames, metres. */
        heightM: z.number().positive().nullable(),
        source: z
            .object({
                clip: z.string().min(1).optional(),
                stitchedFrom: z
                    .array(z.tuple([z.string().min(1), z.number().nonnegative(), z.number().nonnegative().nullable()]))
                    .min(2)
                    .optional(),
                pose: z.string().min(1).optional(),
                weaponHidden: z.literal(true).optional(),
                /** Clips that are not game data name their licence (e.g. Adobe Mixamo). */
                licence: z.string().min(1).optional()
            })
            .strict(),
        /**
         * Two-figure clips: the partner action plays on the other figure from the same frame, that figure standing at
         * `offsetM` from this one's ground point ([along glTF +X, along glTF +Z] metres with this figure in direction 0,
         * so +Z is straight ahead) and turned `yawDeg` counter-clockwise (seen from above) from this figure's facing.
         * The partner may be the action itself (the same clip played face to face).
         */
        pair: z.object({partner: id, offsetM: point, yawDeg: finite}).strict().optional(),
        /** Character actions: the held overlays' single-frame action showing the weapon carried on the back in this action's posture. */
        back: id.optional(),
        /** Seated character actions: the height of the underside of the hips above the floor in metres (median over the frames). */
        hipHeightM: z.number().positive().optional(),
        /** Seated character actions: the highest either ankle comes above that floor over the clip, in metres. */
        feetTopM: z.number().nonnegative().optional(),
        /** Lying character actions: how far the body reaches behind the ground point (the head end) and ahead of it (the feet end) along the facing, in metres, over the clip. */
        lieM: z.tuple([z.number().positive(), z.number().positive()]).optional(),
        /**
         * Leaning character actions: the side of the body that rests on the surface (the back, or the right shoulder) and how far
         * that side reaches from the ground point in each 0.1 m height band from the floor up (`reachM[k]`: the furthest any part
         * between k·0.1 and (k+1)·0.1 m comes), in metres, over the clip.
         */
        lean: z
            .object({side: z.enum(['back', 'right']), reachM: z.array(z.number().nonnegative()).min(1)})
            .strict()
            .optional(),
        /** One entry per tier, in tier order. */
        cells: z.array(cellsSchema).min(1),
        /** Props with `pieces`: per piece the same cells (one entry per tier) holding only that piece's pixels. */
        pieces: z.record(id, z.array(cellsSchema).min(1)).optional()
    })
    .strict();

const setSchema = z
    .object({
        kind: z.enum(spriteKinds),
        /** Art scale the set was authored at (px per world metre); null for icons. */
        basePxPerMetre: z.number().positive().nullable(),
        /** Reference world height in metres (standing pose / model bounds); null for icons. */
        heightM: z.number().positive().nullable(),
        /** Hovers: the sprite's lowest point is at foot; lift it by the hover height on screen. */
        flying: z.literal(true).optional(),
        /** Where the set's models come from; `licence` states the terms they are used under (game asset, Meshy generation, own work). */
        source: z
            .object({
                models: z.array(z.string().min(1)).min(1),
                prefab: z.string().min(1).optional(),
                gameScale: z.number().positive().optional(),
                licence: z.string().min(1)
            })
            .strict(),
        /** Props and surfaces: world size in metres in direction 0, [along glTF +X, along glTF Z, height]. */
        sizeM: z.tuple([z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative()]).optional(),
        /** Props: the parts drawn in their own depth order, each filling `boundsM` [min, max] of [along glTF +X, along glTF +Z, height] metres from the foot in direction 0. */
        pieces: z.record(id, z.object({boundsM: z.tuple([z.tuple([finite, finite, finite]), z.tuple([finite, finite, finite])])}).strict()).optional(),
        /** Held overlays and vanity layers: the character set they are drawn over. */
        drawsOver: id.optional(),
        /** Vanity layers: the slot the item is worn in; vanilla items name their VanityItemsTemplate persistentID and public name. */
        vanity: z
            .object({slot: z.enum(vanitySlots), persistentID: positiveInt.optional(), publicName: z.string().min(1).optional()})
            .strict()
            .optional(),
        /** One native-size, lossless image of the wardrobe item or gear choice. */
        preview: z.object({image: fileName, width: positiveInt, height: positiveInt, sha256}).strict().optional(),
        /** Swappable colour groups. PNG pages retain the indices; lossless WebP pages retain the same RGB ramps. */
        palette: z
            .array(
                z
                    .object({
                        id: z.string().regex(/^[a-z][a-z0-9_]*$/),
                        firstIndex: z
                            .number()
                            .int()
                            .min(1)
                            .max(256 - paletteRampLength),
                        base: hex
                    })
                    .strict()
            )
            .optional(),
        tiers: z.array(tierSchema).min(1),
        actions: z.record(id, actionSchema)
    })
    .strict();

const manifestSchema = z
    .object({
        camera: z.object({projection: z.literal('orthographic'), pitchDeg: z.literal(60), yawDeg: z.literal(45)}).strict(),
        sets: z.record(id, setSchema)
    })
    .strict();

export type SpriteManifest = z.infer<typeof manifestSchema>;
export type SpriteSet = z.infer<typeof setSchema>;
type SpriteTier = z.infer<typeof tierSchema>;
export type SpriteAction = z.infer<typeof actionSchema>;
export type SpriteCells = z.infer<typeof cellsSchema>;

/** Published pages (`sprite-bundles.ts`) hold colour-override spans as one flat Uint32Array of triples, not one JS array per span. */
type SpriteRuntimeTier = Omit<SpriteTier, 'pages'> & {
    pages: (Omit<SpriteTier['pages'][number], 'colourOverrides'> & {
        colourOverrides?: Uint32Array | number[] | SpriteTier['pages'][number]['colourOverrides'];
    })[];
};
export type SpriteRuntimeSet = Omit<SpriteSet, 'tiers'> & {tiers: SpriteRuntimeTier[]};

type RawCells = Record<string, unknown> & {foot?: unknown};
type RawSet = Record<string, unknown> & {drawsOver?: unknown; actions?: Record<string, Record<string, unknown> & {cells?: RawCells[]}>};
/** The published file leaves out the feet of held-overlay and layer cells whose base set has the same action (they are the
 * base's feet); this restores them without touching the input. */
function withInheritedFeet(value: unknown): unknown {
    const sets = (value as {sets?: Record<string, RawSet>} | null)?.sets;
    if (!sets || typeof sets !== 'object') return value;
    return {
        ...(value as object),
        sets: Object.fromEntries(
            Object.entries(sets).map(([id, set]) => {
                const base = typeof set?.drawsOver === 'string' ? sets[set.drawsOver] : undefined;
                if (!base?.actions || !set.actions) return [id, set];
                return [
                    id,
                    {
                        ...set,
                        actions: Object.fromEntries(
                            Object.entries(set.actions).map(([name, action]) => {
                                const under = base.actions![name]?.cells;
                                if (!under || !Array.isArray(action.cells)) return [name, action];
                                return [
                                    name,
                                    {
                                        ...action,
                                        cells: action.cells.map((cells, t) =>
                                            cells && cells.foot === undefined && under[t]?.foot !== undefined ? {...cells, foot: under[t].foot} : cells
                                        )
                                    }
                                ];
                            })
                        )
                    }
                ];
            })
        )
    };
}

/** Parses and cross-checks a manifest; throws with the offending path. */
export function readSpriteManifest(value: unknown): SpriteManifest {
    const manifest = manifestSchema.parse(withInheritedFeet(value));
    for (const [setId, set] of Object.entries(manifest.sets)) {
        const where = (rest: string) => `sprite set ${setId}: ${rest}`;
        if (
            (setId === 'lounge-character-base' || set.kind === 'layer') &&
            set.tiers.some(tier => tier.pages.some(page => page.depth?.encoding !== 'visibility-rank'))
        )
            throw new Error(where('every wardrobe layer and base page requires rendered depth with visibility-rank encoding'));
        set.tiers.forEach((tier, i) => {
            if (i && !(tier.mapPxPerMetre > set.tiers[i - 1].mapPxPerMetre)) throw new Error(where('tiers must be sorted by mapPxPerMetre without repeats'));
            if (tier.pages.some(page => page.width > maxAtlasEdge || page.height > maxAtlasEdge))
                throw new Error(where(`tier ${tier.mapPxPerMetre} page exceeds ${maxAtlasEdge} px`));
            if ((tier.artPxPerMetre === null) !== (set.kind === 'icon')) throw new Error(where('only icons have no art scale'));
        });
        if ((set.sizeM === undefined) === (set.kind === 'prop' || set.kind === 'surface'))
            throw new Error(where('props and surfaces, and only they, carry sizeM'));
        if (!Object.keys(set.actions).length) throw new Error(where('no actions'));
        for (const [name, action] of Object.entries(set.actions)) {
            if ((action.fps === null) !== (action.frames === 1)) throw new Error(where(`${name}: fps is null exactly for single-frame actions`));
            if (action.pair) {
                const other = set.actions[action.pair.partner];
                if (!other || other.pair?.partner !== name || other.frames !== action.frames || other.fps !== action.fps || other.loop !== action.loop)
                    throw new Error(where(`${name}: pair partner ${action.pair.partner} must be an action of the same timing that pairs back`));
            }
            if (action.hipHeightM !== undefined && set.kind !== 'character') throw new Error(where(`${name}: only character actions carry a hip height`));
            if ((action.feetTopM !== undefined) !== (action.hipHeightM !== undefined))
                throw new Error(where(`${name}: a seated action, and only a seated action, says how high its feet come`));
            if ((action.lieM !== undefined || action.lean !== undefined) && (set.kind !== 'character' || action.hipHeightM !== undefined))
                throw new Error(where(`${name}: only a lying or leaning character action, which does not sit, says how far its body reaches`));
            if (action.lieM !== undefined && action.lean !== undefined) throw new Error(where(`${name}: an action does not both lie and lean`));
            if (action.cells.length !== set.tiers.length) throw new Error(where(`${name}: needs one cell block per tier`));
            action.cells.forEach((cells, t) => {
                const tier = set.tiers[t],
                    page = tier.pages[cells.page];
                if (!page) throw new Error(where(`${name}: no page ${cells.page} in tier ${tier.mapPxPerMetre}`));
                if (cells.x + cells.cellW * action.frames > page.width || cells.y + cells.cellH * action.directions > page.height)
                    throw new Error(where(`${name}: block outside the tier ${tier.mapPxPerMetre} atlas`));
                if (cells.foot.length !== action.directions || cells.foot.some(row => row.length !== action.frames))
                    throw new Error(where(`${name}: foot must be [directions][frames]`));
                for (const [p, list] of Object.entries(cells.points ?? {}))
                    if (list.length !== action.directions) throw new Error(where(`${name}: point ${p} needs one entry per direction`));
                if ((cells.back !== undefined) !== (action.back !== undefined))
                    throw new Error(where(`${name}: back points exactly when the action names a back pose`));
                if (cells.back && (cells.back.length !== action.directions || cells.back.some(row => row.length !== action.frames)))
                    throw new Error(where(`${name}: back must be [directions][frames]`));
            });
            const pieceNames = Object.keys(set.pieces ?? {});
            if (pieceNames.length && set.kind !== 'prop') throw new Error(where('only props have pieces'));
            const own = Object.keys(action.pieces ?? {});
            if (own.length !== pieceNames.length || own.some(p => !set.pieces?.[p])) throw new Error(where(`${name}: pieces must be exactly the set's pieces`));
            for (const [piece, list] of Object.entries(action.pieces ?? {})) {
                if (list.length !== set.tiers.length) throw new Error(where(`${name}.${piece}: needs one cell block per tier`));
                list.forEach((cells, t) => {
                    const whole = action.cells[t],
                        page = set.tiers[t].pages[cells.page];
                    if (!page || cells.x + cells.cellW * action.frames > page.width || cells.y + cells.cellH * action.directions > page.height)
                        throw new Error(where(`${name}.${piece}: block outside the tier ${set.tiers[t].mapPxPerMetre} atlas`));
                    if (cells.cellW !== whole.cellW || cells.cellH !== whole.cellH || !jsonEqual(cells.foot, whole.foot) || cells.points || cells.back)
                        throw new Error(where(`${name}.${piece}: tier ${set.tiers[t].mapPxPerMetre} cells must match the whole action's size and feet`));
                });
            }
        }
        const slots = set.palette ?? [];
        slots.forEach((slot, i) => {
            if (slots.some((other, j) => j !== i && Math.abs(other.firstIndex - slot.firstIndex) < paletteRampLength))
                throw new Error(where(`palette slot ${slot.id} overlaps another slot`));
        });
        const over = set.kind === 'held' || set.kind === 'layer';
        if ((set.drawsOver === undefined) === over) throw new Error(where('held overlays and vanity layers, and only they, name the set they are drawn over'));
        if ((set.vanity === undefined) === (set.kind === 'layer')) throw new Error(where('vanity layers, and only they, name a vanity slot'));
        const needsPreview = set.kind === 'layer' || /^gear-icon-\d+$/.test(setId);
        if (needsPreview !== (set.preview !== undefined)) throw new Error(where('wardrobe layers and gear icons, and only they, require an item preview'));
    }
    for (const [setId, set] of Object.entries(manifest.sets)) {
        if (set.kind !== 'held' && set.kind !== 'layer') continue;
        const base = manifest.sets[set.drawsOver!],
            where = (rest: string) => `sprite set ${setId}: ${rest}`;
        if (!base || base.kind !== 'character') throw new Error(where(`drawsOver ${set.drawsOver} is not a character set`));
        if (set.tiers.map(t => `${t.mapPxPerMetre}:${t.artPxPerMetre}`).join() !== base.tiers.map(t => `${t.mapPxPerMetre}:${t.artPxPerMetre}`).join())
            throw new Error(where('tiers differ from the base set'));
        if (set.kind === 'layer') {
            if (
                set.tiers.some(tier => tier.pages.some(page => page.depth?.encoding !== 'visibility-rank')) ||
                base.tiers.some(tier => tier.pages.some(page => page.depth?.encoding !== 'visibility-rank'))
            )
                throw new Error(where(`every layer and base page requires visibility-rank depth for ${set.drawsOver}`));
            const names = Object.keys(set.actions);
            if (names.length !== Object.keys(base.actions).length || names.some(n => !base.actions[n]))
                throw new Error(where(`actions differ from ${set.drawsOver}`));
            for (const [name, action] of Object.entries(set.actions)) {
                const under = base.actions[name];
                if (under.directions !== action.directions || under.frames !== action.frames || under.fps !== action.fps || under.loop !== action.loop)
                    throw new Error(where(`${name}: timing differs from ${set.drawsOver}`));
                if (!jsonEqual(action.source, under.source)) throw new Error(where(`${name}: clip source differs from ${set.drawsOver}`));
                if (
                    action.pair ||
                    action.back ||
                    action.hipHeightM !== undefined ||
                    action.feetTopM !== undefined ||
                    action.lieM !== undefined ||
                    action.lean !== undefined
                )
                    throw new Error(where(`${name}: a layer carries no pair, back pose, hip height, feet height or body reach`));
                action.cells.forEach((cells, t) => {
                    const u = under.cells[t];
                    if (cells.cellW !== u.cellW || cells.cellH !== u.cellH || !jsonEqual(cells.foot, u.foot))
                        throw new Error(where(`${name}: tier ${set.tiers[t].mapPxPerMetre} cells differ in size or foot from ${set.drawsOver}`));
                });
            }
            continue;
        }
        const backPoses = new Set(Object.values(base.actions).flatMap(a => (a.back ? [a.back] : [])));
        for (const [name, action] of Object.entries(set.actions)) {
            if (backPoses.has(name)) {
                if (action.frames !== 1) throw new Error(where(`back pose ${name} must be a single frame`));
                continue;
            }
            const under = base.actions[name];
            if (!under || under.directions !== action.directions || under.frames !== action.frames || under.fps !== action.fps || under.loop !== action.loop)
                throw new Error(where(`${name} does not match an action of ${set.drawsOver}`));
        }
    }
    return manifest;
}

/** Direction index for a facing yaw (radians, counter-clockwise from above, 0 = facing +Z). */
function directionIndex(facingYaw: number, directions: number): number {
    const step = (Math.PI * 2) / directions;
    return ((Math.round(facingYaw / step) % directions) + directions) % directions;
}

/** Frame index at a time in seconds since the action started. One-shots hold their last frame. */
function frameIndex(action: SpriteAction, timeSeconds: number): number {
    if (action.fps === null) return 0;
    const raw = Math.floor(Math.max(0, timeSeconds) * action.fps);
    return action.loop ? raw % action.frames : Math.min(raw, action.frames - 1);
}

/** The tier drawn at a scene zoom: the largest one whose mapPxPerMetre is not above it; undefined below the smallest. */
export function tierIndexFor(set: SpriteRuntimeSet, mapPxPerMetre: number): number | undefined {
    let found: number | undefined;
    set.tiers.forEach((tier, i) => {
        if (tier.mapPxPerMetre <= mapPxPerMetre + 1e-9) found = i;
    });
    return found;
}

export interface SpriteFrame {
    /** Atlas file name inside `pixelAssetRoot`. */
    image: string;
    /** Index of that page in the tier. */
    page: number;
    tier: number;
    direction: number;
    frame: number;
    x: number;
    y: number;
    w: number;
    h: number;
    footX: number;
    footY: number;
    points: Record<string, readonly [number, number]>;
}

interface FrameQuery {
    facingYaw: number;
    mapPxPerMetre: number;
    timeSeconds: number;
    /** Use the awake (red outline) atlas when the set has one. */
    alert?: boolean;
}

/** Picks the atlas rectangle for an action at a facing, zoom and time; undefined when nothing is drawn at that zoom. */
export function pickSpriteFrame(set: SpriteRuntimeSet, actionName: string, query: FrameQuery): SpriteFrame | undefined {
    const action = set.actions[actionName];
    if (!action) throw new Error(`Unknown sprite action ${actionName}`);
    const tier = tierIndexFor(set, query.mapPxPerMetre);
    if (tier === undefined) return undefined;
    const direction = directionIndex(query.facingYaw, action.directions),
        frame = frameIndex(action, query.timeSeconds);
    return frameAt(set, actionName, tier, direction, frame, query.alert === true);
}

/** Atlas rectangle of one exact cell. */
export function frameAt(set: SpriteRuntimeSet, actionName: string, tier: number, direction: number, frame: number, alert = false): SpriteFrame {
    const action = set.actions[actionName],
        cells = action?.cells[tier],
        page = cells && set.tiers[tier]?.pages[cells.page];
    if (!action || !cells || !page) throw new Error(`No cells for ${actionName} at tier ${tier}`);
    if (direction < 0 || direction >= action.directions || frame < 0 || frame >= action.frames)
        throw new Error(`Cell ${direction}/${frame} outside ${actionName}`);
    const [footX, footY] = cells.foot[direction][frame];
    return {
        image: alert && page.alert ? page.alert.image : page.image,
        page: cells.page,
        tier,
        direction,
        frame,
        x: cells.x + frame * cells.cellW,
        y: cells.y + direction * cells.cellH,
        w: cells.cellW,
        h: cells.cellH,
        footX,
        footY,
        points: Object.fromEntries(Object.entries(cells.points ?? {}).map(([name, list]) => [name, list[direction]]))
    };
}

/** A prop piece's cell drawn with a picked cell of the whole prop (same tier, direction and frame, same foot). */
export function pieceFrame(set: SpriteRuntimeSet, whole: SpriteFrame, actionName: string, piece: string): SpriteFrame {
    const action = set.actions[actionName],
        cells = action?.pieces?.[piece]?.[whole.tier],
        page = cells && set.tiers[whole.tier].pages[cells.page];
    if (!action || !cells || !page) throw new Error(`No piece ${piece} for ${actionName} at tier ${whole.tier}`);
    return {...whole, image: page.image, page: cells.page, x: cells.x + whole.frame * cells.cellW, y: cells.y + whole.direction * cells.cellH, points: {}};
}

/**
 * The weapon carried on the back in a character cell: the held overlay's back-pose cell (`action.back`, its direction taken
 * from the character's) and the offset in atlas pixels from the character cell's foot to where that cell's foot goes (the
 * cell's `back` point). Undefined when the action carries nothing on the back or the overlay has no such pose.
 */
export function backCarryFrame(
    base: SpriteRuntimeSet,
    held: SpriteRuntimeSet,
    actionName: string,
    tier: number,
    direction: number,
    frame: number
): {frame: SpriteFrame; offsetX: number; offsetY: number} | undefined {
    const action = base.actions[actionName],
        pose = action?.back ? held.actions[action.back] : undefined;
    if (!action?.back || !pose) return undefined;
    const cells = action.cells[tier],
        [bx, by] = cells.back![direction][frame],
        [fx, fy] = cells.foot[direction][frame];
    const poseDirection = Math.round((direction * pose.directions) / action.directions) % pose.directions;
    return {frame: frameAt(held, action.back, tier, poseDirection, 0), offsetX: bx - fx, offsetY: by - fy};
}

/** The six-tone ramp a palette slot holds for a chosen base colour (index 0 = outline shade, 3 = base). */
export function paletteRamp(base: string): string[] {
    const m = /^#([0-9a-f]{6})$/i.exec(base);
    if (!m) throw new Error(`Not a colour: ${base}`);
    const v = parseInt(m[1], 16),
        [r, g, b] = [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
    const [h, l, s] = rgbToHls(r, g, b);
    return [-0.3, -0.17, -0.09, 0, 0.08, 0.17].map(dl => {
        const rgb = hlsToRgb(h, Math.max(0.02, Math.min(0.97, l + dl)), Math.min(1, s * (dl < 0 ? 1.1 : 1)));
        return (
            '#' +
            rgb
                .map(c =>
                    roundHalfEven(c * 255)
                        .toString(16)
                        .padStart(2, '0')
                )
                .join('')
        );
    });
}

// Same arithmetic as Python's colorsys and round() so the page and the build agree on every ramp.
function roundHalfEven(x: number): number {
    const f = Math.floor(x),
        d = x - f;
    if (Math.abs(d - 0.5) > 1e-9) return Math.round(x);
    return f % 2 === 0 ? f : f + 1;
}
function rgbToHls(r: number, g: number, b: number): [number, number, number] {
    const maxc = Math.max(r, g, b),
        minc = Math.min(r, g, b),
        sumc = maxc + minc,
        rangec = maxc - minc,
        l = sumc / 2;
    if (minc === maxc) return [0, l, 0];
    const s = l <= 0.5 ? rangec / sumc : rangec / (2 - maxc - minc);
    const rc = (maxc - r) / rangec,
        gc = (maxc - g) / rangec,
        bc = (maxc - b) / rangec;
    let h = r === maxc ? bc - gc : g === maxc ? 2 + rc - bc : 4 + gc - rc;
    h = (((h / 6) % 1) + 1) % 1;
    return [h, l, s];
}
function hlsToRgb(h: number, l: number, s: number): [number, number, number] {
    if (s === 0) return [l, l, l];
    const m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s,
        m1 = 2 * l - m2;
    const v = (hue: number) => {
        hue = ((hue % 1) + 1) % 1;
        if (hue < 1 / 6) return m1 + (m2 - m1) * hue * 6;
        if (hue < 0.5) return m2;
        if (hue < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - hue) * 6;
        return m1;
    };
    return [v(h + 1 / 3), v(h), v(h - 1 / 3)];
}
