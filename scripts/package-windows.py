"""Assemble the tested local files without shipping private build metadata or SDKs."""

from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import posixpath
import re
from tempfile import NamedTemporaryFile
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "out"
ARCHIVE = OUT / "ActionFigure-Windows-x64.zip"
RIGS = ("human", "dinosaur", "crocodile", "cheetah", "giraffe", "elephant")


def contents(godot):
    for name in ("ActionFigure.html", "index.html", "apps/studio/index.html", "README.md", "AUDIT.md", "PROGRESS.md"):
        yield ROOT / name, name
    for guide in ("docs/github-pages.md", "docs/video-mocap.md"):
        yield ROOT / guide, guide
    # The audit links to the public reference measurements. Never include source footage.
    yield ROOT / "fixtures/video/bearings.json", "fixtures/video/bearings.json"
    for extension in (".webm", ".af.json", ".glb"):
        sample = "fixtures/video/ArmRaise" + extension
        yield ROOT / sample, sample
    for extension in (".webm", ".afmotion.json", ".glb"):
        sample = "fixtures/video/Jump" + extension
        yield ROOT / sample, sample
    for name in ("ActionFigure.blend", "ActionFigure-Blender.zip"):
        yield OUT / name, name
    for name in ("LiveBody.exe", "LiveBody.pck", "af_godot_body.dll", "af_godot_compiler.dll"):
        yield godot / name, "Godot/" + name
    yield ROOT / "third_party/nlohmann/LICENSE.MIT", "Tools/nlohmann-json-LICENSE.MIT"
    yield OUT / "Godot-NOTICES.txt", "Godot/NOTICES.txt"
    yield ROOT / "hosts/godot/playback/quaternion_tracks.gd", "hosts/godot/playback/quaternion_tracks.gd"
    for folder in ("hosts/godot", "hosts/blender", "adapters/worker", "apps/desktop", "apps/audit", "apps/catch"):
        yield ROOT / folder / "README.md", folder + "/README.md"
    yield ROOT / "build/native/Release/actionfigure-lab.exe", "ActionFigure Lab.exe"
    for name in ("actionfigure", "actionfigure-arm", "actionfigure-worker",
                 "actionfigure-physics", "actionfigure-audit", "actionfigure-catch",
                 "actionfigure-scenarios"):
        yield ROOT / "build/native/Release" / (name + ".exe"), "Tools/" + name + ".exe"
    for name in ("human-ankle.aftake.json", "human-ankle.csv"):
        yield OUT / "Takes" / name, "Takes/" + name
    yield OUT / "Recovery/slow-crocodile-fish.af.json", "Recovery/slow-crocodile-fish.af.json"
    for rig in RIGS:
        for suffix in ("", "-prop"):
            recovery = f"Recovery/{rig}{suffix}.af.json"
            yield OUT / recovery, recovery
            for action in ("walk", "jump", "leap"):
                project = f"Projects/{rig}-{action}{suffix}.af.json"
                yield OUT / project, project
            for extension in (".af.json", ".glb"):
                custom = f"Custom/{rig}{suffix}{extension}"
                yield OUT / custom, custom
                walk = f"Walks/{rig}{suffix}{extension}"
                yield OUT / walk, walk
                keyed = f"KeyedWalks/{rig}{suffix}{extension}"
                yield OUT / keyed, keyed
        yield OUT / "Anatomy" / f"{rig}.af.json", f"Anatomy/{rig}.af.json"
        yield OUT / "Profiles" / f"{rig}.af.json", f"Profiles/{rig}.af.json"
        yield OUT / "Takes" / f"{rig}.aftake.json", f"Takes/{rig}.aftake.json"
        for motion in ("walk", "free", "jump", "free-jump", "leap", "free-leap",
                       "muscle", "muscle-jump", "muscle-leap",
                       "anatomy", "anatomy-jump", "anatomy-leap"):
            for suffix in ("", "-prop"):
                name = f"PhysicsExamples/{rig}-{motion}{suffix}.glb"
                yield OUT / name, name
        for suffix in ("-walk", ""):
            name = "Examples/" + rig + suffix + ".glb"
            yield OUT / name, name


def verify_guide_links(bundle):
    """Check inline Markdown file links against the archive, including exact case."""
    names = set(bundle.namelist())
    count = 0
    for guide in sorted(name for name in names if name.endswith(".md")):
        text = bundle.read(guide).decode("utf-8")
        for target in re.findall(r"\[[^\]\n]*\]\(([^)\s]+)\)", text):
            link = urlsplit(target)
            if link.scheme or link.netloc or not link.path:
                continue
            path = posixpath.normpath(posixpath.join(posixpath.dirname(guide), unquote(link.path)))
            if path not in names:
                raise ValueError(f"Missing packaged link in {guide}: {target}")
            count += 1
    print(f"Verified {count} local guide links")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--godot", type=Path, default=ROOT / "build/godot-player/live-release",
                        help="Directory with the verified Godot release exe, pck and extension")
    files = dict(contents(parser.parse_args().godot))
    for source in files:
        if not source.is_file() or source.stat().st_size == 0:
            raise FileNotFoundError(source)
    with NamedTemporaryFile(dir=OUT, delete=False) as handle:
        temp = Path(handle.name)
    try:
        with ZipFile(temp, "w", ZIP_DEFLATED) as bundle:
            bundle.writestr("START HERE.txt", (
                "Extract the entire archive. Open Godot/LiveBody.exe for Muscle Studio.\n"
                "Open Custom/human-prop.af.json for an editable example with two crest bones.\n"
                "Use Project > Create rig in Godot, or Create rig in ActionFigure.html.\n"
                "In ActionFigure.html open fixtures/video/Jump.afmotion.json to play a recording.\n"
                "Video to rig defaults to Full video and keeps up to 24 hours at the displayed sample rate. Try fixtures/video/Jump.webm.\n"
                "Track movement and Play video motion. Press F1 inside either window for help.\n"
                "Choose a jump to inspect its landing. J and L seek ten seconds. Save in-place test for Lab or Save video motion for Studio.\n"
                "In Lab press Ctrl+O for .afmotion.json. For Godot or Blender use Export GLB in the recording player.\n"
                "Try fixtures/video/Jump.glb in Godot under Project > Open baked GLB.\n"
                "For a repeating motion, switch to Walk cycle and trim to one stride.\n"
                "Try fixtures/video/ArmRaise.webm on Human, upper body, 16 samples, 100% influence, Motion from first frame off.\n"
                "Choose Editable walk keys, Track movement, Test physics and Apply & play. Save the .af.json and open it in Godot.\n"
                "The same folder has the finished project and GLB for immediate playback.\n"
                "In Studio try Muscles > Compare without this pull to see how the crest moves.\n"
                "To compare two full trials, use Review > Capture simulation A, then edit and run B.\n\n"
                "Choose Help or press F1 in Godot, ActionFigure.html and ActionFigure Lab.exe.\n"
                "Studio also accepts ? and lets you search the guides. Press Esc to return.\n"
                "In Blender with the add-on enabled, press N in the 3D Viewport and open ActionFigure > Help.\n"
                "Read README.md to pick an editor. Try Kick recovery for a worked example.\n"
                "From PowerShell in Tools, try ./actionfigure-physics.exe --help. All seven tools include examples.\n\n"
                "Use 1 to 6 for the rigs, P for the prop, and Space for playback.\n"
                "Press K to edit walk keys, timing, jump height or leap distance. Apply before switching tabs.\n"
                "Projects contains 36 editable walks, jumps and turning leaps for all four editors.\n"
                "In Godot choose Project > Open project for .af.json or Open take for .aftake.json.\n"
                "Choose Project > Export baked GLB to bake the project on the offline solver clock.\n"
                "For baked playback use Project > Open baked GLB. Press Esc to return to live.\n"
                "KeyedWalks pairs 12 editable projects for live use in all four editors with baked GLBs.\n"
                "Choose Muscles only to try up to five continuous walk cycles in any editor.\n"
                "In Open project, choose Recovery/slow-crocodile-fish.af.json. Turn on Compare and press Space.\n"
                "The other 12 Recovery projects include one chest kick a quarter of the way through five strides.\n"
                "Walks contains 12 five-stride GLBs and editable projects. Open a project in Studio or Blender.\n"
                "In Drive monitor, choose a joint. Export CSV saves the trace of all six channels.\n"
                "Try Jump or Turning leap in Muscles only. Adjust Tension scale and scrub the timeline.\n"
                "For a release, choose a prop and click Drop at apex during a jump.\n"
                "Click Open take and select Takes/human-ankle.aftake.json. Click Tick 28 to see the first limit.\n"
                "Save take keeps the motion, muscle profile, playhead, chest impulses and release.\n"
                "In a walk, click Open profile and select the matching file in Profiles.\n"
                "Try Load anatomy in any editor to fit the example muscle groups. Estimate adjusts the force.\n"
                "Anatomy contains the six profiles used to bake the anatomy clips.\n"
                "Watch the edited side pull, then relax. Each file also opens in ActionFigure.html.\n\n"
                "Open ActionFigure Lab.exe for native Windows physics.\n"
                "Press Space to play. Try Jump, Leap and the prop buttons. Export trial CSV saves joint data.\n"
                "On a walk, press K to edit a pose key, Enter to apply and Ctrl+E to export the GLB.\n"
                "Press M, open Drive and select Run with muscles if needed. Use Monitor and Export joint CSV.\n\n"
                "For bone editing and GLB export open ActionFigure.html offline in Chrome or Edge.\n"
                "Choose Muscles in Studio or press M in Lab to edit and exchange muscle profiles.\n"
                "The Physics tab runs full-body trials. Mechanics lab has five interactive experiments.\n"
                "Drag a bone to pose. Save writes an editable project. Export GLB bakes a clip.\n\n"
                "ActionFigure.blend opens directly in Blender 4.5. Choose a scene for each example.\n"
                "The optional Blender add-on is ActionFigure-Blender.zip. Leave that ZIP intact.\n"
                "For direct worker generation select Tools/actionfigure-worker.exe.\n"
                "For direct physical trials select Tools/actionfigure-physics.exe.\n"
                "Use Refresh Drive in Blender to inspect a joint or grip and export its CSV.\n"
                "Examples contains six walk clips and six acting clips.\n"
                "PhysicsExamples has 144 trials. Look for muscle, muscle-jump or\n"
                "muscle-leap for tension-only motion. The free clips use motors without a guide.\n"
                "Anatomy clips add the timed left knee pull. Each example has a version with a prop.\n"
                "For plain Godot Node3D playback see hosts/godot/README.md.\n"
                "The native Windows tools use the x64 Visual C++ runtime.\n"
                "Source and developer instructions are at https://github.com/RishabhRathi-Dev/ActionFigure\n"
            ))
            for source, name in files.items():
                bundle.write(source, name)
        with ZipFile(temp) as bundle:
            if bundle.testzip() is not None or set(bundle.namelist()) != {*files.values(), "START HERE.txt"}:
                raise RuntimeError("Incomplete or corrupt archive")
            verify_guide_links(bundle)
            for source, name in files.items():
                if source.read_bytes() != bundle.read(name):
                    raise RuntimeError(f"Package differs from {source}")
        temp.replace(ARCHIVE)
        digest = sha256()
        with ARCHIVE.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        ARCHIVE.with_suffix(".zip.sha256").write_text(
            f"{digest.hexdigest()}  {ARCHIVE.name}\n", encoding="ascii")
        print(f"Verified {len(files) + 1} entries in {ARCHIVE}")
    finally:
        temp.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
