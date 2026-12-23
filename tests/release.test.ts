import { describe, expect, it } from "vitest";
import { runRelease, type Command } from "../tools/release.ts";

const VALID_HASH = "a".repeat(64);

function recorder() {
  const commands: Command[] = [];
  return {
    commands,
    run: async (command: Command) => {
      commands.push(command);
    },
  };
}

describe("runRelease", () => {
  it("runs all prechecks before stopping when admin-hash is missing", async () => {
    const { commands, run } = recorder();

    await expect(runRelease([], run)).rejects.toThrow("admin-hash is required");
    expect(commands.map((command) => [command.command, ...command.args])).toEqual([
      ["npm", "test"],
      ["npm", "run", "typecheck"],
      ["npm", "run", "check:profiles"],
    ]);
  });

  it.each([
    ["the documentation placeholder", "YOUR_ADMIN_HASH"],
    ["a raw token", "test-admin-hash"],
    ["an uppercase digest", "A".repeat(64)],
    ["a short digest", "abc123"],
  ])("stops before deployment for %s", async (_description, adminHash) => {
    const { commands, run } = recorder();

    await expect(runRelease(["-c", `admin-hash=${adminHash}`], run)).rejects.toThrow(
      "64-character lowercase SHA-256",
    );
    expect(commands).toHaveLength(3);
    expect(commands.some((command) => command.command === "cdk")).toBe(false);
  });

  it("stops before deployment when admin-hash is supplied more than once", async () => {
    const { commands, run } = recorder();

    await expect(
      runRelease(["-c", `admin-hash=${VALID_HASH}`, "-c", "admin-hash="], run),
    ).rejects.toThrow("exactly once");
    expect(commands.some((command) => command.command === "cdk")).toBe(false);
  });

  it("uses a pretended cdk deploy and then checks the live profiles", async () => {
    const { commands, run } = recorder();

    await runRelease(["-c", `admin-hash=${VALID_HASH}`], run);

    expect(commands.map((command) => [command.command, ...command.args])).toEqual([
      ["npm", "test"],
      ["npm", "run", "typecheck"],
      ["npm", "run", "check:profiles"],
      [
        "cdk",
        "deploy",
        "--require-approval",
        "never",
        "-c",
        `admin-hash=${VALID_HASH}`,
      ],
      ["npm", "run", "check:profiles", "--", "--live", "https://boothub.dev"],
    ]);
  });

  it("checks the custom domain used for the deployment", async () => {
    const { commands, run } = recorder();

    await runRelease(
      ["-c", `admin-hash=${VALID_HASH}`, "-c", "domain=example.com"],
      run,
    );

    expect(commands.at(-1)?.args).toEqual([
      "run",
      "check:profiles",
      "--",
      "--live",
      "https://example.com",
    ]);
  });
});
