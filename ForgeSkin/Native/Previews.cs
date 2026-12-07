using ForgeSkin.Format;
using Sprite = UnityEngine.Sprite;
using Gear;
using UnityEngine;
using Object = UnityEngine.Object;

namespace ForgeSkin.Plugin;

// The picker's pictures of skins: each pack's own picture, drawn by the editor when it packed the skin (a gear skin's `picture`, a
// character's `character.picture`). Read from the pack and decoded off the main thread (ForgeCore Images), only uploaded here; the
// skin itself is not loaded for it. The picture is what the author packed: colours the player picks show on the gear and the
// character in the lobby, not here. A pack without a picture (packed by an older editor) has none; the picker shows a placeholder.
// Only the pictures near what the picker shows are kept (Want, from Picker.Wanted): the cards in view and the nearest around them,
// read nearest first, at most Kept; every other is let go (its texture destroyed) and read again when its card comes back into view.
// With the picker closed the kept ones are those it shows first on opening, so its first view is ready. A kept picture is marked
// against the unused-asset sweep of every scene change (a level and back), which otherwise unloads it under the cache. A picture that could not be
// read is logged once and not tried again until its pack is read again (a rebuilt pack is a new Skin).
static class Previews
{
    // The largest picture accepted, per side (ForgeCore's Images refuses a larger one; it does not shrink it). A picture is kept at
    // its own size: the packs' are ~790x352 (up to 839x402), about 1.1 MB of RGBA32 each.
    const int MaxSide = 2048;
    // Pictures kept (decoded, or being read) at most: the picker's grid shows about eight cards, so this is the cards in view and as
    // many again on each side, about 26 MB at the packs' size (the picker's drawn copies of the cards on screen come on top).
    public const int Kept = 24;
    // Pictures read at the same time (read, or waiting in the decoder): bounds the packed bytes held and the decoder's queue.
    const int AtOnce = 8;

    sealed class Picture
    {
        public Sprite? Sprite;
        public bool Done; // read and decoded (a failed one leaves Made)
        public System.Threading.Tasks.Task<byte[]>? Reading;
        public ForgeCore.ImageJob? Decoding;
    }

    static readonly Dictionary<Skin, Picture> Made = new();
    static readonly List<(Skin Skin, Picture Picture)> Reading = new(); // being read, not yet handed to the decoder
    static readonly List<Skin> Wanted = new(); // to keep, nearest first
    static readonly HashSet<Skin> Failed = new(); // could not be read or decoded (logged)
    static bool _due; // a wanted picture may wait to be read

    static string? PathOf(Skin skin) => skin.Doc.Picture ?? skin.Doc.Character?.Picture;

    // The pack's own picture of `skin`, or null: with `coming` while it is being read or waits for its card to come near the view
    // (Picker.Changed follows when it arrives), else the pack has none, or it could not be read (logged once).
    public static Sprite? Of(Skin skin, out bool coming)
    {
        coming = false;
        if (PathOf(skin) == null || Failed.Contains(skin)) return null;
        if (Made.TryGetValue(skin, out var p) && p.Done)
        {
            if (p.Sprite != null) return p.Sprite;
            // Destroyed while kept here: read again from the pack (Tick), never handed out.
            Skins.DeadAsset("a skin picture", $"picture of {skin.Doc.Id}");
            Made.Remove(skin);
            _due = true;
        }
        coming = true;
        return null;
    }

    // Main thread: the pictures to keep, nearest first; the first Kept of them with a picture are kept or read, every other goes.
    public static void Want(IEnumerable<Skin> skins)
    {
        Failed.RemoveWhere(s => s.Retired);
        Wanted.Clear();
        foreach (var skin in skins)
        {
            if (Wanted.Count >= Kept) break;
            if (!skin.Retired && PathOf(skin) != null && !Failed.Contains(skin) && !Wanted.Contains(skin)) Wanted.Add(skin);
        }
        foreach (var (skin, p) in Made.ToList())
            if (!Wanted.Contains(skin)) { Made.Remove(skin); Free(p); }
        _due = true;
    }

    static void Start(Skin skin, string path)
    {
        var file = skin.File;
        var p = new Picture { Reading = System.Threading.Tasks.Task.Run(() => { using var pack = SkinPack.Open(file); return pack.ReadBytes(path); }) };
        Made[skin] = p;
        Reading.Add((skin, p));
    }

    // Main thread, every frame: starts the wanted pictures not read yet, nearest first, and hands every picture read meanwhile to the
    // decoder.
    public static void Tick()
    {
        if (_due)
        {
            _due = false;
            var busy = 0;
            foreach (var p in Made.Values) if (!p.Done) busy++;
            foreach (var skin in Wanted)
            {
                if (Made.ContainsKey(skin)) continue;
                if (busy >= AtOnce) { _due = true; break; }
                Start(skin, PathOf(skin)!);
                busy++;
            }
        }
        for (var i = Reading.Count - 1; i >= 0; i--)
        {
            var (skin, p) = Reading[i];
            if (p.Reading is not { IsCompleted: true } reading) continue;
            Reading.RemoveAt(i);
            if (Made.GetValueOrDefault(skin) != p) continue; // let go while it was read
            if (reading.IsFaulted)
            {
                ForgeSkinPlugin.Fail("skin-picture-skipped", $"picture of {skin.Doc.Id}: not read, the picker shows the default icon ({reading.Exception!.InnerException!.Message})");
                Failed.Add(skin);
                Made.Remove(skin);
                _due = true;
                Picker.Changed();
                continue;
            }
            p.Decoding = ForgeCore.Images.Queue(reading.Result, (texture, failure) => Decoded(skin, p, texture, failure), maxSide: MaxSide);
        }
    }

    static void Decoded(Skin skin, Picture p, Texture2D? texture, string failure)
    {
        p.Done = true;
        _due = true;
        if (!Made.TryGetValue(skin, out var current) || current != p) { if (texture != null) Object.Destroy(texture); return; }
        if (texture == null)
        {
            ForgeSkinPlugin.Fail("skin-picture-skipped", $"picture of {skin.Doc.Id}: not decoded, the picker shows the default icon ({failure})");
            Failed.Add(skin);
            Made.Remove(skin);
        }
        else p.Sprite = ForgeCore.Assets.Keep(Sprite.Create(ForgeCore.Assets.Keep(texture), new Rect(0, 0, texture.width, texture.height), new Vector2(0.5f, 0.5f)));
        Picker.Changed();
    }

    static void Free(Picture p)
    {
        p.Decoding?.Cancel();
        if (p.Sprite == null) return; // none, or already destroyed (Of says so)
        Object.Destroy(p.Sprite.texture);
        Object.Destroy(p.Sprite);
    }

    // The game's own loadout icon of the gear behind `key` (it wears what the gear wears now: Icons draws it again when that changes);
    // for an item key (a pack or a tool the game draws no icon of) the picture of the item type's own game model, as it looks unskinned.
    // Null when it is not there yet (asked again at the picker's next refresh).
    public static Sprite? GameIcon(string key)
    {
        if (SkinnedGear.RangeOf(key) is { } range) return ForgeUI.GearIcons.TryGetDrawn(range.GetChecksum(), out var icon) ? icon : null;
        return key.StartsWith("item:", StringComparison.Ordinal) && uint.TryParse(key.AsSpan(5), out var item)
            ? ForgeUI.ItemModelIcons.Of(GameData.ItemDataBlock.GetBlock(item))
            : null;
    }
}

sealed partial class SkinnedGear
{
    // The game's gear behind a gear target key, from its own gear lists; null for an item key or gear not in them.
    public static GearIDRange? RangeOf(string key)
    {
        if (!key.StartsWith("gear:", StringComparison.Ordinal) || !uint.TryParse(key.AsSpan(5), out var gear)) return null;
        foreach (var slot in GearSlots)
            if (GearManager.GetAllGearForSlot(slot) is { } all)
                foreach (var range in all)
                    if (range != null && Offline(range.PlayfabItemInstanceId) == gear) return range;
        return null;
    }
}
