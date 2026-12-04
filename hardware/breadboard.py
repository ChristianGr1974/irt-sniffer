"""Erzeugt breadboard.svg (Halb-Breadboard, 30 Spalten). Layout = Tabellen PARTS/ICS/WIRES/EXTERN unten."""

P = 22  # Lochabstand px
X0, Y0 = 70, 70
ROWS = {"T+": 0, "T-": 1, "a": 3, "b": 4, "c": 5, "d": 6, "e": 7,
        "f": 9.5, "g": 10.5, "h": 11.5, "i": 12.5, "j": 13.5, "B-": 15.5, "B+": 16.5}


def hole(h):
    """'e14' -> (x, y); Schiene: 'T-14', 'B+28'."""
    for r in ("T+", "T-", "B+", "B-"):
        if h.startswith(r):
            return X0 + (int(h[2:]) - 1) * P, Y0 + ROWS[r] * P
    return X0 + (int(h[1:]) - 1) * P, Y0 + ROWS[h[0]] * P


# (Typ, Name, Wert, von, nach, Netz von, Netz nach) – bei Dioden/Elko ist "von" Anode bzw. Plus.
# P, A, UREF sind Zwischenknoten; alle Schienen sind die isolierte Busseite (5V_ISO/GND_ISO).
PARTS = [
    ("diode", "D1", "BAT85", "b4", "b10", "BusA", "P"),
    ("diode", "D3", "BAT85", "d7", "d10", "BusB", "P"),
    ("diode", "D2", "BAT85", "T-4", "a4", "GND_ISO", "BusA"),
    ("diode", "D4", "BAT85", "T-7", "a7", "GND_ISO", "BusB"),
    ("res", "R1", "10k", "c10", "c17", "P", "A"),
    ("res", "R2", "360", "d14", "d17", "UREF", "A"),
    ("diode4148", "D5", "1N4148", "a14", "T-14", "UREF", "GND_ISO"),
    ("res", "R4", "10k", "h14", "h21", "UREF", "IN-"),
    ("res", "R3", "47k", "j14", "j20", "UREF", "IN+"),
    ("cap", "C2", "1n", "g17", "g21", "A", "IN-"),
    ("elko", "C1", "10µ", "i17", "i20", "A", "IN+"),
    ("res", "R5", "1M5", "i21", "i23", "IN-", "5V_ISO"),
    ("cap", "C3", "100n", "B-24", "B+24", "GND_ISO", "5V_ISO"),
    ("res", "R7", "680", "g23", "g24", "5V_ISO", "LED_A"),
    ("res", "R6", "1k", "b24", "b26", "3V3", "RX"),
    ("cap", "C4", "100n", "c24", "c25", "3V3", "GND"),
    ("elko", "C5", "10µ", "c28", "c27", "5V", "GND"),
    ("elko", "C6", "10µ", "c30", "c29", "5V_ISO", "GND_ISO"),
    ("res", "R8", "330", "b29", "b30", "GND_ISO", "5V_ISO"),
]

# (Name, erste Spalte, letzte Spalte, Kerbe rechts?, {Loch: Netz}) – DIP über dem Mittelkanal
ICS = [
    ("LM393", 20, 23, True, {"e20": "GND_ISO", "e21": "GND_ISO", "e22": "GND_ISO",
                             "f20": "IN+", "f21": "IN-", "f22": "CMP_OUT", "f23": "5V_ISO"}),
    ("H11L1", 24, 26, False, {"f24": "LED_A", "f25": "CMP_OUT", "e24": "3V3", "e25": "GND", "e26": "RX"}),
]
# B0505S (SIP-4, Pin 1–4 in d27–d30)
DCDC = {"d27": "GND", "d28": "5V", "d29": "GND_ISO", "d30": "5V_ISO"}

# (Farbe, von, nach, Beschriftung)
RED, BLK, YEL, GRN, BLU, ORG, PUR = "#d22", "#222", "#e8b400", "#1a9a3a", "#2a6fdb", "#f07a00", "#7a3fbf"
WIRES = [
    (BLK, "a20", "T-20", ""), (BLK, "a21", "T-21", ""), (BLK, "a22", "T-22", ""),
    (YEL, "e14", "f14", "UREF"), (GRN, "e17", "f17", "A"),
    (RED, "j23", "B+23", ""),
    (BLU, "h22", "h25", ""),
    (BLK, "a25", "a27", ""),
    (BLK, "a29", "T-29", ""), (RED, "a30", "T+30", ""),
    (BLK, "T-1", "B-1", ""), (RED, "T+2", "B+2", ""),
]
# Anschlüsse nach außen: (Beschriftung, Farbe, Loch, Netz)
WEMOS = [("5V", RED, "a28", "5V"), ("GND", BLK, "b27", "GND"), ("3V3", ORG, "a24", "3V3"), ("D7", PUR, "d26", "RX")]
BUS = [("A", "#8a2be2", "e4", "BusA"), ("B", "#a0522d", "e7", "BusB")]


def res(x1, y1, x2, y2, name, val, color="#e9d3a0"):
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    vert = x1 == x2
    w, h = (10, 26) if vert else (26, 10)
    if abs(x2 - x1) < 2 * P and not vert:
        w = 14
    lx, ly = (mx + 9, my + 3) if vert else (mx, my - 8)
    anchor = "start" if vert else "middle"
    return (f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" class="lead"/>'
            f'<rect x="{mx - w / 2}" y="{my - h / 2}" width="{w}" height="{h}" rx="4" fill="{color}" stroke="#7a6a40"/>'
            f'<text x="{lx}" y="{ly}" text-anchor="{anchor}" class="lbl">{name} {val}</text>')


def diode(x1, y1, x2, y2, name, val, body, stripe):
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    vert = x1 == x2
    sgn = 1 if (y2 > y1 if vert else x2 > x1) else -1  # Richtung Kathode
    if vert:
        w, h = 9, 22
        sx, sy, sw, sh = mx - w / 2, my + sgn * 7 - 2, w, 4
        lx, ly, anchor = mx + 8, my + 3, "start"
    else:
        w, h = 22, 9
        sx, sy, sw, sh = mx + sgn * 7 - 2, my - h / 2, 4, h
        lx, ly, anchor = mx, my - 8, "middle"
    return (f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" class="lead"/>'
            f'<rect x="{mx - w / 2}" y="{my - h / 2}" width="{w}" height="{h}" rx="2" fill="{body}"/>'
            f'<rect x="{sx}" y="{sy}" width="{sw}" height="{sh}" fill="{stripe}"/>'
            f'<text x="{lx}" y="{ly}" text-anchor="{anchor}" class="lbl">{name} {val}</text>')


def cap(x1, y1, x2, y2, name, val, elko):
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    r = 7 if abs(x2 - x1) + abs(y2 - y1) <= P else 9
    body = (f'<rect x="{mx - r}" y="{my - r}" width="{2 * r}" height="{2 * r}" rx="{r}" fill="#2a4fa0" stroke="#123"/>'
            f'<text x="{mx - 4}" y="{my + 4}" class="plus">+</text>' if elko else
            f'<ellipse cx="{mx}" cy="{my}" rx="{r - 1}" ry="{r - 3}" fill="#e6a23c" stroke="#8a5a10"/>')
    plus = f'<text x="{x1 - 3}" y="{y1 - 5}" class="plus2">+</text>' if elko else ""
    vert = x1 == x2
    lx, ly, anchor = (mx + 10, my + 3, "start") if vert else (mx, my - r - 3, "middle")
    return (f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" class="lead"/>{body}{plus}'
            f'<text x="{lx}" y="{ly}" text-anchor="{anchor}" class="lbl">{name} {val}</text>')


def wire(color, x1, y1, x2, y2, bend=0):
    cx, cy = (x1 + x2) / 2 + bend, (y1 + y2) / 2 - abs(bend)
    return (f'<path d="M{x1},{y1} Q{cx},{cy} {x2},{y2}" stroke="{color}" stroke-width="4" '
            f'fill="none" stroke-linecap="round"/>'
            f'<circle cx="{x1}" cy="{y1}" r="3" fill="{color}"/><circle cx="{x2}" cy="{y2}" r="3" fill="{color}"/>')


def dip(name, c1, c2, notch_right):
    n = c2 - c1 + 1
    x1, x2 = X0 + (c1 - 1) * P - 7, X0 + (c2 - 1) * P + 7
    y1, y2 = Y0 + ROWS["e"] * P - 6, Y0 + ROWS["f"] * P + 6
    out = [f'<rect x="{x1}" y="{y1}" width="{x2 - x1}" height="{y2 - y1}" rx="3" fill="#2b2b2b"/>']
    if notch_right:
        out.append(f'<path d="M{x2},{(y1 + y2) / 2 - 7} a7,7 0 0,0 0,14" fill="#f4f1ea"/>')
        out.append(f'<circle cx="{x2 - 9}" cy="{y1 + 8}" r="3" fill="#ddd"/>')
        pins = {f"e{c2 - k + 1}": k for k in range(1, n + 1)} | {f"f{c1 + k - 1}": n + k for k in range(1, n + 1)}
    else:
        out.append(f'<path d="M{x1},{(y1 + y2) / 2 - 7} a7,7 0 0,1 0,14" fill="#f4f1ea"/>')
        out.append(f'<circle cx="{x1 + 9}" cy="{y2 - 8}" r="3" fill="#ddd"/>')
        pins = {f"f{c1 + k - 1}": k for k in range(1, n + 1)} | {f"e{c1 + k - 1}": 2 * n + 1 - k for k in range(1, n + 1)}
    out.append(f'<text x="{(x1 + x2) / 2}" y="{(y1 + y2) / 2 + 4}" text-anchor="middle" fill="#fff" font-size="{11 if n > 3 else 9}" font-weight="bold">{name}</text>')
    for h, k in pins.items():
        hx, hy = hole(h)
        out.append(f'<text x="{hx}" y="{hy + (-9 if h[0] == "e" else 15)}" text-anchor="middle" font-size="8" fill="#c00">{k}</text>')
    return "".join(out)


def main():
    W, H = X0 + 30 * P + 250, Y0 + 21 * P
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Helvetica,Arial,sans-serif">',
           '<style>.lead{stroke:#888;stroke-width:2}.lbl{font-size:9px;fill:#111;font-weight:bold;'
           'paint-order:stroke;stroke:#fff;stroke-width:3px}.plus{font-size:11px;fill:#fff;font-weight:bold}'
           '.plus2{font-size:11px;fill:#d22;font-weight:bold}.small{font-size:9px;fill:#555}</style>',
           f'<rect width="{W}" height="{H}" fill="#fff"/>',
           f'<text x="{X0 - 30}" y="24" font-size="15" font-weight="bold">iRT-Sniffer – Breadboard (nur Empfang, galvanisch getrennt)</text>']
    # Board
    bx, by = X0 - 22, Y0 - 18
    out.append(f'<rect x="{bx}" y="{by}" width="{30 * P + 22}" height="{17.5 * P + 14}" rx="8" fill="#f4f1ea" stroke="#bbb"/>')
    out.append(f'<rect x="{bx}" y="{Y0 + 8 * P}" width="{30 * P + 22}" height="{0.8 * P}" fill="#e2ddd2"/>')
    # Wemos-Seite hervorheben (Spalten 24–28 oben, ohne Schienen)
    wx0 = X0 + 22.5 * P
    out.append(f'<rect x="{wx0}" y="{Y0 + 2.4 * P}" width="{5 * P}" height="{5.3 * P}" rx="6" fill="#dbe8fb" stroke="#2a6fdb" stroke-dasharray="4 3"/>')
    out.append(f'<text x="{wx0 + 2.5 * P}" y="{Y0 + 2.2 * P}" text-anchor="middle" font-size="9" fill="#2a6fdb" font-weight="bold">Wemos-Seite</text>')
    for r, col in (("T+", RED), ("T-", BLU), ("B-", BLU), ("B+", RED)):
        y = Y0 + ROWS[r] * P
        sym = "+" if "+" in r else "–"
        out.append(f'<line x1="{X0 - 8}" y1="{y + 8}" x2="{X0 + 29 * P + 8}" y2="{y + 8}" stroke="{col}" stroke-width="1.5" opacity=".5"/>')
        out.append(f'<text x="{X0 - 18}" y="{y + 4}" font-size="12" fill="{col}" font-weight="bold">{sym}</text>')
        out.append(f'<text x="{X0 + 29 * P + 14}" y="{y + 4}" class="small">{"5V_ISO" if sym == "+" else "GND_ISO"}</text>')
    for r in "abcdefghij":
        out.append(f'<text x="{X0 - 16}" y="{Y0 + ROWS[r] * P + 3}" class="small">{r}</text>')
    for c in range(1, 31):
        x = X0 + (c - 1) * P
        if c in (1, 5, 10, 15, 20, 25, 30):
            out.append(f'<text x="{x}" y="{Y0 - 24}" text-anchor="middle" class="small">{c}</text>')
            out.append(f'<text x="{x}" y="{Y0 + 17.5 * P + 10}" text-anchor="middle" class="small">{c}</text>')
        for r, ry in ROWS.items():
            out.append(f'<rect x="{x - 3}" y="{Y0 + ry * P - 3}" width="6" height="6" fill="#555" rx="1"/>')

    for name, c1, c2, notch_right, _ in ICS:
        out.append(dip(name, c1, c2, notch_right))
    # DC/DC-Modul (stehend, SIP-4)
    (xa, ya), (xb, _) = hole("d27"), hole("d30")
    out.append(f'<rect x="{xa - 9}" y="{ya - 7}" width="{xb - xa + 18}" height="14" rx="2" fill="#333"/>')
    out.append(f'<text x="{(xa + xb) / 2}" y="{ya + 3}" text-anchor="middle" fill="#fff" font-size="8" font-weight="bold">B0505S</text>')
    for k, h in enumerate(DCDC, 1):
        hx, hy = hole(h)
        out.append(f'<text x="{hx}" y="{hy + 16}" text-anchor="middle" font-size="8" fill="#c00">{k}</text>')

    for color, a, b, lbl in WIRES:
        (xa, ya), (xb, yb) = hole(a), hole(b)
        out.append(wire(color, xa, ya, xb, yb, bend=0 if xa == xb else 8))
        if lbl:
            out.append(f'<text x="{xa + 6}" y="{(ya + yb) / 2 + 3}" class="lbl">{lbl}</text>')

    for kind, name, val, a, b, *_ in PARTS:
        (xa, ya), (xb, yb) = hole(a), hole(b)
        out.append(f'<circle cx="{xa}" cy="{ya}" r="3.5" fill="#666"/><circle cx="{xb}" cy="{yb}" r="3.5" fill="#666"/>')
        if kind == "res":
            out.append(res(xa, ya, xb, yb, name, val))
        elif kind == "diode":
            out.append(diode(xa, ya, xb, yb, name, val, "#222", "#ccc"))
        elif kind == "diode4148":
            out.append(diode(xa, ya, xb, yb, name, val, "#e98a3a", "#111"))
        else:
            out.append(cap(xa, ya, xb, yb, name, val, kind == "elko"))

    # Busklemme links
    tx, ty = 14, Y0 + ROWS["c"] * P
    out.append(f'<rect x="{tx - 10}" y="{ty - 34}" width="22" height="60" rx="3" fill="#2f8a3a"/>')
    out.append(f'<text x="{tx}" y="{ty - 40}" text-anchor="middle" font-size="9" font-weight="bold">Bus</text>')
    for i, (lbl, col, h, _) in enumerate(BUS):
        y = ty - 18 + i * 28
        out.append(f'<circle cx="{tx}" cy="{y}" r="6" fill="#ccc" stroke="#555"/>')
        out.append(f'<text x="{tx - 26}" y="{y + 4}" font-size="10" font-weight="bold">{lbl}</text>')
        hx, hy = hole(h)
        out.append(f'<path stroke-linejoin="round" d="M{tx + 6},{y} L{tx + 30},{y} L{tx + 30},{Y0 + 8.4 * P + i * 6} '
                   f'L{hx},{Y0 + 8.4 * P + i * 6} L{hx},{hy}" stroke="{col}" stroke-width="4" fill="none" stroke-linecap="round"/>')
        out.append(f'<circle cx="{hx}" cy="{hy}" r="3" fill="{col}"/>')
    out.append(f'<text x="{tx - 10}" y="{ty + 40}" font-size="8" fill="#555">zum RC35/</text>')
    out.append(f'<text x="{tx - 10}" y="{ty + 50}" font-size="8" fill="#555">Therme</text>')

    # Wemos D1 mini rechts oben
    wx, wy = X0 + 30 * P + 90, Y0 - 10
    out.append(f'<rect x="{wx}" y="{wy}" width="110" height="200" rx="6" fill="#1f5fa8"/>')
    out.append(f'<text x="{wx + 55}" y="{wy + 22}" text-anchor="middle" fill="#fff" font-size="11" font-weight="bold">Wemos D1 mini</text>')
    out.append(f'<text x="{wx + 55}" y="{wy + 178}" text-anchor="middle" fill="#fdd" font-size="9">D8 (TX) frei lassen!</text>')
    out.append(f'<text x="{wx + 55}" y="{wy + 190}" text-anchor="middle" fill="#cde" font-size="9">USB-Netzteil</text>')
    for i, (lbl, col, h, _) in enumerate(WEMOS):
        py = wy + 50 + i * 30
        out.append(f'<circle cx="{wx + 8}" cy="{py}" r="4" fill="#ffd34d"/>')
        out.append(f'<text x="{wx + 18}" y="{py + 4}" fill="#fff" font-size="11" font-weight="bold">{lbl}</text>')
        hx, hy = hole(h)
        out.append(f'<path d="M{wx + 8},{py} C{wx - 80},{py} {hx},{Y0 - 30} {hx},{hy}" stroke="{col}" '
                   f'stroke-width="4" fill="none" stroke-linecap="round" opacity=".9"/>')
        out.append(f'<circle cx="{hx}" cy="{hy}" r="3" fill="{col}"/>')

    out.append(f'<text x="{X0 - 30}" y="{H - 24}" class="small">LM393: Kerbe nach RECHTS (Pin 1 oben rechts). '
               'H11L1: Kerbe nach LINKS (Pin 1 unten links). B0505S: beschriftete Seite nach vorn, Pin 1 = d27.</text>')
    out.append(f'<text x="{X0 - 30}" y="{H - 10}" class="small">Alle Schienen = isolierte Busseite. Wemos-GND nie mit einer Schiene verbinden. '
               'Dioden: Ring = Kathode. Elkos: + markiert.</text>')
    out.append("</svg>")
    with open(__file__.replace("breadboard.py", "breadboard.svg"), "w") as f:
        f.write("\n".join(out))


def node(h):
    """Leitende Gruppe eines Lochs: Schiene oder halbe Spalte."""
    for r in ("T+", "T-", "B+", "B-"):
        if h.startswith(r):
            return r
    return f"{'top' if h[0] in 'abcde' else 'bot'}{h[1:]}"


def check():
    """Baut die Netze nur aus Steckbrett und Drähten und prüft: jedes Netz genau ein Knoten, keine Kurzschlüsse."""
    parent = {}

    def find(n):
        parent.setdefault(n, n)
        while parent[n] != n:
            n = parent[n]
        return n

    for _, a, b, _ in WIRES:
        parent[find(node(a))] = find(node(b))
    pins = [(a, na) for *_, a, b, na, nb in PARTS] + [(b, nb) for *_, a, b, na, nb in PARTS]
    pins += [(h, n) for *_, nets in ICS for h, n in nets.items()] + list(DCDC.items())
    pins += [(h, n) for _, _, h, n in WEMOS + BUS]
    roots = {}
    for h, net in pins:
        roots.setdefault(net, set()).add(find(node(h)))
    split = {n: r for n, r in roots.items() if len(r) > 1}
    assert not split, f"Netz zerfällt: {split}"
    owner = {}
    for net, (r,) in roots.items():
        assert r not in owner, f"Kurzschluss: {net} = {owner.get(r)}"
        owner[r] = net


if __name__ == "__main__":
    check()
    main()
