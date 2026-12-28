# SpaceFlightSim

Orbitaler Weltraumflug-Simulator als Web-App in 2D und 3D, mit reinem HTML5, CSS und JavaScript, ohne Abhängigkeiten und ohne Build-Schritt.
Grundlage ist der [Projektplan](https://claude.ai/artifact/FT55hLcwAC6axS9gjYkWvB).

## Starten

```sh
python3 -m http.server 8000   # dann http://localhost:8000 öffnen
npm test                      # Physik-Tests (Node 22)
```

Ein Webserver ist nötig (ES-Module); nach dem ersten Laden läuft das Spiel auch offline.

## Steuerung

| Taste | Aktion |
|---|---|
| W / S, X | Schub mehr / weniger, aus |
| A / D | Drehen |
| T | Lagehilfe: aus, halten, prograd, retrograd, Knoten, Ziel |
| Pfeiltasten | Steuerdüsen |
| B, P, U, G | Knoten, Fallschirm, Abdocken, Tanken |
| C, 4, 5, 6 | Ziel wählen, Schiff parken, Ziel steuern, Treibstoff geben |
| Esc | Pause: Missionslog, Flotte, Optionen, Datei sichern und laden |
| Leertaste | Stufe trennen |
| 0 | Solarflügel aus- und einfahren |
| , / . | Zeitraffer |
| Mausrad, + / −, M | Zoom, Karte |
| K + 1–3, 1–3 | Speichern, Laden |
| L, R | Autosave laden, Neustart |

## Auf dem Handy

Beide Versionen zeigen auf Touch-Geräten Bildschirmtasten: Flugsteuerung unten, Zeitraffer, Lagehilfe, Karte und Menü (Speichern, Laden, Neustart) oben. Zwei Finger zoomen, in 3D dreht ein Finger die Kamera. Hoch- und Querformat.

## Stand (Version 1.0, Schritte 1–12 des Plans)

- [x] Physik mit festem Takt, exakte Umlaufbahnen, Mond, Zeitraffer
- [x] Landen und Absturz, Spielstände, offline
- [x] Manöverknoten mit Vorschau und Countdown (`B`)
- [x] Vierzehn Missionen mit Hinweisen, darunter Stationsbau und Satelliten um die Heimat und um den Mond
- [x] Atmosphäre, Wiedereintrittshitze, Fallschirm (`P`)
- [x] Station in 150 km: Rendezvous, Docking, Tanken (`G`), Abdocken (`U`)
- [x] Eigene Schiffe parken (`4`, stabile Umlaufbahn oder Boden), ein weiteres starten und daran andocken: beide brauchen einen Kopplungsstutzen, Treibstoff fließt in beide Richtungen (`G`, `6`), die Steuerung lässt sich wechseln (`5`)
- [x] Strom: Batterie, Solarzellen, Schatten hinter Planet und Mond. Drehen, Lagehilfe und Steuerdüsen brauchen Ladung
- [x] Funk: Antenne und Parabolantenne, sechs Bodenstationen, geparkte Schiffe als Relais, Sichtverbindung nötig. Ohne Funk keine Manöverplanung
- [x] Pause mit Missionslog, Flottenübersicht (umbenennen, als Ziel wählen, steuern, entfernen) und Speicherstände als Datei
- [x] Textgröße und „Weniger Bewegung“ in den Optionen
- [x] Grafikstufen (automatisch, schön, schnell) in den Optionen der 3D-Version
- [x] Zielanzeige mit Abstand und Tempo je Richtung und Ausrichtung. Andocken: 3 m, 0,5 m/s, 10°
- [x] Mondrakete als Vorlage im Raketenbau. Die Standardrakete kommt nur mit fast perfektem Flug vom Mond zurück und hat dort keinen Funk
- [x] Raketenbau auf einem Raster (7 × 16): Teile neben- und übereinander, mehrere Triebwerke je Stufe, eine Reihe mit Stufentrenner beendet eine Stufe, Delta-v und Schub/Gewicht je Stufe
- [x] Ton, Gamepad, Tastenbelegung (unter „Optionen“)

Abweichungen vom Plan: Manöver werden mit Tasten statt Ziehgriffen eingestellt. Steuerdüsen haben eigenes Gas (200 m/s, an der Station aufgefüllt) und werden unter 200 m zur Station feiner. 2.0-Funktionen (prozedurale Welten, Handel, Kampf, Geisterflüge, Mehrspieler) fehlen.

## 3D-Version

`3d.html` (im selben Webserver). Sie nutzt dieselbe Physik wie die 2D-Version und zeichnet mit Three.js 0.188 (WebGL2, unter `vendor/three/`, MIT-Lizenz).

| Taste | Aktion |
|---|---|
| ↑ / ↓, X | Schub mehr / weniger, aus |
| W / S, A / D, Q / E | Neigen, Gieren, Rollen |
| I / K, J / L, H / N | Steuerdüsen: oben/unten, links/rechts, vor/zurück |
| T | Lagehilfe: halten, prograd, retrograd, normal, antinormal |
| Leertaste | Stufe trennen |
| 0 | Solarflügel aus- und einfahren |
| V, M, Maus, Rad | Ansicht (Verfolger, Cockpit, Karte), Karte, Kamera |
| , / . | Zeitraffer |
| F + 1–3, 1–3 | Speichern, Laden |
| 7, 8, 9 | Flagge setzen, zum nächsten Ereignis vorspulen, Fotomodus |
| O, Rücktaste | Autosave laden, Neustart |

Die 3D-Version hat dieselben Funktionen, Manöverknoten zusätzlich mit Normal-Anteil. Die Mondbahn ist hier um 6° geneigt.

Ein Teil des Schiffs anklicken oder antippen öffnet seine Karte mit Werten und Knöpfen (Stufe trennen, Fallschirm, Solarflügel, Abdocken und Tanken, Fest verbinden, Parken, Flagge). Ohne Zielen geht es über „Schiff“ und ‹ ›. Am Bildschirmrand bleiben nur die wichtigsten Anzeigen, der Rest steht hinter „mehr“.

Seit Dezember 2026 wird an der 3D-Version weitergebaut. Zusätzlich zur 2D-Version:

- [x] Große Stationen bauen: angedockte Schiffe fest verbinden, Verbindungsknoten und Wohnmodul, gemeinsamer Treibstoff, Strom und Düsengas
- [x] Explosion mit Trümmern bei hartem Aufprall, auch beim Zusammenstoß mit Station oder Schiff
- [x] Hitzeschild mit Verschleiß, ungeschützte Außenteile verglühen (die Regeln gelten auch in 2D)
- [x] 3D-Baukasten: Teile ziehen, einrasten, einschieben, spiegeln, als Modul verschieben, rückgängig
- [x] Neue Teilemodelle und Station mit Metall, Glas und Folie
- [x] Anbauteile liegen flach am Rumpf an; Baukasten mit Fächern je Teilegruppe
- [x] Unbemannte Satelliten mit Sondenkern und ausfahrbaren Solarflügeln (auch in 2D), Vorlage „Satellit“
- [x] „Mondkurs“ und „Heimkurs“: legen den Manöverknoten für Hin- und Rückflug an, unterwegs mit Korrektur (auch in 2D)
- [x] „Kreisen“ im Knotenfeld macht aus der Bahn am Knoten eine Kreisbahn (auch in 2D)
- [x] Der Hitzeschild hält beim Rückflug vom Mond länger: Anflüge von etwa 30 bis 40 km gelingen
- [x] Aufgeräumte Oberfläche: Knöpfe am angetippten Teil, wenige Anzeigen
- [x] Sparsameres Zeichnen
- [x] Haupttriebwerk, Düsengastank und Raketenspitze (auch in 2D)
- [x] Entwürfe unter eigenem Namen speichern („Meine Schiffe“, auch in 2D)
- [x] Sichtbare Stufentrennung, Startplatz, Sonne, Atmosphärensaum, Abgasrauch
- [x] Landehilfe: Zeit bis zum Aufschlag, Bremshöhe, Sinktempo (auch in 2D); in 3D Ringe am Boden
- [x] Anflughilfe zum Andocken: Abstand zur Achse als Text (auch in 2D), in 3D farbige Ringe vor dem Port
- [x] Baukasten zeigt, wie weit ein Entwurf reicht (auch in 2D), in 3D mit Farben je Stufe
- [x] Rekorde (auch in 2D), Flaggen setzen mit Taste 7 und Mondkrater (3D)
- [x] Vorspulen zum nächsten Ereignis (Taste 8, auch in 2D): Zündung, Apoapsis, Periapsis, Mond, Atmosphäre, Station
- [x] Brenndauer und Zündzeitpunkt am Manöverknoten (auch in 2D)
- [x] Beschriftete Karte: Höhen und Zeiten von Ap und Pe, auch für die geplante Bahn und am Mond (3D)
- [x] Töne für Stufentrennung, Andocken, Aufsetzen und Warnungen (auch in 2D), Fotomodus (Taste 9)

Was davon wo steht und wie es nach 2D übernommen werden kann: [docs/features.md](docs/features.md).
