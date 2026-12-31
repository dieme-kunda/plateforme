-- =====================================================================================================================
-- talents.sql : « LES TALENTS DE LA FAMILLE » (rubrique à part, hors répertoire). Reprise de coups_de_main.sql (b96cbf3a, 30/12)
-- remise d'aplomb le 31/12 sur la production actuelle (production du 30/12 + étape 4 + 6c + paquet 5 + moteur M1a, M0, données, M1).
-- Format de l'exécuteur de production : AUCUNE méta-commande psql, pas de begin/commit (une transaction implicite) ;
-- gardes en blocs DO ; empreintes triées en collate "C" (la production est en en_US) ; rejouable ; notice finale
-- « talents : appliqué (…) ».
-- Ordre : après le moteur des demandes (M1). Aucune fonction du moteur ni du paquet 5 n'est touchée.
-- Tables, politiques et fonctions nouvelles (préfixe talents_ / _talent_) ; une garde vérifie que les fonctions dont ce lot
-- dépend sont là (ouvrir_conversation, ouvrir_paiement_en_ligne, encaisser…).
-- TROIS fonctions d'autres lots sont remplacées (§ 14, garde d'empreintes : version en production au 31/12, identique à celle
-- de l'intégration du 30/12 — _avenir_dons_total d164e415, dons_affectables_avenir 22735b75, affecter_don_avenir 076421d6) :
--   _avenir_dons_total (avenir), dons_affectables_avenir et affecter_don_avenir (tresorerie / avenir) : un don « Talents »
--   n'est PAS un don au Fonds d'avenir ; il va aux ressources générales de la maison (754 Dons, sans affectation).
-- Rejouable (on peut le passer deux fois). Retour arrière : talents.retour_arriere.<md5>.sql. Essais : talents_tests.<md5>.sql.
--
--  1. Ce que je sais faire : un catalogue (talents_ref : Maison et bricolage, Famille et maison, Savoirs, Services, + mon métier
--     et « autre ») ; chaque talent : gratuitement ou contre participation (« à voir entre vous »), près de chez moi / à distance.
--     « Autre » (texte libre) attend le regard du bureau avant d'être montré. Mineurs : gratuit seulement, jamais la garde
--     d'enfants ni le transport.
--  2. La rubrique : talents_chercher (talent + ville) → des cartes (prénom + initiale, lien de famille, talents, zone) ;
--     jamais le numéro, jamais le nom complet. Un mineur n'est visible que de sa famille directe (parents, frères et sœurs,
--     même foyer, parent rattaché) ; un mineur ne voit que sa famille directe.
--  3. Solliciter : talents_solliciter ouvre la conversation privée existante (ouvrir_conversation : carte, blocages, règle
--     des mineurs) et y dépose le message que la personne a relu ; pour un mineur, la conversation s'ouvre avec son parent.
--     La maison garde seulement « qui a sollicité qui, pour quel talent, quand » : jamais le texte des échanges.
--  4. Argent : aucun paiement entre membres. Une seule carte « Merci ! » par mise en relation (à « C'est fait » ou 3 jours
--     après), jamais relancée ; don de 1 à 500 € par le circuit existant (ouvrir_paiement_en_ligne, objet « don ») ou à la
--     trésorerie (talents_dons_a_remettre → talents_encaisser_don : reçu « Don Talents », « à remettre » → « reçu »).
--     Comptabilité : objet « don », sans affectation (754 Dons) ; jamais affecté au Fonds d'avenir, même payé sur HelloAsso.
--     talents_compteur : chiffres sans nom pour le rapport d'AG (« Talents »).
--  Décisions confirmées (30/12) : Solliciter exige la carte de membre (comme la messagerie) ; garde d'enfants et transport
--     interdits aux mineurs ; carte « Merci » à « C'est fait » ou 3 jours après ; don en ligne de 1 à 500 €.
--  5. Signalement (talents_signaler) et masquage par le bureau (talents_moderer) : même cercle que les messages signalés
--     (présidence, secrétariat, direction de la Communication). 3 personnes → masqué en attendant.
-- RLS : toutes les tables nouvelles en RLS ; chacun ne lit que ses lignes ; tout passe par les fonctions ; rien pour anon.
-- =====================================================================================================================

-- Empreinte courte d'une fonction (toutes ses surcharges, concaténées dans l'ordre des signatures, tri en collate "C")
create or replace function pg_temp.emp(p text) returns text language sql as $$
  select coalesce(string_agg(left(md5(pg_get_functiondef(p.oid)), 8), ',' order by p.oid::regprocedure::text collate "C"), 'absente')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' $$;

-- Garde d'empreintes, AVANT toute écriture : les trois fonctions remplacées au § 14 sont dans l'état de départ (production
-- au 31/12) ou déjà passées par ce lot ; tout autre état arrête sans rien toucher (un autre lot les a changées : reprendre le § 14).
do $garde$
declare e text := ''; f record;
begin
  for f in select * from (values
      ('_avenir_dons_total', 'd164e415', 'a90e19c1'),
      ('dons_affectables_avenir', '22735b75', 'e4bdf26f'),
      ('affecter_don_avenir', '076421d6', '7f955d79')) as t(nom, depart, cible) loop
    if pg_temp.emp(f.nom) not in (f.depart, f.cible) then e := e || format(' %s=%s (attendu %s ou %s)', f.nom, pg_temp.emp(f.nom), f.depart, f.cible); end if;
  end loop;
  if e <> '' then raise exception 'talents : état de départ inattendu, rien n''est appliqué :%', e; end if;
end $garde$;

-- ---------------------------------------------------------------- 0. Garde : les fonctions dont dépend ce lot
do $$
declare s text;
begin
  foreach s in array array['public.ouvrir_conversation(uuid)', 'public.ouvrir_paiement_en_ligne(objet_paiement,numeric)',
                           'public.notifier(uuid[],text,text,text,text,text,smallint,boolean)', 'public._moderateur_messages()',
                           'public._moderateurs_messages()', 'public._lien_proche(uuid,uuid)', 'public._avenir_lien(uuid,uuid)',
                           'public.est_mineur(uuid)', 'public._profil_actif(uuid)', 'public.a_signe_charte()', 'public.voit_finances()',
                           'public.est_gouvernement()', 'public.cote_mere(uuid)', 'public.porte_la_carte()', 'public.est_tresorerie()',
                           'public.encaisser(uuid,objet_paiement,numeric,moyen_paiement,text,text,boolean,uuid)', 'public.nom_affiche(uuid)',
                           'public._avenir_dons_total()', 'public.dons_affectables_avenir()', 'public.affecter_don_avenir(uuid,boolean)']
  loop
    if to_regprocedure(s) is null then raise exception 'talents : % manque, rien n''est appliqué. Passer d''abord les lots précédents.', s; end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- 1. Le catalogue
create table if not exists public.talents_ref (
  code text primary key,
  groupe text not null check (groupe in ('maison', 'famille', 'savoirs', 'services', 'autre')),
  libelle text not null,             -- dans les cartes et la recherche : « Garde d'enfants »
  phrase text not null,              -- à l'inscription, pour les anciens : « Je garde des enfants »
  ordre int not null default 100,
  interdit_mineur boolean not null default false,
  actif boolean not null default true
);
insert into public.talents_ref (code, groupe, libelle, phrase, ordre, interdit_mineur) values
  ('bricolage',    'maison',   'Bricolage',                    'Je bricole',                             10, false),
  ('peinture',     'maison',   'Peinture',                     'Je fais de la peinture',                 11, false),
  ('plomberie',    'maison',   'Plomberie',                    'Je fais de la plomberie',                12, false),
  ('electricite',  'maison',   'Électricité',                  'Je fais de l’électricité',               13, false),
  ('mecanique',    'maison',   'Mécanique',                    'Je fais de la mécanique',                14, false),
  ('jardinage',    'maison',   'Jardinage',                    'Je jardine',                             15, false),
  ('demenagement', 'maison',   'Déménagement',                 'J’aide à déménager',                     16, false),
  ('meubles',      'maison',   'Montage de meubles',           'Je monte des meubles',                   17, false),
  ('garde_enfants','famille',  'Garde d’enfants',              'Je garde des enfants',                   20, true),
  ('repassage',    'famille',  'Repassage',                    'Je fais le repassage',                   21, false),
  ('menage',       'famille',  'Ménage',                       'Je fais le ménage',                      22, false),
  ('plats',        'famille',  'Plats pour un événement',      'Je fais des plats pour un événement',    23, false),
  ('patisserie',   'famille',  'Pâtisserie',                   'Je fais des gâteaux et des pâtisseries', 24, false),
  ('couture',      'famille',  'Couture',                      'Je fais de la couture',                  25, false),
  ('coiffure',     'famille',  'Tresses et coiffure',          'Je fais des tresses, je coiffe',         26, false),
  ('devoirs',      'savoirs',  'Aide aux devoirs',             'J’aide aux devoirs',                     30, false),
  ('cours',        'savoirs',  'Cours particuliers',           'Je donne des cours',                     31, false),
  ('joola',        'savoirs',  'Apprendre le joola',           'J’apprends le joola',                    32, false),
  ('wolof',        'savoirs',  'Apprendre le wolof',           'J’apprends le wolof',                    33, false),
  ('langues',      'savoirs',  'Autres langues',               'J’apprends une autre langue',            34, false),
  ('informatique', 'savoirs',  'Informatique, téléphone',      'J’aide avec l’ordinateur, le téléphone', 35, false),
  ('sport',        'savoirs',  'Sport, coaching',              'Je suis prof de sport ou coach',         36, false),
  ('musique',      'savoirs',  'Musique',                      'Je fais de la musique',                  37, false),
  ('transport',    'services', 'Transport en voiture',         'J’emmène en voiture',                    40, true),
  ('demarches',    'services', 'Aide aux démarches',           'J’aide aux papiers et aux démarches',    41, false),
  ('traduction',   'services', 'Traduction',                   'Je traduis',                             42, false),
  ('photo_video',  'services', 'Photo, vidéo',                 'Je fais des photos, des vidéos',         43, false),
  ('metier',       'autre',    'Mon métier',                   'Mon métier',                             90, false),
  ('autre',        'autre',    'Autre savoir-faire',           'Autre chose',                            99, false)
on conflict (code) do update set groupe = excluded.groupe, libelle = excluded.libelle, phrase = excluded.phrase,
  ordre = excluded.ordre, interdit_mineur = excluded.interdit_mineur;

-- ---------------------------------------------------------------- 2. Les talents de chacun
create table if not exists public.talents (
  id uuid primary key default gen_random_uuid(),
  profil_id uuid not null references public.profils(id) on delete cascade,
  code text not null references public.talents_ref(code),
  precision text check (precision is null or char_length(precision) between 2 and 80),   -- métier (ROME), « autre », langue
  maniere text not null default 'gratuit' check (maniere in ('gratuit', 'participation')),
  zone text not null default 'ville' check (zone in ('ville', 'distance', 'les_deux')),
  statut text not null default 'visible' check (statut in ('visible', 'a_verifier', 'masque')),
  statut_par uuid references public.profils(id) on delete set null,
  statut_le timestamptz,
  statut_motif text check (char_length(statut_motif) <= 300),
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
create unique index if not exists talents_un_par_code on public.talents (profil_id, code, lower(coalesce(precision, '')));
create index if not exists talents_code_idx on public.talents (code) where statut = 'visible';
create index if not exists talents_a_verifier_idx on public.talents (statut) where statut <> 'visible';

-- ---------------------------------------------------------------- 3. Les mises en relation (jamais le texte des échanges)
create table if not exists public.talents_relations (
  id uuid primary key default gen_random_uuid(),
  demandeur_id uuid not null references public.profils(id) on delete cascade,
  offreur_id uuid not null references public.profils(id) on delete cascade,     -- la personne qui a le talent
  contact_id uuid not null references public.profils(id) on delete cascade,     -- qui reçoit le message (le parent pour un mineur)
  talent_id uuid references public.talents(id) on delete set null,
  code text not null,                                                           -- gardé pour le compteur, même si le talent part
  canal_id uuid references public.canaux(id) on delete set null,
  cree_le timestamptz not null default now(),
  fait_le timestamptz,
  merci_montre_le timestamptz,                                                  -- la carte « Merci ! » : une seule fois
  merci_le timestamptz,
  merci_choix text check (merci_choix in ('don', 'plus_tard')),
  don_montant numeric(8,2) check (don_montant is null or (don_montant >= 1 and don_montant <= 500)),
  don_voie text check (don_voie in ('en_ligne', 'tresorerie')),
  don_paiement_id uuid references public.paiements_en_ligne(id) on delete set null
);
-- Le don reçu (reçu du registre) : en ligne (rapproché à la confirmation HelloAsso) ou remis à la trésorerie
alter table public.talents_relations add column if not exists don_recu_id uuid references public.paiements(id) on delete set null;
alter table public.talents_relations add column if not exists don_recu_le timestamptz;
create unique index if not exists talents_relations_don_recu_idx on public.talents_relations (don_recu_id) where don_recu_id is not null;
create index if not exists talents_relations_don_pel_idx on public.talents_relations (don_paiement_id) where don_paiement_id is not null;
create index if not exists talents_relations_demandeur_idx on public.talents_relations (demandeur_id, cree_le desc);
create index if not exists talents_relations_cree_idx on public.talents_relations (cree_le);

-- ---------------------------------------------------------------- 4. Les signalements d'un talent
create table if not exists public.talents_signalements (
  id uuid primary key default gen_random_uuid(),
  talent_id uuid not null references public.talents(id) on delete cascade,
  auteur_id uuid not null references public.profils(id) on delete cascade,
  motif text not null check (motif in ('faux', 'arnaque', 'mineur', 'blessant', 'autre')),
  precision text check (char_length(precision) <= 300),
  statut text not null default 'nouveau' check (statut in ('nouveau', 'traite')),
  le timestamptz not null default now(),
  unique (talent_id, auteur_id)
);
create index if not exists talents_signalements_auteur_idx on public.talents_signalements (auteur_id, le);

-- ---------------------------------------------------------------- 5. RLS : chacun ne lit que ses lignes, tout passe par les fonctions
alter table public.talents_ref enable row level security;
alter table public.talents enable row level security;
alter table public.talents_relations enable row level security;
alter table public.talents_signalements enable row level security;
drop policy if exists r_talents_ref on public.talents_ref;
create policy r_talents_ref on public.talents_ref for select to authenticated using (true);
drop policy if exists r_talents on public.talents;
create policy r_talents on public.talents for select to authenticated using (profil_id = auth.uid());
drop policy if exists r_talents_relations on public.talents_relations;
create policy r_talents_relations on public.talents_relations for select to authenticated using (demandeur_id = auth.uid());
drop policy if exists r_talents_signalements on public.talents_signalements;
create policy r_talents_signalements on public.talents_signalements for select to authenticated using (auteur_id = auth.uid());
revoke all on public.talents_ref, public.talents, public.talents_relations, public.talents_signalements from anon, public;
revoke insert, update, delete, truncate, references, trigger on public.talents_ref, public.talents, public.talents_relations, public.talents_signalements from authenticated;
grant select on public.talents_ref, public.talents, public.talents_relations, public.talents_signalements to authenticated;

-- ---------------------------------------------------------------- 6. Outils
-- La fiche « personne » d'un compte (pour les liens de famille)
create or replace function public._talent_personne(p uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select x.id from personnes x where x.profil_id = p and not x.efface order by x.id limit 1;
$$;
-- Famille directe entre deux comptes : le même, parent rattaché (foyer_parent_id), ou parents / conjoints / frères et sœurs / même foyer
create or replace function public._talent_proche(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select a is not null and b is not null and (
       a = b
    or exists (select 1 from profils where (id = a and foyer_parent_id = b) or (id = b and foyer_parent_id = a))
    or coalesce(_lien_proche(_talent_personne(a), _talent_personne(b)), false));
$$;
-- Le lien de famille montré sur une carte, vu par « moi »
create or replace function public._talent_lien(moi uuid, autre uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from profils where id = autre and foyer_parent_id = moi) then 'Votre enfant'
    when exists (select 1 from profils where id = moi and foyer_parent_id = autre) then 'Votre parent'
    when _talent_proche(moi, autre) then
      coalesce('Famille proche : ' || _avenir_lien(_talent_personne(moi), _talent_personne(autre)), 'Famille proche')
    else (select case p.lien when 'pere' then 'Diémé par son père' when 'mere_asseumpoul' then 'Diémé par sa mère'
                              when 'mariage' then 'Famille par le mariage' when 'ami' then 'Ami de la maison' else 'Membre de la maison' end
                 || coalesce(case when p.afficher_cote_mere then ' · Assempoul ' || cote_mere(_talent_personne(p.id)) end, '')
            from profils p where p.id = autre)
  end;
$$;
-- Qui peut voir les talents de qui (règle unique, utilisée par la recherche ET par Solliciter)
create or replace function public._talent_visible(moi uuid, autre uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select moi is not null and autre is not null and moi <> autre
    and _profil_actif(autre)
    and exists (select 1 from profils where id = autre and charte_signee_le is not null and date_naissance is not null)
    and not exists (select 1 from blocages where (profil_id = moi and bloque_id = autre) or (profil_id = autre and bloque_id = moi))
    -- un mineur (qu'il regarde ou qu'il soit regardé) : seulement sa famille directe
    and (case when est_mineur(autre) or est_mineur(moi) then _talent_proche(moi, autre) else true end);
$$;
create or replace function public._talent_exiger_membre() returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Réservé aux membres qui ont signé la charte.'; end if;
  if not _profil_actif(auth.uid()) then raise exception 'Votre compte ne permet plus cette action.'; end if;
end $$;

-- ---------------------------------------------------------------- 7. Ce que je sais faire (inscription et « Moi »)
create or replace function public.mes_talents() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
begin
  perform _talent_exiger_membre();
  return jsonb_build_object(
    'mineur', est_mineur(auth.uid()),
    'metier', (select metier from profils where id = auth.uid()),
    'ville', (select ville from profils where id = auth.uid()),
    'talents', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'precision', t.precision, 'maniere', t.maniere,
                                 'zone', t.zone, 'statut', t.statut, 'motif', case when t.statut = 'masque' then t.statut_motif end) order by r.ordre, t.cree_le)
                          from talents t join talents_ref r on r.code = t.code where t.profil_id = auth.uid()), '[]'::jsonb));
end $$;

-- Remplace toute ma liste. p_talents : [{code, precision?, maniere, zone}]. Un talent masqué par le bureau reste masqué.
create or replace function public.enregistrer_mes_talents(p_talents jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare moi uuid := auth.uid(); mineur boolean; e jsonb; r talents_ref; v_prec text; v_man text; v_zone text; garder uuid[] := '{}';
        v_id uuid; v_nouveau boolean; nouveaux_autres int := 0; v_statut text;
begin
  perform _talent_exiger_membre();
  if p_talents is null or jsonb_typeof(p_talents) <> 'array' then raise exception 'Liste de talents illisible.'; end if;
  if jsonb_array_length(p_talents) > 40 then raise exception 'C’est beaucoup : gardez au plus 40 talents.'; end if;
  mineur := est_mineur(moi);
  for e in select * from jsonb_array_elements(p_talents) loop
    select * into r from talents_ref where code = e->>'code' and actif;
    if r.code is null then raise exception 'Talent inconnu.'; end if;
    if mineur and r.interdit_mineur then raise exception '« % » n’est pas proposé avant 18 ans.', r.libelle; end if;
    v_man := coalesce(e->>'maniere', 'gratuit');
    if v_man not in ('gratuit', 'participation') then raise exception 'Choisissez « gratuitement » ou « contre participation ».'; end if;
    if mineur and v_man <> 'gratuit' then raise exception 'Avant 18 ans, on rend service gratuitement.'; end if;
    v_zone := coalesce(e->>'zone', 'ville');
    if v_zone not in ('ville', 'distance', 'les_deux') then raise exception 'Choisissez où vous rendez ce service.'; end if;
    v_prec := nullif(btrim(regexp_replace(coalesce(e->>'precision', ''), '\s+', ' ', 'g')), '');
    if r.code in ('metier', 'autre') and (v_prec is null or char_length(v_prec) < 2) then
      raise exception '%', case when r.code = 'metier' then 'Écrivez votre métier.' else 'Dites en quelques mots ce que vous savez faire.' end;
    end if;
    if r.code not in ('metier', 'autre', 'langues', 'cours', 'musique', 'sport') then v_prec := null; end if;
    if char_length(v_prec) > 80 then raise exception 'Faites court : 80 caractères au plus.'; end if;
    if v_prec ~ '[0-9][0-9 .-]{7,}' or v_prec ~* '@|https?://|www\.' then
      raise exception 'Pas de numéro, d’adresse e-mail ni de lien ici : on vous contacte par la messagerie de la maison.';
    end if;
    v_statut := case when r.code = 'autre' then 'a_verifier' else 'visible' end;
    insert into talents (profil_id, code, precision, maniere, zone, statut)
    values (moi, r.code, v_prec, v_man, v_zone, v_statut)
    on conflict (profil_id, code, lower(coalesce(precision, '')))
    do update set maniere = excluded.maniere, zone = excluded.zone, maj_le = now()   -- le statut ne bouge pas (masqué reste masqué)
    returning id, (xmax = 0) into v_id, v_nouveau;
    if v_nouveau and r.code = 'autre' then nouveaux_autres := nouveaux_autres + 1; end if;
    garder := garder || v_id;
  end loop;
  -- Retirés par la personne : partent, sauf ceux que le bureau a masqués (gardés pour ne pas revenir par une nouvelle saisie)
  delete from talents where profil_id = moi and statut <> 'masque' and not (id = any(garder));
  if nouveaux_autres > 0 then
    perform notifier(_moderateurs_messages(), 'talents.verifier', 'Un talent à regarder', 'Un membre a écrit un talent « autre » : à regarder avant qu’il soit montré.',
                     '/admin#signalements', 'talents:verifier:' || to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'), 0::smallint, false);
  end if;
  return mes_talents();
end $$;

-- ---------------------------------------------------------------- 8. La rubrique : chercher par talent et par ville
create or replace function public.talents_chercher(p_code text default null, p_ville text default null, p_texte text default null,
                                                   p_limite int default 30, p_decalage int default 0)
returns setof jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
-- (coups_de_main)
declare moi uuid := auth.uid(); q text; v text;
begin
  perform _talent_exiger_membre();
  q := nullif(btrim(coalesce(p_texte, '')), '');
  q := case when q is null then null else '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  v := nullif(btrim(coalesce(p_ville, '')), '');
  return query
  with candidats as (
    select t.*, r.libelle, r.phrase, r.ordre, r.groupe
      from talents t join talents_ref r on r.code = t.code and r.actif
     where t.statut = 'visible' and t.profil_id <> moi
       and not (r.interdit_mineur and est_mineur(t.profil_id))       -- garde d'enfants, transport : jamais un mineur
  ), retenus as (
    select distinct c.profil_id from candidats c
     where (p_code is null or c.code = p_code)
       and (q is null or unaccent(lower(c.libelle || ' ' || c.phrase || ' ' || coalesce(c.precision, ''))) like unaccent(lower(q)))
       and (v is null or c.zone <> 'ville' or exists (select 1 from profils p where p.id = c.profil_id and unaccent(lower(p.ville)) = unaccent(lower(v))))
       and _talent_visible(moi, c.profil_id)
  )
  select jsonb_build_object(
           'id', p.id, 'prenom', coalesce(nullif(btrim(p.prenom), ''), 'Membre'),
           'initiale', nullif(upper(left(btrim(coalesce(nullif(p.nom_usage, ''), p.nom, '')), 1)), ''),
           'lien', _talent_lien(moi, p.id), 'ville', p.ville, 'mineur', est_mineur(p.id),
           'via_parent', est_mineur(p.id) and p.foyer_parent_id is distinct from moi,
           'mon_enfant', p.foyer_parent_id = moi,
           'talents', (select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'libelle', case when c.code in ('metier', 'autre') then c.precision else c.libelle end,
                                                           'precision', case when c.code in ('metier', 'autre') then null else c.precision end,
                                                           'maniere', c.maniere, 'zone', c.zone, 'cherche', (p_code is not null and c.code = p_code))
                                       order by (p_code is not null and c.code = p_code) desc, c.ordre)
                         from candidats c where c.profil_id = p.id))
    from retenus x join profils p on p.id = x.profil_id
   order by (v is not null and unaccent(lower(coalesce(p.ville, ''))) = unaccent(lower(v))) desc, p.prenom, p.id
   limit least(greatest(coalesce(p_limite, 30), 1), 60) offset greatest(coalesce(p_decalage, 0), 0);
end $$;

-- ---------------------------------------------------------------- 9. Solliciter : conversation privée + message relu, rien d'autre gardé
create or replace function public.talents_solliciter(p_talent uuid, p_message text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare moi uuid := auth.uid(); t talents; o profils; contact uuid; c uuid; rel talents_relations; txt text;
begin
  perform _talent_exiger_membre();
  -- Décision du 30/12 : comme la messagerie, Solliciter est réservé aux porteurs de la carte de membre
  if not porte_la_carte() then raise exception 'Solliciter est réservé aux membres qui ont leur carte : activez votre carte dans « Ma carte ».'; end if;
  txt := btrim(coalesce(p_message, ''));
  if char_length(txt) < 5 then raise exception 'Écrivez quelques mots avant d’envoyer.'; end if;
  if char_length(txt) > 1500 then raise exception 'Votre message est trop long : 1 500 caractères au plus.'; end if;
  select * into t from talents where id = p_talent;
  if t.id is null or t.statut <> 'visible' or not _talent_visible(moi, t.profil_id) then raise exception 'Ce talent n’est plus proposé.'; end if;
  select * into o from profils where id = t.profil_id;
  contact := o.id;
  if est_mineur(o.id) then
    if o.foyer_parent_id = moi then raise exception 'C’est votre enfant : parlez-lui directement.'; end if;
    if o.foyer_parent_id is null or not _profil_actif(o.foyer_parent_id) then raise exception 'Pour un enfant, la maison passe par son parent : demandez à un proche de faire le lien.'; end if;
    contact := o.foyer_parent_id;           -- jamais un adulte hors parent n'écrit à un enfant
  end if;
  if contact = moi then raise exception 'C’est votre propre talent.'; end if;
  if (select count(*) from talents_relations where demandeur_id = moi and cree_le > now() - interval '24 hours') >= 10 then
    raise exception 'Vous avez sollicité 10 personnes aujourd’hui : réessayez demain.';
  end if;
  c := ouvrir_conversation(contact);        -- carte de membre, blocages, règle des mineurs : la messagerie décide
  insert into messages (canal_id, contenu) values (c, txt);
  -- Une mise en relation par personne et par talent sur 30 jours (un deuxième message ne refait pas une carte « Merci »)
  select * into rel from talents_relations where demandeur_id = moi and offreur_id = o.id and code = t.code and cree_le > now() - interval '30 days'
   order by cree_le desc limit 1;
  if rel.id is null then
    insert into talents_relations (demandeur_id, offreur_id, contact_id, talent_id, code, canal_id)
    values (moi, o.id, contact, t.id, t.code, c) returning * into rel;
  end if;
  return jsonb_build_object('relation', rel.id, 'canal', c, 'avec', nom_affiche(contact));
end $$;

-- Mes mises en relation (pour « C'est fait »), 60 jours
create or replace function public.mes_mises_en_relation() returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
  select jsonb_build_object('id', x.id, 'prenom', coalesce(nullif(btrim(p.prenom), ''), 'Membre'), 'libelle', coalesce(case when x.code in ('metier', 'autre') then t.precision end, r.libelle),
                            'le', x.cree_le, 'fait_le', x.fait_le, 'canal', x.canal_id, 'merci_le', x.merci_le, 'via_parent', x.contact_id <> x.offreur_id,
                            'don_montant', case when x.merci_choix = 'don' then x.don_montant end, 'don_voie', case when x.merci_choix = 'don' then x.don_voie end,
                            'don_recu', x.don_recu_id is not null)
    from talents_relations x join profils p on p.id = x.offreur_id join talents_ref r on r.code = x.code
    left join talents t on t.id = x.talent_id
   where x.demandeur_id = auth.uid() and a_signe_charte() and x.cree_le > now() - interval '60 days'
   order by x.cree_le desc limit 20;
$$;

-- ---------------------------------------------------------------- 10. Merci : une seule carte par mise en relation
-- Marque la carte comme montrée et la renvoie (ou null). p_relation : à « C'est fait » ; sans : la plus ancienne de plus de 3 jours.
create or replace function public._talent_merci(rel talents_relations) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select case when rel.id is null then null else jsonb_build_object('relation', rel.id,
           'prenom', (select coalesce(nullif(btrim(prenom), ''), 'ce membre') from profils where id = rel.offreur_id),
           'libelle', (select libelle from talents_ref where code = rel.code)) end;
$$;
create or replace function public.talents_c_est_fait(p_relation uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare rel talents_relations;
begin
  perform _talent_exiger_membre();
  update talents_relations set fait_le = coalesce(fait_le, now()) where id = p_relation and demandeur_id = auth.uid() returning * into rel;
  if rel.id is null then raise exception 'Mise en relation introuvable.'; end if;
  if rel.merci_montre_le is not null or rel.merci_le is not null then return null; end if;
  update talents_relations set merci_montre_le = now() where id = rel.id;
  return _talent_merci(rel);
end $$;
create or replace function public.talents_merci_a_montrer() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare rel talents_relations;
begin
  if auth.uid() is null or not a_signe_charte() then return null; end if;
  update talents_relations set merci_montre_le = now()
   where id = (select id from talents_relations where demandeur_id = auth.uid() and merci_montre_le is null and merci_le is null
                 and cree_le < now() - interval '3 days' and cree_le > now() - interval '30 days' order by cree_le limit 1)
  returning * into rel;
  return _talent_merci(rel);
end $$;
-- La réponse à la carte : « don » (montant, voie) ou « plus_tard ». Une seule fois ; rien n'est relancé ensuite.
create or replace function public.talents_merci_repondre(p_relation uuid, p_choix text, p_montant numeric default null, p_voie text default null)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare rel talents_relations;
begin
  perform _talent_exiger_membre();
  if p_choix not in ('don', 'plus_tard') then raise exception 'Réponse inconnue.'; end if;
  if p_choix = 'don' and (p_montant is null or p_montant < 1 or p_montant > 500) then raise exception 'Indiquez un don entre 1 € et 500 €.'; end if;
  if p_choix = 'don' and coalesce(p_voie, '') not in ('en_ligne', 'tresorerie') then raise exception 'Choisissez comment donner.'; end if;
  update talents_relations set merci_le = now(), merci_montre_le = coalesce(merci_montre_le, now()), merci_choix = p_choix,
         don_montant = case when p_choix = 'don' then round(p_montant, 2) end, don_voie = case when p_choix = 'don' then p_voie end
   where id = p_relation and demandeur_id = auth.uid() and merci_le is null
  returning * into rel;
  if rel.id is null then
    if exists (select 1 from talents_relations where id = p_relation and demandeur_id = auth.uid()) then return 'deja'; end if;
    raise exception 'Mise en relation introuvable.';
  end if;
  return 'ok';
end $$;
-- Ouvre le don en ligne choisi sur la carte (circuit existant : ouvrir_paiement_en_ligne, objet « don ») ; une seule fois
create or replace function public.talents_ouvrir_don(p_relation uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare rel talents_relations; pai jsonb; st text;
begin
  perform _talent_exiger_membre();
  select * into rel from talents_relations where id = p_relation and demandeur_id = auth.uid() for update;
  if rel.id is null then raise exception 'Mise en relation introuvable.'; end if;
  if rel.merci_choix is distinct from 'don' or rel.don_voie is distinct from 'en_ligne' then raise exception 'Aucun don en ligne choisi.'; end if;
  if rel.don_montant is null or rel.don_montant < 1 or rel.don_montant > 500 then raise exception 'Indiquez un don entre 1 € et 500 €.'; end if;
  if rel.don_recu_id is not null then raise exception 'Merci, votre don est déjà fait.'; end if;
  if rel.don_paiement_id is not null then
    select statut into st from paiements_en_ligne where id = rel.don_paiement_id;
    if st = 'paye' then raise exception 'Merci, votre don est déjà fait.'; end if;
  end if;
  pai := ouvrir_paiement_en_ligne('don'::objet_paiement, rel.don_montant);
  update talents_relations set don_paiement_id = (pai->>'id')::uuid where id = rel.id;
  return pai || jsonb_build_object('libelle', 'Don à Diémé Kunda (Talents)');
end $$;

-- ---------------------------------------------------------------- 11. Signaler, masquer
create or replace function public.talents_signaler(p_talent uuid, p_motif text, p_precision text default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare t talents; nb int; dest uuid[];
begin
  perform _talent_exiger_membre();
  if p_motif is null or p_motif not in ('faux', 'arnaque', 'mineur', 'blessant', 'autre') then raise exception 'Choisissez un motif.'; end if;
  if p_motif = 'autre' and char_length(btrim(coalesce(p_precision, ''))) < 5 then raise exception 'Dites en quelques mots ce qui ne va pas.'; end if;
  if (select count(*) from talents_signalements where auteur_id = auth.uid() and le > now() - interval '24 hours') >= 10 then
    raise exception 'Vous avez fait 10 signalements aujourd’hui : le bureau les regarde d’abord.'; end if;
  select * into t from talents where id = p_talent;
  if t.id is null or t.statut = 'masque' or not _talent_visible(auth.uid(), t.profil_id) then raise exception 'Talent introuvable.'; end if;
  insert into talents_signalements (talent_id, auteur_id, motif, precision)
  values (t.id, auth.uid(), p_motif, nullif(left(btrim(coalesce(p_precision, '')), 300), ''))
  on conflict (talent_id, auteur_id) do nothing;
  if not found then return 'deja'; end if;
  select count(distinct auteur_id) into nb from talents_signalements where talent_id = t.id and statut = 'nouveau';
  if nb >= 3 and t.statut = 'visible' then
    update talents set statut = 'a_verifier', statut_le = now(), statut_par = null, statut_motif = 'Masqué en attendant : 3 signalements' where id = t.id;
  end if;
  dest := array(select x from unnest(_moderateurs_messages()) x where x is distinct from t.profil_id);
  perform notifier(dest, case when p_motif = 'mineur' then 'moderation.mineur' else 'moderation.nouveau' end,
                   case when p_motif = 'mineur' then 'Talent signalé : un enfant est concerné' else 'Un talent a été signalé' end,
                   'Ouvrez Signalements pour le regarder.', '/admin#signalements', 'talents:signal:' || t.id,
                   (case when p_motif = 'mineur' then 2 else 1 end)::smallint, false);
  return 'ok';
end $$;

-- Pour le bureau : les talents à regarder (« autre » nouveaux, signalés). Jamais d'échange privé : il n'y en a pas ici.
create or replace function public.talents_a_moderer() returns setof jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
begin
  if not _moderateur_messages() then raise exception 'Réservé à la présidence, au secrétariat et à la direction du pôle Communication.'; end if;
  return query
  select jsonb_build_object('id', t.id, 'qui', nom_affiche(t.profil_id), 'mineur', est_mineur(t.profil_id), 'libelle', r.libelle, 'precision', t.precision,
                            'maniere', t.maniere, 'statut', t.statut, 'motif_statut', t.statut_motif, 'depuis', coalesce(t.statut_le, t.maj_le),
                            'nb', (select count(*) from talents_signalements s where s.talent_id = t.id and s.statut = 'nouveau'),
                            'motifs', (select coalesce(jsonb_agg(distinct s.motif), '[]'::jsonb) from talents_signalements s where s.talent_id = t.id and s.statut = 'nouveau'),
                            'precisions', (select coalesce(jsonb_agg(s.precision order by s.le) filter (where s.precision is not null), '[]'::jsonb)
                                             from talents_signalements s where s.talent_id = t.id and s.statut = 'nouveau'),
                            'prioritaire', exists (select 1 from talents_signalements s where s.talent_id = t.id and s.statut = 'nouveau' and s.motif = 'mineur'),
                            'je_suis_concerne', t.profil_id = auth.uid())
    from talents t join talents_ref r on r.code = t.code
   where t.profil_id <> auth.uid()
     and (t.statut = 'a_verifier' or exists (select 1 from talents_signalements s where s.talent_id = t.id and s.statut = 'nouveau'))
   order by exists (select 1 from talents_signalements s where s.talent_id = t.id and s.statut = 'nouveau' and s.motif = 'mineur') desc, t.maj_le
   limit 200;
end $$;
create or replace function public.talents_moderer(p_talent uuid, p_decision text, p_motif text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare t talents;
begin
  if not _moderateur_messages() then raise exception 'Réservé à la présidence, au secrétariat et à la direction du pôle Communication.'; end if;
  if p_decision not in ('montrer', 'masquer') then raise exception 'Décision inconnue.'; end if;
  if p_decision = 'masquer' and char_length(btrim(coalesce(p_motif, ''))) < 5 then raise exception 'Écrivez le motif : la personne le recevra.'; end if;
  select * into t from talents where id = p_talent for update;
  if t.id is null then raise exception 'Talent introuvable.'; end if;
  if t.profil_id = auth.uid() then raise exception 'C’est votre talent : une autre personne du bureau décide.'; end if;
  update talents set statut = case when p_decision = 'montrer' then 'visible' else 'masque' end, statut_par = auth.uid(), statut_le = now(),
         statut_motif = case when p_decision = 'masquer' then left(btrim(p_motif), 300) end
   where id = t.id;
  update talents_signalements set statut = 'traite' where talent_id = t.id and statut = 'nouveau';
  if p_decision = 'masquer' then
    perform notifier(array[t.profil_id], 'talents.masque', 'Un de vos talents n’est plus montré',
                     'Le bureau l’a retiré de la rubrique Talents : ' || left(btrim(p_motif), 200), '/espace#moi/talents', 'talents:masque:' || t.id, 1::smallint, false);
  end if;
end $$;

-- ---------------------------------------------------------------- 12. Le compteur sans nom (rapport d'AG)
create or replace function public.talents_compteur(p_du date default null, p_au date default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare du timestamptz := coalesce(p_du, date_trunc('year', now())::date)::timestamptz; au timestamptz := (coalesce(p_au, current_date) + 1)::timestamptz;
begin
  if not (_moderateur_messages() or voit_finances() or est_gouvernement()) then raise exception 'Réservé au bureau.'; end if;
  return jsonb_build_object(
    'du', du::date, 'au', (au - interval '1 day')::date,
    'membres_qui_proposent', (select count(distinct profil_id) from talents where statut = 'visible'),
    'talents_proposes', (select count(*) from talents where statut = 'visible'),
    'mises_en_relation', (select count(*) from talents_relations where cree_le >= du and cree_le < au),
    'faites', (select count(*) from talents_relations where cree_le >= du and cree_le < au and fait_le is not null),
    'dons_annonces', (select count(*) from talents_relations where cree_le >= du and cree_le < au and merci_choix = 'don'),
    'montant_annonce', (select coalesce(sum(don_montant), 0) from talents_relations where cree_le >= du and cree_le < au and merci_choix = 'don'),
    'a_remettre_tresorerie', (select coalesce(sum(don_montant), 0) from talents_relations where cree_le >= du and cree_le < au and merci_choix = 'don' and don_voie = 'tresorerie' and don_recu_id is null),
    'dons_tresorerie_recus', (select count(*) from talents_relations x join paiements p on p.id = x.don_recu_id
                               where x.cree_le >= du and x.cree_le < au and x.don_voie = 'tresorerie'),
    'montant_tresorerie_recu', (select coalesce(sum(p.montant), 0) from talents_relations x join paiements p on p.id = x.don_recu_id
                                 where x.cree_le >= du and x.cree_le < au and x.don_voie = 'tresorerie'),
    'affectation', 'Ressources générales de la maison (754 Dons, sans affectation) : jamais le Fonds d’avenir',
    'dons_en_ligne_recus', (select count(*) from talents_relations x join paiements_en_ligne p on p.id = x.don_paiement_id
                             where x.cree_le >= du and x.cree_le < au and p.statut = 'paye'),
    'montant_en_ligne_recu', (select coalesce(sum(p.montant), 0) from talents_relations x join paiements_en_ligne p on p.id = x.don_paiement_id
                               where x.cree_le >= du and x.cree_le < au and p.statut = 'paye'),
    'montant_recu', (select coalesce(sum(p.montant), 0) from talents_relations x join paiements p on p.id = x.don_recu_id
                      where x.cree_le >= du and x.cree_le < au)
                  + (select coalesce(sum(l.montant), 0) from talents_relations x join paiements_en_ligne l on l.id = x.don_paiement_id
                      where x.cree_le >= du and x.cree_le < au and l.statut = 'paye' and x.don_recu_id is null),
    'par_groupe', (select coalesce(jsonb_object_agg(g, n), '{}'::jsonb) from (
                     select r.groupe g, count(*) n from talents_relations x join talents_ref r on r.code = x.code
                      where x.cree_le >= du and x.cree_le < au group by r.groupe) z));
end $$;

-- ---------------------------------------------------------------- 14. Comptabilité des dons « Talents » (décision du 30/12)
-- Un don « Talents » n'est PAS un don au Fonds d'avenir : il va aux ressources générales de la maison (754 Dons, sans
-- affectation) et se lit « Talents » dans le compteur et le rapport d'AG. Il est reconnu par son lien avec la mise en relation :
--   en ligne : talents_relations.don_paiement_id → paiements_en_ligne (libellé HelloAsso « Don à Diémé Kunda (Talents) »)
--              → reçu HA-… rapproché ici à la confirmation (don_recu_id), note « Don Talents (paiement en ligne HelloAsso) » ;
--   trésorerie : talents_encaisser_don → encaisser (objet don, note « Don Talents ») → don_recu_id (« à remettre » → « reçu »).

-- Ce reçu est-il un don « Talents » ?
create or replace function public._paiement_talents(p_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_id is not null and (
       exists (select 1 from talents_relations x where x.don_recu_id = p_id)
    or exists (select 1 from talents_relations x join paiements_en_ligne l on l.id = x.don_paiement_id
                 join paiements p on p.numero_recu = l.numero_recu where p.id = p_id));
$$;

-- Rapprochement du paiement en ligne Talents à sa confirmation (quel que soit le chemin : webhook, retour, rattrapage)
create or replace function public._talent_trg_don_en_ligne() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare pid uuid;
begin
  if new.statut = 'paye' and new.numero_recu is not null and new.objet = 'don'
     and exists (select 1 from talents_relations where don_paiement_id = new.id and don_recu_id is null) then
    select id into pid from paiements where numero_recu = new.numero_recu and sens = 'encaissement' limit 1;
    if pid is not null then
      update talents_relations set don_recu_id = pid, don_recu_le = coalesce(new.paye_le, now())
       where don_paiement_id = new.id and don_recu_id is null;
      -- Le registre le dit (jamais bloquant : un exercice clos refuse la retouche, le rapprochement reste fait)
      begin
        update paiements set note = 'Don Talents (paiement en ligne HelloAsso)' where id = pid and note = 'Paiement en ligne HelloAsso';
      exception when others then null;
      end;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists zz_talents_don_en_ligne on public.paiements_en_ligne;
create trigger zz_talents_don_en_ligne after update of statut, numero_recu on public.paiements_en_ligne
  for each row when (new.statut = 'paye' and new.objet = 'don') execute function public._talent_trg_don_en_ligne();
-- Rattrapage : dons Talents déjà payés en ligne avant ce lot
update public.talents_relations x set don_recu_id = p.id, don_recu_le = coalesce(l.paye_le, now())
  from public.paiements_en_ligne l join public.paiements p on p.numero_recu = l.numero_recu and p.sens = 'encaissement'
 where l.id = x.don_paiement_id and l.statut = 'paye' and x.don_recu_id is null;

-- Trésorerie : les dons Talents annoncés « à remettre » (le nom du donateur, jamais le talent ni la personne sollicitée)
create or replace function public.talents_dons_a_remettre() returns setof jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
begin
  if not (est_tresorerie() or voit_finances()) then raise exception 'Réservé à la trésorerie et au bureau.'; end if;
  return query
  select jsonb_build_object('id', x.id, 'profil_id', x.demandeur_id, 'donateur', nom_affiche(x.demandeur_id), 'montant', x.don_montant,
                            'annonce_le', coalesce(x.merci_le, x.cree_le))
    from talents_relations x
   where x.merci_choix = 'don' and x.don_voie = 'tresorerie' and x.don_recu_id is null
   order by coalesce(x.merci_le, x.cree_le)
   limit 300;
end $$;

-- Trésorerie : encaisser un don Talents remis en main propre (reçu « Don Talents », rapproché du compteur)
create or replace function public.talents_encaisser_don(p_relation uuid, p_moyen moyen_paiement, p_montant numeric default null, p_reference text default null)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
-- (coups_de_main)
declare rel talents_relations; m numeric; n text; pid uuid;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau.'; end if;
  select * into rel from talents_relations where id = p_relation for update;
  if rel.id is null or rel.merci_choix is distinct from 'don' then raise exception 'Don Talents introuvable.'; end if;
  if rel.don_recu_id is not null then
    raise exception 'Ce don Talents est déjà reçu (reçu %).', (select numero_recu from paiements where id = rel.don_recu_id);
  end if;
  if rel.don_voie is distinct from 'tresorerie' then raise exception 'Ce don a été choisi en ligne : il arrive par HelloAsso.'; end if;
  m := round(coalesce(p_montant, rel.don_montant), 2);
  if m is null or m < 1 or m > 500 then raise exception 'Indiquez un don entre 1 € et 500 €.'; end if;
  -- Le circuit commun (droits, registre, journal, exercice) ; la mise en relation garantit qu'on n'encaisse pas deux fois
  n := encaisser(rel.demandeur_id, 'don'::objet_paiement, m, p_moyen, 'Don Talents', nullif(btrim(coalesce(p_reference, '')), ''), true, null);
  select id into pid from paiements where numero_recu = n;
  update talents_relations set don_recu_id = pid, don_recu_le = now(), don_montant = m where id = rel.id;
  return n;
end $$;

-- (la garde d'empreintes de ces trois fonctions est en tête du fichier, avant toute écriture)

-- (avenir) Total des dons affectés au fonds : les dons HelloAsso hors cagnotte y vont d'office, SAUF un don « Talents »
CREATE OR REPLACE FUNCTION public._avenir_dons_total()
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (coups_de_main) un don « Talents » va aux ressources générales (754), jamais au Fonds d'avenir
  with affectes as (
    select p.id from paiements p
     where p.objet = 'don' and p.sens = 'encaissement'
       and ((p.cagnotte_id is null and p.evenement_id is null and coalesce(p.reference, '') like 'HA-%')
            or exists (select 1 from avenir_dons a where a.paiement_id = p.id))
       and not _paiement_talents(p.id))
  select coalesce(sum(case when p.sens = 'remboursement' then -p.montant else p.montant end), 0)
    from paiements p where p.id in (select id from affectes) or p.origine_id in (select id from affectes);
$function$;

CREATE OR REPLACE FUNCTION public.dons_affectables_avenir()
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (tresorerie) dons hors cagnotte et hors activité (un an) ; ceux de HelloAsso hors cagnotte vont d'office au fonds
  -- (coups_de_main) sauf les dons « Talents » : ressources générales de la maison (754), jamais affectables au fonds
  select jsonb_build_object('id', p.id, 'numero_recu', p.numero_recu, 'le', p.created_at, 'montant', p.montant, 'moyen', p.moyen,
           'donateur', coalesce(p.payeur_nom, '—'),
           'rembourse', coalesce((select sum(y.montant) from paiements y where y.origine_id = p.id and y.sens = 'remboursement'), 0),
           'affecte', exists (select 1 from avenir_dons a where a.paiement_id = p.id),
           'automatique', coalesce(p.reference, '') like 'HA-%')
    from paiements p
   where voit_finances() and p.objet = 'don' and p.sens = 'encaissement' and p.cagnotte_id is null and p.evenement_id is null
     and p.created_at > now() - interval '400 days'
     and not _paiement_talents(p.id)
   order by p.created_at desc
   limit 500;
$function$;

CREATE OR REPLACE FUNCTION public.affecter_don_avenir(p_paiement uuid, p_oui boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if _avenir_signataire(null) is null then raise exception 'Réservé au président et à la trésorière.'; end if;
  if not exists (select 1 from paiements where id = p_paiement and objet = 'don' and sens = 'encaissement' and cagnotte_id is null) then
    raise exception 'Seul un don (hors cagnotte) peut être affecté au fonds d’avenir.'; end if;
  -- (coups_de_main) un don « Talents » va aux ressources générales de la maison (754 Dons, sans affectation)
  if p_oui and _paiement_talents(p_paiement) then
    raise exception 'Un don « Talents » va aux ressources générales de la maison : il ne s’affecte pas au Fonds d’avenir.'; end if;
  if p_oui then insert into avenir_dons (paiement_id, affecte_par) values (p_paiement, auth.uid()) on conflict do nothing;
  else delete from avenir_dons where paiement_id = p_paiement; end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), case when p_oui then 'avenir_don_affecte' else 'avenir_don_desaffecte' end, 'paiements', p_paiement::text, '{}'::jsonb);
end $function$;
-- Un don Talents affecté à la main avant ce lot : il revient aux ressources générales
delete from public.avenir_dons a where public._paiement_talents(a.paiement_id);

-- ---------------------------------------------------------------- 13. Droits d'exécution
do $$
declare f text;
begin
  foreach f in array array['public._talent_personne(uuid)', 'public._talent_proche(uuid,uuid)', 'public._talent_lien(uuid,uuid)',
                           'public._talent_visible(uuid,uuid)', 'public._talent_exiger_membre()', 'public._talent_merci(talents_relations)',
                           'public._paiement_talents(uuid)', 'public._talent_trg_don_en_ligne()']
  loop execute format('revoke all on function %s from public, anon, authenticated', f); end loop;
  foreach f in array array['public.mes_talents()', 'public.enregistrer_mes_talents(jsonb)', 'public.talents_chercher(text,text,text,integer,integer)',
                           'public.talents_solliciter(uuid,text)', 'public.mes_mises_en_relation()', 'public.talents_c_est_fait(uuid)',
                           'public.talents_merci_a_montrer()', 'public.talents_merci_repondre(uuid,text,numeric,text)', 'public.talents_ouvrir_don(uuid)',
                           'public.talents_signaler(uuid,text,text)', 'public.talents_a_moderer()', 'public.talents_moderer(uuid,text,text)',
                           'public.talents_compteur(date,date)', 'public.talents_dons_a_remettre()',
                           'public.talents_encaisser_don(uuid,moyen_paiement,numeric,text)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- 15. Contrôle final et notice
do $fin$
declare n_fct int; n_anon int; n_rls int;
begin
  if pg_temp.emp('_avenir_dons_total') <> 'a90e19c1' or pg_temp.emp('dons_affectables_avenir') <> 'e4bdf26f' or pg_temp.emp('affecter_don_avenir') <> '7f955d79' then
    raise exception 'talents : empreintes finales inattendues (%, %, %)', pg_temp.emp('_avenir_dons_total'), pg_temp.emp('dons_affectables_avenir'), pg_temp.emp('affecter_don_avenir');
  end if;
  select count(*) into n_rls from pg_class where relnamespace = 'public'::regnamespace and relname in ('talents_ref', 'talents', 'talents_relations', 'talents_signalements') and relrowsecurity;
  if n_rls <> 4 then raise exception 'talents : RLS absente sur une table du lot (% / 4)', n_rls; end if;
  select count(*), count(*) filter (where has_function_privilege('anon', p.oid, 'execute')) into n_fct, n_anon
    from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'talents\_%' or p.proname like '\_talent\_%' or p.proname in ('mes_talents', 'enregistrer_mes_talents', 'mes_mises_en_relation', '_paiement_talents'));
  if n_fct <> 23 then raise exception 'talents : % fonctions du lot au lieu de 23', n_fct; end if;
  if n_anon <> 0 then raise exception 'talents : % fonction(s) du lot ouvertes à anon', n_anon; end if;
  if exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and table_name in ('talents_ref', 'talents', 'talents_relations', 'talents_signalements')) then
    raise exception 'talents : une table du lot est ouverte à anon';
  end if;
  raise notice 'talents : appliqué (4 tables en RLS, 23 fonctions dont 0 pour anon ; _avenir_dons_total a90e19c1, dons_affectables_avenir e4bdf26f, affecter_don_avenir 7f955d79 ; catalogue % talents).',
    (select count(*) from talents_ref where actif);
end $fin$;
