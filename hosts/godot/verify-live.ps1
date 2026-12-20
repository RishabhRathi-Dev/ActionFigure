param(
    [string] $Godot = "$PSScriptRoot/../../build/godot-tools/godot/Godot_v4.4.1-stable_win64_console.exe",
    [string] $Build = "$PSScriptRoot/../../build/godot-ninja"
)

$ErrorActionPreference = 'Stop'
$engine = (Resolve-Path -LiteralPath $Godot).Path
$project = (Resolve-Path -LiteralPath "$Build/live").Path
$release = (New-Item -ItemType Directory -Force -Path "$Build/live-release").FullName

function Invoke-LiveTrial {
    param([string] $Executable, [string[]] $Options, [string] $Label)
    $log = Join-Path $release "$Label.log"
    $lines = & $Executable --headless --quit-after 600 --fixed-fps 250 --log-file $log @Options |
        Out-String -Stream
    $code = $LASTEXITCODE
    $lines | Write-Output
    $summary = @($lines | Select-String '^AF_LIVE_OK ticks=270 replayed=246 rejected=1080 ')
    if ($code -ne 0 -or $summary.Count -ne 1) { throw "$Label failed. See $log" }
}

& $engine --headless --path $project --import
if ($LASTEXITCODE -ne 0) { throw 'Live project import failed' }
Invoke-LiveTrial $engine @('--path', $project) 'project'

$game = Join-Path $release 'LiveBody.exe'
& $engine --headless --path $project --export-release Windows $game
if ($LASTEXITCODE -ne 0) { throw 'Live project export failed' }
foreach ($file in 'LiveBody.exe', 'LiveBody.pck', 'af_godot_body.dll') {
    if (-not (Test-Path -LiteralPath "$release/$file" -PathType Leaf)) { throw "Missing $file" }
}
Invoke-LiveTrial $game @('--', '--expect-release') 'packaged'
