import { render } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import './style.css';

// ---------------------------------------------------------------------------
// Werte im Dashboard. Ein neuer Wert ist eine neue Zeile: [Schlüssel, Bezeichnung, Einheit, Farbe].
// Der Schlüssel ist das Feld in "custom_status", das WebCallback() in ems-esp.cpp füllt.
// Schickt die Firmware einen Schlüssel nicht, wird die Kachel nicht angezeigt.
// Statt einer Einheit kann ein Objekt stehen, das Textwerte übersetzt.
// Farbe 1–5 wie im Energy-Monitor: 1 orange, 2 grün, 3 lila, 4 türkis, 5 gelb.
// Neu entschlüsselte iRT-Werte stehen nicht hier: Die Firmware schickt sie mit Bezeichnung
// und Einheit in "irt" (Tabelle irt_fields in irt.cpp), das Dashboard zeigt sie von selbst.
// Werte in °C der ersten Gruppe erscheinen zusätzlich im Verlaufsdiagramm.
// ---------------------------------------------------------------------------
const STATE = { running: 'läuft', idle: 'bereit', off: 'aus', on: 'an' };
const MODE = { auto: 'Automatik', manual: 'Manuell', day: 'Tag', night: 'Nacht', off: 'Aus' };
const GROUPS = [
    ['boiler', 'Kessel', 'bm', [
        ['b4', 'Vorlauf', '°C', 1],
        ['b7', 'Vorlauf-Soll', '°C', 5],
        ['b6', 'Rücklauf', '°C', 3],
        ['b5', 'Warmwasser', '°C', 4],
        ['b9', 'Warmwasser-Soll', '°C', '4 dash'],
        ['b8', 'Außen', '°C', 2],
        ['b3', 'Leistungsanforderung Regler', '%', 1],
        ['b2', 'Heizung', STATE],
        ['b1', 'Warmwasserbereitung', STATE],
    ]],
    ['thermostat', 'Regler', 'tm', [
        ['tc', 'Raum', '°C', 3],
        ['ts', 'Raum-Soll', '°C', 5],
        ['tmode', 'Betriebsart', MODE],
    ]],
    ['sm', 'Solarmodul', 'sm', [
        ['sm1', 'Kollektor', '°C', 1],
        ['sm2', 'Speicher unten', '°C', 4],
        ['sm3', 'Pumpenmodulation', '%'],
        ['sm4', 'Pumpe', STATE],
        ['sm5', 'Energie letzte Stunde', 'Wh'],
        ['sm6', 'Energie heute', 'Wh'],
        ['sm7', 'Energie gesamt', 'kWh'],
    ]],
    ['hp', 'Wärmepumpe', 'hm', [
        ['hp1', 'Modulation', '%'],
        ['hp2', 'Drehzahl', '%'],
    ]],
];

// ---------------------------------------------------------------------------
// Verbindung zur Firmware: ein WebSocket, die Antworten landen in einem globalen Zustand.
// ---------------------------------------------------------------------------
let ws, everOpened = false;
let store = { conn: 'connecting' };
const subs = new Set();
const set = (patch) => { store = { ...store, ...patch }; subs.forEach((f) => f()); };
const send = (obj) => ws && ws.readyState === 1 && ws.send(JSON.stringify(obj));
const cmd = (command) => send({ command });
const KEYS = { configfile: 'config', custom_configfile: 'custom', custom_status: 'live', status: 'status', ssidlist: 'ssids' };

// Verlauf nur im Browser, seit die Seite offen ist (das Gerät speichert keinen Verlauf).
// Live-Punkte alle 2 s, höchstens 30 min. Die 24 h davor kommen vom Gerät (/history, alle 2 min ein Punkt).
const history = [];
// Kanäle in der Reihenfolge von irt_history_loop() in irt.cpp, ganze °C, -128 = kein Wert
const HIST_KEYS = ['b4', 'b7', 'b6', 'b5', 'b8', 'irt_rcFlowSetTemp'];
let deviceHist = [];
function loadHistory() {
    fetch('/history', { cache: 'no-store' }).then((r) => (r.ok ? r.arrayBuffer() : null)).then((buf) => {
        if (!buf || buf.byteLength < 10) return;
        const d = new DataView(buf);
        const [step, len, count, head, age] = [0, 2, 4, 6, 8].map((o) => d.getUint16(o, true));
        const n = HIST_KEYS.length, v = new Int8Array(buf, 10), now = Date.now();
        if (v.length < len * n) return;
        deviceHist = Array.from({ length: count }, (_, i) => {
            const slot = (head - count + i + len) % len, p = { t: now - (age + (count - 1 - i) * step) * 1000 };
            HIST_KEYS.forEach((k, c) => v[slot * n + c] !== -128 && (p[k] = v[slot * n + c]));
            return p;
        });
        set({ histAt: now });
    }).catch(() => {});
}
const rawSeen = {}; // Telegrammtyp -> { v, prev, at }
function record(o) {
    const now = Date.now();
    (o.raw || '').split(' ').forEach((e) => {
        const [t, v] = e.split(':');
        const r = rawSeen[t];
        if (t && (!r || r.v !== v)) rawSeen[t] = { v, prev: r && r.v, at: r ? now : 0 };
    });
    const [key, , , values] = GROUPS[0];
    const g = o[key];
    if (!g || !g.ok) return;
    const p = { t: now };
    values.forEach(([k, , u]) => u === '°C' && typeof g[k] === 'number' && (p[k] = g[k]));
    (o.irt || []).forEach((x) => x.u === '°C' && typeof x.v === 'number' && (p['irt_' + x.k] = x.v));
    history.push(p);
    if (history.length > 900) history.shift();
}

function useStore() {
    const [, force] = useState(0);
    const seen = store;
    useEffect(() => {
        const f = () => force((n) => n + 1);
        subs.add(f);
        if (seen !== store) f(); // Änderung zwischen Rendern und Anmelden nicht verpassen
        return () => subs.delete(f);
    }, []);
    return store;
}

function connect() {
    if (ws) return;
    const sock = (ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'));
    sock.onopen = () => {
        everOpened = true;
        set({ conn: 'open', busy: null });
        cmd('getconf');
        cmd('custom_status');
    };
    sock.onmessage = (e) => {
        let o;
        try { o = JSON.parse(e.data); } catch (err) { return; }
        if (o.command === 'gettime') set({ time: { epoch: o.epoch, at: Date.now() } });
        else if (KEYS[o.command]) {
            if (o.command === 'custom_status') record(o);
            set({ [KEYS[o.command]]: o, [KEYS[o.command] + 'At']: Date.now() });
        }
    };
    sock.onclose = () => {
        ws = null;
        // Schon einmal verbunden: Gerät startet neu oder WLAN hakt, also weiter versuchen.
        // Nie verbunden: meist fehlt die Anmeldung.
        if (everOpened) {
            set({ conn: 'lost' });
            setTimeout(connect, 3000);
        } else set({ conn: 'login' });
    };
}

// Fragt einen Befehl regelmäßig ab, solange die Seite offen und sichtbar ist.
function usePoll(command, ms) {
    const open = useStore().conn === 'open';
    useEffect(() => {
        if (!open) return;
        const tick = () => document.hidden || cmd(command);
        tick();
        const t = setInterval(tick, ms);
        return () => clearInterval(t);
    }, [open]);
}

// Anmeldung: /login prüft das Passwort und setzt das Cookie irtauth, das WebSocket, /history und /update
// mitbekommen. Das Gerät schickt nie WWW-Authenticate, darum zeigt kein Browser seinen eigenen Dialog.
const auth = (pw) => new Promise((res) => {
    const x = new XMLHttpRequest();
    x.open('GET', '/login');
    x.setRequestHeader('Authorization', 'Basic ' + btoa(unescape(encodeURIComponent('admin:' + pw))));
    x.onloadend = () => res(x.status);
    x.send();
});
const logout = () => {
    document.cookie = 'irtauth=; Max-Age=0; Path=/';
    location.reload();
};

const saved = () => set({ dirty: true });
const saveConfig = (config) => { send(config); set({ config }); saved(); };
const saveCustom = (custom) => { send(custom); set({ custom }); saved(); };

// ---------------------------------------------------------------------------
// Kleine Bausteine
// ---------------------------------------------------------------------------
const I = ({ d }) => <svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const ICON = {
    thermo: 'M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z',
    flame: 'M12 3c3 4 6 6 6 10a6 6 0 0 1-12 0c0-2 1-4 2-5 0 2 1 3 2 3 0-3 1-5 2-8z',
    pulse: 'M3 12h4l3-8 4 16 3-8h4',
    chart: 'M3 3v18h18M7 15l4-4 3 3 6-6',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    wrench: 'M14 6a4 4 0 0 0-5 5l-6 6 3 3 6-6a4 4 0 0 0 5-5l-2 2-3-1-1-3z',
    home: 'M12 3c3 4 6 6 6 10a6 6 0 0 1-12 0c0-2 1-4 2-5 0 2 1 3 2 3 0-3 1-5 2-8z',
    sys: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
    wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 20h.01',
    gen: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
    mqtt: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
    time: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
    irt: 'M14 6a4 4 0 0 0-5 5l-6 6 3 3 6-6a4 4 0 0 0 5-5l-2 2-3-1-1-3z',
    save: 'M12 3v12M7 10l5 5 5-5M4 19h16',
    up: 'M12 21V9M7 14l5-5 5 5M4 5h16',
    power: 'M12 3v8M6.3 7a8 8 0 1 0 11.4 0',
    reset: 'M4 4v6h6M4.5 15a8 8 0 1 0 1.7-8.3L4 10',
    theme: 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z',
    out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
    help: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7v.5M12 17h.01',
};

const Card = ({ title, icon, sub, children, class: c }) => (
    <section class={'card ' + (c || '')}>
        {title && <h2>{icon && <I d={ICON[icon]} />}{title}{sub && <small>{sub}</small>}</h2>}
        {children}
    </section>
);

const Row = ({ label, hint, children }) => (
    <label class="row">
        <span class="lbl">{label}{hint && <small>{hint}</small>}</span>
        <span class="ctl">{children}</span>
    </label>
);

const Wait = () => <p class="muted">Lade Daten vom Gerät …</p>;

// Formularzustand: eine Kopie des Abschnitts, die erst beim Speichern zurückgeht.
function useForm(initial) {
    const [v, setV] = useState(() => ({ ...initial }));
    const up = (k, x) => setV((o) => ({ ...o, [k]: x }));
    return {
        v,
        up,
        text: (k, p) => <input value={v[k] == null ? '' : v[k]} onInput={(e) => up(k, e.target.value)} {...p} />,
        num: (k, p) => <input type="number" inputMode="numeric" value={v[k] == null ? '' : v[k]} onInput={(e) => up(k, e.target.value === '' ? '' : +e.target.value)} {...p} />,
        bool: (k) => <input type="checkbox" class="sw" checked={!!v[k]} onChange={(e) => up(k, e.target.checked)} />,
        sel: (k, opts) => (
            <select value={v[k]} onChange={(e) => up(k, typeof opts[0][0] === 'number' ? +e.target.value : e.target.value)}>
                {opts.map(([val, l]) => <option value={val}>{l}</option>)}
            </select>
        ),
    };
}

function SaveBar({ onSave, label = 'Speichern' }) {
    const [ok, setOk] = useState(false);
    return (
        <div class="actions">
            {ok && <span class="ok">Gespeichert</span>}
            <button class="btn primary" onClick={() => onSave() !== false && (setOk(true), setTimeout(() => setOk(false), 3000))}>{label}</button>
        </div>
    );
}

// Seite für einen Abschnitt der Systemkonfiguration (config.network, config.general, ...).
function ConfigPage({ section, title, icon, intro, Body }) {
    const { config } = useStore();
    return (
        <Card title={title} icon={icon}>
            {intro && <p class="muted">{intro}</p>}
            {config ? <Body config={config} section={section} /> : <Wait />}
        </Card>
    );
}
const saveSection = (config, section, v) => saveConfig({ ...config, [section]: v });

// ---------------------------------------------------------------------------
// Seiten
// ---------------------------------------------------------------------------
const fmt = (v) => (typeof v === 'number' ? v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : v);

function Tile({ label, value, unit, color, guess, nobar }) {
    const text = typeof unit === 'object' || typeof value === 'string';
    const on = value === 'running' || value === 'on' || /Flamme|Start/.test(value);
    if (typeof unit !== 'object' && text) unit = {};
    return (
        <section class={'card tile c' + (text ? (on ? 1 : 0) : color || 0) + (guess ? ' guess' : '')}>
            <h2><I d={ICON[unit === '°C' ? 'thermo' : unit === '%' ? 'flame' : 'pulse']} /><span class="lbl">{label}</span>{guess && <small title="Entschlüsselung wahrscheinlich, aber nicht bestätigt">vermutet</small>}</h2>
            {text
                ? <span class="val"><span class={'badge' + (on ? ' on' : '')}>{unit[value] || value}</span></span>
                : <span class="val">{fmt(value)}<small>{unit}</small></span>}
            {unit === '%' && !nobar && <span class="bar"><i style={{ width: Math.min(100, Math.max(0, value)) + '%' }} /></span>}
        </section>
    );
}

// Linien für alle °C-Werte der ersten Gruppe, als schlichtes SVG.
const IRT_COLOR = { '°C': 2, min: 4, '': 3 };
const IN_PLANT = ['rcFlowSetTemp', 'burnPhase', 'displayFault']; // stehen im Anlagenschema oder als Warnung oben

// Heizungsknopf am Kessel, Stellung 1–10 aus iRT 0x90. Kalibriert: 112/114 ≈ knapp vor 5, 168 ≈ 7.
// Skala wie am Gerät: 1 bei etwa 7 Uhr, 10 bei etwa 5 Uhr, 5 und 6 oben.
// Vorlauftemperatur je Knopfstellung 1–10 laut GB122-Anleitung (Tab. 4); die Stellung folgt aus 0x81 per Interpolation.
const KNOB_TEMPS = [40, 45, 50, 56, 62, 68, 75, 80, 85, 90];
const knobPos = (t) => {
    if (typeof t !== 'number') return null;
    if (t <= KNOB_TEMPS[0]) return 1;
    const i = KNOB_TEMPS.findIndex((x) => x >= t);
    if (i < 0) return 10;
    return Math.round((i + (t - KNOB_TEMPS[i - 1]) / (KNOB_TEMPS[i] - KNOB_TEMPS[i - 1])) * 10) / 10;
};

const irtValue = (live, k) => ((live.irt || []).find((x) => x.k === k) || {}).v;

function KnobTile({ temp }) {
    const pos = knobPos(temp);
    const ang = (p) => -150 + ((p - 1) / 9) * 300;
    const at = (p, r) => { const a = (ang(p) * Math.PI) / 180; return [Math.sin(a) * r, -Math.cos(a) * r]; };
    return (
        <section class="card tile c3 knobtile">
            <h2><I d={ICON.pulse} />Heizungsknopf</h2>
            <div class="knobrow">
                <svg viewBox="-50 -46 100 96" role="img" aria-label={'Heizungsknopf auf ' + fmt(pos)}>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => { const [x1, y1] = at(p, 34), [x2, y2] = at(p, 41); return <line class="tick" x1={x1} y1={y1} x2={x2} y2={y2} />; })}
                    <text x={at(1, 47)[0]} y={at(1, 47)[1] + 4} text-anchor="middle">1</text>
                    <text x={at(10, 47)[0]} y={at(10, 47)[1] + 4} text-anchor="middle">10</text>
                    <circle class="kbody" r="27" />
                    {pos != null && <line class="kmark" y1="-9" y2="-23" transform={`rotate(${ang(pos)})`} />}
                </svg>
                <span class="val">{pos == null ? '–' : fmt(pos)}<small>von 10</small></span>
            </div>
        </section>
    );
}

function Chart({ irt }) {
    const [W, setW] = useState(600); // in echter Pixelbreite zeichnen, damit die Schrift nicht mitskaliert
    const measure = (el) => el && el.clientWidth && Math.abs(el.clientWidth - W) > 4 && setW(el.clientWidth);
    const last = deviceHist.length ? deviceHist[deviceHist.length - 1].t : 0;
    const pts = deviceHist.concat(history.filter((p) => p.t > last));
    const series = GROUPS[0][3].map(([k, l, , c]) => [k, l, c])
        .concat((irt || []).map((x) => ['irt_' + x.k, x.l, '5 dash']))
        .filter(([k]) => pts.some((p) => p[k] != null));
    if (pts.length < 2 || !series.length) return null;
    const vals = pts.flatMap((p) => series.map(([k]) => p[k]).filter((v) => v != null));
    const lo = Math.floor(Math.min(...vals) / 5) * 5, hi = Math.ceil((Math.max(...vals) + 0.1) / 5) * 5;
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    const H = 220, L = 34, B = 20;
    const x = (t) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - 4);
    const y = (v) => 6 + (1 - (v - lo) / (hi - lo)) * (H - B - 6);
    const time = (t) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    // fehlende Werte (z. B. Warmwasservorrang) unterbrechen die Linie
    const line = (k) => {
        let d = '', pen = 'M';
        pts.forEach((p) => {
            if (p[k] == null) return (pen = 'M');
            d += pen + x(p.t).toFixed(1) + ',' + y(p[k]).toFixed(1);
            pen = 'L';
        });
        return d;
    };
    return (
        <Card title="Verlauf" icon="chart" sub={deviceHist.length ? 'letzte 24 Stunden' : 'seit Aufruf der Seite'}>
            <div ref={measure} />
            <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Temperaturverlauf">
                {[lo, (lo + hi) / 2, hi].map((v) => (
                    <g><line x1={L} x2={W} y1={y(v)} y2={y(v)} /><text x={L - 6} y={y(v) + 4} text-anchor="end">{fmt(v)}</text></g>
                ))}
                <text x={L} y={H - 4}>{time(t0)}</text>
                {t1 - t0 > 3600e3 && <text x={(L + W) / 2} y={H - 4} text-anchor="middle">{time((t0 + t1) / 2)}</text>}
                <text x={W} y={H - 4} text-anchor="end">{time(t1)}</text>
                {series.map(([k, , c]) => (
                    <path class={'s' + c} d={line(k)} />
                ))}
            </svg>
            <div class="legend">{series.map(([, l, c]) => <span class={'c' + c}><i />{l}</span>)}</div>
        </Card>
    );
}

// ---------------------------------------------------------------------------
// Anlagenschema: Regler, Kessel, Heizkreis und Warmwasserspeicher mit den Live-Werten.
// Werte, die die Firmware nicht schickt, fehlen in der Zeichnung (z. B. Rücklauf beim GB122).
// ---------------------------------------------------------------------------
const deg = (v) => (typeof v === 'number' ? fmt(Math.round(v)) + '°' : '–');
// kalt (≤ 15 °C) blau über violett bis heiß (≥ 55 °C) rot
const heat = (v) => `hsl(${typeof v === 'number' ? Math.round(215 + 150 * Math.min(1, Math.max(0, (v - 15) / 40))) : 215} 80% 56%)`;
const FLAME = 'M0-34C10-18 22-10 22 6 22 22 12 32 0 32-12 32-22 22-22 6-22-6-12-12-8-22-6-12-2-8 2-6 4-16 2-26 0-34Z';

// Zeigerthermometer: Bogen von kalt (15 °C) bis heiß (70 °C), Zeiger = Ist, Strich am Rand = Soll
function Dial({ cx, cy, r, v, set }) {
    const ang = (t) => ((-120 + 240 * Math.min(1, Math.max(0, ((typeof t === 'number' ? t : 15) - 15) / 55))) * Math.PI) / 180;
    const a = ang(v), s = ang(set);
    const k = r * 0.75, sx = k * Math.sin(2.09), sy = k * Math.cos(2.09);
    return (
        <g class="dial">
            <circle cx={cx} cy={cy} r={r} />
            <path d={`M${cx - sx} ${cy - sy}A${k} ${k} 0 1 1 ${cx + sx} ${cy - sy}`} stroke="url(#dialarc)" />
            {typeof set === 'number' && <line class="set" x1={cx + r * 0.55 * Math.sin(s)} y1={cy - r * 0.55 * Math.cos(s)} x2={cx + r * 1.02 * Math.sin(s)} y2={cy - r * 1.02 * Math.cos(s)} />}
            <line x1={cx} y1={cy} x2={cx + r * 0.62 * Math.sin(a)} y2={cy - r * 0.62 * Math.cos(a)} />
        </g>
    );
}

function Pipe({ d, c, on }) {
    return (
        <g class={'pipe c' + c + (on ? ' on' : '')}>
            <path d={d} />
            {on && <path class="flow" d={d} />}
        </g>
    );
}

function Tag({ x, y, label, value, c }) {
    const w = 18 + (label.length + value.length + 1) * 7.6;
    return (
        <g class={'tag c' + c}>
            <rect x={x - w / 2} y={y - 13} width={w} height={26} rx={13} />
            <text x={x} y={y + 5} text-anchor="middle">{label} <tspan>{value}</tspan></text>
        </g>
    );
}

function Plant({ live }) {
    // Schmal (Handy): Regler und Außen als Kacheln, die Zeichnung zeigt nur Kessel bis Speicher, damit die Schrift lesbar bleibt.
    const [narrow, setNarrow] = useState(false);
    const measure = (el) => el && el.clientWidth && (el.clientWidth < 560) !== narrow && setNarrow(!narrow);
    const b = live.boiler, t = live.thermostat || {}, sm = live.sm || {};
    const irt = Object.fromEntries((live.irt || []).map((x) => [x.k, x.v]));
    const phase = irt.burnPhase || '';
    const ww = b.b1 === 'running' || /Warmwasser/.test(phase);
    const hc = !ww && (b.b2 === 'running' || /Heiz/.test(phase));
    // b3 ist die Leistungsanforderung des Reglers (iRT 0x07), nicht die Flamme
    const fire = phase ? /Flamme/.test(phase) : b.b3 > 0;
    const rc = irt.rcFlowSetTemp;
    // Der Kessel misst den Speicher nur an einer Stelle (oben). Unten schätzen wir: Beim Laden heizt die
    // Rohrschlange den ganzen Speicher, sonst sitzt unten nachströmendes Kaltwasser.
    // ponytail: grobe Schätzung, mit Fühler unten (Solarmodul sm2) wird der echte Wert genommen.
    const top = b.b5;
    const bottom = sm.ok && sm.sm2 != null ? sm.sm2 : typeof top === 'number' ? top - (ww ? 4 : 18) : top;
    const mid = typeof top === 'number' && typeof bottom === 'number' ? (top + bottom) / 2 : top;
    return (
        <section class="card plant" ref={measure}>
            {narrow && (
                <div class="tiles mini">
                    {t.ok ? <Tile label="Raum" value={t.tc} unit="°C" color={3} /> : rc != null && <Tile label="Vorlauf-Soll vom Regler" value={rc} unit="°C" color={5} />}
                    {b.b8 != null && <Tile label="Außen" value={b.b8} unit="°C" color={2} />}
                </div>
            )}
            <svg viewBox={narrow ? '190 6 410 339' : '0 0 600 350'} role="img" aria-label="Anlagenschema mit Live-Werten">
                <defs>
                    <linearGradient id="tank" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stop-color={heat(top)} />
                        <stop offset={ww ? '.75' : '.45'} stop-color={heat(mid)} />
                        <stop offset="1" stop-color={heat(bottom)} />
                    </linearGradient>
                    <linearGradient id="metal" x1="0" x2="1">
                        <stop offset="0" stop-color="var(--m0)" />
                        <stop offset=".3" stop-color="var(--m1)" />
                        <stop offset=".75" stop-color="var(--m2)" />
                        <stop offset="1" stop-color="var(--m3)" />
                    </linearGradient>
                    <linearGradient id="dialarc" x1="0" x2="1">
                        <stop offset="0" stop-color={heat(15)} />
                        <stop offset="1" stop-color={heat(60)} />
                    </linearGradient>
                    <clipPath id="kbody"><rect x="200" y="30" width="130" height="300" rx="12" /></clipPath>
                </defs>
                {/* Regler */}
                {!narrow && <>
                <line class="bus" x1="150" y1="70" x2="200" y2="70" />
                <rect class="box" x="20" y="24" width="130" height="96" rx="12" />
                <rect class="screen" x="32" y="36" width="106" height="50" rx="6" />
                {t.ok ? (
                    <>
                        <text class="big" x="85" y="70" text-anchor="middle">{deg(t.tc)}</text>
                        <text class="small" x="85" y="108" text-anchor="middle">Raum, Soll {deg(t.ts)}</text>
                    </>
                ) : (
                    <>
                        <text class="big" x="85" y="70" text-anchor="middle">{typeof rc === 'string' ? 'WW' : deg(rc)}</text>
                        <text class="small" x="85" y="108" text-anchor="middle">{typeof rc === 'string' ? 'Warmwasservorrang' : 'Vorlauf-Soll'}</text>
                    </>
                )}
                <text class="label" x="85" y="142" text-anchor="middle">Regler{t.tm ? ' ' + t.tm : ''}</text>
                {b.b8 != null && (
                    <g>
                        <g class="thermo">
                            <path d="M36 196V182a4 4 0 0 1 8 0V196a8 8 0 1 1-8 0Z" />
                            <line x1="40" y1="186" x2="40" y2="200" />
                            <circle cx="40" cy="202" r="4" />
                        </g>
                        <text class="label" x="58" y="190">Außen</text>
                        <text class="mid c2" x="58" y="212">{deg(b.b8)}</text>
                    </g>
                )}
                </>}
                {/* Leitungen */}
                <Pipe d="M330 90H410" c={1} on={hc || ww} />
                <Pipe d="M410 90H460" c={1} on={hc} />
                <Pipe d="M410 90V250H492" c={1} on={ww} />
                <Pipe d="M568 124H588V310H430" c={3} on={hc} />
                <Pipe d="M492 283H430V310" c={3} on={ww} />
                <Pipe d="M430 310H330" c={3} on={hc || ww} />
                {/* Kessel: Wandgerät mit Abgasrohr, Schauglas und Bedienleiste */}
                <rect class="dev" x="253" y="14" width="24" height="18" rx="3" />
                <rect class="dev" x="200" y="30" width="130" height="300" rx="12" />
                <text class="title" x="265" y="56" text-anchor="middle">Kessel</text>
                {b.b7 > 0 && <text class="small" x="265" y="76" text-anchor="middle">Soll {deg(b.b7)}</text>}
                <circle class="glass" cx="265" cy="150" r="44" />
                <circle class={'glass-in' + (fire ? ' on' : '')} cx="265" cy="150" r="36" />
                <g class={'flame' + (fire ? ' on' : '')} transform="translate(265 146) scale(.8)">
                    <path d={FLAME} />
                    <path class="core" d={FLAME} transform="translate(0 12) scale(.5)" />
                </g>
                <text class={"flamestate" + (fire ? " on" : "")} x="265" y="228" text-anchor="middle">{fire ? 'Flamme an' : 'Flamme aus'}</text>
                <g clip-path="url(#kbody)"><rect class="panel" x="200" y="262" width="130" height="68" /></g>
                <rect class="lcd" x="208" y="272" width="92" height="48" rx="5" />
                <text class={'lcd-big' + (fire ? ' on' : '')} x="254" y="298" text-anchor="middle">{deg(b.b4)}</text>
                <text class="phase" x="254" y="313" text-anchor="middle">{(phase || '–').replace(' (Flamme)', '')}</text>
                <circle class={'led' + (fire ? ' on' : '')} cx="314" cy="270" r="2.5" />
                <circle class="knob" cx="314" cy="286" r="7" />
                <circle class="knob" cx="314" cy="307" r="7" />
                {/* Pumpe und Umschaltventil */}
                <g class={'pump' + (hc || ww ? ' on' : '')}>
                    <circle cx="368" cy="90" r="13" />
                    <path d="M362 82L376 90 362 98Z" />
                </g>
                <g class="valve">
                    <path class={hc || ww ? 'on' : ''} d="M398 82L410 90 398 98Z" />
                    <path class={hc ? 'on' : ''} d="M422 82L410 90 422 98Z" />
                    <path class={ww ? 'on' : ''} d="M402 102L410 90 418 102Z" />
                </g>
                <Tag x={368} y={50} label="Vorlauf" value={deg(b.b4)} c={1} />
                {b.b6 != null && <Tag x={500} y={332} label="Rücklauf" value={deg(b.b6)} c={3} />}
                {/* Heizkreis */}
                <g class={'radiator' + (hc ? ' on' : '')}>
                    <rect x="460" y="66" width="108" height="68" rx="6" />
                    {[478, 496, 514, 532, 550].map((x) => <line x1={x} y1="74" x2={x} y2="126" />)}
                </g>
                <text class="label" x="514" y="56" text-anchor="middle">Heizkreis</text>
                {/* Warmwasserspeicher: Standgerät mit Zeigerthermometer und Sichtfenster */}
                <text class="label tanklabel" x="556" y="158" text-anchor="end">Warmwasser{ww ? ' · lädt' : b.b9 != null ? ' · Soll ' + deg(b.b9) : ''}</text>
                <rect class="foot" x="490" y="295" width="7" height="9" rx="2" />
                <rect class="foot" x="541" y="295" width="7" height="9" rx="2" />
                {/* Trinkwasser: warm oben raus zur Zapfstelle, kalt unten rein (springt über den Rücklauf) */}
                <path class="water" stroke={heat(top)} d="M560 200H574V152" />
                <g class="tap">
                    <rect x="567" y="143" width="14" height="9" rx="2.5" />
                    <path d="M568 147.5H561V155" />
                    <path d="M574 143V138M569 138H579" />
                </g>
                <path class="water" stroke={heat(12)} d="M574 348V316A6 6 0 0 0 574 304V286H560" />
                <path class="inflow" fill={heat(12)} d="M569 344L574 336 579 344Z" />
                {[[560, 196], [560, 282], [470, 246], [470, 279]].map(([x, y]) => <rect class="fitting" x={x} y={y} width="8" height="8" rx="1.5" />)}
                <path class="dev" d="M478 192Q478 168 519 168Q560 168 560 192V289Q560 296 553 296H485Q478 296 478 289Z" />
                <Dial cx={519} cy={194} r={15} v={top} set={b.b9} />
                <rect x="492" y="216" width="54" height="74" rx="7" fill="url(#tank)" class="window" />
                <rect x="495" y="219" width="6" height="68" rx="3" class="gloss" />
                <path class={'coil' + (ww ? ' on' : '')} d={'M492 250H498' + [0, 1, 2].map((i) => `C540 ${250 + i * 11} 540 ${261 + i * 11} 498 ${261 + i * 11}`).join('') + 'H492'} />
                {ww && [508, 519, 530].map((x, i) => <circle class="bubble" cx={x} cy="286" r={2 + (i % 2)} style={{ animationDelay: i * 0.6 + 's' }} />)}
                <text class="tankv" x="519" y="238" text-anchor="middle">{deg(b.b5)}</text>
            </svg>
        </section>
    );
}

function Dashboard() {
    usePoll('custom_status', 2000);
    const { live, conn } = useStore();
    useEffect(() => {
        if (conn !== 'open') return;
        const tick = () => document.hidden || loadHistory();
        tick();
        const t = setInterval(tick, 120e3);
        return () => clearInterval(t);
    }, [conn]);
    if (!live) return <Card title="Dashboard"><Wait /></Card>;
    return (
        <>
            {irtValue(live, 'displayFault') === 'ja' && <div class="banner err">Störung am Kessel: {irtValue(live, 'displayText')}</div>}
            {live.boiler && live.boiler.ok && <Plant live={live} />}
            {live.irt && live.irt.length > 0 && (
                <div class="tiles mini">
                    {live.boiler && live.boiler.b3 != null && <Tile label={"Leistungs\u00adanforderung Regler"} value={live.boiler.b3} unit="%" color={1} nobar />}
                    {live.irt.filter((x) => !IN_PLANT.includes(x.k)).map((x) => x.k === 'heatKnobRaw' ? <KnobTile temp={irtValue(live, 'heatMaxTemp')} /> : x.k === 'burnMinTotal' ? <Tile label={x.l} value={Math.floor(x.v / 60)} unit="h" color={4} /> : <Tile label={x.l} value={x.v} unit={x.u} color={IRT_COLOR[x.u] || 3} guess={!x.s} />)}
                </div>
            )}
            {GROUPS.slice(2).map(([key, title, model, values]) => {
                const g = live[key];
                if (!g || !g.ok) return null;
                return (
                    <>
                        <h3 class="sect">{title}{g[model] && <small>{g[model]}</small>}</h3>
                        <div class="tiles">{values.filter(([k]) => g[k] != null).map(([k, l, u, c]) => <Tile label={l} value={g[k]} unit={u} color={c} />)}</div>
                    </>
                );
            })}
            <Chart irt={live.irt} />
        </>
    );
}

// Typen, die die Firmware von Victor-Mo schon länger auswertet (Kommentare der Handler in irt.cpp)
const OLD_TYPES = { '00': 'Warmwasser-Soll vom RC35 (°C)', '05': 'Warmwasser an/aus', '07': 'Brennerleistung-Soll', '82': 'Brennerstatus', '8A': 'Außenfühler', '90': 'Betrieb/Wartung', '93': 'Kesselpumpe', A3: 'Displaycode', A4: 'Vorlauf', A6: 'Rücklauf (00 = kein Fühler)', A8: 'Warmwasser', AC: 'Warmwasser-Soll', F0011C: 'Brennerstarts gesamt, mittleres Byte (unteres ist AB)', F0011D: 'Brennerstarts gesamt, oberes Byte', F0011E: 'Brennerlaufzeit gesamt, mittleres Byte (×255 min, unteres ist AA)', F0011F: 'Brennerlaufzeit gesamt, oberes Byte', F00561: 'Max. Kesseltemperatur, wie 81 (°C)' };
const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0');

function Raw() {
    usePoll('custom_status', 2000);
    const { live } = useStore();
    if (!live) return <Card title="Rohwerte"><Wait /></Card>;
    if (live.raw == null) return <Card title="Rohwerte" icon="pulse"><p class="muted">Diese Firmware schickt keine Rohwerte.</p></Card>;
    const known = {};
    (live.irt || []).forEach((x) => (known[hex(x.t)] = x));
    const now = Date.now();
    const rows = Object.keys(rawSeen).sort();
    return (
        <Card title="Rohwerte" icon="pulse" sub="alle gesehenen Telegrammtypen, live">
            <p class="muted">Letztes Datenbyte je Typ, wie <code>log j</code> im Telnet. Set-Telegramme (bis 7F) zeigen Byte 1, Get-Telegramme (ab 80) die Antwort des Kessels, F0-Abfragen mit Unteradresse. Geänderte Werte leuchten 10 Sekunden.</p>
            {rows.length ? (
                <div class="scroll">
                    <table class="raw">
                        <thead><tr><th>Typ</th><th>Wert</th><th>dez</th><th>vorher</th><th>geändert</th><th>Bedeutung</th></tr></thead>
                        <tbody>
                            {rows.map((t) => {
                                const r = rawSeen[t], k = known[t];
                                return (
                                    <tr class={r.at && now - r.at < 10000 ? 'hot' : ''}>
                                        <td class="mono">{t}</td>
                                        <td class="mono">{r.v}</td>
                                        <td>{parseInt(r.v, 16)}</td>
                                        <td class="mono muted">{r.prev || ''}</td>
                                        <td class="muted">{r.at ? new Date(r.at).toLocaleTimeString('de-DE') : ''}</td>
                                        <td>{k ? `${k.l}: ${fmt(k.v)} ${typeof k.v === 'number' ? k.u : ''}${k.s ? '' : ' (vermutet)'}` : <span class="muted">{OLD_TYPES[t] || 'unbekannt'}</span>}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ) : <p class="muted">Noch keine Telegramme empfangen.</p>}
        </Card>
    );
}

function Meter({ label, free, total, unit }) {
    const pct = total ? (free * 100) / total : 0;
    return (
        <div class="meter">
            <div><span>{label}</span><span>{fmt(free)} {unit} frei von {fmt(total)} {unit}</span></div>
            <span class={'bar' + (pct < 25 ? ' low' : pct < 50 ? ' mid' : '')}><i style={{ width: pct + '%' }} /></span>
        </div>
    );
}

const uptime = (s) => {
    const m = /(\d+) days? (\d+) hours? (\d+) minutes? (\d+) seconds?/.exec(s || '');
    return m ? `${m[1]} T ${m[2]} h ${m[3]} min ${m[4]} s` : s;
};

function System() {
    usePoll('status', 5000);
    const { status: s } = useStore();
    if (!s) return <Card title="System"><Wait /></Card>;
    return (
        <>
            <Card title="System" icon="sys">
                <dl>
                    <dt>Laufzeit</dt><dd>{uptime(s.uptime)}</dd>
                    <dt>Systemlast</dt><dd>{s.systemload} %</dd>
                </dl>
                <Meter label="Arbeitsspeicher" free={s.heap} total={s.initheap} unit="Bytes" />
                <Meter label="Flash für Updates" free={s.availsize} total={s.availsize + s.sketchsize} unit="KB" />
                <Meter label="Dateisystem" free={s.availspiffs} total={s.spiffssize} unit="KB" />
            </Card>
            <Card title="Netzwerk" icon="wifi">
                <dl>
                    <dt>WLAN</dt><dd>{s.ssid}</dd>
                    <dt>Signal</dt><dd>{s.signalstr} %</dd>
                    <dt>IP-Adresse</dt><dd>{s.ip}</dd>
                    <dt>MAC-Adresse</dt><dd>{s.mac}</dd>
                    <dt>MQTT</dt><dd><span class={'chip ' + (s.mqttconnected ? 'good' : 'bad')}>{s.mqttconnected ? 'verbunden' : 'nicht verbunden'}</span></dd>
                    <dt>MQTT-Heartbeat</dt><dd>{s.mqttheartbeat ? 'an' : 'aus'}</dd>
                </dl>
            </Card>
        </>
    );
}

function WifiBody({ config, section }) {
    const f = useForm(config[section]);
    const { ssids } = useStore();
    const ap = f.v.wmode === 1;
    return (
        <>
            <Row label="Modus" hint="Access Point: eigenes WLAN des Geräts. Client: ins Heim-WLAN einbuchen.">
                {f.sel('wmode', [[0, 'Client (Heim-WLAN)'], [1, 'Access Point']])}
            </Row>
            {!ap && (
                <>
                    <Row label="WLAN-Name (SSID)" hint="Nur 2,4 GHz.">
                        <span class="join">
                            {f.text('ssid', { list: 'ssids', autocomplete: 'off' })}
                            <button type="button" class="btn" onClick={() => (set({ ssids: null }), cmd('scan'))}>Suchen</button>
                        </span>
                        <datalist id="ssids">
                            {ssids && ssids.list.map((n) => <option value={n.ssid}>{`Signal ${Math.min(Math.max(2 * (+n.rssi + 100), 0), 100)} % · BSSID ${n.bssid}`}</option>)}
                        </datalist>
                    </Row>
                    <Row label="WLAN-Passwort">{f.text('password', { type: 'password', autocomplete: 'off' })}</Row>
                    <h3>Feste IP-Adresse</h3>
                    <p class="muted">Leer lassen für DHCP.</p>
                    <Row label="IP-Adresse">{f.text('staticip')}</Row>
                    <Row label="Gateway">{f.text('gatewayip')}</Row>
                    <Row label="Netzmaske">{f.text('nmask', { placeholder: '255.255.255.0' })}</Row>
                    <Row label="DNS-Server">{f.text('dnsip')}</Row>
                </>
            )}
            <SaveBar onSave={() => saveSection(config, section, f.v)} />
        </>
    );
}

function GeneralBody({ config, section }) {
    const f = useForm(config[section]);
    return (
        <>
            <Row label="Admin-Passwort" hint="Für die Weboberfläche, Benutzer ist admin.">{f.text('password', { type: 'password', required: true })}</Row>
            <Row label="Hostname" hint="Name im Netzwerk, für MQTT und als Name des Access Points.">{f.text('hostname')}</Row>
            <Row label="Serieller Port" hint="An: Telnet-Ausgabe auch über USB. Muss für den Busempfang aus sein.">{f.bool('serial')}</Row>
            <Row label="Ereignisprotokoll" hint="Ereignisse an einen Syslog-Server senden.">{f.bool('log_events')}</Row>
            <Row label="Syslog-Server" hint="IP-Adresse, UDP-Port 514.">{f.text('log_ip')}</Row>
            <SaveBar onSave={() => {
                if (!f.v.password) return alert('Das Admin-Passwort darf nicht leer sein.'), false;
                saveSection(config, section, f.v);
            }} />
        </>
    );
}

function MqttBody({ config, section }) {
    const f = useForm(config[section]);
    return (
        <>
            <Row label="MQTT">{f.bool('enabled')}</Row>
            <Row label="Server-IP">{f.text('ip')}</Row>
            <Row label="Port" hint="Standard 1883.">{f.num('port')}</Row>
            <Row label="QoS">{f.sel('qos', [[0, '0'], [1, '1'], [2, '2']])}</Row>
            <Row label="Keep-Alive" hint="Sekunden, Standard 60.">{f.num('keepalive')}</Row>
            <Row label="Retain">{f.bool('retain')}</Row>
            <Row label="Benutzer" hint="Darf leer sein.">{f.text('user')}</Row>
            <Row label="Passwort" hint="Darf leer sein.">{f.text('password', { type: 'password' })}</Row>
            <Row label="Basis-Topic" hint="Topics: <Basis>/<Hostname>/…">{f.text('base')}</Row>
            <Row label="Heartbeat" hint="Regelmäßig den Systemstatus veröffentlichen.">{f.bool('heartbeat')}</Row>
            <SaveBar onSave={() => saveSection(config, section, f.v)} />
        </>
    );
}

const ZONES = ['Australien Ost (Sydney, Melbourne)', 'Moskau (MSK, ohne Sommerzeit)', 'Mitteleuropa (Berlin, Paris, Amsterdam)', 'Großbritannien (London, Belfast)', 'UTC', 'US Ost (New York, Detroit)', 'US Zentral (Chicago, Houston)', 'US Mountain (Denver, Salt Lake City)', 'Arizona (ohne Sommerzeit)', 'US Pazifik (Las Vegas, Los Angeles)', 'Türkei'].map((l, i) => [i, l]);

function NtpBody({ config, section }) {
    const f = useForm(config[section]);
    const { time } = useStore();
    const [, tick] = useState(0);
    useEffect(() => {
        cmd('gettime');
        const t = setInterval(() => tick((n) => n + 1), 1000);
        return () => clearInterval(t);
    }, []);
    const now = time && new Date((time.epoch * 1000) + Date.now() - time.at);
    return (
        <>
            <Row label="Gerätezeit" hint="Ohne NTP zählt das Gerät ab 1970.">
                <span class="join">
                    <span class="mono">{now ? now.toISOString().replace('T', ' ').slice(0, 19) : '…'}</span>
                    {config.ntp.enabled && <button type="button" class="btn" onClick={() => (cmd('forcentp'), setTimeout(() => cmd('gettime'), 2000))}>Jetzt abgleichen</button>}
                </span>
            </Row>
            <Row label="NTP" hint="Braucht Internetzugang.">{f.bool('enabled')}</Row>
            <Row label="NTP-Server">{f.text('server', { placeholder: 'pool.ntp.org' })}</Row>
            <Row label="Abgleich alle" hint="Minuten.">{f.num('interval')}</Row>
            <Row label="Zeitzone">{f.sel('timezone', ZONES)}</Row>
            <SaveBar onSave={() => saveSection(config, section, f.v)} />
        </>
    );
}

const GPIO = [0, 2, 4, 5, 12, 14, 16].map((g) => [g, 'GPIO ' + g + (g === 2 ? ' (LED auf dem Board)' : '')]);
// tx_mode 5 und 6 senden aktiv auf den Bus und können den Kessel stören. Nur 4 (passiv) für diese Anlage.
const TX_SAFE = [[1, '1 – EMS generisch'], [2, '2 – EMS+'], [3, '3 – Junkers Heatronic HT3'], [4, '4 – iRT passiv (empfohlen)']];
const TX_ACTIVE = [[5, '5 – iRT aktiv mit Polling ⚠'], [6, '6 – iRT aktiv ohne Polling ⚠']];

function Custom() {
    const { custom } = useStore();
    return (
        <Card title="iRT und Hardware" icon="irt">
            <p class="muted">Mit ⟳ markierte Einstellungen wirken erst nach einem Neustart.</p>
            {custom ? <CustomBody custom={custom} /> : <Wait />}
        </Card>
    );
}

function CustomBody({ custom }) {
    const f = useForm(custom.settings);
    const active = f.v.tx_mode === 5 || f.v.tx_mode === 6;
    const [unlock, setUnlock] = useState(active);
    return (
        <>
            <Row label="Tx-Modus ⟳" hint="Wie das Gerät mit dem Bus spricht. Für diese Anlage nur 4 (iRT passiv).">
                {f.sel('tx_mode', unlock ? TX_SAFE.concat(TX_ACTIVE) : TX_SAFE)}
            </Row>
            {f.v.tx_mode !== 4 && !active && <p class="warn">Für den GB122 mit iRT-Bus ist Modus 4 (iRT passiv) richtig.</p>}
            <label class="danger">
                <input type="checkbox" checked={unlock} onChange={(e) => { setUnlock(e.target.checked); if (!e.target.checked && active) f.up('tx_mode', 4); }} />
                <span><b>Aktive Modi 5 und 6 freischalten.</b> Darin sendet das Gerät auf den Bus. Das kann den Kessel stören.
                    Auf dieser Platine ist der Sendepin D8 nicht verbunden. Nur für Experimente, nicht im Betrieb.</span>
            </label>
            <Row label="Nur zuhören" hint="Schaltet das Senden ab (Fehlersuche).">{f.bool('listen_mode')}</Row>
            <Row label="Status-LED ⟳">{f.bool('led')}</Row>
            <Row label="LED-Pin ⟳">{f.sel('led_gpio', GPIO)}</Row>
            <Row label="Dallas-Pin ⟳" hint="Pin für DS18B20-Temperaturfühler.">{f.sel('dallas_gpio', GPIO.filter(([g]) => g !== 2))}</Row>
            <Row label="Dallas parasitär ⟳" hint="Fühler über die Datenleitung versorgt.">{f.bool('dallas_parasite')}</Row>
            <Row label="Duschzeit messen" hint="Meldet die Duschdauer per MQTT.">{f.bool('shower_timer')}</Row>
            <Row label="Duschalarm" hint="Nach 7 Minuten drei kalte Wasserstöße. Braucht Senden.">{f.bool('shower_alert')}</Row>
            <Row label="MQTT-Intervall" hint="Sekunden, mindestens 1.">{f.num('publish_time', { min: 1 })}</Row>
            <SaveBar onSave={() => {
                if (active && !confirm(`Tx-Modus ${f.v.tx_mode} sendet aktiv auf den Bus und kann den Kessel stören. Wirklich speichern?`)) return false;
                saveCustom({ ...custom, settings: f.v });
            }} />
        </>
    );
}

const download = (obj, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
    a.download = name;
    a.click();
};

function restore(e, command, save, what) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    file.text().then((t) => {
        let j;
        try { j = JSON.parse(t); } catch (err) { j = null; }
        if (!j || j.command !== command) return alert('Das ist keine gültige Sicherung der ' + what + '.');
        if (command === 'custom_configfile' && (j.settings.tx_mode === 5 || j.settings.tx_mode === 6) &&
            !confirm(`Die Sicherung setzt Tx-Modus ${j.settings.tx_mode}, der aktiv auf den Bus sendet. Trotzdem einspielen?`)) return;
        if (confirm(what + ' aus „' + file.name + '“ einspielen?')) save(j);
    });
}

function Backup() {
    const { config, custom } = useStore();
    return (
        <Card title="Sicherung" icon="save">
            <p class="muted">Die Systemeinstellungen (WLAN, MQTT, Zeit, Passwort) und die iRT-Einstellungen als JSON-Datei sichern oder einspielen. Die Systemdatei enthält Passwörter im Klartext.</p>
            <div class="grid2">
                <div>
                    <h3>Systemeinstellungen</h3>
                    <div class="actions start">
                        <button class="btn" disabled={!config} onClick={() => download(config, 'system_config.json')}>Herunterladen</button>
                        <label class="btn">Einspielen<input type="file" accept=".json" hidden onChange={(e) => restore(e, 'configfile', saveConfig, 'Systemeinstellungen')} /></label>
                    </div>
                </div>
                <div>
                    <h3>iRT-Einstellungen</h3>
                    <div class="actions start">
                        <button class="btn" disabled={!custom} onClick={() => download(custom, 'custom_config.json')}>Herunterladen</button>
                        <label class="btn">Einspielen<input type="file" accept=".json" hidden onChange={(e) => restore(e, 'custom_configfile', saveCustom, 'iRT-Einstellungen')} /></label>
                    </div>
                </div>
            </div>
        </Card>
    );
}

function Update() {
    const { live } = useStore();
    const [file, setFile] = useState(null);
    const [pct, setPct] = useState(null);
    const [msg, setMsg] = useState('');
    const [rel, setRel] = useState(null);
    const upload = () => {
        if (!confirm(`Firmware „${file.name}“ aufspielen? Das Gerät startet danach neu.`)) return;
        const fd = new FormData();
        fd.append('bin', file);
        const x = new XMLHttpRequest();
        x.open('POST', '/update');
        x.upload.onprogress = (e) => setPct(Math.round((e.loaded * 100) / e.total));
        x.onloadend = () => {
            const ok = x.status === 200 && x.responseText === 'OK';
            setMsg(ok ? 'Update erfolgreich. Das Gerät startet neu und verbindet sich gleich wieder.' : 'Update fehlgeschlagen (' + (x.responseText || x.status) + ').');
            if (ok) set({ busy: 'Firmware aktualisiert, Gerät startet neu …' });
            setPct(null);
        };
        x.send(fd);
    };
    const check = (dev) => {
        setRel({ loading: true });
        fetch(dev ? live.updateurl_dev : live.updateurl).then((r) => r.json())
            .then((r) => setRel(r.tag_name ? r : { error: 'Kein Release gefunden.' }))
            .catch(() => setRel({ error: 'Keine Verbindung zu GitHub. Im Access-Point-Modus gibt es kein Internet.' }));
    };
    return (
        <>
            <Card title="Firmware-Update" icon="up">
                <p class="muted">Vorher eine <a href="#/backup">Sicherung</a> machen. Die Datei ist <code>firmware.bin</code> aus <code>.pio/build/d1_mini/</code>.</p>
                <div class="actions start">
                    <label class="btn">{file ? file.name : 'Datei wählen …'}<input type="file" accept=".bin" hidden onChange={(e) => (setFile(e.target.files[0]), setMsg(''))} /></label>
                    <button class="btn primary" disabled={!file || pct != null} onClick={upload}>Hochladen</button>
                </div>
                {pct != null && <div class="meter"><div><span>Übertragung</span><span>{pct} %</span></div><span class="bar"><i style={{ width: pct + '%' }} /></span></div>}
                {msg && <p class={msg.startsWith('Update erfolg') ? 'ok' : 'warn'}>{msg}</p>}
            </Card>
            {live && live.updateurl && (
                <Card title="Neueste Version" icon="help">
                    <p class="muted">Installiert: {live.version}. Fragt GitHub nach dem neuesten Release, braucht Internet.</p>
                    <div class="actions start">
                        <button class="btn" onClick={() => check(false)}>Stabile Version prüfen</button>
                        {live.updateurl_dev && <button class="btn" onClick={() => check(true)}>Entwicklungs-Build prüfen</button>}
                    </div>
                    {rel && rel.loading && <p class="muted">Frage GitHub …</p>}
                    {rel && rel.error && <p class="warn">{rel.error}</p>}
                    {rel && rel.tag_name && (
                        <>
                            <p><b>{rel.name || rel.tag_name}</b> vom {new Date(rel.published_at).toLocaleDateString('de-DE')}</p>
                            <pre>{rel.body}</pre>
                            {rel.assets && rel.assets[0] && <a class="btn" href={rel.assets[0].browser_download_url}>Herunterladen</a>}
                        </>
                    )}
                </Card>
            )}
        </>
    );
}

function Restart() {
    return (
        <Card title="Neustart" icon="power">
            <p>Das Gerät startet neu und ist nach etwa 10 Sekunden wieder erreichbar. Die Seite verbindet sich danach von selbst.</p>
            <div class="actions start">
                <button class="btn primary" onClick={() => (cmd('restart'), set({ busy: 'Gerät startet neu …', dirty: false }))}>Jetzt neu starten</button>
            </div>
        </Card>
    );
}

function Reset() {
    const { config } = useStore();
    const [name, setName] = useState('');
    const host = config && config.general.hostname;
    return (
        <Card title="Werkseinstellungen" icon="reset" class="dangerzone">
            <p><b>Löscht alle Einstellungen und Protokolle.</b> Das lässt sich nicht rückgängig machen. Vorher eine <a href="#/backup">Sicherung</a> machen.</p>
            <p>Danach öffnet das Gerät wieder seinen eigenen Access Point, die Einrichtung beginnt von vorn.</p>
            <Row label={`Zur Bestätigung den Hostnamen „${host || '…'}“ eingeben`}>
                <input value={name} onInput={(e) => setName(e.target.value)} autocomplete="off" />
            </Row>
            <div class="actions">
                <button class="btn bad" disabled={!host || name !== host} onClick={() => (cmd('destroy'), set({ busy: 'Einstellungen werden gelöscht. Das Gerät startet danach im Access-Point-Modus.' }))}>
                    Alles löschen
                </button>
            </div>
        </Card>
    );
}

const page = (title, icon, section, Body, intro) => () => <ConfigPage title={title} icon={icon} section={section} Body={Body} intro={intro} />;
// Reiter oben, darunter die Unterseiten: [Pfad, Name, Symbol, Seite]
const TABS = [
    ['Dashboard', 'home', [['/', 'Dashboard', 'home', Dashboard]]],
    ['System', 'sys', [['/system', 'Status', 'sys', System], ['/rohwerte', 'Rohwerte', 'pulse', Raw]]],
    ['Einstellungen', 'gen', [
        ['/wlan', 'WLAN', 'wifi', page('WLAN', 'wifi', 'network', WifiBody, 'Nach dem Speichern und einem Neustart bucht sich das Gerät mit diesen Daten ein.')],
        ['/allgemein', 'Allgemein', 'gen', page('Allgemein', 'gen', 'general', GeneralBody)],
        ['/mqtt', 'MQTT', 'mqtt', page('MQTT', 'mqtt', 'mqtt', MqttBody, 'Verbindung zu einem MQTT-Broker.')],
        ['/zeit', 'Zeit', 'time', page('Zeit', 'time', 'ntp', NtpBody, 'Mit NTP stellt das Gerät seine Uhr über das Internet und rechnet in die Zeitzone um.')],
        ['/irt', 'iRT und Hardware', 'irt', Custom],
    ]],
    ['Wartung', 'wrench', [
        ['/backup', 'Sicherung', 'save', Backup],
        ['/update', 'Firmware-Update', 'up', Update],
        ['/neustart', 'Neustart', 'power', Restart],
        ['/reset', 'Werkseinstellungen', 'reset', Reset],
    ]],
];

// ---------------------------------------------------------------------------
// Rahmen: Anmeldung, Navigation, Hell/Dunkel
// ---------------------------------------------------------------------------
function Login() {
    const [pw, setPw] = useState('');
    const [err, setErr] = useState('');
    const [busy, setBusy] = useState(false);
    const submit = (e) => {
        e.preventDefault();
        setBusy(true);
        auth(pw).then((s) => {
            setBusy(false);
            if (s === 200) { set({ conn: 'connecting' }); connect(); } else setErr(s === 401 ? 'Falsches Passwort.' : 'Gerät nicht erreichbar.');
        });
    };
    return (
        <form class="card login" onSubmit={submit}>
            <h1>🔥 IRT-ESP</h1>
            <p class="muted">Anmelden als <b>admin</b></p>
            <input type="password" placeholder="Passwort" value={pw} onInput={(e) => setPw(e.target.value)} autofocus autocomplete="current-password" />
            {err && <p class="warn">{err}</p>}
            <button class="btn primary" disabled={busy}>Anmelden</button>
        </form>
    );
}

// Ohne gespeicherte Wahl folgt das Design dem System, der Knopf wechselt hell/dunkel.
const getTheme = () => { try { return localStorage.theme || ''; } catch (e) { return ''; } };
const isDark = (t) => t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
const applyTheme = (t) => {
    if (t) document.documentElement.dataset.theme = t;
    try { if (t) localStorage.theme = t; } catch (e) { /* privates Fenster */ }
};

function App() {
    const s = useStore();
    const [hash, setHash] = useState(location.hash.slice(1) || '/');
    const [theme, setTheme] = useState(getTheme);
    useEffect(() => {
        const f = () => setHash(location.hash.slice(1) || '/');
        addEventListener('hashchange', f);
        return () => removeEventListener('hashchange', f);
    }, []);
    useEffect(() => applyTheme(theme), [theme]);
    useEffect(() => { const on = document.querySelector('.sub .on'); on && on.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [hash]);

    if (s.conn === 'login') return <main class="center"><Login /></main>;
    const tab = TABS.find((t) => t[2].some((p) => p[0] === hash)) || TABS[0];
    const cur = tab[2].find((p) => p[0] === hash) || tab[2][0];
    const Page = cur[3];
    const live = s.live || {};
    const bus = live.emsbus;
    const help = live.appurl && s.config && s.config.network.wmode === 0;
    const fresh = s.conn === 'open' && Date.now() - (s.liveAt || 0) < 10000;
    document.title = live.customname || 'IRT-ESP';
    const host = s.config && s.config.general.hostname;

    return (
        <div class="app">
            <header>
                <div class="tools">
                    {help && <a class="ib" href={live.appurl + '/wiki'} target="_blank" rel="noopener" title="Hilfe"><I d={ICON.help} /></a>}
                    <button class="ib" title="Hell/Dunkel" onClick={() => setTheme(isDark(theme) ? 'light' : 'dark')}><I d={ICON[isDark(theme) ? 'theme' : 'sun']} /></button>
                    <button class="ib" title="Abmelden" onClick={logout}><I d={ICON.out} /></button>
                </div>
                <h1><a href="#/">{live.customname || 'IRT-ESP'}</a></h1>
                <p class={bus ? (bus.ok ? 'ok' : 'err') : ''}>{bus ? bus.msg : 'Kessel live über den iRT-Bus'}</p>
                <nav class="tabs">
                    {TABS.map(([l, i, pages]) => (
                        <a href={'#' + pages[0][0]} class={tab[0] === l ? 'on' : ''} title={l}><I d={ICON[i]} /><span>{l}</span></a>
                    ))}
                </nav>
                {tab[2].length > 1 && (
                    <nav class="sub">
                        {tab[2].map(([p, l]) => <a href={'#' + p} class={p === cur[0] ? 'on' : ''}>{l}</a>)}
                    </nav>
                )}
            </header>
            <main>
                {s.busy && <div class="banner info">{s.busy} Falls sich die Seite nicht wieder verbindet: {host ? <a href={`http://${host}.local`}>{host}.local</a> : 'Gerät neu aufrufen'}.</div>}
                {!s.busy && s.conn === 'lost' && <div class="banner err">Verbindung zum Gerät unterbrochen, verbinde neu … <button class="lnk" onClick={logout}>Neu anmelden</button></div>}
                {s.dirty && !s.busy && <div class="banner warn">Einstellungen gespeichert. Damit alle wirken, das Gerät neu starten. <a href="#/neustart">Zum Neustart</a></div>}
                <Page />
            </main>
            <footer>
                <span class="pill"><span class={'dot' + (fresh ? ' live' : '')} />
                    {fresh ? 'Live · Letzte Aktualisierung: ' + new Date(s.liveAt).toLocaleTimeString('de-DE') : s.conn === 'open' ? 'Verbunden' : 'Keine Verbindung'}
                </span>
                {live.version && <small>Version {live.version} · <a href={live.appurl} target="_blank" rel="noopener">{(live.appurl || '').replace('https://', '')}</a></small>}
            </footer>
        </div>
    );
}

applyTheme(getTheme());
connect();
render(<App />, document.getElementById('app'));
