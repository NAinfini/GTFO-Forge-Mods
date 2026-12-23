using ForgeSkin.Format;
using ForgeVisual;
using Player;
using UnityEngine;
using UnityEngine.Rendering;

namespace ForgeSkin.Plugin;

// A game event reaching a motion table (Core MotionTable): raised through SkinnedGear.On like every other effect.
sealed class MotionCue : ITriggered
{
    readonly MotionTable _table;
    readonly Trigger _trigger;
    public readonly float Fraction;

    public MotionCue(MotionTable table, Trigger trigger, float fraction) { _table = table; _trigger = trigger; Fraction = fraction; }

    public void Start(float time) => _table.Hear(_trigger, time, Fraction);
    public void Update(float time) { }
    public void Ended() => _table.LowAmmoEnded(Fraction);
}

// An attachment's motions (built-in, keyframes, model clips): root and optional child model nodes posed each frame from
// rest poses and the table's output; rest poses return once nothing plays.
sealed class AttachmentMotion : ITriggered
{
    readonly MotionTable _table;
    readonly Transform _root;
    readonly Vector3 _position, _scale;
    readonly Quaternion _rotation;
    readonly Transform[]? _nodes;
    readonly Vector3[]? _nodePos, _nodeScale;
    readonly Quaternion[]? _nodeRot;
    readonly bool[]? _nodeMoved;
    bool _moved;

    public AttachmentMotion(MotionTable table, Transform root, Transform[]? nodes = null)
    {
        _table = table;
        _root = root;
        _position = root.localPosition;
        _rotation = root.localRotation;
        _scale = root.localScale;
        if (nodes is { Length: > 0 })
        {
            _nodes = nodes;
            _nodePos = new Vector3[nodes.Length];
            _nodeRot = new Quaternion[nodes.Length];
            _nodeScale = new Vector3[nodes.Length];
            _nodeMoved = new bool[nodes.Length];
            for (int i = 0; i < nodes.Length; i++)
            {
                _nodePos[i] = nodes[i].localPosition;
                _nodeRot[i] = nodes[i].localRotation;
                _nodeScale[i] = nodes[i].localScale;
            }
        }
    }

    public void Start(float time) { }

    public void Update(float time)
    {
        _table.Update(time);
        if (!_table.Active)
        {
            if (!_moved) return;
            _moved = false;
            _root.localPosition = _position;
            _root.localRotation = _rotation;
            _root.localScale = _scale;
            if (_nodes != null)
                for (int i = 0; i < _nodes.Length; i++)
                    if (_nodeMoved![i])
                    {
                        _nodeMoved[i] = false;
                        _nodes[i].localPosition = _nodePos![i];
                        _nodes[i].localRotation = _nodeRot![i];
                        _nodes[i].localScale = _nodeScale![i];
                    }
            return;
        }
        _moved = true;
        var o = _table.Offset;
        var q = _table.Turn;
        var s = _table.Scale;
        _root.localPosition = _position + _rotation * new Vector3(o[0], o[1], o[2]);
        _root.localRotation = _rotation * new Quaternion(q[0], q[1], q[2], q[3]);
        _root.localScale = new Vector3(_scale.x * s[0], _scale.y * s[1], _scale.z * s[2]);

        if (_nodes != null)
        {
            int count = Math.Min(_nodes.Length, _table.NodeCount);
            for (int i = 0; i < count; i++)
            {
                if (_table.NodeActive[i])
                {
                    _nodeMoved![i] = true;
                    int n3 = i * 3, n4 = i * 4;
                    var no = _table.NodeOffsets;
                    var nq = _table.NodeTurns;
                    var ns = _table.NodeScales;
                    _nodes[i].localPosition = _nodePos![i] + new Vector3(no[n3], no[n3 + 1], no[n3 + 2]);
                    _nodes[i].localRotation = _nodeRot![i] * new Quaternion(nq[n4], nq[n4 + 1], nq[n4 + 2], nq[n4 + 3]);
                    _nodes[i].localScale = new Vector3(_nodeScale![i].x * ns[n3], _nodeScale[i].y * ns[n3 + 1], _nodeScale[i].z * ns[n3 + 2]);
                }
                else if (_nodeMoved![i])
                {
                    _nodeMoved[i] = false;
                    _nodes[i].localPosition = _nodePos![i];
                    _nodes[i].localRotation = _nodeRot![i];
                    _nodes[i].localScale = _nodeScale![i];
                }
            }
        }
    }
}

// Solid colour overlay painted onto a material's Albedo FxCanvas for Tint colour motions, using ForgeCore's built-in `pulse`
// program with floor = 1 so the entire UV island receives a uniform colour without touching ForgeCore shaders.
sealed class TintOverlayLayer : IFxLayer
{
    public ProceduralLook Look { get; }
    public string Label { get; }
    public readonly Color Base;
    bool _active;
    Color _last;

    public TintOverlayLayer(ProceduralProgram pulse, string label, Color baseColor)
    {
        Label = label;
        Base = baseColor;
        Look = new ProceduralLook(pulse);
        // pulse params: 0 rate, 1 sharpness, 2 floor (1 -> constant c1), 3 rings (0 -> whole surface).
        Look.Set(2, 1f);
        Look.Set(3, 0f);
        Look.SetColour(0, Color.clear);
        Look.SetColour(1, Color.clear);
    }

    public bool On(float time) => _active;
    public float Clock(float time) => 0f;

    public void Set(float r, float g, float b, float alpha)
    {
        bool on = alpha > 1e-4f;
        _active = on;
        if (!on) return;
        var next = new Color(Math.Clamp(r, 0f, 1f), Math.Clamp(g, 0f, 1f), Math.Clamp(b, 0f, 1f), Math.Clamp(alpha, 0f, 1f));
        if (next == _last) return;
        _last = next;
        Look.SetColour(0, next);
        Look.SetColour(1, next);
    }

    public void Clear() => _active = false;
}

// Per-layer colour tinting for GTFO/BlendHS materials, which colour by vertex layers (_L0P1.._L15P2, alpha = smoothness)
// and sample no _MainTex albedo texture (so FxCanvas cannot paint onto them).
sealed class BlendHsTint
{
    static readonly (string Name, int Id)[] LayerProps = Enumerable.Range(0, 16)
        .SelectMany(i => new[] { $"_L{i}P1", $"_L{i}P2" })
        .Select(n => (n, Shader.PropertyToID(n)))
        .ToArray();

    readonly Material _material;
    readonly int[] _props;
    readonly Color[] _rest;
    readonly bool[] _linear;

    BlendHsTint(Material material, int[] props, Color[] rest, bool[] linear) =>
        (_material, _props, _rest, _linear) = (material, props, rest, linear);

    public static BlendHsTint? TryCreate(Material m)
    {
        if (m.shader == null || m.shader.name != SkinnedGear.BlendHS) return null;
        var shader = m.shader;
        var props = new List<int>();
        var rest = new List<Color>();
        var linear = new List<bool>();
        foreach (var (name, id) in LayerProps)
        {
            if (!m.HasProperty(id)) continue;
            int idx = shader.FindPropertyIndex(name);
            bool isLinear = (idx >= 0 && shader.GetPropertyType(idx) == ShaderPropertyType.Vector) || Glow.IsHdr(m, name);
            props.Add(id);
            rest.Add(m.GetColor(id));
            linear.Add(isLinear);
        }
        return props.Count > 0 ? new BlendHsTint(m, props.ToArray(), rest.ToArray(), linear.ToArray()) : null;
    }

    public void Apply(MotionTable table, float alpha)
    {
        if (alpha <= 1e-4f) { Clear(); return; }
        for (int i = 0; i < _props.Length; i++)
        {
            var b = _rest[i];
            float br = _linear[i] ? ColourSpace.ToSrgb(b.r) : b.r;
            float bg = _linear[i] ? ColourSpace.ToSrgb(b.g) : b.g;
            float bb = _linear[i] ? ColourSpace.ToSrgb(b.b) : b.b;
            table.ApplyColour(br, bg, bb, out float r, out float g, out float bl);
            float cr = Math.Clamp(r, 0f, 1f), cg = Math.Clamp(g, 0f, 1f), cb = Math.Clamp(bl, 0f, 1f);
            float nr = br + (cr - br) * alpha, ng = bg + (cg - bg) * alpha, nb = bb + (cb - bb) * alpha;
            _material.SetColor(_props[i], _linear[i]
                ? new Color(ColourSpace.ToLinear(nr), ColourSpace.ToLinear(ng), ColourSpace.ToLinear(nb), b.a)
                : new Color(nr, ng, nb, b.a));
        }
    }

    public void Clear()
    {
        for (int i = 0; i < _props.Length; i++) _material.SetColor(_props[i], _rest[i]);
    }
}

// A colour table on glows (_EmissiveColor through ForgeCore Glow.SetColour) and/or albedo tint overlays (TintOverlayLayer on
// FxCanvas and BlendHsTint on GTFO/BlendHS): evaluates MotionTable once per frame with zero allocations.
sealed class ColourMotion : ITriggered
{
    readonly MotionTable _table;
    readonly Material[] _materials;
    readonly bool[] _hdr, _glowed;
    readonly Color[] _rest, _base;
    readonly TintOverlayLayer[] _tints;
    readonly BlendHsTint[] _blendHs;
    bool _shown;

    public ColourMotion(MotionTable table, Material[] materials, TintOverlayLayer[] tints, BlendHsTint[] blendHs)
    {
        _table = table;
        _materials = materials;
        _tints = tints;
        _blendHs = blendHs;
        int n = materials.Length;
        _hdr = new bool[n];
        _glowed = new bool[n];
        _rest = new Color[n];
        _base = new Color[n];
        for (int i = 0; i < n; i++)
        {
            var m = materials[i];
            _hdr[i] = Glow.IsHdr(m, Glow.EmissiveColorName);
            _glowed[i] = m.IsKeywordEnabled(SkinnedGear.EmissiveKeyword);
            _rest[i] = m.GetColor(SkinnedGear.EmissiveColor);
            _base[i] = _glowed[i] ? new Color(Srgb(_rest[i].r, _hdr[i]), Srgb(_rest[i].g, _hdr[i]), Srgb(_rest[i].b, _hdr[i])) : Color.black;
        }
    }

    static float Srgb(float value, bool hdr) => hdr
        ? ColourSpace.ToSrgb(value / ColourSpace.EmissionPerUnit)
        : ColourSpace.ToSrgb(ColourSpace.ToLinear(value) / ColourSpace.ToLinear(ColourSpace.EmissionPerUnit));

    public void Start(float time) { }

    public void Update(float time)
    {
        _table.Update(time);
        if (!_table.Active)
        {
            if (!_shown) return;
            _shown = false;
            for (int i = 0; i < _materials.Length; i++)
            {
                Glow.SetColour(_materials[i], _rest[i]);
                if (!_glowed[i]) SkinnedGear.SetEmissive(_materials[i], false);
            }
            for (int i = 0; i < _tints.Length; i++) _tints[i].Clear();
            for (int i = 0; i < _blendHs.Length; i++) _blendHs[i].Clear();
            return;
        }
        if (!_shown)
            for (int i = 0; i < _materials.Length; i++)
                if (!_glowed[i]) SkinnedGear.SetEmissive(_materials[i], true);
        _shown = true;
        const float Unit = ColourSpace.EmissionPerUnit;
        for (int i = 0; i < _materials.Length; i++)
        {
            var b = _base[i];
            _table.ApplyColour(b.r, b.g, b.b, out float r, out float g, out float bl);
            bool hdr = _hdr[i];
            Glow.SetColour(_materials[i], new Color(
                ColourSpace.Glow(r, Unit, hdr), ColourSpace.Glow(g, Unit, hdr), ColourSpace.Glow(bl, Unit, hdr), _rest[i].a));
        }
        float alpha = _table.TintStrength;
        for (int i = 0; i < _tints.Length; i++)
        {
            var b = _tints[i].Base;
            _table.ApplyColour(b.r, b.g, b.b, out float r, out float g, out float bl);
            _tints[i].Set(r, g, bl, alpha);
        }
        for (int i = 0; i < _blendHs.Length; i++) _blendHs[i].Apply(_table, alpha);
    }
}

sealed partial class SkinnedGear
{
    readonly List<ITriggered> _motions = new();
    readonly Dictionary<string, Material[]> _attachmentGlows = new();

    void Listen(MotionTable table)
    {
        foreach (var (trigger, fraction) in table.Cues())
            if (!Remote || RemoteTriggers.Contains(trigger)) On(trigger, new MotionCue(table, trigger, fraction), fraction);
    }

    void AddMotions(Attachment a, Transform root, List<Material> glowing, ModelClipSet? clips = null, Transform[]? nodes = null)
    {
        _attachmentGlows[a.Id] = glowing.ToArray();
        if (a.Motions is not { Count: > 0 } rows || _icon) return;
        var table = new MotionTable(rows, Time.time, clips, nodes?.Length ?? 0);
        _motions.Add(new AttachmentMotion(table, root, nodes));
        Listen(table);
        ForgeSkinPlugin.Info($"{_label}: attachment {a.Id} motions: {string.Join(", ", rows.Select(m => $"{m.Action} on {m.Trigger}{(m.Hold ? " held" : "")} {m.Play}"))}");
    }

    static bool IsGlowing(Material m) =>
        m.HasProperty(EmissiveColor) &&
        (m.IsKeywordEnabled(EmissiveKeyword)
            || (m.HasProperty(EnableEmissive) && m.GetFloat(EnableEmissive) > 0.5f)
            || !m.HasProperty(EnableEmissive));

    static bool IsDecalShader(string? shader) =>
        shader != null && shader.Contains("Decal", StringComparison.OrdinalIgnoreCase);

    // Collects every non-lens gear material for AllMaterials: glowing ones for _EmissiveColor and opaque/cutout body ones for
    // albedo tint overlay (FxCanvas on _MainTex or BlendHsTint on GTFO/BlendHS). Untouched vanilla slots are cloned into _swaps so
    // shared game materials are never mutated and Revert() puts them back.
    void AllGearMaterials(out List<Material> glows, out List<Material> texTints, out List<Material> blendHs)
    {
        glows = new List<Material>();
        texTints = new List<Material>();
        blendHs = new List<Material>();
        var owned = new HashSet<IntPtr>(_looks.Values.Where(m => m != null).Select(m => m.Pointer));
        var attachmentRoots = new HashSet<IntPtr>(_roots.Select(r => r.Root.transform.Pointer));
        var top = _item != null ? _item.transform : _root.transform;
        var renderers = top.GetComponentsInChildren<Renderer>(true);
        var cloned = new Dictionary<IntPtr, Material>();
        foreach (var renderer in renderers)
        {
            if (renderer == null || _dropped.Contains(renderer.Pointer)) continue;
            bool inAttachment = false;
            for (var p = renderer.transform; p != null; p = p.parent)
                if (attachmentRoots.Contains(p.Pointer)) { inAttachment = true; break; }
            if (inAttachment) continue;

            bool hasMesh = MeshOf(renderer) != null;
            var current = renderer.sharedMaterials;
            int swapIdx = _swaps.FindIndex(s => s.Renderer == renderer);
            bool swapped = false;
            Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<Material>? mine = null;
            for (int i = 0; i < current.Length; i++)
            {
                var m = current[i];
                if (m == null || MaterialOverride.IsLensShader(m.shader?.name)) continue;
                var shaderName = m.shader?.name;
                bool isGlow = IsGlowing(m);
                bool opaqueBody = m.renderQueue < 2500 && !MaterialParams.IsDisplay(shaderName) && !IsDecalShader(shaderName);
                bool isBlendHs = opaqueBody && shaderName == BlendHS;
                bool isTexTint = opaqueBody && !isBlendHs && hasMesh && m.HasProperty(MainTex);
                if (!isGlow && !isBlendHs && !isTexTint) continue;

                Material target;
                if (owned.Contains(m.Pointer)) target = m;
                else
                {
                    if (!cloned.TryGetValue(m.Pointer, out var copy))
                    {
                        copy = Own(new Material(m) { name = "ForgeSkin " + BaseName(m.name) });
                        cloned[m.Pointer] = copy;
                        owned.Add(copy.Pointer);
                    }
                    Hold(m);
                    if (swapIdx >= 0) { _swaps[swapIdx].Mine[i] = copy; swapped = true; }
                    else { mine ??= renderer.sharedMaterials; mine[i] = copy; }
                    target = copy;
                }
                if (isGlow) glows.Add(target);
                if (isBlendHs) blendHs.Add(target);
                if (isTexTint) texTints.Add(target);
            }
            if (swapIdx >= 0 && swapped) renderer.sharedMaterials = _swaps[swapIdx].Mine;
            else if (mine != null)
            {
                renderer.sharedMaterials = mine;
                _swaps.Add((renderer, current, mine));
            }
        }
        glows = glows.Distinct().ToList();
        texTints = texTints.Distinct().ToList();
        blendHs = blendHs.Distinct().ToList();
    }

    int AddColourMotions(Skin skin, SkinDocument doc)
    {
        if (doc.Motions is not { Count: > 0 } || _icon) return 0;
        int tables = 0;
        var pulse = Procedural.Catalog.Find("pulse");
        var lookBaseTints = new Dictionary<IntPtr, Color>();
        foreach (var (o, look) in _looks)
            if (look != null && o.Params.Tint is { Length: >= 3 } t)
                lookBaseTints[look.Pointer] = new Color(t[0], t[1], t[2], 1f);
        foreach (var (of, target, rows) in Motions.ByTarget(doc.Motions))
        {
            var materials = new List<Material>();
            var tints = new List<TintOverlayLayer>();
            var blendHs = new List<BlendHsTint>();
            bool loggedNoPulse = false;
            void Skipped(string why) => ForgeSkinPlugin.Fail("skin-motion-colour-skipped", $"skin {doc.Id}: colour motion on {of} {target}: {why}; it keeps its colour");
            void GlowOf(string name)
            {
                var look = _looks.FirstOrDefault(l => l.Key.Material == name).Value;
                if (look == null) Skipped($"material {name} is on no renderer of this gear");
                else if (!look.HasProperty(EmissiveColor)) Skipped($"material {name} ({look.shader.name}) has no glow colour");
                else materials.Add(look);
            }
            void AddTint(Material look, string name, Color baseCol)
            {
                if (BlendHsTint.TryCreate(look) is { } bt) { blendHs.Add(bt); return; }
                if (pulse == null)
                {
                    if (!loggedNoPulse) { loggedNoPulse = true; Skipped("ForgeCore procedural shaders are not loaded"); }
                    return;
                }
                var layer = new TintOverlayLayer(pulse, $"tint-motion:{name}", baseCol);
                try
                {
                    EnsureCanvas(skin, look, TextureChannel.Albedo, name).Add(layer, FxBlend.Alpha);
                    tints.Add(layer);
                }
                catch (InvalidOperationException e) { Skipped(e.Message); }
            }
            void TintOf(string name)
            {
                var entry = _looks.FirstOrDefault(l => l.Key.Material == name);
                var look = entry.Value;
                if (look == null) { Skipped($"material {name} is on no renderer of this gear"); return; }
                var t = entry.Key.Params.Tint;
                AddTint(look, name, t is { Length: >= 3 } ? new Color(t[0], t[1], t[2], 1f) : UnityEngine.Color.white);
            }
            switch (of)
            {
                case MotionColourOf.Emissive: GlowOf(target); break;
                case MotionColourOf.Tint: TintOf(target); break;
                case MotionColourOf.AllMaterials:
                    AllGearMaterials(out var glows, out var texTints, out var blendHsMats);
                    materials.AddRange(glows);
                    foreach (var m in blendHsMats) AddTint(m, m.name, UnityEngine.Color.white);
                    foreach (var m in texTints) AddTint(m, m.name, lookBaseTints.TryGetValue(m.Pointer, out var c) ? c : UnityEngine.Color.white);
                    if (materials.Count == 0 && tints.Count == 0 && blendHs.Count == 0) Skipped("no gear material found");
                    break;
                case MotionColourOf.Attachment:
                    if (_hiddenBySetting.Contains(target)) ForgeSkinPlugin.Info($"{_label}: colour motion on attachment {target}: skipped, hidden by the player's settings");
                    else if (_attachmentGlows.TryGetValue(target, out var attGlows) && attGlows.Length > 0) materials.AddRange(attGlows);
                    else Skipped($"attachment {target} is hidden or has no glowing surface");
                    break;
                case MotionColourOf.Player:
                    foreach (var slot in doc.PlayerColors?.Find(c => c.Id == target)?.Slots ?? [])
                        if (slot.Kind == ColorSlotKind.Emissive) GlowOf(slot.Target);
                        else if (slot.Kind == ColorSlotKind.Tint) TintOf(slot.Target);
                        else Skipped(slot.Kind switch
                        {
                            ColorSlotKind.AttachmentColor => $"the colour of attachment {slot.Target} is its picture or a one-texel picture",
                            ColorSlotKind.EffectColor => $"the flash colour of attachment {slot.Target} is set when the flash is built",
                            _ => $"the {slot.Kind} of {slot.Target} is drawn into the screen's pictures",
                        });
                    break;
            }
            if (materials.Count == 0 && tints.Count == 0 && blendHs.Count == 0) continue;
            var table = new MotionTable(rows, Time.time);
            _motions.Add(new ColourMotion(table, materials.Distinct().ToArray(), tints.ToArray(), blendHs.ToArray()));
            Listen(table);
            tables++;
            ForgeSkinPlugin.Info($"{_label}: colour motion on {of} {target}: {rows.Count} rows on {materials.Count} glow + {tints.Count + blendHs.Count} tint materials");
        }
        return tables;
    }

    void UpdateMotions(float time)
    {
        if (_motions.Count == 0 || !FxHeld()) return;
        for (int i = 0; i < _motions.Count; i++) _motions[i].Update(time);
    }

    void ReleaseMotions()
    {
        _motions.Clear();
        _attachmentGlows.Clear();
    }

    // Sprint and SprintEnd: the local player's run state, read for their own first-person gear in hand while a cue listens.
    bool _sprinting;

    void PollSprint(float time)
    {
        if (!_firstPerson || Remote || _item == null || _itemPointer != _wielded || _on[(int)Trigger.Sprint].Count + _on[(int)Trigger.SprintEnd].Count == 0) return;
        var locomotion = _item.Owner?.Locomotion;
        bool running = locomotion != null && locomotion.m_currentStateEnum == PlayerLocomotion.PLOC_State.Run;
        if (running == _sprinting) return;
        _sprinting = running;
        Raise(running ? Trigger.Sprint : Trigger.SprintEnd, _on[(int)(running ? Trigger.Sprint : Trigger.SprintEnd)], time);
    }

    bool _scanRecharging;

    void PollScan(float time)
    {
        if (_scanner == null || !_firstPerson || Remote || _on[(int)Trigger.Fire].Count == 0) return;
        bool recharging = _scanner.m_recharging;
        bool held = _itemPointer == _wielded;
        if (recharging && !_scanRecharging && held) Raise(Trigger.Fire, _on[(int)Trigger.Fire], time);
        _scanRecharging = recharging;
    }
}
