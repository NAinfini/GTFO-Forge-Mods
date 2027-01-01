# Changelog

## 1.1.2

- Fixed: effects a skin plays when you equip the item or use a syringe never showed.
- Requires ForgeCore 1.2.3.

## 1.1.1

- Switching weapons no longer pauses the game to read inspect motions. They are read in the background and kept.
- Fixed: the plugin accepted ForgeCore 1.2.0, which lacks an interface it uses. It now requires 1.2.1.

## 1.1.0

- The player plugin no longer includes internal motion controls or frame capture. Skin pack hot reload and editor feedback remain available.
- Wear counts each skin and item once across materials and views. Changing a skin while a result is pending keeps the original wear key. Menu previews and icons cannot earn wear.
- The short shotgun inspection now starts with palm contact. The left hand clears the model before the upward flick. The front section finishes moving after the right hand stops.
- Duplicate skin IDs and outdated selections can no longer assign a skin to the wrong item or block the next matching skin.
- The plugin skips the inspect camera lookup when no inspection is active.

## Editor 1.2.3

Installs the ForgeSkin plugin 1.1.2 and ForgeCore 1.2.3 into your profile, so skin effects on equipping an item or using a syringe now show.

- A command line, `forgeskin`, does what the window does: skins, characters, sounds, sights, snapshots, exports and installing into a profile. Turn it on under the gear, Local AI control. Anything that writes into a profile or the game asks for a confirmation and is refused while the game runs.
- Adding the first pattern, wear or gradient layer no longer freezes the window for several seconds.
- Undoing a new layer or attachment goes back to the part it was on instead of an empty property panel.
- Exporting a skin mod remembers each mod's version and description: the next export starts one version up.
- Installing the plugin never downgrades: a newer ForgeCore or ForgeSkin in the profile stays, whoever put it there.
- The installed editor and the installed map workshop share the game folder and the added profiles.
- Every command an assistant can use now explains each setting with examples, and a mistyped one can no longer remove the wrong layer.
- A wrong camera setting leaves the character preview unchanged.
- Switching skins cancels pending decal and tile edits. Editing a character leaves the weapon skin’s undo history untouched, also for edits an assistant makes.
- The Apply button and work cards track the same edits and color variant. Clear an empty property search with Escape or the reset button.
- Opening a project file no longer overwrites newer work in your library. You choose which one to keep, and the other becomes a snapshot.
- Closing the window, restarting to update and long stretches of editing no longer lose the last changes. A failed save keeps the window open and asks.
- Imported models are kept beside the work instead of only in the cache. A missing model is listed when the work opens and can be picked again.
- Moving a skin to another gun keeps its snapshots. Character skins have snapshots too.
- The pack check points out toon materials whose animated layers or kill wear will not play in game.
- Fixed: a character file with no model did nothing when opened, the launch after Save As opened the original, and clicks in a card's snapshot window closed it.
- Large metallic and smoothness bakes no longer stall the window.
- The 3D view starts on Select (V): handles show on the gun’s parts only after G, R or S.
- A part with one material opens straight on its textures. Position, model and attachments are on its last page.
- Paint layers stay listed above the selected layer’s settings and can be dragged into order.
- Right-click a part, in the tree or the 3D view, for its add menu. Press ? for every shortcut.
- Events & sounds lists everything a skin does on a kill, a shot, a reload and so on.
- A File menu holds new, open, recent works, save to file, snapshots and the pack check. The export menu keeps game-file patching under Advanced.
- Fixed: picking a picture from a texture slot did nothing, the + menu of an unselected part closed under the pointer, Replace texture stopped on the part page, and Ctrl+S on a character saved the gun behind it.
- F2, Ctrl+D and Delete work on attachments, paint layers, animated layers and code effects. [ and ] fold the side panels (was Ctrl+B and Ctrl+Alt+B).
- The colour sections are split into what players choose and your own swatches, under clearer names. Decal pictures have names, greyed buttons say why, and notices no longer cover the properties.
- Saving, installing and equipping report their results separately, and a failed step stops an assistant’s run of commands. Switching to another work while a change is being checked cancels that change.

## Editor 1.2.2

Not a plugin version: the editor's own release on GitHub. Comes with the ForgeSkin plugin 1.0.9 and ForgeCore 1.1.2 (the same files as on Thunderstore) and installs them into your profile, so the plugin fixes listed under 1.0.9 reach players who install through the editor.

- Fixed: character `.glb` import now accepts models exported from Source Engine / Blender workflows (vertex colors or custom attributes, more than 4 bone weights normalized to the top 4, zero-weight vertices, optional extensions, scene cameras, missing normals or materials, `KHR_texture_transform`, duplicate bone names, and helper line/point primitives), with automatic fallback to the converted mesh when the raw file cannot be previewed directly.
- Improved: Source Engine (`ValveBiped`) automatic bone matching now recognizes numbered head bones (`Head1`) and 0-based finger chains (`Finger0`–`Finger4`).
- Improved: all character import error codes now show localized messages instead of raw error codes.

## Editor 1.2.1

Not a plugin version: the editor's own release on GitHub. Comes with the ForgeSkin plugin 1.0.9 and ForgeCore 1.1.0 (the same files as on Thunderstore) and installs them into your profile, so the plugin fixes listed under 1.0.9 reach players who install through the editor.

- Changed: a skin mod made with **Export as Thunderstore skin mod** depends on NAinfini-ForgeSkin-1.0.9 (was 1.0.8).

## 1.0.9

- Fixed: after a level, the skin picker shows each skin's own picture again instead of the generic icon; a cached skin texture, mesh or picture found destroyed is read again from its pack and logged once (`skin-asset-dead`) instead of being worn blank.
- Fixed: a first-person gun whose skin has code effects no longer shows flat white or grey: the effect copy shows the skin's texture from the first frame, is made again if the graphics card dropped it (`skin-fx-canvas-lost`), and a base texture found destroyed reloads the skin from its pack (`skin-asset-dead`); taking a skin off puts the game's texture back only where the effect copy is still shown.
- Fixed: two gear showing the same game material no longer leave it unprotected when one of them takes its skin off, which could turn the other magenta after a drop.

## Editor 1.2.0

Not a plugin version: the editor's own release on GitHub. Comes with the ForgeSkin plugin 1.0.8 and ForgeCore 1.0.9 (the same files as on Thunderstore) and installs them into your profile, so the plugin fixes listed under 1.0.6, 1.0.7 and 1.0.8 reach players who install through the editor.

- Changed: a skin mod made with **Export as Thunderstore skin mod** depends on NAinfini-ForgeSkin-1.0.8 (was 1.0.5).
- Changed: when the editor reads a character work's model, it first checks that the pack holds the model's description and counts it as missing only when it is absent; any other read error is no longer hidden as "missing".

## 1.0.8

Requires ForgeCore 1.0.9.

- Fixed: your melee weapon keeps its skin on every drop, not only the first.
- Fixed: with food's Skins mod installed, levels no longer turn dark from the third drop on.
- Fixed: in the skin picker, cards at the top and bottom edge, the original-look card included, stay drawn while you scroll and are cut off at the list edge; Chinese names no longer show below the picker.
- Fixed: in the skin picker's gear list every weapon shows its whole icon (the ACCRAT STB showed pieces), and packs and tools such as the ammo pack show a picture of the item instead of a plus sign.

## 1.0.7

Requires ForgeCore 1.0.7.

- Fixed: the original-look card shows the game's icon only once that icon is drawn in the original look; while it is being drawn again after a skin was taken off the card stays empty instead of showing the old skin.
- Fixed: gear icons whose look changed (a pick, the charms or moving parts switches, a skin that loaded late) are no longer drawn again while a level runs, where the game builds each gear in the scene to photograph it; they wait until you are back in the lobby or the menu, and the inventory shows the cached picture meanwhile.
- Changed: once per drop, about ten seconds after the level is entered, `forgeskin.log` records how many of the level's lights exist and are on, the culling system's light lists, the cameras and the skinned gear (one line starting `level lights, drop`), to find why some players' level lights go dark from the second drop on.

## 1.0.6

Requires ForgeCore 1.0.7.

- New: a **Weapon charms** switch in the skin settings; off, the pendants hanging on weapon skins are hidden on every gun you see, on your screen only.
- New: a **Weapon moving parts** switch in the skin settings; off, parts that spin or slide (such as a turning muzzle) are hidden on every gun you see, on your screen only.
- Fixed: gear icons in the lobby loadout and the skin picker show at once on launch again. ForgeSkin remembers which skin look each cached icon was drawn with (`BepInEx/config/ForgeSkin.icons.json`) and draws again only the icons whose look changed (another skin, a rebuilt pack, other colours, back to the original, or the charms and moving parts switches, which now redraw the icons they affect too); such an icon keeps its old picture until its skin has loaded and is drawn once, with the skin, instead of first without it. The first launch with this version still draws every skinned icon once.
- Fixed: the skin picker keeps only the pictures of the cards on screen and a few around them (at most 24) and loads them nearest first as you scroll, letting go of those scrolled far away, instead of holding every pack's picture (about 300 MB with 266 packs). The first character cards and the first cards of each gun are read before the picker opens, so it opens with pictures.

## Editor 1.1.9

Not a plugin version: the editor's own release on GitHub. Comes with the ForgeSkin plugin 1.0.5 and ForgeCore 1.0.6 (the same files as on Thunderstore) and installs them into your profile.

- Changed: an icon bar runs down the left edge of the window, as in a code editor, and opens the panels beside it: the works, the parts tree, search (Ctrl+F) and grip and aim. Clicking the open panel's icon closes the left side (Ctrl+B); the properties on the right have no bar, close from their title row (Ctrl+Alt+B) and open again when something is selected; both are remembered. The help stays a large window from the book button in the top bar, and its links close it and open the panels they name; the log stays the button at the bottom left of the status bar and opens under the 3D view. On the character side the six steps are icons on the left bar (a tick when done, a red dot when bones are missing or a check fails) and each opens its own list: the model's counts, the joints without a bone, the materials, the hair and skirt groups or the checks. Opening a work card shows its parts tree.
- Changed: the window is laid out again. The work library opens from the left icon bar, and the open work's name and state are at its top; undo, redo, **Apply to <profile>** and **Export** sit on the top bar too. The left side is one tree: the whole gun (its look and colours, sight and sounds), then each part, its materials (a readable name, renameable, with the game's name beside it), each material's paint and animated layers, and the part's attachments and effects. Only a material keeps pages (textures, paint, animated); a part, an attachment and every layer are one page each, and an attachment no longer has a sounds page. The header's kind goes back up a level. The 3D view's buttons float over it in small see-through groups at its edges, and the camera frames the gun or the character clear of them, again when a side panel opens or closes until you move the camera: the item's name top left, perspective / orthographic and move / rotate / scale top middle (icons and keys only on a narrow view), the view cube top right with light, auto-rotate and frame selection under it, and **Simulate** with the four most used events bottom middle (the rest under **More**). On the character side **Whole model / First-person arms** is top left, **Show bones** top right and the moves bottom middle, with **Try** gathering the three swings on a narrow view. Undo and redo sit on the top bar right after the editor's name.
- New: every settings page has a search box and **Changed only**; a changed setting shows a dot and a button back to its default (the toon reset works the same way). Settings used rarely are folded under **Advanced**, whose heading lists them; an empty section is one line with its add button. A slider and its number are one control.
- New: on the character side, materials and spring bones are listed in groups, can be selected several at once (a setting that differs among them shows as mixed) and light up between the list and the 3D view; the arms step lists its materials, and the motion is picked from one list.
- Changed: the editor's colours are one neutral grey scale with orange as the only accent, in four type sizes.
- Fixed: a paint layer row no longer puts a button inside a button.
- Fixed: making a new work on the item that is still opening no longer leaves the 3D view on "Reading models and textures from the game…" for good, and picking an item whose load failed loads it again.

## 1.0.5

Requires ForgeCore 1.0.6.

- New: a **Cloth and hair physics** switch in the skin settings; off, skirts and hair keep the model's own shape.
- New: a weapon skin's materials can use the toon shader.
- New: the Bio Tracker has a scan event, the moment a tag goes out, for attachments and colours to follow.
- New: character packs can carry pre-compressed textures.
- Changed: character spring bones bend no further at each joint than the model they were made from allows (`limits` in the character's springs), in the directions it allows: a limit is a cone, or a hinge or spherical range about its own centre (a ponytail that may lift only away from the back no longer swings out sideways); bones that model holds still no longer swing. Packs without limits move as before; packs converted before this need converting and importing again to get one-way joints.
- Fixed: weapon charms move once a frame just before the camera draws, from where the gun is drawn, instead of a frame behind it (with ForgeCore 1.0.6 they no longer flip back and forth while walking).
- Fixed: a skin's colour on a display screen (the Bio Tracker's, the C-foam launcher's, the sentries') no longer turns the screen almost black: its glow intensity 1 is now the game screen's own brightness, the colour sets only the hue, and the screen's glow stays on, so its bars and readouts stay readable.
- Fixed: the picker's preview pictures no longer stay on "preparing" when many character packs are installed.
- Fixed: the skin picker no longer fills the log with red lines about gear icons.

## 1.0.4

Requires ForgeCore 1.0.5. Skin packs exported by editor 1.1.8 need this plugin version.

- Changed: every weapon inspect is made again: the hands and elbows drive the game's own arm IK (nothing writes the bones directly), every gun type and melee weapon has a new motion.
- Fixed: a character model's thin fingers now close part of the way onto the gun, so they float less far from it, also in inspects (with ForgeCore 1.0.5).
- Changed: a skin pack's own inspect motions are now `inspect/<id>.json`; an old `inspect.json` is not played any more.
- Changed: attachments and colours follow an event's motion, the sprint trigger included.
- Fixed: the ammo screen's backing plate follows an irregular frame instead of a rectangle.
- Changed: several skin packs of one mod share one texture library.
- Logs: a field the plugin does not know in a skin pack is named once (`skin-field-unknown`) instead of being ignored silently.
- Fixed: another mod's materials on a gun are left to that mod instead of being overwritten by the skin.

## Editor 1.1.8

Not a plugin version: the editor's own release on GitHub. Comes with the ForgeSkin plugin 1.0.4 and ForgeCore 1.0.5 (the same files as on Thunderstore) and installs them into your profile.

- Fixed: the preview no longer shows a display screen (the Bio Tracker's) as a flat glaring white light; without the picture the game draws on it, it shows the screen dark, as the game does.
- Fixed: building a pack softens the brightest range of a gear's base colour to what the game's own gear can show, so a gun no longer washes out white when inspected; the preview shows the same. Lenses, light cones, decals, glass, glowing parts and holographic attachments keep their brightness.
- New: several skin packs of one mod can share one texture library; identical files are stored once when you export the mod.
- New: exporting a mod can limit every texture's longest side (as is, 2048, 1024 or 512; the game's own gear textures are at most 2048) and can use a smaller texture encoding (slower to export); both choices are remembered.
- New: an exported mod can carry your own README file; credits are still added, and each skin is listed once.
- Changed: the preview matches the game for aiming (the aimed view), holographic lenses, mount point markers and material blend modes; the reticle layers show as the game draws them, and swapping a reticle image shows the image in its own colours.
- Changed: the ammo screen's backing plate follows the frame's outline instead of a rectangle.
- New: attachment animations: built-in movements, and colours that change with game events; several always-on movements on one attachment run together, and a movement that cannot be played is reported instead of skipped.
- New: the skin warnings list the fields the plugin does not know in a pack.
- New: importing a Skins group converts a swapped gun mesh into the matching part's model; what cannot be converted is listed in the import report.
- Changed: the tutorial and its screenshots match the current screens.
- Changed: a ForgeSkin or ForgeCore your mod manager installed is kept when it is the same version as the editor's or newer; the editor no longer asks to replace it, so you can apply skins in your usual profile.
- Changed: updates ask twice: the editor asks whether to download a new version, and once it is downloaded, whether to install it (which restarts the editor). Nothing is installed until you choose to.

## 1.0.3

Needs ForgeCore 1.0.4.

- Fixed: a skin no longer covers a free-standing holographic sight with an opaque lens; a vanilla lens only takes the skin's reticle, so you see through it again.
- Changed: changing skins stutters less: models and skin meshes are built over several frames, and skins are not released and rebuilt inside a level.
- Changed: there are no skins for every gear any more. A sight, magazine, light, lens or ammo change belongs to one gun's skin and shows on that gun alone; the same sight on another gun keeps its own look. A pack an older editor made for no gear, and an `active.json` that still lists `global` skins, are not worn and say so once in the log (`skin-global-unsupported`): open the work in the editor and make it a gun's skin. Nothing changes in what teammates exchange: such skins were never shared, so players on this version and on 1.0.2 still see each other's skins as before.
- Logs: a `forgeskin.forge` placed in `BepInEx/plugins` itself or deeper than the mod's own folder (a mod zip unpacked with its top folder), and a skin pack lying in the plugins folder without a marker that lists it, are now named in the log with where they belong (`skin-pack-misplaced`) instead of being skipped without a word.
- Logs: a teammate wearing a skin you don't have installed (`skin-look-missing`) is now a warning instead of an error, and the log names the player instead of an ID number.

## Editor 1.1.7

Not a plugin version: the editor's own release on GitHub. Comes with the ForgeSkin plugin 1.0.3 and ForgeCore 1.0.4 (the same files as on Thunderstore) and installs them into your profile.

- Changed: sights, magazines, lights, lenses and ammo are no longer offered as targets of their own; change them in the skin of the gun that carries them. Building a skin that names no gun, tool or item is refused with a message saying so.
- New: opening a work an older editor made for a sight, magazine, light, lens or ammo alone asks for the gun it goes on. The material changes that gun has are kept, attachments and part changes on a part it has too, and everything that does not fit is listed; the work moves to that gun and the old file goes to the Recycle Bin.
- Changed: a Skins export leaves out a pack that names no gun and says so in its report.

## Editor 1.1.6

Not a plugin version: the editor's own release on GitHub. Comes with the ForgeSkin plugin 1.0.2 and ForgeCore 1.0.3 and installs them into your profile.

- New: replace a part. The first click on a part lists the pieces that can be swapped and a command to replace the whole part; what cannot be swapped is greyed out with the reason.
- New: the gun light's beam point is read from the game and can be dragged in the 3D view; it is saved with the part layout.
- New: swap a whole gun for one imported model, and a Sight page for the lens, reticle, magnification and aiming.
- New: installing the plugin keeps one copy each of ForgeCore and ForgeSkin where the mod manager keeps them; other copies go to the recycle bin with a notice. After installing, the editor reads the game's log and tells you in one sentence why a plugin was refused. A development build builds ForgeCore from source and no longer needs a ForgeCore package.
- Changed: no internal names are shown to the author (part ids, model file names, unnamed pieces are called by part name and number); long explanations move behind an i icon and empty lists say one line; the works list no longer cuts titles; the first tutorial picks the gear and creates the skin in one step and the left column goes straight to Parts or Steps after creating a skin or importing a character; long folder paths in Settings are cut in the middle; three English button labels that were cut off are shorter; the character view's action buttons sit at the bottom like the weapon view's.
- Fixed: importing a model onto the Buckland SBS III or the PDW (any part) turned the whole window black. These guns have two pieces of one name in a part, which the mount list showed twice; only the first of them can be moved, as in game, so the second is no longer listed.
- Fixed: undoing or redoing a charm out of the scene no longer fills the console with an error every frame.

## 1.0.2

Needs ForgeCore 1.0.3. In multiplayer the host and every client should update ForgeCore.

- Changed: a gun with a charm costs less each frame: the rope's mesh is written to the game in one copy instead of two calls into the game per vertex, and the cord's round sections are not recomputed with sine and cosine every frame. The charm moves as before.
- Fixed: a gun built while the game was drawing the weapon picture of the same gun could be taken for the picture's gun and miss its skin. The picture's gun is now told apart exactly.
- Logs: a character model with no bone for the upper chest or a shoulder, which many skeletons (most MMD models among them) do not have, no longer writes a warning; the bone above carries those parts, and the log notes it at info.
- New: skins for your bots. The host sees a SKINS button on each bot's bar and picks the character and the skin of each of its guns; everyone in the lobby sees the bot dressed that way.
- New: characters for other players, on your screen only. With a character pack installed, each other player's bar has a SKINS button where you pick the character you see them in. You see the character they picked themselves; if they picked none or do not have ForgeSkin, the one you chose for that player's slot; if you chose none, the original. The choice is kept on this machine by slot. Nothing is sent to anyone.
- New: hand shape and fingers. A gun skin can choose how each hand holds that gun (one of the game's own grips), and bend every finger joint by hand in the editor. The hand shape shows on your hands in first person; the finger bends show there and on your body in third person. A skin that sets them needs ForgeSkin 1.0.2 or later.
- New: character models that are not a whole human. A creature without fingers, with one arm or leg, or with unlike sides now works as a character skin: only its hips need a bone. A part without a bone keeps its shape and moves with the part above it, a hand whose arm is incomplete does not reach for the gun, and a model without both upper arms shows the game's own arms in first person. A pack made this way needs ForgeSkin 1.0.2 or later.
- New: sight reticles. A gun skin can replace the reticle in a holographic sight's lens, up to three picture layers, each with its own colour, strength, size, depth and on or off. Only you see it, when you aim down the sight. A skin with a reticle needs ForgeSkin 1.0.2 or later.
- New: inspect your weapon. Press the inspect key (I by default; change it under Forge mods on the game's key settings page) with a gun in your hands, skinned or not, to turn it over and look at it, then bring it back. Each kind of gun has several motions and each press plays one of them at random, never the same one twice in a row: pistols are turned over, or tossed up end over end, hanging a moment at the top, and caught with a little give in the hand; pistols, revolvers and compact guns also dip the muzzle to show the sights, and pistols and revolvers turn to show the muzzle at a slant; a gun with a magazine can have it slip out a little and get slapped home; the Shelling Arid 5 and S49 also drop the magazine into the other hand and bring it up before your eyes with its top round toward you, or pull the slide back a little to see the round in the chamber; revolvers spin twice on the finger, and the Mastaba R66 swings its cylinder out and spins it while the Bataldo 3RB breaks open, the other hand pushing from under the cylinder and letting go before it spins, each snapped shut with a flick of the wrist; rifles, shotguns, machine guns and snipers are turned in both hands, or held by the stock, panned across, tossed straight up and rolled over once, then turned to their other side; rifles and shotguns also pull the magazine out to look at it and slap it back, pull the charging handle back to show the round in the chamber, or are turned to look along the barrel, and pump shotguns rack the pump; machine guns drop the box magazine into the other hand and slap it back, pull the charging handle, or are panned slowly across the view; snipers pull the bolt back to show the round, look at the magazine, or bring the scope up close. The other hand's fingers pinch the slide, push the cylinder with the thumb, close round the magazine and slap it flat. A skin that hides a part a motion moves (the magazine, the slide, the cylinder) leaves that motion out for that gun. Firing, aiming, reloading, melee, using, sprinting, opening a menu or being hit ends it, and nothing you press is held back. Teammates see your wrist turn the gun. Known issue: rifles, shotguns, machine guns and snipers are held badly while their right side is shown; this is fixed in a later version.
- New: swap a whole gun. A skin can replace the entire gun with one imported model: the game's own parts are hidden and the four hold points are placed by rule. A skin that does this needs ForgeSkin 1.0.2 or later.
- New: sights. A gun skin can set a sight's lens (an imported mesh or a flat plane, in the look of a vanilla sight), its reticle and its magnification, which applies in your first-person view when you aim. A reticle layer that is switched off is now hidden in the lens instead of left faintly visible. A skin with a sight needs ForgeSkin 1.0.2 or later.
- New: the gun light follows the model. When a skin replaces the part the gun light sits on, the beam comes out of the light point the model gives it.
- New: skins can bring their own inspect moves. A skin pack can add inspect moves for its gun (or for every gun of a type), which join that gun's own moves while you wear the skin. Teammates with the same pack see them too. A pack whose inspect moves are broken is not loaded, and the log says why.
- Fixed: character models are now drawn with Forge's own shader, which fixes the strange glow when moving fast or inspecting a gun (Tda Miku Append TdaStyle's first-person arms took on the colour of the gun). Needs ForgeCore 1.0.3; the packs need no update. A skin pack whose metallic, smoothness or glow strength is not a finite number is now refused when it loads instead of reaching the shader.
- Fixed: the inspect key no longer needs a second press. A press made while the gun was not quite ready (just after a reload, a swap or a shot) is kept for half a second and plays as soon as the gun is free; one that never could is written to the log with the reason. Inspecting works while crouching too; when a press is refused, the log now lists why. A motion that cannot be framed for a gun in your hands (it would leave the gun out of view or bring it into your face) is dropped for that gun and another one plays on the same press, instead of nothing happening.
- Fixed: after joining a lobby that others were already in, everyone in it, you included, stood in their original look until someone changed a skin. Character skins now go on as soon as each figure appears.
- Fixed: on the loadout page opened from the menu during a level, your figure and your teammates' stood in their original look until you picked another character and back. The figures keep their characters while the page is closed, so they show them as soon as it opens.
- Changed: inspect feels like a hand holding a gun: every move has a little wind-up, follow-through and settle, the wrist stays inside what a wrist can do, and the other hand's fingers rest against the gun instead of going through it. Every kind of gun has three general moves plus its own, and melee weapons can be inspected too.
- Changed: inspect no longer jerks: finger movement is smoothed and played at 120 frames a second, a hold that cannot close around the gun is replaced for that part by the plain version (a line in the log), and the moves are worked out in the background once you pick the gun up, so the key plays at once.
- Changed: inspect grips: the charging handle is really pinched, a magazine is taken in a bottle grip (hand opens, moves, closes), and a hand that supports the gun wraps round it.
- Changed: a model imported into a skin can carry its own collision shapes (`COL_` nodes) and parts that always turn to your camera (`FACE_` nodes).
- Changed: less work every frame: finger poses skip joints with no bend, a held item is checked ten times a second, and the gun in a weapon picture is worked out once.
- Changed: ForgeSkin's glow uses one glow unit shared with the editor screens (needs ForgeCore 1.0.3).

## 1.0.1

Needs ForgeCore 1.0.2. In multiplayer the host and every client should update ForgeCore: a client's kills come from the host's ForgeCore.

- Fixed: on a client, kill and damage screens, kill sounds, Kill and Hit flashes and wear with kills counted nothing. They now show in the frame of your hit and are corrected when the host's result arrives (a kill that did not happen is taken off the screen); wear with kills follows the host's result only.
- Fixed: on a client, Miss flashes and the accuracy screen judged most hits as misses; they now follow your own shots, the same as on the host.
- Fixed: a teammate's character skin turned flat pink once the level started.
- Fixed: hologram rings on your gun (such as Critical Line's) were drawn in the middle of the screen while you danced or did another action seen from behind.
- Two skin packs with the same skin: the newer file is used, and the log says where both are.

## 1.0.0

First release on Thunderstore. Needs ForgeCore 1.0.1, which the mod manager installs with it. Skins are separate mods that depend on this one; install them from Thunderstore or make your own with the ForgeSkin editor.

- Weapon skins on your own gear: replaced textures and materials (precompressed in the pack, so a skin goes on without a stall), models mounted on the gun or replacing its parts, charms that swing on a rope or chain, live screens (ammo, kills, damage dealt and taken, accuracy, health, infection), animated layers, code effects drawn live, holograms, wear stages, and flashes and sounds on game events (kill, hit, miss, fire, reload, aim, low ammo, empty, going down, revived, ...; kill sounds per enemy).
- What you leave in the world wears your skin too: the sentry and mines you place, your gun's dropped magazines, and pickups whose item has a skin.
- Character skins: replace your whole character with an imported humanoid model. It moves with the game's own animations, the original character is hidden, and where you can be hit stays the original's. Hair, skirts and ribbons swing and rest against the body; in first person you see the model's own arms. Each player chooses how toon materials are drawn on their screen (`Toon` in `ForgeSkin.cfg`).
- The SKINS picker in the lobby (button or rebindable key, English and Chinese): gear and character slots, skin cards with the picture each pack carries, colour schemes and player colours, the adjust page for what a skin lets you change, and the settings behind the gear in its title bar.
- Teammates who have the same skin pack see the skin, colours and adjustments you picked, on your gear and your character, and you see theirs; gear whose skin they do not have shows its original look, and the picker says which Thunderstore mod to install. With ForgeReplay, replays show each player's skins.
- Skins come from skin mods in the plugins folder (a `forgeskin.forge` file lists their packs), from the skins folder `BepInEx/ForgeSkin/skins` the editor installs into (followed while the game runs), and from other plugins through `SkinPacks.Register`.
- Errors are written to `BepInEx/LogOutput.log` with a code each; `BepInEx/ForgeSkin/forgeskin.log` is what the editor reads after "Apply to game".
