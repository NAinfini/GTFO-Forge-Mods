# Changelog

## 1.1.0

- Fist bumps now keep both feet planted, touch once and return to rest. Paired actions can opt out of the handshake motion with `PairClasp`.
- The prompt to join a teammate's emote clears when you reload a checkpoint or leave the level.
- The package now checks that the wheel's clips, icons and sounds match the included actions.
- Rebuilding clips now lists missing source files together and refreshes sampled motion when the input or skeleton changes.

## 1.0.4

Needs ForgeCore 1.0.4.

- Changed: an action fades in and out along a smooth curve, and the limbs it places blend in over 0.15 seconds when it takes them and blend back when it lets go. Your first-person arms fade in and out with the action too.

## 1.0.3

Needs ForgeCore 1.0.3. No change to how actions work; this version carries the new icon and depends on the current ForgeCore.
## 1.0.2

Needs ForgeCore 1.0.2, which carries these fixes.

- Fixed: an action started while crouching sank your body into the floor, and one after a jump left it floating; in the view from behind your body now stands on your feet.
- Fixed: skin holograms on your gun (ForgeSkin) were drawn in the middle of the screen during the dance and other actions seen from behind.

## 1.0.1

- Needs ForgeCore 1.0.1 and no other Forge package: ForgeUI, ForgeAudio and ForgeVisual are now part of ForgeCore; remove them when you update.
- Multiplayer goes through ForgeCore's networking; an action state is stamped with ForgeCore's world number and checkpoint generation.
- An action stops at once when your player is replaced by another one mid-action.

## 1.0.0

- An action state is stamped with the world epoch (the channel follows the world), so one a player sent in an earlier level or before a checkpoint reload no longer shows up afterwards.

- Action wheel on `H`: hold to open, release to choose. The key, how it fires and how long a long press lasts are in the game's key settings; the game's `Q` menu is not touched.
- Twenty-two actions (the last two, handshake and fist bump, need a teammate within 1.5 m): come here, stop, go there, quiet, wait, follow me, cover me, 3 2 1, middle finger, wave, cheer, thumbs up, pray, backflip, shrug on the ground, convulse on the ground, dance, twerk, hip hop, zombie stumble, handshake, fist bump.
- The three dances with music and the cheer a whistle, heard from the player in time with the action (ForgeAudio).
- The dance moves the view behind you; tactical signals and gestures stay in first person (gestures can be switched), and every action has first-person arms of its own.
- Teammates with the mod see the same action, including one already in progress when they join, and see it again when you repeat it.
- Dancing next to a teammate (8 m) who dances the same one joins their beat.
- Middle-click a wheel slot to favourite it; the first page holds favourites and the last used. Gestures can optionally use the view from behind (`View.ThirdPersonGestures`).
- Two-player actions (`Pair` in a definition): your hand goes out and stays out until a teammate within 1.5 m answers with the interaction key (or by choosing the same slot, which glows for them); they step up to arm's length, you face each other and play it together. Unanswered actions cancel after 15 seconds; moving or any action key cancels it for both.
- A player who is still joining is no longer reported as not having the mod: the log waits a minute for their answer first.
- Other mods can add actions with a definition file or `Emotes.Register`.
