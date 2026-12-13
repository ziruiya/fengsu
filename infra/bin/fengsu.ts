import { App, Tags, Validations } from "aws-cdk-lib";
import { AwsSolutionsChecks } from "cdk-nag";
import { AppStack } from "../lib/app-stack";
import { ENVIRONMENTS, REGION, type EnvName } from "../lib/config";
import { DataStack } from "../lib/data-stack";

/**
 *   npx cdk synth -c env=staging            (no AWS credentials needed)
 *   npx cdk synth -c env=production -c certificateArn=arn:aws:acm:ap-northeast-1:... -c baseUrl=https://... \
 *     -c imageTag=<git sha> -c alarmEmail=ops@... -c backupAgeRecipients="age1..."
 * Deploying is a separate, owner-approved step (docs/infrastructure.md §6).
 */
const app = new App();
const envName = (app.node.tryGetContext("env") ?? "staging") as EnvName;
const config = ENVIRONMENTS[envName];
if (!config) throw new Error(`unknown env "${envName}" (staging | production)`);
const ctx = (k: string): string | undefined => app.node.tryGetContext(k) || undefined;

// Account comes from the deploying credentials; synth without credentials stays account-agnostic.
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: REGION };
const prefix = `Fengsu-${config.short}`;

const data = new DataStack(app, `${prefix}-Data`, {
  env,
  config,
  terminationProtection: config.name === "production",
  description: `fengsu ${config.name}: network, PostgreSQL 16, buckets, secrets`,
});
const web = new AppStack(app, `${prefix}-App`, {
  env,
  config,
  data,
  baseUrl: ctx("baseUrl") ?? `https://${config.short}.example.invalid`,
  certificateArn: ctx("certificateArn"),
  imageTag: ctx("imageTag") ?? "unset",
  alarmEmail: ctx("alarmEmail"),
  backupAgeRecipients: ctx("backupAgeRecipients"),
  description: `fengsu ${config.name}: ECS Fargate web + scheduled jobs + alarms`,
});
web.addStackDependency(data);

Tags.of(app).add("project", "fengsu");
Tags.of(app).add("environment", config.name);

Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
