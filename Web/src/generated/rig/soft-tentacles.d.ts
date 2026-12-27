import { Material, Object3D } from "three";
export declare const isTentacle: (name: string) => boolean;
export declare function cloneModelMaterials(root: Object3D): {
    originals: Set<Material>;
    materials: Set<Material>;
};
/** Visual secondary motion, evaluated from replay time so pause/seek are exact. */
export declare class SoftTentacles {
    readonly time: {
        value: number;
    };
    readonly count: number;
    constructor(root: Object3D);
    update(seconds: number): void;
}
