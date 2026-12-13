import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

export interface OcrExtractParams {
  imageBase64: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  language?: string;
  includeEnglish?: boolean;
  layoutMode?: "auto" | "block" | "sparse" | "line";
  deepVerify?: boolean;
}

export interface OcrExtractResult {
  text: string;
  detectedLanguage: string;
  confidence: number;
}

const LANGUAGE_NAMES: Record<string, string> = {
  auto: "Auto-detect all languages and scripts",
  eng: "English",
  hin: "Hindi (Devanagari)",
  mar: "Marathi (Devanagari)",
  tam: "Tamil",
  tel: "Telugu",
  ben: "Bengali",
  guj: "Gujarati",
  pan: "Punjabi (Gurmukhi)",
  urd: "Urdu",
  spa: "Spanish",
  fra: "French",
  deu: "German",
  ita: "Italian",
  por: "Portuguese",
  nld: "Dutch",
  rus: "Russian",
  ara: "Arabic",
  chi_sim: "Simplified Chinese",
  chi_tra: "Traditional Chinese",
  jpn: "Japanese",
  kor: "Korean",
};

let cachedClient: { apiKey: string; ai: GoogleGenAI } | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets."
    ) as Error & { statusCode?: number };
    err.statusCode = 500;
    throw err;
  }
  if (!cachedClient || cachedClient.apiKey !== apiKey) {
    cachedClient = {
      apiKey,
      ai: new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      }),
    };
  }
  return cachedClient.ai;
}

function getErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const anyErr = err as { status?: number; statusCode?: number; code?: number };
  if (typeof anyErr.statusCode === "number") return anyErr.statusCode;
  if (typeof anyErr.status === "number") return anyErr.status;
  if (typeof anyErr.code === "number") return anyErr.code;
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) return 429;
  if (msg.includes("403") || msg.includes("PERMISSION_DENIED")) return 403;
  if (msg.includes("400") || msg.includes("API_KEY_INVALID")) return 400;
  if (msg.includes("404") || msg.includes("NOT_FOUND")) return 404;
  return undefined;
}

function isRetryableError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  return (
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("fetch failed") ||
    msg.includes("temporarily unavailable")
  );
}

function formatReadableApiError(err: unknown): { message: string; status: number } {
  const status = getErrorStatus(err) ?? 500;
  const rawMsg = err instanceof Error ? err.message : String(err);

  if (status === 403 || rawMsg.includes("PERMISSION_DENIED") || rawMsg.includes("API_KEY_INVALID")) {
    return {
      status: status === 403 ? 403 : 400,
      message:
        "Gemini API key rejected or missing permission. Please check your key in Settings > Secrets.",
    };
  }
  if (status === 429 || rawMsg.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      message:
        "OCR rate limit reached temporarily. Please wait a moment and try again, or switch to Offline OCR.",
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMsg || "AI OCR extraction failed.",
  };
}

export async function extractTextWithGemini(
  params: OcrExtractParams
): Promise<OcrExtractResult> {
  const ai = getGeminiClient();

  const langCode = params.language || "auto";
  const langLabel = LANGUAGE_NAMES[langCode] || langCode;
  const mixEng = params.includeEnglish ?? true;
  const layout = params.layoutMode || "auto";
  const deepVerify = params.deepVerify ?? true;

  const layoutInstructions =
    layout === "line"
      ? "The image contains a single line or short phrase. Return everything cleanly on a single line."
      : layout === "block"
        ? "The image is a single block or paragraph of text. Preserve natural paragraph flow and exact line structure."
        : layout === "sparse"
          ? 'This image contains tables, receipts, forms, UI elements, or scattered labels. Keep each visual row on its own line and separate distinct columns with " | " so values never run together.'
          : 'Preserve exact visual structure: keep paragraph breaks as blank lines, list items on separate lines, code indentation intact, and table/receipt rows aligned on single lines with " | " between distinct columns.';

  const languageInstructions =
    langCode === "auto"
      ? "Detect all languages/scripts automatically and transcribe every character in its exact script."
      : mixEng && langCode !== "eng"
        ? `Primary expected language: ${langLabel}, mixed with English / ASCII numbers, URLs, and symbols. Transcribe every script faithfully.`
        : `Primary expected language: ${langLabel}. Transcribe every character faithfully.`;

  const systemInstruction = `You are an ultra-precision Optical Character Recognition (OCR) transcription engine.
Your sole responsibility is to transcribe ALL visible text from the provided image, photo, document, or screenshot with 100% character-for-character accuracy.

STRICT TRANSCRIPTION RULES:
1. VERBATIM ONLY: Copy every visible word, letter, digit, decimal, currency symbol, URL, email address, phone number, code token, and punctuation mark EXACTLY as shown.
2. NEVER ALTER OR GUESS: Do NOT summarize, translate, paraphrase, auto-correct intentional typos/slang, invent missing text, or add commentary. Preserve exact capitalization, usernames, serial numbers, and OTPs.
3. NO MARKDOWN WRAPPERS: Never wrap text in triple backticks or add prefixes like "Here is the text:".
4. SCREENSHOTS & DARK MODE: Read text cleanly across light-mode and dark-mode UIs, colored buttons/badges, chat bubbles, error dialogs, terminal output, and small fonts. Ignore purely decorative icons with no text.
5. MULTI-COLUMN & TABLES: Read multi-column articles column by column (left to right). For tables, invoices, and receipts, keep each row on one line and separate adjacent column values with " | " (or tabs/clean spaces for simple pairs).
6. HANDWRITING & MIXED SCRIPTS: Carefully decipher cursive/printed handwriting and mixed scripts (e.g. Hindi/Devanagari + English) without dropping numbers or punctuation.
7. EMPTY IMAGE: If no readable text exists in the image, return "" for text and 100 for confidence.`;

  const userPrompt = `Extract all visible text from this image with maximum precision.
- ${languageInstructions}
- ${layoutInstructions}
Double-check similar characters carefully (0 vs O, 1 vs l vs I, 5 vs S, 8 vs B, punctuation, and decimal points) before responding.`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: params.imageBase64,
              },
            },
            { text: userPrompt },
          ],
        },
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: deepVerify ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
          },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              text: {
                type: Type.STRING,
                description:
                  "Exact verbatim transcription of all visible text in natural reading order.",
              },
              detectedLanguage: {
                type: Type.STRING,
                description:
                  "Detected language(s) in the image, e.g. English, Hindi + English.",
              },
              confidence: {
                type: Type.INTEGER,
                description:
                  "Legibility and transcription confidence percentage from 0 to 100.",
              },
            },
            required: ["text", "detectedLanguage", "confidence"],
          },
        },
      });

      const raw = (response.text ?? "").trim();
      if (!raw) {
        return { text: "", detectedLanguage: "None", confidence: 100 };
      }

      try {
        const cleanedJson = raw
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/```$/i, "")
          .trim();
        const parsed = JSON.parse(cleanedJson) as Partial<OcrExtractResult>;
        const text = typeof parsed.text === "string" ? parsed.text.trim() : "";
        const detectedLanguage =
          typeof parsed.detectedLanguage === "string" && parsed.detectedLanguage.trim()
            ? parsed.detectedLanguage.trim()
            : "Detected";
        const rawConf = Number(parsed.confidence);
        const confidence = Number.isFinite(rawConf)
          ? Math.max(0, Math.min(100, Math.round(rawConf)))
          : text
            ? 96
            : 100;
        return { text, detectedLanguage, confidence };
      } catch {
        return {
          text: raw,
          detectedLanguage: "Detected",
          confidence: 92,
        };
      }
    } catch (err) {
      lastError = err;
      if (attempt < 2 && isRetryableError(err)) {
        const delayMs = 450 * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      break;
    }
  }

  const formatted = formatReadableApiError(lastError);
  const finalErr = new Error(formatted.message) as Error & { statusCode?: number };
  finalErr.statusCode = formatted.status;
  throw finalErr;
}
