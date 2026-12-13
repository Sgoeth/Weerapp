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

\* Open-Meteo gaf op 12 december in de werkomgeving "daglimiet bereikt", omdat dit IP-adres gedeeld wordt. Op een eigen telefoon speelt dat niet. Op 13 december opnieuw getest: verwachting, ensemble, het raster voor Nederland en Europa en HRRR (VS) werken.

## Wat dit betekent voor de bouw

Drie dingen kan de app niet rechtstreeks ophalen: MeteoAlarm (geen CORS), Rijkswaterstaat (geen CORS) en KNMI-bestanden met een eigen sleutel (die sleutel mag niet in de openbare code). Daarvoor is een klein hulpstapje nodig dat de gegevens klaarzet. Keuze volgt in fase 3; opties:

1. **GitHub Actions** (aanbevolen): een geplande taak in dezelfde GitHub-repo haalt elke 15 minuten waarschuwingen en getij op en zet ze als bestand op de site. De KNMI-sleutel staat dan in de geheime instellingen van GitHub. Geen extra account nodig. Nadeel: GitHub start geplande taken soms 10 tot 30 minuten te laat.
2. **Cloudflare Worker**: klein gratis tussenstation dat direct doorgeeft. Sneller, maar dan is een extra account nodig.

Bliksem kan zonder hulpstap via EUMETSAT (MTG Lightning Imager). Radar via de anonieme KNMI-kaartendienst; de app vraagt dan één beeld per tijdstap (niet per tegel) om binnen 1 aanvraag per seconde te blijven.

## Oplossingen die de app zelf kiest

- **Radar wint de eerste 2 uur.** Het weerpraatje gebruikt voor de komende 2 uur de KNMI-radarverwachting, net als de droogbalk en de regengrafiek. Daarna volgt het de modellen. Zo zegt de app niet "het regent" als de radar droog ziet.
- **KNMI weigert of is traag:** de radarkaart valt terug op RainViewer (alleen afgelopen beelden) en zegt dat erbij. Na een weigering 15 minuten niet opnieuw proberen bij KNMI.
- **Raster van Open-Meteo:** één groot verzoek per gebied (Nederland elke 3 uur, Europa elke 6 uur). Bij een afgebroken verbinding één keer opnieuw. In Europa zit het raster om de 3 graden lengte en 2 graden breedte; de neerslag komt daar per 3 uur binnen en de app rekent die om naar per uur.
- **Kleurvlakken:** bicubisch tussen de rasterpunten en licht verzacht, zodat er geen blokken of ruiten ontstaan. Lichte regen en weinig wind zijn bijna doorzichtig, zodat de kaart eronder zichtbaar blijft.
