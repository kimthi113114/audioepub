// Builds the portable Windows backend: dist-server/AudioEpub-Server-win-x64.zip
// Unzip anywhere and run start.bat. No installer, no admin rights, no Docker: it carries its own node.exe and an
// embeddable Python with VieNeu (ONNX Runtime, no torch), and the same server/ttsMiddleware.js the Vite dev server uses.
// Needs: Windows x64, Python 3.11 on PATH (to resolve wheels), npm, `tar` (bsdtar ships with Windows 10+), internet.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const NODE_VERSION = process.versions.node; // same Node that runs the build
const PY_VERSION = '3.11.9';
const PY_PINS = ['vieneu==3.8.3', 'fastapi==0.145.0', 'uvicorn==0.54.0', 'soundfile', 'numpy'];

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist-server');
const cache = path.join(out, '.cache');
const name = 'AudioEpub-Server';
const bundle = path.join(out, name);
const zipPath = path.join(out, 'AudioEpub-Server-win-x64.zip');

// Windows' own bsdtar: the GNU tar that Git Bash puts on PATH reads "d:\..." as host:path
const TAR = path.join(process.env.SystemRoot || 'C:\Windows', 'System32', 'tar.exe');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });
const download = async (url, file) => {
  if (fs.existsSync(file)) return;
  console.log('download', url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
};

fs.rmSync(bundle, { recursive: true, force: true });
fs.mkdirSync(cache, { recursive: true });
fs.mkdirSync(path.join(bundle, 'runtime', 'node'), { recursive: true });
fs.mkdirSync(path.join(bundle, 'runtime', 'python'), { recursive: true });
fs.mkdirSync(path.join(bundle, 'app', 'server'), { recursive: true });
fs.mkdirSync(path.join(bundle, 'app', 'docker'), { recursive: true });

// 1. node.exe (the one executable is enough: msedge-tts is plain JavaScript)
const nodeZip = path.join(cache, `node-v${NODE_VERSION}-win-x64.zip`);
await download(`https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-win-x64.zip`, nodeZip);
const nodeTmp = path.join(cache, 'node-extract');
fs.rmSync(nodeTmp, { recursive: true, force: true });
fs.mkdirSync(nodeTmp, { recursive: true });
run(TAR, ['-xf', nodeZip, '-C', nodeTmp]);
fs.copyFileSync(path.join(nodeTmp, `node-v${NODE_VERSION}-win-x64`, 'node.exe'), path.join(bundle, 'runtime', 'node', 'node.exe'));

// 2. Embeddable Python + packages installed with the host's Python 3.11 (same ABI)
const pyZip = path.join(cache, `python-${PY_VERSION}-embed-amd64.zip`);
await download(`https://www.python.org/ftp/python/${PY_VERSION}/python-${PY_VERSION}-embed-amd64.zip`, pyZip);
const pyDir = path.join(bundle, 'runtime', 'python');
run(TAR, ['-xf', pyZip, '-C', pyDir]);
const sitePackages = path.join(pyDir, 'Lib', 'site-packages');
fs.mkdirSync(sitePackages, { recursive: true });
fs.writeFileSync(
  path.join(pyDir, 'python311._pth'),
  ['python311.zip', '.', 'Lib\\site-packages', 'import site', ''].join('\r\n')
);
run('python', ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-compile', '--target', sitePackages, ...PY_PINS]);
// Trim what a server never imports
const prune = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (!entry.isDirectory()) continue;
    if (entry.name === '__pycache__' || entry.name === 'tests' || entry.name === 'test') fs.rmSync(p, { recursive: true, force: true });
    else prune(p);
  }
};
prune(sitePackages);

// 3. App: backend sources + msedge-tts
for (const [from, to] of [
  ['server/ttsMiddleware.js', 'app/server/ttsMiddleware.js'],
  ['server/tts_worker.py', 'app/server/tts_worker.py'],
  ['docker/server.mjs', 'app/docker/server.mjs'],
]) fs.copyFileSync(path.join(root, from), path.join(bundle, to));
fs.writeFileSync(
  path.join(bundle, 'app', 'package.json'),
  JSON.stringify({ name: 'audioepub-tts', private: true, type: 'module', dependencies: { 'msedge-tts': '2.1.0' } }, null, 2)
);
run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: path.join(bundle, 'app'), shell: true });

// 4. Launchers and instructions (CRLF for cmd.exe)
const crlf = (text) => text.replace(/\r?\n/g, '\r\n');
fs.writeFileSync(
  path.join(bundle, 'start.bat'),
  crlf(`@echo off
setlocal
title AudioEpub TTS server
cd /d "%~dp0app"
set "TTS_PYTHON=%~dp0runtime\\python\\python.exe"
set "HF_HOME=%~dp0data\\hf"
set "PYTHONIOENCODING=utf-8"
rem Only reachable from this PC: "tailscale serve" publishes it to the tailnet over HTTPS (no firewall prompt, no exposure)
if not defined HOST set "HOST=127.0.0.1"
if not defined PORT set "PORT=8080"
if not defined TTS_WORKERS set "TTS_WORKERS=2"
if not defined VIENEU_PRELOAD set "VIENEU_PRELOAD=v3turbo"
echo AudioEpub TTS server: http://%HOST%:%PORT%  (workers: %TTS_WORKERS%, VieNeu preload: %VIENEU_PRELOAD%)
echo First start downloads the VieNeu models (about 4 GB) into %HF_HOME%.
echo Close this window, or run stop-server.bat, to stop.
"%~dp0runtime\\node\\node.exe" docker\\server.mjs
echo.
echo Server stopped.
pause
`)
);
fs.writeFileSync(
  path.join(bundle, 'stop-server.bat'),
  crlf(`@echo off
rem Stops the server and its Python workers (they keep running after the window is closed)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '%~dp0runtime\\*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo Stopped.
`)
);
fs.writeFileSync(
  path.join(bundle, 'autostart-on.bat'),
  crlf(`@echo off
rem Start the server (minimised) every time you sign in to Windows
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\\AudioEpub TTS.lnk');$s.TargetPath='%~dp0start.bat';$s.WorkingDirectory='%~dp0';$s.WindowStyle=7;$s.Save()"
echo Autostart enabled.
`)
);
fs.writeFileSync(
  path.join(bundle, 'autostart-off.bat'),
  crlf(`@echo off
del "%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\AudioEpub TTS.lnk" 2>nul
echo Autostart disabled.
`)
);
fs.writeFileSync(
  path.join(bundle, 'README.txt'),
  crlf(`AudioEpub TTS server (Windows, portable)
=========================================
1. Giai nen thu muc nay o noi co it nhat 8 GB trong (mo hinh giong doc khoang 4 GB).
2. Chay start.bat. Lan dau se tai mo hinh VieNeu (vai phut). Doi den khi hien "worker ... is ready".
3. Kiem tra: mo http://127.0.0.1:8080/api/tts?health=1 -> phai thay "worker":true, "vieneu_ready":true.
4. Cong bo ra iPhone qua Tailscale (can cai Tailscale, dang nhap, bat HTTPS trong trang quan tri):
       tailscale serve --bg 8080
   roi nhap dia chi https://<ten-may>.<tailnet>.ts.net vao app (Menu > Giong doc > tab "Tren may").
5. Dung: stop-server.bat. Tu chay khi dang nhap Windows: autostart-on.bat (tat: autostart-off.bat).
Do toc do: mo cua so PowerShell va chay  runtime\\python\\python.exe app\\bench.py  (xem docs/SPEC_BACKEND_DOCKER.md).
Bien moi truong tuy chon (dat truoc khi chay start.bat): TTS_WORKERS (2), VIENEU_PRELOAD (v3turbo | v3nano | none), PORT (8080), TTS_THREADS.
`)
);
fs.copyFileSync(path.join(root, 'docker', 'bench.py'), path.join(bundle, 'app', 'bench.py'));

// 5. Zip with Python's zipfile (Windows' bsdtar stops silently part-way through this tree)
fs.rmSync(zipPath, { force: true });
run('python', [
  '-c',
  [
    'import os, sys, zipfile',
    'src, dst, top = sys.argv[1:4]',
    "z = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True)",
    'for base, _dirs, files in os.walk(src):',
    '    for f in files:',
    '        p = os.path.join(base, f)',
    "        z.write(p, os.path.join(top, os.path.relpath(p, src)).replace(os.sep, '/'))",
    'z.close()',
  ].join('\n'),
  bundle,
  zipPath,
  name,
]);
console.log(`\nBundle: ${zipPath} (${(fs.statSync(zipPath).size / 1048576).toFixed(0)} MB)`);
