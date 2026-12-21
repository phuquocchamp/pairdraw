import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// scripts/build-plugin.mjs replaces this expression with "1" (esbuild define), so the dev branch below is dead code in the bundle.
export const BUNDLED = process.env.PAIRDRAW_BUNDLED === '1';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, '../../..');
// Bundled: plugin/server/pairdraw.mjs sits next to plugin/server/assets/. Dev: files stay where they are in the repo.
const A = join(here, 'assets');

export const assetPath = {
  webJs: (name: string) => (BUNDLED ? join(A, 'web', name) : join(here, name)),
  webBrand: (name: string) => (BUNDLED ? join(A, 'web/brand', name) : join(here, 'brand', name)),
  brandDir: BUNDLED ? join(A, 'brand') : join(REPO, 'assets/brand'),
  notice: BUNDLED ? join(A, 'NOTICE') : join(REPO, 'NOTICE'),
  drawioLicense: BUNDLED ? join(A, 'drawio-LICENSE') : join(REPO, 'vendor/drawio/LICENSE'),
  bridge: BUNDLED ? join(A, 'bridge.js') : join(REPO, 'packages/bridge/src/bridge.js'),
  engineSync: BUNDLED ? join(A, 'engine-sync.js') : join(REPO, 'apps/daemon/src/engine-sync.js'),
};

export const DEV_WEBAPP = join(REPO, 'vendor/drawio/src/main/webapp');

// Document root of the drawio webapp. Dev: vendor/drawio. Bundled: set by the daemon once the pinned release is present.
let webapp = DEV_WEBAPP;
export const getWebapp = () => webapp;
export const setWebapp = (dir: string) => {
  webapp = dir;
};
