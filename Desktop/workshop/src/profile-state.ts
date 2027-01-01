// What the backend's profiles.get says about a game profile, for the start-up check, the settings page and an export.
// A development run ships no packages of its own (nothing staged under the manifest's pluginRoot): the profile's own copies are used,
// and there is nothing to repair from.
import type { ProfilePackage } from '../../../Web/src/shared/desktop-host';

type PackageStatus = { name: string; version: string | null; shipped: string | null; current: boolean };
type DependencyStatus = { name: string; package: string; version: string | null; packageVersion: string | null; ok: boolean; optional: boolean };
export type ProfileInfo = {
  name: string;
  path: string;
  hasBepInEx: boolean;
  pluginVersion: string | null;
  reason: string | null;
  packages?: PackageStatus[] | null;
  dependencies?: DependencyStatus[] | null;
};
type Edition = 'dev' | 'installed' | 'portable';

/** The backend counts a later version as current and keeps it (PluginInstall.cs), so that one is told apart here. */
export function packageState(p: PackageStatus, edition: Edition): ProfilePackage['state'] {
  if (p.current) return p.version && p.shipped && p.version.localeCompare(p.shipped, 'en', { numeric: true }) > 0 ? 'newer' : 'current';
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
  info.hasBepInEx && !missingDependencies(info).length && (!info.pluginVersion || (info.packages ?? []).every((p) => ['current', 'newer', 'own'].includes(packageState(p, edition))));
