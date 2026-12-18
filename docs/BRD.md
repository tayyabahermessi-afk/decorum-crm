# Business requirements: Decorum

## Problem
Professionals lose track of their network. Contacts and conversations are scattered across old emails, so they search past threads to remember who someone is, what was discussed, or when they last spoke. They don't want to maintain another database by hand.

## Goal
Turn one Gmail connection into a relationship CRM that stays current by itself. It shows who matters, what each relationship is about, and what to do next.

## Users
| User | Need |
|---|---|
| **Executive or founder** (primary) | A quick view of which important relationships need attention |
| **Assistant or chief of staff** | Follow up on someone's behalf. Not supported yet: the app has one user and no login |

## Value
- No data entry: contacts, titles and companies come from email signatures.
- Key relationships are visible at a glance, grouped by category and importance.
- Each relationship gets a plain-language summary and a suggested next step.
- Replies are drafted, edited and sent without leaving the app.
- The AI runs on Gemini's free tier.

## Success measures
| Measure | Target |
|---|---|
| Time to first useful contact list after connecting Gmail | Under 5 minutes |
| Contacts that are real people the user knows | At least 9 in 10 |
| Newsletters, receipts and no-reply senders shown as contacts | None |
| Typing needed to get a working contact list | None |

## Scope
| In | Out |
|---|---|
| Gmail, one account | Outlook and other providers |
| Reading mail, and sending only when the user presses Send | Labelling, archiving or deleting mail |
| AI summaries, categories and drafts | Sales pipelines, deals, bulk email |
| One user per installation | Teams, shared access, assistants |

## Constraints
- Needs a Google OAuth client and a Gemini API key.
- Gmail access uses restricted Google permissions. More than 100 users requires Google's verification and a yearly security assessment.
- Email text is sent to Google's Gemini API for analysis.

## Risks
| Risk | Mitigation |
|---|---|
| AI puts someone in the wrong category | The user's own choice always wins over the AI's |
| An email tells the AI to do something | Prompts treat email as data, and replies are validated as JSON |
| An email is sent by mistake | Sending needs a button press, with an optional 10-second undo |
| Free-tier AI limits | At most 50 emails per AI request, results cached, retries with waits |
| Anyone reaching the app's address sees the data | Run it locally or behind a login (see the README) |
