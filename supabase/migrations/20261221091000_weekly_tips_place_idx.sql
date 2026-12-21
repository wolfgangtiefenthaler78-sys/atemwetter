-- Verzeichnis für den Fremdschlüssel place_id (Hinweis der Performance-Prüfung)
create index if not exists weekly_tips_place_idx on public.weekly_tips (place_id);
