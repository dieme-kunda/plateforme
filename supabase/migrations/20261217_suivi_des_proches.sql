-- Suivi des proches : un parent (personne de l'arbre) peut avoir plusieurs référents, tous membres.
-- Les intervenants et bénévoles écrivent un rapport après chaque visite, courses ou démarche ;
-- les référents le lisent dans leur espace (rubrique « Suivi de mes proches »).
-- Une demande peut être faite « pour » un parent : ses référents la suivent (sauf demandes de santé).
-- Les parents d'enfants inscrits aux cours voient la présence à chaque séance et un bilan du mois.

create table if not exists public.suivi_referents (
  personne_id uuid not null references public.personnes(id) on delete cascade,
  profil_id uuid not null references public.profils(id) on delete cascade,
  ajoute_par uuid references public.profils(id) on delete set null,
  ajoute_le timestamptz not null default now(),
  primary key (personne_id, profil_id)
);
alter table public.suivi_referents enable row level security;

create table if not exists public.rapports_suivi (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes(id) on delete cascade,
  demande_id uuid references public.demandes(id) on delete set null,
  auteur_id uuid references public.profils(id) on delete set null,
  auteur_nom text,
  type text not null default 'visite' check (type in ('visite','courses','demarche','appel','accompagnement','autre')),
  etat text check (etat in ('bien','moyen','inquiet')),
  fait text,
  pas_fait text,
  prochaine_le date,
  texte text,
  created_at timestamptz not null default now()
);
create index if not exists rapports_suivi_personne on public.rapports_suivi(personne_id, created_at desc);
alter table public.rapports_suivi enable row level security;

alter table public.demandes add column if not exists pour_personne_id uuid references public.personnes(id) on delete set null;
alter table public.profils add column if not exists rapports_vus_le timestamptz;

create or replace function public.ma_personne() returns uuid
language sql stable security definer set search_path = public as $$
  select id from personnes where profil_id = auth.uid() order by created_at limit 1;
$$;

create or replace function public.est_referent_de(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from suivi_referents where personne_id = p and profil_id = auth.uid());
$$;

-- Peut écrire un rapport : gouvernement, membres des pôles, bénévoles, intervenants
create or replace function public.peut_rapporter() returns boolean
language sql stable security definer set search_path = public as $$
  select peut_pointer() or exists (select 1 from profils where id = auth.uid() and intervenant);
$$;

drop policy if exists r_suivi_referents on public.suivi_referents;
create policy r_suivi_referents on public.suivi_referents for select
  using (profil_id = auth.uid() or est_referent_de(personne_id) or est_gouvernement());

drop policy if exists r_rapports_suivi on public.rapports_suivi;
create policy r_rapports_suivi on public.rapports_suivi for select
  using (est_referent_de(personne_id) or auteur_id = auth.uid() or est_gouvernement());

-- Demandes faites pour un parent : ses référents les suivent (pas les demandes de santé)
drop policy if exists r_demandes on public.demandes;
create policy r_demandes on public.demandes for select using (
  (auteur_id = auth.uid())
  or (sante and ((referent_id = auth.uid()) or dirige_le_pole(pole_id)))
  or ((not coalesce(sante, false)) and (est_du_pole(pole_id) or est_gouvernement()))
  or ((not coalesce(sante, false)) and pour_personne_id is not null and est_referent_de(pour_personne_id))
);
drop policy if exists i_demandes on public.demandes;
create policy i_demandes on public.demandes for insert with check (
  (auth.uid() is not null) and a_signe_charte() and porte_la_carte()
  and (pour_personne_id is null or est_referent_de(pour_personne_id))
);
drop policy if exists r_demande_messages on public.demande_messages;
create policy r_demande_messages on public.demande_messages for select using (
  traite_demande(demande_id) or ((not interne) and exists (
    select 1 from demandes d where d.id = demande_messages.demande_id
      and (d.auteur_id = auth.uid() or ((not coalesce(d.sante, false)) and d.pour_personne_id is not null and est_referent_de(d.pour_personne_id)))))
);
drop policy if exists i_demande_messages on public.demande_messages;
create policy i_demande_messages on public.demande_messages for insert with check (
  traite_demande(demande_id) or ((not interne) and exists (
    select 1 from demandes d where d.id = demande_messages.demande_id
      and (d.auteur_id = auth.uid() or ((not coalesce(d.sante, false)) and d.pour_personne_id is not null and est_referent_de(d.pour_personne_id)))))
);

-- Mes proches : mes parents (d'après l'arbre) et les personnes dont je suis référent
create or replace function public.mes_proches_suivis()
returns table(personne_id uuid, prenom text, nom text, ville text, decede boolean, lien text, referent boolean,
              referents jsonb, nb_rapports int, dernier_rapport timestamptz, nouveaux int)
language sql stable security definer set search_path = public as $$
  with moi as (select ma_personne() as id),
  cibles as (
    select l.de_id as pid, 'parent'::text as lien from liens l, moi where l.type = 'parent' and l.vers_id = moi.id
    union
    select r.personne_id, 'suivi' from suivi_referents r where r.profil_id = auth.uid()
  ),
  c as (select pid, min(lien) as lien from cibles group by pid)
  select p.id, p.prenom, p.nom, p.ville, coalesce(p.decede, false), c.lien,
         exists (select 1 from suivi_referents r where r.personne_id = p.id and r.profil_id = auth.uid()),
         coalesce((select jsonb_agg(jsonb_build_object('id', r.profil_id, 'nom', nom_affiche(r.profil_id),
                    'numero', pr.numero_membre, 'moi', r.profil_id = auth.uid()) order by r.ajoute_le)
                   from suivi_referents r join profils pr on pr.id = r.profil_id where r.personne_id = p.id), '[]'::jsonb),
         (select count(*)::int from rapports_suivi x where x.personne_id = p.id and est_referent_de(p.id)),
         (select max(x.created_at) from rapports_suivi x where x.personne_id = p.id and est_referent_de(p.id)),
         (select count(*)::int from rapports_suivi x where x.personne_id = p.id and est_referent_de(p.id)
             and x.auteur_id is distinct from auth.uid()
             and x.created_at > coalesce((select rapports_vus_le from profils where id = auth.uid()), '-infinity'::timestamptz))
    from c join personnes p on p.id = c.pid
   where not coalesce(p.efface, false)
   order by coalesce(p.decede, false), p.prenom;
$$;

-- Devenir référent de l'un de ses parents
create or replace function public.devenir_referent(p_personne uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  if not a_signe_charte() then raise exception 'Signez d''abord la charte pour suivre un proche.'; end if;
  if not (exists (select 1 from liens l where l.type = 'parent' and l.de_id = p_personne and l.vers_id = ma_personne())
          or est_referent_de(p_personne) or est_gouvernement()) then
    raise exception 'Vous pouvez suivre vos parents, ou les proches dont un référent vous a ajouté.';
  end if;
  insert into suivi_referents(personne_id, profil_id, ajoute_par) values (p_personne, auth.uid(), auth.uid())
  on conflict do nothing;
end $$;

-- Ajouter un autre référent (frère, sœur…) : il doit être membre ; on vérifie le numéro et le nom
create or replace function public.ajouter_referent(p_personne uuid, p_numero text, p_nom text) returns text
language plpgsql security definer set search_path = public as $$
declare cible profils;
begin
  if not (est_referent_de(p_personne) or est_gouvernement()) then raise exception 'Seul un référent peut en ajouter un autre.'; end if;
  select * into cible from profils where upper(btrim(numero_membre)) = upper(btrim(coalesce(p_numero, '')));
  if cible.id is null then raise exception 'Aucun membre avec ce numéro de carte.'; end if;
  if _norm_nom(coalesce(cible.nom, '')) <> _norm_nom(coalesce(p_nom, '')) and _norm_nom(coalesce(cible.prenom, '') || ' ' || coalesce(cible.nom, '')) <> _norm_nom(coalesce(p_nom, '')) then
    raise exception 'Le nom ne correspond pas à ce numéro de carte.';
  end if;
  insert into suivi_referents(personne_id, profil_id, ajoute_par) values (p_personne, cible.id, auth.uid())
  on conflict do nothing;
  return nom_affiche(cible.id);
end $$;

create or replace function public.retirer_referent(p_personne uuid, p_profil uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (p_profil = auth.uid() or est_gouvernement()
          or exists (select 1 from suivi_referents where personne_id = p_personne and profil_id = p_profil and ajoute_par = auth.uid())) then
    raise exception 'Vous pouvez vous retirer vous-même, ou retirer quelqu''un que vous avez ajouté.';
  end if;
  delete from suivi_referents where personne_id = p_personne and profil_id = p_profil;
end $$;

-- Pour l'équipe : les personnes suivies (avec au moins un référent ou une demande faite pour elles)
create or replace function public.personnes_suivies()
returns table(personne_id uuid, prenom text, nom text, ville text, referents text, demandes_ouvertes int, dernier_rapport timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not peut_rapporter() then raise exception 'Réservé aux intervenants, bénévoles et membres des pôles.'; end if;
  return query
    select p.id, p.prenom, p.nom, p.ville,
           (select string_agg(nom_affiche(r.profil_id), ', ' order by r.ajoute_le) from suivi_referents r where r.personne_id = p.id),
           (select count(*)::int from demandes d where d.pour_personne_id = p.id and d.statut <> 'close'),
           (select max(x.created_at) from rapports_suivi x where x.personne_id = p.id)
      from personnes p
     where not coalesce(p.efface, false)
       and (exists (select 1 from suivi_referents r where r.personne_id = p.id)
            or exists (select 1 from demandes d where d.pour_personne_id = p.id))
     order by p.prenom, p.nom;
end $$;

create or replace function public.ecrire_rapport(p_personne uuid, p_type text, p_etat text, p_fait text, p_pas_fait text,
                                                 p_prochaine date, p_texte text, p_demande uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not peut_rapporter() then raise exception 'Réservé aux intervenants, bénévoles et membres des pôles.'; end if;
  if not exists (select 1 from personnes where id = p_personne) then raise exception 'Personne introuvable.'; end if;
  if coalesce(btrim(p_fait), '') = '' and coalesce(btrim(p_texte), '') = '' then
    raise exception 'Écrivez au moins ce qui a été fait.';
  end if;
  insert into rapports_suivi(personne_id, demande_id, auteur_id, auteur_nom, type, etat, fait, pas_fait, prochaine_le, texte)
  values (p_personne, p_demande, auth.uid(), nom_affiche(auth.uid()), coalesce(nullif(p_type, ''), 'visite'), nullif(p_etat, ''),
          nullif(btrim(coalesce(p_fait, '')), ''), nullif(btrim(coalesce(p_pas_fait, '')), ''), p_prochaine, nullif(btrim(coalesce(p_texte, '')), ''))
  returning id into v;
  return v;
end $$;

create or replace function public.marquer_rapports_vus() returns void
language sql security definer set search_path = public as $$
  update profils set rapports_vus_le = now() where id = auth.uid();
$$;

-- Enfants inscrits aux cours par moi : présence à chaque séance
create or replace function public.suivi_enfants()
returns table(inscription_id uuid, personne_id uuid, enfant text, evenement_id uuid, titre text, slug text, format text,
              seance timestamptz, present boolean, signalement text)
language sql stable security definer set search_path = public as $$
  with ins as (
    select i.* from inscriptions i join evenements e on e.id = i.evenement_id
     where i.profil_id = auth.uid() and i.annulee_le is null and e.debut > now() - interval '400 days'
  ),
  enf as (
    select i.id as iid, i.evenement_id, a.id as pid, btrim(a.prenom || ' ' || coalesce(a.nom, '')) as nom
      from ins i join inscription_personnes a on a.inscription_id = i.id
     where coalesce(a.age < 18, not i.inscrit_participe)
  ),
  sea as (
    select e.id as eid, s.d as seance
      from evenements e
      cross join lateral (select e.debut as d union select (jsonb_array_elements_text(coalesce(e.seances, '[]'::jsonb)))::timestamptz) s
     where e.id in (select evenement_id from enf)
  )
  select enf.iid, enf.pid, enf.nom, e.id, e.titre, e.slug, e.format, sea.seance,
         (select pr.present from presences pr where pr.inscription_id = enf.iid and pr.personne_id = enf.pid and pr.seance = sea.seance),
         (select sg.type from signalements sg where sg.inscription_id = enf.iid and (sg.seance is null or sg.seance = sea.seance) order by sg.le desc limit 1)
    from enf join evenements e on e.id = enf.evenement_id join sea on sea.eid = e.id
   order by enf.nom, e.titre, sea.seance;
$$;

revoke all on function public.mes_proches_suivis() from public, anon;
revoke all on function public.devenir_referent(uuid) from public, anon;
revoke all on function public.ajouter_referent(uuid, text, text) from public, anon;
revoke all on function public.retirer_referent(uuid, uuid) from public, anon;
revoke all on function public.personnes_suivies() from public, anon;
revoke all on function public.ecrire_rapport(uuid, text, text, text, text, date, text, uuid) from public, anon;
revoke all on function public.marquer_rapports_vus() from public, anon;
revoke all on function public.suivi_enfants() from public, anon;
grant execute on function public.mes_proches_suivis(), public.devenir_referent(uuid), public.ajouter_referent(uuid, text, text),
  public.retirer_referent(uuid, uuid), public.personnes_suivies(), public.ecrire_rapport(uuid, text, text, text, text, date, text, uuid),
  public.marquer_rapports_vus(), public.suivi_enfants() to authenticated;
grant select on public.suivi_referents, public.rapports_suivi to authenticated;
