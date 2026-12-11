// ForgeVisual's one toon shader: everything both lighting entries share (the author's parameters, the vertex path, the toon ramp, rim
// and highlight, the outline hull, the alpha cut-out). ForgeVisualToonForward.shader lights it itself from the game's clustered lights;
// ForgeVisualToonDeferred writes the game's G-buffer and ForgeVisualToonOverlay steps the game's own lighting afterwards. Only the entry
// differs. ForgeVisualLitCutout (the gear shader with an alpha test) shares the vertex path, the cut-out and the light reading.
//
// The game's lighting data, read from its own compiled shaders (Mods/ForgeCore/evidence/toon-render-pipeline.md): globals set by the game's
// ClusteredRendering and PreLitVolume, declared here under the same names so Unity binds them. Light colours and the fog are in the game's
// linear HDR units before its exposure, so everything below adds up in those units and the game's exposure treats it like its own surfaces.
#ifndef FORGE_TOON_INCLUDED
#define FORGE_TOON_INCLUDED

#include "UnityCG.cginc"

// ---- the author's parameters (one list for every lighting entry; the overlay reads the same names) ----
sampler2D _MainTex; float4 _MainTex_ST;
float4 _Color;
float _Cutoff;
sampler2D _BumpMap;
float _UseNormalMap;
float4 _ShadeColor;
sampler2D _ShadeRamp;
float _UseShadeRamp;
float _ShadeThreshold, _ShadeSoftness;
float4 _OutlineColor;
float _OutlineWidth;
float4 _RimColor;
float _RimPower, _RimStrength;
float4 _HighlightColor;
float _HighlightSize, _HighlightSoftness;
// The gear shader's surface map (metal in red, smoothness in green), copied from the lit material (Toon.From); without one (black) the surface is
// a matte dielectric.
sampler2D _MetallicGlossMap;
float _MidTone;
// 1 when the mesh carries the welded outline normals in its second UV set (ImportedModels does that for a skinned model; OutlineNormals).
float _OutlineNormals;
sampler2D _EmissiveMap;
float4 _EmissiveColor;
float _EnableEmissive;

// ---- the game's globals ----
float4x4 _FPS_VP;
float _FPSWeight;
float3 _ClusterSize;
float _ClusterFarZ;
float _NearPeak;
float VSM_ShadowResInv;
float4 _ShadowAtlas_TexelSize;
float _VolumesEnabled;
float3 _LitVolumeSizeRcp;
float _FogConversionFrom;
float4 _FogColor;
StructuredBuffer<uint4> _LightCluster;
float4 _PointPosInvRangeSq[32];
float4 _PointColorPhysical[32];
float4 _EffectPosInvRangeSq[32];
float4 _EffectColorPhysical[32];
float4 _SpotPosInvRangeSq[32];
float4 _SpotColor[32];
float4 _SpotParams[32];
float4x4 _SpotVP[32];
// The local player's flashlight among the spot lights (-1: none), set by the game's ClusteredRendering (ToonGather).
int _FPSSpotIndex;
sampler3D _FogVolume;
sampler3D _IndirectVolume;
sampler2D _ShadowAtlas;
// The lobby (the game's global keyword LOBBY_RENDERING_ENABLED; the level's ambient and fog volumes are not part of its lighting): three
// directional lights and an ambient cube, read from the FORWARD lobby variant of Cell/Player/CustomGearShader
// (evidence/toon-render-pipeline.md). The light colours are the Unity lights' colour times intensity as set, in gamma units; see ToonLobbyLight.
float3 _LobbyLightDir, _LobbyLightColor, _LobbyLight2Dir, _LobbyLight2Color, _LobbyLight3Dir, _LobbyLight3Color;
float _LobbyAmbientIntensity;
samplerCUBE _LobbyCubemap;

#define FORGE_INV_PI 0.3183099

struct ToonIn
{
    float4 vertex : POSITION;
    float3 normal : NORMAL;
    float4 tangent : TANGENT;
    float2 uv : TEXCOORD0;
    // The outline normal in the vertex's tangent frame, octahedral (OutlineNormals.Encode); a mesh without it reads (0, 0), its own normal.
    float2 uv2 : TEXCOORD1;
};

struct ToonV2F
{
    float4 pos : SV_POSITION;
    float2 uv : TEXCOORD0;
    float3 world : TEXCOORD1;
    float3 normal : TEXCOORD2;
    float3 tangent : TEXCOORD3;
    float3 bitangent : TEXCOORD4;
    float4 grab : TEXCOORD5;
};

// The game's first-person items (gear materials with its FPS keyword) are drawn with the item camera's projection, blended by _FPSWeight,
// exactly as Cell/Player/CustomGearShader's vertex program does; lighting stays at the real world position.
float4 ToonClip(float3 world)
{
    float4 clip = mul(UNITY_MATRIX_VP, float4(world, 1.0));
#if defined(FPS_RENDERING_ALLOWED) || defined(ENABLE_FPS_RENDERING)
    if (_FPSWeight > 0.0) clip = lerp(clip, mul(_FPS_VP, float4(world, 1.0)), _FPSWeight);
#endif
    return clip;
}

ToonV2F ToonVert(ToonIn v)
{
    ToonV2F o;
    o.world = mul(unity_ObjectToWorld, v.vertex).xyz;
    o.pos = ToonClip(o.world);
    o.uv = TRANSFORM_TEX(v.uv, _MainTex);
    o.normal = UnityObjectToWorldNormal(v.normal);
    o.tangent = UnityObjectToWorldDir(v.tangent.xyz);
    o.bitangent = cross(o.normal, o.tangent) * v.tangent.w * unity_WorldTransformParams.w;
    o.grab = ComputeGrabScreenPos(o.pos);
    return o;
}

float3 ToonNormal(ToonV2F i)
{
    float3 n = normalize(i.normal);
    if (_UseNormalMap > 0.5)
    {
        float3 t = UnpackNormal(tex2D(_BumpMap, i.uv));
        n = normalize(t.x * i.tangent + t.y * i.bitangent + t.z * n);
    }
    return n;
}

float4 ToonBase(float2 uv) { return tex2D(_MainTex, uv) * _Color; }

// The alpha cut-out (_ALPHATEST_ON): a pixel whose base-colour alpha is below _Cutoff is not drawn. Every pass that writes the surface or its
// depth calls it (the G-buffer, the forward colour, the overlay, the outline and the shadow), so eyelashes and hair cards cut the same way
// everywhere.
void ToonCut(float2 uv)
{
#ifdef _ALPHATEST_ON
    clip(ToonBase(uv).a - _Cutoff);
#endif
}

float3 ToonEmission(float2 uv) { return _EnableEmissive * 4.0 * _EmissiveColor.a * _EmissiveColor.rgb * tex2D(_EmissiveMap, uv).rgb; }

float ToonLuminance(float3 c) { return dot(c, float3(0.2126, 0.7152, 0.0722)); }

// The step from shade to light, per colour channel: the shade ramp's colour (left dark, right lit; a grey ramp steps every channel alike) when
// given, else a band at _ShadeThreshold _ShadeSoftness wide.
float3 ToonStep(float t)
{
    float band = smoothstep(_ShadeThreshold - _ShadeSoftness, _ShadeThreshold + _ShadeSoftness, t);
    float3 ramp = tex2Dlod(_ShadeRamp, float4(saturate(t), 0.5, 0.0, 0.0)).rgb;
    return _UseShadeRamp > 0.5 ? ramp : float3(band, band, band);
}

// The shade's tint at step coordinate t: _ShadeColor times half of the surface's own hue (its colour at full brightness), so a shaded surface
// keeps its colour instead of going grey; and, without a ramp, a second band FORGE_MID_WIDTH wide on the shade side of the step (the
// terminator's mid tone, _MidTone strong) halfway to the light, warmer and taking more of the surface's hue. Both are multiplied into the light,
// so the surface's own texture stays underneath.
#define FORGE_MID_WIDTH 0.12
float3 ToonShadeTint(float3 base, float t)
{
    float3 hue = base / max(max(base.r, max(base.g, base.b)), 1e-3);
    float3 deep = _ShadeColor.rgb * lerp(float3(1.0, 1.0, 1.0), hue, 0.5);
    float3 mid = lerp(_ShadeColor.rgb, float3(1.0, 1.0, 1.0), 0.55) * lerp(float3(1.0, 1.0, 1.0), hue, 0.8) * float3(1.0, 0.94, 0.88);
    float edge = _ShadeThreshold - FORGE_MID_WIDTH;
    float band = smoothstep(edge - _ShadeSoftness, edge + _ShadeSoftness, t) * (_UseShadeRamp > 0.5 ? 0.0 : saturate(_MidTone));
    return lerp(deep, mid, band);
}

// The highlight of a metal surface: a stepped band around the half vector, narrow and full on a smooth surface, up to five times as wide and a
// quarter as bright on a rough one (_HighlightSize is its width at full smoothness).
float ToonHighlight(float3 n, float3 toLight, float3 toEye, float smooth)
{
    float h = saturate(dot(n, normalize(toLight + toEye)));
    float edge = 1.0 - _HighlightSize * (1.0 + 4.0 * (1.0 - smooth));
    return smoothstep(edge - _HighlightSoftness, edge + _HighlightSoftness, h) * lerp(0.25, 1.0, smooth);
}

// What a metal surface reflects, as a matcap made here from the normal in view space (no texture): a room brighter above than below with a
// darker band at the horizon and one soft key from the upper left. A smooth surface shows that contrast and a tight key; a rough one flattens
// toward the room's mean and spreads the key. About 0.6 on average, multiplied by the light that reaches the surface, so a metal part keeps the
// toon step and never shines in the dark.
float ToonMatcap(float3 n, float smooth)
{
    float3 v = normalize(mul((float3x3)UNITY_MATRIX_V, n));
    float sky = smoothstep(-0.35, 0.75, v.y);
    float horizon = 1.0 - smoothstep(0.0, 0.35, abs(v.y + 0.05));
    float room = lerp(0.18, 1.0, sky) * (1.0 - 0.6 * horizon);
    float key = pow(saturate(dot(v, float3(-0.4683, 0.5724, 0.6730))), lerp(4.0, 64.0, smooth));
    return lerp(0.55, room, 0.2 + 0.8 * smooth) + key * lerp(0.3, 1.5, smooth);
}

float ToonRim(float3 n, float3 toEye) { return pow(saturate(1.0 - dot(n, toEye)), max(_RimPower, 0.01)) * _RimStrength; }

// ---- reading the game's light, fog and ambient volumes at a world point ----

// Where a pixel looks up the game's screen-aligned lighting data (the light cluster, the fog and indirect-light volumes): the pixel it is
// drawn on, SV_Position over _ScreenParams (top-left origin), exactly as the game's own Clustering/ClusterDeferred and GTFO/Glass do; not the
// world point projected by UNITY_MATRIX_VP. A first-person surface is drawn with the item camera's projection (_FPS_VP), and while a sight is
// raised the world camera's field of view shrinks far more than the item camera's (the HEL rifle's Sight_13: world 25 degrees, item 10), so
// the real position of the arms and body projects far off the screen and read the edge cells and the far side of the volumes.
float2 ToonPixel(float4 svPosition) { return svPosition.xy / _ScreenParams.xy; }

// A world point's coordinate in the game's froxel volumes (fog and indirect light) where it is drawn at screen position `uv`: the distance
// coordinate is sqrt of the distance over the far plane, scaled by _FogConversionFrom.
float3 ToonFroxel(float3 world, float2 uv)
{
    float z = sqrt(saturate(distance(world, _WorldSpaceCameraPos) / _ProjectionParams.z * _FogConversionFrom));
    return float3(uv, z);
}

// The game's indirect (ambient) light at a surface point drawn at screen position `uv`: at the distance of a point a little off the surface
// along its normal, as its forward glass does; in the lobby the lobby's ambient cube along the normal at its blurriest level, as the gear
// shader takes it there.
float3 ToonAmbient(float3 world, float2 uv, float3 n)
{
#ifdef LOBBY_RENDERING_ENABLED
    return max(texCUBElod(_LobbyCubemap, float4(n, 7.0)).rgb * _LobbyAmbientIntensity, 0.0);
#else
    float d = distance(world, _WorldSpaceCameraPos);
    float3 p = world + n * (min(d * 0.05, 0.5) * (1.0 - exp2(-d * 1.442695)));
    float3 ambient = max(tex3Dlod(_IndirectVolume, float4(ToonFroxel(p, uv), 0.0)).rgb, 0.0);
    return _VolumesEnabled != 0.0 ? ambient : float3(0.0, 0.0, 0.0);
#endif
}

// The game's volumetric fog in front of a surface point drawn at screen position `uv`: colour times exp(-depth * _FogColor) plus the
// in-scattered light. The lobby has none (its gear shader variant binds no fog volume); a level's _VolumesEnabled and fog volume may still be
// set there from the last level.
float3 ToonFog(float3 colour, float3 world, float2 uv)
{
#ifdef LOBBY_RENDERING_ENABLED
    return colour;
#else
    float4 fog = tex3Dlod(_FogVolume, float4(ToonFroxel(world, uv), 0.0));
    float3 fogged = colour * exp2(-fog.a * _FogColor.rgb * 1.442695) + fog.rgb;
    return _VolumesEnabled != 0.0 ? fogged : colour;
#endif
}

// A lobby light in the units the game lights the lobby's own surfaces with. The lobby camera renders deferred with
// Hidden/GTFO-LobbyDeferredShading, Unity's per-light pass: diffuse = albedo x _LightColor x N.L with no 1/pi, and with the project's
// lightsUseLinearIntensity off Unity turns colour x intensity from gamma to linear for _LightColor. The game's script sets _LobbyLightColor to
// the same Light's colour x intensity without that conversion (CM_PageLoadoutLighting.InternalOnPreCull), so the lobby's white key and rim
// lights (1.7 and 2.0) are linearised here and the red fill (0.75) loses weight against them as it does on the lit characters; the pi
// cancels the 1/pi the forward sum divides every light by (evidence/toon-render-pipeline.md).
float3 ToonLobbyLight(float3 c)
{
    c = max(c, 0.0);
    float3 lin = c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
    return lin * UNITY_PI;
}

// The game's light-cluster cell of a world point drawn at screen position `uv` (Glass and ClusterDeferred: x across, y down the screen, z by
// sqrt of eye depth over _ClusterFarZ; cell index (z * Y + y) * X + x).
uint4 ToonCluster(float3 world, float2 uv)
{
    float eye = -mul(UNITY_MATRIX_V, float4(world, 1.0)).z;
    float3 cell = floor(float3(uv.x * _ClusterSize.x, uv.y * _ClusterSize.y, sqrt(saturate(eye / _ClusterFarZ)) * _ClusterSize.z - 0.5));
    cell = clamp(cell, 0.0, _ClusterSize - 1.0);
    return _LightCluster[(uint)((cell.z * _ClusterSize.y + cell.y) * _ClusterSize.x + cell.x)];
}

// A point or effect light's colour at a distance: the game's window times (1 / (d^2 + softening) + window), softened by _NearPeak for
// lights whose colour alpha is below one.
float3 ToonPointLight(float4 posInvRangeSq, float4 colourPhysical, float3 world, out float3 toLight)
{
    float3 delta = posInvRangeSq.xyz - world;
    float d2 = dot(delta, delta);
    toLight = delta * rsqrt(max(d2, 1e-8));
    float window = saturate(1.0 - d2 * posInvRangeSq.w);
    return colourPhysical.rgb * window * (1.0 / (d2 + (1.0 - colourPhysical.w) * _NearPeak + 0.001) + window);
}

// The game's shadow-atlas read (ClusterDeferred): a cubic B-spline filter over a 4 x 4 texel footprint in four bilinear taps, on both
// channels (the exponential depth and the mask), before the exponential test. One bilinear tap shows the atlas texels as hard blocks where a
// body shadows itself.
float2 ToonShadowTaps(float2 atlas)
{
    float2 p = atlas * _ShadowAtlas_TexelSize.zw - 0.5;
    float2 f = frac(p);
    p -= f;
    float2 a = 1.0 - f, b = 2.0 - f, c = 3.0 - f;
    float2 w0 = a * a * a, w1 = b * b * b - 4.0 * w0, w2 = 6.0 * w0 + c * c * c - 4.0 * b * b * b;
    float2 w3 = 6.0 - w0 - w1 - w2;
    float2 g0 = w0 + w1, g1 = w2 + w3;
    float2 t0 = (p - 0.5 + w1 / g0) * _ShadowAtlas_TexelSize.xy, t1 = (p + 1.5 + w3 / g1) * _ShadowAtlas_TexelSize.xy;
    float2 s = g0 / (g0 + g1);
    float2 row0 = lerp(tex2Dlod(_ShadowAtlas, float4(t1.x, t0.y, 0.0, 0.0)).xy, tex2Dlod(_ShadowAtlas, float4(t0.x, t0.y, 0.0, 0.0)).xy, s.x);
    float2 row1 = lerp(tex2Dlod(_ShadowAtlas, float4(t1.x, t1.y, 0.0, 0.0)).xy, tex2Dlod(_ShadowAtlas, float4(t0.x, t1.y, 0.0, 0.0)).xy, s.x);
    return lerp(row1, row0, s.y);
}

// A spot light without its shadow: its view-projection square and falloff; `s` is the point in the light's projection.
float3 ToonSpotUnshadowed(uint k, float3 world, out float3 toLight, out float4 s)
{
    float3 delta = _SpotPosInvRangeSq[k].xyz - world;
    float d2 = dot(delta, delta);
    toLight = delta * rsqrt(max(d2, 1e-8));
    float window = saturate(1.0 - d2 * _SpotPosInvRangeSq[k].w);
    float falloff = window * (1.0 / (d2 + 0.001) + window);
    s = mul(_SpotVP[k], float4(world, 1.0));
    float2 xy = s.xy / s.w;
    float inside = (max(abs(xy.x), abs(xy.y)) < 1.0 - 4.0 * VSM_ShadowResInv ? 1.0 : 0.0) * saturate(s.w * 100.0);
    return _SpotColor[k].rgb * (inside * falloff);
}

// A spot light's shadow-atlas sample at `s` from the game's 8 x 5 RGHalf atlas (x: exponential shadow depth, y: cookie mask from _CookieTex).
float2 ToonSpotAtlas(uint k, float4 s)
{
    float2 xy = s.xy / s.w;
    float tile = _SpotParams[k].y;
    float2 atlas = saturate(xy * 0.5 + 0.5) * float2(0.125, 0.2) + float2(floor(tile / 5.0) * 0.125, fmod(tile, 5.0) * 0.2);
    return ToonShadowTaps(atlas);
}

// A spot light's exponential shadow occlusion from the atlas's red channel (`depth`).
float ToonSpotOcclusion(uint k, float4 s, float depth)
{
    return min(exp2((abs(depth) - (1.0 - s.z * _SpotParams[k].x)) * 144.2695), 1.0);
}

// A spot light with its cookie applied and its occlusion `shadow` left for the caller to apply.
float3 ToonSpotLight(uint k, float3 world, out float3 toLight, out float shadow)
{
    float4 s;
    float3 c = ToonSpotUnshadowed(k, world, toLight, s);
    float2 map = ToonSpotAtlas(k, s);
    shadow = ToonSpotOcclusion(k, s, map.x);
    return c * map.y;
}

// ---- every light at a point as one equivalent light (both lighting entries) ----
// Stepping each light on its own draws one terminator per light, so a body under several lamps shows several crossing shade lines. The lights
// are summed instead into one equivalent light, stepped once: its direction is the lights' directions weighted by their brightness, and the share
// of all the light it carries is how far that sum reaches (1 when every light comes from one side, 0 when lights from opposite sides cancel).
// The rest of the light, which has no common direction, is added per light without a step (half-Lambert squared). The direction changes
// smoothly from pixel to pixel, so there is no seam where one light takes over from another.
//
// The game lights a surface by light * N.L (half-Lambert for skin and cloth), so the lit tone is light * N.L too, never full light; it never
// drops below the shaded tone, so the step stays a step and not a dark seam. The shadow is the game's exponential one: soft where another body
// casts it, but on the side facing away the body shadows itself and the exponential test there follows the body's thickness (thin parts half
// lit, thick parts dark), which the game hides behind N.L = 0. The shaded tone and the direction therefore take each light's shadow stepped to
// all or nothing, as the game's deferred path leaves that side dark from that light; the lit tone takes the soft shadow.
struct ToonLights
{
    float3 toward;  // sum of brightness (shadow stepped) times the direction to the light
    float weight;   // sum of that brightness
    float3 lit;     // sum of colour times shadow: what reaches the lit side
    float3 shade;   // sum of colour times the stepped shadow: what the shaded tone is made from
    float3 soft;    // sum of colour times the smaller shadow times half-Lambert squared: the share without a common direction
    float3 direct;  // sum of colour times shadow times N.L, as the game lights it (the deferred overlay's yardstick)
};

void ToonAdd(inout ToonLights g, float3 c, float shadow, float3 toLight, float3 n)
{
    float stepped = smoothstep(0.5, 0.75, shadow);
    float w = ToonLuminance(c) * stepped;
    float nl = dot(n, toLight);
    float wrap = saturate(nl * 0.5 + 0.5);
    g.toward += toLight * w;
    g.weight += w;
    g.lit += c * shadow;
    g.shade += c * stepped;
    g.soft += c * (min(shadow, stepped) * wrap * wrap);
    g.direct += c * (shadow * saturate(nl));
}

// The game's clustered point, effect and spot lights at a world point drawn at screen position `uv`; the spot lights' cookie and shadow from
// its atlas when `shadows` (the deferred overlay takes both from the frame the game lit instead and skips the atlas). The local player's
// flashlight (_FPSSpotIndex) keeps its cookie (atlas G) and skips only its shadow depth (atlas R): when forward surfaces draw, that tile's R
// channel holds the shadow of the player's own gun (a rifle's scope over the beam darkens the upper half of whatever it lights), which the
// game's deferred lighting of the same frame does not show; a light at the eye casts its shadows behind what it lights, so little else is lost
// (evidence/toon-render-pipeline.md).
ToonLights ToonGather(float3 world, float2 uv, float3 n, bool shadows)
{
    ToonLights g = (ToonLights)0;
    float3 toLight;
    uint4 cell = ToonCluster(world, uv);
    uint mask = cell.x;
    [loop] while (mask != 0u)
    {
        uint k = firstbitlow(mask);
        mask &= ~(1u << k);
        ToonAdd(g, ToonPointLight(_PointPosInvRangeSq[k], _PointColorPhysical[k], world, toLight), 1.0, toLight, n);
    }
    mask = cell.y;
    [loop] while (mask != 0u)
    {
        uint k = firstbitlow(mask);
        mask &= ~(1u << k);
        ToonAdd(g, ToonPointLight(_EffectPosInvRangeSq[k], _EffectColorPhysical[k], world, toLight), 1.0, toLight, n);
    }
    mask = cell.z;
    [loop] while (mask != 0u)
    {
        uint k = firstbitlow(mask);
        mask &= ~(1u << k);
        float4 s;
        float3 c = ToonSpotUnshadowed(k, world, toLight, s);
        // HLSL's ?: evaluates both sides; a branch skips the atlas.
        float shadow = 1.0;
        [branch] if (shadows)
        {
            float2 map = ToonSpotAtlas(k, s);
            c *= map.y;
            if ((int)k != _FPSSpotIndex) shadow = ToonSpotOcclusion(k, s, map.x);
        }
        ToonAdd(g, c, shadow, toLight, n);
    }
    return g;
}

// The equivalent light's direction (the normal when there is no light) and the share of the light it carries.
float3 ToonDirection(ToonLights g, float3 n, out float coherent)
{
    float len = length(g.toward);
    coherent = len / max(g.weight, 1e-6);
    return len > 1e-6 ? g.toward / len : n;
}

// What a surface reflects on top of its diffuse, by its surface map (metal in red, smoothness in green): a metal part shows the matcap and the
// highlight in its own colour, both times the light on it (`light`, already stepped, and `highlightLight`); a dielectric reflects nothing here,
// so skin, cloth and hair never turn into plastic or chrome. `metal` is returned for the diffuse to keep only the dielectric share.
float3 ToonMetal(float2 uv, float3 base, float3 n, float3 toEye, float3 toLight, float3 light, float3 highlightLight, out float metal)
{
    float2 surface = tex2D(_MetallicGlossMap, uv).rg;
    metal = surface.x;
    float3 reflected = ToonMatcap(n, surface.y) * light + ToonHighlight(n, toLight, toEye, surface.y) * highlightLight * _HighlightColor.rgb;
    return base * metal * reflected;
}

// ---- the forward lighting (ForgeVisualToonForward, and ForgeVisualToonDeferred where a camera renders forward: the lobby) ----
float4 ToonForwardFrag(ToonV2F i) : SV_Target
{
    ToonCut(i.uv);
    float4 base = ToonBase(i.uv);
    float3 n = ToonNormal(i);
    float3 toEye = normalize(_WorldSpaceCameraPos - i.world);
    float2 pixel = ToonPixel(i.pos);
    ToonLights g = ToonGather(i.world, pixel, n, true);
#ifdef LOBBY_RENDERING_ENABLED
    // The lobby's three directional lights (direction toward the light), unshadowed as the gear shader draws them there, in the same sum.
    ToonAdd(g, ToonLobbyLight(_LobbyLightColor), 1.0, _LobbyLightDir, n);
    ToonAdd(g, ToonLobbyLight(_LobbyLight2Color), 1.0, _LobbyLight2Dir, n);
    ToonAdd(g, ToonLobbyLight(_LobbyLight3Color), 1.0, _LobbyLight3Dir, n);
#endif
    float coherent;
    float3 toLight = ToonDirection(g, n, coherent);
    float nl = dot(n, toLight);
    float wrap = saturate(nl * 0.5 + 0.5);
    float3 lit = ToonStep(wrap);
    float3 shade = g.shade * ToonShadeTint(base.rgb, wrap) * wrap;
    float3 diffuse = coherent * lerp(shade, max(g.lit * saturate(nl), shade), lit) + (1.0 - coherent) * g.soft;
    float3 ambient = ToonAmbient(i.world, pixel, n);
    // The game's diffuse is albedo * light * N.L / pi; the ambient takes the deep shade's tint.
    float3 lightAll = diffuse * FORGE_INV_PI + ambient * ToonShadeTint(base.rgb, 0.0);
    float metal;
    float3 reflected = ToonMetal(i.uv, base.rgb, n, toEye, toLight, lightAll, g.lit * lit * (coherent * FORGE_INV_PI), metal);
    float3 colour = base.rgb * (1.0 - metal) * lightAll + reflected;
    colour += _RimColor.rgb * ToonRim(n, toEye) * ToonLuminance(lightAll + ambient);
    colour += ToonEmission(i.uv);
    return float4(ToonFog(colour, i.world, pixel), 1.0);
}

// ---- the shadow: Unity's shadow caster (a pass with `#pragma multi_compile_shadowcaster`), cut out like the surface ----
struct ToonShadowV2F
{
    V2F_SHADOW_CASTER;
    float2 uv : TEXCOORD1;
};

ToonShadowV2F ToonShadowVert(appdata_base v)
{
    ToonShadowV2F o;
    TRANSFER_SHADOW_CASTER_NORMALOFFSET(o)
    o.uv = TRANSFORM_TEX(v.texcoord.xy, _MainTex);
    return o;
}

float4 ToonShadowFrag(ToonShadowV2F i) : SV_Target
{
    ToonCut(i.uv);
    SHADOW_CASTER_FRAGMENT(i)
}

// ---- the outline: the back faces pushed out along the normal, _OutlineWidth screen pixels (at 1080 lines) up to FORGE_OUTLINE_NEAR metres
// from the eye and thinner beyond, so a far body is not drawn in a line as thick as a near one (at least FORGE_OUTLINE_FAR of the width) ----
#define FORGE_OUTLINE_NEAR 2.0
#define FORGE_OUTLINE_FAR 0.4
// A back face is part of the line only near the silhouette, where it turns away from the eye. One that faces away more (the inside of a
// skirt, a sleeve or hair seen through an opening, and the reversed back copy of a double-sided surface, which lies on its front copy) is the
// surface seen from behind: drawn, it paints that inside black and fights the front copy in depth, so it is left out.
#define FORGE_OUTLINE_AWAY -0.5
// The direction the hull is pushed out along: the welded normal (OutlineNormals: the normals of every vertex at the same point averaged), so
// the two sides of a hard edge, a UV seam or a split between parts push to the same place and the line does not break there; its octahedral
// code in the vertex's tangent frame (bitangent = cross(normal, tangent) * tangent.w) follows the bones as the normal and tangent do. A mesh
// without it (or a material without _OutlineNormals) pushes along its own normal.
float3 ToonOutlineNormal(ToonIn v)
{
    float3 t = float3(v.uv2, 1.0 - abs(v.uv2.x) - abs(v.uv2.y));
    float fold = saturate(-t.z);
    t.xy += float2(t.x >= 0.0 ? -fold : fold, t.y >= 0.0 ? -fold : fold);
    float3 b = cross(v.normal, v.tangent.xyz) * v.tangent.w;
    float3 welded = normalize(t.x * v.tangent.xyz + t.y * b + t.z * v.normal);
    return _OutlineNormals > 0.5 ? welded : v.normal;
}

ToonV2F ToonOutlineVert(ToonIn v)
{
    ToonV2F o = ToonVert(v);
    float4 clipNormal = ToonClip(o.world + UnityObjectToWorldNormal(ToonOutlineNormal(v))) - o.pos;
    float2 dir = clipNormal.xy;
    float len = length(dir);
    dir = len > 1e-6 ? dir / len : float2(0.0, 0.0);
    float near = clamp(FORGE_OUTLINE_NEAR / max(o.pos.w, 1e-3), FORGE_OUTLINE_FAR, 1.0);
    o.pos.xy += dir * float2(_ScreenParams.y / _ScreenParams.x, 1.0) * (_OutlineWidth * near * 2.0 / 1080.0) * o.pos.w;
    // The push in pixel axes (D3D's pixel rows run down, against clip y), for ToonOutlineFrag.
#if UNITY_UV_STARTS_AT_TOP
    o.tangent = float3(dir.x, -dir.y, 0.0);
#else
    o.tangent = float3(dir, 0.0);
#endif
    return o;
}

// The outline colour as the surface beside it is lit (a black line stays black; a coloured line darkens with its room, so the game's
// exposure does not turn it white) and fogged like the surface.
// A back face whose normal points to the eye's side of its own plane is a layer wound against its normals (an MMD lining that faces only
// inward, laid on the points of its outer layer, as a skirt's inner side often is): it is no shell seen from behind, and its hull lies on the
// outer layer's front face at the same depth, painting it black. Its plane comes from the screen derivatives of the world point (one
// triangle's, exactly).
float4 ToonOutlineFrag(ToonV2F i) : SV_Target
{
    clip(_OutlineWidth - 0.001);
    float3 n = normalize(i.normal);
    float3 toEye = normalize(_WorldSpaceCameraPos - i.world);
    float3 face = cross(ddy(i.world), ddx(i.world));
    clip(dot(n, face) * -sign(dot(face, toEye)));
    clip(dot(n, toEye) - FORGE_OUTLINE_AWAY);
    // The hull keeps its surface's depth, moved sideways on the screen; moved toward where its surface recedes, it lands in front of the
    // surface it came from (a cloth's other layer, on the same points, wherever the skinned normal leans off the bent cloth's own) and paints
    // it black in jagged triangles. Such a hull is left out: a hull is drawn behind its own surface, never over it.
    float depth = dot(i.world - _WorldSpaceCameraPos, -UNITY_MATRIX_V[2].xyz);
    clip(-dot(float2(ddx(depth), ddy(depth)), i.tangent.xy));
    ToonCut(i.uv);
    float2 pixel = ToonPixel(i.pos);
    float3 light = ToonAmbient(i.world, pixel, n) + 0.02;
    return float4(ToonFog(_OutlineColor.rgb * light, i.world, pixel), 1.0);
}

#endif
