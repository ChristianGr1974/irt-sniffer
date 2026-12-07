# Firmware (IRT-ESP auf Wemos D1 mini)

Die Firmware ist [IRT-ESP](https://github.com/Victor-Mo/IRT-ESP) von Victor-Mo. Sie liegt unverändert als Git-Submodul unter `IRT-ESP/`, festgelegt auf den letzten Stand vom 28.11.2020. Weil das Projekt seitdem ruht, legt [`platformio.ini`](platformio.ini) die ESP8266-Plattform (2.6.3, Arduino-Core 2.7.4) und alle Bibliotheken auf Versionen aus dieser Zeit fest. Mit aktuellen Versionen baut der Code nicht.

Die Werte gibt es über die Weboberfläche, Telnet, `GET /api/boiler` und MQTT (siehe unten).

Unsere Änderungen an IRT-ESP liegen als [`patches/irt-esp.patch`](patches/irt-esp.patch), `build.sh` spielt sie vor dem Bauen ein:

- Die Firmware liefert nur noch die neue Weboberfläche aus [`webui/`](webui) aus.
- Rücklauftemperatur: Der Rohwert 0x00 bedeutet „kein Fühler“ (GB122). Vorher stand dort 8 °C, jetzt fehlt der Wert.
- Die Außentemperatur wurde nur gesendet, wenn ein Rücklaufwert vorlag. Behoben.

Neue Änderungen im Submodul nach dem Testen zurück in den Patch schreiben: `git -C IRT-ESP diff > patches/irt-esp.patch`.

Was über das Protokoll bekannt ist (Telegrammtypen, Ablauf, Elektrik) und was beim ersten Mitschnitt zu prüfen ist: [iRT-Protokoll.md](iRT-Protokoll.md).

## Bauen

Voraussetzungen: PlatformIO (`brew install platformio`) und Node.js (für die Weboberfläche).

```bash
./build.sh
```

Das Ergebnis liegt in `.pio/build/d1_mini/firmware.bin`.

### Weboberfläche

Die Weboberfläche liegt in [`webui/`](webui) (Preact, gebaut mit esbuild). `build.sh` baut sie als eine einzige HTML-Datei, komprimiert sie mit gzip und schreibt sie als `IRT-ESP/src/webh/index.html.gz.h` in die Firmware. Die alte Bootstrap-Oberfläche (`IRT-ESP/src/websrc/`, gulp) wird nicht mehr gebaut.

Ohne Gerät entwickeln: `cd webui && npm run emulator`, dann http://localhost:8080 öffnen (Passwort `admin`). Der Emulator spielt die Firmware nach und liefert wechselnde Kesselwerte. Mit `RUECKLAUF=1` schickt er zusätzlich einen Rücklaufwert.

`cd webui && npm test` spielt alle Funktionen der alten Oberfläche gegen den Emulator durch (Chrome muss installiert sein).

Neu entschlüsselte iRT-Telegramme stehen in der Tabelle `irt_fields` in `IRT-ESP/src/irt.cpp` (über den Patch). Eine Zeile dort reicht für einen neuen Wert: Die Firmware wertet ihn aus, schickt ihn mit Bezeichnung und Einheit an die Weboberfläche, zeigt ihn in Telnet `info` und sendet ihn per MQTT in `boiler_data`. Unsichere Deutungen bekommen `sure = false` und erscheinen als „vermutet“. Die Seite **System → Rohwerte** zeigt alle gesehenen Telegrammtypen live mit ihrem letzten Wert, zum Weiterentschlüsseln.

Brennerstarts gesamt setzt die Firmware aus drei Bytes zusammen: F0011D (oben), F0011C (Mitte) und AB (unten). Das RC35 liest F0011C/D nur selten neu. Läuft AB vorher über, zählt die Firmware den Übertrag selbst. Der Zähler läuft nie rückwärts und erscheint erst, wenn F0011C/D einmal auf dem Bus waren.

Das Dashboard zeigt oben ein Anlagenschema: Regler, Kessel mit Flamme, Pumpe, Umschaltventil, Heizkreis und Warmwasserspeicher. Leitungen, die gerade durchströmt werden, laufen animiert. Die Farbe des Speichers geht von blau (kalt) nach rot (heiß). Oben zeigt er die gemessene Warmwassertemperatur, unten ist sie geschätzt, solange kein unterer Fühler da ist. Werte, die nicht in die Zeichnung passen, stehen als kleine Kacheln darunter.

Der Verlauf auf dem Dashboard zeigt die letzten 24 Stunden. Die Firmware merkt sich dafür alle 2 Minuten Vorlauf, Vorlauf-Soll, Rücklauf, Warmwasser, Außentemperatur und das Vorlauf-Soll vom Regler (ganze °C, gut 4 KB RAM) und liefert sie unter `/history` aus. Ältere Werte überschreibt sie. Nach einem Neustart beginnt der Verlauf neu.

Die älteren Werte (b1 bis b8) stehen in `GROUPS` oben in [`webui/src/main.jsx`](webui/src/main.jsx), passend zum Schlüssel, den `WebCallback()` in `IRT-ESP/src/ems-esp.cpp` schickt. Fehlt ein Schlüssel, bleibt die Kachel weg.

## Flashen (einmalig per USB)

Den Wemos **ohne Platine** per USB an den Mac anschließen, dann:

```bash
./build.sh upload
```

PlatformIO findet den USB-Port selbst. Der Wemos hat einen CH340-USB-Chip, macOS bringt den Treiber mit.

## Einrichten über den Access Point

Nach dem ersten Start öffnet der Wemos das offene WLAN **irt-esp** und schaltet die USB-Konsole ab. Mit Mac oder Handy in dieses WLAN wechseln und im Browser http://192.168.4.1 öffnen (Passwort: `admin`). Unter **Einstellungen**:

1. **iRT und Hardware:** Tx-Modus **4 – iRT passiv**, Speichern.
2. **MQTT:** vorerst aus, Speichern. Einschalten später, siehe [MQTT](#mqtt).
3. **Allgemein:** Serieller Port aus, Speichern.
4. **WLAN:** Modus Client, das eigene WLAN eintragen oder mit *Suchen* wählen (nur 2,4 GHz), Passwort, Speichern. Dann unter **Wartung → Neustart** neu starten. Danach ist der Wemos unter http://irt-esp.local erreichbar.

- Tx-Modus 4 ist der **passive iRT-Modus**. Niemals 5 oder 6 wählen: Das sind die aktiven Modi, die laut Autor den Kessel stören können. Die Weboberfläche zeigt sie erst nach einer ausdrücklichen Freischaltung mit Warnung. Auf unserer Platine ist der Sendepin D8 ohnehin nicht verbunden.
- Mit abgeschaltetem Serial Port empfängt D7 den Bus. Ab jetzt läuft alles übers WLAN.
- Dasselbe geht per Telnet (`nc 192.168.4.1 23`) mit `set wifi_mode client`, `set wifi_ssid …`, `set wifi_password …`, `set mqtt_enabled off`, `set tx_mode 4`, `set serial off`, `restart`.

## Bedienung

- **Weboberfläche:** http://irt-esp.local (Benutzer und Passwort: `admin`, in der Weboberfläche änderbar)
- **Telnet:** `nc irt-esp.local 23` (macOS hat kein `telnet` mehr)
  - `info` zeigt die empfangenen Werte und den Bus-Status.
  - `log j` zeigt alle rohen iRT-Telegramme (`irt_rawTelegram`). Damit siehst du, ob überhaupt etwas ankommt. `log v` zeigt sie nicht.
  - `log n` schaltet das Log wieder ab.
- **Zurück zur USB-Konsole:** per Telnet `set serial on` und `restart`.
- **WLAN geht nicht:** Findet der Wemos das WLAN nicht, öffnet er nach einer Weile einen eigenen Access Point. Notfalls per USB komplett neu aufsetzen: `pio run -t erase`, dann `./build.sh upload`.

### Werte für andere Programme: `GET /api/boiler`

Liefert die aktuellen Kesselwerte als JSON, ohne Anmeldung und nur lesend. Der Header `Access-Control-Allow-Origin: *` ist gesetzt, ein Dashboard kann die Werte also direkt im Browser abfragen. Die Schlüssel unter `boiler` sind dieselben wie in MQTT `boiler_data`. Werte, die noch nicht empfangen wurden, stehen als `null` da. Einstellungen und Passwörter sind nicht enthalten.

```bash
curl -s http://irt-esp.local/api/boiler   # oder die IP-Adresse des Wemos
```

```json
{"uptime":3600,"bus":{"connected":true,"rx":5120,"crcErrors":12},
 "boiler":{"selFlowTemp":55,"selBurnPow":80,"curFlowTemp":52,"retTemp":null,"wWCurTmp":49,"wWSelTemp":54,
  "outdoorTemp":2,"wWActivated":"on","wWHeat":"off","burnGas":"on","heatPmp":"on","fanWork":null,"ignWork":null,
  "heating_temp":null,"ServiceCode":null,"ServiceCodeNumber":null,"rcFlowSetTemp":39,"burnPhase":"Heizbetrieb (Flamme)",
  "burnStarts":624399,"burnMinTotal":1414775,"burnStartsSinceBoot":3,"burnMinSinceBoot":41,"cycleLockMin":0}}
```

| Schlüssel | Bedeutung | Einheit |
|---|---|---|
| `uptime` | Laufzeit seit dem letzten Neustart des Wemos | s |
| `bus.connected`, `bus.rx`, `bus.crcErrors` | Bus verbunden, empfangene Telegramme, Prüfsummenfehler | |
| `curFlowTemp`, `retTemp` | Vorlauf, Rücklauf (`null` ohne Rücklauffühler, z. B. GB122) | °C |
| `selFlowTemp` | Vorlauf-Soll des Kessels | °C |
| `rcFlowSetTemp` | Vorlauf-Soll vom Regler (RC35), `"Warmwasservorrang"` statt einer Zahl, solange Warmwasser Vorrang hat | °C |
| `wWCurTmp`, `wWSelTemp` | Warmwasser Ist und Soll (Soll vom RC35, iRT-Typ 0x00) | °C |
| `outdoorTemp` | Außentemperatur | °C |
| `selBurnPow` | Leistungsanforderung des Reglers (iRT 0x07: 0xCC → 80 %), nicht die tatsächliche Modulation | % |
| `wWActivated`, `wWHeat`, `burnGas`, `heatPmp`, `fanWork`, `ignWork` | Zustände | `"on"` / `"off"` |
| `burnPhase` | Betriebsphase als Text, unbekannte Werte als `"0x.."` (vermutet) | |
| `burnStarts` | Brennerstarts gesamt, wie im Infomenü des RC35 | |
| `burnMinTotal` | Brennerlaufzeit gesamt, wie „Betriebsstunden“ im RC35 | min |
| `burnStartsSinceBoot`, `burnMinSinceBoot` | Brennerstarts und Brennerlaufzeit seit dem Neustart des Wemos | –, min |
| `cycleLockMin` | Restzeit der Taktsperre (vermutet) | min |
| `heatMaxTemp` | Maximale Kesseltemperatur Heizung, eingestellt mit dem linken Knopf am Kessel | °C |
| `heatKnobRaw` | Rohwert dieses Knopfs (etwa 24 je Skalenstrich) | |
| `displayText` | Text zur Anzeige am Kessel (0xA3) laut GB122-Anleitung, z. B. „Brennerintervallschaltung (10 min ab Brennerstart)“. Der Code selbst steht in `ServiceCode`. | |
| `displayFault` | `true`, wenn die Anzeige eine Störung meldet (erstes Zeichen 2–9 oder E). Die Weboberfläche zeigt dann oben eine Warnung. | |
| `burnModRaw` | Brennerleistung über der Mindestleistung, Rohwert 0–255. Beim GB122-19 grob 9,7 kW + Wert/255 · 9,3 kW (00 = Stufe 1, FF = 19 kW). Direkt nach dem Start kurz AA, dann oft 01: das sind Marken, keine Leistung. Vermutet. | |
| `heating_temp`, `ServiceCode`, `ServiceCodeNumber` | aus der Original-Firmware, beim iRT meist `null` | |

Neue Werte aus `irt_fields` in `irt.cpp` erscheinen hier und in MQTT von selbst.

### MQTT

Als Broker eignet sich jeder MQTT-Broker im Heimnetz, zum Beispiel Mosquitto oder die MQTT-Broker-App auf einem Homey Pro. Einrichten in der Weboberfläche unter **Einstellungen → MQTT**: einschalten, IP, Port, Benutzer, Passwort, Basis `home`, Speichern, Neustart. Telnet `info` zeigt danach, ob MQTT verbunden ist.

| Topic | Inhalt |
|---|---|
| `home/irt-esp/boiler_data` | JSON mit denselben Schlüsseln wie `boiler` in `/api/boiler` |
| `home/irt-esp/heating_active` | `1` / `0`, Brenner heizt |
| `home/irt-esp/tapwater_active` | `1` / `0`, Warmwasserbereitung läuft |
| `home/irt-esp/status` | `online` / `offline` (Last Will, zeigt Ausfälle des Wemos) |
| `home/irt-esp/start` | `start` nach jedem Neustart |
| `home/irt-esp/heartbeat` | Systemwerte, nur wenn Heartbeat in den Einstellungen an ist |

Nachrichten werden ohne Retain gesendet: Wer neu abonniert, sieht Werte erst beim nächsten Senden.

Hinweis: Lehnt der Broker Benutzer oder Passwort ab, meldet die Firmware nur „TCP Disconnected“ (Bibliothek AsyncMqttClient 0.8.2). Zum Prüfen von einem Rechner aus: `mosquitto_sub -h BROKER-IP -u BENUTZER -P PASSWORT -t 'home/irt-esp/#' -v`.

Firmware-Updates gehen nach der Einrichtung auch übers WLAN: erst `./build.sh`, dann `pio run -e ota -t upload`. Löst der Rechner `irt-esp.local` nicht auf, die IP-Adresse angeben: `pio run -e ota -t upload --upload-port IP-ADRESSE`.
