-- =====================================================================================================================
--  DIÉMÉ KUNDA : tresorerie.sql — LA TRÉSORERIE DU MOIS, SANS TROU (rapport P20, vague 8 ; 29/12/2026)
--  NON APPLIQUÉ EN PRODUCTION. Branche front : tresorerie. Idempotent (rejouable), begin/commit, gardes md5 sur chaque fonction
--  remplacée (version APRÈS avenir_documents, OU déjà marquée « (tresorerie) »).
--  Ordre de passage : release (coffre_pieces, adresse_postale, referentiels) → fix_trouver_proche → fix_proche_2 → fix_proche_3
--  → carte_renouvellement → qui_fait_quoi → avenir_documents → CE LOT (vérifié le 30/12 avec carte 8417f6a3, avenir 6768472b). Ce lot NE REMPLACE NI encaisser (8 arguments, carte_renouvellement) NI confirmer_paiement_en_ligne :
--  il appelle le premier et surveille le second par un déclencheur. « Payé par un autre membre » : carte_renouvellement (payeur_id).
--  Retour arrière : tresorerie.retour_arriere.sql (fonctions d'avant à l'octet près ; relevés importés et colonnes ajoutées
--  GARDÉS, fermés).
--
--  Ce que le lot ajoute (rapport rapports/vague-8/P20.md) :
--   1. P20-1 : la part PRÊTÉE du Fonds d'avenir (2748 / 512), les remboursements (512, 530 ou 511 / 2748) et l'abandon de créance
--      (654 / 2748) entrent dans l'export comptable, donc dans la Comptabilité, le Tableau, le rapport AG. Un remboursement en
--      espèces ou par chèque attend le dépôt comme une recette (bordereau). Le « Disponible » des Finances = celui du Fonds.
--   2. Versement du Fonds préparé → l'autre partie (présidence ou trésorerie) est prévenue (déclencheur, sans toucher aux
--      fonctions du lot avenir, qui ne prévient pas à la préparation) ; « À valider » (dépenses, remboursements, versements non
--      annulés) dans Ma journée. L'annulation motivée d'un versement préparé est celle du lot avenir (annuler_versement_avenir).
--   3. Encaissement de plusieurs mois en UN geste (encaisser_lot, tout ou rien) : le 2e mois n'est plus un doublon, un « Non »
--      n'enregistre rien ; un lot = un chèque sur le bordereau (lot_id) ; paiement en ligne commencé signalé avant d'encaisser.
--   4. « Payé par » : celui de carte_renouvellement (payeur_id, un membre) est transmis par encaisser_lot et écrit dans l'export.
--   5. Paiements en ligne commencés, non aboutis : liste, relance DANS L'ESPACE (jamais d'e-mail), classement ; paiement en ligne
--      qui aboutit alors que la carte (ou le mois) a déjà été encaissé à la main : signalé, à rembourser ou à garder en avoir.
--   6. Pointage du relevé : import d'un fichier CSV exporté de la banque (rien de connecté, Qonto jamais appelé), rapprochement
--      par référence, montant et date, solde banque contre solde comptable, écarts listés. AUCUN IBAN stocké (masqué à l'import).
--   7. Rapport AG : Fonds de solidarité et Fonds d'avenir (sans nom ni montant individuel), position de trésorerie, engagements.
--   8. Cotisations : relance douce J+7 dans l'espace ; espèces non déposées depuis 7 jours signalées ; Ma journée n'annonce le
--      vote du Fonds qu'après « audition tenue » ; effacement possible après abandon d'une dette ; écran des dons manuels.
--  Rien pour anon. Tables nouvelles : RLS active et forcée, aucune règle (tout passe par des fonctions security definer).
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text; def text;
begin
  for r in select * from (values
      ('public._export_comptable_brut(date,date)',                                '03788fcea2a297eddcddad47fbed5003'),
      ('public.finances_tableau(date,date)',                                      'c9d7b00f62adc8f2a364f9255afbb9ba'),
      ('public.rapport_ag(date,date)',                                            'a44523f1a90fb44a08eb17d1d32c4608'),
      ('public.etat_fonds(date,date)',                                            '9c7d3a536f665dded5edd73737fa5faa'),
      ('public.enregistrer_depot(uuid[],date,numeric,text,text,text)',            '228e3a6c13fd25f63328b6de653bad14'),
      ('public.mes_a_traiter()',                                                  '91cefe44f5b6d2e1f136174fe21c9391'),
      ('public.cloturer_caisse(numeric,date,uuid,text)',                          'bde1ed0b2e1df2a82199387f8c2c1ffc'),
      ('public.caisse_du_jour(date)',                                             'b45bfa37e5874f1cbbeadec4eb94e63f'),
      ('public.effacer_compte(uuid,text)',                                        'f7ef5c3d92a0a2f841b6e55aecb7d6cd')) v(sig, avant) loop
    if to_regprocedure(r.sig) is null then raise exception 'tresorerie : % manque.', r.sig; end if;
    def := pg_get_functiondef(r.sig::regprocedure);
    h := md5(def);
    if h <> r.avant and position('(tresorerie)' in def) = 0 then
      raise exception 'tresorerie : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  if to_regprocedure('public._est_commission()') is null
     or position('(avenir_documents)' in pg_get_functiondef('public._est_commission()'::regprocedure)) = 0
     or to_regprocedure('public._avenir_calcul()') is null or to_regprocedure('public._avenir_motif_deport(uuid,uuid)') is null
     or to_regprocedure('public.annuler_versement_avenir(uuid,text)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'versements_avenir' and column_name = 'annule_le') then
    raise exception 'tresorerie : appliquer d''abord avenir_documents.sql.';
  end if;
  if to_regprocedure('public._coffre_garde_libre(text)') is null or to_regprocedure('public._coffre_masquer(text,boolean)') is null then
    raise exception 'tresorerie : appliquer d''abord coffre_pieces.sql.';
  end if;
  if to_regprocedure('public.encaisser(uuid,objet_paiement,numeric,moyen_paiement,text,text,boolean,uuid)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'paiements' and column_name = 'payeur_id') then
    raise exception 'tresorerie : appliquer d''abord carte_renouvellement.sql (encaisser à 8 arguments, paiements.payeur_id).';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. Tables et colonnes
-- Encaissement : un geste = un lot (un chèque qui paie trois mois reste UN chèque). Un geste a une clé (créée par l'écran) :
-- le même geste rejoué (deux appareils, nouvel essai après une coupure) rend les mêmes reçus, sans en créer d'autres.
create table if not exists public.encaissements_gestes (
  cle uuid primary key,
  profil_id uuid references public.profils(id) on delete set null,
  resultat jsonb not null,
  fait_par uuid references public.profils(id) on delete set null,
  fait_le timestamptz not null default now());
alter table public.encaissements_gestes add column if not exists empreinte text;
alter table public.encaissements_gestes enable row level security;
alter table public.encaissements_gestes force row level security;
revoke all on public.encaissements_gestes from anon, authenticated;
alter table public.paiements add column if not exists lot_id uuid;
create index if not exists paiements_lot_idx on public.paiements (lot_id) where lot_id is not null;
comment on column public.paiements.lot_id is 'tresorerie : reçus établis en un seul geste (plusieurs mois, carte + mois) ; un lot payé par chèque = un chèque.';

-- Remboursements du prêt : qui l'a reçu, déposé en banque quand (espèces et chèques attendent le bordereau)
do $$
declare neuf boolean := not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'remboursements_avenir' and column_name = 'depose_en_banque_le');
begin
  alter table public.remboursements_avenir add column if not exists encaisse_par uuid references public.profils(id) on delete set null;
  alter table public.remboursements_avenir add column if not exists depose_en_banque_le date;
  alter table public.remboursements_avenir add column if not exists depot_id uuid references public.depots(id);
  if neuf then
    -- remboursements notés AVANT ce lot : considérés comme déjà en banque (aucun bordereau ne les attend)
    update public.remboursements_avenir set depose_en_banque_le = date_paiement, encaisse_par = coalesce(encaisse_par, saisi_par);
  end if;
end $$;

-- Paiements en ligne : relances dans l'espace, classement, paiement en double à traiter
alter table public.paiements_en_ligne add column if not exists relances integer not null default 0;
alter table public.paiements_en_ligne add column if not exists relance_le timestamptz;
alter table public.paiements_en_ligne add column if not exists double_de text;
alter table public.paiements_en_ligne add column if not exists double_traite_le timestamptz;
alter table public.paiements_en_ligne add column if not exists double_traite_par uuid references public.profils(id) on delete set null;
alter table public.paiements_en_ligne add column if not exists double_issue text;
alter table public.paiements_en_ligne add column if not exists double_note text;
alter table public.paiements_en_ligne drop constraint if exists paiements_en_ligne_double_issue_check;
alter table public.paiements_en_ligne add constraint paiements_en_ligne_double_issue_check check (double_issue is null or double_issue in ('rembourse','avoir'));
alter table public.paiements_en_ligne drop constraint if exists paiements_en_ligne_double_note_check;
alter table public.paiements_en_ligne add constraint paiements_en_ligne_double_note_check check (double_note is null or char_length(double_note) <= 300);

-- Relevés bancaires importés (fichier CSV exporté par la banque) et leurs lignes. Aucun IBAN : masqué à l'import.
create table if not exists public.releves_bancaires (
  id uuid primary key default gen_random_uuid(),
  fichier_nom text check (char_length(fichier_nom) <= 120),
  banque text check (char_length(banque) <= 60),
  empreinte text not null unique,
  date_debut date not null, date_fin date not null,
  solde_final numeric(12,2),
  nb_lignes integer not null default 0, nb_doublons integer not null default 0,
  importe_par uuid references public.profils(id) on delete set null,
  importe_le timestamptz not null default now());
create table if not exists public.releve_lignes (
  id uuid primary key default gen_random_uuid(),
  releve_id uuid not null references public.releves_bancaires(id) on delete cascade,
  date_operation date not null,
  libelle text not null check (char_length(libelle) between 1 and 300),
  reference text check (char_length(reference) <= 80),
  montant numeric(12,2) not null check (montant <> 0),
  cle text not null unique,
  pointe_type text check (pointe_type in ('paiement','depot','depense','versement_avenir','remboursement_avenir')),
  pointe_id uuid,
  pointe_auto boolean not null default false,
  pointe_par uuid references public.profils(id) on delete set null,
  pointe_le timestamptz,
  nature text check (nature in ('versement_helloasso','frais_bancaires','autre')),
  note text check (char_length(note) <= 300),
  check ((pointe_type is null) = (pointe_id is null)),
  check (pointe_id is null or nature is null));
alter table public.releve_lignes add column if not exists propose_type text;
alter table public.releve_lignes add column if not exists propose_id uuid;
alter table public.releve_lignes drop constraint if exists releve_lignes_propose_type_check;
alter table public.releve_lignes add constraint releve_lignes_propose_type_check check (propose_type is null or propose_type in ('paiement','depot','depense','versement_avenir','remboursement_avenir'));
create unique index if not exists releve_lignes_pointe_uniq on public.releve_lignes (pointe_type, pointe_id) where pointe_id is not null;
create index if not exists releve_lignes_releve_idx on public.releve_lignes (releve_id, date_operation);

alter table public.releves_bancaires enable row level security;
alter table public.releves_bancaires force row level security;
alter table public.releve_lignes enable row level security;
alter table public.releve_lignes force row level security;
revoke all on public.releves_bancaires, public.releve_lignes from anon, authenticated;

-- Comptes du Fonds d'avenir (export comptable)
insert into public.plan_comptable (cle, compte, libelle, journal) values
  ('avenir:pret', '274800', 'Prêts aux membres (Fonds d’avenir)', null),
  ('avenir:perte', '654000', 'Pertes sur créances irrécouvrables', null)
on conflict (cle) do nothing;

-- ---------------------------------------------------------------- 2. Déclencheurs
-- Un geste d'encaissement (encaisser_lot) marque ses reçus du même lot (variable de la transaction)
create or replace function public._treso_trg_lot() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie)
begin
  if new.sens = 'encaissement' and nullif(current_setting('dk.treso_lot', true), '') is not null then
    new.lot_id := coalesce(new.lot_id, current_setting('dk.treso_lot', true)::uuid);
  end if;
  return new;
end $$;
drop trigger if exists zz_treso_lot on public.paiements;
create trigger zz_treso_lot before insert on public.paiements for each row execute function public._treso_trg_lot();

-- Remboursement du prêt : espèces et chèques attendent le dépôt ; virement, prélèvement : en banque le jour même
create or replace function public._treso_trg_remb_avenir() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie)
begin
  new.encaisse_par := coalesce(new.encaisse_par, new.saisi_par, auth.uid());
  if new.depose_en_banque_le is null and new.depot_id is null and coalesce(new.moyen, 'virement') not in ('especes','cheque') then
    new.depose_en_banque_le := new.date_paiement;
  end if;
  return new;
end $$;
drop trigger if exists zz_treso_depot on public.remboursements_avenir;
create trigger zz_treso_depot before insert on public.remboursements_avenir for each row execute function public._treso_trg_remb_avenir();

-- Paiement en ligne qui aboutit alors que la même chose a déjà été encaissée à la main : signalé (pas de 2e carte silencieuse).
-- Le paiement est gardé (l'argent est arrivé) ; la trésorerie le rembourse ou le garde en avoir (traiter_double_paiement).
create or replace function public._treso_trg_double_en_ligne() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie)
declare v_num text; jour date := (now() at time zone 'Europe/Paris')::date;
begin
  if new.statut is distinct from 'paye' or old.statut = 'paye' or new.numero_recu is null or new.profil_id is null or new.double_de is not null then
    return new; end if;
  if new.objet = 'carte' then
    select p.numero_recu into v_num from paiements p
     where p.profil_id = new.profil_id and p.objet = 'carte' and p.sens = 'encaissement' and p.numero_recu <> new.numero_recu
       and fin_carte((p.created_at at time zone 'Europe/Paris')::date) = fin_carte(jour)
       and p.montant > coalesce((select sum(y.montant) from paiements y where y.origine_id = p.id and y.sens = 'remboursement'), 0)
     order by p.created_at desc limit 1;
  elsif new.objet in ('cotisation_mensuelle','cotisation_senior') then
    select p.numero_recu into v_num from paiements p
     where p.profil_id = new.profil_id and p.objet = new.objet and p.sens = 'encaissement' and p.moyen <> 'helloasso'
       and p.numero_recu <> new.numero_recu and p.created_at >= new.created_at
       and not exists (select 1 from paiements y where y.origine_id = p.id and y.sens = 'remboursement')
     order by p.created_at desc limit 1;
  end if;
  if v_num is not null then
    new.double_de := v_num;
    perform notifier(array(select p.id from profils p where _place_argent(p.id) = 'tresorerie'), 'tresorerie.double',
      'Payé deux fois : à rembourser ou à garder en avoir',
      'Un paiement en ligne vient d’aboutir alors que le même paiement avait déjà été encaissé à la main.',
      '/admin#finances/helloasso', 'paiement-double:' || new.id, 1::smallint, true);
  end if;
  return new;
end $$;
drop trigger if exists zz_treso_double on public.paiements_en_ligne;
create trigger zz_treso_double before update of statut, numero_recu on public.paiements_en_ligne
  for each row execute function public._treso_trg_double_en_ligne();

-- ---------------------------------------------------------------- 3. Encaisser en un seul geste (tout ou rien)
drop function if exists public.encaisser_lot(uuid,jsonb,moyen_paiement,text,text,uuid,boolean,boolean);
create or replace function public.encaisser_lot(p_profil uuid, p_lignes jsonb, p_moyen moyen_paiement, p_note text default null,
  p_reference text default null, p_paye_par uuid default null, p_doublon_ok boolean default false, p_en_ligne_ok boolean default false,
  p_cle uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) Carte, mois de cotisation et don d'un même membre en UNE transaction : tout passe ou rien n'est enregistré.
-- Le garde-fou « déjà encaissé » (même membre, même objet, même montant en moins de 15 minutes) ne regarde que ce qui a été
-- encaissé AVANT ce geste : le 2e mois n'est plus un doublon. Un paiement en ligne commencé pour ce membre est signalé avant.
-- Chaque ligne passe par encaisser (carte_renouvellement : tarif, âge senior, carte unique par période, payé par un autre membre).
-- Deux appels en même temps pour le même membre : le second attend le premier (verrou), puis voit « déjà encaissé ». La même
-- clé de geste rejouée rend le résultat déjà enregistré, sans nouveau reçu.
declare lot uuid := gen_random_uuid(); l jsonb; o objet_paiement; m numeric; num text; recus jsonb := '[]'::jsonb;
        v_num text; v_le timestamptz; v_mt numeric; v_obj text; deja encaissements_gestes; res jsonb; emp text;
begin
  if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  perform pg_advisory_xact_lock(hashtextextended('encaisser_lot:' || coalesce(p_profil::text, 'sans-compte:' || coalesce(p_note, '')), 0));
  -- empreinte du geste : membre, moyen, référence, payeur et lignes (objet, montant) dans l'ordre
  emp := md5(coalesce(p_profil::text, '-') || '|' || p_moyen::text || '|' || coalesce(btrim(p_reference), '') || '|' || coalesce(p_paye_par::text, '')
             || '|' || coalesce(p_note, '') || '|' || (select string_agg((y->>'objet') || ':' || round((y->>'montant')::numeric, 2)::text, ',' order by rg)
                                                    from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) with ordinality t(y, rg)));
  if p_cle is not null then
    perform pg_advisory_xact_lock(hashtextextended('encaisser_lot:cle:' || p_cle::text, 0));
    select * into deja from encaissements_gestes where cle = p_cle;
    if deja.cle is not null then
      -- N1 : la même clé ne rend le résultat que pour le MÊME geste (même membre, mêmes lignes) ; jamais pour un autre encaissement
      if deja.profil_id is distinct from p_profil or deja.empreinte is distinct from emp then
        raise exception 'Ce geste a déjà servi pour un autre encaissement : rien n’a été enregistré. Rouvrez l’encaissement.' using hint = 'dk_geste_autre';
      end if;
      return deja.resultat || jsonb_build_object('deja_fait', true);
    end if;
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then raise exception 'Rien à encaisser.'; end if;
  if jsonb_array_length(p_lignes) > 20 then raise exception 'Vingt reçus au plus en un geste.'; end if;
  for l in select * from jsonb_array_elements(p_lignes) loop
    begin o := (l->>'objet')::objet_paiement; m := round((l->>'montant')::numeric, 2);
    exception when others then raise exception 'Ligne illisible : %', left(l::text, 80); end;
    if o not in ('carte','cotisation_mensuelle','cotisation_senior','don') then
      raise exception 'Ce geste encaisse la carte, les cotisations et les dons (les activités ont leur propre encaissement).'; end if;
    if m is null or m <= 0 then raise exception 'Montant invalide.'; end if;
  end loop;
  -- « déjà encaissé ? » : seulement ce qui est enregistré AVANT ce geste
  if not coalesce(p_doublon_ok, false) and p_profil is not null then
    select x.numero_recu, x.created_at into v_num, v_le from paiements x
     where x.profil_id = p_profil and x.sens = 'encaissement' and x.created_at > now() - interval '15 minutes'
       and exists (select 1 from jsonb_array_elements(p_lignes) y where y->>'objet' = x.objet::text and round((y->>'montant')::numeric, 2) = x.montant)
       and not exists (select 1 from paiements z where z.origine_id = x.id and z.sens = 'remboursement')
     order by x.created_at desc limit 1;
    if v_num is not null then
      raise exception 'Déjà encaissé il y a % min (reçu %). Rien n’a été enregistré. Si ce membre paie bien une deuxième fois, confirmez.',
        greatest(1, round(extract(epoch from now() - v_le) / 60)::int), v_num using hint = 'dk_doublon';
    end if;
  end if;
  -- un paiement en ligne commencé, pas abouti : s'il aboutit plus tard, il faudra rembourser
  if not coalesce(p_en_ligne_ok, false) and p_profil is not null then
    select e.created_at, e.montant, e.objet::text into v_le, v_mt, v_obj from paiements_en_ligne e
     where e.profil_id = p_profil and e.statut = 'en_attente' and e.created_at > now() - interval '30 days'
       and exists (select 1 from jsonb_array_elements(p_lignes) y where y->>'objet' = e.objet::text)
     order by e.created_at desc limit 1;
    if v_le is not null then
      raise exception 'Un paiement en ligne de % € (%) a été commencé le % pour ce membre et n’est pas confirmé. S’il aboutit plus tard, la trésorerie sera prévenue pour le rembourser. Encaisser quand même ?',
        replace(to_char(v_mt, 'FM999990.00'), '.', ','), case v_obj when 'carte' then 'carte' when 'don' then 'don' else 'cotisation' end,
        to_char(v_le at time zone 'Europe/Paris', 'DD/MM/YYYY à HH24"h"MI') using hint = 'dk_en_ligne';
    end if;
  end if;
  perform set_config('dk.treso_lot', lot::text, true);
  for l in select * from jsonb_array_elements(p_lignes) loop
    o := (l->>'objet')::objet_paiement; m := round((l->>'montant')::numeric, 2);
    num := encaisser(p_profil, o, m, p_moyen, p_note, p_reference, true, p_paye_par);
    recus := recus || jsonb_build_object('objet', o, 'montant', m, 'numero', num);
  end loop;
  perform set_config('dk.treso_lot', '', true);
  res := jsonb_build_object('lot', lot, 'recus', recus,
    'cotisation_a_jour_jusquau', (select cotisation_a_jour_jusquau from profils where id = p_profil),
    'carte_valide_jusquau', (select carte_valide_jusquau from profils where id = p_profil));
  if p_cle is not null then
    insert into encaissements_gestes (cle, profil_id, resultat, fait_par, empreinte) values (p_cle, p_profil, res, auth.uid(), emp);
  end if;
  return res;
end $$;

-- ---------------------------------------------------------------- 4. Versement du Fonds préparé : l'autre partie est prévenue
create or replace function public._treso_trg_versement_prepare() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) un versement préparé attend l'accord de l'autre partie (présidence ou trésorerie) : notification (contenu
-- discret, le dossier est confidentiel) ; la ligne apparaît aussi dans sa Ma journée (mes_a_traiter « argent_a_valider »).
declare d dossiers_avenir; pl text := _place_argent(new.prepare_par);
begin
  select * into d from dossiers_avenir where id = new.dossier_id;
  perform notifier(array(select p.id from profils p
                          where _place_argent(p.id) is not null and _place_argent(p.id) is distinct from pl and p.id <> new.prepare_par
                            and p.id <> d.profil_id and _avenir_motif_deport(d.id, p.id) is null),
    'avenir.versement_a_valider', 'Fonds d’avenir : un versement attend votre accord',
    'Dossier ' || coalesce(d.numero, '') || ' : versement préparé au prestataire, à valider (deux accords).',
    '/admin#avenir', 'avenir:' || d.id || ':versement-prepare:' || new.id, 1::smallint, true);
  return null;
end $$;
drop trigger if exists zz_treso_versement_prepare on public.versements_avenir;
create trigger zz_treso_versement_prepare after insert on public.versements_avenir
  for each row when (new.valide_le is null and new.annule_le is null) execute function public._treso_trg_versement_prepare();

-- ---------------------------------------------------------------- 5. Comptabilité : le Fonds d'avenir dans l'export
CREATE OR REPLACE FUNCTION public._export_comptable_brut(p_debut date, p_fin date)
 RETURNS TABLE(journal text, date_ecriture date, piece text, compte text, libelle_compte text, libelle text, debit numeric, credit numeric, analytique text, tiers text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
-- (fin1) voit_finances() seulement
-- (tresorerie) + Fonds d'avenir : prêt versé (2748 / 512), remboursements (512, 530 ou 511 / 2748), abandon de créance
-- (654 / 2748) ; versements HelloAsso pointés sur le relevé (512 / 467) ; « réglé par » (payeur_id) dans le libellé.
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  return query
  with pc as (select * from plan_comptable),
  pay as (select x.*, (x.created_at at time zone 'Europe/Paris')::date jour,
                 t.compte tc, t.libelle tl, coalesce(t.journal, 'BQ') tj, pr.compte pcpt, pr.libelle pl,
                 case when x.note is not null and x.note <> coalesce(x.payeur_nom, '') then x.note else coalesce(pr.libelle, x.objet::text) end
                   || coalesce(' – ' || x.payeur_nom, '') || coalesce(' (réglé par ' || nom_affiche(x.payeur_id) || ')', '') lib
            from paiements x
            left join pc t on t.cle = 'tresorerie:' || case when x.sens = 'remboursement' and x.moyen = 'cheque' then 'banque' else x.moyen::text end
            left join pc pr on pr.cle = 'produit:' || x.objet::text
           where (x.created_at at time zone 'Europe/Paris')::date between p_debut and p_fin),
  dep as (select de.*, case when de.moyen = 'cheque' then 'banque' else de.moyen end tk
            from depenses de
           where de.valide_le is not null and de.annule_le is null and de.date_depense between p_debut and p_fin),
  vav as (select v.*, (v.valide_le at time zone 'Europe/Paris')::date jour, d.numero dnum from versements_avenir v join dossiers_avenir d on d.id = v.dossier_id
           where v.part = 'pret' and v.valide_le is not null and (v.valide_le at time zone 'Europe/Paris')::date between p_debut and p_fin),
  rav as (select r.*, d.numero dnum, t.compte tc, t.libelle tl, coalesce(t.journal, 'BQ') tj
            from remboursements_avenir r join dossiers_avenir d on d.id = r.dossier_id
            left join pc t on t.cle = 'tresorerie:' || case coalesce(r.moyen, 'virement') when 'especes' then 'especes' when 'cheque' then 'cheque' else 'banque' end
           where r.date_paiement between p_debut and p_fin),
  aav as (select d.id, d.numero dnum, (d.clos_le at time zone 'Europe/Paris')::date jour, _prete_avenir(d.id) - _rembourse_avenir(d.id) reste,
                 (select x.numero from avenir_documents x where x.dossier_id = d.id and x.nature = 'attestation_fin' order by x.cree_le desc limit 1) piece
            from dossiers_avenir d
           where d.statut = 'abandonne' and d.clos_le is not null and (d.clos_le at time zone 'Europe/Paris')::date between p_debut and p_fin
             and _prete_avenir(d.id) > _rembourse_avenir(d.id)),
  hav as (select l.* from releve_lignes l where l.nature = 'versement_helloasso' and l.montant > 0 and l.date_operation between p_debut and p_fin)
  select tj, jour, numero_recu, tc, tl, lib,
         case when sens = 'encaissement' then montant else 0 end, case when sens = 'remboursement' then montant else 0 end,
         pole_id, payeur_nom from pay
  union all
  select tj, jour, numero_recu, pcpt, pl, lib,
         case when sens = 'remboursement' then montant else 0 end, case when sens = 'encaissement' then montant else 0 end,
         pole_id, payeur_nom from pay
  union all
  select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
         (select compte from pc where cle = 'tresorerie:banque'), (select libelle from pc where cle = 'tresorerie:banque'),
         'Dépôt ' || case dp.moyen when 'especes' then 'd''espèces' else 'de chèques' end || coalesce(' – bordereau ' || dp.reference, ''),
         dp.montant_compte, 0::numeric, null::text, null::text
    from depots dp where dp.date_depot between p_debut and p_fin
  union all
  select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
         (select compte from pc where cle = 'tresorerie:' || dp.moyen), (select libelle from pc where cle = 'tresorerie:' || dp.moyen),
         'Dépôt ' || case dp.moyen when 'especes' then 'd''espèces' else 'de chèques' end || coalesce(' – bordereau ' || dp.reference, ''),
         0::numeric, dp.montant_attendu, null, null
    from depots dp where dp.date_depot between p_debut and p_fin
  union all
  select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
         case when dp.ecart < 0 then '658000' else '758000' end, case when dp.ecart < 0 then 'Charges diverses (écart de caisse)' else 'Produits divers (écart de caisse)' end,
         'Écart de dépôt' || coalesce(' – ' || dp.note, ''), case when dp.ecart < 0 then -dp.ecart else 0 end, case when dp.ecart > 0 then dp.ecart else 0 end, null, null
    from depots dp where dp.date_depot between p_debut and p_fin and dp.ecart <> 0
  union all
  select coalesce(t.journal, 'BQ'), de.date_depense, 'D-' || left(de.id::text, 8), c.compte, c.libelle,
         de.libelle || coalesce(' – ' || de.fournisseur, ''), de.montant, 0::numeric, de.pole_id, de.fournisseur
    from dep de left join pc c on c.cle = 'charge:' || de.categorie left join pc t on t.cle = 'tresorerie:' || de.tk
  union all
  select coalesce(t.journal, 'BQ'), de.date_depense, 'D-' || left(de.id::text, 8), t.compte, t.libelle,
         de.libelle || coalesce(' – ' || de.fournisseur, ''), 0::numeric, de.montant, de.pole_id, de.fournisseur
    from dep de left join pc t on t.cle = 'tresorerie:' || de.tk
  -- (tresorerie) prêt du Fonds d'avenir versé au prestataire : 2748 / 512 (sans nom : le numéro du dossier suffit)
  union all
  select 'BQ', v.jour, coalesce(v.numero, 'AV-V-' || left(v.id::text, 8)), (select compte from pc where cle = 'avenir:pret'), (select libelle from pc where cle = 'avenir:pret'),
         'Fonds d’avenir ' || coalesce(v.dnum, '') || ' – prêt à 0 % versé à ' || v.prestataire, v.montant, 0::numeric, null::text, null::text
    from vav v
  union all
  select 'BQ', v.jour, coalesce(v.numero, 'AV-V-' || left(v.id::text, 8)), (select compte from pc where cle = 'tresorerie:banque'), (select libelle from pc where cle = 'tresorerie:banque'),
         'Fonds d’avenir ' || coalesce(v.dnum, '') || ' – prêt à 0 % versé à ' || v.prestataire, 0::numeric, v.montant, null, null
    from vav v
  -- remboursement reçu : trésorerie selon le moyen / 2748
  union all
  select r.tj, r.date_paiement, coalesce(r.numero_quittance, 'AV-Q-' || left(r.id::text, 8)), r.tc, r.tl,
         'Fonds d’avenir ' || coalesce(r.dnum, '') || ' – remboursement', r.montant, 0::numeric, null, null
    from rav r
  union all
  select r.tj, r.date_paiement, coalesce(r.numero_quittance, 'AV-Q-' || left(r.id::text, 8)), (select compte from pc where cle = 'avenir:pret'), (select libelle from pc where cle = 'avenir:pret'),
         'Fonds d’avenir ' || coalesce(r.dnum, '') || ' – remboursement', 0::numeric, r.montant, null, null
    from rav r
  -- abandon de créance décidé par le bureau : 654 / 2748
  union all
  select 'OD', a.jour, coalesce(a.piece, 'AV-AB-' || left(a.id::text, 8)), (select compte from pc where cle = 'avenir:perte'), (select libelle from pc where cle = 'avenir:perte'),
         'Fonds d’avenir ' || coalesce(a.dnum, '') || ' – abandon de créance décidé par le bureau', a.reste, 0::numeric, null, null
    from aav a
  union all
  select 'OD', a.jour, coalesce(a.piece, 'AV-AB-' || left(a.id::text, 8)), (select compte from pc where cle = 'avenir:pret'), (select libelle from pc where cle = 'avenir:pret'),
         'Fonds d’avenir ' || coalesce(a.dnum, '') || ' – abandon de créance décidé par le bureau', 0::numeric, a.reste, null, null
    from aav a
  -- versement de HelloAsso reçu en banque, pointé sur le relevé : 512 / 467
  union all
  select 'BQ', h.date_operation, 'REL-' || left(h.id::text, 8), (select compte from pc where cle = 'tresorerie:banque'), (select libelle from pc where cle = 'tresorerie:banque'),
         'Versement HelloAsso (relevé)' || coalesce(' – ' || h.note, ''), h.montant, 0::numeric, null, null
    from hav h
  union all
  select 'BQ', h.date_operation, 'REL-' || left(h.id::text, 8), (select compte from pc where cle = 'tresorerie:helloasso'), (select libelle from pc where cle = 'tresorerie:helloasso'),
         'Versement HelloAsso (relevé)' || coalesce(' – ' || h.note, ''), 0::numeric, h.montant, null, null
    from hav h
  order by 2, 3, 7 desc, 4;
end $function$;

-- Soldes des comptes de trésorerie à une date (cumul depuis l'origine) : banque, caisse, chèques à encaisser, HelloAsso, prêts
create or replace function public._treso_position(p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (tresorerie) appelée par finances_tableau, rapport_ag, releve_detail (voit_finances contrôlé par _export_comptable_brut)
declare r jsonb;
begin
  select jsonb_build_object(
    'au', p_fin,
    'banque', coalesce(sum(debit - credit) filter (where compte = (select compte from plan_comptable where cle = 'tresorerie:banque')), 0),
    'caisse', coalesce(sum(debit - credit) filter (where compte = (select compte from plan_comptable where cle = 'tresorerie:especes')), 0),
    'cheques', coalesce(sum(debit - credit) filter (where compte = (select compte from plan_comptable where cle = 'tresorerie:cheque')), 0),
    'helloasso', coalesce(sum(debit - credit) filter (where compte = (select compte from plan_comptable where cle = 'tresorerie:helloasso')), 0),
    'prets_en_cours', coalesce(sum(debit - credit) filter (where compte = (select compte from plan_comptable where cle = 'avenir:pret')), 0))
    into r from _export_comptable_brut('2000-01-01', p_fin);
  return r;
end $$;

-- ---------------------------------------------------------------- 6. Dépôts : les remboursements du prêt en espèces ou par chèque
CREATE OR REPLACE FUNCTION public.enregistrer_depot(p_ids uuid[], p_date date, p_montant_compte numeric, p_reference text DEFAULT NULL::text, p_banque text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (fin1) qui encaisse dépose ses propres espèces et chèques ; le reste (et les dépenses en espèces) : trésorerie et présidence
-- (tresorerie) + remboursements du prêt du Fonds d'avenir reçus en espèces ou par chèque (trésorerie et présidence seulement)
declare d uuid; enc numeric; sorties numeric; att numeric; moy text; n int; nb_enc int; tout boolean := voit_finances();
begin
  if not (tout or est_tresorerie()) then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  if not tout then
    if exists (select 1 from paiements where id = any(p_ids) and depose_en_banque_le is null and encaisse_par is distinct from auth.uid()) then
      raise exception 'Vous déposez seulement les espèces et les chèques que vous avez encaissés vous-même.'; end if;
    if exists (select 1 from depenses where id = any(p_ids)) then
      raise exception 'Les dépenses en espèces se déduisent par la trésorière.'; end if;
    if exists (select 1 from remboursements_avenir where id = any(p_ids)) then
      raise exception 'Les remboursements du Fonds d’avenir se déposent par la trésorière.'; end if;
  end if;
  select coalesce(sum(montant), 0), min(moyen), count(distinct moyen), count(*) into enc, moy, n, nb_enc from (
    select montant, moyen::text moyen from paiements
     where id = any(p_ids) and depose_en_banque_le is null and sens = 'encaissement' and moyen in ('especes','cheque')
    union all
    select montant, moyen from remboursements_avenir
     where id = any(p_ids) and depose_en_banque_le is null and depot_id is null and moyen in ('especes','cheque')) x;
  if nb_enc = 0 then raise exception 'Aucun paiement à déposer dans cette sélection.'; end if;
  if n > 1 then raise exception 'Déposez les espèces et les chèques séparément (un bordereau chacun).'; end if;
  sorties := 0;
  if moy = 'especes' then
    sorties := coalesce((select sum(montant) from paiements where id = any(p_ids) and depose_en_banque_le is null
                           and sens = 'remboursement' and moyen = 'especes'), 0)
             + coalesce((select sum(montant) from depenses where id = any(p_ids) and depot_id is null and moyen = 'especes'
                           and valide_le is not null and annule_le is null), 0);
  end if;
  att := enc - sorties;
  if att <= 0 then raise exception 'Les sorties d''espèces dépassent les encaissements sélectionnés : rien à déposer.'; end if;
  if p_date is not null and p_date < greatest(
       (select max((created_at at time zone 'Europe/Paris')::date) from paiements where id = any(p_ids) and depose_en_banque_le is null),
       (select max(date_paiement) from remboursements_avenir where id = any(p_ids) and depose_en_banque_le is null)) then
    raise exception 'La date du dépôt est antérieure à un reçu sélectionné.';
  end if;
  insert into depots (date_depot, moyen, montant_attendu, montant_compte, reference, banque, note)
  values (coalesce(p_date, current_date), moy, att, coalesce(p_montant_compte, att), p_reference, p_banque, p_note)
  returning id into d;
  update paiements set depose_en_banque_le = coalesce(p_date, current_date), depot_id = d
   where id = any(p_ids) and depose_en_banque_le is null
     and ((sens = 'encaissement' and moyen::text = moy) or (moy = 'especes' and sens = 'remboursement' and moyen = 'especes'));
  update remboursements_avenir set depose_en_banque_le = coalesce(p_date, current_date), depot_id = d
   where id = any(p_ids) and depose_en_banque_le is null and depot_id is null and moyen = moy;
  if moy = 'especes' then
    update depenses set depot_id = d where id = any(p_ids) and depot_id is null and moyen = 'especes' and valide_le is not null and annule_le is null;
  end if;
  return d;
end $function$;

create or replace function public.remboursements_avenir_a_deposer() returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  -- (tresorerie) espèces et chèques reçus en remboursement d'un prêt, pas encore déposés (sans nom : quittance et dossier)
  select jsonb_build_object('id', r.id, 'quittance', r.numero_quittance, 'dossier', d.numero, 'montant', r.montant, 'moyen', r.moyen,
           'date_paiement', r.date_paiement, 'encaisse_par', r.encaisse_par)
    from remboursements_avenir r join dossiers_avenir d on d.id = r.dossier_id
   where voit_finances() and r.depose_en_banque_le is null and r.depot_id is null and r.moyen in ('especes','cheque')
   order by r.date_paiement, r.created_at;
$$;

-- ---------------------------------------------------------------- 7. Tableau de bord et fonds : mêmes chiffres partout
CREATE OR REPLACE FUNCTION public.finances_tableau(p_debut date, p_fin date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (fin1) voit_finances() seulement (le gouvernement : finances_agregats)
-- (tresorerie) + remboursements du prêt à déposer ; Fonds d'avenir (prêté, rendu, abandonné, encours, engagé) ; position de
-- trésorerie (soldes comptables) ; ce qui attend un accord ; paiements en ligne à suivre ; tarifs des Réglages (plus 30 / 10
-- écrits en dur) ; l'abandon de créance (654) compte dans le résultat, comme au rapport AG.
declare res jsonb; av jsonb := _avenir_calcul(); perte numeric;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  select coalesce(sum(_prete_avenir(d.id) - _rembourse_avenir(d.id)), 0) into perte from dossiers_avenir d
   where d.statut = 'abandonne' and d.clos_le is not null and (d.clos_le at time zone 'Europe/Paris')::date between p_debut and p_fin;
  with p as (select *, case when sens = 'encaissement' then montant else -montant end as net,
                    (created_at at time zone 'Europe/Paris')::date as jour from paiements),
       pp as (select * from p where jour between p_debut and p_fin),
       d as (select * from depenses where valide_le is not null and annule_le is null and date_depense between p_debut and p_fin),
       ed as (select coalesce(sum(ecart), 0) e from depots where date_depot between p_debut and p_fin),
       ra as (select * from remboursements_avenir where depose_en_banque_le is null and depot_id is null and moyen in ('especes','cheque'))
  select jsonb_build_object(
    'periode', jsonb_build_object('debut', p_debut, 'fin', p_fin),
    'recettes', coalesce((select sum(montant) from pp where sens = 'encaissement'), 0),
    'remboursements', coalesce((select sum(montant) from pp where sens = 'remboursement'), 0),
    'recettes_nettes', coalesce((select sum(net) from pp), 0),
    'depenses', coalesce((select sum(montant) from d), 0),
    'resultat', coalesce((select sum(net) from pp), 0) - coalesce((select sum(montant) from d), 0) + (select e from ed) - perte,
    'pertes_avenir', perte,
    'nb_recus', (select count(*) from pp where sens = 'encaissement'),
    'par_objet', coalesce((select jsonb_object_agg(objet, s) from (select objet::text objet, sum(net) s from pp group by 1) z), '{}'),
    'par_moyen', coalesce((select jsonb_object_agg(moyen, s) from (select moyen::text moyen, sum(net) s from pp group by 1) z), '{}'),
    'recettes_par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id, 'sans_pole'), s) from (select pole_id, sum(net) s from pp group by 1) z), '{}'),
    'depenses_par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id, 'sans_pole'), s) from (select pole_id, sum(montant) s from d group by 1) z), '{}'),
    'depenses_par_categorie', coalesce((select jsonb_object_agg(categorie, s) from (select categorie, sum(montant) s from d group by 1) z), '{}'),
    'par_mois', coalesce((select jsonb_agg(jsonb_build_object('mois', m, 'recettes', r, 'depenses', dd) order by m) from (
        select to_char(g, 'YYYY-MM') m,
               coalesce((select sum(net) from pp where to_char(jour, 'YYYY-MM') = to_char(g, 'YYYY-MM')), 0) r,
               coalesce((select sum(montant) from d where to_char(date_depense, 'YYYY-MM') = to_char(g, 'YYYY-MM')), 0) dd
          from generate_series(date_trunc('month', p_debut::timestamp), date_trunc('month', p_fin::timestamp), interval '1 month') g) z), '[]'),
    'a_deposer', jsonb_build_object(
        'especes', coalesce((select sum(net) from p where moyen = 'especes' and depose_en_banque_le is null), 0)
                 - coalesce((select sum(montant) from depenses where moyen = 'especes' and depot_id is null and valide_le is not null and annule_le is null), 0)
                 + coalesce((select sum(montant) from ra where moyen = 'especes'), 0),
        'cheques', coalesce((select sum(montant) from p where moyen = 'cheque' and sens = 'encaissement' and depose_en_banque_le is null), 0)
                 + coalesce((select sum(montant) from ra where moyen = 'cheque'), 0),
        'remboursements_avenir', coalesce((select sum(montant) from ra), 0),
        'plus_ancien', (select min(j) from (
            select min(jour) j from p where moyen in ('especes','cheque') and sens = 'encaissement' and depose_en_banque_le is null
            union all select min(date_paiement) from ra) z)),
    'depenses_a_valider', (select count(*) from depenses where valide_le is null and annule_le is null),
    'a_valider', jsonb_build_object(
        'depenses', (select count(*) from depenses where valide_le is null and annule_le is null),
        'depenses_montant', coalesce((select sum(montant) from depenses where valide_le is null and annule_le is null), 0),
        'remboursements', (select count(*) from remboursements_attente where statut = 'a_decider'),
        'versements_avenir', (select count(*) from versements_avenir where valide_le is null and annule_le is null),
        'versements_avenir_montant', coalesce((select sum(montant) from versements_avenir where valide_le is null and annule_le is null), 0)),
    'ecarts', jsonb_build_object(
        'depots', (select e from ed),
        'clotures', coalesce((select sum(ecart) from clotures where jour between p_debut and p_fin), 0)),
    'fonds_avenir', jsonb_build_object(
        'prete_periode', coalesce((select sum(montant) from versements_avenir where part = 'pret' and valide_le is not null
                                     and (valide_le at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
        'aide_periode', coalesce((select sum(montant) from versements_avenir where part = 'aide' and valide_le is not null
                                    and (valide_le at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
        'rembourse_periode', coalesce((select sum(montant) from remboursements_avenir where date_paiement between p_debut and p_fin), 0),
        'abandonne_periode', perte,
        'encours', av->'encours_prete', 'engage', av->'engage', 'disponible', av->'disponible', 'plafond', av->'plafond'),
    'tresorerie', _treso_position(p_fin),
    'en_ligne', jsonb_build_object(
        'en_attente', (select count(*) from paiements_en_ligne where statut = 'en_attente' and created_at < now() - interval '30 minutes'),
        'doubles_a_traiter', (select count(*) from paiements_en_ligne where double_de is not null and double_traite_le is null)),
    'releve', (select jsonb_build_object('date_fin', max(date_fin), 'importe_le', max(importe_le)) from releves_bancaires),
    'adhesion', jsonb_build_object(
        'cartes_actives', (select count(*) from profils where carte_valide(id)),
        'cotisants_a_jour', (select count(*) from profils where formule in ('cotisant','senior') and cotisation_a_jour_jusquau >= current_date),
        'cotisants_en_retard', (select count(*) from profils where formule in ('cotisant','senior') and carte_valide(id)
                                  and cotisation_a_jour_jusquau is not null and cotisation_a_jour_jusquau < current_date),
        'cotisations_mensuelles_attendues', coalesce((select sum(case formule when 'senior' then coalesce(_tarif_eur('cotisation_senior'), 10)
                                                                         else coalesce(_tarif_eur('cotisation_mensuelle'), 30) end) from profils
             where formule in ('cotisant','senior') and carte_valide(id)), 0))
  ) into res;
  return res;
end $function$;

CREATE OR REPLACE FUNCTION public.etat_fonds(p_debut date, p_fin date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (fin1) voit_finances() seulement
-- (tresorerie) + le Fonds d'avenir (dons affectés, prêté en cours, engagé) : « disponible_aujourdhui » est LE MÊME nombre que
-- le « Disponible pour des projets » de l'écran Fonds d'avenir (_avenir_calcul), au jour d'aujourd'hui.
declare av jsonb;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  av := _avenir_calcul();
  -- un seul « disponible » : celui d'aujourd'hui, prêts en cours et accords du Fonds d'avenir déduits (le calcul d'avant ces
  -- déductions reste lisible sous « disponible_avant_fonds_avenir »)
  return (_etat_fonds(p_debut, p_fin) - 'disponible') || jsonb_build_object(
    'disponible_avant_fonds_avenir', _etat_fonds(p_debut, p_fin)->'disponible',
    'avenir', jsonb_build_object('dons', av->'dons_avenir', 'encours_prete', av->'encours_prete', 'engage', av->'engage',
                                 'abandonne', av->'abandonne', 'plafond', av->'plafond', 'plafond_pct', av->'plafond_pct'),
    'disponible_aujourdhui', av->'disponible');
end $function$;

-- ---------------------------------------------------------------- 8. Rapport AG : les fonds, la trésorerie, les engagements
CREATE OR REPLACE FUNCTION public.rapport_ag(p_debut date, p_fin date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (fin1) voit_finances() seulement (le gouvernement : finances_agregats)
-- (tresorerie) + fonds (solidarité et Fonds d'avenir : totaux, jamais de nom ni de ligne par dossier ; montants regroupés
-- quand moins de 3 dossiers), position de trésorerie au dernier jour, engagements (ce qui attend un accord, l'accordé non versé)
declare sol jsonb := _etat_fonds(p_debut, p_fin); av jsonb := _avenir_calcul(); nb_acc int; nb_fam int; masque boolean; tab jsonb; pos jsonb; cpt jsonb;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  select (select count(*) from depenses where (categorie = 'aides' or au_profit_famille) and valide_le is not null and annule_le is null and date_depense between p_debut and p_fin)
       + (select count(*) from cagnotte_sorties where statut in ('validee','payee') and (demande_le at time zone 'Europe/Paris')::date between p_debut and p_fin)
    into nb_fam;
  -- (tresorerie) moins de 3 dossiers ayant de l'argent en jeu (versé, remboursé, préparé, accordé non versé, prêt en cours) :
  -- TOUS les montants du Fonds d'avenir sont regroupés, à l'écran comme dans les données (prêts 2748, versements préparés,
  -- abandon 654, prêté et rendu sur la période) : « Fonds d'avenir : engagements et prêts — non détaillé »
  select count(*) into nb_acc from dossiers_avenir d
   where exists (select 1 from versements_avenir v where v.dossier_id = d.id and v.annule_le is null
                   and (v.valide_le is null or (v.valide_le at time zone 'Europe/Paris')::date <= p_fin))
      or exists (select 1 from remboursements_avenir r where r.dossier_id = d.id and r.date_paiement <= p_fin)
      or d.statut in ('contrat_a_signer','accorde','accorde_partiel','verse_partiel')
      or (d.decide_le is not null and (d.decide_le at time zone 'Europe/Paris')::date between p_debut and p_fin and coalesce(d.decision, '') in ('accorde','accorde_partiel'));
  masque := nb_acc between 1 and 2;
  tab := finances_tableau(p_debut, p_fin);
  pos := _treso_position(p_fin);
  cpt := coalesce((select jsonb_object_agg(compte || ' ' || libelle_compte, s) from (
        select compte, libelle_compte, sum(debit) - sum(credit) s from _export_comptable_brut(p_debut, p_fin) where compte like '6%' group by 1, 2) z), '{}');
  if masque then
    tab := tab - 'pertes_avenir' - 'fonds_avenir'
           || jsonb_build_object('a_valider', (tab->'a_valider') - 'versements_avenir' - 'versements_avenir_montant',
                                 'a_deposer', (tab->'a_deposer') - 'remboursements_avenir',
                                 'tresorerie', (tab->'tresorerie') - 'prets_en_cours' || jsonb_build_object('fonds_avenir_non_detaille', true));
    pos := pos - 'prets_en_cours' || jsonb_build_object('fonds_avenir_non_detaille', true);
    -- l'abandon de créance (654) rejoint la ligne des aides (657), sous un libellé qui le dit
    select coalesce(jsonb_object_agg(k, v), '{}') into cpt from (
      select case when k like '654000 %' or k like '657000 %' then '657000 Aides et secours versés (dont Fonds d’avenir, non détaillé)' else k end k, sum(v::numeric) v
        from jsonb_each_text(cpt) t(k, v) group by 1) z;
  end if;
  return tab || jsonb_build_object(
    'equilibre', (select jsonb_build_object('debit', coalesce(sum(debit), 0), 'credit', coalesce(sum(credit), 0)) from _export_comptable_brut(p_debut, p_fin)),
    'produits_par_compte', coalesce((select jsonb_object_agg(compte || ' ' || libelle_compte, s) from (
        select compte, libelle_compte, sum(credit) - sum(debit) s from _export_comptable_brut(p_debut, p_fin) where compte like '7%' group by 1, 2) z), '{}'),
    'charges_par_compte', cpt,
    'membres', jsonb_build_object(
        'inscrits', (select count(*) from profils where charte_signee_le is not null),
        'nouveaux_sur_periode', (select count(*) from profils where (charte_signee_le at time zone 'Europe/Paris')::date between p_debut and p_fin),
        'cartes_actives', (select count(*) from profils where carte_valide(id)),
        'cotisants', (select count(*) from profils where formule = 'cotisant' and carte_valide(id)),
        'seniors', (select count(*) from profils where formule = 'senior' and carte_valide(id))),
    'activites', jsonb_build_object(
        'nombre', (select count(*) from evenements where statut = 'publie' and (debut at time zone 'Europe/Paris')::date between p_debut and p_fin),
        'participants', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
                          where i.annulee_le is null and not i.essai /* v9_demo_inscriptions_essai */ and e.statut = 'publie' and (e.debut at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
        'presents', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
                          where i.pointe_le is not null and not i.essai /* v9_demo_inscriptions_essai */ and e.statut = 'publie' and (e.debut at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
        'par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id,'bureau'), n) from (select pole_id, count(*) n from evenements
                          where statut = 'publie' and (debut at time zone 'Europe/Paris')::date between p_debut and p_fin group by 1) z), '{}')),
    'demandes', coalesce((select jsonb_object_agg(coalesce(pole_id,'sans_pole'), jsonb_build_object('total', t, 'resolues', r)) from (
        select pole_id, count(*) t, count(*) filter (where statut in ('resolue','close')) r from demandes
         where (created_at at time zone 'Europe/Paris')::date between p_debut and p_fin group by 1) z), '{}'),
    -- (tresorerie)
    'fonds', jsonb_build_object(
        'solidarite', jsonb_build_object('part_pct', sol->'part_pct', 'reserve_pct', sol->'reserve_pct',
            'entrees_periode', sol->'entrees_periode', 'aides_periode', sol->'aides_periode', 'solde', sol->'solde',
            'reserve', sol->'reserve', 'disponible', sol->'disponible',
            'familles_aidees', case when nb_fam between 1 and 2 then null else nb_fam end, 'familles_aidees_masque', nb_fam between 1 and 2),
        'avenir', jsonb_build_object(
            'deposes', (select count(*) from dossiers_avenir where depose_le is not null and (depose_le at time zone 'Europe/Paris')::date between p_debut and p_fin),
            'decisions', coalesce((select jsonb_object_agg(k, n) from (select coalesce(decision, statut) k, count(*) n from dossiers_avenir
                            where decide_le is not null and (decide_le at time zone 'Europe/Paris')::date between p_debut and p_fin group by 1) t), '{}'),
            'accordes', (select count(*) from dossiers_avenir d where d.decide_le is not null and (d.decide_le at time zone 'Europe/Paris')::date between p_debut and p_fin
                           and coalesce(d.decision, '') in ('accorde','accorde_partiel')),
            'dossiers_avec_montants', nb_acc,
            'montants_masques', masque,
            'aide_versee', case when masque then null else (select coalesce(sum(v.montant), 0) from versements_avenir v where v.part = 'aide' and v.valide_le is not null
                              and (v.valide_le at time zone 'Europe/Paris')::date between p_debut and p_fin) end,
            'pret_verse', case when masque then null else (select coalesce(sum(v.montant), 0) from versements_avenir v where v.part = 'pret' and v.valide_le is not null
                              and (v.valide_le at time zone 'Europe/Paris')::date between p_debut and p_fin) end,
            'rembourse', case when masque then null else (select coalesce(sum(r.montant), 0) from remboursements_avenir r where r.date_paiement between p_debut and p_fin) end,
            'abandons', case when masque then null else (select count(*) from dossiers_avenir where statut = 'abandonne' and clos_le is not null and (clos_le at time zone 'Europe/Paris')::date between p_debut and p_fin) end,
            'deports', (select count(*) from votes_avenir v join dossiers_avenir d on d.id = v.dossier_id where v.deport and d.decide_le is not null
                          and (d.decide_le at time zone 'Europe/Paris')::date between p_debut and p_fin),
            'dirigeants', (select count(*) from dossiers_avenir d where d.decide_le is not null and (d.decide_le at time zone 'Europe/Paris')::date between p_debut and p_fin
                             and coalesce(d.decision, '') in ('accorde','accorde_partiel') and _avenir_est_dirigeant(d.profil_id)),
            'encours_aujourdhui', case when masque then null else av->'encours_prete' end, 'disponible_aujourdhui', av->'disponible',
            'dons_affectes', av->'dons_avenir')),
    'tresorerie', pos,
    'engagements', jsonb_build_object(
        'au', current_date,
        'depenses_en_attente', jsonb_build_object('nombre', (select count(*) from depenses where valide_le is null and annule_le is null),
                                                  'total', coalesce((select sum(montant) from depenses where valide_le is null and annule_le is null), 0)),
        'remboursements_en_attente', jsonb_build_object('nombre', (select count(*) from remboursements_attente where statut = 'a_decider'),
                                                        'total', coalesce((select sum(montant) from remboursements_attente where statut = 'a_decider'), 0)),
        'versements_prepares', case when masque then null else jsonb_build_object('nombre', (select count(*) from versements_avenir where valide_le is null and annule_le is null),
                                                  'total', coalesce((select sum(montant) from versements_avenir where valide_le is null and annule_le is null), 0)) end,
        'avenir_accorde_non_verse', case when masque then null else av->'engage' end,
        'fonds_avenir_non_detaille', masque,
        'sorties_cagnotte_en_attente', jsonb_build_object('nombre', (select count(*) from cagnotte_sorties where statut = 'a_valider'),
                                                          'total', coalesce((select sum(montant) from cagnotte_sorties where statut = 'a_valider'), 0))));
end $function$;

-- ---------------------------------------------------------------- 9. Ma journée : qui doit faire quoi avec l'argent
CREATE OR REPLACE FUNCTION public.mes_a_traiter()
 RETURNS TABLE(type text, titre text, pole_id text, depuis timestamp with time zone, en_retard boolean, qui text, url text, bouton text, personne_id uuid, profil_id uuid, prenom text, pour_prenom text, demande_id uuid, urgente boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- (tresorerie) « Instruire » : seulement à qui conduit les étapes ; « Voter » : seulement après « audition tenue », jamais à un
  -- membre déporté ; argent à valider (dépenses, remboursements, versements du Fonds), dépôts en retard, paiements en ligne.
  with moi as (
    select p.id, p.fonction_bureau, est_gouvernement() as gouv, est_secretariat() as secr, _est_commission() as comm, _est_permanence() as perm,
           _place_argent(p.id) as pl, _avenir_pilote() as pilote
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
     where moi.comm and moi.pilote and a.statut = 'depose' and a.profil_id <> moi.id and _avenir_motif_deport(a.id, moi.id) is null /* (avenir_documents) */
    union all
    select 'avenir_vote', 'Vote attendu : dossier ' || coalesce(a.numero, ''), null::text, a.updated_at, false,
           'Commission', '/admin#avenir', 'Voter', null::uuid, null::uuid, false
      from dossiers_avenir a cross join moi
     where moi.comm and a.statut in ('instruction','audition','deliberation','reporte') and a.profil_id <> moi.id and _avenir_motif_deport(a.id, moi.id) is null /* (avenir_documents) */
       and a.audition_tenue_le is not null   -- (tresorerie) le vote s'ouvre à « audition tenue », pas à l'heure prévue
       and not exists (select 1 from votes_avenir v where v.dossier_id = a.id and v.votant = moi.id)
    union all
    -- (tresorerie) argent qui attend MON accord : dépenses, remboursements de reçus, versements du Fonds d'avenir
    select 'argent_a_valider', 'Dépense à valider : ' || left(de.libelle, 80) || ' (' || replace(to_char(de.montant, 'FM999999990.00'), '.', ',') || ' €)',
           'finances', de.created_at, de.created_at < now() - interval '2 days',
           case when de.double_accord then 'Deux accords : présidence et trésorerie' else 'Un accord suffit' end,
           '/admin#finances/depenses/a_valider', 'Voir et accorder', null::uuid, null::uuid, false
      from depenses de cross join moi
     where moi.pl is not null and de.valide_le is null and de.annule_le is null and de.saisi_par is distinct from moi.id
       and (not de.double_accord or (moi.pl = 'presidence' and de.accord_presidence is null) or (moi.pl = 'tresorerie' and de.accord_tresorerie is null))
    union all
    select 'argent_a_valider', 'Remboursement à accorder : ' || replace(to_char(ra.montant, 'FM999999990.00'), '.', ',') || ' €', 'finances', ra.propose_le,
           ra.propose_le < now() - interval '2 days', 'Deux accords : présidence et trésorerie', '/admin#finances/registre', 'Voir et accorder',
           null::uuid, null::uuid, false
      from remboursements_attente ra cross join moi
     where moi.pl is not null and ra.statut = 'a_decider' and ra.propose_par is distinct from moi.id
       and ((moi.pl = 'presidence' and ra.accord_presidence is null) or (moi.pl = 'tresorerie' and ra.accord_tresorerie is null))
    union all
    -- (tresorerie, 6e passage avenir) un versement qui ne pourra jamais être validé (décision à confirmer, préparé sans contrat
    -- contresigné, référence supposée) n'est pas proposé « à valider » : il est proposé « à annuler », et le lien ouvre le dossier
    select 'argent_a_valider',
           case when x.a_annuler then 'Versement du Fonds d’avenir à annuler : ' else 'Versement du Fonds d’avenir à valider : ' end
             || coalesce(da.numero, '') || ' (' || replace(to_char(v.montant, 'FM999999990.00'), '.', ',') || ' €)',
           'finances', v.prepare_le, v.prepare_le < now() - interval '2 days',
           case when x.a_annuler then 'Préparé par ' || coalesce(nom_affiche(v.prepare_par), 'la trésorerie') || ' sans contrat signé ni facture reçue : à annuler, puis à préparer de nouveau après la signature'
                else 'Préparé par ' || coalesce(nom_affiche(v.prepare_par), 'la trésorerie') end,
           '/admin#avenir/' || da.id, case when x.a_annuler then 'Ouvrir et annuler' else 'Vérifier la facture et valider' end, null::uuid, null::uuid, false
      from versements_avenir v join dossiers_avenir da on da.id = v.dossier_id cross join moi
      cross join lateral (select da.decision_a_confirmer or _avenir_reference_douteuse(v.reference)
                                 or not exists (select 1 from avenir_contrats c where c.dossier_id = v.dossier_id and c.annule_le is null
                                                  and c.contresigne_le is not null and c.contresigne_le <= v.prepare_le) as a_annuler) x
     where moi.pl is not null and v.valide_le is null and v.annule_le is null and v.prepare_par <> moi.id and _place_argent(v.prepare_par) is distinct from moi.pl
       and da.profil_id <> moi.id and _avenir_motif_deport(da.id, moi.id) is null
    union all
    -- (tresorerie) espèces et chèques pas déposés depuis plus de 7 jours (les miens ; tous pour la trésorerie)
    select 'especes_a_deposer', 'Espèces et chèques à déposer depuis plus de 7 jours : ' || count(*) || ' reçu(s), '
             || replace(to_char(sum(x.montant), 'FM999999990.00'), '.', ',') || ' €',
           'finances', min(x.created_at), true, case when moi.pl = 'tresorerie' then 'Toutes les caisses' else 'Votre caisse' end,
           '/admin#finances/depots', 'Préparer le dépôt', null::uuid, null::uuid, false
      from paiements x cross join moi
     where x.sens = 'encaissement' and x.moyen in ('especes','cheque') and x.depose_en_banque_le is null
       and (x.created_at at time zone 'Europe/Paris')::date < (now() at time zone 'Europe/Paris')::date - 7
       and (x.encaisse_par = moi.id or moi.pl = 'tresorerie')
     group by moi.pl
    union all
    -- (tresorerie) paiement en ligne arrivé en double, et paiements en ligne pas aboutis (trésorerie)
    select 'paiement_double', 'Payé deux fois : reçu ' || coalesce(e.numero_recu, '') || ' (déjà ' || e.double_de || ')', 'finances', e.paye_le,
           e.paye_le < now() - interval '3 days', 'À rembourser ou à garder en avoir', '/admin#finances/helloasso', 'Traiter',
           null::uuid, null::uuid, false
      from paiements_en_ligne e cross join moi
     where moi.pl = 'tresorerie' and e.double_de is not null and e.double_traite_le is null
    union all
    select 'paiements_en_ligne', 'Paiements en ligne commencés, pas confirmés : ' || count(*), 'finances', min(e.created_at), false,
           'À vérifier, à relancer dans l’espace', '/admin#finances/helloasso', 'Voir', null::uuid, null::uuid, false
      from paiements_en_ligne e cross join moi
     where moi.pl = 'tresorerie' and e.statut = 'en_attente' and e.created_at < now() - interval '2 days' and e.created_at > now() - interval '60 days'
       and e.relance_le is null
     group by moi.pl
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
$function$;

-- ---------------------------------------------------------------- 13. Effacement après abandon d'une dette
CREATE OR REPLACE FUNCTION public.effacer_compte(p_profil uuid, p_motif text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  -- (tresorerie) une dette ABANDONNÉE par le bureau ne bloque plus l'effacement (l'abandon est au journal et en comptabilité)
  if exists(select 1 from dossiers_avenir d where d.profil_id = p_profil and d.statut <> 'abandonne' and _prete_avenir(d.id) - _rembourse_avenir(d.id) > 0) then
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

-- ---------------------------------------------------------------- 13 bis. Clôture de caisse : les remboursements du prêt en espèces
CREATE OR REPLACE FUNCTION public.cloturer_caisse(p_compte numeric, p_jour date DEFAULT CURRENT_DATE, p_personne uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (fin1) sa propre caisse ; celle d'un autre : trésorerie et présidence
-- (tresorerie) + remboursements du prêt du Fonds d'avenir reçus en espèces ce jour-là par cette personne (plus de faux écart)
declare qui uuid := coalesce(p_personne, auth.uid()); att numeric; c clotures;
begin
  if auth.uid() is null or not (qui = auth.uid() or voit_finances()) then raise exception 'Réservé à la trésorerie'; end if;
  select coalesce(sum(case when sens = 'encaissement' then montant else -montant end), 0) into att
    from paiements where encaisse_par = qui and moyen = 'especes' and (created_at at time zone 'Europe/Paris')::date = p_jour;
  att := att + coalesce((select sum(montant) from remboursements_avenir where encaisse_par = qui and moyen = 'especes' and date_paiement = p_jour), 0);
  insert into clotures (jour, personne_id, attendu, compte, note) values (p_jour, qui, att, p_compte, p_note) returning * into c;
  return jsonb_build_object('attendu', c.attendu, 'compte', c.compte, 'ecart', c.ecart);
end $function$;

CREATE OR REPLACE FUNCTION public.caisse_du_jour(p_jour date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare j date := coalesce(p_jour, (now() at time zone 'Europe/Paris')::date); tout boolean := voit_finances(); res jsonb;
        -- (tresorerie) remboursements du prêt du Fonds d'avenir reçus ce jour-là (espèces : dans la caisse, comme une recette)
        rav numeric; rav_esp numeric; rav_nb int;
begin
  if not (est_tresorerie() or tout) then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  select coalesce(sum(montant), 0), coalesce(sum(montant) filter (where moyen = 'especes' and depose_en_banque_le is null), 0), count(*)
    into rav, rav_esp, rav_nb from remboursements_avenir where date_paiement = j and (tout or encaisse_par = auth.uid());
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
    'especes', coalesce((select sum(case when sens = 'remboursement' then -montant else montant end) from p where moyen = 'especes' and depose_en_banque_le is null), 0) + rav_esp,
    'total', coalesce((select sum(case when sens = 'remboursement' then -montant else montant end) from p), 0) + rav,
    'prets_rembourses', jsonb_build_object('nb', rav_nb, 'total', rav, 'especes', rav_esp)
  ) into res;
  return res;
end $function$;

create or replace function public.remboursements_avenir_du_jour(p_jour date) returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  -- (tresorerie) pour la clôture de caisse : remboursements du prêt reçus en espèces ce jour-là, par personne (sans nom de dossier)
  select jsonb_build_object('encaisse_par', r.encaisse_par, 'nb', count(*), 'montant', sum(r.montant))
    from remboursements_avenir r
   where voit_finances() and r.moyen = 'especes' and r.date_paiement = p_jour
   group by r.encaisse_par;
$$;

-- ---------------------------------------------------------------- 10. Paiements en ligne commencés, pas aboutis ; payés deux fois
create or replace function public.paiements_en_ligne_a_suivre() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (tresorerie) trésorerie et présidence : paiements commencés sur le site et pas confirmés (plus de 30 min), et paiements
-- arrivés en double. Aucun e-mail ni téléphone rendu : on relance dans l'espace du membre.
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  return jsonb_build_object(
    'en_attente', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'le', e.created_at, 'objet', e.objet, 'montant', e.montant, 'echeances', e.echeances, 'statut', e.statut, 'anomalie', e.anomalie,
        'pour', coalesce(nom_affiche(e.profil_id), e.pour_libelle, e.donateur_nom, 'Personne sans compte'),
        'numero_membre', (select numero_membre from profils where id = e.profil_id),
        'paye_par', case when e.payeur_id is not null and e.payeur_id is distinct from e.profil_id then nom_affiche(e.payeur_id) end,
        'relancable', coalesce(e.payeur_id, e.profil_id) is not null, 'relances', e.relances, 'relance_le', e.relance_le,
        'regle_autrement', (select p.numero_recu from paiements p where e.profil_id is not null and p.profil_id = e.profil_id and p.objet = e.objet
                              and p.sens = 'encaissement' and p.moyen <> 'helloasso' and p.created_at >= e.created_at order by p.created_at limit 1))
        order by e.created_at desc)
      from (select * from paiements_en_ligne where statut in ('en_attente','anomalie') and created_at < now() - interval '30 minutes'
             order by created_at desc limit 300) e), '[]'::jsonb),
    'doubles', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'paye_le', e.paye_le, 'objet', e.objet, 'montant', e.montant, 'pour', coalesce(nom_affiche(e.profil_id), e.pour_libelle, '—'),
        'numero_recu', e.numero_recu, 'double_de', e.double_de, 'traite_le', e.double_traite_le, 'issue', e.double_issue, 'note', e.double_note,
        'traite_par', nom_affiche(e.double_traite_par)) order by (e.double_traite_le is null) desc, e.paye_le desc)
      from paiements_en_ligne e where e.double_de is not null), '[]'::jsonb));
end $$;

create or replace function public.relancer_paiement_en_ligne(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) une relance DANS L'ESPACE du membre (priorité 0 : jamais d'e-mail), texte fixe, une fois tous les 3 jours au plus
declare e paiements_en_ligne; dest uuid; lib text;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  select * into e from paiements_en_ligne where id = p_id for update;
  if e.id is null or e.statut not in ('en_attente','anomalie') then raise exception 'Ce paiement n’est plus en attente.'; end if;
  dest := coalesce(e.payeur_id, e.profil_id);
  if dest is null then raise exception 'Personne à prévenir dans l’application : ce paiement vient d’une personne sans compte (pas de relance par e-mail pour l’argent).'; end if;
  if e.relance_le is not null and e.relance_le > now() - interval '3 days' then
    raise exception 'Déjà relancé le % : attendez trois jours avant une nouvelle relance.', to_char(e.relance_le at time zone 'Europe/Paris', 'DD/MM/YYYY'); end if;
  lib := case e.objet when 'carte' then 'carte de membre' when 'cotisation_mensuelle' then 'cotisation' when 'cotisation_senior' then 'cotisation senior'
                      when 'don' then 'don' else 'paiement' end;
  perform notifier(array[dest], 'compte.paiement_en_ligne', 'Votre paiement en ligne n’est pas confirmé',
    'Votre paiement de ' || replace(to_char(e.montant, 'FM999990.00'), '.', ',') || ' € (' || lib || '), commencé le ' || to_char(e.created_at at time zone 'Europe/Paris', 'DD/MM/YYYY')
      || ', n’est pas confirmé. Si vous l’avez abandonné, vous pouvez le refaire dans votre espace ou régler auprès de la trésorerie. Si la somme a été prélevée, ne refaites rien : la trésorerie vérifie.',
    '/espace#paiements', 'paiement-en-ligne:relance:' || e.id || ':' || (e.relances + 1), 0::smallint, false);
  update paiements_en_ligne set relances = relances + 1, relance_le = now() where id = e.id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'paiement_en_ligne_relance', 'paiements_en_ligne', e.id::text, jsonb_build_object('relance', e.relances + 1));
end $$;

create or replace function public.classer_paiement_en_ligne(p_id uuid, p_motif text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) un paiement abandonné sort de la liste (« échoué ») ; s'il aboutit quand même plus tard, il est enregistré
-- normalement (l'argent est arrivé) et signalé s'il fait double.
declare mot text := nullif(left(btrim(coalesce(p_motif, '')), 200), '');
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  if mot is null or char_length(mot) < 5 then raise exception 'Écrivez pourquoi vous le classez (5 caractères au moins).'; end if;
  update paiements_en_ligne set statut = 'echoue', anomalie = left('Classé par la trésorerie : ' || mot, 300) where id = p_id and statut in ('en_attente','anomalie');
  if not found then raise exception 'Ce paiement n’est plus en attente.'; end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'paiement_en_ligne_classe', 'paiements_en_ligne', p_id::text, jsonb_build_object('motif', mot));
end $$;

create or replace function public.traiter_double_paiement(p_id uuid, p_issue text, p_note text default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) payé deux fois : « rembourse » (remboursement du reçu en ligne, règles habituelles : à partir du seuil, deux
-- accords) ou « avoir » (gardé, avec ce qui a été convenu avec le membre écrit dans la note). Rembourser aussi dans HelloAsso.
declare e paiements_en_ligne; pid uuid; res text; mot text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  select * into e from paiements_en_ligne where id = p_id for update;
  if e.id is null or e.double_de is null then raise exception 'Ce paiement n’est pas signalé en double.'; end if;
  if e.double_traite_le is not null then raise exception 'Déjà traité.'; end if;
  if p_issue = 'rembourse' then
    select id into pid from paiements where numero_recu = e.numero_recu;
    if pid is null then raise exception 'Reçu du paiement en ligne introuvable.'; end if;
    res := rembourser(pid, left('Payé deux fois (déjà réglé : ' || e.double_de || ')' || coalesce(' — ' || mot, ''), 200), null, null);
  elsif p_issue = 'avoir' then
    if mot is null or char_length(mot) < 10 then raise exception 'Écrivez ce qui a été convenu avec le membre (10 caractères au moins).'; end if;
    res := 'avoir';
  else raise exception 'Choisissez : rembourser ou garder en avoir.'; end if;
  update paiements_en_ligne set double_traite_le = now(), double_traite_par = auth.uid(), double_issue = p_issue, double_note = mot where id = e.id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'paiement_double_traite', 'paiements_en_ligne', e.id::text, jsonb_build_object('issue', p_issue, 'resultat', res));
  return res;
end $$;

-- ---------------------------------------------------------------- 11. Pointage du relevé bancaire (fichier CSV, rien de connecté)
-- Libellés de banque : numéros de compte, RIB et cartes masqués AVANT d'être enregistrés (aucun IBAN stocké)
create or replace function public._treso_masquer(t text) returns text
language sql stable set search_path = public, pg_temp as $$
  -- (tresorerie)
  select nullif(btrim(regexp_replace(regexp_replace(regexp_replace(
           (_coffre_masquer(left(coalesce(t, ''), 400), true)).texte,
           '[A-Za-z]{2}[0-9]{2}( ?[A-Za-z0-9]{4}){3,7}( ?[A-Za-z0-9]{1,4})?', '[n° de compte masqué]', 'g'),
           '[0-9]{4}([ -]?[0-9]{4}){3}', '[n° masqué]', 'g'),
           '[0-9]{13,}', '[n° masqué]', 'g')), '');
$$;

-- Texte normalisé pour comparer un libellé de banque : majuscules, sans accents, mots séparés par une espace
create or replace function public._treso_norm(t text) returns text
language sql immutable set search_path = public, pg_temp as $$
  -- (tresorerie)
  select nullif(btrim(regexp_replace(upper(translate(coalesce(t, ''),
           'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝŸŒÆ',
           'aaaaaaceeeeiiiinooooouuuuyyoaAAAAAACEEEEIIIINOOOOOUUUUYYOA')), '[^A-Z0-9]+', ' ', 'g')), '');
$$;

-- Une « identité » (nom, référence, n° de reçu, n° DK) se retrouve dans un libellé si TOUS ses mots y sont (dans n'importe
-- quel ordre). Une identité d'un seul mot doit être une vraie référence (5 caractères au moins, avec un chiffre).
create or replace function public._treso_ident_trouvee(p_libelle text, p_ident text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  -- (tresorerie)
  select case
    when p_ident is null or p_libelle is null then false
    when cardinality(string_to_array(p_ident, ' ')) = 1 and not (char_length(p_ident) >= 5 and p_ident ~ '[0-9]') then false
    else not exists (select 1 from unnest(string_to_array(p_ident, ' ')) w
                      where char_length(w) >= 2 and not (' ' || p_libelle || ' ') like ('% ' || w || ' %'))
         and exists (select 1 from unnest(string_to_array(p_ident, ' ')) w where char_length(w) >= 3)
  end;
$$;

-- Mouvements de la banque (512) tels que les comptes les voient : ce qu'une ligne de relevé peut pointer, avec leur nature
-- (don, remboursement, dépôt d'espèces ou de chèques…) et leurs identités (référence, n° de reçu, n° DK, nom du membre).
drop function if exists public._treso_mouvements(date,date);
create or replace function public._treso_mouvements(p_debut date, p_fin date)
returns table (genre text, id uuid, jour date, montant numeric, libelle text, reference text, nature text, refs text[], noms text[])
language sql stable security definer set search_path = public, pg_temp as $$
  -- (tresorerie) fonction interne (aucun accès direct) : même périmètre que le compte 512 de l'export comptable
  select 'paiement', p.id, (p.created_at at time zone 'Europe/Paris')::date, case when p.sens = 'encaissement' then p.montant else -p.montant end,
         case when p.sens = 'encaissement' then 'Reçu ' else 'Remboursement ' end || p.numero_recu || coalesce(' – ' || p.payeur_nom, ''), p.reference,
         case when p.sens = 'remboursement' then 'remboursement' when p.objet in ('don','cagnotte') then 'don' else 'recu' end,
         array_remove(array[_treso_norm(p.reference), _treso_norm(p.numero_recu)], null),
         array_remove(array[_treso_norm(pr.numero_membre), _treso_norm(split_part(btrim(pr.prenom), ' ', 1) || ' ' || pr.nom), _treso_norm(p.payeur_nom),
               _treso_norm(split_part(btrim(py.prenom), ' ', 1) || ' ' || py.nom)], null)
    from paiements p left join profils pr on pr.id = p.profil_id left join profils py on py.id = p.payeur_id
   where (p.moyen in ('virement','prelevement','carte_bancaire') or (p.moyen = 'cheque' and p.sens = 'remboursement'))
     and (p.created_at at time zone 'Europe/Paris')::date between p_debut and p_fin
  union all
  select 'depot', d.id, d.date_depot, d.montant_compte,
         'Dépôt ' || case d.moyen when 'especes' then 'd’espèces' else 'de chèques' end || coalesce(' – bordereau ' || d.reference, ''), d.reference,
         'depot_' || d.moyen, array_remove(array[_treso_norm(d.reference)], null), '{}'::text[]
    from depots d where d.date_depot between p_debut and p_fin
  union all
  select 'depense', de.id, de.date_depense, -de.montant, de.libelle || coalesce(' – ' || de.fournisseur, ''), de.reference,
         'depense', array_remove(array[_treso_norm(de.reference)], null), array_remove(array[_treso_norm(de.fournisseur)], null)
    from depenses de where de.valide_le is not null and de.annule_le is null and de.moyen <> 'especes' and de.date_depense between p_debut and p_fin
  union all
  select 'versement_avenir', v.id, (v.valide_le at time zone 'Europe/Paris')::date, -v.montant,
         'Fonds d’avenir ' || coalesce(d.numero, '') || ' – prêt versé à ' || v.prestataire, v.reference,
         'versement', array_remove(array[_treso_norm(v.reference), _treso_norm(v.numero)], null), array_remove(array[_treso_norm(v.prestataire)], null)
    from versements_avenir v join dossiers_avenir d on d.id = v.dossier_id
   where v.part = 'pret' and v.valide_le is not null and (v.valide_le at time zone 'Europe/Paris')::date between p_debut and p_fin
  union all
  select 'remboursement_avenir', r.id, r.date_paiement, r.montant, 'Fonds d’avenir ' || coalesce(d.numero, '') || ' – remboursement', r.numero_quittance,
         'remboursement', array_remove(array[_treso_norm(r.numero_quittance), _treso_norm(d.numero)], null), '{}'::text[]
    from remboursements_avenir r join dossiers_avenir d on d.id = r.dossier_id
   where coalesce(r.moyen, 'virement') not in ('especes','cheque') and r.date_paiement between p_debut and p_fin;
$$;

-- Ce que le libellé dit de la nature de l'opération (un don ne se pointe que sur un don, un remboursement sur un remboursement)
create or replace function public._treso_nature_ligne(p_libelle text) returns text
language sql immutable set search_path = public, pg_temp as $$
  -- (tresorerie)
  select case
    when (' ' || p_libelle || ' ') ~ ' (DON|DONS) ' then 'don'
    when (' ' || p_libelle || ' ') ~ ' (REMB|REMBT|REMBOURSEMENT|REMBOURS|PRET|AV Q) ' then 'remboursement'
    when (' ' || p_libelle || ' ') ~ ' (REMISE|DEPOT|VERSEMENT ESPECES) ' and (' ' || p_libelle || ' ') ~ ' (ESPECES|ESPECE|ESP) ' then 'depot_especes'
    when (' ' || p_libelle || ' ') ~ ' (REMISE|DEPOT) ' and (' ' || p_libelle || ' ') ~ ' (CHEQUES|CHEQUE|CHQ|CHQS) ' then 'depot_cheque'
  end;
$$;

create or replace function public.rapprocher_releve(p_releve uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) pointage d'office SEULEMENT quand l'opération est identifiée sans doute possible : montant exact, nature compatible
-- (un don sur un don, un remboursement sur un remboursement, une remise d'espèces sur un dépôt d'espèces) ET une seule écriture
-- dont la référence, le n° de reçu, le n° DK ou le nom du membre se retrouve dans le libellé (une remise d'espèces ou de chèques :
-- le seul dépôt de ce montant). Sinon : une PROPOSITION, que la trésorière confirme ou non. Chaque écriture n'est pointée qu'une fois.
declare l record; lib text; nat text; nb_id int; nb int; g text; i uuid; pg text; pi uuid; n int := 0;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  for l in select * from releve_lignes where releve_id = p_releve and pointe_id is null and nature is null order by date_operation, id loop
    lib := _treso_norm(l.libelle || ' ' || coalesce(l.reference, ''));
    nat := _treso_nature_ligne(lib);
    g := null; i := null; pg := null; pi := null;
    -- score : 2 = référence ou n° de reçu retrouvé ; 1 = nom du membre ou n° DK ; 0 = rien
    with c as (
      select m.*, case when exists (select 1 from unnest(m.refs) x where _treso_ident_trouvee(lib, x)) then 2
                       when exists (select 1 from unnest(m.noms) x where _treso_ident_trouvee(lib, x)) then 1 else 0 end score
        from _treso_mouvements(l.date_operation - 15, l.date_operation + 5) m
       where m.montant = l.montant
         and not exists (select 1 from releve_lignes x where x.pointe_type = m.genre and x.pointe_id = m.id)),
    c2 as (select * from c where (nat is null and (nature not in ('don','remboursement') or score > 0)) or nature = nat),
    top as (select max(score) s from c2)
    select count(*) filter (where c2.score = top.s and top.s > 0), count(*),
           (array_agg(genre order by score desc, abs(jour - l.date_operation), jour, id))[1],
           (array_agg(id order by score desc, abs(jour - l.date_operation), jour, id))[1],
           (array_agg(genre) filter (where c2.score = top.s and top.s > 0))[1], (array_agg(id) filter (where c2.score = top.s and top.s > 0))[1]
      into nb_id, nb, pg, pi, g, i from c2, top;
    if nb_id = 1 or (nb_id = 0 and nb = 1 and nat in ('depot_especes','depot_cheque')) then
      if nb_id = 0 then g := pg; i := pi; end if;
      update releve_lignes set pointe_type = g, pointe_id = i, pointe_auto = true, pointe_par = auth.uid(), pointe_le = now(),
             propose_type = null, propose_id = null where id = l.id;
      n := n + 1;
    elsif nb > 0 then
      update releve_lignes set propose_type = pg, propose_id = pi where id = l.id;
    else
      update releve_lignes set propose_type = null, propose_id = null where id = l.id;
    end if;
  end loop;
  return n;
end $$;

create or replace function public.importer_releve(p_fichier text, p_lignes jsonb, p_solde_final numeric default null, p_banque text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) le front lit le fichier CSV exporté de la banque et n'envoie que date, libellé, montant, référence ;
-- ici : libellés masqués (aucun numéro de compte), opérations déjà importées ignorées (deux exports qui se chevauchent), puis
-- pointage automatique. Rien n'est connecté à la banque.
declare rid uuid; l jsonb; jour date; mt numeric; lib text; ref text; v_cle text; base text; vu jsonb := '{}'::jsonb; k int;
        nb int := 0; dbl int := 0; dmin date; dmax date; emp text; auto int; deja releves_bancaires;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then raise exception 'Le fichier ne contient aucune opération lisible.'; end if;
  if jsonb_array_length(p_lignes) > 5000 then raise exception 'Trop de lignes (5 000 au plus) : exportez un mois à la fois.'; end if;
  select md5(string_agg(coalesce(x->>'date','') || '|' || coalesce(x->>'montant','') || '|' || coalesce(x->>'libelle',''), E'\n' order by o))
    into emp from jsonb_array_elements(p_lignes) with ordinality t(x, o);
  select * into deja from releves_bancaires where empreinte = emp;
  if deja.id is not null then raise exception 'Ce relevé est déjà importé (le %).', to_char(deja.importe_le at time zone 'Europe/Paris', 'DD/MM/YYYY'); end if;
  insert into releves_bancaires (fichier_nom, banque, empreinte, date_debut, date_fin, solde_final, importe_par)
  values (_treso_masquer(left(btrim(coalesce(p_fichier, '')), 120)), _treso_masquer(left(btrim(coalesce(p_banque, '')), 60)), emp, current_date, current_date,
          round(p_solde_final, 2), auth.uid())
  returning id into rid;
  for l in select * from jsonb_array_elements(p_lignes) loop
    begin
      jour := (l->>'date')::date;
      mt := round((l->>'montant')::numeric, 2);
    exception when others then raise exception 'Ligne illisible (date ou montant) : %', left(_treso_masquer(l::text), 120); end;
    if jour is null or mt is null then raise exception 'Ligne sans date ou sans montant.'; end if;
    if mt = 0 then continue; end if;
    if jour > current_date + 1 or jour < date '2020-01-01' then raise exception 'Date hors des limites : %', jour; end if;
    lib := coalesce(_treso_masquer(l->>'libelle'), 'Opération');
    ref := left(_treso_masquer(l->>'reference'), 80);
    -- deux opérations identiques le même jour dans un fichier sont gardées toutes les deux (rang dans le fichier)
    base := md5(jour::text || '|' || mt::text || '|' || upper(regexp_replace(lib, '\s+', ' ', 'g')));
    k := coalesce((vu->>base)::int, 0) + 1;
    vu := vu || jsonb_build_object(base, k);
    v_cle := base || ':' || k;
    insert into releve_lignes (releve_id, date_operation, libelle, reference, montant, cle)
    values (rid, jour, left(lib, 300), ref, mt, v_cle) on conflict (cle) do nothing;
    if found then nb := nb + 1; dmin := least(coalesce(dmin, jour), jour); dmax := greatest(coalesce(dmax, jour), jour);
    else dbl := dbl + 1; end if;
  end loop;
  if nb = 0 then raise exception 'Toutes les opérations de ce fichier sont déjà importées.'; end if;
  update releves_bancaires set date_debut = dmin, date_fin = dmax, nb_lignes = nb, nb_doublons = dbl where id = rid;
  auto := rapprocher_releve(rid);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'releve_importe', 'releves_bancaires', rid::text, jsonb_build_object('lignes', nb, 'doublons', dbl, 'pointees', auto));
  return jsonb_build_object('id', rid, 'lignes', nb, 'doublons', dbl, 'pointees', auto, 'du', dmin, 'au', dmax);
end $$;

create or replace function public.releves_liste() returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  -- (tresorerie)
  select jsonb_build_object('id', r.id, 'fichier', r.fichier_nom, 'banque', r.banque, 'du', r.date_debut, 'au', r.date_fin, 'solde_final', r.solde_final,
           'lignes', r.nb_lignes, 'doublons', r.nb_doublons, 'importe_le', r.importe_le, 'importe_par', nom_affiche(r.importe_par),
           'non_pointees', (select count(*) from releve_lignes l where l.releve_id = r.id and l.pointe_id is null and l.nature is null))
    from releves_bancaires r where voit_finances() order by r.date_fin desc, r.importe_le desc;
$$;

create or replace function public.releve_detail(p_releve uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (tresorerie) le rapprochement : lignes du relevé (pointées, classées, à voir), mouvements des comptes absents de tout relevé,
-- solde de la banque (lu sur le relevé) contre solde comptable du 512 à la même date, et l'écart qui reste à expliquer.
declare r releves_bancaires; pos jsonb; a numeric; b numeric; sb numeric; sc numeric;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  select * into r from releves_bancaires where id = p_releve;
  if r.id is null then raise exception 'Relevé introuvable.'; end if;
  pos := _treso_position(r.date_fin);
  sc := (pos->>'banque')::numeric;
  sb := r.solde_final;
  -- banque sans compta : lignes ni pointées ni passées en compta (un versement HelloAsso classé est passé en compta)
  select coalesce(sum(montant), 0) into a from releve_lignes where releve_id = r.id and pointe_id is null and nature is distinct from 'versement_helloasso';
  -- compta sans banque : mouvements de la période du relevé qu'AUCUN relevé ne pointe
  select coalesce(sum(m.montant), 0) into b from _treso_mouvements(r.date_debut, r.date_fin) m
   where not exists (select 1 from releve_lignes x where x.pointe_type = m.genre and x.pointe_id = m.id);
  return jsonb_build_object(
    'releve', jsonb_build_object('id', r.id, 'fichier', r.fichier_nom, 'banque', r.banque, 'du', r.date_debut, 'au', r.date_fin, 'solde_final', r.solde_final,
                                 'lignes', r.nb_lignes, 'doublons', r.nb_doublons, 'importe_le', r.importe_le, 'importe_par', nom_affiche(r.importe_par)),
    'lignes', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'date', l.date_operation, 'libelle', l.libelle, 'reference', l.reference,
                 'montant', l.montant, 'pointe_type', l.pointe_type, 'pointe_id', l.pointe_id, 'auto', l.pointe_auto, 'nature', l.nature, 'note', l.note,
                 'propose_type', l.propose_type, 'propose_id', l.propose_id,
                 'propose_libelle', (select m.libelle from _treso_mouvements(l.date_operation - 60, l.date_operation + 60) m
                                      where l.propose_id is not null and m.genre = l.propose_type and m.id = l.propose_id
                                        and not exists (select 1 from releve_lignes y where y.pointe_type = m.genre and y.pointe_id = m.id) limit 1),
                 'pointe_libelle', (select m.libelle from _treso_mouvements(l.date_operation - 400, l.date_operation + 400) m
                                     where m.genre = l.pointe_type and m.id = l.pointe_id limit 1))
               order by l.date_operation, l.montant, l.id) from releve_lignes l where l.releve_id = r.id), '[]'::jsonb),
    'compta_sans_banque', coalesce((select jsonb_agg(jsonb_build_object('genre', m.genre, 'id', m.id, 'date', m.jour, 'montant', m.montant,
                 'libelle', m.libelle, 'reference', m.reference) order by m.jour, m.montant)
               from _treso_mouvements(r.date_debut, r.date_fin) m
              where not exists (select 1 from releve_lignes x where x.pointe_type = m.genre and x.pointe_id = m.id)), '[]'::jsonb),
    'soldes', jsonb_build_object('banque', sb, 'comptable', sc, 'ecart', case when sb is not null then sb - sc end,
                                 'banque_sans_compta', a, 'compta_sans_banque', b,
                                 'ecart_restant', case when sb is not null then (sb - a) - (sc - b) end),
    'position', pos);
end $$;

create or replace function public.releve_candidats(p_ligne uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (tresorerie) pour pointer à la main : mouvements pas encore pointés, même montant d'abord, puis même sens (60 jours autour)
declare l releve_lignes;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  select * into l from releve_lignes where id = p_ligne;
  if l.id is null then raise exception 'Ligne introuvable.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('genre', m.genre, 'id', m.id, 'date', m.jour, 'montant', m.montant, 'libelle', m.libelle,
            'reference', m.reference, 'meme_montant', m.montant = l.montant) order by (m.montant = l.montant) desc, abs(m.jour - l.date_operation))
     from (select * from _treso_mouvements(l.date_operation - 60, l.date_operation + 15) x
            where sign(x.montant) = sign(l.montant)
              and not exists (select 1 from releve_lignes y where y.pointe_type = x.genre and y.pointe_id = x.id)
            order by (x.montant = l.montant) desc, abs(x.jour - l.date_operation) limit 25) m), '[]'::jsonb);
end $$;

create or replace function public.pointer_ligne_releve(p_ligne uuid, p_genre text, p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) pointage à la main : même montant exigé (sinon c'est un écart à expliquer, pas un pointage)
declare l releve_lignes; mt numeric;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  select * into l from releve_lignes where id = p_ligne for update;
  if l.id is null then raise exception 'Ligne introuvable.'; end if;
  select x.montant into mt from _treso_mouvements(l.date_operation - 400, l.date_operation + 400) x where x.genre = p_genre and x.id = p_id;
  if mt is null then raise exception 'Mouvement introuvable dans les comptes.'; end if;
  if mt <> l.montant then raise exception 'Montants différents (relevé %, comptes %) : ce n’est pas la même opération.', l.montant, mt; end if;
  if exists (select 1 from releve_lignes x where x.pointe_type = p_genre and x.pointe_id = p_id and x.id <> l.id) then
    raise exception 'Ce mouvement est déjà pointé sur une autre ligne de relevé.'; end if;
  update releve_lignes set pointe_type = p_genre, pointe_id = p_id, pointe_auto = false, pointe_par = auth.uid(), pointe_le = now(), nature = null,
         propose_type = null, propose_id = null
   where id = l.id;
end $$;

create or replace function public.depointer_ligne_releve(p_ligne uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie)
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  update releve_lignes set pointe_type = null, pointe_id = null, pointe_auto = false, pointe_par = null, pointe_le = null, nature = null, note = null
   where id = p_ligne;
  if not found then raise exception 'Ligne introuvable.'; end if;
end $$;

create or replace function public.classer_ligne_releve(p_ligne uuid, p_nature text, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) une ligne sans contrepartie : versement de HelloAsso (passé en compta 512 / 467), frais bancaires (à saisir en
-- dépense puis à pointer), autre (note obligatoire). p_nature null : la ligne redevient « à voir ».
declare l releve_lignes; mot text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  select * into l from releve_lignes where id = p_ligne for update;
  if l.id is null then raise exception 'Ligne introuvable.'; end if;
  if p_nature is not null and p_nature not in ('versement_helloasso','frais_bancaires','autre') then raise exception 'Classement inconnu.'; end if;
  if p_nature = 'versement_helloasso' and l.montant <= 0 then raise exception 'Un versement de HelloAsso est une entrée d’argent.'; end if;
  if p_nature = 'autre' and (mot is null or char_length(mot) < 5) then raise exception 'Expliquez cette opération (5 caractères au moins).'; end if;
  mot := _treso_masquer(mot);
  update releve_lignes set nature = p_nature, note = case when p_nature is null then null else mot end,
         pointe_type = null, pointe_id = null, pointe_auto = false, pointe_par = case when p_nature is null then null else auth.uid() end,
         pointe_le = case when p_nature is null then null else now() end
   where id = l.id;
end $$;

create or replace function public.supprimer_releve(p_releve uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie)
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  delete from releves_bancaires where id = p_releve;
  if not found then raise exception 'Relevé introuvable.'; end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'releve_supprime', 'releves_bancaires', p_releve::text, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------- 12. Cotisations : relance douce J+7 ; dépôts en retard
create or replace function public.tresorerie_quotidien(p_jour date default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
-- (tresorerie) chaque jour (pg_cron « dk-tresorerie », 9 h 23 UTC, jamais la nuit) :
--  • relance douce DANS L'ESPACE (priorité 0 : jamais d'e-mail), une seule fois par échéance, 7 jours après la date où la
--    cotisation n'est plus à jour ; texte fixe écrit par la maison (aucun texte généré) ;
--  • espèces ou chèques pas déposés depuis plus de 7 jours : la personne qui les a encaissés, et la trésorerie (une fois par semaine).
-- Réservée au serveur (tâche planifiée, service_role) : jamais appelée par un compte connecté. Le jour est celui du serveur ;
-- p_jour n'est lu que pour les essais lancés directement en base (postgres).
declare jour date := (now() at time zone 'Europe/Paris')::date; r record; nr int := 0; nd int := 0; sem text;
begin
  if auth.uid() is not null or coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') in ('authenticated','anon') then
    raise exception 'Tâche du serveur : elle ne se lance pas depuis un compte.'; end if;
  if p_jour is not null and session_user = 'postgres' and current_setting('role') = 'none' then jour := p_jour; end if;
  sem := to_char(jour, 'IYYY-IW');
  for r in select p.id, p.cotisation_a_jour_jusquau d from profils p
            where p.formule in ('cotisant','senior') and carte_valide(p.id) and p.efface_le is null and p.decede_le is null and p.sortie_le is null
              and p.cotisation_a_jour_jusquau is not null and p.cotisation_a_jour_jusquau <= jour - 7 and p.cotisation_a_jour_jusquau > jour - 40
              and not exists (select 1 from paiements_en_ligne e where e.profil_id = p.id and e.statut = 'en_attente' and e.created_at > now() - interval '3 days') loop
    nr := nr + notifier(array[r.id], 'compte.cotisation_relance', 'Votre cotisation mensuelle',
      'Votre cotisation était à régler le ' || to_char(r.d, 'DD/MM/YYYY') || '. Vous pouvez la régler dans votre espace (Mes paiements) ou auprès de la trésorerie. Si c’est déjà fait, merci, et ne tenez pas compte de ce message.',
      '/espace#paiements', 'cotisation:relance:' || r.id || ':' || r.d, 0::smallint, false);
  end loop;
  for r in select x.encaisse_par qui, count(*) n from paiements x
            where x.sens = 'encaissement' and x.moyen in ('especes','cheque') and x.depose_en_banque_le is null and x.encaisse_par is not null
              and (x.created_at at time zone 'Europe/Paris')::date < jour - 7
            group by x.encaisse_par loop
    nd := nd + notifier(array[r.qui], 'tresorerie.depot', 'Espèces ou chèques à déposer',
      r.n || ' reçu(s) en espèces ou par chèque attendent le dépôt en banque depuis plus de 7 jours.',
      '/admin#finances/depots', 'depot:' || r.qui || ':' || sem, 1::smallint, false);
  end loop;
  if exists (select 1 from paiements x where x.sens = 'encaissement' and x.moyen in ('especes','cheque') and x.depose_en_banque_le is null
               and (x.created_at at time zone 'Europe/Paris')::date < jour - 7)
     or exists (select 1 from remboursements_avenir r2 where r2.depose_en_banque_le is null and r2.depot_id is null and r2.moyen in ('especes','cheque') and r2.date_paiement < jour - 7) then
    nd := nd + notifier(array(select p.id from profils p where _place_argent(p.id) = 'tresorerie'), 'tresorerie.depot',
      'Dépôts en retard', 'Des espèces ou des chèques de la maison attendent le dépôt en banque depuis plus de 7 jours.',
      '/admin#finances/depots', 'depot:tresorerie:' || sem, 1::smallint, false);
  end if;
  return jsonb_build_object('jour', jour, 'relances_cotisation', nr, 'alertes_depot', nd);
end $$;

-- ---------------------------------------------------------------- 14. Dons manuels : les affecter au Fonds d'avenir
create or replace function public.dons_affectables_avenir() returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  -- (tresorerie) dons hors cagnotte et hors activité (un an) ; ceux de HelloAsso hors cagnotte vont d'office au fonds
  select jsonb_build_object('id', p.id, 'numero_recu', p.numero_recu, 'le', p.created_at, 'montant', p.montant, 'moyen', p.moyen,
           'donateur', coalesce(p.payeur_nom, '—'),
           'rembourse', coalesce((select sum(y.montant) from paiements y where y.origine_id = p.id and y.sens = 'remboursement'), 0),
           'affecte', exists (select 1 from avenir_dons a where a.paiement_id = p.id),
           'automatique', coalesce(p.reference, '') like 'HA-%')
    from paiements p
   where voit_finances() and p.objet = 'don' and p.sens = 'encaissement' and p.cagnotte_id is null and p.evenement_id is null
     and p.created_at > now() - interval '400 days'
   order by p.created_at desc
   limit 500;
$$;

-- ---------------------------------------------------------------- 15. Droits
do $$
declare s text;
begin
  foreach s in array array[
    'public.encaisser_lot(uuid,jsonb,moyen_paiement,text,text,uuid,boolean,boolean,uuid)',
    'public.remboursements_avenir_a_deposer()', 'public.remboursements_avenir_du_jour(date)', 'public.paiements_en_ligne_a_suivre()', 'public.relancer_paiement_en_ligne(uuid)',
    'public.classer_paiement_en_ligne(uuid,text)', 'public.traiter_double_paiement(uuid,text,text)', 'public.rapprocher_releve(uuid)',
    'public.importer_releve(text,jsonb,numeric,text)', 'public.releves_liste()', 'public.releve_detail(uuid)', 'public.releve_candidats(uuid)',
    'public.pointer_ligne_releve(uuid,text,uuid)', 'public.depointer_ligne_releve(uuid)', 'public.classer_ligne_releve(uuid,text,text)',
    'public.supprimer_releve(uuid)', 'public.dons_affectables_avenir()'] loop
    execute format('revoke all on function %s from public, anon', s);
    execute format('grant execute on function %s to authenticated, service_role', s);
  end loop;
  foreach s in array array[
    'public._treso_trg_lot()', 'public._treso_trg_versement_prepare()', 'public._treso_trg_remb_avenir()', 'public._treso_trg_double_en_ligne()',
    'public._treso_position(date)', 'public._treso_masquer(text)', 'public._treso_mouvements(date,date)', 'public._treso_norm(text)',
    'public._treso_ident_trouvee(text,text)', 'public._treso_nature_ligne(text)', 'public.tresorerie_quotidien(date)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', s);
    execute format('grant execute on function %s to service_role', s);
  end loop;
end $$;

-- ---------------------------------------------------------------- 16. Tâche de jour (pg_cron, seulement s'il existe)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dk-tresorerie';
    perform cron.schedule('dk-tresorerie', '23 9 * * *', $c$select public.tresorerie_quotidien()$c$);
  else
    raise notice 'tresorerie : pg_cron absent, tresorerie_quotidien() à lancer chaque jour à la main (select public.tresorerie_quotidien()).';
  end if;
end $$;

commit;
