# Exercise a freshly built local archive independently of build-tree assets.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath "$PSScriptRoot/..").Path
$archive = Join-Path $root 'out/ActionFigure-Windows-x64.zip'
$hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
if ((Get-Content -LiteralPath "$archive.sha256" -Raw).Trim() -cne "$hash  ActionFigure-Windows-x64.zip") {
    throw 'Windows archive checksum mismatch.'
}
$folder = Join-Path $root "build/package-check/$hash"
if (Test-Path -LiteralPath $folder) { $folder += "-" + [guid]::NewGuid().ToString('N') }
[IO.Compression.ZipFile]::ExtractToDirectory($archive, $folder)
$addon = [IO.Compression.ZipFile]::OpenRead((Join-Path $folder 'ActionFigure-Blender.zip'))
try {
    if (-not $addon.GetEntry('actionfigure_glb/help.py')) { throw 'Missing Blender Help module' }
} finally {
    $addon.Dispose()
}
foreach ($name in 'actionfigure', 'actionfigure-arm', 'actionfigure-worker', 'actionfigure-physics',
                  'actionfigure-audit', 'actionfigure-catch', 'actionfigure-scenarios') {
    $usage = & "$folder/Tools/$name.exe" --help | Out-String
    if ($LASTEXITCODE -ne 0 -or -not $usage.StartsWith("Usage: $name") -or -not $usage.Contains("./$name")) {
        throw "Missing command-line help or example in $name"
    }
}
$game = Join-Path $folder 'Godot/LiveBody.exe'
$profiles = (Join-Path $folder 'Profiles').Replace('\', '/')
$takes = (Join-Path $folder 'Takes').Replace('\', '/')
$live = & $game --headless --quit-after 600 --fixed-fps 250 --log-file "$folder/live.log" -- --expect-release | Out-String
if ($LASTEXITCODE -ne 0 -or $live -notmatch 'AF_WALKS_OK variants=24 steps=9040' -or
    $live -notmatch 'AF_FLIGHT_OK variants=48 steps=17280' -or
    $live -notmatch 'AF_LANDING_OK variants=24 steps=3324' -or $live -notmatch 'AF_LIVE_OK ticks=270 replayed=246') {
    throw "Godot motion check failed. See $folder/live.log"
}
$baked = $folder.Replace('\', '/')
$ui = & $game --headless --quit-after 600 --fixed-fps 250 --log-file "$folder/ui.log" -- --expect-release --exercise-ui "--profiles-dir=$profiles" "--takes-dir=$takes" "--baked-dir=$baked" | Out-String
if ($LASTEXITCODE -ne 0 -or $ui -notmatch 'AF_PROFILES_OK variants=6 steps=2260' -or
    $ui -notmatch 'AF_ANATOMY_OK variants=36 regions=89 steps=16484 ' -or
    $ui -notmatch 'AF_GLB_EXPORT_OK variants=12 clips=60 ' -or
    $ui -notmatch 'AF_AIR_EDITOR_OK variants=24 releases=12 ' -or
    $ui -notmatch 'AF_WALK_KICK_OK variants=12' -or
    $ui -notmatch 'AF_WALK_EDITOR_OK variants=12' -or
    $ui -notmatch 'AF_HELP_OK topics=10' -or
    $ui -notmatch 'AF_DESIGNER_OK bases=6' -or
    $ui -notmatch 'AF_CUSTOM_LIVE_OK variants=12 flights=24' -or
    $ui -notmatch 'AF_CUSTOM_COMPARE_OK variants=12 frames=1452 ' -or
    $ui -notmatch 'AF_CUSTOM_BAKES_OK variants=12 frames=1452' -or
    $ui -notmatch 'AF_SLOW_COMPARE_OK variants=2' -or
    $ui -notmatch 'AF_LIVE_KEYS_OK variants=12 frames=1452 ' -or
    $ui -notmatch 'AF_BAKED_KEYS_OK variants=12' -or
    $ui -notmatch 'AF_BAKED_OK clips=156 frames=24636 points=907426 ' -or
    $ui -notmatch 'AF_PROJECTS_OK variants=108 cycles=5' -or
    $ui -notmatch 'AF_EDIT_ROLLBACK_OK variants=12' -or
    $ui -notmatch 'AF_CONTINUOUS_OK variants=12 cycles=5 ticks=22600' -or
    $ui -notmatch 'AF_TRACE_OK variants=36' -or
    $ui -notmatch 'AF_CONDITION_OK variants=36' -or
    $ui -notmatch 'AF_MUSCLE_TAKES_OK variants=36 steps=16484' -or
    $ui -notmatch 'AF_STAGE_OK binds=36 meshes=2 peak_nodes=\d+' -or
    $ui -notmatch 'AF_TAKES_OK variants=72 steps=29644' -or $ui -notmatch 'AF_EXAMPLE_TAKES_OK variants=7 trace_rows=270' -or
    $ui -notmatch 'AF_RECOVERY_OK variants=48 steps=23928 ' -or $ui -notmatch 'AF_STUDIO_OK variants=72') {
    throw "Godot profile check failed. See $folder/ui.log"
}
$handoff = & $game --headless --quit-after 600 --fixed-fps 250 --log-file "$folder/handoff.log" -- --expect-release --exercise-release | Out-String
if ($LASTEXITCODE -ne 0 -or $handoff -notmatch 'AF_RELEASE_OK variants=24 contacts=24 muscle_only=12 ') {
    throw "Godot handoff failed. See $folder/handoff.log"
}
$extras = & $game --headless --quit-after 600 --fixed-fps 250 --log-file "$folder/extras.log" -- --expect-release --exercise-extensions | Out-String
if ($LASTEXITCODE -ne 0 -or $extras -notmatch 'AF_ENSEMBLE_OK bodies=72 frames=600 steps=46176 [^\r\n]* tasks=[1-8] serial_checks=36 rollback=1 ' -or
    $extras -notmatch 'AF_MUSCLE_ENSEMBLE_OK bodies=72 frames=600 steps=46176 [^\r\n]* tasks=[1-8] serial_checks=36 rollback=1 ' -or
    $extras -notmatch 'AF_MUSCLE_CORRECTION_OK variants=36 delay=12 replayed=612 compared=16052 duplicates=36 releases=12 ' -or
    $extras -notmatch 'AF_MUSCLE_ELASTIC_OK pairs=18 ticks=8242 ' -or
    $extras -notmatch 'AF_LOCOMOTION_OK variants=36 cycles=5 ' -or
    $extras -notmatch 'AF_CORRECTION_OK variants=36 delay=12 ' -or $extras -notmatch 'AF_ELASTIC_OK pairs=18 ') {
    throw "Godot extension checks failed. See $folder/extras.log"
}
# Reject an old example that still fits muscles in the loaded posture.
$ankle = Get-Content -LiteralPath "$folder/Takes/human-ankle.aftake.json" -Raw | ConvertFrom-Json
$neutral = & "$folder/Tools/actionfigure-physics.exe" human --presets | Out-String | ConvertFrom-Json
$bytes = [Convert]::FromHexString($ankle.values_f64le)
if ($LASTEXITCODE -ne 0 -or $neutral.muscles.Count -ne 9 -or $bytes.Length -ne 14 * 8 * $neutral.muscles.Count) {
    throw 'Incomplete weak ankle take'
}
for ($i = 0; $i -lt $neutral.muscles.Count; ++$i) {
    $rest = [BitConverter]::ToDouble($bytes, (14 * $i + 8) * 8)
    if ($ankle.names[$i] -cne $neutral.muscles[$i].name -or
        -not ([Math]::Abs($rest - $neutral.muscles[$i].restLength) -lt 1e-10)) {
        throw "Weak ankle example has a stale neutral fit at route $i"
    }
}
$matrix = & "$folder/Tools/actionfigure-physics.exe" --matrix
if ($LASTEXITCODE -ne 0 -or $matrix.Count -ne 37) { throw 'Incomplete physical trial matrix' }
$muscles = & "$folder/Tools/actionfigure-physics.exe" --matrix --muscles
if ($LASTEXITCODE -ne 0 -or $muscles.Count -ne 37) { throw 'Incomplete muscle trial matrix' }
if (@(Get-ChildItem -LiteralPath "$folder/PhysicsExamples" -File -Filter '*.glb').Count -ne 144) {
    throw 'Missing physical examples'
}
foreach ($rig in 'human', 'dinosaur', 'crocodile', 'cheetah', 'giraffe', 'elephant') {
    foreach ($suffix in '', '-prop') {
        foreach ($motion in 'walk', 'jump', 'leap') {
            $example = Join-Path $folder "Projects/$rig-$motion$suffix.af.json"
            $export = Join-Path $folder "check-$rig-$motion$suffix.glb"
            & "$folder/Tools/actionfigure-physics.exe" --project $example --glb $export
            if ($LASTEXITCODE -ne 0 -or (Get-Item -LiteralPath $export).Length -lt 28) {
                throw "GLB export failed for $rig-$motion$suffix"
            }
            $rows = & "$folder/Tools/actionfigure-physics.exe" --project $example --trace 5
            if ($LASTEXITCODE -ne 0 -or $rows.Count -ne 121) {
                throw "Project replay failed for $rig-$motion$suffix"
            }
        }
        $custom = Join-Path $folder "Custom/$rig$suffix"
        $rows = & "$folder/Tools/actionfigure-physics.exe" --project "$custom.af.json" --trace 5
        if ($LASTEXITCODE -ne 0 -or $rows.Count -ne 121 -or (Get-Item -LiteralPath "$custom.glb").Length -lt 28) {
            throw "Custom project replay failed for $rig$suffix"
        }
        $recovery = Join-Path $folder "Recovery/$rig$suffix.af.json"
        $push = Get-Content -LiteralPath $recovery -Raw | ConvertFrom-Json
        $expected = if ($suffix) { -0.1 } else { 0.1 }
        $rows = & "$folder/Tools/actionfigure-physics.exe" --project $recovery --trace 5
        if ($LASTEXITCODE -ne 0 -or $rows.Count -ne 601 -or $push.acting -ne [bool]$suffix -or
            $push.physics.kick -ne $expected -or $push.physics.assisted -or -not $push.physics.muscleOnly) {
            throw "Invalid recovery example for $rig$suffix"
        }
        $keys = Join-Path $folder "KeyedWalks/$rig$suffix.af.json"
        $rows = & "$folder/Tools/actionfigure-physics.exe" --project $keys --trace 7
        if ($LASTEXITCODE -ne 0 -or $rows.Count -ne 121) {
            throw "Keyed walk failed for $rig$suffix"
        }
        $walk = Join-Path $folder "Walks/$rig$suffix"
        $take = Get-Content -LiteralPath "$walk.af.json" -Raw | ConvertFrom-Json
        if ($take.physics.cycles -ne 5 -or $take.acting -ne [bool]$suffix -or
            -not (Test-Path -LiteralPath "$walk.glb" -PathType Leaf)) {
            throw "Missing continuous walk $walk"
        }
    }
    $profile = Join-Path $folder "Anatomy/$rig.af.json"
    $saved = Get-Content -LiteralPath $profile -Raw | ConvertFrom-Json
    $preset = & "$folder/Tools/actionfigure-physics.exe" $rig --presets --anatomy | Out-String | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $preset.muscles.Count -lt 13 -or $saved.muscles.Count -ne $preset.muscles.Count -or
        $saved.version -ne 1 -or $saved.species -ne $preset.species -or $saved.physics.muscleOnly -ne $true -or
        $saved.physics.assisted -ne $false -or $saved.physics.movement -ne 0 -or $saved.acting -ne $true) {
        throw "Missing or invalid $rig anatomy"
    }
    for ($i = 0; $i -lt $preset.muscles.Count; ++$i) {
        $a = $saved.muscles[$i]
        $b = $preset.muscles[$i]
        if ($a.name -cne $b.name) { throw "Unexpected $rig muscle $i" }
        foreach ($key in 'origin', 'insertion', 'guide') {
            if ($a.$key.joint -ne $b.$key.joint -or $a.$key.fraction -ne $b.$key.fraction) {
                throw "$rig muscle $i differs at $key"
            }
        }
        foreach ($key in 'capacity', 'restLength', 'stiffness', 'damping', 'activationTime',
                         'excitation', 'onset', 'release') {
            $tolerance = if ($key -eq 'capacity') { 1e-8 } else { 1e-10 }
            if ($null -eq $a.$key -or [Math]::Abs($a.$key - $b.$key) -gt $tolerance) {
                throw "$rig muscle $i differs at $key"
            }
        }
    }
    & "$folder/Tools/actionfigure-physics.exe" $rig walk --prop --muscles --profile $profile | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Cannot run $rig profile from the package" }
    $trace = & "$folder/Tools/actionfigure-physics.exe" $rig walk --prop --muscles --cycles 5 --profile $profile --trace 5
    if ($LASTEXITCODE -ne 0 -or $trace.Count -ne 601 -or
        $trace[0].Split(',').Length -ne 19 -or $trace[-1] -notlike "$($saved.species),0,1,5,600,*") {
        throw "Incomplete five-stride joint trace for $rig"
    }
}
$slow = Join-Path $folder 'Recovery/slow-crocodile-fish.af.json'
$fixture = Join-Path $root 'fixtures/walk/crocodile-fish.af.json'
$rows = & "$folder/Tools/actionfigure-physics.exe" --project $slow --trace 5
if ($LASTEXITCODE -ne 0 -or $rows.Count -ne 361 -or
    (Get-FileHash -LiteralPath $slow).Hash -ne (Get-FileHash -LiteralPath $fixture).Hash) {
    throw 'The original three-stride crocodile comparison failed'
}
& "$folder/ActionFigure Lab.exe" --smoke "$folder/native-views" | Out-String | Write-Host
if ($LASTEXITCODE -ne 0 -or @(Get-ChildItem -LiteralPath "$folder/native-views" -File -Filter '*.png').Count -ne 36) {
    throw 'Physics Lab rendering check failed'
}
if (@(Get-ChildItem -LiteralPath "$folder/native-views/editor" -File -Filter 'help-*.png').Count -ne 11) {
    throw 'Physics Lab Help did not render all 11 topics'
}
Push-Location -LiteralPath $root
try {
    node tests/browser.mjs $folder
    if ($LASTEXITCODE -ne 0) { throw 'Offline Studio regression failed' }
    node tests/capture-ui.mjs --markers $folder
    if ($LASTEXITCODE -ne 0) { throw 'Offline video capture regression failed' }
} finally {
    Pop-Location
}
Write-Output "Verified extracted Windows package $hash"
