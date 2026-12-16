-- Places restantes visibles de tous ; lien visio et infos pratiques réservés aux inscrits et organisateurs
create or replace function places_restantes(p_evenement uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when e.capacite is null then null
              else greatest(e.capacite - coalesce((select sum(nb_personnes) from inscriptions i
                     where i.evenement_id = e.id and i.annulee_le is null), 0), 0)::int end
    from evenements e where e.id = p_evenement
$$;
grant execute on function places_restantes(uuid) to anon, authenticated;

create or replace function infos_activite(p_evenement uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when peut_gerer_evenement(e.id) or exists(select 1 from inscriptions i where i.evenement_id = e.id
                     and i.profil_id = auth.uid() and i.annulee_le is null)
              then jsonb_build_object('infos_participants', e.infos_participants, 'lien_visio', e.lien_visio) end
    from evenements e where e.id = p_evenement
$$;
revoke all on function infos_activite(uuid) from public, anon;
grant execute on function infos_activite(uuid) to authenticated;

-- Lecture directe de la table : toutes les colonnes sauf les deux réservées
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into cols from information_schema.columns
   where table_schema = 'public' and table_name = 'evenements' and column_name not in ('infos_participants','lien_visio');
  execute 'revoke select on evenements from anon, authenticated';
  execute format('grant select (%s) on evenements to anon, authenticated', cols);
end $$;

-- « En ligne » lisible par tous sans dévoiler le lien
alter table evenements add column if not exists en_ligne boolean generated always as (lien_visio is not null) stored;
grant select (en_ligne) on evenements to anon, authenticated;
