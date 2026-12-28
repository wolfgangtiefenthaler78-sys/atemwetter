/* Atemwetter – Abfragen an die Datenbank (Supabase REST). Gemeinsam für src/data.js und den frühen Abruf beim ersten Besuch (vite.config.js). */
export const CACHE_KEY = 'aw-cache-v2';                  // Speicher auf dem Gerät, siehe src/data.js
export const Q = {
  places: 'places?select=id,name,region,lat,lon,elev,kind&active=eq.true&order=sort',
  state: 'content?select=tip,partner,app_link,store_url,push_public_key&id=eq.main',
  days: (place, today) => 'air_days?select=date,aqi_max,pm25,pm10,no2,o3_max,inversion,aqi_hourly,pollen,pollen_hourly,updated_at&place_id=eq.' + place + '&date=gte.' + today + '&order=date&limit=3',
  tip: place => 'weekly_tips?select=week,title,text&place_id=eq.' + place + '&order=week.desc&limit=1'          // der neueste; ob er für diese Woche gilt, prüft data.js
};
