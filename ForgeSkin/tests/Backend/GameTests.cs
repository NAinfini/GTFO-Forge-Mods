using System.IO.Compression;
using System.Text.Json;
using System.Text.Json.Nodes;
using ForgeSkin.Backend;
using ForgeSkin.Format;
using Xunit;

namespace ForgeSkin.Tests;

// Local-resource layer: needs the installed game, reported as skipped ("not run") without it. The game is read only;
// the data dir is the test output's GTFO_UserData (its cache makes later runs fast) and the profile is a temp folder.
// The game cache is in that data dir too (FORGESKIN_GAME_CACHE overrides it): the machine-wide one is written and pruned
// at the same time by the editor and other checkouts, which would change the catalog and prefab index under a run.
public sealed class GameFactAttribute : FactAttribute
{
    static GameFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("FORGESKIN_GAME_CACHE") is not { Length: > 0 }) Paths.GameCache = Path.Combine(Paths.Data, "game-cache");
    }

    public GameFactAttribute()
    {
        if (!Game.Locate().Found) Skip = "needs local GTFO install, not run";
    }
}

// Local-resource layer: needs the plugin the editor ships, staged in a checkout by build-editor-release.ps1 -PluginOnly.
public sealed class PluginFactAttribute : FactAttribute
{
    public PluginFactAttribute()
    {
        if (Install.ShippedVersion() == null) Skip = "needs the staged plugin (Mods/ForgeSkin/tools/build-editor-release.ps1 -PluginOnly), not run";
    }
}

[Collection("process state")] // with AssetPatchTests: both read Game.Running, which these tests replace
public class GameTests
{
    static JsonNode Call(string method, object? args = null) =>
        JsonSerializer.SerializeToNode(Methods.Call(method, JsonSerializer.SerializeToNode(args ?? new { }, Program.Json)!.AsObject(), 1), Program.Json)!;

    // locate -> catalog -> preview HEL -> pack with an albedo override, an ammo screen and a GLB attachment -> install.
    [GameFact]
    public void MainFlow()
    {
        Assert.True((bool)Call("game.locate")["found"]!);
        var items = Call("catalog.get")["items"]!.AsArray();
        var hel = items.Single(i => (string)i!["id"]! == "auto_pistol")!;
        Assert.Equal(45u, (uint)hel["gearId"]!);
        Assert.Equal(["front", "receiver", "stock", "mag", "flashlight", "ammo_bullet", "ammo_shell"], hel["parts"]!.AsArray().Select(p => (string)p!["id"]!));
        // Melee weapons are catalog gear like guns, with their own part ids and offline gear id.
        var hammer = items.Single(i => (string)i!["id"]! == "sledgehammer")!;
        Assert.Equal(("melee", 9u), ((string)hammer["slot"]!, (uint)hammer["gearId"]!));
        Assert.Equal(["melee_head", "melee_neck", "melee_handle", "melee_pommel"], hammer["parts"]!.AsArray().Select(p => (string)p!["id"]!));
        // Items with their own prefabs (packs, consumables, carry items) are one `body` part keyed by their item id.
        var medipack = items.Single(i => (string)i!["id"]! == "medipack")!;
        Assert.Equal(("pack", 102u, "body"), ((string)medipack["slot"]!, (uint)medipack["itemId"]!, (string)medipack["parts"]![0]!["id"]!));

        var preview = Call("preview.weapon", new { id = "auto_pistol" });
        Assert.True(File.Exists((string)preview["glb"]!));
        Assert.False((bool)preview["modified"]!); // the game's own textures pass the vanilla list
        var albedo = (string)preview["textures"]!["Front_UZI_2"]!["albedo"]!;

        var dir = Directory.CreateTempSubdirectory("sf-flow-").FullName;
        File.Copy(albedo, Path.Combine(dir, "front.png"));
        var ammo = items.First(i => (string)i!["slot"]! == "ammo")!;
        File.Copy((string)Call("preview.weapon", new { id = (string)ammo["id"]! })["glb"]!, Path.Combine(dir, "bullet.glb"));
        Images.SavePng(GlyphMeshTests.Strip(), Path.Combine(Directory.CreateDirectory(Path.Combine(dir, ".frames")).FullName, "counter-glyphs.png"));
        // One baked frame of a dynamic layer (the editor's bake contract, frames.ts).
        var (tw, th) = Images.Size(albedo);
        using (var frame = new SkiaSharp.SKBitmap(64, 32)) { frame.Erase(new SkiaSharp.SKColor(200, 40, 90)); Images.SavePng(frame, Path.Combine(dir, ".frames", "sticker", "0000.png")); }
        File.WriteAllText(Path.Combine(dir, ".frames", "sticker", "rect.json"), JsonSerializer.Serialize(new { x = 100, y = 200, w = 64, h = 32, textureWidth = tw, textureHeight = th, frames = 1 }, Program.Json));
        var project = new SkinDocument
        {
            Id = "skin-flow-test",
            Name = "Flow test",
            Target = new SkinTarget { Weapon = "auto_pistol" },
            Materials = { new MaterialOverride { Material = "Front_UZI_2", Textures = { [TextureChannel.Albedo] = Path.Combine(dir, "front.png") }, TextureSize = 1024,
                Layers = { new DynamicLayer { Id = "sticker", Name = "Sticker", Kind = LayerKind.Image } } } },
            Attachments =
            {
                new Attachment { Id = "bullet", Name = "Bullet", Part = "receiver", Mesh = Path.Combine(dir, "bullet.glb") },
                new Attachment { Id = "counter", Name = "Ammo", Part = "receiver", Screen = new Screen { Digits = 3 } },
            },
        };
        var projectPath = Path.Combine(dir, "flow.forgeskinproj");
        Call("project.save", new { project, path = projectPath });
        var loaded = Call("project.load", new { path = projectPath });
        var pack = (string)Call("pack.build", new { project = loaded, projectPath, @out = Path.Combine(dir, "out") })["pack"]!;

        using (var p = SkinPack.Open(pack))
        {
            Assert.Equal(45u, p.Manifest.Target.GearId);
            // The albedo compressed for the plugin to upload as it is, at the pack size, and no PNG of it beside.
            Assert.Equal("textures/Front_UZI_2_Albedo.dds", p.Manifest.Materials[0].Textures[TextureChannel.Albedo]);
            var packed = TextureChannel.Albedo.ReadDds(p.ReadBytes("textures/Front_UZI_2_Albedo.dds"), "albedo");
            Assert.Equal(1024, Math.Max(packed.Width, packed.Height));
            Assert.Throws<SkinFormatException>(() => p.ReadBytes("textures/Front_UZI_2_Albedo.png"));
            Assert.True(ForgeSkinMesh.Read(p.ReadBytes(p.Manifest.Attachments[0].Mesh!)).Indices.Length > 0);
            Assert.Equal(Screen.Glyphs.Length - 1, p.Manifest.Attachments[1].Screen!.GlyphMeshes!.Count(g => g != null)); // all but the blank
        }

        // 搬到我的作品: the pack made a work again builds, unchanged, the same layer frames on the same pixels.
        var adopted = Call("pack.adopt", new { pack, dir = Path.Combine(dir, "adopted") });
        Assert.Contains("frames", adopted["lost"]!.AsArray().Select(n => (string)n!));
        var adoptedPath = (string)adopted["path"]!;
        Images.SavePng(GlyphMeshTests.Strip(), Path.Combine(dir, "adopted", ".frames", "counter-glyphs.png")); // the editor draws the screen font anew
        var rebuilt = (string)Call("pack.build", new { project = Call("project.load", new { path = adoptedPath }), projectPath = adoptedPath, @out = Path.Combine(dir, "out2") })["pack"]!;
        using (SkinPack p = SkinPack.Open(pack), again = SkinPack.Open(rebuilt))
        {
            LayerAtlas a = p.Manifest.Materials[0].Layers[0].Atlas!, b = again.Manifest.Materials[0].Layers[0].Atlas!;
            Assert.Equal(a.TargetRect, b.TargetRect);
            using SkiaSharp.SKBitmap x = Images.Decode(p.ReadBytes(a.Path), "atlas"), y = Images.Decode(again.ReadBytes(b.Path), "atlas");
            Assert.Equal(x.Bytes, y.Bytes);
        }

        var profile = Directory.CreateDirectory(Path.Combine(dir, "profile", "BepInEx")).Parent!.FullName;
        // Skins a 1.1.0 editor left in BepInEx/plugins/ForgeSkin/skins are the player's: installing moves them to the new folder.
        var oldSkins = Directory.CreateDirectory(ForgeSkin.Format.OldSkinFolder.Of(Game.BepInEx(profile))).FullName;
        File.Copy(pack, Path.Combine(oldSkins, "skin-flow-test" + SkinPack.Extension));
        File.WriteAllText(Path.Combine(oldSkins, "active.json"), """{"targets":{"item:102":"old-medipack"},"global":[]}""");
        File.WriteAllText(Path.Combine(Game.PluginDir(profile), "forgeskin.log"), "");
        // The same skin put in by hand under another name: applying it again leaves one pack for the id (the other in the Recycle Bin).
        var skins = SkinFolders.Skins(Game.BepInEx(profile));
        var handCopy = Path.Combine(Directory.CreateDirectory(skins).FullName, "hand-copied" + SkinPack.Extension);
        File.Copy(pack, handCopy);
        var install = Call("pack.install", new { pack, profile, activate = true, pick = true }); // as 应用到游戏 does
        Assert.Equal(["hand-copied" + SkinPack.Extension], install["dropped"]!.AsArray().Select(n => (string)n!));
        Assert.False(File.Exists(handCopy));
        var installed = Call("pack.list", new { profile }).AsArray().Single()!;
        Assert.Equal("skin-flow-test", (string)installed["id"]!);
        Assert.True((bool)installed["active"]!);
        Assert.False(Directory.Exists(Game.PluginDir(profile)));
        var active = JsonNode.Parse(File.ReadAllText(Path.Combine(skins, "active.json")))!["targets"]!;
        Assert.Equal(("skin-flow-test", "old-medipack"), ((string)active["gear:45"]!, (string)active["item:102"]!));
        // The one-shot pick the plugin turns into the player's choice for that gear (contract with Native/Skins.ReadPicks).
        var pick = JsonNode.Parse(File.ReadAllText(Directory.GetFiles(skins, "*" + SkinPack.PickExtension).Single()))!;
        Assert.Equal(("gear:45", "skin-flow-test"), ((string)pick["target"]!, (string)pick["skin"]!));
        // 应用 on the installed card picks it again; the pick it replaces (the plugin is not running here) is gone, so untaken
        // picks do not pile up.
        Call("pack.activate", new { profile, skinId = "skin-flow-test" });
        var repick = JsonNode.Parse(File.ReadAllText(Directory.GetFiles(skins, "*" + SkinPack.PickExtension).Single()))!;
        Assert.Equal(("gear:45", "skin-flow-test"), ((string)repick["target"]!, (string)repick["skin"]!));
        Assert.True((bool)Call("pack.list", new { profile }).AsArray().Single()!["inUse"]!);
    }

    // Install contract (PLAN §4.5), local-resource layer: needs the staged plugin (build-editor-release.ps1 -PluginOnly), else "not run".
    // A profile holding ForgeSkin in the editor's former folder ends with one copy of each package at its mod manager home and
    // is current; then BepInEx's refusal of ForgeCore for an old GTFO-API, read from LogOutput.log, is the missing-dependency note.
    [PluginFact]
    public void PluginInstall()
    {
        var profile = Directory.CreateTempSubdirectory("sf-plugin-").FullName;
        var core = Directory.CreateDirectory(Path.Combine(profile, "BepInEx", "core")).FullName;
        File.WriteAllText(Path.Combine(core, "BepInEx.Unity.IL2CPP.dll"), "");
        var former = Directory.CreateDirectory(Game.PluginDir(profile)).FullName;
        File.WriteAllText(Path.Combine(former, "ForgeSkin.Plugin.dll"), "an older editor's copy");

        var install = Call("plugin.install", new { profile });
        Assert.Empty(install["notes"]!.AsArray());
        Assert.False(File.Exists(Path.Combine(former, "ForgeSkin.Plugin.dll")));
        foreach (var (name, dll) in new[] { ("ForgeCore", "ForgeCore.dll"), ("ForgeSkin", "ForgeSkin.Plugin.dll") })
            Assert.Equal([Path.Combine(Install.Home(profile, name), dll)],
                Directory.GetFiles(Path.Combine(profile, "BepInEx", "plugins"), dll, SearchOption.AllDirectories));
        Assert.True((bool)Call("profiles.get", new { path = profile })["pluginCurrent"]!);

        var coreName = PluginMeta.Read(Path.Combine(Install.Home(profile, "ForgeCore"), "ForgeCore.dll"))!;
        File.WriteAllText(Path.Combine(profile, "BepInEx", "LogOutput.log"),
            $"[Error  :   BepInEx] Could not load [{coreName.Name} {coreName.Version}] because it has missing dependencies: dev.gtfomodding.gtfo-api (>=0.6.1)\n");
        var note = Assert.Single(Call("plugin.loadCheck", new { profile })["notes"]!.AsArray())!;
        Assert.Equal(("load-missing-dependency", "ForgeCore", "GTFO-API", "0.6.1"),
            ((string)note["code"]!, (string)note["args"]!["plugin"]!, (string)note["args"]!["dependency"]!, (string)note["args"]!["version"]!));
    }

    // The program manifest and the running-game probe are process-wide: set for one test, put back after.
    static void With(ProgramManifest manifest, bool gameRuns, Action run)
    {
        var (was, probe) = (ProgramManifest.Current, Game.RunningProbe);
        (ProgramManifest.Current, Game.RunningProbe) = (manifest, () => gameRuns);
        try { run(); }
        finally { (ProgramManifest.Current, Game.RunningProbe) = (was, probe); }
    }

    static string Profile()
    {
        var profile = Directory.CreateTempSubdirectory("sf-manifest-").FullName;
        File.WriteAllText(Path.Combine(Directory.CreateDirectory(Path.Combine(profile, "BepInEx", "core")).FullName, "BepInEx.Unity.IL2CPP.dll"), "");
        return profile;
    }

    // A shipped plugin folder of stand-in DLLs (a copy of the backend's own assembly: it has a file version, no BepInPlugin).
    static string Shipped(params (string Folder, string Dll)[] packages) => Shipped(typeof(Methods).Assembly.Location, packages);

    static string Shipped(string from, params (string Folder, string Dll)[] packages)
    {
        var root = Directory.CreateTempSubdirectory("sf-shipped-").FullName;
        foreach (var (folder, dll) in packages)
            File.Copy(from, Path.Combine(Directory.CreateDirectory(Path.Combine(root, folder)).FullName, dll));
        return root;
    }

    static string Zip(string name, params (string Entry, string Text)[] entries)
    {
        var file = Path.Combine(Directory.CreateTempSubdirectory("sf-content-").FullName, name);
        using var zip = ZipFile.Open(file, ZipArchiveMode.Create);
        foreach (var (entry, text) in entries)
        {
            using var w = new StreamWriter(zip.CreateEntry(entry).Open());
            w.Write(text);
        }
        return file;
    }

    // The package list is the manifest's (no name written in the backend): ForgeSkin's default list installs as before (one copy of each
    // at its home, the editor's former folder cleared, the profile current, each package reported), and another program's list changes
    // the packages, their team, their shipped folder and the checked plugins, without ForgeSkin's skins folder.
    [Fact]
    public void ManifestPackages()
    {
        var defaults = ProgramManifest.ForgeSkin with { PluginRoot = Shipped(("ForgeCore", "ForgeCore.dll"), ("ForgeSkin", "ForgeSkin.Plugin.dll")) };
        With(defaults, false, () =>
        {
            var profile = Profile();
            File.WriteAllText(Path.Combine(Directory.CreateDirectory(Game.PluginDir(profile)).FullName, "ForgeSkin.Plugin.dll"), "an older editor's copy");
            Assert.Empty(Call("plugin.install", new { profile })["notes"]!.AsArray());
            Assert.False(File.Exists(Path.Combine(Game.PluginDir(profile), "ForgeSkin.Plugin.dll")));
            foreach (var (name, dll) in new[] { ("ForgeCore", "ForgeCore.dll"), ("ForgeSkin", "ForgeSkin.Plugin.dll") })
                Assert.True(File.Exists(Path.Combine(profile, "BepInEx", "plugins", "NAinfini-" + name, name, dll)));
            var info = Call("profiles.get", new { path = profile });
            Assert.True((bool)info["pluginCurrent"]!);
            Assert.Equal(["ForgeCore", "ForgeSkin"], info["packages"]!.AsArray().Select(p => (string)p!["name"]!));
            Assert.All(info["packages"]!.AsArray(), p => Assert.True((bool)p!["current"]!));
        });

        var workshop = new ProgramManifest
        {
            Packages = [new("Alpha", "Alpha.dll", "Acme", "a"), new("Beta", "Beta.dll", "Acme", "b", "9.0.0")],
            Dependencies = [new("test.missing", "Missing", "Acme-Missing")],
            SkinProfile = false,
            PluginRoot = Shipped(("a", "Alpha.dll"), ("b", "Beta.dll")),
        };
        With(workshop, false, () =>
        {
            var profile = Profile();
            Call("plugin.install", new { profile });
            Assert.True(File.Exists(Path.Combine(profile, "BepInEx", "plugins", "Acme-Alpha", "Alpha", "Alpha.dll")));
            Assert.False(Directory.Exists(Path.Combine(profile, "BepInEx", "ForgeSkin")));
            var info = Call("profiles.get", new { path = profile });
            var beta = info["packages"]!.AsArray().Single(p => (string)p!["name"]! == "Beta")!;
            Assert.Equal((true, true), ((bool)beta["current"]!, (bool)beta["belowMinimum"]!));
            Assert.False((bool)info["dependencies"]!.AsArray().Single()!["ok"]!);
        });
    }

    // A store copy at its home: the stand-in DLL (`differs`: one byte more, so the content is not the shipped one) and the package
    // folder's Thunderstore manifest.json naming the DLL's own version.
    static void StoreCopies(string profile, string from, bool differs)
    {
        foreach (var (name, dll) in new[] { ("ForgeCore", "ForgeCore.dll"), ("ForgeSkin", "ForgeSkin.Plugin.dll") })
        {
            var home = Directory.CreateDirectory(Install.Home(profile, name)).FullName;
            var to = Path.Combine(home, dll);
            File.Copy(from, to);
            if (differs) using (var f = File.Open(to, FileMode.Append)) f.WriteByte(0);
            var v = System.Diagnostics.FileVersionInfo.GetVersionInfo(to);
            File.WriteAllText(Path.Combine(Path.GetDirectoryName(home)!, "manifest.json"), $$"""{"version_number":"{{v.FileMajorPart}}.{{v.FileMinorPart}}.{{v.FileBuildPart}}"}""");
        }
    }

    // plugin.install, store copies: a release editor leaves one of the shipped version or higher alone even when its bytes differ
    // (a player's store copy and the editor's plugin are one release), and replaces one older than the shipped; a checkout's
    // shipped plugin is a development build, so there an equal version still follows the shipped files by content.
    [Fact]
    public void StoreCopyStays()
    {
        var probe = Install.PackagedProbe;
        try
        {
            var shipped = ProgramManifest.ForgeSkin with { PluginRoot = Shipped(("ForgeCore", "ForgeCore.dll"), ("ForgeSkin", "ForgeSkin.Plugin.dll")) };
            With(shipped, false, () =>
            {
                var profile = Profile();
                StoreCopies(profile, typeof(Methods).Assembly.Location, differs: true);
                var kept = File.ReadAllBytes(Path.Combine(Install.Home(profile, "ForgeSkin"), "ForgeSkin.Plugin.dll"));
                Install.PackagedProbe = () => true;
                Assert.True(Install.PluginCurrent(profile));
                Assert.Equal(2, Call("plugin.install", new { profile })["newer"]!.AsArray().Count);
                Assert.Equal(kept, File.ReadAllBytes(Path.Combine(Install.Home(profile, "ForgeSkin"), "ForgeSkin.Plugin.dll")));
                Install.PackagedProbe = () => false;
                Assert.False(Install.PluginCurrent(profile));
                Call("plugin.install", new { profile });
                Assert.NotEqual(kept, File.ReadAllBytes(Path.Combine(Install.Home(profile, "ForgeSkin"), "ForgeSkin.Plugin.dll")));
            });

            // Shipped higher than the store copy (System.Text.Json's file version is the host's, above the backend's).
            var newer = ProgramManifest.ForgeSkin with { PluginRoot = Shipped(typeof(JsonNode).Assembly.Location, ("ForgeCore", "ForgeCore.dll"), ("ForgeSkin", "ForgeSkin.Plugin.dll")) };
            With(newer, false, () =>
            {
                var profile = Profile();
                StoreCopies(profile, typeof(Methods).Assembly.Location, differs: false);
                Install.PackagedProbe = () => true;
                Assert.False(Install.PluginCurrent(profile));
                Assert.Empty(Call("plugin.install", new { profile })["newer"]!.AsArray());
                Assert.True(Install.PluginCurrent(profile));
            });
        }
        finally { Install.PackagedProbe = probe; }
    }

    // content.install: the exported zip becomes BepInEx/plugins/<Team-Name>/ (tables beside in GameData/<Team-Name>/) with the install
    // record of file hashes; installing it again replaces the folder whole, content.list sees it, content.remove takes it out.
    [Fact]
    public void ContentInstall()
    {
        With(ProgramManifest.ForgeSkin, false, () =>
        {
            var profile = Profile();
            Call("content.install", new
            {
                zip = Zip("a.zip", ("plugins/forge/content/pack.forge", """{"package":"Acme-Pack"}"""), ("plugins/forge/a.forge", "one"),
                ("GameData/table.json", "{}"), ("manifest.json", "{}")),
                profile
            });
            var folder = Path.Combine(profile, "BepInEx", "plugins", "Acme-Pack");
            Assert.True(File.Exists(Path.Combine(folder, "forge", "a.forge")));
            Assert.True(File.Exists(Path.Combine(profile, "BepInEx", "GameData", "Acme-Pack", "table.json")));
            var record = JsonNode.Parse(File.ReadAllText(Path.Combine(folder, ".forge-installed.json")))!.AsObject();
            Assert.Equal(["GameData/table.json", "forge/a.forge", "forge/content/pack.forge", "manifest.json"], record.Select(kv => kv.Key).Order(StringComparer.Ordinal));
            Assert.Equal(ForgeSkin.Backend.FileHash.Sha256(Path.Combine(folder, "forge", "a.forge")).ToLowerInvariant(), (string)record["forge/a.forge"]!);
            Assert.False(Directory.Exists(Path.Combine(profile, "BepInEx", ".forge-staging")));

            // A second install replaces the package whole: a file the new zip lacks is gone.
            Call("content.install", new { zip = Zip("b.zip", ("plugins/forge/rundown.forge", """{"package":"Acme-Pack"}""")), profile });
            Assert.False(File.Exists(Path.Combine(folder, "forge", "a.forge")));
            Assert.False(Directory.Exists(Path.Combine(profile, "BepInEx", "GameData", "Acme-Pack")));
            Assert.Equal(["Acme-Pack"], Call("content.list", new { profile })["packages"]!.AsArray().Select(p => (string)p!["package"]!));

            Call("content.remove", new { profile, package = "Acme-Pack" });
            Assert.False(Directory.Exists(folder));
            Assert.Throws<BackendException>(() => Call("content.install", new { zip = Zip("c.zip", ("plugins/x.forge", "")), profile })); // no identity file
        });
    }

    // With GTFO running, a DLL it holds is never replaced (game-running), while a package of .forge files, which the game hot-loads, installs.
    [Fact]
    public void ContentWhileGameRuns()
    {
        var profile = Profile();
        With(ProgramManifest.ForgeSkin, false, () => Call("content.install", new { zip = Zip("d.zip", ("plugins/forge/rundown.forge", """{"package":"Acme-Dll"}"""), ("plugins/Acme.dll", "x")), profile }));
        var dll = Path.Combine(profile, "BepInEx", "plugins", "Acme-Dll", "Acme.dll");
        using var held = new FileStream(dll, FileMode.Open, FileAccess.ReadWrite, FileShare.None); // what the running game's loaded DLL does
        With(ProgramManifest.ForgeSkin, true, () =>
        {
            var refused = Assert.Throws<BackendException>(() => Call("content.install",
                new { zip = Zip("e.zip", ("plugins/forge/rundown.forge", """{"package":"Acme-Dll"}"""), ("plugins/Acme.dll", "y")), profile }));
            Assert.Equal("game-running", refused.Code);
            Call("content.install", new { zip = Zip("f.zip", ("plugins/forge/rundown.forge", """{"package":"Acme-Forge"}"""), ("plugins/forge/a.forge", "z")), profile });
            Assert.True(File.Exists(Path.Combine(profile, "BepInEx", "plugins", "Acme-Forge", "forge", "a.forge")));
        });
    }

    // The manifest's method list: a method outside it is refused with its own code, the ones inside (exact or `prefix.*`) run.
    [Fact]
    public void MethodAllowList()
    {
        With(ProgramManifest.ForgeSkin with { Methods = ["game.locate", "content.*"] }, false, () =>
        {
            Assert.Equal("method-not-allowed", Assert.Throws<BackendException>(() => Call("catalog.get")).Code);
            Assert.Equal("method-not-allowed", Assert.Throws<BackendException>(() => Call("game.setDir", new { dir = "x" })).Code);
            Call("game.locate");
            Call("content.list", new { profile = Profile() });
        });
    }

    static void WriteJson(string path, object value)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, JsonSerializer.Serialize(value));
    }

    static List<(string Kind, string? What)> Notes(JsonNode notes) => notes.AsArray().Select(n => ((string)n!["kind"]!, (string?)n["what"])).ToList();

    // Public contract with the Skins library (food-Skins): a hand-written group in its real format (several gears through
    // filterGroups and the legacy flat `filters`, a rundown condition, BCP 47 names, texture macros, variant conditions in
    // both keys, a mesh target and a Vector) imports as one skin per gear with a report; a group naming no gear asks for
    // one; built packs export as one gun-pack group and read back, an item skin is skipped and reported.
    [GameFact]
    public void SkinsLibraryFormat()
    {
        var items = Call("catalog.get")["items"]!.AsArray();
        var catalog = items.Deserialize<List<CatalogItem>>(Program.Json)!;
        var hel = catalog.Single(i => i.Id == "auto_pistol");
        var hammer = catalog.Single(i => i.Id == "sledgehammer");
        string mainTex = Methods.WithGame(g => SkinsFormat.Materials(g, Catalog.Item(Catalog.Get(g), "auto_pistol")))["Front_UZI_2"].Textures["_MainTex"];
        string hammerMaterial = hammer.Parts[0].Materials[0];

        var dir = Directory.CreateTempSubdirectory("sf-skins-").FullName;
        var group = Path.Combine(dir, "group");
        WriteJson(Path.Combine(group, "manifest.skingroup.json"), new Dictionary<string, object>
        {
            ["name"] = new Dictionary<string, string> { ["fr"] = "Exemple", ["en"] = "Sample", ["zh-Hans"] = "样例" },
            ["author"] = "Tester",
            ["desc"] = "A sample",
            ["guid"] = "test.sample",
            ["filterGroups"] = new object[]
            {
                new { filters = new object[] { new { type = "OfflineGearPersistentID", value = hammer.GearId.ToString() } } },
                new { filters = new object[] { new { type = "RundownName", value = "__vanilla__" } } },
            },
            ["filters"] = new object[] { new { type = 0, value = "45" } },
        });
        WriteJson(Path.Combine(group, "hel", "front.mattarget.json"), new Dictionary<string, object>
        {
            ["material_name"] = "Front_UZI_2",
            ["match_groups"] = new object[] { new { conditions = new object[] { new { slot = "_MainTex", value = mainTex } } } },
            ["properties"] = new Dictionary<string, object>
            {
                ["_MainTex"] = new { type = "Texture2D", data = new { src = "@RGBA(1,0,0,1)[2,2]" } },
                ["_MetallicGlossMap"] = new { type = "Texture2D", data = new { src = "@METALLIC_SMOOTHNESS(0.8,0.6)" } },
                ["_Glossiness"] = new { type = "Float", data = new { value = 0.4 } },
                ["_Offset"] = new { type = "Vector", data = new { x = 1, y = 0, z = 0, w = 0 } },
            },
        });
        // Same material, a variant no HEL has: not imported.
        WriteJson(Path.Combine(group, "hel", "front-other.mattarget.json"), new Dictionary<string, object>
        {
            ["material_name"] = "Front_UZI_2",
            ["matchGroups"] = new object[] { new { conditions = new object[] { new { slot = "_MainTex", value = "not-a-texture" } } } },
            ["properties"] = new Dictionary<string, object> { ["_Color"] = new { type = "Color", data = new { r = 0, g = 1, b = 0 } } },
        });
        WriteJson(Path.Combine(group, "hammer.mattarget.json"), new Dictionary<string, object>
        {
            ["material_name"] = hammerMaterial,
            ["properties"] = new Dictionary<string, object> { ["_Color"] = new { type = "Color", data = new { r = 0.5, g = 0.25, b = 1 } } },
        });
        WriteJson(Path.Combine(group, "barrel.meshtarget.json"), new { mesh_name = "x" });

        var root = Path.Combine(dir, "autosave");
        var result = Call("skins.import", new { manifest = Path.Combine(group, "manifest.skingroup.json"), root, lang = "zh" });
        Assert.False((bool)result["needsTarget"]!);
        var skins = result["skins"]!.AsArray();
        Assert.Equal(["auto_pistol", "sledgehammer"], skins.Select(s => (string)s!["weapon"]!).Order());
        var notes = Notes(result["notes"]!);
        foreach (var kind in new[] { "desc", "rundown", "meshNoPath", "vector", "noGear" }) Assert.Contains(notes, n => n.Kind == kind);

        SkinDocument Load(string weapon) => Call("project.load", new { path = (string)skins.Single(s => (string)s!["weapon"]! == weapon)!["path"]! }).Deserialize<SkinDocument>(Program.Json)!;
        var helSkin = Load("auto_pistol");
        Assert.Equal(("样例", "Tester", 45u), (helSkin.Name, helSkin.Author, helSkin.Target.GearId!.Value));
        var front = Assert.Single(helSkin.Materials);
        Assert.Equal(("Front_UZI_2", "front", 0.4f, (float[]?)null), (front.Material, front.Part, front.Params.Smoothness, front.Params.Tint));
        using (var red = Images.Load(front.Textures[TextureChannel.Albedo]))
            Assert.Equal((2, 2, new SkiaSharp.SKColor(255, 0, 0, 255)), (red.Width, red.Height, red.GetPixel(1, 1)));
        using (var ms = Images.Load(front.Textures[TextureChannel.MetallicSmoothness]))
            Assert.Equal(new SkiaSharp.SKColor(204, 153, 0, 255), ms.GetPixel(0, 0));
        var hammerSkin = Load("sledgehammer");
        Assert.Equal([0.5f, 0.25f, 1f, 1f], Assert.Single(hammerSkin.Materials).Params.Tint!);

        // A group with only a rundown condition goes on no gear in Skins: nothing is written until a gear is picked.
        var loose = Path.Combine(dir, "loose");
        WriteJson(Path.Combine(loose, "manifest.skingroup.json"), new { name = "Loose", author = "Tester", guid = "test.loose", filterGroups = new object[] { new { filters = new object[] { new { type = 1, value = "x" } } } } });
        File.Copy(Path.Combine(group, "hammer.mattarget.json"), Path.Combine(loose, "hammer.mattarget.json"));
        var asked = Call("skins.import", new { manifest = Path.Combine(loose, "manifest.skingroup.json"), root, lang = "en" });
        Assert.True((bool)asked["needsTarget"]!);
        Assert.Empty(asked["skins"]!.AsArray());
        var placed = Call("skins.import", new { manifest = Path.Combine(loose, "manifest.skingroup.json"), root, lang = "en", weapon = "sledgehammer" });
        Assert.Equal("sledgehammer", (string)Assert.Single(placed["skins"]!.AsArray())!["weapon"]!);

        // Gun pack: both skins as one group, plus an item skin that Skins cannot take. The HEL's stock is GTFO/BlendHS (no
        // albedo slot): a picture on it is written with the gear shader swap and the slots the plugin fills.
        helSkin.Materials.Add(new MaterialOverride { Material = "Stock_Pistol_1", Textures = { [TextureChannel.Albedo] = front.Textures[TextureChannel.Albedo] } });
        // The HEL and the machine pistol share Receiver_UZI_1 with the same textures: the HEL's target names them, and the
        // machine pistol's, which Skins could not tell apart, is reported instead of written.
        helSkin.Materials.Add(new MaterialOverride { Material = "Receiver_UZI_1", Params = { Tint = [0, 1, 0, 1] } });
        var machine = new SkinDocument
        {
            Id = "skin-machine-test",
            Name = "Machine",
            Target = new SkinTarget { Weapon = "machine_pistol" },
            Materials = { new MaterialOverride { Material = "Receiver_UZI_1", Params = { Tint = [0, 0, 1, 1] } } }
        };
        string Build(SkinDocument doc, string projectPath) => (string)Call("pack.build", new { project = doc, projectPath, @out = Path.Combine(dir, "packs") })["pack"]!;
        var medipack = catalog.Single(i => i.Id == "medipack");
        var itemSkin = new SkinDocument
        {
            Id = "skin-item-test",
            Name = "Item",
            Target = new SkinTarget { Weapon = "medipack" },
            Materials = { new MaterialOverride { Material = medipack.Parts[0].Materials[0], Params = { Tint = [1, 0, 0, 1] } } }
        };
        var packs = new[]
        {
            Build(helSkin, (string)skins.Single(s => (string)s!["weapon"]! == "auto_pistol")!["path"]!),
            Build(hammerSkin, (string)skins.Single(s => (string)s!["weapon"]! == "sledgehammer")!["path"]!),
            Build(itemSkin, Path.Combine(dir, "item.forgeskinproj")),
            Build(machine, Path.Combine(dir, "machine.forgeskinproj")),
        };
        var mod = Path.Combine(dir, "pack.zip");
        var exported = Call("pack.exportMod", new { packs, @out = mod, name = "Sample_Pack", version = "1.0.0", description = "", icon = front.Textures[TextureChannel.Albedo], format = "skins", gunPack = true });
        var dropped = Notes(exported["dropped"]!);
        Assert.Contains(dropped, n => n.Kind == "itemSkin");
        Assert.Contains(dropped, n => n.Kind == "conflict" && n.What!.StartsWith("Receiver_UZI_1"));
        System.IO.Compression.ZipFile.ExtractToDirectory(mod, Path.Combine(dir, "mod"));
        var manifest = Assert.Single(Directory.GetFiles(Path.Combine(dir, "mod", "Assets", "Skins"), "manifest.skingroup.json", SearchOption.AllDirectories));
        var written = JsonNode.Parse(File.ReadAllText(manifest))!;
        var machineGear = catalog.Single(i => i.Id == "machine_pistol").GearId.ToString()!;
        Assert.Equal(["45", hammer.GearId.ToString()!, machineGear], written["filterGroups"]!.AsArray().Select(g => (string)g!["filters"]![0]!["value"]!));
        var targets = Directory.GetFiles(Path.GetDirectoryName(manifest)!, "*.mattarget.json").Select(f => JsonNode.Parse(File.ReadAllText(f))!).ToList();
        Assert.Equal(4, targets.Count);
        var stock = targets.Single(x => (string)x["material_name"]! == "Stock_Pistol_1");
        Assert.Equal(("Cell/Player/CustomGearShader", "@NORMAL"), ((string)stock["shader"]!, (string)stock["properties"]!["_BumpMap"]!["data"]!["src"]!));
        var receiver = targets.Single(x => (string)x["material_name"]! == "Receiver_UZI_1");
        Assert.Contains(receiver["match_groups"]![0]!["conditions"]!.AsArray(), c => (string)c!["slot"]! == "_MainTex" && (string)c["value"]! == "Receiver_UZI_1_Albedo");
        var back = Call("skins.import", new { manifest, root = Path.Combine(dir, "back"), lang = "en" });
        Assert.Equal(["auto_pistol", "machine_pistol", "sledgehammer"], back["skins"]!.AsArray().Select(s => (string)s!["weapon"]!).Order());
    }

    // Resource integrity of previews: every opaque or cutout material of every catalog item has a readable albedo PNG, every
    // material says how the game draws it, and no part lists one path twice (the editor keys transforms and its mount list
    // by part and path; the SBS III and the PDW have sibling nodes of one name).
    [GameFact]
    public void EveryPreviewMaterialHasAlbedo()
    {
        var missing = new List<string>();
        foreach (var item in Call("catalog.get")["items"]!.AsArray())
        {
            var id = (string)item!["id"]!;
            var preview = Call("preview.weapon", new { id });
            foreach (var part in preview["parts"]!.AsArray())
                foreach (var twice in part!["transforms"]!.AsArray().GroupBy(t => (string?)t!["path"]).Where(g => g.Count() > 1))
                    missing.Add($"{id}/{part["id"]}: path {twice.Key ?? "."} listed {twice.Count()} times");
            var textures = preview["textures"]!.AsObject();
            // The game's own wrap of a texture (a texture left out is Repeat) names a texture file of the preview, as Unity's two wrap numbers.
            var files = textures.SelectMany(m => m.Value!.AsObject().Select(c => (string)c.Value!)).ToHashSet();
            foreach (var (file, wrap) in preview["wraps"]?.AsObject() ?? [])
                if (!files.Contains(file) || wrap!.AsArray().Count != 2 || wrap.AsArray().All(w => (int)w! == 0)) missing.Add($"{id}: wraps of {file}");
            foreach (var material in item["parts"]!.AsArray().SelectMany(p => p!["materials"]!.AsArray()).Select(m => (string)m!).Distinct())
            {
                var kind = (string?)preview["params"]![material]?["kind"];
                if (kind == null) { missing.Add($"{id}/{material}: no params"); continue; }
                // A material with a glow picture of its own never reads as lacking one (the editor would put its glow out).
                if (textures[material]?["emissive"] != null && (bool?)preview["params"]![material]!["glowPictureMissing"] == true)
                    missing.Add($"{id}/{material}: has a glow picture yet reads as lacking one");
                if (kind is not ("opaque" or "cutout")) continue;
                var png = (string?)textures[material]?["albedo"];
                if (png == null || !File.Exists(png)) missing.Add($"{id}/{material}");
                else Images.Size(png);
            }
        }
        Assert.Empty(missing);
        // A display's screen glows only through the picture the game gives it at run time: its preview says it lacks one, so the
        // editor draws no flat light there.
        var screen = Call("preview.weapon", new { id = "bio_tracker" })["params"]!["Screen_2_Display"]!;
        Assert.Equal(("Cell/Player/Display_GearShader", true), ((string)screen["shader"]!, (bool?)screen["glowPictureMissing"]));
        // Its glow is in the screen's own units: the game's value is intensity 1, and a skin's colour at intensity i gives the shader
        // the game's linear Rec.709 luminance times i in the skin's hue, the same for a plain and an [HDR] property; both ways invert.
        Assert.Equal(1f, (float)screen["emissiveIntensity"]!, 3);
        float[] game = [0.45f, 0.50f, 0.43f], skin = [0.2f, 0.8f, 1f];
        foreach (var hdr in new[] { false, true })
        {
            float Shader(float v) => hdr ? v : ForgeVisual.ColourSpace.ToLinear(v);
            float Luma(float[] v) => 0.2126f * Shader(v[0]) + 0.7152f * Shader(v[1]) + 0.0722f * Shader(v[2]);
            var (colour, intensity) = MaterialParams.DisplayFromGame(game, game, hdr);
            Assert.Equal(1f, intensity, 4);
            var back = MaterialParams.DisplayGlow(colour, intensity, game, hdr);
            for (int i = 0; i < 3; i++) Assert.Equal(game[i], back[i], 4);
            var written = MaterialParams.DisplayGlow(skin, 1.1f, game, hdr);
            Assert.Equal(Luma(game) * 1.1f, Luma(written), 4);
            Assert.Equal(ForgeVisual.ColourSpace.ToLinear(0.2f) / ForgeVisual.ColourSpace.ToLinear(1f), Shader(written[0]) / Shader(written[2]), 3);
            var (hue, again) = MaterialParams.DisplayFromGame(written, game, hdr);
            Assert.Equal(1.1f, again, 4);
            for (int i = 0; i < 3; i++) Assert.Equal(skin[i], hue[i], 3);
        }
    }
}
