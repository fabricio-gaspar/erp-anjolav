import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const caddy = process.argv[2] || "caddy";
const host = "dev.anjolav.wfdigital.com.br";
const origin = `https://${host}`;
const frontendRoot = path.resolve(process.argv[3] || "dist");
const index = await readFile(path.join(frontendRoot, "index.html"), "utf8");
const asset = index.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
assert.ok(asset, "Esperado um build DEV do Vite");
const assetContents = await readFile(path.join(frontendRoot, asset), "utf8");
const siteFile = await readFile(new URL("./dev-core.site.caddy", import.meta.url), "utf8");
const attachmentFile = await readFile(new URL("./dev-anexos.snippet.caddy", import.meta.url), "utf8");
const apiCode = await readFile(new URL("../../services/core-api/src/http.mjs", import.meta.url), "utf8");
const directory = await mkdtemp(path.join(tmpdir(), "caddy-dev-"));
const upstreamSocket = path.join(directory, "api.sock");
const cert = path.join(directory, "cert.pem");
const key = path.join(directory, "key.pem");
const config = path.join(directory, "Caddyfile");
const ingress = net.createServer();

const upstream = http.createServer((req, res) => {
  req.resume();
  res.writeHead(200, { "Cache-Control": "no-store, private" });
  res.end(JSON.stringify({ method: req.method, path: req.url, headers: req.headers }));
});

try {
  await once(upstream.listen(upstreamSocket), "listening");
  await once(ingress.listen(0, "127.0.0.1"), "listening");
  const { port } = ingress.address();
  await new Promise(resolve => ingress.close(resolve));

  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", `/CN=${host}`, "-addext", `subjectAltName=DNS:${host}`, "-keyout", key, "-out", cert],
  { stdio: "ignore" });
  const ca = await readFile(cert);
  await writeFile(path.join(directory, "dev-anexos.snippet.caddy"),
    attachmentFile.replaceAll("/run/anjolav-dev-api/api.sock", upstreamSocket));
  const globals = "{\n\tadmin off\n\tauto_https off\n}\n";
  const tlsBlock = `${origin}:${port} {\n\tbind 127.0.0.1\n\ttls "${cert}" "${key}"`;
  const isolatedSite = siteFile.replaceAll("/run/anjolav-dev-api/api.sock", upstreamSocket)
    .replace(`${origin} {`, tlsBlock);
  await writeFile(config, globals + isolatedSite);

  const spoofedHeaders = {
    "X-Forwarded-For": "192.0.2.1", "Forwarded": "for=192.0.2.1", "X-Real-IP": "192.0.2.1",
    "Cf-Connecting-Ip": "192.0.2.1", "X-Envoy-External-Address": "192.0.2.1",
    "X-Anjolav-Dev-Proxy": "synthetic-client",
  };
  const request = (method, url, headers = {}) => new Promise((resolve, reject) => {
    const req = https.request({
      hostname: "127.0.0.1", servername: host, port, path: url, method, ca, agent: false,
      headers: { Host: host, ...headers },
    }, async res => {
      try {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() });
      } catch (error) { reject(error); }
    });
    req.on("error", reject);
    req.setTimeout(2500, () => req.destroy(new Error("Timeout HTTPS local")));
    req.end();
  });

  async function withCaddy(peers, test) {
    const env = { ...process.env, ANJOLAV_DEV_FRONTEND_ROOT: frontendRoot,
      XDG_CONFIG_HOME: directory, XDG_DATA_HOME: directory };
    delete env.ANJOLAV_DEV_ALLOWED_PEERS;
    if (peers) env.ANJOLAV_DEV_ALLOWED_PEERS = peers;
    const proxy = spawn(caddy, ["run", "--config", config, "--adapter", "caddyfile"], { env });
    const exited = once(proxy, "exit");
    let log = "";
    proxy.stderr.on("data", chunk => { log += chunk; });
    proxy.stdout.resume();
    try {
      for (let attempt = 0; ; attempt++) {
        try { await request("GET", "/"); break; }
        catch (error) {
          if (proxy.exitCode !== null || error.code !== "ECONNREFUSED" || attempt === 39) throw error;
          await delay(50);
        }
      }
      await test();
    } catch (error) {
      if (log) console.error(log.trim());
      throw error;
    } finally {
      proxy.kill("SIGTERM");
      const timer = setTimeout(() => proxy.kill("SIGKILL"), 4000);
      try { await exited; } finally { clearTimeout(timer); }
    }
  }

  const html = { Accept: "text/html,application/xhtml+xml" };
  const attachmentHeaders = { ...spoofedHeaders, Origin: origin, Authorization: "Bearer synthetic" };
  const protectedRoutes = [["GET", "/"], ["GET", asset], ["GET", "/v1/auth/context"], ["POST", "/v1/files/read"]];
  async function checkClosed() {
    for (const [method, url] of protectedRoutes) {
      const result = await request(method, url, { ...html, ...attachmentHeaders });
      assert.equal(result.status, 403, `${method} ${url}`);
      assert.equal(result.headers["cache-control"], "no-store");
    }
  }
  for (const peers of [undefined, "192.0.2.1/32 2001:db8::1/128"]) {
    await withCaddy(peers, async () => {
      await checkClosed();
      console.log(`403 em 4 recursos com ${peers ? "origem fora da allowlist" : "allowlist ausente"}`);
    });
  }

  await withCaddy("127.0.0.1/32", async () => {
    for (const url of ["/", "/pdv/domestico/rol", "/dev/anexos"]) {
      const result = await request("GET", url, html);
      assert.equal(result.status, 200, url);
      assert.equal(result.body, index);
      assert.equal(result.headers["cache-control"], "no-store");
    }
    assert.equal((await request("GET", asset)).body, assetContents);
    assert.equal((await request("HEAD", "/")).status, 200);
    assert.equal((await request("GET", "/dev/anexos")).status, 404);
    const disabled = new Set(["/v1/auth/activate", "/v1/auth/admin-activation/consume", "/v1/admin/activation-links",
      "/v1/auth/password/reset/request", "/v1/auth/password/reset", "/v1/industrial-billing/issue", "/v1/industrial-billing/receive",
      "/v1/catalog/products/save", "/v1/catalog/products/status", "/v1/pdv/storage-positions", "/v1/pdv/storage-occupancy", "/v1/pdv/capacity"]);
    const supplierOnly = process.env.ANJOLAV_CADDY_SUPPLIER_ONLY === "1";
    if (supplierOnly) assert.ok(apiCode.includes('"POST /v1/suppliers/search"'));
    const routes = supplierOnly ? new Set(["POST /v1/suppliers/search"]) : new Set(Array.from(apiCode.matchAll(/"(GET|POST) (\/v1\/[a-z/-]*[a-z])"/g), match => match[0].slice(1, -1)));
    if (!supplierOnly) { routes.add(`GET /v1/public-assets/${"0".repeat(64)}`); assert.ok(routes.size > 40); }
    for (const route of routes) {
      const [method, url] = route.split(" ");
      const result = await request(method, url, attachmentHeaders);
      assert.equal(result.status, disabled.has(url) ? 404 : 200, route);
      if (disabled.has(url)) continue;
      const received = JSON.parse(result.body);
      assert.equal(received.path, url);
      assert.equal(received.method, method);
      assert.equal(received.headers.host, host);
      assert.equal(received.headers.origin, origin);
      assert.equal(received.headers.authorization, "Bearer synthetic");
      assert.equal(received.headers["x-anjolav-dev-proxy"], "caddy-uds-v1");
      assert.equal(received.headers["x-forwarded-for"], "127.0.0.1");
      for (const key of ["forwarded", "x-real-ip", "cf-connecting-ip", "x-envoy-external-address"]) {
        assert.equal(received.headers[key], undefined, `${route} ${key}`);
      }
      assert.equal(result.headers["cache-control"], "no-store, private");
    }
    const blocked = [["GET", "/v1"], ["GET", "/v1/admin/unlisted"], ["POST", "/v1/production/unlisted"],
      ["GET", "/v1/customers/save"], ["POST", "/v1/auth/context"], ["OPTIONS", "/v1/auth/login"],
      ["GET", "/v1/public-assets/not-a-hash"],
      ["GET", "/api/unlisted"], ["GET", "/healthz"], ["GET", "/readyz"], ["GET", "/.vite/manifest.json"],
      ["GET", "/dev/core-api.html"], ["GET", "/assets/missing.js"], ["POST", "/dev/anexos"]];
    for (const [method, url] of blocked) {
      assert.equal((await request(method, url, html)).status, 404, `${method} ${url}`);
    }
    const disabledCount = [...routes].filter(route => disabled.has(route.split(" ")[1])).length;
    console.log(`HTTPS local, build e SPA OK. ${routes.size - disabledCount} rotas chegaram ao socket, ${disabledCount + blocked.length} retornaram 404 no Caddy.`);
  });

  await writeFile(config, `${globals}${tlsBlock}\n\tlog_skip\n\theader Cache-Control "no-store"\n\trespond 403\n}\n`);
  await withCaddy("127.0.0.1/32", checkClosed);
  console.log("Rollback fechado: 403 em 4 recursos inclusive para o IP da VPN.");
} finally {
  upstream.close();
  ingress.close();
  await rm(directory, { recursive: true, force: true });
}
