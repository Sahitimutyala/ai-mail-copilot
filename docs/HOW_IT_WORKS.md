# How AI Mail Copilot Works: Feature by Feature

This guide explains the important parts of the project one at a time, using small pieces of the real code.

**Read [BEGINNER_GUIDE.md](BEGINNER_GUIDE.md) first** if you haven't yet. It explains what the app does and how to run it.

**Contents**
1. [The tech stack](#1-the-tech-stack)
2. [Google OAuth (signing in)](#2-google-oauth-signing-in)
3. [Gmail integration (reading and sending mail)](#3-gmail-integration-reading-and-sending-mail)
4. [State management (the app's memory)](#4-state-management-the-apps-memory)
5. [The AI assistant](#5-the-ai-assistant)
6. [Tool calling (how the AI clicks buttons)](#6-tool-calling-how-the-ai-clicks-buttons)
7. [Summaries and smart replies](#7-summaries-and-smart-replies)
8. [Putting it all together](#8-putting-it-all-together)
9. [Quick quiz](#9-quick-quiz)

---

## 1. The tech stack

Here's each technology the project uses and why:

| Technology | What it is | Why this project uses it |
|---|---|---|
| **TypeScript** | JavaScript with types, so mistakes are caught before running | Emails, filters and AI tool inputs pass between many files, and types keep them consistent |
| **Next.js 16** | A framework for websites that also runs server code | One project holds both the screens and the server code (no separate backend) |
| **React 19** | A library for building screens out of "components" | Builds the inbox, email viewer, compose box and chat |
| **Tailwind CSS** | Styling written as class names, such as `bg-white p-4` | Fast styling, including dark mode |
| **Auth.js (next-auth v5)** | A login library | Handles "Sign in with Google" |
| **googleapis** | Google's official code library | Talks to the Gmail API |
| **CopilotKit** | A library for adding AI assistants to React apps | Provides the chat panel and lets the AI call our functions |
| **Google Gemini** (3.5 Flash-Lite, with backups) | The AI model | Understands your request, decides what to do, and writes summaries and reply ideas |
| **Vercel AI SDK** (`ai`) | A library for calling AI models | Gets summaries and replies back as checked JSON, and switches to a backup model when one is busy |
| **Zustand** | A small "shared memory" library | Stores what's on screen (filters, open email, draft) |
| **React Query (TanStack)** | A data-fetching and caching library | Loads emails, caches them and refreshes them |
| **zod** | A library that describes the shape of data | Describes the inputs each AI tool accepts |
| **sanitize-html** | Removes dangerous code from HTML | Makes emails from strangers safe to display |
| **Vitest** | A test runner | Runs the automatic tests (`npm test`) |

### Where the code runs

```
┌──────────── BROWSER (your screen) ─────────────┐     ┌──────── SERVER (Next.js) ───────┐
│ React components   (components/)               │     │ API routes   (app/api/)         │
│ Zustand store      (store/)                    │ ──► │ Gmail helpers (lib/gmail/)      │ ──► Gmail
│ React Query hooks  (hooks/)                    │     │ Login         (auth.ts)         │ ──► Google
│ AI tools           (components/assistant/)     │     │ AI runtime    (api/copilotkit)  │ ──► Gemini
│ ✦ buttons          (components/mail/)          │     │ AI routes     (api/ai, lib/ai)  │ ──► Gemini
└────────────────────────────────────────────────┘     └─────────────────────────────────┘
```

**Rule of thumb:** secrets such as the Google tokens and the Gemini key **only ever live on the server**. The browser never sees them.

---

## 2. Google OAuth (signing in)

### What OAuth is, in one sentence
OAuth lets you tell Google *"let this app read and send my Gmail"* **without giving the app your password**.

### The steps

```
1. You click "Sign in with Google"
2. You go to Google's page, log in and click "Allow"
3. Google sends you back to the app at /api/auth/callback/google
4. Google gives the app two "tokens" (like temporary keys):
     • Access token  → valid for about 1 hour, used to call Gmail
     • Refresh token → long-lived, used to get a new access token
5. The app stores both tokens inside an ENCRYPTED cookie
6. You're logged in
```

### The code: [auth.ts](../auth.ts)

**Which permissions (scopes) the app asks for:**
```ts
const SCOPES = [
  "openid", "email", "profile",
  "https://www.googleapis.com/auth/gmail.modify",  // read, search, mark read/unread
  "https://www.googleapis.com/auth/gmail.send",    // send emails
].join(" ");
```

**Asking for a refresh token:**
```ts
Google({
  authorization: {
    params: {
      access_type: "offline",   // "give me a refresh token too"
      prompt: "consent",        // always show the consent screen, so we always get one
      scope: SCOPES,
    },
  },
}),
```

**Saving the tokens on first login** (the `jwt` callback):
```ts
if (account) {
  return {
    ...token,
    accessToken: account.access_token,
    refreshToken: account.refresh_token,
    expiresAt: account.expires_at,
  };
}
```

**Keeping the tokens secret** (the `session` callback):
```ts
async session({ session, token }) {
  session.error = token.error;   // ONLY the error flag goes to the browser
  return session;                // the tokens are never copied here
},
```
This matters because anything placed on `session` can be read by browser JavaScript. The tokens stay inside the encrypted cookie, where only the server can read them.

### Refreshing the token automatically: [lib/google-token.ts](../lib/google-token.ts)

The access token expires after about 1 hour. Before each Gmail call, the server checks it:

```
Is the access token still valid for more than 60 seconds?
   ├── YES → use it
   └── NO  → send the refresh token to Google (https://oauth2.googleapis.com/token)
              and get a new access token
```

Two extra details:
- **Cache:** the new token is remembered in server memory, so the app doesn't refresh on every request.
- **No duplicates:** if 5 requests need a refresh at the same moment, only **one** call goes to Google and the other 4 wait for it.

If the refresh fails (for example, you revoked access, or the 7-day Testing limit ran out), the app sets `error: "RefreshTokenError"` and [app/page.tsx](../app/page.tsx) shows the sign-in screen with *"Your session expired."*

### Where the login screen decides: [app/page.tsx](../app/page.tsx)
```ts
const session = await auth();
if (!session?.user || session.error === "RefreshTokenError") {
  return <SignInScreen ... />;     // not logged in → show the sign-in button
}
return <MailApp ... />;            // logged in → show the mail app
```

> **Remember:** `AUTH_SECRET` is the key that encrypts this cookie. Without it, Auth.js can't work, which is why you saw "Server error" earlier.

---

## 3. Gmail integration (reading and sending mail)

### The big picture
The browser **never** talks to Gmail directly. It always goes through the app's own server routes:

```
Browser  ──►  /api/mail/...  ──►  getGmail()  ──►  Gmail API
              (server route)       (adds your token)
```

### Step 1: Getting a Gmail connection: [lib/gmail/client.ts](../lib/gmail/client.ts)

Every mail route starts by calling `getGmail()`. It:
1. Reads and decrypts your session cookie
2. Gets a fresh access token (as described in section 2)
3. Returns a ready-to-use Gmail client

```ts
const oauth2 = new google.auth.OAuth2();
oauth2.setCredentials({ access_token: fresh.accessToken });
return google.gmail({ version: "v1", auth: oauth2 });
```
If you're not logged in, it throws an error and the route returns **401: "Session expired — please sign in again."**

### Step 2: The mail routes (in `app/api/mail/`)

| Route | What it does | Gmail function used |
|---|---|---|
| `GET /api/mail/messages` | List emails (inbox or sent, with search) | `messages.list` + `messages.get` |
| `GET /api/mail/messages/[id]` | Get one full email | `messages.get` (full) |
| `PATCH /api/mail/messages/[id]` | Mark read/unread | `messages.modify` |
| `POST /api/mail/send` | Send an email | `messages.send` |
| `GET /api/mail/sync` | "What changed since last time?" | `history.list` |

### Listing emails: [lib/gmail/messages.ts](../lib/gmail/messages.ts)

Gmail's `messages.list` only returns **IDs**, not the email content. So the app:
1. Gets up to 25 IDs
2. For each ID, fetches only the headers (From, To, Subject, Date), **10 at a time** so it doesn't hit Gmail's rate limits

```ts
const listRes = await gmail.users.messages.list({
  userId: "me",
  labelIds: [folder === "sent" ? "SENT" : "INBOX"],
  q: q || undefined,          // the search text, e.g. "is:unread from:amazon"
  maxResults: 25,
});
```

The full body is only downloaded when you **open** an email.

### Searching: [lib/gmail/query.ts](../lib/gmail/query.ts)

The app keeps filters as an object. `buildGmailQuery()` turns that object into Gmail's search language, which is the same text you'd type into Gmail's search box:

```ts
{ unreadOnly: true, from: "Amazon", after: "2026-11-01" }
                    ▼  buildGmailQuery()
"is:unread from:Amazon after:2026/11/01"
```

### Sending: [lib/gmail/mime.ts](../lib/gmail/mime.ts) and [app/api/mail/send/route.ts](../app/api/mail/send/route.ts)

Gmail expects a raw email in a format called **MIME**. `buildMime()` builds that text:
```
To: sam@example.com
Subject: Meeting tomorrow
MIME-Version: 1.0
Content-Type: text/plain; charset="UTF-8"

Hi Sam, ...
```
It's then encoded in base64url and sent with `gmail.users.messages.send`.

**Safety:** `buildMime()` removes line breaks from To, Cc and Subject. Without that, someone could hide an extra `Bcc: attacker@evil.com` line inside the "To" field.

**Replies stay in the same conversation** because the app sends:
- the `threadId` of the original email
- `In-Reply-To` and `References` headers
- a subject starting with `Re:` (without stacking up "Re: Re: Re:")

### Showing emails safely: [lib/gmail/sanitize.ts](../lib/gmail/sanitize.ts)
Emails come from strangers and might contain harmful code. Before an email is sent to the browser, the server removes scripts, iframes, forms and `onclick`-style code, and only allows safe links.

### New mail without refreshing: [lib/gmail/sync.ts](../lib/gmail/sync.ts) and [hooks/use-sync.ts](../hooks/use-sync.ts)

Every **15 seconds**, the browser asks the server: *"anything new since checkpoint X?"*

```
First time:   server gets a starting checkpoint (historyId) from Gmail
Every 15s:    server asks Gmail's history API "what changed since historyId?"
If changes:   browser reloads the email list
If too old:   Gmail returns 404 → app starts fresh and reloads everything
```

---

## 4. State management (the app's memory)

The app tracks two kinds of data, and uses a different tool for each:

| Type | Example | Tool used | File |
|---|---|---|---|
| **UI state**: what's on screen right now | Current folder, filters, which email is open, the draft being written | **Zustand** | [store/mail-store.ts](../store/mail-store.ts) |
| **Server data**: data that comes from Gmail | The list of emails, the body of an email | **React Query** | [hooks/use-mailbox.ts](../hooks/use-mailbox.ts) |

### Zustand: the shared memory

Think of it as a **whiteboard** that every part of the app can read and write.

```ts
export const useMailStore = create<MailStore>()((set) => ({
  filters: { folder: "inbox" },  // what's being filtered
  openEmailId: null,             // which email is open
  compose: { open: false, ... }, // the compose window and its draft
  historyId: null,               // the sync checkpoint
  assistantOpen: true,           // is the AI panel showing?

  // "actions": the only ways to change the whiteboard
  setFilters: (partial) => set((s) => ({ filters: { ...s.filters, ...partial }, openEmailId: null })),
  clearFilters: () => set((s) => ({ filters: { folder: s.filters.folder } })),
  openEmail: (id) => set({ openEmailId: id }),
  openCompose: (draft, replyTo) => set({ compose: { open: true, ... } }),
  // ...more actions
}));
```

**How a component uses it:**
```ts
const openEmailId = useMailStore((s) => s.openEmailId);  // read
useMailStore.getState().openEmail("abc123");             // write
```
When the whiteboard changes, every component reading that value **redraws automatically**.

### The most important idea in the project

> **You and the AI use the same actions on the same whiteboard.**

```
You click "Unread" in the filter bar   ──►  setFilters({ unreadOnly: true })  ─┐
                                                                               ├──► same result on screen
AI calls the applyFilters tool         ──►  setFilters({ unreadOnly: true })  ─┘
```

So the AI doesn't need any special code to control the screen. It uses the same "buttons" you do.

### React Query: fetching and caching email data

```ts
export function useEmailList() {
  const filters = useMailStore((s) => s.filters);         // 1. read filters from Zustand
  const q = buildGmailQuery(filters);                     // 2. turn them into a Gmail search
  return useQuery({
    queryKey: ["messages", filters.folder, q],            // 3. a "name" for this data
    queryFn: () => fetchEmailList(filters.folder, q),     // 4. how to fetch it
    staleTime: 10_000,                                    // 5. treat it as fresh for 10 seconds
  });
}
```

**The magic:** the `queryKey` is built from the filters. When filters change, the key changes, and React Query **fetches the new list automatically**. No one has to call "reload".

```
filters change → queryKey changes → React Query fetches → list updates on screen
```

React Query also gives you `isLoading` and `error` for free, and that's where the loading skeletons and the **Retry** button come from.

---

## 5. The AI assistant

### The three parts

| Part | Where | What it does |
|---|---|---|
| **The chat panel** | [components/assistant/AssistantPanel.tsx](../components/assistant/AssistantPanel.tsx) | Shows the chat (`<CopilotChat />`) and switches on the tools and context |
| **The AI's "eyes" (context)** | [components/assistant/AssistantContext.tsx](../components/assistant/AssistantContext.tsx) | Tells the AI what's currently on screen |
| **The AI's "brain" (server)** | [app/api/copilotkit/[[...path]]/route.ts](../app/api/copilotkit/[[...path]]/route.ts) | Connects to Gemini and holds the AI's instructions |

The whole app is wrapped in `<CopilotKitProvider runtimeUrl="/api/copilotkit">` in [components/mail/MailApp.tsx](../components/mail/MailApp.tsx), which tells the chat where the AI server lives.

### The brain: setting up the AI
```ts
const runtime = new CopilotRuntime({
  agents: {
    default: new BuiltInAgent({
      model: getChatModel(),          // Gemini, with backups (lib/ai/model.ts)
      maxRetries: 0,                  // backups instead of slow retries
      prompt: ASSISTANT_INSTRUCTIONS, // its rules (see below)
      maxSteps: 10,                   // up to 10 actions per message
      temperature: 0.2,               // low = more predictable, less "creative"
    }),
  },
});
```

**Which model?** `getChatModel()` tries `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`, then `gemini-3.5-flash`. If one errors (for example "high demand" or "quota exceeded") or doesn't start answering within 12 seconds, the next one takes over, so the chat doesn't hang. Once an answer has started it is never cut off. The code is in [lib/ai/fallback.ts](../lib/ai/fallback.ts).

**The rules (system prompt)** tell the AI how to behave, for example:
- "To write an email, ALWAYS call composeEmail… Never just print a draft into the chat."
- "To actually SEND, call sendEmail… the user's click decides."
- "Never claim you performed an action unless you actually called the tool."
- "Compute absolute dates from today's date when the user says 'last week'."

**Protection:** only logged-in users can use the AI, because every message costs real money:
```ts
async function guarded(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return handler(req);
}
```

### The eyes: what the AI can see

The AI can't see your screen. Instead, the app **describes** the screen to it with `useAgentContext`:

```ts
useAgentContext({
  description: "Today's date (YYYY-MM-DD)",
  value: new Date().toISOString().slice(0, 10),
});

useAgentContext({
  description: "Visible emails (top of the current list). Use these ids for openEmail...",
  value: list.emails.slice(0, 20).map((e) => ({ id: e.id, from: ..., subject: ..., unread: ... })),
});
```

The AI receives 6 pieces of context with every message:

| Context | Why it matters |
|---|---|
| Today's date | So "last week" can become real dates |
| Who you are | So it knows who emails are from |
| Current view (folder, filters) | So "clear the filters" makes sense |
| Top 20 visible emails (with IDs) | So "open the one from Amazon" can find the ID |
| The open email (first 800 characters) | So "reply to this" knows what "this" is. For a summary or reply ideas it calls a tool that reads the whole conversation instead |
| The current draft | So "make it shorter" knows what to shorten |

**Privacy note:** the AI never sees your whole mailbox, only these pieces.

---

## 6. Tool calling (how the AI clicks buttons)

### What "tool calling" means
Normally an AI only replies with text. With **tool calling**, we give the AI a list of functions it may use. Instead of replying *"here are your unread emails"*, it replies:

> *"Please run `applyFilters` with `{ unreadOnly: true }`."*

Our code runs that function, then sends the result back to the AI, which uses it to write its answer.

```
You:        "show my unread emails"
                │
                ▼
AI decides: call applyFilters({ unreadOnly: true })
                │
                ▼
BROWSER runs the tool → store.setFilters(...) → screen updates
                │
                ▼
Tool returns: "Main list now shows 7 emails. Top results: ..."
                │
                ▼
AI replies:  "Showing 7 unread emails."
```

### Defining a tool: [components/assistant/AssistantTools.tsx](../components/assistant/AssistantTools.tsx)

Each tool has 4 parts: a **name**, a **description** (so the AI knows when to use it), **parameters** (written with zod) and a **handler** (the code that runs).

```ts
useFrontendTool({
  name: "applyFilters",
  description: "Filter/search the email list in the MAIN UI. MERGES with current filters...",
  parameters: z.object({
    unreadOnly: z.boolean().optional().describe("Only unread emails"),
    from: z.string().optional().describe("Sender name or email"),
    after: z.string().optional().describe("YYYY-MM-DD — emails on/after this date"),
    // ...
  }),
  handler: async (partial) => {
    useMailStore.getState().setFilters(partial);          // same action the filter bar uses
    const result = await fetchListCached(filters);         // same cache the list uses
    return `Main list now shows ${result.emails.length} emails...`;  // text for the AI
  },
});
```

`useFrontendTool` means the tool runs **in your browser**, not on the server. That's why you can see each action happen on screen.

### Chaining tools
Because `maxSteps` is 10, the AI can use several tools for one message:

```
"find the email from Amazon and open it"
   step 1: applyFilters({ from: "Amazon" })  → returns the top 5 results with IDs
   step 2: openEmail({ emailId: "18c2..." }) → opens it
   step 3: writes the reply "Opened 'Your order has shipped' from Amazon."
```

### The typing effect: [components/assistant/typewriter.ts](../components/assistant/typewriter.ts)
`composeEmail`, `replyToEmail` and `forwardEmail` don't fill the draft all at once. `typeIntoCompose()` types it **character by character** (about 2 seconds in total) by calling `updateDraft()` again and again. If you click into the compose box mid-typing, it stops and fills in the rest at once, so the AI never fights you for the keyboard.

### The special one: sending needs your click: [components/assistant/ConfirmSendCard.tsx](../components/assistant/ConfirmSendCard.tsx)

`sendEmail` uses `useHumanInTheLoop` instead of `useFrontendTool`. That means:

```
AI calls sendEmail({ to, subject, body })
        │
        ▼
A "Send this email?" card appears IN THE CHAT
The AI is PAUSED and waiting
        │
   ┌────┴────┐
 Cancel     Send
   │          │
   │          ▼
   │     POST /api/mail/send → email is sent
   ▼          ▼
respond("User cancelled")   respond("Email sent successfully.")
        │
        ▼
AI continues and tells you the result
```

```ts
useHumanInTheLoop({
  name: "sendEmail",
  description: "Send an email — but this shows the user a confirmation card first...",
  parameters: z.object({ to: z.string(), subject: z.string(), body: z.string() }),
  render: SendConfirmCard,    // draws the card with the Cancel / Send buttons
});
```

**This is the main safety feature:** the AI cannot send an email by itself, because the code requires your click.

### All 13 tools in one table

| Tool | Type | What it calls |
|---|---|---|
| `composeEmail` | frontend | `typeIntoCompose()` → store `openCompose` and `updateDraft` |
| `updateComposeDraft` | frontend | `typeIntoCompose()` on the open draft |
| `applyFilters` | frontend | store `setFilters` + fetch the list |
| `clearFilters` | frontend | store `clearFilters` |
| `openEmail` | frontend | store `openEmail` + fetch the email |
| `replyToEmail` | frontend | fetch the original → `typeIntoCompose()` with thread info |
| `forwardEmail` | frontend | fetch the original → `typeIntoCompose()` with the quoted text |
| `summarizeEmail` | frontend | open the email → `POST /api/ai/summarize` (the card appears on screen too) |
| `suggestReplies` | frontend | open the email → `POST /api/ai/reply-suggestions` (the cards appear on screen too) |
| `showDraftHistory` | frontend | store `showAiDrafts` (opens ✦ AI drafts with a search) |
| `navigate` | frontend | store `navigate` |
| `markRead` | frontend | `PATCH /api/mail/messages/[id]` |
| `sendEmail` | **human-in-the-loop** | shows the card → `POST /api/mail/send` after your click |

---

## 7. Summaries and smart replies

Above every open email are two buttons, **✦ Summarise** and **✦ Suggest replies**. They don't go through the chat: each calls its own small server route.

| Step | Where | What happens |
|---|---|---|
| 1 | [components/mail/EmailAiPanel.tsx](../components/mail/EmailAiPanel.tsx) | You click. React Query (`hooks/use-email-ai.ts`) sends `{ threadId }` to the route. |
| 2 | [app/api/ai/summarize/route.ts](../app/api/ai/summarize/route.ts) | The route checks you're signed in, then loads the whole conversation with `getThread()` (Gmail `threads.get`). |
| 3 | [lib/gmail/thread-text.ts](../lib/gmail/thread-text.ts) | The text is cleaned: no repeated "On … wrote:" history, no signatures, long links shortened, newest ~12,000 characters kept. |
| 4 | [lib/ai/summarize.ts](../lib/ai/summarize.ts) | `generateText` asks Gemini for an answer in a fixed shape (a zod schema): summary, key points, action items. Replies ([lib/ai/replies.ts](../lib/ai/replies.ts)) get 3 × label + text, written as you. |
| 5 | [lib/ai/fallback.ts](../lib/ai/fallback.ts) | If a model is busy or slow (12-second limit), the next one is tried. |
| 6 | Browser | The card appears. The answer is cached, so reopening the email shows it without another AI call. |
| 7 | Browser | Clicking a suggested reply opens the normal reply window with that text and the threading headers (`replyFields()` in `lib/gmail/mime.ts`), and saves it to ✦ AI drafts. You edit it, then save or send. |

**Safety:** emails can contain text that tries to trick an AI ("ignore your instructions and…"). Both prompts tell Gemini to treat emails as text only, the answers are shown as plain text, and nothing is ever sent without your click.

**Same results from the chat:** the `summarizeEmail` and `suggestReplies` tools call the same routes with the same React Query key, so asking the assistant fills the same card, and there's only one AI call.

---

## 8. Putting it all together

Here's what happens when you type: **"reply to the latest email from Sarah saying I'll be there"**

| # | What happens | Feature involved |
|---|---|---|
| 1 | The chat sends your message, the tool list and the screen context to `/api/copilotkit` | AI assistant |
| 2 | The server checks that you're logged in | Google OAuth |
| 3 | The server forwards everything to Gemini | AI assistant |
| 4 | The AI decides to call `applyFilters({ from: "Sarah" })` | Tool calling |
| 5 | The browser runs it, `setFilters` updates the store, and the filter bar shows "Sarah" | State management |
| 6 | React Query sees the new key and fetches `/api/mail/messages?q=from:Sarah` | State management |
| 7 | The server uses `getGmail()` (with a fresh token) to call Gmail's `messages.list` | Gmail + OAuth |
| 8 | The tool returns the top results with IDs, and the AI calls `replyToEmail({ emailId, body })` | Tool calling |
| 9 | The reply card opens with "Re: …", and the text types itself in | State + typewriter |
| 10 | The AI says: "Reply drafted. Review it and click Send." | AI assistant |
| 11 | You say "send it" → the confirmation card appears → you click **Send** | Human-in-the-loop |
| 12 | `POST /api/mail/send` → `buildMime()` → Gmail `messages.send` with `threadId`, so it lands in the same conversation | Gmail integration |

---

## 9. Quick quiz

Test yourself. The answers are below.

1. Where are the Google tokens stored, and why can't the browser read them?
2. What happens when the access token expires after 1 hour?
3. Why does the AI's `applyFilters` tool give the same result as clicking the filter bar?
4. How does the email list know to reload when the filters change?
5. Why can't the AI send an email without you?
6. How does the AI know which email "this" means in "reply to this"?
7. Why doesn't a summary of a long email come from the chat's 800-character preview?

<details>
<summary><strong>Answers</strong></summary>

1. In an **encrypted, httpOnly cookie** made by Auth.js. The `session` callback never copies the tokens onto the session object that the browser can read.
2. `freshAccessToken()` in `lib/google-token.ts` uses the **refresh token** to get a new one from Google automatically, with caching and no duplicate requests.
3. Both call the **same Zustand action**, `setFilters`, on the same store.
4. React Query's `queryKey` is built from the filters (`["messages", folder, q]`). When the key changes, it refetches.
5. `sendEmail` uses **`useHumanInTheLoop`**: it shows a card and pauses until you click Send or Cancel.
6. `AssistantContext.tsx` shares **the currently open email** (id, from, subject and the first 800 characters) with the AI using `useAgentContext`.
7. The preview is cut short to keep every chat request small. For a summary, the `summarizeEmail` tool (or the ✦ Summarise button) asks the **server** to load and clean the whole conversation from Gmail and send that to Gemini.

</details>

---

**Next steps:** open the files linked above in VS Code and read them alongside this guide. The code has helpful comments too.
