import {dimensionLandingSlots} from './map-dimension-landings.ts';

export const FORMAT = 'gtfo-forge-map';
export const ROOM_LIMIT = 512;
export const ZONE_LIMIT = 128;
/** 单个房间每个轴的尺寸上限（米）；远超任何可加载的房间，只挡会拖死编译与加载的恶意尺寸。 */
export const ROOM_SIZE_LIMIT = 1024;
export const FIXED_SACK_LIMIT = 64;
/** 一个维度的玩家槽位数，也就是一个维度最多的落点数（模组 `FixedPlacement.MaximumLandingSlots`）。 */
export const DIMENSION_LANDING_SLOTS = dimensionLandingSlots;
export const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export const mapProjectConstraints = Object.freeze({
    format: FORMAT,
    maxRooms: ROOM_LIMIT,
    maxZones: ZONE_LIMIT,
    maxEnemyBudget: Number.MAX_VALUE
});
