/**
 * Per-environment settings. Values that differ between staging and production live here, never in the stacks.
 * Anything account-specific (certificate ARN, alarm e-mail, backup public keys) comes from `-c key=value`
 * at synth/deploy time so this file stays free of real identifiers.
 */
export type EnvName = "staging" | "production";

export type EnvConfig = {
  name: EnvName;
  /** Short prefix used in resource names: fengsu-<short>-... (matches deploy/env/*.env.example) */
  short: "staging" | "prod";
  db: {
    instanceClass: string; // e.g. t4g.micro → ec2.InstanceType
    multiAz: boolean;
    allocatedStorageGiB: number;
    maxAllocatedStorageGiB: number;
    backupRetentionDays: number;
    deletionProtection: boolean;
  };
  app: { cpu: number; memoryMiB: number; desiredCount: number };
  natGateways: number;
  logRetentionDays: number;
};

export const ENVIRONMENTS: Record<EnvName, EnvConfig> = {
  staging: {
    name: "staging",
    short: "staging",
    db: {
      instanceClass: "t4g.micro",
      multiAz: false,
      allocatedStorageGiB: 20,
      maxAllocatedStorageGiB: 50,
      backupRetentionDays: 7,
      deletionProtection: false,
    },
    app: { cpu: 512, memoryMiB: 1024, desiredCount: 1 },
    natGateways: 1,
    logRetentionDays: 30,
  },
  production: {
    name: "production",
    short: "prod",
    db: {
      instanceClass: "t4g.small",
      multiAz: true,
      allocatedStorageGiB: 20,
      maxAllocatedStorageGiB: 100,
      backupRetentionDays: 14,
      deletionProtection: true,
    },
    app: { cpu: 1024, memoryMiB: 2048, desiredCount: 1 },
    natGateways: 1,
    logRetentionDays: 90,
  },
};

/** All resources live in Tokyo (計画書 / docs/deployment.md). */
export const REGION = "ap-northeast-1";
