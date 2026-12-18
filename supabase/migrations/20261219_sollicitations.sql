-- Sollicitations automatiques : dès qu'une activité est publiée, la maison prévient
--  - les accompagnateurs inscrits (sorties, activités pour mineurs) ;
--  - les membres dont un enfant (ou eux-mêmes) a l'âge de l'activité.
-- Les mêmes lignes serviront aux notifications sur téléphone.
create table if not exists sollicitations (
  id uuid primary key default gen_random_uuid(),
  evenement_id uuid not null references evenements(id) on delete cascade,
  profil_id uuid not null references profils(id) on delete cascade,
  raison text not null check (raison in ('accompagner','pour_ma_famille')),
  pour text[] not null default '{}',
  creee_le timestamptz not null default now(),
  vue_le timestamptz,
  notifiee_le timestamptz,
  unique (evenement_id, profil_id, raison)
);
alter table sollicitations enable row level security;
drop policy if exists r_sollicitations on sollicitations;
create policy r_sollicitations on sollicitations for select using (profil_id = auth.uid());

create or replace function _solliciter(p_evt uuid) returns int
language plpgsql security definer set search_path = public as $$
declare e evenements; n int := 0; k int;
begin
  select * into e from evenements where id = p_evt;
  if e.id is null or e.statut <> 'publie' or e.debut <= now() then return 0; end if;

  -- Accompagnateurs : sorties, et toute activité réservée aux moins de 18 ans
  if e.type = 'sortie' or coalesce(e.age_max, 99) < 18 then
    insert into sollicitations (evenement_id, profil_id, raison)
    select e.id, a.profil_id, 'accompagner' from accompagnateurs a join profils p on p.id = a.profil_id
     where a.actif and p.charte_signee_le is not null
    on conflict do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;

  -- Familles concernées par l'âge : la personne elle-même si elle est membre, sinon ses parents membres
  if e.age_min is not null or e.age_max is not null then
    insert into sollicitations (evenement_id, profil_id, raison, pour)
    select e.id, c.dest, 'pour_ma_famille', array_agg(distinct initcap(lower(c.prenom_c)))
      from (
        select x.prenom as prenom_c, coalesce(x.profil_id, par.profil_id) as dest
          from personnes x
          left join liens l on l.vers_id = x.id and l.type = 'parent' and x.profil_id is null
          left join personnes par on par.id = l.de_id and par.profil_id is not null and not par.decede
         where not x.efface and not x.decede
           and _age(x.date_naissance, x.annee_naissance) between coalesce(e.age_min, 0) and coalesce(e.age_max, 120)
      ) c
      join profils pr on pr.id = c.dest and pr.charte_signee_le is not null
     where not exists (select 1 from inscriptions i where i.evenement_id = e.id and i.profil_id = c.dest and i.annulee_le is null)
     group by c.dest
    on conflict (evenement_id, profil_id, raison) do update set pour = excluded.pour;
    get diagnostics k = row_count; n := n + k;
  end if;
  return n;
end $$;
revoke all on function _solliciter(uuid) from public, anon, authenticated;

create or replace function _sollicitation_publication() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.statut = 'publie' and (tg_op = 'INSERT' or old.statut is distinct from 'publie'
       or old.age_min is distinct from new.age_min or old.age_max is distinct from new.age_max) then
    perform _solliciter(new.id);
  end if;
  return new;
end $$;
drop trigger if exists sollicitation_publication on evenements;
create trigger sollicitation_publication after insert or update of statut, age_min, age_max on evenements
  for each row execute function _sollicitation_publication();

-- Ce que le membre voit dans son espace
create or replace function mes_sollicitations()
returns table (id uuid, evenement_id uuid, slug text, titre text, debut timestamptz, lieu text, type text, raison text, pour text[], age_min int, age_max int, nouvelle boolean)
language sql stable security definer set search_path = public as $$
  select s.id, e.id, e.slug, e.titre, e.debut, coalesce(e.lieu, e.adresse), e.type, s.raison, s.pour, e.age_min, e.age_max, s.vue_le is null
    from sollicitations s join evenements e on e.id = s.evenement_id
   where s.profil_id = auth.uid() and e.statut = 'publie' and e.debut > now()
     and not (s.raison = 'pour_ma_famille' and exists (select 1 from inscriptions i where i.evenement_id = e.id and i.profil_id = auth.uid() and i.annulee_le is null))
     and not (s.raison = 'accompagner' and exists (select 1 from accompagnements a where a.evenement_id = e.id and a.profil_id = auth.uid()))
   order by e.debut limit 12;
$$;
create or replace function marquer_sollicitations_vues() returns void
language sql security definer set search_path = public as $$
  update sollicitations set vue_le = now() where profil_id = auth.uid() and vue_le is null;
$$;
-- Pour le pôle qui organise : combien de personnes ont été prévenues
create or replace function sollicitations_evenement(p_evt uuid)
returns table (raison text, prevenus int, vus int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not peut_gerer_evenement(p_evt) then return; end if;
  return query select s.raison, count(*)::int, count(s.vue_le)::int from sollicitations s where s.evenement_id = p_evt group by s.raison;
end $$;
revoke all on function mes_sollicitations() from public, anon;
revoke all on function marquer_sollicitations_vues() from public, anon;
revoke all on function sollicitations_evenement(uuid) from public, anon;
grant execute on function mes_sollicitations(), marquer_sollicitations_vues(), sollicitations_evenement(uuid) to authenticated;

-- Activités déjà publiées et à venir : on prévient aussi
select _solliciter(id) from evenements where statut = 'publie' and debut > now();
