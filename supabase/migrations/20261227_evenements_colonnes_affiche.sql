-- 27/12/2026 : les colonnes d'affiche ajoutées les 17 et 19/12 n'avaient jamais reçu le droit de lecture (forum « Activité introuvable », agendas vides).
grant select (format, affiche, affiche_statut) on public.evenements to anon, authenticated;
notify pgrst, 'reload schema';
