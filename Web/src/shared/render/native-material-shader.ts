/** Shader pieces the native layered materials (native-bark-material.ts, native-mls-material.ts) share. */

/** Replaces one of Three's shader chunks, failing loudly when a Three update removed it. */
export function replaceChunk(source: string, name: string, replacement: string): string {
    const marker = `#include <${name}>`;
    if (!source.includes(marker)) throw Error(`Three shader no longer contains ${marker}`);
    return source.replace(marker, replacement);
}

/** GTFO's normal maps keep X in R x A and Y in G (Unity's UnpackNormal). */
export const nativeNormalGlsl = /* glsl */ `
vec2 nativeNormalXy(vec4 packed) {
    return vec2(packed.r * packed.a, packed.g) * 2.0 - 1.0;
}
vec3 nativeNormal(vec2 xy) {
    return vec3(xy, sqrt(1.0 - clamp(dot(xy, xy), 0.0, 1.0)));
}
// A normal map read through the model's own UVs. The native exporter reflects UV.v but keeps tangent.w: glTF's bitangent is
// therefore the negative of the reflected Unity bitangent.
vec3 nativeMeshNormal(vec4 packed) {
    vec2 xy = nativeNormalXy(packed);
    xy.y = -xy.y;
    return nativeNormal(xy);
}
`;
