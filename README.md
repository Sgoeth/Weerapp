# Weer Alkmaar

Weerapp voor de iPhone (webapp die je op het beginscherm zet), ook bruikbaar op de Mac.
Geen build-stap: gewone HTML, CSS en JavaScript-modules. Hosting via GitHub Pages.

## Lokaal bekijken

    python3 -m http.server 8000

Open daarna http://localhost:8000.

## Opbouw

- `index.html`: de schermen
- `js/data.js`: ophalen bij Open-Meteo, samenvoegen van de modellen, bewaren voor offline gebruik
- `js/text.js`: weerpraatje, dagteksten en zekerheid, uit vaste regels
- `js/app.js`: tekenen van tegels, grafiek, waarden en dagen
- `sw.js`: bewaart de app zelf voor gebruik zonder internet; verhoog `VERSION` bij elke wijziging
- `docs/bronnen.md`: welke bronnen getest zijn en onder welke voorwaarden

## Bronnen

Weergegevens van [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0), modellen KNMI HARMONIE, ECMWF en DWD ICON.
Er staan geen API-sleutels in deze code.
