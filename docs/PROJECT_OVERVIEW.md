# Project overview (the 5-minute version)

A short map of how Mail Copilot works and where the AI fits in. For the full walkthrough see [HOW_IT_WORKS.md](HOW_IT_WORKS.md).

## The one idea

**The AI drives the interface. It never touches Gmail.**

You ask for something in words (typed or spoken). Gemini picks an *app action* such as "apply these filters" or "open this email". That action runs **in your browser** and changes the UI state. The app's ordinary code then fetches the mail from Gmail. You see the screen change, which is the point.

## One request, start to finish

Example: *"show unread emails from Sarah"*

| # | Where | What happens |
|---|---|---|
| 1 | Browser | You type or speak. Voice uses the browser's built-in speech recognition, so no extra API is needed. |
| 2 | Browser → server | The chat panel (CopilotKit) sends your message **plus context**: today's date, current filters, the 20 visible emails (snippets only) and the open email. |
| 3 | Server → Gemini | `/api/copilotkit` sends the system prompt, the tool list and the context to **Gemini 3.5 Flash**. |
| 4 | Gemini → server | Gemini replies with a **tool call**: `applyFilters({ from: "Sarah", unreadOnly: true })`. |
| 5 | Server → browser | CopilotKit streams the tool call to the browser, where the matching handler runs. |
| 6 | Browser | The handler updates the UI state (Zustand store): the filters change. |
| 7 | Browser | React Query notices the new filters and fetches again. |
| 8 | Browser → server | `GET /api/mail/messages?q=from:Sarah is:unread` |
| 9 | Server → Gmail | The server calls the Gmail API with your OAuth token (kept in an encrypted cookie) and returns the emails. The list redraws, and Gemini says "Showing 4 unread emails from Sarah." |

## Where the AI is, and where it isn't

**AI**
- **The model:** Gemini 3.5 Flash, run by CopilotKit's `BuiltInAgent` on the server. It runs at temperature 0.2 with up to 10 steps per request. See `app/api/copilotkit/[[...path]]/route.ts`.
- **The rules:** a system prompt in the same file. It says which tool to use when, never to send without confirmation, and never to claim an action it didn't take.
- **The hands (tools):** 10 tools in `components/assistant/AssistantTools.tsx`: `applyFilters`, `clearFilters`, `openEmail`, `navigate`, `markRead`, `composeEmail`, `updateComposeDraft`, `replyToEmail`, `forwardEmail`, plus `sendEmail`.
- **The eyes (context):** `components/assistant/AssistantContext.tsx` sends what is on screen with every request. That is how "reply to this" knows which email you mean.
- **The brakes (human in the loop):** `sendEmail` shows a confirmation card and waits for your click (`ConfirmSendCard.tsx`). The AI cannot send mail on its own.

**Not AI (plain code)**
- Google sign-in and token refresh: `auth.ts`, `lib/google-token.ts`
- Gmail reading, searching, sending and MIME building: `lib/gmail/*`, `app/api/mail/*`
- Turning filters into a Gmail search string: `lib/gmail/query.ts`
- New-mail sync every 15 seconds using Gmail's `historyId`: `hooks/use-sync.ts`, `lib/gmail/sync.ts`
- Voice input and read-aloud: the browser's Web Speech API (`VoiceControl.tsx`), not an LLM

## Why it's built this way

- **Safety:** Gmail tokens and the Gemini key stay on the server. The model only ever sees snippets of what's on screen, and it can't send mail without your click.
- **Visible actions:** tools run in the browser, so every AI action is something you watch happen. Drafts even "type themselves" into the compose box (`typewriter.ts`).
- **Swappable model:** the model is one string (`"google/gemini-3.5-flash"`). Changing it to `openai/…` or `anthropic/…` only needs the matching API key.

## Tech stack

| Layer | Tool |
|---|---|
| App framework | Next.js 16 (React 19, TypeScript), with UI and API in one project |
| AI | CopilotKit (chat UI, tools, context) and Gemini 3.5 Flash |
| Auth | Auth.js v5 with Google OAuth |
| Mail | Gmail API via `googleapis` |
| State | Zustand (UI state) and React Query (server data and caching) |
| Styling | Tailwind CSS 4 |
| Safety | `sanitize-html` for email HTML, `zod` for tool inputs |
| Tests | Vitest (`npm test`) |

## Run it locally

Set these in `.env.local`, then run `npm run dev`:

| Variable | What it's for |
|---|---|
| `AUTH_SECRET` | Encrypts the login cookie (`npx auth secret`) |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth client. The redirect URI is `http://localhost:3000/api/auth/callback/google` |
| `GOOGLE_API_KEY` | Gemini key from aistudio.google.com/apikey |
