// A problem report (site_report, FORGE-FRAMEWORK §3.7): what the author's AI wrote about a problem and what the page and the local
// workshop gathered beside it. Before anything leaves the computer it is redacted here, the one implementation the workshop's main
// process and the page both call: user folders (C:\Users\<name>, /home/<name>, /Users/<name>, and the home folders the caller names),
// Steam IDs, the names the caller gives (the computer's user name, the account name) and e-mail addresses. Work content is never part of it.

export interface RedactOptions {
    /** Names to take out wherever they appear, case-insensitively (the computer's user name, the signed-in account's name). */
    names?: readonly string[];
    /** Home folders to take out, case-insensitively, before the general user-folder rule. */
    homes?: readonly string[];
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const userFolder = /([A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+)[^\\/:*?"<>|\r\n]+/gi,
    unixHome = /(\/(?:home|Users)\/)[^/\s:"'<>|]+/g,
    steamId = /\b7656119\d{10}\b/g,
    email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** One string with the private parts replaced by a placeholder. */
export function redactText(text: string, {names = [], homes = []}: RedactOptions = {}): string {
    let out = text;
    // A home folder is replaced whole, with either slash, before the general rule keeps only its prefix.
    for (const home of homes.filter(Boolean)) {
        const pattern = escape(home.replace(/[\\/]+$/, '')).replace(/\\\\|\//g, '[\\\\/]+');
        out = out.replace(new RegExp(pattern, 'gi'), '<home>');
    }
    out = out.replace(userFolder, '$1<user>').replace(unixHome, '$1<user>').replace(steamId, '<steam-id>').replace(email, '<email>');
    // A name is taken out as a whole word: the user "nainf" stays inside "NAinfini.ForgeCore". Only names of two or more characters, since
    // one character would match everywhere.
    for (const name of names.filter(name => name.trim().length >= 2))
        out = out.replace(new RegExp('(?<![A-Za-z0-9_])' + escape(name.trim()) + '(?![A-Za-z0-9_])', 'gi'), '<user>');
    return out;
}

/** Every string of a JSON value redacted (object keys are the report's own and stay). */
export function redactReport<T>(value: T, options: RedactOptions = {}): T {
    if (typeof value === 'string') return redactText(value, options) as T;
    if (Array.isArray(value)) return value.map(item => redactReport(item, options)) as T;
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactReport(item, options)])) as T;
    return value;
}
