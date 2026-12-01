import { randomUUID } from "node:crypto";
import { checkDatabaseReadiness } from "./database.mjs";
import http from "node:http";
import net from "node:net";
import { ApiError } from "./auth-service.mjs";

function json(response, status, body, headers = {}) {
  if (response.writableEnded) return;
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    ...headers,
  });
  response.end(payload);
}

function cookieValue(request, name) {
  const prefix = `${name}=`;
  for (const item of String(request.headers.cookie || "").split(";")) {
    const value = item.trim();
    if (value.startsWith(prefix)) return decodeURIComponent(value.slice(prefix.length));
  }
  return null;
}

function refreshCookie(value, config, maxAge = 30 * 24 * 60 * 60) {
  const parts = [
    `anjolav_refresh=${encodeURIComponent(value || "")}`,
    "Path=/v1/auth",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${Math.max(0, maxAge)}`,
  ];
  if (config.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

function requestMeta(request, config) {
  let ip = request.socket.remoteAddress || null;
  if (config.trustProxy) {
    const forwarded = String(request.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (net.isIP(forwarded)) ip = forwarded;
  }
  if (ip?.startsWith("::ffff:")) ip = ip.slice(7);
  return {
    ip: ip && net.isIP(ip) ? ip : null,
    userAgent: typeof request.headers["user-agent"] === "string" ? request.headers["user-agent"] : null,
  };
}

async function body(request, limit) {
  const contentType = String(request.headers["content-type"] || "").toLowerCase();
  if (!contentType.includes("application/json")) throw new ApiError(415, "json_required", "Envie dados no formato JSON.");
  const chunks = [];
  let received = 0;
  for await (const chunk of request) {
    received += chunk.length;
    if (received > limit) throw new ApiError(413, "payload_too_large", "A requisição excede o limite permitido.");
    chunks.push(chunk);
  }
  if (received === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    return parsed;
  } catch {
    throw new ApiError(400, "invalid_json", "JSON inválido.");
  }
}

function bearer(request) {
  const value = String(request.headers.authorization || "");
  const match = value.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new ApiError(401, "authentication_required", "Entre novamente para continuar.");
  return match[1];
}

function sessionResponse(response, status, session, config) {
  const { refreshToken, ...data } = session;
  json(response, status, { data }, { "set-cookie": refreshCookie(refreshToken, config) });
}

function authenticationResponse(response, status, result, config, { clearRefresh = false } = {}) {
  if (result && typeof result.refreshToken === "string") {
    sessionResponse(response, status, result, config);
    return;
  }
  const headers = clearRefresh ? { "set-cookie": refreshCookie(null, config, 0) } : {};
  json(response, status, { data: result }, headers);
}

function originAllowed(request, response, config) {
  const origin = request.headers.origin;
  if (!origin) return true;
  if (!config.corsOrigins.has(origin)) {
    json(response, 403, { error: { code: "origin_not_allowed", message: "Origem não autorizada." } });
    return false;
  }
  response.setHeader("access-control-allow-origin", origin);
  response.setHeader("access-control-allow-credentials", "true");
  response.setHeader("vary", "Origin");
  return true;
}

function createRateLimiter({ max, windowMs }) {
  const attempts = new Map();
  return (key, now = Date.now()) => {
    if (attempts.size > 10_000) {
      for (const [candidate, entry] of attempts) {
        if (entry.resetAt <= now) attempts.delete(candidate);
      }
    }
    const previous = attempts.get(key);
    const entry = !previous || previous.resetAt <= now ? { count: 0, resetAt: now + windowMs } : previous;
    entry.count += 1;
    attempts.set(key, entry);
    return entry.count <= max ? null : Math.max(1, Math.ceil((entry.resetAt - now) / 1_000));
  };
}

function routeKey(request, url) {
  return `${request.method || "GET"} ${url.pathname}`;
}

// Default local mode rejects proxy headers. The separate DEV mode requires
// a protected Unix-socket listener and the exact approved origin.
function localFileRequest(request, config) {
  if (config.appEnvironment === "production" || config.trustProxy || request.socket.encrypted) return false;
  if (config.privateFilesHttpsProxyEnabled) {
    // Only a filesystem-protected Unix socket can reach this listener. Forwarded
    // headers and this static marker are not authentication or proof of TLS.
    return config.appEnvironment === "development" && request.socket.remoteAddress === undefined &&
      request.headers.host === "dev.anjolav.wfdigital.com.br" &&
      request.headers.origin === "https://dev.anjolav.wfdigital.com.br" &&
      request.headers["x-anjolav-dev-proxy"] === "caddy-uds-v1";
  }
  const remote = (request.socket.remoteAddress || "").replace(/^::ffff:/, "");
  if (!["127.0.0.1", "::1"].includes(remote)) return false;
  if (Object.keys(request.headers).some((key) => key === "forwarded" || key === "via" || key === "x-real-ip" || key.startsWith("x-forwarded-") || key.startsWith("cf-") || key.startsWith("x-envoy-"))) return false;
  try {
    const allowed = ["localhost", "127.0.0.1", "[::1]"];
    const host = new URL(`http://${request.headers.host || ""}`);
    if (host.username || host.password || host.pathname !== "/" || host.search || host.hash || !allowed.includes(host.hostname)) return false;
    if (request.headers.origin) {
      const origin = new URL(String(request.headers.origin));
      if (origin.protocol !== "http:" || !allowed.includes(origin.hostname)) return false;
    }
    return true;
  } catch { return false; }
}

export function createApiServer({ auth, adminFinanceSettings = null, customers, customerDetails = null, customerWrites = null, pdv = null, production = null, catalog = null, catalogWrites = null, agenda = null, agendaWrites = null, files = null, stock = null, industrialBilling = null, suppliers = null, devAttachments = null, employees = null, publicAssets = null, config, pool, logger = console }) {
  const loginRate = createRateLimiter({ max: 8, windowMs: 15 * 60 * 1_000 });
  const mfaRate = createRateLimiter({ max: 8, windowMs: 15 * 60 * 1_000 });
  const adminActivationRate = createRateLimiter({ max: 12, windowMs: 15 * 60 * 1_000 });
  let activeFileReads = 0;
  let activeFileUploads = 0;
  let activePublicAssetReads = 0;

  return http.createServer(async (request, response) => {
    const requestId = randomUUID();
    const url = new URL(request.url || "/", "http://core-api.local");
    const startedAt = Date.now();
    response.setHeader("x-request-id", requestId);
    request.setTimeout(config.requestTimeoutMs, () => {
      json(response, 408, { error: { code: "request_timeout", message: "A requisição demorou demais." } });
      request.destroy();
    });

    try {
      if (!originAllowed(request, response, config)) return;
      if (request.method === "OPTIONS") {
        response.writeHead(204, {
          "access-control-allow-headers": "Authorization, Content-Type, X-Request-Id",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-max-age": "600",
        });
        response.end();
        return;
      }

      const key = routeKey(request, url);
      const meta = requestMeta(request, config);
      if (key === "GET /healthz") {
        json(response, 200, { status: "ok" });
      } else if (key === "GET /readyz") {
        await checkDatabaseReadiness(pool, config);
        json(response, 200, { status: "ready" });
      } else if (key === "POST /v1/auth/login") {
        const payload = await body(request, config.requestBodyLimitBytes);
        const retryAfter = loginRate(`${meta.ip || "unknown"}:${String(payload.login || "").toLowerCase().slice(0, 254)}`);
        if (retryAfter) throw new ApiError(429, "too_many_attempts", `Tente novamente em ${retryAfter} segundos.`);
        authenticationResponse(response, 200, await auth.login({ ...payload, request: meta }), config, { clearRefresh: true });
      } else if (key === "POST /v1/auth/refresh") {
        sessionResponse(response, 200, await auth.refresh({ refreshToken: cookieValue(request, "anjolav_refresh"), request: meta }), config);
      } else if (key === "POST /v1/auth/logout") {
        await auth.logout({ accessToken: bearer(request), refreshToken: cookieValue(request, "anjolav_refresh"), request: meta });
        json(response, 200, { data: { ok: true } }, { "set-cookie": refreshCookie(null, config, 0) });
      } else if (key === "POST /v1/auth/logout-all") {
        await auth.logout({ accessToken: bearer(request), request: meta, all: true });
        json(response, 200, { data: { ok: true } }, { "set-cookie": refreshCookie(null, config, 0) });
      } else if (key === "GET /v1/auth/context") {
        json(response, 200, { data: await auth.context(bearer(request)) });
      } else if (key === "POST /v1/agenda/events/list") {
        const accessToken = bearer(request);
        if (!agenda) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (Object.hasOwn(payload, "accessToken")) throw new ApiError(400, "invalid_request", "Parâmetros inválidos.");
        json(response, 200, { data: await agenda.list({ ...payload, accessToken }) });
      } else if (key === "POST /v1/agenda/appointments/list") {
        const accessToken = bearer(request);
        if (!agenda) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (Object.hasOwn(payload, "accessToken")) throw new ApiError(400, "invalid_request", "Parâmetros inválidos.");
        json(response, 200, { data: await agenda.appointments({ ...payload, accessToken }) });
      } else if (key === "POST /v1/agenda/appointments/change") {
        const accessToken = bearer(request);
        if (!agendaWrites) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (Object.hasOwn(payload, "accessToken")) throw new ApiError(400, "invalid_request", "Parâmetros inválidos.");
        json(response, 200, { data: await agendaWrites.change({ ...payload, accessToken }) });
      } else if (key === "POST /v1/admin/finance-settings") {
        const accessToken = bearer(request);
        if (!adminFinanceSettings) throw new ApiError(503, "settings_unavailable", "Configurações financeiras indisponíveis.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (Object.hasOwn(payload, "accessToken")) throw new ApiError(400, "invalid_request", "Parâmetros inválidos.");
        json(response, 200, { data: await adminFinanceSettings.manage({ ...payload, accessToken }) });

      } else if (key === "POST /v1/employees/manage") {
        const accessToken = bearer(request);
        if (!employees) throw new ApiError(503, "employee_service_unavailable", "Gestão de funcionários indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (Object.hasOwn(payload, "accessToken")) throw new ApiError(400, "invalid_request", "Parâmetros inválidos.");
        json(response, 200, { data: await employees.manage({ ...payload, accessToken }) });
      } else if (key === "POST /v1/admin/activation-links") {
        if (!config.adminActivationEnabled) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const accessToken = bearer(request);
        if (adminActivationRate(`issue:${meta.ip || "unknown"}`)) throw new ApiError(429, "too_many_attempts", "Tente novamente mais tarde.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (Object.keys(payload).length !== 2 || !Object.hasOwn(payload,"tenantId") || !Object.hasOwn(payload,"targetUserId")) {
          throw new ApiError(400, "invalid_request", "Parâmetros inválidos.");
        }
        json(response, 201, { data: await auth.issueAdminActivation({ accessToken, tenantId: payload.tenantId, targetUserId: payload.targetUserId }) });
      } else if (key === "POST /v1/auth/admin-activation/consume") {
        if (!config.adminActivationEnabled) throw new ApiError(404, "not_found", "Rota não encontrada.");
        if (adminActivationRate(`consume:${meta.ip || "unknown"}`)) throw new ApiError(429, "too_many_attempts", "Tente novamente mais tarde.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (Object.keys(payload).length !== 2 || !Object.hasOwn(payload,"token") || !Object.hasOwn(payload,"password")) {
          throw new ApiError(400, "invalid_request", "Parâmetros inválidos.");
        }
        authenticationResponse(response, 200, await auth.consumeAdminActivation({ token: payload.token, password: payload.password, request: meta }), config, { clearRefresh: true });
      } else if (key === "POST /v1/customers/search") {
        const accessToken = bearer(request);
        const payload = await body(request, config.requestBodyLimitBytes);
        const allowed = new Set(["tenantId", "area", "term"]);
        if (Object.keys(payload).some((name) => !allowed.has(name))) {
          throw new ApiError(400, "invalid_request", "Parâmetros de pesquisa inválidos.");
        }
        const result = await customers.search({
          accessToken,
          tenantId: payload.tenantId,
          area: payload.area,
          term: payload.term,
        });
        json(response, 200, { data: result });
      } else if (["POST /v1/customers/directory/search", "POST /v1/customers/get", "POST /v1/customers/addresses"].includes(key)) {
        const accessToken = bearer(request);
        if (!customerDetails) throw new ApiError(503, "customer_details_unavailable", "Consulta de cliente indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        const isDirectory = key === "POST /v1/customers/directory/search";
        const allowed = isDirectory ? ["tenantId", "area", "term"] : ["tenantId", "area", "customerId"];
        if (Object.keys(payload).some((name) => !allowed.includes(name))) {
          throw new ApiError(400, "invalid_request", "Referência do cliente inválida.");
        }
        const handler = isDirectory ? customerDetails.directory : key === "POST /v1/customers/get" ? customerDetails.get : customerDetails.addresses;
        json(response, 200, { data: await handler({ ...payload, accessToken }) });
      } else if (["POST /v1/customers/save", "POST /v1/customers/address/save", "POST /v1/customers/edit/get", "POST /v1/customers/edit/addresses", "POST /v1/customers/edit/review"].includes(key)) {
        const accessToken = bearer(request);
        if (!customerWrites) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const payload = await body(request, config.requestBodyLimitBytes);
        const handlers = { "POST /v1/customers/save": customerWrites.saveCustomer,
          "POST /v1/customers/address/save": customerWrites.saveAddress, "POST /v1/customers/edit/get": customerWrites.getCustomer,
          "POST /v1/customers/edit/addresses": customerWrites.getAddresses, "POST /v1/customers/edit/review": customerWrites.review };
        json(response, 200, { data: await handlers[key]({ ...payload, accessToken }) });
      } else if (["POST /v1/pdv/offline/ready", "POST /v1/pdv/offline/orders/create", "POST /v1/pdv/cash-registers/open", "POST /v1/pdv/orders/search", "POST /v1/pdv/orders/items", "POST /v1/pdv/orders/create",
        "POST /v1/pdv/orders/receive", "POST /v1/pdv/domestic/orders/receive", "POST /v1/pdv/orders/close", "POST /v1/pdv/orders/position", "POST /v1/pdv/storage-positions", "POST /v1/pdv/storage-occupancy",
        "POST /v1/pdv/payments/list", "POST /v1/pdv/customers/credit-summary", "POST /v1/pdv/capacity"].includes(key)) {
        const accessToken = bearer(request);
        if (!pdv) throw new ApiError(503, "pdv_unavailable", "PDV indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (key === "POST /v1/pdv/capacity" && Object.hasOwn(payload, "accessToken")) throw new ApiError(400, "invalid_request", "Parâmetros inválidos.");
        const handlers = {
          "POST /v1/pdv/offline/ready": pdv.offlineReady,
          "POST /v1/pdv/offline/orders/create": pdv.offlineCreate,
          "POST /v1/pdv/cash-registers/open": pdv.openCashRegisters,
          "POST /v1/pdv/orders/search": pdv.search,
          "POST /v1/pdv/orders/items": pdv.items,
          "POST /v1/pdv/orders/create": pdv.create,
          "POST /v1/pdv/orders/receive": pdv.receive,
          "POST /v1/pdv/domestic/orders/receive": pdv.receiveDomestic,
          "POST /v1/pdv/orders/close": pdv.close,
          "POST /v1/pdv/orders/position": pdv.position,
          "POST /v1/pdv/storage-positions": pdv.storagePositions,
          "POST /v1/pdv/storage-occupancy": pdv.storageOccupancy,
          "POST /v1/pdv/capacity": pdv.capacity,
          "POST /v1/pdv/payments/list": pdv.listPayments,
          "POST /v1/pdv/customers/credit-summary": pdv.customerCreditSummary,
        };
        json(response, 200, { data: await handlers[key]({ ...payload, accessToken }) });
      } else if (["POST /v1/industrial-billing/clients", "POST /v1/industrial-billing/rolls", "POST /v1/industrial-billing/invoices",
        "POST /v1/industrial-billing/issue", "POST /v1/industrial-billing/receive"].includes(key)) {
        const accessToken = bearer(request);
        if (!industrialBilling) throw new ApiError(503, "industrial_billing_unavailable", "Faturamento industrial indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        const handlers = {
          "POST /v1/industrial-billing/clients": industrialBilling.clients,
          "POST /v1/industrial-billing/rolls": industrialBilling.rolls,
          "POST /v1/industrial-billing/invoices": industrialBilling.invoices,
          "POST /v1/industrial-billing/issue": industrialBilling.issue,
          "POST /v1/industrial-billing/receive": industrialBilling.settle,
        };
        json(response, 200, { data: await handlers[key]({ ...payload, accessToken }) });
      } else if (["POST /v1/production/orders", "POST /v1/production/items", "POST /v1/production/batches", "POST /v1/production/stages", "POST /v1/production/advance", "POST /v1/production/position"].includes(key)) {
        const accessToken = bearer(request);
        if (!production) throw new ApiError(503, "production_unavailable", "Produção indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        const handlers = { "POST /v1/production/orders": production.orders, "POST /v1/production/items": production.items, "POST /v1/production/batches": production.batches,
          "POST /v1/production/stages": production.stages, "POST /v1/production/advance": production.advance,
          "POST /v1/production/position": production.position };
        json(response, 200, { data: await handlers[key]({ ...payload, accessToken }) });
      } else if (key === "POST /v1/suppliers/search") {
        if (!suppliers) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const accessToken = bearer(request);
        const payload = await body(request, Math.min(config.requestBodyLimitBytes, 4096));
        if (Object.keys(payload).some(name => !["tenantId", "area", "term", "page"].includes(name))) throw new ApiError(400, "invalid_request", "Parâmetros de fornecedores inválidos.");
        json(response, 200, { data: await suppliers.search({ ...payload, accessToken }) });
      } else if (["POST /v1/stock/search", "POST /v1/stock/history", "POST /v1/stock/movements"].includes(key)) {
        const accessToken = bearer(request);
        if (!stock) throw new ApiError(503, "stock_unavailable", "Estoque indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        const writing = key === "POST /v1/stock/movements";
        const allowed = new Set(writing ? ["tenantId", "area", "productId", "locationId", "type", "quantity", "reason", "idempotencyKey"] : ["tenantId", "area", "term", "page", "pageSize"]);
        if (Object.keys(payload).some((name) => !allowed.has(name))) throw new ApiError(400, "invalid_request", "Parâmetros de estoque inválidos.");
        const handler = writing ? stock.move : key === "POST /v1/stock/history" ? stock.history : stock.list;
        json(response, 200, { data: await handler({ ...payload, accessToken }) });
      } else if (["POST /v1/catalog/products/save", "POST /v1/catalog/products/status"].includes(key)) {
        const accessToken = bearer(request);
        if (!catalogWrites) throw new ApiError(503, "catalog_write_unavailable", "Escrita de catálogo indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        const allowed = new Set(key === "POST /v1/catalog/products/save" ? ["tenantId", "area", "productId", "product"] : ["tenantId", "area", "productId", "status"]);
        if (Object.keys(payload).some(name => !allowed.has(name))) throw new ApiError(400, "invalid_request", "Parâmetros de catálogo inválidos.");
        const result = key === "POST /v1/catalog/products/save" ? await catalogWrites.save({ ...payload, accessToken }) : await catalogWrites.status({ ...payload, accessToken });
        json(response, 200, { data: result });
      } else if (["POST /v1/catalog/products/search", "POST /v1/catalog/services/search", "POST /v1/catalog/products/get"].includes(key)) {
        const accessToken = bearer(request);
        if (!catalog) throw new ApiError(503, "catalog_unavailable", "Catálogo indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        const detail = key === "POST /v1/catalog/products/get";
        const services = key === "POST /v1/catalog/services/search";
        const allowed = new Set(detail ? ["tenantId", "area", "productId"] :
          services ? ["tenantId", "area", "term", "page", "pageSize", "category", "businessUnit", "letter"] :
            ["tenantId", "area", "term", "page", "pageSize", "status", "category", "businessUnit", "letter"]);
        if (Object.keys(payload).some((name) => !allowed.has(name))) {
          throw new ApiError(400, "invalid_request", "Parâmetros de catálogo inválidos.");
        }
        const input = { ...payload, accessToken };
        const result = detail ? await catalog.getProduct(input) : services ? await catalog.listServices(input) : await catalog.listProducts(input);
        json(response, 200, { data: result });
      } else if (request.method === "GET" && /^\/v1\/public-assets\/[0-9a-f]{64}$/.test(url.pathname)) {
        if (!publicAssets) throw new ApiError(404, "not_found", "Rota não encontrada.");
        if (url.search || activePublicAssetReads >= 8) throw new ApiError(404, "not_found", "Imagem indisponível.");
        activePublicAssetReads++;
        let released = false;
        const release = () => { if (!released) { released = true; activePublicAssetReads--; } };
        response.once("finish", release); response.once("close", release);
        try {
          const { bytes, mime } = await publicAssets.read(url.pathname.slice("/v1/public-assets/".length));
          if (!response.writableEnded && !response.destroyed) {
            response.writeHead(200, { "cache-control": "no-store", "content-type": mime, "content-length": bytes.length,
              "content-security-policy": "sandbox; default-src 'none'", "x-content-type-options": "nosniff",
              "cross-origin-resource-policy": "same-origin", "referrer-policy": "no-referrer" });
            response.end(bytes);
          } else release();
        } catch (error) { release(); throw error; }
      } else if (key === "POST /v1/public-assets/company-logo") {
        const accessToken = bearer(request);
        if (!publicAssets) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (Object.keys(payload).length) throw new ApiError(400, "invalid_request", "Parâmetros inválidos.");
        json(response, 200, { data: await publicAssets.companyLogo(accessToken) });
      } else if (["POST /v1/dev-order-attachments/list", "POST /v1/dev-order-attachments/read", "POST /v1/dev-order-attachments/pending", "POST /v1/dev-order-attachments/reserve", "POST /v1/dev-order-attachments/resolve", "POST /v1/dev-order-attachments/upload"].includes(key)) {
        if (!localFileRequest(request, config)) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const accessToken = bearer(request);
        if (!devAttachments) throw new ApiError(503, "files_unavailable", "Anexos indisponíveis.");
        const isUpload = key.endsWith("/upload");
        if (activeFileReads >= 4 || (isUpload && activeFileUploads >= 1)) throw new ApiError(429, "too_many_file_reads", "Tente novamente mais tarde.");
        activeFileReads++;
        if (isUpload) activeFileUploads++;
        try {
          // Authenticate before accepting a large upload, then reauthenticate
          // in the transaction that actually performs the operation.
          await auth.authenticate(accessToken, async () => true, { readOnly: true });
          const payload = await body(request, isUpload ? 11_200_000 : config.requestBodyLimitBytes);
          const args = { ...payload, accessToken };
          if (key.endsWith("/list")) json(response, 200, { data: await devAttachments.list(args) });
          else if (key.endsWith("/pending")) json(response, 200, { data: await devAttachments.pending(args) });
          else if (key.endsWith("/reserve")) json(response, 200, { data: await devAttachments.reserve(args) });
          else if (key.endsWith("/resolve")) json(response, 200, { data: await devAttachments.resolve(args) });
          else if (key.endsWith("/upload")) json(response, 200, { data: await devAttachments.upload(args) });
          else {
            const data = await devAttachments.read(args);
            if (!response.writableEnded && !response.destroyed) {
              response.writeHead(200, { "cache-control": "no-store, private", "content-type": "application/octet-stream",
                "content-disposition": "attachment", "content-length": data.length,
                "content-security-policy": "sandbox; default-src 'none'", "cross-origin-resource-policy": "same-origin",
                "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "x-frame-options": "DENY" });
              response.end(data);
            }
          }
        } finally { activeFileReads--; if (isUpload) activeFileUploads--; }
      } else if (key === "POST /v1/order-attachments/list") {
        if (!localFileRequest(request, config)) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const accessToken = bearer(request);
        if (!files) throw new ApiError(503, "files_unavailable", "Leitura de arquivos indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        if (Object.keys(payload).length !== 1 || typeof payload.orderId !== "string") throw new ApiError(400, "invalid_request", "Referência de pedido inválida.");
        if (activeFileReads >= 4) throw new ApiError(429, "too_many_file_reads", "Tente novamente mais tarde.");
        activeFileReads++;
        try {
          json(response, 200, { data: await files.listOrderAttachments({ accessToken, orderId: payload.orderId }) });
        } catch (error) {
          if (error?.code === "storage_access_denied" && error?.status === 403) throw new ApiError(403, "storage_access_denied", "Acesso ao arquivo negado.");
          throw error;
        } finally { activeFileReads--; }
      } else if (key === "POST /v1/files/read") {
        if (!localFileRequest(request, config)) throw new ApiError(404, "not_found", "Rota não encontrada.");
        const accessToken = bearer(request);
        if (!files) throw new ApiError(503, "files_unavailable", "Leitura de arquivos indisponível.");
        const payload = await body(request, config.requestBodyLimitBytes);
        const names = Object.keys(payload);
        if (names.length !== 2 || !Object.hasOwn(payload, "bucket") || !Object.hasOwn(payload, "path") ||
            typeof payload.bucket !== "string" || typeof payload.path !== "string") {
          throw new ApiError(400, "invalid_request", "Referência de arquivo inválida.");
        }
        // The HTTPS DEV proxy is scoped exclusively to order attachments.
        if (config.privateFilesHttpsProxyEnabled && payload.bucket !== "order-attachments") throw new ApiError(404, "not_found", "Rota não encontrada.");
        // Limit simultaneous file-service reads; slow responses still consume resources.
        if (activeFileReads >= 4) throw new ApiError(429, "too_many_file_reads", "Tente novamente mais tarde.");
        activeFileReads++;
        try {
          const data = await files.read({ accessToken, bucket: payload.bucket, path: payload.path });
          if (!Buffer.isBuffer(data) || data.length > 8 * 1024 * 1024) throw new Error("Invalid file response");
          if (!response.writableEnded && !response.destroyed) {
            response.writeHead(200, {
              "cache-control": "no-store, private",
              "content-type": "application/octet-stream",
              "content-disposition": "attachment",
              "content-length": data.length,
              "content-security-policy": "sandbox; default-src 'none'",
              "cross-origin-resource-policy": "same-origin",
              "referrer-policy": "no-referrer",
              "x-content-type-options": "nosniff",
              "x-frame-options": "DENY",
            });
            response.end(data);
          }
        } catch (error) {
          if (error?.code === "storage_access_denied" && error?.status === 403) {
            throw new ApiError(403, "storage_access_denied", "Acesso ao arquivo negado.");
          }
          throw error;
        } finally { activeFileReads--; }
      } else if (key === "POST /v1/auth/activate") {
        const payload = await body(request, config.requestBodyLimitBytes);
        authenticationResponse(response, 200, await auth.activate({ ...payload, request: meta }), config, { clearRefresh: true });
      } else if (key === "POST /v1/auth/password/reset/request") {
        const payload = await body(request, config.requestBodyLimitBytes);
        json(response, 202, { data: await auth.requestPasswordReset({ ...payload, request: meta }) });
      } else if (key === "POST /v1/auth/password/reset") {
        const payload = await body(request, config.requestBodyLimitBytes);
        authenticationResponse(response, 200, await auth.resetPassword({ ...payload, request: meta }), config, { clearRefresh: true });
      } else if (key === "POST /v1/auth/password/change") {
        const payload = await body(request, config.requestBodyLimitBytes);
        sessionResponse(response, 200, await auth.changePassword({ ...payload, accessToken: bearer(request), request: meta }), config);
      } else if (key === "POST /v1/auth/mfa/enroll") {
        const payload = await body(request, config.requestBodyLimitBytes);
        const accessToken = String(request.headers.authorization || "").startsWith("Bearer ") ? bearer(request) : null;
        json(response, 200, { data: await auth.startMfaEnrollment({ accessToken, challengeToken: payload.challengeToken, request: meta }) });
      } else if (key === "POST /v1/auth/mfa/verify") {
        const payload = await body(request, config.requestBodyLimitBytes);
        const retryAfter = mfaRate(`${meta.ip || "unknown"}:${String(payload.challengeToken || "").slice(0, 80)}`);
        if (retryAfter) throw new ApiError(429, "too_many_attempts", `Tente novamente em ${retryAfter} segundos.`);
        authenticationResponse(response, 200, await auth.verifyMfa({ ...payload, request: meta }), config, { clearRefresh: true });
      } else {
        throw new ApiError(404, "not_found", "Rota não encontrada.");
      }
    } catch (error) {
      const known = error instanceof ApiError;
      const status = known ? error.status : 503;
      const bodyError = known
        ? { code: error.code, message: error.message }
        : { code: "service_unavailable", message: "Serviço temporariamente indisponível." };
      if (!known) {
        const route = routeKey(request, url);
        // Filesystem/database errors may contain private object references.
        logger.error?.("api_request_error", (route === "POST /v1/files/read" || route === "POST /v1/order-attachments/list" || route.startsWith("POST /v1/pdv/") || route.startsWith("POST /v1/industrial-billing/") || route.startsWith("POST /v1/dev-order-attachments/") || route.startsWith("POST /v1/customers/") || route.startsWith("POST /v1/agenda/") || route.startsWith("POST /v1/admin/finance-settings") || route.startsWith("POST /v1/employees/") || route.includes("/v1/public-assets/") || route.startsWith("POST /v1/production/") || route.startsWith("POST /v1/stock/") || route.startsWith("POST /v1/suppliers/") || route === "POST /v1/admin/activation-links" || route === "POST /v1/auth/admin-activation/consume")
          ? { requestId, route, code: error?.code }
          : { requestId, route, code: error?.code, message: error?.message });
      }
      json(response, status, { error: bodyError });
    } finally {
      logger.info?.("api_request", { requestId, route: routeKey(request, url), status: response.statusCode, durationMs: Date.now() - startedAt });
    }
  });
}
