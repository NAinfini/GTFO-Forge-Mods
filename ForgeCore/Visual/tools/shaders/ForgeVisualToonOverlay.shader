// ForgeVisual toon, the overlay of the deferred entry: drawn over a ForgeVisual/ToonDeferred surface (same mesh, same material values) in the
// transparent queue. It takes the frame the game lit (one shared grab per frame), undoes the game's fog and the surface's own emission and
// albedo to get the light that reached the surface, and steps that light once into a shade and a lit tone: the step's coordinate is the
// clustered lights' equivalent direction (ForgeToon.hlsl, the forward entry's sum, read here without the shadow atlas) where those lights
// explain the light measured, gated by the measure itself (light no brighter than the game's ambient there is shade, 16 times the ambient fully
// lit), which holds the game's shadows and the lights the table does not list. Metal parts (the surface map) add the matcap and the highlight;
// then the rim and the fog go back on. A second pass draws the outline. The lit tone is the game's own light, so its gradient is the game's.
Shader "ForgeVisual/ToonOverlay"
{
    Properties
    {
        _MainTex ("Base colour", 2D) = "white" {}
        _Color ("Base tint", Color) = (1,1,1,1)
        [Normal] _BumpMap ("Normal map", 2D) = "bump" {}
        _UseNormalMap ("Use normal map", Float) = 0
        _ShadeColor ("Shade colour", Color) = (0.45,0.42,0.55,1)
        _ShadeRamp ("Shade ramp", 2D) = "white" {}
        _UseShadeRamp ("Use shade ramp", Float) = 0
        _ShadeThreshold ("Shade threshold", Range(0,1)) = 0.5
        _ShadeSoftness ("Shade softness", Range(0,0.5)) = 0.03
        _OutlineColor ("Outline colour", Color) = (0,0,0,1)
        _OutlineWidth ("Outline width (px at 1080p, within 2 m)", Range(0,8)) = 1
        _RimColor ("Rim colour", Color) = (1,1,1,1)
        _RimPower ("Rim power", Range(0.5,8)) = 4
        _RimStrength ("Rim strength", Range(0,2)) = 0.3
        _MidTone ("Terminator mid tone", Range(0,1)) = 0.5
        _HighlightColor ("Highlight colour", Color) = (1,1,1,1)
        _HighlightSize ("Highlight size", Range(0,1)) = 0.05
        _HighlightSoftness ("Highlight softness", Range(0,0.2)) = 0.01
        _MetallicGlossMap ("Metal (R) and smoothness (G)", 2D) = "black" {}
        [HideInInspector] _OutlineNormals ("Welded outline normals in UV2", Float) = 0
        _EmissiveMap ("Emission", 2D) = "black" {}
        [HDR] _EmissiveColor ("Emission colour", Color) = (1,1,1,1)
        _EnableEmissive ("Enable emission", Float) = 0
    }
    SubShader
    {
        Tags { "Queue" = "Transparent-100" "RenderType" = "Transparent" "IgnoreProjector" = "True" "ForceNoShadowCasting" = "True" }
        GrabPass { "_ForgeToonLit" }
        Pass
        {
            Name "STEP"
            Cull Back
            ZWrite Off
            ZTest LEqual
            Offset -1, -1
            Blend One Zero

            CGPROGRAM
            #pragma vertex ToonVert
            #pragma fragment frag
            #pragma target 5.0
            #pragma multi_compile _ FPS_RENDERING_ALLOWED ENABLE_FPS_RENDERING
            #pragma multi_compile _ LOBBY_RENDERING_ENABLED
            #pragma multi_compile_local _ _ALPHATEST_ON
            // Unity 2019.4.21's shader compiler crashes in its HLSL optimiser on Zen 5 CPUs; unoptimised is fast enough here.
            #pragma enable_d3d11_debug_symbols
            #include "ForgeToon.hlsl"

            sampler2D _ForgeToonLit;

            float4 frag(ToonV2F i) : SV_Target
            {
#ifdef LOBBY_RENDERING_ENABLED
                // In the lobby the surface under it already drew itself toon (ForgeVisualToonDeferred's forward pass).
                discard;
#endif
                ToonCut(i.uv);
                float3 frame = tex2Dproj(_ForgeToonLit, i.grab).rgb;
                float3 n = ToonNormal(i);
                float3 toEye = normalize(_WorldSpaceCameraPos - i.world);
                float3 emission = ToonEmission(i.uv);
                float2 pixel = ToonPixel(i.pos);
                float3 surface = frame, transmit = float3(1.0, 1.0, 1.0), inscatter = float3(0.0, 0.0, 0.0);
                if (_VolumesEnabled != 0.0)
                {
                    float4 fog = tex3Dlod(_FogVolume, float4(ToonFroxel(i.world, pixel), 0.0));
                    transmit = exp2(-fog.a * _FogColor.rgb * 1.442695);
                    inscatter = fog.rgb;
                    surface = max(frame - inscatter, 0.0) / max(transmit, 0.001);
                }
                float3 albedo = max(ToonBase(i.uv).rgb, 0.02);
                float3 light = max(surface - emission, 0.0) / albedo;
                float level = max(ToonLuminance(light), 1e-5);
                float ambient = max(ToonLuminance(ToonAmbient(i.world, pixel, n)), 1e-5);
                // The measured step: light no brighter than the ambient is shade, 16 times the ambient fully lit. It holds every shadow the game
                // drew and every light, also one the clustered table does not have (a Unity light such as a flashlight), but no direction.
                float measured = saturate(log2(max(level / ambient, 1.0)) / 4.0);
                // The clustered lights summed into one equivalent light, as the forward entry does, give the direction; they are trusted as far as
                // they explain the direct light measured here (the game's light * N.L / pi), so where an unlisted light dominates the measure decides.
                // Where the measure says shadow the step stays shaded whatever the direction says.
                ToonLights g = ToonGather(i.world, pixel, n, false);
                float coherent;
                float3 toLight = ToonDirection(g, n, coherent);
                float wrap = saturate(dot(n, toLight) * 0.5 + 0.5);
                float trust = g.weight > 1e-6 ? saturate(ToonLuminance(g.direct) * FORGE_INV_PI / max(level - ambient, 1e-4)) : 0.0;
                float t = lerp(measured, min(wrap, saturate(2.0 * measured)), trust);
                float3 lit = ToonStep(t);
                float3 toonLight = light * lerp(ToonShadeTint(albedo, t), float3(1.0, 1.0, 1.0), lit);
                float metal;
                float3 reflected = ToonMetal(i.uv, albedo, n, toEye, toLight, toonLight,
                    g.lit * lit * (coherent * trust * saturate(2.0 * measured) * FORGE_INV_PI), metal);
                float3 colour = albedo * (1.0 - metal) * toonLight + reflected + _RimColor.rgb * ToonRim(n, toEye) * level + emission;
                return float4(colour * transmit + inscatter, 1.0);
            }
            ENDCG
        }
        Pass
        {
            Name "OUTLINE"
            Cull Front
            ZWrite On
            ZTest LEqual

            CGPROGRAM
            #pragma vertex ToonOutlineVert
            #pragma fragment ToonOutlineFrag
            #pragma target 5.0
            #pragma multi_compile _ FPS_RENDERING_ALLOWED ENABLE_FPS_RENDERING
            #pragma multi_compile _ LOBBY_RENDERING_ENABLED
            #pragma multi_compile_local _ _ALPHATEST_ON
            #pragma enable_d3d11_debug_symbols
            #include "ForgeToon.hlsl"
            ENDCG
        }
    }
    Fallback Off
}
