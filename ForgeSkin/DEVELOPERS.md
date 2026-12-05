# ForgeSkin for developers

A standalone mod: it depends on ForgeCore and BepInExPack_GTFO only. Game events that other packages also watch come from
ForgeCore `GameHooks` (gear parts spawned, gear spawn completed, the local player's hit requests on enemies (`EnemyHitSent`: made where
the shot or swing happens, host or client, in its own frame; a gun's shot is a hit when one is sent in its frame or the next, else
a Miss, which gives Accuracy and Miss the same on every machine, and the item that sent the latest one is credited with the
settlements below), reload start and end, dry fire, unwield,
flashlight, glue fire, throw, resource pack, player revived, item spawned, game state, the synced guns' fire, a player's health
arriving), ForgeCore `GameEvents` (local player down) and ForgeCore `Combat` for the local player's hits and kills on enemies, the
same on host and client. The game settles a client's hits on the host only, so what shows follows `Combat.OwnHitPredicted` (the hit
as predicted in its own frame: the Kill and Hit events, kill sounds and the kill and damage counters on screen, credited to the item
in hand) and `Combat.OwnHitCorrected` (the difference once the host settled it or 3 s passed without: the counters take it, and only
a kill or hit that never showed raises its event then), and what is saved follows `Combat.OwnHitSettled` (the host's settlement:
wear with kills counts only these). A prediction no host will settle (`Confirmable` false) shows its Hit and counts nothing. An
explosion carries no source agent in the game, so a mine's kills are nobody's, on host and client alike. Only methods no other package patches are ForgeSkin's own Harmony
patches in `Native/Hooks.cs` (fire animation, melee attack, mine and sentry placed, the placer's mine-spawned callback, item used, equip, aim, the spawn-complete
overrides of melee, mine, sentry and scanner, item layer, first-person rendering). Each patch class installs on its own and
skips a target whose function start ForgeCore refuses (`Hooks.Unsupported`); one that fails logs `skin-hook-unavailable` and
the rest keep working. The frame tick is ForgeCore `Frame.OnUpdate`; a pack's sounds are one ForgeAudio library
(`AudioKit.Load` from the pack's Ogg bytes, at most 10 s a clip; the sounds of one trigger, for Kill of one enemy (`enemyId`, the `EnemyDataBlock.persistentID` read once from the killed enemy; a kill whose enemy has no group of its own plays the group without `enemyId`), are one group that plays one of them by weight); kept textures and meshes go through `Assets.Keep`; the
settings, picker choices, player colours and readback files go through `Settings` and `Store.WriteText`; wear counts through `Store.Read` / `Store.Write` at their own path.

What ForgeSkin draws goes through ForgeCore's visual and UI parts: a pack's precompressed texture through `Images.QueueRaw`, a
pack's PNG or JPEG through `Images.Queue` (the options of `ImageTextures.Decode`)
(normal maps in the game's DXT5nm layout), a pack's SFM1 mesh through `MeshArrays.Build` (the reader of the format stays in
`Core/`), every emission write through `Glow` (`Write`, `SetColour`, `Clear`), gear icons through `GearIcons.Redraw` and `Unframed`, and
the picker through `UIKit` (`PickerSource` and a lobby button), code effects through `Procedural` (below). Texts are in
`lang/en.forge` and `lang/zh.forge` beside the DLL. What stays here is ForgeSkin's own: the pack format, the skin targets,
live screens, animated layers, trigger effects, casing pools and the part layout.

## What is skinned

Every gear instance by its owner: a gear built from parts waits (`SkinnedGear` pending list, looked at four times a second for as
long as it exists) until its item's `Owner` (`PlayerAgent`, then its `SNet_Player`) is known. The local player's gear (first and
third person) wears their own choices; a teammate's (third person, and the sentry they placed) wears their synced look (below);
a bot's the look the host picked for it; an icon or lobby preview, which never gets an owner, is skinned only on the icon and menu paths. The key is
(owner, gear id): two players with the same gun each show their own skin, colours and changes. Every look goes through
`SkinnedGear` (apply, revert, wait for the skin to load, keep every loaded skin while a level runs, release after 30 s unused outside one).

- **Placed sentry.** `SentryGunInstance` is spawned from the gear's `GearIDRange` and builds its own parts: it is skinned where
  its parts spawn like any gear, by its `Owner` (set in its `OnSpawn`). Picking it up destroys it.
- **Placed mine.** The deployer's (or consumable mine's) `OnStickyMineSpawned` callback, run for the placer only, hands over
  the spawned `MineDeployerInstance`; it wears the deployer's skin key, materials only (its model is its own prefab).
- **Dropped magazines.** A gun's 5 drop copies (`BulletWeapon.m_magDropPool`, made once in its `OnGearSpawnComplete` from the
  magazine under `m_aMag`) are the gun's own and reused oldest first; the gun's apply swaps their slots by the same material rule
  to world-projection copies of its looks, and its revert puts the game's materials back.
- **Pickups.** `GameHooks.ItemSpawned` in pickup mode (level pickups, container contents, dropped items): a pickup whose item
  has a skin (`item:<ItemId>`) is skinned on its object, materials only, and keeps it while picked up and dropped again. Every
  pickup of the level is listed so a pick or reload reaches it; one that loses its skin goes back to vanilla.
- A placed mine or a pickup shares only some materials with the item the skin was made for; Development logs every slot as
  `swap` or `kept`. A teammate's mine is reported to its placer only and stays vanilla; a pickup with no owner wears the local
  player's choice.

## Teammates' looks

`Native/Looks.cs` shares each player's look through ForgeCore `Net` (channel `ForgeSkin`, lobby value `look`: each player writes
only their own; ForgeCore sends it to every player with the same ForgeSkin, again to one who joins later or after a host change,
and forgets the look of one who left). ForgeSkin never calls NetworkAPI and touches no vanilla message. The bytes are
`Core/Look.cs` (the layout is in its header comment): version, flags, the character entry (skin number 0 when no character is
picked), then per gear of the loadout that has a skin of its own (at most 8): gear id, skin number (FNV-1a 32 of the skin id),
content hash (FNV-1a 64 of the `.forgeskin` file, read on a worker and kept with the loaded skin), the Thunderstore mod folder it
came in, the wear stage reached and the player's changes that differ from the author's (kind, a 16-bit effect index and a 16-bit
entry index, then the value: a player colour in 3 bytes, a number or transform in 2, an effect colour in 4). A whole value is at most
64 KiB (the largest ForgeCore Net lobby message); a larger or unreadable one is dropped and
logs `skin-look-malformed`. The local look is written half a second after the last pick, colour or adjustment, and within a
second of a gear of the local player's being built (a loadout change builds the new gear; the backpack is read only then) or a
wear stage moving; the same bytes are never sent again.

A teammate's gear wears their skin when the same pack is installed here (same number, same content hash, the skin made for that
gear) with their changes (`Look.Fit`); otherwise it shows its original look and logs one line per player and skin
(`skin-look-missing`, `skin-look-mismatch`, `skin-look-bad-value`), and the picker's details list it with the player's name, the
gear and the Thunderstore mod to install. A replay stand-in's gear the look has no skin for is one log line naming its key and the
look's keys; one whose gear id cannot be worked out here (its range matches no gear) is `skin-look-gear-unknown`. Nothing of the local player's own choices is put on a teammate's gear. On it, the ammo
screen, low-ammo, empty, ammo pickup and aim end are drawn as the menu preview draws them (no reads of this player's backpack or
hands); code effects draw while it is in its owner's hands; its sounds play at the gear (3D) for what this machine sees: the shot
(`GameHooks.Fire.BulletWeaponSynced` / `ShotgunSynced`), wield and unwield, going down and getting up (the player's health
arriving through `GameHooks.HealthSetReceived` falling to 0 or rising from it). The vanilla shot sound stays.

## Character models

A character skin is a skin document with `character` (target `character`); its format is defined only in `Core/Character.cs`
(the header has a full example) and checked by `SkinPack.Validate` (`bad-character-*`) and, when the model is read,
`CharacterRig.Matches` (the descriptor's hashes) and `CharacterRig.Check` (only what cannot work: no bone for `hip`, a mapped or
spring bone the skeleton lacks, a capsule on an unmapped joint, materials unlike the descriptor's). Of the 50 joints only `hip` is
required, the pose copy's root; a joint left out of `bones` keeps its rest pose on the bone above it, so a model without fingers,
without an arm or with unlike sides is a character too. `CharacterRig.Links` and `CharacterRig.Arms` (ForgeCore `HumanRig.Links` and
`HumanRig.ArmWear` on the map and the model's rest positions) are the one rule of what each joint does, for the plugin and the
editor's preview. A character pack is its own Thunderstore mod depending on ForgeSkin, found as gun packs are. `Native/Characters.cs`
wears it, all through ForgeCore: the model is built once by `ImportedModels` (format 2, `Skin.BuildCharacter`, its pictures decoded
and its meshes built over earlier frames with `ImportedModels.Prepare(model, mesh, pictures)`, so its first frame makes only the materials), hung on the body's animator with `PlayerLooks.Hang`, scaled to the body's height
times the author's `height` (`Characters.Fit`: `CharacterRig.Stature` against the body's bind-pose head and feet; spring radii,
capsule radii and gravity scale with it), drawn on the layer of the body's first active mesh (the lobby figure keeps inactive spares
on a layer its camera does not draw), posed by `Models.CopyPose` over `CharacterRig.Links` and `HumanRig.ArmReach` with `Follow`, its spring
chains bound with `Chains.Bind` at rest (capsules on the mapped joints), and the original person hidden with `Persons.Hide`
(`Look = true`). The local player wears their own pick, a bot the character the host picked for it (`bots`), a teammate the
character entry of their look (same pack and content, else the original person and `skin-look-missing` or `-mismatch`). Only when
a teammate's look names no character, or none came (no ForgeSkin, or a look that cannot be read), they wear the character this
player picked for their lobby slot: the SKINS button on another player's bar (shown with a character pack installed) opens the
picker on the character alone, its first card 按他自己选的 / THEIR OWN CHOICE clears the pick. The picks are kept per slot in
`BepInEx/ForgeSkin/others.json` (`{"<slot>": "<skin id>"}`), shown on this machine only and never sent; a replay stand-in keeps
the shared look. The order is `Look.CharacterSource` (their pick, this player's pick for the slot, the original). Who wears what is put right twice a second only after something changed
(`Characters.Dirty`). A model that cannot be built or posed leaves the original person and logs `skin-character-failed` once.
What a model has no bone for is never silent: `skin-character-part-skipped` once per skin names the joints left in their rest pose,
a model without both upper arms (the game's own first-person arms show) and a height that cannot be measured (no head, or a head
not above the feet: the model shows at its own size); ForgeCore logs an arm that does not reach its grip
(`visual-pose-copy-limb-does-not-reach`) and hips resting on the model's floor (`visual-pose-copy-root-does-not-rise`).
The local player also sees the model's own arms in first person: a second instance of the model worn on the game's first-person arms
with `Models.WearFirstPerson` (`CharacterRig.Arms`, `Hide = BodyParts.Arms`, `Descendants`, the `hide` materials as `LeaveOut`), so its
hands and fingers are the game's on the grip; when it cannot be built the game's own arms stay (ForgeCore logs why). The author's
`height` does not touch these arms: each bone sits on the game's first-person bone, scaled to the game's arm lengths
(`WearSolver`), which is what keeps the hands on the grip.

ForgeSkin is ForgeCore's player look provider (`PlayerLooks.Provide`): `Describe(player)` is that player's shared look (character and
gear skins); `Dress` resolves a look against the installed packs as a teammate's is, wears its character on the given body and
returns a dress whose `Hold(item)` puts the look's skin on a weapon the body holds (a look with gear skins alone still dresses).
Materials the author marked `shader: toon` are drawn through ForgeCore `ToonDress` with their `params` (`Toon.Apply`; unknown names go to the author
log), in the lighting this machine's `Toon` setting picks (`Forward`, `Deferred`, the default, or `Off`: drawn lit). The setting is a
local display preference, never in the look sent to others; a change re-dresses every worn model at once (`Characters.ToonChanged`).
The editor turns a material toon with `outlineWidth: [0]` when its file draws no outline there (VRM MToon outline mode none; PMX's
edge flag off reaches it that way through the PMX converter), unless the author set a width.
A cut-out material (`cutout`) draws with ForgeCore `LitCutout`, or clipped in either toon entry. `CharacterRig.Matches` ends with
ForgeCore `ImportedModelDescriptor.CheckFiles`, the same check the game build runs, so the editor's export refuses what the game
would. Not yet: a separate first-person arms model (`arms.model`: one warning, the model's own arms are worn), player colours on
character materials and a slot icon of the character worn.

## Picker and player colours

The picker opens in the lobby's loadout pop-up, from the SKINS lobby button (there is no key), as one screen without tabs
(ForgeCore's grid layout, side panel and title bar gear). Left, one slot per gear or item that has a loaded skin (a tick on
those wearing one); middle, a grid of its looks, the original look first, a press wears it (kept in
`BepInEx/config/ForgeSkin.choices.json`); right, the details of the card under the cursor over the panel of the skin worn.
The panel's colour schemes set the player colours (`playerColors`) of that skin: 原色 (every `default`), each of the
document's `colorSchemes` (`{id, name, colors: {playerColorId: sRGB}}`, a colour left out keeps its default), and 我的, chosen
when the colours worn match no scheme; pressing 我的 opens, under the scheme cards, a swatch row per colour named as the author
named it (its default and eleven hues at the default's saturation and brightness). A scheme writes each colour (the default as none), so the look and the colours file
are as before. A character has no colour schemes. Colours are kept per skin ID in
`BepInEx/config/ForgeSkin.colours.json`, written 0.5 s after the last change; a pick paints a copy of the skin document (`Skin.Painted`) and live gear takes it on
the next tick, as a skin pick does. The picker does not open inside a level. Its details add, in the warning colour, that the game's texture quality is below
full (`QualitySettings.masterTextureLimit`: every mipmapped skin texture drawn at half or a quarter), and, in the alert
colour, each pack the last reload rejected with its reason (`Skins.Failed`: version, bone map, unsupported material, file in use, else
damaged), and, in the warning colour, that packs left in the old `plugins/ForgeSkin/skins` folder are not loaded. The title
bar's gear opens ForgeSkin's settings in the panel: the two switches and the toon choice (前向 / 延迟 / 关闭).

A gear with several installed skins (several packs for one target, or an editor gun pack) lists them all, each card with the
skin's name and its author when the pack has one; the character slot shows the avatar icon, and a gear slot tile shows the
gear's game icon (ForgeCore `GearIcons.TryGetDrawn`; none until the game has drawn it), which ForgeSkin redraws in the skin it wears. Which skin a target wears, first match
wins: the picker's choice (ignored while that skin is not installed for the target; "" is the original look), `active.json`
`targets`, then the first pack by path among skin mods and registered packs. The editor's 应用 alone goes before the
picker's choice: the backend (`pack.install` with `pick`) leaves a one-shot `<ticks>.pick` (`{"target", "skin"}`) in the skins
folder, and the plugin's next reload writes it into its own choices and deletes it; a pack put in by hand or another change to
`active.json` does not, and a skin it names that a choice keeps off is reported in `forgeskin.log`. A gear wears its own skin and
nothing else: its sight, magazine, light, lens and ammo materials are part of that skin and change on that gear instance alone
(`SkinnedGear.ApplyMaterials` copies the material per renderer of the item; casings and dropped magazines use the gun's own pools).
A manifest member this plugin does not map (a newer editor's field, for example attachment rows an older plugin lacks) is named by path in skin-field-unknown (a Warning, once per skin and path, from `SkinPack.UnknownFields`/`SkinJson.Unknown`; the game's System.Text.Json is 6.0, which has no unmapped-member handling) and the skin still loads; the editor backend lists it in the skin's warnings.
There is no skin for every gear: a pack whose target names no gear or item (older editors made those) is not worn and logs
`skin-global-unsupported` once when it is read, and so does an `active.json` that still has a `global` list (once per change of
that list); the editor drops that list at its next write of `active.json`. Choices, colours and changes
of the gear's own skin reach teammates through the look (above); a skin may have any number of player colours, and the first 65536 travel.

`Native/Previews.cs` shows each skin card the picture its pack carries, drawn by the editor when it packed the skin (a gear
skin's `picture`, a character's `character.picture`): read from the pack and decoded off the main thread (`Images.Queue`), only
uploaded on the main thread; the skin is not loaded for it and nothing is rendered or photographed in the game. The picture is
what the author packed: colours a player picks show on the gear and the character in the lobby, which the details say for a
skin with player colours. A pack without a picture (packed by an older editor) gets a placeholder (the avatar icon for a
character, none for a gear) and the details ask for it to be exported again with the new editor. The original look shows the
avatar icon for the character and the gear's game icon while the gear wears no skin of the picker's. Pictures are kept per pack
while it is installed: every picture the open picker shows stays until it closes, then the least recently shown go down to 24. On every gear the icon renderer builds, a
skin's attachments are left out of the icon's framing (`GearIcons.Unframed`), so a skinned gear's icon is framed as without
its skin.

The panel's 调整 section lists, for the skin the slot wears, every code-effect value its author marked for players (`playerTweaks`): a
`UISlider` per number or transform entry and a `UISwatches` row per colour (the skin's value and eleven hues). A change is kept
under `fx:<effect>/<param|color|transform>/<name>` in the same skin's entry of `ForgeSkin.colours.json` (one number, or sRGB
RGBA), written 0.5 s after the last change; live gear re-reads it through `Skins.TweakVersion`.

## Code effects

`Native/CodeFx.cs`. The document's `codeEffects` are checked against ForgeCore's program catalogue (`Core/CodeEffect.cs`,
`CodeEffects.Validate`; the plugin sets `CodeEffects.Catalog = Procedural.Catalog`, the backend reads the same embedded
`fx-programs.json`). One `ProceduralLook` per effect; `CodeEffects.Resolve` fills it from the document and the player's
values, only where the author allowed them.

- **On a material.** One `FxCanvas` per skin material and channel: a RenderTexture of the texture's size and its painters exist only while the gear is held; on a frame with an active effect the
  base (the skin's texture after its animated layers, or the original) is copied in, then each active effect is painted over
  it with `Procedural.Painter(..., over: blend)` per mesh and submesh that uses the material, in document order, then mips.
  The canvas replaces the texture on the material and gives it back on release; a wear stage that swaps the base rebases it.
- **On an attachment.** A copy of the attachment's mesh 1 % larger about its bounds centre with a `Procedural.CreateMaterial`
  material; each frame only `Procedural.SetTime`, `ProceduralLook.Apply` when its version changed.
- **When.** Only while the gear is held: first person when wielded, third person for the same gear as the local wielded one
  while a renderer is visible, the lobby preview; not icons. Event effects (`trigger` other than `always`) draw for
  `seconds` after the event, then one more frame to restore the base. Canvases and painters are released when the gear leaves the hand,
  and everything when the skin is reverted or removed.

## Holograms

`Native/Holograms.cs`, `AmmoScreen.cs`, `SkinnedGear.Surface`. The game's `Cell/Player/Display_Hologram` has `_EmissiveMap` and
`_EmissiveColor` but no `_MainTex` or `_Color`: an attachment's picture goes to `_EmissiveMap` when the shader has it, else
`_MainTex`, and `hologram.opacity` multiplies the glow gain. The editor bakes `hologram.color2` into the attachment's picture
(`.frames/<id>-hologram.png`) and turns `scanlines` and `edgeGlow` into code effects on the attachment (ids `<id>~scan`,
`<id>~edge`) when it builds the pack; they count toward the 8 code effects. `SkinPack.Validate` checks `flicker`, `opacity`,
`scanlines` and `edgeGlow` in 0..1 and `color2` as an RGB vector (`bad-vector`).

## Sight reticles

A holographic sight's lens (`Unlit/HolographicSight_3Layers`, also the thermal `Unlit/HolographicSight_Thermal`) draws up to three
reticle layers additively, picture x colour: `_Reticule<L>`, `_ReticuleColor<L>` (`[HDR]`), `_ReticuleScale<L>`,
`_ReticuleOffset<L>` (projection depth), L = A, B, C (the shader's `_Fade<L>` is not used; the game's B and C carry 0 and still draw). A skin sets them with the texture channels
`reticleA`..`reticleC` of the lens material's override (`TextureChannels.Property`) and `params.reticles` keyed by the same
channels: `color` (sRGB) and `intensity` (`ColourSpace.Glow`, the property's own units, alpha kept; `intensity` alone scales
the game's colour), `scale`, `offset`, `visible` (false writes `_ReticuleColor<L>` black; the editor reads a layer as shown when its game colour is not black); left out keeps the game's. `pack.build` stores a reticle
picture with its colour multiplied by its alpha, so a picture on a transparent background shows only its lines whether the
shader reads alpha or not, and the plugin clamps it (a layer scaled below 1 shows it once). `SkinPack.Validate` rejects
reticle values under another channel, non-finite numbers and reticles on an attachment's material (`bad-reticle`). In game
`SkinnedGear.Reticles` writes only what the material's shader has and logs the rest once (`skin-reticle-skipped`); a wear stage
keeps the reticle. Teammates get it through the pack and its hash like every other material value (nothing on the wire), but
see it only through the sight, which in practice is the player aiming it. `assets.apply` writes the same values into the game
files (a layer the material has no picture slot for is reported), and the Skins export writes them as properties (an
intensity without a colour is reported, `reticleIntensity`). Folder matching never assigns a reticle channel.

A game lens (any `HolographicSight` shader, the floating holograms Sight_20, 21 and 24 included) takes only its reticles: the
plugin (`SkinnedGear.Look`) and `assets.apply` put an override on it through `MaterialOverride.OnLens`, which keeps the reticle
pictures and `params.reticles` on a copy of the game's lens material (its shader, blending and dirt picture stay) and leaves out
every picture of another channel, glow, tint, metal, paint layer and wear stage, named once (`skin-sight-skipped` in game, a
patch warning in `assets.apply`): on the lens shader the albedo slot is the lens dirt, so a part's whole import or bake there
covered the view with an opaque picture. A lens is never reached by the mesh-name fallback, only by its own material name. The
editor's "every channel of every part" check skips lens materials.

## Sight on an imported model

`sight` in the document (`Core/SkinDocument.cs`, plan §4.15) puts a game lens on the skin's own model. `lens` is exactly one
of `attachment` (that attachment's model takes the lens material), `part` with an optional `path` (that node's own meshes
take it) or, with `size` (width and height in metres) and `position`/`rotation`, a pane anchored at `part`/`path`. `style`
is the `GearSightPartDataBlock` id whose flat lens material is copied (ForgeCore `SightLenses.Of`), `zoom` the id whose
`SightProperties.GearFovZoom`/`WorldFovZoom` the gun wears while held in first person (ForgeCore `HeldSettings.Wear`, key
`ForgeSkin.Sight`). The lens's reticles are the override named `sight:lens` (`Sight.LensMaterial`), reticle content only; it
works as on a game lens (above). `SkinPack.Validate` rejects a lens without a style, a style without a lens, a lens on both or
neither of an attachment and a part, an attachment without a model, a bad pane size, and a `sight:lens` override without a lens
or with anything but reticles (`bad-sight`). In game `Native/SkinnedGear.Sight.cs` waits for the lens template, logs an id the
game lacks or a zoom of 0 once (`skin-sight-skipped`) and takes the lens and the zoom off with the skin. Nothing goes on the
wire: teammates get the lens through the pack, the zoom is the holder's own. The editor's backend method `sights.list`
(`Backend/Sights.cs`) gives each sight part's id, name, both fields of view, offline gear id and lens material name. A click
with 从模型里选 on the whole-gun model (below) puts a pane there instead: that model is one mesh.

## Whole-gun model

A model in place of the whole gun (plan §4.2) adds no field. It is an attachment on the receiver's root (else the first part's).
The model is made the glTF way, its front (muzzle end) along glTF +Z, which is -Z once imported into Unity space, so the
attachment is turned 180° about Y (`gun.seat` returns that `rotation`) and its muzzle points down the gear's +Z; every part root of the gun is `visible: false`; the right hand, left hand, muzzle and aim point nodes
are part layout entries (position only). Hiding a part hides the game's renderers there, never the skin's own attachments
(plugin `PartPose`, editor `hiddenMeshes`): an attachment hides with its own `visible`. So the plugin, teammates' copies and
replay stand-ins wear it as any skin.

Where the model and the hold points go is one rule, the backend's `gun.seat` (`Backend/GunSwap.cs`), which calls ForgeCore
`GunHold.Solve` with the numbers of ForgeCore `Data/gun-hold.json` (the backend links both files). The
model's points are its nodes named `RightHand`, `LeftHand`, `muzzle` and `SightLook` (ForgeCore `GunNodes`, any case;
`mesh.import` returns them as `sockets`, Unity space, the model's own size). A hand without its node grips at that hand's
palm touch point on the gun (the hand node plus `palm.right` or `palm.left`) at the same share of each axis of the model's
bounds as of the gun's, so it stays on the model whatever the model's length. The model shows at `shownScale` the first
time and at its attachment's scale on 重新自动摆. The answer, in the gear's frame: the model's origin, both wrists, and the
model's muzzle and aim point where it has them (else those nodes keep the game's). A shown length outside `length.min`–`max`
is one hint in the editor. ForgeSkin does not go through `GunMount`, so nothing pulls a far left hand into the arm's reach.
The editor keeps the model's sockets and bounds in its own state (`editor.wholeGun`, never packed); `gunSwap.ts` reads the 3D
view's gear frame for the rule and writes its answer as one undo step.

## Part models and the flashlight's light

A part layout entry's `mesh` replaces that node's own model; the plugin's `PartPose` swaps the mesh of a plain renderer only
and keeps the node's whole material set, and the editor preview draws the replacement with that same set
(`viewport/PartMeshes.tsx`). The backend's preview marks each node with a model with its mesh name `model` and `skinned`
for a `SkinnedMeshRenderer`. `ui/PartModel.tsx` holds the editor side: `modelState` (replaceable, `skinned` or `empty`, the
last two shown disabled with their reason), `modelPieces` (the pieces with a model under a node, listed when the node has none
of its own, as part roots usually do), `replacePartModel` and `replaceWholePart` (root `visible: false` plus an attachment on
the root placed the whole-gun way, through `importMesh`'s `place` callback, one undo step). The 挂件 page's Model section and
the part row's + menu (`ui/AddMenu.tsx`) call the same functions; `pieces.ts` names a piece by its node name, then its mesh
name.

The light comes out of the node `GearPartFlashlight.m_lightAlign` names. `Backend/Unity.cs` reads that field when it loads the
prefab and marks the node `Point = "light"`; when the field names no transform of the prefab it logs once and takes the node
named `Spot`. The preview lists it with the hold points (`points`, `GearPoint` in `protocol.ts`), so the editor drags it with
the same marks and saves it as that node's part layout entry; the plugin needs nothing new. `mesh.import` returns a model's
`light` node in `sockets`; replacing a flashlight piece or the whole flashlight places the light there in the same undo step
(`gunSwap.ts` `placePoint`), else selects it and says the light stayed. `LightStays` in the Place tab says so for a moved
lamp body.

## Charms

An attachment's `charm` hangs its model and screen on a rope generated in code, from the attachment's origin (its -Y the
rest direction); the model hangs by its own origin. A gear may have any number of charms; `SkinPack.Validate` rejects a value out of
range with `bad-vector`.

| Field | Default | Range | Meaning |
| --- | --- | --- | --- |
| `length` | 0.05 | 0.005–0.3 | Metres from the hanging point to the pendant |
| `segments` | 6 | 1–12 | Pieces the rope bends in, none shorter than 5 mm |
| `weight` | 1 | 0.1–3 | The charm's mass: heavier swings longer, lighter settles sooner |
| `damping` | 0.3 | 0–1 | 0 swings long, 1 settles at once (critically damped) |
| `stiffness` | 0.25 | 0–1 | 0 limp rope, 1 stiff wire that keeps the attachment's -Y |
| `style` | `Chain` | `Cord`, `Chain`, `Beads` | Smooth tube, alternating oval links, or beads |
| `thickness` | 0.002 | 0.0003–0.01 | Metres: cord diameter, link width or bead diameter |
| `color` | [0.8, 0.8, 0.82] | 3 values | sRGB of the rope |
| `collide` | true | | Keeps the rope out of boxes taken from the gear's part meshes |

The rope moves by ForgeCore's one chain physics (`ChainState`, `ChainSpec.Charm`: Verlet at a fixed 1/240 s step, riding
along with 85% of the player's body move; see ForgeCore's `DEVELOPERS.md`); `Core/CharmRope.cs` builds the charm's chain
(hanging point, `segments` pieces, the pendant four times as heavy on a rigid arm), passes the author's values and draws the
rope mesh and the pendant's pose. The plugin passes the first-person camera's position as the body. The editor computes no
rope: the 3D view sends the hanging point's path for a preview motion (or one frame at rest) to the backend's
`charm.simulate`, which runs this same `CharmRope` on ForgeCore's linked `ChainPhysics.cs` and returns each frame's mesh and
pendant pose for the view to play back. ForgeCore's `Mods/ForgeCore/tests/Core/ChainChecks.cs` locks the trajectory. Only the charms on
the gun in the local player's first-person hands move; third-person, menu and other players' guns hang still. Nothing is
synced. The player settings `Charms` (off) and `MovingParts` (off) leave out every attachment with a `charm` or with `motions`
respectively, except the sight lens attachment, logged per gear in the author log.

## Attachment motions and colour changes

`motions` is a table of rows (`Core/Motion.cs`, PLAN §4.16). On an attachment the rows are built-in motions relative to its pose
under its part; on the document they change colours. Fields of a row:

| Field | Default | Meaning |
| --- | --- | --- |
| `trigger`, `hold` | `always`, false | The trigger; `hold` true runs the row while the state it opens holds: `always`, `aim` (to `aimEnd`), `reloadStart` (to `reloadEnd`), `sprint` (to `sprintEnd`), `lowAmmo` (while the clip is below `lowAmmoFraction`); `unequip` ends every state but low ammo. False: the trigger is an event that starts the row. |
| `action` | `spin` | `spin` (about `axis` at `rate` degrees a second), `orbit` (around the rest position across `axis`, `radius` metres, `rate`, from `startAngle`), `bob` (`amplitude` metres along `axis`, `frequency` Hz), `pulse` (scale up to 1 + `amplitude`, `frequency` Hz), `push` (`distance` metres along `axis`, `out` and `in` seconds), `colour` (document rows only) |
| `play` | `loop` | `once` (one cycle; a held row then holds its last pose), `loop`, `pingPong` |
| `speed`, `fadeIn`, `fadeOut` | 1, 0.15, 0.15 | Times the row's own time; seconds of fade when it takes over and hands over |
| `of`, `target` | `player`, "" | Colour rows: a player colour's emissive slots (`player`, its id), an overridden material's glow (`emissive`, its name), an attachment's glow (`attachment`, its id) |
| `length`, `keys` | 1, [] | Colour rows: seconds, and keys `{at, color, ease}` (sRGB, a glow may exceed 1; ease `linear`, `in`, `out`, `inOut` to the next key) |

`axis` is in the attachment's own frame (Unity space, its rest rotation). Conflicts: the `always` rows are the base layer: every one
runs all the time and they combine (offsets add, turns compose, scales multiply, colours mix in row order). On top of it one more
row runs: a running event row interrupts the held states and hands back to the uppermost held state when it is done; the same
event again restarts it; of several held states the upper row wins. Every value comes from `MotionTable` in Core: the plugin builds one per attachment and one per thing a colour row changes,
raises the triggers through the gear's events (Sprint and SprintEnd from the local player's run state, polled while a row listens; the bio tracker's Fire, the scan, from the rising edge of its `m_recharging` flag, the moment the tag goes out)
and applies the result each frame while the gear is held (the code effects' rule); a teammate's gear plays only the events this
machine sees of it. Colour is the glow without the motion x `keep` + `add`, written with ForgeCore `Glow.SetColour`; a material that
did not glow is lit while a row shows (white mask when it has none) and switched off after. A slot without a per-frame path (tint,
attachment colour, flash colour, screen colours) and a character skin's colour rows are logged once as `skin-motion-colour-skipped`.
The editor plays the backend's `motion.sample` frames of the same table (`viewport/motions.ts`); `Mods/ForgeSkin/tests/Backend/MotionTests.cs`
locks the rules. `SkinPack.Validate` rejects what the table cannot play with `bad-motion`.

## Character tab (editor)

The editor's 人物模型 tab (`Editor/src/renderer/character/`) reads a skinned `.glb` with three.js, matches its bones to the
canonical humanoid with the site's own matcher (`Web/src/forge/animation-bone-match.ts`: `matchHumanBones` for the body,
`matchHumanFingers` for the 30 finger joints; a VRM file's own humanoid comes first and the matcher fills only the joints it
does not name, on import and on 重新自动匹配 alike, `autoMatch` in `model.ts`; a joint neither recognises stays empty, a bone serves one joint, and the author
may give any joint a bone or leave it out) and asks the backend how the game will take the match:
`character.check { joints }` (canonical joint to rest position, game axes) returns the joints of `CharacterRig.Required` it lacks
(the hip: the only thing that blocks), the joints the game leaves in their rest pose, whether the model wears its own
first-person arms, which hands reach for the grip, and, for the author only, `RigMap.Check`'s findings as kinds the editor
words itself and whether the body faces backwards.
Spring bones are previewed like charms: `springs.simulate { chain, nodes, strands?, frames }` runs ForgeCore's linked
`ChainPhysics.cs` with the document's own `SpringChain` (its `Spec()` is the preset with the author's values; its `Limits`, per strand per bone, are the source model's joint ranges (`SpringLimit`: a bare number in the file is a cone of that many degrees about the bound direction; an object a cone, hinge or spherical limit about its own centre, centre and axis in the bone's own space), which each node passes on as `limit` and `Chains.Bind` takes through `SpringChain.Limit`; a chain without them bends by its preset) on the anchor bone's
path for a preview motion (`viewport/motion.ts`, shared with the charm preview) and returns node positions per frame;
`springs.presets` gives each kind's starting values. Exporting a character pack is not wired yet.

The motion row under the preview plays moves the way the game does. A clip plays on a hidden canonical body, the skeleton the
action file carries, and the model copies that body's pose every frame (`character/clips.ts`).
`character.links { descriptor, bones, fingers }` returns, per canonical joint, the link the plugin copies with (`CharacterRig.Links`
on the model's own rest positions: `toward`, `from`) and whether `PoseSolver.Skipped` leaves it out; it also returns the reaches of
`HumanRig.ArmReach` the game keeps as `[upper, lower, end]`. `character.check { joints }` says how the game will take a match:
`missing` (the required joints without a bone, the only thing that stops export), `unposed`, `reach`, `arms` and the rest-pose
`notes` the panel words for the author. The copy is
the site's port of `PoseCopy`, `Web/src/shared/render/imported-skin-pose.ts` (`createSkinPose`; its optional `reach` bends those
limbs as `LimbReach.Bend` does). While a move plays, the springs run through the same frames (`simulate(motion, clip)` in
`character/model.ts`). With no move or preview motion they run 8 s held still from the bound pose, so hair and skirts drop under
gravity and come to rest as in the game; the last frame then holds.

The clips are listed in `character/motions.json`: game player actions by name in the site's `player-actions.json`, plus Mixamo
clips from `Mods/ForgeEmote/Assets/Clips`. `pnpm ts Tools/Models/stage-skin-motions.ts` copies them into the
editor's `motions` folder beside `character` (not in Git), and the editor bundles that folder. `build-editor-release.ps1` runs the copy before
packaging. A clip that has not been copied is hidden from the row.

## Weapon inspect motions

An inspect motion is one file, `Core/inspect/<motion>-<gear>.json`, keyed frame by frame for that one gun. Its keys say what the
picture shows: where the gun is in the camera, where each wrist is and how it is turned, how far every finger joint is bent,
where each moving part is. Playing it is reading between the keys (`InspectClip`, `Core/InspectClip.cs`): nothing is solved,
corrected, fitted to the gun or replaced. Inspect never plays the game's reload and never touches ammunition.

**Which gun plays which motion.** `Core/inspect-table.json` names the kind of every gun of the game by offline gear id
(`compact`, `rifle`, `pistol`, `revolver`, `highcal`, `shotgun`, `long`, `heavy`, `knife`, `bat`, `hammer`, `spear`); anything
else in the hands is of kind `item`. Every gun has its own files: a motion names its gun (`"gear": [<id>]`) and is called
`<motion>-<gear>`, keyed on that gun's own hold, parts and length; the same motion on another gun is another file. A gun's pool
is every motion that names it (or, for `item-look-release`, its kind through `"kinds"`), and each press plays one of them at
random, never the one just played while there is another. The table's `"looks"` names each kind's look by stem
(`"rifle": "rifle-look"`): a gun plays `<stem>-<gear>` as its look. A gun that lacks a part the motion needs does not play it
and logs that once. A gun or melee weapon the table does not name plays the look `"default"` names (`item-look-release`, which
needs no part), logged once as not in the table; an item the table names plays its own `item-look-release-<gear>`.

**When the plugin reads them.** The plugin's own motion files are embedded, and at load it reads only the table and the start of
each file (its `"kinds"` and `"gear"` keys, which lead the file). A gun's motions (and the default look) are read when it is
equipped, and those of the gun before are let go; a teammate's motion this machine has not read is read when it arrives. A file
that does not read is logged once as `skin-inspect-failed` when it is first needed. A pack's motions are read when the pack is found.

**Pace and this machine's overrides.** `"pace": { "<kind>": 1.2 }` in the table plays that kind's motions faster or slower
(default 1, the motion as traced, with a positive representable playback clock). `BepInEx/config/ForgeSkin.inspect.json`, read once as the plugin loads, changes
two things on this machine: `{ "disabled": ["<motion id>", ...], "pace": { "<kind>": 0.9 } }`. A disabled motion leaves every
pool (a teammate playing it is still shown); a pace replaces the table's for that kind. The log says what the file changed;
a file that does not read is refused whole with the fault, and the built-in settings stand. Teammates see the motion at their
own machine's pace.

**Loops.** A looping motion is drawn from the weapon's usual inspect pool. `"loop": [from, to]` (seconds) repeats that stretch.
The keys at `to` should show what the keys at `from` show. The inspect key is ignored during playback. Firing, aiming,
reloading and sprinting start the usual return to the live hold. For looping clips these actions freeze the current phase and ease back over 0.90 s. Switching releases the outgoing item immediately and applies the 0.90 s inspection offset fade to the incoming item's native hold. The loop's
cues sound each time round. Teammates see the motion once through.

**A skin pack's own motions.** A pack may carry motions as `inspect/<id>.json`, the same files as `Core/inspect` (the editor
packs every `inspect/*.json` beside the project, refusing one that does not read with `bad-inspect`). The plugin reads them
when it finds the pack, exactly as it reads its own: the same checks, the same pools by `kinds` and `gear`, no pack-only
rule. A file that does not read, or whose id another pack or the plugin already has, is logged once and not played. An
`inspect.json` of an older pack is not played, said once.

**Melee weapons** have per-weapon files like the guns: `knife-{look,flourish,pass,sight,toss,twirl}`,
`bat-{look,balance,palmtap,pass,toss,twirl}`, `hammer-{look,check,spin,tap,toss,twirl}` and
`spear-{look,javelin,raise,swing,thrust,twirl}`, each `-<gear>`. A free weapon turns only in the plane it lies in on the palm,
lifted off it, over an easy open hand; the fingers open after it has left and close after it has landed. The hammer and the
spear stay in both hands: while a hand is loosened it is keyed in the view, backed off the shaft, and the weapon turns about its
shaft and slides along it. Most melee motions carry a `head` track that tips the view while the weapon is up.

**Spaces.** The view is the item camera's as the motion starts: metres, x right, y up, z ahead of the eye. The gun's own space is its transform's (bore along z,
top y). A turn is a quaternion `[x, y, z, w]` or three angles in degrees `[x, y, z]` as Unity's Euler has them (y turns the
muzzle to the right, x tips it down, z rolls the top to the left). A hand's pose is its wrist's place and its palm's frame: -x
from the wrist to the middle knuckle, +z toward the thumb, the palm facing -y on the left hand and +y on the right.

**The file.** Strict JSON (no comments; an unknown property is refused with its name):

```json
{
  "gear": [4],
  "fov": 50,
  "ref": { "video": "<clip folder>/<clip>.mp4", "from": 0.1, "gear": 4, "mirror": false },
  "parts": { "mag": { "nodes": ["@mag"] }, "handle": { "nodes": ["Charging_Handle", "Bolt"], "pivot": "node", "optional": false } },
  "gun":  [ { "t": 0 }, { "t": 0.7, "pos": [-0.06, -0.08, 0.27], "rot": [35, 80, -25] }, { "t": 8.2 } ],
  "off":  [ { "t": 0 }, { "t": 0.7, "in": "mag", "pos": [-0.077, -0.055, -0.05], "rot": [-0.4, 0.4, 0.81, 0.15],
              "fingers": { "thumb": [0.2, 0.3, 0.3], "index": [0.5, 0.6, 0.4], "middle": [0.5, 0.6, 0.4], "ring": [0.5, 0.6, 0.4], "little": [0.5, 0.6, 0.4], "spread": 0.5, "oppose": 0 } },
            { "t": 8.2 } ],
  "grip": [ ... ],
  "move": { "mag": [ { "t": 0 }, { "t": 1.0 }, { "t": 1.6, "pos": [0, -0.15, 0] }, { "t": 8.2 } ] },
  "cues": [ { "t": 1.0, "cue": "mag-out" } ]
}
```

- `fov`: the vertical field of view the motion is traced and played in, degrees. Leave it out: every motion then shares the
  inspect view (58.7 degrees, `InspectClip.ViewTanHalf`), which the plugin widens the item camera to while a motion plays and
  the trace tool renders with. A reference's own field of view cannot be read off its picture, and it need not be: a trace
  matches where things are on the screen, and the gun's distance (`pos` z) is what sets its size there. Write `fov` only for a
  reference whose picture cannot be met otherwise (a hand at the frame's edge that our arm cannot reach at 58.7), and say so
  to whoever merges the motion.
- `itemFovScale` is an optional track of `{ "t": seconds, "scale": multiplier }` keys. The multiplier acts on the tangent
  of half the item camera's vertical FOV at the start of the motion. A per-gear entry can override this track. A clip with
  this track authors its own opening and closing, so the plugin only blends it back to a scale of 1 when the motion stops early.
- `placementXY` is an optional track of `{ "t": seconds, "xy": [right, up] }` keys, in metres in the rendered item view.
  Use it when the whole rendered rig was translated for framing. The item projection composes the translation in view space,
  leaving the view matrix live as the final camera transform changes. The track fades out together with the motion.
- Both view tracks start at 0 and end at the gun track's last second, with a scale of 1 or a placement of `[0, 0]` at both ends.
  Sampling uses the existing shape-preserving interpolation. The world camera and HUD stay on their own paths.
- `interpolation: "linear"` opts a densely baked pose into linear positions and spherical quaternion interpolation.
  View tracks keep their shape-preserving sampling.
- `ref` is read only by the trace tool: the reference clip (a name under the local folder `FORGE_INSPECT_CLIPS` names, or an
  absolute path), where in the clip the motion's time 0 lies (`from`, seconds),
  the gun the motion is traced on (`gear`), and whether the clip is laid over mirrored left to right (`mirror`, for a reference
  whose bolt handle is on the other side than ours).
- `gun`, `grip` (the hand on the grip, the right), `off` (the left) and each `move.<part>` are tracks of keys. A track's `t`
  starts at 0 and rises; the gaps need not be equal. Every track starts and ends on a key with only `t`, which is the game's
  own: the gun in the game's hold, the hand where the game holds it on the gun with the game's fingers, the part at rest. The
  gun track's last key is the motion's length; no other track runs past it. A motion without a `grip` (or `off`) track leaves
  that hand where the game holds it on the gun all the way through.
- `cues`: sound cues by time, named in the table's `sounds.cues` (`toss`, `catch`, `twirl-catch`, `turn`, `settle`,
  `crane-open`, `crane-close`, `cylinder-spin`, `slide-back`, `slide-home`, `mag-out`, `mag-look`, `mag-seat`, `charge-back`,
  `charge-home`, `pump-back`, `pump-forward`, `mag-slap`, `bolt-open`, `bolt-close`); a cue plays the gun's own sound events.

**What a key is written in** (`"in"`):

| track | `in` | `pos`, `rot` are |
| --- | --- | --- |
| gun | `view` (default) | the grip point (where the game's grip hand holds the gun) and the gun's turn, in the view |
| gun | `hold` | that point's move and the gun's turn from the game's hold, about the view's axes (a small nod or shake on the hold) |
| hand | `view` (default) | the wrist and palm frame in the view |
| hand | `hold` | position and rotation relative to the live IK target in its palm frame. A supplied elbow is an offset from the live elbow goal in view axes |
| hand | `gun` | from the grip point, in the gun's axes: the hand goes with the gun |
| hand | a part's name | from that part's pivot, in the gun's axes turned with the part: the hand lies on that part of whichever gun plays the motion, and goes with the part when it moves |
| part | `gun` (default) | the pivot's move from rest in the gun's axes, and the part's turn about its pivot; a part whose node hangs under another part's node goes with that part first |
| part | `off`, `grip` | the pivot and the part's turn in that hand's palm frame: the part is in the hand and goes with it |
| part | `view` | the pivot and turn in the view, free of the gun and of both hands (a round thrown out and flying) |

A hand key written in a frame gives both `pos` and `rot`; a part key may give either. Write a hand that lies on the gun or on a
part in `gun` or that part's frame, never in `view`: then it stays on the gun or the part as they move. A hand may not be written on a part while that part is written in that hand (the file is
refused; write the hand in `view` or `gun` first, then the part in the hand).

**Between the keys.** Between two keys written in the same frame the pose runs on a monotone cubic through the keys (it passes
through every key and never beyond them; a run of keys in one frame starts and stops with no speed). Between two keys written
in different frames both are taken to the view as their frames stand at that moment and blended on a smooth step, so changing
frame without a jump means writing the same pose twice: `inspect_trace.py at <motion> <seconds>` prints every hand and part at
one time as a key of each frame would write it; copy the line of the new frame. Hold a pose by writing it at two times.

**Key density.** Slow passages 10 keys a second, ordinary motion 20, fast motion up to 30; where the reference is 60 fps and
the motion very fast, up to 60. Times are free, so each passage has its own density.

**Fingers.** `fingers` gives the fingers the key shapes (`thumb`, `index`, `middle`, `ring`, `little`; at least one): a finger
it leaves out is the game's own grip at that key, and blends to and from the keys that write it. `hold` prints both hands'
fingers as the game holds the gun in these numbers, to start from; the game's grip turns some joints in ways a key cannot say
(the line says by how many degrees), so a finger written from those numbers is near the game's, not on it. Each finger's three
joints run from the knuckle outward, each 0 (as at rest:
straight, a little curled) to 1 (as far as that joint bends: knuckle 90 degrees, middle joint 110, tip 80; the thumb 45, 60,
80), with `spread` (the thumb's root out in front of the palm) and `oppose` (the thumb turned to face the fingers), 0 to 1.
`"splay": [index, middle, ring, little]` turns each of the four fingers sideways at its knuckle, in the palm's plane: 1 is 30
degrees toward the thumb, -1 is 30 degrees toward the little finger, 0 (or no `splay`) as at rest; a straight index finger laid
along the frame is aimed with it. The arms' fingertip segment is short (28 mm on the index finger), so the tip joint's whole
80 degrees moves little in the picture; the middle joint and the knuckle carry a finger's shape. A
key without `fingers` has the game's own grip; between such a key and one with fingers the hand blends from one to the other. `"weight"` in `fingers` (0 to 1, default 1) is how much of the shape shows over the game's own grip at that key.
A hand track can instead use sampled canonical turns. Write `fingers.turns` as 15 XYZW quaternions, thumb to little finger and knuckle first, and `fingers.weights` as five shares from 0 to 1 in the same finger order. Each share blends the sampled turns with that finger's live grip. Use one representation per hand track.

**Per gun.** A file several guns share says what differs for one of them under `"per"`, by gear id; nothing is fitted, every
number is the author's:

```json
"per": {
  "42": {
    "fov": 62,
    "gun": { "pos": [0, -0.01, 0.06], "rot": [0, 4, 0] },
    "off": { "handguard": { "pos": [0, 0, 0.03], "rot": [0, 0, 5], "fingers": { "index": [0.5, 0.6, 0.4] } },
             "view": { "pos": [-0.01, 0, 0] } },
    "grip": { "gun": { "pos": [0, 0.004, 0] } }
  }
}
```

`gun` moves and turns every key of the gun track that is not the game's hold: `pos` is added to the key's (the view's axes:
z pushes a long gun away, pulls a short one in), `rot` is laid on the key's turn in the view. `fov` is that gun's view in place
of the file's. `grip` and `off` name the frames that hand's keys are written in (`view`, `gun`, a part of the motion): every key
of that hand written in that frame has `pos` added and `rot` laid on in that frame's axes, and the fingers `fingers` names
replace the key's (the others stay the key's; a key with no fingers gets only these). A frame none of that hand's keys is
written in is refused. A hand key written on a part already lies on that gun's own part (its pivot on that gun), with or
without `per`; a gun without the part does not play the motion and logs it once. The plugin plays `For(gear)` of the motion;
teammates' bodies, sounds, length and number are the file's.

**The head.** `"head": [ { "t": 0 }, { "t": 0.6, "pos": [0, 0.02, 0], "rot": [-8, 5, 0] }, { "t": 2.4 } ]` moves the eye
against the view the motion started in: `pos` in metres, `rot` as any turn (x negative looks up, y positive to the right);
a key with only `t` is the game's own view, and the track starts and ends on one. The keys run on the same cubic as the other
tracks. Every other track stays written in the starting view, so where the reference's camera lifts or drops, write that
here and leave the gun and the hands where they are; the trace draws what the moved eye sees. In game the head track moves the
first-person camera through the offset the game's own item animations use (`FPSCamera.ItemAnimationPosition`,
`ItemAnimationRotation`) and takes it off when the motion ends. Teammates do not see it: the look direction the game sends is
the player's own.

**Elbows.** The arm is bent by IK from the shoulder to the wrist the key gives; the elbow goes out of the picture, to the
hand's own side and down. `"elbow": [x, y, z]` on a hand key gives another point in the view for the elbow to bend toward. The
arm is about 0.55 m long: a wrist written farther than that from its shoulder is not reached, and the trace tool warns.

**Parts.** `parts` names each moving part and the node names it is found by on a gun, the first the gun has (names differ
between guns: list every spelling). `"@mag"` is the magazine's mount, `"@sight"` the sight, `"@round"` one round the look adds:
a copy of the magazine's top round, standing at the shell-eject point, hidden until a key says `"show": true` and hidden again
at its last key. `pivot`: `centre` (default, the middle of the part's meshes) or `node` (the node's origin: a hinge, a
cylinder's axis). `follow` names another declared part whose complete gun-space transform the follower shares. Followers have no independent movement keys. A following `@round` can still key visibility. `optional`: a gun without the part still plays the motion, without that part's moves. `carrier`: only those
children of the node that are or hold another part of the motion move with it. What the format carries:

- A round apart from the gun: `@round` written in `gun` (standing at the port or anywhere on the gun), in `off` or `grip`
  (between the fingers), in `view` (flying), changing between them from key to key.
- A magazine pulled, taken out of the picture and seated again: `@mag` written in `gun` for the pull, then in `off` while the
  hand carries it (the hand's own keys take it out of the picture and back), then in `gun` again.
- A charging handle, bolt or port cover opening and closing: a part by node name, moved or turned in `gun`. A gun with no such
  node does not play the motion and logs once (`optional` parts aside).

**Authoring and checking tools.** The offline tools (tracing, the offline render that matches the game's frame, reports,
comparison with game captures, the library importer, the authoring library) and the in-game steps (the plugin's author entries,
hot reload, screenshots, takes) are documented in [tools/README.md](tools/README.md) (reference) and
[tools/GUIDE.md](tools/GUIDE.md) (step by step).

**Runtime notes.** Runtime and Backend both use the Core playback and arm solver, so the offline tools pose exactly what the plugin
plays. A hand key beyond the arm's reach stops at full reach; the plugin logs `skin-inspect-reach-short` once per motion and hand
with where and by how much. A clip that does not read is logged as `skin-inspect-failed` and not played. A fully hold-relative
motion can set `followHold: true` to retain the live holder's sway. Key held parts in `grip` or `off` and seated parts in `gun`.
The `air` frame declares a bounded airborne interval between release and return keys. After the native holder finishes, Inspect
drives its wrist targets and the native FinalIK elbow goals, limiting the wrist to the measured chain length before attaching
parts. The holder's late step applies the fingers after the skin's grip, before Unity skins the arms. The lens is set before the
game generates the matrices, then Inspect composes framing with both shader matrices. An unkeyed melee off hand keeps its starting
reach and bend relative to the live shoulder; its fingers keep their native motion. A motion plays as written against the game's
own hand: a worn character's hand that does not fit the parts is not adapted or measured.

**Tests** (`tests/Backend/FormatTests.cs`): `InspectMotions` reads the table and every shipped motion as the plugin does,
checks each starts and ends in the game's hold and that a broken file, an unknown kind and a bad override are refused, and that a
wrist beyond the arm's reach stops at full reach with its held part and is reported by the audit;
`InspectMeshMeasuresHowFarAPointLiesOffAPart` builds a round as a closed mesh, moves it as a frame moves a part and checks the signed distances outside, inside and past its end, also with the mesh wound inside out, and that the clip's summary keeps each run of rows a tip lies outside 0 to 1 mm;
`PackRoundTrip` carries a pack's own motion.

## Other packages on the same gun

- A gun whose model a package mounts with ForgeCore `GunMount` (EnergyLab's guns, Workshop gun models) is not skinned:
  `GunMount.Of(holder)` names it, and `GunMount.Mounting` puts a skinned gun back to its own look before the mount reads
  its poses and hides its parts. Part mounts (`GunPartMount`) are not excluded; a skin and a mounted part share the gun.
- Gear icons: ForgeSkin redraws only the icons of gear whose skin or colours changed; a
  package that supplies its own icons (`GearIcons.Supply`) draws them again itself.
- Ejected casings: ForgeSkin appends its own pools after the game's in `WeaponShellManager.SetupPools` and points a skinned
  gun's casing type at its pool while it ejects; ForgePerformance's casing limit counts and drops those casings like the
  game's, before any casing is taken from a pool. `Shells` holds a reference to each pool it builds and stores into the
  game's pool array with the collector's write barrier (`Shells.Put`): the game runs the incremental collector, and an
  Il2CppInterop array indexer store alone lets it free a pool the array still points at. A slot without a pool of ours
  points at one of the game's pools, never at a pool that was not set up.
- ForgeSkin installs no patch on a method another package patches; shared game events come from `GameHooks`.

## Build

Paths are the repository's (`Mods/ForgeSkin/...`). In the public mirror (`NAinfini/GTFO-Forge-Mods`) the package folders sit at the
root, so drop the `Mods/` prefix (`ForgeSkin/ForgeSkin.csproj`, `ForgeSkin/tools/package_release.py`). Run the commands from the
repository or mirror root.

The plugin needs a BepInEx profile of GTFO (the build references its BepInEx, GTFO-API and game interop assemblies); without
`-p:GTFOBepInExPath` those references do not resolve:

```
dotnet build Mods/ForgeSkin/ForgeSkin.csproj -c Release --artifacts-path artifacts/dotnet -p:GTFOBepInExPath=<profile>/BepInEx
python Mods/ForgeSkin/tools/package_release.py --artifacts-path artifacts/dotnet --output <folder>
```

The pack reader (`Core/`) is compiled into `ForgeSkin.Plugin.dll`; the zip holds that one DLL, `lang/` and the metadata.

The build also compiles ForgeCore, which embeds self-made media: the three sights' meshes and textures
(`ForgeCore/Assets/Sights/*.forgemesh` and `*.t<index>.png`) and the effect bundle (`ForgeCore/Assets/Vfx/forge-vfx.bundle`), each folder
with its `LICENSE.txt`. The mirror carries them. This repository's Git does not track them (local media of the maintainer's machine, put
into the mirror by `export-mirror.ps1`); a checkout without them stops with an error naming the missing file, and
`-p:ForgeModsRoot=<a Mods folder that holds them, trailing slash>` points the build at a folder that has them.

The release bytes (`ForgeCore.dll` of the Thunderstore package) come out identical from the mirror when the clone sits in a folder
named `Mods` (`git clone https://github.com/NAinfini/GTFO-Forge-Mods.git Mods`; `Directory.Build.targets` maps the checkout to a fixed
prefix, and `CallerFilePath` strings carry `Mods/...`), on Windows with Git's default CRLF checkout of the sources and the mirror's
`.gitattributes` keeping `*.json` LF (embedded resources). Any other folder name or an all-LF checkout builds a working plugin whose
bytes differ.

The editor (`Editor/`) needs the .NET 10 SDK (`pnpm start` builds `Backend/` itself), Node 26.5.1 or newer and pnpm 11 (the
versions in the repository root `package.json`), and builds the same way in this repository and in an export (the mirror and the
friend's repository, `Mods/Release/README.md`). It needs no BepInEx profile and no local media. `pnpm install` and the first
`pnpm start` download Electron, so the machine must be online then:

```
pnpm install --frozen-lockfile    # in Editor/, its own lockfile; nothing above Editor/ is read
pnpm lint                         # eslint and tsc; also writes src/renderer/generated/skin-document.ts from the backend (builds it)
pnpm start
```

The editor imports site code from `Web/src` by relative path (the character editor and the model import use it), so an export root
holds a `Web/` folder beside the package folders: the transitive closure of those imports (about 36 files of shared site modules,
among them `Web/src/forge/generated/wire.ts`), which `export-mirror.ps1` writes whenever it exports ForgeSkin. Without it `pnpm lint`
fails with "Cannot find module '../../../../../Web/src/...'" and `pnpm start` cannot bundle the renderer. The editor also reads
`ForgeCore/Visual/Data/fx-programs.json` and `ForgeCore/Visual/tools/shaders/ForgeFxPrograms.hlsl`, so ForgeCore sits beside ForgeSkin.
The dev server takes port 5190 (`FORGESKIN_DEV_PORT` sets another). Every npm package that code imports (`zod`, `i18next`, `fast-png`,
`three`, `@gltf-transform/core`, `@gltf-transform/extensions`) is declared in `Editor/package.json`, resolved from the editor's
own `node_modules` by `paths` in `Editor/tsconfig.json` (type check) and `resolve.dedupe` in `Editor/vite.renderer.config.ts`
(bundle); a new package in that code goes into all three, and `export-mirror.ps1` fails when one is missing from `package.json`.
In this repository the site's `Web/src/forge/generated/wire.ts` must exist first (`pnpm generate:ephemeral` in the repository root);
an export carries the copy it found. `pnpm make` and `pnpm package` need the folder `tools/build-editor-release.ps1` stages
(`FORGESKIN_PUBLISH_DIR`).

## Adding packs

- Put `.forgeskin` packs in `BepInEx/ForgeSkin/skins` (`ForgeSkin.Format.SkinFolders.Skins`), wherever the DLL is installed
  (a mod manager puts it in `plugins/NAinfini-ForgeSkin/ForgeSkin/`); the editor installs there, and `active.json` there
  picks the skin per target. ForgeSkin 1.1.0 and earlier used `BepInEx/plugins/ForgeSkin/skins`; the editor moves what it
  finds there (`Backend/OldSkinMove.cs`), the plugin only reads the new folder and, while skins are left
  in the old one, says so in the picker (a player's state, not an error).
- Or ship a mod folder directly under `BepInEx/plugins` with a `forgeskin.forge` marker (`SkinPacks.Marker`) listing its packs,
  one path per line relative to that folder; blank lines and `#` comments are skipped. Only the marker directly inside a mod
  folder is read: a marker in `plugins` itself or a folder deeper (a zip with a top folder unpacked as it is), and a pack in
  `plugins` itself or in a mod folder without a marker (and not registered by code), log `skin-pack-misplaced` with the path,
  at each full scan.
- Or call `ForgeSkin.Plugin.SkinPacks.Register(path)` from your plugin's `Load`.

Packs of one mod may keep the files they share once, in a store beside them (`pack.exportMod` writes it): a zip
`<name>.forgeskinshared` (`SkinPack.StoreExtension`) whose entries are named by their content's SHA-256 plus extension, and in each
pack a `shared.json` (`SkinPack.SharedName`, `SkinPack.SharedIndex`: `{"store": "<file name beside the pack>", "entries":
{"<path the manifest names>": "<store entry>"}}`). The manifest is unchanged; `SkinPack.Open`/`ReadBytes` take a path from the
pack first and from the store when the pack lacks it, so every reader sees one pack. A missing store is `missing-file`, a bad
index `bad-shared`. `SkinPack.SharedKey(path)` (`"<store path>|<entry>"`, null for the pack's own file) is how the plugin uploads
a stored texture once for every loaded skin naming it. A pack without `shared.json` holds all its files, as before. A pack that
uses a store cannot be copied alone (`SkinPack.UsesStore`): `pack.install` and `assets.apply` refuse it with `split-pack`.

A pack the reader refuses is not loaded and logs `skin-pack-rejected` with the reason code of `SkinFormatException`
(`bad-audio`, `bad-image`, `bad-mesh`, `missing-file` and the others).

A MetallicSmoothness texture is in the game gear shader's layout (`Cell/Player/CustomGearShader`, as the game's own gear
textures): metallic in R, smoothness in G. A material's or attachment's glow (`EmissiveColor` x `EmissiveIntensity`, effect
flashes, unlit pictures) is in "as itself" units, as the editor previews it; it reaches the game's `_EmissiveColor` times
ForgeCore `ColourSpace.EmissionPerUnit` (0.01, the gear shaders' measured emission gain, the one glow unit) for white; its colour is sRGB like every skin
colour, and ForgeCore `ColourSpace.Glow` (`Glow.Value` in game) works out the value so the shader gets the picked hue whether the property is `[HDR]` (set as it
is) or a plain colour (Unity converts it from sRGB). With no `EmissiveColor` the intensity scales the game material's own glow colour.
A display's screen (`Cell/Player/Display_GearShader`, the Bio Tracker's, the C-foam launcher's and the sentries') glows in that
screen's own units instead (Core `MaterialParams.DisplayGlow`, the one rule of the plugin's `SkinnedGear.Params`, `assets.apply`,
the Skins export and import, and `preview.weapon` through `DisplayFromGame`): intensity 1 is the game material's own
`_EmissiveColor` (its linear Rec.709 luminance, so a blue hue is not drawn dimmer than a green one), the skin's colour gives only the hue, the alpha (the shader multiplies it
in) stays the game's, and `emissiveEnabled: false` is ignored there and logged once, since the screen's picture is the game's
information. Its `_Color` tint does not exist on that shader and is reported like any missing parameter.
A game material that glows through a glow picture it does not hold, the shader's default for that slot being black (a display's
screen, `Cell/Player/Display_GearShader`, whose picture the game's GUIX camera gives it at run time), comes from `preview.weapon`
with `glowPictureMissing`; the 3D view shows no glow on it unless the skin gives it a glow picture (its own texture, a livery or
an emissive layer), so the screen shows its albedo instead of a flat light.

A texture set straight on a material (a material's, a wear stage's or an attachment material's, not a layer atlas) is a
PNG, a JPEG or a precompressed DDS (`Mods/ForgeCore/Visual/Core/Dds.cs`), told apart by its header: a standard DDS with the DX10 header, BC1 when
opaque or BC3 with alpha and for normal maps (DXT5nm), sRGB in the DXGI format, Unity's full mip chain with rows from the
bottom, both sides multiples of 4 up to 16384 (the texture side Unity's Direct3D 11 takes). The editor writes every such texture as `textures/<name>.dds` only (a PNG
when a side is not a multiple of 4) and the manifest names that file; a layer atlas must stay a PNG or JPEG (`bad-image`
otherwise). A layer's frames are its `TargetRect` region at full size, or, where they would not fit a 4096 atlas
(`PackBuilder.AtlasLayout`), smaller by one scale for both sides (never larger, `bad-atlas`); the plugin copies a full-size
frame with `Graphics.CopyTexture` and stretches a smaller one onto a region-sized RenderTexture with `Graphics.Blit` first. The plugin uploads a DDS as it is after checking its header, sizes, mip count, block length and sRGB against
the channel (`bad-image` when any is off), and decodes a PNG or JPEG as before. The document schema stays 1, so packs made
with PNGs still load; ForgeSkin 1.0.3 cannot read a pack with DDS textures.

Albedo cap. A gear albedo brighter than the game's own ceiling (linear about 0.46, the 90th percentile of the brightest channel
over the game's 125 gear albedo textures) is what makes inspect blow out to white or shift colour when the gun fills the screen.
Smoothness and metal, lights, exposure, the flashlight, indirect light, bloom, fog, reflection intensity, emissive and the shader
are not the cause (each tried in game); do not chase them. The blow-out belongs to the deferred gear shaders, so `pack.build` caps
the albedo of materials drawn into the G-buffer only (`Precompress.CapsAlbedo`, the one condition; the editor's is `capsAlbedo`
in `viewport/textures.ts` on the same data): a game material whose `preview.weapon` kind is opaque or cutout (CustomGearShader,
GearShader, Display_GearShader, BlendHS and the like); forward ones (light cones, decals, glass, lenses) keep theirs; a material
the game reading does not name is capped and listed once in that build's log. Attachments are drawn on a copy of the gear's
material and are capped, except an unlit or hologram one, whose picture is its glow. It is applied once, before the PNG is cached
(`Precompress.CapAlbedo`: material, wear-stage and attachment albedo textures and albedo layer atlases): per pixel in linear light, m = max(R,G,B); above K = 0.6 C,
m' = K + (C - K) tanh((m - K) / (C - K)) with C = 0.46, and R, G, B scaled by m'/m; alpha untouched. `Precompress.AlbedoCap` is
in the texture cache key; change it with the curve. The plugin does not touch built packs, so a pack built before the cap keeps
its albedo until it is rebuilt. `pack.adopt` undoes the curve on those textures and frames (`Precompress.UncapAlbedo`, a
brightest channel at the ceiling or above back to 1), so the work builds to the same pixels instead of a second cap. The editor preview applies the same curve in the shader to the skin's own albedo
(`viewport/textures.ts` `capAlbedo`, constants written there and in `Precompress`, each naming the other).

A reload reads and checks each pack's manifest only. A skin's files are read when a gear first wears it (`Skins.Ready`):
a worker thread reads the zip, the SFM1 meshes and checks the precompressed textures, the main thread builds the meshes and the
audio library and queues the textures on ForgeCore: a precompressed one on `Images.QueueRaw` (uploaded as it is), any other
on `Images.Queue` (decoded and compressed in the game). Until every skin a gear wears is loaded the gear keeps its look and waits; a picture,
mesh or sound that does not decode rejects the pack then (`skin-pack-rejected`), and a pack whose file changed since its
manifest was read is read again first. A loaded skin stays while a level runs (`Skins.InLevel`, from `Generating` to `AfterLevel` or the lobby); outside one, a skin no gear shows or waits for is freed after 30 s (`Skins.Release`), except a character the local player picks or a teammate's look names, kept while they do (`Characters.InUse`); a replaced
or removed one as soon as no gear shows it.

## Logs

Errors go to `BepInEx/LogOutput.log` through ForgeCore `Log` under their registered codes. With `Development` on, the plugin
also writes `BepInEx/ForgeSkin/forgeskin.log` (`<UTC time> info|warn <message>` per line, cleared at launch), which the editor reads
as its game feed; with it off no file is written and info lines are dropped. Each skin applied lists every renderer slot
of the gear: `swap <path>[slot] mesh '<mesh>' <material>#<id> -> <look>` (with `(skin target '<name>')` when the slot took
the look through the material object it shares with a matched slot, or through its mesh name) or `kept ...: no skin target
'<name>'`. A material override covers every slot showing that material object, as in the editor.

## Editor control by an AI agent

Started with `--ai-control` (optionally `--ai-control=<port>`, 1024 to 65535, default 9333) or with the environment variable
`FORGESKIN_AI_CONTROL` (a port, or `1`), the editor opens the Chromium DevTools protocol on 127.0.0.1 only and offers the
structured interface `window.forgeAI`; without either no port is open and `forgeAI` does not exist. An invalid port is ignored
with one `ai-control` line in `GTFO_UserData/logs/app.log`. The flag is read before the app is ready and has no effect on the
Squirrel install, update and uninstall runs. The editor has no single-instance lock, so close an editor that is already open
first (two copies share one data folder). All three copies run the same compiled code (the flag is read in `Desktop/shell/aiControl.ts`, the
interface is an ordinary renderer module loaded on demand); an installed copy starts with
`%LocalAppData%\ForgeSkin\ForgeSkin.exe --ai-control` (Squirrel's launcher forwards arguments), a portable copy with
`ForgeSkin.exe --ai-control`, a source run with `pnpm start -- -- --ai-control` in `Editor/`. In this mode the window also keeps
rendering when covered or minimized (`backgroundThrottling` off). Every file dialog is the system's: the main process asks for
paths through one function (`pickPaths` in `Desktop/shell/dialogs.ts`), and since a protocol client cannot drive the system's dialog, an agent
answers the next dialog beforehand with `forgeAI` `pickNext {paths}`; that dialog then does not open, and nothing is shown in the
window for it.

`Editor/src/renderer/aiControl.ts` is the interface: `forgeAI.state()`, `command(name, args)`, `patch(ops)`, `get(path)`. Every
call answers `{ ok: true, ... }` or `{ ok: false, code, message }`. It adds no logic of its own to the document: commands call
the store and livery actions the UI calls (`edit`, `addLivery`, `addLayer`, `duplicateAttachment`, `importMesh`, `applyToGame`,
...), so validation, one undo step per command and autosave are the UI's. `patch` is generic over the skin document (paths with
`key=value` array selectors; set, add, remove, merge in one edit), so a field or layer kind added to the document needs no
change in `aiControl.ts`; a new command is added only where the UI has an action with no document-field equivalent (placing a
decal by UV, the camera, a render, the UV islands). `command('help')` lists every command with its arguments, and the command
table, paths and reason codes are in [AI-GUIDE.md](AI-GUIDE.md), the agent's operating guide (that file also holds the UI route:
screen map, main flow, file handling, limits).

## Skins library interop

`Backend/SkinsFormat.cs` reads and writes the skin group format of the Skins library (food-Skins; format and source at
git.takina.io/gtfo/skins): `manifest.skingroup.json` plus `*.mattarget.json`.

- Backend method `skins.import { manifest, root, weapon?, lang }` writes one project per gear the group names into
  `root/<item id>/<skin id>.forgeskinproj` (the editor's autosave folders), texture macros as PNGs in `<skin id>.textures/`
  beside it (deleted with the project). Gears come from `filterGroups` (and the legacy flat `filters`, one more group):
  `OfflineGearPersistentID` → `SkinTarget.GearId`, `ItemPersistentID` → `SkinTarget.ItemId`, type as name or number.
  A material target goes to every gear that has its material and whose game texture names (`SkinsFormat.Materials`:
  shader and slot → texture name per material, read from the game files) fit its `match_groups` / `matchGroups` /
  `texture_names`; the first fitting target of a material wins, as in Skins. A group naming no gear returns
  `needsTarget` and writes nothing until a `weapon` is given. A `*.meshtarget.json` (`mesh_name`, `material_variants`, `path`
  to a Unity AssetBundle beside it, `asset_path`) becomes a part layout `mesh` on every model of the group's gears that a plain
  renderer draws with that mesh name (and, with variants, that first material; `SkinsFormat.Models`), the first target of a
  model winning as in Skins: `Unity.ReadBundleMesh` reads the mesh the way `AssetBundle.LoadAsset<Mesh>` names it (container
  path, or file name with or without extension, ignoring case) and it is saved as SFM1 in `<skin id>.textures/meshes/`. A mesh
  of several submeshes becomes one piece drawn with each of the node's materials (noted). The result's `notes` (`SkinsNote` kind, skin, what, count)
  list everything left out or changed; the editor words them by `skinsNote.<kind>` (`ui/SkinsReport.tsx`).
- `pack.exportMod { …, format: "skins", gunPack }` writes the built packs as one group (`gunPack`, one pack per gear) or one
  group per pack. Item skins are skipped, a material's last override is written (the plugin uses the last too), material
  targets name the gear's texture names where another gear of the group has a material of that name, a BlendHS material
  with a picture gets `shader: Cell/Player/CustomGearShader` and macros for the slots the plugin fills, an emissive
  texture writes `_EnableEmissive`. `dropped` carries the same notes.
- `pack.exportMod { …, readme? }`: `readme` is the path of a Markdown file that becomes the mod's README.md (the packs' credits
  are added after it); without it the README is generated from the name, the description and each distinct skin name.
- `project.listAll { root }` lists every item's skins for the export dialog.

## Editor main process and the desktop shell

`Desktop/shell/` (README there) is the main-process and preload code every desktop app of ours shares: the backend process
(`Backend`: spawn, one JSON line per message, restart after a crash, `dotnet build` first in a checkout), the data folder and
its move, the Squirrel update check, system dialogs with `dialog:preset`, `--ai-control`, `app.log`, the window's recovery,
the frameless window's title bar (name, icon, window buttons) and the local file protocol. `Editor/src/main/main.ts` is a thin entry: it calls `createShell` with ForgeSkin's settings (folder
names, backend paths and arguments, `FORGESKIN_AI_CONTROL`, the update feed, the `sf` protocol and its file types) and keeps only
what is the skin editor's: the write whitelist (`writable`), the file and profile watches, the hidden card window, plugin staging
and the window's title and icon. The preload spreads `shellBridge()` into its own `window.forge` object and calls`nmountWindowChrome()`; the editor's own top-bar controls (help, settings, export) sit in the title bar's slot (`ui/TopBar.tsx`). Vite and tsc reach the
shell by relative import (tsconfig `paths` maps `electron` for it); `Mods/Release/export-mirror.ps1` exports `Desktop/shell` with
ForgeSkin and cuts one `../` off those imports.
## Editor data folder and editions

`Desktop/shell/dataDir.ts` (the desktop shell shared with other desktop apps; ForgeSkin passes its folder names and data markers in `Editor/src/main/main.ts`) is the only place that decides the data folder; the backend gets it as `--data-dir`, and the
app log, dialog memory, write checks and the window (`app:dataDir`) ask `shell.dataDir()`. `scripts/gen-types.mjs` runs the
backend on a throwaway folder. The edition comes from where the app runs:

| Edition | Recognised by | Default data folder | Updates |
| --- | --- | --- | --- |
| dev | not packaged | `Editor/GTFO_UserData`, fixed | none |
| installed | exe in `<install>/app-<version>/` | `Documents\ForgeSkin` | Squirrel feed |
| portable | packaged, anywhere else | `GTFO_UserData` beside `ForgeSkin.exe` | none, no Squirrel start-up handling |

Settings → data folder picks another folder (installed and portable). The choice (`dir`) and the folders the data was
moved out of (`former`) are kept in `data-folder.json`, never in the data folder: the installed copy's in its Electron
profile (`%AppData%\ForgeSkin`), the portable copy's beside `ForgeSkin.exe`, where a folder inside the exe's folder is
written relative to it, so a portable folder copied elsewhere still finds its data. `moveData` stops the backend and file watches, copies, checks that every file arrived with its size, switches,
then deletes the old folder; on failure it removes its copy and the old folder stays in use. An empty or new folder takes
the copy, a folder that already holds ForgeSkin data (`settings.json`, `autosave/` or `logs/backend.log`) is used as it is
and the old one is left alone, any other non-empty folder is refused. The window saves its open skin first and reloads
after a move. An installed copy that finds `<install>/GTFO_UserData` (versions up to 1.1.0) moves it to its data folder
the same way at start, before the backend starts; when that fails it keeps the old folder as its data folder.

Projects store files under their own folder or the data folder relative to the project file, so autosaved skins move
with the data folder. A project saved outside it that names a data file (a sticker, a shape, the tutorial sample) holds
that path relative to itself, which points into the old folder after a move. The editor passes every `former` folder to
the backend (`--former-data-dir`); `Projects.Load` takes a named file that is gone and lies under a former folder from the
same relative place in the current data folder when it is there, and the next save writes the new place. Nothing else is
guessed: a file found in neither place stays as named and building and the pre-export check name it as missing. Only the
project file holds relative paths: `Load` and `Save` convert, and every document the backend gets (`project.save`,
`project.missing`, `project.files`, `pack.build`) must name its files by absolute path, else `bad-request`
(`Projects.Absolute`).

## Editor release

One release is the plugin's Thunderstore zip and the editor's Squirrel installer and portable zip. They have separate version
sources: the plugin and its zip use the ForgeSkin row of `Mods/Release/release.json` (`pnpm ts Tools/Forge/set-package-version.ts
ForgeSkin <x.y.z>` writes it into `manifest.json` and the code), the editor uses `Editor/package.json`; each is checked against its
own source, and the two need not match. Build it from the repository root with a BepInEx IL2CPP profile for the game references:

```powershell
pwsh Mods/ForgeSkin/tools/build-editor-release.ps1 -ForgeCore <release>/packages/NAinfini-ForgeCore-<version>.zip -ForgeSkin <release>/standalone/NAinfini-ForgeSkin-<version>.zip -BepInEx "$env:APPDATA\r2modmanPlus-local\GTFO\profiles\Forge-Multiplayer\BepInEx" [-Output <dir>] [-SkipMake]
```

The script, all under `<Output>` (default `artifacts/forge-skin-release`):

1. builds `ForgeSkin.csproj` in Release (ForgeCore builds with it) into `dotnet/`, unless `-ForgeSkin` is given;
2. puts the `-ForgeCore` and `-ForgeSkin` zips into `thunderstore/` (the release set's own packages from `Mods/Release/build-all.ps1`
   or `build-release-set.ps1`, never a second build of them; that set was checked by `Mods/Build/verify_release.py`). Without
   `-ForgeSkin` it writes the ForgeSkin zip from step 1 with `tools/package_release.py` and checks both zips against that build;
3. publishes the backend (`Backend/ForgeSkin.Backend.csproj`, .NET 10, self-contained single file) into `publish/`;
4. stages the plugin the installer carries: `publish/plugin/ForgeSkin/` (the ForgeSkin zip's `plugins/ForgeSkin/`: `ForgeSkin.Plugin.dll` and `lang/`) and `publish/plugin/ForgeCore/`
   (the ForgeCore zip's `plugins/ForgeCore/`, the folder a mod manager installs as `plugins/NAinfini-ForgeCore/ForgeCore/`);
5. runs `pnpm install --frozen-lockfile` and `pnpm make` in `Editor/` with `FORGESKIN_PUBLISH_DIR` set to `publish/`, which
   `forge.config.ts` ships as the app's `resources/publish` (the prePackage hook refuses to package without it);
   Squirrel writes `ForgeSkin-<version> Setup.exe`, `ForgeSkin-<version>-full.nupkg` and `RELEASES` into
   `Editor/out/make/squirrel.windows/x64/`; the script then zips the packaged app `Editor/out/ForgeSkin-win32-x64/` into
   `ForgeSkin-<version>-portable.zip` (.NET's ZipFile) and checks it (it holds `ForgeSkin.exe`, `resources/app.asar`, the
   backend and both plugins under one `ForgeSkin-win32-x64/` folder, and no `GTFO_UserData`, `data-folder.json` or `Update.exe`);
6. copies the files to upload into `upload/` and lists their SHA-256 in `upload/upload.sha256`.

`-SkipMake` stops after step 4; `-PluginOnly` skips step 3 too. The installer is not code-signed. Nothing is uploaded; the upload steps and the fixed update
feed (`ForgeSkin-update` release of NAinfini/GTFO-Forge-Mods) are in `Mods/Release/README.md`.

In a checkout the backend installs the plugin from `artifacts/forge-skin-release/publish/plugin` (`Install.PluginSource`).
The development editor never installs on its own (nor do the editors `docs-shots.mjs` and `gallery-thumbs.mjs` start); an
install the user asks for (the profile menu's 从源码构建并安装插件, or 应用 when the profile's plugin is missing or differs) first runs
this script with `-PluginOnly` and no `-ForgeCore` (`Editor/src/main/main.ts` `stageDevPlugin`): it builds ForgeSkin and ForgeCore
from source and stages ForgeCore's folder from that build and the files `release.json` lists for it (local media from this
checkout, else the main checkout), with no Thunderstore zip; nothing has to be packaged first. `-BepInEx` defaults to
`GTFO_BEPINEX_PATH`, else the Forge-Multiplayer r2modman profile. Its whole output goes to `app.log` (`plugin stage`). A packaged
editor installs on its own (at start, on a profile change, after the game closes) only into a profile the user picked in the
profile menu (`prefs.profileChosen`), from its own `resources/publish/plugin`. The script stages `publish/plugin` in a sibling
folder and swaps it in whole, so an interrupted run leaves no half folder.

`plugin.install` (`Install.Plugin`, rule in `Install.Plan`) leaves each package as one loadable copy at its home
`BepInEx/plugins/NAinfini-<Package>/<Package>/`, where a mod manager puts it (`Install.Home`). Every other folder under
`BepInEx/plugins` holding `ForgeCore.dll` or `ForgeSkin.Plugin.dll` goes: the editor's former folder `plugins/ForgeSkin/` is cleared
(with the `ForgeSkin.Format.dll` and `NVorbis.dll` 1.0.3 left there); any other copy goes to the Recycle Bin, its folder whole when it
holds nothing but the package's files, else its DLL, and is reported (`notes`, `plugin-copy-removed`, with its path). The home copy
takes the shipped files unless it is a copy straight from the store at least as new as the shipped one (`Install.KeepStoreCopy`: its
package folder's Thunderstore `manifest.json` `version_number` equals the DLL's file version, which is above the shipped DLL's, or equal
to it in a packaged editor; a checkout's editor ships a development build, so there an equal version follows the shipped files by
content), which stays and is reported (`newer`, profile `pluginNewer`); a store ForgeSkin stays only while the ForgeCore the profile ends with meets the minimum of its
`[BepInDependency]` (`PluginMeta`, read from the DLL's metadata), else the shipped ForgeSkin replaces it. BepInEx and GTFO-API
belong to the mod manager: the editor neither installs nor checks them. `plugin.loadCheck` (`LoadLog.Check`) reads, never writes,
the profile's `BepInEx/LogOutput.log` when it is newer than the last change under `BepInEx/plugins` (the editor stamps the home
folders it writes) and turns BepInEx's `Could not load [...]` and `Skipping [...]` lines about ForgeCore or ForgeSkin into notes
(`load-missing-dependency`, `-any`, `load-incompatible`, `load-duplicate`, `load-dependency-failed`, `load-refused`); the editor runs it
when it opens, on a profile change and after the game starts or closes, through the shell's `loadCheck` (`Desktop/shell/loadCheck.ts`,
shared with the map workshop: each note once per run, a dependency-failed note left to the note that names its cause).
`plugin.gameLog` (`LoadLog.Lines`) reads the same log and returns every Fatal, Error and Warning line and every line of a Forge
source (`level`, `source`, `text` with its continuation lines), with `exists`, `written`, `changed` and `stale` (written before the
last change under `BepInEx/plugins`). `plugin.mods` (`LoadLog.Mods`) lists the profile's Forge plugins (`guid`, `name`, `version`,
`path`, `sha256` of the DLL). Both only read. Every note is two layers: `args` make the short toast
(`install.<code>` in the locales), `detail` (what was checked, paths, versions, the log line, cause and fix) goes to `backend.log`
and `app.log` (`useStore.report`). Uninstalling removes the home ForgeSkin unless a mod manager owns it (a `manifest.json` in
`NAinfini-ForgeSkin/`) and what is left in `plugins/ForgeSkin/`; the skins folder and ForgeCore stay.

### The backend as a general profile tool

The install, load-check and profile code names no package: `ProgramManifest` (`Backend/ProgramManifest.cs`) is the program's list, and
the ForgeSkin editor's is `ProgramManifest.ForgeSkin` (ForgeCore, then ForgeSkin; all methods), used when no argument is given.
Another program starts the backend with `--manifest <file.json>` and/or `--methods a,b,x.*` (the flag wins over the file):

```json
{ "packages": [{ "name": "ForgeCore", "dll": "ForgeCore.dll" }, { "name": "ForgeEngine", "dll": "ForgeEngine.dll", "minVersion": "1.0.0" }],
  "dependencies": [{ "guid": "dev.gtfomodding.gtfo-api", "name": "GTFO-API", "package": "GTFOModding-GTFO_API", "minVersion": "0.6.1" }],
  "primary": "ForgeEngine", "pluginRoot": "plugin", "skinProfile": false,
  "methods": ["game.*", "profiles.*", "plugin.*", "content.*"] }
```

- `packages` in install order; each ships as `<pluginRoot>/<source or name>/<dll>` and ends at `BepInEx/plugins/<team>-<name>/<name>/`
  (`team` defaults to `NAinfini`). `plugin.install`, `plugin.uninstall` (the primary package), `plugin.loadCheck` and `Install.Plan`
  work on this list; the rule that a newer store copy stays only while every package decided before it meets its `[BepInDependency]`
  minimum is the same for any pair. `pluginRoot` is relative to the repository root (the folder holding `.git`) or absolute.
  `skinProfile: false` leaves out ForgeSkin's skins folder and the files older ForgeSkin editors left.
- `profiles.list|get|add` report `packages` (`name`, installed `version`, shipped `version`, `current` = one copy at its home with
  the shipped files' hashes or a store copy that stays, `belowMinimum`) and `dependencies` (`name`, `package`, `version`, `ok` =
  found by GUID under `BepInEx/plugins` at least at `minVersion`; never installed). `pluginVersion`, `pluginCurrent`,
  `pluginShipped` and `pluginNewer` keep speaking for the primary package.
- `methods`: a method outside the set fails with `method-not-allowed` before it runs. A program that must not read the game's assets
  leaves out `catalog.*`, `preview.*`, `assets.*`, `enemies.*`, `sights.*` and the rest of the weapon tools.
- `content.install { zip, profile }` installs an exported Rundown or content zip (its `forge/rundown.forge` or
  `forge/content/pack.forge` names the `package`, `Author-Name`) as r2modman would, with the same routes and refusals as
  `Tools/Game/game_profile.py` `install_export_pack`: `plugins` entries to `BepInEx/plugins/<package>/`, `GameData` entries to
  `BepInEx/GameData/<package>/` (MTFO), anything else refused (`unsafe-entry`, `no-identity`). It unpacks into
  `BepInEx/.forge-staging/<id>/`, moves a package of the same name to the Recycle Bin, renames each folder whole into place and
  leaves `.forge-installed.json` (`{path: sha256}`, `GameData/` prefix for tables) in the plugin folder. `content.list { profile }`
  lists the folders that hold that record; `content.remove { profile, package }` sends such a folder (and its tables) to the Recycle
  Bin and never touches one without the record. Running GTFO blocks only DLLs (`game-running`): a package of `.forge` files and
  tables installs while the game runs and is hot-loaded.
