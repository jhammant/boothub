import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { BoothubStack } from "../infra/lib/boothub-stack.ts";

describe("BoothubStack profile assets", () => {
  it("does not let the static deployment prune profile assets", () => {
    const account = "123456789012";
    const domainName = "example.com";
    const region = "us-east-1";
    const app = new App({
      context: {
        [`hosted-zone:account=${account}:domainName=${domainName}:region=${region}`]: {
          Id: "/hostedzone/TESTZONE",
          Name: `${domainName}.`,
        },
      },
    });
    const stack = new BoothubStack(app, "TestStack", {
      domainName,
      env: { account, region },
    });
    const template = Template.fromStack(stack);
    const deployments = template.findResources("Custom::CDKBucketDeployment");
    const staticDeploy = Object.entries(deployments).find(([logicalId]) =>
      logicalId.startsWith("StaticDeploy"),
    );

    expect(staticDeploy).toBeDefined();
    expect(staticDeploy?.[1].Properties.Prune).toBe(false);
  });
});
