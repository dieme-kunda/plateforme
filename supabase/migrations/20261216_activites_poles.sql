-- Activités des pôles : chaque pôle crée ses sorties, cours, ateliers et événements,
-- avec photo, lien de paiement, inscriptions, liste des participants, contacts d'urgence
-- et messages aux inscrits. Chaque pôle a sa couleur.

alter table poles add column if not exists couleur text;
update poles set couleur = c.v from (values
  ('juridique','#2E4A7D'), ('finances','#7A5D40'), ('solidarite','#A3473A'), ('culture','#8A6A1F'),
  ('education','#2F6B5A'), ('communication','#5B4A86'), ('entrepreneuriat','#9A5B2B'), ('village','#4E6B2F')) as c(k, v)
where poles.id = c.k and poles.couleur is null;

alter table evenements
  add column if not exists pole_id text references poles(id) on delete set null,
  add column if not exists type text not null default 'evenement' check (type in ('evenement','sortie','cours','atelier','reunion')),
  add column if not exists statut text not null default 'publie' check (statut in ('brouillon','publie','annule')),
  add column if not exists photo_url text check (char_length(photo_url) <= 500),
  add column if not exists lien_paiement text check (lien_paiement is null or lien_paiement ~* '^https://'),
  add column if not exists lien_visio text check (lien_visio is null or lien_visio ~* '^https://'),
  add column if not exists rendez_vous text check (char_length(rendez_vous) <= 300),
  add column if not exists a_apporter text check (char_length(a_apporter) <= 500),
  add column if not exists infos_participants text check (char_length(infos_participants) <= 3000),
  add column if not exists seances jsonb not null default '[]'::jsonb,
  add column if not exists public_cible text check (char_length(public_cible) <= 120),
  add column if not exists age_min int, add column if not exists age_max int,
  add column if not exists organisateur_id uuid references profils(id) on delete set null,
  add column if not exists cree_par uuid references profils(id) on delete set null,
  add column if not exists updated_at timestamptz default now();

alter table inscriptions
  add column if not exists contact_urgence_nom text check (char_length(contact_urgence_nom) <= 80),
  add column if not exists contact_urgence_tel text check (char_length(contact_urgence_tel) <= 30),
  add column if not exists remarque text check (char_length(remarque) <= 300),
  add column if not exists paye_le timestamptz,
  add column if not exists paye_note text check (char_length(paye_note) <= 120),
  add column if not exists annulee_le timestamptz;

-- Qui gère une activité : le bureau, ou un membre de son pôle (hors jeune relève)
create or replace function peut_gerer_evenement(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement() or exists(select 1 from evenements x join pole_membres m on m.pole_id = x.pole_id
     where x.id = e and m.profil_id = auth.uid() and m.fonction <> 'jeune_releve');
$$;
create or replace function peut_creer_pour_pole(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement() or (p is not null and exists(select 1 from pole_membres m
     where m.pole_id = p and m.profil_id = auth.uid() and m.fonction <> 'jeune_releve'));
$$;

-- Publication : responsable/adjoint du pôle ou bureau ; un chargé de mission prépare un brouillon
create or replace function _evenements_controle() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then new.cree_par := coalesce(new.cree_par, auth.uid()); end if;
  if new.slug is null or btrim(new.slug) = '' then
    new.slug := left(regexp_replace(lower(extensions.unaccent(coalesce(new.titre,'activite'))), '[^a-z0-9]+', '-', 'g'), 50)
                || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 5);
  end if;
  if auth.uid() is not null and not est_gouvernement()
     and new.statut = 'publie' and (tg_op = 'INSERT' or old.statut is distinct from 'publie')
     and not dirige_le_pole(new.pole_id) then
    raise exception 'Seuls le responsable ou l''adjoint du pôle publient une activité. Enregistrez-la en brouillon.';
  end if;
  return new;
end $$;
drop trigger if exists evenements_controle on evenements;
create trigger evenements_controle before insert or update on evenements for each row execute function _evenements_controle();

drop policy if exists r_evenements on evenements;
create policy r_evenements on evenements for select using (
  (statut <> 'brouillon' and (public or a_signe_charte())) or est_gouvernement() or peut_creer_pour_pole(pole_id));
drop policy if exists w_evenements on evenements;
create policy w_evenements on evenements for all using (est_gouvernement() or peut_creer_pour_pole(pole_id))
  with check (est_gouvernement() or peut_creer_pour_pole(pole_id));

drop policy if exists r_inscriptions on inscriptions;
create policy r_inscriptions on inscriptions for select using (profil_id = auth.uid() or peut_pointer() or peut_gerer_evenement(evenement_id));
drop policy if exists w_inscriptions on inscriptions;
create policy w_inscriptions on inscriptions for all using (est_gouvernement() or peut_gerer_evenement(evenement_id))
  with check (est_gouvernement() or peut_gerer_evenement(evenement_id));

-- Messages de l'organisateur aux inscrits
create table if not exists evenement_messages (
  id uuid primary key default gen_random_uuid(),
  evenement_id uuid not null references evenements(id) on delete cascade,
  texte text not null check (char_length(texte) between 1 and 2000),
  important boolean not null default false,
  cree_par uuid references profils(id) on delete set null default auth.uid(),
  created_at timestamptz default now()
);
alter table evenement_messages enable row level security;
drop policy if exists r_ev_messages on evenement_messages;
create policy r_ev_messages on evenement_messages for select using (
  peut_gerer_evenement(evenement_id)
  or exists(select 1 from inscriptions i where i.evenement_id = evenement_messages.evenement_id and i.profil_id = auth.uid() and i.annulee_le is null));
drop policy if exists w_ev_messages on evenement_messages;
create policy w_ev_messages on evenement_messages for insert with check (peut_gerer_evenement(evenement_id));
drop policy if exists d_ev_messages on evenement_messages;
create policy d_ev_messages on evenement_messages for delete using (peut_gerer_evenement(evenement_id));
grant select, insert, delete on evenement_messages to authenticated;

-- Inscription d'un membre connecté (1 toucher, fiche pré-remplie) avec contact d'urgence
create or replace function inscrire_activite(p_evenement uuid, p_nb int default 1, p_urgence_nom text default null,
                                             p_urgence_tel text default null, p_remarque text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare ev evenements; pr profils; r inscriptions; total int; px numeric;
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour vous inscrire.'; end if;
  select * into ev from evenements where id = p_evenement;
  if ev.id is null or ev.statut <> 'publie' then raise exception 'Activité introuvable.'; end if;
  if not ev.inscriptions_ouvertes then raise exception 'Les inscriptions sont closes.'; end if;
  if (not ev.public or ev.reserve_porteurs) and not porte_la_carte() then
    raise exception 'Activité réservée aux porteurs de la carte : activez la vôtre pour vous inscrire.';
  end if;
  select * into pr from profils where id = auth.uid();
  select * into r from inscriptions where evenement_id = ev.id and profil_id = auth.uid();
  if r.id is not null and r.annulee_le is null then
    return jsonb_build_object('code', r.code, 'deja', true, 'prix', r.prix_applique, 'lien_paiement', ev.lien_paiement);
  end if;
  select coalesce(sum(nb_personnes),0) into total from inscriptions where evenement_id = ev.id and annulee_le is null;
  if ev.capacite is not null and total + greatest(coalesce(p_nb,1),1) > ev.capacite then
    raise exception 'Complet : plus de places disponibles.';
  end if;
  px := case when ev.prix_carte is null then 0
             when paie_prix_cotisant(auth.uid()) then coalesce(ev.prix_cotisant, ev.prix_carte) else ev.prix_carte end;
  if r.id is not null then
    update inscriptions set annulee_le = null, nb_personnes = greatest(coalesce(p_nb,1),1), prix_applique = px,
           contact_urgence_nom = nullif(btrim(p_urgence_nom),''), contact_urgence_tel = nullif(btrim(p_urgence_tel),''),
           remarque = nullif(btrim(p_remarque),'') where id = r.id returning * into r;
  else
    insert into inscriptions(evenement_id, profil_id, nom, telephone, email, nb_personnes, prix_applique,
                             contact_urgence_nom, contact_urgence_tel, remarque)
    values (ev.id, auth.uid(), trim(coalesce(pr.prenom,'') || ' ' || coalesce(pr.nom,'')), pr.telephone, pr.email,
            greatest(coalesce(p_nb,1),1), px, nullif(btrim(p_urgence_nom),''), nullif(btrim(p_urgence_tel),''), nullif(btrim(p_remarque),''))
    returning * into r;
  end if;
  return jsonb_build_object('code', r.code, 'deja', false, 'prix', px, 'lien_paiement', ev.lien_paiement);
end $$;

create or replace function annuler_inscription(p_evenement uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update inscriptions set annulee_le = now() where evenement_id = p_evenement and profil_id = auth.uid() and pointe_le is null;
end $$;

-- Liste des participants pour l'organisateur (avec contacts d'urgence)
create or replace function participants(p_evenement uuid)
returns table(id uuid, nom text, telephone text, email text, nb_personnes int, prix numeric, paye_le timestamptz,
              pointe_le timestamptz, contact_urgence_nom text, contact_urgence_tel text, remarque text,
              membre boolean, carte_active boolean, inscrit_le timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not peut_gerer_evenement(p_evenement) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  return query
    select i.id, i.nom, i.telephone, i.email, i.nb_personnes, i.prix_applique, i.paye_le, i.pointe_le,
           i.contact_urgence_nom, i.contact_urgence_tel, i.remarque, i.profil_id is not null,
           case when i.profil_id is null then false else carte_valide(i.profil_id) end, i.created_at
      from inscriptions i where i.evenement_id = p_evenement and i.annulee_le is null
     order by i.created_at;
end $$;

revoke all on function peut_gerer_evenement(uuid), peut_creer_pour_pole(text), inscrire_activite(uuid,int,text,text,text),
  annuler_inscription(uuid), participants(uuid) from public, anon;
grant execute on function peut_gerer_evenement(uuid), peut_creer_pour_pole(text), inscrire_activite(uuid,int,text,text,text),
  annuler_inscription(uuid), participants(uuid) to authenticated;

-- Photos des activités : dossier public en lecture ; dépôt par le bureau et les membres de pôle (5 Mo, images)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('medias', 'medias', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists medias_lecture on storage.objects;
create policy medias_lecture on storage.objects for select using (bucket_id = 'medias');
drop policy if exists medias_depot on storage.objects;
create policy medias_depot on storage.objects for insert to authenticated with check (
  bucket_id = 'medias' and (public.est_gouvernement() or exists(select 1 from public.pole_membres m where m.profil_id = auth.uid() and m.fonction <> 'jeune_releve')));
drop policy if exists medias_suppr on storage.objects;
create policy medias_suppr on storage.objects for delete to authenticated using (bucket_id = 'medias' and owner = auth.uid());
