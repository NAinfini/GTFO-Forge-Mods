import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import type {NativeBlock} from './map-types.ts';
import type {JsonValue} from '../contracts.ts';
import {assignNativeAuthorIds} from './map-native-codec.ts';
import {finiteSingle} from './map-room-point.ts';

/** 密码三种：不上锁、固定密码（作者自己写，要让玩家在别处读到）、自动生成（按段拆开，每段写在别的终端上）。 */
export type TerminalPasswordMode = 'none' | 'fixed' | 'generated';
/** 原版的密码段选择：每段一组候选终端；候选是某个区域里指定的一台，或那个区域里随生成种子挑的一台。 */
interface PasswordCandidate {
    zoneIndex: number;
    terminalIndex: number | null;
    seedType?: number;
    staticSeed?: number;
}
/** eSeedType：None=0 按编号取指定终端；SessionSeed=1 每局重新在区域里挑一台；BuildSeed=2 按关卡生成种子挑（同一关每次一样）；StaticSeed=3 按 StaticSeed 的数挑。
 *  游戏在 TerminalUtils.SelectTerminalFromSelectionData 里读 SeedType 与 StaticSeed。 */
export const SEED_EXPLICIT = 0,
    SEED_SESSION = 1,
    SEED_BUILD = 2,
    SEED_STATIC = 3;

function startState(terminal: NativeBlock): NativeBlock {
    const state = nativeObject(terminal.StartingStateData);
    if (!state) throw Error('Terminal has no starting state');
    return state;
}
/** The plain fields of a terminal's starting state that the start and password pages set one by one. */
export type TerminalStartPatch = Partial<
    Record<'StartingState' | 'AudioEventEnter' | 'AudioEventExit', number> &
        Record<'UseCustomInfoText' | 'KeepShowingLocalLogCount' | 'ShowPasswordLength' | 'ShowPasswordPartPositions', boolean> &
        Record<'CustomInfoText' | 'PasswordHintText', JsonValue>
>;
/** Writes the given starting-state fields; the terminal pages and `terminal.setStart` / `terminal.setLock` share it. */
export function editTerminalStart(terminal: NativeBlock, patch: TerminalStartPatch): void {
    Object.assign(startState(terminal), patch);
}
/** A fixed password is one word the player types after the command: letters, digits, `_` and `-`. */
export const terminalPasswordValid = (value: string): boolean => /^[A-Za-z0-9_-]+$/.test(value.trim());
export function setFixedTerminalPassword(terminal: NativeBlock, value: string): void {
    if (!terminalPasswordValid(value)) throw Error('A password is one word of letters, digits, _ and -');
    startState(terminal).Password = value.trim().toUpperCase();
}
export function terminalPasswordMode(terminal: NativeBlock): TerminalPasswordMode {
    const state = nativeObject(terminal.StartingStateData);
    if (state?.PasswordProtected !== true) return 'none';
    return state.GeneratePassword === true ? 'generated' : 'fixed';
}
/** 换模式时只改决定模式的开关，作者写过的密码、提示与分段都留着，换回来还在。 */
export function setTerminalPasswordMode(terminal: NativeBlock, mode: TerminalPasswordMode): void {
    const state = startState(terminal);
    state.PasswordProtected = mode !== 'none';
    state.GeneratePassword = mode === 'generated';
    if (mode === 'fixed' && !(typeof state.Password === 'string' && state.Password.trim())) state.Password = '';
    if (mode === 'generated') {
        const parts = Math.max(1, nativeNumber(state.PasswordPartCount) ?? 1);
        setPasswordPartCount(terminal, parts);
    }
}
/** 分段数变化只截去末尾或补空段：未改的原生种子方式、静态种子和作者身份原样保留。 */
export function setPasswordPartCount(terminal: NativeBlock, count: number): void {
    if (!Number.isInteger(count) || count < 1 || count > 2147483647) throw Error('Password part count out of range');
    const state = startState(terminal),
        parts = Array.isArray(state.TerminalZoneSelectionDatas) ? state.TerminalZoneSelectionDatas : [];
    state.PasswordPartCount = count;
    state.TerminalZoneSelectionDatas = Array.from({length: count}, (_, index) => (index < parts.length ? parts[index] : []));
}
const candidateBlock = (candidate: PasswordCandidate, previous?: NativeBlock): NativeBlock => {
    const row: NativeBlock = {...previous, LocalIndex: candidate.zoneIndex};
    if (candidate.terminalIndex === null) {
        // "Any terminal" keeps the seed choice already on the row; switching from an explicit terminal starts at the level seed.
        const previousSeed = nativeNumber(previous?.SeedType) ?? SEED_EXPLICIT;
        row.SeedType =
            candidate.seedType !== undefined && candidate.seedType !== SEED_EXPLICIT
                ? candidate.seedType
                : previousSeed === SEED_EXPLICIT
                  ? SEED_BUILD
                  : previousSeed;
        if (previousSeed === SEED_EXPLICIT) row.TerminalIndex = 0;
    } else {
        row.SeedType = SEED_EXPLICIT;
        row.TerminalIndex = candidate.terminalIndex;
    }
    if (candidate.staticSeed !== undefined) row.StaticSeed = candidate.staticSeed;
    else if (!Object.hasOwn(row, 'StaticSeed')) row.StaticSeed = 0;
    return row;
};
/** A view-only row locator. It is never written into native data. */
interface TerminalNativeRow {
    nativeIndex: number;
    authorId?: string;
    nativeRowsFingerprint?: string;
}
interface PasswordCandidateRow extends PasswordCandidate, TerminalNativeRow {}
const locator = (row: NativeBlock, nativeIndex: number, nativeRowsFingerprint: string): TerminalNativeRow => ({
    nativeIndex,
    ...(typeof row.authorId === 'string' ? {authorId: row.authorId} : {nativeRowsFingerprint})
});
const locate = (rows: JsonValue[], source: TerminalNativeRow): number => {
    // Imported rows without author IDs are only safe while the complete source list is unchanged.
    if (source.authorId === undefined && (!source.nativeRowsFingerprint || JSON.stringify(rows) !== source.nativeRowsFingerprint))
        throw Error('Terminal row identity is stale or missing');
    const index = source.authorId === undefined ? source.nativeIndex : rows.findIndex(row => nativeObject(row)?.authorId === source.authorId);
    if (!Number.isInteger(index) || index < 0 || !nativeObject(rows[index])) throw Error('Terminal row no longer exists');
    return index;
};
const passwordRow = (block: NativeBlock): PasswordCandidate | null => {
    const zoneIndex = nativeNumber(block.LocalIndex);
    if (zoneIndex === undefined) return null;
    const seedType = nativeNumber(block.SeedType) ?? SEED_EXPLICIT;
    return {
        zoneIndex,
        terminalIndex: seedType === SEED_EXPLICIT ? (nativeNumber(block.TerminalIndex) ?? 0) : null,
        seedType,
        staticSeed: nativeNumber(block.StaticSeed) ?? 0
    };
};
export function passwordCandidateRows(terminal: NativeBlock): PasswordCandidateRow[][] {
    const outer = nativeObject(terminal.StartingStateData)?.TerminalZoneSelectionDatas;
    if (!Array.isArray(outer)) return [];
    return outer.map(part => {
        const rows = Array.isArray(part) ? part : [],
            fingerprint = JSON.stringify(rows);
        return rows.flatMap((value, index) => {
            const row = nativeObject(value),
                candidate = row ? passwordRow(row) : null;
            return row && candidate ? [{...candidate, ...locator(row, index, fingerprint)}] : [];
        });
    });
}
/** 每段的候选终端。原版其它种子方式读成“区域里挑一台”，但不会据此改写其原生字段。 */
export function passwordParts(terminal: NativeBlock): PasswordCandidate[][] {
    return passwordCandidateRows(terminal).map(part => part.map(({zoneIndex, terminalIndex}) => ({zoneIndex, terminalIndex})));
}
const passwordRows = (terminal: NativeBlock, part: number): JsonValue[] => {
    const outer = startState(terminal).TerminalZoneSelectionDatas;
    if (!Number.isInteger(part) || !Array.isArray(outer) || !Array.isArray(outer[part])) throw Error('Password part is out of range');
    return outer[part] as JsonValue[];
};
export function setPasswordPart(terminal: NativeBlock, part: number, candidates: PasswordCandidate[]): void {
    const rows = passwordRows(terminal, part),
        next = candidates.map((candidate, index) => candidateBlock(candidate, nativeObject(rows[index])));
    rows.splice(0, rows.length, ...next);
}
export function editPasswordCandidate(terminal: NativeBlock, part: number, source: TerminalNativeRow, patch: Partial<PasswordCandidate>): void {
    const rows = passwordRows(terminal, part),
        index = locate(rows, source),
        current = nativeObject(rows[index])!,
        candidate = passwordRow(current);
    if (!candidate) throw Error('Invalid password candidate');
    rows[index] = candidateBlock({...candidate, ...patch}, current);
}
export function addPasswordCandidate(terminal: NativeBlock, part: number, candidate: PasswordCandidate): void {
    passwordRows(terminal, part).push(candidateBlock(candidate));
    assignNativeAuthorIds(terminal);
}
export function removePasswordCandidate(terminal: NativeBlock, part: number, source: TerminalNativeRow): void {
    const rows = passwordRows(terminal, part);
    rows.splice(locate(rows, source), 1);
}

/** 一层里的一台终端：区域序号与它在区域里的编号。 */
export interface TerminalAddress {
    zoneIndex: number;
    terminalIndex: number;
}
/** 一条“这一段密码写在那台终端上”的关系。候选里的“区域里挑一台”没有编号。 */
interface PasswordHolder {
    owner: TerminalAddress;
    part: number;
    holder: PasswordCandidate;
}
/** 一层（一份布局）里所有生成密码的终端把各段交给了谁；Inspector 的关联页与检查共用。 */
export function layoutPasswordHolders(zones: readonly NativeBlock[]): PasswordHolder[] {
    const rows: PasswordHolder[] = [];
    for (const zone of zones) {
        const zoneIndex = nativeNumber(zone.LocalIndex);
        if (zoneIndex === undefined) continue;
        nativeObjects(zone.TerminalPlacements).forEach((terminal, terminalIndex) => {
            if (terminalPasswordMode(terminal) !== 'generated') return;
            passwordParts(terminal).forEach((candidates, part) => {
                for (const holder of candidates) rows.push({owner: {zoneIndex, terminalIndex}, part, holder});
            });
        });
    }
    return rows;
}

type TerminalPasswordIssue =
    | {code: 'password-part-empty'; owner: TerminalAddress; part: number}
    | {code: 'password-holder-zone'; owner: TerminalAddress; part: number; zoneIndex: number}
    | {code: 'password-holder-terminal'; owner: TerminalAddress; part: number; zoneIndex: number; terminalIndex: number}
    | {code: 'password-holder-self'; owner: TerminalAddress; part: number}
    | {code: 'password-fixed-empty'; owner: TerminalAddress};
/** 生成密码的每段都要有候选；候选区域要真能放终端，指定的那台要存在，也不能是这台自己（否则玩家永远读不到）。 */
export function terminalPasswordIssues(zones: readonly NativeBlock[]): TerminalPasswordIssue[] {
    const issues: TerminalPasswordIssue[] = [];
    const byIndex = new Map(
        zones.flatMap(zone => {
            const index = nativeNumber(zone.LocalIndex);
            return index === undefined ? [] : [[index, zone] as const];
        })
    );
    for (const zone of zones) {
        const zoneIndex = nativeNumber(zone.LocalIndex);
        if (zoneIndex === undefined) continue;
        nativeObjects(zone.TerminalPlacements).forEach((terminal, terminalIndex) => {
            const owner = {zoneIndex, terminalIndex},
                mode = terminalPasswordMode(terminal);
            if (mode === 'fixed') {
                const password = nativeObject(terminal.StartingStateData)?.Password;
                if (!(typeof password === 'string' && password.trim())) issues.push({code: 'password-fixed-empty', owner});
            }
            if (mode !== 'generated') return;
            passwordParts(terminal).forEach((candidates, part) => {
                if (!candidates.length) {
                    issues.push({code: 'password-part-empty', owner, part});
                    return;
                }
                for (const holder of candidates) {
                    const target = byIndex.get(holder.zoneIndex),
                        count = nativeObjects(target?.TerminalPlacements).length;
                    if (!target || target.ForbidTerminalsInZone === true || !count) {
                        issues.push({code: 'password-holder-zone', owner, part, zoneIndex: holder.zoneIndex});
                        continue;
                    }
                    if (holder.terminalIndex !== null && holder.terminalIndex >= count) {
                        issues.push({code: 'password-holder-terminal', owner, part, zoneIndex: holder.zoneIndex, terminalIndex: holder.terminalIndex});
                        continue;
                    }
                    const onlySelf =
                        holder.zoneIndex === zoneIndex && (holder.terminalIndex === terminalIndex || (holder.terminalIndex === null && count === 1));
                    if (onlySelf) issues.push({code: 'password-holder-self', owner, part});
                }
            });
        });
    }
    return issues;
}

/** 终端的输出行（指令执行后逐行打出来的字）：行类型沿用原版 TerminalLineType。 */
const terminalLineTypes = [
    [0, 'normal'],
    [1, 'fail'],
    [2, 'spinningDone'],
    [3, 'spinning'],
    [4, 'progress'],
    [5, 'warning']
] as const;
/** `output` 是作者写的文字，或原版文本块的编号（原样保留，直到作者改写它）。 */
interface TerminalOutputLine {
    lineType: number;
    output: JsonValue;
    seconds: number;
}
interface TerminalOutputRow extends TerminalOutputLine, TerminalNativeRow {}
const outputLine = (row: NativeBlock): TerminalOutputLine => ({
    lineType: nativeNumber(row.LineType) ?? 0,
    output: row.Output ?? 0,
    seconds: nativeNumber(row.Time) ?? 0
});
export function commandOutputRows(command: NativeBlock): TerminalOutputRow[] {
    const rows = command.PostCommandOutputs,
        fingerprint = JSON.stringify(rows);
    return Array.isArray(rows)
        ? rows.flatMap((value, index) => {
              const row = nativeObject(value);
              return row ? [{...outputLine(row), ...locator(row, index, fingerprint)}] : [];
          })
        : [];
}
const outputRows = (command: NativeBlock): JsonValue[] => {
    if (command.PostCommandOutputs === undefined) command.PostCommandOutputs = [];
    if (!Array.isArray(command.PostCommandOutputs)) throw Error('Invalid terminal output rows');
    return command.PostCommandOutputs;
};
function patchOutput(row: NativeBlock, patch: Partial<TerminalOutputLine>): void {
    if (patch.lineType !== undefined && !terminalLineTypes.some(([value]) => value === patch.lineType)) throw Error('Unknown terminal line type');
    if (patch.seconds !== undefined && !finiteSingle(patch.seconds)) throw Error('Terminal line time must fit the native Single type');
    if (patch.lineType !== undefined) row.LineType = patch.lineType;
    if (patch.output !== undefined) row.Output = patch.output;
    if (patch.seconds !== undefined) row.Time = patch.seconds;
}
/** Inspector callbacks patch the current identified row, so two edits from one render cannot revert each other. */
export function editCommandOutput(command: NativeBlock, source: TerminalNativeRow, patch: Partial<TerminalOutputLine>): void {
    const rows = outputRows(command),
        index = locate(rows, source);
    patchOutput(nativeObject(rows[index])!, patch);
}
export function addCommandOutput(command: NativeBlock, line: TerminalOutputLine): void {
    const row: NativeBlock = {};
    patchOutput(row, line);
    outputRows(command).push(row);
    assignNativeAuthorIds(command);
}
export function removeCommandOutput(command: NativeBlock, source: TerminalNativeRow): void {
    const rows = outputRows(command);
    rows.splice(locate(rows, source), 1);
}
