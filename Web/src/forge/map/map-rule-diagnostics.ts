import type {MapObjectiveIssue} from './map-objective-checks.ts';

/** Compiler provenance; strings are only a human-readable projection of these rows. */
export interface NativeRuleDiagnostic {
    code: string;
    message: string;
    severity: 'error' | 'warning';
    objectId: string | null;
    fieldPath?: string;
    objective?: MapObjectiveIssue;
    informational?: boolean;
}

export class NativeRuleValidationError extends Error {
    constructor(readonly issues: NativeRuleDiagnostic[]) {
        super(issues.map(issue => issue.message).join('\n'));
    }
}
