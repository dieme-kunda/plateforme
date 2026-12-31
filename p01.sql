-- =====================================================================================================================
-- deuil.sql : L'ACCOMPAGNEMENT D'UN DEUIL APRÈS LE PREMIER APPEL (tests par personas, vagues 2, 3, 4 et 8).
-- Ordre : … coffre_pieces.sql, adresse_postale.sql, referentiels.sql, qui_fait_quoi.sql (md5 e2bb291b…), PUIS CE LOT.
-- Idempotent (on peut le passer deux fois), begin/commit, gardes md5 sur chaque fonction remplacée (marque « (deuil) »).
-- Retour arrière : deuil.retour_arriere.sql (fonctions d'avant à l'octet près, questions du guide, fonctions et déclencheurs
-- du lot retirés ; colonnes gardées, sans effet).
-- RLS : aucune table nouvelle ; colonnes ajoutées sous les politiques existantes ; toutes les fonctions nouvelles sont
-- SECURITY DEFINER avec leurs propres contrôles, jamais ouvertes à anon.
-- Règles de la maison : textes fixes (aucune IA), aucun détail médical dans les notifications, aucune question de religion,
-- de nationalité ni de statut (le lieu du décès est demandé sans jugement : « En France / Au Sénégal / Dans un autre pays ») ;
-- le gouvernement ne lit pas les échanges : la permanence et la présidence voient l'étape, les appels et qui suit, jamais la demande ;
-- un deuil sonne toujours (notifications « deuil.* », urgentes, même la nuit).
--
--  1. RELANCES PAR ÉTAPE RÉELLE (relancer_deuils) — elles ne s'arrêtent plus à « famille jointe » :
--       a. famille pas encore jointe : 20 min permanence (+ accompagnant), 1 h + direction Solidarité, 3 h + présidence,
--          6 h + bureau ; le texte dit « 2 appels sans réponse » quand on a essayé ; en pause jusqu'à l'heure d'un rappel convenu ;
--       b. famille jointe mais personne ne suit le deuil : 1 h permanence + direction, 3 h + présidence, 6 h + bureau ;
--       c. rappel convenu (« rappeler à 21 h ») et pas noté 15 min après : celui qui l'a promis, l'accompagnant, la permanence ;
--          1 h après : la direction en plus ;
--       d. accompagnement en cours (de jour, 8 h – 21 h, heure de Paris) : la veille de chaque date (recueillement, prière,
--          inhumation, départ du corps, arrivée au pays, 40 jours), à l'accompagnant et au capitaine, avec l'heure du lieu et celle
--          de Paris (le jour même si la date est fixée trop tard pour la veille) ; « les 40 jours approchent » sans date
--          fixée ; « les 40 jours sont passés : bilan et clôture » ;
--       e. (correction E0) accompagnant nommé, famille jointe, aucun geste de sa part : lui, puis direction, présidence, bureau
--          (remplace l'ancien « pas de nouvelles notées depuis 24 h », qui comptait l'appel des autres et n'allait qu'à lui).
--  2. PRENDRE OU CONFIER UN DEUIL (deuil_prendre, deuil_confier) : même logique que les autres demandes (prise notée pour
--     « Annuler » dans les 10 minutes, tâches du plan attribuées, journal), priorité deuil : tout membre du pôle Solidarité
--     prend un deuil que personne ne suit ; la direction confie à tout moment ; la permanence décès ou la présidence confie un
--     deuil sans accompagnant (la nuit), sans jamais lire la demande. L'accompagnant reçoit une notification urgente avec le
--     lien du dossier ; la permanence et la direction savent qui suit.
--  3. COMPTE RENDU D'APPEL EN 3 TOUCHES (noter_appel_deuil) : jointe / pas jointe / rappeler à… (+ lieu du décès, + une phrase) ;
--     la direction Solidarité est vraiment prévenue (promesse de l'écran) ; côté famille : « La maison vous a appelé à 20 h 20 »,
--     « La maison a essayé de vous joindre », « La maison vous rappelle jeudi à 21 h (20 h chez vous) » (deuil_appels_famille).
--     permanence_noter_appel (ancien écran) passe par la même fonction.
--  4. DÉCÈS AU PAYS OU DANS UN AUTRE PAYS : question « Où le décès a-t-il eu lieu ? » à la déclaration et dans le parcours ;
--     tâches du capitaine selon le lieu (acte de décès sur place, transcription par le consulat si besoin, rapatriement seulement
--     quand il y en a un, argent et date de l'inhumation au pays) ; la date de l'inhumation au pays se note et va à l'agenda.
--  5. PRÉVENIR LE VILLAGE (deuil_prevenir_village) : avec l'accord de la famille (dans son espace, ou dit au téléphone et noté
--     par l'accompagnant), un texte fixe part au pôle Village & Développement, qui fait le lien avec l'association du village :
--     le nom (s'il est noté), le village, l'accompagnant à contacter ; jamais de détail médical. Une seule fois.
--  6. HEURES : une date de deuil peut être saisie à l'heure du lieu (deuil_dates.fuseau, par ex. Africa/Dakar) ; l'avis dit
--     « à 16 h (heure du Sénégal) » ; les relances et la famille lisent les deux heures.
--  CORRECTIONS APRÈS VÉRIFICATION (30/12, rapports/VERIF-DEUIL.md) :
--   E0 un deuil confié à un accompagnant qui ne fait aucun geste escalade (« sans geste de l'accompagnant depuis… ») : lui,
--      puis la direction Solidarité, puis la présidence (vice-présidence comprise), puis le bureau ; au-delà, une fois par jour.
--      Seuls ses gestes comptent (appel noté, message, réponse du parcours, tâche, date, point) : un appel du président ou de la
--      permanence ne remet pas son compteur à zéro. Les escalades « famille pas jointe » et « sans accompagnant » continuent aussi
--      après 48 h, une fois par jour, de jour (plus de silence).
--   E1 les notifications de deuil ne se regroupent plus jamais (_notif_trier) : chacune se lit telle quelle ; une info périmée
--      (rappel corrigé, accompagnant changé, palier dépassé, « pas de réponse » puis « famille jointe ») est retirée et remplacée,
--      pas comptée « (2) ».
--   E2 la note d'appel (texte libre) n'est lue que par son auteur, l'accompagnant et la direction Solidarité, jamais par la permanence
--      ni la présidence.
--   E3 annuler une prise prévient la permanence, la direction et l'accompagnant redevenu titulaire ; leurs messages périmés partent.
--   E4 la famille (auteur du signalement) ne note pas d'appel sur son propre deuil et n'ouvre pas le suivi côté équipe.
--   NUIT (décision du président, 30/12) : de 21 h à 7 h, on ne réveille que si la famille n'a JAMAIS été jointe ; une famille jointe
--      qui attend un accompagnant (ou un accompagnant inactif) : l'escalade attend 7 h. Réglage : _deuil_regles().
--   Mineurs : anciennes promesses de rappel au passé côté famille ; veille manquée → rappel le jour même ; nom du défunt filtré
--      avant de partir au Village.
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public.relancer_deuils()',                          '2166e77138e18c22585a82aff914bab7'),
      ('public.permanence_noter_appel(uuid,boolean,text)',  '6922049c37dade10e8757754204ef0f0'),
      ('public.agenda_deuil()',                             '87635c3d50d79d8e77b2409ef1e8562b'),
      ('public._deuil_dates_json(uuid,boolean)',            '07cff61f8053ed080a1bf9a3dd1826f9'),
      ('public.deuil_modifier_date(uuid,text,jsonb)',       '0aeddf8b98d24a54af2b7a5546fabb5c'),
      ('public._deuil_quand(public.deuil_dates)',           'f4344696a15b331c0157dd6bea1002ed'),
      ('public._notif_trier()',                             '2171320db772e6fb3d0debae2953af0c')) v(sig, avant) loop
    if to_regprocedure(r.sig) is null then
      raise exception 'deuil : % manque. Appliquer d''abord les lots précédents (v9_L5_deuil…).', r.sig;
    end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if h <> r.avant and position('(deuil)' in pg_get_functiondef(r.sig::regprocedure)) = 0 then
      raise exception 'deuil : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  if to_regprocedure('public.planifier_rendez_vous(uuid,jsonb)') is null or to_regprocedure('public.alerter_sans_referent()') is null then
    raise exception 'deuil : appliquer d''abord qui_fait_quoi.sql.'; end if;
  if to_regprocedure('public.coffre_contenu(uuid)') is null then raise exception 'deuil : appliquer d''abord coffre_pieces.sql.'; end if;
end $$;

-- ---------------------------------------------------------------- 1. Colonnes
alter table public.deuil_dossiers add column if not exists lieu_deces text;
alter table public.deuil_dossiers add column if not exists pays_deces text;
alter table public.deuil_dossiers add column if not exists village_prevenu_le timestamptz;
alter table public.deuil_dossiers add column if not exists village_prevenu_par uuid references public.profils(id) on delete set null;
alter table public.deuil_dossiers drop constraint if exists deuil_dossiers_lieu_deces_check;
alter table public.deuil_dossiers add constraint deuil_dossiers_lieu_deces_check check (lieu_deces in ('france','senegal','autre_pays'));
alter table public.deuil_dossiers drop constraint if exists deuil_dossiers_pays_deces_check;
alter table public.deuil_dossiers add constraint deuil_dossiers_pays_deces_check check (char_length(pays_deces) <= 80);

alter table public.permanence_appels add column if not exists issue text;
alter table public.permanence_appels add column if not exists rappeler_le timestamptz;
alter table public.permanence_appels drop constraint if exists permanence_appels_issue_check;
alter table public.permanence_appels add constraint permanence_appels_issue_check check (issue in ('joint','pas_joint','rappeler'));
update public.permanence_appels set issue = case when joint then 'joint' else 'pas_joint' end where issue is null;

alter table public.deuil_dates add column if not exists fuseau text;
alter table public.deuil_dates drop constraint if exists deuil_dates_fuseau_check;
alter table public.deuil_dates add constraint deuil_dates_fuseau_check check (char_length(fuseau) <= 60);

alter table public.demande_accords drop constraint if exists demande_accords_objet_check;
alter table public.demande_accords add constraint demande_accords_objet_check
  check (objet in ('partage_pole','annonce','temoignage','appel_service','prevenir_anciens','prevenir_village'));

-- « joint » (lu par mes_a_traiter, la trésorerie et le temps donné) suit toujours l'issue
create or replace function public._deuil_trg_issue() returns trigger
language plpgsql set search_path = public, pg_temp as $$
-- (deuil)
begin
  if new.issue is null then new.issue := case when coalesce(new.joint, true) then 'joint' else 'pas_joint' end; end if;
  new.joint := new.issue = 'joint';
  if new.issue <> 'rappeler' then new.rappeler_le := null; end if;
  return new;
end $$;
drop trigger if exists a0_deuil_issue on public.permanence_appels;
create trigger a0_deuil_issue before insert or update on public.permanence_appels for each row execute function public._deuil_trg_issue();
revoke all on function public._deuil_trg_issue() from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. Petits outils (heures, lieu, destinataires)
-- « heure de Paris », « heure du Sénégal », « heure de Bamako »
create or replace function public._deuil_tz_heure(tz text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case coalesce(tz, 'Europe/Paris') when 'Europe/Paris' then 'heure de Paris' when 'Africa/Dakar' then 'heure du Sénégal'
              else 'heure de ' || replace(regexp_replace(tz, '^.*/', ''), '_', ' ') end $$;
-- « à Paris », « au Sénégal », « à Bamako »
create or replace function public._deuil_tz_a(tz text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case coalesce(tz, 'Europe/Paris') when 'Europe/Paris' then 'à Paris' when 'Africa/Dakar' then 'au Sénégal'
              else 'à ' || replace(regexp_replace(tz, '^.*/', ''), '_', ' ') end $$;
-- Fuseau sûr (inconnu → Paris)
create or replace function public._deuil_tz(tz text) returns text
language plpgsql stable set search_path = public, pg_temp as $$
declare z text := coalesce(nullif(btrim(coalesce(tz, '')), ''), 'Europe/Paris');
begin
  begin perform now() at time zone z; exception when others then z := 'Europe/Paris'; end;
  return z;
end $$;
-- Une heure de deuil (jour + heure saisis à l'heure du lieu) lue par quelqu'un : « 16 h (heure du Sénégal, 17 h à Paris) »,
-- « 17 h (heure de Paris, 16 h au Sénégal) » pour un lecteur à Dakar, « 17 h » quand tout est à Paris.
create or replace function public._deuil_heure_pour(p_jour date, p_heure time, p_fuseau text, p_lecteur text) returns text
language plpgsql stable set search_path = public, pg_temp as $$
declare z text := _deuil_tz(p_fuseau); l text := _deuil_tz(p_lecteur); t timestamptz; autre text;
begin
  if p_heure is null then return null; end if;
  if p_jour is null then return _deuil_heure_fr(p_heure) || case when z <> 'Europe/Paris' then ' (' || _deuil_tz_heure(z) || ')' else '' end; end if;
  t := (p_jour + p_heure) at time zone z;
  autre := case when z <> 'Europe/Paris' then 'Europe/Paris' when l <> 'Europe/Paris' then l end;
  if autre is null then return _deuil_heure_fr(p_heure); end if;
  return _deuil_heure_fr(p_heure) || ' (' || _deuil_tz_heure(z) || ', ' || _deuil_heure_fr((t at time zone autre)::time) || ' '
         || _deuil_tz_a(autre) || case when (t at time zone autre)::date <> p_jour then case when (t at time zone autre)::date > p_jour then ' le lendemain' else ' la veille' end else '' end || ')';
end $$;
-- Un moment (appel, rappel) lu par quelqu'un : « jeudi 31 décembre à 21 h (heure de Paris, 20 h chez vous) ». Toujours la date en
-- toutes lettres, jamais « demain » : une notification se relit plus tard (même règle que qui_fait_quoi).
create or replace function public._deuil_moment_pour(t timestamptz, p_lecteur text) returns text
language plpgsql stable set search_path = public, pg_temp as $$
declare l text := _deuil_tz(p_lecteur); p timestamp := t at time zone 'Europe/Paris';
begin
  if t is null then return null; end if;
  return _deuil_jour_fr(p::date) || ' à ' || _deuil_heure_fr(p::time)
         || case when l <> 'Europe/Paris' and (t at time zone l)::time <> p::time then ' (heure de Paris, ' || _deuil_heure_fr((t at time zone l)::time) || ' chez vous)'
                 else ' (heure de Paris)' end;
end $$;
-- Les réponses de la déclaration (« Au Sénégal », « En France »…) en valeurs du dossier
create or replace function public._deuil_lieu_lu(t text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when t is null then null
              when lower(t) like '%france%' then 'france'
              when lower(t) like '%sénégal%' or lower(t) like '%senegal%' then 'senegal'
              when lower(t) like '%autre pays%' or lower(t) like '%étranger%' or lower(t) like '%etranger%' then 'autre_pays' end $$;
create or replace function public._deuil_inhumation_lue(t text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when t is null then null
              when lower(t) like '%sénégal%' or lower(t) like '%senegal%' or lower(t) like '%au pays%' then 'pays'
              when lower(t) like '%france%' or lower(t) like 'ici%' then 'ici'
              when lower(t) like '%pas encore%' or lower(t) like '%décid%' then 'a_decider' end $$;
-- Un rapatriement du corps est-il à organiser ? (lieu du décès ≠ lieu de l'inhumation ; sans lieu connu : comme avant, « au pays »)
create or replace function public._deuil_rapatriement(p_lieu text, p_inhumation text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select case when p_inhumation is null or p_inhumation = 'a_decider' then p_lieu = 'autre_pays'
              when p_lieu is null then p_inhumation = 'pays'
              when p_lieu = 'france' then p_inhumation = 'pays'
              when p_lieu = 'senegal' then p_inhumation = 'ici'
              else true end $$;
-- Destinataires des escalades
create or replace function public._deuil_presidence() returns uuid[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(id), '{}') from profils where fonction_bureau in ('president','vice_president') and _profil_actif(id) $$;
create or replace function public._deuil_bureau() returns uuid[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(id), '{}') from profils where fonction_bureau is not null and _profil_actif(id) $$;
-- Les personnes du pôle Solidarité à qui l'on peut confier un deuil
create or replace function public._deuil_candidats() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.profil_id, 'nom', nom_affiche(m.profil_id), 'fonction', m.fonction)
                            order by array_position(array['responsable','adjoint','charge_mission'], m.fonction::text), nom_affiche(m.profil_id)), '[]')
    from pole_membres m where m.pole_id = 'solidarite' and m.fonction <> 'jeune_releve' and _profil_actif(m.profil_id) $$;
-- Le village de la famille (celui du défunt s'il est noté, sinon celui de la personne qui a signalé le décès)
create or replace function public._deuil_village(p_dossier uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(nullif(btrim(o.defunt_village), ''), nullif(btrim(p.village), ''))
    from deuil_dossiers o join demandes d on d.id = o.demande_id left join profils p on p.id = d.auteur_id where o.id = p_dossier $$;
revoke all on function public._deuil_tz_heure(text), public._deuil_tz_a(text), public._deuil_tz(text), public._deuil_heure_pour(date, time, text, text),
  public._deuil_moment_pour(timestamptz, text), public._deuil_lieu_lu(text), public._deuil_inhumation_lue(text), public._deuil_rapatriement(text, text),
  public._deuil_presidence(), public._deuil_bureau(), public._deuil_candidats(), public._deuil_village(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 2b. Règles d'escalade, gestes de l'accompagnant, notifications remplacées
-- LA RÈGLE DE NUIT ET LES PALIERS, en un seul endroit. Pour changer une valeur : modifier ce jsonb et repasser cette fonction seule.
create or replace function public._deuil_regles() returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  -- (deuil)
  select jsonb_build_object(
    'nuit_debut', 21, 'nuit_fin', 7,                         -- la nuit, à l'heure de Paris : de 21 h à 7 h
    'nuit_reveiller_famille_jointe', false,                  -- décision du président (30/12) : la famille a déjà été jointe et attend
                                                             -- un accompagnant (ou un accompagnant inactif) → l'escalade attend 7 h.
                                                             -- true : on réveille aussi dans ce cas. Famille jamais jointe : toujours.
    'sans_geste_premier', jsonb_build_array(2, 4, 8, 24),    -- heures depuis que le deuil est confié, aucun geste de l'accompagnant :
                                                             -- 1 l'accompagnant, 2 + direction Solidarité, 3 + présidence, 4 + bureau
    'sans_geste_suite', jsonb_build_array(24, 36, 48, 72),   -- mêmes paliers, en heures depuis son dernier geste (il a déjà commencé)
    'rythme_doux_h', 24)                                     -- ensuite : une relance toutes les 24 h, de jour (8 h – 21 h), jamais le silence
$$;
-- Une escalade peut-elle sonner maintenant ? De jour : oui. La nuit : seulement si la famille n'a jamais été jointe (règle ci-dessus).
create or replace function public._deuil_escalade_permise(p_famille_jointe boolean, p_t timestamptz default null) returns boolean
language plpgsql stable set search_path = public, pg_temp as $$
-- (deuil)
declare g jsonb := _deuil_regles(); h int := extract(hour from coalesce(p_t, _dk_maintenant()) at time zone 'Europe/Paris');
begin
  if not (h >= (g->>'nuit_debut')::int or h < (g->>'nuit_fin')::int) then return true; end if;
  return not coalesce(p_famille_jointe, false) or coalesce((g->>'nuit_reveiller_famille_jointe')::boolean, false);
end $$;
-- « 20 min », « 18 h », « 3 j »
create or replace function public._deuil_duree(i interval) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when i < interval '1 hour' then greatest(floor(extract(epoch from i) / 60)::int, 0) || ' min'
              when i < interval '48 hours' then floor(extract(epoch from i) / 3600)::int || ' h'
              else floor(extract(epoch from i) / 86400)::int || ' j' end $$;
-- Quand la personne qui suit le deuil l'a-t-elle reçu (prise ou confié) ?
create or replace function public._deuil_nomme_le(p_demande uuid, p_profil uuid) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select max(j.le) from demande_journal j where j.demande_id = p_demande and j.type in ('prise','confiee') and starts_with(j.cle, 'referent:' || p_profil || ':')),
    (select max(p.le) from prises_demande p where p.demande_id = p_demande and p.par = p_profil and p.annulee_le is null),
    (select d.created_at from demandes d where d.id = p_demande)) $$;
-- Son dernier geste dans ce deuil : appel noté, message (à la famille ou interne), point de suivi, tâche faite, réponse du parcours,
-- action du dossier (date, capitaine, Village…). Les gestes des autres (président, permanence) ne comptent pas pour lui.
create or replace function public._deuil_dernier_geste(p_demande uuid, p_profil uuid) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select greatest(
    (select max(a.appele_le) from permanence_appels a where a.demande_id = p_demande and a.profil_id = p_profil),
    (select max(m.created_at) from demande_messages m where m.demande_id = p_demande and m.auteur_id = p_profil),
    (select max(s.le) from points_suivi s where s.demande_id = p_demande and s.par = p_profil),
    (select max(a.fait_le) from accompagnement a where a.demande_id = p_demande and a.fait_par = p_profil),
    (select max(q.le) from deuil_reponses q join deuil_dossiers o on o.id = q.dossier_id where o.demande_id = p_demande and q.par = p_profil),
    (select max(t.fait_le) from deuil_taches t join deuil_dossiers o on o.id = t.dossier_id where o.demande_id = p_demande and t.fait_par = p_profil),
    (select max(t.le) from deuil_trace t join deuil_dossiers o on o.id = t.dossier_id where o.demande_id = p_demande and t.acteur_id = p_profil
        and t.texte !~ '^(Pris par|Confié à|Prise annulée)')) $$;
-- E0 : depuis quand l'accompagnant n'a fait aucun geste (famille jointe, avant la fin des funérailles) ; null sinon
-- (pas d'accompagnant, famille pas encore jointe : c'est l'escalade « pas jointe » ; funérailles passées ; deuil terminé).
create or replace function public._deuil_sans_geste(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (deuil)
declare d demandes; o deuil_dossiers; nomme timestamptz; geste timestamptz; base timestamptz; age interval; s jsonb; p int; jamais boolean;
        g jsonb := _deuil_regles();
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or d.referent_id is null or d.statut in ('resolue','close') or not _est_deuil(d) then return null; end if;
  if not exists (select 1 from permanence_appels a where a.demande_id = d.id and a.joint) then return null; end if;
  select * into o from deuil_dossiers where demande_id = d.id;
  if o.id is not null and (o.clos_le is not null or _deuil_etape(o.id) not in ('organisation','ceremonies')) then return null; end if;
  nomme := _deuil_nomme_le(d.id, d.referent_id);
  geste := _deuil_dernier_geste(d.id, d.referent_id);
  jamais := geste is null or geste < nomme;
  base := case when jamais then nomme else geste end;
  age := now() - base;
  s := g -> case when jamais then 'sans_geste_premier' else 'sans_geste_suite' end;
  select count(*) into p from jsonb_array_elements_text(s) x where age >= make_interval(hours => x::int);
  return jsonb_build_object('accompagnant', d.referent_id, 'prenom', _bo_prenom(d.referent_id), 'depuis', base, 'jamais', jamais,
    'duree', _deuil_duree(age), 'palier', p,
    'doux', age >= make_interval(hours => (s ->> (jsonb_array_length(s) - 1))::int + (g->>'rythme_doux_h')::int));
end $$;
-- E1 : retirer les notifications devenues fausses (pas encore lues) ; une notification lue reste (historique), la nouvelle est au-dessus
create or replace function public._deuil_perimer(p_prefixes text[], p_profils uuid[] default null) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil)
declare n int;
begin
  delete from notifications x where x.lue_le is null and x.cle is not null
     and (p_profils is null or x.profil_id = any(p_profils))
     and exists (select 1 from unnest(p_prefixes) f where starts_with(x.cle, f));
  get diagnostics n = row_count;
  return n;
end $$;
-- E1 : une notification de deuil qui REMPLACE la précédente du même sujet (non lue) au lieu de s'y ajouter ; rien si la personne a
-- déjà reçu cette clé (une relance toutes les 10 minutes ne sonne pas deux fois)
create or replace function public._deuil_notifier(p_profils uuid[], p_type text, p_titre text, p_corps text, p_url text, p_cle text,
                                                   p_priorite smallint, p_sujet text) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil)
declare x uuid; n int := 0;
begin
  for x in select distinct y from unnest(coalesce(p_profils, '{}'::uuid[])) y where y is not null loop
    continue when exists (select 1 from notifications z where z.profil_id = x and (z.cle = p_cle or p_cle = any(z.cles_fusionnees)));
    if p_sujet is not null then perform _deuil_perimer(array[p_sujet], array[x]); end if;
    n := n + notifier(array[x], p_type, p_titre, p_corps, p_url, p_cle, p_priorite, false);
  end loop;
  return n;
end $$;
-- Le nom du défunt tel qu'il part au Village : des lettres (prénoms composés, N'fally…), 6 mots au plus, aucun mot de santé ;
-- sinon il ne part pas (« une personne de <village> »)
create or replace function public._deuil_nom_sur(t text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when regexp_replace(btrim(coalesce(t, '')), '\s+', ' ', 'g') ~ '^[[:alpha:]][[:alpha:] ''’.-]{1,59}$'
               and array_length(regexp_split_to_array(btrim(t), '\s+'), 1) <= 6
               and btrim(t) !~* '(malad|cancer|cardia|avc|covid|h[oô]pital|accident|suicid|d[ée]c[ée]d|mort|sida|diab|tumeur|infect|clinique|ehpad)'
              then regexp_replace(btrim(t), '\s+', ' ', 'g') end $$;
revoke all on function public._deuil_regles(), public._deuil_escalade_permise(boolean, timestamptz), public._deuil_duree(interval),
  public._deuil_nomme_le(uuid, uuid), public._deuil_dernier_geste(uuid, uuid), public._deuil_sans_geste(uuid),
  public._deuil_perimer(text[], uuid[]), public._deuil_notifier(uuid[], text, text, text, text, text, smallint, text),
  public._deuil_nom_sur(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 2c. Les notifications de deuil ne se regroupent plus (E1)
-- _notif_trier (lots notifications, messagerie_defauts) : seul changement, l'étape b (regroupement par fil) ne joue plus pour « deuil.* ».
-- Chaque message de deuil se lit tel quel ; ce qui est périmé est retiré par le lot (_deuil_perimer), pas compté « (2) ».
-- La mise à jour d'une date (deuil.maj, même date, nouvelle version) remplace la précédente non lue.
CREATE OR REPLACE FUNCTION public._notif_trier()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (deuil) b : jamais de regroupement pour « deuil.* » ; deuil.maj remplace la version précédente non lue
declare t timestamptz := _dk_maintenant(); r reglages_notif; p preferences_notif; d record; x notifications;
        v_mode text; v_email boolean; n_jour int; fin timestamptz; base text; tz text;
        relance notifications;   -- messagerie_defauts : fil à faire sonner de nouveau
begin
  if coalesce(current_setting('dk.notif_brute', true), '') = '1' then return new; end if;   -- échappatoire (reprise de données)
  if session_user = 'postgres' and nullif(current_setting('dk.horloge', true), '') is not null then new.creee_le := t; end if;
  new.categorie := _categorie_notif(new.type, new.url);
  new.urgente := _notif_est_urgente(new.type, new.priorite, new.corps);

  -- a. Anti-doublon : une clé déjà vue (même fusionnée dans un fil) ne crée rien
  if new.cle is not null and exists (select 1 from notifications n where n.profil_id = new.profil_id
                                       and (n.cle = new.cle or new.cle = any(n.cles_fusionnees))) then
    return null;
  end if;

  -- Notification d'essai (« M'envoyer une notification d'essai ») : part tout de suite, sans e-mail
  -- notifications_activation : « M'envoyer une notification de test » (test.notification) part de la même façon, dans « Messages »,
  -- tout de suite, même la nuit et même si la catégorie est coupée (la personne l'a demandée), jamais par e-mail.
  if new.type in ('compte.essai', 'test.notification') then
    new.categorie := case when new.type = 'test.notification' then 'messages' else 'demandes' end;
    new.urgente := false; new.email_permis := false; return new;
  end if;

  -- (deuil) une mise à jour de date remplace la version précédente, pas encore lue (clé « deuil-maj:<date>:<version> »)
  if new.type = 'deuil.maj' and new.cle ~ '^deuil-maj:[^:]+:[0-9]+$' then
    delete from notifications n where n.profil_id = new.profil_id and n.lue_le is null and n.type = 'deuil.maj'
       and starts_with(n.cle, regexp_replace(new.cle, '[0-9]+$', '')) and n.cle <> new.cle;
  end if;

  -- b. Regroupement par fil (comme « 3 nouveaux messages ») : même personne, même type, même adresse, pas encore lue, < 12 h
  --    (une urgence ne se regroupe qu'avec le même fil dans le quart d'heure : deux messages d'affilée = une sonnerie)
  --    (deuil) jamais pour un deuil : chaque message (rappel, horaire, appel, accompagnant) se lit tel quel
  if new.categorie <> 'resume' and new.type not like 'deuil.%' then
    select * into x from notifications n
     where n.profil_id = new.profil_id and n.type = new.type and n.url = new.url and n.lue_le is null
       and n.creee_le > t - case when new.urgente then interval '15 minutes' else interval '12 hours' end
       and n.resume_id is null                                                  -- un fil déjà résumé n'est plus prolongé
     order by n.creee_le desc limit 1 for update;
    -- messagerie_defauts (29/12) : un fil regroupé ne rend plus muet pendant 12 h. Pour un message privé ou une réponse à la
    -- famille (ceux qui passent au-dessus du plafond), si le fil a déjà sonné il y a plus de 15 minutes et n'est toujours pas lu,
    -- la même ligne sonne de nouveau (« Message de Awa (3) »), selon les réglages et les heures calmes de la personne (c et d).
    if x.id is not null and _notif_hors_plafond(new.type, new.categorie) and x.push_le is not null
       and x.push_etat in ('envoye', 'sans_appareil') and x.push_le <= t - interval '15 minutes' then
      relance := x;
    elsif x.id is not null then
      base := regexp_replace(x.titre, ' \(\d+\)$', '');
      update notifications set nombre = x.nombre + 1,
             titre = left(base, 112) || ' (' || (x.nombre + 1) || ')',
             corps = coalesce(new.corps, x.corps),
             creee_le = t,
             cles_fusionnees = case when new.cle is null then x.cles_fusionnees else array_append(x.cles_fusionnees, new.cle) end
       where id = x.id;
      return null;                -- pas de nouvelle sonnerie : le fil remonte en haut de la cloche
    end if;
  end if;

  -- c. Réglages de la personne
  select * into r from reglages_notif where profil_id = new.profil_id;
  if r.profil_id is null then
    r.heures_calmes := true; r.calme_debut := 21; r.calme_fin := 8; r.email_actif := true; r.plafond_jour := 6;
  end if;
  tz := _fuseau_de(new.profil_id);
  if new.categorie = 'resume' then
    v_mode := 'immediat'; v_email := true;
  else
    select * into p from preferences_notif where profil_id = new.profil_id and categorie = new.categorie;
    if p.profil_id is not null then v_mode := p.mode_push; v_email := p.email;
    else select * into d from _notif_defaut(new.categorie, new.type, new.profil_id); v_mode := d.mode_push; v_email := d.email;
    end if;
  end if;
  if new.urgente then v_mode := 'immediat'; v_email := true; end if;
  new.email_permis := coalesce(r.email_actif, true) and coalesce(v_email, false);

  -- d. Téléphone
  if v_mode = 'jamais' then
    new.push_le := t; new.push_etat := 'coupee_reglage';
  elsif v_mode = 'resume' then
    new.push_le := t; new.push_etat := 'au_resume';
  -- notifications_plafond (décision du président, 28/12, 19 h 08) : messages privés et réponses à une demande passent au-dessus du plafond
  elsif not new.urgente and new.categorie <> 'resume' and not _notif_hors_plafond(new.type, new.categorie) then
    select count(*) into n_jour from notifications n
     where n.profil_id = new.profil_id and not n.urgente and coalesce(n.categorie, '') <> 'resume' and n.type not in ('compte.essai', 'test.notification')
       and not _notif_hors_plafond(n.type, coalesce(n.categorie, ''))   -- notifications_plafond : ils ne comptent pas non plus
       and n.creee_le >= (date_trunc('day', t at time zone tz) at time zone tz)
       and (n.push_etat is null or n.push_etat in ('envoye','sans_appareil'));
    if n_jour >= coalesce(r.plafond_jour, 6) then
      new.push_le := t; new.push_etat := 'plafond';
    end if;
  end if;
  if new.push_le is null and not new.urgente and coalesce(r.heures_calmes, true) then
    fin := _fin_heures_calmes(t, coalesce(r.calme_debut, 21)::smallint, coalesce(r.calme_fin, 8)::smallint, tz);
    if fin is not null then new.envoi_prevu_le := fin; end if;
  end if;
  if new.push_le is not null then new.email_permis := false; end if;   -- pas d'e-mail à l'unité pour ce qui ne sonne pas (le résumé s'en charge)
  -- messagerie_defauts : la relance reprend la ligne du fil (une seule ligne dans la cloche) avec la décision prise ci-dessus
  if relance.id is not null then
    base := regexp_replace(relance.titre, ' \(\d+\)$', '');
    update notifications set nombre = relance.nombre + 1,
           titre = left(base, 112) || ' (' || (relance.nombre + 1) || ')',
           corps = coalesce(new.corps, relance.corps),
           creee_le = t,
           cles_fusionnees = case when new.cle is null then relance.cles_fusionnees else array_append(relance.cles_fusionnees, new.cle) end,
           push_le = new.push_le, push_etat = new.push_etat, envoi_prevu_le = new.envoi_prevu_le,
           email_permis = new.email_permis and relance.email_le is null
     where id = relance.id;
    return null;
  end if;
  return new;
exception when others then
  raise log '_notif_trier : %', sqlerrm;   -- jamais bloquer une notification
  return new;
end $function$;

-- ---------------------------------------------------------------- 3. Le lieu du décès : déclaration, parcours, tâches
-- 3a. La déclaration : « Où le décès a-t-il eu lieu ? » (sans jugement), « Son prénom et son nom », inhumation sans « (rapatriement) »
update public.guides set questions = $j$[{"id": "lien", "type": "choix", "label": "La personne décédée était…", "options": ["Mon conjoint", "Mon père ou ma mère", "Mon enfant", "Un frère ou une sœur", "Un autre proche"]}, {"id": "defunt", "type": "texte", "label": "Son prénom et son nom, si vous le souhaitez", "options": []}, {"id": "lieu_deces", "type": "choix", "label": "Où le décès a-t-il eu lieu ?", "options": ["En France", "Au Sénégal", "Dans un autre pays"]}, {"id": "inhumation", "type": "choix", "label": "Où la famille souhaite-t-elle l’inhumation ?", "options": ["Au Sénégal", "En France", "Pas encore décidé"]}, {"id": "besoin", "type": "multi", "label": "De quoi avez-vous besoin en premier ?", "options": ["Organiser les obsèques ou le rapatriement", "Démarches administratives", "Capital décès, réversion", "Soutien de la famille, veillée", "Aide financière"]}]$j$::jsonb
 where service_id = 'sante' and motif = 'Deuil';

-- 3b. Le parcours de l'appel : le lieu du décès, et la date de l'inhumation au pays (à l'heure du pays)
insert into public.deuil_questions (cle, etape, ordre, libelle, aide, type, choix, cible, condition, actif) values
  ('j.lieu', 'joindre', 104, 'Où le décès a-t-il eu lieu ?', 'Sans jugement : la réponse choisit les bonnes démarches (acte de décès sur place, consulat, rapatriement ou non).',
     'choix', '[["france", "En France"], ["senegal", "Au Sénégal"], ["autre_pays", "Dans un autre pays"]]'::jsonb, null, null, true),
  ('j.pays', 'joindre', 105, 'Si c’est dans un autre pays : lequel ?', null, 'texte', '[]'::jsonb, null, null, true),
  ('p.inh_pays_lieu', 'priere', 612, 'L’inhumation au pays : où ? (village, cimetière)', null, 'texte', '[]'::jsonb, 'date.inhumation.lieu', 'pays', true),
  ('p.inh_pays_jour', 'priere', 613, 'Quel jour pour l’inhumation au pays ?', null, 'date', '[]'::jsonb, 'date.inhumation.jour', 'pays', true),
  ('p.inh_pays_heure', 'priere', 614, 'À quelle heure (heure du Sénégal) ?', 'L’heure du pays : Paris est en avance d’une heure l’hiver, de deux heures l’été.', 'heure', '[]'::jsonb, 'date.inhumation.heure', 'pays', true)
on conflict (cle) do update set etape = excluded.etape, ordre = excluded.ordre, libelle = excluded.libelle, aide = excluded.aide, type = excluded.type,
  choix = excluded.choix, cible = excluded.cible, condition = excluded.condition, actif = true;

-- 3c. Les tâches du capitaine selon le lieu (seulement les tâches pas encore faites ; jamais une tâche faite n'est retirée)
create or replace function public._deuil_plan_lieu(p_dossier uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil)
declare o deuil_dossiers; etranger boolean; rapat boolean; au_pays boolean;
begin
  select * into o from deuil_dossiers where id = p_dossier;
  if o.id is null then return; end if;
  etranger := o.lieu_deces in ('senegal','autre_pays');
  rapat := _deuil_rapatriement(o.lieu_deces, o.inhumation);
  au_pays := o.inhumation = 'pays';
  -- Décès hors de France : pas d'hôpital ni de mairie d'ici
  if etranger then
    delete from deuil_taches where dossier_id = o.id and modele in ('cap.hopital','cap.mairie') and fait_le is null;
  elsif o.lieu_deces = 'france' then
    insert into deuil_taches (dossier_id, titre, pour, modele, condition, ordre) values
      (o.id, 'Certificat de décès à l’hôpital', 'capitaine', 'cap.hopital', null, 10),
      (o.id, 'Déclaration et certificat de décès à la mairie', 'capitaine', 'cap.mairie', null, 20)
    on conflict (dossier_id, modele) do nothing;
  end if;
  delete from deuil_taches where dossier_id = o.id and fait_le is null and (
       (modele in ('cap.acte_lieu','cap.consulat') and not etranger)
    or (modele = 'cap.rapatriement' and not rapat)
    or (modele in ('cap.date_pays','cap.argent_pays') and not au_pays));
  insert into deuil_taches (dossier_id, titre, pour, modele, condition, ordre)
  select o.id, t.titre, 'capitaine', t.cle, null, t.ordre from (values
    ('cap.acte_lieu',     'Faire établir l’acte de décès là où le décès a eu lieu (état civil ou mairie du lieu)', etranger, 12),
    ('cap.consulat',      'Si besoin, faire transcrire l’acte de décès par le consulat ou l’ambassade (la maison vous aide)', etranger, 22),
    ('cap.rapatriement',  'Rapatriement du corps : appeler l’assurance ou la garantie, puis le service de rapatriement (contacts dans l’annuaire de la maison)', rapat, 45),
    ('cap.date_pays',     'Convenir avec la famille au pays du jour et de l’heure de l’inhumation', au_pays, 72),
    ('cap.argent_pays',   'Faire parvenir à la famille au pays l’argent des funérailles (caisse « rapatriement et accompagnement »)', au_pays, 75)) t(cle, titre, oui, ordre)
  where t.oui
  on conflict (dossier_id, modele) do nothing;
  if au_pays then
    insert into deuil_caisses (dossier_id, but) values (o.id, 'rapatriement') on conflict do nothing;
  end if;
end $$;
revoke all on function public._deuil_plan_lieu(uuid) from public, anon, authenticated;

-- À la création du dossier (déclencheur de la demande) : hôpital et mairie seulement pour un décès en France
create or replace function public._deuil_trg_tache_lieu() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil)
begin
  if new.modele in ('cap.hopital','cap.mairie') and exists (select 1 from deuil_dossiers o where o.id = new.dossier_id and o.lieu_deces in ('senegal','autre_pays')) then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists a1_deuil_tache_lieu on public.deuil_taches;
create trigger a1_deuil_tache_lieu before insert on public.deuil_taches for each row execute function public._deuil_trg_tache_lieu();
revoke all on function public._deuil_trg_tache_lieu() from public, anon, authenticated;

-- Le dossier reprend les réponses de la déclaration (lieu, inhumation, nom) : la famille ne les redit pas
create or replace function public._deuil_trg_dossier_reponses() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil)
declare rep jsonb;
begin
  select reponses into rep from demandes where id = new.demande_id;
  if rep is not null and jsonb_typeof(rep) = 'object' then
    new.lieu_deces := coalesce(new.lieu_deces, _deuil_lieu_lu(rep->>'lieu_deces'));
    new.inhumation := coalesce(new.inhumation, _deuil_inhumation_lue(rep->>'inhumation'));
    new.defunt_nom := coalesce(new.defunt_nom, nullif(left(btrim(coalesce(rep->>'defunt', '')), 160), ''));
  end if;
  return new;
end $$;
drop trigger if exists a0_deuil_reponses on public.deuil_dossiers;
create trigger a0_deuil_reponses before insert on public.deuil_dossiers for each row execute function public._deuil_trg_dossier_reponses();
revoke all on function public._deuil_trg_dossier_reponses() from public, anon, authenticated;

-- Le lieu ou l'inhumation change : les tâches suivent
create or replace function public._deuil_trg_dossier_lieu() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil)
begin
  if tg_op = 'INSERT' or new.lieu_deces is distinct from old.lieu_deces or new.inhumation is distinct from old.inhumation then
    perform _deuil_plan_lieu(new.id);
  end if;
  return null;
end $$;
drop trigger if exists zz_deuil_lieu on public.deuil_dossiers;
create trigger zz_deuil_lieu after insert or update of lieu_deces, inhumation on public.deuil_dossiers for each row execute function public._deuil_trg_dossier_lieu();
revoke all on function public._deuil_trg_dossier_lieu() from public, anon, authenticated;

-- Les réponses du parcours (« Où le décès a-t-il eu lieu ? », le pays, l'heure de l'inhumation au pays) remplissent le dossier
create or replace function public._deuil_trg_reponse_lieu() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil)
begin
  if new.cle = 'j.lieu' and new.reponse in ('france','senegal','autre_pays') then
    update deuil_dossiers set lieu_deces = new.reponse, pays_deces = case when new.reponse = 'autre_pays' then pays_deces end, maj_le = now()
     where id = new.dossier_id and lieu_deces is distinct from new.reponse;
  elsif new.cle = 'j.pays' then
    update deuil_dossiers set pays_deces = nullif(left(btrim(coalesce(new.reponse, '')), 80), ''), maj_le = now() where id = new.dossier_id;
  elsif new.cle = 'p.inh_pays_heure' and new.reponse is not null then
    update deuil_dates set fuseau = 'Africa/Dakar' where dossier_id = new.dossier_id and nature = 'inhumation' and fuseau is distinct from 'Africa/Dakar';
  end if;
  return null;
end $$;
drop trigger if exists zz_deuil_reponse_lieu on public.deuil_reponses;
create trigger zz_deuil_reponse_lieu after insert or update on public.deuil_reponses for each row
  when (new.cle in ('j.lieu','j.pays','p.inh_pays_heure')) execute function public._deuil_trg_reponse_lieu();
revoke all on function public._deuil_trg_reponse_lieu() from public, anon, authenticated;

-- Dossiers ouverts d'avant ce lot : l'inhumation dite à la déclaration est reprise (ex. « Au Sénégal (rapatriement) »)
update public.deuil_dossiers o set inhumation = _deuil_inhumation_lue(d.reponses->>'inhumation')
  from public.demandes d
 where d.id = o.demande_id and o.inhumation is null and o.clos_le is null and jsonb_typeof(d.reponses) = 'object'
   and _deuil_inhumation_lue(d.reponses->>'inhumation') is not null;

-- ---------------------------------------------------------------- 4. Heures : la date saisie à l'heure du lieu
CREATE OR REPLACE FUNCTION public._deuil_quand(x deuil_dates)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (deuil) l'heure saisie à l'heure du lieu le dit : « à 16 h (heure du Sénégal) » ; à Paris, rien ne change
  select nullif(concat_ws(', ',
           nullif(concat(case when x.jour is null then null
                              when x.jour_fin is not null and x.jour_fin > x.jour then 'du ' || _deuil_jour_fr(x.jour) || ' au ' || _deuil_jour_fr(x.jour_fin)
                              else 'le ' || _deuil_jour_fr(x.jour) end,
                         case when x.heure is not null then ' à ' || _deuil_heure_fr(x.heure)
                              || case when x.fuseau is not null and x.fuseau <> 'Europe/Paris' then ' (' || _deuil_tz_heure(x.fuseau) || ')' else '' end end), ''),
           nullif(btrim(coalesce(x.horaires, '')), '')), '');
$function$;

CREATE OR REPLACE FUNCTION public._deuil_dates_json(p_dossier uuid, p_noms boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (deuil) + fuseau (heure du lieu, null = Paris) et la phrase des deux heures pour la personne qui lit
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nature', x.nature, 'libelle', _deuil_libelle_date(x.nature),
      'jour', x.jour, 'jour_fin', x.jour_fin, 'heure', to_char(x.heure, 'HH24:MI'), 'horaires', x.horaires, 'lieu', x.lieu, 'adresse', x.adresse,
      'ville', x.ville, 'note', x.note, 'quand', _deuil_quand(x), 'version', x.version,
      'fuseau', coalesce(x.fuseau, 'Europe/Paris'), 'heures', _deuil_heure_pour(x.jour, x.heure, x.fuseau, _fuseau_de(auth.uid())),
      'presents', (select count(*) from deuil_presences p where p.date_id = x.id),
      'moi_present', exists (select 1 from deuil_presences p where p.date_id = x.id and p.profil_id = auth.uid()),
      'noms', case when p_noms then coalesce((select jsonb_agg(nom_affiche(p.profil_id) order by p.le) from deuil_presences p where p.date_id = x.id), '[]') end)
    order by array_position(array['recueillement','priere','inhumation','depart_corps','arrivee_pays','quarante'], x.nature)), '[]')
  from deuil_dates x where x.dossier_id = p_dossier;
$function$;

CREATE OR REPLACE FUNCTION public.deuil_modifier_date(p_dossier uuid, p_nature text, p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (deuil) + « fuseau » : l'heure est celle du lieu (Europe/Paris, Africa/Dakar…) ; un fuseau inconnu est refusé
declare v uuid; z text;
begin
  if not _deuil_equipe(p_dossier) then raise exception 'Réservé à l’accompagnant et à la direction du pôle Solidarité.'; end if;
  if p_nature not in ('recueillement','priere','inhumation','depart_corps','arrivee_pays','quarante') then raise exception 'Étape du calendrier inconnue.'; end if;
  if p ? 'fuseau' then
    z := nullif(btrim(coalesce(p->>'fuseau', '')), '');
    if z is not null and not exists (select 1 from pg_timezone_names where name = z) then raise exception 'Fuseau horaire inconnu.'; end if;
    if z = 'Europe/Paris' then z := null; end if;
  end if;
  begin
    insert into deuil_dates (dossier_id, nature) values (p_dossier, p_nature) on conflict (dossier_id, nature) do nothing;
    update deuil_dates set
      jour = case when p ? 'jour' then nullif(p->>'jour', '')::date else jour end,
      jour_fin = case when p ? 'jour_fin' then nullif(p->>'jour_fin', '')::date else jour_fin end,
      heure = case when p ? 'heure' then nullif(p->>'heure', '')::time else heure end,
      horaires = case when p ? 'horaires' then nullif(left(btrim(coalesce(p->>'horaires', '')), 200), '') else horaires end,
      lieu = case when p ? 'lieu' then nullif(left(btrim(coalesce(p->>'lieu', '')), 160), '') else lieu end,
      adresse = case when p ? 'adresse' then nullif(left(btrim(coalesce(p->>'adresse', '')), 200), '') else adresse end,
      ville = case when p ? 'ville' then nullif(left(btrim(coalesce(p->>'ville', '')), 120), '') else ville end,
      note = case when p ? 'note' then nullif(left(btrim(coalesce(p->>'note', '')), 300), '') else note end,
      fuseau = case when p ? 'fuseau' then z else fuseau end
     where dossier_id = p_dossier and nature = p_nature returning id into v;
  exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Date ou heure illisible.';
            when check_violation then raise exception 'La date de fin doit suivre la date de début (30 jours au plus).';
  end;
  update deuil_dossiers set avis_statut = 'brouillon'
   where id = p_dossier and avis_statut in ('a_valider','valide','a_corriger') and avis_empreinte is distinct from md5(_deuil_textes(p_dossier)::text);
  return v;
end $function$;

-- agenda_deuil : l'inhumation au pays a sa date ; départ du corps et arrivée seulement s'il y a un rapatriement ; + fuseau et heures
drop function if exists public.agenda_deuil();
CREATE FUNCTION public.agenda_deuil()
 RETURNS TABLE(dossier_id uuid, date_id uuid, defunt_nom text, nature text, libelle text, jour date, jour_fin date, heure text, horaires text, lieu text, adresse text, ville text, pourquoi text, fuseau text, heures text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (deuil)
  select o.id, x.id, o.defunt_nom, x.nature, _deuil_libelle_date(x.nature), x.jour, x.jour_fin, to_char(x.heure, 'HH24:MI'), x.horaires, x.lieu, x.adresse, x.ville,
         case when _deuil_famille(o.id) then 'famille' when exists (select 1 from deuil_presences p where p.date_id = x.id and p.profil_id = auth.uid()) then 'present'
              else 'equipe' end,
         coalesce(x.fuseau, 'Europe/Paris'), _deuil_heure_pour(x.jour, x.heure, x.fuseau, _fuseau_de(auth.uid()))
    from deuil_dossiers o join deuil_dates x on x.dossier_id = o.id join demandes d on d.id = o.demande_id
   where o.clos_le is null and x.jour is not null and coalesce(x.jour_fin, x.jour) >= _auj_paris() - 1
     and not (x.nature in ('depart_corps','arrivee_pays') and not _deuil_rapatriement(o.lieu_deces, o.inhumation) and o.inhumation is not null and o.inhumation <> 'a_decider')
     and (_deuil_famille(o.id) or traite_demande(d.id)
          or (o.avis_statut = 'diffuse' and exists (select 1 from deuil_presences p where p.date_id = x.id and p.profil_id = auth.uid())))
   order by x.jour, x.heure nulls first;
$function$;
revoke all on function public.agenda_deuil() from public, anon;
grant execute on function public.agenda_deuil() to authenticated;

-- ---------------------------------------------------------------- 5. L'étape réelle du deuil
create or replace function public._deuil_etape(p_dossier uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (deuil) premier_appel → a_confier → organisation → ceremonies → quarante → apres → clos
declare o deuil_dossiers; d demandes; premier date; dernier date; q date;
begin
  select * into o from deuil_dossiers where id = p_dossier;
  if o.id is null then return null; end if;
  select * into d from demandes where id = o.demande_id;
  if o.clos_le is not null or d.statut = 'close' then return 'clos'; end if;
  if not exists (select 1 from permanence_appels a where a.demande_id = d.id and a.joint) then return 'premier_appel'; end if;
  if d.referent_id is null then return 'a_confier'; end if;
  select min(x.jour), max(coalesce(x.jour_fin, x.jour)) into premier, dernier from deuil_dates x
   where x.dossier_id = o.id and x.nature <> 'quarante' and x.jour is not null;
  select x.jour into q from deuil_dates x where x.dossier_id = o.id and x.nature = 'quarante';
  if q is not null and q < _auj_paris() then return 'apres'; end if;
  if dernier is not null and dernier < _auj_paris() then return 'quarante'; end if;
  if premier is not null and premier <= _auj_paris() then return 'ceremonies'; end if;
  return 'organisation';
end $$;
create or replace function public._deuil_etape_libelle(e text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case e when 'premier_appel' then 'Joindre la famille' when 'a_confier' then 'Nommer un accompagnant'
                when 'organisation' then 'Préparer le recueillement et les funérailles' when 'ceremonies' then 'Recueillement et funérailles'
                when 'quarante' then 'Vers les 40 jours' when 'apres' then 'Après les 40 jours : bilan et clôture' when 'clos' then 'Dossier clos' end $$;
revoke all on function public._deuil_etape(uuid), public._deuil_etape_libelle(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 6. Le suivi d'un deuil côté équipe (permanence comprise)
create or replace function public.deuil_suivi(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (deuil) Qui suit ce deuil, l'étape, les appels, prendre / confier, le lieu, le Village. Accompagnant et direction : tout ;
-- équipe Solidarité, permanence décès, présidence : l'étape, les appels et qui suit (jamais la demande ni les échanges).
declare o deuil_dossiers; d demandes; v_equipe boolean; v_pole boolean; v_perm boolean; v_pres boolean; v_dir boolean; ouvert boolean;
        dernier permanence_appels; z text; acc demande_accords; e text;
begin
  select * into o from deuil_dossiers where id = p_id or demande_id = p_id limit 1;
  if o.id is null then
    select * into d from demandes where id = p_id;
    if d.id is null or not _est_deuil(d) then return null; end if;
  else
    select * into d from demandes where id = o.demande_id;
  end if;
  v_equipe := traite_demande(d.id); v_pole := est_equipe_pole('solidarite'); v_perm := _est_permanence(); v_pres := est_presidence();
  v_dir := dirige_le_pole('solidarite');
  if not (v_equipe or v_pole or v_perm or v_pres) then return null; end if;
  -- E4 : la famille (auteur du signalement, proches qui le suivent) a son espace, jamais le suivi côté équipe
  if auth.uid() = any(_famille_demande(d.id)) then return null; end if;
  ouvert := d.statut not in ('resolue','close') and o.clos_le is null;
  select * into dernier from permanence_appels a where a.demande_id = d.id order by a.appele_le desc limit 1;
  z := _fuseau_de(d.auteur_id);
  select * into acc from demande_accords a where a.demande_id = d.id and a.objet = 'prevenir_village' and a.retire_le is null order by a.donne_le desc limit 1;
  e := case when o.id is null then case when exists (select 1 from permanence_appels a where a.demande_id = d.id and a.joint) then
                                         case when d.referent_id is null then 'a_confier' else 'organisation' end else 'premier_appel' end
            else _deuil_etape(o.id) end;
  return jsonb_build_object(
    'dossier_id', o.id, 'demande_id', d.id, 'numero', d.numero, 'statut', d.statut, 'ouvert', ouvert,
    'etape', e, 'etape_libelle', _deuil_etape_libelle(e),
    'role', case when v_equipe then 'equipe' when v_perm then 'permanence' when v_pole then 'pole' else 'presidence' end,
    'famille', jsonb_build_object('prenom', _bo_prenom(d.auteur_id), 'fuseau', z, 'heure_locale', case when z <> 'Europe/Paris' then _deuil_tz_a(z) end),
    'accompagnant', case when d.referent_id is not null then jsonb_build_object('id', d.referent_id, 'nom', nom_affiche(d.referent_id), 'moi', d.referent_id = auth.uid()) end,
    'peut_prendre', ouvert and v_pole and d.auteur_id is distinct from auth.uid() and d.referent_id is distinct from auth.uid() and (d.referent_id is null or v_dir),
    'peut_confier', ouvert and (v_dir or ((v_perm or v_pres) and d.referent_id is null)),
    'peut_noter_appel', ouvert and (v_perm or v_equipe or v_pole),
    -- E0 : « sans geste de l'accompagnant depuis… » (famille jointe, avant la fin des funérailles), pour tous ceux qui voient le suivi
    'sans_geste', case when ouvert then (select jsonb_build_object('depuis', x->'depuis', 'jamais', x->'jamais', 'duree', x->'duree', 'palier', x->'palier')
                                           from _deuil_sans_geste(d.id) x where (x->>'palier')::int > 0) end,
    'candidats', case when ouvert and (v_dir or ((v_perm or v_pres) and d.referent_id is null)) then
                   (select coalesce(jsonb_agg(c), '[]') from jsonb_array_elements(_deuil_candidats()) c where (c->>'id')::uuid is distinct from d.auteur_id) end,
    'appels', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'le', a.appele_le, 'par', _bo_prenom(a.profil_id), 'moi', a.profil_id = auth.uid(),
                    'issue', a.issue, 'rappeler_le', a.rappeler_le,
                    -- E2 : texte libre (peut dire une cause) : son auteur, l'accompagnant et la direction Solidarité ; jamais la permanence
                    -- ni la présidence (« la permanence ne lit rien du dossier »)
                    'note', case when v_equipe or a.profil_id = auth.uid() then a.note end) order by a.appele_le desc)
                  from (select * from permanence_appels where demande_id = d.id order by appele_le desc limit 10) a), '[]'),
    'joint', exists (select 1 from permanence_appels a where a.demande_id = d.id and a.joint),
    'prochain_rappel', case when dernier.issue = 'rappeler' then dernier.rappeler_le end,
    'lieu_deces', o.lieu_deces, 'pays_deces', o.pays_deces, 'inhumation', o.inhumation,
    'rapatriement', case when o.id is not null then _deuil_rapatriement(o.lieu_deces, o.inhumation) end,
    'village', case when o.id is not null then jsonb_build_object('nom', _deuil_village(o.id), 'accord', acc.id is not null,
                 'accord_moyen', acc.moyen, 'prevenu_le', o.village_prevenu_le,
                 'pole', exists (select 1 from pole_membres m where m.pole_id = 'village' and m.fonction <> 'jeune_releve' and _profil_actif(m.profil_id)),
                 'peut_prevenir', ouvert and v_equipe and o.village_prevenu_le is null) end);
end $$;
revoke all on function public.deuil_suivi(uuid) from public, anon;
grant execute on function public.deuil_suivi(uuid) to authenticated;

-- ---------------------------------------------------------------- 7. Prendre / confier un deuil
create or replace function public._deuil_nommer(d demandes, p_profil uuid, p_prise boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil) commun à deuil_prendre et deuil_confier : même effet que prendre_demande / confier_demande, priorité deuil
declare v_taches jsonb; o deuil_dossiers; avertis uuid[];
begin
  select * into o from deuil_dossiers where demande_id = d.id;
  if p_prise and d.referent_id is distinct from p_profil then
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'responsable_id', a.responsable_id, 'echeance', a.echeance)), '[]') into v_taches
      from accompagnement a where a.demande_id = d.id and a.etat in ('propose','si_besoin') and a.type <> 'relais'
       and (a.responsable_id is null or a.echeance is null);
    insert into prises_demande (demande_id, par, ancien_referent, ancien_statut, taches) values (d.id, auth.uid(), d.referent_id, d.statut, v_taches);
  end if;
  -- E1 : ce qui devient faux quand quelqu'un suit le deuil : « à confier », « sans geste » de l'ancien, son « deuil confié » non lu
  perform _deuil_perimer(array['deuil:' || d.id || ':a_confier:', 'deuil:' || d.id || ':appel:joint:', 'deuil:' || d.id || ':sans_geste:']);
  if d.referent_id is not null and d.referent_id is distinct from p_profil then
    perform _deuil_perimer(array['demande:' || d.id || ':confiee:' || d.referent_id], array[d.referent_id]);
  end if;
  -- chez la personne nommée, « Demande confiée à … / Vous ne suivez plus » (non lu) devient faux
  perform _deuil_perimer(array['referent-change:' || d.id || ':'], array[p_profil]);
  -- un deuil confié de nouveau à la même personne sonne de nouveau : l'ancienne notification garde sa place, sous une autre clé
  update notifications set cle = cle || ':' || id where profil_id = p_profil and cle = 'demande:' || d.id || ':confiee:' || p_profil;
  -- L'accompagnant nommé : notification urgente avec le lien du dossier (même clé que l'avis générique, qui ne part donc pas en double)
  if p_profil is distinct from auth.uid() then
    perform notifier(array[p_profil], 'deuil.confie', coalesce(d.numero || ' · ', '') || 'Un deuil vous est confié : appelez la famille',
      'Le dossier de deuil vous attend : l’étape, les appels déjà passés et les tâches.', '/admin#deuil/' || d.id,
      'demande:' || d.id || ':confiee:' || p_profil, 2::smallint, false);
  end if;
  -- La permanence ou la présidence qui confie n'est pas la direction du pôle : le contrôle du référent est fait ici (deuil_confier)
  if not dirige_le_pole('solidarite') and p_profil is distinct from auth.uid() then perform set_config('dk.systeme', '1', true); end if;
  update demandes set referent_id = p_profil, statut = case when statut = 'nouvelle' then 'prise_en_charge' else statut end where id = d.id;
  perform set_config('dk.systeme', '0', true);
  update accompagnement a set responsable_id = case when p_prise then coalesce(a.responsable_id, p_profil) else p_profil end,
         echeance = coalesce(a.echeance, _bo_echeance_defaut(a.id))
   where a.demande_id = d.id and a.etat in ('propose','si_besoin') and a.type <> 'relais'
     and (p_prise or a.responsable_id is null or a.responsable_id = auth.uid() or a.responsable_id = d.referent_id);
  if o.id is not null then
    perform _deuil_journal(case when p_prise then 'deuil : pris par ' || coalesce(_bo_prenom(p_profil), 'un membre')
                                else 'deuil : confié à ' || coalesce(_bo_prenom(p_profil), 'un membre') end, o.id,
                           jsonb_build_object('au_titre', case when dirige_le_pole('solidarite') then 'direction du pôle' when _est_permanence() then 'permanence décès'
                                                               when est_presidence() then 'présidence' else 'équipe du pôle' end));
  end if;
  -- La permanence et la direction savent qui suit (personne ne rappelle la famille pour rien)
  -- E1 : « suivi par Aïssatou » puis « suivi par Pape » : le second remplace le premier (non lu), jamais « (2) »
  avertis := array(select distinct x from unnest(_permanence_deces() || destinataires_pole('solidarite', true)) x where x is distinct from p_profil);
  perform _deuil_notifier(avertis, 'deuil.suivi', coalesce(d.numero || ' · ', '') || 'Le deuil est suivi par ' || coalesce(_bo_prenom(p_profil), 'un membre du pôle'),
    null, '/admin#deuil/' || d.id, 'deuil:' || d.id || ':suivi:' || p_profil || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    1::smallint, 'deuil:' || d.id || ':suivi:');
end $$;
revoke all on function public._deuil_nommer(demandes, uuid, boolean) from public, anon, authenticated;

create or replace function public.deuil_prendre(p_demande uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil) « Je prends ce deuil » : tout membre du pôle Solidarité, quand personne ne le suit (la direction, à tout moment)
declare d demandes;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null or not _est_deuil(d) then raise exception 'Deuil introuvable.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Ce deuil est terminé.'; end if;
  if not est_equipe_pole('solidarite') then raise exception 'Un deuil est suivi par le pôle Solidarité. La permanence décès peut le confier.'; end if;
  if d.auteur_id = auth.uid() then raise exception 'C’est votre propre deuil : la maison vous accompagne, elle ne vous le confie pas.'; end if;
  if d.referent_id = auth.uid() then return deuil_suivi(p_demande); end if;
  if d.referent_id is not null and not dirige_le_pole('solidarite') then
    raise exception 'Ce deuil est déjà suivi par %. Demandez à la direction du pôle de vous le confier.', coalesce(_bo_prenom(d.referent_id), 'quelqu''un');
  end if;
  perform _deuil_nommer(d, auth.uid(), true);
  return deuil_suivi(p_demande);
end $$;
revoke all on function public.deuil_prendre(uuid) from public, anon;
grant execute on function public.deuil_prendre(uuid) to authenticated;

create or replace function public.deuil_confier(p_demande uuid, p_profil uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil) « Confier à… » : la direction Solidarité à tout moment ; la permanence décès ou la présidence quand personne ne le suit.
-- Toujours à un membre du pôle Solidarité (jamais à la famille elle-même). Celui qui confie ne lit pas la demande pour autant.
declare d demandes; v_dir boolean := dirige_le_pole('solidarite');
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null or not _est_deuil(d) then raise exception 'Deuil introuvable.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Ce deuil est terminé.'; end if;
  if not (v_dir or _est_permanence() or est_presidence()) then
    raise exception 'Réservé à la direction du pôle Solidarité, à la permanence décès et à la présidence.'; end if;
  if d.referent_id is not null and not v_dir then
    raise exception 'Ce deuil est déjà suivi par %. Seule la direction du pôle Solidarité le confie à quelqu''un d''autre.', coalesce(_bo_prenom(d.referent_id), 'quelqu''un');
  end if;
  if p_profil is null or not exists (select 1 from pole_membres m where m.profil_id = p_profil and m.pole_id = 'solidarite' and m.fonction <> 'jeune_releve')
     or not _profil_actif(p_profil) then
    raise exception 'Un deuil se confie à un membre du pôle Solidarité (responsable, adjoint ou chargé de mission).'; end if;
  if p_profil = d.auteur_id then raise exception 'La personne en deuil ne peut pas suivre son propre deuil.'; end if;
  if p_profil = d.referent_id then return deuil_suivi(p_demande); end if;
  perform _deuil_nommer(d, p_profil, p_profil = auth.uid());
  return deuil_suivi(p_demande);
end $$;
revoke all on function public.deuil_confier(uuid, uuid) from public, anon;
grant execute on function public.deuil_confier(uuid, uuid) to authenticated;

-- « Annuler » dans les 10 minutes : annuler_prise répond par la fiche de la demande, qu'un chargé ne lit plus une fois le deuil
-- rendu (santé) ; même règle ici, réponse par le suivi du deuil (l'étape et qui suit, jamais la demande)
create or replace function public.deuil_annuler_prise(p_demande uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil)
declare d demandes; p prises_demande; t jsonb;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null or not _est_deuil(d) then raise exception 'Deuil introuvable.'; end if;
  select * into p from prises_demande where demande_id = p_demande and par = auth.uid() and annulee_le is null order by le desc limit 1;
  if p.id is null or d.referent_id is distinct from auth.uid() or p.le < now() - interval '10 minutes' then
    raise exception 'Trop tard pour annuler : confiez plutôt le deuil à quelqu''un d''autre.'; end if;
  if exists (select 1 from points_suivi where demande_id = p_demande and le >= p.le)
     or exists (select 1 from demande_messages m where m.demande_id = p_demande and m.created_at >= p.le and m.auteur_id = auth.uid())
     or exists (select 1 from accompagnement a where a.demande_id = p_demande and a.fait_le >= p.le)
     or exists (select 1 from permanence_appels a where a.demande_id = p_demande and a.appele_le >= p.le and a.profil_id = auth.uid()) then
    raise exception 'Vous avez déjà commencé : confiez plutôt le deuil à quelqu''un d''autre.'; end if;
  perform set_config('dk.systeme', '1', true);
  update demandes set referent_id = p.ancien_referent,
         statut = case when statut = 'prise_en_charge' and p.ancien_statut = 'nouvelle' then 'nouvelle' else statut end
   where id = p_demande;
  perform set_config('dk.systeme', '0', true);
  for t in select * from jsonb_array_elements(p.taches) loop
    update accompagnement set responsable_id = nullif(t->>'responsable_id', '')::uuid, echeance = nullif(t->>'echeance', '')::timestamptz
     where id = (t->>'id')::uuid and responsable_id = auth.uid() and etat in ('propose','si_besoin');
  end loop;
  delete from demande_journal where demande_id = p_demande and type in ('prise','confiee') and le >= p.le
     and cle like 'referent:' || auth.uid() || ':%';
  update prises_demande set annulee_le = now() where id = p.id;
  if exists (select 1 from deuil_dossiers o where o.demande_id = d.id) then
    perform _deuil_journal('deuil : prise annulée par ' || coalesce(_bo_prenom(auth.uid()), 'un membre'),
                           (select o.id from deuil_dossiers o where o.demande_id = d.id), '{}'::jsonb);
  end if;
  -- E3 : l'annulation est dite à la permanence, à la direction et à l'accompagnant redevenu titulaire ; leurs messages périmés partent
  -- (« suivi par <moi> », et chez l'ancien accompagnant « Demande confiée à <moi> »)
  perform _deuil_perimer(array['deuil:' || d.id || ':suivi:' || auth.uid() || ':']);
  if p.ancien_referent is not null then
    -- (l'avis générique « Une demande confidentielle vous est confiée », reparti au retour, ferait double emploi)
    perform _deuil_perimer(array['referent-change:' || d.id || ':', 'demande:' || d.id || ':confiee:' || p.ancien_referent], array[p.ancien_referent]);
    perform _deuil_notifier(array[p.ancien_referent], 'deuil.suivi',
      coalesce(d.numero || ' · ', '') || 'Vous suivez de nouveau ce deuil (' || coalesce(_bo_prenom(auth.uid()), 'la direction') || ' a annulé sa prise)',
      'Rien n’a changé pour la famille : vous restez son accompagnant.', '/admin#deuil/' || d.id,
      'deuil:' || d.id || ':suivi:' || p.ancien_referent || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
      2::smallint, 'deuil:' || d.id || ':suivi:');
  end if;
  perform _deuil_notifier(array(select distinct x from unnest(_permanence_deces() || destinataires_pole('solidarite', true)) x
                                 where x is distinct from p.ancien_referent),
    'deuil.suivi', coalesce(d.numero || ' · ', '') || case when p.ancien_referent is null
         then coalesce(_bo_prenom(auth.uid()), 'Un membre') || ' a annulé sa prise : le deuil n’a plus d’accompagnant'
         else 'Prise annulée : le deuil est de nouveau suivi par ' || coalesce(_bo_prenom(p.ancien_referent), 'son accompagnant') end,
    null, '/admin#deuil/' || d.id, 'deuil:' || d.id || ':suivi:annule:' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    2::smallint, 'deuil:' || d.id || ':suivi:');
  return deuil_suivi(p_demande);
end $$;
revoke all on function public.deuil_annuler_prise(uuid) from public, anon;
grant execute on function public.deuil_annuler_prise(uuid) to authenticated;

-- Les deuils ouverts à prendre ou à confier (écran « Deuils » de l'équipe) : pôle Solidarité, permanence décès, présidence.
-- Ni le nom du défunt ni la demande : le numéro, depuis quand, l'étape, qui suit, le dernier appel.
create or replace function public.deuils_a_suivre() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (deuil)
begin
  if not (est_equipe_pole('solidarite') or _est_permanence() or est_presidence()) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by (x->>'sans_accompagnant')::boolean desc, (x->'sans_geste') is not null desc, x->>'signale_le' desc) from (
    select jsonb_build_object('demande_id', d.id, 'numero', d.numero, 'signale_le', d.created_at,
             'etape', e.etape, 'etape_libelle', _deuil_etape_libelle(e.etape),
             'sans_accompagnant', d.referent_id is null, 'accompagnant', _bo_prenom(d.referent_id), 'moi', d.referent_id = auth.uid(),
             -- E0 : « Pape n'a encore rien noté (18 h) » se voit dans la liste
             'sans_geste', (select jsonb_build_object('duree', g->'duree', 'jamais', g->'jamais', 'palier', g->'palier')
                              from _deuil_sans_geste(d.id) g where (g->>'palier')::int > 0),
             'dernier_appel', (select jsonb_build_object('le', a.appele_le, 'issue', a.issue, 'rappeler_le', a.rappeler_le)
                                 from permanence_appels a where a.demande_id = d.id order by a.appele_le desc limit 1)) x
      from demandes d left join deuil_dossiers o on o.demande_id = d.id
      cross join lateral (select case when o.id is not null then _deuil_etape(o.id)
                                      when exists (select 1 from permanence_appels a where a.demande_id = d.id and a.joint)
                                        then case when d.referent_id is null then 'a_confier' else 'organisation' end
                                      else 'premier_appel' end as etape) e
     where _est_deuil(d) and d.statut not in ('resolue','close') and o.clos_le is null
       and d.created_at > now() - interval '120 days' and d.auteur_id is distinct from auth.uid()
     limit 60) t), '[]'::jsonb);
end $$;
revoke all on function public.deuils_a_suivre() from public, anon;
grant execute on function public.deuils_a_suivre() to authenticated;

-- ---------------------------------------------------------------- 8. Compte rendu d'appel en 3 touches
create or replace function public.noter_appel_deuil(p_demande uuid, p_issue text, p_rappeler_le timestamptz default null, p_note text default null, p_lieu text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil) jointe / pas jointe / rappeler à… ; + le lieu du décès s'il vient d'être dit ; + une phrase (280 signes, interne)
declare d demandes; o deuil_dossiers; v_note text := nullif(left(btrim(coalesce(p_note, '')), 280), ''); a permanence_appels;
        h text := _deuil_heure_fr((now() at time zone 'Europe/Paris')::time); qui text := coalesce(_bo_prenom(auth.uid()), 'La maison');
        equipe uuid[]; prefixe text; x uuid;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_deuil(d) then raise exception 'Deuil introuvable.'; end if;
  if not (_est_permanence() or traite_demande(d.id) or est_equipe_pole('solidarite')) then
    raise exception 'Réservé à la permanence décès et au pôle Solidarité.'; end if;
  -- E4 : la famille ne note pas d'appel sur son propre deuil (« famille jointe » arrêterait les relances)
  if auth.uid() = any(_famille_demande(d.id)) then
    raise exception 'C’est votre propre deuil : la permanence et le pôle Solidarité notent les appels, pas la famille.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Ce deuil est terminé.'; end if;
  if p_issue not in ('joint','pas_joint','rappeler') then raise exception 'Choisissez : famille jointe, pas de réponse, ou à rappeler.'; end if;
  if p_issue = 'rappeler' and (p_rappeler_le is null or p_rappeler_le < now() + interval '4 minutes' or p_rappeler_le > now() + interval '48 hours') then
    raise exception 'Choisissez l’heure du rappel : dans les 48 heures qui viennent.'; end if;
  if p_lieu is not null and p_lieu not in ('france','senegal','autre_pays') then raise exception 'Lieu du décès inconnu.'; end if;
  -- clock_timestamp : deux appels notés dans la même transaction restent dans l'ordre (le « dernier appel » est le bon)
  insert into permanence_appels (demande_id, profil_id, joint, issue, rappeler_le, note, appele_le)
  values (d.id, auth.uid(), p_issue = 'joint', p_issue, case when p_issue = 'rappeler' then p_rappeler_le end, v_note, clock_timestamp()) returning * into a;
  select * into o from deuil_dossiers where demande_id = d.id;
  if o.id is not null and p_lieu is not null then
    insert into deuil_reponses (dossier_id, cle, coche, reponse, par, le) values (o.id, 'j.lieu', true, p_lieu, auth.uid(), now())
    on conflict (dossier_id, cle) do update set coche = true, reponse = excluded.reponse, par = excluded.par, le = now();
  end if;
  prefixe := case when _est_permanence() and not traite_demande(d.id) then 'Permanence décès : ' else 'Appel à la famille : ' end;
  perform set_config('dk.systeme', '1', true);
  insert into demande_messages (demande_id, contenu, interne)
  values (d.id, prefixe || case p_issue when 'joint' then 'famille appelée et jointe.' when 'pas_joint' then 'appel sans réponse, à rappeler.'
                                else 'rappel convenu ' || _deuil_moment_pour(p_rappeler_le, 'Europe/Paris') || '.' end
                || case when p_lieu is not null then E'\nLieu du décès : ' || case p_lieu when 'france' then 'en France' when 'senegal' then 'au Sénégal' else 'dans un autre pays' end || '.' else '' end
                || coalesce(E'\n' || v_note, ''), true);
  perform set_config('dk.systeme', '0', true);
  if o.id is not null then
    perform _deuil_tracer(o.id, 'appel', 'Appel à la famille par ' || qui || ' : ' || case p_issue when 'joint' then 'jointe' when 'pas_joint' then 'pas de réponse'
                                       else 'à rappeler ' || _deuil_moment_pour(p_rappeler_le, 'Europe/Paris') end || '.');
  end if;
  -- E1 : ce que cet appel rend faux disparaît des notifications non lues (jamais « (2) ») :
  --   famille jointe → les essais, les rappels promis, les relances « pas jointe » et « rappel pas noté », et côté famille « a essayé de
  --   vous joindre » / « vous rappelle à … » (elle était au téléphone) ; un essai ou un nouveau rappel → l'ancien rappel promis ;
  --   un geste de l'accompagnant → ses relances « sans geste ».
  perform _deuil_perimer(case when p_issue = 'joint'
      then array['deuil:' || d.id || ':appel:pas_joint:', 'deuil:' || d.id || ':appel:rappeler:', 'deuil:' || d.id || ':palier:',
                 'deuil:' || d.id || ':rappel:', 'deuil:' || d.id || ':famille:']
      else array['deuil:' || d.id || ':appel:rappeler:', 'deuil:' || d.id || ':rappel:', 'deuil:' || d.id || ':famille:rappeler:'] end
    || case when d.referent_id = auth.uid() then array['deuil:' || d.id || ':sans_geste:'] else '{}'::text[] end);
  -- L'équipe : « famille jointe » prévient vraiment la direction Solidarité (promesse de l'écran) ; un essai ou un rappel, la permanence et l'accompagnant
  equipe := _permanence_deces() || coalesce(array[d.referent_id], '{}')
            || case when p_issue = 'joint' then destinataires_pole('solidarite', true) else '{}'::uuid[] end;
  perform notifier(array(select distinct x2 from unnest(equipe) x2), 'deuil.appel',
    coalesce(d.numero || ' · ', '') || case p_issue
      when 'joint' then 'Famille jointe par ' || qui || ' à ' || h || case when d.referent_id is null then ' : à confier à un accompagnant' else '' end
      when 'pas_joint' then 'Appel sans réponse à ' || h || ' (' || qui || ')'
      else 'Rappel de la famille prévu ' || _deuil_moment_pour(p_rappeler_le, 'Europe/Paris') || ' (' || qui || ')' end,
    null, '/admin#deuil/' || d.id, 'deuil:' || d.id || ':appel:' || p_issue || ':' || a.id, 2::smallint, false);
  -- La famille : « La maison a essayé de vous joindre », « La maison vous rappelle … » (rien après un appel abouti : elle était au téléphone)
  if p_issue <> 'joint' then
    foreach x in array _famille_demande(d.id) loop
      -- deux types : un essai puis un rappel convenu ne se regroupent pas sous le titre « a essayé de vous joindre (2) »
      perform notifier(array[x], case when p_issue = 'pas_joint' then 'deuil.appel_famille' else 'deuil.rappel_famille' end,
        case when p_issue = 'pas_joint' then 'La maison a essayé de vous joindre'
             else left('La maison vous rappelle ' || _deuil_moment_pour(p_rappeler_le, _fuseau_de(x)), 120) end,
        case when p_issue = 'pas_joint' then 'Appel ' || _deuil_moment_pour(now(), _fuseau_de(x)) || '. Elle vous rappelle bientôt. Le numéro de la maison est dans votre espace, de jour comme de nuit.'
             else 'Gardez votre téléphone près de vous. Le numéro de la maison est dans votre espace.' end,
        _url_famille_demande(d.id), 'deuil:' || d.id || ':famille:' || p_issue || ':' || a.id, 2::smallint, false);
    end loop;
  end if;
  return deuil_suivi(d.id);
end $$;
revoke all on function public.noter_appel_deuil(uuid, text, timestamptz, text, text) from public, anon;
grant execute on function public.noter_appel_deuil(uuid, text, timestamptz, text, text) to authenticated;

-- L'ancien écran (Ma journée, « Famille jointe / Pas de réponse ») passe par la même fonction : la direction est prévenue
CREATE OR REPLACE FUNCTION public.permanence_noter_appel(p_demande uuid, p_joint boolean DEFAULT true, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (deuil) même effet que noter_appel_deuil (jointe / pas jointe)
begin
  perform noter_appel_deuil(p_demande, case when coalesce(p_joint, true) then 'joint' else 'pas_joint' end, null, p_note, null);
end $function$;

-- La famille : qui l'a appelée, quand, et quand on la rappelle (heure de Paris et heure de chez elle)
create or replace function public.deuil_appels_famille(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (deuil)
declare d demandes; o deuil_dossiers; dernier permanence_appels; acc demande_accords; z text := _fuseau_de(auth.uid());
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_deuil(d) then return null; end if;
  select * into o from deuil_dossiers where demande_id = d.id;
  if not (auth.uid() = d.auteur_id or (o.id is not null and _deuil_famille(o.id))) then return null; end if;
  select * into dernier from permanence_appels a where a.demande_id = d.id order by a.appele_le desc limit 1;
  select * into acc from demande_accords a where a.demande_id = d.id and a.objet = 'prevenir_village' and a.retire_le is null order by a.donne_le desc limit 1;
  return jsonb_build_object('dossier_id', o.id, 'fuseau', z,
    'appels', coalesce((select jsonb_agg(jsonb_build_object('le', a.appele_le, 'par', _bo_prenom(a.profil_id), 'issue', a.issue, 'rappeler_le', a.rappeler_le,
                    'phrase', case when a.issue = 'joint' then coalesce(_bo_prenom(a.profil_id), 'La maison') || ', de la maison, vous a appelé ' || _deuil_moment_pour(a.appele_le, z)
                                           when a.issue = 'pas_joint' then 'La maison a essayé de vous joindre ' || _deuil_moment_pour(a.appele_le, z)
                                           -- une promesse remplacée ou passée se lit au passé (jamais deux « vous rappelle » au futur)
                                           when a.id = dernier.id and a.rappeler_le > now() - interval '15 minutes'
                                             then 'Appel convenu : la maison vous rappelle ' || _deuil_moment_pour(a.rappeler_le, z)
                                           else 'La maison avait prévu de vous rappeler ' || _deuil_moment_pour(a.rappeler_le, z) end) order by a.appele_le desc)
                  from (select * from permanence_appels where demande_id = d.id order by appele_le desc limit 5) a), '[]'),
    'joint', exists (select 1 from permanence_appels a where a.demande_id = d.id and a.joint),
    'prochain_rappel', case when dernier.issue = 'rappeler' and dernier.rappeler_le > now() - interval '15 minutes' then dernier.rappeler_le end,
    'prochain_rappel_phrase', case when dernier.issue = 'rappeler' and dernier.rappeler_le > now() - interval '15 minutes'
                                   then 'La maison vous rappelle ' || _deuil_moment_pour(dernier.rappeler_le, z) || '.' end,
    'accompagnant', case when d.referent_id is not null then _bo_prenom(d.referent_id) end,
    'village', case when o.id is not null then jsonb_build_object('nom', _deuil_village(o.id), 'accord', acc.id is not null, 'prevenu_le', o.village_prevenu_le,
                 'possible', o.clos_le is null and o.village_prevenu_le is null and _deuil_village(o.id) is not null
                             and exists (select 1 from pole_membres m where m.pole_id = 'village' and m.fonction <> 'jeune_releve' and _profil_actif(m.profil_id))) end);
end $$;
revoke all on function public.deuil_appels_famille(uuid) from public, anon;
grant execute on function public.deuil_appels_famille(uuid) to authenticated;

-- ---------------------------------------------------------------- 9. Prévenir le Village (avec l'accord de la famille, texte fixe)
create or replace function public.deuil_prevenir_village(p_dossier uuid, p_accord_oral boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil) La famille dit oui dans son espace (et cela part), ou l'accompagnant note un « oui » dit au téléphone et envoie.
-- Destinataires : l'équipe du pôle Village & Développement, qui fait le lien avec l'association du village. Une seule fois.
-- Texte fixe : le nom s'il est noté, le village, l'accompagnant à contacter. Jamais de détail médical, jamais la demande.
declare o deuil_dossiers; d demandes; fam boolean; equipe boolean; vil text; dest uuid[]; acc demande_accords; n int;
begin
  select * into o from deuil_dossiers where id = p_dossier for update;
  if o.id is null then raise exception 'Deuil introuvable.'; end if;
  select * into d from demandes where id = o.demande_id;
  fam := _deuil_famille(o.id); equipe := _deuil_equipe(o.id);
  if not (fam or equipe) then raise exception 'Réservé à la famille et à son accompagnant.'; end if;
  if o.clos_le is not null then raise exception 'Ce dossier est clos.'; end if;
  if o.village_prevenu_le is not null then
    raise exception 'Le Village a déjà été prévenu le %.', _deuil_jour_fr((o.village_prevenu_le at time zone 'Europe/Paris')::date); end if;
  vil := _deuil_village(o.id);
  if vil is null then raise exception 'Le village n’est pas encore noté : l’accompagnant le notera avec la famille.'; end if;
  dest := array(select m.profil_id from pole_membres m where m.pole_id = 'village' and m.fonction <> 'jeune_releve' and _profil_actif(m.profil_id)
                 and m.profil_id is distinct from d.auteur_id);
  if cardinality(dest) = 0 then raise exception 'Le pôle Village n’a personne en poste : prévenez le village par téléphone.'; end if;
  select * into acc from demande_accords a where a.demande_id = d.id and a.objet = 'prevenir_village' and a.retire_le is null order by a.donne_le desc limit 1;
  if acc.id is null then
    if not fam and not coalesce(p_accord_oral, false) then
      raise exception 'Il faut l’accord de la famille : demandez-le, puis cochez « La famille a dit oui ».'; end if;
    insert into demande_accords (demande_id, objet, precision, moyen, note_par)
    values (d.id, 'prevenir_village', left('Prévenir le Village : ' || vil, 120), case when fam then 'espace' else 'appel' end, auth.uid());
  end if;
  n := notifier(dest, 'deuil.village', left('Deuil dans une famille de ' || vil, 120),
    'Diémé Kunda vous prévient, avec l’accord de la famille : ' || coalesce(_deuil_nom_sur(o.defunt_nom) || ', de ' || vil || ',', 'une personne de ' || vil)
    || ' nous a quittés. Pour soutenir la famille, voyez avec ' || coalesce(_bo_prenom(d.referent_id) || ' (pôle Solidarité)', 'le pôle Solidarité') || '.',
    -- une adresse par deuil : deux deuils signalés au Village le même quart d'heure ne se regroupent pas sous un seul titre
    '/espace?deuil=' || o.id || '#deuil', 'deuil:' || o.id || ':village', 2::smallint, false);
  update deuil_dossiers set village_prevenu_le = now(), village_prevenu_par = auth.uid(), maj_le = now() where id = o.id;
  perform _deuil_journal('deuil : Village prévenu (accord de la famille' || case when fam then ')' else ', donné au téléphone)' end, o.id, jsonb_build_object('destinataires', n));
  if not fam and d.referent_id is distinct from auth.uid() and d.referent_id is not null then
    perform notifier(array[d.referent_id], 'deuil.suivi', coalesce(d.numero || ' · ', '') || 'Le Village a été prévenu', null, '/admin#deuil/' || d.id,
      'deuil:' || d.id || ':village-fait', 1::smallint, false);
  elsif fam and d.referent_id is not null then
    perform notifier(array[d.referent_id], 'deuil.suivi', coalesce(d.numero || ' · ', '') || 'La famille a fait prévenir le Village', null, '/admin#deuil/' || d.id,
      'deuil:' || d.id || ':village-fait', 1::smallint, false);
  end if;
  return jsonb_build_object('ok', true, 'prevenus', n, 'village', vil);
end $$;
revoke all on function public.deuil_prevenir_village(uuid, boolean) from public, anon;
grant execute on function public.deuil_prevenir_village(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- 10. Les relances, par étape réelle du deuil
CREATE OR REPLACE FUNCTION public.relancer_deuils()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (deuil) Les relances ne s'arrêtent plus à « famille jointe » : a. pas jointe (escalade jusqu'au bureau à 6 h), b. jointe sans
-- accompagnant, e. accompagnant sans geste (E0), c. rappel convenu non noté, d. étapes de l'accompagnement (veille des dates, 40 jours,
-- bilan). Après 48 h (a, b) ou le dernier palier (e) : une fois par jour, de jour. La nuit : _deuil_escalade_permise (_deuil_regles).
-- Une relance remplace la précédente du même sujet si elle n'est pas lue (_deuil_notifier) : jamais « (2) », jamais deux fois la même.
declare r record; n int := 0; v_depart timestamptz; perm uuid[] := _permanence_deces(); dir uuid[]; pres uuid[] := _deuil_presidence();
        bur uuid[] := _deuil_bureau(); p int; age interval; essais int; dest uuid[]; dernier permanence_appels; premier_joint timestamptz;
        jour_paris boolean := extract(hour from _dk_maintenant() at time zone 'Europe/Paris') between 8 and 20;
        x record; cap uuid; base date; quand text; e text; g jsonb; sig text; aujourdhui boolean; qui text;
        tranche bigint := floor(extract(epoch from _dk_maintenant()) / (3600 * greatest(coalesce((_deuil_regles()->>'rythme_doux_h')::int, 24), 1)))::bigint;
        url text; pfx text; num text;
        maint timestamptz := _dk_maintenant(); auj date := (_dk_maintenant() at time zone 'Europe/Paris')::date;   -- horloge simulée possible (bac)
begin
  begin
    select nullif(btrim(valeur), '')::timestamptz into v_depart from reglages where cle = 'relances_depart';
  exception when others then v_depart := null;
  end;
  if v_depart is null then return jsonb_build_object('actif', false); end if;
  dir := destinataires_pole('solidarite', true);
  -- a, b, e : tous les deuils ouverts (plus seulement les deux premiers jours)
  for r in select d.* from demandes d
            where d.statut not in ('resolue','close') and _est_deuil(d)
              and d.created_at > greatest(now() - interval '120 days', v_depart)
              and not exists (select 1 from deuil_dossiers o where o.demande_id = d.id and o.clos_le is not null) loop
    url := '/admin#deuil/' || r.id; pfx := 'deuil:' || r.id || ':'; num := coalesce(r.numero || ' · ', '');
    select * into dernier from permanence_appels a where a.demande_id = r.id order by a.appele_le desc limit 1;
    select min(a.appele_le) into premier_joint from permanence_appels a where a.demande_id = r.id and a.joint;
    if premier_joint is null then
      continue when not r.urgente;
      -- a. famille pas encore jointe (en pause pendant un rappel convenu : jusqu'à 2 h après l'heure promise, c. relance d'abord)
      continue when dernier.issue = 'rappeler' and dernier.rappeler_le + interval '2 hours' > now();
      age := now() - r.created_at;
      p := case when age >= interval '6 hours' then 4 when age >= interval '3 hours' then 3 when age >= interval '1 hour' then 2
                when age >= interval '20 minutes' then 1 else 0 end;
      continue when p = 0;
      select count(*) into essais from permanence_appels a where a.demande_id = r.id;
      if age < interval '48 hours' then
        -- jamais jointe : sonne aussi la nuit (règle de nuit)
        continue when not _deuil_escalade_permise(false);
        dest := perm || coalesce(array[r.referent_id], '{}');
        if p >= 2 then dest := dest || dir; end if;
        if p >= 3 then dest := dest || pres; end if;
        if p >= 4 then dest := dest || bur; end if;
        n := n + _deuil_notifier(dest, 'deuil.relance',
          num || case when essais > 0 then essais || ' appel' || case when essais > 1 then 's' else '' end || ' sans réponse : la famille n’est pas encore jointe ('
                                                       || _deuil_duree(age) || ')'
                   else 'Décès signalé il y a ' || _deuil_duree(age) || ' : personne n’a encore rappelé la famille' end,
          null, url, pfx || 'palier:' || p, 2::smallint, pfx || 'palier:');
      elsif jour_paris then
        -- au-delà de 48 h : une fois par jour, de jour (permanence, accompagnant, direction, présidence)
        n := n + _deuil_notifier(perm || coalesce(array[r.referent_id], '{}') || dir || pres, 'deuil.relance',
          num || 'Décès signalé il y a ' || _deuil_duree(age) || ' : la famille n’est toujours pas jointe'
              || case when essais > 0 then ' (' || essais || ' appel' || case when essais > 1 then 's' else '' end || ' sans réponse)' else '' end,
          'Appelez la famille, ou notez « à rappeler » avec l’heure convenue.', url, pfx || 'palier:doux:' || tranche, 2::smallint, pfx || 'palier:');
      end if;
    elsif r.referent_id is null then
      -- b. famille jointe, personne ne suit le deuil : la nuit, attend 7 h (règle de nuit)
      continue when not _deuil_escalade_permise(true);
      age := now() - premier_joint;
      p := case when age >= interval '6 hours' then 3 when age >= interval '3 hours' then 2 when age >= interval '1 hour' then 1 else 0 end;
      continue when p = 0;
      if age < interval '48 hours' then
        dest := perm || dir;
        if p >= 2 then dest := dest || pres; end if;
        if p >= 3 then dest := dest || bur; end if;
        n := n + _deuil_notifier(dest, 'deuil.a_confier',
          num || 'Famille jointe il y a ' || floor(extract(epoch from age) / 3600)::int || ' h : le deuil attend un accompagnant',
          null, url, pfx || 'a_confier:' || p, 2::smallint, pfx || 'a_confier:');
      elsif jour_paris then
        n := n + _deuil_notifier(perm || dir || pres, 'deuil.a_confier',
          num || 'Famille jointe il y a ' || _deuil_duree(age) || ' : le deuil attend toujours un accompagnant',
          'Prenez-le ou confiez-le à un membre du pôle Solidarité.', url, pfx || 'a_confier:doux:' || tranche, 2::smallint, pfx || 'a_confier:');
      end if;
    else
      -- e. (E0) famille jointe, accompagnant nommé : ses gestes à lui seul (un appel du président ou de la permanence ne compte pas)
      g := _deuil_sans_geste(r.id);
      if g is null or (g->>'palier')::int = 0 then
        perform _deuil_perimer(array[pfx || 'sans_geste:']);   -- il a agi : ses relances non lues partent
        continue;
      end if;
      continue when not _deuil_escalade_permise(true);             -- famille jointe : la nuit, attend 7 h
      p := (g->>'palier')::int; qui := coalesce(g->>'prenom', 'L’accompagnant');
      if not (g->>'doux')::boolean then
        n := n + _deuil_notifier(array[r.referent_id], 'deuil.sans_geste',
          num || case when (g->>'jamais')::boolean then 'Ce deuil vous est confié depuis ' || (g->>'duree') || ' et rien n’est encore noté : appelez la famille'
                      else 'Rien de noté dans ce deuil depuis ' || (g->>'duree') || ' : appelez la famille' end,
          'Notez l’appel dans le dossier (famille jointe, pas de réponse, ou à rappeler).'
            || case p when 2 then ' La direction Solidarité est prévenue.' when 3 then ' La direction Solidarité et la présidence sont prévenues.'
                      when 4 then ' La direction, la présidence et le bureau sont prévenus.' else '' end,
          url, pfx || 'sans_geste:' || r.referent_id || ':' || floor(extract(epoch from (g->>'depuis')::timestamptz))::bigint || ':' || p,
          2::smallint, pfx || 'sans_geste:');
        if p >= 2 then
          dest := dir;
          if p >= 3 then dest := dest || pres; end if;
          if p >= 4 then dest := dest || bur; end if;
          n := n + _deuil_notifier(array(select y from unnest(dest) y where y is distinct from r.referent_id), 'deuil.sans_geste',
            num || case when (g->>'jamais')::boolean then qui || ' n’a encore rien noté depuis qu’on lui a confié ce deuil (' || (g->>'duree') || ')'
                        else qui || ' n’a rien noté dans ce deuil depuis ' || (g->>'duree') end,
            'Relancez ' || qui || ', ou confiez le deuil à quelqu’un d’autre du pôle Solidarité.', url,
            pfx || 'sans_geste:' || r.referent_id || ':' || floor(extract(epoch from (g->>'depuis')::timestamptz))::bigint || ':' || p,
            2::smallint, pfx || 'sans_geste:');
        end if;
      elsif jour_paris then
        -- au-delà du dernier palier : une fois par jour, de jour (l'accompagnant, la direction, la présidence)
        n := n + _deuil_notifier(array[r.referent_id], 'deuil.sans_geste',
          num || 'Rien de noté dans ce deuil depuis ' || (g->>'duree') || ' : appelez la famille aujourd’hui',
          'La direction Solidarité et la présidence le voient aussi.', url, pfx || 'sans_geste:doux:' || tranche, 2::smallint, pfx || 'sans_geste:');
        n := n + _deuil_notifier(array(select y from unnest(dir || pres) y where y is distinct from r.referent_id), 'deuil.sans_geste',
          num || qui || ' n’a rien noté dans ce deuil depuis ' || (g->>'duree'),
          'Relancez ' || qui || ', ou confiez le deuil à quelqu’un d’autre du pôle Solidarité.', url, pfx || 'sans_geste:doux:' || tranche, 2::smallint, pfx || 'sans_geste:');
      end if;
    end if;
  end loop;
  -- c. rappel convenu, pas noté 15 min après (1 h après : la direction en plus ; la nuit, seulement si la famille n'a jamais été jointe)
  for r in select d.id, d.numero, d.referent_id, a.id as appel_id, a.profil_id, a.rappeler_le,
                  exists (select 1 from permanence_appels j where j.demande_id = d.id and j.joint) as jointe from demandes d
             join lateral (select * from permanence_appels a where a.demande_id = d.id order by a.appele_le desc limit 1) a on true
            where d.statut not in ('resolue','close') and _est_deuil(d) and a.issue = 'rappeler'
              and a.rappeler_le < now() - interval '15 minutes' and a.rappeler_le > greatest(now() - interval '2 days', v_depart) loop
    p := case when r.rappeler_le < now() - interval '1 hour' and _deuil_escalade_permise(r.jointe) then 2 else 1 end;
    dest := perm || coalesce(array[r.referent_id], '{}') || coalesce(array[r.profil_id], '{}');
    if p >= 2 then dest := dest || dir; end if;
    n := n + _deuil_notifier(dest, 'deuil.rappel_manque',
      coalesce(r.numero || ' · ', '') || 'Rappel promis à la famille à ' || _deuil_heure_fr((r.rappeler_le at time zone 'Europe/Paris')::time) || ' : pas encore noté',
      null, '/admin#deuil/' || r.id, 'deuil:' || r.id || ':rappel:' || r.appel_id || ':' || p, 2::smallint, 'deuil:' || r.id || ':rappel:');
  end loop;
  -- d. l'accompagnement en cours : de jour seulement (8 h – 21 h, heure de Paris)
  if jour_paris then
    for r in select o.*, d.numero, d.referent_id, d.auteur_id, d.created_at as signale_le from deuil_dossiers o join demandes d on d.id = o.demande_id
              where o.clos_le is null and d.statut <> 'close' and d.referent_id is not null and _est_deuil(d)
                and o.cree_le > greatest(now() - interval '120 days', v_depart) loop
      cap := r.capitaine_id;
      e := _deuil_etape(r.id);
      -- la veille de chaque date ; une date fixée trop tard pour la veille (après 21 h) : le jour même, si elle n'est pas passée.
      -- Une heure ou un lieu corrigé après l'envoi : nouvelle notification, l'ancienne (non lue) est retirée.
      for x in select * from deuil_dates t where t.dossier_id = r.id
                  and (t.jour = auj + 1
                       or (t.jour = auj and (case when t.heure is null then extract(hour from maint at time zone 'Europe/Paris') < 12
                                                  else (t.jour + t.heure) at time zone _deuil_tz(t.fuseau) > maint end))) loop
        aujourdhui := x.jour = auj;
        sig := left(md5(coalesce(x.heure::text, '') || '|' || coalesce(x.lieu, '') || '|' || coalesce(x.fuseau, '')), 8);
        -- la veille déjà envoyée avec la même heure : rien le jour même
        continue when aujourdhui and exists (select 1 from notifications z where z.profil_id = r.referent_id
                                               and z.cle = 'deuil:' || r.id || ':veille:' || x.nature || ':' || x.jour || ':' || sig);
        quand := case when x.heure is not null then ', à ' || _deuil_heure_pour(x.jour, x.heure, x.fuseau, 'Europe/Paris') else '' end
                 || case when nullif(btrim(coalesce(x.lieu, '')), '') is not null then ', ' || x.lieu else '' end;
        n := n + _deuil_notifier(array[r.referent_id], 'deuil.etape', coalesce(r.numero || ' · ', '') || case when aujourdhui then 'Aujourd’hui : ' else 'Demain : ' end
                         || lower(left(_deuil_libelle_date(x.nature), 1)) || substr(_deuil_libelle_date(x.nature), 2) || quand,
          'Vérifiez avec la famille que tout est prêt.', '/admin#deuil/' || r.demande_id,
          'deuil:' || r.id || ':veille:' || x.nature || ':' || x.jour || ':' || sig, 1::smallint, 'deuil:' || r.id || ':veille:' || x.nature || ':' || x.jour || ':');
        if cap is not null and cap is distinct from r.referent_id then
          n := n + _deuil_notifier(array[cap], 'deuil.etape', case when aujourdhui then 'Aujourd’hui : ' else 'Demain : ' end
                           || lower(left(_deuil_libelle_date(x.nature), 1)) || substr(_deuil_libelle_date(x.nature), 2)
                           || case when x.heure is not null then ', à ' || _deuil_heure_pour(x.jour, x.heure, x.fuseau, _fuseau_de(cap)) else '' end,
            'Votre accompagnant reste joignable. Le détail est dans votre espace.', '/espace#deuil/' || r.id,
            'deuil:' || r.id || ':veille:' || x.nature || ':' || x.jour || ':' || sig, 1::smallint, 'deuil:' || r.id || ':veille:' || x.nature || ':' || x.jour || ':');
        end if;
      end loop;
      -- (« pas de nouvelles depuis 24 h » : remplacé par l'escalade e, mesurée sur les gestes de l'accompagnant)
      -- les 40 jours : préparer (sans date fixée) puis bilan et clôture
      base := coalesce(r.date_deces, (select t.jour from deuil_dates t where t.dossier_id = r.id and t.nature = 'inhumation'), (r.signale_le at time zone 'Europe/Paris')::date);
      if not exists (select 1 from deuil_dates t where t.dossier_id = r.id and t.nature = 'quarante' and t.jour is not null) and _auj_paris() >= base + 30 then
        n := n + notifier(array[r.referent_id], 'deuil.quarante', coalesce(r.numero || ' · ', '') || 'Les 40 jours approchent : fixez la date et la salle avec la famille',
          null, '/admin#deuil/' || r.demande_id, 'deuil:' || r.id || ':quarante', 1::smallint, false);
      end if;
      if e = 'apres' and exists (select 1 from deuil_dates t where t.dossier_id = r.id and t.nature = 'quarante' and t.jour <= _auj_paris() - 3) then
        n := n + notifier(array[r.referent_id], 'deuil.bilan', coalesce(r.numero || ' · ', '') || 'Les 40 jours sont passés : faites le bilan avec la famille, puis clôturez le dossier',
          null, '/admin#deuil/' || r.demande_id, 'deuil:' || r.id || ':apres', 1::smallint, false);
      end if;
    end loop;
  end if;
  return jsonb_build_object('actif', true, 'relances', n);
end $function$;

-- ---------------------------------------------------------------- 11. Contrôle final
do $$
begin
  if position('(deuil)' in pg_get_functiondef('public.relancer_deuils()'::regprocedure)) = 0 then raise exception 'deuil : relancer_deuils non remplacée.'; end if;
  if position('(deuil)' in pg_get_functiondef('public._notif_trier()'::regprocedure)) = 0 then raise exception 'deuil : _notif_trier non remplacée.'; end if;
  if (_deuil_regles()->>'nuit_reveiller_famille_jointe')::boolean is not false then raise notice 'deuil : ATTENTION, la nuit réveille aussi quand la famille est jointe.'; end if;
  raise notice 'deuil : lot appliqué (relances par étape et sans geste, prendre / confier, compte rendu d''appel, lieu du décès, Village, heures, notifications non regroupées).';
end $$;

commit;
