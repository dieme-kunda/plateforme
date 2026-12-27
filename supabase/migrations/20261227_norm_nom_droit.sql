-- 27/12/2026 : l'index de recherche des noms (profils, personnes) appelle _norm_nom ; sans ce droit, aucun membre ne pouvait enregistrer sa fiche.
grant execute on function public._norm_nom(text) to authenticated, anon, service_role;
