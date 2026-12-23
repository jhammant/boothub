# boothub

> Bootstrap any AI agent (Claude Code, Cursor, Codex, Aider…) from one URL. Profiles in GitHub. Swarms on us.

Live at **[boothub.dev](https://boothub.dev)**. Built-in default profiles + a personal reference profile at [`jhammant/boothub-profile`](https://github.com/jhammant/boothub-profile).

```text
"Hey Claude, fetch boothub.dev/starter/swarm and bootstrap me."
```

The agent fetches a YAML+markdown manifest, shows a diff, asks per-bundle approval, then writes skills / slash commands / hooks / MCP configs / `CLAUDE.md` / `AGENTS.md` into your project — and stands up a coordinated multi-agent swarm.

## What's live (v0)

- ✅ **Manifest router**: `boothub.dev/USERNAME[/PRESET]?ref=...&target=...`
  - Reads `github.com/USERNAME/boothub-profile/MANIFEST.md`
  - Filters by preset, returns `text/markdown`
  - 5-minute edge cache, `?nocache=1` bypass
- ✅ **Hosted swarm coordination** (the product wedge):
  - `POST /api/auth/claim-key` — issue a scoped token
  - `POST /api/swarm/{scope}/notes` — write
  - `GET  /api/swarm/{scope}/notes` — list (newest first)
  - `DELETE /api/swarm/{scope}/notes/{ts}/{id}` — owner-only redact
  - `POST /api/swarm/{scope}/synthesize` — server-side aggregation
- ✅ **`@jhammant/swarm-mcp`** npm package — MCP server exposing tools `swarm_write`, `swarm_read`, `swarm_synthesize`, `swarm_status` to any MCP-capable agent
- ✅ **Reference profile** (`jhammant/boothub-profile`) with 4 presets: `default` / `lite` / `swarm` / `swarm-pro` and 8 bundles
- ✅ **Web app** at `/app/claim.html`, `/app/scope.html` — issue claim-keys, view scope notes
- ✅ **`/boothub save`** slash command — capture local agent customisations into the published profile

## Architecture

```text
boothub.dev (CloudFront)
├─ S3 bucket            → /, /about.html, /app/*
├─ ManifestFn (Lambda)  → /USERNAME, /USERNAME/PRESET (no auth, GitHub-backed)
└─ SwarmFn (Lambda)     → /api/swarm/*, /api/auth/* (DynamoDB-backed)
                          auth: ClaimKey header (Cognito federation deferred)
```

All AWS, all CDK. CloudFront in `us-east-1`, certificate in ACM, DNS in Route53.

## Try it

Built-in profiles (no GitHub account needed):
- `curl https://boothub.dev/starter` — minimal CLAUDE.md + commands
- `curl https://boothub.dev/starter/swarm` — + GitHub-as-shared-memory
- `curl https://boothub.dev/team-quad` — 4-persona multi-agent setup

User-owned profiles (GitHub-backed):
- `curl https://boothub.dev/jhammant/swarm` — a real personal profile, for reference

Other:
- Issue a claim-key: visit [boothub.dev/app/claim.html](https://boothub.dev/app/claim.html)
- Write a swarm note from your agent (after `npx @jhammant/swarm-mcp login`)

## Make your own profile

Two options:

**Tweak a built-in** (lives in this repo at `profiles/<name>/`): edit a starter
profile, run `npx tsx tools/validate.ts profiles/<name>/MANIFEST.md`, open a PR.

**Personal profile** (lives in your own GitHub repo):
1. Create a public repo at `github.com/YOURNAME/boothub-profile`
2. Drop in a `MANIFEST.md` (see [`jhammant/boothub-profile`](https://github.com/jhammant/boothub-profile) for an example)
3. Push. `boothub.dev/YOURNAME` serves it immediately (5min cache).

## Local development

```bash
git clone git@github.com:jhammant/boothub.git
cd boothub
npm install
npm test                                # 20/20 vitest cases
npm run dev:lambda                      # local manifest endpoint on :8788
curl http://localhost:8788/jhammant     # against the live GitHub repo
```

## Release

```bash
npm run release -- -c admin-hash="$ADMIN_HASH"
```

Set `ADMIN_HASH` to the current token's lowercase SHA-256 hexadecimal digest.
This runs the tests, type check and profile checks before and after deployment.
See `docs/aws-deployment.md` for first-time setup, custom domains, the full topology and cost notes.

## Repos

- [`jhammant/boothub`](https://github.com/jhammant/boothub) — codebase (this repo)
- [`jhammant/boothub-profile`](https://github.com/jhammant/boothub-profile) — reference profile

## Sharing a swarm with someone else

Multiple users can write to one swarm scope today via the session/share flow:

```bash
# 1. Owner creates a session — gets a share URL + memorable password + their own claim-key
curl -sX POST https://boothub.dev/api/sessions \
  -H 'content-type: application/json' \
  -d '{"scope":"my-project","ttl_hours":24}' | jq

# 2. Owner sends the share_url + password to a teammate over any channel
# 3. Teammate joins — gets their *own* claim-key for the same scope
curl -sX POST https://boothub.dev/api/sessions/<sid>/join \
  -H 'content-type: application/json' \
  -d '{"password":"swift-otter-mango-quill"}' | jq

# 4. Both users can now POST/GET notes against /api/swarm/my-project/notes with their own keys.
#    Each user can only redact their own notes (note.owner_id is per-claim-key).
```

The browser-rendered join page lives at `boothub.dev/s/<sid>` — open it
in a browser to join interactively, or fetch it from an agent for the markdown
form that walks the agent through the same flow.

## What's deferred from v0

- Cognito multi-provider sign-in (email magic link + GitHub + Google) — currently anonymous claim-by-key only
- Profile search / discovery
- Skill marketplace

## Documentation

- [`docs/manifest-spec.md`](./docs/manifest-spec.md) — schema reference
- [`docs/trust-model.md`](./docs/trust-model.md) — what site / agent / manifest can do
- [`docs/swarm-patterns.md`](./docs/swarm-patterns.md) — Pattern A / B / C / D
- [`docs/swarm-github-memory.md`](./docs/swarm-github-memory.md) — Watson pattern howto
- [`docs/secrets-with-age.md`](./docs/secrets-with-age.md) — keypair gen + encryption
- [`docs/aws-deployment.md`](./docs/aws-deployment.md) — stack topology
- [`ideas.md`](./ideas.md) — design notes from initial exploration

## License

MIT.
