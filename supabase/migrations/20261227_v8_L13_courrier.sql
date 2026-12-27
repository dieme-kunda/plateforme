-- =====================================================================================================
-- V8 · Lot L13 « Courrier avec l'extérieur » (27/12/2026, demande du président de 12 h 40)
--
-- Dans un dossier (ex. DOS-2027-0012), l'équipe écrit par e-mail aux services extérieurs (CAF, préfecture,
-- consulat, mairie, notaire…) et reçoit leurs réponses dans le dossier, avec une notification au référent et à la
-- direction du pôle, une tâche « Lire la réponse de … » et un tri automatique des réponses.
--
--   Envoi     : API transactionnelle Brevo (route Next /api/courrier/envoyer, clé BREVO_API_KEY côté serveur).
--               Expéditeur « Pôle Juridique · Diémé Kunda » <juridique@diemekunda.com> ; Reply-To propre au dossier :
--               dos-2027-0012.<jeton>@reponses.diemekunda.com (jeton aléatoire de 6 caractères : l'adresse d'un autre
--               dossier ne se devine pas) ; objet « [DOS-2027-0012] … ».
--   Réception : « inbound parsing » de Brevo (MX de reponses.diemekunda.com) → webhook /api/courrier/entrant
--               (secret COURRIER_WEBHOOK_SECRET, clé de service) → courrier_recevoir(), réservée à service_role.
--   Tri       : seul le jeton de l'adresse du dossier range tout seul (jamais un dossier de santé). Sinon « Courrier à
--               trier » du pôle, avec le dossier suggéré (n° DOS dans l'objet ou le corps, puis expéditeur déjà en contact
--               avec UN SEUL dossier ouvert) ; un dossier de santé passe par « Courrier à trier » de Solidarité.
--               (vérification 2 du 27/12 : le n° DOS et l'adresse From se falsifient).
--
-- Règles : RLS stricte, aucune table lisible directement, aucun accès anon, search_path fixé ; le gouvernement ne lit
-- jamais ces échanges (seuls le référent en poste et la direction du pôle) ; santé : seulement le pôle Solidarité ;
-- accord de la famille obligatoire pour écrire à l'extérieur (partage avec les pôles, accord noté sur une tâche
-- « appeler l'organisme », ou accord noté par l'équipe dans le dossier) ; aucun RIB, n° de sécurité sociale ni mot de
-- passe dans un mail sortant (_message_interdit, _numero_sensible) ; pièces reçues dans le rangement privé « courrier »,
-- lues seulement par ceux qui voient les pièces du dossier (voit_pieces, côté équipe) ; journal « courrier envoyé /
-- reçu » sans contenu ni adresse.
--
-- Ordre d'application : U → L0 → L1 → L4 → L2 → L2b → L3 → L6 → L12 → données des portraits (non versionné) → **L13**. Une transaction, rejouable.
-- À la fin : CONTRÔLES et RETOUR ARRIÈRE.
-- =====================================================================================================
begin;

-- ===================================================================================== §0 Rangement privé
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('courrier', 'courrier', false, 10485760,
            array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
                  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                  'application/vnd.oasis.opendocument.text', 'text/plain'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  else   -- copie locale sans ces colonnes
    insert into storage.buckets (id, name, public) values ('courrier', 'courrier', false) on conflict (id) do update set public = false;
  end if;
end $$;

-- ===================================================================================== §1 Réglages (aucun secret)
insert into public.reglages (cle, valeur, libelle) values
  ('courrier_domaine_reponses', 'reponses.diemekunda.com', 'Courrier extérieur : sous-domaine de réception (MX vers Brevo)'),
  ('courrier_domaine_envoi', 'diemekunda.com', 'Courrier extérieur : domaine des expéditeurs (authentifié chez Brevo)'),
  ('courrier_pole_defaut', 'juridique', 'Courrier extérieur : pôle qui trie un e-mail adressé à une adresse inconnue'),
  ('courrier_spam_max', '5', 'Courrier extérieur : score de spam (Brevo, rspamd) à partir duquel un e-mail est refusé')
on conflict (cle) do nothing;

-- ===================================================================================== §2 Tables
-- Carnet des contacts extérieurs (CAF, préfecture, consulat…). Saisie libre = proposition, validée par la direction.
create table if not exists public.courrier_contacts (
  id          uuid primary key default gen_random_uuid(),
  nom         text not null check (char_length(btrim(nom)) between 2 and 120),
  type        text not null default 'autre' check (type in ('caf','prefecture','consulat','mairie','notaire','france_travail','impots',
                'bailleur','ecole','tribunal','avocat','assurance_maladie','hopital','mdph','autre')),
  email       text not null check (char_length(email) <= 200 and email = lower(email) and email ~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$'),
  pole_id     text references public.poles(id),                    -- null : carnet commun
  statut      text not null default 'propose' check (statut in ('propose','valide','ecarte')),
  propose_par uuid references public.profils(id) on delete set null,
  valide_par  uuid references public.profils(id) on delete set null,
  cree_le     timestamptz not null default now(),
  valide_le   timestamptz
);
create unique index if not exists courrier_contacts_email on public.courrier_contacts (email) where statut <> 'ecarte';

-- Un dossier (demande DOS-) a son adresse de réponse : jeton aléatoire, et l'accord noté par l'équipe s'il y a lieu
create table if not exists public.courrier_dossiers (
  demande_id   uuid primary key references public.demandes(id) on delete cascade,
  jeton        text not null unique check (jeton ~ '^[a-z2-9]{6}$'),
  accord_le    timestamptz,
  accord_par   uuid references public.profils(id) on delete set null,
  accord_moyen text check (accord_moyen in ('telephone','echanges','sur_place','ecrit')),
  cree_le      timestamptz not null default now()
);

-- Messages envoyés et reçus. Rien d'autre que le texte (jamais le HTML brut ni les en-têtes).
create table if not exists public.courrier_messages (
  id          uuid primary key default gen_random_uuid(),
  demande_id  uuid references public.demandes(id) on delete cascade,
  pole_id     text not null references public.poles(id),
  sens        text not null check (sens in ('sortant','entrant')),
  statut      text not null check (statut in ('brouillon','a_envoyer','envoye','echec','recu','a_trier','ecarte')),
  contact_id  uuid references public.courrier_contacts(id) on delete set null,
  service_nom text check (char_length(service_nom) <= 120),
  de_adresse  text check (char_length(de_adresse) <= 200),
  de_nom      text check (char_length(de_nom) <= 120),
  a_adresses  text[] not null default '{}',
  objet       text check (char_length(objet) <= 300),
  corps       text check (char_length(corps) <= 20000),
  pieces      uuid[] not null default '{}',                         -- envoi : pièces du dossier (demande_pieces) jointes
  message_id  text unique check (char_length(message_id) <= 300),   -- identifiant du fournisseur (idempotence)
  spam        numeric,
  tri         text check (tri in ('jeton','numero','expediteur','manuel','a_trier')),
  erreur      text check (char_length(erreur) <= 300),
  cree_par    uuid references public.profils(id) on delete set null,
  cree_le     timestamptz not null default now(),
  envoye_le   timestamptz,
  recu_le     timestamptz,
  lu_le       timestamptz,
  lu_par      uuid references public.profils(id) on delete set null,
  range_par   uuid references public.profils(id) on delete set null,
  range_le    timestamptz,
  transmis_le timestamptz,
  tache_id    uuid references public.taches_internes(id) on delete set null,
  constraint courrier_dossier_ou_tri check ((statut in ('a_trier','ecarte') and sens = 'entrant') or demande_id is not null),
  constraint courrier_sens_statut check ((sens = 'sortant' and statut in ('brouillon','a_envoyer','envoye','echec'))
                                      or (sens = 'entrant' and statut in ('recu','a_trier','ecarte')))
);
create index if not exists courrier_messages_demande on public.courrier_messages (demande_id, cree_le);
create index if not exists courrier_messages_a_trier on public.courrier_messages (pole_id, cree_le) where statut = 'a_trier';
create index if not exists courrier_messages_de on public.courrier_messages (de_adresse) where sens = 'entrant';
create index if not exists courrier_messages_a on public.courrier_messages using gin (a_adresses) where sens = 'sortant';
-- Vérification 2 (27/12, décision) : seul le jeton range tout seul. Un n° DOS ou un expéditeur connu ne fait que SUGGÉRER
-- le dossier : l'e-mail va dans « Courrier à trier », dossier présélectionné, un clic pour confirmer.
alter table public.courrier_messages add column if not exists suggere_demande_id uuid references public.demandes(id) on delete set null;

-- Pièces jointes reçues : rangement privé « courrier », chemin <message>/<n>-<nom>
create table if not exists public.courrier_pieces (
  id         uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.courrier_messages(id) on delete cascade,
  chemin     text not null unique check (char_length(chemin) <= 400),
  nom        text not null check (char_length(nom) <= 200),
  type_mime  text check (char_length(type_mime) <= 120),
  taille     integer check (taille >= 0),
  cree_le    timestamptz not null default now()
);
create index if not exists courrier_pieces_message on public.courrier_pieces (message_id);

alter table public.courrier_contacts enable row level security;
alter table public.courrier_dossiers enable row level security;
alter table public.courrier_messages enable row level security;
alter table public.courrier_pieces   enable row level security;

-- ===================================================================================== §3 Outils internes
create or replace function public._courrier_reglage(p_cle text, p_defaut text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select nullif(btrim(valeur), '') from reglages where cle = p_cle), p_defaut);
$$;

create or replace function public._courrier_num(p text) returns numeric
language sql immutable set search_path = public, pg_temp as $$
  select case when btrim(coalesce(p, '')) ~ '^-?[0-9]+(\.[0-9]+)?$' then btrim(p)::numeric end;
$$;

create or replace function public._courrier_email_ok(p text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select p is not null and char_length(p) <= 200 and lower(p) ~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$';
$$;

create or replace function public._courrier_nom_pole(p_pole text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case p_pole when 'juridique' then 'Juridique' when 'solidarite' then 'Solidarité' when 'education' then 'Éducation'
    when 'culture' then 'Culture' when 'entrepreneuriat' then 'Entrepreneuriat' when 'finances' then 'Finances'
    when 'communication' then 'Communication' when 'village' then 'Village' else initcap(coalesce(p_pole, '')) end;
$$;

-- Types de services « santé » : seulement depuis le pôle Solidarité
create or replace function public._courrier_type_sante(p_type text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_type, '') in ('assurance_maladie','hopital','mdph','service_social_hopital','mission_cpam','handicap_360','sante');
$$;

-- Qui lit et écrit le courrier d'un dossier : le référent en poste et la direction du pôle (comme les pièces, côté
-- équipe) ; santé : seulement au pôle Solidarité. Jamais l'auteur de la demande ni le gouvernement en tant que tel.
create or replace function public._courrier_peut(p_demande uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from demandes x where x.id = p_demande
                   and x.auteur_id is distinct from auth.uid()
                   and (not coalesce(x.sante, false) or x.pole_id = 'solidarite')
                   and (_referent_en_poste(x.referent_id, x.pole_id) or dirige_le_pole(x.pole_id))
                   and voit_pieces(x.id));
$$;

-- Accord de la famille pour écrire à l'extérieur (règle L2) :
--   la personne concernée a accepté le partage avec les pôles, ou l'accord est noté sur une tâche « appeler l'organisme »,
--   ou l'équipe a noté l'accord dans ce dossier (téléphone, échanges, sur place, écrit).
--   Une demande pour un proche dont l'accord est « Pas encore demandé » exige un accord noté.
create or replace function public._courrier_accord(p_demande uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from courrier_dossiers c where c.demande_id = p_demande and c.accord_le is not null)
      or exists (select 1 from taches_internes t where t.demande_id = p_demande and t.accord_personne)
      or exists (select 1 from demandes d join personnes x on x.id = d.beneficiaire_id
                  where d.id = p_demande and _personne_partageable(x)
                    and coalesce(d.reponses->>'accord_personne', '') !~* '^pas encore');
$$;

create or replace function public._courrier_jeton() returns text
language plpgsql volatile set search_path = public, pg_temp as $$
declare a text := 'abcdefghjkmnpqrstuvwxyz23456789'; b bytea := uuid_send(gen_random_uuid()); r text := ''; i int;
begin
  for i in 0..5 loop r := r || substr(a, 1 + get_byte(b, i) % 31, 1); end loop;
  return r;
end $$;

-- Crée au besoin l'adresse de réponse du dossier
create or replace function public._courrier_dossier(p_demande uuid) returns courrier_dossiers
language plpgsql security definer set search_path = public, pg_temp as $$
declare c courrier_dossiers; n int := 0;
begin
  select * into c from courrier_dossiers where demande_id = p_demande;
  while c.demande_id is null and n < 5 loop
    begin
      insert into courrier_dossiers (demande_id, jeton) values (p_demande, _courrier_jeton()) on conflict (demande_id) do nothing;
    exception when unique_violation then null;   -- jeton déjà pris : on retire
    end;
    select * into c from courrier_dossiers where demande_id = p_demande;
    n := n + 1;
  end loop;
  return c;
end $$;

create or replace function public._courrier_adresse_dossier(p_numero text, p_jeton text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_numero is null or p_jeton is null then null
              else lower(p_numero) || '.' || p_jeton || '@' || lower(_courrier_reglage('courrier_domaine_reponses', 'reponses.diemekunda.com')) end;
$$;

create or replace function public._courrier_expediteur(p_pole text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('nom', 'Pôle ' || _courrier_nom_pole(p_pole) || ' · Diémé Kunda',
                            'email', p_pole || '@' || lower(_courrier_reglage('courrier_domaine_envoi', 'diemekunda.com')),
                            'a_trier', p_pole || '@' || lower(_courrier_reglage('courrier_domaine_reponses', 'reponses.diemekunda.com')));
$$;

-- Nom court d'un service pour les titres (« la CAF », « CAF de Seine-Saint-Denis »)
create or replace function public._courrier_service_nom(p_email text, p_nom text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select left(coalesce(
    (select c.nom from courrier_contacts c where c.email = lower(p_email) and c.statut = 'valide' limit 1),
    (select s.nom from services_exterieurs s where lower(s.email) = lower(p_email) limit 1),
    (select c.nom from courrier_contacts c where c.email = lower(p_email) and c.statut = 'propose' limit 1),
    (select m.service_nom from courrier_messages m where m.sens = 'sortant' and m.statut = 'envoye' and lower(p_email) = any(m.a_adresses)
      order by m.envoye_le desc limit 1),
    nullif(btrim(regexp_replace(coalesce(p_nom, ''), '[<>"]', '', 'g')), ''),
    split_part(lower(coalesce(p_email, '')), '@', 2),
    'un service'), 120);
$$;

-- Responsable de la tâche « Lire la réponse » : le référent en poste, sinon la responsable du pôle, sinon l'adjoint
create or replace function public._courrier_responsable(d demandes) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select d.referent_id where d.referent_id is not null
       and exists (select 1 from pole_membres m where m.profil_id = d.referent_id and m.pole_id = d.pole_id and m.fonction <> 'jeune_releve')),
    (select m.profil_id from pole_membres m where m.pole_id = d.pole_id and m.fonction = 'responsable' and _profil_actif(m.profil_id) order by m.profil_id limit 1),
    (select m.profil_id from pole_membres m where m.pole_id = d.pole_id and m.fonction = 'adjoint' and _profil_actif(m.profil_id) order by m.profil_id limit 1));
$$;

create or replace function public._courrier_direction(p_pole text) returns uuid[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct m.profil_id), '{}') from pole_membres m
   where m.pole_id = p_pole and m.fonction in ('responsable','adjoint') and _profil_actif(m.profil_id);
$$;

-- Journal : « courrier envoyé / reçu / rangé », sans contenu ni adresse
create or replace function public._courrier_journal(p_action text, p_demande uuid, p_acteur uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (p_acteur, (select btrim(coalesce(prenom, '') || ' ' || coalesce(nom, '')) from profils where id = p_acteur),
          p_action, 'demandes', p_demande::text, '{}'::jsonb);
$$;

-- Garde-fou des messages sortants : aucun RIB, n° de sécurité sociale, mot de passe…
-- Vérification 2 (27/12) : _message_interdit bloque la DEMANDE d'un mot de passe, pas un mot de passe écrit en clair.
-- Un e-mail sortant ne doit jamais en porter : « mot de passe : … », « mdp = … », « le mot de passe est Soleil2024 ».
-- (« Mot de passe oublié », « son mot de passe est perdu » restent permis : ni deux-points, ni chiffre.)
create or replace function public._courrier_texte_interdit(p text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select _message_interdit(p) or _numero_sensible(p)
      or lower(coalesce(p, '')) ~ '(mots?\s+de\s+passe|\mmdp\M|\mpassword\M|\mpasswd\M)\s*(provisoire\s*|actuel\s*)?(:|=)'
      or lower(coalesce(p, '')) ~ '(mots?\s+de\s+passe|\mmdp\M|\mpassword\M)\s+(est|sera|c.est)\s*:?\s*\S*[0-9]\S*';
$$;

-- Une réponse vient d'arriver dans un dossier : tâche, notifications (règles L3 : rien la nuit sauf urgence), journal
create or replace function public._courrier_apres_reception(p_message uuid, p_acteur uuid default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m courrier_messages; d demandes; resp uuid; t uuid; dest uuid[]; urg boolean; court text;
begin
  select * into m from courrier_messages where id = p_message;
  select * into d from demandes where id = m.demande_id;
  if d.id is null then return; end if;
  urg := coalesce(d.urgente, false);
  court := coalesce(m.service_nom, 'un service');
  resp := _courrier_responsable(d);
  select id into t from taches_internes
   where demande_id = d.id and statut = 'a_faire' and libelle like 'Lire la réponse%' order by cree_le limit 1;
  if t is null and resp is not null then
    insert into taches_internes (demande_id, genre, libelle, libelle_famille, responsable_id, echeance, cree_par)
    values (d.id, 'autre', left('Lire la réponse de ' || court, 300), 'Le service a répondu : nous lisons sa réponse',
            resp, case when urg then now() + interval '4 hours' else _ajouter_heures_ouvrees(now(), 24) end, null)
    returning id into t;
  end if;
  update courrier_messages set tache_id = t where id = m.id;
  dest := array(select distinct x from unnest(
            array[case when d.referent_id is not null and exists (select 1 from pole_membres pm where pm.profil_id = d.referent_id
                                                                     and pm.pole_id = d.pole_id and pm.fonction <> 'jeune_releve')
                       then d.referent_id end] || _courrier_direction(d.pole_id)) x where x is not null);
  perform _notifier_equipe(dest, d, case when urg then 'urgence.courrier' else 'courrier.recu' end,
    case when d.sante then 'Une demande confidentielle a du nouveau' else 'Réponse reçue · ' || d.numero end,
    case when d.sante then null else 'De : ' || court || '. Une tâche « Lire la réponse » vous attend.' end,
    'courrier:' || m.id, (case when urg then 2 else 1 end)::smallint, coalesce(d.sante, false));
  perform _courrier_journal(case when p_acteur is null then 'courrier_recu' else 'courrier_range' end, d.id, p_acteur);
end $$;

-- ===================================================================================== §4 Lecture (équipe)
-- Le fil d'un dossier : messages, pièces du dossier, accord, adresses (crée l'adresse de réponse au besoin)
create or replace function public.courrier_de_demande(p_demande uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; c courrier_dossiers; exp jsonb;
begin
  if auth.uid() is null then raise exception 'Connexion nécessaire.'; end if;
  select * into d from demandes where id = p_demande;
  if d.id is null or not _courrier_peut(p_demande) then
    raise exception 'Le courrier extérieur de ce dossier est réservé au référent et à la direction du pôle.' using hint = 'dk_courrier_refuse';
  end if;
  c := _courrier_dossier(p_demande);
  exp := _courrier_expediteur(d.pole_id);
  return jsonb_build_object(
    'demande_id', d.id, 'numero', d.numero, 'pole_id', d.pole_id, 'sante', coalesce(d.sante, false),
    'ouverte', d.statut not in ('close'),
    'accord', _courrier_accord(p_demande),
    'accord_note', case when c.accord_le is not null then jsonb_build_object('le', c.accord_le, 'moyen', c.accord_moyen, 'par', nom_affiche(c.accord_par)) end,
    'adresse_dossier', _courrier_adresse_dossier(d.numero, c.jeton),
    'expediteur', exp,
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'sens', m.sens, 'statut', m.statut, 'service_nom', m.service_nom, 'de_nom', m.de_nom, 'de_adresse', m.de_adresse,
        'a_adresses', to_jsonb(m.a_adresses), 'objet', m.objet, 'corps', m.corps, 'tri', m.tri, 'erreur', m.erreur,
        'le', coalesce(m.recu_le, m.envoye_le, m.cree_le), 'lu', m.lu_le is not null, 'transmis', m.transmis_le is not null,
        'par', nom_affiche(m.cree_par),
        'pieces', case when m.sens = 'entrant'
                       then (select coalesce(jsonb_agg(jsonb_build_object('chemin', p.chemin, 'nom', p.nom, 'taille', p.taille, 'type', p.type_mime) order by p.cree_le), '[]'::jsonb)
                               from courrier_pieces p where p.message_id = m.id)
                       else (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', coalesce(x.libelle, x.nom_fichier, 'Pièce'), 'taille', x.taille)), '[]'::jsonb)
                               from demande_pieces x where x.id = any(m.pieces)) end
      ) order by coalesce(m.recu_le, m.envoye_le, m.cree_le)), '[]'::jsonb)
      from courrier_messages m where m.demande_id = p_demande and (m.sens = 'entrant' or m.statut <> 'brouillon' or m.cree_par = auth.uid())),
    'pieces_dossier', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', coalesce(x.libelle, x.nom_fichier, 'Pièce'),
        'fichier', x.nom_fichier, 'nature', x.nature, 'taille', x.taille, 'etat', x.etat) order by x.created_at), '[]'::jsonb)
      from demande_pieces x where x.demande_id = p_demande and x.chemin is not null and x.fichier_efface_le is null and x.etat in ('recue','acceptee'))
  );
end $$;

-- Dossier d'une personne : le courrier de chacun de ses dossiers que je peux lire, et les dossiers ouverts où j'écris
create or replace function public.courrier_de_personne(p_personne uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare prof uuid;
begin
  if auth.uid() is null then raise exception 'Connexion nécessaire.'; end if;
  prof := _profil_de_personne(p_personne);
  return jsonb_build_object('dossiers', (select coalesce(jsonb_agg(jsonb_build_object(
      'demande_id', d.id, 'numero', d.numero, 'objet', d.objet, 'motif', d.motif, 'pole_id', d.pole_id, 'statut', d.statut,
      'ouverte', d.statut not in ('close'), 'accord', _courrier_accord(d.id),
      'nb', (select count(*) from courrier_messages m where m.demande_id = d.id and m.statut in ('envoye','recu','echec')),
      'non_lus', (select count(*) from courrier_messages m where m.demande_id = d.id and m.sens = 'entrant' and m.statut = 'recu' and m.lu_le is null),
      'dernier', (select max(coalesce(m.recu_le, m.envoye_le)) from courrier_messages m where m.demande_id = d.id and m.statut in ('envoye','recu'))
    ) order by d.created_at desc), '[]'::jsonb)
    from demandes d
   where (d.beneficiaire_id = p_personne or d.pour_personne_id = p_personne or (prof is not null and d.auteur_id = prof and d.pour_personne_id is null))
     and _courrier_peut(d.id)));
end $$;

-- Carnet : contacts validés (communs et du pôle), mes propositions, services connus avec une adresse.
-- Les services de santé n'apparaissent que pour le pôle Solidarité.
create or replace function public.carnet_courrier(p_pole text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = p_pole and m.fonction <> 'jeune_releve') then
    raise exception 'Le carnet est réservé à l’équipe du pôle.' using hint = 'dk_courrier_refuse';
  end if;
  return (select coalesce(jsonb_agg(x order by x->>'nom'), '[]'::jsonb) from (
    select jsonb_build_object('id', c.id, 'source', 'carnet', 'nom', c.nom, 'type', c.type, 'email', c.email, 'statut', c.statut) x
      from courrier_contacts c
     where (c.statut = 'valide' or (c.statut = 'propose' and c.propose_par = auth.uid()))
       and (c.pole_id is null or c.pole_id = p_pole)
       and (p_pole = 'solidarite' or not _courrier_type_sante(c.type))
    union all
    select jsonb_build_object('id', s.id, 'source', 'service', 'nom', s.nom, 'type', s.type, 'email', lower(s.email), 'statut', 'valide')
      from services_exterieurs s
     where s.actif and s.email is not null and _courrier_email_ok(s.email)
       and (p_pole = 'solidarite' or not (_courrier_type_sante(s.type) or s.pole_id = 'solidarite'))
       and not exists (select 1 from courrier_contacts c where c.email = lower(s.email) and c.statut <> 'ecarte')) z);
end $$;

-- ===================================================================================== §5 Écrire à un service
-- 1. Préparer : contrôle tout, crée un brouillon et rend le récapitulatif (destinataire, pièces) à confirmer.
create or replace function public.courrier_preparer(p_demande uuid, p_contact uuid default null, p_email text default null,
  p_nom text default null, p_type text default null, p_objet text default null, p_corps text default null, p_pieces uuid[] default '{}')
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare d demandes; c courrier_dossiers; ct courrier_contacts; s services_exterieurs; dest text; dnom text; dtype text; obj text; txt text;
        nouveau boolean := false; pid uuid; m uuid; total bigint; nb int; dom_e text; dom_r text; lst jsonb;
begin
  if auth.uid() is null then raise exception 'Connexion nécessaire.'; end if;
  select * into d from demandes where id = p_demande;
  if d.id is null or not _courrier_peut(p_demande) then
    raise exception 'Seuls le référent et la direction du pôle écrivent aux services pour ce dossier.' using hint = 'dk_courrier_refuse';
  end if;
  if d.statut = 'close' then raise exception 'Ce dossier est clôturé : rouvrez-le avant d’écrire.' using hint = 'dk_courrier_refuse'; end if;
  if coalesce(d.sante, false) and d.pole_id <> 'solidarite' then
    raise exception 'Une demande de santé ne s’écrit que depuis le pôle Solidarité.' using hint = 'dk_courrier_refuse';
  end if;
  if not _courrier_accord(p_demande) then
    raise exception 'La famille n’a pas encore donné son accord pour que nous écrivions à un service. Demandez-le, puis notez-le dans ce dossier.'
      using hint = 'dk_courrier_accord';
  end if;

  -- Destinataire : contact du carnet, service connu, ou adresse saisie (proposée au carnet)
  if p_contact is not null then
    select * into ct from courrier_contacts where id = p_contact and statut <> 'ecarte'
       and (statut = 'valide' or propose_par = auth.uid()) and (pole_id is null or pole_id = d.pole_id);
    if ct.id is not null then dest := ct.email; dnom := ct.nom; dtype := ct.type;
    else
      select * into s from services_exterieurs where id = p_contact and actif and email is not null;
      if s.id is null then raise exception 'Ce contact n’est pas dans le carnet.' using hint = 'dk_courrier_refuse'; end if;
      dest := lower(s.email); dnom := s.nom; dtype := case when s.pole_id = 'solidarite' then 'mdph' else s.type end;
    end if;
  else
    dest := lower(btrim(coalesce(p_email, '')));
    dnom := nullif(btrim(coalesce(p_nom, '')), '');
    dtype := coalesce(nullif(p_type, ''), 'autre');
    if not _courrier_email_ok(dest) then raise exception 'L’adresse e-mail du service n’est pas valide.' using hint = 'dk_courrier_saisie'; end if;
    if dnom is null or char_length(dnom) < 2 then raise exception 'Donnez le nom du service (par exemple « CAF de Seine-Saint-Denis »).' using hint = 'dk_courrier_saisie'; end if;
    if dtype not in ('caf','prefecture','consulat','mairie','notaire','france_travail','impots','bailleur','ecole','tribunal','avocat','assurance_maladie','hopital','mdph','autre') then dtype := 'autre'; end if;
    select * into ct from courrier_contacts where email = dest and statut <> 'ecarte' limit 1;
    if ct.id is null then nouveau := true; end if;
  end if;
  dom_e := lower(_courrier_reglage('courrier_domaine_envoi', 'diemekunda.com'));
  dom_r := lower(_courrier_reglage('courrier_domaine_reponses', 'reponses.diemekunda.com'));
  if split_part(dest, '@', 2) in (dom_e, dom_r) then
    raise exception 'On n’écrit pas à une adresse de la maison depuis le courrier extérieur.' using hint = 'dk_courrier_saisie';
  end if;
  if _courrier_type_sante(dtype) and d.pole_id <> 'solidarite' then
    raise exception 'Un service de santé ne s’écrit que depuis le pôle Solidarité.' using hint = 'dk_courrier_refuse';
  end if;

  -- Objet (n° DOS en tête) et message
  obj := btrim(regexp_replace(coalesce(p_objet, ''), '\s+', ' ', 'g'));
  obj := btrim(regexp_replace(obj, '^\[?' || d.numero || '\]?\s*[:·-]?\s*', '', 'i'));
  if char_length(obj) < 3 then raise exception 'Écrivez l’objet du message.' using hint = 'dk_courrier_saisie'; end if;
  obj := left('[' || d.numero || '] ' || obj, 300);
  txt := btrim(coalesce(p_corps, ''));
  if char_length(txt) < 10 then raise exception 'Le message est trop court.' using hint = 'dk_courrier_saisie'; end if;
  if char_length(txt) > 8000 then raise exception 'Le message est trop long (8 000 caractères au plus).' using hint = 'dk_courrier_saisie'; end if;
  if _courrier_texte_interdit(obj || E'\n' || txt) or _courrier_texte_interdit(coalesce(dnom, '')) then
    raise exception 'Ce message contient une donnée qui ne part jamais par e-mail (RIB, IBAN, numéro de sécurité sociale, mot de passe…). Retirez-la, puis réessayez.'
      using hint = 'dk_message_interdit';
  end if;

  -- Pièces : seulement celles de ce dossier, reçues ou acceptées, 5 au plus, 10 Mo en tout, jamais un RIB…
  p_pieces := coalesce(array(select distinct x from unnest(coalesce(p_pieces, '{}')) x where x is not null), '{}');
  if cardinality(p_pieces) > 5 then raise exception 'Joignez 5 pièces au plus.' using hint = 'dk_courrier_saisie'; end if;
  select count(*), coalesce(sum(coalesce(x.taille, 0)), 0) into nb, total from demande_pieces x
   where x.id = any(p_pieces) and x.demande_id = p_demande and x.chemin is not null and x.fichier_efface_le is null and x.etat in ('recue','acceptee');
  if nb <> cardinality(p_pieces) then raise exception 'Une des pièces n’appartient pas à ce dossier ou n’est plus disponible.' using hint = 'dk_courrier_saisie'; end if;
  if total > 10485760 then raise exception 'Les pièces dépassent 10 Mo : retirez-en une.' using hint = 'dk_courrier_saisie'; end if;
  if exists (select 1 from demande_pieces x where x.id = any(p_pieces)
              and (_courrier_texte_interdit(coalesce(x.libelle, '') || ' ' || coalesce(x.nom_fichier, '') || ' ' || replace(coalesce(x.nom_fichier, ''), '_', ' '))
                   -- vérification 2 : une pièce nommée « mot de passe », « mdp », « identifiants » ne part jamais
                   or (coalesce(x.libelle, '') || ' ' || coalesce(x.nom_fichier, '')) ~* '(mots?[ _.-]*de[ _.-]*passe|(^|[^a-z])mdp([^a-z]|$)|password|identifiants?)')) then
    raise exception 'Une pièce ressemble à un RIB, une carte Vitale ou un autre papier qui ne part jamais par e-mail.' using hint = 'dk_message_interdit';
  end if;

  -- Saisie libre : proposée au carnet (validée ensuite par la direction du pôle)
  if nouveau then
    insert into courrier_contacts (nom, type, email, pole_id, statut, propose_par)
    values (left(dnom, 120), dtype, dest, d.pole_id, 'propose', auth.uid())
    on conflict do nothing returning id into pid;
    if pid is null then select id into pid from courrier_contacts where email = dest and statut <> 'ecarte' limit 1; end if;
  else
    pid := ct.id;
  end if;

  c := _courrier_dossier(p_demande);
  delete from courrier_messages where demande_id = p_demande and cree_par = auth.uid() and statut = 'brouillon';
  insert into courrier_messages (demande_id, pole_id, sens, statut, contact_id, service_nom, a_adresses, objet, corps, pieces, cree_par)
  values (p_demande, d.pole_id, 'sortant', 'brouillon', pid, left(dnom, 120), array[dest], obj, txt, p_pieces, auth.uid())
  returning id into m;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', coalesce(x.libelle, x.nom_fichier, 'Pièce'), 'taille', x.taille)), '[]'::jsonb)
    into lst from demande_pieces x where x.id = any(p_pieces);
  return jsonb_build_object('id', m, 'numero', d.numero, 'expediteur', _courrier_expediteur(d.pole_id),
    'repondre_a', _courrier_adresse_dossier(d.numero, c.jeton), 'a', dest, 'a_nom', dnom, 'objet', obj, 'corps', txt,
    'pieces', lst, 'nouveau_contact', nouveau);
end $$;

-- 2. Confirmer : le brouillon passe « à envoyer » (la route /api/courrier/envoyer l'envoie aussitôt)
create or replace function public.courrier_confirmer(p_message uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m courrier_messages;
begin
  select * into m from courrier_messages where id = p_message and sens = 'sortant' and cree_par = auth.uid() and statut in ('brouillon','echec');
  if m.id is null then raise exception 'Ce message n’est plus un brouillon.' using hint = 'dk_courrier_refuse'; end if;
  if not _courrier_peut(m.demande_id) then raise exception 'Vous ne suivez plus ce dossier.' using hint = 'dk_courrier_refuse'; end if;
  if not _courrier_accord(m.demande_id) then raise exception 'L’accord de la famille manque.' using hint = 'dk_courrier_accord'; end if;
  update courrier_messages set statut = 'a_envoyer', erreur = null where id = m.id;
  return jsonb_build_object('id', m.id, 'statut', 'a_envoyer');
end $$;

-- 3. La route d'envoi lit le message à envoyer (avec la session de la personne qui l'a confirmé)
create or replace function public.courrier_a_envoyer(p_message uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m courrier_messages; d demandes; c courrier_dossiers;
begin
  select * into m from courrier_messages where id = p_message and sens = 'sortant' and statut = 'a_envoyer' and cree_par = auth.uid();
  if m.id is null or not _courrier_peut(m.demande_id) then raise exception 'Rien à envoyer.' using hint = 'dk_courrier_refuse'; end if;
  select * into d from demandes where id = m.demande_id;
  c := _courrier_dossier(d.id);
  return jsonb_build_object('id', m.id, 'expediteur', _courrier_expediteur(m.pole_id),
    'repondre_a', _courrier_adresse_dossier(d.numero, c.jeton), 'a', m.a_adresses[1], 'a_nom', m.service_nom,
    'objet', m.objet, 'texte', m.corps, 'numero', d.numero,
    'pieces', (select coalesce(jsonb_agg(jsonb_build_object('chemin', x.chemin, 'nom', coalesce(x.nom_fichier, x.libelle, 'piece'), 'type', x.type_mime)), '[]'::jsonb)
                 from demande_pieces x where x.id = any(m.pieces) and x.demande_id = m.demande_id and x.chemin is not null and x.fichier_efface_le is null));
end $$;

-- 4. Résultat de l'envoi (même session). p_pause : la clé Brevo n'est pas posée → le message reste en brouillon.
create or replace function public.courrier_resultat_envoi(p_message uuid, p_ok boolean, p_id_fournisseur text default null,
  p_erreur text default null, p_pause boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m courrier_messages;
begin
  select * into m from courrier_messages where id = p_message and sens = 'sortant' and statut = 'a_envoyer' and cree_par = auth.uid();
  if m.id is null then raise exception 'Ce message n’est pas en cours d’envoi.' using hint = 'dk_courrier_refuse'; end if;
  if coalesce(p_pause, false) then
    update courrier_messages set statut = 'brouillon', erreur = 'L’envoi d’e-mails n’est pas encore branché : le message est gardé en brouillon.' where id = m.id;
    return jsonb_build_object('statut', 'brouillon');
  elsif coalesce(p_ok, false) then
    update courrier_messages set statut = 'envoye', envoye_le = now(), erreur = null,
           message_id = coalesce(nullif(left(btrim(coalesce(p_id_fournisseur, '')), 300), ''), message_id)
     where id = m.id;
    perform _courrier_journal('courrier_envoye', m.demande_id, auth.uid());
    return jsonb_build_object('statut', 'envoye');
  else
    update courrier_messages set statut = 'echec', erreur = left(coalesce(nullif(btrim(p_erreur), ''), 'L’envoi a échoué.'), 300) where id = m.id;
    return jsonb_build_object('statut', 'echec');
  end if;
end $$;

create or replace function public.courrier_supprimer_brouillon(p_message uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from courrier_messages where id = p_message and sens = 'sortant' and cree_par = auth.uid() and statut in ('brouillon','echec');
$$;

-- L'équipe note l'accord de la famille (comme la case « avec son accord » d'une tâche « appeler l'organisme »)
create or replace function public.courrier_noter_accord(p_demande uuid, p_moyen text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not _courrier_peut(p_demande) then raise exception 'Réservé au référent et à la direction du pôle.' using hint = 'dk_courrier_refuse'; end if;
  if p_moyen not in ('telephone','echanges','sur_place','ecrit') then raise exception 'Dites comment la famille a donné son accord.' using hint = 'dk_courrier_saisie'; end if;
  perform _courrier_dossier(p_demande);
  update courrier_dossiers set accord_le = now(), accord_par = auth.uid(), accord_moyen = p_moyen where demande_id = p_demande;
  perform _courrier_journal('courrier_accord_note', p_demande, auth.uid());
  return jsonb_build_object('accord', true);
end $$;

-- ===================================================================================== §6 Lire, transmettre, trier
create or replace function public.courrier_lu(p_message uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m courrier_messages;
begin
  select * into m from courrier_messages where id = p_message and sens = 'entrant' and statut = 'recu';
  if m.id is null or not _courrier_peut(m.demande_id) then raise exception 'Message introuvable.' using hint = 'dk_courrier_refuse'; end if;
  if m.lu_le is null then
    update courrier_messages set lu_le = now(), lu_par = auth.uid() where id = m.id;
  end if;
  -- la tâche « Lire la réponse » est faite quand plus aucune réponse du dossier n'attend
  if m.tache_id is not null and not exists (select 1 from courrier_messages x where x.demande_id = m.demande_id and x.sens = 'entrant'
                                                and x.statut = 'recu' and x.lu_le is null and x.id <> m.id) then
    update taches_internes set statut = 'fait', fait_le = now(), resultat = 'fait' where id = m.tache_id and statut = 'a_faire';
  end if;
end $$;

-- Transmettre la réponse à la famille : un message dans les échanges du dossier (garde-fous des messages habituels)
create or replace function public.courrier_transmettre(p_message uuid, p_texte text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m courrier_messages; t text;
begin
  select * into m from courrier_messages where id = p_message and sens = 'entrant' and statut = 'recu';
  if m.id is null or not _courrier_peut(m.demande_id) then raise exception 'Message introuvable.' using hint = 'dk_courrier_refuse'; end if;
  t := btrim(coalesce(nullif(btrim(p_texte), ''), m.corps, ''));
  if char_length(t) < 2 then raise exception 'Rien à transmettre.' using hint = 'dk_courrier_saisie'; end if;
  t := left('Réponse de ' || coalesce(m.service_nom, 'du service') || ', reçue le ' || to_char(m.recu_le at time zone 'Europe/Paris', 'DD/MM/YYYY') || E' :\n\n' || t, 4000);
  if _courrier_texte_interdit(t) then
    raise exception 'Cette réponse contient une donnée qui ne se transmet pas telle quelle (RIB, numéro de sécurité sociale…). Résumez-la avec vos mots.'
      using hint = 'dk_message_interdit';
  end if;
  insert into demande_messages (demande_id, contenu, interne) values (m.demande_id, t, false);
  update courrier_messages set transmis_le = now() where id = m.id;
  return jsonb_build_object('transmis', true);
end $$;

-- « Courrier à trier » : les e-mails sans dossier des pôles que je dirige, et les adresses proposées au carnet
create or replace function public.courrier_a_trier(p_pole text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare mes text[];
begin
  if auth.uid() is null then raise exception 'Connexion nécessaire.'; end if;
  mes := array(select distinct m.pole_id from pole_membres m where m.profil_id = auth.uid() and m.fonction in ('responsable','adjoint')
                  and (p_pole is null or m.pole_id = p_pole) and _profil_actif(auth.uid()));
  if cardinality(mes) = 0 then raise exception 'Le courrier à trier est réservé à la direction du pôle.' using hint = 'dk_courrier_refuse'; end if;
  return jsonb_build_object(
    'poles', to_jsonb(mes),
    'adresses', (select coalesce(jsonb_agg(jsonb_build_object('pole_id', x, 'adresse', _courrier_expediteur(x)->>'a_trier')), '[]'::jsonb) from unnest(mes) x),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'pole_id', m.pole_id, 'de_nom', m.de_nom, 'de_adresse', m.de_adresse,
        'service_nom', m.service_nom, 'objet', m.objet, 'corps', m.corps, 'le', m.recu_le,
        -- vérification 2 : le dossier suggéré (n° DOS, expéditeur connu, ou jeton d'un dossier de santé), présélectionné
        'suggestion', (select jsonb_build_object('id', sd.id, 'numero', sd.numero, 'objet', sd.objet, 'pole_id', sd.pole_id,
                              'prenom', nullif(initcap(split_part(btrim(coalesce(sx.prenom, '')), ' ', 1)), ''), 'sante', coalesce(sd.sante, false))
                         from demandes sd left join personnes sx on sx.id = sd.beneficiaire_id
                        where sd.id = m.suggere_demande_id and sd.statut <> 'close' and _courrier_peut(sd.id)),
        'pieces', (select coalesce(jsonb_agg(jsonb_build_object('chemin', p.chemin, 'nom', p.nom, 'taille', p.taille, 'type', p.type_mime)), '[]'::jsonb)
                     from courrier_pieces p where p.message_id = m.id)) order by m.recu_le), '[]'::jsonb)
      from courrier_messages m where m.statut = 'a_trier' and m.pole_id = any(mes)),
    'dossiers', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'numero', d.numero, 'objet', d.objet, 'pole_id', d.pole_id,
        'prenom', nullif(initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)), '')) order by d.created_at desc), '[]'::jsonb)
      from (select * from demandes d where d.pole_id = any(mes) and d.statut not in ('close') order by d.created_at desc limit 200) d
      left join personnes x on x.id = d.beneficiaire_id
      where _courrier_peut(d.id)),
    'contacts', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nom', c.nom, 'type', c.type, 'email', c.email, 'pole_id', c.pole_id,
        'propose_par', nom_affiche(c.propose_par), 'le', c.cree_le) order by c.cree_le), '[]'::jsonb)
      from courrier_contacts c where c.statut = 'propose' and c.pole_id = any(mes)));
end $$;

create or replace function public.courrier_ranger(p_message uuid, p_demande uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare m courrier_messages; d demandes;
begin
  select * into m from courrier_messages where id = p_message and statut = 'a_trier' for update;
  if m.id is null or not dirige_le_pole(m.pole_id) then raise exception 'Ce message n’est plus à trier.' using hint = 'dk_courrier_refuse'; end if;
  select * into d from demandes where id = p_demande;
  if d.id is null or d.statut = 'close' or not _courrier_peut(p_demande) then
    raise exception 'Choisissez un dossier ouvert de votre pôle.' using hint = 'dk_courrier_refuse';
  end if;
  update courrier_messages set demande_id = d.id, pole_id = d.pole_id, statut = 'recu', tri = 'manuel', range_par = auth.uid(), range_le = now()
   where id = m.id;
  perform _courrier_apres_reception(m.id, auth.uid());
  return jsonb_build_object('range', true, 'numero', d.numero);
end $$;

create or replace function public.courrier_ecarter(p_message uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m courrier_messages;
begin
  select * into m from courrier_messages where id = p_message and statut = 'a_trier';
  if m.id is null or not dirige_le_pole(m.pole_id) then raise exception 'Ce message n’est plus à trier.' using hint = 'dk_courrier_refuse'; end if;
  -- on ne garde que la trace (le texte est effacé ; les fichiers partent au prochain ménage)
  update courrier_messages set statut = 'ecarte', corps = null, range_par = auth.uid(), range_le = now() where id = m.id;
end $$;

create or replace function public.courrier_valider_contact(p_contact uuid, p_oui boolean, p_nom text default null, p_type text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c courrier_contacts;
begin
  select * into c from courrier_contacts where id = p_contact and statut = 'propose';
  if c.id is null or not dirige_le_pole(c.pole_id) then raise exception 'Réservé à la direction du pôle.' using hint = 'dk_courrier_refuse'; end if;
  if coalesce(p_oui, false) then
    update courrier_contacts set statut = 'valide', valide_par = auth.uid(), valide_le = now(),
           nom = coalesce(nullif(left(btrim(p_nom), 120), ''), nom),
           type = case when p_type in ('caf','prefecture','consulat','mairie','notaire','france_travail','impots','bailleur','ecole','tribunal','avocat','assurance_maladie','hopital','mdph','autre') then p_type else type end
     where id = c.id;
  else
    update courrier_contacts set statut = 'ecarte', valide_par = auth.uid(), valide_le = now() where id = c.id;
  end if;
end $$;

-- Lignes pour « À traiter » (même forme que mes_a_traiter) : une ligne par pôle avec du courrier à trier
create or replace function public.courrier_a_traiter()
returns table(type text, titre text, pole_id text, depuis timestamptz, en_retard boolean, qui text, url text, bouton text,
              personne_id uuid, profil_id uuid, prenom text, pour_prenom text, demande_id uuid, urgente boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'courrier_a_trier'::text,
         'Courrier à trier : ' || count(*) || case when count(*) > 1 then ' e-mails sans dossier' else ' e-mail sans dossier' end,
         m.pole_id, min(m.recu_le), min(m.recu_le) < now() - interval '48 hours', 'direction du pôle'::text,
         '/admin#courrier/' || m.pole_id, 'Trier'::text, null::uuid, null::uuid, null::text, null::text, null::uuid, false
    from courrier_messages m
   where m.statut = 'a_trier' and dirige_le_pole(m.pole_id)
   group by m.pole_id;
$$;

-- ===================================================================================== §7 Côté famille
-- La famille voit qu'on a écrit au service et que le service a répondu, sans le contenu (sauf transmis par l'équipe).
create or replace function public.courrier_suivi(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not (auth.uid() = any(_famille_demande(p_demande))) then
    raise exception 'Réservé à la famille.' using hint = 'dk_courrier_refuse';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('sens', m.sens, 'service', coalesce(m.service_nom, 'le service'),
            'le', coalesce(m.recu_le, m.envoye_le), 'transmis', m.transmis_le is not null) order by coalesce(m.recu_le, m.envoye_le)), '[]'::jsonb)
            from courrier_messages m
           where m.demande_id = p_demande and ((m.sens = 'sortant' and m.statut = 'envoye') or (m.sens = 'entrant' and m.statut = 'recu')));
end $$;

-- ===================================================================================== §8 Mise en service (présidence)
create or replace function public.courrier_etat() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from profils where id = auth.uid() and fonction_bureau in ('president','vice_president')) and not est_gouvernement() then
    raise exception 'Réservé à la présidence.' using hint = 'dk_courrier_refuse';
  end if;
  -- des nombres seulement : ni contenu, ni adresse d'un service, ni nom de famille
  return jsonb_build_object(
    'domaine_reponses', _courrier_reglage('courrier_domaine_reponses', 'reponses.diemekunda.com'),
    'domaine_envoi', _courrier_reglage('courrier_domaine_envoi', 'diemekunda.com'),
    'pole_defaut', _courrier_reglage('courrier_pole_defaut', 'juridique'),
    'poles', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'pole_nom', p.nom) || _courrier_expediteur(p.id) order by p.id), '[]'::jsonb) from poles p),
    'envoyes_7j', (select count(*) from courrier_messages where sens = 'sortant' and statut = 'envoye' and envoye_le > now() - interval '7 days'),
    'recus_7j', (select count(*) from courrier_messages where sens = 'entrant' and recu_le > now() - interval '7 days'),
    'a_trier', (select count(*) from courrier_messages where statut = 'a_trier'),
    'brouillons_en_attente', (select count(*) from courrier_messages where statut = 'brouillon' and erreur like 'L’envoi d’e-mails n’est pas encore branché%'),
    'dernier_recu_le', (select max(recu_le) from courrier_messages where sens = 'entrant'),
    'dernier_envoye_le', (select max(envoye_le) from courrier_messages where statut = 'envoye'));
end $$;

-- ===================================================================================== §9 Réception (webhook, service_role seulement)
create or replace function public.courrier_recevoir(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  dom text := lower(_courrier_reglage('courrier_domaine_reponses', 'reponses.diemekunda.com'));
  dre text; mid text; spam numeric; seuil numeric; dests text[]; de text; denom text; obj text; corps text;
  d demandes; tri text; pole_adr text; num_adr text; num text; ids uuid[]; pole text; mm uuid; sn text; sugg demandes;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return jsonb_build_object('statut', 'refuse', 'raison', 'format'); end if;
  if octet_length(p::text) > 2000000 then return jsonb_build_object('statut', 'refuse', 'raison', 'trop_gros'); end if;
  dre := replace(dom, '.', '\.');
  mid := left(nullif(btrim(coalesce(p->>'MessageId', case when jsonb_typeof(p->'Uuid') = 'array' then p->'Uuid'->>0 end, '')), ''), 300);
  if mid is null then return jsonb_build_object('statut', 'refuse', 'raison', 'sans_identifiant'); end if;
  if exists (select 1 from courrier_messages where message_id = mid) then return jsonb_build_object('statut', 'doublon'); end if;
  seuil := coalesce(_courrier_num(_courrier_reglage('courrier_spam_max', '5')), 5);
  spam := coalesce(case when jsonb_typeof(p->'Spam') = 'object' then _courrier_num(p->'Spam'->>'Score') end, _courrier_num(p->>'SpamScore'), 0);
  if spam >= seuil then return jsonb_build_object('statut', 'spam'); end if;

  de := lower(btrim(coalesce(case when jsonb_typeof(p->'From') = 'object' then p->'From'->>'Address' else p->>'From' end, '')));
  if not _courrier_email_ok(de) then return jsonb_build_object('statut', 'refuse', 'raison', 'expediteur'); end if;
  denom := left(nullif(btrim(case when jsonb_typeof(p->'From') = 'object' then p->'From'->>'Name' end), ''), 120);
  obj := left(btrim(coalesce(p->>'Subject', '')), 300);
  corps := left(coalesce(nullif(btrim(p->>'ExtractedMarkdownMessage'), ''), p->>'RawTextBody', ''), 20000);

  select coalesce(array_agg(distinct a), '{}') into dests from (
    select lower(btrim(case when jsonb_typeof(x) = 'string' then x #>> '{}' else x->>'Address' end)) a
      from unnest(array['Recipients', 'To', 'Cc']) k,
           lateral jsonb_array_elements(case when jsonb_typeof(p->k) = 'array' then p->k else '[]'::jsonb end) x) z
   where a is not null and a <> '';

  -- adresse d'un pôle (juridique@reponses…) et n° tiré d'une adresse de dossier
  select substring(a from '^([a-z]+)@' || dre || '$') into pole_adr from unnest(dests) a
   where substring(a from '^([a-z]+)@' || dre || '$') in (select id from poles) limit 1;
  select substring(a from '^(dos-[0-9]{4}-[0-9]{4,6})\.') into num_adr from unnest(dests) a
   where a ~ ('^dos-[0-9]{4}-[0-9]{4,6}\.[a-z0-9]+@' || dre || '$') limit 1;

  -- Vérification 2 (décision du 27/12) : SEUL le jeton de l'adresse du dossier range un e-mail tout seul (l'adresse From
  -- et le n° DOS se falsifient). Un n° DOS ou un expéditeur connu SUGGÈRE le dossier : l'e-mail va dans « Courrier à trier »
  -- du pôle de ce dossier, dossier présélectionné. Un dossier de santé ne reçoit jamais rien tout seul, même avec le jeton :
  -- l'e-mail passe par « Courrier à trier » de Solidarité (direction de Solidarité seulement).
  -- 1. le jeton du dossier
  select x.* into sugg from unnest(dests) a
    join courrier_dossiers c on c.jeton = substring(a from '^dos-[0-9]{4}-[0-9]{4,6}\.([a-z2-9]{6})@' || dre || '$')
    join demandes x on x.id = c.demande_id and lower(x.numero) = substring(a from '^(dos-[0-9]{4}-[0-9]{4,6})\.')
   limit 1;
  if sugg.id is not null then tri := 'jeton'; end if;

  -- 2. suggestion : le n° DOS dans l'objet, sinon dans le corps (dossier non clôturé ; du même pôle si l'adresse d'un pôle a servi)
  if sugg.id is null then
    num := upper(coalesce((regexp_match(obj, 'DOS-[0-9]{4}-[0-9]{4,6}', 'i'))[1], (regexp_match(left(corps, 10000), 'DOS-[0-9]{4}-[0-9]{4,6}', 'i'))[1]));
    if num is not null then
      select * into sugg from demandes x where x.numero = num and x.statut <> 'close' and (pole_adr is null or x.pole_id = pole_adr);
      if sugg.id is not null then tri := 'numero'; end if;
    end if;
  end if;

  -- 3. suggestion : l'expéditeur, déjà en contact avec un seul dossier ouvert
  if sugg.id is null then
    select coalesce(array_agg(distinct x.id), '{}') into ids from demandes x
     where x.statut not in ('resolue','close') and (pole_adr is null or x.pole_id = pole_adr)
       and exists (select 1 from courrier_messages c where c.demande_id = x.id
                     and ((c.sens = 'sortant' and c.statut = 'envoye' and de = any(c.a_adresses)) or (c.sens = 'entrant' and c.statut = 'recu' and c.de_adresse = de)));
    if cardinality(ids) = 1 then select * into sugg from demandes where id = ids[1]; tri := 'expediteur'; end if;
  end if;

  -- Rangement automatique : seulement par le jeton, et jamais dans un dossier de santé
  if tri = 'jeton' and not coalesce(sugg.sante, false) then d := sugg; end if;

  sn := _courrier_service_nom(de, denom);
  -- 4. sinon : « Courrier à trier » : Solidarité pour un dossier de santé suggéré, le pôle du dossier suggéré, le pôle de
  --    l'adresse, du n° de l'adresse, ou le pôle par défaut
  pole := coalesce(d.pole_id,
                   case when coalesce(sugg.sante, false) then 'solidarite' end,
                   sugg.pole_id, pole_adr, (select x.pole_id from demandes x where lower(x.numero) = num_adr),
                   (select id from poles where id = _courrier_reglage('courrier_pole_defaut', 'juridique')), 'juridique');
  insert into courrier_messages (demande_id, pole_id, sens, statut, contact_id, service_nom, de_adresse, de_nom, a_adresses, objet, corps,
                                 message_id, spam, tri, recu_le, suggere_demande_id)
  values (d.id, pole, 'entrant', case when d.id is null then 'a_trier' else 'recu' end,
          (select c.id from courrier_contacts c where c.email = de and c.statut = 'valide' limit 1),
          sn, de, denom, dests[1:10], obj, corps, mid, spam, case when d.id is not null then 'jeton' else 'a_trier' end, now(),
          case when d.id is null then sugg.id end)
  on conflict (message_id) do nothing
  returning id into mm;
  if mm is null then return jsonb_build_object('statut', 'doublon'); end if;

  if d.id is not null then
    perform _courrier_apres_reception(mm, null);
    return jsonb_build_object('statut', 'range', 'id', mm, 'tri', 'jeton', 'numero', d.numero);
  end if;
  -- Notification à la direction du pôle, sans contenu. Urgente seulement si le jeton (authentifié) désigne un dossier
  -- urgent (dossier de santé) ; jamais sur une simple suggestion (n° DOS, expéditeur), qui peut être usurpée.
  if tri = 'jeton' and coalesce(sugg.urgente, false) then
    perform notifier(_courrier_direction(pole), 'urgence.courrier', 'Courrier à trier · Pôle ' || _courrier_nom_pole(pole),
                     'Une réponse est arrivée pour un dossier urgent. Rangez-la en un clic.', '/admin#courrier/' || pole, 'courrier:' || mm, 2::smallint, true);
  else
    perform notifier(_courrier_direction(pole), 'courrier.a_trier', 'Courrier à trier · Pôle ' || _courrier_nom_pole(pole),
                     case when sugg.id is not null then 'Un e-mail attend votre confirmation : le dossier est déjà proposé, un clic suffit.'
                          else 'Un e-mail n’a pas trouvé son dossier. Rangez-le en un clic.' end,
                     '/admin#courrier/' || pole, 'courrier:' || mm, 1::smallint, coalesce(sugg.sante, false));
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details) values (null, null, 'courrier_recu', 'courrier', null, '{}'::jsonb);
  return jsonb_build_object('statut', 'a_trier', 'id', mm, 'pole_id', pole, 'suggestion', sugg.id is not null, 'par', tri);
end $$;

create or replace function public.courrier_piece_recue(p_message uuid, p_chemin text, p_nom text, p_type text, p_taille integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_chemin is null or split_part(p_chemin, '/', 1) <> p_message::text then raise exception 'Chemin de pièce invalide.'; end if;
  if (select count(*) from courrier_pieces where message_id = p_message) >= 10 then return; end if;
  insert into courrier_pieces (message_id, chemin, nom, type_mime, taille)
  values (p_message, left(p_chemin, 400), left(coalesce(nullif(btrim(p_nom), ''), 'piece'), 200), left(p_type, 120), greatest(coalesce(p_taille, 0), 0))
  on conflict (chemin) do nothing;
end $$;

-- Ménage (D15) : texte des échanges effacé 2 ans après la clôture du dossier, messages écartés effacés après 30 jours.
-- Rend les chemins des fichiers à retirer du rangement « courrier » (la route /api/menage les supprime, clé de service).
create or replace function public.courrier_menage(p_appliquer boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare vieux uuid[]; ecartes uuid[]; chemins text[];
begin
  vieux := array(select m.id from courrier_messages m join demandes d on d.id = m.demande_id
                  where d.statut in ('resolue','close') and d.updated_at < now() - interval '2 years' and (m.corps is not null or m.objet is not null));
  ecartes := array(select id from courrier_messages where statut = 'ecarte' and range_le < now() - interval '30 days');
  chemins := array(select chemin from courrier_pieces where message_id = any(vieux || ecartes));
  if coalesce(p_appliquer, false) then
    update courrier_messages set corps = null, objet = null where id = any(vieux);
    delete from courrier_pieces where message_id = any(vieux);
    delete from courrier_messages where id = any(ecartes);
  end if;
  return jsonb_build_object('textes', cardinality(vieux), 'ecartes', cardinality(ecartes), 'fichiers', to_jsonb(chemins), 'applique', coalesce(p_appliquer, false));
end $$;

-- ===================================================================================== §10 Rangement « courrier » : lecture
create or replace function public._courrier_voit_objet(p_nom text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m courrier_messages;
begin
  begin
    select * into m from courrier_messages where id = split_part(p_nom, '/', 1)::uuid;
  exception when others then return false;
  end;
  if m.id is null then return false; end if;
  if m.demande_id is not null then return m.statut = 'recu' and _courrier_peut(m.demande_id); end if;
  return m.statut = 'a_trier' and dirige_le_pole(m.pole_id);
end $$;

drop policy if exists courrier_lecture on storage.objects;
create policy courrier_lecture on storage.objects for select to authenticated using (bucket_id = 'courrier' and public._courrier_voit_objet(name));
-- (aucun dépôt, aucune modification ni suppression par un compte : seule la clé de service écrit dans « courrier »)


-- ===================================================================================== §12 Raccords avec L3 (intégration 2)
-- L3 est en production : ses fonctions sont redéfinies ici à l'identique, plus le courrier. create or replace garde
-- les droits posés par L3 (fonctions fermées aux comptes ; fichiers_a_effacer à la clé de service).
-- 12.1 Catégories de notification : « courrier.* » → équipe (urgence.courrier reste urgente) ; « organigramme.* » (L12) gardé.
create or replace function public._categorie_notif(p_type text, p_url text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_type like 'resume.%' then 'resume'
    -- deuil, urgence, décès : toujours « famille », même vers le back-office
    when p_type like 'deuil.%' or p_type like 'urgence.%' or p_type like 'deces.%' then 'famille'
    when coalesce(p_url, '') like '/admin%' then 'equipe'                       -- tout ce qui ouvre le back-office
    -- Intégration 2 (L12) : organigramme. Relecture et propositions d'aide : l'équipe ; bienvenue, présentation relue
    -- ou à revoir : « Mon engagement » (comme les autres messages sur sa place dans la maison)
    when p_type in ('organigramme.relire','organigramme.aide') then 'equipe'
    -- Intégration 2 (L13) : courrier avec l'extérieur (réponse reçue, courrier à trier) : l'équipe ; urgence.courrier reste urgente (plus haut)
    when p_type like 'courrier.%' then 'equipe'
    when p_type like 'organigramme.%' then 'engagement'
    when p_type like 'famille.%' or p_type like 'rattachement.%' or p_type like 'liste.%' or p_type like 'carnet.%'
      or p_type like 'rassemblement.%' or p_type like 'memoire.%' or p_type like 'fiche.%' or p_type = 'majorite'
      or p_type in ('cours.bilan','cours.absences') then 'famille'
    when p_type like 'message.%' then 'messages'
    when p_type like 'ressource.%' then 'ressources'   -- intégration L2 : « Pour vous » (envoyer_ressource), jamais la nuit, au résumé par défaut
    when p_type like 'mission.%' or p_type like 'volontariat.%' or p_type = 'volontaire' or p_type like 'engagement.%'
      or p_type like 'pointage.%' or p_type like 'etat.%' or p_type = 'merci' or p_type like 'cours.%' then 'engagement'
    when p_type in ('activite.publiee','activite.annulee') or p_type like 'accompagne%' or p_type like 'evenement%'
      or p_type like 'inscription.%' then 'activites'
    when p_type in ('info','annonce','assemblee','communaute.cagnotte') or p_type like 'annonce.%' or p_type like 'publication.%'
      or p_type like 'ag.%' then 'annonces'
    else 'demandes'           -- demande.*, piste.*, avenir.*, relais.*, cagnotte.* (référent), mot.decision, compte.*, rgpd…
  end;
$$;

-- 12.2 Ménage (D15, D32) : le ménage quotidien appelle courrier_menage (réel seulement si menage_mode = « reel »).
insert into public.reglages (cle, valeur, libelle) values
  ('menage_courrier', 'oui', 'Ménage : courrier avec l’extérieur, textes effacés 2 ans après la clôture du dossier, messages écartés après 30 jours (D15)')
on conflict (cle) do nothing;

create or replace function public.fichiers_a_effacer() returns table(bucket text, chemin text, raison text)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'pieces', pc.chemin, 'demande close depuis plus de 6 mois'
    from demande_pieces pc join demandes d on d.id = pc.demande_id
   where pc.chemin is not null and pc.fichier_efface_le is null and d.statut in ('resolue','close') and d.updated_at < now() - interval '6 months'
  union all
  select o.bucket_id, o.name, 'photo qui n’appartient plus à aucune fiche'
    from storage.objects o
   where o.bucket_id = 'photos' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from personnes p where p.photo_path = o.name or p.photo_path = 'photos/' || o.name)
  union all
  select o.bucket_id, o.name, 'document d’une demande supprimée'
    from storage.objects o
   where o.bucket_id = 'pieces' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from demande_pieces pc where pc.chemin = o.name)
  union all
  -- Intégration 2 (L13) : pièce reçue par courrier dont la ligne a été effacée (courrier_menage, message écarté,
  -- demande supprimée). Délai d'un jour : la route du webhook dépose le fichier avant d'enregistrer la ligne.
  select o.bucket_id, o.name, 'pièce de courrier effacée'
    from storage.objects o
   where o.bucket_id = 'courrier' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from courrier_pieces cp where cp.chemin = o.name);
$$;

create or replace function public.menage_donnees(p_appliquer boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare res jsonb := '{}'; n int; prev text; anciennes uuid[];
  f_vis boolean := coalesce((select valeur from reglages where cle = 'menage_visiteurs'), 'non') = 'oui';
  f_dem boolean := coalesce((select valeur from reglages where cle = 'menage_demandes'), 'non') = 'oui';
  f_msq boolean := coalesce((select valeur from reglages where cle = 'menage_journal_masque'), 'non') = 'oui';
  f_jnl boolean := coalesce((select valeur from reglages where cle = 'menage_journal'), 'non') = 'oui';
  f_cou boolean := coalesce((select valeur from reglages where cle = 'menage_courrier'), 'non') = 'oui';   -- intégration 2 (L13)
begin
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  perform set_config('dk.sans_notif', '1', true);
  -- a. notifications : lues depuis 90 jours, ou vieilles d'un an ; ancienne file push : 30 jours
  select count(*) into n from notifications where (lue_le < now() - interval '90 days') or creee_le < now() - interval '1 year';
  res := res || jsonb_build_object('notifications', n);
  if p_appliquer then delete from notifications where (lue_le < now() - interval '90 days') or creee_le < now() - interval '1 year'; end if;
  select count(*) into n from notifications_push where creee_le < now() - interval '30 days';
  res := res || jsonb_build_object('ancienne_file_push', n);
  if p_appliquer then delete from notifications_push where creee_le < now() - interval '30 days'; end if;
  -- b. inscriptions : contacts des visiteurs, contact d'urgence et remarque, 3 mois après l'activité
  select count(*) into n from inscriptions i join evenements e on e.id = i.evenement_id
   where e.debut < now() - interval '3 months'
     and ((i.profil_id is null and (i.telephone is not null or i.email is not null))
          or i.contact_urgence_nom is not null or i.contact_urgence_tel is not null or i.remarque is not null);
  res := res || jsonb_build_object('inscriptions_contacts', n, 'inscriptions_actif', f_vis);
  if p_appliquer and f_vis and n > 0 then
    update inscriptions i set telephone = case when i.profil_id is null then null else i.telephone end,
           email = case when i.profil_id is null then null else i.email end,
           contact_urgence_nom = null, contact_urgence_tel = null, remarque = null
      from evenements e where e.id = i.evenement_id and e.debut < now() - interval '3 months'
       and ((i.profil_id is null and (i.telephone is not null or i.email is not null))
            or i.contact_urgence_nom is not null or i.contact_urgence_tel is not null or i.remarque is not null);
    update inscription_personnes ip set telephone = null
      from inscriptions i join evenements e on e.id = i.evenement_id
     where ip.inscription_id = i.id and e.debut < now() - interval '3 months' and ip.telephone is not null;
  end if;
  -- c. demandes closes depuis 2 ans : messages effacés, le squelette (service, pôle, dates, statut) reste
  --    (liste figée d'abord : effacer les messages met à jour la demande, donc sa date)
  select coalesce(array_agg(id), '{}') into anciennes from demandes where statut in ('resolue','close') and updated_at < now() - interval '2 years';
  select count(*) into n from demande_messages m where m.demande_id = any(anciennes);
  res := res || jsonb_build_object('messages_anciens', n, 'demandes_a_vider', (select count(*) from demandes where id = any(anciennes)
                                     and (description is not null or reponses <> '{}'::jsonb)), 'demandes_actif', f_dem);
  if p_appliquer and f_dem and cardinality(anciennes) > 0 then
    delete from demande_messages m where m.demande_id = any(anciennes);
    update demandes set description = null, reponses = '{}'::jsonb, recherche = null
     where id = any(anciennes) and (description is not null or reponses <> '{}'::jsonb);
  end if;
  -- d. originaux masqués du journal : 3 ans
  select count(*) into n from journal_masque where masque_le < now() - interval '3 years';
  res := res || jsonb_build_object('journal_masque', n, 'journal_masque_actif', f_msq);
  if p_appliquer and f_msq then delete from journal_masque where masque_le < now() - interval '3 years'; end if;
  -- e. journal technique 13 mois, journal du bureau 5 ans (comptages mensuels gardés dans journal_archive)
  res := res || jsonb_build_object('journal_technique', _purger_journal('technique', 13, p_appliquer and f_jnl),
                                   'journal_bureau', _purger_journal('bureau', 60, p_appliquer and f_jnl), 'journal_actif', f_jnl);
  -- g. (intégration 2, L13) courrier avec l'extérieur : textes effacés 2 ans après la clôture du dossier, messages écartés
  --    effacés après 30 jours (courrier_menage(true) en mode réel) ; leurs pièces deviennent orphelines et la route
  --    /api/menage les retire du rangement « courrier » (fichiers_a_effacer)
  res := res || jsonb_build_object('courrier', courrier_menage(p_appliquer and f_cou), 'courrier_actif', f_cou);
  -- f. fichiers du stockage : effacés par la route /api/menage (ici, le compte seulement)
  select count(*) into n from fichiers_a_effacer();
  res := res || jsonb_build_object('fichiers_a_effacer', n);
  perform set_config('dk.sans_notif', '0', true);
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return res || jsonb_build_object('applique', p_appliquer, 'le', now());
end $$;

-- ===================================================================================== §11 Droits
revoke all on public.courrier_contacts, public.courrier_dossiers, public.courrier_messages, public.courrier_pieces from public, anon, authenticated;
grant all on public.courrier_contacts, public.courrier_dossiers, public.courrier_messages, public.courrier_pieces to service_role;

-- Fonctions internes : personne
revoke all on function public._courrier_reglage(text, text), public._courrier_num(text), public._courrier_email_ok(text),
  public._courrier_nom_pole(text), public._courrier_type_sante(text), public._courrier_peut(uuid), public._courrier_accord(uuid),
  public._courrier_jeton(), public._courrier_dossier(uuid), public._courrier_adresse_dossier(text, text), public._courrier_expediteur(text),
  public._courrier_service_nom(text, text), public._courrier_responsable(demandes), public._courrier_direction(text),
  public._courrier_journal(text, uuid, uuid), public._courrier_texte_interdit(text), public._courrier_apres_reception(uuid, uuid)
  from public, anon, authenticated;
-- La politique du rangement appelle _courrier_voit_objet : exécutable par les comptes connectés (elle ne rend qu'un booléen)
revoke all on function public._courrier_voit_objet(text) from public, anon;
grant execute on function public._courrier_voit_objet(text) to authenticated;

-- Webhook : clé de service seulement
revoke all on function public.courrier_recevoir(jsonb), public.courrier_piece_recue(uuid, text, text, text, integer), public.courrier_menage(boolean)
  from public, anon, authenticated;

-- Front : comptes connectés seulement (chaque fonction vérifie qui demande)
revoke all on function public.courrier_de_demande(uuid), public.courrier_de_personne(uuid), public.carnet_courrier(text),
  public.courrier_preparer(uuid, uuid, text, text, text, text, text, uuid[]), public.courrier_confirmer(uuid), public.courrier_a_envoyer(uuid),
  public.courrier_resultat_envoi(uuid, boolean, text, text, boolean), public.courrier_supprimer_brouillon(uuid), public.courrier_noter_accord(uuid, text),
  public.courrier_lu(uuid), public.courrier_transmettre(uuid, text), public.courrier_a_trier(text), public.courrier_ranger(uuid, uuid),
  public.courrier_ecarter(uuid), public.courrier_valider_contact(uuid, boolean, text, text), public.courrier_a_traiter(),
  public.courrier_suivi(uuid), public.courrier_etat()
  from public, anon;
grant execute on function public.courrier_de_demande(uuid), public.courrier_de_personne(uuid), public.carnet_courrier(text),
  public.courrier_preparer(uuid, uuid, text, text, text, text, text, uuid[]), public.courrier_confirmer(uuid), public.courrier_a_envoyer(uuid),
  public.courrier_resultat_envoi(uuid, boolean, text, text, boolean), public.courrier_supprimer_brouillon(uuid), public.courrier_noter_accord(uuid, text),
  public.courrier_lu(uuid), public.courrier_transmettre(uuid, text), public.courrier_a_trier(text), public.courrier_ranger(uuid, uuid),
  public.courrier_ecarter(uuid), public.courrier_valider_contact(uuid, boolean, text, text), public.courrier_a_traiter(),
  public.courrier_suivi(uuid), public.courrier_etat()
  to authenticated;
grant execute on all functions in schema public to service_role;

commit;

-- =====================================================================================================
-- CONTRÔLES (lecture seule, après application)
-- =====================================================================================================
-- 1. Tables fermées (RLS, aucune politique, aucun droit pour anon ni pour les comptes) :
--   select c.relname, c.relrowsecurity, has_table_privilege('anon', c.oid, 'select') anon_lit, has_table_privilege('authenticated', c.oid, 'select') membre_lit,
--          (select count(*) from pg_policy p where p.polrelid = c.oid) politiques
--     from pg_class c where c.relname in ('courrier_contacts','courrier_dossiers','courrier_messages','courrier_pieces');
--   → relrowsecurity = t, anon_lit = f, membre_lit = f, politiques = 0.
-- 2. Fonctions : aucune exécutable par anon ; search_path fixé partout ; webhook réservé à service_role :
--   select p.proname, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') membre, p.proconfig
--     from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'courrier%' or p.proname like '_courrier%' or p.proname = 'carnet_courrier');
--   → anon = f partout ; membre = f pour courrier_recevoir, courrier_piece_recue, courrier_menage et les _courrier_* (sauf _courrier_voit_objet) ;
--     proconfig contient search_path=… partout.
-- 3. Rangement privé :   select id, public from storage.buckets where id = 'courrier';                 → public = f
--    Politique :         select policyname, cmd from pg_policies where schemaname = 'storage' and policyname = 'courrier_lecture';   → SELECT seulement
-- 4. Réglages :          select cle, valeur from reglages where cle like 'courrier_%';    → reponses.diemekunda.com, diemekunda.com, juridique, 5
-- 5. Journal sans contenu ni adresse : select action, objet, details from journal where action like 'courrier_%' order by le desc limit 5;  → details = {}
-- 6. Après la mise en service : select statut, tri, count(*) from courrier_messages group by 1, 2;
--
-- RETOUR ARRIÈRE (dans une transaction, après une sauvegarde) :
--   1. drop policy if exists courrier_lecture on storage.objects;
--   2. drop function if exists public.courrier_menage(boolean), public.courrier_piece_recue(uuid, text, text, text, integer), public.courrier_recevoir(jsonb),
--        public.courrier_etat(), public.courrier_suivi(uuid), public.courrier_a_traiter(), public.courrier_valider_contact(uuid, boolean, text, text),
--        public.courrier_ecarter(uuid), public.courrier_ranger(uuid, uuid), public.courrier_a_trier(text), public.courrier_transmettre(uuid, text),
--        public.courrier_lu(uuid), public.courrier_noter_accord(uuid, text), public.courrier_supprimer_brouillon(uuid),
--        public.courrier_resultat_envoi(uuid, boolean, text, text, boolean), public.courrier_a_envoyer(uuid), public.courrier_confirmer(uuid),
--        public.courrier_preparer(uuid, uuid, text, text, text, text, text, uuid[]), public.carnet_courrier(text), public.courrier_de_personne(uuid),
--        public.courrier_de_demande(uuid), public._courrier_voit_objet(text), public._courrier_apres_reception(uuid, uuid),
--        public._courrier_texte_interdit(text), public._courrier_journal(text, uuid, uuid), public._courrier_direction(text),
--        public._courrier_responsable(demandes), public._courrier_service_nom(text, text), public._courrier_expediteur(text),
--        public._courrier_adresse_dossier(text, text), public._courrier_dossier(uuid), public._courrier_jeton(), public._courrier_accord(uuid),
--        public._courrier_peut(uuid), public._courrier_type_sante(text), public._courrier_nom_pole(text), public._courrier_email_ok(text),
--        public._courrier_num(text), public._courrier_reglage(text, text);
--   3. update taches_internes set statut = 'annule' where statut = 'a_faire' and libelle like 'Lire la réponse%';   (facultatif)
--   4. drop table if exists public.courrier_pieces, public.courrier_messages, public.courrier_dossiers, public.courrier_contacts;
--   5. delete from reglages where cle in ('courrier_domaine_reponses','courrier_domaine_envoi','courrier_pole_defaut','courrier_spam_max');
--   6. Les fichiers du rangement « courrier » : les retirer depuis le tableau de bord Storage, puis delete from storage.buckets where id = 'courrier';
--   Côté Vercel : retirer COURRIER_WEBHOOK_SECRET ; côté Brevo : supprimer le webhook inbound ; côté DNS : retirer les MX de « reponses ».
