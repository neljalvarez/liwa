// Build NANO into dist/. Usage: node scripts/build.mjs [--watch] [--dev] [--e2e]
import { build, context } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const watch = args.has('--watch');
const dev = args.has('--dev') || watch;
const e2e = args.has('--e2e');
const outdir = join(root, e2e ? 'dist-e2e' : 'dist');

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });

function copyStatic() {
  cpSync(join(root, 'public'), outdir, { recursive: true });
  if (e2e) {
    // Test-only build: grant page access so automation can run commands without a real key press.
    const manifest = JSON.parse(readFileSync(join(outdir, 'manifest.json'), 'utf8'));
    manifest.host_permissions = [...manifest.host_permissions, '<all_urls>'];
    writeFileSync(join(outdir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  }
}

const common = {
  bundle: true,
  target: 'chrome116',
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  legalComments: 'none',
  logLevel: 'info',
};

const configs = [
  { ...common, entryPoints: [join(root, 'src/background.ts')], outfile: join(outdir, 'background.js'), format: 'esm' },
  { ...common, entryPoints: [join(root, 'src/content.ts')], outfile: join(outdir, 'content.js'), format: 'iife' },
  { ...common, entryPoints: [join(root, 'src/options.ts')], outfile: join(outdir, 'options.js'), format: 'iife' },
  { ...common, entryPoints: [join(root, 'src/popup.ts')], outfile: join(outdir, 'popup.js'), format: 'iife' },
];

copyStatic();
if (watch) {
  for (const c of configs) await (await context(c)).watch();
  console.log('Watching… reload the extension in chrome://extensions after changes.');
} else {
  await Promise.all(configs.map((c) => build(c)));
  console.log(`Built ${outdir}`);
}
