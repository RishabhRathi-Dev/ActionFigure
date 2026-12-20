"""Assemble the tested local files without shipping private build metadata or SDKs."""

from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "out"
ARCHIVE = OUT / "ActionFigure-Windows-x64.zip"
RIGS = ("human", "dinosaur", "crocodile", "cheetah", "giraffe", "elephant")


def contents():
    for name in ("ActionFigure.html", "README.md", "PROGRESS.md"):
        yield ROOT / name, name
    for name in ("ActionFigure.blend", "ActionFigure-Blender.zip"):
        yield OUT / name, name
    for folder in ("hosts/blender", "adapters/worker", "apps/desktop", "apps/audit", "apps/catch"):
        yield ROOT / folder / "README.md", folder + "/README.md"
    yield ROOT / "build/native/Release/actionfigure-lab.exe", "ActionFigure Lab.exe"
    for name in ("actionfigure", "actionfigure-arm", "actionfigure-worker",
                 "actionfigure-physics", "actionfigure-audit", "actionfigure-catch",
                 "actionfigure-scenarios"):
        yield ROOT / "build/native/Release" / (name + ".exe"), "Tools/" + name + ".exe"
    for rig in RIGS:
        for motion in ("walk", "jump", "leap"):
            for suffix in ("", "-prop"):
                name = f"PhysicsExamples/{rig}-{motion}{suffix}.glb"
                yield OUT / name, name
        for suffix in ("-walk", ""):
            name = "Examples/" + rig + suffix + ".glb"
            yield OUT / name, name


def main():
    files = dict(contents())
    for source in files:
        if not source.is_file() or source.stat().st_size == 0:
            raise FileNotFoundError(source)
    with NamedTemporaryFile(dir=OUT, delete=False) as handle:
        temp = Path(handle.name)
    try:
        with ZipFile(temp, "w", ZIP_DEFLATED) as bundle:
            bundle.writestr("START HERE.txt", (
                "Extract the archive. Open ActionFigure Lab.exe for native Windows physics.\n"
                "Press Space to play. Try Jump, Leap and the prop buttons. Export trial CSV saves joint data.\n\n"
                "For bone editing and GLB export open ActionFigure.html offline in Chrome or Edge.\n"
                "The Physics tab runs full-body trials. Mechanics lab has five interactive experiments.\n"
                "Drag a bone to pose. Save writes an editable project. Export GLB bakes a clip.\n\n"
                "ActionFigure.blend opens directly in Blender 4.5. Choose a scene for each example.\n"
                "The optional Blender add-on is ActionFigure-Blender.zip. Leave that ZIP intact.\n"
                "For direct worker generation select Tools/actionfigure-worker.exe.\n"
                "For direct physical trials select Tools/actionfigure-physics.exe.\n"
                "Examples contains six walk clips and six acting clips.\n"
                "PhysicsExamples contains all 36 physical clips with root travel.\n"
                "The native Windows tools use the x64 Visual C++ runtime.\n"
                "Source and developer instructions are at https://github.com/RishabhRathi-Dev/ActionFigure\n"
            ))
            for source, name in files.items():
                bundle.write(source, name)
        with ZipFile(temp) as bundle:
            if bundle.testzip() is not None or set(bundle.namelist()) != {*files.values(), "START HERE.txt"}:
                raise RuntimeError("Incomplete or corrupt archive")
            for source, name in files.items():
                if source.read_bytes() != bundle.read(name):
                    raise RuntimeError(f"Package differs from {source}")
        temp.replace(ARCHIVE)
        print(f"Verified {len(files) + 1} entries in {ARCHIVE}")
    finally:
        temp.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
