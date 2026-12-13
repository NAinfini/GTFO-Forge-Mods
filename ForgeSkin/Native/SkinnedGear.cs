using Gear;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using Player;
using ForgeSkin.Format;
using ForgeVisual;
using UnityEngine;
using Object = UnityEngine.Object;

namespace ForgeSkin.Plugin;

// The skin applied to one gear instance: the local player's (first or third person, by their own choices) or a teammate's (third
// person and their sentry, by their synced look, Looks). Everything it creates is its own and is destroyed on revert; the game's
// shared materials and textures are never written.
sealed partial class SkinnedGear
{
    public static readonly int MainTex = Shader.PropertyToID("_MainTex"), BumpMap = Shader.PropertyToID("_BumpMap"),
        MetallicGlossMap = Shader.PropertyToID("_MetallicGlossMap"), EmissiveMap = Shader.PropertyToID("_EmissiveMap"),
        EnableEmissive = Shader.PropertyToID("_EnableEmissive"), EmissiveColor = Shader.PropertyToID("_EmissiveColor"),
        EmissionColor = Shader.PropertyToID("_EmissionColor"), Color = Shader.PropertyToID("_Color"),
        Metallic = Shader.PropertyToID("_Metallic"), Glossiness = Shader.PropertyToID("_Glossiness"),
        Smoothness = Shader.PropertyToID("_Smoothness"), Cutoff = Shader.PropertyToID("_Cutoff");

    static readonly List<SkinnedGear> Live = new();
    static readonly List<(GearPartHolder Holder, ItemEquippable Item)> Pending = new();
    static readonly HashSet<IntPtr> Reported = new(); // holders whose decision was logged
    static float _nextPending, _nextRelease;
    static readonly HashSet<Skin> InUse = new();

    // The skins this gear shows (kept loaded while it does) and, while `_waiting`, the ones it waits for before it changes.
    List<Skin> _shown = new(), _wanted = new();
    bool _waiting;
    readonly bool _icon; // built by the game's icon renderer
    bool _iconNoted; // the look of its icon was told to Icons (at its first refresh, before the game draws it)

    // A gear built from parts has its holder; an item with its own prefabs (pack, consumable, carry item, hacking tool)
    // has none and is skinned on the item itself, its one part `body`.
    readonly GearPartHolder? _holder;
    readonly Component _root; // the holder, or the item
    readonly uint _itemId; // ItemDataBlock persistentID of an item without holder
    // A mine the local player placed or a pickup lying in the level: skinned on the object itself, its materials only (its model
    // is not the gear's parts), under a fixed key: the deployer's for a mine, its own item's for a pickup.
    readonly bool _world, _pickup;
    readonly string? _fixedKey;
    readonly ItemEquippable? _item; // null for the menu preview
    readonly EnemyScanner? _scanner; // the item when it is the bio tracker
    readonly bool _firstPerson; // _item is the local player's first-person copy (read once: it never changes)
    readonly IntPtr _holderPointer;
    readonly string _label;
    public string Label => _label;
    // Renderers showing our materials: the game's with their originals, and ours (attachments, screens) with no original.
    readonly List<(Renderer Renderer, Il2CppReferenceArray<Material>? Original, Il2CppReferenceArray<Material> Mine)> _swaps = new();
    readonly HashSet<IntPtr> _dropped = new(); // swapped renderers of dropped magazines
    readonly List<Object> _created = new();
    // The game's materials taken off renderers while ours show, kept from the unused-asset sweep until the revert puts them back (Hold).
    readonly List<(Material Material, IntPtr Key)> _held = new();
    // Per game material, how many holds every gear has on it: two gears (or two slots) take the same one, and the protection is ours
    // to clear only when the last of them lets it go (LetGo).
    static readonly Dictionary<IntPtr, int> HeldBy = new();
    static bool _staleSaid; // a stale HeldBy entry was logged (Hold)
    readonly List<LayerTarget> _targets = new();
    readonly HashSet<IntPtr> _pictureGlows = new(); // attachment surfaces that show their picture as their glow (unlit, hologram)
    readonly List<ITriggered> _animated = new(); // layers and effects, ticked every frame
    readonly List<CharmLook> _charms = new(); // first-person charms, moved while this gear is wielded
    List<(double[] Min, double[] Max)>? _body; // the gear's body boxes for charms, built with the first one
    static readonly int TriggerCount = Enum.GetValues<Trigger>().Length;
    readonly List<ITriggered>[] _on = new List<ITriggered>[TriggerCount]; // by Trigger
    readonly List<(ITriggered Handler, float Fraction)> _lowAmmo = new();
    // Kill sounds: the group for any kill, and per enemy (EnemyDataBlock persistentID) the group that replaces it for kills
    // of that enemy; null while the skin names no enemy.
    SoundGroup? _killSound;
    Dictionary<uint, SoundGroup>? _killSoundOf;
    readonly List<bool> _below = new();
    readonly bool[] _logged = new bool[TriggerCount];
    readonly IntPtr _itemPointer;
    int _layerCount;
    // This level (reset by StateChanged): kills, damage dealt to enemies, and the gun's shots resolved / that hit.
    public int Kills, Shots, ShotHits;
    public float Damage;
    readonly bool _gun; // a ranged gun: its Fire is a shot that hits or misses
    int _shotFrame = -1, _hitFrame = -1; // frame of the unresolved shot (-1: none) and of the last hit it sent on an enemy (HitSent)
    readonly List<AmmoScreen> _screens = new();
    readonly List<IDisposable> _faceCamera = new();
    readonly List<PartPose> _poses = new();
    // The grip animations the gun's parts gave its hands, while a skin's hand shapes stand in for them.
    (string Left, string Right)? _ownHands;
    readonly List<(GameObject Root, string Id, Material Template)> _roots = new(); // attachment roots
    readonly HashSet<string> _hiddenBySetting = new(StringComparer.Ordinal); // attachments the player's Charms / MovingParts settings left off
    bool _equipped; // first wield seen: diagnostics logged
    bool _flashlight, _aiming; // edges for FlashlightOn/Off and AimEnd
    int _lastClip = -1, _lastReserve = -1; // edges for Empty and AmmoPickup; -1 until the first poll
    int _unequipFrame = -1; // a base and an override unwield in the same frame are one Unequip
    Transform? _camera;
    FirstPersonItemHolder? _hands; // the 1P item's, kept for the AimEnd poll
    static readonly int HandsWielded = ForgeCore.NativeObjects.FieldOffset<FirstPersonItemHolder>(nameof(FirstPersonItemHolder.WieldedItem));
    PlayerAmmoStorage? _storage;
    AmmoType _ammoType;
    int _clipSize;

    // Whose choices it wears: 0 for the local player's (their own gear, the lobby preview, icons, pickups lying around), else the
    // teammate's SNet lookup, whose synced look (Looks) decides. A teammate's gear plays only what this machine sees of it.
    readonly ulong _owner;
    // A gear a replay stand-in holds (Dress): it wears what the stand-in's look says, as a teammate's gear wears their look.
    readonly Looks.Worn? _dressed;
    bool Remote => _owner != 0 || _dressed != null;
    Looks.Worn? _mate; // what the teammate's look says this gear wears, as of the last apply
    readonly PlayerAgent? _ownerAgent; // the teammate holding it
    readonly IntPtr _ownerAgentPointer;
    PlayerInventoryBase? _ownerInventory; // the teammate's, for whether this gear is in their hands
    IntPtr _ownerWielded; // WieldedGetter resolved for _ownerInventory's class
    // What a teammate's gear plays: what this machine sees of another player (their shots, their wield, their going down and up).
    static readonly HashSet<Trigger> RemoteTriggers = new() { Trigger.Fire, Trigger.Equip, Trigger.Unequip, Trigger.Downed, Trigger.Revived };
    // The item each teammate (by agent) held last (going down stows it): their Downed and Revived play on it.
    static readonly Dictionary<IntPtr, IntPtr> LastHeld = new();
    int _fireFrame = -1; // a teammate's shot reaches this gear once per frame, however many of the game's fire steps ran

    SkinnedGear(GearPartHolder? holder, ItemEquippable? item, uint itemId = 0, bool icon = false, ulong owner = 0, PlayerAgent? ownerAgent = null, Looks.Worn? dressed = null)
    {
        _owner = owner;
        _dressed = dressed;
        _ownerAgent = ownerAgent;
        _ownerAgentPointer = ownerAgent?.Pointer ?? IntPtr.Zero;
        _icon = icon;
        _holder = holder;
        _root = (Component?)holder ?? item!;
        _itemId = itemId;
        _item = item;
        _firstPerson = item != null && item.m_isFirstPerson;
        _holderPointer = _root.Pointer;
        _itemPointer = item?.Pointer ?? IntPtr.Zero;
        _clipSize = item?.ClipSize ?? 0;
        _gun = item != null && ForgeCore.NativeObjects.Is<BulletWeapon>(item);
        _scanner = item != null && ForgeCore.NativeObjects.Is<EnemyScanner>(item) ? item.TryCast<EnemyScanner>() : null;
        for (int i = 0; i < _on.Length; i++) _on[i] = new List<ITriggered>();
        _label = item == null ? $"{holder!.GearIDRange?.PublicGearName} [{(icon ? "icon" : "menu")}]" : $"{item.PublicName} [{View(item)}{(holder == null ? " item" : "")}{(owner != 0 ? " of player " + owner : dressed != null ? " of a stand-in" : "")}]";
    }

    SkinnedGear(Item world, string key, bool pickup)
    {
        _root = world;
        _world = true;
        _pickup = pickup;
        _fixedKey = key;
        _holderPointer = _itemPointer = world.Pointer;
        for (int i = 0; i < _on.Length; i++) _on[i] = new List<ITriggered>();
        _label = $"{world.PublicName} [{(pickup ? "pickup" : "placed")} {key}]";
    }

    // A deployed sentry is a gear of its own (SentryGunInstance, spawned from the gear's GearIDRange), built from the same parts.
    static string View(ItemEquippable item) => ForgeCore.NativeObjects.Is<SentryGunInstance>(item) ? "placed" : item.m_isFirstPerson ? "1P" : "3P";

    // ---- game events (main thread) ----

    public static void Spawned(GearPartHolder holder)
    {
        try
        {
            // Inactive items included: the backpack has stored and hidden the item by now, and a melee weapon has no later step that
            // finds it (Native).
            var item = ForgeCore.Gear.ItemOf(holder);
            if (Forget(holder.Pointer)) Reported.Remove(holder.Pointer);
            // With an item, the readback was taken when its spawn-complete step began (BeforeItemSetup).
            if (item == null && Readback.Directory != null) Readback.Write(holder, GearId(holder));
            if (item != null) Consider(holder, item);
            // A menu-mode holder (lobby loadout and gear pages) only ever shows this machine's own gear.
            else if (holder.MenuMode)
            {
                if (Noting(holder)) ForgeSkinPlugin.Info($"{holder.GearIDRange?.PublicGearName} [menu]: considered");
                Track(holder, null);
            }
            else if (ForgeUI.GearIcons.IsBuilding(holder))
            {
                if (Noting(holder)) ForgeSkinPlugin.Info($"{holder.GearIDRange?.PublicGearName} [icon]: skinned for its icon");
                Track(new SkinnedGear(holder, null, icon: true));
            }
            // Icon renders, and items that only take their holder at OnGearSpawnComplete.
            else if (Noting(holder)) ForgeSkinPlugin.Info($"{holder.GearIDRange?.PublicGearName}: parts spawned without an item and not in menu mode; waiting for the item");
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-gear-spawn-failed", $"gear spawn: {e.Message}", e); }
    }

    // dump.cs 565443: the item has its part holder.
    // Prefix of the item's spawn-complete step: the parts are assembled and aligned, but the item's own setup (magazine
    // rounds, bolt and animator state) has not run yet, so this is the vanilla pose readback reports.
    public static void BeforeItemSetup(ItemEquippable item)
    {
        if (Readback.Directory == null) return; // debug only: touch nothing on the game's spawn path otherwise
        try
        {
            var holder = item.GearPartHolder;
            if (holder != null) Readback.Write(holder, GearId(holder));
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-readback-failed", $"readback: {e.Message}", e); }
    }

    public static void ItemReady(ItemEquippable item)
    {
        try
        {
            var holder = item.GearPartHolder;
            if (holder != null) Consider(holder, item);
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-gear-spawn-failed", $"gear spawn complete: {e.Message}", e); }
    }

    static void Consider(GearPartHolder holder, ItemEquippable item)
    {
        var pointer = holder.Pointer;
        foreach (var p in Pending)
            if (p.Holder.Pointer == pointer) return;
        foreach (var g in Live)
            if (g._holderPointer == pointer) return;
        // The icon renderer's gear is skinned now: it is rendered before the pending list is looked at again.
        if (ForgeUI.GearIcons.IsBuilding(holder))
        {
            if (Noting(holder)) ForgeSkinPlugin.Info($"{item.PublicName} [icon]: skinned for its icon");
            Track(new SkinnedGear(holder, item, icon: true));
            return;
        }
        // The gear id is looked up when the skin is applied (and logged with it), not here on the game's spawn path.
        if (Noting(holder)) ForgeSkinPlugin.Info($"{item.PublicName} [{View(item)}]: considered");
        Pending.Add((holder, item));
    }

    // One line per gear and decision: true when this gear's line is to be written (the caller builds it only then).
    static bool Noting(GearPartHolder holder) => ForgeSkinPlugin.Logging && Reported.Add(holder.Pointer);

    public static void Tick(float now, float time)
    {
        if (Skins.Poll(now))
        {
            // A pick or colour puts on again only the local gear of the targets it changed (teammates' gear follows their looks,
            // refreshed where those moved); a reload or setting puts every gear on again.
            var changed = Skins.Changed;
            Looks.ResolveAll(refresh: changed != null);
            Icons.SkinsChanged();
            Picker.Changed();
            foreach (var gear in Live)
                if (changed == null || !gear.Remote && (gear._waiting || gear._key.Length == 0 || changed.Contains(gear._key))) gear.Refresh(now);
            PickupsChanged();
            Characters.Dirty();
        }
        else if (Skins.Hashed()) Looks.ResolveAll();
        Looks.Tick(now);
        Skins.Pump(now);
        if (Skins.Arrived())
        {
            Characters.Dirty();
            foreach (var gear in Live)
                if (gear._waiting) gear.Refresh(now);
        }
        LensesSettled(now);
        if (now >= _nextRelease)
        {
            _nextRelease = now + 1f;
            InUse.Clear();
            foreach (var gear in Live) { InUse.UnionWith(gear._shown); InUse.UnionWith(gear._wanted); }
            Characters.InUse(InUse);
            Skins.Release(now, InUse);
        }
        Characters.Tick(now);
        if (Pending.Count > 0 && now >= _nextPending) ResolvePending(now);
        Icons.Tick();
        LevelLights.Tick(now, Live.Count);
        Wear.Save(now);
        PollWielded(time);
        PollPlayer();
        for (int i = Live.Count - 1; i >= 0; i--)
        {
            var gear = Live[i];
            if (gear._root == null) { gear.Revert(); Live.RemoveAt(i); continue; }
            try { gear.Update(time); }
            catch (Exception e)
            {
                gear.Revert();
                ForgeSkinPlugin.Fail("skin-gear-update-failed", $"{gear._label}: update failed: {e.Message}; left vanilla", e);
            }
        }
        Previews.Tick();
    }

    // GameStateHook: a new level starts generating (everything of the last one is gone, and
    // pointers may be reused) or the level is entered.
    public static void StateChanged(eGameStateName state)
    {
        Characters.Dirty();
        // A level runs from its generation to the results screen or the lobby (an abort or a lost lobby included).
        if (state == eGameStateName.Generating) Skins.InLevel = true;
        else if (state is eGameStateName.AfterLevel or eGameStateName.Lobby or eGameStateName.NoLobby) Skins.InLevel = false;
        if (state == eGameStateName.InLevel) LevelLights.Entered(ForgeCore.Frame.UnscaledTime);
        // Back in the lobby or dropped into a level: past the scene change's unused-asset sweep, loaded skins are checked once.
        if (state is eGameStateName.Lobby or eGameStateName.InLevel) Skins.CheckResident();
        if (state != eGameStateName.Generating) return;
        LastHeld.Clear();
        Wear.Save(Time.unscaledTime, true);
        _wielded = _lastWielded = _hitBy = IntPtr.Zero;
        WearKeys.Clear();
        _inventory = null;
        _local = IntPtr.Zero;
        _playerDamage = null;
        Reported.Clear();
        Pickups.Clear();
        DamageAll = DamageTaken = 0;
        foreach (var gear in Live)
        {
            gear.Kills = gear.Shots = gear.ShotHits = 0;
            gear.Damage = 0;
            gear._shotFrame = -1;
        }
    }

    // The local player this level: damage dealt with all their weapons and damage taken; health and infection in percent.
    public static float DamageAll, DamageTaken, Health, Infection;
    static Dam_PlayerDamageBase? _playerDamage; // the local player's, kept while it lives
    static float _lastHealth;
    static readonly int HealthField = ForgeCore.NativeObjects.FieldOffset<Dam_SyncedDamageBase>("<Health>k__BackingField"),
        HealthMaxField = ForgeCore.NativeObjects.FieldOffset<Dam_SyncedDamageBase>("<HealthMax>k__BackingField");

    // Health is read from its field each frame (the getter would box): a drop is damage taken; a rise (heal, revive) is not.
    static void PollPlayer()
    {
        if (_playerDamage == null) return;
        float health = Native.Float(_playerDamage, HealthField), max = Native.Float(_playerDamage, HealthMaxField);
        if (_lastHealth >= 0 && health < _lastHealth) DamageTaken += _lastHealth - health;
        _lastHealth = health;
        Health = max > 0 ? health / max * 100f : 0f;
        Infection = _playerDamage.Infection * 100f;
    }

    // A first-person item only exists for the local player. A third-person one waits for its owner, which can be set
    // long after the parts spawn (gear is built while the level generates); looked at a few times a second, for as long as
    // it exists (icon renders and lobby previews never get one and are gone soon). The owner decides whose choices it wears:
    // the local player's own, a teammate's synced look (their gear in hand and the sentry they placed), and a bot's the look the host picked for it.
    static void ResolvePending(float now)
    {
        _nextPending = now + 0.25f;
        for (int i = Pending.Count - 1; i >= 0; i--)
        {
            var (holder, item) = Pending[i];
            if (holder == null || item == null) { Pending.RemoveAt(i); continue; }
            ulong owner = 0;
            PlayerAgent? agent = null;
            if (!item.m_isFirstPerson)
            {
                agent = item.Owner;
                var player = agent?.Owner;
                if (player == null) continue;
                if (player.IsBot || !player.IsLocal) owner = Looks.Key(player); // a bot's by its slot (on the host's machine its player is a local one): the host picks what it wears
            }
            Pending.RemoveAt(i);
            Track(new SkinnedGear(holder, item, owner: owner, ownerAgent: owner != 0 ? agent : null));
        }
    }

    // A teammate's look arrived, changed or went: their gear whose entry changed (Looks keeps an unchanged entry) puts on what it says now.
    public static void OwnerChanged(ulong owner)
    {
        var now = ForgeCore.Frame.UnscaledTime;
        foreach (var gear in Live)
            if (gear._owner == owner && (gear._waiting || gear._key.Length == 0 || Looks.WornBy(owner, gear._key) != gear._mate)) gear.Refresh(now);
        Characters.Dirty();
    }

    // Every local gear is tracked, skinned or not, so a hot reload can skin it later.
    static void Track(GearPartHolder holder, ItemEquippable? item) => Track(new SkinnedGear(holder, item));

    static SkinnedGear Track(SkinnedGear gear)
    {
        Live.Add(gear);
        if (gear._holder != null && !gear._icon && !gear.Remote) Looks.GearSpawned();
        var now = ForgeCore.Frame.UnscaledTime;
        gear.Refresh(now);
        return gear;
    }

    static IntPtr _wielded, _lastWielded; // the item in hand now, and the last one held (going down stows it)
    static readonly InventorySlot[] ItemSlots = { InventorySlot.ResourcePack, InventorySlot.Consumable, InventorySlot.InLevelCarry, InventorySlot.HackingTool };

    // Items without a gear holder have no spawn point of their own: the local player's wielded item is compared each
    // frame (one pointer), so taking one out tracks it and is its Equip, and putting it away (dropping or placing a
    // carry item) is its Unequip. The same first-person object can later hold another item; that is a new target.
    static PlayerInventoryBase? _inventory; // the local player's, kept while it lives
    static IntPtr _local; // the local player agent the inventory belongs to
    // Called, never patched (its native body is a field read folded with dozens of other getters).
    static readonly IntPtr WieldedGetter = Native.Method(typeof(PlayerInventoryBase).GetProperty(nameof(PlayerInventoryBase.WieldedItem))!.GetMethod!);
    static IntPtr _wieldedOverride; // WieldedGetter resolved for _inventory's class

    // The pointer only: the property would allocate a wrapper every frame.
    static IntPtr Wielded() => _inventory == null ? IntPtr.Zero : Native.Call(_inventory, _wieldedOverride);

    // The item in a teammate's hands (their synced inventory), as a pointer; zero while unknown.
    IntPtr OwnerWielded()
    {
        if (_ownerInventory == null)
        {
            if (_ownerAgent?.Inventory is not { } inventory) return IntPtr.Zero;
            _ownerInventory = inventory;
            _ownerWielded = Native.Virtual(inventory, WieldedGetter);
        }
        return Native.Call(_ownerInventory, _ownerWielded);
    }

    static void PollWielded(float time)
    {
        if (_inventory == null && PlayerManager.GetLocalPlayerAgent() is { } local)
        {
            _inventory = local.Inventory;
            if (_inventory != null) _wieldedOverride = Native.Virtual(_inventory, WieldedGetter);
            _local = local.Pointer;
            _playerDamage = local.Damage;
            _lastHealth = -1; // the first read is not a drop
        }
        var pointer = Wielded();
        if (pointer == _wielded) return;
        try
        {
            var item = pointer == IntPtr.Zero ? null : new ItemEquippable(pointer);
            var previous = _wielded;
            _wielded = pointer;
            if (pointer != IntPtr.Zero) _lastWielded = pointer;
            foreach (var gear in Live)
                if (gear._holder == null && gear._itemPointer == previous) gear.Raise(Trigger.Unequip, gear._on[(int)Trigger.Unequip], time);
            if (item == null || item.GearPartHolder != null || !item.m_isFirstPerson) return;
            var data = item.ItemDataBlock;
            if (data == null || Array.IndexOf(ItemSlots, data.inventorySlot) < 0) return;
            SkinnedGear? tracked = null;
            for (int i = Live.Count - 1; i >= 0; i--)
            {
                if (Live[i]._itemPointer != pointer) continue;
                if (Live[i]._itemId == data.persistentID) tracked = Live[i];
                else { Live[i].Revert(); Live.RemoveAt(i); }
            }
            tracked ??= Track(new SkinnedGear(null, item, data.persistentID));
            tracked.Equipped();
            tracked.Raise(Trigger.Equip, tracked._on[(int)Trigger.Equip], time);
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-wielded-item-failed", $"wielded item: {e.Message}", e); }
    }

    // The gear's PlayerOfflineGearDataBlock persistentID: the game names offline gear "OfflineGear_ID_<id>" in
    // PlayfabItemInstanceId. A range rebuilt from a network packet or JSON keeps only the components, so it is matched
    // against the game's own gear list by components. 0 when unknown.
    static uint GearId(GearPartHolder holder) => holder.GearIDRange is { } range ? GearIdOf(range) : 0;

    internal static uint GearIdOf(GearIDRange range)
    {
        var instance = range.PlayfabItemInstanceId;
        if (Offline(instance) is { } id) return id;
        foreach (var slot in GearSlots)
        {
            var all = GearManager.GetAllGearForSlot(slot);
            if (all == null) continue;
            foreach (var candidate in all)
                if (candidate != null && Offline(candidate.PlayfabItemInstanceId) is { } match && SameComps(candidate, range)) return match;
        }
        return 0;
    }

    internal static readonly InventorySlot[] GearSlots = { InventorySlot.GearStandard, InventorySlot.GearSpecial, InventorySlot.GearClass, InventorySlot.GearMelee };
    const string OfflinePrefix = "OfflineGear_ID_";

    internal static uint? Offline(string? instance) =>
        instance != null && instance.StartsWith(OfflinePrefix, StringComparison.Ordinal) && uint.TryParse(instance.AsSpan(OfflinePrefix.Length), out var id) ? id : null;

    static bool SameComps(GearIDRange a, GearIDRange b)
    {
        for (int c = 1; c <= (int)eGearComponent.PlatformPerkCID; c++)
            if (a.GetCompID((eGearComponent)c) != b.GetCompID((eGearComponent)c)) return false;
        return true;
    }

    // ForgeCore GunMount is about to put another package's model on this gun: its own look goes back first, before the
    // mount samples the parts' rest poses and hides the game's meshes, and Apply leaves it alone from then on.
    public static void Mounting(GearPartHolder holder)
    {
        foreach (var gear in Live)
            if (gear._holderPointer == holder.Pointer)
            {
                gear.Revert();
                ForgeSkinPlugin.Info($"{gear._label}: left vanilla, another package mounts its model");
            }
    }

    // Reverts and drops a skinned holder whose parts spawn again; true when there was one.
    static bool Forget(IntPtr holder)
    {
        for (int i = Live.Count - 1; i >= 0; i--)
            if (Live[i]._holderPointer == holder) { Live[i].Revert(); Live.RemoveAt(i); return true; }
        return false;
    }

    // A replay stand-in's look (Characters) on an item the stand-in holds: it wears `worn` until Undress or until the item goes.
    public static SkinnedGear Dress(ItemEquippable item, Looks.Worn worn) =>
        Track(new SkinnedGear(item.GearPartHolder, item, item.ItemDataBlock?.persistentID ?? 0, dressed: worn));

    public static void Undress(SkinnedGear gear)
    {
        gear.Revert();
        Live.Remove(gear);
    }

    // The key a gear's skin is chosen under: its gear id when built from parts, else its item id.
    public static string KeyOf(ItemEquippable item) =>
        item.GearPartHolder is { } holder ? SkinTarget.GearKey(GearId(holder)) : SkinTarget.ItemKey(item.ItemDataBlock?.persistentID ?? 0);

    // dump.cs 568906 (MineDeployerFirstPerson.OnStickyMineSpawned): the game hands the mine it spawned to the placer's callback only.
    // A mine the local player placed with a deployer or a consumable mine wears that item's skin while it lies there; picking it up
    // destroys it (Tick drops it). Bots and other players place theirs through their own items, never this player's.
    public static void Placed(ItemEquippable deployer, Item? mine)
    {
        try
        {
            if (mine == null || !IsLocal(deployer.Owner)) return;
            var key = KeyOf(deployer);
            Forget(mine.Pointer);
            ForgeSkinPlugin.Info($"{mine.PublicName}: placed by {deployer.PublicName} ({key}), skinned as it");
            Track(new SkinnedGear(mine, key, pickup: false));
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-placed-failed", $"placed item: {e.Message}", e); }
    }

    // Every pickup built this level (ItemSpawnManager.SpawnItem in pickup mode: level pickups, container contents, dropped items),
    // so a pick or a reload that gives its item a skin reaches it. Only those whose item has a skin are tracked.
    static readonly List<(Item Item, uint Id)> Pickups = new();

    // dump.cs 565768: the game built an item. A pickup keeps its object while it is picked up and dropped again (its state hides it).
    public static void ItemSpawned(Item? item, uint id, ItemMode mode)
    {
        if (mode != ItemMode.Pickup || item == null) return;
        try
        {
            Pickups.Add((item, id));
            if (Skins.Targets.ContainsKey(SkinTarget.ItemKey(id))) Track(new SkinnedGear(item, SkinTarget.ItemKey(id), pickup: true));
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-placed-failed", $"pickup {id}: {e.Message}", e); }
    }

    // After a pick or a reload: a pickup whose item lost its skin goes back to vanilla and is dropped; one whose item gained a skin
    // is tracked.
    static void PickupsChanged()
    {
        var skinned = new HashSet<IntPtr>();
        for (int i = Live.Count - 1; i >= 0; i--)
        {
            var gear = Live[i];
            if (!gear._pickup) continue;
            if (Skins.Targets.ContainsKey(gear._fixedKey!)) { skinned.Add(gear._holderPointer); continue; }
            gear.Revert();
            Live.RemoveAt(i);
        }
        for (int i = Pickups.Count - 1; i >= 0; i--)
        {
            var (item, id) = Pickups[i];
            if (item == null) { Pickups.RemoveAt(i); continue; }
            if (!skinned.Contains(item.Pointer) && Skins.Targets.ContainsKey(SkinTarget.ItemKey(id))) Track(new SkinnedGear(item, SkinTarget.ItemKey(id), pickup: true));
        }
    }

    // Puts on the skins this gear wears now once they are all loaded. Until then it keeps the look it has (the last skin,
    // or vanilla) and waits; Tick calls again when a load finishes. A gear the game renders an icon from while it waits has
    // that icon rendered again once the skin is there.
    void Refresh(float now)
    {
        if (_root == null) { Revert(); return; }
        _key = _fixedKey ?? (_holder != null ? SkinTarget.GearKey(GearId(_holder)) : SkinTarget.ItemKey(_itemId));
        // A teammate's gear waits for the skin their look names, never this player's own pick for the same gear (Apply wears only theirs).
        var wanted = ForgeVisual.GunMount.Of(_holder) != null ? new List<Skin>() : _dressed != null ? new List<Skin> { _dressed.Skin }
            : _owner != 0 ? Looks.Wanted(_owner, _key) : Skins.Wanted(_key);
        if (!Skins.Ready(wanted, now))
        {
            if (!_waiting)
                ForgeSkinPlugin.Info($"{_label}: waiting for {string.Join(", ", wanted.Where(s => s.State != SkinState.Ready).Select(s => s.Doc.Id))} to load; keeps its current look");
            if (_icon) { Icons.RenderedWithout(_key); _iconNoted = true; }
            _waiting = true;
            _wanted = wanted;
            return;
        }
        _waiting = false;
        _wanted = new List<Skin>();
        Revert();
        var dressed = TryApply() && wanted.Count > 0;
        _shown = wanted;
        // The game draws this gear's icon from how it is dressed now; a later refresh comes after the picture was taken.
        if (_icon && !_iconNoted) { _iconNoted = true; Icons.Drawn(_key, dressed); }
    }

    bool TryApply()
    {
        try { Apply(); return true; }
        catch (Exception e)
        {
            Revert();
            ForgeSkinPlugin.Fail("skin-apply-failed", $"{_label}: {e.Message}; left vanilla", e);
            return false;
        }
    }

    // The player's setting that leaves this attachment of a skin off ("charms", "moving parts"), or null: it is shown. A sight lens stays.
    internal static string? OffBySetting(SkinDocument doc, Attachment a) =>
        a.Id == doc.Sight?.Lens?.Attachment ? null
        : a.Charm != null && !ForgeSkinPlugin.Charms.Value ? "charms"
        : a.Motions is { Count: > 0 } && !ForgeSkinPlugin.MovingParts.Value ? "moving parts"
        : null;

    // ---- apply / revert ----

    void Apply()
    {
        // A gun whose look another package took over (a model mounted on it, ForgeCore GunMount) is that package's to dress.
        if (ForgeVisual.GunMount.Of(_holder) != null)
        {
            ForgeSkinPlugin.Info($"{_label}: skipped, another package mounted its model");
            return;
        }
        var key = _key; // Refresh's
        // Only this gear's own skin dresses it: its sight, magazine, light and ammo materials too, on this instance alone.
        var overrides = new Dictionary<string, (Skin Skin, MaterialOverride Override)>();
        Skin? weapon = null;
        SkinDocument? doc = null; // the weapon skin as its owner coloured it
        _mate = _dressed ?? (Remote ? Looks.WornBy(_owner, key) : null);
        var weaponId = Remote ? _mate?.Skin.Doc.Id : Skins.Targets.GetValueOrDefault(key);
        if (weaponId != null)
        {
            if (!Skins.ById.TryGetValue(weaponId, out weapon)) throw new InvalidOperationException($"active skin {weaponId} is not installed");
            if (weapon.Doc.Target.Key() != key)
                throw new InvalidOperationException($"skin {weaponId} targets {weapon.Doc.Target.Key()}, not {key}");
            doc = _mate != null ? weapon.Painted(_dressed != null ? ulong.MaxValue : _owner, _mate.Picks, _mate.Version) : Skins.Painted(weapon); // stand-ins share one coloured copy
            // An attachment's model takes its own override where the attachment is built (Attach), the sight lens where its look is made (SightLook).
            foreach (var m in doc.Materials) if (m.Attached() == null && m.Material != Sight.LensMaterial) overrides[m.Material] = (weapon, m);
        }
        if (overrides.Count == 0 && (doc == null || doc.Attachments.Count == 0 && doc.Parts.Count == 0 && doc.Sounds.Count == 0 && doc.Hands == null && doc.Sight == null))
        {
            ForgeSkinPlugin.Info($"{_label}: skipped, no active skin for {key}");
            return;
        }

        ApplyMaterials(overrides);
        if (_world)
        {
            ForgeSkinPlugin.Note($"{_label}: {key}, skin {weapon?.Doc.Id ?? "-"}, {_swaps.Count} renderers, materials only");
            return;
        }
        SkinCasings(overrides);
        int attachments = 0;
        var lens = weapon != null ? SightLook(weapon, doc!) : null;
        if (weapon != null)
            foreach (var a in doc!.Attachments)
            {
                if (!a.Visible) continue;
                if (OffBySetting(doc, a) is { } setting)
                {
                    ForgeSkinPlugin.Info($"{_label}: attachment {a.Id} hidden, {setting} off in settings");
                    _hiddenBySetting.Add(a.Id);
                    continue;
                }
                Attach(weapon, a, doc.Materials.Find(m => m.Attached() == a.Id), a.Id == doc.Sight?.Lens?.Attachment ? lens : null);
                attachments++;
            }
        // The local player's first-person gear plays in their head; a teammate's gear at itself, only what this machine sees of
        // it (RemoteTriggers). The local player's own third-person copy plays nothing: it would play every sound a second time.
        // The sounds of one trigger (for Kill, of one enemy) are one group that plays one of them per firing; a LowAmmo
        // group fires at the largest threshold among its sounds (the editor keeps them equal).
        int sounds = 0;
        if (weapon != null && _item != null && (_item.m_isFirstPerson || Remote))
            foreach (var group in doc!.Sounds.GroupBy(s => (s.Trigger, s.EnemyId)))
            {
                if (Remote && !RemoteTriggers.Contains(group.Key.Trigger)) continue;
                var cue = new SoundGroup(group.Select(s => (weapon.Sound(s.File), s.Volume, s.Weight)).ToList(), Remote ? _item.transform : null);
                if (group.Key.Trigger != Trigger.Kill) On(group.Key.Trigger, cue, group.Max(s => s.LowAmmoFraction));
                else if (group.Key.EnemyId is { } enemy) (_killSoundOf ??= new())[enemy] = cue;
                else _killSound = cue;
                foreach (var s in group)
                {
                    sounds++;
                    ForgeSkinPlugin.Info($"{_label}: sound {s.Id} ({s.Name}) {s.File} -> {s.Trigger}{(s.EnemyId is { } e ? " of enemy " + e : "")}, volume {s.Volume}, weight {s.Weight}");
                }
            }
        // Hiding a part hides the game's model there only: other parts mounted under it (a sight on the receiver's sight
        // align) are theirs to hide, and the skin's own attachments have their own Visible (a whole-gun model hangs on a
        // hidden part).
        int hidden = 0;
        var partRoots = new HashSet<IntPtr>();
        foreach (var (id, _) in Parts)
            if (PartObject(id) is { } root) partRoots.Add(root.transform.Pointer);
        foreach (var (root, _, _) in _roots) partRoots.Add(root.transform.Pointer);
        if (weapon != null)
            foreach (var p in doc!.Parts)
            {
                var part = PartObject(p.Part) ?? throw new InvalidOperationException($"part layout: gear has no part {p.Part}");
                var t = p.Path == null ? part.transform : part.transform.Find(p.Path)
                    ?? throw new InvalidOperationException($"part layout: no {p.Path} under {p.Part}");
                var pose = new PartPose(t, p, partRoots, p.Mesh == null ? null : weapon.Mesh(p.Mesh));
                _poses.Add(pose);
                ForgeSkinPlugin.Info($"{_label}: pose {p.Part}/{p.Path ?? "."} written, now {pose.Describe()}");
                if (p.Visible == false) hidden++;
            }
        if (lens != null) PlaceLens(doc!.Sight!.Lens!, lens);
        if (doc != null) SightZoom(doc);
        if (weapon != null && _holder != null && doc!.Hands is { } hands)
        {
            if (!(string.IsNullOrEmpty(hands.Left) && string.IsNullOrEmpty(hands.Right)))
            {
                _ownHands = (_holder.m_animLeftHand, _holder.m_animRightHand);
                GunMount.SetHandShapes(_holder, hands.Left, hands.Right);
                ForgeSkinPlugin.Info($"{_label}: hand shapes left {hands.Left ?? "(own)"} right {hands.Right ?? "(own)"}, the gun's own {_ownHands.Value.Left} / {_ownHands.Value.Right}");
            }
            if (_item != null) FingerPose.Set(_item, hands, _label);
        }
        int codeEffects = weapon != null ? AddCodeEffects(weapon, doc!) : 0;
        int colourMotions = weapon != null ? AddColourMotions(doc!) : 0;
        ForgeSkinPlugin.Note($"{_label}: {key}, skin {weapon?.Doc.Id ?? "-"}, {_swaps.Count} renderers, " +
                             $"{attachments} attachments, {_screens.Count} screens, {sounds} sounds, {_layerCount} layers, {_poses.Count} part poses ({hidden} hidden), {codeEffects} code effects, {_motions.Count - colourMotions} attachment motions, {colourMotions} colour motions");
        foreach (var screen in _screens) ForgeSkinPlugin.Info($"{_label}: screen after creation: {screen.Describe()}");
        LogAttachments();
        if (_firstPerson && weapon != null) AuditLooks(weapon);
    }

    // The texture slots of a look the audit reads.
    static readonly (string Name, int Id)[] AuditedSlots = { ("_MainTex", MainTex), ("_BumpMap", BumpMap), ("_MetallicGlossMap", MetallicGlossMap), ("_EmissiveMap", EmissiveMap) };
    string? _audited; // the skin the audit last read on this gear

    // Author mode, once per first-person gear and skin, after it put the skin on: every look whose material is destroyed and every
    // texture slot of a look with no texture or a destroyed one, so a gun that shows flat white or grey says which slot is blank.
    void AuditLooks(Skin weapon)
    {
        if (!ForgeSkinPlugin.Logging || _audited == weapon.Doc.Id) return;
        _audited = weapon.Doc.Id;
        var gaps = new List<string>();
        foreach (var (o, look) in _looks)
        {
            if (look == null) { gaps.Add($"{o.Material}: material destroyed"); continue; }
            foreach (var (name, id) in AuditedSlots)
            {
                if (!look.HasProperty(id)) continue;
                var t = look.GetTexture(id);
                if (t is null) gaps.Add($"{o.Material} {name}: none");
                else if (t == null) gaps.Add($"{o.Material} {name}: destroyed");
            }
        }
        ForgeSkinPlugin.Info($"{_label}: look audit, skin {weapon.Doc.Id}, {_looks.Count} looks: {(gaps.Count == 0 ? "every slot has a texture" : string.Join("; ", gaps))}");
    }

    // A first-person gun's ejected casings in its skin's materials, as world-projection copies of its looks (a casing
    // flies outside the first-person view).
    void SkinCasings(Dictionary<string, (Skin Skin, MaterialOverride Override)> overrides)
    {
        if (!_gun || _item == null || !_item.m_isFirstPerson || overrides.Count == 0) return;
        Shells.Use(_item, source =>
        {
            if (!overrides.TryGetValue(BaseName(source.name), out var o)) return null;
            if (!_looks.TryGetValue(o.Override, out var look)) _looks[o.Override] = look = Look(o.Skin, o.Override, source);
            return WorldLook(look);
        }, _label);
    }

    // A look's copy in world projection, for what leaves the first-person view (ejected casings, dropped magazines); one per look.
    readonly Dictionary<IntPtr, Material> _worldLooks = new();

    Material WorldLook(Material look)
    {
        if (_worldLooks.TryGetValue(look.Pointer, out var made)) return made;
        made = Own(new Material(look) { name = look.name + " world" });
        LitMaterial.SetFirstPerson(made, false);
        return _worldLooks[look.Pointer] = made;
    }

    // The gun's dropped magazines: BulletWeapon.InitializeMagDropPool (RVA 0x1461440, run once from its OnGearSpawnComplete) copies
    // the magazine under the part holder's m_aMag, gives the copy a box collider and a rigidbody, makes a pool of 5 of it
    // (ObjectPooler.InitializePool(copy, 5, dynamic false, allowStealing true), kept in m_magDropPool) and destroys the copy. The 5 are
    // this gun's own and are reused oldest first; they live outside the gun, in world projection, showing the materials the
    // magazine had then (the game's own, before any skin or first-person copy).
    List<Renderer> DroppedMagazines()
    {
        var found = new List<Renderer>();
        if (!_gun || _icon || _item?.TryCast<BulletWeapon>() is not { } gun) return found;
        var pool = gun.m_magDropPool;
        if (pool == null)
        {
            ForgeSkinPlugin.Info($"{_label}: no dropped-magazine pool");
            return found;
        }
        foreach (var instances in new[] { pool.m_freeInstances, pool.m_usedInstances })
            for (var node = instances?.First; node != null; node = node.Next)
                if (node.Value is { } copy && copy != null) found.AddRange(copy.GetComponentsInChildren<Renderer>(true));
        ForgeSkinPlugin.Info($"{_label}: dropped-magazine pool has {found.Count} renderers");
        return found;
    }

    void Revert()
    {
        if (_item != null) Shells.Release(_item.Pointer);
        TakeOffZoom();
        _lensStyle = 0;
        ReleaseCodeEffects();
        ReleaseMotions();
        // Last first: of two entries on one node, the first one saw the vanilla pose.
        for (int i = _poses.Count - 1; i >= 0; i--) _poses[i].Revert();
        _poses.Clear();
        if (_ownHands is { } own && _holder != null && !_holder.WasCollected) GunMount.SetHandShapes(_holder, own.Left, own.Right);
        _ownHands = null;
        FingerPose.Clear(_itemPointer);
        foreach (var (renderer, original, mine) in _swaps)
        {
            if (renderer == null || original == null) continue;
            var now = renderer.sharedMaterials;
            for (int i = 0; i < original.Length; i++)
            {
                // A slot we did not take keeps what the game shows on it now (its own first-person copy).
                if (mine[i] == original[i])
                {
                    if (i < now.Length) original[i] = now[i];
                    continue;
                }
                if (original[i] is not null && original[i] == null)
                    ForgeSkinPlugin.Warn($"{_label}: revert {renderer.name}[{i}]: the game's material was destroyed while ours was shown");
                ForgeSkinPlugin.Info($"{_label}: revert {renderer.name}[{i}]: showing {Describe(i < now.Length ? now[i] : null)}, restoring {Describe(original[i])}");
                // The game's first-person switch since went to our material (TakeBack), so the original lacks its keyword:
                // the renderer gets what the game would have given it, a copy of the original with the keyword. A dropped
                // magazine is never switched.
                if (_fps is bool fps && !_dropped.Contains(renderer.Pointer) && original[i] != null && LitMaterial.IsFirstPerson(original[i]) != fps)
                {
                    original[i] = new Material(original[i]) { name = original[i].name };
                    LitMaterial.SetFirstPerson(original[i], fps);
                }
            }
            renderer.sharedMaterials = original;
        }
        LetGo();
        foreach (var o in _created)
            if (o != null) Object.Destroy(o);
        _swaps.Clear();
        _dropped.Clear();
        _created.Clear();
        _looks.Clear();
        _worldLooks.Clear();
        _worn.Clear();
        _targets.Clear();
        _pictureGlows.Clear();
        _animated.Clear();
        _charms.Clear();
        _body = null;
        foreach (var list in _on) list.Clear();
        _killSound = null;
        _killSoundOf = null;
        _lowAmmo.Clear();
        _below.Clear();
        _lastClip = _lastReserve = -1;
        _layerCount = 0;
        _screens.Clear();
        foreach (var facing in _faceCamera) facing.Dispose();
        _faceCamera.Clear();
        _roots.Clear();
        _hiddenBySetting.Clear();
    }

    // Keeps a game material this gear took off a renderer from the unused-asset sweep. One its own holder already keeps (the game,
    // another package) is left to that holder; one a gear of ours keeps is counted again. A counted key whose material lacks the
    // protection is stale (the counted one was destroyed and a new material took its address, or another holder cleared the flag):
    // the material is kept again and the count goes on, so the stale holders' LetGo only lowers it and the last one still clears it.
    void Hold(Material source)
    {
        var key = source.Pointer;
        if (HeldBy.TryGetValue(key, out var holds))
        {
            HeldBy[key] = holds + 1;
            if ((source.hideFlags & HideFlags.DontUnloadUnusedAsset) == 0)
            {
                ForgeCore.Assets.Keep(source);
                if (!_staleSaid && ForgeSkinPlugin.Logging)
                {
                    _staleSaid = true;
                    ForgeSkinPlugin.Info($"{_label}: held material {Describe(source)} was counted ({holds}) but unprotected, a stale entry; kept again");
                }
            }
        }
        else if ((source.hideFlags & HideFlags.DontUnloadUnusedAsset) == 0)
        {
            HeldBy[key] = 1;
            ForgeCore.Assets.Keep(source);
        }
        else return;
        _held.Add((source, key));
    }

    // Back on their renderers, the game's materials are the game's to unload again once no gear of ours holds them.
    void LetGo()
    {
        foreach (var (m, key) in _held)
        {
            if (HeldBy.TryGetValue(key, out var holds) && holds > 1)
            {
                HeldBy[key] = holds - 1;
                continue;
            }
            HeldBy.Remove(key);
            if (m != null) m.hideFlags &= ~HideFlags.DontUnloadUnusedAsset;
        }
        _held.Clear();
    }

    // The skin's look per material override, kept until the revert (the casing pool copies them).
    readonly Dictionary<MaterialOverride, Material> _looks = new();
    // Looks whose livery wears with kills: the counter key ("<skin id>|<gear key>") and the stage they show.
    readonly List<(Skin Skin, MaterialOverride Override, Material Look, string Key, WearStage Shown)> _worn = new();
    string _key = "";

    void ApplyMaterials(Dictionary<string, (Skin Skin, MaterialOverride Override)> overrides)
    {
        if (overrides.Count == 0) return;
        var looks = _looks;
        var seen = new SortedSet<string>(StringComparer.Ordinal);
        // The whole item, not only the part holder: the item's own setup may move parts (light, sight, rounds) out of it.
        var top = _item != null ? _item.transform : _root.transform;
        var renderers = new List<Renderer>(top.GetComponentsInChildren<Renderer>(true));
        // The part holder's own renderers first: a look is built from the first slot that shows its material, and that slot must
        // be a drawn part. A melee item's animation rig carries hidden stand-ins of its parts (MeleeBatWeaponAnimation/weapon_ref/
        // Head_Bat_1, in a world-projection Standard material); a look built from one has no first-person projection and the part
        // draws away from the hand.
        var held = renderers.FindAll(x => x.transform.IsChildOf(_root.transform));
        renderers.RemoveAll(x => x.transform.IsChildOf(_root.transform));
        renderers.InsertRange(0, held);
        // A gun's dropped magazines follow the same rule and show world-projection copies of the looks (WorldLook).
        int own = renderers.Count;
        renderers.AddRange(DroppedMagazines());
        // The editor's rule: an override covers every slot that shows its material, whatever mesh draws it. A part's moving
        // pieces (a bolt, a revolver's drum, a slide) share the body's material under meshes of their own names, so the
        // material decides, per material object: matched by its name, else by its renderer's mesh name (old-tool skins named
        // a single-material part by its mesh), and then every slot showing that same object takes the same look. A copy whose
        // name this plugin cannot read back still reaches all of its pieces through the one it was matched on.
        var byMaterial = new Dictionary<IntPtr, (Skin Skin, MaterialOverride Override)>();
        foreach (var renderer in renderers)
        {
            var slots = renderer.sharedMaterials;
            var mesh = BaseName(MeshOf(renderer)?.name ?? "");
            // A mesh named like one of its own slots ("Front_Revolver_2", whose second slot is the sight's
            // "Front_Revolver_2_Sight_E") names that slot only, never its other slots.
            bool meshNames = overrides.TryGetValue(mesh, out var byMesh);
            foreach (var m in slots) meshNames &= m == null || BaseName(m.name) != mesh;
            foreach (var m in slots)
            {
                if (m == null) continue;
                if (overrides.TryGetValue(BaseName(m.name), out var o)) byMaterial[m.Pointer] = o;
                // A sight's lens is reached only by its own name: the body's look would cover the glass.
                else if (meshNames && !MaterialOverride.IsLensShader(m.shader?.name)) byMaterial.TryAdd(m.Pointer, byMesh);
            }
        }
        for (int r = 0; r < renderers.Count; r++)
        {
            var renderer = renderers[r];
            bool dropped = r >= own;
            var original = renderer.sharedMaterials;
            var mesh = BaseName(MeshOf(renderer)?.name ?? "");
            // The slot lines below are built only for the author log (Development).
            var at = ForgeSkinPlugin.Logging
                ? $"{(dropped ? "dropped magazine " + PathOf(renderer.transform) : PathOf(renderer.transform, top))}{(renderer.enabled && renderer.gameObject.activeInHierarchy ? "" : " (hidden now)")}"
                : "";
            Il2CppReferenceArray<Material>? mine = null;
            for (int i = 0; i < original.Length; i++)
            {
                var source = original[i];
                // An empty or destroyed slot is listed too: a part whose material was destroyed under it draws nothing.
                if (source == null) { seen.Add($"{renderer.name}: mesh '{mesh}' slot {i} {Describe(source)}"); continue; }
                var name = BaseName(source.name);
                seen.Add($"{renderer.name}: mesh '{mesh}' material '{name}'");
                if (!byMaterial.TryGetValue(source.Pointer, out var o))
                {
                    if (ForgeSkinPlugin.Logging) ForgeSkinPlugin.Info($"{_label}: kept {at}[{i}] mesh '{mesh}' {Describe(source)}: no skin target '{name}'");
                    continue;
                }
                if (!looks.TryGetValue(o.Override, out var look))
                {
                    looks[o.Override] = look = Look(o.Skin, o.Override, source);
                    if (!dropped && !renderer.transform.IsChildOf(_root.transform))
                        ForgeSkinPlugin.Info($"{_label}: material {name} found outside the part holder at {PathOf(renderer.transform)}");
                }
                if (dropped) look = WorldLook(look);
                // Off the renderer, the game's first-person copy (MakeUnique) is held by nothing the game sees: the unused-asset sweep
                // of the next scene change (a drop) unloaded it, and the revert put back nothing, a magenta gun.
                Hold(source);
                mine ??= renderer.sharedMaterials;
                mine[i] = look;
                if (ForgeSkinPlugin.Logging) ForgeSkinPlugin.Info($"{_label}: swap {at}[{i}] mesh '{mesh}' {Describe(source)} -> {Describe(look)}" +
                                     (o.Override.Material == name ? "" : $" (skin target '{o.Override.Material}')"));
            }
            if (mine == null) continue;
            renderer.sharedMaterials = mine;
            _swaps.Add((renderer, original, mine));
            if (dropped) _dropped.Add(renderer.Pointer);
        }
        foreach (var (name, o) in overrides)
        {
            // A placed mine or a pickup shares only some materials with the gear its skin was made for: its kept slots are logged above.
            if (looks.ContainsKey(o.Override) || _world) continue;
            // The ejected casing exists only once fired: its own pool takes the skin (SkinCasings).
            if (o.Override.Part == "ammo_shell") continue;
            // No scene-wide search for where else it is drawn: over every renderer of a level that stalls the game for
            // a third of a second per material, on every hot reload. The gear's own slots say what it has instead.
            ForgeSkinPlugin.Warn($"{_label}: material {name} matched no renderer; part {o.Override.Part ?? "-"} " +
                $"{(o.Override.Part != null && PartObject(o.Override.Part) is { } part ? $"at {PathOf(part.transform)}" : "not found")}; " +
                $"this gear has {seen.Count} slots: {string.Join("; ", seen)}");
        }
    }

    // The path from the scene root, or from below `top` when given.
    static string PathOf(Transform t, Transform? top = null)
    {
        var path = t.name;
        for (var p = t.parent; p != null && p != top; p = p.parent) path = p.name + "/" + path;
        return path;
    }

    static Mesh? MeshOf(Renderer renderer) =>
        renderer.TryCast<SkinnedMeshRenderer>()?.sharedMesh ?? renderer.GetComponent<MeshFilter>()?.sharedMesh;

    // Unity appends " (Instance)" to runtime copies of materials and meshes, " (Clone)" to instantiated objects.
    // The asset name under Unity's copy suffixes and the game's first-person copies (MakeUnique: "X(Clone)_unique_221",
    // "Flashlight_LensA (Instance)(Clone)_unique_529"). Without the last, a hot reload after the game's switch matched only
    // renderers whose mesh is named like the material (a revolver's drum, a bolt kept the vanilla look).
    static readonly System.Text.RegularExpressions.Regex CopySuffix = new(@"(\s?\((Clone|Instance)\)|_unique_\d+)$");

    static string BaseName(string name)
    {
        for (var m = CopySuffix.Match(name); m.Success; m = CopySuffix.Match(name)) name = name[..m.Index];
        return name;
    }

    const string BlendHS = "GTFO/BlendHS";

    Material Look(Skin skin, MaterialOverride o, Material source)
    {
        // Named after the skin's material only: the game's per-gear copies are "<name>(Clone)_unique_<n>", and ours must
        // not pass for one of them.
        var name = $"ForgeSkin {o.Material}";
        Material look;
        // GTFO/BlendHS colours by vertex and samples no albedo texture, so a picture on it would never show. The skin
        // carries the editor's baked look as its base (actions.ts packDoc); it is drawn with a copy of a textured gear
        // material of this gear, stripped of everything that is the donor's own (textures, colour, emission).
        if (source.shader.name == BlendHS && o.Textures.ContainsKey(TextureChannel.Albedo))
        {
            var template = TexturedTemplate() ?? throw new InvalidOperationException($"{source.name} ({BlendHS}): the gear has no textured material to draw it with");
            look = Own(new Material(template) { name = name });
            look.SetTexture(MainTex, SolidTextures.White);
            look.SetTexture(BumpMap, null);
            look.SetTexture(MetallicGlossMap, SolidTextures.Black);
            look.SetTexture(EmissiveMap, null);
            if (look.HasProperty(Color)) look.SetColor(Color, UnityEngine.Color.white);
            Glow.SetColour(look, UnityEngine.Color.black);
            Glow.Clear(look);
            ForgeSkinPlugin.Info($"{_label}: material {source.name} ({BlendHS}) drawn with {template.shader.name} copied from {template.name}");
        }
        else look = Own(new Material(source) { name = name });
        // A sight's lens stays the game's glass with only the skin's reticles on it (Core MaterialOverride.OnLens).
        if (MaterialOverride.IsLensShader(source.shader.name))
        {
            o = o.OnLens(out var left);
            if (left.Count > 0)
                ForgeSkinPlugin.Fail("skin-sight-skipped", $"skin {skin.Doc.Id}: {o.Material} is a sight lens ({source.shader.name}); its {string.Join(", ", left)} left out, the lens keeps the game's glass");
        }
        var textures = o.Textures;
        // A teammate's gear shows the stage their look names (their kills are counted on their machine).
        if (o.Wear is { Count: > 0 } && Remote)
        {
            textures = o.Wear[Math.Min(_mate?.Wear ?? 0, o.Wear.Count - 1)].Textures;
            ForgeSkinPlugin.Info($"{_label}: {o.Material} at the owner's wear stage {_mate?.Wear ?? 0}");
        }
        else if (o.Wear is { Count: > 0 })
        {
            var counter = $"{skin.Doc.Id}|{_key}";
            var stage = Wear.Stage(o.Wear, Wear.Count(counter));
            _worn.Add((skin, o, look, counter, stage));
            textures = stage.Textures;
            ForgeSkinPlugin.Info($"{_label}: {o.Material} wears with kills: {Wear.Count(counter)} kills, stage at {stage.Kills}");
        }
        foreach (var (channel, path) in textures)
            if (!channel.IsReticle()) look.SetTexture(Property(channel), skin.Texture(path, channel.IsLinear()));
        if (o.Textures.ContainsKey(TextureChannel.Emissive) && o.Params.EmissiveEnabled != false) SetEmissive(look, true);
        Params(skin, look, o.Params);
        Reticles(skin, look, o);
        AddLayers(skin, look, o.Layers, source.name);
        return o.IsToon ? Toonify(look, o) : look;
    }

    // The look in ForgeCore's toon shader, with the picture, glow, cut-out and first-person drawing it shows now (Toon.From) and the author's
    // parameters (Toon.Apply, as a character's toon materials). The plugin's toon setting Off draws it lit. Lit by the game's lights in
    // the forward entry only (a gun's overlay would need a renderer of its own per slot); animated layers and wear changes after this
    // point are drawn on the lit look, not on the toon one.
    Material Toonify(Material lit, MaterialOverride o)
    {
        if (ForgeSkinPlugin.Toon.Value == ToonMode.Off) return lit;
        var toon = Toon.From(lit, ToonLighting.Forward);
        if (toon == null)
        {
            ForgeSkinPlugin.Fail("skin-apply-failed", $"{_label}: {o.Material}: ForgeCore's toon shader is not loaded; it draws lit");
            return lit;
        }
        Own(toon);
        toon.name = lit.name;
        var unknown = Toon.Apply(toon, o.Toon);
        if (unknown.Count > 0) ForgeSkinPlugin.Warn($"{_label}: {o.Material}: toon parameters the shader does not have: {string.Join(", ", unknown)}");
        if (o.Layers.Count > 0) ForgeSkinPlugin.Info($"{_label}: {o.Material}: {o.Layers.Count} layers are not drawn on a toon material");
        return toon;
    }

    // A material's layers, a game material's look or an attachment's model. One line per layer: where it went (AddLayer) or why
    // it was left out; one bad layer leaves the others drawn.
    void AddLayers(Skin skin, Material look, List<DynamicLayer> layers, string on)
    {
        foreach (var layer in layers)
        {
            if (!layer.Visible) { ForgeSkinPlugin.Info($"{_label}: layer {layer.Id} ({layer.Name}) on {on}: skipped, hidden"); continue; }
            try { AddLayer(skin, look, layer); }
            catch (Exception e) when (e is InvalidOperationException or SkinFormatException)
            {
                ForgeSkinPlugin.Fail("skin-layer-skipped", $"{_label}: layer {layer.Id} ({layer.Name}) on {on}: skipped, {e.Message}", e);
            }
        }
    }

    // Settings whose property the material's shader lacks, reported once per skin and material (the editor leaves them
    // out of packs it builds; an older pack or a template without them still names them).
    static readonly HashSet<string> Unset = new();

    void Params(Skin skin, Material m, MaterialParams p)
    {
        List<string>? missing = null;
        void Missing(string what) => (missing ??= new()).Add(what);
        bool display = MaterialParams.IsDisplay(m.shader.name);
        if (p.EmissiveEnabled == false && display)
        {
            if (Unset.Add($"{skin.Doc.Id}|{m.name}|display"))
                ForgeSkinPlugin.Info($"{_label}: material {m.name} is a display screen ({m.shader.name}); its glow is the game's picture and stays on");
        }
        else if (p.EmissiveEnabled is bool on) SetEmissive(m, on);
        if (p.EmissiveColor != null || p.EmissiveIntensity != null)
        {
            if (!m.HasProperty(EmissiveColor)) Missing("emissive colour");
            // A display's screen glows in its own units, the game's colour at intensity 1 (MaterialParams.DisplayGlow).
            else if (display)
            {
                var now = m.GetColor(EmissiveColor);
                var v = MaterialParams.DisplayGlow(p.EmissiveColor, p.EmissiveIntensity ?? 1f, [now.r, now.g, now.b], Glow.IsHdr(m, Glow.EmissiveColorName));
                Glow.SetColour(m, new Color(v[0], v[1], v[2], now.a));
            }
            // The skin's colour is in "as itself" units (ForgeVisual.ColourSpace.EmissionPerUnit); without one the material's own glow
            // colour, already in the game's units, is scaled.
            else Glow.SetColour(m, p.EmissiveColor is { } e ? Glow.Value(m, Glow.EmissiveColorName, new Color(e[0], e[1], e[2]), ForgeVisual.ColourSpace.EmissionPerUnit * (p.EmissiveIntensity ?? 1f))
                : m.GetColor(EmissiveColor) * (p.EmissiveIntensity ?? 1f));
        }
        if (p.Metallic is float metal) { if (m.HasProperty(Metallic)) m.SetFloat(Metallic, metal); else Missing("metallic"); }
        if (p.Smoothness is float smooth)
        {
            int property = m.HasProperty(Glossiness) ? Glossiness : Smoothness;
            if (m.HasProperty(property)) m.SetFloat(property, smooth); else Missing("smoothness");
        }
        if (p.Tint is { } t) { if (m.HasProperty(Color)) m.SetColor(Color, new Color(t[0], t[1], t[2], t[3])); else Missing("tint"); }
        if (missing != null && Unset.Add($"{skin.Doc.Id}|{m.name}"))
            ForgeSkinPlugin.Info($"{_label}: material {m.name} ({m.shader.name}) has no {string.Join(", ", missing)}; left as the game draws it");
    }

    // A holographic sight's reticle layers (MaterialParams.Reticles, pictures in the ReticleA..C textures; a wear stage keeps
    // them). Seen only through the sight, so in practice by the player who aims it. A layer or value the material's shader
    // lacks is left out and logged once.
    void Reticles(Skin skin, Material m, MaterialOverride o)
    {
        List<string>? missing = null;
        // The property's id, or 0 when the shader lacks it.
        int Has(string property)
        {
            int id = Shader.PropertyToID(property);
            if (m.HasProperty(id)) return id;
            (missing ??= new()).Add(property);
            return 0;
        }
        foreach (var channel in TextureChannels.Reticles)
        {
            bool picture = o.Textures.TryGetValue(channel, out var path);
            var r = o.Params.Reticles?.GetValueOrDefault(channel);
            if (!picture && r == null) continue;
            var l = channel.Layer();
            if (picture && Has(channel.Property()) is var slot and not 0)
            {
                var texture = skin.Texture(path!, channel.IsLinear());
                texture.wrapMode = TextureWrapMode.Clamp; // a layer scaled below 1 shows the picture once, never repeated
                m.SetTexture(slot, texture);
            }
            if (r == null) continue;
            var colour = "_ReticuleColor" + l;
            // An off layer is drawn black (added onto the view by colour, so it adds nothing); with no colour given and not off the game's colour stays.
            if ((r.Color != null || r.Intensity != null || r.Visible == false) && Has(colour) is var tint and not 0)
            {
                var now = m.GetColor(tint);
                var k = r.Intensity ?? 1f;
                m.SetColor(tint, r.Visible == false ? new Color(0, 0, 0, now.a) : r.Color is { } c ? Glow.Value(m, colour, new Color(c[0], c[1], c[2], now.a), k) : new Color(now.r * k, now.g * k, now.b * k, now.a));
            }
            if (r.Scale is float scale && Has("_ReticuleScale" + l) is var s and not 0) m.SetFloat(s, scale);
            if (r.Offset is float offset && Has("_ReticuleOffset" + l) is var d and not 0) m.SetFloat(d, offset);
        }
        if (missing != null)
            ForgeSkinPlugin.Fail("skin-reticle-skipped", $"{_label}: material {o.Material} has no {string.Join(", ", missing)}; the skin's reticle there is left out");
    }

    // Emission goes through ForgeCore Glow, the one emission write. On: the material glows in its own colour and emission
    // map; off: its glow is switched off and its colour and map stay.
    public static void SetEmissive(Material m, bool on)
    {
        if (!on) Glow.Clear(m);
        else if (m.HasProperty(EmissiveColor)) Glow.Write(m, m.GetColor(EmissiveColor), m.GetTexture(EmissiveMap));
    }

    public const string EmissiveKeyword = "ENABLE_EMISSIVE";

    // Lit in `colour` (a skin's sRGB) at `gain` through its own emission map (white when it has none).
    public static void SetEmission(Material m, Color colour, float gain)
    {
        if (m.HasProperty(EmissiveColor)) Glow.Write(m, colour, gain, m.GetTexture(EmissiveMap));
    }

    internal static int Property(TextureChannel channel) => Shader.PropertyToID(channel.Property());

    public T Own<T>(T o) where T : Object
    {
        // Assets only referenced from here must survive the game's Resources.UnloadUnusedAssets.
        if (typeof(T) != typeof(GameObject)) ForgeCore.Assets.Keep(o);
        // A material made after the game's first-person switch starts with the projection the gear is drawn with now.
        if (_fps is bool fps && o is Material m) LitMaterial.SetFirstPerson(m, fps);
        _created.Add(o);
        return o;
    }

    // ---- dynamic layers ----

    void AddLayer(Skin skin, Material material, DynamicLayer layer)
    {
        if (SystemInfo.copyTextureSupport == UnityEngine.Rendering.CopyTextureSupport.None)
            throw new InvalidOperationException($"layer {layer.Id}: this GPU cannot copy textures");
        var a = layer.Atlas!;
        var atlas = skin.Texture(a.Path, layer.Channel.IsLinear());
        var layerTarget = Target(material, layer.Channel);
        var target = layerTarget.Texture;
        int[] r = a.TargetRect;
        if (r[0] < 0 || r[1] < 0 || r[0] + r[2] > target.width || r[1] + r[3] > target.height)
            throw new InvalidOperationException($"layer {layer.Id}: target rect outside the {target.width}x{target.height} texture");
        int rows = (a.FrameCount + a.Columns - 1) / a.Columns;
        if (a.Columns * a.FrameWidth > atlas.width || rows * a.FrameHeight > atlas.height)
            throw new InvalidOperationException($"layer {layer.Id}: atlas {atlas.width}x{atlas.height} smaller than its frames");
        if (layer.Channel == TextureChannel.Emissive) SetEmissive(material, true);
        // Rects are image space (top-left origin); Unity textures start bottom-left.
        int x = r[0], y = target.height - r[1] - r[3];
        RenderTexture? regionBase = null;
        if (layer.Trigger != Trigger.Always)
        {
            regionBase = Own(new RenderTexture(r[2], r[3], 0, RenderTextureFormat.ARGB32,
                layer.Channel.IsLinear() ? RenderTextureReadWrite.Linear : RenderTextureReadWrite.sRGB)
            { name = layer.Id + " base" });
            regionBase.Create();
            Graphics.CopyTexture(target, 0, 0, x, y, r[2], r[3], regionBase, 0, 0, 0, 0);
        }
        RenderTexture? scaled = null;
        if (a.FrameWidth != r[2] || a.FrameHeight != r[3])
        {
            scaled = Own(new RenderTexture(r[2], r[3], 0, RenderTextureFormat.ARGB32,
                layer.Channel.IsLinear() ? RenderTextureReadWrite.Linear : RenderTextureReadWrite.sRGB)
            { name = layer.Id + " scaled" });
            scaled.Create();
        }
        var played = new Layer(atlas, layerTarget, regionBase, scaled, layer, x, y);
        _animated.Add(played);
        On(layer.Trigger, played, layer.LowAmmoFraction);
        _layerCount++;
        ForgeSkinPlugin.Info($"{_label}: layer {layer.Id} {atlas.width}x{atlas.height} {atlas.format}, {a.FrameCount} frames of {a.FrameWidth}x{a.FrameHeight} -> " +
            $"{material.name} {layer.Channel} {target.width}x{target.height} at [{string.Join(", ", r)}], {layer.Trigger} {layer.Play}");
    }

    // One GPU copy of the channel's texture per material; layers write into it.
    LayerTarget Target(Material material, TextureChannel channel)
    {
        // An unlit or hologram attachment shows its picture as its glow: its albedo layers play there.
        int property = channel == TextureChannel.Albedo && _pictureGlows.Contains(material.Pointer) ? EmissiveMap : Property(channel);
        foreach (var t in _targets)
            if (t.Material == material && t.Property == property) return t;
        var source = material.GetTexture(property);
        if (source == null && channel == TextureChannel.Normal) throw new InvalidOperationException($"{material.name} has no normal map to draw a layer on");
        var linear = channel.IsLinear();
        var target = Own(new RenderTexture(source?.width ?? 1024, source?.height ?? 1024, 0, RenderTextureFormat.ARGB32,
            linear ? RenderTextureReadWrite.Linear : RenderTextureReadWrite.sRGB)
        { useMipMap = true, autoGenerateMips = false, name = material.name + " layers" });
        target.Create();
        Graphics.Blit(source ?? (channel == TextureChannel.Albedo ? Texture2D.whiteTexture : Texture2D.blackTexture), target);
        target.GenerateMips();
        material.SetTexture(property, target);
        var made = new LayerTarget(material, property, target);
        _targets.Add(made);
        // The game's texture quality (0 full, 1 half, 2 quarter) drops mipmapped textures by that many mips; the layer
        // target is a render texture at the size below, which the setting does not reduce.
        ForgeSkinPlugin.Info($"{_label}: layers on {material.name} {channel} draw on a {target.width}x{target.height} copy of " +
            $"{(source == null ? "nothing" : $"{source.name} {source.width}x{source.height}, {source.mipmapCount} mips")}; texture quality limit {QualitySettings.masterTextureLimit}");
        return made;
    }

    // ---- attachments and screens ----

    // `paint`: the override whose layers play on the attachment's model (its livery is baked into the model's pictures); `lens`: the
    // sight lens look the model is drawn with instead of its own material (SkinnedGear.Sight.cs).
    void Attach(Skin skin, Attachment a, MaterialOverride? paint, Material? lens = null)
    {
        var part = PartObject(a.Part) ?? throw new InvalidOperationException($"attachment {a.Id}: gear has no part {a.Part}");
        var anchor = a.Transform == null ? part.transform : part.transform.Find(a.Transform) ?? Find(part.transform, a.Transform)
            ?? throw new InvalidOperationException($"attachment {a.Id}: no transform {a.Transform} under {a.Part}");
        var template = Template(part)
            ?? throw new InvalidOperationException($"attachment {a.Id}: part {a.Part} has no material to match");

        var root = Own(new GameObject("ForgeSkin " + a.Id));
        _roots.Add((root, a.Id, template));
        // An icon is framed by the gun alone, as without the skin; the addition is drawn where that framing shows it.
        if (_icon) ForgeUI.GearIcons.Unframed(root);
        root.layer = anchor.gameObject.layer;
        var t = root.transform;
        t.SetParent(anchor, false);
        t.localPosition = new Vector3(a.Position[0], a.Position[1], a.Position[2]);
        t.localRotation = Quaternion.Euler(a.Rotation[0], a.Rotation[1], a.Rotation[2]);
        t.localScale = new Vector3(a.Scale[0], a.Scale[1], a.Scale[2]);
        // Local +Z away from the local player's camera: the screen's visible -Z face looks at it (ForgeCore's one facing pass).
        if (a.FaceCamera) _faceCamera.Add(ForgeVisual.CameraFacing.Follow(t, ForgeVisual.Facing.AwayFromCamera));
        // The camera: the player's body for a charm's rope.
        if (a.Charm != null && ForgeCore.NativeObjects.Gone(_camera)) _camera = PlayerManager.GetLocalPlayerAgent()?.FPSCamera?.transform;
        // A charm's model and screen hang on its rope's end: under a pendant object the rope moves.
        var body = root;
        if (a.Charm != null)
        {
            body = new GameObject("pendant") { layer = root.layer };
            body.transform.SetParent(t, false);
        }
        var glowing = new List<Material>();
        Mesh? model = null;
        if (a.Mesh != null)
        {
            var surface = lens ?? Surface(skin, a.Material ?? new AttachmentMaterial(), template, a.Hologram);
            Child(body, "mesh", model = skin.Mesh(a.Mesh), surface, 0f);
            glowing.Add(surface);
            if (paint != null && lens == null) AddLayers(skin, surface, paint.Layers, a.Id);
        }
        if (a.Screen != null)
        {
            var screen = new AmmoScreen(this, skin, a.Screen, template, body, a.Hologram);
            _screens.Add(screen);
            glowing.AddRange(screen.Surfaces);
        }
        if (a.Charm is { } charm) Charm(skin, a, charm, template, root, body.transform, model);
        if (a.Hologram is { Flicker: > 0 } holo) _animated.Add(new Flicker(root.GetComponentsInChildren<Renderer>(true).ToArray(), holo.Flicker));
        // The game's hologram shader has no emission colour for Flash to drive.
        glowing.RemoveAll(m => !m.HasProperty(EmissiveColor));
        AddMotions(a, t, glowing);
        foreach (var e in a.Effects)
        {
            ITriggered effect;
            if (e.Action == EffectAction.Show) effect = new Show(root.GetComponentsInChildren<Renderer>(true).ToArray(), e);
            else
            {
                // Flash needs an emission map to light; a surface without one glows over its whole area.
                foreach (var m in glowing)
                    if (m.GetTexture(EmissiveMap) == null) SetEmission(m, UnityEngine.Color.black, 0f);
                effect = new Flash(glowing.ToArray(), e);
            }
            _animated.Add(effect);
            On(e.Trigger, effect, 0.2f);
        }
    }

    // A charm's rope, drawn in the gear's own surface (a copy of the anchor part's material in the rope's colour). It moves
    // only on the local player's first-person gear while wielded (Update); everywhere else it hangs still.
    void Charm(Skin skin, Attachment a, Charm c, Material template, GameObject root, Transform pendant, Mesh? model)
    {
        // The pendant's centre below its origin, from its model; a screen hangs by its middle.
        float scale = Math.Abs(a.Scale[1]);
        float arm = model != null ? -model.bounds.center.y * scale : 0;
        var rope = new CharmRope(c, Math.Clamp(arm, 0.004f, 0.1f));
        var at = root.transform;
        var anchor = new double[16];
        CharmLook.Read(at.localToWorldMatrix, anchor);
        if (c.Collide)
        {
            var gear = new double[16];
            CharmLook.Read(_root.transform.localToWorldMatrix, gear);
            foreach (var (min, max) in _body ??= BodyBoxes()) rope.AddBox(anchor, gear, min, max);
        }
        var mesh = Own(new Mesh { name = "ForgeSkin charm " + a.Id });
        mesh.MarkDynamic();
        var spec = new AttachmentMaterial
        {
            Color = new[] { c.Color[0], c.Color[1], c.Color[2], 1f },
            Params = new MaterialParams { Metallic = (float)CharmRope.Metallic(c.Style), Smoothness = (float)CharmRope.Smoothness(c.Style) },
        };
        Child(root, "rope", mesh, Surface(skin, spec, template, a.Hologram), 0f);
        var look = new CharmLook(rope, at, anchor, pendant, mesh);
        // Vertices are in the root's space and move every frame: bounds that hold any pose, set once.
        float reach = (c.Length + 0.25f) * 2 / Math.Max(1e-3f, Math.Min(Math.Abs(a.Scale[0]), Math.Min(scale, Math.Abs(a.Scale[2]))));
        mesh.bounds = new Bounds(default, new Vector3(reach, reach, reach));
        bool live = _item != null && _item.m_isFirstPerson;
        if (live)
        {
            _charms.Add(look);
            _charmPass ??= ForgeCore.Frame.OnPreCull(ForgeSkinPlugin.Guid, StepCharms);
        }
        ForgeSkinPlugin.Info($"{_label}: charm {a.Id} {c.Style}, {c.Segments} segments, {rope.VertexCount} vertices, {rope.Boxes} body boxes, {(live ? "moves while wielded" : "hangs still")}");
    }

    // The gear's body for charms to stay out of: per part, the box (in the gear's frame) around its models' bounds,
    // leaving out other parts mounted under it and ForgeSkin's own objects.
    List<(double[] Min, double[] Max)> BodyBoxes()
    {
        var self = _root.transform;
        var gear = self.worldToLocalMatrix;
        var roots = new HashSet<IntPtr>();
        var parts = new List<Transform>();
        if (_holder == null) parts.Add(self);
        else
            foreach (var (_, get) in Parts)
                if (get(_holder) is { } go && go.transform is var t && roots.Add(t.Pointer)) parts.Add(t);
        var boxes = new List<(double[] Min, double[] Max)>();
        foreach (var part in parts)
        {
            Vector3 lo = new(float.MaxValue, float.MaxValue, float.MaxValue), hi = -lo;
            foreach (var r in part.GetComponentsInChildren<Renderer>(false))
            {
                if (!r.enabled || MeshOf(r) is not { } mesh) continue;
                var rt = r.transform;
                if (Owner(rt, roots) != part.Pointer) continue;
                var b = mesh.bounds;
                Vector3 bl = b.min, bh = b.max;
                var m = gear * rt.localToWorldMatrix;
                for (int i = 0; i < 8; i++)
                {
                    var p = m.MultiplyPoint3x4(new Vector3((i & 1) == 0 ? bl.x : bh.x, (i & 2) == 0 ? bl.y : bh.y, (i & 4) == 0 ? bl.z : bh.z));
                    lo = Vector3.Min(lo, p);
                    hi = Vector3.Max(hi, p);
                }
            }
            if (lo.x <= hi.x) boxes.Add((new double[] { lo.x, lo.y, lo.z }, new double[] { hi.x, hi.y, hi.z }));
        }
        return boxes;
    }

    // The part root a renderer belongs to (the nearest part root above it); zero under one of ForgeSkin's objects.
    static IntPtr Owner(Transform t, HashSet<IntPtr> roots)
    {
        for (var x = t; x != null; x = x.parent)
        {
            if (x.name.StartsWith("ForgeSkin ", StringComparison.Ordinal)) return IntPtr.Zero;
            if (roots.Contains(x.Pointer)) return x.Pointer;
        }
        return IntPtr.Zero;
    }

    // Instance ids in the log tell the game's copies from ours and show when one was destroyed.
    static string Describe(Material? m) => m is null ? "none" : m == null ? "a destroyed material" : $"{m.name}#{m.GetInstanceID()}";

    // A material of this gear drawn with a textured gear shader (texture and emission slots, not BlendHS).
    Material? TexturedTemplate()
    {
        foreach (var r in (_item != null ? _item.transform : _root.transform).GetComponentsInChildren<Renderer>(true))
            foreach (var m in r.sharedMaterials)
                if (m != null && m.shader.name != BlendHS && !m.name.StartsWith("ForgeSkin ", StringComparison.Ordinal)
                    && m.HasProperty(MainTex) && m.HasProperty(EmissiveColor)) return m;
        return null;
    }

    // The part's gear-shader surface (an enabled renderer with the gear's texture and emission slots), else its first material.
    static Material? Template(GameObject part)
    {
        Material? fallback = null;
        foreach (var r in part.GetComponentsInChildren<Renderer>(true))
        {
            var m = r.sharedMaterial;
            if (m == null) continue;
            fallback ??= m;
            if (r.enabled && m.HasProperty(MainTex) && m.HasProperty(EmissiveColor)) return m;
        }
        return fallback;
    }

    // The game draws held gear on its own layer with a first-person projection, set after the gear is built (wield,
    // backpack moves). Our objects take the same layer and the game's own SetFPSRendering.
    static bool _syncing;

    public static void LayerSet(IntPtr item)
    {
        foreach (var gear in Live)
            if (gear._itemPointer == item) gear.SyncLayers();
    }

    // What the tracked renderers under a switched object showed just before the game's call; TakeBack tells the game's copy from
    // another mod's material by it. Reused, the switch is rare.
    static readonly List<(Renderer Renderer, Il2CppReferenceArray<Material> Before)> _before = new();

    public static void FpsRenderingBefore(GameObject go)
    {
        if (_syncing || Live.Count == 0) return;
        _before.Clear();
        var t = go.transform;
        foreach (var gear in Live)
            if (gear._root != null && (gear._root.transform.IsChildOf(t) || t.IsChildOf(gear._root.transform))) gear.Snapshot(t);
    }

    void Snapshot(Transform go)
    {
        foreach (var (renderer, _, _) in _swaps)
            if (renderer != null && renderer.transform.IsChildOf(go)) _before.Add((renderer, renderer.sharedMaterials));
    }

    public static void FpsRenderingSet(GameObject go, bool enable)
    {
        if (_syncing || Live.Count == 0) return; // ForgeCore's drawing switches objects too; only gear tracked here is looked at
        _syncing = true;
        try
        {
            var t = go.transform;
            foreach (var gear in Live)
            {
                if (gear._root == null || !(gear._root.transform.IsChildOf(t) || t.IsChildOf(gear._root.transform))) continue;
                gear._fps = enable;
                gear.TakeBack(t, enable);
                // Attachments under `go` were just switched with it; the others get the game's switch here.
                foreach (var (root, _, _) in gear._roots)
                    if (root != null && !root.transform.IsChildOf(t))
                    {
                        gear.Snapshot(root.transform);
                        PlayerBackpackManager.SetFPSRendering(root, enable);
                        gear.TakeBack(root.transform, enable);
                    }
            }
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-fps-sync-failed", $"first-person rendering sync: {e.Message}", e); }
        finally { _syncing = false; _before.Clear(); }
    }

    // SetFPSRendering (GameAssembly 0x175B6F0) gives every enabled renderer under `go` a fresh copy of its slot-0
    // material (MaterialRef.MakeUnique 0x14FA420: Instantiate, "_unique_<n>", renderer.sharedMaterial = copy) and sets
    // ENABLE_FPS_RENDERING on the copies only. On a renderer we skinned or created that copy is a frozen copy of our look,
    // which no longer follows our animated layers or screen colours and which nobody destroys. Ours goes back with the
    // keyword the game just set, and so does every material of ours under `go` the game skipped (disabled renderers:
    // a Show attachment that is hidden right now).
    // Which object is the game's copy is told by reference, never by name: a slot that held ours before the game's call (FpsRenderingBefore)
    // and holds something else now was changed by that call. A slot that did not hold ours before is another mod's (it read
    // renderer.material, say) and stays untouched, as does a renderer with no snapshot; both are logged once (skin-material-yielded).
    // The copy is destroyed: in the interop assemblies the only fields holding a MaterialRef are character bodies'
    // (CharacterMaterialHandler and its MaterialGroups) and MaterialGroup's static temp, which is overwritten on its next
    // use; and the next switch copies whatever the renderer shows then, never the old copy.
    void TakeBack(Transform go, bool enable)
    {
        foreach (var (renderer, original, mine) in _swaps)
        {
            if (renderer == null || !renderer.transform.IsChildOf(go)) continue;
            var now = renderer.sharedMaterials;
            Il2CppReferenceArray<Material>? before = null;
            foreach (var (r, b) in _before) if (r == renderer) before = b;
            bool changed = false;
            for (int i = 0; i < mine.Length; i++)
            {
                if (original != null && mine[i] == original[i]) continue;
                LitMaterial.SetFirstPerson(mine[i], enable);
                if (i >= now.Length || now[i] == mine[i]) continue;
                var copy = now[i];
                if (before == null || i >= before.Length || !ReferenceEquals(before[i], mine[i]))
                {
                    ForgeSkinPlugin.Fail("skin-material-yielded", $"{_label}: {renderer.name}[{i}] holds {Describe(copy)}, which the game's call did not take from ours; it is left in place");
                    continue;
                }
                ForgeSkinPlugin.Info($"{_label}: fps rendering {enable}: {renderer.name}[{i}] was given {Describe(copy)}, ours {Describe(mine[i])} put back");
                if (copy != null) Object.Destroy(copy);
                now[i] = mine[i];
                changed = true;
            }
            if (changed) renderer.sharedMaterials = now;
        }
    }

    bool? _fps; // the last first-person switch the game made on this gear; null before the first

    void SyncLayers()
    {
        foreach (var (root, _, _) in _roots)
            if (root != null && root.transform.parent != null) Models.SetLayer(root.transform, root.transform.parent.gameObject.layer);
    }

    // Wield: re-sync layers, write the part poses again, and on the first one log what the game did to them.
    void Equipped()
    {
        SyncLayers();
        bool first = !_equipped;
        _equipped = true;
        foreach (var pose in _poses)
        {
            if (first) ForgeSkinPlugin.Info($"{_label}: pose at first wield before rewrite {pose.Describe()}");
            pose.Write();
        }
        if (first) LogAttachments();
        WearZoom();
    }

    // Where each attachment really is: after every apply and at the first wield (the pose differs while holstered).
    void LogAttachments()
    {
        var eye = !ForgeCore.NativeObjects.Gone(_camera) ? _camera : PlayerManager.GetLocalPlayerAgent()?.FPSCamera?.transform;
        foreach (var (root, id, template) in _roots)
        {
            if (root == null) continue;
            var bounds = new Bounds(root.transform.position, Vector3.zero);
            int renderers = 0;
            foreach (var r in root.GetComponentsInChildren<Renderer>(true)) { bounds.Encapsulate(r.bounds); renderers++; }
            var local = eye != null ? eye.InverseTransformPoint(root.transform.position) : Vector3.zero;
            // > 0: the screen's visible side (local -Z) faces the camera; < 0: the camera sees its culled back.
            float facing = eye != null ? Vector3.Dot(-root.transform.forward, (eye.position - root.transform.position).normalized) : 0;
            ForgeSkinPlugin.Info($"{_label}: attachment {id} at camera-local {ForgeSkinPlugin.Vec(local)}, facing camera {facing.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture)}, bounds size {ForgeSkinPlugin.Vec(bounds.size)}, " +
                $"{renderers} renderers, layer {root.layer} (anchor {root.transform.parent?.gameObject.layer}), active {root.activeInHierarchy}, " +
                $"scale {ForgeSkinPlugin.Vec(root.transform.lossyScale)}, template {template.name} / {template.shader.name}, fps {template.IsKeywordEnabled("ENABLE_FPS_RENDERING")}");
        }
    }

    void On(Trigger trigger, ITriggered handler, float lowAmmoFraction)
    {
        if (trigger == Trigger.Always) return;
        if (trigger != Trigger.LowAmmo) { _on[(int)trigger].Add(handler); return; }
        _lowAmmo.Add((handler, lowAmmoFraction));
        _below.Add(true); // a gear that starts empty (still loading) is not a low-ammo event; the next drop below is
    }

    // ---- events (main thread, from the hooks) ----

    // `enemy` is the killed enemy's EnemyDataBlock persistentID for a Kill (null when unread): that enemy's kill sounds play
    // instead of the plain ones.
    public static void Event(IntPtr item, Trigger trigger, float damage = 0, uint? enemy = null)
    {
        if (item == IntPtr.Zero) return;
        try
        {
            float time = Time.time;
            for (int i = 0; i < Live.Count; i++)
                if (Live[i]._itemPointer == item && !Live[i]._icon) Live[i].Hear(trigger, time, damage, enemy);
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-event-failed", $"event {trigger}: {e.Message}", e); }
    }

    // A teammate's gun fired on this machine (the synced gun's own fire step): only their gear hears it, never the local player's.
    public static void RemoteFire(IntPtr item) => RemoteEvent(item, Trigger.Fire);

    // A teammate went down (their health reached 0 on this machine) or got up: raised for the item they hold, else the one held last.
    // Only teammates' gear hears it (the local player's and bots' gear is no teammate gear), so the player's flags need no read.
    public static void RemoteState(PlayerAgent? agent, Trigger trigger)
    {
        try
        {
            if (agent == null) return;
            var pointer = agent.Pointer;
            var item = IntPtr.Zero;
            for (int i = 0; i < Live.Count && item == IntPtr.Zero; i++)
                if (Live[i]._ownerAgentPointer == pointer) item = Live[i].OwnerWielded();
            RemoteEvent(item != IntPtr.Zero ? item : LastHeld.GetValueOrDefault(pointer), trigger);
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-event-failed", $"teammate's {trigger}: {e.Message}", e); }
    }

    static void RemoteEvent(IntPtr item, Trigger trigger)
    {
        if (item == IntPtr.Zero) return;
        try
        {
            for (int i = 0; i < Live.Count; i++)
                if (Live[i].Remote && Live[i]._itemPointer == item) Live[i].Hear(trigger, ForgeCore.Frame.GameTime, 0, null);
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-event-failed", $"teammate's {trigger}: {e.Message}", e); }
    }

    void Hear(Trigger trigger, float time, float damage, uint? enemy)
    {
        // An item without holder gets Equip and Unequip from the wielded-item poll only.
        if (_holder == null && trigger is Trigger.Equip or Trigger.Unequip) return;
        int frame = CurrentFrame;
        if (Remote)
        {
            if (!RemoteTriggers.Contains(trigger)) return;
            if (trigger == Trigger.Fire)
            {
                if (_fireFrame == frame) return;
                _fireFrame = frame;
            }
            if (trigger == Trigger.Equip) LastHeld[_ownerAgentPointer] = _itemPointer;
        }
        // What shows (the counters on screen, the effects, the kill sound) follows the prediction; wear with kills is saved and
        // follows the host's settlement only (Settled).
        if (trigger == Trigger.Kill) Kills++;
        if (trigger is Trigger.Kill or Trigger.Hit) Damage += damage;
        if (trigger == Trigger.Fire && _gun && !Remote)
        {
            if (_shotFrame >= 0) ResolveShot(time);
            _shotFrame = frame;
        }
        if (trigger == Trigger.Equip) Equipped();
        if (trigger == Trigger.Unequip)
        {
            if (_unequipFrame == frame) return;
            _unequipFrame = frame;
            TakeOffZoom();
        }
        Raise(trigger, _on[(int)trigger], time);
        if (trigger == Trigger.Kill)
            (enemy is { } id && _killSoundOf != null && _killSoundOf.TryGetValue(id, out var of) ? of : _killSound)?.Start(time);
    }

    static void RefreshWear()
    {
        foreach (var gear in Live)
            for (int i = 0; i < gear._worn.Count; i++)
            {
                var (skin, o, look, key, shown) = gear._worn[i];
                if (!WearKeys.Contains(key)) continue;
                var stage = Wear.Stage(o.Wear!, Wear.Count(key));
                if (stage == shown) continue;
                gear._worldLooks.TryGetValue(look.Pointer, out var world);
                foreach (var (channel, path) in stage.Textures)
                {
                    var texture = skin.Texture(path, channel.IsLinear());
                    look.SetTexture(Property(channel), texture);
                    world?.SetTexture(Property(channel), texture);
                }
                gear.RebaseCodeEffects(look);
                gear._worn[i] = (skin, o, look, key, stage);
                ForgeSkinPlugin.Info($"{gear._label}: {o.Material} worn to the stage at {stage.Kills} kills");
            }
    }

    // Whether a hit's source is the local player, as the wielded-item poll last found them.
    public static bool IsLocal(Agents.Agent? source) => source != null && _local != IntPtr.Zero && source.Pointer == _local;

    // Several materials and views can share one wear counter. Capture keys before a skin change rebuilds them.
    static readonly HashSet<string> WearKeys = new(StringComparer.Ordinal);
    static IntPtr _hitBy;
    static ForgeCore.NetWorld _hitWorld;

    bool IsLocalItem(IntPtr item) => item != IntPtr.Zero && _itemPointer == item && !_icon && !Remote && _item is not null;

    // The game's frame number, read in one place: shots, hits and events of one frame are compared by it.
    static int CurrentFrame => Time.frameCount;

    // This machine sent a hit of the local player on an enemy (the game's own request, made where the shot or swing happens, on
    // the host and on a client alike): the item in hand sent it. A gun's shot counts as a hit when one is sent in its frame
    // (ResolveShot), so Accuracy and Miss read the same on every machine.
    public static void HitSent()
    {
        _hitWorld = ForgeCore.Net.World;
        _hitBy = Wielded();
        WearKeys.Clear();
        if (_hitBy == IntPtr.Zero) return;
        int frame = CurrentFrame;
        foreach (var gear in Live)
        {
            if (!gear.IsLocalItem(_hitBy)) continue;
            gear._hitFrame = frame;
            foreach (var row in gear._worn) WearKeys.Add(row.Key);
        }
    }

    static IntPtr Credited
    {
        get
        {
            if (_hitBy != IntPtr.Zero && _hitWorld == ForgeCore.Net.World) return _hitBy;
            ForgeSkinPlugin.Logger.ErrorOnce("skin-event-failed: No local item for this settlement in the current world. Skipped item counters and wear.");
            return IntPtr.Zero;
        }
    }

    // What the local player's hit request on an enemy is expected to do (ForgeCore's prediction, made in the hit's own frame on
    // host and client): a kill when it should take the enemy's last health, else a hit, credited to the item in hand. The Kill or
    // Hit event, the kill sound and the counters on screen follow it at once.
    public static void Predicted(bool kill, float damage, uint? enemy)
    {
        Shown(Wielded(), kill, damage, enemy);
    }

    static void Shown(IntPtr item, bool kill, float damage, uint? enemy)
    {
        DamageAll += damage;
        if (item != IntPtr.Zero) Event(item, kill ? Trigger.Kill : Trigger.Hit, damage, enemy);
    }

    // The prediction turned out different (the host settled another amount, a hit never landed, a kill was not predicted or
    // did not happen): the counters on screen take the difference. Only a kill or a hit that never showed raises its event now.
    public static void Corrected(float damage, int kills, bool showKill, bool showHit, uint? enemy)
    {
        var item = Credited;
        if (showKill || showHit && kills == 0) { Shown(item, showKill, damage, enemy); return; }
        // Never under zero: the counters start again with each level, and what is taken back may be of the level before.
        DamageAll = Math.Max(0f, DamageAll + damage);
        for (int i = 0; i < Live.Count; i++)
        {
            var gear = Live[i];
            if (!gear.IsLocalItem(item)) continue;
            gear.Damage = Math.Max(0f, gear.Damage + damage);
            gear.Kills = Math.Max(0, gear.Kills + kills);
        }
    }

    // The skins the local player's `item` shows now (its own; none while it is in its original look).
    public static IEnumerable<Skin> ShownOn(IntPtr item)
    {
        foreach (var gear in Live)
            if (gear.IsLocalItem(item)) return gear._shown;
        return Array.Empty<Skin>();
    }

    // A kill of the local player as the host settled it: what is saved (wear with kills) counts only these, never a prediction.
    public static void Settled(bool killed)
    {
        if (!killed) return;
        try
        {
            if (Credited == IntPtr.Zero || WearKeys.Count == 0) return;
            foreach (var key in WearKeys) Wear.Add(key);
            RefreshWear();
        }
        catch (Exception e) { ForgeSkinPlugin.Fail("skin-event-failed", $"settled kill: {e.Message}", e); }
    }

    // The local player went down or was revived: a state of theirs, raised for the item they hold, so only the skin of that
    // item hears it (another gear in the backpack does not). Going down stows the item, so the one held last stands in then.
    public static void PlayerState(Trigger trigger)
    {
        var item = Wielded();
        if (item == IntPtr.Zero) item = _lastWielded;
        if (item != IntPtr.Zero) Event(item, trigger);
    }

    // A gun's shot is decided at the end of the frame after it: the shooter's machine sends the hit requests of a hitscan shot in
    // the shot's own frame (HitSent), so one from then on is its hit (a shotgun's pellets are one shot); none is a Miss. The
    // settlement is not waited for: on a client it comes a round trip later.
    void ResolveShot(float time)
    {
        bool hit = _hitFrame >= _shotFrame;
        _shotFrame = -1;
        Shots++;
        if (hit) ShotHits++;
        else Raise(Trigger.Miss, _on[(int)Trigger.Miss], time);
    }

    // The item's attached flashlight was switched; only a change is an event.
    public static void Flashlight(IntPtr item, bool on)
    {
        for (int i = 0; i < Live.Count; i++)
        {
            var gear = Live[i];
            if (gear._itemPointer != item || gear._flashlight == on) continue;
            gear._flashlight = on;
            Event(item, on ? Trigger.FlashlightOn : Trigger.FlashlightOff);
            return;
        }
    }

    void Raise(Trigger trigger, List<ITriggered> handlers, float time)
    {
        if (!_logged[(int)trigger])
        {
            _logged[(int)trigger] = true;
            ForgeSkinPlugin.Info($"{_label}: event {trigger} -> {handlers.Count} effects");
        }
        for (int i = 0; i < handlers.Count; i++) handlers[i].Start(time);
    }

    // Catalog part ids -> the holder's spawned parts.
    public static readonly (string Id, Func<GearPartHolder, GameObject> Get)[] Parts =
    {
        ("front", h => h.FrontPart), ("front_attachment_a", h => h.FrontPartAttachmentA), ("front_attachment_b", h => h.FrontPartAttachmentB),
        ("receiver", h => h.ReceiverPart), ("receiver_attachment", h => h.ReceiverPartAttachment), ("stock", h => h.StockPart),
        ("sight", h => h.SightPart), ("mag", h => h.MagPart), ("flashlight", h => h.FlashlightPart),
        ("tool_main", h => h.ToolMainPart), ("tool_main_attachment", h => h.ToolMainPartAttachment), ("tool_grip", h => h.ToolGripPart),
        ("tool_delivery", h => h.ToolDeliveryPart), ("tool_delivery_attachment", h => h.ToolDeliveryPartAttachment),
        ("tool_payload", h => h.ToolPayloadPart), ("tool_targeting", h => h.ToolTargetingPart), ("tool_screen", h => h.ToolScreenPart),
        ("melee_head", h => h.MeleeHeadPart), ("melee_neck", h => h.MeleeNeckPart), ("melee_handle", h => h.MeleeHandlePart),
        ("melee_pommel", h => h.MeleePommelPart),
    };

    GameObject? PartObject(string id) => _holder != null ? Part(_holder, id) : id == "body" ? _root.gameObject : null;

    static GameObject? Part(GearPartHolder holder, string id)
    {
        foreach (var (partId, get) in Parts)
            if (partId == id) return get(holder);
        return null;
    }

    static Transform? Find(Transform parent, string name)
    {
        if (parent.name == name) return parent;
        for (int i = 0; i < parent.childCount; i++)
            if (Find(parent.GetChild(i), name) is { } found) return found;
        return null;
    }

    // A copy of the anchor part's material keeps the gear shader and its first-person projection.
    Material Surface(Skin skin, AttachmentMaterial spec, Material template, Hologram? hologram)
    {
        Texture? Tex(TextureChannel c) => spec.Textures.TryGetValue(c, out var p) ? skin.Texture(p, c.IsLinear()) : null;
        var color = new Color(spec.Color[0], spec.Color[1], spec.Color[2], spec.Color[3]);
        if (hologram != null)
        {
            var holo = Holograms.Surface(this, template, Tex(TextureChannel.Albedo), color, Holograms.Glow * (spec.Params.EmissiveIntensity ?? 1f) * hologram.Opacity);
            _pictureGlows.Add(holo.Pointer);
            return holo;
        }
        var m = Own(new Material(template) { name = "ForgeSkin attachment" });
        m.SetTexture(BumpMap, Tex(TextureChannel.Normal));
        m.SetTexture(MetallicGlossMap, Tex(TextureChannel.MetallicSmoothness) ?? SolidTextures.Black);
        if (spec.Unlit)
        {
            // Unlit: black albedo, the picture as emission. The icon renderer draws no emission, so in an icon (the game's and the
            // picker's pictures) the picture is its surface instead, and the icon shows the colour the player gave it.
            m.SetTexture(MainTex, _icon ? Tex(TextureChannel.Albedo) ?? Solid(color) : SolidTextures.Black);
            m.SetTexture(EmissiveMap, Tex(TextureChannel.Albedo) ?? SolidTextures.White);
            SetEmission(m, color, ForgeVisual.ColourSpace.EmissionPerUnit);
            if (!_icon) _pictureGlows.Add(m.Pointer);
            return m;
        }
        var albedo = Tex(TextureChannel.Albedo);
        if (m.HasProperty(Color)) m.SetColor(Color, color);
        // The gear shader (CustomGearShader) has no colour property: a plain model takes its colour as a one-texel albedo.
        else if (albedo == null) albedo = Solid(color);
        m.SetTexture(MainTex, albedo ?? SolidTextures.White);
        var emissive = Tex(TextureChannel.Emissive);
        m.SetTexture(EmissiveMap, emissive);
        SetEmissive(m, emissive != null);
        Params(skin, m, spec.Params);
        return m;
    }

    // One texel of `color` (sRGB, as a _Color would take it).
    Texture2D Solid(Color color)
    {
        var t = Own(new Texture2D(1, 1, TextureFormat.RGBA32, false) { name = "ForgeSkin colour" });
        t.SetPixel(0, 0, color);
        t.Apply(false, true);
        return t;
    }

    public MeshFilter Child(GameObject parent, string name, Mesh? mesh, Material material, float z)
    {
        var go = new GameObject(name) { layer = parent.layer };
        go.transform.SetParent(parent.transform, false);
        go.transform.localPosition = new Vector3(0, 0, z);
        var filter = go.AddComponent<MeshFilter>();
        filter.sharedMesh = mesh;
        var renderer = go.AddComponent<MeshRenderer>();
        renderer.sharedMaterial = material;
        renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        _swaps.Add((renderer, null, renderer.sharedMaterials));
        return filter;
    }

    // Null for the menu preview and the icon renderer's gear, which have no ammo (the icon item's AmmoType getter throws: it was never
    // set up as a weapon), and while the local player has no backpack yet (callers look again later).
    public PlayerAmmoStorage? Storage(out AmmoType type, out int clipSize)
    {
        type = default;
        clipSize = 0;
        if (_item == null || _icon || Remote) return null;
        _storage ??= PlayerBackpackManager.LocalBackpack?.AmmoStorage;
        _ammoType = _item.AmmoType;
        _clipSize = _item.ClipSize;
        type = _ammoType;
        clipSize = _clipSize;
        return _storage;
    }

    // ---- per frame: no allocation, no lookups ----

    void Update(float time)
    {
        if (_shotFrame >= 0 && CurrentFrame > _shotFrame + 1) ResolveShot(time);
        // A teammate's gear is drawn as the menu preview is: no ammo, no counts, no aim of the local player's (their backpack and
        // hands are not this machine's to read).
        // A first-person gun out of the local player's hands is put away: not drawn, and its magazine does not change until it is taken out.
        if (_item != null && !_icon && !Remote && (_screens.Count > 0 || _lowAmmo.Count > 0 || _on[(int)Trigger.Empty].Count > 0)
            && (_itemPointer == _wielded || !_firstPerson))
        {
            int clip = _item.GetCurrentClip();
            if (clip == 0 && _lastClip > 0) Raise(Trigger.Empty, _on[(int)Trigger.Empty], time);
            _lastClip = clip;
            for (int i = 0; i < _screens.Count; i++) _screens[i].Update(clip);
            for (int i = 0; i < _lowAmmo.Count; i++)
            {
                bool below = _clipSize > 0 && clip < _clipSize * _lowAmmo[i].Fraction;
                if (below && !_below[i])
                {
                    if (!_logged[(int)Trigger.LowAmmo])
                    {
                        _logged[(int)Trigger.LowAmmo] = true;
                        ForgeSkinPlugin.Info($"{_label}: event LowAmmo -> {_lowAmmo.Count} effects");
                    }
                    _lowAmmo[i].Handler.Start(time);
                }
                else if (!below && _below[i] && _lowAmmo[i].Handler is MotionCue cue) cue.Ended();
                _below[i] = below;
            }
        }
        if (_on[(int)Trigger.AmmoPickup].Count > 0 && (_storage ?? Storage(out _, out _)) is { } storage)
        {
            int reserve = storage.GetBulletsInPack(_ammoType);
            if (_lastReserve >= 0 && reserve > _lastReserve) Raise(Trigger.AmmoPickup, _on[(int)Trigger.AmmoPickup], time);
            _lastReserve = reserve;
        }
        if (_item != null && _firstPerson && _on[(int)Trigger.AimEnd].Count > 0)
        {
            if (_hands == null) _hands = _item.FPItemHolder;
            bool aiming = _hands != null && _hands.ItemAimTrigger && Native.Field(_hands, HandsWielded) == _itemPointer;
            if (_aiming && !aiming) Raise(Trigger.AimEnd, _on[(int)Trigger.AimEnd], time);
            _aiming = aiming;
        }
        PollSprint(time);
        PollScan(time);
        for (int i = 0; i < _animated.Count; i++) _animated[i].Update(time);
        UpdateMotions(time);
        UpdateCodeEffects(time);
        // Once per target and frame, however many of its layers changed frame.
        for (int i = 0; i < _targets.Count; i++)
        {
            var t = _targets[i];
            if (!t.Dirty) continue;
            t.Dirty = false;
            t.Texture.GenerateMips();
        }
    }

    // The charms of the gear in hand move once a frame just before the first camera culls (ForgeCore Frame.OnPreCull): by then this
    // frame's LateUpdates have placed the first-person gun and the camera. Read in Update they were the frame before's places stamped
    // with this frame's time, a move of one frame's length over another's, which shook the rope front and back at uneven frame times.
    // The camera is the player's body for the charms (CharmRope: they ride along with most of its move).
    static IDisposable? _charmPass;
    static int _charmFrame = -1;

    static void StepCharms(Camera _)
    {
        if (ForgeCore.Frame.Count == _charmFrame) return;
        _charmFrame = ForgeCore.Frame.Count;
        float time = ForgeCore.Frame.GameTime;
        foreach (var gear in Live)
        {
            if (gear._itemPointer != _wielded || gear._charms.Count == 0 || gear._root == null) continue;
            var eye = gear._camera != null ? gear._camera.position : default;
            for (int i = 0; i < gear._charms.Count; i++) gear._charms[i].Update(time, eye);
        }
    }
}

// One part-layout entry: absolute local values written once on the assembled gear; what they replaced is kept for revert.
sealed class PartPose
{
    readonly Transform _t;
    readonly PartTransform _p;
    readonly Vector3 _position, _scale;
    readonly Quaternion _rotation;
    readonly Renderer[] _hidden;
    readonly HashSet<IntPtr> _partRoots;
    readonly MeshFilter? _filter;
    readonly Mesh? _mesh, _vanillaMesh;

    public PartPose(Transform t, PartTransform p, HashSet<IntPtr> partRoots, Mesh? mesh)
    {
        _t = t;
        _p = p;
        _partRoots = partRoots;
        if (mesh != null)
        {
            _filter = t.GetComponent<MeshFilter>();
            if (_filter == null || _filter.sharedMesh == null)
                throw new InvalidOperationException($"{p.Part}/{p.Path}: no model of its own to replace" + (t.GetComponent<SkinnedMeshRenderer>() != null ? " (skinned meshes are not supported)" : ""));
            (_mesh, _vanillaMesh) = (mesh, _filter.sharedMesh);
        }
        _position = t.localPosition;
        _rotation = t.localRotation;
        _scale = t.localScale;
        _hidden = p.Visible == false ? t.GetComponentsInChildren<Renderer>(true).Where(r => r.enabled && !UnderOtherPart(r.transform)).ToArray() : Array.Empty<Renderer>();
        Write();
    }

    bool UnderOtherPart(Transform r)
    {
        for (var x = r; x != null && x.Pointer != _t.Pointer; x = x.parent)
            if (_partRoots.Contains(x.Pointer)) return true;
        return false;
    }

    public void Write()
    {
        if (_t == null) return;
        if (_p.Position is { } pos) _t.localPosition = new Vector3(pos[0], pos[1], pos[2]);
        if (_p.Rotation is { } rot) _t.localEulerAngles = new Vector3(rot[0], rot[1], rot[2]);
        if (_p.Scale is { } scale) _t.localScale = new Vector3(scale[0], scale[1], scale[2]);
        foreach (var r in _hidden)
            if (r != null) r.enabled = false;
        if (_filter != null) _filter.sharedMesh = _mesh;
    }

    public string Describe()
    {
        if (_t == null) return "gone";
        var animator = _t.GetComponentInParent<Animator>();
        return $"local position {ForgeSkinPlugin.Vec(_t.localPosition)} euler {ForgeSkinPlugin.Vec(_t.localEulerAngles)} scale {ForgeSkinPlugin.Vec(_t.localScale)}" +
               (animator != null ? $", under animator {animator.name}" : ", no animator");
    }

    public void Revert()
    {
        foreach (var r in _hidden)
            if (r != null) r.enabled = true;
        if (_filter != null) _filter.sharedMesh = _vanillaMesh;
        if (_t == null) return;
        _t.localPosition = _position;
        _t.localRotation = _rotation;
        _t.localScale = _scale;
    }
}
