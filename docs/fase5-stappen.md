# Fase 5: de app online zetten

Alles gaat via de website van GitHub en de Claude-app. Je hebt geen terminal nodig. Reken op ongeveer 15 minuten.

## Stap 1: GitHub-account (2 minuten)
1. Ga naar github.com en maak een gratis account (of log in).
2. Zeg tegen Claude: "Mijn GitHub-naam is …".

## Stap 2: Claude zet de app online (jij hoeft niets te doen)
Claude maakt de repository `weerapp` aan en zet de code erin. Daarna zet Claude GitHub Pages aan.
De app komt dan op `https://<jouw-naam>.github.io/weerapp/`.

## Stap 3: sleutels voor meldingen (5 minuten, eenmalig)
Claude maakt een sleutelpaar voor de meldingen:
- de **openbare** helft komt in de app (dat mag);
- de **geheime** helft zet je zelf in GitHub, zodat hij nooit in de code staat.

In GitHub: repository `weerapp` → Settings → Secrets and variables → Actions:
1. Tab **Secrets** → New repository secret → naam `VAPID_PRIVATE`, waarde: de geheime sleutel die Claude je geeft.
2. Tab **Variables** → New repository variable → naam `VAPID_PUBLIC`, waarde: de openbare sleutel.

## Stap 4: app op je iPhone (3 minuten)
1. Open de link in **Safari**.
2. Tik op Delen (vierkantje met pijl) → **Zet op beginscherm**.
3. Open de app vanaf je beginscherm.

## Stap 5: meldingen aanzetten (3 minuten)
1. In de app: helemaal onderaan **Bronnen en meldingen** → **Meldingen aanzetten** → Sta toe.
2. Tik op **Kopieer code**.
3. In GitHub (zelfde plek als stap 3, tab Secrets): New repository secret → naam `PUSH_SUBSCRIPTION`, plak de code.
4. Terug in de app: tik op **Klaar, geplakt**.

Klaar. Elk half uur kijkt GitHub naar de waarschuwingen. Bij een nieuwe of hogere code oranje of rood voor Noord-Holland of Alkmaar krijg je een melding.

## Later, als je wilt
- **KNMI-sleutel** voor hagel, bliksem en de KNMI-bestanden: gratis aanvragen op developer.dataplatform.knmi.nl. Ook deze komt als Secret in GitHub, nooit in de code.
- **Ochtendbericht**: een geplande taak in de Claude-app die elke ochtend het weerpraatje stuurt.
