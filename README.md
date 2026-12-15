# Zonos Comment Reader

YouTube-Kommentare mit sechs Stimmen vorlesen — lokal in Chrome mit
**ZONOS3-Mini**. Die Auswahl und Steuerung bleiben auf YouTube; ein eigener
Stimmen-Tab übernimmt die Spracherzeugung.

## Installieren

1. Unter [Releases](https://github.com/Lexoniarus/zonos-comment-reader/releases/latest)
   `zonos-comment-reader-v0.1.0.zip` herunterladen und entpacken.
2. `chrome://extensions` öffnen und **Entwicklermodus** einschalten.
3. **Entpackte Erweiterung laden** wählen und den entpackten Ordner auswählen,
   in dem `manifest.json` liegt.
4. Bereits geöffnete YouTube-Seiten neu laden. Eine normale Videoseite öffnen
   und zu den Kommentaren scrollen.
5. Bei einem Kommentar **Vorlesen** anklicken. Im neu geöffneten Stimmen-Tab
   einmal **Stimmen starten** wählen. Der erste Start lädt die benötigten
   Modelldaten herunter. Danach zurück zu YouTube wechseln und den Stimmen-Tab
   geöffnet lassen.

Bei einem Update das neue ZIP entpacken, den Ordner unter `chrome://extensions`
aktualisieren bzw. neu laden und YouTube neu laden. Bei einer Neuinstallation
unter einem anderen Erweiterungspfad kann Chrome einen separaten Modell-Cache
anlegen. Der Download ist kein Bestandteil des kleinen Erweiterungs-ZIPs.

## Bedienung

- **Vorlesen** startet einen Kommentar und ersetzt die bisherige Warteschlange.
- **+** fügt einen Kommentar einmalig hinzu. Bei bereiter Engine beginnt eine
  ruhende Warteschlange automatisch.
- **10 geladene Kommentare** startet bis zu zehn bereits geladene, sichtbare
  Kommentare in ihrer angezeigten Reihenfolge. Aufgeklappte Antworten zählen mit.
- **Start / Pause**, **Weiter** und **Stoppen** steuern die Wiedergabe.
- **Sechs im Wechsel** verteilt Stimmen pro Autor. Wiederkehrende Autoren
  behalten ihre Stimme innerhalb des aktuellen Videos. Alternativ eine einzelne
  Stimme für alle Kommentare auswählen.
- **Zonos-Tab öffnen** hilft bei Einrichtung oder Fehlern; das Symbol der
  Erweiterung öffnet ebenfalls den vorhandenen Stimmen-Tab.

Die sechs Sprecher sind **Liesel, Wolfgang, Sakura, Imogen, Rupert und Wyatt**.
Die Ausgabe ist auf Deutsch eingestellt, auch für ursprünglich englische
Sprecher-Presets. Ausländische Namen und gemischtsprachige Kommentare können
entsprechend anders ausgesprochen werden.

Autorennamen und Bedienungstexte werden nicht gesprochen. Ausgeschriebene
Webadressen werden entfernt und Zeilenumbrüche vereinheitlicht. Zwischen
Kommentaren liegt eine kurze Pause. Beim Video-Wechsel, Neuladen oder Schließen
des aktiven YouTube-Tabs wird die Wiedergabe gestoppt. Tab-Wechsel allein
unterbrechen sie nicht. Ein neuer Vorleseauftrag aus einem anderen YouTube-Tab
übernimmt die Wiedergabe.

## Voraussetzungen und Grenzen von v0.1

- Desktop-Chrome **120 oder neuer** mit funktionsfähigem WebGPU, aktueller
  Grafikunterstützung und aktivierter Hardwarebeschleunigung. Die verwendeten
  JavaScript-APIs benötigen einen aktuellen Chrome; Mindeststand siehe Manifest.
- Eine GPU mit ausreichend verfügbarem Speicher sowie etwa **1 GB Browser-Speicher**
  für die Standardmodelle und Stimmen. Die genaue Größe zeigt der Download an;
  RAM-/GPU-Bedarf liegt darüber und hängt vom Gerät ab.
- Beim ersten Laden Internetzugriff auf Hugging Face. Danach kann die Engine
  aus dem Modell-Cache auch ohne Netz starten. YouTube selbst benötigt weiterhin
  eine Verbindung zum Laden neuer Seiten oder Kommentare.
- Der Stimmen-Tab bleibt geöffnet. Nach dem Schließen wird beim nächsten
  Vorleseauftrag erneut ein Stimmen-Tab gestartet und Audio einmal aktiviert.
- Normale `www.youtube.com/watch?v=...`-Seiten; Shorts, Livechat und andere
  Webseiten sind in dieser ersten Version nicht unterstützt.
- Kommentare werden aus der geladenen Seite gelesen. Die Erweiterung scrollt
  nicht automatisch und klappt Antworten nicht selbst auf. YouTube kann seine
  Seitenstruktur ändern; fehlende Schaltflächen bitte als Issue melden.
- Ein Stimmen-Tab und eine aktive Warteschlange pro Browserprofil. Die Queue
  wird nach einem Browser-Neustart nicht wiederhergestellt.

Kein Python-Backend, kein Konto und kein API-Schlüssel erforderlich.

## Datenschutz und Berechtigungen

Spracherzeugung und Wiedergabe erfolgen auf deinem Gerät. Kommentartexte und
erzeugtes Audio werden nicht hochgeladen. Die Erweiterung enthält keine
Telemetrie und speichert keine dauerhafte Kommentar- oder Audiobibliothek.
Beim Modelldownload erhält Hugging Face wie bei anderen Downloads die üblichen
Verbindungsdaten, aber keine Kommentartexte. Details: [PRIVACY.md](PRIVACY.md).

`storage` speichert den Stimmenmodus und den flüchtigen Sitzungszustand;
`unlimitedStorage` unterstützt den großen lokalen Modell-Cache. Der Zugriff auf
YouTube dient Kommentarerkennung und Bedienung. Die übrigen freigegebenen Hosts
werden ausschließlich für den festgelegten Modelldownload einschließlich seiner
Hugging-Face-CDN-Weiterleitungen verwendet. Die Erweiterung benötigt keine
allgemeine Berechtigung zum Lesen des Browserverlaufs.

## Selbst bauen

Benötigt: Node.js **24 LTS**, npm und Git nur zum erneuten Bauen der Engine.

```sh
npm ci
npm run check
npm run package
```

Der geprüfte Browser-Runtime-Build ist unter `vendor/zonos/` eingecheckt.
`npm run build` benötigt deshalb keinen Modell- oder Engine-Download. Die ZIP-Datei
und ihre SHA-256-Prüfsumme entstehen unter `release/`.

Die Engine ist auf Commit `a50e14117d99181ba7f28047b451ba03ba1a09a9` und
Modellrevision `2921b8821772b0bd10a04456863d21abf9d2f283` festgelegt. Sie kann
unabhängig reproduziert werden:

```sh
npm run engine:build
npm run build
```

Dies lädt Quellcode und Build-Werkzeuge in `.engine-source/`, aber keine
Modellgewichte. Änderungen, Lizenzen und SHA-256-Hashes stehen in der
mitgelieferten Herkunftsdatei. Abhängigkeiten sind in Lockfiles festgehalten.

## Tests

```sh
npm test
npx playwright install chromium
npm run build
npm run test:e2e
```

Die Browser-Tests laden die echte Erweiterung in ein isoliertes Testprofil.
Nur in einer temporären Kopie ersetzen sie die Engine durch deterministisches
Testaudio und verwenden YouTube-Testseiten. Dadurch prüfen sie Nachrichten,
Bedienung und Lebenszyklus ohne Modelldownload. Keine Anwendungsserver nötig.

Die getrennte echte GPU-Prüfung lädt die echten Modelldaten und prüft sechs
Stimmen plus Offline-Neustart:

```sh
npm run test:real
```

Optional: `ZCR_CHROMIUM_PATH` für einen vorhandenen Chromium-Build,
`ZCR_REAL_PROFILE` für den isolierten Modell-Testcache und `ZCR_EVIDENCE_DIR`
für Messdateien/Screenshots. Die Tests schließen nur die von ihnen selbst
geöffneten Browserinstanzen.

Die Softwareprüfungen ersetzen keine persönliche Hörabnahme aller Stimmen.

## Aufbau und Entwicklung

- Content Script: geladene Kommentare erkennen und Bedienelemente ergänzen.
- Service Worker: Nachrichten prüfen, einen Stimmen-Tab vermitteln und den
  aktiven Quelltab verfolgen. Er besitzt keine laufende Audiowiedergabe.
- Stimmen-Tab: Warteschlange, Autoren/Stimmen-Zuordnung, Engine und WebAudio.
- Pro Kommentar wird ein zusammenhängender Stream abgespielt; höchstens der
  nächste Kommentar wird vorab erzeugt. Abgebrochene Ergebnisse werden verworfen.

Implementiert mit getrennten Zuständigkeiten für Engine/Audio und YouTube/UI,
anschließend integriert und unabhängig auf Lebenszyklusfehler geprüft.

## Lizenz

MIT für die Erweiterung und den Zonos-Runtime-Code. Die separat geladenen
Zonos-Modellgewichte werden von Zyphra unter Apache 2.0 veröffentlicht.
Herkunft und vollständige Hinweise: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
