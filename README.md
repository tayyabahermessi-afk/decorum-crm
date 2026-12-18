# Decorum

Decorum is a personal network CRM that builds itself from your Gmail. It finds the people you really work with, explains each relationship, and suggests what to do next, so you never maintain a contact list by hand.

## What it does

| Screen | What you see |
|---|---|
| **Home** | People who need you today, each with a suggested email you can edit and send, snooze, or mark not needed |
| **People** | Everyone, filterable by category and importance, with status, last contact and next step |
| **Person** | The relationship summary, emails per month, conversations, open loops, notes, and your own category, importance and keep-in-touch settings |
| **Email** | Conversations with real people, what each one needs, and a suggested reply |
| **Settings** | Gmail, Gemini key, categories, signature, undo send, daily sync, excluded senders, hidden people, CSV export, delete everything |

- **Categories:** Client, Investor, Partner, Advisor, Vendor, Peer. You can rename them and change their descriptions.
- **Importance:** Key, Active, Occasional.
- **Status:** Needs you, Going quiet, Steady.

People are identified by the name they sign with, so several people writing from one address stay separate. Your own category, importance and keep-in-touch choices always win over the AI's.

## Quick start

You need **Node.js 22.5 or newer**; 24 is recommended. Decorum uses Node's built-in SQLite.

```bash
npm install
npm start
```

Open http://localhost:8080 and choose **Try with sample data** to explore without Gmail or an AI key.

On Windows, if PowerShell says running scripts is disabled, type `npm.cmd` instead of `npm`. On a Mac you can double-click `start.command`.

## Use your own email

1. **Gemini key:** get a free key at https://aistudio.google.com/apikey. Paste it in Settings, or set `GEMINI_API_KEY`.
2. **Google OAuth client** (once, in Google Cloud Console):
   - Enable the **Gmail API**.
   - Set up the OAuth consent screen as External, and add yourself as a test user.
   - Create an OAuth client ID of type **Web application**.
   - Add the redirect URI `http://localhost:8080/oauth2callback`. On a server, use `PUBLIC_URL` followed by `/oauth2callback`.
   - Paste the client ID and secret in Settings, or set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
3. Choose **Connect with Google**. The first sync starts by itself. Use **Read older emails** in Settings to add history.

See [.env.example](.env.example) for every setting.

## Before you put it online

Decorum is a **single-user app with no login**. Anyone who can open its address can read your contacts and send email from your Gmail. Run it on your own computer, or put it behind a login your host provides, such as a password-protected proxy or a private network.

## Documentation

| Document | Contents |
|---|---|
| [docs/BRD.md](docs/BRD.md) | Business requirements: problem, users, goals, success measures |
| [docs/PRD.md](docs/PRD.md) | Product requirements: features, screens, acceptance criteria |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it works: sync, AI calls, storage, code map |
| [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) | Gmail, Google OAuth and Gemini: setup, permissions, limits |
| [AGENTS.md](AGENTS.md) | Rules for AI coding assistants working on this repo |
