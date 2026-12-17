import { describe, expect, it } from "vitest";
import { streamText } from "ai";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { fallbackModel } from "@/lib/ai/fallback";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** The parts a healthy model streams for the answer `text`. */
const answer = (text: string): LanguageModelV3StreamPart[] => [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "t" },
  { type: "text-delta", id: "t", delta: text },
  { type: "text-end", id: "t" },
  { type: "finish", finishReason: { unified: "stop", raw: "STOP" }, usage },
];

const healthy = (id: string, text: string) =>
  new MockLanguageModelV3({
    modelId: id,
    doStream: async () => ({ stream: simulateReadableStream({ chunks: answer(text) }) }),
  });

/** Answers 503 straight away, like an overloaded Gemini. */
const overloaded = (id: string) =>
  new MockLanguageModelV3({
    modelId: id,
    doStream: async () => {
      throw new Error("This model is currently experiencing high demand");
    },
  });

/** Connects, then never sends any content (the "hangs for minutes" case). */
const silent = (id: string) =>
  new MockLanguageModelV3({
    modelId: id,
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV3StreamPart>({
        start(c) {
          c.enqueue({ type: "stream-start", warnings: [] });
        },
      }),
    }),
  });

async function chat(model: ReturnType<typeof fallbackModel>) {
  const result = streamText({ model, prompt: "hi", maxRetries: 0 });
  return result.text;
}

const quiet = () => {};

describe("fallbackModel (chat assistant)", () => {
  it("uses the first model when it is healthy", async () => {
    const second = healthy("b", "from b");
    const text = await chat(fallbackModel([healthy("a", "from a"), second], 1000, quiet));
    expect(text).toBe("from a");
    expect(second.doStreamCalls).toHaveLength(0);
  });

  it("moves on when a model is overloaded (503)", async () => {
    const logs: string[] = [];
    const text = await chat(
      fallbackModel([overloaded("a"), healthy("b", "from b")], 1000, (m) => logs.push(m))
    );
    expect(text).toBe("from b");
    expect(logs[0]).toContain("a failed");
  });

  it("moves on when a model connects but never answers", async () => {
    const started = Date.now();
    const text = await chat(fallbackModel([silent("a"), healthy("b", "from b")], 50, quiet));
    expect(text).toBe("from b");
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("moves on when a model's first part is an error", async () => {
    const broken = new MockLanguageModelV3({
      modelId: "a",
      doStream: async () => ({
        stream: simulateReadableStream<LanguageModelV3StreamPart>({
          chunks: [{ type: "stream-start", warnings: [] }, { type: "error", error: new Error("boom") }],
        }),
      }),
    });
    expect(await chat(fallbackModel([broken, healthy("b", "from b")], 1000, quiet))).toBe("from b");
  });

  it("does not cut off a slow answer once it has started", async () => {
    const slow = new MockLanguageModelV3({
      modelId: "a",
      doStream: async () => ({
        stream: simulateReadableStream({ chunks: answer("long answer"), chunkDelayInMs: 40 }),
      }),
    });
    // 5 parts x 40ms is well past the 60ms start limit, but content began in time.
    const second = healthy("b", "from b");
    expect(await chat(fallbackModel([slow, second], 60, quiet))).toBe("long answer");
    expect(second.doStreamCalls).toHaveLength(0);
  });

  it("does not fall back when the user cancels", async () => {
    const second = healthy("b", "from b");
    const model = fallbackModel([silent("a"), second], 5000, quiet);
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error("user cancelled")), 30);
    await expect(
      model.doStream({ prompt: [], abortSignal: controller.signal })
    ).rejects.toThrow("user cancelled");
    expect(second.doStreamCalls).toHaveLength(0);
  });

  it("fails with the last error when every model fails", async () => {
    const model = fallbackModel([overloaded("a"), overloaded("b")], 1000, quiet);
    await expect(model.doStream({ prompt: [] })).rejects.toThrow("high demand");
  });
});
