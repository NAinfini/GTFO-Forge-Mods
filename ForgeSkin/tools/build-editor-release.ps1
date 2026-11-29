#Requires -Version 7.0
# Builds one ForgeSkin release from the current source and lists what to upload; never uploads:
#   pwsh Mods/ForgeSkin/tools/build-editor-release.ps1 -ForgeCore <NAinfini-ForgeCore zip> -ForgeSkin <NAinfini-ForgeSkin zip> [-BepInEx <profile>/BepInEx] [-Output <dir>] [-Character <model.vrm>] [-SkipMake | -PluginOnly]
# -ForgeCore and -ForgeSkin are the zips of the release set (Mods/Release/build-all.ps1 or build-release-set.ps1: <release>/packages/
# and <release>/standalone/): a release carries those very packages, the bytes uploaded to Thunderstore, never a second build of
# them. -PluginOnly without them stages the development editor's plugin: no Thunderstore zips, and both plugins built from this
# source (ForgeCore's folder from this same build and the files release.json lists).
# 1. the plugin (Release; builds ForgeCore with it; skipped with -ForgeSkin), 2. the Thunderstore zips: the given ones, or without
# -ForgeSkin the ForgeSkin zip from step 1, checked together with the given ForgeCore zip by Mods/Build/verify_release.py, 3. Backend/vanilla-textures.json from the installed game (the game's own textures of its
# revision, which tell the editor when another mod rewrote the game files: run on a Steam-verified install; commit the file
# when it changed) and the self-contained single-file backend, 4. the plugin the installer carries:
# publish/plugin/ForgeSkin/ (the ForgeSkin zip's plugins/ForgeSkin/: ForgeSkin.Plugin.dll and its lang/) and publish/plugin/ForgeCore/ (the zip's plugins/ForgeCore/, the folder a mod manager installs),
# 5. the character preview's motion clips (Tools/Models/stage-skin-motions.ts), the tutorial's pictures when any is missing
# (Editor/scripts/docs-shots.mjs; the character pictures are taken on the humanoid model -Character names, the release's
# AvatarSample_D_Darkness, and a release with any picture still missing stops), the weapon gallery's images of every item
# from the installed game (Editor/scripts/gallery-thumbs.mjs) and `pnpm make` (Squirrel: ForgeSkin-<version> Setup.exe, ForgeSkin-<version>-full.nupkg, RELEASES; and the portable
# ForgeSkin-<version>-portable.zip, whose contents are checked), 6. <Output>/upload with every file to upload and
# upload.sha256. -SkipMake stops before step 5. -PluginOnly runs steps 1, 2 and 4 only (no backend, no installer): the
# development editor's plugin (the dev editor runs it without -ForgeCore before an install). The default Output is the folder the backend of a checkout
# reads its plugin from (Install.PluginSource), so a run also refreshes the development plugin. -BepInEx defaults to
# $env:GTFO_BEPINEX_PATH, else the Forge-Multiplayer r2modman profile.
[CmdletBinding()]
param(
    [string]$ForgeCore,
    [string]$ForgeSkin,
    [string]$BepInEx,
    [string]$Output,
    [string]$Character,
    [switch]$SkipMake,
    [switch]$PluginOnly
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
Set-Location $root
if (-not $BepInEx) { $BepInEx = if ($env:GTFO_BEPINEX_PATH) { $env:GTFO_BEPINEX_PATH } else { Join-Path $env:APPDATA 'r2modmanPlus-local/GTFO/profiles/Forge-Multiplayer/BepInEx' } }
if ($ForgeCore) { $ForgeCore = (Resolve-Path $ForgeCore).Path } elseif (-not $PluginOnly) { throw '-ForgeCore <NAinfini-ForgeCore zip> is required for a release (only -PluginOnly builds ForgeCore from source)' }
if ($ForgeSkin) { $ForgeSkin = (Resolve-Path $ForgeSkin).Path } elseif (-not $PluginOnly) { throw '-ForgeSkin <NAinfini-ForgeSkin zip> is required for a release (only -PluginOnly builds ForgeSkin from source)' }
if ($ForgeSkin -and -not $ForgeCore) { throw '-ForgeSkin needs -ForgeCore (both zips of the release set)' }
$out = [System.IO.Path]::GetFullPath($(if ($Output) { $Output } else { Join-Path $root 'artifacts/forge-skin-release' }))
$skin = Join-Path $root 'Mods/ForgeSkin'
$editor = Join-Path $skin 'Editor'
$dotnet = Join-Path $out 'dotnet'
$zips = Join-Path $out 'thunderstore'
$publish = Join-Path $out 'publish'
$upload = Join-Path $out 'upload'
function Step([string]$name) { Write-Host "== $name" }
function Check([string]$what) { if ($LASTEXITCODE) { throw "$what failed (exit $LASTEXITCODE)" } }

# The editor's version is Editor/package.json; the plugin's is the ForgeSkin row of release.json, which set-package-version.ts
# writes into manifest.json and the code. Each is checked against its own source.
$version = (Get-Content (Join-Path $editor 'package.json') -Raw | ConvertFrom-Json).version
$plugin = (Get-Content (Join-Path $skin 'manifest.json') -Raw | ConvertFrom-Json).version_number
pnpm ts Tools/Forge/set-package-version.ts --check
Check 'plugin version check'
Write-Host "ForgeSkin editor $version, plugin $plugin -> $out"

# With -ForgeSkin the plugin is the release set's own zip (checked there by verify_release.py with ForgeCore): no second build.
if (-not $ForgeSkin) {
    Step 'plugin (Release)'
    dotnet build Mods/ForgeSkin/ForgeSkin.csproj -c Release --artifacts-path $dotnet "-p:GTFOBepInExPath=$BepInEx" -v q --nologo --disable-build-servers
    Check 'plugin build'
}

if ($ForgeCore) {
    Step 'Thunderstore zips'
    foreach ($dir in $zips, $upload) { if (Test-Path $dir) { Remove-Item -Recurse -Force $dir } }
    New-Item -ItemType Directory -Force $zips | Out-Null
    Copy-Item $ForgeCore $zips
    if ($ForgeSkin) { Copy-Item $ForgeSkin $zips }
    else {
        python -E -X utf8 -B Mods/ForgeSkin/tools/package_release.py --artifacts-path $dotnet --output $zips
        Check 'ForgeSkin package'
        python -E -X utf8 -B Mods/Build/verify_release.py --packages $zips --artifacts-path $dotnet
        Check 'verify_release'
    }
}

if (-not $PluginOnly) {
    Step 'backend (self-contained single file)'
    if (Test-Path $publish) { Remove-Item -Recurse -Force $publish }
    $vanilla = Join-Path $skin 'Backend/vanilla-textures.json'
    dotnet run --project Mods/ForgeSkin/Backend/ForgeSkin.Backend.csproj -c Release --artifacts-path (Join-Path $out 'dotnet-backend') -v q -- --write-vanilla-textures $vanilla
    Check 'vanilla texture list'
    git diff --quiet -- $vanilla
    if ($LASTEXITCODE) { Write-Warning "$vanilla changed (new game revision): commit it with this release" }
    dotnet publish Mods/ForgeSkin/Backend/ForgeSkin.Backend.csproj -c Release --artifacts-path (Join-Path $out 'dotnet-backend') --self-contained -p:PublishSingleFile=true -o $publish -v q --nologo
    Check 'backend publish'
}

Step 'plugin the installer carries'
# Staged beside publish/ and swapped in whole, so a failed or interrupted run never leaves a half publish/plugin.
$staging = Join-Path $out 'plugin.staging'
if (Test-Path $staging) { Remove-Item -Recurse -Force $staging }
New-Item -ItemType Directory -Force $staging | Out-Null
if ($ForgeSkin) {
    # The zip's plugins/ForgeSkin/: the very bytes the Thunderstore package carries.
    $unpacked = Join-Path $out 'forgeskin.unpacked'
    if (Test-Path $unpacked) { Remove-Item -Recurse -Force $unpacked }
    Expand-Archive $ForgeSkin $unpacked
    Move-Item (Join-Path $unpacked 'plugins/ForgeSkin') (Join-Path $staging 'ForgeSkin')
    Remove-Item -Recurse -Force $unpacked
} else {
    $pluginDir = New-Item -ItemType Directory -Force (Join-Path $staging 'ForgeSkin')
    Copy-Item (Join-Path $dotnet 'bin/ForgeSkin/release/ForgeSkin.Plugin.dll') $pluginDir
    Copy-Item -Recurse (Join-Path $dotnet 'bin/ForgeSkin/release/lang') $pluginDir
}
# The zip's plugins/ForgeCore/ (ForgeCore.dll with its lang/ and fonts/ beside it): the folder a mod manager installs as
# BepInEx/plugins/NAinfini-ForgeCore/ForgeCore/, which the editor compares file by file. The root files are the mod manager's own.
if ($ForgeCore) {
    $unpacked = Join-Path $out 'forgecore.unpacked'
    if (Test-Path $unpacked) { Remove-Item -Recurse -Force $unpacked }
    Expand-Archive $ForgeCore $unpacked
    Move-Item (Join-Path $unpacked 'plugins/ForgeCore') (Join-Path $staging 'ForgeCore')
    Remove-Item -Recurse -Force $unpacked
} else {
    # The same folder from source: every file release.json lists for ForgeCore but the four the mod manager keeps at the
    # package root. The DLLs come from this build, a bundled library's licence from its declared text, a media file from its
    # declared source (local media: this checkout, else the main checkout), the rest from Mods/ForgeCore.
    $core = New-Item -ItemType Directory -Force (Join-Path $staging 'ForgeCore')
    $row = (Get-Content (Join-Path $root 'Mods/Release/release.json') -Raw | ConvertFrom-Json).libraries | Where-Object packageName -EQ 'NAinfini-ForgeCore'
    $main = Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir)
    foreach ($file in $row.files | Where-Object { $_ -notin 'manifest.json', 'icon.png', 'README.md', 'CHANGELOG.md' }) {
        $to = Join-Path $core $file
        New-Item -ItemType Directory -Force (Split-Path -Parent $to) | Out-Null
        $library = $row.bundledLibraries | Where-Object licenseFile -EQ $file
        if ($library) { [IO.File]::WriteAllText($to, $library.licenseText, [Text.UTF8Encoding]::new($false)); continue }
        $media = $row.media | Where-Object file -EQ $file
        $from = if ($file -like '*.dll') { Join-Path $dotnet "bin/ForgeCore/release/$file" }
        elseif ($media) { @($root, $main) | ForEach-Object { Join-Path $_ "Mods/ForgeCore/$($media.source)" } | Where-Object { Test-Path $_ } | Select-Object -First 1 }
        else { Join-Path $root "Mods/ForgeCore/$file" }
        if (-not $from -or -not (Test-Path $from)) { throw "ForgeCore from source: $file not found ($(if ($media) { "local media Mods/ForgeCore/$($media.source)" } else { $from }))" }
        Copy-Item $from $to
    }
}
foreach ($need in 'ForgeSkin/ForgeSkin.Plugin.dll', 'ForgeCore/ForgeCore.dll') {
    if (-not (Test-Path (Join-Path $staging $need))) { throw "staged plugin lacks $need" }
}
New-Item -ItemType Directory -Force $publish | Out-Null
$final = Join-Path $publish 'plugin'
if (Test-Path $final) { Remove-Item -Recurse -Force $final }
Move-Item $staging $final
Write-Host "  publish/plugin: ForgeSkin.Plugin.dll and lang/ + ForgeCore from $(if ($ForgeCore) { Split-Path $ForgeCore -Leaf } else { 'this build' }); ForgeSkin from $(if ($ForgeSkin) { Split-Path $ForgeSkin -Leaf } else { 'this build' })"

# The smaller texture encoding's tool (bc7enc_rdo, MIT or public domain; its licence ships in Editor/licenses/bc7enc_rdo) sits
# beside publish/plugin (Precompress.Rdo.Find). The binary is local media (Source/, never in Git): this checkout's, else the main
# checkout's. A release without it stops; a development run goes on, and the editor then greys the option out.
$rdoFrom = @($root, (Split-Path -Parent (git rev-parse --path-format=absolute --git-common-dir))) | ForEach-Object { Join-Path $_ 'Source/forge-skin/skin-sets/tools/bc7enc_rdo/bc7enc.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1
$rdoTo = Join-Path $publish 'bc7enc_rdo'
if (Test-Path $rdoTo) { Remove-Item -Recurse -Force $rdoTo }
if ($rdoFrom) {
    New-Item -ItemType Directory -Force $rdoTo | Out-Null
    Copy-Item $rdoFrom $rdoTo
    Write-Host "  publish/bc7enc_rdo: $rdoFrom"
} elseif (-not $PluginOnly) { throw 'Source/forge-skin/skin-sets/tools/bc7enc_rdo/bc7enc.exe not found (this checkout or the main one): a release carries it' }
else { Write-Warning 'bc7enc.exe not found: this development editor has no smaller texture encoding' }
if ($PluginOnly) { return }

$files = @(Get-ChildItem $zips -Filter 'NAinfini-ForgeSkin-*.zip')
if (-not $SkipMake) {
    Step 'pnpm make'
    $env:FORGESKIN_PUBLISH_DIR = $publish
    $env:FORGESKIN_BACKEND_EXE = Join-Path $publish 'ForgeSkin.Backend.exe'
    # The character preview's motion clips are not in Git: copied in from the local resources (the site's player actions and
    # ForgeEmote's clips) and checked against them.
    pnpm ts Tools/Models/stage-skin-motions.ts
    Check 'motion clips'
    Push-Location $editor
    try {
        pnpm install --frozen-lockfile
        Check 'pnpm install'
        # The tutorial's pictures are not in Git: make them (from the dev editor and the game's models) when any is missing.
        node scripts/docs-shots.mjs --check
        if ($LASTEXITCODE) {
            node scripts/docs-shots.mjs @(if ($Character) { '--character', (Resolve-Path $Character).Path })
            Check 'tutorial pictures'
            node scripts/docs-shots.mjs --check
            Check 'tutorial pictures (the character ones need -Character)'
        }
        # The gallery's images are not in Git either: made from the installed game every release, so they match its items.
        node scripts/gallery-thumbs.mjs
        Check 'gallery images'
        pnpm make
        Check 'pnpm make'
    } finally { Pop-Location }
    $made = Join-Path $editor 'out/make/squirrel.windows/x64'
    $files += @("ForgeSkin-$version Setup.exe", "ForgeSkin-$version-full.nupkg", 'RELEASES' | ForEach-Object { Get-Item (Join-Path $made $_) })

    Step 'portable zip'
    # The same app unzipped anywhere: no installer, no updates, data in GTFO_UserData beside ForgeSkin.exe. It ships no
    # data and no data-folder.json (the portable copy's choice of folder, written beside the exe when the user picks one).
    $portable = Join-Path $out "ForgeSkin-$version-portable.zip"
    if (Test-Path $portable) { Remove-Item $portable }
    [System.IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $editor 'out/ForgeSkin-win32-x64'), $portable, [System.IO.Compression.CompressionLevel]::Optimal, $true)
    $zip = [System.IO.Compression.ZipFile]::OpenRead($portable)
    try { $entries = @($zip.Entries | ForEach-Object { $_.FullName -replace '\\', '/' }) } finally { $zip.Dispose() }
    $top = 'ForgeSkin-win32-x64/'
    foreach ($need in 'ForgeSkin.exe', 'resources/app.asar', 'resources/publish/ForgeSkin.Backend.exe', 'resources/publish/plugin/ForgeSkin/ForgeSkin.Plugin.dll', 'resources/publish/plugin/ForgeCore/ForgeCore.dll', 'resources/publish/bc7enc_rdo/bc7enc.exe', 'resources/licenses/bc7enc_rdo/LICENSE.txt') {
        if ($entries -notcontains "$top$need") { throw "portable zip lacks $top$need" }
    }
    $stray = @($entries | Where-Object { $_ -notlike "$top*" -or $_ -match '/GTFO_UserData/|/Update\.exe$|/data-folder\.json$' })
    if ($stray) { throw "portable zip holds what it must not: $($stray -join ', ')" }
    Write-Host "  $($entries.Count) entries, $([math]::Round((Get-Item $portable).Length / 1MB, 1)) MB"
    $files += Get-Item $portable
}

Step 'upload'
New-Item -ItemType Directory -Force $upload | Out-Null
$lines = foreach ($file in $files) {
    Copy-Item $file.FullName $upload
    '{0}  {1}  {2} bytes' -f (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant(), $file.Name, $file.Length
}
$lines | Set-Content (Join-Path $upload 'upload.sha256') -Encoding utf8NoBOM
$lines | ForEach-Object { Write-Host "  $_" }
if ($SkipMake) { Write-Host '  (-SkipMake: no installer, nupkg, RELEASES or portable zip)' }
Write-Host "Not uploaded. Upload steps: Mods/Release/README.md, ForgeSkin editor."
