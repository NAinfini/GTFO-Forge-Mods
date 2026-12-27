import type {OfflineResourceDefinition, ResourceScope} from './resource-offline-contracts.ts';
import {compileResourceAssembly, type ResourceReader, type ResourcePackageReader} from './resource-offline-composition.ts';
import {assertForgeJson} from './json.ts';
import {resourceValidation} from './resource-offline-errors.ts';

export interface ResourceDefinitionExport {
    resourceDefinitions: OfflineResourceDefinition[];
    resourceScope: ResourceScope;
    resourcePackages: {pin: string; dependencies: readonly string[]}[];
}

/** Production and cross-language fixtures publish the same verified, unexpanded definitions. */
export async function buildResourceDefinitionExport(
    scope: ResourceScope,
    read: ResourceReader,
    readPackage: ResourcePackageReader = () => undefined
): Promise<ResourceDefinitionExport> {
    resourceValidation(['scope'], () => assertForgeJson(scope, 'resource scope'));
    const resourceScope = structuredClone(scope);
    const packages = new Map<string, {pin: string; dependencies: readonly string[]}>();
    const assembly = await compileResourceAssembly(resourceScope, read, pin => {
        const value = readPackage(pin);
        if (value) packages.set(pin, structuredClone(value));
        return value;
    });
    return {
        resourceDefinitions: structuredClone(assembly.closure.definitions),
        resourceScope,
        resourcePackages: assembly.closure.packagePins.map(pin => packages.get(pin)!)
    };
}
