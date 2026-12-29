"""Create a self-contained Blender add-on ZIP from the Python sources."""

from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / "hosts" / "blender" / "actionfigure_glb"
ARCHIVE = ROOT / "out" / "ActionFigure-Blender.zip"


def main():
    ARCHIVE.parent.mkdir(parents=True, exist_ok=True)
    files = []
    for name in ("__init__.py", "reader.py", "contact.py", "worker.py", "muscles.py", "help.py"):
        path = MODULE / name
        code = path.read_text(encoding="utf-8").replace("\r\n", "\n")
        compile(code, str(path), "exec")
        files.append((f"{MODULE.name}/{name}", code))
    with ZipFile(ARCHIVE, "w") as package:
        for name, code in files:
            package.writestr(ZipInfo(name), code, compress_type=ZIP_DEFLATED)
    print(ARCHIVE)


if __name__ == "__main__":
    main()
