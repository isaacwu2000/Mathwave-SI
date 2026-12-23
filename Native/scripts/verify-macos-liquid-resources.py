#!/usr/bin/env python3
"""Before bundling, recheck the local desktop runtime closure and unchanged speech model."""
import hashlib
import json
import os
import sys
from pathlib import Path

def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def require(ok, issue):
    if not ok:
        raise SystemExit(issue)

root, speech = (Path(x).resolve(strict=True) for x in sys.argv[1:])
source = Path(__file__).resolve().parent.parent / "LocalModels/liquid-desktop"
identity = json.loads((source / "identity.json").read_bytes())
receipt = json.loads((root / "staging-receipt.json").read_bytes())
require(root.name == "LiquidDesktop" and receipt["formatVersion"] == 1, "Wrong Liquid staging format.")
require(receipt["macOSMinimum"] == "27.0" and receipt["embedded_python"]["isolated"], "Incomplete isolated runtime audit.")
require(sha(root / "worksheet_worker.py") == sha(source / "worksheet_worker.py") == receipt["worker_sha256"], "Liquid worker integrity check failed.")
require(sha(root / "identity.json") == sha(source / "identity.json") == receipt["identity_sha256"], "Liquid identity integrity check failed.")
require(sha(root / "adapter.safetensors") == identity["adapter_sha256"] == receipt["adapter_sha256"], "Liquid adapter integrity check failed.")
for path, expected in identity["files"].items():
    require(sha(root / "Base" / path) == expected, f"Liquid model file verification failed: {path}")
index = hashlib.sha256()
n = size = 0
for node in sorted(root.rglob("*")):
    rel = node.relative_to(root).as_posix()
    if rel == "staging-receipt.json":
        continue
    if node.is_symlink():
        target = os.readlink(node)
        require(not target.startswith("/") and node.resolve().is_relative_to(root), "Liquid runtime symlink leaves its bundle.")
        record = ("link", rel, target)
    elif node.is_file():
        n += 1
        length = node.stat().st_size
        size += length
        record = ("file", rel, length, sha(node))
    else:
        require(node.is_dir(), "Invalid Liquid runtime file.")
        continue
    index.update(json.dumps(record, ensure_ascii=True, separators=(",", ":")).encode("ascii") + b"\n")
require((n, size, index.hexdigest()) == (receipt["files"], receipt["bytes"], receipt["pre_sign_inventory_sha256"]), "Liquid runtime changed after staging.")
speech_meta = json.loads((speech / "manifest.json").read_text())
require(speech_meta["formatVersion"] == 1 and speech_meta["speech"]["file"] == "speech.bin" and
        sha(speech / "speech.bin") == speech_meta["speech"]["sha256"], "Missing or mismatched existing Mac speech model.")
print("Verified local Liquid desktop model and existing offline speech assets.")
