# Julemesterskapet på hotell

1. Koble PC-en til strøm og TV-en med HDMI. Logg inn på hotellets nett i nettleseren først. Ha en mobil med internettdeling som reserve.
2. Dobbeltklikk på **START_HOTEL.bat** i prosjektmappen. La vinduet stå åpent. TV-siden åpnes på [denne PC-en](http://127.0.0.1:3017/).
3. Bildene i **private-family** lastes automatisk. Trykk **Q** og sjekk at alle 12 bildene er lastet inn. Trykk **Esc**. Bruk **F11** for fullskjerm.
4. Klikk på bakgrunnen på TV-en for å aktivere lyd. La alle skanne QR-koden og velge navn. De kan bruke hvert sitt nett. Når sjette lys tennes, velger du selv når du vil trykke **Start presentasjonen**. Under presentasjonen gir **P** pause, **mellomrom** neste deltaker, **Esc** gruppebildet og **R** ny presentasjon. Start mesterskapet fra gruppebildet når alle er klare.
5. Bruk **mellomrom** for å gå videre og **P** for pause. I lagkampen venter du til alle seks har låst hvert sitt bud. Lagkamerater ser hverandres bud og kan sende korte beskjeder. Like bud gir full uttelling. Med ulike bud teller halvparten av poengene for det nærmeste budet, inkludert bonuser. Styr fra PC-en.
6. Etter julehilsenen går du tilbake til lobbyen for å slette lagringen. Avslutt med **Ctrl+C** i servervinduet. Da slutter lenken å virke. En ny oppstart gir ny QR-kode.

## Styr tempoet

Når tiden går ut eller alle har svart, låses svarene. Trykk **mellomrom** for å vise fasiten. Spillerne ser poengene på mobilen helt til du går videre. Etter familiearkivet viser **mellomrom** hele seierspallen. Velg **Gå til lagkampen** når dere er klare. Alle lag begynner på null. Klokken gir lagene to minutter per pris. Ved tilleggstid kan de fortsatt svare. Under priskampen viser første trykk budene, neste trykk fasiten. Du styrer også når vinneren skal vises. Unngå å trykke mens folk fortsatt svarer. **P** setter spillet på pause. Mister en spiller forbindelsen før svaret er låst, stopper klokken når serveren oppdager det. Vent på spilleren og trykk **Fortsett**, eller velg **Fortsett likevel**. Et låst svar beholdes, og spørsmålet fortsetter.

## Gjennomgang før avreise

Åpne [Gjennomgang](http://127.0.0.1:3017/review) fra **Q** på TV-en. Trykk **Prøvespill** og deretter **G** for å komme tilbake. Øvingen har egne spillere og poeng. Slå av lyden i den vanlige TV-fanen hvis du hører dobbel musikk.

**Godkjenn** lagrer valget. Skriv et notat og velg **Må justeres** for å samle endringene til senere. **Hopp over** lar punktet stå åpent. Velg **Alle** for å gå tilbake. Endret innhold merkes for ny gjennomgang ved neste innlasting etter omstart. Ved endringer i spillereglene bør verten åpne de relevante mobiltestene på nytt.

Ta med hele **private-family** til Mac, også **Entrances.json** med fulle navn til presentasjonen og **Review.json** med vurderinger og notater. Begge ligger utenfor GitHub. Bare aktive spill lagres i den separate gjenopprettingsfilen.

## Testmeny på TV-en

Skann QR-koden og velg en spiller på mobilen. Trykk **Q** eller **Testmeny** på TV-en. Velg **Fyll med motspillere** for å spille mot øvingsspillere, eller **Fyll med statister** for å fylle presentasjonen uten ekstra konkurrenter. Åpne menyen igjen og trykk på rollen ved et navn for å bytte. Mobilene kan overta begge typer plasser i lobbyen.

Velg rundens navn for å vise introduksjonen eller et tall for å gå rett til spørsmålet. Hvert hopp nullstiller poengene og beholder spillerne. Når du avslutter spillet og går tilbake til lobbyen, fjernes øvingsspillerne.

## Hvis noen mister forbindelsen

Sett spillet på pause. La spilleren beholde fanen åpen og bytte til mobildata. Hvis fanen ble lukket, skann på nytt og velg samme navn så snart det er ledig. Hvis alle faller ut samtidig, sjekk PC-ens nett først. Bytt til internettdeling ved behov. Hvis mobillenken stopper, prøver spillet å opprette en ny. Skann den nye QR-koden når den vises. Hvis serveren stopper, åpner du **START_HOTEL.bat** på nytt på samme PC. Spillet gjenopprettes på pause. Skann den nye QR-koden og velg samme navn. Last inn bildene fra **private-family** på nytt ved behov. Vent på alle seks før du trykker **Fortsett**.

Hotellspillet lagres lokalt ved endringer og hvert sekund mens klokken går. Etter 24 timer uten lagring utløper kopien. Øving i /practice og solospill lagres ikke.

Lenken gir tilgang til spillerne med navn, avatarer, spørsmål og svar. Del den bare med familien. Originalbildene åpnes lokalt på TV-en. Både / og /host viser den samme lobbyen. Åpne /practice for en separat øving med seks simulerte spillere.

Hvis et bilde mangler under en bildeoppgave, stopper klokken. Velg **Last inn familiebilder på nytt**, marker alle filene i **private-family** og trykk **Fortsett**.

## Før avreise

Test med flere telefoner på ulike nett. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) er en midlertidig testtjeneste uten garantert oppetid. Ta en prøve på hotellet før dere begynner.

På denne PC-en ligger verktøyet i **.hotel-tools/cloudflared.exe**. Ved flytting til ny Windows-PC bruker du [Cloudflares Windows-utgave 2026.12.2](https://github.com/cloudflare/cloudflared/releases/tag/2026.12.2), filen cloudflared-windows-amd64.exe. Lagre den med navnet ovenfor. Startprogrammet sjekker filens SHA-256. Installer avhengighetene med **npm ci** og bygg med **npm run build** etter kodeendringer.
