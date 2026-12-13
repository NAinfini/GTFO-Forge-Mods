#Requires -Version 7.0
param(
    [Parameter(Mandatory)][string]$Source,
    [Parameter(Mandatory)][string]$Output,
    [switch]$Mirror
)
$ErrorActionPreference = 'Stop'
$identity = Get-Content -LiteralPath $Source -Raw -Encoding utf8 | ConvertFrom-Json -Depth 64
if ($Mirror) {
    $public = $identity | Select-Object kind, schemaVersion, author, websiteUrl, baseDependencies, packages, libraries, standalone
} else {
    $public = $identity | Select-Object kind, schemaVersion, baseDependencies, packages, libraries
    $public.baseDependencies = @($identity.baseDependencies | Select-Object dependency)
    foreach ($group in 'packages', 'libraries') {
        $public.$group = @($identity.$group | Select-Object packageName, pluginGuid, version, audience, providerId, dependencies)
    }
}
$path = [IO.Path]::GetFullPath($Output)
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path)) | Out-Null
[IO.File]::WriteAllText($path, ($public | ConvertTo-Json -Depth 64 -Compress))
