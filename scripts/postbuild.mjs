import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const mode = process.argv[2];

if (mode === 'dist') {
  const srcHtml = path.join(root, 'dist', 'client.html');
  const dstHtml = path.join(root, 'dist', 'index.html');
  if (fs.existsSync(srcHtml)) {
    fs.renameSync(srcHtml, dstHtml);
  }
  console.log('✓ Prepared dist/index.html for full-stack server');
} else if (mode === 'pages') {
  const tmp = path.join(root, '.pages-tmp');
  const srcHtml = path.join(tmp, 'client.html');
  if (!fs.existsSync(srcHtml)) {
    throw new Error('Missing .pages-tmp/client.html — run VITE_STATIC_MODE=true vite build first.');
  }

  // Copy compiled index.html to repo root for GitHub Pages (served from main /)
  fs.copyFileSync(srcHtml, path.join(root, 'index.html'));

  // Write SPA hash redirect fallback 404.html so non-hash deep links also work on GitHub Pages
  const fallback404 = `<!doctype html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <title>نویدکلاس — در حال انتقال...</title>
    <script>
      (function () {
        var segs = location.pathname.split('/').filter(Boolean);
        var base = segs.length > 0 ? '/' + segs[0] + '/' : '/';
        var rest = segs.length > 1 ? '/' + segs.slice(1).join('/') : '/';
        location.replace(location.origin + base + '#' + rest + location.search);
      })();
    </script>
  </head>
  <body style="background:#050a14;color:#e2e8f0;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh">
    در حال انتقال به نویدکلاس...
  </body>
</html>
`;
  fs.writeFileSync(path.join(root, '404.html'), fallback404, 'utf8');
  fs.writeFileSync(path.join(root, '.nojekyll'), '', 'utf8');

  // Replace root pages-assets/ cleanly
  const targetAssets = path.join(root, 'pages-assets');
  if (fs.existsSync(targetAssets)) fs.rmSync(targetAssets, { recursive: true, force: true });
  fs.cpSync(path.join(tmp, 'pages-assets'), targetAssets, { recursive: true });

  // Copy images/ for relative ./images/... references
  const srcImages = path.join(tmp, 'images');
  const targetImages = path.join(root, 'images');
  if (fs.existsSync(srcImages)) {
    if (fs.existsSync(targetImages)) fs.rmSync(targetImages, { recursive: true, force: true });
    fs.cpSync(srcImages, targetImages, { recursive: true });
  }

  // Copy PWA manifest.webmanifest if present
  const srcManifest = path.join(tmp, 'manifest.webmanifest');
  if (fs.existsSync(srcManifest)) {
    fs.copyFileSync(srcManifest, path.join(root, 'manifest.webmanifest'));
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('✓ Published static GitHub Pages bundle to repo root (index.html, 404.html, .nojekyll, pages-assets/, images/)');
}
