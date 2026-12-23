#!/usr/bin/env tsx
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { parseManifest, renderManifest } from "../lib/manifest.ts";
import { BUILTIN_PROFILES } from "../lib/render.ts";

const repoRoot = join(import.meta.dirname, "..");

function advertisedProfileNames(root: string): Set<string> {
  const names = new Set<string>(BUILTIN_PROFILES);
  const index = readFileSync(join(root, "static", "index.html"), "utf8");
  const llms = readFileSync(join(root, "static", "llms.txt"), "utf8");

  for (const match of index.matchAll(/<a\s+[^>]*href=["']\/([a-z0-9][a-z0-9-]*)(?:\/[^"']*)?["']/gi)) {
    if (match[1]) names.add(match[1]);
  }
  for (const match of llms.matchAll(/`boothub\.dev\/([a-z0-9][a-z0-9-]*)(?:\/[a-z0-9-]+)?`/g)) {
    if (match[1]) names.add(match[1]);
  }
  return names;
}

export function checkProfileFolder(root: string = repoRoot): string[] {
  const failures: string[] = [];
  const names = [...advertisedProfileNames(root)].sort();

  for (const name of names) {
    const profileRoot = join(root, "profiles", name);
    const manifestPath = join(profileRoot, "MANIFEST.md");
    if (!existsSync(manifestPath)) {
      failures.push(`${name}: missing ${relative(root, manifestPath)}`);
      continue;
    }

    try {
      const parsed = parseManifest(readFileSync(manifestPath, "utf8"));
      for (const preset of Object.keys(parsed.manifest.presets)) {
        renderManifest(parsed, { preset, resolveFromUrls: true });
      }
      for (const bundle of parsed.manifest.bundles) {
        if (bundle.kind !== "files") continue;
        for (const file of bundle.files) {
          if (!file.from) continue;
          const filePath = join(profileRoot, file.from);
          if (!existsSync(filePath)) {
            failures.push(`${name}: missing from file ${relative(root, filePath)}`);
          }
        }
      }
    } catch (error) {
      failures.push(`${name}: ${(error as Error).message}`);
    }
  }
  return failures;
}

export interface LiveProfileCheckOptions {
  baseUrl: string;
  root?: string;
  names?: string[];
  fetch?: typeof globalThis.fetch;
  delayMs?: number;
}

export async function checkLiveProfiles(options: LiveProfileCheckOptions): Promise<string[]> {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const names = [...(options.names ?? advertisedProfileNames(options.root ?? repoRoot))].sort();
  const fetcher = options.fetch ?? globalThis.fetch;
  const delayMs = options.delayMs ?? 1000;
  const failures: string[] = [];
  let lastRequest = 0;

  async function get(url: string): Promise<Response | undefined> {
    const wait = delayMs - (Date.now() - lastRequest);
    if (lastRequest && wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequest = Date.now();
    try {
      return await fetcher(url);
    } catch (error) {
      failures.push(`${url}: ${(error as Error).message}`);
      return undefined;
    }
  }

  for (const name of names) {
    const profileUrl = `${baseUrl}/${name}`;
    const response = await get(profileUrl);
    if (!response) continue;
    if (response.status !== 200) {
      failures.push(`${name}: ${profileUrl} returned HTTP ${response.status}`);
      continue;
    }

    try {
      const parsed = parseManifest(await response.text());
      for (const preset of Object.keys(parsed.manifest.presets)) {
        if (preset === "default") continue;
        const presetUrl = `${baseUrl}/${name}/${preset}`;
        const presetResponse = await get(presetUrl);
        if (presetResponse && presetResponse.status !== 200) {
          failures.push(`${name}/${preset}: ${presetUrl} returned HTTP ${presetResponse.status}`);
        }
      }

      const fromUrls = new Set<string>();
      for (const bundle of parsed.manifest.bundles) {
        if (bundle.kind !== "files") continue;
        for (const file of bundle.files) {
          if (!file.from) continue;
          fromUrls.add(new URL(file.from, `${baseUrl}/_assets/profiles/${name}/`).toString());
        }
      }
      for (const fromUrl of fromUrls) {
        const fromResponse = await get(fromUrl);
        if (fromResponse && fromResponse.status !== 200) {
          failures.push(`${name}: ${fromUrl} returned HTTP ${fromResponse.status}`);
        }
      }
    } catch (error) {
      failures.push(`${name}: ${(error as Error).message}`);
    }
  }
  return failures;
}

async function main(args: string[]) {
  let failures: string[];
  let names: Set<string> | string[];
  if (args.length === 0) {
    failures = checkProfileFolder();
    names = advertisedProfileNames(repoRoot);
  } else if (args.length === 2 && args[0] === "--live") {
    names = advertisedProfileNames(repoRoot);
    failures = await checkLiveProfiles({ baseUrl: args[1]! });
  } else {
    console.error("usage: npm run check:profiles [-- --live https://boothub.dev]");
    process.exitCode = 2;
    return;
  }

  if (failures.length) {
    for (const failure of failures) console.error(`Profile check failed: ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Profile check passed (${names.size} profiles).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
