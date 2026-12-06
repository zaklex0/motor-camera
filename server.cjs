const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const https = require("node:https");
const http = require("node:http");
const crypto = require("node:crypto");
const forge = require("node-forge");
const QRCode = require("qrcode");
const { WebSocketServer, WebSocket } = require("ws");

const { getNetworks, networkInfo } = require("./network.cjs");

async function startServer(options = {}) {
const root = options.root || __dirname;
const local = options.dataDir || path.join(root, ".local");
fs.mkdirSync(local, { recursive: true });
const addresses = Object.values(os.networkInterfaces()).flat()
  .filter(a => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."))
  .map(a => a.address);
addresses.sort((a, b) => Number(b.startsWith("192.168.")) - Number(a.startsWith("192.168.")));
const host = options.host || process.env.KADR_HOST || getNetworks()[0]?.address || "127.0.0.1";
const httpPort = options.httpPort || 8080;
const port = Number(options.httpsPort || process.env.KADR_PORT || 8443);
const token = crypto.randomBytes(18).toString("hex");
const pairUrl = `https://${host}:${port}/phone.html#${token}`;
const fingerprint = [...new Set(["127.0.0.1", ...addresses])].sort().join(",");
const configFile = path.join(local, "addresses.txt");
const certFile = path.join(local, "server.pem");
const keyFile = path.join(local, "server-key.pem");

function certificate(keys, commonName, extensions, issuer, issuerKey) {
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01" + crypto.randomBytes(15).toString("hex");
  cert.validity.notBefore = new Date(Date.now() - 86400000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86400000);
  cert.setSubject([{ name: "commonName", value: commonName }]);
  cert.setIssuer(issuer ? issuer.subject.attributes : cert.subject.attributes);
  cert.setExtensions(extensions);
  cert.sign(issuerKey || keys.privateKey, forge.md.sha256.create());
  return cert;
}

if (!fs.existsSync(certFile) || !fs.existsSync(configFile) || fs.readFileSync(configFile, "utf8") !== fingerprint) {
  const caPath = path.join(local, "ca.pem");
  const caKeyPath = path.join(local, "ca-key.pem");
  let ca, caKey;
  if (fs.existsSync(caPath) && fs.existsSync(caKeyPath)) {
    ca = forge.pki.certificateFromPem(fs.readFileSync(caPath, "utf8"));
    caKey = forge.pki.privateKeyFromPem(fs.readFileSync(caKeyPath, "utf8"));
  } else {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    caKey = keys.privateKey;
    ca = certificate(keys, "Motor Local Camera", [
      { name: "basicConstraints", cA: true },
      { name: "keyUsage", keyCertSign: true, cRLSign: true }
    ]);
    fs.writeFileSync(caPath, forge.pki.certificateToPem(ca));
    fs.writeFileSync(caKeyPath, forge.pki.privateKeyToPem(caKey));
  }
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = certificate(keys, "Motor Camera", [
    { name: "basicConstraints", cA: false },
    { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
    { name: "extKeyUsage", serverAuth: true },
    { name: "subjectAltName", altNames: fingerprint.split(",").map(ip => ({ type: 7, ip })) }
  ], ca, caKey);
  fs.writeFileSync(certFile, forge.pki.certificateToPem(cert));
  fs.writeFileSync(keyFile, forge.pki.privateKeyToPem(keys.privateKey));
  fs.writeFileSync(configFile, fingerprint);
}
const ca = forge.pki.certificateFromPem(fs.readFileSync(path.join(local, "ca.pem"), "utf8"));
const der = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(ca)).getBytes(), "binary");
fs.writeFileSync(path.join(local, "kadr-ca.cer"), der);
const uuid = crypto.randomUUID();
const profile = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>PayloadType</key><string>com.apple.security.root</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>local.kadr.certificate</string>
<key>PayloadUUID</key><string>${crypto.randomUUID()}</string>
<key>PayloadDisplayName</key><string>Motor Local Camera</string>
<key>PayloadContent</key><data>${der.toString("base64")}</data>
</dict></array>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>local.kadr.profile</string>
<key>PayloadUUID</key><string>${uuid}</string>
<key>PayloadDisplayName</key><string>Motor Local Camera</string>
<key>PayloadDescription</key><string>Trust the HTTPS camera page served by your Windows PC.</string>
</dict></plist>`;
const files = new Set(["effects-state.js", "effects-renderer.js", "effects-ui.js", "segment-worker.js", "vendor/vision/vision_bundle.mjs", "vendor/vision/wasm/vision_wasm_module_internal.js", "vendor/vision/wasm/vision_wasm_module_internal.wasm", "vendor/models/selfie_segmenter.tflite", "build/icon.png", "index.html", "studio.css", "studio.js", "phone.html", "phone.js", "link.js", "output.js", "setup.html", "guide.html"]);
const types = { ".mjs": "text/javascript", ".wasm": "application/wasm", ".tflite": "application/octet-stream", ".png": "image/png", ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript" };
let qr;
async function handler(req, res) {
  try {
    const requestHost = new URL("http://" + req.headers.host).hostname;
    if (!["127.0.0.1", "localhost", ...addresses].includes(requestHost)) { res.writeHead(403); return res.end(); }
    const url = new URL(req.url, "http://localhost");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss: http:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    if (url.pathname === "/setup") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Access-Control-Allow-Origin", `http://127.0.0.1:${httpPort}`);
      return res.end(fs.readFileSync(path.join(root, "setup.html")));
    }
    if (url.pathname === "/kadr.mobileconfig") {
      res.setHeader("Content-Type", "application/x-apple-aspen-config");
      return res.end(profile);
    }
    const remote = req.socket.remoteAddress;
    const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remote);
    if (url.pathname === "/api/config") {
      if (!loopback) { res.writeHead(403); return res.end(); }
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ token, pairUrl, httpPort, httpsPort: port, host, subnet: networkInfo(host).cidr, networks: getNetworks(), setupUrl: `http://${host}:${httpPort}/setup` }));
    }
    if (url.pathname === "/qr.png") {
      if (!loopback) { res.writeHead(403); return res.end(); }
      qr ||= await QRCode.toBuffer(pairUrl, { width: 256, margin: 2 });
      res.setHeader("Content-Type", "image/png");
      return res.end(qr);
    }
    if (url.pathname === "/setup-qr.png") {
      if (!loopback) { res.writeHead(403); return res.end(); }
      res.setHeader("Content-Type", "image/png");
      return res.end(await QRCode.toBuffer(`http://${host}:${httpPort}/setup`, { width: 256, margin: 2 }));
    }
    const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    if (!files.has(name)) { res.writeHead(404); return res.end("Not found"); }
    res.setHeader("Content-Type", types[path.extname(name)]);
    res.end(fs.readFileSync(path.join(root, name)));
  } catch (error) {
    res.writeHead(500);
    res.end("Server error");
    console.error(error.message);
  }
}
const tls = https.createServer({ cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) }, handler);
const plain = http.createServer(handler);
const peers = new Map();
const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
for (const server of [tls, plain]) {
  server.on("upgrade", (req, socket, head) => {
    let url, originHost;
    try {
      url = new URL(req.url, "http://localhost");
      originHost = new URL(req.headers.origin).host;
      const requestHost = new URL("http://" + req.headers.host).hostname;
      if (!["127.0.0.1", "localhost", ...addresses].includes(requestHost)) { socket.destroy(); return; }
    } catch { socket.destroy(); return; }
    const role = url.searchParams.get("role");
    if (url.pathname !== "/signal" || url.searchParams.get("token") !== token ||
        !["phone", "desktop"].includes(role) || originHost !== req.headers.host) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => {
      const old = peers.get(role);
      peers.set(role, ws);
      old?.close(4001, "Replaced");
      const otherRole = role === "phone" ? "desktop" : "phone";
      const send = (target, message) => {
        if (target?.readyState === WebSocket.OPEN) target.send(JSON.stringify(message));
      };
      send(ws, { type: "ready", other: peers.get(otherRole)?.readyState === WebSocket.OPEN });
      send(peers.get(otherRole), { type: "peer-joined" });
      ws.on("message", data => {
        try {
          const message = JSON.parse(data);
          if (["offer", "answer", "candidate", "settings", "status", "stop"].includes(message.type)) {
            send(peers.get(otherRole), message);
          }
        } catch { ws.close(1007); }
      });
      ws.on("close", () => {
        if (peers.get(role) !== ws) return;
        peers.delete(role);
        send(peers.get(otherRole), { type: "peer-left" });
      });
      ws.on("error", () => {});
    });
  });
}

const listen = (server, listenPort) => new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(listenPort, "0.0.0.0", () => { server.off("error", reject); resolve(); });
});
const close = async () => {
  for (const ws of wss.clients) ws.terminate();
  await Promise.all([tls, plain].map(server => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  })));
};
try {
  await listen(tls, port);
  await listen(plain, httpPort);
} catch (error) {
  await close();
  throw error;
}
return { host, httpPort, httpsPort: port, token, close, url: `http://127.0.0.1:${httpPort}` };

}
module.exports = { startServer };
if (require.main === module) startServer().then(server => console.log("Motor: " + server.url)).catch(error => { console.error(error.message); process.exit(1); });
