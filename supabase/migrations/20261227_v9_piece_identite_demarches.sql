-- Appliqué en production le 27/12/2026 à 22 h 30 (accord du président à 22 h 28).
-- La pièce d'identité peut être demandée pour toute démarche faite pour la famille, pas seulement « Papiers ».
create or replace function public._demande_papiers(d uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  with cles(c) as (values
    ('famille:mariage'), ('famille:naissance'), ('famille:bapteme'), ('famille:fonder_un_foyer'),
    ('sante:deuil'), ('sante:hospitalisation'),
    ('emploi:trouver-un-emploi'), ('emploi:trouver-un-stage'),
    ('projet:creer-mon-entreprise'), ('projet:choisir-un-statut'), ('projet:monter-un-dossier-de-financement'),
    ('village:sejour-au-pays'), ('village:projet-au-village'))
  select exists (select 1 from demande_parcours dp where dp.demande_id = d
                  and (dp.parcours_cle like 'demarches:%' or dp.parcours_cle in (select c from cles)))
      or exists (select 1 from demandes x join guides g on g.service_id = x.service_id and g.motif = x.motif
                  where x.id = d and (g.cle like 'demarches:%' or g.cle in (select c from cles)));
$function$;
revoke all on function public._demande_papiers(uuid) from public, anon;
