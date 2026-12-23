#!/usr/bin/env python3
"""Stage the verified Apple-Silicon offline Liquid worksheet worker; never downloads or runs it."""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

WORKER_SOURCE = Path(__file__).resolve().parent.parent / "LocalModels/liquid-desktop"
VERSION = "3.12.12"
MIN_MACOS = "27.0"
IDENTITY_SHA = "308ea3199c46fc9ccb93274fb96839d01e714cc53ebce0f6546364ce0fbc2dad"
PYTHON_PINS = {
    "bin/python3.12": "71075bad123652e54e536b2b1de640a17b75f21ff4ed25fbdbf3562485975afb",
    "lib/libpython3.12.dylib": "c9ce25fc4c273755b992c0fd3f28fea6c39dbcf9edf2c7cf84d0b00272fd3ac0",
    "lib/python3.12/encodings/__init__.py": "78c4744d407690f321565488710b5aaf6486b5afa8d185637aa1e7633ab59cd8",
}
MLX_PINS = {
    "mlx/core.cpython-312-darwin.so": "f84ca1700de756a3abf3b5f8587915b47ae205beaf7ee36c8153782c784afbe1",
    "mlx/lib/libmlx.dylib": "0b8158bf29ecac60049f9163dda9537aab10d6fd8aa3d7614c646c3e6f810750",
    "mlx/lib/libjaccl.dylib": "94b91ccb496760bf0f72e0a8f766fadd020c2772ca8fc93105b1620f015fb11d",
    "mlx/lib/mlx.metallib": "5871f53317992c3c325c9079cecb9554bf4fe25c8060b1aa42ca847ddd8b747e",
}
GIB = 1024**3


def require(check: bool, message: str) -> None:
    if not check:
        raise ValueError(message)


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def exact(path: Path, expected: str) -> None:
    require(path.is_file() and not path.is_symlink(), f"missing or non-regular pinned file: {path.name}")
    require(digest(path) == expected, f"pin mismatch: {path.name}")


def command(args: list[str], **kwargs: object) -> str:
    return subprocess.check_output(args, text=True, **kwargs)


def clone(source: Path, dest: Path) -> None:
    # Never fall back to a symlink or non-private data path. macOS cp -c requests
    # APFS copy-on-write and falls back to an ordinary copy when necessary.
    subprocess.run(["/bin/cp", "-cRP", str(source), str(dest)], check=True)


def package_versions(sites: Path) -> dict[str, str]:
    result: dict[str, str] = {}
    for dist in importlib.metadata.distributions(path=[str(sites)]):
        name = re.sub(r"[-_.]+", "-", dist.metadata["Name"]).lower()
        require(name not in result, f"duplicate installed package: {name}")
        result[name] = dist.version
    return dict(sorted(result.items()))


def safe_links(root: Path) -> None:
    for path in root.rglob("*"):
        if path.is_symlink():
            relative = path.relative_to(root)
            target = Path(os.readlink(path))
            require(not target.is_absolute(), f"absolute symlink: {relative}")
            require(path.resolve().is_relative_to(root) and path.exists(), f"escaping or broken symlink: {relative}")
        else:
            require(path.is_file() or path.is_dir(), f"unsupported packaged node: {path.relative_to(root)}")


def remove_unused_build_rpaths(sites: Path) -> list[str]:
    planned = {
        "scipy/linalg/_fblas.cpython-312-darwin.so": (
            "/opt/homebrew/Cellar/gcc@13/13.4.0/lib/gcc/13/gcc/aarch64-apple-darwin23/13",
            "/opt/homebrew/Cellar/gcc@13/13.4.0/lib/gcc/13/gcc",
            "/opt/homebrew/Cellar/gcc@13/13.4.0/lib/gcc/13",
        ),
        "PIL/.dylibs/libjpeg.62.4.0.dylib": ("/Users/runner/work/Pillow/Pillow/build/deps/darwin/lib",),
    }
    mutated = []
    for relative, obsolete in planned.items():
        path = sites / relative
        if not path.is_file():
            continue
        commands = command(["/usr/bin/otool", "-arch", "arm64", "-l", str(path)])
        actual = re.findall(r"cmd LC_RPATH\s+cmdsize \d+\s+path (.*?) \(offset ", commands)
        removed = [x for x in obsolete if x in actual]
        if not removed:
            continue
        require("@rpath/" not in "\n".join(re.findall(
            r"cmd LC_(?:LOAD(?:_WEAK|_UPWARD)?|REEXPORT|LAZY_LOAD)_DYLIB\s+cmdsize \d+\s+name (.*?) \(offset ",
            commands)), f"refusing to strip a runtime search path from {relative}")
        flags = [arg for item in removed for arg in ("-delete_rpath", item)]
        subprocess.run(["/usr/bin/install_name_tool", *flags, str(path)], check=True)
        # Re-seal only these patched local resources. The enclosing app must
        # independently use the normal nested signing sequence.
        subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-", str(path)], check=True)
        subprocess.run(["/usr/bin/codesign", "--verify", "--strict", str(path)], check=True)
        mutated.append(relative)
    return mutated


def audit_macho(runtime: Path) -> int:
    binaries = [runtime / "bin/python3.12"]
    binaries += sorted(
        path for path in (runtime / "lib").rglob("*")
        if path.is_file() and not path.is_symlink() and path.suffix in (".so", ".dylib")
    )
    for i in range(0, len(binaries), 40):
        chunk = binaries[i:i + 40]
        load_commands = command(["/usr/bin/otool", "-arch", "arm64", "-l", *map(str, chunk)])
        # LC_ID_DYLIB is a library's self identifier, not a dependency. Some
        # vendored wheels use synthetic /DLC identifiers deliberately.
        for dependency in re.findall(r"cmd LC_(?:LOAD(?:_WEAK|_UPWARD)?|REEXPORT|LAZY_LOAD)_DYLIB\s+cmdsize \d+\s+name (.*?) \(offset ", load_commands):
            require(dependency.startswith(("@rpath/", "@loader_path/", "@executable_path/", "/usr/lib/", "/System/Library/")),
                    f"non-relocatable linkage: {Path(dependency).name}")
        for rpath in re.findall(r"cmd LC_RPATH\s+cmdsize \d+\s+path (.*?) \(offset ", load_commands):
            require(rpath.startswith(("@loader_path/", "@executable_path/", "/usr/lib/", "/System/Library/"))
                    or rpath in ("@loader_path", "@executable_path"), "non-relocatable LC_RPATH in packaged runtime")
        for minos in re.findall(r"^\s+minos (\d+(?:\.\d+){1,2})", load_commands, flags=re.M):
            require(tuple((list(map(int, minos.split("."))) + [0, 0])[:3]) <= (27, 0, 0), f"packaged binary needs macOS {minos}")
    return len(binaries)


def python_probe(runtime: Path, sites: Path) -> dict[str, object]:
    # Imports stdlib only. Do not load MLX, the model, or either model weight here.
    code = r"""
import importlib.util, json, pathlib, platform, sys, tempfile
root = pathlib.Path(sys.executable).resolve().parent.parent
assert sys.version_info[:3] == (3, 12, 12)
assert pathlib.Path(sys.base_prefix).resolve() == pathlib.Path(sys.prefix).resolve() == root
assert all(pathlib.Path(x).resolve().is_relative_to(root) for x in sys.path)
assert sys.flags.isolated and sys.dont_write_bytecode and platform.machine() == 'arm64'
for name in ('mlx', 'mlx_vlm', 'mlx_lm', 'transformers'):
    spec=importlib.util.find_spec(name)
    assert spec is not None
    paths=spec.submodule_search_locations or [spec.origin]
    assert all(pathlib.Path(x).resolve().is_relative_to(root) for x in paths)
print(json.dumps({'embedded_python':platform.python_version(),'architecture':platform.machine(),'isolated':True,
                  'venv_or_host_imports':False,'model_loaded':False}))
"""
    with tempfile.TemporaryDirectory(dir=runtime.parent.parent) as sandbox:
        output = command([str(runtime / "bin/python3.12"), "-I", "-B", "-c", code],
                         env={"HOME": sandbox, "PATH": "/usr/bin:/bin", "TMPDIR": sandbox}, cwd=sandbox)
    require(sites.is_dir(), "embedded site-packages missing")
    return json.loads(output)


def file_inventory(root: Path) -> tuple[int, int, str]:
    hasher = hashlib.sha256()
    n = size = 0
    for path in sorted(root.rglob("*")):
        relative = path.relative_to(root).as_posix()
        if path.is_symlink():
            record = ("link", relative, os.readlink(path))
        elif path.is_file():
            info = path.stat()
            size += info.st_size
            n += 1
            record = ("file", relative, info.st_size, digest(path))
        else:
            continue
        hasher.update(json.dumps(record, ensure_ascii=True, separators=(",", ":")).encode("ascii") + b"\n")
    return n, size, hasher.hexdigest()


def args_from_cli() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--python-prefix", type=Path, required=True, help="pinned standalone CPython prefix, not a venv")
    ap.add_argument("--site-packages", type=Path, required=True, help="exact verified evaluation runtime's installed packages")
    ap.add_argument("--base", type=Path, required=True, help="exact pinned local LFM3 model directory")
    ap.add_argument("--adapter", type=Path, required=True, help="selected step-256 safetensors adapter")
    ap.add_argument("--output", type=Path, required=True, help="nonexistent final staging directory named LiquidDesktop")
    ap.add_argument("--liquid-license", type=Path, help="license obtained from exact publisher revision; required for redistribution")
    return ap.parse_args()


def main() -> None:
    os.umask(0o077)
    require(sys.platform == "darwin" and platform.machine() == "arm64", "stage on Apple-Silicon macOS")
    a = args_from_cli()
    prefix, sites, base, adapter = (p.resolve(strict=True) for p in (a.python_prefix, a.site_packages, a.base, a.adapter))
    out = a.output.absolute()
    require(out.name == "LiquidDesktop", "output basename must be LiquidDesktop")
    out_parent = out.parent.resolve(strict=True)
    out = out_parent / out.name
    require(not os.path.lexists(out), "output already exists, refusing replacement")
    require(not (prefix / "pyvenv.cfg").exists(), "standalone Python prefix must not be a venv")
    require(sites.name == "site-packages" and sites.parent.name == "python3.12", "expected a CPython 3.12 site-packages directory")
    require(not any(out_parent.is_relative_to(p) for p in (prefix, sites, base)), "output must be isolated from source directories")
    require(shutil.disk_usage(out_parent).free >= 12 * GIB, "need at least 12 GiB free before staging")
    identity_path = WORKER_SOURCE / "identity.json"
    worker = WORKER_SOURCE / "worksheet_worker.py"
    exact(identity_path, IDENTITY_SHA)
    require(worker.is_file() and not worker.is_symlink(), "missing first-party worksheet worker")
    identity = json.loads(identity_path.read_text())
    require(identity["selected_step"] == 256 and identity["publisher"] == "LiquidAI/LFM3-1.7B-MLX-4bit", "unexpected model identity")
    for path, digest_ in PYTHON_PINS.items():
        exact(prefix / path, digest_)
    for path, digest_ in MLX_PINS.items():
        exact(sites / path, digest_)
    for path, digest_ in identity["files"].items():
        require(Path(path).name == path, "unsafe pinned model filename")
        exact(base / path, digest_)
    exact(adapter, identity["adapter_sha256"])
    versions = package_versions(sites)
    for package, version in {**identity["versions"], "mlx-metal": identity["versions"]["mlx"]}.items():
        require(versions.get(package) == version, f"installed dependency mismatch: {package}")
    require(not [p for p in sites.glob("*.pth") if p.name != "_virtualenv.pth"], "unexpected executable .pth file")
    require(not list(sites.glob("*.egg-link")), "editable-installed dependency cannot be bundled")

    scratch = Path(tempfile.mkdtemp(prefix=".liquid-stage-", dir=out_parent))
    try:
        staged = scratch / "LiquidDesktop"
        staged.mkdir()
        runtime = staged / "Runtime"
        (runtime / "bin").mkdir(parents=True)
        clone(prefix / "bin/python3.12", runtime / "bin/python3.12")
        clone(prefix / "lib", runtime / "lib")
        destsites = runtime / "lib/python3.12/site-packages"
        # Do not carry over the base distribution's pip or duplicate tools.
        shutil.rmtree(destsites)
        clone(sites, destsites)
        for name in ("_virtualenv.pth", "_virtualenv.py"):
            path = destsites / name
            if path.exists():
                path.unlink()
        for path in destsites.glob("*.dist-info/direct_url.json"):
            # Installed versions and actual payload are sealed below. These
            # build-only metadata files can expose the original build machine.
            path.unlink()
        for path in sorted(runtime.rglob("__pycache__"), reverse=True):
            if path.is_dir() and not path.is_symlink():
                shutil.rmtree(path)
        shutil.rmtree(runtime / "lib/pkgconfig", ignore_errors=True)
        require(not list(destsites.glob("*.pth")), "found active .pth in embedded closure")
        require(package_versions(destsites) == versions, "dependency inventory changed during staging")

        (staged / "Base").mkdir()
        for path, digest_ in identity["files"].items():
            clone(base / path, staged / "Base" / path)
            exact(staged / "Base" / path, digest_)
        clone(adapter, staged / "adapter.safetensors")
        exact(staged / "adapter.safetensors", identity["adapter_sha256"])
        clone(identity_path, staged / "identity.json")
        exact(staged / "identity.json", IDENTITY_SHA)
        clone(worker, staged / "worksheet_worker.py")
        worker_sha = digest(staged / "worksheet_worker.py")
        require(worker_sha == digest(worker), "worker changed during staging")
        lic = staged / "Licenses"
        lic.mkdir()
        clone(prefix / "lib/python3.12/LICENSE.txt", lic / "CPython-LICENSE.txt")
        if a.liquid_license:
            model_license = a.liquid_license.resolve(strict=True)
            require("LFM Open License v1.0" in model_license.read_text(), "unexpected Liquid license text")
            clone(model_license, lic / "LFM-LICENSE.txt")
        # Package license/NOTICE files remain in their installed dist-info.
        safe_links(staged)
        for path, digest_ in PYTHON_PINS.items():
            exact(runtime / path, digest_)
        for path, digest_ in MLX_PINS.items():
            exact(destsites / path, digest_)
        sanitized_rpath_files = remove_unused_build_rpaths(destsites)
        binaries = audit_macho(runtime)
        embedded = python_probe(runtime, destsites)
        n, payload_bytes, inventory_sha = file_inventory(staged)
        receipt = dict(
            formatVersion=1, macOSMinimum=MIN_MACOS, publisher=identity["publisher"],
            publisherRevision=identity["revision"], step=identity["selected_step"],
            adapter_sha256=identity["adapter_sha256"], worker_sha256=worker_sha,
            identity_sha256=IDENTITY_SHA, installed_packages=versions, embedded_python=embedded,
            pre_sign_inventory_sha256=inventory_sha, files=n, bytes=payload_bytes, macho_items=binaries,
            contains_liquid_license=bool(a.liquid_license), loaded_model=False, network_used=False,
            sanitized_non_dependency_rpath_files=sanitized_rpath_files,
        )
        (staged / "staging-receipt.json").write_text(json.dumps(receipt, sort_keys=True, indent=2) + "\n")
        require(not os.path.lexists(out), "staging target appeared, refusing replacement")
        staged.rename(out)
        print(json.dumps(receipt, sort_keys=True))
    finally:
        shutil.rmtree(scratch)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"Liquid desktop staging failed: {error}")
