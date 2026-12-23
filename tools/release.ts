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

function adminHash(args: string[]): string | undefined {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "-c" || arg === "--context") {
      const context = args[index + 1];
      if (context?.startsWith("admin-hash=")) return context.slice("admin-hash=".length) || undefined;
    }
    for (const prefix of ["-c=admin-hash=", "--context=admin-hash="]) {
      if (arg.startsWith(prefix)) return arg.slice(prefix.length) || undefined;
    }
  }
  return undefined;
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

  if (!adminHash(deployArgs)) {
    throw new Error("admin-hash is required; run npm run release -- -c admin-hash=...");
  }

  await run({
    command: "cdk",
    args: ["deploy", "--require-approval", "never", ...deployArgs],
    cwd: join(repoRoot, "infra"),
  });
  await run({
    command: "npm",
    args: ["run", "check:profiles", "--", "--live", "https://boothub.dev"],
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
