import {consoleRunPassed, readConsoleRun, type ConsoleRun} from '../../forge/console-run.ts';
import {contentPackId} from '../../forge/content-pack.ts';
import {readStoredZip} from '../../forge/lib/zip-codec.ts';
import {openDatabase, transactionDone} from '../../forge/storage/database.ts';
import {readPackIdentity} from './content-pack-identities.ts';

// 本机记住每个包「最近一次导入的脚本结果」：一份 run.json（可带会话文件夹里的日志与截图），按包名、版本与内容哈希各存一条，结果只留在这台浏览器里。
// 作品页只把它上次导出的那个版本的结果当作结论；别的版本的结果照实标成旧结果，不冒充当前版本。
const DATABASE_NAME = 'gtfo-forge-console-runs',
    DATABASE_VERSION = 2,
    STORE = 'runs';
/** 日志与截图合计超过这个字节数的部分不存。 */
const filesBudget = 24 * 1024 * 1024;

export interface RunFiles {
    /** 会话文件夹里的相对路径 → 日志文本。 */
    logs: Record<string, string>;
    /** 截图文件名 → 图片。 */
    shots: Record<string, Blob>;
}
export interface StoredRun {
    /** 包名、版本与内容哈希拼成的键。 */
    key: string;
    packageId: string;
    version: string;
    /** 游戏读到的包内容哈希；指令台没给出时为空。 */
    sha256: string;
    importedAt: number;
    run: ConsoleRun;
    files: RunFiles;
}
export type RunImport = {ok: true; run: ConsoleRun; files: RunFiles} | {ok: false; reason: 'json' | 'format' | 'version' | 'schema' | 'zip' | 'missing'};

const open = () =>
    openDatabase(DATABASE_NAME, DATABASE_VERSION, {
        // 结果只是本机缓存：结构变了就重建（上一版按包名一条，认不出版本，不能沿用）。
        upgrade: database => {
            if (database.objectStoreNames.contains(STORE)) database.deleteObjectStore(STORE);
            database.createObjectStore(STORE, {keyPath: 'key'}).createIndex('package', 'packageId');
        }
    });

/** `run.json` 本身，或会话文件夹的 zip（run.json 在根或再下一层）。 */
export async function importConsoleRun(file: File): Promise<RunImport> {
    if (!/\.zip$/i.test(file.name)) {
        const reading = readConsoleRun(await file.text());
        return reading.ok ? {ok: true, run: reading.run, files: {logs: {}, shots: {}}} : reading;
    }
    let entries: Map<string, Uint8Array>;
    try {
        entries = readStoredZip(new Uint8Array(await file.arrayBuffer()));
    } catch {
        return {ok: false, reason: 'zip'};
    }
    const name = [...entries.keys()].find(entry => /^(?:[^/]+\/)?run\.json$/.test(entry));
    if (!name) return {ok: false, reason: 'missing'};
    const reading = readConsoleRun(new TextDecoder().decode(entries.get(name)));
    if (!reading.ok) return reading;
    const root = name.slice(0, name.length - 'run.json'.length),
        files: RunFiles = {logs: {}, shots: {}};
    let used = 0;
    for (const [entry, bytes] of entries) {
        if (!entry.startsWith(root) || used + bytes.length > filesBudget) continue;
        if (entry.endsWith('log.txt')) files.logs[entry.slice(root.length)] = new TextDecoder().decode(bytes);
        else if (/\.png$/i.test(entry)) files.shots[entry.split('/').pop()!] = new Blob([bytes as Uint8Array<ArrayBuffer>], {type: 'image/png'});
        else continue;
        used += bytes.length;
    }
    return {ok: true, run: reading.run, files};
}

/** 这次结果里每个包各存一条，替换同一版本同一内容的上一次结果；一份没有包的结果无处可归，调用方照实告诉作者。 */
export async function writeStoredRun(run: ConsoleRun, files: RunFiles): Promise<void> {
    const database = await open();
    try {
        const transaction = database.transaction(STORE, 'readwrite'),
            done = transactionDone(transaction, 'Saved script results');
        const importedAt = Date.now();
        for (const pack of run.packages)
            await transaction.store.put({
                key: pack.id + '@' + pack.version + '#' + pack.sha256,
                packageId: pack.id,
                version: pack.version,
                sha256: pack.sha256,
                importedAt,
                run,
                files
            } satisfies StoredRun);
        await done;
    } finally {
        database.close();
    }
}

async function readStoredRuns(packageId: string): Promise<StoredRun[]> {
    const database = await open();
    try {
        const transaction = database.transaction(STORE, 'readonly'),
            done = transactionDone(transaction, 'Saved script results');
        const values = (await transaction.store.index('package').getAll(packageId)) as StoredRun[];
        await done;
        return values;
    } finally {
        database.close();
    }
}

/** 一件作品的结论：它上次导出的那个版本最近一次导入的结果（current）；只有别的版本的结果时是 stale，带上结果所属版本与这件作品导出的版本。
 *  还没有包身份时返回 null，一份结果都没有时返回 undefined。 */
export type WorkRun = {kind: 'current'; stored: StoredRun} | {kind: 'stale'; stored: StoredRun; exportedVersion: string | undefined};
export async function readStoredRunForWork(identityKey: string): Promise<WorkRun | undefined | null> {
    const identity = readPackIdentity(identityKey);
    if (identity.status === 'missing') return null;
    if (identity.status !== 'found') throw Error('Pack identity unavailable: ' + identity.status);
    const runs = (await readStoredRuns(contentPackId(identity.identity.team, identity.identity.name))).sort((a, b) => b.importedAt - a.importedAt),
        exportedVersion = identity.identity.exportedVersion,
        current = runs.find(run => run.version === exportedVersion);
    return current ? {kind: 'current', stored: current} : runs[0] ? {kind: 'stale', stored: runs[0], exportedVersion} : undefined;
}

/** 结论面板共用：通过、失败、一行都没跑，还是跑了但一条断言都没有（不算通过）。 */
export const storedRunVerdict = (run: ConsoleRun): 'pass' | 'fail' | 'empty' | 'unchecked' =>
    run.rows.length === 0 ? 'empty' : run.summary.failed > 0 ? 'fail' : consoleRunPassed(run) ? 'pass' : 'unchecked';
