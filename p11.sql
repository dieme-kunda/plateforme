-- activites_corr2.sql (30/12/2026) — petit lot complémentaire après REVERIF2-ACTIVITES-COMM.md. Les lots figés (activites.sql,
-- communication.sql, bureau_releve.sql, garde_mineur_aide.sql) ne sont pas modifiés : ce fichier passe APRÈS eux.
-- ORDRE : bureau_releve → messagerie_v6 → activites → communication → ux_rapide → garde_mineur_aide → activites_corr2.
--  A-1 (M10) encadrement_sorties() : l'état de l'encadrement de chaque sortie à venir, pour tout membre (des nombres seulement).
--  A-2 _notif_signalement : plus d'« Absence prévenue » à un intervenant suspendu ; mes_roles_activites : un accompagnateur
--      suspendu ne garde rien (ni le téléphone de l'organisateur).
--  A-3 _proposition_texte : refuse une vraie suite de numéro (5 nombres qui se suivent, mots, chiffres ou O/l déguisés),
--      « chez gmail », « insta : » ; ne refuse plus un texte qui contient des mots-nombres çà et là.
--  C-2 programmer_convocation_maintenant() : « Maintenant » pour une convocation ; le soir (ou la nuit), départ le lendemain
--      (ou le matin même) à 8 h, comme l'annonce l'écran ; tous les contrôles de programmer_envoi s'appliquent (15 jours…).
--  Mineurs : proposer_mon_aide sans date de naissance → « Complétez votre date de naissance pour proposer votre aide ».
-- Gardes md5 EXACTES (version des lots figés, ou celle de ce lot) : toute autre définition arrête tout. Rejouable.
-- Retour : activites_corr2.retour_arriere.sql. Tests : activites_corr2_tests.sql. Laissés de côté (notés) : A-4, C-1.
begin;
do $g$ declare r record; m text; begin
  for r in select * from (values
    ('public._notif_signalement()', '380afbeb06044d5968a942da49f81507', 'fd08a3aa0a80898dc0271eb9745165c5'),
    ('public.mes_roles_activites()', 'e745a8430119f69bc7ec31a6509246c9', 'd801eae4de0fcfb2c555aa64a946dd54'),
    ('public._proposition_texte(text,integer,text,boolean)', '2de228244423bc736ccb7e3a3b9927b0', '2e507fcb632a3ec70c2d1f07ba8af5df'),
    ('public.proposer_mon_aide(text,text,text)', '30218bfb9aa77a6139a70cb350a7ca62', 'fce3d2dd52dd5e776a48648ff024b930')) x(f, a, b) loop
    m := md5(pg_get_functiondef(r.f::regprocedure));
    if m is distinct from r.a and m is distinct from r.b then
      raise exception 'activites_corr2 : % a une définition inattendue (md5 %) : rien n''est appliqué.', r.f, m; end if;
  end loop;
  if to_regprocedure('public.programmer_envoi(uuid,text,text,text,text,text,timestamptz,text,date)') is null then
    raise exception 'activites_corr2 : communication.sql doit être appliqué avant (programmer_envoi).'; end if;
end $g$;

create or replace function public._texte_jetons_nombres(v text) returns text language sql immutable set search_path = public as $f$
  -- (activites_corr2, A-3) chaque nombre devient « # » : chiffres (et O/l glissés entre des chiffres), mots-nombres ; les années
  -- (1900-2099) deviennent « AN » et ne comptent pas
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(v, '')),
           '\m(19|20)[0-9]{2}\M', ' AN ', 'g'),
           '\m[ol]?[0-9][0-9ol]*\M', '#', 'g'),
           '[0-9]+', '#', 'g'),
           '\m(z[ée]ro|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|trente|quarante|cinquante|soixante|septante|octante|nonante|cent)\M', '#', 'g');
$f$;
revoke all on function public._texte_jetons_nombres(text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public._notif_signalement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (activites) + les intervenants de l'activité (lien vers Ma journée, où les attend l'appel)
-- (activites_corr2, A-2) jamais un intervenant suspendu, sorti ou décédé
declare i inscriptions; e evenements; corps text;
begin
  begin
    select * into i from inscriptions where id = new.inscription_id;
    select * into e from evenements where id = i.evenement_id;
    corps := coalesce(nullif(btrim(i.nom), ''), 'Un inscrit') || ' · ' || e.titre
        || coalesce(', séance du ' || to_char(new.seance at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI'), '');
    perform notifier(_organisateurs_evenement(e.id), 'inscription.' || new.type,
      case when new.type = 'retard' then 'Retard signalé' else 'Absence signalée' end, corps,
      '/admin#pole/' || coalesce(e.pole_id, '') || '/activites/' || e.id, 'signalement:' || new.id, 2::smallint);
    perform notifier(array(select x.profil_id from evenement_intervenants x where x.evenement_id = e.id and _profil_actif(x.profil_id)
                            and not (x.profil_id = any(_organisateurs_evenement(e.id)))),
      'inscription.' || new.type, case when new.type = 'retard' then 'Retard prévenu par un parent' else 'Absence prévenue par un parent' end,
      corps, '/espace#benevole', 'signalement:' || new.id, 2::smallint);
  exception when others then raise log '_notif_signalement : %', sqlerrm;
  end;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public.mes_roles_activites()
 RETURNS TABLE(evenement_id uuid, role text, statut text, rendez_vous text, organisateur text, organisateur_tel text, km integer, frais numeric, frais_statut text, transporte_enfants boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- (activites) mes activités à venir où j'ai un rôle : intervenant ; accompagnateur (rendez-vous, contact de l'organisateur une fois retenu, km, frais)
  select x.evenement_id, 'intervenant', null::text, e.rendez_vous, nom_affiche(e.organisateur_id), null::text, null::int, null::numeric, null::text, false
    from evenement_intervenants x join evenements e on e.id = x.evenement_id
   where x.profil_id = auth.uid() and _profil_actif(auth.uid()) and e.statut = 'publie' and coalesce(e.fin, e.debut) > now() - interval '40 days'
  union all
  select a.evenement_id, 'accompagnateur', a.statut,
         case when a.statut = 'retenu' then e.rendez_vous end,
         case when a.statut = 'retenu' then nom_affiche(e.organisateur_id) end,
         case when a.statut = 'retenu' then (select p.telephone from profils p where p.id = e.organisateur_id) end,
         a.km, f.montant, f.statut, a.transporte_enfants
    from accompagnements a join evenements e on e.id = a.evenement_id
    left join frais_avances f on f.evenement_id = a.evenement_id and f.profil_id = a.profil_id
   where a.profil_id = auth.uid() and _profil_actif(auth.uid())   -- (activites_corr2, A-2) un suspendu ne garde rien (ni le téléphone de l'organisateur)
     and e.statut <> 'brouillon' and e.debut > now() - interval '60 days';
$function$;

CREATE OR REPLACE FUNCTION public._proposition_texte(t text, n integer, champ text, obligatoire boolean)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (activites) texte propre : sans numéro, e-mail, lien, mot blessant, ni sujet qu'on ne note jamais (casier, santé…)
declare v text := nullif(btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g')), ''); raison text; w text;
begin
  if v is null then
    if obligatoire then raise exception 'Indiquez %.', champ; end if;
    return null;
  end if;
  if char_length(v) > n then raise exception '% : % caractères au plus.', initcap(champ), n; end if;
  -- (R-A4) coordonnées déguisées : chiffres séparés par des virgules, tirets bas…, numéro en lettres, « arobase … point com », domaines
  if exists (select 1 from regexp_matches(regexp_replace(v, '[\s.,;:_/\\()+*#-]', '', 'g'), '\d{9,}', 'g') m
              where m[1] !~ '^((19|20)\d\d)+$')   -- des années à la suite (2012-2016, 2018) ne sont pas un numéro
     -- (activites_corr2, A-3) une vraie suite de numéro : 5 nombres QUI SE SUIVENT (chiffres, mots, ou chiffres déguisés
     -- « O6 », « l2 ») ; les années ne comptent pas ; un texte qui contient çà et là des mots-nombres passe
     or (_texte_jetons_nombres(v) ~ '#([[:space:],.;:_/\\()+*-]*(et)?[[:space:],.;:_/\\()+*-]*#){4,}') then
    raise exception 'Pas de numéro (même écrit autrement) : on vous répond dans l’application.'; end if;
  if lower(v) ~ '(arr?obase|\(at\)|\[at\]|\mpoint\s+(com|fr|net|org|sn)\M|@\s*\w)'
     -- (activites_corr2, A-3) « moi chez gmail », « mon insta : … »
     or lower(v) ~ '\m(gmail|hotmail|yahoo|outlook|icloud|laposte|protonmail|wanadoo)\M'
     or lower(v) ~ '\m(insta|instagram|snap|snapchat|tiktok|facebook|whatsapp|telegram|twitter|linkedin)\M\s*[:=@]'
     or lower(v) ~ '[a-z0-9-]\.(com|fr|net|org|io|sn|be|ch|info|me|co|tv|app)\M' or lower(v) ~ '[a-z0-9]\s+\.\s*(com|net|org)\M' then
    raise exception 'Pas d’adresse e-mail, de compte ni de lien : on vous répond dans l’application.'; end if;
  raison := _org_texte_refus(v);
  if raison is not null then raise exception '%', replace(raison, 'une présentation', 'une proposition'); end if;
  perform _bo_garde_texte(v);
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.proposer_mon_aide(p_pole text DEFAULT NULL::text, p_poste text DEFAULT NULL::text, p_mot text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (garde_mineur_aide, 30/12) une personne mineure ne propose pas son aide (bénévole, poste, équipe) : même règle d'âge que messagerie_v6 (est_mineur)
declare v_mot text := _org_nettoyer(p_mot, 500); raison text; v_id uuid; v_pole text; dest uuid[];
begin
  if not _org_lecteur() then raise exception 'Réservé aux membres qui ont signé la charte.' using errcode = '42501'; end if;
  -- (activites_corr2) sans date de naissance, on ne sait pas si la personne est majeure : on le lui demande
  if (select date_naissance from profils where id = auth.uid()) is null then
    raise exception 'Complétez votre date de naissance pour proposer votre aide.' using errcode = '42501';
  end if;
  if est_mineur(auth.uid()) then
    raise exception 'Proposer ton aide (bénévole, poste, équipe d’un pôle) est réservé aux adultes. Tu peux participer aux activités, et en parler à ton responsable de pôle ou à tes parents.' using errcode = '42501';
  end if;
  if p_pole is not null and not exists (select 1 from poles where id = p_pole) then raise exception 'Pôle inconnu.'; end if;
  if coalesce(p_poste, '') not in ('', 'responsable', 'adjoint', 'equipe', 'benevole', 'president', 'vice_president', 'secretaire', 'tresorier') then raise exception 'Poste inconnu.'; end if;
  raison := _org_texte_refus(v_mot);
  if raison is not null then raise exception '%', raison; end if;
  if (select count(*) from organigramme_aides where profil_id = auth.uid() and traite_le is null) >= 3 then
    raise exception 'Vous avez déjà trois propositions en cours : le secrétariat vous répond bientôt.';
  end if;
  insert into organigramme_aides (profil_id, pole_id, poste, mot) values (auth.uid(), p_pole, nullif(p_poste, ''), v_mot) returning id into v_id;
  select nom into v_pole from poles where id = p_pole;
  dest := array(select id from profils where fonction_bureau in ('secretaire','secretaire_adjoint','president') and _profil_actif(id)
                union select m.profil_id from pole_membres m where m.pole_id = p_pole and m.fonction in ('responsable','adjoint') and _profil_actif(m.profil_id));
  perform notifier(dest, 'organigramme.aide', 'Un membre propose son aide',
                   nom_affiche(auth.uid()) || ' propose son aide' || coalesce(' au pôle ' || v_pole, ' à la maison') || '.',
                   '/admin#organigramme/aides', 'org-aide:' || v_id, 1::smallint, false);
  return jsonb_build_object('ok', true, 'id', v_id);
end $function$;

create or replace function public.encadrement_sorties() returns table(evenement_id uuid, requis integer, retenus integer, complet boolean)
language sql stable security definer set search_path = public as $f$
  -- (activites_corr2, A-1) pour l'Agenda de tout membre : la sortie a-t-elle déjà tous ses accompagnateurs ? (aucun nom)
  select e.id, q.requis, q.retenus, q.retenus >= q.requis
    from evenements e, lateral _effectifs_sortie(e.id) f,
         lateral (select accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6) as requis,
                         (select count(*)::int from accompagnements a where a.evenement_id = e.id and a.statut = 'retenu') as retenus) q
   where auth.uid() is not null and e.type = 'sortie' and e.statut = 'publie' and e.debut > now();
$f$;
revoke all on function public.encadrement_sorties() from public, anon;
grant execute on function public.encadrement_sorties() to authenticated, service_role;

create or replace function public.programmer_convocation_maintenant(p_cible text, p_valeur text, p_titre text, p_corps text, p_url text, p_ag_le date)
returns jsonb language plpgsql security definer set search_path = public as $f$
-- (activites_corr2, C-2) « Maintenant » pour une convocation : départ dans 7 minutes ; le soir (21 h et après), le lendemain à 8 h ;
-- la nuit, le matin même à 8 h. programmer_envoi fait tous les contrôles (bureau, 15 jours depuis le départ, 3 envois par jour…).
declare c timestamptz := now() + interval '7 minutes'; cl timestamp := (now() + interval '7 minutes') at time zone 'Europe/Paris'; v_le timestamptz; v_id uuid;
begin
  if cl::time < time '08:00' then v_le := (cl::date + time '08:00') at time zone 'Europe/Paris';
  elsif cl::time >= time '21:00' then v_le := ((cl::date + 1) + time '08:00') at time zone 'Europe/Paris';
  else v_le := c; end if;
  v_id := programmer_envoi(null, p_cible, p_valeur, p_titre, p_corps, coalesce(p_url, '/espace'), v_le, 'convocation', p_ag_le);
  return jsonb_build_object('id', v_id, 'le', v_le);
end $f$;
revoke all on function public.programmer_convocation_maintenant(text,text,text,text,text,date) from public, anon;
grant execute on function public.programmer_convocation_maintenant(text,text,text,text,text,date) to authenticated, service_role;
commit;
