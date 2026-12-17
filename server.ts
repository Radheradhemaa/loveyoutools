import express from "express";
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
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
