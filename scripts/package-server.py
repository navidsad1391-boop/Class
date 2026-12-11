"""Create a portable server handoff using a strict allowlist; never bundle live data/secrets."""
import hashlib
import json
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parent.parent
version = json.loads((root / 'package.json').read_text(encoding='utf8'))['version']
if not (root / 'dist/index.html').is_file():
    raise SystemExit('Run npm run build before packaging the server.')
output = root / 'release-packages'
output.mkdir(exist_ok=True)
target = output / f'NOVARA-Server-Windows-v{version}.zip'
allowed = ['package.json', 'package-lock.json', 'tsconfig.json', 'server',
           'src/utils/permissions.ts', 'src/utils/schoolCapacity.ts', 'src/types/index.ts',
           'deploy/windows', 'docs/windows-server-install-fa.md', 'docs/platform-administration.md',
           'docs/school-handoff.md', 'dist']
files = []
for name in allowed:
    p = root / name
    files.extend(sorted(p.rglob('*')) if p.is_dir() else [p])
with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
    for p in files:
        if p.is_file():
            rel = p.relative_to(root).as_posix()
            if p.is_symlink() or (p.name.startswith('.') and p.name != '.env.example'):
                raise SystemExit(f'Unexpected hidden/symlink file: {rel}')
            if p.suffix in ['.sqlite', '.log'] or p.name == '.env':
                raise SystemExit(f'Refusing private file: {rel}')
            archive.write(p, f'NOVARA-Server/{rel}')
checksum = hashlib.sha256(target.read_bytes()).hexdigest()
target.with_suffix('.zip.sha256').write_text(f'{checksum}  {target.name}\n', encoding='ascii')
print(f'{target}\nSHA256 {checksum}')
