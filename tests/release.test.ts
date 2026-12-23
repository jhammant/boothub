import { describe, expect, it } from "vitest";
import { runRelease, type Command } from "../tools/release.ts";

describe("runRelease", () => {
  it("runs all prechecks before stopping when admin-hash is missing", async () => {
    const commands: Command[] = [];
    const run = async (command: Command) => {
      commands.push(command);
    };

    await expect(runRelease([], run)).rejects.toThrow("admin-hash is required");
    expect(commands.map((command) => [command.command, ...command.args])).toEqual([
      ["npm", "test"],
      ["npm", "run", "typecheck"],
      ["npm", "run", "check:profiles"],
    ]);
  });

  it("uses a pretended cdk deploy and then checks the live profiles", async () => {
    const commands: Command[] = [];
    const run = async (command: Command) => {
      commands.push(command);
    };

    await runRelease(["-c", "admin-hash=test-admin-hash"], run);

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
        "admin-hash=test-admin-hash",
      ],
      ["npm", "run", "check:profiles", "--", "--live", "https://boothub.dev"],
    ]);
  });
});
