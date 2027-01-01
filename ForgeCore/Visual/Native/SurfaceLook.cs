using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace ForgeVisual;

/// <summary>
/// Materials for a <see cref="SurfaceAppearance"/>: stateless construction, the caller owns and destroys what it gets. Every host (model
/// placements, weapon surfaces, enemy parts, imported models) paints through <see cref="Paint"/>; a glow is written only by
/// <see cref="Glow.Write(Material, Color, Texture)"/>. Invisible is not a material: the surface keeps its own and only its shadow is drawn (<see cref="SetShadowOnly"/>).
/// </summary>
public static partial class SurfaceLook
{
    private const string ColorName = "_Color";
    private static readonly int ColorId = Shader.PropertyToID(ColorName), BumpMap = Shader.PropertyToID("_BumpMap"),
        MetallicGlossMap = Shader.PropertyToID("_MetallicGlossMap"), MainTex = Shader.PropertyToID("_MainTex");

    /// <summary>
    /// A new material showing <paramref name="look"/> over <paramref name="source"/> (never written). A tint draws with the game's flat
    /// surface shader (<see cref="Glow.SurfaceShader"/>): source colour textures and layer weights cannot multiply the author's colour back,
    /// while the source normal, metal/gloss and active emission stay. A glow over a source that cannot glow (the game's layered building
    /// materials declare no emission) draws with the same shader, holding the source's own colour texture and colour.
    /// </summary>
    public static Material Paint(Material source, SurfaceAppearance look)
    {
        var material = look.Tint != null || look.GlowColor != null && !Glow.CanGlow(source)
            ? OnSurfaceShader(source, look.Tint) : new Material(source) { name = source.name + " (Forge look)" };
        try
        {
            if (look.GlowColor is { } glow)
                Glow.Write(material, new Color(glow[0], glow[1], glow[2]), look.GlowBrightness * (Glow.IsSurface(material) ? Glow.SurfaceEmissionPerBrightness : 1f));
            return material;
        }
        catch { UnityEngine.Object.Destroy(material); throw; }
    }

    /// <summary>The one switch for an invisible surface: the body is not drawn, its shadow still is (ShadowsOnly, the way the game draws
    /// its shadow enemies); false draws it again with its shadow. A removed surface is <see cref="SetDrawn"/> false instead: no shadow either.</summary>
    public static void SetShadowOnly(Renderer renderer, bool shadowOnly)
        => renderer.shadowCastingMode = shadowOnly ? ShadowCastingMode.ShadowsOnly : ShadowCastingMode.On;

    /// <summary>The flat colour a painted material holds, as the author's sRGB (the inverse of the write in <see cref="Paint"/>) and its
    /// alpha; false when the material has no colour property. This is the readback of a tint, next to <c>model-opacity-readback</c>.</summary>
    public static bool ReadTint(Material material, out float[] srgb, out float alpha)
    {
        srgb = Array.Empty<float>(); alpha = 1f;
        if (material == null || !material.HasProperty(ColorId)) return false;
        var colour = material.GetColor(ColorId);
        srgb = Glow.IsHdr(material, ColorName)
            ? new[] { ColourSpace.ToSrgb(colour.r), ColourSpace.ToSrgb(colour.g), ColourSpace.ToSrgb(colour.b) }
            : new[] { colour.r, colour.g, colour.b };
        alpha = colour.a;
        return true;
    }

    /// <summary>The source on the game's flat surface shader. Relief maps and an already active emission cross over; the colour is
    /// <paramref name="tint"/> alone (no albedo, vertex-layer or procedural colour), or without one the source's own texture and colour.</summary>
    private static Material OnSurfaceShader(Material source, float[]? tint)
    {
        var shader = Shaders.Find(Glow.SurfaceShader);
        if (shader == null) throw new InvalidOperationException("model-surface-shader-unavailable");
        var material = new Material(shader) { name = source.name + " (Forge look)" };
        try
        {
            if (!material.HasProperty(ColorId)) throw new InvalidOperationException("model-surface-colour-unavailable");
            CopyTexture(source, material, BumpMap);
            CopyTexture(source, material, MetallicGlossMap);
            var own = source.HasProperty(ColorId) ? source.GetColor(ColorId) : Color.white;
            if (tint != null) material.SetColor(ColorId, Glow.Value(material, ColorName, new Color(tint[0], tint[1], tint[2], own.a), 1f));
            else
            {
                material.SetColor(ColorId, own);
                CopyTexture(source, material, MainTex);
                if (source.HasProperty(MainTex) && material.HasProperty(MainTex))
                {
                    material.SetTextureScale(MainTex, source.GetTextureScale(MainTex));
                    material.SetTextureOffset(MainTex, source.GetTextureOffset(MainTex));
                }
            }
            Glow.Preserve(source, material);
            return material;
        }
        catch { UnityEngine.Object.Destroy(material); throw; }
    }

    private static void CopyTexture(Material source, Material target, int property)
    {
        if (!source.HasProperty(property) || !target.HasProperty(property)) return;
        var texture = source.GetTexture(property);
        if (texture != null) target.SetTexture(property, texture);
    }
}
