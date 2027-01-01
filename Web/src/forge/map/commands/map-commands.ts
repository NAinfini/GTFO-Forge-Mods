import {createCommandRegistry} from '../../lib/page-commands.ts';
import type {MapCommandDraft, MapCommandEnv} from './map-command-context.ts';
import {rundownCommands} from './map-rundown-commands.ts';
import {rundownSettingCommands} from './map-rundown-setting-commands.ts';
import {roomCommands} from './map-room-commands.ts';
import {zoneCommands} from './map-zone-commands.ts';
import {contentCommands} from './map-content-commands.ts';
import {placeCommands} from './map-place-commands.ts';
import {terminalContentCommands} from './map-terminal-commands.ts';
import {behaviorMountCommands} from './map-behavior-commands.ts';
import {mechanismCommands} from './map-mechanism-commands.ts';

import {settingCommands} from './map-setting-commands.ts';
import {eventCommands} from './map-event-commands.ts';
import {listCommands} from './map-list-commands.ts';
import {extraCommands} from './map-extra-commands.ts';
import {editCommands} from './map-edit-commands.ts';
import {dimensionCommands} from './map-dimension-commands.ts';
import {zoneContentCommands} from './map-zone-content-commands.ts';
import {objectCommands} from './map-object-commands.ts';
import {scanCommands} from './map-scan-commands.ts';
import {levelCommands} from './map-level-commands.ts';
import {objectiveRoundCommands} from './map-objective-round-commands.ts';
import {zoneListCommands} from './map-zone-list-commands.ts';
import {carryItemCommands} from './map-carry-item-commands.ts';

/** 地图工坊的命令注册表：界面、`window.forge` 与 Node 构建器只认这一份。 */
export const mapCommands = createCommandRegistry<MapCommandDraft, MapCommandEnv>([
    ...rundownCommands,
    ...rundownSettingCommands,
    ...carryItemCommands,
    ...roomCommands,
    ...zoneCommands,
    ...zoneContentCommands,
    ...zoneListCommands,
    ...objectCommands,
    ...scanCommands,
    ...levelCommands,
    ...objectiveRoundCommands,
    ...dimensionCommands,
    ...contentCommands,
    ...settingCommands,
    ...listCommands,
    ...extraCommands,
    ...eventCommands,
    ...placeCommands,
    ...terminalContentCommands,
    ...behaviorMountCommands,
    ...mechanismCommands,
    ...editCommands
]);
