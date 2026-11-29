#!/usr/bin/env node
import { resolve, join, extname, sep, dirname } from 'node:path';
import { readdir, stat, access, mkdir, mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import esbuild from 'esbuild';
import { compile } from 'svelte/compiler';
import { runSuites, resetSuites } from './index.js';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

// Native editor imports must use their test lifecycle (no cross-tab BroadcastChannel).
// Match Vitest's normal environment while respecting an explicitly supplied value.
process.env.NODE_ENV ??= 'test';

const argv = process.argv.slice(2).filter((arg) => arg !== 'run');
const root = process.cwd();
const targets = argv.length ? argv : ['src'];

const TEST_PATTERN = /\.(test|spec)\.(js|mjs|cjs|ts|tsx)$/;

async function collectTests(dir, out) {
  if (dir.split(sep).includes('node_modules')) return;
  const info = await stat(dir);
  if (info.isFile()) {
    if (TEST_PATTERN.test(dir)) out.push(dir);
    return;
  }
  for (const entry of await readdir(dir)) {
    if (entry === 'node_modules') continue;
    const fullPath = join(dir, entry);
    const entryInfo = await stat(fullPath);
    if (entryInfo.isDirectory()) await collectTests(fullPath, out);
    else if (entryInfo.isFile() && TEST_PATTERN.test(fullPath)) out.push(fullPath);
  }
}

const EXTENSIONS = ['.ts', '.js', '.mjs', '.cjs', '.svelte', '/index.ts', '/index.js'];

async function resolveWithExtensions(basePath) {
  for (const ext of EXTENSIONS) {
    const candidate = basePath.endsWith(ext) ? basePath : `${basePath}${ext}`;
    try {
      await access(candidate, fsConstants.F_OK);
      return candidate;
    } catch (error) {
      // continue
    }
  }
  return basePath;
}

const aliasPlugin = {
  name: 'rf-alias',
  setup(build) {
    // React canvas controls also import Svelte attachment previews.
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
      contents: compile(await readFile(path, 'utf8'), {
        filename: path, generate: 'client', css: 'injected'
      }).js.code,
      loader: 'js', resolveDir: dirname(path)
    }));
    // Vite's ?url imports provide an asset URL, including for Canvas PDF workers.
    build.onResolve({ filter: /\?url$/ }, async args => {
      const result = await build.resolve(args.path.slice(0, -4), {
        resolveDir: args.resolveDir, kind: args.kind,
      });
      return result.errors.length ? { errors: result.errors } : { path: result.path, namespace: 'asset-url' };
    });
    build.onLoad({ filter: /.*/, namespace: 'asset-url' }, args => ({
      contents: `export default ${JSON.stringify(pathToFileURL(args.path).href)};`,
      loader: 'js',
    }));
    build.onResolve({ filter: /^\$lib\// }, async (args) => ({
      path: await resolveWithExtensions(join(root, 'src/lib', args.path.slice(5))),
      namespace: 'file'
    }));
    // Handle $app/* imports - resolve to src/app/* mock files
    build.onResolve({ filter: /^\$app\// }, async (args) => ({
      path: await resolveWithExtensions(join(root, 'src/app', args.path.slice(5))),
      namespace: 'file'
    }));
    build.onResolve({ filter: /^\$lib\/server\/db\/connection$/ }, () => ({
      path: join(root, 'tests/mocks/db.js'),
    }));
    build.onResolve({ filter: /^\.\.\/\.\.\/src\/lib\/server\/db\/connection$/ }, () => ({
        path: join(root, 'tests/mocks/db.js'),
    }));
    build.onResolve({ filter: /^\$env\/dynamic\/private$/ }, () => ({
      path: join(root, 'tests/mocks/env.js'),
    }));
    build.onResolve({ filter: /^\$env\/dynamic\/public$/ }, () => ({
      path: join(root, 'tests/mocks/env-dynamic-public.ts'),
    }));
    build.onResolve({ filter: /^\.\/?\$app\// }, async (args) => ({
      path: await resolveWithExtensions(join(root, 'src/app', args.path.replace(/^\.\/?\$app\//, ''))),
      namespace: 'file'
    }));
    build.onResolve({ filter: /^vitest$/ }, () => ({
      path: pathToFileURL(join(root, 'packages/vitest/index.js')).href,
      external: true
    }));
  }
};

const tempRoot = join(tmpdir(), 'rf-vitest');
let tempRun;

async function ensureTempDir() {
  if (tempRun) return tempRun;
  await mkdir(tempRoot, { recursive: true });
  tempRun = await mkdtemp(join(tempRoot, 'run-'));
  return tempRun;
}

async function loadTests(files) {
  const tempDir = await ensureTempDir();
  for (const file of files) {
    const result = await esbuild.build({
      absWorkingDir: root,
      entryPoints: [file],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      target: 'es2022',
      sourcemap: 'inline',
      // The lightweight runner uses esbuild rather than the Svelte compiler.
      // Provide enough rune semantics for .svelte.ts stores imported by unit
      // tests; component tests still belong in the browser test suite.
      banner: {
        js: `import { createRequire as __rfCreateRequire } from 'node:module';
const require = __rfCreateRequire(${JSON.stringify(join(root, 'package.json'))});
globalThis.$state ??= (value) => value;
globalThis.$derived ??= Object.assign((value) => value, { by: (fn) => fn() });
globalThis.$effect ??= (fn) => fn();`
      },
      plugins: [aliasPlugin]
    });
    const output = result.outputFiles?.[0]?.text ?? '';
    const tempFile = join(tempDir, `${Date.now()}-${randomBytes(6).toString('hex')}.mjs`);
    await writeFile(tempFile, output, 'utf8');
    await import(pathToFileURL(tempFile).href);
  }
}

async function main() {
  let fatalError = false;
  try {
    const files = [];
    for (const target of targets) {
      const absolute = resolve(root, target);
      await collectTests(absolute, files);
    }
    if (!files.length) {
      console.error('No test files found.');
      process.exitCode = 1;
      return;
    }
    await loadTests(files);
    const failures = await runSuites();
    resetSuites();
    if (failures > 0) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
    fatalError = true;
  } finally {
    if (tempRun) await rm(tempRun, { recursive: true, force: true });
  }
  // A partially imported suite can leave timers or editor channels alive.
  // Fatal loading errors still terminate, after this run's files are removed.
  if (fatalError) process.exit(1);
}

main();
