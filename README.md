# Opportunity Radar

**Opportunity Radar** helps Indian college students discover **currently open** internships, hackathons, competitions, scholarships, fellowships, and open-source programs matched to their profile using live web data.

It pairs **TinyFish Search & Fetch** for real-time web discovery and clean page extraction with **Google Gemini (`@google/genai`)** for intent understanding, result triage, and structured opportunity matching—then validates every deadline in deterministic server-side code so expired programs are never shown.

---

## Setup (4 Steps)

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Add your API keys to `.env.local`**

   Copy `.env.example` to `.env.local` and fill in your two keys:

   ```bash
   cp .env.example .env.local
   ```

   ```env
   TINYFISH_API_KEY=your_tinyfish_api_key_here
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-2.5-flash
   ```

3. **Test all 20 trusted sources**

   ```bash
   npm run test:sources
   ```

   This fetches every URL in `config/sources.ts` via TinyFish Fetch and prints a status table (`OK`, `THIN`, or `FAILED`, character count, and first 120 characters).

4. **Start the app**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000).

---

## Adding or Removing Sources

All trusted portals live in [`config/sources.ts`](./config/sources.ts). Each entry has:

```ts
{
  name: "Devfolio",
  url: "https://devfolio.co/hackathons",
  domain: "devfolio.co",
  category: "Hackathons", // Internships | Hackathons | Competitions | Scholarships | Fellowships | Open Source
  jsHeavy: false,
}
```

- **To add a source:** Append an object with those 5 fields to `TRUSTED_SOURCES` in `config/sources.ts`. It will automatically be included in category searches, listing fetches, `npm run test:sources`, and the UI Sources panel.
- **To remove a source:** Delete its entry from `TRUSTED_SOURCES`.

---

## Note on `jsHeavy` Sources

Sources marked `jsHeavy: true` in `config/sources.ts` (such as **Hack2skill**, **DoraHacks**, **Unstop**, **Kaggle**, and **Buddy4Study**) rely heavily on client-side JavaScript rendering or dynamic hydration. They may return thin text (`< 500` characters) when retrieved with standard TinyFish Fetch, and are strong candidates for upgrading to the **TinyFish Agent API** in a future version.
