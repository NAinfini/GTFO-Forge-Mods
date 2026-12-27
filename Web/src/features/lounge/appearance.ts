import {loungeAppearanceSchema, loungeEquipmentSchema, type LoungeAppearance, type LoungeEquipment} from '../../forge/api-contract.ts';

/** Suggested name colours of an account (a site setting, not part of the vanilla outfit). */
export const nameSwatches = ['#ffd23f', '#5fe0ff', '#7dff6a', '#ff8a6a', '#ffffff', '#d6a34b', '#c39bff', '#ff6fb0', '#9fd0ff', '#e8c9a0'];
/** Useful starting points for the six clothing groups; the native colour remains available separately. */
export const clothingSwatches = ['#576341', '#7d6e51', '#34392a', '#65624b', '#7a3434', '#355b6f', '#725b88', '#b39b6d', '#c8ccd0'];
export const defaultAppearance = (): LoungeAppearance => ({
    parts: {helmet: 'original-woods-helmet', torso: 'original-woods-torso', legs: 'original-woods-legs', backpack: 'original-woods-backpack'}
});
export const emptyEquipment = (): LoungeEquipment => ({main: null, special: null, tool: null, melee: null});

/** Name colour of signed-out visitors: they cannot pick one (names and name colours belong to accounts). */
export const guestNameColor = '#c8ccd0';

/**
 * A signed-out visitor's look lives only in this browser and travels only with the visitor's own presence
 * entry; it is never an account setting and identifies nobody.
 */
export interface GuestLook {
    appearance: LoungeAppearance;
    equipment: LoungeEquipment;
}
const guestKey = 'forge-lounge-guest-look';
export function readGuestLook(): GuestLook | null {
    let raw: string | null;
    try {
        raw = localStorage.getItem(guestKey);
    } catch {
        throw Error('LOUNGE_GUEST_LOOK_UNAVAILABLE');
    }
    if (raw === null) return null;
    // A look saved by an older wardrobe no longer matches the contract; it is not converted. It is dropped so the
    // visitor starts from the default look instead of the lounge failing to open.
    try {
        const value = JSON.parse(raw) as Record<string, unknown>;
        if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => key !== 'appearance' && key !== 'equipment'))
            throw Error('LOUNGE_APPEARANCE_INVALID');
        return {appearance: loungeAppearanceSchema.parse(value.appearance), equipment: loungeEquipmentSchema.parse(value.equipment)};
    } catch {
        try {
            localStorage.removeItem(guestKey);
        } catch {
            throw Error('LOUNGE_GUEST_LOOK_UNAVAILABLE');
        }
        return null;
    }
}
export function saveGuestLook(look: GuestLook) {
    const checked = {appearance: loungeAppearanceSchema.parse(look.appearance), equipment: loungeEquipmentSchema.parse(look.equipment)};
    try {
        localStorage.setItem(guestKey, JSON.stringify(checked));
        return true;
    } catch {
        return false;
    }
}
