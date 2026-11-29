import { GoogleGenAI } from "@google/genai";
import { generateText, Output } from "ai";
import { BillExtraction, billJsonSchema } from "./bill-schema";

// One small vision model call per bill. Two ways to reach Gemini:
// 1. GEMINI_API_KEY set: Google's Gemini API directly (model GEMINI_MODEL).
// 2. Otherwise: Vercel AI Gateway (model AI_GATEWAY_MODEL). On a Vercel
//    deployment this authenticates with the project's OIDC token, so no key
//    is needed (the Vercel team must have a card on file to unlock gateway
//    credits); locally it needs AI_GATEWAY_API_KEY.

export const DIRECT_MODEL = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
export const GATEWAY_MODEL = process.env.AI_GATEWAY_MODEL || "google/gemini-3.5-flash-lite";

// USD per million tokens, for the cost-per-bill figure (AI Gateway list price
// for Gemini 3.5 Flash Lite on 29 Nov 2026). Override if you change models.
const PRICE = {
  input: Number(process.env.MODEL_PRICE_INPUT_PER_M || 0.3),
  output: Number(process.env.MODEL_PRICE_OUTPUT_PER_M || 2.5),
};

export type Backend = "gemini-api" | "ai-gateway" | "none";
export function backend(): Backend {
  if (process.env.GEMINI_API_KEY) return "gemini-api";
  if (process.env.AI_GATEWAY_API_KEY || process.env.VERCEL) return "ai-gateway";
  return "none";
}

export interface ModelRead {
  raw: unknown;
  model: string;
  backend: Backend;
  latencyMs: number;
  tokens: { input: number; output: number };
  costUsd: number;
}

/** True for an overloaded, rate-limited or timed-out model call (the kind worth retrying later). */
export const isBusyError = (e: unknown) => /503|UNAVAILABLE|high demand|429|RESOURCE_EXHAUSTED|overloaded|abort|timeout/i.test(String(e));

const cost = (input: number, output: number) => (input * PRICE.input + output * PRICE.output) / 1_000_000;

export async function readImageAsBill(image: Uint8Array, mimeType: string, instructions: string): Promise<ModelRead> {
  const started = Date.now();
  const which = backend();

  if (which === "gemini-api") {
    // v1beta: system instructions and JSON-schema output aren't enabled on v1 for every key type.
    const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY!, apiVersion: process.env.GEMINI_API_VERSION || "v1beta" });
    const request = (model: string) => client.models.generateContent({
      model,
      contents: [{ role: "user", parts: [{ inlineData: { mimeType, data: Buffer.from(image).toString("base64") } }, { text: "Extract this bill." }] }],
      config: {
        systemInstruction: instructions, responseMimeType: "application/json", responseJsonSchema: billJsonSchema(), temperature: 0,
        // A stuck call must not eat the whole 60 s function budget.
        abortSignal: AbortSignal.timeout(Math.min(20_000, Math.max(5_000, 50_000 - (Date.now() - started)))),
      },
    });
    // Model names change and models get busy: retry briefly on overload, and fall
    // back to other small models if one is retired or still overloaded.
    const candidates = [...new Set([DIRECT_MODEL, "gemini-flash-lite-latest", "gemini-flash-latest", "gemini-2.5-flash"])];
    const retired = (e: unknown) => /not found|404|not supported/i.test(String(e));
    const busy = isBusyError;
    let res: Awaited<ReturnType<typeof request>> | undefined;
    let lastError: unknown;
    outer: for (const model of candidates) {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (Date.now() - started > 45_000) break outer; // leave time to answer within the function limit
        try {
          res = await request(model);
          break outer;
        } catch (err) {
          lastError = err;
          if (retired(err)) continue outer;
          if (!busy(err)) throw err;
          if (attempt === 0) await new Promise((r) => setTimeout(r, 1200));
        }
      }
    }
    if (!res) throw lastError instanceof Error ? lastError : new Error("No Gemini model available");
    if (!res.text) throw new Error("The model returned no text for this bill.");
    const input = res.usageMetadata?.promptTokenCount ?? 0;
    const output = (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0);
    return { raw: JSON.parse(res.text), model: res.modelVersion ?? DIRECT_MODEL, backend: which, latencyMs: Date.now() - started, tokens: { input, output }, costUsd: cost(input, output) };
  }

  if (which === "ai-gateway") {
    const res = await generateText({
      model: GATEWAY_MODEL,
      instructions,
      temperature: 0,
      output: Output.object({ schema: BillExtraction }),
      messages: [{ role: "user", content: [{ type: "file", mediaType: mimeType, data: Buffer.from(image).toString("base64") }, { type: "text", text: "Extract this bill." }] }],
    });
    const input = res.usage?.inputTokens ?? 0;
    const output = res.usage?.outputTokens ?? 0;
    return { raw: res.output, model: res.response?.modelId ?? GATEWAY_MODEL, backend: which, latencyMs: Date.now() - started, tokens: { input, output }, costUsd: cost(input, output) };
  }

  throw new Error("No AI model is configured. Set GEMINI_API_KEY (Google AI Studio) or deploy on Vercel to use AI Gateway.");
}
