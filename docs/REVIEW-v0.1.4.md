# Gezielte Bereinigung und unabhängige Nachprüfung – v0.1.4

## Vier Änderungen

1. **Kapselung:** Der Controller übernimmt eine eigene Kopie jedes akzeptierten
   Kommentars. Da alle Felder Strings sind, genügt eine flache Kopie. Nachträgliche
   Änderungen beim Aufrufer verändern weder Queue noch spätere Spracherzeugung.
   Regressionstests decken `play`, `enqueue` und die Isolation von Snapshots ab.
2. **Schnittstelle und Bezeichner:** `initialize()` ist intern. `getOrAssignVoice()`,
   `commentKey`, `PreparedCommentAudio` und `sendEngineMessage()` benennen Aufgabe
   und Nebenwirkungen genauer. Die öffentliche Controller-Schnittstelle besteht
   aus Aktivierung, Befehlen, Snapshot und Freigabe.
3. **GPU-Testhilfen:** Beide echten Engine-Tests verwenden gemeinsame kleine
   Funktionen für Browseraufbau und Audiomessung. Playback-Prüfungen, Schreiben
   der Nachweise und die reine WAV-Kodierung sind getrennt. Es gibt kein neues
   Testframework und keine zusätzliche Abhängigkeit. Auch der Sechs-Stimmen-Test
   benötigt kein vorsorgliches Neuladen des Stimmen-Tabs mehr.
4. **CSS:** Content-Styles liegen in einer regulären CSS-Datei und unterliegen
   damit vollständig der Format-/Lint-Prüfung. Vite bindet sie als Text in das
   Content Script ein. Der einzelne `!important`-Override bleibt gezielt begründet,
   damit YouTube ausgeblendete Erweiterungsknöpfe nicht sichtbar machen kann.

Die vorhandene Modulaufteilung, Engine und Modellrevision bleiben erhalten.
Die Konventionen gelten für TypeScript; das Projekt enthält keinen eigenen Python-Code.

## Validierung

- 78 Unit-/DOM-/Paketierungs-/Windows-Setup-Tests bestanden. Neu sind zwei
  Kapselungsfälle und die Prüfung von WAV-Header, Sample-Reihenfolge und Clipping.
- Zwölf Browser-Tests der echten Erweiterung bzw. entpackten Installationsanleitung
  bestanden. Die CSS-Einbindung wurde zusätzlich über berechnete Farben im hellen
  und dunklen Layout sowie verborgene Controls geprüft.
- Beide echten GPU-Tests bestanden unter Chromium 153 / NVIDIA Ampere mit dem
  vorhandenen Modell-Cache: alle sechs Stimmen plus Offline-Neustart (59,1 s)
  und die gemeinsame Warteschlange über Videos/Tabs mit geschlossenen Quellen
  plus Offline-Neustart (29,1 s).
- Für jede geprüfte Ausgabe waren echte PCM-Daten vorhanden und alle geplanten
  Wiedergabepuffer beendet. Keine erfassten Seiten-/Console-Errors.
- Vollständige Typprüfung, Format/Lint ohne offene Diagnosen, Build und Paketprüfung
  bestanden. Ausführbarer Code und Runtime-Prüfsummen wurden geprüft.

## Unabhängiger Review

Ein an der Implementierung unbeteiligter Reviewer prüfte den integrierten Diff
und führte 38 gezielte Tests für Controller, Hintergrund, Content-Lebenszyklus
und WAV-Kodierung aus. Alle bestanden; keine offenen Blocker gefunden.

Bestätigt wurden die Kopie der flachen Kommentarobjekte, konsistente Aufrufer der
umbenannten Methoden, die Trennung der Testhilfen sowie unveränderte native
Audioaufrufe und CSS-Selektoren. Weitere Abstraktionsschichten waren nicht nötig.

Die Browser-/GPU-Prüfungen verwenden reproduzierbare YouTube-Testseiten. Engine
und Modelle sind echt; eine persönliche Hörabnahme oder eine Aussage über jede
GPU-/Chrome-Kombination ist damit nicht verbunden.
