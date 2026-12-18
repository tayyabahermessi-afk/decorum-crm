# Architecture

```
Browser (public/) ──HTTP──► server.js (Express)
                              ├─► Gmail API      read inbox and sent mail, send email
                              ├─► Gemini API     triage emails, assess people (lib/ai.js)
                              └─► SQLite         $DATA_DIR/app.db
```

## Sync
1. Fetch the newest inbox messages and the 10 latest sent emails.
2. Drop excluded senders.
3. Send emails never seen before to Gemini in one request (`triageEmails`). Each email gets a category (action, reply, wait, fyi, noise), urgency, due date, next step, one-line summary, topics, and the person who signed it, or null if automated.
4. File each email under that person (`fileMessage`). Automated mail and spam are never filed.
5. Recount each person's stats and merge first-name-only people into a matching full name (`refreshPeopleStats`).
6. Send changed people to Gemini in a second request (`assessPeople`) for summary, category, importance, health, reasons and a draft email.

Syncs run in the background: the page starts one and checks `/api/run/status`.

## Storage
| Table | Holds |
|---|---|
| `settings` | One row: Gmail tokens, OAuth state, schedule, last run |
| `triaged` | Every email Gemini has seen, so none is sent twice |
| `people` | One row per person: name, title, company, addresses, AI fields and the user's own choices |
| `person_messages` | Emails filed under a person, with direction and open-loop state |
| `kv` | Gemini key if entered in Settings, categories, signature, excluded senders, AI status |

`contacts` and `contact_messages` are from an earlier version and are no longer used.

## Code map
| File | Role |
|---|---|
| `server.js` | Routes, Gmail and OAuth, sync, scheduling, sending |
| `lib/ai.js` | Gemini calls and prompts, with retries and validation |
| `lib/text.js` | Quoted-reply stripping and sender parsing |
| `lib/rules.js` | Fixed tag rules, used when the AI has not tagged an email yet |
| `lib/sample-data.js` | Sample people for "Try with sample data" |
| `lib/dryrun-data.js` | The 25 test emails for the dry run |
| `public/` | The single-page interface: `index.html`, `app.js`, `app.css` |

## API
| Method and path | Purpose |
|---|---|
| `GET /api/settings`, `POST /api/settings` | Read and change settings |
| `POST /api/gmail/auth-url`, `GET /oauth2callback`, `POST /api/gmail/disconnect` | Google sign-in |
| `POST /api/run`, `GET /api/run/status` | Sync now |
| `POST /api/network/scan`, `GET /api/network/status` | Read older emails |
| `GET /api/network`, `GET /api/network/:id` | People and one person |
| `POST /api/network/:id/loops` | Mark an open loop done |
| `POST /api/network/:id/send` | Send an email |
| `GET /api/emails`, `GET /api/emails/:msgId` | Conversations |
| `POST /api/ai/test` | Check the Gemini key |
| `GET /api/export.csv`, `POST /api/data/delete` | Export or delete data |
| `POST /api/demo`, `POST /api/demo/clear` | Sample data |
| `POST /api/dryrun`, `GET /api/dryrun/status` | Dry run |
| `GET /healthz` | Health check |
