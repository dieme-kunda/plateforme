-- =====================================================================================================
-- V8 · LOT L2 — Demandes et pôles (back-office L2a + côté famille L2b)                    27/12/2026
-- =====================================================================================================
-- À appliquer APRÈS v8_urgences.sql, v8_L0_socle.sql (et, en production, après L1 et L4 : C.3 du plan).
-- Rejouable : chaque objet est créé « if not exists », « create or replace », ou supprimé puis recréé
-- quand sa signature change (droits remis à l'identique à la fin de la section).
-- Sources : V8-poles.md §4, V8-demandes-familles.md §4, V8-aines-accessibilite.md §4.2 (service rappel,
-- santé par un aidant), V8-bureau.md A2, v8_cas_limites.sql §10, arbitrages C.0 du plan.
-- Rien de ce fichier ne crée les rassemblements du deuil (« Je serai présent », registre) : lot culture.
--
--  §1  Jours fériés 2027 et délais en heures ouvrées (_jour_ouvre, _ajouter_heures_ouvrees, _echeance_etape, _delai_etape)
--  §2  Colonnes et tables nouvelles (taches_famille.reponse, parcours.solution_famille, relu_par, profils.accueilli_*,
--      suivi_referents.sante_partagee, permanence_appels, service « rappel »)
--  §3  Permanence décès (réglage, lecture, modification, contact, appel noté)
--  §4  Parcours : _initialiser_parcours, _famille_a_agi, appliquer_actions fusionnée, zz_parcours_message_equipe,
--      _ajuster_statut_parcours, _notif_demande_maj (pas de doublon), prochaine_etape
--  §5  reorienter_demande (nouveau parcours, échéance remise à zéro, famille prévenue, refus vers un pôle vide)
--  §6  Contenus : marquer_revu (active les actions liées), relire_parcours, regler_delai, modifier_contenu
--  §7  Réponses préparées : _valeurs_demande (blocs), _remplir (filet), reponses_preparees ; données des modèles (B4)
--  §8  Pièces : _piece_recue (la tâche « Envoyer : … » suit le fichier) ; repondre_tache
--  §9  _demandes_controle fusionnée (cas limites §10 + pour_qui + deuil + santé par un aidant)
--  §10 Notifications à la création (permanence décès, pôle vide) ; suivi_demande (échéance réelle)
--  §11 À traiter : mes_a_traiter (pôles §8 + bureau A2 + permanence), marquer_accueilli, mes_a_traiter_parcours (silence)
--  §12 Relances : destinataires_pole, relancer_dossiers (pôle vide : 1 alerte par jour), relancer_deuils (nuit permise),
--      tâche dk-relances-deuil
--  §13 Guides et étapes : CAF (photo, date limite), deuil (accord, titres), notes de délai
--  §14 Lien avec le lot culture : rassemblement_de_demande (lecture seule, sans erreur si la table n'existe pas)
--  §15 Droits
--  §16 « À trier » : ressources et offres en lot, mise en avant sur l'accueil (a_trier, trier_a_trier, mettre_en_avant, mises_en_avant)
-- =====================================================================================================

begin;

-- §1 Jours fériés et heures ouvrées -------------------------------------------------------------------
create table if not exists public.jours_feries (jour date primary key, libelle text not null);
alter table public.jours_feries enable row level security;
drop policy if exists r_jours_feries on public.jours_feries;
create policy r_jours_feries on public.jours_feries for select to authenticated using (true);
insert into public.jours_feries (jour, libelle) values
  ('2027-01-01', 'Jour de l’an'), ('2027-03-29', 'Lundi de Pâques'), ('2027-05-01', 'Fête du travail'),
  ('2027-05-06', 'Ascension'), ('2027-05-08', 'Victoire 1945'), ('2027-05-17', 'Lundi de Pentecôte'),
  ('2027-07-14', 'Fête nationale'), ('2027-08-15', 'Assomption'), ('2027-11-01', 'Toussaint'),
  ('2027-11-11', 'Armistice 1918'), ('2027-12-25', 'Noël'), ('2028-01-01', 'Jour de l’an')
on conflict (jour) do nothing;

-- Jour ouvré : lundi à samedi, hors jour férié
create or replace function public._jour_ouvre(p date) returns boolean
language sql stable set search_path = public as $$
  select extract(isodow from p) <> 7 and not exists (select 1 from jours_feries f where f.jour = p);
$$;

-- « 48 h ouvrées » = deux jours ouvrés : on compte les heures en sautant les dimanches et les jours fériés ;
-- une échéance qui tombe hors de 9 h – 19 h (heure de Paris) passe au début du jour ouvré suivant (9 h).
create or replace function public._ajouter_heures_ouvrees(p_depart timestamptz, p_heures numeric) returns timestamptz
language plpgsql stable set search_path = public as $$
declare t timestamp := p_depart at time zone 'Europe/Paris'; reste interval; fin timestamp; n int := 0;
begin
  if p_depart is null then return null; end if;
  if p_heures is null or p_heures <= 0 then return p_depart; end if;
  reste := make_interval(secs => least(p_heures, 24 * 60) * 3600);
  while not _jour_ouvre(t::date) and n < 40 loop t := (t::date + 1) + time '09:00'; n := n + 1; end loop;
  loop
    fin := (t::date + 1)::timestamp;
    exit when t + reste <= fin;
    reste := reste - (fin - t); t := fin; n := 0;
    while not _jour_ouvre(t::date) and n < 40 loop t := t + interval '1 day'; n := n + 1; end loop;
  end loop;
  t := t + reste;
  if t::time > time '19:00' then t := (t::date + 1) + time '09:00';
  elsif t::time < time '09:00' then t := t::date + time '09:00'; end if;
  n := 0;
  while not _jour_ouvre(t::date) and n < 40 loop t := (t::date + 1) + time '09:00'; n := n + 1; end loop;
  return t at time zone 'Europe/Paris';
end $$;

-- Échéance d'une étape : en heures calendaires si urgent (la vie n'attend pas), en heures ouvrées sinon
create or replace function public._echeance_etape(p_parcours text, p_ordre smallint, p_urgente boolean, p_depart timestamptz default now())
returns timestamptz language sql stable security definer set search_path = public as $$
  select case when coalesce(p_urgente, false)
              then coalesce(p_depart, now()) + make_interval(hours => h)
              else _ajouter_heures_ouvrees(coalesce(p_depart, now()), h) end
    from (select coalesce((select case when coalesce(p_urgente, false) then e.delai_urgent_heures else e.delai_heures end
                             from parcours_etapes e where e.parcours_cle = p_parcours and e.ordre = p_ordre), 48) as h) x;
$$;

-- Même signature qu'avant (relancer_dossiers, anciens appels) : le délai compté à partir de maintenant
create or replace function public._delai_etape(p_parcours text, p_ordre smallint, p_urgente boolean) returns interval
language sql stable security definer set search_path = public as $$
  select _echeance_etape(p_parcours, p_ordre, p_urgente, now()) - now();
$$;

-- §2 Colonnes et tables nouvelles ---------------------------------------------------------------------
alter table public.taches_famille add column if not exists reponse text check (char_length(reponse) <= 1000);
alter table public.taches_famille add column if not exists repondu_le timestamptz;
alter table public.parcours add column if not exists solution_famille text check (char_length(solution_famille) <= 500);
alter table public.parcours add column if not exists relu_par uuid references public.profils(id) on delete set null;
alter table public.parcours add column if not exists relu_le timestamptz;
-- Bureau A2 : « accueilli » ferme la ligne du nouvel inscrit (lu seulement par mes_a_traiter)
alter table public.profils add column if not exists accueilli_le timestamptz;
alter table public.profils add column if not exists accueilli_par uuid references public.profils(id) on delete set null;
-- D27 : l'aidant ne suit la santé que si la personne l'a permis (même colonne que le lot L10, décochée par défaut)
alter table public.suivi_referents add column if not exists sante_partagee boolean not null default false;

-- Appels de la permanence décès (aucun accès direct : RPC seulement)
create table if not exists public.permanence_appels (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references public.demandes(id) on delete cascade,
  profil_id uuid references public.profils(id) on delete set null,
  joint boolean not null default true,
  note text check (char_length(note) <= 280),
  appele_le timestamptz not null default now());
create index if not exists permanence_appels_demande on public.permanence_appels(demande_id);
alter table public.permanence_appels enable row level security;

-- Service « Être rappelé » (aînés) : arrive au pôle Solidarité, non confidentiel ; caché des tuiles par le front
insert into public.services (id, nom, description, pole_id, confidentiel, ordre)
values ('rappel', 'Être rappelé', 'Une personne de la maison vous appelle et fait la demande avec vous', 'solidarite', false, 99)
on conflict (id) do nothing;

-- §3 Permanence décès --------------------------------------------------------------------------------
-- Réglage : « titulaire,suppléant » (identifiants de profils). Décision du président (27/12) : le président titulaire,
-- Niandine Diémé suppléante. Lu seulement par les fonctions ci-dessous (la règle de lecture publique l'exclut).
insert into public.reglages (cle, valeur, libelle)
values ('permanence_deces', 'd321ba4d-9308-432f-a59d-3d13aae29560,0ffc4722-79fa-41e9-9704-823b8372434d',
        'Permanence décès : titulaire puis suppléant (prévenus pour un deuil urgent, même la nuit)')
on conflict (cle) do nothing;

drop policy if exists r_reglages on public.reglages;
create policy r_reglages on public.reglages for select using (cle <> all (array['iban_dk', 'bic_dk', 'permanence_deces']));

-- Les personnes de la permanence, dans l'ordre (titulaire, suppléant), seulement des comptes qui existent
create or replace function public._permanence_deces() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id order by x.n), '{}')
    from (select btrim(v) as v, n from reglages r, unnest(string_to_array(coalesce(r.valeur, ''), ',')) with ordinality u(v, n)
           where r.cle = 'permanence_deces') x
    join profils p on p.id::text = x.v;
$$;

create or replace function public._est_permanence() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and auth.uid() = any(_permanence_deces());
$$;

create or replace function public._est_deuil(d demandes) returns boolean
language sql immutable set search_path = public as $$
  select d.service_id = 'sante' and lower(btrim(coalesce(d.motif, ''))) = 'deuil';
$$;

-- Lecture du réglage (bureau) : noms affichés, jamais de téléphone
create or replace function public.permanence_deces() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ids uuid[] := _permanence_deces();
begin
  if not (est_gouvernement() or est_secretariat() or est_direction_bureau() or _est_permanence() or dirige_le_pole('solidarite')) then
    raise exception 'Réservé au bureau.'; end if;
  return jsonb_build_object(
    'titulaire', case when cardinality(ids) >= 1 then jsonb_build_object('id', ids[1], 'nom', nom_affiche(ids[1])) end,
    'suppleant', case when cardinality(ids) >= 2 then jsonb_build_object('id', ids[2], 'nom', nom_affiche(ids[2])) end);
end $$;

create or replace function public.regler_permanence_deces(p_titulaire uuid, p_suppleant uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (est_gouvernement() or exists (select 1 from profils where id = auth.uid() and fonction_bureau = 'president')) then
    raise exception 'Réservé à la présidence et au gouvernement.'; end if;
  if p_titulaire is null then raise exception 'Choisissez le titulaire de la permanence.'; end if;
  if p_suppleant = p_titulaire then raise exception 'Le suppléant doit être une autre personne.'; end if;
  if not exists (select 1 from profils where id = p_titulaire) or (p_suppleant is not null and not exists (select 1 from profils where id = p_suppleant)) then
    raise exception 'Personne introuvable.'; end if;
  insert into reglages (cle, valeur, libelle) values ('permanence_deces', concat_ws(',', p_titulaire, p_suppleant),
         'Permanence décès : titulaire puis suppléant (prévenus pour un deuil urgent, même la nuit)')
  on conflict (cle) do update set valeur = excluded.valeur, updated_at = now();
end $$;

-- Contact de la famille pour la permanence : prénom, nom, téléphone de l'auteur, rien d'autre ; demande de deuil ouverte de
-- moins de 7 jours ; chaque lecture est journalisée.
create or replace function public.permanence_deces_contact(p_demande uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d demandes; r jsonb;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_deuil(d) or d.statut in ('resolue','close') or d.created_at < now() - interval '7 days'
     or not (_est_permanence() or traite_demande(d.id)) then
    raise exception 'Réservé à la permanence décès, pour un deuil signalé cette semaine.'; end if;
  select jsonb_build_object('numero', d.numero, 'prenom', nullif(btrim(p.prenom), ''), 'nom', nom_affiche(p.id),
                            'telephone', nullif(btrim(p.telephone), ''), 'recu_le', d.created_at,
                            'deja_appele', (select max(a.appele_le) from permanence_appels a where a.demande_id = d.id and a.joint))
    into r from profils p where p.id = d.auteur_id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'contact_permanence_deces', 'demandes', d.id::text, jsonb_build_object('numero', d.numero));
  return r;
end $$;

-- « J'ai appelé la famille » : arrête les relances de la permanence et laisse une note interne au pôle Solidarité
create or replace function public.permanence_noter_appel(p_demande uuid, p_joint boolean default true, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare d demandes; v_note text := nullif(left(btrim(coalesce(p_note, '')), 280), '');
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _est_deuil(d) or not (_est_permanence() or traite_demande(d.id)) then
    raise exception 'Réservé à la permanence décès.'; end if;
  insert into permanence_appels (demande_id, profil_id, joint, note) values (d.id, auth.uid(), coalesce(p_joint, true), v_note);
  perform set_config('dk.systeme', '1', true);
  insert into demande_messages (demande_id, contenu, interne)
  values (d.id, case when coalesce(p_joint, true) then 'Permanence décès : famille appelée et jointe.' else 'Permanence décès : appel sans réponse, à rappeler.' end
                || coalesce(E'\n' || v_note, ''), true);
  perform set_config('dk.systeme', '0', true);
end $$;

-- §4 Parcours -------------------------------------------------------------------------------------------
-- p_depart : point de départ de l'échéance (création de la demande, ou maintenant après une réorientation)
drop function if exists public._initialiser_parcours(uuid);
create or replace function public._initialiser_parcours(d uuid, p_depart timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare x demandes; v_cle text;
begin
  select * into x from demandes where id = d;
  if x.id is null or exists (select 1 from demande_parcours where demande_id = d) then return; end if;
  v_cle := _parcours_de_demande(d);
  insert into demande_parcours (demande_id, parcours_cle, etape_ordre, attendu_de, echeance_le)
  values (d, v_cle, 1, coalesce((select attendu_de from parcours_etapes where parcours_cle = v_cle and ordre = 1), 'equipe'),
          _echeance_etape(v_cle, 1::smallint, x.urgente, coalesce(p_depart, x.created_at, now())))
  on conflict (demande_id) do nothing;
end $$;

-- La famille a agi : l'équipe a 48 h ouvrées (4 h si urgent), pas le délai de l'étape « famille » (G3)
create or replace function public._famille_a_agi(d uuid) returns void
language sql security definer set search_path = public as $$
  update demande_parcours dp set attendu_de = 'equipe',
         echeance_le = case when (select x.urgente from demandes x where x.id = d) then now() + interval '4 hours'
                            else _ajouter_heures_ouvrees(now(), 48) end,
         relances = 0, derniere_relance_le = null, remontee_le = null, maj_le = now()
   where dp.demande_id = d and dp.attendu_de = 'famille';
$$;

-- La famille a dit « oui » à l'annonce du décès (réponse au dépôt, ou réponse à la question de l'équipe)
create or replace function public._accord_annonce(p_demande uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from demandes d where d.id = p_demande and lower(coalesce(d.reponses->>'annonce', '')) like 'oui%')
      or exists (select 1 from taches_famille t join actions_types a on a.cle = t.action_cle
                  where t.demande_id = p_demande and t.annulee_le is null and a.payload->>'reponse_cle' = 'annonce'
                    and lower(btrim(coalesce(t.reponse, ''))) like 'oui%');
$$;

-- appliquer_actions fusionnée (pôles §1 + demandes-familles G2) :
--  · une action déjà envoyée (pièce, fiche, orientation) n'est pas renvoyée, sauf si elle est dans p_renvoyer ;
--  · une échéance de tâche interne n'est jamais dans le passé (au moins 2 h) ;
--  · l'annonce du décès exige l'accord de la famille ;
--  · étape suivante : on reste sur l'étape « famille » quand on attend la famille (pièce, question, proposition, fiche,
--    orientation), sinon on avance en sautant l'étape « famille » ;
--  · la consigne d'équipe ne part plus chez la famille (consigne_famille seulement) ;
--  · pas de notification en double : « X suit votre demande » et « Votre demande est réglée » se taisent, le message suffit.
-- Le contrôle du texte (RIB, sécurité sociale, titre de séjour…) est fait par le déclencheur demande_messages_garde (U8).
drop function if exists public.appliquer_actions(uuid, text[], text, jsonb, smallint, uuid[], jsonb);
create or replace function public.appliquer_actions(p_demande uuid, p_actions text[], p_message text, p_taches jsonb default '[]'::jsonb,
  p_etape smallint default null, p_services uuid[] default '{}'::uuid[], p_internes jsonb default '[]'::jsonb, p_renvoyer text[] default '{}'::text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare d demandes; v_cle text; a actions_types; f fiches_demarches; s services_exterieurs; k text; t jsonb; o jsonb;
        v_piece uuid; v_msg uuid; v_ordre smallint; n_t int := 0; n_p int := 0; n_i int := 0; v_clore boolean := false;
        v_max smallint; v_next smallint; v_cand smallint; v_cour smallint; v_attend boolean := false; v_dispo jsonb; v_ids uuid[];
        v_sid uuid; v_ech timestamptz; v_genre text; v_lib text; v_libf text; v_att text;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  select * into d from demandes where id = p_demande for update;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  p_message := btrim(coalesce(p_message, ''));
  if char_length(p_message) < 10 then raise exception 'Relisez et écrivez le message à la famille avant d’envoyer.'; end if;
  if char_length(p_message) > 4000 then raise exception 'Message trop long (4 000 caractères au plus).'; end if;
  if p_message ~ '\{[a-z_]+\}' then raise exception 'Le message contient encore un champ à remplir entre accolades.'; end if;
  if p_message ~ ':\s*\.' or p_message ~ '[^.]\.\.(?!\.)' then raise exception 'Relisez la ponctuation du message (« :. » ou « .. »).'; end if;

  perform _initialiser_parcours(p_demande);
  v_cle := _parcours_de_demande(p_demande);
  v_dispo := services_disponibles(p_demande);
  select coalesce(max(ordre), 0) into v_ordre from taches_famille where demande_id = p_demande;
  select dp.etape_ordre into v_cour from demande_parcours dp where dp.demande_id = p_demande;

  foreach k in array coalesce(p_actions, '{}'::text[]) loop
    select * into a from actions_types where cle = k and parcours_cle = v_cle and actif;
    if a.cle is null then raise exception 'Action inconnue ou pas encore validée par le pôle : %', k; end if;
    if a.type in ('demander_piece','envoyer_fiche','orienter') and not (k = any(coalesce(p_renvoyer, '{}'::text[])))
       and exists (select 1 from taches_famille x where x.demande_id = p_demande and x.action_cle = k and x.annulee_le is null and x.faite_le is null) then
      raise exception 'Déjà envoyé à la famille et pas encore fait : %. Cochez « Renvoyer quand même » si c’est voulu.', a.libelle;
    end if;
    if a.payload->>'condition' = 'accord_annonce' and not _accord_annonce(p_demande) then
      raise exception 'La famille n’a pas encore dit oui à l’annonce du décès : rien n’est annoncé sans son accord.';
    end if;
    select x into o from jsonb_array_elements(case when jsonb_typeof(p_internes) = 'array' then p_internes else '[]'::jsonb end) x
     where x->>'action' = k limit 1;
    v_ech := greatest(coalesce((o->>'echeance')::timestamptz,
                               now() + make_interval(hours => coalesce(case when d.urgente then (a.payload->>'delai_urgent_heures')::int
                                                                            else (a.payload->>'delai_heures')::int end, 48))),
                      now() + interval '2 hours');
    v_ordre := v_ordre + 1;
    if a.type in ('demander_piece','question','proposer_rdv','proposer_accompagnant','envoyer_fiche','orienter') then v_attend := true; end if;
    if a.type = 'demander_piece' then
      if coalesce(d.sante, false) then raise exception 'Aucune pièce n’est demandée dans une demande Solidarité confidentielle.'; end if;
      v_piece := demander_piece(p_demande, a.payload->>'nature', a.payload->>'libelle');
      insert into taches_famille (demande_id, type, libelle, detail, piece_id, action_cle, ordre)
      values (p_demande, 'piece', left('Envoyer : ' || (a.payload->>'libelle'), 300), nullif(a.payload->>'consigne_famille', ''), v_piece, a.cle, v_ordre);
      n_p := n_p + 1; n_t := n_t + 1;
    elsif a.type = 'envoyer_fiche' then
      select * into f from fiches_demarches where cle = a.payload->>'fiche' and actif;
      if f.cle is null then raise exception 'Cette fiche n’est pas encore validée.'; end if;
      insert into taches_famille (demande_id, type, libelle, detail, lien, fiche_cle, action_cle, ordre)
      values (p_demande, 'fiche', left(f.titre, 300), f.a_garder, f.lien_officiel, f.cle, a.cle, v_ordre);
      n_t := n_t + 1;
    elsif a.type = 'orienter' then
      select array_agg((x->>'id')::uuid) into v_ids from jsonb_array_elements(v_dispo) x
       where x->>'type' = a.payload->>'type_service' and (x->>'id')::uuid = any(coalesce(p_services, '{}'::uuid[]));
      if v_ids is null then
        select array_agg((x->>'id')::uuid) into v_ids from jsonb_array_elements(v_dispo) x where x->>'type' = a.payload->>'type_service';
        if v_ids is null then raise exception 'Aucun service « % » disponible pour cette personne : complétez l’annuaire.', a.payload->>'nom'; end if;
        if cardinality(v_ids) > 1 then raise exception 'Choisissez le service « % » à proposer (plusieurs sont disponibles).', a.payload->>'nom'; end if;
      end if;
      foreach v_sid in array v_ids loop
        select * into s from services_exterieurs where id = v_sid;
        insert into taches_famille (demande_id, type, libelle, detail, lien, service_id, action_cle, ordre)
        values (p_demande, 'orientation', left('Contacter : ' || s.nom, 300),
                left(concat_ws(E'\n', concat_ws(' · ', 'Tél. ' || s.telephone, s.telephone_note), s.adresse, s.horaires,
                               case when cardinality(s.a_apporter) > 0 then 'À apporter : ' || array_to_string(s.a_apporter, ' ; ') end, s.limites), 1000),
                s.site, s.id, a.cle, v_ordre);
        n_t := n_t + 1;
      end loop;
    elsif a.type in ('proposer_rdv','proposer_accompagnant') then
      insert into taches_famille (demande_id, type, libelle, detail, action_cle, ordre)
      values (p_demande, 'rdv', left('Répondre à la proposition : ' || (a.payload->>'libelle'), 300), nullif(a.payload->>'detail', ''), a.cle, v_ordre);
      n_t := n_t + 1;
      if a.type = 'proposer_rdv' then
        v_genre := 'prendre_rdv'; v_lib := 'Fixer le rendez-vous : ' || (a.payload->>'libelle'); v_libf := 'Nous fixons le rendez-vous avec vous';
      else
        v_genre := 'envoyer_accompagnant'; v_lib := 'Trouver et confirmer l’accompagnant : ' || (a.payload->>'libelle'); v_libf := 'Nous cherchons un accompagnant pour vous';
      end if;
      perform _creer_tache_interne(p_demande, a.cle, v_genre, v_lib, v_libf, null, (o->>'responsable_id')::uuid, v_ech, false);
      n_i := n_i + 1;
    elsif a.type = 'action_interne' then
      perform _creer_tache_interne(p_demande, a.cle, a.payload->>'genre', coalesce(a.payload->>'libelle', a.libelle), a.payload->>'libelle_famille',
                                   (o->>'service_id')::uuid, (o->>'responsable_id')::uuid, v_ech, coalesce((o->>'accord')::boolean, false));
      n_i := n_i + 1;
    elsif a.type = 'question' then
      insert into taches_famille (demande_id, type, libelle, action_cle, ordre)
      values (p_demande, 'a_faire', left('Répondre à la question : ' || (a.payload->>'texte'), 300), a.cle, v_ordre);
      n_t := n_t + 1;
    elsif a.type = 'clore' then
      v_clore := true;
    end if;
  end loop;

  for t in select value from jsonb_array_elements(case when jsonb_typeof(p_taches) = 'array' then p_taches else '[]'::jsonb end) loop
    continue when coalesce(btrim(t->>'libelle'), '') = '';
    if _libelle_interdit(t->>'libelle') or _libelle_interdit(t->>'detail') or _piece_interdite(t->>'libelle') or _piece_interdite(t->>'detail') then
      raise exception 'La maison ne demande jamais ce document ni cette information.';
    end if;
    if (_piece_identite(t->>'libelle') or _piece_identite(t->>'detail')) and not _demande_papiers(p_demande) then
      raise exception 'Une pièce d’identité ne se demande que dans une démarche de papiers (guide « Papiers »).';
    end if;
    v_ordre := v_ordre + 1;
    insert into taches_famille (demande_id, type, libelle, detail, lien, echeance, ordre)
    values (p_demande, 'a_faire', left(btrim(t->>'libelle'), 300), left(t->>'detail', 1000),
            case when t->>'lien' ~ '^https://' then t->>'lien' end,
            case when t->>'echeance' ~ '^\d{4}-\d{2}-\d{2}$' then greatest((t->>'echeance')::date, current_date) end, v_ordre);
    n_t := n_t + 1; v_attend := true;
  end loop;

  -- Le message relu par un humain ; la famille est notifiée par _notif_demande_message (une seule notification).
  perform set_config('dk.dans_actions', '1', true);
  insert into demande_messages (demande_id, contenu, interne) values (p_demande, p_message, false) returning id into v_msg;
  perform set_config('dk.notif_famille_muette', '1', true);
  update demandes set referent_id = coalesce(referent_id, auth.uid()),
         statut = case when v_clore then 'resolue'::statut_demande
                       when statut in ('nouvelle','prise_en_charge') then 'en_cours'::statut_demande else statut end
   where id = p_demande;
  perform set_config('dk.notif_famille_muette', '0', true);
  perform set_config('dk.dans_actions', '0', true);

  -- Étape suivante, qui attend quoi, et nouvelle échéance : le dossier ne dort jamais.
  select max(ordre) into v_max from parcours_etapes where parcours_cle = v_cle;
  select max(a2.etape_ordre) into v_cand from actions_types a2
   where a2.cle = any(coalesce(p_actions, '{}'::text[])) and a2.parcours_cle = v_cle and a2.type not in ('message','ranger_motif');
  v_cand := greatest(coalesce(v_cand, v_cour, 1), coalesce(v_cour, 1));
  if p_etape is not null and p_etape between 1 and v_max then v_next := p_etape;
  elsif v_clore then v_next := v_max;
  else
    select e.attendu_de into v_att from parcours_etapes e where e.parcours_cle = v_cle and e.ordre = v_cand;
    if v_att = 'famille' then
      v_next := v_cand;                                                   -- on attend déjà la famille : on y reste
    elsif v_attend and exists (select 1 from parcours_etapes e where e.parcours_cle = v_cle and e.ordre = v_cand + 1 and e.attendu_de = 'famille') then
      v_next := v_cand + 1;                                               -- on vient de lui demander quelque chose
    else
      select min(e.ordre) into v_next from parcours_etapes e
       where e.parcours_cle = v_cle and e.ordre > v_cand and e.attendu_de <> 'famille';
      v_next := least(coalesce(v_next, v_cand + 1), v_max);               -- rien n'est demandé : on saute l'étape « famille »
    end if;
  end if;
  update demande_parcours dp set
         etape_ordre = greatest(dp.etape_ordre, coalesce(v_next, dp.etape_ordre)),
         attendu_de = case when v_clore then 'equipe' else coalesce((select e.attendu_de from parcours_etapes e where e.parcours_cle = v_cle
                              and e.ordre = greatest(dp.etape_ordre, coalesce(v_next, dp.etape_ordre))), dp.attendu_de) end,
         echeance_le = case when v_clore then null
                            else _echeance_etape(v_cle, greatest(dp.etape_ordre, coalesce(v_next, dp.etape_ordre))::smallint, d.urgente, now()) end,
         relances = 0, derniere_relance_le = null, remontee_le = null, maj_le = now(), maj_par = auth.uid()
   where dp.demande_id = p_demande;
  return jsonb_build_object('message_id', v_msg, 'taches_famille', n_t, 'pieces', n_p, 'taches_internes', n_i, 'cloture', v_clore, 'etape', v_next);
end $$;

-- G2 : un message de l'équipe écrit directement dans le fil (hors panneau) remet aussi l'échéance à zéro
create or replace function public._parcours_message_equipe() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if coalesce(new.interne, false) or coalesce(current_setting('dk.dans_actions', true), '') = '1' then return null; end if;
    if auth.uid() is null or auth.uid() = any(_famille_demande(new.demande_id)) or not peut_repondre_demande(new.demande_id) then return null; end if;
    update demande_parcours dp set relances = 0, derniere_relance_le = null, remontee_le = null,
           echeance_le = _echeance_etape(dp.parcours_cle, dp.etape_ordre, (select x.urgente from demandes x where x.id = new.demande_id), now()),
           maj_le = now(), maj_par = auth.uid()
     where dp.demande_id = new.demande_id and dp.attendu_de = 'equipe';
  exception when others then raise log '_parcours_message_equipe : %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists zz_parcours_message_equipe on public.demande_messages;
create trigger zz_parcours_message_equipe after insert on public.demande_messages for each row execute function public._parcours_message_equipe();

-- B2 : une demande résolue ou clôturée n'a plus d'échéance ; rouverte, elle en retrouve une
create or replace function public._ajuster_statut_parcours() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.statut in ('resolue','close') and old.statut not in ('resolue','close') then
      update demande_parcours set echeance_le = null, relances = 0, derniere_relance_le = null, remontee_le = null, maj_le = now()
       where demande_id = new.id;
      update taches_internes set statut = 'annule' where demande_id = new.id and statut = 'a_faire';
    elsif new.statut not in ('resolue','close') and old.statut in ('resolue','close') then
      update demande_parcours dp set attendu_de = 'equipe', echeance_le = _echeance_etape(dp.parcours_cle, dp.etape_ordre, new.urgente, now()),
             relances = 0, derniere_relance_le = null, remontee_le = null, maj_le = now()
       where dp.demande_id = new.id;
    end if;
  exception when others then raise log '_ajuster_statut_parcours : %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists zz_ajuster_statut_parcours on public.demandes;
create trigger zz_ajuster_statut_parcours after update of statut on public.demandes for each row
  when (old.statut is distinct from new.statut) execute function public._ajuster_statut_parcours();

-- Notifications de mise à jour : sans doublon quand appliquer_actions vient d'envoyer un message (C1, B2)
create or replace function public._notif_demande_maj() returns trigger
language plpgsql security definer set search_path = public as $$
declare h text := to_char(now(), 'YYYYMMDDHH24'); prenom text; pole text; lib text;
        muette boolean := coalesce(current_setting('dk.notif_famille_muette', true), '') = '1';
begin
  begin
    if new.referent_id is distinct from old.referent_id and new.referent_id is not null then
      if not muette then
        select coalesce(nullif(btrim(p.prenom), ''), 'Un membre de l’équipe') into prenom from profils p where p.id = new.referent_id;
        select nom into pole from poles where id = new.pole_id;
        perform notifier(_famille_demande(new.id), 'demande.referent',
          case when new.sante then 'Du nouveau sur votre demande' else prenom || ' suit votre demande' end,
          case when new.sante then null else coalesce('Pôle ' || pole || ' · ', '') || left(new.objet, 120) end,
          _url_famille_demande(new.id), 'demande:' || new.id || ':ref:' || new.referent_id || ':' || h, 1::smallint, coalesce(new.sante, false));
      end if;
      perform _notifier_equipe(array[new.referent_id], new, 'demande.confiee',
        case when new.sante then coalesce(new.numero || ' · ', '') || 'Une demande confidentielle vous est confiée' else coalesce(new.numero || ' · ', '') || 'Une demande vous est confiée' end,
        case when new.sante then null else left(new.objet, 140) end,
        'demande:' || new.id || ':confiee:' || new.referent_id, (case when new.urgente then 2 else 1 end)::smallint, coalesce(new.sante, false));
    elsif new.statut is distinct from old.statut and not muette then
      lib := case new.statut when 'nouvelle' then 'reçue' when 'prise_en_charge' then 'prise en charge'
                             when 'en_cours' then 'en cours' when 'resolue' then 'réglée' when 'close' then 'fermée' end;
      perform notifier(_famille_demande(new.id), 'demande.statut',
        case when new.sante then 'Du nouveau sur votre demande' else 'Votre demande est ' || lib end,
        case when new.sante then null else left(new.objet, 140) end,
        _url_famille_demande(new.id), 'demande:' || new.id || ':statut:' || new.statut || ':' || h, 1::smallint, coalesce(new.sante, false));
    end if;
  exception when others then raise log '_notif_demande_maj : %', sqlerrm;
  end;
  return null;
end $$;

-- prochaine_etape : + prénom de la famille (composition du message), accord d'annonce, préférence pour l'oral
create or replace function public.prochaine_etape(p_demande uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d demandes; v_cle text; dp demande_parcours;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  perform _initialiser_parcours(p_demande);
  select * into d from demandes where id = p_demande;
  select * into dp from demande_parcours where demande_id = p_demande;
  v_cle := dp.parcours_cle;
  return jsonb_build_object(
    'demande_id', d.id, 'numero', d.numero, 'statut', d.statut, 'urgente', coalesce(d.urgente, false), 'sante', coalesce(d.sante, false),
    'deuil', _est_deuil(d), 'motif', coalesce(d.motif, d.objet),
    'prenom_famille', (select nullif(initcap(split_part(btrim(coalesce(pr.prenom, '')), ' ', 1)), '') from profils pr where pr.id = d.auteur_id),
    'accord_annonce', _accord_annonce(d.id),
    'prefere_oral', exists (select 1 from demande_messages m where m.demande_id = d.id and m.auteur_id = d.auteur_id and not coalesce(m.interne, false)
                             and m.contenu ~* '^(Appelez-moi plutôt|Je n’ai pas compris)'),
    'referent_id', d.referent_id, 'guide_pieces', (select g.pieces from parcours p join guides g on g.cle = p.guide_cle where p.cle = v_cle),
    'peut_ajuster', dirige_le_pole(d.pole_id) or d.referent_id = auth.uid(),
    'membres', (select coalesce(jsonb_agg(jsonb_build_object('id', m.profil_id, 'nom', nom_affiche(m.profil_id), 'fonction', m.fonction)
                        order by (m.profil_id = auth.uid()) desc, nom_affiche(m.profil_id)), '[]'::jsonb)
                 from pole_membres m where m.pole_id = d.pole_id and m.fonction <> 'jeune_releve'
                  and (not coalesce(d.sante, false) or m.fonction in ('responsable','adjoint') or m.profil_id = d.referent_id)),
    'parcours', (select jsonb_build_object('cle', p.cle, 'libelle', p.libelle, 'objectif', p.objectif, 'critere_cloture', p.critere_cloture,
                        'pieces_mode', p.pieces_mode, 'alerte', p.alerte, 'statut', p.statut, 'relu_le', p.relu_le) from parcours p where p.cle = v_cle),
    'etape_courante', dp.etape_ordre, 'attendu_de', dp.attendu_de, 'echeance_le', dp.echeance_le,
    'en_retard', dp.echeance_le < now(), 'relances', dp.relances, 'remontee_le', dp.remontee_le,
    'etapes', (select coalesce(jsonb_agg(jsonb_build_object('ordre', e.ordre, 'code', e.code, 'titre', e.titre_equipe, 'attendu_de', e.attendu_de,
                        'delai_heures', e.delai_heures, 'delai_urgent_heures', e.delai_urgent_heures, 'note', e.delai_note) order by e.ordre), '[]'::jsonb)
                 from parcours_etapes e where e.parcours_cle = v_cle),
    'actions', (select coalesce(jsonb_agg(jsonb_build_object('cle', a.cle, 'etape', a.etape_ordre, 'type', a.type, 'libelle', a.libelle,
                        'payload', a.payload, 'modele', a.modele_cle, 'actif', a.actif, 'statut', a.statut) order by a.etape_ordre, a.ordre), '[]'::jsonb)
                 from actions_types a where a.parcours_cle = v_cle and a.statut <> 'archive'),
    'reponses_preparees', reponses_preparees(p_demande),
    'services', services_disponibles(p_demande),
    'fiches', (select coalesce(jsonb_agg(jsonb_build_object('cle', f.cle, 'titre', f.titre, 'etapes', f.etapes, 'a_garder', f.a_garder,
                        'lien', f.lien_officiel, 'source', f.source_titre, 'source_date', f.source_date, 'consultee_le', f.consultee_le,
                        'prochaine_revue', f.prochaine_revue, 'actif', f.actif, 'statut', f.statut)), '[]'::jsonb)
                 from fiches_demarches f where f.cle in (select a.payload->>'fiche' from actions_types a where a.parcours_cle = v_cle and a.type = 'envoyer_fiche')),
    'taches_famille', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'type', t.type, 'libelle', t.libelle, 'detail', t.detail, 'lien', t.lien,
                        'faite_le', t.faite_le, 'action_cle', t.action_cle, 'piece_id', t.piece_id, 'reponse', t.reponse, 'cree_le', t.cree_le) order by t.ordre, t.cree_le), '[]'::jsonb)
                 from taches_famille t where t.demande_id = p_demande and t.annulee_le is null),
    'taches_internes', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'genre', t.genre, 'libelle', t.libelle, 'libelle_famille', t.libelle_famille,
                        'responsable_id', t.responsable_id, 'responsable', nom_affiche(t.responsable_id), 'note', t.note, 'fait_le', t.fait_le,
                        'echeance', t.echeance, 'en_retard', t.statut = 'a_faire' and t.echeance < now(), 'statut', t.statut, 'resultat', t.resultat) order by t.echeance), '[]'::jsonb)
                 from taches_internes t where t.demande_id = p_demande and t.statut <> 'annule'),
    'deja_tente', (select coalesce(jsonb_agg(jsonb_build_object('le', t.fait_le, 'genre', t.genre, 'service', s.nom, 'resultat', t.resultat) order by t.fait_le desc), '[]'::jsonb)
                 from taches_internes t join demandes x on x.id = t.demande_id left join services_exterieurs s on s.id = t.service_id
                where t.statut = 'fait' and x.beneficiaire_id is not distinct from d.beneficiaire_id
                  and (d.beneficiaire_id is not null or x.id = d.id)
                  and peut_repondre_demande(x.id)),
    'actions_deja_faites', (select coalesce(jsonb_agg(distinct t.action_cle), '[]'::jsonb) from taches_famille t
                 where t.demande_id = p_demande and t.action_cle is not null and t.annulee_le is null),
    'actions_en_attente', (select coalesce(jsonb_agg(distinct t.action_cle), '[]'::jsonb) from taches_famille t
                 where t.demande_id = p_demande and t.action_cle is not null and t.annulee_le is null and t.faite_le is null),
    'pieces', case when voit_pieces(p_demande) then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'libelle', x.libelle,
                        'nature', x.nature, 'etat', x.etat)), '[]'::jsonb) from demande_pieces x where x.demande_id = p_demande) end,
    'nb_pieces', (select count(*) from demande_pieces x where x.demande_id = p_demande),
    'questions_deja_repondues', (select coalesce(jsonb_agg(k), '[]'::jsonb)
                 from jsonb_object_keys(case when jsonb_typeof(d.reponses) = 'object' then d.reponses else '{}'::jsonb end) k));
end $$;

-- §5 reorienter_demande -------------------------------------------------------------------------------
create or replace function public.reorienter_demande(p_demande uuid, p_service text) returns void
language plpgsql security definer set search_path = public as $$
declare d demandes; s services; prev text := current_setting('dk.systeme', true); v_pole_nom text;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null then raise exception 'Demande introuvable.'; end if;
  if not (est_gouvernement() or est_direction_bureau() or est_secretariat() or dirige_le_pole(d.pole_id)) then
    raise exception 'Réservé au bureau, au secrétariat et à la direction du pôle.'; end if;
  select * into s from services where id = p_service;
  if s.id is null or s.id = 'rappel' then raise exception 'Service inconnu.'; end if;
  if coalesce(d.sante, false) or coalesce(s.confidentiel, false) then
    raise exception 'Une demande confidentielle ne se réoriente pas : voyez avec la direction du pôle Solidarité.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if d.service_id = p_service then return; end if;
  select nom into v_pole_nom from poles where id = s.pole_id;
  -- D1 (nominations faites) : pas de pôle relais ; on ne confie pas une demande à un pôle où personne ne peut répondre
  if not exists (select 1 from pole_membres m where m.pole_id = s.pole_id and m.fonction in ('responsable','adjoint','charge_mission')) then
    raise exception 'Le pôle % n’a encore personne pour répondre : nommez d’abord un responsable (Équipe), ou choisissez un autre service.', coalesce(v_pole_nom, s.pole_id);
  end if;
  perform set_config('dk.systeme', '1', true);
  perform set_config('dk.notif_famille_muette', '1', true);
  update demandes set service_id = s.id, pole_id = s.pole_id, referent_id = null,
         statut = case when statut = 'prise_en_charge' then 'nouvelle' else statut end
   where id = d.id;
  perform set_config('dk.notif_famille_muette', '0', true);
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  -- Nouveau parcours (motif du nouveau service, sinon message libre), échéance à partir de maintenant, compteurs à zéro ;
  -- les tâches internes de l'ancien pôle sont annulées (il ne lit plus la demande).
  delete from demande_parcours where demande_id = d.id;
  update taches_internes set statut = 'annule' where demande_id = d.id and statut = 'a_faire';
  perform _initialiser_parcours(d.id, now());
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'reorientation', 'demandes', d.id::text,
          jsonb_build_object('numero', d.numero, 'de', d.pole_id, 'vers', s.pole_id));
  select * into d from demandes where id = p_demande;
  perform _notifier_equipe(destinataires_pole(d.pole_id, false), d, 'demande.nouvelle',
    coalesce(d.numero || ' · ', '') || 'Demande confiée à votre pôle' || coalesce(' : ' || s.nom, ''), left(d.objet, 140),
    'demande:' || d.id || ':reorientee:' || d.pole_id, (case when d.urgente then 2 else 1 end)::smallint, false);
  perform notifier(_famille_demande(d.id), 'demande.reorientee', 'Votre demande est confiée au pôle ' || coalesce(v_pole_nom, ''),
    'C’est la bonne équipe pour vous répondre' || coalesce(' (' || d.numero || ')', '') || '.', _url_famille_demande(d.id),
    'demande:' || d.id || ':reorientee-famille:' || d.pole_id, 1::smallint, false);
end $$;

-- §6 Contenus ------------------------------------------------------------------------------------------
-- G1 : valider une fiche ou un service active les actions qui l'utilisent ; « Revu » sur un contenu à valider ne ment plus
create or replace function public.marquer_revu(p_objet text, p_cle text, p_valider boolean default false, p_source_date text default null) returns date
language plpgsql security definer set search_path = public as $$
declare v_pole text; v_rev date; v_type text;
begin
  if p_objet = 'fiche' then
    select pole_id into v_pole from fiches_demarches where cle = p_cle;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    if not p_valider and exists (select 1 from fiches_demarches where cle = p_cle and statut = 'a_valider') then
      raise exception 'Ce contenu attend une validation : lisez-le, puis touchez « Vérifié, valider ».'; end if;
    update fiches_demarches set consultee_le = current_date, source_date = coalesce(p_source_date, source_date), relue_par = auth.uid(), relue_le = now(),
           prochaine_revue = case when contient_montant then least(current_date + 180, make_date(extract(year from current_date)::int + 1, 1, 1)) else current_date + 180 end,
           statut = case when p_valider then 'valide' when statut = 'a_reverifier' then 'source_verifiee' else statut end,
           actif = case when p_valider then true else actif end
     where cle = p_cle returning prochaine_revue into v_rev;
    if p_valider then
      update actions_types set actif = true, statut = 'propose' where statut = 'a_valider' and type = 'envoyer_fiche' and payload->>'fiche' = p_cle;
    end if;
  elsif p_objet = 'service' then
    select pole_id, type into v_pole, v_type from services_exterieurs where code = p_cle;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    if not p_valider and exists (select 1 from services_exterieurs where code = p_cle and statut = 'a_valider') then
      raise exception 'Ce contenu attend une validation : lisez-le, puis touchez « Vérifié, valider ».'; end if;
    update services_exterieurs set verifie_le = current_date, source_date = coalesce(p_source_date, source_date), verifie_par = auth.uid(),
           prochaine_revue = current_date + case when portee in ('national','regional') then 180 else 365 end,
           statut = case when p_valider then 'valide' when statut = 'a_reverifier' then 'source_verifiee' else statut end,
           actif = case when p_valider then true else actif end
     where code = p_cle returning prochaine_revue into v_rev;
    if p_valider then
      update actions_types set actif = true, statut = 'propose' where statut = 'a_valider' and type = 'orienter' and payload->>'type_service' = v_type;
    end if;
  elsif p_objet = 'modele' then
    select pole_id into v_pole from modeles_reponse where cle = p_cle;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    update modeles_reponse set verifie_le = current_date, prochaine_revue = current_date + 365,
           statut = case when p_valider then 'valide' when statut = 'a_reverifier' then 'propose' else statut end
     where cle = p_cle returning prochaine_revue into v_rev;
  elsif p_objet = 'action' then
    select p.pole_id into v_pole from actions_types a join parcours p on p.cle = a.parcours_cle where a.cle = p_cle;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    if exists (select 1 from actions_types a where a.cle = p_cle and a.type = 'envoyer_fiche'
                and not exists (select 1 from fiches_demarches f where f.cle = a.payload->>'fiche' and f.actif)) then
      raise exception 'Validez d’abord la fiche démarche utilisée par cette action.'; end if;
    update actions_types set actif = true, statut = 'propose' where cle = p_cle and statut = 'a_valider';
    v_rev := current_date + 365;
  else raise exception 'Objet inconnu.';
  end if;
  if v_rev is null then raise exception 'Contenu introuvable.'; end if;
  return v_rev;
end $$;

create or replace function public.relire_parcours(p_cle text) returns void
language plpgsql security definer set search_path = public as $$
declare v_pole text;
begin
  select pole_id into v_pole from parcours where cle = p_cle;
  if v_pole is null then raise exception 'Parcours introuvable.'; end if;
  if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
  update parcours set statut = 'valide', relu_par = auth.uid(), relu_le = now(), valide_par = auth.uid(), valide_le = now(), maj_le = now() where cle = p_cle;
end $$;

-- Délai d'une étape réglé par la direction du pôle (1 h à 30 jours)
create or replace function public.regler_delai(p_parcours text, p_ordre smallint, p_heures int, p_heures_urgent int) returns void
language plpgsql security definer set search_path = public as $$
declare v_pole text;
begin
  select pole_id into v_pole from parcours where cle = p_parcours;
  if v_pole is null then raise exception 'Parcours introuvable.'; end if;
  if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
  if p_heures is null or p_heures_urgent is null or p_heures not between 1 and 720 or p_heures_urgent not between 1 and 720 then
    raise exception 'Le délai doit être entre 1 heure et 30 jours.'; end if;
  if p_heures_urgent > p_heures then raise exception 'Le délai urgent ne peut pas dépasser le délai normal.'; end if;
  update parcours_etapes set delai_heures = p_heures, delai_urgent_heures = p_heures_urgent,
         delai_note = 'Réglé par la direction du pôle : ' || p_heures || ' h' || case when p_heures > 4 then ' ouvrées' else '' end || ', ' || p_heures_urgent || ' h si urgent'
   where parcours_cle = p_parcours and ordre = p_ordre;
  if not found then raise exception 'Étape introuvable.'; end if;
end $$;

-- G9 : champs connus seulement entre accolades
create or replace function public._champs_modeles() returns text[]
language sql immutable as $$
  select array['prenom','motif','accompagnant','reponses','questions','pieces_recues','pieces_manquantes','taches','interne',
               'service','service_contact','service_a_apporter','fiche','rdv','solution','categorie',
               'bloc_reponses','bloc_questions','bloc_pieces_recues','bloc_pieces_manquantes','bloc_taches','bloc_interne','bloc_solution','numero'];
$$;

create or replace function public.modifier_contenu(p_objet text, p_cle text, p_champs jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare v_pole text; v_ver int; c jsonb := coalesce(p_champs, '{}'::jsonb); k text; permis text[]; v_inconnus text;
begin
  if jsonb_typeof(c) <> 'object' then raise exception 'Modification invalide.'; end if;
  permis := case p_objet
    when 'fiche'   then array['titre','pour_qui','etapes','a_garder','lien_officiel','source_titre','source_date','contient_montant','prochaine_revue']
    when 'service' then array['nom','pour_qui','telephone','telephone_note','email','site','adresse','horaires','a_apporter','limites','departements','source_url','source_date','prochaine_revue']
    when 'modele'  then array['titre','texte','prochaine_revue']
    else null end;
  if permis is null then raise exception 'Objet inconnu.'; end if;
  for k in select jsonb_object_keys(c) loop
    if not k = any(permis) then raise exception 'Champ non modifiable : %', k; end if;
  end loop;
  if c ? 'lien_officiel' and coalesce(c->>'lien_officiel', '') !~ '^https://' then raise exception 'Le lien officiel doit commencer par https://'; end if;
  if c ? 'source_url' and coalesce(c->>'source_url', '') !~ '^https://' then raise exception 'La source doit commencer par https://'; end if;
  if c ? 'site' and nullif(c->>'site', '') is not null and c->>'site' !~ '^https://' then raise exception 'Le site doit commencer par https://'; end if;
  if c ? 'etapes' and jsonb_typeof(c->'etapes') <> 'array' then raise exception 'Les étapes doivent être une liste.'; end if;
  if p_objet = 'modele' and c ? 'texte' then
    select string_agg(distinct '{' || m[1] || '}', ', ') into v_inconnus
      from regexp_matches(coalesce(c->>'texte', ''), '\{([^{}]*)\}', 'g') m where m[1] <> all (_champs_modeles());
    if v_inconnus is not null then
      raise exception 'Champ inconnu entre accolades : %. Utilisez seulement {prenom}, {motif}, {accompagnant}, {bloc_questions}, {bloc_taches}, {bloc_pieces_manquantes}…', v_inconnus;
    end if;
    if _message_interdit(c->>'texte') or _numero_sensible(c->>'texte') then
      raise exception 'Ce texte parle d’un document que la maison ne demande jamais (RIB, sécurité sociale, titre de séjour…).'; end if;
  end if;
  if p_objet = 'fiche' then
    select pole_id into v_pole from fiches_demarches where cle = p_cle;
    if v_pole is null then raise exception 'Contenu introuvable.'; end if;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    update fiches_demarches set
      titre = case when c ? 'titre' then nullif(btrim(c->>'titre'), '') else titre end,
      pour_qui = case when c ? 'pour_qui' then nullif(btrim(c->>'pour_qui'), '') else pour_qui end,
      etapes = case when c ? 'etapes' then c->'etapes' else etapes end,
      a_garder = case when c ? 'a_garder' then nullif(btrim(c->>'a_garder'), '') else a_garder end,
      lien_officiel = case when c ? 'lien_officiel' then c->>'lien_officiel' else lien_officiel end,
      source_titre = case when c ? 'source_titre' then nullif(btrim(c->>'source_titre'), '') else source_titre end,
      source_date = case when c ? 'source_date' then nullif(btrim(c->>'source_date'), '') else source_date end,
      contient_montant = case when c ? 'contient_montant' then (c->>'contient_montant')::boolean else contient_montant end,
      prochaine_revue = case when c ? 'prochaine_revue' then (c->>'prochaine_revue')::date else prochaine_revue end
     where cle = p_cle returning version into v_ver;
  elsif p_objet = 'service' then
    select pole_id into v_pole from services_exterieurs where code = p_cle;
    if v_pole is null then raise exception 'Contenu introuvable.'; end if;
    if not _gere_contenu(v_pole) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    update services_exterieurs set
      nom = case when c ? 'nom' then nullif(btrim(c->>'nom'), '') else nom end,
      pour_qui = case when c ? 'pour_qui' then nullif(btrim(c->>'pour_qui'), '') else pour_qui end,
      telephone = case when c ? 'telephone' then nullif(btrim(c->>'telephone'), '') else telephone end,
      telephone_note = case when c ? 'telephone_note' then nullif(btrim(c->>'telephone_note'), '') else telephone_note end,
      email = case when c ? 'email' then nullif(btrim(c->>'email'), '') else email end,
      site = case when c ? 'site' then nullif(btrim(c->>'site'), '') else site end,
      adresse = case when c ? 'adresse' then nullif(btrim(c->>'adresse'), '') else adresse end,
      horaires = case when c ? 'horaires' then nullif(btrim(c->>'horaires'), '') else horaires end,
      a_apporter = case when c ? 'a_apporter' then coalesce(array(select jsonb_array_elements_text(c->'a_apporter')), '{}') else a_apporter end,
      limites = case when c ? 'limites' then nullif(btrim(c->>'limites'), '') else limites end,
      departements = case when c ? 'departements' then coalesce(array(select jsonb_array_elements_text(c->'departements')), '{}') else departements end,
      source_url = case when c ? 'source_url' then c->>'source_url' else source_url end,
      source_date = case when c ? 'source_date' then nullif(btrim(c->>'source_date'), '') else source_date end,
      prochaine_revue = case when c ? 'prochaine_revue' then (c->>'prochaine_revue')::date else prochaine_revue end
     where code = p_cle returning version into v_ver;
  else
    select coalesce(pole_id, '') into v_pole from modeles_reponse where cle = p_cle;
    if v_pole is null then raise exception 'Contenu introuvable.'; end if;
    if not _gere_contenu(nullif(v_pole, '')) then raise exception 'Réservé à la direction du pôle responsable.'; end if;
    if c ? 'texte' and (char_length(btrim(coalesce(c->>'texte', ''))) < 10 or char_length(c->>'texte') > 4000) then
      raise exception 'Le texte doit faire entre 10 et 4 000 caractères.'; end if;
    update modeles_reponse set
      titre = case when c ? 'titre' then nullif(btrim(c->>'titre'), '') else titre end,
      texte = case when c ? 'texte' then btrim(c->>'texte') else texte end,
      prochaine_revue = case when c ? 'prochaine_revue' then (c->>'prochaine_revue')::date else prochaine_revue end,
      verifie_le = case when c ? 'texte' or c ? 'titre' then current_date else verifie_le end
     where cle = p_cle returning version into v_ver;
  end if;
  return v_ver;
end $$;

-- §7 Réponses préparées ---------------------------------------------------------------------------------
-- Chaque section facultative arrive en bloc complet (intitulé + liste), ou vide : jamais de « : » suivi de rien.
create or replace function public._valeurs_demande(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d demandes; v_cle text; g guides; vp boolean; v_rep text; v_q text; v_pr text; v_pm text; v_t text; v_i text; v_sol text;
begin
  select * into d from demandes where id = p_demande;
  v_cle := _parcours_de_demande(p_demande);
  select gg.* into g from parcours p join guides gg on gg.cle = p.guide_cle where p.cle = v_cle;
  vp := voit_pieces(p_demande);
  select string_agg('- ' || coalesce(qq.q->>'label', e.key) || ' : ' ||
                    case when jsonb_typeof(e.value) = 'array' then (select string_agg(x, ', ') from jsonb_array_elements_text(e.value) x)
                         else e.value #>> '{}' end, E'\n')
    into v_rep
    from jsonb_each(case when jsonb_typeof(d.reponses) = 'object' then d.reponses - 'accord_personne' else '{}'::jsonb end) e
    left join lateral (select q from jsonb_array_elements(coalesce(g.questions, '[]'::jsonb)) q where q->>'id' = e.key limit 1) qq on true
   where e.value not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb);
  -- questions de l'étape : jamais une question à laquelle la famille a déjà répondu (payload.reponse_cle)
  select string_agg('- ' || (a.payload->>'texte'), E'\n' order by a.ordre) into v_q
    from actions_types a where a.parcours_cle = v_cle and a.actif and a.type = 'question'
     and not (coalesce(a.payload->>'reponse_cle', '') <> '' and coalesce(d.reponses ? (a.payload->>'reponse_cle'), false));
  if vp then
    select string_agg('- ' || coalesce(x.libelle, x.nature), E'\n') into v_pr from demande_pieces x where x.demande_id = p_demande and x.etat in ('recue','acceptee') and x.chemin is not null;
  else
    select case when count(*) > 0 then '- ' || count(*) || ' document(s)' end into v_pr from demande_pieces x where x.demande_id = p_demande and x.etat in ('recue','acceptee') and x.chemin is not null;
  end if;
  select string_agg('- ' || coalesce(x.libelle, x.nature), E'\n') into v_pm from demande_pieces x where x.demande_id = p_demande and x.etat in ('demandee','a_refaire');
  select string_agg('- ' || t.libelle, E'\n' order by t.ordre) into v_t from taches_famille t where t.demande_id = p_demande and t.faite_le is null and t.annulee_le is null;
  select string_agg('- ' || t.libelle_famille, E'\n' order by t.cree_le) into v_i from taches_internes t
   where t.demande_id = p_demande and t.statut = 'a_faire' and t.libelle_famille is not null;
  select nullif(btrim(p.solution_famille), '') into v_sol from parcours p where p.cle = v_cle;
  return jsonb_build_object(
    'prenom', (select nullif(initcap(split_part(btrim(coalesce(pr.prenom, '')), ' ', 1)), '') from profils pr where pr.id = d.auteur_id),
    'motif', coalesce(d.motif, d.objet),
    'numero', d.numero,
    'accompagnant', (select coalesce(nullif(btrim(pr.prenom), ''), nom_affiche(auth.uid())) from profils pr where pr.id = auth.uid()),
    'reponses', v_rep, 'questions', v_q, 'pieces_recues', v_pr, 'pieces_manquantes', v_pm, 'taches', v_t, 'interne', v_i,
    'solution', v_sol,
    'bloc_reponses', case when v_rep is not null then 'Voici ce que vous nous avez déjà indiqué, pour ne rien vous redemander :' || E'\n' || v_rep else '' end,
    'bloc_questions', case when v_q is not null then 'Pour bien vous aider, dites-nous si vous le pouvez :' || E'\n' || v_q else '' end,
    'bloc_pieces_recues', case when v_pr is not null then 'Merci, nous avons bien reçu :' || E'\n' || v_pr else '' end,
    'bloc_pieces_manquantes', case when v_pm is not null then 'Il nous manque encore :' || E'\n' || v_pm else '' end,
    'bloc_taches', case when v_t is not null then 'Il reste dans votre liste « Ce que vous devez faire » :' || E'\n' || v_t else '' end,
    'bloc_interne', case when v_i is not null then 'Ce que nous faisons de notre côté :' || E'\n' || v_i else '' end,
    'bloc_solution', case when v_sol is not null then 'Ce qui a été fait : ' || rtrim(v_sol, '.') || '.' else '' end);
end $$;

-- Filet final : ponctuation, intitulés orphelins, lignes vides en trop
create or replace function public._remplir(p_texte text, p_valeurs jsonb) returns text
language plpgsql immutable set search_path = public as $$
declare r record; t text := coalesce(p_texte, '');
begin
  for r in select key, value from jsonb_each_text(coalesce(p_valeurs, '{}'::jsonb)) loop
    if coalesce(btrim(r.value), '') = '' then                                                   -- champ vide seul sur sa ligne : la ligne part
      t := regexp_replace(t, E'\n[ \t]*\\{' || r.key || E'\\}[ \t]*(?=\n|$)', '', 'g');
    end if;
    t := replace(t, '{' || r.key || '}', coalesce(btrim(r.value), ''));
  end loop;
  t := regexp_replace(t, E'[ \t\u00a0\u202f]*:[ \t\u00a0\u202f]*\\.', '.', 'g');           -- « :. »
  t := regexp_replace(t, E'([^.])\\.\\.(?!\\.)', '\\1.', 'g');                                 -- « .. »
  t := regexp_replace(t, E'(^|\n)[^\n]*:[ \t\u00a0]*(?=\n(?![ \t]*- )|$)', '\1', 'g');           -- « Intitulé : » sans liste dessous
  t := regexp_replace(t, ' +([,.])', '\1', 'g');
  t := regexp_replace(t, E'[ \t]+\n', E'\n', 'g');
  t := regexp_replace(t, E'\n{3,}', E'\n\n', 'g');
  t := regexp_replace(t, E'\n\n(?=[^\n]*$)', E'\n', 'g');                                      -- signature collée
  return btrim(t, E' \n\t');
end $$;

create or replace function public.reponses_preparees(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_cle text; v_etape smallint; vals jsonb; v_services jsonb;
begin
  if not peut_repondre_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  v_cle := _parcours_de_demande(p_demande);
  v_etape := coalesce((select dp.etape_ordre from demande_parcours dp where dp.demande_id = p_demande), 1);
  vals := _valeurs_demande(p_demande);
  v_services := services_disponibles(p_demande);
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'action', a.cle, 'type', a.type, 'etape', a.etape_ordre, 'libelle', a.libelle, 'modele', m.cle, 'titre', m.titre,
            'courante', a.etape_ordre = v_etape,
            'services', case when a.type = 'orienter' then (select coalesce(jsonb_agg(s), '[]'::jsonb) from jsonb_array_elements(v_services) s
                                                              where s->>'type' = a.payload->>'type_service') end,
            'texte', _remplir(m.texte, vals || jsonb_build_object(
                       'fiche', (select f.titre from fiches_demarches f where f.cle = a.payload->>'fiche'),
                       'service', coalesce(sv->>'nom', a.payload->>'nom'),
                       'service_contact', concat_ws(' · ', 'Tél. ' || nullif(sv->>'telephone', ''), sv->>'site', sv->>'adresse', sv->>'horaires'),
                       'service_a_apporter', (select string_agg(x, ' ; ') from jsonb_array_elements_text(coalesce(sv->'a_apporter', '[]'::jsonb)) x),
                       'rdv', concat_ws(' — ', a.payload->>'libelle', nullif(a.payload->>'detail', '')),
                       'categorie', a.payload->>'categorie')
                       || case when a.type = 'action_interne' then jsonb_build_object('interne',
                            lower(left(regexp_replace(coalesce(a.payload->>'libelle_famille', ''), '^Nous nous en occupons\s*:\s*', '', 'i'), 1))
                            || substr(regexp_replace(coalesce(a.payload->>'libelle_famille', ''), '^Nous nous en occupons\s*:\s*', '', 'i'), 2))
                          else '{}'::jsonb end))
          order by (a.etape_ordre = v_etape) desc, a.etape_ordre, a.ordre), '[]'::jsonb)
     from actions_types a
     join modeles_reponse m on m.cle = a.modele_cle and m.actif
     left join lateral (select s from jsonb_array_elements(v_services) s where s->>'type' = a.payload->>'type_service'
                         order by (s->>'pres_de_la_personne')::boolean desc limit 1) ss(sv) on true
    where a.parcours_cle = v_cle and a.actif
      -- jamais une réponse vide de sens : rien à rappeler, aucune pièce reçue, rien à relancer
      and not (m.texte like '%{bloc_reponses}%' and coalesce(vals->>'bloc_reponses', '') = '')
      and not (m.cle = 'commun:pieces-recues' and coalesce(vals->>'bloc_pieces_recues', '') = '')
      and not (m.cle = 'commun:piece-a-refaire' and coalesce(vals->>'bloc_pieces_manquantes', '') = '')
      and not (m.cle = 'commun:relance' and coalesce(vals->>'bloc_taches', '') = ''));
end $$;

-- Données des modèles (B4), en une passe. Le déclencheur _versionner garde chaque ancienne version.
update public.modeles_reponse set texte = E'Bonjour {prenom},\nNous avons bien reçu votre demande « {motif} ». Je m’appelle {accompagnant} et je la suis pour l’organisation familiale Diémé Kunda.\n{bloc_questions}\nVous verrez dans votre espace la liste « Ce que vous devez faire » : elle se remplira au fil de nos échanges.\nÀ très vite,\n{accompagnant}'
 where cle = 'commun:accueil' and texte <> E'Bonjour {prenom},\nNous avons bien reçu votre demande « {motif} ». Je m’appelle {accompagnant} et je la suis pour l’organisation familiale Diémé Kunda.\n{bloc_questions}\nVous verrez dans votre espace la liste « Ce que vous devez faire » : elle se remplira au fil de nos échanges.\nÀ très vite,\n{accompagnant}';
update public.modeles_reponse set texte = E'Bonjour {prenom},\nNous avons bien reçu votre demande. Je m’appelle {accompagnant}, du pôle Solidarité : je suis seul(e) à la suivre, avec la direction du pôle.\nDites-nous simplement ce dont vous avez besoin concrètement.\n{bloc_questions}\nÀ très vite,\n{accompagnant}'
 where cle = 'commun:accueil-sante' and texte like '%maladie%';
update public.modeles_reponse set texte = E'Bonjour {prenom},\nToute la famille Diémé Kunda partage votre peine. Je m’appelle {accompagnant}, du pôle Solidarité, et je vous accompagne dans les jours qui viennent.\nJe vous appelle dès que possible. Vous trouverez dans votre espace la liste des premières démarches ; faites seulement ce que vous pouvez, nous sommes là.\n{bloc_questions}\n{accompagnant}'
 where cle = 'commun:condoleances' and texte like '%{questions}%';
update public.modeles_reponse set texte = E'Bonjour {prenom},\nVotre demande « {motif} » est réglée.\n{bloc_solution}\n{bloc_taches}\nSi le besoin revient, écrivez-nous ici ou faites une nouvelle demande. Merci de nous dire si cette aide vous a servi.\n{accompagnant}'
 where cle = 'commun:cloture' and (texte like '%rouvrir%' or texte like '%{solution}%');
update public.modeles_reponse set texte = E'Bonjour {prenom},\n{bloc_reponses}\nSi quelque chose a changé, dites-le-nous simplement.\n{accompagnant}'
 where cle = 'commun:deja-dit' and texte like '%{reponses}%';
update public.modeles_reponse set texte = E'Bonjour {prenom},\nNous nous en occupons : {interne}. Nous revenons vers vous dès que c’est fait.\n{accompagnant}'
 where cle = 'commun:interne' and texte <> E'Bonjour {prenom},\nNous nous en occupons : {interne}. Nous revenons vers vous dès que c’est fait.\n{accompagnant}';
update public.modeles_reponse set texte = E'Bonjour {prenom},\nMerci pour votre envoi. Un document est à reprendre (photo floue, coupée ou mauvais document) : vous le voyez dans « Ce que vous devez faire ». Une photo nette, à la lumière, numéros masqués, suffit.\n{bloc_pieces_manquantes}\n{accompagnant}'
 where cle = 'commun:piece-a-refaire' and texte like '%{pieces_manquantes}%';
update public.modeles_reponse set texte = E'Bonjour {prenom},\n{bloc_pieces_recues}\n{bloc_pieces_manquantes}\n{accompagnant}'
 where cle = 'commun:pieces-recues' and texte like '%{pieces_recues}%';
update public.modeles_reponse set texte = E'Je vous propose : {rdv}. Dites-moi simplement si cela vous convient, et quel jour et quelle heure vous arrangent.'
 where cle = 'commun:rdv' and texte like '%Ce créneau%';
update public.modeles_reponse set texte = E'Bonjour {prenom},\nOù en êtes-vous ?\n{bloc_taches}\nSi quelque chose bloque, dites-le-nous, nous trouverons une solution ensemble.\n{accompagnant}'
 where cle = 'commun:relance' and texte like '%{taches}%';
update public.modeles_reponse set texte = E'Bonjour {prenom},\nSans nouvelles de votre part, nous fermons la demande « {motif} ». Si le besoin revient, écrivez-nous ici à tout moment ou faites une nouvelle demande.\n{accompagnant}'
 where cle = 'commun:sans-nouvelles' and texte like '%rouvrir%';
-- Réponses préparées des motifs : blocs au lieu d'intitulés suivis d'une liste peut-être vide
update public.modeles_reponse
   set texte = regexp_replace(regexp_replace(texte,
               E'Ce que nous faisons de notre côté[^\n]{0,4}\n\\{interne\\}', '{bloc_interne}'),
               E'Tout est rangé dans votre liste[^\n]{0,60}\n\\{taches\\}', '{bloc_taches}')
 where cle like '%:solution' and (texte like '%{interne}%' or texte like '%{taches}%');

-- Deuil : accueil avec condoléances, appel le jour même, clôture humaine
insert into public.modeles_reponse (cle, parcours_cle, pole_id, etape_code, titre, texte, source, statut)
values ('sante:deuil:accueil', 'sante:deuil', 'solidarite', 'accueil', 'Condoléances et accusé de réception',
        E'Bonjour {prenom},\nToutes nos condoléances. La famille Diémé Kunda est avec vous.\nJe m’appelle {accompagnant}, du pôle Solidarité, et je vous accompagne dans les jours qui viennent. Je vous appelle aujourd’hui : à quelle heure êtes-vous joignable ?\n{bloc_questions}\nFaites seulement ce que vous pouvez, nous sommes là.\n{accompagnant}',
        'V8 L2 (27/12/2026), d’après les rapports pôles et familles', 'propose'),
       ('sante:deuil:appel', 'sante:deuil', 'solidarite', 'solution', 'Appel le jour même',
        E'Je vous appelle aujourd’hui. À quelle heure êtes-vous joignable ?',
        'V8 L2 (27/12/2026), d’après les rapports pôles et familles', 'propose'),
       ('sante:deuil:cloture', 'sante:deuil', 'solidarite', 'cloture', 'Fin de l’accompagnement des premiers jours',
        E'Bonjour {prenom},\nNous avons fait ensemble les premières démarches. Nous fermons ce dossier, mais la famille Diémé Kunda reste à vos côtés : écrivez-nous ici à tout moment, ou faites une nouvelle demande.\n{bloc_taches}\nToutes nos pensées vous accompagnent.\n{accompagnant}',
        'V8 L2 (27/12/2026), d’après les rapports pôles et familles', 'propose')
on conflict (cle) do nothing;
update public.actions_types set modele_cle = 'sante:deuil:accueil' where cle = 'sante:deuil#01' and modele_cle is distinct from 'sante:deuil:accueil';
update public.actions_types set modele_cle = 'sante:deuil:appel',
       payload = payload || '{"libelle":"Appel de la personne qui suit le dossier, aujourd’hui","detail":"Le jour même"}'::jsonb
 where cle = 'sante:deuil#12' and modele_cle is distinct from 'sante:deuil:appel';
update public.actions_types set modele_cle = 'sante:deuil:cloture' where cle = 'sante:deuil#18' and modele_cle is distinct from 'sante:deuil:cloture';
-- La question d'annonce n'est plus posée si la famille a déjà répondu au dépôt ; l'annonce exige son « oui »
update public.actions_types set payload = payload || '{"reponse_cle":"annonce"}'::jsonb where cle = 'sante:deuil#03' and not payload ? 'reponse_cle';
update public.actions_types set payload = payload || '{"condition":"accord_annonce"}'::jsonb where cle = 'sante:deuil#15' and not payload ? 'condition';
-- « Clore sans nouvelles » ferme vraiment la demande
update public.actions_types set type = 'clore' where modele_cle = 'commun:sans-nouvelles' and type = 'message';
-- G6 : libellés famille sans « Nous nous en occupons : » répété
update public.actions_types set payload = jsonb_set(payload, '{libelle_famille}',
  to_jsonb(upper(left(regexp_replace(payload->>'libelle_famille', '^Nous nous en occupons\s*:\s*', '', 'i'), 1))
        || substr(regexp_replace(payload->>'libelle_famille', '^Nous nous en occupons\s*:\s*', '', 'i'), 2)))
 where payload->>'libelle_famille' ~* '^nous nous en occupons';
update public.taches_internes set libelle_famille = upper(left(regexp_replace(libelle_famille, '^Nous nous en occupons\s*:\s*', '', 'i'), 1))
        || substr(regexp_replace(libelle_famille, '^Nous nous en occupons\s*:\s*', '', 'i'), 2)
 where libelle_famille ~* '^nous nous en occupons';

-- §8 Pièces et réponses de la famille -------------------------------------------------------------------
-- B2 : la tâche « Envoyer : … » suit le fichier qui répond à la demande (et au renvoi après « à refaire »)
create or replace function public._piece_recue() returns trigger
language plpgsql security definer set search_path = public as $$
declare x demande_pieces; y demande_pieces; d demandes; lib text;
begin
  begin
    if new.chemin is null or new.etat <> 'recue' then return null; end if;
    select * into x from demande_pieces
     where demande_id = new.demande_id and nature = new.nature and etat = 'demandee' and id <> new.id
     order by created_at, id limit 1 for update skip locked;
    if x.id is not null then
      update demande_pieces set etat = 'recue' where id = x.id;
      if new.libelle is null and x.libelle is not null then update demande_pieces set libelle = x.libelle where id = new.id; end if;
      update taches_famille set piece_id = new.id where piece_id = x.id and annulee_le is null;
    else
      select * into y from demande_pieces where demande_id = new.demande_id and nature = new.nature and etat = 'a_refaire'
         and id <> new.id order by created_at desc limit 1;
      if y.id is not null then
        update taches_famille set piece_id = new.id where piece_id = y.id and annulee_le is null;
        if new.libelle is null and y.libelle is not null then update demande_pieces set libelle = y.libelle where id = new.id; end if;
      end if;
    end if;
    select * into d from demandes where id = new.demande_id;
    if auth.uid() is not null and auth.uid() = any(_famille_demande(d.id)) and not traite_demande(d.id) then
      perform _famille_a_agi(d.id);
      lib := coalesce(new.libelle, x.libelle, y.libelle, case new.nature when 'cv' then 'CV' when 'lettre' then 'Lettre de motivation'
               when 'identite' then 'Pièce d’identité' when 'etat_civil' then 'Acte d’état civil' when 'justificatif' then 'Justificatif'
               when 'photo' then 'Photo' when 'courrier' then 'Courrier' else 'Pièce' end);
      perform _notifier_equipe(case when d.referent_id is not null then array[d.referent_id]
                                    else destinataires_pole(d.pole_id, coalesce(d.sante, false)) end,
        d, 'demande.piece_recue',
        case when d.sante then 'Une demande confidentielle a du nouveau' else coalesce(d.numero || ' · ', '') || 'Pièce reçue' end,
        case when d.sante then null else lib || ' · ' || left(d.objet, 100) end,
        'piece:' || new.id || ':recue', 1::smallint, coalesce(d.sante, false));
    end if;
  exception when others then raise log '_piece_recue : %', sqlerrm;
  end;
  return null;
end $$;

-- G5 : répondre à une question ou à une proposition là où on la lit ; la réponse part dans le fil et coche la ligne
create or replace function public.repondre_tache(p_tache uuid, p_reponse text) returns void
language plpgsql security definer set search_path = public as $$
declare t taches_famille; d demandes; r text := nullif(left(btrim(coalesce(p_reponse, '')), 1000), ''); q text;
begin
  select * into t from taches_famille where id = p_tache and annulee_le is null;
  if t.id is null or not _est_famille_demande(t.demande_id) then raise exception 'Tâche introuvable.'; end if;
  if t.type not in ('a_faire','rdv') then raise exception 'Cette ligne ne demande pas de réponse.'; end if;
  select * into d from demandes where id = t.demande_id;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée : écrivez une nouvelle demande si besoin.'; end if;
  if r is null then raise exception 'Écrivez votre réponse.'; end if;
  q := regexp_replace(t.libelle, '^Répondre à (la question|la proposition) : ', '');
  insert into demande_messages (demande_id, contenu, interne)
  values (t.demande_id, left(q, 300) || E'\n→ ' || r, false);      -- notifie l'équipe et relance le parcours (_famille_a_agi)
  update taches_famille set faite_le = now(), faite_par = auth.uid(), reponse = r, repondu_le = now() where id = p_tache;
end $$;

-- La famille voit sa réponse sous la ligne (et la consigne d'équipe n'y figure jamais)
create or replace function public.suivi_famille(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare dp demande_parcours;
begin
  if not (_est_famille_demande(p_demande) or peut_repondre_demande(p_demande)) then raise exception 'Demande introuvable.'; end if;
  select * into dp from demande_parcours where demande_id = p_demande;
  return jsonb_build_object(
    'etape', (select e.titre_famille from parcours_etapes e where e.parcours_cle = dp.parcours_cle and e.ordre = dp.etape_ordre),
    'attendu_de', dp.attendu_de,
    'echeance_le', dp.echeance_le,
    'ce_que_vous_devez_faire', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'type', t.type, 'libelle', t.libelle, 'detail', t.detail,
                        'lien', t.lien, 'fiche', t.fiche_cle, 'service_id', t.service_id, 'piece_id', t.piece_id, 'echeance', t.echeance,
                        'faite_le', t.faite_le, 'reponse', t.reponse) order by t.ordre), '[]'::jsonb)
                 from taches_famille t where t.demande_id = p_demande and t.annulee_le is null),
    'nous_nous_en_occupons', (select coalesce(jsonb_agg(jsonb_build_object('libelle', t.libelle_famille,
                        'etat', case when t.statut = 'fait' then 'fait' else 'en_cours' end, 'fait_le', t.fait_le) order by t.cree_le), '[]'::jsonb)
                 from taches_internes t where t.demande_id = p_demande and t.libelle_famille is not null and t.statut <> 'annule'),
    'fiches', (select coalesce(jsonb_agg(jsonb_build_object('cle', f.cle, 'titre', f.titre, 'pour_qui', f.pour_qui, 'etapes', f.etapes,
                        'a_garder', f.a_garder, 'lien', f.lien_officiel, 'source', f.source_titre, 'source_date', f.source_date,
                        'verifiee_le', f.consultee_le)), '[]'::jsonb)
                 from fiches_demarches f where f.cle in (select t.fiche_cle from taches_famille t where t.demande_id = p_demande and t.annulee_le is null)),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nom', s.nom, 'pour_qui', s.pour_qui, 'telephone', s.telephone,
                        'telephone_note', s.telephone_note, 'email', s.email, 'site', s.site, 'adresse', s.adresse, 'horaires', s.horaires,
                        'a_apporter', s.a_apporter, 'limites', s.limites, 'verifie_le', s.verifie_le)), '[]'::jsonb)
                 from services_exterieurs s where s.id in (select t.service_id from taches_famille t where t.demande_id = p_demande and t.annulee_le is null)));
end $$;

-- §9 _demandes_controle fusionnée --------------------------------------------------------------------
-- cas limites §10 (doublons, rafales) + demandes-familles B3 (pour_qui, accord_personne ne sont pas des réponses de santé)
-- + deuil (pas de case d'accord : seul le pôle Solidarité lit, rien n'est annoncé sans accord)
-- + aînés §4 / D27 (santé faite par un aidant pour un adulte qui a un compte : seulement s'il l'a permis)
create or replace function public._demandes_controle() returns trigger
language plpgsql security definer set search_path = public as $$
declare fin date; num text; rep jsonb;
begin
  if tg_op <> 'INSERT' or auth.uid() is null then return new; end if;
  if not a_signe_charte() then
    raise exception 'La demande n’est pas partie : la charte n’est pas encore signée. Signez-la depuis votre espace, ou appelez-nous.'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  if not porte_la_carte() then
    select carte_valide_jusquau into fin from profils where id = auth.uid();
    raise exception '%', case when fin is not null and fin < current_date
        then 'La demande n’est pas partie : votre carte a expiré le ' || to_char(fin, 'DD/MM/YYYY') || '. Renouvelez-la depuis votre espace, ou appelez-nous.'
        else 'La demande n’est pas partie : votre carte de membre n’est pas encore active. Appelez-nous, nous la saisissons avec vous.' end
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  if new.pour_personne_id is not null and not (est_referent_de(new.pour_personne_id) or gere_personne(new.pour_personne_id)) then
    raise exception 'La demande n’est pas partie : vous ne suivez pas encore cette personne dans votre famille. Faites la demande « pour moi » et précisez pour qui, ou demandez à être ajouté à son suivi.'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  if new.pour_personne_id is not null and exists (select 1 from services s where s.id = new.service_id and coalesce(s.confidentiel, false))
     and lower(btrim(coalesce(new.motif, ''))) <> 'deuil'
     and exists (select 1 from personnes x where x.id = new.pour_personne_id and x.profil_id is not null and x.profil_id <> auth.uid())
     and not gere_personne(new.pour_personne_id)
     and not exists (select 1 from suivi_referents r where r.personne_id = new.pour_personne_id and r.profil_id = auth.uid() and r.sante_partagee) then
    raise exception 'La demande n’est pas partie : pour une demande de santé, la personne doit d’abord accepter que vous suiviez aussi sa santé (Moi › Une personne m’aide). Vous pouvez faire la demande « pour moi » et l’appeler ensemble.'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  rep := case when jsonb_typeof(new.reponses) = 'object' then new.reponses - 'pour_qui' - 'accord_personne' - 'annonce' else new.reponses end;
  if exists (select 1 from services s where s.id = new.service_id and coalesce(s.confidentiel, false))
     and new.accord_sante_le is null
     and lower(btrim(coalesce(new.motif, ''))) <> 'deuil'
     and exists (select 1 from guides g where g.service_id = new.service_id and g.accord is not null
                    and (new.motif is null or g.motif = new.motif))
     and (case when jsonb_typeof(rep) = 'object'
               then exists (select 1 from jsonb_each(rep) e
                             where e.value not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb, 'false'::jsonb))
               else rep is not null and rep not in ('null'::jsonb, '[]'::jsonb) end) then
    raise exception 'La demande n’est pas partie : cochez d’abord la case d’accord (les personnes du pôle Solidarité qui suivent votre demande liront vos réponses).'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  -- Pas de demande en double (même besoin, même personne, encore ouverte), pas de rafale. Un deuil n'est jamais bloqué.
  if not est_equipe_bo() and lower(btrim(coalesce(new.motif, ''))) <> 'deuil' then
    select d.numero into num from demandes d
     where d.auteur_id = auth.uid() and d.service_id = new.service_id
       and coalesce(d.motif, '') = coalesce(new.motif, '')
       and d.pour_personne_id is not distinct from new.pour_personne_id
       and d.statut not in ('resolue','close') and d.created_at > now() - interval '30 days'
     order by d.created_at desc limit 1;
    if found then
      raise exception 'Vous avez déjà une demande en cours pour cela (dossier %). Écrivez-y depuis « Mes demandes » : la même équipe vous répond.', coalesce(num, 'en cours')
        using errcode = '42501', hint = 'dk_demande_refusee';
    end if;
    if (select count(*) from demandes where auteur_id = auth.uid() and created_at > now() - interval '24 hours') >= 10 then
      raise exception 'Vous avez déjà envoyé 10 demandes aujourd’hui. Pour une urgence, appelez la maison.'
        using errcode = '42501', hint = 'dk_demande_refusee';
    end if;
  end if;
  -- Un deuil est urgent d'office
  if lower(btrim(coalesce(new.motif, ''))) = 'deuil' and new.service_id = 'sante' then new.urgente := true; end if;
  return new;
end $$;

-- §10 Notifications à la création ; suivi côté famille -------------------------------------------------
create or replace function public._notif_demande_creee() returns trigger
language plpgsql security definer set search_path = public as $$
declare svc text; v_pole_nom text; vide boolean; dir uuid[]; perm uuid[];
begin
  begin
    select nom into svc from services where id = new.service_id;
    select nom into v_pole_nom from poles where id = new.pole_id;
    if _est_deuil(new) then
      -- Deuil : direction Solidarité (lit la demande) et permanence décès (titulaire, suppléant), même la nuit (type deuil.*)
      dir := destinataires_pole(new.pole_id, true);
      perm := _permanence_deces();
      perform _notifier_equipe(dir, new, 'deuil.nouvelle', coalesce(new.numero || ' · ', '') || 'Décès signalé : appelez la famille',
        null, 'demande:' || new.id || ':nouvelle', 2::smallint, true);
      perform notifier(array(select x from unnest(perm) x where not (x = any(dir))), 'deuil.permanence',
        coalesce(new.numero || ' · ', '') || 'Décès signalé : la permanence appelle la famille', null, '/admin',
        'deuil:' || new.id || ':palier:0', 2::smallint, true);
      return null;
    end if;
    vide := not exists (select 1 from pole_membres m where m.pole_id = new.pole_id and m.fonction in ('responsable','adjoint','charge_mission'));
    perform _notifier_equipe(destinataires_pole(new.pole_id, coalesce(new.sante, false)), new, 'demande.nouvelle',
      case when new.sante then coalesce(new.numero || ' · ', '') || 'Une demande confidentielle attend un référent Solidarité'
           when vide then 'Pôle ' || coalesce(v_pole_nom, new.pole_id) || ' sans équipe : ' || coalesce(new.numero, 'nouvelle demande') || ' · nommez une personne ou réorientez'
           else coalesce(new.numero || ' · ', '') || 'Nouvelle demande' || coalesce(' : ' || svc, '') end,
      case when new.sante or vide then null else left(new.objet, 140) end,
      'demande:' || new.id || ':nouvelle',
      (case when new.urgente then 2 else 1 end)::smallint, coalesce(new.sante, false));
  exception when others then raise log '_notif_demande_creee : %', sqlerrm;
  end;
  return null;
end $$;

-- G13 : délai affiché = échéance réelle du parcours ; « attendu de » pour ne pas promettre une réponse quand on attend la famille
drop function if exists public.suivi_demande(uuid);
create or replace function public.suivi_demande(p_id uuid)
returns table(referent_prenom text, pole_nom text, statut text, delai_texte text, en_retard boolean, numero text, echeance_le timestamptz, attendu_de text)
language sql stable security definer set search_path = public as $$
  select nullif(btrim(r.prenom), ''), o.nom, d.statut::text,
         case when d.statut in ('resolue','close') or coalesce(dp.attendu_de, 'equipe') <> 'equipe' then null
              when ech.e is null then case when d.urgente then 'Réponse sous 24 h' else 'Réponse sous 3 jours ouvrés' end
              when ech.e < now() then null
              when ech.e < now() + interval '20 hours' then 'Réponse avant ' || to_char(ech.e at time zone 'Europe/Paris', 'HH24" h "MI')
              else 'Réponse d’ici le ' || to_char(ech.e at time zone 'Europe/Paris', 'DD/MM') end,
         case when d.statut in ('resolue','close') then false
              when dp.demande_id is not null and dp.attendu_de = 'equipe' and dp.echeance_le is not null then dp.echeance_le < now()
              else _demande_en_retard(d.id) end,
         d.numero, ech.e, dp.attendu_de
    from demandes d
    left join profils r on r.id = d.referent_id
    left join poles o on o.id = d.pole_id
    left join demande_parcours dp on dp.demande_id = d.id
    cross join lateral (select case when d.statut in ('resolue','close') then null
                                    else coalesce(dp.echeance_le, _echeance_etape(_parcours_de_demande(d.id), 1::smallint, d.urgente, d.created_at)) end as e) ech
   where d.id = p_id and _est_famille_demande(p_id);
$$;

-- §11 À traiter --------------------------------------------------------------------------------------
-- marquer_accueilli : écrite par le lot L4 (bureau A2), appliqué avant L2. Créée ici seulement si elle manque (même signature).
do $do$ begin
  if to_regprocedure('public.marquer_accueilli(uuid)') is null then
    execute $f$
create function public.marquer_accueilli(p_profil uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (est_secretariat() or est_gouvernement() or est_direction_bureau()) then raise exception 'Réservé au bureau.'; end if;
  perform set_config('dk.systeme', '1', true);
  update profils set accueilli_le = now(), accueilli_par = auth.uid() where id = p_profil and accueilli_le is null;
  perform set_config('dk.systeme', '0', true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id) values (auth.uid(), nom_affiche(auth.uid()), 'accueil', 'profils', p_profil::text);
end $$;
    $f$;
  end if;
end $do$;

-- mes_a_traiter (dossiers des adhérents) : retard selon le parcours, numéro DOS- dans le titre, colonne « urgente » à la fin (compatible),
-- nouvel inscrit → dossier et « accueilli » (bureau A2), ligne « Décès signalé » pour la permanence.
drop function if exists public.mes_a_traiter();
create or replace function public.mes_a_traiter()
returns table(type text, titre text, pole_id text, depuis timestamptz, en_retard boolean, qui text, url text, bouton text,
              personne_id uuid, profil_id uuid, prenom text, pour_prenom text, demande_id uuid, urgente boolean)
language sql stable security definer set search_path = public as $$
  with moi as (
    select p.id, p.fonction_bureau, est_gouvernement() as gouv, est_secretariat() as secr, _est_commission() as comm, _est_permanence() as perm
      from profils p where p.id = auth.uid()
  ), lignes as (
    select 'demande'::text as type,
           coalesce(d.numero || ' · ', '') || coalesce(s.nom || ' : ', '') || left(d.objet, 100) as titre,
           d.pole_id, d.created_at as depuis,
           coalesce((select dp.echeance_le < now() from demande_parcours dp where dp.demande_id = d.id and dp.echeance_le is not null),
                    case when d.urgente then d.created_at < now() - interval '1 day' else _jours_ouvres(d.created_at) > 3 end) as en_retard,
           coalesce(nom_affiche(d.referent_id), 'Personne') as qui,
           case when d.pole_id is null then '/admin#demandes/' || d.id else '/admin#pole/' || d.pole_id || '/' || d.id end as url,
           case when d.referent_id is null then 'Prendre en charge' else 'Ouvrir' end as bouton,
           d.id as demande_id, null::uuid as lp, coalesce(d.urgente, false) as urgente
      from demandes d left join services s on s.id = d.service_id
     where d.statut not in ('resolue','close') and (d.statut = 'nouvelle' or d.referent_id is null) and traite_demande(d.id)
    union all
    select 'demande_reponse', coalesce(d.numero || ' · ', '') || 'Réponse attendue : ' || left(d.objet, 90), d.pole_id, m.created_at, true,
           coalesce(nom_affiche(d.referent_id), 'Personne'),
           case when d.pole_id is null then '/admin#demandes/' || d.id else '/admin#pole/' || d.pole_id || '/' || d.id end,
           'Répondre', d.id, null::uuid, coalesce(d.urgente, false)
      from demandes d
      cross join lateral (select x.auteur_id, x.created_at from demande_messages x
                           where x.demande_id = d.id and not coalesce(x.interne, false)
                           order by x.created_at desc limit 1) m
     where d.statut not in ('resolue','close') and d.statut <> 'nouvelle' and d.referent_id is not null
       and traite_demande(d.id) and m.created_at < now() - case when d.urgente then interval '4 hours' else interval '2 days' end
       and m.auteur_id = any(_famille_demande(d.id))
    union all
    -- Permanence décès : un deuil urgent sans personne en main et pas encore appelé (la permanence ne lit pas la demande)
    select 'deces_permanence', coalesce(d.numero || ' · ', '') || 'Décès signalé : appelez la famille', 'solidarite', d.created_at,
           d.created_at < now() - interval '30 minutes', 'Permanence décès', '/admin', 'Appeler la famille', d.id, null::uuid, true
      from demandes d cross join moi
     where moi.perm and _est_deuil(d) and d.statut not in ('resolue','close') and d.created_at > now() - interval '3 days'
       and d.referent_id is null and not traite_demande(d.id)
       and not exists (select 1 from permanence_appels a where a.demande_id = d.id and a.joint)
    union all
    select 'cagnotte_sortie', 'Sortie d’argent à valider : ' || c.titre || ' (' || to_char(s.montant, 'FM999999990.00') || ' €)',
           'finances', s.demande_le, s.demande_le < now() - interval '1 day',
           'Demandée par ' || coalesce(nom_affiche(s.demande_par), 'un membre'), '/admin#finances/cagnottes', 'Valider', null::uuid, null::uuid, false
      from cagnotte_sorties s join cagnottes c on c.id = s.cagnotte_id cross join moi
     where s.statut = 'a_valider' and s.demande_par is distinct from moi.id
       and s.president_par is distinct from moi.id and s.tresorier_par is distinct from moi.id
       and ((moi.fonction_bureau in ('president','vice_president') and s.president_par is null)
         or (moi.fonction_bureau in ('tresorier','tresorier_adjoint') and s.tresorier_par is null))
    union all
    select 'mot_joola', 'Mot joola à vérifier : « ' || left(w.mot, 60) || ' »', 'culture', w.created_at,
           w.created_at < now() - interval '7 days', coalesce('Proposé par ' || nom_affiche(w.propose_par), ''), '/admin#mots', 'Vérifier', null::uuid, null::uuid, false
      from mots_joola w where w.statut in ('propose','a_verifier') and gere_mots_joola()

    -- (les ressources proposées ne sont plus ici : elles se trient en lot, a_trier() / trier_a_trier())
    union all
    select 'avenir_depose', 'Dossier du Fonds d’avenir à instruire : ' || coalesce(a.numero, ''), null::text,
           coalesce(a.depose_le, a.updated_at), coalesce(a.depose_le, a.updated_at) < now() - interval '7 days',
           'Commission', '/admin#avenir', 'Instruire', null::uuid, null::uuid, false
      from dossiers_avenir a cross join moi
     where moi.comm and a.statut = 'depose' and a.profil_id <> moi.id
    union all
    select 'avenir_vote', 'Vote attendu : dossier ' || coalesce(a.numero, ''), null::text, a.updated_at, false,
           'Commission', '/admin#avenir', 'Voter', null::uuid, null::uuid, false
      from dossiers_avenir a cross join moi
     where moi.comm and a.statut in ('instruction','audition','deliberation','reporte') and a.profil_id <> moi.id
       and (a.audition_le is null or a.audition_le <= now())
       and not exists (select 1 from votes_avenir v where v.dossier_id = a.id and v.votant = moi.id)
    union all
    select 'accompagnement', 'Accompagnateur à décider : ' || nom_affiche(ac.profil_id) || ' · ' || left(e.titre, 60),
           e.pole_id, ac.created_at, e.debut < now() + interval '3 days', 'Organisateurs',
           '/admin#pole/' || coalesce(e.pole_id, '') || '/activites/' || e.id, 'Décider', null::uuid, null::uuid, false
      from accompagnements ac join evenements e on e.id = ac.evenement_id
     where ac.statut = 'volontaire' and e.debut > now() and e.statut = 'publie' and peut_gerer_evenement(e.id)
    union all
    -- Bureau A2 : le nouvel inscrit ouvre son dossier ; « Accueilli » ferme la ligne pour tout le bureau
    select 'nouvel_inscrit', 'Nouvel inscrit : ' || nom_affiche(p.id) || coalesce(' · ' || p.numero_membre, ''), null::text,
           p.charte_signee_le, false, null::text, '/admin#dossier/m/' || p.id, 'Ouvrir le dossier', null::uuid, p.id, false
      from profils p cross join moi
     where (moi.secr or moi.fonction_bureau = 'president') and p.id <> moi.id
       and p.charte_signee_le > now() - interval '14 days' and p.accueilli_le is null
    union all
    select 'village', 'Village à valider : ' || v.nom, 'village', v.created_at, v.created_at < now() - interval '7 days',
           coalesce('Proposé par ' || nom_affiche(v.propose_par), ''), '/admin#villages', 'Valider', null::uuid, null::uuid, false
      from villages v cross join moi
     where not v.valide and v.ecarte_le is null and (moi.gouv or moi.secr)
    union all
    select 'pole_sans_direction',
           'Pôle ' || o.nom || ' sans responsable ni adjoint'
             || case when count(d.id) > 0 then ' : ' || count(d.id) || ' demande(s) en attente' else ' : nommez-en un' end,
           o.id, coalesce(min(d.created_at), now()), true, 'Personne', '/admin#equipe', 'Nommer', null::uuid, null::uuid, false
      from poles o cross join moi
      left join demandes d on d.pole_id = o.id and d.statut not in ('resolue','close') and not coalesce(d.sante, false)
     where moi.gouv
       and not exists (select 1 from pole_membres m where m.pole_id = o.id and m.fonction in ('responsable','adjoint'))
     group by o.id, o.nom
    having count(d.id) > 0 or o.id = 'solidarite'
  )
  select l.type, l.titre, l.pole_id, l.depuis, coalesce(l.en_retard, false), l.qui, l.url, l.bouton,
         case when l.type = 'deces_permanence' then null else coalesce(d.beneficiaire_id, _personne_de(l.lp)) end,
         case when l.type = 'deces_permanence' then null else coalesce(d.auteur_id, l.lp) end,
         case when l.type = 'deces_permanence' then null
              else nullif(initcap(split_part(btrim(coalesce(x.prenom, (select pp.prenom from profils pp where pp.id = l.lp), '')), ' ', 1)), '') end,
         case when l.type <> 'deces_permanence' and d.pour_personne_id is not null and d.auteur_id is distinct from _profil_de_personne(d.pour_personne_id)
              then nullif(initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)), '') end,
         l.demande_id, coalesce(l.urgente, false)
    from lignes l
    left join demandes d on d.id = l.demande_id
    left join personnes x on x.id = d.beneficiaire_id
   order by coalesce(l.urgente, false) desc, coalesce(l.en_retard, false) desc, l.depuis asc nulls last;
$$;

drop function if exists public.mes_a_traiter_parcours();
create or replace function public.mes_a_traiter_parcours()
returns table(type text, titre text, pole_id text, depuis timestamptz, en_retard boolean, qui text, url text, bouton text,
              personne_id uuid, profil_id uuid, prenom text, pour_prenom text, demande_id uuid, urgente boolean)
language sql stable security definer set search_path = public as $$
  with lignes as (
    select 'tache_interne'::text as type, coalesce(x.numero || ' · ', '') || t.libelle as titre, x.pole_id, t.echeance as depuis,
           t.echeance < now() as en_retard, 'vous'::text as qui,
           '/admin#pole/' || x.pole_id || '/' || x.id || '#tache-' || t.id as url, 'Faire'::text as bouton, x.id as demande_id, coalesce(x.urgente, false) as urgente
      from taches_internes t join demandes x on x.id = t.demande_id
     where t.statut = 'a_faire' and t.responsable_id = auth.uid() and x.statut not in ('resolue','close')
       and peut_repondre_demande(x.id)
    union all
    select 'dossier_echeance', coalesce(x.numero || ' · ', '') || coalesce(x.motif, x.objet),
           x.pole_id, dp.echeance_le, dp.echeance_le < now(), coalesce(nom_affiche(x.referent_id), 'sans référent'),
           '/admin#pole/' || x.pole_id || '/' || x.id, 'Prochaine étape', x.id, coalesce(x.urgente, false)
      from demande_parcours dp join demandes x on x.id = dp.demande_id
     where dp.attendu_de = 'equipe' and x.statut not in ('resolue','close') and dp.echeance_le < now() + interval '12 hours'
       and peut_repondre_demande(x.id) and (x.referent_id = auth.uid() or x.referent_id is null or dirige_le_pole(x.pole_id))
    union all
    -- G5 : la famille se tait après deux rappels : le dossier revient, pour appeler ou clore
    select 'dossier_silence', coalesce(x.numero || ' · ', '') || 'Sans nouvelles de la famille depuis '
             || greatest(1, extract(day from now() - coalesce(dp.derniere_relance_le, dp.maj_le))::int) || ' j : appeler ou clore',
           x.pole_id, coalesce(dp.derniere_relance_le, dp.maj_le), true, coalesce(nom_affiche(x.referent_id), 'sans référent'),
           '/admin#pole/' || x.pole_id || '/' || x.id, 'Décider', x.id, coalesce(x.urgente, false)
      from demande_parcours dp join demandes x on x.id = dp.demande_id
     where dp.attendu_de = 'famille' and dp.relances >= 2 and dp.echeance_le < now() and x.statut not in ('resolue','close')
       and peut_repondre_demande(x.id) and (x.referent_id = auth.uid() or (x.referent_id is null and dirige_le_pole(x.pole_id))
                                             or (dirige_le_pole(x.pole_id) and dp.relances >= 3))
    union all
    select 'tache_en_retard_pole', coalesce(x.numero || ' · ', '') || t.libelle, x.pole_id, t.echeance, true, nom_affiche(t.responsable_id),
           '/admin#pole/' || x.pole_id || '/' || x.id || '#tache-' || t.id, 'Réattribuer', x.id, coalesce(x.urgente, false)
      from taches_internes t join demandes x on x.id = t.demande_id
     where t.statut = 'a_faire' and t.echeance < now() and t.responsable_id <> auth.uid() and dirige_le_pole(x.pole_id)
       and peut_repondre_demande(x.id) and x.statut not in ('resolue','close')
    union all
    select 'a_revoir', count(*) || ' contenu(s) à revoir', z.pole_id, min(z.revue)::timestamptz, false, 'direction du pôle', '/admin#a-revoir', 'Revoir', null::uuid, false
      from (select pole_id, prochaine_revue revue from fiches_demarches where statut <> 'archive' and (prochaine_revue <= current_date + 30 or statut in ('a_valider','a_reverifier'))
            union all select pole_id, prochaine_revue from services_exterieurs where statut <> 'archive' and (prochaine_revue <= current_date + 30 or statut in ('a_valider','a_reverifier'))
            union all select pole_id, prochaine_revue from modeles_reponse where statut <> 'archive' and (prochaine_revue <= current_date + 30 or statut = 'a_reverifier')) z
     where (z.pole_id is not null and dirige_le_pole(z.pole_id)) or (z.pole_id is null and est_gouvernement())
     group by z.pole_id
  )
  select l.type, l.titre, l.pole_id, l.depuis, coalesce(l.en_retard, false), l.qui, l.url, l.bouton,
         d.beneficiaire_id, d.auteur_id,
         nullif(initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)), ''),
         case when d.pour_personne_id is not null and d.auteur_id is distinct from _profil_de_personne(d.pour_personne_id)
              then nullif(initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)), '') end,
         l.demande_id, coalesce(l.urgente, false)
    from lignes l
    left join demandes d on d.id = l.demande_id
    left join personnes x on x.id = d.beneficiaire_id
   order by coalesce(l.urgente, false) desc, coalesce(l.en_retard, false) desc, l.depuis asc nulls last;
$$;

-- §12 Relances ------------------------------------------------------------------------------------------
-- Le bureau qui reçoit les alertes d'un pôle vide : présidence et gouvernement (sinon les administrateurs)
create or replace function public._alerte_bureau() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce((select array_agg(p.id) from profils p where p.fonction_bureau = 'president' or p.role = 'gouvernement'),
                  (select array_agg(p.id) from profils p where p.role = 'admin'), '{}');
$$;

create or replace function public._pole_a_une_equipe(p_pole text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from pole_membres m where m.pole_id = p_pole and m.fonction in ('responsable','adjoint','charge_mission'));
$$;

create or replace function public.relancer_dossiers() returns jsonb
language plpgsql security definer set search_path = public as $$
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
              and (x.referent_id is not null or _pole_a_une_equipe(x.pole_id)) loop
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
end $$;

-- Deuil urgent sans personne en main : la permanence est relancée, jour et nuit (seul cas permis la nuit).
--   20 min : titulaire et suppléant ; 1 h : direction Solidarité et permanence ; 3 h : tous, une dernière fois.
-- S'arrête dès qu'un référent est nommé ou que la permanence a noté « famille jointe ».
create or replace function public.relancer_deuils() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_depart timestamptz; perm uuid[] := _permanence_deces(); dir uuid[]; p int; age interval;
begin
  begin
    select nullif(btrim(valeur), '')::timestamptz into v_depart from reglages where cle = 'relances_depart';
  exception when others then v_depart := null;
  end;
  if v_depart is null then return jsonb_build_object('actif', false); end if;
  dir := destinataires_pole('solidarite', true);
  for r in select d.* from demandes d
            where d.statut not in ('resolue','close') and d.urgente and _est_deuil(d) and d.referent_id is null
              and d.created_at > greatest(now() - interval '2 days', v_depart)
              and not exists (select 1 from permanence_appels a where a.demande_id = d.id and a.joint) loop
    age := now() - r.created_at;
    p := case when age >= interval '3 hours' then 3 when age >= interval '1 hour' then 2 when age >= interval '20 minutes' then 1 else 0 end;
    continue when p = 0;
    perform notifier(case when p = 1 then perm else array(select distinct x from unnest(perm || dir) x) end, 'deuil.relance',
      coalesce(r.numero || ' · ', '') || 'Décès signalé il y a ' || case when age < interval '1 hour' then extract(minute from age)::int || ' min'
                                                                      else floor(extract(epoch from age) / 3600)::int || ' h' end
      || ' : personne n’a encore rappelé la famille', null, '/admin', 'deuil:' || r.id || ':palier:' || p, 2::smallint, true);
    n := n + 1;
  end loop;
  return jsonb_build_object('actif', true, 'relances', n);
end $$;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('dk-relances-deuil', '*/10 * * * *', 'select public.relancer_deuils()');
  end if;
end $$;

-- §13 Guides et étapes ------------------------------------------------------------------------------------
-- CAF : la photo du courrier dès l'envoi et la date limite (comme « Courrier à comprendre »)
update public.guides set pieces = 'au_depot', pieces_types = '{courrier}' where cle = 'demarches:caf' and pieces <> 'au_depot';
update public.guides set questions = questions || '[{"id":"date_limite","type":"texte","source":"date_future","label":"Y a-t-il une date limite écrite sur le courrier ?","aide":"Recopiez seulement la date.","options":[]}]'::jsonb
 where cle = 'demarches:caf' and not questions @> '[{"id":"date_limite"}]';
-- Deuil : pas de case d'accord (seul le pôle Solidarité lit, rien n'est annoncé sans accord) ; titres des étapes
update public.guides set accord = null, urgence = true where cle = 'sante:deuil' and accord is not null;
update public.parcours_etapes set titre_famille = 'Nous restons à vos côtés' where parcours_cle = 'sante:deuil' and code = 'suivi';
update public.parcours_etapes set titre_famille = 'Point d’étape et suite de l’accompagnement' where parcours_cle = 'sante:deuil' and code = 'cloture';
update public.parcours_etapes set titre_famille = 'La famille Diémé Kunda est avec vous' where parcours_cle = 'sante:deuil' and code = 'accueil';
-- Notes de délai lisibles par l'équipe : plus de jargon interne (« proposition B3 », « M3 vise… »)
update public.parcours_etapes set delai_note = btrim(regexp_replace(regexp_replace(delai_note,
         '\s*\((proposition[^)]*|M3[^)]*|M4[^)]*)\)', '', 'g'), '\(B3 : J\+21\)', '(au bout de 21 jours)', 'g'))
 where delai_note ~ '\((proposition|M3|M4|B3)';

-- §14 Lien avec le lot culture (rassemblement du deuil) ---------------------------------------------------
-- {disponible : le lot culture est en place, id : le rassemblement ouvert pour cette demande (ou null)}. Jamais d'erreur.
drop function if exists public.rassemblement_de_demande(uuid);
create or replace function public.rassemblement_de_demande(p_demande uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  if not (_est_famille_demande(p_demande) or traite_demande(p_demande)) then return null; end if;
  if to_regclass('public.rassemblements') is null then return jsonb_build_object('disponible', false, 'id', null); end if;
  execute 'select id from public.rassemblements where demande_id = $1 and clos_le is null order by cree_le desc limit 1' into v using p_demande;
  return jsonb_build_object('disponible', true, 'id', v);
end $$;

-- §16 « À trier » : ressources et offres proposées, traitées EN LOT (décision du président, 27/12 11 h 04) -------------
-- « À traiter » ne garde que les dossiers des adhérents. Les ressources (veille, bonnes adresses) et les offres de la famille
-- à relire se trient en lot. Précision du président (11 h 08) : VALIDER n'est pas DIFFUSER. Décisions en lot :
--   garder (validée, rangée dans la bibliothèque du pôle, réutilisable), écarter, plus tard (7 jours) ;
--   puis, une ou plusieurs destinations : envoyer aux personnes concernées (ciblage, aperçu du nombre avant l'envoi,
--   seulement celles qui ont accepté le partage avec les pôles, jamais de santé hors Solidarité, par notifier() :
--   type « ressource.recommandee », catégorie « ressources » du lot L3, pas la nuit) ; mettre en avant sur l'accueil (date de fin).
-- Ce qui est daté et passé expire tout seul.
-- Contrat L6 (accueil) : ressources/offres_pro.mise_en_avant, mise_en_avant_jusqu_au, mise_en_avant_par, mise_en_avant_le ;
--   lecture : mises_en_avant(p_limite). Contrat L3 (notifications) : type 'ressource.recommandee', priorité 0, clé 'ressource:<id>'
--   (une par famille) ; trace des envois : table ressource_envois.
alter table public.ressources add column if not exists mise_en_avant boolean not null default false;
alter table public.ressources add column if not exists mise_en_avant_jusqu_au date;
alter table public.ressources add column if not exists mise_en_avant_par uuid references public.profils(id) on delete set null;
alter table public.ressources add column if not exists mise_en_avant_le timestamptz;
alter table public.ressources add column if not exists a_trier_apres timestamptz;
alter table public.offres_pro add column if not exists mise_en_avant boolean not null default false;
alter table public.offres_pro add column if not exists mise_en_avant_jusqu_au date;
alter table public.offres_pro add column if not exists mise_en_avant_par uuid references public.profils(id) on delete set null;
alter table public.offres_pro add column if not exists mise_en_avant_le timestamptz;
alter table public.offres_pro add column if not exists a_trier_apres timestamptz;

-- Peut trier les offres : direction Entrepreneuriat (ou, sans elle, bureau et secrétariat : règle du lot L8 si elle existe)
create or replace function public._trie_offres() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v boolean;
begin
  if to_regprocedure('public.peut_relire_emploi()') is not null then execute 'select public.peut_relire_emploi()' into v; return coalesce(v, false) or est_gouvernement(); end if;
  return est_gouvernement() or dirige_le_pole('entrepreneuriat');
end $$;

-- Ce qui est daté et passé sort tout seul de la liste (et de la page d'accueil)
create or replace function public._expirer_a_trier() returns integer
language plpgsql security definer set search_path = public as $$
declare n int := 0; m int := 0;
begin
  update ressources set statut = 'archivee', updated_at = now() where statut = 'proposee' and date_limite < current_date;
  get diagnostics n = row_count;
  update ressources set mise_en_avant = false where mise_en_avant and (mise_en_avant_jusqu_au < current_date or statut <> 'validee' or date_limite < current_date);
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'offres_pro' and column_name = 'date_limite') then
    perform set_config('dk.systeme', '1', true);
    execute 'update public.offres_pro set statut = ''fermee'', updated_at = now() where statut in (''a_valider'',''ouverte'') and (date_limite < current_date or fin < current_date)';
    get diagnostics m = row_count;
    perform set_config('dk.systeme', '0', true);
  else
    update offres_pro set statut = 'fermee', updated_at = now() where statut = 'ouverte' and fin < current_date;
    get diagnostics m = row_count;
  end if;
  update offres_pro set mise_en_avant = false where mise_en_avant and (mise_en_avant_jusqu_au < current_date or statut <> 'ouverte');
  return n + m;
end $$;

-- Liste compacte à trier (ce que je peux décider) ; « plus tard » la cache 7 jours
create or replace function public.a_trier(p_pole text default null)
returns table(objet text, id uuid, titre text, detail text, pole_id text, propose_par text, cree_le timestamptz, date_limite date, lien text)
language plpgsql volatile security definer set search_path = public as $$
declare offres_v8 boolean := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'offres_pro' and column_name = 'valide_par');
begin
  if auth.uid() is null then raise exception 'Réservé à l’équipe.'; end if;
  perform _expirer_a_trier();
  return query
    select 'ressource'::text, r.id, r.titre, left(concat_ws(' · ', r.organisme, r.lieu, r.zone), 200), r.pole_id,
           case when r.source = 'agent' then 'Veille' else nom_affiche(r.propose_par) end, r.created_at, r.date_limite, r.lien
      from ressources r
     where r.statut = 'proposee' and (r.a_trier_apres is null or r.a_trier_apres <= now())
       and (est_equipe_pole(r.pole_id) or est_gouvernement()) and (p_pole is null or r.pole_id = p_pole);
  if offres_v8 and _trie_offres() and (p_pole is null or p_pole = 'entrepreneuriat') then
    return query execute
      'select ''offre''::text, o.id, o.titre, left(concat_ws('' · '', o.structure, o.secteur, o.ville), 200), ''entrepreneuriat''::text,
              ''Un membre de la famille''::text, o.created_at, coalesce(o.date_limite, o.fin), null::text
         from public.offres_pro o where o.statut = ''a_valider'' and (o.a_trier_apres is null or o.a_trier_apres <= now())';
  end if;
end $$;

-- Envois d'une ressource aux personnes concernées (trace, pour ne jamais envoyer deux fois et pour le bilan)
create table if not exists public.ressource_envois (
  id uuid primary key default gen_random_uuid(),
  ressource_id uuid not null references public.ressources(id) on delete cascade,
  criteres jsonb not null default '{}',
  destinataires int not null default 0,
  par uuid references public.profils(id) on delete set null,
  envoye_le timestamptz not null default now());
alter table public.ressource_envois enable row level security;

-- Personnes concernées par une ressource, selon des critères (sinon les publics de la ressource) :
--   {"cibles":["jeune","recherche_emploi","locataire","parent",…], "age_min":16, "age_max":25, "departements":["93","95"], "parents":true}
-- Seulement les familles qui ont accepté le partage avec les pôles ; un code de santé (handicap…) ne sert qu'au pôle Solidarité.
create or replace function public._destinataires_ressource(r ressources, p_criteres jsonb)
returns table(personne_id uuid, destinataire uuid)
language sql stable security definer set search_path = public as $$
  with c as (
    select coalesce((select array_agg(v) from jsonb_array_elements_text(case when jsonb_typeof(p_criteres->'cibles') = 'array' then p_criteres->'cibles' end) v), r.cibles) as cibles,
           coalesce(nullif(p_criteres->>'age_min', '')::int, r.age_min) as amin,
           coalesce(nullif(p_criteres->>'age_max', '')::int, r.age_max) as amax,
           (select array_agg(v) from jsonb_array_elements_text(case when jsonb_typeof(p_criteres->'departements') = 'array' then p_criteres->'departements' end) v) as deps,
           coalesce((p_criteres->>'parents')::boolean, false) as parents,
           r.pole_id = 'solidarite' as sante_permise),
  p as (
    select x.id as personne_id,
           case when x.profil_id is not null and not est_mineur(x.profil_id) then x.profil_id else x.cree_par end as destinataire,
           _cibles(x, exists (select 1 from liens l join personnes e on e.id = l.vers_id where l.de_id = x.id and l.type = 'parent'
                                and not e.decede and _age(e.date_naissance, e.annee_naissance) < 18)) as ses_cibles,
           _age(x.date_naissance, x.annee_naissance) as age
      from personnes x where _personne_partageable(x))
  select distinct on (p.destinataire) p.personne_id, p.destinataire
    from p cross join c
    join profils dp on dp.id = p.destinataire
   where p.destinataire is not null
     and (cardinality(c.cibles) = 0 or 'tout_public' = any(c.cibles)
          or (case when c.sante_permise then p.ses_cibles else array_remove(p.ses_cibles, 'handicap') end)
             && (case when c.sante_permise then c.cibles else array_remove(c.cibles, 'handicap') end))
     and (c.amin is null or coalesce(p.age, 200) >= c.amin)
     and (c.amax is null or coalesce(p.age, -1) <= c.amax)
     and (c.deps is null or dp.departement = any(c.deps))
     and (not c.parents or 'parent' = any(p.ses_cibles))
     and not exists (select 1 from recommandations rc where rc.ressource_id = r.id and rc.destinataire = p.destinataire)
   order by p.destinataire, p.personne_id
   limit 2000;
$$;

-- p_essai = true : APERÇU (nombre de familles qui recevraient), rien n'est envoyé. Sinon : recommandations + notification.
create or replace function public.envoyer_ressource(p_ressource uuid, p_criteres jsonb default '{}'::jsonb, p_essai boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r ressources; n int; dest uuid[];
begin
  select * into r from ressources where id = p_ressource;
  if r.id is null or not (est_equipe_pole(r.pole_id) or est_gouvernement()) then raise exception 'Réservé à l’équipe du pôle.'; end if;
  if r.statut <> 'validee' then raise exception 'Gardez d’abord cette ressource (validation), puis envoyez-la.'; end if;
  if jsonb_typeof(coalesce(p_criteres, '{}'::jsonb)) <> 'object' then raise exception 'Critères invalides.'; end if;
  if r.pole_id <> 'solidarite' and p_criteres->'cibles' ? 'handicap' then
    raise exception 'Un critère de santé ne sert qu’au pôle Solidarité.'; end if;
  select count(*)::int, array_agg(destinataire) into n, dest from _destinataires_ressource(r, coalesce(p_criteres, '{}'::jsonb));
  if coalesce(p_essai, true) then return jsonb_build_object('essai', true, 'destinataires', coalesce(n, 0)); end if;
  if coalesce(n, 0) = 0 then return jsonb_build_object('essai', false, 'destinataires', 0); end if;
  if n > 500 then raise exception 'Plus de 500 familles : précisez les critères (âge, département, public).'; end if;
  insert into recommandations (ressource_id, personne_id, destinataire, par)
  select r.id, d.personne_id, d.destinataire, auth.uid() from _destinataires_ressource(r, coalesce(p_criteres, '{}'::jsonb)) d
  on conflict (ressource_id, personne_id, destinataire) do nothing;
  perform notifier(dest, 'ressource.recommandee', left('Pour vous : ' || r.titre, 120),
    left(concat_ws(' · ', r.organisme, case when r.date_limite is not null then 'avant le ' || to_char(r.date_limite, 'DD/MM') end), 300),
    '/espace#ressources', 'ressource:' || r.id, 0::smallint, false);
  insert into ressource_envois (ressource_id, criteres, destinataires, par) values (r.id, coalesce(p_criteres, '{}'::jsonb), n, auth.uid());
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'envoi_ressource', 'ressources', r.id::text, jsonb_build_object('destinataires', n));
  return jsonb_build_object('essai', false, 'destinataires', n);
end $$;

-- Décision en lot. p_elements : [{"objet":"ressource"|"offre","id":"…"}, …] ; p_decision : garder | ecarter | plus_tard
-- (« diffuser » accepté comme « garder », compatibilité). Garder = validée et rangée, rien n'est envoyé ni affiché.
-- Destinations facultatives, seulement avec « garder » : p_accueil (mise en avant jusqu'au p_jusqu_au, sinon la date limite,
-- sinon 14 jours) ; p_envoyer (ressources : envoi aux personnes concernées selon les publics de chaque ressource).
drop function if exists public.trier_a_trier(jsonb, text, boolean, date, text);
create or replace function public.trier_a_trier(p_elements jsonb, p_decision text, p_accueil boolean default false, p_jusqu_au date default null,
  p_motif text default null, p_envoyer boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e jsonb; r ressources; o offres_pro; n int := 0; refus int := 0; v_fin date; n_env int := 0; x jsonb;
        offres_v8 boolean := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'offres_pro' and column_name = 'valide_par');
begin
  if p_decision = 'garder' then p_decision := 'diffuser'; end if;     -- même chose en base : validée
  if p_decision not in ('diffuser','ecarter','plus_tard') then raise exception 'Décision inconnue.'; end if;
  if jsonb_typeof(p_elements) <> 'array' or jsonb_array_length(p_elements) = 0 then raise exception 'Cochez au moins un élément.'; end if;
  if jsonb_array_length(p_elements) > 200 then raise exception 'Deux cents éléments au plus à la fois.'; end if;
  if p_jusqu_au is not null and (p_jusqu_au < current_date or p_jusqu_au > current_date + 90) then
    raise exception 'La mise en avant dure au plus 90 jours.'; end if;
  for e in select value from jsonb_array_elements(p_elements) loop
    if e->>'objet' = 'ressource' then
      select * into r from ressources where id = (e->>'id')::uuid for update;
      if r.id is null or r.statut <> 'proposee' or not (est_equipe_pole(r.pole_id) or est_gouvernement()) then refus := refus + 1; continue; end if;
      v_fin := least(coalesce(p_jusqu_au, r.date_limite, current_date + 14), coalesce(r.date_limite, current_date + 90));
      update ressources set
        statut = case p_decision when 'diffuser' then 'validee' when 'ecarter' then 'refusee' else statut end,
        valide_par = case when p_decision = 'diffuser' then auth.uid() else valide_par end,
        valide_le = case when p_decision = 'diffuser' then now() else valide_le end,
        motif_refus = case when p_decision = 'ecarter' then nullif(left(btrim(coalesce(p_motif, '')), 300), '') else motif_refus end,
        a_trier_apres = case when p_decision = 'plus_tard' then now() + interval '7 days' else null end,
        mise_en_avant = (p_decision = 'diffuser' and coalesce(p_accueil, false)),
        mise_en_avant_jusqu_au = case when p_decision = 'diffuser' and coalesce(p_accueil, false) then v_fin end,
        mise_en_avant_par = case when p_decision = 'diffuser' and coalesce(p_accueil, false) then auth.uid() end,
        mise_en_avant_le = case when p_decision = 'diffuser' and coalesce(p_accueil, false) then now() end,
        updated_at = now()
       where id = r.id;
      if p_decision = 'diffuser' and coalesce(p_envoyer, false) then
        x := envoyer_ressource(r.id, '{}'::jsonb, false);
        n_env := n_env + coalesce((x->>'destinataires')::int, 0);
      end if;
      n := n + 1;
    elsif e->>'objet' = 'offre' and offres_v8 then
      select * into o from offres_pro where id = (e->>'id')::uuid for update;
      if o.id is null or o.statut <> 'a_valider' or not _trie_offres() then refus := refus + 1; continue; end if;
      perform set_config('dk.systeme', '1', true);
      if p_decision = 'plus_tard' then
        update offres_pro set a_trier_apres = now() + interval '7 days' where id = o.id;
      else
        execute 'update public.offres_pro set statut = $2, valide_par = auth.uid(), valide_le = now(), motif_refus = $3, a_trier_apres = null,
                   mise_en_avant = $4, mise_en_avant_jusqu_au = $5, mise_en_avant_par = case when $4 then auth.uid() end,
                   mise_en_avant_le = case when $4 then now() end, updated_at = now() where id = $1'
          using o.id, case when p_decision = 'diffuser' then 'ouverte' else 'refusee' end,
                case when p_decision = 'ecarter' then coalesce(nullif(left(btrim(coalesce(p_motif, '')), 500), ''), 'Cette offre ne correspond pas à ce que la maison diffuse pour le moment.') end,
                (p_decision = 'diffuser' and coalesce(p_accueil, false)),
                case when p_decision = 'diffuser' and coalesce(p_accueil, false) then coalesce(p_jusqu_au, current_date + 14) end;
      end if;
      perform set_config('dk.systeme', '0', true);
      n := n + 1;
    else
      refus := refus + 1;
    end if;
  end loop;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'tri_en_lot', 'a_trier', p_decision,
          jsonb_build_object('nombre', n, 'refuses', refus, 'accueil', coalesce(p_accueil, false), 'envoyes', n_env));
  return jsonb_build_object('traites', n, 'refuses', refus, 'envoyes', n_env);
end $$;

-- Retirer (ou remettre) un élément de la page d'accueil, sans le dépublier
create or replace function public.mettre_en_avant(p_objet text, p_id uuid, p_oui boolean, p_jusqu_au date default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_pole text;
begin
  if p_jusqu_au is not null and (p_jusqu_au < current_date or p_jusqu_au > current_date + 90) then raise exception 'La mise en avant dure au plus 90 jours.'; end if;
  if p_objet = 'ressource' then
    select pole_id into v_pole from ressources where id = p_id and statut = 'validee';
    if v_pole is null or not (est_equipe_pole(v_pole) or est_gouvernement()) then raise exception 'Réservé à l’équipe du pôle, pour une ressource diffusée.'; end if;
    update ressources set mise_en_avant = coalesce(p_oui, false), mise_en_avant_jusqu_au = case when p_oui then coalesce(p_jusqu_au, least(date_limite, current_date + 14), current_date + 14) end,
           mise_en_avant_par = case when p_oui then auth.uid() end, mise_en_avant_le = case when p_oui then now() end where id = p_id;
  elsif p_objet = 'offre' then
    if not _trie_offres() or not exists (select 1 from offres_pro where id = p_id and statut = 'ouverte') then raise exception 'Réservé à la direction Entrepreneuriat, pour une offre publiée.'; end if;
    update offres_pro set mise_en_avant = coalesce(p_oui, false), mise_en_avant_jusqu_au = case when p_oui then coalesce(p_jusqu_au, current_date + 14) end,
           mise_en_avant_par = case when p_oui then auth.uid() end, mise_en_avant_le = case when p_oui then now() end where id = p_id;
  else raise exception 'Objet inconnu.';
  end if;
end $$;

-- Lecture pour la page d'accueil (lot L6) : ce qui est mis en avant aujourd'hui. Membres qui ont signé la charte.
create or replace function public.mises_en_avant(p_limite int default 6)
returns table(objet text, id uuid, titre text, resume text, lien text, pole_id text, jusqu_au date, mis_en_avant_le timestamptz)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'ressource'::text, r.id, r.titre, left(coalesce(r.description, concat_ws(' · ', r.organisme, r.lieu)), 240), r.lien, r.pole_id,
           r.mise_en_avant_jusqu_au, r.mise_en_avant_le
      from ressources r
     where r.mise_en_avant and r.statut = 'validee' and r.mise_en_avant_jusqu_au >= current_date and (r.date_limite is null or r.date_limite >= current_date)
    union all
    select 'offre', o.id, o.titre, left(concat_ws(' · ', o.structure, o.secteur, o.ville), 240), null, 'entrepreneuriat',
           o.mise_en_avant_jusqu_au, o.mise_en_avant_le
      from offres_pro o
     where o.mise_en_avant and o.statut = 'ouverte' and o.mise_en_avant_jusqu_au >= current_date and (o.fin is null or o.fin >= current_date)
  ) x
  where a_signe_charte()
  order by 8 desc nulls last
  limit least(greatest(coalesce(p_limite, 6), 1), 30);
$$;

-- §15 Droits -----------------------------------------------------------------------------------------------
-- Fonctions internes : personne d'autre que les fonctions de la base
revoke all on function public._jour_ouvre(date), public._ajouter_heures_ouvrees(timestamptz, numeric),
  public._echeance_etape(text, smallint, boolean, timestamptz), public._delai_etape(text, smallint, boolean),
  public._permanence_deces(), public._est_permanence(), public._est_deuil(demandes), public._initialiser_parcours(uuid, timestamptz),
  public._famille_a_agi(uuid), public._accord_annonce(uuid), public._parcours_message_equipe(), public._ajuster_statut_parcours(),
  public._notif_demande_maj(), public._champs_modeles(), public._valeurs_demande(uuid), public._piece_recue(),
  public._demandes_controle(), public._notif_demande_creee(), public._alerte_bureau(), public._pole_a_une_equipe(text),
  public.relancer_dossiers(), public.relancer_deuils(), public._trie_offres(), public._expirer_a_trier(), public._destinataires_ressource(ressources, jsonb)
  from public, anon, authenticated;
-- _remplir garde son droit historique (immuable, sans données)
-- Fonctions appelées par le front (comptes connectés seulement)
revoke all on function public.permanence_deces(), public.regler_permanence_deces(uuid, uuid), public.permanence_deces_contact(uuid),
  public.permanence_noter_appel(uuid, boolean, text),
  public.appliquer_actions(uuid, text[], text, jsonb, smallint, uuid[], jsonb, text[]), public.prochaine_etape(uuid),
  public.reorienter_demande(uuid, text), public.marquer_revu(text, text, boolean, text), public.relire_parcours(text),
  public.regler_delai(text, smallint, int, int), public.modifier_contenu(text, text, jsonb), public.reponses_preparees(uuid),
  public.repondre_tache(uuid, text), public.suivi_demande(uuid), public.marquer_accueilli(uuid), public.mes_a_traiter(),
  public.mes_a_traiter_parcours(), public.rassemblement_de_demande(uuid), public.suivi_famille(uuid),
  public.a_trier(text), public.trier_a_trier(jsonb, text, boolean, date, text, boolean), public.mettre_en_avant(text, uuid, boolean, date), public.mises_en_avant(int),
  public.envoyer_ressource(uuid, jsonb, boolean)
  from public, anon;
grant execute on function public.permanence_deces(), public.regler_permanence_deces(uuid, uuid), public.permanence_deces_contact(uuid),
  public.permanence_noter_appel(uuid, boolean, text),
  public.appliquer_actions(uuid, text[], text, jsonb, smallint, uuid[], jsonb, text[]), public.prochaine_etape(uuid),
  public.reorienter_demande(uuid, text), public.marquer_revu(text, text, boolean, text), public.relire_parcours(text),
  public.regler_delai(text, smallint, int, int), public.modifier_contenu(text, text, jsonb), public.reponses_preparees(uuid),
  public.repondre_tache(uuid, text), public.suivi_demande(uuid), public.marquer_accueilli(uuid), public.mes_a_traiter(),
  public.mes_a_traiter_parcours(), public.rassemblement_de_demande(uuid), public.suivi_famille(uuid),
  public.a_trier(text), public.trier_a_trier(jsonb, text, boolean, date, text, boolean), public.mettre_en_avant(text, uuid, boolean, date), public.mises_en_avant(int),
  public.envoyer_ressource(uuid, jsonb, boolean)
  to authenticated;
grant execute on all functions in schema public to service_role;
-- Tables nouvelles : aucune écriture directe ; jours fériés en lecture
revoke all on public.permanence_appels, public.ressource_envois from anon, authenticated;
grant all on public.ressource_envois to service_role;
revoke all on public.jours_feries from anon, authenticated;
grant select on public.jours_feries to authenticated;
grant all on public.permanence_appels, public.jours_feries to service_role;

commit;

-- =====================================================================================================
-- Contrôles après application (lecture seule)
--   select _ajouter_heures_ouvrees('2026-12-31 18:00+01', 48);          -- lundi 04/01/2027 à 9 h (1er janvier et dimanche sautés)
--   select count(*) from modeles_reponse where texte ~ '\{(questions|taches|interne|pieces_recues|pieces_manquantes|reponses|solution)\}' and cle like 'commun:%';  -- 0
--   select count(*) from actions_types where payload->>'libelle_famille' ~* '^nous nous en occupons';   -- 0
--   select jobname, schedule from cron.job where jobname like 'dk-relances%';
-- Retour arrière : les anciennes définitions sont celles de la production du 27/12 (pg_get_functiondef avant application) ;
-- les modèles modifiés sont dans versions_contenus (objet 'modele'), restaurables par modifier_contenu.
-- =====================================================================================================
