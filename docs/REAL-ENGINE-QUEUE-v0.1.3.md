# Echte Zonos-Engine: gemeinsame Warteschlange in v0.1.3

Der zusätzliche GPU-Test hat den veröffentlichten Runtime-Stand von v0.1.3
bestanden. Es wurden weder Modell noch Engine oder Audioausgabe ersetzt.
Produktcode musste für diesen Test nicht geändert werden.

## Umgebung

- Chromium 153.0.8010.12, WebGPU mit NVIDIA/Ampere und `shader-f16`.
- Isoliertes Testprofil, echte gepinnte Modelldaten, tatsächliche WebAudio-Ausgabe.
- Reproduzierbare YouTube-Testseiten mit eigenen deutschen Beispielkommentaren.
  Die Prüfung verwendet keine Live-YouTube-Kommentare.
- Die Engine wurde vor den Videos geöffnet und aktiviert. Kein vorsorgliches
  Neuladen einer YouTube- oder Engine-Seite im getesteten Bedienablauf.
- Drei Stimmen im Wechsel: Liesel, Wolfgang und Sakura. Dies ist keine erneute
  Einzelprüfung aller sechs Stimmen und keine subjektive Hörqualitätsbewertung.

## Geprüfter Ablauf

1. Kommentar A aus Video A starten und über YouTube pausieren.
2. Zu einem zweiten Tab mit Video B wechseln und Kommentar B mit **+** anhängen.
3. Im ersten Tab per SPA-Navigation zu Video C wechseln und Kommentar C anhängen.
   Alle drei Testkommentare haben bewusst dieselbe lokale Kommentar-ID.
4. Prüfen: A bleibt aktuell; B und C stehen in dieser Reihenfolge in derselben
   Warteschlange. Die Wiedergabe bleibt pausiert; es gibt genau einen Stimmen-Tab.
5. Den ersten Tab vollständig zu Video D navigieren und schließen. A, B und C
   bleiben unverändert erhalten.
6. Im zweiten Tab fortsetzen und die tatsächliche Ausgabe von A, B und C bis zum
   Ende beobachten. Nichtleere PCM-Daten, RMS und das Ende aller geplanten
   WebAudio-Puffer werden pro Kommentar geprüft.
7. Engine schließen, Netzwerk offline setzen, im weiterhin offenen YouTube-Tab
   erneut **+** wählen und die neue Engine einmal aktivieren. Spracherzeugung und
   Wiedergabe aus dem Cache funktionieren ohne Neuladen der YouTube-Seite.

## Gemessene Audioausgabe

| Kommentar               | Stimme   | Samples bei 44,1 kHz |  Dauer |    RMS | Beendete / geplante Puffer |
| ----------------------- | -------- | -------------------: | -----: | -----: | -------------------------: |
| A                       | Liesel   |              258.720 | 5,87 s | 0,0867 |                      9 / 9 |
| B                       | Wolfgang |              261.660 | 5,93 s | 0,1086 |                    10 / 10 |
| C                       | Sakura   |              170.520 | 3,87 s | 0,0667 |                      5 / 5 |
| B nach Offline-Neustart | Liesel   |              194.040 | 4,40 s | 0,0914 |                      6 / 6 |

Die gemessene Reihenfolge ist A → B → C. Danach sind aktueller Kommentar und
Warteschlange leer. Auch die Offline-Wiederholung endet vollständig. Keine
Seiten-/JavaScript- oder Console-Errors im Lauf. Der erfolgreiche Test dauerte
32,5 Sekunden einschließlich Teststart; die Initialisierung aus dem warmen Cache
benötigte 3,15 Sekunden. Der erste Lauf hatte zuvor rund 921 MB Modelldaten geladen.

Die Messung erfasst PCM an WebAudio und die abgeschlossenen Wiedergabepuffer.
Das Dekodieren der Sprecherreferenzen in `OfflineAudioContext` wird ausdrücklich
nicht als Kommentarwiedergabe gezählt. Der Testbrowser war stumm geschaltet;
der Test macht keine Aussage über Lautsprecher oder die persönliche Hörqualität.

Testquelle: [shared-queue.spec.ts](../tests/integration/shared-queue.spec.ts).
Modelle und Runtime-Prüfsummen wurden zusätzlich mit `scripts/verify-build.mjs`
gegen die gepinnte Herkunft geprüft. Die Ergebnisse gelten für diese Umgebung;
eine weitere GPU oder eine andere Chrome-Version ist damit nicht automatisch geprüft.
