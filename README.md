# SpaceFlightSim

Orbitaler Weltraumflug-Simulator als Web-App in 2D, mit reinem HTML5, CSS und JavaScript, ohne Abhängigkeiten und ohne Build-Schritt.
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
| T | Lagehilfe: aus, halten, prograd, retrograd |
| Leertaste | Stufe trennen |
| , / . | Zeitraffer |
| Mausrad, + / −, M | Zoom, Karte |
| K + 1–3, 1–3 | Speichern, Laden |
| L, R | Autosave laden, Neustart |

## Stand (MVP, Schritte 1–7 des Plans)

- [x] Fester Physik-Takt (120 Hz)
- [x] Zweistufige Startrakete, Treibstoff und Delta-v
- [x] Heimatplanet, Kamera, Anzeigen
- [x] Exakte Umlaufbahnen (universelle Variablen)
- [x] Flugbahn-Vorschau und Zeitraffer bis 100.000×
- [x] Mond und Einflussbereich
- [x] Landen und Absturz, Spielstände, offline

Als Nächstes: Manöverknoten (8), Missionen und Tutorial (9), Atmosphäre (10), Docking (11), Raketenbau (12).

Bis Schritt 10 gibt es keine Atmosphäre; Fallschirm und Hitzeschild sind noch ohne Wirkung.
