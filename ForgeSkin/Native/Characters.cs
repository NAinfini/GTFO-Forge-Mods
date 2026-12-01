using CellMenu;
using ForgeCore;
using ForgeSkin.Format;
using ForgeVisual;
using Player;
using SNetwork;
using UnityEngine;
using Object = UnityEngine.Object;

namespace ForgeSkin.Plugin;

// Character models (PLAN §4.10): a player's person swapped for a character skin's model, which has its own humanoid skeleton and copies
// the game's body pose every frame. Everything is ForgeCore's: the model is built by ImportedModels (format 2), the pose copy with its
// fingers, the arms reaching the grip and the held and put-away items carried onto the model is Models.CopyPose over HumanRig's links,
// hair and skirts are Chains bound after the copy, and the
// original person is hidden by Persons.Hide (counted, so an exosuit hiding the same pilot does not show them again). The model hangs on
// the body through PlayerLooks.Hang (this look's own hold keeps it, a hold that is not a look, an exosuit worn over the person, hides it with
// the person until it lets go; the own-body view draws it, a copy of the body leaves it out). The local
// player wears their own pick; a teammate the character their look names (a pack installed here with the same content, else the
// original person), or, when their look names none or they have no ForgeSkin, the character this player gave their slot (Looks.SlotPick,
// this machine only; a replay stand-in keeps the shared look); a bot the character the host picked for it (Looks). The shared look (Looks, character and gear skins together) is also ForgeCore's player
// look (PlayerLooks): a replay stand-in asks for it, wears the character on its own body and its weapons' skins through Hold. A model
// that cannot be read or does not fit its skeleton leaves the original person, one line. In first person the local player sees the
// model's own arms (Arms below). The lobby's figure behind each player's loadout wears the same character, the way a stand-in does (Lobby).
// Materials the author marked toon wear ForgeCore's toon shader (ToonDress) in the lighting the player chose (ForgeSkinPlugin.Toon, this
// machine only; Off draws them lit), switched on everyone wearing a character at once.
static class Characters
{
    const string Label = "ForgeSkin character";

    // One character model on one body (a player's, or a stand-in's).
    sealed class Worn
    {
        public Skin Skin = null!;
        public GameObject Root = null!, Model = null!;
        public PoseCopy? Copy;
        public ToonDress? Toon; // the author's toon materials, when there are any
        public readonly List<ChainBinding> Chains = new();
        public PersonHide? Hide; // the body's own person
        public FirstPersonWear? Arms; // the local player's own arms in first person
        public OwnBodyCut? Cut; // the local player's model without head and arms in first person
        public string Bound = ""; // where, when and in what pose the chains were bound (Chains below)
        public bool Released;

        public void Release()
        {
            if (Released) return;
            Released = true;
            Cut?.Dispose();
            Arms?.Destroy();
            foreach (var chain in Chains) chain.Release();
            Copy?.Release();
            Toon?.Dispose();
            Hide?.Release();
            if (!NativeObjects.Gone(Root)) Object.Destroy(Root);
        }
    }

    // A look on a replay stand-in: its character (null: its own person shows) and the skins of the gear it holds.
    sealed class Dressed : ILookDress
    {
        public Worn? Person;
        public readonly Dictionary<string, Looks.Worn> Gear = new();
        public readonly List<SkinnedGear> Held = new();
        public bool Released;

        public void Hold(ItemEquippable item)
        {
            if (Released || item == null) return;
            var key = SkinnedGear.KeyOf(item);
            if (Gear.TryGetValue(key, out var worn)) { Held.Add(SkinnedGear.Dress(item, worn)); return; }
            // Never silent: a gear whose id cannot be worked out here matches no skin of the look; any other key is a gear the look has no skin for.
            if (key == SkinTarget.GearKey(0))
                ForgeSkinPlugin.Fail("skin-look-gear-unknown", $"a stand-in's {item.PublicName}: its gear range matches no gear here, so the look's skins ({string.Join(", ", Gear.Keys)}) cannot be matched to it; shown in its original look");
            else ForgeSkinPlugin.Note($"a stand-in's {item.PublicName} ({key}): the look has no skin for it ({(Gear.Count == 0 ? "none" : string.Join(", ", Gear.Keys))}); shown in its original look");
        }

        public void Release()
        {
            if (Released) return;
            Released = true;
            Person?.Release();
            foreach (var gear in Held) SkinnedGear.Undress(gear);
        }
    }

    static readonly Dictionary<IntPtr, (PlayerAgent Agent, Worn Worn)> ByAgent = new(); // by agent
    // The lobby's figures (CM_PlayerLobbyBar.m_playerModel, the person standing behind each player's loadout): by bar, with the animator worn on.
    static readonly Dictionary<IntPtr, (Animator Body, Worn Worn)> InLobby = new();
    static readonly List<Dressed> StandIns = new(); // worn through PlayerLooks.Dress
    static readonly HashSet<Skin> Broken = new(); // models that could not be worn: the original person, not tried again until a reload
    static bool _dirty = true, _waiting;
    static float _next;
    static PlayerLookProvision? _looks;

    public static void Register() => _looks = PlayerLooks.Provide(ForgeSkinPlugin.Guid, new Provider());

    // Something that decides who wears what changed (a pick, a reload, a teammate's look, a skin loaded, a player made, a lobby bar's
    // player or figure, a level state).
    public static void Dirty() => _dirty = true;

    // `player`'s shared look changed: ForgeCore's player looks tell their users.
    public static void LookChanged(SNet_Player player) => _looks?.Changed(player);

    // The local player's: told at the next Reconcile, off the per-frame path.
    public static void OwnLookChanged() => _ownChanged = _dirty = true;

    static bool _ownChanged;

    // The skins the worn models need kept loaded (a stand-in's gear keeps its own, as every gear does), and the characters the players
    // here wear while no body shows them (between the lobby and the level, a dead body): kept for as long as the player picks it or a
    // teammate's look names it, so the drop never frees a model the landing wears again.
    public static void InUse(HashSet<Skin> used)
    {
        if (Skins.Own(CharacterSkin.Target) is { } own) used.Add(own);
        Looks.Wearing(CharacterSkin.Target, used);
        var players = SNet.LobbyPlayers;
        if (players != null)
            foreach (var player in players)
                if (player != null && !player.IsLocal && !player.IsBot && Looks.CharacterOf(player) is { } theirs) used.Add(theirs);
        foreach (var (_, worn) in ByAgent.Values) used.Add(worn.Skin);
        foreach (var (_, worn) in InLobby.Values) used.Add(worn.Skin);
        StandIns.RemoveAll(d => d.Released || d.Person == null || NativeObjects.Gone(d.Person.Model));
        foreach (var dressed in StandIns) used.Add(dressed.Person!.Skin);
    }

    // Main thread, every frame: twice a second, looks again when something changed or a worn model was lost (a level ended, the agent
    // or the model is gone, a skin freed).
    public static void Tick(float now)
    {
        if (now < _next) return;
        _next = now + 0.5f;
        if (!_dirty && !_waiting && !Lost()) return;
        _dirty = false;
        Reconcile(now);
    }

    static bool Lost()
    {
        foreach (var (_, worn) in ByAgent.Values)
            if (Loss(worn) != null) return true;
        // A figure the lobby rebuilt; one it has not built yet is looked at when it is (LobbyBarHook).
        foreach (var (body, worn) in InLobby.Values)
            if (NativeObjects.Gone(worn.Model) || NativeObjects.Gone(body) || worn.Hide is { Active: false }) return true;
        return false;
    }

    const string ArmsLost = "its first-person arms are gone";

    // What a player's worn character lost (null: nothing; ArmsLost: only the local player's first-person arms).
    static string? Loss(Worn worn) =>
        NativeObjects.Gone(worn.Model) ? "its model is gone"
        : worn.Hide is not { Active: true } ? "the person's hold ended"
        : worn.Arms is { Alive: false } ? ArmsLost
        : null;

    static readonly List<(IntPtr Bar, Animator Body, SNet_Player Player)> FiguresNow = new();

    // The lobby's figures: each lobby bar with a player whose figure is spawned, and the figure's animator, whether or not the figure is
    // drawn now. The game keeps a figure while its page is closed (the generation, the level, the bars' intro) and shows it again when
    // the page opens (the in-level menu): so a figure is dressed while it lives, drawn or not, and shows its character whenever the page
    // shows it. A bar's player and figure are set by the game's CM_PlayerLobbyBar.UpdatePlayer (LobbyBarHook: Dirty after it), in any
    // game state, so a bar without either yet is looked at again when it gets them, whichever came first, the look or the figure.
    // Null with no loadout page: what is worn stays (Lost takes off what the game destroyed).
    static List<(IntPtr Bar, Animator Body, SNet_Player Player)>? Figures()
    {
        FiguresNow.Clear();
        var page = CM_PageLoadout.Current;
        var bars = page == null || page.WasCollected ? null : page.m_playerLobbyBars;
        if (bars == null) return null;
        for (var i = 0; i < bars.Length; i++)
        {
            var bar = bars[i];
            if (bar == null || bar.WasCollected || bar.m_player is not { } player) continue;
            var figure = bar.m_playerModelSpawned ? bar.m_playerModel : null;
            if (figure == null || figure.WasCollected || Body(figure) is not { } body) continue;
            FiguresNow.Add((bar.Pointer, body, player));
        }
        return FiguresNow;
    }

    // A figure's body: its first animator switched on within the figure (the figure itself may be hidden with its page), not a spare's.
    static Animator? Body(GameObject figure)
    {
        foreach (var animator in figure.GetComponentsInChildren<Animator>(true))
            if (animator != null && On(animator.transform, figure.transform)) return animator;
        return null;
    }

    // Whether `node` is switched on below `root`: it and every object up to `root` active themselves, whether or not `root` is drawn now.
    static bool On(Transform node, Transform root)
    {
        for (var at = node; at != null; at = at.parent)
        {
            if (!at.gameObject.activeSelf) return false;
            if (at.Pointer == root.Pointer) return true;
        }
        return true;
    }

    // The lobby figures put right: each wears the character its player wears (the local pick, a teammate's look), else its own person.
    static void Lobby(float now)
    {
        if (Figures() is not { } figures) return;
        var seen = new HashSet<IntPtr>();
        foreach (var (bar, body, player) in figures)
        {
            seen.Add(bar);
            var want = Wanted(player);
            if (InLobby.TryGetValue(bar, out var had))
            {
                var loss = had.Worn.Skin != want ? "another character is worn now"
                    : had.Body.Pointer != body.Pointer ? "the lobby built the figure again"
                    : NativeObjects.Gone(had.Worn.Model) ? "its model is gone"
                    : had.Worn.Hide is { Active: false } ? "the person's hold ended"
                    : null;
                if (loss == null) continue;
                ForgeSkinPlugin.Info($"character {had.Worn.Skin.Doc.Id} in the lobby by {player.NickName} taken off: {loss}");
                had.Worn.Release();
                InLobby.Remove(bar);
            }
            if (want == null) continue;
            if (!Skins.Ready(new List<Skin> { want }, now)) { _waiting = true; continue; }
            if (Wear(want, body, null, "in the lobby") is not { } worn) { Broken.Add(want); continue; }
            InLobby[bar] = (body, worn);
        }
        foreach (var gone in InLobby.Keys.Where(k => !seen.Contains(k)).ToList())
        {
            ForgeSkinPlugin.Info($"character {InLobby[gone].Worn.Skin.Doc.Id} in the lobby taken off: its bar has no player or figure now");
            InLobby[gone].Worn.Release();
            InLobby.Remove(gone);
        }
    }

    // Who wears what, put right: runs once per change, not per frame.
    static void Reconcile(float now)
    {
        _waiting = false;
        if (_ownChanged && SNet.LocalPlayer is { } local)
        {
            _ownChanged = false;
            LookChanged(local);
        }
        var seen = new HashSet<IntPtr>();
        for (int i = 0; ForgeCore.Players.Readable && i < ForgeCore.Players.Count; i++)
        {
            var agent = ForgeCore.Players.At(i);
            if (agent == null) continue;
            seen.Add(agent.Pointer);
            // An agent made before its player is set (a player joining): looked at again until it has one.
            var owner = agent.Owner;
            if (owner == null) _waiting = true;
            var want = owner != null ? Wanted(owner) : null;
            if (ByAgent.TryGetValue(agent.Pointer, out var had))
            {
                var loss = had.Worn.Skin == want ? Loss(had.Worn) : "another character is worn now";
                if (loss == null) continue;
                // Only the first-person arms went (the game built that body again): those alone are worn anew, the model stays.
                if (loss == ArmsLost)
                {
                    had.Worn.Arms!.Destroy();
                    had.Worn.Arms = Arms(had.Worn.Skin, agent, Label + " " + had.Worn.Skin.Doc.Id);
                    ForgeSkinPlugin.Info($"character {had.Worn.Skin.Doc.Id} by {agent.Owner?.NickName}: {loss}, worn on the new ones");
                    continue;
                }
                ForgeSkinPlugin.Info($"character {had.Worn.Skin.Doc.Id} by {agent.Owner?.NickName} taken off: {loss}");
                had.Worn.Release();
                ByAgent.Remove(agent.Pointer);
            }
            if (want == null) continue;
            if (!Skins.Ready(new List<Skin> { want }, now) || agent.AnimatorBody == null) { _waiting = true; continue; }
            if (Wear(want, agent.AnimatorBody, agent, $"by {agent.Owner?.NickName}") is not { } worn) { Broken.Add(want); continue; }
            ByAgent[agent.Pointer] = (agent, worn);
        }
        foreach (var gone in ByAgent.Keys.Where(k => !seen.Contains(k)).ToList())
        {
            ByAgent[gone].Worn.Release();
            ByAgent.Remove(gone);
        }
        Lobby(now);
    }

    // The character skin `player` wears: their own pick, a teammate's look (else what this player gave their slot), a bot's the one the
    // host picked (null: the original person).
    static Skin? Wanted(SNet_Player player)
    {
        // A bot is asked first: on the host's machine its player is a local one.
        var skin = player.IsBot ? Looks.WornBy(Looks.Key(player), CharacterSkin.Target)?.Skin
            : player.IsLocal ? (_bare ? null : Skins.Own(CharacterSkin.Target))
            : Looks.CharacterOf(player);
        return skin == null || skin.Retired || Broken.Contains(skin) ? null : skin;
    }

    // `skin`'s model on `body`, following its pose, the body's own person hidden (a player's through Persons, a stand-in's or a lobby
    // figure's meshes directly). Null, with one line, when it does not fit: nothing is left half done. `where` is for the log line.
    static Worn? Wear(Skin skin, Animator body, PlayerAgent? agent, string where)
    {
        var character = skin.Doc.Character!;
        // A character's colour motions (PLAN §4.17) have no per-frame path yet: said once, the character keeps its colours.
        if (skin.Doc.Motions is { Count: > 0 })
            ForgeSkinPlugin.Fail("skin-motion-colour-skipped", $"skin {skin.Doc.Id}: a character skin's colour motions are not played yet; it keeps its colours");
        var worn = new Worn { Skin = skin, Root = new GameObject(Label + " " + skin.Doc.Id) };
        try
        {
            var root = worn.Root.transform;
            PlayerLooks.Hang(worn.Root, body);
            // The model stands as tall as the body (feet to head, both measured on their bones at rest), times the author's height.
            var size = Fit(skin, body);
            root.localScale = Vector3.one * (size / body.transform.lossyScale.x);
            worn.Model = skin.Character!.Spawn(root, Label);
            var renderer = worn.Model.GetComponent<SkinnedMeshRenderer>();
            // Drawn as the body it replaces is (the local player's third-person body only casts the shadow): a mesh switched on within the
            // body (a lobby figure may be hidden with its page), not one of the inactive spares the lobby's figure keeps for the other
            // characters (on a layer its camera does not draw), nor the person's ghost copies (they cast no shadow), nor a look's model (the
            // one being taken off is destroyed only at the frame's end).
            var model = body.GetComponentInParent<PlayerSyncModelData>();
            var ghosts = model != null ? model.m_ghostRenderers : null;
            bool Ghost(Renderer r)
            {
                if (ghosts != null) foreach (var g in ghosts) if (g != null && g.Pointer == r.Pointer) return true;
                return false;
            }
            var original = body.GetComponentsInChildren<SkinnedMeshRenderer>(true).FirstOrDefault(r => On(r.transform, body.transform) && !r.transform.IsChildOf(root) && !PlayerLooks.Worn(r.transform) && !Ghost(r));
            if (original != null)
            {
                worn.Model.layer = original.gameObject.layer;
                renderer.shadowCastingMode = original.shadowCastingMode;
            }
            else ForgeSkinPlugin.Note($"character {skin.Doc.Id} {where}: the body shows none of its own meshes to take the drawing layer and shadow from; the model keeps layer {worn.Model.layer} and casts its shadow");
            var label = Label + " " + skin.Doc.Id;
            var target = Models.ReadPoseTarget(worn.Model.transform, renderer, skin.Links!, label) ?? throw new InvalidOperationException("the model's skeleton does not take the pose (ForgeCore logged why)");
            var bones = new Dictionary<string, Transform>(StringComparer.Ordinal);
            foreach (var bone in renderer.bones) if (bone != null) bones.TryAdd(bone.name, bone);
            // Bound at rest, before the first pose copy: each chain's shape is the model's own.
            // The chains step in the world at the model's world size (ChainSpec.Scale: a lobby figure stands in the menu's units): their
            // radii, gravity and limits, given in the model's metres, grow with it; the capsules are set in the world here.
            worn.Bound = $"bound {where} at {Time.time:0.0} s in {GameStateManager.CurrentStateName}, the body tilted {Vector3.Angle(body.transform.up, Vector3.up):0} deg from upright, playing {Playing(body)}";
            var capsules = new List<ChainCapsule>();
            foreach (var k in character.Springs.Capsules)
                if (target.Bone(Array.IndexOf(ClipRig.Names, k.Joint)) is { } on)
                    capsules.Add(new ChainCapsule(on, new Vector3(k.A[0], k.A[1], k.A[2]), new Vector3(k.B[0], k.B[1], k.B[2]), k.Radius * size));
            foreach (var chain in character.Springs.Chains)
            {
                var spec = chain.Spec();
                spec.Scale = size;
                worn.Chains.Add(Chains.Bind(bones[chain.Anchor], chain.Strands.Select(s => s.Select(n => bones[n]).ToArray()).ToList(), spec, capsules,
                    chain.LinkSide, chain.Loop, agent != null ? agent.transform : body.transform, renderer, chain.Limit));
            }
            worn.Copy = Models.CopyPose(body, target, HumanRig.ArmReach, label) ?? throw new InvalidOperationException("the body's pose cannot be copied (ForgeCore logged why)");
            worn.Copy.Follow();
            // The hung model is not the person: Persons.Hide leaves it drawn, and what the person holds; a recording takes this look from PlayerLooks (Look).
            var hide = new PersonHideOptions { Held = false, Look = true };
            worn.Hide = agent != null ? Persons.Hide(agent, Label, hide) : Persons.Hide(body, Label, hide);
            renderer.enabled = true; // whatever the game's own switch did to the person's renderers
            if (character.Materials.Exists(m => m.Shader == CharacterMaterial.Toon))
            {
                // The renderer's slots are the descriptor's submeshes; each draws its material's CharacterMaterial.
                var submeshes = skin.Character!.Descriptor.Submeshes;
                var toon = new bool[submeshes.Count];
                var values = new IReadOnlyDictionary<string, float[]>?[submeshes.Count];
                for (int i = 0; i < toon.Length; i++)
                    if (submeshes[i].Material < character.Materials.Count && character.Materials[submeshes[i].Material] is { Shader: CharacterMaterial.Toon } m)
                        (toon[i], values[i]) = (true, m.Params);
                worn.Toon = ToonDress.Wear(renderer, toon, values);
                ShowToon(worn, label);
            }
            if (agent != null && agent.Owner is { IsLocal: true })
            {
                worn.Arms = Arms(skin, agent, label);
                // As the game draws its own body in first person: no head (its hair with it) and no arms but the first-person ones.
                var leftOut = new[] { "head", "leftUpperArm", "rightUpperArm" }.Select(j => target.Bone(Array.IndexOf(ClipRig.Names, j))).OfType<Transform>().ToList();
                worn.Cut = Models.LeaveOutInFirstPerson(renderer, leftOut);
            }
            // The local player's eye against the model's head (both above the feet): an eye well below the head sits inside the model's chest.
            var eye = agent != null && agent.Owner is { IsLocal: true } ? $", eye {agent.EyePosition.y - agent.Position.y:0.00} m against the model's head {CharacterRig.Stature(character, skin.Character!.Descriptor) * size:0.00} m above the feet" : "";
            ForgeSkinPlugin.Info($"character {skin.Doc.Id} worn {where}:{target.Links.Count} links, {worn.Chains.Count} spring chains, scale {worn.Copy.Scale:0.###} (height {character.Height:0.###}), layer {worn.Model.layer} from {(original != null ? original.name : "none")}{(worn.Arms != null ? ", own first-person arms" : "")}{eye}");
            return worn;
        }
        catch (Exception e)
        {
            worn.Release();
            ForgeSkinPlugin.Fail("skin-character-failed", $"character {skin.Doc.Id}: {e.Message}; the original person shows");
            return null;
        }
    }

    // World units per model metre for `skin` on `body`: the body's height at rest (its humanoid head over its feet, from its bind
    // poses: the game's own player model, whatever its scale) over the model's (CharacterRig.Stature), times the author's Height. A body
    // or model whose height cannot be read keeps the model at its own size (the body's own scale taken off), times Height, one line.
    static float Fit(Skin skin, Animator body)
    {
        var height = skin.Doc.Character!.Height;
        var model = CharacterRig.Stature(skin.Doc.Character, skin.Character!.Descriptor);
        var rest = SkinRebind.BindRest(body.transform);
        float? Y(HumanBodyBones bone) => body.GetBoneTransform(bone) is { } t && rest.TryGetValue(t.Pointer, out var m) ? m.m13 : null;
        if (model > 0 && Y(HumanBodyBones.Head) is { } head && Y(HumanBodyBones.LeftFoot) is { } left && Y(HumanBodyBones.RightFoot) is { } right && head - (left + right) / 2 > 0)
            return (head - (left + right) / 2) * body.transform.lossyScale.y / model * height;
        ForgeSkinPlugin.Fail("skin-character-part-skipped", $"character {skin.Doc.Id}: the {(model > 0 ? "body's" : "model's")} height cannot be measured (the head must be mapped and rest above the feet, or above the model's floor without feet), so the model is not fitted to the body's height; it shows at its own size");
        var own = body.transform.lossyScale.x / Math.Max(1e-4f, body.transform.localScale.x);
        return own * height;
    }

    // The local player's own arms in first person: a second instance of the model cut to its arms, worn on the game's first-person arms
    // (ForgeCore Models.WearFirstPerson), the game's arms hidden. Its hands and fingers are the game's, so they hold whatever is held at
    // any proportions; the materials in `hide` are left out. Null (ForgeCore logged why): the game's own arms stay.
    static FirstPersonWear? Arms(Skin skin, PlayerAgent agent, string label)
    {
        var character = skin.Doc.Character!;
        var model = skin.Character!;
        if (character.Arms?.Model != null) ForgeSkinPlugin.Warn($"{skin.Doc.Id}: a separate first-person arms model is not read yet; the model's own arms are worn");
        var bones = CharacterRig.Arms(character, model.Descriptor);
        if (bones.Length == 0)
        {
            ForgeSkinPlugin.Fail("skin-character-part-skipped", $"character {skin.Doc.Id} has no bone for one or both upper arms, which line its arms up with the game's first-person arms: the game's own arms show in first person");
            return null;
        }
        var leaveOut = new List<int>();
        for (int i = 0; i < model.Descriptor.Submeshes.Count; i++)
            if (character.Hide?.Contains(model.Descriptor.Submeshes[i].Material) == true) leaveOut.Add(i);
        var arms = Models.WearFirstPerson(agent, model.Spawn(null, label + " arms"), new FirstPersonWearOptions
        {
            Bones = bones,
            Hide = BodyParts.Arms,
            Descendants = true,
            LeaveOut = leaveOut,
            Label = label + " arms",
        });
        arms?.Activate();
        return arms;
    }

    // What the body's animator plays on its first layer, for the chains' dump.
    static string Playing(Animator body)
    {
        try
        {
            var clips = body.GetCurrentAnimatorClipInfo(0);
            if (clips == null || clips.Length == 0) return "no clip";
            var names = new List<string>();
            foreach (var clip in clips) if (clip.clip != null) names.Add($"{clip.clip.name} ({clip.weight:0.00})");
            return names.Count == 0 ? "no clip" : string.Join(", ", names);
        }
        catch (Exception e) { return "unknown (" + e.Message + ")"; }
    }

    /// <summary>Every worn character's spring chains, one line each, to the log and returned, read on demand (never per frame): where and in
    /// what pose they were bound, then ForgeCore's ChainBinding.Describe
    /// (<c>drive_cli.py call static:ForgeSkin.Plugin.Characters SpringChains</c>).</summary>
    internal static string SpringChains()
    {
        var lines = new List<string>();
        void Add(string who, Worn worn)
        {
            if (worn.Released) return;
            var chains = worn.Skin.Doc.Character!.Springs.Chains;
            lines.Add($"character {worn.Skin.Doc.Id} {who}: {worn.Bound}");
            for (int i = 0; i < worn.Chains.Count; i++)
                lines.Add($"  chain {(i < chains.Count ? chains[i].Id : i.ToString())}: {worn.Chains[i].Describe()}");
        }
        foreach (var (agent, worn) in ByAgent.Values) Add(agent != null && agent.Owner != null ? "on " + agent.Owner.NickName : "on a player", worn);
        foreach (var (_, worn) in InLobby.Values) Add("in the lobby", worn);
        foreach (var dressed in StandIns) if (!dressed.Released && dressed.Person is { } person) Add("on a stand-in", person);
        var text = lines.Count == 0 ? "no character wears spring chains" : string.Join("\n", lines);
        ForgeSkinPlugin.Info("chains:\n" + text);
        return text;
    }

    // The player changed the toon setting: everyone wearing a character is drawn the new way at once.
    public static void ToonChanged()
    {
        foreach (var (_, worn) in ByAgent.Values) ShowToon(worn, Label + " " + worn.Skin.Doc.Id);
        foreach (var (_, worn) in InLobby.Values) ShowToon(worn, Label + " " + worn.Skin.Doc.Id + " in the lobby");
        foreach (var dressed in StandIns) if (!dressed.Released && dressed.Person is { } person) ShowToon(person, Label + " " + person.Skin.Doc.Id + " on a stand-in");
    }

    /// <summary>For in-game screenshots: the local player shows the original person (<c>on</c> true) or their own pick again, for this
    /// session only; the pick itself is not changed or saved (<c>drive_cli.py call static:ForgeSkin.Plugin.Characters Bare true</c>).</summary>
    internal static string Bare(bool on)
    {
        _bare = on;
        OwnLookChanged();
        return on ? "local player: original person (session only)" : "local player: own pick " + (Skins.Own(CharacterSkin.Target)?.Doc.Id ?? "none");
    }
    static bool _bare;

    /// <summary>The toon setting by name (forward, deferred, off), written as the picker's choice writes it: for
    /// <c>drive_cli.py call static:ForgeSkin.Plugin.Characters Toon deferred</c>.</summary>
    internal static string Toon(string mode)
    {
        if (!Enum.TryParse<ToonMode>(mode, true, out var value)) return "toon: forward, deferred or off";
        ForgeSkinPlugin.Toon.Value = value;
        return "toon " + value;
    }

    static void ShowToon(Worn worn, string label)
    {
        if (worn.Released || worn.Toon is not { } toon) return;
        ToonLighting? lighting = ForgeSkinPlugin.Toon.Value switch { ToonMode.Forward => ToonLighting.Forward, ToonMode.Deferred => ToonLighting.Deferred, _ => null };
        if (!toon.Set(lighting)) ForgeSkinPlugin.Fail("skin-character-failed", $"{label}: ForgeCore's toon shader is not loaded; its toon materials draw lit");
        else if (toon.Unknown.Count > 0) ForgeSkinPlugin.Warn($"{label}: toon parameters the shader does not have: {string.Join(", ", toon.Unknown)}");
    }

    // ForgeCore's player looks: what a player looks like is their shared look (Looks: character and gear skins), and that look on another
    // body is resolved against the packs installed here as a teammate's is. A look whose skins are still being read or loaded is not worn
    // yet (null: the caller asks again; the load has started); once it can be, the dress holds what fits (possibly nothing: the body stays
    // the game's), so a dress is never half of a look that would have fitted a moment later.
    sealed class Provider : IPlayerLookProvider
    {
        public byte[]? Describe(SNet_Player player) => Looks.Describe(player);

        public ILookDress? Dress(byte[] description, Animator body)
        {
            if (Look.Decode(description) is not { } look || Pending(look)) return null;
            var dressed = new Dressed();
            Looks.Resolve(look, "a stand-in", dressed.Gear, new());
            if (dressed.Gear.Remove(CharacterSkin.Target, out var person) && person.Skin is var skin && skin.Doc.Character != null && !Broken.Contains(skin) && skin.Character != null)
                dressed.Person = Wear(skin, body, null, "on a stand-in");
            if (dressed.Person != null) StandIns.Add(dressed);
            return dressed;
        }

        // A skin of the look installed here whose content is still being read (Looks.Resolve leaves it out until then), or the look's
        // character not loaded yet (asking starts its load).
        static bool Pending(Look look)
        {
            foreach (var gear in look.Gear)
                if (Skins.ByNumber.GetValueOrDefault(gear.Skin) is { } skin && skin.ContentHash() == null) return true;
            if (look.Character is not { } person || Skins.ByNumber.GetValueOrDefault(person.Skin) is not { } character) return false;
            if (character.ContentHash() == null) return true;
            return character.Doc.Character != null && !Broken.Contains(character) && !Skins.Ready(new List<Skin> { character }, Frame.UnscaledTime);
        }
    }
}
