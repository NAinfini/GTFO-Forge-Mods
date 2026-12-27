import type {ResourceBytes, ResourceDefinition, ResourceReference, ResourceTransform, SourceObjectIdentity} from './resource-contracts.ts';
import type {NativeResourceLocator} from './resource-locator.ts';

export const resourceModelTiers = ['original', 'low'] as const;
export type ResourceModelTier = (typeof resourceModelTiers)[number];
export interface ResourceEvidence {
    path: string;
    sha256: string;
    selector: string;
}

/** Exact selection under a native root; never another identity or a preview URL. */
export interface ResourceNativeSelection {
    sourceRevision: string;
    childPath: readonly string[];
    /** Exact sibling indices disambiguate duplicate native child names. */
    childIndices?: readonly number[];
    object: SourceObjectIdentity | null;
    materialSlots: readonly SourceObjectIdentity[];
}
interface ResourceSocket {
    /** Author-owned key, never an invented GTFO slot. */
    id: string;
    node: string;
    position: ResourceTransform['position'];
    rotation: ResourceTransform['rotation'];
}
export type ResourceModelVariant =
    | {available: false; reason: string}
    | {
          available: true;
          payload: {kind: 'native'} | {kind: 'bytes'; data: ResourceBytes};
          selection: ResourceNativeSelection | null;
          materials: readonly {slot: string; renderer: string; source: SourceObjectIdentity | null; material: ResourceReference}[];
          skin: {rig: ResourceReference; bones: readonly {node: string; bone: string}[]; evidence: ResourceEvidence} | null;
          animations: readonly ResourceReference[];
      };
export interface ModelResourceDescription {
    kind: 'model';
    variants: Record<ResourceModelTier, ResourceModelVariant>;
    sockets: readonly ResourceSocket[];
    collisionParts: readonly {id: string; node: string; shape: ResourceReference; local: ResourceTransform}[];
    /** Gameplay roles, health and destruction behavior belong to the consuming work. */
    hitParts: readonly {id: string; node: string; collisionPart: string}[];
}
type ResourceTextureChannel = 'baseColor' | 'metallicRoughness' | 'normal' | 'occlusion' | 'emissive';
export interface MaterialResourceDescription {
    kind: 'material';
    workflow: 'metallic-roughness';
    baseColor: readonly [number, number, number, number];
    metallic: number;
    roughness: number;
    emissive: readonly [number, number, number];
    alphaMode: 'opaque' | 'mask' | 'blend';
    alphaCutoff: number;
    doubleSided: boolean;
    textures: readonly {
        channel: ResourceTextureChannel;
        texture: ResourceReference;
        colorSpace: 'srgb' | 'linear';
        uv: number;
        sampler: {wrapS: 'repeat' | 'clamp' | 'mirror'; wrapT: 'repeat' | 'clamp' | 'mirror'; min: 'nearest' | 'linear'; mag: 'nearest' | 'linear'};
    }[];
}
export interface TextureResourceDescription {
    kind: 'texture';
    data: ResourceBytes;
    mime: 'image/png' | 'image/jpeg' | 'image/ktx2';
    width: number;
    height: number;
}
export interface RigResourceDescription {
    kind: 'rig';
    bones: readonly {id: string; parent: string | null; rest: ResourceTransform; inverseBindMatrix: readonly number[]}[];
}
export interface AnimationResourceDescription {
    kind: 'animation';
    rig: ResourceReference;
    data: ResourceBytes;
    duration: number;
    tracks: readonly {bone: string; property: 'translation' | 'rotation' | 'scale'}[];
}
export type CollisionResourceDescription = {kind: 'collision'} & (
    | {shape: 'box'; size: ResourceTransform['scale']}
    | {shape: 'sphere'; radius: number}
    | {shape: 'capsule'; radius: number; height: number; axis: 'x' | 'y' | 'z'}
    | {shape: 'mesh'; data: ResourceBytes; convex: boolean}
);
export interface AudioResourceDescription {
    kind: 'audio';
    data: ResourceBytes;
    codec: 'wav' | 'flac' | 'ogg';
    sampleRate: number;
    channels: number;
}
export type ResourceDescription =
    | ModelResourceDescription
    | MaterialResourceDescription
    | TextureResourceDescription
    | RigResourceDescription
    | AnimationResourceDescription
    | CollisionResourceDescription
    | AudioResourceDescription
    | {kind: 'composition'};

/** Offline extension of the existing definition, not a second registry or production writer.
 * Base source/revision/provenance, references and compositions retain their existing semantics. */
export type OfflineResourceDefinition = ResourceDefinition & {
    locator: NativeResourceLocator | null;
    description: ResourceDescription;
};
export interface ResourceUse {
    reference: ResourceReference;
    /** Required for a model; inherited through a composition. Never substitutes a missing tier. */
    tier: ResourceModelTier | null;
}
export type ResourceScope =
    | {kind: 'weapon' | 'level'; roots: readonly ResourceUse[]}
    | {kind: 'rundown'; levels: readonly {id: string; roots: readonly ResourceUse[]}[]};
