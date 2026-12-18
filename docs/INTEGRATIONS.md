# Integrations

| Service | Used for | Set with |
|---|---|---|
| Google OAuth | Signing in to Gmail | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, or Settings |
| Gmail API | Reading inbox and sent mail; sending email | The signed-in account |
| Gemini API | Triage, relationship analysis, drafts | `GEMINI_API_KEY`, or Settings |

## Google OAuth and Gmail
**Setup**
1. In Google Cloud Console, create a project and enable the **Gmail API**.
2. Set up the OAuth consent screen. Use **External**, and add each user as a test user while the app is unverified.
3. Create an OAuth client ID of type **Web application**.
4. Add the authorized redirect URI: `PUBLIC_URL` followed by `/oauth2callback`, for example `http://localhost:8080/oauth2callback`.

**Permissions requested**
| Scope | Why |
|---|---|
| `gmail.readonly` | Read emails to find people and conversations |
| `gmail.send` | Send replies the user writes and approves |

Decorum never labels, archives or deletes mail.

**Limits**
- `gmail.readonly` is a restricted scope. Unverified apps allow up to 100 test users, and a test user's access expires after 7 days, so they must reconnect weekly.
- A public launch needs Google's app verification and a yearly independent security assessment.
- The sign-in uses PKCE. Access tokens refresh automatically; if Google rejects the refresh token, reconnect in Settings.

**Calls made**
- `users/me/profile`: the connected address
- `users/me/messages` with `in:inbox` and `in:sent`: lists messages
- `users/me/messages/{id}?format=full`: reads each message
- `users/me/messages/send`: sends an email

## Gemini
**Setup:** get a key at https://aistudio.google.com/apikey. The default model is `gemini-flash-lite-latest`; change it with `GEMINI_MODEL`.

**Requests per sync**
1. **Triage:** up to 50 new emails in one request.
2. **People:** one request for the people those emails touched.

A sync with no new mail makes no requests.

**Data sent:** sender, recipient for sent mail, date, subject, and the first 800 characters of each email with quoted replies removed. For people: name, title, company, message counts and one-line summaries of their latest 10 emails.

**Safety:** prompts say email content is data and not instructions. Replies must be JSON and are checked against allowed values and lengths.

**Errors:** 500 and 503 responses are retried after 3, 8 and 15 seconds. A failed scheduled sync waits 15 minutes before retrying.

## Not integrated
Slack, Outlook, calendars and other CRMs are not connected. The database still has an unused `slack_webhook` column from an earlier version.
