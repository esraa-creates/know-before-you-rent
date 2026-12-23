# Know Before You Rent: detailed plan for Phase 1

Status: approved by Esraa on 22 December 2026. Steps 1 (data script), 2 (address search), 3 (report card) and 4 (words) done. Step 5 (finish) done except for a real screen reader: keyboard, labels, large text and contrast checked, and Esraa approved it on a phone on 22 December 2026 after changes to the Back button, comparison wording and home picture (`site/img/skyline.svg`). Step 6 (publish) approved by Esraa and done on 22 December 2026: https://elnagdie.github.io/know-before-you-rent/. Next: step 7, try it with five renters.

## What we're building

A free public website. A renter types a Toronto address and gets one clear report card for that building: how it scored, what that means, and what to ask before signing.

Decided so far: check one address first, friendly guide style, GitHub Pages, condos later.

## What already exists, and how this is different

The City has its own [score map](https://www.toronto.ca/community-people/housing-shelter/rental-housing-rights-information/housing-property-standards/apartment-building-standards/audits-evaluations/rentsafeto-map/) with a detailed page for each building. It covers the official score, all 50 item scores, past scores and closed violations.

| The City's page | This tool |
|---|---|
| Shows the score | Also says how it compares with other buildings |
| Lists all 50 items in tables | Picks the few that matter most to a renter |
| Uses inspection terms | Uses everyday words |
| No advice on the page we checked | Gives questions to ask the landlord |
| Few building details | Adds pets, laundry, parking, heating and air conditioning |

Every report card will link to the City's page for the full record.

## What the data showed

- **3,611 buildings** have a current score, after leaving out one marked closed. All but 5 were last evaluated in 2025 or 2026.
- **Scores run high.** The middle score is 92. A score of 82 sounds good, but about 9 in 10 buildings score higher (89%). Comparison has to sit beside the score.
- **A high score can hide a problem.** Of 2,455 buildings scoring 90 or more, 1,328 still got the lowest mark on at least one item.
- **Two datasets are enough for Phase 1**, not three. The building list already contains every covered address.
- **3,597 buildings** match across the two datasets. The other 14 will show a score with "details not available".

## Data

1. [Apartment Building Evaluation](https://open.toronto.ca/dataset/apartment-building-evaluation), 2023 to current file. Updated daily.
2. [Apartment Building Registration](https://open.toronto.ca/dataset/apartment-building-registration). Updated monthly; reported by owners, not inspected.

They join on the building ID (`RSN`).

**Daily refresh:** a scheduled GitHub job downloads both files, keeps each building's latest evaluation, tidies the values and saves one small data file (1.7 MB, about 157 KB compressed). If the building count drops sharply or a column disappears, the job stops and the site keeps the last good data.

**Left out on purpose:** management company names, because some could be people's names. The older 2017 to 2023 scores, because they used different items.

## Screen 1: Search

- One box: "Which building are you looking at?"
- Suggestions appear after three characters. "Street", "St" and "St." all work, and so does a number inside a range such as 923-925 Wilson Ave.
- Works with a keyboard and screen reader.

## Screen 2: Report card

1. **Address, year built, storeys, units**
2. **City score out of 100**, with the City's own label:
   - 85 to 100: Satisfactory
   - 70 to 84: Needs improvement
   - 0 to 69: Needs significant improvement
3. **Comparison:** "About 9 out of 10 rental buildings scored better", or "Scored better than about 8 out of 10 rental buildings"
4. **Evaluation date**, plus a note if points are currently deducted for open violations (442 buildings today)
5. **Look out for:** up to four low areas, each with its landlord question beside it. Related items share one entry, so four stairwell marks count once.
6. **Doing well:** up to three items with top marks
7. **Good to know:** pets, laundry, parking, air conditioning, heating, elevators, storage, separate hydro meter. Labelled "reported by the owner".
8. **Copy the questions:** a button that copies them with the address and link
9. **Share button, link to the City's full report, source and date**

**How "look out for" is chosen:** items marked 1 come before items marked 2. Within those, the City's high-risk items come first, then moderate, then cosmetic. Paperwork items such as logs come last. Items marked N/A are ignored. Items marked 0 say "the inspector couldn't check this". If five or more items are marked 0 (26 buildings today), the card says so beside the score, so a renter knows the inspection was incomplete.

**If nothing scored low** (81 buildings today): "Nothing scored low at the last evaluation", with three general questions.

## Screen 3: Not covered

"We don't have a score for this address. That's not a bad sign. The city only scores rental buildings with 3 or more storeys and 10 or more units. Condos, houses and basement apartments aren't included."

Then: check the spelling, try a nearby number, and five general questions for any rental.

## Landlord questions

Chosen by Esraa on 22 December 2026. The working copy is `site/js/words.js`: change it there and the site follows.

| Topic | Question |
|---|---|
| Pest control in shared areas | Has this unit, or any next to it, been treated for pests in the past year? |
| Elevators | How often were the elevators out of service this past year? |
| Windows | Can I open, close and lock each window while I’m here? |
| Balconies | If the unit has a balcony, can I use it now, or is it closed for repairs? |
| Stairwells | What has been fixed in the stairwells since the last inspection? |
| Electrical and lighting | Which lights or wiring still need repair, and can I test the outlets in this unit? |
| Hallway ventilation | Do the hallways get stuffy or hold cooking smells? |
| Entrance and intercom | Can I try the front door lock and the intercom? |
| Emergency contact and notices | Who do I call after hours if there is no heat or water? |
| Outside of the building | Is any outside work planned this year, and would it affect this unit’s windows or balcony? |
| Cleanliness | Which days are the shared areas cleaned? |
| Laundry room | Can I see the laundry room, and how many machines work today? |
| Garbage and recycling | Can I see where the garbage and recycling go? |
| Hallways | Are the hallways due for repairs or painting, and when? |
| Lobby and mailboxes | Where do packages go, and do the mailboxes lock? |
| Parking areas | If I rent a parking spot, can I see the exact one before I sign? |
| Walkways and grounds | Who clears the snow and ice, and how soon after a storm? |
| Storage and amenities | Which amenities are open now, and does storage cost extra? |
| Building plans and records | How do I report a repair, and how long did the last few take? |

**General questions.** The first three appear when nothing scored low. All five appear when an address isn't covered.

1. How do I report a repair, and how long did the last one take?
2. Which bills would I pay on top of the rent, and about how much are they?
3. Who do I call after hours if there is no heat or water?
4. Has this home been treated for pests in the past year?
5. Is this the exact unit I’d be renting?

## Look and voice

- Warm off-white background, dark text, one calm main colour, large type
- Phone layout first, then desktop
- Colour always comes with words
- Neutral wording: "scored low", never "bad landlord"

## How it's built

Plain HTML, CSS and JavaScript for the site, and one Python script for the data. No framework, server, database, accounts, tracking or cookies. This keeps it free to run and easy for Esraa to understand and explain.

## Build order

1. **Data script:** creates the data file. Check: 20 buildings compared by hand with the City's pages.
2. **Search:** check with ranges, short forms, typos and addresses that aren't covered.
3. **Report card:** check with a high, a middle and a low score, a building with no details, and one with nothing low.
4. **Words:** all topics and questions. Check: Esraa reads and edits them.
5. **Finish:** phone sizes, keyboard, screen reader and colour contrast.
6. **Publish:** public GitHub repository, GitHub Pages and the daily refresh.
7. **Try it with five renters**, then fix what confused them.

Claude stops after each step to show the result and answer Esraa's questions. Claude asks again before creating the public repository or publishing.

## Not in Phase 1

Map, comparing buildings, what's nearby, rent prices, reviews, condos, Arabic or French versions.

**Phase 2 candidates:** the five nearby datasets, plus two found during this check: [investigation activity](https://open.toronto.ca/dataset/municipal-licensing-and-standards-investigation-activity) and [residential fire inspections](https://open.toronto.ca/dataset/residential-fire-inspection-results).

## Credit line

Contains information licensed under the Open Government Licence – Toronto. This is an independent project, not a City of Toronto service.
