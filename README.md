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

## Auf dem Handy

Beide Versionen zeigen auf Touch-Geräten Bildschirmtasten: Flugsteuerung unten, Zeitraffer, Lagehilfe, Karte und Menü (Speichern, Laden, Neustart) oben. Zwei Finger zoomen, in 3D dreht ein Finger die Kamera. Hoch- und Querformat.

## Stand (MVP, Schritte 1–7 des Plans)

- [x] Fester Physik-Takt (120 Hz)
- [x] Zweistufige Startrakete, Treibstoff und Delta-v
- [x] Heimatplanet, Kamera, Anzeigen
- [x] Exakte Umlaufbahnen (universelle Variablen)
- [x] Flugbahn-Vorschau und Zeitraffer bis 100.000×
- [x] Mond und Einflussbereich
- [x] Landen und Absturz, Spielstände, offline

Als Nächstes: Manöverknoten (8), Missionen und Tutorial (9), Atmosphäre (10), Docking (11), Raketenbau (12).

## 3D-Version

`3d.html` (im selben Webserver). Sie nutzt dieselbe Physik wie die 2D-Version und zeichnet mit Three.js 0.188 (WebGL2, unter `vendor/three/`, MIT-Lizenz).

| Taste | Aktion |
|---|---|
| ↑ / ↓, X | Schub mehr / weniger, aus |
| W / S, A / D, Q / E | Neigen, Gieren, Rollen |
| I / K, J / L, H / N | Steuerdüsen: oben/unten, links/rechts, vor/zurück |
| T | Lagehilfe: halten, prograd, retrograd, normal, antinormal |
| Leertaste | Stufe trennen |
| V, M, Maus, Rad | Ansicht (Verfolger, Cockpit, Karte), Karte, Kamera |
| , / . | Zeitraffer |
| F + 1–3, 1–3 | Speichern, Laden |
| O, Rücktaste | Autosave laden, Neustart |

Stand: Schritte 1–4 der 3D-Reihenfolge im Plan (Szene, Flug mit sechs Achsen, geneigte Bahnen mit Karte, Mond und Landung). Es fehlen Manöverknoten, Docking sowie Raketenbau und Modelle. Die Steuerdüsen verbrauchen noch keinen Treibstoff, die Mondbahn ist noch nicht geneigt.

---

Bis Schritt 10 gibt es keine Atmosphäre; Fallschirm und Hitzeschild sind noch ohne Wirkung.
