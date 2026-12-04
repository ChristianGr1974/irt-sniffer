# Mitmachen

Beiträge sind willkommen, am liebsten als **Pull Request** aus einem eigenen Fork. Beschreibungen gern auf Deutsch oder Englisch.

## Besonders hilfreich

- **Mitschnitte von anderen Anlagen.** Kesseltyp, Feuerungsautomat (UBA-Version) und Regler angeben, dazu einen Mitschnitt mit `log j` (siehe [software/README.md](software/README.md)) und was währenddessen an der Anlage passiert ist (z. B. „12:07 Warmwasser gezapft“). Damit lassen sich weitere Telegramme entschlüsseln.
- **Neue Deutungen** von Telegrammtypen in [software/iRT-Protokoll.md](software/iRT-Protokoll.md), mit der Beobachtung, die sie belegt.
- Fehlerberichte und Verbesserungen an Firmware-Patch, Weboberfläche und Platine.

## Regeln

- **Nur passiv.** Beiträge dürfen nichts auf den Bus senden. In der Firmware bleibt `tx_mode 4` die einzige empfohlene Einstellung.
- Firmware-Änderungen gehören in den Patch: im Submodul ändern, testen, dann `git -C software/IRT-ESP diff > software/patches/irt-esp.patch`.
- Weboberfläche: vor dem PR `npm test` in `software/webui` laufen lassen.
- Mit einem Beitrag stimmst du zu, dass er unter der Lizenz des jeweiligen Teils steht (Software LGPL-3.0, Hardware CERN-OHL-P-2.0).
