-- ux_rapide.sql (30/12/2026, v2 après la vérification indépendante VERIF-UX-RAPIDE.md)
-- Décision du président : « Réunions non publiques : seulement les concernés », appliquée PARTOUT (vague 9, P30-1).
--
-- « Pour qui » d'une réunion : nouvelle colonne evenements.reservee_concernes (faux par défaut).
--   Réservée = type 'reunion' ET non publique ET reservee_concernes. Choix explicite dans le formulaire (« Réservée aux concernés
--   (pôle, invités, inscrits) ») ; « Tous les membres » reste possible pour une réunion.
--   Une assemblée générale ou une réunion d'information générale n'est JAMAIS réservée (déclencheur : la case retombe à faux).
--   Données : les réunions non publiques existantes deviennent réservées, sauf AG / information générale
--   (bac : « Réunion du gouvernement » réservée ; l'AG constitutive reste visible de tous les membres).
-- Concernés : gouvernement, membres du pôle (sauf jeunes de la relève, mineurs), inscrits, personnes sollicitées, organisateur ou auteur.
--   1. Lecture : politique r_evenements (visiteurs compris : _reunion_concerne exécutable par anon, renvoie faux sans session) et
--      actualites() (Aujourd'hui, « Vos prochaines dates », Nouvelles).
--   2. Inscription : refusée à un non-concerné, à la création ET à la réactivation d'une inscription annulée (UPDATE).
--   3. Notification de publication : aux seuls concernés.
--   4. Diffusion (taches_communication) et habillage (_diffusion_contenu_ok).
--   5. À la une : accueil_a_organiser, mettre_sur_accueil et _une_active (une réunion devenue réservée quitte la une).
--   taches_communication et _une_active : version d'origine → ux_rapide y exclut les réunions réservées ; version de communication.sql
--   (elle les exclut déjà par _diffusion_reservee, qui lit reservee_concernes) → ux_rapide n'y touche pas.
-- Organigramme : « Accorder au féminin » (organigramme_fiches.feminin) l'emporte aussi pour une personne avec compte (_org_feminin).
--
-- ORDRE avec communication.sql : communication PUIS ux_rapide (recommandé ; ux_rapide ne touche alors ni taches_communication ni
--   _une_active, et communication.sql reste rejouable après). Ordre inverse (ux_rapide puis communication) : accepté par
--   communication.sql f0ae3d34 (30/12, 19 h 43), qui remplace alors les versions « origine + ux_rapide » par les siennes ;
--   ux_rapide reste rejouable et son retour arrière garde les versions de communication. Testé dans ux_rapide_tests.sh (A à D).
-- Gardes md5 : s'arrête sans rien changer si un objet touché n'est ni la version de bac_inst_integ_30_12 (ni, pour
--   taches_communication et _une_active, celle de communication.sql du 30/12 : 96be5233… et cee7972e…).
-- Rejouable : déjà appliqué et inchangé depuis → NOTICE, rien ne change, pas d'erreur (communication.sql passé après : accepté).
--   Déjà appliqué mais modifié depuis par un autre lot → erreur.
-- Retour arrière : ux_rapide.retour_arriere.sql (gardé : refuse d'écraser un objet modifié après ce lot ; laisse en place les versions
--   de communication.sql, qui excluent les réunions réservées sans la colonne).
begin;
set local lock_timeout = '5s';

create function pg_temp.empreinte(p_nom text) returns text language plpgsql as $f$
begin
  if p_nom = 'policy:r_evenements' then
    return (select md5(qual) from pg_policies where schemaname = 'public' and tablename = 'evenements' and policyname = 'r_evenements');
  end if;
  return md5(pg_get_functiondef(p_nom::regprocedure));
end $f$;
create function pg_temp.definition(p_nom text) returns text language plpgsql as $f$
begin
  if p_nom = 'policy:r_evenements' then
    return (select qual from pg_policies where schemaname = 'public' and tablename = 'evenements' and policyname = 'r_evenements');
  end if;
  return pg_get_functiondef(p_nom::regprocedure);
end $f$;
-- Versions de communication.sql connues (elles excluent déjà les réunions réservées : ux_rapide n'y touche pas).
-- À METTRE À JOUR si communication.sql change encore ces deux fonctions.
create function pg_temp.version_comm(p_nom text, p_md5 text) returns boolean language sql immutable as $f$
  select (p_nom, p_md5) in (('public.taches_communication()', '96be5233167558169c01a10e409b55b6'),
                            ('public._une_active(accueil_une)', 'cee7972e771a1436b010de12093a12e5'));
$f$;
-- Remplacement ciblé dans une définition : chaque phrase doit apparaître le nombre de fois attendu.
create function pg_temp.remplacer(p_fn text, p_avant text, p_apres text, p_n int) returns void language plpgsql as $f$
declare d text; n int;
begin
  d := pg_get_functiondef(p_fn::regprocedure);
  n := (length(d) - length(replace(d, p_avant, ''))) / length(p_avant);
  if n <> p_n then raise exception 'ux_rapide : % : « % » trouvé % fois (attendu %)', p_fn, p_avant, n, p_n; end if;
  execute replace(d, p_avant, p_apres);
end $f$;

do $ux$
declare r record; m text; change text := '';
begin
  -- 0. Déjà appliqué ?
  if to_regclass('public._ux_rapide_sauvegarde') is not null then
    for r in select nom, apres_md5 from public._ux_rapide_sauvegarde loop
      m := pg_temp.empreinte(r.nom);
      if m is distinct from r.apres_md5 and not pg_temp.version_comm(r.nom, m) then change := change || ' ' || r.nom; end if;
    end loop;
    if change = '' then raise notice 'ux_rapide : déjà appliqué, rien ne change.'; return; end if;
    raise exception 'ux_rapide : déjà appliqué, mais modifié depuis par un autre lot :% (relire avant toute action)', change;
  end if;

  -- 1. Gardes
  for r in select * from (values
      ('policy:r_evenements', '7e7ad9706b08c3ec91547979e0b7ea6b', null),
      ('public._push_evenement()', 'a973848087275c769d9c57284358767f', null),
      ('public.taches_communication()', '4ad474e308c854b015d4bfe8b8195ccb', '96be5233167558169c01a10e409b55b6'),   -- d'origine, ou communication.sql
      ('public._une_active(accueil_une)', 'c672000db481c90e6660b6feb95b91f5', 'cee7972e771a1436b010de12093a12e5'),  -- d'origine, ou communication.sql
      ('public.mettre_sur_accueil(text,uuid,date,boolean)', 'e72b392d9267a92abf178ac42dc2429c', null),
      ('public._diffusion_contenu_ok(text,uuid)', 'cba43d79984b7460c219f61dd6163008', null),
      ('public.accueil_a_organiser()', 'a148f14dec0e4c30e95ce03ab57429ac', null),
      ('public.actualites(integer)', 'c926537205dfb36a8ca793273888315c', null),
      ('public._org_feminin(uuid,organigramme_fiches)', '02c1f69c20422c2399a3bf4b1994bd6f', null)) v(nom, a, b) loop
    m := pg_temp.empreinte(r.nom);
    if m is distinct from r.a and m is distinct from r.b then raise exception 'ux_rapide : % a changé (md5 %), rien n''est appliqué', r.nom, m; end if;
  end loop;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'evenements' and column_name = 'reservee_concernes') then
    raise exception 'ux_rapide : la colonne evenements.reservee_concernes existe déjà sans _ux_rapide_sauvegarde : relire avant d''appliquer';
  end if;

  -- 2. Sauvegarde des définitions d'origine (retour arrière)
  create table public._ux_rapide_sauvegarde (nom text primary key, avant text not null, apres_md5 text, sauve_le timestamptz not null default now());
  alter table public._ux_rapide_sauvegarde enable row level security;
  revoke all on public._ux_rapide_sauvegarde from public, anon, authenticated;
  insert into public._ux_rapide_sauvegarde (nom, avant)
    select n, pg_temp.definition(n) from unnest(array['policy:r_evenements', 'public._push_evenement()', 'public.taches_communication()',
      'public.mettre_sur_accueil(text,uuid,date,boolean)', 'public._diffusion_contenu_ok(text,uuid)', 'public.accueil_a_organiser()',
      'public.actualites(integer)', 'public._org_feminin(uuid,organigramme_fiches)', 'public._une_active(accueil_une)']) n
     where not pg_temp.version_comm(n, pg_temp.empreinte(n));   -- version de communication.sql : laissée telle quelle

  -- 3. « Pour qui » : la colonne, la règle, la normalisation (AG et réunions d'information jamais réservées)
  execute $q$alter table public.evenements add column reservee_concernes boolean not null default false$q$;
  execute $q$comment on column public.evenements.reservee_concernes is 'Réunion réservée aux concernés (gouvernement, pôle, inscrits, invités). Sans effet hors type reunion, publique, AG ou réunion d''information générale.'$q$;
  execute $q$grant select (reservee_concernes), insert (reservee_concernes), update (reservee_concernes) on public.evenements to authenticated$q$;
  execute $q$grant select (reservee_concernes) on public.evenements to anon$q$;

  execute $q$create function public._reunion_generale(p_titre text) returns boolean language sql immutable set search_path to 'public' as $$
    select coalesce(p_titre, '') ~* '(assembl[ée]e\s+g[ée]n[ée]rale|\mAG\M|r[ée]union\s+d.information|information\s+g[ée]n[ée]rale)';
  $$$q$;
  execute $q$create function public._evenement_reserve(p_type text, p_public boolean, p_reservee boolean) returns boolean
    language sql immutable set search_path to 'public' as $$
    select coalesce(p_type, '') = 'reunion' and not coalesce(p_public, false) and coalesce(p_reservee, false);
  $$$q$;
  execute $q$grant execute on function public._reunion_generale(text), public._evenement_reserve(text, boolean, boolean) to anon, authenticated, service_role$q$;

  execute $q$create function public._evenement_reserve_normal() returns trigger language plpgsql set search_path to 'public' as $$
  begin
    if new.reservee_concernes and (new.type is distinct from 'reunion' or coalesce(new.public, false) or _reunion_generale(new.titre)) then
      new.reservee_concernes := false;
    end if;
    return new;
  end $$$q$;
  execute $q$create trigger aa_evenement_reserve_normal before insert or update of reservee_concernes, type, public, titre on public.evenements
    for each row execute function public._evenement_reserve_normal()$q$;

  -- Données : les réunions non publiques existantes deviennent réservées, sauf AG et réunions d'information générale
  update public.evenements set reservee_concernes = true where type = 'reunion' and not coalesce(public, false) and not _reunion_generale(titre);

  -- 4. Qui est concerné
  execute $q$create function public._reunion_concerne_de(p uuid, p_ev uuid, p_pole text) returns boolean
    language sql stable security definer set search_path to 'public' as $$
    select p is not null and (
           exists (select 1 from profils x where x.id = p and x.role in ('gouvernement','admin') and x.statut is distinct from 'suspendue'
                     and x.sortie_le is null and x.decede_le is null and x.efface_le is null)
        or (p_pole is not null and exists (select 1 from pole_membres m where m.pole_id = p_pole and m.profil_id = p and m.fonction <> 'jeune_releve'))
        or exists (select 1 from inscriptions i where i.evenement_id = p_ev and i.profil_id = p and i.annulee_le is null)
        or exists (select 1 from sollicitations s where s.evenement_id = p_ev and s.profil_id = p)
        or exists (select 1 from evenements x where x.id = p_ev and (x.organisateur_id = p or x.cree_par = p)));
  $$$q$;
  execute $q$create function public._reunion_concerne(p_ev uuid, p_pole text) returns boolean
    language sql stable security definer set search_path to 'public' as $$
    select _reunion_concerne_de(auth.uid(), p_ev, p_pole);   -- visiteur : auth.uid() nul → faux
  $$$q$;
  execute $q$revoke all on function public._reunion_concerne_de(uuid, uuid, text) from public, anon, authenticated$q$;
  execute $q$grant execute on function public._reunion_concerne_de(uuid, uuid, text) to service_role$q$;
  execute $q$revoke all on function public._reunion_concerne(uuid, text) from public$q$;
  -- B1 : la règle de lecture appelle cette fonction ; un visiteur doit pouvoir l'exécuter (elle lui répond faux)
  execute $q$grant execute on function public._reunion_concerne(uuid, text) to anon, authenticated, service_role$q$;

  -- 5. Lecture
  execute $q$alter policy r_evenements on public.evenements using (
    ((statut <> 'brouillon'::text) and (public or (a_signe_charte() and (not _evenement_reserve(type, public, reservee_concernes) or _reunion_concerne(id, pole_id)))))
    or est_gouvernement() or peut_creer_pour_pole(pole_id))$q$;

  -- 6. Inscription (création, et réactivation d'une inscription annulée ou déplacée : S1)
  execute $q$create function public._inscription_reunion_reservee() returns trigger language plpgsql security definer set search_path to 'public' as $$
  declare e evenements;
  begin
    if tg_op = 'UPDATE' and new.annulee_le is not null then return new; end if;   -- annuler reste toujours possible
    if tg_op = 'UPDATE' and not ((old.annulee_le is not null and new.annulee_le is null)
                                 or new.profil_id is distinct from old.profil_id or new.evenement_id is distinct from old.evenement_id) then
      return new;
    end if;
    select * into e from evenements where id = new.evenement_id;
    if e.id is null or not _evenement_reserve(e.type, e.public, e.reservee_concernes) then return new; end if;
    if _reunion_concerne_de(new.profil_id, e.id, e.pole_id) or est_gouvernement() or peut_creer_pour_pole(e.pole_id) or _informe_evenement(e.id)
       or coalesce(nullif(current_setting('role', true), ''), 'none') in ('service_role', 'none') then
      return new;
    end if;
    raise exception 'Cette réunion est réservée aux personnes concernées : l’inscription n’est pas ouverte.' using errcode = 'P0001';
  end $$$q$;
  execute $q$create trigger aa_inscription_reunion_reservee before insert or update of annulee_le, profil_id, evenement_id on public.inscriptions
    for each row execute function public._inscription_reunion_reservee()$q$;

  -- 7. Notification de publication
  execute $q$create or replace function public._push_evenement()
   returns trigger
   language plpgsql
   security definer
   set search_path to 'public'
  as $function$
  begin
    if new.statut = 'publie' and new.debut > now() and (tg_op = 'INSERT' or old.statut is distinct from 'publie') then
      begin
        perform notifier(
          case when _evenement_reserve(new.type, new.public, new.reservee_concernes)
            then array(select p.id from profils p where p.charte_signee_le is not null and _reunion_concerne_de(p.id, new.id, new.pole_id))
            else array(select p.id from profils p where p.charte_signee_le is not null) end,
          'activite.publiee',
          'Nouveau à la maison',
          left(new.titre || ', le ' || to_char(new.debut at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI'), 200),
          '/activites/' || new.slug, 'evenement:' || new.id, 0::smallint);
      exception when others then raise log '_push_evenement : %', sqlerrm;
      end;
    end if;
    return new;
  end $function$$q$;

  -- 8. Listes : remplacements ciblés (la version de communication.sql a les mêmes 4 sources d'activités)
  perform pg_temp.remplacer('public.actualites(integer)',
    $a$(e.statut = 'publie' and (e.public or v_membre) and not _titre_essai(e.titre))$a$,
    $a$(e.statut = 'publie' and (e.public or (v_membre and (not _evenement_reserve(e.type, e.public, e.reservee_concernes) or _reunion_concerne(e.id, e.pole_id)))) and not _titre_essai(e.titre))$a$, 1);
  if exists (select 1 from public._ux_rapide_sauvegarde where nom = 'public.taches_communication()') then   -- version d'origine
    perform pg_temp.remplacer('public.taches_communication()',
      $a$e.statut = 'publie' and not _titre_essai(e.titre)$a$,
      $a$e.statut = 'publie' and not _titre_essai(e.titre) and not _evenement_reserve(e.type, e.public, e.reservee_concernes)$a$, 4);
  else raise notice 'ux_rapide : taches_communication de communication.sql : déjà sans les réunions réservées, laissée telle quelle';
  end if;
  if exists (select 1 from public._ux_rapide_sauvegarde where nom = 'public._une_active(accueil_une)') then   -- version d'origine
    perform pg_temp.remplacer('public._une_active(accueil_une)',
      $a$exists (select 1 from evenements e where e.id = u.objet_id and e.statut = 'publie')$a$,
      $a$exists (select 1 from evenements e where e.id = u.objet_id and e.statut = 'publie' and not _evenement_reserve(e.type, e.public, e.reservee_concernes))$a$, 1);
  else raise notice 'ux_rapide : _une_active de communication.sql : déjà sans les réunions réservées, laissée telle quelle';
  end if;
  perform pg_temp.remplacer('public.accueil_a_organiser()',
    $a$where e.statut = 'publie' and coalesce(e.fin, e.debut) > now() and not _titre_essai(e.titre)$a$,
    $a$where e.statut = 'publie' and coalesce(e.fin, e.debut) > now() and not _titre_essai(e.titre) and not _evenement_reserve(e.type, e.public, e.reservee_concernes)$a$, 1);
  perform pg_temp.remplacer('public.mettre_sur_accueil(text,uuid,date,boolean)',
    $a$    select titre, pole_id, statut = 'publie' into v_titre, v_pole, v_ok from evenements where id = p_id;
    v_raison := 'Publiez d’abord cette activité.';$a$,
    $a$    select titre, pole_id, statut = 'publie' and not _evenement_reserve(type, public, reservee_concernes) into v_titre, v_pole, v_ok from evenements where id = p_id;
    v_raison := case when exists (select 1 from evenements where id = p_id and _evenement_reserve(type, public, reservee_concernes))
                     then 'Une réunion réservée aux personnes concernées ne va pas à la une.' else 'Publiez d’abord cette activité.' end;$a$, 1);
  perform pg_temp.remplacer('public._diffusion_contenu_ok(text,uuid)',
    $a$    raise exception 'Cette activité n’est pas publiée.'; end if;
end$a$,
    $a$    raise exception 'Cette activité n’est pas publiée.'; end if;
  if p_objet = 'evenement' and exists (select 1 from evenements e where e.id = p_id and _evenement_reserve(e.type, e.public, e.reservee_concernes)) then
    raise exception 'Une réunion réservée aux personnes concernées ne s’annonce pas à tous les membres.'; end if;
end$a$, 1);

  -- 9. Organigramme : la case « Accorder au féminin » l'emporte, aussi pour une personne avec compte et pour les libellés
  --    calculés sans fiche (« Trésorière, membre de droit », « Suppléante »)
  execute $q$create or replace function public._org_feminin(p_profil uuid, p_fiche organigramme_fiches)
   returns boolean
   language sql
   stable security definer
   set search_path to 'public'
  as $function$
    select coalesce(p_fiche.feminin, false)
        or coalesce((select f.feminin from organigramme_fiches f where p_profil is not null and f.profil_id = p_profil limit 1), false)
        or coalesce((select x.sexe = 'F' from personnes x where x.profil_id = p_profil and not x.efface limit 1), false);
  $function$$q$;

  -- 10. Empreintes « après » (rejeu sans effet, retour arrière gardé)
  update public._ux_rapide_sauvegarde set apres_md5 = pg_temp.empreinte(nom);
end $ux$;

notify pgrst, 'reload schema';
commit;
