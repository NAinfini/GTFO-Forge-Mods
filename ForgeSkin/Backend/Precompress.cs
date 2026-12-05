using BCnEncoder.Encoder;
using BCnEncoder.Shared;
using System.Diagnostics;
using System.Globalization;
using ForgeSkin.Format;

namespace ForgeSkin.Backend;

// A pack texture compressed the way the plugin would have compressed it in the game (Core Dds), so the game only uploads
// it: BC1 when every pixel is opaque, else BC3; a normal map swizzled to the game's DXT5nm layout first (x in alpha, y in
// green, red and blue 1, as ForgeCore Images does), always BC3. Mips are 2 x 2 box averages, colour textures averaged in
// linear light. BCnEncoder (already the backend's encoder for game asset patches) does the blocks.
public static class Precompress
{
    // Part of the cache key: raise it when the output changes.
    public const string Version = "dds2";

    // The Dds of `image` (a PNG or JPEG) read as `channel`; null when a side is not a multiple of 4 or above ForgeVisual.Dds.MaxSide
    // (the plugin then decodes the image and leaves it uncompressed, as it always did).
    // `rdo`: blocks chosen by rate-distortion (Rdo below) instead of BCnEncoder's best.
    public static byte[]? Encode(byte[] image, TextureChannel channel, string what, Rdo? rdo = null)
    {
        using var bmp = Images.Decode(image, what);
        int w = bmp.Width, h = bmp.Height;
        if (w % 4 != 0 || h % 4 != 0 || w > ForgeVisual.Dds.MaxSide || h > ForgeVisual.Dds.MaxSide) return null;
        var rgba = bmp.Bytes;
        bool normal = channel == TextureChannel.Normal, srgb = !channel.IsLinear();
        if (normal)
            for (int i = 0; i < rgba.Length; i += 4) (rgba[i], rgba[i + 2], rgba[i + 3]) = (255, 255, rgba[i]);
        bool alpha = normal;
        for (int i = 3; !alpha && i < rgba.Length; i += 4) alpha = rgba[i] != 255;
        // Unity's rows run from the bottom.
        var level = new byte[rgba.Length];
        for (int y = 0, row = w * 4; y < h; y++) Buffer.BlockCopy(rgba, (h - 1 - y) * row, level, y * row, row);

        var encoder = new BcEncoder(alpha ? CompressionFormat.Bc3 : CompressionFormat.Bc1);
        encoder.OutputOptions.GenerateMipMaps = false;
        encoder.OutputOptions.Quality = CompressionQuality.BestQuality;
        var levels = new List<byte[]>();
        int lw = w, lh = h;
        for (int i = 0, n = ForgeVisual.Dds.Mips(w, h); i < n; i++)
        {
            levels.Add(rdo != null && lw >= Rdo.MinSide && lh >= Rdo.MinSide
                ? rdo.Encode(level, lw, lh, alpha, normal, what)
                : encoder.EncodeToRawBytes(level, lw, lh, PixelFormat.Rgba32)[0]);
            if (i + 1 < n) (level, lw, lh) = Half(level, lw, lh, srgb);
        }
        return ForgeVisual.Dds.Write(w, h, alpha, srgb, levels);
    }

    // A pack texture of `channel` as straight RGBA rows from the top, in the layout an author paints (a normal map with x in
    // red, y in green and z rebuilt in blue): a PNG or JPEG decoded, a Dds's top level decoded back (lossy, as compressed).
    public static SkiaSharp.SKBitmap Pixels(byte[] bytes, TextureChannel channel, string what)
    {
        if (!ForgeVisual.Dds.IsDds(bytes)) return Images.Decode(bytes, what);
        var dds = channel.ReadDds(bytes, what);
        int w = dds.Width, h = dds.Height;
        var px = new BCnEncoder.Decoder.BcDecoder().DecodeRaw(bytes.AsSpan(ForgeVisual.Dds.HeaderSize, (int)ForgeVisual.Dds.BlockBytes(w, h, 1, dds.Alpha)).ToArray(), w, h,
            dds.Alpha ? CompressionFormat.Bc3 : CompressionFormat.Bc1);
        var rgba = new byte[w * h * 4];
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                var p = px[(h - 1 - y) * w + x];
                int o = (y * w + x) * 4;
                if (channel == TextureChannel.Normal)
                {
                    double nx = p.a / 127.5 - 1, ny = p.g / 127.5 - 1;
                    (rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3]) = (p.a, p.g, (byte)Math.Round((Math.Sqrt(Math.Max(0, 1 - nx * nx - ny * ny)) + 1) * 127.5), 255);
                }
                else (rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3]) = (p.r, p.g, p.b, p.a);
            }
        return Images.FromRgba(w, h, rgba);
    }

    // A pack texture as PNG bytes (for a format that only reads pictures): a PNG or JPEG as it is, a Dds decoded back.
    public static byte[] Png(byte[] bytes, TextureChannel channel, string what)
    {
        if (!ForgeVisual.Dds.IsDds(bytes)) return bytes;
        using var bmp = Pixels(bytes, channel, what);
        using var data = bmp.Encode(SkiaSharp.SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    // Rate-distortion optimised blocks from bc7enc_rdo (the program carries it as publish/bc7enc_rdo/bc7enc.exe, beside the
    // plugin folder, never in a game profile; why and how to replace it: Docs/forge-skin/PLAN.md §4.1): each block may take a
    // slightly worse fit that repeats nearby bytes, so the pack's deflate stores it smaller. `Colour` and `Normal` are its
    // lambda for colour textures and normal maps (0 keeps its best fit). The blocks are standard BC1 / BC3 in the same Core
    // ForgeVisual.Dds. Levels under MinSide a side keep BCnEncoder's blocks (a few hundred bytes, nothing for the tool to win).
    public sealed record Rdo(string Encoder, float Colour, float Normal)
    {
        public const int MinSide = 64;

        // The shipped encoder, or null when this program has none (a checkout that never staged it).
        public static string? Find()
        {
            try
            {
                var exe = Path.Combine(Path.GetDirectoryName(Install.PluginSource())!, "bc7enc_rdo", "bc7enc.exe");
                return File.Exists(exe) ? exe : null;
            }
            catch (BackendException) { return null; }
        }

        // A request for the shipped encoder; an error, never the ordinary encoding, when there is none.
        public static Rdo Shipped(float colour, float normal) =>
            new(Find() ?? throw new BackendException("missing-file", "The smaller texture encoding needs bc7enc_rdo/bc7enc.exe beside the plugin folder; this program does not carry it (a checkout stages it with Mods/ForgeSkin/tools/build-editor-release.ps1)"),
                colour, normal);
        const int Dx10Header = 148; // the tool's -f output: DDS with the DX10 header, then the blocks

        static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> Hashes = new();

        // Part of the cache key: the lambdas and the tool's own bytes (another build of it may choose other blocks).
        public string Key => $"rdo|{Colour.ToString(CultureInfo.InvariantCulture)}|{Normal.ToString(CultureInfo.InvariantCulture)}|" +
            Hashes.GetOrAdd(Path.GetFullPath(Encoder), f => File.Exists(f)
                ? Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(f)))[..16]
                : throw new BackendException("missing-file", $"RDO encoder {f} does not exist"));

        // One level's blocks: rows as Dds stores them (from the bottom), straight RGBA.
        internal byte[] Encode(byte[] rgba, int w, int h, bool alpha, bool normal, string what)
        {
            var dir = Directory.CreateTempSubdirectory("forgeskin-rdo-");
            try
            {
                var png = Path.Combine(dir.FullName, "level.png");
                using (var bmp = Images.FromRgba(w, h, rgba)) Images.SavePng(bmp, png);
                var start = new ProcessStartInfo(Path.GetFullPath(Encoder))
                {
                    WorkingDirectory = dir.FullName,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                };
                // -b: no BC1 three-colour blocks (their fourth colour is transparent black), -g: no decoded PNG, -f: DX10 header.
                foreach (var a in new[] { png, alpha ? "-3" : "-1", "-b", "-g", "-q", "-f", "-z" + (normal ? Normal : Colour).ToString(CultureInfo.InvariantCulture) })
                    start.ArgumentList.Add(a);
                using var p = Process.Start(start)!;
                var output = p.StandardOutput.ReadToEndAsync();
                var error = p.StandardError.ReadToEnd();
                p.WaitForExit();
                var dds = Path.Combine(dir.FullName, "level.dds");
                long blocks = ForgeVisual.Dds.BlockBytes(w, h, 1, alpha);
                if (p.ExitCode != 0 || !File.Exists(dds) || new FileInfo(dds).Length != Dx10Header + blocks)
                    throw new BackendException("bad-request", $"{what}: the RDO encoder failed on a {w}x{h} level (exit {p.ExitCode}{(p.ExitCode == -1073741515 ? ", a Microsoft Visual C++ runtime DLL is missing: install the Visual C++ 2015-2022 x64 redistributable" : "")}): {error.Trim()} {output.Result.Trim()}");
                return File.ReadAllBytes(dds)[Dx10Header..];
            }
            finally
            {
                dir.Delete(true);
            }
        }
    }

    // The albedo ceiling (Docs/forge-skin/PLAN.md, albedo cap): a gear albedo brighter than the game's own blows out to white
    // or a saturated hue when the gun fills the screen. Per pixel in linear light, m = max(R, G, B) above Knee is eased toward
    // Ceiling (m' = K + (C - K) tanh((m - K) / (C - K))) and the three channels scaled by m' / m, so the hue stays; alpha is
    // untouched. Ceiling: the 90th percentile of the brightest channel over the game's 125 gear albedo textures. The editor's
    // preview applies the same curve (Editor viewport/textures.ts ALBEDO_CEILING); `AlbedoCap` is part of the texture cache key.
    public const float AlbedoCeiling = 0.46f, AlbedoKnee = 0.6f * AlbedoCeiling;
    public const string AlbedoCap = "albedo-cap-0.46";

    // Whether the albedo of `material` (a game material's name, or MaterialOverride.ForAttachment of an attachment) goes in under the
    // ceiling. The blow-out is the deferred gear shaders' (what draws into the G-buffer: the opaque queue, PreviewMaterial.Kind
    // "opaque" or "cutout"); a forward material (light cone, decal, glass, lens) keeps its albedo. `kinds`: each game material's
    // Kind as preview.weapon reads it; a material it does not name is capped (PackBuilder logs those). An attachment is drawn on a
    // copy of the gear's material, except an unlit or hologram one, which shows its albedo as its glow (SkinnedGear.Surface).
    public static bool CapsAlbedo(SkinDocument doc, string material, IReadOnlyDictionary<string, string> kinds) =>
        material.StartsWith(MaterialOverride.AttachmentPrefix, StringComparison.Ordinal)
            ? doc.Attachments.Find(a => MaterialOverride.ForAttachment(a.Id) == material) is not { } a || a.Hologram == null && a.Material?.Unlit != true
            : kinds.GetValueOrDefault(material) is null or "opaque" or "cutout";

    // A pixel's factor by its brightest byte (the brightest channel in sRGB is the brightest in linear light): the cap, and its
    // inverse for a work made from a pack (pack.adopt), where a brightest channel at the ceiling or above comes back as 1.
    static readonly float AlbedoSpan = AlbedoCeiling - AlbedoKnee;
    static readonly float[] CapScale = Enumerable.Range(0, 256).Select(i =>
    {
        float m = ForgeVisual.ColourSpace.ToLinear(i / 255f);
        return m <= AlbedoKnee ? 1f : (AlbedoKnee + AlbedoSpan * MathF.Tanh((m - AlbedoKnee) / AlbedoSpan)) / m;
    }).ToArray();
    static readonly float[] UncapScale = Enumerable.Range(0, 256).Select(i =>
    {
        float m = ForgeVisual.ColourSpace.ToLinear(i / 255f), t = (m - AlbedoKnee) / AlbedoSpan;
        return m <= AlbedoKnee ? 1f : (t < 1 ? MathF.Min(1, AlbedoKnee + AlbedoSpan * MathF.Atanh(t)) : 1) / m;
    }).ToArray();

    // `bmp` (8-bit RGBA or BGRA, straight) with the albedo ceiling applied, in place; returned for chaining.
    public static SkiaSharp.SKBitmap CapAlbedo(SkiaSharp.SKBitmap bmp) => ScaleAlbedo(bmp, CapScale);

    // The inverse of CapAlbedo, in place: building the result again gives the same pixels back.
    public static SkiaSharp.SKBitmap UncapAlbedo(SkiaSharp.SKBitmap bmp) => ScaleAlbedo(bmp, UncapScale);

    static SkiaSharp.SKBitmap ScaleAlbedo(SkiaSharp.SKBitmap bmp, float[] scale)
    {
        var px = bmp.Bytes;
        Parallel.For(0, bmp.Height, y =>
        {
            for (int i = y * bmp.Width * 4, end = i + bmp.Width * 4; i < end; i += 4)
            {
                float s = scale[Math.Max(px[i], Math.Max(px[i + 1], px[i + 2]))];
                if (s == 1f) continue;
                for (int k = 0; k < 3; k++) px[i + k] = ToSrgb(ToLinear[px[i + k]] * s);
            }
        });
        System.Runtime.InteropServices.Marshal.Copy(px, 0, bmp.GetPixels(), px.Length);
        return bmp;
    }

    static readonly float[] ToLinear = Enumerable.Range(0, 256).Select(i => ForgeVisual.ColourSpace.ToLinear(i / 255f)).ToArray();

    static byte ToSrgb(float l) => (byte)Math.Clamp((int)Math.Round(ForgeVisual.ColourSpace.ToSrgb(l) * 255), 0, 255);

    // The next mip: each pixel the average of a 2 x 2 square (a side already 1 stays 1); alpha and linear data as numbers.
    static (byte[], int, int) Half(byte[] src, int w, int h, bool srgb)
    {
        int nw = Math.Max(1, w / 2), nh = Math.Max(1, h / 2);
        var dst = new byte[nw * nh * 4];
        Parallel.For(0, nh, y =>
        {
            int y0 = Math.Min(y * 2, h - 1), y1 = Math.Min(y * 2 + 1, h - 1);
            for (int x = 0; x < nw; x++)
            {
                int x0 = Math.Min(x * 2, w - 1), x1 = Math.Min(x * 2 + 1, w - 1);
                int a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4, o = (y * nw + x) * 4;
                for (int k = 0; k < 4; k++)
                    dst[o + k] = srgb && k < 3
                        ? ToSrgb((ToLinear[src[a + k]] + ToLinear[src[b + k]] + ToLinear[src[c + k]] + ToLinear[src[d + k]]) * 0.25f)
                        : (byte)((src[a + k] + src[b + k] + src[c + k] + src[d + k] + 2) / 4);
            }
        });
        return (dst, nw, nh);
    }
}
