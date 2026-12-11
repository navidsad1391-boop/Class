"""Fail CI if any edition omits or alters the web bundle built for this run."""
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parent.parent
bundle = root / "android-app/app/build/generated/novaraWebAssets"
expected = json.loads((bundle / "bundle-info.json").read_text())
for edition in ("creator", "manager", "teacher", "student"):
    apk = root / f"android-app/app/build/outputs/apk/{edition}/debug/app-{edition}-debug.apk"
    with ZipFile(apk) as archive:
        packaged = json.loads(archive.read("assets/bundle-info.json"))
        assert packaged == expected, f"{edition}: incorrect bundle manifest"
        for name, digest in expected["files"].items():
            actual = hashlib.sha256(archive.read(f"assets/{name}")).hexdigest()
            assert actual == digest, f"{edition}: missing or changed asset {name}"
    print(f"{edition}: verified {len(expected['files'])} embedded web files")
