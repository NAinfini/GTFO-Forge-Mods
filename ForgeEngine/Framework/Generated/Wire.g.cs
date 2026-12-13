// Generated from Docs/forge-contract/wire/wire.json by Tools/Forge/build-wire.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
using System;
using System.Collections.Generic;

namespace ForgeEngine.Framework;

/// <summary>The wire vocabulary the website compiler and the game runtime both read (contract §3.3). Tools/Forge/build-wire.ts generates the TypeScript and C# tables from this file; neither side writes a second copy. A list's position is a compiled index wherever a plan stores one: a member is appended, never inserted, and a member is removed only in the change that reshapes every row still naming it.</summary>
internal static class Wire
{
    internal const string ApiVersion = "1.0.0";
    /// <summary>Port value classes; position is a layout slot's compiled `type`. Cardinality is its own axis, and a timer or reservation is a handle with an owner kind and a lifetime.</summary>
    internal static readonly string[] PortTypes = { "execution", "boolean", "integer", "number", "string", "enum", "vector3", "entity", "resource", "handle", "event", "result", "policy" };
    /// <summary>`many` is an ordered, identity-deduplicated sequence, never an unordered bag.</summary>
    internal static readonly string[] Cardinalities = { "one", "many" };
    /// <summary>The value types a step frame may carry, in the runtime ValueKind order: entry i is ValueKind i + 2, asserted at every plan load. `handle` and `resource` are typed world identities, `event` carries its declared dispatch identity; `policy` has no frame form.</summary>
    internal static readonly string[] RuntimeValueTypes = { "boolean", "integer", "number", "string", "vector3", "entity", "enum", "handle", "resource", "event" };
    /// <summary>The value types a `many` port may carry: the ones with an element form. An event or a result row is a dispatch identity or a row, not a value, so neither has a collection form.</summary>
    internal static readonly string[] CollectionValueTypes = { "boolean", "integer", "number", "string", "vector3", "entity", "enum", "handle", "resource" };
    /// <summary>The value classes a structural `value_type` member may type a port as. `execution` is control flow, `event` a dispatch identity, `result` a row identity and `policy` has no frame form, so none of them is a member. A guarded handle (`handle:&lt;kind&gt;[:&lt;lifetime&gt;]`, see guardedHandleLifetimes) or a named resource kind (`resource:&lt;kind&gt;`) is also a member.</summary>
    internal static readonly string[] ValueTypeParameterTypes = { "boolean", "integer", "number", "string", "enum", "vector3", "entity", "resource", "handle" };
    /// <summary>The types a parameter may declare; a membership list, its order carries nothing. A value parameter can be promoted to an input port with an identical value contract; `resource` and `object-address` are compile-time constants and never promotable.</summary>
    internal static readonly string[] ParameterTypes = { "boolean", "integer", "number", "string", "enum", "vector3", "recipient-policy", "resource", "object-address" };
    /// <summary>What an action recipient may be. Not every receiver is an entity: pools, instances and handles are recipients too, never implicit ones.</summary>
    internal static readonly string[] RecipientTargets = { "entity", "resource", "handle" };
    /// <summary>The kinds an entity port may carry, spelled as the runtime reports an observed entity's kind. A port without kinds accepts every kind. Object subkinds are port types only: snapshots and the instance table report the parent kind.</summary>
    internal static readonly string[] EntityKinds = { "gtfo.player", "gtfo.enemy", "gtfo.map_object", "gtfo.level_object", "gtfo.level", "gtfo.zone", "gtfo.equipment", "gtfo.map_object.door", "gtfo.map_object.terminal", "gtfo.map_object.generator", "gtfo.map_object.trigger_zone", "gtfo.level_object.container", "gtfo.map_object.portal", "gtfo.map_object.item_slot", "gtfo.map_object.shuttlebox" };
    /// <summary>Position is a resource slot's compiled `valueSet`. `text` sits before `generator`, which the runtime's frame-shape check keeps last.</summary>
    internal static readonly string[] ResourceKinds = { "map", "room", "enemy", "weapon", "tool", "consumable", "item", "objective", "encounter", "wave", "spawn_pool", "behavior_graph", "ability", "path", "area_field", "animation", "audio", "effect", "material", "model", "profile", "pool", "chained-puzzle", "zone", "text", "generator" };
    /// <summary>Position is a handle slot's compiled `valueSet`. Every handle has exactly one owning source; nothing releases another source's handle.</summary>
    internal static readonly string[] HandleKinds = { "timer", "subscription", "status", "effect", "audio", "animation", "deployment", "charge", "pool_membership", "pool", "request", "projectile", "sound" };
    /// <summary>The scope whose end cancels, expires or releases a handle; position is a handle slot's compiled `lifetime`. Matches the control scopes.</summary>
    internal static readonly string[] HandleLifetimes = { "invocation", "resource_instance", "entity_life", "encounter", "expedition", "session" };
    /// <summary>The resource domains a capability graph and a behavior graph may declare.</summary>
    internal static readonly string[] Domains = { "map", "room", "enemy", "weapon", "tool", "consumable", "player", "session", "logic", "editor" };
    /// <summary>`pure` reads no world state; `query` reads it through the budgeted query interface and writes nothing; `host`, `owner` and `presentation` have side effects and run on their owning authority.</summary>
    internal static readonly string[] ExecutionTiers = { "pure", "query", "host", "owner", "presentation" };
    /// <summary>What a capability reads besides its ports: `world` is live game state, `kernel` a runtime service, `telemetry` the recorded diagnostics stream. Each one is a reason the capability cannot be `pure`.</summary>
    internal static readonly string[] ReadSources = { "world", "kernel", "telemetry" };
    /// <summary>A plan's mount target kinds, in the ordinal order the plan's attachment list is sorted by.</summary>
    internal static readonly string[] AttachmentKinds = { "level", "map-object", "gear-block", "enemy-type", "player" };
    /// <summary>Each subkind's parent. A subkind output reaches a parent input, a parent output never reaches a subkind input; a kind not listed is a top kind.</summary>
    internal static readonly (string Kind, string Parent)[] EntityKindParents =
    {
        ("gtfo.map_object.door", "gtfo.map_object"),
        ("gtfo.map_object.terminal", "gtfo.map_object"),
        ("gtfo.map_object.generator", "gtfo.map_object"),
        ("gtfo.map_object.trigger_zone", "gtfo.map_object"),
        ("gtfo.level_object.container", "gtfo.level_object"),
        ("gtfo.map_object.portal", "gtfo.map_object"),
        ("gtfo.map_object.item_slot", "gtfo.map_object"),
        ("gtfo.map_object.shuttlebox", "gtfo.map_object")
    };
    /// <summary>The handle members a structural `value_type` parameter may name and the lifetime each resolves to. A handle contract is its kind and its lifetime, so a handle of another lifetime is another member. The order is the compiled order of the parameter's own list.</summary>
    internal static readonly IReadOnlyDictionary<string, string> GuardedHandleLifetimes = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["timer"] = "encounter",
        ["subscription"] = "encounter",
        ["effect"] = "encounter",
        ["sound"] = "encounter",
        ["effect:entity_life"] = "entity_life"
    };
    /// <summary>Closed member lists. A set's position is an enum slot's compiled `valueSet` and a member's position its compiled value; the runtime never compares the strings. `{"sameAs": key}` is the same list as that top-level key.</summary>
    internal static readonly (string Name, string[] Members)[] EnumSets =
    {
        ("compare_operator", new[] { "eq", "ne", "lt", "lte", "gt", "gte" }),
        ("boundary_mode", new[] { "inclusive", "exclusive" }),
        ("rounding_mode", new[] { "floor", "ceil", "nearest", "truncate" }),
        ("command_phase", new[] { "requested", "accepted", "committed", "rejected", "cancelled" }),
        ("execution_outcome", new[] { "succeeded", "partial", "rejected", "failed", "cancelled", "expired" }),
        ("interaction_phase", new[] { "requested", "started", "completed", "cancelled", "failed" }),
        ("damage_kind", new[] { "direct", "melee", "explosion", "dot", "shrapnel", "collision", "fall", "environment", "reflection", "tentacle", "tank_grab", "trap_grab", "projectile" }),
        ("ai_state", new[] { "sleeping", "waking", "idle", "investigating", "alerted", "pursuing", "attacking", "recovering", "disabled", "dead", "patrolling", "hibernating" }),
        ("status_kind", new[] { "slow", "haste", "root", "stun", "paralysis", "freeze", "foam", "blind", "deaf", "silence", "disarm", "weaken", "vulnerability", "burn", "bleed", "poison", "corrosion", "infection", "regeneration", "shield", "cloak", "taunt", "fear", "reveal", "mark" }),
        ("stack_policy", new[] { "refresh", "extend", "add", "independent" }),
        ("query_shape", new[] { "room", "area", "zone", "sphere", "cone", "box", "cylinder", "capsule", "path" }),
        ("empty_policy", new[] { "emit-empty", "fail" }),
        ("equipment_action", new[] { "primary", "secondary", "reload", "interact", "recall", "alternate", "custom-binding" }),
        ("lifetime_scope", HandleLifetimes),
        ("variable_value_type", new[] { "boolean", "integer", "number", "string", "enum", "vector3", "entity", "resource", "handle" }),
        ("recipient_sort", new[] { "stable-id", "nearest", "farthest" }),
        ("recipient_anchor", new[] { "self", "source", "owner", "instigator", "event-target" }),
        ("recipient_relation", new[] { "self", "ally", "hostile", "neutral", "unknown" }),
        ("recipient_life_state", new[] { "alive", "downed", "dead" }),
        ("value_operation", new[] { "set", "add", "subtract", "multiply", "minimum", "maximum" }),
        ("coordinate_space", new[] { "world", "local", "view" }),
        ("pulse_start", new[] { "immediate", "after_interval" }),
        ("commit_state", new[] { "none", "confirmed", "unknown", "partial" }),
        ("agent_modifier", new[] { "none", "regeneration-cap", "regeneration-speed", "heal-support", "revive-speed-support", "revive-start-health-support", "melee-resistance", "projectile-resistance", "infection-resistance", "damage-over-time", "nanoswarm-shield", "nanoswarm-weakness", "explosion-resistance", "pistol-damage", "smg-damage", "dmr-damage", "assault-rifle-damage", "carbine-damage", "auto-pistol-damage", "hel-damage", "shotgun-damage", "revolver-damage", "sniper-damage", "burst-cannon-damage", "machine-gun-damage", "machine-pistol-damage", "rifle-damage", "burst-rifle-damage", "double-tap-rifle", "bullpup-rifle-damage", "combat-shotgun-damage", "choke-mod-shotgun-damage", "standard-weapon-damage", "special-weapon-damage", "glue-strength", "glue-efficiency", "sentry-gun-speed", "sentry-gun-damage", "sentry-gun-long-range-damage", "sentry-gun-short-range-damage", "trip-mine-damage", "scanner-recharge-speed", "ammo-support", "hacking-proficiency", "computer-processing-speed", "initial-ammo-standard", "initial-ammo-special", "initial-ammo-tool", "fog-repeller-effect", "glowstick-effect", "bioscan-speed", "melee-damage", "movement-speed", "movement-acceleration" }),
        ("rundown_tier", new[] { "A", "B", "C", "D", "E", "overload" }),
        ("door_state", new[] { "none", "closed", "closed_broken_cant_open", "closed_locked_with_key_item", "closed_locked_with_chained_puzzle_alarm", "closed_locked_with_chained_puzzle", "closed_locked_with_power_generator", "closed_locked_with_no_key", "chained_puzzle_activated", "unlocked", "open", "destroyed", "glued_max", "try_open_stuck_in_glue", "try_open_stuck_broken", "closed_locked_with_bulkhead_dc", "opening" }),
        ("door_query_state", new[] { "closed", "open", "locked", "needs_scan", "broken" }),
        ("door_phase", new[] { "attacked", "broken" }),
        ("equipment_kind", new[] { "sentry_gun", "mine", "glue_gun" }),
        ("supply_kind", new[] { "medikit", "ammokit", "disinfection", "tool_refill" }),
        ("pickup_kind", new[] { "medikit", "ammokit", "tool_refill", "artifact", "commodity_small", "commodity_medium", "commodity_large", "consumable", "keycard" }),
        ("scan_state", new[] { "disabled", "active", "solved" }),
        ("container_state", new[] { "not-setup", "locked", "closed", "open", "player-close", "player-far" }),
        ("door_lock_cause", new[] { "hacked", "smashed" }),
        ("enemy_group_state", new[] { "idle", "hunters_spawn", "hunters_hunt", "hunters_search", "guards_spawn", "guard_respawn", "guards_idle", "guards_hunting", "patrol_spawn", "patrol_move", "patrol_idle", "patrol_search", "patrol_combat", "survival_spawn", "survival_hunt", "debug_spawn", "debug_idle" }),
        ("charge_phase", new[] { "start", "progress", "end", "swing" }),
        ("aim_phase", new[] { "enter", "exit" }),
        ("shot_outcome", new[] { "hit", "world", "miss" }),
        ("player_movement_state", new[] { "stand", "crouch", "run", "jump", "fall", "land", "stunned", "downed", "climb_ladder", "on_terminal", "melee", "empty", "grabbed_by_trap", "grabbed_by_tank", "testing", "in_elevator", "grabbed_by_pouncer", "stand_still" }),
        ("enemy_group_type", new[] { "hibernate", "pure_sneak", "detect", "pure_detect", "patrol", "awake", "hunter" }),
        ("status_immunity", new[] { "respect", "ignore" }),
        ("status_removal", new[] { "dispellable", "until-expiry" }),
        ("key_code", new[] { "backspace", "delete", "tab", "clear", "return", "pause", "escape", "space", "keypad0", "keypad1", "keypad2", "keypad3", "keypad4", "keypad5", "keypad6", "keypad7", "keypad8", "keypad9", "keypad-period", "keypad-divide", "keypad-multiply", "keypad-minus", "keypad-plus", "keypad-enter", "keypad-equals", "up-arrow", "down-arrow", "right-arrow", "left-arrow", "insert", "home", "end", "page-up", "page-down", "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12", "f13", "f14", "f15", "alpha0", "alpha1", "alpha2", "alpha3", "alpha4", "alpha5", "alpha6", "alpha7", "alpha8", "alpha9", "exclaim", "double-quote", "hash", "dollar", "percent", "ampersand", "quote", "left-paren", "right-paren", "asterisk", "plus", "comma", "minus", "period", "slash", "colon", "semicolon", "less", "equals", "greater", "question", "at", "left-bracket", "backslash", "right-bracket", "caret", "underscore", "back-quote", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z", "left-curly-bracket", "pipe", "right-curly-bracket", "tilde", "numlock", "caps-lock", "scroll-lock", "right-shift", "left-shift", "right-control", "left-control", "right-alt", "left-alt", "left-command", "left-windows", "right-command", "right-windows", "alt-gr", "help", "print", "sys-req", "break", "menu", "mouse0", "mouse1", "mouse2", "mouse3", "mouse4", "mouse5", "mouse6" }),
        ("key_phase", new[] { "pressed", "released" }),
        ("enemy_spawn_origin", new[] { "hibernating", "aggressive", "other" }),
        ("objective_change", new[] { "state", "phase", "progress" }),
        ("ammo_change_reason", new[] { "refill", "pickup", "consume" }),
        ("player_attack_kind", new[] { "tentacle", "shooter_projectile", "tank_grab", "trap_grab", "bullet", "melee", "explosion", "fire", "sticky" }),
        ("infection_cause", new[] { "none", "disinfection_pack", "disinfection_station" }),
        ("enemy_attack_phase", new[] { "windup", "perform" }),
        ("enemy_noise_type", new[] { "insta_detect", "detectable", "investigate", "pulse_only" }),
        ("enemy_alarm_phase", new[] { "charge_up", "alarm" }),
        ("enemy_grab_kind", new[] { "pouncer", "tank_tentacle" }),
        ("enemy_hitreact", new[] { "micro", "light", "heavy" }),
        ("enemy_detection_type", new[] { "hibernation", "ability", "damage", "propagated" }),
        ("scout_scream_phase", new[] { "setup", "chargeup", "scream", "response", "done" }),
        ("enemy_attack_kind", new[] { "shooter", "shooter_flyer", "striker", "tank", "tank_multi_target" }),
        ("agent_mode", new[] { "off", "aggressive", "patrolling", "scout", "hibernate" }),
        ("device_category", new[] { "environment_light", "flashlight", "player_hud", "map", "biotracker" }),
        ("enemy_limb_type", new[] { "normal", "weakspot", "armor" }),
        ("backpack_item_status", new[] { "in_backpack", "deployed" }),
        ("native_marker_style", new[] { "LocationBeacon", "PlayerPingLookat", "PlayerPingEnemy", "PlayerPingAmmo", "PlayerPingHealth", "PlayerPingLoot", "PlayerPingTerminal", "PlayerPingCaution", "PlayerPingHSU", "PlayerPingDoor", "PlayerPingResourceLocker", "PlayerPingResourceBox", "PlayerInCompass", "PlayerPingSign", "LocationBeaconNoText", "TerminalPing", "PlayerPingGenerator", "PlayerPingDisinfection", "PlayerPingCarryItem", "PlayerPingConsumable", "PlayerPingPickupObjectiveItem", "PlayerPingToolRefill", "PlayerPingSecurityDoor", "PlayerPingBulkheadDoor", "PlayerPingApexDoor", "PlayerPingBloodDoor", "PlayerPingSecurityCheckpointDoor", "PlayerPingBulkheadCheckpointDoor", "PlayerPingApexCheckpointDoor", "PlayerPingBloodCheckpointDoor", "PlayerPingBulkheadDC" }),
        ("objective_status", new[] { "not_discovered", "discovered", "started", "partially_solved", "item_solved" }),
        ("item_kind", new[] { "carry", "key", "small_pickup", "resource_pack", "consumable", "artifact", "commodity", "other" }),
        ("text_language", new[] { "English", "French", "Italian", "German", "Spanish", "Russian", "Portuguese_Brazil", "Polish", "Japanese", "Korean", "Chinese_Traditional", "Chinese_Simplified" }),
        ("text_language_setting", new[] { "English", "French", "Italian", "German", "Spanish", "Russian", "Portuguese_Brazil", "Polish", "Japanese", "Korean", "Chinese_Traditional", "Chinese_Simplified", "follow_game" }),
        ("enemy_ability_end_reason", new[] { "superseded", "despawn" }),
        ("melee_push_phase", new[] { "prepare", "release", "hit" }),
        ("objective_type", new[] { "hsu_find_take_sample", "reactor_startup", "reactor_shutdown", "gather_small_items", "clear_a_path", "special_terminal_command", "retrieve_big_items", "power_cell_distribution", "terminal_uplink", "central_generator_cluster", "activate_small_hsu", "survival", "gather_terminal", "corrupted_terminal_uplink", "empty", "timed_terminal_sequence" }),
        ("objective_sub_status", new[] { "find_location_info", "find_location_info_help", "go_to_zone", "go_to_zone_help", "in_zone_find_item", "in_zone_find_item_help", "solve_item", "solve_item_help", "go_to_win_condition", "go_to_win_condition_help" }),
        ("expedition_end", new[] { "success", "fail", "abort" }),
        ("use_failure_reason", new[] { "empty-consumable", "throw-cooldown", "throw-not-ready", "resource-not-needed" }),
        ("object_kind", new[] { "gtfo.player", "gtfo.enemy", "gtfo.map_object", "gtfo.level_object", "gtfo.equipment" }),
        ("deployable_removal_reason", new[] { "recalled", "despawned", "destroyed" }),
        ("enemy_group_kind", new[] { "hibernating", "patrolling", "hunters", "survival", "debug_spawn_unit" }),
        ("status_end_reason", new[] { "expired", "cancelled", "dispelled", "reclaimed" })
    };
    /// <summary>Elements one collection port holds, head slot excluded: the cap on a `many` literal and on a frame segment.</summary>
    internal const int MaxSetWidth = 256;
    /// <summary>Shared runtime ceilings, independent of an author's configured lower budgets. The runtime manifest exports the same keys with no value above these.</summary>
    internal static class Limits
    {
        internal const int MaxEntrypoints = 32;
        internal const int MaxStepsPerEntrypoint = 128;
        internal const int MaxTotalSteps = 512;
        internal const int MaxEventsPerTick = 128;
        internal const int MaxCommandsPerTick = 512;
        internal const int MaxQueuedEvents = 1024;
        internal const int MaxCausalDepth = 16;
        internal const int MaxAttachmentsPerPlan = 256;
        internal const int MaxControlIterations = 1024;
        internal const int MaxStepExecutionsPerDispatch = 2048;
        internal const int MaxLiveHandles = 1024;
        internal const int MaxValueSlotsPerStep = 66;
        internal const int MaxDispatchFrameBytes = 4194304;
    }
    /// <summary>Bounds of one plan document: JSON nesting depth and the length of one string value. Its byte size is packageLimits.maximumPlanBytes.</summary>
    internal static class PlanJson
    {
        internal const int MaxJsonDepth = 32;
        internal const int MaxStringValueLength = 4096;
    }
    /// <summary>Cold reads of untrusted community packages are bounded (contract §3.2 I-PACK): maximumPublishedBytes for content, resource and settings payloads, maximumPlanBytes for one execution plan. Plan sets have no total limit.</summary>
    internal static class PackageLimits
    {
        internal const int MaximumPublishedBytes = 268435456;
        internal const int MaximumPlanBytes = 4194304;
    }
    /// <summary>Site-issued DataBlock numbers (contract §3.2 I-PACK): the website issues a number the first time a stable id needs one, the game reads it from the pack and never derives one. Every native table is its own pool.</summary>
    internal static class ContentIds
    {
        /// <summary>The tables the game carries in 16 bits although persistentID is UInt32: the enemy group id, the survival wave settings and population ids, and every gear component table (`Gear.GearIDRange.m_comps` is a UInt16 array; Item fills its BaseItem slot).</summary>
        internal static readonly HashSet<string> UInt16Types = new(StringComparer.Ordinal) { "EnemyGroup", "SurvivalWaveSettings", "SurvivalWavePopulation", "GearCategory", "Item", "ItemFPSSettings", "WeaponAudio", "WeaponMuzzleFlash", "WeaponShellCasing", "GearPattern", "GearPalette", "GearDecal", "GearFrontPart", "GearPartAttachment", "GearPerk", "GearReceiverPart", "GearStockPart", "GearSightPart", "GearMagPart", "GearFlashlightPart", "GearToolMainPart", "GearToolGripPart", "GearToolDeliveryPart", "GearToolPayloadPart", "GearToolTargetingPart", "GearToolScreenPart", "GearMeleeHeadPart", "GearMeleeNeckPart", "GearMeleeHandlePart", "GearMeleePommelPart" };
        internal const uint First16 = 0x1000, Last16 = 0xffff;
        internal const uint FirstWide = 0x1000000, LastWide = 0xfffffffe;
        internal const uint FirstReserved = 0x40000000, LastReserved = 0x7fffffff;
        internal const uint SeedFirst16 = 0x8000, SeedLast16 = 0xffff;
        internal const uint SeedFirstWide = 0x20000000, SeedLastWide = 0x3fffffff;
        /// <summary>The local band of every 16-bit table: an export with no site-issued number (signed out or offline) takes its numbers here, the site never issues them, and two installed packs that collide on a local number are both refused whole.</summary>
        internal const uint FirstLocal16 = 0x1000, LastLocal16 = 0x1fff;
        /// <summary>The local band of every other table and of the non-native content number, under the same rule as localRange16.</summary>
        internal const uint FirstLocalWide = 0xf0000000, LastLocalWide = 0xfffffffe;
    }
}
