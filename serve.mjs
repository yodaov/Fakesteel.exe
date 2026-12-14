import http from "node:http";
import { randomBytes } from "node:crypto";
import {
  createReadStream,
  existsSync,
  statSync,
  writeFileSync,
  appendFileSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "dist");
const gameFolder = path.dirname(fileURLToPath(import.meta.url));
const standalone = process.argv.includes("--standalone");
const token = randomBytes(24).toString("hex");
const statePath = path.join(gameFolder, ".server-state.json");
const record = (message) => {
  console.log(message);
  if (standalone)
    appendFileSync(
      path.join(gameFolder, "server.log"),
      `${new Date().toISOString()} ${message}\n`,
    );
};
const port = 5173,
  url = `http://127.0.0.1:${port}/`;
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".png": "image/png",
};
function open() {
  if (process.argv.includes("--no-open")) return;
  if (process.platform === "win32")
    spawn("cmd.exe", ["/c", "start", "", url], {
      windowsHide: true,
      stdio: "ignore",
    }).unref();
}
if (!existsSync(path.join(root, "index.html"))) {
  console.error("Build not found. Run npm install, then npm run build.");
  process.exit(1);
}
let started = false;
const server = http.createServer((req, res) => {
  try {
    const endpoint = new URL(req.url, url).pathname;
    if (endpoint === "/__fakesteel/health") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(
        JSON.stringify({
          app: "FakeSteel",
          standalone,
          pid: process.pid,
          folder: gameFolder,
        }),
      );
      return;
    }
    if (endpoint === "/__fakesteel/stop") {
      if (req.method !== "POST" || req.headers["x-fakesteel-token"] !== token) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ stopped: true }));
      server.close(() => process.exit(0));
      server.closeIdleConnections();
      return;
    }
    const name = decodeURIComponent(new URL(req.url, url).pathname);
    const file = path.resolve(
      root,
      "." + (name === "/" ? "/index.html" : name),
    );
    if (
      !file.startsWith(root + path.sep) ||
      !existsSync(file) ||
      !statSync(file).isFile()
    ) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": types[path.extname(file)] ?? "application/octet-stream",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    if (req.method === "HEAD") res.end();
    else createReadStream(file).pipe(res);
  } catch {
    res.writeHead(400);
    res.end("Bad request");
  }
});
server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    http
      .get(url, (response) => {
        let body = "";
        response.on("data", (chunk) => (body += chunk));
        response.on("end", () => {
          if (body.includes("FakeSteel.exe")) {
            console.log("FakeSteel is already running.");
            open();
          } else {
            console.error(
              `Port ${port} is occupied by another app. Close it and launch again.`,
            );
            process.exitCode = 1;
          }
        });
      })
      .on("error", () => {
        console.error(error.message);
        process.exitCode = 1;
      });
  } else {
    console.error(error.message);
    process.exitCode = 1;
  }
});
server.listen(port, "127.0.0.1", () => {
  started = true;
  writeFileSync(statePath, JSON.stringify({ pid: process.pid, token }));
  record(
    `FakeSteel.exe is ready at ${url} · ${standalone ? "Independent Windows launch" : "Terminal launch"}`,
  );
  open();
});

process.on("exit", () => {
  try {
    if (server.listening || started) unlinkSync(statePath);
  } catch {}
});
