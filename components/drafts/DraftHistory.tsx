"use client";

import { useState } from "react";
import { useMailStore } from "@/store/mail-store";
import { useAiDraftList, useDeleteAiDraft } from "@/hooks/use-ai-drafts";
import { ApiError } from "@/lib/fetch-json";
import { formatFullDate, formatListDate } from "@/lib/format";
import type { AiDraft } from "@/lib/drafts/schema";
import { PencilIcon, SearchIcon, XIcon } from "@/components/mail/icons";

const KIND_LABEL: Record<AiDraft["kind"], string> = {
  compose: "New email",
  reply: "Reply",
  forward: "Forward",
};

/**
 * AI draft history (stored in Firestore): every draft the assistant wrote,
 * with the request that produced it. Search, view, delete, or reopen one
 * in the compose card to keep editing (edits autosave back to the record).
 */
export function DraftHistory() {
  const query = useMailStore((s) => s.draftQuery);
  const setQuery = useMailStore((s) => s.setDraftQuery);
  const list = useAiDraftList(query);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const drafts = list.data?.drafts ?? [];
  const selected = drafts.find((d) => d.id === selectedId) ?? null;
  const setupError =
    list.error instanceof ApiError && list.error.status === 503 ? list.error : null;

  return (
    <>
      <section className="flex w-100 shrink-0 flex-col border-r border-zinc-200 bg-white 2xl:w-md dark:border-zinc-800 dark:bg-zinc-900">
        <div className="border-b border-zinc-200 p-3 dark:border-zinc-800">
          <h2 className="mb-2 px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
            AI draft history
          </h2>
          <label className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 focus-within:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-800">
            <SearchIcon className="h-4 w-4 shrink-0 text-zinc-400" />
            <input
              id="draft-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search recipient, subject, text or request"
              className="w-full bg-transparent text-sm outline-none placeholder:text-zinc-400"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="text-zinc-400 hover:text-zinc-600"
                title="Clear search"
              >
                <XIcon className="h-4 w-4" />
              </button>
            )}
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {list.isPending ? (
            <p className="p-6 text-center text-sm text-zinc-400">Loading drafts…</p>
          ) : setupError ? (
            <SetupNotice message={setupError.message} />
          ) : list.isError ? (
            <p className="p-6 text-center text-sm text-red-500">{list.error.message}</p>
          ) : drafts.length === 0 ? (
            <p className="p-6 text-center text-sm text-zinc-400">
              {query
                ? "No drafts match your search."
                : "No AI drafts yet. Ask the assistant to write an email and it will appear here."}
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {drafts.map((d) => (
                <li key={d.id}>
                  <button
                    onClick={() => setSelectedId(d.id)}
                    className={`block w-full px-4 py-3 text-left transition ${
                      d.id === selectedId
                        ? "bg-indigo-50 dark:bg-indigo-950/60"
                        : "hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-100">
                        {d.subject || "(no subject)"}
                      </span>
                      <span className="shrink-0 text-xs text-zinc-400">
                        {formatListDate(d.createdAt)}
                      </span>
                    </div>
                    <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {KIND_LABEL[d.kind]} · to {d.to || "no recipient"}
                    </div>
                    {d.prompt && (
                      <div className="mt-0.5 truncate text-xs text-zinc-400 italic">
                        “{d.prompt}”
                      </div>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="min-w-0 flex-1 overflow-y-auto bg-zinc-50 dark:bg-zinc-950">
        {selected ? (
          <DraftDetail key={selected.id} draft={selected} onDeleted={() => setSelectedId(null)} />
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center text-sm text-zinc-400">
            Pick a draft to view it, keep editing it, or delete it.
          </div>
        )}
      </section>
    </>
  );
}

function DraftDetail({ draft, onDeleted }: { draft: AiDraft; onDeleted: () => void }) {
  const openCompose = useMailStore((s) => s.openCompose);
  const remove = useDeleteAiDraft();
  const [confirming, setConfirming] = useState(false);

  const reopen = () =>
    openCompose(
      { to: draft.to, cc: draft.cc, subject: draft.subject, body: draft.body },
      draft.replyTo ?? undefined,
      { aiDraftId: draft.id, gmailDraftId: draft.gmailDraftId ?? undefined }
    );

  return (
    <article className="mx-auto max-w-3xl p-6">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
          {KIND_LABEL[draft.kind]}
        </span>
        {draft.gmailDraftId && (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            Saved in Gmail Drafts
          </span>
        )}
      </div>
      <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
        {draft.subject || "(no subject)"}
      </h1>
      <dl className="mt-3 grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt className="text-zinc-400">To</dt>
        <dd className="break-words text-zinc-700 dark:text-zinc-200">{draft.to || "—"}</dd>
        {draft.cc && (
          <>
            <dt className="text-zinc-400">Cc</dt>
            <dd className="break-words text-zinc-700 dark:text-zinc-200">{draft.cc}</dd>
          </>
        )}
        <dt className="text-zinc-400">Created</dt>
        <dd className="text-zinc-700 dark:text-zinc-200">{formatFullDate(draft.createdAt)}</dd>
        {draft.updatedAt !== draft.createdAt && (
          <>
            <dt className="text-zinc-400">Edited</dt>
            <dd className="text-zinc-700 dark:text-zinc-200">{formatFullDate(draft.updatedAt)}</dd>
          </>
        )}
      </dl>

      {draft.prompt && (
        <div className="mt-4 rounded-lg border border-zinc-200 bg-white p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-1 text-xs font-medium text-zinc-400">Your request</div>
          <p className="text-zinc-700 dark:text-zinc-200">{draft.prompt}</p>
        </div>
      )}

      <div className="mt-4 rounded-lg border border-zinc-200 bg-white p-4 text-sm leading-relaxed whitespace-pre-wrap text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
        {draft.body || <span className="text-zinc-400">(empty body)</span>}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          onClick={reopen}
          className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500"
        >
          <PencilIcon />
          Continue editing
        </button>
        {confirming ? (
          <>
            <button
              onClick={() => remove.mutate(draft.id, { onSuccess: onDeleted })}
              disabled={remove.isPending}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-500 disabled:opacity-50"
            >
              {remove.isPending ? "Deleting…" : "Delete permanently"}
            </button>
            <button
              onClick={() => setConfirming(false)}
              className="rounded-lg px-3 py-2 text-sm text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            className="rounded-lg border border-zinc-200 px-4 py-2 text-sm text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Delete
          </button>
        )}
        {remove.isError && (
          <span className="text-xs text-red-500">{remove.error.message}</span>
        )}
      </div>
      {draft.gmailDraftId && (
        <p className="mt-3 text-xs text-zinc-400">
          Deleting here removes the history entry only. The Gmail draft stays in Gmail.
        </p>
      )}
    </article>
  );
}

function SetupNotice({ message }: { message: string }) {
  return (
    <div className="m-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
      <p className="font-medium">Draft history needs Firebase</p>
      <p className="mt-1">{message}</p>
      <p className="mt-1">See “AI draft history” in the README for the steps.</p>
    </div>
  );
}
