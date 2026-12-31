-- activites.sql — activités, intervenants, accompagnateurs (branche activites, 30/12/2026, constats vague 7 : P38, P39, P18, P41).
-- Base de référence : bac_inst_integ_30_12. Rejouable : chaque fonction remplacée est gardée par le md5 de sa définition
-- d'origine (ou déjà marquée « (activites) ») ; une autre définition ARRÊTE tout (exception, rien n'est appliqué).
-- Retour arrière : activites.retour_arriere.sql. Tests : activites_tests.sql.
--  1. Intervenant d'une activité : evenement_intervenants (désigné par l'organisateur ou le pôle), droit limité à SA feuille,
--     le jour de la séance seulement (liste, contact du parent, contact d'urgence, personne autorisée à reprendre l'enfant).
--     Les accompagnateurs retenus d'une sortie ont la même feuille le jour J.
--  2. valider_appel : « Tous présents » puis les exceptions ; l'absence d'un enfant non prévenue part au parent (heures calmes
--     gérées par les notifications) ; les heures de l'intervenant sont pré-remplies (temps_donne « cours », à valider).
--  3. Absence prévenue par un parent : l'intervenant aussi est prévenu.
--  4. Bilan du mois par enfant (présence, progrès, conseil), écrit par l'intervenant, lu par le parent.
--  5. Natures d'heures « cours » et « sortie » ; émargement impossible avant le jour de la séance (contrôle en base).
--  6. Accompagnateurs : sollicitation des nouveaux profils, « Solliciter », disponibles, « Écrire aux accompagnateurs »,
--     km validés → frais « à valider » par la trésorerie, transport d'enfants (accord du parent + assurance déclarée),
--     alerte d'encadrement, désistement d'un retenu prioritaire, plus de « (2) », mes rôles (rendez-vous, contact).
--  7. Justificatif de frais déposé par tout membre de l'équipe dans SON dossier (storage) ; heures à valider : notification
--     aux valideurs (trésorerie, présidence, secrétariat, direction du pôle) et relance chaque lundi (pg_cron).
--  8. inscrire_activite (Agenda) : contrôle d'âge en base ; une activité d'enfants renvoie vers la fiche (« Inscrire un enfant »).
begin;

create or replace function pg_temp._garde(p_sig text, p_md5 text) returns boolean language plpgsql as $$
declare d text;
begin
  d := pg_get_functiondef(p_sig::regprocedure);
  if d like '%(activites)%' then return true; end if;
  if md5(d) = p_md5 then return true; end if;
  raise exception 'activites : % a une définition inattendue (md5 %, attendu %) : rien n''est appliqué.', p_sig, md5(d), p_md5;
end $$;

do $$ begin
  perform pg_temp._garde('feuille_emargement(uuid,timestamptz)', 'b41f927151700f2eaee891612aadaaa8');
  perform pg_temp._garde('marquer_presence(uuid,timestamptz,uuid,uuid,boolean)', '60de58d4ca0962876dbcd0d9e577e60f');
  perform pg_temp._garde('_notif_signalement()', '012196d877e756f86546d737cd056f63');
  perform pg_temp._garde('_notif_accompagnement()', '7a40fb5150a83851d8514276a1f8c0a5');
  perform pg_temp._garde('me_desister(uuid)', 'c149d8fa1d5c29355fbcc5d6e1bd9356');
  perform pg_temp._garde('fixer_km_accompagnateur(uuid,uuid,integer)', 'a58277ac1cdf1d5234ec9b810154f05d');
  perform pg_temp._garde('accompagnement_sortie(uuid)', 'befe61d355ae146df28dcc8c5917c24b');
  perform pg_temp._garde('ajouter_heures(text,integer,date,text)', '335152a57d880d460debb4a2fcabe835');
  perform pg_temp._garde('inscrire_activite(uuid,integer,text,text,text)', 'c1dde627a638af6e4db31abb65acbb52');
  perform pg_temp._garde('inscrire_activite_complet(uuid,jsonb,boolean,text,text,boolean,boolean)', '9b0b735f07c39b4cc30055ca1ba7d794');
  perform pg_temp._garde('decider_accompagnateur(uuid,uuid,text)', '2fd3c80cfc224178eab772e922707037');
  if to_regprocedure('me_positionner(uuid,boolean,text)') is not null then
    perform pg_temp._garde('me_positionner(uuid,boolean,text)', '4ba16beaa9871704862ea05e5b51cfb3');
  end if;
end $$;

-- ============ 1. Schéma ============
create table if not exists evenement_intervenants (
  evenement_id uuid not null references evenements(id) on delete cascade,
  profil_id uuid not null references profils(id) on delete cascade,
  ajoute_par uuid references profils(id) on delete set null,
  ajoute_le timestamptz not null default now(),
  primary key (evenement_id, profil_id));
create index if not exists evenement_intervenants_profil on evenement_intervenants (profil_id);
alter table evenement_intervenants enable row level security;
revoke all on evenement_intervenants from public, anon, authenticated;
grant select on evenement_intervenants to authenticated;
drop policy if exists r_evenement_intervenants on evenement_intervenants;
create policy r_evenement_intervenants on evenement_intervenants for select to authenticated
  using (profil_id = (select auth.uid()) or peut_gerer_evenement(evenement_id));

create table if not exists bilans_enfant (
  id uuid primary key default gen_random_uuid(),
  evenement_id uuid not null references evenements(id) on delete cascade,
  inscription_id uuid not null references inscriptions(id) on delete cascade,
  personne_id uuid not null references inscription_personnes(id) on delete cascade,
  mois date not null check (mois = date_trunc('month', mois)::date),
  presence text check (char_length(presence) <= 200),
  progres text check (char_length(progres) <= 300),
  conseil text check (char_length(conseil) <= 300),
  auteur uuid references profils(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  unique (evenement_id, personne_id, mois));
alter table bilans_enfant enable row level security;   -- aucune règle : lecture et écriture par les fonctions seulement
revoke all on bilans_enfant from public, anon, authenticated;

alter table inscriptions add column if not exists reprise_autorisee text;
alter table inscriptions add column if not exists accord_transport boolean not null default false;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'inscriptions_reprise_autorisee_check') then
    alter table inscriptions add constraint inscriptions_reprise_autorisee_check check (char_length(reprise_autorisee) <= 160);
  end if;
end $$;
alter table accompagnements add column if not exists transporte_enfants boolean not null default false;
alter table accompagnements add column if not exists present_le timestamptz;
alter table accompagnateurs add column if not exists assurance_declaree_le timestamptz;
alter table frais_avances add column if not exists evenement_id uuid references evenements(id) on delete set null;
create unique index if not exists frais_avances_km_sortie on frais_avances (evenement_id, profil_id) where evenement_id is not null;

alter table temps_donne drop constraint if exists temps_donne_nature_check;
alter table temps_donne add constraint temps_donne_nature_check check (nature = any (array['accompagnement','reponse_ecrite','permanence_deces',
  'permanence','bureau','forum','autre','cours','sortie']));

-- ============ 2. Aides ============
create or replace function est_intervenant_de(e uuid) returns boolean language sql stable security definer set search_path = public as $f$
  -- (activites) (R-A1) jamais un compte suspendu, sorti ou décédé : ni feuille, ni bilans, ni séances
  select auth.uid() is not null and _profil_actif(auth.uid())
     and exists (select 1 from evenement_intervenants x where x.evenement_id = e and x.profil_id = auth.uid());
$f$;

create or replace function _est_seance(e uuid, s timestamptz) returns boolean language sql stable security definer set search_path = public as $f$
  -- (activites) s est-elle une séance de l'activité (début ou liste des séances, à la minute près) ?
  select s is not null and exists (select 1 from evenements x,
      lateral (select x.debut as d union all select (jsonb_array_elements_text(case when jsonb_typeof(x.seances) = 'array' then x.seances else '[]'::jsonb end))::timestamptz) t
     where x.id = e and abs(extract(epoch from t.d - s)) < 60);
$f$;

create or replace function _jour_paris(t timestamptz) returns date language sql stable as $f$ select (t at time zone 'Europe/Paris')::date $f$;

create or replace function _accompagnateur_retenu(e uuid) returns boolean language sql stable security definer set search_path = public as $f$
  -- (activites) (R-A1) jamais un compte suspendu
  select auth.uid() is not null and _profil_actif(auth.uid())
     and exists (select 1 from accompagnements a where a.evenement_id = e and a.profil_id = auth.uid() and a.statut = 'retenu');
$f$;

create or replace function _peut_appel(e uuid, s timestamptz) returns boolean language sql stable security definer set search_path = public as $f$
  -- (activites) l'organisation (comme avant) ; l'intervenant désigné ou l'accompagnateur retenu : SA séance, le jour même seulement
  select peut_gerer_evenement(e)
      or ((est_intervenant_de(e) or _accompagnateur_retenu(e)) and _profil_actif(auth.uid())   -- (S3) jamais un compte suspendu
          and _est_seance(e, s) and _jour_paris(s) = _jour_paris(now()));
$f$;

-- ============ 3. Intervenants d'une activité ============
create or replace function definir_intervenants(p_ev uuid, p_profils uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $f$
-- (activites) l'organisation désigne qui anime : la liste remplace la précédente. Les nouveaux sont prévenus.
declare x uuid; e evenements; n int := 0;
begin
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  select * into e from evenements where id = p_ev;
  if cardinality(coalesce(p_profils, '{}')) > 6 then raise exception 'Six intervenants au plus par activité.'; end if;
  foreach x in array coalesce(p_profils, '{}') loop
    if not exists (select 1 from profils where id = x and decede_le is null and efface_le is null) then raise exception 'Membre introuvable.'; end if;
    if not _profil_actif(x) then raise exception '% a un compte suspendu ou fermé : il ne peut pas animer.', nom_affiche(x); end if;
    if not _majeur_connu(x) then
      raise exception '% n’a pas de date de naissance de majeur dans sa fiche : un intervenant encadre des enfants, il doit être majeur.', nom_affiche(x);
    end if;
  end loop;
  delete from notifications where type = 'activite.intervenant' and lue_le is null and cle = 'intervenant:' || p_ev
     and profil_id in (select profil_id from evenement_intervenants where evenement_id = p_ev and not (profil_id = any(coalesce(p_profils, '{}'))));
  delete from evenement_intervenants where evenement_id = p_ev and not (profil_id = any(coalesce(p_profils, '{}')));
  foreach x in array coalesce(p_profils, '{}') loop
    insert into evenement_intervenants (evenement_id, profil_id, ajoute_par) values (p_ev, x, auth.uid()) on conflict do nothing;
    if found then
      n := n + 1;
      perform notifier(array[x], 'activite.intervenant', 'Vous animez « ' || left(e.titre, 80) || ' »',
        'Le jour de chaque séance, l’appel vous attend dans votre espace : Moi, Espace bénévole, Mes missions.', '/espace#benevole', 'intervenant:' || p_ev, 1::smallint);
    end if;
  end loop;
  return n;
end $f$;

create or replace function intervenants_evenement(p_ev uuid) returns table(profil_id uuid, nom text)
language sql stable security definer set search_path = public as $f$
  -- (activites)
  select x.profil_id, nom_affiche(x.profil_id) from evenement_intervenants x
   where x.evenement_id = p_ev and (peut_gerer_evenement(p_ev) or est_intervenant_de(p_ev)) order by 2;
$f$;

-- ============ 4. Feuille d'émargement ============
drop function if exists feuille_emargement(uuid, timestamptz);
create function feuille_emargement(p_evenement uuid, p_seance timestamptz)
 returns table(inscription_id uuid, personne_id uuid, nom text, age integer, responsable text, telephone text, enfant boolean, present boolean,
               signalement text, message text, paye boolean, prix numeric, urgence text, urgence_tel text, reprise text, transport_ok boolean)
 language plpgsql stable security definer set search_path = public as $function$
-- (activites) organisation : comme avant ; intervenant ou accompagnateur retenu : sa séance, le jour même, sans paiement.
-- + contact d'urgence, personne autorisée à reprendre l'enfant, accord du parent pour le transport.
begin
  if not _peut_appel(p_evenement, p_seance) then
    if est_intervenant_de(p_evenement) or _accompagnateur_retenu(p_evenement) then
      raise exception 'La liste de la séance s’ouvre le jour même.';
    end if;
    raise exception 'Réservé aux organisateurs de cette activité.';
  end if;
  return query
    with ins as (select * from inscriptions i where i.evenement_id = p_evenement and i.annulee_le is null
                   and not i.essai),
    sig as (select distinct on (s.inscription_id) s.inscription_id, s.type, s.message from signalements s
             where s.inscription_id in (select id from ins) and (s.seance is null or s.seance = p_seance) order by s.inscription_id, s.le desc)
    select i.id, null::uuid, i.nom, null::int, null::text, i.telephone, false,
           (select pr.present from presences pr where pr.inscription_id = i.id and pr.personne_id is null and pr.seance = p_seance),
           sig.type, sig.message, case when _bo2_voit_inscriptions(i.evenement_id) then i.paye_le is not null end,
           case when _bo2_voit_inscriptions(i.evenement_id) then i.prix_applique end,
           nullif(btrim(coalesce(i.contact_urgence_nom, '')), ''), nullif(btrim(coalesce(i.contact_urgence_tel, '')), ''), i.reprise_autorisee, i.accord_transport
      from ins i left join sig on sig.inscription_id = i.id where i.inscrit_participe
    union all
    select i.id, p.id, btrim(p.prenom || ' ' || coalesce(p.nom, '')), p.age,
           case when i.inscrit_participe then null else i.nom end,
           -- (S2) un mineur (ou âge inconnu) : jamais son numéro à lui, seulement celui du parent titulaire
           case when coalesce(p.age, 0) < 18 then i.telephone else coalesce(p.telephone, i.telephone) end, coalesce(p.age < 18, not i.inscrit_participe),
           (select pr.present from presences pr where pr.inscription_id = i.id and pr.personne_id = p.id and pr.seance = p_seance),
           sig.type, sig.message, case when _bo2_voit_inscriptions(i.evenement_id) then i.paye_le is not null end,
           case when _bo2_voit_inscriptions(i.evenement_id) then i.prix_applique end,
           nullif(btrim(coalesce(i.contact_urgence_nom, '')), ''), nullif(btrim(coalesce(i.contact_urgence_tel, '')), ''), i.reprise_autorisee, i.accord_transport
      from ins i join inscription_personnes p on p.inscription_id = i.id left join sig on sig.inscription_id = i.id
    order by 3;
end $function$;
revoke all on function feuille_emargement(uuid, timestamptz) from public, anon;
grant execute on function feuille_emargement(uuid, timestamptz) to authenticated, service_role;

create or replace function public.marquer_presence(p_evenement uuid, p_seance timestamp with time zone, p_inscription uuid, p_personne uuid, p_present boolean)
 returns void language plpgsql security definer set search_path to 'public' as $function$
-- (activites) même droit que la feuille ; jamais avant le jour de la séance.
begin
  if not _peut_appel(p_evenement, p_seance) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  if _jour_paris(p_seance) > _jour_paris(now()) then raise exception 'L’appel se fait le jour de la séance, pas avant.'; end if;
  if not exists (select 1 from inscriptions where id = p_inscription and evenement_id = p_evenement) then raise exception 'Inscription introuvable.'; end if;
  if p_personne is not null and not exists (select 1 from inscription_personnes where id = p_personne and inscription_id = p_inscription) then
    raise exception 'Personne introuvable.'; end if;
  perform _poser_presence(p_evenement, p_seance, p_inscription, p_personne, p_present);
end $function$;

create or replace function valider_appel(p_ev uuid, p_seance timestamptz, p_lignes jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $f$
-- (activites) l'appel en une fois : p_lignes = [{inscription_id, personne_id, present}]. Puis, par famille :
--  - enfants absents sans absence prévenue → le parent est prévenu une fois (heures calmes : la notification attend le matin) ;
--  - appel corrigé : l'avis non lu est remplacé (ou retiré) ; déjà lu et plus aucun absent → « Finalement, … était là » ;
--  - séance d'un jour passé : rien n'est envoyé aux familles (un appel rattrapé ne réveille pas une absence ancienne).
--  - l'intervenant qui valide voit sa séance comptée dans ses heures (« cours », à valider).
declare e evenements; l jsonb; v_ins uuid; v_per uuid; v_pres boolean; n_p int := 0; n_a int := 0; n_n int := 0; dur int; x record;
        s timestamptz; tamp text; v_cle text; avertir boolean; v_claims text;
begin
  if not _peut_appel(p_ev, p_seance) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  -- (M3) l'heure exacte de la séance, même si l'écran envoie quelques secondes d'écart
  select t.d into s from evenements ev,
         lateral (select ev.debut as d union select (jsonb_array_elements_text(case when jsonb_typeof(ev.seances) = 'array' then ev.seances else '[]'::jsonb end))::timestamptz) t
   where ev.id = p_ev and abs(extract(epoch from t.d - p_seance)) < 60 order by abs(extract(epoch from t.d - p_seance)) limit 1;
  if s is null then raise exception 'Séance introuvable.'; end if;
  if _jour_paris(s) > _jour_paris(now()) then raise exception 'L’appel se fait le jour de la séance, pas avant.'; end if;
  if jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) > 300 then raise exception 'Liste invalide.'; end if;
  avertir := _jour_paris(s) = _jour_paris(now());
  tamp := to_char(s, 'YYYYMMDDHH24MI');
  select * into e from evenements where id = p_ev;
  for l in select * from jsonb_array_elements(p_lignes) loop
    v_ins := (l->>'inscription_id')::uuid; v_per := nullif(l->>'personne_id', '')::uuid; v_pres := (l->>'present')::boolean;
    if not exists (select 1 from inscriptions where id = v_ins and evenement_id = p_ev and annulee_le is null) then raise exception 'Inscription introuvable.'; end if;
    if v_per is not null and not exists (select 1 from inscription_personnes where id = v_per and inscription_id = v_ins) then raise exception 'Personne introuvable.'; end if;
    perform _poser_presence(p_ev, s, v_ins, v_per, v_pres);
    if v_pres then n_p := n_p + 1; elsif v_pres = false then n_a := n_a + 1; end if;
  end loop;
  if avertir then
    -- (M2) l'absence d'un enfant arrive à son parent même s'il a bloqué l'intervenant : c'est la maison qui prévient
    -- (notifier() saute les personnes qui ont bloqué l'auteur : on prévient sans auteur, puis l'identité revient)
    v_claims := current_setting('request.jwt.claims', true);
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    for x in
      select i.id as ins, i.profil_id,
             array_remove(array_agg(case when pr.present = false then initcap(ip.prenom) end order by ip.prenom), null) as prenoms
        from inscriptions i join inscription_personnes ip on ip.inscription_id = i.id
        join presences pr on pr.personne_id = ip.id and pr.inscription_id = i.id and pr.seance = s
       where i.evenement_id = p_ev and i.profil_id is not null and i.annulee_le is null and coalesce(ip.age, 0) < 18
         and not exists (select 1 from signalements g where g.inscription_id = i.id and g.type = 'absence' and (g.seance is null or g.seance = s))
       group by i.id, i.profil_id
    loop
      v_cle := 'absence:' || x.ins || ':' || tamp || ':' || md5(array_to_string(x.prenoms, ','));
      -- l'avis déjà envoyé pour une autre liste d'enfants, non lu : retiré (il est remplacé ci-dessous, ou n'a plus lieu d'être)
      delete from notifications n where n.profil_id = x.profil_id and n.type = 'cours.absences' and n.lue_le is null
         and n.cle like 'absence:' || x.ins || ':' || tamp || ':%' and n.cle <> v_cle;
      if cardinality(x.prenoms) > 0 then
        n_n := n_n + notifier(array[x.profil_id], 'cours.absences', 'Absence à ' || left(e.titre, 80),
          case when cardinality(x.prenoms) = 1 then x.prenoms[1] || ' n’était pas là'
               else array_to_string(x.prenoms[1:cardinality(x.prenoms) - 1], ', ') || ' et ' || x.prenoms[cardinality(x.prenoms)] || ' n’étaient pas là' end
            || ' à la séance du ' || to_char(s at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI')
            || '. Si c’était prévu, ignorez ce message.', '/espace#suivi/' || x.ins, v_cle, 1::smallint);
      elsif exists (select 1 from notifications n where n.profil_id = x.profil_id and n.type = 'cours.absences' and n.lue_le is not null
                     and n.cle like 'absence:' || x.ins || ':' || tamp || ':%') then
        perform notifier(array[x.profil_id], 'cours.absences', 'Finalement présent : ' || left(e.titre, 80),
          'L’appel de la séance du ' || to_char(s at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI') || ' a été corrigé : votre enfant était bien là.',
          '/espace#suivi/' || x.ins, 'absence-corrigee:' || x.ins || ':' || tamp || ':' || to_char(now(), 'HH24MISS'), 1::smallint);
      end if;
    end loop;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  end if;
  -- heures de l'intervenant
  if est_intervenant_de(p_ev) then
    dur := case when e.fin is not null and e.fin > e.debut and e.fin - e.debut <= interval '12 hours'
                then greatest(15, round(extract(epoch from e.fin - e.debut) / 60)::int) else 90 end;
    insert into temps_donne (profil_id, le, minutes, nature, libelle, source, origine, statut)
    values (auth.uid(), _jour_paris(s), dur, 'cours', left('Séance animée : ' || e.titre, 120), 'auto',
            'appel:' || p_ev || ':' || tamp || ':' || auth.uid(), 'a_valider')
    on conflict (origine) do nothing;
  end if;
  return jsonb_build_object('presents', n_p, 'absents', n_a, 'parents_prevenus', n_n);
end $f$;

-- accompagnateurs retenus du jour (organisation, intervenant, accompagnateurs retenus le jour J)
create or replace function accompagnateurs_du_jour(p_ev uuid, p_seance timestamptz)
returns table(profil_id uuid, nom text, telephone text, transporte_enfants boolean, present boolean)
language plpgsql stable security definer set search_path = public as $f$
-- (activites)
begin
  if not _peut_appel(p_ev, p_seance) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  return query select a.profil_id, nom_affiche(a.profil_id), p.telephone, a.transporte_enfants,
                      case when a.present_le is not null and _jour_paris(a.present_le) = _jour_paris(p_seance) then true end
                 from accompagnements a join profils p on p.id = a.profil_id
                where a.evenement_id = p_ev and a.statut = 'retenu' order by 2;
end $f$;

create or replace function pointer_accompagnateur(p_ev uuid, p_seance timestamptz, p_profil uuid, p_present boolean) returns void
language plpgsql security definer set search_path = public as $f$
-- (activites) les adultes présents le jour J (preuve de l'encadrement)
begin
  if not _peut_appel(p_ev, p_seance) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  if _jour_paris(p_seance) <> _jour_paris(now()) then raise exception 'Les accompagnateurs se pointent le jour de la sortie.'; end if;
  update accompagnements set present_le = case when p_present then now() end
   where evenement_id = p_ev and profil_id = p_profil and statut = 'retenu';
  if not found then raise exception 'Accompagnateur introuvable.'; end if;
  -- (P77-9) la sortie encadrée s'ajoute toute seule aux heures de l'accompagnateur (à valider) ; décochée, elle repart si pas encore validée
  if p_present then
    insert into temps_donne (profil_id, le, minutes, nature, libelle, source, origine, statut)
    select p_profil, _jour_paris(e.debut),
           case when e.fin is not null and e.fin > e.debut and e.fin - e.debut <= interval '12 hours' then greatest(15, round(extract(epoch from e.fin - e.debut) / 60)::int) else 240 end,
           'sortie', left('Sortie accompagnée : ' || e.titre, 120), 'auto', 'sortie:' || p_ev || ':' || p_profil, 'a_valider'
      from evenements e where e.id = p_ev
    on conflict (origine) do nothing;
  else
    delete from temps_donne where origine = 'sortie:' || p_ev || ':' || p_profil and statut = 'a_valider';
  end if;
end $f$;

-- ============ 5. Mes séances (intervenant, accompagnateur retenu) ============
create or replace function mes_seances_a_animer() returns table(evenement_id uuid, slug text, titre text, type text, format text, seance timestamptz,
  fin timestamptz, lieu text, role text, inscrits integer, appel_fait boolean, aujourdhui boolean, seances jsonb, debut timestamptz)
language sql stable security definer set search_path = public as $f$
  -- (activites) les séances des 7 prochains jours que j'anime (intervenant) ou que j'accompagne (retenu)
  with r as (
    select x.evenement_id, 'intervenant'::text as role from evenement_intervenants x where x.profil_id = auth.uid() and _profil_actif(auth.uid())
    union
    select a.evenement_id, 'accompagnateur' from accompagnements a where a.profil_id = auth.uid() and a.statut = 'retenu' and _profil_actif(auth.uid())
  )
  select e.id, e.slug, e.titre, e.type, e.format, t.d,
         case when e.fin is not null then t.d + (e.fin - e.debut) end, coalesce(e.lieu, e.adresse), min(r.role),
         (select count(*)::int from inscriptions i left join inscription_personnes ip on ip.inscription_id = i.id
           where i.evenement_id = e.id and i.annulee_le is null and not i.essai and (ip.id is not null or i.inscrit_participe)),
         exists (select 1 from presences pr where pr.evenement_id = e.id and pr.seance = t.d),
         _jour_paris(t.d) = _jour_paris(now()), e.seances, e.debut
    from r join evenements e on e.id = r.evenement_id,
         lateral (select e.debut as d union select (jsonb_array_elements_text(case when jsonb_typeof(e.seances) = 'array' then e.seances else '[]'::jsonb end))::timestamptz) t
   where e.statut = 'publie' and _jour_paris(t.d) between _jour_paris(now()) and _jour_paris(now()) + 7
   group by e.id, t.d
   order by t.d;
$f$;

create or replace function mes_roles_activites() returns table(evenement_id uuid, role text, statut text, rendez_vous text,
  organisateur text, organisateur_tel text, km integer, frais numeric, frais_statut text, transporte_enfants boolean)
language sql stable security definer set search_path = public as $f$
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
   where a.profil_id = auth.uid() and e.statut <> 'brouillon' and e.debut > now() - interval '60 days';
$f$;

-- ============ 6. Absence prévenue : l'intervenant aussi ============
create or replace function public._notif_signalement()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
-- (activites) + les intervenants de l'activité (lien vers Ma journée, où les attend l'appel)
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
    perform notifier(array(select x.profil_id from evenement_intervenants x where x.evenement_id = e.id
                            and not (x.profil_id = any(_organisateurs_evenement(e.id)))),
      'inscription.' || new.type, case when new.type = 'retard' then 'Retard prévenu par un parent' else 'Absence prévenue par un parent' end,
      corps, '/espace#benevole', 'signalement:' || new.id, 2::smallint);
  exception when others then raise log '_notif_signalement : %', sqlerrm;
  end;
  return null;
end $function$;

-- ============ 7. Bilan du mois par enfant ============
create or replace function bilans_a_ecrire(p_ev uuid, p_mois date default null) returns table(personne_id uuid, inscription_id uuid, prenom text,
  age integer, seances integer, presents integer, absents integer, presence text, progres text, conseil text, ecrit_le timestamptz)
language plpgsql stable security definer set search_path = public as $f$
-- (activites) intervenant ou organisation : les enfants de l'activité (prénom, âge, présences du mois) et le bilan déjà écrit.
-- Aucun contact ici : les contacts ne s'ouvrent que le jour de la séance.
declare m date := date_trunc('month', coalesce(p_mois, _jour_paris(now())))::date;
begin
  if not (peut_gerer_evenement(p_ev) or est_intervenant_de(p_ev)) then raise exception 'Réservé à qui anime cette activité.'; end if;
  return query
    select ip.id, i.id, initcap(ip.prenom), ip.age,
           (select count(distinct pr.seance)::int from presences pr where pr.evenement_id = p_ev and pr.seance >= m and pr.seance < m + interval '1 month'),
           (select count(*)::int from presences pr where pr.personne_id = ip.id and pr.present and pr.seance >= m and pr.seance < m + interval '1 month'),
           (select count(*)::int from presences pr where pr.personne_id = ip.id and not pr.present and pr.seance >= m and pr.seance < m + interval '1 month'),
           b.presence, b.progres, b.conseil, b.maj_le
      from inscriptions i join inscription_personnes ip on ip.inscription_id = i.id
      left join bilans_enfant b on b.evenement_id = p_ev and b.personne_id = ip.id and b.mois = m
     where i.evenement_id = p_ev and i.annulee_le is null and not i.essai and coalesce(ip.age, 0) < 18
     order by 3;
end $f$;

create or replace function ecrire_bilan_mois(p_ev uuid, p_personne uuid, p_mois date, p_presence text, p_progres text, p_conseil text) returns void
language plpgsql security definer set search_path = public, pg_temp as $f$
-- (activites) écrit par une personne (jamais généré) ; le parent est prévenu la première fois.
declare m date := date_trunc('month', p_mois)::date; i inscriptions; ip inscription_personnes; e evenements; nouveau boolean;
begin
  if not (peut_gerer_evenement(p_ev) or est_intervenant_de(p_ev)) then raise exception 'Réservé à qui anime cette activité.'; end if;
  if m is null or m > date_trunc('month', _jour_paris(now()))::date or m < (date_trunc('month', _jour_paris(now())) - interval '2 months')::date then
    raise exception 'Le bilan porte sur ce mois-ci ou l’un des deux précédents.'; end if;
  select * into ip from inscription_personnes where id = p_personne;
  select * into i from inscriptions where id = ip.inscription_id and evenement_id = p_ev and annulee_le is null;
  if i.id is null then raise exception 'Cet enfant n’est pas inscrit à cette activité.'; end if;
  if coalesce(ip.age, 0) >= 18 then raise exception 'Le bilan du mois est pour les enfants.'; end if;
  if coalesce(btrim(p_presence), '') = '' and coalesce(btrim(p_progres), '') = '' and coalesce(btrim(p_conseil), '') = '' then
    raise exception 'Écrivez au moins une ligne.'; end if;
  perform _bo_garde_texte(p_presence); perform _bo_garde_texte(p_progres); perform _bo_garde_texte(p_conseil);
  select * into e from evenements where id = p_ev;
  nouveau := not exists (select 1 from bilans_enfant where evenement_id = p_ev and personne_id = p_personne and mois = m);
  insert into bilans_enfant (evenement_id, inscription_id, personne_id, mois, presence, progres, conseil, auteur)
  values (p_ev, i.id, p_personne, m, nullif(left(btrim(coalesce(p_presence, '')), 200), ''), nullif(left(btrim(coalesce(p_progres, '')), 300), ''),
          nullif(left(btrim(coalesce(p_conseil, '')), 300), ''), auth.uid())
  on conflict (evenement_id, personne_id, mois) do update set presence = excluded.presence, progres = excluded.progres, conseil = excluded.conseil,
     auteur = excluded.auteur, maj_le = now();
  if nouveau and i.profil_id is not null then
    -- (M1) catégorie « famille » ; une adresse par enfant et par activité : deux enfants ne se regroupent jamais en « (2) »
    perform notifier(array[i.profil_id], 'cours.bilan', 'Bilan du mois : ' || initcap(ip.prenom),
      left(e.titre, 80) || ', ' || to_char(m, 'MM/YYYY') || '. À lire dans Suivi de mes proches.', '/espace#suivi/' || p_personne,
      'bilan:' || p_personne || ':' || to_char(m, 'YYYYMM'), 1::smallint);
  end if;
end $f$;

drop function if exists mes_bilans_enfants();
create or replace function mes_bilans_enfants() returns table(evenement_id uuid, personne_id uuid, titre text, prenom text, mois date, presence text, progres text,
  conseil text, auteur text, maj_le timestamptz)
language sql stable security definer set search_path = public as $f$
  -- (activites) le parent (titulaire de l'inscription) lit les bilans de ses enfants
  select b.evenement_id, b.personne_id, e.titre, initcap(ip.prenom), b.mois, b.presence, b.progres, b.conseil, _bo_prenom(b.auteur), b.maj_le
    from bilans_enfant b join inscriptions i on i.id = b.inscription_id join inscription_personnes ip on ip.id = b.personne_id
    join evenements e on e.id = b.evenement_id
   where auth.uid() is not null and i.profil_id = auth.uid()
   order by b.mois desc, 3 limit 60;
$f$;

-- ============ 8. Mon engagement : natures « cours » et « sortie » ============
create or replace function public.ajouter_heures(p_nature text, p_minutes integer, p_le date default null::date, p_libelle text default null::text)
 returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
-- (activites) + cours ou atelier animé, accompagnement de sortie
declare v uuid;
begin
  if auth.uid() is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  if p_nature not in ('bureau','permanence','forum','permanence_deces','accompagnement','autre','cours','sortie') then raise exception 'Nature inconnue.'; end if;
  if p_minutes is null or p_minutes < 5 or p_minutes > 720 then raise exception 'Entre 5 minutes et 12 heures.'; end if;
  if coalesce(p_le, current_date) > current_date or coalesce(p_le, current_date) < current_date - 120 then
    raise exception 'La date doit être passée, depuis moins de 4 mois.'; end if;
  if coalesce(p_le, current_date) < (select min(valable_du) from valorisation_taux) then
    raise exception 'La maison est ouverte depuis le 4 octobre 2026 : choisissez une date après.'; end if;
  perform _bo_garde_texte(p_libelle);
  insert into temps_donne (profil_id, le, minutes, nature, libelle, source, statut)
  values (auth.uid(), coalesce(p_le, (now() at time zone 'Europe/Paris')::date), p_minutes, p_nature,
          coalesce(nullif(btrim(p_libelle), ''), case p_nature when 'bureau' then 'Réunion du bureau' when 'permanence' then 'Permanence'
                    when 'forum' then 'Préparation du forum' when 'permanence_deces' then 'Permanence décès'
                    when 'cours' then 'Cours ou atelier animé' when 'sortie' then 'Accompagnement de sortie' else 'Autre' end),
          'manuel', 'a_valider')
  returning id into v;
  return v;
end $function$;

create or replace function qui_valide_mes_heures() returns text language sql stable security definer set search_path = public as $f$
  -- (activites) la phrase juste (valideurs : _valideurs_temps ; le secrétariat valide avec bureau_releve.sql)
  select case when exists (select 1 from pole_membres m join pole_membres r on r.pole_id = m.pole_id and r.profil_id <> m.profil_id
                                 and r.fonction in ('responsable','adjoint')
                            where m.profil_id = auth.uid() and m.fonction <> 'jeune_releve')
              then 'La direction de votre pôle, la trésorerie, la présidence ou le secrétariat valide vos heures en un geste. Ils sont prévenus.'
              else 'La trésorerie, la présidence ou le secrétariat valide vos heures en un geste. Ils sont prévenus.' end;
$f$;

-- ============ 9. Inscription d'un enfant : reprise et transport ============
create or replace function preciser_inscription(p_evenement uuid, p_reprise text, p_accord_transport boolean) returns void
language plpgsql security definer set search_path = public as $f$
-- (activites) le titulaire de l'inscription : qui peut reprendre l'enfant ; accord pour qu'il voyage dans la voiture d'un accompagnateur
begin
  update inscriptions set reprise_autorisee = nullif(left(btrim(coalesce(p_reprise, '')), 160), ''), accord_transport = coalesce(p_accord_transport, false)
   where evenement_id = p_evenement and profil_id = auth.uid() and annulee_le is null and auth.uid() is not null;
  if not found then raise exception 'Inscription introuvable.'; end if;
end $f$;

-- ============ 10. Accompagnateurs ============
create or replace function declarer_assurance_vehicule(p_oui boolean) returns void language plpgsql security definer set search_path = public as $f$
-- (activites) « Mon assurance auto couvre les passagers que je transporte » (déclaration sur l'honneur)
begin
  update accompagnateurs set assurance_declaree_le = case when p_oui then now() end, updated_at = now()
   where profil_id = auth.uid() and auth.uid() is not null;
  if not found then raise exception 'Créez d’abord votre profil d’accompagnateur.'; end if;
end $f$;

drop function if exists me_positionner(uuid, boolean, text);
create or replace function public.me_positionner(p_ev uuid, p_vehicule boolean default false, p_message text default null::text, p_transporte boolean default false)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
-- (activites) « je viens en voiture » ≠ « je transporte des enfants » (assurance déclarée ; seuls les enfants dont le parent a donné son accord)
begin
  perform _exiger_membre_adulte();
  if not _majeur_connu(auth.uid()) then
    raise exception 'Pour encadrer une sortie, renseignez d’abord votre date de naissance dans votre fiche : l’encadrement est réservé aux majeurs.';
  end if;
  if not exists(select 1 from accompagnateurs where profil_id = auth.uid() and actif) then
    raise exception 'Indiquez d’abord que vous pouvez accompagner (rubrique Accompagner des sorties).';
  end if;
  if coalesce(p_vehicule, false) and not exists(select 1 from accompagnateurs where profil_id = auth.uid() and permis and vehicule) then
    raise exception 'Pour venir avec votre voiture, déclarez d’abord le permis et le véhicule dans votre profil d’accompagnateur.';
  end if;
  if coalesce(p_transporte, false) and not coalesce(p_vehicule, false) then raise exception 'Pour transporter des enfants, venez avec votre voiture.'; end if;
  if coalesce(p_transporte, false) and not exists(select 1 from accompagnateurs where profil_id = auth.uid() and assurance_declaree_le is not null) then
    raise exception 'Pour transporter des enfants, déclarez d’abord que votre assurance couvre vos passagers (profil d’accompagnateur).';
  end if;
  if not exists(select 1 from evenements where id = p_ev and type = 'sortie' and statut = 'publie' and debut > now()) then
    raise exception 'Cette sortie n’est plus ouverte.';
  end if;
  insert into accompagnements (evenement_id, profil_id, avec_vehicule, message, transporte_enfants)
  values (p_ev, auth.uid(), coalesce(p_vehicule, false), nullif(left(btrim(coalesce(p_message, '')), 300), ''), coalesce(p_transporte, false))
  on conflict (evenement_id, profil_id) do update set statut = case when accompagnements.statut = 'retenu' then 'retenu' else 'volontaire' end,
     avec_vehicule = excluded.avec_vehicule, message = excluded.message, transporte_enfants = excluded.transporte_enfants;
end $function$;
revoke all on function me_positionner(uuid, boolean, text, boolean) from public, anon;
grant execute on function me_positionner(uuid, boolean, text, boolean) to authenticated, service_role;

create or replace function public.me_desister(p_ev uuid) returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
-- (activites) le frais de voiture encore en attente part avec le désistement ; l'organisation est prévenue (trigger)
begin
  update accompagnements set statut = 'desiste' where evenement_id = p_ev and profil_id = auth.uid();
  delete from frais_avances where evenement_id = p_ev and profil_id = auth.uid() and statut in ('en_attente','ticket_demande');
  delete from temps_donne where origine = 'sortie:' || p_ev || ':' || auth.uid() and statut = 'a_valider';
end $function$;

create or replace function public._notif_accompagnement()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
-- (activites) plus de « (2) » pour une même personne ; désistement d'un retenu : prioritaire ; « retenu » donne le rendez-vous
declare e evenements; quand text; lien text; h text := to_char(now(), 'YYYYMMDDHH24MI');
begin
  begin
    select * into e from evenements where id = new.evenement_id;
    quand := e.titre || ', le ' || to_char(e.debut at time zone 'Europe/Paris', 'DD/MM');
    lien := '/admin#pole/' || coalesce(e.pole_id, '') || '/activites/' || e.id;
    if tg_op = 'INSERT' or auth.uid() is null or auth.uid() = new.profil_id then
      if new.statut = 'volontaire' and (tg_op = 'INSERT' or old.statut is distinct from 'volontaire') then
        delete from notifications where type = 'accompagnement.volontaire' and lue_le is null and cle like 'accomp:' || new.id || ':volontaire:%';
        perform notifier(_organisateurs_evenement(e.id), 'accompagnement.volontaire', 'Un accompagnateur se propose',
          nom_affiche(new.profil_id) || ' · ' || quand, lien, 'accomp:' || new.id || ':volontaire:' || h, 1::smallint);
      elsif new.statut = 'desiste' and tg_op = 'UPDATE' and old.statut is distinct from 'desiste' then
        delete from notifications where type = 'accompagnement.volontaire' and lue_le is null and cle like 'accomp:' || new.id || ':volontaire:%';
        perform notifier(_organisateurs_evenement(e.id), case when old.statut = 'retenu' then 'accompagnement.desistement_retenu' else 'accompagnement.desistement' end,
          case when old.statut = 'retenu' then 'Un accompagnateur retenu se désiste' else 'Un accompagnateur se désiste' end,
          nom_affiche(new.profil_id) || ' · ' || quand, lien, 'accomp:' || new.id || ':desiste:' || old.statut || ':' || h,
          (case when old.statut = 'retenu' or e.debut < now() + interval '3 days' then 2 else 1 end)::smallint);
      end if;
    elsif new.statut in ('retenu','pas_retenu') and old.statut is distinct from new.statut then
      perform notifier(array[new.profil_id], 'accompagnement.decision',
        case when new.statut = 'retenu' then 'Vous êtes retenu pour accompagner' else 'Accompagnement : pas cette fois' end,
        quand || case when new.statut = 'retenu' then coalesce('. Rendez-vous : ' || left(e.rendez_vous, 120), '') || '. Contact : ' || coalesce(nom_affiche(e.organisateur_id), 'l’équipe de la sortie') || '.' else '' end,
        '/espace#accompagner', 'accomp:' || new.id || ':' || new.statut || ':' || h, 1::smallint);
    end if;
  exception when others then raise log '_notif_accompagnement : %', sqlerrm;
  end;
  return null;
end $function$;

create or replace function public.fixer_km_accompagnateur(p_ev uuid, p_profil uuid, p_km integer)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
-- (activites) les km validés par l'organisation deviennent un frais « à valider » par la trésorerie, lié à la sortie
declare e evenements; tkm numeric; f frais_avances; mt numeric;
begin
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  if p_profil = auth.uid() then raise exception 'Vos propres kilomètres sont fixés par un autre organisateur de la sortie, ou par la trésorerie.'; end if;
  if p_km is not null and (p_km < 0 or p_km > 1000) then raise exception 'Indiquez des kilomètres entre 0 et 1 000 aller-retour. Au-delà, voyez la trésorerie.'; end if;
  if coalesce(p_km, 0) > 0 and not exists (select 1 from accompagnements
                                            where evenement_id = p_ev and profil_id = p_profil and avec_vehicule and statut = 'retenu') then
    raise exception 'Cet accompagnateur n’est pas retenu avec un véhicule déclaré : pas de kilomètres à rembourser.';
  end if;
  select * into f from frais_avances where evenement_id = p_ev and profil_id = p_profil;
  if f.id is not null and f.statut not in ('en_attente','ticket_demande') then
    raise exception 'Ce frais de voiture est déjà traité par la trésorerie : demandez-lui de le corriger.';
  end if;
  update accompagnements set km = p_km where evenement_id = p_ev and profil_id = p_profil;
  select * into e from evenements where id = p_ev;
  tkm := coalesce(_montant_reglage('accomp_frais_km'), 0);
  mt := round(coalesce(p_km, 0) * tkm, 2);
  if mt <= 0 then
    delete from frais_avances where id = f.id;
    return;
  end if;
  if f.id is null then
    insert into frais_avances (profil_id, le, montant, libelle, nature, pole_id, evenement_id, justificatif)
    values (p_profil, _jour_paris(e.debut), least(mt, 2000), left('Voiture : ' || p_km || ' km' || case when p_km > 400 then ' (à vérifier : plus de 400 km)' else '' end || ' · ' || e.titre, 120), 'transport', e.pole_id, p_ev, null)
    returning * into f;
    perform notifier(array(select id from profils where fonction_bureau in ('tresorier','tresorier_adjoint')), 'finances.frais', 'Un frais à valider',
                     null, '/admin#benevolat', 'frais:' || f.id, 0::smallint, true);
  else
    update frais_avances set montant = least(mt, 2000), libelle = left('Voiture : ' || p_km || ' km' || case when p_km > 400 then ' (à vérifier : plus de 400 km)' else '' end || ' · ' || e.titre, 120) where id = f.id;
  end if;
end $function$;

create or replace function public.accompagnement_sortie(p_ev uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
-- (activites) + disponibles (pas encore positionnés), alerte d'encadrement, transport d'enfants, frais créés
declare e evenements; f record; requis int; ind numeric; net numeric; tkm numeric; lst jsonb; cout numeric; frais numeric; dispo jsonb; nret int;
begin
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  select * into e from evenements where id = p_ev;
  select * into f from _effectifs_sortie(p_ev);
  requis := accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6);
  ind := _indemnite_sortie(e); net := _net_sortie(e); tkm := coalesce(_montant_reglage('accomp_frais_km'), 0);
  select coalesce(jsonb_agg(jsonb_build_object(
           'profil_id', p.id, 'nom', nom_affiche(p.id), 'numero', p.numero_membre, 'telephone', p.telephone,
           'age', _age(p.date_naissance, null), 'statut', a.statut, 'avec_vehicule', a.avec_vehicule, 'message', a.message, 'km', a.km,
           'permis', c.permis, 'vehicule', c.vehicule, 'places', c.places, 'bafa', c.bafa, 'secourisme', c.secourisme,
           'publics', c.publics, 'paiement', c.paiement, 'remarque', c.remarque,
           'transporte_enfants', a.transporte_enfants, 'assurance', c.assurance_declaree_le is not null,
           'frais_statut', (select fa.statut from frais_avances fa where fa.evenement_id = p_ev and fa.profil_id = a.profil_id))
         order by case a.statut when 'retenu' then 0 when 'volontaire' then 1 when 'pas_retenu' then 2 else 3 end, a.created_at), '[]')
    into lst
    from accompagnements a join profils p on p.id = a.profil_id left join accompagnateurs c on c.profil_id = a.profil_id
   where a.evenement_id = p_ev;
  select coalesce(sum(case when c.paiement = 'facture' then ind else 0 end), 0),
         coalesce(sum(case when a.avec_vehicule then round(coalesce(a.km, 0) * tkm, 2) else 0 end), 0), count(*)
    into cout, frais, nret
    from accompagnements a left join accompagnateurs c on c.profil_id = a.profil_id
   where a.evenement_id = p_ev and a.statut = 'retenu';
  select coalesce(jsonb_agg(jsonb_build_object('profil_id', c.profil_id, 'nom', nom_affiche(c.profil_id), 'publics', c.publics,
           'permis', c.permis, 'vehicule', c.vehicule, 'places', c.places, 'bafa', c.bafa, 'secourisme', c.secourisme,
           'sollicite', exists (select 1 from sollicitations s where s.evenement_id = p_ev and s.profil_id = c.profil_id and s.raison = 'accompagner'))
         order by nom_affiche(c.profil_id)), '[]')
    into dispo
    from accompagnateurs c join profils p on p.id = c.profil_id
   where c.actif and p.charte_signee_le is not null and p.decede_le is null and p.efface_le is null
     and not exists (select 1 from accompagnements a where a.evenement_id = p_ev and a.profil_id = c.profil_id);
  return jsonb_build_object('participants', f.total, 'moins6', f.moins6, 'mineurs6', f.mineurs6, 'capacite', e.capacite,
    'requis', requis, 'requis_si_complet', case when e.capacite is not null then accompagnateurs_requis(e.capacite, 0, 0) end,
    'indemnite', ind, 'net', net, 'frais_km', tkm, 'demi_journee', e.fin is not null and e.fin - e.debut < interval '4 hours',
    'cout_prevu', cout + frais, 'cout_indemnites', cout, 'cout_frais', frais, 'liste', lst,
    'disponibles', (select count(*) from accompagnateurs c where c.actif), 'disponibles_liste', dispo,
    'manque', greatest(requis - nret, 0),
    'enfants_sans_accord_transport', (select count(*) from inscriptions i join inscription_personnes ip on ip.inscription_id = i.id
        where i.evenement_id = p_ev and i.annulee_le is null and not i.essai and coalesce(ip.age, 0) < 18 and not i.accord_transport));
end $function$;

create or replace function solliciter_accompagnateurs(p_ev uuid, p_profils uuid[] default null) returns integer
language plpgsql security definer set search_path = public, pg_temp as $f$
-- (activites) l'organisation sollicite les disponibles (ou ceux choisis) d'une SORTIE à venir. Renvoie le nombre de personnes
-- réellement prévenues : celles qui l'ont déjà été (même clé) ne le sont pas deux fois.
declare e evenements; ids uuid[];
begin
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  select * into e from evenements where id = p_ev;
  if e.id is null or e.type <> 'sortie' or e.statut <> 'publie' or e.debut <= now() then raise exception 'On sollicite des accompagnateurs pour une sortie publiée et à venir.'; end if;
  select coalesce(array_agg(c.profil_id), '{}') into ids from accompagnateurs c join profils p on p.id = c.profil_id
   where c.actif and p.charte_signee_le is not null and _profil_actif(c.profil_id)
     and (p_profils is null or c.profil_id = any(p_profils))
     and not exists (select 1 from accompagnements a where a.evenement_id = p_ev and a.profil_id = c.profil_id);
  insert into sollicitations (evenement_id, profil_id, raison) select p_ev, x, 'accompagner' from unnest(ids) x on conflict do nothing;
  return notifier(ids, 'accompagner', 'On cherche des accompagnateurs',
    e.titre || ', ' || to_char(e.debut at time zone 'Europe/Paris', 'DD/MM') || '. Pouvez-vous venir ?', '/espace#accompagner', 'accompagner:' || p_ev, 1::smallint);
end $f$;

create or replace function ecrire_accompagnateurs(p_ev uuid, p_texte text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $f$
-- (activites) un mot de l'organisation aux accompagnateurs retenus et volontaires (écrit par une personne)
declare e evenements; t text := left(btrim(coalesce(p_texte, '')), 300);
begin
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  if char_length(t) < 2 then raise exception 'Écrivez votre message.'; end if;
  perform _bo_garde_texte(t);
  select * into e from evenements where id = p_ev;
  return notifier(array(select profil_id from accompagnements where evenement_id = p_ev and statut in ('retenu','volontaire')),
    'accompagnement.message', 'Sortie ' || left(e.titre, 60) || ' : message de ' || coalesce(_bo_prenom(auth.uid()), 'l’équipe'), t,
    '/espace#accompagner', 'accmsg:' || p_ev || ':' || md5(t), 1::smallint);
end $f$;

-- un accompagnateur qui se déclare (ou reprend) après la publication est sollicité pour les sorties à venir qui manquent de monde
create or replace function _sollicitation_nouvel_accompagnateur() returns trigger language plpgsql security definer set search_path = public as $f$
-- (activites)
begin
  begin
    if new.actif and (tg_op = 'INSERT' or not old.actif) and exists (select 1 from profils p where p.id = new.profil_id and p.charte_signee_le is not null) then
      -- (S1) seulement les sorties (là où l'on peut se positionner) ; la notification est posée directement :
      -- notifier() n'écrit jamais à la personne qui agit, or c'est elle qui vient de créer son profil.
      with nouv as (
        insert into sollicitations (evenement_id, profil_id, raison)
        select e.id, new.profil_id, 'accompagner' from evenements e, lateral _effectifs_sortie(e.id) f
         where e.statut = 'publie' and e.debut > now() and e.type = 'sortie'
           and not exists (select 1 from accompagnements a where a.evenement_id = e.id and a.profil_id = new.profil_id)
           and (select count(*) from accompagnements a where a.evenement_id = e.id and a.statut = 'retenu')
               < accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6)
        on conflict do nothing returning evenement_id)
      insert into notifications (profil_id, type, titre, corps, url, priorite, cle)
      select new.profil_id, 'accompagner', 'On cherche des accompagnateurs',
             left(e.titre || ', ' || to_char(e.debut at time zone 'Europe/Paris', 'DD/MM') || '. Pouvez-vous venir ?', 300), '/espace#accompagner', 1, 'accompagner:' || e.id
        from nouv join evenements e on e.id = nouv.evenement_id
      on conflict (profil_id, cle) do nothing;
    end if;
  exception when others then raise log '_sollicitation_nouvel_accompagnateur : %', sqlerrm;
  end;
  return null;
end $f$;
drop trigger if exists zz_sollicitation_nouvel_accompagnateur on accompagnateurs;
create trigger zz_sollicitation_nouvel_accompagnateur after insert or update of actif on accompagnateurs
  for each row execute function _sollicitation_nouvel_accompagnateur();

-- alerte : les inscrits dépassent l'encadrement retenu (règle > 10 → 2, etc.)
drop trigger if exists zz_alerte_encadrement_personnes on inscription_personnes;
create or replace function _alerte_encadrement_personne() returns trigger language plpgsql security definer set search_path = public as $f$
-- (activites) un enfant ajouté change aussi l'encadrement nécessaire
declare i inscriptions;
begin
  select * into i from inscriptions where id = new.inscription_id;
  if i.id is not null then perform _alerte_encadrement_ligne(i); end if;
  return null;
end $f$;
create or replace function _alerte_encadrement_ligne(i inscriptions) returns void language plpgsql security definer set search_path = public as $f$
-- (activites)
declare e evenements; f record; requis int; nret int;
begin
  if i.essai then return; end if;
  select * into e from evenements where id = i.evenement_id;
  if e.id is null or e.type <> 'sortie' or e.statut <> 'publie' or e.debut < now() then return; end if;
  select * into f from _effectifs_sortie(e.id);
  requis := accompagnateurs_requis(greatest(f.total, 1), f.moins6, f.mineurs6);
  select count(*) into nret from accompagnements a where a.evenement_id = e.id and a.statut = 'retenu';
  if nret < requis and requis > 1 then
    perform notifier(_organisateurs_evenement(e.id), 'accompagnement.manque', 'Il manque des accompagnateurs',
      f.total || ' inscrits à ' || left(e.titre, 60) || ' : ' || requis || ' accompagnateurs nécessaires, ' || nret || ' retenu' || case when nret > 1 then 's' else '' end || '.',
      '/admin#pole/' || coalesce(e.pole_id, '') || '/activites/' || e.id, 'encadrement:' || e.id || ':' || requis, 2::smallint);
  end if;
exception when others then raise log '_alerte_encadrement_ligne : %', sqlerrm;
end $f$;
create or replace function _alerte_encadrement() returns trigger language plpgsql security definer set search_path = public as $f$
-- (activites)
begin
  perform _alerte_encadrement_ligne(new);
  return null;
end $f$;
create trigger zz_alerte_encadrement_personnes after insert on inscription_personnes
  for each row execute function _alerte_encadrement_personne();
drop trigger if exists zz_alerte_encadrement on inscriptions;
create trigger zz_alerte_encadrement after insert or update of nb_personnes, annulee_le on inscriptions
  for each row execute function _alerte_encadrement();


-- ============ 12. Justificatif de frais : chacun dépose le sien (P40-2, P77) ============
-- La règle justif_depot (trésorerie, membres de pôle) refusait la photo à toute bénévole sans pôle. Ajout : tout membre de
-- l'équipe (est_equipe_bo, comme declarer_frais) dépose dans SON dossier frais ; la lecture reste justif_lecture (lui + finances).
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') and to_regclass('storage.objects') is not null then
    execute 'drop policy if exists justif_depot_frais_soi on storage.objects';
    execute $p$create policy justif_depot_frais_soi on storage.objects for insert to authenticated
      with check (bucket_id = 'justificatifs' and name like ((select auth.uid())::text || '/frais/%') and name !~ '\.\.'
                  and name ~* '\.(jpe?g|png|webp|pdf)$' and est_equipe_bo() and not est_mineur((select auth.uid()))
                  -- (R-A5) le type déclaré doit correspondre à l'extension (servi tel quel : un « .PDF » en text/html est refusé)
                  and (metadata->>'mimetype' is null
                       or (name ~* '\.pdf$' and metadata->>'mimetype' = 'application/pdf')
                       or (name ~* '\.(jpe?g|png|webp)$' and metadata->>'mimetype' ~* '^image/(jpeg|png|webp)$')))$p$;
  end if;
end $$;

-- ============ 13. Heures à valider : les valideurs sont prévenus, puis relancés chaque semaine (P40-3) ============
create or replace function _valideurs_temps(p_profil uuid) returns uuid[] language sql stable security definer set search_path = public as $f$
  -- (activites) trésorerie, présidence, secrétariat (ouvert par bureau_releve), direction des pôles de la personne ; jamais elle-même
  select coalesce(array_agg(distinct x) filter (where x is not null and x <> p_profil), '{}') from (
    select id as x from profils where fonction_bureau in ('tresorier','tresorier_adjoint','president','vice_president','secretaire','secretaire_adjoint')
       and statut is distinct from 'suspendue' and sortie_le is null and decede_le is null and efface_le is null
    union all
    select r.profil_id from pole_membres m join pole_membres r on r.pole_id = m.pole_id and r.fonction in ('responsable','adjoint')
     where m.profil_id = p_profil) t;
$f$;

create or replace function _notif_heures_a_valider() returns trigger language plpgsql security definer set search_path = public as $f$
-- (activites) une notification par ligne ; les lignes d'un même jour se regroupent (« Des heures à valider (3) »). Pas de montant.
begin
  begin
    if new.statut = 'a_valider' then
      perform notifier(_valideurs_temps(new.profil_id), 'benevolat.heures', 'Des heures à valider',
        coalesce(_bo_prenom(new.profil_id), 'Un bénévole') || ' : ' || (new.minutes / 60) || ' h' || case when new.minutes % 60 > 0 then ' ' || lpad((new.minutes % 60)::text, 2, '0') else '' end
          || ', ' || coalesce(new.libelle, new.nature) || '.', '/admin#benevolat', 'heures:' || new.id, 1::smallint);
    end if;
  exception when others then raise log '_notif_heures_a_valider : %', sqlerrm;
  end;
  return null;
end $f$;
drop trigger if exists zz_notif_heures_a_valider on temps_donne;
create trigger zz_notif_heures_a_valider after insert on temps_donne for each row execute function _notif_heures_a_valider();

create or replace function relancer_heures_a_valider() returns integer language plpgsql security definer set search_path = public as $f$
-- (activites) chaque lundi : à chaque valideur, le nombre d'heures qui attendent depuis plus de 3 jours (une notification par semaine)
declare v record; n int := 0;
begin
  for v in
    select u as valideur, count(*) as lignes from temps_donne t, lateral unnest(_valideurs_temps(t.profil_id)) u
     where t.statut = 'a_valider' and t.cree_le < now() - interval '3 days' group by u
  loop
    n := n + notifier(array[v.valideur], 'benevolat.heures_relance', 'Rappel : des heures attendent votre validation',
      v.lignes || ' ligne' || case when v.lignes > 1 then 's' else '' end || ' d’heures en attente depuis plus de 3 jours.', '/admin#benevolat',
      'heures-relance:' || to_char(now() at time zone 'Europe/Paris', 'IYYY-IW'), 1::smallint);
  end loop;
  return n;
end $f$;
revoke all on function relancer_heures_a_valider() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') and to_regprocedure('cron.schedule(text,text,text)') is not null
     and not exists (select 1 from cron.job where jobname = 'dk-heures-a-valider') then
    perform cron.schedule('dk-heures-a-valider', '11 7,8 * * 1',
      $c$select public.relancer_heures_a_valider() where extract(hour from now() at time zone 'Europe/Paris') = 9$c$);
  end if;
end $$;

-- ============ 14. Un seul parcours pour inscrire un enfant (P16, vague 5) ============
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
  -- (activites) P16 : l'Agenda n'inscrit plus le parent à la place de l'enfant. Hors du parcours complet (fiche de l'activité,
  -- qui contrôle l'âge de chaque personne), une activité d'enfants renvoie vers « Inscrire un enfant » ; sinon l'âge du membre est contrôlé.
  if ev.id is not null and coalesce(current_setting('dk.insc_complet', true), '') <> '1' then
    if ev.age_max is not null and ev.age_max < 18 then
      raise exception 'Cette activité est pour les enfants de % à % ans : inscrivez votre enfant depuis la fiche de l’activité (« Inscrire un enfant »).',
        coalesce(ev.age_min, 0), ev.age_max using hint = 'dk_enfant';
    end if;
    if exists (select 1 from profils p where p.id = auth.uid() and p.date_naissance is not null
                and ((ev.age_min is not null and _age(p.date_naissance, null) < ev.age_min) or (ev.age_max is not null and _age(p.date_naissance, null) > ev.age_max))) then
      raise exception 'Cette activité est pour les % à % ans.', coalesce(ev.age_min, 0), coalesce(ev.age_max, 99) using hint = 'dk_age';
    end if;
  end if;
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
  -- (activites, S5) une activité avec une tranche d'âge : l'âge de chaque personne est exigé (fiche de la famille ou âge saisi),
  -- et une activité d'enfants n'accepte pas un adulte seul.
  if ev.age_min is not null or ev.age_max is not null then
    if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_personnes) = 'array' then p_personnes else '[]'::jsonb end) x
                where coalesce(btrim(x->>'prenom'), '') <> '' and coalesce(x->>'age', '') !~ '^\d{1,3}$'
                  and not exists (select 1 from personnes q where (x->>'personne_id') ~ '^[0-9a-f-]{36}$' and q.id = (x->>'personne_id')::uuid
                                   and gere_personne(q.id) and _age(q.date_naissance, q.annee_naissance) is not null)) then
      raise exception 'Indiquez l’âge de chaque personne : cette activité est pour les % à % ans.', coalesce(ev.age_min, 0), coalesce(ev.age_max, 99);
    end if;
    if ev.age_max is not null and ev.age_max < 18 and not exists (
         select 1 from jsonb_array_elements(case when jsonb_typeof(p_personnes) = 'array' then p_personnes else '[]'::jsonb end) x
          where coalesce(btrim(x->>'prenom'), '') <> ''
            and coalesce((select _age(q.date_naissance, q.annee_naissance) from personnes q
                           where (x->>'personne_id') ~ '^[0-9a-f-]{36}$' and q.id = (x->>'personne_id')::uuid and gere_personne(q.id)),
                         case when x->>'age' ~ '^\d{1,3}$' then (x->>'age')::int end) < 18) then
      raise exception 'Cette activité est pour les enfants de % à % ans : ajoutez au moins un enfant.', coalesce(ev.age_min, 0), ev.age_max;
    end if;
  end if;
  perform set_config('dk.insc_complet', '1', true);   -- (activites) l'âge de chacun est contrôlé ci-dessus
  r := inscrire_activite(p_evenement, greatest(1, (case when coalesce(p_participe, true) then 1 else 0 end) + n), p_urgence_nom, p_urgence_tel, null);
  perform set_config('dk.insc_complet', '', true);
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

-- ============ 15. « Écrire à l'animateur » (P16) : les inscrits voient à qui écrire (prénom seulement) ============
create or replace function animateurs_activite(p_ev uuid) returns table(profil_id uuid, nom text, role text)
language sql stable security definer set search_path = public as $f$
  -- (activites) pour un inscrit (ou l'organisation) : les intervenants, sinon l'organisatrice. La messagerie garde ses règles (mineurs).
  select x.profil_id, nom_affiche(x.profil_id), 'intervenant' from evenement_intervenants x
   where x.evenement_id = p_ev and _profil_actif(x.profil_id) and (exists (select 1 from inscriptions i where i.evenement_id = p_ev and i.profil_id = auth.uid() and i.annulee_le is null)
                                    or peut_gerer_evenement(p_ev))
  union all
  select e.organisateur_id, nom_affiche(e.organisateur_id), 'organisateur' from evenements e
   where e.id = p_ev and e.organisateur_id is not null
     and exists (select 1 from inscriptions i where i.evenement_id = p_ev and i.profil_id = auth.uid() and i.annulee_le is null);
$f$;

-- ============ 16. Accompagnateurs : on ne se retient pas soi-même (S6) ============
CREATE OR REPLACE FUNCTION public.decider_accompagnateur(p_ev uuid, p_profil uuid, p_statut text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (activites) S6 : personne ne se retient soi-même : un autre organisateur décide
begin
  if p_statut = 'retenu' and p_profil = auth.uid() then
    raise exception 'Vous ne pouvez pas vous retenir vous-même : un autre organisateur de la sortie le fait.';
  end if;
  if not peut_gerer_evenement(p_ev) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  if p_statut not in ('retenu','pas_retenu','volontaire') then raise exception 'Décision inconnue.'; end if;
  if p_statut = 'retenu' and not _majeur_connu(p_profil) then
    raise exception 'Cette personne n’a pas de date de naissance (ou n’est pas majeure) : elle ne peut pas être retenue pour encadrer.';
  end if;
  update accompagnements set statut = p_statut, decide_par = auth.uid(), decide_le = now()
   where evenement_id = p_ev and profil_id = p_profil and statut <> 'desiste';
  if not found then raise exception 'Cette personne ne s’est pas positionnée (ou s’est désistée).'; end if;
end $function$;

-- (S1, nettoyage) l'ancien déclencheur sollicitait aussi pour des cours et ateliers d'enfants, où l'on ne peut pas se positionner :
-- ces sollicitations « accompagner » hors sortie, jamais vues, sont retirées (rejouable ; rien d'autre n'est touché).
delete from sollicitations s using evenements e
 where e.id = s.evenement_id and s.raison = 'accompagner' and e.type <> 'sortie' and s.vue_le is null;

-- ============ 17. « Je veux aider » : proposer d'intervenir (30/12, demande du coordinateur) ============
-- Un membre majeur propose d'animer quelque chose (quoi, pour qui, quand, bénévole ou rémunéré, son expérience en quelques lignes).
-- La proposition arrive à la direction du pôle choisi (Ma journée) ; sans direction en place, à la présidence. La direction accepte
-- ou décline avec un mot ; acceptée, la personne devient intervenant (profils.intervenant) et peut être désignée sur une activité
-- (definir_intervenants). Aucun papier ni casier n'est demandé, ni ici ni ensuite. Pas d'accès direct à la table : fonctions seulement.
create table if not exists propositions_intervention (
  id uuid primary key default gen_random_uuid(),
  profil_id uuid not null references profils(id) on delete cascade,
  pole_id text not null references poles(id),
  quoi text not null check (char_length(quoi) between 3 and 300),
  public text not null check (char_length(public) between 2 and 160),
  quand text not null check (char_length(quand) between 2 and 160),
  mode text not null check (mode in ('benevole','remunere')),
  experience text check (char_length(experience) <= 600),
  statut text not null default 'en_attente' check (statut in ('en_attente','acceptee','declinee','retiree')),
  mot text check (char_length(mot) <= 300),
  decide_par uuid references profils(id) on delete set null,
  decide_le timestamptz,
  cree_le timestamptz not null default now());
create unique index if not exists propositions_intervention_une_par_pole on propositions_intervention (profil_id, pole_id) where statut = 'en_attente';
create index if not exists propositions_intervention_pole on propositions_intervention (pole_id) where statut = 'en_attente';
alter table propositions_intervention enable row level security;
revoke all on propositions_intervention from public, anon, authenticated;

drop function if exists _peut_decider_proposition(text);
create or replace function _peut_decider_proposition(p_pole text, p_auteur uuid) returns boolean language sql stable security definer set search_path = public as $f$
  -- (activites) la direction du pôle (jamais l'auteur de la proposition) ; si le pôle n'a pas d'autre direction en place que
  -- l'auteur (R-A2), la présidence. Un adjoint décide seulement pour son pôle (dirige_le_pole).
  select auth.uid() is not null and _profil_actif(auth.uid()) and auth.uid() is distinct from p_auteur and (dirige_le_pole(p_pole)
      or (est_direction_bureau() and not exists (select 1 from pole_membres m where m.pole_id = p_pole and m.fonction in ('responsable','adjoint')
                                                   and _profil_actif(m.profil_id) and m.profil_id is distinct from p_auteur)));
$f$;

create or replace function _proposition_texte(t text, n int, champ text, obligatoire boolean) returns text
language plpgsql stable security definer set search_path = public as $f$
-- (activites) texte propre : sans numéro, e-mail, lien, mot blessant, ni sujet qu'on ne note jamais (casier, santé…)
declare v text := nullif(btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g')), ''); raison text;
begin
  if v is null then
    if obligatoire then raise exception 'Indiquez %.', champ; end if;
    return null;
  end if;
  if char_length(v) > n then raise exception '% : % caractères au plus.', initcap(champ), n; end if;
  -- (R-A4) coordonnées déguisées : chiffres séparés par des virgules, tirets bas…, numéro en lettres, « arobase … point com », domaines
  if exists (select 1 from regexp_matches(regexp_replace(v, '[\s.,;:_/\\()+*#-]', '', 'g'), '\d{9,}', 'g') m
              where m[1] !~ '^((19|20)\d\d)+$')   -- des années à la suite (2012-2016, 2018) ne sont pas un numéro
     or (select count(*) from regexp_matches(lower(v), '\m(z[ée]ro|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|trente|quarante|cinquante|soixante|cent)\M', 'g')) >= 8 then
    raise exception 'Pas de numéro (même écrit autrement) : on vous répond dans l’application.'; end if;
  if lower(v) ~ '(arr?obase|\(at\)|\[at\]|\mpoint\s+(com|fr|net|org|sn)\M|@\s*\w)'
     or lower(v) ~ '[a-z0-9-]\.(com|fr|net|org|io|sn|be|ch|info|me|co|tv|app)\M' or lower(v) ~ '[a-z0-9]\s+\.\s*(com|net|org)\M' then
    raise exception 'Pas d’adresse e-mail, de compte ni de lien : on vous répond dans l’application.'; end if;
  raison := _org_texte_refus(v);
  if raison is not null then raise exception '%', replace(raison, 'une présentation', 'une proposition'); end if;
  perform _bo_garde_texte(v);
  return v;
end $f$;

create or replace function proposer_intervenir(p_pole text, p_quoi text, p_public text, p_quand text, p_mode text, p_experience text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $f$
-- (activites) « Proposer d'intervenir » : majeurs seulement ; une proposition en attente par pôle, trois en tout
declare moi uuid := auth.uid(); v uuid; v_quoi text; dest uuid[]; v_pole text;
begin
  if moi is null then raise exception 'Connectez-vous pour proposer d’intervenir.'; end if;
  if not exists (select 1 from profils where id = moi and charte_signee_le is not null) or not _profil_actif(moi) then
    raise exception 'Réservé aux membres de la maison (charte signée, compte actif).'; end if;
  if not _majeur_connu(moi) then raise exception 'Proposer d’intervenir est réservé aux membres majeurs.'; end if;
  select nom into v_pole from poles where id = p_pole and coalesce(actif, true);
  if v_pole is null then raise exception 'Choisissez le pôle qui recevra votre proposition.'; end if;
  if coalesce(p_mode, '') not in ('benevole','remunere') then raise exception 'Dites si vous intervenez bénévolement ou contre rémunération.'; end if;
  v_quoi := _proposition_texte(p_quoi, 300, 'ce que vous proposez', true);
  if char_length(v_quoi) < 3 then raise exception 'Dites en quelques mots ce que vous proposez.'; end if;
  if exists (select 1 from propositions_intervention where profil_id = moi and pole_id = p_pole and statut = 'en_attente') then
    raise exception 'Votre proposition au pôle % attend déjà une réponse.', v_pole; end if;
  if (select count(*) from propositions_intervention where profil_id = moi and statut = 'en_attente') >= 3 then
    raise exception 'Vous avez déjà trois propositions qui attendent une réponse.'; end if;
  insert into propositions_intervention (profil_id, pole_id, quoi, public, quand, mode, experience)
  values (moi, p_pole, v_quoi, _proposition_texte(p_public, 160, 'pour qui (public, âge)', true),
          _proposition_texte(p_quand, 160, 'quand vous êtes disponible', true), p_mode, _proposition_texte(p_experience, 600, 'votre expérience', false))
  returning id into v;
  dest := array(select x from unnest(_direction_pole(p_pole)) x where _profil_actif(x) and x <> moi);
  if cardinality(dest) = 0 then
    dest := array(select id from profils where fonction_bureau in ('president','vice_president') and _profil_actif(id) and id <> moi);
  end if;
  perform notifier(dest, 'activite.proposition', 'Proposition d’intervenir : ' || v_pole,
    -- (R-A7) une adresse par proposition : deux propositions ne se fondent jamais en « (2) » dans la cloche
    left(nom_affiche(moi) || ' propose : ' || v_quoi, 300), '/admin?proposition=' || v, 'proposition:' || v, 1::smallint);
  return v;
end $f$;

create or replace function mes_propositions_intervention()
returns table(id uuid, pole_id text, pole text, quoi text, public text, quand text, mode text, statut text, mot text, cree_le timestamptz, decide_le timestamptz)
language sql stable security definer set search_path = public as $f$
  -- (activites) mes propositions et leur réponse
  select x.id, x.pole_id, p.nom, x.quoi, x.public, x.quand, x.mode, x.statut, x.mot, x.cree_le, x.decide_le
    from propositions_intervention x join poles p on p.id = x.pole_id
   where x.profil_id = auth.uid() and x.statut <> 'retiree' order by x.cree_le desc limit 20;
$f$;

create or replace function retirer_ma_proposition(p_id uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $f$
-- (activites) je retire ma proposition tant qu'elle attend
begin
  update propositions_intervention set statut = 'retiree', decide_le = now() where id = p_id and profil_id = auth.uid() and statut = 'en_attente';
  if not found then raise exception 'Cette proposition n’attend plus de réponse.'; end if;
  delete from notifications where (cle = 'proposition:' || p_id or ('proposition:' || p_id) = any(coalesce(cles_fusionnees, '{}'))) and lue_le is null;
end $f$;

create or replace function propositions_a_decider()
returns table(id uuid, profil_id uuid, nom text, pole_id text, pole text, quoi text, public text, quand text, mode text, experience text, cree_le timestamptz)
language sql stable security definer set search_path = public as $f$
  -- (activites) ce qui attend ma réponse (direction du pôle) : jamais ma propre proposition
  select x.id, x.profil_id, nom_affiche(x.profil_id), x.pole_id, p.nom, x.quoi, x.public, x.quand, x.mode, x.experience, x.cree_le
    from propositions_intervention x join poles p on p.id = x.pole_id
   where x.statut = 'en_attente' and x.profil_id <> auth.uid() and _peut_decider_proposition(x.pole_id, x.profil_id)
   order by x.cree_le;
$f$;

create or replace function decider_proposition_intervention(p_id uuid, p_accepter boolean, p_mot text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $f$
-- (activites) la direction du pôle accepte ou décline, avec un mot. (R-A3, décision du coordinateur) Acceptée, la personne devient
-- « intervenante du pôle X » : proposée et désignable sur les activités de CE pôle (intervenants_proposes), l'appel et les bilans
-- dans Moi › Espace bénévole. Elle n'a PAS le drapeau général profils.intervenant (ni le back-office) : seul le gouvernement le pose.
declare x propositions_intervention; v_mot text; v_pole text;
begin
  select * into x from propositions_intervention where id = p_id for update;
  if x.id is null or not _peut_decider_proposition(x.pole_id, x.profil_id) then raise exception 'Réservé à la direction du pôle concerné.'; end if;
  if x.profil_id = auth.uid() then raise exception 'Une autre personne de la direction répond à votre propre proposition.'; end if;
  if x.statut <> 'en_attente' then raise exception 'Cette proposition a déjà reçu une réponse.'; end if;
  if p_accepter is null then raise exception 'Acceptez ou déclinez.'; end if;
  v_mot := _proposition_texte(p_mot, 300, 'un mot pour la personne', not p_accepter);
  select nom into v_pole from poles where id = x.pole_id;
  if p_accepter then
    if not _majeur_connu(x.profil_id) or not _profil_actif(x.profil_id) then
      raise exception '% ne peut pas être intervenant (compte suspendu, ou majeur non confirmé dans sa fiche).', nom_affiche(x.profil_id); end if;
  end if;
  update propositions_intervention set statut = case when p_accepter then 'acceptee' else 'declinee' end, mot = v_mot,
         decide_par = auth.uid(), decide_le = now() where id = p_id;
  delete from notifications where (cle = 'proposition:' || p_id or ('proposition:' || p_id) = any(coalesce(cles_fusionnees, '{}'))) and lue_le is null;
  perform notifier(array[x.profil_id], 'engagement.proposition',
    case when p_accepter then 'Votre proposition est acceptée : ' || v_pole else 'Votre proposition d’intervenir : ' || v_pole end,
    left(case when p_accepter then 'Vous êtes intervenant du pôle ' || v_pole || '. Quand une de ses activités vous est confiée, l’appel et les bilans se font dans Moi › Espace bénévole.'
              else 'Le pôle ' || v_pole || ' ne donne pas suite pour le moment.' end
         || coalesce(' « ' || v_mot || ' » (' || nom_affiche(auth.uid()) || ')', ''), 300),
    '/espace#moi/aider', 'proposition-reponse:' || p_id, 1::smallint);
end $f$;

create or replace function intervenants_proposes(p_ev uuid) returns table(profil_id uuid, nom text, quoi text, public text, quand text)
language sql stable security definer set search_path = public as $f$
  -- (activites) « Qui anime » : les intervenants acceptés par le pôle de l'activité, proposés en premier (désignables d'un toucher)
  select distinct on (x.profil_id) x.profil_id, nom_affiche(x.profil_id), x.quoi, x.public, x.quand
    from propositions_intervention x join evenements e on e.id = p_ev and e.pole_id = x.pole_id
   where x.statut = 'acceptee' and peut_gerer_evenement(p_ev) and _profil_actif(x.profil_id) and _majeur_connu(x.profil_id)
   order by x.profil_id, x.decide_le desc;
$f$;

do $$ declare s text; begin
  foreach s in array array['_peut_decider_proposition(text,uuid)','intervenants_proposes(uuid)','_proposition_texte(text,integer,text,boolean)',
     'proposer_intervenir(text,text,text,text,text,text)','mes_propositions_intervention()','retirer_ma_proposition(uuid)',
     'propositions_a_decider()','decider_proposition_intervention(uuid,boolean,text)'] loop
    execute format('revoke all on function %s from public, anon', s);
    if s not like '\_%' then execute format('grant execute on function %s to authenticated, service_role', s);
    else execute format('revoke all on function %s from authenticated', s); end if;
  end loop;
end $$;

-- ============ 11. Droits des nouvelles fonctions ============
do $$ declare s text; begin
  foreach s in array array['est_intervenant_de(uuid)','_est_seance(uuid,timestamptz)','_jour_paris(timestamptz)','_accompagnateur_retenu(uuid)',
     '_peut_appel(uuid,timestamptz)','definir_intervenants(uuid,uuid[])','intervenants_evenement(uuid)','valider_appel(uuid,timestamptz,jsonb)',
     'accompagnateurs_du_jour(uuid,timestamptz)','pointer_accompagnateur(uuid,timestamptz,uuid,boolean)','mes_seances_a_animer()','mes_roles_activites()',
     'bilans_a_ecrire(uuid,date)','ecrire_bilan_mois(uuid,uuid,date,text,text,text)','mes_bilans_enfants()','qui_valide_mes_heures()',
     'preciser_inscription(uuid,text,boolean)','declarer_assurance_vehicule(boolean)','solliciter_accompagnateurs(uuid,uuid[])',
     'ecrire_accompagnateurs(uuid,text)','_sollicitation_nouvel_accompagnateur()','_alerte_encadrement()','_alerte_encadrement_personne()',
     '_alerte_encadrement_ligne(inscriptions)','_valideurs_temps(uuid)','_notif_heures_a_valider()','animateurs_activite(uuid)'] loop
    execute format('revoke all on function %s from public, anon', s);
    if s not like '\_%' then execute format('grant execute on function %s to authenticated, service_role', s);
    else execute format('revoke all on function %s from authenticated', s); end if;
  end loop;
end $$;
-- est_intervenant_de sert aux règles RLS (evenement_intervenants) : appelée par authenticated
grant execute on function est_intervenant_de(uuid) to authenticated;

commit;
