import {validateForgeEngineManifest} from './runtime-schema.ts';
import type {ForgeEngineManifest} from './runtime-contracts.ts';
import {defineDataResource} from './lib/data-resource.ts';
import {runtimeManifestPath} from './lib/data-resource-paths.ts';

/** The tracked release set's runtime manifest, published as a data resource beside the capability projection (core) and
 *  validated once per loader: a malformed release set stops the editor instead of quietly reporting every card as unimplemented. */
const runtimeManifest = defineDataResource(runtimeManifestPath, validateForgeEngineManifest);
export const forgeEngineManifest = (): ForgeEngineManifest => runtimeManifest.get();
