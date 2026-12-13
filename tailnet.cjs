// Only Tailscale Serve may supply the remote identity. Local processes already
// have access to Paseo itself. Never listen on a LAN or wildcard address.
"use strict";
const http = require("node:http");
const { execFileSync } = require("node:child_process");
const loop = "127.0.0.1";

function allowed(req, host, owner, ws) {
  const h = req.headers;
  if (!owner || h["tailscale-user-login"] !== owner || h.host !== host)
    return false;
  if (!/^\/(?![\/\\])/.test(req.url) || req.url.includes("\\")) return false;
  if (h.origin !== undefined && h.origin !== "http://" + host) return false;
  if (h["sec-fetch-site"] && !["none", "same-origin"].includes(h["sec-fetch-site"]))
    return false;
  if (ws) return req.method === "GET" && !!h.origin &&
    h.upgrade?.toLowerCase() === "websocket" && req.url.split("?")[0] === "/ws";
  return ["GET", "HEAD"].includes(req.method) || !!h.origin;
}

function gateway(port, host, owner) {
  const sockets = new Set();
  const server = http.createServer();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
  });
  function forward(req, res, head) {
    const ws = head !== undefined;
    function fail(code) {
      if (ws) res.end("HTTP/1.1 " + code + " Denied\r\nConnection: close\r\n\r\n");
      else if (!res.headersSent) res.writeHead(code).end();
      else res.destroy();
    }
    if (!allowed(req, host, owner, ws)) return fail(403);
    // Paseo constructs the web client's first connection from the Host header.
    // Preserve the validated private address, including its port.
    const headers = { ...req.headers, host };
    for (const key of Object.keys(headers)) {
      if (/^(tailscale-|x-forwarded-|forwarded$|proxy-|connection$|upgrade$)/i.test(key))
        delete headers[key];
    }
    if (ws) Object.assign(headers, { connection: "Upgrade", upgrade: "websocket" });
    const up = http.request({ host: loop, port, method: req.method,
      path: req.url, headers, agent: false });
    up.on("error", () => fail(502));
    res.on("close", () => up.destroy());
    up.on("response", (reply) => {
      if (ws) { reply.destroy(); return fail(502); }
      res.writeHead(reply.statusCode, { ...reply.headers,
        "x-frame-options": "DENY", "referrer-policy": "no-referrer" });
      reply.on("error", () => res.destroy());
      reply.pipe(res);
    });
    if (ws) {
      up.on("upgrade", (reply, socket, rest) => {
        if (res.destroyed) return socket.destroy();
        socket.on("error", () => res.destroy());
        res.on("close", () => socket.destroy());
        socket.on("close", () => res.destroy());
        res.write("HTTP/1.1 101 Switching Protocols\r\n");
        for (const [k, v] of Object.entries(reply.headers)) res.write(k + ": " + v + "\r\n");
        res.write("\r\n");
        if (head.length) socket.write(head);
        if (rest.length) res.write(rest);
        socket.pipe(res).pipe(socket);
      });
      up.end();
    } else req.pipe(up);
  }
  server.on("request", forward);
  server.on("upgrade", forward);
  return { server, close() {
    server.close();
    for (const s of sockets) s.destroy();
  } };
}

function target() {
  const ts = require("node:path").join(process.env.ProgramFiles, "Tailscale", "tailscale.exe");
  const status = (...args) => JSON.parse(execFileSync(ts, [...args, "status", "--json"],
    { windowsHide: true, timeout: 8000, encoding: "utf8", maxBuffer: 4194304 }));
  const s = status(), self = s.Self;
  const owner = s.User?.[self?.UserID]?.LoginName;
  const dns = self?.DNSName?.replace(/\.$/, "");
  if (!owner || !self.Online || !/^[a-z0-9.-]+\.ts\.net$/i.test(dns) || !s.CurrentTailnet?.MagicDNSEnabled)
    throw Error("需要 Tailscale 在线、个人账号和 MagicDNS。");
  const host = dns + ":17674";
  const cfg = status("serve");
  if (cfg.Web?.[host]?.Handlers?.["/"]?.Proxy !== "http://127.0.0.1:37674" ||
      !cfg.TCP?.["17674"]?.HTTP || cfg.AllowFunnel?.[host])
    throw Error("未找到匹配的 Tailscale Serve 私网 HTTP 规则，请看 README。");
  return { dns, host, owner };
}
async function start(port, { host, owner }) {
  const gate = gateway(port, host, owner);
  await new Promise((resolve, reject) => {
    gate.server.once("error", reject);
    gate.server.listen(37674, loop, resolve);
  });
  console.log("仅本账号的 Tailscale 设备可访问 http://" + host + "/");
  return gate;
}
module.exports = { allowed, gateway, start, target };
