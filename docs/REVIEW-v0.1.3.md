# Gemeinsamer Vorleser und Nachladeprobleme – v0.1.3

## Verhalten

Der Stimmen-Tab kann vor den Videos geöffnet und einmal aktiviert werden. Alle
YouTube-Videoseiten bedienen danach dieselbe Warteschlange: **+** hängt an,
**Vorlesen** ersetzt die Wiedergabe. Video-/Tabwechsel und das Navigieren,
Neuladen oder Schließen einer YouTube-Seite unterbrechen übernommene Kommentare
nicht. Pause, Weiter, Stoppen und Stimmenwahl sind gemeinsam.

Der Controller verarbeitet reine Vorlesebefehle und besitzt keine Browser- oder
Video-Sitzung mehr. Die Video-ID bleibt am Kommentar für Zuordnung und
Duplikaterkennung erhalten. Der zuletzt verwendete Tab ist nur eine Rücksprunghilfe
im Stimmen-Tab. Stimmen pro Autor bleiben während der Vorlesesitzung erhalten.

## Reproduzierte Ursachen und Korrekturen

- Die alte Queue wurde bei einem neuen Quelltab oder Video implizit ersetzt.
  Diese Besitzregel und automatische Stopp-/Verwerfungsbefehle sind entfernt.
- Ein fehlendes zwischengespeichertes Bereitschaftsmerkmal hielt Aufträge fest,
  obwohl die Engine lief. Stattdessen werden Zustellung und aktuelle Snapshots
  direkt mit dem Stimmen-Tab abgeglichen. Nicht zugestellte Befehle bleiben erhalten.
- Chrome meldet nach YouTubes SPA-Navigation im Nachrichtenabsender weiterhin die
  ursprüngliche Dokument-URL. Die alte Video-Gleichheitsprüfung wies neue Kommentare
  deshalb ab. Eine ausgewählte Kommentarquelle ist jetzt validierte Metadaten;
  spätere Navigation oder Schließen des Quelltabs macht den Auftrag nicht ungültig.
- Bereits offene YouTube-Dokumente werden mit lokalem `content.js` eingerichtet.
  Ein erneuter Start räumt eigene alte Controls und Listener auf, statt doppelte
  Bedienelemente anzulegen. Dafür kommt die Berechtigung `scripting` hinzu;
  die Zielseiten bleiben auf den bestehenden YouTube-Seitenzugriff beschränkt.
- Beim Wiederanzeigen/Fokussieren wird der Status abgeglichen. Eine verspätete
  ältere Antwort überschreibt keinen inzwischen eingegangenen Status.
- Der Stimmen-Tab lässt einen fehlgeschlagenen Verbindungsaufbau erneut versuchen,
  ohne dass die Seite manuell neu geladen werden muss. Die Engine-Erkennung
  berücksichtigt, dass Chrome ihre Tab-URL ohne allgemeine Tab-Berechtigung
  ausblenden kann.

## Unabhängige Nachprüfung

Ein an der Implementierung unbeteiligter Reviewer prüfte den integrierten Diff.
Er fand zwei weitere Fehler:

1. Der Startknopf war vor Abschluss des ersten Verbindungsaufbaus bereits aktiv.
   Ein schneller erster Klick verband nur erneut. Der Knopf wartet jetzt auf
   die initiale Registrierung; ein verzögerter Handshake ist als Regression getestet.
2. Beim Verlassen der Engine während der Zustellung konnten noch nicht zugestellte
   Aufträge gelöscht werden. Diese bleiben jetzt erhalten und werden über einen
   neuen Stimmen-Tab zugestellt. Der Test hält diesen Ereignisablauf gezielt fest.

Der Reviewer prüfte beide Korrekturen und die vereinfachte Metadatenprüfung erneut.
43 gezielte Tests bestanden unabhängig. Keine offenen Blocker im geprüften Bereich.

## Validierung

- 75 Unit-/DOM-/Paketierungs-/Windows-Setup-Tests bestanden.
- Zwölf Browser-Tests mit echter Erweiterung und deterministischem Testaudio
  bestanden. Der Erststart enthält kein vorsorgliches Neuladen des Stimmen-Tabs.
- Der Browser prüft Engine zuerst, mehrere Videos/Tabs, SPA- und vollständige
  Navigation, globales Pausieren/Fortsetzen/Weiter/Stoppen und Stimmenwechsel,
  Duplikate über Videogrenzen, geschlossene Quelltabs vor/nach Aktivierung,
  erneute Einrichtung bestehender Dokumente und Ersatz eines verlorenen Engine-
  Kontexts. Seitenfehler und Console-Errors werden vor dem Testabbau geprüft.
- Build, vollständige Typprüfung und Format-/Lint-Prüfung bestanden.
- Desktop- und schmale Engine-/Installationsansichten sowie der gemeinsame
  Wiedergabestatus sind als Screenshots geprüft. Die YouTube-Testseiten sind
  lokale Fixtures im isolierten Browserprofil; keine Anwendungsserver erforderlich.

Die Zonos-Runtime und Modellrevision sind unverändert. Nach der Veröffentlichung
wurde die gemeinsame Warteschlange zusätzlich mit echter GPU-Spracherzeugung
geprüft: [Messung mit der echten Engine](REAL-ENGINE-QUEUE-v0.1.3.md).
Die Prüfungen ersetzen keine persönliche Hörabnahme und garantieren nicht jede
GPU-/Chrome-Kombination.

## Update

Neue Dateien in denselben Erweiterungsordner kopieren und die Erweiterung einmal
unter `chrome://extensions/` neu laden. Einen noch offenen alten Stimmen-Tab
schließen und Zonos über das Erweiterungssymbol wieder öffnen. Im normalen Betrieb
erfordert ein Video-/Tabwechsel kein manuelles Neuladen. Bereits offene
YouTube-Seiten werden automatisch eingerichtet.
