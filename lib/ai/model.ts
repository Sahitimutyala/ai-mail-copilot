import "server-only";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModelV3 } from "@ai-sdk/provider";
import { fallbackModel } from "./fallback";

/**
 * Gemini models for every AI feature (chat assistant, summaries, smart
 * replies), tried in order. Flash-Lite is first: these are short, simple tasks, and in
 * testing it answered in ~2s while the full Flash models were overloaded
 * (503 "high demand" / timeouts). The older 3.1 Lite and full Flash are
 * backups, because the 3.5 models sometimes all spike together.
 *
 * All of them use GOOGLE_API_KEY, so there is one key.
 */
export const AI_MODEL_IDS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash",
] as const;

/** Per-attempt limit, so an overloaded model fails fast instead of hanging. */
export const AI_ATTEMPT_TIMEOUT_MS = 12_000;

export function isAiConfigured(): boolean {
  return Boolean(process.env.GOOGLE_API_KEY);
}

export interface NamedModel {
  id: string;
  model: LanguageModelV3;
}

export function getModels(): NamedModel[] {
  const google = createGoogleGenerativeAI({
    apiKey: process.env.GOOGLE_API_KEY,
  });
  return AI_MODEL_IDS.map((id) => ({ id, model: google(id) }));
}

/**
 * The chat assistant's model: the same list, wrapped so the chat switches
 * to the next model when one errors or doesn't start answering in time.
 */
export function getChatModel(): LanguageModelV3 {
  return fallbackModel(
    getModels().map((m) => m.model),
    AI_ATTEMPT_TIMEOUT_MS
  );
}
