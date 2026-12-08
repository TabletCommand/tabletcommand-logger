"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_PARSE_BODY_BYTES = exports.MAX_REDACT_DEPTH = exports.redacted = exports.keyParams = exports.keyHeaders = void 0;
exports.isKeyParam = isKeyParam;
exports.decodeName = decodeName;
exports.keepPrefix = keepPrefix;
exports.redactAuthorization = redactAuthorization;
exports.redactCookie = redactCookie;
exports.redactSetCookie = redactSetCookie;
exports.redactorFor = redactorFor;
exports.redactHeaderValue = redactHeaderValue;
exports.redactHeaders = redactHeaders;
exports.redactQueryValue = redactQueryValue;
exports.redactQuery = redactQuery;
exports.redactParamPair = redactParamPair;
exports.redactOriginalURL = redactOriginalURL;
exports.redactURLString = redactURLString;
exports.normalizeKey = normalizeKey;
exports.secretKind = secretKind;
exports.redactSecretValue = redactSecretValue;
exports.redactSecrets = redactSecrets;
const lodash_1 = __importDefault(require("lodash"));
// Each of these authenticates a request on its own, so a log line that keeps the whole
// value is a live credential. The header stays, cut to a 7-character prefix: enough to
// tell two keys apart, not enough to replay one. Node lowercases incoming header names.
exports.keyHeaders = [
    "authorization",
    "apikey",
    "personnelapikey",
    "x-tc-auth-token",
];
// tabletcommand-session reads each of these from the query string when the header is
// absent, and accepts either spelling. signupKey only ever arrives in the query.
exports.keyParams = [
    "apikey",
    "personnelapikey",
    "signupkey",
];
// A route can wrap a key name in a longer parameter name, such as deviceApiKey, so match
// the name loosely. Cutting a parameter that holds no credential costs nothing.
function isKeyParam(name) {
    const lower = decodeName(name).toLowerCase();
    return exports.keyParams.some((keyParam) => lower.includes(keyParam));
}
// Express decodes the name before tabletcommand-session reads it, so api%6Bey
// authenticates as apikey and has to be matched the same way. decodeURIComponent throws
// on a malformed escape, and this runs in a res "finish" listener where a throw ends the
// process.
function decodeName(name) {
    try {
        return decodeURIComponent(name.replace(/\+/g, " "));
    }
    catch {
        return name;
    }
}
exports.redacted = "<redacted>";
function keepPrefix(value) {
    return value.substring(0, 7);
}
// Every scheme this service accepts is a short word, such as Bearer or Basic.
const schemePattern = /^[A-Za-z]{1,20}$/;
// A scheme fills the whole prefix on its own, so keep it and take the prefix from the
// credential behind it. A first word that is not a scheme is part of the credential, so
// cut the value whole rather than keep that word.
function redactAuthorization(value) {
    const [scheme, ...rest] = value.split(" ");
    if (rest.length === 0 || !schemePattern.test(scheme)) {
        return keepPrefix(value);
    }
    return `${scheme} ${keepPrefix(rest.join(" "))}`;
}
// Cookie names answer "did the caller send a session at all", so they stay and the values go.
function redactCookie(value) {
    return value
        .split(";")
        .map((pair) => pair.split("=")[0].trim())
        .filter((name) => name !== "")
        .map((name) => `${name}=${exports.redacted}`)
        .join("; ");
}
// Set-Cookie header contains the cookie pair first, followed by optional attributes
// (e.g. "session=SECRET; Path=/; Domain=.tabletcommand.com; Max-Age=3600; HttpOnly; Secure; SameSite=None").
// Redact only the first pair's value while keeping attributes intact for security auditing.
function redactSetCookie(value) {
    if (!value || value.trim() === "") {
        return "";
    }
    const parts = value.split(";");
    const first = parts[0].trim();
    if (first === "") {
        return "";
    }
    const equalsIndex = first.indexOf("=");
    const firstRedacted = equalsIndex < 0
        ? `${first}=${exports.redacted}`
        : `${first.substring(0, equalsIndex).trim()}=${exports.redacted}`;
    const attributes = parts
        .slice(1)
        .map((attr) => attr.trim())
        .filter((attr) => attr !== "");
    if (attributes.length === 0) {
        return firstRedacted;
    }
    return [firstRedacted, ...attributes].join("; ");
}
function redactorFor(name) {
    if (name === "cookie") {
        return redactCookie;
    }
    if (name === "set-cookie") {
        return redactSetCookie;
    }
    if (name === "authorization") {
        return redactAuthorization;
    }
    return keepPrefix;
}
// Node only gives a string or an array of strings, so anything else means other
// middleware wrote to req.headers. Drop it rather than throw: this runs in a res
// "finish" listener, where an exception ends the process.
function redactHeaderValue(name, value) {
    const redact = redactorFor(name);
    if (lodash_1.default.isArray(value)) {
        return value.map((entry) => (lodash_1.default.isString(entry) ? redact(entry) : exports.redacted));
    }
    if (!lodash_1.default.isString(value)) {
        return exports.redacted;
    }
    return redact(value);
}
function redactHeaders(headers) {
    const clean = { ...headers };
    for (const [name, value] of Object.entries(clean)) {
        const lower = name.toLowerCase();
        const isCookie = lower === "cookie" || lower === "set-cookie";
        if (lodash_1.default.isUndefined(value) || (!isCookie && !exports.keyHeaders.includes(lower))) {
            continue;
        }
        clean[name] = redactHeaderValue(lower, value);
    }
    return clean;
}
// One rule for a query parameter name, whether it comes from a URL string or req.query.
function paramKind(name) {
    var _a;
    const kind = (_a = secretKind(decodeName(name))) !== null && _a !== void 0 ? _a : (isKeyParam(name) ? "prefix" : null);
    // Header-only kinds mean nothing for a query value, so treat them as a key.
    return kind === "cookie" || kind === "set-cookie" ? "prefix" : kind;
}
function redactQueryValue(value, kind = "prefix") {
    if (lodash_1.default.isString(value)) {
        return redactString(kind, value);
    }
    if (lodash_1.default.isArray(value)) {
        return value.map((entry) => (lodash_1.default.isString(entry) ? redactString(kind, entry) : exports.redacted));
    }
    return exports.redacted;
}
function redactQuery(query) {
    const clean = { ...query };
    for (const [name, value] of Object.entries(clean)) {
        const kind = paramKind(name);
        if (lodash_1.default.isUndefined(value) || !kind) {
            continue;
        }
        clean[name] = redactQueryValue(value, kind);
    }
    return clean;
}
function redactParamPair(pair) {
    const split = pair.indexOf("=");
    if (split < 0) {
        return pair;
    }
    const kind = paramKind(pair.substring(0, split));
    if (!kind) {
        return pair;
    }
    return pair.substring(0, split + 1) + redactString(kind, pair.substring(split + 1));
}
// req.originalUrl is relative, so this splits the string rather than parsing a URL. A
// regex over the whole string backtracks for as long as the url, and the url comes from
// the caller. Splitting on "?" as well as "&" reaches a nested url in a parameter value.
function redactOriginalURL(maybeURL) {
    if (!lodash_1.default.isString(maybeURL) || maybeURL === "") {
        return "";
    }
    const queryStart = maybeURL.indexOf("?");
    if (queryStart < 0) {
        return maybeURL;
    }
    const path = maybeURL.substring(0, queryStart + 1);
    const parts = maybeURL.substring(queryStart + 1).split(/([?&])/);
    return path + parts.map((part, index) => (index % 2 === 0 ? redactParamPair(part) : part)).join("");
}
const urlKeys = new Set([
    "url",
    "baseurl",
    "href",
    "uri",
    "connectionstring",
    "dsn",
]);
function isUrlKey(normalizedName) {
    return urlKeys.has(normalizedName) || normalizedName.endsWith("url") || normalizedName.endsWith("uri");
}
function stripUrlUserinfo(raw) {
    const schemeEnd = raw.indexOf("://");
    if (schemeEnd < 0) {
        return raw;
    }
    const authorityStart = schemeEnd + 3;
    let authorityEnd = raw.length;
    for (const delimiter of ["/", "?", "#"]) {
        const idx = raw.indexOf(delimiter, authorityStart);
        if (idx >= 0 && idx < authorityEnd) {
            authorityEnd = idx;
        }
    }
    const atIdx = raw.lastIndexOf("@", authorityEnd - 1);
    if (atIdx < authorityStart) {
        return raw;
    }
    return raw.substring(0, authorityStart) + raw.substring(atIdx + 1);
}
// Redacts userinfo (user:pass@) and secret query parameters from a URL string.
// Returns the input reference unchanged when no "?" or "@" is present.
function redactURLString(raw) {
    if (!raw.includes("?") && !raw.includes("@")) {
        return raw;
    }
    try {
        let result = raw.includes("@") ? stripUrlUserinfo(raw) : raw;
        if (result.includes("?")) {
            result = redactOriginalURL(result);
        }
        return result;
    }
    catch {
        return exports.redacted;
    }
}
// Key names are compared lowercased with "-" and "_" removed, so authToken, auth_token,
// AUTH-TOKEN and x-api-key all match without listing each spelling. The names come from an
// audit of massive-tyrion and tabletcommand-backend-models (request bodies, model fields,
// outgoing request configs).
function normalizeKey(key) {
    return key.toLowerCase().replace(/[-_]/g, "");
}
// Values under these keys go entirely: a prefix of a password, private key, SSN or door
// code gives away too much of it.
const fullKeyParts = [
    "password",
    "passwd",
    "passphrase",
    "secret",
    "credential",
    "privatekey",
    "signingkey",
    "encryptionkey",
];
const fullKeys = new Set([
    "pass", // user password hash
    "pwd",
    "authpass",
    "salt",
    "ssn",
    "dateofbirth",
    "licensenumber",
    "doorcode",
]);
// Values under these keys keep a 7-character prefix, enough to tell two keys apart.
const prefixKeyParts = [
    "apikey", // apiKey, departmentApiKey, watchDutyApiKey, x-api-key, apiKeyReadOnly, ...
];
const prefixKeys = new Set([
    "signupkey",
    "partnerkey",
    "xpartnerkey",
    "cadkey",
    "vendorkey",
    "licensekey",
    "licensecode",
    "mark43key",
    "authkey",
    "accesscode",
    "joincode",
    "jwt",
    "authheader",
    "sessioncookie",
    "readonlysessioncookie",
    "authtokenplaintext",
    "clientid",
    "custid",
]);
// Pagination cursors end in "token" but carry no credential.
const notSecretTokens = ["pagetoken", "paginationtoken"];
function secretKindForNormalized(name) {
    if (name === "authorization") {
        return "authorization";
    }
    if (name === "cookie" || name === "cookies") {
        return "cookie";
    }
    if (name === "setcookie") {
        return "set-cookie";
    }
    if (fullKeys.has(name) || fullKeyParts.some((part) => name.includes(part))) {
        return "full";
    }
    if (prefixKeys.has(name) || prefixKeyParts.some((part) => name.includes(part))) {
        return "prefix";
    }
    // accessToken, refresh_token, idToken, sessionToken, x-tc-auth-token, deviceToken, ...
    if (name.endsWith("token") && !notSecretTokens.some((part) => name.endsWith(part))) {
        return "prefix";
    }
    return null;
}
function secretKind(key) {
    return secretKindForNormalized(normalizeKey(key));
}
function redactString(kind, value) {
    switch (kind) {
        case "full":
            return exports.redacted;
        case "authorization":
            return redactAuthorization(value);
        case "cookie":
            return redactCookie(value);
        case "set-cookie":
            return redactSetCookie(value);
        default:
            return keepPrefix(value);
    }
}
// Booleans, numbers and null under a secret name are flags and settings (hasAuthSecret,
// minPasswordLength), not secrets, so they stay readable.
function redactSecretValue(kind, value) {
    if (typeof value === "string") {
        return redactString(kind, value);
    }
    if (Array.isArray(value)) {
        return value.map((entry) => (typeof entry === "string" ? redactString(kind, entry) : exports.redacted));
    }
    if (value === null || typeof value === "boolean" || typeof value === "number") {
        return value;
    }
    return exports.redacted;
}
// Deeper than this the walk stops and leaves the value as it is. It bounds the cost of a
// large or cyclic object; real log payloads sit well inside it.
exports.MAX_REDACT_DEPTH = 10;
// Cap serialized Axios request bodies parsed during error redaction so large payloads never
// stall the event loop on the calling thread.
exports.MAX_PARSE_BODY_BYTES = 16 * 1024;
function isPlainObject(value) {
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}
function hasToJSON(value) {
    return typeof value.toJSON === "function";
}
function isAxiosErrorObject(value) {
    return value.isAxiosError === true;
}
function unwrapObject(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return null;
    }
    let source = value;
    if (!isPlainObject(value)) {
        if (!hasToJSON(value) || value instanceof Date) {
            return null;
        }
        source = value.toJSON();
        if (source === null || typeof source !== "object" || Array.isArray(source) || !isPlainObject(source)) {
            return null;
        }
    }
    return source;
}
function getContentTypeHeader(headers) {
    const record = unwrapObject(headers);
    if (!record) {
        return "";
    }
    for (const key of Object.keys(record)) {
        if (key.toLowerCase() === "content-type") {
            const value = record[key];
            return typeof value === "string" ? value.toLowerCase() : "";
        }
    }
    return "";
}
function redactUrlEncodedBody(raw) {
    const parsed = new URLSearchParams(raw);
    const out = new URLSearchParams();
    parsed.forEach((value, key) => {
        const kind = secretKind(key);
        out.append(key, kind ? redactString(kind, value) : value);
    });
    return out.toString();
}
function redactAxiosBody(data, headers, depth) {
    if (data === undefined || data === null) {
        return data;
    }
    if (typeof data === "string") {
        if (data === "") {
            return "";
        }
        if (data.length > exports.MAX_PARSE_BODY_BYTES) {
            return `<redacted: ${data.length} chars>`;
        }
        const byteLength = Buffer.byteLength(data, "utf8");
        if (byteLength > exports.MAX_PARSE_BODY_BYTES) {
            return `<redacted: ${byteLength} bytes>`;
        }
        try {
            const parsed = JSON.parse(data);
            if (parsed !== null && typeof parsed === "object" && (Array.isArray(parsed) || isPlainObject(parsed))) {
                return JSON.stringify(walk(parsed, depth + 1));
            }
            return exports.redacted;
        }
        catch {
            if (getContentTypeHeader(headers).includes("application/x-www-form-urlencoded") && data.includes("=")) {
                try {
                    return redactUrlEncodedBody(data);
                }
                catch {
                    return exports.redacted;
                }
            }
            return exports.redacted;
        }
    }
    if (data instanceof URLSearchParams) {
        try {
            return redactUrlEncodedBody(data.toString());
        }
        catch {
            return exports.redacted;
        }
    }
    if (Buffer.isBuffer(data) || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
        return "<redacted: binary>";
    }
    if (typeof data === "object") {
        if (Array.isArray(data) || isPlainObject(data)) {
            return walk(data, depth + 1);
        }
        return "<redacted: binary>";
    }
    return data;
}
function redactAxiosConfig(configValue, depth, rawAxiosData) {
    if (configValue === null || typeof configValue !== "object" || depth > exports.MAX_REDACT_DEPTH) {
        return configValue;
    }
    const record = unwrapObject(configValue);
    if (!record) {
        return configValue;
    }
    return walkRecord(record, depth, false, true, rawAxiosData);
}
function redactAxiosResponse(responseValue, depth) {
    const walked = walk(responseValue, depth);
    if (walked === null || typeof walked !== "object" || Array.isArray(walked) || !isPlainObject(walked)) {
        return walked;
    }
    if (!Object.prototype.hasOwnProperty.call(walked, "config")) {
        return walked;
    }
    const nextConfig = redactAxiosConfig(walked.config, depth + 1);
    if (nextConfig === walked.config) {
        return walked;
    }
    return { ...walked, config: nextConfig };
}
function walkRecord(record, depth, isAxiosErr, isAxiosConfig, rawAxiosData) {
    // Copy on write: the caller's object is never changed, and an object with nothing to
    // redact is returned as it is.
    let copy = null;
    for (const key of Object.keys(record)) {
        const entry = record[key];
        const normalized = normalizeKey(key);
        const kind = secretKindForNormalized(normalized);
        let next;
        if (kind) {
            next = redactSecretValue(kind, entry);
        }
        else if (isAxiosConfig && key === "data") {
            next = redactAxiosBody(rawAxiosData !== undefined ? rawAxiosData : entry, record.headers, depth + 1);
        }
        else if (isAxiosErr && key === "config") {
            next = redactAxiosConfig(entry, depth + 1, rawAxiosData);
        }
        else if (isAxiosErr && key === "response" && entry !== null && typeof entry === "object") {
            next = redactAxiosResponse(entry, depth + 1);
        }
        else if (typeof entry === "string" && isUrlKey(normalized)) {
            next = redactURLString(entry);
        }
        else {
            next = walk(entry, depth + 1);
        }
        if (next !== entry) {
            copy = copy || { ...record };
            copy[key] = next;
        }
    }
    return copy || record;
}
function walk(value, depth) {
    if (value === null || typeof value !== "object" || depth > exports.MAX_REDACT_DEPTH) {
        return value;
    }
    // Check isAxiosError and capture raw config.data before calling toJSON():
    // AxiosError.prototype.toJSON() drops isAxiosError and converts typed arrays/streams
    // in config.data to plain objects, and formatters.log runs before serializers.err.
    const isAxiosErr = isAxiosErrorObject(value);
    const rawAxiosConfig = isAxiosErr ? value.config : undefined;
    const rawAxiosData = rawAxiosConfig !== null &&
        typeof rawAxiosConfig === "object" &&
        Object.prototype.hasOwnProperty.call(rawAxiosConfig, "data")
        ? rawAxiosConfig.data
        : undefined;
    // Mongoose documents, axios errors and the like serialize through toJSON, so redact
    // what will actually be written. Other class instances (raw req/res, Error) are left
    // to their serializers.
    let source = value;
    if (!Array.isArray(value) && !isPlainObject(value)) {
        if (!hasToJSON(value) || value instanceof Date) {
            return value;
        }
        source = value.toJSON();
        if (source === null || typeof source !== "object") {
            return source;
        }
        if (!Array.isArray(source) && !isPlainObject(source)) {
            return source;
        }
    }
    if (Array.isArray(source)) {
        let copy = null;
        source.forEach((entry, index) => {
            const next = walk(entry, depth + 1);
            if (next !== entry) {
                copy = copy || source.slice();
                copy[index] = next;
            }
        });
        return copy || source;
    }
    return walkRecord(source, depth, isAxiosErr, false, rawAxiosData);
}
// Redacts every secret-named key in a log object, bindings or serialized value.
function redactSecrets(value) {
    return walk(value, 0);
}
//# sourceMappingURL=redaction.js.map