import { assert } from "chai";
import http from "node:http";
import { describe, it } from "node:test";
import { Writable } from "node:stream";
import logger from "../pino-logger";
import { MAX_PARSE_BODY_BYTES, MAX_REDACT_DEPTH, redactSecrets, redactSetCookie, redactURLString } from "../redaction";

// cspell:ignore Aladtec crewsense cust imagetrend SEKRET topsecret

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

  class FakeAxiosHeaders {
    private readonly map: Record<string, string>;

    constructor(headers: Record<string, string>) {
      this.map = headers;
    }

    toJSON() {
      return { ...this.map };
    }
  }

  class FakeAxiosError extends Error {
    isAxiosError = true;
    code?: string;
    config: Record<string, unknown>;
    response?: Record<string, unknown>;

    constructor(message: string, code: string, config: Record<string, unknown>, response?: Record<string, unknown>) {
      super(message);
      this.name = "AxiosError";
      this.code = code;
      this.config = config;
      this.response = response;
    }

    // Real AxiosError.prototype.toJSON strips isAxiosError and response
    toJSON() {
      return {
        message: this.message,
        name: this.name,
        stack: this.stack,
        config: this.config,
        code: this.code,
        status: this.response?.status ?? null,
      };
    }
  }

  it("redacts AxiosError JSON body, urlencoded body, ESO query URL, and userinfo against a local 401 server", async () => {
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

      const fetchStatus = (path: string, method: string, body?: string, contentType?: string) =>
        new Promise<number>((resolve, reject) => {
          const req = http.request({
            hostname: "127.0.0.1",
            port,
            path,
            method,
            headers: contentType ? { "Content-Type": contentType } : undefined,
          }, (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode ?? 0));
          });
          req.on("error", reject);
          if (body) {
            req.write(body);
          }
          req.end();
        });

      const statusJson = await fetchStatus("/oauth/access_token", "POST", "{}", "application/json");
      assert.equal(statusJson, 401);

      const lines: Record<string, unknown>[] = [];
      const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

      // 1. JSON body (CrewSense / Aladtec) via both { err } and err directly
      const rawJsonBody = JSON.stringify({
        client_id: "CID123456789",
        client_secret: "SEKRET456",
        grant_type: "client_credentials",
      });
      const jsonErr = new FakeAxiosError(
        "Request failed with status code 401",
        "ERR_BAD_REQUEST",
        {
          url: `http://127.0.0.1:${port}/oauth/access_token`,
          headers: new FakeAxiosHeaders({ "Content-Type": "application/json" }),
          data: rawJsonBody,
        },
        { status: 401 }
      );
      log?.error({ err: jsonErr }, "crewsense failed");
      log?.error(jsonErr, "crewsense failed direct");
      assert.equal(jsonErr.config.data, rawJsonBody);

      // 2. Urlencoded body (ImageTrend) via both { err } and err directly
      const rawFormBody = "grant_type=password&username=alice&password=supersecret";
      const formErr = new FakeAxiosError(
        "Request failed with status code 401",
        "ERR_BAD_REQUEST",
        {
          url: `http://127.0.0.1:${port}/oauth/token`,
          headers: new FakeAxiosHeaders({ "Content-Type": "application/x-www-form-urlencoded" }),
          data: rawFormBody,
        },
        { status: 401 }
      );
      log?.error({ err: formErr }, "imagetrend failed");
      log?.error(formErr, "imagetrend failed direct");
      assert.equal(formErr.config.data, rawFormBody);

      // 3. ESO-style query URL
      const esoUrl = "https://eso.example/API?custId=1234567890&vendorkey=abcdef1234567&pass=topsecret&startTime=2026-01-01";
      const esoErr = new FakeAxiosError(
        "Request failed with status code 401",
        "ERR_BAD_REQUEST",
        { url: esoUrl },
        { status: 401 }
      );
      log?.error({ err: esoErr }, "eso failed");

      // 4. user:pass@ URL
      const userinfoUrl = "https://alice:topsecret@api.example.com/v1/test?api_key=abcdef1234567";
      const userinfoErr = new FakeAxiosError(
        "Request failed with status code 401",
        "ERR_BAD_REQUEST",
        { url: userinfoUrl, baseURL: "https://alice:topsecret@api.example.com" },
        { status: 401 }
      );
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
        "https://eso.example/API?custId=1234567&vendorkey=abcdef1&pass=<redacted>&startTime=2026-01-01"
      );

      const userinfoLine = lines[5].err as { config: { url: string; baseURL: string } };
      const userinfoSerialized = JSON.stringify(lines[5]);
      assert.notInclude(userinfoSerialized, "alice");
      assert.notInclude(userinfoSerialized, "topsecret");
      assert.equal(userinfoLine.config.url, "https://api.example.com/v1/test?api_key=abcdef1");
      assert.equal(userinfoLine.config.baseURL, "https://api.example.com");
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  it("caps oversized Axios bodies, masks binary and malformed bodies, and leaves plain URLs untouched", () => {
    const lines: Record<string, unknown>[] = [];
    const log = logger({ name: "test", logToConsole: true }, createCaptureStream(lines));

    const oversized = JSON.stringify({ client_secret: "secret", pad: "x".repeat(MAX_PARSE_BODY_BYTES + 100) });
    const oversizedBytes = Buffer.byteLength(oversized, "utf8");
    class FakeStream {
      readable = true;
    }

    log?.error({
      err: new FakeAxiosError("oversized", "ERR", { data: oversized }),
    }, "oversized");
    log?.error({
      err: new FakeAxiosError("buffer", "ERR", { data: Buffer.from("secret-bytes") }),
    }, "buffer");
    log?.error({
      err: new FakeAxiosError("uint8", "ERR", { data: new Uint8Array([1, 2, 3]) }),
    }, "uint8");
    log?.error({
      err: new FakeAxiosError("stream", "ERR", { data: new FakeStream() }),
    }, "stream");
    log?.error({
      err: new FakeAxiosError("bad-json", "ERR", { data: "{not-json: secret" }),
    }, "bad-json");
    log?.error({
      err: new FakeAxiosError("bad-form", "ERR", {
        headers: new FakeAxiosHeaders({ "Content-Type": "application/x-www-form-urlencoded" }),
        data: "not-a-kv-pair",
      }),
    }, "bad-form");

    assert.equal((lines[0].err as { config: { data: string } }).config.data, `<redacted: ${oversizedBytes} bytes>`);
    assert.equal((lines[1].err as { config: { data: string } }).config.data, "<redacted: binary>");
    assert.equal((lines[2].err as { config: { data: string } }).config.data, "<redacted: binary>");
    assert.equal((lines[3].err as { config: { data: string } }).config.data, "<redacted: binary>");
    assert.equal((lines[4].err as { config: { data: string } }).config.data, "<redacted>");
    assert.equal((lines[5].err as { config: { data: string } }).config.data, "<redacted>");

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
