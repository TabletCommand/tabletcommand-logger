"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const chai_1 = require("chai");
const node_events_1 = require("node:events");
const node_http_1 = __importDefault(require("node:http"));
const node_test_1 = require("node:test");
const node_stream_1 = require("node:stream");
const logger_1 = __importStar(require("../middleware/logger"));
const pino_logger_1 = __importDefault(require("../pino-logger"));
// cspell:ignore tcmobile
(0, node_test_1.describe)("Logger Middleware", function () {
    (0, node_test_1.describe)("Redact Headers", () => {
        // Sample values only. Every one is made up.
        const sample = "abcdef1234567";
        const other = "1234567abcdef";
        (0, node_test_1.it)("cuts every key header to 7 characters", function () {
            const sut = (0, logger_1.redactHeaders)({
                authorization: `Bearer ${sample}`,
                apikey: sample,
                personnelapikey: sample,
                "x-tc-auth-token": sample,
            });
            chai_1.assert.deepEqual(sut, {
                authorization: "Bearer abcdef1",
                apikey: "abcdef1",
                personnelapikey: "abcdef1",
                "x-tc-auth-token": "abcdef1",
            });
        });
        (0, node_test_1.it)("keeps the authorization scheme and cuts the credential behind it", function () {
            const sut = (0, logger_1.redactHeaders)({ authorization: `Basic ${sample}` });
            chai_1.assert.deepEqual(sut, { authorization: "Basic abcdef1" });
        });
        (0, node_test_1.it)("cuts an authorization header that carries no scheme", function () {
            const sut = (0, logger_1.redactHeaders)({ authorization: sample });
            chai_1.assert.deepEqual(sut, { authorization: "abcdef1" });
        });
        // The first word was kept whole as a scheme, which logged a credential that holds a
        // space.
        (0, node_test_1.it)("cuts an authorization credential that holds a space", function () {
            const sut = (0, logger_1.redactHeaders)({ authorization: "abcdef1234567 7654321fedcba" });
            chai_1.assert.deepEqual(sut, { authorization: "abcdef1" });
        });
        (0, node_test_1.it)("keeps the cookie names and drops the values", function () {
            const sut = (0, logger_1.redactHeaders)({
                cookie: `seneca-login=${sample}; saml=${other}`,
            });
            chai_1.assert.deepEqual(sut, {
                cookie: "seneca-login=<redacted>; saml=<redacted>",
            });
        });
        (0, node_test_1.it)("skips the empty segment of a cookie that ends in a semicolon", function () {
            const sut = (0, logger_1.redactHeaders)({ cookie: "seneca-login=abc;" });
            chai_1.assert.deepEqual(sut, { cookie: "seneca-login=<redacted>" });
        });
        (0, node_test_1.it)("returns an empty cookie unchanged", function () {
            const sut = (0, logger_1.redactHeaders)({ cookie: "" });
            chai_1.assert.deepEqual(sut, { cookie: "" });
        });
        (0, node_test_1.it)("redacts set-cookie header leaving attributes intact", function () {
            const sutString = (0, logger_1.redactHeaders)({
                "set-cookie": "session=SECRET_TOKEN; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None",
            });
            chai_1.assert.deepEqual(sutString, {
                "set-cookie": "session=<redacted>; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None",
            });
            const sutArray = (0, logger_1.redactHeaders)({
                "set-cookie": [
                    "session=SECRET123; Path=/; HttpOnly; Secure; SameSite=None",
                    "remember=VAL456; Path=/; HttpOnly",
                ],
            });
            chai_1.assert.deepEqual(sutArray, {
                "set-cookie": [
                    "session=<redacted>; Path=/; HttpOnly; Secure; SameSite=None",
                    "remember=<redacted>; Path=/; HttpOnly",
                ],
            });
        });
        (0, node_test_1.it)("matches the header name without case", function () {
            const sut = (0, logger_1.redactHeaders)({
                Cookie: `seneca-login=${sample}`,
                ApiKey: sample,
            });
            chai_1.assert.deepEqual(sut, {
                Cookie: "seneca-login=<redacted>",
                ApiKey: "abcdef1",
            });
        });
        (0, node_test_1.it)("redacts every value of a repeated header", function () {
            const sut = (0, logger_1.redactHeaders)({ apikey: [sample, other] });
            chai_1.assert.deepEqual(sut, { apikey: ["abcdef1", "1234567"] });
        });
        (0, node_test_1.it)("leaves the headers that identify the client", function () {
            const sut = (0, logger_1.redactHeaders)({
                "user-agent": "TCMobile 3.0.3 b216",
                "x-tc-bundle-identifier": "com.tabletcommand.tcmobile",
            });
            chai_1.assert.deepEqual(sut, {
                "user-agent": "TCMobile 3.0.3 b216",
                "x-tc-bundle-identifier": "com.tabletcommand.tcmobile",
            });
        });
        // This runs in a res "finish" listener, where a throw ends the process.
        (0, node_test_1.it)("drops a value that is not a string instead of throwing", function () {
            const sut = (0, logger_1.redactHeaders)({
                apikey: 12345,
                cookie: { name: "seneca-login" },
                authorization: null,
                personnelapikey: [sample, 12345],
            });
            chai_1.assert.deepEqual(sut, {
                apikey: "<redacted>",
                cookie: "<redacted>",
                authorization: "<redacted>",
                personnelapikey: ["abcdef1", "<redacted>"],
            });
        });
        (0, node_test_1.it)("leaves the request headers alone", function () {
            const headers = { apikey: sample, cookie: `seneca-login=${sample}` };
            (0, logger_1.redactHeaders)(headers);
            chai_1.assert.deepEqual(headers, { apikey: sample, cookie: `seneca-login=${sample}` });
        });
    });
    (0, node_test_1.describe)("Redact Query", () => {
        const sample = "abcdef1234567";
        (0, node_test_1.it)("cuts every key parameter to 7 characters", function () {
            const sut = (0, logger_1.redactQuery)({
                apikey: sample,
                personnelApiKey: sample,
                signupKey: sample,
            });
            chai_1.assert.deepEqual(sut, {
                apikey: "abcdef1",
                personnelApiKey: "abcdef1",
                signupKey: "abcdef1",
            });
        });
        (0, node_test_1.it)("leaves the parameters that are not credentials", function () {
            const sut = (0, logger_1.redactQuery)({ v: "4", shared: "1" });
            chai_1.assert.deepEqual(sut, { v: "4", shared: "1" });
        });
        (0, node_test_1.it)("cuts a parameter that wraps a key name", function () {
            const sut = (0, logger_1.redactQuery)({ deviceApiKey: sample, apikeyHash: sample });
            chai_1.assert.deepEqual(sut, { deviceApiKey: "abcdef1", apikeyHash: "abcdef1" });
        });
        (0, node_test_1.it)("does not throw on a malformed escape in a parameter name", function () {
            const sut = (0, logger_1.redactQuery)({ "%ZZ": "4" });
            chai_1.assert.deepEqual(sut, { "%ZZ": "4" });
        });
        (0, node_test_1.it)("cuts every value of a repeated parameter", function () {
            const sut = (0, logger_1.redactQuery)({ apikey: [sample, "7654321fedcba"] });
            chai_1.assert.deepEqual(sut, { apikey: ["abcdef1", "7654321"] });
        });
        (0, node_test_1.it)("drops a value that is not a string", function () {
            const sut = (0, logger_1.redactQuery)({ apikey: { nested: sample } });
            chai_1.assert.deepEqual(sut, { apikey: "<redacted>" });
        });
        // redactQuery used to write the short key back onto req.query, which every handler
        // after the logger reads.
        (0, node_test_1.it)("leaves the request query alone", function () {
            const query = { apikey: sample };
            (0, logger_1.redactQuery)(query);
            chai_1.assert.deepEqual(query, { apikey: sample });
        });
        (0, node_test_1.it)("redactQuery and redactOriginalURL redact the same parameters the same way", () => {
            const query = {
                password: "hunter2",
                token: "abcdefghijkl",
                client_id: "CID123456789",
                apiKey: "abcdefghijkl",
                page: "2",
            };
            const redactedUrl = (0, logger_1.redactOriginalURL)("/p?" + new URLSearchParams(query).toString());
            const fromURL = Object.fromEntries(new URLSearchParams(redactedUrl.substring(redactedUrl.indexOf("?") + 1)));
            chai_1.assert.deepEqual((0, logger_1.redactQuery)(query), fromURL);
        });
    });
    (0, node_test_1.describe)("Redact Original URL", () => {
        const url = "http://local:3442/incident?";
        (0, node_test_1.it)("apikey is last", function () {
            const prevApiKey = "apikey=abcdef1234567";
            const expApiKey = "apikey=abcdef1";
            const redacted = (0, logger_1.redactOriginalURL)(url + prevApiKey);
            chai_1.assert.equal(redacted, url + expApiKey);
        });
        (0, node_test_1.it)("apikey is middle of url", function () {
            const prevApiKey = "apikey=abcdef1234567&k=1";
            const expApiKey = "apikey=abcdef1&k=1";
            const redacted = (0, logger_1.redactOriginalURL)(url + prevApiKey);
            chai_1.assert.equal(redacted, url + expApiKey);
        });
        (0, node_test_1.it)("apikey is short", function () {
            const prevApiKey = "apikey=1&";
            const expApiKey = "apikey=1&";
            const redacted = (0, logger_1.redactOriginalURL)(url + prevApiKey);
            chai_1.assert.equal(redacted, url + expApiKey);
        });
        // req.originalUrl is what both loggers pass in, and it is always relative.
        (0, node_test_1.it)("cuts the apikey of a relative url", function () {
            const redacted = (0, logger_1.redactOriginalURL)("/api/v1/incident?apikey=abcdef1234567");
            chai_1.assert.equal(redacted, "/api/v1/incident?apikey=abcdef1");
        });
        (0, node_test_1.it)("cuts every key parameter, in either spelling", function () {
            const redacted = (0, logger_1.redactOriginalURL)("/api/v2/personnel?personnelApiKey=abcdef1234567&signupkey=1234567abcdef&v=4");
            chai_1.assert.equal(redacted, "/api/v2/personnel?personnelApiKey=abcdef1&signupkey=1234567&v=4");
        });
        (0, node_test_1.it)("cuts more than one key in the same url", function () {
            const redacted = (0, logger_1.redactOriginalURL)("/api/v2/personnel?apikey=abcdef1234567&personnelApiKey=1234567abcdef");
            chai_1.assert.equal(redacted, "/api/v2/personnel?apikey=abcdef1&personnelApiKey=1234567");
        });
        (0, node_test_1.it)("cuts a parameter that wraps a key name", function () {
            const redacted = (0, logger_1.redactOriginalURL)("/api/v1/incident?departmentApikey=abcdef1234567&apikeyHash=abcdef1234567");
            chai_1.assert.equal(redacted, "/api/v1/incident?departmentApikey=abcdef1&apikeyHash=abcdef1");
        });
        (0, node_test_1.it)("leaves a parameter whose value holds a key name", function () {
            const redacted = (0, logger_1.redactOriginalURL)("/api/v1/incident?sort=apikey&v=4");
            chai_1.assert.equal(redacted, "/api/v1/incident?sort=apikey&v=4");
        });
        // Express decodes the name, so api%6Bey reaches tabletcommand-session as apikey.
        (0, node_test_1.it)("cuts a key parameter whose name is encoded", function () {
            const redacted = (0, logger_1.redactOriginalURL)("/api/v1/incident?api%6Bey=abcdef1234567");
            chai_1.assert.equal(redacted, "/api/v1/incident?api%6Bey=abcdef1");
        });
        (0, node_test_1.it)("cuts the key of a url nested in a parameter value", function () {
            const redacted = (0, logger_1.redactOriginalURL)("/login?next=/api/v1/incident?apikey=abcdef1234567");
            chai_1.assert.equal(redacted, "/login?next=/api/v1/incident?apikey=abcdef1");
        });
        (0, node_test_1.it)("leaves a url that carries no query", function () {
            chai_1.assert.equal((0, logger_1.redactOriginalURL)("/api/v1/incident"), "/api/v1/incident");
        });
        (0, node_test_1.it)("leaves a parameter that carries no value", function () {
            chai_1.assert.equal((0, logger_1.redactOriginalURL)("/api/v1/incident?apikey&v=4"), "/api/v1/incident?apikey&v=4");
        });
        // decodeURIComponent throws on a malformed escape, and this runs where a throw ends
        // the process.
        (0, node_test_1.it)("does not throw on a malformed escape in a parameter name", function () {
            chai_1.assert.equal((0, logger_1.redactOriginalURL)("/api/v1/incident?%ZZ=1&apikey=abcdef1234567"), "/api/v1/incident?%ZZ=1&apikey=abcdef1");
        });
        // A regex over the whole url backtracked for as long as the url.
        (0, node_test_1.it)("redacts a long url without backtracking", function () {
            const start = process.hrtime.bigint();
            (0, logger_1.redactOriginalURL)("/x?" + "apikey".repeat(20000));
            const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
            chai_1.assert.isBelow(elapsedMs, 100);
        });
        (0, node_test_1.it)("returns an empty string for a missing url", function () {
            chai_1.assert.equal((0, logger_1.redactOriginalURL)(), "");
            chai_1.assert.equal((0, logger_1.redactOriginalURL)(""), "");
        });
    });
    (0, node_test_1.describe)("Access Log", () => {
        function logLine(req) {
            let line = {};
            const logger = {
                info: (msg) => {
                    line = msg;
                },
            };
            const res = new node_events_1.EventEmitter();
            res.statusCode = 200;
            (0, logger_1.default)(logger)(req, res, () => undefined);
            res.emit("finish");
            return line;
        }
        (0, node_test_1.it)("redacts both copies of the url", function () {
            const line = logLine({
                method: "GET",
                originalUrl: "/api/v1/incident?apikey=abcdef1234567",
                headers: { apikey: "abcdef1234567" },
            });
            chai_1.assert.equal(line.url, "/api/v1/incident?apikey=abcdef1");
            chai_1.assert.deepEqual(line.req, {
                body: undefined,
                headers: { apikey: "abcdef1" },
                method: "GET",
                originalUrl: "/api/v1/incident?apikey=abcdef1",
            });
        });
    });
    (0, node_test_1.describe)("pino-http integration with real logger", () => {
        (0, node_test_1.it)("redacts response set-cookie and authorization headers (H1)", async () => {
            const lines = [];
            const capture = new node_stream_1.Writable({
                write(chunk, _encoding, callback) {
                    try {
                        lines.push(JSON.parse(chunk.toString()));
                    }
                    catch {
                        // ignore
                    }
                    callback();
                },
            });
            const log = (0, pino_logger_1.default)({ name: "test-response-redaction" }, capture);
            const middleware = (0, logger_1.default)(log);
            const server = node_http_1.default.createServer((req, res) => {
                middleware(req, res, () => {
                    res.setHeader("set-cookie", "session=SECRET; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None");
                    res.setHeader("authorization", "Bearer SECRET12345");
                    res.statusCode = 200;
                    res.end("ok");
                });
            });
            await new Promise((resolve, reject) => {
                server.listen(0, () => {
                    const address = server.address();
                    if (!address || typeof address === "string") {
                        server.close();
                        return reject(new Error("Unable to bind test server"));
                    }
                    const port = address.port;
                    node_http_1.default.get(`http://127.0.0.1:${port}/test`, (res) => {
                        res.resume();
                        res.on("end", () => {
                            server.close(() => resolve());
                        });
                    }).on("error", (err) => {
                        server.close(() => reject(err));
                    });
                });
            });
            chai_1.assert.equal(lines.length, 1);
            const line = lines[0];
            const resObj = line.res;
            chai_1.assert.isDefined(resObj);
            chai_1.assert.equal(resObj.statusCode, 200);
            const setCookie = String(resObj.headers["set-cookie"]);
            chai_1.assert.include(setCookie, "session=<redacted>");
            chai_1.assert.notInclude(setCookie, "SECRET");
            chai_1.assert.include(setCookie, "SameSite=None");
            chai_1.assert.include(setCookie, "HttpOnly");
            chai_1.assert.include(setCookie, "Secure");
            chai_1.assert.include(setCookie, "Path=/");
            chai_1.assert.include(setCookie, "Domain=.tabletcommand.com");
            chai_1.assert.include(setCookie, "Max-Age=3600");
            chai_1.assert.equal(resObj.headers.authorization, "Bearer SECRET1");
        });
        (0, node_test_1.it)("redacts credentials in request login body (M2)", async () => {
            const lines = [];
            const capture = new node_stream_1.Writable({
                write(chunk, _encoding, callback) {
                    try {
                        lines.push(JSON.parse(chunk.toString()));
                    }
                    catch {
                        // ignore
                    }
                    callback();
                },
            });
            const log = (0, pino_logger_1.default)({ name: "test-login-body" }, capture);
            const middleware = (0, logger_1.default)(log);
            const server = node_http_1.default.createServer((req, res) => {
                req.body = {
                    username: "alice",
                    password: "mySecretPassword123",
                };
                middleware(req, res, () => {
                    res.statusCode = 200;
                    res.end("ok");
                });
            });
            await new Promise((resolve, reject) => {
                server.listen(0, () => {
                    const address = server.address();
                    if (!address || typeof address === "string") {
                        server.close();
                        return reject(new Error("Unable to bind test server"));
                    }
                    const port = address.port;
                    const postReq = node_http_1.default.request(`http://127.0.0.1:${port}/login`, { method: "POST" }, (res) => {
                        res.resume();
                        res.on("end", () => {
                            server.close(() => resolve());
                        });
                    });
                    postReq.on("error", (err) => {
                        server.close(() => reject(err));
                    });
                    postReq.end();
                });
            });
            chai_1.assert.equal(lines.length, 1);
            const line = lines[0];
            const reqObj = line.req;
            chai_1.assert.isDefined(reqObj);
            chai_1.assert.equal(reqObj.body.username, "alice");
            chai_1.assert.equal(reqObj.body.password, "<redacted>");
        });
        (0, node_test_1.it)("redacts secrets inside array of objects in request body (M2)", async () => {
            const lines = [];
            const capture = new node_stream_1.Writable({
                write(chunk, _encoding, callback) {
                    try {
                        lines.push(JSON.parse(chunk.toString()));
                    }
                    catch {
                        // ignore
                    }
                    callback();
                },
            });
            const log = (0, pino_logger_1.default)({ name: "test-array-body" }, capture);
            const middleware = (0, logger_1.default)(log);
            const server = node_http_1.default.createServer((req, res) => {
                req.body = {
                    items: [
                        { apikey: "abcdef1234567" },
                    ],
                };
                middleware(req, res, () => {
                    res.statusCode = 200;
                    res.end("ok");
                });
            });
            await new Promise((resolve, reject) => {
                server.listen(0, () => {
                    const address = server.address();
                    if (!address || typeof address === "string") {
                        server.close();
                        return reject(new Error("Unable to bind test server"));
                    }
                    const port = address.port;
                    const postReq = node_http_1.default.request(`http://127.0.0.1:${port}/items`, { method: "POST" }, (res) => {
                        res.resume();
                        res.on("end", () => {
                            server.close(() => resolve());
                        });
                    });
                    postReq.on("error", (err) => {
                        server.close(() => reject(err));
                    });
                    postReq.end();
                });
            });
            chai_1.assert.equal(lines.length, 1);
            const line = lines[0];
            const reqObj = line.req;
            chai_1.assert.isDefined(reqObj);
            chai_1.assert.equal(reqObj.body.items[0].apikey, "abcdef1");
        });
        (0, node_test_1.it)("logs a body parsed after the middleware, and each field once", async () => {
            const raw = [];
            const capture = new node_stream_1.Writable({
                write(chunk, _encoding, callback) {
                    raw.push(chunk.toString());
                    callback();
                },
            });
            const log = (0, pino_logger_1.default)({ name: "test-late-body" }, capture);
            const middleware = (0, logger_1.default)(log);
            const server = node_http_1.default.createServer((req, res) => {
                middleware(req, res, () => {
                    // Stands in for express.json() mounted after the logger.
                    req.body = { username: "alice", password: "mySecretPassword123" };
                    res.statusCode = 404;
                    res.end("missing");
                });
            });
            await new Promise((resolve, reject) => {
                server.listen(0, () => {
                    const address = server.address();
                    if (!address || typeof address === "string") {
                        server.close();
                        return reject(new Error("Unable to bind test server"));
                    }
                    const postReq = node_http_1.default.request(`http://127.0.0.1:${address.port}/login?apikey=abcdef1234567`, { method: "POST" }, (res) => {
                        res.resume();
                        res.on("end", () => {
                            server.close(() => resolve());
                        });
                    });
                    postReq.on("error", (err) => {
                        server.close(() => reject(err));
                    });
                    postReq.end();
                });
            });
            chai_1.assert.equal(raw.length, 1);
            const text = raw[0];
            // Top-level keys only: "method" also appears inside req.
            for (const key of ["status", "url", "remoteAddress", "httpVersion", "req"]) {
                const count = text.split(`"${key}":`).length - 1;
                chai_1.assert.equal(count, 1, `expected one "${key}" key in ${text}`);
            }
            const line = JSON.parse(text);
            chai_1.assert.equal(line.status, 404);
            chai_1.assert.equal(line.method, "POST");
            chai_1.assert.equal(line.url, "/login?apikey=abcdef1");
            const reqObj = line.req;
            chai_1.assert.equal(reqObj.body.username, "alice");
            chai_1.assert.equal(reqObj.body.password, "<redacted>");
            chai_1.assert.equal(reqObj.originalUrl, "/login?apikey=abcdef1");
            chai_1.assert.equal(line.res.statusCode, 404);
        });
        (0, node_test_1.it)("gives handlers a req.log that writes through the logger", async () => {
            const lines = [];
            const capture = new node_stream_1.Writable({
                write(chunk, _encoding, callback) {
                    lines.push(JSON.parse(chunk.toString()));
                    callback();
                },
            });
            const log = (0, pino_logger_1.default)({ name: "test-req-log" }, capture);
            const middleware = (0, logger_1.default)(log);
            const server = node_http_1.default.createServer((req, res) => {
                middleware(req, res, () => {
                    req.log.info({ step: "handler" }, "inside handler");
                    res.end("ok");
                });
            });
            await new Promise((resolve, reject) => {
                server.listen(0, () => {
                    const address = server.address();
                    if (!address || typeof address === "string") {
                        server.close();
                        return reject(new Error("Unable to bind test server"));
                    }
                    node_http_1.default.get(`http://127.0.0.1:${address.port}/x`, (res) => {
                        res.resume();
                        res.on("end", () => {
                            server.close(() => resolve());
                        });
                    }).on("error", (err) => {
                        server.close(() => reject(err));
                    });
                });
            });
            chai_1.assert.equal(lines.length, 2);
            chai_1.assert.equal(lines[0].msg, "inside handler");
            chai_1.assert.equal(lines[0].service, "test-req-log");
            chai_1.assert.isDefined(lines[0].reqId);
            chai_1.assert.equal(lines[0].reqId, lines[1].reqId);
        });
    });
});
//# sourceMappingURL=middleware-logger.js.map