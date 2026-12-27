-- =====================================================================
--  DIÉMÉ KUNDA : listes qui apprennent et saisie assistée — VERSION 2 (remplace saisie_listes.sql)
--  Fichier : saisie_listes_v2.sql   (NON APPLIQUÉ EN PRODUCTION)
--  Conception : /home/claude/acteurs/V5-saisie-assistee.md ; notes front : /home/claude/acteurs/V6-saisie-front-NOTES.md
--
--  Relu contre le schéma RÉEL de production (27/12/2026, après backoffice_dossier.sql + backoffice_fiches.sql) :
--  les définitions de village_cle, _village_existant, _village_pour, proposer_village, valider_village, chercher_villages,
--  liste_villages, fusionner_villages, chercher_proche, repertoire, est_gouvernement, est_secretariat sont identiques
--  (md5) à la base de test locale reconstruite depuis la production.
--
--  Corrections par rapport à saisie_listes.sql (v1) :
--   - _village_pour était recréée SANS revoke : en production elle n'est exécutable que par postgres/service_role ;
--     la v1 l'aurait ouverte à anon/authenticated (droits par défaut de Supabase) => n'importe qui pouvait créer un
--     village « proposé par » un autre. v2 : revoke explicite.
--   - la politique r_villages (« tout connecté lit tout ») laissait lire en direct les villages NON validés :
--     v2 la restreint (validé, ou proposé par moi, ou porté par ma fiche, ou bureau).
--   - les libellés existants de ref_langues ne sont PAS renommés (« Joola » reste « Joola ») : les alias suffisent à la
--     recherche, et le front (guides/connus.ts, Membres, Pôles) compare des libellés.
--   - un membre qui retape une langue / un village déjà proposé par un autre (non validé) le lit quand même
--     (il est dans SA fiche) : sinon son profil afficherait un code sans nom.
--   - section 5 : seulement les questions qui EXISTENT en production (v1 visait domaine/age d'emploi:trouver-un-emploi,
--     qui/pour_qui de santé et papiers : absents). Mise à jour seulement si la question change (aucune écriture au rejeu).
--   - ajouts : chercher_proche (consentement au répertoire), mes_proches_membres, chercher_parrain, definir_parrain,
--     liste_villages avec pays/région, repertoire « parle joola » compte les parlers rattachés, limites anti-abus.
--
--  Rejouable (testé deux fois de suite sans erreur) : IF NOT EXISTS, ON CONFLICT, DROP FUNCTION IF EXISTS, mises à jour
--  conditionnelles. Une transaction par section.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. LANGUES : la table de référence apprend
-- ---------------------------------------------------------------------
begin;

alter table ref_langues add column if not exists valide      boolean     not null default true;
alter table ref_langues add column if not exists alias       text[]      not null default '{}';
alter table ref_langues add column if not exists cle         text;
alter table ref_langues add column if not exists parent      text;
alter table ref_langues add column if not exists propose_par uuid;
alter table ref_langues add column if not exists cree_le     timestamptz not null default now();
alter table ref_langues add column if not exists nb          integer     not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ref_langues_parent_fkey') then
    alter table ref_langues add constraint ref_langues_parent_fkey foreign key (parent) references ref_langues(code) on update cascade on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ref_langues_propose_par_fkey') then
    alter table ref_langues add constraint ref_langues_propose_par_fkey foreign key (propose_par) references profils(id) on delete set null;
  end if;
end $$;

create or replace function _ref_langues_cle() returns trigger language plpgsql set search_path = public, extensions, pg_temp as $$
begin new.libelle := btrim(regexp_replace(new.libelle, '\s+', ' ', 'g')); new.cle := village_cle(new.libelle); return new; end $$;
drop trigger if exists ref_langues_cle on ref_langues;
create trigger ref_langues_cle before insert or update of libelle on ref_langues for each row execute function _ref_langues_cle();
update ref_langues set cle = village_cle(libelle) where cle is distinct from village_cle(libelle);
create unique index if not exists ref_langues_cle_uniq on ref_langues(cle);

-- « Autre langue » n'est plus montré (saisie libre à la place) ; le code reste pour les profils qui l'ont coché.
update ref_langues set ordre = 999 where code = 'autre' and ordre <> 999;

-- Alias des langues existantes (libellés inchangés). Posés seulement si la liste d'alias est encore vide (rejeu sans écraser le bureau).
update ref_langues r set alias = x.a from (values
  ('joola',    array['diola','jola','dyola','djola']),
  ('mandinka', array['mandingue','mandinko','socé','soce']),
  ('pulaar',   array['peul','fula','fulfulde','poular','pular','peulh']),
  ('creole',   array['kriol','creole portugais','crioulo','creole de casamance']),
  ('manjak',   array['manjaque','manjack','mandjak']),
  ('mancagne', array['mankanya','mancanha']),
  ('balante',  array['balanta']),
  ('serere',   array['serer','sereer']),
  ('francais', array['french']),
  ('anglais',  array['english']),
  ('wolof',    array['ouolof'])
) as x(code, a) where r.code = x.code and r.alias = '{}';

-- Liste large (validée d'emblée). Parlers joola rattachés à « joola » : à faire relire par le pôle Culture.
insert into ref_langues (code, libelle, ordre, alias, parent) values
  ('joola_fogny',    'Joola fogny',            20, array['fooñi','fonyi','fogni'],           'joola'),
  ('joola_kasa',     'Joola kasa',             21, array['kasa','cassa'],                     'joola'),
  ('joola_buluf',    'Joola buluf',            22, array['bliss','buluf'],                    'joola'),
  ('joola_karon',    'Joola karon',            23, array['karon'],                            'joola'),
  ('joola_kwatay',   'Joola kwatay',           24, array['kwaatay','kuwaatay'],               'joola'),
  ('joola_eegimaa',  'Joola eegimaa (banjal)', 25, array['banjal','bandial','eegimaa'],       'joola'),
  ('joola_gusilay',  'Joola gusilay',          26, array['gusilay','gusiilay'],               'joola'),
  ('joola_keerak',   'Joola keerak',           27, array['keerak','kerak'],                   'joola'),
  ('joola_mlomp',    'Joola de Mlomp',         28, array['mlomp','gulompaay'],                'joola'),
  ('joola_huluf',    'Joola huluf (ayun)',     29, array['huluf','ayun','oussouye'],          'joola'),
  ('bainouk',        'Baïnouk',                30, array['bainouck','banyum','gunyaamolo'],   null),
  ('bayot',          'Bayot',                  31, array['baiot'],                            null),
  ('balante_ganja',  'Balante ganja',          32, array['ganja'],                            'balante'),
  ('soninke',        'Soninké',                33, array['sarakolé','sarakole','sooninke'],   null),
  ('bambara',        'Bambara',                34, array['bamanankan'],                       null),
  ('dioula',         'Dioula (jula, Côte d’Ivoire, Burkina)', 35, array['jula','dyula'],      null),
  ('malinke_guinee', 'Malinké de Guinée',      36, array['maninka','malinke'],                null),
  ('soussou',        'Soussou',                37, array['susu'],                             null),
  ('bassari',        'Bassari',                38, array['oniyan'],                           null),
  ('badiaranke',     'Badiaranké',             39, array['badyara','pajadinca'],              null),
  ('papel',          'Papel',                  40, array['pepel'],                            null),
  ('lingala',        'Lingala',                41, array['ngala'],                            null),
  ('kikongo',        'Kikongo',                42, array['kongo','kituba'],                   null),
  ('swahili',        'Swahili',                43, array['kiswahili'],                        null),
  ('ewe',            'Éwé',                    44, array['ewe'],                              null),
  ('yoruba',         'Yoruba',                 45, array[]::text[],                           null),
  ('haoussa',        'Haoussa',                46, array['hausa'],                            null),
  ('moore',          'Mooré',                  47, array['more','mossi'],                     null),
  ('creole_capverdien','Créole cap-verdien',   50, array['kabuverdianu','capverdien'],        'creole'),
  ('creole_bissau',  'Créole de Guinée-Bissau',51, array['kriol bissau','crioulo da guine'],  'creole'),
  ('creole_haitien', 'Créole haïtien',         52, array['kreyol','kreyòl','haitien'],        null),
  ('creole_antillais','Créole antillais (Guadeloupe, Martinique)', 53, array['creole guadeloupeen','creole martiniquais','kreyol gwadloup','kreyol matnik'], null),
  ('creole_guyanais','Créole guyanais',        54, array[]::text[],                           null),
  ('creole_reunionnais','Créole réunionnais',  55, array['kreol'],                            null),
  ('arabe',          'Arabe',                  60, array['darija'],                           null),
  ('berbere',        'Tamazight (berbère, kabyle)', 61, array['kabyle','tamazight','amazigh','chleuh'], null),
  ('italien',        'Italien',                62, array[]::text[],                           null),
  ('allemand',       'Allemand',               63, array[]::text[],                           null),
  ('neerlandais',    'Néerlandais',            64, array['hollandais','flamand'],             null),
  ('turc',           'Turc',                   65, array[]::text[],                           null),
  ('chinois',        'Chinois',                66, array['mandarin','cantonais'],             null),
  ('russe',          'Russe',                  67, array[]::text[],                           null),
  ('lsf',            'Langue des signes française (LSF)', 70, array['langue des signes','signes'], null)
on conflict (code) do nothing;

-- Langues portées par MA fiche (pour lire le nom d'une proposition non validée que j'ai cochée).
create or replace function _mes_langues() returns text[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select langues_codes from profils where id = auth.uid()), '{}'::text[])
$$;
-- anon aussi : la politique ci-dessous l'appelle même pour un visiteur (renvoie alors une liste vide).
revoke all on function _mes_langues() from public;
grant execute on function _mes_langues() to anon, authenticated;

drop policy if exists r_ref_langues on ref_langues;
create policy r_ref_langues on ref_langues for select
  using (valide or (auth.uid() is not null and (propose_par = auth.uid() or code = any(_mes_langues()) or est_gouvernement() or est_secretariat())));
drop policy if exists w_ref_langues on ref_langues;
create policy w_ref_langues on ref_langues for all to authenticated
  using (est_gouvernement() or est_secretariat()) with check (est_gouvernement() or est_secretariat());

-- V6-corrections I2 / I3 -----------------------------------------------------------------------------------------
-- sensible : langue qui peut révéler un handicap (langue des signes, braille, LPC…). Elle reste proposée à la saisie
--   (la personne peut la cocher pour elle), mais n'est JAMAIS montrée aux autres membres ni au bureau, jamais filtrable
--   dans le répertoire, jamais comptée dans les chiffres des pôles. Seule la personne la voit dans sa fiche.
-- ecartee_le / ecartee_par : « Écarter » MASQUE une proposition (réversible, rien n'est retiré des fiches) ; voir § 2.
alter table ref_langues add column if not exists sensible    boolean     not null default false;
alter table ref_langues add column if not exists ecartee_le  timestamptz;
alter table ref_langues add column if not exists ecartee_par uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ref_langues_ecartee_par_fkey') then
    alter table ref_langues add constraint ref_langues_ecartee_par_fkey foreign key (ecartee_par) references profils(id) on delete set null;
  end if;
end $$;

-- Motif « langue qui peut révéler un handicap » (sur la clé normalisée : minuscules, sans accents).
create or replace function _langue_sensible(p_texte text) returns boolean language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_texte, '') ~* '(signe|braille|\mlsf\M|\masl\M|\mlpc\M|parlee completee|parle complete|makaton|dactylolog|malentendant|sourd)'
$$;
update ref_langues set sensible = true
 where not sensible and (code = 'lsf' or _langue_sensible(libelle) or _langue_sensible(cle)
                         or exists (select 1 from unnest(alias) a where _langue_sensible(a)));

-- Codes de langue qu'un appelant a le droit de voir sur la fiche d'un AUTRE (p_concerne = profil de la personne) :
--   la personne elle-même voit tout ; les autres : langues validées, non sensibles, non écartées ;
--   une proposition non validée (non sensible, non écartée) est vue de son auteur et du bureau.
-- Interne (appelée par les fonctions SECURITY DEFINER) : pas d'exécution directe depuis le navigateur.
create or replace function _langues_visibles(p_codes text[], p_concerne uuid) returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_codes is null then '{}'::text[]
    when auth.uid() is not null and auth.uid() = p_concerne then p_codes
    else coalesce((select array_agg(u.c order by u.o) from unnest(p_codes) with ordinality u(c, o) join ref_langues r on r.code = u.c
                    where not r.sensible and r.ecartee_le is null
                      and (r.valide or (auth.uid() is not null and (r.propose_par = auth.uid() or est_gouvernement() or est_secretariat())))),
                  '{}'::text[])
  end
$$;
revoke all on function _langue_sensible(text), _langues_visibles(text[], uuid) from public, anon, authenticated;

commit;


-- ---------------------------------------------------------------------
-- 2. LANGUES : chercher, proposer, valider, fusionner, écarter
-- ---------------------------------------------------------------------
begin;

drop function if exists chercher_langues(text, integer);
create function chercher_langues(q text, n integer default 8)
returns table(code text, libelle text, parent text, parent_libelle text, valide boolean, proche boolean)
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with k as (select village_cle(q) c),
  base as (
    select l.code, l.libelle, l.parent, l.valide, l.ordre,
      (l.cle like k.c || '%' or l.cle like '%' || k.c || '%' or l.code = k.c
        or exists (select 1 from unnest(l.alias) a where village_cle(a) like k.c || '%')) as debut,
      greatest(similarity(l.cle, k.c), coalesce((select max(similarity(village_cle(a), k.c)) from unnest(l.alias) a), 0)) as sim
    from ref_langues l, k
    where k.c is not null and l.code <> 'autre' and l.ecartee_le is null
      and (l.valide or (auth.uid() is not null and (l.propose_par = auth.uid() or l.code = any(_mes_langues()) or est_gouvernement() or est_secretariat())))
  )
  select b.code, b.libelle, b.parent, (select p.libelle from ref_langues p where p.code = b.parent), b.valide, not b.debut
  from base b where b.debut or b.sim >= 0.3
  order by b.debut desc, b.valide desc, b.ordre, b.sim desc, b.libelle
  limit least(greatest(coalesce(n, 8), 1), 20)
$$;

-- Saisie libre d'une langue absente : renvoie la langue existante (même clé, même code ou alias), sinon crée une
-- proposition non validée. Renvoie {code, libelle, valide, nouvelle}.
drop function if exists proposer_langue(text);
create function proposer_langue(p_libelle text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c text := village_cle(p_libelle); r ref_langues; bureau boolean := est_gouvernement() or est_secretariat();
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour ajouter une langue.'; end if;
  if c is null or char_length(btrim(coalesce(p_libelle, ''))) < 2 or char_length(btrim(p_libelle)) > 60 then
    raise exception 'Écrivez le nom de la langue (2 à 60 lettres).';
  end if;
  select * into r from ref_langues where cle = c or code = c
     or exists (select 1 from unnest(alias) a where village_cle(a) = c) order by valide desc limit 1;
  if r.code is not null then
    update ref_langues set nb = nb + 1 where code = r.code;
    return jsonb_build_object('code', r.code, 'libelle', r.libelle, 'valide', r.valide, 'nouvelle', false);
  end if;
  if not bureau and (select count(*) from ref_langues where propose_par = auth.uid() and not valide) >= 10 then
    raise exception 'Vous avez déjà proposé plusieurs langues : le bureau les vérifie avant d’en ajouter d’autres.';
  end if;
  -- (une langue écartée retapée est renvoyée telle quelle ci-dessus : elle reste masquée, seule la personne la voit)
  insert into ref_langues (code, libelle, ordre, valide, propose_par, nb, sensible)
    values ('x_' || left(c, 40), left(initcap(btrim(p_libelle)), 60), case when bureau then 100 else 500 end, bureau, auth.uid(), 1,
            _langue_sensible(p_libelle) or _langue_sensible(c))
    on conflict (code) do update set nb = ref_langues.nb + 1
    returning * into r;
  return jsonb_build_object('code', r.code, 'libelle', r.libelle, 'valide', r.valide, 'nouvelle', true);
end $$;

-- Valider (et corriger l'orthographe : l'ancien libellé devient un alias), rattacher à une langue mère.
create or replace function valider_langue(p_code text, p_libelle text default null, p_parent text default null)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare ancien text;
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  select libelle into ancien from ref_langues where code = p_code;
  if ancien is null then raise exception 'Langue introuvable.'; end if;
  if nullif(btrim(p_parent), '') is not null and (p_parent = p_code or not exists (select 1 from ref_langues where code = p_parent and valide)) then
    raise exception 'Langue mère introuvable.';
  end if;
  if nullif(btrim(p_libelle), '') is not null and exists (select 1 from ref_langues where cle = village_cle(p_libelle) and code <> p_code) then
    raise exception 'Cette langue existe déjà : fusionnez plutôt les deux.';
  end if;
  update ref_langues set valide = true, ecartee_le = null, ecartee_par = null,
    libelle = coalesce(nullif(btrim(p_libelle), ''), libelle),
    parent  = case when p_parent is null then parent else nullif(btrim(p_parent), '') end,
    ordre   = case when ordre >= 500 then 100 else ordre end,
    alias   = case when nullif(btrim(p_libelle), '') is not null and village_cle(p_libelle) <> village_cle(ancien)
                    and not ancien = any(alias) then array_append(alias, ancien) else alias end
  where code = p_code;
end $$;

-- Fusionner « lingalla » dans « lingala » : les profils suivent, l'orthographe retirée devient un alias.
create or replace function fusionner_langues(p_garder text, p_retirer text)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r ref_langues;
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  if p_garder = p_retirer then raise exception 'Choisissez deux langues différentes.'; end if;
  if p_retirer = 'autre' then raise exception '« Autre langue » ne se fusionne pas.'; end if;
  select * into r from ref_langues where code = p_retirer;
  if r.code is null or not exists (select 1 from ref_langues where code = p_garder) then raise exception 'Langue introuvable.'; end if;
  update profils set langues_codes = (select array_agg(distinct x) from unnest(array_replace(langues_codes, p_retirer, p_garder)) x)
    where p_retirer = any(langues_codes);
  update ref_langues set parent = p_garder where parent = p_retirer;
  update ref_langues set alias = (select coalesce(array_agg(distinct a), '{}') from unnest(alias || r.alias || array[r.libelle]) a where village_cle(a) is distinct from cle),
                         nb = nb + r.nb
    where code = p_garder;
  delete from ref_langues where code = p_retirer;
end $$;

-- Écarter une proposition qui n'est pas une langue (V6-corrections I2) : MASQUAGE RÉVERSIBLE, rien n'est supprimé.
--   - la ligne reste dans ref_langues (ecartee_le, ecartee_par) ; le code reste dans les fiches qui l'avaient coché ;
--   - invisible des autres membres et du bureau hors de l'écran « Listes à enrichir » : ni liste, ni recherche, ni
--     répertoire, ni chiffres des pôles (_langues_visibles, chercher_langues, vue_pole) ;
--   - la personne la voit encore dans sa fiche et est prévenue (elle peut la corriger) ;
--   - retablir_langue(code) annule. Une langue validée se fusionne, elle ne s'écarte pas.
create or replace function ecarter_langue(p_code text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r ref_langues;
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  select * into r from ref_langues where code = p_code;
  if r.code is null then raise exception 'Langue introuvable.'; end if;
  if r.valide then raise exception 'Une langue validée se fusionne, elle ne s’écarte pas.'; end if;
  if r.ecartee_le is not null then return; end if;
  update ref_langues set ecartee_le = now(), ecartee_par = auth.uid() where code = p_code;
  perform notifier(array(select p.id from profils p where p_code = any(p.langues_codes)), 'liste.langue_ecartee',
    'Une langue de votre fiche n’a pas été retenue',
    'Votre langue « ' || r.libelle || ' » n’a pas été retenue dans la liste. Elle reste dans votre fiche, visible de vous seul : vous pouvez la corriger ou la préciser.',
    '/espace', 'langue-ecartee:' || p_code, 0::smallint, false);
end $$;

-- Rétablir une langue écartée (elle redevient une proposition « à vérifier »).
create or replace function retablir_langue(p_code text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  update ref_langues set ecartee_le = null, ecartee_par = null where code = p_code;
  if not found then raise exception 'Langue introuvable.'; end if;
end $$;

-- Écran du bureau : les langues, leur langue mère, le nombre de membres qui les parlent.
-- Langue sensible : nombre de membres NON communiqué (null) ; colonnes sensible et ecartee ajoutées à la fin.
drop function if exists liste_langues();
create function liste_langues()
returns table(code text, libelle text, parent text, valide boolean, alias text[], membres integer, nb integer, cree_le timestamptz, propose_par_nom text,
              sensible boolean, ecartee boolean, ecartee_le timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  return query
    select l.code, l.libelle, l.parent, l.valide, l.alias,
           case when l.sensible then null else (select count(*)::int from profils p where l.code = any(p.langues_codes)) end, l.nb, l.cree_le,
           (select nullif(btrim(coalesce(p.prenom, '') || ' ' || coalesce(p.nom, '')), '') from profils p where p.id = l.propose_par),
           l.sensible, l.ecartee_le is not null, l.ecartee_le
      from ref_langues l
     order by (l.ecartee_le is not null), l.valide, l.ordre, l.libelle;
end $$;

revoke all on function chercher_langues(text, integer), proposer_langue(text), valider_langue(text, text, text),
  fusionner_langues(text, text), ecarter_langue(text), retablir_langue(text), liste_langues() from public, anon;
grant execute on function chercher_langues(text, integer), proposer_langue(text), valider_langue(text, text, text),
  fusionner_langues(text, text), ecarter_langue(text), retablir_langue(text), liste_langues() to authenticated;

-- Répertoire : « Parle joola » compte aussi les parlers rattachés ; il est redéfini en entier au § 7 (droits de lecture
-- des villages et des langues). Plus de remplacement ciblé ici.

commit;


-- ---------------------------------------------------------------------
-- 3. VILLAGES : saisie libre hors Casamance / hors Sénégal ; visibles de tous une fois validés
-- ---------------------------------------------------------------------
begin;

-- Un village proposé n'est plus classé « Casamance, Sénégal » d'office : la personne le dit, ou le bureau complète.
alter table villages alter column region drop default;
alter table villages alter column pays   drop default;
update villages set a_verifier = true where not valide and not a_verifier;

-- Villages portés par MA fiche (village du père, village complémentaire).
create or replace function _mes_villages() returns integer[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select array_remove(array[village_id, village2_id], null) from profils where id = auth.uid()), '{}'::integer[])
$$;
revoke all on function _mes_villages() from public;
grant execute on function _mes_villages() to anon, authenticated;

-- Lecture directe : un village non validé n'est lu que par son auteur, par la personne dont la fiche le porte, et par le bureau.
drop policy if exists r_villages on villages;
create policy r_villages on villages for select
  using (auth.uid() is not null and (valide or propose_par = auth.uid() or id = any(_mes_villages()) or est_gouvernement() or est_secretariat()));

-- V6-corrections I2 : « Écarter » un village proposé = masquage réversible (rien n'est retiré des fiches).
alter table villages add column if not exists ecarte_le  timestamptz;
alter table villages add column if not exists ecarte_par uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'villages_ecarte_par_fkey') then
    alter table villages add constraint villages_ecarte_par_fkey foreign key (ecarte_par) references profils(id) on delete set null;
  end if;
end $$;

-- V6-corrections I1 : nom d'un village tel qu'un appelant a le droit de le voir sur la fiche d'un AUTRE.
--   village validé : tout le monde ; proposition non validée (ou écartée) : son auteur, la personne concernée
--   (p_concerne = son profil), celui qui gère la fiche (p_gere, calculé par la fonction appelante), le bureau.
--   Texte libre sans village rattaché : même règle qu'une proposition. Sinon : null (rien, pas même le texte).
-- Interne (appelée par les fonctions SECURITY DEFINER) : jamais exécutable depuis le navigateur (p_gere est un booléen).
create or replace function _village_visible(p_id integer, p_texte text, p_concerne uuid, p_gere boolean default false)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_id is not null then
      (select v.nom from villages v
        where v.id = p_id
          and ((v.valide and v.ecarte_le is null)
               or (auth.uid() is not null and (v.propose_par = auth.uid() or p_concerne = auth.uid() or coalesce(p_gere, false)
                                               or est_gouvernement() or est_secretariat()))))
    when nullif(btrim(coalesce(p_texte, '')), '') is not null
         and auth.uid() is not null and (p_concerne = auth.uid() or coalesce(p_gere, false) or est_gouvernement() or est_secretariat())
      then p_texte
  end
$$;
-- Même règle, pour un filtre par village (p_village_id) : le village doit être visible de l'appelant.
create or replace function _village_filtrable(p_id integer) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from villages v where v.id = p_id
                   and ((v.valide and v.ecarte_le is null) or (auth.uid() is not null and (est_gouvernement() or est_secretariat()))))
$$;
revoke all on function _village_visible(integer, text, uuid, boolean), _village_filtrable(integer) from public, anon, authenticated;

create or replace function ecarter_village(p_id integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v villages;
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  select * into v from villages where id = p_id;
  if v.id is null then raise exception 'Village introuvable.'; end if;
  if v.valide then raise exception 'Un village validé se fusionne, il ne s’écarte pas.'; end if;
  if v.ecarte_le is not null then return; end if;
  update villages set ecarte_le = now(), ecarte_par = auth.uid(), a_verifier = false where id = p_id;
  perform notifier(array(select p.id from profils p where p_id in (p.village_id, p.village2_id)), 'liste.village_ecarte',
    'Un village de votre fiche n’a pas été retenu',
    'Votre village « ' || v.nom || ' » n’a pas été retenu dans la liste. Il reste dans votre fiche, visible de vous seul : vous pouvez le corriger ou le préciser.',
    '/espace', 'village-ecarte:' || p_id, 0::smallint, false);
end $$;

create or replace function retablir_village(p_id integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  update villages set ecarte_le = null, ecarte_par = null, a_verifier = true where id = p_id and ecarte_le is not null;
  if not found then raise exception 'Village introuvable ou non écarté.'; end if;
end $$;
revoke all on function ecarter_village(integer), retablir_village(integer) from public, anon;
grant execute on function ecarter_village(integer), retablir_village(integer) to authenticated;

-- _village_pour / proposer_village / valider_village prennent le pays et la région (arguments ajoutés à la fin).
-- DROP avant CREATE : sinon deux versions coexistent et l'appel par PostgREST devient ambigu.
drop function if exists _village_pour(text, uuid, text);
drop function if exists proposer_village(text, text);
drop function if exists valider_village(integer, text, text);

create or replace function _village_pour(p_nom text, p_par uuid default null, p_commune text default null,
                                         p_pays text default null, p_region text default null)
returns integer language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v int;
  pa text := nullif(left(btrim(coalesce(p_pays, '')), 60), '');
  re text := nullif(left(btrim(coalesce(p_region, '')), 60), '');
begin
  if village_cle(p_nom) is null or char_length(btrim(p_nom)) < 2 then return null; end if;
  v := _village_existant(p_nom);
  if v is null then
    insert into villages (nom, commune, pays, region, propose_par, valide, a_verifier)
      values (left(btrim(p_nom), 80), nullif(left(btrim(coalesce(p_commune, '')), 80), ''), pa, re, p_par, false, true)
      on conflict (cle) do nothing returning id into v;
    if v is null then v := _village_existant(p_nom); end if;
  elsif pa is not null then
    -- proposition encore à vérifier, sans pays : on retient ce que la personne vient de dire
    update villages set pays = pa, region = coalesce(region, re) where id = v and not valide and pays is null;
  end if;
  return v;
end $$;
-- Comme en production : fonction interne, jamais appelable depuis le navigateur.
revoke all on function _village_pour(text, uuid, text, text, text) from public, anon, authenticated;

create or replace function proposer_village(p_nom text, p_commune text default null, p_pays text default null, p_region text default null)
returns integer language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v int; bureau boolean := est_gouvernement() or est_secretariat();
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour ajouter un village.'; end if;
  if coalesce(btrim(p_nom), '') = '' then raise exception 'Nom du village obligatoire.'; end if;
  if not bureau and _village_existant(p_nom) is null
     and (select count(*) from villages where propose_par = auth.uid() and not valide) >= 15 then
    raise exception 'Vous avez déjà proposé plusieurs villages : le bureau les vérifie avant d’en ajouter d’autres.';
  end if;
  v := _village_pour(p_nom, auth.uid(), p_commune, p_pays, p_region);
  if bureau then update villages set valide = true, a_verifier = false where id = v and not valide; end if;
  return v;
end $$;

create or replace function valider_village(p_id integer, p_nom text default null, p_commune text default null,
                                           p_pays text default null, p_region text default null)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare ancien text;
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  select nom into ancien from villages where id = p_id;
  if ancien is null then raise exception 'Village introuvable.'; end if;
  update villages set valide = true, a_verifier = false, ecarte_le = null, ecarte_par = null,
    nom     = coalesce(nullif(btrim(p_nom), ''), nom),
    commune = coalesce(nullif(btrim(p_commune), ''), commune),
    pays    = coalesce(nullif(btrim(p_pays), ''), pays),
    region  = coalesce(nullif(btrim(p_region), ''), region),
    alias   = case when nullif(btrim(p_nom), '') is not null and village_cle(p_nom) <> village_cle(ancien)
                    and not ancien = any(alias) then array_append(alias, ancien) else alias end
  where id = p_id;
  update profils set village = (select nom from villages where id = p_id) where village_id = p_id;
end $$;

revoke all on function proposer_village(text, text, text, text), valider_village(integer, text, text, text, text) from public, anon;
grant execute on function proposer_village(text, text, text, text), valider_village(integer, text, text, text, text) to authenticated;

-- chercher_villages : renvoie pays / région ; un village non validé n'est montré qu'à son auteur, à la personne dont la
-- fiche le porte, et au bureau. Changement du type de retour => DROP puis CREATE.
drop function if exists chercher_villages(text, integer);
create function chercher_villages(q text, n integer default 8)
returns table(id integer, nom text, commune text, region text, pays text, valide boolean, familles integer, proche boolean)
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with k as (select village_cle(q) as c),
  base as (
    select v.id, v.nom, v.commune, v.region, v.pays, v.valide,
      (select count(*)::int from profils p where p.village_id = v.id) as familles,
      (v.cle like k.c || '%' or exists (select 1 from unnest(v.alias) a where village_cle(a) like k.c || '%')) as debut,
      greatest(extensions.similarity(v.cle, k.c),
               coalesce((select max(extensions.similarity(village_cle(a), k.c)) from unnest(v.alias) a), 0)) as sim
    from villages v, k
    where k.c is not null
      and (v.ecarte_le is null or (auth.uid() is not null and (est_gouvernement() or est_secretariat())))
      and (v.valide or (auth.uid() is not null and (v.propose_par = auth.uid() or v.id = any(_mes_villages())
                                                    or est_gouvernement() or est_secretariat())))
  )
  select b.id, b.nom, b.commune, b.region, b.pays, b.valide, b.familles, not b.debut as proche
  from base b where b.debut or b.sim >= 0.3
  order by b.debut desc, b.valide desc, b.familles desc, b.sim desc, b.nom
  limit least(greatest(coalesce(n, 8), 1), 20)
$$;
revoke all on function chercher_villages(text, integer) from public;
grant execute on function chercher_villages(text, integer) to anon, authenticated;   -- comme en production

-- Écran du bureau : + région, pays, « à vérifier », auteur.
drop function if exists liste_villages();
create function liste_villages()
returns table(id integer, nom text, commune text, valide boolean, alias text[], familles integer, personnes integer, cree_le timestamptz,
              region text, pays text, a_verifier boolean, propose_par_nom text, ecarte boolean, ecarte_le timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  return query
    select v.id, v.nom, v.commune, v.valide, v.alias,
           (select count(*)::int from profils p where p.village_id = v.id or p.village2_id = v.id),
           (select count(*)::int from personnes x where x.village_id = v.id or x.village2_id = v.id),
           v.created_at, v.region, v.pays, v.a_verifier,
           (select nullif(btrim(coalesce(p.prenom, '') || ' ' || coalesce(p.nom, '')), '') from profils p where p.id = v.propose_par),
           v.ecarte_le is not null, v.ecarte_le
      from villages v order by (v.ecarte_le is not null), v.valide, v.nom;
end $$;
revoke all on function liste_villages() from public, anon;
grant execute on function liste_villages() to authenticated;

-- Fusion : garde aussi le pays et la région connus.
create or replace function fusionner_villages(p_garder integer, p_retirer integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r villages;
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  if p_garder = p_retirer then raise exception 'Choisissez deux villages différents.'; end if;
  select * into r from villages where id = p_retirer;
  if r.id is null or not exists (select 1 from villages where id = p_garder) then raise exception 'Village introuvable.'; end if;
  update profils set village_id = p_garder where village_id = p_retirer;
  update profils set village2_id = p_garder where village2_id = p_retirer;
  update personnes set village_id = p_garder where village_id = p_retirer;
  update personnes set village2_id = p_garder where village2_id = p_retirer;
  delete from villages where id = p_retirer;
  update villages set alias = (select array_agg(distinct a) from unnest(alias || r.alias || array[r.nom]) a),
                      commune = coalesce(commune, r.commune), pays = coalesce(pays, r.pays), region = coalesce(region, r.region)
   where id = p_garder;
end $$;

commit;


-- ---------------------------------------------------------------------
-- 4. AUTRES LISTES QUI APPRENNENT : ref_valeurs (une table, plusieurs listes)
--    Le texte saisi reste tel quel dans la fiche de la personne ; ici on garde la forme validée pour la proposer à tous.
--    Ne jamais appeler noter_valeur depuis une question de guide (santé, juridique…) : le front ne le fait pas.
-- ---------------------------------------------------------------------
begin;

create table if not exists ref_valeurs (
  id          bigint generated always as identity primary key,
  liste       text        not null,
  libelle     text        not null check (char_length(btrim(libelle)) between 2 and 160),
  cle         text        not null,
  alias       text[]      not null default '{}',
  detail      text,
  valide      boolean     not null default false,
  nb          integer     not null default 1,
  propose_par uuid        references profils(id) on delete set null,
  cree_le     timestamptz not null default now(),
  traite_par  uuid        references profils(id) on delete set null,
  traite_le   timestamptz,
  unique (liste, cle)
);
alter table ref_valeurs add column if not exists ecartee_le timestamptz;   -- V6-corrections I2 : « Écarter » masque
alter table ref_valeurs drop constraint if exists ref_valeurs_liste_check;
alter table ref_valeurs add constraint ref_valeurs_liste_check
  check (liste in ('bailleur','structure','metier','ecole','hopital','service_exterieur','lieu_activite','fournisseur','autre'));
alter table ref_valeurs enable row level security;
drop policy if exists r_ref_valeurs on ref_valeurs;
create policy r_ref_valeurs on ref_valeurs for select to authenticated
  using (valide or propose_par = auth.uid() or est_gouvernement() or est_secretariat());
drop policy if exists w_ref_valeurs on ref_valeurs;
create policy w_ref_valeurs on ref_valeurs for all to authenticated
  using (est_gouvernement() or est_secretariat()) with check (est_gouvernement() or est_secretariat());
revoke all on ref_valeurs from anon;
grant select, insert, update, delete on ref_valeurs to authenticated;

-- Bailleurs sociaux d'Île-de-France (point de départ, à compléter par le pôle Juridique)
insert into ref_valeurs (liste, libelle, cle, valide, alias) values
  ('bailleur','Paris Habitat',                village_cle('Paris Habitat'), true, array['OPH Paris']),
  ('bailleur','Seine-Saint-Denis Habitat',    village_cle('Seine-Saint-Denis Habitat'), true, array['OPH 93']),
  ('bailleur','Immobilière 3F (I3F)',         village_cle('Immobilière 3F (I3F)'), true, array['3F','I3F']),
  ('bailleur','CDC Habitat',                  village_cle('CDC Habitat'), true, array['Osica','Efidis','SNI']),
  ('bailleur','ICF Habitat',                  village_cle('ICF Habitat'), true, array['ICF La Sablière','ICF Novedis']),
  ('bailleur','Valophis Habitat',             village_cle('Valophis Habitat'), true, array['OPH 94']),
  ('bailleur','Hauts-de-Seine Habitat',       village_cle('Hauts-de-Seine Habitat'), true, array['OPH 92']),
  ('bailleur','Val d’Oise Habitat',           village_cle('Val d’Oise Habitat'), true, array['OPH 95']),
  ('bailleur','Emmaüs Habitat',               village_cle('Emmaüs Habitat'), true, array[]::text[]),
  ('bailleur','Vilogia',                      village_cle('Vilogia'), true, array[]::text[]),
  ('bailleur','Batigère',                     village_cle('Batigère'), true, array[]::text[]),
  ('bailleur','Logirep (Polylogis)',          village_cle('Logirep (Polylogis)'), true, array['Polylogis']),
  ('bailleur','Antin Résidences',             village_cle('Antin Résidences'), true, array[]::text[]),
  ('bailleur','Toit et Joie',                 village_cle('Toit et Joie'), true, array['Poste Habitat']),
  ('bailleur','OPH Montreuillois',            village_cle('OPH Montreuillois'), true, array['OPHM']),
  ('bailleur','Plaine Commune Habitat',       village_cle('Plaine Commune Habitat'), true, array[]::text[]),
  ('bailleur','Adoma',                        village_cle('Adoma'), true, array['Sonacotra','foyer Adoma']),
  ('bailleur','Coallia',                      village_cle('Coallia'), true, array['Aftam','foyer Coallia'])
on conflict (liste, cle) do nothing;

create or replace function chercher_valeurs(p_liste text, q text, n integer default 8)
returns table(id bigint, libelle text, detail text, valide boolean, proche boolean)
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with k as (select village_cle(q) c),
  base as (
    select r.id, r.libelle, r.detail, r.valide, r.nb,
      (r.cle like '%' || k.c || '%' or exists (select 1 from unnest(r.alias) a where village_cle(a) like '%' || k.c || '%')) as debut,
      greatest(extensions.similarity(r.cle, k.c), coalesce((select max(extensions.similarity(village_cle(a), k.c)) from unnest(r.alias) a), 0)) as sim
    from ref_valeurs r, k
    where auth.uid() is not null and k.c is not null and r.liste = p_liste and r.ecartee_le is null
      and (r.valide or r.propose_par = auth.uid() or est_gouvernement() or est_secretariat())
  )
  select b.id, b.libelle, b.detail, b.valide, not b.debut from base b where b.debut or b.sim >= 0.35
  order by b.debut desc, b.valide desc, b.nb desc, b.sim desc, b.libelle limit least(greatest(coalesce(n, 8), 1), 20)
$$;

-- Appelée par le front quand la personne garde un texte hors liste (ne bloque jamais : null si refusé).
create or replace function noter_valeur(p_liste text, p_libelle text, p_detail text default null)
returns bigint language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c text := village_cle(p_libelle); v bigint;
begin
  if auth.uid() is null or c is null or char_length(btrim(coalesce(p_libelle, ''))) not between 2 and 160 then return null; end if;
  if p_liste not in ('bailleur','structure','metier','ecole','hopital','service_exterieur','lieu_activite','fournisseur','autre') then return null; end if;
  select id into v from ref_valeurs where liste = p_liste and (cle = c or exists (select 1 from unnest(alias) a where village_cle(a) = c));
  if v is not null then update ref_valeurs set nb = nb + 1 where id = v; return v; end if;
  if not (est_gouvernement() or est_secretariat())
     and (select count(*) from ref_valeurs where propose_par = auth.uid() and not valide and cree_le > now() - interval '1 day') >= 30 then
    return null;
  end if;
  insert into ref_valeurs (liste, libelle, cle, detail, propose_par, valide)
    values (p_liste, left(btrim(p_libelle), 160), c, nullif(left(btrim(coalesce(p_detail, '')), 120), ''), auth.uid(),
            est_gouvernement() or est_secretariat())
    on conflict (liste, cle) do update set nb = ref_valeurs.nb + 1 returning id into v;
  return v;
end $$;

create or replace function traiter_valeur(p_id bigint, p_action text, p_libelle text default null, p_garder bigint default null)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r ref_valeurs;
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  select * into r from ref_valeurs where id = p_id;
  if r.id is null then raise exception 'Valeur introuvable.'; end if;
  if p_action = 'valider' then
    if nullif(btrim(p_libelle), '') is not null and exists (select 1 from ref_valeurs where liste = r.liste and cle = village_cle(p_libelle) and id <> p_id) then
      raise exception 'Cette valeur existe déjà dans la liste : fusionnez plutôt les deux.';
    end if;
    update ref_valeurs set valide = true, ecartee_le = null, traite_par = auth.uid(), traite_le = now(),
      libelle = coalesce(nullif(btrim(p_libelle), ''), libelle),
      cle = coalesce(village_cle(nullif(btrim(p_libelle), '')), cle),
      alias = case when nullif(btrim(p_libelle), '') is not null and village_cle(p_libelle) <> r.cle and not r.libelle = any(alias)
                   then array_append(alias, r.libelle) else alias end
    where id = p_id;
  elsif p_action = 'fusionner' then
    if p_garder is null or p_garder = p_id then raise exception 'Choisissez la valeur à garder.'; end if;
    update ref_valeurs set alias = (select coalesce(array_agg(distinct a), '{}') from unnest(alias || r.alias || array[r.libelle]) a),
                           nb = nb + r.nb, traite_par = auth.uid(), traite_le = now()
      where id = p_garder and liste = r.liste;
    if not found then raise exception 'La valeur à garder doit être dans la même liste.'; end if;
    delete from ref_valeurs where id = p_id;
  elsif p_action = 'ecarter' then
    -- masquage réversible (V6-corrections I2) : la ligne reste, elle n'est plus proposée ; 'retablir' annule
    if r.valide then raise exception 'Une valeur validée se fusionne, elle ne s’écarte pas.'; end if;
    update ref_valeurs set ecartee_le = coalesce(ecartee_le, now()), traite_par = auth.uid(), traite_le = now() where id = p_id;
  elsif p_action = 'retablir' then
    update ref_valeurs set ecartee_le = null, traite_par = auth.uid(), traite_le = now() where id = p_id;
  else raise exception 'Action inconnue.'; end if;
end $$;

-- Écran du bureau : toutes les valeurs d'une liste (ou toutes les listes si null), propositions d'abord.
drop function if exists liste_valeurs(text);   -- colonne ecartee ajoutée à la fin
create function liste_valeurs(p_liste text default null)
returns table(id bigint, liste text, libelle text, alias text[], detail text, valide boolean, nb integer, cree_le timestamptz, propose_par_nom text,
              ecartee boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (est_gouvernement() or est_secretariat()) then raise exception 'Réservé au bureau.'; end if;
  return query
    select r.id, r.liste, r.libelle, r.alias, r.detail, r.valide, r.nb, r.cree_le,
           (select nullif(btrim(coalesce(p.prenom, '') || ' ' || coalesce(p.nom, '')), '') from profils p where p.id = r.propose_par),
           r.ecartee_le is not null
      from ref_valeurs r where p_liste is null or r.liste = p_liste
     order by (r.ecartee_le is not null), r.valide, r.liste, r.nb desc, r.libelle;
end $$;

-- Nombre de propositions à traiter, pour la pastille de « Listes à enrichir » (null hors bureau).
create or replace function listes_a_traiter()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select case when est_gouvernement() or est_secretariat() then jsonb_build_object(
    'langues',  (select count(*) from ref_langues where not valide and ecartee_le is null),
    'villages', (select count(*) from villages where not valide and ecarte_le is null),
    'autres',   (select count(*) from ref_valeurs where not valide and ecartee_le is null)) end
$$;

revoke all on function chercher_valeurs(text, text, integer), noter_valeur(text, text, text), traiter_valeur(bigint, text, text, bigint),
  liste_valeurs(text), listes_a_traiter() from public, anon;
grant execute on function chercher_valeurs(text, text, integer), noter_valeur(text, text, text), traiter_valeur(bigint, text, text, bigint),
  liste_valeurs(text), listes_a_traiter() to authenticated;

commit;


-- ---------------------------------------------------------------------
-- 5. GUIDES : « source » des suggestions (questions texte) et « prerempli » manquant
--    source : ville | village | metier | ecole | bailleur | classe | membre_famille | variante_joola | pays_ou_village
--             | date_future | date_passee. Valeur inconnue : ignorée par le front (repli sur le libellé).
--    Seulement les questions qui existent en production (vérifié le 27/12/2026). Rejeu : aucune écriture.
-- ---------------------------------------------------------------------
begin;

create or replace function pg_temp.q_set(qs jsonb, qid text, ajout jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(case when q->>'id' = qid then q || ajout else q end order by o), '[]'::jsonb)
  from jsonb_array_elements(qs) with ordinality t(q, o)
$$;

with m(cle, qid, ajout) as (values
  ('adhesion:payer-pour-un-parent', 'qui',          '{"source":"membre_famille"}'::jsonb),
  ('culture:apprendre-le-joola',    'variante',     '{"source":"variante_joola"}'),
  ('culture:histoire-de-ma-famille','village',      '{"source":"village"}'),
  ('village:sejour-au-pays',        'village',      '{"source":"village"}'),
  ('village:projet-au-village',     'village',      '{"source":"village","prerempli":"village"}'),
  ('demarches:biens_au_senegal',    'lieu',         '{"source":"pays_ou_village"}'),
  ('demarches:logement',            'bailleur',     '{"source":"bailleur"}'),
  ('demarches:assurance',           'date_sinistre','{"source":"date_passee"}'),
  ('demarches:courrier-a-comprendre','date_limite', '{"source":"date_future"}'),
  ('demarches:autre-chose',         'date_limite',  '{"source":"date_future"}'),
  ('jeunesse:ecole-de-mon-enfant',  'date_limite',  '{"source":"date_future"}'),
  ('demarches:impots',              'delai',        '{"source":"date_future"}'),
  ('emploi:preparer-un-entretien',  'date',         '{"source":"date_future"}'),
  ('famille:bapteme',               'date',         '{"source":"date_future"}'),
  ('famille:celebration',           'date',         '{"source":"date_future"}'),
  ('famille:fonder_un_foyer',       'date',         '{"source":"date_future"}'),
  ('famille:mariage',               'date',         '{"source":"date_future"}'),
  ('emploi:faire-mon-cv',           'objectif',     '{"source":"metier"}'),
  ('jeunesse:orientation',          'interets',     '{"source":"metier"}'),
  ('jeunesse:cours-du-soir',        'niveau',       '{"source":"classe"}'),
  ('jeunesse:sorties',              'ville',        '{"source":"ville"}'),
  ('sante:besoin-de-presence',      'ville',        '{"source":"ville"}'),
  ('sante:visite-a-un-parent',      'ville',        '{"source":"ville"}'),
  ('famille:bapteme',               'lieu',         '{"source":"ville"}')
)
update guides g set questions = pg_temp.q_set(g.questions, m.qid, m.ajout)
  from m
 where g.cle = m.cle
   and exists (select 1 from jsonb_array_elements(g.questions) q where q->>'id' = m.qid and not (q @> m.ajout));
-- (une même clé de guide apparaît deux fois — famille:bapteme — : le rejeu applique la seconde ligne au tour suivant ;
--  la boucle ci-dessous garantit le résultat en un seul passage)
do $$ begin
  for i in 1..3 loop
    update guides g set questions = pg_temp.q_set(g.questions, 'lieu', '{"source":"ville"}')
     where g.cle = 'famille:bapteme' and exists (select 1 from jsonb_array_elements(g.questions) q where q->>'id' = 'lieu' and not (q @> '{"source":"ville"}'));
    update guides g set questions = pg_temp.q_set(g.questions, 'date', '{"source":"date_future"}')
     where g.cle = 'famille:bapteme' and exists (select 1 from jsonb_array_elements(g.questions) q where q->>'id' = 'date' and not (q @> '{"source":"date_future"}'));
  end loop;
end $$;

commit;


-- ---------------------------------------------------------------------
-- 6. RECHERCHE DE MEMBRES : seulement ce que l'appelant a le droit de voir
-- ---------------------------------------------------------------------
begin;

-- Clé de comparaison d'un nom complet : minuscules, sans accent, mots séparés par un seul espace.
create or replace function _cle_nom_complet(t text) returns text language sql immutable set search_path = public, extensions, pg_temp as $$
  select nullif(btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, ''))), '[^a-z0-9]+', ' ', 'g')), '')
$$;

-- Ajouter un proche déjà membre (fiche famille). Même signature et même retour qu'avant.
-- Règle : un adulte VISIBLE au répertoire sort dès 3 lettres (prénom, nom ou nom d'épouse, comme avant) ;
-- un adulte qui a REFUSÉ le répertoire ne sort que si l'on tape son nom complet exact : prénom ET nom (nom de naissance,
-- ou nom d'usage s'il est renseigné), dans un sens ou dans l'autre, sans tenir compte des majuscules ni des accents
-- (V6-corrections B1 : jamais le prénom seul) ; il sort alors SANS ville, SANS village, SANS année de naissance.
-- Village : seulement s'il est validé (ou visible de l'appelant comme auteur / bureau), V6-corrections I1.
-- Le lien n'est jamais créé ici : demander_rattachement crée une demande « en attente » que seule la personne visée
-- accepte (repondre_rattachement vérifie cible_id = auth.uid()).
create or replace function chercher_proche(q text)
returns table(id uuid, prenom text, nom text, nom_usage text, ville text, village text, annee_naissance integer)
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare t text := btrim(coalesce(q, '')); k text := _cle_nom_complet(q);
begin
  perform _exiger_membre_adulte();
  if char_length(t) < 3 then return; end if;
  return query
    select p.id, p.prenom, p.nom, p.nom_usage,
           case when p.visible_annuaire then p.ville end,
           case when p.visible_annuaire then _village_visible(p.village_id, p.village, p.id) end,
           case when p.visible_annuaire then extract(year from p.date_naissance)::int end
      from profils p
     where p.id <> auth.uid() and p.charte_signee_le is not null and p.date_naissance is not null
       and not est_mineur(p.id) and p.foyer_parent_id is null and p.statut is distinct from 'suspendue'
       and (
         (p.visible_annuaire and (
              extensions.unaccent(lower(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'') || ' ' || coalesce(p.nom_usage,'')))
                like '%' || extensions.unaccent(lower(t)) || '%'
           or extensions.unaccent(lower(coalesce(p.nom,'') || ' ' || coalesce(p.prenom,''))) like '%' || extensions.unaccent(lower(t)) || '%'
           or extensions.unaccent(lower(coalesce(p.prenom,'') || ' ' || coalesce(p.nom_usage,''))) like '%' || extensions.unaccent(lower(t)) || '%'))
         or (not coalesce(p.visible_annuaire, false) and k is not null
             and _cle_nom_complet(p.prenom) is not null
             and ((_cle_nom_complet(p.nom) is not null
                   and k in (_cle_nom_complet(p.prenom || ' ' || p.nom), _cle_nom_complet(p.nom || ' ' || p.prenom)))
               or (_cle_nom_complet(p.nom_usage) is not null
                   and k in (_cle_nom_complet(p.prenom || ' ' || p.nom_usage), _cle_nom_complet(p.nom_usage || ' ' || p.prenom)))))
       )
     order by p.nom, p.prenom
     limit 8;
end $$;
revoke all on function chercher_proche(text) from public, anon;
grant execute on function chercher_proche(text) to authenticated;

-- Mes proches déjà membres (porteurs d'un numéro), reliés dans le fromager : parents, grands-parents, enfants,
-- conjoints, frères et sœurs, oncles et tantes, membres de mon foyer. Les liens entre deux membres n'existent
-- qu'après acceptation (repondre_rattachement). Sert à « Payer pour un proche », « Suivre un proche », guides.
create or replace function mes_proches_membres()
returns table(personne_id uuid, profil_id uuid, prenom text, nom text, lien text, numero_membre text, mineur boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  with moi as (select ma_personne() as id),
  parents as (select l.de_id as id from liens l, moi where l.type = 'parent' and l.vers_id = moi.id),
  c(id, lien) as (
    select id, 'parent' from parents
    union select l.de_id, 'grand_parent' from liens l join parents p on l.vers_id = p.id where l.type = 'parent'
    union select l.vers_id, 'enfant' from liens l, moi where l.type = 'parent' and l.de_id = moi.id
    union select case when l.de_id = moi.id then l.vers_id else l.de_id end, 'conjoint'
            from liens l, moi where l.type = 'conjoint' and moi.id in (l.de_id, l.vers_id)
    union select l.vers_id, 'frere_soeur' from liens l join parents p on l.de_id = p.id where l.type = 'parent'
    union select l2.vers_id, 'oncle_tante' from liens l1 join parents p on l1.vers_id = p.id
            join liens l2 on l2.de_id = l1.de_id and l2.type = 'parent' and l2.vers_id <> p.id where l1.type = 'parent'
    union select y.personne_id, 'foyer' from foyer_membres x join foyer_membres y on y.foyer_id = x.foyer_id, moi
            where x.personne_id = moi.id
  ),
  u as (select c.id, min(case c.lien when 'parent' then 1 when 'conjoint' then 2 when 'enfant' then 3 when 'frere_soeur' then 4
                                  when 'grand_parent' then 5 when 'oncle_tante' then 6 else 7 end) as rang
          from c, moi where c.id is distinct from moi.id group by c.id)
  select x.id, pr.id, pr.prenom, pr.nom,
         (array['parent','conjoint','enfant','frere_soeur','grand_parent','oncle_tante','foyer'])[u.rang],
         pr.numero_membre, est_mineur(pr.id)
    from u join personnes x on x.id = u.id join profils pr on pr.id = x.profil_id
   where auth.uid() is not null and pr.numero_membre is not null and not coalesce(x.decede, false) and not coalesce(x.efface, false)
   order by u.rang, pr.prenom
   limit 40
$$;
revoke all on function mes_proches_membres() from public, anon;
grant execute on function mes_proches_membres() to authenticated;

-- « Qui vous présente ? » : la personne n'a pas encore sa carte (repertoire() lui est fermé). On cherche seulement
-- parmi les membres VISIBLES au répertoire, adultes, charte signée, non suspendus ; on renvoie prénom, initiale du nom
-- et ville (jamais le numéro, le téléphone ni l'e-mail). 3 lettres minimum, 8 résultats.
create or replace function chercher_parrain(q text)
returns table(id uuid, prenom text, initiale text, ville text)
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select p.id, p.prenom, left(coalesce(p.nom, ''), 1), p.ville
    from profils p
   where auth.uid() is not null and char_length(btrim(coalesce(q, ''))) >= 3
     and p.id <> auth.uid() and p.visible_annuaire and p.charte_signee_le is not null and p.date_naissance is not null
     and not est_mineur(p.id) and p.statut is distinct from 'suspendue' and p.numero_membre is not null
     and extensions.unaccent(lower(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'') || ' ' || coalesce(p.nom_usage,'')))
           like '%' || extensions.unaccent(lower(btrim(q))) || '%'
   order by p.prenom, p.nom
   limit 8
$$;
revoke all on function chercher_parrain(text) from public, anon;
grant execute on function chercher_parrain(text) to authenticated;

-- Enregistre le parrain choisi dans la liste : « Prénom Nom (Ville) » écrit côté serveur dans MA fiche
-- (le navigateur n'a jamais eu le nom complet). Mêmes conditions que chercher_parrain.
create or replace function definir_parrain(p_parrain uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare b profils; t text;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  select * into b from profils where id = p_parrain;
  if b.id is null or b.id = auth.uid() or not b.visible_annuaire or b.charte_signee_le is null or b.date_naissance is null
     or est_mineur(b.id) or b.statut = 'suspendue' or b.numero_membre is null then
    raise exception 'Ce membre ne peut pas être choisi. Écrivez son nom ou son numéro de membre.';
  end if;
  t := left(btrim(coalesce(b.prenom, '') || ' ' || coalesce(b.nom, '')) || coalesce(' (' || nullif(btrim(b.ville), '') || ')', ''), 200);
  update profils set parrain = t where id = auth.uid();
  return t;
end $$;
revoke all on function definir_parrain(uuid) from public, anon;
grant execute on function definir_parrain(uuid) to authenticated;

commit;


-- ---------------------------------------------------------------------
-- 7. V6-CORRECTIONS I1 / I3 : un village ou une langue NON VALIDÉ, et une langue SENSIBLE, ne sortent nulle part
--    pour les autres membres. Règle unique : _village_visible() et _langues_visibles() (§ 1 et § 3).
--      - village non validé / écarté : vu de son auteur, de la personne concernée, de qui gère sa fiche, du bureau ;
--      - langue non validée / écartée : vue de son auteur, de la personne, du bureau ;
--      - langue sensible (langue des signes…) : vue de la personne SEULE ; jamais filtrable, jamais comptée.
--    repertoire : redéfini en entier (même signature, même retour que la production du 27/12/2026).
--    Autres fonctions de production : remplacement ciblé, contrôlé (motif introuvable => ERREUR, pour ne jamais
--    laisser une fuite en silence ; déjà corrigé => rien). Rejouable.
-- ---------------------------------------------------------------------
begin;

create or replace function public.repertoire(p_recherche text default null, p_ville text default null, p_departement text default null,
  p_village_id integer default null, p_competence text default null, p_langue text default null, p_limite integer default 50, p_decalage integer default 0)
returns table(id uuid, prenom text, nom text, ville text, departement text, village text, metier text, competences text[], langues text[],
              precisions text, cote_mere text, village2 text, telephone text, personne_id uuid, photo text, fromager boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare q text;
begin
  perform _exiger_membre_adulte();
  if not (porte_la_carte() or est_gouvernement()) then raise exception 'Le répertoire est réservé aux porteurs de la carte.'; end if;
  q := '%' || replace(replace(replace(btrim(coalesce(p_recherche, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select p.id, p.prenom, p.nom, p.ville, p.departement,
           _village_visible(p.village_id, p.village, p.id), p.metier,
           p.competences_codes, _langues_visibles(p.langues_codes, p.id), p.competences,
           case when p.afficher_cote_mere then (select cote_mere(x.id) from personnes x where x.profil_id = p.id) end,
           _village_visible(p.village2_id, p.village2, p.id),
           case when p.telephone_visible then nullif(btrim(p.telephone), '') end,
           mp.id, mp.photo_path, (mp.id is not null and niveau_personne(mp.id) <> 'masque')
      from profils p
      left join lateral (select x.id, x.photo_path from personnes x where x.profil_id = p.id and not x.efface limit 1) mp on true
     where p.visible_annuaire
       and p.charte_signee_le is not null
       and p.date_naissance is not null
       and p.date_naissance <= current_date - interval '18 years'
       and p.foyer_parent_id is null
       and p.statut is distinct from 'suspendue'
       and p.id <> auth.uid()
       and (p_recherche is null or (coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'') || ' ' || coalesce(p.nom_usage,'') || ' ' || coalesce(p.metier,'')) ilike q)
       and (p_ville is null or p.ville ilike p_ville)
       and (p_departement is null or p.departement = p_departement)
       -- filtre village : seulement un village que l'appelant a le droit de voir (validé, ou bureau)
       and (p_village_id is null or (_village_filtrable(p_village_id) and (p.village_id = p_village_id or p.village2_id = p_village_id)))
       and (p_competence is null or p_competence = any(p.competences_codes))
       -- filtre langue : sur les langues VISIBLES seulement (jamais une langue sensible ni une proposition d'un autre) ;
       -- « Parle joola » compte aussi les parlers rattachés (joola_fogny…)
       and (p_langue is null or exists (select 1 from unnest(_langues_visibles(p.langues_codes, p.id)) lx
                                          join ref_langues rl on rl.code = lx where p_langue in (rl.code, rl.parent)))
     order by p.nom, p.prenom
     limit least(greatest(coalesce(p_limite, 50), 1), 100) offset greatest(coalesce(p_decalage, 0), 0);
end $$;

-- Remplacement ciblé et contrôlé dans une fonction de production.
create or replace function pg_temp.corriger(p_fn regprocedure, p_ancien text, p_nouveau text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_nouveau in d) > 0 then return; end if;                       -- déjà corrigé (rejeu)
  if position(p_ancien in d) = 0 then
    raise exception 'Correction impossible dans % : motif introuvable (la fonction a changé en production ?)', p_fn;
  end if;
  execute replace(d, p_ancien, p_nouveau);
end $$;

-- vue_pole (culture / village) : villages et langues comptés seulement s'ils sont validés ; jamais une langue sensible
-- ni écartée. (Même pour le gouvernement : ce sont des chiffres de pôle.)
select pg_temp.corriger('public.vue_pole(text)'::regprocedure,
  'v.nom as village, r.id as referent_id',
  'case when v.valide and v.ecarte_le is null then v.nom end as village, r.id as referent_id');
select pg_temp.corriger('public.vue_pole(text)'::regprocedure,
  'select c, count(*) n from profils p, unnest(p.langues_codes) c where p.consentement_poles_le is not null group by c',
  'select c, count(*) n from profils p, unnest(p.langues_codes) c join ref_langues rl on rl.code = c and rl.valide and not rl.sensible and rl.ecartee_le is null where p.consentement_poles_le is not null group by c');
select pg_temp.corriger('public.vue_pole(text)'::regprocedure,
  '''villages_a_valider'', (select count(*) from villages where not valide)',
  '''villages_a_valider'', (select count(*) from villages where not valide and ecarte_le is null)');

-- mes_oncles, annuaire, liste_membres_bo : nom du village selon les droits de l'appelant.
select pg_temp.corriger('public.mes_oncles()'::regprocedure,
  'select p.id, p.prenom, p.nom, p.ville, coalesce(v.nom, p.village), p.metier',
  'select p.id, p.prenom, p.nom, p.ville, _village_visible(p.village_id, p.village, p.id), p.metier');
select pg_temp.corriger('public.annuaire()'::regprocedure,
  'select p.id, p.prenom, p.nom, p.ville, p.village, p.competences from profils p',
  'select p.id, p.prenom, p.nom, p.ville, _village_visible(p.village_id, p.village, p.id), p.competences from profils p');
select pg_temp.corriger('public.liste_membres_bo()'::regprocedure,
  'p.ville, p.departement, p.pays, coalesce(v.nom, p.village), p.village_id,',
  'p.ville, p.departement, p.pays, _village_visible(p.village_id, p.village, p.id, est_direction_bureau()), p.village_id,');

-- Arbre et fiches famille : la personne, qui gère sa fiche (gere_personne), l'auteur et le bureau voient la proposition.
select pg_temp.corriger('public.noeud_json(uuid,integer)'::regprocedure,
  'select nom into vnom from villages where id = x.village_id;',
  'vnom := _village_visible(x.village_id, null, x.profil_id, gere_personne(x.id));');
select pg_temp.corriger('public.personne_json(uuid)'::regprocedure,
  '''village'', v.nom, ''village2_id'', x.village2_id, ''village2'', v2.nom,',
  '''village'', _village_visible(x.village_id, null, x.profil_id, gere_personne(x.id)), ''village2_id'', x.village2_id, ''village2'', _village_visible(x.village2_id, null, x.profil_id, gere_personne(x.id)),');

-- Dossier d'une personne (équipe) : le registre (gouvernement, présidence, secrétariat) voit la proposition, le pôle non.
select pg_temp.corriger('public.dossier_personne(uuid,uuid)'::regprocedure,
  '''village'', (select v.nom from villages v where v.id = coalesce(pr.village_id, x.village_id)),',
  '''village'', _village_visible(coalesce(pr.village_id, x.village_id), null, x.profil_id, registre),');

-- « À traiter » du bureau : un village écarté n'est plus « à valider ».
select pg_temp.corriger('public.mes_a_traiter()'::regprocedure,
  'where not v.valide and (moi.gouv or moi.secr)',
  'where not v.valide and v.ecarte_le is null and (moi.gouv or moi.secr)');

commit;
