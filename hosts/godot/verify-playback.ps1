param(
    [string] $Godot = "$PSScriptRoot/../../build/godot-tools/godot/Godot_v4.4.1-stable_win64_console.exe",
    [string] $Clip,
    [string] $Physics = "$PSScriptRoot/../../build/native/Release/actionfigure-physics.exe",
    [string] $Build = "$PSScriptRoot/../../build/godot-playback",
    [string] $Examples = "$PSScriptRoot/../../out/PhysicsExamples",
    [string] $Walks,
    [string] $Anatomy
)

$ErrorActionPreference = 'Stop'
$engine = (Resolve-Path -LiteralPath $Godot).Path
$source = (Resolve-Path -LiteralPath $Examples).Path
if (-not $Anatomy) { $Anatomy = Join-Path (Split-Path -Parent $source) 'Anatomy' }
if (-not $Walks) { $Walks = Join-Path (Split-Path -Parent $source) 'Walks' }
$continuous = (Resolve-Path -LiteralPath $Walks).Path
$profiles = (Resolve-Path -LiteralPath $Anatomy).Path
$solver = (Resolve-Path -LiteralPath $Physics).Path
$project = (New-Item -ItemType Directory -Force -Path "$Build/project").FullName
$release = (New-Item -ItemType Directory -Force -Path "$Build/release").FullName
$cases = @{}

function Invoke-PlaybackCheck {
    param([string] $Executable, [string[]] $Options, [string] $Label)
    $log = Join-Path $release "$Label.log"
    # Parsing errors may leave the engine running until --quit-after. Require
    # one result per input and the final marker as well as a zero exit code.
    $output = & $Executable --headless --quit-after 8 --log-file $log @Options | Out-String -Stream
    $code = $LASTEXITCODE
    $output | Write-Host
    $summary = @($output | Select-String '^AF_PLAYBACK_MATRIX_OK clips=156 samples=24636 point_samples=907426 ')
    $between = @($output | Select-String '^AF_PLAYBACK_MIDPOINTS_OK clips=156 samples=24480 points=901680 props=12240 contacts=56068 transitions=1925 ')
    if ($between.Count -ne 1) { throw "$Label missed the half-step mixer checks. See $log" }
    $calibrated = @($output | Select-String '^AF_PLAYBACK_ANATOMY_OK clips=36 ')
    $raw = @($output | Select-String '^AF_PLAYBACK_RAW_OK samples=121 points=25 clip=human-leap-prop ')
    if ($code -ne 0 -or $summary.Count -ne 1 -or $calibrated.Count -ne 1 -or $raw.Count -ne 1) {
        throw "$Label failed. See $log"
    }
    $remaining = $cases.Clone()
    foreach ($line in $output) {
        if ($line -cmatch '^AF_PLAYBACK_OK samples=(\d+) points=(\d+) clip=([a-z-]+) ') {
            $key = $Matches[3]
            $shape = "$($Matches[1])/$($Matches[2])"
            if (-not $remaining.ContainsKey($key) -or $remaining[$key] -cne $shape) {
                throw "$Label returned unexpected results for $key"
            }
            $remaining.Remove($key)
        }
    }
    if ($remaining.Count) { throw "$Label did not verify every clip. See $log" }
}

# Stage runtime-only fixtures in the build directory, never in the editor's
# asset pipeline. -Clip overrides the sword leap for the negative test.
foreach ($scene in 'project.godot', 'playback.tscn', 'playback.gd', 'quaternion_tracks.gd', 'export_presets.cfg') {
    Copy-Item -LiteralPath "$PSScriptRoot/playback/$scene" -Destination $project -Force
}
foreach ($rig in 'human', 'dinosaur', 'crocodile', 'cheetah', 'giraffe', 'elephant') {
    foreach ($movement in 'walk', 'jump', 'leap') {
        $drives = @('guided', 'free', 'muscle', 'anatomy')
        if ($movement -eq 'walk') { $drives += 'strides' }
        foreach ($drive in $drives) {
            $frames = if ($drive -eq 'strides') { 601 } else { 121 }
            $name = if ($drive -eq 'guided') { $movement } elseif ($movement -eq 'walk') { $drive } else { "$drive-$movement" }
            $command = @($rig, $movement)
            if ($drive -eq 'free') { $command += '--unassisted' }
            if ($drive -in 'muscle', 'anatomy') { $command += '--muscles' }
            if ($drive -eq 'anatomy') { $command += @('--profile', (Join-Path $profiles "$rig.af.json")) }
            foreach ($suffix in '', '-prop') {
                $key = "$rig-$name$suffix"
                $file = Join-Path $source "$key.glb"
                if ($drive -eq 'strides') { $file = Join-Path $continuous "$rig$suffix.glb" }
                if ($Clip -and $key -eq 'human-leap-prop') { $file = $Clip }
                Copy-Item -LiteralPath $file -Destination "$project/$key.afclip" -Force
                $options = $command
                if ($drive -eq 'strides') {
                    $options += @('--muscles', '--cycles', '5', '--profile', (Join-Path $continuous "$rig$suffix.af.json"))
                }
                if ($suffix) { $options += '--prop' }
                [string[]] $samples = & $solver @options
                if ($LASTEXITCODE -ne 0 -or $samples.Count -le 1 -or ($samples.Count - 1) % $frames -ne 0) {
                    throw "Incomplete physical reference for $key"
                }
                $cases[$key] = "$frames/$([int](($samples.Count - 1) / $frames))"
                [IO.File]::WriteAllLines("$project/$key.afsample", $samples, [Text.UTF8Encoding]::new($false))
            }
        }
    }
}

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
