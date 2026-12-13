import { Duration, RemovalPolicy, Stack, Validations, type StackProps } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as rds from "aws-cdk-lib/aws-rds";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import type { Construct } from "constructs";
import type { EnvConfig } from "./config";

export type DataStackProps = StackProps & { config: EnvConfig };

/**
 * Stateful resources: network, PostgreSQL, buckets, secrets. Kept apart from the app stack so that
 * replacing or deleting the app never touches data; termination protection is on for production.
 */
export class DataStack extends Stack {
  readonly vpc: ec2.Vpc;
  readonly db: rds.DatabaseInstance;
  readonly dbSecurityGroup: ec2.SecurityGroup;
  readonly mediaPrivate: s3.Bucket;
  readonly mediaPublic: s3.Bucket;
  readonly backups: s3.Bucket;
  /** Full postgres:// URL for the least-privileged app role (filled once by an operator, docs/infrastructure.md §4). */
  readonly appDatabaseUrl: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props: DataStackProps) {
    super(scope, id, props);
    const c = props.config;
    const name = (s: string) => `fengsu-${c.short}-${s}`;

    this.vpc = new ec2.Vpc(this, "Vpc", {
      maxAzs: 2,
      natGateways: c.natGateways,
      subnetConfiguration: [
        { name: "public", subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: "app", subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 22 },
        { name: "db", subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
      gatewayEndpoints: { S3: { service: ec2.GatewayVpcEndpointAwsService.S3 } },
    });
    this.vpc.addFlowLog("FlowLog", { trafficType: ec2.FlowLogTrafficType.REJECT });

    // --- PostgreSQL 16 (btree_gist is on the RDS allow-list; migrations create it as the master user) ---
    this.dbSecurityGroup = new ec2.SecurityGroup(this, "DbSg", { vpc: this.vpc, description: "PostgreSQL", allowAllOutbound: false });
    const params = new rds.ParameterGroup(this, "DbParams", {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16 }),
      parameters: {
        "rds.force_ssl": "1",
        // statement text may contain phone numbers: never log statements, only slow-query durations
        log_statement: "none",
        log_min_duration_statement: "2000",
        log_min_error_statement: "panic",
      },
    });
    this.db = new rds.DatabaseInstance(this, "Db", {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16 }),
      instanceType: new ec2.InstanceType(c.db.instanceClass),
      vpc: this.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [this.dbSecurityGroup],
      multiAz: c.db.multiAz,
      databaseName: "fengsu",
      credentials: rds.Credentials.fromGeneratedSecret("fengsu_admin", { secretName: name("db-admin") }),
      parameterGroup: params,
      storageType: rds.StorageType.GP3,
      allocatedStorage: c.db.allocatedStorageGiB,
      maxAllocatedStorage: c.db.maxAllocatedStorageGiB,
      storageEncrypted: true,
      // automated backups = point-in-time recovery within the retention window
      backupRetention: Duration.days(c.db.backupRetentionDays),
      preferredBackupWindow: "18:00-19:00", // 03:00–04:00 JST, before ops:retention at 04:00
      preferredMaintenanceWindow: "sun:19:30-sun:20:30",
      deletionProtection: c.db.deletionProtection,
      removalPolicy: RemovalPolicy.SNAPSHOT,
      autoMinorVersionUpgrade: true,
      cloudwatchLogsExports: ["postgresql"],
      publiclyAccessible: false,
      iamAuthentication: false,
      copyTagsToSnapshot: true,
    });

    const ack = Validations.of(this.db);
    ack.acknowledge({ id: "AwsSolutions-RDS11", reason: "Default port; the DB is in isolated subnets and its security group only admits the app and job tasks." });
    if (!c.db.multiAz) ack.acknowledge({ id: "AwsSolutions-RDS3", reason: `${c.name}: single-AZ to save cost; production is multi-AZ.` });
    if (!c.db.deletionProtection) ack.acknowledge({ id: "AwsSolutions-RDS10", reason: `${c.name}: fictional data only; production has deletion protection.` });
    Validations.of(this).acknowledge({
      id: "AwsSolutions-SMG4",
      reason: "Draft: rotation is scheduled after go-live (docs/infrastructure.md §7); the app URL secret is set by an operator.",
    });

    this.appDatabaseUrl = new secretsmanager.Secret(this, "AppDatabaseUrl", {
      secretName: name("app-database-url"),
      description: "postgres:// URL of the non-superuser app role, with sslmode=verify-full. Placeholder until set by an operator.",
      generateSecretString: { passwordLength: 32, excludePunctuation: true },
    });

    // --- Buckets: nothing is ever public; photos are served through the app (docs/media.md §5) ---
    const common: s3.BucketProps = {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      removalPolicy: RemovalPolicy.RETAIN,
    };
    const accessLogs = new s3.Bucket(this, "AccessLogs", {
      ...common,
      versioned: false,
      bucketName: `${name("s3-access-logs")}-${this.account}`,
      lifecycleRules: [{ expiration: Duration.days(365) }],
    });
    // Old versions are the photo "backup": a deleted/overwritten object can be restored for 30 days.
    const mediaLifecycle: s3.LifecycleRule[] = [
      { noncurrentVersionExpiration: Duration.days(30), abortIncompleteMultipartUploadAfter: Duration.days(1) },
      { expiredObjectDeleteMarker: true },
    ];
    this.mediaPrivate = new s3.Bucket(this, "MediaPrivate", {
      ...common,
      bucketName: `${name("media-private")}-${this.account}`,
      lifecycleRules: mediaLifecycle,
      serverAccessLogsBucket: accessLogs,
      serverAccessLogsPrefix: "media-private/",
    });
    this.mediaPublic = new s3.Bucket(this, "MediaPublic", {
      ...common,
      bucketName: `${name("media-public")}-${this.account}`,
      lifecycleRules: mediaLifecycle,
      serverAccessLogsBucket: accessLogs,
      serverAccessLogsPrefix: "media-public/",
    });
    // Encrypted dumps from scripts/ops/backup.sh (already age-encrypted client side).
    this.backups = new s3.Bucket(this, "Backups", {
      ...common,
      bucketName: `${name("backups")}-${this.account}`,
      lifecycleRules: [
        { transitions: [{ storageClass: s3.StorageClass.INFREQUENT_ACCESS, transitionAfter: Duration.days(30) }] },
        // backups hold guest PII: keep them well inside the 365-day anonymization period (docs/operations.md §2)
        { expiration: Duration.days(90), noncurrentVersionExpiration: Duration.days(7) },
      ],
      serverAccessLogsBucket: accessLogs,
      serverAccessLogsPrefix: "backups/",
    });
  }
}
