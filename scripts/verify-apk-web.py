"""Fail CI if any edition omits or alters the web bundle built for this run."""
import hashlib
import json
import os
from urllib.parse import urlsplit
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parent.parent
bundle = root / "android-app/app/build/generated/novaraWebAssets"
expected = json.loads((bundle / "bundle-info.json").read_text())
configured = os.environ.get('VITE_SERVER_URL', '')
if configured:
    parsed = urlsplit(configured)
    authority = parsed.hostname + (f':{parsed.port}' if parsed.port and parsed.port != 443 else '')
    assert expected.get('serverOrigin') == f'https://{authority}', 'Incorrect backend origin in bundle metadata'
else:
    assert not expected.get('serverOrigin'), 'Unexpected backend pin in local build'
for edition in ("creator", "manager", "teacher", "student"):
    apk = root / f"android-app/app/build/outputs/apk/{edition}/debug/app-{edition}-debug.apk"
    with ZipFile(apk) as archive:
        packaged = json.loads(archive.read("assets/bundle-info.json"))
        assert packaged == expected, f"{edition}: incorrect bundle manifest"
        for name, digest in expected["files"].items():
            actual = hashlib.sha256(archive.read(f"assets/{name}")).hexdigest()
            assert actual == digest, f"{edition}: missing or changed asset {name}"
    print(f"{edition}: verified {len(expected['files'])} embedded web files")
