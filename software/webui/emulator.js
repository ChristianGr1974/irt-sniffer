// Spielt die Firmware nach, damit die Weboberfläche ohne Gerät läuft.
// Start: npm run emulator, dann http://localhost:8080 öffnen (Passwort: admin).
// Ohne Rücklauffühler wie der GB122 (b6 fehlt). Mit RUECKLAUF=1 schickt er einen Rücklaufwert.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = +process.env.PORT || 8080;
const PASSWORD = 'admin';

let config = {
    command: 'configfile',
    network: { ssid: 'Heimnetz', password: 'geheim', wmode: 0, staticip: '', gatewayip: '', nmask: '', dnsip: '' },
    general: { password: PASSWORD, serial: false, hostname: 'irt-esp', log_events: false, log_ip: '', version: '1.9.1' },
    mqtt: { enabled: false, heartbeat: false, ip: '', user: '', port: 1883, qos: 0, keepalive: 60, retain: false, password: '', base: 'home', nestedjson: false },
    ntp: { server: 'pool.ntp.org', interval: 720, enabled: false, timezone: 2 },
};
let custom = {
    command: 'custom_configfile',
    settings: { led: true, led_gpio: 2, dallas_gpio: 14, dallas_parasite: false, listen_mode: false, shower_timer: false, shower_alert: false, publish_time: 10, tx_mode: 4, bus_id: 11, master_thermostat: 0, known_devices: '', flowtemp_p: 10, flowtemp_i: 0, flowtemp_d: 0, max_flowtemp: 80 },
};
const started = Date.now();

const wander = (v, lo, hi, step) => Math.min(hi, Math.max(lo, v + (Math.random() - 0.5) * step));
let flow = 52, ww = 49, burner = 40;

// Ein Brennerzyklus im Zeitraffer (eine Phase alle 6 s), damit sich Rohwerte und neue iRT-Werte bewegen.
// Labels und Schlüssel wie in irt_fields (irt.cpp).
const PHASES = [[0x00, 'aus'], [0x80, 'Start Heizung'], [0x03, 'Heizbetrieb (Flamme)'], [0x00, 'aus'], [0x84, 'Start Warmwasser'], [0x07, 'Warmwasserbetrieb (Flamme)'], [0x04, 'Nachlauf Warmwasser']];
const raw = { '00': 0x36, '01': 0x26, '05': 0x04, '07': 0x00, '73': 0x52, '78': 0x07, '83': 0x00, '81': 0x37, '84': 0x57, '90': 0x70, '96': 0x10, '97': 0, A4: 0x2E, A6: 0x00, A8: 0x3D, AA: 0xDC, AB: 0x0C, C9: 0, F0011B: 0x5A, F0011C: 0x87, F0011D: 0x09, F0011E: 0xAC, F0011F: 0x15, F0055B: 0x12, F01FFE: 0x00 };
let step = -1, starts = 0, minutes = 0;
function irtCycle() {
    const s = Math.floor((Date.now() - started) / 6000);
    while (step < s) {
        step++;
        const [ph] = PHASES[step % PHASES.length];
        raw['97'] = ph;
        if (ph & 0x80) { raw.AB = (raw.AB + 1) & 0xFF; starts++; }
        if (ph & 0x03) { raw.AA = raw.AA === 1 ? 0xFF : raw.AA - 1; if (raw.AA === 0xFF) raw.F0011E++; minutes++; }
        raw.C9 = ph === 0x00 && raw.C9 === 0 ? 0x0A : Math.max(0, raw.C9 - 1);
        raw['01'] = ph & 0x04 ? 0x00 : 0x26 + (step % 3) * 4;
    }
    const phase = PHASES[step % PHASES.length][1];
    const irt = [
        { t: 0x01, k: 'rcFlowSetTemp', l: 'Vorlauf-Soll vom Regler', u: '°C', v: raw['01'] || 'Warmwasservorrang', s: true },
        { t: 0x97, k: 'burnPhase', l: 'Betriebsphase', u: '', v: phase, s: false },
        { t: 0xAB, k: 'burnStarts', l: 'Brennerstarts gesamt', u: '', v: 0x09870C + starts, s: true },
        { t: 0xAB, k: 'burnStartsSinceBoot', l: 'Brennerstarts seit Neustart', u: '', v: starts, s: true },
        { t: 0xAA, k: 'burnMinTotal', l: 'Brennerlaufzeit gesamt', u: 'min', v: ((raw.F0011F << 8) | raw.F0011E) * 255 + 0xFF - raw.AA, s: true },
        { t: 0xAA, k: 'burnMinSinceBoot', l: 'Brennerlaufzeit seit Neustart', u: 'min', v: minutes, s: true },
        { t: 0xC9, k: 'cycleLockMin', l: 'Taktsperre Restzeit', u: 'min', v: raw.C9, s: false },
        { t: 0x81, k: 'heatMaxTemp', l: 'Max. Kesseltemperatur (Knopf)', u: '°C', v: raw['81'], s: true },
        { t: 0x90, k: 'heatKnobRaw', l: 'Heizungsknopf Rohwert', u: '', v: raw['90'], s: true },
        { t: 0xA3, k: 'displayText', l: 'Anzeige am Kessel', u: '', v: raw['97'] & 0x04 ? 'Normaler Warmwasserbetrieb' : raw['97'] & 0x03 ? 'Normaler Heizbetrieb' : 'Betriebsbereit, wartet auf Anforderung', s: true },
        { t: 0xA3, k: 'displayFault', l: 'Störung', u: '', v: 'nein', s: true },
        { t: 0x83, k: 'burnModRaw', l: 'Brennerleistung über Minimum (Rohwert)', u: '', v: raw['83'], s: false },
    ];
    const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
    return { irt, raw: Object.keys(raw).sort().map((k) => k + ':' + hex(raw[k], 2)).join(' ') };
}

// 24 h wie irt_history_loop() in irt.cpp: Kopf step,len,count,head,age (uint16 LE), dann je Punkt 6 Kanäle int8, -128 = kein Wert.
// Kanäle: Vorlauf, Vorlauf-Soll Kessel, Rücklauf, Warmwasser, Außen, Vorlauf-Soll Regler.
function history24h() {
    const step = 120, len = 720, n = 6, buf = Buffer.alloc(10 + len * n, 0x80);
    [step, len, len, 0, (Date.now() - started) / 1000 % step].forEach((v, i) => buf.writeUInt16LE(Math.floor(v), i * 2));
    for (let i = 0; i < len; i++) {
        const h = i / 30, set = Math.round(45 + 8 * Math.cos((h - 5) / 24 * 2 * Math.PI));
        const v = [set - 4 + Math.round(6 * Math.sin(i / 3)), set, null, Math.round(48 + 4 * Math.sin(i / 20)), Math.round(6 + 4 * Math.sin((h - 9) / 24 * 2 * Math.PI)), i % 90 < 8 ? null : set];
        v.forEach((x, c) => x != null && buf.writeInt8(x, 10 + i * n + c));
    }
    return buf;
}

function customStatus() {
    const cycle = irtCycle(); // zuerst, damit Brenner und Phase im selben Takt stimmen
    flow = Math.round(wander(flow, 38, 70, 3));
    ww = Math.round(wander(ww, 44, 58, 1));
    burner = raw['97'] & 0x03 ? Math.round(wander(burner || 40, 10, 100, 12)) : 0;
    const boiler = { ok: true, bm: 'iRT', b1: raw['97'] & 0x04 ? 'running' : 'idle', b2: raw['97'] === 0x03 || raw['97'] === 0x80 ? 'running' : 'idle', b3: burner, b4: flow, b5: ww, b7: 55, b8: 7, b9: raw['00'] };
    if (process.env.RUECKLAUF) boiler.b6 = flow - 12;
    return {
        command: 'custom_status', version: '1.9.1', customname: 'IRT-ESP',
        appurl: 'https://github.com/Victor-Mo/IRT-ESP', updateurl: 'https://api.github.com/repos/Victor-Mo/IRT-ESP/releases/latest', updateurl_dev: 'https://api.github.com/repos/Victor-Mo/IRT-ESP/releases/tags/travis-dev-build',
        emsbus: { ok: true, msg: 'iRT Bus Connected with Rx working.', devices: [{ type: 'Boiler', model: 'UBA', version: '0.0', productid: '0' }] },
        thermostat: { ok: false }, boiler, sm: { ok: false }, hp: { ok: false },
        ...cycle,
    };
}

function status() {
    const t = Math.floor((Date.now() - started) / 1000);
    return {
        command: 'status', availspiffs: 948, spiffssize: 957, initheap: 31000, heap: 17000 + Math.round(Math.random() * 2000),
        sketchsize: 622, availsize: 2448, ip: '192.168.1.50', ssid: config.network.ssid, mac: '02:00:00:00:00:01',
        signalstr: 64, systemload: Math.round(Math.random() * 5), mqttconnected: false, mqttheartbeat: false,
        uptime: `${Math.floor(t / 86400)} days ${Math.floor(t / 3600) % 24} hours ${Math.floor(t / 60) % 60} minutes ${t % 60} seconds`,
    };
}

// Wie die Firmware: /login prüft Basic und setzt ein Cookie, alles andere nimmt das Cookie. Nie WWW-Authenticate.
const token = () => require('crypto').createHash('sha1').update(config.general.password + ':emulator').digest('hex');
const loginOk = (req) => req.headers.authorization === 'Basic ' + Buffer.from('admin:' + config.general.password).toString('base64');
const authed = (req) => loginOk(req) || (req.headers.cookie || '').includes('irtauth=' + token());
const deny = (res) => { res.writeHead(401, { 'Content-Type': 'text/plain' }); res.end('Unauthorized'); };

const server = http.createServer((req, res) => {
    if (req.url === '/login') {
        if (!loginOk(req)) return deny(res);
        res.writeHead(200, { 'Set-Cookie': `irtauth=${token()}; Path=/; Max-Age=31536000; SameSite=Strict` });
        return res.end('Success');
    }
    if (req.url === '/update' && req.method === 'POST') {
        let n = 0;
        req.on('data', (d) => (n += d.length));
        req.on('end', () => {
            console.log(`[update] ${n} Bytes empfangen (nichts geflasht)`);
            res.end(authed(req) ? 'OK' : 'FAIL');
        });
        return;
    }
    if (req.url === '/api/boiler') {
        // wie api_boiler_send() in ems-esp.cpp, Schlüssel wie MQTT boiler_data
        const st = customStatus(), b = st.boiler;
        const boiler = { selFlowTemp: b.b7, selBurnPow: b.b3, curFlowTemp: b.b4, retTemp: b.b6 ?? null, wWCurTmp: b.b5, wWSelTemp: b.b9, outdoorTemp: b.b8 ?? null,
            wWActivated: 'on', wWHeat: b.b1 === 'running' ? 'on' : 'off', burnGas: b.b3 > 0 ? 'on' : 'off', heatPmp: b.b2 === 'running' ? 'on' : 'off',
            fanWork: null, ignWork: null, heating_temp: null, ServiceCode: null, ServiceCodeNumber: null };
        st.irt.forEach((x) => (boiler[x.k] = x.v));
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify({ uptime: Math.floor((Date.now() - started) / 1000), bus: { connected: true, rx: 1234, crcErrors: 3 }, boiler }));
    }
    if (req.url === '/history') {
        if (!authed(req)) return deny(res);
        return res.end(history24h());
    }
    if (req.url === '/' || req.url === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(path.join(__dirname, 'dist/index.html')));
    }
    res.writeHead(404);
    res.end('Not found');
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws' || !authed(req)) {
        socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
        return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
});
const all = (o) => wss.clients.forEach((c) => c.send(JSON.stringify(o)));

wss.on('connection', (ws) => {
    ws.on('message', (m) => {
        const o = JSON.parse(m);
        console.log('[ws]', o.command);
        switch (o.command) {
            case 'getconf': all(config); all(custom); break;
            case 'configfile': config = o; break;
            case 'custom_configfile': custom = o; break;
            case 'custom_status': all(customStatus()); break;
            case 'status': all(status()); break;
            case 'gettime': all({ command: 'gettime', epoch: Math.floor(Date.now() / 1000) }); break;
            case 'scan':
                setTimeout(() => all({ command: 'ssidlist', list: [
                    { ssid: 'Heimnetz', bssid: '02:00:00:00:01:01', rssi: -48 },
                    { ssid: 'Nachbar', bssid: '02:00:00:00:01:02', rssi: -81 },
                    { ssid: 'Gast', bssid: '9C:F1:90:C5:15:03', rssi: -67 },
                ] }), 1500);
                break;
            case 'restart':
            case 'destroy':
                setTimeout(() => wss.clients.forEach((c) => c.terminate()), 300);
                break;
        }
    });
});

server.listen(PORT, () => console.log(`Emulator läuft: http://localhost:${PORT} (Passwort: ${PASSWORD})`));
