#Requires -Version 7.0
# -PluginOnly stages the three release packages for local development. -SkipSite uses the existing dist/site.
# -Previous accepts a Squirrel feed URL or a directory with RELEASES and its latest full package.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ReleaseSet,
    [string]$Version,
    [string]$Previous,
    [string]$Output,
    [switch]$SkipSite,
    [switch]$PluginOnly
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$app = Join-Path $root 'Desktop/workshop'
$out = if ($Output) { [IO.Path]::GetFullPath($Output) } else { Join-Path $root 'artifacts/desktop/workshop' }
$stage = Join-Path $out 'stage'
$publish = Join-Path $stage 'publish'
function Check($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed ($LASTEXITCODE)" } }

. (Join-Path $root 'Desktop/shell/release.ps1')
$plugin = Join-Path $publish 'plugin'
if (Test-Path $plugin) { Remove-Item -Recurse -Force $plugin }
foreach ($name in 'ForgeCore', 'ForgeEngine', 'ForgeDevelopment') {
    $zips = @(Get-ChildItem -LiteralPath $ReleaseSet -Filter "NAinfini-$name-*.zip")
    if ($zips.Count -ne 1) { throw "Expected one NAinfini-$name-*.zip in $ReleaseSet, found $($zips.Count)" }
    Expand-DesktopPlugin $zips[0].FullName $name $plugin
}
if ($PluginOnly) { Write-Host "staged $plugin"; return }

Copy-Item (Join-Path $app 'backend-manifest.json') $stage
Publish-DesktopBackend (Join-Path $out 'dotnet-backend') $publish

if (-not $SkipSite) { Push-Location $root; try { pnpm build:ui; Check 'pnpm build:ui' } finally { Pop-Location } }
$site = Join-Path $stage 'site'
if (Test-Path $site) { Remove-Item -Recurse -Force $site }
# The workshop serves the files themselves; the .br copies are only the web server's.
robocopy (Join-Path $root 'dist/site') $site /E /XF *.br /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "copying dist/site failed ($LASTEXITCODE)" }
$global:LASTEXITCODE = 0
# Bundle the 3D/texture decoders (~3 MB) inside the workshop so preview works completely offline even without packs.
$vendorSrc = Join-Path $root 'Web/public/assets/vendor'
if (Test-Path -LiteralPath $vendorSrc -PathType Container) {
    robocopy $vendorSrc (Join-Path $site 'assets/vendor') /E /XF *.br /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "copying assets/vendor failed ($LASTEXITCODE)" }
    $global:LASTEXITCODE = 0
}

$env:FORGE_WORKSHOP_STAGE = $stage
$env:FORGE_WORKSHOP_OUT = Join-Path $out 'out'
if ($Version) { $env:FORGE_WORKSHOP_VERSION = $Version } else { Remove-Item Env:FORGE_WORKSHOP_VERSION -ErrorAction Ignore }
# Squirrel's SyncReleases reads the previous release from a URL only (a github.com address means its own GitHub mode, which picks the
# repository's latest release, not the feed's): a folder is served on 127.0.0.1 for the length of the make.
$server = $null
if ($Previous -and (Test-Path -LiteralPath $Previous -PathType Container)) {
    $port = Get-Random -Minimum 20000 -Maximum 40000
    $server = Start-Process python -ArgumentList '-I', '-m', 'http.server', $port, '--bind', '127.0.0.1', '--directory', (Resolve-Path $Previous).Path -PassThru -WindowStyle Hidden
    Start-Sleep 2
    $env:FORGE_WORKSHOP_PREVIOUS = "http://127.0.0.1:$port"
}
elseif ($Previous) { $env:FORGE_WORKSHOP_PREVIOUS = $Previous }
else { Remove-Item Env:FORGE_WORKSHOP_PREVIOUS -ErrorAction Ignore }
Push-Location $app
try {
    pnpm install --frozen-lockfile --silent
    Check 'pnpm install'
    pnpm exec electron-forge make
    Check 'electron-forge make'
}
finally {
    Pop-Location
    if ($server) { Stop-Process -Id $server.Id -ErrorAction Ignore }
}

if (!$Version) { $Version = (Get-Content -Raw (Join-Path $app 'package.json') | ConvertFrom-Json).version }
Assert-DesktopRelease $app $env:FORGE_WORKSHOP_OUT $Version $publish @(
    'resources/publish/ForgeDesktop.Backend.exe',
    'resources/site/app.html',
    'resources/site/assets/vendor/addons/libs/basis/basis_transcoder.wasm',
    'resources/backend-manifest.json',
    'resources/publish/plugin/ForgeEngine/ForgeEngine.dll',
    'resources/publish/plugin/ForgeDevelopment/ForgeDevelopment.Native.dll'
)
$made = Join-Path $out 'out/make/squirrel.windows/x64'
$release = Join-Path $out 'release'
if (Test-Path $release) { Remove-Item -Recurse -Force $release }
New-Item -ItemType Directory -Force $release | Out-Null
$files = @(Get-ChildItem $made -File | Where-Object { $_.Name -in 'RELEASES', 'ForgeWorkshop-Setup.exe', "ForgeWorkshop-$Version-full.nupkg", "ForgeWorkshop-$Version-delta.nupkg" })
foreach ($f in $files) { Copy-Item $f.FullName $release }
Write-Host "release files in ${release}:"
Get-ChildItem $release | ForEach-Object { '  {0}  {1:N0} bytes' -f $_.Name, $_.Length }
