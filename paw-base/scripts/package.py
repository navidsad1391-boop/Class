import hashlib,json,os
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
root=Path.cwd();out=root/'release';out.mkdir(exist_ok=True)
allowed=['.github','README.md','licenses','src','public','server','android','scripts','tests','dist','package.json','package-lock.json','vite.config.js','index.html','README-fa.md','server.env.example','Dockerfile','.dockerignore','playwright.config.js']
with ZipFile(out/'PawBase-Source-and-Server.zip','w',ZIP_DEFLATED) as z:
 for name in allowed:
  p=root/name
  for f in sorted(p.rglob('*')) if p.is_dir() else [p]:
   if not f.is_file():continue
   rel=f.relative_to(root)
   if any(c in ['build','.gradle','node_modules','test-results'] for c in rel.parts) or f.name in ['local.properties','.env']:continue
   if f.suffix in ['.jks','.keystore','.apk']:continue
   z.write(f,'PawBase/'+rel.as_posix())
status={'version':'0.1.0','minimum_android':'8 (API26)','apk_signing':'debug test key; not a stable production signing identity','backend_origin':os.getenv('PAW_SERVER_ORIGIN',''),'without_backend':'solo practice only','physical_android_tested':False,'live_AR_tested':False,'live_microphone_across_devices_tested':False,'multi_device_spatial_colocation':False,'mission_storage':'server memory; reset on restart','browser_test_profiles':['desktop Chromium','mobile Chromium emulation'],'server_tests':'Socket.IO authority, isolation, resume, mission validation'}
(out/'DELIVERY-STATUS.json').write_text(json.dumps(status,ensure_ascii=False,indent=2),encoding='utf8')
(out/'README-fa.md').write_text((root/'README-fa.md').read_text(),encoding='utf8')
(out/'SHA256SUMS.txt').write_text(''.join(f'{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n' for p in sorted(out.iterdir()) if p.is_file() and p.name!='SHA256SUMS.txt'),encoding='ascii')
