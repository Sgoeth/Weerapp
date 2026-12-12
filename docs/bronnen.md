# Bronnen: testresultaten

Getest op 12 december 2026 met echte aanvragen vanuit de werkomgeving. "CORS" betekent: mag een webpagina (zoals deze app op GitHub Pages) de bron rechtstreeks ophalen.

| Bron | Voor | Werkt | Sleutel | CORS | Voorwaarden |
|---|---|---|---|---|---|
| Open-Meteo forecast | verwachting (KNMI, ECMWF, ICON) | ja* | nee | ja | gratis niet-commercieel, naamsvermelding, 10.000 aanroepen per dag per IP |
| Open-Meteo ensemble | kans op neerslag, zekerheid | ja* | nee | ja | idem |
| KNMI WMS anoniem (`anonymous.api.dataplatform.knmi.nl`) | radarverwachting 2 uur per 5 min (`radar_forecast`, laag `precipitationfc`), radarbeelden (`radar_reflectivity_composites`) | ja | nee | ja | 1 aanvraag per seconde per IP, 1000 per uur gedeeld met alle anonieme gebruikers |
| KNMI Open Data API | waarschuwingen, bliksem, hagelkans, weerkaarten (bestanden) | nee, anonieme sleutel op | anoniem (gedeeld) of eigen gratis sleutel | ja | anoniem: 3000 per uur gedeeld met de hele wereld, was vandaag al op. Eigen sleutel: 1000 per uur |
| MeteoAlarm (`feeds.meteoalarm.org`) | officiële KNMI-waarschuwingen (code geel, oranje, rood) | ja | nee | **nee** | openbaar; feed is groot (8,5 MB) |
| EUMETSAT EUMETView WMS | satelliet (MTG `rgb_geocolour`, `ir105`), bliksem MTG (`mtg_fd:li_afa`) | ja | nee | ja | geen kosten of beperkingen opgegeven, naamsvermelding EUMETSAT |
| DWD `weather/charts/analysis` | officiële analysekaart met fronten (`bwkman`) | ja | nee | lijst nee, plaatje via `<img>` wel | GeoNutzV: vrij gebruik met "Quelle: Deutscher Wetterdienst" |
| Rijkswaterstaat DD-API 2.0 (`ddapi20-waterwebservices.rijkswaterstaat.nl`) | hoog- en laagwater IJmuiden buitenhaven (WATHTE, GETETBRKD2, astronomisch) | ja | nee | **nee** | open data |
| RainViewer | reserve: afgelopen radar | ja | nee | ja | alleen afgelopen beelden, beperkt inzoomen |

\* Open-Meteo gaf vandaag in de werkomgeving "daglimiet bereikt", omdat dit IP-adres gedeeld wordt. Op Roys eigen telefoon speelt dat niet. Test volgt na de reset om 01:00.

## Wat dit betekent voor de bouw

Drie dingen kan de app niet rechtstreeks ophalen: MeteoAlarm (geen CORS), Rijkswaterstaat (geen CORS) en KNMI-bestanden met een eigen sleutel (die sleutel mag niet in de openbare code). Daarvoor is een klein hulpstapje nodig dat de gegevens klaarzet. Keuze volgt in fase 3; opties:

1. **GitHub Actions** (aanbevolen): een geplande taak in dezelfde GitHub-repo haalt elke 15 minuten waarschuwingen en getij op en zet ze als bestand op de site. De KNMI-sleutel staat dan in de geheime instellingen van GitHub. Geen extra account nodig. Nadeel: GitHub start geplande taken soms 10 tot 30 minuten te laat.
2. **Cloudflare Worker**: klein gratis tussenstation dat direct doorgeeft. Sneller, maar Roy heeft een extra account nodig.

Bliksem kan zonder hulpstap via EUMETSAT (MTG Lightning Imager). Radar via de anonieme KNMI-kaartendienst; de app vraagt dan één beeld per tijdstap (niet per tegel) om binnen 1 aanvraag per seconde te blijven.
