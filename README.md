# iRT-Sniffer

> **English summary:** A passive, galvanically isolated reader for the **iRT bus** of older Buderus and Nefit gas boilers (tested: Buderus Logamax plus GB122 with UBA1.5 and RC35 controller). A Wemos D1 mini (ESP8266) running a patched [IRT-ESP](https://github.com/Victor-Mo/IRT-ESP) decodes the traffic and publishes boiler values via web UI, JSON API and MQTT. Includes KiCad PCB and new protocol findings. Documentation is in German.

Ein passiver Mitleser für den **iRT-Bus** älterer Buderus- und Nefit-Gaskessel. Ein Wemos D1 mini liest mit, was Regler und Kessel austauschen, und stellt die Werte im Heimnetz bereit: als Weboberfläche, JSON-API, MQTT und über Telnet.

Entwickelt und getestet an einem **Buderus Logamax plus GB122-19 mit UBA1.5 und dem Regler RC35**. Auf solchen Anlagen läuft nicht EMS, sondern das ältere iRT-Protokoll (UBA1). Deshalb empfangen EMS-Gateways dort nichts.

![Platine](hardware/kicad/irt-sniffer-3d.png)

## Was er kann

- **Nur lesen:** Die Schaltung hat keinen Sendezweig. Sie kann den Bus physisch nicht beeinflussen.
- **Galvanisch getrennt:** Ein isolierter DC/DC-Wandler und ein Optokoppler trennen Bus und Wemos.
- **Werte:** Vorlauf, Warmwasser, Außentemperatur, die Sollwerte vom Regler, Brennerphase, Brennerstarts und Betriebsstunden gesamt, Taktsperre, die am Kessel eingestellte Maximaltemperatur und weitere. Was über die einzelnen Telegramme bekannt ist, steht in [software/iRT-Protokoll.md](software/iRT-Protokoll.md).
- **Weboberfläche** mit Anlagenschema, Live-Werten und 24-Stunden-Verlauf; **JSON** unter `GET /api/boiler`; **MQTT** für Hausautomation.

## Aufbau des Repos

| Ordner | Inhalt |
|---|---|
| [`hardware/`](hardware/sniffer-schaltung.md) | Schaltung, KiCad-Platine (inkl. Fertigungsdaten für JLCPCB), Breadboard-Variante, Stückliste und Einkaufsliste |
| [`software/`](software/README.md) | Firmware: IRT-ESP mit unseren Änderungen als Patch, neue Weboberfläche, Bauen, Flashen, Einrichten, API und MQTT |

## Sicherheit

Der Bus liegt im Kessel auf Kleinspannung, der Kessel selbst hängt aber am Netz. Anschließen nur bei ausgeschaltetem Kessel und auf eigenes Risiko. In der Firmware nur den passiven Modus (`tx_mode 4`) verwenden. Mehr dazu in [hardware/sniffer-schaltung.md](hardware/sniffer-schaltung.md#sicherheit).

## Grundlage und Dank

- **Firmware:** [IRT-ESP](https://github.com/Victor-Mo/IRT-ESP) von **Victor-Mo**, das iRT-Protokoll auf einen ESP8266 bringt. Es ist selbst ein Fork von [EMS-ESP](https://github.com/emsesp/EMS-ESP) (proddy). Dieses Repo enthält IRT-ESP unverändert als Git-Submodul. Unsere Änderungen liegen als Patch in [`software/patches/`](software/patches/irt-esp.patch).
- **Schaltung:** Der Empfangszweig folgt Victor-Mos Schaltung `IRT-V09`, die auf dem EMS-Gateway von [BBQKees](https://bbqkees-electronics.nl/) beruht. Neu gezeichnet, ohne Sendezweig und mit galvanischer Trennung.
- **Protokollwissen:** das IRT-ESP-Wiki und der Thread [GB122 mit UBA1.5 und ERC](https://www.mikrocontroller.net/topic/205249) auf mikrocontroller.net.

## Lizenz

- **Software** (Patch, Weboberfläche, Skripte): [LGPL-3.0](LICENSE), wie IRT-ESP. Die LGPL ergänzt die [GPL-3.0](LICENSE.GPL-3.0).
- **Hardware** (Schaltung, Platine): [CERN-OHL-P-2.0](hardware/LICENSE).

Das Projekt hat keine Verbindung zu Buderus, Bosch oder Nefit. Markennamen gehören ihren Inhabern.
