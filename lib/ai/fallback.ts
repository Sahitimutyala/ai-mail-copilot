import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
} from "@ai-sdk/provider";

/**
 * Gemini models are sometimes overloaded: they answer 503 "high demand", or
 * simply don't respond for minutes. These helpers move on to the next model
 * instead of leaving the user waiting.
 */

/**
 * Try each model in order and return the first success. Used for one-shot
 * calls (summaries, smart replies). Throws the last error if all fail.
 */
export async function withFallback<M extends { id: string }, T>(
  models: M[],
  run: (model: M) => Promise<T>,
  log: (message: string) => void = (m) => console.warn(m)
): Promise<T> {
  let lastError: unknown = new Error("No AI models configured");
  for (const model of models) {
    const started = Date.now();
    try {
      return await run(model);
    } catch (error) {
      lastError = error;
      log(`[ai] ${model.id} failed after ${Date.now() - started}ms: ${describe(error)}`);
    }
  }
  throw lastError;
}

/**
 * One model object that tries several models in order. Used by the chat
 * assistant (CopilotKit), which streams its answers: a model counts as
 * working once it streams real content within `startTimeoutMs`. After that
 * the answer streams through untouched, however long it takes.
 */
export function fallbackModel(
  models: LanguageModelV3[],
  startTimeoutMs: number,
  log: (message: string) => void = (m) => console.warn(m)
): LanguageModelV3 {
  if (models.length === 0) throw new Error("fallbackModel needs at least one model");

  async function tryInOrder<T>(
    options: LanguageModelV3CallOptions,
    start: (model: LanguageModelV3, signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    let lastError: unknown;
    for (const model of models) {
      // The user cancelled: stop, don't fall back.
      options.abortSignal?.throwIfAborted();

      const timeout = new AbortController();
      const timer = setTimeout(
        () => timeout.abort(new Error(`no response within ${startTimeoutMs}ms`)),
        startTimeoutMs
      );
      const signal = options.abortSignal
        ? AbortSignal.any([options.abortSignal, timeout.signal])
        : timeout.signal;
      const started = Date.now();
      try {
        return await start(model, signal);
      } catch (error) {
        lastError = error;
        timeout.abort(); // stop the failed request
        if (options.abortSignal?.aborted) throw error;
        log(`[ai] ${model.modelId} failed after ${Date.now() - started}ms: ${describe(error)}`);
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }

  return {
    specificationVersion: "v3",
    provider: models[0].provider,
    modelId: models.map((m) => m.modelId).join(" > "),
    supportedUrls: models[0].supportedUrls,

    doGenerate: (options) =>
      tryInOrder(options, (model, signal) =>
        abortable(model.doGenerate({ ...options, abortSignal: signal }), signal)
      ),

    doStream: (options) =>
      tryInOrder(options, async (model, signal) => {
        const result = await abortable(
          model.doStream({ ...options, abortSignal: signal }),
          signal
        );
        // Wait for the first real content before committing to this model.
        const reader = result.stream.getReader();
        const buffered: LanguageModelV3StreamPart[] = [];
        for (;;) {
          const { done, value } = await abortable(reader.read(), signal);
          if (done) break;
          if (value.type === "error") throw value.error;
          buffered.push(value);
          if (value.type !== "stream-start" && value.type !== "response-metadata") break;
        }
        // Replay what was read, then pass the rest straight through.
        const stream = new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            for (const part of buffered) controller.enqueue(part);
          },
          async pull(controller) {
            const { done, value } = await reader.read();
            if (done) controller.close();
            else controller.enqueue(value);
          },
          cancel: (reason) => reader.cancel(reason),
        });
        return { ...result, stream };
      }),
  };
}

/** Rejects as soon as `signal` aborts, even if `promise` would hang. */
function abortable<T>(promise: PromiseLike<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}

function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 120);
}
