/** Game names differ in case, spaces and hyphens between sources ("Cfoam" / "C-Foam", "Heavy Smg" / "Heavy SMG"). */
export const nativeNameKey = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');
