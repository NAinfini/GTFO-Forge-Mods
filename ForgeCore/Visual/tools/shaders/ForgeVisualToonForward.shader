// ForgeVisual toon, forward entry (prototype "forward"): an opaque forward pass the game draws after its deferred lighting. It lights the
// surface itself from the game's clustered lights (point, effect and spot lights with their shadow atlas), its indirect volume and its
// volumetric fog (ForgeToon.hlsl), all lights summed into one equivalent light stepped once into a lit and a shaded tone (the rest added
// without a step); in the lobby (LOBBY_RENDERING_ENABLED) the lobby's three lights join that sum and its ambient cube replaces the volume. Metal
// parts (the surface map) reflect a matcap and a highlight, dielectrics nothing. It writes no G-buffer: the game's thermal sight, screen
// reflections and deferred decals do not see it. The outline is a second pass (the back faces pushed out along the welded normals).
Shader "ForgeVisual/ToonForward"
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
        _HighlightColor ("Highlight colour", Color) = (1,1,1,1)
        _HighlightSize ("Highlight size", Range(0,1)) = 0.05
        _HighlightSoftness ("Highlight softness", Range(0,0.2)) = 0.01
        _MidTone ("Terminator mid tone", Range(0,1)) = 0.5
        _MetallicGlossMap ("Metal (R) and smoothness (G)", 2D) = "black" {}
        [HideInInspector] _OutlineNormals ("Welded outline normals in UV2", Float) = 0
        _EmissiveMap ("Emission", 2D) = "black" {}
        [HDR] _EmissiveColor ("Emission colour", Color) = (1,1,1,1)
        _EnableEmissive ("Enable emission", Float) = 0
    }
    SubShader
    {
        Tags { "Queue" = "Geometry" "RenderType" = "Opaque" }
        Pass
        {
            Name "FORWARD"
            Tags { "LightMode" = "ForwardBase" }
            Cull Back
            ZWrite On
            ZTest LEqual

            CGPROGRAM
            #pragma vertex ToonVert
            #pragma fragment ToonForwardFrag
            #pragma target 5.0
            #pragma multi_compile _ FPS_RENDERING_ALLOWED ENABLE_FPS_RENDERING
            #pragma multi_compile _ LOBBY_RENDERING_ENABLED
            #pragma multi_compile_local _ _ALPHATEST_ON
            // Unity 2019.4.21's shader compiler crashes in its HLSL optimiser on Zen 5 CPUs; unoptimised is fast enough here.
            #pragma enable_d3d11_debug_symbols
            #include "ForgeToon.hlsl"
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
        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            Cull Back
            ZWrite On
            ZTest LEqual

            CGPROGRAM
            #pragma vertex ToonShadowVert
            #pragma fragment ToonShadowFrag
            #pragma target 5.0
            #pragma multi_compile_shadowcaster
            #pragma multi_compile_local _ _ALPHATEST_ON
            #pragma enable_d3d11_debug_symbols
            #include "ForgeToon.hlsl"
            ENDCG
        }
    }
    Fallback Off
}
