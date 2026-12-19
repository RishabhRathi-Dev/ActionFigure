param(
    [string] $Godot = "$PSScriptRoot/../../build/godot-tools/godot/Godot_v4.4.1-stable_win64_console.exe",
    [string] $Build = "$PSScriptRoot/../../build/godot-ninja"
)

$ErrorActionPreference = 'Stop'
$engine = (Resolve-Path -LiteralPath $Godot).Path
$project = (Resolve-Path -LiteralPath "$Build/project").Path
$release = (New-Item -ItemType Directory -Force -Path "$Build/release").FullName

function Invoke-ArmReplay {
    param([string] $Executable, [string[]] $Options, [string] $Label)
    # A parse failure can leave a blank scene running until --quit-after.
    # Require the final marker as well as the process exit status.
    $log = Join-Path $release "$Label.log"
    # Use an explicit pipeline so PowerShell waits for the Windows game
    # executable, which uses the GUI subsystem even when run headlessly.
    $lines = & $Executable --headless --quit-after 180 --fixed-fps 240 --log-file $log @Options | Out-String -Stream
    $code = $LASTEXITCODE
    $lines | Write-Output
    $success = @($lines | Select-String '^AF_REPLAY_OK ticks=72 rejected=288 ')
    if ($code -ne 0 -or $success.Count -ne 1) { throw "$Label failed. See $log" }
}

& $engine --headless --path $project --import
if ($LASTEXITCODE -ne 0) { throw 'GDExtension import failed' }
Invoke-ArmReplay $engine @('--path', $project) 'project'

$game = Join-Path $release 'ArmReplay.exe'
& $engine --headless --path $project --export-release Windows $game
if ($LASTEXITCODE -ne 0) { throw 'Release export failed' }
foreach ($file in 'ArmReplay.exe', 'ArmReplay.pck', 'af_godot.dll') {
    if (-not (Test-Path -LiteralPath "$release/$file" -PathType Leaf)) { throw "Missing $file" }
}
Invoke-ArmReplay $game @('--', '--expect-release') 'packaged'
