-- bureau_releve.sql — branche bureau-releve (30/12/2026), à partir de bac_inst_integ_30_12 (front d108b78).
-- Rapports : vague 7 P76 (bénévole du forum), P10 (jeune de la relève) ; vague 9 P25 (secrétariat), P14.
-- Idempotent. Chaque fonction EXISTANTE remplacée est gardée par le md5 de sa définition dans bac_inst_integ_30_12 :
-- une définition différente est IGNORÉE (notice), rien n'est cassé. Retour arrière : bureau_releve.retour_arriere.sql.
-- Contenu :
--  A. Planning des bénévoles par événement : postes (fiche de poste, chef de poste), créneaux, « Je prends ce créneau »,
--     affectation par l'organisateur, canal d'équipe de l'événement, rappel la veille (pg_cron 18 h), liste du jour.
--     Postes et créneaux du forum du 17/01/2027 amorcés (accueil, scan, caisse, restauration, anciens, installation).
--  B. Scanner : apercu_accueil(ev) — nombre d'inscrits et date d'ouverture de la liste, lisible hors de la fenêtre J-1/J+1
--     (des nombres seulement, aucun nom).
--  C. Nominations : apercu_nomination (récapitulatif avant de confirmer : âge ou « mineur », pôles actuels, ancien titulaire),
--     nommer_au_pole_confirme (garde l'état d'avant) et annuler_nomination (10 minutes, retire la notification non lue).
--     candidats_nomination : âge, badge mineur et pôles actuels pour la liste « Ajouter quelqu'un ».
--  D. mes_acces() dit aussi « mineur » et « accompagne » (référent d'une personne suivie ou intervenant) : les menus suivent
--     le vrai rôle (bénévole des événements ≠ accompagnant ; relève sans scanner ni rapport).
--  E. Secrétariat (P25) : valide les heures de bénévolat (avec trésorerie, présidence, directions de pôle) ; un refus dit qui
--     valide ; heures_a_valider() sans montant ; tuiles_secretariat() (heures à valider, doublons à trancher) ;
--     annuler_accueil() (quelques minutes) ; nouveaux_a_accueillir() (téléphone si autorisé, date, mineur → parent).

begin;

-- ============================================================================ A. Planning des bénévoles
create table if not exists public.benevolat_postes (
  id uuid primary key default gen_random_uuid(),
  evenement_id uuid not null references public.evenements(id) on delete cascade,
  code text not null,
  libelle text not null check (length(btrim(libelle)) between 2 and 80),
  consignes text check (consignes is null or length(consignes) <= 2000),
  rendez_vous text check (rendez_vous is null or length(rendez_vous) <= 200),
  chef_id uuid references public.profils(id) on delete set null,
  prise_libre boolean not null default true,      -- false : seul l'organisateur affecte (ex. la caisse, avec la trésorerie)
  ordre int not null default 100,
  cree_le timestamptz not null default now(),
  unique (evenement_id, code)
);
create table if not exists public.benevolat_creneaux (
  id uuid primary key default gen_random_uuid(),
  poste_id uuid not null references public.benevolat_postes(id) on delete cascade,
  debut timestamptz not null,
  fin timestamptz not null,
  places int not null default 2 check (places between 1 and 50),
  check (fin > debut and fin - debut <= interval '14 hours')
);
create index if not exists benevolat_creneaux_poste_idx on public.benevolat_creneaux (poste_id, debut);
create table if not exists public.benevolat_affectations (
  creneau_id uuid not null references public.benevolat_creneaux(id) on delete cascade,
  profil_id uuid not null references public.profils(id) on delete cascade,
  par uuid references public.profils(id) on delete set null,
  le timestamptz not null default now(),
  rappel_le timestamptz,
  primary key (creneau_id, profil_id)
);
create index if not exists benevolat_affectations_profil_idx on public.benevolat_affectations (profil_id);
create table if not exists public.benevolat_equipes (
  evenement_id uuid primary key references public.evenements(id) on delete cascade,
  canal_id uuid references public.canaux(id) on delete set null,
  responsable_id uuid references public.profils(id) on delete set null
);
alter table public.benevolat_postes enable row level security;
alter table public.benevolat_creneaux enable row level security;
alter table public.benevolat_affectations enable row level security;
alter table public.benevolat_equipes enable row level security;
-- Aucune règle : tout passe par les fonctions ci-dessous (security definer), qui disent pourquoi elles refusent.
revoke all on public.benevolat_postes, public.benevolat_creneaux, public.benevolat_affectations, public.benevolat_equipes from anon, authenticated;

-- Qui organise l'équipe d'un événement : bureau, gouvernement, organisateur, membres du pôle de l'activité, responsable d'équipe désigné
create or replace function public._benev_organise(e uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and not est_mineur(auth.uid()) and (
         est_gouvernement() or est_secretariat() or est_direction_bureau() or peut_gerer_evenement(e)
      or exists (select 1 from evenements x where x.id = e and x.organisateur_id = auth.uid())
      or exists (select 1 from benevolat_equipes q where q.evenement_id = e and q.responsable_id = auth.uid()))
$$;
-- Qui peut tenir un poste : majeur, charte signée, bénévole ou membre d'un pôle (hors relève) ou bureau
create or replace function public._benev_peut_tenir(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p is not null and not est_mineur(p) and exists (select 1 from profils x where x.id = p and x.charte_signee_le is not null
           and x.decede_le is null and x.efface_le is null and x.sortie_le is null
           and (coalesce(x.benevole, false) or x.role in ('gouvernement','admin') or x.fonction_bureau is not null
                or exists (select 1 from pole_membres m where m.profil_id = x.id and m.fonction <> 'jeune_releve')))
$$;
create or replace function public._benev_horaire(d timestamptz, f timestamptz) returns text
language sql immutable set search_path = public, pg_temp as $$
  select to_char(d at time zone 'Europe/Paris', 'FMHH24" h "MI') || '–' || to_char(f at time zone 'Europe/Paris', 'FMHH24" h "MI')
$$;

-- Canal d'équipe de l'événement : créé au premier besoin, l'organisateur et le responsable d'équipe y sont
create or replace function public._benev_canal(e uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare c uuid; t text; org uuid;
begin
  select canal_id into c from benevolat_equipes where evenement_id = e;
  if c is not null and exists (select 1 from canaux where id = c) then return c; end if;
  select titre, organisateur_id into t, org from evenements where id = e;
  if t is null then return null; end if;
  insert into canaux (nom, description, type, ouvert_a_tous, lecture_seule, ordre)
  values (left('Équipe · ' || t, 80), 'Les bénévoles de l’événement et l’organisation : postes, horaires, imprévus du jour.', 'groupe', false, false, 60)
  returning id into c;
  insert into benevolat_equipes (evenement_id, canal_id) values (e, c)
  on conflict (evenement_id) do update set canal_id = excluded.canal_id;
  insert into canal_membres (canal_id, profil_id)
  select c, x from unnest(array[org, (select responsable_id from benevolat_equipes where evenement_id = e)]) x where x is not null
  on conflict do nothing;
  return c;
end $$;
create or replace function public._benev_rejoindre_canal(e uuid, p uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (H1, 30/12) le canal d'équipe est celui de la maison : c'est la fonction serveur qui y fait entrer le bénévole affecté.
-- Avec messagerie_v6, « on n'entre pas seul dans un groupe » vise les groupes de membres : ici l'entrée est faite par la
-- maison (dk.groupe, le temps de l'insertion ; la règle des mineurs de messagerie_v6 reste appliquée). Plus d'erreur
-- avalée en silence : si l'entrée est refusée, l'affectation échoue avec le vrai message.
declare c uuid; avant text := coalesce(current_setting('dk.groupe', true), '');
begin
  c := _benev_canal(e);
  if c is null then return; end if;
  perform set_config('dk.groupe', '1', true);
  insert into canal_membres (canal_id, profil_id) values (c, p) on conflict do nothing;
  perform set_config('dk.groupe', avant, true);
end $$;
create or replace function public._benev_quitter_canal(e uuid, p uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c uuid;
begin
  select canal_id into c from benevolat_equipes where evenement_id = e;
  if c is null then return; end if;
  if exists (select 1 from benevolat_affectations a join benevolat_creneaux k on k.id = a.creneau_id join benevolat_postes o on o.id = k.poste_id
              where o.evenement_id = e and a.profil_id = p) then return; end if;
  if exists (select 1 from evenements where id = e and organisateur_id = p) or exists (select 1 from benevolat_equipes where evenement_id = e and responsable_id = p) then return; end if;
  delete from canal_membres where canal_id = c and profil_id = p;
end $$;

-- Le planning d'un événement. Organisateur : tout (noms). Bénévole : les postes, les places, les prénoms de son équipe.
create or replace function public.planning_benevoles(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare org boolean := _benev_organise(p_ev); moi uuid := auth.uid(); e evenements; r jsonb;
begin
  if moi is null then raise exception 'Connectez-vous pour voir le planning.'; end if;
  if est_mineur(moi) and not org then
    raise exception 'Les postes de bénévole du jour sont tenus par des majeurs. Tu peux t’inscrire à l’événement comme participant.';
  end if;
  if not (org or _benev_peut_tenir(moi)) then
    raise exception 'Le planning est ouvert aux bénévoles et aux membres des pôles. Pour devenir bénévole : Moi → Je propose mon aide.';
  end if;
  select * into e from evenements where id = p_ev;
  if e.id is null then raise exception 'Événement introuvable.'; end if;
  select jsonb_build_object(
    'evenement', jsonb_build_object('id', e.id, 'titre', e.titre, 'debut', e.debut, 'fin', e.fin, 'lieu', e.lieu, 'adresse', e.adresse, 'slug', e.slug),
    'organise', org,
    'peut_tenir', _benev_peut_tenir(moi),
    'canal_id', (select q.canal_id from benevolat_equipes q where q.evenement_id = p_ev
                  and (org or exists (select 1 from canal_membres cm where cm.canal_id = q.canal_id and cm.profil_id = moi))),
    'responsable', (select nom_affiche(q.responsable_id) from benevolat_equipes q where q.evenement_id = p_ev),
    'postes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'code', o.code, 'libelle', o.libelle, 'consignes', o.consignes, 'rendez_vous', o.rendez_vous,
        'chef', nom_affiche(o.chef_id), 'chef_id', case when org then o.chef_id end, 'prise_libre', o.prise_libre,
        'creneaux', coalesce((select jsonb_agg(jsonb_build_object(
            'id', k.id, 'debut', k.debut, 'fin', k.fin, 'places', k.places, 'horaire', _benev_horaire(k.debut, k.fin),
            'pris', (select count(*) from benevolat_affectations a where a.creneau_id = k.id),
            'moi', exists (select 1 from benevolat_affectations a where a.creneau_id = k.id and a.profil_id = moi),
            'equipe', case when org or exists (select 1 from benevolat_affectations a where a.creneau_id = k.id and a.profil_id = moi)
                           then (select coalesce(jsonb_agg(jsonb_build_object('id', case when org then a.profil_id end,
                                         'nom', case when org then nom_affiche(a.profil_id) else (select p.prenom from profils p where p.id = a.profil_id) end)
                                         order by a.le), '[]') from benevolat_affectations a where a.creneau_id = k.id and a.profil_id <> moi)
                           else '[]'::jsonb end)
          order by k.debut) from benevolat_creneaux k where k.poste_id = o.id), '[]'))
      order by o.ordre, o.libelle) from benevolat_postes o where o.evenement_id = p_ev), '[]'))
  into r;
  return r;
end $$;

-- Mes créneaux à venir (espace bénévole) : poste, horaire, fiche de poste, équipe, chef, canal
create or replace function public.mes_creneaux() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'creneau_id', k.id, 'evenement_id', e.id, 'evenement', e.titre, 'jour', e.debut, 'lieu', e.lieu, 'adresse', e.adresse,
      'poste', o.libelle, 'code', o.code, 'consignes', o.consignes, 'rendez_vous', o.rendez_vous, 'chef', nom_affiche(o.chef_id),
      'debut', k.debut, 'fin', k.fin, 'horaire', _benev_horaire(k.debut, k.fin),
      'avec', (select coalesce(jsonb_agg(p.prenom order by b.le), '[]') from benevolat_affectations b join profils p on p.id = b.profil_id
                where b.creneau_id = k.id and b.profil_id <> a.profil_id),
      'canal_id', (select q.canal_id from benevolat_equipes q where q.evenement_id = e.id))
    order by k.debut), '[]')
  from benevolat_affectations a join benevolat_creneaux k on k.id = a.creneau_id
  join benevolat_postes o on o.id = k.poste_id join evenements e on e.id = o.evenement_id
  where a.profil_id = auth.uid() and k.fin > now() - interval '6 hours'
$$;

-- Événements à venir qui cherchent des bénévoles (pour l'espace bénévole)
create or replace function public.evenements_a_staffer() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'titre', e.titre, 'debut', e.debut, 'lieu', e.lieu,
      'places', (select coalesce(sum(k.places), 0) from benevolat_creneaux k join benevolat_postes o on o.id = k.poste_id where o.evenement_id = e.id and o.prise_libre),
      'pris', (select count(*) from benevolat_affectations a join benevolat_creneaux k on k.id = a.creneau_id join benevolat_postes o on o.id = k.poste_id where o.evenement_id = e.id and o.prise_libre))
    order by e.debut), '[]')
  from evenements e
  where _benev_peut_tenir(auth.uid()) and e.statut = 'publie' and coalesce(e.fin, e.debut) > now()
    and exists (select 1 from benevolat_postes o where o.evenement_id = e.id)
$$;

create or replace function public.prendre_creneau(p_creneau uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare k benevolat_creneaux; o benevolat_postes; moi uuid := auth.uid(); n int;
begin
  if moi is null then raise exception 'Connectez-vous.'; end if;
  if est_mineur(moi) then raise exception 'Les postes de bénévole du jour sont tenus par des majeurs.'; end if;
  if not _benev_peut_tenir(moi) then raise exception 'Les créneaux sont ouverts aux bénévoles et aux membres des pôles. Pour devenir bénévole : Moi → Je propose mon aide.'; end if;
  select * into k from benevolat_creneaux where id = p_creneau for update;
  if k.id is null then raise exception 'Ce créneau n’existe plus.'; end if;
  select * into o from benevolat_postes where id = k.poste_id;
  if not o.prise_libre and not _benev_organise(o.evenement_id) then
    raise exception 'Ce poste (%) est confié par l’organisation. Écrivez-lui dans le canal de l’équipe si vous voulez le tenir.', o.libelle;
  end if;
  if k.fin < now() then raise exception 'Ce créneau est passé.'; end if;
  if exists (select 1 from benevolat_affectations where creneau_id = k.id and profil_id = moi) then
    return jsonb_build_object('ok', true, 'deja', true, 'poste', o.libelle, 'horaire', _benev_horaire(k.debut, k.fin));
  end if;
  select count(*) into n from benevolat_affectations where creneau_id = k.id;
  if n >= k.places then raise exception 'Ce créneau est complet. Choisissez-en un autre, ou écrivez à l’équipe.'; end if;
  if exists (select 1 from benevolat_affectations a join benevolat_creneaux x on x.id = a.creneau_id
              where a.profil_id = moi and x.debut < k.fin and k.debut < x.fin) then
    raise exception 'Vous tenez déjà un poste sur cet horaire. Quittez-le d’abord si vous voulez changer.';
  end if;
  insert into benevolat_affectations (creneau_id, profil_id, par) values (k.id, moi, moi);
  perform _benev_rejoindre_canal(o.evenement_id, moi);
  if o.chef_id is not null then
    perform notifier(array[o.chef_id], 'benevolat.creneau', left(nom_affiche(moi) || ' rejoint votre poste ' || o.libelle, 120),
      _benev_horaire(k.debut, k.fin), '/admin#planning/' || o.evenement_id, 'benev-pris:' || k.id || ':' || moi, 1::smallint, false);
  end if;
  return jsonb_build_object('ok', true, 'poste', o.libelle, 'horaire', _benev_horaire(k.debut, k.fin));
end $$;

create or replace function public.quitter_creneau(p_creneau uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare k benevolat_creneaux; o benevolat_postes; e evenements; moi uuid := auth.uid();
begin
  select * into k from benevolat_creneaux where id = p_creneau;
  if k.id is null then raise exception 'Ce créneau n’existe plus.'; end if;
  select * into o from benevolat_postes where id = k.poste_id;
  select * into e from evenements where id = o.evenement_id;
  delete from benevolat_affectations where creneau_id = k.id and profil_id = moi;
  if not found then return jsonb_build_object('ok', true, 'deja', true); end if;
  perform _benev_quitter_canal(o.evenement_id, moi);
  -- Moins de 48 h avant : l'organisation est prévenue (le poste doit être repris)
  if k.debut < now() + interval '48 hours' then
    perform notifier(array_remove(array[e.organisateur_id, o.chef_id, (select responsable_id from benevolat_equipes where evenement_id = e.id)], null),
      'benevolat.desistement', left('Un poste se libère : ' || o.libelle || ' (' || _benev_horaire(k.debut, k.fin) || ')', 120),
      nom_affiche(moi) || ' ne peut plus venir. Le créneau est de nouveau ouvert.', '/admin#planning/' || e.id,
      'benev-quitte:' || k.id || ':' || moi || ':' || extract(epoch from now())::bigint, 2::smallint, false);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Organisateur : affecter / retirer une personne
create or replace function public.affecter_benevole(p_creneau uuid, p_profil uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare k benevolat_creneaux; o benevolat_postes; e evenements; n int;
begin
  select * into k from benevolat_creneaux where id = p_creneau for update;
  if k.id is null then raise exception 'Ce créneau n’existe plus.'; end if;
  select * into o from benevolat_postes where id = k.poste_id;
  select * into e from evenements where id = o.evenement_id;
  if not _benev_organise(e.id) then raise exception 'Seule l’organisation de l’événement (bureau, pôle, organisateur) affecte les bénévoles.'; end if;
  if est_mineur(p_profil) then raise exception 'Un membre mineur ne tient pas de poste de bénévole le jour J.'; end if;
  if not _benev_peut_tenir(p_profil) then raise exception 'Cette personne n’est ni bénévole ni membre d’un pôle (ou n’a pas signé la charte).'; end if;
  if exists (select 1 from benevolat_affectations where creneau_id = k.id and profil_id = p_profil) then return jsonb_build_object('ok', true, 'deja', true); end if;
  select count(*) into n from benevolat_affectations where creneau_id = k.id;
  if n >= k.places then raise exception 'Ce créneau est complet (% places). Ajoutez une place au créneau d’abord.', k.places; end if;
  if exists (select 1 from benevolat_affectations a join benevolat_creneaux x on x.id = a.creneau_id
              where a.profil_id = p_profil and x.debut < k.fin and k.debut < x.fin) then
    raise exception 'Cette personne tient déjà un poste sur cet horaire.';
  end if;
  insert into benevolat_affectations (creneau_id, profil_id, par) values (k.id, p_profil, auth.uid());
  perform _benev_rejoindre_canal(e.id, p_profil);
  perform notifier(array[p_profil], 'benevolat.affectation', left('Votre poste : ' || o.libelle || ' · ' || _benev_horaire(k.debut, k.fin), 120),
    left(e.titre || ', ' || to_char(k.debut at time zone 'Europe/Paris', 'DD/MM') || '. Votre fiche de poste et votre équipe sont dans votre espace bénévole.', 300),
    '/espace#benevole', 'benev-affecte:' || k.id || ':' || p_profil, 1::smallint, false);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id)
  values (auth.uid(), nom_affiche(auth.uid()), 'affectation d’un bénévole : ' || o.libelle || ' (' || nom_affiche(p_profil) || ')', 'benevolat_creneaux', k.id::text);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.retirer_affectation(p_creneau uuid, p_profil uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare k benevolat_creneaux; o benevolat_postes;
begin
  select * into k from benevolat_creneaux where id = p_creneau;
  if k.id is null then raise exception 'Ce créneau n’existe plus.'; end if;
  select * into o from benevolat_postes where id = k.poste_id;
  if not _benev_organise(o.evenement_id) then raise exception 'Seule l’organisation de l’événement retire un bénévole d’un poste.'; end if;
  delete from benevolat_affectations where creneau_id = k.id and profil_id = p_profil;
  if not found then return jsonb_build_object('ok', true, 'deja', true); end if;
  perform _benev_quitter_canal(o.evenement_id, p_profil);
  perform notifier(array[p_profil], 'benevolat.retrait', left('Changement de planning : ' || o.libelle || ' · ' || _benev_horaire(k.debut, k.fin), 120),
    'L’organisation a modifié le planning. Ouvrez votre espace bénévole pour voir vos créneaux.', '/espace#benevole',
    'benev-retire:' || k.id || ':' || p_profil || ':' || extract(epoch from now())::bigint, 1::smallint, false);
  return jsonb_build_object('ok', true);
end $$;

-- Organisateur : créer ou modifier un poste (fiche de poste), ajouter / supprimer un créneau, désigner le responsable d'équipe
create or replace function public.enregistrer_poste_benevole(p_ev uuid, p_id uuid, p_libelle text, p_consignes text, p_rendez_vous text,
  p_chef uuid default null, p_prise_libre boolean default true) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; c text;
begin
  if not _benev_organise(p_ev) then raise exception 'Seule l’organisation de l’événement prépare les postes.'; end if;
  if p_chef is not null and not _benev_peut_tenir(p_chef) then raise exception 'Le chef de poste doit être un bénévole ou un membre d’un pôle, majeur.'; end if;
  if p_id is null then
    c := left(regexp_replace(lower(unaccent_simple(btrim(p_libelle))), '[^a-z0-9]+', '-', 'g'), 40) || '-' || substr(md5(random()::text), 1, 4);
    insert into benevolat_postes (evenement_id, code, libelle, consignes, rendez_vous, chef_id, prise_libre,
                                  ordre)
    values (p_ev, c, btrim(p_libelle), nullif(btrim(p_consignes), ''), nullif(btrim(p_rendez_vous), ''), p_chef, coalesce(p_prise_libre, true),
            (select coalesce(max(ordre), 0) + 10 from benevolat_postes where evenement_id = p_ev))
    returning id into v;
  else
    update benevolat_postes set libelle = btrim(p_libelle), consignes = nullif(btrim(p_consignes), ''), rendez_vous = nullif(btrim(p_rendez_vous), ''),
           chef_id = p_chef, prise_libre = coalesce(p_prise_libre, true)
     where id = p_id and evenement_id = p_ev returning id into v;
    if v is null then raise exception 'Poste introuvable.'; end if;
  end if;
  if p_chef is not null then perform _benev_rejoindre_canal(p_ev, p_chef); end if;
  return v;
end $$;

create or replace function public.ajouter_creneau_benevole(p_poste uuid, p_debut timestamptz, p_fin timestamptz, p_places int default 2) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare o benevolat_postes; v uuid;
begin
  select * into o from benevolat_postes where id = p_poste;
  if o.id is null then raise exception 'Poste introuvable.'; end if;
  if not _benev_organise(o.evenement_id) then raise exception 'Seule l’organisation de l’événement prépare les créneaux.'; end if;
  if p_fin <= p_debut then raise exception 'L’heure de fin doit être après l’heure de début.'; end if;
  insert into benevolat_creneaux (poste_id, debut, fin, places) values (p_poste, p_debut, p_fin, greatest(1, least(coalesce(p_places, 2), 50))) returning id into v;
  return v;
end $$;

create or replace function public.modifier_places_creneau(p_creneau uuid, p_places int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare o benevolat_postes; n int;
begin
  select o2.* into o from benevolat_creneaux k join benevolat_postes o2 on o2.id = k.poste_id where k.id = p_creneau;
  if o.id is null then raise exception 'Créneau introuvable.'; end if;
  if not _benev_organise(o.evenement_id) then raise exception 'Seule l’organisation de l’événement modifie les créneaux.'; end if;
  select count(*) into n from benevolat_affectations where creneau_id = p_creneau;
  if p_places < greatest(n, 1) then raise exception 'Il y a déjà % personne(s) sur ce créneau : retirez-en d’abord.', n; end if;
  update benevolat_creneaux set places = least(p_places, 50) where id = p_creneau;
end $$;

create or replace function public.supprimer_creneau_benevole(p_creneau uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare o benevolat_postes;
begin
  select o2.* into o from benevolat_creneaux k join benevolat_postes o2 on o2.id = k.poste_id where k.id = p_creneau;
  if o.id is null then return; end if;
  if not _benev_organise(o.evenement_id) then raise exception 'Seule l’organisation de l’événement supprime un créneau.'; end if;
  if exists (select 1 from benevolat_affectations where creneau_id = p_creneau) then
    raise exception 'Des bénévoles tiennent ce créneau : retirez-les d’abord (ils seront prévenus).';
  end if;
  delete from benevolat_creneaux where id = p_creneau;
end $$;

create or replace function public.designer_responsable_equipe(p_ev uuid, p_profil uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not (est_gouvernement() or est_secretariat() or est_direction_bureau() or peut_gerer_evenement(p_ev)
          or exists (select 1 from evenements x where x.id = p_ev and x.organisateur_id = auth.uid())) then
    raise exception 'Le bureau ou l’organisateur désigne le responsable de l’équipe.';
  end if;
  if p_profil is not null and not _benev_peut_tenir(p_profil) then raise exception 'Le responsable d’équipe doit être majeur, bénévole ou membre d’un pôle.'; end if;
  insert into benevolat_equipes (evenement_id, responsable_id) values (p_ev, p_profil)
  on conflict (evenement_id) do update set responsable_id = excluded.responsable_id;
  if p_profil is not null then
    perform _benev_rejoindre_canal(p_ev, p_profil);
    perform notifier(array[p_profil], 'benevolat.responsable', 'Vous coordonnez l’équipe des bénévoles',
      (select titre from evenements where id = p_ev) || ' : planning, affectations et liste du jour sont dans le back-office.',
      '/admin#planning/' || p_ev, 'benev-resp:' || p_ev || ':' || p_profil, 1::smallint, false);
  end if;
end $$;

-- Pour l'organisateur : qui peut tenir un poste, ses disponibilités, déjà affecté ?
create or replace function public.benevoles_disponibles(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not _benev_organise(p_ev) then raise exception 'Réservé à l’organisation de l’événement.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nom', nom_affiche(p.id), 'ville', p.ville, 'numero', p.numero_membre,
        'benevole', coalesce(p.benevole, false), 'dispos', coalesce(p.disponibilites_codes, '{}'),
        'creneaux', (select count(*) from benevolat_affectations a join benevolat_creneaux k on k.id = a.creneau_id join benevolat_postes o on o.id = k.poste_id
                      where o.evenement_id = p_ev and a.profil_id = p.id))
      order by coalesce(p.benevole, false) desc, p.prenom, p.nom), '[]')
    from profils p where _benev_peut_tenir(p.id));
end $$;

-- Le jour J (et la veille) : la liste du responsable — qui, quel poste, quelle heure, téléphone si la personne l'a autorisé
create or replace function public.liste_du_jour_benevoles(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare org boolean := _benev_organise(p_ev);
begin
  if not (org or exists (select 1 from benevolat_postes o where o.evenement_id = p_ev and o.chef_id = auth.uid())) then
    raise exception 'Réservé à l’organisation de l’événement et aux chefs de poste.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('poste', o.libelle, 'horaire', _benev_horaire(k.debut, k.fin), 'debut', k.debut,
          'places', k.places, 'chef', nom_affiche(o.chef_id),
          'personnes', (select coalesce(jsonb_agg(jsonb_build_object('nom', nom_affiche(a.profil_id),
                           'telephone', case when coalesce(p.telephone_visible, false) then p.telephone end) order by a.le), '[]')
                         from benevolat_affectations a join profils p on p.id = a.profil_id where a.creneau_id = k.id))
        order by k.debut, o.ordre), '[]')
    from benevolat_creneaux k join benevolat_postes o on o.id = k.poste_id
    where o.evenement_id = p_ev and (org or o.chef_id = auth.uid()));
end $$;

-- Rappel la veille (pg_cron, 18 h heure de Paris) : poste, horaire, rendez-vous
create or replace function public.rappeler_benevoles_veille() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare a record; n int := 0;
begin
  for a in select x.creneau_id, x.profil_id, k.debut, k.fin, o.libelle, o.rendez_vous, e.titre, e.lieu
             from benevolat_affectations x join benevolat_creneaux k on k.id = x.creneau_id
             join benevolat_postes o on o.id = k.poste_id join evenements e on e.id = o.evenement_id
            where x.rappel_le is null and e.statut = 'publie'
              and (k.debut at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date + 1 loop
    perform notifier(array[a.profil_id], 'benevolat.rappel', left('Demain : ' || a.libelle || ' · ' || _benev_horaire(a.debut, a.fin), 120),
      left(a.titre || coalesce(', ' || a.lieu, '') || coalesce('. Rendez-vous : ' || a.rendez_vous, '') || '. Votre fiche de poste est dans votre espace bénévole.', 300),
      '/espace#benevole', 'benev-rappel:' || a.creneau_id || ':' || a.profil_id, 2::smallint, false);
    update benevolat_affectations set rappel_le = now() where creneau_id = a.creneau_id and profil_id = a.profil_id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.rappeler_benevoles_veille() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') and not exists (select 1 from cron.job where jobname = 'dk-benevoles-veille') then
    perform cron.schedule('dk-benevoles-veille', '7 16,17 * * *',
      $c$select public.rappeler_benevoles_veille() where extract(hour from now() at time zone 'Europe/Paris') = 18$c$);
  end if;
end $$;

-- unaccent n'est pas forcément installé : petite version locale pour fabriquer un code de poste
create or replace function public.unaccent_simple(t text) returns text language sql immutable set search_path = public, pg_temp as $$
  select translate(coalesce(t, ''), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝŸ’''', 'aaaaaaceeeeiiiinooooouuuuyyoaAAAAAACEEEEIIIINOOOOOUUUUYY  ')
$$;

grant execute on function public.planning_benevoles(uuid), public.mes_creneaux(), public.evenements_a_staffer(), public.prendre_creneau(uuid),
  public.quitter_creneau(uuid), public.affecter_benevole(uuid, uuid), public.retirer_affectation(uuid, uuid),
  public.enregistrer_poste_benevole(uuid, uuid, text, text, text, uuid, boolean), public.ajouter_creneau_benevole(uuid, timestamptz, timestamptz, int),
  public.modifier_places_creneau(uuid, int), public.supprimer_creneau_benevole(uuid), public.designer_responsable_equipe(uuid, uuid),
  public.benevoles_disponibles(uuid), public.liste_du_jour_benevoles(uuid) to authenticated;
revoke execute on function public._benev_canal(uuid), public._benev_rejoindre_canal(uuid, uuid), public._benev_quitter_canal(uuid, uuid) from public, anon, authenticated;

-- Amorce : postes et créneaux du forum du 17/01/2027 (12 h – 17 h), seulement s'il existe et n'a encore aucun poste
do $$
declare e uuid; d date; o uuid;
  p record;
begin
  select id, (debut at time zone 'Europe/Paris')::date into e, d from evenements
   where id = 'ba5e0004-0000-4000-8000-000000000001' or (slug = 'forum-2027')
   order by (id = 'ba5e0004-0000-4000-8000-000000000001') desc limit 1;
  if e is null or exists (select 1 from benevolat_postes where evenement_id = e) then return; end if;
  for p in select * from (values
    (10, 'installation', 'Installation et rangement', true, 'Entrée de la salle',
     'Installer les tables, les chaises et la signalétique avant l’ouverture ; ranger et laisser la salle propre à la fin. Chaussures confortables. Le chef de poste a la liste du matériel.',
     array['10:00-12:00:4', '17:00-18:30:4']),
    (20, 'accueil', 'Accueil et orientation', true, 'Table d’accueil, à l’entrée',
     'Dire bonjour, orienter vers les salles (Communication, Solidarité, Jeunesse, restauration), garder un œil sur les anciens et les poussettes. Une question que vous ne savez pas ? « Je vous trouve la bonne personne » et vous demandez dans le canal de l’équipe.',
     array['11:30-14:30:3', '14:30-17:00:3']),
    (30, 'scan', 'Scan des billets', true, 'Entrée, à côté de l’accueil',
     'Ouvrir le scanner d’accueil (back-office → Accueil et scan) et scanner chaque billet ou carte. Vert : la personne entre. Orange « déjà passé » : vérifier avec elle, sans la compter deux fois. Pas de billet : « + 1 entrée sans billet ». Pas de réseau : continuez, tout est gardé et envoyé seul. Entraînez-vous avant avec le billet d’essai ESSAI-00.',
     array['11:30-14:30:2', '14:30-17:00:2']),
    (40, 'caisse', 'Caisse (avec la trésorerie)', false, 'Table de caisse',
     'Cartes, cotisations et repas se règlent ici seulement, avec la trésorerie. Chaque paiement est saisi dans le back-office (Finances et caisse) au moment où il est reçu. Jamais d’argent rangé ailleurs que dans la caisse.',
     array['11:30-14:30:2', '14:30-17:00:2']),
    (50, 'restauration', 'Restauration', true, 'Cuisine et buffet',
     'Servir, réapprovisionner le buffet, garder les plats couverts, prévenir le chef de poste quand un plat manque. Gants et charlotte fournis.',
     array['11:30-14:30:4', '14:30-17:00:3']),
    (60, 'anciens', 'Accompagnement des anciens', true, 'Coin des anciens',
     'Accueillir les anciens à la voiture ou au transport, leur trouver une place assise, leur apporter à boire et à manger, les accompagner vers les salles qu’ils veulent voir.',
     array['11:30-14:30:2', '14:30-17:00:2'])
  ) t(ordre, code, libelle, libre, rdv, consignes, creneaux) loop
    insert into benevolat_postes (evenement_id, code, libelle, consignes, rendez_vous, prise_libre, ordre)
    values (e, p.code, p.libelle, p.consignes, p.rdv, p.libre, p.ordre) returning id into o;
    insert into benevolat_creneaux (poste_id, debut, fin, places)
    select o, ((d + split_part(c, '-', 1)::time) at time zone 'Europe/Paris'),
              ((d + split_part(split_part(c, '-', 2), ':', 1)::int * interval '1 hour' + split_part(split_part(c, '-', 2), ':', 2)::int * interval '1 minute') at time zone 'Europe/Paris'),
              split_part(split_part(c, '-', 2), ':', 3)::int
      from unnest(p.creneaux) c;
  end loop;
  raise notice 'bureau_releve : planning du forum amorcé (6 postes)';
end $$;

-- ============================================================================ B. Scanner : aperçu hors de la fenêtre d'accueil
create or replace function public.apercu_accueil(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e evenements;
begin
  if not (peut_pointer() or est_tresorerie() or peut_gerer_evenement(p_ev)) then
    raise exception 'Réservé aux personnes qui accueillent (bénévoles majeurs, pôles, bureau).';
  end if;
  select * into e from evenements where id = p_ev;
  if e.id is null then raise exception 'Activité introuvable.'; end if;
  return jsonb_build_object(
    'inscrits', (select coalesce(sum(nb_personnes), 0)::int from inscriptions where evenement_id = p_ev and annulee_le is null and not essai),
    'billets', (select count(*)::int from inscriptions where evenement_id = p_ev and annulee_le is null and not essai),
    'capacite', e.capacite,
    'fenetre', _bo2_fenetre_accueil(p_ev),
    'liste_le', ((e.debut at time zone 'Europe/Paris')::date - 1));
end $$;
grant execute on function public.apercu_accueil(uuid) to authenticated;

-- ============================================================================ C. Nominations : confirmer, puis annuler
create table if not exists public.nominations_annulables (
  id uuid primary key default gen_random_uuid(),
  pole_id text not null, profil_id uuid not null, fonction public.fonction_pole not null,
  fonction_avant public.fonction_pole,                 -- null : la personne n'était pas dans le pôle
  ancien_id uuid, ancien_fonction_avant public.fonction_pole,
  par uuid not null, le timestamptz not null default now(), annule_le timestamptz
);
alter table public.nominations_annulables enable row level security;
revoke all on public.nominations_annulables from anon, authenticated;

create or replace function public._age(p uuid) returns int language sql stable security definer set search_path = public, pg_temp as $$
  select extract(year from age(current_date, date_naissance))::int from profils where id = p
$$;
revoke execute on function public._age(uuid) from public, anon, authenticated;

-- Liste « Ajouter quelqu'un » : âge (ou « mineur »), pôles actuels. Gouvernement : tous les porteurs de la carte ;
-- direction d'un pôle : les membres du répertoire (majeurs) comme avant.
create or replace function public.candidats_nomination() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (est_gouvernement() or dirige_un_pole()) then raise exception 'Réservé au gouvernement et à la direction des pôles.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'prenom', p.prenom, 'nom', p.nom, 'numero_membre', p.numero_membre, 'ville', p.ville,
        'email', case when est_gouvernement() then p.email end,
        'age', _age(p.id), 'mineur', est_mineur(p.id),
        'poles', (select coalesce(jsonb_agg(jsonb_build_object('pole', o.nom, 'fonction', m.fonction) order by o.ordre), '[]')
                   from pole_membres m join poles o on o.id = m.pole_id where m.profil_id = p.id),
        'bureau', p.fonction_bureau)
      order by p.prenom, p.nom), '[]')
    from profils p
    where p.charte_signee_le is not null and p.numero_membre is not null and p.decede_le is null and p.efface_le is null and p.sortie_le is null
      and (est_gouvernement() or (not est_mineur(p.id) and coalesce(p.visible_annuaire, false))));
end $$;

create or replace function public.apercu_nomination(p_profil uuid, p_pole text, p_fonction public.fonction_pole) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p profils; o poles; actuelle fonction_pole; ancien uuid; refus text;
begin
  if not (est_gouvernement() or (dirige_le_pole(p_pole) and p_fonction in ('charge_mission','jeune_releve'))) then
    raise exception 'Vous ne pouvez pas nommer à ce poste. Le gouvernement nomme les responsables et les adjoints.';
  end if;
  select * into p from profils where id = p_profil;
  select * into o from poles where id = p_pole;
  if p.id is null then raise exception 'Membre introuvable.'; end if;
  if o.id is null then raise exception 'Pôle introuvable.'; end if;
  select fonction into actuelle from pole_membres where pole_id = p_pole and profil_id = p_profil;
  if p_fonction in ('responsable','adjoint') then
    select profil_id into ancien from pole_membres where pole_id = p_pole and fonction = p_fonction and profil_id <> p_profil limit 1;
  end if;
  refus := case when p.charte_signee_le is null then 'Cette personne n’a pas encore signé la charte.'
                when p_fonction in ('responsable','adjoint') and est_mineur(p_profil) then 'Un membre mineur ne peut pas être responsable ni adjoint d’un pôle.'
                when p_fonction = 'jeune_releve' and not est_mineur(p_profil) and _age(p_profil) > 25 then null
                else null end;
  return jsonb_build_object(
    'nom', nom_affiche(p.id), 'numero', p.numero_membre, 'ville', p.ville,
    'age', case when est_gouvernement() then _age(p.id) end, 'mineur', est_mineur(p.id),
    'pole', o.nom, 'fonction', p_fonction, 'fonction_actuelle', actuelle,
    'poles', (select coalesce(jsonb_agg(jsonb_build_object('pole', x.nom, 'fonction', m.fonction) order by x.ordre), '[]')
               from pole_membres m join poles x on x.id = m.pole_id where m.profil_id = p.id),
    'nb_postes_apres', (select count(*) from pole_membres where profil_id = p.id and pole_id <> p_pole) + 1,
    'ancien', case when ancien is not null then jsonb_build_object('id', ancien, 'nom', nom_affiche(ancien)) end,
    'refus', refus);
end $$;

create or replace function public.nommer_au_pole_confirme(p_profil uuid, p_pole text, p_fonction public.fonction_pole) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare avant fonction_pole; ancien uuid; r jsonb; v uuid;
begin
  select fonction into avant from pole_membres where pole_id = p_pole and profil_id = p_profil;
  if p_fonction in ('responsable','adjoint') then
    select profil_id into ancien from pole_membres where pole_id = p_pole and fonction = p_fonction and profil_id <> p_profil limit 1;
  end if;
  r := nommer_au_pole(p_profil, p_pole, p_fonction);   -- tous les contrôles (droits, charte, mineur) restent là
  insert into nominations_annulables (pole_id, profil_id, fonction, fonction_avant, ancien_id, ancien_fonction_avant, par)
  values (p_pole, p_profil, p_fonction, avant, ancien, case when ancien is not null then p_fonction end, auth.uid()) returning id into v;
  return r || jsonb_build_object('annulation', v, 'annulable_jusqu', now() + interval '10 minutes',
                                 'ancien', case when ancien is not null then nom_affiche(ancien) end);
end $$;

create or replace function public.annuler_nomination(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n nominations_annulables;
begin
  select * into n from nominations_annulables where id = p_id for update;
  if n.id is null then raise exception 'Nomination introuvable.'; end if;
  if n.annule_le is not null then return jsonb_build_object('ok', true, 'deja', true); end if;
  if n.par <> auth.uid() and not est_admin() then raise exception 'Seule la personne qui a nommé (ou un administrateur) peut annuler.'; end if;
  if n.le < now() - interval '10 minutes' then
    raise exception 'Plus de 10 minutes sont passées : la nomination ne s’annule plus d’un geste. Modifiez le pôle dans Équipe et rôles.';
  end if;
  if exists (select 1 from nominations_annulables x where x.pole_id = n.pole_id and x.le > n.le and x.annule_le is null) then
    raise exception 'Une autre nomination a eu lieu depuis dans ce pôle : modifiez le pôle à la main.';
  end if;
  -- 1. La personne nommée revient à son état d'avant
  if n.fonction_avant is null then
    delete from pole_membres where pole_id = n.pole_id and profil_id = n.profil_id;
  else
    update pole_membres set fonction = n.fonction_avant where pole_id = n.pole_id and profil_id = n.profil_id;
  end if;
  -- 2. L'ancien titulaire retrouve sa fonction (s'il est toujours dans le pôle)
  if n.ancien_id is not null then
    update pole_membres set fonction = n.ancien_fonction_avant where pole_id = n.pole_id and profil_id = n.ancien_id;
  end if;
  -- 3. Le mot de bienvenue non lu est retiré
  delete from notifications where profil_id = n.profil_id and cle like 'org-bienvenue:%' and lue_le is null and creee_le >= n.le - interval '5 seconds';
  update nominations_annulables set annule_le = now() where id = n.id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id)
  values (auth.uid(), nom_affiche(auth.uid()), 'nomination annulée : ' || nom_affiche(n.profil_id) || ' (' || n.fonction || ')', 'poles', n.pole_id);
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.candidats_nomination(), public.apercu_nomination(uuid, text, public.fonction_pole),
  public.nommer_au_pole_confirme(uuid, text, public.fonction_pole), public.annuler_nomination(uuid) to authenticated;

-- ============================================================================ D. mes_acces : mineur, accompagne
do $g$ begin
  if md5(pg_get_functiondef('public.mes_acces()'::regprocedure)) = 'ba6aed24a02d025bc42d97fa0dd66292' then
    execute $f$CREATE OR REPLACE FUNCTION public.mes_acces()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$   -- M3 (V5) : pg_temp comme en base ; (bureau_releve) mineur, accompagne
  select jsonb_build_object(
    'role', p.role, 'gouvernement', p.role in ('gouvernement','admin'), 'admin', p.role = 'admin',
    'benevole', coalesce(p.benevole, false), 'intervenant', coalesce(p.intervenant, false),
    'consentement_poles', p.consentement_poles_le is not null,
    'fonction_bureau', p.fonction_bureau,
    'tresorerie', est_tresorerie(),
    'secretariat', est_secretariat(),
    'direction', est_direction_bureau(),
    'finances', voit_finances(),
    'encaisser', est_tresorerie(),
    'dirige_un_pole', dirige_un_pole(),
    'equipe', est_equipe_bo(),
    'mineur', est_mineur(p.id),
    'accompagne', not est_mineur(p.id) and (coalesce(p.intervenant, false) or exists (select 1 from suivi_referents r where r.profil_id = p.id)),
    'poles', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'nom', o.nom, 'fonction', m.fonction,
                         'dirige', m.fonction in ('responsable','adjoint')) order by o.ordre)
                        from pole_membres m join poles o on o.id = m.pole_id where m.profil_id = p.id), '[]'::jsonb))
  from profils p where p.id = auth.uid()
$function$$f$;
    raise notice 'bureau_releve : mes_acces remplacée';
  else raise notice 'bureau_releve : mes_acces IGNORÉE (définition différente, garde md5 ba6aed24)'; end if;
end $g$;

-- ============================================================================ E. Secrétariat : heures, tuiles, accueil des nouveaux
do $g$ begin
  if md5(pg_get_functiondef('public._bo_peut_valider_temps(uuid)'::regprocedure)) = 'c8273c7fbcec94c6a90e7949b1fe2ccb' then
    execute $f$CREATE OR REPLACE FUNCTION public._bo_peut_valider_temps(p_profil uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (bureau_releve) le secrétariat valide aussi les heures de bénévolat (décision du 30/12)
  select p_profil is distinct from auth.uid() and not est_mineur(auth.uid())
     and (voit_finances() or est_secretariat() or exists (select 1 from pole_membres m where m.profil_id = p_profil and dirige_le_pole(m.pole_id))) $function$$f$;
    raise notice 'bureau_releve : _bo_peut_valider_temps remplacée';
  else raise notice 'bureau_releve : _bo_peut_valider_temps IGNORÉE (garde md5 c8273c7f)'; end if;
  if md5(pg_get_functiondef('public.valider_heures(uuid[],boolean)'::regprocedure)) = 'd3b5be75ed61b714441d20c71372e807' then
    execute $f$CREATE OR REPLACE FUNCTION public.valider_heures(p_ids uuid[], p_ok boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bureau_releve) secrétariat ; un refus dit qui valide (plus de 0 silencieux)
declare n int := 0; refus int := 0; soi int := 0; t temps_donne;
begin
  for t in select * from temps_donne where id = any(coalesce(p_ids, '{}')) and statut = 'a_valider' loop
    if t.profil_id = auth.uid() then soi := soi + 1; continue; end if;
    if not _bo_peut_valider_temps(t.profil_id)
       or (t.nature in ('bureau','forum') and not (voit_finances() or est_secretariat())) then refus := refus + 1; continue; end if;
    update temps_donne set statut = case when p_ok then 'valide' else 'refuse' end, valide_par = auth.uid(), valide_le = now() where id = t.id;
    n := n + 1;
  end loop;
  if n = 0 and soi > 0 and refus = 0 then
    raise exception 'Vos propres heures sont validées par quelqu’un d’autre (secrétariat, trésorerie, présidence ou direction de votre pôle).';
  end if;
  if n = 0 and refus > 0 then
    raise exception 'Ces heures sont validées par le secrétariat, la trésorerie, la présidence ou la direction du pôle de la personne.';
  end if;
  return n;
end $function$$f$;
    raise notice 'bureau_releve : valider_heures remplacée';
  else raise notice 'bureau_releve : valider_heures IGNORÉE (garde md5 d3b5be75)'; end if;
end $g$;

-- Heures à valider, sans montant (secrétariat, direction de pôle ; la trésorerie a aussi l'écran Finances)
create or replace function public.heures_a_valider() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (voit_finances() or est_secretariat() or dirige_un_pole()) then
    raise exception 'Les heures sont validées par le secrétariat, la trésorerie, la présidence et la direction des pôles.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'nom', nom_affiche(t.profil_id), 'le', t.le, 'minutes', t.minutes,
          'nature', t.nature, 'libelle', t.libelle, 'depuis', t.cree_le) order by t.cree_le), '[]')
    from temps_donne t where t.statut = 'a_valider' and _bo_peut_valider_temps(t.profil_id)
      and (t.nature not in ('bureau','forum') or voit_finances() or est_secretariat()));
end $$;

create or replace function public.tuiles_secretariat() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d int := null;
begin
  if not (est_secretariat() or est_direction_bureau() or est_gouvernement()) then return '{}'::jsonb; end if;
  begin select count(*) into d from doublons_a_trancher(); exception when others then d := null; end;
  return jsonb_build_object(
    'heures', (select count(*) from temps_donne t where t.statut = 'a_valider' and _bo_peut_valider_temps(t.profil_id)
                and (t.nature not in ('bureau','forum') or voit_finances() or est_secretariat())),
    'doublons', d);
end $$;

-- Nouveaux inscrits à accueillir : une seule liste (accueilli_le nul, inscrits depuis 60 jours), téléphone si la personne l'a autorisé,
-- mineur → « contacter le parent » (nom du parent rattaché, s'il y en a un)
create or replace function public.nouveaux_a_accueillir() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (est_secretariat() or est_gouvernement() or est_direction_bureau()) then raise exception 'Réservé au bureau.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nom', nom_affiche(p.id), 'prenom', p.prenom, 'ville', p.ville,
          'inscrit_le', p.created_at, 'numero', p.numero_membre,
          'telephone', case when coalesce(p.telephone_visible, false) and not est_mineur(p.id) then p.telephone end,
          'mineur', est_mineur(p.id),
          'parent', case when est_mineur(p.id) then (select nom_affiche(f.id) from profils f where f.id = p.foyer_parent_id) end)
        order by p.created_at desc), '[]')
    from profils p
    where p.accueilli_le is null and p.created_at > now() - interval '60 days'
      and p.decede_le is null and p.efface_le is null and p.sortie_le is null);
end $$;

-- « Accueilli·e » par erreur : annulable 10 minutes par la même personne (ou le gouvernement)
create or replace function public.annuler_accueil(p_profil uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text; q profils;
begin
  if not (est_secretariat() or est_gouvernement() or est_direction_bureau()) then raise exception 'Réservé au bureau.'; end if;
  select * into q from profils where id = p_profil;
  if q.accueilli_le is null then return; end if;
  if q.accueilli_par is distinct from auth.uid() and not est_gouvernement() then raise exception 'Seule la personne qui a noté l’accueil peut l’annuler.'; end if;
  if q.accueilli_le < now() - interval '10 minutes' then raise exception 'L’accueil a été noté il y a plus de 10 minutes : il ne s’annule plus.'; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  update profils set accueilli_le = null, accueilli_par = null where id = p_profil;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id)
  values (auth.uid(), nom_affiche(auth.uid()), 'accueil d’un nouvel inscrit annulé', 'profils', p_profil::text);
end $$;
grant execute on function public.heures_a_valider(), public.tuiles_secretariat(), public.nouveaux_a_accueillir(), public.annuler_accueil(uuid) to authenticated;

-- ============================================================================ F. Remettre chacun à son rôle (P01-b)
-- Rôle prévu à l'ouverture, d'après la fonction : président → administrateur ; vice-président, secrétaire, trésorier,
-- responsables de pôle → gouvernement ; adjoints, chargés de mission, relève, bénévoles, intervenants → membre (leur accès
-- vient de leur fonction). Un mineur est toujours membre.
create or replace function public._role_prevu(p uuid) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case when est_mineur(x.id) then 'membre'
              when x.fonction_bureau = 'president' then 'admin'
              when x.fonction_bureau in ('vice_president','secretaire','tresorier') then 'gouvernement'
              when exists (select 1 from pole_membres m where m.profil_id = x.id and m.fonction = 'responsable') then 'gouvernement'
              else 'membre' end
  from profils x where x.id = p
$$;
revoke execute on function public._role_prevu(uuid) from public, anon, authenticated;

create or replace function public.acces_de_la_maison() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (est_gouvernement() or est_secretariat() or est_direction_bureau()) then raise exception 'Réservé au bureau et au gouvernement.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nom', nom_affiche(p.id), 'numero', p.numero_membre,
          'role', p.role, 'prevu', _role_prevu(p.id), 'fonction_bureau', p.fonction_bureau,
          'benevole', coalesce(p.benevole, false), 'intervenant', coalesce(p.intervenant, false), 'mineur', est_mineur(p.id),
          'poles', (select coalesce(jsonb_agg(jsonb_build_object('pole', o.nom, 'fonction', m.fonction) order by o.ordre), '[]')
                     from pole_membres m join poles o on o.id = m.pole_id where m.profil_id = p.id),
          'ecart', p.role::text <> _role_prevu(p.id))
        order by (p.role::text <> _role_prevu(p.id)) desc, case p.role::text when 'admin' then 0 when 'gouvernement' then 1 else 2 end, p.prenom), '[]')
    from profils p
    where p.decede_le is null and p.efface_le is null
      and (p.role in ('admin','gouvernement') or p.fonction_bureau is not null or coalesce(p.benevole, false) or coalesce(p.intervenant, false)
           or exists (select 1 from pole_membres m where m.profil_id = p.id)));
end $$;

-- Appliquer les rôles prévus aux personnes cochées (l'écran a montré la liste et demandé confirmation) ; chaque changement passe
-- par definir_acces (mêmes contrôles), est inscrit au journal ; jamais son propre accès ; la maison garde un administrateur.
create or replace function public.appliquer_roles_prevus(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; faits int := 0; refus jsonb := '[]'; v text;
begin
  if not est_admin() then raise exception 'Seul un administrateur change les accès au back-office.'; end if;
  for x in select p.id, p.role::text as role from profils p where p.id = any(coalesce(p_ids, '{}')) loop
    v := _role_prevu(x.id);
    continue when v = x.role;
    if x.id = auth.uid() then refus := refus || jsonb_build_object('nom', nom_affiche(x.id), 'raison', 'votre propre accès ne se change pas ici'); continue; end if;
    begin
      perform definir_acces(x.id, v::role_plateforme);
      insert into journal (acteur_id, acteur_nom, action, objet, objet_id)
      values (auth.uid(), nom_affiche(auth.uid()), 'rôle remis selon la fonction : ' || x.role || ' → ' || v || ' (' || nom_affiche(x.id) || ')', 'profils', x.id::text);
      faits := faits + 1;
    exception when others then refus := refus || jsonb_build_object('nom', nom_affiche(x.id), 'raison', sqlerrm);
    end;
  end loop;
  if not exists (select 1 from profils where role = 'admin' and decede_le is null and efface_le is null) then
    raise exception 'La maison doit garder au moins un administrateur : rien n’est changé.';
  end if;
  return jsonb_build_object('faits', faits, 'refus', refus);
end $$;
grant execute on function public.acces_de_la_maison(), public.appliquer_roles_prevus(uuid[]) to authenticated;

commit;
