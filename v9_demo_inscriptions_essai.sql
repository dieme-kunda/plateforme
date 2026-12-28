-- v9_demo_inscriptions_essai.sql — Inscriptions d'ESSAI aux activités « Démo » (demande du président, 28/12, 1 h 48)
-- Fichier hors dépôt. À appliquer APRÈS v9_demo_membres.sql (et après v9_L14, v9_L5, l'annuaire et v9_integ2_correctifs :
-- il ne touche à aucune de leurs fonctions). Une seule transaction, rejouable. S'arrête sans rien écrire si une fonction
-- qu'il remplace n'est pas dans la version attendue (empreinte md5 de son corps, ou repère « v9_demo_inscriptions_essai »).
--
-- Ce que fait ce fichier :
--  1. Colonne inscriptions.essai (vrai/faux), POSÉE PAR LA BASE (déclencheur), jamais par le client.
--  2. _demo_essai_permis() : membre connecté, charte signée, compte actif (_profil_actif), réglage demo_visible_membres = 'oui'.
--     Jamais pour un visiteur anonyme.
--  3. Le déclencheur inscriptions_pas_demo (« Démo : inscription fermée. ») est remplacé par inscriptions_essai :
--     sur une activité « Essai · », l'inscription n'est acceptée que si _demo_essai_permis() et pour soi-même
--     (profil_id = auth.uid()) ; elle est alors marquée essai, prix 0, ni paiement ni pointage. Sur toute autre activité,
--     essai = faux. Un essai ne se paie pas et ne se pointe pas (inscriptions, presences, paiements, signalements).
--  4. Le journal n'écrit pas les inscriptions d'essai (le résumé du journal ne les compte donc pas) ; la purge y laisse
--     une seule ligne.
--  5. Politique RESTRICTIVE : une inscription d'essai n'est lisible que de son auteur (organisateurs, gouvernement et
--     trésorerie ne la voient pas dans leurs listes ni leurs comptes du back-office).
--  6. Fonctions corrigées (corps d'origine + « and not essai ») : inscrire_activite (branche essai), inscrire_activite_complet
--     (pas de case « non remboursé » pour un essai), places_restantes, compteur_evenement, _effectifs_sortie,
--     feuille_emargement, liste_accueil, participants, personnes_inscrites, stats_gouvernement, rapport_ag,
--     contacts_maison, _notif_activite_annulee, _destinataires_envoi.
--     Aucune notification n'est envoyée à l'organisateur pour une inscription (aucune ne l'était déjà) ; un retard ou une
--     absence ne peut pas être signalé sur un essai.
--  7. purger_inscriptions_essai() : présidence (est_direction_bureau) et secrétariat, et la clé de service (route /api/menage).
--     Appelée AUTOMATIQUEMENT quand le réglage demo_visible_membres passe à 'non' (déclencheur sur reglages, quel que soit
--     le chemin : regler_demo_membres ou écriture directe).
--  Ajouts de la vérification indépendante (28/12, repère « (vérif.) ») :
--  8. Inscriptions déjà posées sur une démo avant ce fichier (ex. le président au cours de joola, 2 personnes, 17/12) :
--     marquées essai, prix et pointage à zéro, valeurs d'avant gardées au journal ; rien n'est supprimé (§ 7 bis).
--  9. dossier_personne, fiche_scan et _journal_ligne_visible n'exposent plus les essais au back-office ni à l'accueil ;
--     rapport_ag est retouché (et non recopié) pour rester compatible avec fin1_droits_double_accord.sql (§ 6 bis).
-- 10. La purge part pour toute valeur du réglage autre que « oui » ; une inscription ne passe pas d'une démo à une vraie
--     activité ; une démo renommée en vraie activité perd ses essais ; une vraie activité inscrite ne devient pas démo.
-- Rien ne change pour l'inscription normale, le forum (billets par enfant), la désinscription, le QR, annuler_inscription.
-- Le visiteur ne voit toujours aucune démo (politiques pas_de_demo_visiteur de v9_demo_membres, inchangées).

begin;

-- ============================================================================ 0. GARDE
do $garde$
declare f text; attendu text; m text; corps text;
begin
  if to_regprocedure('public._demo_membres()') is null or to_regprocedure('public.evenements_demo()') is null then
    raise exception 'v9_demo_membres.sql n’est pas appliqué : rien n’est fait.';
  end if;
  for f, attendu in values
      ('inscrire_activite',         '5177bf9462c5bc9ed93880f92c975d57'),
      ('inscrire_activite_complet', 'd2967602c43dbbf0d8f320262eafbcfa'),
      ('places_restantes',          '0d9a8573516c482105c715531bd7ff24'),
      ('compteur_evenement',        '272559484ef14f09f05d2807c904dc63'),
      ('_effectifs_sortie',         '6e0638a8d8dac11cdcc594ddc58b7b2c'),
      ('feuille_emargement',        '28a113d293e0118552f2f22703e0c097'),
      ('liste_accueil',             '5f5234499679ef7c3f32f75988d59334'),
      ('participants',              '7ca52ebf9f7db2e20ccdea49a1f84400'),
      ('personnes_inscrites',       'f7cdebcf0dc9e1b012c4609701ae9f56'),
      ('stats_gouvernement',        '1621169d4bb2993e16516e5422dd23d7'),
      ('rapport_ag',                'da006ffa6da68f34ae053cb07d061e14'),
      ('contacts_maison',           'b640c07954669eb00093b67406a369f8'),
      ('_notif_activite_annulee',   'be7bf77b311ef0644c47f7013c8a66f8'),
      ('_destinataires_envoi',      '2e07cf3ed394082d15c262a10f16dd0c'),
      -- (vérif.) trois fonctions de plus, corrigées par retouche ciblée (§ 6 bis)
      ('dossier_personne',          'aab3efb0d8788765d06ea7fde683647b'),
      ('fiche_scan',                '2db24de99a11d7b9979b0a194773dd0d'),
      ('_journal_ligne_visible',    '4efe5a7d497c3402e44f747a6d08be80')
  loop
    if (select count(*) from pg_proc where proname = f and pronamespace = 'public'::regnamespace) <> 1 then
      raise exception 'La fonction % n’existe pas ou existe en plusieurs versions : rien n’est appliqué.', f;
    end if;
    select md5(prosrc), prosrc into m, corps from pg_proc where proname = f and pronamespace = 'public'::regnamespace;
    -- (vérif.) rapport_ag est aussi remplacée par fin1_droits_double_accord.sql (repère « (fin1) ») : on accepte cette
    -- version, la retouche du § 6 bis n'ajoute que « and not i.essai » et garde le reste (droits fin1 compris).
    if m is distinct from attendu and corps not like '%v9_demo_inscriptions_essai%'
       and not (f = 'rapport_ag' and corps like '%(fin1)%') then
      raise exception '% n’est pas dans la version attendue (md5 %) : rien n’est appliqué.', f, m;
    end if;
  end loop;
end $garde$;

-- ============================================================================ 1. Colonne essai
alter table public.inscriptions add column if not exists essai boolean not null default false;
comment on column public.inscriptions.essai is
  'Inscription d’essai à une activité « Démo » (période d’essai) : posée par la base, jamais comptée, effacée à la fin de l’essai.';

-- ============================================================================ 2. Qui peut essayer
create or replace function public._demo_essai_permis() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and _demo_membres() and _profil_actif(auth.uid());
$$;
revoke all on function public._demo_essai_permis() from public, anon;
grant execute on function public._demo_essai_permis() to authenticated;

-- ============================================================================ 3. Déclencheur : essai posé par la base
create or replace function public._inscription_essai() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from evenements e where e.id = new.evenement_id and _titre_essai(e.titre)) then
      if not _demo_essai_permis() or new.profil_id is null or new.profil_id is distinct from auth.uid() then
        raise exception 'Démo : inscription fermée.' using hint = 'dk_demo';
      end if;
      new.essai := true; new.prix_applique := 0; new.paye_le := null; new.paye_note := null;
      new.pointe_le := null; new.pointe_par := null;
    else
      new.essai := false;
    end if;
    return new;
  end if;
  -- UPDATE : la marque ne change jamais ; un essai ne se paie pas, ne se pointe pas, ne se réactive que si l'essai est ouvert
  new.essai := old.essai;
  -- (vérif.) une inscription ne passe pas d'une démo à une vraie activité, ni l'inverse (un organisateur peut écrire
  -- evenement_id) : sinon un essai gratuit et invisible se retrouverait sur une vraie activité, ou une vraie sur une démo
  if new.evenement_id is distinct from old.evenement_id
     and old.essai is distinct from exists (select 1 from evenements e where e.id = new.evenement_id and _titre_essai(e.titre)) then
    raise exception 'Démo : une inscription ne passe pas d’une démo à une vraie activité.' using hint = 'dk_demo';
  end if;
  if new.essai then
    if new.pointe_le is not null and old.pointe_le is null then
      raise exception 'Démo : billet d’essai, il n’y a pas d’entrée à pointer.' using hint = 'dk_demo';
    end if;
    if new.paye_le is not null and old.paye_le is null then
      raise exception 'Démo : un essai ne se paie pas.' using hint = 'dk_demo';
    end if;
    if old.annulee_le is not null and new.annulee_le is null and not _demo_essai_permis() then
      raise exception 'Démo : inscription fermée.' using hint = 'dk_demo';
    end if;
    new.prix_applique := 0;
  end if;
  return new;
end $$;
revoke all on function public._inscription_essai() from public, anon, authenticated;
drop trigger if exists inscriptions_pas_demo on public.inscriptions;
drop function if exists public._refuser_inscription_demo();
drop trigger if exists inscriptions_essai on public.inscriptions;
create trigger inscriptions_essai before insert or update on public.inscriptions
  for each row execute function public._inscription_essai();

-- Un essai ne se pointe pas (présences), ne se paie pas (paiements), ne prévient pas l'organisateur (signalements)
create or replace function public._pas_sur_un_essai() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.inscription_id is not null and exists (select 1 from inscriptions i where i.id = new.inscription_id and i.essai) then
    raise exception '%', case tg_table_name
      when 'presences' then 'Démo : billet d’essai, il n’y a pas de présence à noter.'
      when 'paiements' then 'Démo : un essai ne se paie pas.'
      else 'Démo : c’est un essai, rien à signaler à l’organisateur.' end using hint = 'dk_demo';
  end if;
  return new;
end $$;
revoke all on function public._pas_sur_un_essai() from public, anon, authenticated;
drop trigger if exists presences_pas_essai on public.presences;
create trigger presences_pas_essai before insert or update on public.presences
  for each row execute function public._pas_sur_un_essai();
drop trigger if exists paiements_pas_essai on public.paiements;
create trigger paiements_pas_essai before insert or update of inscription_id on public.paiements
  for each row execute function public._pas_sur_un_essai();
drop trigger if exists signalements_pas_essai on public.signalements;
create trigger signalements_pas_essai before insert on public.signalements
  for each row execute function public._pas_sur_un_essai();

-- (vérif.) Une démo renommée en vraie activité (« Essai · Cours » → « Cours ») : ses essais sont retirés, sinon les
-- membres garderaient un billet gratuit, invisible des organisateurs et refusé à l'entrée, sur la vraie activité.
-- Une vraie activité qui a déjà des inscriptions ne devient pas une démo (elles passeraient hors des chiffres).
create or replace function public._evenement_demo_titre() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if _titre_essai(old.titre) and not _titre_essai(new.titre) then
    delete from inscriptions where evenement_id = new.id and essai;
    get diagnostics n = row_count;
    if n > 0 then
      insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
      values (auth.uid(), case when auth.uid() is null then 'Système' else nom_affiche(auth.uid()) end,
              'inscriptions d’essai retirées (la démo devient une vraie activité)', 'evenements', new.id::text,
              jsonb_build_object('nombre', n));
    end if;
  elsif not _titre_essai(old.titre) and _titre_essai(new.titre)
        and exists (select 1 from inscriptions where evenement_id = new.id and not essai) then
    raise exception 'Cette activité a déjà de vraies inscriptions : elle ne peut pas devenir une démo (titre « Essai »).'
      using hint = 'dk_demo';
  end if;
  return null;
end $$;
revoke all on function public._evenement_demo_titre() from public, anon, authenticated;
drop trigger if exists evenements_demo_titre on public.evenements;
create trigger evenements_demo_titre after update of titre on public.evenements
  for each row when (old.titre is distinct from new.titre) execute function public._evenement_demo_titre();

-- ============================================================================ 4. Journal : pas de ligne pour un essai
drop trigger if exists journal_inscriptions on public.inscriptions;
drop trigger if exists journal_inscriptions_suppr on public.inscriptions;
create trigger journal_inscriptions after insert or update on public.inscriptions
  for each row when (not new.essai) execute function public.journaliser();
create trigger journal_inscriptions_suppr after delete on public.inscriptions
  for each row when (not old.essai) execute function public.journaliser();

-- ============================================================================ 5. Une inscription d'essai n'est lisible que de son auteur
drop policy if exists essai_a_soi on public.inscriptions;
create policy essai_a_soi on public.inscriptions as restrictive for all to public
  using (not essai or profil_id = auth.uid())
  with check (not essai or profil_id = auth.uid());

-- ============================================================================ 6. Fonctions corrigées (corps d'origine, essai exclu)
CREATE OR REPLACE FUNCTION public.inscrire_activite(p_evenement uuid, p_nb integer DEFAULT 1, p_urgence_nom text DEFAULT NULL::text, p_urgence_tel text DEFAULT NULL::text, p_remarque text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare ev evenements; pr profils; r inscriptions; total int; px numeric;
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour vous inscrire.'; end if;
  select * into ev from evenements where id = p_evenement;
  -- essai (v9_demo_inscriptions_essai) : activité de démonstration (« Essai · ») pendant la période d'essai.
  -- Membre connecté, charte signée, compte actif, réglage demo_visible_membres = 'oui'. Rien à payer, aucune place
  -- réelle prise ; la base marque la ligne essai = vrai (déclencheur inscriptions_essai), effacée à la fin de l'essai.
  if ev.id is not null and _titre_essai(ev.titre) then
    if not _demo_essai_permis() then raise exception 'Démo : inscription fermée.' using hint = 'dk_demo'; end if;
    if ev.statut not in ('publie', 'brouillon') then raise exception 'Activité introuvable.'; end if;
    select * into pr from profils where id = auth.uid();
    select * into r from inscriptions where evenement_id = ev.id and profil_id = auth.uid();
    if r.id is not null and r.annulee_le is null then
      return jsonb_build_object('code', r.code, 'deja', true, 'prix', 0, 'lien_paiement', null, 'essai', true);
    end if;
    if r.id is not null then
      update inscriptions set annulee_le = null, nb_personnes = greatest(coalesce(p_nb,1),1), prix_applique = 0,
             contact_urgence_nom = nullif(btrim(p_urgence_nom),''), contact_urgence_tel = nullif(btrim(p_urgence_tel),''),
             remarque = nullif(btrim(p_remarque),'') where id = r.id returning * into r;
    else
      insert into inscriptions(evenement_id, profil_id, nom, telephone, email, nb_personnes, prix_applique,
                               contact_urgence_nom, contact_urgence_tel, remarque)
      values (ev.id, auth.uid(), trim(coalesce(pr.prenom,'') || ' ' || coalesce(pr.nom,'')), pr.telephone, pr.email,
              greatest(coalesce(p_nb,1),1), 0, nullif(btrim(p_urgence_nom),''), nullif(btrim(p_urgence_tel),''), nullif(btrim(p_remarque),''))
      returning * into r;
    end if;
    return jsonb_build_object('code', r.code, 'deja', false, 'prix', 0, 'lien_paiement', null, 'essai', true);
  end if;
  if ev.id is null or ev.statut <> 'publie' then raise exception 'Activité introuvable.'; end if;
  if not ev.inscriptions_ouvertes then raise exception 'Les inscriptions sont closes.'; end if;
  if (not ev.public or ev.reserve_porteurs) and not porte_la_carte() then
    raise exception 'Activité réservée aux porteurs de la carte : activez la vôtre pour vous inscrire.';
  end if;
  select * into pr from profils where id = auth.uid();
  select * into r from inscriptions where evenement_id = ev.id and profil_id = auth.uid();
  if r.id is not null and r.annulee_le is null then
    return jsonb_build_object('code', r.code, 'deja', true, 'prix', r.prix_applique, 'lien_paiement', ev.lien_paiement);
  end if;
  select coalesce(sum(nb_personnes),0) into total from inscriptions where evenement_id = ev.id and annulee_le is null;
  if ev.capacite is not null and total + greatest(coalesce(p_nb,1),1) > ev.capacite then
    raise exception 'Complet : plus de places disponibles.';
  end if;
  px := case when ev.prix_carte is null then 0
             when paie_prix_cotisant(auth.uid()) then coalesce(ev.prix_cotisant, ev.prix_carte) else ev.prix_carte end;
  if r.id is not null then
    update inscriptions set annulee_le = null, nb_personnes = greatest(coalesce(p_nb,1),1), prix_applique = px,
           contact_urgence_nom = nullif(btrim(p_urgence_nom),''), contact_urgence_tel = nullif(btrim(p_urgence_tel),''),
           remarque = nullif(btrim(p_remarque),'') where id = r.id returning * into r;
  else
    insert into inscriptions(evenement_id, profil_id, nom, telephone, email, nb_personnes, prix_applique,
                             contact_urgence_nom, contact_urgence_tel, remarque)
    values (ev.id, auth.uid(), trim(coalesce(pr.prenom,'') || ' ' || coalesce(pr.nom,'')), pr.telephone, pr.email,
            greatest(coalesce(p_nb,1),1), px, nullif(btrim(p_urgence_nom),''), nullif(btrim(p_urgence_tel),''), nullif(btrim(p_remarque),''))
    returning * into r;
  end if;
  return jsonb_build_object('code', r.code, 'deja', false, 'prix', px, 'lien_paiement', ev.lien_paiement);
end $function$;

CREATE OR REPLACE FUNCTION public.inscrire_activite_complet(p_evenement uuid, p_personnes jsonb, p_contact_ok boolean, p_urgence_nom text DEFAULT NULL::text, p_urgence_tel text DEFAULT NULL::text, p_participe boolean DEFAULT true, p_accord_non_rembourse boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb; ins inscriptions; ev evenements; n int := coalesce(jsonb_array_length(case when jsonb_typeof(p_personnes) = 'array' then p_personnes end), 0);
begin
  select * into ev from evenements where id = p_evenement;
  if ev.id is null then raise exception 'Activité introuvable.'; end if;
  -- essai (v9_demo_inscriptions_essai) : un essai ne coûte rien, la case « non remboursé » n'a pas lieu d'être
  perform _controle_inscription(ev, p_participe, n, coalesce(p_accord_non_rembourse, false) or _titre_essai(ev.titre));
  perform _controle_inscription_ages(ev, p_participe, p_personnes,
    coalesce(nullif(btrim(p_urgence_nom), ''), nom_affiche(auth.uid())),
    coalesce(nullif(btrim(p_urgence_tel), ''), (select telephone from profils where id = auth.uid())));
  r := inscrire_activite(p_evenement, greatest(1, (case when coalesce(p_participe, true) then 1 else 0 end) + n), p_urgence_nom, p_urgence_tel, null);
  select * into ins from inscriptions where evenement_id = p_evenement and profil_id = auth.uid() and annulee_le is null;
  if ins.id is not null then
    update inscriptions set contact_ok = coalesce(p_contact_ok, false), lien_maison = coalesce(lien_maison, 'dieme'),
           inscrit_participe = coalesce(p_participe, true),
           nb_personnes = greatest(1, (case when coalesce(p_participe, true) then 1 else 0 end) + n),
           non_remboursable_accepte_le = case when coalesce(p_accord_non_rembourse, false) then now() else non_remboursable_accepte_le end
     where id = ins.id;
    perform _ecrire_personnes(ins.id, p_personnes);
  end if;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.places_restantes(p_evenement uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when e.capacite is null then null
              else greatest(e.capacite - coalesce((select sum(nb_personnes) from inscriptions i
                     where i.evenement_id = e.id and i.annulee_le is null
                       and not i.essai), 0), 0)::int end   -- essai (v9_demo_inscriptions_essai) : jamais compté
    from evenements e where e.id = p_evenement
$function$;

CREATE OR REPLACE FUNCTION public.compteur_evenement(p_ev uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare e evenements; j date; pr int := 0; sb int := 0;
begin
  if not (peut_accueillir(p_ev) or peut_gerer_evenement(p_ev) or est_secretariat() or est_direction_bureau()) then
    raise exception 'Réservé à l''équipe d''accueil et aux organisateurs.';
  end if;
  select * into e from evenements where id = p_ev;
  if e.id is null then raise exception 'Activité introuvable.'; end if;
  j := _jour_compteur(p_ev);   -- essai (v9_demo_inscriptions_essai) : les inscriptions d'essai ne comptent pas
  if j is not null then pr := _presents_jour(p_ev, j); sb := _sans_billet_jour(p_ev, j); end if;
  return jsonb_build_object(
    'jour', j,
    'aujourdhui', _seance_du_jour(p_ev) is not null,
    'inscrits', (select coalesce(sum(nb_personnes), 0)::int from inscriptions where evenement_id = p_ev and annulee_le is null and not essai),
    'billets', (select count(*)::int from inscriptions where evenement_id = p_ev and annulee_le is null and not essai),
    'presents', pr,
    'sans_billet', sb,
    'dans_la_salle', pr + sb,
    'capacite', e.capacite);
end $function$;

CREATE OR REPLACE FUNCTION public._effectifs_sortie(p_ev uuid, OUT total integer, OUT moins6 integer, OUT mineurs6 integer)
 RETURNS record
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- essai (v9_demo_inscriptions_essai) : les inscriptions d'essai ne comptent pas
  select coalesce((select sum(i.nb_personnes) from inscriptions i where i.evenement_id = p_ev and i.annulee_le is null and not i.essai), 0)::int,
         (select count(*) from inscription_personnes ip join inscriptions i on i.id = ip.inscription_id
           where i.evenement_id = p_ev and i.annulee_le is null and not i.essai and ip.age < 6)::int,
         ((select count(*) from inscription_personnes ip join inscriptions i on i.id = ip.inscription_id
            where i.evenement_id = p_ev and i.annulee_le is null and not i.essai and ip.age between 6 and 17)
          + (select count(*) from inscriptions i where i.evenement_id = p_ev and i.annulee_le is null and not i.essai
               and i.profil_id is not null and est_mineur(i.profil_id)))::int;
$function$;

CREATE OR REPLACE FUNCTION public.feuille_emargement(p_evenement uuid, p_seance timestamp with time zone)
 RETURNS TABLE(inscription_id uuid, personne_id uuid, nom text, age integer, responsable text, telephone text, enfant boolean, present boolean, signalement text, message text, paye boolean, prix numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not peut_gerer_evenement(p_evenement) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  return query
    with ins as (select * from inscriptions i where i.evenement_id = p_evenement and i.annulee_le is null
                   and not i.essai),   -- essai (v9_demo_inscriptions_essai) : jamais sur la feuille réelle
    sig as (select distinct on (s.inscription_id) s.inscription_id, s.type, s.message from signalements s
             where s.inscription_id in (select id from ins) and (s.seance is null or s.seance = p_seance) order by s.inscription_id, s.le desc)
    select i.id, null::uuid, i.nom, null::int, null::text, i.telephone, false,
           (select pr.present from presences pr where pr.inscription_id = i.id and pr.personne_id is null and pr.seance = p_seance),
           sig.type, sig.message, i.paye_le is not null, i.prix_applique
      from ins i left join sig on sig.inscription_id = i.id where i.inscrit_participe
    union all
    select i.id, p.id, btrim(p.prenom || ' ' || coalesce(p.nom, '')), p.age,
           case when i.inscrit_participe then null else i.nom end, coalesce(p.telephone, i.telephone), coalesce(p.age < 18, not i.inscrit_participe),
           (select pr.present from presences pr where pr.inscription_id = i.id and pr.personne_id = p.id and pr.seance = p_seance),
           sig.type, sig.message, i.paye_le is not null, i.prix_applique
      from ins i join inscription_personnes p on p.inscription_id = i.id left join sig on sig.inscription_id = i.id
    order by 3;
end $function$;

CREATE OR REPLACE FUNCTION public.liste_accueil(p_evenement uuid)
 RETURNS TABLE(id uuid, code text, nom text, nb_personnes integer, profil_id uuid, pointe_le timestamp with time zone, prix numeric, paye boolean, avec text, arrives integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not peut_accueillir(p_evenement) then
    raise exception 'Réservé à l''équipe d''accueil : la liste s''ouvre la veille de l''activité et se ferme le lendemain.';
  end if;
  return query select i.id, i.code, i.nom, i.nb_personnes, i.profil_id, i.pointe_le, i.prix_applique, i.paye_le is not null,
      (select string_agg(a.prenom, ', ' order by a.created_at) from inscription_personnes a where a.inscription_id = i.id),
      (select count(distinct coalesce(x.personne_id::text, 'p'))::int from presences x
        where x.inscription_id = i.id and x.present and (x.seance at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date)
    from inscriptions i where i.evenement_id = p_evenement and i.annulee_le is null
     and not i.essai   -- essai (v9_demo_inscriptions_essai)
   order by i.nom;
end $function$;

CREATE OR REPLACE FUNCTION public.participants(p_evenement uuid)
 RETURNS TABLE(id uuid, nom text, telephone text, email text, nb_personnes integer, prix numeric, paye_le timestamp with time zone, pointe_le timestamp with time zone, contact_urgence_nom text, contact_urgence_tel text, remarque text, membre boolean, carte_active boolean, inscrit_le timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not peut_gerer_evenement(p_evenement) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  return query
    select i.id, i.nom, i.telephone, i.email, i.nb_personnes, i.prix_applique, i.paye_le, i.pointe_le,
           i.contact_urgence_nom, i.contact_urgence_tel, i.remarque, i.profil_id is not null,
           case when i.profil_id is null then false else carte_valide(i.profil_id) end, i.created_at
      from inscriptions i where i.evenement_id = p_evenement and i.annulee_le is null
       and not i.essai   -- essai (v9_demo_inscriptions_essai)
     order by i.created_at;
end $function$;

CREATE OR REPLACE FUNCTION public.personnes_inscrites(p_evenement uuid)
 RETURNS TABLE(inscription_id uuid, prenom text, nom text, telephone text, lien_maison text, accompagnant boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not peut_gerer_evenement(p_evenement) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  return query
    select p.inscription_id, p.prenom, p.nom, p.telephone, p.lien_maison, true
      from inscription_personnes p join inscriptions i on i.id = p.inscription_id
     where i.evenement_id = p_evenement and i.annulee_le is null
       and not i.essai   -- essai (v9_demo_inscriptions_essai)
     order by p.created_at;
end $function$;

CREATE OR REPLACE FUNCTION public.stats_gouvernement()
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare debut_mois timestamptz := date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris';
begin
  if not est_gouvernement() then raise exception 'Réservé au gouvernement'; end if;
  return json_build_object(
    'inscrits', (select count(*) from profils where charte_signee_le is not null),
    'sans_carte', (select count(*) from profils where charte_signee_le is not null and statut = 'sans_carte'),
    'cartes_valides', (select count(*) from profils p where carte_valide(p.id) and p.foyer_parent_id is null),
    'cotisants', (select count(*) from profils where formule = 'cotisant' and cotisation_a_jour_jusquau >= current_date),
    'seniors', (select count(*) from profils where formule = 'senior' and cotisation_a_jour_jusquau >= current_date),
    'demandes_ouvertes', (select count(*) from demandes where statut in ('nouvelle','prise_en_charge','en_cours')),
    'demandes_nouvelles', (select count(*) from demandes where statut = 'nouvelle'),
    'messages_7j', (select count(*) from messages where created_at > now() - interval '7 days'),
    'inscrits_evenements', (select coalesce(sum(i.nb_personnes),0) from inscriptions i join evenements e on e.id = i.evenement_id where e.debut > now() - interval '1 day' and not i.essai),   -- essai (v9_demo_inscriptions_essai)
    'encaisse_mois', (select coalesce(sum(case when sens = 'remboursement' then -montant else montant end),0) from paiements where created_at >= debut_mois),
    'especes_a_deposer', (select coalesce(sum(case when sens = 'remboursement' then -montant else montant end),0) from paiements where moyen = 'especes' and depose_en_banque_le is null)
                       - (select coalesce(sum(montant),0) from depenses where moyen = 'especes' and depot_id is null and valide_le is not null and annule_le is null)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.contacts_maison()
 RETURNS TABLE(prenom text, nom text, telephone text, email text, lien_maison text, membre boolean, activite text, le timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (est_gouvernement() or dirige_le_pole('communication')) then raise exception 'Réservé au gouvernement et au pôle Communication.'; end if;
  return query   -- essai (v9_demo_inscriptions_essai) : jamais les inscriptions d'essai
    select split_part(i.nom, ' ', 1), nullif(substr(i.nom, length(split_part(i.nom, ' ', 1)) + 2), ''), i.telephone, i.email,
           i.lien_maison, i.profil_id is not null, e.titre, i.created_at
      from inscriptions i join evenements e on e.id = i.evenement_id
     where i.contact_ok and i.annulee_le is null and not i.essai
    union all
    select p.prenom, p.nom, p.telephone, null, p.lien_maison, false, e.titre, p.created_at
      from inscription_personnes p join inscriptions i on i.id = p.inscription_id join evenements e on e.id = i.evenement_id
     where i.contact_ok and i.annulee_le is null and not i.essai
    order by 8 desc;
end $function$;

CREATE OR REPLACE FUNCTION public._notif_activite_annulee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  begin
    perform notifier(array(select distinct i.profil_id from inscriptions i
                            where i.evenement_id = new.id and i.annulee_le is null and i.profil_id is not null
                              and not i.essai),   -- essai (v9_demo_inscriptions_essai) : pas d'alerte pour un essai
      'activite.annulee', 'Activité annulée',
      new.titre || ', prévue le ' || to_char(new.debut at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI'),
      '/espace#agenda', 'evenement:' || new.id || ':annule', 2::smallint);
  exception when others then raise log '_notif_activite_annulee : %', sqlerrm;
  end;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public._destinataires_envoi(p_cible text, p_valeur text)
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                and exists (select 1 from inscriptions i where i.profil_id = p.id and i.evenement_id = p_valeur::uuid and i.annulee_le is null
                              and not i.essai)   -- essai (v9_demo_inscriptions_essai)
           when 'nouveaux' then p.charte_signee_le > now() - interval '7 days'
           when 'bureau' then p.fonction_bureau is not null or p.role in ('gouvernement','admin')
           else false end;
$function$;

-- ============================================================================ 6 bis. (vérif.) Retouches ciblées
-- Au lieu de recopier le corps, on insère « and not i.essai /* v9_demo_inscriptions_essai */ » aux endroits voulus, dans
-- la version présente en base. Chaque endroit doit être trouvé exactement une fois, sinon rien n'est appliqué.
--  - rapport_ag : participants et présents sans les essais. Retouche (et non copie) car fin1_droits_double_accord.sql
--    remplace aussi rapport_ag : ce fichier s'applique avant ou après fin1 sans écraser ses droits.
--  - dossier_personne (fiche d'une personne au back-office) et fiche_scan (carte scannée à l'accueil) : n'y montrent
--    plus les inscriptions d'essai.
--  - _journal_ligne_visible : les lignes du journal d'une inscription d'essai (les anciennes, § 7 bis) ne sont plus
--    montrées, ni comptées par journal_resume (qui filtre par cette fonction).
do $retouches$
declare
  r record; d text; k int;
  frag constant text := ' and not i.essai /* v9_demo_inscriptions_essai */';
begin
  for r in select * from (values
      ('public.rapport_ag(date,date)', 'where i.annulee_le is null and e.statut = ''publie''', 'where i.annulee_le is null' || frag || ' and e.statut = ''publie'''),
      ('public.rapport_ag(date,date)', 'where i.pointe_le is not null and e.statut = ''publie''', 'where i.pointe_le is not null' || frag || ' and e.statut = ''publie'''),
      ('public.dossier_personne(uuid,uuid)', 'i.profil_id = x.profil_id and (registre', 'i.profil_id = x.profil_id' || frag || ' and (registre'),
      ('public.dossier_personne(uuid,uuid)', 'where ip.personne_id = pid and (registre', 'where ip.personne_id = pid' || frag || ' and (registre'),
      ('public.fiche_scan(text)', 'where i.profil_id = p.id order by e.debut desc limit 12', 'where i.profil_id = p.id' || frag || ' order by e.debut desc limit 12'),
      ('public._journal_ligne_visible(text,text)', 'or voit_finances() or est_gouvernement());',
       'or voit_finances() or est_gouvernement())'
       || ' and not (p_objet = ''inscriptions'' and exists (select 1 from inscriptions i where i.id::text = p_objet_id and i.essai /* v9_demo_inscriptions_essai */));')
    ) t(f, cherche, remplace)
  loop
    if to_regprocedure(r.f) is null then raise exception 'Retouche : % introuvable (signature changée ?) : rien n’est appliqué.', r.f; end if;
    select pg_get_functiondef(to_regprocedure(r.f)) into d;
    if position(r.remplace in d) > 0 then continue; end if;   -- déjà retouchée (fichier rejoué)
    k := (length(d) - length(replace(d, r.cherche, ''))) / length(r.cherche);
    if k <> 1 then raise exception 'Retouche de % : « % » trouvé % fois au lieu d’une : rien n’est appliqué.', r.f, r.cherche, k; end if;
    d := replace(d, r.cherche, r.remplace);
    execute d;
  end loop;
end $retouches$;

-- ============================================================================ 7. Purge des inscriptions d'essai
create or replace function public._purger_inscriptions_essai() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- Les billets des accompagnants, présences et signalements suivent (ON DELETE CASCADE) ; aucun paiement n'existe.
  delete from inscriptions where essai;
  get diagnostics n = row_count;
  if n > 0 then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), case when auth.uid() is null then 'Système' else nom_affiche(auth.uid()) end,
            'purge des inscriptions d’essai', 'inscriptions', '', jsonb_build_object('nombre', n));
  end if;
  return n;
end $$;
revoke all on function public._purger_inscriptions_essai() from public, anon, authenticated;

create or replace function public.purger_inscriptions_essai() returns integer
language plpgsql security definer set search_path = public as $$
begin
  if not (est_direction_bureau() or est_secretariat() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Réservé à la présidence et au secrétariat.' using errcode = '42501';
  end if;
  return _purger_inscriptions_essai();
end $$;
revoke all on function public.purger_inscriptions_essai() from public, anon;
grant execute on function public.purger_inscriptions_essai() to authenticated, service_role;

-- Automatique : quand la démo est masquée (demo_visible_membres → 'non'), quel que soit le chemin
create or replace function public._reglage_demo_purge() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform _purger_inscriptions_essai();
  return null;
end $$;
revoke all on function public._reglage_demo_purge() from public, anon, authenticated;
drop trigger if exists reglages_demo_purge on public.reglages;
create trigger reglages_demo_purge after insert or update of valeur on public.reglages
  -- (vérif.) même règle que _demo_membres() : tout ce qui n'est pas exactement « oui » masque la démo, donc purge
  -- (avant : seulement « non » ; « Non », « false » ou une valeur vide masquaient la démo sans effacer les essais)
  for each row when (new.cle = 'demo_visible_membres' and new.valeur is distinct from 'oui')
  execute function public._reglage_demo_purge();
-- Si la démo est déjà masquée au moment d'appliquer ce fichier : rien ne doit rester
do $$ begin
  if coalesce((select valeur from public.reglages where cle = 'demo_visible_membres'), 'oui') <> 'oui' then
    perform public._purger_inscriptions_essai();
  end if;
end $$;

-- ============================================================================ 7 bis. (vérif.) Inscriptions déjà posées sur une démo
-- Des inscriptions existent déjà sur des activités « Essai · » (posées avant v9_demo_membres, ex. celle du président au
-- cours de joola, 2 personnes, 17/12). Elles deviennent des essais : hors de tous les chiffres, lisibles de leur seul
-- auteur, effacées à la fin de la période d'essai comme les autres. RIEN N'EST SUPPRIMÉ ici : la ligne reste, avec ses
-- accompagnants ; seuls passent à zéro le prix et le pointage (un essai ne se paie ni ne se pointe), et leurs valeurs
-- d'avant sont gardées dans une ligne du journal (le retour arrière les remet).
-- Une inscription déjà PAYÉE (paye_le ou paiement rattaché) n'est pas touchée : c'est de l'argent réel, à voir avec la
-- trésorerie ; elle est signalée (NOTICE) et reste comptée.
-- Placée après la purge ci-dessus : appliquer ce fichier n'efface jamais ces anciennes inscriptions.
do $anciennes$
declare lst jsonb; n int; payees int;
begin
  select count(*) into payees from inscriptions i join evenements e on e.id = i.evenement_id
   where _titre_essai(e.titre) and not i.essai
     and (i.paye_le is not null or exists (select 1 from paiements p where p.inscription_id = i.id));
  if payees > 0 then
    raise notice 'Démo : % inscription(s) payée(s) sur une démo laissée(s) telle(s) quelle(s), à voir avec la trésorerie.', payees;
  end if;
  select jsonb_agg(jsonb_build_object('id', i.id, 'evenement_id', i.evenement_id, 'prix_applique', i.prix_applique,
                                      'pointe_le', i.pointe_le, 'pointe_par', i.pointe_par, 'nb_personnes', i.nb_personnes)
                   order by i.created_at)
    into lst
    from inscriptions i join evenements e on e.id = i.evenement_id
   where _titre_essai(e.titre) and not i.essai and i.paye_le is null
     and not exists (select 1 from paiements p where p.inscription_id = i.id);
  if lst is null then return; end if;
  -- Le déclencheur inscriptions_essai garde la marque d'origine : on le suspend le temps de ce seul passage (même
  -- transaction, verrou exclusif sur la table). journal_inscriptions n'écrit rien (essai = vrai).
  alter table public.inscriptions disable trigger inscriptions_essai;
  update inscriptions i set essai = true, prix_applique = 0, pointe_le = null, pointe_par = null
   where i.id in (select (x->>'id')::uuid from jsonb_array_elements(lst) x);
  get diagnostics n = row_count;
  alter table public.inscriptions enable trigger inscriptions_essai;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (null, 'Système', 'inscriptions anciennes passées en essai', 'inscriptions', '',
          jsonb_build_object('nombre', n, 'inscriptions', lst));
end $anciennes$;

-- ============================================================================ 8. CONTRÔLES (bloquants, dans la transaction)
do $controles$
declare n int; f text;
begin
  -- 1. Colonne posée, non nulle
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inscriptions'
                  and column_name = 'essai' and is_nullable = 'NO') then
    raise exception 'CONTRÔLE 1 : colonne inscriptions.essai absente.'; end if;
  -- 2. Déclencheurs : l'ancien refus est retiré, les nouveaux sont posés
  if exists (select 1 from pg_trigger where tgname = 'inscriptions_pas_demo') then raise exception 'CONTRÔLE 2 : inscriptions_pas_demo encore là.'; end if;
  select count(*) into n from pg_trigger where not tgisinternal and tgname in
    ('inscriptions_essai','presences_pas_essai','paiements_pas_essai','signalements_pas_essai','journal_inscriptions','journal_inscriptions_suppr','reglages_demo_purge',
     'evenements_demo_titre');
  if n <> 8 then raise exception 'CONTRÔLE 2 : % déclencheur(s) sur 8.', n; end if;
  if not exists (select 1 from pg_trigger where tgname = 'inscriptions_essai' and tgenabled = 'O') then
    raise exception 'CONTRÔLE 2 : inscriptions_essai n’est pas actif.'; end if;
  -- (vérif.) la purge part pour toute valeur autre que « oui » (même règle que _demo_membres)
  if not exists (select 1 from pg_trigger where tgname = 'reglages_demo_purge' and pg_get_triggerdef(oid) like '%IS DISTINCT FROM%oui%') then
    raise exception 'CONTRÔLE 2 : reglages_demo_purge ne part pas pour toute valeur autre que « oui ».'; end if;
  -- 3. Droits : rien pour anon ; les fonctions internes fermées à tous
  foreach f in array array['public._demo_essai_permis()','public.purger_inscriptions_essai()','public._purger_inscriptions_essai()',
                           'public._inscription_essai()','public._pas_sur_un_essai()','public._reglage_demo_purge()',
                           'public._evenement_demo_titre()'] loop
    if has_function_privilege('anon', f, 'execute') then raise exception 'CONTRÔLE 3 : anon peut exécuter %.', f; end if;
  end loop;
  foreach f in array array['public._purger_inscriptions_essai()','public._inscription_essai()','public._pas_sur_un_essai()','public._reglage_demo_purge()',
                           'public._evenement_demo_titre()'] loop
    if has_function_privilege('authenticated', f, 'execute') then raise exception 'CONTRÔLE 3 : authenticated peut exécuter %.', f; end if;
  end loop;
  -- 4. Les 14 fonctions portent le repère et un search_path fixé
  select count(*) into n from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%v9_demo_inscriptions_essai%'
     and proconfig::text like '%search_path%'
     and proname in ('inscrire_activite','inscrire_activite_complet','places_restantes','compteur_evenement','_effectifs_sortie',
                     'feuille_emargement','liste_accueil','participants','personnes_inscrites','stats_gouvernement','rapport_ag',
                     'contacts_maison','_notif_activite_annulee','_destinataires_envoi');
  if n <> 14 then raise exception 'CONTRÔLE 4 : % fonction(s) corrigée(s) sur 14.', n; end if;
  -- 5. Aucun essai payé, pointé, payant ou sur une activité qui n'est pas « Essai · »
  --    (vérif.) le compte visiteur (profil_id vide) n'est plus exigé ici : une ancienne inscription par le lien public,
  --    passée en essai au § 7 bis, en est une ; le déclencheur l'interdit pour toute nouvelle.
  select count(*) into n from inscriptions i join evenements e on e.id = i.evenement_id
   where i.essai and (i.paye_le is not null or i.pointe_le is not null or coalesce(i.prix_applique, 0) <> 0 or not _titre_essai(e.titre)
                      or exists (select 1 from paiements p where p.inscription_id = i.id));
  if n > 0 then raise exception 'CONTRÔLE 5 : % inscription(s) d’essai anormale(s).', n; end if;
  -- 6. La politique restrictive est posée ; le visiteur ne lit toujours aucune démo
  if not exists (select 1 from pg_policies where tablename = 'inscriptions' and policyname = 'essai_a_soi' and permissive = 'RESTRICTIVE') then
    raise exception 'CONTRÔLE 6 : politique essai_a_soi absente.'; end if;
  if (select count(*) from pg_policies where policyname = 'pas_de_demo_visiteur') <> 2 then
    raise exception 'CONTRÔLE 6 : politiques pas_de_demo_visiteur (v9_demo_membres) absentes.'; end if;
  -- 7. Une seule version de chaque fonction remplacée (pas de surcharge ambiguë)
  select count(*) into n from (select proname from pg_proc where pronamespace = 'public'::regnamespace
     and proname in ('inscrire_activite','inscrire_activite_complet','places_restantes','purger_inscriptions_essai') group by 1 having count(*) > 1) z;
  if n > 0 then raise exception 'CONTRÔLE 7 : surcharge ambiguë.'; end if;
  -- 8. (vérif.) Inscriptions anciennes : plus aucune inscription non payée sur une démo qui ne soit pas un essai
  select count(*) into n from inscriptions i join evenements e on e.id = i.evenement_id
   where _titre_essai(e.titre) and not i.essai and i.paye_le is null
     and not exists (select 1 from paiements p where p.inscription_id = i.id);
  if n > 0 then raise exception 'CONTRÔLE 8 : % inscription(s) non payée(s) sur une démo ne sont pas marquées essai.', n; end if;
  --    … et aucune n'a été supprimée : chaque inscription listée au journal du § 7 bis existe toujours, marquée essai
  --    (sauf si la purge de fin d'essai est passée depuis une application précédente : alors elle n'existe plus du tout)
  select count(*) into n from journal j, jsonb_array_elements(j.details->'inscriptions') x
   where j.action = 'inscriptions anciennes passées en essai'
     and exists (select 1 from inscriptions i where i.id = (x->>'id')::uuid and not i.essai);
  if n > 0 then raise exception 'CONTRÔLE 8 : % ancienne(s) inscription(s) listée(s) ne sont plus marquées essai.', n; end if;
  -- 9. (vérif.) Retouches ciblées posées (§ 6 bis)
  select count(*) into n from pg_proc where oid in ('public.dossier_personne(uuid,uuid)'::regprocedure, 'public.fiche_scan(text)'::regprocedure,
      'public._journal_ligne_visible(text,text)'::regprocedure, 'public.rapport_ag(date,date)'::regprocedure)
     and prosrc like '%i.essai /* v9_demo_inscriptions_essai */%';
  if n <> 4 then raise exception 'CONTRÔLE 9 : % retouche(s) ciblée(s) sur 4.', n; end if;
  if (select (length(prosrc) - length(replace(prosrc, '/* v9_demo_inscriptions_essai */', ''))) / length('/* v9_demo_inscriptions_essai */')
        from pg_proc where oid = 'public.rapport_ag(date,date)'::regprocedure) <> 2 then
    raise exception 'CONTRÔLE 9 : rapport_ag n’exclut pas les essais aux deux endroits (participants, présents).'; end if;
end $controles$;

commit;

-- ============================================================================ CONTRÔLES (à lancer après, lecture seule)
-- select column_name, is_nullable, column_default from information_schema.columns
--  where table_name = 'inscriptions' and column_name = 'essai';                                    -- essai | NO | false
-- select tgname from pg_trigger where tgname in ('inscriptions_pas_demo');                         -- 0 ligne
-- select tgname from pg_trigger where tgname in ('inscriptions_essai','presences_pas_essai','paiements_pas_essai',
--   'signalements_pas_essai','journal_inscriptions','journal_inscriptions_suppr','reglages_demo_purge');  -- 7 lignes
-- select count(*) from pg_proc where prosrc like '%v9_demo_inscriptions_essai%';                   -- 14
-- select has_function_privilege('anon', 'public.purger_inscriptions_essai()', 'execute');          -- f
-- select count(*) from inscriptions where essai;                                                   -- les essais en cours
-- select count(*) from inscriptions i join evenements e on e.id = i.evenement_id
--  where _titre_essai(e.titre) and not i.essai;              -- 0 (sauf inscription payée sur une démo, signalée en NOTICE)
-- select details from journal where action = 'inscriptions anciennes passées en essai';   -- les anciennes (ex. président, joola, 2 pers.)
-- select tgname from pg_trigger where tgname = 'evenements_demo_titre';                     -- 1 ligne
-- Visiteur : set role anon; select count(*) from evenements where titre ~* '^\s*essai'; reset role;  -- 0

-- ============================================================================ RETOUR ARRIÈRE
-- Sans rien défaire (le plus simple) : masquer la démo. Les inscriptions d'essai sont effacées aussitôt
-- et plus personne ne peut en créer :
--   update reglages set valeur = 'non' where cle = 'demo_visible_membres';     -- (ou regler_demo_membres(false))
-- Retour complet à l'état d'avant ce fichier : rejouer v9_demo_inscriptions_essai.retour_arriere.sql (même dossier) :
-- il remet les anciennes inscriptions (§ 7 bis) comme avant (non essai, prix et pointage d'origine), efface les autres
-- inscriptions d'essai, remet les 14 fonctions dans leur version d'origine (corps copiés de la base ; les 4 retouches
-- ciblées du § 6 bis sont retirées par la retouche inverse, ce qui garde une éventuelle version fin1 de rapport_ag),
-- remet journal_inscriptions et le refus « Démo : inscription fermée. » (inscriptions_pas_demo), retire les déclencheurs,
-- la politique essai_a_soi, les fonctions ajoutées et la colonne essai.
