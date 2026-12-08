import { assert } from "chai";
import axios from "axios";
import http from "node:http";
import { describe, it } from "node:test";
import { Readable, Writable } from "node:stream";
import logger from "../pino-logger";
import { MAX_PARSE_BODY_BYTES, MAX_REDACT_DEPTH, redactSecrets, redactSetCookie, redactURLString } from "../redaction";

// cspell:ignore Aladtec crewsense cust imagetrend mongouri rediss SEKRET topsecret

describe("Native Redaction Engine", () => {
  function createCaptureStream(lines: Record<string, unknown>[]) {
    return new Writable({
      write(chunk: Buffer | string, _encoding: string, callback: (error?: Error | null) => void) {
        try {
          const str = chunk.toString();
          lines.push(JSON.parse(str) as Record<string, unknown>);
        } catch {
          // ignore
        }
        callback();
      },
    });
  }

  it("redacts apikey to first 7 characters", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger(
      { name: "test", logToConsole: true },
      createCaptureStream(lines)
    );

    log?.info({ apikey: "abcdef1234567" }, "api call");

    assert.equal(lines.length, 1);
    assert.equal(lines[0].apikey, "abcdef1");
  });

  it("redacts camelCase apiKey and personnelApiKey to first 7 characters", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger(
      { name: "test", logToConsole: true },
      createCaptureStream(lines)
    );

    log?.info(
      {
        apiKey: "abcdef1234567",
        personnelApiKey: "abcdef1234567",
      },
      "multi keys"
    );

    assert.equal(lines.length, 1);
    assert.equal(lines[0].apiKey, "abcdef1");
    assert.equal(lines[0].personnelApiKey, "abcdef1");
  });

  it("completely masks password and secret fields", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger(
      { name: "test", logToConsole: true },
      createCaptureStream(lines)
    );

    log?.info(
      {
        password: "super-secret-password-123",
        secret: "top-secret-val",
      },
      "credentials test"
    );

    assert.equal(lines.length, 1);
    assert.equal(lines[0].password, "<redacted>");
    assert.equal(lines[0].secret, "<redacted>");
  });

  it("redacts nested headers with authorization and cookie", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger(
      { name: "test", logToConsole: true },
      createCaptureStream(lines)
    );

    log?.info(
      {
        headers: {
          authorization: "Bearer abcdef1234567",
          cookie: "session=abcdef1234567; saml=xyz987654321",
        },
      },
      "headers log"
    );

    assert.equal(lines.length, 1);
    const headers = lines[0].headers as Record<string, string>;
    assert.equal(headers.authorization, "Bearer abcdef1");
    assert.equal(headers.cookie, "session=<redacted>; saml=<redacted>");
  });

  it("redacts only the first pair value in set-cookie and preserves attributes", () => {
    const raw =
      "session=SECRET12345; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None";
    const redactedVal = redactSetCookie(raw);

    assert.equal(
      redactedVal,
      "session=<redacted>; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None"
    );

    // Also verify via pinoCensor in logger
    const lines: Record<string, unknown>[] = [];
    const log = logger(
      { name: "test", logToConsole: true },
      createCaptureStream(lines)
    );

    log?.info(
      {
        res: {
          headers: {
            "set-cookie": raw,
          },
        },
      },
      "res set-cookie test"
    );

    assert.equal(lines.length, 1);
    const res = lines[0].res as { headers: { "set-cookie": string } };
    assert.equal(
      res.headers["set-cookie"],
      "session=<redacted>; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None"
    );
  });

  it("redacts apikey within nested objects", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger(
      { name: "test", logToConsole: true },
      createCaptureStream(lines)
    );

    log?.info(
      {
        payload: {
          account: {
            apikey: "abcdef1234567",
          },
        },
      },
      "nested object"
    );

    assert.equal(lines.length, 1);
    const payload = lines[0].payload as { account: { apikey: string } };
    assert.equal(payload.account.apikey, "abcdef1");
  });

  function nest(levels: number, leaf: Record<string, unknown>): Record<string, unknown> {
    let value = leaf;
    for (let i = 0; i < levels; i++) {
      value = { [`l${i}`]: value };
    }
    return value;
  }

  function leafAt(line: Record<string, unknown>, levels: number): Record<string, unknown> {
    let value = line;
    for (let i = levels - 1; i >= 0; i--) {
      value = value[`l${i}`] as Record<string, unknown>;
    }
    return value;
  }

  it(`redacts a secret ${MAX_REDACT_DEPTH} levels deep`, () => {
    assert.equal(MAX_REDACT_DEPTH, 10);
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    log?.info(nest(MAX_REDACT_DEPTH, { password: "super-secret-password-123" }), "depth test");

    assert.equal(leafAt(lines[0], MAX_REDACT_DEPTH).password, "<redacted>");
  });

  it("leaves a secret deeper than MAX_REDACT_DEPTH as the documented ceiling", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    log?.info(nest(MAX_REDACT_DEPTH + 1, { password: "super-secret-password-123" }), "depth test");

    assert.equal(leafAt(lines[0], MAX_REDACT_DEPTH + 1).password, "super-secret-password-123");
  });

  it("matches key names without case, dashes or underscores", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    log?.info({
      Password: "hunter2hunter2",
      APIKEY: "abcdef1234567",
      "X-API-Key": "abcdef1234567",
      access_token: "abcdef1234567",
      "AUTH-TOKEN": "abcdef1234567",
    }, "case test");

    const line = lines[0];
    assert.equal(line.Password, "<redacted>");
    assert.equal(line.APIKEY, "abcdef1");
    assert.equal(line["X-API-Key"], "abcdef1");
    assert.equal(line.access_token, "abcdef1");
    assert.equal(line["AUTH-TOKEN"], "abcdef1");
  });

  it("cuts the credential names found in massive-tyrion to 7 characters", () => {
    const names = [
      "authToken", "accessToken", "refreshToken", "refresh_token", "idToken", "id_token",
      "sessionToken", "superAdminSessionToken", "deviceToken", "zonehavenToken", "faToken",
      "videoGatewayToken", "x-tc-auth-token", "apiToken", "mark43ApiToken", "authTokenPlainText",
      "departmentApiKey", "agencyApiKey", "watchDutyApiKey", "arcgisApiKey", "freshdeskApiKey",
      "googleApiKey", "webApiKey", "apiKeyReadOnly", "apiKeyManagement", "personnelApiKey",
      "partnerKey", "x-partner-key", "cadKey", "vendorKey", "licenseKey", "licenseCode", "mark43Key",
      "authKey", "accessCode", "joinCode", "jwt", "authHeader", "sessionCookie", "signupKey",
    ];
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    log?.info({ body: Object.fromEntries(names.map((name) => [name, "abcdef1234567"])) }, "names");

    const body = lines[0].body as Record<string, string>;
    for (const name of names) {
      assert.equal(body[name], "abcdef1", name);
    }
  });

  it("masks secret material and personal data completely", () => {
    const names = [
      "authSecret", "authSecretPlainText", "secretPlainText", "authKeySecret", "keySecret",
      "clientSecret", "client_secret", "webhookSecret", "jwtSecret", "droneVideoJwtSecret",
      "decryptedSecret", "onetimesecret", "secretAccessKey", "credential", "credentials",
      "privateKey", "sshPrivateKey", "jwtSigningKey", "mailgunSigningKey", "encryptionKey",
      "esriEncryptionKey", "esriEncryptionPassword", "initialPassword", "confirmPassword",
      "pass", "pwd", "auth_pass", "salt", "ssn", "dateOfBirth", "licenseNumber", "doorCode",
    ];
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    log?.info({ body: Object.fromEntries(names.map((name) => [name, "abcdef1234567"])) }, "names");

    const body = lines[0].body as Record<string, string>;
    for (const name of names) {
      assert.equal(body[name], "<redacted>", name);
    }
  });

  it("keeps flags, settings and pagination cursors readable", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    log?.info({
      hasAuthSecret: true,
      minPasswordLength: 8,
      useSSHKey: false,
      tokenTTLSeconds: 3600,
      nextPageToken: "cursor-abcdef1234567",
      paginationToken: "cursor-abcdef1234567",
      cacheKey: "dept:1234567890",
    }, "flags");

    const line = lines[0];
    assert.equal(line.hasAuthSecret, true);
    assert.equal(line.minPasswordLength, 8);
    assert.equal(line.useSSHKey, false);
    assert.equal(line.tokenTTLSeconds, 3600);
    assert.equal(line.nextPageToken, "cursor-abcdef1234567");
    assert.equal(line.paginationToken, "cursor-abcdef1234567");
    assert.equal(line.cacheKey, "dept:1234567890");
  });

  it("redacts secrets inside a whole auth object and in arrays", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    log?.info({
      auth: { username: "alice", password: "hunter2hunter2", sshPrivateKey: "-----BEGIN KEY-----" },
      users: [{ name: "a", authToken: "abcdef1234567" }, { name: "b", pass: "hash", salt: "salt" }],
    }, "auth");

    const auth = lines[0].auth as Record<string, string>;
    assert.deepEqual(auth, { username: "alice", password: "<redacted>", sshPrivateKey: "<redacted>" });
    const users = lines[0].users as Record<string, string>[];
    assert.deepEqual(users, [
      { name: "a", authToken: "abcdef1" },
      { name: "b", pass: "<redacted>", salt: "<redacted>" },
    ]);
  });

  it("redacts what a toJSON object such as a Mongoose document writes", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));
    class Doc {
      toJSON() {
        return { email: "a@b.c", pass: "hash", token: "abcdef1234567" };
      }
    }

    log?.info({ user: new Doc() }, "doc");

    assert.deepEqual(lines[0].user, { email: "a@b.c", pass: "<redacted>", token: "abcdef1" });
  });

  it("redacts child bindings and serialized errors", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));
    const err = Object.assign(new Error("request failed"), {
      config: { headers: { Authorization: "Bearer abcdef1234567", "x-api-key": "abcdef1234567" } },
    });

    log?.child({ partnerKey: "abcdef1234567" }).error(err, "failed");

    const line = lines[0];
    assert.equal(line.partnerKey, "abcdef1");
    const config = (line.err as { config: { headers: Record<string, string> } }).config;
    assert.equal(config.headers.Authorization, "Bearer abcdef1");
    assert.equal(config.headers["x-api-key"], "abcdef1");
    assert.equal((line.err as { message: string }).message, "request failed");
  });

  it("leaves the caller's object unchanged", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));
    const payload = { user: { name: "alice", password: "hunter2hunter2" } };

    log?.info(payload, "payload");

    assert.equal(payload.user.password, "hunter2hunter2");
    assert.equal((lines[0].user as Record<string, string>).password, "<redacted>");
  });

  it("redacts TitleCase Authorization, Cookie, and Set-Cookie headers", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger(
      { name: "test", logToConsole: true },
      createCaptureStream(lines)
    );

    log?.info(
      {
        headers: {
          Authorization: "Bearer abcdef1234567",
          Cookie: "session=abcdef1234567; saml=xyz987654321",
        },
      },
      "TitleCase headers"
    );

    log?.info(
      {
        res: {
          headers: {
            "Set-Cookie": "session=SECRET12345; Path=/; Domain=.tabletcommand.com; HttpOnly; Secure",
          },
        },
      },
      "TitleCase Set-Cookie"
    );

    assert.equal(lines.length, 2);
    const headers = lines[0].headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer abcdef1");
    assert.equal(headers.Cookie, "session=<redacted>; saml=<redacted>");

    const res = lines[1].res as { headers: { "Set-Cookie": string } };
    assert.equal(
      res.headers["Set-Cookie"],
      "session=<redacted>; Path=/; Domain=.tabletcommand.com; HttpOnly; Secure"
    );
  });

  it("redacts nested TitleCase Authorization in outgoing HTTP/Axios config payloads", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger(
      { name: "test", logToConsole: true },
      createCaptureStream(lines)
    );

    log?.info(
      {
        err: {
          config: {
            headers: {
              Authorization: "Bearer token12345678",
            },
          },
        },
      },
      "axios error"
    );

    log?.info(
      {
        Authorization: "Bearer token99887766",
      },
      "root Authorization"
    );

    assert.equal(lines.length, 2);
    const err = lines[0].err as { config: { headers: { Authorization: string } } };
    assert.equal(err.config.headers.Authorization, "Bearer token12");
    assert.equal(lines[1].Authorization, "Bearer token99");
  });

  it("redacts client_id and custId to 7 chars while leaving username, email and tenant_id intact", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    log?.info({
      client_id: "CID123456789",
      clientId: "CID987654321",
      custId: "CUST123456789",
      cust_id: "CUST987654321",
      username: "alice",
      email: "alice@example.com",
      tenant_id: "tenant-alpha",
    }, "identifiers");

    const line = lines[0];
    assert.equal(line.client_id, "CID1234");
    assert.equal(line.clientId, "CID9876");
    assert.equal(line.custId, "CUST123");
    assert.equal(line.cust_id, "CUST987");
    assert.equal(line.username, "alice");
    assert.equal(line.email, "alice@example.com");
    assert.equal(line.tenant_id, "tenant-alpha");
  });

  async function with401Server(run: (baseUrl: string) => Promise<void>): Promise<void> {
    const server = http.createServer((req, res) => {
      req.resume();
      req.on("end", () => {
        res.statusCode = 401;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: "invalid_client" }));
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });

    try {
      const address = server.address();
      assert.isObject(address);
      const port = (address as { port: number }).port;
      await run(`http://127.0.0.1:${port}`);
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  }

  async function captureAxiosError(requestFn: () => Promise<unknown>): Promise<unknown> {
    try {
      await requestFn();
      assert.fail("Expected axios request to reject with 401");
    } catch (err: unknown) {
      assert.isTrue(axios.isAxiosError(err), "Expected an AxiosError");
      if (axios.isAxiosError(err)) {
        assert.equal(err.response?.status, 401);
      }
      return err;
    }
  }

  it("redacts real AxiosError JSON body, urlencoded body, ESO query URL, and userinfo against a local 401 server", async () => {
    await with401Server(async (baseUrl) => {
      const lines: Record<string, unknown>[] = [];
      const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));
      const client = axios.create();

      // 1. JSON body (CrewSense / Aladtec) via both { err } and err directly
      const jsonErr = await captureAxiosError(() =>
        client.post(`${baseUrl}/oauth/access_token`, {
          client_id: "CID123456789",
          client_secret: "SEKRET456",
          grant_type: "client_credentials",
        })
      );
      const originalJsonData = (jsonErr as { config: { data: string } }).config.data;
      log?.error({ err: jsonErr }, "crewsense failed");
      log?.error(jsonErr, "crewsense failed direct");
      assert.equal((jsonErr as { config: { data: string } }).config.data, originalJsonData);

      // 2. Urlencoded body (ImageTrend) via both { err } and err directly
      const formParams = new URLSearchParams();
      formParams.append("grant_type", "password");
      formParams.append("username", "alice");
      formParams.append("password", "supersecret");
      const formErr = await captureAxiosError(() =>
        axios.post(`${baseUrl}/oauth/token`, formParams.toString(), {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        })
      );
      const originalFormData = (formErr as { config: { data: string } }).config.data;
      log?.error({ err: formErr }, "imagetrend failed");
      log?.error(formErr, "imagetrend failed direct");
      assert.equal((formErr as { config: { data: string } }).config.data, originalFormData);

      // 3. ESO-style query URL
      const esoErr = await captureAxiosError(() =>
        client.get(`${baseUrl}/API?custId=1234567890&vendorkey=abcdef1234567&pass=topsecret&startTime=2026-01-01`)
      );
      log?.error({ err: esoErr }, "eso failed");

      // 4. user:pass@ URL
      const userinfoUrl = baseUrl.replace("http://", "http://alice:topsecret@") + "/v1/test?api_key=abcdef1234567";
      const userinfoErr = await captureAxiosError(() => client.get(userinfoUrl));
      log?.error({ err: userinfoErr }, "userinfo failed");

      assert.equal(lines.length, 6);

      for (const idx of [0, 1]) {
        const serialized = JSON.stringify(lines[idx]);
        assert.notInclude(serialized, "SEKRET456");
        assert.notInclude(serialized, "CID123456789");
        const errObj = lines[idx].err as { config: { data: string } };
        const parsedBody = JSON.parse(errObj.config.data) as Record<string, string>;
        assert.equal(parsedBody.client_id, "CID1234");
        assert.equal(parsedBody.client_secret, "<redacted>");
        assert.equal(parsedBody.grant_type, "client_credentials");
      }

      for (const idx of [2, 3]) {
        const serialized = JSON.stringify(lines[idx]);
        assert.notInclude(serialized, "supersecret");
        const errObj = lines[idx].err as { config: { data: string } };
        const parsedParams = new URLSearchParams(errObj.config.data);
        assert.equal(parsedParams.get("grant_type"), "password");
        assert.equal(parsedParams.get("username"), "alice");
        assert.equal(parsedParams.get("password"), "<redacted>");
      }

      const esoLine = lines[4].err as { config: { url: string } };
      assert.notInclude(JSON.stringify(lines[4]), "topsecret");
      assert.notInclude(JSON.stringify(lines[4]), "1234567890");
      assert.equal(
        esoLine.config.url,
        `${baseUrl}/API?custId=1234567&vendorkey=abcdef1&pass=<redacted>&startTime=2026-01-01`
      );

      const userinfoLine = lines[5].err as { config: { url: string } };
      const userinfoSerialized = JSON.stringify(lines[5]);
      assert.notInclude(userinfoSerialized, "alice");
      assert.notInclude(userinfoSerialized, "topsecret");
      assert.equal(userinfoLine.config.url, `${baseUrl}/v1/test?api_key=abcdef1`);
    });
  });

  it("caps oversized Axios bodies, masks binary and malformed bodies, and leaves plain URLs untouched", async () => {
    await with401Server(async (baseUrl) => {
      const lines: Record<string, unknown>[] = [];
      const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));
      const rawClient = axios.create({
        transformRequest: [(data: unknown) => data],
      });

      const oversizedAscii = JSON.stringify({ client_secret: "secret", pad: "x".repeat(MAX_PARSE_BODY_BYTES + 100) });
      const multiByteUnit = "\u00e9"; // 1 UTF-16 code unit, 2 UTF-8 bytes
      const oversizedUtf8 = multiByteUnit.repeat(MAX_PARSE_BODY_BYTES - 10);
      assert.isAtMost(oversizedUtf8.length, MAX_PARSE_BODY_BYTES);
      const oversizedUtf8Bytes = Buffer.byteLength(oversizedUtf8, "utf8");
      assert.isAbove(oversizedUtf8Bytes, MAX_PARSE_BODY_BYTES);

      const errOversizedAscii = await captureAxiosError(() =>
        rawClient.post(`${baseUrl}/oversized-ascii`, oversizedAscii, { headers: { "Content-Type": "application/json" } })
      );
      const errOversizedUtf8 = await captureAxiosError(() =>
        rawClient.post(`${baseUrl}/oversized-utf8`, oversizedUtf8, { headers: { "Content-Type": "application/json" } })
      );
      const errBuffer = await captureAxiosError(() =>
        rawClient.post(`${baseUrl}/buffer`, Buffer.from("secret-bytes"), { headers: { "Content-Type": "application/octet-stream" } })
      );
      const errUint8 = await captureAxiosError(() =>
        axios.post(`${baseUrl}/uint8`, new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "application/octet-stream" } })
      );
      const errArrayBuffer = await captureAxiosError(() =>
        rawClient.post(`${baseUrl}/arraybuffer`, new Uint8Array([1, 2, 3]).buffer, { headers: { "Content-Type": "application/octet-stream" } })
      );
      const errStream = await captureAxiosError(() =>
        rawClient.post(`${baseUrl}/stream`, Readable.from(["secret-stream"]), { headers: { "Content-Type": "application/octet-stream" } })
      );
      const errBadJson = await captureAxiosError(() =>
        rawClient.post(`${baseUrl}/bad-json`, "{not-json: secret", { headers: { "Content-Type": "text/plain" } })
      );
      const errBadForm = await captureAxiosError(() =>
        rawClient.post(`${baseUrl}/bad-form`, "not-a-kv-pair", { headers: { "Content-Type": "application/x-www-form-urlencoded" } })
      );

      log?.error({ err: errOversizedAscii }, "oversized-ascii");
      log?.error({ err: errOversizedUtf8 }, "oversized-utf8");
      log?.error({ err: errBuffer }, "buffer");
      log?.error({ err: errUint8 }, "uint8");
      log?.error({ err: errArrayBuffer }, "arraybuffer");
      log?.error({ err: errStream }, "stream");
      log?.error({ err: errBadJson }, "bad-json");
      log?.error({ err: errBadForm }, "bad-form");

      assert.equal((lines[0].err as { config: { data: string } }).config.data, `<redacted: ${oversizedAscii.length} chars>`);
      assert.equal((lines[1].err as { config: { data: string } }).config.data, `<redacted: ${oversizedUtf8Bytes} bytes>`);
      assert.equal((lines[2].err as { config: { data: string } }).config.data, "<redacted: binary>");
      assert.equal((lines[3].err as { config: { data: string } }).config.data, "<redacted: binary>");
      assert.equal((lines[4].err as { config: { data: string } }).config.data, "<redacted: binary>");
      assert.equal((lines[5].err as { config: { data: string } }).config.data, "<redacted: binary>");
      assert.equal((lines[6].err as { config: { data: string } }).config.data, "<redacted>");
      assert.equal((lines[7].err as { config: { data: string } }).config.data, "<redacted>");

      const plainUrl = "/api/v1/schedule/shifts";
      assert.strictEqual(redactURLString(plainUrl), plainUrl);
      const urlObj = {
        url: plainUrl,
        baseURL: "https://api.example.com",
        href: "https://api.example.com/v1/items",
        uri: "/v1/items",
        endpointUrl: "https://api.example.com/endpoint",
      };
      assert.strictEqual(redactSecrets(urlObj), urlObj);

      const emailQueryUrl = "https://example.com/users?email=alice@example.com";
      assert.equal(redactURLString(emailQueryUrl), emailQueryUrl);
    });
  });

  it("strips userinfo from connection strings under uri, dsn and connectionString keys", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    log?.error({
      mongoUri: "mongodb://mongoUser:mongoPass@db.example.com:27017/app?replicaSet=rs0",
      dsn: "https://sentryKey:sentrySecret@sentry.example.com/123",
      connectionString: "rediss://redisUser:redisSecret@cache.example.com:6379",
    }, "connection failed");

    const serialized = JSON.stringify(lines[0]);
    for (const secret of ["mongoUser", "mongoPass", "sentryKey", "sentrySecret", "redisUser", "redisSecret"]) {
      assert.notInclude(serialized, secret);
    }
    assert.equal(lines[0].mongoUri, "mongodb://db.example.com:27017/app?replicaSet=rs0");
    assert.equal(lines[0].dsn, "https://sentry.example.com/123");
    assert.equal(lines[0].connectionString, "rediss://cache.example.com:6379");
  });
});
