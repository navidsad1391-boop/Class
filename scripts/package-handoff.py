"""Reproducible server + full source + offline guide handoff; no runtime secrets."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
public_ip = os.environ.get('NOVARA_PUBLIC_IP', '')
local_ip = os.environ.get('NOVARA_LOCAL_IP', '')
spec = importlib.util.spec_from_file_location('package_server', root / 'scripts/package-server.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
# Validate all customer-supplied addresses before using them in commands, scripts, or HTML.
module.ip_profile(public_ip, local_ip)
version = json.loads((root / 'package.json').read_text(encoding='utf8'))['version']
subprocess.run([sys.executable, str(root / 'scripts/package-server.py'), '--public-ip', public_ip, '--local-ip', local_ip], cwd=root, check=True)
output = root / 'release-packages'
source = output / f'NOVARA-Full-Source-v{version}.zip'
subprocess.run(['git', 'archive', '--format=zip', f'--output={source}', 'HEAD'], cwd=root, check=True)
base = 'NOVARA-Server/'
with ZipFile(output / f'NOVARA-Server-Windows-v{version}-Configured.zip') as archive:
    files = {name: archive.read(name) for name in archive.namelist() if not name.endswith('/')}
guide = (root / 'docs/server-handoff-template-fa.html').read_text(encoding='utf8')
for key, value in [('PUBLIC_IP', public_ip), ('LOCAL_IP', local_ip), ('VERSION', version)]:
    guide = guide.replace('{{' + key + '}}', value)
assert '{{PUBLIC_IP}}' not in guide and '{{LOCAL_IP}}' not in guide
files[base + 'START-HERE-fa.html'] = guide.encode('utf8')
files[base + f'source/NOVARA-Full-Source-v{version}.zip'] = source.read_bytes()
links = '\n'.join(f'{edition}: https://github.com/navidsad1391-boop/Class/releases/download/android-latest/NOVARA-{edition}.apk' for edition in ['Creator', 'Manager', 'Teacher', 'Student'])
files[base + 'ANDROID-DOWNLOADS.txt'] = (f'NOVARA v{version}. APK binaries are NOT included in this ZIP.\nRelease links may change in future versions. Check app version before installing.\n\n' + links + '\n').encode('utf8')
manifest = {
    'product': 'NOVARA', 'version': version,
    'source_commit': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(),
    'server_origin': f'https://{public_ip}', 'local_vm_ip': local_ip,
    'entry_guide': 'START-HERE-fa.html', 'server_application_included': True,
    'full_source_included': True, 'apk_binaries_included': False,
    'node_runtime_included': False, 'caddy_binary_included': False,
    'npm_dependencies_included': False, 'turn_service_included': False,
    'customer_host_install_verified': False, 'customer_https_certificate_verified': False,
    'physical_android_media_verified': False, 'passwords_or_live_database_included': False,
}
files[base + 'DELIVERY-MANIFEST.json'] = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf8')
for name in files:
    assert name.startswith(base) and '..' not in Path(name).parts
    assert not name.endswith('/.env') and not name.endswith('.sqlite') and '/node_modules/' not in name and '/.git/' not in name
files[base + 'CHECKSUMS.sha256'] = ''.join(f'{hashlib.sha256(data).hexdigest()}  {name[len(base):]}\n' for name, data in sorted(files.items())).encode('utf8')
target = output / f'NOVARA-Complete-Handoff-v{version}.zip'
with ZipFile(target, 'w', ZIP_DEFLATED) as archive:
    for name, data in sorted(files.items()):
        archive.writestr(name, data)
with ZipFile(target) as archive:
    assert archive.testzip() is None
    for line in archive.read(base + 'CHECKSUMS.sha256').decode('utf8').splitlines():
        digest, name = line.split('  ', 1)
        assert hashlib.sha256(archive.read(base + name)).hexdigest() == digest
checksum = hashlib.sha256(target.read_bytes()).hexdigest()
target.with_suffix('.zip.sha256').write_text(f'{checksum}  {target.name}\n', encoding='ascii')
print(f'Verified handoff: {target.name}; {len(files)} files; SHA256 {checksum}')
