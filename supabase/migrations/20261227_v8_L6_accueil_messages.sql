-- =====================================================================================================
-- V8 · Lot L6 — Messagerie façon grande appli, accueil, PAGE D'ACTUALITÉ (27/12/2026)
-- Fichier : v8_L6_accueil_messages.sql   ·   rejouable   ·   une transaction
-- À appliquer APRÈS : v8_urgences.sql, v8_L0_socle.sql (et, en production : L1, L4, L2, L3 selon C.3).
-- Utilise mettre_en_avant() de L2 s'il est là (sinon applique la même règle) ; compatible avec L1 à L5 (testé sur la chaîne U → L0 → L1 → L4 → L2 → L3 → L6).
--
-- Sources : V8-niveau-grande-appli.md (G2, G3), V8-membre-famille.md (A2, A5, A7, A10),
--           demande du président du 27/12 11 h 04 et précision de 11 h 08 (actualités).
--
-- Sections
--   §1  Messagerie : messages retirés, lecture par salon, liste des conversations, non-lus, notification → conversation
--   §2  Famille : notifications de rattachement et de fusion, _fusionner corrigé, répertoire sans accents
--   §3  Actualités : « Mettre en avant sur l'accueil » (avec date de fin) aligné sur le contrat de L2 (colonnes
--       mise_en_avant* des ressources et offres), annonces et activités dans accueil_une, ordre arbitré par la Communication,
--       fil unifié (publications, activités, ressources, offres), « Pour vous » (ce qui a été envoyé à la personne)
--   §4  Droits
--   Fin : contrôles après application et retour arrière (en commentaire)
--
-- Règles de la maison respectées : le gouvernement ne lit jamais une conversation privée (aucune fonction ne lui
-- en ouvre le contenu) ; aucun contenu « Essai · » n'est jamais mis en avant ni affiché dans le fil ;
-- les offres restent réservées aux porteurs de la carte ; « Pour vous » ne montre que ce qu'un pôle a envoyé
-- (recommandations, qui exigent déjà l'accord de partage de la famille avec les pôles).
-- =====================================================================================================
begin;

-- =====================================================================================================
-- §1 MESSAGERIE
-- =====================================================================================================

-- 1.1 Message retiré par son auteur (suppression douce, l'original reste pour la modération).
--     Mêmes définitions que le lot communauté (L5, §D) : ses « if not exists » et « create or replace »
--     passeront sans conflit après celui-ci.
alter table public.messages add column if not exists retire_le timestamptz;
alter table public.messages add column if not exists retire_par uuid references public.profils(id) on delete set null;
alter table public.messages add column if not exists retire_motif text;

create table if not exists public.moderation_originaux (
  type_contenu text not null,
  contenu_id uuid not null,
  original text,
  masque_le timestamptz not null default now(),
  automatique boolean not null default false,
  primary key (type_contenu, contenu_id)
);
alter table public.moderation_originaux enable row level security;
revoke all on public.moderation_originaux from anon, authenticated;

create or replace function public.retirer_mon_message(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m messages;
begin
  select * into m from messages where id = p_id;
  if m.id is null or m.auteur_id is distinct from auth.uid() then raise exception 'Message introuvable.'; end if;
  if m.retire_le is not null then return; end if;
  insert into moderation_originaux (type_contenu, contenu_id, original) values ('message', m.id, m.contenu) on conflict do nothing;
  update messages set contenu = 'Message retiré par son auteur.', retire_le = now(), retire_par = auth.uid(), retire_motif = 'auteur' where id = m.id;
end $$;

-- 1.2 Où chaque membre en est de sa lecture, salon par salon.
--     Table À PART de canal_membres : canal_membres donne l'ACCÈS (peut_lire_canal) et la liste des destinataires
--     des notifications. Y écrire une ligne « lu » pour un salon de pôle ou « La maison » donnerait un accès
--     durable à quelqu'un qui quitte le pôle ou dont la carte expire. Ici, la ligne ne donne aucun droit.
create table if not exists public.canal_lectures (
  canal_id uuid not null references public.canaux(id) on delete cascade,
  profil_id uuid not null references public.profils(id) on delete cascade,
  lu_jusquau timestamptz not null default now(),
  primary key (canal_id, profil_id)
);
alter table public.canal_lectures enable row level security;
revoke all on public.canal_lectures from anon, authenticated;

-- Depuis quand un message compte comme « non lu » pour moi dans ce salon
create or replace function public._lu_jusquau(p_canal uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select lu_jusquau from canal_lectures where canal_id = p_canal and profil_id = auth.uid()),
    (select lu_jusquau from canal_membres where canal_id = p_canal and profil_id = auth.uid()),
    -- jamais ouvert : 14 jours au plus, et rien d'avant la signature de la charte
    greatest(now() - interval '14 days', coalesce((select charte_signee_le from profils where id = auth.uid()), now())));
$$;

-- Ai-je bloqué ce membre ? (table « blocages » du lot L4 ; sans elle : non)
create or replace function public._l6_bloque(p_autre uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if to_regclass('public.blocages') is null then return false; end if;
  return exists (select 1 from blocages where profil_id = auth.uid() and bloque_id = p_autre);
end $$;

-- 1.3 Liste des conversations (façon WhatsApp) : nom de l'AUTRE pour une conversation privée, aperçu du dernier
--     message (jamais le texte d'un message retiré), heure, nombre de non-lus.
drop function if exists public.mes_conversations();
create or replace function public.mes_conversations()
returns table (id uuid, type text, section text, nom text, description text, lecture_seule boolean, peut_ecrire boolean,
               pole_id text, autre_id uuid, bloque boolean, dernier_contenu text, dernier_auteur text, dernier_moi boolean,
               dernier_le timestamptz, non_lus int, ordre int)
language sql stable security definer set search_path = public as $$
  select k.id, k.type::text,
         case when k.type = 'prive' then 'prive' when k.type = 'annonces' then 'annonces' when k.type = 'pole' then 'pole' else 'salon' end,
         case when k.type = 'prive' then coalesce(nom_affiche(a.autre), 'Ancien membre') else k.nom end,
         case when k.type = 'prive' then null else k.description end,
         k.lecture_seule,
         (not k.lecture_seule or est_gouvernement()),
         k.pole_id,
         a.autre,
         coalesce(a.autre is not null and _l6_bloque(a.autre), false),
         case when d.id is null then null when d.retire_le is not null then 'Message retiré.' else left(d.contenu, 160) end,
         case when d.id is null then null when d.auteur_id = auth.uid() then 'Vous' else d.auteur_nom end,
         d.auteur_id = auth.uid(),
         d.created_at,
         (select count(*)::int from (select 1 from messages x
            where x.canal_id = k.id and x.auteur_id is distinct from auth.uid() and x.retire_le is null
              and x.created_at > _lu_jusquau(k.id) limit 99) z),
         k.ordre
    from canaux k
    left join lateral (select m.profil_id as autre from canal_membres m
                        where k.type = 'prive' and m.canal_id = k.id and m.profil_id <> auth.uid() limit 1) a on true
    left join lateral (select x.id, x.contenu, x.auteur_id, x.auteur_nom, x.created_at, x.retire_le
                         from messages x where x.canal_id = k.id order by x.created_at desc limit 1) d on true
   where auth.uid() is not null and peut_lire_canal(k.id)
   order by coalesce(d.created_at, k.created_at) desc;
$$;

-- 1.4 J'ai ouvert ce salon : tout ce qui précède est lu.
create or replace function public.marquer_canal_lu(p_canal uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not peut_lire_canal(p_canal) then raise exception 'Salon introuvable.'; end if;
  insert into canal_lectures (canal_id, profil_id, lu_jusquau) values (p_canal, auth.uid(), now())
  on conflict (canal_id, profil_id) do update set lu_jusquau = excluded.lu_jusquau;
  -- garder canal_membres.lu_jusquau cohérent quand la ligne existe déjà (sans jamais en créer)
  update canal_membres set lu_jusquau = now() where canal_id = p_canal and profil_id = auth.uid();
end $$;

-- 1.5 Pastille de l'onglet Messages
create or replace function public.messages_non_lus() returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(non_lus), 0)::int from mes_conversations() where not bloque;
$$;

-- 1.6 La notification d'un message ouvre la conversation, pas « Annonces officielles » (membre-famille A10)
create or replace function public._notif_message_canal()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare k canaux; dest uuid[]; n int; auteur text;
begin
  begin
    select * into k from canaux where id = new.canal_id;
    if k.id is null or k.type not in ('prive','groupe') or coalesce(k.ouvert_a_tous, false) then return null; end if;
    select count(*), array_agg(profil_id) into n, dest from canal_membres where canal_id = k.id;
    if n = 0 or n > 30 then return null; end if;
    auteur := coalesce(nullif(btrim(new.auteur_nom), ''), 'Un membre');
    perform notifier(dest, case when k.type = 'prive' then 'message.prive' else 'message.groupe' end,
      case when k.type = 'prive' then 'Message de ' || auteur else left(k.nom, 60) || ' : nouveau message' end,
      case when k.type = 'prive' then left(new.contenu, 140) else auteur || ' : ' || left(new.contenu, 120) end,
      '/espace#messages/' || k.id,
      'canal:' || k.id || ':' || to_char(now(), 'YYYYMMDDHH24') || ':' || (extract(minute from now())::int / 15), 1::smallint);
  exception when others then raise log '_notif_message_canal : %', sqlerrm;
  end;
  return null;
end $function$;

-- =====================================================================================================
-- §2 FAMILLE (membre-famille A2, A5, A7)
-- =====================================================================================================

-- 2.1 Demande de rattachement : la personne visée est prévenue, puis le demandeur reçoit la réponse
create or replace function public._notif_rattachement() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare rel text;
begin
  begin
    rel := case new.relation::text when 'parent' then 'son père ou sa mère' when 'enfant' then 'son fils ou sa fille'
                                   when 'conjoint' then 'son conjoint' else 'son frère ou sa sœur' end;
    if tg_op = 'INSERT' and new.statut = 'en_attente' then
      perform notifier(array[new.cible_id], 'famille.rattachement', nom_affiche(new.demandeur_id) || ' veut relier sa fiche à la vôtre',
        'Il ou elle dit que vous êtes ' || rel || '. Confirmez ou refusez dans « Ma famille ».', '/espace#famille',
        'ratt:' || new.id, 1::smallint);
    elsif tg_op = 'UPDATE' and old.statut = 'en_attente' and new.statut in ('acceptee', 'refusee') then
      perform notifier(array[new.demandeur_id], 'famille.rattachement_reponse',
        case when new.statut = 'acceptee' then nom_affiche(new.cible_id) || ' a confirmé le lien' else nom_affiche(new.cible_id) || ' n’a pas confirmé le lien' end,
        case when new.statut = 'acceptee' then 'Vos fiches sont reliées : votre fromager est à jour.' else null end, '/espace#famille',
        'ratt-r:' || new.id, 1::smallint);
    end if;
  exception when others then raise log '_notif_rattachement : %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists zz_notif_rattachement on public.demandes_rattachement;
create trigger zz_notif_rattachement after insert or update on public.demandes_rattachement
  for each row execute function public._notif_rattachement();

-- 2.2 Proposition de fusion de deux fiches : le créateur de la fiche existante est prévenu, puis l'auteur de la proposition
create or replace function public._notif_fusion() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  begin
    -- Intégration (L4) : « C'est moi » (c_est_moi) envoie sa propre notification, plus précise : pas de doublon
    if tg_op = 'INSERT' and new.statut = 'en_attente' and new.cible is not null
       and coalesce(current_setting('dk.c_est_moi', true), '') <> '1' then
      perform notifier(array[new.cible], 'famille.fusion', nom_affiche(new.propose_par) || ' pense qu’une fiche est en double',
        'Deux fiches semblent être la même personne : « ' || coalesce(_nom_personne(new.fiche_existante), 'une fiche') ||
        ' ». Confirmez ou refusez dans « Ma famille ».', '/espace#famille', 'fusion:' || new.id, 1::smallint);
    elsif tg_op = 'UPDATE' and old.statut = 'en_attente' and new.statut in ('acceptee', 'refusee', 'tranchee') then
      perform notifier(array[new.propose_par], 'famille.fusion_reponse',
        case when new.statut = 'refusee' then 'Les deux fiches restent séparées' else 'Les deux fiches n’en font plus qu’une' end,
        null, '/espace#famille', 'fusion-r:' || new.id, 1::smallint);
    end if;
  exception when others then raise log '_notif_fusion : %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists zz_notif_fusion on public.propositions_fusion;
create trigger zz_notif_fusion after insert or update on public.propositions_fusion
  for each row execute function public._notif_fusion();

-- 2.3 _fusionner : un enfant ne perd plus son parent lors d'une fusion (membre-famille A2).
--     Le lien absorbé est retiré AVANT d'être recopié (sinon « déjà deux parents de naissance » l'avale) ;
--     un échec n'est plus avalé en silence : il est écrit au journal.
create or replace function public._fusionner(garder uuid, absorber uuid)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare prev text; l liens; a personnes; gv personnes; mineur boolean;
begin
  if garder = absorber then return; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  select * into a from personnes where id = absorber;
  mineur := personne_mineure(garder) or personne_mineure(absorber);
  for l in select * from liens where de_id = absorber or vers_id = absorber loop
    begin
      delete from liens where id = l.id;
      if l.de_id = absorber and l.vers_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (garder, l.vers_id, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      elsif l.vers_id = absorber and l.de_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (l.de_id, garder, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      end if;
    exception when others then
      insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
      values (auth.uid(), coalesce(nom_affiche(auth.uid()), 'système'), 'lien non repris (fusion)', 'personnes', garder::text,
              jsonb_build_object('de', l.de_id, 'vers', l.vers_id, 'type', l.type, 'erreur', left(sqlerrm, 200)));
    end;
  end loop;
  insert into foyer_membres (foyer_id, personne_id, role)
    select foyer_id, garder, role from foyer_membres where personne_id = absorber on conflict do nothing;
  update personnes pg set
    sexe = coalesce(pg.sexe, a.sexe), village_id = coalesce(pg.village_id, a.village_id),
    lieu_naissance = coalesce(pg.lieu_naissance, a.lieu_naissance), pays_naissance = coalesce(pg.pays_naissance, a.pays_naissance),
    annee_arrivee_france = coalesce(pg.annee_arrivee_france, a.annee_arrivee_france),
    annee_naissance = case when mineur then greatest(pg.annee_naissance, a.annee_naissance)
                           else coalesce(pg.annee_naissance, a.annee_naissance) end,
    date_naissance = case when mineur then greatest(pg.date_naissance, a.date_naissance)
                          else coalesce(pg.date_naissance, a.date_naissance) end,
    mineur_declare = mineur or coalesce(pg.mineur_declare, false) or coalesce(a.mineur_declare, false),
    photo_path = coalesce(pg.photo_path, a.photo_path),
    visibilite = case when pg.visibilite = 'foyer' or a.visibilite = 'foyer' then 'foyer'::visibilite_personne
                      else coalesce(pg.visibilite, a.visibilite) end,
    decede = coalesce(pg.decede, false) or coalesce(a.decede, false),
    date_deces = coalesce(pg.date_deces, a.date_deces), annee_deces = coalesce(pg.annee_deces, a.annee_deces),
    nom = coalesce(pg.nom, a.nom), nom_usage = coalesce(pg.nom_usage, a.nom_usage),
    telephone = coalesce(pg.telephone, a.telephone), email = coalesce(pg.email, a.email), ville = coalesce(pg.ville, a.ville),
    pays_residence = coalesce(pg.pays_residence, a.pays_residence),
    activite = coalesce(pg.activite, a.activite), metier = coalesce(pg.metier, a.metier), logement = coalesce(pg.logement, a.logement),
    classe = coalesce(pg.classe, a.classe), etablissement = coalesce(pg.etablissement, a.etablissement),
    besoins_codes = case when cardinality(pg.besoins_codes) = 0 then a.besoins_codes else pg.besoins_codes end,
    village2_id = coalesce(pg.village2_id, a.village2_id), village2_type = coalesce(pg.village2_type, a.village2_type),
    notes = coalesce(pg.notes, a.notes)
   where pg.id = garder;
  select * into gv from personnes where id = garder;
  if gv.profil_id is not null then
    update profils pr set
      date_naissance = coalesce(pr.date_naissance, gv.date_naissance),
      telephone = coalesce(nullif(pr.telephone, ''), gv.telephone),
      ville = coalesce(nullif(pr.ville, ''), gv.ville),
      metier = coalesce(nullif(pr.metier, ''), gv.metier),
      nom_usage = coalesce(pr.nom_usage, gv.nom_usage),
      activite = coalesce(pr.activite, gv.activite),
      logement = coalesce(pr.logement, gv.logement),
      village_id = coalesce(pr.village_id, gv.village_id),
      village2_id = coalesce(pr.village2_id, gv.village2_id),
      village2_type = coalesce(pr.village2_type, gv.village2_type)
     where pr.id = gv.profil_id;
  end if;
  perform _reporter_dossier(garder, absorber);
  update personnes_fusionnees set gardee = garder where gardee = absorber;
  insert into personnes_fusionnees (absorbee, gardee) values (absorber, garder)
  on conflict (absorbee) do update set gardee = excluded.gardee, le = now();
  delete from personnes where id = absorber;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
end $function$;

-- 2.4 Répertoire : « dieme » trouve « Diémé » (membre-famille A7). Seule la comparaison change.
create or replace function public.repertoire(p_recherche text DEFAULT NULL::text, p_ville text DEFAULT NULL::text, p_departement text DEFAULT NULL::text, p_village_id integer DEFAULT NULL::integer, p_competence text DEFAULT NULL::text, p_langue text DEFAULT NULL::text, p_limite integer DEFAULT 50, p_decalage integer DEFAULT 0)
 RETURNS TABLE(id uuid, prenom text, nom text, ville text, departement text, village text, metier text, competences text[], langues text[], precisions text, cote_mere text, village2 text, telephone text, personne_id uuid, photo text, fromager boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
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
       and (p_recherche is null or extensions.unaccent(lower(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'') || ' ' || coalesce(p.nom_usage,'') || ' ' || coalesce(p.metier,''))) like extensions.unaccent(lower(q)))
       and (p_ville is null or p.ville ilike p_ville)
       and (p_departement is null or p.departement = p_departement)
       and (p_village_id is null or (_village_filtrable(p_village_id) and (p.village_id = p_village_id or p.village2_id = p_village_id)))
       and (p_competence is null or p_competence = any(p.competences_codes))
       and (p_langue is null or exists (select 1 from unnest(_langues_visibles(p.langues_codes, p.id)) lx
                                          join ref_langues rl on rl.code = lx where p_langue in (rl.code, rl.parent)))
     order by p.nom, p.prenom
     limit least(greatest(coalesce(p_limite, 50), 1), 100) offset greatest(coalesce(p_decalage, 0), 0);
end $function$;

-- =====================================================================================================
-- §3 ACTUALITÉS : « Mettre en avant sur l'accueil »
-- =====================================================================================================
-- Aligné sur le CONTRAT DE L2 (v8_L2_demandes_poles.sql §16) :
--   * Valider n'est pas diffuser (président, 11 h 08). Pour une RESSOURCE ou une OFFRE, l'état « sur l'accueil »
--     vit dans les colonnes de L2 : mise_en_avant, mise_en_avant_jusqu_au, mise_en_avant_par, mise_en_avant_le,
--     posées par trier_a_trier(…, p_accueil) ou mettre_en_avant(objet, id, oui, jusqu_au) (fonctions de L2, non modifiées ici).
--     Les colonnes sont redéclarées ci-dessous à l'identique (« if not exists ») pour que ce fichier passe aussi sans L2.
--   * Pour une ANNONCE (publication) ou une ACTIVITÉ, la mise en avant avec date de fin vit dans public.accueil_une
--     (L2 ne couvre pas ces contenus). « À la une » historique (publications.a_la_une, evenements.a_la_une) reste lu.
--   * La Communication (avec le gouvernement et le secrétariat) arbitre l'ORDRE de tout ce qui est en avant :
--     accueil_une.ordre, pour les quatre sortes de contenus (une ligne « ordre seul » pour une ressource ou une offre).
--   * Point d'entrée unique du front : mettre_sur_accueil(objet, id, jusqu_au, public) et retirer_de_l_accueil(objet, id) ;
--     pour une ressource ou une offre, elles passent par mettre_en_avant() de L2 (mêmes droits, mêmes règles).
--   * Lecture : actualites() (fil public et membre), pour_moi() (ce qui a été envoyé à la personne).
--   * Jamais un titre « Essai » : ni en avant, ni dans le fil.

alter table public.ressources add column if not exists mise_en_avant boolean not null default false;
alter table public.ressources add column if not exists mise_en_avant_jusqu_au date;
alter table public.ressources add column if not exists mise_en_avant_par uuid references public.profils(id) on delete set null;
alter table public.ressources add column if not exists mise_en_avant_le timestamptz;
alter table public.offres_pro add column if not exists mise_en_avant boolean not null default false;
alter table public.offres_pro add column if not exists mise_en_avant_jusqu_au date;
alter table public.offres_pro add column if not exists mise_en_avant_par uuid references public.profils(id) on delete set null;
alter table public.offres_pro add column if not exists mise_en_avant_le timestamptz;

create table if not exists public.accueil_une (
  id uuid primary key default gen_random_uuid(),
  objet text not null check (objet in ('publication','evenement','ressource','offre')),
  objet_id uuid not null,
  pole_id text references public.poles(id) on delete set null,
  public boolean not null default false,   -- ressource : aussi sur le site public (sinon membres) ; autres contenus : suit le contenu
  debut timestamptz not null default now(),
  fin timestamptz,                         -- annonce, activité : obligatoire (contrôlé par la fonction) ; ressource, offre : null (L2 décide)
  ordre int,                               -- fixé par la Communication ; null = après, le plus récent d'abord
  par uuid references public.profils(id) on delete set null,
  created_at timestamptz not null default now(),
  retire_le timestamptz,
  retire_par uuid references public.profils(id) on delete set null,
  unique (objet, objet_id)
);
alter table public.accueil_une enable row level security;
revoke all on public.accueil_une from anon, authenticated;   -- par les fonctions seulement

-- Un titre d'essai (« Essai · … », « essai : … », « ESSAI ») ne va jamais sur l'accueil
create or replace function public._titre_essai(t text) returns boolean
language sql immutable set search_path = public as $$ select coalesce(t, '') ~* '^\s*essai([^[:alpha:]]|$)' $$;

create or replace function public._auj_paris() returns date
language sql stable set search_path = public as $$ select (now() at time zone 'Europe/Paris')::date $$;

-- Qui arbitre l'ordre de l'accueil (et peut retirer n'importe quel contenu de l'accueil)
create or replace function public._peut_ordonner_accueil() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (est_gouvernement() or est_secretariat() or est_equipe_pole('communication'));
$$;

-- Qui pousse une annonce ou une activité de ce pôle : le pôle (hors jeune relève), la Communication, le secrétariat, le gouvernement
create or replace function public._peut_mettre_en_avant(p_pole text) returns boolean
language sql stable security definer set search_path = public as $$
  select _peut_ordonner_accueil() or (auth.uid() is not null and p_pole is not null and est_equipe_pole(p_pole));
$$;

-- Ressource ou offre : même règle que mettre_en_avant() de L2 (appelée si elle existe, sinon appliquée ici à l'identique)
create or replace function public._l2_mettre_en_avant(p_objet text, p_id uuid, p_oui boolean, p_jusqu_au date) returns void
language plpgsql security definer set search_path = public as $$
declare v_pole text;
begin
  if to_regprocedure('public.mettre_en_avant(text,uuid,boolean,date)') is not null then
    execute 'select public.mettre_en_avant($1, $2, $3, $4)' using p_objet, p_id, p_oui, p_jusqu_au;
    return;
  end if;
  if p_objet = 'ressource' then
    select pole_id into v_pole from ressources where id = p_id and statut = 'validee';
    if v_pole is null or not (est_equipe_pole(v_pole) or est_gouvernement()) then raise exception 'Réservé à l’équipe du pôle, pour une ressource diffusée.'; end if;
    update ressources set mise_en_avant = coalesce(p_oui, false), mise_en_avant_jusqu_au = case when p_oui then p_jusqu_au end,
           mise_en_avant_par = case when p_oui then auth.uid() end, mise_en_avant_le = case when p_oui then now() end where id = p_id;
  else
    if not (est_gouvernement() or dirige_le_pole('entrepreneuriat')) or not exists (select 1 from offres_pro where id = p_id and statut = 'ouverte') then
      raise exception 'Réservé à la direction Entrepreneuriat, pour une offre publiée.'; end if;
    update offres_pro set mise_en_avant = coalesce(p_oui, false), mise_en_avant_jusqu_au = case when p_oui then p_jusqu_au end,
           mise_en_avant_par = case when p_oui then auth.uid() end, mise_en_avant_le = case when p_oui then now() end where id = p_id;
  end if;
end $$;

-- « Mettre en avant sur l'accueil » jusqu'au jour donné inclus (heure de Paris), 90 jours au plus.
-- p_public ne compte que pour une ressource (aussi sur le site public) ; une offre reste réservée aux porteurs de la carte.
-- Intégration (L2b) : la ressource « L'avocate de la famille » (avocate_reglage.ressource_id) n'est JAMAIS montrée sur le site
-- public (aucun nom d'avocate hors de l'espace membre). Lecture dynamique : sans L2b, renvoie faux.
create or replace function public._ressource_avocate(p uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r boolean := false;
begin
  if p is null or to_regclass('public.avocate_reglage') is null then return false; end if;
  execute 'select exists (select 1 from public.avocate_reglage where ressource_id = $1)' into r using p;
  return coalesce(r, false);
end $$;
revoke all on function public._ressource_avocate(uuid) from public, anon, authenticated;

create or replace function public.mettre_sur_accueil(p_objet text, p_id uuid, p_jusqu_au date, p_public boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_titre text; v_pole text; v_ok boolean; v_raison text; v_fin timestamptz; v_lim date;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  if p_jusqu_au is null or p_jusqu_au < _auj_paris() then raise exception 'Choisissez une date de fin à venir.'; end if;
  if p_jusqu_au > _auj_paris() + 90 then raise exception 'La mise en avant dure au plus 90 jours.'; end if;
  if p_objet = 'publication' then
    select titre, pole_id, publie into v_titre, v_pole, v_ok from publications where id = p_id;
    v_raison := 'Publiez d’abord cette annonce.';
  elsif p_objet = 'evenement' then
    select titre, pole_id, statut = 'publie' into v_titre, v_pole, v_ok from evenements where id = p_id;
    v_raison := 'Publiez d’abord cette activité.';
  elsif p_objet = 'ressource' then
    select titre, pole_id, statut = 'validee', date_limite into v_titre, v_pole, v_ok, v_lim from ressources where id = p_id;
    v_raison := 'Validez d’abord cette ressource.';
  elsif p_objet = 'offre' then
    select titre, 'entrepreneuriat', statut = 'ouverte' into v_titre, v_pole, v_ok from offres_pro where id = p_id;
    v_raison := 'Cette offre n’est plus ouverte.';
  else raise exception 'Contenu inconnu.';
  end if;
  if v_titre is null then raise exception 'Contenu introuvable.'; end if;
  if _titre_essai(v_titre) then raise exception 'Un contenu d’essai ne va pas sur l’accueil.'; end if;
  if p_objet in ('ressource', 'offre') then
    if v_lim is not null and v_lim < _auj_paris() then raise exception 'La date limite de cette ressource est passée.'; end if;
    if p_objet = 'ressource' and coalesce(p_public, false) and _ressource_avocate(p_id) then
      raise exception 'La carte de l’avocate reste réservée aux membres : elle ne va pas sur le site public.';
    end if;
    perform _l2_mettre_en_avant(p_objet, p_id, true, least(p_jusqu_au, coalesce(v_lim, p_jusqu_au)));   -- droits et état : règle de L2
    insert into accueil_une as a (objet, objet_id, pole_id, public, par)
    values (p_objet, p_id, v_pole, p_objet = 'ressource' and coalesce(p_public, false), auth.uid())
    on conflict (objet, objet_id) do update set public = excluded.public, pole_id = excluded.pole_id, par = excluded.par,
      ordre = case when a.retire_le is not null then null else a.ordre end, retire_le = null, retire_par = null,
      debut = case when a.retire_le is not null then now() else a.debut end;
  else
    if not _peut_mettre_en_avant(v_pole) then raise exception 'Réservé au pôle de ce contenu, à la Communication et au bureau.' using errcode = '42501'; end if;
    if not coalesce(v_ok, false) then raise exception '%', v_raison; end if;
    v_fin := ((p_jusqu_au + 1)::timestamp at time zone 'Europe/Paris');
    insert into accueil_une as a (objet, objet_id, pole_id, fin, par)
    values (p_objet, p_id, v_pole, v_fin, auth.uid())
    on conflict (objet, objet_id) do update set fin = excluded.fin, pole_id = excluded.pole_id, par = excluded.par,
      debut = case when a.retire_le is not null or a.fin <= now() then now() else a.debut end,
      ordre = case when a.retire_le is not null or a.fin <= now() then null else a.ordre end,
      retire_le = null, retire_par = null;
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'mise en avant sur l’accueil', p_objet, p_id::text, jsonb_build_object('jusqu_au', p_jusqu_au));
end $$;

-- Retirer de l'accueil (sans dépublier) : le pôle du contenu (règle de L2 pour une ressource ou une offre), ou la Communication
create or replace function public.retirer_de_l_accueil(p_objet text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_pole text;
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  if p_objet in ('ressource', 'offre') then
    if _peut_ordonner_accueil() then
      if p_objet = 'ressource' then update ressources set mise_en_avant = false where id = p_id;
      else update offres_pro set mise_en_avant = false where id = p_id; end if;
    else
      perform _l2_mettre_en_avant(p_objet, p_id, false, null);
    end if;
  elsif p_objet in ('publication', 'evenement') then
    select pole_id into v_pole from accueil_une where objet = p_objet and objet_id = p_id;
    if not _peut_mettre_en_avant(v_pole) then raise exception 'Réservé au pôle de ce contenu, à la Communication et au bureau.' using errcode = '42501'; end if;
  else raise exception 'Contenu inconnu.';
  end if;
  update accueil_une set retire_le = now(), retire_par = auth.uid(), ordre = null where objet = p_objet and objet_id = p_id and retire_le is null;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'retrait de l’accueil', p_objet, p_id::text, null);
end $$;

-- La Communication fixe l'ordre. p_cles = « objet:uuid » dans l'ordre voulu (ex. 'ressource:…', 'evenement:…').
-- Ce qui n'est pas dans la liste repasse « sans ordre ».
create or replace function public.ordonner_accueil(p_cles text[]) returns void
language plpgsql security definer set search_path = public as $$
declare k text; i int := 0; v_objet text; v_id uuid;
begin
  if not _peut_ordonner_accueil() then raise exception 'L’ordre de l’accueil est fixé par la Communication.' using errcode = '42501'; end if;
  update accueil_une set ordre = null where ordre is not null;
  foreach k in array coalesce(p_cles, '{}') loop
    i := i + 1;
    v_objet := split_part(k, ':', 1);
    begin v_id := split_part(k, ':', 2)::uuid; exception when others then raise exception 'Clé inconnue : %', left(k, 60); end;
    if v_objet not in ('publication','evenement','ressource','offre') then raise exception 'Clé inconnue : %', left(k, 60); end if;
    insert into accueil_une as a (objet, objet_id, ordre, par,
      pole_id) values (v_objet, v_id, i, auth.uid(),
      case v_objet when 'publication' then (select pole_id from publications where id = v_id)
                   when 'evenement' then (select pole_id from evenements where id = v_id)
                   when 'ressource' then (select pole_id from ressources where id = v_id) else 'entrepreneuriat' end)
    on conflict (objet, objet_id) do update set ordre = excluded.ordre;
  end loop;
end $$;

-- Le fil d'actualité, pour la personne qui regarde (visiteur ou membre).
--   annonces et activités publiées : comme aujourd'hui (publiques, ou membre ayant signé la charte) ;
--   ressources : seulement mises en avant (colonnes de L2) ; visiteurs seulement si poussées « aussi au public » ;
--   offres : seulement mises en avant, et seulement pour les porteurs de la carte ;
--   jamais un titre « Essai ».
-- une = en avant (date de fin non passée) ou « À la une » historique ; ordre = arbitrage de la Communication.
-- src = colonnes utiles à l'affichage (affiche d'une activité, lien d'une annonce), déjà lisibles par l'API.
create or replace function public.actualites(p_limite int default 40)
returns table (cle text, genre text, id uuid, titre text, texte text, quand timestamptz, lieu text, image text,
               pole_id text, rubrique text, slug text, lien text, lien_libelle text, une boolean, ordre int,
               une_jusquau timestamptz, membres boolean, src jsonb)
language plpgsql stable security definer set search_path = public as $$
declare v_membre boolean := auth.uid() is not null and a_signe_charte();
        v_carte boolean := auth.uid() is not null and porte_la_carte();
        n int := least(greatest(coalesce(p_limite, 40), 1), 100);
        j date := _auj_paris();
begin
  return query
  with a as (select * from accueil_une x where x.retire_le is null)
  select * from (
    (select 'a' || p.id::text, 'annonce'::text, p.id, p.titre, p.resume, p.publie_le, null::text, p.image_url, p.pole_id,
            coalesce(p.rubrique, 'information'), p.slug,
            case when p.action_url ~* '^(https://|/[^/])' then p.action_url end, p.action_libelle,
            (coalesce(a.fin > now(), false) or coalesce(p.a_la_une, false)), case when a.fin > now() then a.ordre end,
            case when a.fin > now() then a.fin end, not p.public,
            jsonb_build_object('id', p.id, 'slug', p.slug, 'rubrique', p.rubrique, 'action', p.action, 'action_libelle', p.action_libelle,
                               'action_url', p.action_url, 'evenement_id', p.evenement_id, 'publie_le', p.publie_le, 'pole_id', p.pole_id)
       from publications p left join a on a.objet = 'publication' and a.objet_id = p.id
      where p.publie and (p.public or v_membre) and not _titre_essai(p.titre)
      order by (coalesce(a.fin > now(), false) or coalesce(p.a_la_une, false)) desc, p.publie_le desc nulls last limit n)
    union all
    (select 'e' || e.id::text, 'evenement', e.id, e.titre, e.accroche, e.debut, e.lieu, e.photo_url, e.pole_id,
            case when e.type in ('cours','atelier') then 'cours' else 'evenement' end, e.slug, null, null,
            (coalesce(a.fin > now(), false) or coalesce(e.a_la_une, false)), case when a.fin > now() then a.ordre end,
            case when a.fin > now() then a.fin end, not e.public,
            jsonb_build_object('id', e.id, 'slug', e.slug, 'titre', e.titre, 'accroche', e.accroche, 'lieu', e.lieu, 'debut', e.debut,
                               'fin', e.fin, 'seances', e.seances, 'type', e.type, 'pole_id', e.pole_id, 'photo_url', e.photo_url,
                               'statut', e.statut, 'public', e.public, 'affiche', e.affiche, 'affiche_statut', e.affiche_statut,
                               'age_min', e.age_min, 'age_max', e.age_max, 'tarif', e.tarif, 'prix_carte', e.prix_carte, 'a_la_une', e.a_la_une)
       from evenements e left join a on a.objet = 'evenement' and a.objet_id = e.id
      where e.statut = 'publie' and (e.public or v_membre) and not _titre_essai(e.titre)
        and e.slug is distinct from 'forum-2027-cache'
        and coalesce(e.fin, e.debut) > now() - interval '200 days'   -- le front garde les séances à venir (aVenir)
      order by e.debut limit n)
    union all
    (select 'r' || r.id::text, 'ressource', r.id, r.titre, r.description, coalesce(r.mise_en_avant_le, r.valide_le), coalesce(r.lieu, r.zone), null, r.pole_id,
            'ressource', null, case when r.lien ~* '^(https://|/[^/])' then r.lien end, null,
            true, a.ordre, ((r.mise_en_avant_jusqu_au + 1)::timestamp at time zone 'Europe/Paris'), not coalesce(a.public, false),
            jsonb_build_object('organisme', r.organisme, 'gratuit', r.gratuit, 'date_limite', r.date_limite)
       from ressources r left join a on a.objet = 'ressource' and a.objet_id = r.id
      where r.mise_en_avant and r.statut = 'validee' and r.mise_en_avant_jusqu_au >= j
        and (r.date_limite is null or r.date_limite >= j)
        and (coalesce(a.public, false) or v_membre) and not _titre_essai(r.titre)
        and (v_membre or not _ressource_avocate(r.id))                      -- intégration L2b : jamais sur le site public
      order by a.ordre nulls last, r.mise_en_avant_le desc nulls last limit n)
    union all
    (select 'o' || o.id::text, 'offre', o.id, o.titre, o.description, o.mise_en_avant_le, nullif(concat_ws(' · ', o.ville, o.departement), ''), null,
            'entrepreneuriat', 'offre', null, null, null,
            true, a.ordre, ((o.mise_en_avant_jusqu_au + 1)::timestamp at time zone 'Europe/Paris'), true,
            jsonb_build_object('type', o.type, 'structure', o.structure, 'secteur', o.secteur, 'debut', o.debut, 'fin', o.fin)
       from offres_pro o left join a on a.objet = 'offre' and a.objet_id = o.id
      where v_carte and o.mise_en_avant and o.statut = 'ouverte' and o.mise_en_avant_jusqu_au >= j
        and (o.fin is null or o.fin >= j) and not _titre_essai(o.titre)
      order by a.ordre nulls last, o.mise_en_avant_le desc nulls last limit n)
  ) z;
end $$;

-- « Pour vous » (espace membre) : ce qu'un pôle a ENVOYÉ à la personne = recommandations (une à une, ou envoi ciblé de L2
-- envoyer_ressource, qui écrit aussi dans recommandations). Les deux exigent l'accord de partage de la famille avec les pôles.
create or replace function public.pour_moi(p_limite int default 20)
returns table (id uuid, genre text, titre text, texte text, organisme text, lien text, pole_id text, pour text,
               message text, par text, le timestamptz, vu boolean, date_limite date)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  return query
  with recus as (
    select rc.ressource_id, rc.personne_id, rc.message, rc.created_at as le, rc.vu_le is not null as vu
      from recommandations rc where rc.destinataire = auth.uid()
  )
  select r.id, 'ressource'::text, r.titre, r.description, r.organisme, case when r.lien ~* '^(https://|/[^/])' then r.lien end, r.pole_id,
         string_agg(distinct case when x.profil_id is distinct from auth.uid() then initcap(lower(x.prenom)) end, ', '),
         nullif(btrim(string_agg(distinct coalesce(c.message, ''), ' ')), ''),
         max(po.nom), max(c.le), bool_and(c.vu), r.date_limite
    from recus c
    join ressources r on r.id = c.ressource_id
    left join personnes x on x.id = c.personne_id
    left join poles po on po.id = r.pole_id
   where r.statut = 'validee' and (r.date_limite is null or r.date_limite >= _auj_paris()) and not _titre_essai(r.titre)
   group by r.id
   order by bool_and(c.vu), max(c.le) desc
   limit least(greatest(coalesce(p_limite, 20), 1), 50);
end $$;

-- Outil « Organiser l'accueil » : ce qui est en avant (dans l'ordre), et ce que la personne peut pousser
create or replace function public.accueil_a_organiser() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_ord boolean := _peut_ordonner_accueil(); mes_poles text[]; v_offres boolean; res jsonb; j date := _auj_paris();
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  select coalesce(array_agg(pole_id), '{}') into mes_poles from pole_membres where profil_id = auth.uid() and fonction <> 'jeune_releve';
  if not v_ord and cardinality(mes_poles) = 0 then raise exception 'Réservé aux pôles, à la Communication et au bureau.' using errcode = '42501'; end if;
  v_offres := est_gouvernement() or dirige_le_pole('entrepreneuriat');
  with c as (
    select 'publication' objet, p.id, p.titre, p.pole_id, p.publie_le quand, p.public peut_public,
           (u.fin > now()) en_avant, u.fin, u.ordre
      from publications p left join accueil_une u on u.objet = 'publication' and u.objet_id = p.id and u.retire_le is null
     where p.publie and not _titre_essai(p.titre) and (v_ord or p.pole_id = any(mes_poles))
    union all
    select 'evenement', e.id, e.titre, e.pole_id, e.debut, e.public, (u.fin > now()), u.fin, u.ordre
      from evenements e left join accueil_une u on u.objet = 'evenement' and u.objet_id = e.id and u.retire_le is null
     where e.statut = 'publie' and coalesce(e.fin, e.debut) > now() and not _titre_essai(e.titre) and (v_ord or e.pole_id = any(mes_poles))
    union all
    select 'ressource', r.id, r.titre, r.pole_id, r.valide_le, true, (r.mise_en_avant and r.mise_en_avant_jusqu_au >= j),
           ((r.mise_en_avant_jusqu_au + 1)::timestamp at time zone 'Europe/Paris'), u.ordre
      from ressources r left join accueil_une u on u.objet = 'ressource' and u.objet_id = r.id and u.retire_le is null
     where r.statut = 'validee' and (r.date_limite is null or r.date_limite >= j)
       and not _titre_essai(r.titre) and (v_ord or r.pole_id = any(mes_poles))
    union all
    select 'offre', o.id, o.titre, 'entrepreneuriat', o.created_at, false, (o.mise_en_avant and o.mise_en_avant_jusqu_au >= j),
           ((o.mise_en_avant_jusqu_au + 1)::timestamp at time zone 'Europe/Paris'), u.ordre
      from offres_pro o left join accueil_une u on u.objet = 'offre' and u.objet_id = o.id and u.retire_le is null
     where o.statut = 'ouverte' and (o.fin is null or o.fin >= j) and not _titre_essai(o.titre) and (v_ord or v_offres)
  )
  select jsonb_build_object(
    'peut_ordonner', v_ord,
    'en_avant', coalesce((select jsonb_agg(jsonb_build_object('cle', c.objet || ':' || c.id, 'objet', c.objet, 'id', c.id, 'titre', c.titre,
                    'pole_id', c.pole_id, 'fin', c.fin, 'ordre', c.ordre,
                    'public', case when c.objet = 'ressource' then coalesce((select u.public from accueil_une u where u.objet = 'ressource' and u.objet_id = c.id and u.retire_le is null), false) else c.peut_public end,
                    'peut_retirer', v_ord or (c.objet = 'offre' and v_offres) or (c.objet <> 'offre' and c.pole_id = any(mes_poles)))
                    order by c.ordre nulls last, c.quand desc nulls last)
               from c where coalesce(c.en_avant, false)), '[]'::jsonb),
    'candidats', coalesce((select jsonb_agg(jsonb_build_object('objet', x.objet, 'id', x.id, 'titre', x.titre, 'pole_id', x.pole_id,
                    'quand', x.quand, 'peut_public', x.peut_public) order by x.quand desc nulls last)
               from (select * from c where not coalesce(c.en_avant, false) and (c.objet <> 'offre' or v_offres)
                      order by c.quand desc nulls last limit 60) x), '[]'::jsonb))
  into res;
  return res;
end $$;

-- =====================================================================================================
-- §4 DROITS
-- =====================================================================================================
revoke all on function public._lu_jusquau(uuid), public._l6_bloque(uuid), public._notif_message_canal(),
  public._notif_rattachement(), public._notif_fusion(), public._fusionner(uuid, uuid),
  public._peut_mettre_en_avant(text), public._peut_ordonner_accueil(), public._l2_mettre_en_avant(text, uuid, boolean, date)
  from public, anon, authenticated;
revoke all on function public._titre_essai(text), public._auj_paris() from public;
grant execute on function public._titre_essai(text), public._auj_paris() to anon, authenticated;

revoke all on function public.mes_conversations(), public.marquer_canal_lu(uuid), public.messages_non_lus(),
  public.retirer_mon_message(uuid), public.mettre_sur_accueil(text, uuid, date, boolean), public.retirer_de_l_accueil(text, uuid),
  public.ordonner_accueil(text[]), public.pour_moi(int), public.accueil_a_organiser(), public.repertoire(text, text, text, integer, text, text, integer, integer)
  from public, anon;
grant execute on function public.mes_conversations(), public.marquer_canal_lu(uuid), public.messages_non_lus(),
  public.retirer_mon_message(uuid), public.mettre_sur_accueil(text, uuid, date, boolean), public.retirer_de_l_accueil(text, uuid),
  public.ordonner_accueil(text[]), public.pour_moi(int), public.accueil_a_organiser(), public.repertoire(text, text, text, integer, text, text, integer, integer)
  to authenticated;

revoke all on function public.actualites(int) from public;
grant execute on function public.actualites(int) to anon, authenticated;

commit;

-- =====================================================================================================
-- CONTRÔLES APRÈS APPLICATION (lecture, en production)
-- =====================================================================================================
--   select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in
--     ('mes_conversations','marquer_canal_lu','messages_non_lus','retirer_mon_message','mettre_sur_accueil','retirer_de_l_accueil',
--      'ordonner_accueil','actualites','pour_moi','accueil_a_organiser','_titre_essai');                         -- 11
--   select tgname from pg_trigger where tgname in ('zz_notif_rattachement','zz_notif_fusion');                    -- 2 lignes
--   select has_table_privilege('anon','public.accueil_une','select'), has_table_privilege('authenticated','public.canal_lectures','select'); -- f, f
--   set role anon; select count(*) from actualites() where _titre_essai(titre); reset role;                       -- 0
--   select prosrc like '%#messages/'' || k.id%' from pg_proc where proname = '_notif_message_canal';             -- t
--
-- RETOUR ARRIÈRE (section par section)
--   §3 : drop function public.actualites(int), public.pour_moi(int), public.accueil_a_organiser(), public.ordonner_accueil(text[]),
--          public.retirer_de_l_accueil(text, uuid), public.mettre_sur_accueil(text, uuid, date, boolean), public._l2_mettre_en_avant(text, uuid, boolean, date),
--          public._peut_mettre_en_avant(text), public._peut_ordonner_accueil(), public._titre_essai(text), public._auj_paris();
--        drop table public.accueil_une;   (les colonnes mise_en_avant* appartiennent à L2 : ne pas les retirer)
--   §2 : drop trigger zz_notif_fusion on public.propositions_fusion; drop trigger zz_notif_rattachement on public.demandes_rattachement;
--        drop function public._notif_fusion(), public._notif_rattachement();
--        _fusionner et repertoire : reprendre les définitions d'avant (pg_get_functiondef relevé avant application).
--   §1 : drop function public.messages_non_lus(), public.marquer_canal_lu(uuid), public.mes_conversations(), public._l6_bloque(uuid),
--          public._lu_jusquau(uuid); drop table public.canal_lectures;
--        _notif_message_canal : remettre l'url '/espace#messages'.
--        Colonnes messages.retire_* et moderation_originaux : à garder (le lot communauté les utilise).
