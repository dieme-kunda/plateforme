-- =====================================================================================
--  DIÉMÉ KUNDA — V8 · Lot L1 « Forum du 17 janvier » (27/12/2026)
--  NON APPLIQUÉ EN PRODUCTION. À appliquer APRÈS v8_urgences.sql puis v8_L0_socle.sql,
--  et AVANT v8_L4_personnes_bureau.sql (ordre du plan C.3 : U → L0 → L1 → L4 → …).
--  Rejouable (chaque remplacement ciblé vérifie qu'il n'est pas déjà fait). Une seule transaction.
--  Testé sur une copie locale identique à la production du 27/12 (build_schema.sh), deux fois de suite.
--
--  Sources : /root/v8fo/correctifs_forum.sql (F1–F11), V8-fiabilite.md (S5, S6), V8-forum.md § 4.1.
--  NE TOUCHE À AUCUNE DONNÉE de membre : la remise à zéro des 3 billets pointés en décembre
--  (C2 / B3) est une correction de données SÉPARÉE (v8_corrections_donnees.sql), non reprise ici.
--
--  §1  Correctifs du forum F1 à F11 (F9 protégé : ne s'applique pas si cas limites §11 est déjà là)
--  §2  Fiabilité S5 (plafond d'inscriptions réglable, 300/h) et S6 (index)
--  §3  Inscription refusée après la fin d'une activité (G14)
--  §4  Compteur unique et juste : présents du jour + entrées sans billet (« + 1 entrée sans billet »)
--  §5  Inscription sur place : la capacité se compare aux personnes dans la salle le jour J (G17)
--  §6  Bouton « Présent » du back-office : écrit aussi la feuille de présence, jamais avant le jour (B6, G9)
--  §7  Après l'activité : « Remercier les participants » (G13) ; « Informer les inscrits » d'une activité
--      sans pôle ouvert au secrétariat et à la direction du bureau
--  §8  Caisse du forum : menu dans les réglages, bilan « Caisse du jour » (B4)
--  Contrôles après application et retour arrière : en fin de fichier.
-- =====================================================================================
begin;

-- -------------------------------------------------------------------------------------
-- §1. Correctifs du forum (V8-forum.md § 4.1), repris de /root/v8fo/correctifs_forum.sql.
--     Ajout L1 : chaque remplacement ciblé (F5 à F9) s'arrête s'il est déjà fait (sinon un
--     second passage dupliquait les blocs insérés).
-- -------------------------------------------------------------------------------------

-- F1. Compteur public : sans les inscriptions annulées.
create or replace function public.compteur_forum() returns integer language sql stable security definer set search_path to 'public' as $$
  select coalesce(sum(i.nb_personnes),0)::int from inscriptions i join evenements e on e.id = i.evenement_id
   where e.slug = 'forum-2027' and i.annulee_le is null;
$$;

-- F2. Accueil : secrétariat et direction du bureau peuvent scanner (le front leur ouvre déjà le scanner).
create or replace function public.peut_pointer() returns boolean language sql stable security definer set search_path to 'public' as $$
  select est_gouvernement() or est_secretariat() or est_direction_bureau()
      or (not est_mineur(auth.uid())
          and (exists(select 1 from profils where id = auth.uid() and benevole)
               or exists(select 1 from pole_membres where profil_id = auth.uid())));
$$;

-- F3. « Chercher un membre » au scanner : trésorerie aussi.
create or replace function public.fiche_membre_scan(p_profil uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare j uuid;
begin
  if not (peut_pointer() or est_tresorerie()) then raise exception 'Réservé à l''équipe d''accueil'; end if;
  select carte_jeton into j from profils where id = p_profil;
  if j is null then return jsonb_build_object('trouve', false, 'message', 'Ce membre n''a pas encore de carte.'); end if;
  return fiche_scan('https://diemekunda.com/verif/' || j::text);
end $$;

-- F4. Recherche d'un membre à l'accueil (bénévoles, pôles) : nom, numéro, ville, carte valide. Ni téléphone, ni finances, jamais un mineur.
create or replace function public.chercher_membre_accueil(p_q text)
returns table(id uuid, nom text, numero_membre text, ville text, carte_valide boolean, a_une_carte boolean)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare q text := _norm_nom(p_q);
begin
  if not (peut_pointer() or est_tresorerie()) then raise exception 'Réservé à l''équipe d''accueil'; end if;
  if length(q) < 2 and coalesce(p_q, '') !~* 'DK-' then return; end if;
  return query
    select p.id, nom_affiche(p.id), p.numero_membre, p.ville, carte_valide(p.id), p.carte_jeton is not null
      from profils p
     where not est_mineur(p.id)
       and (_norm_nom(coalesce(p.prenom,'') || coalesce(p.nom,'')) like '%' || q || '%'
            or _norm_nom(coalesce(p.nom,'') || coalesce(p.prenom,'')) like '%' || q || '%'
            or _norm_nom(coalesce(p.nom_usage,'')) like '%' || q || '%'
            or upper(coalesce(p.numero_membre,'')) = upper(btrim(p_q)))
     order by p.nom, p.prenom limit 8;
end $$;
revoke all on function public.chercher_membre_accueil(text) from public, anon;
grant execute on function public.chercher_membre_accueil(text) to authenticated;

-- F5. Fiche de carte : formule, cotisation et « payé / à régler » réservés à la trésorerie (règle finances) ; date de Paris.
do $$
declare d text := pg_get_functiondef('public.fiche_scan(text)'::regprocedure);
begin
  if d ~ 'case when voir_argent then i.paye_le' then return; end if;   -- déjà fait
  d := replace(d, $q$'formule', case when paie_prix_cotisant(p.id) then p.formule::text else 'carte_seule' end,$q$,
                  $q$'formule', case when voir_argent then (case when paie_prix_cotisant(p.id) then p.formule::text else 'carte_seule' end) end,$q$);
  d := replace(d, $q$'cotisation_jusquau', p.cotisation_a_jour_jusquau,$q$, $q$'cotisation_jusquau', case when voir_argent then p.cotisation_a_jour_jusquau end,$q$);
  d := replace(d, $q$'cotisation_a_jour', coalesce(p.cotisation_a_jour_jusquau >= current_date, false),$q$,
                  $q$'cotisation_a_jour', case when voir_argent then coalesce(p.cotisation_a_jour_jusquau >= (now() at time zone 'Europe/Paris')::date, false) end,$q$);
  d := replace(d, $q$'paye', i.paye_le is not null, 'prix', i.prix_applique,$q$,
                  $q$'paye', case when voir_argent then i.paye_le is not null end, 'prix', case when voir_argent then i.prix_applique end,$q$);
  if d !~ 'case when voir_argent then i.paye_le' or d !~ 'case when voir_argent then p.cotisation_a_jour_jusquau end' then
    raise exception 'fiche_scan : motif introuvable, correctif F5 non appliqué';
  end if;
  execute d;
end $$;

-- F6. Pointage : seulement le jour d'une séance (heure de Paris). Avant : « essai », rien n'est écrit.
--     Le billet principal fait entrer toute la famille inscrite (présences des accompagnants posées aussi).
do $$
declare d text := pg_get_functiondef('public.pointer(uuid,text)'::regprocedure);
begin
  if d ~ 'Essai : l''''accueil' then return; end if;   -- déjà fait
  d := replace(d, $q$  valeur := trim(valeur);
$q$, $q$  valeur := trim(valeur);
  if s is null then
    return query select false, 'Essai : l''accueil ouvre le jour de l''activité. Rien n''est enregistré.'::text, null::text, false; return;
  end if;
$q$);
  d := replace(d, $q$  if s is not null and r.inscrit_participe then perform _poser_presence(ev, s, r.id, null, true); end if;$q$,
                  $q$  if s is not null and r.inscrit_participe then perform _poser_presence(ev, s, r.id, null, true); end if;
  if s is not null and r.pointe_le is null then
    perform _poser_presence(ev, s, r.id, a.id, true) from inscription_personnes a
     where a.inscription_id = r.id and not exists (select 1 from presences x where x.inscription_id = r.id and x.personne_id = a.id and x.seance = s);
  end if;$q$);
  if d !~ 'Essai : l''''accueil' or d !~ 'from inscription_personnes a' then raise exception 'pointer : motif introuvable, F6 non appliqué'; end if;
  execute d;
end $$;

-- F7. Scanner : statut « essai » hors jour ; carte d'un membre ajoutée d'office quand l'entrée est libre (pas de prix, ouverte à tous).
do $$
declare d text := pg_get_functiondef('public.scanner_evenement(uuid,text,boolean)'::regprocedure);
begin
  if d ~ 'statut'', ''essai''' then return; end if;   -- déjà fait
  d := replace(d, $q$  j := _jeton_de(v);
$q$, $q$  if not exists (select 1 from (select e.debut as dd union select (jsonb_array_elements_text(coalesce(e.seances, '[]'::jsonb)))::timestamptz) t
                  where (dd at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date) then
    return jsonb_build_object('statut', 'essai', 'message', 'Essai : l''accueil ouvre le jour de l''activité. Rien n''est enregistré.');
  end if;
  j := _jeton_de(v);
$q$);
  d := replace(d, $q$      if not p_ajouter then$q$,
                  $q$      if not p_ajouter and not (coalesce(e.prix_carte, 0) = 0 and e.public and not coalesce(e.reserve_porteurs, false)) then$q$);
  d := replace(d, $q$'ajoute', p_ajouter,$q$, $q$'ajoute', p_ajouter or (p.id is not null and r.created_at = now()),$q$);
  if d !~ 'statut'', ''essai''' or d !~ 'r.created_at = now\(\)' or d !~ 'not p_ajouter and not' then raise exception 'scanner_evenement : motif introuvable, F7 non appliqué'; end if;
  execute d;
end $$;

-- F8. Inscription d'un membre connecté depuis le site : le nombre de personnes suit les accompagnants (réinscription).
do $$
declare d text := pg_get_functiondef('public.inscrire_evenement_complet(text,text,text,text,text,boolean,jsonb,boolean,boolean)'::regprocedure);
begin
  if d ~ 'update inscriptions set nb_personnes' then return; end if;   -- déjà fait
  d := replace(d, $q$  if ins.profil_id is null or ins.profil_id = auth.uid() then perform _ecrire_personnes(ins.id, p_personnes); end if;$q$,
                  $q$  if ins.profil_id is null or ins.profil_id = auth.uid() then perform _ecrire_personnes(ins.id, p_personnes); end if;
  if ins.profil_id is not null and ins.profil_id = auth.uid() then
    if ev.capacite is not null and (select coalesce(sum(nb_personnes), 0) from inscriptions where evenement_id = ev.id and annulee_le is null and id <> ins.id)
         + greatest(1, (case when coalesce(p_participe, true) then 1 else 0 end) + n) > ev.capacite then
      raise exception 'Complet : plus assez de places pour ces personnes.';
    end if;
    update inscriptions set nb_personnes = greatest(1, (case when coalesce(p_participe, true) then 1 else 0 end) + n) where id = ins.id;
  end if;$q$);
  if d !~ 'update inscriptions set nb_personnes' then raise exception 'inscrire_evenement_complet : motif introuvable, F8 non appliqué'; end if;
  execute d;
end $$;

-- F9. Remboursement intégral d'une carte : la carte n'est plus active (sauf autre carte payée pour la même période).
--     Protégé (plan C.0) : si la version « cas limites §11 » (carte ET mois, double clic) est déjà en place, on n'y touche pas.
do $$
declare d text := pg_get_functiondef('public.rembourser(uuid,text,numeric,moyen_paiement)'::regprocedure);
begin
  if d ~ 'carte_valide_avant' then return; end if;      -- cas limites §11 déjà appliqué : il couvre ce cas
  if d ~ 'statut = ''expiree''' then return; end if;    -- déjà fait
  d := replace(d, $q$  return r.numero_recu;
end$q$, $q$  if o.objet = 'carte' and o.profil_id is not null and coalesce(p_montant, o.montant - deja) = o.montant - deja
     and not exists (select 1 from paiements x where x.profil_id = o.profil_id and x.objet = 'carte' and x.sens = 'encaissement' and x.id <> o.id
                       and fin_carte((x.created_at at time zone 'Europe/Paris')::date) = fin_carte((o.created_at at time zone 'Europe/Paris')::date)
                       and x.montant > coalesce((select sum(y.montant) from paiements y where y.origine_id = x.id and y.sens = 'remboursement'), 0)) then
    perform set_config('dk.systeme', '1', true);
    update profils set statut = 'expiree',
           carte_valide_jusquau = make_date(extract(year from fin_carte((o.created_at at time zone 'Europe/Paris')::date))::int - 1, 12, 31)
     where id = o.profil_id and carte_valide_jusquau = fin_carte((o.created_at at time zone 'Europe/Paris')::date);
    perform set_config('dk.systeme', '0', true);
  end if;
  return r.numero_recu;
end$q$);
  if d !~ 'statut = ''expiree''' then raise exception 'rembourser : motif introuvable, F9 non appliqué'; end if;
  execute d;
end $$;

-- F10. Restauration et ventes du jour : reçu numéroté rattaché à l'événement, sans compte.
create or replace function public.encaisser_vente(p_evenement uuid, p_libelle text, p_quantite int, p_prix_unitaire numeric,
                                                  p_moyen moyen_paiement, p_reference text default null)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare ev evenements; r paiements;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  select * into ev from evenements where id = p_evenement;
  if ev.id is null then raise exception 'Événement introuvable.'; end if;
  if coalesce(btrim(p_libelle), '') = '' then raise exception 'Indiquez ce qui est vendu (par exemple : Plat, Boisson).'; end if;
  if coalesce(p_quantite, 0) < 1 or p_quantite > 50 then raise exception 'Quantité invalide.'; end if;
  if coalesce(p_prix_unitaire, 0) <= 0 or p_prix_unitaire > 200 then raise exception 'Prix invalide.'; end if;
  r := _nouveau_paiement(null, 'Vente · ' || ev.titre, 'service', p_quantite * p_prix_unitaire, p_moyen,
                         left(btrim(p_libelle), 60) || ' × ' || p_quantite, p_reference, ev.id, null, 'finances');
  return r.numero_recu;
end $$;
revoke all on function public.encaisser_vente(uuid, text, int, numeric, moyen_paiement, text) from public, anon;
grant execute on function public.encaisser_vente(uuid, text, int, numeric, moyen_paiement, text) to authenticated;

-- F11. Liste d'accueil : prénoms des personnes inscrites avec chaque billet (recherche par le prénom d'un enfant) et arrivés réels.
drop function if exists public.liste_accueil(uuid);
create function public.liste_accueil(p_evenement uuid)
returns table(id uuid, code text, nom text, nb_personnes integer, profil_id uuid, pointe_le timestamptz, prix numeric, paye boolean, avec text, arrives integer)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not peut_accueillir(p_evenement) then
    raise exception 'Réservé à l''équipe d''accueil : la liste s''ouvre la veille de l''activité et se ferme le lendemain.';
  end if;
  return query select i.id, i.code, i.nom, i.nb_personnes, i.profil_id, i.pointe_le, i.prix_applique, i.paye_le is not null,
      (select string_agg(a.prenom, ', ' order by a.created_at) from inscription_personnes a where a.inscription_id = i.id),
      (select count(distinct coalesce(x.personne_id::text, 'p'))::int from presences x
        where x.inscription_id = i.id and x.present and (x.seance at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date)
    from inscriptions i where i.evenement_id = p_evenement and i.annulee_le is null order by i.nom;
end $$;
revoke all on function public.liste_accueil(uuid) from public, anon;
grant execute on function public.liste_accueil(uuid) to authenticated;

-- -------------------------------------------------------------------------------------
-- §2. Fiabilité S5 et S6 (repris de v8_fiabilite.sql, inchangés).
-- -------------------------------------------------------------------------------------
-- S5. Inscriptions sans compte : le plafond « 60 personnes par heure et par activité » devient un réglage (300).
insert into public.reglages (cle, valeur, libelle)
values ('plafond_inscriptions_heure', '300', 'Inscriptions sans compte : nombre de personnes au plus par heure et par activité (anti-abus)')
on conflict (cle) do nothing;

do $$
declare d text := pg_get_functiondef('public.inscrire_evenement(text,text,text,text,integer)'::regprocedure);
begin
  if d ~ 'plafond_inscriptions_heure' then return; end if;   -- déjà fait
  d := replace(d, $q$created_at > now() - interval '1 hour') + nb > 60 then$q$,
                  $q$created_at > now() - interval '1 hour') + nb > coalesce(nullif(btrim((select valeur from reglages where cle = 'plafond_inscriptions_heure')), '')::int, 300) then$q$);
  if d !~ 'plafond_inscriptions_heure' then raise exception 'inscrire_evenement : motif « > 60 » introuvable, S5 non appliqué'; end if;
  execute d;
end $$;

-- S6. Index (accueil du forum, billets, pointage, cloche, finances).
create index if not exists inscription_personnes_inscription_idx on public.inscription_personnes (inscription_id);
create index if not exists presences_evenement_idx on public.presences (evenement_id, seance);
create index if not exists signalements_inscription_idx on public.signalements (inscription_id, le desc);
create index if not exists pole_membres_profil_idx on public.pole_membres (profil_id);
create index if not exists profils_foyer_parent_idx on public.profils (foyer_parent_id) where foyer_parent_id is not null;
create index if not exists profils_village_idx on public.profils (village_id) where village_id is not null;
create index if not exists profils_village2_idx on public.profils (village2_id) where village2_id is not null;
create index if not exists personnes_village_idx on public.personnes (village_id) where village_id is not null;
create index if not exists personnes_village2_idx on public.personnes (village2_id) where village2_id is not null;
create index if not exists paiements_inscription_idx on public.paiements (inscription_id) where inscription_id is not null;
create index if not exists paiements_evenement_idx on public.paiements (evenement_id) where evenement_id is not null;
create index if not exists paiements_origine_idx on public.paiements (origine_id) where origine_id is not null;
create index if not exists paiements_cagnotte_idx on public.paiements (cagnotte_id) where cagnotte_id is not null;
create index if not exists paiements_en_ligne_payeur_idx on public.paiements_en_ligne (payeur_id) where payeur_id is not null;
create index if not exists paiements_en_ligne_cagnotte_idx on public.paiements_en_ligne (cagnotte_id) where cagnotte_id is not null;
create index if not exists echeances_en_ligne_paiement_idx on public.echeances_en_ligne (paiement_en_ligne_id);
create index if not exists canal_membres_profil_idx on public.canal_membres (profil_id);
create index if not exists demandes_referent_idx on public.demandes (referent_id) where referent_id is not null;
create index if not exists sollicitations_profil_idx on public.sollicitations (profil_id);
create index if not exists relais_demandes_profil_idx on public.relais_demandes (profil_id);
create index if not exists suivi_referents_profil_idx on public.suivi_referents (profil_id);
create index if not exists abonnements_push_profil_idx on public.abonnements_push (profil_id);
create index if not exists evenement_messages_evenement_idx on public.evenement_messages (evenement_id);
create index if not exists candidatures_demande_idx on public.candidatures (demande_id);
create index if not exists taches_famille_piece_idx on public.taches_famille (piece_id) where piece_id is not null;
create index if not exists publications_evenement_idx on public.publications (evenement_id) where evenement_id is not null;
create index if not exists evenements_debut_idx on public.evenements (debut);
create index if not exists evenements_pole_idx on public.evenements (pole_id);
create index if not exists recommandations_destinataire_idx on public.recommandations (destinataire);
create index if not exists notes_personne_demande_idx on public.notes_personne (demande_id) where demande_id is not null;
create index if not exists rapports_suivi_demande_idx on public.rapports_suivi (demande_id) where demande_id is not null;
drop index if exists public.rapports_suivi_pers_idx;   -- doublon de rapports_suivi_personne

-- -------------------------------------------------------------------------------------
-- §3. G14 : une activité terminée (dernière séance ou fin passée) n'accepte plus d'inscription.
--     Remplacement ciblé APRÈS S5 (même fonction). Les 3 chemins d'inscription du site passent par
--     inscrire_evenement (inscrire_evenement_complet l'appelle).
-- -------------------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('public.inscrire_evenement(text,text,text,text,integer)'::regprocedure);
begin
  if d ~ 'Cette activité est terminée' then return; end if;   -- déjà fait
  d := replace(d, $q$  if ev.id is null then raise exception 'Événement introuvable'; end if;
$q$, $q$  if ev.id is null then raise exception 'Événement introuvable'; end if;
  if greatest(coalesce(ev.fin, ev.debut),
              coalesce((select max(s::timestamptz) from jsonb_array_elements_text(case when jsonb_typeof(ev.seances) = 'array' then ev.seances else '[]'::jsonb end) s), ev.debut)) < now() then
    raise exception 'Cette activité est terminée : les inscriptions sont fermées.';
  end if;
$q$);
  if d !~ 'Cette activité est terminée' then raise exception 'inscrire_evenement : motif introuvable, G14 non appliqué'; end if;
  execute d;
end $$;

-- -------------------------------------------------------------------------------------
-- §4. Compteur unique.
--  a) Séance du jour (heure de Paris) d'une activité : même règle que pointer().
--  b) Entrées sans billet : la famille venue sans rien entre sur un toucher (« + 1 », « + 2 »…),
--     sans nom. Table lue seulement par les fonctions ci-dessous (aucun accès direct par l'API).
--  c) compteur_evenement : inscrits, présents du jour, entrées sans billet, « dans la salle »,
--     capacité. Le même chiffre au scanner, sur la fiche de l'activité et au tableau du bureau.
-- -------------------------------------------------------------------------------------
create or replace function public._seance_du_jour(p_ev uuid) returns timestamptz
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select d from evenements e,
         lateral (select e.debut as d union select (jsonb_array_elements_text(case when jsonb_typeof(e.seances) = 'array' then e.seances else '[]'::jsonb end))::timestamptz) t
   where e.id = p_ev and (d at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date
   order by d limit 1;
$$;
revoke all on function public._seance_du_jour(uuid) from public, anon, authenticated;

create table if not exists public.entrees_anonymes (
  id uuid primary key default gen_random_uuid(),
  evenement_id uuid not null references public.evenements(id) on delete cascade,
  jour date not null default ((now() at time zone 'Europe/Paris')::date),
  n integer not null check (n <> 0 and n between -20 and 20),
  le timestamptz not null default now(),
  par uuid default auth.uid()
);
comment on table public.entrees_anonymes is 'Forum et entrées libres : personnes entrées sans billet ni nom (+n), corrections (−n). Lue par compteur_evenement ; jamais par l''API.';
create index if not exists entrees_anonymes_ev_idx on public.entrees_anonymes (evenement_id, jour);
alter table public.entrees_anonymes enable row level security;
revoke all on table public.entrees_anonymes from public, anon, authenticated;

-- Jour de référence du compteur : aujourd'hui si c'est un jour de l'activité, sinon le dernier jour où quelqu'un est entré.
create or replace function public._jour_compteur(p_ev uuid) returns date
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce(
    case when _seance_du_jour(p_ev) is not null then (now() at time zone 'Europe/Paris')::date end,
    (select max(j) from (select (x.seance at time zone 'Europe/Paris')::date j from presences x where x.evenement_id = p_ev and x.present
                         union all select a.jour from entrees_anonymes a where a.evenement_id = p_ev) t
      where j <= (now() at time zone 'Europe/Paris')::date));
$$;
revoke all on function public._jour_compteur(uuid) from public, anon, authenticated;

-- Personnes présentes un jour donné : une ligne de présence par personne (titulaire = 'p'),
-- et, pour un billet pointé ce jour-là sans aucune ligne de présence (ancien pointage), son nombre de personnes.
create or replace function public._presents_jour(p_ev uuid, p_jour date) returns integer
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce((select count(distinct (x.inscription_id::text || coalesce(x.personne_id::text, 'p')))::int
                     from presences x join inscriptions i on i.id = x.inscription_id and i.annulee_le is null
                    where x.evenement_id = p_ev and x.present and (x.seance at time zone 'Europe/Paris')::date = p_jour), 0)
       + coalesce((select sum(i.nb_personnes)::int from inscriptions i
                    where i.evenement_id = p_ev and i.annulee_le is null and i.pointe_le is not null
                      and (i.pointe_le at time zone 'Europe/Paris')::date = p_jour
                      and not exists (select 1 from presences x where x.inscription_id = i.id and x.present
                                        and (x.seance at time zone 'Europe/Paris')::date = p_jour)), 0);
$$;
revoke all on function public._presents_jour(uuid, date) from public, anon, authenticated;

create or replace function public._sans_billet_jour(p_ev uuid, p_jour date) returns integer
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select greatest(coalesce(sum(n), 0), 0)::int from entrees_anonymes where evenement_id = p_ev and jour = p_jour;
$$;
revoke all on function public._sans_billet_jour(uuid, date) from public, anon, authenticated;

create or replace function public.compteur_evenement(p_ev uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare e evenements; j date; pr int := 0; sb int := 0;
begin
  if not (peut_accueillir(p_ev) or peut_gerer_evenement(p_ev) or est_secretariat() or est_direction_bureau()) then
    raise exception 'Réservé à l''équipe d''accueil et aux organisateurs.';
  end if;
  select * into e from evenements where id = p_ev;
  if e.id is null then raise exception 'Activité introuvable.'; end if;
  j := _jour_compteur(p_ev);
  if j is not null then pr := _presents_jour(p_ev, j); sb := _sans_billet_jour(p_ev, j); end if;
  return jsonb_build_object(
    'jour', j,
    'aujourdhui', _seance_du_jour(p_ev) is not null,
    'inscrits', (select coalesce(sum(nb_personnes), 0)::int from inscriptions where evenement_id = p_ev and annulee_le is null),
    'billets', (select count(*)::int from inscriptions where evenement_id = p_ev and annulee_le is null),
    'presents', pr,
    'sans_billet', sb,
    'dans_la_salle', pr + sb,
    'capacite', e.capacite);
end $$;
revoke all on function public.compteur_evenement(uuid) from public, anon;
grant execute on function public.compteur_evenement(uuid) to authenticated;

-- « + 1 entrée sans billet » (et + 2, + 3… ; −1 pour corriger une erreur). Hors du jour : essai, rien n'est écrit.
create or replace function public.compter_entree(p_ev uuid, p_n integer default 1) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare j date := (now() at time zone 'Europe/Paris')::date; total int;
begin
  if not peut_accueillir(p_ev) then raise exception 'Réservé à l''équipe d''accueil, de la veille au lendemain de l''activité.'; end if;
  if coalesce(p_n, 0) = 0 or p_n not between -20 and 20 then raise exception 'Nombre de personnes invalide (de 1 à 20).'; end if;
  if _seance_du_jour(p_ev) is null then
    return jsonb_build_object('essai', true, 'message', 'Essai : l''accueil ouvre le jour de l''activité. Rien n''est enregistré.');
  end if;
  total := _sans_billet_jour(p_ev, j);
  if p_n < 0 and total + p_n < 0 then raise exception 'Il n''y a pas autant d''entrées sans billet à retirer (% aujourd''hui).', total; end if;
  insert into entrees_anonymes (evenement_id, jour, n) values (p_ev, j, p_n);
  return compteur_evenement(p_ev) || jsonb_build_object('essai', false);
end $$;
revoke all on function public.compter_entree(uuid, integer) from public, anon;
grant execute on function public.compter_entree(uuid, integer) to authenticated;

-- -------------------------------------------------------------------------------------
-- §5. G17 : inscription sur place. Le jour J, la capacité de la salle se compare aux personnes
--     DANS LA SALLE (présents + entrées sans billet), et non plus aux inscrits (la plupart ne viennent
--     pas ou viennent sans billet). Les autres jours : aux inscrits, comme avant.
-- -------------------------------------------------------------------------------------
create or replace function public.inscrire_sur_place(p_evenement uuid, p_nom text, p_tel text DEFAULT NULL::text, p_nb integer DEFAULT 1)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare ev evenements; total int; r inscriptions; jourj boolean; nb int := least(greatest(coalesce(p_nb, 1), 1), 20);
begin
  if not peut_accueillir(p_evenement) then raise exception 'Réservé à l''équipe d''accueil, de la veille au lendemain de l''activité.'; end if;
  if coalesce(btrim(p_nom), '') = '' then raise exception 'Le nom est obligatoire.'; end if;
  select * into ev from evenements where id = p_evenement;
  if ev.id is null then raise exception 'Événement introuvable.'; end if;
  jourj := _seance_du_jour(ev.id) is not null;
  if jourj then
    total := _presents_jour(ev.id, (now() at time zone 'Europe/Paris')::date) + _sans_billet_jour(ev.id, (now() at time zone 'Europe/Paris')::date);
  else
    select coalesce(sum(nb_personnes), 0) into total from inscriptions where evenement_id = ev.id and annulee_le is null;
  end if;
  if ev.capacite is not null and total + nb > ev.capacite then
    if jourj then raise exception 'Complet : la salle est pleine (% personnes présentes pour % places).', total, ev.capacite; end if;
    raise exception 'Complet : % place(s) restante(s).', greatest(ev.capacite - total, 0);
  end if;
  insert into inscriptions(evenement_id, nom, telephone, nb_personnes, prix_applique)
  values (ev.id, btrim(p_nom), nullif(btrim(coalesce(p_tel, '')), ''), nb, coalesce(ev.prix_carte, 0))
  returning * into r;
  return r.code;
end $function$;

-- -------------------------------------------------------------------------------------
-- §6. Bouton « Présent » de la fiche d'une activité (back-office). Avant : mise à jour directe de
--     inscriptions.pointe_le, à n'importe quelle date (c'est ainsi que des billets sortent « Déjà passé »)
--     et sans la feuille de présence. Maintenant : jamais avant le jour de l'activité ; écrit le billet
--     ET la présence de toute la famille inscrite pour la séance (du jour, ou la dernière passée).
-- -------------------------------------------------------------------------------------
create or replace function public.basculer_present(p_inscription uuid, p_present boolean)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare r inscriptions; s timestamptz;
begin
  select * into r from inscriptions where id = p_inscription;
  if r.id is null then raise exception 'Inscription introuvable.'; end if;
  if not peut_gerer_evenement(r.evenement_id) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  select max(d) into s from evenements e,
         lateral (select e.debut as d union select (jsonb_array_elements_text(case when jsonb_typeof(e.seances) = 'array' then e.seances else '[]'::jsonb end))::timestamptz) t
   where e.id = r.evenement_id and (d at time zone 'Europe/Paris')::date <= (now() at time zone 'Europe/Paris')::date;
  if s is null then raise exception 'Pas avant le jour de l''activité : rien n''est enregistré.'; end if;
  if coalesce(p_present, false) then
    if r.annulee_le is not null then raise exception 'Cette inscription est annulée.'; end if;
    update inscriptions set pointe_le = coalesce(pointe_le, now()), pointe_par = coalesce(pointe_par, auth.uid()) where id = r.id;
    if r.inscrit_participe then perform _poser_presence(r.evenement_id, s, r.id, null, true); end if;
    perform _poser_presence(r.evenement_id, s, r.id, a.id, true) from inscription_personnes a where a.inscription_id = r.id;
  else
    update inscriptions set pointe_le = null, pointe_par = null where id = r.id;
    delete from presences where inscription_id = r.id and seance = s;
  end if;
  return jsonb_build_object('ok', true, 'seance', s);
end $$;
revoke all on function public.basculer_present(uuid, boolean) from public, anon;
grant execute on function public.basculer_present(uuid, boolean) to authenticated;

-- -------------------------------------------------------------------------------------
-- §7. Après l'activité.
--  a) Gestion élargie d'une activité SANS pôle (le forum) : secrétariat et direction du bureau
--     peuvent informer les inscrits et remercier (aujourd'hui : le gouvernement seul).
--  b) Messages « merci » : visibles 30 jours dans l'historique de l'agenda (front).
--  c) remercier_participants : message aux inscrits + notification aux membres venus (une seule fois
--     par personne, clé « merci:<activité> »). Les visiteurs sans compte : texte prêt pour WhatsApp (front).
-- -------------------------------------------------------------------------------------
create or replace function public._informe_evenement(p_ev uuid) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select peut_gerer_evenement(p_ev)
      or exists (select 1 from evenements x where x.id = p_ev and x.organisateur_id = auth.uid())
      or ((est_secretariat() or est_direction_bureau()) and exists (select 1 from evenements x where x.id = p_ev and x.pole_id is null));
$$;
revoke all on function public._informe_evenement(uuid) from public, anon;
grant execute on function public._informe_evenement(uuid) to authenticated;   -- appelée par les politiques ci-dessous

alter table public.evenement_messages add column if not exists merci boolean not null default false;

drop policy if exists w_ev_messages on public.evenement_messages;
create policy w_ev_messages on public.evenement_messages for insert with check (_informe_evenement(evenement_id));
drop policy if exists d_ev_messages on public.evenement_messages;
create policy d_ev_messages on public.evenement_messages for delete using (_informe_evenement(evenement_id));
drop policy if exists r_ev_messages on public.evenement_messages;
create policy r_ev_messages on public.evenement_messages for select using (
  _informe_evenement(evenement_id)
  or exists (select 1 from inscriptions i where i.evenement_id = evenement_messages.evenement_id and i.profil_id = auth.uid() and i.annulee_le is null));

create or replace function public.remercier_participants(p_evenement uuid, p_texte text)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare e evenements; t text := btrim(coalesce(p_texte, '')); ids uuid[]; n int;
begin
  if not _informe_evenement(p_evenement) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  select * into e from evenements where id = p_evenement;
  if e.id is null then raise exception 'Activité introuvable.'; end if;
  if e.debut > now() then raise exception 'Les remerciements s''envoient après l''activité.'; end if;
  if length(t) < 5 then raise exception 'Écrivez quelques mots de remerciement.'; end if;
  insert into evenement_messages (evenement_id, texte, important, merci) values (e.id, left(t, 2000), false, true);
  select array_agg(distinct i.profil_id) into ids from inscriptions i
   where i.evenement_id = e.id and i.annulee_le is null and i.profil_id is not null
     and (i.pointe_le is not null or exists (select 1 from presences x where x.inscription_id = i.id and x.present));
  n := notifier(ids, 'evenement.merci', left('Merci d''être venus · ' || e.titre, 120), t,
                '/espace#agenda', 'merci:' || e.id::text, 1::smallint, false);
  return coalesce(n, 0);
end $$;
revoke all on function public.remercier_participants(uuid, text) from public, anon;
grant execute on function public.remercier_participants(uuid, text) to authenticated;

-- -------------------------------------------------------------------------------------
-- §8. Caisse du forum.
--  a) Menu (articles et prix) dans les réglages, modifiable par le bureau (réglage public : les prix
--     de la restauration ne sont pas confidentiels). Valeurs de départ À CONFIRMER par le bureau.
--  b) caisse_du_jour : cartes, cotisations, dons, ventes, par moyen de paiement, et espèces à déposer.
--     Règle finances : trésorier, adjoint et présidence (voit_finances) voient toute la caisse ;
--     une autre personne de la trésorerie ne voit que ce qu'elle a encaissé elle-même.
-- -------------------------------------------------------------------------------------
insert into public.reglages (cle, valeur, libelle)
values ('forum_menu', '[]',  -- restauration entièrement offerte (président, 27/12) : la caisse restauration est masquée
        'Caisse du forum : articles et prix unitaires en euros (liste JSON, à confirmer par le bureau)')
on conflict (cle) do nothing;

create or replace function public.caisse_du_jour(p_jour date default null) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare j date := coalesce(p_jour, (now() at time zone 'Europe/Paris')::date); tout boolean := voit_finances(); res jsonb;
begin
  if not (est_tresorerie() or tout) then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  with p as (
    select x.* from paiements x
     where (x.created_at at time zone 'Europe/Paris')::date = j and (tout or x.encaisse_par = auth.uid())
  )
  select jsonb_build_object(
    'jour', j,
    'perimetre', case when tout then 'tout' else 'moi' end,
    'lignes', coalesce((select jsonb_agg(jsonb_build_object('objet', objet, 'moyen', moyen, 'sens', sens, 'nb', nb, 'total', total) order by objet, moyen)
                          from (select objet::text, moyen::text, sens, count(*)::int nb, sum(montant) total from p group by 1, 2, 3) g), '[]'::jsonb),
    'ventes', coalesce((select jsonb_agg(jsonb_build_object('libelle', lib, 'quantite', q, 'total', total) order by lib)
                          from (select split_part(note, ' × ', 1) lib,
                                       sum(coalesce(nullif(regexp_replace(split_part(note, ' × ', 2), '[^0-9]', '', 'g'), '')::int, 1))::int q,
                                       sum(montant) total
                                  from p where objet = 'service' and sens = 'encaissement' and note like '% × %' group by 1) v), '[]'::jsonb),
    'especes', coalesce((select sum(case when sens = 'remboursement' then -montant else montant end) from p where moyen = 'especes' and depose_en_banque_le is null), 0),
    'total', coalesce((select sum(case when sens = 'remboursement' then -montant else montant end) from p), 0)
  ) into res;
  return res;
end $$;
revoke all on function public.caisse_du_jour(date) from public, anon;
grant execute on function public.caisse_du_jour(date) to authenticated;

notify pgrst, 'reload schema';
commit;

-- =====================================================================================
-- CONTRÔLES APRÈS APPLICATION (lecture seule, en production)
-- select proname, md5(pg_get_functiondef(oid)) from pg_proc where proname in
--   ('pointer','scanner_evenement','fiche_scan','inscrire_evenement','inscrire_evenement_complet','rembourser',
--    'inscrire_sur_place','liste_accueil','compteur_evenement','compter_entree','remercier_participants',
--    'basculer_present','caisse_du_jour','encaisser_vente','chercher_membre_accueil') order by 1;
-- select pg_get_functiondef('public.pointer(uuid,text)'::regprocedure) ~ 'Essai : l''''accueil';           -- vrai
-- select pg_get_functiondef('public.inscrire_evenement(text,text,text,text,integer)'::regprocedure) ~ 'terminée'; -- vrai
-- select has_table_privilege('authenticated','public.entrees_anonymes','select');                          -- faux
-- select has_function_privilege('anon','public.compter_entree(uuid,integer)','execute');                    -- faux
-- select cle, valeur from reglages where cle in ('plafond_inscriptions_heure','forum_menu');
-- Les 3 billets pointés en décembre ne sont PAS remis à zéro ici (v8_corrections_donnees.sql, bloc C2).
--
-- RETOUR ARRIÈRE (section par section)
-- §1 F1–F9, F11, §3, §5 : rejouer les définitions d'avant, sauvegardées avant application par
--     pg_dump -s -t … ou /root/v8plan/build_schema.sh (base « ref », identique à la production du 27/12) :
--     psql -At -c "select pg_get_functiondef(oid) || ';' from pg_proc where proname in (...)" ref > avant_L1.sql
--     F11 : drop function liste_accueil(uuid) avant de recréer l'ancienne (signature de retour différente).
-- §1 F4, F10 ; §4 ; §6 ; §7 ; §8 : drop function chercher_membre_accueil(text), encaisser_vente(uuid,text,int,numeric,moyen_paiement,text),
--     compteur_evenement(uuid), compter_entree(uuid,integer), _seance_du_jour(uuid), _jour_compteur(uuid), _presents_jour(uuid,date),
--     _sans_billet_jour(uuid,date), basculer_present(uuid,boolean), remercier_participants(uuid,text), caisse_du_jour(date);
--     drop table entrees_anonymes; politiques w/d/r_ev_messages : recréer avec peut_gerer_evenement(evenement_id)
--     (r : « or exists (select 1 from inscriptions i where … i.profil_id = auth.uid() and i.annulee_le is null) ») ;
--     drop function _informe_evenement(uuid) ; alter table evenement_messages drop column merci ;
--     delete from reglages where cle in ('forum_menu') ; S5 : voir v8_fiabilite.sql ; S6 : drop index … (sans effet sur les données).
-- =====================================================================================
