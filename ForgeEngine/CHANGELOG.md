# Changelog

## 1.1.0

Every player in a lobby needs this version: a player on an older one is refused by name when joining.

- Fixed: a mark a behavior put on an enemy was never shown to a player who was not the host.
- Fixed: for a player who was not the host, automatic fire on a charge-up weapon stopped before the shot, and gear that still had to load was never equipped.
- Fixed: a player who left a level and came back could carry an unfinished reload or other weapon action into the new level.
- Added: when a shot rule does not carry a shot through a wall, the log says why and names the doors in the way.
- Fixed: after the host left, all behaviors in the level stopped for good. The new host now carries on from the point the game itself goes back to; if that point cannot be recovered, the level's rules still keep running.
- Fixed: rules that run when a player leaves never ran.
- Fixed: after a host change, behaviors on containers, items, placed enemies and random spawn rules went silent, authored dimension landing points were ignored, and the new host did not keep the global wave numbers up to date.
- Fixed: after a host change, players lost their damage rules, and an attribute change could stay on a player for the rest of the level. The new host now takes both over and ends them on time.
- Fixed: after a host change, reviving a player who was already down fired no revive event, and an attribute change on an enemy could stay for the rest of the level.
- Fixed: after a checkpoint reload, enemies of a random spawn rule lost the rule's behaviors.
- Fixed: after a checkpoint reload, door parts, interaction points, placed models, terminal commands and terminal logs changed after the save stayed changed. They return to what the save holds.
- Fixed: the player death trigger never fired. The game has no death beyond being downed, so it now fires when a player's health runs out and they go down, once each time.
- Fixed: a client's hits through walls were refused by the host even when the weapon's own rule allowed them.
- Fixed: a client did not keep the weapon debug switches the host had set.
- Fixed: a player who had been a client in one level and hosted the next could not trigger behaviors on that level's sentries.
- Fixed: large projectiles used up all their bounces on the first wall.
- Fixed: a part added to a gun could miss the gun's own colour, glow and opacity when its model had to be loaded first.
- Fixed: a dimension that is one of the game's fixed scenes was never built, so sending players there did nothing.
- Fixed: a container, door, terminal or scan put back by a checkpoint reload fired its behaviors as if a player had just changed it.
- Fixed: an enemy of a random spawn rule that died soon after it spawned was not counted for the rule, and its behaviors did not run.
- Fixed: a glow on a room piece whose material cannot glow is now shown.
- Fixed: an enemy with an attack from another body threw an error and dealt no damage when its own body has no place for that attack to start from, such as a shooter with a striker's tentacle. Every missing attack point is now filled in.
- Fixed: the Kraken's shots and artillery threw an error and never fired on any other enemy. They now fire from every body, without the charge-up effect that only the Kraken's head can show. The Kraken's light attacks, which the game leaves unused and could never fire, work too.
- Fixed: a flying enemy or a Kraken given the striker's door break threw an error when it spawned.
- Added: an enemy with an attack its body can never do is named once in the log: the pounce on anything but a snatcher, and any other attack on a snatcher. The editor no longer offers either.
- Fixed: a fog sphere an enemy released was often missing for a player who was not the host, so one player stood in fog the other did not see. The game itself can lose the message and never sends it again; the host now tells every player about each sphere, and it appears for everyone, for the game's own enemies too.
- Fixed: a player who left a level and came back to it stayed in the elevator for good. Their game built the level without the objects the author had placed, such as terminals, so the host removed them from the session. The level is now built the same the second time.
- Fixed: a player who left a level and then joined another lobby could carry a few things over from the old level: the elevator landing point, a terminal's changed prompt, zone lights switched off, or a part of the mod that had stopped after an error.
- Fixed: a player whose game started building the level before the host's information about the level had arrived could miss objective items and objects the author had placed.
- Fixed: a placed enemy was spawned while other players were still loading the level. For them it stayed half made and threw an error on every heartbeat. Placed enemies now appear once everyone has finished loading.
- Fixed: an attribute change had no effect on a player who was not the host for everything that player's own game computes, such as walking speed, melee and gun damage and revive speed. It now holds on every machine.
- Fixed: the host did not recognise a gun another player held, so behaviors and settings made for that gun did nothing unless the host carried it.
- Fixed: whatever a behavior does to a weapon on its holder's own machine did nothing for a player who was not the host: shooting through walls and other shot rules, reload, magazine and automatic fire actions, and changes to fire rate, spread, recoil and weapon properties.
- Fixed: closing a security door did nothing. The door now closes for everyone and can be opened again.
- Fixed: a "Spawn enemies at a scene point" event with only a position spawned nothing. It now spawns at the walkable spot nearest to that position; a named scene object still wins.
- Fixed: a fog change with a transition of 0 seconds never showed. It now changes at once.
- Added: a part added to a gun can have its own colour, glow and opacity.
- Changed: enemy glow pulses and marker blinks are rewritten. A pulse `Target` takes only the names `Off`, `Hibernate`, `Agressive`, `Scout` and `Patrolling`, separated by commas, or `All`; any other spelling refuses the enemy and names the entry. Every character of a pulse pattern now takes the same share of `Duration`, so an existing pattern may beat slightly differently.

## 1.0.6

- Fixed: looping behaviors made from the level timer, team damage timer, rising fog, oxygen and multi-scan templates stopped for good after a checkpoint reload. The templates now restart their loop when a checkpoint is restored; export the map again to pick this up.
- Fixed: clients kept Forge interface elements from before a checkpoint reload.
- Fixed: after a host change, fog repellers, generators and fixed function points stayed tied to the old session.

## 1.0.5

- Removed game assembly and plugin DLL hash pinning from `loadout.forge` (`gtfo-forge-loadout`), keeping only package source digests so replace-equipment Rundowns survive `ForgeEngine` and game updates.
- Workshop exports that change GameData wait for a restart. Reloads check the installed pack again on return to the lobby and before switching content. A refused reload keeps the previous dependencies.
- The MTFO startup menu keeps priority even if Forge read another menu first. Reloading content preserves that choice. Forge releases temporary progress registrations on unload.
- Play mode waits for a compiled map before installing generator-specific hooks. Disabled slots keep their position and cannot claim a map.
- Switching Rundowns discards pending menu progress notifications for the previous selection.
- ForgeCore now handles early start messages, including in lobbies without ForgeEngine.
- Solo content reloads wait for exit scans to stop before leaving the level.
- Kept private package records out of the runtime. Startup timing runs only with developer logging enabled.

## 1.0.4

- Updated the Thunderstore package description and README with links to the GTFO Forge web editor (`https://gtfo-forge.ca`), source repository, and developer documentation.
- Rewrote the public developer documentation for clarity and removed internal development notes.

## 1.0.3

- Added: per-scout wave overrides (`scout-waves.json`, 4-level priority: fixed scout > zone > enemy type > level default) with map package admission support.

## 1.0.2

Built against ForgeCore 1.1.0; no changes of its own. Ships inside the local map workshop 1.0.4.

## 1.0.1

- Fixed: the thermal sight's template material no longer holds the game engine's built-in black texture, which another mod could get unloaded, turning the level dark.

## 1.0.0

- First release. The shared Forge host every Forge package runs on: it loads the behaviour plans that levels, weapons and enemies ship, runs them on one common scheduler with shared state, results and budgets, keeps multiplayer sessions in step (the host runs plans, clients follow), carries the player, map, enemy and weapon behaviour (doors, terminals, objectives, alarms and waves, fixed items and enemies, enemy profiles, weapon and tool rules), exposes the SDK other mods build on, and ships the shared logic building blocks (conditions, comparisons and target filters such as area fields) that levels, weapons and enemies combine into their behaviours.

- Added: `ForgeEngine.Authoring.AuthorReads`, the Forge map reads the developer console calls by name in Authoring mode (plans, variables, generation progress, rooms, model shots, bot slots).
- Changed: the hook counters, the shared diagnostic time budget, drop timing, the generation attempt clock and the floor walk moved to Forge Core; Forge Engine uses them from there.
- Fixed: on a client, finishing a held button no longer waits one more round trip to the host.
- Fixed: on a client, what your own button press or your own shot on a map object shows you (a flash, a text, a marker) appears at once instead of after the host answers.
- Fixed: in a level with its own start landing point, each player now lands under their own elevator seat, around that point, instead of being pulled several metres to under the middle of the elevator. The elevator itself now stops further back, as it stands behind the seats in the game's own start rooms.
- Fixed: a player who joined a level under way could lose everything the level places (models, buttons, texts, trigger areas) when the connection to the host settled only after the level was built. The level now keeps what was placed and takes the host's world number.
- Logs: the host no longer writes a start elevator landing error for another player's seat exit that reaches it after its own elevator went back up.
- Fixed: an objective HSU placed in a zone that also has its own HSUs (a zone's HSU count above zero, as in the game's own levels) is now built at the point the level gives it, instead of being built elsewhere and moved there afterwards with an error in the log.
- Logs: a terminal or door the level itself leaves out of what maps can name (for example a terminal of a game level's zone that lists its terminals one by one) is now noted at info instead of written as an error. A terminal or door that cannot be read at all is still an error.
