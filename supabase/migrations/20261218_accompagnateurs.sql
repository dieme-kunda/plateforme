-- Accompagnateurs des sorties : chacun peut proposer d'accompagner (à l'inscription ou dans son espace),
-- avec son permis, sa voiture, son BAFA, son secourisme, les publics qu'il accompagne et sa façon d'être payé.
-- Pour chaque sortie, la plateforme calcule le nombre d'accompagnateurs nécessaires, les sollicite dans leur
-- espace, ils se positionnent eux-mêmes, l'équipe retient, et le coût entre dans le budget de la sortie.
-- Règle du président : jusqu'à 10 participants, 1 accompagnateur ; au-delà, 1 de plus par tranche de 5
-- (11-15 : 2 ; 16-20 : 3…). Avec des mineurs, on ne descend jamais sous les taux des accueils de mineurs
-- (1 adulte pour 8 enfants de moins de 6 ans, 1 pour 12 de 6 ans et plus).

insert into reglages (cle, valeur, libelle) values
  ('accomp_seuil', '10', 'Accompagnateurs : nombre de participants couverts par le premier accompagnateur'),
  ('accomp_palier', '5', 'Accompagnateurs : un accompagnateur de plus par tranche de ce nombre de participants'),
  ('indemnite_accomp_jour', '60', 'Indemnité d''un accompagnateur rémunéré, par journée (€, sur facture)'),
  ('indemnite_accomp_demi', '35', 'Indemnité d''un accompagnateur rémunéré, par demi-journée de moins de 4 h (€, sur facture)')
on conflict (cle) do nothing;

create table if not exists accompagnateurs (
  profil_id uuid primary key references profils(id) on delete cascade,
  actif boolean not null default true,
  permis boolean not null default false,
  vehicule boolean not null default false,
  places int check (places between 0 and 9),
  bafa boolean not null default false,
  secourisme boolean not null default false,
  publics text[] not null default '{}',
  paiement text not null default 'benevole' check (paiement in ('benevole','facture')),
  remarque text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
alter table accompagnateurs enable row level security;
drop policy if exists r_accompagnateurs on accompagnateurs;
create policy r_accompagnateurs on accompagnateurs for select to authenticated using (profil_id = auth.uid() or est_gouvernement());

create table if not exists accompagnements (
  id uuid primary key default gen_random_uuid(),
  evenement_id uuid not null references evenements(id) on delete cascade,
  profil_id uuid not null references profils(id) on delete cascade,
  statut text not null default 'volontaire' check (statut in ('volontaire','retenu','pas_retenu','desiste')),
  avec_vehicule boolean not null default false,
  message text,
  decide_par uuid references profils(id) on delete set null,
  decide_le timestamptz,
  created_at timestamptz not null default now(),
  unique (evenement_id, profil_id));
alter table accompagnements enable row level security;
drop policy if exists r_accompagnements on accompagnements;
create policy r_accompagnements on accompagnements for select to authenticated using (profil_id = auth.uid() or peut_gerer_evenement(evenement_id));

-- Nombre d'accompagnateurs nécessaires
create or replace function accompagnateurs_requis(p_participants int, p_moins6 int default 0, p_mineurs6 int default 0) returns int
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select greatest(
    case when coalesce(p_participants, 0) <= 0 then 0
         when p_participants <= s.seuil then 1
         else 1 + ceil((p_participants - s.seuil)::numeric / s.palier)::int end,
    ceil(coalesce(p_moins6, 0)::numeric / 8 + coalesce(p_mineurs6, 0)::numeric / 12)::int)
  from (select coalesce(nullif((select valeur from reglages where cle = 'accomp_seuil'), '')::int, 10) seuil,
               greatest(coalesce(nullif((select valeur from reglages where cle = 'accomp_palier'), '')::int, 5), 1) palier) s;
$$;
grant execute on function accompagnateurs_requis(int, int, int) to authenticated;

-- Participants d'une sortie : total, enfants de moins de 6 ans, mineurs de 6 ans et plus
create or replace function _effectifs_sortie(p_ev uuid, out total int, out moins6 int, out mineurs6 int)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce((select sum(i.nb_personnes) from inscriptions i where i.evenement_id = p_ev and i.annulee_le is null), 0)::int,
         (select count(*) from inscription_personnes ip join inscriptions i on i.id = ip.inscription_id
           where i.evenement_id = p_ev and i.annulee_le is null and ip.age < 6)::int,
         ((select count(*) from inscription_personnes ip join inscriptions i on i.id = ip.inscription_id
            where i.evenement_id = p_ev and i.annulee_le is null and ip.age between 6 and 17)
          + (select count(*) from inscriptions i where i.evenement_id = p_ev and i.annulee_le is null
               and i.profil_id is not null and est_mineur(i.profil_id)))::int;
$$;

-- Durée : demi-journée si moins de 4 h
create or replace function _indemnite_sortie(e evenements) returns numeric
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select case when e.fin is not null and e.fin - e.debut < interval '4 hours'
              then coalesce(_montant_reglage('indemnite_accomp_demi'), 0) else coalesce(_montant_reglage('indemnite_accomp_jour'), 0) end;
$$;

/* ---------- Côté accompagnateur ---------- */
create or replace function mon_profil_accompagnateur() returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select to_jsonb(a) from accompagnateurs a where a.profil_id = auth.uid();
$$;

create or replace function enregistrer_accompagnateur(d jsonb) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  perform _exiger_membre_adulte();
  insert into accompagnateurs (profil_id, actif, permis, vehicule, places, bafa, secourisme, publics, paiement, remarque)
  values (auth.uid(), coalesce((d->>'actif')::boolean, true), coalesce((d->>'permis')::boolean, false), coalesce((d->>'vehicule')::boolean, false),
          nullif(d->>'places', '')::int, coalesce((d->>'bafa')::boolean, false), coalesce((d->>'secourisme')::boolean, false),
          coalesce(array(select jsonb_array_elements_text(d->'publics')), '{}'),
          case when d->>'paiement' = 'facture' then 'facture' else 'benevole' end, nullif(left(btrim(coalesce(d->>'remarque', '')), 300), ''))
  on conflict (profil_id) do update set actif = excluded.actif, permis = excluded.permis, vehicule = excluded.vehicule, places = excluded.places,
     bafa = excluded.bafa, secourisme = excluded.secourisme, publics = excluded.publics, paiement = excluded.paiement,
     remarque = excluded.remarque, updated_at = now();
end $$;

-- Sorties à venir qui cherchent encore des accompagnateurs (ou où je me suis positionné)
create or replace function sorties_a_accompagner()
returns table(id uuid, titre text, debut timestamptz, fin timestamptz, lieu text, pole text, participants int, mineurs int,
              requis int, retenus int, volontaires int, mon_statut text, indemnite numeric)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare moi accompagnateurs;
begin
  select * into moi from accompagnateurs where profil_id = auth.uid() and actif;
  if moi.profil_id is null then return; end if;
  return query
    select e.id, e.titre, e.debut, e.fin, coalesce(e.lieu, e.adresse), po.nom, f.total, f.moins6 + f.mineurs6,
           accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6),
           (select count(*)::int from accompagnements a where a.evenement_id = e.id and a.statut = 'retenu'),
           (select count(*)::int from accompagnements a where a.evenement_id = e.id and a.statut = 'volontaire'),
           (select a.statut from accompagnements a where a.evenement_id = e.id and a.profil_id = auth.uid()),
           case when moi.paiement = 'facture' then _indemnite_sortie(e) else 0 end
      from evenements e left join poles po on po.id = e.pole_id, lateral _effectifs_sortie(e.id) f
     where e.type = 'sortie' and e.statut = 'publie' and e.debut > now()
       and (exists(select 1 from accompagnements a where a.evenement_id = e.id and a.profil_id = auth.uid())
            or (select count(*) from accompagnements a where a.evenement_id = e.id and a.statut = 'retenu')
               < accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6))
     order by e.debut;
end $$;

create or replace function me_positionner(p_ev uuid, p_vehicule boolean default false, p_message text default null) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  perform _exiger_membre_adulte();
  if not exists(select 1 from accompagnateurs where profil_id = auth.uid() and actif) then
    raise exception 'Indiquez d’abord que vous pouvez accompagner (rubrique Accompagner des sorties).';
  end if;
  if not exists(select 1 from evenements where id = p_ev and type = 'sortie' and statut = 'publie' and debut > now()) then
    raise exception 'Cette sortie n’est plus ouverte.';
  end if;
  insert into accompagnements (evenement_id, profil_id, avec_vehicule, message)
  values (p_ev, auth.uid(), coalesce(p_vehicule, false), nullif(left(btrim(coalesce(p_message, '')), 300), ''))
  on conflict (evenement_id, profil_id) do update set statut = case when accompagnements.statut = 'retenu' then 'retenu' else 'volontaire' end,
     avec_vehicule = excluded.avec_vehicule, message = excluded.message;
end $$;

create or replace function me_desister(p_ev uuid) returns void
language sql security definer set search_path to 'public', 'pg_temp' as $$
  update accompagnements set statut = 'desiste' where evenement_id = p_ev and profil_id = auth.uid();
$$;

/* ---------- Côté équipe de la sortie ---------- */
create or replace function accompagnement_sortie(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare e evenements; f record; requis int; ind numeric; lst jsonb; cout numeric;
begin
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  select * into e from evenements where id = p_ev;
  select * into f from _effectifs_sortie(p_ev);
  requis := accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6);
  ind := _indemnite_sortie(e);
  select coalesce(jsonb_agg(jsonb_build_object(
           'profil_id', p.id, 'nom', nom_affiche(p.id), 'numero', p.numero_membre, 'telephone', p.telephone,
           'age', _age(p.date_naissance, null), 'statut', a.statut, 'avec_vehicule', a.avec_vehicule, 'message', a.message,
           'permis', c.permis, 'vehicule', c.vehicule, 'places', c.places, 'bafa', c.bafa, 'secourisme', c.secourisme,
           'publics', c.publics, 'paiement', c.paiement, 'remarque', c.remarque)
         order by case a.statut when 'retenu' then 0 when 'volontaire' then 1 when 'pas_retenu' then 2 else 3 end, a.created_at), '[]')
    into lst
    from accompagnements a join profils p on p.id = a.profil_id left join accompagnateurs c on c.profil_id = a.profil_id
   where a.evenement_id = p_ev;
  select coalesce(sum(case when c.paiement = 'facture' then ind else 0 end), 0) into cout
    from accompagnements a left join accompagnateurs c on c.profil_id = a.profil_id
   where a.evenement_id = p_ev and a.statut = 'retenu';
  return jsonb_build_object('participants', f.total, 'moins6', f.moins6, 'mineurs6', f.mineurs6, 'capacite', e.capacite,
    'requis', requis, 'requis_si_complet', case when e.capacite is not null then accompagnateurs_requis(e.capacite, 0, 0) end,
    'indemnite', ind, 'demi_journee', e.fin is not null and e.fin - e.debut < interval '4 hours',
    'cout_prevu', cout, 'liste', lst,
    'disponibles', (select count(*) from accompagnateurs c where c.actif));
end $$;

create or replace function decider_accompagnateur(p_ev uuid, p_profil uuid, p_statut text) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  if p_statut not in ('retenu','pas_retenu','volontaire') then raise exception 'Décision inconnue.'; end if;
  update accompagnements set statut = p_statut, decide_par = auth.uid(), decide_le = now()
   where evenement_id = p_ev and profil_id = p_profil and statut <> 'desiste';
  if not found then raise exception 'Cette personne ne s’est pas positionnée (ou s’est désistée).'; end if;
end $$;

grant execute on function mon_profil_accompagnateur(), enregistrer_accompagnateur(jsonb), sorties_a_accompagner(),
  me_positionner(uuid, boolean, text), me_desister(uuid), accompagnement_sortie(uuid), decider_accompagnateur(uuid, uuid, text) to authenticated;
revoke all on function _effectifs_sortie(uuid), _indemnite_sortie(evenements) from public, anon, authenticated;

-- Pôles : les ressources dont la date est passée disparaissent tout de suite du catalogue (l'agent les supprime chaque mois)
do $$
declare d text;
begin
  d := pg_get_functiondef('public.ressources_pole(text)'::regprocedure);
  d := replace(d, $q$from ressources r where r.pole_id = p_pole and r.statut <> 'refusee'$q$,
                  $q$from ressources r where r.pole_id = p_pole and r.statut <> 'refusee' and (r.date_limite is null or r.date_limite >= current_date)$q$);
  execute d;
end $$;
