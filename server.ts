import express from "express";
import crypto from "crypto";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { fileURLToPath } from "url";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.DEFAULT_APP_PORT) || 3000;
const MAX_BASE64_LENGTH = 14 * 1024 * 1024;

let segmentationModulePromise: Promise<typeof import("./server/segmentation.ts")> | null = null;
function getSegmentationModule() {
  if (!segmentationModulePromise) {
    segmentationModulePromise = import("./server/segmentation.ts").catch((err) => {
      segmentationModulePromise = null;
      throw err;
    });
  }
  return segmentationModulePromise;
}

function extractValidImagePayload(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const payload = (body as { imagePngBase64?: unknown }).imagePngBase64;
  if (typeof payload !== "string") return null;
  const trimmed = payload.trim();
  if (!trimmed || trimmed.length > MAX_BASE64_LENGTH) return null;
  if (
    trimmed.startsWith("data:") &&
    !/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: "15mb" }));
  app.use("/api/remove-bg", express.raw({ type: "application/octet-stream", limit: "15mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Serve the large ONNX Runtime WASM binary directly from node_modules so it stays out of Git
  app.get("/ort/ort-wasm-simd-threaded.asyncify.wasm", (_req, res) => {
    const wasmFile = path.resolve(
      __dirname,
      "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm"
    );
    if (!fs.existsSync(wasmFile)) {
      res.status(404).end();
      return;
    }
    res.setHeader("Content-Type", "application/wasm");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.sendFile(wasmFile);
  });

  // Same-origin speed test endpoints (zero CORS, streaming, bounded memory)
  const SPEEDTEST_CHUNK = crypto.randomBytes(64 * 1024);
  const SPEEDTEST_MAX_BYTES = 32 * 1024 * 1024;
  const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/;
  const IPV6_REGEX = /^[0-9a-fA-F:]{2,45}$/;

  const extractClientIp = (req: express.Request): string => {
    const fwd = String(req.headers["x-forwarded-for"] || "");
    const firstFwd = fwd.split(",")[0]?.trim() || "";
    const raw = firstFwd || String(req.headers["x-real-ip"] || "") || req.socket.remoteAddress || "";
    return raw.replace(/^::ffff:/, "").trim();
  };

  const isPrivateIp = (ip: string): boolean => {
    if (!ip) return true;
    if (ip === "::1" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
    if (ip.startsWith("127.") || ip.startsWith("10.") || ip.startsWith("192.168.") || ip === "0.0.0.0") return true;
    const m = /^172\.(\d{1,3})\./.exec(ip);
    if (m) {
      const second = Number(m[1]);
      if (second >= 16 && second <= 31) return true;
    }
    return false;
  };

  app.get("/api/speedtest/ping", (_req, res) => {
    res.socket?.setNoDelay(true);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.setHeader("X-Speedtest-Server", "1");
    res.json({ ok: true, ts: Date.now() });
  });

  app.get("/api/speedtest/geo", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.setHeader("X-Speedtest-Server", "1");
    const clientIp = extractClientIp(req);
    const validPublicIp =
      (IPV4_REGEX.test(clientIp) || IPV6_REGEX.test(clientIp)) && !isPrivateIp(clientIp);
    if (!validPublicIp) {
      res.json({ ok: false, ip: clientIp || "" });
      return;
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      try {
        const upstream = await fetch(`https://ipwho.is/${encodeURIComponent(clientIp)}`, {
          signal: ctrl.signal,
        });
        if (upstream.ok) {
          const data = (await upstream.json()) as Record<string, any>;
          if (data && data.success !== false) {
            res.json({
              ok: true,
              ip: String(data.ip || clientIp),
              city: String(data.city || ""),
              region: String(data.region || ""),
              country: String(data.country || ""),
              countryCode: String(data.country_code || ""),
              postal: String(data.postal || ""),
              isp: String(data.connection?.isp || data.connection?.org || ""),
              asn: data.connection?.asn ? `AS${data.connection.asn}` : "",
              timezone: String(data.timezone?.id || ""),
              lat: typeof data.latitude === "number" ? data.latitude : null,
              lon: typeof data.longitude === "number" ? data.longitude : null,
            });
            return;
          }
        }
      } finally {
        clearTimeout(timer);
      }
      res.json({ ok: false, ip: clientIp });
    } catch {
      res.json({ ok: false, ip: clientIp });
    }
  });

  const NOMINATIM_HEADERS = {
    "User-Agent": "LoveyoutoolsSpeedTest/1.0 (+https://loveyoutools.in)",
    Accept: "application/json",
    "Accept-Language": "en",
  };

  app.get("/api/speedtest/reverse-geo", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.setHeader("X-Speedtest-Server", "1");
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      res.status(400).json({ ok: false, error: "Invalid coordinates" });
      return;
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&zoom=16&addressdetails=1`;
        const upstream = await fetch(url, { headers: NOMINATIM_HEADERS, signal: ctrl.signal });
        if (!upstream.ok) {
          res.json({ ok: false });
          return;
        }
        const data = (await upstream.json()) as Record<string, any>;
        const addr = (data?.address || {}) as Record<string, any>;
        const locality = String(
          addr.neighbourhood || addr.suburb || addr.quarter || addr.hamlet || addr.village || ""
        );
        const city = String(
          addr.city || addr.town || addr.village || addr.municipality || addr.county || addr.state_district || ""
        );
        const region = String(addr.state || addr.region || "");
        const country = String(addr.country || "");
        const countryCode = String(addr.country_code || "").toUpperCase();
        const postal = String(addr.postcode || "");
        res.json({ ok: true, locality, city, region, country, countryCode, postal });
      } finally {
        clearTimeout(timer);
      }
    } catch {
      res.json({ ok: false });
    }
  });

  app.get("/api/speedtest/search-location", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.setHeader("X-Speedtest-Server", "1");
    const q = String(req.query.q || "").trim();
    if (q.length < 2 || q.length > 100) {
      res.json({ ok: true, results: [] });
      return;
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&limit=5&addressdetails=1`;
        const upstream = await fetch(url, { headers: NOMINATIM_HEADERS, signal: ctrl.signal });
        if (!upstream.ok) {
          res.json({ ok: false, results: [] });
          return;
        }
        const raw = (await upstream.json()) as Array<Record<string, any>>;
        const results = (Array.isArray(raw) ? raw : []).map((item) => {
          const addr = (item.address || {}) as Record<string, any>;
          const city = String(
            addr.city || addr.town || addr.village || addr.municipality || addr.county || addr.state_district || item.name || ""
          );
          const region = String(addr.state || addr.region || "");
          const country = String(addr.country || "");
          const countryCode = String(addr.country_code || "").toUpperCase();
          const postal = String(addr.postcode || "");
          return {
            displayName: String(item.display_name || ""),
            city,
            region,
            country,
            countryCode,
            postal,
            lat: Number(item.lat),
            lon: Number(item.lon),
          };
        });
        res.json({ ok: true, results });
      } finally {
        clearTimeout(timer);
      }
    } catch {
      res.json({ ok: false, results: [] });
    }
  });

  app.get("/api/speedtest/download", (req, res) => {
    res.socket?.setNoDelay(true);
    const rawBytes = Number(req.query.bytes);
    const totalBytes = Number.isFinite(rawBytes) && rawBytes > 0
      ? Math.min(SPEEDTEST_MAX_BYTES, Math.floor(rawBytes))
      : 8 * 1024 * 1024;

    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", String(totalBytes));
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Speedtest-Server", "1");
    res.flushHeaders();

    let remaining = totalBytes;
    let closed = false;
    req.on("close", () => {
      closed = true;
    });

    const pump = () => {
      while (remaining > 0 && !closed && !res.writableEnded) {
        const size = Math.min(SPEEDTEST_CHUNK.length, remaining);
        const slice = size === SPEEDTEST_CHUNK.length ? SPEEDTEST_CHUNK : SPEEDTEST_CHUNK.subarray(0, size);
        remaining -= size;
        if (!res.write(slice)) {
          res.once("drain", pump);
          return;
        }
      }
      if (!closed && !res.writableEnded) {
        res.end();
      }
    };
    pump();
  });

  app.post("/api/speedtest/upload", (req, res) => {
    res.socket?.setNoDelay(true);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.setHeader("X-Speedtest-Server", "1");
    let received = 0;
    let aborted = false;

    req.on("data", (chunk: Buffer) => {
      received += chunk.length;
      if (received > SPEEDTEST_MAX_BYTES) {
        aborted = true;
        if (!res.headersSent) {
          res.status(413).json({ ok: false, error: "Payload too large" });
        }
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!aborted && !res.headersSent) {
        res.json({ ok: true, bytesReceived: received });
      }
    });
    req.on("error", () => {
      if (!res.headersSent) {
        res.status(400).json({ ok: false, error: "Upload stream error" });
      }
    });
  });

  app.post("/api/remove-bg/warmup", (_req, res) => {
    void getSegmentationModule()
      .then((mod) => mod.warmupSegmentationModels())
      .catch((err) => {
        console.error("Segmentation warmup error:", err);
      });
    res.json({ ok: true });
  });

  app.post("/api/remove-bg/modnet", async (req, res) => {
    try {
      if (Buffer.isBuffer(req.body)) {
        const w = Number(req.header("x-width"));
        const h = Number(req.header("x-height"));
        const { runModnetRawMask } = await getSegmentationModule();
        const result = await runModnetRawMask(req.body, w, h);
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("X-Mask-Width", String(result.width));
        res.setHeader("X-Mask-Height", String(result.height));
        res.setHeader("Cache-Control", "no-store");
        res.send(result.maskBytes);
        return;
      }

      const imagePngBase64 = extractValidImagePayload(req.body);
      if (!imagePngBase64) {
        res.status(400).json({ error: "Missing or invalid PNG image payload." });
        return;
      }
      const { runModnetMask } = await getSegmentationModule();
      const maskPng = await runModnetMask(imagePngBase64);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "no-store");
      res.send(maskPng);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "MODNet segmentation failed.";
      const status =
        message.includes("Empty PNG") ||
        message.includes("Invalid PNG") ||
        message.includes("Invalid raw") ||
        message.includes("Incomplete raw") ||
        message.includes("dimensions") ||
        message.includes("PNG")
          ? 400
          : 500;
      console.error("Error in /api/remove-bg/modnet:", message);
      res.status(status).json({ error: message });
    }
  });

  app.post("/api/remove-bg/rmbg", async (req, res) => {
    try {
      if (Buffer.isBuffer(req.body)) {
        const w = Number(req.header("x-width"));
        const h = Number(req.header("x-height"));
        const { runRmbgRawMask } = await getSegmentationModule();
        const result = await runRmbgRawMask(req.body, w, h);
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("X-Mask-Width", String(result.width));
        res.setHeader("X-Mask-Height", String(result.height));
        res.setHeader("Cache-Control", "no-store");
        res.send(result.maskBytes);
        return;
      }

      const imagePngBase64 = extractValidImagePayload(req.body);
      if (!imagePngBase64) {
        res.status(400).json({ error: "Missing or invalid PNG image payload." });
        return;
      }
      const { runRmbgMask } = await getSegmentationModule();
      const maskPng = await runRmbgMask(imagePngBase64);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "no-store");
      res.send(maskPng);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "RMBG-1.4 segmentation failed.";
      const status =
        message.includes("Empty PNG") ||
        message.includes("Invalid PNG") ||
        message.includes("Invalid raw") ||
        message.includes("Incomplete raw") ||
        message.includes("dimensions") ||
        message.includes("PNG")
          ? 400
          : 500;
      console.error("Error in /api/remove-bg/rmbg:", message);
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const requiredWorkers = [
      "bgRemovalWorker.js",
      "bgRemovalModnetWorker.js",
      "bgRemovalMpWorker.js",
    ];
    const hasAllWorkers = requiredWorkers.every((f) =>
      fs.existsSync(path.resolve(__dirname, "public/workers", f))
    );
    if (!hasAllWorkers) {
      try {
        const { execFileSync } = await import("child_process");
        execFileSync(process.execPath, [path.resolve(__dirname, "scripts/build-workers.mjs")], {
          cwd: __dirname,
          stdio: "inherit",
        });
      } catch (err) {
        console.warn("Could not auto-build background-removal workers:", err);
      }
    }
    const vitePromise = import("vite").then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true, hmr: false },
        appType: "spa",
      })
    );
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, "dist");
    const compressibleExt = /\.(js|mjs|css|html|json|svg|xml|txt)$/i;

    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      const ae = String(req.headers["accept-encoding"] || "");
      const useBr = ae.includes("br");
      const useGzip = ae.includes("gzip");
      if (!useBr && !useGzip) return next();

      const originalWrite = res.write.bind(res);
      const originalEnd = res.end.bind(res);
      const chunks: Buffer[] = [];
      let bypassed = false;

      const shouldCompress = () => {
        if (res.getHeader("Content-Encoding")) return false;
        const ct = String(res.getHeader("Content-Type") || "");
        if (ct) {
          return /text\/|javascript|json|svg\+xml|xml/i.test(ct);
        }
        return compressibleExt.test(req.path || "");
      };

      res.write = ((chunk: any, encoding?: any, cb?: any) => {
        const callback = typeof encoding === "function" ? encoding : cb;
        const enc = typeof encoding === "string" ? (encoding as BufferEncoding) : undefined;
        if (bypassed || !shouldCompress()) {
          bypassed = true;
          return originalWrite(chunk, encoding, cb);
        }
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, enc));
        }
        if (typeof callback === "function") callback();
        return true;
      }) as typeof res.write;

      res.end = ((chunk?: any, encoding?: any, cb?: any) => {
        const callback = typeof encoding === "function" ? encoding : cb;
        const enc = typeof encoding === "string" ? (encoding as BufferEncoding) : undefined;
        if (bypassed) return originalEnd(chunk, encoding, cb);
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, enc));
        }
        const raw = Buffer.concat(chunks as unknown as readonly Uint8Array[]);
        if (raw.length < 1024 || raw.length > 5 * 1024 * 1024 || !shouldCompress()) {
          return originalEnd(raw, callback);
        }

        const finish = (err: Error | null, encoded: Buffer, encName: string) => {
          if (err || res.headersSent) {
            return originalEnd(raw, callback);
          }
          res.removeHeader("Content-Length");
          res.setHeader("Content-Encoding", encName);
          res.setHeader("Vary", "Accept-Encoding");
          return originalEnd(encoded, callback);
        };

        if (useBr) {
          zlib.brotliCompress(raw as unknown as zlib.InputType, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }, (e, out) =>
            finish(e, out, "br")
          );
        } else {
          zlib.gzip(raw as unknown as zlib.InputType, { level: 6 }, (e, out) => finish(e, out, "gzip"));
        }
        return res;
      }) as typeof res.end;

      next();
    });

    app.use(
      "/assets",
      express.static(path.join(distPath, "assets"), {
        index: false,
        maxAge: "365d",
        immutable: true,
      })
    );
    app.use(express.static(distPath, { index: false, maxAge: "7d" }));

    app.get("/{*path}", (req, res) => {
      const reqPath = req.path || "/";
      const queryIdx = req.originalUrl.indexOf("?");
      const querySuffix = queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : "";

      // 1. Canonical trailing slash redirect (except root)
      if (reqPath.length > 1 && reqPath.endsWith("/")) {
        const clean = reqPath.replace(/\/+$/, "") || "/";
        res.redirect(301, `${clean}${querySuffix}`);
        return;
      }

      // 2. Canonical redirect from legacy /tool/<id> -> /<id>
      if (reqPath.startsWith("/tool/") && reqPath.length > 6) {
        const slug = reqPath.slice(6).replace(/\/+$/, "");
        if (slug) {
          res.redirect(301, `/${slug}${querySuffix}`);
          return;
        }
      }

      // 2b. Canonical redirects for legacy aliased tool slugs
      if (reqPath === "/edit-pdf") {
        res.redirect(301, `/pdf-editor${querySuffix}`);
        return;
      }
      if (reqPath === "/pdf-to-text") {
        res.redirect(301, `/pdf-to-word${querySuffix}`);
        return;
      }

      // 3. Canonical redirect from /<category>-tools -> /<category> if pre-rendered category exists
      if (reqPath.endsWith("-tools")) {
        const catSlug = reqPath.slice(1, -6);
        const catHtml = path.resolve(distPath, `${catSlug}.html`);
        if (catHtml.startsWith(distPath + path.sep) && fs.existsSync(catHtml)) {
          res.redirect(301, `/${catSlug}${querySuffix}`);
          return;
        }
      }

      // 4. Reject missing asset extensions with 404 instead of returning HTML
      if (/\.[a-zA-Z0-9]{1,8}$/.test(reqPath) && !reqPath.endsWith(".html")) {
        res.status(404).type("text/plain").send("Not Found");
        return;
      }

      // 5. Serve exact pre-rendered SEO HTML file if present (/, /<tool>, /<cat>, /blog/<slug>)
      const normalized = reqPath === "/" ? "index" : reqPath.replace(/^\/+/, "").replace(/\.html$/, "");
      const candidateHtml = path.resolve(distPath, `${normalized}.html`);
      if (candidateHtml.startsWith(distPath + path.sep) && fs.existsSync(candidateHtml)) {
        res.setHeader("Cache-Control", "public, max-age=300");
        res.sendFile(candidateHtml);
        return;
      }

      // 6. Serve real HTTP 404 page (eliminates soft-404 crawl issues)
      const notFoundHtml = path.join(distPath, "404.html");
      if (fs.existsSync(notFoundHtml)) {
        res.status(404).setHeader("Cache-Control", "no-store").sendFile(notFoundHtml);
        return;
      }
      res.status(404).sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Loveyoutools server running on http://0.0.0.0:${PORT}`);
    // Pre-warm MODNet immediately in background so the first background-removal click is instant
    setTimeout(() => {
      void getSegmentationModule()
        .then((mod) => mod.warmupSegmentationModels())
        .catch(() => undefined);
    }, 300);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
