#!/usr/bin/env python3
"""Schreibt die Tagesdaten aus air.json in die Tabelle air_days (Upsert) und räumt alte Tage auf.
Braucht SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY (nur als GitHub-Secret, nie im Code).
Aufruf: python3 scripts/push_supabase.py air.json"""
import datetime, json, os, sys, urllib.request, urllib.error
from zoneinfo import ZoneInfo

AIR = ("aqi_max", "pm25", "pm10", "no2", "o3_max")

def rows_of(air, have=()):
    """Zeilen für air_days. Was in diesem Lauf fehlt (Luftaustausch, Pollen), steht nicht in der Zeile:
    So bleibt in der Datenbank der vorhandene Wert erhalten, statt mit „leer“ überschrieben zu werden.
    have: (Ort, Tag) mit vorhandenen Luftwerten. Ersatzwerte von Copernicus („backup“) füllen nur Lücken."""
    out = []
    for p in air["places"]:
        for d in p["days"]:
            row = {"place_id": p["id"], "date": d["date"]}
            if "aqi_max" in d and not (d.get("backup") and (p["id"], d["date"]) in have):
                row.update({k: d.get(k) for k in AIR}, aqi_hourly=d.get("aqi_hourly") or [], updated_at=air["updated"])   # Stand nur mit Luftwerten: Sonst hielte der Zeitgeber sie für aktuell
            if d.get("inversion"):
                row["inversion"] = d["inversion"]
            if d.get("pollen") is not None:
                row["pollen"] = d["pollen"]; row["pollen_hourly"] = d.get("pollen_hourly") or {}
            if len(row) > 2: out.append(row)
    return out

def batches(rows, size=200):
    """Die Datenbank verlangt je Aufruf gleiche Spalten: nach Spalten ordnen, dann aufteilen."""
    groups = {}
    for r in rows:
        groups.setdefault(tuple(sorted(r)), []).append(r)
    for g in groups.values():
        for i in range(0, len(g), size):
            yield g[i:i+size]

def main(path):
    url = os.environ["SUPABASE_URL"].rstrip("/"); key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    head = {"apikey": key, "Content-Type": "application/json"}
    if key.startswith("eyJ"):  # alter service_role-Schlüssel (JWT); neue sb_secret_-Schlüssel nur im apikey-Kopf
        head["Authorization"] = "Bearer " + key
    elif not key.startswith("sb_secret_"):
        raise SystemExit("SUPABASE_SERVICE_ROLE_KEY ist kein Schreibschlüssel. Benötigt: service_role (beginnt mit eyJ) "
                         "oder Secret key (beginnt mit sb_secret_). Der öffentliche anon-/publishable-Schlüssel genügt nicht.")

    def call(path, body, prefer="resolution=merge-duplicates,return=minimal"):
        req = urllib.request.Request(url + path, data=json.dumps(body).encode("utf-8"), headers=dict(head, Prefer=prefer), method="POST")
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.status
        except urllib.error.HTTPError as e:
            raise SystemExit("Supabase %s: %s" % (e.code, e.read().decode("utf-8", "replace")[:300]))

    air = json.load(open(path, encoding="utf-8"))
    spare, have = sorted({d["date"] for p in air["places"] for d in p["days"] if d.get("backup")}), set()
    for date in spare:
        req = urllib.request.Request(url + "/rest/v1/air_days?select=place_id&aqi_max=not.is.null&date=eq." + date, headers=head)
        with urllib.request.urlopen(req, timeout=60) as r: have |= {(x["place_id"], date) for x in json.load(r)}
    rows = rows_of(air, have)
    if not rows: raise SystemExit("Weder Luftwerte noch Pollen bekommen, nichts geschrieben")
    for part in batches(rows):
        call("/rest/v1/air_days?on_conflict=place_id,date", part)
    call("/rest/v1/rpc/cleanup_air_days", {"keep_days": 7}, "return=minimal")
    if air.get("pollen_source"):   # Pollen von heute geschrieben: Merker für Zeitgeber und Ersatz-Läufe
        notes = []
        if air.get("pollen_ahead"):   # vierter Tag für morgen früh (setzt die Edge Function „daily-air“ ein). Fehlt er, war Copernicus noch nicht fertig (vormittags erst 73 von 96 Stunden): Dann holt der nächste Ersatz-Lauf den Rest
            notes = [{"name": "pollen_updated", "value": datetime.datetime.now(ZoneInfo("Europe/Vienna")).date().isoformat()},
                     {"name": "pollen_ahead", "value": json.dumps(air["pollen_ahead"], separators=(",", ":"))}]
        else: print("Vierter Pollentag fehlt noch, der nächste Lauf versucht es wieder")
        if notes: call("/rest/v1/app_secrets?on_conflict=name", notes)
    print("ok", len(rows), "Tageszeilen geschrieben" + (", davon %d mit Luftwerten von Copernicus" % sum(1 for p in air["places"] for d in p["days"] if d.get("backup") and (p["id"], d["date"]) not in have) if spare else ""))

if __name__ == "__main__":
    main(sys.argv[1])
