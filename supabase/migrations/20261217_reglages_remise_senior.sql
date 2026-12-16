-- Remise des cotisants/seniors et âge senior (décision du président, 16/12/2026).
-- Les prix des activités ne sont pas fixés à l'avance : on communique en pourcentage (« jusqu'à −70 % »).
-- La table reglages n'est modifiable en direct que par les administrateurs (policy w_reglages : est_admin()).
-- Cette fonction permet au bureau (gouvernement et administrateurs) de régler ces deux valeurs, dans des bornes.
-- Idempotent. À appliquer en production par le Claude principal (non appliqué par l'agent).

insert into reglages (cle, valeur, libelle) values
  ('remise_cotisant_pct', '70', 'Remise des cotisants et seniors à jour sur les activités (%)'),
  ('age_senior', '63', 'Âge à partir duquel la cotisation senior est proposée')
on conflict (cle) do nothing;

create or replace function regler_tarifs(p_remise int default null, p_age_senior int default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not est_gouvernement() then
    raise exception 'Réservé au bureau.' using errcode = '42501';
  end if;
  if p_remise is not null then
    if p_remise < 0 or p_remise > 90 then raise exception 'La remise doit être comprise entre 0 et 90 %%.'; end if;
    insert into reglages (cle, valeur, libelle, updated_at)
      values ('remise_cotisant_pct', p_remise::text, 'Remise des cotisants et seniors à jour sur les activités (%)', now())
      on conflict (cle) do update set valeur = excluded.valeur, updated_at = now();
  end if;
  if p_age_senior is not null then
    if p_age_senior < 50 or p_age_senior > 80 then raise exception 'L''âge senior doit être compris entre 50 et 80 ans.'; end if;
    insert into reglages (cle, valeur, libelle, updated_at)
      values ('age_senior', p_age_senior::text, 'Âge à partir duquel la cotisation senior est proposée', now())
      on conflict (cle) do update set valeur = excluded.valeur, updated_at = now();
  end if;
end $$;

revoke all on function regler_tarifs(int, int) from public, anon;
grant execute on function regler_tarifs(int, int) to authenticated;
