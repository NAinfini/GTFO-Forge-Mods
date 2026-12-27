import type {ResourceReference} from './resource-contracts.ts';
import {errorMessage} from './json.ts';

export type ResourceRejectionCode =
    | 'resource-invalid'
    | 'content-entry-missing'
    | 'content-dependency-missing'
    | 'resource-revision-mismatch'
    | 'resource-revision-conflict'
    | 'resource-definition-conflict'
    | 'resource-locator-conflict'
    | 'resource-cycle'
    | 'resource-budget-exceeded'
    | 'resource-type-mismatch'
    | 'resource-variant-unavailable'
    | 'resource-locator-missing'
    | 'resource-runtime-blocked'
    | 'permission-denied'
    | 'withdrawn';

/** A missing offline entry never implies withdrawal. */
export class ResourceRejection extends Error {
    constructor(
        public readonly code: ResourceRejectionCode,
        detail: string,
        public readonly path: readonly (string | number)[] = [],
        public readonly reference: ResourceReference | null = null,
        public readonly root: ResourceReference | null = null,
        public readonly chain: readonly ResourceReference[] = []
    ) {
        super(code + ': ' + detail);
        this.name = 'ResourceRejection';
    }
}

export function resourceCheck(ok: unknown, detail: string, path: readonly (string | number)[] = []): asserts ok {
    if (!ok) throw new ResourceRejection('resource-invalid', detail, path);
}

export function resourceValidation<T>(path: readonly (string | number)[], check: () => T): T {
    try {
        return check();
    } catch (error) {
        if (error instanceof ResourceRejection) throw error;
        throw new ResourceRejection('resource-invalid', errorMessage(error), path);
    }
}
