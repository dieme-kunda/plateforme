-- =====================================================================================================
-- V8 · LOT L4 « Sécurité des personnes et bureau » — 27/12/2026 — NON APPLIQUÉ
-- À appliquer APRÈS v8_urgences.sql puis v8_L0_socle.sql (et L1). Une seule transaction, rejouable.
-- Sources : v8_cas_limites.sql (SANS §0 déjà fait, SANS signalements de messages → lot communauté,
--           SANS _demandes_controle → L2) ; V8-bureau.md (A4, A6, A7, A9, A10, et la partie « accueilli » de A2).
--
-- §1  Colonnes et tables : profils (decede_le, efface_le, sortie_le, sortie_type, accueilli_le, accueilli_par),
--     paiements.carte_valide_avant, blocages, deces_signales, demandes_suppression_compte ; garde profils_proteger_cas
--     (remplace profils_majorite_garde des urgences : même règle de majorité)
-- §2  Comptes actifs : suspendu, sorti, décédé ou effacé = plus d'accès d'équipe ni de carte ; retrait d'un pôle
--     et suspension confient dossiers et tâches à la direction du pôle
-- §3  Décès d'un membre (la famille signale, le bureau ou la direction Solidarité confirme)
-- §4  Séparation (quitter le foyer avec ses enfants, situation du couple, fiche partagée protégée)
-- §5  Majorité (rattachement levé à 18 ans, chaque nuit à 03 h 17)
-- §6  Usurpation (« C'est moi » sécurisé)
-- §7  Sortie d'un membre (démission, exclusion) ; §8 Passation du bureau
-- §9  Harcèlement : blocage, débit limité, jeunes encadrés (le SIGNALEMENT est dans le lot communauté)
-- §11 Argent : double encaissement, remboursement qui annule carte ou mois
-- §12 E-mail du compte synchronisé, nouveau QR de carte ; §13 Suppression de compte
-- §B  Bureau : A6 vice-président et finances, A7 secrétariat, A9 recherche tolérante, A10 téléphone d'un mineur,
--     A4 envois groupés, A2 nouvel inscrit (« Ouvrir le dossier », « Accueilli·e »)
-- §D12 (en commentaire, à lancer par l'intégrateur après accord) : administrateurs ramenés à deux
-- =====================================================================================================
begin;

-- §1 ---------------------------------------------------------------------------------------------------
alter table public.profils add column if not exists decede_le date;
alter table public.profils add column if not exists efface_le timestamptz;
alter table public.profils add column if not exists sortie_le timestamptz;
alter table public.profils add column if not exists sortie_type text;
alter table public.paiements add column if not exists carte_valide_avant date;
alter table public.profils add column if not exists accueilli_le timestamptz;                -- L4 (bureau A2) : nouvel inscrit accueilli
alter table public.profils add column if not exists accueilli_par uuid references public.profils(id) on delete set null;   -- validité de la carte avant ce paiement (pour un remboursement)
do $$ begin
  alter table public.profils add constraint profils_sortie_type_chk
    check (sortie_type is null or sortie_type in ('demission','exclusion','deces','suppression'));
exception when duplicate_object then null; end $$;

create table if not exists public.blocages (
  profil_id uuid not null references public.profils(id) on delete cascade,
  bloque_id uuid not null references public.profils(id) on delete cascade,
  le timestamptz not null default now(),
  primary key (profil_id, bloque_id),
  check (profil_id <> bloque_id));
alter table public.blocages enable row level security;
drop policy if exists r_blocages on public.blocages;
create policy r_blocages on public.blocages for select using (profil_id = auth.uid());
revoke all on public.blocages from anon, authenticated;   -- (les droits par défaut de Supabase donnent tout, TRUNCATE compris)
grant select on public.blocages to authenticated;


create table if not exists public.deces_signales (
  id uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes(id) on delete cascade,
  signale_par uuid references public.profils(id) on delete set null,
  date_deces date,
  message text check (char_length(message) <= 500),
  le timestamptz not null default now(),
  statut text not null default 'a_confirmer' check (statut in ('a_confirmer','confirme','errone')),
  traite_par uuid references public.profils(id) on delete set null,
  traite_le timestamptz);
alter table public.deces_signales enable row level security;
drop policy if exists r_deces_signales on public.deces_signales;
create policy r_deces_signales on public.deces_signales for select
  using (est_gouvernement() or est_secretariat() or dirige_le_pole('solidarite') or signale_par = auth.uid());
revoke all on public.deces_signales from anon, authenticated;   -- (les droits par défaut de Supabase donnent tout, TRUNCATE compris)
grant select on public.deces_signales to authenticated;

create table if not exists public.demandes_suppression_compte (
  profil_id uuid primary key references public.profils(id) on delete cascade,
  demande_le timestamptz not null default now(),
  motif text check (char_length(motif) <= 500),
  statut text not null default 'en_attente' check (statut in ('en_attente','annulee','effectuee','refusee')),
  reponse text check (char_length(reponse) <= 500),
  traite_par uuid references public.profils(id) on delete set null,
  traite_le timestamptz);
alter table public.demandes_suppression_compte enable row level security;
drop policy if exists r_demandes_suppression on public.demandes_suppression_compte;
create policy r_demandes_suppression on public.demandes_suppression_compte for select
  using (profil_id = auth.uid() or est_gouvernement() or est_secretariat());
revoke all on public.demandes_suppression_compte from anon, authenticated;   -- (les droits par défaut de Supabase donnent tout, TRUNCATE compris)
grant select on public.demandes_suppression_compte to authenticated;

-- Un membre ne touche jamais lui-même à ces colonnes, ni à son e-mail de fiche (il suit le compte, §12),
-- et sa date de naissance ne franchit plus la majorité sans le bureau (§5).
create or replace function public._profils_proteger_cas()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare a_avant boolean; a_apres boolean;
begin
  if coalesce(current_setting('dk.systeme', true), '') = '1' or auth.uid() is null then return new; end if;
  if not est_gouvernement() then
    new.decede_le := old.decede_le; new.efface_le := old.efface_le;
    new.sortie_le := old.sortie_le; new.sortie_type := old.sortie_type;
    new.email := old.email;
    new.accueilli_le := old.accueilli_le; new.accueilli_par := old.accueilli_par;   -- L4 (A2) : seul marquer_accueilli les pose
  end if;
  if old.date_naissance is not null and new.date_naissance is distinct from old.date_naissance
     and not est_gouvernement() and not est_secretariat() then
    a_avant := old.date_naissance > current_date - interval '18 years';
    a_apres := new.date_naissance is not null and new.date_naissance > current_date - interval '18 years';
    if a_avant <> a_apres or new.date_naissance is null then
      raise exception 'Cette correction de date de naissance change la majorité : le bureau la fait avec vous (écrivez à la maison).'
        using hint = 'dk_majorite';
    end if;
  end if;
  return new;
end $function$;

-- §1 (suite) Garde des colonnes réservées
drop trigger if exists profils_proteger_cas on public.profils;
create trigger profils_proteger_cas before update on public.profils
  for each row execute function public._profils_proteger_cas();
-- La garde des urgences (U12) fait la même chose : remplacée par profils_proteger_cas (même règle, même message).
drop trigger if exists profils_majorite_garde on public.profils;

-- §2 ---------------------------------------------------------------------------------------------------
create or replace function public._profil_actif(p uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists(select 1 from profils where id = p and statut is distinct from 'suspendue'
                 and sortie_le is null and decede_le is null and efface_le is null);
$function$;

create or replace function public.est_gouvernement()
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists(select 1 from profils where id = auth.uid() and role in ('gouvernement','admin')
                 and statut is distinct from 'suspendue' and sortie_le is null and decede_le is null and efface_le is null);
$function$;

create or replace function public.est_admin()
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists(select 1 from profils where id = auth.uid() and role = 'admin'
                 and statut is distinct from 'suspendue' and sortie_le is null and decede_le is null and efface_le is null);
$function$;

create or replace function public.est_du_pole(p text)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists(select 1 from pole_membres where profil_id = auth.uid() and pole_id = p) and _profil_actif(auth.uid());
$function$;

create or replace function public.dirige_le_pole(p text)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists(select 1 from pole_membres where profil_id = auth.uid() and pole_id = p
                and fonction in ('responsable','adjoint')) and _profil_actif(auth.uid());
$function$;

create or replace function public.dirige_un_pole()
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists(select 1 from pole_membres where profil_id = auth.uid() and fonction in ('responsable','adjoint'))
     and _profil_actif(auth.uid());
$function$;

-- La carte : ni sortie, ni effacée ; un défunt n'a plus de carte, mais ses enfants mineurs gardent la leur
-- jusqu'à la date prévue (ils ne la perdent pas le jour du deuil).
create or replace function public.carte_valide(p uuid)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select exists(
    select 1 from profils x
     where x.statut = 'active'
       and x.carte_valide_jusquau + coalesce(nullif((select valeur from reglages where cle = 'delai_grace_jours'), '')::int, 0) >= current_date
       and x.efface_le is null
       and ((x.id = p and x.decede_le is null and x.sortie_le is null)
            or (x.id = (select foyer_parent_id from profils where id = p) and est_mineur(p)
                and (x.sortie_le is null or x.sortie_type = 'deces'))))
   and not exists(select 1 from profils y where y.id = p
                   and (y.sortie_le is not null or y.efface_le is not null or y.decede_le is not null));
$function$;

-- Plus aucune notification vers un défunt ou un compte effacé, ni de la part d'un membre qu'on a bloqué.
create or replace function public.notifier(p_profils uuid[], p_type text, p_titre text, p_corps text, p_url text, p_cle text DEFAULT NULL::text, p_priorite smallint DEFAULT 1, p_sensible boolean DEFAULT false)
 returns integer language plpgsql security definer set search_path to 'public'
as $function$
declare n int := 0; moi uuid := auth.uid();
begin
  if p_profils is null or cardinality(p_profils) = 0 then return 0; end if;
  insert into notifications (profil_id, type, titre, corps, url, priorite, sensible, cle)
  select distinct x,
         left(coalesce(nullif(btrim(p_type), ''), 'info'), 60),
         left(coalesce(nullif(btrim(p_titre), ''), 'Diémé Kunda'), 120),
         case when coalesce(p_sensible, false) and p_url like '/admin%' then 'Ouvrez le back-office pour en savoir plus.'   -- intégration L2 (pôles P5)
              when coalesce(p_sensible, false) then 'Ouvrez votre espace pour en savoir plus.'
              else nullif(left(btrim(coalesce(p_corps, '')), 300), '') end,
         case when p_url like '/%' and p_url not like '//%' then left(p_url, 300) else '/espace' end,
         least(greatest(coalesce(p_priorite, 1), 0), 2)::smallint,
         coalesce(p_sensible, false),
         nullif(left(p_cle, 200), '')
    from unnest(p_profils) x
   where x is not null and x is distinct from moi
     and exists (select 1 from profils p where p.id = x and p.decede_le is null and p.efface_le is null)
     and (moi is null or not exists (select 1 from blocages b where b.profil_id = x and b.bloque_id = moi))
  on conflict (profil_id, cle) do nothing;
  get diagnostics n = row_count;
  return n;
exception when others then
  raise log 'notifier(%) a échoué : %', p_type, sqlerrm;
  return 0;
end $function$;

-- Confie à la direction du pôle les dossiers et les tâches d'une personne qui quitte son rôle.
create or replace function public._liberer_dossiers(p_profil uuid, p_pole text default null, p_raison text default 'a quitté son rôle')
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare d demandes; t record; nd int := 0; nt int := 0; resp uuid; prev text; qui text;
begin
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  qui := coalesce(nom_affiche(p_profil), 'Un membre');
  for d in select * from demandes where referent_id = p_profil and statut not in ('resolue','close')
            and (p_pole is null or pole_id = p_pole) loop
    update demandes set referent_id = null where id = d.id;
    insert into demande_messages (demande_id, contenu, interne)
    values (d.id, qui || ' ' || p_raison || ' : ce dossier attend un nouveau référent.', true);
    select m.profil_id into resp from pole_membres m join profils pr on pr.id = m.profil_id
     where m.pole_id = d.pole_id and m.fonction in ('responsable','adjoint') and m.profil_id <> p_profil
       and _profil_actif(m.profil_id)
     order by m.fonction = 'responsable' desc limit 1;
    if resp is not null then
      perform _notifier_equipe(array[resp], d, 'demande.referent', 'Un dossier attend un référent',
        case when d.sante then null else 'Dossier ' || coalesce(d.numero, '') || ' : ' || qui || ' ' || p_raison || '.' end,
        'referent-libre:' || d.id, 1::smallint, coalesce(d.sante, false));
    end if;
    nd := nd + 1;
  end loop;
  for t in select ti.id, x.pole_id from taches_internes ti join demandes x on x.id = ti.demande_id
            where ti.responsable_id = p_profil and ti.statut = 'a_faire' and (p_pole is null or x.pole_id = p_pole) loop
    select m.profil_id into resp from pole_membres m
     where m.pole_id = t.pole_id and m.fonction in ('responsable','adjoint') and m.profil_id <> p_profil
       and _profil_actif(m.profil_id)
     order by m.fonction = 'responsable' desc limit 1;
    update taches_internes set responsable_id = coalesce(resp, auth.uid(), responsable_id), relances = 0, derniere_relance_le = null
     where id = t.id;
    nt := nt + 1;
  end loop;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return jsonb_build_object('dossiers', nd, 'taches', nt);
end $function$;

-- Aperçu avant de retirer quelqu'un (pour le message de confirmation du back-office).
create or replace function public.dossiers_de_membre(p_profil uuid, p_pole text default null)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select case when not (est_gouvernement() or (p_pole is not null and dirige_le_pole(p_pole))) then null else
    jsonb_build_object(
      'dossiers', (select count(*) from demandes where referent_id = p_profil and statut not in ('resolue','close') and (p_pole is null or pole_id = p_pole)),
      'taches', (select count(*) from taches_internes t join demandes x on x.id = t.demande_id
                  where t.responsable_id = p_profil and t.statut = 'a_faire' and (p_pole is null or x.pole_id = p_pole)),
      'proches_suivis', (select count(*) from suivi_referents where profil_id = p_profil and p_pole is null)) end;
$function$;

-- Retirer d'un pôle : les dossiers et tâches de ce pôle sont confiés à la direction du pôle.
create or replace function public.retirer_du_pole(p_profil uuid, p_pole text)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare f fonction_pole;
begin
  select fonction into f from pole_membres where profil_id = p_profil and pole_id = p_pole;
  if f is null then return; end if;
  if not (est_gouvernement() or (dirige_le_pole(p_pole) and f in ('charge_mission','jeune_releve'))) then
    raise exception 'Seul le gouvernement retire un responsable ou un adjoint.';
  end if;
  delete from pole_membres where profil_id = p_profil and pole_id = p_pole;
  perform _liberer_dossiers(p_profil, p_pole, 'a quitté le pôle');
end $function$;

-- Suspendre une carte : motif, jamais soi-même, et les dossiers suivis sont confiés à la direction du pôle.
create or replace function public.changer_statut_carte(p_profil uuid, p_statut statut_carte, p_motif text)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare v_nom text;
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement.'; end if;
  if p_profil = auth.uid() and p_statut = 'suspendue' then raise exception 'Vous ne pouvez pas suspendre votre propre carte.'; end if;
  if length(trim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez le motif en quelques mots (10 caractères au moins).'; end if;
  update profils set statut = p_statut where id = p_profil;
  if not found then raise exception 'Membre introuvable.'; end if;
  if p_statut = 'suspendue' then perform _liberer_dossiers(p_profil, null, 'a sa carte suspendue'); end if;
  select trim(coalesce(p.prenom,'') || ' ' || coalesce(p.nom,'')) into v_nom from profils p where p.id = auth.uid();
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), v_nom, case when p_statut = 'suspendue' then 'suspension de carte' else 'levée de suspension' end,
          'profils', p_profil::text, jsonb_build_object('motif', trim(p_motif), 'statut', p_statut));
end $function$;

-- §3 Décès ---------------------------------------------------------------------------------------------
-- La famille signale (jamais de déclaration directe : une fausse déclaration par un proche fâché serait grave) ;
-- le bureau (gouvernement, secrétariat, présidence) ou la direction du pôle Solidarité confirme.
create or replace function public.signaler_deces(p_personne uuid, p_date date default null, p_message text default null)
 returns uuid language plpgsql security definer set search_path to 'public'
as $function$
declare r uuid; x personnes; dest uuid[];
begin
  perform _exiger_membre_adulte();
  select * into x from personnes where id = p_personne;
  if x.id is null or x.efface then raise exception 'Fiche introuvable.'; end if;
  if x.decede then return null; end if;
  if not (gere_personne(p_personne) or meme_foyer(p_personne) or exists(
            select 1 from liens l where l.type in ('parent','conjoint')
               and ((l.de_id = p_personne and l.vers_id = ma_personne()) or (l.vers_id = p_personne and l.de_id = ma_personne())))) then
    raise exception 'Seul un proche (foyer, parent, enfant, conjoint) peut signaler un décès. Sinon, appelez la maison.';
  end if;
  if p_date is not null and p_date > current_date then raise exception 'La date est dans le futur.'; end if;
  select id into r from deces_signales where personne_id = p_personne and statut = 'a_confirmer';
  if r is not null then return r; end if;
  insert into deces_signales (personne_id, signale_par, date_deces, message)
  values (p_personne, auth.uid(), p_date, nullif(btrim(coalesce(p_message, '')), '')) returning id into r;
  -- si la personne n'est pas membre et que je gère sa fiche, je l'inscris moi-même comme avant (modifier_personne) ;
  -- ici on prévient le bureau et la Solidarité, qui appellent la famille
  select array_agg(distinct p.id) into dest from profils p
   where _profil_actif(p.id) and (p.role in ('gouvernement','admin') or p.fonction_bureau in ('president','vice_president','secretaire','secretaire_adjoint')
          or exists(select 1 from pole_membres m where m.profil_id = p.id and m.pole_id = 'solidarite' and m.fonction in ('responsable','adjoint')));
  perform notifier(dest, 'deces.signale', 'Un décès est signalé', 'Un proche signale un décès : appelez la famille et confirmez dans le back-office.',
                   '/admin#deces', 'deces:' || r, 2::smallint, true);
  return r;
end $function$;

create or replace function public.declarer_deces_membre(p_personne uuid, p_date date default null, p_annee int default null, p_garder_prive boolean default true)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare x personnes; pr profils; prev text; enfants uuid[]; nb_insc int := 0; nb_dem int := 0; lib jsonb; dest uuid[];
begin
  if not (est_gouvernement() or est_secretariat() or est_direction_bureau() or dirige_le_pole('solidarite')) then
    raise exception 'Réservé au bureau et à la direction du pôle Solidarité.';
  end if;
  select * into x from personnes where id = p_personne;
  if x.id is null or x.efface then raise exception 'Fiche introuvable.'; end if;
  if p_date is not null and p_date > current_date then raise exception 'La date est dans le futur.'; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update personnes set decede = true, date_deces = coalesce(p_date, date_deces),
         annee_deces = coalesce(extract(year from p_date)::int, p_annee, annee_deces, extract(year from current_date)::int),
         visibilite = case when p_garder_prive then 'foyer'::visibilite_personne else 'membres'::visibilite_personne end
   where id = p_personne;
  update deces_signales set statut = 'confirme', traite_par = auth.uid(), traite_le = now()
   where personne_id = p_personne and statut = 'a_confirmer';
  if x.profil_id is not null then
    select * into pr from profils where id = x.profil_id;
    update profils set decede_le = coalesce(p_date, current_date), sortie_le = coalesce(sortie_le, now()), sortie_type = coalesce(sortie_type, 'deces'),
           visible_annuaire = false, telephone_visible = false, consentement_nouvelles = false,
           role = 'membre', fonction_bureau = null
     where id = x.profil_id;
    delete from pole_membres where profil_id = x.profil_id;
    delete from abonnements_push where profil_id = x.profil_id;
    delete from canal_membres m using canaux k where k.id = m.canal_id and m.profil_id = x.profil_id and k.type <> 'prive';
    delete from suivi_referents where profil_id = x.profil_id;
    lib := _liberer_dossiers(x.profil_id, null, 'nous a quittés');
    -- ses inscriptions à venir non payées sont annulées ; les payées restent pour remboursement à la famille
    update inscriptions i set annulee_le = now() from evenements e
     where e.id = i.evenement_id and i.profil_id = x.profil_id and i.annulee_le is null and i.paye_le is null and e.debut > now();
    get diagnostics nb_insc = row_count;
    -- ses demandes en cours : une note interne prévient l'équipe (aucune relance ne partira plus vers lui)
    insert into demande_messages (demande_id, contenu, interne)
    select d.id, 'Le membre qui a fait cette demande nous a quittés. Prendre contact avec sa famille avant toute suite.', true
      from demandes d where d.auteur_id = x.profil_id and d.statut not in ('resolue','close');
    get diagnostics nb_dem = row_count;
    -- ses enfants mineurs rattachés gardent leur carte ; le bureau leur trouve un autre parent de rattachement
    select array_agg(id) into enfants from profils where foyer_parent_id = x.profil_id;
    select array_agg(distinct p.id) into dest from profils p
     where _profil_actif(p.id) and (p.role in ('gouvernement','admin') or p.fonction_bureau in ('tresorier','tresorier_adjoint'));
    if pr.virement_permanent_le is not null or enfants is not null then
      perform notifier(dest, 'deces.suites', 'Suites d’un décès à régler',
        concat_ws(' ', case when pr.virement_permanent_le is not null then 'Un virement permanent est à arrêter avec la famille.' end,
                       case when enfants is not null then cardinality(enfants) || ' enfant(s) mineur(s) à rattacher à un autre parent.' end),
        '/admin#membres', 'deces-suites:' || x.profil_id, 2::smallint, true);
    end if;
  end if;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'déclaration de décès', 'personne', p_personne::text,
          jsonb_build_object('membre', x.profil_id is not null));
  return jsonb_build_object('ok', true, 'membre', x.profil_id is not null, 'inscriptions_annulees', nb_insc,
                            'demandes_signalees', nb_dem, 'dossiers', coalesce(lib, '{}'::jsonb), 'enfants_a_rattacher', coalesce(cardinality(enfants), 0));
end $function$;

create or replace function public.ecarter_signalement_deces(p_id uuid, p_note text default null)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
begin
  if not (est_gouvernement() or est_secretariat() or est_direction_bureau() or dirige_le_pole('solidarite')) then
    raise exception 'Réservé au bureau.'; end if;
  update deces_signales set statut = 'errone', traite_par = auth.uid(), traite_le = now(),
         message = concat_ws(' — ', message, nullif(btrim(coalesce(p_note, '')), '')) where id = p_id and statut = 'a_confirmer';
  if not found then raise exception 'Signalement introuvable.'; end if;
end $function$;

-- Rattacher un mineur à un autre parent (décès, séparation, placement).
create or replace function public.changer_parent_rattachement(p_mineur uuid, p_parent uuid, p_motif text)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare prev text;
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement.'; end if;
  if not est_mineur(p_mineur) then raise exception 'Cette personne est majeure : elle gère son compte seule.'; end if;
  if p_parent is not null and (est_mineur(p_parent) or not _profil_actif(p_parent)) then
    raise exception 'Le parent de rattachement doit être un membre majeur actif.'; end if;
  if length(btrim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez le motif (10 caractères au moins).'; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update profils set foyer_parent_id = p_parent where id = p_mineur;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'changement de parent de rattachement', 'profils', p_mineur::text,
          jsonb_build_object('motif', btrim(p_motif)));
end $function$;

-- Une fiche de défunt ne se « réclame » pas (C'est moi) : voir §6.

-- §4 Séparation ---------------------------------------------------------------------------------------
-- Le conjoint ne peut plus exclure le titulaire ; quand on retire un parent membre, ses enfants le suivent
-- dans son propre foyer (ils restent aussi dans celui-ci : garde partagée), il ne perd pas ses enfants.
create or replace function public.retirer_du_foyer(p_personne uuid)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare f uuid; mon_role role_foyer; son_role role_foyer; cible personnes; f2 uuid; prev text;
begin
  perform _exiger_membre_adulte();
  f := _mon_foyer(false);
  if f is null or p_personne = ma_personne() then raise exception 'Action impossible.'; end if;
  select role into mon_role from foyer_membres where foyer_id = f and personne_id = ma_personne();
  select role into son_role from foyer_membres where foyer_id = f and personne_id = p_personne;
  if son_role is null then raise exception 'Cette personne n’est pas dans votre foyer.'; end if;
  if son_role = 'responsable' and mon_role <> 'responsable' then
    raise exception 'Vous ne pouvez pas retirer le titulaire du foyer. Si vous vous séparez, choisissez « Je quitte ce foyer » : vos enfants vous suivent.';
  end if;
  select * into cible from personnes where id = p_personne;
  delete from foyer_membres where foyer_id = f and personne_id = p_personne;   -- d'abord (un seul foyer géré par personne)
  if cible.profil_id is not null and not est_mineur(cible.profil_id) then
    -- un parent membre garde ses enfants : ils sont ajoutés à son foyer
    prev := current_setting('dk.systeme', true);
    perform set_config('dk.systeme', '1', true);
    select foyer_id into f2 from foyer_membres where personne_id = p_personne and role in ('responsable','conjoint') and foyer_id <> f limit 1;
    if f2 is null and exists(select 1 from foyer_membres g join liens l on l.vers_id = g.personne_id and l.de_id = p_personne
                               and l.type = 'parent' and coalesce(l.qualite,'naissance') in ('naissance','adoption','tutelle')
                              where g.foyer_id = f and g.role = 'enfant') then
      insert into foyers (cree_par) values (cible.profil_id) returning id into f2;
      insert into foyer_membres (foyer_id, personne_id, role) values (f2, p_personne, 'responsable');
    end if;
    if f2 is not null then
      insert into foyer_membres (foyer_id, personne_id, role)
      select f2, g.personne_id, 'enfant' from foyer_membres g join liens l on l.vers_id = g.personne_id and l.de_id = p_personne
             and l.type = 'parent' and coalesce(l.qualite,'naissance') in ('naissance','adoption','tutelle')
       where g.foyer_id = f and g.role = 'enfant'
      on conflict do nothing;
    end if;
    perform set_config('dk.systeme', coalesce(prev, '0'), true);
  end if;
end $function$;

-- « Je quitte ce foyer » : j'emmène les enfants choisis (ils restent aussi dans l'ancien foyer : chacun des deux
-- parents continue de les voir et de les inscrire). La situation du couple passe à « séparés ».
create or replace function public.quitter_foyer(p_enfants uuid[] default '{}', p_qualite text default 'separes')
 returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare moi uuid; ancien uuid; mon_role role_foyer; nouveau uuid; e uuid; prev text;
begin
  perform _exiger_membre_adulte();
  moi := _ma_personne_assuree();
  select foyer_id, role into ancien, mon_role from foyer_membres where personne_id = moi and role in ('responsable','conjoint') limit 1;
  if ancien is null then raise exception 'Vous n’êtes dans aucun foyer.'; end if;
  if p_qualite is not null and p_qualite not in ('separes','divorces') then raise exception 'Situation inconnue.'; end if;
  foreach e in array coalesce(p_enfants, '{}') loop
    if not exists(select 1 from foyer_membres where foyer_id = ancien and personne_id = e and role = 'enfant')
       or not exists(select 1 from liens where de_id = moi and vers_id = e and type = 'parent') then
      raise exception 'Vous ne pouvez emmener que vos propres enfants du foyer.';
    end if;
  end loop;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  insert into foyers (cree_par) values (auth.uid()) returning id into nouveau;
  delete from foyer_membres where foyer_id = ancien and personne_id = moi;
  insert into foyer_membres (foyer_id, personne_id, role) values (nouveau, moi, 'responsable');
  insert into foyer_membres (foyer_id, personne_id, role) select nouveau, x, 'enfant' from unnest(coalesce(p_enfants, '{}')) x on conflict do nothing;
  -- s'il ne reste personne d'adulte dans l'ancien foyer, le conjoint restant devient titulaire
  if mon_role = 'responsable' then
    update foyer_membres set role = 'responsable'
     where foyer_id = ancien and role = 'conjoint'
       and personne_id = (select personne_id from foyer_membres where foyer_id = ancien and role = 'conjoint' limit 1);
  end if;
  if p_qualite is not null then
    update liens set qualite = p_qualite
     where type = 'conjoint' and qualite is distinct from 'divorces'
       and ((de_id = moi and vers_id in (select personne_id from foyer_membres where foyer_id = ancien))
         or (vers_id = moi and de_id in (select personne_id from foyer_membres where foyer_id = ancien)));
  end if;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'départ du foyer', 'foyers', ancien::text,
          jsonb_build_object('enfants_emmenes', coalesce(cardinality(p_enfants), 0)));
  return nouveau;
end $function$;

-- Corriger un lien (situation du couple, lien avec un enfant) sans le retirer.
create or replace function public.modifier_lien(p_lien uuid, p_qualite text)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare l liens;
begin
  perform _exiger_membre_adulte();
  select * into l from liens where id = p_lien;
  if l.id is null or not (gere_personne(l.de_id) or gere_personne(l.vers_id)) then raise exception 'Lien introuvable.'; end if;
  if l.type = 'conjoint' and p_qualite not in ('mariage','union','separes','divorces') then raise exception 'Situation inconnue.'; end if;
  if l.type = 'parent' and p_qualite not in ('naissance','adoption','tutelle','confie','alliance') then raise exception 'Lien inconnu.'; end if;
  if l.type = 'parent' and not gere_personne(l.vers_id) and not gere_personne(l.de_id) then raise exception 'Lien introuvable.'; end if;
  update liens set qualite = p_qualite where id = p_lien;
end $function$;

-- Une fiche partagée (suivie par un pôle, liée à une demande, à une inscription, ou présente dans le foyer
-- d'un autre membre) ne s'efface plus d'un clic : on la retire de son foyer, ou le bureau tranche.
create or replace function public.retirer_personne(p_id uuid)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null or not gere_personne(p_id) then raise exception 'Vous ne pouvez pas retirer cette fiche.'; end if;
  if exists(select 1 from personnes where id = p_id and profil_id is not null) then
    raise exception 'Un membre ne se retire pas du registre : il supprime son compte.';
  end if;
  if not est_gouvernement() and (
       exists(select 1 from notes_personne where personne_id = p_id)
    or exists(select 1 from rapports_suivi where personne_id = p_id)
    or exists(select 1 from demandes where pour_personne_id = p_id or beneficiaire_id = p_id)
    or exists(select 1 from inscription_personnes where personne_id = p_id)
    or exists(select 1 from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id
                join personnes y on y.id = g.personne_id
               where f.personne_id = p_id and g.role in ('responsable','conjoint') and y.profil_id is not null
                 and y.profil_id <> auth.uid())
    or exists(select 1 from liens l join personnes y on y.id = case when l.de_id = p_id then l.vers_id else l.de_id end
               where (l.de_id = p_id or l.vers_id = p_id) and y.profil_id is not null and y.profil_id <> auth.uid())) then
    raise exception 'Cette fiche est partagée (autre parent, suivi de la maison ou inscription) : elle ne peut pas être effacée. Retirez-la de votre foyer, ou écrivez au bureau si elle est fausse.';
  end if;
  delete from personnes where id = p_id;
end $function$;

-- §5 Majorité ------------------------------------------------------------------------------------------
-- Le parent ne lit et ne modifie le compte rattaché que tant que l'enfant est mineur.
drop policy if exists r_profils on public.profils;
create policy r_profils on public.profils for select
  using (id = auth.uid() or (foyer_parent_id = auth.uid() and est_mineur(id)));
drop policy if exists u_profils on public.profils;
create policy u_profils on public.profils for update
  using (id = auth.uid() or (foyer_parent_id = auth.uid() and est_mineur(id)) or est_gouvernement());

-- Chaque nuit : les comptes rattachés devenus majeurs sont détachés, l'enfant et le parent sont prévenus.
create or replace function public.passage_majorite()
 returns integer language plpgsql security definer set search_path to 'public'
as $function$
declare r record; n int := 0; prev text;
begin
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  for r in select id, foyer_parent_id, prenom from profils
            where foyer_parent_id is not null and date_naissance is not null
              and date_naissance <= current_date - interval '18 years' loop
    update profils set foyer_parent_id = null where id = r.id;
    perform notifier(array[r.id], 'majorite', 'Joyeux anniversaire : vous avez 18 ans',
      'Votre compte est maintenant à vous seul. Pour garder votre carte de membre, prenez-la à votre nom depuis votre espace.',
      '/espace', 'majorite:' || r.id, 1::smallint, false);
    perform notifier(array[r.foyer_parent_id], 'majorite', coalesce(r.prenom, 'Votre enfant') || ' a 18 ans',
      'Son compte est maintenant à son nom : vous ne le gérez plus. Sa carte passe à son nom au prochain paiement.',
      '/espace', 'majorite-parent:' || r.id, 1::smallint, false);
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (null, 'Système', 'passage à la majorité', 'profils', r.id::text, '{}'::jsonb);
    n := n + 1;
  end loop;
  update personnes set mineur_declare = false
   where coalesce(mineur_declare, false) and _age(date_naissance, annee_naissance) >= 19;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return n;
end $function$;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('dk_passage_majorite', '17 3 * * *', 'select public.passage_majorite()');
  end if;
exception when others then raise notice 'cron non planifié : %', sqlerrm;
end $$;

-- §6 Usurpation ---------------------------------------------------------------------------------------
create or replace function public.fiches_qui_me_ressemblent()
 returns table(id uuid, nom text, annee integer, ajoute_par text, comme text)
 language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare pr profils;
begin
  if auth.uid() is null then return; end if;
  select * into pr from profils where profils.id = auth.uid();
  if pr.id is null or est_mineur(pr.id) then return; end if;
  return query
    select x.id, _nom_personne(x.id), _annee_de(x), nom_affiche(x.cree_par), _vu_par_createur(x)
      from personnes x
     where x.profil_id is null and not x.efface and not coalesce(x.decede, false)
       and x.cree_par is distinct from auth.uid() and x.cree_par is not null
       and (_ressemble(x, pr.prenom, pr.nom, extract(year from pr.date_naissance)::int)
            or (coalesce(pr.nom_usage, '') <> '' and _ressemble(x, pr.prenom, pr.nom_usage, extract(year from pr.date_naissance)::int)))
       and not exists(select 1 from fiches_ecartees e where e.profil_id = auth.uid() and e.personne_id = x.id)
       and (pr.date_naissance is not null or _annee_de(x) is null)
     order by x.created_at
     limit 3;
end $function$;

-- « C'est moi » : immédiat seulement pour une fiche « simple » (ajoutée par un proche, hors foyer d'un autre
-- membre, sans suivi de la maison). Sinon une demande part au membre qui a ajouté la fiche (ou au titulaire du
-- foyer) : il confirme. Dans tous les cas, il est prévenu.
create or replace function public.c_est_moi(p_fiche uuid)
 returns text language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare moi uuid; s text; pm uuid; pf uuid; ajoute uuid; x personnes; garant uuid; sensible boolean;
begin
  perform _exiger_membre_adulte();
  if (select identite_modifiee_le from profils where id = auth.uid()) > now() - interval '7 days' then
    raise exception 'Vous venez de modifier votre nom ou votre date de naissance : pour protéger les fiches de la famille, le bureau rattachera cette fiche avec vous. Écrivez à la maison.';
  end if;
  if not exists(select 1 from fiches_qui_me_ressemblent() f where f.id = p_fiche) then
    raise exception 'Cette fiche ne correspond pas à votre nom ou à votre date de naissance.';
  end if;
  select * into x from personnes where id = p_fiche;
  ajoute := x.cree_par;
  moi := _ma_personne_assuree();
  -- membre qui « tient » la fiche : titulaire ou conjoint du foyer où elle se trouve, sinon son créateur
  select y.profil_id into garant from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id
    join personnes y on y.id = g.personne_id
   where f.personne_id = p_fiche and g.role in ('responsable','conjoint') and y.profil_id is not null and y.profil_id <> auth.uid()
   order by g.role = 'responsable' desc limit 1;
  sensible := garant is not null
    or exists(select 1 from foyer_membres where personne_id = p_fiche)
    or exists(select 1 from notes_personne where personne_id = p_fiche)
    or exists(select 1 from demandes where pour_personne_id = p_fiche or beneficiaire_id = p_fiche)
    or cardinality(coalesce(x.besoins_codes, '{}')) > 0;
  if sensible then
    -- Intégration (L6) : le déclencheur zz_notif_fusion ne double pas la notification « se reconnaît dans une fiche »
    perform set_config('dk.c_est_moi', '1', true);
    insert into propositions_fusion (fiche_nouvelle, fiche_existante, propose_par, cible)
    values (p_fiche, moi, auth.uid(), coalesce(garant, ajoute))
    on conflict (fiche_nouvelle, fiche_existante) do nothing;
    perform set_config('dk.c_est_moi', '', true);
    perform notifier(array[coalesce(garant, ajoute)], 'fiche.c_est_moi', nom_affiche(auth.uid()) || ' se reconnaît dans une fiche',
      'Confirmez dans « Ma famille » que la fiche « ' || coalesce(_nom_personne(p_fiche), '') || ' » est bien cette personne. Sinon, refusez.',
      '/espace#famille', 'c-est-moi:' || p_fiche || ':' || auth.uid(), 1::smallint, false);
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'c_est_moi_propose', 'personne', moi::text,
            jsonb_build_object('fiche_ajoutee_par', nom_affiche(ajoute)));
    return 'proposee';
  end if;
  foreach s in array array['M','F'] loop
    select l.de_id into pm from liens l join personnes y on y.id = l.de_id where l.vers_id = moi and l.type = 'parent' and y.sexe = s limit 1;
    select l.de_id into pf from liens l join personnes y on y.id = l.de_id where l.vers_id = p_fiche and l.type = 'parent' and y.sexe = s limit 1;
    if pm is not null and pf is not null and pm <> pf then
      if (select profil_id from personnes where id = pm) is not null then perform _fusionner(pm, pf);
      else perform _fusionner(pf, pm); end if;
    end if;
    pm := null; pf := null;
  end loop;
  perform _fusionner(moi, p_fiche);
  -- Intégration (L3) : type distinct, sinon le regroupement par fil le range sous « se reconnaît dans une fiche »
  perform notifier(array[ajoute], 'fiche.reliee', nom_affiche(auth.uid()) || ' a relié sa fiche',
    'La fiche « ' || coalesce(nom_affiche(auth.uid()), '') || ' » que vous aviez ajoutée est maintenant reliée à son compte. Ce n’est pas cette personne ? Prévenez la maison.',
    '/espace#famille', 'c-est-moi-fait:' || moi, 1::smallint, false);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'c_est_moi', 'personne', moi::text,
          jsonb_build_object('fiche_ajoutee_par', nom_affiche(ajoute)));
  return 'relie';
end $function$;

-- §7 Sortie d'un membre (démission, exclusion) ----------------------------------------------------------
create or replace function public.sortie_membre(p_profil uuid, p_type text, p_motif text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare lib jsonb; prev text; tres uuid[]; pr profils;
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement.'; end if;
  if p_type not in ('demission','exclusion') then raise exception 'Type de sortie inconnu.'; end if;
  if p_profil = auth.uid() then raise exception 'Votre propre sortie se fait par un autre membre du gouvernement.'; end if;
  if length(btrim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez le motif (10 caractères au moins).'; end if;
  select * into pr from profils where id = p_profil;
  if pr.id is null then raise exception 'Membre introuvable.'; end if;
  if pr.role = 'admin' and (select count(*) from profils where role = 'admin' and id <> p_profil and _profil_actif(id)) = 0 then
    raise exception 'Il faut au moins un autre administrateur avant cette sortie.'; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update profils set sortie_le = now(), sortie_type = p_type,
         statut = case when p_type = 'exclusion' then 'suspendue'::statut_carte else statut end,
         role = 'membre', fonction_bureau = null, benevole = false, intervenant = false,
         visible_annuaire = false, telephone_visible = false
   where id = p_profil;
  delete from pole_membres where profil_id = p_profil;
  delete from canal_membres m using canaux k where k.id = m.canal_id and m.profil_id = p_profil and k.type <> 'prive';
  delete from suivi_referents where profil_id = p_profil;
  delete from accompagnateurs where profil_id = p_profil;
  lib := _liberer_dossiers(p_profil, null, case when p_type = 'demission' then 'a quitté la maison' else 'ne fait plus partie de la maison' end);
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  if pr.virement_permanent_le is not null then
    select array_agg(id) into tres from profils where _profil_actif(id) and (role in ('gouvernement','admin') or fonction_bureau in ('tresorier','tresorier_adjoint'));
    perform notifier(tres, 'sortie.virement', 'Virement permanent à arrêter', 'Un membre sorti avait un virement permanent : prévenez-le de l’arrêter.',
                     '/admin#membres', 'sortie-virement:' || p_profil, 1::smallint, true);
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), case when p_type = 'demission' then 'démission' else 'exclusion' end,
          'profils', p_profil::text, jsonb_build_object('motif', btrim(p_motif)));
  return jsonb_build_object('ok', true) || lib;
end $function$;

create or replace function public.annuler_sortie_membre(p_profil uuid, p_motif text)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare prev text;
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement.'; end if;
  if length(btrim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez le motif (10 caractères au moins).'; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update profils set sortie_le = null, sortie_type = null,
         statut = case when statut = 'suspendue' then (case when carte_valide_jusquau >= current_date then 'active' else 'expiree' end)::statut_carte else statut end
   where id = p_profil and sortie_type in ('demission','exclusion');
  if not found then raise exception 'Aucune sortie à annuler.'; end if;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'retour d’un membre', 'profils', p_profil::text, jsonb_build_object('motif', btrim(p_motif)));
end $function$;

-- §8 Passation du bureau -------------------------------------------------------------------------------
create or replace function public.passation_bureau(p_fonction text, p_nouveau uuid, p_ancien_garde_acces boolean default false)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare ancien uuid; prev text;
begin
  if not est_admin() then raise exception 'Seul un administrateur fait une passation.'; end if;
  if p_fonction not in ('president','vice_president','secretaire','secretaire_adjoint','tresorier','tresorier_adjoint') then
    raise exception 'Poste inconnu.'; end if;
  if est_mineur(p_nouveau) or not _profil_actif(p_nouveau) then raise exception 'Le nouveau titulaire doit être un membre majeur actif.'; end if;
  if not exists(select 1 from profils where id = p_nouveau and charte_signee_le is not null) then
    raise exception 'Le nouveau titulaire doit avoir signé la charte.'; end if;
  select id into ancien from profils where fonction_bureau = p_fonction and id <> p_nouveau limit 1;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update profils set fonction_bureau = null where fonction_bureau = p_fonction and id <> p_nouveau;
  update profils set fonction_bureau = p_fonction,
         role = case when p_fonction = 'president' then 'admin'::role_plateforme else role end
   where id = p_nouveau;
  if ancien is not null and not coalesce(p_ancien_garde_acces, false) then
    update profils set role = 'membre' where id = ancien and role in ('gouvernement','admin');
  end if;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  if (select count(*) from profils where role = 'admin' and _profil_actif(id)) = 0 then
    raise exception 'La passation laisserait la maison sans administrateur.'; end if;
  perform notifier(array[p_nouveau], 'bureau.passation', 'Vous prenez un poste du bureau',
                   'Bienvenue dans votre nouveau rôle. Votre accès au back-office est prêt.', '/admin', 'passation:' || p_fonction || ':' || p_nouveau, 1::smallint, false);
  if ancien is not null then
    perform notifier(array[ancien], 'bureau.passation', 'Passation faite', 'Merci pour votre engagement. Votre poste est confié à un autre membre.',
                     '/espace', 'passation-ancien:' || p_fonction || ':' || ancien, 1::smallint, false);
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'passation', 'profils', p_nouveau::text,
          jsonb_build_object('poste', p_fonction, 'ancien_garde_acces', coalesce(p_ancien_garde_acces, false)));
  return jsonb_build_object('ok', true, 'ancien', ancien is not null);
end $function$;

-- §9 Harcèlement -------------------------------------------------------------------------------------
create or replace function public.bloquer_membre(p_autre uuid)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
begin
  if auth.uid() is null or p_autre is null or p_autre = auth.uid() then raise exception 'Action impossible.'; end if;
  insert into blocages (profil_id, bloque_id) values (auth.uid(), p_autre) on conflict do nothing;
end $function$;

create or replace function public.debloquer_membre(p_autre uuid)
 returns void language sql security definer set search_path to 'public'
as $function$ delete from blocages where profil_id = auth.uid() and bloque_id = p_autre; $function$;

create or replace function public.mes_blocages()
 returns table(profil_id uuid, nom text, le timestamptz) language sql stable security definer set search_path to 'public'
as $function$ select b.bloque_id, nom_affiche(b.bloque_id), b.le from blocages b where b.profil_id = auth.uid() order by b.le desc; $function$;

create or replace function public.ouvrir_conversation(autre uuid)
 returns uuid language plpgsql security definer set search_path to 'public'
as $function$
declare c uuid;
begin
  if auth.uid() is null or not a_signe_charte() then raise exception 'Charte non signée'; end if;
  if not porte_la_carte() then raise exception 'La messagerie est réservée aux porteurs de la carte'; end if;
  if autre = auth.uid() or not _profil_actif(autre) then raise exception 'Conversation impossible'; end if;
  if est_mineur(auth.uid()) <> est_mineur(autre) then raise exception 'Conversation impossible'; end if;
  if est_mineur(auth.uid()) and exists(select 1 from profils where id in (auth.uid(), autre) and foyer_parent_id is null) then
    raise exception 'Entre jeunes, la messagerie passe par des comptes rattachés à un parent.';
  end if;
  if exists(select 1 from blocages where profil_id = auth.uid() and bloque_id = autre) then
    raise exception 'Vous avez bloqué ce membre : débloquez-le d’abord (Réglages > Membres bloqués).'; end if;
  if exists(select 1 from blocages where profil_id = autre and bloque_id = auth.uid()) then
    raise exception 'Ce membre ne reçoit pas de messages.'; end if;
  select k.id into c from canaux k
    join canal_membres a on a.canal_id = k.id and a.profil_id = auth.uid()
    join canal_membres b on b.canal_id = k.id and b.profil_id = autre
   where k.type = 'prive' limit 1;
  if c is null then
    if not est_gouvernement() and (select count(*) from canaux k join canal_membres a on a.canal_id = k.id and a.profil_id = auth.uid()
                                     where k.type = 'prive' and k.created_at > now() - interval '24 hours') >= 5 then
      raise exception 'Vous avez ouvert beaucoup de conversations aujourd’hui : réessayez demain.';
    end if;
    insert into canaux(nom, type) values (nom_affiche(auth.uid()) || ' · ' || nom_affiche(autre), 'prive') returning id into c;
    insert into canal_membres(canal_id, profil_id) values (c, auth.uid()), (c, autre);
  end if;
  return c;
end $function$;

create or replace function public._messages_garde()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare k canaux; autre uuid;
begin
  if auth.uid() is null or coalesce(current_setting('dk.systeme', true), '') = '1' then return new; end if;
  if not _profil_actif(auth.uid()) then raise exception 'Votre compte ne permet plus d’écrire.'; end if;
  if est_gouvernement() then return new; end if;
  if (select count(*) from messages where auteur_id = auth.uid() and created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'Vous écrivez beaucoup en peu de temps : patientez quelques minutes.';
  end if;
  select * into k from canaux where id = new.canal_id;
  if k.type = 'prive' then
    select profil_id into autre from canal_membres where canal_id = k.id and profil_id <> auth.uid() limit 1;
    if autre is null or not _profil_actif(autre) then raise exception 'Ce membre ne peut plus recevoir de messages.'; end if;
    if exists(select 1 from blocages where profil_id = auth.uid() and bloque_id = autre) then
      raise exception 'Vous avez bloqué ce membre : débloquez-le pour lui écrire.'; end if;
    if exists(select 1 from blocages where profil_id = autre and bloque_id = auth.uid()) then
      raise exception 'Ce membre ne reçoit plus vos messages.'; end if;
    if not exists(select 1 from messages where canal_id = k.id and auteur_id = autre)
       and (select count(*) from messages where canal_id = k.id and auteur_id = auth.uid()) >= 5 then
      raise exception 'Attendez sa réponse avant d’écrire encore : 5 messages sont restés sans réponse.';
    end if;
  end if;
  return new;
end $function$;
drop trigger if exists messages_garde on public.messages;
create trigger messages_garde before insert on public.messages for each row execute function public._messages_garde();

-- §11 Argent -------------------------------------------------------------------------------------------
drop function if exists public.encaisser(uuid, objet_paiement, numeric, moyen_paiement, text, text);
create or replace function public.encaisser(p_profil uuid, p_objet objet_paiement, p_montant numeric, p_moyen moyen_paiement, p_note text DEFAULT NULL::text, p_reference text DEFAULT NULL::text, p_doublon_ok boolean DEFAULT false)
 returns text language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare r paiements; prof profils; t numeric; lib text; dr record;
        jour date := (now() at time zone 'Europe/Paris')::date;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  select * into prof from profils where id = p_profil;
  if p_profil is not null and prof.id is null then raise exception 'Membre introuvable'; end if;
  if prof.id is not null and (prof.decede_le is not null or prof.efface_le is not null) and p_objet in ('carte','cotisation_mensuelle','cotisation_senior') then
    raise exception 'Ce compte n’est plus actif (décès ou effacement) : enregistrez un don à la place.'; end if;
  if p_objet in ('carte','cotisation_mensuelle','cotisation_senior') then
    lib := case p_objet when 'carte' then 'la carte' when 'cotisation_mensuelle' then 'un mois de cotisation' else 'un mois de cotisation senior' end;
    if p_profil is null then raise exception 'La carte et les cotisations s’enregistrent au nom d’un membre : choisissez-le.'; end if;
    t := _tarif_eur(p_objet);
    if t is null then raise exception 'Le tarif de % n’est pas réglé (Réglages).', lib; end if;
    if p_montant is null or round(p_montant, 2) <> round(t, 2) then
      raise exception 'Montant refusé : % coûte % € (montant saisi : % €). Un montant en plus s’enregistre en don.', lib, t, coalesce(p_montant::text, '?');
    end if;
  end if;
  if p_objet = 'carte' and exists (
       select 1 from paiements x
        where x.profil_id = p_profil and x.objet = 'carte' and x.sens = 'encaissement'
          and fin_carte((x.created_at at time zone 'Europe/Paris')::date) = fin_carte(jour)
          and x.montant > coalesce((select sum(y.montant) from paiements y where y.origine_id = x.id and y.sens = 'remboursement'), 0)) then
    raise exception 'Ce membre a déjà payé sa carte pour la période qui se termine le % : pas de deuxième carte.', to_char(fin_carte(jour), 'DD/MM/YYYY');
  end if;
  -- V8 : même membre, même objet, même montant il y a moins de 15 minutes (deux personnes à l'accueil, double appui)
  if not coalesce(p_doublon_ok, false) and p_profil is not null then
    select x.numero_recu, x.created_at into dr from paiements x
     where x.profil_id = p_profil and x.objet = p_objet and x.montant = round(p_montant, 2) and x.sens = 'encaissement'
       and x.created_at > now() - interval '15 minutes'
       and not exists (select 1 from paiements y where y.origine_id = x.id and y.sens = 'remboursement')
     order by x.created_at desc limit 1;
    if found then
      raise exception 'Déjà encaissé il y a % min (reçu %). Si ce membre paie bien une deuxième fois, confirmez.',
        greatest(1, round(extract(epoch from now() - dr.created_at) / 60)::int), dr.numero_recu
        using hint = 'dk_doublon';
    end if;
  end if;
  r := _nouveau_paiement(p_profil, case when p_profil is null then p_note end, p_objet, p_montant, p_moyen, p_note, p_reference, null, null,
                         case when p_objet in ('don','cagnotte') then null else 'finances' end);
  perform set_config('dk.systeme', '1', true);
  if p_objet = 'carte' then
    update paiements set carte_valide_avant = prof.carte_valide_jusquau where id = r.id;
    update profils set statut = case when statut = 'suspendue' then statut else 'active'::statut_carte end,
           carte_valide_jusquau = greatest(coalesce(carte_valide_jusquau, date '1900-01-01'), fin_carte(jour)),
           formule = coalesce(formule_souhaitee, formule, 'carte_seule') where id = p_profil;
  elsif p_objet in ('cotisation_mensuelle','cotisation_senior') then
    update profils set formule = case p_objet when 'cotisation_senior' then 'senior'::formule_adhesion else 'cotisant'::formule_adhesion end,
           cotisation_a_jour_jusquau = (greatest(coalesce(cotisation_a_jour_jusquau, current_date), current_date) + interval '1 month')::date
     where id = p_profil;
  end if;
  perform set_config('dk.systeme', '0', true);
  return r.numero_recu;
end $function$;
revoke all on function public.encaisser(uuid, objet_paiement, numeric, moyen_paiement, text, text, boolean) from public, anon;
grant execute on function public.encaisser(uuid, objet_paiement, numeric, moyen_paiement, text, text, boolean) to authenticated;

-- Un remboursement total annule ce qu'il avait ouvert : la carte de la période, ou le mois de cotisation.
create or replace function public.rembourser(p_paiement uuid, p_motif text, p_montant numeric DEFAULT NULL::numeric, p_moyen moyen_paiement DEFAULT NULL::moyen_paiement)
 returns text language plpgsql security definer set search_path to 'public'
as $function$
declare o paiements; r paiements; deja numeric; total boolean; fin date; avant date;
begin
  select * into o from paiements where id = p_paiement;
  if o.id is null or o.sens <> 'encaissement' then raise exception 'Paiement introuvable'; end if;
  if not (est_tresorerie() or (o.evenement_id is not null and peut_gerer_evenement(o.evenement_id) and dirige_le_pole(o.pole_id))) then
    raise exception 'Réservé à la trésorerie';
  end if;
  if coalesce(btrim(p_motif), '') = '' then raise exception 'Le motif est obligatoire.'; end if;
  select coalesce(sum(montant), 0) into deja from paiements where origine_id = o.id and sens = 'remboursement';
  if coalesce(p_montant, o.montant - deja) <= 0 or coalesce(p_montant, o.montant - deja) > o.montant - deja then
    raise exception 'Montant de remboursement invalide (reste remboursable : % €).', o.montant - deja;
  end if;
  total := coalesce(p_montant, o.montant - deja) = o.montant - deja;
  r := _nouveau_paiement(o.profil_id, o.payeur_nom, o.objet, coalesce(p_montant, o.montant - deja), coalesce(p_moyen, o.moyen),
                         p_motif, o.numero_recu, o.evenement_id, o.inscription_id, o.pole_id, 'remboursement', o.id);
  if o.inscription_id is not null and total then
    perform set_config('dk.systeme', '1', true);
    update inscriptions set paye_le = null, paye_note = 'Remboursé ' || r.numero_recu where id = o.inscription_id;
    perform set_config('dk.systeme', '0', true);
  end if;
  if total and o.profil_id is not null and o.objet in ('carte','cotisation_mensuelle','cotisation_senior') then
    perform set_config('dk.systeme', '1', true);
    if o.objet = 'carte' then
      select max(fin_carte((x.created_at at time zone 'Europe/Paris')::date)) into fin from paiements x
       where x.profil_id = o.profil_id and x.objet = 'carte' and x.sens = 'encaissement' and x.id <> o.id
         and x.montant > coalesce((select sum(y.montant) from paiements y where y.origine_id = x.id and y.sens = 'remboursement'), 0);
      avant := make_date(extract(year from fin_carte((o.created_at at time zone 'Europe/Paris')::date))::int - 1, 12, 31);
      -- autre carte payée > validité notée avant ce paiement > fin de la période précédente
      fin := coalesce(fin, o.carte_valide_avant, case when o.created_at < now() - interval '1 day' then avant end);
      update profils set carte_valide_jusquau = case when fin is null then null else least(carte_valide_jusquau, fin) end,
             statut = case when statut <> 'active' then statut
                           when fin is null then 'sans_carte'::statut_carte
                           when least(carte_valide_jusquau, fin) < current_date then 'expiree'::statut_carte else statut end
       where id = o.profil_id;
    else
      update profils set cotisation_a_jour_jusquau = (cotisation_a_jour_jusquau - interval '1 month')::date
       where id = o.profil_id and cotisation_a_jour_jusquau is not null;
    end if;
    perform set_config('dk.systeme', '0', true);
  end if;
  return r.numero_recu;
end $function$;

-- §12 E-mail, QR de carte ------------------------------------------------------------------------------
-- L'e-mail de la fiche suit celui du compte (changé par le membre depuis son espace, ou par le bureau
-- dans le tableau de bord Supabase quand la boîte est perdue).
create or replace function public._auth_email_vers_profil()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare prev text;
begin
  -- Intégration : un compte effacé garde une fiche vide (l'adresse « anonyme » posée par effacer_compte n'y est pas recopiée)
  if new.email is distinct from old.email and not exists (select 1 from public.profils where id = new.id and efface_le is not null) then
    prev := current_setting('dk.systeme', true);
    perform set_config('dk.systeme', '1', true);
    update public.profils set email = new.email where id = new.id;
    perform set_config('dk.systeme', coalesce(prev, '0'), true);
    insert into public.journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (new.id, 'Système', 'changement d’adresse e-mail du compte', 'profils', new.id::text, '{}'::jsonb);
  end if;
  return new;
end $function$;
revoke all on function public._auth_email_vers_profil() from public, anon, authenticated;
drop trigger if exists on_auth_user_email on auth.users;
create trigger on_auth_user_email after update of email on auth.users
  for each row execute function public._auth_email_vers_profil();

-- Téléphone perdu ou carte photographiée : un nouveau QR rend l'ancien inutilisable.
create or replace function public.nouveau_qr_carte(p_profil uuid default null)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare cible uuid := coalesce(p_profil, auth.uid());
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  if cible <> auth.uid() and not est_gouvernement()
     and not exists(select 1 from profils where id = cible and foyer_parent_id = auth.uid() and est_mineur(cible)) then
    raise exception 'Action impossible.'; end if;
  perform set_config('dk.systeme', '1', true);
  update profils set carte_jeton = gen_random_uuid() where id = cible;
  perform set_config('dk.systeme', '0', true);
end $function$;

-- §13 Suppression de compte ------------------------------------------------------------------------------
create or replace function public.demander_suppression_compte(p_motif text default null)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare dest uuid[];
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  insert into demandes_suppression_compte (profil_id, motif) values (auth.uid(), nullif(btrim(coalesce(p_motif, '')), ''))
  on conflict (profil_id) do update set demande_le = now(), motif = excluded.motif, statut = 'en_attente', reponse = null, traite_le = null, traite_par = null;
  select array_agg(id) into dest from profils where _profil_actif(id) and (role in ('gouvernement','admin') or fonction_bureau in ('secretaire','secretaire_adjoint'));
  perform notifier(dest, 'suppression.compte', 'Demande de suppression de compte', 'Un membre demande l’effacement de son compte (délai : 30 jours).',
                   '/admin#membres', 'suppression:' || auth.uid(), 1::smallint, true);
end $function$;

create or replace function public.annuler_suppression_compte()
 returns void language sql security definer set search_path to 'public'
as $function$ update demandes_suppression_compte set statut = 'annulee', traite_le = now() where profil_id = auth.uid() and statut = 'en_attente'; $function$;

-- Effacement complet par le bureau : rien d'identifiant ne reste, les dossiers et la comptabilité restent
-- (anonymes). Renvoie les chemins des fichiers à supprimer du stockage (pièces, photos) que l'écran supprime
-- ensuite avec storage.remove(), puis le compte Auth se supprime dans le tableau de bord sans rien détruire.
create or replace function public.effacer_compte(p_profil uuid, p_motif text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare pr profils; moi_p uuid; prev text; chemins text[] := '{}'; nd int; lib jsonb; v_dem timestamptz;
        v_systeme boolean := session_user = 'postgres' and coalesce(current_setting('dk.effacement_inactif', true), '') = '1';
begin
  -- Intégration L3 : l'anonymisation planifiée des comptes inactifs (anonymiser_inactifs, tâche du serveur) appelle aussi ce moteur
  if not (est_gouvernement() or v_systeme) then raise exception 'Réservé au gouvernement.'; end if;
  if p_profil = auth.uid() then raise exception 'Un autre membre du gouvernement efface votre compte.'; end if;
  if length(btrim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez le motif (10 caractères au moins).'; end if;
  select * into pr from profils where id = p_profil;
  if pr.id is null then raise exception 'Membre introuvable.'; end if;
  if pr.efface_le is not null then return jsonb_build_object('ok', true, 'deja', true, 'chemins', '[]'::jsonb); end if;
  -- Intégration (option notifications, plan C.0) : 30 jours pour changer d'avis après « Supprimer mon compte »
  select demande_le into v_dem from demandes_suppression_compte where profil_id = p_profil and statut = 'en_attente';
  if v_dem is not null and v_dem > now() - interval '30 days' then
    raise exception 'Délai de 30 jours : la personne peut encore annuler sa demande. Effacement possible à partir du %.',
      to_char((v_dem + interval '30 days') at time zone 'Europe/Paris', 'DD/MM/YYYY');
  end if;
  if exists(select 1 from dossiers_avenir d where d.profil_id = p_profil and _prete_avenir(d.id) - _rembourse_avenir(d.id) > 0) then
    raise exception 'Un prêt du Fonds d’avenir n’est pas soldé : le compte ne peut pas être effacé avant (obligation de suivi).';
  end if;
  if pr.role = 'admin' and (select count(*) from profils where role = 'admin' and id <> p_profil and _profil_actif(id)) = 0 then
    raise exception 'Il faut au moins un autre administrateur.'; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  moi_p := (select id from personnes where profil_id = p_profil);
  lib := _liberer_dossiers(p_profil, null, 'a quitté la maison');
  -- dossiers : ceux en cours sont clos, les textes de la famille effacés, les statistiques gardées
  update demandes set statut = 'close' where auteur_id = p_profil and statut not in ('resolue','close');
  update demandes set description = null, reponses = '{}'::jsonb, recherche = null,
         objet = coalesce((select s.nom from services s where s.id = demandes.service_id), 'Demande')
   where auteur_id = p_profil;
  get diagnostics nd = row_count;
  update demande_messages set contenu = '[message effacé à la demande du membre]' where auteur_id = p_profil;
  select coalesce(array_agg(chemin), '{}') into chemins from demande_pieces p
   where p.chemin is not null and (p.ajoute_par = p_profil or p.demande_id in (select id from demandes where auteur_id = p_profil));
  delete from demande_pieces where ajoute_par = p_profil or demande_id in (select id from demandes where auteur_id = p_profil);
  delete from candidatures where demande_id in (select id from demandes where auteur_id = p_profil);
  -- inscriptions : on garde le nombre de places, pas qui
  update inscriptions set nom = 'Ancien membre', telephone = null, email = null, contact_urgence_nom = null, contact_urgence_tel = null, remarque = null
   where profil_id = p_profil;
  update inscription_personnes set nom = null, telephone = null
   where inscription_id in (select id from inscriptions where profil_id = p_profil);
  -- fiche du registre : identité, coordonnées, santé, photo
  if moi_p is not null then
    select chemins || coalesce(array_agg(photo_path) filter (where photo_path is not null), '{}') into chemins from personnes where id = moi_p;
    delete from notes_personne where personne_id = moi_p;
    delete from rapports_suivi where personne_id = moi_p;
    delete from suivi_referents where personne_id = moi_p;
  end if;
  -- accès, abonnements, messages privés, notifications
  delete from pole_membres where profil_id = p_profil;
  delete from canal_membres where profil_id = p_profil;
  delete from abonnements_push where profil_id = p_profil;
  delete from notifications where profil_id = p_profil;
  delete from suivi_referents where profil_id = p_profil;
  delete from accompagnateurs where profil_id = p_profil;
  delete from blocages where profil_id = p_profil or bloque_id = p_profil;
  update messages set contenu = '[message effacé]', auteur_nom = 'Ancien membre' where auteur_id = p_profil;
  update offres_pro set statut = 'fermee' where auteur_id = p_profil;
  -- le profil reste (les paiements, reçus et dossiers y sont rattachés), vidé
  update profils set prenom = 'Ancien', nom = 'membre', nom_usage = null, email = null, telephone = null, date_naissance = null,
         ville = null, pays = null, village = null, village_id = null, village2 = null, village2_id = null, village2_type = null,
         departement = null, parrain = null, pere = null, mere = null, conjoint = null, enfants = null, fratrie = null,
         langues = null, competences = null, disponibilites = null, apport = null, metier = null, activite = null, logement = null,
         langues_codes = '{}', competences_codes = '{}', disponibilites_codes = '{}', apport_codes = '{}',
         charte_signature = null, visible_annuaire = false, telephone_visible = false, consentement_nouvelles = false,
         consentement_image = false, consentement_poles_le = null, role = 'membre', fonction_bureau = null,
         benevole = false, intervenant = false, foyer_parent_id = null, carte_jeton = gen_random_uuid(),
         efface_le = now(), sortie_le = coalesce(sortie_le, now()), sortie_type = coalesce(sortie_type, 'suppression')
   where id = p_profil;
  update profils set foyer_parent_id = null where foyer_parent_id = p_profil;
  -- Intégration L3 / L2b / L6 (tables créées après ce lot : lecture dynamique) : réglages de notification, besoins déclarés,
  -- moyen de contact des rendez-vous avec l'avocate, lectures des conversations
  if to_regclass('public.reglages_notif') is not null then execute 'delete from public.reglages_notif where profil_id = $1' using p_profil; end if;
  if to_regclass('public.preferences_notif') is not null then execute 'delete from public.preferences_notif where profil_id = $1' using p_profil; end if;
  if to_regclass('public.besoins_declares') is not null then execute 'delete from public.besoins_declares where profil_id = $1' using p_profil; end if;
  if to_regclass('public.besoins_accords') is not null then execute 'delete from public.besoins_accords where profil_id = $1' using p_profil; end if;
  if to_regclass('public.avocate_demandes') is not null then
    execute 'update public.avocate_demandes set contact = null, statut = case when statut in (''proposee'',''demandee'',''creneau_propose'',''acceptee'') then ''annulee'' else statut end where auteur_id = $1' using p_profil;
  end if;
  if to_regclass('public.canal_lectures') is not null then execute 'delete from public.canal_lectures where profil_id = $1' using p_profil; end if;
  -- Intégration (option notifications) : la connexion est fermée (adresse remplacée, compte bloqué, sessions coupées).
  -- Si le schéma auth refuse, la consigne de l'écran reste : supprimer le compte dans le tableau de bord.
  begin
    execute 'update auth.users set email = $2 where id = $1' using p_profil, 'ancien-' || replace(p_profil::text, '-', '') || '@anonyme.invalid';
    begin execute 'update auth.users set phone = null, banned_until = ''infinity'' where id = $1' using p_profil; exception when others then null; end;
    begin execute 'delete from auth.sessions where user_id = $1' using p_profil; exception when others then null; end;
  exception when others then raise log 'effacer_compte auth : %', sqlerrm;
  end;
  perform set_config('dk.systeme', '1', true);
  -- fiche du registre vidée APRÈS le profil (le déclencheur profils_vers_personne ne recrée plus rien : efface_le)
  perform _effacer_fiches_de(p_profil);
  update demandes_suppression_compte set statut = 'effectuee', traite_par = auth.uid(), traite_le = now() where profil_id = p_profil;
  -- journal (en dernier, après les mises à jour ci-dessus qui s'y inscrivent) : l'historique de ses données personnelles disparaît, la trace de l'effacement reste
  update journal set details = null where objet in ('profils','personnes','personne') and objet_id in (p_profil::text, coalesce(moi_p::text, '-'));
  delete from journal_masque where journal_id in (select id from journal where objet in ('profils','personnes','personne') and objet_id in (p_profil::text, coalesce(moi_p::text, '-')));
  update journal set acteur_nom = 'Ancien membre' where acteur_id = p_profil;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), coalesce(nom_affiche(auth.uid()), 'Système'), 'effacement de compte', 'profils', p_profil::text, jsonb_build_object('motif', btrim(p_motif)));
  return jsonb_build_object('ok', true, 'demandes_anonymisees', nd, 'chemins', to_jsonb(chemins)) || lib;
end $function$;

-- Anonymisation des fiches d'un compte (utilisée par effacer_compte ET par la suppression directe dans Auth).
-- Corrige l'ancien déclencheur : il gardait téléphone, e-mail, ville, métier, notes, santé et photo, et
-- supprimait les parents ajoutés par le membre même quand ses frères et sœurs y étaient reliés.
create or replace function public._effacer_fiches_de(p uuid)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  delete from personnes x where x.cree_par = p and x.profil_id is null and not x.decede
     and not exists(select 1 from foyer_membres f join foyer_membres g on g.foyer_id = f.foyer_id
                     join personnes y on y.id = g.personne_id
                    where f.personne_id = x.id and g.role in ('responsable','conjoint')
                      and y.profil_id is not null and y.profil_id <> p)
     and not exists(select 1 from liens l join personnes y on y.id = case when l.de_id = x.id then l.vers_id else l.de_id end
                    where (l.de_id = x.id or l.vers_id = x.id) and y.profil_id is not null and y.profil_id <> p)
     and not exists(select 1 from demandes d where d.pour_personne_id = x.id or d.beneficiaire_id = x.id)
     and not exists(select 1 from notes_personne n where n.personne_id = x.id);
  update personnes set prenom = null, nom = null, nom_usage = null, sexe = null, date_naissance = null, annee_naissance = null,
         lieu_naissance = null, pays_naissance = null, pays_residence = null, annee_arrivee_france = null,
         origine = null, origine_precision = null, telephone = null, email = null, ville = null, activite = null, metier = null,
         logement = null, classe = null, etablissement = null, besoins_codes = '{}', village_id = null, village2_id = null,
         village2_type = null, notes = null, photo_path = null, mineur_declare = null,
         visibilite = 'foyer', efface = true, profil_id = null
   where profil_id = p;
end $function$;

create or replace function public.profils_effacer_personne()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare prev text;
begin
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  perform _effacer_fiches_de(old.id);
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return old;
end $function$;

-- Le profil effacé ne recrée plus de fiche au registre à chaque mise à jour.
create or replace function public.profils_vers_personne()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare prev text; pid uuid; parent_p uuid; f uuid;
begin
  if new.efface_le is not null then return null; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  insert into personnes (profil_id, prenom, nom, date_naissance, village_id, cree_par)
  values (new.id, nullif(btrim(new.prenom),''), nullif(btrim(new.nom),''), new.date_naissance, new.village_id, new.id)
  on conflict (profil_id) do update set prenom = excluded.prenom, nom = excluded.nom,
         date_naissance = excluded.date_naissance,
         village_id = coalesce(excluded.village_id, personnes.village_id)
  returning id into pid;
  if new.foyer_parent_id is not null and est_mineur(new.id)
     and exists(select 1 from profils where id = new.foyer_parent_id) then
    select id into parent_p from personnes where profil_id = new.foyer_parent_id;
    if parent_p is null then
      insert into personnes (profil_id, cree_par) values (new.foyer_parent_id, new.foyer_parent_id) returning id into parent_p;
    end if;
    select foyer_id into f from foyer_membres where personne_id = parent_p and role in ('responsable','conjoint');
    if f is null then
      insert into foyers (cree_par) values (new.foyer_parent_id) returning id into f;
      insert into foyer_membres (foyer_id, personne_id, role) values (f, parent_p, 'responsable');
    end if;
    insert into foyer_membres (foyer_id, personne_id, role) values (f, pid, 'enfant') on conflict do nothing;
    if not exists(select 1 from liens where de_id = parent_p and vers_id = pid and type = 'parent') then
      insert into liens (de_id, vers_id, type, cree_par) values (parent_p, pid, 'parent', new.foyer_parent_id);
    end if;
  end if;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return null;
end $function$;

-- router_demande figeait auteur, objet et description à chaque mise à jour, même pour la clé étrangère
-- (ON DELETE SET NULL annulé en silence, référence orpheline) et pour l'effacement demandé par le membre.
create or replace function public.router_demande()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT' then
    new.auteur_id := coalesce(auth.uid(), new.auteur_id);
    select pole_id, confidentiel into new.pole_id, new.sante from services where id = new.service_id;
    new.sante := coalesce(new.sante, false);
    new.statut := 'nouvelle'; new.referent_id := null;
  else
    -- le passage à NULL reste permis : c'est l'action ON DELETE SET NULL de la clé étrangère (compte supprimé)
    if new.auteur_id is not null then new.auteur_id := old.auteur_id; end if;
    new.sante := old.sante;
    if coalesce(current_setting('dk.systeme', true), '') <> '1' then
      new.objet := old.objet; new.description := old.description;
    end if;
    if auth.uid() is not null
       and coalesce(current_setting('dk.systeme', true), '') <> '1' then
      new.pole_id := old.pole_id; new.service_id := old.service_id;
      new.pour_personne_id := old.pour_personne_id;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $function$;

-- Plus de cascade destructrice quand un compte Auth est supprimé à la main :
--  * les dossiers d'aide restent (auteur effacé), ainsi que le travail des pôles ;
--  * un dossier du Fonds d'avenir bloque la suppression (prêt, versements, remboursements à garder) ;
--  * les tâches et pièces gardent leur trace (auteur effacé) au lieu de bloquer la suppression.
alter table public.demandes alter column auteur_id drop not null;
alter table public.demandes drop constraint if exists demandes_auteur_id_fkey;
alter table public.demandes add constraint demandes_auteur_id_fkey foreign key (auteur_id) references public.profils(id) on delete set null;
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_profil_id_fkey;
alter table public.dossiers_avenir add constraint dossiers_avenir_profil_id_fkey foreign key (profil_id) references public.profils(id) on delete restrict;
alter table public.taches_internes alter column cree_par drop not null;
alter table public.taches_internes drop constraint if exists taches_internes_cree_par_fkey;
alter table public.taches_internes add constraint taches_internes_cree_par_fkey foreign key (cree_par) references public.profils(id) on delete set null;
alter table public.demande_pieces alter column ajoute_par drop not null;
alter table public.demande_pieces drop constraint if exists demande_pieces_ajoute_par_fkey;
alter table public.demande_pieces add constraint demande_pieces_ajoute_par_fkey foreign key (ajoute_par) references public.profils(id) on delete set null;


-- Droits d'exécution (cas limites) ----------------------------------------------------------------------
revoke all on function public._profils_proteger_cas(), public._profil_actif(uuid), public._liberer_dossiers(uuid, text, text),
  public._messages_garde(), public._effacer_fiches_de(uuid), public.passage_majorite() from public, anon, authenticated;
grant execute on function public._profil_actif(uuid) to authenticated;   -- ne renvoie qu'un booléen ; utilisé via est_du_pole (definer)
revoke all on function public.signaler_deces(uuid, date, text), public.declarer_deces_membre(uuid, date, int, boolean),
  public.ecarter_signalement_deces(uuid, text), public.changer_parent_rattachement(uuid, uuid, text),
  public.quitter_foyer(uuid[], text), public.modifier_lien(uuid, text), public.sortie_membre(uuid, text, text),
  public.annuler_sortie_membre(uuid, text), public.passation_bureau(text, uuid, boolean), public.bloquer_membre(uuid),
  public.debloquer_membre(uuid), public.mes_blocages(), public.nouveau_qr_carte(uuid), public.demander_suppression_compte(text),
  public.annuler_suppression_compte(), public.effacer_compte(uuid, text), public.dossiers_de_membre(uuid, text) from public, anon;
grant execute on function public.signaler_deces(uuid, date, text), public.declarer_deces_membre(uuid, date, int, boolean),
  public.ecarter_signalement_deces(uuid, text), public.changer_parent_rattachement(uuid, uuid, text),
  public.quitter_foyer(uuid[], text), public.modifier_lien(uuid, text), public.sortie_membre(uuid, text, text),
  public.annuler_sortie_membre(uuid, text), public.passation_bureau(text, uuid, boolean), public.bloquer_membre(uuid),
  public.debloquer_membre(uuid), public.mes_blocages(), public.nouveau_qr_carte(uuid), public.demander_suppression_compte(text),
  public.annuler_suppression_compte(), public.effacer_compte(uuid, text), public.dossiers_de_membre(uuid, text) to authenticated;

-- =====================================================================================================
-- §B BUREAU (V8-bureau.md, sans A1, A2 « mes_a_traiter complet », A3 : déjà dans les urgences ou dans L2)
-- =====================================================================================================

-- §B.A6 Le vice-président (voit_finances : trésorier, adjoint, présidence) lit les finances qu'on lui montre ----
-- Remplacements ciblés (arrêt si le motif est introuvable ; rejouable : rien n'est fait si c'est déjà en place).
do $$
declare f text; d text; n text;
begin
  foreach f in array array['finances_tableau(date,date)', '_export_comptable_brut(date,date)', 'etat_fonds(date,date)'] loop
    d := pg_get_functiondef(('public.' || f)::regprocedure);
    if d ~ 'est_tresorerie\(\) or voit_finances\(\)' then continue; end if;
    n := replace(d, 'if not est_tresorerie() then', 'if not (est_tresorerie() or voit_finances()) then');
    if n = d then raise exception 'A6 : contrôle d''accès introuvable dans %', f; end if;
    execute n;
  end loop;
  d := pg_get_functiondef('public.rapport_ag(date,date)'::regprocedure);
  if d !~ 'est_gouvernement\(\) or voit_finances\(\)' then
    n := replace(d, 'est_tresorerie() or est_gouvernement()', 'est_tresorerie() or est_gouvernement() or voit_finances()');
    if n = d then raise exception 'A6 : contrôle d''accès introuvable dans rapport_ag'; end if;
    execute n;
  end if;
end $$;
alter policy r_plan on public.plan_comptable using (est_tresorerie() or voit_finances());
alter policy r_depots on public.depots using (est_tresorerie() or voit_finances());
alter policy r_clotures on public.clotures using (est_tresorerie() or voit_finances() or personne_id = auth.uid());
alter policy r_depenses on public.depenses using (est_tresorerie() or voit_finances() or saisi_par = auth.uid() or dirige_le_pole(pole_id));
-- (encaisser, valider_depense, enregistrer_depot, clore_exercice… restent réservés à la trésorerie)

-- §B.A7 Secrétariat : Communication (annonces), Journal, Documents de la maison, lecture d'Équipe ----------------
-- Journal : version urgences (salons privés cachés, U2) + paiements cachés à qui ne voit pas les finances.
create or replace function public._journal_ligne_visible(p_objet text, p_objet_id text)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select not (p_objet = 'demandes' and exists (select 1 from demandes d where d.id::text = p_objet_id and coalesce(d.sante, false)
                                                  and d.referent_id is distinct from auth.uid() and not dirige_le_pole(d.pole_id)))
     and not (p_objet = 'canaux' and exists (select 1 from canaux k where k.id::text = p_objet_id and k.type = 'prive'))
     and (p_objet <> 'paiements' or voit_finances() or est_gouvernement());
$function$;
alter policy r_journal on public.journal using ((est_gouvernement() or est_secretariat()) and _journal_ligne_visible(objet, objet_id));

-- Annonces : le secrétariat et la présidence rédigent (brouillons compris).
-- Vérification d'intégration (27/12) : est_direction_bureau() n'est pas exécutable par anon. Placée dans une politique
-- « public », elle faisait échouer TOUTE lecture des annonces par un visiteur (« permission denied for function
-- est_direction_bureau ») : annonce du forum « introuvable » sur le site. La lecture publique garde donc sa règle
-- d'avant, et les droits du bureau passent par des politiques réservées aux comptes connectés.
drop policy if exists w_publications on public.publications;
create policy w_publications on public.publications for all to authenticated
  using (est_gouvernement() or est_secretariat() or est_direction_bureau())
  with check (est_gouvernement() or est_secretariat() or est_direction_bureau());
drop policy if exists r_publications on public.publications;
create policy r_publications on public.publications for select
  using ((publie and (public or a_signe_charte())) or est_gouvernement());
drop policy if exists r_publications_bureau on public.publications;
create policy r_publications_bureau on public.publications for select to authenticated
  using (est_secretariat() or est_direction_bureau());

-- Équipe et rôles : lecture pour le secrétariat et la présidence (nommer reste aux administrateurs : definir_acces).
do $$
declare d text := pg_get_functiondef('public.equipe()'::regprocedure); n text;
begin
  if d ~ 'est_secretariat\(\)' then return; end if;
  n := replace(d, 'if not (est_gouvernement() or dirige_un) then', 'if not (est_gouvernement() or dirige_un or est_secretariat() or est_direction_bureau()) then');
  n := replace(n, 'Réservé au gouvernement et aux responsables de pôle.', 'Réservé au bureau et aux responsables de pôle.');
  if n = d then raise exception 'A7 : contrôle d''accès introuvable dans equipe()'; end if;
  execute n;
end $$;

-- Documents de la maison (sans pôle, hors administratif) : modèles de courrier, comptes rendus.
create or replace function public.gere_document(p_pole text)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select est_gouvernement() or (p_pole is null and est_secretariat()) or (p_pole is not null and peut_creer_pour_pole(p_pole));
$function$;
create or replace function public.voit_document(p_pole text)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select est_gouvernement()
      or (p_pole is null and (est_secretariat() or exists(select 1 from pole_membres where profil_id = auth.uid())))
      or (p_pole is not null and est_du_pole(p_pole));
$function$;

-- §B.A9 Recherche tolérante : « 0622 », « +33 6 22… », « dk 2026 20 », « DK2026-0020 », « DOS 2026 0005 », « dos 2026 5 » ----
create or replace function public._numero_normalise(p_q text, p_prefixe text)
 returns text language sql immutable set search_path to 'public', 'pg_temp'
as $function$
  select case when upper(btrim(coalesce(p_q, ''))) ~ ('^' || p_prefixe || '\W*\d{4}\W*\d{1,4}$')
              then p_prefixe || '-' || substring(upper(btrim(p_q)) from '(\d{4})') || '-'
                   || lpad(substring(upper(btrim(p_q)) from '\d{4}\W*(\d{1,4})$'), 4, '0') end;
$function$;

create or replace function public.chercher_personne(p_q text, p_limite integer DEFAULT 20)
 RETURNS TABLE(personne_id uuid, profil_id uuid, prenom text, nom text, numero_membre text, ville text, age integer, telephone text, est_membre boolean, dossiers_ouverts integer, dossiers_total integer)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare q text := btrim(coalesce(p_q, '')); chiffres text; termes text[]; q_dk text; q_dos text; tel9 text;
begin
  if not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  if char_length(q) < 2 then return; end if;
  q_dk := _numero_normalise(q, 'DK');
  q_dos := _numero_normalise(q, 'DOS');
  chiffres := regexp_replace(q, '\D', '', 'g');
  -- indicatif : « +33 6… », « 0033 6… » → numéro national ; le 0 de tête est gardé pour comparer au « 0 » + 9 chiffres
  tel9 := case when char_length(chiffres) >= 9 then right(chiffres, 9) end;
  termes := case when q_dk is not null or q_dos is not null then '{}'::text[]
                 else array(select _norm_nom(w.t) from regexp_split_to_table(q, '\s+') as w(t) where _norm_nom(w.t) <> '') end;
  -- I2 (V5) : le filtre des droits (peut_ouvrir_dossier) joue DANS la sélection, AVANT la limite.
  -- DOS- : seulement un dossier que l'appelant voit (niveau resume, supervision ou complet), jamais la santé hors Solidarité.
  return query
    with cand as (
      select x.id from personnes x left join profils pr on pr.id = x.profil_id
       where not coalesce(x.efface, false)
         and (
              (cardinality(termes) > 0 and not exists (select 1 from unnest(termes) as u(t)
                  where (_norm_nom(x.prenom) || '|' || _norm_nom(x.nom) || '|' || _norm_nom(x.nom_usage)) not like '%' || u.t || '%'
                    and coalesce(_norm_nom(pr.prenom) || '|' || _norm_nom(pr.nom) || '|' || _norm_nom(pr.nom_usage), '') not like '%' || u.t || '%'))
           or (tel9 is not null and q_dk is null and q_dos is null
               and (right(regexp_replace(coalesce(pr.telephone, ''), '\D', '', 'g'), 9) = tel9
                    or right(regexp_replace(coalesce(x.telephone, ''), '\D', '', 'g'), 9) = tel9))
           or (char_length(chiffres) between 4 and 8 and q_dk is null and q_dos is null
               and (('0' || right(regexp_replace(coalesce(pr.telephone, ''), '\D', '', 'g'), 9)) like '%' || chiffres || '%'
                    or ('0' || right(regexp_replace(coalesce(x.telephone, ''), '\D', '', 'g'), 9)) like '%' || chiffres || '%'))
           or (coalesce(q_dk, case when upper(q) like 'DK-%' then upper(q) end) is not null
               and upper(pr.numero_membre) = coalesce(q_dk, upper(q)))
           or (coalesce(q_dos, case when upper(q) like 'DOS-%' then upper(q) end) is not null
               and exists (select 1 from demandes d where upper(d.numero) = coalesce(q_dos, upper(q)) and d.beneficiaire_id = x.id
                             and niveau_demande(d.id) in ('resume','supervision','complet')))
         )
         and peut_ouvrir_dossier(x.id)
       limit 500)
    select x.id, x.profil_id,
           coalesce(pr.prenom, x.prenom), coalesce(pr.nom_usage, pr.nom, x.nom_usage, x.nom), pr.numero_membre,
           coalesce(pr.ville, x.ville), _age(coalesce(pr.date_naissance, x.date_naissance), x.annee_naissance),
           case when _voit_contact(x.id) then nullif(btrim(coalesce(pr.telephone, x.telephone)), '') end,
           x.profil_id is not null,
           (select count(*)::int from _demandes_de_personne(x.id) d where d.statut not in ('resolue','close') and niveau_demande(d.id) <> 'aucun'),
           (select count(*)::int from _demandes_de_personne(x.id) d where niveau_demande(d.id) <> 'aucun')
      from cand c join personnes x on x.id = c.id left join profils pr on pr.id = x.profil_id
     order by (x.profil_id is null), coalesce(pr.prenom, x.prenom), coalesce(pr.nom, x.nom)
     limit greatest(1, least(coalesce(p_limite, 20), 100));
end $function$;

-- §B.A10 Coordonnées d'un mineur : seulement pour qui gère sa fiche, le suit ou traite son dossier en entier.
-- Le bureau ne voit plus le téléphone d'un enfant (recherche, dossier) : il passe par le parent.
create or replace function public._voit_contact(p uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select case
    when exists (select 1 from personnes x left join profils pr on pr.id = x.profil_id
                  where x.id = p and coalesce(_age(coalesce(pr.date_naissance, x.date_naissance), x.annee_naissance),
                                              case when coalesce(x.mineur_declare, false) then 0 else 99 end) < 18)
    -- (gere_personne ouvre tout au gouvernement : on garde ici sa seule partie « famille »)
    then exists (select 1 from personnes x where x.id = p and auth.uid() is not null and (
                   x.profil_id = auth.uid()
                or (x.profil_id is null and x.cree_par = auth.uid())
                or exists (select 1 from profils pr where pr.id = x.profil_id and pr.foyer_parent_id = auth.uid())
                or (not est_mineur(auth.uid()) and exists (select 1 from foyer_membres f join foyer_membres moi on moi.foyer_id = f.foyer_id
                                                            where f.personne_id = x.id and moi.personne_id = ma_personne()
                                                              and moi.role in ('responsable','conjoint')))))
      or _suit_personne(p)
      or exists(select 1 from _demandes_de_personne(p) d where niveau_demande(d.id) = 'complet')
    else est_gouvernement() or est_direction_bureau() or est_secretariat() or voit_finances()
      or exists(select 1 from _demandes_de_personne(p) d where niveau_demande(d.id) = 'complet')
      or _suit_personne(p)
      or (dirige_un_pole() and exists(select 1 from personnes x where x.id = p and _personne_partageable(x)))
  end;
$function$;

-- §B.A4 Écrire aux membres (envoi groupé) : gouvernement, présidence, secrétariat -------------------------------
create table if not exists public.envois_groupes (
  id uuid primary key default gen_random_uuid(),
  auteur_id uuid references public.profils(id) on delete set null,
  cible text not null, valeur text,
  titre text not null, corps text, url text, modele text,
  nb int not null default 0,
  le timestamptz not null default now());
alter table public.envois_groupes add column if not exists modele text;
alter table public.envois_groupes enable row level security;
drop policy if exists r_envois on public.envois_groupes;
create policy r_envois on public.envois_groupes for select using (est_gouvernement() or est_secretariat() or est_direction_bureau());
revoke all on public.envois_groupes from anon, authenticated;   -- (les droits par défaut de Supabase donnent tout, TRUNCATE compris)
grant select on public.envois_groupes to authenticated;

-- Destinataires : comptes actifs ayant signé la charte, majeurs (aucun envoi groupé à un mineur), hors soi.
create or replace function public._destinataires_envoi(p_cible text, p_valeur text)
 returns uuid[] language sql stable security definer set search_path to 'public'
as $function$
  select coalesce(array_agg(p.id), '{}') from profils p
   where p.charte_signee_le is not null and not est_mineur(p.id) and _profil_actif(p.id)
     and p.id is distinct from auth.uid()
     and case p_cible
           when 'tous' then true
           when 'carte_active' then carte_valide(p.id)
           when 'sans_carte' then not carte_valide(p.id)
           when 'village' then p_valeur ~ '^\d+$' and (p.village_id = p_valeur::int or p.village2_id = p_valeur::int)
           when 'pole' then exists (select 1 from pole_membres m where m.profil_id = p.id and m.pole_id = p_valeur)
           when 'activite' then p_valeur ~ '^[0-9a-f-]{36}$'
                and exists (select 1 from inscriptions i where i.profil_id = p.id and i.evenement_id = p_valeur::uuid and i.annulee_le is null)
           when 'nouveaux' then p.charte_signee_le > now() - interval '7 days'
           when 'bureau' then p.fonction_bureau is not null or p.role in ('gouvernement','admin')
           else false end;
$function$;

drop function if exists public.ecrire_aux_membres(text, text, text, text, text, boolean);
create or replace function public.ecrire_aux_membres(p_cible text, p_valeur text, p_titre text, p_corps text,
                                                     p_url text default '/espace', p_essai boolean default true, p_modele text default null)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare dest uuid[]; e uuid; nb int;
begin
  if not (est_gouvernement() or est_secretariat() or est_direction_bureau()) then raise exception 'Réservé au bureau (présidence, secrétariat, gouvernement).'; end if;
  if p_cible not in ('tous','carte_active','sans_carte','village','pole','activite','nouveaux','bureau') then raise exception 'Destinataires inconnus.'; end if;
  if p_cible in ('village','pole','activite') and nullif(btrim(coalesce(p_valeur, '')), '') is null then raise exception 'Choisissez le village, le pôle ou l’activité.'; end if;
  dest := _destinataires_envoi(p_cible, p_valeur);
  nb := coalesce(cardinality(dest), 0);
  if coalesce(p_essai, true) then return jsonb_build_object('nb', nb); end if;      -- compteur « 87 personnes recevront »
  if char_length(btrim(coalesce(p_titre, ''))) < 3 then raise exception 'Donnez un titre (3 caractères au moins).'; end if;
  if _libelle_interdit(p_titre || ' ' || coalesce(p_corps, '')) or _message_interdit(p_titre || ' ' || coalesce(p_corps, '')) then
    raise exception 'Ce message contient une mention interdite (RIB, n° de sécurité sociale, situation administrative…).' using hint = 'dk_message_interdit';
  end if;
  if nb = 0 then raise exception 'Personne ne correspond à ces destinataires.'; end if;
  if (select count(*) from envois_groupes where auteur_id = auth.uid() and le > now() - interval '1 day') >= 3 then
    raise exception 'Trois envois groupés par jour au plus. Réessayez demain.'; end if;
  insert into envois_groupes (auteur_id, cible, valeur, titre, corps, url, modele, nb)
  values (auth.uid(), p_cible, p_valeur, left(btrim(p_titre), 120), left(btrim(coalesce(p_corps, '')), 300),
          case when p_url like '/%' and p_url not like '//%' then left(p_url, 300) else '/espace' end,
          nullif(left(coalesce(p_modele, ''), 40), ''), nb)
  returning id into e;
  -- la notification attend la fin des heures calmes (21 h – 8 h) côté envoi : rien de plus ici
  perform notifier(dest, 'annonce', left(btrim(p_titre), 120), left(btrim(coalesce(p_corps, '')), 300), p_url, 'envoi:' || e, 1::smallint, false);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'envoi groupé', 'envois_groupes', e::text, jsonb_build_object('cible', p_cible, 'nb', nb));
  return jsonb_build_object('id', e, 'nb', nb);
end $function$;

-- Historique des envois avec « lu par N » (sans dire qui a lu).
create or replace function public.mes_envois_groupes(p_limite int default 20)
 returns table(id uuid, le timestamptz, auteur text, cible text, valeur text, titre text, modele text, nb int, lus int)
 language sql stable security definer set search_path to 'public'
as $function$
  select e.id, e.le, nom_affiche(e.auteur_id), e.cible, e.valeur, e.titre, e.modele, e.nb,
         (select count(*)::int from notifications n where n.cle = 'envoi:' || e.id and n.lue_le is not null)
    from envois_groupes e
   where est_gouvernement() or est_secretariat() or est_direction_bureau()
   order by e.le desc limit greatest(1, least(coalesce(p_limite, 20), 100));
$function$;

-- §B.A2 (partie L4) Nouvel inscrit : « Ouvrir le dossier » et « Accueilli·e » ------------------------------------
-- mes_a_traiter complète (pôles §8) est réécrite dans L2 : elle doit garder ces deux règles.
create or replace function public.marquer_accueilli(p_profil uuid)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare prev text;
begin
  if not (est_secretariat() or est_gouvernement() or est_direction_bureau()) then raise exception 'Réservé au bureau.'; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update profils set accueilli_le = now(), accueilli_par = auth.uid() where id = p_profil and accueilli_le is null;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  if found then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id)
    values (auth.uid(), nom_affiche(auth.uid()), 'accueil d’un nouvel inscrit', 'profils', p_profil::text);
  end if;
end $function$;

do $$
declare d text := pg_get_functiondef('public.mes_a_traiter()'::regprocedure); n text;
begin
  if d ~ 'accueilli_le is null' then return; end if;
  n := replace(d, '''/admin#membres'', ''Voir la fiche''', '''/admin#dossier/m/'' || p.id, ''Ouvrir le dossier''');
  n := replace(n, 'and p.charte_signee_le > now() - interval ''7 days''', 'and p.charte_signee_le > now() - interval ''14 days'' and p.accueilli_le is null');
  if n = d or n !~ 'accueilli_le is null' or n !~ 'dossier/m/' then raise exception 'A2 : branche nouvel_inscrit introuvable dans mes_a_traiter'; end if;
  execute n;
end $$;


-- §B.écrans État du compte d'un membre pour la fiche du back-office (sortie, décès, effacement, rattachement,
-- demande de suppression, accueil) : liste_membres_bo ne renvoie pas ces colonnes nouvelles.
create or replace function public.etat_compte_bo(p_profil uuid)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select case when not (est_gouvernement() or est_secretariat() or est_direction_bureau()) then null else (
    select jsonb_build_object(
      'decede_le', p.decede_le, 'sortie_le', p.sortie_le, 'sortie_type', p.sortie_type, 'efface_le', p.efface_le,
      'mineur', est_mineur(p.id), 'foyer_parent_id', p.foyer_parent_id, 'foyer_parent', nom_affiche(p.foyer_parent_id),
      'accueilli_le', p.accueilli_le, 'accueilli_par', nom_affiche(p.accueilli_par),
      'suppression', (select jsonb_build_object('statut', s.statut, 'demande_le', s.demande_le, 'motif', s.motif)
                        from demandes_suppression_compte s where s.profil_id = p.id),
      'personne_id', (select x.id from personnes x where x.profil_id = p.id))
      from profils p where p.id = p_profil) end;
$function$;
revoke all on function public.etat_compte_bo(uuid) from public, anon;
grant execute on function public.etat_compte_bo(uuid) to authenticated;

-- Décès signalés à confirmer (écran « Décès signalés » et carte d'« À traiter ») : nom de la fiche et de qui signale.
create or replace function public.deces_a_confirmer()
 returns table(id uuid, personne_id uuid, nom text, profil_id uuid, date_deces date, message text, le timestamptz, signale_par text)
 language sql stable security definer set search_path to 'public'
as $function$
  select s.id, s.personne_id, _nom_personne(s.personne_id), x.profil_id, s.date_deces, s.message, s.le, nom_affiche(s.signale_par)
    from deces_signales s join personnes x on x.id = s.personne_id
   where s.statut = 'a_confirmer'
     and (est_gouvernement() or est_secretariat() or est_direction_bureau() or dirige_le_pole('solidarite'))
   order by s.le;
$function$;
revoke all on function public.deces_a_confirmer() from public, anon;
grant execute on function public.deces_a_confirmer() to authenticated;

-- Droits d'exécution --------------------------------------------------------------------------------------------
revoke all on function public._destinataires_envoi(text, text) from public, anon, authenticated;
revoke all on function public._numero_normalise(text, text) from public, anon;
grant execute on function public._numero_normalise(text, text) to authenticated;
revoke all on function public.ecrire_aux_membres(text, text, text, text, text, boolean, text), public.mes_envois_groupes(int),
  public.marquer_accueilli(uuid) from public, anon;
grant execute on function public.ecrire_aux_membres(text, text, text, text, text, boolean, text), public.mes_envois_groupes(int),
  public.marquer_accueilli(uuid) to authenticated;

commit;

-- =====================================================================================================
-- §D12 ADMINISTRATEURS (décision D12 validée) — PRÉPARÉ, NON APPLIQUÉ. À lancer à part par l'intégrateur,
-- après avoir confirmé l'identifiant de l'administrateur technique (lecture du 27/12 : 6 comptes « admin »).
-- Garde : la présidence (fonction_bureau = 'president') et l'administrateur technique. Les autres repassent
-- « membre » : ils gardent leurs pôles (responsable, adjoint…) et, pour le trésorier, les finances par sa fonction.
-- Aperçu (lecture) :
--   select id, prenom, nom, role, fonction_bureau from profils where role in ('admin','gouvernement') order by fonction_bureau nulls last;
-- Application (remplacer <ID_ADMIN_TECHNIQUE> ; candidat au 27/12 : le compte admin sans pôle ni fonction, 49e716aa-…) :
--   begin;
--   select set_config('dk.systeme', '1', true);
--   update profils set role = 'membre'
--    where role in ('admin','gouvernement') and fonction_bureau is distinct from 'president' and id <> '<ID_ADMIN_TECHNIQUE>';
--   select count(*) from profils where role = 'admin' and _profil_actif(id);   -- doit valoir 2
--   commit;
-- Retour arrière : la liste des ids lue dans l'aperçu, update profils set role = 'admin' where id in (…).
--
-- CONTRÔLES APRÈS APPLICATION (lecture) :
--   select count(*) from cron.job where jobname = 'dk_passage_majorite';                              -- 1
--   select tgname from pg_trigger where tgrelid = 'public.profils'::regclass and tgname in ('profils_proteger_cas','profils_majorite_garde');  -- seulement profils_proteger_cas
--   select tgname from pg_trigger where tgrelid = 'public.messages'::regclass and tgname = 'messages_garde';   -- 1
--   select qual from pg_policies where policyname = 'r_journal';                                       -- … est_secretariat() …
--   select pg_get_functiondef('public.mes_a_traiter()'::regprocedure) ~ 'accueilli_le is null';         -- true
-- RETOUR ARRIÈRE (par section) : définitions d'avant = /root/v8L4/avant_L4.sql (pg_get_functiondef des fonctions remplacées).
-- =====================================================================================================
