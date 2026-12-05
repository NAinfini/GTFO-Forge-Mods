using ForgeSkin.Format;
using ForgeVisual;
using Player;
using UnityEngine;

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
    // The clip rose back above this cue's low-ammo fraction.
    public void Ended() => _table.LowAmmoEnded(Fraction);
}

// An attachment's built-in motions: its root posed each frame from its rest pose and the table's offset; the rest pose again once
// nothing plays.
sealed class AttachmentMotion : ITriggered
{
    readonly MotionTable _table;
    readonly Transform _root;
    readonly Vector3 _position, _scale;
    readonly Quaternion _rotation;
    bool _moved;

    public AttachmentMotion(MotionTable table, Transform root)
    {
        _table = table;
        _root = root;
        _position = root.localPosition;
        _rotation = root.localRotation;
        _scale = root.localScale;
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
            return;
        }
        _moved = true;
        var o = _table.Offset;
        var q = _table.Turn;
        var s = _table.Scale;
        _root.localPosition = _position + _rotation * new Vector3(o[0], o[1], o[2]);
        _root.localRotation = _rotation * new Quaternion(q[0], q[1], q[2], q[3]);
        _root.localScale = new Vector3(_scale.x * s[0], _scale.y * s[1], _scale.z * s[2]);
    }
}

// A colour table on glows (_EmissiveColor through ForgeCore Glow.SetColour, nothing else touched): each material's colour is its own
// glow (as a skin's sRGB, read when built) x Keep + Add, written as that material's glow value. A material that did not glow is lit
// while the table shows and switched off again after, as Flash does.
sealed class ColourMotion : ITriggered
{
    readonly MotionTable _table;
    readonly Material[] _materials;
    readonly bool[] _hdr, _glowed;
    readonly Color[] _rest, _base;
    bool _shown;

    public ColourMotion(MotionTable table, Material[] materials)
    {
        _table = table;
        _materials = materials;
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
            // The glow as a skin's colour: what ColourSpace.Glow at the emission unit turns back into the material's value; none when off.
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
            return;
        }
        if (!_shown)
            for (int i = 0; i < _materials.Length; i++)
                if (!_glowed[i]) SkinnedGear.SetEmissive(_materials[i], true);
        _shown = true;
        float keep = _table.Keep;
        var add = _table.Add;
        const float Unit = ColourSpace.EmissionPerUnit;
        for (int i = 0; i < _materials.Length; i++)
        {
            var b = _base[i];
            bool hdr = _hdr[i];
            Glow.SetColour(_materials[i], new Color(
                ColourSpace.Glow(b.r * keep + add[0], Unit, hdr), ColourSpace.Glow(b.g * keep + add[1], Unit, hdr), ColourSpace.Glow(b.b * keep + add[2], Unit, hdr), _rest[i].a));
        }
    }
}

sealed partial class SkinnedGear
{
    // Motion tables of this gear, run while it is held (FxHeld, as code effects).
    readonly List<ITriggered> _motions = new();
    // Each shown attachment's glowing surfaces (those with an _EmissiveColor), for colour rows on it.
    readonly Dictionary<string, Material[]> _attachmentGlows = new();

    // A table's cues on this gear: every trigger a row listens to, a teammate's gear only what this machine sees of it.
    void Listen(MotionTable table)
    {
        foreach (var (trigger, fraction) in table.Cues())
            if (!Remote || RemoteTriggers.Contains(trigger)) On(trigger, new MotionCue(table, trigger, fraction), fraction);
    }

    // Attachment `a`'s built-in motions on its root (Attach, after the root is posed).
    void AddMotions(Attachment a, Transform root, List<Material> glowing)
    {
        _attachmentGlows[a.Id] = glowing.ToArray();
        if (a.Motions is not { Count: > 0 } rows || _icon) return;
        var table = new MotionTable(rows, Time.time);
        _motions.Add(new AttachmentMotion(table, root));
        Listen(table);
        ForgeSkinPlugin.Info($"{_label}: attachment {a.Id} motions: {string.Join(", ", rows.Select(m => $"{m.Action} on {m.Trigger}{(m.Hold ? " held" : "")} {m.Play}"))}");
    }

    // The skin's colour rows (after materials and attachments): one table per thing changed. A slot with no per-frame path is said once
    // (skin-motion-colour-skipped) and left in the player's colour.
    int AddColourMotions(SkinDocument doc)
    {
        if (doc.Motions is not { Count: > 0 } || _icon) return 0;
        int tables = 0;
        foreach (var (of, target, rows) in Motions.ByTarget(doc.Motions))
        {
            var materials = new List<Material>();
            void Skipped(string why) => ForgeSkinPlugin.Fail("skin-motion-colour-skipped", $"skin {doc.Id}: colour motion on {of} {target}: {why}; it keeps its colour");
            void GlowOf(string name)
            {
                var look = _looks.FirstOrDefault(l => l.Key.Material == name).Value;
                if (look == null) Skipped($"material {name} is on no renderer of this gear");
                else if (!look.HasProperty(EmissiveColor)) Skipped($"material {name} ({look.shader.name}) has no glow colour");
                else materials.Add(look);
            }
            switch (of)
            {
                case MotionColourOf.Emissive: GlowOf(target); break;
                case MotionColourOf.Attachment:
                    if (_hiddenBySetting.Contains(target)) ForgeSkinPlugin.Info($"{_label}: colour motion on attachment {target}: skipped, hidden by the player's settings");
                    else if (_attachmentGlows.TryGetValue(target, out var glows) && glows.Length > 0) materials.AddRange(glows);
                    else Skipped($"attachment {target} is hidden or has no glowing surface");
                    break;
                case MotionColourOf.Player:
                    foreach (var slot in doc.PlayerColors?.Find(c => c.Id == target)?.Slots ?? [])
                        if (slot.Kind == ColorSlotKind.Emissive) GlowOf(slot.Target);
                        else Skipped(slot.Kind switch
                        {
                            ColorSlotKind.Tint => $"the tint of {slot.Target} is multiplied into its picture (the gear shader has no colour property)",
                            ColorSlotKind.AttachmentColor => $"the colour of attachment {slot.Target} is its picture or a one-texel picture",
                            ColorSlotKind.EffectColor => $"the flash colour of attachment {slot.Target} is set when the flash is built",
                            _ => $"the {slot.Kind} of {slot.Target} is drawn into the screen's pictures",
                        });
                    break;
            }
            if (materials.Count == 0) continue;
            // A surface with no glow mask lit for the table glows over its whole area (SetEmissive writes a white mask), as a flash does.
            var table = new MotionTable(rows, Time.time);
            _motions.Add(new ColourMotion(table, materials.Distinct().ToArray()));
            Listen(table);
            tables++;
            ForgeSkinPlugin.Info($"{_label}: colour motion on {of} {target}: {rows.Count} rows on {materials.Count} materials");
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

    // The bio tracker's Fire (Scan): the moment the held tag completes and the tags go out. EnemyScanner.UpdateTagProgress enters
    // m_recharging only there (tag time over: tag sound, WantToTagEnemy for each target, "Recharging.."), whether or not it found a
    // target to tag; letting go early ends the tag with neither flag, so it never raises. Read as the game's own flag, once per scan.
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
