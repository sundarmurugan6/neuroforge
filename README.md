# NeuroForge — Personal Cognitive Lab

A responsive Progressive Web App (PWA) for one person's private cognitive-performance tracking. The same codebase runs in a desktop browser and can be installed on Android from Chrome. It uses Supabase Auth + Postgres for sign-in and encrypted cloud storage, and an optional OpenAI GPT-6.3 Astra endpoint for evidence-conscious interpretation.

> **Scientific boundary:** This is a self-tracking and training product, not a validated neuropsychological test, medical device, brain scanner, or diagnostic system. The custom tasks are experimental. Their scores are raw within-app observations, not IQ, population percentiles, brain age, clinical change, or proof of neuroplasticity.

## What is implemented

- Email/password sign-up and sign-in through Supabase Auth.
- A separate client-side private vault passphrase.
- PBKDF2-HMAC-SHA-256 (600,000 iterations; benchmark unlock latency on your Android device) derives an AES-256-GCM key in the browser. Cognitive records are encrypted before upload. The key and passphrase are never sent to Supabase.
- Supabase Row Level Security restricts rows to the authenticated user.
- Assessment tasks: Stroop-like colour-word inhibition, letter n-back, spatial orientation, deductive reasoning and mental arithmetic.
- Trial-level accuracy and response-time capture, task-specific metrics, and separate assessment/training modes.
- Simple adaptive training level based on recent training accuracy. This is a difficulty heuristic, not a clinically validated adaptive algorithm.
- Descriptive personal analytics. A 3-session initial block is compared with a non-overlapping 3-session recent block only after six assessments in the same task domain. It deliberately does not calculate a clinical Reliable Change Index because test reliability/norms have not been established.
- Optional encrypted daily check-ins for sleep, perceived focus, stress, fatigue and activity.
- An optional GPT coach. Only after the user presses the button, a compact allowlisted numeric summary is sent to the server and then to the OpenAI API. The server verifies the Supabase access token. Raw encrypted rows, email and vault key are not sent to the model.
- A destructive privacy control to delete all encrypted cognitive rows and the vault verifier while keeping the account.
- Installable PWA manifest and service worker shell; responsive desktop/mobile layout.

## Stack

- Next.js App Router + React + TypeScript
- Supabase Auth + Postgres + RLS
- Browser Web Crypto API (PBKDF2 + AES-GCM)
- OpenAI Node SDK + Responses API (`gpt-6.3-astra` default)

## Prerequisites

- Node.js 20.9+ (recommended: current Node LTS)
- A Supabase project
- An OpenAI API key if you want the AI coach (the core app works without it)

A ChatGPT subscription does **not** automatically pay for OpenAI API usage. API billing is separate. The app defaults to `gpt-6.3-astra`; set `OPENAI_MODEL` to a model available to your API project. Check current model availability and prices before enabling the coach.

## Setup

1. Create a Supabase project. Choose a region appropriate for your own data-residency needs.
2. Open the Supabase SQL Editor and run [`supabase/schema.sql`](./supabase/schema.sql).
3. In Supabase Project Settings → API, copy the Project URL and publishable/anon key.
4. Copy `.env.example` to `.env.local` and fill in:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_PUBLISHABLE_OR_ANON_KEY
   OPENAI_API_KEY=YOUR_OPENAI_API_KEY
   OPENAI_MODEL=gpt-6.3-astra
   ```

   The OpenAI API key is optional until you use the coach. Never expose it with a `NEXT_PUBLIC_` prefix. Never put the Supabase service-role key in this app.

5. Install and run:

   ```bash
   npm install
   npm run dev
   ```

6. Open `http://localhost:3000`, create your account, then create a separate vault passphrase of at least 12 characters. **Do not forget the vault passphrase.** It is not recoverable by the developer or by Supabase because the encryption key is derived locally.

7. After creating your personal account, disable public sign-ups in Supabase Authentication settings if this deployment is intended for one user only. Enable MFA for the account.

## Android installation

Deploy over HTTPS (for example, Vercel) and open the deployment in Chrome on Android. Use Chrome's menu → **Install app** or **Add to Home screen**. The app is a PWA, not a Play Store APK. It shares the same account and encrypted cloud data with the laptop browser.

## Deployment

A straightforward deployment is Vercel + Supabase:

1. Push this project to a private Git repository.
2. Import it into Vercel.
3. Add the four environment variables above (the OpenAI key can be omitted if the coach is disabled).
4. Deploy and test sign-in, vault creation, encryption, save/load, sign-out and Android installation.
5. In Supabase Auth settings, configure your production Site URL and redirect URLs, disable public sign-ups after your account is created, and enable MFA.

Before production use, add a durable rate limiter to `/api/coach` (for example, Upstash Redis or a database-backed quota), configure provider retention/data controls, and review the applicable privacy terms. The included route authenticates users and validates/limits payloads, but does not implement a durable per-user usage quota.

## Security model and limitations

- Supabase documents encryption at rest and TLS in transit; RLS is additionally enforced by the SQL policies. NeuroForge further encrypts cognitive payloads in the browser before upload.
- Row metadata (`user_id`, record UUID and creation timestamp) remains visible to Supabase. The encrypted payload contains the task kind, answers, response times and check-in context.
- The private vault uses one passphrase-derived key per account. It uses browser-native PBKDF2-HMAC-SHA-256 at 600,000 iterations. OWASP prefers Argon2id for new password-hardening designs and lists 600,000 iterations for PBKDF2-HMAC-SHA-256 when PBKDF2 is required; this browser-native choice is compatible, but is not a claim of maximum cryptographic assurance. Benchmark unlock latency on Android and consider a vetted Argon2id implementation for a future hardened release.
- There is no passphrase reset or recovery key in this release. If the passphrase is lost, ciphertext is permanently unreadable. Export/escrow recovery should be designed before relying on this for irreplaceable data.
- Browser malware, malicious extensions, compromised devices, XSS, weak account passwords, and leaked API keys remain threats. Client-side encryption does not protect data while the vault is unlocked on a compromised device.
- The AI coach request sends a small unencrypted summary to OpenAI only after explicit user action. Do not include sensitive health data. OpenAI API data handling is subject to the API account's applicable settings and terms.
- You can delete all encrypted cognitive rows and the vault verifier from Privacy & Data. This does not delete the Supabase login account.
- The first version stores up to 500 recent records in the client after unlock. Add pagination/retention controls before heavy use.

## Measurement design

1. Keep training runs separate from assessment runs.
2. Record per-trial choice-response time and accuracy. These are not simple reaction-time measurements; response times are not interchangeable across task types or devices.
3. Use new randomized task forms, but note that randomization does not by itself establish equivalent forms.
4. Use at least six same-domain assessment sessions before displaying a descriptive initial-vs-recent comparison (first three vs last three).
5. Do not call that comparison statistically significant. Formal reliable-change analysis requires established test-retest reliability, standard error, controlled conditions and suitable reference data.
6. Track device/browser and input method in a future release if comparing reaction-time data across hardware. Display refresh, browser scheduling, keyboard/touch latency and background load can materially affect response times.
7. The daily context check-in is subjective self-report. Associations are exploratory, not causal.
8. No EEG, MRI, eye tracking, neuronal firing or neurotransmitter data are collected. This PWA cannot measure brain activity directly.

## Next production-hardening steps

- Add account-level single-user allowlisting and an admin-only bootstrap rather than leaving signup enabled.
- Add encrypted backup/export and a deliberate recovery-key workflow (with careful threat analysis).
- Add database-backed rate limiting and AI usage/cost controls.
- Add validated, licensed cognitive instruments only with appropriate permissions and psychometric review; do not reproduce proprietary tests without authorization.
- Add accessibility and device-latency calibration; run repeated-form test-retest and usability studies before making stronger claims.
- Add a formal privacy notice, account deletion flow, backup retention policy and incident response plan.

## Evidence policy

The app intentionally does not claim that commercial brain games improve general intelligence. It treats near-transfer and far-transfer as separate questions, emphasizes sleep/physical activity as general health foundations, and measures real performance on fresh tasks rather than using a gamified “brain score.” Any stronger scientific claim should be supported by current systematic reviews and validated task-specific evidence.

## Official technical references

- [Next.js Progressive Web Apps guide](https://nextjs.org/docs/app/guides/progressive-web-apps)
- [Supabase security and encryption](https://supabase.com/security)
- [OpenAI API model catalogue](https://developers.openai.com/api/docs/models)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
#   n e u r o f o r g e  
 