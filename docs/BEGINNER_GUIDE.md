# AI Mail Copilot: A Beginner's Guide

This guide explains the project in plain words. You don't need to know anything about it beforehand.

---

## 1. What is this app?

It's a **Gmail app that runs in your browser and has an AI assistant built in.**

- On the left you see your emails, as you would in Gmail.
- On the right there's a chat box called the **Assistant**.
- You type what you want in normal English, and the assistant **does it in the app while you watch**.

**Examples:**

| You type | What happens |
|---|---|
| "show me my unread emails" | The "Unread" filter turns on and the list changes |
| "open the latest email from Amazon" | That email opens |
| "write an email to sam@example.com about tomorrow's meeting" | A new email window opens and the AI types the email |
| "send it" | A **"Send this email?"** box appears. **Nothing is sent until you click Send.** |

The AI can't delete your emails and can't send anything without your click.

---

## 2. The main pieces (in simple terms)

Think of the app as a restaurant:

| Piece | Restaurant analogy | What it really is |
|---|---|---|
| **The screen you see** | The dining room | The website (built with **React** and **Next.js**) |
| **The server** | The kitchen | Code that runs on your computer or on Vercel, talks to Gmail and to the AI, and keeps your secrets safe |
| **Gmail** | The food supplier | Google's Gmail API, where your real emails live |
| **Gemini** | The chef's helper | The AI model (Gemini 3.5 Flash-Lite, with backup models if it's busy) that reads your request, decides which steps to take, and writes summaries and reply ideas |
| **Google sign-in** | The door key | Lets the app read your Gmail with your permission |

### How one request flows

```
You type "show unread emails"
        │
        ▼
Chat box sends it to the server
        │
        ▼
Server asks the AI (Gemini): "what should I do?"
        │
        ▼
AI answers: "turn on the Unread filter"
        │
        ▼
Your browser turns on the Unread filter (the same thing a click would do)
        │
        ▼
App asks Gmail for unread emails, and the list updates
```

**The key idea:** the AI doesn't have special powers. It presses the same "buttons" in the app that you can press yourself.

---

## 3. Where things are in the code

You don't need to read everything. These are the important folders:

```
ai-mail-copilot/
├── app/                  ← Pages and server code
│   ├── page.tsx          ← The main page (sign-in screen or the mail app)
│   └── api/              ← Server "endpoints" the browser calls
│       ├── auth/         ← Google sign-in
│       ├── copilotkit/   ← Talks to the AI (Gemini) for the chat
│       ├── ai/           ← Email summaries and smart replies (also Gemini)
│       └── mail/         ← Reads and sends Gmail
│
├── components/           ← The visual parts of the screen
│   ├── mail/             ← Inbox list, email viewer, compose window, filters
│   └── assistant/        ← The AI chat panel and the AI's "tools"
│
├── store/mail-store.ts   ← The app's memory: which folder, filters, open email, draft
├── hooks/                ← Code that fetches emails and checks for new mail every 15 seconds
├── lib/gmail/            ← Helper code for talking to Gmail
├── lib/ai/               ← AI helpers: which models to use, summary and reply instructions
├── tests/                ← Automatic tests
├── auth.ts               ← Google sign-in settings
└── .env.local            ← YOUR SECRET KEYS (never share or upload this)
```

### Three files to read first

1. **[store/mail-store.ts](../store/mail-store.ts)**: the app's shared memory. You and the AI both change things here.
2. **[components/assistant/AssistantTools.tsx](../components/assistant/AssistantTools.tsx)**: the list of things the AI is allowed to do.
3. **[app/api/copilotkit/[[...path]]/route.ts](../app/api/copilotkit/[[...path]]/route.ts)**: where the AI model and its instructions are set up.

---

## 4. What the AI is allowed to do

The AI has exactly **13 tools** and nothing else:

| Tool | What it does |
|---|---|
| `composeEmail` | Opens a new email and types it |
| `updateComposeDraft` | Edits the email that's being written |
| `applyFilters` | Filters the inbox (unread, from someone, dates, and so on) |
| `clearFilters` | Removes all filters |
| `openEmail` | Opens an email |
| `replyToEmail` | Starts a reply |
| `forwardEmail` | Starts a forward |
| `summarizeEmail` | Summarises the whole conversation (the summary also appears above the email) |
| `suggestReplies` | Suggests 3 replies; you can then say "use the second one" |
| `showDraftHistory` | Opens ✦ AI drafts, your history of AI-written drafts |
| `navigate` | Switches between Inbox and Sent |
| `markRead` | Marks emails as read or unread |
| `sendEmail` | Asks **you** to confirm, and only sends after you click |

**Two buttons do AI work without the chat:** above every open email, **✦ Summarise** gives a short summary and a to-do list, and **✦ Suggest replies** gives 3 replies. Picking a reply only opens it in the reply window, so you can edit it before you save or send it.

---

## 5. How to run it on your computer

### Step 1: Install the tools (one time)
- Install **Node.js** (version 20 or newer) from [nodejs.org](https://nodejs.org).
- In the project folder, run:
  ```
  npm install
  ```

### Step 2: Get your secret keys
The app needs 4 values in the file **`.env.local`**:

| Key | What it's for | Where to get it |
|---|---|---|
| `AUTH_SECRET` | Locks your login cookie | Any long random text, or run `npx auth secret` |
| `AUTH_GOOGLE_ID` | Lets the app use Google sign-in | Google Cloud (see Step 3) |
| `AUTH_GOOGLE_SECRET` | Same as above | Google Cloud (see Step 3) |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Optional: saves the history of AI-written drafts | Firebase console, service account key (see "AI draft history" in the README) |
| `GOOGLE_API_KEY` | Lets the app use the AI (Gemini) | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) (free tier available). Paste the whole key exactly as shown. |

### Step 3: Set up Google (one time, about 10 minutes)
1. Go to [console.cloud.google.com](https://console.cloud.google.com) and **create a project**.
2. Go to **APIs & Services → Library**, search for **Gmail API**, and click **Enable**.
3. Go to the **OAuth consent screen**:
   - Choose **External**
   - Leave it in **Testing**
   - Add **your own Gmail address** as a **Test user**
4. Go to **Credentials → Create credentials → OAuth client ID → Web application** and set:
   - **Authorized JavaScript origin:** `http://localhost:3000`
   - **Authorized redirect URI:** `http://localhost:3000/api/auth/callback/google`
5. Copy the **Client ID** and **Client secret** into `.env.local`.

### Step 4: Start the app
```
npm run dev
```
Open **http://localhost:3000** in your browser and sign in with the Gmail account you added as a test user.

Google will warn that the app is **"unverified"**. That's normal for your own test app. Click **Continue**.

---

## 6. Common problems

| Problem | Cause | Fix |
|---|---|---|
| **"Server error"** when signing in | `AUTH_SECRET` is missing | Make sure `.env.local` exists and `AUTH_SECRET=` has a value |
| **"redirect_uri_mismatch"** | The Google redirect URI is wrong | It must be exactly `http://localhost:3000/api/auth/callback/google` |
| **"Access blocked"** or "not a test user" | Your email isn't on the test list | Add it under **OAuth consent screen → Test users** |
| **The assistant doesn't reply** / "API key not valid" | `GOOGLE_API_KEY` is missing or wrong | Create a new key in Google AI Studio, paste it with nothing extra, restart `npm run dev` |
| **"The AI service is busy right now"** or the assistant is slow | Google's Gemini models are overloaded, or the free daily limit is used up | The app already switches between 3 models; wait a minute and click **Try again**. For heavy use, enable billing on the AI Studio key |
| **"Another next dev server is already running"** | The app is already running | Use the one that's already open, or close it first |
| **Logged out after about 7 days** | Google Testing mode expires logins | Just sign in again |
| **A change to `.env.local` doesn't take effect** | The server didn't reload | Stop it (Ctrl + C) and run `npm run dev` again |

---

## 7. Useful commands

| Command | What it does |
|---|---|
| `npm install` | Downloads everything the project needs |
| `npm run dev` | Starts the app at http://localhost:3000 |
| `npm test` | Runs the automatic tests |
| `npm run lint` | Checks the code for mistakes |
| `npm run build` | Builds the final version for deployment |

---

## 8. Words you'll see

| Word | Meaning |
|---|---|
| **Next.js** | The framework that runs both the website and the server code |
| **React** | The library used to build the screens |
| **API** | A way for programs to talk to each other (for example, the app talking to Gmail) |
| **OAuth** | The "Sign in with Google" system: you give permission without sharing your password |
| **Environment variables (`.env.local`)** | Secret settings and keys, kept out of the code |
| **CopilotKit** | The library that connects the AI chat to the app |
| **Tool** | One action the AI is allowed to perform |
| **Store (Zustand)** | The app's shared memory of what's on screen |
| **React Query** | Fetches emails and remembers them so they load quickly |

---

## 9. Want more detail?

- **[HOW_IT_WORKS.md](HOW_IT_WORKS.md)** explains each feature in depth (Google OAuth, Gmail integration, state management, the AI assistant and tool calling), with real code examples.
- The main [README.md](../README.md) has the full technical reference: architecture, security, design decisions, and every file.
