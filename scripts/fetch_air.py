#!/usr/bin/env python3
"""Atemwetter: holt Luftgüte- und Wetterprognosen für eine feste Ortsliste
von GeoSphere Austria (Data Hub, Lizenz CC BY 4.0, kommerzielle Nutzung erlaubt)
und schreibt air.json.
  Luftgüte: chem-v2-1h-3km (PM2.5, PM10, NO2, O3); Orte außerhalb (z. B. Norddeutschland) aus chem-v2-1h-9km (Europa)
  Wetter:   nwp-v2-1h-1km (nur bis ca. 51,5° N; weiter nördlich bleibt der Luftaustausch leer) (Wind 10 m, rel. Feuchte, Temperatur 2 m); nwp-v1-1h-2500m wurde im Nov. 2026 eingestellt
Der Luftqualitätsindex wird nach den 2024 überarbeiteten EEA-Bändern selbst berechnet. Gleiche Rechnung wie src/air.js
(App und Edge Function „daily-air“); tests/air.test.mjs vergleicht beide mit denselben Rohdaten.
Grundregel: Fehlt ein Wert, bleibt er leer (null). Eine Lücke darf nie als „0“ oder „gut“ erscheinen.
Pollen kommen danach aus scripts/fetch_pollen.py. Antwortet das Luftmodell von GeoSphere gar nicht, stehen hier nur die Orte mit leeren Tagen:
Dann holt fetch_pollen.py auch die Luftwerte bei Copernicus. Zum Üben: AW_ERSATZ=1 tut so, als wäre das Luftmodell ausgefallen.
Orte: aus der Datenbank (Tabelle places), wenn SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY gesetzt sind,
sonst aus der eingebauten Liste PLACES unten.
Aufruf: python3 scripts/fetch_air.py [ausgabe.json]"""
import json, os, subprocess, sys, datetime, time, math, urllib.request
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Vienna")
BASE = "https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/"
PLACES = [
  ("dornbirn","Dornbirn","Vorarlberg",47.4125,9.7417,437), ("bregenz","Bregenz","Vorarlberg",47.5031,9.7471,398),
  ("feldkirch","Feldkirch","Vorarlberg",47.2371,9.5980,458), ("bludenz","Bludenz","Vorarlberg",47.1547,9.8222,588),
  ("lustenau","Lustenau","Vorarlberg",47.4269,9.6586,404), ("hohenems","Hohenems","Vorarlberg",47.3633,9.6889,432),
  ("goetzis","Götzis","Vorarlberg",47.3333,9.6333,448), ("rankweil","Rankweil","Vorarlberg",47.2711,9.6431,468),
  ("hard","Hard","Vorarlberg",47.4890,9.6900,400), ("wolfurt","Wolfurt","Vorarlberg",47.4667,9.7500,435),
  ("egg","Egg (Bregenzerwald)","Vorarlberg",47.4333,9.9000,565), ("schruns","Schruns","Vorarlberg",47.0800,9.9167,690),
  ("lech","Lech","Vorarlberg",47.2081,10.1419,1444),
  ("wien","Wien","Österreich",48.2082,16.3738,190), ("graz","Graz","Österreich",47.0707,15.4395,353),
  ("linz","Linz","Österreich",48.3069,14.2858,266), ("salzburg","Salzburg","Österreich",47.8095,13.0550,424),
  ("innsbruck","Innsbruck","Österreich",47.2692,11.4041,574), ("klagenfurt","Klagenfurt","Österreich",46.6247,14.3053,446),
  ("stpoelten","St. Pölten","Österreich",48.2047,15.6256,267), ("eisenstadt","Eisenstadt","Österreich",47.8457,16.5233,182),
  ("villach","Villach","Österreich",46.6111,13.8558,501), ("wels","Wels","Österreich",48.1575,14.0289,317),
  ("wrneustadt","Wiener Neustadt","Österreich",47.8111,16.2464,265), ("leoben","Leoben","Österreich",47.3817,15.0972,541),
  ("kufstein","Kufstein","Österreich",47.5833,12.1667,499), ("landeck","Landeck","Österreich",47.1397,10.5658,816),
  ("lienz","Lienz","Österreich",46.8297,12.7697,673),
  ("vaduz","Vaduz","Liechtenstein",47.1410,9.5215,455),
  ("stgallen","St. Gallen","Schweiz",47.4245,9.3767,669), ("altstaetten","Altstätten","Schweiz",47.3769,9.5475,455),
  ("buchs","Buchs SG","Schweiz",47.1667,9.4667,450), ("chur","Chur","Schweiz",46.8508,9.5320,593),
  ("zuerich","Zürich","Schweiz",47.3769,8.5417,408),
  ("lindau","Lindau","Deutschland",47.5460,9.6840,400), ("friedrichshafen","Friedrichshafen","Deutschland",47.6542,9.4790,400),
  ("kempten","Kempten","Deutschland",47.7267,10.3139,674), ("muenchen","München","Deutschland",48.1351,11.5820,519),
]
def places_from_db():
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not (url and key):
        return None
    req = urllib.request.Request(url.rstrip("/") + "/rest/v1/places?select=id,name,region,lat,lon,elev&active=eq.true&order=sort",
                                 headers={"apikey": key, **({"Authorization": "Bearer " + key} if key.startswith("eyJ") else {})})
    rows = json.load(urllib.request.urlopen(req, timeout=60))
    return [(r["id"], r["name"], r["region"], r["lat"], r["lon"], r["elev"]) for r in rows]

# EEA-Bänder (Revision 2024, Stundenwerte) – Obergrenzen je Kategorie in µg/m³
BANDS = {"pm25":[5,15,50,90,140,800], "pm10":[15,45,120,195,270,1200], "no2":[10,25,60,100,150,1000], "o3":[60,100,120,160,180,800]}

def rnd(x, digits=0):
    """Kaufmännisch runden, genau wie Math.round in src/air.js (Python rundet 0,5 sonst zur geraden Zahl)."""
    f = 10 ** digits
    n = math.floor(x * f + 0.5) / f
    return n if digits else int(n)

def avg(xs):
    """Mittelwert, einfach der Reihe nach summiert wie in src/air.js (statistics und sum() gleichen Rundungsfehler aus)."""
    s = 0.0
    for x in xs: s += x
    return s / len(xs)

def sub_index(k, c):
    """Konzentration -> Indexwert 0..120 (je Kategorie 20 Punkte, linear)."""
    if c is None: return None
    lo = 0
    for i, hi in enumerate(BANDS[k]):
        if c <= hi or i == len(BANDS[k]) - 1:
            return rnd(i * 20 + 20 * min(1, (c - lo) / (hi - lo)))
        lo = hi

class OutOfBounds(Exception):
    pass

WAITS = [5, 15, 30, 60, 120, 0]   # kurze Störungen bei GeoSphere (z. B. HTTP 503) abwarten, insgesamt rund 4 Minuten
WX_WAITS, WX_BUDGET = [5, 0], 480   # Wetter: höchstens zwei Versuche je Abfrage und 8 Minuten für alle zusammen

def get(url, waits=None):
    last, waits = None, waits or WAITS
    for attempt, wait in enumerate(waits):
        try:
            r = subprocess.run(["curl", "-sS", "-m", "90", "-w", "\n%{http_code}", url], capture_output=True, text=True, check=True).stdout
            body, code = r.rsplit("\n", 1)
            time.sleep(0.4)  # GeoSphere: max. 5 Anfragen/s
            if code == "200":
                return json.loads(body)
            if code in ("400", "422") and "outside" in body:
                raise OutOfBounds(body[:200])
            last = "HTTP %s %s" % (code, body[:200])
        except OutOfBounds:
            raise
        except Exception as e:
            last = e
        if wait:
            print("Versuch %d fehlgeschlagen (%s), neuer Versuch in %d s" % (attempt + 1, str(last)[:80], wait), flush=True)
            time.sleep(wait)
    raise SystemExit("Abruf fehlgeschlagen: %s" % last)

def features(dataset, params, pts, start, waits=None):
    """Liefert je Ort (feature, timestamps) oder None, wenn der Ort außerhalb des Modellgebiets liegt.
    Liegt ein Ort eines Pakets außerhalb, werden die Orte einzeln abgefragt."""
    def one(batch):
        ll = "&".join("lat_lon=%s,%s" % (p[3], p[4]) for p in batch)
        url = BASE + "%s?parameters=%s&%s&output_format=geojson" % (dataset, params, ll)
        try:
            j = get(url + "&start=" + start, waits)
        except SystemExit as e:
            if waits or "HTTP 4" not in str(e): raise   # antwortet der Dienst gar nicht, hilft auch die andere Frage nicht
            j = get(url)   # Lauf beginnt erst nach Mitternacht: ohne Startzeit
        return [(f, j["timestamps"]) for f in j["features"]]
    try:
        return one(pts)
    except OutOfBounds:
        out = []
        for p in pts:
            try: out += one([p])
            except OutOfBounds: out.append(None)
        return out

def local(ts):
    return datetime.datetime.fromisoformat(ts).astimezone(TZ)

def exchange(wind, gust, rh, rain):
    """Luftaustausch wie exchange() in src/air.js, hier immer ohne den Temperaturunterschied zwischen Hang und Tal."""
    if wind >= 3 or (gust or 0) >= 8: return "keine"
    n = 2 if wind < 1.5 and rh >= 88 else 1 if wind < 2.5 else 0
    if n and ((gust or 0) >= 5 or (rain or 0) >= 0.1): n -= 1
    return ("keine", "leicht", "stark")[n]

def build(place, chem, nwp, ctimes, wtimes):
    pid, name, region, lat, lon, elev = place
    P = chem["properties"]["parameters"]; W = nwp["properties"]["parameters"] if nwp else {}
    W = {"u10m": W.get("10u") or W.get("u10m"), "v10m": W.get("10v") or W.get("v10m"),
         "rh2m": W.get("2r") or W.get("rh2m"), "t2m": W.get("2t") or W.get("t2m"),
         "gust": W.get("10fg") or {"data": []}, "rain": W.get("tp") or {"data": []}}
    def nth(k, i): xs = W[k]["data"]; return xs[i] if i < len(xs) else None
    hours = {}
    for i, ts in enumerate(ctimes):
        t = local(ts); hours.setdefault(t.date().isoformat(), {})[t.hour] = {
            "pm25": P["pm25surf"]["data"][i], "pm10": P["pm10surf"]["data"][i], "no2": P["no2surf"]["data"][i], "o3": P["o3surf"]["data"][i]}
    met = {}
    for i, ts in enumerate(wtimes if nwp else []):
        t = local(ts); u, v = W["u10m"]["data"][i], W["v10m"]["data"][i]
        met.setdefault(t.date().isoformat(), {})[t.hour] = {"wind": None if u is None or v is None else math.hypot(u, v),
                                                              "rh": W["rh2m"]["data"][i], "t2m": W["t2m"]["data"][i],
                                                              "gust": nth("gust", i), "rain": nth("rain", i)}
    days = []
    for d in sorted(hours)[:3]:
        hh = hours[d]
        def known(k): return [h[k] for h in hh.values() if h[k] is not None]
        def mean(k): xs = known(k); return rnd(avg(xs), 1) if xs else None
        aqi_h = []
        for hr in range(24):
            h = hh.get(hr)
            aqi_h.append(max((x for x in (sub_index(k, h[k]) for k in BANDS) if x is not None), default=None) if h else None)
        valid = [x for x in aqi_h if x is not None]
        # Luftaustausch am Morgen: mindestens 4 der 5 Stunden von 6 bis 10 Uhr, sonst keine Angabe.
        # (Der Lauf am Mittag kennt den Morgen nicht mehr; push_supabase.py lässt den Wert vom Morgen dann stehen.)
        m = met.get(d, {}); morning = [m[h] for h in range(6, 11) if h in m and m[h]["wind"] is not None and m[h]["rh"] is not None]
        inv = None
        if len(morning) >= 4:
            wind = avg([x["wind"] for x in morning]); rh = avg([x["rh"] for x in morning])
            t7 = (m.get(7) or morning[0])["t2m"]
            gusts = [x["gust"] for x in morning if x["gust"] is not None]; rain = [x["rain"] for x in morning if x["rain"] is not None]
            gust = max(gusts) if gusts else None
            inv = {"level": exchange(wind, gust, rh, avg(rain) if rain else None), "wind": rnd(wind, 1), "gust": rnd(gust, 1) if gust is not None else None, "rh": rnd(rh), "t2m": t7}
        o3 = known("o3")
        days.append({"date": d, "aqi_max": max(valid) if valid else None,
                     "pm25": mean("pm25"), "pm10": mean("pm10"), "no2": mean("no2"), "o3_max": rnd(max(o3), 1) if o3 else None,
                     "pollen": None, "inversion": inv, "aqi_hourly": aqi_h})
    return {"id": pid, "name": name, "region": region, "lat": lat, "lon": lon, "elev": elev, "days": days}

def weather(pts, start, until):
    """Wetter für ein Paket Orte, nur für den Luftaustausch. Antwortet der Dienst nicht, bleibt diese eine Angabe leer:
    Luftwerte und Pollen dürfen daran nicht scheitern (Anlass: Störung am 28.12.2026)."""
    inside = [p for p in pts if 43.0 <= p[3] <= 51.49 and 5.04 <= p[4] <= 22.56]   # Gebiet des Wettermodells, wie in der Edge Function „daily-air“
    if not inside or time.monotonic() > until: return [None] * len(pts)
    try:
        got = dict(zip([p[0] for p in inside], features("nwp-v2-1h-1km", "2t,2r,10u,10v,10fg,tp", inside, start, WX_WAITS)))
        return [got.get(p[0]) for p in pts]
    except SystemExit as e:
        print("Wetter fehlt für %d Orte: %s" % (len(inside), str(e)[:120]), flush=True)
        return [None] * len(pts)

def air_of(batch, start):
    """Luftwerte für ein Paket Orte: (Reihen, Orte außerhalb des 3-km-Gebiets)."""
    chem = features("chem-v2-1h-3km", "pm25surf,pm10surf,no2surf,o3surf", batch, start)
    missing = [p for p, c in zip(batch, chem) if c is None]
    if missing:   # außerhalb des 3-km-Gebiets: europaweites 9-km-Modell
        wide = iter(features("chem-v2-1h-9km", "pm25surf,pm10surf,no2surf,o3surf", missing, start))
        chem = [c if c is not None else next(wide) for c in chem]
    return chem, missing

def main(path):
    places = places_from_db() or PLACES
    today = datetime.datetime.now(TZ).date()
    start = datetime.datetime.combine(today, datetime.time(0), TZ).astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M")
    out = []
    fine, coarse, no_wx, air, down = 0, 0, 0, [], os.environ.get("AW_ERSATZ") == "1"
    for s in range(0, len(places), 20):
        batch = places[s:s+20]
        chem, missing = None, []
        if not down:
            try: chem, missing = air_of(batch, start)
            except SystemExit as e:
                down = True; print("Luftmodell von GeoSphere antwortet nicht: %s" % str(e)[:120], flush=True)
        air.append((batch, chem, missing))
    until = time.monotonic() + WX_BUDGET   # zuerst alle Luftwerte, dann das Wetter
    blank = [{"date": (today + datetime.timedelta(days=i)).isoformat()} for i in range(3)]
    for batch, chem, missing in air:
        if chem is None:   # leere Tage: Pollen und Ersatz trägt fetch_pollen.py ein
            out += [dict(zip(("id", "name", "region", "lat", "lon", "elev"), p), days=[dict(d) for d in blank]) for p in batch]; continue
        nwp = weather(batch, start, until)
        for p, c, w in zip(batch, chem, nwp):
            if c is None:
                print("übersprungen (keine Luftdaten):", p[1]); continue
            fine += 1 if p not in missing else 0; coarse += 1 if p in missing else 0; no_wx += 1 if w is None else 0
            out.append(build(p, c[0], w and w[0], c[1], w[1] if w else []))
    print("Luftgüte 3 km: %d, 9 km: %d, ohne Wetterdaten: %d, ohne Luftwerte: %d" % (fine, coarse, no_wx, len(out) - fine - coarse))
    data = {"updated": datetime.datetime.now(TZ).isoformat(timespec="minutes"),
            "source": "GeoSphere Austria (CC BY 4.0)", "default": "dornbirn", "places": out}
    json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("ok", path, len(out), "Orte;", [(p["name"], p["days"][0].get("aqi_max"), p["days"][0].get("inversion")) for p in out[:3]])

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "air.json")
