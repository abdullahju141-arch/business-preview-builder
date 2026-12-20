# Business Preview Builder

Turns any small business website into a **personal preview** on its own link in about two minutes:

- an **AI assistant** trained on the business's own website, which answers questions and takes bookings by **chat or voice** (Gemini, with a demo calendar based on their opening hours)
- a short **website check** with plain-language ideas (mobile, online booking, after-hours help, enquiry form, speed and more)

Built to open conversations with business owners: send the link and they try their own assistant.

## How it works

1. In `/admin`, paste a business website and pick its niche (or let the AI detect it).
2. The reader fetches the homepage and up to 14 of the most useful pages (services, prices, hours, team, contact, booking), respecting `robots.txt`. Private and internal addresses are blocked.
3. Gemini extracts a business profile **only from what the pages say** (no invented prices or hours).
4. You review and edit the profile, untick any website findings you don't want to show, then publish.
5. The preview at `/p/<slug>` is branded with the business's name and colour. You get an alert when the owner opens it.

Niches: dental and medical clinics, salons and spas, gyms, restaurants and cafés, real estate, home services, shops, law and accounting firms, and a general template. Each has its own assistant role, tools (bookings, table reservations with party size, quote requests) and safety rules.

Previews are labelled as demos made from public information, are hidden from search engines, keep bookings in a demo calendar only, and expire after 14 days.

## Stack

Node.js (no framework), MongoDB (Mongoose) or an in-memory store, Gemini (`generateContent` with function calling for chat, Gemini Live over WebSocket for voice), Cheerio for HTML parsing, plain HTML/CSS/JS front end.

## Run locally

```bash
npm install
cp .env.example .env   # add GEMINI_API_KEY and an ADMIN_PASSWORD
npm start              # http://localhost:3000/admin
npm test
```

Without `MONGODB_URI` the app keeps data in memory.

## Environment

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Google AI Studio key (chat, profile building and voice) |
| `ADMIN_PASSWORD`, `JWT_SECRET` | Admin login (required in production) |
| `MONGODB_URI`, `MONGODB_DB` | Database (default database name `previewbuilder`) |
| `PUBLIC_URL` | Your live address, used in admin links |
| `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_LINKEDIN`, `OWNER_FIVERR` | Shown on every preview |
| `ALERT_WEBHOOK_URL` | Optional Discord or Slack webhook for "preview opened" and demo booking alerts |
| `GEMINI_TEXT_MODEL`, `GEMINI_LIVE_MODEL`, `GEMINI_VOICE` | Model overrides |
| `PREVIEW_DAYS`, `MAX_PAGES` | Preview lifetime (14) and pages read per site (15) |

Built by Muhammad Abdullah.
