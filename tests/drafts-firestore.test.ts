import { describe, expect, it } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import { firestoreDraftRepository } from "@/lib/drafts/repository";

/**
 * The Firestore repository against a small in-memory fake of the Admin SDK
 * surface it uses. Checks the document paths (per-user isolation), what is
 * stored, timestamp conversion, and ordering.
 */

type Data = Record<string, unknown>;

function fakeFirestore() {
  const docs = new Map<string, Data>();
  let auto = 0;

  const docRef = (path: string) => ({
    id: path.split("/").pop()!,
    path,
    collection: (name: string) => colRef(`${path}/${name}`),
    async get() {
      const data = docs.get(path);
      return { id: path.split("/").pop()!, exists: data !== undefined, data: () => data };
    },
    async set(data: Data) {
      docs.set(path, { ...data });
    },
    async delete() {
      docs.delete(path);
    },
  });

  const colRef = (path: string) => {
    const query = (field?: string, limit = Infinity) => ({
      orderBy: (f: string) => query(f, limit),
      limit: (n: number) => query(field, n),
      async get() {
        const children = [...docs.entries()]
          .filter(([p]) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes("/"))
          .map(([p, data]) => ({ id: p.split("/").pop()!, data: () => data }));
        if (field) {
          children.sort(
            (a, b) =>
              (b.data()[field] as { toMillis(): number }).toMillis() -
              (a.data()[field] as { toMillis(): number }).toMillis()
          );
        }
        return { docs: children.slice(0, limit) };
      },
    });
    return {
      doc: (id?: string) => docRef(`${path}/${id ?? `auto${++auto}`}`),
      ...query(),
    };
  };

  const db = {
    collection: (name: string) => colRef(name),
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>) {
      const tx = {
        get: (ref: ReturnType<typeof docRef>) => ref.get(),
        update: (ref: ReturnType<typeof docRef>, patch: Data) => {
          docs.set(ref.path, { ...docs.get(ref.path), ...patch });
        },
      };
      return fn(tx);
    },
  };
  return { db: db as unknown as Firestore, docs };
}

describe("firestoreDraftRepository", () => {
  it("stores drafts under users/{id}/aiDrafts with owner and timestamps", async () => {
    const { db, docs } = fakeFirestore();
    let t = Date.parse("2026-12-01T09:00:00Z");
    const repo = firestoreDraftRepository(db, () => new Date((t += 1000)));

    const a = await repo.create("alice", "alice@example.com", {
      to: "x@y.com",
      cc: "",
      subject: "Hello",
      body: "Body",
      prompt: "say hello",
      kind: "compose",
      replyTo: null,
      gmailDraftId: null,
    });

    const path = `users/alice/aiDrafts/${a.id}`;
    expect([...docs.keys()]).toEqual([path]);
    const stored = docs.get(path)!;
    expect(stored).toMatchObject({ ownerId: "alice", ownerEmail: "alice@example.com", prompt: "say hello" });
    expect(a.createdAt).toBe("2026-12-01T09:00:01.000Z");
  });

  it("lists newest first, updates, and deletes only within the owner's path", async () => {
    const { db } = fakeFirestore();
    let t = Date.parse("2026-12-01T09:00:00Z");
    const repo = firestoreDraftRepository(db, () => new Date((t += 1000)));
    const base = {
      to: "", cc: "", body: "", prompt: "", kind: "compose" as const,
      replyTo: null, gmailDraftId: null,
    };

    const older = await repo.create("alice", "a@x", { ...base, subject: "older" });
    const newer = await repo.create("alice", "a@x", { ...base, subject: "newer" });
    await repo.create("bob", "b@x", { ...base, subject: "bob's" });

    expect((await repo.list("alice", 10)).map((d) => d.subject)).toEqual(["newer", "older"]);
    expect((await repo.list("alice", 1)).map((d) => d.subject)).toEqual(["newer"]);

    const updated = await repo.update("alice", older.id, { body: "edited" });
    expect(updated).toMatchObject({ body: "edited", subject: "older", createdAt: older.createdAt });
    expect(updated!.updatedAt > older.updatedAt).toBe(true);
    expect(await repo.update("bob", older.id, { body: "nope" })).toBeNull();

    expect(await repo.remove("bob", newer.id)).toBe(false);
    expect(await repo.remove("alice", newer.id)).toBe(true);
    expect(await repo.get("alice", newer.id)).toBeNull();
  });
});
