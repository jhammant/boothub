#!/usr/bin/env tsx
import { spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = join(import.meta.dirname, "..");

export interface Command {
  command: string;
  args: string[];
  cwd: string;
}

export type CommandRunner = (command: Command) => Promise<void>;

function contextValues(args: string[], name: string): string[] {
  const values: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "-c" || arg === "--context") {
      const context = args[index + 1];
      if (context?.startsWith(`${name}=`)) values.push(context.slice(name.length + 1));
    }
    for (const prefix of [`-c=${name}=`, `--context=${name}=`]) {
      if (arg.startsWith(prefix)) values.push(arg.slice(prefix.length));
    }
  }
  return values;
}

function runCommand(command: Command): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.command, command.args, {
      cwd: command.cwd,
      env: process.env,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command.command} exited with status ${code}`));
    });
  });
}

export async function runRelease(deployArgs: string[], run: CommandRunner = runCommand): Promise<void> {
  await run({ command: "npm", args: ["test"], cwd: repoRoot });
  await run({ command: "npm", args: ["run", "typecheck"], cwd: repoRoot });
  await run({ command: "npm", args: ["run", "check:profiles"], cwd: repoRoot });

  const adminHashes = contextValues(deployArgs, "admin-hash");
  if (adminHashes.length === 0) {
    throw new Error("admin-hash is required; run npm run release -- -c admin-hash=...");
  }
  if (adminHashes.length !== 1 || !/^[0-9a-f]{64}$/.test(adminHashes[0]!)) {
    throw new Error(
      "admin-hash must be supplied exactly once as a 64-character lowercase SHA-256 hexadecimal digest",
    );
  }
  const domains = contextValues(deployArgs, "domain");
  if (domains.length > 1 || (domains.length === 1 && !domains[0])) {
    throw new Error("domain must be supplied at most once with a non-empty value");
  }
  const liveUrl = `https://${domains[0] ?? "boothub.dev"}`;

  await run({
    command: "cdk",
    args: ["deploy", "--require-approval", "never", ...deployArgs],
    cwd: join(repoRoot, "infra"),
  });
  await run({
    command: "npm",
    args: ["run", "check:profiles", "--", "--live", liveUrl],
    cwd: repoRoot,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await runRelease(process.argv.slice(2));
  } catch (error) {
    console.error(`Release failed: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
