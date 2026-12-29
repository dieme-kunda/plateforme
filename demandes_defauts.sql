-- =====================================================================================================================
-- demandes_defauts.sql : LOT A « DÉFAUTS » des demandes (décisions du président, 29/12, 8 h 42), après le diagnostic de
-- DOS-2026-0001 « Mariage » (acteurs/DEMANDES-CLARTE/DIAGNOSTIC.md, PROPOSITION.md).
-- Ordre de production : …, registre_activites, notifications_activation (2a4657ea…), notifications_plafond (b7c34dd8…), PUIS CE LOT.
-- Idempotent (on peut le passer deux fois), begin/commit, gardes md5 sur chaque fonction remplacée.
-- Retour arrière exact : demandes_defauts.retour_arriere.sql (fonctions d'avant à l'octet près, données remises).
--
-- 1. DATES. La base est réglée « DateStyle = ISO, MDY » : « 09/11/27 »::date = 11 septembre 2027. Une seule conversion lit une date
--    TAPÉE en texte : _bo_dit (reponses->>'date'). Elle passe par _dk_date_saisie() : ISO, JJ/MM/AA(AA), « 9 novembre 2027 »
--    (ce qu'écrit aujourd'hui le sélecteur de date du formulaire, DateSouple), lus explicitement jour/mois/année, sans DateStyle.
--    Inventaire des autres conversions texte → date (::date / ::timestamptz sur un champ jsonb) : _ecrire_personne, _proches_donnees,
--    _proches_valeur_txt, ajouter_proche, completer_proche, ajouter_accompagnement, modifier_accompagnement, faire_accompagnement,
--    faire_le_point, annuler_prise, appliquer_actions, deuil_modifier_date, modifier_contenu, modifier_ressource, proposer_ressource,
--    preparer_annonce, regler_avocate : toutes reçoivent une date ISO « AAAA-MM-JJ » (champ <input type="date">, DateTrois) ou un
--    horodatage ISO (toISOString). PostgreSQL lit l'ISO de la même façon quel que soit le DateStyle : elles ne sont pas touchées.
--    Correction de données : DOS-2026-0001, « 09/11/27 » → « 9 novembre 2027 » (garde : la valeur exacte).
-- 2. BESOINS PERDUS. Le formulaire enregistrait les choix multiples en texte (« Informer la famille, Transcription au Sénégal,
--    Organisation, salle ») ; la base ne lit que des listes. Un déclencheur (demandes_b_listes) remet en liste les réponses des
--    questions « multi » du guide, même si une ancienne version du formulaire (téléphone pas à jour) envoie encore du texte. Le
--    découpage suit les options du guide (« Capital décès, réversion » est UNE option) : jamais un découpage aveugle à la virgule.
--    Migration : les demandes touchées (10 en production : 6 pour « besoin », 4 pour un autre choix multiple, un seul choix devenu une liste d'un élément) sont remises en liste, sans perte (garde), puis leurs besoins sont
--    regénérés (generer_besoins, qui n'écrase rien) ; un besoin « demande » de repli encore intact est remplacé.
-- 3. DOUBLON DE NUIT : les 4 gardes de PROPOSITION.md §8.
--    a. fiche_demande renvoie « programmes » (messages relus la nuit, pas encore partis) : la fiche les montre « Programmé · part à 8 h ».
--    b. prochaine_chose / _bo_compte / composer_reponse / _bo_variables : une tâche jointe à un message programmé « part à 8 h » ;
--       nouvelle règle « message_programme » (« Rien à faire : votre message part à 8 h, avec le guide… »).
--    c. envoyer_reponse refuse un second envoi : message déjà programmé pour la demande (dk_deja_programme, l'identifiant en détail),
--       ou même texte, même auteur, même demande depuis moins de 10 minutes, programmé ou non (dk_doublon). Verrou par demande
--       (pg_advisory_xact_lock) : deux clics simultanés ne passent pas tous les deux.
--    d. envoyer_reponses_differees n'envoie jamais deux fois : un contenu identique déjà parti dans les 12 h est annulé (« doublon »).
--    + modifier_reponse_differee (« Modifier » le message programmé), annuler_reponse_differee existe déjà (« Ne pas l'envoyer »).
-- 4. PROMESSE « JE VOUS ENVOIE ». Une tâche « expliquer / orienter » promet un objet seulement si elle en a un (guide de famille,
--    fiche démarche active, service choisi) : _bo_objet_tache(). L'objet part avec le message (demande_message_objets : carte
--    cliquable dans l'espace de la famille). Sans objet, « je vous envoie » n'est plus fabriqué, la case « En même temps » ne la
--    propose plus et la tâche ne passe pas à « envoyé ». envoyer_reponse refuse « je vous envoie » si rien n'est joint (dk_promesse).
--    Le guide mariage devient un objet : guides_famille « mariage-demande » (les 9 étapes + ce qu'il faut savoir), lu par
--    guide_famille(). Le lien public partageable et le PDF viennent au lot B. Correction de données : le guide promis le 29/12 à
--    John est joint au message parti à 8 h 02 (garde : tâche faite, message encore là, aucun objet).
-- 5. PETITS DÉFAUTS. _bo_prenom garde un prénom composé dont le premier mot a 1 ou 2 lettres (« N fally », pas « N ») ;
--    règles de la prochaine chose et modèles d'accompagnement sans « elle » ({prenom}, « la famille ») ; « Féliciter » seulement
--    pour une étape faite (« John y travaille » sinon) ; relancer_dossiers ne relance plus « en retard » une demande dont le plan
--    a une prochaine tâche datée à venir (fausse relance de demande_parcours, échéance du 31/12 alors que l'appel est le 12/01).
-- Aucune notification envoyée par ce lot. Aucune donnée supprimée hors le besoin de repli intact (sauvegardé).
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes : chaque fonction remplacée est celle de la production (144c8be + lots du 28/12), ou déjà ce lot
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public._bo_dit(uuid)',                                      '192a919a8787eeb1b7d028e3ca15e3e6'),
      ('public._bo_prenom(uuid)',                                   'c421614cb95aaf54ecafa0664e566805'),
      ('public._bo_variables(uuid,jsonb)',                          'a366bf877ce26e4f700a2ee86facb5c0'),
      ('public.composer_reponse(uuid,text,jsonb)',                  'ecbebfc45cb8df6f417e4e2c8f92f999'),
      ('public.envoyer_reponses_differees(timestamptz)',            '4b0cbe9115d4ea202fe5e9c289532033'),
      ('public.fiche_demande(uuid)',                                '08af28693592d7fecb71d5ba857689dc'),
      ('public.prochaine_chose(uuid)',                              'ac75de1dc5967201b55b5db303dcea6e'),
      ('public._bo_compte(uuid)',                                   '782982efce13bbf00e67a76fedf7459e'),
      ('public._bo_groupe(text)',                                   '54d17d345da698958b1ad31900e85d15'),
      ('public.espace_demande(uuid)',                               '44965a2ec6e57ea49940a6b11a6a6a73'),
      ('public.generer_besoins(uuid)',                              '66921b9e303dbd6d0b0dfe1d05b36e46'),
      ('public.relancer_dossiers()',                                '6b7bcb1e4e0a76604b559de707dfb108')) v(sig, avant) loop
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h <> r.avant and h <> coalesce((select x.apres from (values
        ('public._bo_dit(uuid)', '46db11558c3ba983d70ed6ca4a64d411'), ('public._bo_prenom(uuid)', '9e6a0cc46715e60ee61ac0d6e5d945bd'),
        ('public._bo_variables(uuid,jsonb)', 'ce5c96d3015c52a48ca025533a63d164'), ('public.composer_reponse(uuid,text,jsonb)', '7762b6adae2b6bd32f5487f6073829a9'),
        ('public.envoyer_reponses_differees(timestamptz)', '05b78d77ef2783b06a41fe3088d793ed'),
        ('public.fiche_demande(uuid)', '4dfad1d1a9800200375da952fea3a078'), ('public.prochaine_chose(uuid)', 'df63d1dd626f506f5a7d512db5a43baf'),
        ('public._bo_compte(uuid)', '258fa8107e31546d611d1b500a1c1279'), ('public._bo_groupe(text)', '09b18aedaf25e9dc60ee16276184b967'),
        ('public.espace_demande(uuid)', '3cf12a953a3c0b25097693f1a14dd098'), ('public.generer_besoins(uuid)', 'b36c7df73c0e0394c8313ba04d912cfc'),
        ('public.relancer_dossiers()', '26dcf855985f526c2b870067a37beb2f')) x(sig, apres) where x.sig = r.sig), '') then
      raise exception 'demandes_defauts : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  -- envoyer_reponse : l'ancienne signature (production) ou la nouvelle de ce lot (5e paramètre p_id)
  if to_regprocedure('public.envoyer_reponse(uuid,text,text,uuid[],uuid)') is not null then
    if md5(pg_get_functiondef(to_regprocedure('public.envoyer_reponse(uuid,text,text,uuid[],uuid)'))) <> '5545d9c109de00b104fccba92c5cdf20' then
      raise exception 'demandes_defauts : envoyer_reponse (5 paramètres) n''est pas celle de ce lot. Relire.';
    end if;
  elsif coalesce(md5(pg_get_functiondef(to_regprocedure('public.envoyer_reponse(uuid,text,text,uuid[])'))), '') <> '960f8a774a5fd8da89221c57dba92ccd' then
    raise exception 'demandes_defauts : envoyer_reponse(uuid,text,text,uuid[]) n''est pas la version attendue (960f8a77…). Relire.';
  end if;
  -- les lots du 28/12 sont passés (notifications_plafond crée _notif_hors_plafond)
  if to_regprocedure('public._notif_hors_plafond(text,text)') is null then
    raise exception 'demandes_defauts : appliquer d''abord notifications_activation puis notifications_plafond.';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. Sauvegarde des données changées (pour le retour arrière exact)
create table if not exists public._defauts_sauvegarde (
  genre  text not null,             -- reponses | besoin_repli | regle | acc_modele | acc_libelle | objet_rattrape
  ref    text not null,
  avant  jsonb,
  le     timestamptz not null default now(),
  primary key (genre, ref)
);
alter table public._defauts_sauvegarde enable row level security;     -- aucune règle : personne ne la lit par l'API
revoke all on table public._defauts_sauvegarde from anon, authenticated;
comment on table public._defauts_sauvegarde is 'demandes_defauts : valeurs d''avant le lot, pour demandes_defauts.retour_arriere.sql. À supprimer après validation.';

-- ---------------------------------------------------------------- 2. Dates : lecture explicite jour/mois/année
create or replace function public._dk_date_saisie(p text)
returns date
language plpgsql immutable
set search_path to 'public', 'pg_temp'
as $$
-- demandes_defauts : une date TAPÉE ou CHOISIE par une personne, lue sans dépendre du DateStyle de la base.
-- Accepte : « 2027-11-09 » (et un horodatage ISO), « 09/11/27 », « 9/11/2027 », « 09.11.27 », « 09-11-2027 » (toujours
-- JOUR/MOIS/ANNÉE, année sur 2 chiffres = 20xx), « 9 novembre 2027 », « mardi 9 novembre 2027 », « 1er mars 2027 ».
-- Tout le reste (« Ce mois-ci », « Je ne sais pas », date impossible) : null.
declare s text := lower(btrim(coalesce(p, ''))); m text[]; j int; mo int; a int;
        mois text[] := array['janvier','fevrier','mars','avril','mai','juin','juillet','aout','septembre','octobre','novembre','decembre'];
begin
  if s = '' then return null; end if;
  s := translate(s, 'éèêëûüôàâç', 'eeeeuuoaac');
  m := regexp_match(s, '^(\d{4})-(\d{1,2})-(\d{1,2})');
  if m is not null then
    a := m[1]::int; mo := m[2]::int; j := m[3]::int;
  else
    m := regexp_match(s, '^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})$');
    if m is not null then
      j := m[1]::int; mo := m[2]::int; a := m[3]::int;
      if a < 100 then a := 2000 + a; end if;
    else
      m := regexp_match(s, '(?:^|\s)(\d{1,2})(?:er)?\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s+(\d{4})(?:\s|$|[.,])');
      if m is null then return null; end if;
      j := m[1]::int; mo := array_position(mois, m[2]); a := m[3]::int;
    end if;
  end if;
  if a < 1900 or a > 2200 then return null; end if;
  return make_date(a, mo, j);
exception when others then return null;
end $$;
comment on function public._dk_date_saisie(text) is
  'demandes_defauts (29/12) : date saisie par une personne, lue explicitement jour/mois/année (ISO, JJ/MM/AA[AA], « 9 novembre 2027 »), sans dépendre du DateStyle. Sinon null.';

-- ---------------------------------------------------------------- 3. Besoins : les choix multiples redeviennent des listes
create or replace function public._dk_liste_options(p_valeur jsonb, p_options text[])
returns jsonb
language plpgsql immutable
set search_path to 'public', 'pg_temp'
as $$
-- demandes_defauts : « A, B, C » (texte écrit par l'ancien formulaire, options jointes par « , ») → ["A","B","C"].
-- Les options du guide d'abord, la plus longue d'abord (« Capital décès, réversion » reste UNE option) ; un morceau inconnu
-- est gardé tel quel. Une valeur qui n'est pas un texte est rendue sans changement.
declare s text; o text; res text[] := '{}'; trouve text; i int; opts text[];
begin
  if p_valeur is null or jsonb_typeof(p_valeur) <> 'string' then return p_valeur; end if;
  s := btrim(p_valeur #>> '{}');
  if s = '' then return p_valeur; end if;
  opts := array(select btrim(x) from unnest(coalesce(p_options, '{}') || array['Je ne sais pas']) x where btrim(coalesce(x, '')) <> ''
                order by char_length(btrim(x)) desc);
  while s <> '' loop
    trouve := null;
    foreach o in array opts loop
      if s = o or left(s, char_length(o) + 2) = o || ', ' then trouve := o; exit; end if;
    end loop;
    if trouve is not null then
      s := substr(s, char_length(trouve) + 3);
    else
      i := strpos(s, ', ');
      trouve := btrim(case when i > 0 then left(s, i - 1) else s end);
      s := case when i > 0 then substr(s, i + 2) else '' end;
    end if;
    if trouve <> '' and not trouve = any(res) then res := res || trouve; end if;
    s := ltrim(s);
  end loop;
  return to_jsonb(res);
end $$;

create or replace function public._dk_reponses_en_listes(p_reponses jsonb, p_service text, p_motif text)
returns jsonb
language plpgsql stable
set search_path to 'public', 'pg_temp'
as $$
-- demandes_defauts : chaque réponse à une question « multi » du guide (service, motif) devient une liste.
declare q jsonb; r jsonb := p_reponses;
begin
  if p_reponses is null or jsonb_typeof(p_reponses) <> 'object' then return p_reponses; end if;
  for q in select x from guides g, jsonb_array_elements(case when jsonb_typeof(g.questions) = 'array' then g.questions else '[]' end) x
            where g.service_id = p_service and g.motif = p_motif and x->>'type' = 'multi' and coalesce(x->>'id', '') <> '' loop
    if jsonb_typeof(r -> (q->>'id')) = 'string' then
      r := jsonb_set(r, array[q->>'id'], _dk_liste_options(r -> (q->>'id'),
             array(select jsonb_array_elements_text(case when jsonb_typeof(q->'options') = 'array' then q->'options' else '[]' end))));
    end if;
  end loop;
  return r;
end $$;

create or replace function public._demandes_reponses_listes()
returns trigger
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
-- demandes_defauts : même une ancienne version du formulaire (téléphone pas à jour) enregistre des listes.
begin
  begin
    new.reponses := _dk_reponses_en_listes(new.reponses, new.service_id, new.motif);
  exception when others then raise log '_demandes_reponses_listes : %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists demandes_b_listes on public.demandes;
create trigger demandes_b_listes before insert or update of reponses on public.demandes
  for each row execute function public._demandes_reponses_listes();

-- ---------------------------------------------------------------- 4. Le guide de famille : un objet
create table if not exists public.guides_famille (
  cle         text primary key check (cle ~ '^[a-z0-9-]{3,60}$'),
  besoin_cle  text not null references public.besoins_modeles(cle) on delete cascade,
  titre       text not null check (char_length(titre) between 3 and 120),
  intro       text check (char_length(intro) <= 400),
  a_savoir    text check (char_length(a_savoir) <= 800),
  version     integer not null default 1,
  actif       boolean not null default true,
  maj_le      timestamptz not null default now()
);
alter table public.guides_famille enable row level security;
drop policy if exists r_guides_famille on public.guides_famille;
create policy r_guides_famille on public.guides_famille for select to authenticated using (actif or _est_equipe());
revoke all on table public.guides_famille from anon, authenticated;
grant select on table public.guides_famille to authenticated;
comment on table public.guides_famille is
  'demandes_defauts : un guide que la maison envoie à une famille (étapes du besoin modèle + ce qu''il faut savoir). Aucune donnée de famille. Lien public et PDF : lot B.';

insert into public.guides_famille (cle, besoin_cle, titre, intro, a_savoir)
select 'mariage-demande', b.cle, 'Préparer la demande en mariage',
       'Le guide de la maison, étape par étape. Les coutumes changent selon la famille d''en face : adaptez avec vos anciens.',
       b.a_savoir
  from public.besoins_modeles b where b.cle = 'mariage:demande'
on conflict (cle) do nothing;

alter table public.accompagnement_modeles add column if not exists guide_cle text references public.guides_famille(cle) on delete set null;
alter table public.accompagnement         add column if not exists guide_cle text references public.guides_famille(cle) on delete set null;

create or replace function public.guide_famille(p_cle text)
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  -- demandes_defauts : le contenu d'un guide de famille (membres connectés). Aucune donnée privée : ni nom, ni demande.
  select case when auth.uid() is null then null else (
    select jsonb_build_object('cle', g.cle, 'titre', g.titre, 'intro', g.intro, 'a_savoir', g.a_savoir, 'version', g.version, 'maj_le', g.maj_le,
             'etapes', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('n', row_number, 'titre', titre, 'comment_faire', comment_faire,
                                                    'a_dire', a_dire, 'a_noter', ne_rien_noter)) order by row_number), '[]')
                          from (select row_number() over (order by m.ordre), coalesce(m.libelle_famille, m.libelle) titre, m.comment_faire, m.a_dire, m.ne_rien_noter
                                  from demarches_modeles m where m.besoin_cle = g.besoin_cle) z))
      from guides_famille g where g.cle = p_cle and g.actif) end $$;
revoke all on function public.guide_famille(text) from public, anon;
grant execute on function public.guide_famille(text) to authenticated;

-- ---------------------------------------------------------------- 5. Les objets joints aux messages
create table if not exists public.demande_message_objets (
  id                 uuid primary key default gen_random_uuid(),
  demande_id         uuid not null references public.demandes(id) on delete cascade,
  message_id         uuid references public.demande_messages(id) on delete cascade,
  differee_id        uuid references public.reponses_differees(id) on delete cascade,
  accompagnement_id  uuid references public.accompagnement(id) on delete set null,
  type               text not null check (type in ('guide','fiche','service')),
  ref                text not null check (char_length(ref) between 1 and 80),
  titre              text not null check (char_length(titre) between 1 and 200),
  version            integer,
  detail             jsonb,
  cree_le            timestamptz not null default now(),
  check (message_id is not null or differee_id is not null)
);
create index if not exists demande_message_objets_demande on public.demande_message_objets (demande_id);
create index if not exists demande_message_objets_differee on public.demande_message_objets (differee_id) where differee_id is not null;
create index if not exists demande_message_objets_acc on public.demande_message_objets (accompagnement_id) where accompagnement_id is not null;
alter table public.demande_message_objets enable row level security;
drop policy if exists r_demande_message_objets on public.demande_message_objets;
-- les mêmes personnes que les messages (r_demande_message_objets ≈ r_demande_messages) ; la famille ne voit un objet qu'une fois le message parti
create policy r_demande_message_objets on public.demande_message_objets for select to authenticated using (
  lit_echanges_demande(demande_id)
  or (message_id is not null and exists (select 1 from demandes d where d.id = demande_message_objets.demande_id
        and (d.auteur_id = auth.uid() or (not coalesce(d.sante, false) and d.pour_personne_id is not null and est_referent_de(d.pour_personne_id))))));
revoke all on table public.demande_message_objets from anon, authenticated;
grant select on table public.demande_message_objets to authenticated;
comment on table public.demande_message_objets is
  'demandes_defauts : ce qui part AVEC un message (guide de famille, fiche démarche, service) : la carte cliquable sous le message. Écrit seulement par envoyer_reponse / envoyer_reponses_differees.';

create or replace function public._bo_objet_tache(a public.accompagnement)
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  -- demandes_defauts : l'objet qu'une tâche « expliquer / orienter » permet d'envoyer, ou null (alors on ne promet rien).
  select case when a.type not in ('expliquer','orienter') then null else coalesce(
    (select jsonb_build_object('type', 'guide', 'ref', g.cle, 'titre', 'Le guide « ' || g.titre || ' »', 'version', g.version)
       from guides_famille g where g.cle = a.guide_cle and g.actif),
    (select jsonb_build_object('type', 'fiche', 'ref', f.cle, 'titre', 'La fiche « ' || f.titre || ' »', 'version', f.version)
       from fiches_demarches f where f.cle = a.fiche_cle and f.actif),
    (select jsonb_build_object('type', 'service', 'ref', s.id::text, 'titre', s.nom, 'version', s.version,
              'detail', jsonb_strip_nulls(jsonb_build_object('nom', s.nom, 'adresse', s.adresse, 'horaires', s.horaires, 'telephone', s.telephone,
                          'site', s.site, 'a_apporter', case when cardinality(s.a_apporter) > 0 then to_jsonb(s.a_apporter) end)))
       from services_exterieurs s where s.id = a.service_id and s.actif and a.type = 'orienter')) end $$;

create or replace function public._bo_joindre_objets(p_demande uuid, p_message uuid, p_differee uuid, p_faire uuid[])
returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
-- demandes_defauts : joint l'objet de chaque tâche cochée « En même temps » ; un message parti passe la tâche à « envoyé ».
-- Une tâche sans objet n'est ni jointe ni marquée : la case ne coche que ce qui part vraiment.
declare a accompagnement; o jsonb; n int := 0;
begin
  for a in select * from accompagnement x where x.id = any(coalesce(p_faire, '{}')) and x.demande_id = p_demande
              and x.etat = 'a_faire' and x.type in ('expliquer','orienter') order by x.echeance nulls last loop
    o := _bo_objet_tache(a);
    continue when o is null;
    insert into demande_message_objets (demande_id, message_id, differee_id, accompagnement_id, type, ref, titre, version, detail)
    values (p_demande, p_message, p_differee, a.id, o->>'type', o->>'ref', left(o->>'titre', 200), (o->>'version')::int, o->'detail');
    if p_message is not null then perform faire_accompagnement(a.id, jsonb_build_object('resultat', 'fait')); end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._bo_joindre_objets(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;

create or replace function public._bo_taches_programmees(p_demande uuid)
returns uuid[]
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  -- demandes_defauts : les tâches dont l'objet part avec un message programmé (la nuit) : elles « partent à 8 h ».
  -- (un message programmé avant ce lot n'a pas d'objet enregistré : sa tâche compte si elle a un objet à joindre)
  select coalesce(array_agg(distinct t), '{}') from (
    select o.accompagnement_id t
      from demande_message_objets o join reponses_differees r on r.id = o.differee_id
     where r.demande_id = p_demande and r.envoye_le is null and r.annule_le is null and o.accompagnement_id is not null
    union
    select a.id from reponses_differees r cross join unnest(r.faire) f join accompagnement a on a.id = f
     where r.demande_id = p_demande and r.envoye_le is null and r.annule_le is null and a.etat = 'a_faire'
       and not exists (select 1 from demande_message_objets o where o.differee_id = r.id)
       and _bo_objet_tache(a) is not null) z $$;

create or replace function public._bo_promet_objet(p_texte text)
returns boolean
language sql immutable
set search_path to 'public', 'pg_temp'
as $$
  -- demandes_defauts : le texte promet un envoi (« je vous envoie », « je vous transmets », « ci-joint »…)
  -- (vérif. indépendante) pas un envoi : « je vous envoie un SMS / un message », « je vous joins demain » (au téléphone),
  -- « vous trouverez ci-dessous » (le contenu est dans le message)
  select coalesce(p_texte ~* '(je vous (envoie|transmets|fais suivre)(?!\s+((un|une)\s+(sms|texto|message|mail|e-mail|email|courriel|whatsapp|petit mot|mot)|par|d[eè]s|demain|ce soir|bient[oô]t)\M)|je vous joins\s+(le|la|les|l''|l’|un|une|ci)|ci-jointe?|vous trouverez (ci-)?joint|en pi[eè]ce jointe)', false) $$;

-- les aides internes ne s'appellent pas par l'API (visiteur ni membre) : seulement depuis les fonctions de la maison
revoke all on function public._dk_date_saisie(text) from public, anon, authenticated;
revoke all on function public._dk_liste_options(jsonb, text[]) from public, anon, authenticated;
revoke all on function public._dk_reponses_en_listes(jsonb, text, text) from public, anon, authenticated;
revoke all on function public._demandes_reponses_listes() from public, anon, authenticated;
revoke all on function public._bo_objet_tache(public.accompagnement) from public, anon, authenticated;
revoke all on function public._bo_taches_programmees(uuid) from public, anon, authenticated;
revoke all on function public._bo_promet_objet(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 6. Modifier le message programmé (« Modifier » dans la fiche)
create or replace function public.modifier_reponse_differee(p_id uuid, p_texte text)
returns uuid
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
-- demandes_defauts : le message relu la nuit se corrige jusqu'à 8 h (son auteur, ou la direction du pôle). Mêmes gardes que l'envoi.
declare r reponses_differees; d demandes; t text := btrim(coalesce(p_texte, ''));
begin
  select * into r from reponses_differees where id = p_id for update;
  if r.id is null then raise exception 'Message introuvable.'; end if;
  select * into d from demandes where id = r.demande_id;
  if not (r.auteur_id = auth.uid() or dirige_le_pole(d.pole_id)) then raise exception 'Message introuvable.'; end if;
  if r.envoye_le is not null then raise exception 'Ce message est déjà parti.'; end if;
  if r.annule_le is not null then raise exception 'Ce message ne partira pas : il a été retenu.'; end if;
  if char_length(t) < 10 then raise exception 'Le message est vide.'; end if;
  if char_length(t) > 4000 then raise exception 'Le message est trop long.'; end if;
  if t ~ '\[[^\]]*\]' then raise exception 'Il reste un [à compléter] dans votre message.'; end if;
  perform _bo_garde_texte(t);
  if _numero_sensible(t) then
    raise exception using message = 'Ce message contient ce qui ressemble à un numéro de compte bancaire ou de sécurité sociale. La maison ne les demande jamais : retirez-le avant d''envoyer.', hint = 'dk_message_interdit';
  end if;
  if _message_interdit(t) then
    raise exception using message = 'Ce message parle d''un document ou d''une information que la maison ne demande jamais (RIB, coordonnées bancaires, sécurité sociale, titre de séjour, nationalité, religion, mot de passe). Reformulez sans le citer.', hint = 'dk_message_interdit';
  end if;
  if _bo_promet_objet(t) and not exists (select 1 from demande_message_objets o where o.differee_id = r.id) then
    raise exception using message = 'Vous écrivez « je vous envoie », mais rien n''est joint à ce message. Retirez la phrase, ou ne l''envoyez pas et refaites-le en cochant le document.', hint = 'dk_promesse';
  end if;
  if t is distinct from r.contenu then
    update reponses_differees set contenu = t where id = p_id;
    perform _bo_noter(d.id, 'message_envoye', 'differe-modifie:' || p_id || ':' || left(md5(t), 12), 'Message programmé modifié : il part à 8 h', false, p_id);
  end if;
  return p_id;
end $$;
revoke all on function public.modifier_reponse_differee(uuid, text) from public, anon;
grant execute on function public.modifier_reponse_differee(uuid, text) to authenticated;

-- ---------------------------------------------------------------- 7. Les fonctions remplacées
-- 7a. _bo_dit : la date lue jour/mois/année ; les choix multiples relus même écrits en texte
CREATE OR REPLACE FUNCTION public._bo_dit(p_demande uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (demandes_defauts) date : _dk_date_saisie (jamais « ::date », qui suit le DateStyle MDY) ; type et besoin : listes (_dk_reponses_en_listes)
declare d demandes; g text; typ text; bes text[]; lieu text; dt date; t text; objet text; n int;
begin
  select * into d from demandes where id = p_demande;
  d.reponses := _dk_reponses_en_listes(d.reponses, d.service_id, d.motif);
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select phrase into objet from phrases_famille where guide_cle = g and option = '__objet__';
  select string_agg(coalesce(p.phrase, lower(o)), ' et ') into typ
    from jsonb_array_elements_text(case when jsonb_typeof(d.reponses->'type') = 'array' then d.reponses->'type' else '[]' end) o
    left join phrases_famille p on p.guide_cle = g and p.option = o;
  select array_agg(coalesce(p.phrase, lower(o))) into bes
    from jsonb_array_elements_text(case when jsonb_typeof(d.reponses->'besoin') = 'array' then d.reponses->'besoin' else '[]' end) o
    left join phrases_famille p on p.guide_cle = g and p.option = o
   where o <> 'Je ne sais pas';
  select coalesce(p.phrase, d.reponses->>'lieu') into lieu from (select 1) z left join phrases_famille p on p.guide_cle = g and p.option = d.reponses->>'lieu';
  dt := _dk_date_saisie(d.reponses->>'date');
  t := 'Vous nous avez écrit pour ' || coalesce(typ, objet, 'votre demande')
       || coalesce(' du ' || _bo_date_mots(dt), '') || coalesce(', ' || lieu, '') || '.';
  n := coalesce(cardinality(bes), 0);
  if n > 0 then
    t := t || ' Vous avez besoin de ' || case when n = 1 then bes[1]
                                              when n = 2 then bes[1] || ' et ' || bes[2]
                                              when n = 3 then bes[1] || ', ' || bes[2] || ' et ' || bes[3]
                                              else bes[1] || ', ' || bes[2] || ', ' || bes[3] || ', et de ' || (n - 3) ||
                                                   case when n - 3 = 1 then ' autre chose' else ' autres choses' end || ' que j''ai bien notées' end || '.';
  end if;
  return t;
end $function$;

-- 7b. _bo_prenom : « N fally » reste « N fally » (premier mot d'une ou deux lettres : on garde le mot suivant)
CREATE OR REPLACE FUNCTION public._bo_prenom(p uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (demandes_defauts) « N fally » → « N fally » (la signature disait « N, pôle Solidarité »), « El Hadji Malick » → « El Hadji » ; sinon le premier mot
  select nullif(case when char_length(split_part(x, ' ', 1)) <= 2 and split_part(x, ' ', 2) <> ''
                     then initcap(split_part(x, ' ', 1)) || ' ' || split_part(x, ' ', 2)
                     else initcap(split_part(x, ' ', 1)) end, '')
    from (select regexp_replace(btrim(coalesce(prenom, '')), '\s+', ' ', 'g') x from profils where id = p) z $function$;

-- 7c. _bo_variables : « je vous envoie » seulement pour ce qui a un objet, et pas pour ce qui part déjà à 8 h
CREATE OR REPLACE FUNCTION public._bo_variables(p_demande uuid, p_options jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) objet = _bo2_objet() (« le mariage de Moussa », « de votre fils », sinon « le mariage »)
-- (demandes_defauts) nous_faisons : « je vous envoie » + seulement les tâches expliquer/orienter qui ont un objet (_bo_objet_tache) ;
--                    jamais une tâche déjà jointe à un message programmé (_bo_taches_programmees)
declare d demandes; pr profils; g text; v jsonb; proch accompagnement; nf text; vf text; vf1 text; s services_exterieurs; dernier timestamptz;
        rel accompagnement; appel_le timestamptz; ou text; prog uuid[];
begin
  select * into d from demandes where id = p_demande;
  select * into pr from profils where id = d.auteur_id;
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire' order by a.echeance limit 1;
  prog := _bo_taches_programmees(d.id);
  -- « De notre côté » : je vous envoie le guide, les fiches, les pistes (s'ils existent) ; puis ce que font les pôles et la maison (3 au plus)
  select concat_ws(', et ',
           'je vous envoie ' || string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', ') filter (where z.t in ('expliquer','orienter')),
           string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', ') filter (where z.t not in ('expliquer','orienter')))
    into nf from (
    select coalesce(a.libelle_famille, a.libelle) l, a.type t from accompagnement a
     where a.demande_id = d.id and a.etat = 'a_faire' and a.visible_famille and a.type <> 'point_suivi'
       and a.id <> all(prog)
       and (a.type not in ('expliquer','orienter') or _bo_objet_tache(a) is not null)
     order by (a.type in ('expliquer','orienter')) desc, a.echeance nulls last limit 3) z;
  nf := nullif(nf, '');
  select string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', '), min(z.l) filter (where z.r = 1) into vf, vf1 from (
    select coalesce(x.libelle_famille, x.libelle) l, row_number() over (order by b.ordre, x.ordre) r from demarches_famille x join demande_besoins b on b.id = x.besoin_id
     where x.demande_id = d.id and x.visible_famille and x.annule_le is null and x.etat in ('a_faire','en_cours','bloque') order by b.ordre, x.ordre limit 3) z;
  if nullif(p_options->>'service_id', '') is not null then
    select * into s from services_exterieurs where id::text = p_options->>'service_id' and actif;
  end if;
  select a.* into rel from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire' order by a.cree_le desc limit 1;
  select max(le) into appel_le from points_suivi where demande_id = d.id and resultat = 'jointe';
  select greatest(max(m.created_at), (select max(le) from points_suivi where demande_id = d.id and resultat = 'jointe')) into dernier
    from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false);
  ou := case when proch.creneau is not null then proch.creneau
             when proch.echeance is null then null
             when extract(hour from proch.echeance at time zone 'Europe/Paris') >= 16 then 'en fin d''après-midi'
             when extract(hour from proch.echeance at time zone 'Europe/Paris') < 12 then 'dans la matinée'
             else 'en début d''après-midi' end;
  v := jsonb_build_object(
    -- forme d'adresse : le prénom ; dès 60 ans, le référent choisit (« Madame » ou « Monsieur » + nom) : jamais « Tonton » ni « Tata » par l'outil
    'appel', case when pr.date_naissance is not null and pr.date_naissance <= current_date - interval '60 years' then null else _bo_prenom(d.auteur_id) end,
    'referent', coalesce(_bo_prenom(coalesce(d.referent_id, auth.uid())), null),
    'pole', (select replace(split_part(nom, ' ', 1), ',', '') from poles where id = d.pole_id),
    'objet', _bo2_objet(p_demande),
    'ouverture', (select phrase from phrases_famille where guide_cle = g and option = '__ouverture__'),
    'dit', _bo_dit(p_demande),
    'dit_court', lower(left(regexp_replace(_bo_dit(p_demande), '^Vous nous avez écrit pour ', ''), 1)) || substr(regexp_replace(regexp_replace(_bo_dit(p_demande), '^Vous nous avez écrit pour ', ''), '\.$', ''), 2),
    'nous_faisons', nf, 'vous_faites', vf, 'vous_faites_1', lower(left(vf1, 1)) || substr(vf1, 2),
    'prochain_contact', case when proch.echeance is not null then 'le ' || _bo_jour_mots(proch.echeance) || coalesce(', ' || ou, '') end,
    'jour_appel', case when appel_le is null then null when (appel_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date
                       then 'ce ' || case when extract(hour from appel_le at time zone 'Europe/Paris') >= 18 then 'soir' else 'jour' end
                       else _bo_jour_mots(appel_le) end,
    'service', s.nom, 'service_adresse', s.adresse, 'service_horaires', s.horaires,
    'service_tel', case when s.telephone is not null then 'Téléphone : ' || s.telephone || '.' end,
    'a_emporter', case when cardinality(s.a_apporter) > 0 then array_to_string(s.a_apporter[1:4], ', ') end,
    'autre_pole', (select replace(split_part(nom, ' ', 1), ',', '') from poles where id = rel.pole_relais),
    'objet_relais', (select lower(left(coalesce(b.libelle_famille, b.libelle), 1)) || substr(coalesce(b.libelle_famille, b.libelle), 2)
                       from demande_besoins b where b.id = rel.besoin_id),
    'date_relais', case when rel.echeance is not null then 'le ' || _bo_jour_mots(rel.echeance) end,
    'ce_que_je_garde', 'tout le reste',
    'reste', case when vf1 is null then 'Vous n''avez plus rien à faire.' else 'Il vous reste seulement : ' || lower(left(vf1, 1)) || substr(vf1, 2) || '.' end,
    'date_dernier_echange', _bo_date_mots((coalesce(dernier, d.created_at) at time zone 'Europe/Paris')::date),
    'responsable_pole', (select _bo_prenom(m.profil_id) from pole_membres m where m.pole_id = d.pole_id and m.fonction = 'responsable' limit 1));
  -- ce que la personne qui envoie a choisi ou écrit (document, résultat, raison…) l'emporte
  return v || coalesce(p_options - 'service_id', '{}');
end $function$;

-- 7d. composer_reponse : « En même temps » ne propose que ce qui a un objet à joindre (et pas ce qui part déjà à 8 h)
CREATE OR REPLACE FUNCTION public.composer_reponse(p_demande uuid, p_modele text, p_options jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (demandes_defauts) en_meme_temps.expliquer_a_envoyer : seulement les tâches qui ont un objet (« objet » : type, titre), hors message
-- programmé ; sans_objet : celles qui n'en ont pas (rien n'est promis) ; deja_programme : le message qui part déjà à 8 h
declare d demandes; v jsonb; b record; t text; blocs jsonb := '[]'; texte text := ''; vide boolean; var text; nb int; mots int; m modeles_reponse;
        prog uuid[];
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  select * into m from modeles_reponse where cle = p_modele and actif;
  if m.cle is null or not exists (select 1 from modeles_reponse_blocs where modele_cle = p_modele) then raise exception 'Modèle introuvable.'; end if;
  v := _bo_variables(p_demande, p_options);
  prog := _bo_taches_programmees(d.id);
  for b in select * from modeles_reponse_blocs where modele_cle = p_modele order by ordre loop
    t := b.texte; vide := false;
    for var in select (regexp_matches(b.texte, '\{([a-z_0-9]+)\}', 'g'))[1] loop
      if coalesce(btrim(v->>var), '') = '' then
        if b.si_vide = 'masquer' then vide := true; end if;
        t := replace(t, '{' || var || '}', '[à compléter]');
      else
        t := replace(t, '{' || var || '}', v->>var);
      end if;
    end loop;
    t := btrim(regexp_replace(t, '\s{2,}', ' ', 'g'));
    if vide then
      blocs := blocs || jsonb_build_object('ordre', b.ordre, 'bloc', b.bloc, 'titre', b.titre, 'texte', null, 'vide', true);
    else
      blocs := blocs || jsonb_build_object('ordre', b.ordre, 'bloc', b.bloc, 'titre', b.titre, 'texte', t, 'vide', false);
      texte := texte || case when texte = '' then '' else E'\n' end || t;
    end if;
  end loop;
  nb := (select count(*) from regexp_matches(texte, '\[[^\]]*\]', 'g'));
  mots := coalesce(array_length(regexp_split_to_array(btrim(texte), '\s+'), 1), 0);
  return jsonb_build_object('modele', p_modele, 'titre', m.titre, 'statut_modele', m.statut, 'blocs', blocs, 'texte', texte,
    'a_completer', nb, 'mots', mots, 'secondes', round(mots / 2.4), 'trop_long', mots > 120,
    'nuit', _bo_nuit(now()) and not (_est_deuil(d) or coalesce(d.urgente, false)),
    'aine_sans_forme', (v->>'appel') is null,
    'deja_programme', (select jsonb_build_object('id', r.id, 'part_le', r.part_le, 'par', _bo_prenom(r.auteur_id)) from reponses_differees r
                        where r.demande_id = d.id and r.envoye_le is null and r.annule_le is null order by r.cree_le limit 1),
    'en_meme_temps', jsonb_build_object(
       'expliquer_a_envoyer', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'libelle', coalesce(a.libelle_famille, a.libelle),
                                                 'objet', _bo_objet_tache(a) - 'detail') order by a.echeance nulls last), '[]')
                                 from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type in ('expliquer','orienter')
                                  and a.id <> all(prog) and _bo_objet_tache(a) is not null),
       'sans_objet', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'libelle', coalesce(a.libelle_famille, a.libelle)) order by a.echeance nulls last), '[]')
                        from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type in ('expliquer','orienter')
                         and a.id <> all(prog) and _bo_objet_tache(a) is null),
       'prochain_point', (select jsonb_build_object('id', a.id, 'le', a.echeance, 'mots', _bo_jour_mots(a.echeance)) from accompagnement a
                           where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire' order by a.echeance limit 1)));
end $function$;

-- 7e. envoyer_reponse : un seul message à la fois, jamais deux fois le même ; l'objet promis part avec le message ;
--     p_id (identifiant choisi par l'appareil, lot messagerie) : « Réessayer » rend le message déjà enregistré au lieu d'en créer un second.
--     La signature change (5e paramètre) : l'ancienne est retirée, les droits sont remis à l'identique (authenticated, service_role).
drop function if exists public.envoyer_reponse(uuid, text, text, uuid[]);
CREATE OR REPLACE FUNCTION public.envoyer_reponse(p_demande uuid, p_texte text, p_modele text DEFAULT NULL::text, p_faire uuid[] DEFAULT '{}'::uuid[], p_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) entre 21 h et 8 h (hors deuil et urgence), le message relu attend 8 h dans reponses_differees (règle L3)
-- (demandes_defauts) gardes : verrou par demande ; refus si un message part déjà à 8 h (dk_deja_programme, détail = son id) ;
-- refus du même texte, même auteur, depuis moins de 10 minutes, programmé ou non (dk_doublon) ; « je vous envoie » sans objet joint
-- refusé (dk_promesse). « En même temps » : seules les tâches qui ont un objet sont jointes (demande_message_objets) et passent à « envoyé ».
-- p_id : l'identifiant choisi par l'appareil. S'il existe déjà (message parti ou programmé, même demande, même auteur), on le rend
-- sans rien refaire : un « Réessayer » après une coupure réseau n'envoie jamais un second message. Un identifiant pris ailleurs : refusé.
declare d demandes; v uuid; part timestamptz; t text := btrim(coalesce(p_texte, '')); deja uuid; n_obj int;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if p_texte is null or char_length(t) < 10 then raise exception 'Le message est vide.'; end if;
  if char_length(p_texte) > 4000 then raise exception 'Le message est trop long.'; end if;
  if p_texte ~ '\[[^\]]*\]' then raise exception 'Il reste un [à compléter] dans votre message.'; end if;
  perform _bo_garde_texte(p_texte);
  -- deux envois simultanés (double clic, deux onglets) passent l'un après l'autre : le second voit le premier
  perform pg_advisory_xact_lock(hashtextextended('envoyer_reponse:' || p_demande::text, 0));
  if p_id is not null then
    if exists (select 1 from demande_messages m where m.id = p_id and m.demande_id = p_demande and m.auteur_id = auth.uid())
       or exists (select 1 from reponses_differees r where r.id = p_id and r.demande_id = p_demande and r.auteur_id = auth.uid()) then
      return p_id;                                                   -- déjà enregistré : « Réessayer » ne double rien
    end if;
    if exists (select 1 from demande_messages m where m.id = p_id) or exists (select 1 from reponses_differees r where r.id = p_id) then
      raise exception 'Identifiant de message déjà utilisé.';
    end if;
  end if;
  -- (vérif. indépendante) un message de fin (clôture) ou un deuil / une urgence n'est jamais bloqué par un message programmé :
  -- à 8 h, le message programmé d'une demande terminée est retenu et seul le message de fin part (envoyer_reponses_differees)
  select r.id into deja from reponses_differees r where r.demande_id = p_demande and r.envoye_le is null and r.annule_le is null order by r.cree_le limit 1;
  if deja is not null and coalesce(p_modele, '') not in ('bo:cloture','bo:sans-nouvelles','bo:hors-champ')
     and not (_est_deuil(d) or coalesce(d.urgente, false)) then
    raise exception using message = 'Un message part déjà à 8 h pour cette demande. Modifiez-le dans « Messages », ou choisissez de ne pas l''envoyer, puis recommencez.',
                          hint = 'dk_deja_programme', detail = deja::text;
  end if;
  if exists (select 1 from demande_messages m where m.demande_id = p_demande and m.auteur_id = auth.uid() and not coalesce(m.interne, false)
               and md5(btrim(m.contenu)) = md5(t) and m.created_at > now() - interval '10 minutes')
     or exists (select 1 from reponses_differees r where r.demande_id = p_demande and r.auteur_id = auth.uid() and r.annule_le is null
               and md5(btrim(r.contenu)) = md5(t) and r.cree_le > now() - interval '10 minutes') then
    raise exception using message = 'Ce message vient déjà de partir : il n''est pas envoyé une seconde fois.', hint = 'dk_doublon';
  end if;
  select count(*) into n_obj from accompagnement a where a.id = any(coalesce(p_faire, '{}')) and a.demande_id = p_demande and a.etat = 'a_faire'
     and a.type in ('expliquer','orienter') and _bo_objet_tache(a) is not null;
  if n_obj = 0 and _bo_promet_objet(t) then
    raise exception using message = 'Vous écrivez « je vous envoie », mais rien n''est joint. Cochez le document à joindre, ou retirez la phrase.', hint = 'dk_promesse';
  end if;
  if _bo_nuit(now()) and not (_est_deuil(d) or coalesce(d.urgente, false)) then
    -- les mêmes gardes que le message, tout de suite (rien ne doit être refusé à 8 h, quand personne ne relit)
    if _numero_sensible(p_texte) then
      raise exception using message = 'Ce message contient ce qui ressemble à un numéro de compte bancaire ou de sécurité sociale. La maison ne les demande jamais : retirez-le avant d''envoyer.', hint = 'dk_message_interdit';
    end if;
    if _message_interdit(p_texte) then
      raise exception using message = 'Ce message parle d''un document ou d''une information que la maison ne demande jamais (RIB, coordonnées bancaires, sécurité sociale, titre de séjour, nationalité, religion, mot de passe). Reformulez sans le citer.', hint = 'dk_message_interdit';
    end if;
    part := _bo2_huit_heures(now());
    insert into reponses_differees (id, demande_id, contenu, modele, faire, auteur_id, part_le)
    values (coalesce(p_id, gen_random_uuid()), p_demande, t, p_modele, coalesce(p_faire, '{}'), auth.uid(), part) returning id into v;
    perform _bo_joindre_objets(p_demande, null, v, p_faire);          -- l'objet attend avec le message ; la tâche passe à « envoyé » à 8 h
    perform _bo_noter(p_demande, 'message_envoye', 'differe:' || v, 'Message relu : il part à 8 h', false, v);
    return v;
  end if;
  insert into demande_messages (id, demande_id, contenu, interne) values (coalesce(p_id, gen_random_uuid()), p_demande, t, false) returning id into v;
  perform _bo_premiere_reponse(p_demande);
  perform _bo_joindre_objets(p_demande, v, null, p_faire);
  return v;
end $function$;
revoke all on function public.envoyer_reponse(uuid, text, text, uuid[], uuid) from public, anon;
grant execute on function public.envoyer_reponse(uuid, text, text, uuid[], uuid) to authenticated, service_role;

-- 7f. envoyer_reponses_differees : jamais deux fois le même message ; l'objet suit son message
CREATE OR REPLACE FUNCTION public.envoyer_reponses_differees(p_maintenant timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2)
-- (demandes_defauts) un contenu identique déjà parti pour la même demande dans les 12 h est annulé (erreur « doublon ») ;
-- les objets joints la nuit passent au message ; seules les tâches dont l'objet est joint passent à « envoyé »
declare r reponses_differees; v uuid; a uuid; n int := 0; claims text := current_setting('request.jwt.claims', true);
        sub text := current_setting('request.jwt.claim.sub', true);
begin
  if auth.uid() is not null and not (est_gouvernement() or est_direction_bureau() or est_secretariat()) then
    raise exception 'Réservé au bureau.'; end if;
  -- (vérif. finale) une personne connectée rattrape à l'heure réelle : elle n'avance jamais l'horloge (sinon envoi en pleine nuit)
  if auth.uid() is not null then p_maintenant := now(); end if;
  if _bo_nuit(p_maintenant) then return 0; end if;
  for r in select * from reponses_differees where envoye_le is null and annule_le is null and part_le <= p_maintenant order by cree_le for update skip locked loop
    begin
      -- le message part au nom de qui l'a relu (message_auteur lit auth.uid())
      perform set_config('request.jwt.claim.sub', coalesce(r.auteur_id::text, ''), true);
      perform set_config('request.jwt.claims', json_build_object('sub', r.auteur_id, 'role', 'authenticated')::text, true);
      -- (vérif. finale) coalesce : un message libre (sans modèle) d'une demande terminée avant 8 h est retenu lui aussi
      if exists (select 1 from demandes where id = r.demande_id and statut in ('resolue','close'))
         and coalesce(r.modele, '') not in ('bo:cloture','bo:sans-nouvelles','bo:hors-champ') then
        update reponses_differees set annule_le = now(), erreur = 'Demande terminée avant 8 h' where id = r.id;
      elsif exists (select 1 from demande_messages m where m.demande_id = r.demande_id and not coalesce(m.interne, false)
                      and md5(btrim(m.contenu)) = md5(btrim(r.contenu)) and m.created_at > now() - interval '12 hours') then
        update reponses_differees set annule_le = now(), erreur = 'doublon' where id = r.id;
      else
        insert into demande_messages (demande_id, contenu, interne) values (r.demande_id, r.contenu, false) returning id into v;
        perform _bo_premiere_reponse(r.demande_id);
        update demande_message_objets set message_id = v where differee_id = r.id;
        foreach a in array coalesce(r.faire, '{}') loop
          begin
            if exists (select 1 from demande_message_objets o where o.differee_id = r.id and o.accompagnement_id = a) then
              if exists (select 1 from accompagnement where id = a and demande_id = r.demande_id and etat = 'a_faire' and type in ('expliquer','orienter')) then
                perform faire_accompagnement(a, jsonb_build_object('resultat', 'fait'));
              end if;
            else
              perform _bo_joindre_objets(r.demande_id, v, null, array[a]);     -- message programmé avant ce lot : l'objet est joint s'il existe
            end if;
          exception when others then raise log 'envoyer_reponses_differees : tâche % (%)', a, sqlerrm;
          end;
        end loop;
        update reponses_differees set envoye_le = now(), message_id = v where id = r.id and envoye_le is null;
        n := n + 1;
      end if;
    exception when others then
      update reponses_differees set erreur = left(sqlerrm, 300) where id = r.id;
      raise log 'envoyer_reponses_differees : % (%)', r.id, sqlerrm;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  return n;
end $function$;

-- 7g. fiche_demande : + programmes (messages qui partent à 8 h) et objets (ce qui est parti avec les messages)
CREATE OR REPLACE FUNCTION public.fiche_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (demandes_defauts) niveau complet : « programmes » (reponses_differees non parties, non retenues, avec leurs objets) et « objets »
declare d demandes; niv text; complet boolean; res jsonb; pr profils;
begin
  select * into d from demandes where id = p_demande;
  niv := niveau_demande(p_demande);
  if d.id is null or niv not in ('complet','supervision','resume') then raise exception 'Demande introuvable.'; end if;
  complet := niv = 'complet';
  select * into pr from profils where id = d.auteur_id;
  res := jsonb_build_object(
    'niveau', niv,
    'demande', jsonb_strip_nulls(jsonb_build_object('id', d.id, 'numero', d.numero, 'motif', coalesce(d.motif, d.objet), 'service_id', d.service_id,
        'pole_id', d.pole_id, 'pole_nom', (select nom from poles where id = d.pole_id), 'urgente', coalesce(d.urgente, false), 'sante', coalesce(d.sante, false),
        'deuil', _est_deuil(d), 'deuil_dossier_id', case when _est_deuil(d) then (select id from deuil_dossiers where demande_id = d.id) end,
        'created_at', d.created_at, 'statut', d.statut, 'issue', d.issue, 'premiere_reponse_le', d.premiere_reponse_le,
        'objectif_h', _bo_objectif_h(d), 'canal_prefere', d.canal_prefere, 'creneau_prefere', case when complet then d.creneau_prefere end)),
    'personne', jsonb_strip_nulls(jsonb_build_object('prenom', _bo_prenom(d.auteur_id), 'profil_id', case when complet then d.auteur_id end,
        'ville', case when complet then pr.ville end,
        'aine', case when complet then coalesce(pr.date_naissance <= current_date - interval '60 years', false) end,
        'pour', case when complet and d.pour_personne_id is not null then (select initcap(split_part(coalesce(x.prenom, ''), ' ', 1)) from personnes x where x.id = d.pour_personne_id) end)),
    'pastilles', jsonb_build_object(
        'prefere_appel', d.canal_prefere = 'appel' or exists (select 1 from demande_messages m where m.demande_id = d.id and m.auteur_id = d.auteur_id
                           and not coalesce(m.interne, false) and m.contenu ~* '^(Appelez-moi plutôt|Je n’ai pas compris)'),
        'coche_elle_meme', exists (select 1 from demarches_famille x where x.demande_id = d.id and x.coche_source = 'famille'),
        'partage_poles', pr.consentement_poles_le is not null or _bo_accord(d.id, 'partage_pole')),
    'prochaine', prochaine_chose(p_demande),
    'besoins', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', b.id, 'cle', b.cle, 'libelle', b.libelle, 'sous_titre', b.sous_titre, 'etat', b.etat, 'regle_quand', b.regle_quand,
        'a_savoir', case when complet then b.a_savoir end, 'a_la_maison', b.a_la_maison, 'resultat', b.resultat,
        'progression', (select jsonb_build_object('faites', count(*) filter (where etat = 'fait'), 'total', count(*))
                          from demarches_famille x where x.besoin_id = b.id and x.annule_le is null),
        'demarches', case when complet then (select coalesce(jsonb_agg(_bo_demarche_json(x, false) order by x.ordre), '[]')
                          from demarches_famille x where x.besoin_id = b.id and x.annule_le is null) end,
        'accompagnement', (select coalesce(jsonb_agg(_bo_acc_json(a, niv) order by (a.etat = 'fait'), a.echeance nulls last), '[]')
                          from accompagnement a where a.besoin_id = b.id and a.etat <> 'annule'),
        'annonces', case when complet then (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'nature', n.nature, 'etat', n.etat, 'publiee_le', n.publiee_le)), '[]')
                          from annonces_bonne_nouvelle n where n.demande_id = d.id and b.a_la_maison) end)) order by b.ordre), '[]')
        from demande_besoins b where b.demande_id = d.id),
    'hors_besoin', (select coalesce(jsonb_agg(_bo_acc_json(a, niv) order by a.echeance nulls last), '[]')
                      from accompagnement a where a.demande_id = d.id and a.besoin_id is null and a.etat <> 'annule'),
    'chronologie', chronologie_demande(p_demande, 3));
  if complet then
    res := res || jsonb_build_object(
      'dit', _bo_dit(p_demande),
      'reponses', d.reponses,
      'description', d.description,
      'points', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'le', s.le, 'resultat', s.resultat, 'essai', s.essai, 'duree_min', s.duree_min,
                    'phrase', s.phrase, 'aide', s.aide, 'par', _bo_prenom(s.par), 'prochain_point_le', s.prochain_point_le) order by s.le desc), '[]')
                 from (select * from points_suivi where demande_id = d.id order by le desc limit 5) s),
      'accords', (select coalesce(jsonb_agg(jsonb_build_object('objet', a.objet, 'precision', a.precision, 'moyen', a.moyen, 'donne_le', a.donne_le)), '[]')
                    from demande_accords a where a.demande_id = d.id and a.retire_le is null),
      'bilan', (select to_jsonb(b) - 'foyer_id' - 'corrections' from bilans_demande b where b.demande_id = d.id),
      'programmes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'contenu', r.contenu, 'part_le', r.part_le, 'cree_le', r.cree_le,
                        'par', _bo_prenom(r.auteur_id), 'a_moi', r.auteur_id = auth.uid(),
                        'peut_modifier', coalesce(r.auteur_id = auth.uid(), false) or dirige_le_pole(d.pole_id),
                        'objets', (select coalesce(jsonb_agg(jsonb_build_object('type', o.type, 'ref', o.ref, 'titre', o.titre, 'accompagnement_id', o.accompagnement_id) order by o.cree_le), '[]')
                                     from demande_message_objets o where o.differee_id = r.id)) order by r.cree_le), '[]')
                       from reponses_differees r where r.demande_id = d.id and r.envoye_le is null and r.annule_le is null),
      'objets', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('message_id', o.message_id, 'type', o.type, 'ref', o.ref, 'titre', o.titre,
                    'detail', o.detail)) order by o.cree_le), '[]')
                   from demande_message_objets o where o.demande_id = d.id and o.message_id is not null));
  else
    res := res || jsonb_build_object('echanges', 'Les échanges avec la famille sont lus seulement par le pôle qui suit.');
  end if;
  return res;
end $function$;

-- 7h. prochaine_chose : ce qui part à 8 h n'est plus « à faire » ; règle « message_programme » ; « Féliciter » seulement pour une étape faite
CREATE OR REPLACE FUNCTION public.prochaine_chose(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) famille_bloquee : une aide compte à partir de son activation (active_le), pas de sa création
-- (demandes_defauts) une tâche jointe à un message programmé ne se refait pas (exclue de tache_due / tache_a_venir) ; règle
-- « message_programme » tant qu'un message attend 8 h (sauf si la famille a écrit depuis) ; « famille_a_avance » sur une étape
-- seulement « en cours » : « {prenom} y travaille », pas de félicitations
declare d demandes; niv text; r regles_prochaine_chose; ok boolean; vals jsonb; cible uuid; ech timestamptz;
        contact boolean; n_propose int; dernier_equipe timestamptz; msg_famille timestamptz; prefere boolean; appel_ok boolean;
        bloq demarches_famille; pt accompagnement; avance demarches_famille; due accompagnement; rel accompagnement; proch accompagnement;
        tout_regle boolean; orga text; prenom text; compte jsonb; c_est text; c_mot text; ret jsonb;
        prog uuid[]; progm reponses_differees; prog_objets text; titre text; bouton text;
begin
  select * into d from demandes where id = p_demande;
  niv := niveau_demande(p_demande);
  if d.id is null or niv not in ('complet','supervision','resume') then raise exception 'Demande introuvable.'; end if;
  prenom := coalesce(_bo_prenom(d.auteur_id), 'la famille');
  compte := _bo_compte(p_demande);
  ret := jsonb_build_object('demande_id', d.id, 'numero', d.numero, 'etat', _bo_etat(d), 'etat_mot', _bo_etat_mot(d),
           'suivie_par', case when d.referent_id is not null then jsonb_build_object('id', d.referent_id, 'prenom', _bo_prenom(d.referent_id)) end,
           'urgent', coalesce(d.urgente, false) or _est_deuil(d), 'deuil', _est_deuil(d),
           'elle_doit', case when niv = 'complet' then compte->'elle_doit' else (compte->'elle_doit') - 'bloquee' end, 'nous_devons', compte->'nous_devons',
           -- (presidence_prendre) ce que la personne connectée peut faire de la demande : la prendre, la confier
           'peut_prendre', peut_prendre_demande(d.id),
           'peut_confier', coalesce(d.statut not in ('resolue','close') and (dirige_le_pole(d.pole_id)
                             or (d.referent_id = auth.uid() and not coalesce(d.sante, false) and est_presidence())), false));
  if d.statut in ('resolue','close') then
    return ret || jsonb_build_object('regle', 'terminee', 'titre', 'Demande terminée', 'raison', null, 'bouton', 'Voir le bilan',
                                     'type', 'expliquer', 'c_est_a', null, 'c_est_a_mot', null);
  end if;

  contact := d.premiere_reponse_le is not null or exists (select 1 from points_suivi where demande_id = d.id and resultat = 'jointe');
  select count(*) into n_propose from accompagnement where demande_id = d.id and etat = 'propose';
  select greatest(d.created_at, (select max(le) from points_suivi where demande_id = d.id),
                  (select max(m.created_at) from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)
                     and m.auteur_id is distinct from d.auteur_id)) into dernier_equipe;
  select max(m.created_at) into msg_famille from demande_messages m
   where m.demande_id = d.id and m.auteur_id = d.auteur_id and not coalesce(m.interne, false);
  prefere := d.canal_prefere = 'appel' or exists (select 1 from demande_messages m where m.demande_id = d.id and m.auteur_id = d.auteur_id
                                                   and not coalesce(m.interne, false) and m.contenu ~* '^(Appelez-moi plutôt|Je n’ai pas compris)');
  appel_ok := exists (select 1 from points_suivi where demande_id = d.id and resultat = 'jointe');
  prog := _bo_taches_programmees(d.id);
  select x.* into progm from reponses_differees x where x.demande_id = d.id and x.envoye_le is null and x.annule_le is null order by x.cree_le desc limit 1;
  select string_agg(o.titre, ', ' order by o.cree_le) into prog_objets from demande_message_objets o join reponses_differees x on x.id = o.differee_id
   where x.demande_id = d.id and x.envoye_le is null and x.annule_le is null;
  select x.* into bloq from demarches_famille x where x.demande_id = d.id and x.etat = 'bloque' and x.annule_le is null
     and not exists (select 1 from accompagnement a where a.demande_id = d.id and a.besoin_id = x.besoin_id and a.etat = 'a_faire'
                       and a.type in ('expliquer','orienter','relais','mobiliser') and coalesce(a.active_le, a.cree_le) >= coalesce(x.coche_le, x.cree_le))
   order by x.coche_le nulls last limit 1;
  select a.* into pt from accompagnement a where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire'
     and a.echeance <= _bo_fin_du_jour() order by a.echeance limit 1;
  select x.* into avance from demarches_famille x where x.demande_id = d.id and x.coche_source = 'famille' and x.etat in ('fait','en_cours')
     and x.annule_le is null and x.coche_le > coalesce(dernier_equipe, d.created_at) order by x.coche_le desc limit 1;
  select a.* into due from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type not in ('point_suivi','relais')
     and a.echeance <= _bo_fin_du_jour() and a.id <> all(prog) order by a.echeance limit 1;
  select a.* into rel from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire'
     and a.relais_statut in ('envoye','accepte') order by a.echeance limit 1;
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type <> 'relais'
     and a.echeance > _bo_fin_du_jour() and a.id <> all(prog) order by a.echeance limit 1;
  tout_regle := exists (select 1 from demande_besoins where demande_id = d.id)
                and not exists (select 1 from demande_besoins where demande_id = d.id and etat in ('a_traiter','en_cours'));
  if proch.id is not null and proch.type = 'point_suivi' then
    select coalesce(s.nom, 'un service') into orga from accompagnement o left join services_exterieurs s on s.id = o.service_id
     where o.demande_id = d.id and o.type = 'orienter' and o.etat = 'fait' and o.besoin_id is not distinct from proch.besoin_id
       and o.retour_prevu_le = (proch.echeance at time zone 'Europe/Paris')::date limit 1;
  end if;

  for r in select * from regles_prochaine_chose where actif order by ordre loop
    vals := jsonb_build_object('prenom', prenom); cible := null; ech := null;
    ok := case r.code
      when 'urgence_sans_contact' then (coalesce(d.urgente, false) or _est_deuil(d)) and not contact
      when 'sans_referent' then d.referent_id is null
      when 'plan_a_valider' then n_propose > 0
      when 'message_programme' then progm.id is not null and (msg_famille is null or msg_famille <= progm.cree_le)
      when 'famille_a_repondu' then msg_famille is not null and msg_famille > coalesce(dernier_equipe, d.created_at) and contact
      when 'prefere_appel' then prefere and not appel_ok
      when 'premiere_reponse' then d.premiere_reponse_le is null
           and (case when coalesce(d.urgente, false) or _est_deuil(d) then d.created_at + make_interval(hours => _bo_objectif_h(d))
                     else _ajouter_heures_ouvrees(d.created_at, _bo_objectif_h(d)) end) < now()
      when 'famille_bloquee' then bloq.id is not null
      when 'point_du_jour' then pt.id is not null
      when 'famille_a_avance' then avance.id is not null
      when 'tache_due' then due.id is not null
      when 'tout_regle' then tout_regle
      when 'attente_relais' then rel.id is not null and proch.id is null
      when 'attente_organisme' then orga is not null
      when 'tache_a_venir' then proch.id is not null and proch.type <> 'point_suivi'
      when 'attente_famille' then proch.id is not null and proch.type = 'point_suivi'
      when 'sans_date' then true
      else false end;
    continue when not coalesce(ok, false);
    case r.code
      when 'message_programme' then vals := vals || jsonb_build_object('avec', coalesce(', avec ' || lower(left(prog_objets, 1)) || substr(prog_objets, 2), ''));
           cible := progm.id; ech := progm.part_le;
      when 'famille_a_repondu' then vals := vals || jsonb_build_object('quand', _bo_quand(msg_famille));
      when 'premiere_reponse' then vals := vals || jsonb_build_object('quand', _bo_quand(d.created_at));
      when 'plan_a_valider' then vals := vals || jsonb_build_object('n', n_propose);
      when 'famille_bloquee' then vals := vals || jsonb_build_object('libelle', coalesce(bloq.libelle_famille, bloq.libelle), 'quand', _bo_quand(bloq.coche_le));
           cible := bloq.id;
      when 'point_du_jour' then vals := vals || jsonb_build_object('creneau', case when pt.echeance < now() - interval '1 day' then '(en retard)'
                                       else coalesce(pt.creneau, _bo_quand(pt.echeance)) end, 'question', coalesce(pt.question, pt.libelle));
           cible := pt.id; ech := pt.echeance;
      when 'famille_a_avance' then vals := vals || jsonb_build_object('libelle', coalesce(avance.libelle_famille, avance.libelle), 'quand', _bo_quand(avance.coche_le));
           cible := avance.id;
      when 'tache_due' then vals := vals || jsonb_build_object('libelle', due.libelle, 'quand', _bo_quand(due.echeance)); cible := due.id; ech := due.echeance;
      when 'attente_relais' then vals := vals || jsonb_build_object('pole', coalesce((select nom from poles where id = rel.pole_relais), rel.pole_relais),
                                   'quand', 'd''ici ' || coalesce(_bo_jour_mots(rel.echeance), 'quelques jours')); cible := rel.id; ech := rel.echeance;
      when 'attente_organisme' then vals := vals || jsonb_build_object('libelle', orga, 'quand', 'le ' || _bo_jour_mots(proch.echeance)); cible := proch.id; ech := proch.echeance;
      when 'tache_a_venir' then vals := vals || jsonb_build_object('libelle', proch.libelle, 'quand', 'le ' || _bo_jour_mots(proch.echeance));
           cible := proch.id; ech := proch.echeance;
      when 'attente_famille' then vals := vals || jsonb_build_object('quand', 'le ' || _bo_jour_mots(proch.echeance), 'question', coalesce(proch.question, proch.libelle));
           cible := proch.id; ech := proch.echeance;
      else null;
    end case;
    -- vérification du 28/12 : en lecture restreinte (bureau, gouvernement), ni le détail des démarches ni ce que l'équipe a écrit
    if niv <> 'complet' then
      vals := vals || jsonb_build_object('libelle', case when r.code in ('famille_bloquee','famille_a_avance') then 'une étape de la famille' else vals->>'libelle' end,
                                         'question', null, 'avec', '');
    end if;
    c_est := r.c_est_a;
    c_mot := case c_est when 'nous' then 'nous' || coalesce(', ' || _bo_quand(coalesce(ech, now())), '')
                        when 'famille' then 'la famille'
                        when 'pole' then 'le pôle ' || coalesce((select nom from poles where id = rel.pole_relais), '')
                        when 'organisme' then coalesce(orga, 'un service') end;
    titre := _bo_gabarit(r.titre, vals); bouton := _bo_gabarit(r.bouton, vals);
    if r.code = 'message_programme' then c_mot := prenom || ', à 8 h'; end if;
    if r.code = 'famille_a_avance' and avance.etat = 'en_cours' then
      titre := _bo_gabarit('{prenom} y travaille : {libelle}', vals); bouton := 'Lire';
    end if;
    return ret || jsonb_build_object('regle', r.code, 'titre', titre, 'raison', case when niv = 'complet' then nullif(_bo_gabarit(r.raison, vals), '') end,
                    'bouton', bouton, 'type', case when r.code = 'tache_due' then
                       case due.type when 'orienter' then 'orienter' when 'mobiliser' then 'mobiliser' when 'rdv' then 'rdv' else 'expliquer' end else r.type end,
                    'c_est_a', c_est, 'c_est_a_mot', c_mot, 'cible_id', cible, 'echeance', ech,
                    'en_retard_jours', case when ech is not null and ech < now() - interval '1 day'
                                            then ((now() at time zone 'Europe/Paris')::date - (ech at time zone 'Europe/Paris')::date) end);
  end loop;
  return ret || jsonb_build_object('regle', 'sans_date', 'titre', 'Fixer le prochain point', 'bouton', 'Fixer un point', 'type', 'point_suivi',
                                   'c_est_a', 'nous', 'c_est_a_mot', 'nous');
end $function$;

-- 7i. _bo_compte : « Nous devons » ne compte plus ce qui part à 8 h
CREATE OR REPLACE FUNCTION public._bo_compte(p_demande uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (demandes_defauts) nous_devons : les tâches jointes à un message programmé sont « programmees », plus « a_faire » ni « prochaine »
  select jsonb_build_object(
    'elle_doit', (select jsonb_build_object('total', count(*), 'faites', count(*) filter (where etat = 'fait'),
                          'en_cours', count(*) filter (where etat = 'en_cours'), 'bloquees', count(*) filter (where etat = 'bloque'),
                          'bloquee', (select coalesce(libelle_famille, libelle) from demarches_famille b where b.demande_id = p_demande and b.etat = 'bloque'
                                        and b.annule_le is null order by b.coche_le limit 1))
                    from demarches_famille where demande_id = p_demande and annule_le is null),
    'nous_devons', (select jsonb_build_object('a_faire', count(*) filter (where etat = 'a_faire' and not id = any(prog.ids)), 'faites', count(*) filter (where etat = 'fait'),
                          'proposees', count(*) filter (where etat = 'propose'),
                          'programmees', count(*) filter (where etat = 'a_faire' and id = any(prog.ids)),
                          'en_retard', count(*) filter (where etat = 'a_faire' and echeance < now() and type <> 'relais' and not id = any(prog.ids)),
                          'prochaine', (select n.libelle from accompagnement n where n.demande_id = p_demande and n.etat = 'a_faire'
                                          and not n.id = any(_bo_taches_programmees(p_demande)) order by n.echeance nulls last limit 1))
                      from accompagnement cross join (select _bo_taches_programmees(p_demande) ids) prog where demande_id = p_demande)) $function$;

-- 7j. _bo_groupe : un message programmé range la demande dans « Plus tard »
CREATE OR REPLACE FUNCTION public._bo_groupe(p_regle text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case p_regle when 'urgence_sans_contact' then 'urgent' when 'point_du_jour' then 'points_du_jour'
                      when 'famille_bloquee' then 'bloquees' when 'famille_a_repondu' then 'ont_avance' when 'famille_a_avance' then 'ont_avance'
                      when 'sans_referent' then 'a_prendre' when 'attente_relais' then 'plus_tard' when 'attente_organisme' then 'plus_tard'
                      when 'attente_famille' then 'plus_tard' when 'tache_a_venir' then 'plus_tard' when 'message_programme' then 'plus_tard'
                      when 'terminee' then 'terminees' else 'a_nous' end $function$;

-- 7k. espace_demande : « Le guide… Envoyé le… » porte l'objet joint (la famille l'ouvre)
CREATE OR REPLACE FUNCTION public.espace_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (demandes_defauts) accompagnement[].objet : l'objet parti avec un message pour cette tâche (guide, fiche, service)
declare d demandes; g text; objet text; proch accompagnement; c text;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_famille_demande(p_demande) then raise exception 'Demande introuvable.'; end if;
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select phrase into objet from phrases_famille where guide_cle = g and option = '__objet__';
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire' and a.visible_famille
   order by a.echeance limit 1;
  c := case when d.statut in ('resolue','close') then null
            when exists (select 1 from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire' and a.visible_famille)
                 and not exists (select 1 from demarches_famille x where x.demande_id = d.id and x.etat in ('a_faire','en_cours','bloque') and x.annule_le is null)
              then 'Nous attendons la réponse de notre pôle ' || coalesce((select p.nom from accompagnement a join poles p on p.id = a.pole_relais
                     where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire' limit 1), '')
            when exists (select 1 from demarches_famille x where x.demande_id = d.id and x.visible_famille and x.etat in ('a_faire','en_cours','bloque') and x.annule_le is null)
              then 'À vous de jouer'
            else 'Nous nous en occupons' end;
  return jsonb_strip_nulls(jsonb_build_object(
    'demande', jsonb_build_object('id', d.id, 'numero', d.numero, 'titre', coalesce(initcap(left(objet, 1)) || substr(objet, 2), coalesce(d.motif, d.objet)),
        'pole_nom', (select nom from poles where id = d.pole_id), 'statut', d.statut,
        'etat_mot', case when d.statut in ('resolue','close') then _bo_etat_mot(d)
                         when d.referent_id is not null then coalesce(_bo_prenom(d.referent_id), 'Quelqu''un') || ' vous accompagne'
                         else 'Reçue. Quelqu''un de la maison vous répond d''ici le ' || _bo_jour_mots(
                              case when coalesce(d.urgente, false) or _est_deuil(d) then d.created_at + make_interval(hours => _bo_objectif_h(d))
                                   else _ajouter_heures_ouvrees(d.created_at, _bo_objectif_h(d)) end) || '.' end,
        'c_est_a', c, 'accompagnant', _bo_prenom(d.referent_id),
        'prochain_point', case when proch.id is not null then jsonb_build_object('le', proch.echeance, 'mots', _bo_jour_mots(proch.echeance), 'creneau', proch.creneau) end),
    'besoins', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', b.id, 'libelle', coalesce(b.libelle_famille, b.libelle), 'sous_titre', b.sous_titre,
          'a_savoir', b.a_savoir, 'a_la_maison', b.a_la_maison, 'etat', b.etat,
          'progression', (select jsonb_build_object('faites', count(*) filter (where etat = 'fait'), 'total', count(*))
                            from demarches_famille x where x.besoin_id = b.id and x.annule_le is null and x.visible_famille),
          'demarches', (select coalesce(jsonb_agg(_bo_demarche_json(x, true) || jsonb_strip_nulls(jsonb_build_object('annonce',
                            (select jsonb_build_object('id', n.id, 'etat', n.etat) from annonces_bonne_nouvelle n where n.demande_id = d.id and n.nature = x.bonne_nouvelle)))
                          order by x.ordre), '[]')
                          from demarches_famille x where x.besoin_id = b.id and x.annule_le is null and x.visible_famille))) order by b.ordre), '[]')
        from demande_besoins b where b.demande_id = d.id),
    'accompagnement', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', a.id, 'type', a.type, 'libelle', a.libelle_famille, 'etat', a.etat,
          'quand', case when a.etat = 'fait' then a.fait_le else a.echeance end,
          'mots', case when a.etat = 'fait' then 'le ' || _bo_jour_mots(a.fait_le) else 'd''ici le ' || _bo_jour_mots(a.echeance) end,
          'objet', (select jsonb_strip_nulls(jsonb_build_object('type', o.type, 'ref', o.ref, 'titre', o.titre, 'detail', o.detail))
                      from demande_message_objets o where o.accompagnement_id = a.id and o.message_id is not null order by o.cree_le desc limit 1)))
          order by (a.etat = 'fait'), a.echeance), '[]')
        from accompagnement a where a.demande_id = d.id and a.visible_famille and a.libelle_famille is not null and a.etat in ('a_faire','fait')),
    'annonces', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', n.id, 'nature', n.nature, 'etat', n.etat, 'niveau', n.niveau, 'texte', n.texte,
          'titre', n.titre, 'date_evenement', n.date_evenement, 'heure', n.heure, 'lieu_large', n.lieu_large, 'publiee_le', n.publiee_le))), '[]')
        from annonces_bonne_nouvelle n where n.demande_id = d.id),
    'bilan', (select jsonb_strip_nulls(jsonb_build_object('resultat', b.resultat, 'phrase', b.phrase, 'avis', b.avis, 'avis_le', b.avis_le,
          'avis_a_donner', b.avis is null and b.avis_demande_le is not null, 'deuil', b.deuil)) from bilans_demande b where b.demande_id = d.id),
    'temoignage', (select jsonb_build_object('id', t.id, 'statut', t.statut, 'forme', t.forme, 'texte', t.texte_famille)
                     from temoignages t where t.demande_id = d.id and t.statut <> 'retire' order by t.cree_le desc limit 1),
    'chronologie', chronologie_demande(p_demande, 8)));
end $function$;

-- 7l. generer_besoins : les choix multiples relus même écrits en texte ; le guide de famille suit sa tâche
CREATE OR REPLACE FUNCTION public.generer_besoins(p_demande uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (demandes_defauts) reponses lues en listes (_dk_reponses_en_listes) ; accompagnement.guide_cle copié du modèle
declare d demandes; v_guide text; opts text[]; r record; b uuid; n int := 0; o text; i int := 0;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or _est_deuil(d) then return 0; end if;     -- le deuil garde son dossier et sa page
  if auth.uid() is not null and auth.uid() is distinct from d.auteur_id and not _bo_equipe(p_demande) then
    raise exception 'Demande introuvable.';
  end if;
  d.reponses := _dk_reponses_en_listes(d.reponses, d.service_id, d.motif);
  select g.cle into v_guide from guides g where g.service_id = d.service_id and g.motif = d.motif limit 1;
  select coalesce(array_agg(distinct v) filter (where v is not null and v <> ''), '{}') into opts from (
    select jsonb_array_elements_text(value) v from jsonb_each(coalesce(d.reponses, '{}')) where jsonb_typeof(value) = 'array'
    union all
    select value #>> '{}' from jsonb_each(coalesce(d.reponses, '{}')) where jsonb_typeof(value) = 'string') z;

  for r in select * from besoins_modeles m
            where v_guide is not null and m.guide_cle = v_guide and m.actif and m.statut <> 'archive'
              and (m.options = '{}' or m.options && opts) order by m.ordre loop
    b := null;
    insert into demande_besoins (demande_id, cle, modele_cle, option_guide, libelle, libelle_famille, sous_titre, regle_quand, a_savoir, a_la_maison, pole_id, ordre)
    values (d.id, r.cle, r.cle, (select string_agg(x, ', ') from unnest(r.options) x where x = any(opts)),
            r.libelle, r.libelle_famille, r.sous_titre, r.regle_quand, r.a_savoir, r.a_la_maison, d.pole_id, r.ordre)
    on conflict (demande_id, cle) do nothing returning id into b;
    if b is not null then
      insert into demarches_famille (demande_id, besoin_id, modele_cle, ordre, libelle, libelle_famille, comment_faire, a_dire, ne_rien_noter,
                                     question, options, etat, bonne_nouvelle, fiche_cle, guichet)
      select d.id, b, dm.cle, dm.ordre, dm.libelle, dm.libelle_famille, dm.comment_faire, dm.a_dire, dm.ne_rien_noter,
             dm.question, dm.options, dm.etat_initial, dm.bonne_nouvelle, dm.fiche_cle, dm.guichet
        from demarches_modeles dm where dm.besoin_cle = r.cle order by dm.ordre;
      insert into accompagnement (demande_id, besoin_id, modele_cle, type, libelle, detail, libelle_famille, visible_famille, etat, condition,
                                  question, pole_relais, fiche_cle, guide_cle, proposee)
      select d.id, b, am.cle, am.type, am.libelle, am.detail, am.libelle_famille, am.libelle_famille is not null,
             case when am.condition is not null then 'si_besoin' else 'propose' end, am.condition, am.question, am.pole_relais, am.fiche_cle, am.guide_cle, true
        from accompagnement_modeles am where am.besoin_cle = r.cle order by am.ordre;
      perform _bo_noter(d.id, 'besoin', 'besoin:' || r.cle, 'Besoin : ' || r.libelle, true, b, 'systeme');
      n := n + 1;
    end if;
  end loop;

  if not exists (select 1 from demande_besoins where demande_id = d.id) then
    -- Guide sans modèle : un besoin par option cochée à « De quoi avez-vous besoin ? », sinon un besoin pour la demande
    if jsonb_typeof(d.reponses->'besoin') = 'array' then
      for o in select jsonb_array_elements_text(d.reponses->'besoin') loop
        exit when i >= 8;
        continue when char_length(btrim(o)) < 3;
        i := i + 1;
        insert into demande_besoins (demande_id, cle, option_guide, libelle, regle_quand, pole_id, ordre)
        values (d.id, 'opt:' || md5(o), left(o, 200), left(btrim(o), 120),
                'Réglé quand la famille a une réponse pour ce besoin : réglé, orienté ailleurs ou plus besoin.', d.pole_id, i)
        on conflict (demande_id, cle) do nothing;
        n := n + 1;
      end loop;
    end if;
    if n = 0 then
      insert into demande_besoins (demande_id, cle, libelle, regle_quand, pole_id, ordre)
      values (d.id, 'demande', coalesce(left(case when char_length(btrim(coalesce(d.motif, ''))) >= 3 then btrim(d.motif)
                                                   when char_length(btrim(coalesce(d.objet, ''))) >= 3 then btrim(d.objet) end, 120), 'Votre demande'),
              'Réglé quand la famille a une réponse à sa demande : réglée, orientée ailleurs ou plus besoin.', d.pole_id, 1)
      on conflict (demande_id, cle) do nothing;
      n := 1;
    end if;
  end if;
  return n;
end $function$;

-- 7m. relancer_dossiers : plus de fausse relance de l'ancien parcours quand le plan a une prochaine tâche datée
CREATE OR REPLACE FUNCTION public.relancer_dossiers()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n_init int := 0; n_eq int := 0; n_fam int := 0; n_int int := 0; n_rev int := 0; n_vide int := 0; dest uuid[]; v_delai interval;
        v_depart timestamptz; v_pole text; v_cycle text; v_titre text; v_h int; v_jour text := to_char(now() at time zone 'Europe/Paris', 'YYYYMMDD');
begin
  begin
    select nullif(btrim(valeur), '')::timestamptz into v_depart from reglages where cle = 'relances_depart';
  exception when others then v_depart := null;
  end;
  if v_depart is null then return jsonb_build_object('actif', false); end if;
  begin perform _expirer_a_trier(); exception when others then raise log '_expirer_a_trier : %', sqlerrm; end;

  -- 1. toute demande ouverte a une échéance
  for r in select x.id from demandes x where x.statut not in ('resolue','close')
             and not exists (select 1 from demande_parcours dp where dp.demande_id = x.id) loop
    perform _initialiser_parcours(r.id); n_init := n_init + 1;
  end loop;

  -- 2. pôle sans personne pour répondre : UNE alerte par jour et par pôle, au bureau qui peut nommer ou réorienter
  for r in select x.pole_id, count(*) as n, min(x.created_at) as plus_ancien,
                  (array_agg(x.numero order by x.created_at))[1] as numero, bool_or(coalesce(x.urgente, false)) as urgente
             from demandes x where x.statut not in ('resolue','close') and x.referent_id is null and not _pole_a_une_equipe(x.pole_id)
            group by x.pole_id loop
    perform notifier(_alerte_bureau(), 'dossier.pole_vide',
      'Pôle ' || coalesce((select nom from poles where id = r.pole_id), r.pole_id) || ' : personne pour répondre à '
        || case when r.n > 1 then r.n || ' demandes' else coalesce(r.numero, '1 demande') end
        || ' (' || greatest(0, extract(day from now() - r.plus_ancien)::int) || ' j)' || case when r.urgente then ' · URGENT' else '' end,
      'Nommez une personne dans Équipe, ou réorientez la demande vers un pôle qui peut répondre.', '/admin#equipe',
      'pole-vide:' || r.pole_id || ':' || v_jour, (case when r.urgente then 2 else 1 end)::smallint, false);
    n_vide := n_vide + 1;
  end loop;

  -- 3. dossiers en retard (échéance effective : jamais avant « départ + délai de l'étape ») ; pôles vides exclus (alerte ci-dessus)
  for r in select dp.*, x.pole_id, x.referent_id, x.sante, x.urgente, x.objet, x.numero, x.motif, x.created_at as recue_le
             from demande_parcours dp join demandes x on x.id = dp.demande_id
            where x.statut not in ('resolue','close') and dp.echeance_le is not null
              and greatest(dp.echeance_le, v_depart + _delai_etape(dp.parcours_cle, dp.etape_ordre, x.urgente)) < now()
              and (x.referent_id is not null or _pole_a_une_equipe(x.pole_id))
              -- (demandes_defauts) une demande dont le plan d'accompagnement a une prochaine tâche datée à venir suit ce plan
              -- (prochaine_chose, Ma journée) : l'ancien parcours ne la relance plus « en retard » (fausse relance du 31/12 pour un appel le 12/01)
              and not exists (select 1 from accompagnement a where a.demande_id = x.id and a.etat = 'a_faire' and a.echeance >= now()) loop
    v_delai := _delai_etape(r.parcours_cle, r.etape_ordre, r.urgente);
    v_pole  := case when coalesce(r.sante, false) then 'solidarite' else r.pole_id end;
    v_cycle := r.demande_id || ':' || r.etape_ordre || ':' || floor(extract(epoch from r.echeance_le))::bigint;
    v_h := greatest(1, floor(extract(epoch from now() - coalesce(r.maj_le, r.recue_le)) / 3600)::int);
    v_titre := coalesce(r.numero || ' · ', '') || case when r.sante then 'demande confidentielle' else coalesce(r.motif, left(r.objet, 60)) end
               || ' : en attente depuis ' || case when v_h < 48 then v_h || ' h' else (v_h / 24) || ' j' end
               || case when r.urgente then ' · URGENT' else '' end;
    if r.attendu_de = 'equipe' then
      if r.relances = 0 then
        dest := case when r.referent_id is not null then array[r.referent_id] else destinataires_pole(v_pole, coalesce(r.sante, false)) end;
        perform notifier(dest, 'dossier.en_retard', v_titre, null,
                         '/admin#pole/' || r.pole_id || '/' || r.demande_id, 'relance:' || v_cycle || ':1', (case when r.urgente then 2 else 1 end)::smallint, coalesce(r.sante, false));
      elsif r.relances between 1 and 3
            and r.derniere_relance_le < now() - (case when r.relances = 1 then interval '24 hours' else interval '48 hours' end) then
        dest := _direction_pole(v_pole);
        if cardinality(dest) = 0 then dest := destinataires_pole(v_pole, coalesce(r.sante, false)); end if;
        perform notifier(dest, 'dossier.remontee', 'Retard dans votre pôle · ' || v_titre,
                         case when r.sante then null else 'Rien n’a bougé depuis l’échéance. Reprenez ou réattribuez le dossier.' end,
                         '/admin#pole/' || r.pole_id || '/' || r.demande_id,
                         'relance:' || v_cycle || ':' || (r.relances + 1), 2::smallint, coalesce(r.sante, false));
      else continue;
      end if;
      update demande_parcours set relances = relances + 1, derniere_relance_le = now(),
             remontee_le = case when relances >= 1 then coalesce(remontee_le, now()) else remontee_le end
       where demande_id = r.demande_id;
      n_eq := n_eq + 1;
    elsif r.attendu_de = 'famille' and r.relances < 3 then
      if r.relances = 0 or r.derniere_relance_le < now() - v_delai then
        if r.relances <= 1 then
          perform notifier(_famille_demande(r.demande_id), 'demande.rappel', 'La maison attend votre réponse',
                           case when r.sante then null else 'Regardez « Ce que vous devez faire » dans votre demande' || coalesce(' ' || r.numero, '') || '.' end,
                           _url_famille_demande(r.demande_id), 'rappel:' || v_cycle || ':' || (r.relances + 1), 1::smallint, coalesce(r.sante, false));
        end if;
        if r.relances >= 1 then
          dest := case when r.referent_id is not null then array[r.referent_id] else destinataires_pole(v_pole, coalesce(r.sante, false)) end;
          perform notifier(dest, 'dossier.sans_nouvelles',
                           coalesce(r.numero || ' · ', '') || case when r.relances = 1 then 'La famille n’a pas répondu : appelez-la' else 'Sans nouvelles : appeler ou clore (réponse type prête)' end,
                           null, '/admin#pole/' || r.pole_id || '/' || r.demande_id, 'sans-nouvelles:' || v_cycle || ':' || r.relances, 1::smallint, coalesce(r.sante, false));
        end if;
        update demande_parcours set relances = relances + 1, derniere_relance_le = now() where demande_id = r.demande_id;
        n_fam := n_fam + 1;
      end if;
    end if;
  end loop;

  -- 4. tâches internes en retard ; au plus 3 rappels à la direction
  for r in select t.*, x.pole_id, x.sante, x.numero from taches_internes t join demandes x on x.id = t.demande_id
            where t.statut = 'a_faire' and x.statut not in ('resolue','close') and t.relances <= 3
              and greatest(t.echeance, v_depart + interval '24 hours') < now() loop
    v_pole  := case when coalesce(r.sante, false) then 'solidarite' else r.pole_id end;
    v_cycle := r.id || ':' || floor(extract(epoch from r.echeance))::bigint || ':' || left(r.responsable_id::text, 8);
    v_titre := coalesce(r.numero || ' · ', '') || case when r.sante then 'Une tâche confidentielle est en retard' else 'Tâche en retard : ' || left(r.libelle, 80) end;
    if r.relances = 0 then
      perform notifier(array[r.responsable_id], 'tache.en_retard', v_titre, null,
                       '/admin#pole/' || r.pole_id || '/' || r.demande_id || '#tache-' || r.id, 'tache-retard:' || v_cycle || ':1', 1::smallint, coalesce(r.sante, false));
    elsif r.relances between 1 and 3
          and r.derniere_relance_le < now() - (case when r.relances = 1 then interval '24 hours' else interval '48 hours' end) then
      dest := _direction_pole(v_pole);
      if cardinality(dest) = 0 then dest := destinataires_pole(v_pole, coalesce(r.sante, false)); end if;
      perform notifier(dest, 'tache.remontee', 'Retard dans votre pôle · ' || v_titre,
                       case when r.sante then null else 'Responsable : ' || nom_affiche(r.responsable_id) end,
                       '/admin#pole/' || r.pole_id || '/' || r.demande_id || '#tache-' || r.id, 'tache-retard:' || v_cycle || ':' || (r.relances + 1), 2::smallint, coalesce(r.sante, false));
    else continue;
    end if;
    update taches_internes set relances = relances + 1, derniere_relance_le = now(),
           remontee_le = case when relances >= 1 then coalesce(remontee_le, now()) else remontee_le end where id = r.id;
    n_int := n_int + 1;
  end loop;

  -- 5. contenus à revoir : un rappel par semaine et par pôle
  for r in select pole_id, count(*) n from (
             select pole_id from fiches_demarches where statut <> 'archive' and (prochaine_revue <= current_date or statut in ('a_valider','a_reverifier'))
             union all select pole_id from services_exterieurs where statut <> 'archive' and (prochaine_revue <= current_date or statut in ('a_valider','a_reverifier'))
             union all select coalesce(pole_id, 'communication') from modeles_reponse where statut <> 'archive' and (prochaine_revue <= current_date or statut = 'a_reverifier')
           ) z group by pole_id loop
    dest := _direction_pole(r.pole_id);
    if cardinality(dest) > 0 then
      perform notifier(dest, 'contenus.a_revoir', r.n || ' contenu(s) à revoir dans votre pôle', 'Fiches démarches, services ou réponses types : écran « À revoir ».',
                       '/admin#a-revoir', 'revue:' || r.pole_id || ':' || to_char(now(), 'IYYY-IW'), 0::smallint, false);
      n_rev := n_rev + 1;
    end if;
  end loop;
  return jsonb_build_object('actif', true, 'depart', v_depart, 'initialises', n_init, 'poles_vides', n_vide, 'relances_equipe', n_eq,
                            'rappels_famille', n_fam, 'taches_internes', n_int, 'poles_a_revoir', n_rev);
end $function$;

-- ---------------------------------------------------------------- 8. Données de référence
-- 8a. Règles de la prochaine chose : le prénom, jamais « elle » ; la nouvelle règle « message programmé »
do $$
declare r record;
begin
  for r in select * from (values
      ('prefere_appel',    'raison', 'Elle a demandé qu''on l''appelle plutôt.',                      '{prenom} a demandé qu''on l''appelle plutôt.'),
      ('famille_bloquee',  'raison', 'Elle bloque depuis {quand}. Expliquer, orienter ou mobiliser.', '{prenom} bloque depuis {quand}. Expliquer, orienter ou mobiliser.'),
      ('famille_a_avance', 'titre',  'La féliciter : {libelle}',                                     'Féliciter {prenom} : {libelle}'),
      ('famille_a_avance', 'raison', 'Elle a coché {quand}, dans son espace.',                        '{prenom} a coché {quand}, dans son espace.'),
      ('famille_a_avance', 'bouton', 'La féliciter',                                                 'Féliciter {prenom}')) v(code, champ, avant, apres) loop
    insert into _defauts_sauvegarde (genre, ref, avant) values ('regle', r.code || ':' || r.champ, to_jsonb(r.avant)) on conflict do nothing;
    execute format('update regles_prochaine_chose set %I = $1 where code = $2 and %I = $3', r.champ, r.champ) using r.apres, r.code, r.avant;
  end loop;
end $$;
insert into public.regles_prochaine_chose (code, ordre, quand, titre, raison, bouton, type, c_est_a, actif)
values ('message_programme', 35, 'Un message relu la nuit attend 8 h (reponses_differees), et la famille n''a pas écrit depuis.',
        'Rien à faire : votre message part à 8 h{avec}', 'Vous pouvez encore le relire, le modifier ou ne pas l''envoyer.', 'Voir le message', 'lire', 'famille', true)
on conflict (code) do nothing;

-- 8b. Modèles d'accompagnement : « la famille », jamais « elle » ; le guide mariage devient l'objet de sa tâche
do $$
declare r record;
begin
  for r in select * from (values
      ('mariage:demande:a2',  'libelle',  'Faire le point avec elle',                                       'Faire le point avec la famille'),
      ('mariage:demande:a1',  'detail',   'Elle coche ses étapes dans son espace.',                         'La famille coche ses étapes dans son espace.'),
      ('mariage:salle:a2',    'question', 'A-t-elle trouvé ? Les salles ont-elles répondu ?',                'Avez-vous trouvé ? Les salles ont-elles répondu ?'),
      ('mariage:salle:a1',    'libelle',  'Lui envoyer les pistes pour trouver une salle près de chez elle', 'Lui envoyer les pistes pour trouver une salle près de chez la famille'),
      ('mariage:prevenir:a3', 'detail',   'Seulement si elle coche la case et valide le texte.',            'Seulement si la famille coche la case et valide le texte.'),
      -- la tâche n'a qu'UN objet (fd-transcription-sn) : elle ne promet plus « les fiches » (la fiche mairie est dans ses étapes)
      ('mariage:mairie:a1',   'libelle',  'Lui envoyer les fiches « Se marier à la mairie » et « Transcrire au consulat »', 'Lui envoyer la fiche « Transcrire au consulat » (celle de la mairie est dans ses étapes)'),
      ('mariage:mairie:a1',   'libelle_famille', 'les fiches mairie et consulat',                            'la fiche pour faire transcrire le mariage au consulat')) v(cle, champ, avant, apres) loop
    insert into _defauts_sauvegarde (genre, ref, avant) values ('acc_modele', r.cle || ':' || r.champ, to_jsonb(r.avant)) on conflict do nothing;
    execute format('update accompagnement_modeles set %I = $1 where cle = $2 and %I = $3', r.champ, r.champ) using r.apres, r.cle, r.avant;
    -- les tâches déjà copiées de ce modèle (le prénom quand on le connaît)
    execute format('update accompagnement a set %I = replace($1, ''la famille'', coalesce(_bo_prenom(d.auteur_id), ''la famille''))
                      from demandes d where d.id = a.demande_id and a.modele_cle = $2 and a.%I = $3', r.champ, r.champ)
      using r.apres, r.cle, r.avant;
  end loop;
end $$;
update public.accompagnement_modeles set guide_cle = 'mariage-demande' where cle = 'mariage:demande:a1' and guide_cle is null;
update public.accompagnement set guide_cle = 'mariage-demande' where modele_cle = 'mariage:demande:a1' and guide_cle is null;

-- ---------------------------------------------------------------- 9. Corrections de données (production : contrôlées en lecture seule le 29/12)
-- 9a. Besoins écrits en texte → listes (sans perte), puis besoins regénérés
create temp table _dd_listes on commit drop as
  select d.id, d.numero, d.reponses as avant, _dk_reponses_en_listes(d.reponses, d.service_id, d.motif) as apres
    from demandes d where jsonb_typeof(d.reponses) = 'object';
delete from _dd_listes where avant = apres;
do $$
declare n int := (select count(*) from _dd_listes); k record;
begin
  if n > 50 then raise exception 'demandes_defauts : % demandes à remettre en liste (10 attendues en production, dont 6 avec des besoins). Relire avant d''appliquer.', n; end if;
  -- garde sans perte : la liste, rejointe, redonne exactement le texte d'origine
  for k in select l.numero, e.key from _dd_listes l, jsonb_each(l.avant) e
            where jsonb_typeof(e.value) = 'string' and jsonb_typeof(l.apres -> e.key) = 'array'
              and (select string_agg(x, ', ') from jsonb_array_elements_text(l.apres -> e.key) x) is distinct from btrim(e.value #>> '{}') loop
    raise exception 'demandes_defauts : la réponse « % » de % ne se découpe pas sans perte. Relire.', k.key, k.numero;
  end loop;
  raise notice 'demandes_defauts : % demande(s) remise(s) en liste.', n;
end $$;
insert into _defauts_sauvegarde (genre, ref, avant) select 'reponses', id::text, avant from _dd_listes on conflict do nothing;
update demandes d set reponses = l.apres from _dd_listes l where l.id = d.id;

-- un besoin « demande » de repli encore intact (personne ne suit, rien dedans) est remplacé par les besoins cochés
create temp table _dd_repli on commit drop as
  select b.* from demande_besoins b join demandes d on d.id = b.demande_id join _dd_listes l on l.id = d.id
   where b.cle = 'demande' and b.etat = 'a_traiter' and d.referent_id is null and d.statut = 'nouvelle' and not _est_deuil(d)
     and (select count(*) from demande_besoins x where x.demande_id = d.id) = 1
     and not exists (select 1 from demarches_famille x where x.besoin_id = b.id)
     and not exists (select 1 from accompagnement x where x.besoin_id = b.id)
     and jsonb_typeof(l.apres -> 'besoin') = 'array' and jsonb_array_length(l.apres -> 'besoin') > 0;
insert into _defauts_sauvegarde (genre, ref, avant) select 'besoin_repli', r.id::text, to_jsonb(r) from _dd_repli r on conflict do nothing;
delete from demande_besoins b using _dd_repli r where b.id = r.id;
do $$
declare r record; n int; t int := 0;
begin
  for r in select l.id, l.numero from _dd_listes l join demandes d on d.id = l.id where d.statut not in ('resolue','close') loop
    n := generer_besoins(r.id);
    t := t + coalesce(n, 0);
    raise notice 'demandes_defauts : % : % besoin(s) ajouté(s).', r.numero, coalesce(n, 0);
  end loop;
end $$;
-- les besoins ajoutés par ce lot (pour le retour arrière : retirés s'ils sont encore intacts)
insert into _defauts_sauvegarde (genre, ref, avant)
  select 'besoin_ajoute', b.id::text, jsonb_build_object('demande_id', b.demande_id, 'cle', b.cle)
    from demande_besoins b join _dd_listes l on l.id = b.demande_id
   where b.cree_le = now()
on conflict do nothing;

-- 9b. DOS-2026-0001 : la date du mariage est le 9 novembre 2027 (la famille a écrit « 09/11/27 »)
insert into _defauts_sauvegarde (genre, ref, avant)
  select 'date', d.id::text, d.reponses -> 'date' from demandes d where d.numero = 'DOS-2026-0001' and d.reponses ->> 'date' = '09/11/27'
on conflict do nothing;
update demandes set reponses = jsonb_set(reponses, '{date}', '"9 novembre 2027"')
 where numero = 'DOS-2026-0001' and reponses ->> 'date' = '09/11/27';

-- 9c. La promesse du 29/12 : le guide est joint au message parti à 8 h (tâche faite par l'envoi de 8 h, message encore là, aucun objet)
with cible as (
  select distinct on (a.id) a.id acc, a.demande_id, r.message_id, r.id differee
    from accompagnement a
    join reponses_differees r on a.id = any(r.faire) and r.demande_id = a.demande_id and r.envoye_le is not null
    join demande_messages m on m.id = r.message_id
   where a.guide_cle is not null and a.type = 'expliquer' and a.etat = 'fait'
     and not exists (select 1 from demande_message_objets o where o.accompagnement_id = a.id)
   order by a.id, r.envoye_le, r.cree_le),
ins as (
  insert into demande_message_objets (demande_id, message_id, accompagnement_id, type, ref, titre, version)
  select c.demande_id, c.message_id, c.acc, 'guide', g.cle, 'Le guide « ' || g.titre || ' »', g.version
    from cible c join accompagnement a on a.id = c.acc join guides_famille g on g.cle = a.guide_cle
  returning id)
insert into _defauts_sauvegarde (genre, ref, avant) select 'objet_rattrape', id::text, null from ins on conflict do nothing;

-- 9d. « N fait le point avec vous » (prénom coupé) → le prénom complet
insert into _defauts_sauvegarde (genre, ref, avant)
  select 'acc_libelle', a.id::text, to_jsonb(a.libelle_famille) from accompagnement a
   where a.libelle_famille ~ '^\S{1,2} fait le point avec vous$' and a.responsable_id is not null
     and _bo_prenom(a.responsable_id) is distinct from split_part(a.libelle_famille, ' ', 1)
on conflict do nothing;
update accompagnement a set libelle_famille = _bo_prenom(a.responsable_id) || ' fait le point avec vous'
 where a.libelle_famille ~ '^\S{1,2} fait le point avec vous$' and a.responsable_id is not null
   and _bo_prenom(a.responsable_id) is not null and _bo_prenom(a.responsable_id) is distinct from split_part(a.libelle_famille, ' ', 1);

-- ---------------------------------------------------------------- 10. Contrôle final
do $$
begin
  if _dk_date_saisie('09/11/27') <> date '2027-11-09' or _dk_date_saisie('9 novembre 2027') <> date '2027-11-09'
     or _dk_date_saisie('2027-11-09') <> date '2027-11-09' or _dk_date_saisie('Ce mois-ci') is not null then
    raise exception 'demandes_defauts : _dk_date_saisie ne lit pas jour/mois/année.';
  end if;
  if _dk_liste_options('"Capital décès, réversion, Aide financière"', array['Capital décès, réversion','Aide financière'])
     <> '["Capital décès, réversion","Aide financière"]'::jsonb then
    raise exception 'demandes_defauts : _dk_liste_options découpe mal.';
  end if;
end $$;

commit;
