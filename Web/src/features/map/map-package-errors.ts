import type {RundownEquipmentReference} from '../../forge/rundown-equipment-reference.ts';

/** Shared compiler/UI error identity. Importing it never loads the map compiler or authoring UI. */
interface MapPackageIssueLocation {
    levelId?: string;
    hostId?: string;
    behaviorId?: string;
    enemyId?: string;
    equipmentReference?: RundownEquipmentReference;
}
export interface MapPackageValidationIssue {
    id: string;
    messages: string[];
    code?: string;
    where?: string;
    diagnostic?: string;
    location?: MapPackageIssueLocation;
}
export class PackageMapValidationError extends Error {
    issues: MapPackageValidationIssue[];
    constructor(issues: MapPackageValidationIssue[]) {
        super(issues.flatMap(issue => issue.messages).join('\n'));
        this.name = 'PackageMapValidationError';
        this.issues = issues;
    }
}
