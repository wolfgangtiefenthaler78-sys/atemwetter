#!/usr/bin/env python3
"""Atemwetter: Pollenprognose vom Copernicus-Atmosphärendienst (CAMS European air quality forecasts,
Ensemble, Lizenz: Copernicus-Lizenz, kommerzielle Nutzung mit Quellenangabe erlaubt).
Braucht ~/.cdsapirc mit url und key des ADS-Kontos sowie die Pakete aus scripts/requirements.txt.
Aufruf: python3 scripts/fetch_pollen.py air.json
Ergänzt in air.json
 - je Ort und Tag die Felder pollen (Tageshöchstwerte) und pollen_hourly
 - pollen_ahead: den vierten Tag. Am nächsten Morgen ist er der dritte. Die Edge Function „daily-air“ setzt ihn dann ein,
   sonst stünde dort bis zum nächsten Pollenlauf (gegen Mittag) nur ein Strich.
 - Ersatz: Hat fetch_air.py keine Luftwerte bekommen, kommen auch sie von Copernicus (Kennzeichen „backup“). push_supabase.py schreibt sie nur dorthin,
   wo noch nichts steht. Verglichen am 29.12.2026 an 73 Orten: Index im Schnitt 5 Punkte neben GeoSphere, 58-mal gleiche Stufe, sonst eine daneben."""
import datetime, glob, json, os, sys, tempfile, zipfile
from zoneinfo import ZoneInfo
import fetch_air

TZ = ZoneInfo("Europe/Vienna")
VARS = {"alder": "apg_conc", "birch": "bpg_conc", "grass": "gpg_conc", "mugwort": "mpg_conc", "ragweed": "rwpg_conc"}
AIR = {"pm25surf": ("particulate_matter_2.5um", "pm2p5_conc"), "pm10surf": ("particulate_matter_10um", "pm10_conc"), "no2surf": ("nitrogen_dioxide", "no2_conc"), "o3surf": ("ozone", "o3_conc")}

def no_air(p): return all(d.get("aqi_max") is None for d in p["days"])

def fetch(places, folder):
    """Holt den heutigen Lauf (oder den von gestern) und liefert (Datensatz, Startzeit)."""
    import cdsapi, xarray as xr
    lats = [p["lat"] for p in places]; lons = [p["lon"] for p in places]
    area = [round(max(lats) + 0.5, 1), round(min(lons) - 0.5, 1), round(min(lats) - 0.5, 1), round(max(lons) + 0.5, 1)]
    req = {"variable": [k + "_pollen" for k in VARS] + ([v[0] for v in AIR.values()] if any(no_air(p) for p in places) else []), "model": ["ensemble"], "level": ["0"], "type": ["forecast"], "time": ["00:00"],
           "leadtime_hour": [str(h) for h in range(0, 96)], "data_format": "netcdf_zip", "area": area}
    client = cdsapi.Client(quiet=True, progress=False)
    run = datetime.datetime.now(datetime.timezone.utc).date(); last = None
    for back in range(0, 2):  # falls der heutige Lauf noch nicht bereitsteht, den von gestern nehmen
        d = (run - datetime.timedelta(days=back)).isoformat()
        try:
            client.retrieve("cams-europe-air-quality-forecasts", dict(req, date=[d + "/" + d]), os.path.join(folder, "p.zip"))
            break
        except Exception as e:
            last = e
    else:
        raise SystemExit("Pollenabruf fehlgeschlagen: %s" % last)
    zipfile.ZipFile(os.path.join(folder, "p.zip")).extractall(folder)
    # Zeitachse als reine Stunden seit Beginn des Laufs lesen, nicht von xarray umdeuten lassen
    return xr.open_dataset(glob.glob(os.path.join(folder, "*.nc"))[0], decode_times=False), datetime.datetime.fromisoformat(d + "T00:00:00+00:00")

def by_day(ds, base, place):
    """Werte eines Ortes nach Tag: {Datum: (Tageshöchstwerte, Stundenwerte)}. Nur Tage mit mindestens 12 Stunden und ohne Lücken."""
    pt = ds.sel(latitude=place["lat"], longitude=place["lon"], method="nearest")
    series = {k: pt[v].values.reshape(-1) for k, v in VARS.items()}
    hours, out = {}, {}
    for i, h in enumerate(ds["time"].values):
        t = (base + datetime.timedelta(hours=float(h))).astimezone(TZ)
        hours.setdefault(t.date().isoformat(), {})[t.hour] = {k: float(series[k][i]) for k in VARS}
    for date, hh in hours.items():
        if len(hh) < 12 or any(v != v for x in hh.values() for v in x.values()):   # v != v: „keine Zahl“ (Lücke). Die Datenbank würde sonst den ganzen Lauf ablehnen
            continue
        mx = {k: round(max(x[k] for x in hh.values()), 1) for k in VARS}
        out[date] = (mx, {k: [round(hh[h][k], 1) if h in hh else 0 for h in range(24)] for k in VARS if mx[k] >= 1})
    return out

def air_days(ds, base, place):
    """Luftwerte von Copernicus, gerechnet wie die von GeoSphere: {Datum: Tageswerte}."""
    pt = ds.sel(latitude=place["lat"], longitude=place["lon"], method="nearest")
    P = {k: {"data": [None if x != x else float(x) for x in pt[v[1]].values.reshape(-1)]} for k, v in AIR.items()}
    times = [(base + datetime.timedelta(hours=float(h))).isoformat() for h in ds["time"].values]
    got = fetch_air.build([place.get(k) for k in ("id", "name", "region", "lat", "lon", "elev")], {"properties": {"parameters": P}}, None, times, [])
    return {d["date"]: {k: d[k] for k in ("aqi_max", "pm25", "pm10", "no2", "o3_max", "aqi_hourly")} for d in got["days"] if sum(x is not None for x in d["aqi_hourly"]) >= 12}

def add(air, ds, base):
    ahead = {}
    for p in air["places"]:
        if no_air(p):
            try: got = air_days(ds, base, p)
            except KeyError as e: got = {}; print("Luftwerte von Copernicus fehlen:", e, flush=True)   # die Pollen kommen trotzdem
            for day in p["days"]:
                if day["date"] in got: day.update(got[day["date"]], backup=True)
        days = by_day(ds, base, p)
        for day in p["days"]:
            if day["date"] in days:
                day["pollen"], day["pollen_hourly"] = days[day["date"]]
        nxt = (datetime.date.fromisoformat(p["days"][-1]["date"]) + datetime.timedelta(days=1)).isoformat()
        if nxt in days:
            ahead.setdefault(nxt, {})[p["id"]] = {"pollen": days[nxt][0], "pollen_hourly": days[nxt][1]}
    air["pollen_source"] = "Copernicus CAMS (Ensemble)"
    if ahead:
        date = max(ahead); air["pollen_ahead"] = {"date": date, "places": ahead[date]}

if __name__ == "__main__":
    path = sys.argv[1]
    data = json.load(open(path, encoding="utf-8"))
    with tempfile.TemporaryDirectory() as tmp:
        ds, base = fetch(data["places"], tmp)
        add(data, ds, base); hours = len(ds["time"].values); full = sum(1 for x in ds[VARS["alder"]].values.reshape(hours, -1)[:, 0] if x == x); ds.close()
        print("Stunden im Lauf: %d, davon mit Werten: %d (vollständig: 96)" % (hours, full), flush=True)
    json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    p = data["places"][0]
    print("ok Pollenlauf", base.date(), "Orte", len(data["places"]), "Beispiel", p["name"], p["days"][0].get("pollen"), "vierter Tag", data.get("pollen_ahead", {}).get("date", "fehlt"))
    spare = [p for p in data["places"] if p["days"][0].get("backup")]
    if spare: print("Luftwerte von Copernicus:", len(spare), "Orte;", [(p["id"], [d.get("aqi_max") for d in p["days"]]) for p in spare[:40]])
