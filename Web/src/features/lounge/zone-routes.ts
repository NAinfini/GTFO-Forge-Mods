import type {LoungeZone} from '../../forge/api-contract.ts';
import {contentLooks, type Look} from '../../shared/visual/kinds.ts';

/** The site section each zone stands for, as its icon and colour (read from the site's one table, kinds.ts). */
export const zoneLooks: Readonly<Record<LoungeZone, Look>> = {
    drop: contentLooks.matchmaking,
    lounge: contentLooks.lounge,
    mapping: contentLooks.map,
    armory: contentLooks.weapon,
    containment: contentLooks.enemy,
    terminal: contentLooks.guide,
    storage: contentLooks.model,
    broadcast: contentLooks.audio,
    community: contentLooks.community
};
