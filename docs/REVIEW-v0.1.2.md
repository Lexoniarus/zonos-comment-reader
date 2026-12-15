# Architektur-Refactoring und unabhängiger Review für v0.1.2

Stand: 15. Dezember 2026. Ziel war ein schlankes Projekt mit klarer Zuständigkeit,
englischen Bezeichnern und überprüfbaren Fehlerpfaden.

## Änderungen

- Content Script, Hintergrund und Stimmen-Tab haben dünne Einstiegsmodule.
  Application-Klassen besitzen Zustand, Nachrichten und Lebenszyklus;
  View-Klassen besitzen Darstellung und DOM-Ereignisse. Reine Hilfsfunktionen
  bleiben Funktionen. Keine neue Laufzeitabhängigkeit oder Vererbungshierarchie.
- Eine fehlertolerante serielle Ausführung ordnet alle Hintergrundereignisse.
  Das verspätete Aufräumen eines alten Tabs kann keinen neuen Tab mehr löschen;
  ein Speicherfehler blockiert spätere Statusmeldungen nicht dauerhaft.
- Negative Engine-Antworten werden an die Oberfläche weitergegeben. Nicht
  zugestellte Startaufträge bleiben in der Warteschlange.
- Listener, Observer, Timer und eigene DOM-Elemente werden gezielt freigegeben.
  Veraltete asynchrone Antworten verändern keine neu gestartete Oberfläche.
  YouTube-Inhalte bleiben bei Wiederherstellung aus dem Browsercache bedienbar.
- `config/zonos.json` ist die gemeinsame Quelle für Stimmen und Engine-/Modell-
  Revisionen. Der Build liest keine TypeScript-Datei mehr mit regulären Ausdrücken.
- Biome prüft und formatiert eigenen Code einschließlich HTML, CSS und Tests.
  Strict-TypeScript umfasst auch Browser-/Integrationstests und Konfigurationen;
  Build-Skripte werden zusätzlich mit `checkJs` geprüft.
- Die Paketierung prüft Versionsgleichheit, Konfiguration und Runtime-Prüfsummen,
  bevor sie ein deterministisches ZIP erzeugt.

## Unabhängige Nachprüfung

Ein zusätzlicher, an der Implementierung unbeteiligter Reviewer prüfte den
integrierten Diff einschließlich Zustandsbesitz, Nachrichten, Lebenszyklus,
Konfiguration, Paketierung und Regressionstests. Er fand einen weiteren Fehler:
Eine vorübergehend abgelehnte Statusmeldung markierte den Stimmen-Tab dauerhaft
als getrennt. Die Korrektur unterscheidet Verbindungsaufbau und behebbare
Betriebsfehler. Spätere erfolgreiche Statusmeldungen räumen ihren Fehler auf;
eine fehlgeschlagene Aktivierung bleibt erneut ausführbar.

Drei zusätzliche Regressionstests sichern diese Fälle. Der Reviewer prüfte die
Korrektur erneut und führte 24 gezielte Tests unabhängig aus. Keine weiteren
Blocker im geprüften Bereich gefunden.

## Validierung und Grenzen

- 65 Unit-/DOM-/Paketierungs-/Windows-Setup-Tests bestanden.
- Acht Browser-Tests mit echter geladener Erweiterung und deterministischem
  Testaudio sowie der aus dem ZIP entpackten Installationsanleitung bestanden.
- Format/Lint ohne offene Diagnosen, vollständige Typprüfung und Build bestanden.
- Die drei Zonos-Runtime-Bundles sind bytegleich mit v0.1.1; Modellrevision und
  Stimmen unverändert. Kein neuer Modelldownload für dieses Refactoring.
- Die vorhandene Prüfung aller sechs echten Stimmen mit Offline-Neustart wurde
  für diesen unveränderten Runtime-Stand nicht wiederholt. Browser-Tests prüfen
  Ablauf und Integration, keine persönliche Hörabnahme und keine Garantie für
  jede GPU-/Chrome-Kombination. Dies ist kein vollständiges Sicherheitsaudit.
