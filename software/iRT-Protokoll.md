# iRT-Protokoll – Wissensstand

Zusammenfassung vom 17.11.2026. Quellen:
- **IRT-ESP-Wiki** ([Repo des Wikis](https://github.com/Victor-Mo/IRT-ESP.wiki.git)): Seiten „How the iRT bus works“ und „iRT Telegram Types“. Die Seiten lassen sich auf GitHub nicht anzeigen, man muss das Wiki klonen.
- **Quellcode** `IRT-ESP/src/irt.cpp`
- **Forumsthread GB122 mit UBA1.5 und ERC** ([mikrocontroller.net](https://www.mikrocontroller.net/topic/205249))

Alles stammt von Nefit-Kesseln mit Nefit-Thermostaten (Moduline IV/300/1010). Für **GB122 / UBA1.5 mit RC35** ist nichts davon bestätigt.

## Testanlage

Alle Beobachtungen unten stammen von einer einzigen Anlage. Zählerstände und Temperaturen sind Beispielwerte dieser Anlage.


- Buderus Logamax plus GB122-19, UBA1.5 (RC35 zeigt „UBA1 v3.07“).
- Ursprünglich gesteuert vom Einschubregler **Logamatic ERC** mit Außenfühlermodul, heute vom **RC35**.
- Laut Buderus-Anleitung unterstützt das RC35 Kessel „mit EMS oder UBA1.x“ und kann das ERC ersetzen. Auf dieser Leitung läuft deshalb das UBA1-Protokoll, nicht EMS. Das erklärt, warum das BBQKees-E32 mit EMS-ESP nichts empfangen hat.

## Elektrik

- **Spannung:** Der Kessel speist den Bus mit etwa 12 V (Forum: 11,5–12 V). Mit angeschlossenem Thermostat fällt sie auf etwa 7 V.
- **Belastbarkeit:** Ein Thermostat zieht etwa 15 mA, mehr verträgt der Bus kaum. Praktisch hängen nur Kessel und Thermostat dran. Der Sniffer zieht etwa 0,5 mA.
- **Signal:** seriell mit 4800 Baud, 8N1, auf die Versorgung aufmoduliert. **Mark (1) = niedriger Pegel, Space (0) = hoher Pegel.** Daher invertiert die Firmware RX.
- **Pegelhub:** Die Pegelsprünge des Kessels sind deutlich kleiner als die des Thermostats (Oszilloskopbild im Wiki). Werden Kesseltelegramme nicht erkannt, R5 auf 2,2 MΩ erhöhen.
- **Außenfühler:** Der Wert des Außenfühlers am Kessel läuft ebenfalls über diese Leitung (Forum, Modul AM1.0).

## Ablauf eines Rahmens

1. Der Kessel ist Master. Er sendet ein **Break** (11 Nullbits) und danach eine Adresse (0x01–0x03). Das Thermostat hat 0x01.
2. Will das Thermostat senden, antwortet es mit `01`. Der Kessel bestätigt mit `FE`. Ein Rahmen beginnt also mit `BRK 01 01 FE`.
3. **Thermostat → Kessel:** Jedes Byte wird vom Kessel als **Echo** wiederholt.
4. **Kessel → Thermostat:** Jedes Byte kommt **doppelt**, einmal normal und einmal invertiert.

Beispiel (roh):

```
01 01 FE 90 90 C3 C3 79 79 F2 F2 CF 30 73 73 52 52 25 25 43 43 78 78 01 01 FF FF AD AD 01 01 51 51 F6 F6 50 50
```

Nach dem Entfernen von Echo und Inversion ergibt das diese Teiltelegramme:

```
90 C3 79 F2 CF   Get 0x90, Antwort CF
73 52 25 43      Set 0x73
78 01 FF AD      Set 0x78
01 51 F6 50      Set 0x01
```

## Teiltelegramme

- **Set** (Typ 0x00–0x7F, Thermostat setzt Wert): 4 Byte, `TT VV xx CC`
- **Get** (Typ 0x80–0xFF, Thermostat fragt ab): 5 Byte, `TT xx xx CC RR`. RR ist die Antwort des Kessels.
- **Prüfsumme CC:** XOR der ersten drei Bytes. Byte 2 wird vorher um 1 Bit, Byte 3 um 2 Bit nach links rotiert. Je nach den höchsten Bits kommt eine weitere XOR-Konstante dazu. Details in `irt_check_checksum()` in `irt.cpp`.

## Telegrammtypen

„Code“ gibt an, ob IRT-ESP den Typ heute auswertet.

| Typ | Art | Bedeutung laut Wiki | Code |
|---|---|---|---|
| 0x01 | Set | **Maximale Vorlauftemperatur in °C**, vom Thermostat gesetzt (0x1E = 30 °C). Wird sie erreicht, schaltet der Brenner ab und die Pumpe läuft weiter (Anzeige „0y“). | nein |
| 0x04 | Set | Regelart: 0x00 normal, 0x08 witterungsgeführt (unsicher) | nein |
| 0x05 | Set | Warmwasser: 0x00 aus, 0x04 an | ja |
| 0x07 | Set | Brenneranforderung 0x00–0xFF. Ab etwa 0x4D–0x50 startet der Brenner, 0xFF ist Maximum. | ja (in %) |
| 0x73, 0x78 | Set | unbekannt | nein |
| 0x81 | Get | Maximale Wassertemperatur, eingestellt am Kessel | ja |
| 0x82 | Get | **Status:** Bit 7 Brenner an, Bit 5 Warmwasser, Bit 4 3-Wege-Ventil (1 = Warmwasser), Bit 2 Heizung an, Bit 1 vermutlich Wartung, Bit 0 Warmwasser | ja |
| 0x83, 0x85 | Get | unbekannt | nein |
| 0x86 | Get | Leistungsstufe am Kessel (1–10): 1→0x16, 3→0x40, 5→0x75, 7→0x9B, 10→0xE9 | nein |
| 0x8A | Get | Außenfühler am Kessel (NTC 10k, z. B. 0x80 ≈ 25 °C, 0xB2 ≈ 7 °C, 0xD3 ≈ −7 °C) | ja |
| 0x90 | Get | Wiki: Knopf für maximale Heizwassertemperatur (40 °C→0x15 … 90 °C→0xEA). Code: 0xCF normal, 0xFF Wartung. **Widersprüchlich.** | nur Sync |
| 0x93 | Get | Pumpe: 0x00 läuft, 0xFF aus | ja |
| 0xA3 | Get | Anzeigecode (z. B. „-H“, „=H“). Bit 7 = Störung, Bits 6–3 Zeichen 1 (0–9, A = „-“, B = „=“), Bits 2–0 Zeichen 2 in der Reihenfolge A C F H L P U Y (F und P aus der GB122-Anleitung ergänzt). Bedeutungen siehe unten. | ja |
| 0xA4 | Get | Vorlauftemperatur. Rohwert nicht linear, siehe Tabelle im Wiki. | ja |
| 0xA6 | Get | Rücklauftemperatur * | ja |
| 0xA8 | Get | Warmwassertemperatur * | ja |
| 0xAA | Get | Brennerlaufzeit (Zähler) * | nein |
| 0xAB | Get | Anzahl Brennerstarts * | nein |
| 0xAC | Get | Zieltemperatur Wasser, wechselt zwischen Heizung und Warmwasser * | ja |
| 0xC9, 0xF0 | – | unbekannt | nein |

\* Laut Wiki nur vorhanden, wenn das Thermostat danach fragt (aktiver Modus von IRT-ESP oder Moduline 300). Ob das RC35 diese Werte abfragt, ist offen.

## Erster Mitschnitt mit dem RC35 (04.12.2026)

30 Minuten Mitschnitt mit `log j`. Ablauf: zwei Brennerläufe im Heizbetrieb, dazwischen 2 Minuten Warmwasser gezapft (12:07–12:10). Danach hat der Kessel den Speicher nachgeladen (12:10–12:17). Um 12:22 wurde die Raumsolltemperatur am RC35 auf 22 °C erhöht.

**Was das RC35 abfragt:**
- Set: 00, 01, 07, 73, 78
- Get: 81, 82, 83, 84, 8A, 90, 93, 96, 97, A3, A4, A6, A8, AA, AB, C9
- Dazu kommen „F0“-Abfragen mit Adresse, siehe unten.
- Nicht abgefragt werden 0x04, 0x05, 0x86 und 0xAC. Deshalb zeigt IRT-ESP für Warmwasser-Soll und Vorlauf-Soll 0.

| Typ | Beobachtung | Deutung |
|---|---|---|
| 0x01 | 0x26 im Heizbetrieb, **0x00 während der Speicherladung**, 0x2E sofort nach dem Hochdrehen am RC35 | **Vorlauf-Soll vom RC35 in °C** (38 → 46 °C), bestätigt. Mond → 31 °C, Sonne → 38 °C, Raumsoll 19,5 → 22 °C → 39 → 46 °C. Betriebsart und Raumsoll selbst gehen nicht über den Bus, nur dieses Ergebnis der Heizkurve. |
| 0x00 | 0x36, nach Umstellen am RC35 auf 57 °C sofort 0x39, später auf 59 °C sofort 0x3B | **Warmwasser-Soll vom RC35 in °C**, bestätigt (54 → 57, 54 → 59 °C). Der Warmwasser-Knopf am Kessel ändert am Bus nichts. |
| 0x07 | 0xCC im Heizbetrieb, 0x00 während der Speicherladung | Brenneranforderung, bestätigt. Warmwasser regelt der Kessel selbst. |
| 0x82 | 00 aus, 04 Heizanforderung, 84 Brenner und Heizung, 35/B5/B1 Warmwasser, 10 Nachlauf Warmwasser | Status-Bits wie im Wiki, bestätigt |
| 0xAB | +1 bei jedem der vier Brennerstarts (02 → 05) | **Brennerstarts**, unteres Byte, bestätigt |
| 0xAA | −1 etwa jede Minute, aber nur während der Brenner läuft (FC → F0). Läuft von FF bis 01, die 00 wird übersprungen. | **Brennerlaufzeit in Minuten**, abwärts zählend, unterster Teil. Bestätigt, siehe Betriebsstunden. |
| 0xC9 | Nach dem Brennerstart 0x0A, danach −1 pro Minute bis 01. Der nächste Start kam erst, als 01 erreicht war, obwohl das RC35 schon um 12:22 mehr Wärme angefordert hatte (Start 12:28:55). | **Taktsperre, Restzeit in Minuten** (10 min). Wahrscheinlich. |
| 0x97 | 00 aus, 80 Start Heizung, 84 Start Warmwasser, 03 Brenner läuft (Heizung), 07 Brenner läuft (Warmwasser), 04 Nachlauf nach Warmwasser | **Betriebsphase** des Brenners. Bit 7 Startphase, Bit 2 Warmwasser, Bits 0–1 Flamme. Wahrscheinlich. |
| 0x83 | AA bei Anforderung, 01 mit der Flamme, nach etwa 35 s 00. Im Heizbetrieb mit dem Regler „Heizleistung“ auf 1–2 bleibt es 00/01. Während der Speicherladung FF, es fällt erst, wenn der Vorlauf in die Nähe seiner Grenze (etwa 80 °C) kommt (Mittel über die Ladung 88,6). Mit dem Regler auf 5 lief der Start AA → 70 → 66 → 00 statt AA → 01 → 00 (07.12.2026, 13:49). | **Brennerleistung über der Mindestleistung** (00 = Mindestleistung, FF = voll). Gaszähler passt grob zu 9,7 kW + Wert/255 · 9,3 kW (Heizen 10,2–10,7 statt 9,7 kW, Laden 12,1–12,5 statt 12,9 kW). Der Regler „Heizleistung“ begrenzt nur das Heizen; seine Stellung selbst erscheint nirgends am Bus. Wahrscheinlich. |
| 0x84 | 0x55 während der Brenner angefordert ist oder läuft, sonst 0x57 (48 h bestätigt) | Bit 1 = Brenner aus. Bringt gegenüber 0x82 und 0x97 nichts Neues. |
| 0x96 | 0x67 in Ruhe und im Heizbetrieb, 00 ab Anforderung bis etwa eine Minute nach dem Zünden (wechselt im selben Moment wie C9 von 0A auf 09) und während der ganzen Speicherladung, 0xC8 im Nachlauf danach | offen |
| 0xA3 | 06/04 beim Start, 53 „-H“, 5B „=H“, 07 „0y“, 00 „0A“ | Anzeigecode, bestätigt |
| 0xA6 | immer 0x00 | Der GB122 liefert keinen Rücklauf. IRT-ESP zeigt daraus fälschlich 8 °C. |
| 0x78 | wechselt laufend zwischen 00, 06 und 07, in 48 h ohne Bezug zu Brenner, Pumpe oder Warmwasser | vermutlich ein Index, unter dem das RC35 reihum etwas sendet. Offen. |
| 0x81 | 0x37, Heizungsknopf am Kessel von knapp 5 auf 7: 0x46, zurück: 0x38 | **Maximale Kesseltemperatur Heizung in °C** (55 → 70 → 56), bestätigt |
| 0x90 | 0x70, beim selben Test 0xA8, zurück 0x72 | **Rohwert des Heizungsknopfs**, etwa 24 je Skalenstrich. 0x81 ≈ 0x90 / 4 + 27. Bestätigt. |
| 0x73, 0x8A | konstant (0x52, 0xBC) | offen |

**F0-Abfragen:** Das RC35 fragt Adressen ab: `F0 01 1B`–`F0 01 21`, `F0 05 5B`, `F0 05 5C`, `F0 05 61`, `F0 1F FE`, `F0 1F FF`. Alle Werte blieben 30 Minuten konstant. `F0 05 61` = 0x37 entspricht 0x81, der am Kessel eingestellten Maximaltemperatur. Vermutlich liest das RC35 hier Einstellungen und Kennungen des UBA aus.

**Absoluter Brennerstart-Zähler (bestätigt):** Das RC35 zeigt im Infomenü „Brennerstart 624396“ = 0x09870C. Zur selben Zeit lief auf dem Bus `AB:0C`, kurz darauf `0D`, dazu `F0 01 1D` = 0x09 und `F0 01 1C` = 0x87. Daraus folgt: **Brennerstarts = F0011D · 65536 + F0011C · 256 + AB.** Die oberen Bytes liest das RC35 nur selten. Läuft AB über, bevor F0011C neu gelesen wird, muss man den Übertrag selbst addieren.

**Betriebsstunden (bestätigt):** Im 48-Stunden-Mitschnitt (04.–06.12.2026) lief AA viermal von 01 auf FF über, und jedes Mal stieg `F0 01 1E` in derselben Sekunde um eins (AC → AD → AE → AF → B0). Zwischen zwei Überläufen brannte die Flamme rund 270 Minuten, AA zählt also Brennerminuten, und zwar 255 je Schritt, weil die 00 fehlt. Daraus folgt: **Brennerlaufzeit in Minuten = (F0011F · 256 + F0011E) · 255 + (0xFF − AA).** Probe mit der Ablesung am RC35 (23579 h 34 min = 1414774 min, dazu F0011F = 0x15, F0011E = 0xAC, AA = 0xDC): 5548 · 255 + 35 = 1414775. Das passt auf eine Minute.

## Aus der GB122-Anleitung

Montage- und Wartungsanweisung Logamax plus GB122-11/19/24/24K, Ausgabe 03/2003.

**Anzeigecodes (Kap. 8, Typ 0xA3):** 0A Brennerintervallschaltung (10 min ab Brennerstart, das ist die Taktsperre in 0xC9), 0C wartet auf Dreiwegeventil oder Pumpe, 0H bereit, 0L erste Sicherheitszeit beim Start, 0U Vor- oder Nachspülzeit des Gebläses, 0Y Vorlauf auf Einstellwert, -A Schornsteinfegerbetrieb, -H Heizbetrieb, -Y Servicebetrieb, =H Warmwasserbetrieb. Störungen beginnen mit 2–9 oder E (z. B. 6A Brenner hat nicht gezündet). Die vollständige Liste steht in `irt_display_text()` in der Firmware.

**Heizungsknopf (Tab. 4):** Stellung 1–10 entspricht 40, 45, 50, 56, 62, 68, 75, 80, 85, 90 °C. Gemessen an 0x81: 55 °C bei „knapp vor 5“ (laut Tabelle 3,8), 70 °C bei „etwa 7“ (laut Tabelle 6,3). Die Weboberfläche rechnet die Stellung über diese Tabelle aus 0x81.

**Heizleistung (Tab. 5, GB122-19):** Regler in der 2. Bedienebene, Stufe 1–10 = 9,7; 10,7; 11,8; 12,8; 13,8; 14,9; 15,9; 16,9; 18,0; 19,0 kW (±5 %), Werk 6. Gilt nur für den Heizbetrieb. Ein **gezogener** Jumper neben dem „11 kW“-Symbol begrenzt auf 11 kW und macht den Regler wirkungslos (für Außenwandanschluss). Die Stellung des Reglers erscheint nicht am Bus, sie wirkt aber auf 0x83.

## Beim ersten Mitschnitt prüfen

Per Telnet `log j` einschalten und dabei:

1. **Welche Typen sendet und fragt das RC35 überhaupt ab?** Liste aller Typen mit Beispielwerten notieren.
2. **0x01:** Ändert sich der Wert, wenn sich am RC35 die Heizkurve oder die Raumsolltemperatur ändert? Dann ist 0x01 das Ergebnis der Heizkurve.
3. **0x04, 0x05, 0x07:** Werte bei Heizbetrieb, Warmwasser und Bereitschaft.
4. **0xAA, 0xAB:** Fragt das RC35 sie ab? Passen die Starts zum Zähler im Dashboard?
5. **0x90:** Werte notieren und den Knopf am Kessel kurz verdrehen. So lässt sich der Widerspruch zwischen Wiki und Code klären.
6. **Unbekannte Typen** (0x73, 0x78, 0x83, 0x85, 0xC9, 0xF0): auf Änderungen achten, während Warmwasser gezapft oder am RC35 umgeschaltet wird.

## Kandidaten für Erweiterungen im eigenen Fork

- **0x01:** Vorlauf-Soll vom RC35, also das Ergebnis der Heizkurve
- **0xAA / 0xAB:** Brennerlaufzeit und Brennerstarts direkt vom Kessel
- **0x86:** eingestellte Leistungsstufe
- **0x90:** Knopfstellung umrechnen (nach Klärung)
- **Ausgabe:** Brenner, Pumpe und Servicecode zusätzlich in die JSON-Ausgabe der Weboberfläche aufnehmen. Heute gehen sie nur über MQTT und Telnet raus.
