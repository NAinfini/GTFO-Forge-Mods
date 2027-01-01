# Changelog

## 1.2.3

Everyone in a lobby needs this version.

- Fixed: after the host left a game with bots, crashing or losing the connection, no one took over and the level stood still for good. A remaining player now becomes the host.
- Fixed: after a host change, Forge mods were not told who the new host was.
- Fixed: a player who joined or rejoined a level under way was told after half a minute that the host did not have the Forge mods.
- Fixed: a glow on most building pieces was refused. The piece keeps its own texture and colour, and now glows.
- Changed: making a player louder or quieter now changes only how far sleeping enemies hear them. Light and flashlight detection use the real distance.
- Fixed: a player whose special weapon is put away behind a borrowed gun can be given ammunition by teammates.
- Fixed: one sound that failed to load left every later sound loading forever.
- Fixed: one mod sharing too much data between players could stop other mods from syncing. The extra data is now refused and logged.
- Fixed: one failing slow zone, or one failing part of the interface, no longer stops the others.
- Fixed: a player whose installed content differed from the host's a second time is refused and reported again.
- Fixed: a key binding file that could not be read at startup is no longer overwritten with the defaults.
- Changed: loading large skins and content uses far less memory and no longer stalls the game.
- For mod authors: there is a new way to be told when players join or leave, which the game cannot overwrite.
- For mod authors: a change to a player's speed, damage and the like now applies only on the machine that makes it. To affect everyone, make it on every player's machine.

## 1.2.2

- An error in one mod's world-change, table, lobby value, content list, player motion, player look or HUD reading handler no longer stops the other mods' handlers.
- A file hash cache that cannot be written is logged once.

## 1.2.1

- Fixed: hiding a player's original body (such as when wearing a character skin or boarding an exosuit) now also turns off vanilla helmet interior visor lights in the lobby, elevator, and level, while leaving player and weapon flashlights untouched.

## 1.2.0

- Reloadable Rundowns can release local progression tracking and cancel a queued reply without deleting any saves.
- Hosts can now stop exit scans before unloading a floor, including when closing a replay.
- Lobby buttons and loadout strips now share the available rows in the same frame. If a strip cannot fit below APPAREL, it stays hidden and the log reports the available space.
- Clients now process an early start signal after the elevator lands, even without ForgeEngine.
- Local progression hooks load when a mod first delegates a Rundown. Existing records and explicit progress reads and resets still work.
- The solo session check covers both player slots and the lobby list.

## 1.1.2

- Fixed: with Toon set to Forward, your own flashlight keeps its round beam shape (its cookie mask in the shadow atlas) instead of clipping to a hard square while still skipping your own gun's shadow.

## 1.1.1

- Fixed: toon and cut-out surfaces worn on your own first-person body take their light from where they are drawn on the screen, as the game's own surfaces do. While aiming through a high-zoom sight (such as the HEL rifle's), they no longer read the light of the screen edge, which turned the lighting sideways and left dark patches.
- Fixed: with Toon set to Forward, characters lit by your own flashlight no longer turn dark on the upper body while you hold a rifle whose sight sits over the flashlight (such as the HEL rifle): your own gun's shadow is no longer cast from your flashlight onto them.
- Changed: with developer logs on, loading ForgeVisual's shaders writes which shader source is installed (`visual-forgevisual-shaders-loaded`).

## 1.1.0

- Fixed: the slot column on the left of a picker (such as GEAR in the skin picker) sometimes ignored clicks after returning from a level.
- Fixed: a consumable carried in the backpack (such as glow sticks) gets its picture in the HUD and menus from its item type's own model, instead of none.
- Fixed: a menu screen (such as the ForgeReplay list) keeps its scroll position when it is built again: clicking a recording, a toast, or a new or converted recording no longer jumps the list back to the top.
- Fixed: choosing a row of a menu screen (such as a recording in the ForgeReplay list), a toast, or a page change inside one window no longer makes the whole screen flash: only what changed is drawn again, in place.
- Fixed: the scroll bar of a menu screen window stays level with the list after the list is drawn again or changes height, not only after the mouse wheel.
- For mod authors: `MenuScreenWindow.Content`, `Refresh`, `Select`, `RowCount`, `SetHeader` and `Shown` draw one window again in place. The widest window now keeps the toast's room itself, so `MenuScreen.ToastRoom` is always 0 (kept so screens built against 1.0 still load and lay out the same).

## 1.0.10

Only inside the local map workshop 1.0.3, not on Thunderstore. Its change is listed under 1.1.0.

## 1.0.9

ForgeSkin 1.0.8 needs this version.

- Fixed: levels no longer turn dark from the third drop on when another skin mod (such as food's Skins) is installed.
- Fixed: a model attached to a gun finds its gun even while the gun is still in the backpack as it finishes spawning.
- Fixed: in picker lists (such as the skin picker), cards at the top and bottom edge stay drawn while any part of them is in the list and are cut off at the list edge, Chinese names included, instead of drawn past it; in a two-column list the left card of a row no longer disappears at the top edge while its neighbour stays.
- Fixed: weapon icons the game draws off-centre (such as the ACCRAT STB) show whole in menus, picker lists and the HUD instead of in pieces.
- Added for mod makers: `ItemModelIcons.Of(ItemDataBlock)` gives the picture of an item type with no item of it built, such as in the lobby.
- Added for mod makers: `Gear.ItemOf(holder)` gives the item a gear part belongs to, hidden items included.

## 1.0.8

- Fixed: the game's icon file of a gear is read once per session instead of at every refresh of the picker, which made a new texture each time and never let it go.
- Changed: with developer logs on, each close of the picker writes one line saying what closed it and what was pressed last (`ui-picker-closed`).
- Fixed: a procedural pattern painted onto a texture (a weapon skin's code effect) gives back the render target that was active before it, instead of leaving its own texture active.
- Fixed: the off-screen draws the library makes (item pictures on the HUD, character models and effect shaders drawn once ahead of use) share one hidden camera for the whole session instead of making a new camera each time; the game keeps a record, with a texture of its own, for every camera that ever draws and never lets one go, so those records no longer pile up drop after drop.

## 1.0.7

ForgeSkin 1.0.6 needs this version.

- Added: `PickerSource.Shown(slot, tab, firstEntry, lastEntry, firstSlot, lastSlot)`, called when the cards or slots in view change, so a source can load its pictures as they scroll into view and let the others go.
- Fixed: the cropped copies the picker, lobby strips and HUD draw of a picture are freed once that picture is destroyed; they were kept for the whole session.

## 1.0.6

ForgeSkin 1.0.5 needs this version.

- Added: a switch for character cloth and hair physics (`Chains.Enabled`, on by default); off, cloth and hair hang in the model's own shape.
- Fixed: a skirt no longer passes straight through the legs: the leg capsules are fitted to the skirt in the model's own pose, not in the first game stance.
- Fixed: cloth bound while a model lies, sits or leans no longer stays held out sideways.
- Fixed: a weapon charm no longer jumps back and forth while running, and a chain waking from rest no longer pops.
- Fixed: long tails and hair with small joint limits settle while standing idle; joints the source model holds still give way to the legs and come back.
- Fixed: the body no longer pushes cloth out of its own shape.
- Fixed: the toon outline no longer paints black patches on two-layer cloth (a skirt's inner lining, a fold seen at an angle).
- Fixed: your own character model is no longer seen from the inside in first person.
- Changed: toon characters in the lobby are lit at the lobby lights' real strength (the red fill no longer drowns the white light), ignore fog left from the last level, and get highlights in their own colour instead of white.
- Fixed: the skin picker no longer fills the log with red "Could not get a valid path for gearIDChecksum" lines: a gear icon is read only once the game has drawn it (`GearIcons.TryGetDrawn`).
- Added: character models can carry pre-compressed DDS textures (`Dds`).
- Added: HUD components and fonts for custom in-game displays.
- Changed: toon surfaces under several lights show one shade line: all lights at a point are summed into one equivalent light stepped once, and the light without a common direction is added softly, in both toon lightings and in the lobby. The deferred toon takes that direction from the level's lights where they explain the light it sees, no longer splits its lit side into half-stop bands, and still follows the game's shadows and lights such as flashlights.
- Changed: toon shade keeps the surface's own colour instead of going grey, with a warmer mid-tone band along the shade line (`_MidTone`, default 0.5); a shade ramp is read in colour.
- Changed: toon surfaces reflect only where their metal map says metal: metal parts show a reflection made in the shader (no texture) and a highlight whose width follows smoothness; skin, cloth and hair no longer get a highlight. Character packs and weapon skins need no re-export; packs exported before the importer stopped marking toon materials as metal still show those materials as metal until re-exported.
- Changed: the toon outline of a character model no longer breaks at hard edges, UV seams and where parts meet: the outline is pushed along welded normals computed once when the model is built (`OutlineNormals`, stored in the mesh's second UV set).
- Added: a chain joint can have its own limit (`ChainLimit`: a cone, a hinge or a spherical range about a centre direction of its own, as VRMC_springBone_limit has them; `ChainShape.Add(..., limit)`, `Chains.Bind(..., limit)`) in place of the preset's, a cone of 0 holding it at its bound bend; character packs use it for the source model's joint ranges, so a joint that may turn only one way (a ponytail that may lift only away from the back) no longer swings every way.
- Fixed: character spring bones (hair, skirts, sleeves) on lobby figures move: the figures stand in the menu's own space and units, and their chains were skipped as too far from the eye and kept the model's bind shape (sleeves sticking out level). A chain is now skipped by distance only when the eye's camera draws it, and measures that distance in its own metres.
- Added: `ChainSpec.Scale`: world units per metre of a chain; gravity, the radii and the solver's jump, speed and body limits grow with it, so a chain on a model shown larger moves as at its own size.
- Fixed: a weapon charm no longer flips back and forth while walking: chains follow the anchor's and the body's velocities through a short smoothing, so uneven frame times and positions read a frame late no longer kick them.
- Changed: character spring bones: long and short hair are firmer and settle sooner; skirts, sleeves, ribbons and tails keep hanging when the hips or the arm they hang from bend, instead of standing out as if propped up, and bend at most 45 degrees a joint.
- Fixed: character spring bones (hair, skirts, sleeves, tails) no longer keep moving from small motions: a constraint stops a node instead of throwing it back, a joint past its limit is pulled back rather than snapped, and a chain at rest for 0.3 s falls asleep, held with its anchor at no cost until the anchor or a leg moves. Standing idle, cloth and hair are still within about half a second.
- Fixed: a fast turn or a dash no longer flings hair, skirts and sleeves apart and a skirt no longer billows: turning faster than the preset's limit carries the chain round whole, the nodes near the roots ride along with the turn, and each node is kept within a reach of its shape that grows down the chain (`ChainSpec.TurnLimit`, `RootFollow`, `Tether`, set by the presets). A charm has none of these three; it starts again without a jump after being put at rest, and its corrections stop it as the others do.
- Added: `ChainState.Asleep`.
- Added: `ChainSpec.Upright` and `ChainShape.Bound(x, y, z, w)`: a chain whose bound shape follows only the anchor's turn about the vertical (`Chains.Bind` sets the bound rotation).

## 1.0.5

This version is not compatible with older ForgeSkin and ForgeReplay; update them with it.

- Fixed: the gear picker's slot bar scrolls by slot when the slots do not fit: they no longer run below the APPAREL button; arrows above and below the bar, the mouse wheel and the gamepad cursor scroll it, and the chosen slot scrolls into view. More than about 25 slots used to draw outside the panel.
- Fixed: a character model (ForgeSkin) with fingers thinner than the game's hands closes them part of the way onto the gun it holds, in first and third person and in weapon inspects, so the gap is smaller; thicker fingers open a little instead of sinking in. The game's own hands are unchanged.
- Fixed: the stowed weapons and items of another player wearing a character model (ForgeSkin) follow the model instead of hanging in the air where the hidden original body is, also for bots and your own third-person body.
- Changed: the number of animation clips playing at the same time on one body is no longer limited to 4; a joint track is added as needed.
- Added: `FingerBend.ByJoints` takes the four fingers' sideways turn at the knuckle (`splay`, index to pinky, -1 toward the little finger to 1 toward the thumb, 30 degrees each way); `FingerBend.Splay(finger)` reads it. `ClipFingers.Read` gives the shape by joint that a hand's finger turns are.
- Fixed: `FingerBend.Spread` and `Oppose` turned the right hand's thumb the opposite way to the left's (behind the palm instead of in front of it); the two hands now mirror each other.
- Added: `ArmDrive` drives one arm joint by joint (upper arm, forearm, wrist and every finger joint turned or moved on its own, with a weight and a size per joint) through the game's own arm IK, and `GameHooks.FirstPersonRender` brackets the main first-person camera's culling. `FirstPersonWear` reads the five fingertips of a worn character model's baked hand; `ClipFingers.BendAxis`, `Bent` and `Fist` and `JointPlayer.WeighJoints` and `Base` are public.
- Changed: less work every frame: enemy puppets no longer re-read the enemy's AI, animator, damage and transform each frame, and the player action watch reads only the player's agent and slot.

## 1.0.4

- Added: diagnostic measurement for every Forge package: `HookCounters`, `DiagnosticCpuBudget`, `DropTimingMetrics`, `GenerationAttempt` and `GameFloor.Components`, moved here from Forge Engine so Forge Development can measure any level without it.
- Changed: the HUD kit does less each frame: it finds the game's weapon list pieces every two seconds instead of twice a second, keeps each element's pieces between measures, and checks the game's objects without calling into the game. The HUD updates as promptly as before.

## 1.0.3

In multiplayer the host and every client should run this version.

- Fixed: a hit on an enemy is not counted twice when packets are lost or late, and a client that lags behind no longer subtracts the same hit again from the health the host reports.
- Fixed: a large state sent to a player who just joined no longer holds back the updates every other player gets meanwhile.
- Fixed: a player who joined late could miss what the others had already shared (a picked skin, a chosen loadout, enemy health) until someone changed it again; a player who asks again is now sent everything again. A player who joins a level after a checkpoint reload stays in the host's world for that level.
- Fixed: character models (ForgeSkin) could stop moving with their players after the game removed one player's body, for example when someone left.
- Fixed: guns no longer flash in the middle of the map, for example at the start of a level or after a skin change. To draw each weapon picture the game builds the gun there, one part per frame; that gun is now hidden from every camera from its first part until the picture is drawn.
- Fixed: character models (ForgeSkin) are now drawn with Forge's own lit shader, their solid materials too, instead of the game's gear shader. This fixes the strange glow some of them showed when moving fast or inspecting a gun, such as Tda Miku Append TdaStyle's first-person arms taking on the colour of the gun. Other imported models keep the game's gear shader.
- Changed: imported models are built with tangents also without a normal map, which takes 16 more bytes of video memory per vertex. `MeshArrays.Build` no longer takes `computeTangents`.
- New: mods can bend the fingers of your first-person hands while the game keeps the hands where they are; ForgeSkin's weapon inspect uses it.
- Fixed: changing a gun's hand shape in first person (ForgeSkin's hand pose) plays through the game's own grip animation; playing it directly on the hand layer changed nothing.
- Added: `HumanRig.Links(bones, rest)`, `HumanRig.ArmWear(bones, rest)` and `HumanRig.Unposed(links)`. A model mapped onto the humanoid needs a bone only for its hips: any other joint without one is left out of the pose copy and keeps its rest pose on the bone above it, so a model without fingers, without an arm or with unlike sides follows a body (ForgeSkin's character models). A limb with a joint left out is not bent onto the body's, and a model whose hips rest on its own floor keeps its rest height; each is logged once. `HumanRig.Unposed(links, optional: false)` leaves out of its list the upper chest and the shoulders, which many skeletons have no bone for.
- Added: `GearIcons.IsBuilding(holder)`, which tells whether a gun is the one the game is building for a weapon picture (ForgeSkin dresses that gun for its picture).
- Added: `JointClip.FromTurns(rate, joints, turns, hips, name)`, a clip built in code with a name, so recordings show it and `JointClip.Find` finds it (ForgeSkin's weapon inspect).
- Added: the lobby button option `WithoutApparel`: the button also shows on a bot's bar (ForgeSkin's SKINS button for bots).
- Added: `SightLenses`, a vanilla sight's lens on any mesh: a copy of the game's holographic or thermal lens material that draws the same reticles (ForgeSkin's sight on an imported model; ForgeEngine's thermal sight now uses it too).
- Added: `HeldSettings`, one item's first-person settings and aim zoom changed without touching the blocks other guns share (ForgeSkin's sight zoom; the hold rule of a mounted gun now goes through it).
- Changed: less work every frame while weapon pictures are drawn and while fingers are posed; the game's gun in each picture is worked out once instead of every frame.
- Changed: local rundown progress is kept only for rundowns a Forge package registers. Rundowns MTFO loads from its own game data are no longer taken over and follow that mod's rules again.
- Fixed: when a hook on a game method that another mod also patches is refused, the log no longer attributes the other mod's patch to ForgeCore.
- Fixed: a body with a zero-length arm or leg bone no longer stops following its player's pose (character models, replay stand-ins).
- Changed: a settings row holds only its name and control; its explanation is the game's own hover tip, shown under the row like the game's.
- Fixed: world labels far away turned into solid white blocks at low resolutions; they use ForgeCore's own text font with wider edges.
- Fixed: four game hooks that never ran because the game inlines their target now sit on the code that runs: a special weapon's "needs ammo" state, the map page's disabled state (it was cleared by opening the map or taking damage), the melee push, and the weapon slot name translation.
- Fixed: the log of a hook that is refused, and the check that a hook target is safe to patch, now work for every package at run time, not only offline.
- Changed: the key settings page is one row per action (name, small label, key box); the trigger and hold time open on the row, a key used twice gets a red mark on its box with the reason in the hover tip, and key names are written the same way everywhere (arrows, Enter, digits). Disabled menu buttons say why on hover.
- Changed: less work every frame, with the same behaviour: time, focus and "who is the local player" are read once per frame; the HUD and crosshair write only when something changed; empty-table early outs in the hit, projectile, player-property and device hooks; outlines, sprites, effect copies and chain physics skip what has not changed; off-screen custom models are not posed; the stacked-volume hook is installed only when a level uses it.
- Changed: log lines of Info and Debug level are written only with the developer log on; Warning and Error are always written.
- Changed: imported models can carry their own collision shapes (`COL_` nodes) and parts that always face the camera (`FACE_` nodes); one drawn for the camera is turned just before culling.
- Added: `Frame.DeltaTime`, `Frame.Count`, `Frame.Focus`, `Frame.OnPreCull(modId, callback)` (ForgeCore owns the one native pre-cull subscription, held only while someone subscribes), `Frame.OnHudComposite(...)` and `Frame.StandInForHud` (a stand-in compositor for a mod that presents the HUD itself, with the outline drawn at full size).
- Added: `GunMount.HeldItem`, `JointPlayer.Manual` with `Pose()`, `ColourSpace.EmissionPerUnit` (one glow unit for every screen), `AudioKit.HasGameEvent`, and `ClipFingers` / `FingerBend` with `Models.BindArms` for finger bend clips on the game's own first-person arms.- Removed or changed public interfaces: none.
- Removed or changed public interfaces: `MeshArrays.Build` no longer takes `computeTangents`; nothing else.

## 1.0.2

In multiplayer the host and every client should run this version: with an older ForgeCore on the host, a client shows only basic hit feedback.

- Fixed: on a client, enemy health bars, damage numbers and kill marks showed nothing (the game settles a client's hits on the host only). They now show in the frame of the hit and are corrected by the host's result: a kill that did not happen is taken back and the bar gives back what it lost. The host sends enemy health to clients that have this version.
- Fixed: a teammate's character model (ForgeSkin) turned flat pink in the level.
- Fixed: a part a mod switches on and off every frame (a skin's flickering hologram) stays hidden while the first-person item is hidden; before, it was drawn in the middle of the screen during an action seen from behind.
- Fixed: your body in the view from behind (Forge Emote's dance) stands on your feet; it sank into the floor after crouching and floated after a jump.
- Added: `Combat.OwnHitPredicted`, `Combat.OwnHitSettled` and `Combat.OwnHitCorrected`, the local player's hits on enemies the same on host and client: shown at once, the host's result, and the difference between the two.
- Added: `GameHooks.EnemyHitSent`, the local player's hit request to an enemy with its damage.
- Logs: a missing toon shader, a library shader unloaded after loading and a person with no ghost material are each written once.
## 1.0.1

Everything since 1.0.0. This version stays at 1.0.x although it removes and changes public interfaces; each one is listed below under "Breaking" and "Interface", and mods that use them need to be recompiled. From this version on, 1.x only adds to the interface and removes nothing.

- Breaking: `HookFanout<T>`, `HookLease` and `HookDispatch` are removed; there is no replacement.
- Breaking: `ModelPictureView` is removed; there is no replacement (ForgeSkin's picker shows the picture each pack carries).
- Breaking: `Glow.Srgb` and `Glow.LinearToSrgb` are removed; use `ColourSpace.ToSrgb`, `ColourSpace.ToLinear` and `ColourSpace.Glow`. `Glow.Value` and `Glow.Write(material, srgb, gain)` convert a glow colour once, by whether the shader property is HDR (`Glow.IsHdr`).
- Breaking: `FirstPersonWear.Follow` is removed: the library follows a worn model's visibility every frame itself. `FirstPersonWearOptions` adds `Descendants` and `LeaveOut`, and the wear accepts the caller's own model instance.
- Interface: `MenuScreenWindow.AddButton` takes an optional `why`: a disabled button fades with its frame and text, takes no press or hover, and shows that one sentence under it. Recompile mods that call it.
- Added: player looks for a whole character. `PlayerLooks` (one provider per player look: `Provide`, `Describe`, `Dress`, `Hang`, `Worn`, with `IPlayerLookProvider`, `ILookDress` and `PlayerLook`), `Persons.Hide` for a player's agent or for a body without one (a lobby figure, a replay stand-in), several holders on one person not fighting, and `PersonHideOptions` (`ThirdPerson`, `FirstPerson`, `Held`, `Keep`, `Look`).
- Added: humanoid rigs. `HumanRig` (the canonical humanoid links, arm reach and first-person arm wear), `PoseFingers` and `PoseLink.Optional` (pose copy covers 30 finger joints; a missing bone is skipped), `RigMap.Check`, `ImportedModelDescriptor.CheckFiles` / `IsMeshFile`, and `ImportedModels.Prepare` / `ImageTextures.Prepare`, which decode a model's textures over several frames before it is built.
- Added: chain physics for charms, hair, skirts and ribbons: `Chains.Bind` with `ChainSpec` (presets `Charm`, `LongHair`, `ShortHair`, `Skirt`, `Tail`), `ChainState`, `ChainShape` and `ChainCapsule`; chains settle at rest, are culled by distance and visibility, and survive turning and being knocked back.
- Added: toon materials, `Toon` and `ToonDress` with `ToonLighting` (forward, deferred or off, per player).
- Added: `Models.Drawn` (enabled and not turned off by `forceRenderingOff`; outlines collect only what is drawn), `Models.LeaveOutInFirstPerson`, `OwnBodyCut`.
- Added: replayable objects for recordings: `Recording.Track` (pose, scale and visibility recorded when they change), `Recording.State`, `Recording.Provide` / `IRecordingProvider`, `Recording.Find`, `Recording.Apply` and `Recording.Placed`.
- Added: `Combat.Kill` kills an enemy whatever its health, melee resistance or not-dying flag (on the host, through the game's own damage entry); `EnemyDamageCall.Unruled` marks that hit so Forge damage rules leave it alone.
- Added: local rundown progress for custom rundowns. `Progression` records the zones cleared in each level of a custom rundown (a Forge rundown, or every rundown when MTFO loads its own game data) on this machine, and the game's rundown screen unlocks its levels from that by the rundown's own rules, without asking the game's server. The game's own rundowns are left alone and keep your own progress.
- Added: `PickerSource.Layout`, `Panel`, `PickScheme`, `Settings`, `SettingsInfo` and `NumberSlots`, with `PickerPanel` and `PickerScheme` (a picker's colour schemes and its settings behind the title bar's gear); `UIKitSprites.Gear` and `Tick`.
- Added: `NativeObjects.Same` and `Identity` (compare game objects by the object, not the wrapper), `GameText.Read` and `TryColumn`, `ColourSpace`, `WorldBackdrop.Queue`, `Png.TryDecode`.
- Fixed: outlines draw every part of a model with many sub-meshes (a character model was outlined only at the face); a hidden original body no longer enters the outline.
- Fixed: a pose copy that follows a body is applied after that body's own arm and aim solving, so teammates' character models and replay stand-ins hold the gun where the game holds it.
- Logs: a save that cannot be written, a damaged save file and an error in the sentry tool-slot guard are written once instead of at every save or deployment.
- Fixed: `GearIcons.Redraw` no longer fails while the game's icon renderer has removed itself between jobs.
- Added: `GearIcons.Unframed`, which leaves a mod's additions on a gear out of the framing of its game icons.
- Added: `Store.Flush()` writes out the values still waiting for the background writer; ForgeCore calls it when the game closes, so a setting changed just before quitting is kept.
- Added: `GameHooks.HibernatingNoiseHeard`, `HibernateWakeupStarted`, `HibernateDetectionStarted`, `HibernateDetectionEnded` and `EnemyTargetInjected`, for sleeping enemies hearing a noise, waking and being handed a target, shared by every package that reads them.
- Added: `Players.SimulatedHere(player)` (whether this machine moves that player: the local player, and on the host its bots), `LimbReach.Bend` (a two-bone reach to a target point), `NativeObjects.FieldOffset<T>(name)` (a game field's offset, resolved once) and `FileHashes.Sha256Hex(path)`.
- Fixed: a claimed weapon-list line (`WeaponListLine`) recognises the line it renamed or hid on later passes, so a renamed line keeps its claim, a hidden line that stops matching shows again at once, and the inventory reads the renamed text.
- Logs: by default errors and warnings are written. `[Logging] DeveloperLogs` in `NAinfini.ForgeCore.cfg` (off by default, always on with ForgeDevelopment installed) brings back the information and debug lines; `Log.Developer` and `Log.DevelopmentInstalled` tell a mod which applies.
- Settings: the interface, sound and visual settings moved from `NAinfini.ForgeUI.cfg`, `NAinfini.ForgeAudio.cfg` and `NAinfini.ForgeVisual.cfg` into `NAinfini.ForgeCore.cfg`, and changed keys from `NAinfini.ForgeUI.keys.cfg` into `NAinfini.ForgeCore.keys.cfg`; the old files are no longer read, so set them again once.
- The hash of the game's `GameAssembly.dll` is kept between starts in `BepInEx/cache/ForgeCore/file-sha256.txt` and computed again only when the file changes.
- Fixed: the lobby buttons no longer all hide when the lobby opens (the space was measured while the player bar was still sliding in).
- Fixed: a `Net` request whose handler throws is answered as already run when it is asked again, instead of staying stuck.
- Fixed: the grid check behind `Borken cell` no longer throws.
- Added: `NetEvent.BroadcastExcept(message, player)` (to every other player but one: a host passing a player's message on without sending it back) and `NetTable.Refresh` / `NetByteTable.Refresh` (rewrite a row for the player who just joined only, without sending it to the others).
- `PlayerState.Publish` of the value already held with the same start sends nothing, and a player state is checked for impossible numbers without reflection on each arrival.
- Added: `Store.WriteBytes` (the atomic write of `Store.WriteText` for bytes). `Store.Write<T>` now writes on a background thread (the newest value of a path wins; `Store.Read<T>` sees it at once) and checks an existing file only the first time a path is read or written, so a save no longer stalls the game; temporary files are named `.<name>.<random>.tmp`, those a crashed game left are removed, and a replace held by a reader or virus scanner is retried briefly.
- The heavy blast no longer ships with this library (`forge-visual-fx.bundle`, `fx-slots.forge` and `fx-licences.forge` are gone from the package): each package that fires it ships its own copy and registers it with the new `HeavyBlast.Register`; `HeavyBlast.Load` is public and is called by those packages where they load their own effects, no longer at every landing for every player. Its effect name is unchanged, so recordings still play it; without such a package installed the name is reported missing once and nothing is drawn.
- Breaking: the one-method handler interfaces are gone; pass a delegate instead. `AudioKit.ClaimWeaponActions` takes an `Action<WeaponAction>` (was `IWeaponActionHandler`), `AudioKit.ClaimBodySounds` a `Func<BodySound, Vector3, bool>` (was `IBodySoundHandler`), `AudioKit.ReserveGameEvent` an `Action<uint, IntPtr, Vector3, bool>` (was `IReservedEventHandler`). `PlayerHits.Observe(owner, before, after, faulted)` takes the three steps of the hit reader (`PlayerHits.HitBefore`, then `after` or `faulted` with the `HitState` it answered) instead of an `IPlayerHitObserver`, and `PlayerHits.ObserveInfection(owner, before, after)` two delegates instead of an `IInfectionObserver`; a null `before` removes the registration. Recompile mods that used them.
- `UIToggle` without its own words shows the library's "on" and "off" in the player's language (was "ON"/"OFF" in English), and the loadout's reserve label is translated too. `HitEdge.Seconds`, unless a mod set it, follows the player's `Screen / HitFlashSeconds` as it changes. A sprite whose `FlipPhase` is negative no longer stops every mod's sprites.
- `PlayerHits` puts on only the patches a registration needs: a redirect alone no longer puts the reading prefix, postfix and finalizer on `OnIncomingDamage`. Priorities and the order of the callbacks are unchanged.
- Interface: `GameHooks.WieldedSlotBlocked.Release`, `GameHooks.LocalItemHeld.Hide` and the five `PlayerStats` subscriptions (`Walk`, `CarryUnslowed`, `Jump`, `NoStamina`, `NoFlinch`) return an `IDisposable` that ends the subscription (they returned nothing); the hook stays on. Recompile mods that call them.
- Added: the full `Combat.Noise` overload takes an optional `maker` (a `PlayerAgent`), handed to the game as the noise's maker. Recompile mods that call that overload.
- Interface: `UIKit.AddLobbyButton` takes the button's area (`LobbyArea`: below, right, above) and width (`LobbyWidth`: full, half, third); buttons of one area fill rows in order and move to the next area only when they do not fit. Under APPAREL the buttons' rows and the lobby strips' rows close up and then get lower (not below 0.6 of their height, always as wide as APPAREL) to stay above the screen's bottom before a button moves elsewhere.
- Added: `Images.Queue` and `Images.QueueRaw` (images decoded and uploaded over several frames within a frame budget, raw DDS-style blocks uploaded directly); `Store.Read` / `Store.Write` with an explicit path, which never overwrite a file they could not read; `StrictJson.NamespacedId`; `EnemyNames` and `UIKit.EnemyName` (the game's enemy names in English and Chinese).
- Added: the procedural pattern library (`Procedural`, `ProceduralCatalog`, `ProceduralPainter`, with blend modes and `SetTime`), and the adjust-page controls `UISlider`, `UIToggle`, `UIChoice` and `UISwatches`.
- Added: `Il2CppArrays.Store` and `Il2CppArrays.ToGameReferences`, which store into the game's arrays of references with the collector's write barrier (ForgeSkin needs them).
- Added: `AudioKit.CheckClip`, the container check `AudioKit.Load` applies to each clip, for one clip on any thread (null when it passes, else why not).
- Added: `PickerCard.Swatch` and `PickerInfo.Swatch` show a colour choice as a tile on the card and large in the details. Picker titles too long for one line take two; an adjust page draws its controls as soon as it opens; list rows never draw past the list's frame.
- Full-screen lists (`MenuScreen` entries) centre each line of a row in the row's box, and hovering a row no longer scrolls the list.
- Resource bundles read their dependencies from the text manifest Unity writes (the game build has no `AssetBundleManifest`), so a bundle with dependencies loads in game; bundle digests, module fingerprints and content hashes are computed once, and model bundles load on first use.
- A grid cell without a room makes the game write `Borken cell` only once per level (`[Logs] BorkenCellOnce`, on by default); the answer for that cell is unchanged.
- Range rings draw the author's opacity (0 to 1) and glow (0 to 4) without a cap and only their outward faces.

## 1.0.0

ForgeUI, ForgeAudio and ForgeVisual are now part of ForgeCore: one package (`NAinfini-ForgeCore`), one plugin (`NAinfini.ForgeCore`) and one `ForgeCore.dll`. The three are no longer separate packages; remove them when you update. Their namespaces and settings files (`NAinfini.ForgeUI.cfg`, `NAinfini.ForgeUI.keys.cfg`, `NAinfini.ForgeAudio.cfg`, `NAinfini.ForgeVisual.cfg`) keep their names, so your settings stay. A mod declares only `[BepInDependency("NAinfini.ForgeCore")]` and the dependency `NAinfini-ForgeCore-1.0.0`; `UIKit.PluginId` and `AudioKit.PluginId` are gone. Interface changes: `FxSlots.Find` returns the empty handle (`FxHandle.IsNothing`) instead of null for a slot the table does not list; `GameHooks.SentryGearSpawned`, `SentryDespawned` and `ReloadAnimationStarted` are gone (use `SentryLifecycle`, filtered on the step, and `ReloadTriggered`), and so are `GameContext.Unsubscribe` and `GameSounds.UnsubscribeGameSounds`; types and members nothing outside the library used are now internal. Added: `Vec.Finite`, `Gear.ArchetypeId`, `Ease.Smoothstep`, and `Frame.GameTime`, `ScreenWidth` and `ScreenHeight`.

- Interface: `SettingsSlider` takes a language `TextKey` instead of English and Chinese labels, and `SettingsPages.AddAudioSliders` takes one `headingKey` instead of two heading texts; `VolumeControl` no longer carries `English` and `Chinese` labels and `AudioVolumes.HeadingEnglish` / `HeadingChinese` are gone (use `VolumeControl.TextKey` and `AudioVolumes.HeadingKey`). The audio volume labels live in the UI language files.
- Item pictures wait for the game to build an item's model and fall back to the model prefab, so a consumable still in a backpack no longer loses its picture.
- A borrowed objective timer is taken down when released even if the game or another mod changed its text meanwhile.
- The heavy grenade launcher's explosion ships with the library: Arsenal's launcher and Energy Lab's Blast Gun draw the same shared blast.
- A gun model no longer needs a left-hand socket: the hand is derived from the game's own hold and pulled back along the gun into the arm's reach at the hip; a missing right grip is the model's origin.
- The kept material copies of a level's own materials are destroyed when the level ends.

Version number only: the first release was 0.1.0, and 1.0.0 is the version the Forge packages share from now on. Packages that depend on this library need 1.0.0 or later. Fixes: `Enemies.Generation` no longer restarts at 1 for a slot an earlier level used, and `Enemies.Version` changes when the level is cleared; `Store.WriteText` and `ChunkWriter` flush to the disk before they finish; a peer refused by the handshake no longer keeps its `PlayerStateSlot` value.

Added after that entry: `Combat.AreaDamage` with `BlastLine` (a host radius blast by body, the line of sight as a parameter), and an optional trigger mode on `SweepQuery.Cast`; `Enemies.Limbs` (every living enemy limb in a sphere with its enemy, never truncated) and `ModLog.RaiseEach` (every handler of an event, one that throws written once). ForgeCore lists the audio volume sliders in the game's settings itself, so a package no longer adds them. A lobby value cleared while the send queue was full is cleared on the other players too once the queue empties.

Further fixes:

- `AgentModifiers` uses the game's local modifier entry while the synced packet is missing, and `Ready` says whether the modifier manager exists.
- `Players.Warp` reads the player's live body, so a warp that landed is reported as landed.
- `WorldStates.Cluster` returns false for a cluster the level never set up, and restoring a cluster no longer starts the next scan or solves the chain; it no longer throws.
- A network channel no longer ends itself on a level cleanup for a world it never started.

## 0.1.0

First release.

- Modules: `Log`, `Settings`, `Store`, `Pool`, `Assets`, `Frame`, `Patches` (first-use and lazy patching), `Net` (handshake by format fingerprint, `NetDelivery`, lobby values, world epoch), `InputLease`, `CameraLease`, `GameEvents`, `GameHooks` / `Bracket`, `Enemies`, `EnemyAlert`, `EnemySpawn`, `Level`, `Combat`, `Gear`, `Items`, `SoloDrop`, `DataBlocks`, `PlayerHits`, `PlayerNoise`, `Puppets`, `WorldStates`, `HoldPoint`, `Compact`, `ChunkLog`, fingerprints and hashes, the size a PNG header declares (`Png`).
- `GameHooks` patches the game methods several packages read once and hands each call to every subscriber (`Before`, `After`, `Around`, `Skip`); each subscription is an `IDisposable`, and only the patch kinds the current subscriptions need are on the method. `GameHooks.SentryLifecycle` covers the seven sentry methods that move a sentry in or out of its owner's backpack and the world (`SentryStep`, `SentryCall`).
- `Session` (`IsHost`, `HostLookup`, `LocalLookup`), `Players.Local` / `LocalAlive` / `Each` / `Joined` / `Left`, `Players.Warp` with `WarpMode`, `WarpRefusal` and `WarpResult`, `Level.ActiveKey`, `Store.WriteText`, and `Fnv.Mix32` / `Mix64` over integers and `MixUtf8`.
- `Level.PlayerByLookup` / `Level.IsPlayer` find the in-level player agent of a network player.
- `Combat.ShooterRay` is the bullet ray that steps over the shooter's own colliders.
- `HoldPoint.Disable` / `Enable` shut a timed hold point and keep it shut when the game switches it on again, without a per-frame check.
- `GameEvents.ExpeditionSelected` is raised on the host and on clients.
- `Net.Traffic`: messages and payload bytes every package sent, counted in the game transport.
- Logging writes errors only.
- `ModLog.ErrorOnce(message)` writes an exact message once; errors log the whole exception.
