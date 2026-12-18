# Product requirements: Decorum

## Summary
A web app that connects to one Gmail account, finds the real people in it, and uses Gemini to describe each relationship and suggest the next step. Five screens: Home, People, Person, Email and Settings.

## User flows
**First run**
1. Open the app. Choose **Try with sample data**, or go to Settings.
2. Add a Gemini key and Google OAuth client, unless they are set on the server.
3. Choose **Connect with Google** and approve reading and sending.
4. The first sync reads recent mail and builds the People list.

**Every day**
- If daily sync is on, the app syncs at the chosen time. **Sync now** runs it on demand.
- Home lists who needs the user, with a suggested email for each.

## Features
| # | Feature | Acceptance criteria |
|---|---|---|
| F1 | Connect Gmail | Google sign-in with PKCE; tokens refresh automatically; disconnect revokes access |
| F2 | Sync | Reads the newest inbox mail (up to 200 on Sync now, 50 when scheduled) and the 10 latest sent emails; no email goes to the AI twice |
| F3 | Find people | Automated mail and newsletters never become people; each email is filed under the name it is signed with; "Hamza" from the same address joins "Hamza Raza" |
| F4 | Relationship analysis | Each person gets a 2–4 sentence summary, category, importance (1–5), health (0–100), reasons and a draft email |
| F5 | Home | People who need the user, with Send, Snooze and Not needed |
| F6 | People | Filter by category and importance; shows status, last contact and next step |
| F7 | Person | Summary, emails per month, conversations, open loops, notes, hide, and the user's own settings |
| F8 | Email | Conversations with real people, what each needs, and a reply that sends from the app |
| F9 | Sending | Sends only when Send is pressed; adds the signature; optional 10-second undo |
| F10 | User choices | Category, importance and keep-in-touch set by the user are never replaced by the AI |
| F11 | Settings | Categories, signature, undo, daily sync time and timezone, excluded senders, hidden people |
| F12 | Your data | CSV export; disconnect; delete everything |
| F13 | Sample data | Explore all screens without Gmail or an AI key |
| F14 | Dry run | Sends 25 test emails to your own address, to try the app on realistic mail |

## Non-functional requirements
- **Privacy:** excluded senders are never read; only sender, date, subject and the first 800 characters, with quoted replies removed, go to Gemini.
- **Safety:** prompts treat email as data; AI output is validated; the interface escapes all text.
- **Cost:** Gemini free tier; at most 50 emails per AI request.
- **Reliability:** Gemini 500 and 503 errors are retried 3 times; a failed scheduled sync waits 15 minutes before retrying.
- **Runtime:** Node 22.5 or newer, Express, built-in SQLite.

## Release checklist
- [ ] Sample data loads 11 people and every screen works
- [ ] A real sync lists real people with titles and companies from signatures
- [ ] No newsletter or no-reply sender appears in People
- [ ] Changing a category survives the next sync
- [ ] Send delivers one email, and Undo stops it within 10 seconds
- [ ] A second sync with no new mail makes no AI calls
- [ ] Works on a phone-sized screen with no console errors

## Known gaps
- No login, and one user per installation.
- Replies go to the person's first saved address, as new emails rather than replies in the same thread.
- Older code paths for a morning summary and Slack remain in the database schema but are unused.
- The default timezone for daily sync is Asia/Karachi; change it in Settings.
