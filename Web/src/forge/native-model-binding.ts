import type {ResourceReference} from './resource-contracts.ts';

/** Load route of a native model that has a spawn entry: the shard it is loaded through and the game build the route was read from. */
export interface NativeModelBinding {
    resource: ResourceReference;
    shard: string;
    gameBuild: string;
}
