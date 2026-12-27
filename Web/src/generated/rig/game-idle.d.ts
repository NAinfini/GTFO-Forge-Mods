export interface RigVector { readonly x: number; readonly y: number; readonly z: number; }
export interface RigQuaternion extends RigVector { readonly w: number; }
export interface IdleJointSample { readonly pos?: RigVector; readonly rot: RigQuaternion; }
export declare const defaultHumanStructure: Readonly<Record<string, RigVector>>;
export declare const defaultHumanPose: Readonly<Record<string, RigQuaternion>>;
export declare const idleSamples: Readonly<Record<string, Readonly<Record<string, IdleJointSample>>>>;
