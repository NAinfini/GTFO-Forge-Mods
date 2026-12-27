import type {GuideTool} from '../../forge/level-guide/guide-source.ts';
import {officialZhName} from '../../forge/equipment/native-official-name.ts';
import type {LocalText} from '../../shared/i18n/local-text.ts';

/** 攻略里原版装备的叫法：游戏文本里有简体中文的用游戏自带的，没有的保留表里的玩家叫法。 */
/** The game's own Simplified Chinese text exists only for that language (native-official-name.ts); other languages read the data record or the locale key. */
export const officialGuideName = (name: Readonly<Record<string, string>>, key?: string): LocalText => ({
    data: {...name, ...(name.en && officialZhName(name.en) ? {zh: officialZhName(name.en)} : {})},
    ...(key ? {key} : {})
});

const toolNames: Record<GuideTool, {native: string; key: string}> = {
    Bio_Tracker: {native: 'Bio Tracker', key: 'guideCombatData.tool_bio_tracker'},
    Glue_distance: {native: 'C-Foam Launcher', key: 'guideCombatData.tool_glue_distance'},
    Mine_Deployer: {native: 'Mine Deployer', key: 'guideCombatData.tool_mine_deployer'},
    SentryGun_Burst: {native: 'Burst Sentry', key: 'guideCombatData.tool_sentry_burst'},
    SentryGun_Auto_staggering: {native: 'Auto Sentry', key: 'guideCombatData.tool_sentry_auto'},
    SentryGun_Semi_Sniper: {native: 'Sniper Sentry', key: 'guideCombatData.tool_sentry_sniper'},
    SentryGun_ShotgunSemi: {native: 'Shotgun Sentry', key: 'guideCombatData.tool_sentry_shotgun'}
};

/** 原版工具与哨戒炮（PlayerOfflineGear 名）的玩家叫法；四人配装与战斗数值的工具页共用这一份。 */
export const guideToolNames = Object.fromEntries(
    Object.entries(toolNames).map(([tool, name]) => [tool, officialGuideName({en: name.native}, name.key)])
) as Record<GuideTool, LocalText>;
