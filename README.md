# Zonos Comment Reader

YouTube-Kommentare mit sechs Stimmen vorlesen — lokal in Chrome mit
**ZONOS3-Mini**. Die Auswahl und Steuerung bleiben auf YouTube; ein eigener
Stimmen-Tab übernimmt die Spracherzeugung.

## Installieren

**[Aktuelle Version herunterladen](https://github.com/Lexoniarus/zonos-comment-reader/releases/latest)**
und das ZIP vollständig entpacken.

### Unter Windows

1. **`Windows-Einrichtung.cmd` doppelklicken.** Die Erweiterung wird ohne
   Administratorrechte in deinen Benutzerordner kopiert. Der Helfer öffnet
   die bebilderte Anleitung und, wenn vorhanden, Chrome zur Einrichtung.
2. In Chrome **Entwicklermodus** einschalten und **Entpackte Erweiterung laden**
   wählen. Den vorbereiteten Ordnerpfad aus der Zwischenablage einfügen
   (Strg+V). Die Anleitung zeigt den Pfad ebenfalls an.
3. Die Erweiterung öffnet ihre Ersteinrichtung. **Stimmen starten** wählen,
   den ersten Download von ungefähr 1 GB abwarten und dann **Zu YouTube** wählen.
   Bereits offene YouTube-Seiten werden automatisch eingerichtet.

Danach findest du **Vorlesen** direkt unter den YouTube-Kommentaren. Der
Stimmen-Tab bleibt geöffnet; du musst für weitere Kommentare nicht dorthin wechseln.

**Was wird heruntergeladen?** Das GitHub-ZIP enthält nur die Erweiterung und
Anleitung (rund 0,3 MB). Die ungefähr 1 GB Modelldaten lädt dein Browser direkt
aus dem öffentlichen Zyphra-Repository auf Hugging Face. Sie laufen weder über
unser GitHub-Release noch über einen Server von uns. Danach bleiben sie im lokalen
Browser-Cache. Es ist kein eigener API-Schlüssel erforderlich.

### Unter macOS/Linux oder manuell

`START-HIER.html` öffnen und der Anleitung folgen. Ausgewählt wird der im ZIP
enthaltene Ordner **`Erweiterung`**, in dem `manifest.json` liegt. Diesen Ordner
an einem dauerhaften Ort aufbewahren. Node.js und Python sind zum Benutzen
der Erweiterung nicht erforderlich.

### Aktualisieren

Unter Windows den Helfer aus dem neuen ZIP erneut ausführen, anschließend in
`chrome://extensions` bei **Zonos Comment Reader** auf **Neu laden ↻** klicken.
Die Dateien werden im gleichen Ordner aktualisiert. Einen noch offenen alten
Stimmen-Tab schließen und Zonos über das Erweiterungssymbol wieder öffnen.
Bereits offene YouTube-Seiten werden automatisch eingerichtet.
Bei manueller Installation den Inhalt von `Erweiterung` in den bisherigen
Erweiterungsordner kopieren und dort ebenfalls **Neu laden ↻** wählen.

Der feste Ordner verhindert, dass jede ZIP-Version eine neue Erweiterung und
einen separaten Modell-Cache bekommt. Wer zuvor v0.1.0 an einem anderen Ort
installiert hat, kann diesen Ort manuell beibehalten; der erstmalige Wechsel
zum Windows-Helfer verwendet einen neuen Erweiterungspfad und kann einen erneuten
Modelldownload erfordern. In diesem Fall den alten Zonos-Eintrag in Chrome
entfernen, bevor der neue Ordner geladen wird.
Es soll immer nur eine Version der Erweiterung aktiviert sein.

### Warum bleibt der Entwicklermodus nötig?

Die GitHub-Version wird als entpackte Erweiterung installiert. Der Windows-Helfer
bereitet Ordner und Anleitung vor, verändert aber keine Chrome-Sicherheitsregeln.
Die normale Installation per **Zu Chrome hinzufügen** setzt eine Veröffentlichung
im Chrome Web Store voraus. Diese Version ist dort noch nicht veröffentlicht.
Siehe [Chrome-Verteilungsregeln](https://developer.chrome.com/docs/extensions/how-to/distribute).

## Bedienung

- **Vorlesen** startet einen Kommentar und ersetzt die bisherige Warteschlange.
- **+** hängt einen Kommentar an die gemeinsame Warteschlange an, auch aus
  anderen Videos oder Tabs. Bei bereiter Engine beginnt eine ruhende Warteschlange
  automatisch. Derselbe Kommentar wird innerhalb der laufenden Queue einmal aufgenommen.
- **10 geladene Kommentare** hängt bis zu zehn bereits geladene, sichtbare
  Kommentare in ihrer angezeigten Reihenfolge an die gemeinsame Warteschlange an.
  Laufende Wiedergabe oder Pause bleiben erhalten. Aufgeklappte Antworten zählen mit;
  bereits vorgemerkte Kommentare werden nicht doppelt hinzugefügt.
- **Start / Pause**, **Weiter** und **Stoppen** steuern die Wiedergabe. Solange
  die Stimmen noch nicht eingerichtet sind, führt **Einrichten** zum Stimmen-Tab.
- **Sechs im Wechsel** verteilt Stimmen pro Autor. Wiederkehrende Autoren
  behalten ihre Stimme während der Vorlesesitzung auch über Videos hinweg. Alternativ eine einzelne
  Stimme für alle Kommentare auswählen.
- **Zonos-Tab öffnen** hilft bei Einrichtung oder Fehlern; das Symbol der
  Erweiterung öffnet ebenfalls den vorhandenen Stimmen-Tab.

Die sechs Sprecher sind **Liesel, Wolfgang, Sakura, Imogen, Rupert und Wyatt**.
Die Ausgabe ist auf Deutsch eingestellt, auch für ursprünglich englische
Sprecher-Presets. Ausländische Namen und gemischtsprachige Kommentare können
entsprechend anders ausgesprochen werden.

Autorennamen und Bedienungstexte werden nicht gesprochen. Ausgeschriebene
Webadressen werden entfernt und Zeilenumbrüche vereinheitlicht. Zwischen
Kommentaren liegt eine kurze Pause. Der Stimmen-Tab ist ein allgemeiner Vorleser:
Du kannst ihn vor den Videos öffnen und einmal starten. Video- und Tab-Wechsel,
das Neuladen oder Schließen einer YouTube-Seite unterbrechen übernommene Kommentare
nicht. Pause, Weiter, Stoppen und Stimmenwahl wirken von allen YouTube-Videoseiten
auf dieselbe Warteschlange. **Vorlesen** ersetzt sie ausdrücklich,
**Stoppen** leert sie.

## Voraussetzungen und Grenzen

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
`unlimitedStorage` unterstützt den großen lokalen Modell-Cache. `scripting`
richtet bereits offene YouTube-Seiten ohne manuelles Neuladen ein. Der Zugriff auf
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
npm run package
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

Die gemeinsame Warteschlange lässt sich mit der echten Engine gezielt prüfen:

```sh
npm run test:real -- --grep "real WebGPU: shared queue"
```

Dieser Test startet die Engine vor den Videos, hängt Kommentare aus mehreren
Videos/Tabs an, navigiert und schließt den ursprünglichen Quelltab und prüft
anschließend die echte Audioausgabe in Reihenfolge. Ein Offline-Neustart aus dem
Modell-Cache gehört ebenfalls dazu. Ergebnisse des ausgeführten Tests für v0.1.3:
[Echte Engine und gemeinsame Warteschlange](docs/REAL-ENGINE-QUEUE-v0.1.3.md).

Optional: `ZCR_CHROMIUM_PATH` für einen vorhandenen Chromium-Build,
`ZCR_REAL_PROFILE` für den isolierten Modell-Testcache und `ZCR_EVIDENCE_DIR`
für Messdateien/Screenshots. Die Tests schließen nur die von ihnen selbst
geöffneten Browserinstanzen.

Die Softwareprüfungen ersetzen keine persönliche Hörabnahme aller Stimmen.

Das gezielte Architektur-Refactoring mit erneutem unabhängigem Review ist in
[REVIEW-v0.1.2.md](docs/REVIEW-v0.1.2.md) dokumentiert. Die gemeinsame Warteschlange
und die behobenen Nachladeprobleme beschreibt [REVIEW-v0.1.3.md](docs/REVIEW-v0.1.3.md).
Die vier gezielten Nacharbeiten an Kapselung, Benennung, GPU-Testhilfen und CSS
sind in [REVIEW-v0.1.4.md](docs/REVIEW-v0.1.4.md) dokumentiert.
Das korrigierte Anhängen von Zehner-Auswahlen und der erneute Code-Review sind in
[REVIEW-v0.1.5.md](docs/REVIEW-v0.1.5.md) dokumentiert.

## Aufbau und Entwicklung

- Content Script: geladene Kommentare erkennen und Bedienelemente ergänzen.
- Service Worker: Nachrichten prüfen, einen Stimmen-Tab vermitteln und bereits
  offene YouTube-Seiten einrichten. Er besitzt keine laufende Audiowiedergabe.
- Stimmen-Tab: Warteschlange, Autoren/Stimmen-Zuordnung, Engine und WebAudio.
- Pro Kommentar wird ein zusammenhängender Stream abgespielt; höchstens der
  nächste Kommentar wird vorab erzeugt. Abgebrochene Ergebnisse werden verworfen.

Die Einstiegsmodule starten jeweils eine kleine Application-Klasse. Diese besitzt
Zustand und Lebenszyklus; View-Klassen verwalten DOM und Ereignisbehandlung.
Textaufbereitung, Extraktion und Validierung bleiben reine Funktionen. Es gibt
keine zusätzliche Laufzeitbibliothek, Klassenhierarchie oder DI-Infrastruktur.

Engine-/Modellrevision und die sechs Stimmen stehen gemeinsam in
`config/zonos.json`. Der Engine-Build und die Erweiterung verwenden diese Datei.
Änderungen daran erfordern einen neuen Engine-Build, bevor paketiert werden kann.

Englische Bezeichner, TypeScript im Strict-Modus und Biome gelten für den eigenen
Code. PEP 8 betrifft Python; dieses Projekt enthält keinen eigenen Python-Code.
Der unveränderte Fremdcode unter `vendor/` wird über Herkunft und Prüfsummen
kontrolliert.

```sh
npm run format     # Formatieren und sichere Lint-Korrekturen
npm run check      # Lint/Format, Tests, vollständige Typprüfung und Build
```

## Lizenz

MIT für die Erweiterung und den Zonos-Runtime-Code. Die separat geladenen
Zonos-Modellgewichte werden von Zyphra unter Apache 2.0 veröffentlicht.
Herkunft und vollständige Hinweise: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
