param(
    [string] $Godot = "$PSScriptRoot/../../build/godot-tools/godot/Godot_v4.4.1-stable_win64_console.exe",
    [string] $Build = "$PSScriptRoot/../../build/godot-player",
    [string] $Profiles = '',
    [string] $Takes = '',
    [string] $Baked = '',
    [string] $Samples = ''
)

$ErrorActionPreference = 'Stop'
$engine = (Resolve-Path -LiteralPath $Godot).Path
$project = (Resolve-Path -LiteralPath "$Build/live").Path
$release = (New-Item -ItemType Directory -Force -Path "$Build/live-release").FullName

$uiOptions = @('--exercise-ui')
if ($Profiles) {
    $folder = (Resolve-Path -LiteralPath $Profiles).Path.Replace('\', '/')
    $uiOptions += "--profiles-dir=$folder"
}

if ($Takes) {
    $folder = (Resolve-Path -LiteralPath $Takes).Path.Replace('\', '/')
    $uiOptions += "--takes-dir=$folder"
}

if ($Baked) {
    $folder = (Resolve-Path -LiteralPath $Baked).Path.Replace('\', '/')
    $uiOptions += "--baked-dir=$folder"
}
if ($Samples) {
    if (-not $Baked) { throw 'Supply -Baked with -Samples.' }
    $folder = (Resolve-Path -LiteralPath $Samples).Path.Replace('\', '/')
    $uiOptions += "--samples-dir=$folder"
}

function Invoke-LiveTrial {
    param([string] $Executable, [string[]] $Options, [string] $Label)
    $log = Join-Path $release "$Label.log"
    $lines = & $Executable --headless --quit-after 600 --fixed-fps 250 --log-file $log @Options |
        Out-String -Stream
    $code = $LASTEXITCODE
    $lines | Write-Output
    if ($Options -contains '--exercise-extensions') {
        if ($code -ne 0 -or -not ($lines -match '^AF_ENSEMBLE_OK bodies=72 frames=600 steps=46176 [^\r\n]* tasks=[1-8] serial_checks=36 rollback=1 ') -or
            -not ($lines -match '^AF_CORRECTION_OK variants=36 delay=12 ') -or
            -not ($lines -match '^AF_MUSCLE_ENSEMBLE_OK bodies=72 frames=600 steps=46176 [^\r\n]* tasks=[1-8] serial_checks=36 rollback=1 ') -or
            -not ($lines -match '^AF_MUSCLE_CORRECTION_OK variants=36 delay=12 replayed=612 compared=16052 duplicates=36 releases=12 ') -or
            -not ($lines -match '^AF_MUSCLE_ELASTIC_OK pairs=18 ticks=8242 ') -or
            -not ($lines -match '^AF_LOCOMOTION_OK variants=36 cycles=5 ') -or
            -not ($lines -match '^AF_ELASTIC_OK pairs=18 ')) {
            throw "$Label failed an extension check. See $log"
        }
        return
    }
    if ($Options -contains '--exercise-release') {
        if ($code -ne 0 -or -not ($lines -match '^AF_RELEASE_OK variants=24 contacts=24 muscle_only=12 ')) {
            throw "$Label failed a host-owned contact. See $log"
        }
        return
    }
    $ui = $Options -contains '--exercise-ui'
    if ($ui -and -not ($lines -match '^AF_HELP_OK topics=10$')) {
        throw "$Label failed Help navigation or playback isolation. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_DESIGNER_OK bases=6$')) {
        throw "Rig designer checks failed in $Label"
    }
    if ($ui -and -not ($lines -match '^AF_CUSTOM_BAKES_OK variants=12 frames=1452$')) {
        throw "$Label failed custom rig playback. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_CUSTOM_LIVE_OK variants=12 flights=24$')) {
        throw "$Label failed custom rig simulation, editing or replay. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_STAGE_OK binds=36 meshes=2 peak_nodes=\d+$')) {
        throw "$Label failed repeated rig switching. See $log"
    }
    $pattern = if ($ui) { '^AF_STUDIO_OK variants=72$' } else { '^AF_LIVE_OK ticks=270 replayed=246 rejected=1080 ' }
    $summary = @($lines | Select-String $pattern)
    $walks = @($lines | Select-String '^AF_WALKS_OK variants=24 steps=9040$')
    $flight = @($lines | Select-String '^AF_FLIGHT_OK variants=48 steps=17280 ')
    $landing = @($lines | Select-String '^AF_LANDING_OK variants=24 steps=[1-9][0-9]* ')
    if ($ui -and -not ($lines -match '^AF_ANATOMY_OK variants=36 regions=89 steps=16484 ')) {
        throw "Calibration matrix failed"
    }
    if ($ui -and $Baked -and -not ($lines -match '^AF_GLB_EXPORT_OK variants=12 clips=60 ')) {
        throw "Project GLB export failed"
    }
    if ($ui -and -not ($lines -match '^AF_AIR_EDITOR_OK variants=24 releases=12 ')) {
        throw "Custom flight editor checks failed"
    }
    if ($ui -and -not ($lines -match '^AF_WALK_KICK_OK variants=12$')) {
        throw "Project walk kick checks failed"
    }
    if ($ui -and -not ($lines -match '^AF_WALK_EDITOR_OK variants=12$')) {
        throw "Live walk editor checks failed"
    }
    if ($ui -and $Baked -and -not ($lines -match '^AF_SLOW_COMPARE_OK variants=2$')) {
        throw "$Label failed slow crocodile comparison. See $log"
    }
    if ($ui -and $Baked -and -not ($lines -match '^AF_LIVE_KEYS_OK variants=12 frames=1452 ')) {
        throw "$Label failed live keyed motion, timing or replay. See $log"
    }
    if ($ui -and $Baked -and -not ($lines -match '^AF_BAKED_KEYS_OK variants=12$')) {
        throw "$Label failed the keyed walk playback check. See $log"
    }
    if ($ui -and $Baked -and -not ($lines -match '^AF_BAKED_OK clips=156 frames=24636 points=907426 ')) {
        throw "$Label failed the baked clip check. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_PROJECTS_OK variants=108 cycles=5$')) {
        throw "$Label failed Studio project exchange. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_EDIT_ROLLBACK_OK variants=12$')) {
        throw "$Label failed live edit rollback. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_CONTINUOUS_OK variants=12 cycles=5 ticks=22600$')) {
        throw "$Label failed continuous gait replay. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_TRACE_OK variants=36')) {
        throw "$Label failed the muscle CSV export. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_CONDITION_OK variants=36')) {
        throw "$Label failed the drive monitor. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_MUSCLE_TAKES_OK variants=36 steps=16484$')) {
        throw "$Label failed to reopen the muscle-only takes. See $log"
    }
    if ($ui -and -not ($lines -match '^AF_TAKES_OK variants=72 steps=29644$')) {
        throw "$Label did not replay all 72 saved motions. See $log"
    }
    if ($ui -and $Takes -and -not ($lines -match '^AF_EXAMPLE_TAKES_OK variants=7 trace_rows=270$')) {
        throw "$Label failed to play the example live takes. See $log"
    }
    if ($ui -and $Profiles -and -not ($lines -match '^AF_PROFILES_OK variants=6 steps=2260$')) {
        throw "$Label did not complete all six Studio examples. See $log"
    }
    if ($ui -and $Profiles -and -not ($lines -match '^AF_RECOVERY_OK variants=48 steps=23928 ')) {
        throw "$Label did not recover after the airborne impulses. See $log"
    }
    if ($code -ne 0 -or $summary.Count -ne 1 -or (-not $ui -and ($walks.Count -ne 1 -or $flight.Count -ne 1 -or $landing.Count -ne 1))) {
        throw "$Label failed. See $log"
    }
}

& $engine --headless --path $project --import
if ($LASTEXITCODE -ne 0) { throw 'Live project import failed' }
$batchLog = Join-Path $release 'batch-lifetime.log'
$batch = & $engine --headless --path $project --log-file $batchLog --quit-after 50 --script "$PSScriptRoot/check-batch.gd" | Out-String -Stream
$batchCode = $LASTEXITCODE
$batch | Write-Output
if ($batchCode -ne 0 -or -not ($batch -match '^AF_BATCH_LIFETIME_OK rejected=72 restored=864 poses=72 retired=336$')) {
    throw "Godot batch rollback or ownership test failed. See $batchLog"
}
Invoke-LiveTrial $engine @('--path', $project) 'project'
Invoke-LiveTrial $engine (@('--path', $project, '--') + $uiOptions) 'project-ui'
Invoke-LiveTrial $engine @('--path', $project, '--', '--exercise-release') 'project-release'
Invoke-LiveTrial $engine @('--path', $project, '--', '--exercise-extensions') 'project-extensions'

$game = Join-Path $release 'LiveBody.exe'
& $engine --headless --path $project --export-release Windows $game
if ($LASTEXITCODE -ne 0) { throw 'Live project export failed' }
foreach ($file in 'LiveBody.exe', 'LiveBody.pck', 'af_godot_body.dll', 'af_godot_compiler.dll') {
    if (-not (Test-Path -LiteralPath "$release/$file" -PathType Leaf)) { throw "Missing $file" }
}
Invoke-LiveTrial $game @('--', '--expect-release') 'packaged'
Invoke-LiveTrial $game (@('--', '--expect-release') + $uiOptions) 'packaged-ui'
Invoke-LiveTrial $game @('--', '--expect-release', '--exercise-release') 'packaged-release'
Invoke-LiveTrial $game @('--', '--expect-release', '--exercise-extensions') 'packaged-extensions'
