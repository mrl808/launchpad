/** Buduje gospodarza wtyczek VST3. Wymaga CMake i Visual Studio z C++; poza Windowsem nic nie robi. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
if (process.platform === 'win32') {
  const run = (...a) => execFileSync('cmake', a, { stdio: 'inherit' });
  run('-S', 'native', '-B', 'native/build', '-A', 'x64');
  run('--build', 'native/build', '--config', 'Release', '--parallel');
  mkdirSync('dist-electron', { recursive: true });
  copyFileSync('native/build/Release/vst-host.node', 'dist-electron/vst-host.node');
}
