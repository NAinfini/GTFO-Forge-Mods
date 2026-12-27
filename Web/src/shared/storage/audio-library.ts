import {listLocalRecords, type LocalRecord, type LocalRecords} from './local-records.ts';
import {newestFirst} from './work-kinds.ts';
import {CustomSoundError, readCustomSound, type CustomSound} from '../../forge/custom-sound.ts';
import {isRecord} from '../../forge/json.ts';
import {storedRowProblem} from '../../forge/storage/stored-row.ts';
import {t} from '../i18n/i18n.ts';
import {workStorage} from '../host-ports.ts';

// 作者的本机音频库（I-PACK「自定义音频」）：上传只在这里发生，每段一行，只留在这台机器上。
// 作品选用时把整段带进自己，所以这里改名或删除不影响已经选用它的作品。

async function withAudio<R>(run: (records: LocalRecords) => Promise<R>): Promise<R> {
    const records = await workStorage().records('audio');
    try {
        return await run(records);
    } finally {
        records.close();
    }
}

/** 一行音频记录读不出来的具体原因（已是当前语言），读得出来返回 null。名字只要求是文字，音频内容的规则交给 readCustomSound。 */
export function audioRowProblem(data: unknown): string | null {
    const shell = storedRowProblem(data, {name: 'string', data: 'string'});
    if (shell !== null) return shell;
    try {
        readCustomSound(data);
        return null;
    } catch (error) {
        return error instanceof CustomSoundError ? t('customAudio.error.' + error.code) : t('site.worksUnreadableFormat');
    }
}

/** 音频库里的一行：读得出来带 `clip`，读不出来带具体原因 `unreadable`，两者都按行判定。 */
interface AudioRow {
    id: string;
    name: string;
    updatedAt: number;
    clip?: CustomSound;
    unreadable?: string;
}

/** 逐行读音频库：一行坏数据只让它自己读不出来，名字退到行里像样的名字或存储键，不连累别的音频。 */
function readAudioRows(rows: readonly LocalRecord[]): AudioRow[] {
    return rows.map(({id, data, updatedAt}) => {
        const unreadable = audioRowProblem(data);
        if (unreadable === null) {
            const clip = readCustomSound(data);
            return {id, name: clip.name, updatedAt, clip};
        }
        const name = isRecord(data) && typeof data.name === 'string' && data.name.trim() ? data.name : id;
        return {id, name, updatedAt, unreadable};
    });
}

/** 音频库的每一行，最新上传的在前，读不出来的行也在，各带自己的原因。 */
export async function listAudioRows(): Promise<AudioRow[]> {
    return readAudioRows(await listLocalRecords('audio')).sort(newestFirst);
}

/** 音频库里的每一段，最新上传的在前；读不出的行单独列出 id，不让一行坏数据挡住整个库，也让作者能删掉它们。 */
export async function listAudioLibrary(): Promise<{clips: CustomSound[]; unreadable: string[]}> {
    const rows = await listAudioRows();
    return {clips: rows.flatMap(row => (row.clip ? [row.clip] : [])), unreadable: rows.filter(row => row.unreadable !== undefined).map(row => row.id)};
}
/** One clip by id, read as a single row; a missing or unreadable row is undefined. */
export function getAudioClip(id: string): Promise<CustomSound | undefined> {
    return withAudio(async records => {
        const row = await records.get(id);
        try {
            return row && readCustomSound(row.data);
        } catch {
            return undefined;
        }
    });
}
export function saveToAudioLibrary(clip: CustomSound): Promise<void> {
    const checked = readCustomSound(clip);
    return withAudio(records => records.put({id: checked.reference.id, data: checked, updatedAt: Date.now()}));
}
/** 改名只动作者侧的名字，id 与 revision 不变。 */
export function renameInAudioLibrary(id: string, name: string): Promise<void> {
    return withAudio(async records => {
        const row = await records.get(id);
        if (!row) return;
        await records.put({...row, updatedAt: Date.now(), data: readCustomSound({...readCustomSound(row.data), name: name.trim()})});
    });
}
export function removeFromAudioLibrary(id: string): Promise<void> {
    return withAudio(records => records.remove(id));
}
