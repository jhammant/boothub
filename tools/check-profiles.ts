#!/usr/bin/env tsx
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { type ParsedManifest, parseManifest, renderManifest } from "../lib/manifest.ts";
import { BUILTIN_PROFILES } from "../lib/render.ts";

const repoRoot = join(import.meta.dirname, "..");

function advertisedProfilePaths(root: string): Set<string> {
  const paths = new Set<string>();
  const index = readFileSync(join(root, "static", "index.html"), "utf8");
  const llms = readFileSync(join(root, "static", "llms.txt"), "utf8");
  const pathPattern = "([a-z0-9][a-z0-9-]*(?:/[a-z0-9][a-z0-9-]*)?)";

  for (const match of index.matchAll(new RegExp(`<a\\s+[^>]*href=["']\\/${pathPattern}["']`, "gi"))) {
    if (match[1]) paths.add(match[1]);
  }
  for (const match of llms.matchAll(new RegExp(`\`boothub\\.dev/${pathPattern}\``, "g"))) {
    if (match[1]) paths.add(match[1]);
  }
  return paths;
}

function profileNames(paths: Set<string>): Set<string> {
  const names = new Set<string>(BUILTIN_PROFILES);
  for (const path of paths) {
    const name = path.split("/")[0];
    if (name) names.add(name);
  }
  return names;
}

function localManifestPath(root: string, name: string): string {
  return join(root, "profiles", name, "MANIFEST.md");
}

export function checkProfileFolder(root: string = repoRoot): string[] {
  const failures: string[] = [];
  const advertisedPaths = advertisedProfilePaths(root);
  const names = [...profileNames(advertisedPaths)].sort();

  for (const name of names) {
    const profileRoot = join(root, "profiles", name);
    const manifestPath = localManifestPath(root, name);
    if (!existsSync(manifestPath)) {
      failures.push(`${name}: missing ${relative(root, manifestPath)}`);
      continue;
    }

    try {
      const parsed = parseManifest(readFileSync(manifestPath, "utf8"));
      for (const preset of Object.keys(parsed.manifest.presets)) {
        renderManifest(parsed, { preset, resolveFromUrls: true });
      }
      for (const path of advertisedPaths) {
        const [advertisedName, preset] = path.split("/");
        if (advertisedName === name && preset && !parsed.manifest.presets[preset]) {
          failures.push(`${path}: advertised preset is missing from ${relative(root, manifestPath)}`);
        }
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
  const root = options.root ?? repoRoot;
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const advertisedPaths = advertisedProfilePaths(root);
  const names = [...(options.names ?? profileNames(advertisedPaths))].sort();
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
    let parsed: ParsedManifest;
    try {
      parsed = parseManifest(readFileSync(localManifestPath(root, name), "utf8"));
    } catch (error) {
      failures.push(`${name}: local manifest: ${(error as Error).message}`);
      continue;
    }

    const pagePaths = new Set<string>([name]);
    for (const preset of Object.keys(parsed.manifest.presets)) {
      pagePaths.add(`${name}/${preset}`);
    }
    for (const path of advertisedPaths) {
      if (path.split("/")[0] === name) pagePaths.add(path);
    }

    for (const path of pagePaths) {
      const profileUrl = `${baseUrl}/${path}?nocache=1`;
      const response = await get(profileUrl);
      if (!response) continue;
      const body = await response.text();
      if (response.status !== 200) {
        failures.push(`${path}: ${profileUrl} returned HTTP ${response.status}`);
      } else if (path === name) {
        try {
          parseManifest(body);
        } catch (error) {
          failures.push(`${name}: live manifest: ${(error as Error).message}`);
        }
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
      if (!fromResponse) continue;
      await fromResponse.text();
      if (fromResponse.status !== 200) {
        failures.push(
          `${name}: ${fromUrl} returned HTTP ${fromResponse.status}; the cached copy may be old`,
        );
      }
    }
  }
  return failures;
}

async function main(args: string[]) {
  let failures: string[];
  let names: Set<string>;
  if (args.length === 0) {
    failures = checkProfileFolder();
    names = profileNames(advertisedProfilePaths(repoRoot));
  } else if (args.length === 2 && args[0] === "--live") {
    names = profileNames(advertisedProfilePaths(repoRoot));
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
