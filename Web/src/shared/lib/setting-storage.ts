import {desktopHost, type PageSettings} from '../desktop-host.ts';

/** Where this page's settings (theme, language, preferences) are kept: the workshop's settings file inside the local map workshop, the
 *  browser's storage on the website. Undefined where there is neither (a worker, a test). Reading and writing may throw. */
export const settingStorage = (): PageSettings | undefined => desktopHost()?.settings ?? globalThis.localStorage;
