# Vishwas: no surprises with your money

A hackathon prototype for the **Paytm Build for India AI Hackathon, Track 2: AI-Powered Financial Journeys**.

> Make Insurance, Lending and Fintech simpler, faster and more human.

*Vishwas* means trust. People drop out of KYC, loans and insurance when they don't understand what is being asked or what it will cost. Vishwas puts an AI guide beside the customer at four such moments. The guide speaks English, Hindi and Marathi, and after each moment the customer knows one thing they did not know before.

**Live demo:** _add your Render link here_

> **Prototype notice.** Sample data only. No real money moves, no real KYC is done and no loan or policy is issued. Do not enter a real Aadhaar, PAN, card number, UPI PIN or OTP. This is an independent hackathon entry with its own name, logo and design. It is not a Paytm product.

![The understanding check under the Loan Truth Card](docs/screenshots/05-understanding-check.png)

## The four moments

| Moment | Tool | Where | What the customer now knows |
| --- | --- | --- | --- |
| Signing up (KYC) | **Trust Guide** | Profile | Why each detail is asked and who sees it |
| Taking a loan | **Loan Truth Card** + **understanding check** | Finance → Loans | The real total cost, and that they understood it |
| Buying health cover | **Health Questions** | Finance → Insurance | Exactly what they declared |
| Hospital claim | **Cashless Clock** | Finance → Insurance | How long the insurer may take and what they may pay |

Each tool sits where it is needed. Someone doing KYC never sees the loan or insurance tools.

Around these there is a sign-in and registration flow, a simulated Pay tab, saved receipts for every moment, and two guide characters (Asha and Arjun) with a choice of voices.

## The understanding check

Showing the cost of a loan is not the same as the customer understanding it. After the Loan Truth Card the guide asks three short questions built from the card's own numbers:

1. How much money will actually reach your bank account?
2. How much will you pay back in total?
3. If you change your mind the next day, can you give the loan back?

A wrong answer gets that part explained again, with a link that points to the number on the card. **Continue with this offer** stays locked until every answer is right. The result ("3 of 3 understood, 1 on the first try") is saved on the loan receipt, so there is a record that the customer understood before agreeing.

The check works in all three languages and does not need the AI. When the AI is available, a wrong answer also offers **Explain it another way**.

## Deploy on Render (everything working)

The repository has a small Node server that serves the site and gives it Gemini AI, an AI voice, speech input and a Postgres database. `render.yaml` describes both the web service and the database.

1. **Push this repository to GitHub.**
2. **Get a Gemini API key** at <https://aistudio.google.com/apikey>.
3. **Create the Blueprint.** In the Render dashboard choose New → Blueprint and pick this repository. Render reads `render.yaml`, shows one web service and one Postgres database, and asks for `GEMINI_API_KEY`. Paste the key and apply.
4. **Wait for the first deploy**, then open the service's `onrender.com` address.
5. **Check it.** Open `/api/selftest` on that address. It makes one real call to each service and shows what works:

```json
{ "database": { "mode": "postgres" },
  "gemini": { "key": true, "text": { "ok": true }, "voice": { "ok": true } } }
```

If `text` or `voice` shows `"ok": false`, the `error` and `detail` beside it say why (for example a wrong key, or a model that your key's plan cannot use).

Without a Blueprint you can do the same by hand: create a Postgres database and a Node web service with build command `npm install --omit=dev && npm run build` and start command `npm start`, then set `GEMINI_API_KEY` and `DATABASE_URL` (the database's internal URL) in the service's Environment tab.

### Settings

| Variable | Needed | What it does |
| --- | --- | --- |
| `GEMINI_API_KEY` | For AI and voice | Kept on the server only. Without it the site runs in its simpler mode. |
| `DATABASE_URL` | For lasting accounts | Any Postgres URL. Without it accounts are lost when the server restarts. |
| `GEMINI_MODEL`, `GEMINI_FAST_MODEL`, `GEMINI_TTS_MODEL` | No | Force a model. Left empty, the server asks Gemini which models the key can use and picks from them. |
| `VOICE=off` | No | Use the device voice only, to save Gemini voice quota. |
| `AI_DAILY_CAP` | No | The most AI and voice calls the whole site may make in a day. Default 4000. |

### What to expect on the free plans

- **The site sleeps.** A free Render web service stops after 15 minutes without visitors and takes about a minute to wake. Open it a few minutes before a demo.
- **The free database expires.** A free Render Postgres database is removed 30 days after it is created. For longer, upgrade it or point `DATABASE_URL` at another Postgres host.
- **Gemini has limits per key.** Your limits are listed in AI Studio. When a limit is hit the guide falls back by itself: ready-written answers instead of AI answers, and the device voice instead of the AI voice.
- **Each spoken line is made once.** The server keeps every voice clip in the database, so a line that has been spoken before costs nothing the next time.

## Three ways to run

All maths, timers and the understanding check are the same in every mode. What changes is where the AI, the voice and the accounts come from.

| | On Render (this server) | As a Claude artifact | Static file or GitHub Pages |
| --- | --- | --- | --- |
| Guide answers | Gemini, only from approved facts for that screen | Claude, only from approved facts | Ready-written answers |
| Reading documents | Gemini reads PDFs, photos and scans | Claude reads PDFs, photos and scans | Text rules read PDFs that contain text, and pasted text |
| Voice | Four Gemini voices for each guide, plus the device voice | Four Claude voices plus the device voice | The device voice if the browser has one, otherwise captions |
| Speaking an answer | The browser's speech recognition, or a recording transcribed by Gemini | Yes | No |
| Accounts | Postgres. The same account works on any device. | Private to each signed-in viewer | This browser only |

The page finds out by itself where it is running. `docs/index.html` is the whole site in one file, so it can also be opened directly in Chrome or Edge, or served from GitHub Pages (Settings → Pages → `main` and `/docs`), in the simpler mode.

## How it is built

- **The site is one HTML file with no framework.** Plain JavaScript and CSS. Fonts come from Google Fonts and the PDF reader (pdf.js 3.11) from cdnjs when a PDF is opened.
- **The server is one small Node process** using Express and `pg`. It holds the Gemini key, so the key never reaches the browser.
- **Every number comes from code, never from the AI.** EMI, APR, the claim estimate and the clocks are in `src/logic.js` and are covered by tests.
- **The AI has two jobs only:** read a document into fields that the customer then checks, and answer questions from a list of approved facts for the current screen. It never approves a loan or a claim.
- **Safety rules in the guide:** it never asks for an OTP, PIN or password and tells the customer not to share them.
- **Accounts on the server:** passwords are hashed with scrypt and a random salt. The browser gets a session cookie that page scripts cannot read, and the database stores only a hash of it. Five wrong passwords lock a number for 30 seconds.
- **Protection for the AI key:** every AI and voice call needs a signed-in session and is rate limited per person and per day.
- **Three languages** with correct grammar for a female or male guide.

```
render.yaml              Render Blueprint: web service + Postgres
server/
  index.js               routes: accounts, saved progress, AI, voice, speech, security headers
  gemini.js              Gemini calls for text, documents, voice and transcription
  db.js                  Postgres tables, with an in-memory stand-in when there is no database
  util.js                password hashing, session tokens, rate limits, audio wrapping
docs/index.html          the built site (one file)
docs/screenshots/        pictures used in this README
src/
  index.template.html    page shell
  styles.css             design tokens and all styles
  logic.js               money and time maths, and text rules for documents
  i18n.js                every word in English, Hindi and Marathi; sample offers and documents
  avatar.js              the two guide characters (original SVG)
  backend.js             talks to this server: AI, voice, speech input, file saving
  platform.js            picks the services for the place the page is running in
  store.js               accounts and saved progress
  docs.js                PDF and photo reading
  app-core.js            state, the guide panel, shared pieces
  app-money.js           Pay, Loans, Loan Truth Card, understanding check, Trust Guide (KYC)
  app-health.js          Health Questions
  app-ins.js             Insurance and Cashless Clock
  app-receipts.js        receipts
  app-end.js             sign-in, Home, Finance, Profile, router
samples/                 a sample policy and hospital estimate (PDF and photo)
test/                    maths checks, server checks, and a full click-through in a real browser
build.js                 joins src/ into docs/index.html
```

## Run and test on your computer

Needs Node 20 or newer.

```bash
npm install
npm run build        # writes docs/index.html
npm start            # http://localhost:10000
```

With no settings the server runs without AI and keeps accounts in memory. To try everything locally, copy `.env.example` to `.env`, fill in `GEMINI_API_KEY` and a Postgres `DATABASE_URL`, and start with `node --env-file=.env server/index.js`.

```bash
npm test             # maths checks and server checks (Gemini is replaced by a local stand-in)
```

The browser test needs Playwright and an internet connection (for the PDF reader). It clicks through the whole site three times: as a Claude artifact, as a plain file, and on this server.

```bash
npm install
npx playwright install chromium
npm run test:e2e
```

Set `TEST_DATABASE_URL` to a spare Postgres database to run the server checks against Postgres too. The tests empty that database.

## Numbers to check in a demo

| Screen | Input | Result |
| --- | --- | --- |
| Loan Truth Card, Lender A | ₹1,00,000 for 24 months at 14%, 2% fee, ₹1,499 insurance | In hand ₹96,141 · pay back ₹1,15,224 · cost ₹19,083 · APR 18% |
| Compare offers | Lenders A, B, C | Lender C has the lowest rate, but Lender B costs ₹3,745 less in total |
| Cashless Clock, built-in sample | ₹8,000 room against a ₹5,000 limit | Bill ₹1,98,000 · insurer ₹1,08,000 · you ₹90,000 |
| Cashless Clock, files in `samples/` | Upload the policy and the estimate | Bill ₹1,07,000 · insurer ₹55,200 · you ₹51,800 |

## The rules behind each tool

The tools are designed around these rules. Check the current text of each rule before any real use.

- **Loan Truth Card:** the RBI Digital Lending Directions, 2025 (Key Fact Statement with APR, offers from more than one lender, a cooling-off period of at least 1 day).
- **Cashless Clock:** IRDAI's health insurance rules of 2024 (a cashless request answered within 1 hour, final discharge approval within 3 hours).
- **Health Questions:** many health claims are rejected for non-disclosure, so each answer is read back and saved on a receipt.
- **Trust Guide:** the Digital Personal Data Protection Act asks that people are told what data is taken and why.

## Limits

- Payments, KYC, DigiLocker, bank checks and "Talk to a person" are simulated.
- The claim figure is an estimate from the policy wording. Only the insurer decides a claim.
- Questions typed to the guide and documents given to the AI reader are sent to Google's Gemini API. Use the sample documents, and read Google's terms for how the free tier may use that content.
- The Hindi and Marathi text should be reviewed by native speakers before real use.

## Screens

| | |
| --- | --- |
| ![Sign in](docs/screenshots/01-login.png) | ![Finance sections](docs/screenshots/03-finance.png) |
| ![Loan Truth Card](docs/screenshots/04-loan-truth-card.png) | ![Cashless Clock](docs/screenshots/06-cashless-clock.png) |

<img src="docs/screenshots/07-phone-hindi-check.png" alt="The understanding check in Hindi on a phone" width="300">
