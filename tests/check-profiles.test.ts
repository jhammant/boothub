import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseManifest, renderManifest } from "../lib/manifest.ts";
import { checkLiveProfiles, checkProfileFolder } from "../tools/check-profiles.ts";

const repoRoot = join(__dirname, "..");
const temporaryRoots: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        }),
    ),
  );
});

describe("checkProfileFolder", () => {
  it("accepts the advertised profiles and renders every preset", () => {
    expect(checkProfileFolder(repoRoot)).toEqual([]);
  });

  it("names an advertised profile whose manifest is missing", () => {
    const root = mkdtempSync(join(tmpdir(), "boothub-profiles-"));
    temporaryRoots.push(root);
    cpSync(join(repoRoot, "profiles"), join(root, "profiles"), { recursive: true });
    cpSync(join(repoRoot, "static"), join(root, "static"), { recursive: true });
    rmSync(join(root, "profiles", "team-duo", "MANIFEST.md"));

    const failures = checkProfileFolder(root);

    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("team-duo");
    expect(failures[0]).toContain("MANIFEST.md");
  });
});

describe("checkLiveProfiles", () => {
  it("names a profile whose live address returns 403", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(403).end("access denied");
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("expected a TCP server");

    const failures = await checkLiveProfiles({
      baseUrl: `http://127.0.0.1:${address.port}`,
      names: ["team-duo"],
      delayMs: 0,
    });

    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("team-duo");
    expect(failures[0]).toContain("403");
  });

  it("checks every preset and referenced file", async () => {
    let baseUrl = "";
    const requests: string[] = [];
    const server = createServer((request, response) => {
      requests.push(request.url ?? "");
      if (request.url?.startsWith("/_assets/profiles/team-duo/")) {
        response.writeHead(200).end("context");
        return;
      }
      if (["/team-duo", "/team-duo/hosted", "/team-duo/lite"].includes(request.url ?? "")) {
        const source = readFileSync(
          join(repoRoot, "profiles", "team-duo", "MANIFEST.md"),
          "utf8",
        );
        const rendered = renderManifest(parseManifest(source), { resolveFromUrls: true }).replaceAll(
          "https://boothub.dev",
          baseUrl,
        );
        response.writeHead(200, { "content-type": "text/markdown" }).end(rendered);
        return;
      }
      response.writeHead(404).end("not found");
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("expected a TCP server");
    baseUrl = `http://127.0.0.1:${address.port}`;

    const failures = await checkLiveProfiles({
      baseUrl,
      names: ["team-duo"],
      delayMs: 0,
    });

    expect(failures).toEqual([]);
    expect(requests).toContain("/team-duo");
    expect(requests).toContain("/team-duo/hosted");
    expect(requests).toContain("/team-duo/lite");
    expect(requests).toContain("/_assets/profiles/team-duo/project/CLAUDE.md");
  });
});
