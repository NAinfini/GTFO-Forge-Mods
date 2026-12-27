import {t} from '../i18n/i18n.ts';
// File transport rules shared by file pickers and readers. Domain validators own schemas.
// Every Forge work backup ends in `.forge` (`<name>.<kind>.forge`); the site's whole-library backup keeps its `.zip` name.
// Both are the same zip and are read by `all-backup.ts`; other extensions are refused by name, never parsed by content.
const MiB = 1024 * 1024;
export const backupFileAccept = '.forge,.zip,application/zip';
export const projectFileRules = {
    library: {maxBytes: 64 * MiB}
} as const;
export type ProjectFilePurpose = keyof typeof projectFileRules;
export class ProjectFileTooLarge extends Error {
    constructor(public maxBytes: number) {
        super(t('authoringMessages.projectFile.project_file_exceeds_mib_d0f3cf', {value1: maxBytes / MiB, value2: maxBytes / MiB}));
        this.name = 'ProjectFileTooLarge';
    }
}
export class ProjectFileExtension extends Error {
    constructor(public fileName: string) {
        super(t('authoringMessages.projectFile.notForgeFile', {name: fileName}));
        this.name = 'ProjectFileExtension';
    }
}
export function assertProjectFileSize(bytes: number, purpose: ProjectFilePurpose) {
    const {maxBytes} = projectFileRules[purpose];
    if (bytes > maxBytes) throw new ProjectFileTooLarge(maxBytes);
}
