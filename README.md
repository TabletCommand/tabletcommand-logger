# tabletcommand-logger

Tablet Command shared logging and metrics library for Node.js services.

Version 4.0.2 uses **Pino** for structured JSON logging to `process.stdout`.

---

## Features

- **Pino JSON stdout engine**: High-performance, low-overhead JSON logging to stdout, ready for container log collection by Datadog Agent.
- **Strict Compile-Time Signature Enforcement**: Enforces Pino conventions `(obj, msg)` or `(msg)`. Legacy Winston-style inverted calls `(msg, obj)` fail TypeScript compilation with immediate compiler feedback.
- **Redaction**: Every log object, child binding, request body and serialized error is walked once, matching key names without case, `-` or `_`. Credentials (`apiKey`, `authToken`, `partnerKey`, ...) are cut to a 7-character prefix; passwords, secrets, private keys and personal data are masked (`<redacted>`).
- **OpenTelemetry Correlation**: Built-in mixin automatically detects active OpenTelemetry spans and injects `trace_id` and `span_id` without requiring OpenTelemetry packages as hard dependencies.
- **Local Dev Pretty Printing**: Enables `pino-pretty` formatting only when asked for: `NODE_ENV=development` (outside CI), `PINO_PRETTY=true`, or `pretty: true` in the config. Any other environment, including an unset `NODE_ENV`, writes NDJSON.
- **HTTP Middlewares**: Provides `loggerMiddleware` (backed by `pino-http`), `statusLogger` (POST request auditing), and `metricsMiddleware` (statsd integration).

---

## Installation

```bash
npm install tabletcommand-logger
```

To enable OpenTelemetry trace correlation, install `@opentelemetry/api` in your service:

```bash
npm install @opentelemetry/api
```

To enable pretty-printed colorized logs in local development, install `pino-pretty` as a dev dependency:

```bash
npm install -D pino-pretty
```
If omitted, `tabletcommand-logger` automatically falls back to standard NDJSON stdout without crashing.

---

## Usage

### Creating a Logger

```typescript
import logger, { LoggerConfig } from "tabletcommand-logger";

const config: LoggerConfig = {
  name: "server-location",
  logToConsole: true,
};

const log = logger(config);
```

### Logging Conventions

Pino requires structured metadata objects to be passed as the **first** argument:

```typescript
// ✅ Good: Structured object first
log.info({ userId: "123", action: "update" }, "User profile updated");

// ✅ Good: String message only
log.info("Server started on port 3000");

// ✅ Good: Error first
log.error(err, "Failed to connect to database");

// ❌ COMPILE ERROR: String first with object (legacy Winston style)
// TypeScript will reject this call with a compile error:
log.info("User profile updated", { userId: "123" });
```

### HTTP Middleware

```typescript
import express from "express";
import { logger, loggerMiddleware } from "tabletcommand-logger";

const app = express();
const appLogger = logger({ name: "my-service", logToConsole: true });

app.use(loggerMiddleware(appLogger));
```

---

## Redaction Policy

Credentials and secrets are redacted before leaving the process:
- API Keys (`apikey`, `personnelapikey`, `signupkey`, `x-tc-auth-token`): Truncated to the first 7 characters (e.g. `abcdef1...`).
- Authorization headers (`Bearer <token>`, `Basic <cred>`): Scheme is preserved and the credential behind it is truncated to 7 characters. Both request (`req.headers.authorization`) and response (`res.headers.authorization`) are redacted.
- Request Cookies (`cookie`): Cookie names are preserved, values are masked with `<redacted>`.
- Response Set-Cookie (`set-cookie`): Redacts only the first pair's cookie value (`<name>=<redacted>`) while leaving security attributes (`Path`, `Domain`, `Max-Age`, `HttpOnly`, `Secure`, `SameSite`) intact for auditing visibility.
- Key matching: names are compared lowercased with `-` and `_` removed, so `authToken`, `AUTH_TOKEN` and `auth-token` are the same key. The list in `src/redaction.ts` comes from an audit of `massive-tyrion` and `tabletcommand-backend-models`.
- Prefix kept (7 characters): any name containing `apikey` (`departmentApiKey`, `x-api-key`, ...), any name ending in `token` except pagination cursors (`accessToken`, `refresh_token`, `x-tc-auth-token`, ...), and `signupKey`, `partnerKey`, `cadKey`, `vendorKey`, `licenseKey`, `licenseCode`, `mark43Key`, `authKey`, `accessCode`, `joinCode`, `jwt`, `authHeader`, `sessionCookie`, `clientId`, `custId`.
- Completely masked (`<redacted>`): any name containing `password`, `passwd`, `passphrase`, `secret`, `credential`, `privateKey`, `signingKey` or `encryptionKey`, and `pass`, `pwd`, `auth_pass`, `salt`, `ssn`, `dateOfBirth`, `licenseNumber`, `doorCode`.
- URLs and connection strings (`url`, `baseURL`, `href`, `uri`, `*url`, `*uri`, `connectionString`, `dsn`): strips `user:pass@` authority userinfo and redacts secret query parameters using the same rules as `redactQuery` and `redactOriginalURL`. Plain URLs without `?` or `@` are returned untouched.
- Axios error request bodies: parses JSON and `application/x-www-form-urlencoded` string bodies (and `URLSearchParams`) on `isAxiosError` errors up to `MAX_PARSE_BODY_BYTES` (16 KB) and redacts secret fields before serialization. Larger string bodies become `<redacted: N chars>` / `<redacted: N bytes>`, binary/stream bodies become `<redacted: binary>`, and malformed bodies fall back to `<redacted>`.
- Booleans, numbers and `null` under a secret name (`hasAuthSecret`, `minPasswordLength`) are left readable.
- Objects with `toJSON` (Mongoose documents, axios errors) are redacted as they serialize. The caller's object is never changed.
- Depth Limit (`MAX_REDACT_DEPTH = 10`): values nested deeper are written as they are.

---

## Changelog

### 4.0.2
- **Added**: `clientId` and `custId` prefix redaction rules (7-character prefix).
- **Added**: URL and connection string redaction (`redactURLString`) for `url`, `baseURL`, `href`, `uri`, `*url`, `*uri`, `connectionString`, and `dsn`, stripping `user:pass@` userinfo and redacting secret query parameters.
- **Added**: Axios error request body parsing and redaction (`MAX_PARSE_BODY_BYTES = 16 KB`) for JSON and `application/x-www-form-urlencoded` payloads, with size-cap and binary fallbacks.
- **Changed**: Express access logs now redact `req.query` (`redactQuery`) using the same parameter rules as `originalUrl` (`redactOriginalURL`): `password`/`pass` values become `<redacted>`, and `token`, `client_id`, and `custId` values are cut to 7 characters.
- **Fixed**: The log date is written to `timestamp` instead of pino's default `time`, so Datadog dates each line when it was logged rather than when it was ingested.

### 4.0.0
- **Breaking**: Migrated from Winston to Pino for high-performance JSON logging directly to `stdout`.
- **Breaking**: Enforced strict `(obj, msg)` signature at compile time; legacy Winston inverted calls `(msg, obj)` fail TypeScript build.
- **Added**: Built-in OpenTelemetry mixin extracting `trace_id` and `span_id` when active spans exist.
- **Added**: Express HTTP middleware powered by `pino-http` with response and request header redaction (`res.headers["set-cookie"]`, `res.headers.authorization`).
- **Added**: Configurable and automatic pretty printing via `pino-pretty` in local development with fallback to NDJSON stdout.
- **Added**: Key-based redaction of log objects, bindings, request bodies and errors, up to 10 levels deep (`MAX_REDACT_DEPTH = 10`).
