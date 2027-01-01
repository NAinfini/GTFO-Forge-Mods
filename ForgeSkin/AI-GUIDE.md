# Driving the ForgeSkin editor with an AI agent

The editor has one command line, `forgeskin`, the same kind as the map workshop's `forge`: any AI that can run commands
uses it, with nothing else to install. There is no other way in (an installed or portable copy opens no debugging port).
The commands go through the same editor actions as the UI, so validation, undo (one step per edit) and autosave behave the
same, and the window shows every change as it is made.

## 1. Connect

The editor writes the command each time it starts, into a folder that stays put across updates:

| Copy | Command |
|---|---|
| Installed (Setup.exe) | `%LOCALAPPDATA%\ForgeSkin\cli\forgeskin.cmd` (Git Bash: `forgeskin` beside it) |
| Portable zip | `cli\forgeskin.cmd` inside the unzipped `ForgeSkin-win32-x64` folder |
| Source checkout | `Mods/ForgeSkin/Editor/GTFO_UserData/cli/forgeskin.cmd` (run `pnpm start` there once) |

**Settings** (the gear, top right) → **AI control** shows the path, has the **Allow AI on this computer** switch (off by
default; the first command ever asks the author once) and **Copy instructions for your AI**. With the switch off every
command answers `CLI_OFF` and says where to turn it on; only the author turns it on.

A command starts the editor without taking the focus when it is not running (one copy runs at a time).

```powershell
& "$env:LOCALAPPDATA\ForgeSkin\cli\forgeskin.cmd" help          # every command and the order a skin is made in
& "$env:LOCALAPPDATA\ForgeSkin\cli\forgeskin.cmd" help addLivery # one command's parameters (JSON Schema) and an example
```

## 2. Writing commands

`forgeskin [--timeout seconds] [--out file-or-folder] <verb> [arguments]`; `--help` lists the verbs.

| Verb | What it does |
|---|---|
| `help [name]` | the commands below and the flow; with a name, that command's purpose, parameters and example |
| `context` | what is open: item with its parts and materials, skin, skins of the item, selection, problems, camera, undo depth |
| `read [path] [depth= offset= limit=]` | the open skin document by path (below), arrays in pages |
| `run <command> [arguments]` | one command of the table below |
| `batch <JSON array\|@file\|->` | several edits of the open weapon skin as one undo step: all succeed, or nothing changes and `error.index` names the failed step. `{"$result": 0, "key": "id"}` takes a field of step 0's result. Commands that are not document edits (opening, saving, building, files, profiles) are refused with `not-batchable` |
| `check`, `undo`, `redo` | what must be fixed before a build; one step of the open weapon skin's history |
| `export [file]` | the open skin document as a JSON file |
| `screenshot [file]` | the editor window as a PNG (`run render` gives the model alone) |

Arguments are `key=text`, `key:=JSON` (numbers, booleans, arrays, objects), `key=@file`, or one JSON object (`'{…}'`,
`@file`, `-` for standard input). Put anything with quotes or non-English text in a file. The answer is one line of JSON,
`{ok:true, value}` or `{ok:false, error:{code, message, path?}}`; pictures are written to files and their paths returned.
Exit code 0 done, 1 refused, 2 the editor could not be reached.

Files are always named by absolute path in the arguments, so no command opens a file dialog. A command that writes a file
takes an optional `path` (a file, or a folder); without it the file goes into the data folder's `exports` folder. A named
file is never overwritten (`file-exists`; the export of several files wants a new or empty folder), its extension must fit
what is written (`wrong-extension`), and the answer gives the path written.

A command that writes into a game profile or the game's own files takes `confirm`: without it the answer is
`confirm-required` with what it will do, and nothing is written. Tell the author; add `confirm:=true` only when they agree.
It is refused with `game-running` while GTFO runs. Deleting a work, a snapshot, downloading an update and restarting into
it want `confirm` too.

| Command | What it does |
|---|---|
| `state` | everything `context` gives plus the whole skin document (`doc`) |
| `get {path}`, `patch {ops, key?}` | read or change **any** field of the skin document; see below |
| `listWeapons {query?}`, `selectWeapon {id}` | the catalog; open an item in the weapon view (also from a character model) and wait for its 3D view |
| `switchSkin {id}`, `newSkin {copy?}` | skins of the open item |
| `select {kind, id, material?, sub?}` or `{clear: true}` | selection: `part`, `attachment`, `layer`, `livery`, `sound`, `fx` |
| `panels {left?, right?, log?}` | the side panels and the log: `left` is `works`, `parts` (on the character side, the current step's list), `search` or `hold`; `right` is `props`; `null` closes that side; `log` (true or false) opens or closes the log under the 3D view. Returns each side's `id` and `open`, and `log` |
| `addLivery {material, kind, part?, image?}` | paint layer: `fill`, `decal` (needs `image`, an absolute path), `brush`, `pattern`, `wear`, `trim` (panel lines), `text`, `gradient`, `tile`; returns its `id` |
| `removeLivery`, `moveLivery {by}`, `setFinish {material, finish}` | Use the material and layer ID. Move one step with 1 or -1. A move at the edge returns `changed: false`. Pass `finish: null` to clear the finish. |
| `addLayer {material, layer}`, `removeLayer` | Add an animated layer with `kind`, `sources` or `text`. Leave out `layer.id` and use the returned ID for later edits. |
| `addAttachment {kind, glb?, shape?, params?, wire?, charm?}`, `removeAttachment {id}` | `kind` is `screen`, `mesh`, `shape` or `image` (next row); `mesh` imports an absolute `.glb`/`.gltf` path; `shape` adds a built-in shape as the **Shapes** menu does (a hologram in the skin's colour, or a solid charm with `charm`): `shape` is `line`, `sphere`, `ring`, `arc`, `box`, `grid`, `cylinder`, `cone`, `panel`, `hexPanel`, `reticle` or `tickArc`, `params` changes its defaults (`radius`, `width`, `height`, `depth`, `length`, `thickness` in metres; `segments`, `cells`, `ticks` as counts; `angle` in degrees; `help` and a wrong name list each shape's own), `wire` makes a box, sphere, cylinder, cone or panel a wireframe or solid. A `mesh` keeps the model's own pictures: the base colour, and where the model has them its emissive, normal and metallic-roughness pictures, go onto the attachment's material as PNGs at their own size (scaled down only past 16384, the largest texture the game makes), shown in the 3D view and in game; the attachment colour tints them, and as a hologram the base-colour picture is what glows, in the attachment colour. Returns the attachment `id` and its `textures` (channel to PNG path) |
| `wholeGun {action, glb?}` | the whole-gun model, as **Whole gun** › **Look** › **Whole-gun model** does: `import` (an absolute `.glb`/`.gltf` path) puts the model on the receiver in place of the whole gun, hides every part of the gun and places the right and left grips, muzzle and aim point by the rule (`DEVELOPERS.md`, "Whole-gun model"); `reseat` places them again at the model's current scale; `remove` takes the model off and shows the gun's parts again. Returns `wholeGun`, the model's attachment id or null |
| `addAttachment {kind: 'image', image, width?}` | a picture (absolute path of a png, jpg, jpeg or webp) as a hologram screen, as the menu's **Picture hologram…** does: an image plane shape (`shape` `image`, `params` `width`, `height` in metres, editable like any shape) `width` wide (default 0.03) with the picture's proportions; the picture is copied as a PNG at its own size (scaled down only past 16384) into `images/` beside the skin and becomes the attachment's base-colour picture, shown as the hologram's glow; colour white. Fails with `bad-image` when the file is not a readable picture |
| `addHoloSet {set}` | a matching set of hologram shapes placed from the open item's parts, as **Hologram sets** does: `sight` (a tick arc and a ring in front of the sight on its aim line), `barrel` (three tick rings at the barrel's end, smaller towards and past the muzzle), `strip` (a wire panel and two bars on the receiver's left side). One line width, tick length, colour fade, flicker and edge glow; each element is an ordinary shape attachment named `<set> · <shape>`. Edge glow costs one code effect per element: when the skin has too few of its 8 left the set comes without it (`outline: false`). Returns `ids` |
| `placeOnSurface {id, view: [x, y]}` or `{id, point, normal, up?}` | lays an attachment flush on the gear as a click in the **Snap to surface** mode does: its back on the surface plus the gap (a screen's own, else 0.5 mm), its face along the normal. `view` is a point of the 3D view (0..1 across and down; the image's top follows the camera's up, attachments are not hit); `point` and `normal` are world coordinates, `up` the direction the top points to (default world +Y). Fails with `no-hit` when no gear is under `view`. With `view` it is mounted on the piece hit (the deepest transform above that mesh with the part's own scale), so it moves with that piece in game. Returns `position`, `rotation`, `worldPoint`, `worldNormal`, `part`, `transform` |
| `duplicate {kind, id, material?, toMaterials?}` | copy a `livery` layer, an animated `layer` or an `attachment`; `toMaterials` copies a layer onto several materials |
| `setTexture {material, channel, path}`, `setPartEnabled {part, on}`, `setPartTransform {part, path?, position?, rotation?, scale?, visible?}` | Pass an absolute texture path or `null` to clear it. Use a boolean for `on` and three numbers per transform vector. Invalid arguments identify the field in `path`. |
| `placeDecal {material, id, uv, size?, angle?, depth?}` or `{..., point, normal, up?}` | puts a decal, panel-lines or text layer on the surface exactly as dragging in the 3D view does. `uv` is `[u, v]` of the material's UV layout (texture orientation, v 0 = top row); `point` and `normal` are world coordinates; `up` is the direction the image's top points to (default world +Y). Fails with `no-hit` when the material has no surface at that UV; where UVs overlap it takes a spot nothing covers, and `covered: true` in the result means every spot is hidden behind other geometry |
| `uvIslands {material}` | the material's UV pieces, largest first: `triangles`, `area`, `bbox [u0,v0,u1,v1]`, `sample` (a point certainly inside the island), `outlines` (polylines of u,v pairs) |
| `importStrokes {material, id, strokes?, mask?, fills?, maskFills?, append?}` | brush strokes and masks as data: polylines of `(u, v, width)` triples in UV space; `fills` are `[u, v]` island seeds |
| `camera {view?, yaw?, pitch?, distance?, target?}` | sets the 3D camera without animation (`view`: front, back, left, right, top, bottom, iso; `yaw` and `pitch` in degrees; `target` in three.js world coordinates); without arguments it reads it. Returns the camera |
| `render {width?, height?, path?}` | the 3D view as a PNG: `image` (a file path on the command line), `width`, `height`; `path` also writes it there. `width` alone scales the view as it is; `width` and `height` render the view at that size, so its camera frames that shape without stretching |
| `call {method, params}` | a backend method that only reads (`Editor/src/renderer/protocol.ts`, `Methods`; `help call` lists them): the plugin's log, the profile's load check, `assembly.verify`, `schema`, … |
| `save` | Saves the open work and returns `projectPath` and `skinId`. Leaves game profiles alone. |
| `check`, `buildPack {path?, maxSide?}` | `check` answers `{blocking, problems}`; `buildPack` builds the shown variant into a `.forgeskin`, and a rejected build returns an error |
| `importCharacter {path, name?}` | imports an absolute `.vrm` or `.glb` path as a new character skin, as **Import model** does: bones matched automatically, springs and colliders filled from the file's VRM data; `name` renames it; autosaves. Its skin id comes from the model's authors and name (VRM meta, else the file name), so the same character imported again gets the same id; when a work already holds that id the import is refused. Fails with `import-failed` when the editor refuses the file (its reason is in the toast and log) |
| `listCharacters`, `openCharacter {path}` | the saved character skins (`id`, `name`, `path` of each autosave, newest first); open one of them |
| `character` | the open character skin: `skinId`, `name`, `project`, `credit`, `materials`, `shaders`, `bones` (canonical joint to bone), `check` (the game's rig check: `missing` required joints, `unposed`, `arms`, `reach`), `springs` (id, kind, strand count), `capsules` (colliders from the file, null when the automatic ones are used), `colliders` |
| `exportCharacterMod {path?, name, version, description, icon?, characters?, readme?, files?}` | character skins as one Thunderstore mod zip, as **Export mod** does (no dialog): each of `characters` (`[{path, maxSide?}]`, paths from `listCharacters`, opened in turn, each its own pack; `maxSide` caps that character's textures' longest side) or the open one; `icon` defaults to the first one's picture; `readme` (a Markdown file) replaces the generated README, credits still added; `files` (`{name: path}`) go in at the zip's root, such as each model's own readme; refused while a required joint has no bone (`not-ready` for the open one, `failed` naming the character for one of `characters`). Character textures go in compressed (DDS). Returns `mod` |
| `characterPreview {clip?, playing?, loop?, speed?, motion?, showBones?, step?, view?, camera?}` | the open character skin's 3D preview, as the moves bar does: `clip` plays one of the preview clips (`idle`, `run`, `jump`, `crouchWalk`, `downed`, `revived`, ...; `null` stops it) with its spring bones, `motion` runs a spring test motion (`shake`, `run`, `turn`), `showBones` the bone, spring and collider marks, `step` the left panel's step, `camera {position, target}` (three.js world, metres) places the view's camera. Returns the preview state, the clip ids and the model's `box` |
| `setCharacterShader {shader, materials?, params?}` | the open character skin: `lit` or `toon` for the named materials (all when omitted), toon parameters such as `{outlineWidth: [2]}` written to each; autosaves, then `applyToGame` builds it |

**Profiles and the game**

| Command | What it does |
|---|---|
| `profiles` | every profile with its plugin state, which is chosen, the game folder, whether GTFO runs |
| `useProfile {profile, confirm}` | chooses the profile (name or path); the editor keeps that profile current from then on, so it wants `confirm` |
| `addProfile {folder, confirm}`, `removeProfile {profile}` | a folder the mod managers do not list |
| `installed` | the skins in the chosen profile: `id`, `item`, `worn`, `source` (`editor`, `hand`, `mod`) |
| `applyToGame {use?, confirm}` | builds the open skin, installs or updates the plugin when needed, installs the skin (`use:=false`: without putting it into use) |
| `activateSkin {id, confirm}`, `removeFromProfile {id, confirm}`, `addPacks {files, confirm}`, `adoptPacks {ids}` | wear an installed skin; take one out; install `.forgeskin` files; copy others' skins into the author's works |
| `installPlugin {confirm}`, `uninstallPlugin {confirm}` | the skin plugin of the chosen profile |
| `gameFiles {action, path?, skinId?, confirm?}` | the game's own asset files: `status`, `export` (a zip for players without the editor), `replace`, `restore` |

**Files**

| Command | What it does |
|---|---|
| `saveProject {path?, asNew?}`, `openProject {path, keep?}` | the project file (`.forgeskinproj`). `openProject` answers `choose-version` when the work has newer changes than the file: ask the author, then `keep:=mine` or `keep:=file` |
| `exportPack {path?}` | the open skin (weapon or character) as a `.forgeskin` |
| `exportMod {path?, name?, version?, description?, icon?, skins?, format?, gunPack?, maxSide?, smaller?}` | weapon skins as a Thunderstore mod zip; what is omitted is what the export dialog offers |
| `importSkinGroup {path, weapon?}` | a Skins library `manifest.skingroup.json` |
| `exportObj {mode, path?}`, `exportUvTemplates {path?}` | models as OBJ, UV wireframes as PNG |

**Parts, sounds, effects, colours** (document edits: undoable, and batch steps)

| Command | What it does |
|---|---|
| `addSound {file, trigger?, enemyId?}`, `updateSound`, `removeSound` | sounds |
| `addCodeEffect {material}` or `{attachment}`, `duplicateCodeEffect`, `removeCodeEffect` | code effects; write `program` and values with `patch` |
| `addSightPane {style?}`, `aimAtLens`, `setReticle {material, channel, …}` | sights |
| `linkPlayerColor`, `unlinkPlayerColor`, `setPlayerColor`, `removePlayerColor` | colours players change in game |
| `addScheme`, `selectScheme`, `renameScheme`, `removeScheme`; `addVariant`, `selectVariant`, `renameVariant`, `removeVariant` | colour schemes and variants |
| `applyPalette {id}`, `renameMaterial {material, name}` | |
| `replacePartModel {part, path?, glb}`, `replaceWholePart`, `clearPartModel`, `resetPartTransform`, `reassignModel {key, glb}` | a part's models and placement |
| `clearSkin` | the open skin back to the game's look |

**Works, library, character** (not batch steps)

| Command | What it does |
|---|---|
| `choices {kind}` | the values settings take: triggers, enemies, codeEffects, finishes, patterns, trims, shapes, holoSets, stickers, fonts, sights, palettes, libraryImages, missingModels, clips, joints, bones, springs, materialGroups |
| `stickerImage {id}`, `addLibraryImages {kind, files}`, `removeLibraryImage`, `savePalette {name, colors?}` | the library |
| `snapshots`, `saveSnapshot {name?}`, `restoreSnapshot {path}`, `deleteSnapshot {path, confirm}` | snapshots of the open work |
| `moveToGun {weapon}`, `deleteSkin {id, confirm}`, `deleteCharacter {id, confirm}` | works |
| `setCharacter {name?, height?}`, `pickBone {joint, bone?, auto?}`, `rematch` | the character and its bones |
| `addSpring {bone}`, `updateSpring`, `removeSprings`, `setCollider`, `removeCapsule` | hair, skirt and tail physics |
| `setCharacterMaterials {materials, hidden?, group?, name?}` | first-person arms, groups, names |
| `settings {lang?, autoApply?, uiSound?, exportMaxSide?, exportSmaller?, gameDir?}`, `update {action}` | the editor |

**Document paths** (`read`, `get`, `patch`): segments joined with `/` (or an array). A number indexes an array; `key=value` picks the
array element whose field has that value (`materials/material=Receiver_Machinegun_2/livery/id=ab12`). Use a nonnegative index.
Only `add` can append with `-` or the array length. Every operation except `remove` requires a value.
`patch` ops are `set`, `add`, `remove` and `merge` (an object into an object), all applied in one edit: one undo step, one
autosave, and a bad op leaves the document untouched. A value with NaN or Infinity is refused (`bad-value`). The skin id
cannot be changed. A file the skin names (picture, model, font file, sound) is an absolute path; a relative one is refused
(`bad-request`). Never paste a project or snapshot file's text into the document: on disk it holds paths relative to that
file; read it with `read` instead, or open the file (`call project.load`), which gives them absolute. The document's shape
is what `read` shows, with the fields of section 8; a field or layer kind added to the editor later is reachable through `patch`
with no change to this interface.

**Colours** are lists of numbers 0 to 1 whose length is fixed by the field; a wrong length fails the check (`bad-vector`).
Three numbers (sRGB, as the colour pickers show them): an attachment effect's `color` (`attachments/…/effects/…/color`), `charm.color`, `hologram.color2`,
`params.emissiveColor`, a sight reticle layer's `params.reticles/<reticleA|reticleB|reticleC>/color`, and a player colour's `default` and each `palette` entry. Four numbers (sRGB and alpha): `attachments/…/material/color`
(its fourth number is the hologram's or model's alpha), `params.tint`, a livery layer's `color`, and every colour of a code effect
(`codeEffects/…/colors`, sRGB with alpha).

**Reason codes:** `bad-args`, `bad-path`, `bad-value`, `not-found`, `unknown-command`, `not-batchable`, `not-ready`, `confirm-required`,
`game-running`, `file-exists`, `wrong-extension`, `choose-version`, `no-profile`, `no-bepinex`,
`no-view` (no open item or 3D view), `no-hit`, `bad-image`, `import-failed`, `target-changed` (read `context` and check the
open work before retrying), `failed` (anything else, with the editor's own message). From the command line itself:
`CLI_OFF`, `CLI_UNREACHABLE`, `CLI_TIMEOUT`, `PAGE_NOT_READY`.

## 3. A skin from start to end

```
run listWeapons query=helr
run selectWeapon id=helr                                  # the first time, the item is read from the game
run newSkin
context                                                   # item.parts[].materials
run addLivery material=<m> kind=fill                      # base coat; returns its id
run patch ops:=[{"op":"merge","path":"materials/material=<m>/livery/id=<id>","value":{"color":[0.05,0.22,0.2,1]}}]
run addLivery material=<m> kind=pattern
run uvIslands material=<m>                                # each island has a `sample` point inside it
run addLivery material=<m> kind=decal image=C:/art/logo.png
run placeDecal material=<m> id=<id> uv:=[0.2,0.9] size:=[0.2,0.1]
run camera view=left
run render width:=1024                                    # look at it
check
run save
run exportMod name=My_Helr_Skin                           # a Thunderstore zip in the data folder's exports
run profiles
run useProfile profile=<name>                             # confirm-required: ask the author, then confirm:=true
run applyToGame                                           # the same
```

The decal sits on the side of the surface its normal points to (`placeDecal` returns `worldNormal`); put the camera on that
side to see it.

A character skin: `run importCharacter path=<model.vrm>`, `run character` (bones and their check), `run pickBone` for what
the match missed, `run addSpring bone=<bone>`, `run setCharacterShader shader=toon`, `run exportCharacterMod …` or
`run applyToGame`.

## 4. Texture file names and limits

- Accepted image types for texture slots and folder drops: png, jpg, jpeg, tga, tif, tiff, bmp, webp.
- `setTexture` names the channel itself. Files the author drops on the window are matched to a channel by words in their
  names (any case): `albedo`, `base colour`/`basecolor`, `diffuse`, `colour`
  → Albedo; `normal`, `nrm` → Normal; `metallic`, `metalness`, `smoothness`, `gloss`, `roughness` → Metal/Smooth; `emissive`,
  `emission`, `glow` → Emissive. The part is recognised from the part's id or role words in the name
  (`<part>_BaseColor.png`) and, failing that, from the image content compared with the game's own texture. A match below
  82 % confidence waits for confirmation.
- Sizes: a material's `textureSize` (**Texture resolution** under the texture slots and under the finish; 256, 512, 1024,
  2048 or 4096, longest side, aspect kept) is the size of all its own textures in the preview, the pack and the game; the
  livery is baked at it. Unset (**Auto**): a painted material at least 2048 (its base texture's size when larger), an
  unpainted one keeps each image's own size. Set it with `patch` (`materials/material=<name>/textureSize`, a number or
  null). A texture over 16384 pixels on a side is rejected by the game plugin, so never supply one; keep power-of-two sizes.
  Textures cost video memory in game: the field shows the material's estimate, and the whole gun's header shows the skin's
  after a build and warns above 256 MB (light) and 512 MB (heavy).
- The normal map is read in the usual tangent-space layout; the pack converts it for the game.
- Sounds: any common audio file (wav, mp3, ogg, flac, m4a, aac, opus, webm), at most 10 seconds, converted to Ogg Vorbis
  in the pack. Add one with `addSound`. `trigger` is an event (`choices kind:=triggers`); a kill sound's `enemyId` (the
  enemy's data block id, `choices kind:=enemies`) gives it that enemy's own group. Sounds of one event form a group that
  plays one at random by `weight`.

## 5. What is in a skin and in a pack

- **Project file** (`.forgeskinproj`, and the autosave next to it in the data folder): the skin document as JSON. It holds
  the skin id and name, the target item, per-material texture paths (relative to the project file for files under its folder
  or the data folder, else absolute; the editor's document always holds them absolute), paint layers,
  animated layers, attachments, part layout, sounds and player colours. Paths in a project point at your files; the editor
  watches them and re-reads a file that another program rewrites, so an agent can regenerate a texture on disk and the
  view updates.
- **Pack** (`.forgeskin`): a zip with `manifest.json` at the root (the same document, with paths relative to the zip) and
  the files it names: `textures/<material>_<channel>.dds` (textures at their material's `textureSize`, compressed for the game to upload as they
  are; `.png` when a side is not a multiple of 4), `layers/<id>.png` (baked animated-layer
  atlases), `meshes/*.forgeskinmesh` (attachment and part models), `glyphs/*.forgeskinmesh` (screen digits and borders) and
  the sounds as Ogg files. Every referenced file must exist and be a PNG or JPEG (a material texture may also be a DDS), an
  Ogg file or a `.forgeskinmesh`; paths may not be absolute or contain `..`. The pack is not a source: open the project to
  get the original pictures back.
- **Code effects** (`codeEffects` in the document, any number): patterns the game draws live with ForgeCore's
  drawing programs. Fields of each entry: `id`, `name`, `visible`; the target, exactly one of `material` (a material that has
  an override in the skin; `channel` `albedo` or `emissive`, painted into that texture by its UV, over the textures and
  animated layers) and `attachment` (the id of an attachment with a model; drawn on a copy of the model just outside it);
  `program`; `params` (number name → value); `colors` (colour name → sRGB RGBA, each 0..1); `scale`, `rotation`
  (degrees), `spin` (degrees per second), `intensity`; `blend` `alpha` or `additive`; `trigger` (`always` or an event, with
  `seconds` it shows for, and `lowAmmoFraction` for `lowAmmo`); `playerTweaks` with the lists `params`, `colors`,
  `transform` naming the values players may change. The programs, their numbers (name, range, step, default) and colours
  (name, default) are the catalogue `Mods/ForgeCore/Visual/Data/fx-programs.json`, the same file the game checks packs
  against: read it there, the editor's sliders show the same ranges and labels. A program, number or colour the catalogue
  lacks, a value out of range or a wrong target fails the pack with `bad-fx-program`, `bad-fx-value`, `bad-fx-target`,
  `bad-fx-tweak` or `bad-trigger`. The pack needs no file for a code effect. What players change is stored
  on their computer, never in the pack; the Skins formats cannot carry code effects (the export report lists them).
- **Motions** (`motions` on an attachment and on the document, rows in table order, `Mods/ForgeSkin/Core/Motion.cs`): each
  row has `trigger`, `hold` (true: runs while the state holds, for `always`, `aim`, `reloadStart`, `sprint`, `lowAmmo`),
  `play` `once`/`loop`/`pingPong`, `speed`, `fadeIn`, `fadeOut` (seconds), `lowAmmoFraction`. All `always` rows run together and
  combine (offsets add, turns compose, scales multiply); on top of them one event or held-state row runs (an event first,
  else the uppermost held state). An attachment's rows are
  built-in motions, `action` `spin`/`orbit`/`bob`/`pulse`/`push` with `axis` (its own frame), `rate` (degrees per second),
  `radius`, `startAngle`, `amplitude`, `frequency`, `distance`, `out`, `in`; the document's rows are `action` `colour` with
  `of` `player`/`emissive`/`attachment`, `target` (a player colour id, an overridden material, an attachment id), `length`
  and `keys` `[{at, color (sRGB, a glow may exceed 1), ease linear|in|out|inOut}]`. Set them with `patch` (for example
  `{op: 'set', path: 'attachments/0/motions', value: [...]}`); a value the game cannot play fails the pack with `bad-motion`.
- **Sight** (`sight` in the document): a game lens on the skin's own model. `lens` is `{attachment}` (an attachment with a
  model), `{part, path}` (that node's meshes) or a pane `{part, path, size: [w, h], position, rotation}` (metres, Unity
  space, under that node); `style` and `zoom` are game sight part ids (the backend method `sights.list` lists them with their
  fields of view). The lens's reticle is the material override `sight:lens`, set like a game lens's reticle (`params.reticles`,
  `reticleA`..`reticleC`) and nothing else. Set it with `patch` on `sight` or through the whole gun's **Sight** page; a bad combination fails
  the pack with `bad-sight`.
- What an agent can generate directly: the image files that go into texture slots and decals, and audio files. Hand-editing a
  pack or the autosave bypasses the editor's checks and bake step; make changes in the editor instead.

## 6. Known limits and things not to do

- Only the window allows the command line and moves the data folder. The editor has no account. Listening to a sound and
  the tutorial are for the author's eyes and ears and have no command.
- Do not edit the game profile's `BepInEx/ForgeSkin` folder or `active.json` by hand.
- Applying into a profile writes real files there; use a profile meant for testing.
