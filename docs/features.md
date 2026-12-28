# Funktionen und Stand je Version

Diese Datei beschreibt, was das Spiel kann, wo die Regeln stehen und was noch fehlt, um eine Funktion der 3D-Version nach 2D zu übernehmen. Seit Dezember 2026 wird an der 3D-Version weitergebaut.

**Faustregel:** Alles unter `js/core/` und `js/app/` ist gemeinsam. Wer dort eine Regel ändert, ändert beide Versionen. 2D braucht meist nur eine eigene Darstellung (`js/render/world.js`, `index.html`).

## Neu in 3D

| Funktion | Regeln | 3D-Darstellung | Stand in 2D | Zum Nachziehen |
| --- | --- | --- | --- | --- |
| Explosion beim Aufprall | `state.impact = { speed, cause }` in `core/sim.js` | `3d/explosion.js` | Nur Meldung | In `render/world.js` auf `impact` reagieren: Feuerball und Trümmer aus den Teilen von `layout()` |
| Explosionsgeräusch | `boom()` in `app/sound.js` | gemeinsam | Wirkt | – |
| Mondbahn um 6° geneigt | `inclination` in `data/bodies.json`, `tiltedMoon` in `core/attitude3d.js` | Bahnring in `3d/scene.js` | Bleibt flach | Nicht übertragbar, 2D ist eben |
| Bahnebene angleichen: Knopf im Knotenfenster, Anzeige „☾x°“ hinter der Bahnneigung | `nodeToPlane`, `planeAngle` in `core/node.js` | `app/panels.js`, `3d/main.js` | Nicht nötig, 2D ist eben | – |
| Düsengas: 200 m/s, an der Station aufgefüllt | `GAS` in `core/sim.js` | HUD-Zeile „Düsengas“ | Wirkt ebenso | – |
| Neue Teile: Haupttriebwerk, Düsengastank, Raketenspitze | `data/parts.json`, `gasCapacity` in `core/vessel.js` | `3d/models.js` | Vollständig, mit einfacher Zeichnung | – |
| Meine Schiffe (bis 20 benannte Entwürfe) | `app/library.js` | gemeinsam | Vollständig | – |
| Abgeworfene Stufe treibt davon | – | `createDiscard` in `3d/explosion.js` | Fehlt | Teile der untersten Stufe weiterzeichnen und zurückfallen lassen |
| Startplatz, Sonne, Atmosphärensaum, Abgasrauch | – | `3d/scenery.js` | Fehlt | Eigene 2D-Grafik |
| Kollision mit Station oder Schiff | `CRASH` in `core/sim.js`: näher als 4 m und schneller als 4 m/s | wie oben | Regel wirkt, ohne Effekt | wie oben |
| Hitzeschild, Verschleiß, Verlust von Außenteilen | `HEAT`, `shieldCover`, `burnOff` in `core/sim.js` | Glühen und Plasmaschweif in `3d/ship.js` | Regeln und Anzeige wirken, altes Glühen | Schweif gegen die Flugrichtung zeichnen |
| Baukasten mit Ziehen und Einrasten | `core/assembly.js` | `3d/builder.js` | Rasterbaukasten `app/dialogs.js` | `assembly.js` wiederverwenden; nur Zeigen und Treffererkennung in 2D schreiben |
| Detaillierte Teile | Maße aus `data/parts.json`, Anordnung aus `layout()` | `3d/models.js` | Rechtecke | Eigene 2D-Zeichnung je Teil |
| Sparsames Rendern | – | siehe unten | – | HUD mit 15 Hz wirkt schon in 2D |
| Anbauteile liegen am Rumpf an | `core/mount.js`: Nachbarrümpfe berühren sich, Seitenteile liegen flach auf der Hülle und zeigen nach außen | `3d/ship.js`, `3d/builder.js` | Zeichnet weiter auf dem Raster | Bei Bedarf die Spaltenpositionen aus `mount()` übernehmen |
| Sondenkern und Satelliten | `command`, `crew` in `data/parts.json`; `checkDesign` in `core/design.js`; `crewed` in `core/vessel.js` | `3d/models.js` | Vollständig, mit einfacher Zeichnung | – |
| Teile antippen: Karte mit Werten und den passenden Knöpfen (Stufe, Schirm, Solarflügel, Andocken, Parken, Flagge); „Schiff“ öffnet sie ohne Zielen | `core/partinfo.js` (`partInfo`), `app/panels.js` | Trefferprüfung `pick` in `3d/ship.js`, gelber Rahmen in `3d/scene.js` | Alle Knöpfe bleiben in der Leiste | In `render/world.js` das angetippte Teil aus `layout()` bestimmen und `tapParts` setzen |
| Wenige Anzeigen, Rest hinter „mehr“; Wichtiges (leere Batterie, kein Funk, wenig Düsengas) kommt von selbst | Klasse `more` in `3d.html`, `ui/hud.js` | `css/style.css` | Zeigt alles | `class="compact"` und `more` in `index.html` setzen |
| Stationsbau: angedockte Schiffe fest verbinden | `core/modules.js` (`join`, `fit`, `survey`), `data/parts.json` (`berths`) | `createStation` in `3d/ship.js`, `3d/scene.js`; Teile in `3d/models.js` | Fehlt (Knopf nur in 3D) | Knopf „Join“ auch ohne `tapParts` zeigen und in `render/world.js` die Module aus `modulesOf()` zeichnen |
| Ausfahrbare Solarflügel | `WING`, `toggleWings` in `core/sim.js`; `equipment` in `core/power.js` | `3d/models.js`, `3d/ship.js` | Vollständig, mit einfacher Zeichnung | – |

## Satelliten und Solarflügel

- Ein Sondenkern steuert ohne Besatzung (Akku 150, Funk 3.000 km). Jedes Schiff braucht eine Kommandokapsel oder einen Sondenkern, der in der obersten Stufe sitzt.
- Ohne Besatzung darf die oberste von mehreren Stufen eine reine Nutzlast ohne Tank und Triebwerk sein. Geparkt heißt ein solches Schiff „Sonde“, und Flaggen setzt nur eine Besatzung.
- Solarflügel: Taste 0 oder Knopf „Solar auf“ / „Solar zu“. Aus- und Einfahren dauert 2,5 s. Eingefahren liefern sie nichts, ganz ausgefahren 1,6 je Sekunde und Flügel (Solarzellen: 0,4).
- Ab 1.500 Pa Staudruck warnt die Anzeige. Über 3.000 Pa lassen sie sich nicht ausfahren, und ausgefahrene reißen ab. Ausgefahren verglühen sie beim Wiedereintritt wie andere Außenteile.
- Geparkte Schiffe behalten die Stellung. Mit offenen Flügeln bleiben sie als Relais aktiv, auch wenn der Akku leer ist.
- Die Vorlage „Satellit“ im Baukasten bringt eine Sonde mit Parabolantenne, Antenne, Batterie, Solarzellen und zwei Flügeln.

## Stationsbau (3D)

- **Fest verbinden:** an die Station in 150 km oder an ein eigenes geparktes Schiff andocken, dann an der Karte des Kopplungsstutzens „Fest verbinden“ (zweimal drücken, es gibt kein Zurück). Das Schiff wird ein Modul, und der nächste Start beginnt am Platz.
- Der Arm der Station setzt das Modul mit der Spitze an einen freien Anlegeplatz, so bleibt der Port vorne frei. Plätze: vier seitliche an der festen Station, das hintere Ende jedes Moduls und vier je Verbindungsknoten. Plätze mit Raum für ausgefahrene Flügel werden bevorzugt. Höchstens 12 Module je Station.
- Ein geparktes Schiff wird mit dem ersten Modul zur Station. Sie lässt sich nicht mehr steuern, nur ansteuern, und zählt wie ein Schiff zur Flotte.
- **Gemeinsame Vorräte:** Akkus, Solarzellen und Antennen aller Module zählen zusammen; die eigene Station lädt aus der Sonne nach, solange ein Schiff angedockt ist. „Tanken“ und „Geben“ nutzen alle Tanks, Düsengas fließt aus den Tanks der Module. An der festen Station fließt der Treibstoff eines Moduls in den Stationstank.
- **Neue Teile:** Verbindungsknoten (250 kg, vier Anlegeplätze) und Wohnmodul (900 kg, Akku 300, etwas Solar).
- Die Mission „Großbaustelle“ verlangt zwei Module an einer Station.

## Hitze

- Die Hitze ist eine Zahl. Sie folgt `Luftdichte × Tempo³` mit 4 s Trägheit und klingt außerhalb der Luft ab.
- Ohne Schutz zerstört 1 das Schiff, mit voll wirkendem Hitzeschild 5.
- Der Schild wirkt, wenn er in der untersten noch vorhandenen Stufe sitzt und voraus fliegt. Bis etwa 32° Abweichung vom Rückwärtsflug voll, ab 60° gar nicht, dazwischen gleitend.
- Oberhalb von Hitze 1 brennt der Schild ab (0,8 % je Sekunde und Einheit darüber). Leer schützt er nicht mehr.
- Oberhalb von 0,7 ohne mindestens halben Schutz verglühen Solarzellen, Antenne und Parabolantenne.
- Anzeige unten: Hitze in Prozent der Grenze, Zustand des Schilds, ab 70 % rot.

## Aufprall

- Weiche Landung: höchstens 5 m/s senkrecht, 2 m/s seitlich, 10° Neigung (5° ohne Beine).
- Jeder härtere Aufprall zerstört das Schiff. Die Größe der Explosion wächst mit dem Tempo.
- „Weniger Bewegung“ zeigt die Trümmer als Standbild.

## Baukasten (3D)

- Teil aus dem Regal auf das Schiff ziehen, oder antippen und dann die Stelle antippen. Grüne Punkte zeigen freie Anschlüsse.
- Die Fächer über dem Regal filtern die Teile: Antrieb, Steuerung, Strom & Funk, Ausrüstung.
- Anbauteile (Solarzellen, Flügel, Antennen) sitzen immer am Rumpf: auf der angetippten Seite, sonst auf der anderen, nahe der Oberkante des obersten Teils obendrauf.
- Nahe am Schiff rastet das Teil ein. Auf ein Teil gezogen, wird es davor oder dahinter eingeschoben (untere oder obere Hälfte).
- Teile am Schiff lassen sich verschieben. Außerhalb der Baufläche losgelassen, sind sie entfernt.
- **Spiegeln** setzt Seitenteile paarweise. **Modul** nimmt alles mit, was darüber hängt.
- Rückgängig und Wiederholen, Entf löscht, Pfeiltasten schieben das gewählte Teil.
- Leere Fläche ziehen: drehen und verschieben. Rad oder zwei Finger: Zoom.
- Das Speicherformat ist unverändert: `[{ id, x, y }]` auf 7 × 16 Feldern. Entwürfe funktionieren in beiden Versionen gleich.
- Landebeine stehen im Baukasten wie im Flug als vier Beine unten am Schiff, egal in welchem Feld das Teil liegt. Antippen eines Beins wählt das Teil.

## Leistung

Gemessen auf einem Entwicklungsrechner: Die Simulation braucht rund 5 µs je Schritt und ist nicht der Engpass. Gespart wird beim Zeichnen:

- Planeten: Das Netz (23 000 Punkte) wird nur neu berechnet, wenn sich die Kamera merklich bewegt hat (vorher jedes Bild, etwa 0,5 ms).
- Schiff: ein zusammengefügtes Netz statt eines Netzes je Teil.
- Bahnvorhersage: solange das Schiff nur treibt, wird sie höchstens alle 4 s neu berechnet (vorher 10-mal je Sekunde, je bis 0,6 ms). Die Linie wird erst neu gezeichnet, wenn das Schiff sich merklich weiterbewegt hat.
- Planeten-Shader: weniger Rechnung bei den Mondkratern und bei Details, die ohnehin verschwimmen. In einer Messung mit Software-Rendering sank die Bildzeit am Mond um rund 19 %, über der Heimat blieb sie gleich.
- Hinter einem offenen Menü wird nicht neu gezeichnet.
- Lageanzeige höchstens 30-mal, Textanzeigen 15-mal je Sekunde. Die Lagekugel wird nur neu gemalt, wenn sie anders aussähe, und nimmt ihre Farben aus einer Tabelle (Skriptzeit am Startplatz je Bild von etwa 2,3 auf 0,6 ms).
- Von den Planeten wird nur die Außenseite gezeichnet; vorher lief die Bodenfarbe auch für die abgewandte Seite. Mit Software-Rendering sank die Bildzeit am Boden um rund 15 bis 35 %.
- Weit entfernte Planeten (ab 6 Radien) nutzen ein Netz mit einem Sechzehntel der Dreiecke.
- Triebwerksrauch ist ein einziger Zeichenaufruf statt bis zu 90.
- Geparkte Schiffe außer Sichtweite bekommen kein neues Modell.
- Grafikstufen (Optionen, nur 3D): **automatisch** glättet Kanten nur auf grob auflösenden Bildschirmen und senkt bei weniger als 27 Bildern je Sekunde erst die Auflösung bis auf 75 %, dann entfallen die feinsten Bodendetails; **schön** glättet immer und senkt nichts; **schnell** zeichnet in einfacher Auflösung ohne Glättung und feinste Details. Die Glättung ändert sich erst beim nächsten Start. Auf echten Handys und Grafikkarten ist die Bildrate noch nicht gemessen.
- Hinter dem offenen Baukasten wird der Flug nicht gezeichnet; der Baukasten zeichnet nur bei Änderungen.

- Station und geparkte Schiffe werden ab 20 km Abstand nicht gezeichnet; dort wären sie kleiner als ein Bildpunkt.
- Die neuen Modelle haben mehr Dreiecke und ein aufwendigeres Material. Mit Software-Rendering kostet ein Bild am Startplatz rund ein Drittel und im Orbit rund die Hälfte mehr als mit den alten Modellen.

Auf echten Grafikkarten und Telefonen ist die Bildrate noch nicht gemessen.

## Landehilfe, Anflughilfe, Rekorde

| Funktion | Regeln | 3D-Darstellung | Stand in 2D | Zum Nachziehen |
| --- | --- | --- | --- | --- |
| Landehilfe | `core/landing.js`: nur im Sinkflug auf einer Bahn, die den Boden trifft (unter 8 km mit, unter 30 km ohne Atmosphäre). Zeit bis zum Aufschlag, Bremshöhe mit vollem Schub entgegen der Flugrichtung (mit 20 % + 50 m Reserve angezeigt), unter 300 m Sink- und Seitentempo | Ring unter dem Schiff (grün: sanft genug, gelb: zu schnell, rot: zu schnell und unter 100 m), zweiter Ring am berechneten Aufschlagpunkt | Text vorhanden | Ringe auf dem Canvas |
| Anflughilfe | `dockingGuide` in `core/station.js`: Abstand längs und quer zur Port-Achse, Ausrichtung, Tempo (ab 500 m) | Sechs Ringe vor dem Port: grün richtig, gelb schief, rot zu schnell | Text vorhanden | Linie in den Port zeichnen |
| Reichweite | `reach` in `core/design.js`: Schätzung aus Delta-v und Schub/Gewicht am Start | Zeile im Baukasten, farbiger Balken je Stufe neben dem Schiff | Zeile vorhanden | Stufenfarben |
| Rekorde | `core/records.js`: Starts vom Platz, Landungen, Andocken, Abstürze, größte Höhe, höchstes Tempo; je Version getrennt gespeichert, Teil des Dateiexports | Menü „Rekorde“ | vorhanden | |
| Flaggen | Taste 7 oder Knopf „Flagge“ nach der Landung, nicht am Startplatz, höchstens 20 | Flagge neben dem Schiff | fehlt | Symbol auf dem Canvas |
| Mondkrater | nur Darstellung | Drei Größen von 20 km bis 100 m im Planeten-Shader | fehlt | |

Die Bremshöhe ist eine Rechnung ohne Luftwiderstand und ohne den Treibstoffverbrauch; sie liegt eher zu hoch als zu niedrig.

## Vorspulen, Zündzeit, Karte

| Funktion | Regeln | 3D-Darstellung | Stand in 2D | Zum Nachziehen |
| --- | --- | --- | --- | --- |
| Vorspulen | `core/warp.js`: hält vor dem nächsten Ereignis (Zündung 30 s vorher, Ap/Pe 10 s, Atmosphäre, Mond, Anflug auf den Mondboden, Annäherung). Zeitraffer, Schub oder erneutes Drücken brechen ab | Taste 8, Knopf „Vorspulen“ | vorhanden | |
| Brenndauer | `burnTime` in `core/vessel.js`, auch über Stufen hinweg | Zeile im Knotenfeld: Dauer, Zündung in …, Warnung bei zu wenig Treibstoff | vorhanden | |
| Kartennamen | `3d/labels.js`; Zeiten aus `apsisTimes` in `core/orbit3.js` | Ap, Pe, Mond, Station, Schiffe, Knoten, Begegnung, geplante Bahn | fehlt | Text auf dem Canvas |
| Töne | `app/sound.js` | — | vorhanden | |
| Mondkurs, Heimkurs, Kurskorrektur | `core/transfer.js` | Knopf in der Aktionsleiste, Vorschau in der Karte | vorhanden | |
| Kreisbahn am Knoten | `nodeToCircle` in `core/node.js` | Knopf „Kreisen“ im Knotenfeld | vorhanden | |
| Satellitenmissionen | `satellite` in `core/missions.js` | Missionsliste | vorhanden | |
| Fotomodus | blendet alle Anzeigen aus | Taste 9 oder Menü | vorhanden | |

## Mondkurs und Heimkurs

- **Mondkurs** erscheint in einer niedrigen Bahn um die Heimat (Periapsis über der Atmosphäre). Der Knoten zielt auf 40 km über dem Mond und liegt mindestens 2 Minuten voraus.
- **Kurs korrigieren** erscheint auf dem Weg hinaus und rechnet eine kleine Korrektur in 2 Minuten.
- Gesucht wird mit derselben Vorhersage, die auch die Karte zeichnet. Weil der Brennvorgang nicht augenblicklich ist, verschiebt sich die Ankunft etwas; dafür ist die Korrektur da.
- Liegt die Bahn weit neben der Mondebene, kostet der Kurs viel Treibstoff. Die Meldung rät dann, zuerst „Mondebene“ zu wählen.
- **Heimkurs** erscheint in einer niedrigen Bahn um den Mond. Der Knoten führt zurück, mit dem tiefsten Punkt bei 35 km über der Heimat.
- **Heimkurs korrigieren** erscheint beim Zurückfallen, solange mehr als 700 km Höhe bleiben.
- Stimmt der Kurs schon, gibt es keinen Knoten, nur die Meldung.
- Wie jeder Knoten braucht der Kurs eine Funkverbindung.
- **Kreisen** setzt den Brennvorgang am Knoten so, dass dort eine Kreisbahn entsteht, etwa zum Einbremsen am Mond (Knoten, „zur Pe“, „Kreisen“).

## Gemeinsame Funktionen (2D und 3D)

Orbitalmechanik mit zwei Himmelskörpern, Stufen, Treibstoff, Atmosphäre und Fallschirm, Manöverknoten, Zeitraffer, Station und Andocken, geparkte Schiffe und Flotte, Strom und Funk, Missionen, Spielstände und Dateiexport, Tastenbelegung, Gamepad, Ton, Offline-Betrieb. Die Liste mit Bedienung steht in der [README](../README.md).

## Offen

- Manöverknoten auf der 2D-Karte mit der Maus ziehen.
