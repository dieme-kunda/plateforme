-- =====================================================================================================
-- accueil_fil.sql — Refonte de l'accueil et des Nouvelles (Diémé Kunda), 28/12/2026. Hors dépôt, branche accueil-refonte.
-- Décisions du président (28/12, 9 h 37) : trois onglets Aujourd'hui · Nouvelles · Agenda ; avis de décès 72 h en grand ;
-- « À la une » seulement par l'outil de la Communication, avec une date de fin et 3 contenus au plus ; le pôle Communication a de
-- vraies tâches de diffusion dans le back-office (Ma journée, Activités et annonces).
--
-- ORDRE : production du 28/12 (chaîne V9, fin1 f0fe2b0e…, démo 6dc5e3c8…, répertoire obligatoire) → bo1_socle.sql (08ec37c1…)
--         → bo2_complements.sql (e6ca0a32…) → famille_proches.sql (0a36d4b9…) → accueil_fil.sql.
-- Une seule transaction, rejouable. Avant de redéfinir actualites() et accueil_a_organiser(), la garde vérifie leur empreinte
-- (md5 du corps) ou le repère « (accueil_fil) » ; leurs définitions d'origine sont gardées dans public._accueil_fil_sauvegarde.
-- Aucune autre fonction existante n'est redéfinie : mettre_sur_accueil, ordonner_accueil, retirer_de_l_accueil, deuil_diffuser,
-- publier_annonce, ecrire_aux_membres, ma_journee… restent tels quels. Aucune notification n'est envoyée par ce fichier.
--
--   §1  Sauvegarde des définitions d'origine, table de reprise (pour le retour arrière).
--   §2  « À la une » : un seul mécanisme (accueil_une). Reprise des anciennes cases cochées (publications.a_la_une,
--       evenements.a_la_une) avec une date de fin (événement : fin du jour de l'événement ; publication : publie_le + 14 jours,
--       ou maintenant + 7 jours si c'est passé), dans la limite de 3 contenus actifs ; les cases repassent à faux (valeurs gardées
--       dans la reprise). Les colonnes restent. Une ancienne case cochée par un écran pas encore mis à jour ne reste jamais cochée
--       et ne met rien à la une (vérification du 28/12 : l'ancienne case disparaît). Un contenu qui a déjà une ligne dans l'outil
--       (retirée ou échue) n'est pas repris. Un contenu supprimé, dépublié ou annulé libère sa place.
--   §3  Trois contenus au plus à la une : un déclencheur sur accueil_une refuse un 4e contenu actif (mettre_sur_accueil compris), sous
--       verrou (deux gestes simultanés ne passent pas à 4) ; actualites() n'en montre jamais plus de 3. La présentation acceptée par un
--       nouveau membre d'équipe (repondre_bienvenue) n'entre plus à la une d'office : elle reste dans les Nouvelles.
--   §4  actualites() (même signature) :
--       a. un membre connecté ne reçoit plus la version site d'un avis de décès (deuil_dossiers.publication_site_id) ;
--       b. src.groupe (deuil:<dossier>, bn:<annonce>, evt:<événement>, res:<id>, off:<id>, pub:<id>) et src.publie_le ;
--       c. `une` = seulement accueil_une actif (date de fin à venir, pas retiré) ; l'ancienne case n'est plus lue ; une ressource
--          ou une offre mise en avant par son pôle n'est plus « à la une » d'office (elle reste dans le fil).
--   §5  accueil_a_organiser() : une ligne par contenu (plus la version site d'un avis, plus l'activité d'une bonne nouvelle en
--       double), « à la une » selon accueil_une, et le nombre de places (3 au plus).
--   §6  Tâches de diffusion du pôle Communication : diffusion_faits, diffusion_messages ; taches_communication() (cartes à une
--       action et calendrier de la semaine), diffusion_marquer(), diffusion_proposer_message(), diffusion_envoyer_message()
--       (le bureau envoie par ecrire_aux_membres : les heures calmes 21 h – 8 h restent celles de l'envoi), diffusion_abandonner_message().
--   §7  Droits. §8 CONTRÔLES (bloquants). RETOUR ARRIÈRE en commentaire à la fin (lignes « -- RA: »).
-- =====================================================================================================

begin;

-- §0 GARDES ----------------------------------------------------------------------------------------------------------
do $garde$
declare m_act text := (select md5(prosrc) from pg_proc where proname = 'actualites' and pronamespace = 'public'::regnamespace);
        s_act text := (select prosrc from pg_proc where proname = 'actualites' and pronamespace = 'public'::regnamespace);
        m_org text := (select md5(prosrc) from pg_proc where proname = 'accueil_a_organiser' and pronamespace = 'public'::regnamespace);
        s_org text := (select prosrc from pg_proc where proname = 'accueil_a_organiser' and pronamespace = 'public'::regnamespace);
begin
  -- db5f14f6… : actualites() de v9_demo_membres (production du 28/12) ; e660539f… : accueil_a_organiser() de L6/L12
  if m_act is distinct from 'db5f14f6835677ac1b10bfa57b515260' and coalesce(s_act, '') not like '%(accueil_fil)%' then
    raise exception 'actualites() n’est pas dans la version attendue (md5 %) : rien n’est appliqué.', m_act;
  end if;
  if m_org is distinct from 'e660539f438d8a1c0878e0b478477562' and coalesce(s_org, '') not like '%(accueil_fil)%' then
    raise exception 'accueil_a_organiser() n’est pas dans la version attendue (md5 %) : rien n’est appliqué.', m_org;
  end if;
  if to_regclass('public.accueil_une') is null or to_regclass('public.deuil_dossiers') is null or to_regclass('public.annonces_bonne_nouvelle') is null then
    raise exception 'Il manque accueil_une, deuil_dossiers ou annonces_bonne_nouvelle : appliquez d’abord la chaîne (L6, L5, bo1).';
  end if;
end $garde$;

-- Empreintes de toutes les autres fonctions publiques : comparées dans les CONTRÔLES (aucune ne doit changer)
create temp table _af_empreintes on commit drop as
select p.oid::regprocedure::text fonction, md5(p.prosrc) empreinte from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname not in ('actualites', 'accueil_a_organiser')
   and p.prosrc not like '%(accueil_fil)%';

-- §1 SAUVEGARDE ET REPRISE --------------------------------------------------------------------------------------------
create table if not exists public._accueil_fil_sauvegarde (
  fonction text primary key, definition text not null, empreinte text not null, le timestamptz not null default now());
insert into public._accueil_fil_sauvegarde (fonction, definition, empreinte)
select p.proname, pg_get_functiondef(p.oid), md5(p.prosrc)
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('actualites', 'accueil_a_organiser')
   and p.prosrc not like '%(accueil_fil)%'
on conflict (fonction) do nothing;
revoke all on public._accueil_fil_sauvegarde from public, anon, authenticated;

-- Ce que la reprise des anciennes cases a fait : la case d'origine, la ligne accueil_une créée (pour la défaire à l'identique)
create table if not exists public._accueil_fil_reprise (
  objet text not null check (objet in ('publication', 'evenement')), objet_id uuid not null,
  une_id uuid, fin timestamptz, le timestamptz not null default now(), primary key (objet, objet_id));
revoke all on public._accueil_fil_reprise from public, anon, authenticated;

-- §2 « À LA UNE » : UN SEUL MÉCANISME ---------------------------------------------------------------------------------
-- Contenu actif à la une (même règle partout : actualites, accueil_a_organiser, le plafond, les tâches de la Communication)
-- Vérification du 28/12 : un contenu supprimé, dépublié ou annulé ne garde pas sa place (sinon « la une est pleine » avec une place
-- invisible, que la Communication ne peut pas retirer).
create or replace function public._une_active(u public.accueil_une) returns boolean
language sql stable security definer set search_path = public as $$
  -- (accueil_fil)
  select u.retire_le is null and case
    when u.objet = 'publication' then coalesce(u.fin > now(), false) and exists (select 1 from publications p where p.id = u.objet_id and p.publie)
    when u.objet = 'evenement' then coalesce(u.fin > now(), false) and exists (select 1 from evenements e where e.id = u.objet_id and e.statut = 'publie')
    when u.objet = 'ressource' then exists (select 1 from ressources r where r.id = u.objet_id and r.mise_en_avant and r.statut = 'validee'
                                              and r.mise_en_avant_jusqu_au >= _auj_paris() and (r.date_limite is null or r.date_limite >= _auj_paris()))
    when u.objet = 'offre' then exists (select 1 from offres_pro o where o.id = u.objet_id and o.mise_en_avant and o.statut = 'ouverte'
                                          and o.mise_en_avant_jusqu_au >= _auj_paris() and (o.fin is null or o.fin >= _auj_paris()))
    else false end;
$$;
create or replace function public._une_actives(p_sauf uuid default null) returns int
language sql stable security definer set search_path = public as $$
  -- (accueil_fil)
  select count(*)::int from accueil_une u where _une_active(u) and u.id is distinct from p_sauf;
$$;
-- Fin de la mise en avant d'une case reprise : événement, la fin de son jour ; publication, publie_le + 14 jours ou maintenant + 7 jours
create or replace function public._une_fin_reprise(p_objet text, p_id uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  -- (accueil_fil)
  select case p_objet
    when 'evenement' then (select ((((coalesce(e.fin, e.debut) at time zone 'Europe/Paris')::date) + 1)::timestamp at time zone 'Europe/Paris')
                             from evenements e where e.id = p_id)
    when 'publication' then (select case when coalesce(p.publie_le, now()) + interval '14 days' > now() + interval '1 day'
                                         then coalesce(p.publie_le, now()) + interval '14 days' else now() + interval '7 days' end
                               from publications p where p.id = p_id) end;
$$;

-- Reprise (une fois) : les cases encore cochées, les plus utiles d'abord (activités les plus proches, puis nouvelles les plus récentes)
do $reprise$
declare x record; v_fin timestamptz; v_id uuid; n int := 0; ignores int := 0;
begin
  -- toutes les cases cochées sont notées d'abord (le retour arrière les recoche toutes, même celles qui ne vont pas à la une)
  insert into _accueil_fil_reprise (objet, objet_id) select 'publication', id from publications where a_la_une on conflict do nothing;
  insert into _accueil_fil_reprise (objet, objet_id) select 'evenement', id from evenements where a_la_une on conflict do nothing;
  for x in
    select 'evenement'::text objet, e.id, 1 rang, extract(epoch from e.debut) tri from evenements e
     where e.a_la_une and e.statut = 'publie' and not _titre_essai(e.titre) and coalesce(e.fin, e.debut) > now()
    union all
    select 'publication', p.id, 2, -extract(epoch from coalesce(p.publie_le, p.created_at)) from publications p
     where p.a_la_une and p.publie and not _titre_essai(p.titre)
       and not exists (select 1 from deuil_dossiers d where d.publication_site_id = p.id)
    order by 3, 4
  loop
    -- Vérification du 28/12 : un contenu qui a déjà une ligne dans l'outil (à la une, retiré ou arrivé à sa date de fin) a été décidé
    -- par l'outil : la reprise n'y touche pas (elle ne ranime jamais un retrait, et le retour arrière reste exact : il ne supprime que
    -- les lignes qu'elle a créées).
    continue when exists (select 1 from accueil_une u where u.objet = x.objet and u.objet_id = x.id);
    if _une_actives() >= 3 then ignores := ignores + 1; continue; end if;
    v_fin := _une_fin_reprise(x.objet, x.id);
    insert into accueil_une as a (objet, objet_id, pole_id, fin, par, debut)
    values (x.objet, x.id,
            case x.objet when 'publication' then (select pole_id from publications where id = x.id) else (select pole_id from evenements where id = x.id) end,
            v_fin, null, now())
    returning a.id into v_id;
    update _accueil_fil_reprise set une_id = v_id, fin = v_fin where objet = x.objet and objet_id = x.id;
    n := n + 1;
  end loop;
  -- Les cases repassent à faux (la reprise garde lesquelles étaient cochées) ; aucun déclencheur métier ne doit partir
  update publications set a_la_une = false where a_la_une;
  update evenements set a_la_une = false where a_la_une;
  if n + ignores > 0 then raise notice 'accueil_fil : % ancienne(s) case(s) reprise(s) à la une, % laissée(s) dans le fil (déjà 3 contenus).', n, ignores; end if;
end $reprise$;
-- Les cases déjà à faux avant la reprise ne sont pas dans _accueil_fil_reprise : le retour arrière ne coche que celles qui l'étaient.
-- (Repère : une reprise d'une case déjà « à la une » par l'outil n'a pas de une_id.)

-- Une ancienne case cochée par un écran pas encore mis à jour (ou par l'API) : elle n'est jamais gardée et ne met rien à la une.
-- Vérification du 28/12 : « l'ancienne case disparaît » (décision du président) ; « À la une » se choisit seulement dans Organiser la une.
-- L'enregistrement du contenu, lui, n'échoue jamais à cause de la case.
create or replace function public._accueil_fil_case() returns trigger
language plpgsql security definer set search_path = public as $$
-- (accueil_fil)
begin
  if coalesce(new.a_la_une, false) then new.a_la_une := false; end if;
  return new;
end $$;
drop trigger if exists zz_accueil_fil_case on public.publications;
create trigger zz_accueil_fil_case before insert or update of a_la_une on public.publications for each row execute function public._accueil_fil_case();
drop trigger if exists zz_accueil_fil_case on public.evenements;
create trigger zz_accueil_fil_case before insert or update of a_la_une on public.evenements for each row execute function public._accueil_fil_case();

-- §3 TROIS CONTENUS AU PLUS ------------------------------------------------------------------------------------------
create or replace function public._accueil_une_plafond() returns trigger
language plpgsql security definer set search_path = public as $$
-- (accueil_fil)
begin
  if not _une_active(new) then return new; end if;                                  -- pas (ou plus) actif : rien à compter
  if tg_op = 'UPDATE' and _une_active(old) then return new; end if;                -- déjà à la une : prolonger, réordonner
  -- Vérification du 28/12 : la présentation d'un nouveau membre d'équipe qu'il accepte (repondre_bienvenue, L12) n'entre plus à la une
  -- d'office (« À la une » se choisit seulement dans Organiser la une) ; elle reste dans les Nouvelles, et l'acceptation n'échoue jamais.
  -- Repère : publication de l'organigramme pas encore rattachée à sa bienvenue (org_mettre_en_avant, geste voulu, la rattache avant).
  if tg_op = 'INSERT' and new.objet = 'publication'
     and exists (select 1 from publications p where p.id = new.objet_id and p.action_url like '/espace#organigramme/%')
     and not exists (select 1 from organigramme_bienvenues b where b.publication_id = new.objet_id) then
    return null;
  end if;
  -- insert … on conflict (mettre_sur_accueil) : le déclencheur d'insertion voit la ligne proposée ; le même contenu déjà actif ne compte pas
  if exists (select 1 from accueil_une u where u.objet = new.objet and u.objet_id = new.objet_id and u.id <> new.id and _une_active(u)) then return new; end if;
  -- Vérification du 28/12 : deux mises à la une au même moment ne passent pas à 4 (le compte se fait l'un après l'autre)
  perform pg_advisory_xact_lock(hashtext('dk_accueil_une_plafond'));
  if (select count(*) from accueil_une u where _une_active(u) and u.id <> new.id and not (u.objet = new.objet and u.objet_id = new.objet_id)) >= 3 then
    raise exception 'À la une compte déjà 3 contenus. Retirez-en un, ou attendez qu’un contenu arrive à sa date de fin.'
      using hint = 'dk_une_pleine';
  end if;
  return new;
end $$;
drop trigger if exists zz_accueil_une_plafond on public.accueil_une;
create trigger zz_accueil_une_plafond before insert or update on public.accueil_une for each row execute function public._accueil_une_plafond();

-- §4 actualites() -------------------------------------------------------------------------------------------------------
create or replace function public.actualites(p_limite integer default 40)
 returns table(cle text, genre text, id uuid, titre text, texte text, quand timestamp with time zone, lieu text, image text, pole_id text,
               rubrique text, slug text, lien text, lien_libelle text, une boolean, ordre integer, une_jusquau timestamp with time zone,
               membres boolean, src jsonb)
 language plpgsql stable security definer set search_path to 'public'
as $function$
-- (accueil_fil) a. pas de version site d'un avis pour un membre ; b. src.groupe et src.publie_le ; c. une = accueil_une actif seulement
declare v_membre boolean := auth.uid() is not null and a_signe_charte();
        v_carte boolean := auth.uid() is not null and porte_la_carte();
        n int := least(greatest(coalesce(p_limite, 40), 1), 100);
        j date := _auj_paris();
        v_demo boolean := _demo_membres();   -- v9_demo_membres : démonstration visible des membres connectés pendant l'essai
begin
  return query
  -- Vérification du 28/12 : 3 contenus au plus, même si un contenu redevient actif hors de l'outil (republié, bon plan remis en avant) :
  -- les 3 premiers dans l'ordre de la Communication, puis les plus anciens à la une.
  with a0 as (select x.*, _une_active(x) actif0 from accueil_une x where x.retire_le is null),
       a as (select a0.*, a0.actif0 and a0.id in (select t.id from a0 t where t.actif0 order by t.ordre nulls last, t.debut, t.id limit 3) actif from a0)
  select * from (
    (select 'a' || p.id::text, 'annonce'::text, p.id, p.titre, p.resume, p.publie_le, null::text, p.image_url, p.pole_id,
            coalesce(p.rubrique, 'information'), p.slug,
            case when p.action_url ~* '^(https://|/[^/])' then p.action_url end, p.action_libelle,
            coalesce(a.actif, false), case when a.actif then a.ordre end,
            case when a.actif then a.fin end, not p.public or _titre_essai(p.titre),
            jsonb_build_object('demo', _titre_essai(p.titre), 'id', p.id, 'slug', p.slug, 'rubrique', p.rubrique, 'action', p.action, 'action_libelle', p.action_libelle,
                               'action_url', p.action_url, 'evenement_id', p.evenement_id, 'publie_le', p.publie_le, 'pole_id', p.pole_id,
                               'groupe', coalesce('deuil:' || dm.id::text, 'bn:' || bn.id::text, 'evt:' || p.evenement_id::text, 'pub:' || p.id::text),
                               'deuil', dm.id, 'bonne_nouvelle', bn.id)
       from publications p left join a on a.objet = 'publication' and a.objet_id = p.id
       left join lateral (select d.id from deuil_dossiers d where d.publication_id = p.id or d.publication_site_id = p.id limit 1) dm on true
       left join lateral (select b.id from annonces_bonne_nouvelle b where b.publication_id = p.id limit 1) bn on true
      where ((p.publie and (p.public or v_membre) and not _titre_essai(p.titre)) or (v_demo and _titre_essai(p.titre)))
        and not (v_membre and exists (select 1 from deuil_dossiers d where d.publication_site_id = p.id))   -- a.
      order by coalesce(a.actif, false) desc, p.publie_le desc nulls last limit n)
    union all
    (select 'e' || e.id::text, 'evenement', e.id, e.titre, e.accroche, e.debut, e.lieu, e.photo_url, e.pole_id,
            case when e.type in ('cours','atelier') then 'cours' else 'evenement' end, e.slug, null, null,
            coalesce(a.actif, false), case when a.actif then a.ordre end,
            case when a.actif then a.fin end, not e.public or _titre_essai(e.titre),
            jsonb_build_object('demo', _titre_essai(e.titre), 'id', e.id, 'slug', e.slug, 'titre', e.titre, 'accroche', e.accroche, 'lieu', e.lieu, 'debut', e.debut,
                               'fin', e.fin, 'seances', e.seances, 'type', e.type, 'pole_id', e.pole_id, 'photo_url', e.photo_url,
                               'statut', e.statut, 'public', e.public, 'affiche', e.affiche, 'affiche_statut', e.affiche_statut,
                               'age_min', e.age_min, 'age_max', e.age_max, 'tarif', e.tarif, 'prix_carte', e.prix_carte, 'a_la_une', false,
                               'publie_le', e.created_at,
                               'groupe', coalesce('bn:' || bn.id::text, 'evt:' || e.id::text), 'bonne_nouvelle', bn.id)
       from evenements e left join a on a.objet = 'evenement' and a.objet_id = e.id
       left join lateral (select b.id from annonces_bonne_nouvelle b where b.evenement_id = e.id limit 1) bn on true
      where ((e.statut = 'publie' and (e.public or v_membre) and not _titre_essai(e.titre))
             or (v_demo and _titre_essai(e.titre) and e.statut in ('publie', 'brouillon')))
        and e.slug is distinct from 'forum-2027-cache'
        and coalesce(e.fin, e.debut) > now() - interval '200 days'   -- le front garde les séances à venir (aVenir)
      order by e.debut limit n)
    union all
    (select 'r' || r.id::text, 'ressource', r.id, r.titre, r.description, coalesce(r.mise_en_avant_le, r.valide_le), coalesce(r.lieu, r.zone), null, r.pole_id,
            'ressource', null, case when r.lien ~* '^(https://|/[^/])' then r.lien end, null,
            coalesce(a.actif, false), case when a.actif then a.ordre end, ((r.mise_en_avant_jusqu_au + 1)::timestamp at time zone 'Europe/Paris'),
            not coalesce(a.public, false),
            jsonb_build_object('organisme', r.organisme, 'gratuit', r.gratuit, 'date_limite', r.date_limite,
                               'publie_le', coalesce(r.mise_en_avant_le, r.valide_le), 'groupe', 'res:' || r.id::text)
       from ressources r left join a on a.objet = 'ressource' and a.objet_id = r.id
      where r.mise_en_avant and r.statut = 'validee' and r.mise_en_avant_jusqu_au >= j
        and (r.date_limite is null or r.date_limite >= j)
        and (coalesce(a.public, false) or v_membre) and not _titre_essai(r.titre)
        and (v_membre or not _ressource_avocate(r.id))                      -- intégration L2b : jamais sur le site public
      order by a.ordre nulls last, r.mise_en_avant_le desc nulls last limit n)
    union all
    (select 'o' || o.id::text, 'offre', o.id, o.titre, o.description, o.mise_en_avant_le, nullif(concat_ws(' · ', o.ville, o.departement), ''), null,
            'entrepreneuriat', 'offre', null, null, null,
            coalesce(a.actif, false), case when a.actif then a.ordre end, ((o.mise_en_avant_jusqu_au + 1)::timestamp at time zone 'Europe/Paris'), true,
            jsonb_build_object('type', o.type, 'structure', o.structure, 'secteur', o.secteur, 'debut', o.debut, 'fin', o.fin,
                               'publie_le', o.mise_en_avant_le, 'groupe', 'off:' || o.id::text)
       from offres_pro o left join a on a.objet = 'offre' and a.objet_id = o.id
      where v_carte and o.mise_en_avant and o.statut = 'ouverte' and o.mise_en_avant_jusqu_au >= j
        and (o.fin is null or o.fin >= j) and not _titre_essai(o.titre)
      order by a.ordre nulls last, o.mise_en_avant_le desc nulls last limit n)
  ) z;
end $function$;

-- §5 accueil_a_organiser() --------------------------------------------------------------------------------------------
create or replace function public.accueil_a_organiser()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
-- (accueil_fil) une ligne par contenu, « à la une » = accueil_une actif, 3 places au plus
declare v_ord boolean := _peut_ordonner_accueil(); mes_poles text[]; v_offres boolean; res jsonb; j date := _auj_paris(); v_actifs int := _une_actives();
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  select coalesce(array_agg(pole_id), '{}') into mes_poles from pole_membres where profil_id = auth.uid() and fonction <> 'jeune_releve';
  if not v_ord and cardinality(mes_poles) = 0 then raise exception 'Réservé aux pôles, à la Communication et au bureau.' using errcode = '42501'; end if;
  v_offres := est_gouvernement() or dirige_le_pole('entrepreneuriat');
  with c as (
    select 'publication' objet, p.id, p.titre, p.pole_id, p.publie_le quand, p.public peut_public,
           coalesce(_une_active(u), false) en_avant, u.fin, u.ordre,
           coalesce('deuil:' || (select d.id::text from deuil_dossiers d where d.publication_id = p.id limit 1),
                    'bn:' || (select b.id::text from annonces_bonne_nouvelle b where b.publication_id = p.id limit 1),
                    'evt:' || p.evenement_id::text, 'pub:' || p.id::text) groupe
      from publications p left join accueil_une u on u.objet = 'publication' and u.objet_id = p.id and u.retire_le is null
     where p.publie and not _titre_essai(p.titre) and (v_ord or p.pole_id = any(mes_poles))
       and not exists (select 1 from deuil_dossiers d where d.publication_site_id = p.id)                -- la version site d'un avis : jamais
    union all
    select 'evenement', e.id, e.titre, e.pole_id, e.debut, e.public, coalesce(_une_active(u), false), u.fin, u.ordre, 'evt:' || e.id::text
      from evenements e left join accueil_une u on u.objet = 'evenement' and u.objet_id = e.id and u.retire_le is null
     where e.statut = 'publie' and coalesce(e.fin, e.debut) > now() and not _titre_essai(e.titre) and (v_ord or e.pole_id = any(mes_poles))
       and not exists (select 1 from annonces_bonne_nouvelle b where b.evenement_id = e.id)               -- la bonne nouvelle : sa publication suffit
    union all
    select 'ressource', r.id, r.titre, r.pole_id, r.valide_le, true, coalesce(_une_active(u), false),
           ((r.mise_en_avant_jusqu_au + 1)::timestamp at time zone 'Europe/Paris'), u.ordre, 'res:' || r.id::text
      from ressources r left join accueil_une u on u.objet = 'ressource' and u.objet_id = r.id and u.retire_le is null
     where r.statut = 'validee' and (r.date_limite is null or r.date_limite >= j)
       and not _titre_essai(r.titre) and (v_ord or r.pole_id = any(mes_poles))
    union all
    select 'offre', o.id, o.titre, 'entrepreneuriat', o.created_at, false, coalesce(_une_active(u), false),
           ((o.mise_en_avant_jusqu_au + 1)::timestamp at time zone 'Europe/Paris'), u.ordre, 'off:' || o.id::text
      from offres_pro o left join accueil_une u on u.objet = 'offre' and u.objet_id = o.id and u.retire_le is null
     where o.statut = 'ouverte' and (o.fin is null or o.fin >= j) and not _titre_essai(o.titre) and (v_ord or v_offres)
  ), d as (
    -- une publication liée à une activité déjà candidate : une seule ligne (l'activité)
    select * from c where not (c.objet = 'publication' and c.groupe like 'evt:%' and exists (select 1 from c c2 where c2.objet = 'evenement' and 'evt:' || c2.id::text = c.groupe))
  )
  select jsonb_build_object(
    'peut_ordonner', v_ord, 'max', 3, 'places', greatest(3 - v_actifs, 0),
    'en_avant', coalesce((select jsonb_agg(jsonb_build_object('cle', d.objet || ':' || d.id, 'objet', d.objet, 'id', d.id, 'titre', d.titre, 'groupe', d.groupe,
                    'pole_id', d.pole_id, 'fin', d.fin, 'ordre', d.ordre,
                    'public', case when d.objet = 'ressource' then coalesce((select u.public from accueil_une u where u.objet = 'ressource' and u.objet_id = d.id and u.retire_le is null), false) else d.peut_public end,
                    'peut_retirer', v_ord or (d.objet = 'offre' and v_offres) or (d.objet <> 'offre' and d.pole_id = any(mes_poles)))
                    order by d.ordre nulls last, d.quand desc nulls last)
               from d where d.en_avant), '[]'::jsonb),
    'candidats', coalesce((select jsonb_agg(jsonb_build_object('objet', x.objet, 'id', x.id, 'titre', x.titre, 'pole_id', x.pole_id, 'groupe', x.groupe,
                    'quand', x.quand, 'peut_public', x.peut_public) order by x.quand desc nulls last)
               from (select * from d where not d.en_avant and (d.objet <> 'offre' or v_offres)
                      order by d.quand desc nulls last limit 60) x), '[]'::jsonb))
  into res;
  return res;
end $function$;

-- §6 TÂCHES DE DIFFUSION DU PÔLE COMMUNICATION ------------------------------------------------------------------------
-- Une tâche faite (« Fait », « Texte copié », « Plus tard ») : la carte disparaît. Clé stable de la tâche (ex. deuil:<id>:relayer).
create table if not exists public.diffusion_faits (
  cle text primary key check (char_length(cle) <= 160), fait_par uuid references public.profils(id) on delete set null,
  fait_le timestamptz not null default now(), comment text check (comment in ('fait', 'copie', 'plus_tard')));
alter table public.diffusion_faits enable row level security;
revoke all on public.diffusion_faits from public, anon, authenticated;

-- Les messages aux membres préparés par la Communication : le bureau les relit et les envoie (ecrire_aux_membres reste au bureau)
create table if not exists public.diffusion_messages (
  id uuid primary key default gen_random_uuid(),
  cle text check (char_length(cle) <= 160),
  titre text not null check (char_length(titre) between 3 and 120),
  corps text check (char_length(corps) <= 300),
  cible text not null default 'tous' check (cible in ('tous','carte_active','sans_carte','village','pole','activite','nouveaux','bureau')),
  valeur text check (char_length(valeur) <= 80),
  url text check (char_length(url) <= 300),
  conseille_le date,
  statut text not null default 'propose' check (statut in ('propose', 'envoye', 'abandonne')),
  propose_par uuid references public.profils(id) on delete set null, propose_le timestamptz not null default now(),
  traite_par uuid references public.profils(id) on delete set null, traite_le timestamptz, envoi_id uuid, nb int);
create unique index if not exists diffusion_messages_cle_active on public.diffusion_messages (cle) where statut <> 'abandonne' and cle is not null;
alter table public.diffusion_messages enable row level security;
revoke all on public.diffusion_messages from public, anon, authenticated;

create or replace function public._diffusion_ok() returns boolean
language sql stable security definer set search_path = public as $$
  -- (accueil_fil) la Communication (hors jeune relève), le secrétariat, la présidence et le gouvernement
  select auth.uid() is not null and (_peut_ordonner_accueil() or est_direction_bureau());
$$;
create or replace function public._diffusion_bureau() returns boolean
language sql stable security definer set search_path = public as $$
  -- (accueil_fil) qui peut envoyer un message à tous les membres (mêmes droits que ecrire_aux_membres)
  select auth.uid() is not null and (est_gouvernement() or est_secretariat() or est_direction_bureau());
$$;
create or replace function public._diffusion_fait(p_cle text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from diffusion_faits f where f.cle = p_cle and (f.comment <> 'plus_tard' or f.fait_le > now() - interval '1 day'));
$$;
create or replace function public._diffusion_quand(t timestamptz) returns text
language sql stable set search_path = public as $$
  select case (t at time zone 'Europe/Paris')::date - _auj_paris()
    when 0 then 'aujourd’hui' when 1 then 'demain' when -1 then 'hier'
    else case when (t at time zone 'Europe/Paris')::date - _auj_paris() between 2 and 6 then _bo_date_mots((t at time zone 'Europe/Paris')::date)
              else 'le ' || to_char(t at time zone 'Europe/Paris', 'DD/MM') end end;
$$;

-- Le contenu des cartes : une carte = une chose, une action (code couleur « mobiliser »), dans l'ordre de l'urgence.
create or replace function public.taches_communication() returns jsonb
language plpgsql stable security definer set search_path = public as $$
-- (accueil_fil)
declare cartes jsonb := '[]'; semaine jsonb := '[]'; x record; v_bureau boolean := _diffusion_bureau(); j date := _auj_paris();
        v_actifs int := _une_actives(); v_trier int := 0; v_revoir int := 0; v_sans int := 0; v_cle text; d date; jour jsonb; v_jours int; v_etape text;
begin
  if not _diffusion_ok() then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;

  -- 1. Avis de décès : validé par la famille et pas encore diffusé (l'accompagnant diffuse) ; diffusé il y a moins de 72 h (à relayer)
  -- Relayer hors de l'application : seulement si la famille a accepté le site public, et avec le texte du site (son niveau, sans adresse si
  -- elle l'a choisi). Sinon, l'avis reste aux membres : pas de carte « relayer ».
  for x in select o.id, o.defunt_nom, o.defunt_village, o.avis_statut, o.avis_valide_le, o.avis_diffuse_le, dm.referent_id,
                  ps.titre, ps.resume
             from deuil_dossiers o left join demandes dm on dm.id = o.demande_id
             left join publications ps on ps.id = o.publication_site_id and ps.publie and ps.public
            where (o.avis_statut = 'valide' and o.accord_membres is true and o.avis_valide_le < now() - interval '2 hours')
               or (o.avis_statut = 'diffuse' and o.avis_diffuse_le > now() - interval '72 hours' and ps.id is not null)
            order by coalesce(o.avis_diffuse_le, o.avis_valide_le) desc loop
    if x.avis_statut = 'valide' then
      v_cle := 'deuil:' || x.id || ':diffuser';
      continue when _diffusion_fait(v_cle);
      cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'deuil_a_diffuser', 'ordre', 1, 'mot', 'Avis de décès',
        'precision', 'validé ' || _diffusion_quand(x.avis_valide_le),
        'titre', 'L’avis de ' || coalesce(x.defunt_nom, 'la personne décédée') || ' attend sa diffusion',
        'texte', 'La famille l’a validé. L’accompagnant le diffuse aux membres ; rappelez-le-lui si besoin.',
        'action', case when x.referent_id is not null then jsonb_build_object('mot', 'Écrire à l’accompagnant', 'conversation', x.referent_id)
                       else jsonb_build_object('mot', 'C’est noté', 'marquer', true) end);
    else
      v_cle := 'deuil:' || x.id || ':relayer';
      continue when _diffusion_fait(v_cle);
      cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'deuil_a_relayer', 'ordre', 1, 'mot', 'Avis de décès',
        'precision', 'diffusé ' || _diffusion_quand(x.avis_diffuse_le),
        'titre', 'Relayer l’avis de ' || coalesce(x.defunt_nom, 'la personne décédée') || ' dans les groupes de la famille',
        'texte', 'Les membres ont reçu la notification. La famille a accepté le site public : copiez le texte du site pour les groupes WhatsApp.',
        'copie', concat_ws(E'\n', '*' || coalesce(x.titre, 'Avis de décès') || '*', x.resume,
                           'Les membres disent « Je serai présent » dans leur espace Diémé Kunda.', '— Diémé Kunda'),
        'lien_espace', '/espace#deuil/' || x.id,
        'action', jsonb_build_object('mot', 'Copier le texte', 'copier', true));
    end if;
  end loop;

  -- 2. Bonnes nouvelles : relues par la famille, prêtes à publier ; cochées et à relire avec la famille (le référent prépare le texte)
  for x in select n.id, n.etat, n.nature, n.titre, n.valide_famille_le, n.demandee_le, dm.pole_id from annonces_bonne_nouvelle n join demandes dm on dm.id = n.demande_id
            where n.etat in ('validee', 'demandee', 'a_relire') order by (n.etat = 'validee') desc, coalesce(n.valide_famille_le, n.demandee_le) loop
    if x.etat = 'validee' then
      -- publier_annonce : la direction du pôle de la demande, la direction de la Communication ou le gouvernement
      continue when not (dirige_le_pole('communication') or dirige_le_pole(x.pole_id) or est_gouvernement());
      cartes := cartes || jsonb_build_object('cle', 'bn:' || x.id || ':publier', 'genre', 'bonne_nouvelle_a_publier', 'ordre', 2, 'mot', 'Bonne nouvelle',
        'precision', 'relue par la famille ' || _diffusion_quand(x.valide_famille_le),
        'titre', 'Publier « ' || coalesce(x.titre, 'la bonne nouvelle') || ' »',
        'texte', 'La famille a relu le texte. Il part dans les Nouvelles et l’Agenda des membres, jamais au public.',
        'action', jsonb_build_object('mot', 'Publier', 'vers', '#annonces'));
    elsif x.demandee_le < now() - interval '2 days' then
      v_cle := 'bn:' || x.id || ':relire';
      continue when _diffusion_fait(v_cle);
      cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'bonne_nouvelle_a_relire', 'ordre', 4, 'mot', 'Bonne nouvelle',
        'precision', 'cochée ' || _diffusion_quand(x.demandee_le),
        'titre', 'Une famille attend : « ' || coalesce(x.titre, 'bonne nouvelle') || ' » à relire avec elle',
        'texte', 'Le référent prépare le texte avec la famille ; c’est elle qui valide. Voyez où en est la relecture.',
        'action', jsonb_build_object('mot', 'Voir', 'vers', '#annonces'));
    end if;
  end loop;

  -- 3. Annonces écrites mais pas publiées (brouillons des 30 derniers jours) : à relire et publier
  for x in select p.id, p.titre, p.created_at, p.resume, p.image_url from publications p
            where not p.publie and not _titre_essai(p.titre) and p.created_at > now() - interval '30 days'
              and p.publie_le is null and coalesce(p.action_url, '') not like '/espace#organigramme/%'   -- jamais publiée (pas un retrait)
              and coalesce(p.rubrique, 'information') <> 'carnet'                                        -- le carnet de famille reste au bureau
              and not exists (select 1 from deuil_dossiers d where d.publication_id = p.id or d.publication_site_id = p.id)
              and not exists (select 1 from annonces_bonne_nouvelle b where b.publication_id = p.id)
            order by p.created_at desc limit 5 loop
    v_cle := 'pub:' || x.id || ':publier';
    continue when _diffusion_fait(v_cle);
    cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'annonce_a_publier', 'ordre', 3, 'mot', 'Annonce',
      'precision', 'écrite ' || _diffusion_quand(x.created_at), 'titre', 'Relire et publier « ' || x.titre || ' »',
      'texte', 'Elle n’est pas encore en ligne. Relisez le texte et l’image, puis publiez.',
      'contenu', jsonb_build_object('objet', 'publication', 'id', x.id, 'titre', x.titre, 'texte', x.resume, 'image', x.image_url),
      'action', jsonb_build_object('mot', 'Relire et publier', 'publier', true));
  end loop;

  -- 4. À la une : vide, ou un contenu qui arrive à sa date de fin dans les 48 h
  if v_actifs = 0 then
    v_cle := 'une:vide:' || j;
    if not _diffusion_fait(v_cle) then
      cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'une_vide', 'ordre', 2, 'mot', 'À la une',
        'titre', 'À la une est vide', 'texte', 'Choisissez jusqu’à 3 contenus, avec une date de fin : ils passent en tête des Nouvelles.',
        'action', jsonb_build_object('mot', 'Choisir la une', 'vers', '#une'));
    end if;
  end if;
  for x in select u.id, u.objet, u.objet_id, u.fin,
                  coalesce((select titre from publications where id = u.objet_id), (select titre from evenements where id = u.objet_id),
                           (select titre from ressources where id = u.objet_id), (select titre from offres_pro where id = u.objet_id)) titre
             from accueil_une u where _une_active(u) and u.fin is not null and u.fin < now() + interval '48 hours' order by u.fin loop
    v_cle := 'une:' || x.id || ':fin:' || to_char(x.fin, 'YYYYMMDD');
    continue when _diffusion_fait(v_cle);
    cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'une_echeance', 'ordre', 2, 'mot', 'À la une',
      'precision', 'fin ' || _diffusion_quand(x.fin - interval '1 second'),
      'titre', '« ' || coalesce(x.titre, 'Un contenu') || ' » quitte la une ' || _diffusion_quand(x.fin - interval '1 second'),
      'texte', 'Prolongez-le, ou choisissez ce qui le remplace.', 'action', jsonb_build_object('mot', 'Prolonger ou remplacer', 'vers', '#une'));
  end loop;

  -- 5. Messages aux membres : rendez-vous des 21 prochains jours (annonce, une semaine avant, la veille) ; messages proposés au bureau
  for x in select e.id, e.titre, e.debut, e.slug, e.public, e.lieu from evenements e
            where e.statut = 'publie' and not _titre_essai(e.titre) and e.debut > now() and e.debut < now() + interval '21 days'
              and not exists (select 1 from annonces_bonne_nouvelle b where b.evenement_id = e.id)
              and (e.public or e.inscriptions_ouvertes)
            order by e.debut limit 6 loop
    v_jours := (x.debut at time zone 'Europe/Paris')::date - j;
    v_etape := case when v_jours <= 1 then 'veille' when v_jours <= 7 then 'semaine' else 'annonce' end;
    v_cle := 'msg:' || x.id || ':' || v_etape;
    continue when _diffusion_fait(v_cle) or exists (select 1 from diffusion_messages m where m.cle = v_cle and m.statut <> 'abandonne');
    cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'message_a_preparer', 'ordre', case v_etape when 'veille' then 1 else 3 end, 'mot', 'Message aux membres',
      'precision', case v_jours when 0 then 'aujourd’hui' when 1 then 'demain' else 'dans ' || v_jours || ' jours' end,
      'titre', case v_etape when 'annonce' then 'Annoncer « ' || x.titre || ' » aux membres'
                            when 'semaine' then 'Rappel une semaine avant : « ' || x.titre || ' »'
                            else 'Rappel la veille aux inscrits : « ' || x.titre || ' »' end,
      'texte', case when v_bureau then 'Le texte est prêt à relire. Envoyé maintenant ; la nuit (21 h – 8 h), la notification attend 8 h.'
                    else 'Le texte est prêt à relire. Vous le proposez ; le bureau l’envoie.' end,
      'evenement', jsonb_build_object('id', x.id, 'titre', x.titre, 'debut', x.debut, 'slug', x.slug, 'lieu', x.lieu),
      'brouillon', jsonb_build_object(
        'titre', left(case v_etape when 'annonce' then x.titre || ' : ' || to_char(x.debut at time zone 'Europe/Paris', 'DD/MM')
                                   when 'semaine' then 'Dans une semaine : ' || x.titre else 'Demain : ' || x.titre end, 120),
        'corps', left(concat_ws(' ', case v_etape when 'veille' then 'C’est demain' else 'Rendez-vous le ' || to_char(x.debut at time zone 'Europe/Paris', 'DD/MM') end
                                       || ' à ' || replace(to_char(x.debut at time zone 'Europe/Paris', 'FMHH24" h "MI'), ' h 00', ' h')
                                       || coalesce(', ' || x.lieu, '') || '.',
                                 case v_etape when 'veille' then 'Votre billet est dans votre espace.' else 'Inscrivez-vous dans votre espace : un toucher suffit.' end), 300),
        'cible', case when v_etape = 'veille' then 'activite' else 'tous' end,
        'valeur', case when v_etape = 'veille' then x.id::text end,
        'url', case when x.slug = 'forum-2027' then '/espace#agenda' else '/espace?activite=' || coalesce(x.slug, '') || '#agenda' end),
      'action', jsonb_build_object('mot', 'Préparer le message', 'preparer', true));
  end loop;
  if v_bureau then
    for x in select m.* from diffusion_messages m where m.statut = 'propose' order by m.propose_le loop
      cartes := cartes || jsonb_build_object('cle', 'dm:' || x.id, 'genre', 'message_propose', 'ordre', 2, 'mot', 'Message aux membres',
        'precision', 'proposé par ' || coalesce(_bo_prenom(x.propose_par), 'la Communication') || ' ' || _diffusion_quand(x.propose_le),
        'titre', 'Relire et envoyer : « ' || x.titre || ' »', 'texte', coalesce(x.corps, ''),
        'message', jsonb_build_object('id', x.id, 'titre', x.titre, 'corps', x.corps, 'cible', x.cible, 'valeur', x.valeur, 'url', x.url),
        'action', jsonb_build_object('mot', 'Relire et envoyer', 'envoyer', true));
    end loop;
  end if;

  -- 6. Nouvelles et activités sans visuel ou sans texte (contenus publiés, pas les avis de décès ni les bonnes nouvelles : pas de photo sans accord)
  for x in
    select 'publication' objet, p.id, p.titre, p.image_url is null visuel_manque, nullif(btrim(coalesce(p.resume, '')), '') is null texte_manque, p.publie_le quand,
           p.resume texte, p.image_url image
      from publications p
     where p.publie and not _titre_essai(p.titre) and p.publie_le > now() - interval '30 days' and coalesce(p.rubrique, 'information') <> 'carnet'
       and coalesce(p.action_url, '') not like '/espace#organigramme/%'      -- la présentation d'une personne : pas de photo sans son accord
       and not exists (select 1 from deuil_dossiers d where d.publication_id = p.id or d.publication_site_id = p.id)
       and not exists (select 1 from annonces_bonne_nouvelle b where b.publication_id = p.id)
       and (p.image_url is null or nullif(btrim(coalesce(p.resume, '')), '') is null)
    union all
    select 'evenement', e.id, e.titre, e.photo_url is null and not (e.affiche is not null and e.affiche_statut = 'validee'),
           nullif(btrim(coalesce(e.accroche, '')), '') is null, e.debut, e.accroche, e.photo_url
      from evenements e
     where e.statut = 'publie' and not _titre_essai(e.titre) and e.debut > now() and e.debut < now() + interval '60 days'
       and not exists (select 1 from annonces_bonne_nouvelle b where b.evenement_id = e.id)
       and ((e.photo_url is null and not (e.affiche is not null and e.affiche_statut = 'validee')) or nullif(btrim(coalesce(e.accroche, '')), '') is null)
    order by 6
  loop
    v_cle := x.objet || ':' || x.id || ':habiller';
    continue when _diffusion_fait(v_cle);
    v_sans := v_sans + 1;
    continue when v_sans > 6;
    cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'sans_visuel', 'ordre', 5, 'mot', case x.objet when 'evenement' then 'Activité' else 'Nouvelle' end,
      'precision', case when x.visuel_manque and x.texte_manque then 'sans visuel ni texte' when x.visuel_manque then 'sans visuel' else 'sans texte' end,
      'titre', case when x.visuel_manque then 'Ajouter un visuel à « ' || x.titre || ' »' else 'Écrire le texte de « ' || x.titre || ' »' end,
      'texte', case when x.visuel_manque then 'Une vraie photo ou l’affiche validée. Sans elle, le visuel de marque s’affiche (jamais d’illustration fabriquée).'
                    else 'Deux phrases simples : ce que c’est, pour qui, où et quand.' end,
      'contenu', jsonb_build_object('objet', x.objet, 'id', x.id, 'titre', x.titre, 'texte', x.texte, 'image', x.image),
      'action', jsonb_build_object('mot', case when x.visuel_manque then 'Ajouter un visuel' else 'Écrire le texte' end, 'habiller', true));
  end loop;
  if v_sans > 6 then
    cartes := cartes || jsonb_build_object('cle', 'sans_visuel:reste:' || j, 'genre', 'sans_visuel_reste', 'ordre', 6, 'mot', 'Nouvelles',
      'titre', (v_sans - 6) || ' autres contenus sans visuel ou sans texte', 'texte', 'Ils apparaîtront ici au fur et à mesure.',
      'action', jsonb_build_object('mot', 'C’est noté', 'marquer', true));
  end if;

  -- 7. Contenus à trier (propositions de ressources, contenus à revoir) : mêmes lectures que l'écran de tri
  begin select count(*) into v_trier from a_trier(null); exception when others then v_trier := 0; end;
  begin select count(*) into v_revoir from a_revoir(30); exception when others then v_revoir := 0; end;
  if v_trier + v_revoir > 0 then
    cartes := cartes || jsonb_build_object('cle', 'trier:' || j, 'genre', 'a_trier', 'ordre', 6, 'mot', 'Contenus',
      'precision', (v_trier + v_revoir) || case when v_trier + v_revoir > 1 then ' contenus' else ' contenu' end,
      'titre', case when v_trier + v_revoir > 1 then (v_trier + v_revoir) || ' contenus à trier' else 'Un contenu à trier' end,
      'texte', 'Propositions de bons plans et contenus à revoir : gardez, corrigez ou écartez.',
      'action', jsonb_build_object('mot', 'Trier', 'vers', '#trier'));
  end if;

  -- Calendrier de la semaine : rendez-vous, dates des deuils diffusés, fins de « à la une », messages conseillés ou proposés, envois faits
  for d in select generate_series(j, j + 6, interval '1 day')::date loop
    select jsonb_build_object('jour', d, 'mots', _bo_date_mots(d), 'aujourdhui', d = j, 'items', coalesce(jsonb_agg(z.i order by z.t, z.o), '[]')) into jour from (
      select jsonb_build_object('genre', 'rdv', 'titre', e.titre, 'heure', replace(to_char(e.debut at time zone 'Europe/Paris', 'FMHH24" h "MI'), ' h 00', ' h')) i,
             e.debut t, 1 o
        from evenements e where e.statut = 'publie' and not _titre_essai(e.titre) and (e.debut at time zone 'Europe/Paris')::date = d
      union all
      select jsonb_build_object('genre', 'une_fin', 'titre', 'Fin de la une : ' || coalesce((select titre from publications where id = u.objet_id),
                (select titre from evenements where id = u.objet_id), 'un contenu')), u.fin, 2
        from accueil_une u where _une_active(u) and u.fin is not null and ((u.fin - interval '1 second') at time zone 'Europe/Paris')::date = d
      union all
      select jsonb_build_object('genre', 'message', 'titre', case when ((e.debut at time zone 'Europe/Paris')::date - d) = 1 then 'Rappel la veille : ' else 'Rappel à une semaine : ' end || e.titre),
             d::timestamp at time zone 'Europe/Paris' + interval '10 hours', 3
        from evenements e where e.statut = 'publie' and not _titre_essai(e.titre) and e.debut > now()
         and ((e.debut at time zone 'Europe/Paris')::date - d) in (1, 7) and (e.public or e.inscriptions_ouvertes)
         and not exists (select 1 from annonces_bonne_nouvelle b where b.evenement_id = e.id)
      union all
      select jsonb_build_object('genre', 'deuil', 'titre', _deuil_libelle_date(dd.nature) || ' pour ' || coalesce(o.defunt_nom, 'un défunt')
                                || coalesce(', ' || dd.ville, ''), 'heure', replace(to_char(dd.heure, 'FMHH24" h "MI'), ' h 00', ' h')),
             (dd.jour::timestamp + coalesce(dd.heure, time '12:00')) at time zone 'Europe/Paris', 1
        from deuil_dates dd join deuil_dossiers o on o.id = dd.dossier_id
       where o.avis_statut = 'diffuse' and dd.jour = d
      union all
      select jsonb_build_object('genre', 'propose', 'titre', 'Message proposé : ' || m.titre), m.propose_le, 4
        from diffusion_messages m where m.statut = 'propose' and d = j
      union all
      select jsonb_build_object('genre', 'envoye', 'titre', 'Envoyé : ' || g.titre || ' (' || g.nb || ')'), g.le, 5
        from envois_groupes g where (g.le at time zone 'Europe/Paris')::date = d
    ) z;
    semaine := semaine || jour;
  end loop;

  select coalesce(jsonb_agg(c order by (c->>'ordre')::int, c->>'cle'), '[]') into cartes from jsonb_array_elements(cartes) c;
  return jsonb_build_object('peut_envoyer', v_bureau, 'une', jsonb_build_object('actifs', v_actifs, 'places', greatest(3 - v_actifs, 0)),
                            'cartes', cartes, 'semaine', semaine);
end $$;

create or replace function public.diffusion_marquer(p_cle text, p_comment text default 'fait') returns void
language plpgsql security definer set search_path = public as $$
-- (accueil_fil) « Fait », « Texte copié », « Plus tard » (la carte revient le lendemain) ; p_comment null : la carte revient
begin
  if not _diffusion_ok() then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_cle, '')), '') is null or char_length(p_cle) > 160 then raise exception 'Tâche inconnue.'; end if;
  if p_comment is null then delete from diffusion_faits where cle = p_cle; return; end if;
  if p_comment not in ('fait', 'copie', 'plus_tard') then raise exception 'Réponse inconnue.'; end if;
  insert into diffusion_faits (cle, fait_par, comment) values (p_cle, auth.uid(), p_comment)
  on conflict (cle) do update set fait_par = excluded.fait_par, fait_le = now(), comment = excluded.comment;
end $$;

create or replace function public.diffusion_proposer_message(p_cle text, p_titre text, p_corps text, p_cible text default 'tous',
                                                             p_valeur text default null, p_url text default null) returns uuid
language plpgsql security definer set search_path = public as $$
-- (accueil_fil) la Communication prépare ; le bureau relit et envoie (diffusion_envoyer_message)
declare v_id uuid;
begin
  if not _diffusion_ok() then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_titre, ''))) < 3 then raise exception 'Donnez un titre (3 caractères au moins).'; end if;
  if p_cible not in ('tous','carte_active','sans_carte','village','pole','activite','nouveaux','bureau') then raise exception 'Destinataires inconnus.'; end if;
  if _libelle_interdit(p_titre || ' ' || coalesce(p_corps, '')) or _message_interdit(p_titre || ' ' || coalesce(p_corps, '')) then
    raise exception 'Ce message contient une mention interdite (RIB, n° de sécurité sociale, situation administrative…).' using hint = 'dk_message_interdit';
  end if;
  update diffusion_messages set statut = 'abandonne', traite_par = auth.uid(), traite_le = now()
   where cle = nullif(left(p_cle, 160), '') and statut = 'propose';
  insert into diffusion_messages (cle, titre, corps, cible, valeur, url, propose_par)
  values (nullif(left(p_cle, 160), ''), left(btrim(p_titre), 120), nullif(left(btrim(coalesce(p_corps, '')), 300), ''), p_cible,
          nullif(left(coalesce(p_valeur, ''), 80), ''), case when p_url like '/%' and p_url not like '//%' then left(p_url, 300) else '/espace' end, auth.uid())
  returning id into v_id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'message aux membres proposé', 'diffusion_messages', v_id::text, jsonb_build_object('cible', p_cible));
  return v_id;
end $$;

create or replace function public.diffusion_envoyer_message(p_id uuid, p_titre text default null, p_corps text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
-- (accueil_fil) le bureau envoie (mêmes règles que ecrire_aux_membres : 3 envois par jour, mentions interdites, heures calmes à l'envoi)
declare m diffusion_messages; r jsonb;
begin
  if not _diffusion_bureau() then raise exception 'Réservé au bureau (présidence, secrétariat, gouvernement).' using errcode = '42501'; end if;
  select * into m from diffusion_messages where id = p_id for update;
  if m.id is null then raise exception 'Message introuvable.'; end if;
  if m.statut <> 'propose' then raise exception 'Ce message est déjà envoyé ou abandonné.'; end if;
  r := ecrire_aux_membres(m.cible, m.valeur, coalesce(nullif(btrim(p_titre), ''), m.titre), coalesce(p_corps, m.corps), m.url, false, 'diffusion');
  update diffusion_messages set statut = 'envoye', traite_par = auth.uid(), traite_le = now(), envoi_id = (r->>'id')::uuid, nb = (r->>'nb')::int,
         titre = left(coalesce(nullif(btrim(p_titre), ''), m.titre), 120), corps = left(coalesce(p_corps, m.corps), 300)
   where id = p_id;
  return r;
end $$;

create or replace function public.diffusion_abandonner_message(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
-- (accueil_fil)
begin
  if not _diffusion_ok() then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;
  update diffusion_messages set statut = 'abandonne', traite_par = auth.uid(), traite_le = now() where id = p_id and statut = 'propose';
  if not found then raise exception 'Ce message est déjà envoyé ou abandonné.'; end if;
end $$;

-- La Communication publie une annonce écrite (brouillon) et habille un contenu (vraie photo ou texte court). Pas les avis de décès ni les
-- bonnes nouvelles (circuits du deuil et des familles, jamais de photo sans accord), jamais un contenu « Essai ».
create or replace function public._diffusion_contenu_ok(p_objet text, p_id uuid) returns void
language plpgsql stable security definer set search_path = public as $$
-- (accueil_fil)
declare v_titre text;
begin
  if p_objet = 'publication' then select titre into v_titre from publications where id = p_id;
  elsif p_objet = 'evenement' then select titre into v_titre from evenements where id = p_id;
  else raise exception 'Contenu inconnu.'; end if;
  if v_titre is null then raise exception 'Contenu introuvable.'; end if;
  if _titre_essai(v_titre) then raise exception 'Un contenu de démonstration ne se publie pas.'; end if;
  if p_objet = 'publication' and exists (select 1 from deuil_dossiers d where d.publication_id = p_id or d.publication_site_id = p_id) then
    raise exception 'Un avis de décès suit le circuit du deuil (l’accompagnant et la famille).'; end if;
  if exists (select 1 from annonces_bonne_nouvelle b where (p_objet = 'publication' and b.publication_id = p_id) or (p_objet = 'evenement' and b.evenement_id = p_id)) then
    raise exception 'Une bonne nouvelle suit le circuit des familles (Bonnes nouvelles à publier).'; end if;
  -- Vérification du 28/12 : la présentation d'une personne (organigramme) et le carnet de famille ne s'habillent pas (pas de photo sans accord) ;
  -- un brouillon se publie seulement s'il n'a jamais été publié et date de moins de 30 jours (un contenu retiré par le bureau ne revient pas
  -- par la Diffusion) ; une activité s'habille seulement si elle est publiée.
  if p_objet = 'publication' and exists (select 1 from publications p where p.id = p_id
       and (coalesce(p.action_url, '') like '/espace#organigramme/%' or coalesce(p.rubrique, '') = 'carnet')) then
    raise exception 'La présentation d’une personne et le carnet de famille ne passent pas par la Diffusion.'; end if;
  if p_objet = 'publication' and exists (select 1 from publications p where p.id = p_id and not p.publie
       and (p.publie_le is not null or p.created_at <= now() - interval '30 days')) then
    raise exception 'Cette annonce a été retirée ou date de plus de 30 jours : le bureau décide de la republier.'; end if;
  if p_objet = 'evenement' and not exists (select 1 from evenements e where e.id = p_id and e.statut = 'publie') then
    raise exception 'Cette activité n’est pas publiée.'; end if;
end $$;

create or replace function public.diffusion_publier_annonce(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
-- (accueil_fil)
begin
  if not _diffusion_ok() then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;
  perform _diffusion_contenu_ok('publication', p_id);
  if (select char_length(btrim(coalesce(titre, ''))) from publications where id = p_id) < 3 then raise exception 'Donnez d’abord un titre.'; end if;
  update publications set publie = true, publie_le = coalesce(publie_le, now()) where id = p_id and not publie;
  if not found then raise exception 'Cette annonce est déjà publiée.'; end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'annonce publiée (diffusion)', 'publications', p_id::text, null);
end $$;

create or replace function public.diffusion_habiller(p_objet text, p_id uuid, p_image text default null, p_texte text default null) returns void
language plpgsql security definer set search_path = public as $$
-- (accueil_fil) p_image : une photo déposée dans les médias de la maison (jamais d'illustration fabriquée) ; p_texte : deux phrases simples
declare v_img text := nullif(btrim(coalesce(p_image, '')), ''); v_txt text := nullif(btrim(coalesce(p_texte, '')), '');
begin
  if not _diffusion_ok() then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;
  perform _diffusion_contenu_ok(p_objet, p_id);
  if v_img is null and v_txt is null then raise exception 'Ajoutez une photo ou un texte.'; end if;
  if v_img is not null and (v_img !~ '^(https?://[^/[:space:]]+)?/storage/v1/object/public/medias/[^[:space:]]+$' or char_length(v_img) > 500) then
    raise exception 'La photo doit être déposée depuis le téléphone ou l’ordinateur (médias de la maison).'; end if;
  if v_txt is not null and (_libelle_interdit(v_txt) or _message_interdit(v_txt)) then
    raise exception 'Ce texte contient une mention interdite (RIB, n° de sécurité sociale, situation administrative…).' using hint = 'dk_message_interdit'; end if;
  if p_objet = 'publication' then
    update publications set image_url = coalesce(v_img, image_url), resume = coalesce(left(v_txt, 240), resume) where id = p_id;
  else
    update evenements set photo_url = coalesce(v_img, photo_url), accroche = coalesce(left(v_txt, 200), accroche) where id = p_id;
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'contenu habillé (diffusion)', p_objet, p_id::text,
          jsonb_build_object('photo', v_img is not null, 'texte', v_txt is not null));
end $$;

-- §7 DROITS -----------------------------------------------------------------------------------------------------------
do $droits$
declare f text;
begin
  -- actualites() et accueil_a_organiser() gardent leurs droits d'origine (create or replace ne les touche pas)
  foreach f in array array['public.taches_communication()',
                           'public.diffusion_marquer(text, text)', 'public.diffusion_proposer_message(text, text, text, text, text, text)',
                           'public.diffusion_envoyer_message(uuid, text, text)', 'public.diffusion_abandonner_message(uuid)',
                           'public.diffusion_publier_annonce(uuid)', 'public.diffusion_habiller(text, uuid, text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public._une_active(public.accueil_une)', 'public._une_actives(uuid)', 'public._une_fin_reprise(text, uuid)',
                           'public._accueil_fil_case()', 'public._accueil_une_plafond()', 'public._diffusion_ok()', 'public._diffusion_bureau()',
                           'public._diffusion_fait(text)', 'public._diffusion_quand(timestamptz)', 'public._diffusion_contenu_ok(text, uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $droits$;

-- §8 CONTRÔLES (bloquants : un seul échec et rien n'est écrit) -------------------------------------------------------
do $controles$
declare n int; s text;
begin
  -- signatures inchangées
  select pg_get_function_result('public.actualites(integer)'::regprocedure) into s;
  if s not like 'TABLE(cle text, genre text, id uuid, titre text, texte text, quand timestamp with time zone, lieu text, image text, pole_id text, rubrique text, slug text, lien text, lien_libelle text, une boolean, ordre integer, une_jusquau timestamp with time zone, membres boolean, src jsonb)' then
    raise exception 'CONTRÔLE : la signature de actualites() a changé (%).', s; end if;
  if (select prosrc from pg_proc where proname = 'actualites' and pronamespace = 'public'::regnamespace) not like '%(accueil_fil)%' then
    raise exception 'CONTRÔLE : actualites() n’est pas la version accueil_fil.'; end if;
  if (select count(*) from _accueil_fil_sauvegarde where fonction in ('actualites', 'accueil_a_organiser')) <> 2 then
    raise exception 'CONTRÔLE : les définitions d’origine ne sont pas sauvegardées.'; end if;
  -- plus aucune ancienne case cochée
  if exists (select 1 from publications where a_la_une) or exists (select 1 from evenements where a_la_une) then
    raise exception 'CONTRÔLE : une ancienne case « à la une » est encore cochée.'; end if;
  -- toute reprise créée porte une date de fin à venir
  if exists (select 1 from _accueil_fil_reprise r join accueil_une u on u.id = r.une_id where u.fin is null) then
    raise exception 'CONTRÔLE : une case reprise n’a pas de date de fin.'; end if;
  -- les reprises n'ont pas dépassé 3 contenus (s'il y en avait déjà plus avant, on n'en a ajouté aucun)
  if (select count(*) from _accueil_fil_reprise where une_id is not null and le > now() - interval '1 minute') > 0 and _une_actives() > 3 then
    raise exception 'CONTRÔLE : la reprise a porté « à la une » au-delà de 3 contenus.'; end if;
  -- déclencheurs en place
  select count(*) into n from pg_trigger where tgname in ('zz_accueil_fil_case', 'zz_accueil_une_plafond') and not tgisinternal;
  if n <> 3 then raise exception 'CONTRÔLE : % déclencheur(s) sur 3.', n; end if;
  -- les tâches de la Communication existent et restent fermées au public
  if has_function_privilege('anon', 'public.taches_communication()', 'execute') then raise exception 'CONTRÔLE : taches_communication() ouverte au visiteur.'; end if;
  if has_table_privilege('authenticated', 'public.diffusion_messages', 'select') then raise exception 'CONTRÔLE : diffusion_messages lisible en direct.'; end if;
  if not has_function_privilege('anon', 'public.actualites(integer)', 'execute') then raise exception 'CONTRÔLE : actualites() n’est plus lisible du site public.'; end if;
  -- les fonctions existantes non redéfinies sont intactes (même corps, toujours là)
  select count(*) into n from _af_empreintes e
   where not exists (select 1 from pg_proc p where p.oid::regprocedure::text = e.fonction and md5(p.prosrc) = e.empreinte);
  if n > 0 then raise exception 'CONTRÔLE : % fonction(s) existante(s) modifiée(s) ou disparue(s).', n; end if;
  -- appel à vide (sans personne connectée) : actualites répond, sans version membres
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from actualites(60) a where a.membres;
  if n > 0 then raise exception 'CONTRÔLE : le visiteur reçoit % contenu(s) réservé(s) aux membres.', n; end if;
  select count(*) into n from actualites(60) a where a.src->>'groupe' is null;
  if n > 0 then raise exception 'CONTRÔLE : % contenu(s) sans clé de groupe.', n; end if;
  perform set_config('request.jwt.claims', '', true);
end $controles$;

commit;

-- =====================================================================================================
-- RETOUR ARRIÈRE (à lancer d'un bloc, après sauvegarde ; défait exactement ce fichier). Pour l'extraire :
--   sed -n 's/^-- RA: //p' accueil_fil.sql > accueil_fil.retour_arriere.sql
-- Les tâches marquées faites et les messages proposés (diffusion_*) sont perdus ; les envois déjà partis restent dans envois_groupes.
-- =====================================================================================================
-- RA: begin;
-- RA: do $ra$
-- RA: declare d text;
-- RA: begin
-- RA:   if to_regclass('public._accueil_fil_sauvegarde') is null then raise exception 'accueil_fil n’est pas appliqué.'; end if;
-- RA:   -- les fonctions d'origine, telles qu'elles étaient
-- RA:   for d in select definition from public._accueil_fil_sauvegarde order by fonction loop execute d; end loop;
-- RA: end $ra$;
-- RA: drop trigger if exists zz_accueil_fil_case on public.publications;
-- RA: drop trigger if exists zz_accueil_fil_case on public.evenements;
-- RA: drop trigger if exists zz_accueil_une_plafond on public.accueil_une;
-- RA: -- les anciennes cases, cochées comme avant ; les lignes « à la une » créées par la reprise, retirées
-- RA: update public.publications p set a_la_une = true from public._accueil_fil_reprise r where r.objet = 'publication' and r.objet_id = p.id;
-- RA: update public.evenements e set a_la_une = true from public._accueil_fil_reprise r where r.objet = 'evenement' and r.objet_id = e.id;
-- RA: delete from public.accueil_une u using public._accueil_fil_reprise r where r.une_id = u.id and u.par is null;
-- RA: drop function if exists public.taches_communication();
-- RA: drop function if exists public.diffusion_marquer(text, text);
-- RA: drop function if exists public.diffusion_proposer_message(text, text, text, text, text, text);
-- RA: drop function if exists public.diffusion_envoyer_message(uuid, text, text);
-- RA: drop function if exists public.diffusion_abandonner_message(uuid);
-- RA: drop function if exists public.diffusion_publier_annonce(uuid);
-- RA: drop function if exists public.diffusion_habiller(text, uuid, text, text);
-- RA: drop function if exists public._diffusion_contenu_ok(text, uuid);
-- RA: drop function if exists public._diffusion_ok();
-- RA: drop function if exists public._diffusion_bureau();
-- RA: drop function if exists public._diffusion_fait(text);
-- RA: drop function if exists public._diffusion_quand(timestamptz);
-- RA: drop function if exists public._accueil_fil_case();
-- RA: drop function if exists public._accueil_une_plafond();
-- RA: drop function if exists public._une_fin_reprise(text, uuid);
-- RA: drop function if exists public._une_actives(uuid);
-- RA: drop function if exists public._une_active(public.accueil_une);
-- RA: drop table if exists public.diffusion_messages;
-- RA: drop table if exists public.diffusion_faits;
-- RA: drop table if exists public._accueil_fil_reprise;
-- RA: drop table if exists public._accueil_fil_sauvegarde;
-- RA: do $verif$ begin
-- RA:   if (select md5(prosrc) from pg_proc where proname = 'actualites' and pronamespace = 'public'::regnamespace) <> 'db5f14f6835677ac1b10bfa57b515260' then
-- RA:     raise exception 'RETOUR ARRIÈRE : actualites() n’est pas revenue à la version d’origine.'; end if;
-- RA:   if (select md5(prosrc) from pg_proc where proname = 'accueil_a_organiser' and pronamespace = 'public'::regnamespace) <> 'e660539f438d8a1c0878e0b478477562' then
-- RA:     raise exception 'RETOUR ARRIÈRE : accueil_a_organiser() n’est pas revenue à la version d’origine.'; end if;
-- RA: end $verif$;
-- RA: commit;
