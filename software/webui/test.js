// Prüft, dass alle Funktionen der alten IRT-ESP-Oberfläche in der neuen gehen.
// Start: npm test (baut, startet den Emulator auf Port 8080 und steuert Chrome).
// Chrome-Pfad notfalls über CHROME=... setzen.
const { chromium } = require('playwright-core');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
let failed = 0;
const ok = (c, m) => { if (!c) failed++; console.log((c ? 'OK   ' : 'FEHL ') + m); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'irt-webui-'));
let log = '';
const emu = spawn(process.execPath, [path.join(__dirname, 'emulator.js')]);
emu.stdout.on('data', (d) => (log += d));
(async () => {
  await new Promise((r) => setTimeout(r, 800));
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const ctx = await b.newContext({ acceptDownloads: true });
  const pg = await ctx.newPage();
  const dialogs = [];
  const challenges = [];
  pg.on('response', (r) => r.headers()['www-authenticate'] && challenges.push(r.url()));
  pg.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  const go = async (h) => { await pg.evaluate((x) => (location.hash = x), h); await pg.waitForTimeout(400); };
  const login = async () => { await pg.waitForSelector('.login, header p.ok'); if (await pg.isVisible('header p.ok')) return; await pg.fill('.login input', 'admin'); await pg.click('.login button'); await pg.waitForSelector('.tabs'); };
  const row = (label) => pg.locator('label.row', { hasText: label }).locator('input, select').first();
  const save = async () => { await pg.click('button:has-text("Speichern")'); await pg.waitForTimeout(300); };

  await pg.goto('http://localhost:8080/'); await login(); await pg.waitForSelector('.tiles');
  ok(await pg.isVisible('.plant svg') && await pg.isVisible('.plant text:has-text("Kessel")') && await pg.isVisible('.plant .tag:has-text("Vorlauf")'), 'Dashboard: Anlagenschema mit Kessel und Vorlauf');
  ok(!(await pg.isVisible('text=Rücklauf')), 'Dashboard: kein Rücklauf ohne b6');
  ok(await pg.isVisible('text=Brennerstarts seit Neustart') && await pg.isVisible('text=Brennerstarts gesamt') && await pg.locator('.plant text.phase').count() === 1, 'Dashboard: neu entschlüsselte Werte aus der Firmware');
  ok(/^3,8/.test(await pg.locator('.knobtile .val').innerText()), 'Dashboard: Heizungsknopf als Stellung 1–10 nach Tabelle der Anleitung');
  ok(await pg.locator('.knobtile line.tick').count() === 10 && await pg.locator('.knobtile .kmark').count() === 1, 'Dashboard: Heizungsknopf mit Skala und Zeiger');
  ok(await pg.evaluate(() => [...document.querySelectorAll('.tiles.mini .tile')].every((t) => t.scrollWidth <= t.clientWidth + 1)), 'Dashboard: Beschriftungen der kleinen Kacheln laufen nicht über');
  ok(await pg.locator('.plant text:has-text("Brennerleistung")').count() === 0 && /Flamme (an|aus)/.test(await pg.locator('.plant text.flamestate').textContent()) && await pg.isVisible('.tile:has-text("anforderung Regler")'), 'Dashboard: Flamme statt Brennerleistung, Anforderung als Kachel');
  ok(await pg.locator('.tile small:has-text("vermutet")').count() >= 1, 'Dashboard: unsichere Werte als vermutet markiert');
  await pg.waitForSelector('.chart path');
  ok(await pg.isVisible('text=letzte 24 Stunden') && await pg.locator('.chart path').count() >= 4, 'Dashboard: Verlauf der letzten 24 h vom Gerät');
  await go('#/rohwerte'); await pg.waitForTimeout(800);
  ok(await pg.locator('table.raw tbody tr').count() >= 10 && await pg.isVisible('td:has-text("F0011B")'), 'Rohwerte: Tabelle mit allen Typen inklusive F0');
  ok(await pg.isVisible('td:has-text("Betriebsphase")') && await pg.isVisible('td:has-text("Warmwasser-Soll vom RC35")'), 'Rohwerte: bekannte Typen mit Bedeutung');
  await go('#/system'); await pg.waitForTimeout(800);
  ok(await pg.isVisible('text=Laufzeit') && await pg.isVisible('text=02:00:00:00:00:01'), 'System: Status mit Laufzeit, MAC');

  await go('#/wlan'); await pg.click('text=Suchen'); await pg.waitForTimeout(1800);
  ok(await pg.locator('#ssids option').count() === 3, 'WLAN: Suche liefert 3 Netze');
  await row('IP-Adresse').fill('192.168.1.51'); await save();
  await go('#/allgemein');
  await row('Admin-Passwort').fill(''); await save();
  ok(dialogs.pop().includes('nicht leer'), 'Allgemein: leeres Passwort abgelehnt');
  await row('Admin-Passwort').fill('admin'); await row('Hostname').fill('irt-test'); await save();
  await go('#/mqtt'); await row('Port').fill('1884'); await save();
  await go('#/zeit'); await row('NTP').check(); await row('NTP-Server').fill('de.pool.ntp.org'); await save();
  await go('#/irt'); await row('MQTT-Intervall').fill('20'); await save();
  ok(await pg.isVisible('.banner.warn'), 'Hinweis Neustart nach Speichern');

  await go('#/backup');
  const [d1] = await Promise.all([pg.waitForEvent('download'), pg.click('button:has-text("Herunterladen") >> nth=0')]);
  const [d2] = await Promise.all([pg.waitForEvent('download'), pg.click('button:has-text("Herunterladen") >> nth=1')]);
  const sys = JSON.parse(fs.readFileSync(await d1.path())), cus = JSON.parse(fs.readFileSync(await d2.path()));
  ok(sys.command === 'configfile' && sys.general.hostname === 'irt-test', 'Sicherung System: ' + d1.suggestedFilename());
  ok(cus.command === 'custom_configfile' && cus.settings.publish_time === 20, 'Sicherung iRT: ' + d2.suggestedFilename());
  sys.mqtt.port = 1885; fs.writeFileSync(path.join(tmp, 'sys.json'), JSON.stringify(sys));
  await pg.setInputFiles('input[type=file] >> nth=0', path.join(tmp, 'sys.json')); await pg.waitForTimeout(400);
  ok(dialogs.pop().includes('einspielen'), 'Wiederherstellen System mit Rückfrage');
  await pg.setInputFiles('input[type=file] >> nth=1', path.join(tmp, 'sys.json')); await pg.waitForTimeout(400);
  ok(dialogs.pop().includes('keine gültige'), 'Wiederherstellen iRT lehnt falsche Datei ab');

  await go('#/update');
  fs.writeFileSync(path.join(tmp, 'test.bin'), Buffer.alloc(200000));
  await pg.setInputFiles('input[type=file]', path.join(tmp, 'test.bin'));
  await pg.click('button:has-text("Hochladen")'); await pg.waitForTimeout(1000);
  ok(await pg.isVisible('text=Update erfolgreich'), 'Firmware-Update: Upload an /update');
  ok(await pg.isVisible('button:has-text("Entwicklungs-Build prüfen")'), 'Update: stabil und Entwicklungs-Build');

  await pg.waitForTimeout(500);
  await pg.reload(); await login();
  await go('#/wlan'); ok(await row('IP-Adresse').inputValue() === '192.168.1.51', 'WLAN gespeichert');
  await go('#/allgemein'); ok(await row('Hostname').inputValue() === 'irt-test', 'Allgemein gespeichert');
  await go('#/mqtt'); ok(await row('Port').inputValue() === '1885', 'MQTT gespeichert, Wiederherstellung übernommen');
  await go('#/zeit'); ok(await row('NTP').isChecked(), 'Zeit gespeichert');
  await pg.click('text=Jetzt abgleichen'); await pg.waitForTimeout(300);
  await go('#/irt'); ok(await row('MQTT-Intervall').inputValue() === '20', 'iRT gespeichert');

  await pg.click('button[title=Abmelden]'); await pg.waitForSelector('.login', { timeout: 5000 });
  ok(true, 'Abmelden führt zur Anmeldung'); await login();
  await go('#/neustart'); await pg.click('text=Jetzt neu starten'); await pg.waitForTimeout(300);
  ok(await pg.isVisible('a[href="http://irt-test.local"]'), 'Neustart: Link auf irt-test.local');
  await pg.waitForTimeout(4500); ok(!(await pg.isVisible('.banner.info')), 'Neustart: wieder verbunden');
  await go('#/reset');
  ok(await pg.isDisabled('button:has-text("Alles löschen")'), 'Werkseinstellungen gesperrt ohne Hostname');
  await pg.locator('label.row input').fill('irt-test');
  await pg.click('button:has-text("Alles löschen")'); await pg.waitForTimeout(500);
  ok(await pg.isVisible('text=Einstellungen werden gelöscht'), 'Werkseinstellungen ausgelöst');
  await b.close();
  for (const c of ['getconf', 'custom_status', 'status', 'scan', 'gettime', 'forcentp', 'configfile', 'custom_configfile', 'restart', 'destroy'])
    ok(log.includes('[ws] ' + c + '\n'), 'WebSocket-Befehl ' + c);
  ok(log.includes('[update]'), 'POST /update');
  const api = await fetch('http://localhost:8080/api/boiler');
  const j = await api.json();
  ok(api.status === 200 && api.headers.get('access-control-allow-origin') === '*' && !api.headers.get('www-authenticate') && typeof j.boiler.burnStarts === 'number' && j.boiler.burnMinTotal >= 1414775 && 'retTemp' in j.boiler && j.bus.connected === true && j.boiler.wWSelTemp === 54, 'GET /api/boiler ohne Login, mit CORS');
  ok(challenges.length === 0, 'Kein Browser-Login-Dialog (nie WWW-Authenticate) ' + challenges.join(' '));
  emu.kill();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); emu.kill(); process.exit(1); });
