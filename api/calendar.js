/**
 * Vercel serverless function — proxies Watchmode calendar requests
 * server-side so the browser never makes a cross-origin call.
 *
 * Route: /api/calendar
 * Query params: tab, titleType, region, providerIDs, page
 */

const https = require("https");

module.exports = (req, res) => {
    const url = new URL(req.url, `https://${req.headers.host}`);
    const tab         = url.searchParams.get("tab")         || "new";
    const titleType   = url.searchParams.get("titleType")   || "filterTypeAll";
    const region      = url.searchParams.get("region")      || "US";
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
            "Accept":  "application/json",
            "Origin":  "https://www.watchmode.com",
            "Referer": "https://www.watchmode.com/"
        }
    };

    const proxy = https.request(options, (wmRes) => {
        let data = "";
        wmRes.on("data",  chunk => { data += chunk; });
        wmRes.on("end",   ()    => {
            res.setHeader("Content-Type",                "application/json");
            res.setHeader("Access-Control-Allow-Origin", "*");
            res.setHeader("Cache-Control",               "no-cache");
            res.status(200).send(data);
        });
    });

    proxy.on("error", (err) => {
        res.status(502).json({ error: err.message });
    });

    proxy.end();
};
