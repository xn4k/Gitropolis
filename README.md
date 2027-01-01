# Gitropolis

[Live-Demo](https://gitropolis-xn4k.web.app/) · [Windows-Download](https://github.com/xn4k/Gitropolis/releases/download/v0.1.0/Gitropolis.exe)

![Night Drive im Gitropolis-Cockpit mit Regen und Neonreflexionen](docs/images/night-drive.jpg)

![Dateiansicht für LongRangeLab.vue mit Kennzahlen und Zeilenverlauf](docs/images/file-view.jpg)

*Klick auf ein Gebäude, um die Datei dahinter zu erkunden. Die Detailansicht zeigt die Zeilenzahl, die geschätzte Komplexität und die letzten Änderungen.*

Jede Textdatei wird zum Gebäude. Ein Zeitregler zeigt, wie die Stadt über die Git-Historie wächst. Die mitgelieferte WeatherApp-Stadt enthält 13 Stände mit zuletzt 140 Gebäuden und 15.136 Zeilen.

## Private Projekte im Browser

Wähle in der [Live-Demo](https://gitropolis-xn4k.web.app/) unter **Repo öffnen** einen lokalen Projektordner oder eine ZIP-Datei. Gitropolis verwendet nur Dateipfade und Größen, entpackt keine Dateien und lädt keine Projektdaten hoch. Auch wenn der Browser bei der Ordnerauswahl von „Hochladen“ spricht, bleibt das Projekt im Browser. Für lokale Städte gibt es keinen Teilen-Link. Mit WebGL 2 startet die Nachtfahrt automatisch.

Die Stadt zeigt den ausgewählten Stand ohne Git-Historie. Über 2.500 Dateien wechselt sie zur Viertelansicht. Bei mehr als 2.500 direkten Einträgen pro Viertel oder über 200.000 Dateien im Projekt wähle einen kleineren Ordner.

### Private GitHub-Repositories

Installiere [Gitropolis by xn4k](https://github.com/apps/gitropolis-by-xn4k/installations/new) für die gewünschten Repos. Öffne anschließend **Repo öffnen → Sign in with GitHub** und wähle ein freigegebenes privates Repository. Night Drive verbindet alle Viertel in einer Stadt. Gitropolis lädt die Dateistruktur mit einer einzigen GitHub-Anfrage und gruppiert die Gebäude nach Hauptordner. Über 2.500 sichtbare Dateien fasst die App größere Unterordner zu öffnungsfähigen Vierteln zusammen. Kürzt GitHub die Dateiliste, lädt die App stattdessen die oberste Ebene und öffnet Ordner auf Wunsch.

Für den Zugriff installierst du die App mit **Only select repositories**. Gitropolis akzeptiert nur Installationen mit lesendem Zugriff auf Contents und Metadata. GitHub erlaubt damit auch das Lesen von Dateiinhalten. Die Stadt verwendet nur Verzeichniseinträge und Größen. Firebase verarbeitet die Anmeldung und erstellt ein Benutzerkonto. Der GitHub-Zugriffstoken bleibt im Arbeitsspeicher der Seite. Private Städte haben keinen Teilen-Link. Abmelden löscht den lokalen Zugriff. Die Installation kannst du in den [GitHub-Einstellungen](https://github.com/settings/installations) entfernen.

## Start unter Windows

In der Live-Demo kannst du über **Repo öffnen** ein öffentliches GitHub-Repository eingeben. Die Stadt verwendet den aktuellen Stand des Standardbranches. Bei großen Repos stehen die Hauptordner als Viertel in der Stadt. Öffne ein Viertel per Doppelklick oder über das Detailfenster, um seine Unterordner und Dateien nachzuladen. Die Schaltfläche im Kopfbereich führt eine Ebene zurück. Mit WebGL 2 startet nach dem Import direkt Night Drive. Der Browser begrenzt die Demo auf 40 GitHub-Anfragen pro gleitender Stunde und hält geladene Verzeichnisse im Arbeitsspeicher vor.

Baue die App zuerst mit den Befehlen unter [Entwicklung](#entwicklung). Die ausführbare Datei entsteht im Projektordner.

1. Starte `Gitropolis.exe` per Doppelklick. Die App öffnet den Standardbrowser. Falls sich kein Tab öffnet, verwende die Adresse aus dem Konsolenfenster.
2. Drücke auf **Play**, um die Stadt ab dem ersten geladenen Commit wachsen zu sehen. Bei einer einzigen Version bleibt die Wiedergabe deaktiviert.
3. Über **Repo öffnen** kannst du einen lokalen Projektordner wählen, seinen absoluten Pfad angeben oder ein öffentliches GitHub-Repository wie `golang/example` eingeben. Dafür muss Git ab Version 2.31 im PATH liegen.
4. Zum Beenden im Konsolenfenster Strg+C drücken oder das Fenster schließen. Die mitgelieferte Beispielstadt ist auch offline und ohne Git verfügbar.

Die App nutzt ausschließlich die lokale Adresse `127.0.0.1` und versucht zuerst Port 4178. Ist dieser belegt, wählt sie einen freien Port. Die Startseite und die Schriften sind eingebettet. Für öffentliche GitHub-Projekte lädt Git eine temporäre Kopie ohne Login und ohne Checkout. Die App entfernt diese nach der Analyse. Lokale Projekte werden aus der Git-Historie gelesen. Änderungen ohne Commit bleiben unberücksichtigt.

## Night Drive

Nach einem GitHub-Import in der Live-Demo kopiert **Nachtfahrt teilen** einen Link zum Repo und zum optionalen Unterordner. Beim Öffnen lädt Gitropolis den aktuellen Stand des Standardbranches und startet Night Drive, sofern WebGL 2 verfügbar ist.

Wähle einen Commit in der Zeitleiste und klicke oben auf **Night Drive** oder drücke **N**. Auf kleinen Bildschirmen zeigt die Schaltfläche ein Auto. Der Autopilot fährt mit eingeschaltetem Radio los. Du kannst direkt in der WeatherApp starten oder vorher ein eigenes lokales oder öffentliches GitHub-Repository öffnen. Night Drive setzt WebGL 2 voraus.

Die Straßen entstehen aus den Kanten der Häuserblöcke. Der Autopilot bremst vor Kurven ab und bevorzugt Straßen, die er selten befahren hat. Auf der Karte siehst du Position, Richtung, Verzeichnis und eine nahe Datei. Im manuellen Modus führst du das Auto über Abbiegeentscheidungen und Zieltempo. Es hält selbstständig die Spur. Gibt es die gewünschte Abzweigung nicht, bleibt es auf einem befahrbaren Weg. Verkehr und Ampeln dienen der Atmosphäre.

| Taste | Während der Fahrt |
| --- | --- |
| P | Automatische Routenwahl oder manuelle Fahrt |
| W / S oder ↑ / ↓ | Zieltempo ändern, bis zum Stillstand oder maximal 75 km/h |
| A / D oder ← / → | Links oder rechts abbiegen, sofern die Kreuzung es erlaubt |
| Leertaste | Fahrt anhalten oder fortsetzen, Radio bleibt aktiv |
| R | Regen, Geräusche auf dem Dach und Wischer umschalten |
| M | Gesamten Ton ein- oder ausschalten |
| H / F | Bedienleiste ausblenden oder Vollbild umschalten |
| Esc | Bedienung wiederherstellen oder zur Stadtansicht zurückkehren |

**Gitropolis FM** spielt den für die App mit Sound erzeugten Instrumentaltitel *Midnight Merge* in einer Schleife von 96 Sekunden. Der Pausenknopf im Radio schaltet nur die Musik ab. Über das Ordnersymbol kannst du eine Audiodatei von deinem Rechner abspielen. Diese bleibt im Browser und wird beim Verlassen der Fahrt wieder freigegeben. Bei der nächsten Fahrt startet der eingebaute Titel.

## Steuerung

| Aktion | Maus oder Tastatur |
| --- | --- |
| Drehen und neigen | Links ziehen |
| Verschieben | Rechts ziehen oder Umschalt + ziehen |
| Zoomen | Mausrad oder + und − |
| Gebäude untersuchen oder anfliegen | Klick oder Doppelklick |
| Rundgang starten | G oder Fußspuren |
| Laufen und umsehen | WASD und ziehen, Umschalt für schnelleres Gehen |
| Einen Commit wechseln | Pfeil links oder rechts |
| Zeitreise abspielen | Play oder Leertaste bei aktivem Stadtfenster |
| Datei suchen | / oder Strg+K |
| Ansicht zurücksetzen | R |
| Automatisch drehen | O |
| Dialog oder Auswahl schließen | Esc |
| Hilfe anzeigen | ? |

Für die Straßenansicht ist WebGL 2 erforderlich. Ohne WebGL zeigt Gitropolis eine isometrische Canvas-Ansicht mit auswählbaren Gebäuden, Zeitleiste, Filtern und Kamerasteuerung.

## Was die Stadt zeigt

- **Grundstück.** Pro geladenem Verlauf bleibt jeder Dateipfad an einer festen Stelle. Dateien aus gemeinsamen Hauptordnern werden räumlich gruppiert. Nach einer Umbenennung entsteht ein neues Gebäude. Eine andere Auswahl von Commits kann den Stadtplan verändern.
- **Höhe.** Die Schätzung beginnt bei 1. Für je 25 Zeilen sowie bestimmte Schlüsselwörter und logische Verknüpfungen kommen Punkte hinzu. Die Darstellung skaliert große Werte gedämpft und begrenzt Spitzen. Kommentare und Zeichenketten können die Schätzung beeinflussen.
- **Sprachen.** Die Zuordnung folgt Dateiendungen. Die Legende zählt Dateien. Klick auf eine Zeile blendet die übrigen Farben ab.
- **Aktivität.** Anzahl der Commits, die den jeweiligen Pfad im geladenen Zeitraum berührt haben, einschließlich seiner Anlage. Ruhende Dateien können bei einem begrenzten Zeitraum bei 0 starten.
- **Baustellen.** Gelb-schwarze Dächer markieren erkannte TODO-, FIXME- und HACK-Vermerke. Das ist eine Heuristik. Die Legende bietet den Filter an, sobald es Treffer gibt.
- **Zeilen.** Ausgewertete UTF-8-Textdateien einschließlich Leerzeilen, Dokumentation und Konfiguration. Unter anderem sind Binärdateien, verbreitete Lockfiles, Umgebungsdateien, generierte Ordner und Dateien über 1 MiB ausgeschlossen.
- **Zeit.** Bei Zusammenführungen zählt der erste Elternteil. Bei der WeatherApp ergeben 24 insgesamt erreichbare Commits deshalb 13 Schritte. Für eigene Projekte lädt Gitropolis standardmäßig bis zu 80 Stände ab HEAD. Ein anderes Limit zwischen 1 und 240 lässt sich mit `Gitropolis.exe -limit 120` setzen.

Die Analyse ist für kleine bis mittlere Projekte ausgelegt. Pro Stand sind höchstens 2.500 sichtbare Dateien möglich, im gesamten Ausschnitt 6.000 unterschiedliche Pfade und 250.000 Einträge. Lesbare Objekte sind zusammen auf 128 MiB begrenzt. Bei sehr großen Projekten hilft ein kleineres Verlaufslimit.

## Beispiel und Datenschutz

`web/public/weather.json` enthält Pfade, Kennzahlen und Commit-Metadaten aus der öffentlichen [WeatherApp](https://github.com/xn4k/WeatherApp/tree/d8749cb4cf8d9dc3a4a5460292289b4d0267d81d). Für die Demo ersetzt der Projektname die Autorennamen. Die App enthält keine Quelltexte der WeatherApp. Neu geöffnete Repositories werden nicht als Beispiel gespeichert. Nach einem Neuladen startet die Beispielstadt.

## Entwicklung

Für den Neubau werden Go ab 1.17, Git ab 2.31 und Node.js 22.14 oder neuer benötigt. Aus dem Projektordner in PowerShell ausführen.

```powershell
Set-Location web
npm ci
npm test
npm run build
Set-Location ..
go test ./...
go vet ./...
go build -trimpath -ldflags "-s -w" -o Gitropolis.exe .
.\Gitropolis.exe
```

Der Go-Server bettet `web/dist` beim Kompilieren ein. Für die Entwicklung mit Live-Reload zuerst den gebauten Server mit `-no-open -port 4178` starten. Danach in einem zweiten Fenster im Ordner `web` den Befehl `npm run dev` verwenden. Der Vite-Server erwartet `http://127.0.0.1:5173`. Der optionale GitHub-Test wird über die Umgebungsvariable `GITROPOLIS_TEST_GITHUB=1` aktiviert.

Für die gehostete Demo erzeugt `npm run build:spark` im Ordner `web` den statischen Build mit GitHub-Anmeldung. Die öffentliche App-Kennung steht in `web/.env.spark`. Das Client Secret gehört ausschließlich in die Anbieterkonfiguration von Firebase Authentication.

Für eine andere eingebaute Beispielstadt kannst du die JSON-Ausgabe von `Gitropolis.exe -export "C:\Projekte\MeinRepo"` als UTF-8 unter `web/public/weather.json` speichern und beide Teile neu bauen. Die Lizenztexte der verwendeten Bibliotheken und Schriften stehen in `web/public/NOTICE.txt`.
