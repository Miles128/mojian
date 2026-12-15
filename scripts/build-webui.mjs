#!/usr/bin/env node
/**
 * Build webui:
 *   webui/js/main.ts -> webui/dist/main.js (IIFE, bundled)
 *   webui/index.html + webui/styles/*.css -> webui/dist/
 * Flags: --minify, --watch
 */
import { build, context } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const minify = process.argv.includes('--minify');
const watchMode = process.argv.includes('--watch');
const dist = path.join(root, 'webui/dist');

const options = {
    entryPoints: [path.join(root, 'webui/js/main.ts')],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    outfile: path.join(dist, 'main.js'),
    minify,
    sourcemap: minify ? false : 'inline',
    logLevel: 'info',
};

async function copyStatic() {
    await mkdir(path.join(dist, 'styles'), { recursive: true });
    await cp(path.join(root, 'webui/index.html'), path.join(dist, 'index.html'));
    await cp(path.join(root, 'webui/styles'), path.join(dist, 'styles'), { recursive: true });
}

if (watchMode) {
    await mkdir(dist, { recursive: true });
    const ctx = await context(options);
    await ctx.watch();
    await copyStatic();
    watch(path.join(root, 'webui/index.html'), () => copyStatic());
    watch(path.join(root, 'webui/styles'), { recursive: true }, () => copyStatic());
    console.log('[build-webui] watching…');
} else {
    await rm(dist, { recursive: true, force: true });
    await mkdir(dist, { recursive: true });
    await Promise.all([build(options), copyStatic()]);
}
