-- =====================================================================================================
--  DIÉMÉ KUNDA — V8 URGENCES DE SÉCURITÉ ET DE CONFIDENTIALITÉ (27/12/2026)            NON APPLIQUÉ
--  Plan : /home/claude/acteurs/V8-PLAN.md § A.
--  Indépendant des lots de construction. Une seule transaction : tout passe ou rien ne change.
--  Rejouable : appliqué deux fois de suite sans erreur sur une copie locale de la production
--  (421 fonctions, droits des fonctions, des tables, des colonnes et 139 politiques identiques à la
--  production le 27/12, migration norm_nom_execute_retabli comprise). Tests : /root/v8plan/tests_urgences.sh,
--  puis après corrections /root/v8corU/scen.sh (107/107, base /var/tmp/v8corU port 5651).
--  Ne touche à aucune donnée de membre, sauf U3 (journal : valeurs personnelles mises à part dans
--  journal_masque, rien n'est perdu).
--
--   U1  Le gouvernement ne peut plus supprimer les conversations privées (ni messages, ni salons)
--   U2  Le journal ne dit plus qui ouvre une conversation privée, ni quand
--   U3  Journal : plus aucun téléphone, date de naissance, nom, nom du payeur, langue… en clair (original mis
--       à part ; état d'avant sauvegardé dans sauvegarde_v8.journal_avant_u3)
--   U4  Villages : la colonne « terroir » (mentions ethniques) n'est plus lisible par les comptes
--   U5  IBAN / BIC de la maison : plus lisibles sans compte
--   U6  Seau « medias » : plus de liste publique de tous les fichiers
--   U7  Fonctions internes (_prete_avenir, _rembourse_avenir…) retirées aux visiteurs et aux membres ;
--       chemin de recherche fixé
--   U8  Messages aux familles : refus d'une demande de RIB, n° de sécurité sociale, titre de séjour,
--       nationalité, religion, mot de passe ; refus de tout vrai numéro IBAN, RIB ou de sécurité sociale écrit
--   U9  Demandes : la jeune relève ne lit plus aucune demande ; un référent retiré de son pôle ne lit
--       plus le dossier (santé comprise)
--   U10 Téléphone partagé : l'abonnement aux notifications suit la personne connectée
--   U11 Liste des cartes à renouveler (avec téléphones) : trésorier, adjoint, présidence, secrétariat,
--       gouvernement ; plus tout membre du pôle Finances
--   U12 Date de naissance : un membre ne peut plus se rendre mineur ou majeur lui-même
--  Corrections du 27/12 après vérification (V8-VERIF-URGENCES.md § Corrections) : A2, A3, A4, A5, A6, A7, A8.
-- =====================================================================================================
begin;

-- -----------------------------------------------------------------------------------------------------
-- U1. Échanges privés. Un DELETE sans filtre n'applique pas la règle de lecture : avec
--     « est_gouvernement() » seul, un administrateur pouvait vider tous les salons privés (et leurs
--     messages par cascade) sans les lire. Il garde la main sur les salons de la maison.
--     Front actuel : aucun écran ne supprime un message ni un salon (vérifié) → rien ne casse.
-- -----------------------------------------------------------------------------------------------------
drop policy if exists d_messages on public.messages;
create policy d_messages on public.messages for delete
  using (auteur_id = auth.uid() or (est_gouvernement() and not _canal_prive(canal_id)));

drop policy if exists d_canaux on public.canaux;
create policy d_canaux on public.canaux for delete
  using (est_gouvernement() and type <> 'prive'::type_canal);

-- -----------------------------------------------------------------------------------------------------
-- U2. Journal : plus de ligne « X a ouvert un canal de discussion » pour un salon privé, et les lignes
--     existantes de ce type ne sont plus montrées (0 en production le 27/12).
--     Front actuel : Journal.tsx affiche simplement une ligne de moins.
-- -----------------------------------------------------------------------------------------------------
drop trigger if exists journal_canaux on public.canaux;
drop trigger if exists journal_canaux_iu on public.canaux;
drop trigger if exists journal_canaux_d on public.canaux;
create trigger journal_canaux_iu after insert or update on public.canaux
  for each row when (new.type <> 'prive'::type_canal) execute function public.journaliser();
create trigger journal_canaux_d after delete on public.canaux
  for each row when (old.type <> 'prive'::type_canal) execute function public.journaliser();

create or replace function public._journal_ligne_visible(p_objet text, p_objet_id text)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select not (p_objet = 'demandes' and exists (select 1 from demandes d where d.id::text = p_objet_id and coalesce(d.sante, false)
                                                  and d.referent_id is distinct from auth.uid() and not dirige_le_pole(d.pole_id)))
     and not (p_objet = 'canaux' and exists (select 1 from canaux k where k.id::text = p_objet_id and k.type = 'prive'));
$function$;

-- -----------------------------------------------------------------------------------------------------
-- U3. Journal : seul le NOM des champs modifiés reste (« champs_modifies »). L'original part dans
--     journal_masque (lisible par personne en direct), comme le veut la décision du 27/12.
--     journaliser() appelle déjà _journal_epure et range l'original : remplacer la fonction suffit.
--     Reprise de l'existant (42 lignes concernées en production le 27/12, relu par le vérificateur ;
--     un peu plus avec payeur_nom et la note des paiements), sauvegardées avant dans sauvegarde_v8.
--     Front actuel : Journal.tsx écrit « a mis à jour sa fiche » sans la liste des champs (la liste
--     revient avec le lot « Journal », qui lit champs_modifies). Rien ne casse.
-- -----------------------------------------------------------------------------------------------------
create or replace function public._journal_epure(p_objet text, d jsonb) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select case when d is null or jsonb_typeof(d) <> 'object' then d else
    (d - array['lien','pere','mere','conjoint','carte_jeton',
               'formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
               'paye_le','paye_note','prix_applique',
               'telephone','email','date_naissance','ville','pays','departement','prenom','nom','nom_usage','village','village2',
               'parrain','enfants','fratrie','langues','langues_codes','competences','competences_codes','metier','activite',
               'logement','disponibilites','disponibilites_codes','apport','apport_codes','annee_arrivee_parents',
               'charte_signature','contact_urgence_nom','contact_urgence_tel','remarque','motif','payeur_nom']
       -- note libre d'un paiement (peut nommer qui a payé) : mise à part aussi
       - case when p_objet = 'paiements' then array['note'] else '{}'::text[] end)
    || case when d ?| array['lien','pere','mere','conjoint'] then '{"famille_modifiee": true}'::jsonb else '{}'::jsonb end
    || case when d ? 'carte_jeton' then '{"nouveau_qr": true}'::jsonb else '{}'::jsonb end
    || coalesce((select jsonb_build_object('finances_modifiees',
                    coalesce(d->'finances_modifiees', '[]'::jsonb) || jsonb_agg(k order by k))
                   from jsonb_object_keys(d) k
                  where k in ('formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
                              'paye_le','paye_note','prix_applique')
                 having count(*) > 0), '{}'::jsonb)
    || coalesce((select jsonb_build_object('champs_modifies', coalesce(d->'champs_modifies', '[]'::jsonb) || jsonb_agg(k order by k))
                   from jsonb_object_keys(d) k
                  where k in ('telephone','email','date_naissance','ville','pays','departement','prenom','nom','nom_usage','village','village2',
                              'parrain','enfants','fratrie','langues','langues_codes','competences','competences_codes','metier','activite',
                              'logement','disponibilites','disponibilites_codes','apport','apport_codes','annee_arrivee_parents',
                              'charte_signature','contact_urgence_nom','contact_urgence_tel','remarque','payeur_nom')
                     or (k = 'note' and p_objet = 'paiements')
                 having count(*) > 0), '{}'::jsonb)
    -- le motif d'une suspension de carte ou d'une clôture de cagnotte est rédigé par le bureau : il reste lisible
    -- (celui d'une décision du Fonds d'avenir, qui peut décrire la situation d'une famille, est mis à part)
    || case when d ? 'motif' and p_objet in ('profils','cagnottes') then jsonb_build_object('motif', d->'motif') else '{}'::jsonb end
  end;
$$;
revoke all on function public._journal_epure(text, jsonb) from public, anon, authenticated;

-- Sauvegarde, avant toute modification, de l'état exact des lignes que U3 va masquer (42 en production le
-- 27/12) : table non exposée par l'API, fermée aux comptes. Créée une seule fois (un 2e passage ne l'écrase pas).
create schema if not exists sauvegarde_v8;
revoke all on schema sauvegarde_v8 from public, anon, authenticated;
create table if not exists sauvegarde_v8.journal_avant_u3 as
  select j.id, j.details, now() as sauve_le from public.journal j
   where jsonb_typeof(j.details) = 'object' and public._journal_epure(j.objet, j.details) is distinct from j.details;
revoke all on sauvegarde_v8.journal_avant_u3 from public, anon, authenticated;

insert into public.journal_masque (journal_id, details_origine)
select j.id, j.details from public.journal j
 where jsonb_typeof(j.details) = 'object' and public._journal_epure(j.objet, j.details) is distinct from j.details
on conflict (journal_id) do nothing;
update public.journal j set details = public._journal_epure(j.objet, j.details)
 where jsonb_typeof(j.details) = 'object' and public._journal_epure(j.objet, j.details) is distinct from j.details;

-- -----------------------------------------------------------------------------------------------------
-- U4. Villages : 406 villages ont un « terroir » rempli en production, dont des mentions ethniques
--     (« non diola probable »…), lisibles par n'importe quel compte via l'API. Droit de lecture par
--     colonne, sans terroir. Aucune fonction ne lit terroir ; le front lit seulement « nom ».
--     Front actuel : rien ne casse (espace/page.tsx:2054 et Membres.tsx:171 lisent « nom »).
-- -----------------------------------------------------------------------------------------------------
revoke select on public.villages from authenticated, anon;
grant select (id, nom, commune, region, pays, valide, propose_par, created_at, alias, cle, arrondissement,
              departement, a_verifier, ecarte_le, ecarte_par)
  on public.villages to authenticated;

-- -----------------------------------------------------------------------------------------------------
-- U5. Réglages : iban_dk et bic_dk réservés aux membres qui ont signé la charte, au gouvernement et à la
--     trésorerie (vides aujourd'hui ; à saisir après l'ouverture du compte Qonto). Le reste reste public
--     (tarifs, âge senior, bandeau : lus sans compte par le site).
--     Front actuel : espace/page.tsx:1106 (membre connecté) et ReglagesTarifs.tsx:82 (bureau) : inchangés.
-- -----------------------------------------------------------------------------------------------------
--     Deux règles : celle du visiteur n'appelle AUCUNE fonction (retirer plus tard un droit d'exécution au
--     visiteur ne peut donc pas casser la lecture des tarifs par le site public, lib/remise.ts:63).
drop policy if exists r_reglages on public.reglages;
create policy r_reglages on public.reglages for select using (cle not in ('iban_dk', 'bic_dk'));
drop policy if exists r_reglages_banque on public.reglages;
create policy r_reglages_banque on public.reglages for select to authenticated using (
  cle in ('iban_dk', 'bic_dk') and ((select a_signe_charte()) or (select est_gouvernement()) or (select est_tresorerie()))
);

-- -----------------------------------------------------------------------------------------------------
-- U6. Seau « medias » : reste public pour l'affichage (adresse publique), mais la LISTE de tous les
--     fichiers n'est plus ouverte. Lecture par l'API : l'auteur du dépôt et le gouvernement.
--     Front actuel : commun.tsx:193-195 dépose (upsert:false) puis utilise getPublicUrl : inchangé.
-- -----------------------------------------------------------------------------------------------------
drop policy if exists medias_lecture on storage.objects;
create policy medias_lecture on storage.objects for select to authenticated using (
  bucket_id = 'medias' and (owner = (select auth.uid()) or (select est_gouvernement()))
);

-- -----------------------------------------------------------------------------------------------------
-- U7. Droits d'exécution (repris de v8_fiabilite.sql S3 et S4, identiques).
--  a) fonctions de déclencheur : jamais appelées directement ;
--  b) carte_valide, accompagnateurs_requis : rien d'anonyme ne les appelle ;
--  c) petites fonctions internes (_prete_avenir, _rembourse_avenir : montant prêté d'un dossier du Fonds
--     d'avenir à partir de son identifiant ; _majeur_connu, _departement_demande, _personne_de…) :
--     appelées seulement par des fonctions « security definer », par aucune règle ni aucun écran.
--  Attention : Postgres donne EXECUTE à PUBLIC par défaut, d'où « from public ».
--  Front actuel : aucun appel .rpc() vers ces noms (vérifié sur main c4720b9).
-- -----------------------------------------------------------------------------------------------------
do $$
declare nom text; r record; qui text;
        declencheurs constant text[] := array['_parcours_message_famille','_tache_suit_piece','_versionner','_actions_types_verif',
          '_inscriptions_paye','_mot_statut','_ref_langues_cle','_villages_cle','_profils_vers_personne_v3','_profils_village2'];
        sans_anonyme constant text[] := array['carte_valide','accompagnateurs_requis'];
        internes constant text[] := array['_delai_etape','_departement_demande','_direction_pole','_est_commission','_lien_proche',
          '_majeur_connu','_parcours_de_demande','_personne_de','_personne_partageable','_prete_avenir','_rembourse_avenir',
          '_responsable_valable','_tarif_eur'];
begin
  foreach nom in array declencheurs || sans_anonyme || internes loop
    if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = nom) then
      raise exception 'U7 : fonction % introuvable (base différente de celle vérifiée le 27/12)', nom;
    end if;
    qui := case when nom = any (sans_anonyme) then 'public, anon' else 'public, anon, authenticated' end;
    for r in select oid::regprocedure as f from pg_proc where pronamespace = 'public'::regnamespace and proname = nom loop
      execute format('revoke execute on function %s from %s', r.f, qui);
    end loop;
  end loop;
end $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
              and p.proname in ('_pole_du_chemin','_norm_nom','_annee_de','_ressemble','fin_carte','_libelle_carte',
                                '_message_carte_active','mois_jusqu_a_decembre','_mot_statut','_cibles','_convient','_demande_du_chemin')
              and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
  loop
    execute format('alter function %s set search_path = public, extensions, pg_temp', r.f);
  end loop;
end $$;
-- _norm_nom reste exécutable par les membres (index de recherche des noms ; correctif du 27/12)
grant execute on function public._norm_nom(text) to authenticated, anon;

-- -----------------------------------------------------------------------------------------------------
-- U8. Messages d'une demande. Deux règles, à l'enregistrement :
--   1) un message de l'ÉQUIPE à la famille (non interne) ne peut pas demander un RIB / IBAN, des
--      coordonnées bancaires, un numéro de sécurité sociale, un titre ou une carte de séjour, la
--      nationalité de la personne (« votre nationalité », « quelle nationalité »), la religion, son mot de
--      passe (« envoyez-nous votre mot de passe ») ou un code ;
--      restent permis : « Mot de passe oublié », « réinitialisez votre mot de passe », « votre demande de
--      nationalité française » (Juridique), « préfecture », « médecin » ;
--   2) PERSONNE (famille ou équipe, note interne comprise) n'écrit un vrai numéro :
--      - IBAN : pays + clé, longueur exacte du pays, au moins 12 chiffres, clé mod 97 juste (espaces, points
--        et tirets ignorés) ; « vol AF71 », « DOS-2026-00012 », « DK-2026-0030 » ne sont pas des IBAN ;
--      - RIB français : 23 chiffres avec une clé RIB juste ;
--      - n° de sécurité sociale (NIR) : forme stricte (sexe 1/2, année, mois 01-12/20/30-42, département,
--        commune, ordre), 13 chiffres, ou 15 avec une clé juste (« Marseille 13001 06 12 34 56 78 » passe).
--   Volontairement plus étroit que _piece_interdite (qui refuse aussi « médecin », « hospitalisé »,
--   « préfecture » : mots qu'un message de Solidarité ou du Juridique doit pouvoir écrire).
--   Couvre les deux chemins : appliquer_actions (insère dans demande_messages) et l'envoi direct
--   (Demandes.tsx:287). Front : le texte du refus (hint dk_message_interdit) s'affiche côté équipe
--   (messageErreur) et, avec la branche v8-L0, côté famille (components/espace/Demandes.tsx).
-- -----------------------------------------------------------------------------------------------------
create or replace function public._message_interdit(t text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  with a as (
    select btrim(regexp_replace(replace(replace(lower(translate(coalesce(t, ''),
             'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
             'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), 'œ', 'oe'), '’', ''''),
           '[^a-z0-9'']+', ' ', 'g')) as s
  ), b as (select s as mots, replace(replace(s, ' ', ''), '''', '') as colle from a)
  select mots ~ '\m(ribs?|iban|nir|religions?)\M'
      or mots ~ '\m(votre|vos|ta|tes|ton|sa|ses|leur|leurs) nationalites?\M'
      or mots ~ '\mquelles? (est |sont )?(votre |ta |vos |tes )?nationalites?\M'
      or colle ~ ('(identitebancaire|coordonneesbancaires|relevebancaire|relevesbancaires|numerodecompte'
              || '|securitesociale|numerodesecu|numdesecu|cartevitale'
              || '|titredesejour|titresdesejour|cartedesejour|cartesdesejour|cartederesident|statutadministratif|situationadministrative'
              || '|codepin|codesecret|codeconfidentiel|codedacces)')
      -- demander le mot de passe (et non en parler : « Mot de passe oublié » reste permis)
      or colle ~ '(envoy|donn|communiqu|transmet|indiqu|ecriv|precis|dites|confirm|rappel)[a-z]{0,6}(nous|moi)?(votre|vos|ton|tes)mots?depasse'
      or colle ~ 'quel(le)?s?(est|sont)(votre|vos|ton|tes)mots?depasse'
  from b;
$$;

create or replace function public._numero_sensible(t text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  with g as (select regexp_replace(upper(coalesce(t, '')), '[ .\-]', '', 'g') as s),
  -- longueur de l'IBAN par pays (Europe, Afrique de l'Ouest et du Nord, pays de la diaspora)
  lg(pays, n) as (values ('FR',27),('MC',27),('SN',28),('CI',28),('ML',28),('BF',28),('BJ',28),('NE',28),('TG',28),
    ('GW',25),('MR',27),('CM',27),('GA',27),('CG',27),('TD',27),('CF',27),('GQ',27),('MA',28),('DZ',26),('TN',24),
    ('BE',16),('DE',22),('ES',24),('IT',27),('PT',25),('GB',22),('IE',22),('NL',18),('LU',20),('CH',21),('AT',20),
    ('DK',18),('SE',24),('NO',15),('FI',18),('PL',28),('GR',27),('RO',24),('CZ',24),('HU',28),('SK',24),('SI',19),
    ('HR',21),('BG',22),('EE',20),('LV',21),('LT',20),('CY',28),('MT',31),('IS',26),('LI',21),('SM',27),('AD',24)),
  cand as (   -- débuts possibles d'un IBAN : 2 lettres d'un pays connu + 2 chiffres, sur la bonne longueur
    select substr(g.s, i, lg.n) as x
      from g, generate_series(1, greatest(length(g.s) - 14, 0)) i, lg
     where substr(g.s, i, 2) = lg.pays and substr(g.s, i + 2, 2) ~ '^[0-9]{2}$'
       and substr(g.s, i, lg.n) ~ ('^[A-Z]{2}[0-9]{2}[A-Z0-9]{' || (lg.n - 4) || '}$'))
  select
    exists (select 1 from cand
             where length(regexp_replace(x, '[^0-9]', '', 'g')) >= 12
               and (select string_agg(case when c ~ '[0-9]' then c else (ascii(c) - 55)::text end, '' order by o)
                      from regexp_split_to_table(substr(x, 5) || substr(x, 1, 4), '') with ordinality as r(c, o))::numeric % 97 = 1)
    -- RIB français : banque (5) guichet (5) compte (11) clé (2), clé juste
    or exists (select 1 from g, regexp_matches(g.s, '(?:^|[^0-9])([0-9]{23})(?=[^0-9]|$)', 'g') m
                where (89 * substr(m[1], 1, 5)::numeric + 15 * substr(m[1], 6, 5)::numeric
                       + 3 * substr(m[1], 11, 11)::numeric + substr(m[1], 22, 2)::numeric) % 97 = 0)
    -- NIR : forme stricte ; 13 chiffres, ou 15 avec la clé (97 − NIR mod 97 ; Corse 2A → 19, 2B → 18)
    or exists (select 1 from g, regexp_matches(g.s,
                 '(?:^|[^0-9])([12][0-9]{2}(?:0[1-9]|1[0-2]|20|3[0-9]|4[0-2])(?:[0-9]{2}|2A|2B)[0-9]{6})([0-9]{2})?(?=[^0-9]|$)', 'g') m
                where m[2] is null
                   or 97 - (replace(replace(m[1], '2A', '19'), '2B', '18')::numeric % 97) = m[2]::numeric);
$$;
revoke all on function public._message_interdit(text) from public, anon;
revoke all on function public._numero_sensible(text) from public, anon;
grant execute on function public._message_interdit(text) to authenticated;
grant execute on function public._numero_sensible(text) to authenticated;

create or replace function public._demande_message_garde() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('dk.systeme', true), '') = '1' then return new; end if;
  if _numero_sensible(new.contenu) then
    raise exception using message = 'Ce message contient ce qui ressemble à un numéro de compte bancaire ou de sécurité sociale. La maison ne les demande jamais : retirez-le avant d''envoyer.',
                          hint = 'dk_message_interdit';
  end if;
  if not coalesce(new.interne, false) and _message_interdit(new.contenu)
     and exists (select 1 from demandes d where d.id = new.demande_id and d.auteur_id is distinct from auth.uid())
     and lit_echanges_demande(new.demande_id) then
    raise exception using message = 'Ce message parle d''un document ou d''une information que la maison ne demande jamais (RIB, coordonnées bancaires, sécurité sociale, titre de séjour, nationalité, religion, mot de passe). Reformulez sans le citer.',
                          hint = 'dk_message_interdit';
  end if;
  return new;
end $$;
revoke all on function public._demande_message_garde() from public, anon, authenticated;
drop trigger if exists demande_messages_garde on public.demande_messages;
create trigger demande_messages_garde before insert on public.demande_messages
  for each row execute function public._demande_message_garde();

-- -----------------------------------------------------------------------------------------------------
-- U9. Lecture des demandes.
--   a) La jeune relève ne lit plus aucune demande (aujourd'hui : toutes les demandes non santé de son
--      pôle, y compris celles qui concernent des mineurs). Elle ne lisait déjà ni les échanges, ni les
--      pièces (lit_echanges_demande, voit_pieces) : on aligne la fiche elle-même.
--   b) Un référent n'est référent que tant qu'il est dans l'équipe du pôle (hors relève) : retiré du
--      pôle, il ne lit plus le dossier, ni les échanges, ni les pièces (santé comprise).
--      attribuer_referent n'accepte déjà que des membres du pôle (0 cas contraire en production).
--   Front actuel : Demandes.tsx affiche « Aucune demande » à la relève ; rien d'autre ne change.
-- -----------------------------------------------------------------------------------------------------
create or replace function public.est_equipe_pole(p text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from pole_membres where profil_id = auth.uid() and pole_id = p and fonction <> 'jeune_releve');
$$;
create or replace function public._referent_en_poste(p_referent uuid, p_pole text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_referent is not null and p_referent = auth.uid()
     and exists (select 1 from pole_membres where profil_id = p_referent and pole_id = p_pole and fonction <> 'jeune_releve');
$$;
-- r_demandes s'applique à tous les rôles : le visiteur (session expirée) doit pouvoir évaluer ces deux
-- fonctions pour recevoir une liste vide et non « permission denied ». Sans auth.uid() elles répondent faux
-- (comme est_du_pole, déjà ouverte au visiteur).
revoke all on function public.est_equipe_pole(text) from public;
revoke all on function public._referent_en_poste(uuid, text) from public;
grant execute on function public.est_equipe_pole(text) to authenticated, anon;
grant execute on function public._referent_en_poste(uuid, text) to authenticated, anon;

drop policy if exists r_demandes on public.demandes;
create policy r_demandes on public.demandes for select using (
     (auteur_id = auth.uid())
  or (sante and (_referent_en_poste(referent_id, pole_id) or dirige_le_pole(pole_id)))
  or ((not coalesce(sante, false)) and (est_equipe_pole(pole_id) or _referent_en_poste(referent_id, pole_id)))
  or ((not coalesce(sante, false)) and (pour_personne_id is not null) and est_referent_de(pour_personne_id)));

create or replace function public.lit_echanges_demande(d uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists(select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid() and (
      (coalesce(x.sante, false) and (_referent_en_poste(x.referent_id, x.pole_id) or dirige_le_pole(x.pole_id)))
   or (not coalesce(x.sante, false) and (_referent_en_poste(x.referent_id, x.pole_id)
          or exists(select 1 from pole_membres m where m.profil_id = auth.uid()
                     and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve')))));
$function$;

-- r_demande_messages l'appelle aussi pour le visiteur : sans auth.uid() elle répond faux → liste vide au lieu
-- de « permission denied » (erreur qui existait déjà avant ce fichier, relevée par le vérificateur).
grant execute on function public.lit_echanges_demande(uuid) to anon;

create or replace function public.traite_demande(d uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists(select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid() and (
      (x.sante and (_referent_en_poste(x.referent_id, x.pole_id) or dirige_le_pole(x.pole_id)))
   or (not x.sante and (_referent_en_poste(x.referent_id, x.pole_id)
          or exists(select 1 from pole_membres m where m.profil_id = auth.uid()
                     and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve')))));
$function$;

create or replace function public.voit_pieces(d uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists (select 1 from demandes x where x.id = d and (
           x.auteur_id = auth.uid()
        or _referent_en_poste(x.referent_id, x.pole_id)
        or (x.pour_personne_id is not null and not coalesce(x.sante, false) and est_referent_de(x.pour_personne_id))
        or dirige_le_pole(x.pole_id)));
$function$;

-- -----------------------------------------------------------------------------------------------------
-- U10. Téléphone partagé : quand un deuxième membre active les notifications sur le même téléphone,
--      l'abonnement passe à lui (aujourd'hui il restait au premier, qui recevait les notifications du
--      second sur ce téléphone… et le second jamais). L'adresse d'abonnement est un secret propre au
--      navigateur : seul ce téléphone peut la présenter.
--      Front actuel : lib/push.ts:42, même appel, même signature.
-- -----------------------------------------------------------------------------------------------------
create or replace function public.enregistrer_abonnement_push(p_endpoint text, p_p256dh text, p_auth text, p_appareil text default null::text)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  insert into abonnements_push (endpoint, profil_id, p256dh, auth, appareil) values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_appareil, 120))
  on conflict (endpoint) do update set profil_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, appareil = excluded.appareil;
end $function$;

-- -----------------------------------------------------------------------------------------------------
-- U11. cartes_a_renouveler renvoie les téléphones : réservée à la trésorerie par FONCTION (trésorier,
--      adjoint, président, vice-président = voit_finances), au secrétariat et au gouvernement.
--      Avant : est_tresorerie(), qui inclut tout chargé de mission du pôle Finances.
--      Front actuel : Exercice.tsx:41 affiche une liste vide en cas de refus (pas d'écran d'erreur).
-- -----------------------------------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('public.cartes_a_renouveler(integer)'::regprocedure);
begin
  if d ~ 'voit_finances\(\) or est_secretariat\(\) or est_gouvernement\(\)' then return; end if;
  d := replace(d, 'if not (est_tresorerie() or est_gouvernement()) then',
                  'if not (voit_finances() or est_secretariat() or est_gouvernement()) then');
  if d !~ 'voit_finances\(\) or est_secretariat\(\) or est_gouvernement\(\)' then
    raise exception 'U11 : contrôle d''accès de cartes_a_renouveler introuvable (base différente)';
  end if;
  execute d;
end $$;

-- -----------------------------------------------------------------------------------------------------
-- U12. Protection des mineurs : un membre (ou le parent d'un compte rattaché) ne peut plus déplacer une
--      date de naissance déjà connue de l'autre côté des 18 ans (un adulte pouvait se déclarer mineur
--      puis écrire à des mineurs). Le secrétariat et le gouvernement le font avec la personne.
--      Même règle que v8_cas_limites.sql §1 (profils_proteger_cas) : ce lot-là supprimera ce
--      déclencheur en installant le sien.
--      Front actuel : /bienvenue et « Mes informations » affichent le message clair ; une première
--      saisie (date vide) n'est jamais bloquée.
-- -----------------------------------------------------------------------------------------------------
create or replace function public._profils_majorite_garde() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare a_avant boolean; a_apres boolean;
begin
  if coalesce(current_setting('dk.systeme', true), '') = '1' or auth.uid() is null then return new; end if;
  if old.date_naissance is not null and new.date_naissance is distinct from old.date_naissance
     and not est_gouvernement() and not est_secretariat() then
    a_avant := old.date_naissance > current_date - interval '18 years';
    a_apres := new.date_naissance is not null and new.date_naissance > current_date - interval '18 years';
    if a_avant <> a_apres or new.date_naissance is null then
      raise exception using message = 'Cette correction de date de naissance change la majorité : le bureau la fait avec vous (écrivez à la maison).',
                            hint = 'dk_majorite';
    end if;
  end if;
  return new;
end $$;
revoke all on function public._profils_majorite_garde() from public, anon, authenticated;
drop trigger if exists profils_majorite_garde on public.profils;
create trigger profils_majorite_garde before update of date_naissance on public.profils
  for each row execute function public._profils_majorite_garde();

commit;

-- =====================================================================================================
-- CONTRÔLES APRÈS APPLICATION (lecture seule, à lancer en production)
--   select policyname, qual from pg_policies where policyname in ('d_messages','d_canaux','r_reglages','r_reglages_banque','r_demandes','medias_lecture');
--   select count(*) from sauvegarde_v8.journal_avant_u3;                                    -- 42 environ (lignes masquées)
--   select has_function_privilege('anon','public._referent_en_poste(uuid,text)','execute'); -- true (liste vide, pas d'erreur)
--   select tgname from pg_trigger where tgrelid = 'public.canaux'::regclass and tgname like 'journal_canaux%';   -- _iu, _d
--   select count(*) from journal where details ?| array['telephone','date_naissance','langues_codes','prenom','nom','email'];  -- 0
--   select has_column_privilege('authenticated','public.villages','terroir','select');      -- false
--   select has_function_privilege('authenticated','public._prete_avenir(uuid)','execute');  -- false
--   select has_function_privilege('authenticated','public._norm_nom(text)','execute');      -- true
-- RETOUR ARRIÈRE (section par section, si un écran casse) :
--   U1 : create policy d_messages … using ((auteur_id = auth.uid()) or est_gouvernement()); d_canaux using (est_gouvernement())
--   U2 : drop trigger journal_canaux_iu, journal_canaux_d ; recréer journal_canaux (after insert or delete or update … journaliser())
--   U3 : NE JAMAIS remettre journal_masque.details_origine tel quel dans journal : cela remettrait en clair
--        aussi ce qui était masqué AVANT U3 (jeton de carte QR, liens d'alliance, valeurs financières).
--        Retour exact à l'état d'avant U3 (testé sur copie) : recréer l'ancienne _journal_epure, puis ré-épurer.
--     create or replace function public._journal_epure(p_objet text, d jsonb) returns jsonb
--     language sql immutable set search_path = public, pg_temp as $$
--       select case when d is null or jsonb_typeof(d) <> 'object' then d else
--         (d - array['lien','pere','mere','conjoint','carte_jeton',
--                    'formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
--                    'paye_le','paye_note','prix_applique'])
--         || case when d ?| array['lien','pere','mere','conjoint'] then '{"famille_modifiee": true}'::jsonb else '{}'::jsonb end
--         || case when d ? 'carte_jeton' then '{"nouveau_qr": true}'::jsonb else '{}'::jsonb end
--         || coalesce((select jsonb_build_object('finances_modifiees',
--                         coalesce(d->'finances_modifiees', '[]'::jsonb) || jsonb_agg(k order by k))
--                        from jsonb_object_keys(d) k
--                       where k in ('formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
--                                   'paye_le','paye_note','prix_applique')
--                      having count(*) > 0), '{}'::jsonb)
--       end;
--     $$;
--     revoke all on function public._journal_epure(text, jsonb) from public, anon, authenticated;
--     update journal j set details = public._journal_epure(j.objet, m.details_origine)
--       from journal_masque m where m.journal_id = j.id
--        and j.details is distinct from public._journal_epure(j.objet, m.details_origine);
--        (Référence de l'ancienne fonction : /root/v8plan/avant_u9.sql, ligne 81. Contrôle : aucune ligne de
--         journal ne contient carte_jeton ; l'état d'avant est aussi dans sauvegarde_v8.journal_avant_u3.)
--   U4 : grant select on public.villages to authenticated;
--   U5 : drop policy r_reglages_banque on reglages ; r_reglages using (true)
--   U6 : medias_lecture for select using (bucket_id = 'medias')
--   U7 : grant execute on function … to authenticated (liste ci-dessus)
--   U8 : drop trigger demande_messages_garde on demande_messages;
--   U9 : r_demandes d'avant, et définitions d'avant de lit_echanges_demande, traite_demande, voit_pieces
--        (référence : /root/v8plan/avant_u9.sql). Ancienne r_demandes :
--        ((auteur_id = auth.uid()) OR (sante AND ((referent_id = auth.uid()) OR dirige_le_pole(pole_id)))
--         OR ((NOT COALESCE(sante, false)) AND (est_du_pole(pole_id) OR (referent_id = auth.uid())))
--         OR ((NOT COALESCE(sante, false)) AND (pour_personne_id IS NOT NULL) AND est_referent_de(pour_personne_id)))
--   U10/U11/U12 : définitions d'avant dans /root/v8plan/avant_u9.sql ; drop trigger profils_majorite_garde
-- =====================================================================================================

-- R1 (vérification L0) : la politique d écriture des réglages ne concerne que les comptes connectés.
alter policy w_reglages on public.reglages to authenticated;
