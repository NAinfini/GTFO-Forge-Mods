using System.IO.Compression;
using System.Numerics;
using System.Text.Json;
using System.Text.Json.Nodes;
using ForgeSkin.Backend;
using ForgeSkin.Format;
using Xunit;

namespace ForgeSkin.Tests;

public class FormatTests
{
    static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];

    static SkinDocument Doc() => new()
    {
        Id = "skin-test",
        Name = "Test",
        Target = new SkinTarget { Weapon = "auto_pistol", GearId = 45 },
        Picture = "picture.png",
        Materials =
        {
            new MaterialOverride
            {
                Material = "Front_UZI_2",
                Textures = { [TextureChannel.Albedo] = "textures/Front_UZI_2_Albedo.png" },
                Params = new MaterialParams
                {
                    EmissiveColor = [1, 0.5f, 0], Tint = [1, 1, 1, 1],
                    Reticles = new() { [TextureChannel.ReticleB] = new Reticle { Color = [0, 1, 0.5f], Intensity = 4, Scale = 2.2f, Offset = 0.4f, Visible = true } },
                },
                Layers =
                {
                    new DynamicLayer
                    {
                        Id = "l1", Name = "Logo", Kind = LayerKind.Sequence,
                        Atlas = new LayerAtlas { Path = "layers/l1.png", FrameCount = 4, Columns = 2, FrameWidth = 64, FrameHeight = 32, TargetRect = [10, 20, 64, 32] },
                    },
                },
            },
            // An attachment's model as a layer target: layers only, its pictures stay the attachment material's.
            new MaterialOverride
            {
                Material = MaterialOverride.ForAttachment("m1"),
                Layers = { new DynamicLayer { Id = "l2", Name = "Sticker", Kind = LayerKind.Sequence, Atlas = new LayerAtlas { Path = "layers/l1.png", FrameCount = 2, Columns = 2, FrameWidth = 16, FrameHeight = 16, TargetRect = [0, 0, 16, 16] } } },
            },
            // The sight lens's reticle: a game lens's reticle layer on the skin's own lens.
            new MaterialOverride
            {
                Material = Sight.LensMaterial,
                Params = new MaterialParams { Reticles = new() { [TextureChannel.ReticleA] = new Reticle { Color = [1, 0.2f, 0.2f], Intensity = 3, Scale = 8 } } },
            },
        },
        // A pane lens in the style of Sight_5 on the sight part, and Sight_4's zoom.
        Sight = new Sight { Style = 21, Zoom = 23, Lens = new SightLens { Part = "sight", Size = [0.03f, 0.02f], Position = [0, 0.04f, 0.05f], Rotation = [0, 0, 0] } },
        Attachments =
        {
            new Attachment { Id = "m1", Name = "Model", Part = "receiver", Mesh = "meshes/m1.forgeskinmesh", Charm = new Charm { Style = CharmStyle.Beads } },
            new Attachment { Id = "s1", Name = "Ammo", Part = "receiver", Transform = "a_mag", Screen = new Screen { Digits = 3, GlyphAspect = 0.67f, GlyphMeshes = [.. Enumerable.Repeat("glyphs/s1.forgeskinmesh", 10), null, "glyphs/s1.forgeskinmesh"] } },
        },
        Parts = { new PartTransform { Part = "mag", Position = [0, 0.01f, 0] } },
        // A plain kill, a weighted kill-of-one-enemy group sharing the file, and a player-state event.
        Sounds =
        {
            new SkinSound { Id = "k1", Name = "Kill", Trigger = Trigger.Kill, File = "sounds/k1.ogg" },
            new SkinSound { Id = "k2", Name = "Tank", Trigger = Trigger.Kill, EnemyId = 29, Weight = 3, File = "sounds/k1.ogg" },
            new SkinSound { Id = "d1", Name = "Downed", Trigger = Trigger.Downed, File = "sounds/k1.ogg" },
        },
        PlayerColors =
        [
            new PlayerColor
            {
                Id = "body", Name = "Body", Default = [1, 1, 1],
                Slots = { new ColorSlot { Kind = ColorSlotKind.Tint, Target = "Front_UZI_2" }, new ColorSlot { Kind = ColorSlotKind.ScreenText, Target = "s1" } },
            },
        ],
        ColorSchemes = [new ColorScheme { Id = "red", Name = "Red", Colors = { ["body"] = [1, 0, 0] } }],
        // A code effect painted into a material's emission with player changes, and one on an attachment's model at an event.
        CodeEffects =
        [
            new CodeEffect
            {
                Id = "fx1", Name = "Flow", Material = "Front_UZI_2", Channel = TextureChannel.Emissive, Program = "flowLines",
                Params = { ["speed"] = 1.5f }, Colors = { ["line"] = [1, 0.4f, 0.1f, 1] }, Spin = 30, Blend = CodeEffectBlend.Additive,
                PlayerTweaks = new PlayerTweaks { Params = { "speed" }, Colors = { "line" }, Transform = { "scale" } },
            },
            new CodeEffect { Id = "fx2", Name = "Rim", Attachment = "m1", Program = "fresnel", Trigger = Trigger.Kill, Seconds = 2 },
        ],
    };

    static byte[] Mesh() => new ForgeSkinMesh { Positions = [0, 0, 0, 1, 0, 0, 0, 1, 0], Indices = [0, 1, 2] }.Write();

    static Dictionary<string, byte[]> Files() => new()
    {
        ["textures/Front_UZI_2_Albedo.png"] = Png,
        ["layers/l1.png"] = Png,
        ["glyphs/s1.forgeskinmesh"] = Mesh(),
        ["meshes/m1.forgeskinmesh"] = Mesh(),
        ["sounds/k1.ogg"] = "OggS"u8.ToArray(),
        ["picture.png"] = Png,
    };

    static string Write(SkinDocument doc, Dictionary<string, byte[]> files, bool manifest = true)
    {
        var path = Path.Combine(Path.GetTempPath(), $"sf-test-{Guid.NewGuid():N}{SkinPack.Extension}");
        using var zip = ZipFile.Open(path, ZipArchiveMode.Create);
        foreach (var (name, data) in files)
            using (var s = zip.CreateEntry(name).Open()) s.Write(data);
        if (manifest)
            using (var w = new StreamWriter(zip.CreateEntry(SkinPack.ManifestName).Open())) w.Write(SkinJson.Write(doc));
        return path;
    }

    // A mod's packs keep the files they share in one store beside them (ModExport): such a pack reads as the self-contained one,
    // names the stored file by one key for every pack, and without its store it is refused naming what is missing.
    [Fact]
    public void SharedStore()
    {
        var files = Files();
        const string shared = "meshes/m1.forgeskinmesh", key = "ab12.forgeskinmesh";
        var dir = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), $"sf-store-{Guid.NewGuid():N}")).FullName;
        var store = Path.Combine(dir, "Mod" + SkinPack.StoreExtension);
        using (var zip = ZipFile.Open(store, ZipArchiveMode.Create))
        using (var s = zip.CreateEntry(key).Open()) s.Write(files[shared]);
        files.Remove(shared);
        files[SkinPack.SharedName] = JsonSerializer.SerializeToUtf8Bytes(new SkinPack.SharedIndex { Store = Path.GetFileName(store), Entries = { [shared] = key } }, SkinPack.SharedIndex.Json);
        var path = Path.Combine(dir, "a" + SkinPack.Extension);
        File.Move(Write(Doc(), files), path);
        using (var pack = SkinPack.Open(path))
        {
            Assert.Equal(SkinJson.Write(Doc()), SkinJson.Write(pack.Manifest));
            Assert.Equal(Mesh(), pack.ReadBytes(shared));
            Assert.Equal($"{store}|{key}", pack.SharedKey(shared));
            Assert.Null(pack.SharedKey("picture.png"));
            Assert.True(pack.UsesStore);
        }
        File.Delete(store);
        Assert.Equal("missing-file", Assert.Throws<SkinFormatException>(() => SkinPack.Open(path)).Code);
        Directory.Delete(dir, true);
    }

    [Fact]
    public void PackRoundTrip()
    {
        var doc = Doc();
        // A file name with two dots in it is legal; only a `..` segment is not.
        var files = Files();
        files["textures/a..b.png"] = files["textures/Front_UZI_2_Albedo.png"];
        doc.Materials[0].Textures[TextureChannel.Albedo] = "textures/a..b.png";
        // The pack's own inspect motion travels as written (the plugin reads it as it reads its own).
        const string spin = """{ "kinds": ["pistol"], "gun": [{ "t": 0 }, { "t": 1, "pos": [0.1, -0.1, 0.4], "rot": [0, 0, 0, 1] }, { "t": 2 }], "loop": [0.5, 1.5] }""";
        files[SkinPack.InspectFolder + "/spin.json"] = System.Text.Encoding.UTF8.GetBytes(spin);
        var path = Write(doc, files);
        using var pack = SkinPack.Open(path);
        Assert.Equal([("spin", spin)], pack.Motions);
        Assert.Equal(SkinJson.Write(doc), SkinJson.Write(pack.Manifest));
        Assert.Equal(Mesh(), pack.ReadBytes("meshes/m1.forgeskinmesh"));
        Assert.Equal(3, ForgeSkinMesh.Read(pack.ReadBytes("meshes/m1.forgeskinmesh")).Positions.Length / 3);

        // The pack as a teammate's look (Core Look): the player's colour and code-effect changes travel and come back as the same picks
        // (to the byte the wire keeps); a value over the size limit is dropped whole, and a pack whose content differs shows the original.
        var picks = new Dictionary<string, float[]>
        {
            ["body"] = [1, 0, 0],
            [CodeEffects.TweakKey("fx1", TweakKind.Param, "speed")] = [2.5f],
            [CodeEffects.TweakKey("fx1", TweakKind.Color, "line")] = [0, 1, 0, 1],
            [CodeEffects.TweakKey("fx1", TweakKind.Transform, "scale")] = [1], // the author's own value: not sent
        };
        var gear = new LookGear { GearId = 45, Skin = Look.SkinNumber(doc.Id), Hash = 0x1234_5678_9abc_def0, Pack = "author-skins", Wear = 1 };
        Look.Tweaks(doc, picks, gear.Tweaks);
        Assert.Equal(3, gear.Tweaks.Count);
        var look = new Look { Character = null };
        look.Gear.Add(gear);
        var bytes = look.Encode();
        Assert.Equal(2 + 4 + 1 + 4 + 4 + 8 + 1 + gear.Pack.Length + 1 + 2 + (5 + 3) + (5 + 2) + (5 + 4), bytes.Length);
        var back = Look.Decode(bytes)!;
        Assert.Equal(bytes, back.Encode());
        Assert.Equal(LookFit.Fits, Look.Fit(back.Gear[0], doc, gear.Hash, out var shown, out _));
        Assert.Equal(new[] { 1f, 0, 0 }, shown!["body"]);
        Assert.Equal(2.5f, shown[CodeEffects.TweakKey("fx1", TweakKind.Param, "speed")][0], 3);
        Assert.Null(Look.Decode([.. bytes, .. new byte[Look.MaxBytes]]));
        Assert.Null(Look.Decode(bytes[..^1]));
        Assert.Equal(LookFit.Mismatch, Look.Fit(back.Gear[0], doc, gear.Hash + 1, out _, out _));
        back.Gear[0].Tweaks.Add(LookTweak.Of(0, LookChange.PlayerColor, 5, 0)); // a player colour the skin does not have
        Assert.Equal(LookFit.BadValue, Look.Fit(back.Gear[0], doc, gear.Hash, out _, out _));

        // A game sight's lens as the plugin and the game-file patch put an override on it (MaterialOverride.OnLens): one made opaque on
        // purpose (the floating hologram's Sight_21_1 given a part's whole import, an opaque tint, a glow and a paint layer) keeps only its
        // reticles, and every left-out piece is named; a gear material is no lens.
        var opaque = new MaterialOverride
        {
            Material = "Sight_21_1",
            Textures = { [TextureChannel.Albedo] = "textures/a.png", [TextureChannel.Normal] = "textures/n.png", [TextureChannel.ReticleA] = "textures/r.png" },
            Params = new MaterialParams { Tint = [1, 0.5f, 0, 1], EmissiveEnabled = true, Metallic = 1, Reticles = new() { [TextureChannel.ReticleA] = new Reticle { Color = [1, 0, 0] } } },
            Layers = { doc.Materials[0].Layers[0] },
            Wear = [new WearStage { Kills = 10, Textures = { [TextureChannel.Albedo] = "textures/w.png" } }],
        };
        Assert.True(MaterialOverride.IsLensShader("Unlit/HolographicSight_3Layers"));
        Assert.True(MaterialOverride.IsLensShader("Unlit/HolographicSight_Thermal"));
        Assert.False(MaterialOverride.IsLensShader("Cell/Player/CustomGearShader"));
        var lens = opaque.OnLens(out var left);
        Assert.Equal([TextureChannel.ReticleA], lens.Textures.Keys);
        Assert.Same(opaque.Params.Reticles, lens.Params.Reticles);
        Assert.True(lens.Params is { Tint: null, EmissiveEnabled: null, EmissiveColor: null, EmissiveIntensity: null, Metallic: null, Smoothness: null });
        Assert.Empty(lens.Layers);
        Assert.Null(lens.Wear);
        Assert.Equal(["Albedo", "Normal", "glow", "tint", "metal", "layers", "wear"], left);
    }

    // A deliberately broken pack per error-code family (document, path, resource, mesh content, screen, audio, sound event, player
    // colour, code effect, reticle, sight, inspect motions) must be caught.
    public static TheoryData<string, Action<SkinDocument, Dictionary<string, byte[]>>> Broken => new()
    {
        { "schema", (d, _) => d.Schema = 99 },
        { "bad-path", (d, _) => d.Materials[0].Textures[TextureChannel.Albedo] = "../evil.png" },
        { "bad-path", (d, _) => d.Materials[0].Textures[TextureChannel.Albedo] = "textures\\..\\evil.png" }, // a backslash is never a separator here
        { "missing-file", (_, f) => f.Remove("textures/Front_UZI_2_Albedo.png") },
        // A valid header whose counts claim far more than the data holds: caught before anything is allocated.
        { "bad-mesh", (_, f) => f["meshes/m1.forgeskinmesh"] = [.. Mesh().Take(4), .. BitConverter.GetBytes(int.MaxValue / 3), .. BitConverter.GetBytes(3), 0, 0, 0, 0] },
        { "bad-image", (_, f) => f["layers/l1.png"] = [.. "DDS "u8, 124, 0, 0, 0] }, // a layer atlas must stay a picture, never a Dds
        { "bad-screen", (d, _) => d.Attachments[1].Screen!.Digits = 9 },
        // A frame may be stored smaller than its region (stretched back in game), never larger.
        { "bad-atlas", (d, _) => d.Materials[0].Layers[0].Atlas!.FrameWidth = 65 },
        { "bad-audio", (_, f) => f["sounds/k1.ogg"] = "RIFF0000WAVE"u8.ToArray() },
        // An Ogg whose first stream is Opus: the manifest check passes it, the game's audio kit refuses it, so the build does too.
        { "bad-audio", (_, f) => f["sounds/k1.ogg"] = [.. "OggS"u8, 0, 2, .. new byte[20], 1, 30, .. "OpusHead"u8, .. new byte[22]] },
        { "bad-trigger", (d, _) => d.Sounds[2].EnemyId = 29 }, // an enemy on a sound that is not a kill
        { "bad-player-color", (d, _) => d.PlayerColors![0].Slots[1].Target = "gone" },
        { "bad-color-scheme", (d, _) => d.ColorSchemes![0].Colors["gone"] = [0, 0, 1] },
        // Code effects, checked against ForgeCore's program catalogue: a program it lacks, a value outside the catalogue's range, an
        // attachment without a model to draw on.
        { "bad-fx-program", (d, _) => d.CodeEffects![0].Program = "lava" },
        { "bad-fx-value", (d, _) => d.CodeEffects![0].Params["speed"] = 99 },
        { "bad-fx-target", (d, _) => d.CodeEffects![1].Attachment = "s1" },
        // A layer target on an attachment without a model (a screen).
        { "bad-material-target", (d, _) => d.Materials[1].Material = MaterialOverride.ForAttachment("s1") },
        // Reticle values under a channel that is no reticle layer.
        { "bad-reticle", (d, _) => d.Materials[0].Params.Reticles![TextureChannel.Albedo] = new Reticle { Scale = 2 } },
        // A sight lens with no vanilla lens to borrow its look from.
        { "bad-sight", (d, _) => d.Sight!.Style = null },
        // A spin that never turns: its cycle is no time.
        { "bad-motion", (d, _) => d.Attachments[0].Motions = [new Motion { Action = MotionAction.Spin, Rate = 0 }] },
    };

    [Theory]
    [MemberData(nameof(Broken))]
    public void BrokenPackIsRejected(string code, Action<SkinDocument, Dictionary<string, byte[]>> breakIt)
    {
        var (doc, files) = (Doc(), Files());
        breakIt(doc, files);
        var path = Write(doc, files);
        var e = Assert.Throws<SkinFormatException>(() =>
        {
            using var pack = SkinPack.Open(path);
            foreach (var a in pack.Manifest.Attachments.Where(a => a.Mesh != null)) ForgeSkinMesh.Read(pack.ReadBytes(a.Mesh!));
            ForgeSkin.Backend.PackBuilder.CheckSounds(pack); // what pack.build and pack.install add
        });
        Assert.Equal(code, e.Code);
    }

    // Detection: a field this version does not read (a newer editor's, at the top and inside a list) is named by its path.
    [Fact]
    public void UnknownFieldIsReported()
    {
        var node = System.Text.Json.Nodes.JsonNode.Parse(SkinJson.Write(Doc()))!;
        node["futureField"] = 1;
        node["attachments"]![0]!["futureRows"] = new System.Text.Json.Nodes.JsonArray();
        var path = Path.Combine(Path.GetTempPath(), $"sf-test-{Guid.NewGuid():N}{SkinPack.Extension}");
        using (var zip = ZipFile.Open(path, ZipArchiveMode.Create))
        {
            foreach (var (name, data) in Files()) using (var s = zip.CreateEntry(name).Open()) s.Write(data);
            using var w = new StreamWriter(zip.CreateEntry(SkinPack.ManifestName).Open());
            w.Write(node.ToJsonString());
        }
        using var pack = SkinPack.Open(path);
        Assert.Equal(["/attachments[]/futureRows", "/futureField"], pack.UnknownFields.Order());
    }
    // Core CodeEffects.Resolve (the game) and the editor's codeFxValues.ts (the 3D view) turn a code effect into the same
    // program index, numbers, colours and transform: defaults, out-of-range values, a partial colour, player changes where
    // allowed and ignored where not. The editor compiles the game's own program source and catalogue, and its dispatch names
    // a program function of that source for each catalogue entry in catalogue order.
    [Fact]
    public async Task CodeEffectsMatchEditor()
    {
        var effects = new[]
        {
            Doc().CodeEffects![0],
            Doc().CodeEffects![1],
            new CodeEffect
            {
                Id = "fx3", Material = "m", Program = "polar", Params = { ["petals"] = 999, ["drift"] = -50 }, Colors = { ["ring"] = [2, 0.5f, -1, 0.3f] },
                Scale = 40, Rotation = 90, Spin = -5, Intensity = 0.4f, PlayerTweaks = new PlayerTweaks { Colors = { "ring" }, Transform = { "rotation", "intensity" } },
            },
        };
        var tweaks = new Dictionary<string, float[]>
        {
            [CodeEffects.TweakKey("fx1", TweakKind.Param, "speed")] = [0.25f],
            [CodeEffects.TweakKey("fx1", TweakKind.Color, "line")] = [0, 1, 0.5f, 1],
            [CodeEffects.TweakKey("fx1", TweakKind.Transform, "rotation")] = [45], // not allowed: rotation stays the document's
            [CodeEffects.TweakKey("fx3", TweakKind.Color, "ring")] = [0.1f, 0.2f, 0.3f], // wrong length: ignored
            [CodeEffects.TweakKey("fx3", TweakKind.Transform, "intensity")] = [9], // allowed, kept in range
        };
        var catalog = CodeEffects.Catalog;
        var mine = effects.Select(e =>
        {
            var v = new CodeEffectValues();
            CodeEffects.Resolve(e, tweaks, v);
            return new { program = v.Program, @params = v.Params, colors = v.Colors, transform = v.Transform };
        }).ToList();
        Assert.Equal(0.25f, mine[0].@params[catalog.Find("flowLines")!.Param("speed")!.Index]);

        var root = Repo();
        var visual = Path.Combine(root, "Mods/ForgeCore/Visual");
        const string driver = """
            import { readFileSync } from 'node:fs';
            const { resolveFx, fxDispatch } = await import(process.argv[1]);
            const input = JSON.parse(readFileSync(0, 'utf8'));
            const catalog = JSON.parse(readFileSync(input.catalog, 'utf8'));
            process.stdout.write(JSON.stringify({ values: input.effects.map((e) => resolveFx(catalog, e, input.tweaks)), dispatch: fxDispatch(catalog) }));
            """;
        var input = JsonSerializer.Serialize(new { effects, tweaks, catalog = Path.Combine(visual, "Data/fx-programs.json") }, SkinJson.Options);
        var editor = await Node(Path.Combine(root, "Mods/ForgeSkin/Editor/src/renderer/codeFxValues.ts"), driver, input);
        for (int i = 0; i < effects.Length; i++)
        {
            var e = editor["values"]![i]!;
            Assert.Equal(mine[i].program!.Index, (int)e["program"]!);
            Near(mine[i].@params.Select(x => (double)x).ToArray(), e["params"]!, 1e-6, $"fx {i} params");
            for (int c = 0; c < 4; c++) Near(mine[i].colors[c].Select(x => (double)x).ToArray(), e["colors"]![c]!, 1e-6, $"fx {i} colour {c}");
            Near(mine[i].transform.Select(x => (double)x).ToArray(), e["transform"]!, 1e-6, $"fx {i} transform");
        }

        var source = File.ReadAllText(Path.Combine(visual, "tools/shaders/ForgeFxPrograms.hlsl"));
        var dispatch = (string)editor["dispatch"]!;
        var program = 0;
        foreach (var p in catalog.Programs)
        {
            Assert.Contains($"program == {program++}) return fx_{p.Name}(i);", dispatch);
            Assert.Matches($@"\bfx_{p.Name}\s*\(\s*FxIn\b", source);
        }
        var preview = File.ReadAllText(Path.Combine(root, "Mods/ForgeSkin/Editor/src/renderer/viewport/CodeEffects.tsx"));
        Assert.Contains("ForgeCore/Visual/Data/fx-programs.json'", preview);
        Assert.Contains("ForgeCore/Visual/tools/shaders/ForgeFxPrograms.hlsl?raw'", preview);
    }

    /// <summary>Runs `driver` (an ES module) under node with `script`'s file URL as its argument and `input` on stdin; its stdout as JSON.</summary>
    static async Task<JsonNode> Node(string script, string driver, string input)
    {
        var start = new System.Diagnostics.ProcessStartInfo("node") { RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var arg in new[] { "--input-type=module", "-e", driver, new Uri(script).AbsoluteUri }) start.ArgumentList.Add(arg);
        using var node = System.Diagnostics.Process.Start(start)!;
        var error = node.StandardError.ReadToEndAsync();
        var output = node.StandardOutput.ReadToEndAsync();
        node.StandardInput.Write(input);
        node.StandardInput.Close();
        await node.WaitForExitAsync();
        Assert.True(node.ExitCode == 0, "node: " + await error);
        return JsonNode.Parse(await output)!;
    }

    static void Near(double[] mine, JsonNode editor, double tolerance, string what)
    {
        var e = editor.AsArray();
        Assert.Equal(mine.Length, e.Count);
        for (int i = 0; i < mine.Length; i++)
            Assert.True(Math.Abs(mine[i] - (double)e[i]!) <= tolerance, $"{what}[{i}]: game {mine[i]}, editor {(double)e[i]!}");
    }

    static string Repo()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir != null; dir = dir.Parent)
            if (File.Exists(Path.Combine(dir.FullName, "Mods/ForgeSkin/Core/CharmRope.cs"))) return dir.FullName;
        throw new DirectoryNotFoundException("repository root above " + AppContext.BaseDirectory);
    }

    // A texture the editor compressed for the pack (Core Dds), one per kind: named by the manifest in place of a PNG, read
    // back out of the pack and accepted for its channel, BC1 for opaque colour and BC3 for alpha and normal maps, the full
    // mip chain, and its top level decodes back to the picture (a normal map's x and y; the backend's readers of packs).
    [Fact]
    public void PrecompressedTextureRoundTrip()
    {
        const int w = 64, h = 32;
        byte[] Picture(bool alpha)
        {
            var px = new byte[w * h * 4];
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    int i = (y * w + x) * 4;
                    (px[i], px[i + 1], px[i + 2], px[i + 3]) = ((byte)(x * 4), (byte)(y * 8), (byte)(128 + (x ^ y) % 8), (byte)(alpha ? x * 4 : 255));
                }
            return px;
        }
        foreach (var (channel, alpha, format) in new[] { (TextureChannel.Albedo, false, "bc1"), (TextureChannel.Emissive, true, "bc3"), (TextureChannel.Normal, false, "bc3") })
        {
            var source = Picture(alpha);
            // Through the build's file read (Images.Load), which must keep the colour under transparent texels.
            var file = Path.Combine(Path.GetTempPath(), $"forgeskin-roundtrip-{Guid.NewGuid():N}.png");
            using (var bmp = ForgeSkin.Backend.Images.FromRgba(w, h, source)) ForgeSkin.Backend.Images.SavePng(bmp, file);
            byte[] png;
            using (var loaded = ForgeSkin.Backend.Images.Load(file)) png = loaded.Encode(SkiaSharp.SKEncodedImageFormat.Png, 100).ToArray();
            File.Delete(file);
            var name = $"textures/t_{channel}.dds";
            var (doc, files) = (Doc(), Files());
            doc.Materials[0].Textures[channel] = name;
            files[name] = ForgeSkin.Backend.Precompress.Encode(png, channel, name)!;
            using var pack = SkinPack.Open(Write(doc, files));
            var bytes = pack.ReadBytes(pack.Manifest.Materials[0].Textures[channel]);
            var dds = channel.ReadDds(bytes, name);
            Assert.Equal((w, h, ForgeVisual.Dds.Mips(w, h), format == "bc3", !channel.IsLinear()), (dds.Width, dds.Height, dds.MipCount, dds.Alpha, dds.Srgb));

            using var back = ForgeSkin.Backend.Precompress.Pixels(bytes, channel, name);
            var top = back.Bytes;
            double error = 0;
            int compared = channel == TextureChannel.Normal ? 2 : 4; // a normal map keeps x and y
            for (int i = 0; i < source.Length; i += 4)
                for (int k = 0; k < compared; k++) error += Math.Pow(top[i + k] - source[i + k], 2);
            var psnr = 10 * Math.Log10(255.0 * 255 / (error / (w * h * compared)));
            Assert.True(psnr > 30, $"{channel}: PSNR {psnr:F1} dB");
        }

        // A texture the build shrinks (Images.Resize) keeps its colour every way alpha is used. An opaque material's alpha is an
        // unrelated mask (coverage false): its colour comes out the same whatever the mask, also where the mask is partly non-zero
        // between two colours. A cut-out's alpha is coverage: colour under all-transparent texels is kept, and soft edges (white
        // lines, black under transparent texels) do not darken.
        static SkiaSharp.SKBitmap Texels(Func<int, int, byte[]> texel) =>
            ForgeSkin.Backend.Images.FromRgba(24, 24, [.. Enumerable.Range(0, 24 * 24).SelectMany(i => texel(i % 24, i / 24))]);
        static byte[] Halves(int x) => x < 12 ? [200, 100, 50] : [20, 40, 220];
        using (var masked = Texels((x, _) => [.. Halves(x), (byte)(x < 6 ? 0 : x < 12 ? 40 : 255)]))
        using (var bare = Texels((x, _) => [.. Halves(x), 255]))
        using (var shrunk = ForgeSkin.Backend.Images.Resize(masked, 16, 16, coverage: false))
        using (var reference = ForgeSkin.Backend.Images.Resize(bare, 16, 16, coverage: false))
        using (var hidden = ForgeSkin.Backend.Images.Resize(Texels((x, _) => [200, 100, 50, (byte)(x < 12 ? 0 : 255)]), 16, 16, coverage: true))
        using (var cutout = ForgeSkin.Backend.Images.Resize(Texels((x, _) => x % 6 == 0 ? [255, 255, 255, 255] : new byte[4]), 16, 16, coverage: true))
        {
            Assert.Equal(reference.Pixels.Select(p => p.WithAlpha(0)), shrunk.Pixels.Select(p => p.WithAlpha(0)));
            Assert.All(hidden.Pixels, p => Assert.True(Math.Abs(p.Red - 200) + Math.Abs(p.Green - 100) + Math.Abs(p.Blue - 50) <= 3, $"hidden colour {p}"));
            Assert.All(cutout.Pixels.Where(p => p.Alpha >= 8), p => Assert.True(Math.Min(p.Red, Math.Min(p.Green, p.Blue)) >= 250, $"cut-out edge {p}"));
        }

        // The albedo ceiling a pack's albedo goes in under: white comes out at the ceiling in linear light, grey and hue kept; a
        // colour under the knee is unchanged.
        using var capped = ForgeSkin.Backend.Precompress.CapAlbedo(ForgeSkin.Backend.Images.FromRgba(2, 1, [255, 255, 255, 255, 100, 50, 25, 255]));
        var c = capped.Bytes;
        Assert.InRange(ForgeVisual.ColourSpace.ToLinear(c[0] / 255f), ForgeSkin.Backend.Precompress.AlbedoCeiling - 0.005f, ForgeSkin.Backend.Precompress.AlbedoCeiling + 0.005f);
        Assert.Equal(new byte[] { c[0], c[0], 255, 100, 50, 25, 255 }, c[1..]);
    }

    // A precompressed texture the plugin could not upload as it is must be refused before the game sees it.
    public static TheoryData<string, Func<byte[], byte[]>> BrokenDds => new()
    {
        { "truncated", d => d[..^16] },
        { "mip count", d => { var c = (byte[])d.Clone(); c[28]--; return c; } },
        { "sRGB data for a linear channel", d => { var c = (byte[])d.Clone(); c[128] = 72; return c; } },
    };
    [Theory]
    [MemberData(nameof(BrokenDds))]
    public void BrokenDdsIsRejected(string what, Func<byte[], byte[]> breakIt)
    {
        var levels = Enumerable.Range(0, ForgeVisual.Dds.Mips(8, 8)).Select(i => new byte[Math.Max(1, (8 >> i) / 4) * Math.Max(1, (8 >> i) / 4) * 8]).ToArray();
        var good = ForgeVisual.Dds.Write(8, 8, false, false, levels);
        TextureChannel.MetallicSmoothness.ReadDds(good, "good");
        Assert.Equal("bad-image", Assert.Throws<SkinFormatException>(() => TextureChannel.MetallicSmoothness.ReadDds(breakIt(good), what)).Code);
    }

    [Fact]
    public void PackWithoutManifestIsRejected() =>
        Assert.Equal("no-manifest", Assert.Throws<SkinFormatException>(() => SkinPack.Open(Write(Doc(), Files(), manifest: false))).Code);

    // A standing humanoid skeleton (game axes: +X is the body's right), canonical joint -> (bone, position).
    static readonly (string Joint, string Bone, float X, float Y)[] Skeleton =
    {
        ("hip", "Hips", 0, 1), ("spine0", "Spine", 0, 1.1f), ("spine1", "Chest", 0, 1.25f), ("neck", "Neck", 0, 1.5f), ("head", "Head", 0, 1.6f),
        ("leftShoulder", "L_Shoulder", -0.05f, 1.45f), ("leftUpperArm", "L_Arm", -0.2f, 1.45f), ("leftLowerArm", "L_Forearm", -0.45f, 1.45f), ("leftHand", "L_Hand", -0.7f, 1.45f),
        ("rightShoulder", "R_Shoulder", 0.05f, 1.45f), ("rightUpperArm", "R_Arm", 0.2f, 1.45f), ("rightLowerArm", "R_Forearm", 0.45f, 1.45f), ("rightHand", "R_Hand", 0.7f, 1.45f),
        ("leftUpperLeg", "L_Thigh", -0.1f, 1), ("leftLowerLeg", "L_Shin", -0.1f, 0.55f), ("leftFoot", "L_Foot", -0.1f, 0.1f),
        ("rightUpperLeg", "R_Thigh", 0.1f, 1), ("rightLowerLeg", "R_Shin", 0.1f, 0.55f), ("rightFoot", "R_Foot", 0.1f, 0.1f),
    };

    static string Sha(byte[] b) => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(b)).ToLowerInvariant();

    // A backend method as the editor calls it.
    static System.Text.Json.Nodes.JsonNode Backend(string method, object args) =>
        JsonSerializer.SerializeToNode(ForgeSkin.Backend.Methods.Call(method, JsonSerializer.SerializeToNode(args, ForgeSkin.Backend.Program.Json)!.AsObject(), 1), ForgeSkin.Backend.Program.Json)!;

    // A character pack: the descriptor (ImportedModels format 2) with a hair strand under the head, its mesh and texture.
    // A 4x4 opaque PNG.
    static readonly byte[] Png4 = ForgeSkin.Backend.Images.FromRgba(4, 4, [.. Enumerable.Range(0, 64).Select(i => (byte)(i % 4 == 3 ? 255 : i * 4))])
        .Encode(SkiaSharp.SKEncodedImageFormat.Png, 100).ToArray();

    // A format-2 mesh of one triangle (normals up, every vertex on bone 0) whose indices are `indices`.
    static byte[] CharacterMesh(params uint[] indices)
    {
        var mesh = new byte[16 + 3 * 32 + 3 * 4 + 3 * 24];
        BitConverter.GetBytes(0x48534D46u).CopyTo(mesh, 0); // FMSH
        BitConverter.GetBytes(2u).CopyTo(mesh, 4);
        BitConverter.GetBytes(3u).CopyTo(mesh, 8);
        BitConverter.GetBytes(3u).CopyTo(mesh, 12);
        for (int v = 0; v < 3; v++) BitConverter.GetBytes(1f).CopyTo(mesh, 16 + v * 32 + 16);
        for (int i = 0; i < 3; i++) BitConverter.GetBytes(indices[i]).CopyTo(mesh, 16 + 3 * 32 + i * 4);
        for (int v = 0; v < 3; v++) BitConverter.GetBytes(1f).CopyTo(mesh, 16 + 3 * 32 + 3 * 4 + v * 24 + 8);
        return mesh;
    }

    static (SkinDocument, Dictionary<string, byte[]>) Character(byte[]? mesh = null)
    {
        mesh ??= CharacterMesh(0, 1, 2);
        var bones = Skeleton.Select(s => (s.Bone, s.X, s.Y)).Concat(new[] { ("Hair1", 0f, 1.65f), ("Hair2", 0f, 1.5f) })
            .Select((b, i) => new { name = b.Item1, parent = i == 0 ? -1 : 0, rest = new float[] { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, b.Item2, b.Item3, 0, 1 } });
        var descriptor = JsonSerializer.Serialize(new
        {
            format = 2,
            mesh = new { sha256 = Sha(mesh), vertices = 3, indices = 3 },
            submeshes = new[] { new { start = 0, count = 3, material = 0 } },
            materials = new[] { new { name = "Body", baseColor = new[] { 1f, 1, 1, 1 }, texture = 0 } },
            textures = new[] { new { sha256 = Sha(Png4), width = 4, height = 4 } },
            skin = new { bones },
        });
        var doc = new SkinDocument
        {
            Id = "person-test",
            Target = new SkinTarget { Weapon = CharacterSkin.Target },
            Character = new CharacterSkin
            {
                Model = new CharacterModelFiles { Descriptor = "character/model.json", Mesh = "character/model.forgemesh", Textures = { "character/t0.png" } },
                Bones = Skeleton.ToDictionary(s => s.Joint, s => s.Bone),
                Springs = new CharacterSprings
                {
                    Chains = { new SpringChain { Id = "hair", Kind = SpringKind.LongHair, Anchor = "Head", Strands = { new() { "Hair1", "Hair2" } }, Damping = 0.5f } },
                    Capsules = { new SpringCapsule { Joint = "head", Radius = 0.1f } },
                },
                Materials = { new CharacterMaterial { Name = "Body", Shader = CharacterMaterial.Toon } },
            },
            PlayerColors = [new PlayerColor { Id = "suit", Default = [1, 1, 1], Slots = { new ColorSlot { Kind = ColorSlotKind.Tint, Target = "Body" } } }],
        };
        return (doc, new Dictionary<string, byte[]> { ["character/model.json"] = System.Text.Encoding.UTF8.GetBytes(descriptor), ["character/model.forgemesh"] = mesh, ["character/t0.png"] = Png4 });
    }

    // The character format (Core/Character.cs) through the pack, the descriptor and its files, the bone map against the skeleton and the
    // pose links ForgeCore copies with, and the character slot of a teammate's look; a deliberately broken one per check is caught.
    [Fact]
    public void CharacterPack()
    {
        var (doc, files) = Character();
        using (var pack = SkinPack.Open(Write(doc, files)))
        {
            var person = pack.Manifest.Character!;
            Assert.Equal(CharacterSkin.Target, pack.Manifest.Target.Key());
            var model = ForgeVisual.ImportedModelDescriptor.Parse(System.Text.Encoding.UTF8.GetString(pack.ReadBytes(person.Model.Descriptor)), out var failure)!;
            Assert.True(model != null, failure.ToString());
            Assert.Null(CharacterRig.Matches(model, pack.ReadBytes(person.Model.Mesh), [pack.ReadBytes("character/t0.png")]));
            Assert.Equal("", CharacterRig.Check(person, model));
            var links = ForgeVisual.HumanRig.Links(CharacterRig.Joints(person));
            Assert.Equal(ForgeVisual.ClipRig.Count, links.Length);
            Assert.Equal("L_Hand", links[13].Model);
            Assert.Equal(0.5, person.Springs.Chains[0].Spec().Damping, 6);
            // A chain without joint limits (an older pack) bends by its preset; one with the source model's limits keeps each bone's own
            // (a cone of 0: it keeps its bound bend; a hinge off centre: a joint free one way about one axis), and they travel with the
            // pack, a plain cone still as its bare number.
            Assert.Null(person.Springs.Chains[0].Limit(0, 1));
            var limited = SkinJson.Read(SkinJson.Write(pack.Manifest));
            limited.Character!.Springs.Chains[0].Limits = [[new SpringLimit(), new SpringLimit { Angle = 25, Hinge = true, Centre = [0, -0.9f, 0.4f], Axis = [1, 0, 0] }]];
            var json = SkinJson.Write(limited);
            var written = System.Text.Json.JsonDocument.Parse(json).RootElement.GetProperty("character").GetProperty("springs").GetProperty("chains")[0].GetProperty("limits")[0];
            Assert.Equal((System.Text.Json.JsonValueKind.Number, System.Text.Json.JsonValueKind.Object), (written[0].ValueKind, written[1].ValueKind));
            var limits = SkinJson.Read(json).Character!.Springs.Chains[0];
            var (keep, hinge) = (limits.Limit(0, 0)!.Value, limits.Limit(0, 1)!.Value);
            Assert.Equal((ForgeVisual.ChainLimitKind.Cone, 0.0), (keep.Kind, keep.Angle));
            Assert.Equal((ForgeVisual.ChainLimitKind.Hinge, 25.0, -0.9, 1.0), (hinge.Kind, hinge.Angle, Math.Round(hinge.CentreY, 4), hinge.AxisX));

            // The skeleton with its sides swapped is no longer refused (a creature's sides need not match), but the editor's check still
            // notes it for the author; a mesh other than the descriptor's is caught.
            var swapped = SkinJson.Read(SkinJson.Write(pack.Manifest)).Character!;
            (swapped.Bones["leftUpperLeg"], swapped.Bones["rightUpperLeg"]) = (swapped.Bones["rightUpperLeg"], swapped.Bones["leftUpperLeg"]);
            (swapped.Bones["leftLowerLeg"], swapped.Bones["rightLowerLeg"]) = (swapped.Bones["rightLowerLeg"], swapped.Bones["leftLowerLeg"]);
            (swapped.Bones["leftFoot"], swapped.Bones["rightFoot"]) = (swapped.Bones["rightFoot"], swapped.Bones["leftFoot"]);
            Assert.Equal("", CharacterRig.Check(swapped, model));
            var at = Skeleton.ToDictionary(s => s.Bone, s => new double[] { s.X, s.Y, 0 });
            var noted = Backend("character.check", new { joints = swapped.Bones.ToDictionary(b => b.Key, b => at[b.Value]) });
            Assert.Contains(noted["notes"]!.AsArray(), n => (string)n!["kind"]! == "sides");
            Assert.Empty(noted["missing"]!.AsArray());
            Assert.NotNull(CharacterRig.Matches(model, [.. files["character/model.forgemesh"].Take(16), .. Enumerable.Repeat((byte)1, 180)], [Png4]));

            // A creature with one arm, no neck, one shin and no fingers is a character all the same: only the hip is required. The plugin's
            // links leave the parts without a bone out and point past them (the thigh at the foot, the chest at the head), the arm that
            // is whole still reaches, and a model without both upper arms wears no first-person arms.
            var creature = SkinJson.Read(SkinJson.Write(pack.Manifest)).Character!;
            foreach (var joint in new[] { "leftShoulder", "leftUpperArm", "leftLowerArm", "leftHand", "neck", "rightLowerLeg" }) creature.Bones.Remove(joint);
            Assert.Equal("", CharacterRig.Check(creature, model));
            var pose = CharacterRig.Links(creature, model);
            var unposed = ForgeVisual.HumanRig.Unposed(pose);
            Assert.Equal(7 + ForgeVisual.PoseFingers.Count, unposed.Length); // the six, the upper chest the skeleton never had, every finger
            Assert.Contains("leftHand", unposed);
            Assert.DoesNotContain("rightHand", unposed);
            Assert.Equal((6, 19), (pose[4].Toward, pose[8].Toward));
            Assert.Empty(CharacterRig.Arms(creature, model));
            Assert.NotEmpty(CharacterRig.Arms(person, model));
            var taken = Backend("character.check", new { joints = creature.Bones.ToDictionary(b => b.Key, b => at[b.Value]) });
            Assert.Equal((false, true, false), ((bool)taken["reach"]!["left"]!, (bool)taken["reach"]!["right"]!, (bool)taken["arms"]!));
            // Two joints on one point give each other no direction: the forearm resting on the upper arm, that one points at the hand.
            var folded = Skeleton.ToDictionary(s => s.Joint, s => s.Joint == "rightLowerArm" ? new System.Numerics.Vector3(0.2f, 1.45f, 0) : new System.Numerics.Vector3(s.X, s.Y, 0));
            var rest = ForgeVisual.ClipRig.Names.Select(n => folded.GetValueOrDefault(n)).ToArray();
            Assert.Equal(17, ForgeVisual.HumanRig.Links(CharacterRig.Joints(person), rest)[15].Toward);
        }

        // The editor's export: the converted model's files on disk built into a pack (PackBuilder) and a skin mod (ModExport), the pack
        // read back as the plugin reads it, its texture compressed for the way the material reads it (the descriptor naming the DDS; one
        // compressed for another use is refused), the model licence's credit carried into the mod's README; a bone map the skeleton lacks is refused.
        var dir = Directory.CreateTempSubdirectory("forgeskin-character-").FullName;
        try
        {
            SkinDocument OnDisk()
            {
                var (project, _) = Character();
                foreach (var (name, bytes) in files)
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(Path.Combine(dir, name))!);
                    File.WriteAllBytes(Path.Combine(dir, name), bytes);
                }
                var m = project.Character!.Model;
                (m.Descriptor, m.Mesh, m.Textures) = (Path.Combine(dir, m.Descriptor), Path.Combine(dir, m.Mesh), m.Textures.Select(x => Path.Combine(dir, x)).ToList());
                project.Character.Picture = Path.Combine(dir, "character/t0.png");
                project.Editor = new() { ["credit"] = JsonSerializer.SerializeToElement("\"Person\" by Someone (https://creativecommons.org/licenses/by/4.0/)") };
                return project;
            }
            var packPath = Path.Combine(dir, "person.forgeskin");
            ForgeSkin.Backend.PackBuilder.Build(OnDisk(), Path.Combine(dir, "person.forgeskinproj"), packPath, [], [], -1);
            using (var pack = SkinPack.Open(packPath))
            {
                ForgeSkin.Backend.PackBuilder.CheckCharacter(pack);
                Assert.Equal(("character/model.json", "character/t0.dds", "character/picture.png"), (pack.Manifest.Character!.Model.Descriptor, pack.Manifest.Character.Model.Textures[0], pack.Manifest.Character.Picture));
                Assert.Equal(Png4, pack.ReadBytes("character/picture.png"));
                var built = ForgeVisual.ImportedModelDescriptor.Parse(System.Text.Encoding.UTF8.GetString(pack.ReadBytes("character/model.json")), out _)!;
                var dds = ForgeVisual.Dds.TryRead(pack.ReadBytes("character/t0.dds"), false, false, out var why);
                Assert.True(dds is { Width: 4, Height: 4, Alpha: false, Srgb: true }, why);
                var numbers = ForgeSkin.Backend.Precompress.Encode(Png4, TextureChannel.MetallicSmoothness, "t0")!;
                Assert.False(built.CheckFiles(pack.ReadBytes("character/model.forgemesh"), [numbers], out var refused));
                Assert.Equal("imported-model-texture-decode-failed", refused.Code);
                Assert.Null(pack.Manifest.Editor);
            }
            // 搬到我的作品: the pack back as a work, its converted model unpacked beside it with the match kept, that builds a pack the
            // plugin reads again; a name the author's works already use gets a number.
            string name;
            using (var pack = SkinPack.Open(packPath)) name = pack.Manifest.Name;
            var moved = JsonSerializer.SerializeToNode(ForgeSkin.Backend.Projects.Adopt(packPath, Path.Combine(dir, "works"), [name], (_, _, _) => null, _ => new Dictionary<string, string>()))!;
            Assert.Equal(["compressed", "source"], moved["lost"]!.AsArray().Select(n => (string)n!));
            Assert.Equal($"{name} 2", (string)moved["name"]!);
            Assert.Equal(Png4, File.ReadAllBytes((string)moved["picture"]!));
            var work = ForgeSkin.Backend.Projects.Load((string)moved["path"]!, []);
            Assert.Equal(OnDisk().Character!.Bones, work.Character!.Bones);
            ForgeSkin.Backend.PackBuilder.Build(work, (string)moved["path"]!, Path.Combine(dir, "again.forgeskin"), [], [], -1);
            using (var again = SkinPack.Open(Path.Combine(dir, "again.forgeskin"))) ForgeSkin.Backend.PackBuilder.CheckCharacter(again);
            var icon = Path.Combine(dir, "icon.png");
            using (var image = SkiaSharp.SKImage.FromBitmap(new SkiaSharp.SKBitmap(8, 8))) File.WriteAllBytes(icon, image.Encode(SkiaSharp.SKEncodedImageFormat.Png, 100).ToArray());
            var modPath = Path.Combine(dir, "Person_Test.zip");
            ForgeSkin.Backend.ModExport.Export([packPath], modPath, "Person_Test", "1.0.0", "", icon, "forgeskin", false, () => [], _ => new());
            using (var mod = ZipFile.OpenRead(modPath))
            {
                Assert.NotNull(mod.GetEntry("person.forgeskin"));
                using var readme = new StreamReader(mod.GetEntry("README.md")!.Open());
                Assert.Contains("- \"Person\" by Someone (https://creativecommons.org/licenses/by/4.0/)", readme.ReadToEnd());
            }
            var misfit = OnDisk();
            misfit.Character!.Bones["head"] = "NoSuchBone";
            Assert.Equal("bad-character-rig", Assert.Throws<SkinFormatException>(() => ForgeSkin.Backend.PackBuilder.Build(misfit, Path.Combine(dir, "misfit.forgeskinproj"), Path.Combine(dir, "misfit.forgeskin"), [], [], -1)).Code);
            // A skin for no gear or item (older editors made sight, magazine, light and ammo skins for every gear) is refused.
            var forNoGear = new SkinDocument { Id = "sight-only", Name = "sight only" };
            Assert.Equal("no-gear-target", Assert.Throws<ForgeSkin.Backend.BackendException>(() => ForgeSkin.Backend.PackBuilder.Build(forNoGear, Path.Combine(dir, "sight.forgeskinproj"), Path.Combine(dir, "sight.forgeskin"), [], [], -1)).Code);
        }
        finally
        {
            Directory.Delete(dir, true);
        }

        // A mesh the descriptor names by its own hash but that the game could not build (an index past the vertices): the export
        // read-back refuses it as the game's build would (ForgeCore's one file check), not only on a hash.
        var (_, past) = Character(CharacterMesh(0, 1, 7));
        var pastModel = ForgeVisual.ImportedModelDescriptor.Parse(System.Text.Encoding.UTF8.GetString(past["character/model.json"]), out _)!;
        Assert.Contains("imported-model-mesh-invalid", CharacterRig.Matches(pastModel, past["character/model.forgemesh"], [Png4]));

        // The character's slot of a look travels and comes back.
        var look = new Look { Character = new LookSkin { Skin = Look.SkinNumber(doc.Id), Hash = 42, Pack = "author-people" } };
        Look.Tweaks(doc, new Dictionary<string, float[]> { ["suit"] = [0, 0, 1] }, look.Character.Tweaks);
        var back = Look.Decode(look.Encode())!;
        Assert.Equal(LookFit.Fits, Look.Fit(back.Character!, doc, 42, out var shown, out _));
        Assert.Equal(new[] { 0f, 0, 1 }, shown!["suit"]);

        // Whose character a teammate wears here: their own pick first (installed or not), then this player's pick for their slot, then
        // the original person; a look without a character, or none at all (no ForgeSkin), leaves it to the slot's pick.
        Assert.Equal(CharacterFrom.Theirs, Look.CharacterSource(back, localPick: true));
        Assert.Equal(CharacterFrom.Local, Look.CharacterSource(new Look(), localPick: true));
        Assert.Equal(CharacterFrom.Local, Look.CharacterSource(null, localPick: true));
        Assert.Equal(CharacterFrom.Original, Look.CharacterSource(null, localPick: false));

        foreach (var (code, breakIt) in new (string, Action<SkinDocument>)[]
        {
            ("bad-character-bones", d => d.Character!.Bones.Remove("hip")),
            ("bad-character-spring", d => d.Character!.Springs.Chains[0].Weight = 9),
            ("bad-character-spring", d => d.Character!.Springs.Chains[0].Limits = [[new SpringLimit { Angle = 10 }]]),
            ("bad-character-target", d => d.Target.GearId = 45),
        })
        {
            var (broken, brokenFiles) = Character();
            breakIt(broken);
            Assert.Equal(code, Assert.Throws<SkinFormatException>(() => SkinPack.Open(Write(broken, brokenFiles)).Dispose()).Code);
        }
    }

    // The inspect motions (PLAN §4.14), as the plugin reads them: its table, then every motion file it ships. Main path: each motion
    // starts and ends in the hold the game has the gun in (the gun, both hands, every part at rest, no finger shape) whatever that
    // hold is, and moves the gun in between; a gun of the table finds its motions by its kind or its own id, and a gun the table does
    // not name is of no kind. Rejection: a motion file that does not end on the game's hold, and one for a kind no gun is of, are
    // refused with the fault named. Detection: a wrist written beyond the arm's reach stops at full reach, a part held in that hand
    // goes with the drawn wrist, and the audit reports the arm-reach fault.
    [Fact]
    public void InspectMotions()
    {
        var core = Path.Combine(Repo(), "Mods/ForgeSkin/Core");
        var set = new InspectSet();
        set.ReadTable(File.ReadAllText(Path.Combine(core, "inspect-table.json")));
        foreach (var file in Directory.EnumerateFiles(Path.Combine(core, "inspect"), "*.json")) set.Add(Path.GetFileNameWithoutExtension(file), File.ReadAllText(file));
        Assert.NotEmpty(set.Clips);

        // Loaded lazily as the plugin does (the start of each file, then a gun's motions on equip), every gun finds the pool it finds
        // when every file is read, and nothing else is read; equipping another gun lets the first one's go.
        var lazy = new InspectSet();
        lazy.ReadTable(File.ReadAllText(Path.Combine(core, "inspect-table.json")));
        foreach (var file in Directory.EnumerateFiles(Path.Combine(core, "inspect"), "*.json"))
            lazy.AddLazy(Path.GetFileNameWithoutExtension(file), File.ReadAllText(file)[..Math.Min(2048, (int)new FileInfo(file).Length)], () => File.ReadAllText(file));
        Assert.Empty(lazy.Clips);
        foreach (var gear in new uint[] { 3, 53, 6 })
        {
            var kind = lazy.Kind(gear) ?? InspectSet.Item;
            lazy.Equip(gear, kind);
            var fallback = lazy.Look(0, null)!.Id;   // (equipped with every gun)
            Assert.Equal(set.For(gear, kind).Select(c => c.Id).Where(id => id != fallback), lazy.Clips.Select(c => c.Id).Where(id => id != fallback).Order(StringComparer.Ordinal));
        }

        var live = new InspectLive
        {
            GunAt = new(0.11f, -0.14f, 0.42f), Gun = Quaternion.CreateFromYawPitchRoll(0.1f, -0.05f, 0.02f),
            GripAt = new(0.12f, -0.2f, 0.36f), Grip = Quaternion.CreateFromYawPitchRoll(0.3f, 0.2f, -1.2f),
            OffAt = new(-0.05f, -0.16f, 0.5f), Off = Quaternion.CreateFromYawPitchRoll(-0.4f, 0.1f, 1.3f),
            GripShoulder = new(0.2f, -0.25f, -0.1f), OffShoulder = new(-0.2f, -0.25f, -0.1f), GripElbow = new(0.35f, -0.45f, 0.1f), OffElbow = new(-0.35f, -0.45f, 0.2f),
        };
        var frame = new InspectFrame();
        Span<float> shape = stackalloc float[InspectClip.FingerValues], shares = stackalloc float[5];
        foreach (var clip in set.Clips)
        {
            var bind = new InspectBind { GripIn = new(0f, -0.05f, -0.08f), Pivot = new Vector3[clip.Parts.Length], Under = [.. Enumerable.Repeat(-1, clip.Parts.Length)] };
            var moved = 0f;
            for (var t = 0f; t < clip.Seconds; t += 1f / 30f)
            {
                clip.GunAt(t, bind, live.GunAt, live.Gun, out var at, out _);
                moved = MathF.Max(moved, Vector3.Distance(at, live.GunAt));
            }
            Assert.True(moved > 0.01f, $"{clip.Id}: the gun moves {moved} m at most");
            foreach (var t in new[] { 0f, clip.Seconds })
            {
                clip.GunAt(t, bind, live.GunAt, live.Gun, out var at, out var turn);
                Assert.True(Vector3.Distance(at, live.GunAt) < 1e-5f && MathF.Abs(Quaternion.Dot(turn, live.Gun)) > 0.999999f, $"{clip.Id} at {t}: the gun is not in the game's hold");
                clip.Pose(t, bind, live, frame);
                Assert.True(Vector3.Distance(frame.GripAt, live.GripAt) < 1e-5f && MathF.Abs(Quaternion.Dot(frame.Grip, live.Grip)) > 0.999999f, $"{clip.Id} at {t}: the grip hand is not the game's");
                Assert.True(Vector3.Distance(frame.OffAt, live.OffAt) < 1e-5f && MathF.Abs(Quaternion.Dot(frame.Off, live.Off)) > 0.999999f, $"{clip.Id} at {t}: the off hand is not the game's");
                for (var p = 0; p < clip.Parts.Length; p++)
                    Assert.True(frame.PartMove[p].Length() < 1e-5f && MathF.Abs(frame.PartTurn[p].W) > 0.999999f, $"{clip.Id} at {t}: part {clip.Parts[p].Name} is not at rest");
                foreach (var right in new[] { true, false })
                {
                    clip.Fingers(right, t, shape, shares);
                    Assert.True(shares.ToArray().All(s => s == 0f), $"{clip.Id} at {t}: a finger is not the game's");
                }
            }
        }

        // A knife finds the motions written for it; a tool, the items'; a gun the table does not name is of no kind.
        Assert.Equal("knife", set.Kind(53));
        Assert.Contains(set.For(53, "knife"), c => c.Id == "knife-look-53");
        Assert.DoesNotContain(set.For(53, "knife"), c => c.Id == "knife-look-68");
        Assert.Contains(set.For(0, InspectSet.Item), c => c.Id == "item-look-release");
        Assert.Equal("item-look-release", set.Look(0, null)!.Id);
        Assert.Equal("item-look-release-6", Assert.Single(set.For(6, InspectSet.Item)).Id);
        foreach (var gear in new uint[] { 3, 4, 5, 9, 13, 14, 15, 16, 53, 54, 55 })
        {
            var kind = set.Kind(gear)!;
            Assert.Contains(set.Look(gear, kind)!, set.For(gear, kind));
        }
        Assert.Null(set.Kind(9999));

        foreach (var gear in new uint[] { 3, 15, 47, 63 })
        {
            var kind = Assert.IsType<string>(set.Kind(gear));
            var once = Assert.Single(set.For(gear, kind), c => c.Id == $"handgun-spin-{gear}");
            Assert.Null(once.Repeat);
            Assert.Equal(5.15f, once.Seconds, 4);
            var spin = Assert.Single(set.For(gear, kind), c => c.Id == $"handgun-infinite-spin-{gear}");
            Assert.True(spin.Repeat.HasValue);
            Assert.Equal(0.9f, spin.InterruptSeconds);
            Assert.Equal(0.15f, once.InterruptSeconds);
            var (from, to) = spin.Repeat.Value;
            Assert.Equal(0.6f, from);
            Assert.Equal(2.7f, to);
            var bind = new InspectBind { GripIn = new(0f, -0.05f, -0.08f) };
            spin.GunAt(from, bind, live.GunAt, live.Gun, out var first, out var firstTurn);
            spin.GunAt(to, bind, live.GunAt, live.Gun, out var last, out var lastTurn);
            Assert.True(Vector3.Distance(first, last) < 1e-5f);
            Assert.True(MathF.Abs(Quaternion.Dot(firstTurn, lastTurn)) > 0.999999f);

            // At 120 Hz every stored interval keeps turning at an even speed, including both changes of axis: the spin never slows
            // toward a stop (the owner's rule for the infinite spin).
            var previousTurn = firstTurn;
            var steps = (int)MathF.Round((to - from) * 120f);
            var angles = new List<float>();
            for (var step = 1; step <= steps; step++)
            {
                var t = step == steps ? to : from + step / 120f;
                spin.GunAt(t, bind, live.GunAt, live.Gun, out _, out var turn);
                angles.Add(2f * MathF.Acos(Math.Clamp(MathF.Abs(Quaternion.Dot(previousTurn, turn)), 0f, 1f)) * 180f / MathF.PI);
                previousTurn = turn;
            }
            var mean = angles.Average();
            Assert.True(mean > 3f, $"handgun-infinite-spin-{gear} turns {mean:F2} deg per 120 Hz step");
            Assert.All(angles, a => Assert.InRange(a, 0.85f * mean, 1.15f * mean));
            Assert.Equal(from, spin.TimeAt(to), 4);
            Assert.Equal(from + 0.1f, spin.TimeAt(to + 2f * (to - from) + 0.1f), 4);
        }
        // The machine pistol (29), the auto pistol (45) and the burst pistol (67) only look left and right: no turned-over or infinite spin.
        foreach (var gear in new uint[] { 29, 45, 67 }) Assert.DoesNotContain(set.For(gear, "pistol"), c => c.Id.StartsWith("handgun-"));
        Assert.Contains(set.For(15, "revolver"), c => c.Id == "revolver-cylinder-15");
        Assert.Contains(set.For(47, "revolver"), c => c.Id == "revolver-break-47");
        foreach (var (id, ammo) in new[] { ("revolver-cylinder-15", "a_RevolverMag"), ("revolver-break-47", "a_Mag") })
        {
            var motion = set.Find(id)!;
            var cartridge = Array.FindIndex(motion.Parts, p => p.Name == ammo);
            var drum = Array.FindIndex(motion.Parts, p => p.Name == "a_Drum");
            Assert.Equal(drum, motion.Parts[cartridge].Follow);
            Assert.Empty(motion.Moves[cartridge]);
            var bind = new InspectBind { Pivot = [new(0f, -0.008f, 0.061f), new(0f, 0.02f, 0.032f), new(0f, 0.022f, 0.01f)],
                Under = [-1, 0, -1] };
            for (var f = 0; f <= 279; f++)
            {
                motion.Pose(f / 60f, bind, live, frame);
                Assert.Equal(frame.PartTurn[drum], frame.PartTurn[cartridge]);
                Assert.Equal(frame.PartMove[drum], frame.PartMove[cartridge]);
            }
        }
        Assert.Contains(set.For(67, "pistol"), c => c.Id == "pistol-pass-67");
        set.Override("""{ "disabled": ["pistol-pass-67"] }""");
        Assert.DoesNotContain(set.For(67, "pistol"), c => c.Id == "pistol-pass-67");

        const string good = """{ "kinds": ["pistol"], "gun": [{ "t": 0 }, { "t": 0.5, "pos": [0.1, -0.1, 0.4], "rot": [0, 0, 0, 1] }, { "t": 1 }] }""";
        set.Add("test-good", good);
        Assert.Contains("starts and ends", Assert.Throws<FormatException>(() => set.Add("test-open", good.Replace(""", { "t": 1 }""", ""))).Message);
        Assert.Contains("kind crossbow", Assert.Throws<FormatException>(() => set.Add("test-kind", good.Replace("pistol", "crossbow"))).Message);
        // A loop keeps wrapping. A kind's pace and disabled motions can be overridden on this machine.
        var round = set.Add("test-loop", good.Replace("""{ "t": 1 }] }""", """{ "t": 1 }], "loop": [0.25, 0.75] }"""));
        Assert.Equal(0.5f, round.TimeAt(1.0f), 4);
        Assert.Equal(1.0f, set.Find("test-good")!.TimeAt(2.0f), 4);
        Assert.Contains(set.For(45, "pistol"), c => c.Id == "test-good");
        set.Override("""{ "disabled": ["test-good"], "pace": { "pistol": 1.5 } }""");
        Assert.DoesNotContain(set.For(45, "pistol"), c => c.Id == "test-good");
        Assert.Equal(1.5f, set.Pace("pistol"));
        Assert.Equal(1f, set.Pace("rifle"));
        Assert.Contains("kind crossbow", Assert.Throws<FormatException>(() => set.Override("""{ "pace": { "crossbow": 2 } }""")).Message);
        Assert.Null(set.Find("test-open"));
        Assert.Null(set.Find("test-kind"));

        // "per": one gun plays the same motion with its gun keys and a hand's keys of one frame shifted and a finger replaced;
        // every other gun plays the file as written, and both leave and come back to the game's hold.
        const string shared = """
            { "kinds": ["pistol"],
              "gun": [{ "t": 0 }, { "t": 0.5, "pos": [0.1, -0.1, 0.4], "rot": [0, 0, 0, 1] }, { "t": 1 }],
              "off": [{ "t": 0 }, { "t": 0.5, "in": "gun", "pos": [0, 0, 0.1], "rot": [0, 0, 0, 1], "fingers": { "index": [0.2, 0.2, 0.2], "thumb": [0.1, 0.1, 0.1] } }, { "t": 1 }],
              "per": { "45": { "fov": 50, "gun": { "pos": [0, 0, 0.05] }, "off": { "gun": { "pos": [0, 0.02, 0], "fingers": { "index": [0.9, 0.8, 0.7] } } } } } }
            """;
        var both = set.Add("test-per", shared);
        Assert.Same(both, both.For(29));
        var own = both.For(45);
        Assert.Equal((both.Number, both.Seconds), (own.Number, own.Seconds));
        Assert.Equal(MathF.Tan(25f * MathF.PI / 180f), own.TanHalf, 5);
        var still = new InspectBind();
        both.GunAt(0.5f, still, live.GunAt, live.Gun, out var wide, out _);
        own.GunAt(0.5f, still, live.GunAt, live.Gun, out var near, out _);
        Assert.True(Vector3.Distance(near - wide, new Vector3(0f, 0f, 0.05f)) < 1e-5f);
        var (a, b) = (new InspectFrame(), new InspectFrame());
        both.Pose(0.5f, still, live, a);
        own.Pose(0.5f, still, live, b);
        Assert.True(Vector3.Distance(b.OffAt - a.OffAt, Vector3.Transform(new Vector3(0f, 0.02f, 0f), live.Gun)) < 1e-5f);
        own.Fingers(false, 0.5f, shape, shares);
        Assert.Equal((0.9f, 0.1f), (shape[3], shape[0]));
        own.GunAt(0f, still, live.GunAt, live.Gun, out var start, out _);
        Assert.True(Vector3.Distance(start, live.GunAt) < 1e-5f);
        Assert.Contains("no key of the off track", Assert.Throws<FormatException>(() => set.Add("test-per-view", shared.Replace("""{ "gun": { "pos": [0, 0.02, 0]""", """{ "view": { "pos": [0, 0.02, 0]"""))).Message);

        var reach = InspectClip.Parse("reach", """
            {"gear":[12],"gun":[{"t":0},{"t":2}],
             "off":[{"t":0},{"t":1,"in":"hold","pos":[0,0,1],"rot":[0,0,0,1]},{"t":2}],
             "parts":{"mag":{"nodes":["@mag"]}},
             "move":{"mag":[{"t":0},{"t":1,"in":"off","pos":[0,0.03,0],"rot":[0,0,0,1]},{"t":2}]}}
            """);
        var reachBind = new InspectBind { Pivot = [new(0, 0.2f, 0)], Under = [-1] };
        var reachLive = new InspectLive { Gun = Quaternion.Identity, Grip = Quaternion.Identity, Off = Quaternion.Identity,
            OffElbow = Vector3.UnitY, OffLengths = new(0.25f, 0.25f) };
        var reachFrame = new InspectFrame();
        reach.Pose(1f, reachBind, reachLive, reachFrame);
        Assert.Equal(0.5f, reachFrame.OffBeyond);
        Assert.InRange(reachFrame.OffAt.Length(), 0.4998f, 0.5f);
        var held = Vector3.Transform(reachBind.Pivot[0], reachFrame.PartTurn[0]) + reachFrame.PartMove[0];
        Assert.InRange(Vector3.Distance(held, reachFrame.OffAt + new Vector3(0, 0.03f, 0)), 0f, 1e-6f);
        var audit = new InspectAudit(reach, reachBind);
        audit.Sample(1f, reachLive, reachFrame, 0.5f);
        Assert.Contains(audit.Failures, item => item.Rule == "arm-reach" && item.Track == "off");
    }

    [Fact]
    public void InspectViewTracksHaveFixedEndsAndStayBetweenKeys()
    {
        const string clipJson = """
            {
              "gear": [67], "gun": [{ "t": 0 }, { "t": 2 }],
              "itemFovScale": [{ "t": 0, "scale": 1 }, { "t": 0.5, "scale": 2 }, { "t": 2, "scale": 1 }],
              "placementXY": [{ "t": 0, "xy": [0, 0] }, { "t": 1, "xy": [0.1, -0.2] }, { "t": 2, "xy": [0, 0] }],
              "per": { "67": { "itemFovScale": [{ "t": 0, "scale": 1 }, { "t": 1, "scale": 3 }, { "t": 2, "scale": 1 }] } }
            }
            """;
        var clip = InspectClip.Parse("view", clipJson);
        Assert.Equal(1f, clip.ItemFovScaleAt(0f));
        Assert.Equal(2f, clip.ItemFovScaleAt(0.5f));
        Assert.Equal(1f, clip.ItemFovScaleAt(2f));
        Assert.Equal(3f, clip.For(67).ItemFovScaleAt(1f));
        Assert.Equal(Vector3.Zero, clip.PlacementAt(0f));
        Assert.Equal(new Vector3(0.1f, -0.2f, 0f), clip.For(67).PlacementAt(1f));
        Assert.Equal(Vector3.Zero, clip.PlacementAt(2f));
        var last = 1f;
        for (var i = 1; i <= 240; i++)
        {
            var time = i / 120f;
            var now = clip.ItemFovScaleAt(time);
            Assert.InRange(now, 1f, 2f);
            Assert.True(i <= 60 ? now >= last : now <= last);
            var shift = clip.PlacementAt(time);
            Assert.InRange(shift.X, 0f, 0.1f);
            Assert.InRange(shift.Y, -0.2f, 0f);
            last = now;
        }
        foreach (var json in new[]
        {
            clipJson.Replace("\"scale\": 2", "\"scale\": 0"),
            clipJson.Replace("\"t\": 0.5", "\"t\": 0"),
            clipJson.Replace("\"t\": 0.5", "\"t\": 2.5"),
            clipJson.Replace("\"t\": 2, \"scale\": 1", "\"t\": 2, \"scale\": 0.9"),
            clipJson.Replace("\"t\": 2, \"scale\": 1", "\"t\": 1.9, \"scale\": 1"),
            clipJson.Replace("\"t\": 2, \"xy\": [0, 0]", "\"t\": 2, \"xy\": [0, 1]"),
        })
            Assert.Throws<FormatException>(() => InspectClip.Parse("invalid-view", json));

        var legacy = InspectClip.Parse("legacy", """{ "gear": [67], "gun": [{ "t": 0 }, { "t": 2 }] }""");
        Assert.False(legacy.HasItemFov);
        Assert.False(legacy.HasPlacement);
        Assert.Equal(1f, legacy.ItemFovScaleAt(0.7f));
        Assert.Equal(Vector3.Zero, legacy.PlacementAt(0.7f));
    }


    [Fact]
    public void InspectReferenceLensAndGearListUseFormatLimits()
    {
        var ids = string.Join(",", Enumerable.Range(1, 300)) + ",4294967295,5.0";
        var clip = InspectClip.Parse("large-gear-list", $$"""
            {"gear":[{{ids}}],"fov":170,"gun":[{"t":0},{"t":2}]}
            """);
        Assert.Equal(302, clip.Gears.Length);
        Assert.Contains(uint.MaxValue, clip.Gears);
        Assert.Throws<FormatException>(() => InspectClip.Parse("invalid-lens",
            """{"gear":[1],"fov":180,"gun":[{"t":0},{"t":2}]}"""));
    }

    [Fact]
    public void InspectMeshMeasuresHowFarAPointLiesOffAPart()
    {
        // A round's mesh (a closed cylinder 4 mm across and 4 cm long along z), moved and turned as a part is in a frame.
        const int Sides = 24;
        var points = new List<Vector3>();
        var corners = new List<int>();
        for (var i = 0; i < Sides; i++)
        {
            var a = 2f * MathF.PI * i / Sides;
            points.Add(new(0.004f * MathF.Cos(a), 0.004f * MathF.Sin(a), -0.02f));
            points.Add(new(0.004f * MathF.Cos(a), 0.004f * MathF.Sin(a), 0.02f));
        }
        points.Add(new(0, 0, -0.02f));
        points.Add(new(0, 0, 0.02f));
        for (var i = 0; i < Sides; i++)
        {
            int j = (i + 1) % Sides, lo = 2 * i, hi = 2 * i + 1, lo2 = 2 * j, hi2 = 2 * j + 1;
            corners.AddRange([lo, lo2, hi, hi, lo2, hi2, 2 * Sides, lo2, lo, 2 * Sides + 1, hi, hi2]);
        }
        var round = new InspectSurface(new InspectMesh([.. points], [.. corners]), Vector3.Zero, Quaternion.Identity)
            .Moved(Quaternion.CreateFromAxisAngle(Vector3.UnitY, MathF.PI / 2f), new(0, 0.1f, 0), new(0.2f, 0, 0), Quaternion.Identity);
        // (Turned a quarter about y, the round lies along x through (0.2, 0.1, 0).)
        var middle = new Vector3(0.2f, 0.1f, 0);
        Assert.Equal(0.001f, round.Distance(middle + Vector3.UnitY * 0.005f), 1e-4f);
        Assert.Equal(-0.004f, round.Distance(middle), 1e-4f);
        Assert.Equal(0.005f, round.Distance(middle + Vector3.UnitX * 0.025f), 1e-4f);
        // The same mesh wound inside out measures the same.
        for (var k = 0; k < corners.Count; k += 3) (corners[k + 1], corners[k + 2]) = (corners[k + 2], corners[k + 1]);
        Assert.Equal(-0.004f, new InspectMesh([.. points], [.. corners]).Signed(Vector3.Zero), 1e-4f);
        // The clip's summary keeps each run of rows a tip lies outside 0 to 1 mm, and nothing for a tip that lies within it; and each
        // run the hand lies inside the part anywhere.
        float[] Tips(float thumb) => [thumb, 0.0005f, float.NaN, float.NaN, float.NaN, MathF.Min(thumb, 0.0005f)];
        var spans = InspectTrace.ContactSpans([(0, 0f, true, Tips(0.0005f)), (1, 0.1f, true, Tips(0.003f)), (2, 0.2f, true, Tips(0.004f)),
            (3, 0.3f, true, Tips(0.0002f)), (4, 0.4f, true, Tips(-0.002f))]);
        Assert.Equal([("thumb", 1, 2), ("thumb", 4, 4), ("hand", 4, 4)], spans.Select(s => (s.Finger, s.FirstRow, s.LastRow)));
        Assert.Equal(3f, spans[0].NearestMm, 1e-3f);
        Assert.Equal(-2f, spans[1].FarthestMm, 1e-3f);
    }
    [Fact]
    public void RelativeInspectHandsFollowTheLiveHoldAndKeepTheOwnEndpoints()
    {
        const string json = """
            {
              "gear": [67], "interpolation": "linear",
              "gun": [{ "t": 0 }, { "t": 1, "in": "hold", "pos": [0.1, -0.02, 0], "rot": [0, 0, 0, 1] }, { "t": 2 }],
              "grip": [{ "t": 0 }, { "t": 1, "in": "hold", "pos": [0, 0.02, 0], "rot": [0, 0, 0, 1], "elbow": [0.03, 0, 0] }, { "t": 2 }],
              "itemFovScale": [{ "t": 0, "scale": 1 }, { "t": 2, "scale": 1 }]
            }
            """;
        var motion = InspectClip.Parse("relative", json);
        var bind = new InspectBind { GripIn = new(0.02f, -0.07f, -0.2f) };
        var live = new InspectLive
        {
            GunAt = new(0.043f, -0.15f, 0.52f), Gun = Quaternion.CreateFromAxisAngle(Vector3.UnitY, 0.2f),
            GripAt = new(0.07f, -0.22f, 0.32f), Grip = Quaternion.CreateFromAxisAngle(Vector3.UnitZ, MathF.PI / 2),
            GripElbow = new(0.18f, -0.36f, 0.29f),
        };
        var pose = new InspectFrame();
        motion.GunAt(1, bind, live.GunAt, live.Gun, out var at, out _);
        Assert.InRange(Vector3.Distance(at, live.GunAt + new Vector3(0.1f, -0.02f, 0f)), 0f, 1e-6f);
        motion.Pose(1, bind, live, pose);
        Assert.InRange(Vector3.Distance(pose.GripAt, live.GripAt + Vector3.Transform(new(0, 0.02f, 0), live.Grip)), 0f, 1e-6f);
        Assert.Equal(live.GripElbow + new Vector3(0.03f, 0, 0), pose.GripElbow);
        foreach (var t in new[] { 0f, 2f })
        {
            motion.GunAt(t, bind, live.GunAt, live.Gun, out var position, out var rotation);
            Assert.Equal((live.GunAt, live.Gun), (position, rotation));
            motion.Pose(t, bind, live, pose);
            Assert.Equal(live.GripAt, pose.GripAt);
            Assert.Equal(live.GripElbow, pose.GripElbow);
        }
    }
}
