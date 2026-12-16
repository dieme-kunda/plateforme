-- Correctifs relevés dans les journaux du 16/12/2026

-- 1. Les visiteurs (non connectés) ne voyaient pas les activités publiques :
--    la règle de lecture appelle peut_creer_pour_pole(), qui n'était pas exécutable par « anon ».
--    La fonction renvoie toujours faux pour un visiteur : on peut l'ouvrir sans risque.
grant execute on function peut_creer_pour_pole(text) to anon;

-- 2. Une demande d'aide créée par un membre était refusée (403) :
--    l'enregistrement relit la ligne créée, et peut_voir_demande(id) relit la table
--    avant que la nouvelle ligne soit visible. La règle lit désormais les colonnes directement.
drop policy if exists r_demandes on demandes;
create policy r_demandes on demandes for select using (
  auteur_id = auth.uid()
  or (sante and (referent_id = auth.uid() or dirige_le_pole(pole_id)))
  or (not sante and (est_du_pole(pole_id) or est_gouvernement()))
);
