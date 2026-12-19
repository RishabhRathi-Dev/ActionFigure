[CmdletBinding()]
param(
    [string]$RuntimeDir,
    [switch]$Verify
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath "$PSScriptRoot/../..").Path
if (-not $RuntimeDir) {
    $RuntimeDir = Join-Path $Root 'build/native/adapters/runtime/Release'
}

$Header = Join-Path $Root 'adapters/runtime/include/af/host.h'
$Library = Join-Path $RuntimeDir 'actionfigure_runtime.lib'
$Dll = Join-Path $RuntimeDir 'actionfigure_runtime.dll'
foreach ($File in @($Header, $Library, $Dll)) {
    if (-not (Test-Path -LiteralPath $File -PathType Leaf)) {
        throw "Missing $File. Build actionfigure_runtime in Release first."
    }
}

# Check the PE header before changing the staged plugin.
$Reader = [IO.BinaryReader]::new([IO.File]::OpenRead((Resolve-Path -LiteralPath $Dll).Path))
try {
    $Reader.BaseStream.Position = 0x3c
    $Reader.BaseStream.Position = $Reader.ReadUInt32()
    if ($Reader.ReadUInt32() -ne 0x4550 -or $Reader.ReadUInt16() -ne 0x8664) {
        throw 'The probe requires a Windows x64 DLL.'
    }
} finally {
    $Reader.Dispose()
}

$Target = Join-Path $PSScriptRoot 'ActionFigureProbe/Source/ThirdParty/ActionFigure'
$Binary = Join-Path $Target 'Win64'
$Include = Join-Path $Target 'include'
New-Item -ItemType Directory -Force -Path "$Include/af", $Binary | Out-Null
Copy-Item -LiteralPath $Header -Destination "$Include/af/host.h"
Copy-Item -LiteralPath $Library, $Dll -Destination $Binary
Write-Output "Staged the Windows x64 runtime in $Target"

if ($Verify) {
    $Compiler = (Get-Command cl.exe -CommandType Application -ErrorAction Stop).Source
    $Output = Join-Path $Root 'build/unreal-probe'
    New-Item -ItemType Directory -Force -Path $Output | Out-Null
    Copy-Item -LiteralPath "$Binary/actionfigure_runtime.dll" -Destination $Output
    & $Compiler /nologo /std:c++20 /EHsc /W4 /WX /permissive- /O2 "/I$Include" `
        "/Fo:$Output/verify.obj" "/Fe:$Output/verify.exe" "$PSScriptRoot/verify.cpp" `
        "$Binary/actionfigure_runtime.lib"
    if ($LASTEXITCODE -ne 0) { throw 'Standalone replay compilation failed.' }
    & "$Output/verify.exe"
    if ($LASTEXITCODE -ne 0) { throw 'Standalone replay failed.' }
    Write-Output 'Standalone replay passed for 32 sessions. Unreal Engine was not invoked.'
}
