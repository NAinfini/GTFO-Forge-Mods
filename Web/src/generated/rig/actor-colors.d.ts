import { Material } from "three";
export declare const characterColors: Record<string, {
    name: string;
    color: string;
}>;
export declare function colorCharacterClothing(materials: Iterable<Material>, id: string): void;
