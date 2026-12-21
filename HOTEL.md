# Julemesterskapet på hotell

1. Koble PC-en til strøm og TV-en med HDMI. Logg inn på hotellets nett i nettleseren først. Ha en mobil med internettdeling som reserve.
2. Dobbeltklikk på **START_HOTEL.bat** i prosjektmappen. La vinduet stå åpent. TV-siden åpnes på [denne PC-en](http://127.0.0.1:3017/).
3. Trykk **S**, velg alle bildene i **private-family**, og sjekk at Brian har fire bilder, Familiearkivet fem og julehilsenen to. Trykk **Esc**. Bruk **F11** for fullskjerm.
4. Skann kveldens QR-kode med en mobil på mobildata. Velg en spiller og se at bildet lyser opp på TV-en. Alle kan bruke hvert sitt nett. Vent på **6 / 6** før du starter.
5. Bruk **mellomrom** for å gå videre og **P** for pause. I lagkampen venter du til alle seks har låst hvert sitt bud. Lagkamerater ser hverandres bud og kan sende korte beskjeder. Like bud gir full uttelling. Med ulike bud teller halvparten av poengene for det nærmeste budet, inkludert bonuser. Styr fra PC-en.
6. Etter julehilsenen går du tilbake til lobbyen for å slette lagringen. Avslutt med **Ctrl+C** i servervinduet. Da slutter lenken å virke. En ny oppstart gir ny QR-kode.

## Styr tempoet

Når tiden går ut eller alle har svart, låses svarene. Trykk **mellomrom** for å vise fasiten. Spillerne ser poengene på mobilen helt til du går videre. Under priskampen viser første trykk budene, neste trykk fasiten. Du styrer også når vinneren skal vises. Unngå å trykke mens folk fortsatt svarer. **P** setter spillet på pause.

## Testmeny på TV-en

Skann QR-koden og velg en spiller på mobilen. Trykk **Q** eller **Testmeny** på TV-en. I lobbyen kan du velge **Fyll ledige plasser**. En mobil kan overta plassen til en øvingsspiller frem til spillet starter.

Velg rundens navn for å vise introduksjonen eller et tall for å gå rett til spørsmålet. Hvert hopp nullstiller poengene og beholder spillerne. Når du avslutter spillet og går tilbake til lobbyen, fjernes øvingsspillerne.

## Gavekaos

Skann QR-koden i TV-lobbyen på **/**. Med én mobil i lobbyen kan du prøve mot fem simulerte spillere. **/host** er en separat øvelse med tastatur uten mobiltilkobling.

Trykk **B** i lobbyen, på resultatlisten eller før en runde starter. Trykk **mellomrom** for å starte.

- Trykk på brettet eller bruk pilene for å flytte pakken. Trykk **Slipp** eller **↓** for å slippe den. Den stiplede firkanten viser hvor den lander.
- Hele rader forsvinner og gir 100 poeng hver. Fargen spiller ingen rolle. Alle får samme pakker.
- Går stabelen over toppen, er du ute. Siste spiller igjen vinner. Ryker alle samtidig, avgjør poengene blant de siste spillerne. Ved lik poengsum blir det omspill.

- **P** setter spillet på pause og starter det igjen. Ved brutt forbindelse til en aktiv spiller stopper spillet. Vent til spilleren er tilbake før du fortsetter.
- **Tilbake** tar dere tilbake til mesterskapet. Poengene gjelder bare i bonusspillet. Ved omstart av serveren må bonusspillet startes på nytt.

## Hvis noen mister forbindelsen

Sett spillet på pause. La spilleren beholde fanen åpen og bytte til mobildata. Hvis fanen ble lukket, skann på nytt og velg samme navn så snart det er ledig. Hvis alle faller ut samtidig, sjekk PC-ens nett først. Bytt til internettdeling ved behov. Hvis mobillenken stopper, prøver spillet å opprette en ny. Skann den nye QR-koden når den vises. Hvis serveren stopper, åpner du **START_HOTEL.bat** på nytt på samme PC. Spillet gjenopprettes på pause. Skann den nye QR-koden og velg samme navn. Last inn bildene fra **private-family** på nytt ved behov. Vent på alle seks før du trykker **Fortsett**.

Hotellspillet lagres lokalt ved endringer og hvert sekund mens klokken går. Etter 24 timer uten lagring utløper kopien. Øving i /host og solospill lagres ikke.

Lenken gir tilgang til spillerne med navn, avatarer, spørsmål og svar. Del den bare med familien. Originalbildene åpnes lokalt på TV-en. Last dem inn igjen hvis du oppdaterer TV-siden. /host er kun for øving.

Hvis et bilde mangler under en bildeoppgave, stopper klokken. Velg **Last inn familiebilder på nytt**, marker alle filene i **private-family** og trykk **Fortsett**.

## Før avreise

Test med flere telefoner på ulike nett. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) er en midlertidig testtjeneste uten garantert oppetid. Ta en prøve på hotellet før dere begynner.

På denne PC-en ligger verktøyet i **.hotel-tools/cloudflared.exe**. Ved flytting til ny Windows-PC bruker du [Cloudflares Windows-utgave 2026.12.2](https://github.com/cloudflare/cloudflared/releases/tag/2026.12.2), filen cloudflared-windows-amd64.exe. Lagre den med navnet ovenfor. Startprogrammet sjekker filens SHA-256. Installer avhengighetene med **npm ci** og bygg med **npm run build** etter kodeendringer.
