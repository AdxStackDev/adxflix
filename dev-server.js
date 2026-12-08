const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const PORT = 3001;

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".webp": "image/webp"
};

/* ── Read TMDB token from .env.local ───────────────────────────────────── */
let token = process.env.TMDB_BEARER;
if (!token) {
    const envFile = path.join(root, ".env.local");
    if (fs.existsSync(envFile)) {
        const match = fs.readFileSync(envFile, "utf8").match(/TMDB_BEARER\s*=\s*(.+)/);
        if (match) token = match[1].trim();
    }
}
if (!token) {
    console.error("\n  !  TMDB_BEARER not found in env or .env.local\n");
    process.exit(1);
}

/* ── Watchmode calendar proxy ──────────────────────────────────────────────
   GET /api/calendar?tab=new&titleType=filterTypeAll&providerIDs=&page=1
   Forwards the request to gateway.watchmode.com server-side so the browser
   never makes the cross-origin call directly (avoids CORS block).
────────────────────────────────────────────────────────────────────────── */
function proxyCalendar(req, res) {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const tab = url.searchParams.get("tab") || "new";
    const titleType = url.searchParams.get("titleType") || "filterTypeAll";
    const region = url.searchParams.get("region") || "US";
    const providerRaw = url.searchParams.get("providerIDs") || "";
    const providerIDs = providerRaw
        ? providerRaw.split(",").map(Number).filter(Boolean)
        : [];
    const page = parseInt(url.searchParams.get("page") || "1", 10);

    const input = JSON.stringify({
        "0": {
            json: {
                appPlatform: "web",
                tab,
                region,
                providerIDs,
                titleType,
                display: "relevant",
                watchlistOnly: false,
                page,
                limit: 50
            }
        }
    });

    const wmPath = `/trpc/gateway.fetchStreamingCalendar?batch=1&input=${encodeURIComponent(input)}`;

    const options = {
        hostname: "gateway.watchmode.com",
        path: wmPath,
        method: "GET",
        headers: {
            "Accept": "application/json",
            "Origin": "https://www.watchmode.com",
            "Referer": "https://www.watchmode.com/"
        }
    };

    const proxy = https.request(options, (wmRes) => {
        let data = "";
        wmRes.on("data", chunk => { data += chunk; });
        wmRes.on("end", () => {
            console.log(`[WM proxy] tab=${tab} titleType=${titleType} status=${wmRes.statusCode} preview=${data.substring(0, 300)}`);
            res.writeHead(200, {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "no-cache"
            });
            res.end(data);
        });
    });

    proxy.on("error", (err) => {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message }));
    });

    proxy.end();
}

/* ── Static file server ────────────────────────────────────────────────── */
http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);

    /* CORS preflight */
    if (req.method === "OPTIONS") {
        res.writeHead(204, {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET"
        });
        return res.end();
    }

    /* Calendar proxy */
    if (url.pathname === "/api/calendar") {
        return proxyCalendar(req, res);
    }

    /* Static files */
    let filePath = url.pathname === "/" ? "/adxflix.html" : url.pathname;
    const resolved = path.resolve(root, "." + filePath);

    if (!resolved.startsWith(root)) {
        res.writeHead(403);
        return res.end("Forbidden");
    }

    if (!fs.existsSync(resolved)) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        return res.end("404 — " + filePath);
    }

    const ext = path.extname(resolved);
    let content = fs.readFileSync(resolved);

    if (ext === ".html") {
        content = content.toString().replace(/__TMDB_BEARER__/g, token);
    }

    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(content);

}).listen(PORT, () => {
    console.log("\n  Dev server   →  http://localhost:" + PORT);
    console.log("  Files        →  " + root);
    console.log("  WM proxy     →  http://localhost:" + PORT + "/api/calendar\n");
}).on("error", (err) => {
    if (err.code === "EADDRINUSE") {
        console.error(`\n  Port ${PORT} is already in use.`);
        console.error(`  Run this to free it, then restart:\n`);
        console.error(`    taskkill /F /IM node.exe\n`);
        console.error(`  Or kill only the specific PID shown by:\n`);
        console.error(`    netstat -ano | findstr :${PORT}\n`);
    } else {
        console.error(err);
    }
    process.exit(1);
});
