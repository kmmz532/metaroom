param(
    [string]$ProjectPath
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "Git for Windows is required to download UniVRM. Install Git and ensure git.exe is available on PATH, then run this installer again."
}

$localAppData = [Environment]::GetFolderPath("LocalApplicationData")
$vccRoot = Join-Path $localAppData "VRChatCreatorCompanion"
$sourceTemplate = Join-Path $vccRoot "VRCTemplates\Avatar"
$templatesRoot = Join-Path $vccRoot "Templates"
$templatePath = Join-Path $templatesRoot "MetaroomAvatar"
$exporterSource = Join-Path $PSScriptRoot "MetaroomExporter\Editor\MetaroomVrcExporter.cs"

if (-not (Test-Path $exporterSource -PathType Leaf)) {
    throw "Metaroom exporter source was not found next to this installer: $exporterSource"
}

if (-not [string]::IsNullOrWhiteSpace($ProjectPath)) {
    $projectRoot = (Resolve-Path -LiteralPath $ProjectPath).Path
    $manifestPath = Join-Path $projectRoot "Packages\manifest.json"
    if (-not (Test-Path $manifestPath -PathType Leaf)) {
        throw "This folder is not a Unity project (Packages/manifest.json is missing): $projectRoot"
    }

    $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    if ($null -eq $manifest.dependencies) {
        $manifest | Add-Member -MemberType NoteProperty -Name dependencies -Value ([pscustomobject]@{})
    }
    $manifest.dependencies | Add-Member -MemberType NoteProperty -Name "com.vrmc.gltf" -Value "https://github.com/vrm-c/UniVRM.git?path=/Assets/UniGLTF#v0.128.1" -Force
    $manifest.dependencies | Add-Member -MemberType NoteProperty -Name "com.vrmc.univrm" -Value "https://github.com/vrm-c/UniVRM.git?path=/Assets/VRM#v0.128.1" -Force
    [IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 100), [Text.UTF8Encoding]::new($false))

    $editorFolder = Join-Path $projectRoot "Assets\Editor"
    New-Item -ItemType Directory -Force -Path $editorFolder | Out-Null
    Copy-Item -LiteralPath $exporterSource -Destination (Join-Path $editorFolder "MetaroomVrcExporter.cs") -Force
    # Unity recompiles a replaced script only when its timestamp changes.
    (Get-Item -LiteralPath (Join-Path $editorFolder "MetaroomVrcExporter.cs")).LastWriteTime = Get-Date

    Write-Host ""
    Write-Host "Metaroom exporter installed into the existing Unity project."
    Write-Host "Project: $projectRoot"
    Write-Host "Open or restart Unity so it can resolve UniVRM 0.128.1 and compile the exporter."
    exit 0
}

if (-not (Test-Path $sourceTemplate -PathType Container)) {
    throw "VCC Avatar template was not found. Launch VRChat Creator Companion once and install or update the Avatar template, then run this installer again. Expected: $sourceTemplate"
}

New-Item -ItemType Directory -Force -Path $templatesRoot | Out-Null
if (Test-Path $templatePath) {
    $backupPath = "$templatePath.backup-$(Get-Date -Format yyyyMMdd-HHmmss)"
    Move-Item -LiteralPath $templatePath -Destination $backupPath
    Write-Host "Existing template backed up to: $backupPath"
}

Copy-Item -Path $sourceTemplate -Destination $templatePath -Recurse
$metadata = [ordered]@{
    name = "com.metaroom.template.avatar"
    displayName = "Metaroom Avatar Project"
    description = "VRChat Avatar project with the Metaroom exporter and UniVRM preconfigured."
    version = "1.0.0"
    category = "ProjectTemplate"
    dependencies = @{}
}
$metadataPath = Join-Path $templatePath "package.json"
[IO.File]::WriteAllText($metadataPath, ($metadata | ConvertTo-Json -Depth 20), [Text.UTF8Encoding]::new($false))

$manifestPath = Join-Path $templatePath "Packages\manifest.json"
if (-not (Test-Path $manifestPath -PathType Leaf)) {
    throw "The copied Avatar template does not contain Packages/manifest.json: $manifestPath"
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($null -eq $manifest.dependencies) {
    $manifest | Add-Member -MemberType NoteProperty -Name dependencies -Value ([pscustomobject]@{})
}
$manifest.dependencies | Add-Member -MemberType NoteProperty -Name "com.vrmc.gltf" -Value "https://github.com/vrm-c/UniVRM.git?path=/Assets/UniGLTF#v0.128.1" -Force
$manifest.dependencies | Add-Member -MemberType NoteProperty -Name "com.vrmc.univrm" -Value "https://github.com/vrm-c/UniVRM.git?path=/Assets/VRM#v0.128.1" -Force
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 100), [Text.UTF8Encoding]::new($false))

$editorFolder = Join-Path $templatePath "Assets\Editor"
New-Item -ItemType Directory -Force -Path $editorFolder | Out-Null
Copy-Item -LiteralPath $exporterSource -Destination (Join-Path $editorFolder "MetaroomVrcExporter.cs") -Force
# Unity recompiles a replaced script only when its timestamp changes.
(Get-Item -LiteralPath (Join-Path $editorFolder "MetaroomVrcExporter.cs")).LastWriteTime = Get-Date

Write-Host ""
Write-Host "Metaroom Avatar template installed successfully."
Write-Host "Template folder: $templatePath"
Write-Host "Restart VRChat Creator Companion and create a project using 'Metaroom Avatar Project'."
Write-Host "The template includes the VRChat Avatar SDK requirements and installs UniVRM through the project manifest."
Write-Host "For an existing project, rerun this script with -ProjectPath <UnityProjectFolder>."
