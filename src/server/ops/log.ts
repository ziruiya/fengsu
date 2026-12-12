/**
 * 结构化日志与错误上报接入点（docs/operations.md §监控）。
 *   - 一行一个 JSON 写到 stdout/stderr：容器平台的日志收集（CloudWatch Logs、Cloud Logging 等）直接可用。
 *   - 写出前一律脱敏：电话号码样的数字串、凭证类键名、客人姓名/备注类键名都替换掉（§10：个人信息不进普通日志）。
 *   - ERROR_WEBHOOK_URL 设了才把错误摘要 POST 出去（接 Slack/自建收集器/Sentry 兼容网关）；不设就只写日志。
 *     不内置任何付费服务的 SDK。
 */

export type LogLevel = "debug" | "info" | "warn" | "error";
const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SECRET_KEY_RE = /pass(word)?|secret|token|cookie|authorization|api[_-]?key|session|pin|hash/i;
const PII_KEY_RE = /phone|customer|guest_?name|^name$|note|email|address|legal_name/i;
// 9〜15 位数字（可夹 - 与空格）：日本的固定电话/手机，也覆盖 +81 开头
const PHONE_RE = /(?:\+?\d[\d -]{7,}\d)/g;

export function redactString(s: string): string {
  return s.replace(PHONE_RE, (m) => (m.replace(/\D/g, "").length >= 9 ? "[redacted-number]" : m));
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[depth]";
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEY_RE.test(k)) out[k] = "[secret]";
    else if (PII_KEY_RE.test(k)) out[k] = "[pii]";
    else out[k] = redact(v, depth + 1);
  }
  return out;
}

function minLevel(): LogLevel {
  const v = process.env.LOG_LEVEL as LogLevel | undefined;
  if (v && v in ORDER) return v;
  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

export function log(level: LogLevel, msg: string, fields: Record<string, unknown> = {}): void {
  if (ORDER[level] < ORDER[minLevel()]) return;
  const line = JSON.stringify({
    t: new Date().toISOString(),
    level,
    env: process.env.APP_ENV ?? process.env.NODE_ENV ?? "development",
    msg: redactString(msg),
    ...(redact(fields) as Record<string, unknown>),
  });
  if (level === "error" || level === "warn") process.stderr.write(line + "\n");
  else process.stdout.write(line + "\n");
}

export type ErrorContext = {
  /** 只放路径（不含查询串） */
  path?: string;
  method?: string;
  routeType?: string;
  routePath?: string;
  [k: string]: unknown;
};

/** 错误摘要：消息与堆栈都过脱敏；PG 错误带上 SQLSTATE（FSxxx 等业务码），不带参数值 */
export function describeError(err: unknown): { name: string; message: string; code?: string; digest?: string; stack?: string } {
  const e = (typeof err === "object" && err !== null ? err : { message: String(err) }) as {
    name?: string;
    message?: string;
    code?: unknown;
    digest?: unknown;
    stack?: string;
  };
  return {
    name: e.name ?? "Error",
    message: redactString(e.message ?? String(err)).slice(0, 500),
    code: typeof e.code === "string" ? e.code : undefined,
    digest: typeof e.digest === "string" ? e.digest : undefined,
    stack: e.stack ? redactString(e.stack).split("\n").slice(0, 12).join("\n") : undefined,
  };
}

export async function reportError(err: unknown, context: ErrorContext = {}): Promise<void> {
  const error = describeError(err);
  const ctx = redact(context) as Record<string, unknown>;
  log("error", error.message, { error, ...ctx });
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ env: process.env.APP_ENV ?? "development", at: new Date().toISOString(), error, context: ctx }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (sendErr) {
    log("warn", "error webhook failed", { reason: describeError(sendErr).message });
  }
}

/** 只保留路径，丢掉查询串与片段（查询串里可能有日期等参数，但绝不能把电话带进日志） */
export function pathOnly(urlOrPath: string): string {
  const i = urlOrPath.search(/[?#]/);
  return i === -1 ? urlOrPath : urlOrPath.slice(0, i);
}
