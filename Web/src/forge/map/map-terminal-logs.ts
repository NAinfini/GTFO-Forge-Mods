import {authorText, type AuthorText} from '../text-resource.ts';
import {mapAuthoringLanguage} from './map-authoring-language.ts';
import type {NativeBlock} from './map-types.ts';

const LOG_NAME_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
/** 原版日志文件名的样子：三组三位的大写字母数字，如 `7GY-HYP-SDW`。 */
export function newLogName(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(9));
    return [0, 3, 6].map(start => Array.from(bytes.slice(start, start + 3), byte => LOG_NAME_CHARS[byte % LOG_NAME_CHARS.length]).join('')).join('-');
}
/** 新日志正文从作者当前语言开始，其余字段照原版日志、不带语音。界面的日志列表与 `terminalLog.add` 共用。 */
export const newTerminalLog = (content: AuthorText = '', name = newLogName()): NativeBlock => ({
    FileName: name,
    FileContent: authorText(content, mapAuthoringLanguage()),
    FileContentOriginalLanguage: 1,
    AttachedAudioFile: 0,
    AttachedAudioByteSize: 0,
    PlayerDialogToTriggerAfterAudio: 0
});
