// Release mirror for the download-url CI job: serves <root> over HTTPS, answers 401
// unless the request carries `Authorization: Bearer <token>`, and appends one JSON
// line per request to <log>.
// Usage: node fake-mirror.mjs <root> <port> <token> <cert> <key> <log>
import fs from "node:fs";
import https from "node:https";
import path from "node:path";

const [root, port, token, cert, key, log] = process.argv.slice(2);
const rootDir = path.resolve(root);

https
  .createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, (req, res) => {
    const auth = req.headers.authorization ?? null;
    const file = path.join(rootDir, decodeURIComponent(new URL(req.url, "https://mirror").pathname));
    let status = 200;
    if (auth !== `Bearer ${token}`) {
      status = 401;
    } else if (!file.startsWith(rootDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      status = 404;
    }
    fs.appendFileSync(log, JSON.stringify({ path: req.url, auth, status }) + "\n");
    if (status !== 200) {
      res.writeHead(status).end();
      return;
    }
    const body = fs.readFileSync(file);
    res.writeHead(200, { "content-length": body.length }).end(body);
  })
  .listen(Number(port));
