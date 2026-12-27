-- =====================================================================
--  DIÉMÉ KUNDA : « Dossier de la personne » dans le back-office
--  Fichier : backoffice_dossier.sql  (PROPOSITION, NON APPLIQUÉE)
--  Conception : /home/claude/acteurs/V4-backoffice-dossier.md
--  Base : hvgssknvcbuqqjclbzfm. Définitions de départ lues EN BASE le 27/12/2026
--  (après urgent_26_12.sql et lot0.sql).
--
--  Contrat pour le front : /home/claude/plateforme-migrations/BACKOFFICE_CONTRAT.md
--  Tests                 : /home/claude/plateforme-migrations/backoffice_TESTS.md
--  Guides (fiches d'aide): /home/claude/plateforme-migrations/backoffice_fiches.sql (à part)
--
--  DÉCISIONS DU PRÉSIDENT (27/12/2026), appliquées ici :
--    D1. Le gouvernement (rôle admin / gouvernement) et la direction du bureau ne lisent JAMAIS
--        les échanges privés famille–pôle : ni lecture libre, ni lecture « tracée avec motif ».
--        -> fil_demande_supervision supprimée ; le niveau 'supervision' ne contient plus que le
--           résumé et des indicateurs (aucune description, réponse, fil, pièce) ; en base, les
--           messages, relais et candidatures ne sont plus lisibles par le gouvernement (section 8).
--        Exception : la personne a AUSSI un rôle de pôle ou est référente de la demande : elle lit
--        alors au titre de ce rôle, comme tout membre du pôle.
--    D2. La direction d'un pôle (responsable, adjoint) ouvre le dossier de toute famille qui a
--        accepté le partage (consentement existant : profils.consentement_poles_le, lu par
--        _personne_partageable). Elle y voit l'identité utile, le contact et le foyer, mais
--        seulement les demandes de SON pôle. Santé et handicap : Solidarité seulement, avec ce
--        même consentement.
--    D3. Finances des personnes (cotisations, formule, paiements, reçus) : trésorier, trésorier
--        adjoint, président, vice-président SEULEMENT (voit_finances). Les autres admins ne les
--        voient plus, ni dans le dossier, ni dans la table paiements (écran Membres compris).
--        Encaisser reste possible pour ceux qui encaissent aujourd'hui (est_tresorerie inchangée),
--        sans lecture du dossier financier (section 9).
--    D4. Handicap visible seulement par la Solidarité : vue_pole corrigée (section 10).
--    D5. Préfixe DOS- conservé. Correctifs gardés : entrée du secrétariat et de la trésorerie
--        (mes_acces / est_equipe_bo), fusion de fiches sans perte.
--    D6. (panel d'adhérents V5) Le lien d'alliance (profils.lien = 'mariage', « Par le mariage »)
--        n'est renvoyé à personne par dossier_personne, chercher_personne ni liste_membres_bo
--        (nouvelle source de l'écran Membres et de son export, section 11).
--
--  Contenu :
--    1. Numéro de dossier lisible (DOS-2026-0042) + personne du dossier (beneficiaire_id)
--    2. Fonctions de droits
--    3. Notes internes sur la personne (par pôle, ou secrétariat)
--    4. RPC : chercher_personne, liste_demandes_bo, dossier_personne, dossier_foyer,
--       ajouter_note_personne (fil_demande_supervision : SUPPRIMÉE, D1)
--    5. Correctif fusion de fiches (_fusionner perdait demandes, suivis et rapports)
--    6. mes_acces() enrichi (direction, finances, encaisser, equipe)
--    7. Index
--    8. D1 : étanchéité des échanges en base + reorienter_demande         [transaction à part]
--    9. D3 : finances des personnes réservées (paiements, fiche_scan…)    [transaction à part]
--   10. D4 : vue_pole, handicap pour la Solidarité seulement             [transaction à part]
--   11. D3 + D6 : liste_membres_bo, source de l'écran Membres            [transaction à part]
--   12. AJOUT FRONT : mes_a_traiter() + personne_id, prenom, pour_prenom   [transaction à part]
--
--  Rejouable : create or replace, if exists, drop policy if exists partout.
--
--  Pourquoi « DOS- » et pas « DK- » : les numéros de membre sont déjà DK-2026-0010
--  (signer_charte). Un dossier DK-2026-0042 se confondrait avec un membre.
--  Les dossiers du Fonds d'avenir restent AV-2026-001.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Numéro de dossier et personne du dossier
-- ---------------------------------------------------------------------
create table if not exists compteurs_dossiers (
  annee   int primary key,
  dernier int not null default 0
);
alter table compteurs_dossiers enable row level security;   -- aucune politique : invisible du client

alter table demandes add column if not exists numero text;
-- La personne à qui appartient le dossier : le proche (pour_personne_id) ou, à défaut, l'auteur lui-même.
-- Colonne distincte de pour_personne_id pour NE PAS changer le sens de celle-ci : remplir pour_personne_id
-- donnerait aux référents de suivi de l'auteur (suivi_referents) l'accès à ses propres demandes (_famille_demande).
alter table demandes add column if not exists beneficiaire_id uuid references personnes(id) on delete set null;

create or replace function _prochain_numero_dossier(p_le timestamptz default now()) returns text
language plpgsql security definer set search_path = public as $$
declare a int := extract(year from (coalesce(p_le, now()) at time zone 'Europe/Paris'))::int; n int;
begin
  insert into compteurs_dossiers as c (annee, dernier) values (a, 1)
  on conflict (annee) do update set dernier = c.dernier + 1
  returning c.dernier into n;
  return 'DOS-' || a || '-' || lpad(n::text, 4, '0');
end $$;

-- Déclencheur BEFORE : nommé « demandes_t_dossier » pour passer APRÈS « demandes_router »
-- (ordre alphabétique), donc auteur_id déjà fixé par router_demande.
create or replace function _demandes_dossier() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.numero := _prochain_numero_dossier(coalesce(new.created_at, now()));
    new.beneficiaire_id := coalesce(new.pour_personne_id, _personne_de(new.auteur_id));
  else
    new.numero := coalesce(old.numero, new.numero);            -- jamais modifiable une fois donné
    if new.pour_personne_id is distinct from old.pour_personne_id then
      new.beneficiaire_id := coalesce(new.pour_personne_id, _personne_de(new.auteur_id));
    elsif new.beneficiaire_id is distinct from old.beneficiaire_id
          and coalesce(current_setting('dk.systeme', true), '') <> '1'
          and not est_gouvernement() then
      new.beneficiaire_id := old.beneficiaire_id;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists demandes_t_dossier on demandes;
create trigger demandes_t_dossier before insert or update on demandes
  for each row execute function _demandes_dossier();

-- Reprise de l'existant (9 demandes au 27/12) : numéros dans l'ordre de création, par année.
-- demandes_router est suspendu le temps de la reprise pour ne pas toucher updated_at.
alter table demandes disable trigger demandes_router;
select set_config('dk.systeme', '1', true);   -- laisse demandes_t_dossier écrire beneficiaire_id
update demandes d set beneficiaire_id = coalesce(d.pour_personne_id, _personne_de(d.auteur_id))
 where d.beneficiaire_id is null;
with n as (
  select id, extract(year from created_at at time zone 'Europe/Paris')::int as a,
         row_number() over (partition by extract(year from created_at at time zone 'Europe/Paris') order by created_at, id) as r
    from demandes where numero is null)
update demandes d set numero = 'DOS-' || n.a || '-' || lpad(n.r::text, 4, '0') from n where n.id = d.id;
alter table demandes enable trigger demandes_router;
select set_config('dk.systeme', '0', true);

insert into compteurs_dossiers (annee, dernier)
  select split_part(numero, '-', 2)::int, max(split_part(numero, '-', 3)::int)
    from demandes where numero like 'DOS-%' group by 1
on conflict (annee) do update set dernier = greatest(compteurs_dossiers.dernier, excluded.dernier);

alter table demandes alter column numero set not null;
create unique index if not exists demandes_numero_key on demandes (numero);

-- ---------------------------------------------------------------------
-- 2. Fonctions de droits
-- ---------------------------------------------------------------------
-- Président et vice-président (supervision du bureau, sans être « gouvernement » technique)
create or replace function est_direction_bureau() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profils where id = auth.uid() and fonction_bureau in ('president','vice_president'));
$$;

-- D3. Finances d'une personne (cotisations, formule, paiements, reçus) : trésorier, trésorier adjoint,
-- président, vice-président. Par la FONCTION au bureau, pas par le rôle technique : un compte 'admin'
-- sans fonction ne les voit pas. Encaisser reste réglé par est_tresorerie() (inchangée).
create or replace function voit_finances() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profils where id = auth.uid()
                 and fonction_bureau in ('tresorier','tresorier_adjoint','president','vice_president'));
$$;

-- D2. Direction d'un pôle (responsable ou adjoint d'au moins un pôle)
create or replace function dirige_un_pole() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from pole_membres where profil_id = auth.uid() and fonction in ('responsable','adjoint'));
$$;

-- Qui entre dans le back-office (le front s'en sert pour choisir la navigation)
create or replace function est_equipe_bo() returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement() or est_secretariat() or est_tresorerie() or est_direction_bureau()
      or exists(select 1 from pole_membres where profil_id = auth.uid())
      or exists(select 1 from profils where id = auth.uid() and (benevole or intervenant));
$$;

create or replace function _profil_de_personne(p uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select profil_id from personnes where id = p;
$$;

-- Niveau de lecture d'UNE demande pour l'appelant, dans le back-office :
--   'aucun'        : n'apparaît pas
--   'famille'      : l'appelant est l'auteur ou un référent de suivi côté famille (il la suit dans son espace)
--   'confidentiel' : (retiré en V5, B2) n'est plus jamais renvoyé : la santé est 'complet' ou 'aucun'
--   'resume'       : numéro, service, pôle, statut, objet, motif, référent, dates (secrétariat, pour orienter)
--   'supervision'  : (D1) gouvernement et direction du bureau : le résumé + indicateurs de suivi (en retard,
--                    date et côté du dernier échange, nombre de messages et de pièces). JAMAIS la description,
--                    les réponses, le fil, les notes internes ni les pièces. Plus de lecture « tracée ».
--   'complet'      : tout, notes internes comprises (pôle hors jeune relève, référent ; santé : référent ou direction du pôle)
-- Les pièces suivent en plus voit_pieces() (CV, lettres : famille + référent + direction du pôle).
-- Un membre du gouvernement qui est AUSSI membre du pôle ou référent obtient 'complet' par ce rôle (testé avant).
create or replace function niveau_demande(p_demande uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare x demandes;
begin
  if auth.uid() is null then return 'aucun'; end if;
  select * into x from demandes where id = p_demande;
  if x.id is null then return 'aucun'; end if;
  if x.auteur_id = auth.uid() then return 'famille'; end if;
  if coalesce(x.sante, false) then
    -- B2 (V5) : une demande santé n'existe que pour la Solidarité habilitée (référent, direction du pôle).
    -- Plus de niveau 'confidentiel' pour le gouvernement ni la présidence : ni ligne, ni compteur, ni numéro.
    if x.referent_id = auth.uid() or dirige_le_pole(x.pole_id) then return 'complet'; end if;
    return 'aucun';
  end if;
  if x.referent_id = auth.uid()
     or exists(select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve') then
    return 'complet';
  end if;
  if est_gouvernement() or est_direction_bureau() then return 'supervision'; end if;
  if est_secretariat() then return 'resume'; end if;            -- la jeune relève ne voit pas les dossiers
  if x.pour_personne_id is not null and est_referent_de(x.pour_personne_id) then return 'famille'; end if;
  return 'aucun';
end $$;

-- Demandes rattachées à une personne (dossier) : celles où elle est la personne du dossier,
-- ou l'auteur quand la demande n'est pour personne d'autre.
create or replace function _demandes_de_personne(p uuid) returns setof demandes
language sql stable security definer set search_path = public as $$
  select d.* from demandes d
   where d.beneficiaire_id = p
      or d.pour_personne_id = p
      or (d.pour_personne_id is null and d.auteur_id = _profil_de_personne(p));
$$;

-- I3 (V5) : qui « suit » la personne sans passer par le consentement de partage :
-- son référent de suivi, ou le référent / la direction du pôle d'une de ses demandes en cours.
-- Remplace peut_rapporter(p) dans les droits du dossier : peut_rapporter contient aussi
-- « direction Solidarité + un référent de suivi existe », sans consentement (contraire à D2).
create or replace function _suit_personne(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
         est_referent_de(p)
      or exists(select 1 from _demandes_de_personne(p) d
                 where d.statut <> 'close' and (d.referent_id = auth.uid() or dirige_le_pole(d.pole_id))));
$$;

-- Ouvrir le dossier d'une personne
create or replace function peut_ouvrir_dossier(p uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare x personnes;
begin
  if auth.uid() is null then return false; end if;
  select * into x from personnes where id = p;
  if x.id is null or coalesce(x.efface, false) then return false; end if;
  -- registre (gouvernement, direction du bureau, secrétariat) et finances (D3 : trésorier, adjoint, présidence)
  if est_gouvernement() or est_direction_bureau() or est_secretariat() or voit_finances() then return true; end if;
  if exists(select 1 from _demandes_de_personne(p) d where niveau_demande(d.id) in ('complet','resume')) then return true; end if;
  if _suit_personne(p) then return true; end if;                       -- I3 : référent de suivi, référent / direction d'une de ses demandes
  if _personne_partageable(x) and dirige_un_pole() then return true; end if;   -- D2 : partage consenti (Solidarité comprise)
  return false;
end $$;

-- Coordonnées (téléphone, e-mail) : registre, finances, pôle qui traite une de ses demandes, suivi,
-- et (D2) direction d'un pôle si la famille a accepté le partage (vue_pole donne déjà ce téléphone).
-- Les personnes qui encaissent sans voir les finances (est_tresorerie seule) n'ont plus le contact par le dossier.
create or replace function _voit_contact(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select est_gouvernement() or est_direction_bureau() or est_secretariat() or voit_finances()
      or exists(select 1 from _demandes_de_personne(p) d where niveau_demande(d.id) = 'complet')
      or _suit_personne(p)                                                  -- I3 (avant : peut_rapporter)
      or (dirige_un_pole() and exists(select 1 from personnes x where x.id = p and _personne_partageable(x)));
$$;

-- Santé et handicap (besoin 'handicap', notes sensibles) : Solidarité seulement, avec le consentement de partage.
-- (direction du pôle Solidarité, ou référent d'une demande santé de la personne, toujours rangée au pôle Solidarité)
create or replace function _voit_sante(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from personnes x where x.id = p and _personne_partageable(x))
     and (dirige_le_pole('solidarite')
          or exists(select 1 from _demandes_de_personne(p) d
                     where d.sante and d.pole_id = 'solidarite' and d.referent_id = auth.uid()));
$$;

-- B1 (V5) : épuration des détails du journal.
--  - lien (« Par le mariage »), pere, mere, conjoint : la valeur n'est jamais gardée (marque 'famille_modifiee') ;
--  - carte_jeton (QR de la carte) : jamais gardé (marque 'nouveau_qr') ;
--  - champs financiers d'une personne : seulement leur NOM, dans 'finances_modifiees' (le dossier le retire
--    encore pour qui n'a pas voit_finances).
-- Sert à la source (journaliser, section 13), au masquage de l'existant (original gardé dans journal_masque) et en relecture (dossier_personne).
create or replace function _journal_epure(p_objet text, d jsonb) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select case when d is null or jsonb_typeof(d) <> 'object' then d else
    (d - array['lien','pere','mere','conjoint','carte_jeton',
               'formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
               'paye_le','paye_note','prix_applique'])
    || case when d ?| array['lien','pere','mere','conjoint'] then '{"famille_modifiee": true}'::jsonb else '{}'::jsonb end
    || case when d ? 'carte_jeton' then '{"nouveau_qr": true}'::jsonb else '{}'::jsonb end
    || coalesce((select jsonb_build_object('finances_modifiees',
                    coalesce(d->'finances_modifiees', '[]'::jsonb) || jsonb_agg(k order by k))
                   from jsonb_object_keys(d) k
                  where k in ('formule','formule_souhaitee','declare_senior','cotisation_a_jour_jusquau','virement_permanent_le',
                              'paye_le','paye_note','prix_applique')
                 having count(*) > 0), '{}'::jsonb)
  end;
$$;

-- ---------------------------------------------------------------------
-- 3. Notes internes sur la personne
-- ---------------------------------------------------------------------
create table if not exists notes_personne (
  id          uuid primary key default gen_random_uuid(),
  personne_id uuid not null references personnes(id) on delete cascade,
  pole_id     text references poles(id),        -- null = note du secrétariat / de l'accueil
  demande_id  uuid references demandes(id) on delete set null,
  auteur_id   uuid references profils(id) on delete set null,
  texte       text not null check (char_length(texte) between 2 and 2000),
  sensible    boolean not null default false,   -- santé : pôle Solidarité seulement
  created_at  timestamptz not null default now(),
  check (not sensible or pole_id = 'solidarite')
);
alter table notes_personne enable row level security;

create or replace function voit_note_personne(n notes_personne) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when n.sensible then dirige_le_pole('solidarite') or n.auteur_id = auth.uid()
    when n.pole_id is null then est_gouvernement() or est_direction_bureau() or est_secretariat()
    else exists(select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = n.pole_id and m.fonction <> 'jeune_releve')
  end;
$$;

drop policy if exists r_notes_personne on notes_personne;
create policy r_notes_personne on notes_personne for select using (voit_note_personne(notes_personne));
-- pas de politique d'écriture : on écrit par ajouter_note_personne()

create or replace function ajouter_note_personne(p_personne uuid, p_texte text, p_pole text default null,
                                                 p_demande uuid default null, p_sensible boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid; t text := btrim(coalesce(p_texte, ''));
begin
  if char_length(t) < 2 then raise exception 'Écrivez la note.'; end if;
  if not peut_ouvrir_dossier(p_personne) then raise exception 'Dossier non accessible.'; end if;
  if p_pole is null then
    if not (est_gouvernement() or est_direction_bureau() or est_secretariat()) then
      raise exception 'Choisissez votre pôle pour cette note.'; end if;
  elsif not exists(select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = p_pole and m.fonction <> 'jeune_releve') then
    raise exception 'Vous n''êtes pas dans ce pôle.';
  end if;
  if coalesce(p_sensible, false) and coalesce(p_pole, '') <> 'solidarite' then
    raise exception 'Une note de santé ne s''écrit que dans le pôle Solidarité.'; end if;
  if p_demande is not null and niveau_demande(p_demande) <> 'complet' then raise exception 'Demande non accessible.'; end if;
  insert into notes_personne (personne_id, pole_id, demande_id, auteur_id, texte, sensible)
  values (p_personne, p_pole, p_demande, auth.uid(), left(t, 2000), coalesce(p_sensible, false))
  returning id into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 4. RPC du back-office
-- ---------------------------------------------------------------------

-- 4.1 Une demande en JSON, filtrée selon le niveau
create or replace function _demande_json(d demandes, p_niveau text, p_avec_fil boolean default false) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', d.id, 'numero', d.numero, 'niveau', p_niveau,
    'service', case when p_niveau = 'confidentiel' then 'Accompagnement confidentiel' else s.nom end,
    'pole_id', d.pole_id, 'pole', po.nom,
    'statut', d.statut, 'urgente', d.urgente, 'sante', coalesce(d.sante, false),
    'created_at', d.created_at, 'updated_at', d.updated_at,
    'personne_id', case when p_niveau <> 'confidentiel' then d.beneficiaire_id end,
    'en_retard', case when p_niveau in ('resume','supervision','complet') then _demande_en_retard(d.id) end,
    'referent_id', case when p_niveau in ('resume','supervision','complet') then d.referent_id end,
    'referent', case when p_niveau in ('resume','supervision','complet') and d.referent_id is not null then nom_affiche(d.referent_id) end,
    'objet', case when p_niveau in ('famille','resume','supervision','complet') then d.objet end,
    'motif', case when p_niveau in ('resume','supervision','complet') then d.motif end,
    'auteur', case when p_niveau in ('resume','supervision','complet') then nom_affiche(d.auteur_id) end,
    'par_un_proche', case when p_niveau <> 'confidentiel' then (d.pour_personne_id is not null
                       and d.auteur_id is distinct from _profil_de_personne(d.pour_personne_id)) end,
    -- D1 : la description (texte écrit par la famille au pôle) n'est renvoyée qu'au niveau 'complet'
    'description', case when p_niveau = 'complet' then d.description end,
    'reponses', case when p_niveau = 'complet' then d.reponses end,
    'nb_messages', case when p_niveau in ('supervision','complet') then
        (select count(*) from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)) end,
    'dernier_echange', case when p_niveau in ('supervision','complet') then
        (select jsonb_build_object('le', m.created_at,
                                   'de', case when m.auteur_id = any(_famille_demande(d.id)) then 'famille' else 'equipe' end)
           from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)
          order by m.created_at desc limit 1) end,
    'pieces', case when p_niveau = 'complet' and voit_pieces(d.id) then
        (select coalesce(jsonb_agg(jsonb_build_object('id', pc.id, 'nature', pc.nature, 'libelle', pc.libelle, 'etat', pc.etat,
                  'motif', pc.motif, 'nom_fichier', pc.nom_fichier, 'chemin', pc.chemin, 'le', pc.created_at) order by pc.created_at), '[]'::jsonb)
           from demande_pieces pc where pc.demande_id = d.id) end,
    'nb_pieces', case when p_niveau in ('supervision','complet') then
        (select count(*) from demande_pieces pc where pc.demande_id = d.id) end,
    'fil', case when p_niveau = 'complet' and p_avec_fil then
        (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'le', m.created_at, 'qui', m.auteur_nom, 'interne', coalesce(m.interne, false),
                  'de', case when m.auteur_id = any(_famille_demande(d.id)) then 'famille' when m.auteur_id is null then 'systeme' else 'equipe' end,
                  'texte', m.contenu) order by m.created_at), '[]'::jsonb)
           from demande_messages m where m.demande_id = d.id) end
  ))
  from (select 1) one
  left join services s on s.id = d.service_id
  left join poles po on po.id = d.pole_id;
$$;

-- 4.2 Recherche d'une personne : nom (sans accents, dans n'importe quel ordre), téléphone (9 derniers chiffres),
--     numéro de membre (DK-…) ou numéro de dossier (DOS-…). Ne renvoie que les personnes dont l'appelant peut ouvrir le dossier.
create or replace function chercher_personne(p_q text, p_limite int default 20)
returns table(personne_id uuid, profil_id uuid, prenom text, nom text, numero_membre text, ville text, age int,
              telephone text, est_membre boolean, dossiers_ouverts int, dossiers_total int)
language plpgsql stable security definer set search_path = public as $$
declare q text := btrim(coalesce(p_q, '')); chiffres text; termes text[];
begin
  if not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  if char_length(q) < 2 then return; end if;
  chiffres := regexp_replace(q, '\D', '', 'g');
  termes := array(select _norm_nom(w.t) from regexp_split_to_table(q, '\s+') as w(t) where _norm_nom(w.t) <> '');
  -- I2 (V5) : le filtre des droits (peut_ouvrir_dossier) joue DANS la sélection, AVANT la limite :
  -- un nom de famille commun ne masque plus les fiches que l'appelant peut ouvrir.
  -- DOS- : seulement un dossier que l'appelant voit (niveau resume, supervision ou complet), jamais la santé hors Solidarité.
  -- M2 : comparaison sur les expressions indexées de chaque table (trigramme, téléphone à 9 chiffres en égalité).
  return query
    with cand as (
      select x.id from personnes x left join profils pr on pr.id = x.profil_id
       where not coalesce(x.efface, false)
         and (
              (cardinality(termes) > 0 and not exists (select 1 from unnest(termes) as u(t)
                  where (_norm_nom(x.prenom) || '|' || _norm_nom(x.nom) || '|' || _norm_nom(x.nom_usage)) not like '%' || u.t || '%'
                    and coalesce(_norm_nom(pr.prenom) || '|' || _norm_nom(pr.nom) || '|' || _norm_nom(pr.nom_usage), '') not like '%' || u.t || '%'))
           or (char_length(chiffres) >= 9
               and (right(regexp_replace(coalesce(pr.telephone, ''), '\D', '', 'g'), 9) = right(chiffres, 9)
                    or right(regexp_replace(coalesce(x.telephone, ''), '\D', '', 'g'), 9) = right(chiffres, 9)))
           or (char_length(chiffres) between 4 and 8
               and (right(regexp_replace(coalesce(pr.telephone, ''), '\D', '', 'g'), 9) like '%' || chiffres || '%'
                    or right(regexp_replace(coalesce(x.telephone, ''), '\D', '', 'g'), 9) like '%' || chiffres || '%'))
           or (upper(q) like 'DK-%' and upper(pr.numero_membre) = upper(q))
           or (upper(q) like 'DOS-%' and exists (select 1 from demandes d where upper(d.numero) = upper(q) and d.beneficiaire_id = x.id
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
     -- (droits déjà filtrés dans cand, avant la limite)
     order by (x.profil_id is null), coalesce(pr.prenom, x.prenom), coalesce(pr.nom, x.nom)
     limit greatest(1, least(coalesce(p_limite, 20), 100));
end $$;

-- 4.3 File des demandes du back-office : numéro + nom de la personne, pour ouvrir son dossier d'un clic
create or replace function liste_demandes_bo(p_pole text default null, p_etat text default 'ouvertes')
returns table(id uuid, numero text, service text, pole_id text, pole text, statut statut_demande, urgente boolean,
              sante boolean, objet text, created_at timestamptz, updated_at timestamptz, referent text,
              en_retard boolean, niveau text, personne_id uuid, personne text, auteur text, par_un_proche boolean,
              autres_dossiers int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  return query
    select d.id, d.numero,
           case when n.niv = 'confidentiel' then 'Accompagnement confidentiel' else s.nom end,
           d.pole_id, po.nom, d.statut, d.urgente, coalesce(d.sante, false),
           case when n.niv in ('resume','supervision','complet') then d.objet end,
           d.created_at, d.updated_at,
           case when n.niv <> 'confidentiel' and d.referent_id is not null then nom_affiche(d.referent_id) end,
           case when n.niv <> 'confidentiel' then _demande_en_retard(d.id) else false end,
           n.niv,
           case when n.niv <> 'confidentiel' then d.beneficiaire_id end,
           case when n.niv <> 'confidentiel' then
             (select trim(coalesce(x.prenom,'') || ' ' || coalesce(x.nom_usage, x.nom, '')) from personnes x where x.id = d.beneficiaire_id) end,
           case when n.niv <> 'confidentiel' then nom_affiche(d.auteur_id) end,
           case when n.niv <> 'confidentiel' then (d.pour_personne_id is not null
                and d.auteur_id is distinct from _profil_de_personne(d.pour_personne_id)) end,
           case when n.niv <> 'confidentiel' and d.beneficiaire_id is not null then
             (select count(*)::int from _demandes_de_personne(d.beneficiaire_id) o where o.id <> d.id and niveau_demande(o.id) <> 'aucun') end
      from demandes d
      cross join lateral (select niveau_demande(d.id) as niv) n
      left join services s on s.id = d.service_id
      left join poles po on po.id = d.pole_id
     where n.niv in ('resume','supervision','complet')   -- B2 : plus de ligne « confidentiel »
       and (p_pole is null or d.pole_id = p_pole)
       and (coalesce(p_etat, 'toutes') = 'toutes'
            or (p_etat = 'ouvertes' and d.statut in ('nouvelle','prise_en_charge','en_cours'))
            or (p_etat = 'terminees' and d.statut in ('resolue','close')))
     order by d.urgente desc, d.created_at;
end $$;

-- 4.4 (D1) Plus de lecture « tracée » des échanges par le gouvernement : la fonction proposée le 27/12 au matin
--     (fil_demande_supervision) est retirée. Rien ne la remplace.
drop function if exists fil_demande_supervision(uuid, text);

-- 4.5 LE DOSSIER DE LA PERSONNE
--   p_personne : id dans personnes (membre ou proche non membre) ; ou p_profil : id du compte.
--   Renvoie un jsonb dont chaque rubrique n'existe que si l'appelant y a droit ('droits' le dit au front).
--   Chaque ouverture est tracée au journal (au plus une ligne par personne et par demi-heure).
create or replace function dossier_personne(p_personne uuid default null, p_profil uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  pid uuid := coalesce(p_personne, _personne_de(p_profil));
  x personnes; pr profils;
  registre boolean; finances boolean; contact boolean; sante boolean; commission boolean;
  v_dem jsonb; v_pour jsonb; v_foyer jsonb; v_act jsonb; v_fin jsonb; v_suivi jsonb; v_notes jsonb;
  v_eng jsonb; v_avenir jsonb; v_chrono jsonb; v_ident jsonb; v_journal jsonb;
begin
  if pid is null or not peut_ouvrir_dossier(pid) then raise exception 'Dossier introuvable ou non accessible.'; end if;
  select * into x from personnes where id = pid;
  if x.profil_id is not null then select * into pr from profils where id = x.profil_id; end if;

  registre   := est_gouvernement() or est_direction_bureau() or est_secretariat();
  finances   := voit_finances();
  contact    := _voit_contact(pid);
  sante      := _voit_sante(pid);
  commission := _est_commission();

  -- Trace de consultation (RGPD : qui a ouvert quel dossier)
  if not exists (select 1 from journal j where j.acteur_id = auth.uid() and j.action = 'consultation'
                   and j.objet = 'dossier_personne' and j.objet_id = pid::text and j.le > now() - interval '30 minutes') then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'consultation', 'dossier_personne', pid::text, null);
  end if;

  -- Identité utile
  v_ident := jsonb_strip_nulls(jsonb_build_object(
    'personne_id', x.id, 'profil_id', x.profil_id, 'est_membre', x.profil_id is not null,
    'prenom', coalesce(pr.prenom, x.prenom), 'nom', coalesce(pr.nom, x.nom), 'nom_usage', coalesce(pr.nom_usage, x.nom_usage),
    'age', _age(coalesce(pr.date_naissance, x.date_naissance), x.annee_naissance),
    'mineur', case when x.profil_id is not null then est_mineur(x.profil_id) else coalesce(x.mineur_declare, false) end,
    'ville', coalesce(pr.ville, x.ville), 'pays', coalesce(pr.pays, x.pays_residence),
    'village', (select v.nom from villages v where v.id = coalesce(pr.village_id, x.village_id)),
    'numero_membre', pr.numero_membre,
    'membre_depuis', case when registre then pr.charte_signee_le end,
    'carte', case when x.profil_id is not null then jsonb_build_object('statut', pr.statut, 'valide', carte_valide(pr.id)) end,
    'activite', x.activite, 'classe', x.classe, 'etablissement', x.etablissement,
    'besoins', case when sante then to_jsonb(x.besoins_codes) else to_jsonb(array_remove(coalesce(x.besoins_codes, '{}'), 'handicap')) end,
    'photo', case when photo_visible(pid) then x.photo_path end,   -- M1 (V5) : chemin seulement à qui peut voir la photo
    'telephone', case when contact then nullif(btrim(coalesce(pr.telephone, x.telephone)), '') end,
    'email', case when contact then coalesce(pr.email, x.email) end,
    'decede', case when x.decede then true end,
    'saisi_par', case when x.profil_id is null and registre then nom_affiche(x.cree_par) end,
    'consentement_poles', case when x.profil_id is not null then pr.consentement_poles_le is not null end
  ));

  -- Ses dossiers (demandes), du plus récent au plus ancien, avec le fil quand l'appelant traite la demande
  select coalesce(jsonb_agg(_demande_json(d, n.niv, true) order by (d.statut in ('resolue','close')), d.created_at desc), '[]'::jsonb)
    into v_dem
    from demandes d cross join lateral (select niveau_demande(d.id) as niv) n
   where d.id in (select dd.id from _demandes_de_personne(pid) dd)
     and n.niv in ('resume','supervision','complet');   -- B2 : plus de ligne « confidentiel »

  -- Demandes qu'il a faites pour des proches (résumé seulement, lien vers le dossier du proche)
  if x.profil_id is not null then
    select coalesce(jsonb_agg(_demande_json(d, n.niv, false) order by d.created_at desc), '[]'::jsonb)
      into v_pour
      from demandes d cross join lateral (select niveau_demande(d.id) as niv) n
     where d.auteur_id = x.profil_id and d.beneficiaire_id is distinct from pid
       and n.niv in ('resume','supervision','complet');
  end if;

  -- Foyer(s) : registre, ou pôle qui traite une de ses demandes, ou direction de pôle si partage consenti (D2).
  -- Le rôle dans le foyer (responsable, conjoint, enfant…) est donné ; le lien d'alliance « Par le mariage »
  -- (profils.lien) ne l'est jamais (D6).
  if registre or contact or _personne_partageable(x) then
    select coalesce(jsonb_agg(jsonb_build_object(
             'foyer_id', f.foyer_id, 'mon_role', f.role,
             'membres', (select coalesce(jsonb_agg(jsonb_build_object(
                            'personne_id', y.id, 'prenom', y.prenom, 'nom', coalesce(y.nom_usage, y.nom), 'role', g.role,
                            'age', _age(y.date_naissance, y.annee_naissance), 'est_membre', y.profil_id is not null,
                            'ouvrable', peut_ouvrir_dossier(y.id),
                            'dossiers_ouverts', (select count(*) from _demandes_de_personne(y.id) dd
                                                  where dd.statut not in ('resolue','close') and niveau_demande(dd.id) <> 'aucun'))
                          order by g.role, y.date_naissance nulls last), '[]'::jsonb)
                         from foyer_membres g join personnes y on y.id = g.personne_id
                        where g.foyer_id = f.foyer_id and y.id <> pid and not coalesce(y.efface, false) and not coalesce(y.decede, false)))), '[]'::jsonb)
      into v_foyer from foyer_membres f where f.personne_id = pid;
  end if;

  -- Activités : par activité, seulement si l'appelant est au registre ou organise l'activité. « Payé » : finances seulement.
  select coalesce(jsonb_agg(a order by a->>'le' desc), '[]'::jsonb) into v_act from (
    select jsonb_strip_nulls(jsonb_build_object('evenement_id', e.id, 'titre', e.titre, 'le', e.debut, 'pole_id', e.pole_id,
             'present', i.pointe_le is not null, 'annulee', i.annulee_le is not null,
             'paye', case when finances then i.paye_le is not null end, 'prix', case when finances then i.prix_applique end)) a
      from inscriptions i join evenements e on e.id = i.evenement_id
     where x.profil_id is not null and i.profil_id = x.profil_id and (registre or peut_gerer_evenement(e.id))
    union all
    select jsonb_build_object('evenement_id', e.id, 'titre', e.titre, 'le', e.debut, 'pole_id', e.pole_id,
             'present', exists(select 1 from presences ps where ps.inscription_id = i.id and ps.personne_id = pid and ps.present),
             'annulee', i.annulee_le is not null, 'inscrit_par', nom_affiche(i.profil_id))
      from inscription_personnes ip join inscriptions i on i.id = ip.inscription_id join evenements e on e.id = i.evenement_id
     where ip.personne_id = pid and (registre or peut_gerer_evenement(e.id))
     limit 200) t;

  -- Finances : trésorerie, président, vice-président
  if finances and x.profil_id is not null then
    v_fin := jsonb_build_object(
      'formule', pr.formule, 'carte_jusquau', pr.carte_valide_jusquau, 'cotisation_jusquau', pr.cotisation_a_jour_jusquau,
      'cotisation_a_jour', coalesce(pr.cotisation_a_jour_jusquau >= current_date, false),
      'virement_permanent_le', pr.virement_permanent_le,
      'paiements', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'numero_recu', p.numero_recu, 'objet', p.objet, 'montant', p.montant,
                       'moyen', p.moyen, 'sens', p.sens, 'le', p.created_at, 'depose', p.depose_en_banque_le is not null) order by p.created_at desc), '[]'::jsonb)
                      from (select * from paiements where profil_id = x.profil_id order by created_at desc limit 100) p),
      'en_ligne', (select coalesce(jsonb_agg(jsonb_build_object('objet', o.objet, 'montant', o.montant, 'statut', o.statut,
                       'echeances', o.echeances, 'fin_echeancier', o.fin_echeancier, 'le', o.created_at, 'pour', o.pour_libelle) order by o.created_at desc), '[]'::jsonb)
                      from (select * from paiements_en_ligne where (profil_id = x.profil_id or payeur_id = x.profil_id) order by created_at desc limit 50) o));
  end if;

  -- Fonds d'avenir : la commission seulement (titre et statut ; le détail reste dans l'écran Fonds d'avenir)
  if commission and x.profil_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'numero', a.numero, 'titre', a.titre, 'statut', a.statut, 'depose_le', a.depose_le)
                              order by a.created_at desc), '[]'::jsonb)
      into v_avenir from dossiers_avenir a where a.profil_id = x.profil_id and a.statut <> 'brouillon';
  end if;

  -- Rapports de suivi (référents, intervenants) : texte si auteur, référent de la personne, ou pôle qui traite la demande liée
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', r.id, 'le', r.created_at, 'type', r.type, 'etat', r.etat, 'auteur', r.auteur_nom,
           'demande_id', r.demande_id, 'prochaine_le', r.prochaine_le,
           'fait', case when lis then r.fait end, 'pas_fait', case when lis then r.pas_fait end, 'texte', case when lis then r.texte end))
           order by r.created_at desc), '[]'::jsonb)
    into v_suivi
    from rapports_suivi r
    cross join lateral (select (r.auteur_id = auth.uid() or est_referent_de(pid)
                                or (r.demande_id is not null and niveau_demande(r.demande_id) = 'complet')) as lis) l
   where r.personne_id = pid
     and (lis or (r.demande_id is null and (registre or _suit_personne(pid)))
              or (r.demande_id is not null and niveau_demande(r.demande_id) in ('supervision','complet')));

  -- Notes internes (celles de mes pôles, ou du secrétariat si j'y ai droit)
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'le', n.created_at, 'pole_id', n.pole_id, 'auteur', nom_affiche(n.auteur_id),
           'texte', n.texte, 'sensible', n.sensible, 'demande_id', n.demande_id) order by n.created_at desc), '[]'::jsonb)
    into v_notes from notes_personne n where n.personne_id = pid and voit_note_personne(n);

  -- Engagements dans la maison (bureau, pôles, accompagnements)
  if x.profil_id is not null then
    v_eng := jsonb_strip_nulls(jsonb_build_object(
      'fonction_bureau', pr.fonction_bureau,
      'poles', (select jsonb_agg(jsonb_build_object('pole_id', m.pole_id, 'fonction', m.fonction)) from pole_membres m where m.profil_id = x.profil_id),
      'benevole', case when pr.benevole then true end, 'intervenant', case when pr.intervenant then true end,
      'accompagnateur', (select a.actif from accompagnateurs a where a.profil_id = x.profil_id),
      'sorties_accompagnees', (select count(*) from accompagnements a where a.profil_id = x.profil_id and a.statut = 'retenu')));
  end if;

  -- Journal de la fiche (registre seulement)
  -- B1 (V5) : jamais le lien d'alliance ni pere / mere / conjoint / jeton de carte (_journal_epure, aussi appliquée
  -- à la source par journaliser) ; les champs financiers (noms seulement) seulement pour voit_finances().
  if registre and x.profil_id is not null then
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('le', j.le, 'qui', j.acteur_nom, 'action', j.action, 'objet', j.objet,
                              'details', nullif(case when finances then _journal_epure(j.objet, j.details)
                                                     else _journal_epure(j.objet, j.details) - 'finances_modifiees' end, '{}'::jsonb)))
                              order by j.le desc), '[]'::jsonb)
      into v_journal from (select * from journal where objet = 'profils' and objet_id = x.profil_id::text order by le desc limit 50) j;
  end if;

  -- Chronologie : tout ce qui précède, à plat, du plus récent au plus ancien (150 lignes)
  select coalesce(jsonb_agg(e order by e->>'le' desc), '[]'::jsonb) into v_chrono from (
    select e from (
      select jsonb_build_object('le', pr.charte_signee_le, 'type', 'inscription', 'texte', 'Entrée dans la maison (charte signée)') e
       where registre and pr.charte_signee_le is not null
      union all
      select jsonb_build_object('le', d->>'created_at', 'type', 'dossier', 'ref', d->>'id',
               'texte', 'Dossier ' || (d->>'numero') || ' ouvert : ' || coalesce(d->>'service', 'demande') || coalesce(' (' || (d->>'pole') || ')', ''))
        from jsonb_array_elements(v_dem) d
      union all
      select jsonb_build_object('le', d->>'updated_at', 'type', 'dossier_clos', 'ref', d->>'id',
               'texte', 'Dossier ' || (d->>'numero') || case when d->>'statut' = 'resolue' then ' résolu' else ' clos' end)
        from jsonb_array_elements(v_dem) d where d->>'statut' in ('resolue','close')
      union all
      select jsonb_build_object('le', m->>'le', 'type', case when (m->>'interne')::boolean then 'note_demande' else 'echange' end, 'ref', d->>'id',
               'texte', (d->>'numero') || ' · ' || case when (m->>'interne')::boolean then 'note interne de ' || coalesce(m->>'qui', 'l’équipe')
                                                     when m->>'de' = 'famille' then 'message de la famille'
                                                     when m->>'de' = 'systeme' then left(m->>'texte', 80)
                                                     else 'réponse de ' || coalesce(m->>'qui', 'l’équipe') end)
        from jsonb_array_elements(v_dem) d, jsonb_array_elements(coalesce(d->'fil', '[]'::jsonb)) m
      union all
      select jsonb_build_object('le', pc->>'le', 'type', 'piece', 'ref', d->>'id',
               'texte', (d->>'numero') || ' · pièce ' || coalesce(pc->>'libelle', pc->>'nature') || ' : ' || (pc->>'etat'))
        from jsonb_array_elements(v_dem) d, jsonb_array_elements(coalesce(d->'pieces', '[]'::jsonb)) pc
      union all
      select jsonb_build_object('le', a->>'le', 'type', 'activite', 'ref', a->>'evenement_id',
               'texte', a->>'titre' || case when (a->>'annulee')::boolean then ' (inscription annulée)' when (a->>'present')::boolean then ' (présent)' else '' end)
        from jsonb_array_elements(v_act) a where (a->>'le')::timestamptz <= now()
      union all
      select jsonb_build_object('le', p->>'le', 'type', 'paiement', 'ref', p->>'id',
               'texte', 'Reçu ' || (p->>'numero_recu') || ' · ' || (p->>'objet') || ' · ' || (p->>'montant') || ' €')
        from jsonb_array_elements(coalesce(v_fin->'paiements', '[]'::jsonb)) p
      union all
      select jsonb_build_object('le', r->>'le', 'type', 'rapport', 'ref', r->>'id', 'texte', 'Rapport de suivi de ' || coalesce(r->>'auteur', 'un référent'))
        from jsonb_array_elements(v_suivi) r
      union all
      select jsonb_build_object('le', n->>'le', 'type', 'note', 'ref', n->>'id', 'texte', 'Note de ' || coalesce(n->>'auteur', 'l’équipe'))
        from jsonb_array_elements(v_notes) n
    ) t where e->>'le' is not null
    order by e->>'le' desc limit 150) z;

  return jsonb_strip_nulls(jsonb_build_object(
    -- 'supervision' : voit le RÉSUMÉ des demandes de tous les pôles (jamais leur contenu, D1)
    --                 le contenu d'une demande se lit seulement quand son 'niveau' vaut 'complet'
    -- 'peut_encaisser' : droit d'encaisser (est_tresorerie), distinct de 'finances' (lecture, D3)
    'droits', jsonb_build_object('registre', registre, 'finances', finances, 'contact', contact, 'sante', sante,
                                 'commission', commission, 'supervision', est_gouvernement() or est_direction_bureau(),
                                 'peut_noter', registre or exists(select 1 from pole_membres m where m.profil_id = auth.uid() and m.fonction <> 'jeune_releve'),
                                 'peut_encaisser', est_tresorerie()),
    'identite', v_ident,
    'dossiers', v_dem,
    'demandes_pour_proches', v_pour,
    'foyers', v_foyer,
    'activites', v_act,
    'finances', v_fin,
    'avenir', v_avenir,
    'suivi', v_suivi,
    'notes', v_notes,
    'engagements', v_eng,
    'journal', v_journal,
    'chronologie', v_chrono));
end $$;

-- 4.6 LE DOSSIER DU FOYER : membres + tous les dossiers visibles des membres (sans les fils)
create or replace function dossier_foyer(p_foyer uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_membres jsonb; v_dem jsonb; v_fin jsonb;
begin
  if not exists (select 1 from foyer_membres g where g.foyer_id = p_foyer and peut_ouvrir_dossier(g.personne_id)) then
    raise exception 'Foyer introuvable ou non accessible.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('personne_id', y.id, 'prenom', y.prenom, 'nom', coalesce(y.nom_usage, y.nom), 'role', g.role,
           'age', _age(y.date_naissance, y.annee_naissance), 'est_membre', y.profil_id is not null,
           'numero_membre', (select numero_membre from profils where id = y.profil_id), 'ouvrable', peut_ouvrir_dossier(y.id))
           order by g.role, y.date_naissance nulls last), '[]'::jsonb)
    into v_membres
    from foyer_membres g join personnes y on y.id = g.personne_id
   where g.foyer_id = p_foyer and not coalesce(y.efface, false) and not coalesce(y.decede, false);

  select coalesce(jsonb_agg(_demande_json(d, n.niv, false) order by (d.statut in ('resolue','close')), d.created_at desc), '[]'::jsonb)
    into v_dem
    from demandes d cross join lateral (select niveau_demande(d.id) as niv) n
   where d.id in (select dd.id from foyer_membres g cross join lateral _demandes_de_personne(g.personne_id) dd
                   where g.foyer_id = p_foyer)
     and n.niv in ('resume','supervision','complet');   -- B2 : plus de ligne « confidentiel »

  if voit_finances() then
    select coalesce(jsonb_agg(jsonb_build_object('personne_id', y.id, 'formule', pr.formule, 'statut', pr.statut,
             'carte_jusquau', pr.carte_valide_jusquau, 'cotisation_jusquau', pr.cotisation_a_jour_jusquau,
             'paye_12_mois', (select coalesce(sum(case when p.sens = 'remboursement' then -p.montant else p.montant end), 0)
                                from paiements p where p.profil_id = pr.id and p.created_at > now() - interval '12 months'))), '[]'::jsonb)
      into v_fin
      from foyer_membres g join personnes y on y.id = g.personne_id join profils pr on pr.id = y.profil_id
     where g.foyer_id = p_foyer;
  end if;

  return jsonb_strip_nulls(jsonb_build_object('foyer_id', p_foyer, 'membres', v_membres, 'dossiers', v_dem, 'finances', v_fin));
end $$;

-- ---------------------------------------------------------------------
-- 5. Correctif : la fusion de deux fiches perdait le dossier de la fiche absorbée
--    (FK : demandes.pour_personne_id ON DELETE SET NULL ; suivi_referents, rapports_suivi,
--     recommandations ON DELETE CASCADE ; inscription_personnes SET NULL ; presences sans FK)
-- ---------------------------------------------------------------------
create or replace function _reporter_dossier(garder uuid, absorber uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- dk.systeme = '1' est posé par _fusionner : router_demande et demandes_t_dossier laissent passer
  update demandes set pour_personne_id = garder where pour_personne_id = absorber;
  update demandes set beneficiaire_id  = garder where beneficiaire_id  = absorber;
  insert into suivi_referents (personne_id, profil_id, ajoute_par, ajoute_le)
    select garder, s.profil_id, s.ajoute_par, s.ajoute_le from suivi_referents s where s.personne_id = absorber
  on conflict do nothing;
  update rapports_suivi        set personne_id = garder where personne_id = absorber;
  update recommandations       set personne_id = garder where personne_id = absorber;
  update inscription_personnes set personne_id = garder where personne_id = absorber;
  update presences             set personne_id = garder where personne_id = absorber;
  update demandes_rattachement set personne_locale_id = garder where personne_locale_id = absorber;
  update notes_personne        set personne_id = garder where personne_id = absorber;
end $$;

-- router_demande : identique à la définition en base, plus le passage « système » (fusion, reorienter_demande)
create or replace function router_demande() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.auteur_id := coalesce(auth.uid(), new.auteur_id);
    select pole_id, confidentiel into new.pole_id, new.sante from services where id = new.service_id;
    new.sante := coalesce(new.sante, false);
    new.statut := 'nouvelle'; new.referent_id := null;
  else
    new.auteur_id := old.auteur_id; new.sante := old.sante; new.objet := old.objet; new.description := old.description;
    -- V5 : plus d'exception pour le gouvernement : changer de pôle passe par reorienter_demande (passage système)
    if auth.uid() is not null
       and coalesce(current_setting('dk.systeme', true), '') <> '1' then
      new.pole_id := old.pole_id; new.service_id := old.service_id;
      new.pour_personne_id := old.pour_personne_id;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- I7 (V5) : trace des fiches absorbées. La photo d'une fiche est rangée sous son id (« <personne>/… » dans le bucket
-- photos) : après la fusion, photo_visible() lit cette table pour que la photo reprise reste visible de la famille
-- de la fiche gardée (et d'elle seule pour un mineur). Interne : RLS sans politique.
create table if not exists personnes_fusionnees (
  absorbee uuid primary key,
  gardee   uuid not null,
  le       timestamptz not null default now()
);
alter table personnes_fusionnees enable row level security;

-- _fusionner : identique à la définition en base (lue le 27/12), plus l'appel à _reporter_dossier avant la suppression
-- I7 (V5) : rien ne se perd et la protection la plus forte l'emporte :
--   photo_path (coalesce), mineur_declare (l'un OU l'autre), visibilite ('foyer' si l'une des deux l'est),
--   decede (l'un OU l'autre), date_deces / annee_deces (coalesce) ;
--   si l'une des deux fiches est mineure, la fiche gardée le reste : date et année de naissance les plus récentes,
--   mineur_declare = true.
-- M3 (V5) : search_path = public, pg_temp (comme en base).
create or replace function _fusionner(garder uuid, absorber uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text; l liens; a personnes; gv personnes; mineur boolean;
begin
  if garder = absorber then return; end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  select * into a from personnes where id = absorber;
  mineur := personne_mineure(garder) or personne_mineure(absorber);
  for l in select * from liens where de_id = absorber or vers_id = absorber loop
    begin
      if l.de_id = absorber and l.vers_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (garder, l.vers_id, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      elsif l.vers_id = absorber and l.de_id <> garder then
        insert into liens (de_id, vers_id, type, qualite, cree_par) values (l.de_id, garder, l.type, l.qualite, l.cree_par)
        on conflict do nothing;
      end if;
    exception when others then null;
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
  perform _reporter_dossier(garder, absorber);          -- AJOUT : le dossier suit la fiche gardée
  update personnes_fusionnees set gardee = garder where gardee = absorber;          -- I7 : fusions en chaîne
  insert into personnes_fusionnees (absorbee, gardee) values (absorber, garder)
  on conflict (absorbee) do update set gardee = excluded.gardee, le = now();
  delete from personnes where id = absorber;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
end $$;

-- ---------------------------------------------------------------------
-- 6. mes_acces() : identique, plus direction / finances / encaisser / equipe (le front choisit la navigation avec)
--    'tresorerie' (inchangé) = est_tresorerie() = droit d'ENCAISSER (forum, Finances > caisse).
--    'encaisser'  = même valeur, nom explicite.
--    'finances'   = voit_finances() = LIRE les finances des personnes (D3 : trésorier, adjoint, présidence).
-- ---------------------------------------------------------------------
create or replace function mes_acces() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$   -- M3 (V5) : pg_temp comme en base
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
    'poles', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'nom', o.nom, 'fonction', m.fonction,
                         'dirige', m.fonction in ('responsable','adjoint')) order by o.ordre)
                        from pole_membres m join poles o on o.id = m.pole_id where m.profil_id = p.id), '[]'::jsonb))
  from profils p where p.id = auth.uid()
$$;

-- ---------------------------------------------------------------------
-- 7. Index
-- ---------------------------------------------------------------------
create index if not exists demandes_beneficiaire_idx   on demandes (beneficiaire_id, created_at desc);
create index if not exists demandes_auteur_idx         on demandes (auteur_id, created_at desc);
create index if not exists demandes_pour_personne_idx  on demandes (pour_personne_id) where pour_personne_id is not null;
create index if not exists demandes_pole_statut_idx    on demandes (pole_id, statut);
create index if not exists demande_messages_dem_idx    on demande_messages (demande_id, created_at);
create index if not exists demande_pieces_dem_idx      on demande_pieces (demande_id);
create index if not exists paiements_profil_idx        on paiements (profil_id, created_at desc);
create index if not exists paiements_en_ligne_prof_idx on paiements_en_ligne (profil_id, created_at desc);
create index if not exists inscriptions_profil_idx     on inscriptions (profil_id);
create index if not exists inscr_personnes_pers_idx    on inscription_personnes (personne_id);
create index if not exists presences_personne_idx      on presences (personne_id);
create index if not exists rapports_suivi_pers_idx     on rapports_suivi (personne_id, created_at desc);
create index if not exists foyer_membres_personne_idx  on foyer_membres (personne_id);
create index if not exists notes_personne_pers_idx     on notes_personne (personne_id, created_at desc);
create index if not exists journal_objet_idx           on journal (objet, objet_id, le desc);
-- Recherche par nom (sans accents) et par téléphone
create index if not exists personnes_nom_trgm on personnes
  using gin ((_norm_nom(prenom) || '|' || _norm_nom(nom) || '|' || _norm_nom(nom_usage)) extensions.gin_trgm_ops);
create index if not exists profils_nom_trgm on profils
  using gin ((_norm_nom(prenom) || '|' || _norm_nom(nom) || '|' || _norm_nom(nom_usage)) extensions.gin_trgm_ops);
create index if not exists profils_tel9_idx   on profils   (right(regexp_replace(coalesce(telephone, ''), '\D', '', 'g'), 9));
create index if not exists personnes_tel9_idx on personnes (right(regexp_replace(coalesce(telephone, ''), '\D', '', 'g'), 9));

-- ---------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------
revoke all on function _prochain_numero_dossier(timestamptz) from public, anon, authenticated;
revoke all on function _demandes_dossier() from public, anon, authenticated;
revoke all on function _reporter_dossier(uuid, uuid) from public, anon, authenticated;
revoke all on function _fusionner(uuid, uuid) from public, anon, authenticated;
revoke all on function _demande_json(demandes, text, boolean) from public, anon, authenticated;
revoke all on function _demandes_de_personne(uuid) from public, anon, authenticated;
revoke all on function _profil_de_personne(uuid) from public, anon, authenticated;
revoke all on function _voit_contact(uuid) from public, anon, authenticated;
revoke all on function _voit_sante(uuid) from public, anon, authenticated;
revoke all on function _suit_personne(uuid) from public, anon, authenticated;          -- V5 (I3)
revoke all on function _journal_epure(text, jsonb) from public, anon, authenticated;   -- V5 (B1)

revoke all on function est_direction_bureau() from public, anon;
revoke all on function dirige_un_pole() from public, anon;
revoke all on function voit_finances() from public, anon;
revoke all on function est_equipe_bo() from public, anon;
revoke all on function niveau_demande(uuid) from public, anon;
revoke all on function peut_ouvrir_dossier(uuid) from public, anon;
revoke all on function voit_note_personne(notes_personne) from public, anon;
revoke all on function chercher_personne(text, int) from public, anon;
revoke all on function liste_demandes_bo(text, text) from public, anon;
revoke all on function dossier_personne(uuid, uuid) from public, anon;
revoke all on function dossier_foyer(uuid) from public, anon;
revoke all on function ajouter_note_personne(uuid, text, text, uuid, boolean) from public, anon;

grant execute on function est_direction_bureau(), dirige_un_pole(), voit_finances(), est_equipe_bo(), niveau_demande(uuid),
  peut_ouvrir_dossier(uuid), voit_note_personne(notes_personne), chercher_personne(text, int),
  liste_demandes_bo(text, text), dossier_personne(uuid, uuid),
  dossier_foyer(uuid), ajouter_note_personne(uuid, text, text, uuid, boolean) to authenticated;
grant select on notes_personne to authenticated;

commit;



-- =====================================================================
-- 8. D1 : LE GOUVERNEMENT NE LIT JAMAIS LES ÉCHANGES PRIVÉS FAMILLE–PÔLE (en base)
--    Transaction à part. À appliquer en même temps que le nouveau front (Demandes par liste_demandes_bo
--    et dossier_personne) : l'écran Demandes actuel du gouvernement n'affichera plus les échanges, c'est voulu.
--    - lit_echanges_demande(d) : qui lit le fil, les relais et les candidatures (pôle hors jeune relève,
--      référent ; santé : référent ou direction du pôle). Le gouvernement en est exclu.
--    - traite_demande(d) : qui AGIT (statut, référent, demander une pièce, contact) : pôle hors jeune relève,
--      référent. V5 (I1) : le gouvernement en tant que tel n'agit plus ; il réoriente.
--    - r_demandes : le gouvernement ne lit plus les lignes (description, réponses) ; il passe par
--      liste_demandes_bo / suivi_demandes / dossier_personne (résumés).
--    - Notification d'un message de la famille au bureau (pôle sans équipe) : sans le texte.
--    - attribuer_referent (V5, I1) : réservé à la direction du pôle ; référent = membre du pôle ; même règle en
--      mise à jour directe (_demandes_referent_controle). Plus de « reprise » par le gouvernement.
--    - reorienter_demande : remplace la mise à jour directe du pôle par le gouvernement (qui n'a plus la ligne).
-- =====================================================================
begin;

create or replace function lit_echanges_demande(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid() and (
      (coalesce(x.sante, false) and (x.referent_id = auth.uid() or dirige_le_pole(x.pole_id)))
   or (not coalesce(x.sante, false) and (x.referent_id = auth.uid()
          or exists(select 1 from pole_membres m where m.profil_id = auth.uid()
                     and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve')))));
$$;

-- I1 (V5) : le gouvernement en tant que tel n'agit plus sur une demande (statut, référent, pièces, contact,
-- aidants) : il réoriente seulement (reorienter_demande). Un membre du gouvernement qui est aussi membre du pôle
-- ou référent agit à ce titre. Le référent est désormais toujours un membre du pôle (_demandes_referent_controle).
create or replace function traite_demande(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid() and (
      (x.sante and (x.referent_id = auth.uid() or dirige_le_pole(x.pole_id)))
   or (not x.sante and (x.referent_id = auth.uid()
          or exists(select 1 from pole_membres m where m.profil_id = auth.uid()
                     and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve')))));
$$;

create or replace function _voit_candidatures(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from demandes x where x.id = d and x.auteur_id = auth.uid()) or lit_echanges_demande(d);
$$;

drop policy if exists r_demande_messages on demande_messages;
create policy r_demande_messages on demande_messages for select using (
  lit_echanges_demande(demande_id)
  or ((not interne) and exists (select 1 from demandes d where d.id = demande_messages.demande_id
        and (d.auteur_id = auth.uid()
             or (not coalesce(d.sante, false) and d.pour_personne_id is not null and est_referent_de(d.pour_personne_id))))));

drop policy if exists i_demande_messages on demande_messages;
create policy i_demande_messages on demande_messages for insert with check (
  lit_echanges_demande(demande_id)
  or ((not interne) and exists (select 1 from demandes d where d.id = demande_messages.demande_id
        and (d.auteur_id = auth.uid()
             or (not coalesce(d.sante, false) and d.pour_personne_id is not null and est_referent_de(d.pour_personne_id))))));

drop policy if exists r_relais on relais_demandes;
create policy r_relais on relais_demandes for select using (profil_id = auth.uid() or lit_echanges_demande(demande_id));

drop policy if exists r_demandes on demandes;
create policy r_demandes on demandes for select using (
     auteur_id = auth.uid()
  or (sante and (referent_id = auth.uid() or dirige_le_pole(pole_id)))
  or (not coalesce(sante, false) and (est_du_pole(pole_id) or referent_id = auth.uid()))
  or (not coalesce(sante, false) and pour_personne_id is not null and est_referent_de(pour_personne_id)));

CREATE OR REPLACE FUNCTION public._notif_demande_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d demandes; cote text; dest uuid[]; extrait text;
begin
  begin
    if coalesce(current_setting('dk.sans_notif', true), '') = '1' then return null; end if;
    select * into d from demandes where id = new.demande_id;
    if d.id is null then return null; end if;
    cote := case when auth.uid() is null or (auth.uid() = d.referent_id and auth.uid() <> d.auteur_id)
                      or traite_demande(d.id) then 'equipe'
                 when auth.uid() = any(_famille_demande(d.id)) then 'famille' else 'autre' end;
    extrait := case when d.sante then null else left(new.contenu, 140) end;
    -- D1 : sans référent et sans équipe dans le pôle, le message part au bureau (destinataires_pole) :
    -- le bureau est prévenu, mais ne reçoit pas le texte de la famille.
    if d.referent_id is null and not exists (select 1 from pole_membres m where m.pole_id = d.pole_id
                                               and m.fonction in ('responsable','adjoint','charge_mission')) then
      extrait := null;
    end if;
    if coalesce(new.interne, false) then
      if cote = 'equipe' then
        select coalesce(array_agg(m.profil_id), '{}') into dest from pole_membres m
         where m.pole_id = d.pole_id and m.fonction in ('responsable','adjoint');
        if d.referent_id is not null then dest := array_append(dest, d.referent_id); end if;
        perform _notifier_equipe(dest, d, 'demande.note',
          case when d.sante then 'Une demande confidentielle a du nouveau' else 'Note interne : ' || left(d.objet, 60) end,
          extrait, 'demande-msg:' || new.id, 1::smallint, coalesce(d.sante, false));
      end if;
    elsif cote = 'famille' then
      dest := case when d.referent_id is not null then array[d.referent_id] else destinataires_pole(d.pole_id, coalesce(d.sante, false)) end;
      perform _notifier_equipe(dest, d, 'demande.message',
        case when d.sante then 'Une demande confidentielle a du nouveau' else 'Nouveau message de la famille' end,
        extrait, 'demande-msg:' || new.id, (case when d.urgente then 2 else 1 end)::smallint, coalesce(d.sante, false));
    elsif cote = 'equipe' then
      perform notifier(_famille_demande(d.id), 'demande.message',
        case when d.sante then 'Du nouveau sur votre demande' else 'Réponse à votre demande' end,
        extrait, _url_famille_demande(d.id), 'demande-msg:' || new.id, 1::smallint, coalesce(d.sante, false));
    end if;
  exception when others then raise log '_notif_demande_message : %', sqlerrm;
  end;
  return null;
end $function$;


-- I1 (V5) : nommer le référent appartient à la DIRECTION DU PÔLE de la demande (responsable, adjoint).
--  - Le référent nommé est un membre du pôle (hors jeune relève) ; null retire le référent.
--  - Le gouvernement, la présidence et le secrétariat ne nomment pas : ils réorientent (reorienter_demande).
--  - Un membre du gouvernement qui est aussi direction du pôle agit à ce titre : c'est inscrit au journal
--    ('attribution_referent', avec 'au_titre' = 'direction du pôle').
--  - Pôle sans direction : personne ne nomme ; « À traiter » du gouvernement affiche « Pôle … sans responsable ».
create or replace function attribuer_referent(p_demande uuid, p_referent uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d demandes;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not dirige_le_pole(d.pole_id) then
    raise exception 'Réservé à la direction du pôle de la demande (responsable ou adjoint). Le bureau peut la réorienter vers un autre pôle.';
  end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if p_referent is not null and not exists (select 1 from pole_membres m where m.profil_id = p_referent
                                             and m.pole_id = d.pole_id and m.fonction <> 'jeune_releve') then
    raise exception 'Le référent doit être membre du pôle (responsable, adjoint ou chargé de mission).';
  end if;
  update demandes set referent_id = p_referent,
         statut = case when statut = 'nouvelle' and p_referent is not null then 'prise_en_charge' else statut end
   where id = p_demande;
  if est_gouvernement() or est_direction_bureau() then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'attribution_referent', 'demandes', p_demande::text,
            jsonb_build_object('numero', d.numero, 'pole_id', d.pole_id, 'au_titre', 'direction du pôle',
                               'soi_meme', p_referent = auth.uid()));
  end if;
end $$;

-- I1 (V5) : la même règle pour une mise à jour directe de demandes.referent_id (écran du pôle) :
--  - le référent est toujours un membre du pôle (hors jeune relève) ;
--  - la direction du pôle nomme qui elle veut dans le pôle ; un membre du pôle peut seulement se nommer lui-même
--    (« Je m'en occupe ») ou se retirer ;
--  - passages système (fusion, réorientation, service) : inchangés.
create or replace function _demandes_referent_controle() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.referent_id is not distinct from old.referent_id then return new; end if;
  if auth.uid() is null or coalesce(current_setting('dk.systeme', true), '') = '1' then return new; end if;
  if new.referent_id is not null and not exists (select 1 from pole_membres m where m.profil_id = new.referent_id
                                                  and m.pole_id = new.pole_id and m.fonction <> 'jeune_releve') then
    raise exception 'Le référent doit être membre du pôle (responsable, adjoint ou chargé de mission).';
  end if;
  if not (dirige_le_pole(new.pole_id)
          or (new.referent_id = auth.uid())
          or (new.referent_id is null and old.referent_id = auth.uid())) then
    raise exception 'Seule la direction du pôle nomme un autre référent.';
  end if;
  return new;
end $$;
revoke all on function _demandes_referent_controle() from public, anon, authenticated;
drop trigger if exists demandes_t_referent on demandes;   -- après demandes_router et demandes_t_dossier (ordre alphabétique)
create trigger demandes_t_referent before update on demandes for each row execute function _demandes_referent_controle();

-- Réorienter une demande mal classée (gouvernement, direction du bureau, secrétariat, direction du pôle actuel).
-- Jamais vers ou depuis un service confidentiel (santé). Le référent est retiré, le nouveau pôle est prévenu.
create or replace function reorienter_demande(p_demande uuid, p_service text) returns void
language plpgsql security definer set search_path = public as $$
declare d demandes; s services; prev text := current_setting('dk.systeme', true);
begin
  select * into d from demandes where id = p_demande;
  if d.id is null then raise exception 'Demande introuvable.'; end if;
  if not (est_gouvernement() or est_direction_bureau() or est_secretariat() or dirige_le_pole(d.pole_id)) then
    raise exception 'Réservé au bureau, au secrétariat et à la direction du pôle.'; end if;
  select * into s from services where id = p_service;
  if s.id is null then raise exception 'Service inconnu.'; end if;
  if coalesce(d.sante, false) or coalesce(s.confidentiel, false) then
    raise exception 'Une demande confidentielle ne se réoriente pas : voyez avec la direction du pôle Solidarité.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if d.service_id = p_service then return; end if;
  perform set_config('dk.systeme', '1', true);
  update demandes set service_id = s.id, pole_id = s.pole_id, referent_id = null,
         statut = case when statut = 'prise_en_charge' then 'nouvelle' else statut end
   where id = d.id;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'reorientation', 'demandes', d.id::text,
          jsonb_build_object('numero', d.numero, 'de', d.pole_id, 'vers', s.pole_id));
  select * into d from demandes where id = p_demande;
  perform _notifier_equipe(destinataires_pole(d.pole_id, false), d, 'demande.nouvelle',
    'Demande confiée à votre pôle' || coalesce(' : ' || s.nom, ''), left(d.objet, 140),
    'demande:' || d.id || ':reorientee:' || d.pole_id, 1::smallint, false);
end $$;

revoke all on function lit_echanges_demande(uuid) from public, anon;
revoke all on function reorienter_demande(uuid, text) from public, anon;
revoke all on function traite_demande(uuid) from public, anon;            -- M10 (V5) : plus exécutable par anon
revoke all on function attribuer_referent(uuid, uuid) from public, anon;
grant execute on function traite_demande(uuid), attribuer_referent(uuid, uuid) to authenticated;
grant execute on function lit_echanges_demande(uuid), reorienter_demande(uuid, text) to authenticated;

commit;

-- =====================================================================
-- 9. D3 : FINANCES DES PERSONNES = TRÉSORIER, ADJOINT, PRÉSIDENT, VICE-PRÉSIDENT
--    Transaction à part. Encaisser ne change pas (encaisser, encaisser_inscription, encaisser_cagnotte,
--    rembourser, dépôts, clôtures, dépenses : toujours est_tresorerie). Ce qui change, c'est la LECTURE :
--    - paiements : soi ; voit_finances() ; ce que j'ai encaissé moi-même (reçu, caisse du jour) ;
--      les billets d'activité (inscription_id) pour ceux qui encaissent, afin de rembourser au forum.
--      -> l'onglet Paiements de l'écran Membres (lecture directe de la table) est vide pour les autres admins.
--    - paiements_en_ligne, echeances_en_ligne : soi / payeur ; voit_finances().
--    - fiche_scan : 'voir_argent' (droit d'encaisser) inchangé ; l'historique 'paiements' seulement si voit_finances().
--    - export_comptable (une ligne par paiement avec le nom du payeur) : voit_finances() ; rapport_ag (agrégats)
--      inchangé pour le bureau grâce à _export_comptable_brut (interne).
--    Restent à est_tresorerie (agrégats sans nom) : finances_tableau, etat_fonds, cartes_a_renouveler (carte, pas paiement).
-- =====================================================================
begin;

-- I4 (V5) : paiements nominatifs lisibles par la personne elle-même, voit_finances(), et ce que j'ai encaissé
-- moi-même (reçu, caisse du jour). Plus de lecture des billets d'activité par tout est_tresorerie (gouvernement
-- compris) ni par la direction du pôle organisateur (r_paiements_pole supprimée) : le remboursement passe par
-- paiements_inscription() ci-dessous, qui ne renvoie que le billet utile et le déjà-remboursé.
drop policy if exists r_paiements on paiements;
create policy r_paiements on paiements for select using (
     profil_id = auth.uid()
  or voit_finances()
  or encaisse_par = auth.uid());
drop policy if exists r_paiements_pole on paiements;

-- Billet d'une inscription, pour le rembourser (écran Activités, forum) : qui peut rembourser (rembourser() :
-- est_tresorerie, ou direction du pôle qui organise l'activité). Pas d'historique : le dernier encaissement
-- du billet et la somme déjà remboursée.
drop function if exists paiements_inscription(uuid);
create function paiements_inscription(p_inscription uuid)
returns table(id uuid, numero_recu text, montant numeric, moyen moyen_paiement, created_at timestamptz,
              pole_id text, objet objet_paiement, payeur_nom text, inscription_id uuid, deja_rembourse numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare i inscriptions;
begin
  select * into i from inscriptions where inscriptions.id = p_inscription;
  if i.id is null then raise exception 'Inscription introuvable.'; end if;
  if not (est_tresorerie() or (peut_gerer_evenement(i.evenement_id)
          and exists (select 1 from evenements e where e.id = i.evenement_id and dirige_le_pole(e.pole_id)))) then
    raise exception 'Réservé à la trésorerie et à la direction du pôle qui organise.';
  end if;
  return query
    select p.id, p.numero_recu, p.montant, p.moyen, p.created_at, p.pole_id, p.objet, p.payeur_nom, p.inscription_id,
           coalesce((select sum(r.montant) from paiements r where r.origine_id = p.id and r.sens = 'remboursement'), 0)
      from paiements p
     where p.inscription_id = p_inscription and p.sens = 'encaissement'
     order by p.created_at desc limit 1;
end $$;
revoke all on function paiements_inscription(uuid) from public, anon;
grant execute on function paiements_inscription(uuid) to authenticated;

drop policy if exists r_paiements_en_ligne on paiements_en_ligne;
create policy r_paiements_en_ligne on paiements_en_ligne for select using (
  profil_id = auth.uid() or payeur_id = auth.uid() or voit_finances());

drop policy if exists r_echeances_en_ligne on echeances_en_ligne;
create policy r_echeances_en_ligne on echeances_en_ligne for select using (
  voit_finances() or exists (select 1 from paiements_en_ligne l
                              where l.id = echeances_en_ligne.paiement_en_ligne_id and l.profil_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.fiche_scan(p_valeur text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p profils; j uuid; voir_argent boolean; res jsonb;
begin
  if not (peut_pointer() or est_tresorerie()) then raise exception   -- + trésorier nommé sans pôle (il encaisse au forum)
    'Réservé à l''équipe d''accueil'; end if;
  j := _jeton_de(coalesce(p_valeur, ''));
  if j is null then return jsonb_build_object('trouve', false, 'message', 'Ce QR n''est pas une carte de membre. Pour un billet, choisissez d''abord l''activité.'); end if;
  select * into p from profils where carte_jeton = j;
  if p.id is null then return jsonb_build_object('trouve', false, 'message', 'Carte inconnue.'); end if;
  voir_argent := est_gouvernement() or est_tresorerie();
  res := jsonb_build_object(
    'trouve', true,
    'id', p.id,
    'nom', nom_affiche(p.id),
    'numero', p.numero_membre,
    'ville', p.ville,
    'mineur', est_mineur(p.id),
    'statut', p.statut,
    'carte_valide', carte_valide(p.id),
    'carte_jusquau', p.carte_valide_jusquau,
    'formule', case when paie_prix_cotisant(p.id) then p.formule::text else 'carte_seule' end,
    'cotisation_jusquau', p.cotisation_a_jour_jusquau,
    'cotisation_a_jour', coalesce(p.cotisation_a_jour_jusquau >= current_date, false),
    'charte', p.charte_signee_le is not null,
    'voir_argent', voir_argent,                  -- droit d'encaisser (inchangé)
    'voir_historique', voit_finances(),          -- D3 : historique des paiements
    'activites', coalesce((
      select jsonb_agg(x order by x->>'date' desc) from (
        select jsonb_build_object('titre', e.titre, 'date', e.debut, 'present', i.pointe_le is not null,
                                  'paye', i.paye_le is not null, 'prix', i.prix_applique, 'annulee', i.annulee_le is not null) x
          from inscriptions i join evenements e on e.id = i.evenement_id
         where i.profil_id = p.id order by e.debut desc limit 12) t), '[]'::jsonb),
    'paiements', case when voit_finances() then coalesce((
      select jsonb_agg(x order by x->>'le' desc) from (
        select jsonb_build_object('le', pa.created_at, 'objet', pa.objet, 'montant', pa.montant, 'moyen', pa.moyen,
                                  'recu', pa.numero_recu, 'sens', pa.sens) x
          from paiements pa where pa.profil_id = p.id order by pa.created_at desc limit 12) t), '[]'::jsonb) else null end
  );
  return res;
end $function$;


do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = '_export_comptable_brut') then
    alter function export_comptable(date, date) rename to _export_comptable_brut;
  end if;
end $$;
revoke all on function _export_comptable_brut(date, date) from public, anon, authenticated;

create or replace function export_comptable(p_debut date, p_fin date)
returns table(journal text, date_ecriture date, piece text, compte text, libelle_compte text, libelle text,
              debit numeric, credit numeric, analytique text, tiers text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  return query select * from _export_comptable_brut(p_debut, p_fin);
end $$;
revoke all on function export_comptable(date, date) from public, anon;
grant execute on function export_comptable(date, date) to authenticated;

CREATE OR REPLACE FUNCTION public.rapport_ag(p_debut date, p_fin date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not (est_tresorerie() or est_gouvernement()) then raise exception 'Réservé au bureau'; end if;
  return finances_tableau(p_debut, p_fin) || jsonb_build_object(
    'equilibre', (select jsonb_build_object('debit', coalesce(sum(debit), 0), 'credit', coalesce(sum(credit), 0)) from _export_comptable_brut(p_debut, p_fin)),
    'produits_par_compte', coalesce((select jsonb_object_agg(compte || ' ' || libelle_compte, s) from (
        select compte, libelle_compte, sum(credit) - sum(debit) s from _export_comptable_brut(p_debut, p_fin) where compte like '7%' group by 1, 2) z), '{}'),
    'charges_par_compte', coalesce((select jsonb_object_agg(compte || ' ' || libelle_compte, s) from (
        select compte, libelle_compte, sum(debit) - sum(credit) s from _export_comptable_brut(p_debut, p_fin) where compte like '6%' group by 1, 2) z), '{}'),
    'membres', jsonb_build_object(
        'inscrits', (select count(*) from profils where charte_signee_le is not null),
        'nouveaux_sur_periode', (select count(*) from profils where (charte_signee_le at time zone 'Europe/Paris')::date between p_debut and p_fin),
        'cartes_actives', (select count(*) from profils where carte_valide(id)),
        'cotisants', (select count(*) from profils where formule = 'cotisant' and carte_valide(id)),
        'seniors', (select count(*) from profils where formule = 'senior' and carte_valide(id))),
    'activites', jsonb_build_object(
        'nombre', (select count(*) from evenements where statut = 'publie' and (debut at time zone 'Europe/Paris')::date between p_debut and p_fin),
        'participants', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
                          where i.annulee_le is null and e.statut = 'publie' and (e.debut at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
        'presents', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
                          where i.pointe_le is not null and e.statut = 'publie' and (e.debut at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
        'par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id,'bureau'), n) from (select pole_id, count(*) n from evenements
                          where statut = 'publie' and (debut at time zone 'Europe/Paris')::date between p_debut and p_fin group by 1) z), '{}')),
    'demandes', coalesce((select jsonb_object_agg(coalesce(pole_id,'sans_pole'), jsonb_build_object('total', t, 'resolues', r)) from (
        select pole_id, count(*) t, count(*) filter (where statut in ('resolue','close')) r from demandes
         where (created_at at time zone 'Europe/Paris')::date between p_debut and p_fin group by 1) z), '{}'));
end $function$;

-- M8 (V5) : le trésorier nommé sans pôle (est_tresorerie) scanne aussi les BILLETS au forum (pointer ->
-- peut_accueillir), comme les cartes (fiche_scan). Identique à la base, plus « or est_tresorerie() ».
CREATE OR REPLACE FUNCTION public.peut_accueillir(e uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select not est_mineur(auth.uid())
     and exists (select 1 from evenements x where x.id = e)
     and (est_gouvernement()
          or peut_gerer_evenement(e)
          or exists (select 1 from evenements x where x.id = e and x.organisateur_id = auth.uid())
          or ((peut_pointer() or est_tresorerie()) and exists (select 1 from evenements x where x.id = e and (
                (now() at time zone 'Europe/Paris')::date between (x.debut at time zone 'Europe/Paris')::date - 1
                                                            and (coalesce(x.fin, x.debut) at time zone 'Europe/Paris')::date + 1
             or exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(x.seances) = 'array' then x.seances else '[]'::jsonb end) s
                         where (now() at time zone 'Europe/Paris')::date
                               between (s::timestamptz at time zone 'Europe/Paris')::date - 1 and (s::timestamptz at time zone 'Europe/Paris')::date + 1)))));
$function$;

commit;

-- =====================================================================
-- 10. D4 : vue_pole (écran Pôles) : handicap pour la direction du pôle Solidarité seulement
--     Identique à la base (lue le 27/12), une seule ligne change (sante := …).
-- =====================================================================
begin;

CREATE OR REPLACE FUNCTION public.vue_pole(p_pole text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare noms boolean; sante boolean; res jsonb; lst jsonb := '[]'::jsonb; chiffres jsonb := '{}'::jsonb; dem jsonb;
begin
  if not exists(select 1 from poles where id = p_pole) then raise exception 'Pôle inconnu.'; end if;
  if not (est_du_pole(p_pole) or est_gouvernement()) then raise exception 'Réservé aux membres du pôle.'; end if;
  noms := dirige_le_pole(p_pole) or est_gouvernement();
  sante := dirige_le_pole('solidarite');   -- D4 : handicap pour la direction du pôle Solidarité seulement (avant : + gouvernement)

  select jsonb_build_object(
      'nouvelles', count(*) filter (where statut = 'nouvelle'),
      'en_cours', count(*) filter (where statut in ('prise_en_charge','en_cours')),
      'urgentes', count(*) filter (where urgente and statut not in ('resolue','close')),
      'total', count(*))
    into dem from demandes where pole_id = p_pole
     and (not coalesce(demandes.sante, false) or dirige_le_pole(demandes.pole_id) or demandes.referent_id = auth.uid());   -- B2 (V5) : santé comptée pour la Solidarité habilitée seulement

  drop table if exists _fiches;
  create temp table _fiches on commit drop as
    select x.id, x.prenom, coalesce(x.nom_usage, x.nom) as nom, x.nom as nom_naissance,
           _age(x.date_naissance, x.annee_naissance) as age, x.activite, x.metier, x.logement,
           x.classe, x.etablissement,
           case when sante then x.besoins_codes else array_remove(x.besoins_codes, 'handicap') end as besoins_codes,
           coalesce(x.ville, r.ville) as ville, x.pays_residence,
           v.nom as village, r.id as referent_id,
           trim(coalesce(r.prenom,'') || ' ' || coalesce(r.nom,'')) as referent, r.telephone as referent_tel,
           (x.profil_id is not null) as est_membre
      from personnes x
      join profils r on r.id = coalesce(x.profil_id, x.cree_par)
      left join villages v on v.id = x.village_id
     where _personne_partageable(x);

  if p_pole = 'education' then
    select jsonb_build_object(
        'jeunes', count(*) filter (where age < 26),
        'scolarises', count(*) filter (where activite in ('scolarise','etudiant') or classe is not null),
        'soutien_scolaire', count(*) filter (where 'soutien_scolaire' = any(besoins_codes)),
        'orientation', count(*) filter (where 'orientation' = any(besoins_codes)),
        'stage_alternance', count(*) filter (where 'stage_alternance' = any(besoins_codes)),
        'activites', count(*) filter (where 'activites' = any(besoins_codes)),
        'garde', count(*) filter (where 'garde' = any(besoins_codes)))
      into chiffres from _fiches;
    if noms then select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom, 'age', age, 'classe', classe,
                    'etablissement', etablissement, 'besoins', besoins_codes, 'ville', ville,
                    'referent', referent, 'referent_tel', referent_tel) order by cardinality(besoins_codes) desc, age), '[]')
                 into lst from _fiches
                where age < 26 and (cardinality(besoins_codes) > 0 or classe is not null or activite in ('scolarise','etudiant'));
    end if;

  elsif p_pole = 'solidarite' then
    select jsonb_build_object(
        'aines_65', count(*) filter (where age >= 65),
        'retraites', count(*) filter (where activite = 'retraite'),
        'au_pays', count(*) filter (where age >= 65 and pays_residence is not null and pays_residence <> 'France'),
        'handicap', case when sante then count(*) filter (where 'handicap' = any(besoins_codes)) end)
      into chiffres from _fiches;
    chiffres := jsonb_strip_nulls(chiffres);   -- V5 : 'handicap' ABSENT (et non null) hors direction Solidarité, comme le dit le contrat §4.3
    if noms then select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom, 'age', age, 'activite', activite,
                    'ville', ville, 'pays', pays_residence, 'besoins', besoins_codes, 'referent', referent, 'referent_tel', referent_tel) order by age desc), '[]')
                 into lst from _fiches where age >= 65 or activite = 'retraite' or 'handicap' = any(besoins_codes);
    end if;

  elsif p_pole = 'juridique' then
    select jsonb_build_object(
        'retraites', count(*) filter (where activite = 'retraite'),
        'proprietaires', count(*) filter (where logement = 'proprietaire'),
        'locataires', count(*) filter (where logement = 'locataire'),
        'heberges', count(*) filter (where logement = 'heberge'))
      into chiffres from _fiches;
    if noms then select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom, 'age', age, 'activite', activite,
                    'metier', metier, 'logement', logement, 'ville', ville, 'referent', referent, 'referent_tel', referent_tel)
                    order by age desc nulls last), '[]')
                 into lst from _fiches where activite = 'retraite' or logement is not null;
    end if;

  elsif p_pole = 'entrepreneuriat' then
    select jsonb_build_object(
        'recherche_emploi', count(*) filter (where activite = 'recherche_emploi'),
        'stage_alternance', count(*) filter (where 'stage_alternance' = any(besoins_codes)),
        'en_activite', count(*) filter (where activite = 'en_activite'))
      into chiffres from _fiches;
    chiffres := chiffres || jsonb_build_object('competences',
      (select coalesce(jsonb_object_agg(c, n), '{}') from (
         select c, count(*) n from profils p, unnest(p.competences_codes) c
          where p.consentement_poles_le is not null group by c) z));
    if noms then select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prenom', prenom, 'nom', nom, 'age', age, 'activite', activite,
                    'metier', metier, 'besoins', besoins_codes, 'ville', ville, 'referent', referent, 'referent_tel', referent_tel)), '[]')
                 into lst from _fiches where activite = 'recherche_emploi' or 'stage_alternance' = any(besoins_codes);
    end if;

  elsif p_pole in ('culture','village') then
    chiffres := jsonb_build_object(
      'villages', (select coalesce(jsonb_object_agg(village, n), '{}') from (
          select village, count(*) n from _fiches where village is not null group by village order by 2 desc limit 40) z),
      'villages_a_valider', (select count(*) from villages where not valide),
      'langues', (select coalesce(jsonb_object_agg(c, n), '{}') from (
          select c, count(*) n from profils p, unnest(p.langues_codes) c where p.consentement_poles_le is not null group by c) z),
      'defunts_registre', (select count(*) from personnes where decede and visibilite <> 'foyer'));

  else
    chiffres := jsonb_build_object(
      'inscrits', (select count(*) from profils where charte_signee_le is not null),
      'cartes_actives', (select count(*) from profils where carte_valide(id)),
      'inscrits_30j', (select count(*) from profils where charte_signee_le > now() - interval '30 days'),
      'familles_accord_poles', (select count(*) from profils where consentement_poles_le is not null));
  end if;

  res := jsonb_build_object('pole', p_pole, 'noms', noms, 'demandes', dem, 'chiffres', chiffres,
                            'liste', case when noms then lst else null end,
                            'familles_accord', (select count(*) from profils where consentement_poles_le is not null));
  return res;
end $function$;


commit;

-- =====================================================================
-- 11. D3 + D6 : liste_membres_bo() = nouvelle source de l'écran Membres (liste, fiche, export CSV)
--     Transaction à part. Remplace la lecture directe de profils par le front.
--     - jamais le lien d'alliance (profils.lien : « Par le mariage ») ni les champs pere / mere / conjoint ;
--     - formule, cotisation, virement permanent : seulement si voit_finances() (sinon null) ;
--     - carte (statut, valable jusqu'au) : pour tous ceux qui ont droit à la liste (ce n'est pas un paiement).
--     Ouvert au registre (gouvernement, direction du bureau, secrétariat) et au trésorier / adjoint.
--     Limite connue : profils reste lisible en direct par le gouvernement (r_profils). Quand le front lit
--     liste_membres_bo, on pourra retirer cette lecture large (voir BACKOFFICE_CONTRAT.md, « Après bascule »).
-- =====================================================================
begin;

create or replace function liste_membres_bo()
returns table(id uuid, personne_id uuid, numero_membre text, prenom text, nom text, nom_usage text, email text, telephone text,
              ville text, departement text, pays text, village text, village_id int, metier text, date_naissance date,
              mineur boolean, statut statut_carte, carte_valide_jusquau date, carte_valide boolean,
              charte_signee_le timestamptz, created_at timestamptz, role role_plateforme, fonction_bureau text,
              benevole boolean, intervenant boolean, consentement_poles boolean, visible_annuaire boolean,
              parrain text, saisie_aidee boolean, identite_modifiee_le timestamptz,
              formule formule_adhesion, cotisation_a_jour_jusquau date, virement_permanent_le date)
language plpgsql stable security definer set search_path = public as $$
declare fin boolean := voit_finances();
begin
  if not (est_gouvernement() or est_direction_bureau() or est_secretariat() or fin) then
    raise exception 'Réservé au bureau.'; end if;
  return query
    select p.id, _personne_de(p.id), p.numero_membre, p.prenom, p.nom, p.nom_usage, p.email, p.telephone,
           p.ville, p.departement, p.pays, coalesce(v.nom, p.village), p.village_id, p.metier, p.date_naissance,
           est_mineur(p.id), p.statut, p.carte_valide_jusquau, carte_valide(p.id),
           p.charte_signee_le, p.created_at, p.role, p.fonction_bureau,
           coalesce(p.benevole, false), coalesce(p.intervenant, false), p.consentement_poles_le is not null,
           coalesce(p.visible_annuaire, false), p.parrain, p.saisie_aidee_par is not null, p.identite_modifiee_le,
           case when fin then p.formule end, case when fin then p.cotisation_a_jour_jusquau end,
           case when fin then p.virement_permanent_le end
      from profils p left join villages v on v.id = p.village_id
     order by p.nom, p.prenom;
end $$;
revoke all on function liste_membres_bo() from public, anon;
grant execute on function liste_membres_bo() to authenticated;

commit;

-- =====================================================================
-- 12. AJOUT FRONT (27/12/2026, développeur front, branche backoffice-dossier) : mes_a_traiter() rattachée au dossier
--     Transaction à part. À appliquer APRÈS la section 1 (demandes.beneficiaire_id) ; indépendante des sections 8 à 11.
--     Pourquoi : le bloc « À traiter » (ATraiter.tsx) affiche « Dossier de [prénom] » et « Pour : [prénom] » sur chaque
--     ligne de demande. La version en base (lot0.sql, P9, identique en production le 27/12) ne renvoie que
--     type, titre, pole_id, depuis, en_retard, qui, url, bouton.
--     Ce qui change : 5 colonnes AJOUTÉES À LA FIN (les 8 premières sont identiques, même ordre, même contenu) :
--       personne_id uuid  : demandes.beneficiaire_id (dossier de la personne) ; null pour les lignes sans personne
--       profil_id   uuid  : l'auteur de la demande (repli quand la fiche personne manque)
--       prenom      text  : prénom de la personne du dossier (bouton « Dossier de … »)
--       pour_prenom text  : prénom du proche, seulement si la demande est faite PAR un autre (« Pour : … »), sinon null
--       demande_id  uuid  : la demande (le dossier s'ouvre dessus)
--     Toutes ces colonnes sont null pour les lignes qui ne sont pas des demandes.
--     V5 : traite_demande() n'inclut plus le gouvernement en tant que tel (I1) ; « pôle sans direction » ne compte
--     plus la santé et signale toujours la Solidarité sans direction (B2).
--     Droits : inchangés. Les lignes de demande restent filtrées par traite_demande() ; personne_id et prénom
--     sont ce que liste_demandes_bo donne déjà au même appelant (niveau résumé, supervision ou complet ;
--     une demande santé n'arrive ici qu'au référent et à la direction du pôle Solidarité).
--     Le type de retour change : « create or replace » ne suffit pas, on supprime puis on recrée (aucune dépendance en base).
-- =====================================================================
begin;

drop function if exists public.mes_a_traiter();
create function public.mes_a_traiter()
returns table(type text, titre text, pole_id text, depuis timestamptz, en_retard boolean, qui text, url text, bouton text,
              personne_id uuid, profil_id uuid, prenom text, pour_prenom text, demande_id uuid)
language sql stable security definer set search_path to 'public' as $$
  with moi as (
    select p.id, p.fonction_bureau, est_gouvernement() as gouv, est_secretariat() as secr, _est_commission() as comm
      from profils p where p.id = auth.uid()
  ), lignes as (
    select 'demande'::text as type,
           coalesce(s.nom || ' : ', '') || left(d.objet, 100) || case when d.urgente then ' (urgente)' else '' end as titre,
           d.pole_id, d.created_at as depuis,
           case when d.urgente then d.created_at < now() - interval '1 day' else _jours_ouvres(d.created_at) > 3 end as en_retard,
           coalesce(nom_affiche(d.referent_id), 'Personne') as qui,
           case when d.pole_id is null then '/admin#demandes/' || d.id else '/admin#pole/' || d.pole_id || '/' || d.id end as url,
           case when d.referent_id is null then 'Prendre en charge' else 'Ouvrir' end as bouton,
           d.id as demande_id
      from demandes d left join services s on s.id = d.service_id
     where d.statut not in ('resolue','close') and (d.statut = 'nouvelle' or d.referent_id is null) and traite_demande(d.id)
    union all
    select 'demande_reponse', 'Réponse attendue : ' || left(d.objet, 90), d.pole_id, m.created_at, true,
           coalesce(nom_affiche(d.referent_id), 'Personne'),
           case when d.pole_id is null then '/admin#demandes/' || d.id else '/admin#pole/' || d.pole_id || '/' || d.id end,
           'Répondre', d.id
      from demandes d
      cross join lateral (select x.auteur_id, x.created_at from demande_messages x
                           where x.demande_id = d.id and not coalesce(x.interne, false)
                           order by x.created_at desc limit 1) m
     where d.statut not in ('resolue','close') and d.statut <> 'nouvelle' and d.referent_id is not null
       and traite_demande(d.id) and m.created_at < now() - interval '2 days'
       and m.auteur_id = any(_famille_demande(d.id))
    union all
    select 'cagnotte_sortie', 'Sortie d’argent à valider : ' || c.titre || ' (' || to_char(s.montant, 'FM999999990.00') || ' €)',
           'finances', s.demande_le, s.demande_le < now() - interval '1 day',
           'Demandée par ' || coalesce(nom_affiche(s.demande_par), 'un membre'), '/admin#finances/cagnottes', 'Valider', null::uuid
      from cagnotte_sorties s join cagnottes c on c.id = s.cagnotte_id cross join moi
     where s.statut = 'a_valider' and s.demande_par is distinct from moi.id
       and s.president_par is distinct from moi.id and s.tresorier_par is distinct from moi.id
       and ((moi.fonction_bureau in ('president','vice_president') and s.president_par is null)
         or (moi.fonction_bureau in ('tresorier','tresorier_adjoint') and s.tresorier_par is null))
    union all
    select 'mot_joola', 'Mot joola à vérifier : « ' || left(w.mot, 60) || ' »', 'culture', w.created_at,
           w.created_at < now() - interval '7 days', coalesce('Proposé par ' || nom_affiche(w.propose_par), ''), '/admin#mots', 'Vérifier', null::uuid
      from mots_joola w where w.statut in ('propose','a_verifier') and gere_mots_joola()
    union all
    select 'ressource', 'Ressource proposée : ' || left(r.titre, 90), r.pole_id, r.created_at,
           r.created_at < now() - interval '7 days', coalesce('Proposée par ' || nom_affiche(r.propose_par), ''),
           '/admin#pole/' || r.pole_id, 'Examiner', null::uuid
      from ressources r cross join moi
     where r.statut = 'proposee' and (est_du_pole(r.pole_id) or moi.gouv)
    union all
    select 'avenir_depose', 'Dossier du Fonds d’avenir à instruire : ' || coalesce(a.numero, ''), null::text,
           coalesce(a.depose_le, a.updated_at), coalesce(a.depose_le, a.updated_at) < now() - interval '7 days',
           'Commission', '/admin#avenir', 'Instruire', null::uuid
      from dossiers_avenir a cross join moi
     where moi.comm and a.statut = 'depose' and a.profil_id <> moi.id
    union all
    select 'avenir_vote', 'Vote attendu : dossier ' || coalesce(a.numero, ''), null::text, a.updated_at, false,
           'Commission', '/admin#avenir', 'Voter', null::uuid
      from dossiers_avenir a cross join moi
     where moi.comm and a.statut in ('instruction','audition','deliberation','reporte') and a.profil_id <> moi.id
       and (a.audition_le is null or a.audition_le <= now())
       and not exists (select 1 from votes_avenir v where v.dossier_id = a.id and v.votant = moi.id)
    union all
    select 'accompagnement', 'Accompagnateur à décider : ' || nom_affiche(ac.profil_id) || ' · ' || left(e.titre, 60),
           e.pole_id, ac.created_at, e.debut < now() + interval '3 days', 'Organisateurs',
           '/admin#pole/' || coalesce(e.pole_id, '') || '/activites/' || e.id, 'Décider', null::uuid
      from accompagnements ac join evenements e on e.id = ac.evenement_id
     where ac.statut = 'volontaire' and e.debut > now() and e.statut = 'publie' and peut_gerer_evenement(e.id)
    union all
    select 'nouvel_inscrit', 'Nouvel inscrit : ' || nom_affiche(p.id) || coalesce(' · ' || p.numero_membre, ''), null::text,
           p.charte_signee_le, false, null::text, '/admin#membres', 'Voir la fiche', null::uuid
      from profils p cross join moi
     where (moi.secr or moi.fonction_bureau = 'president') and p.id <> moi.id
       and p.charte_signee_le > now() - interval '7 days'
    union all
    select 'village', 'Village à valider : ' || v.nom, 'village', v.created_at, v.created_at < now() - interval '7 days',
           coalesce('Proposé par ' || nom_affiche(v.propose_par), ''), '/admin#villages', 'Valider', null::uuid
      from villages v cross join moi
     where not v.valide and (moi.gouv or moi.secr)
    union all
    -- B2 (V5) : les demandes santé ne sont pas comptées ; la Solidarité sans direction est signalée en permanence
    -- (sans rien dire des demandes confidentielles), puisque personne d'autre ne peut les suivre.
    select 'pole_sans_direction',
           'Pôle ' || o.nom || ' sans responsable ni adjoint'
             || case when count(d.id) > 0 then ' : ' || count(d.id) || ' demande(s) en attente' else ' : nommez-en un' end,
           o.id, coalesce(min(d.created_at), now()), true, 'Personne', '/admin#equipe', 'Nommer', null::uuid
      from poles o cross join moi
      left join demandes d on d.pole_id = o.id and d.statut not in ('resolue','close') and not coalesce(d.sante, false)
     where moi.gouv
       and not exists (select 1 from pole_membres m where m.pole_id = o.id and m.fonction in ('responsable','adjoint'))
     group by o.id, o.nom
    having count(d.id) > 0 or o.id = 'solidarite'
  )
  select l.type, l.titre, l.pole_id, l.depuis, coalesce(l.en_retard, false), l.qui, l.url, l.bouton,
         d.beneficiaire_id,
         d.auteur_id,
         nullif(initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)), ''),
         case when d.pour_personne_id is not null and d.auteur_id is distinct from _profil_de_personne(d.pour_personne_id)
              then nullif(initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)), '') end,
         l.demande_id
    from lignes l
    left join demandes d on d.id = l.demande_id
    left join personnes x on x.id = d.beneficiaire_id
   order by coalesce(l.en_retard, false) desc, l.depuis asc nulls last;
$$;
revoke all on function public.mes_a_traiter() from public, anon;
grant execute on function public.mes_a_traiter() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

-- =====================================================================
-- 13. CORRECTIONS V5 (vérification indépendante du 27/12, /home/claude/acteurs/V5-VERIFICATION.md)
--     Lectures directes fermées en base. Transaction à part.
--     À APPLIQUER EN MÊME TEMPS QUE LE FRONT DE LA BRANCHE backoffice-dossier (qui ne lit plus profils ni
--     personnes en direct pour les autres, ni paiements pour rembourser, et lit noms_profils / interets_offres).
--     - B1 / I5 : journaliser() n'écrit plus la valeur du lien d'alliance, de pere / mere / conjoint ni du jeton de
--       carte ; champs financiers : le nom seulement. Existant MASQUÉ, rien supprimé (original dans journal_masque, décision du 27/12 01:51).
--     - B2 / I5 : r_journal ne montre pas au gouvernement les lignes d'une demande santé ; suivi_demandes()
--       ne renvoie plus les demandes santé ; destinataires_pole(…, sensible) ne prévient plus le bureau à la
--       place d'une Solidarité sans direction (le bureau voit « Pôle Solidarité sans responsable » dans À traiter).
--     - I5 : rapports_suivi (texte d'un rapport lié à une demande) : plus de lecture par le gouvernement en tant que tel.
--     - I5 : profils : lecture directe seulement par soi et le parent d'un compte enfant (plus le gouvernement ni le
--       secrétariat : liste_membres_bo, dossier_personne, noms_profils les remplacent).
--     - I5 : personnes : lecture directe seulement par la famille (gestion familiale, même foyer) : besoins_codes
--       (handicap) n'est plus lisible par le gouvernement. Le gouvernement garde ses RPC (registre, arbre, fusion).
--     - I5 : photos d'une personne mineure : la famille seulement (même foyer ou gestion familiale), jamais le
--       gouvernement ni les pôles. Une photo reprise par une fusion reste visible (personnes_fusionnees).
--     - M7 : interets_offres(uuid[]) : compteur d'intérêt par offre sans lire demandes.
-- =====================================================================
begin;

-- 13.1 B1 : le journal à la source
-- DÉCISION DU PRÉSIDENT (27/12, 01:51) : NE RIEN SUPPRIMER du journal, masquer seulement (réversible).
--   journal_masque garde, mot pour mot, le « details » d'origine de chaque ligne masquée (existante ou future).
--   Table interne : RLS sans politique, aucun droit pour anon / authenticated (illisible depuis l'application,
--   lisible seulement par le propriétaire de la base / service_role, pour un contrôle ou un retour arrière).
--   journal.details ne garde que la version épurée (_journal_epure) : c'est elle que lisent le gouvernement,
--   l'écran Journal et dossier_personne.
--   RETOUR ARRIÈRE (une instruction) :
--     update journal j set details = m.details_origine from journal_masque m where m.journal_id = j.id;
create table if not exists journal_masque (
  journal_id      bigint primary key,            -- journal.id (pas de clé étrangère : rien ne s'efface en cascade)
  details_origine jsonb not null,
  masque_le       timestamptz not null default now()
);
alter table journal_masque enable row level security;          -- aucune politique : invisible du client
revoke all on table journal_masque from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.journaliser()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare rid text; lib text; det jsonb; brut jsonb; jid bigint;
begin
  rid := coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', '');
  lib := case tg_op when 'INSERT' then 'création' when 'UPDATE' then 'modification' else 'suppression' end;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, to_jsonb(new)->k) into det from jsonb_object_keys(to_jsonb(new)) k
     where to_jsonb(new)->k is distinct from to_jsonb(old)->k
       and k not in ('updated_at','charte_signature','etape_onboarding')
       and (tg_table_name <> 'demandes' or k in ('statut','referent_id'));
    if det is null then return null; end if;
    brut := det;
    det := _journal_epure(tg_table_name, det);      -- V5 (B1) : ni lien d'alliance, ni jeton, finances en noms seulement
  end if;
  insert into journal(acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), case when auth.uid() is null then 'Système / visiteur' else nom_affiche(auth.uid()) end,
          lib, tg_table_name, rid, det)
  returning id into jid;
  -- Décision du 27/12 (01:51) : rien n'est perdu, l'original masqué est gardé à part (journal_masque)
  if brut is distinct from det then
    insert into journal_masque (journal_id, details_origine) values (jid, brut) on conflict (journal_id) do nothing;
  end if;
  return null;
end $function$;

-- MASQUAGE de l'existant (en base le 27/12 : 42 lignes ; 9 avec lien, 1 pere, 1 mere, 1 conjoint, 21 cotisation,
-- 6 formule, 8 formule souhaitée). RIEN N'EST SUPPRIMÉ : l'original est d'abord copié dans journal_masque,
-- puis journal.details reçoit la version épurée. Rejouable : une ligne déjà masquée ne contient plus les clés visées,
-- et une ligne n'est épurée que si son original est bien dans journal_masque.
insert into journal_masque (journal_id, details_origine)
  select j.id, j.details from journal j
   where jsonb_typeof(j.details) = 'object'
     and j.details ?| array['lien','pere','mere','conjoint','carte_jeton','formule','formule_souhaitee','declare_senior',
                            'cotisation_a_jour_jusquau','virement_permanent_le','paye_le','paye_note','prix_applique']
on conflict (journal_id) do nothing;
update journal j set details = _journal_epure(j.objet, j.details)
 where jsonb_typeof(j.details) = 'object'
   and j.details ?| array['lien','pere','mere','conjoint','carte_jeton','formule','formule_souhaitee','declare_senior',
                          'cotisation_a_jour_jusquau','virement_permanent_le','paye_le','paye_note','prix_applique']
   and exists (select 1 from journal_masque m where m.journal_id = j.id);

-- 13.2 B2 : journal et suivi sans demande santé pour qui n'est pas la Solidarité habilitée
create or replace function _journal_ligne_visible(p_objet text, p_objet_id text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select not (p_objet = 'demandes' and exists (select 1 from demandes d where d.id::text = p_objet_id and coalesce(d.sante, false)
                                                  and d.referent_id is distinct from auth.uid() and not dirige_le_pole(d.pole_id)));
$$;
revoke all on function _journal_ligne_visible(text, text) from public, anon;
grant execute on function _journal_ligne_visible(text, text) to authenticated;
drop policy if exists r_journal on journal;
create policy r_journal on journal for select using (est_gouvernement() and _journal_ligne_visible(objet, objet_id));

CREATE OR REPLACE FUNCTION public.suivi_demandes()
 RETURNS TABLE(id uuid, service text, pole text, statut statut_demande, sante boolean, urgente boolean, objet text, created_at timestamp with time zone, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not est_gouvernement() then raise exception 'Réservé au bureau'; end if;
  return query
    select d.id, s.nom, p.nom, d.statut, d.sante, d.urgente,
           case when d.sante then null else d.objet end, d.created_at, d.updated_at
      from demandes d left join services s on s.id = d.service_id left join poles p on p.id = d.pole_id
     where not coalesce(d.sante, false)                    -- V5 (B2) : la santé n'apparaît pas au bureau
     order by d.created_at desc;
end $function$;

-- Destinataires d'un pôle. Identique à la base, sauf : une notification SENSIBLE (santé) ne part jamais au bureau
-- à la place d'une Solidarité sans direction (B2). Personne n'est prévenu ; « À traiter » du gouvernement signale
-- en permanence « Pôle Solidarité sans responsable ni adjoint ».
CREATE OR REPLACE FUNCTION public.destinataires_pole(p_pole text, p_sensible boolean DEFAULT false)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r uuid[];
begin
  select array_agg(distinct m.profil_id) into r from pole_membres m
   where m.pole_id = p_pole
     and (m.fonction in ('responsable','adjoint') or (m.fonction = 'charge_mission' and not coalesce(p_sensible, false)));
  if r is null and coalesce(p_sensible, false) then return '{}'; end if;
  if r is null then
    select array_agg(p.id) into r from profils p where p.fonction_bureau in ('president','secretaire');
  end if;
  if r is null then
    select array_agg(p.id) into r from profils p where p.role in ('gouvernement','admin');
  end if;
  return coalesce(r, '{}');
end $function$;

-- 13.3 I5 : rapports de suivi
drop policy if exists r_rapports_suivi on rapports_suivi;
create policy r_rapports_suivi on rapports_suivi for select using (
     est_referent_de(personne_id)
  or auteur_id = auth.uid()
  or (demande_id is null and est_gouvernement())
  or (demande_id is not null and lit_echanges_demande(demande_id)));

-- 13.4 I5 : profils (lien, pere, mere, conjoint, formule, cotisation) : plus de lecture directe pour les autres
drop policy if exists r_profils on profils;
create policy r_profils on profils for select using (id = auth.uid() or foyer_parent_id = auth.uid());
drop policy if exists r_profils_secretariat on profils;

-- Noms affichables d'une liste de comptes (registre des paiements, encaisseurs, auteurs) pour l'équipe.
create or replace function noms_profils(p_ids uuid[])
returns table(id uuid, prenom text, nom text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  return query select p.id, p.prenom, coalesce(p.nom_usage, p.nom) from profils p
                where p.id = any(coalesce(p_ids, '{}')) limit 500;
end $$;
revoke all on function noms_profils(uuid[]) from public, anon;
grant execute on function noms_profils(uuid[]) to authenticated;

-- 13.5 I5 : personnes : la famille seulement en lecture directe (besoins_codes, handicap compris)
-- gere_personne() sans le passe-droit du gouvernement (la gestion par le registre reste dans les RPC).
create or replace function _gere_personne_famille(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists(
    select 1 from personnes x where x.id = p and (
         x.profil_id = auth.uid()
      or (x.profil_id is null and x.cree_par = auth.uid())
      or (x.profil_id is null and exists(select 1 from liens l where l.de_id = x.id and l.type = 'parent'
                                          and l.vers_id = ma_personne()))
      or ((x.profil_id is null or est_mineur(x.profil_id)) and not est_mineur(auth.uid()) and exists(
            select 1 from foyer_membres f join foyer_membres moi on moi.foyer_id = f.foyer_id
             where f.personne_id = x.id and moi.personne_id = ma_personne()
               and moi.role in ('responsable','conjoint')))
      or (x.profil_id is not null and est_mineur(x.profil_id)
          and exists(select 1 from profils pr where pr.id = x.profil_id and pr.foyer_parent_id = auth.uid()))));
$$;
revoke all on function _gere_personne_famille(uuid) from public, anon;
grant execute on function _gere_personne_famille(uuid) to authenticated;

drop policy if exists r_personnes on personnes;
create policy r_personnes on personnes for select using (_gere_personne_famille(id) or meme_foyer(id));

-- 13.6 I5 : photos. Mineur : la famille seulement. Fiche absorbée par une fusion : on regarde la fiche gardée.
CREATE OR REPLACE FUNCTION public.photo_visible(p uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with c as (select coalesce((select f.gardee from personnes_fusionnees f where f.absorbee = p), p) as id)
  select c.id is not null and auth.uid() is not null and a_signe_charte() and (
    case when personne_mineure(c.id)
      then _gere_personne_famille(c.id) or meme_foyer(c.id)            -- V5 : jamais le gouvernement ni un pôle
      else niveau_personne(c.id) in ('complet', 'membres', 'defunt')
        or (not est_mineur(auth.uid()) and (porte_la_carte() or est_gouvernement()) and exists(
              select 1 from personnes x join profils pr on pr.id = x.profil_id
               where x.id = c.id and not x.efface and pr.visible_annuaire and pr.charte_signee_le is not null
                 and pr.foyer_parent_id is null and pr.statut is distinct from 'suspendue'))
    end)
  from c
$function$;

-- 13.7 M7 : compteur d'intérêt par offre (écran Offres) sans lecture de demandes
create or replace function interets_offres(p_offres uuid[])
returns table(offre_id uuid, n int)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  return query select d.offre_id, count(*)::int from demandes d
                where d.offre_id = any(coalesce(p_offres, '{}')) and not coalesce(d.sante, false)
                group by d.offre_id;
end $$;
revoke all on function interets_offres(uuid[]) from public, anon;
grant execute on function interets_offres(uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;

-- ============================================================================
-- 14. Forum : fiche d'un membre retrouvé par recherche manuelle (correctif C1 de la contre-vérification)
--     liste_membres_bo ne renvoie plus le jeton de carte ; on ouvre la fiche par l'id du profil,
--     avec exactement les mêmes droits et le même contenu que fiche_scan (le jeton ne sort jamais).
-- ============================================================================
begin;
create or replace function public.fiche_membre_scan(p_profil uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare j uuid;
begin
  if not peut_pointer() then raise exception 'Réservé à l''équipe d''accueil'; end if;
  select carte_jeton into j from profils where id = p_profil;
  if j is null then return jsonb_build_object('trouve', false, 'message', 'Ce membre n''a pas encore de carte.'); end if;
  return fiche_scan('https://diemekunda.com/verif/' || j::text);
end $$;
revoke all on function public.fiche_membre_scan(uuid) from public, anon;
grant execute on function public.fiche_membre_scan(uuid) to authenticated;
commit;
