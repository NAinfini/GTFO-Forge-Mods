// What the backend's profiles.get says about a game profile, read once for both the start-up check (main) and the settings window.
// A development run ships no packages of its own (nothing staged under the manifest's pluginRoot): the profile's own copies are used,
// and there is nothing to repair from.

export type PackageStatus = { name: string; version: string | null; shipped: string | null; current: boolean };
export type DependencyStatus = { name: string; package: string; version: string | null; packageVersion: string | null; ok: boolean; optional: boolean };
export type ProfileInfo = {
  name: string;
  path: string;
  hasBepInEx: boolean;
  pluginVersion: string | null;
  reason: string | null;
  packages?: PackageStatus[] | null;
  dependencies?: DependencyStatus[] | null;
};
export type Edition = 'dev' | 'installed' | 'portable';

/** current: the shipped files; own: a development run uses the profile's copy; differs / missing: the repair installs the shipped one. */
export type PackageState = 'current' | 'own' | 'differs' | 'missing';

export function packageState(p: PackageStatus, edition: Edition): PackageState {
  if (p.current) return 'current';
  if (!p.shipped && edition === 'dev') return p.version ? 'own' : 'missing';
  return p.version ? 'differs' : 'missing';
}

/** The one-click repair has something to install: BepInEx is there and a shipped package is not in the profile as shipped. */
export const canRepair = (info: ProfileInfo) => info.hasBepInEx && (info.packages ?? []).some((p) => p.shipped && !p.current);

export function missingDependencies(info: ProfileInfo, pins?: readonly string[]) {
  const declared = new Map<string, string>();
  for (const pin of pins ?? []) {
    const versionAt = pin.lastIndexOf('-');
    declared.set(pin.slice(0, versionAt).toLowerCase(), pin.slice(versionAt + 1));
  }
  const needsBase = !pins || declared.has('nainfini-forgeengine') || declared.has('nainfini-forgecore');
  return (info.dependencies ?? []).filter((dependency) => {
    const required = declared.get(dependency.package.toLowerCase());
    if (!required) return needsBase && !dependency.optional && !dependency.ok;
    const installed = dependency.packageVersion ?? dependency.version;
    return !dependency.ok || !installed || installed.localeCompare(required, 'en', { numeric: true }) < 0;
  });
}

export const profileReady = (info: ProfileInfo, edition: Edition) =>
  info.hasBepInEx && !missingDependencies(info).length && (!info.pluginVersion || (info.packages ?? []).every((p) => ['current', 'own'].includes(packageState(p, edition))));
