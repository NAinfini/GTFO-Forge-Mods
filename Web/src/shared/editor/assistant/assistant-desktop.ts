import {errorMessage} from '../../../forge/json.ts';
import {desktopHost, type ForgeHost} from '../../desktop-host.ts';
import {t} from '../../i18n/i18n.ts';
import {textOf, toolDone, toolFailed, toolRefused, type AssistantToolResult} from './assistant-workshop.ts';

// site_desktop and the site_* tools that change what the local workshop's settings page shows: the game profile, its Forge packages,
// offline mode and the offline resource packs. The account, the switch for AI control and moving the data folder stay with the author.

const packUse: Record<string, string> = {
    base: 'Without it and without a network connection, rooms and the content catalog that are not cached cannot be read, so the editors may not open, rooms cannot be placed and exports may be refused.',
    models: 'Without it and without a network connection, models and textures that are not cached are missing in the 3D views.',
    audio: 'Without it and without a network connection, game sounds cannot be previewed. Works and exports are not affected.'
};

/** The settings page's state without what is only for the author to hand out or tick. */
async function read(host: ForgeHost) {
    const {aiCommand: _command, aiInstructions: _instructions, aiControl: _control, onboarded: _onboarded, ...state} = await host.desktopState();
    return state;
}

/** Runs one of the workshop's tools; `state` in the answer is what site_desktop would read after it. Never throws. */
export async function runDesktopTool(name: string, input: Record<string, unknown>): Promise<AssistantToolResult & {change: boolean}> {
    const line = t('assistant.site.action'),
        host = desktopHost();
    const refused = (code: string, message: string) => ({change: false, ...toolRefused(code, message, line)});
    if (!host) return refused('INVALID', 'Only the local map workshop has game profiles and offline packs; this page is the website.');
    try {
        const before = await read(host);
        if (name === 'site_desktop')
            return {change: false, ...toolDone({...before, update: await host.updateState(), lastReload: await host.lastReload()}, line)};
        const ran = await change(host, name, input, before);
        if ('refuse' in ran) return refused(...ran.refuse);
        if ('confirm' in ran)
            return {
                change: false,
                ...toolFailed(line, {
                    error: {code: 'CONFIRM_REQUIRED', message: 'Tell the player what this affects, then repeat the call with confirm', impact: ran.confirm}
                })
            };
        return {change: true, ...toolDone({...ran, state: await read(host)}, line)};
    } catch (error) {
        return refused('FAILED', errorMessage(error));
    }
}

type Ran = {effect: string} | {refuse: [code: string, message: string]} | {confirm: {code: string; text: string}[]};
async function change(host: ForgeHost, name: string, input: Record<string, unknown>, state: Awaited<ReturnType<typeof read>>): Promise<Ran> {
    if (name === 'site_profile') {
        const path = textOf(input.profile),
            next = state.profiles.find(row => row.path === path);
        if (!next)
            return {
                refuse: [
                    'NOT_FOUND',
                    'profile must be the path of one of profiles in site_desktop; the player adds other folders on the settings page (site_go settings, item profile)'
                ]
            };
        await host.chooseProfile(path);
        return {
            effect: `From now on export_package {mode:"reload"} installs into "${next.name}" and site_gameLog reads its log. What was installed into the previous profile stays there; the works are not affected. Read state.profile: when ready is false, run site_repairProfile or install what missing lists.`
        };
    }
    if (name === 'site_repairProfile') {
        const {profile} = state;
        if (!profile) return {refuse: ['INVALID', 'No game profile is chosen; choose one with site_profile']};
        if ('unavailable' in profile) return {refuse: ['FAILED', 'The profile cannot be read: ' + profile.unavailable]};
        if (profile.missing.length) return {refuse: ['INVALID', 'The player must first install or update in r2modman: ' + profile.missing.join(', ')]};
        if (!profile.canRepair) return {effect: 'Nothing to repair: the Forge packages are the ones this workshop uses.'};
        if (profile.running) return {refuse: ['INVALID', 'The game is running from this profile and holds the files open; the player must close it first']};
        await host.repairProfile();
        return {effect: 'The Forge packages of the profile were replaced by the ones this workshop ships. They load at the next start of the game.'};
    }
    if (name === 'site_offlineMode') {
        const on = input.on === true;
        const lacking = state.offlinePacks.filter(row => !row.installed).map(row => ` The ${row.id} pack is not installed. ${packUse[row.id] ?? ''}`);
        await host.setOfflineMode(on);
        return {
            effect: on
                ? 'Nothing is read from the website any more: community, sign-in, reports, updates and pack downloads are off until it is switched back.' +
                  lacking.join('')
                : 'What the packs and the cache lack is read from the website again.'
        };
    }
    const id = textOf(input.pack),
        pack = state.offlinePacks.find(row => row.id === id);
    if (!pack) return {refuse: ['NOT_FOUND', 'pack must be one of ' + state.offlinePacks.map(row => row.id).join(', ')]};
    if (input.action === 'delete') {
        if (!pack.installed) return {refuse: ['INVALID', 'This pack is not installed']};
        const code = 'offline-pack-deleted';
        if (!Array.isArray(input.confirm) || input.confirm[0] !== code)
            return {
                confirm: [
                    {
                        code,
                        text: `The ${id} pack: ${pack.installedBytes} bytes are deleted for good and have to be downloaded again. ${packUse[id] ?? ''}`.trim()
                    }
                ]
            };
        await host.offlinePack(id, 'delete');
        return {effect: `Deleted the ${id} pack. ${packUse[id] ?? ''}`.trim()};
    }
    if (input.action === 'pause') {
        if (!pack.active) return {refuse: ['INVALID', 'This pack is not being downloaded']};
        await host.offlinePack(id, 'pause');
        return {effect: 'Stopped. What arrived is kept; download goes on from there.'};
    }
    if (state.offlineMode) return {refuse: ['INVALID', 'Offline mode is on; switch it off with site_offlineMode first']};
    if (pack.active) return {effect: 'The download is already running.'};
    if (pack.installed && !pack.updateAvailable) return {effect: 'This pack is installed and up to date.'};
    if (pack.downloadBytes === null)
        return {refuse: ['FAILED', 'The list of packs could not be read from the website: ' + (state.listError ?? 'unknown reason')]};
    await host.offlinePack(id, 'download');
    return {
        effect: `Started downloading ${pack.downloadBytes - pack.partialBytes} bytes in the background. site_desktop shows offlinePacks[].active while it runs, installed when it is done, lastError when it stopped.`
    };
}
