type Context = {code: string; status: string};
interface DiagnosticCopy {
    copies?: string[];
    responseCopy?: {key: string; status?: number};
    /** The code reaches a player: the gate requires an explanation (copies, responseCopy or rejectionFix). */
    playerVisible?: boolean;
}
export interface DiagnosticReason extends DiagnosticCopy {
    rejectionFix?: string;
    kernels?: {group: number; contexts: Context[]}[];
    excludedGroup?: number;
    fallback?: boolean;
    extraContexts?: Context[];
    domainResults?: {schema: string; order: number; layer: string; status: string; meaning: string}[];
    meaning?: string;
}
interface DiagnosticLog extends DiagnosticCopy {
    event?: {
        level: string;
        owner: string;
        required: string[];
        optional?: string[];
        hasResult: boolean;
        resultStatuses?: string[];
        carriesCommit?: boolean;
        meaning?: string;
    };
    native?: {package: string; level: string; meaning: string};
    warning?: {package: string; values: string[]; meaning: string};
}
export interface DiagnosticRegistry {
    format: string;
    formatVersion: string;
    reasons: Record<string, DiagnosticReason>;
    errors: Record<string, DiagnosticCopy & {rejectionFix?: string}>;
    errorProperties: {graph: Record<string, string>; content: Record<string, string>};
    kernelGroups: {name: string; count: number}[];
    excludedGroups: {name: string; count: number}[];
}

export interface DiagnosticLogRegistry {
    logs: Record<string, DiagnosticLog>;
    deletedLogs: string[];
}
