"""Allowlisted server ZIP. Optional per-installation IPs stay in ignored output, not source."""
import argparse
import hashlib
import ipaddress
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent.parent


def ip_profile(public_ip, local_ip):
    public = ipaddress.IPv4Address(public_ip)
    local = ipaddress.IPv4Address(local_ip)
    if not public.is_global:
        raise ValueError('Public IP must be globally routable IPv4.')
    private_ranges = [ipaddress.IPv4Network(n) for n in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')]
    if not any(local in network for network in private_ranges):
        raise ValueError('Local VM IP must be RFC1918 IPv4.')
    origin = f'https://{public}'
    wrapper = f"""# Installation-specific settings. No passwords are included.
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'Install-Novara.ps1') -PublicOrigin '{origin}'
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {{ exit $LASTEXITCODE }}
"""
    proxy = f"""$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'Start-NovaraIPProxy.ps1') -PublicIP '{public}'
exit $LASTEXITCODE
"""
    handoff = f"""# تنظیم اختصاصی این نصب — اتصال مستقیم با IP

- IP عمومی: `{public}`
- IP ماشین ویندوز داخل شبکه: `{local}`
- مبدأ اینترنتی وب/API/APK: `{origin}`
- Node فقط روی `127.0.0.1:4000` همان ماشین اجرا می‌شود؛ IP محلی در APK استفاده نمی‌شود.

## مسئول شبکه
TCP 80 عمومی → `{local}:80` و TCP 443 عمومی → `{local}:443` را تنظیم کنید.
اگر این پورت‌ها سرویس دیگری دارند، قبل از تغییر هماهنگ کنید؛ سرویس موجود را قطع نکنید.
4000، RDP و ESXi را برای برنامه عمومی نکنید. برای کاربران داخل همان شبکه، NAT loopback/hairpin به IP عمومی لازم است؛ APK به IP خصوصی یا HTTP برنمی‌گردد.

## مسئول ویندوز
1. بسته را طوری در `C:\\Novara` استخراج کنید که `package.json` در همین مسیر باشد.
2. Node 22.13+ و Caddy 2.11.9+ x64 نصب شوند؛ Caddy در `C:\\Caddy\\caddy.exe` قرار گیرد.
3. در PowerShell: `cd C:\\Novara` سپس `.\\deploy\\windows\\Install-ThisServer.ps1`.
4. `.env` تولیدشده را بررسی و Node را با `.\\deploy\\windows\\Start-Novara.ps1` اجرا کنید.
5. در پنجره دوم: `.\\deploy\\windows\\Start-ThisServerProxy.ps1`.
6. Caddy با ACME و پروفایل shortlived برای IP عمومی گواهی درخواست می‌کند. صدور واقعی وابسته به NAT/فایروال و دسترسی به مرجع گواهی است؛ در این بسته ادعای صدور یا نصب گواهی نمی‌شود.
7. از اینترنت بیرون شبکه `{origin}/api/health` را بدون نادیده‌گرفتن خطای گواهی باز کنید. سپس ورود با شناسه را امتحان کنید.
8. پس از موفقیت، task Node طبق راهنمای اصلی نصب و Caddy به روش مصوب مسئول ویندوز دائمی شود. اجرای هر دو بعد از reboot باید بررسی شود.

گواهی IP کوتاه‌عمر است؛ Caddy باید پیوسته فعال و امکان تمدید داشته باشد. پوشه‌های `C:\\NovaraData\\caddy-data` و `caddy-config` خصوصی و پایدار بمانند. فایل‌های خصوصی یا کلید گواهی را برای ما نفرستید. در صورت خطا فقط متن خطای غیرمحرمانه لازم است.

راهنمای کامل: `docs/windows-server-install-fa.md` و `docs/public-ip-install-fa.md`.
صدا/تصویر، TURN و نصب گوشی واقعی جداگانه باید آزمایش شوند. بسته APK متصل تا نصب HTTPS، امکان ارتباط موفق ندارد؛ این به معنی خرابی شناسه نیست.
"""
    return {
        'deploy/windows/Install-ThisServer.ps1': wrapper,
        'deploy/windows/Start-ThisServerProxy.ps1': proxy,
        'INSTALL-THIS-SERVER-fa.md': handoff,
        'installation-profile.json': json.dumps({'public_origin': origin, 'local_vm_ip': str(local), 'tls': 'acme-shortlived', 'certificate_issued': False}, indent=2),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--public-ip')
    parser.add_argument('--local-ip')
    args = parser.parse_args()
    if bool(args.public_ip) != bool(args.local_ip):
        parser.error('--public-ip and --local-ip must be provided together')
    additions = ip_profile(args.public_ip, args.local_ip) if args.public_ip else {}
    version = json.loads((ROOT / 'package.json').read_text(encoding='utf8'))['version']
    if not (ROOT / 'dist/index.html').is_file():
        raise SystemExit('Run npm run build before packaging the server.')
    output = ROOT / 'release-packages'
    output.mkdir(exist_ok=True)
    suffix = '-Configured' if additions else ''
    target = output / f'NOVARA-Server-Windows-v{version}{suffix}.zip'
    allowed = ['package.json', 'package-lock.json', 'tsconfig.json', 'server',
               'src/utils/permissions.ts', 'src/utils/schoolCapacity.ts', 'src/types/index.ts',
               'deploy/windows', 'docs/windows-server-install-fa.md', 'docs/public-ip-install-fa.md',
               'docs/platform-administration.md', 'docs/school-handoff.md', 'dist']
    files = []
    for name in allowed:
        p = ROOT / name
        files.extend(sorted(p.rglob('*')) if p.is_dir() else [p])
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
        for p in files:
            if p.is_file():
                rel = p.relative_to(ROOT).as_posix()
                if p.is_symlink() or (p.name.startswith('.') and p.name != '.env.example'):
                    raise SystemExit(f'Unexpected hidden/symlink file: {rel}')
                if p.suffix in ['.sqlite', '.log'] or p.name == '.env':
                    raise SystemExit(f'Refusing private file: {rel}')
                archive.write(p, f'NOVARA-Server/{rel}')
        for name, text in additions.items():
            archive.writestr(f'NOVARA-Server/{name}', text.encode('utf8'))
    checksum = hashlib.sha256(target.read_bytes()).hexdigest()
    target.with_suffix('.zip.sha256').write_text(f'{checksum}  {target.name}\n', encoding='ascii')
    print(f'{target}\nSHA256 {checksum}')


if __name__ == '__main__':
    main()
