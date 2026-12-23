# Know Before You Rent

Type a Toronto rental address and get one clear report card: how the building scored with city inspectors, how that compares, and what to ask before you sign.

**[Open the site](https://elnagdie.github.io/know-before-you-rent/)**

![The home page: a search box above an evening Toronto skyline](docs/home.png)

## Why it exists

City inspectors score most of Toronto's larger rental buildings out of 100. The scores run high: the middle score is 92, so an 82 sounds good even though about 9 in 10 buildings do better. A high score can also hide a problem in one area.

This site puts each score in context, picks out the low marks a renter would care about, and turns them into questions to ask the landlord.

## What it covers

About 3,600 rental buildings with at least 3 storeys and 10 units. Condos, townhouses, basement apartments and units in houses aren't in the city's program.

## How it works

- **Data:** two City of Toronto open datasets, [evaluations](https://open.toronto.ca/dataset/apartment-building-evaluation) and [registrations](https://open.toronto.ca/dataset/apartment-building-registration), joined on the building ID.
- **Refresh:** a [scheduled job](.github/workflows/site.yml) downloads both every morning. If the building count drops sharply or a column goes missing, it stops and the site keeps the last good data.
- **Site:** plain HTML, CSS and JavaScript. No framework, server, accounts, tracking or cookies. Searches run on the visitor's own device.
- **Accessibility:** works by keyboard, at double text size and on narrow phones. It has not yet been tested by someone who uses a screen reader.

The [plan](PLAN.md) records the decisions behind it.

## Run it on your computer

```bash
python3 scripts/build_data.py                               # download the latest data
python3 -m http.server 4173 --directory site                # then open http://localhost:4173
python3 -m unittest discover tests                          # test the data script
node --test tests/card.test.js tests/search.test.js         # test the site
```

You need Python 3 and, for the site tests, Node 22. There is nothing to install.

## Credit

Contains information licensed under the [Open Government Licence – Toronto](https://open.toronto.ca/open-data-licence/). This is an independent project, not a City of Toronto service.
