# Usual-food suggestions in Log a meal

Date: 2026-12-02
Status: approved (conversation)

## What (agreed)
- After the user has logged meals on **3 different local days**, Log a meal shows up to **6** of **their own** most-logged foods for the **selected slot** (ties: most recent first). Switching slot swaps the list.
- Each suggestion is a **checkbox**. Ticking adds the food to the meal card as a normal row at **the amount last used**; unticking removes it. Ticked state follows whether the food is on the card.
- Shown under the slot chips; works for today and for past days (History).
- Logging is unchanged: adjust amounts on the card, then Log.

## Approach (picked)
Backend endpoint `GET /meals/suggestions?tz_offset_minutes=` returns `{ eligible, slots: { breakfast: [...], lunch: [...], dinner: [...], snack: [...] } }`, each item `{ food, quantity, unit }`. One SQL query ranks foods per slot (distinct meals containing the food, then latest use) and takes the latest quantity/unit; a second counts distinct local days. The app fetches once when the sheet opens. No DB changes.

## Non-goals
Other users' data; suggesting whole meals; suggestions from un-logged chats.
