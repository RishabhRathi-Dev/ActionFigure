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
$game = Join-Path $folder 'Godot/LiveBody.exe'
$profiles = (Join-Path $folder 'Profiles').Replace('\', '/')
$takes = (Join-Path $folder 'Takes').Replace('\', '/')
$live = & $game --headless --quit-after 600 --fixed-fps 250 --log-file "$folder/live.log" -- --expect-release | Out-String
if ($LASTEXITCODE -ne 0 -or $live -notmatch 'AF_WALKS_OK variants=24 steps=9040' -or
    $live -notmatch 'AF_FLIGHT_OK variants=48 steps=17280' -or
    $live -notmatch 'AF_LANDING_OK variants=24 steps=3324' -or $live -notmatch 'AF_LIVE_OK ticks=270 replayed=246') {
    throw "Godot motion check failed. See $folder/live.log"
}
$ui = & $game --headless --quit-after 600 --fixed-fps 250 --log-file "$folder/ui.log" -- --expect-release --exercise-ui "--profiles-dir=$profiles" "--takes-dir=$takes" | Out-String
if ($LASTEXITCODE -ne 0 -or $ui -notmatch 'AF_PROFILES_OK variants=6 steps=2260' -or
    $ui -notmatch 'AF_CONDITION_OK variants=36' -or
    $ui -notmatch 'AF_MUSCLE_TAKES_OK variants=36 steps=16484' -or
    $ui -notmatch 'AF_TAKES_OK variants=72 steps=29644' -or $ui -notmatch 'AF_EXAMPLE_TAKES_OK variants=6' -or
    $ui -notmatch 'AF_RECOVERY_OK variants=48 steps=23928 ' -or $ui -notmatch 'AF_STUDIO_OK variants=72') {
    throw "Godot profile check failed. See $folder/ui.log"
}
$handoff = & $game --headless --quit-after 600 --fixed-fps 250 --log-file "$folder/handoff.log" -- --expect-release --exercise-release | Out-String
if ($LASTEXITCODE -ne 0 -or $handoff -notmatch 'AF_RELEASE_OK variants=12 contacts=12 ') {
    throw "Godot handoff failed. See $folder/handoff.log"
}
$extras = & $game --headless --quit-after 600 --fixed-fps 250 --log-file "$folder/extras.log" -- --expect-release --exercise-extensions | Out-String
if ($LASTEXITCODE -ne 0 -or $extras -notmatch 'AF_ENSEMBLE_OK bodies=72 frames=600 ' -or
    $extras -notmatch 'AF_LOCOMOTION_OK variants=36 cycles=5 ' -or
    $extras -notmatch 'AF_CORRECTION_OK variants=36 delay=12 ' -or $extras -notmatch 'AF_ELASTIC_OK pairs=18 ') {
    throw "Godot extension checks failed. See $folder/extras.log"
}
$matrix = & "$folder/Tools/actionfigure-physics.exe" --matrix
if ($LASTEXITCODE -ne 0 -or $matrix.Count -ne 37) { throw 'Incomplete physical trial matrix' }
& "$folder/ActionFigure Lab.exe" --smoke "$folder/native-views" | Out-String | Write-Host
if ($LASTEXITCODE -ne 0 -or @(Get-ChildItem -LiteralPath "$folder/native-views" -File -Filter '*.png').Count -ne 36) {
    throw 'Physics Lab rendering check failed'
}
Push-Location -LiteralPath $root
try {
    node tests/browser.mjs $folder
    if ($LASTEXITCODE -ne 0) { throw 'Offline Studio regression failed' }
} finally {
    Pop-Location
}
Write-Output "Verified extracted Windows package $hash"
