"""Run from the repository root with Python 3.9+, CMake 3.23+, Ninja and C++20.

    python scripts/verify-architecture.py

Use an x64 developer shell on Windows. Each run gets clean build trees.
"""
import json
from pathlib import Path
import re
from subprocess import run
from tempfile import TemporaryDirectory

ROOT = Path.cwd()
# Target, module directory, public dependencies and implementation dependencies.
MODULES = {
    "af_math": ("core/math", "", ""),
    "af_model": ("core/model", "af_math", ""),
    "af_kinematics": ("core/kinematics", "af_math af_model", ""),
    "af_planning": ("core/planning", "af_model", "af_kinematics af_math"),
    "af_simulation": ("core/simulation", "af_model", "af_math af_kinematics"),
    "af_authoring": ("application/authoring", "af_model", "af_planning af_kinematics"),
    "af_runtime": ("application/runtime", "af_model", "af_simulation af_kinematics"),
    "af_worker": ("adapters/worker", "af_model", "af_planning"),
    "af_preview": ("adapters/preview", "af_authoring", "af_runtime af_simulation af_planning"),
    "af_csv": ("adapters/files", "af_preview", ""),
    "actionfigure_runtime": ("adapters/runtime", "", "af_runtime"),
}
BRANCHES = {
    # Executable, required archive, owning adapter available in this build.
    "runtime": ("actionfigure-arm", "af_simulation", "actionfigure_runtime"),
    "authoring": ("af_authoring_tests", "af_planning", "af_worker"),
}


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def reachable(target, scope="public"):
    """Consumers see public headers. Implementations add private headers.
    The final link can also carry implementation dependencies recursively.
    """
    allowed = {target}
    _, public, internal = MODULES[target]
    for name in public.split() + (internal.split() if scope != "public" else []):
        allowed.update(reachable(name, "link" if scope == "link" else "public"))
    return allowed


def headers_and_includes():
    published = {p.parent.relative_to(ROOT).as_posix() for d in ("core", "application", "adapters")
                 for p in (ROOT / d).glob("*/include")}
    expected = {d for d, _, _ in MODULES.values()}
    check(published == expected, f"Update module policy for {published ^ expected}")
    headers = {}
    for target, (directory, _, _) in MODULES.items():
        folder = ROOT / directory / "include"
        for file in sorted(folder.rglob("*")):
            if file.is_file():
                name = file.relative_to(folder).as_posix()
                check(name not in headers, f"Duplicate header {name}")
                headers[name] = target

    for target, (directory, _, _) in MODULES.items():
        for file in (ROOT / directory).rglob("*"):
            if file.suffix not in (".cpp", ".cc", ".cxx", ".h", ".hpp", ".hxx", ".inl"):
                continue
            private = "include" not in file.relative_to(ROOT / directory).parts
            allowed = reachable(target, "private" if private else "public")
            for number, line in enumerate(file.read_text(encoding="utf-8").splitlines(), 1):
                inc = re.match(r'^\s*#\s*include\s*([<"])([^>"]+)', line)
                if not inc:
                    check(not re.match(r'^\s*#\s*include\b', line),
                          f"{file.relative_to(ROOT)}:{number} use a literal include")
                    continue
                delimiter, name = inc.groups()
                if name.startswith("af/"):
                    ok = headers.get(name) in allowed
                elif delimiter == '"':
                    ok = private and Path(name).name == name and (file.parent / name).is_file()
                else:
                    ok = re.fullmatch(r'\w+(?:\.h)?', name) or (
                        target == "af_csv" and private and name == "nlohmann/json.hpp")
                check(ok, f"{file.relative_to(ROOT)}:{number} disallowed include {name}")
    return headers


def write_consumer(source, headers):
    lines = [
        "cmake_minimum_required(VERSION 3.23)",
        "project(Architecture LANGUAGES CXX)",
        "set(CMAKE_CXX_EXTENSIONS OFF)",
        'add_subdirectory("' + ROOT.as_posix() + '" af)',
        "if(AF_BUILD_RUNTIME AND AF_BUILD_AUTHORING)",
    ]
    # A header may compile in isolation and still redeclare another
    # module's public type. Compile the whole surface in one TU too.
    (source / "together.cpp").write_text(
        "".join(f"#include <{name}>\n" for name in sorted(headers)), encoding="utf-8")
    lines += ["add_library(combined_headers OBJECT together.cpp)",
              f"target_link_libraries(combined_headers PRIVATE {' '.join(MODULES)})"]
    for target in MODULES:
        files = []
        for name, owner in headers.items():
            if owner == target:
                file = source / (target + f"_{len(files)}.cpp")
                file.write_text(f"#include <{name}>\n", encoding="utf-8")
                files.append(file.name)
        lines += [f"add_library(check_{target} OBJECT {' '.join(files)})",
                  f"target_link_libraries(check_{target} PRIVATE {target})"]
    lines.append("""else()
  if(MSVC)
    set(flag "/MAP:")
  elseif(APPLE)
    set(flag "-map,")
  else()
    set(flag "-Map,")
  endif()
  target_link_options(${PROBE} PRIVATE "LINKER:${flag}${CMAKE_BINARY_DIR}/probe.map")
endif()""")
    (source / "CMakeLists.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")


def graph(build, branch):
    reply = build / ".cmake/api/v1/reply"

    def load(name):
        return json.loads((reply / name).read_text(encoding="utf-8"))

    index = load(next(reply.glob("index-*.json")))
    config, = load(index["reply"]["codemodel-v2"]["jsonFile"])["configurations"]
    entries = config["targets"] + config.get("abstractTargets", [])
    targets = {t["id"]: t["name"] for t in entries}
    present = set(targets.values())
    if branch in BRANCHES:
        probe, _, adapter = BRANCHES[branch]
        missing = {probe, adapter} - present
        check(not missing, f"{branch} build missing {missing}")
        allowed = reachable(f"af_{branch}", "link") | {adapter}
        leaked = (present & MODULES.keys()) - allowed
        check(not leaked, f"{branch} build contains {leaked}")
    else:
        # Older CMake omits header-only interface libraries from the codemodel.
        missing = set(MODULES) - present - {"af_math"}
        check(not missing, f"Missing libraries {missing}")
    for item in entries:
        name = item["name"]
        if name not in MODULES and not name.startswith("check_"):
            continue
        info = load(item["jsonFile"])
        target = name.removeprefix("check_")
        directory, public, private = MODULES[target]
        if name == target:
            # CMake 4.3+ exposes direct edges as well as the generated graph.
            direct = set(public.split())
            for key in ("interfaceCompileDependencies", "compileDependencies"):
                deps = {targets[d["id"]] for d in info.get(key, [])}
                check(deps <= direct, f"{target} forbidden {key} {deps - direct}")
                direct.update(private.split())
            for row in info.get("sources", []):
                path = Path(row["path"])
                check(path.is_relative_to(ROOT / directory), f"{target} compiles {path}")
        allowed = reachable(target, "link")
        linked = {targets[d["id"]] for d in info.get("dependencies", [])}
        check(linked <= allowed, f"{name} has forbidden build dependencies {linked - allowed}")
        visible = reachable(target, "private" if name == target else "public")
        paths = {ROOT / MODULES[m][0] / "include" for m in visible}
        if name == "af_csv":
            paths.add(ROOT / "third_party")
        for group in info.get("compileGroups", []):
            includes = {Path(i["path"]) for i in group.get("includes", [])}
            check(includes <= paths, f"{name} leaks include paths {includes - paths}")


def verify(source, branch):
    build = source / branch
    query = build / ".cmake/api/v1/query"
    query.mkdir(parents=True)
    (query / "codemodel-v2").touch()
    options = []
    if branch in BRANCHES:
        probe = BRANCHES[branch][0]
        other = "AUTHORING" if branch == "runtime" else "RUNTIME"
        options = [f"-DAF_BUILD_{other}=OFF", f"-DPROBE={probe}"]
    run(["cmake", "-G", "Ninja", "-S", source, "-B", build, "-DCMAKE_BUILD_TYPE=Release",
         "-DCMAKE_TRY_COMPILE_CONFIGURATION=Release", *options], check=True)
    graph(build, branch)
    command = ["cmake", "--build", build, "--parallel", "2"]
    if not options:
        run(command + ["--target", "combined_headers", *("check_" + m for m in MODULES)], check=True)
        return
    run(command, check=True)
    run(["ctest", "--test-dir", build / "af", "--output-on-failure", "--no-tests=error"], check=True)
    inspect_map(branch, (build / "probe.map").read_text(encoding="utf-8", errors="replace"))


def inspect_map(branch, data):
    probe, archive, _ = BRANCHES[branch]
    # MSVC archive:object, GNU/Apple libarchive.a, and clang-cl archive.lib.
    linked = set(re.findall(r"\b(?:lib)?(af_\w+|actionfigure_runtime)(?=:|\.(?:lib|a)\b)", data))
    required = {f"af_{branch}", archive}
    allowed = reachable(f"af_{branch}", "link")
    check(required <= linked, f"{probe} missing archives {required - linked}")
    check(linked <= allowed, f"{probe} unexpectedly linked {linked - allowed}")
    print(f"{probe} map {sorted(linked)}", flush=True)


if __name__ == "__main__":
    check((ROOT / "CMakeLists.txt").is_file(), "Run from the ActionFigure repository root")
    headers = headers_and_includes()
    (ROOT / "build").mkdir(exist_ok=True)
    with TemporaryDirectory(dir=ROOT / "build", prefix="architecture-") as temp:
        source = Path(temp)
        write_consumer(source, headers)
        for branch in ("combined", *BRANCHES):
            verify(source, branch)
    print(f"Verified {len(headers)} headers, {len(MODULES)} libraries and both isolated builds.")
