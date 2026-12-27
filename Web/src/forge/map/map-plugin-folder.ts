/** Where a level package's plugin files live while it is assembled; the pack builder renames this folder to the package's own name,
 *  so no player ever sees it. Kept dependency-free: every map export module builds its document path from it, so importing it
 *  must never pull in the behavior compiler. */
export const mapPackageId = 'ForgeLevelPack';
export const mapPluginFolder = 'BepInEx/plugins/' + mapPackageId;
export const forgePlansFolder = mapPluginFolder + '/forge/plans';
