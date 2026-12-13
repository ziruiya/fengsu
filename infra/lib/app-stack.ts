import { Annotations, Duration, RemovalPolicy, Stack, TimeZone, Validations, type StackProps } from "aws-cdk-lib";
import * as certificatemanager from "aws-cdk-lib/aws-certificatemanager";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecr from "aws-cdk-lib/aws-ecr";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as ecsPatterns from "aws-cdk-lib/aws-ecs-patterns";
import * as events from "aws-cdk-lib/aws-events";
import * as eventsTargets from "aws-cdk-lib/aws-events-targets";
import * as elbv2 from "aws-cdk-lib/aws-elasticloadbalancingv2";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as schedulerTargets from "aws-cdk-lib/aws-scheduler-targets";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import type { Construct } from "constructs";
import type { EnvConfig } from "./config";
import type { DataStack } from "./data-stack";

export type AppStackProps = StackProps & {
  config: EnvConfig;
  data: DataStack;
  /** https://... public base URL (APP_BASE_URL). */
  baseUrl: string;
  /** ACM certificate in ap-northeast-1 for the ALB. Without it the stack synthesizes with HTTP only (draft/synth use). */
  certificateArn?: string;
  imageTag: string;
  alarmEmail?: string;
  /** age public keys (one per line) for scripts/ops/backup.sh. Without them the backup schedule is not created. */
  backupAgeRecipients?: string;
};

const JOB_GROUP = "fengsu-jobs";

/**
 * Stateless part: ECS Fargate web service behind an ALB, one-shot scheduled jobs (docs/operations.md §1),
 * logs and alarms. Every task runs the same image; jobs differ only in the command.
 */
export class AppStack extends Stack {
  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);
    const { config: c, data } = props;
    const name = (s: string) => `fengsu-${c.short}-${s}`;

    const repo = new ecr.Repository(this, "Repo", {
      repositoryName: name("app"),
      imageScanOnPush: true,
      imageTagMutability: ecr.TagMutability.IMMUTABLE,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [{ maxImageCount: 30 }],
    });
    const image = ecs.ContainerImage.fromEcrRepository(repo, props.imageTag);

    const cluster = new ecs.Cluster(this, "Cluster", {
      vpc: data.vpc,
      clusterName: name("cluster"),
      containerInsightsV2: ecs.ContainerInsights.ENABLED,
    });
    const logGroup = new logs.LogGroup(this, "Logs", {
      logGroupName: `/fengsu/${c.short}/app`,
      retention: c.logRetentionDays as logs.RetentionDays,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // Same keys as deploy/env/<env>.env.example; secrets never appear in the task definition as plain text.
    const environment: Record<string, string> = {
      APP_ENV: c.name,
      NODE_ENV: "production",
      APP_BASE_URL: props.baseUrl,
      APP_RELEASE: props.imageTag,
      STORAGE_BUCKET: data.mediaPrivate.bucketName,
      STORAGE_PUBLIC_BUCKET: data.mediaPublic.bucketName,
      STORAGE_REGION: this.region,
      SITE_INDEXABLE: "false", // pilot: stays closed until the owner says otherwise
      TRUSTED_PROXY_HOPS: "1", // the ALB appends exactly one X-Forwarded-For entry
      LOG_LEVEL: "info",
    };
    const secrets = { DATABASE_URL: ecs.Secret.fromSecretsManager(data.appDatabaseUrl) };

    // ---------- web ----------
    const certificate = props.certificateArn
      ? certificatemanager.Certificate.fromCertificateArn(this, "Cert", props.certificateArn)
      : undefined;
    if (!certificate) {
      Annotations.of(this).addWarningV2("fengsu:no-certificate", "No certificateArn context: the ALB listens on HTTP only. Never deploy like this.");
    }
    const web = new ecsPatterns.ApplicationLoadBalancedFargateService(this, "Web", {
      cluster,
      serviceName: name("web"),
      cpu: c.app.cpu,
      memoryLimitMiB: c.app.memoryMiB,
      desiredCount: c.app.desiredCount,
      runtimePlatform: { cpuArchitecture: ecs.CpuArchitecture.ARM64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX },
      taskSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      publicLoadBalancer: true,
      certificate,
      protocol: certificate ? elbv2.ApplicationProtocol.HTTPS : elbv2.ApplicationProtocol.HTTP,
      redirectHTTP: Boolean(certificate),
      sslPolicy: certificate ? elbv2.SslPolicy.RECOMMENDED_TLS : undefined,
      circuitBreaker: { rollback: true },
      minHealthyPercent: 100,
      maxHealthyPercent: 200,
      enableExecuteCommand: false,
      taskImageOptions: {
        image,
        containerPort: 3000,
        environment,
        secrets,
        logDriver: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: "web" }),
      },
    });
    web.targetGroup.configureHealthCheck({ path: "/api/health", healthyHttpCodes: "200", interval: Duration.seconds(30) });
    web.targetGroup.setAttribute("deregistration_delay.timeout_seconds", "30");
    web.loadBalancer.setAttribute("routing.http.drop_invalid_header_fields.enabled", "true");
    // ALB access logs (client IP + path only; booking details never travel in URLs, docs/security.md)
    const albLogs = new s3.Bucket(this, "AlbLogs", {
      bucketName: `${name("alb-logs")}-${this.account}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [{ expiration: Duration.days(90) }],
    });
    Validations.of(albLogs).acknowledge({ id: "AwsSolutions-S1", reason: "This bucket only receives ALB access logs." });
    web.loadBalancer.logAccessLogs(albLogs, "alb");
    Validations.of(web.loadBalancer).acknowledge({ id: "AwsSolutions-EC23", reason: "Public website: the ALB must accept 0.0.0.0/0 on 80/443." });
    // Ingress rules on the DB security group are created here (not in DataStack) so the data stack never
    // depends on the app stack: the app stack can then be destroyed/recreated freely.
    const allowDb = (id: string, from: ec2.ISecurityGroup, desc: string) =>
      new ec2.CfnSecurityGroupIngress(this, id, {
        groupId: data.dbSecurityGroup.securityGroupId,
        sourceSecurityGroupId: from.securityGroupId,
        ipProtocol: "tcp",
        fromPort: 5432,
        toPort: 5432,
        description: desc,
      });
    for (const sg of web.service.connections.securityGroups) allowDb("WebToDb", sg, "web to postgres");
    data.mediaPrivate.grantReadWrite(web.taskDefinition.taskRole);
    data.mediaPrivate.grantDelete(web.taskDefinition.taskRole);
    data.mediaPublic.grantReadWrite(web.taskDefinition.taskRole);
    data.mediaPublic.grantDelete(web.taskDefinition.taskRole);

    // ---------- one-shot jobs (EventBridge Scheduler → ECS RunTask) ----------
    const jobSg = new ec2.SecurityGroup(this, "JobSg", { vpc: data.vpc, description: "scheduled jobs" });
    allowDb("JobsToDb", jobSg, "jobs to postgres");

    const job = (id: string, command: string[], extra: { environment?: Record<string, string>; secrets?: Record<string, ecs.Secret> } = {}) => {
      const td = new ecs.FargateTaskDefinition(this, `${id}Task`, {
        cpu: 512,
        memoryLimitMiB: 1024,
        runtimePlatform: { cpuArchitecture: ecs.CpuArchitecture.ARM64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX },
      });
      td.addContainer("job", {
        image,
        command,
        environment: { ...environment, ...extra.environment },
        secrets: { ...secrets, ...extra.secrets },
        logging: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: id.toLowerCase() }),
      });
      return td;
    };
    const target = (td: ecs.FargateTaskDefinition) =>
      new schedulerTargets.EcsRunFargateTask(cluster, {
        taskDefinition: td,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        securityGroups: [jobSg],
        group: JOB_GROUP,
        retryAttempts: 2,
      });

    const retention = job("Retention", ["npm", "run", "ops:retention"]);
    new scheduler.Schedule(this, "RetentionSchedule", {
      description: "personal-data retention / anonymization (daily 04:00 JST)",
      schedule: scheduler.ScheduleExpression.cron({ hour: "4", minute: "0", timeZone: TimeZone.ASIA_TOKYO }),
      target: target(retention),
    });

    const sweep = job("MediaSweep", ["npm", "run", "media:sweep"]);
    data.mediaPrivate.grantRead(sweep.taskRole);
    data.mediaPrivate.grantDelete(sweep.taskRole);
    data.mediaPublic.grantRead(sweep.taskRole);
    data.mediaPublic.grantDelete(sweep.taskRole);
    new scheduler.Schedule(this, "MediaSweepSchedule", {
      description: "remove orphaned / retired photo objects (hourly)",
      schedule: scheduler.ScheduleExpression.rate(Duration.hours(1)),
      target: target(sweep),
    });

    if (props.backupAgeRecipients) {
      // backup.sh needs a recipients *file*; the public keys are not secret, so they travel as an env var.
      const backup = job(
        "Backup",
        ["sh", "-c", 'printf "%s\\n" "$BACKUP_AGE_RECIPIENTS_TEXT" > /tmp/age-recipients.txt && BACKUP_AGE_RECIPIENTS=/tmp/age-recipients.txt npm run ops:backup'],
        {
          environment: {
            BACKUP_AGE_RECIPIENTS_TEXT: props.backupAgeRecipients,
            BACKUP_DIR: "/tmp/backups",
            BACKUP_KEEP_DAYS: "0",
            BACKUP_S3_URI: data.backups.s3UrlForObject(c.short),
          },
        },
      );
      data.backups.grantPut(backup.taskRole);
      new scheduler.Schedule(this, "BackupSchedule", {
        description: "encrypted logical backup to the backups bucket (daily 05:00 JST)",
        schedule: scheduler.ScheduleExpression.cron({ hour: "5", minute: "0", timeZone: TimeZone.ASIA_TOKYO }),
        target: target(backup),
      });
    } else {
      Annotations.of(this).addWarningV2("fengsu:no-backup", "No backupAgeRecipients context: the daily encrypted backup is not scheduled (RDS PITR still applies).");
    }

    const stackAck = Validations.of(this);
    stackAck.acknowledge({
      id: "AwsSolutions-ECS2",
      reason: "Only non-secret configuration is passed as environment variables; DATABASE_URL comes from Secrets Manager.",
    });
    stackAck.acknowledge({
      id: "AwsSolutions-IAM5",
      reason: "Object-level wildcards come from grant*() on the fengsu media/backup buckets only (bucket/*), the minimum the S3 API allows.",
    });

    // ---------- alarms ----------
    const topic = new sns.Topic(this, "Alarms", { topicName: name("alarms"), enforceSSL: true });
    if (props.alarmEmail) topic.addSubscription(new subs.EmailSubscription(props.alarmEmail));
    const notify = new cwActions.SnsAction(topic);
    const alarm = (id: string, metric: cloudwatch.Metric, threshold: number, desc: string, op = cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD) =>
      metric
        .createAlarm(this, id, {
          alarmDescription: desc,
          threshold,
          evaluationPeriods: 1,
          comparisonOperator: op,
          treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        })
        .addAlarmAction(notify);

    alarm("Unhealthy", web.targetGroup.metrics.unhealthyHostCount({ period: Duration.minutes(1) }), 1, "web task failing /api/health");
    alarm("Http5xx", web.loadBalancer.metrics.httpCodeTarget(elbv2.HttpCodeTarget.TARGET_5XX_COUNT, { period: Duration.minutes(5) }), 10, "5xx from the app");
    alarm("DbCpu", data.db.metricCPUUtilization({ period: Duration.minutes(5) }), 80, "RDS CPU ≥ 80%");
    alarm(
      "DbStorage",
      data.db.metricFreeStorageSpace({ period: Duration.minutes(15) }),
      2 * 1024 ** 3,
      "RDS free storage < 2 GiB",
      cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
    );
    // Server-side errors are logged as {"level":"error",...} by src/server/ops/log.ts.
    const appErrors = new logs.MetricFilter(this, "AppErrors", {
      logGroup,
      filterPattern: logs.FilterPattern.stringValue("$.level", "=", "error"),
      metricNamespace: "fengsu",
      metricName: `${c.short}-app-errors`,
      metricValue: "1",
    });
    alarm("AppErrorRate", appErrors.metric({ period: Duration.minutes(5), statistic: "Sum" }), 5, "≥5 app errors in 5 minutes");

    // Any scheduled job that exits non-zero (ops:retention, media:sweep, ops:backup) → notify.
    new events.Rule(this, "JobFailed", {
      description: "scheduled job exited non-zero",
      eventPattern: {
        source: ["aws.ecs"],
        detailType: ["ECS Task State Change"],
        detail: {
          clusterArn: [cluster.clusterArn],
          lastStatus: ["STOPPED"],
          group: [JOB_GROUP],
          containers: { exitCode: [{ "anything-but": 0 }] },
        },
      },
      targets: [new eventsTargets.SnsTopic(topic)],
    });
  }
}
