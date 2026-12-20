param(
    [string] $Godot = "$PSScriptRoot/../../build/godot-tools/godot/Godot_v4.4.1-stable_win64_console.exe",
    [string] $Clip = "$PSScriptRoot/../../out/PhysicsExamples/human-leap-prop.glb",
    [string] $Physics = "$PSScriptRoot/../../build/native/Release/actionfigure-physics.exe",
    [string] $Build = "$PSScriptRoot/../../build/godot-playback"
)

$ErrorActionPreference = 'Stop'
$engine = (Resolve-Path -LiteralPath $Godot).Path
$source = (Resolve-Path -LiteralPath $Clip).Path
$solver = (Resolve-Path -LiteralPath $Physics).Path
$project = (New-Item -ItemType Directory -Force -Path "$Build/project").FullName
$release = (New-Item -ItemType Directory -Force -Path "$Build/release").FullName

function Invoke-PlaybackCheck {
    param([string] $Executable, [string[]] $Options, [string] $Label)
    $log = Join-Path $release "$Label.log"
    # Parsing errors may leave the engine running until --quit-after. Require
    # the success marker from the last sample in addition to a zero exit code.
    $output = & $Executable --headless --quit-after 8 --log-file $log @Options | Out-String -Stream
    $code = $LASTEXITCODE
    $output | Write-Host
    $summary = @($output | Select-String '^AF_PLAYBACK_OK samples=121 points=25 ')
    if ($code -ne 0 -or $summary.Count -ne 1) { throw "$Label failed. See $log" }
}

# Runtime-only import avoids any duplicate scene produced by the editor's
# asset pipeline. Stage fixtures alongside the probe, never in its source tree.
foreach ($scene in 'project.godot', 'playback.tscn', 'playback.gd', 'export_presets.cfg') {
    Copy-Item -LiteralPath "$PSScriptRoot/playback/$scene" -Destination $project -Force
}
Copy-Item -LiteralPath $source -Destination "$project/human.afclip" -Force
[string[]] $samples = & $solver human leap --prop
if ($LASTEXITCODE -ne 0 -or $samples.Count -ne 3026) { throw 'Incomplete physical reference' }
[IO.File]::WriteAllLines("$project/human.afsample", $samples, [Text.UTF8Encoding]::new($false))

& $engine --headless --path $project --import
if ($LASTEXITCODE -ne 0) { throw 'Playback project import failed' }
Invoke-PlaybackCheck $engine @('--path', $project) 'project'

$game = Join-Path $release 'MotionCheck.exe'
& $engine --headless --path $project --export-release Windows $game
if ($LASTEXITCODE -ne 0) { throw 'Playback export failed' }
foreach ($file in 'MotionCheck.exe', 'MotionCheck.pck') {
    if (-not (Test-Path -LiteralPath "$release/$file" -PathType Leaf)) { throw "Missing $file" }
}
Invoke-PlaybackCheck $game @('--', '--expect-release') 'packaged'
