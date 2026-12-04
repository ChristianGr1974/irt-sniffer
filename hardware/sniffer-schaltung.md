# Sniffer-Schaltung (passiv, galvanisch getrennt)

Die Schaltung ist der **Empfangszweig** aus `IRT-V09_schema.png` (IRT-ESP) inklusive R5-Mod. Ergänzt ist eine **galvanische Trennung** zwischen Bus und Wemos:

- Ein isolierter DC/DC-Wandler (B0505S) versorgt die Busseite.
- Ein Optokoppler (H11L1) überträgt das Signal.

Den Sendezweig des Originals (Q1, R8–R12, zweiter Komparator) gibt es nicht. Weil kein TX-Pin verdrahtet ist, kann die Schaltung **physisch nicht senden**, auch bei falsch eingestelltem `tx_mode` nicht.

## Schaltplan

```
 ── Busseite (5V_ISO / GND_ISO) ────────────────────────────────────────────

                 Brückengleichrichter
 Bus A ──┬──|>|──┐   (4× BAT85)
         └──|<|──┤
 Bus B ──┬──|>|──┼── P
         └──|<|──┤
              GND_ISO

 P ──[R1 10k]── A ──[R2 360Ω]── UREF ──|>|── GND_ISO     (D5 1N4148, Kathode an GND_ISO)

 A ──||── IN+ (Pin 5)         C1 10µF   (Elko: + an A)
 A ──||── IN− (Pin 6)         C2 1nF
 UREF ──[R3 47k ]── IN+ (Pin 5)
 UREF ──[R4 10k ]── IN− (Pin 6)
 5V_ISO ──[R5 1M5]── IN− (Pin 6)     ← der iRT-Mod (Schwelle, Kalibrierknopf)

 LM393: Pin 8 = 5V_ISO, Pin 4 = GND_ISO, C3 100nF dazwischen
        Komparator B (Pins 5–7) wird genutzt, Pin 2 und 3 an GND_ISO, Pin 1 offen

 5V_ISO ──[R7 680Ω]── H11L1 Pin 1 (LED-Anode)
 LM393 Pin 7 (OUT) ── H11L1 Pin 2 (LED-Kathode)

 ── Trennstelle ────────────────────────────────────────────────────────────

 H11L1 (U2)     B0505S-1W (PS1): Pin 2 +Vin = 5V,      Pin 1 −Vin = GND
                                 Pin 4 +Vout = 5V_ISO, Pin 3 −Vout = GND_ISO
 C5 10µF an 5V/GND, C6 10µF und R8 330Ω (Grundlast) an 5V_ISO/GND_ISO

 ── Wemos-Seite (5V / 3V3 / GND) ───────────────────────────────────────────

 H11L1 Pin 6 = 3V3, Pin 5 = GND, C4 100nF dazwischen
 H11L1 Pin 4 (OUT) ──┬── Wemos D7 (GPIO13)
 3V3 ──[R6 1k]───────┘
 Wemos 5V ── PS1 Pin 2. D8 (TX) bleibt frei.
```

**Pins und Polarität:**
- **Herkunft der Pins:** Die Pin-Belegung kommt aus `src/irtuart.cpp`. Mit `system_uart_swap()` liegt RX auf GPIO13 = D7. Die Firmware empfängt mit 4800 Baud und invertiert RX.
- **Signalweg:** Zieht der LM393 seinen Ausgang auf low, leuchtet die LED, und der H11L1-Ausgang geht ebenfalls auf low. Damit kommt das Signal mit derselben Polarität an D7 an wie ohne Trennung, die Firmware bleibt unverändert.

## Platine (KiCad, SMD)

![Platine](kicad/irt-sniffer-3d.png)

Das Projekt liegt in [`kicad/irt-sniffer.kicad_pro`](kicad/irt-sniffer.kicad_pro), der Schaltplan zusätzlich als [PDF](kicad/irt-sniffer.pdf).

**Aufbau der Platine:**
- **Größe und Lagen:** 73 × 40 mm, zwei Lagen, Ecken mit 2 mm Radius.
- **Gehäusebohrungen:** vier M3-Bohrungen, jeweils 3,5 mm von beiden Kanten.
- **Wemos-Montage:** Der Wemos D1 mini wird huckepack auf zwei 8-polige Buchsenleisten (J2/J3) gesteckt, mit dem USB-Anschluss zum unteren Rand. Seine Antenne ragt oben etwa 2 mm über die Platine hinaus.
- **Bestückung:** SMD in 0805, SOIC-8, SOT-23 und SOD-123, gut von Hand lötbar. In THT bleiben Busklemme (J1), Optokoppler (U2, DIP-6), DC/DC-Modul (PS1) und Buchsenleisten.
- **Trennstrecke:** Ein 2 mm breiter Kanal ohne Kupfer trennt Bus- und Wemos-Seite und ist auf dem Silkscreen gestrichelt markiert. Er wird nur von U2 und PS1 überbrückt. Jede Seite hat ihre eigene Massefläche (`GND_ISO` links, `GND` rechts) auf beiden Lagen.
- **Leiterbahnen:** Signale 0,3 mm, Versorgung 0,5 mm, Abstand 0,25 mm. Das passt zu den Standardregeln von JLCPCB, Aisler und anderen.

**Prüfung:**
- **ERC und DRC:** beide ohne Fehler und ohne Warnung.
- **Schaltplanabgleich:** Die Platine stimmt mit dem Schaltplan überein, es gibt keine offenen Verbindungen.
- **Isolation:** Ein Skript hat geprüft, dass keine Leiterbahn die Trennlinie überquert.

**Fertigungsdaten:**
- [`kicad/irt-sniffer-gerber.zip`](kicad/irt-sniffer-gerber.zip): Gerber und Bohrdaten. Kann direkt beim Platinenhersteller hochgeladen werden, 1,6 mm FR4, Standardoptionen.
- [`kicad/irt-sniffer-bom.csv`](kicad/irt-sniffer-bom.csv): Stückliste der Platine.

**Hinweise:**
- **Schaltplan vs. Breadboard:** Der Schaltplan beschreibt die SMD-Platine. Statt 4× BAT85 hat er 2× BAT54S (wie im Original), statt Elkos 10-µF-Keramikkondensatoren, und die Bauteilnummern weichen vom Breadboard ab. Das Breadboard unten bleibt die THT-Testversion.
- **B0505S:** In KiCad steht dafür das pinkompatible Symbol `CRE1S0505SC` (Murata): 1 = −Vin, 2 = +Vin, 3 = −Vout, 4 = +Vout. Vor dem Bestellen mit dem Datenblatt des gekauften Moduls vergleichen.
- **Bauhöhe:** Das DC/DC-Modul ist etwa 10 mm hoch und liegt deshalb bewusst außerhalb der Wemos-Fläche. Alles unter dem Wemos ist flaches SMD.

### Bestückung bei JLCPCB (nur SMD)

JLC bestückt nur die 18 SMD-Teile. Busklemme, H11L1, B0505S und die beiden Buchsenleisten (22 Lötstellen) lötest du selbst.

1. Bei der Platinenbestellung `irt-sniffer-gerber.zip` hochladen, „PCB Assembly“ aktivieren, Seite „Top“.
2. [`kicad/jlcpcb/irt-sniffer-bom-jlc.csv`](kicad/jlcpcb/irt-sniffer-bom-jlc.csv) als BOM und [`kicad/jlcpcb/irt-sniffer-cpl-jlc.csv`](kicad/jlcpcb/irt-sniffer-cpl-jlc.csv) als CPL hochladen.
3. **In der Bauteilübersicht prüfen**, dass alle Teile gefunden werden und vorrätig sind. Diese Nummern habe ich per Websuche bestätigt:
   - C17646 (360 Ω)
   - C26110 (1,5 MΩ)
   - C17798 (680 Ω)
   - C7955 (LM393DR2G)
   - C171786 (BAT54S): kein Teil aus dem Grundsortiment, kostet einmalig eine Bestückungsgebühr.

   Die übrigen sind gängige Standardwerte aus dem Grundsortiment, die Nummern sind aber nicht live geprüft.
4. **In der Platzierungsvorschau die Drehung prüfen.** Die CPL-Datei enthält schon die JLC-Korrekturen aus der ersten Bestellung: D1/D2 (SOT-23) +180°, U1 (SOIC-8) −90°, D3 (SOD-123) unverändert. Kontrolle: Bei D1/D2 liegen die zwei Beinchen auf den zwei linken Pads, bei D3 der Kathodenring unten, bei U1 der Pin-1-Punkt unten links am Silkscreen-Dreieck.

### Stückliste Platine

Bestellbare Teile mit Reichelt-Artikelnummern, Preisen und Mengen: [einkaufsliste-reichelt.md](einkaufsliste-reichelt.md).

| Ref | Bauteil | Gehäuse |
|---|---|---|
| U1 | LM393 | SOIC-8 (SO-8) |
| U2 | H11L1 | DIP-6 |
| PS1 | B0505S-1W | SIP-4 |
| D1, D2 | BAT54S | SOT-23 |
| D3 | 1N4148W | SOD-123 |
| R1, R4 | 10 kΩ | 0805 |
| R2 | 360 Ω | 0805 |
| R3 | 47 kΩ | 0805 |
| R5 | 1,5 MΩ | 0805 |
| R6 | 1 kΩ | 0805 |
| R7 | 680 Ω | 0805 |
| R8 | 330 Ω | 0805 |
| C1, C5, C6 | 10 µF, ≥ 16 V, X5R/X7R | 0805 |
| C2 | 1 nF | 0805 |
| C3, C4 | 100 nF | 0805 |
| J1 | Schraubklemme 2-pol., RM 5,08 (Phoenix MKDS 1,5/2-5,08) | THT |
| J2, J3 | Buchsenleiste 1×8, RM 2,54 | THT |
| H1–H4 | M3-Bohrung | – |

## Breadboard

![Breadboard](breadboard.svg)

Halb-Breadboard mit 30 Spalten. Die Reihen a–e (oben) und f–j (unten) sind pro Spalte jeweils verbunden.
- **Alle vier Schienen** gehören zur isolierten Busseite.
- **Die Wemos-Seite** belegt nur die Spalten 24–28 oben (blau markiert) und hat keine Schiene. Wemos-GND darf nie eine Schiene berühren.

Die Liste lässt sich 1:1 nachstecken, auch in Fritzing.

| Teil | von | nach | Hinweis |
|---|---|---|---|
| U1 LM393 | e20–e23, f20–f23 | | **Kerbe nach rechts**, Pin 1 = e23, Pin 8 = f23 |
| U2 H11L1 | f24–f26, e24–e26 | | **Kerbe nach links**, Pin 1 = f24, Pin 6 = e24 |
| PS1 B0505S | d27–d30 | | Pin 1 = d27 (−Vin) … Pin 4 = d30 (+Vout) |
| D1 BAT85 | b4 | b10 | Ring an b10 |
| D3 BAT85 | d7 | d10 | Ring an d10 |
| D2 BAT85 | GND_ISO-Schiene oben | a4 | Ring an a4 |
| D4 BAT85 | GND_ISO-Schiene oben | a7 | Ring an a7 |
| R1 10k | c10 | c17 | |
| R2 360 | d14 | d17 | |
| D5 1N4148 | a14 | GND_ISO-Schiene oben | Ring an der Schiene |
| R3 47k | j14 | j20 | |
| R4 10k | h14 | h21 | |
| R5 1M5 | i21 | i23 | |
| R7 680 | g23 | g24 | |
| C1 10µF | i17 (+) | i20 | |
| C2 1nF | g17 | g21 | |
| C3 100nF | GND_ISO-Schiene unten, Sp. 24 | 5V_ISO-Schiene unten, Sp. 24 | |
| R6 1k | b24 | b26 | |
| C4 100nF | c24 | c25 | |
| C5 10µF | c28 (+) | c27 | |
| C6 10µF | c30 (+) | c29 | |
| R8 330 | b29 | b30 | |
| Draht | e14 | f14 | UREF über den Mittelkanal |
| Draht | e17 | f17 | A über den Mittelkanal |
| Draht | a20, a21, a22 | GND_ISO-Schiene oben | LM393 Pin 4, 3, 2 |
| Draht | j23 | 5V_ISO-Schiene unten | LM393 Pin 8 |
| Draht | h22 | h25 | LM393-Ausgang → LED-Kathode |
| Draht | a25 | a27 | Wemos-GND zu PS1 |
| Draht | a29 / a30 | GND_ISO- / 5V_ISO-Schiene oben | Ausgang PS1 |
| Draht | Schienen oben, Sp. 1 und 2 | Schienen unten, Sp. 1 und 2 | verbindet GND_ISO und 5V_ISO oben/unten |
| Bus A / B | e4 / e7 | Klemme | Polung egal |
| Wemos 5V | a28 | | |
| Wemos GND | b27 | | |
| Wemos 3V3 | a24 | | |
| Wemos D7 | d26 | | D8 bleibt frei |

Das Bild wird aus `breadboard.py` erzeugt (`python3 breadboard.py`). Das Skript prüft vorher, ob jedes Netz zusammenhängt und keine zwei Netze kurzgeschlossen sind, und bricht bei einem Fehler ab.

## Abweichungen vom Original

| Original | Hier | Warum |
|---|---|---|
| Pull-up auf 5 V, R6/R14 als Teiler | H11L1 mit 1-kΩ-Pull-up auf **3,3 V** | trennt galvanisch und liefert gleich den richtigen Pegel für den ESP8266, der nicht 5-V-fest ist |
| Versorgung aus dem ESP-Board | B0505S, isoliert | ohne eigene Versorgung der Busseite wäre der Optokoppler nutzlos |
| BAT54S (SMD) | 4× BAT85 (THT) | passt aufs Breadboard. 1N4148 geht auch |
| PTCs, Drosseln, 68 pF, BAT46 | – | Die Schutzteile im Original sichern vor allem den **Sendezweig** ab. Im reinen Empfang begrenzt R1 (10 k) den Strom auf ca. 1 mA, und hinter der Trennung kommt nichts beim Wemos an |

## Funktion

- Über R1 + R2 + D5 fließen rund 1–1,5 mA aus dem Bus. A liegt bei UREF (≈ 0,6 V) plus 3,5 % der Busspannung.
- IN+ sieht A gegenüber dem gleitenden Mittelwert (C1/R3, τ ≈ 0,5 s). IN− liegt fest bei UREF + ≈ 29 mV, diesen Offset erzeugt R5.
- Der Komparatorausgang sperrt, sobald die Busspannung um **≈ 0,8 V** über ihren Mittelwert springt. Ruht der Bus, zieht er auf low, die LED leuchtet, und D7 ist low.
- **LED-Strom:** R7 = 680 Ω ergibt ca. 5 mA. Der H11L1 schaltet ab 1,6 mA und hat einen Schmitt-Trigger-Ausgang, die Flanken sind also sauber. 4800 Baud sind für ihn kein Problem (bis 1 MHz).
- **R8 330 Ω als Grundlast:** Der B0505S ist ungeregelt und liefert bei fast keiner Last bis zu 6–7 V. Weil die Schwelle (R5) an 5V_ISO hängt, stabilisiert R8 sie (ca. 15 mA, 75 mW).
- **Kalibrierknopf R5:** Ein kleinerer Wert ergibt eine höhere Schwelle (unempfindlicher), ein größerer Wert eine niedrigere Schwelle. Bei langer Leitung ist der Hub kleiner, dann R5 vergrößern (2,2 MΩ). Wenn im Ruhezustand Störimpulse auftauchen, R5 verkleinern (1 MΩ).

## Stückliste Breadboard

| Ref | Bauteil |
|---|---|
| – | Wemos D1 mini (ESP8266), Breadboard, Jumper, 2-pol. Schraubklemme |
| U1 | LM393 (DIP-8) |
| U2 | H11L1 (DIP-6), z. B. H11L1M (onsemi), Vishay H11L1 |
| PS1 | B0505S-1W (5 V → 5 V, isoliert, SIP-4), z. B. Mornsun B0505S-1WR3 |
| D1–D4 | BAT85 (oder 1N4148) |
| D5 | 1N4148 (muss Silizium sein, erzeugt UREF) |
| R1, R4 | 10 kΩ |
| R2 | 360 Ω (330 oder 390 Ω gehen auch) |
| R3 | 47 kΩ |
| R5 | 1,5 MΩ (dazu 1 MΩ und 2,2 MΩ zum Tauschen) |
| R6 | 1 kΩ |
| R7 | 680 Ω |
| R8 | 330 Ω |
| C1, C5, C6 | 10 µF Elko (≥ 10 V) |
| C2 | 1 nF Keramik |
| C3, C4 | 100 nF Keramik |

## Inbetriebnahme

1. **Vorher flashen:** IRT-ESP per USB auf den Wemos flashen, WLAN und MQTT einrichten, `set tx_mode 4`, `restart`. Danach ist die USB-Konsole wegen des UART-Swaps tot, weiter geht es per Telnet.
2. **Busseite prüfen:** Den Wemos versorgen, ohne Bus. Gegen **GND_ISO** messen: 5V_ISO ≈ 5–5,5 V. Mit Bus (Therme an): P ≈ Busspannung, UREF ≈ 0,6 V, A ≈ 0,6 V + 3,5 % von P, LM393 Pin 6 knapp 30 mV über UREF.
3. **Signal ansehen:** Logic-Analyzer (PulseView) an D7 bzw. Spalte 26, Masse an **Wemos-GND**, mit 4800 Baud dekodieren, RX invertiert. Erwartet werden Bursts bei Ruhepegel low. Weil der Analyzer auf der getrennten Seite hängt, darf der Laptop dabei am Netzteil sein. Das erledigt gleichzeitig Schritt 1 aus dem Handoff.
4. Wenn dort Daten kommen, Telegramme und MQTT im Telnet-Log prüfen.

## Erfahrungen aus der Inbetriebnahme (Dezember 2026)

Die erste Platine lief erst nach zwei nachgelöteten Stellen. Danach kommen vollständige Telegramme an (`01 01 FE …`), das Dashboard zeigt die Kesselwerte.

- **Kalte Lötstellen:** U2 Pin 5 (Masse der Ausgangsseite) und U1 (LM393). Ein LM393-Eingang ohne Kontakt hält den Ausgang dauerhaft unten. Dann ist D7 still, obwohl IN+ und IN− an R3/R4 richtig aussehen.
- **R2 ist auf 1 kΩ statt 360 Ω bestückt.** Das verdreifacht etwa den Signalhub am Komparator. Ob 360 Ω nach dem Nachlöten auch reichen würde, ist nicht geprüft. Schaltplan, Stücklisten und JLC-Dateien nennen noch 360 Ω.
- **Tischtest ohne Kessel:** Kalibrierausgang des Oszilloskops (1 kHz) in Reihe mit einer 9-V-Batterie an J1, Masse-Öse an die andere Klemme. Die Batterie ersetzt die Ruhespannung des Busses. Ohne sie sperrt D3 im Low-Teil, und der Komparator schaltet nicht. Funktioniert die Kette, zeigt `log j` laufend Telegramme aus lauter `CE`.

## Sicherheit

- Busklemmen nur bei Netzschalter 0 an- und abklemmen.
- **Busseite und Wemos-Seite sind getrennt** (B0505S 1 kV, H11L1 > 5 kV). Wemos-GND und GND_ISO nie verbinden, auch nicht über Messgeräte. Messungen auf der Busseite immer gegen GND_ISO.
- Die Busbelastung beträgt ≈ 1–1,5 mA, wie beim erprobten Original. Bei Anzeigefehlern am RC35 sofort abklemmen.
