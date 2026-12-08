"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const chai_1 = require("chai");
const node_http_1 = __importDefault(require("node:http"));
const node_test_1 = require("node:test");
const node_stream_1 = require("node:stream");
const pino_logger_1 = __importDefault(require("../pino-logger"));
const redaction_1 = require("../redaction");
// cspell:ignore Aladtec crewsense cust imagetrend SEKRET topsecret
(0, node_test_1.describe)("Native Redaction Engine", () => {
    function createCaptureStream(lines) {
        return new node_stream_1.Writable({
            write(chunk, _encoding, callback) {
                try {
                    const str = chunk.toString();
                    lines.push(JSON.parse(str));
                }
                catch {
                    // ignore
                }
                callback();
            },
        });
    }
    (0, node_test_1.it)("redacts apikey to first 7 characters", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({ apikey: "abcdef1234567" }, "api call");
        chai_1.assert.equal(lines.length, 1);
        chai_1.assert.equal(lines[0].apikey, "abcdef1");
    });
    (0, node_test_1.it)("redacts camelCase apiKey and personnelApiKey to first 7 characters", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            apiKey: "abcdef1234567",
            personnelApiKey: "abcdef1234567",
        }, "multi keys");
        chai_1.assert.equal(lines.length, 1);
        chai_1.assert.equal(lines[0].apiKey, "abcdef1");
        chai_1.assert.equal(lines[0].personnelApiKey, "abcdef1");
    });
    (0, node_test_1.it)("completely masks password and secret fields", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            password: "super-secret-password-123",
            secret: "top-secret-val",
        }, "credentials test");
        chai_1.assert.equal(lines.length, 1);
        chai_1.assert.equal(lines[0].password, "<redacted>");
        chai_1.assert.equal(lines[0].secret, "<redacted>");
    });
    (0, node_test_1.it)("redacts nested headers with authorization and cookie", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            headers: {
                authorization: "Bearer abcdef1234567",
                cookie: "session=abcdef1234567; saml=xyz987654321",
            },
        }, "headers log");
        chai_1.assert.equal(lines.length, 1);
        const headers = lines[0].headers;
        chai_1.assert.equal(headers.authorization, "Bearer abcdef1");
        chai_1.assert.equal(headers.cookie, "session=<redacted>; saml=<redacted>");
    });
    (0, node_test_1.it)("redacts only the first pair value in set-cookie and preserves attributes", () => {
        const raw = "session=SECRET12345; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None";
        const redactedVal = (0, redaction_1.redactSetCookie)(raw);
        chai_1.assert.equal(redactedVal, "session=<redacted>; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None");
        // Also verify via pinoCensor in logger
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            res: {
                headers: {
                    "set-cookie": raw,
                },
            },
        }, "res set-cookie test");
        chai_1.assert.equal(lines.length, 1);
        const res = lines[0].res;
        chai_1.assert.equal(res.headers["set-cookie"], "session=<redacted>; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None");
    });
    (0, node_test_1.it)("redacts apikey within nested objects", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            payload: {
                account: {
                    apikey: "abcdef1234567",
                },
            },
        }, "nested object");
        chai_1.assert.equal(lines.length, 1);
        const payload = lines[0].payload;
        chai_1.assert.equal(payload.account.apikey, "abcdef1");
    });
    function nest(levels, leaf) {
        let value = leaf;
        for (let i = 0; i < levels; i++) {
            value = { [`l${i}`]: value };
        }
        return value;
    }
    function leafAt(line, levels) {
        let value = line;
        for (let i = levels - 1; i >= 0; i--) {
            value = value[`l${i}`];
        }
        return value;
    }
    (0, node_test_1.it)(`redacts a secret ${redaction_1.MAX_REDACT_DEPTH} levels deep`, () => {
        chai_1.assert.equal(redaction_1.MAX_REDACT_DEPTH, 10);
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info(nest(redaction_1.MAX_REDACT_DEPTH, { password: "super-secret-password-123" }), "depth test");
        chai_1.assert.equal(leafAt(lines[0], redaction_1.MAX_REDACT_DEPTH).password, "<redacted>");
    });
    (0, node_test_1.it)("leaves a secret deeper than MAX_REDACT_DEPTH as the documented ceiling", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info(nest(redaction_1.MAX_REDACT_DEPTH + 1, { password: "super-secret-password-123" }), "depth test");
        chai_1.assert.equal(leafAt(lines[0], redaction_1.MAX_REDACT_DEPTH + 1).password, "super-secret-password-123");
    });
    (0, node_test_1.it)("matches key names without case, dashes or underscores", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            Password: "hunter2hunter2",
            APIKEY: "abcdef1234567",
            "X-API-Key": "abcdef1234567",
            access_token: "abcdef1234567",
            "AUTH-TOKEN": "abcdef1234567",
        }, "case test");
        const line = lines[0];
        chai_1.assert.equal(line.Password, "<redacted>");
        chai_1.assert.equal(line.APIKEY, "abcdef1");
        chai_1.assert.equal(line["X-API-Key"], "abcdef1");
        chai_1.assert.equal(line.access_token, "abcdef1");
        chai_1.assert.equal(line["AUTH-TOKEN"], "abcdef1");
    });
    (0, node_test_1.it)("cuts the credential names found in massive-tyrion to 7 characters", () => {
        const names = [
            "authToken", "accessToken", "refreshToken", "refresh_token", "idToken", "id_token",
            "sessionToken", "superAdminSessionToken", "deviceToken", "zonehavenToken", "faToken",
            "videoGatewayToken", "x-tc-auth-token", "apiToken", "mark43ApiToken", "authTokenPlainText",
            "departmentApiKey", "agencyApiKey", "watchDutyApiKey", "arcgisApiKey", "freshdeskApiKey",
            "googleApiKey", "webApiKey", "apiKeyReadOnly", "apiKeyManagement", "personnelApiKey",
            "partnerKey", "x-partner-key", "cadKey", "vendorKey", "licenseKey", "licenseCode", "mark43Key",
            "authKey", "accessCode", "joinCode", "jwt", "authHeader", "sessionCookie", "signupKey",
        ];
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({ body: Object.fromEntries(names.map((name) => [name, "abcdef1234567"])) }, "names");
        const body = lines[0].body;
        for (const name of names) {
            chai_1.assert.equal(body[name], "abcdef1", name);
        }
    });
    (0, node_test_1.it)("masks secret material and personal data completely", () => {
        const names = [
            "authSecret", "authSecretPlainText", "secretPlainText", "authKeySecret", "keySecret",
            "clientSecret", "client_secret", "webhookSecret", "jwtSecret", "droneVideoJwtSecret",
            "decryptedSecret", "onetimesecret", "secretAccessKey", "credential", "credentials",
            "privateKey", "sshPrivateKey", "jwtSigningKey", "mailgunSigningKey", "encryptionKey",
            "esriEncryptionKey", "esriEncryptionPassword", "initialPassword", "confirmPassword",
            "pass", "pwd", "auth_pass", "salt", "ssn", "dateOfBirth", "licenseNumber", "doorCode",
        ];
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({ body: Object.fromEntries(names.map((name) => [name, "abcdef1234567"])) }, "names");
        const body = lines[0].body;
        for (const name of names) {
            chai_1.assert.equal(body[name], "<redacted>", name);
        }
    });
    (0, node_test_1.it)("keeps flags, settings and pagination cursors readable", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            hasAuthSecret: true,
            minPasswordLength: 8,
            useSSHKey: false,
            tokenTTLSeconds: 3600,
            nextPageToken: "cursor-abcdef1234567",
            paginationToken: "cursor-abcdef1234567",
            cacheKey: "dept:1234567890",
        }, "flags");
        const line = lines[0];
        chai_1.assert.equal(line.hasAuthSecret, true);
        chai_1.assert.equal(line.minPasswordLength, 8);
        chai_1.assert.equal(line.useSSHKey, false);
        chai_1.assert.equal(line.tokenTTLSeconds, 3600);
        chai_1.assert.equal(line.nextPageToken, "cursor-abcdef1234567");
        chai_1.assert.equal(line.paginationToken, "cursor-abcdef1234567");
        chai_1.assert.equal(line.cacheKey, "dept:1234567890");
    });
    (0, node_test_1.it)("redacts secrets inside a whole auth object and in arrays", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            auth: { username: "alice", password: "hunter2hunter2", sshPrivateKey: "-----BEGIN KEY-----" },
            users: [{ name: "a", authToken: "abcdef1234567" }, { name: "b", pass: "hash", salt: "salt" }],
        }, "auth");
        const auth = lines[0].auth;
        chai_1.assert.deepEqual(auth, { username: "alice", password: "<redacted>", sshPrivateKey: "<redacted>" });
        const users = lines[0].users;
        chai_1.assert.deepEqual(users, [
            { name: "a", authToken: "abcdef1" },
            { name: "b", pass: "<redacted>", salt: "<redacted>" },
        ]);
    });
    (0, node_test_1.it)("redacts what a toJSON object such as a Mongoose document writes", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        class Doc {
            toJSON() {
                return { email: "a@b.c", pass: "hash", token: "abcdef1234567" };
            }
        }
        log === null || log === void 0 ? void 0 : log.info({ user: new Doc() }, "doc");
        chai_1.assert.deepEqual(lines[0].user, { email: "a@b.c", pass: "<redacted>", token: "abcdef1" });
    });
    (0, node_test_1.it)("redacts child bindings and serialized errors", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        const err = Object.assign(new Error("request failed"), {
            config: { headers: { Authorization: "Bearer abcdef1234567", "x-api-key": "abcdef1234567" } },
        });
        log === null || log === void 0 ? void 0 : log.child({ partnerKey: "abcdef1234567" }).error(err, "failed");
        const line = lines[0];
        chai_1.assert.equal(line.partnerKey, "abcdef1");
        const config = line.err.config;
        chai_1.assert.equal(config.headers.Authorization, "Bearer abcdef1");
        chai_1.assert.equal(config.headers["x-api-key"], "abcdef1");
        chai_1.assert.equal(line.err.message, "request failed");
    });
    (0, node_test_1.it)("leaves the caller's object unchanged", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        const payload = { user: { name: "alice", password: "hunter2hunter2" } };
        log === null || log === void 0 ? void 0 : log.info(payload, "payload");
        chai_1.assert.equal(payload.user.password, "hunter2hunter2");
        chai_1.assert.equal(lines[0].user.password, "<redacted>");
    });
    (0, node_test_1.it)("redacts TitleCase Authorization, Cookie, and Set-Cookie headers", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            headers: {
                Authorization: "Bearer abcdef1234567",
                Cookie: "session=abcdef1234567; saml=xyz987654321",
            },
        }, "TitleCase headers");
        log === null || log === void 0 ? void 0 : log.info({
            res: {
                headers: {
                    "Set-Cookie": "session=SECRET12345; Path=/; Domain=.tabletcommand.com; HttpOnly; Secure",
                },
            },
        }, "TitleCase Set-Cookie");
        chai_1.assert.equal(lines.length, 2);
        const headers = lines[0].headers;
        chai_1.assert.equal(headers.Authorization, "Bearer abcdef1");
        chai_1.assert.equal(headers.Cookie, "session=<redacted>; saml=<redacted>");
        const res = lines[1].res;
        chai_1.assert.equal(res.headers["Set-Cookie"], "session=<redacted>; Path=/; Domain=.tabletcommand.com; HttpOnly; Secure");
    });
    (0, node_test_1.it)("redacts nested TitleCase Authorization in outgoing HTTP/Axios config payloads", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            err: {
                config: {
                    headers: {
                        Authorization: "Bearer token12345678",
                    },
                },
            },
        }, "axios error");
        log === null || log === void 0 ? void 0 : log.info({
            Authorization: "Bearer token99887766",
        }, "root Authorization");
        chai_1.assert.equal(lines.length, 2);
        const err = lines[0].err;
        chai_1.assert.equal(err.config.headers.Authorization, "Bearer token12");
        chai_1.assert.equal(lines[1].Authorization, "Bearer token99");
    });
    (0, node_test_1.it)("redacts client_id and custId to 7 chars while leaving username, email and tenant_id intact", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        log === null || log === void 0 ? void 0 : log.info({
            client_id: "CID123456789",
            clientId: "CID987654321",
            custId: "CUST123456789",
            cust_id: "CUST987654321",
            username: "alice",
            email: "alice@example.com",
            tenant_id: "tenant-alpha",
        }, "identifiers");
        const line = lines[0];
        chai_1.assert.equal(line.client_id, "CID1234");
        chai_1.assert.equal(line.clientId, "CID9876");
        chai_1.assert.equal(line.custId, "CUST123");
        chai_1.assert.equal(line.cust_id, "CUST987");
        chai_1.assert.equal(line.username, "alice");
        chai_1.assert.equal(line.email, "alice@example.com");
        chai_1.assert.equal(line.tenant_id, "tenant-alpha");
    });
    class FakeAxiosHeaders {
        constructor(headers) {
            this.map = headers;
        }
        toJSON() {
            return { ...this.map };
        }
    }
    class FakeAxiosError extends Error {
        constructor(message, code, config, response) {
            super(message);
            this.isAxiosError = true;
            this.name = "AxiosError";
            this.code = code;
            this.config = config;
            this.response = response;
        }
        // Real AxiosError.prototype.toJSON strips isAxiosError and response
        toJSON() {
            var _a, _b;
            return {
                message: this.message,
                name: this.name,
                stack: this.stack,
                config: this.config,
                code: this.code,
                status: (_b = (_a = this.response) === null || _a === void 0 ? void 0 : _a.status) !== null && _b !== void 0 ? _b : null,
            };
        }
    }
    (0, node_test_1.it)("redacts AxiosError JSON body, urlencoded body, ESO query URL, and userinfo against a local 401 server", async () => {
        const server = node_http_1.default.createServer((req, res) => {
            req.resume();
            req.on("end", () => {
                res.statusCode = 401;
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ error: "invalid_client" }));
            });
        });
        await new Promise((resolve) => {
            server.listen(0, "127.0.0.1", () => resolve());
        });
        try {
            const address = server.address();
            chai_1.assert.isObject(address);
            const port = address.port;
            const fetchStatus = (path, method, body, contentType) => new Promise((resolve, reject) => {
                const req = node_http_1.default.request({
                    hostname: "127.0.0.1",
                    port,
                    path,
                    method,
                    headers: contentType ? { "Content-Type": contentType } : undefined,
                }, (res) => {
                    res.resume();
                    res.on("end", () => { var _a; return resolve((_a = res.statusCode) !== null && _a !== void 0 ? _a : 0); });
                });
                req.on("error", reject);
                if (body) {
                    req.write(body);
                }
                req.end();
            });
            const statusJson = await fetchStatus("/oauth/access_token", "POST", "{}", "application/json");
            chai_1.assert.equal(statusJson, 401);
            const lines = [];
            const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
            // 1. JSON body (CrewSense / Aladtec) via both { err } and err directly
            const rawJsonBody = JSON.stringify({
                client_id: "CID123456789",
                client_secret: "SEKRET456",
                grant_type: "client_credentials",
            });
            const jsonErr = new FakeAxiosError("Request failed with status code 401", "ERR_BAD_REQUEST", {
                url: `http://127.0.0.1:${port}/oauth/access_token`,
                headers: new FakeAxiosHeaders({ "Content-Type": "application/json" }),
                data: rawJsonBody,
            }, { status: 401 });
            log === null || log === void 0 ? void 0 : log.error({ err: jsonErr }, "crewsense failed");
            log === null || log === void 0 ? void 0 : log.error(jsonErr, "crewsense failed direct");
            chai_1.assert.equal(jsonErr.config.data, rawJsonBody);
            // 2. Urlencoded body (ImageTrend) via both { err } and err directly
            const rawFormBody = "grant_type=password&username=alice&password=supersecret";
            const formErr = new FakeAxiosError("Request failed with status code 401", "ERR_BAD_REQUEST", {
                url: `http://127.0.0.1:${port}/oauth/token`,
                headers: new FakeAxiosHeaders({ "Content-Type": "application/x-www-form-urlencoded" }),
                data: rawFormBody,
            }, { status: 401 });
            log === null || log === void 0 ? void 0 : log.error({ err: formErr }, "imagetrend failed");
            log === null || log === void 0 ? void 0 : log.error(formErr, "imagetrend failed direct");
            chai_1.assert.equal(formErr.config.data, rawFormBody);
            // 3. ESO-style query URL
            const esoUrl = "https://eso.example/API?custId=1234567890&vendorkey=abcdef1234567&pass=topsecret&startTime=2026-01-01";
            const esoErr = new FakeAxiosError("Request failed with status code 401", "ERR_BAD_REQUEST", { url: esoUrl }, { status: 401 });
            log === null || log === void 0 ? void 0 : log.error({ err: esoErr }, "eso failed");
            // 4. user:pass@ URL
            const userinfoUrl = "https://alice:topsecret@api.example.com/v1/test?api_key=abcdef1234567";
            const userinfoErr = new FakeAxiosError("Request failed with status code 401", "ERR_BAD_REQUEST", { url: userinfoUrl, baseURL: "https://alice:topsecret@api.example.com" }, { status: 401 });
            log === null || log === void 0 ? void 0 : log.error({ err: userinfoErr }, "userinfo failed");
            chai_1.assert.equal(lines.length, 6);
            for (const idx of [0, 1]) {
                const serialized = JSON.stringify(lines[idx]);
                chai_1.assert.notInclude(serialized, "SEKRET456");
                chai_1.assert.notInclude(serialized, "CID123456789");
                const errObj = lines[idx].err;
                const parsedBody = JSON.parse(errObj.config.data);
                chai_1.assert.equal(parsedBody.client_id, "CID1234");
                chai_1.assert.equal(parsedBody.client_secret, "<redacted>");
                chai_1.assert.equal(parsedBody.grant_type, "client_credentials");
            }
            for (const idx of [2, 3]) {
                const serialized = JSON.stringify(lines[idx]);
                chai_1.assert.notInclude(serialized, "supersecret");
                const errObj = lines[idx].err;
                const parsedParams = new URLSearchParams(errObj.config.data);
                chai_1.assert.equal(parsedParams.get("grant_type"), "password");
                chai_1.assert.equal(parsedParams.get("username"), "alice");
                chai_1.assert.equal(parsedParams.get("password"), "<redacted>");
            }
            const esoLine = lines[4].err;
            chai_1.assert.notInclude(JSON.stringify(lines[4]), "topsecret");
            chai_1.assert.notInclude(JSON.stringify(lines[4]), "1234567890");
            chai_1.assert.equal(esoLine.config.url, "https://eso.example/API?custId=1234567&vendorkey=abcdef1&pass=<redacted>&startTime=2026-01-01");
            const userinfoLine = lines[5].err;
            const userinfoSerialized = JSON.stringify(lines[5]);
            chai_1.assert.notInclude(userinfoSerialized, "alice");
            chai_1.assert.notInclude(userinfoSerialized, "topsecret");
            chai_1.assert.equal(userinfoLine.config.url, "https://api.example.com/v1/test?api_key=abcdef1");
            chai_1.assert.equal(userinfoLine.config.baseURL, "https://api.example.com");
        }
        finally {
            await new Promise((resolve) => {
                server.close(() => resolve());
            });
        }
    });
    (0, node_test_1.it)("caps oversized Axios bodies, masks binary and malformed bodies, and leaves plain URLs untouched", () => {
        const lines = [];
        const log = (0, pino_logger_1.default)({ name: "test", logToConsole: true }, createCaptureStream(lines));
        const oversized = JSON.stringify({ client_secret: "secret", pad: "x".repeat(redaction_1.MAX_PARSE_BODY_BYTES + 100) });
        const oversizedBytes = Buffer.byteLength(oversized, "utf8");
        class FakeStream {
            constructor() {
                this.readable = true;
            }
        }
        log === null || log === void 0 ? void 0 : log.error({
            err: new FakeAxiosError("oversized", "ERR", { data: oversized }),
        }, "oversized");
        log === null || log === void 0 ? void 0 : log.error({
            err: new FakeAxiosError("buffer", "ERR", { data: Buffer.from("secret-bytes") }),
        }, "buffer");
        log === null || log === void 0 ? void 0 : log.error({
            err: new FakeAxiosError("uint8", "ERR", { data: new Uint8Array([1, 2, 3]) }),
        }, "uint8");
        log === null || log === void 0 ? void 0 : log.error({
            err: new FakeAxiosError("stream", "ERR", { data: new FakeStream() }),
        }, "stream");
        log === null || log === void 0 ? void 0 : log.error({
            err: new FakeAxiosError("bad-json", "ERR", { data: "{not-json: secret" }),
        }, "bad-json");
        log === null || log === void 0 ? void 0 : log.error({
            err: new FakeAxiosError("bad-form", "ERR", {
                headers: new FakeAxiosHeaders({ "Content-Type": "application/x-www-form-urlencoded" }),
                data: "not-a-kv-pair",
            }),
        }, "bad-form");
        chai_1.assert.equal(lines[0].err.config.data, `<redacted: ${oversizedBytes} bytes>`);
        chai_1.assert.equal(lines[1].err.config.data, "<redacted: binary>");
        chai_1.assert.equal(lines[2].err.config.data, "<redacted: binary>");
        chai_1.assert.equal(lines[3].err.config.data, "<redacted: binary>");
        chai_1.assert.equal(lines[4].err.config.data, "<redacted>");
        chai_1.assert.equal(lines[5].err.config.data, "<redacted>");
        const plainUrl = "/api/v1/schedule/shifts";
        chai_1.assert.strictEqual((0, redaction_1.redactURLString)(plainUrl), plainUrl);
        const urlObj = {
            url: plainUrl,
            baseURL: "https://api.example.com",
            href: "https://api.example.com/v1/items",
            uri: "/v1/items",
            endpointUrl: "https://api.example.com/endpoint",
        };
        chai_1.assert.strictEqual((0, redaction_1.redactSecrets)(urlObj), urlObj);
        const emailQueryUrl = "https://example.com/users?email=alice@example.com";
        chai_1.assert.equal((0, redaction_1.redactURLString)(emailQueryUrl), emailQueryUrl);
    });
});
//# sourceMappingURL=redaction.js.map