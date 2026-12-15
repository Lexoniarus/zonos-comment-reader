# Erneuter Code-Review für v0.1.1

Datum: 15. Dezember 2026. Unabhängiger Agenten-Review des Erweiterungscodes
und anschließende erneute Prüfung der Einrichtung. Es handelt sich um einen
statischen Code-Review mit gezielten Regressionstests, nicht um ein vollständiges
Sicherheitsaudit des Sprachmodells oder aller Browser-/GPU-Komponenten.

## Gefunden und behoben

| Befund                                                                                                                                                   | Korrektur und Nachweis                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ein Kommentar, der nur einen Link enthält, ersetzt laufende Wiedergabe durch eine leere Warteschlange und lässt den Status auf „Wird vorgelesen“ stehen. | Vorlesbarer Text wird vor dem Ersetzen geprüft. Laufende oder pausierte Wiedergabe bleibt erhalten; ein Hinweis erklärt den nicht vorlesbaren Kommentar. Zwei Regressionstests decken beide Zustände ab. |
| „Start“ ist bei der ersten Nutzung aktiviert, führt vor der Audiofreigabe aber keine erkennbare Aktion aus.                                              | Der Knopf heißt in diesem Zustand „Einrichten“ und öffnet den Stimmen-Tab. Browser-Test prüft Einrichtung, Aktivierung und Rückkehr zu YouTube.                                                          |
| Beim ersten Wechsel einer alten manuellen Installation zum Windows-Helfer können zwei Chrome-Erweiterungen gleichzeitig aktiviert bleiben.               | Startanleitung, README und Kurztext erklären das Entfernen des alten Chrome-Eintrags oder das manuelle Aktualisieren im bisherigen Ordner. Danach YouTube neu laden.                                     |

## Zusätzlich geprüft

- Absender-/Tab-Prüfung, lokaler ausführbarer Code, Content Security Policy,
  festgelegte Modell-Downloads und sichere DOM-Ausgabe: im geprüften Bereich
  kein weiterer schwerwiegender Blocker gefunden.
- Windows-Helfer: Dateipfade sind gequotet; Installation und Update kopieren
  Dateien in den Benutzerordner. Keine Administratorrechte, keine Änderung von
  Chrome-Richtlinien und kein Löschen fremder Dateien.
- Der Windows-Test führt den Helfer mit `--no-open` in einem temporären
  Benutzerverzeichnis aus, einschließlich Leerzeichen und `&` im Pfad. Er prüft
  Erstinstallation und Update; Browser und Zwischenablage werden dabei nicht geöffnet.
- Lokale HTML-Anleitung: Windows-, POSIX- und UNC-Pfade sowie Clipboard-Fallbacks
  sind getestet. Der Browser-Test öffnet die aus dem Release-ZIP entpackte
  Anleitung, prüft Ordnerpfad, Kopierbedienung und Desktop-/schmale Darstellung.
  Es werden dabei keine externen Inhalte geladen.
- Neuer Stimmen-Tab: geführte Ersteinrichtung, Fortschritt, Hilfe und Rückkehr
  zu YouTube. Die Sprachausgabe bleibt auf Deutsch.

## Prüfungsergebnisse

- Lokal: 41 Unit-/DOM-/Windows-Setup-Tests bestanden.
- Acht Browser-Tests der geladenen Erweiterung bzw. entpackten Release-Anleitung bestanden.
- Linux-CI führt Build, Unit-/DOM-Tests, Browser-Tests und Paketprüfung aus;
  der native Windows-Test wird dort übersprungen und in einem eigenen Windows-Job ausgeführt.
- Die Zonos-Runtime und Modellrevision wurden nicht geändert. Die Prüfung aller
  sechs echten Stimmen und des Offline-Neustarts aus v0.1.0 bleibt deren Basis;
  die Einrichtung und Wiedergaberegressionen werden in v0.1.1 separat geprüft.

Die normale Installation ohne Entwicklermodus erfordert weiterhin eine
Chrome-Web-Store-Veröffentlichung. Die GitHub-Einrichtung macht den vorhandenen
Weg verständlicher, ersetzt aber keine Chrome-Sicherheitsregeln.
