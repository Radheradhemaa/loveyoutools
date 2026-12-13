import express from "express";
import dotenv from "dotenv";
import path from "path";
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
    app.use(express.static(distPath));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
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
