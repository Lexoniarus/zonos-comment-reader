# Datenschutz

Zonos Comment Reader verarbeitet die von dir ausgewählten YouTube-Kommentare
lokal im Browser und erzeugt Audio mit ZONOS3-Mini auf deinem Gerät.

- Kein Versand von Kommentartexten oder Audio an externe Dienste.
- Keine Analyse, Werbung, Konten oder Telemetrie.
- Der Stimmenmodus wird lokal gespeichert. Aktueller Kommentar, Warteschlange
  und der zuletzt verwendete Tab für den Rücksprung zu YouTube liegen nur im
  flüchtigen Sitzungsspeicher/in Arbeitsspeicher.
- Keine dauerhafte Kommentar- oder Audiohistorie.
- Festgelegte Modelldateien, Stimmen-Presets und Metadaten werden von
  huggingface.co und dessen Download-CDNs geladen und im Browser-Cache gespeichert.
  Dabei erhält der Downloadanbieter übliche Verbindungsdaten wie die IP-Adresse.
  Kommentartexte sind kein Bestandteil dieser Anfragen.
- YouTube bleibt eine externe Website mit eigenen Datenschutzbedingungen.

Die Erweiterung verwendet `storage`, `unlimitedStorage`, `scripting`, Seitenzugriff auf
`https://www.youtube.com/*` und Netzwerkzugriff auf Hugging-Face-Downloadhosts.
Ausführbarer Runtime-Code wird mit der Erweiterung ausgeliefert.
`scripting` richtet bereits geöffnete YouTube-Seiten mit den lokalen
Bedienelementen ein, damit diese nicht manuell neu geladen werden müssen.

Deinstallation entfernt die Erweiterungsdaten einschließlich Modell-Cache nach
den üblichen Chrome-Regeln. Bei Support-Issues bitte nur freiwillig gewählte
Beispielkommentare und technische Fehlermeldungen angeben.
