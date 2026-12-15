-- =====================================================================
--  DIÉMÉ KUNDA — Base de données de la plateforme (site, appli, back-office)
--  Version 2 — alignée sur le cahier des charges V2
--  À exécuter une seule fois sur une base vide, puis seed.sql
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Types ----------
do $$ begin
  create type lien_famille as enum ('pere','mere_asseumpoul','mariage','ami');
  -- La formule n'est pas un rôle : elle fixe les prix, pas les droits
  create type formule_adhesion as enum ('carte_seule','cotisant','senior');
  create type statut_carte as enum ('sans_carte','active','expiree','suspendue');
  create type role_plateforme as enum ('membre','gouvernement','admin');
  create type fonction_pole as enum ('responsable','adjoint','charge_mission','jeune_releve');
  create type type_canal as enum ('annonces','pole','groupe','prive');
  create type statut_demande as enum ('nouvelle','prise_en_charge','en_cours','resolue','close');
  create type type_action as enum ('aucune','inscription','paiement','formulaire','presence','lien');
  create type objet_paiement as enum ('carte','cotisation_mensuelle','cotisation_senior','evenement','service','don','cagnotte');
  create type moyen_paiement as enum ('especes','helloasso','prelevement','virement','cheque');
exception when duplicate_object then null; end $$;

-- ---------- Réglages ----------
create table if not exists reglages (
  cle text primary key,
  valeur text,
  libelle text,
  updated_at timestamptz default now()
);

-- ---------- Pôles et services ----------
create table if not exists poles (
  id text primary key,
  nom text not null,
  mission text,
  ordre int default 0,
  actif boolean default true
);

create table if not exists services (
  id text primary key,
  nom text not null,
  description text,
  pole_id text references poles(id),
  confidentiel boolean default false,   -- santé : invisible du bureau (catégorie et statut seulement)
  ordre int default 0
);

-- ---------- Grille des prix (règle de prix unique) ----------
create table if not exists tarifs (
  id text primary key,                  -- sortie, cours_soir…
  libelle text not null,
  unite text,                           -- « la séance », « la sortie »
  prix_carte numeric(8,2) not null,     -- porteur de la carte seule : prix plein
  prix_cotisant numeric(8,2) not null,  -- cotisation mensuelle ou senior à jour
  pole_id text references poles(id),
  actif boolean default true,
  ordre int default 0
);

-- ---------- Profils (un par compte) ----------
create sequence if not exists numero_membre_seq start 1;

create table if not exists profils (
  id uuid primary key references auth.users(id) on delete cascade,
  numero_membre text unique,
  email text,
  telephone text,
  prenom text,
  nom text,
  date_naissance date,
  ville text,
  pays text default 'France',
  village text,
  lien lien_famille,
  parrain text,                         -- obligatoire pour un « ami de la maison »
  pere text,
  mere text,
  annee_arrivee_parents int,
  langues text,
  competences text,
  disponibilites text,
  foyer_parent_id uuid references profils(id) on delete set null,  -- enfant mineur rattaché au foyer d'un parent
  -- Carte et formule (gérées par la trésorerie)
  formule formule_adhesion default 'carte_seule',
  formule_souhaitee formule_adhesion,   -- choix du membre à l'étape 5, appliqué au paiement
  declare_senior boolean default false, -- « j'ai plus de 60 ans et je suis à la retraite »
  statut statut_carte default 'sans_carte',
  carte_valide_jusquau date,
  cotisation_a_jour_jusquau date,
  carte_jeton uuid default gen_random_uuid() unique,
  -- Rôles
  role role_plateforme default 'membre',
  intervenant boolean default false,
  benevole boolean default false,
  -- Charte et consentements (jamais pré-cochés)
  charte_signee_le timestamptz,
  charte_signature text,
  consentement_rgpd boolean default false,
  consentement_image boolean default false,
  visible_annuaire boolean default false,
  consentement_nouvelles boolean default false,
  saisie_aidee_par uuid references profils(id) on delete set null,  -- mode accompagné
  fiche_complete boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists pole_membres (
  pole_id text references poles(id) on delete cascade,
  profil_id uuid references profils(id) on delete cascade,
  fonction fonction_pole default 'charge_mission',
  primary key (pole_id, profil_id)
);

-- ---------- Messagerie ----------
create table if not exists canaux (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  description text,
  type type_canal not null default 'groupe',
  pole_id text references poles(id) on delete set null,
  ouvert_a_tous boolean default false,  -- tous les porteurs de la carte
  lecture_seule boolean default false,  -- seul le gouvernement écrit
  ordre int default 100,
  created_at timestamptz default now()
);

create table if not exists canal_membres (
  canal_id uuid references canaux(id) on delete cascade,
  profil_id uuid references profils(id) on delete cascade,
  lu_jusquau timestamptz default now(),
  primary key (canal_id, profil_id)
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  canal_id uuid not null references canaux(id) on delete cascade,
  auteur_id uuid references profils(id) on delete set null,
  auteur_nom text,
  contenu text not null check (char_length(contenu) between 1 and 4000),
  created_at timestamptz default now()
);
create index if not exists messages_canal_idx on messages(canal_id, created_at desc);

-- ---------- Événements, publications, inscriptions ----------
create table if not exists evenements (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  titre text not null,
  accroche text,
  description text,
  lieu text,
  adresse text,
  debut timestamptz not null,
  fin timestamptz,
  capacite int,
  tarif text,                           -- libellé affiché (« Entrée libre »)
  prix_carte numeric(8,2),              -- vide = gratuit
  prix_cotisant numeric(8,2),
  reserve_porteurs boolean default false, -- réservé aux porteurs de la carte
  public boolean default true,
  inscriptions_ouvertes boolean default true,
  created_at timestamptz default now()
);

create table if not exists publications (
  id uuid primary key default gen_random_uuid(),
  titre text not null,
  resume text,
  contenu text,
  public boolean default true,
  publie boolean default false,
  publie_le timestamptz,
  pole_id text references poles(id) on delete set null,
  action type_action default 'aucune',
  action_libelle text,
  action_url text,
  evenement_id uuid references evenements(id) on delete set null,
  auteur_id uuid references profils(id) on delete set null,
  created_at timestamptz default now()
);

create table if not exists inscriptions (
  id uuid primary key default gen_random_uuid(),
  evenement_id uuid not null references evenements(id) on delete cascade,
  profil_id uuid references profils(id) on delete set null,
  nom text not null,
  telephone text,
  email text,
  nb_personnes int default 1 check (nb_personnes between 1 and 20),
  prix_applique numeric(8,2),
  code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)),
  pointe_le timestamptz,
  pointe_par uuid references profils(id),
  created_at timestamptz default now(),
  unique (evenement_id, profil_id)
);

-- ---------- Registre des paiements (reçus numérotés) ----------
create sequence if not exists numero_recu_seq start 1;

create table if not exists paiements (
  id uuid primary key default gen_random_uuid(),
  numero_recu text unique not null,
  profil_id uuid references profils(id) on delete set null,
  payeur_nom text,
  objet objet_paiement not null,
  montant numeric(8,2) not null check (montant >= 0),
  moyen moyen_paiement not null,
  note text,
  encaisse_par uuid references profils(id) on delete set null,
  depose_en_banque_le date,             -- espèces : vide = « en attente de dépôt »
  created_at timestamptz default now()
);

-- ---------- Demandes d'accompagnement ----------
create table if not exists demandes (
  id uuid primary key default gen_random_uuid(),
  auteur_id uuid not null references profils(id) on delete cascade,
  service_id text references services(id),
  pole_id text references poles(id),
  sante boolean default false,
  objet text not null,
  description text,
  urgente boolean default false,
  statut statut_demande default 'nouvelle',
  referent_id uuid references profils(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists demande_messages (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references demandes(id) on delete cascade,
  auteur_id uuid references profils(id) on delete set null,
  auteur_nom text,
  contenu text not null,
  interne boolean default false,
  created_at timestamptz default now()
);

-- ---------- Journal ----------
create table if not exists journal (
  id bigserial primary key,
  le timestamptz default now(),
  acteur_id uuid,
  acteur_nom text,
  action text,
  objet text,
  objet_id text,
  details jsonb
);

-- =====================================================================
--  Fonctions utilitaires
-- =====================================================================
create or replace function est_gouvernement() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profils where id = auth.uid() and role in ('gouvernement','admin'));
$$;

create or replace function est_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profils where id = auth.uid() and role = 'admin');
$$;

create or replace function a_signe_charte() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profils where id = auth.uid() and charte_signee_le is not null);
$$;

create or replace function est_du_pole(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from pole_membres where profil_id = auth.uid() and pole_id = p);
$$;

create or replace function dirige_le_pole(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from pole_membres where profil_id = auth.uid() and pole_id = p
                and fonction in ('responsable','adjoint'));
$$;

create or replace function est_mineur(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select date_naissance > current_date - interval '18 years' from profils where id = p), false);
$$;

-- Carte valide : active et dans les 12 mois + 15 jours de grâce ; un mineur est couvert par la carte de son parent
create or replace function carte_valide(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from profils x
     where x.statut = 'active' and x.carte_valide_jusquau + 15 >= current_date
       and (x.id = p or (x.id = (select foyer_parent_id from profils where id = p) and est_mineur(p))));
$$;

create or replace function porte_la_carte() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and carte_valide(auth.uid());
$$;

-- Prix cotisant : cotisation à jour ; pour un cotisant mensuel, aussi ses enfants mineurs ; pour un senior, lui seul
create or replace function paie_prix_cotisant(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select carte_valide(p) and exists(
    select 1 from profils x
     where x.formule in ('cotisant','senior') and x.cotisation_a_jour_jusquau >= current_date
       and (x.id = p or (x.formule = 'cotisant' and x.id = (select foyer_parent_id from profils where id = p) and est_mineur(p))));
$$;

create or replace function peut_pointer() returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement()
      or exists(select 1 from profils where id = auth.uid() and benevole)
      or exists(select 1 from pole_membres where profil_id = auth.uid() and fonction in ('responsable','adjoint'));
$$;

create or replace function peut_lire_canal(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement()
      or exists(select 1 from canaux where id = c and type = 'annonces' and a_signe_charte())
      or exists(select 1 from canaux where id = c and ouvert_a_tous and a_signe_charte() and porte_la_carte())
      or exists(select 1 from canal_membres where canal_id = c and profil_id = auth.uid())
      or exists(select 1 from canaux k join pole_membres pm on pm.pole_id = k.pole_id
                where k.id = c and pm.profil_id = auth.uid());
$$;

create or replace function nom_affiche(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(coalesce(prenom,'') || ' ' || coalesce(nom,'')), ''), 'Membre') from profils where id = p;
$$;

-- Nouveau compte → profil automatique
create or replace function creer_profil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profils (id, email, telephone) values (new.id, new.email, new.phone) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function creer_profil();

-- Un membre ne modifie ni son rôle, ni sa carte, ni sa formule, ni son numéro
create or replace function proteger_profil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('dk.systeme', true) = '1' then new.updated_at := now(); return new; end if;
  if auth.uid() is not null and not est_gouvernement() then
    new.role := old.role; new.statut := old.statut; new.formule := old.formule;
    new.carte_valide_jusquau := old.carte_valide_jusquau; new.cotisation_a_jour_jusquau := old.cotisation_a_jour_jusquau;
    new.intervenant := old.intervenant; new.benevole := old.benevole;
    new.numero_membre := old.numero_membre; new.carte_jeton := old.carte_jeton;
    new.charte_signee_le := old.charte_signee_le; new.charte_signature := old.charte_signature;
    new.foyer_parent_id := old.foyer_parent_id; new.saisie_aidee_par := old.saisie_aidee_par;
  end if;
  if auth.uid() is not null and not est_admin() and new.role is distinct from old.role then
    new.role := old.role;  -- seul un administrateur nomme au gouvernement
  end if;
  if auth.uid() is not null and not est_admin() and new.statut = 'suspendue' and old.statut is distinct from 'suspendue'
     and not est_gouvernement() then
    new.statut := old.statut;
  end if;
  if new.lien = 'ami' and coalesce(trim(new.parrain),'') = '' and new.fiche_complete then
    raise exception 'Un ami de la maison doit indiquer qui le présente.';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists profils_proteger on profils;
create trigger profils_proteger before update on profils
  for each row execute function proteger_profil();

-- Signature de la charte (première étape obligatoire)
create or replace function signer_charte(signature text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if signature is null or length(signature) < 200 then raise exception 'Signature manquante'; end if;
  perform set_config('dk.systeme', '1', true);
  update profils set charte_signee_le = now(), charte_signature = signature,
         numero_membre = coalesce(numero_membre,
           'DK-' || to_char(now(),'YYYY') || '-' || lpad(nextval('numero_membre_seq')::text, 4, '0'))
   where id = auth.uid();
  perform set_config('dk.systeme', '0', true);
  insert into journal(acteur_id, acteur_nom, action, objet, objet_id)
  values (auth.uid(), nom_affiche(auth.uid()), 'a signé la charte', 'profil', auth.uid()::text);
end $$;

-- Encaissement (espèces au forum, ou saisie d'un paiement) : reçu numéroté, carte activée tout de suite
create or replace function encaisser(p_profil uuid, p_objet objet_paiement, p_montant numeric,
                                     p_moyen moyen_paiement, p_note text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare num text; prof profils;
begin
  if not est_gouvernement() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  if p_montant is null or p_montant < 0 then raise exception 'Montant invalide'; end if;
  select * into prof from profils where id = p_profil;
  if p_profil is not null and prof.id is null then raise exception 'Membre introuvable'; end if;
  num := 'R-' || to_char(now(),'YYYY') || '-' || lpad(nextval('numero_recu_seq')::text, 5, '0');
  insert into paiements(numero_recu, profil_id, payeur_nom, objet, montant, moyen, note, encaisse_par,
                        depose_en_banque_le)
  values (num, p_profil, case when p_profil is null then p_note else nom_affiche(p_profil) end,
          p_objet, p_montant, p_moyen, p_note, auth.uid(),
          case when p_moyen = 'especes' then null else current_date end);
  perform set_config('dk.systeme', '1', true);
  if p_objet = 'carte' then
    update profils set statut = 'active', carte_valide_jusquau = (current_date + interval '12 months')::date,
           formule = coalesce(formule_souhaitee, formule, 'carte_seule')
     where id = p_profil;
  elsif p_objet in ('cotisation_mensuelle','cotisation_senior') then
    update profils set formule = case p_objet when 'cotisation_senior' then 'senior'::formule_adhesion else 'cotisant'::formule_adhesion end,
           cotisation_a_jour_jusquau = (greatest(coalesce(cotisation_a_jour_jusquau, current_date), current_date) + interval '1 month')::date
     where id = p_profil;
  end if;
  perform set_config('dk.systeme', '0', true);
  return num;
end $$;

create or replace function marquer_depose(p_ids uuid[], p_date date default current_date) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not est_gouvernement() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  update paiements set depose_en_banque_le = p_date where id = any(p_ids) and depose_en_banque_le is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Prix d'un service pour le membre connecté (prix plein, prix appliqué, économie)
create or replace function mon_prix(p_tarif text)
returns table(prix numeric, prix_plein numeric, economie numeric, formule text)
language sql stable security definer set search_path = public as $$
  select case when paie_prix_cotisant(auth.uid()) then t.prix_cotisant else t.prix_carte end,
         t.prix_carte,
         case when paie_prix_cotisant(auth.uid()) then t.prix_carte - t.prix_cotisant else 0 end,
         case when paie_prix_cotisant(auth.uid()) then 'cotisant' when porte_la_carte() then 'carte_seule' else 'sans_carte' end
    from tarifs t where t.id = p_tarif and t.actif;
$$;

-- Auteur des messages renseigné automatiquement
create or replace function message_auteur() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.auteur_id := auth.uid();
  new.auteur_nom := nom_affiche(auth.uid());
  return new;
end $$;
drop trigger if exists messages_auteur on messages;
create trigger messages_auteur before insert on messages for each row execute function message_auteur();
drop trigger if exists demande_messages_auteur on demande_messages;
create trigger demande_messages_auteur before insert on demande_messages for each row execute function message_auteur();

-- Demande → pôle du service ; santé marquée confidentielle
create or replace function router_demande() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.auteur_id := coalesce(auth.uid(), new.auteur_id);
    select pole_id, confidentiel into new.pole_id, new.sante from services where id = new.service_id;
    new.sante := coalesce(new.sante, false);
    new.statut := 'nouvelle'; new.referent_id := null;
  else
    new.auteur_id := old.auteur_id; new.sante := old.sante; new.objet := old.objet; new.description := old.description;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists demandes_router on demandes;
create trigger demandes_router before insert or update on demandes for each row execute function router_demande();

-- Qui voit une demande : son auteur ; le pôle qui la traite et le bureau ; pour la santé, seulement le référent et la direction du pôle
create or replace function peut_voir_demande(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from demandes x where x.id = d and (
      x.auteur_id = auth.uid()
   or (x.sante and (x.referent_id = auth.uid() or dirige_le_pole(x.pole_id)))
   or (not x.sante and (est_du_pole(x.pole_id) or est_gouvernement()))));
$$;

create or replace function traite_demande(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid() and (
      (x.sante and (x.referent_id = auth.uid() or dirige_le_pole(x.pole_id)))
   or (not x.sante and (est_du_pole(x.pole_id) or est_gouvernement()))));
$$;

-- Vue du bureau sur toutes les demandes : pour la santé, catégorie et statut seulement
create or replace function suivi_demandes()
returns table(id uuid, service text, pole text, statut statut_demande, sante boolean, urgente boolean,
              objet text, created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au bureau'; end if;
  return query
    select d.id, s.nom, p.nom, d.statut, d.sante, d.urgente,
           case when d.sante then null else d.objet end, d.created_at, d.updated_at
      from demandes d left join services s on s.id = d.service_id left join poles p on p.id = d.pole_id
     order by d.created_at desc;
end $$;

-- Conversation privée entre deux porteurs de la carte ; jamais entre un mineur et un adulte
create or replace function ouvrir_conversation(autre uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Charte non signée'; end if;
  if not porte_la_carte() then raise exception 'La messagerie est réservée aux porteurs de la carte'; end if;
  if autre = auth.uid() then raise exception 'Conversation impossible'; end if;
  if est_mineur(auth.uid()) <> est_mineur(autre) then raise exception 'Conversation impossible'; end if;
  select k.id into c from canaux k
    join canal_membres a on a.canal_id = k.id and a.profil_id = auth.uid()
    join canal_membres b on b.canal_id = k.id and b.profil_id = autre
   where k.type = 'prive' limit 1;
  if c is null then
    insert into canaux(nom, type) values (nom_affiche(auth.uid()) || ' · ' || nom_affiche(autre), 'prive') returning id into c;
    insert into canal_membres(canal_id, profil_id) values (c, auth.uid()), (c, autre);
  end if;
  return c;
end $$;

-- Annuaire : porteurs de la carte qui l'ont accepté ; ni mineurs, ni visible par un mineur
create or replace function annuaire()
returns table(id uuid, prenom text, nom text, ville text, village text, competences text)
language sql stable security definer set search_path = public as $$
  select p.id, p.prenom, p.nom, p.ville, p.village, p.competences from profils p
   where (est_gouvernement() or (porte_la_carte() and not est_mineur(auth.uid())))
     and p.charte_signee_le is not null and not est_mineur(p.id)
     and (p.visible_annuaire or est_gouvernement()) and p.id <> auth.uid()
   order by p.nom, p.prenom;
$$;

-- Inscription à un événement (membre connecté OU visiteur sans compte pour un événement ouvert)
create or replace function inscrire_evenement(ev_slug text, p_nom text, p_tel text, p_email text, p_nb int)
returns text
language plpgsql security definer set search_path = public as $$
declare ev evenements; r inscriptions; total int; px numeric;
begin
  select * into ev from evenements where slug = ev_slug;
  if ev.id is null then raise exception 'Événement introuvable'; end if;
  if not ev.inscriptions_ouvertes then raise exception 'Les inscriptions sont closes'; end if;
  if (not ev.public or ev.reserve_porteurs) and not porte_la_carte() then
    raise exception 'Événement réservé aux porteurs de la carte';
  end if;
  if coalesce(trim(p_nom),'') = '' then raise exception 'Le nom est obligatoire'; end if;
  if auth.uid() is not null then
    select * into r from inscriptions where evenement_id = ev.id and profil_id = auth.uid();
    if r.id is not null then return r.code; end if;
  end if;
  select coalesce(sum(nb_personnes),0) into total from inscriptions where evenement_id = ev.id;
  if ev.capacite is not null and total + greatest(coalesce(p_nb,1),1) > ev.capacite then
    raise exception 'Complet : plus de places disponibles';
  end if;
  px := case when ev.prix_carte is null then 0
             when auth.uid() is not null and paie_prix_cotisant(auth.uid()) then coalesce(ev.prix_cotisant, ev.prix_carte)
             else ev.prix_carte end;
  insert into inscriptions(evenement_id, profil_id, nom, telephone, email, nb_personnes, prix_applique)
  values (ev.id, auth.uid(), trim(p_nom), p_tel, p_email, greatest(coalesce(p_nb,1),1), px)
  returning * into r;
  return r.code;
end $$;

-- Pointage à l'entrée : code d'inscription OU QR d'une carte de membre
create or replace function pointer(ev uuid, valeur text)
returns table(ok boolean, message text, nom text, deja boolean)
language plpgsql security definer set search_path = public as $$
declare r inscriptions; p profils; jeton text;
begin
  if not peut_pointer() then raise exception 'Réservé à l''équipe d''accueil'; end if;
  valeur := trim(valeur);
  if valeur ~* '/verif/[0-9a-f-]{36}' then
    jeton := substring(valeur from '([0-9a-fA-F-]{36})');
    select * into p from profils where carte_jeton::text = lower(jeton);
    if p.id is null then return query select false, 'Carte inconnue', null::text, false; return; end if;
    select * into r from inscriptions where evenement_id = ev and profil_id = p.id;
    if r.id is null then
      insert into inscriptions(evenement_id, profil_id, nom, telephone, email)
      values (ev, p.id, nom_affiche(p.id), p.telephone, p.email) returning * into r;
    end if;
  else
    valeur := upper(regexp_replace(valeur, '^.*[/=]', ''));
    select * into r from inscriptions where evenement_id = ev and code = valeur;
    if r.id is null then return query select false, 'Code inconnu pour cet événement', null::text, false; return; end if;
  end if;
  if r.pointe_le is not null then
    return query select true, 'Déjà pointé à ' || to_char(r.pointe_le at time zone 'Europe/Paris','HH24:MI'), r.nom, true; return;
  end if;
  update inscriptions set pointe_le = now(), pointe_par = auth.uid() where id = r.id;
  return query select true, 'Bienvenue !', r.nom || case when r.nb_personnes > 1 then ' (+' || (r.nb_personnes-1) || ')' else '' end, false;
end $$;

-- Vérification publique d'une carte : « valide » ou « non valide », avec le prénom
create or replace function verifier_carte(jeton uuid)
returns table(prenom text, valide boolean)
language sql stable security definer set search_path = public as $$
  select p.prenom, carte_valide(p.id) from profils p where p.carte_jeton = jeton;
$$;

-- Vérification par l'équipe autorisée : la formule en plus
create or replace function carte_equipe(jeton uuid)
returns table(prenom text, nom text, numero text, statut statut_carte, valide boolean, formule text, valide_jusquau date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not peut_pointer() then raise exception 'Réservé à l''équipe autorisée'; end if;
  return query
    select p.prenom, p.nom, p.numero_membre, p.statut, carte_valide(p.id),
           case when paie_prix_cotisant(p.id) then p.formule::text else 'carte_seule' end,
           p.carte_valide_jusquau
      from profils p where p.carte_jeton = jeton;
end $$;

-- Tableau de bord du bureau (chiffres agrégés)
create or replace function stats_gouvernement() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement'; end if;
  return json_build_object(
    'inscrits', (select count(*) from profils where charte_signee_le is not null),
    'sans_carte', (select count(*) from profils where charte_signee_le is not null and statut = 'sans_carte'),
    'cartes_valides', (select count(*) from profils p where carte_valide(p.id) and p.foyer_parent_id is null),
    'cotisants', (select count(*) from profils where formule = 'cotisant' and cotisation_a_jour_jusquau >= current_date),
    'seniors', (select count(*) from profils where formule = 'senior' and cotisation_a_jour_jusquau >= current_date),
    'demandes_ouvertes', (select count(*) from demandes where statut in ('nouvelle','prise_en_charge','en_cours')),
    'demandes_nouvelles', (select count(*) from demandes where statut = 'nouvelle'),
    'messages_7j', (select count(*) from messages where created_at > now() - interval '7 days'),
    'inscrits_evenements', (select coalesce(sum(i.nb_personnes),0) from inscriptions i join evenements e on e.id = i.evenement_id where e.debut > now() - interval '1 day'),
    'encaisse_mois', (select coalesce(sum(montant),0) from paiements where created_at >= date_trunc('month', now())),
    'especes_a_deposer', (select coalesce(sum(montant),0) from paiements where moyen = 'especes' and depose_en_banque_le is null)
  );
end $$;

-- ---------- Journal automatique (sans le contenu des demandes) ----------
create or replace function journaliser() returns trigger
language plpgsql security definer set search_path = public as $$
declare rid text; lib text; det jsonb;
begin
  rid := coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', '');
  lib := case tg_op when 'INSERT' then 'création' when 'UPDATE' then 'modification' else 'suppression' end;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, to_jsonb(new)->k) into det from jsonb_object_keys(to_jsonb(new)) k
     where to_jsonb(new)->k is distinct from to_jsonb(old)->k
       and k not in ('updated_at','charte_signature')
       and (tg_table_name <> 'demandes' or k in ('statut','referent_id'));
  end if;
  insert into journal(acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), case when auth.uid() is null then 'Système / visiteur' else nom_affiche(auth.uid()) end,
          lib, tg_table_name, rid, det);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['profils','pole_membres','canaux','publications','evenements','inscriptions',
                           'demandes','paiements','tarifs','reglages','poles','services'] loop
    execute format('drop trigger if exists journal_%1$s on %1$s', t);
    execute format('create trigger journal_%1$s after insert or update or delete on %1$s for each row execute function journaliser()', t);
  end loop;
end $$;

-- =====================================================================
--  Droits d'accès (Row Level Security)
-- =====================================================================
alter table reglages enable row level security;
alter table poles enable row level security;
alter table services enable row level security;
alter table tarifs enable row level security;
alter table profils enable row level security;
alter table pole_membres enable row level security;
alter table canaux enable row level security;
alter table canal_membres enable row level security;
alter table messages enable row level security;
alter table publications enable row level security;
alter table evenements enable row level security;
alter table inscriptions enable row level security;
alter table paiements enable row level security;
alter table demandes enable row level security;
alter table demande_messages enable row level security;
alter table journal enable row level security;

-- Informations institutionnelles : lecture publique
drop policy if exists r_reglages on reglages;  create policy r_reglages on reglages for select using (true);
drop policy if exists w_reglages on reglages;  create policy w_reglages on reglages for all using (est_admin()) with check (est_admin());
drop policy if exists r_poles on poles;        create policy r_poles on poles for select using (true);
drop policy if exists w_poles on poles;        create policy w_poles on poles for all using (est_admin()) with check (est_admin());
drop policy if exists r_services on services;  create policy r_services on services for select using (true);
drop policy if exists w_services on services;  create policy w_services on services for all using (est_admin()) with check (est_admin());
drop policy if exists r_tarifs on tarifs;      create policy r_tarifs on tarifs for select using (true);
drop policy if exists w_tarifs on tarifs;      create policy w_tarifs on tarifs for all using (est_gouvernement()) with check (est_gouvernement());

-- Profils : sa fiche, celles des enfants de son foyer ; le bureau voit tout
drop policy if exists r_profils on profils;    create policy r_profils on profils for select using (
  id = auth.uid() or foyer_parent_id = auth.uid() or est_gouvernement());
drop policy if exists u_profils on profils;    create policy u_profils on profils for update using (
  id = auth.uid() or foyer_parent_id = auth.uid() or est_gouvernement());
drop policy if exists d_profils on profils;    create policy d_profils on profils for delete using (est_admin());

drop policy if exists r_pole_membres on pole_membres; create policy r_pole_membres on pole_membres for select using (auth.uid() is not null);
drop policy if exists w_pole_membres on pole_membres; create policy w_pole_membres on pole_membres for all using (est_gouvernement()) with check (est_gouvernement());

-- Canaux et messages
drop policy if exists r_canaux on canaux;      create policy r_canaux on canaux for select using (peut_lire_canal(id));
drop policy if exists w_canaux on canaux;      create policy w_canaux on canaux for all using (est_gouvernement()) with check (est_gouvernement());
drop policy if exists r_canal_membres on canal_membres; create policy r_canal_membres on canal_membres for select using (profil_id = auth.uid() or est_gouvernement());
drop policy if exists u_canal_membres on canal_membres; create policy u_canal_membres on canal_membres for update using (profil_id = auth.uid());
drop policy if exists w_canal_membres on canal_membres; create policy w_canal_membres on canal_membres for all using (est_gouvernement()) with check (est_gouvernement());

drop policy if exists r_messages on messages;  create policy r_messages on messages for select using (peut_lire_canal(canal_id));
drop policy if exists i_messages on messages;  create policy i_messages on messages for insert with check (
  peut_lire_canal(canal_id) and (est_gouvernement() or not exists(select 1 from canaux where id = canal_id and lecture_seule)));
drop policy if exists d_messages on messages;  create policy d_messages on messages for delete using (auteur_id = auth.uid() or est_gouvernement());

-- Publications et événements
drop policy if exists r_publications on publications; create policy r_publications on publications for select using (
  (publie and (public or a_signe_charte())) or est_gouvernement());
drop policy if exists w_publications on publications; create policy w_publications on publications for all using (est_gouvernement()) with check (est_gouvernement());
drop policy if exists r_evenements on evenements;  create policy r_evenements on evenements for select using (public or a_signe_charte() or est_gouvernement());
drop policy if exists w_evenements on evenements;  create policy w_evenements on evenements for all using (est_gouvernement()) with check (est_gouvernement());
drop policy if exists r_inscriptions on inscriptions; create policy r_inscriptions on inscriptions for select using (
  profil_id = auth.uid() or peut_pointer());
drop policy if exists w_inscriptions on inscriptions; create policy w_inscriptions on inscriptions for all using (est_gouvernement()) with check (est_gouvernement());

-- Paiements : chacun ses reçus ; le bureau tout ; écriture par la fonction encaisser() uniquement
drop policy if exists r_paiements on paiements; create policy r_paiements on paiements for select using (
  profil_id = auth.uid() or est_gouvernement());

-- Demandes : cloisonnées par pôle ; santé réservée au référent
drop policy if exists r_demandes on demandes;  create policy r_demandes on demandes for select using (peut_voir_demande(id));
drop policy if exists i_demandes on demandes;  create policy i_demandes on demandes for insert with check (
  auth.uid() is not null and a_signe_charte() and porte_la_carte());
drop policy if exists u_demandes on demandes;  create policy u_demandes on demandes for update using (traite_demande(id));
drop policy if exists r_demande_messages on demande_messages; create policy r_demande_messages on demande_messages for select using (
  traite_demande(demande_id) or (not interne and exists(select 1 from demandes d where d.id = demande_id and d.auteur_id = auth.uid())));
drop policy if exists i_demande_messages on demande_messages; create policy i_demande_messages on demande_messages for insert with check (
  traite_demande(demande_id) or (not interne and exists(select 1 from demandes d where d.id = demande_id and d.auteur_id = auth.uid())));

drop policy if exists r_journal on journal;    create policy r_journal on journal for select using (est_gouvernement());

-- Fonctions appelables
grant execute on function inscrire_evenement(text,text,text,text,int) to anon, authenticated;
grant execute on function verifier_carte(uuid) to anon, authenticated;
revoke execute on function pointer(uuid,text) from anon;
revoke execute on function carte_equipe(uuid) from anon;
revoke execute on function stats_gouvernement() from anon;
revoke execute on function encaisser(uuid,objet_paiement,numeric,moyen_paiement,text) from anon;
revoke execute on function marquer_depose(uuid[],date) from anon;
revoke execute on function suivi_demandes() from anon;

-- Messagerie en temps réel
do $$ begin
  alter publication supabase_realtime add table messages;
exception when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table demande_messages;
exception when others then null; end $$;
