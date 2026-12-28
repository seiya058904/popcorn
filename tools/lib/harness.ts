import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { createServer, type Plugin, type ViteDevServer } from 'vite';
import { GPU_ARGS, UNCAPPED_ARGS } from './gpu-args.ts';
import type { QaApi } from '../../src/debug/index.ts';

export interface Harness {
  server: ViteDevServer;
  browser: Browser;
  baseUrl: string;
  open(query: string, size: { width: number; height: number }, prepare?: (page: Page) => Promise<unknown>): Promise<Page>;
  close(): Promise<void>;
}

/** Compare an older scene implementation with today's measurement code, without
 * changing the checkout. For draw counts and steady-state captures only. Both
 * revisions must use the same module paths, dependencies, assets and QA API. */
function historicalSource(sha: string): Plugin {
  if (!/^[a-f0-9]{7,40}$/.test(sha)) throw new Error('--source-sha must be a local Git commit hash');
  const commit = execFileSync('git', ['rev-parse', '--verify', `${sha}^{commit}`], { encoding: 'utf8' }).trim();
  console.error(`Loading src/ from ${commit}`);
  return {
    name: 'compare-scene-source',
    enforce: 'pre',
    load(id) {
      if (id.includes('\0') || id.includes('?url') || id.includes('?worker&')) return;
      const path = relative(process.cwd(), id.split('?')[0]!).replaceAll('\\', '/');
      if (!/^src\/[\w./-]+\.(ts|css)$/.test(path)) return;
      return execFileSync('git', ['show', `${commit}:${path}`], { encoding: 'utf8' });
    },
  };
}

export async function startHarness(options: { uncapped?: boolean; extraArgs?: string[]; cacheDir?: string } = {}): Promise<Harness> {
  const source = argValue('source-sha');
  const server = await createServer({
    plugins: source ? [historicalSource(source)] : [],
    cacheDir: options.cacheDir,
    // No file watching: tools must not be interrupted by edits made while they run.
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    logLevel: 'warn',
  });
  await server.listen();
  const baseUrl = server.resolvedUrls?.local[0];
  if (!baseUrl) throw new Error('Vite did not report a local URL');
  const browser = await chromium.launch({
    args: [...GPU_ARGS, ...(options.uncapped ? UNCAPPED_ARGS : []), ...(options.extraArgs ?? [])],
  });

  return {
    server,
    browser,
    baseUrl,
    async open(query, size, prepare) {
      const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
      page.on('pageerror', (error) => console.error(`[pageerror] ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') console.error(`[console] ${message.text()}`);
      });
      await prepare?.(page);
      await page.goto(`${baseUrl}?play=1&${query}`);
      await page.waitForFunction(() => Boolean((window as Window & { __pop?: QaApi }).__pop));
      return page;
    },
    async close() {
      await browser.close();
      await server.close();
    },
  };
}

export function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

export function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}
