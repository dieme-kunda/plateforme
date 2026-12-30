-- =====================================================================================================================
--  DIÉMÉ KUNDA : avenir_documents.sql — FONDS D'AVENIR, LE CIRCUIT COMPLET DE LA DEMANDE AU SOLDE (29/12/2026)
--  NON APPLIQUÉ EN PRODUCTION. Branche front : avenir-documents. Idempotent (rejouable), begin/commit, gardes md5 sur chaque
--  fonction remplacée (version d'avant OU déjà marquée « (avenir_documents) »).
--  Ordre : coffre_pieces.sql, adresse_postale.sql, referentiels.sql, PUIS CE LOT (il utilise _coffre_garde_libre et
--  _coffre_trg_texte_libre du coffre, et lit adresses_postales pour l'adresse de l'emprunteur dans le contrat).
--  Retour arrière : avenir_documents.retour_arriere.sql (fonctions d'avant à l'octet près ; les tables de preuve — contrats
--  signés, déclarations de liens, documents émis — sont GARDÉES, fermées).
--
--  Ce que le lot ajoute (cadre : acteurs/FONDS-AVENIR/00-CADRE.md ; décision du président du 29/12 sur la commission) :
--   1. COMMISSION RESTREINTE : présidence (président, vice-président) + trésorerie (trésorier, adjoint) + membres DÉSIGNÉS par la
--      présidence (table avenir_commission). Le gouvernement entier, le pôle Finances et la direction du Juridique ne lisent plus
--      les dossiers par défaut (constat P50 : 13 personnes lisaient).
--   2. DÉCLARATION DE LIENS signée par chaque membre de la commission, pour chaque dossier, avant de voter (avec engagement de
--      confidentialité). DÉPORT AUTOMATIQUE : demandeur, ACCOMPAGNANT du dossier, référent de la demande liée, même foyer,
--      conjoint, parent/enfant, frère/sœur, grands-parents/petits-enfants, oncles/tantes (réglage avenir_deport_oncles),
--      associé ou lien déclaré. Le déport est noté au PV.
--   3. DÉCISION : signée par la présidence ou la trésorerie seulement ; égalité des voix = report ; accord → « CONTRAT À SIGNER ».
--   4. CONTRAT (prêt à 0 % + charte d'engagement, ou charte seule pour une aide) : texte figé en base (version + empreinte
--      SHA-256), signé dans l'application par l'emprunteur (signature dessinée + mention de la somme en lettres et en chiffres
--      écrite par lui-même, vérifiée), puis contresigné par la présidence. AUCUN VERSEMENT avant les deux signatures
--      (contrôle en base par un déclencheur, quel que soit le chemin).
--   5. VERSEMENT au prestataire seulement (référence de facture ou devis obligatoire), double validation présidence +
--      trésorerie (inchangée), attestation numérotée, le bénéficiaire est prévenu dans son espace.
--   6. ÉCHÉANCIER daté dès que le prêt est entièrement versé ; quittance numérotée à chaque remboursement ; rappels J-5 et J+15
--      DANS L'ESPACE (priorité 0 : jamais d'e-mail), « en retard », appel à 1 mois, médiation à 3 mois, mise en demeure possible
--      à 6 mois (président, modèle relu par l'avocate) ; suspension / allongement sur demande, sans frais ; attestation de fin.
--   7. DOCUMENTS numérotés (avenir_documents) : décision, PV, déclaration de liens, contrat, attestations, quittances, rappels,
--      mise en demeure, attestation de fin. Le front les met en page (A4 à la charte, imprimable en PDF).
--   8. Champs « montant demandé », devis (référence, montant), lien demande ↔ dossier, critères et plafond montrés au demandeur.
--  9. Trésorerie : encours, rendu, taux de remboursement, retards ; écritures comptables proposées (6571 / 2748 / 512 / 654).
--  Vérification indépendante (29/12, VERIF-FONDS-AVENIR.md) : rappels réservés à la tâche de nuit (date du serveur), jamais de clôture
--  automatique ; verrou contre le double versement ; journal du fonds lu par la commission non déportée seulement ; « dossier
--  confidentiel » partout pour un déporté (fonctions, tâches, notifications) ; titulaires d'abord (un adjoint seulement si le
--  titulaire est absent ou déporté) ; une seule fonction pour fixer l'audition ; reprise des décisions d'avant le lot (« à confirmer »),
--  annulation d'un versement préparé ; PV figé sur la décision ; décision au-dessus du plafond de notifications ; rapport AG sans
--  totaux sous 3 dossiers.
--  FONCTIONS COMMUNES modifiées par petite greffe (texte d'origine vérifié, retour arrière exact) : mes_a_traiter (lignes du fonds),
--  _journal_ligne_visible (lignes du fonds), _notif_hors_plafond (avenir.decision). qui_fait_quoi.sql remplace aussi
--  _notif_hors_plafond : le passer AVANT ce lot (sinon sa garde refuse ; repasser ce lot ensuite).
--  Rien pour anon. Tables : RLS active et forcée, aucune règle (tout passe par des fonctions security definer, search_path fixé).
--  7e passage (30/12, VERIF-ETAPE2 F1/F2) :
--   - QUORUM : 3 votes valides AU MINIMUM, imposé par la base (_avenir_quorum() = greatest(3, réglage)) ; un réglage avenir_quorum
--     en dessous de 3 (ou non entier) est refusé par un déclencheur sur reglages, même pour l'administrateur.
--   - VOTES VALIDES : ceux des personnes membres de la commission AU MOMENT DE VOTER (votes_avenir.commission_au_vote, posé par
--     un déclencheur à chaque vote) ; retirer quelqu'un de la commission après son vote ne change plus le résultat. Votes d'avant
--     ce passage : composition de la commission au moment où il est appliqué.
--   - DÉSIGNATION de la commission : même règle de délégation que les signatures (_avenir_signataire) : le président ; la
--     vice-présidente seulement si le président est absent.
--   - CONDITION SUSPENSIVE : « il n'y a pas de condition » est refusé quand le texte de la décision en pose une ; lever OU écarter
--     une condition exige DEUX signataires différents, l'un pour la présidence, l'autre pour la trésorerie (proposition puis
--     contresignature, journalisées) : lever_conditions_avenir / ecarter_conditions_avenir puis contresigner_conditions_avenir.
--  RETOUR ARRIÈRE : toujours du DERNIER lot au premier (tresorerie, puis ce lot, puis qui_fait_quoi…), jamais un lot du milieu.
--  REJEU de qui_fait_quoi.sql après ce lot : il redéfinit _notif_hors_plafond ; il remet lui-même la greffe « avenir.decision »
--  quand ce lot est en place (version révisée de qui_fait_quoi.sql) ; sinon, repasser ce lot ensuite.
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text; def text;
begin
  for r in select * from (values
      ('public._est_commission()',                                                          'ac3d0192986bcb98311dec3d8f1f9784'),
      ('public._commission_avenir()',                                                       '549c6ab47ddd22fb5545a5a6ebb1d5a0'),
      ('public._notif_dossier_avenir()',                                                    'f2185e19628143124d12461fdf421790'),
      ('public.enregistrer_dossier_avenir(jsonb)',                                          '252f6a12f342ebe96276c20c9f621ac1'),
      ('public.deposer_dossier_avenir(uuid,boolean)',                                       '37247f8cc3a0fa110dc923df24cff054'),
      ('public.dossier_avenir_detail(uuid)',                                                'c1df65c7583848f147152dac0a89dfa4'),
      ('public.voter_avenir(uuid,boolean,jsonb,text,text)',                                 '826d71d7d8e63ca536aeb97b766d2bc1'),
      ('public.decider_avenir(uuid,text,numeric,numeric,text,text,integer,integer,text)',   '00b85b4325e7f49b5adb8c33b0ee0bf4'),
      ('public.changer_statut_avenir(uuid,text,text,timestamp with time zone,text)',        'f04dc978a66dbf9650d6d9f0526719ad'),
      ('public.preparer_versement_avenir(uuid,text,numeric,text,text)',                     '5d63f3173a8d7f7db0808fd423f11f9c'),
      ('public.valider_versement_avenir(uuid)',                                             '095ad8e588a92433e78afac8d2e20802'),
      ('public.rembourser_avenir(uuid,numeric,date,text)',                                  '64a02f13082577ca595d0245c9bf60d1'),
      ('public._blocage_inactif(uuid)',                                                     '1ca0d698df3ddc2cb383431395c050f7'),
      ('public.dossiers_avenir_commission()',                                               '862cbded8c504c6dbeabbb1de4a38082'),
      ('public.mes_dossiers_avenir()',                                                      'aa46089e441090bd77079991d2582402'),
      ('public.avenir_tableau()',                                                           'f522f2f53e988e79dee4a21bbc050dc2')) v(sig, avant) loop
    if to_regprocedure(r.sig) is null and r.sig = 'public.valider_versement_avenir(uuid)'
       and to_regprocedure('public.valider_versement_avenir(uuid,boolean)') is not null then
      continue;   -- déjà passé : la validation exige la facture vérifiée
    end if;
    if to_regprocedure(r.sig) is null and r.sig like 'public.decider_avenir(%'
       and to_regprocedure('public.decider_avenir(uuid,text,numeric,numeric,text,text,integer,integer,text,text,date)') is not null then
      continue;   -- déjà passé : la décision a pris ses conditions suspensives
    end if;
    if to_regprocedure(r.sig) is null then raise exception 'avenir_documents : % manque.', r.sig; end if;
    def := pg_get_functiondef(r.sig::regprocedure);
    h := md5(def);
    if h <> r.avant and position('(avenir_documents)' in def) = 0 then
      raise exception 'avenir_documents : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  -- fonctions communes greffées : version attendue (ou déjà greffée par ce lot)
  for r in select * from (values
      ('public.mes_a_traiter()', '35b6df12d60d58b99a9a4d8364b416e6'),
      ('public._journal_ligne_visible(text,text)', '12c28a863f615fe5cc4f73e489e84d74')) v(sig, avant) loop
    def := pg_get_functiondef(r.sig::regprocedure);
    if md5(def) <> r.avant and position('(avenir_documents)' in def) = 0 then
      raise exception 'avenir_documents : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, md5(def);
    end if;
  end loop;
  def := pg_get_functiondef('public._notif_hors_plafond(text,text)'::regprocedure);
  if md5(def) <> '1b25cc60bacdeb43ec30baa099f7379d' and position('(qui_fait_quoi)' in def) = 0 and position('(avenir_documents)' in def) = 0 then
    raise exception 'avenir_documents : _notif_hors_plafond n''est pas une version connue. Relire avant d''appliquer.';
  end if;
  if to_regprocedure('public._coffre_garde_libre(text)') is null or to_regprocedure('public._coffre_trg_texte_libre()') is null then
    raise exception 'avenir_documents : appliquer d''abord coffre_pieces.sql.';
  end if;
  if to_regclass('public.adresses_postales') is null then
    raise exception 'avenir_documents : appliquer d''abord adresse_postale.sql.';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    raise exception 'avenir_documents : l''extension pgcrypto est nécessaire (empreinte SHA-256).';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. Tables et colonnes
alter table public.dossiers_avenir add column if not exists montant_demande numeric(10,2);
alter table public.dossiers_avenir add column if not exists devis_reference text;
alter table public.dossiers_avenir add column if not exists devis_montant numeric(10,2);
alter table public.dossiers_avenir add column if not exists demande_id uuid;
alter table public.dossiers_avenir add column if not exists accompagnant_id uuid;
alter table public.dossiers_avenir add column if not exists decision text;
alter table public.dossiers_avenir add column if not exists beneficiaire_mineur boolean not null default false;
alter table public.dossiers_avenir add column if not exists suspendu_jusquau date;
alter table public.dossiers_avenir add column if not exists retard_depuis date;
alter table public.dossiers_avenir add column if not exists mediation_aine text;
alter table public.dossiers_avenir add column if not exists mediation_le date;
alter table public.dossiers_avenir add column if not exists mediation_issue text;
alter table public.dossiers_avenir add column if not exists fin_motif text;
alter table public.dossiers_avenir add column if not exists clos_le timestamptz;

alter table public.dossiers_avenir add column if not exists forme_souhaitee text;
alter table public.dossiers_avenir add column if not exists aides_explication text;
alter table public.dossiers_avenir add column if not exists date_limite date;
alter table public.dossiers_avenir add column if not exists accord_accompagnant boolean not null default false;
alter table public.dossiers_avenir add column if not exists audition_tenue_le timestamptz;
alter table public.dossiers_avenir add column if not exists conditions_suspensives text;
alter table public.dossiers_avenir add column if not exists conditions_avant date;
alter table public.dossiers_avenir add column if not exists conditions_levees_le timestamptz;
alter table public.dossiers_avenir add column if not exists conditions_justificatif text;
alter table public.dossiers_avenir add column if not exists conditions_levees_par uuid references public.profils(id) on delete set null;
-- 7e passage : lever ou écarter une condition suspensive = proposition (présidence OU trésorerie) puis contresignature (l'autre côté)
alter table public.dossiers_avenir add column if not exists conditions_issue text;
alter table public.dossiers_avenir add column if not exists conditions_contresigne_par uuid references public.profils(id) on delete set null;
alter table public.dossiers_avenir add column if not exists conditions_proposition text;
alter table public.dossiers_avenir add column if not exists conditions_propose_par uuid references public.profils(id) on delete set null;
alter table public.dossiers_avenir add column if not exists conditions_propose_le timestamptz;
alter table public.dossiers_avenir add column if not exists conditions_propose_qualite text;
alter table public.dossiers_avenir add column if not exists conditions_propose_texte text;
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_conditions_double_check;
alter table public.dossiers_avenir add constraint dossiers_avenir_conditions_double_check check (
  (conditions_issue is null or conditions_issue in ('levee','ecartee'))
  and (conditions_proposition is null or conditions_proposition in ('levee','ecartee'))
  and (conditions_propose_qualite is null or conditions_propose_qualite in ('presidence','tresorerie'))
  and char_length(coalesce(conditions_propose_texte, '')) <= 300);
alter table public.dossiers_avenir add column if not exists audition_urgence_motif text;
alter table public.dossiers_avenir add column if not exists audition_presents text;
alter table public.dossiers_avenir add column if not exists sans_audition_motif text;
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_forme_souhaitee_check;
alter table public.dossiers_avenir add constraint dossiers_avenir_forme_souhaitee_check check (forme_souhaitee is null or forme_souhaitee in ('don','pret','mixte','sans_avis'));
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_montant_demande_check;
alter table public.dossiers_avenir add constraint dossiers_avenir_montant_demande_check check (montant_demande is null or montant_demande >= 0);
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_devis_montant_check;
alter table public.dossiers_avenir add constraint dossiers_avenir_devis_montant_check check (devis_montant is null or devis_montant >= 0);
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_decision_check;
alter table public.dossiers_avenir add constraint dossiers_avenir_decision_check check (decision is null or decision in ('accorde','accorde_partiel','reporte','refuse'));
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_demande_id_fkey;
alter table public.dossiers_avenir add constraint dossiers_avenir_demande_id_fkey foreign key (demande_id) references public.demandes(id) on delete set null;
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_accompagnant_id_fkey;
alter table public.dossiers_avenir add constraint dossiers_avenir_accompagnant_id_fkey foreign key (accompagnant_id) references public.profils(id) on delete set null;
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_statut_check;
alter table public.dossiers_avenir add constraint dossiers_avenir_statut_check check (statut in (
  'brouillon','depose','incomplet','instruction','audition','deliberation','accorde','accorde_partiel','reporte','refuse',
  'contrat_a_signer','verse_partiel','verse','en_remboursement','en_retard','suspendu','mediation','solde','clos','abandonne'));
alter table public.dossiers_avenir drop constraint if exists dossiers_avenir_textes_check;
alter table public.dossiers_avenir add constraint dossiers_avenir_textes_check check (
  char_length(coalesce(devis_reference,'')) <= 140 and char_length(coalesce(mediation_aine,'')) <= 120
  and char_length(coalesce(mediation_issue,'')) <= 1000 and char_length(coalesce(fin_motif,'')) <= 1000
  and char_length(coalesce(aides_explication,'')) <= 1000 and char_length(coalesce(audition_presents,'')) <= 500
  and char_length(coalesce(sans_audition_motif,'')) <= 500 and char_length(coalesce(conditions_suspensives,'')) <= 600
  and char_length(coalesce(conditions_justificatif,'')) <= 300 and char_length(coalesce(audition_urgence_motif,'')) <= 300);

alter table public.versements_avenir add column if not exists numero text;
alter table public.versements_avenir add column if not exists annule_le timestamptz;
alter table public.votes_avenir add column if not exists deport_auto boolean not null default false;
alter table public.versements_avenir add column if not exists piece_verifiee_par uuid references public.profils(id) on delete set null;
alter table public.versements_avenir add column if not exists piece_verifiee_le timestamptz;
alter table public.versements_avenir add column if not exists annule_par uuid references public.profils(id) on delete set null;
alter table public.versements_avenir add column if not exists annule_motif text;
alter table public.dossiers_avenir add column if not exists decision_a_confirmer boolean not null default false;
alter table public.dossiers_avenir add column if not exists decision_confirmee_par uuid references public.profils(id) on delete set null;
alter table public.dossiers_avenir add column if not exists decision_confirmee_le timestamptz;
create unique index if not exists versements_avenir_numero_key on public.versements_avenir(numero) where numero is not null;
alter table public.remboursements_avenir add column if not exists numero_quittance text;
create unique index if not exists remboursements_avenir_quittance_key on public.remboursements_avenir(numero_quittance) where numero_quittance is not null;

-- Compteurs des numéros (AV-D décision, AV-V versement, AV-Q quittance…) : sans trou, sans course
create table if not exists public.avenir_compteurs (prefixe text primary key, n integer not null default 0);

-- les numéros de dossier déjà donnés (AV-AAAA-NNN) : le compteur repart après le plus grand
insert into public.avenir_compteurs (prefixe, n)
select substring(numero from '^(AV-[0-9]{4})-'), max(substring(numero from '-([0-9]+)$')::int)
  from public.dossiers_avenir where numero ~ '^AV-[0-9]{4}-[0-9]+$' group by 1
on conflict (prefixe) do update set n = greatest(public.avenir_compteurs.n, excluded.n);

-- Membres DÉSIGNÉS par la présidence (en plus de la présidence et de la trésorerie, membres de droit)
create table if not exists public.avenir_commission (
  profil_id   uuid primary key references public.profils(id) on delete cascade,
  qualite     text not null default 'membre' check (qualite in ('membre','secretaire','suppleant')),
  designe_par uuid references public.profils(id) on delete set null,
  designe_le  timestamptz not null default now()
);

-- Déclaration de liens + engagement de confidentialité, par dossier et par membre de la commission
create table if not exists public.avenir_declarations (
  dossier_id    uuid not null references public.dossiers_avenir(id) on delete cascade,
  profil_id     uuid not null references public.profils(id) on delete cascade,
  aucun_lien    boolean not null,
  liens         text[] not null default '{}',
  precision_lien text check (char_length(precision_lien) <= 300),
  deport        boolean not null,
  motif_deport  text,
  version       text not null,
  empreinte     text not null,
  signe_le      timestamptz not null default now(),
  primary key (dossier_id, profil_id)
);

-- Contrats (prêt + charte, ou charte seule) : le texte signé est FIGÉ ici, avec son empreinte
create table if not exists public.avenir_contrats (
  id               uuid primary key default gen_random_uuid(),
  dossier_id       uuid not null references public.dossiers_avenir(id) on delete cascade,
  nature           text not null check (nature in ('pret','aide')),
  version          text not null,
  texte            text not null,
  empreinte        text not null,
  montant_aide     numeric(10,2) not null default 0,
  montant_pret     numeric(10,2) not null default 0,
  duree_mois       integer not null default 0,
  differe_mois     integer not null default 0,
  mensualite       numeric(10,2) not null default 0,
  mention_attendue text,
  prepare_par      uuid references public.profils(id) on delete set null,
  prepare_le       timestamptz not null default now(),
  signe_par        uuid references public.profils(id) on delete set null,
  signe_le         timestamptz,
  mention          text,
  signature_image  text check (signature_image is null or (signature_image like 'data:image/png;base64,%' and char_length(signature_image) <= 300000)),
  signe_contexte   jsonb,
  contresigne_par  uuid references public.profils(id) on delete set null,
  contresigne_le   timestamptz,
  contresignature_image text check (contresignature_image is null or (contresignature_image like 'data:image/png;base64,%' and char_length(contresignature_image) <= 300000)),
  annule_le        timestamptz,
  annule_motif     text
);
create unique index if not exists avenir_contrats_actif on public.avenir_contrats(dossier_id) where annule_le is null;

-- Échéancier daté (créé quand le prêt est entièrement versé ; décalé par une suspension, recalculé par un allongement)
create table if not exists public.avenir_echeances (
  dossier_id    uuid not null references public.dossiers_avenir(id) on delete cascade,
  rang          integer not null check (rang between 1 and 60),
  date_echeance date not null,
  montant       numeric(10,2) not null check (montant > 0),
  primary key (dossier_id, rang)
);

-- Demandes d'aménagement (suspension, allongement) : le bénéficiaire demande, la commission répond par écrit
create table if not exists public.avenir_amenagements (
  id          uuid primary key default gen_random_uuid(),
  dossier_id  uuid not null references public.dossiers_avenir(id) on delete cascade,
  nature      text not null check (nature in ('suspension','allongement')),
  mois        integer not null check (mois between 1 and 12),
  motif       text check (char_length(motif) <= 1000),
  demande_par uuid references public.profils(id) on delete set null,
  demande_le  timestamptz not null default now(),
  statut      text not null default 'demande' check (statut in ('demande','accepte','refuse','annule')),
  reponse     text check (char_length(reponse) <= 1000),
  decide_par  uuid references public.profils(id) on delete set null,
  decide_le   timestamptz
);
create unique index if not exists avenir_amenagements_une_demande on public.avenir_amenagements(dossier_id) where statut = 'demande';

-- Documents émis (numérotés) : les données sont figées au moment de l'émission ; le front les met en page
create table if not exists public.avenir_documents (
  id          uuid primary key default gen_random_uuid(),
  dossier_id  uuid references public.dossiers_avenir(id) on delete cascade,
  nature      text not null check (nature in ('decision','pv','declaration_liens','contrat','attestation_versement','quittance',
                                              'rappel','mise_en_demeure','attestation_fin','mediation','echeancier')),
  numero      text not null unique,
  objet_id    uuid,
  donnees     jsonb not null,
  empreinte   text not null,
  version     text not null,
  visible_beneficiaire boolean not null default false,
  cree_par    uuid references public.profils(id) on delete set null,
  cree_le     timestamptz not null default now()
);
create index if not exists avenir_documents_dossier on public.avenir_documents(dossier_id, cree_le);
create unique index if not exists avenir_documents_objet on public.avenir_documents(nature, objet_id) where objet_id is not null and nature in ('attestation_versement','quittance','contrat');

-- Pièces du dossier (devis, bail, attestation…) : rangement privé « avenir », chemin <dossier>/<fichier>
create table if not exists public.avenir_pieces (
  id          uuid primary key default gen_random_uuid(),
  dossier_id  uuid not null references public.dossiers_avenir(id) on delete cascade,
  nature      text not null check (nature in ('devis','facture','bail','attestation_aide','refus_aide','scolarite','budget','autre')),
  libelle     text check (char_length(libelle) <= 120),
  chemin      text not null unique,
  nom_fichier text check (char_length(nom_fichier) <= 200),
  taille      integer,
  ajoute_par  uuid references public.profils(id) on delete set null,
  ajoute_le   timestamptz not null default now(),
  efface_le   timestamptz
);

alter table public.versements_avenir add column if not exists piece_id uuid references public.avenir_pieces(id) on delete set null;
alter table public.avenir_pieces add column if not exists montant numeric(10,2) check (montant is null or montant > 0);

-- Dons affectés au fonds d'avenir à la main (encaissement au guichet, chèque…). Les dons EN LIGNE du bouton
-- « Faire un don au fonds d'avenir » (objet don, sans cagnotte, référence HA-…) le sont d'office.
create table if not exists public.avenir_dons (
  paiement_id uuid primary key references public.paiements(id) on delete cascade,
  affecte_par uuid references public.profils(id) on delete set null,
  affecte_le  timestamptz not null default now()
);

alter table public.avenir_declarations add column if not exists deport_auto boolean not null default false;

-- Déports d'office levés par le président (lien erroné dans le registre) : motif écrit, journal, PV
create table if not exists public.avenir_deports_leves (
  dossier_id uuid not null references public.dossiers_avenir(id) on delete cascade,
  profil_id  uuid not null references public.profils(id) on delete cascade,
  motif      text not null check (char_length(motif) between 10 and 300),
  leve_par   uuid references public.profils(id) on delete set null,
  leve_le    timestamptz not null default now(),
  primary key (dossier_id, profil_id)
);
alter table public.avenir_deports_leves add column if not exists contresigne_par uuid references public.profils(id) on delete set null;
alter table public.avenir_deports_leves add column if not exists contresigne_le timestamptz;
alter table public.avenir_deports_leves drop constraint if exists avenir_deports_leves_motif_check;
alter table public.avenir_deports_leves add constraint avenir_deports_leves_motif_check check (char_length(motif) between 30 and 300);
-- Votes et déclarations d'une décision refaite : gardés pour la mémoire, ne comptent plus
create table if not exists public.avenir_votes_archives (
  id bigint generated always as identity primary key, dossier_id uuid not null references public.dossiers_avenir(id) on delete cascade,
  votant uuid, deport boolean, notes jsonb, total integer, avis text, commentaire text, vote_le timestamptz,
  archive_le timestamptz not null default now(), motif text
);
create table if not exists public.avenir_declarations_archives (
  id bigint generated always as identity primary key, dossier_id uuid not null references public.dossiers_avenir(id) on delete cascade,
  profil_id uuid, aucun_lien boolean, liens text[], deport boolean, motif_deport text, version text, signe_le timestamptz,
  archive_le timestamptz not null default now()
);

-- Droits : RLS active ET forcée, aucune règle ; rien pour anon ni authenticated (tout passe par les fonctions)
do $$
declare t text;
begin
  foreach t in array array['avenir_compteurs','avenir_commission','avenir_declarations','avenir_contrats','avenir_echeances',
                           'avenir_amenagements','avenir_documents','avenir_pieces','avenir_dons','avenir_deports_leves','avenir_votes_archives','avenir_declarations_archives','dossiers_avenir','versements_avenir','remboursements_avenir','votes_avenir'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
end $$;

comment on table public.avenir_contrats is 'avenir_documents : contrat du Fonds d''avenir (prêt à 0 % + charte, ou charte seule). Texte figé, empreinte SHA-256, signature de l''emprunteur (mention de la somme vérifiée, art. 1376 C. civ.) puis contresignature de la présidence. Preuve : ne pas effacer avant 5 ans après le solde.';
comment on table public.avenir_declarations is 'avenir_documents : déclaration de liens et engagement de confidentialité d''un membre de la commission pour un dossier (version + empreinte du texte signé).';
comment on table public.avenir_documents is 'avenir_documents : documents émis et numérotés (données figées à l''émission).';

-- Textes libres : même garde que le reste de la plateforme (carte, dot, IBAN, n° de sécurité sociale refusés)
drop trigger if exists zz_avenir_texte_libre on public.dossiers_avenir;
create trigger zz_avenir_texte_libre before insert or update on public.dossiers_avenir for each row
  execute function public._coffre_trg_texte_libre('titre','description','prestataire','famille_invitee','devis_reference','message_commission',
                                                  'motifs','conditions','ecart_majorite_motif','mediation_aine','mediation_issue','fin_motif','aides_explication',
                                                  'audition_presents','sans_audition_motif','conditions_suspensives','conditions_justificatif','audition_urgence_motif',
                                                  'conditions_propose_texte');
drop trigger if exists zz_avenir_texte_libre on public.versements_avenir;
create trigger zz_avenir_texte_libre before insert or update on public.versements_avenir for each row
  execute function public._coffre_trg_texte_libre('prestataire','reference','annule_motif');
drop trigger if exists zz_avenir_texte_libre on public.votes_avenir;
create trigger zz_avenir_texte_libre before insert or update on public.votes_avenir for each row
  execute function public._coffre_trg_texte_libre('commentaire');
drop trigger if exists zz_avenir_texte_libre on public.avenir_amenagements;
create trigger zz_avenir_texte_libre before insert or update on public.avenir_amenagements for each row
  execute function public._coffre_trg_texte_libre('motif','reponse');
drop trigger if exists zz_avenir_texte_libre on public.avenir_declarations;
create trigger zz_avenir_texte_libre before insert or update on public.avenir_declarations for each row
  execute function public._coffre_trg_texte_libre('precision_lien');

insert into public.reglages (cle, valeur) values ('avenir_deport_oncles', 'non') on conflict (cle) do nothing;
insert into public.reglages (cle, valeur) values ('avenir_jour_echeance', '5') on conflict (cle) do nothing;
insert into public.reglages (cle, valeur) values ('avenir_modeles_valides_le', '') on conflict (cle) do nothing;

-- ---------------------------------------------------------------- 2. Outils
create or replace function public._avenir_sha256(t text) returns text
language sql immutable set search_path = public, extensions, pg_temp as $$
  select encode(extensions.digest(convert_to(coalesce(t, ''), 'UTF8'), 'sha256'), 'hex');
$$;

create or replace function public._avenir_numero(p_prefixe text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int; cle text := p_prefixe || '-' || to_char(now() at time zone 'Europe/Paris', 'YYYY');
begin
  insert into avenir_compteurs (prefixe, n) values (cle, 1)
    on conflict (prefixe) do update set n = avenir_compteurs.n + 1 returning avenir_compteurs.n into n;
  return cle || '-' || lpad(n::text, 3, '0');
end $$;

-- Montants en toutes lettres (orthographe traditionnelle : « vingt et un », « quatre-vingts », « deux cents »)
create or replace function public._avenir_lettres_entier(n bigint) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare u text[] := array['zéro','un','deux','trois','quatre','cinq','six','sept','huit','neuf','dix','onze','douze','treize',
                          'quatorze','quinze','seize','dix-sept','dix-huit','dix-neuf'];
        d text[] := array['','dix','vingt','trente','quarante','cinquante','soixante','soixante','quatre-vingt','quatre-vingt'];
        c int; reste bigint; r text;
begin
  if n is null or n < 0 then return null; end if;
  if n < 20 then return u[n + 1]; end if;
  if n < 100 then
    c := n / 10; reste := n % 10;
    if c in (7, 9) then reste := reste + 10; end if;
    if reste = 0 then return case when c = 8 then 'quatre-vingts' else d[c + 1] end; end if;
    if reste in (1, 11) and c between 2 and 7 then return d[c + 1] || ' et ' || u[reste + 1]; end if;
    return d[c + 1] || '-' || u[reste + 1];
  end if;
  if n < 1000 then
    c := n / 100; reste := n % 100;
    r := case when c = 1 then 'cent' else u[c + 1] || ' cent' end;
    if reste = 0 then return r || case when c > 1 then 's' else '' end; end if;
    return r || ' ' || _avenir_lettres_entier(reste);
  end if;
  if n < 1000000 then
    c := n / 1000; reste := n % 1000;
    r := case when c = 1 then 'mille' else regexp_replace(_avenir_lettres_entier(c), '(vingt|cent)s$', '\1') || ' mille' end;
    return r || case when reste = 0 then '' else ' ' || _avenir_lettres_entier(reste) end;
  end if;
  c := n / 1000000; reste := n % 1000000;
  return _avenir_lettres_entier(c) || ' million' || case when c > 1 then 's' else '' end
         || case when reste = 0 then '' else ' ' || _avenir_lettres_entier(reste) end;
end $$;

create or replace function public._avenir_en_lettres(m numeric) returns text
language sql immutable set search_path = public, pg_temp as $$
  select _avenir_lettres_entier(floor(m)::bigint) || ' euro' || case when floor(m) >= 2 then 's' else '' end
      || case when round((m - floor(m)) * 100) > 0
              then ' et ' || _avenir_lettres_entier(round((m - floor(m)) * 100)::bigint) || ' centime' || case when round((m - floor(m)) * 100) >= 2 then 's' else '' end
              else '' end;
$$;

-- « 1 200 € » / « 1 200,50 € »
create or replace function public._avenir_en_chiffres(m numeric) returns text
language sql immutable set search_path = public, pg_temp as $$
  -- espaces insécables (milliers et avant « € ») : « 1 200 € » ne se coupe jamais en fin de ligne
  select regexp_replace(to_char(floor(m), 'FM999G999G990'), ',', chr(160), 'g')
      || case when round((m - floor(m)) * 100) > 0 then ',' || lpad(round((m - floor(m)) * 100)::text, 2, '0') else '' end || chr(160) || '€';
$$;

-- Les suites de mots-nombres d'un texte (sans accents, « et » et pluriels retirés) : « mille deux cents euros » → {milledeuxcent}
create or replace function public._avenir_suites_nombres(t text) returns text[]
language plpgsql immutable set search_path = public, extensions, pg_temp as $$
declare mots text[]; m text; courant text := ''; res text[] := '{}';
        nombres text[] := array['zero','un','une','deux','trois','quatre','cinq','six','sept','huit','neuf','dix','onze','douze','treize',
                                'quatorze','quinze','seize','vingt','vingts','trente','quarante','cinquante','soixante','cent','cents',
                                'mille','million','millions'];
begin
  mots := regexp_split_to_array(lower(extensions.unaccent(coalesce(t, ''))), '[^a-z]+');
  foreach m in array mots loop
    if m = '' then continue; end if;
    if m = any(nombres) then
      courant := courant || regexp_replace(m, '^(vingt|cent|million)s$', '\1');
    elsif m = 'et' and courant <> '' then
      null;   -- « vingt et un » = « vingt-et-un » = « vingt un »
    else
      if courant <> '' then res := res || courant; courant := ''; end if;
    end if;
  end loop;
  if courant <> '' then res := res || courant; end if;
  return res;
end $$;

-- La mention écrite par l'emprunteur contient-elle la somme en lettres ET en chiffres ? (art. 1376 C. civ.)
create or replace function public._avenir_mention_ok(p_mention text, p_montant numeric) returns boolean
language plpgsql immutable set search_path = public, pg_temp as $$
declare suites text[]; attendu text[]; chiffres_ok boolean := false; x text; v numeric;
begin
  if p_mention is null or p_montant is null or p_montant <= 0 then return false; end if;
  suites := _avenir_suites_nombres(p_mention);
  attendu := _avenir_suites_nombres(_avenir_en_lettres(p_montant));   -- {euros} ou {euros, centimes}
  if cardinality(suites) < 1 or suites[1] is distinct from attendu[1] then return false; end if;
  if cardinality(attendu) = 2 and not (attendu[2] = any(suites[2:])) then return false; end if;
  for x in select (regexp_matches(p_mention, '\d[\d\s\u00a0\u202f.]*(?:,\d{1,2})?', 'g'))[1] loop
    x := regexp_replace(x, '[\s\u00a0\u202f.]+$', '');
    begin
      v := replace(regexp_replace(x, '[\s\u00a0\u202f.]', '', 'g'), ',', '.')::numeric;
      if v = p_montant then chiffres_ok := true; end if;
    exception when others then null;
    end;
    -- « 1200.50 » (point décimal)
    if not chiffres_ok and x ~ '^\d+\.\d{1,2}$' then
      if x::numeric = p_montant then chiffres_ok := true; end if;
    end if;
  end loop;
  return chiffres_ok;
end $$;

-- Mensualité : montant ÷ durée arrondi à l'euro supérieur (comme l'écran), la dernière ajuste
create or replace function public._avenir_mensualite(p_pret numeric, p_duree int) returns numeric
language sql immutable set search_path = public, pg_temp as $$
  select case when coalesce(p_duree, 0) > 0 and coalesce(p_pret, 0) > 0 then ceil(p_pret / p_duree) else 0 end;
$$;

-- Lien familial entre deux fiches (personnes.id) : le motif, ou null
create or replace function public._avenir_lien(a uuid, b uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when a is null or b is null then null
    when a = b then 'le demandeur lui-même'
    when exists (select 1 from liens where type = 'conjoint' and ((de_id = a and vers_id = b) or (de_id = b and vers_id = a))) then 'conjoint'
    when exists (select 1 from liens where type = 'parent' and ((de_id = a and vers_id = b) or (de_id = b and vers_id = a))) then 'parent ou enfant'
    when exists (select 1 from liens l1 join liens l2 on l2.de_id = l1.de_id and l2.type = 'parent'
                  where l1.type = 'parent' and l1.vers_id = a and l2.vers_id = b) then 'frère ou sœur'
    when exists (select 1 from foyer_membres x join foyer_membres y on y.foyer_id = x.foyer_id where x.personne_id = a and y.personne_id = b) then 'même foyer'
    when exists (select 1 from liens l1 join liens l2 on l2.de_id = l1.vers_id and l2.type = 'parent'
                  where l1.type = 'parent' and ((l1.de_id = a and l2.vers_id = b) or (l1.de_id = b and l2.vers_id = a))) then 'grand-parent ou petit-enfant'
    when coalesce((select valeur from reglages where cle = 'avenir_deport_oncles'), 'non') = 'oui'
         and exists (select 1 from liens f1 join liens f2 on f2.de_id = f1.de_id and f2.type = 'parent' and f2.vers_id <> f1.vers_id
                       join liens e on e.type = 'parent' and e.de_id = f2.vers_id
                      where f1.type = 'parent' and ((f1.vers_id = a and e.vers_id = b) or (f1.vers_id = b and e.vers_id = a))) then 'oncle, tante, neveu ou nièce'
  end;
$$;

-- Déport AUTOMATIQUE (sans regarder la déclaration) : le motif, ou null
create or replace function public._avenir_motif_auto(p_dossier uuid, p_profil uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when d.id is null or p_profil is null then null
    when d.profil_id = p_profil then 'demandeur'
    when d.accompagnant_id = p_profil then 'accompagnant du dossier'
    when exists (select 1 from demandes q where q.id = d.demande_id and q.referent_id = p_profil) then 'référent de la demande liée'
    -- un lien oncle/tante/neveu/nièce peut avoir été levé (président + contresignature de la trésorière) ; les autres, jamais
    when _avenir_lien(_personne_de(p_profil), _personne_de(d.profil_id)) = 'oncle, tante, neveu ou nièce'
         and exists (select 1 from avenir_deports_leves l where l.dossier_id = d.id and l.profil_id = p_profil and l.contresigne_le is not null) then null
    else _avenir_lien(_personne_de(p_profil), _personne_de(d.profil_id))
  end
  from (select 1) z left join dossiers_avenir d on d.id = p_dossier;
$$;

-- Pourquoi ce membre de la commission ne peut-il pas instruire ni voter ce dossier ? (null = il peut)
create or replace function public._avenir_motif_deport(p_dossier uuid, p_profil uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(_avenir_motif_auto(p_dossier, p_profil),
                  (select coalesce(x.motif_deport, 'lien déclaré') from avenir_declarations x
                    where x.dossier_id = p_dossier and x.profil_id = p_profil and x.deport));
$$;

-- Le déport d'office est recalculé à chaque action : un lien corrigé dans le registre (ou un déport levé par le président)
-- rend la main au membre ; un lien apparu le déporte. Les retraits déclarés par le membre lui-même ne bougent jamais.
create or replace function public._avenir_rafraichir_deports(p_dossier uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir;
begin
  select * into d from dossiers_avenir where id = p_dossier;
  if d.id is null or d.statut in ('brouillon') then return; end if;
  -- plus de motif d'office : la ligne de déport d'office tombe, la déclaration (si le déport ne venait que de là) aussi
  delete from votes_avenir v where v.dossier_id = p_dossier and v.deport and v.deport_auto and _avenir_motif_auto(p_dossier, v.votant) is null
    and not exists (select 1 from avenir_declarations x where x.dossier_id = p_dossier and x.profil_id = v.votant and x.deport and not x.deport_auto);
  update avenir_declarations x set deport = false, deport_auto = false, motif_deport = null
   where x.dossier_id = p_dossier and x.deport and x.deport_auto and _avenir_motif_auto(p_dossier, x.profil_id) is null;
  -- nouveau motif d'office : déport posé
  if d.decide_le is null or d.statut in ('instruction','audition','deliberation','reporte','depose','incomplet') then
    -- (le déport d'office est noté au journal : il figure dans la chronologie du PV, sans le nom du demandeur)
    with ins as (
      insert into votes_avenir (dossier_id, votant, deport, deport_auto, notes, total, avis, commentaire)
      select p_dossier, x, true, true, '{}', null, null, 'Déport : ' || _avenir_motif_auto(p_dossier, x)
        from unnest(_commission_avenir()) x where x <> d.profil_id and _avenir_motif_auto(p_dossier, x) is not null
      on conflict (dossier_id, votant) do update set deport = true, deport_auto = true, notes = '{}', total = null, avis = null, commentaire = excluded.commentaire
        where not votes_avenir.deport or (votes_avenir.deport_auto and votes_avenir.commentaire is distinct from excluded.commentaire)
      returning votant, commentaire)
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    select ins.votant, nom_affiche(ins.votant), 'avenir_deport', 'dossiers_avenir', p_dossier::text,
           jsonb_build_object('motif', regexp_replace(ins.commentaire, '^Déport : ', ''), 'office', true) from ins;
  end if;
end $$;

-- Lever un déport d'office : seulement pour un oncle, une tante, un neveu ou une nièce (quand le bureau en a fait un déport d'office).
-- Conjoint, parent/enfant, frère/sœur, grand-parent/petit-enfant (déport obligatoire du cadre et de la déclaration signée), même foyer,
-- le demandeur, l'accompagnant ou le référent ne se lèvent JAMAIS : si le lien est faux,
-- on corrige le registre de la famille et le déport tombe de lui-même. Le président propose (motif de 30 caractères au moins),
-- la trésorière contresigne (le vice-président si elle est déportée) ; la levée figure au PV, dans la décision et au rapport AG.
create or replace function public.lever_deport_avenir(p_id uuid, p_profil uuid, p_motif text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; m text;
begin
  if _avenir_signataire(p_id) is distinct from 'presidence' then raise exception 'Un déport d’office est levé par le président (le vice-président s’il est absent ou déporté).'; end if;
  if p_profil = auth.uid() then raise exception 'Vous ne pouvez pas lever votre propre déport.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.decide_le is not null and d.statut not in ('reporte') then raise exception 'La décision est prise : le déport ne se lève plus.'; end if;
  if d.profil_id = p_profil then raise exception 'Le demandeur ne vote jamais sur son dossier.'; end if;
  if d.accompagnant_id = p_profil then raise exception 'Changez d’abord l’accompagnant noté sur le dossier.'; end if;
  m := _avenir_motif_auto(p_id, p_profil);
  if m is null then raise exception 'Ce membre n’a pas de déport d’office sur ce dossier.'; end if;
  if m <> 'oncle, tante, neveu ou nièce' then
    raise exception 'Lien « % » : ce déport est obligatoire et ne se lève jamais. Si le lien est faux, corrigez le registre de la famille : le déport tombe de lui-même.', m; end if;
  if char_length(btrim(coalesce(p_motif, ''))) < 30 then raise exception 'Écrivez précisément pourquoi ce déport est levé (30 caractères au moins ; il figurera au PV, dans la décision et au rapport AG).'; end if;
  insert into avenir_deports_leves (dossier_id, profil_id, motif, leve_par, contresigne_par, contresigne_le) values (p_id, p_profil, left(btrim(p_motif), 300), auth.uid(), null, null)
    on conflict (dossier_id, profil_id) do update set motif = excluded.motif, leve_par = excluded.leve_par, leve_le = now(), contresigne_par = null, contresigne_le = null;
  perform _avenir_journal(p_id, 'avenir_deport_leve_propose', jsonb_build_object('membre', nom_affiche(p_profil), 'lien_signale', m, 'motif', left(btrim(p_motif), 300)));
end $$;

create or replace function public.contresigner_levee_deport_avenir(p_id uuid, p_profil uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l avenir_deports_leves; f text := (select fonction_bureau::text from profils where id = auth.uid());
begin
  select * into l from avenir_deports_leves where dossier_id = p_id and profil_id = p_profil for update;
  if l.dossier_id is null or l.contresigne_le is not null then raise exception 'Aucune levée de déport en attente pour ce membre.'; end if;
  if auth.uid() in (l.leve_par, p_profil) then raise exception 'La levée est contresignée par une autre personne que celle qui la propose.'; end if;
  if not coalesce(_avenir_signataire(p_id) = 'tresorerie'
          or (coalesce(f, '') = 'vice_president' and _place_argent(auth.uid()) is not null and _avenir_motif_deport(p_id, auth.uid()) is null
              and not exists (select 1 from profils t where t.fonction_bureau = 'tresorier' and _place_argent(t.id) is not null and _avenir_motif_deport(p_id, t.id) is null)), false) then
    raise exception 'La levée est contresignée par la trésorière (le vice-président si elle est déportée).'; end if;
  update avenir_deports_leves set contresigne_par = auth.uid(), contresigne_le = now() where dossier_id = p_id and profil_id = p_profil;
  perform _avenir_rafraichir_deports(p_id);
  perform _avenir_journal(p_id, 'avenir_deport_leve', jsonb_build_object('membre', nom_affiche(p_profil), 'motif', l.motif, 'propose_par', nom_affiche(l.leve_par)));
end $$;

-- Une référence qui annonce une pièce PAS ENCORE reçue (« supposé », « supp0sée », « à recevoir », « en attente », « pas encore »…).
-- C'est une aide : le vrai contrôle est la pièce (facture ou devis) rattachée au versement et vérifiée par la personne qui valide.
create or replace function public._avenir_reference_douteuse(p text) returns boolean
language sql immutable set search_path = public, extensions, pg_temp as $$
  with t as (select lower(translate(extensions.unaccent(coalesce(p, '')), '0134@$', 'oieaas')) as x)
  select char_length(btrim(coalesce(p, ''))) < 3
      or regexp_replace(t.x, '[^a-z]', '', 'g') ~ '(suppos|attendu|arecevoir|enattente|pasencore|pasrecu|nonrecu|aenvoyer|provisoire|prevu)'
      or t.x ~ '(^|[^a-z])a\s*venir([^a-z]|$)'
  from t;
$$;

-- Ce qu'une pièce a déjà justifié (versements validés, non annulés)
create or replace function public._avenir_piece_justifie(p_piece uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(v.montant), 0) from versements_avenir v where v.piece_id = p_piece and v.valide_le is not null and v.annule_le is null;
$$;

create or replace function public._avenir_est_dirigeant(p uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from profils where id = p and (role in ('gouvernement','admin') or fonction_bureau is not null))
      or exists (select 1 from pole_membres where profil_id = p and fonction in ('responsable','adjoint'));
$$;

-- Trésorerie au sens du fonds : présidence ou trésorerie (titulaires), ou membre du pôle Finances (hors jeune relève)
create or replace function public._avenir_tresorerie() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (_place_argent(auth.uid()) is not null
      or (exists (select 1 from pole_membres where profil_id = auth.uid() and pole_id = 'finances' and fonction <> 'jeune_releve') and _profil_actif(auth.uid())));
$$;

-- Qui signe pour la maison (décision, contrat, versements, remboursements) : le président et la trésorière TITULAIRES ;
-- le vice-président ou le trésorier adjoint seulement si le titulaire est absent (pas de titulaire actif) ou déporté du dossier
-- (même règle que le coffre : l'adjoint à défaut du responsable). Choix par défaut, à valider par le président.
-- Renvoie 'presidence', 'tresorerie' ou null.
create or replace function public._avenir_signataire(p_dossier uuid default null) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when auth.uid() is null or _place_argent(auth.uid()) is null then null
    when p_dossier is not null and _avenir_motif_deport(p_dossier, auth.uid()) is not null then null
    when x.f = 'president' then 'presidence'
    when x.f = 'tresorier' then 'tresorerie'
    when x.f = 'vice_president' and not exists (select 1 from profils t where t.fonction_bureau = 'president' and _place_argent(t.id) is not null
                                                and (p_dossier is null or _avenir_motif_deport(p_dossier, t.id) is null)) then 'presidence'
    when x.f = 'tresorier_adjoint' and not exists (select 1 from profils t where t.fonction_bureau = 'tresorier' and _place_argent(t.id) is not null
                                                   and (p_dossier is null or _avenir_motif_deport(p_dossier, t.id) is null)) then 'tresorerie'
  end
  from (select (select fonction_bureau from profils where id = auth.uid()) as f) x;
$$;

-- Qui pilote les étapes d'un dossier : les signataires ci-dessus et le ou la secrétaire de séance désigné(e), non déportés
drop function if exists public._avenir_pilote();
create or replace function public._avenir_pilote(p_dossier uuid default null) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and _profil_actif(auth.uid())
     and (p_dossier is null or _avenir_motif_deport(p_dossier, auth.uid()) is null)
     and (_avenir_signataire(p_dossier) is not null or exists (select 1 from avenir_commission c where c.profil_id = auth.uid() and c.qualite = 'secretaire'));
$$;

-- Ce membre peut-il lire ce dossier (journal, documents) : commission, non déporté
create or replace function public._avenir_lecteur(p_dossier uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select _est_commission() and p_dossier is not null and _avenir_motif_deport(p_dossier, auth.uid()) is null;
$$;

create or replace function public._avenir_journal_visible(p_objet_id text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  begin v := p_objet_id::uuid; exception when others then return false; end;
  return _avenir_lecteur(v);
end $$;

-- Journal du dossier (classé « avenir », lu par le bureau) : l'étape, jamais de montant
create or replace function public._avenir_journal(p_dossier uuid, p_action text, p_details jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), coalesce(nom_affiche(auth.uid()), 'Tâche automatique'), p_action, 'dossiers_avenir', p_dossier::text, coalesce(p_details, '{}'::jsonb));
$$;

create or replace function public._avenir_modele_mention() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when coalesce((select valeur from reglages where cle = 'avenir_modeles_valides_le'), '') = ''
              then 'Modèle à faire valider par Maître Afula, avocate de l’association.' end;
$$;

-- ---------------------------------------------------------------- 3. La commission restreinte (décision du président, 29/12)
create or replace function public._est_commission() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  -- (avenir_documents) présidence + trésorerie (titulaires) + membres désignés ; plus le gouvernement entier ni le pôle Finances
  select auth.uid() is not null and _profil_actif(auth.uid())
     and (_place_argent(auth.uid()) is not null or exists (select 1 from avenir_commission c where c.profil_id = auth.uid()));
$$;

create or replace function public._commission_avenir() returns uuid[]
language sql stable security definer set search_path = public, pg_temp as $$
  -- (avenir_documents) les mêmes personnes que _est_commission()
  select coalesce(array_agg(distinct x), '{}') from (
    select id as x from profils where _place_argent(id) is not null
    union all select c.profil_id from avenir_commission c where _profil_actif(c.profil_id)) t;
$$;

create or replace function public.avenir_commission_liste() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not _est_commission() then raise exception 'Réservé à la commission du fonds d’avenir.'; end if;
  return jsonb_build_object(
    'membres', coalesce((select jsonb_agg(jsonb_build_object('profil_id', p.id, 'nom', nom_affiche(p.id),
        'qualite', case _place_argent(p.id) when 'presidence' then 'présidence' when 'tresorerie' then 'trésorerie' else coalesce(c.qualite, 'membre') end,
        'de_droit', _place_argent(p.id) is not null, 'moi', p.id = auth.uid()) order by _place_argent(p.id) nulls last, nom_affiche(p.id))
      from profils p left join avenir_commission c on c.profil_id = p.id
     where (_place_argent(p.id) is not null or c.profil_id is not null) and _profil_actif(p.id)), '[]'),
    'peut_designer', coalesce(_avenir_signataire() = 'presidence', false),
    'quorum', _avenir_quorum(),
    'deport_oncles', coalesce((select valeur from reglages where cle = 'avenir_deport_oncles'), 'non'));
end $$;

create or replace function public.designer_membre_commission_avenir(p_profil uuid, p_qualite text default 'membre', p_actif boolean default true)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- 7e passage : même délégation que les signatures (le président ; la vice-présidente seulement si le président est absent)
  if _avenir_signataire() is distinct from 'presidence' then
    raise exception 'Les membres de la commission sont désignés par la présidence : le président, ou la vice-présidente seulement s’il est absent.'; end if;
  if p_qualite not in ('membre','secretaire','suppleant') then raise exception 'Qualité inconnue.'; end if;
  if not p_actif then
    delete from avenir_commission where profil_id = p_profil;
  else
    if not exists (select 1 from profils where id = p_profil) or not _profil_actif(p_profil) or est_mineur(p_profil) then
      raise exception 'Choisissez un membre majeur et actif.'; end if;
    insert into avenir_commission (profil_id, qualite, designe_par) values (p_profil, p_qualite, auth.uid())
      on conflict (profil_id) do update set qualite = excluded.qualite, designe_par = excluded.designe_par, designe_le = now();
    -- déport d'office sur les dossiers ouverts d'un proche
    perform _avenir_rafraichir_deports(x.id) from dossiers_avenir x where x.statut not in ('brouillon','refuse','clos','solde','abandonne') and x.decide_le is null;
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), case when p_actif then 'avenir_commission_designation' else 'avenir_commission_retrait' end,
          'avenir_commission', p_profil::text, jsonb_build_object('qualite', p_qualite, 'membre', nom_affiche(p_profil)));
end $$;

-- ---------------------------------------------------------------- 3 bis. Quorum de 3 au moins, votes comptés selon la commission AU MOMENT DU VOTE
-- (7e passage, VERIF-ETAPE2 F1) Le quorum ne descend jamais sous 3 votes valides, quel que soit le réglage (même pour l'administrateur).
create or replace function public._avenir_quorum() returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select greatest(3, coalesce((select case when btrim(coalesce(valeur, '')) ~ '^[0-9]{1,2}$' then btrim(valeur)::int end
                                 from reglages where cle = 'avenir_quorum'), 3));
$$;

create or replace function public._avenir_trg_quorum_garde() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) le quorum du fonds d'avenir se règle à 3 votes valides au moins (entier de 3 à 30)
begin
  if tg_op = 'UPDATE' and old.cle = 'avenir_quorum' and new.cle is distinct from old.cle then
    raise exception 'Le réglage du quorum du fonds d’avenir ne se renomme pas.'; end if;
  if new.cle = 'avenir_quorum' and not (btrim(coalesce(new.valeur, '')) ~ '^[0-9]{1,2}$' and btrim(new.valeur)::int between 3 and 30) then
    raise exception 'Le quorum du fonds d’avenir est de 3 votes valides au moins (règle de la maison) : choisissez un nombre entier de 3 à 30.'
      using hint = 'dk_avenir_quorum_min';
  end if;
  return new;
end $$;
drop trigger if exists zz_avenir_quorum_min on public.reglages;
create trigger zz_avenir_quorum_min before insert or update on public.reglages for each row execute function public._avenir_trg_quorum_garde();
-- un réglage déjà trop bas (d'avant ce passage) est remis à 3
update public.reglages set valeur = '3'
 where cle = 'avenir_quorum' and not (btrim(coalesce(valeur, '')) ~ '^[0-9]{1,2}$' and btrim(valeur)::int between 3 and 30);

-- Chaque vote garde si son auteur était membre de la commission QUAND il a voté (posé par la base, quel que soit le chemin).
-- Votes d'avant ce passage : composition de la commission au moment où il est appliqué (même résultat que le 6e passage).
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'votes_avenir' and column_name = 'commission_au_vote') then
    alter table public.votes_avenir add column commission_au_vote boolean not null default false;
    update public.votes_avenir set commission_au_vote = (votant = any(public._commission_avenir()));
  end if;
end $$;
comment on column public.votes_avenir.commission_au_vote is 'avenir_documents (7e passage) : l''auteur était membre de la commission au moment du vote. Seuls ces votes comptent (quorum, majorité, PV).';

create or replace function public._avenir_trg_vote_commission() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) figé à chaque vote : un retrait de la commission après le vote ne change pas le résultat
begin
  if tg_op = 'INSERT' or new.avis is distinct from old.avis or new.notes is distinct from old.notes or new.vote_le is distinct from old.vote_le
     or new.votant is distinct from old.votant then
    new.commission_au_vote := new.votant = any(_commission_avenir());
  else
    new.commission_au_vote := old.commission_au_vote;
  end if;
  return new;
end $$;
drop trigger if exists zz_avenir_vote_commission on public.votes_avenir;
create trigger zz_avenir_vote_commission before insert or update on public.votes_avenir for each row execute function public._avenir_trg_vote_commission();

-- ---------------------------------------------------------------- 4. Déclaration de liens (et engagement de confidentialité)
create or replace function public._avenir_version_declaration() returns text
language sql immutable set search_path = public, pg_temp as $$ select 'liens-v1-2026-12-29'::text $$;

create or replace function public._avenir_texte_declaration(p_numero text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select 'Déclaration de liens et engagement de confidentialité — dossier ' || coalesce(p_numero, '') || E'\n'
    || E'Je fais partie de la commission du Fonds d’avenir. Avant d’étudier ce dossier, je déclare honnêtement mes liens avec la personne qui le dépose et avec la personne pour qui il est fait.\n'
    || E'Je me retire (je ne participe ni à l’audition, ni au vote, ni à la signature de la décision) si je suis : la personne elle-même, son conjoint, son parent ou son enfant, son frère ou sa sœur, son grand-parent ou son petit-enfant, une personne de son foyer, son associé ou son employeur, ou si j’ai aidé à préparer ce dossier. Pour un oncle, une tante, un neveu, une nièce ou un cousin, je le déclare et je suis la règle fixée par le bureau.\n'
    || E'Si un lien apparaît après cette déclaration, je le signale tout de suite et je me retire.\n'
    || E'Je garde pour moi tout ce que j’apprends de ce dossier — la situation de la famille, les montants, les échanges — pendant et après ma présence dans la commission. Je n’en parle à personne en dehors de la commission. Je ne copie ni ne transmets les pièces.\n'
    || E'Je signe cette déclaration dans l’application : la date, l’heure et la version du texte sont conservées.';
$$;

create or replace function public.avenir_ma_declaration(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; x avenir_declarations;
begin
  if not _est_commission() then raise exception 'Réservé à la commission du fonds d’avenir.'; end if;
  select * into d from dossiers_avenir where id = p_id;
  if d.id is null or d.statut = 'brouillon' then raise exception 'Dossier introuvable.'; end if;
  select * into x from avenir_declarations where dossier_id = p_id and profil_id = auth.uid();
  return jsonb_build_object('version', _avenir_version_declaration(), 'texte', _avenir_texte_declaration(d.numero),
    'motif_automatique', _avenir_motif_auto(p_id, auth.uid()),
    'signee', x.signe_le is not null, 'signe_le', x.signe_le, 'deport', x.deport, 'liens', to_jsonb(x.liens), 'precision', x.precision_lien);
end $$;

create or replace function public.declarer_liens_avenir(p_id uuid, p_liens text[], p_precision text, p_me_retirer boolean, p_version text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; auto text; liens text[] := coalesce(p_liens, '{}'); forts text[] := array['meme_foyer','conjoint','parent_enfant','frere_soeur','grand_parent','associe','accompagnant'];
        dep boolean; motif text; libelles text;
begin
  if not _est_commission() then raise exception 'Réservé à la commission du fonds d’avenir.'; end if;
  if p_version is distinct from _avenir_version_declaration() then
    raise exception 'Le texte de la déclaration a changé : relisez la nouvelle version, puis signez.'; end if;
  if exists (select 1 from unnest(liens) l where l not in ('meme_foyer','conjoint','parent_enfant','frere_soeur','grand_parent','associe','accompagnant','oncle_tante','cousin','autre')) then
    raise exception 'Lien inconnu.'; end if;
  if 'autre' = any(liens) and char_length(btrim(coalesce(p_precision, ''))) < 3 then raise exception 'Précisez le lien.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut not in ('depose','incomplet','instruction','audition','deliberation','reporte') then
    raise exception 'Ce dossier n’est plus à l’étude.'; end if;
  perform _avenir_rafraichir_deports(p_id);
  auto := _avenir_motif_auto(p_id, auth.uid());
  libelles := (select string_agg(case l when 'meme_foyer' then 'même foyer' when 'conjoint' then 'conjoint' when 'parent_enfant' then 'parent ou enfant'
                 when 'frere_soeur' then 'frère ou sœur' when 'grand_parent' then 'grand-parent ou petit-enfant' when 'associe' then 'associé ou employeur'
                 when 'accompagnant' then 'a aidé à préparer le dossier' when 'oncle_tante' then 'oncle, tante, neveu ou nièce' when 'cousin' then 'cousin'
                 else 'autre : ' || left(btrim(coalesce(p_precision, '')), 120) end, ', ') from unnest(liens) l);
  dep := auto is not null or liens && forts or coalesce(p_me_retirer, false)
      or ('oncle_tante' = any(liens) and coalesce((select valeur from reglages where cle = 'avenir_deport_oncles'), 'non') = 'oui');
  motif := case when auto is not null then auto when dep then coalesce(libelles, 'retrait volontaire') end;
  insert into avenir_declarations (dossier_id, profil_id, aucun_lien, liens, precision_lien, deport, deport_auto, motif_deport, version, empreinte)
  values (p_id, auth.uid(), cardinality(liens) = 0 and auto is null, liens, nullif(left(btrim(coalesce(p_precision, '')), 300), ''), dep,
          dep and auto is not null and not (liens && forts or coalesce(p_me_retirer, false) or ('oncle_tante' = any(liens) and coalesce((select valeur from reglages where cle = 'avenir_deport_oncles'), 'non') = 'oui')),
          motif, _avenir_version_declaration(), _avenir_sha256(_avenir_texte_declaration(d.numero)))
  on conflict (dossier_id, profil_id) do update set aucun_lien = excluded.aucun_lien, liens = excluded.liens, precision_lien = excluded.precision_lien,
    -- un retrait DÉCLARÉ ne s'annule pas ; un déport d'office suit le registre
    deport = excluded.deport or (avenir_declarations.deport and not avenir_declarations.deport_auto),
    deport_auto = excluded.deport_auto and not (avenir_declarations.deport and not avenir_declarations.deport_auto),
    motif_deport = case when avenir_declarations.deport and not avenir_declarations.deport_auto then avenir_declarations.motif_deport else excluded.motif_deport end,
    version = excluded.version, empreinte = excluded.empreinte, signe_le = now();
  if dep then
    insert into votes_avenir (dossier_id, votant, deport, deport_auto, notes, total, avis, commentaire)
    values (p_id, auth.uid(), true, (select x.deport_auto from avenir_declarations x where x.dossier_id = p_id and x.profil_id = auth.uid()), '{}', null, null, 'Déport : ' || motif)
    on conflict (dossier_id, votant) do update set deport = true, deport_auto = excluded.deport_auto, notes = '{}', total = null, avis = null, commentaire = excluded.commentaire, vote_le = now();
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'avenir_declaration_liens', 'dossiers_avenir', p_id::text,
          jsonb_build_object('deport', dep, 'version', _avenir_version_declaration()));
  return jsonb_build_object('deport', dep or exists (select 1 from avenir_declarations where dossier_id = p_id and profil_id = auth.uid() and deport), 'motif', motif);
end $$;

-- L'accompagnant du dossier (le membre qui a aidé à le préparer) : noté par la commission, il est déporté d'office
create or replace function public.noter_accompagnant_avenir(p_id uuid, p_profil uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir;
begin
  if not _avenir_pilote(p_id) then raise exception 'Les étapes sont conduites par la présidence, la trésorerie ou le secrétaire de séance.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut = 'brouillon' then raise exception 'Dossier introuvable.'; end if;
  if d.decide_le is not null and d.statut not in ('reporte') then raise exception 'La décision est prise : l’accompagnant ne se change plus.'; end if;
  update dossiers_avenir set accompagnant_id = p_profil, updated_at = now() where id = p_id;
  perform _avenir_rafraichir_deports(p_id);
end $$;

-- ---------------------------------------------------------------- 5. Documents émis
create or replace function public._avenir_emettre(p_dossier uuid, p_nature text, p_objet uuid, p_donnees jsonb, p_visible boolean, p_numero text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; num text;
begin
  if p_objet is not null and p_nature in ('attestation_versement','quittance','contrat') then
    select id into v from avenir_documents where nature = p_nature and objet_id = p_objet;
    if v is not null then return v; end if;
  end if;
  num := coalesce(p_numero, _avenir_numero(case p_nature when 'decision' then 'AV-D' when 'pv' then 'AV-PV' when 'attestation_versement' then 'AV-V'
           when 'quittance' then 'AV-Q' when 'rappel' then 'AV-R' when 'mise_en_demeure' then 'AV-MD' when 'attestation_fin' then 'AV-F'
           when 'mediation' then 'AV-M' when 'contrat' then 'AV-C' when 'echeancier' then 'AV-E' else 'AV-X' end));
  insert into avenir_documents (dossier_id, nature, numero, objet_id, donnees, empreinte, version, visible_beneficiaire, cree_par)
  values (p_dossier, p_nature, num, p_objet, p_donnees || jsonb_build_object('numero_document', num, 'modele', _avenir_modele_mention()),
          _avenir_sha256((p_donnees || jsonb_build_object('numero_document', num))::text), 'doc-v1-2026-12-29', coalesce(p_visible, false), auth.uid())
  returning id into v;
  return v;
end $$;

-- Votants et déportés d'un dossier (pour la décision et le PV)
create or replace function public._avenir_seance(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'votants', coalesce((select jsonb_agg(jsonb_build_object('nom', nom_affiche(v.votant), 'avis', v.avis, 'total', v.total) order by nom_affiche(v.votant))
                           from votes_avenir v where v.dossier_id = p_id and not v.deport and v.avis is not null and v.commission_au_vote), '[]'),
    'deports_leves', coalesce((select jsonb_agg(jsonb_build_object('nom', nom_affiche(l.profil_id), 'motif', l.motif, 'par', nom_affiche(l.leve_par)))
                           from avenir_deports_leves l where l.dossier_id = p_id and l.contresigne_le is not null), '[]'),
    'deportes', coalesce((select jsonb_agg(jsonb_build_object('nom', nom_affiche(v.votant), 'motif', coalesce(_avenir_motif_deport(p_id, v.votant), regexp_replace(coalesce(v.commentaire, ''), '^Déport : ', ''))) order by nom_affiche(v.votant))
                           from votes_avenir v where v.dossier_id = p_id and v.deport), '[]'),
    'pour', (select count(*) from votes_avenir v where v.dossier_id = p_id and not v.deport and v.commission_au_vote and v.avis in ('accord','accord_partiel')),
    'refus', (select count(*) from votes_avenir v where v.dossier_id = p_id and not v.deport and v.commission_au_vote and v.avis = 'refuse'),
    'report', (select count(*) from votes_avenir v where v.dossier_id = p_id and not v.deport and v.commission_au_vote and v.avis = 'reporte'),
    'moyenne', (select round(avg(v.total)) from votes_avenir v where v.dossier_id = p_id and not v.deport and v.total is not null),
    'quorum', _avenir_quorum());
$$;

-- Audition tenue (présents) : c'est elle qui ouvre le vote. Sans audition (le demandeur y renonce, urgence) : motif écrit.
create or replace function public.noter_audition_avenir(p_id uuid, p_presents text, p_sans_audition_motif text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir;
begin
  perform _avenir_rafraichir_deports(p_id);
  if not _avenir_pilote(p_id) then raise exception 'Les étapes sont conduites par la présidence, la trésorerie ou le secrétaire de séance.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut not in ('instruction','audition','reporte') then raise exception 'Ce dossier n’attend pas d’audition.'; end if;
  if _avenir_motif_deport(p_id, auth.uid()) is not null then raise exception 'Vous êtes déporté de ce dossier.'; end if;
  if nullif(btrim(coalesce(p_sans_audition_motif, '')), '') is null then
    if char_length(btrim(coalesce(p_presents, ''))) < 3 then raise exception 'Indiquez les présents à l’audition.'; end if;
    if d.audition_le is null then raise exception 'Aucune audition n’a été fixée : fixez-la d’abord (convocation), ou notez pourquoi il n’y en a pas.'; end if;
    if d.audition_le > now() then raise exception 'L’audition n’a pas encore eu lieu.'; end if;
  elsif char_length(btrim(p_sans_audition_motif)) < 10 then raise exception 'Expliquez pourquoi il n’y a pas d’audition.';
  end if;
  update dossiers_avenir set audition_tenue_le = now(), audition_presents = nullif(left(btrim(coalesce(p_presents, '')), 500), ''),
         sans_audition_motif = nullif(left(btrim(coalesce(p_sans_audition_motif, '')), 500), ''),
         statut = case when statut = 'instruction' then 'audition' else statut end, updated_at = now() where id = p_id;
  perform _avenir_journal(p_id, 'avenir_audition_tenue', jsonb_build_object('presents', left(btrim(coalesce(p_presents, '')), 500), 'sans_audition', p_sans_audition_motif is not null));
  perform notifier(array(select x from unnest(_commission_avenir()) x where _avenir_motif_deport(p_id, x) is null
                           and not exists (select 1 from votes_avenir v where v.dossier_id = p_id and v.votant = x)),
    'avenir.vote', 'Fonds d’avenir : vote ouvert', 'Dossier ' || coalesce(d.numero, '') || ' : l’audition est tenue, votre vote est attendu.',
    '/admin#avenir', 'avenir:' || p_id || ':vote-ouvert', 1::smallint);
end $$;

-- ---------------------------------------------------------------- 6. Vote (déclaration obligatoire, déport automatique)
create or replace function public.voter_avenir(p_id uuid, p_deport boolean, p_notes jsonb, p_avis text, p_commentaire text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) déclaration de liens signée avant de voter ; déport automatique (accompagnant, référent, famille élargie)
declare d dossiers_avenir; motif text; t int; nv int; q int; decl avenir_declarations;
begin
  if not _est_commission() then raise exception 'Réservé à la commission du fonds d’avenir.'; end if;
  select * into d from dossiers_avenir where id = p_id;
  if d.id is null or d.statut not in ('instruction','audition','deliberation','reporte') then raise exception 'Ce dossier n’est pas au vote.'; end if;
  if d.profil_id = auth.uid() then raise exception 'Vous ne pouvez pas voter sur votre propre dossier.'; end if;
  perform _avenir_rafraichir_deports(p_id);
  motif := _avenir_motif_auto(p_id, auth.uid());
  select * into decl from avenir_declarations where dossier_id = p_id and profil_id = auth.uid();
  if coalesce(p_deport, false) then
    -- « Je me retire » : retrait déclaré, définitif pour ce dossier
    motif := coalesce(motif, decl.motif_deport, 'retrait déclaré');
    insert into votes_avenir (dossier_id, votant, deport, deport_auto, notes, total, avis, commentaire)
    values (p_id, auth.uid(), true, false, '{}', null, null, 'Déport : ' || motif)
    on conflict (dossier_id, votant) do update set deport = true, deport_auto = false, notes = '{}', total = null, avis = null, commentaire = excluded.commentaire, vote_le = now();
    insert into avenir_declarations (dossier_id, profil_id, aucun_lien, liens, deport, deport_auto, motif_deport, version, empreinte)
    values (p_id, auth.uid(), false, '{}', true, false, motif, _avenir_version_declaration(), _avenir_sha256(_avenir_texte_declaration(d.numero)))
    on conflict (dossier_id, profil_id) do update set deport = true, deport_auto = false, motif_deport = coalesce(avenir_declarations.motif_deport, excluded.motif_deport);
    perform _avenir_journal(p_id, 'avenir_deport', jsonb_build_object('motif', motif));
    return;
  end if;
  if motif is not null or coalesce(decl.deport, false) then
    raise exception 'Vous êtes déporté de ce dossier (%) : votre vote ne peut pas être enregistré. Si ce lien est une erreur, le président peut lever le déport.',
      coalesce(motif, decl.motif_deport, 'retrait déclaré') using hint = 'dk_avenir_deporte';
  end if;
  if decl.signe_le is null then raise exception 'Signez d’abord votre déclaration de liens pour ce dossier.' using hint = 'dk_avenir_declaration'; end if;
  if d.audition_tenue_le is null then
    raise exception 'Le vote s’ouvre quand l’audition est notée comme tenue (ou que la commission a noté pourquoi il n’y en a pas).' using hint = 'dk_avenir_audition';
  end if;
  if p_avis not in ('accord','accord_partiel','reporte','refuse') then raise exception 'Choisissez un avis.'; end if;
  select coalesce(sum(least(greatest(value::int, 0), case key when 'besoin' then 25 when 'utilite' then 20 when 'preparation' then 15
            when 'efforts' then 15 when 'remboursement' then 10 when 'engagement' then 10 when 'audition' then 5 else 0 end)), 0)::int
    into t from jsonb_each_text(coalesce(p_notes,'{}')) where value ~ '^\d+$';
  insert into votes_avenir (dossier_id, votant, deport, notes, total, avis, commentaire)
  values (p_id, auth.uid(), false, coalesce(p_notes,'{}'), t, p_avis, nullif(left(trim(coalesce(p_commentaire,'')),1000),''))
  on conflict (dossier_id, votant) do update set deport = false, notes = excluded.notes, total = excluded.total, avis = excluded.avis,
    commentaire = excluded.commentaire, vote_le = now()
  where not votes_avenir.deport;        -- un retrait déclaré ne redevient jamais un vote
  get diagnostics nv = row_count;
  if nv = 0 then raise exception 'Vous vous êtes retiré de ce dossier : votre vote ne peut pas être enregistré.'; end if;
  perform _avenir_journal(p_id, 'avenir_vote', jsonb_build_object('avis', p_avis, 'total', t));
  select count(*) into nv from votes_avenir where dossier_id = p_id and not deport and avis is not null and commission_au_vote;
  q := _avenir_quorum();
  if nv >= q then
    update dossiers_avenir set statut = 'deliberation', updated_at = now()
     where id = p_id and statut in ('instruction','audition') and (audition_le is null or audition_le <= now());
  end if;
end $$;

-- ---------------------------------------------------------------- 7. Le contrat (texte figé en base)
create or replace function public._avenir_version_contrat() returns text
language sql immutable set search_path = public, pg_temp as $$ select 'contrat-v2-2026-12-29'::text $$;

-- Texte complet du contrat. Mise en forme légère : « # » titre, « ## » intertitre, « - » liste, « > » encadré.
create or replace function public._avenir_texte_contrat(p_id uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; p profils; a adresses_postales; t text; m numeric; n int; der numeric; jour int; adr text; pour text; modele text;
        typ text; presta text;
begin
  select * into d from dossiers_avenir where id = p_id;
  select * into p from profils where id = d.profil_id;
  select * into a from adresses_postales where profil_id = d.profil_id;
  modele := _avenir_modele_mention();
  jour := coalesce(nullif((select valeur from reglages where cle = 'avenir_jour_echeance'), '')::int, 5);
  m := _avenir_mensualite(d.montant_pret, d.duree_mois);
  n := case when m > 0 then ceil(d.montant_pret / m)::int else 0 end;
  der := case when n > 0 then d.montant_pret - m * (n - 1) else 0 end;
  adr := case when a.profil_id is not null
              then 'demeurant ' || a.adresse || coalesce(', ' || nullif(a.complement, ''), '') || ', ' || coalesce(a.code_postal || ' ', '') || a.ville
                   || case when a.pays is distinct from 'France' then ' (' || a.pays || ')' else '' end
              else 'dont l’adresse est celle connue de la maison' end;
  pour := case when d.beneficiaire is not null
               then ', agissant pour le projet de ' || d.beneficiaire || case when d.beneficiaire_mineur then ', enfant mineur dont il ou elle est le représentant légal' else '' end
               else '' end;
  typ := case d.type when 'permis' then 'permis de conduire' when 'etudes' then 'études ou formation' when 'logement' then 'logement'
           when 'outil' then 'outil de travail' when 'entreprise' then 'création d’activité' when 'pret_bancaire' then 'préparation d’un prêt bancaire'
           when 'village' then 'projet au village' else 'projet' end;
  presta := coalesce(nullif(btrim(d.prestataire), ''), 'le prestataire indiqué au dossier');
  if d.montant_pret > 0 then
    t := '# Contrat de prêt sans intérêt' || E'\n'
      || 'Fonds d’avenir · dossier ' || coalesce(d.numero, '') || ' · ' || _avenir_version_contrat() || E'\n'
      || coalesce('> ' || modele || E'\n', '')
      || E'## Entre\n'
      || 'Diémé Kunda, association régie par la loi du 1er juillet 1901 (organisation familiale), déclarée sous le numéro RNA W952016533, dont le siège est à Deuil-la-Barre (Val-d’Oise), représentée par sa présidence, ci-après « la maison » ;' || E'\n'
      || E'## Et\n'
      || nom_affiche(p.id) || coalesce(', membre n° ' || p.numero_membre, '') || ', ' || adr || pour || ', ci-après « l’emprunteur ».' || E'\n'
      || E'## 1. L’objet du prêt\n'
      || 'Par décision de la commission du Fonds d’avenir du ' || to_char(coalesce(d.decide_le, now()) at time zone 'Europe/Paris', 'DD/MM/YYYY')
      || ', la maison soutient le projet « ' || d.titre || ' » (' || typ || ').'
      || case when d.montant_aide > 0 then ' Une part de ' || _avenir_en_chiffres(d.montant_aide) || ' est donnée : elle ne se rembourse pas.' else '' end
      || ' Une part de ' || _avenir_en_chiffres(d.montant_pret) || ' (' || _avenir_en_lettres(d.montant_pret) || ') est prêtée : c’est l’objet de ce contrat.' || E'\n'
      || E'## 2. L’argent est versé au prestataire\n'
      || 'La maison verse la somme directement à ' || presta || ', sur facture ou devis, en une ou deux fois. Aucune somme n’est remise en espèces à l’emprunteur. Chaque versement donne lieu à une attestation, visible dans l’espace de l’emprunteur. L’emprunteur ne doit que ce qui a été réellement versé.' || E'\n'
      || E'## 3. Sans intérêt, sans frais, sans pénalité\n'
      || 'Le prêt est gratuit : aucun intérêt (taux de 0 %), aucun frais de dossier, aucune pénalité de retard, aucune caution ni garantie n’est demandée.' || E'\n'
      || E'## 4. Le remboursement\n'
      || 'L’emprunteur rembourse ' || _avenir_en_chiffres(d.montant_pret) || ' en ' || n || ' mensualité' || case when n > 1 then 's' else '' end
      || case when n > 1 and der <> m then ' : ' || (n - 1) || ' de ' || _avenir_en_chiffres(m) || ' et une dernière de ' || _avenir_en_chiffres(der)
              else ' de ' || _avenir_en_chiffres(m) end || '.'
      || ' La première mensualité est due le ' || jour || ' du ' || case when d.differe_mois + 1 = 1 then 'mois' else (d.differe_mois + 1) || 'e mois' end
      || ' qui suit le versement complet du prêt' || case when d.differe_mois > 0 then ' (différé de ' || d.differe_mois || ' mois)' else '' end || '.'
      || ' Un échéancier daté est alors remis dans l’espace de l’emprunteur : il fait partie du contrat. La durée du remboursement ne dépasse jamais 48 mois.' || E'\n'
      || '- Par virement, de préférence un virement permanent, sur le compte de la maison dont les coordonnées figurent dans l’espace membre ; ou par tout autre moyen accepté par la trésorerie.' || E'\n'
      || '- Chaque remboursement reçu donne lieu à une quittance, visible dans l’espace de l’emprunteur.' || E'\n'
      || '- Le prêt ne se rembourse jamais en heures de bénévolat. Si l’emprunteur reçoit un salaire ou un paiement de la maison, une retenue n’est possible qu’avec son accord écrit séparé (et, sur un salaire, dans la limite d’un dixième).' || E'\n'
      || E'## 5. Rembourser plus tôt\n'
      || 'L’emprunteur peut rembourser tout ou partie du prêt à tout moment, sans frais. Une somme versée en avance compte pour les mensualités suivantes.' || E'\n'
      || E'## 6. En cas de difficulté\n'
      || 'Perte d’emploi, maladie, coup dur : l’emprunteur prévient la trésorerie depuis son espace. Sur sa demande, la commission peut suspendre les mensualités (jusqu’à 12 mois à la fois) ou allonger la durée, sans frais, par une réponse écrite. Ces échanges restent confidentiels.' || E'\n'
      || E'## 7. Si une mensualité n’est pas payée\n'
      || '- 15 jours après l’échéance : un rappel bienveillant dans l’espace de l’emprunteur.' || E'\n'
      || '- Après un mois : un appel d’un membre de la trésorerie, pour comprendre et trouver une solution.' || E'\n'
      || '- Après trois mois : une médiation familiale, avec un aîné choisi d’un commun accord.' || E'\n'
      || '- Après six mois sans solution : le président peut adresser une mise en demeure. Le bureau décide ensuite de renoncer au reste dû ou d’en demander le paiement par les voies légales (injonction de payer).' || E'\n'
      || 'Aucune pénalité n’est jamais ajoutée. Le nom de l’emprunteur n’est jamais affiché ni communiqué en dehors de la commission et du bureau.' || E'\n'
      || E'## 8. Si la situation change\n'
      || 'Si le projet s’arrête, l’emprunteur prévient la commission : ce qui n’a pas été versé ne l’est pas, et ce que le prestataire rembourse revient au fonds. Si l’emprunteur quitte la maison, le prêt reste dû selon l’échéancier. En cas de décès de l’emprunteur, le bureau examine la situation avec la famille et peut renoncer au reste dû.' || E'\n'
      || case when d.montant_pret > 5000 then E'## 9. Déclaration à l’administration fiscale\n'
              || 'Le prêt dépasse 5 000 € : il est déclaré à l’administration fiscale sur le formulaire n° 2062, comme la loi le demande. La maison aide l’emprunteur pour cette formalité.' || E'\n' else '' end
      || E'## ' || case when d.montant_pret > 5000 then '10' else '9' end || E'. Données personnelles\n'
      || 'La maison utilise les informations de ce contrat (identité, adresse, montants, échéancier, remboursements) pour gérer le prêt, et pour rien d’autre. Seuls la commission du Fonds d’avenir, la trésorerie et, en cas de difficulté, le bureau et l’avocate de la maison y ont accès. Elles sont conservées jusqu’à cinq ans après le dernier remboursement, puis effacées. L’emprunteur peut y accéder, les faire corriger, et poser toute question à contactdiemekunda@gmail.com ; il peut aussi s’adresser à la CNIL.' || E'\n'
      || E'## ' || case when d.montant_pret > 5000 then '11' else '10' end || E'. Signature\n'
      || 'Le contrat est signé par l’emprunteur, qui écrit lui-même la mention ci-dessous, puis par la présidence : soit dans l’application de la maison, soit à la main sur deux exemplaires papier. Signé dans l’application, la maison conserve le texte signé, sa version, son empreinte numérique (SHA-256), la date et l’heure de chaque signature ; les deux parties conviennent que ces éléments font preuve entre elles (article 1368 du Code civil).' || E'\n'
      || E'## ' || case when d.montant_pret > 5000 then '12' else '11' end || E'. En cas de désaccord\n'
      || 'Les parties cherchent d’abord un accord amiable, par la médiation familiale. À défaut, le tribunal compétent est saisi. Le contrat est soumis à la loi française.' || E'\n'
      || E'## Mention écrite par l’emprunteur\n'
      || '> Bon pour reconnaissance de dette de la somme de ' || _avenir_en_lettres(d.montant_pret) || ' (' || _avenir_en_chiffres(d.montant_pret) || ').' || E'\n';
  else
    t := '# Convention d’aide' || E'\n'
      || 'Fonds d’avenir · dossier ' || coalesce(d.numero, '') || ' · ' || _avenir_version_contrat() || E'\n'
      || coalesce('> ' || modele || E'\n', '')
      || E'## Entre\n'
      || 'Diémé Kunda, association régie par la loi du 1er juillet 1901 (organisation familiale), déclarée sous le numéro RNA W952016533, dont le siège est à Deuil-la-Barre (Val-d’Oise), représentée par sa présidence, ci-après « la maison » ;' || E'\n'
      || E'## Et\n'
      || nom_affiche(p.id) || coalesce(', membre n° ' || p.numero_membre, '') || ', ' || adr || pour || ', ci-après « le bénéficiaire ».' || E'\n'
      || E'## 1. L’aide\n'
      || 'Par décision de la commission du Fonds d’avenir du ' || to_char(coalesce(d.decide_le, now()) at time zone 'Europe/Paris', 'DD/MM/YYYY')
      || ', la maison donne ' || _avenir_en_chiffres(d.montant_aide) || ' (' || _avenir_en_lettres(d.montant_aide) || ') pour le projet « ' || d.titre || ' » (' || typ || '). Cette aide ne se rembourse pas.' || E'\n'
      || E'## 2. L’argent est versé au prestataire\n'
      || 'La maison verse la somme directement à ' || presta || ', sur facture ou devis, en une ou deux fois. Aucune somme n’est remise en espèces. Chaque versement donne lieu à une attestation dans l’espace du bénéficiaire.' || E'\n'
      || E'## 3. Données personnelles\n'
      || 'La maison utilise ces informations pour gérer l’aide, et pour rien d’autre. Seuls la commission du Fonds d’avenir, la trésorerie et le bureau y ont accès. Elles sont conservées cinq ans après le dernier versement. Questions et droits : contactdiemekunda@gmail.com, ou la CNIL.' || E'\n'
      || E'## 4. Signature\n'
      || 'La convention est signée par le bénéficiaire puis par la présidence, dans l’application de la maison ou à la main sur deux exemplaires papier. Signée dans l’application, la maison conserve le texte signé, sa version, son empreinte numérique (SHA-256), la date et l’heure de chaque signature.' || E'\n';
  end if;
  t := t
    || E'# Charte d’engagement du Fonds d’avenir\n'
    || 'Ces engagements sont moraux : ils disent comment la famille s’entraide. Ils ne créent pas de dette.' || E'\n'
    || '- J’utilise l’aide de la maison pour le projet que j’ai présenté, et pour rien d’autre.' || E'\n'
    || '- Je donne des nouvelles à la commission : où j’en suis à mi-parcours, et le résultat (permis obtenu, diplôme, logement, activité lancée).' || E'\n'
    || '- Je préviens tout de suite si le projet change, s’arrête ou prend du retard.' || E'\n'
    || case when d.montant_pret > 0 then '- Je rembourse ce qui m’a été prêté, à mon rythme convenu : chaque euro rendu aide le suivant.' || E'\n' else '' end
    || '- Je garde la discrétion sur les aides des autres, comme la maison garde la discrétion sur la mienne.' || E'\n'
    || '- Si je le peux un jour, je donne à mon tour de mon temps ou de mon expérience à un plus jeune.' || E'\n';
  return t;
end $$;

-- Prépare (ou refait, tant que personne n'a signé) le contrat d'un dossier accordé
create or replace function public._avenir_preparer_contrat(p_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; c avenir_contrats; t text; v uuid;
begin
  select * into d from dossiers_avenir where id = p_id;
  select * into c from avenir_contrats where dossier_id = p_id and annule_le is null;
  if c.id is not null and c.signe_le is not null then raise exception 'Le contrat est déjà signé : il ne se refait pas.'; end if;
  if c.id is not null then update avenir_contrats set annule_le = now(), annule_motif = 'remplacé avant signature' where id = c.id; end if;
  t := _avenir_texte_contrat(p_id);
  insert into avenir_contrats (dossier_id, nature, version, texte, empreinte, montant_aide, montant_pret, duree_mois, differe_mois, mensualite, mention_attendue, prepare_par)
  values (p_id, case when d.montant_pret > 0 then 'pret' else 'aide' end, _avenir_version_contrat(), t, _avenir_sha256(t),
          d.montant_aide, d.montant_pret, d.duree_mois, d.differe_mois, _avenir_mensualite(d.montant_pret, d.duree_mois),
          case when d.montant_pret > 0 then 'Bon pour reconnaissance de dette de la somme de ' || _avenir_en_lettres(d.montant_pret) || ' (' || _avenir_en_chiffres(d.montant_pret) || ').' end,
          auth.uid())
  returning id into v;
  return v;
end $$;

create or replace function public._avenir_contexte() returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare h json;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  return jsonb_strip_nulls(jsonb_build_object('navigateur', left(h->>'user-agent', 300),
    'adresse_ip', left(coalesce(split_part(h->>'x-forwarded-for', ',', 1), h->>'x-real-ip'), 60), 'heure_serveur', now()));
end $$;

-- ---------------------------------------------------------------- 8. Décision (présidence ou trésorerie ; égalité = report ; accord → contrat à signer)
drop function if exists public.decider_avenir(uuid,text,numeric,numeric,text,text,integer,integer,text);
create or replace function public.decider_avenir(p_id uuid, p_decision text, p_aide numeric, p_pret numeric, p_motifs text,
  p_conditions text default null, p_differe integer default 0, p_duree integer default 0, p_motif_ecart text default null,
  p_conditions_suspensives text default null, p_conditions_avant date default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) signée par la présidence ou la trésorerie (titulaires) non déportées ; égalité = report ; accord → CONTRAT À SIGNER
declare d dossiers_avenir; nv int; q int; tb jsonb; nfav int; nref int; nrep int; nmien int; mx int; egalite boolean; contraire boolean;
        motif text; dec text := p_decision; tot numeric; seance jsonb; doc uuid;
begin
  perform _avenir_rafraichir_deports(p_id);
  if _avenir_signataire(p_id) is null then raise exception 'La décision est signée par le président ou la trésorière (un adjoint seulement si le titulaire est absent ou déporté).'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut not in ('instruction','audition','deliberation','reporte') then raise exception 'Ce dossier n’attend pas de décision.'; end if;
  if dec not in ('accorde','accorde_partiel','reporte','refuse') then raise exception 'Décision inconnue.'; end if;
  if d.profil_id = auth.uid() then raise exception 'Vous ne pouvez pas signer la décision de votre propre dossier.'; end if;
  motif := _avenir_motif_deport(p_id, auth.uid());
  if motif is not null or exists (select 1 from votes_avenir where dossier_id = p_id and votant = auth.uid() and deport) then
    raise exception 'Vous êtes déporté de ce dossier (%) : la décision doit être signée par un autre membre (présidence ou trésorerie).', coalesce(motif, 'retrait déclaré');
  end if;
  if not exists (select 1 from avenir_declarations where dossier_id = p_id and profil_id = auth.uid()) then
    raise exception 'Signez d’abord votre déclaration de liens pour ce dossier.' using hint = 'dk_avenir_declaration';
  end if;
  if d.audition_tenue_le is null then raise exception 'La décision se prend après l’audition, notée comme tenue.'; end if;
  tb := avenir_tableau(); q := (tb->>'quorum')::int;
  select count(*) into nv from votes_avenir where dossier_id = p_id and not deport and avis is not null and commission_au_vote;
  if nv < q then raise exception 'Il faut % votes (hors déport) de membres de la commission avant de décider : % pour l’instant.', q, nv; end if;
  if coalesce(trim(p_motifs),'') = '' then raise exception 'Écrivez les motifs de la décision (2 à 4 lignes).'; end if;
  select count(*) filter (where avis in ('accord','accord_partiel')), count(*) filter (where avis = 'refuse'), count(*) filter (where avis = 'reporte')
    into nfav, nref, nrep from votes_avenir where dossier_id = p_id and not deport and avis is not null and commission_au_vote;
  mx := greatest(nfav, nref, nrep);
  egalite := ((nfav = mx)::int + (nref = mx)::int + (nrep = mx)::int) > 1;
  if egalite and dec <> 'reporte' then
    raise exception 'Égalité des voix (% pour, % refus, % report) : le règlement prévoit le report du dossier.', nfav, nref, nrep;
  end if;
  nmien := case when dec in ('accorde','accorde_partiel') then nfav when dec = 'refuse' then nref else nrep end;
  contraire := not egalite and nmien < mx;
  if contraire and dec <> 'reporte' then
    raise exception 'La décision suit la majorité des votes (% pour, % refus, % report). Seul un report peut s’en écarter, avec un motif.', nfav, nref, nrep;
  end if;
  if contraire and char_length(btrim(coalesce(p_motif_ecart, ''))) < 20 then
    raise exception 'Cette décision va contre la majorité des votes (% pour, % refus, % report). Expliquez pourquoi (20 caractères au moins).', nfav, nref, nrep;
  end if;
  tot := coalesce(p_aide,0) + coalesce(p_pret,0);
  if dec in ('accorde','accorde_partiel') then
    if coalesce(p_aide,0) < 0 or coalesce(p_pret,0) < 0 or tot <= 0 then raise exception 'Indiquez le montant donné et/ou prêté.'; end if;
    if tot > (tb->>'plafond')::numeric then
      raise exception 'Le montant dépasse le plafond : % € (% %% du fonds disponible).', tb->>'plafond', tb->>'plafond_pct'; end if;
    if d.montant_demande is not null and d.montant_demande > 0 and tot > d.montant_demande then
      raise exception 'Le montant accordé (% €) dépasse le montant demandé (% €).', tot, d.montant_demande; end if;
    if coalesce(p_pret,0) > 0 and coalesce(p_duree,0) not between 1 and 48 then raise exception 'Indiquez la durée de remboursement du prêt (1 à 48 mois).'; end if;
    if coalesce(p_differe,0) not between 0 and 12 then raise exception 'Le différé va de 0 à 12 mois.'; end if;
    if dec = 'accorde' and d.montant_demande is not null and tot < d.montant_demande then dec := 'accorde_partiel'; end if;
    if nullif(btrim(coalesce(p_conditions_suspensives, '')), '') is not null and (p_conditions_avant is null or p_conditions_avant <= current_date) then
      raise exception 'Une condition suspensive a une date limite (dans le futur) : au-delà, l’accord tombe et le montant est libéré.'; end if;
  end if;
  update dossiers_avenir set statut = case when dec in ('accorde','accorde_partiel') then 'contrat_a_signer' else dec end,
    decision = dec,
    montant_aide = case when dec in ('accorde','accorde_partiel') then coalesce(p_aide,0) else 0 end,
    montant_pret = case when dec in ('accorde','accorde_partiel') then coalesce(p_pret,0) else 0 end,
    differe_mois = case when coalesce(p_pret,0) > 0 then coalesce(p_differe,0) else 0 end,
    duree_mois = case when coalesce(p_pret,0) > 0 then coalesce(p_duree,0) else 0 end,
    motifs = left(trim(p_motifs),2000), conditions = nullif(left(trim(coalesce(p_conditions,'')),2000),''),
    ecart_majorite_motif = case when contraire then left(btrim(p_motif_ecart), 1000) end,
    conditions_suspensives = case when dec in ('accorde','accorde_partiel') then nullif(left(btrim(coalesce(p_conditions_suspensives, '')), 600), '') end,
    conditions_avant = case when dec in ('accorde','accorde_partiel') and nullif(btrim(coalesce(p_conditions_suspensives, '')), '') is not null then p_conditions_avant end,
    conditions_levees_le = null, conditions_justificatif = null, conditions_issue = null, conditions_contresigne_par = null,
    conditions_proposition = null, conditions_propose_par = null, conditions_propose_le = null, conditions_propose_qualite = null, conditions_propose_texte = null,
    decide_le = now(), decide_par = auth.uid(), updated_at = now() where id = p_id;
  select * into d from dossiers_avenir where id = p_id;
  if contraire then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'decision_contre_majorite', 'dossier_avenir', p_id::text,
            jsonb_build_object('decision', dec, 'pour', nfav, 'refus', nref, 'report', nrep, 'motif', left(btrim(p_motif_ecart), 1000)));
  end if;
  if dec in ('accorde','accorde_partiel') then perform _avenir_preparer_contrat(p_id); end if;
  perform _avenir_journal(p_id, 'avenir_decision', jsonb_build_object('decision', dec, 'pour', nfav, 'refus', nref, 'report', nrep));
  seance := _avenir_seance(p_id);
  select _avenir_emettre(p_id, 'decision', null, jsonb_build_object(
    'dossier', d.numero, 'demandeur', nom_affiche(d.profil_id), 'beneficiaire', d.beneficiaire, 'titre', d.titre, 'type', d.type,
    'montant_demande', d.montant_demande, 'cout_total', d.cout_total, 'depose_le', d.depose_le, 'audition_le', d.audition_le,
    'decide_le', d.decide_le, 'decision', dec, 'montant_aide', d.montant_aide, 'montant_pret', d.montant_pret,
    'duree_mois', d.duree_mois, 'differe_mois', d.differe_mois, 'mensualite', _avenir_mensualite(d.montant_pret, d.duree_mois),
    'motifs', d.motifs, 'conditions', d.conditions, 'contre_majorite', contraire,
    'signataire', nom_affiche(auth.uid()), 'qualite', case _avenir_signataire(p_id) when 'presidence' then 'pour la présidence' else 'pour la trésorerie' end,
    'conditions_suspensives', d.conditions_suspensives, 'conditions_avant', d.conditions_avant,
    'deports_leves', jsonb_array_length(coalesce(seance->'deports_leves', '[]'::jsonb)),
    'votants', seance->'votants', 'deportes', seance->'deportes', 'pour', seance->'pour', 'refus', seance->'refus', 'report', seance->'report'), true) into doc;
  -- notification de décision : à part, jamais regroupée (adresse propre au document), avec le résultat
  perform notifier(array[d.profil_id], 'avenir.decision',
    'Fonds d’avenir : décision — ' || case dec when 'accorde' then 'accord' when 'accorde_partiel' then 'accord en partie' when 'reporte' then 'report' else 'pas retenu' end,
    case when dec in ('accorde','accorde_partiel') then 'La décision écrite et votre contrat à signer sont dans votre espace.' else 'La décision écrite, ses raisons et nos conseils sont dans votre espace.' end,
    '/espace?decision=' || doc || '#projet', 'avenir:' || d.id || ':decision:' || doc, 1::smallint);
end $$;

-- ---------------------------------------------------------------- 9. Signatures
-- Le contrat d'un dossier : pour le bénéficiaire ou la commission
create or replace function public.avenir_contrat(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; c avenir_contrats; moi boolean;
begin
  select * into d from dossiers_avenir where id = p_id;
  moi := d.profil_id = auth.uid();
  if d.id is null or not (moi or _avenir_lecteur(p_id)) then raise exception 'Contrat introuvable.'; end if;
  select * into c from avenir_contrats where dossier_id = p_id and annule_le is null;
  if c.id is null then return null; end if;
  return jsonb_build_object('id', c.id, 'nature', c.nature, 'version', c.version, 'texte', c.texte, 'empreinte', c.empreinte,
    'montant_pret', c.montant_pret, 'montant_aide', c.montant_aide, 'duree_mois', c.duree_mois, 'differe_mois', c.differe_mois, 'mensualite', c.mensualite,
    'mention_attendue', c.mention_attendue, 'prepare_le', c.prepare_le,
    'signe_le', c.signe_le, 'signe_par', nom_affiche(c.signe_par), 'mention', c.mention, 'signature_image', c.signature_image,
    'contresigne_le', c.contresigne_le, 'contresigne_par', nom_affiche(c.contresigne_par), 'contresignature_image', c.contresignature_image,
    'dossier', d.numero, 'emprunteur', nom_affiche(d.profil_id), 'moi_beneficiaire', moi,
    'peut_contresigner', not moi and _avenir_signataire(p_id) = 'presidence' and c.signe_le is not null and c.contresigne_le is null
                         and _avenir_motif_deport(p_id, auth.uid()) is null);
end $$;

create or replace function public.signer_contrat_avenir(p_id uuid, p_empreinte text, p_mention text, p_signature text, p_lu boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; c avenir_contrats;
begin
  select * into d from dossiers_avenir where id = p_id and profil_id = auth.uid() for update;
  if d.id is null then raise exception 'Dossier introuvable.'; end if;
  if d.statut <> 'contrat_a_signer' then raise exception 'Ce dossier n’attend pas de signature.'; end if;
  if est_mineur(auth.uid()) then raise exception 'Le contrat est signé par un adulte (le représentant légal pour un mineur).'; end if;
  select * into c from avenir_contrats where dossier_id = p_id and annule_le is null for update;
  if c.id is null then raise exception 'Le contrat n’est pas encore prêt.'; end if;
  if c.signe_le is not null then raise exception 'Vous avez déjà signé ce contrat.'; end if;
  if p_empreinte is distinct from c.empreinte then
    raise exception 'Le texte du contrat a changé depuis que vous l’avez ouvert : relisez-le, puis signez.' using hint = 'dk_avenir_texte_change'; end if;
  if not coalesce(p_lu, false) then raise exception 'Cochez « J’ai lu le contrat et la charte ».'; end if;
  if p_signature is null or p_signature not like 'data:image/png;base64,%' or char_length(p_signature) > 300000 then
    raise exception 'Signez dans le cadre avec le doigt ou la souris.'; end if;
  if c.montant_pret > 0 and not _avenir_mention_ok(p_mention, c.montant_pret) then
    raise exception 'Écrivez vous-même la somme en toutes lettres ET en chiffres : « %».', c.mention_attendue using hint = 'dk_avenir_mention';
  end if;
  update avenir_contrats set signe_par = auth.uid(), signe_le = now(), mention = left(btrim(coalesce(p_mention, '')), 400),
         signature_image = p_signature, signe_contexte = _avenir_contexte() where id = c.id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'avenir_contrat_signe', 'dossiers_avenir', p_id::text,
          jsonb_build_object('contrat', c.id, 'version', c.version, 'empreinte', c.empreinte));
  perform notifier(array(select x from unnest(_commission_avenir()) x where _place_argent(x) = 'presidence' and x is distinct from d.profil_id and _avenir_motif_deport(d.id, x) is null),
    'avenir.contrat', 'Fonds d’avenir : contrat à contresigner', 'Dossier ' || coalesce(d.numero, '') || ' : le bénéficiaire a signé.',
    '/admin#avenir', 'avenir:' || d.id || ':signe', 1::smallint);
  return jsonb_build_object('signe_le', now(), 'empreinte', c.empreinte);
end $$;

create or replace function public.contresigner_contrat_avenir(p_id uuid, p_empreinte text, p_signature text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; c avenir_contrats; motif text;
begin
  if _avenir_signataire(p_id) is distinct from 'presidence' then raise exception 'Le contrat est contresigné par le président (le vice-président seulement s’il est absent ou déporté).'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut <> 'contrat_a_signer' then raise exception 'Ce dossier n’attend pas de contresignature.'; end if;
  if d.profil_id = auth.uid() then raise exception 'Vous ne pouvez pas contresigner votre propre contrat.'; end if;
  motif := _avenir_motif_deport(p_id, auth.uid());
  if motif is not null then raise exception 'Vous êtes déporté de ce dossier (%) : un autre membre de la présidence contresigne.', motif; end if;
  select * into c from avenir_contrats where dossier_id = p_id and annule_le is null for update;
  if c.id is null or c.signe_le is null then raise exception 'Le bénéficiaire n’a pas encore signé.'; end if;
  if c.contresigne_le is not null then raise exception 'Le contrat est déjà contresigné.'; end if;
  if p_empreinte is distinct from c.empreinte then raise exception 'Le texte du contrat a changé : rechargez la page.'; end if;
  if p_signature is null or p_signature not like 'data:image/png;base64,%' or char_length(p_signature) > 300000 then
    raise exception 'Signez dans le cadre avec le doigt ou la souris.'; end if;
  update avenir_contrats set contresigne_par = auth.uid(), contresigne_le = now(), contresignature_image = p_signature where id = c.id;
  update dossiers_avenir set statut = coalesce(decision, 'accorde'), updated_at = now() where id = p_id;
  perform _avenir_emettre(p_id, 'contrat', c.id, jsonb_build_object('dossier', d.numero, 'contrat', c.id, 'version', c.version, 'empreinte', c.empreinte,
    'signe_le', c.signe_le, 'contresigne_le', now(), 'emprunteur', nom_affiche(d.profil_id), 'contresigne_par', nom_affiche(auth.uid())), true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'avenir_contrat_contresigne', 'dossiers_avenir', p_id::text,
          jsonb_build_object('contrat', c.id, 'version', c.version, 'empreinte', c.empreinte));
  return jsonb_build_object('contresigne_le', now());
end $$;

-- Le bénéficiaire renonce avant d'avoir signé : le dossier est clos, rien n'est versé
create or replace function public.renoncer_aide_avenir(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update dossiers_avenir set statut = 'clos', fin_motif = 'Le bénéficiaire a renoncé avant de signer.', clos_le = now(), updated_at = now()
   where id = p_id and profil_id = auth.uid() and statut = 'contrat_a_signer';
  if not found then raise exception 'Ce dossier ne peut plus être clos ainsi.'; end if;
  update avenir_contrats set annule_le = now(), annule_motif = 'renonciation du bénéficiaire' where dossier_id = p_id and annule_le is null and signe_le is null;
end $$;

-- Conditions suspensives de la décision (accord de la banque, d'Initiative France…) : levées par la présidence ou la trésorerie,
-- avec le justificatif (référence, ou pièce jointe au dossier). Aucun versement avant.
-- Lever OU écarter la condition suspensive (7e passage, VERIF-ETAPE2 F2) : DEUX signataires différents, l'un pour la présidence
-- (président, ou vice-présidente s'il est absent ou déporté), l'autre pour la trésorerie (même délégation). L'un propose (justificatif
-- reçu pour une levée, motif écrit pour un écart), l'autre contresigne ou refuse. Tout est au journal du dossier.
create or replace function public._avenir_proposer_conditions(p_id uuid, p_nature text, p_texte text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; q text := _avenir_signataire(p_id); autre text; t text := left(btrim(coalesce(p_texte, '')), 300);
begin
  if q is null then raise exception 'Réservé au président et à la trésorière (un adjoint seulement si le titulaire est absent ou déporté).'; end if;
  if p_nature not in ('levee','ecartee') then raise exception 'Choix inconnu.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.conditions_suspensives is null then raise exception 'Ce dossier n’a pas de condition suspensive.'; end if;
  if d.conditions_levees_le is not null then raise exception 'Les conditions sont déjà levées.'; end if;
  if _avenir_motif_deport(p_id, auth.uid()) is not null or d.profil_id = auth.uid() then raise exception 'Vous êtes déporté de ce dossier.'; end if;
  if d.statut in ('brouillon','refuse','clos','solde','abandonne') then raise exception 'Ce dossier est fermé.'; end if;
  if d.conditions_avant < current_date then raise exception 'La date limite des conditions est passée : l’accord est tombé.'; end if;
  if p_nature = 'levee' then
    if char_length(t) < 8 then raise exception 'Indiquez le justificatif (par exemple : lettre d’accord d’Initiative France du 12/03, jointe au dossier).'; end if;
    if t ~* '(suppos|attendu|en cours|à venir|a venir|prévu)' then raise exception 'Une condition se lève sur un justificatif reçu, pas supposé ni attendu.'; end if;
  elsif char_length(t) < 30 then
    raise exception 'Écrivez précisément pourquoi cette condition n’a plus lieu d’être (30 caractères au moins ; c’est noté au journal du dossier).';
  end if;
  update dossiers_avenir set conditions_proposition = p_nature, conditions_propose_par = auth.uid(), conditions_propose_le = now(),
         conditions_propose_qualite = q, conditions_propose_texte = t, updated_at = now() where id = p_id;
  perform _avenir_journal(p_id, case p_nature when 'levee' then 'avenir_conditions_levee_proposee' else 'avenir_conditions_ecart_propose' end,
    jsonb_build_object(case p_nature when 'levee' then 'justificatif' else 'motif' end, t, 'qualite', q));
  autre := case q when 'presidence' then 'tresorerie' else 'presidence' end;
  perform notifier(array(select p.id from profils p where _place_argent(p.id) = autre and p.id is distinct from d.profil_id and p.id <> auth.uid()
                           and _avenir_motif_deport(p_id, p.id) is null),
    'avenir.conditions', 'Fonds d’avenir : condition suspensive à contresigner',
    'Dossier ' || coalesce(d.numero, '') || ' : ' || coalesce(nom_affiche(auth.uid()), 'un signataire') || ' propose '
      || case p_nature when 'levee' then 'de lever' else 'd’écarter' end || ' la condition suspensive. Votre contresignature est attendue.',
    '/admin#avenir/' || p_id, 'avenir:' || p_id || ':conditions:' || p_nature, 1::smallint);
end $$;

create or replace function public.lever_conditions_avenir(p_id uuid, p_justificatif text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) 7e passage : propose la levée ; elle prend effet à la contresignature de l'autre côté (contresigner_conditions_avenir)
begin
  perform _avenir_proposer_conditions(p_id, 'levee', p_justificatif);
end $$;

create or replace function public.ecarter_conditions_avenir(p_id uuid, p_motif text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) 7e passage : propose d'écarter la condition (elle n'a plus lieu d'être) ; effet à la contresignature
begin
  perform _avenir_proposer_conditions(p_id, 'ecartee', p_motif);
end $$;

create or replace function public.contresigner_conditions_avenir(p_id uuid, p_accord boolean default true) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; q text := _avenir_signataire(p_id);
begin
  if q is null then raise exception 'Réservé au président et à la trésorière (un adjoint seulement si le titulaire est absent ou déporté).'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.conditions_proposition is null or d.conditions_levees_le is not null then
    raise exception 'Aucune levée ni mise à l’écart de condition n’attend de contresignature sur ce dossier.'; end if;
  if _avenir_motif_deport(p_id, auth.uid()) is not null or d.profil_id = auth.uid() then raise exception 'Vous êtes déporté de ce dossier.'; end if;
  if auth.uid() = d.conditions_propose_par then
    raise exception 'La condition est contresignée par une autre personne que celle qui la propose.'; end if;
  if q = d.conditions_propose_qualite then
    raise exception 'Il faut l’accord des deux côtés, présidence et trésorerie : la contresignature revient à la %.',
      case d.conditions_propose_qualite when 'presidence' then 'trésorerie' else 'présidence' end; end if;
  if not coalesce(p_accord, true) then
    update dossiers_avenir set conditions_proposition = null, conditions_propose_par = null, conditions_propose_le = null,
           conditions_propose_qualite = null, conditions_propose_texte = null, updated_at = now() where id = p_id;
    perform _avenir_journal(p_id, 'avenir_conditions_proposition_refusee', jsonb_build_object('proposition', d.conditions_proposition,
      'propose_par', nom_affiche(d.conditions_propose_par), 'texte', d.conditions_propose_texte, 'qualite', q));
    return;
  end if;
  if d.conditions_propose_par is null or _avenir_motif_deport(p_id, d.conditions_propose_par) is not null
     or _place_argent(d.conditions_propose_par) is distinct from d.conditions_propose_qualite then
    raise exception 'La personne qui a proposé n’est plus habilitée sur ce dossier : la proposition est à refaire.'; end if;
  if d.statut in ('brouillon','refuse','clos','solde','abandonne') then raise exception 'Ce dossier est fermé.'; end if;
  if d.conditions_avant < current_date then raise exception 'La date limite des conditions est passée : l’accord est tombé.'; end if;
  update dossiers_avenir set conditions_levees_le = now(), conditions_levees_par = d.conditions_propose_par, conditions_contresigne_par = auth.uid(),
         conditions_issue = d.conditions_proposition,
         conditions_justificatif = left(case d.conditions_proposition when 'ecartee' then 'Condition écartée : ' else '' end || d.conditions_propose_texte, 300),
         conditions_proposition = null, conditions_propose_par = null, conditions_propose_le = null, conditions_propose_qualite = null,
         conditions_propose_texte = null, updated_at = now() where id = p_id;
  perform _avenir_journal(p_id, case d.conditions_proposition when 'levee' then 'avenir_conditions_levees' else 'avenir_conditions_ecartees' end,
    jsonb_build_object(case d.conditions_proposition when 'levee' then 'justificatif' else 'motif' end, d.conditions_propose_texte,
      'propose_par', nom_affiche(d.conditions_propose_par), 'propose_qualite', d.conditions_propose_qualite,
      'contresigne_par', nom_affiche(auth.uid()), 'contresigne_qualite', q));
end $$;

-- Relier un dossier à la demande d'origine (le demandeur, ou la présidence / la trésorerie / le secrétaire de séance)
create or replace function public.relier_demande_avenir(p_id uuid, p_demande uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; ref uuid;
begin
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or not (d.profil_id = auth.uid() or _avenir_pilote(p_id)) then raise exception 'Dossier introuvable.'; end if;
  if p_demande is not null and not exists (select 1 from demandes q where q.id = p_demande and q.auteur_id = d.profil_id) then
    raise exception 'Cette demande n’est pas celle du demandeur.'; end if;
  select referent_id into ref from demandes where id = p_demande;
  update dossiers_avenir set demande_id = p_demande, accompagnant_id = coalesce(accompagnant_id, ref), updated_at = now() where id = p_id;
  perform _avenir_rafraichir_deports(p_id);
  perform _avenir_journal(p_id, 'avenir_demande_reliee', jsonb_build_object('demande', (select numero from demandes where id = p_demande)));
end $$;

-- Fixer l'audition : 48 h à l'avance au moins, entre 8 h et 21 h (heure de Paris), sauf urgence motivée. Convoque la commission.
create or replace function public.fixer_audition_avenir(p_id uuid, p_le timestamptz, p_lieu text, p_urgence_motif text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; h int := extract(hour from p_le at time zone 'Europe/Paris');
begin
  if not _avenir_pilote(p_id) then raise exception 'Les étapes sont conduites par la présidence, la trésorerie ou le secrétaire de séance.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut not in ('instruction','audition','reporte') then raise exception 'Ce dossier n’est pas à l’étude.'; end if;
  if _avenir_motif_deport(p_id, auth.uid()) is not null then raise exception 'Vous êtes déporté de ce dossier.'; end if;
  if p_le is null or p_le < now() then raise exception 'Choisissez une date à venir.'; end if;
  if (p_le < now() + interval '48 hours' or h < 8 or h >= 21) and char_length(btrim(coalesce(p_urgence_motif, ''))) < 10 then
    raise exception 'L’audition se fixe au moins 48 heures à l’avance, entre 8 h et 21 h. Sinon, écrivez le motif d’urgence.'; end if;
  if char_length(btrim(coalesce(p_lieu, ''))) < 3 then raise exception 'Indiquez le lieu ou le lien de visio.'; end if;
  update dossiers_avenir set statut = 'audition', audition_le = p_le, audition_lieu = left(btrim(p_lieu), 200), audition_tenue_le = null,
         audition_urgence_motif = nullif(left(btrim(coalesce(p_urgence_motif, '')), 300), ''), updated_at = now() where id = p_id;
  perform _avenir_journal(p_id, 'avenir_audition_fixee', jsonb_build_object('le', p_le, 'urgence', p_urgence_motif is not null));
  perform notifier(array(select x from unnest(_commission_avenir()) x where _avenir_motif_deport(p_id, x) is null),
    'avenir.convocation', 'Fonds d’avenir : convocation à une audition',
    'Dossier ' || coalesce(d.numero, '') || ' : audition le ' || to_char(p_le at time zone 'Europe/Paris', 'DD/MM/YYYY à HH24"h"MI') || ', ' || left(btrim(p_lieu), 120) || '.',
    '/admin#avenir', 'avenir:' || p_id || ':convocation:' || to_char(p_le, 'YYYYMMDDHH24MI'), 1::smallint);
end $$;

create or replace function public._avenir_contrat_complet(p_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from avenir_contrats where dossier_id = p_id and annule_le is null and signe_le is not null and contresigne_le is not null);
$$;

-- ---------------------------------------------------------------- 10. Versements : jamais avant les deux signatures (contrôle en base)
create or replace function public._avenir_trg_versement() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- annuler un versement préparé (jamais validé) reste toujours possible, même sans contrat (reprise d'avant le lot)
  if tg_op = 'UPDATE' and old.valide_le is null and new.valide_le is null and new.annule_le is not null and old.annule_le is null then return new; end if;
  if tg_op = 'UPDATE' and old.annule_le is not null then raise exception 'Un versement annulé ne se modifie plus.' using errcode = '42501'; end if;
  if not _avenir_contrat_complet(new.dossier_id) then
    raise exception 'Aucun versement avant la signature du contrat par le bénéficiaire et sa contresignature par la présidence.' using errcode = '42501';
  end if;
  if exists (select 1 from dossiers_avenir where id = new.dossier_id and conditions_suspensives is not null and conditions_levees_le is null) then
    raise exception 'Aucun versement avant la levée des conditions suspensives de la décision.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.valide_le is not null and (new.montant, new.prestataire, new.part) is distinct from (old.montant, old.prestataire, old.part) then
    raise exception 'Un versement validé ne se modifie plus.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists zz_avenir_contrat_signe on public.versements_avenir;
create trigger zz_avenir_contrat_signe before insert or update on public.versements_avenir for each row execute function public._avenir_trg_versement();

create or replace function public.preparer_versement_avenir(p_id uuid, p_part text, p_montant numeric, p_prestataire text, p_reference text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) contrat signé et contresigné ; référence de facture ou devis obligatoire ; 2 versements au plus par part
declare d dossiers_avenir; deja numeric; nb int; v uuid; plafond numeric;
begin
  if _avenir_signataire(p_id) is null then raise exception 'Réservé au président et à la trésorière (un adjoint seulement si le titulaire est absent ou déporté).'; end if;
  -- verrou : deux préparations en même temps attendent l'une l'autre (pas de double versement)
  select * into d from dossiers_avenir where id = p_id for update;
  if d.decision_a_confirmer then raise exception 'La décision d’avant la mise à jour doit d’abord être confirmée ou refaite.'; end if;
  if d.statut = 'contrat_a_signer' or (d.id is not null and not _avenir_contrat_complet(p_id) and d.statut in ('accorde','accorde_partiel')) then
    raise exception 'Le contrat doit être signé par le bénéficiaire et contresigné par la présidence avant tout versement.'; end if;
  if d.id is null or d.statut not in ('accorde','accorde_partiel','verse_partiel','verse','en_remboursement') then raise exception 'Le dossier n’est pas prêt à être versé.'; end if;
  if not _avenir_contrat_complet(p_id) then raise exception 'Le contrat doit être signé par le bénéficiaire et contresigné par la présidence avant tout versement.'; end if;
  if d.conditions_suspensives is not null and d.conditions_levees_le is null then
    raise exception 'La décision a une condition suspensive (« % ») : levez-la avec son justificatif avant tout versement.', d.conditions_suspensives; end if;
  if _avenir_reference_douteuse(p_reference) then raise exception 'La référence est celle d’une facture ou d’un devis reçus (pas supposés, attendus ni à recevoir).'; end if;
  if d.profil_id = auth.uid() or _avenir_motif_deport(p_id, auth.uid()) is not null then raise exception 'Vous êtes déporté de ce dossier : une autre personne prépare le versement.'; end if;
  if p_part not in ('aide','pret') then raise exception 'Part inconnue.'; end if;
  if coalesce(p_montant, 0) <= 0 then raise exception 'Indiquez le montant.'; end if;
  if round(p_montant, 2) < 0.01 then raise exception 'Montant invalide : au moins 0,01 €.'; end if;
  if coalesce(trim(p_prestataire),'') = '' then raise exception 'Indiquez à qui l’argent est versé (auto-école, école, bailleur…). Jamais d’espèces à la personne.'; end if;
  if char_length(btrim(coalesce(p_reference, ''))) < 3 then raise exception 'Indiquez la référence de la facture ou du devis signé.'; end if;
  select coalesce(sum(montant),0), count(*) into deja, nb from versements_avenir where dossier_id = p_id and part = p_part and annule_le is null;
  if nb >= 2 then raise exception 'Cette part a déjà été versée en deux fois (le règlement prévoit une ou deux fois).'; end if;
  plafond := case p_part when 'aide' then d.montant_aide else d.montant_pret end;
  if deja + p_montant > plafond then raise exception 'Ce versement dépasse le montant accordé pour cette part.'; end if;
  insert into versements_avenir (dossier_id, part, montant, prestataire, reference, prepare_par)
  values (p_id, p_part, p_montant, left(trim(p_prestataire), 140), left(trim(p_reference), 140), auth.uid()) returning id into v;
  perform _avenir_journal(p_id, 'avenir_versement_prepare', jsonb_build_object('part', p_part, 'prestataire', left(trim(p_prestataire), 140)));
  return v;
end $$;

-- Échéancier daté : mensualités le N du mois, à partir du (différé + 1)e mois qui suit le versement complet
create or replace function public._avenir_generer_echeancier(p_id uuid, p_depart date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; m numeric; n int; i int; jour int; premier date;
begin
  select * into d from dossiers_avenir where id = p_id;
  if d.montant_pret <= 0 or exists (select 1 from avenir_echeances where dossier_id = p_id) then return; end if;
  jour := least(greatest(coalesce(nullif((select valeur from reglages where cle = 'avenir_jour_echeance'), '')::int, 5), 1), 28);
  m := _avenir_mensualite(d.montant_pret, d.duree_mois);
  n := ceil(d.montant_pret / m)::int;
  premier := (date_trunc('month', p_depart) + make_interval(months => d.differe_mois + 1))::date + (jour - 1);
  for i in 1..n loop
    insert into avenir_echeances (dossier_id, rang, date_echeance, montant)
    values (p_id, i, (premier + make_interval(months => i - 1))::date, case when i < n then m else d.montant_pret - m * (n - 1) end);
  end loop;
end $$;

drop function if exists public.valider_versement_avenir(uuid);
create or replace function public.valider_versement_avenir(p_versement uuid, p_piece_verifiee boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) règle fin1 inchangée (l'un de la présidence, l'autre de la trésorerie) ; attestation numérotée ;
-- bénéficiaire prévenu ; échéancier quand le prêt est entièrement versé ; statut verse_partiel tant que tout n'est pas versé
declare v versements_avenir; d dossiers_avenir; dep uuid; pl text; pp text; num text; verse_aide numeric; verse_pret numeric; st text; deja numeric; plafond numeric;
begin
  select * into v from versements_avenir where id = p_versement;
  if v.id is null or v.valide_le is not null or v.annule_le is not null then raise exception 'Versement introuvable, déjà validé ou annulé.'; end if;
  -- même ordre de verrous que la préparation : le dossier d'abord, puis le versement
  select * into d from dossiers_avenir where id = v.dossier_id for update;
  select * into v from versements_avenir where id = p_versement for update;
  if v.valide_le is not null or v.annule_le is not null then raise exception 'Versement déjà validé ou annulé.'; end if;
  pl := _avenir_signataire(v.dossier_id);
  if pl is null then raise exception 'Réservé au président et à la trésorière (un adjoint seulement si le titulaire est absent ou déporté).'; end if;
  if _avenir_reference_douteuse(v.reference) then
    raise exception 'Ce versement n’a pas de facture ni de devis reçus (référence « % ») : annulez-le et préparez-le de nouveau.', coalesce(v.reference, '—'); end if;
  if not exists (select 1 from avenir_contrats c where c.dossier_id = v.dossier_id and c.annule_le is null and c.contresigne_le is not null and c.contresigne_le <= v.prepare_le) then
    raise exception 'Ce versement a été préparé avant la signature du contrat : annulez-le et préparez-le de nouveau.'; end if;
  if not exists (select 1 from avenir_pieces pc where pc.id = v.piece_id and pc.dossier_id = v.dossier_id and pc.nature in ('facture','devis') and pc.efface_le is null) then
    raise exception 'Rattachez d’abord au versement la facture ou le devis (pièce déposée dans le dossier).' using hint = 'dk_avenir_piece'; end if;
  if not coalesce(p_piece_verifiee, false) then
    raise exception 'Cochez « J’ai vérifié la facture ou le devis » (montant, prestataire) avant de valider.' using hint = 'dk_avenir_piece_verifiee'; end if;
  if exists (select 1 from avenir_pieces pc where pc.id = v.piece_id and pc.montant is not null and _avenir_piece_justifie(v.piece_id) + v.montant > pc.montant) then
    raise exception 'La pièce rattachée (% €) a déjà justifié % € : ce versement de % € la dépasserait.',
      (select montant from avenir_pieces where id = v.piece_id), _avenir_piece_justifie(v.piece_id), v.montant; end if;
  -- recontrôle : jamais plus que la part accordée, versements validés compris
  select coalesce(sum(montant), 0) into deja from versements_avenir where dossier_id = v.dossier_id and part = v.part and valide_le is not null and annule_le is null;
  plafond := case v.part when 'aide' then d.montant_aide else d.montant_pret end;
  if deja + v.montant > plafond then raise exception 'Ce versement dépasserait la part accordée (% € déjà versés sur % €) : annulez-le.', deja, plafond; end if;
  if v.prepare_par = auth.uid() then raise exception 'Double validation : une autre personne que celle qui a préparé le versement doit le valider.'; end if;
  pp := _place_argent(v.prepare_par);
  if pp is null then raise exception 'La personne qui a préparé ce versement n’est plus à la trésorerie ni à la présidence : faites-le préparer de nouveau.'; end if;
  if pp = pl then
    raise exception 'Ce versement a été préparé par la %. Il faut l’accord de la %.',
      case pp when 'presidence' then 'présidence' else 'trésorerie' end, case pp when 'presidence' then 'trésorière' else 'présidence' end; end if;
  if d.profil_id = auth.uid() or _avenir_motif_deport(d.id, auth.uid()) is not null then raise exception 'Vous êtes déporté de ce dossier : une autre personne valide.'; end if;
  if v.part = 'aide' then
    insert into depenses (date_depense, montant, categorie, libelle, fournisseur, moyen, reference, saisi_par, valide_le, valide_par,
                          au_profit_famille, double_accord, accord_presidence, accord_presidence_le, accord_tresorerie, accord_tresorerie_le)
    values (current_date, v.montant, 'aides', 'Fonds d’avenir ' || coalesce(d.numero,'') || ' — part donnée', v.prestataire, 'virement', v.reference,
            v.prepare_par, now(), auth.uid(), true, true,
            case when pl = 'presidence' then auth.uid() else v.prepare_par end, now(),
            case when pl = 'tresorerie' then auth.uid() else v.prepare_par end, now())
    returning id into dep;
  end if;
  num := _avenir_numero('AV-V');
  update versements_avenir set valide_par = auth.uid(), valide_le = now(), depense_id = dep, numero = num, piece_verifiee_par = auth.uid(), piece_verifiee_le = now() where id = v.id;
  perform _avenir_journal(d.id, 'avenir_versement_valide', jsonb_build_object('attestation', num, 'part', v.part, 'prestataire', v.prestataire));
  select coalesce(sum(montant) filter (where part = 'aide'), 0), coalesce(sum(montant) filter (where part = 'pret'), 0)
    into verse_aide, verse_pret from versements_avenir where dossier_id = d.id and valide_le is not null and annule_le is null;
  if d.montant_pret > 0 and verse_pret >= d.montant_pret then perform _avenir_generer_echeancier(d.id, current_date); end if;
  st := case when verse_aide >= d.montant_aide and verse_pret >= d.montant_pret then case when d.montant_pret > 0 then 'en_remboursement' else 'verse' end
             else 'verse_partiel' end;
  update dossiers_avenir set statut = st, updated_at = now() where id = d.id and statut in ('accorde','accorde_partiel','verse_partiel','verse');
  perform _avenir_emettre(d.id, 'attestation_versement', v.id, jsonb_build_object(
    'dossier', d.numero, 'beneficiaire_nom', nom_affiche(d.profil_id), 'pour', d.beneficiaire, 'titre', d.titre,
    'part', v.part, 'montant', v.montant, 'prestataire', v.prestataire, 'reference', v.reference, 'valide_le', now(),
    'prepare_par', nom_affiche(v.prepare_par), 'valide_par', nom_affiche(auth.uid()),
    'total_aide_verse', verse_aide, 'total_pret_verse', verse_pret, 'montant_aide', d.montant_aide, 'montant_pret', d.montant_pret), true, num);
  perform notifier(array[d.profil_id], 'avenir.versement', 'Fonds d’avenir : ' || left(v.prestataire, 60) || ' a été payé',
    'La maison a réglé votre prestataire. L’attestation est dans votre espace.', '/espace#projet', 'avenir:' || d.id || ':versement:' || v.id, 1::smallint, true);
end $$;

-- Rattacher la facture ou le devis (pièce du dossier) à un versement préparé
create or replace function public.rattacher_piece_versement_avenir(p_versement uuid, p_piece uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v versements_avenir;
begin
  select * into v from versements_avenir where id = p_versement for update;
  if v.id is null or v.valide_le is not null or v.annule_le is not null then raise exception 'Versement introuvable, déjà validé ou annulé.'; end if;
  if _avenir_signataire(v.dossier_id) is null then raise exception 'Réservé au président et à la trésorière.'; end if;
  if not exists (select 1 from avenir_pieces pc where pc.id = p_piece and pc.dossier_id = v.dossier_id and pc.nature in ('facture','devis') and pc.efface_le is null) then
    raise exception 'Choisissez une facture ou un devis déposé dans ce dossier.'; end if;
  if exists (select 1 from avenir_pieces pc where pc.id = p_piece and pc.montant is not null and _avenir_piece_justifie(p_piece) + v.montant > pc.montant) then
    raise exception 'Cette pièce (% €) a déjà justifié % € : ce versement de % € la dépasserait.',
      (select montant from avenir_pieces where id = p_piece), _avenir_piece_justifie(p_piece), v.montant; end if;
  update versements_avenir set piece_id = p_piece where id = v.id;
  perform _avenir_journal(v.dossier_id, 'avenir_versement_piece', jsonb_build_object('piece', p_piece));
end $$;

-- Annuler un versement préparé et pas encore validé (erreur, « supposé », reprise d'avant le lot) : motif écrit, journal
create or replace function public.annuler_versement_avenir(p_versement uuid, p_motif text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v versements_avenir;
begin
  select * into v from versements_avenir where id = p_versement for update;
  if v.id is null or v.valide_le is not null or v.annule_le is not null then raise exception 'Versement introuvable, déjà validé ou déjà annulé.'; end if;
  if not (_avenir_signataire(v.dossier_id) is not null or (v.prepare_par = auth.uid() and _avenir_motif_deport(v.dossier_id, auth.uid()) is null)) then
    raise exception 'Réservé à la personne qui l’a préparé, au président et à la trésorière.'; end if;
  if char_length(btrim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez pourquoi ce versement est annulé.'; end if;
  update versements_avenir set annule_le = now(), annule_par = auth.uid(), annule_motif = left(btrim(p_motif), 300) where id = v.id;
  perform _avenir_journal(v.dossier_id, 'avenir_versement_annule', jsonb_build_object('part', v.part, 'motif', left(btrim(p_motif), 300)));
end $$;

-- Reprise des décisions d'avant ce lot (accordées sans contrat, parfois signées par une personne qui n'est plus habilitée) :
-- le président ou la trésorière les confirme (= décision valable, contrat préparé) ou les refait (retour au vote).
-- 6e passage (vague 9, P01-b) : confirmer exige le quorum des votes VALIDES (membres actuels de la commission, hors déport) et
-- une décision qui suit leur majorité ; sinon seul « refaire » reste. La décision écrite et le PV reprennent ces votes, signés par
-- la personne qui confirme. Une condition avant versement (accord de la banque…) devient une condition suspensive à lever.
-- Les versements préparés avant les règles sont annulés d'office, et la trésorerie (et qui les avait préparés) est prévenue.
create or replace function public._avenir_votes_valides(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  -- (avenir_documents) votes qui comptent : membres de la commission AU MOMENT DU VOTE, hors déport, avis donné ; quorum de 3 au moins
  select jsonb_build_object(
    'valides', count(*), 'quorum', _avenir_quorum(),
    'pour', count(*) filter (where v.avis in ('accord','accord_partiel')), 'refus', count(*) filter (where v.avis = 'refuse'),
    'report', count(*) filter (where v.avis = 'reporte'),
    'hors_commission', (select count(*) from votes_avenir w where w.dossier_id = p_id and not w.deport and w.avis is not null
                          and not w.commission_au_vote))
    from votes_avenir v where v.dossier_id = p_id and not v.deport and v.avis is not null and v.commission_au_vote;
$$;
revoke all on function public._avenir_votes_valides(uuid) from public, anon, authenticated;

create or replace function public._avenir_condition_dans_texte(p text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  -- (avenir_documents) une condition « avant versement » écrite en texte libre (accord de la banque, d'Initiative France…)
  select coalesce(p, '') ~* '(avant (tout |le |chaque )?versement|accord (écrit |ecrit )?(de |d’|d''|du )|banque|initiative france|sous réserve|sous reserve|condition suspensive)';
$$;

drop function if exists public.confirmer_decision_avenir(uuid);
create or replace function public.confirmer_decision_avenir(p_id uuid, p_conditions_suspensives text default null,
  p_conditions_avant date default null, p_sans_condition boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) quorum des votes valides, majorité suivie, condition suspensive, trésorerie prévenue des annulations
declare d dossiers_avenir; doc uuid; vv jsonb; nv int; q int; nfav int; nref int; nrep int; seance jsonb; cs text; motif_ann text;
        ann record; dest uuid[];
begin
  if _avenir_signataire(p_id) is null then raise exception 'Réservé au président et à la trésorière (un adjoint seulement si le titulaire est absent ou déporté).'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or not d.decision_a_confirmer then raise exception 'Ce dossier n’a pas de décision à confirmer.'; end if;
  if d.profil_id = auth.uid() then raise exception 'Vous ne pouvez pas confirmer la décision de votre propre dossier.'; end if;
  if _avenir_motif_deport(p_id, auth.uid()) is not null then raise exception 'Vous êtes déporté de ce dossier : une autre personne confirme ou refait la décision.'; end if;
  if d.montant_aide + d.montant_pret <= 0 then raise exception 'La décision n’a pas de montant : refaites-la.'; end if;
  vv := _avenir_votes_valides(p_id); nv := (vv->>'valides')::int; q := (vv->>'quorum')::int;
  nfav := (vv->>'pour')::int; nref := (vv->>'refus')::int; nrep := (vv->>'report')::int;
  if nv < q then
    raise exception 'Quorum non atteint : % vote(s) valide(s) sur % requis (membres de la commission au moment du vote, hors déport%). Cette décision ne peut pas être confirmée : refaites-la (retour au vote).',
      nv, q, case when (vv->>'hors_commission')::int > 0 then ' ; ' || (vv->>'hors_commission') || ' vote(s) de personnes hors commission ne comptent pas' else '' end
      using hint = 'dk_avenir_quorum';
  end if;
  if not (nfav > nref and nfav > nrep) then
    raise exception 'La décision (accord) ne suit pas la majorité des votes valides (% pour, % refus, % report) : refaites-la.', nfav, nref, nrep
      using hint = 'dk_avenir_majorite';
  end if;
  -- condition avant versement : écrite en texte libre dans l'ancienne décision → condition suspensive à lever (case + justificatif)
  cs := nullif(left(btrim(coalesce(p_conditions_suspensives, '')), 600), '');
  if cs is not null then
    if p_conditions_avant is null or p_conditions_avant <= current_date then
      raise exception 'Une condition suspensive a une date limite (dans le futur) : au-delà, l’accord tombe et le montant est libéré.'; end if;
  elsif d.conditions_suspensives is null and _avenir_condition_dans_texte(d.conditions) and coalesce(p_sans_condition, false) then
    -- 7e passage : une seule personne ne peut plus écarter la condition écrite dans la décision
    raise exception 'La décision écrite pose une condition avant versement (« % ») : « il n’y a pas de condition » est refusé. Reportez-la comme condition à lever, avec sa date limite ; si elle n’a plus lieu d’être, elle sera écartée ensuite par deux signataires (présidence et trésorerie).',
      left(d.conditions, 160) using hint = 'dk_avenir_condition';
  elsif d.conditions_suspensives is null and _avenir_condition_dans_texte(d.conditions) then
    raise exception 'La décision pose une condition avant versement (« % ») : reportez-la comme condition à lever, avec sa date limite, ou confirmez qu’il n’y en a pas.',
      left(d.conditions, 160) using hint = 'dk_avenir_condition';
  end if;
  -- les versements préparés avant les règles du Fonds (sans contrat) sont annulés : ils se refont après la signature
  motif_ann := 'Préparé avant les règles du Fonds (sans contrat signé) : annulé à la confirmation de la décision';
  for ann in select v.id, v.prepare_par, v.montant from versements_avenir v where v.dossier_id = p_id and v.valide_le is null and v.annule_le is null loop
    update versements_avenir set annule_le = now(), annule_par = auth.uid(), annule_motif = motif_ann where id = ann.id;
    perform _avenir_journal(p_id, 'avenir_versement_annule', jsonb_build_object('motif', motif_ann));
    -- la trésorerie, et la personne qui l'avait préparé, sont prévenues (cloche, jamais d'e-mail : c'est de l'argent)
    dest := array(select distinct x from unnest(array_append(array(select p.id from profils p where _profil_actif(p.id)
                    and p.fonction_bureau in ('tresorier','tresorier_adjoint')), ann.prepare_par)) x
                   where x is not null and x is distinct from auth.uid() and x is distinct from d.profil_id);
    if cardinality(dest) > 0 then
      perform notifier(dest, 'avenir.versement_annule', 'Fonds d’avenir : versement annulé (' || coalesce(d.numero, '') || ')',
        'Le versement de ' || replace(to_char(ann.montant, 'FM999999990.00'), '.', ',') || ' € préparé le dossier ' || coalesce(d.numero, '')
          || ' a été annulé par ' || coalesce(nom_affiche(auth.uid()), 'la présidence') || '. Motif : ' || motif_ann
          || '. À préparer de nouveau après la signature du contrat.',
        '/admin#avenir/' || p_id, 'avenir:' || p_id || ':versement_annule:' || ann.id, 1::smallint);
    end if;
  end loop;
  update dossiers_avenir set decision_a_confirmer = false, decision_confirmee_par = auth.uid(), decision_confirmee_le = now(),
         decision = coalesce(decision, statut), statut = 'contrat_a_signer', duree_mois = case when montant_pret > 0 and duree_mois < 1 then 12 else duree_mois end,
         conditions_suspensives = coalesce(cs, conditions_suspensives),
         conditions_avant = case when cs is not null then p_conditions_avant else conditions_avant end,
         conditions_levees_le = case when cs is not null then null else conditions_levees_le end,
         conditions_justificatif = case when cs is not null then null else conditions_justificatif end,
         conditions_issue = case when cs is not null then null else conditions_issue end,
         conditions_contresigne_par = case when cs is not null then null else conditions_contresigne_par end,
         conditions_proposition = null, conditions_propose_par = null, conditions_propose_le = null, conditions_propose_qualite = null, conditions_propose_texte = null,
         updated_at = now() where id = p_id;
  perform _avenir_preparer_contrat(p_id);
  select * into d from dossiers_avenir where id = p_id;
  perform _avenir_journal(p_id, 'avenir_decision_confirmee', jsonb_build_object('decision', d.decision, 'decide_par_avant', nom_affiche(d.decide_par),
    'votes_valides', nv, 'quorum', q, 'condition_suspensive', cs is not null, 'sans_condition', coalesce(p_sans_condition, false)));
  seance := _avenir_seance(p_id);
  select _avenir_emettre(p_id, 'decision', null, jsonb_build_object('dossier', d.numero, 'demandeur', nom_affiche(d.profil_id), 'beneficiaire', d.beneficiaire,
    'titre', d.titre, 'type', d.type, 'montant_demande', d.montant_demande, 'cout_total', d.cout_total, 'depose_le', d.depose_le, 'audition_le', d.audition_le,
    -- la décision écrite est faite le jour de la confirmation, par la personne qui confirme
    'decide_le', d.decision_confirmee_le, 'decide_le_initial', d.decide_le, 'decision', d.decision, 'montant_aide', d.montant_aide, 'montant_pret', d.montant_pret, 'duree_mois', d.duree_mois,
    'differe_mois', d.differe_mois, 'mensualite', _avenir_mensualite(d.montant_pret, d.duree_mois), 'motifs', d.motifs, 'conditions', d.conditions,
    'conditions_suspensives', d.conditions_suspensives, 'conditions_avant', d.conditions_avant,
    'signataire', nom_affiche(auth.uid()), 'qualite', case _avenir_signataire(p_id) when 'presidence' then 'pour la présidence' else 'pour la trésorerie' end,
    'confirmation', true, 'votants', seance->'votants', 'deportes', seance->'deportes', 'pour', seance->'pour', 'refus', seance->'refus', 'report', seance->'report',
    'deports_leves', jsonb_array_length(coalesce(seance->'deports_leves', '[]'::jsonb))), true) into doc;
  perform notifier(array[d.profil_id], 'avenir.decision', 'Fonds d’avenir : décision confirmée',
    'La décision écrite et votre contrat à signer sont dans votre espace.', '/espace?decision=' || doc || '#projet', 'avenir:' || d.id || ':decision:' || doc, 1::smallint);
end $$;

create or replace function public.refaire_decision_avenir(p_id uuid, p_motif text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir;
begin
  if _avenir_signataire(p_id) is null then raise exception 'Réservé au président et à la trésorière (un adjoint seulement si le titulaire est absent ou déporté).'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or not d.decision_a_confirmer then raise exception 'Ce dossier n’a pas de décision à refaire.'; end if;
  if char_length(btrim(coalesce(p_motif, ''))) < 10 then raise exception 'Écrivez pourquoi la décision est refaite.'; end if;
  update versements_avenir set annule_le = now(), annule_par = auth.uid(), annule_motif = 'Décision refaite : ' || left(btrim(p_motif), 200)
   where dossier_id = p_id and valide_le is null and annule_le is null;
  -- les anciens votes et déclarations sont archivés (mémoire), ils ne comptent plus : nouvelles déclarations, nouvelle audition, nouveau vote
  insert into avenir_votes_archives (dossier_id, votant, deport, notes, total, avis, commentaire, vote_le, motif)
  select dossier_id, votant, deport, notes, total, avis, commentaire, vote_le, 'Décision refaite : ' || left(btrim(p_motif), 200) from votes_avenir where dossier_id = p_id;
  delete from votes_avenir where dossier_id = p_id;
  insert into avenir_declarations_archives (dossier_id, profil_id, aucun_lien, liens, deport, motif_deport, version, signe_le)
  select dossier_id, profil_id, aucun_lien, liens, deport, motif_deport, version, signe_le from avenir_declarations where dossier_id = p_id;
  delete from avenir_declarations where dossier_id = p_id;
  update dossiers_avenir set decision_a_confirmer = false, statut = 'instruction', decision = null, montant_aide = 0, montant_pret = 0, decide_le = null,
         audition_le = null, audition_lieu = null, audition_tenue_le = null, audition_presents = null, sans_audition_motif = null,
         message_commission = 'La commission réexamine votre dossier : une nouvelle audition vous sera proposée.', updated_at = now() where id = p_id;
  perform _avenir_rafraichir_deports(p_id);
  perform _avenir_journal(p_id, 'avenir_decision_refaite', jsonb_build_object('motif', left(btrim(p_motif), 300)));
end $$;

-- ---------------------------------------------------------------- 11. Échéancier : état (les remboursements couvrent les échéances dans l'ordre)
create or replace function public._avenir_etat_echeances(p_id uuid, p_jour date default current_date)
returns table (rang int, date_echeance date, montant numeric, paye numeric, etat text, jours_retard int)
language sql stable security definer set search_path = public, pg_temp as $$
  with e as (select e.rang, e.date_echeance, e.montant, sum(e.montant) over (order by e.rang) as cumul from avenir_echeances e where e.dossier_id = p_id),
       r as (select _rembourse_avenir(p_id) as rendu)
  select e.rang, e.date_echeance, e.montant,
         greatest(least(r.rendu - (e.cumul - e.montant), e.montant), 0) as paye,
         case when r.rendu >= e.cumul then 'payee'
              when e.date_echeance < p_jour then 'en_retard'
              when r.rendu > e.cumul - e.montant then 'partielle'
              else 'a_venir' end,
         case when r.rendu < e.cumul and e.date_echeance < p_jour then (p_jour - e.date_echeance) else 0 end
    from e cross join r order by e.rang;
$$;

-- Plus ancienne échéance impayée échue : nombre de jours de retard (0 si à jour)
create or replace function public._avenir_jours_retard(p_id uuid, p_jour date default current_date) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(max(jours_retard), 0) from _avenir_etat_echeances(p_id, p_jour);
$$;

-- ---------------------------------------------------------------- 12. Remboursements (quittance à chaque fois)
create or replace function public.rembourser_avenir(p_id uuid, p_montant numeric, p_date date default current_date, p_moyen text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) trésorerie du fonds ; quittance numérotée ; retour « à jour » ; solde → attestation de fin
declare d dossiers_avenir; reste numeric; rid uuid; num text; rendu numeric;
begin
  if _avenir_signataire(p_id) is distinct from 'tresorerie' then raise exception 'Réservé à la trésorerie (la trésorière ; le trésorier adjoint si elle est absente ou déportée).'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.montant_pret <= 0 then raise exception 'Ce dossier n’a pas de prêt.'; end if;
  if d.statut not in ('verse_partiel','en_remboursement','en_retard','suspendu','mediation') then raise exception 'Ce prêt n’est pas en cours de remboursement.'; end if;
  if d.profil_id = auth.uid() then raise exception 'Vous ne pouvez pas noter votre propre remboursement.'; end if;
  if p_moyen is not null and p_moyen not in ('virement','prelevement','especes','cheque') then raise exception 'Moyen de paiement inconnu.'; end if;
  if coalesce(p_date, current_date) > current_date then raise exception 'La date de réception ne peut pas être dans le futur.'; end if;
  reste := _prete_avenir(d.id) - _rembourse_avenir(d.id);
  if p_montant is null or p_montant <= 0 or p_montant > reste then raise exception 'Le montant doit être compris entre 0 et le reste dû (% €).', reste; end if;
  num := _avenir_numero('AV-Q');
  insert into remboursements_avenir (dossier_id, montant, date_paiement, moyen, saisi_par, numero_quittance)
  values (p_id, p_montant, coalesce(p_date, current_date), nullif(trim(coalesce(p_moyen,'')),''), auth.uid(), num) returning id into rid;
  rendu := _rembourse_avenir(d.id);
  perform _avenir_journal(d.id, 'avenir_remboursement', jsonb_build_object('quittance', num));
  perform _avenir_emettre(d.id, 'quittance', rid, jsonb_build_object('dossier', d.numero, 'emprunteur', nom_affiche(d.profil_id),
    'montant', p_montant, 'date_paiement', coalesce(p_date, current_date), 'moyen', p_moyen, 'prete', _prete_avenir(d.id),
    'rendu', rendu, 'reste', _prete_avenir(d.id) - rendu, 'tresorier', nom_affiche(auth.uid())), true, num);
  if rendu >= _prete_avenir(d.id) and _prete_avenir(d.id) >= d.montant_pret then
    update dossiers_avenir set statut = 'solde', retard_depuis = null, clos_le = now(), fin_motif = 'Prêt entièrement remboursé.', updated_at = now() where id = p_id;
    perform _avenir_emettre(d.id, 'attestation_fin', null, jsonb_build_object('dossier', d.numero, 'emprunteur', nom_affiche(d.profil_id),
      'issue', 'solde', 'montant_pret', d.montant_pret, 'montant_aide', d.montant_aide, 'rendu', rendu, 'abandonne', 0,
      'premier_versement', (select min(valide_le) from versements_avenir where dossier_id = d.id and valide_le is not null), 'fin_le', now()), true);
  elsif d.statut = 'en_retard' and _avenir_jours_retard(d.id) = 0 then
    update dossiers_avenir set statut = 'en_remboursement', retard_depuis = null, updated_at = now() where id = p_id;
  end if;
  perform notifier(array[d.profil_id], 'avenir.quittance', 'Fonds d’avenir : remboursement bien reçu', 'Merci. Votre quittance est dans votre espace.',
    '/espace#projet', 'avenir:' || d.id || ':quittance:' || rid, 0::smallint, true);
end $$;

-- ---------------------------------------------------------------- 13. Aménagements (suspension, allongement) : sur demande, sans frais
create or replace function public.demander_amenagement_avenir(p_id uuid, p_nature text, p_mois int, p_motif text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; v uuid;
begin
  select * into d from dossiers_avenir where id = p_id and profil_id = auth.uid();
  if d.id is null then raise exception 'Dossier introuvable.'; end if;
  if d.statut not in ('en_remboursement','en_retard','mediation','suspendu') then raise exception 'Ce prêt n’est pas en cours de remboursement.'; end if;
  if p_nature not in ('suspension','allongement') then raise exception 'Choisissez : suspendre ou allonger.'; end if;
  if coalesce(p_mois, 0) not between 1 and 12 then raise exception 'Indiquez un nombre de mois entre 1 et 12.'; end if;
  if exists (select 1 from avenir_amenagements where dossier_id = p_id and statut = 'demande') then raise exception 'Une demande est déjà en attente de réponse.'; end if;
  insert into avenir_amenagements (dossier_id, nature, mois, motif, demande_par)
  values (p_id, p_nature, p_mois, nullif(left(btrim(coalesce(p_motif, '')), 1000), ''), auth.uid()) returning id into v;
  perform notifier(array(select x from unnest(_commission_avenir()) x where x is distinct from d.profil_id and _avenir_motif_deport(d.id, x) is null),
    'avenir.amenagement', 'Fonds d’avenir : demande d’aménagement', 'Dossier ' || coalesce(d.numero, '') || ' : une réponse écrite est attendue.',
    '/admin#avenir', 'avenir:' || d.id || ':amenagement:' || v, 1::smallint, true);
  return v;
end $$;

create or replace function public.repondre_amenagement_avenir(p_amenagement uuid, p_accepte boolean, p_reponse text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a avenir_amenagements; d dossiers_avenir; reste numeric; nb int; m numeric; prochaine date; deja int; i int;
begin
  select * into a from avenir_amenagements where id = p_amenagement for update;
  if a.id is null or _avenir_signataire(a.dossier_id) is null then raise exception 'Réservé au président et à la trésorière.'; end if;
  if a.id is null or a.statut <> 'demande' then raise exception 'Demande introuvable ou déjà traitée.'; end if;
  select * into d from dossiers_avenir where id = a.dossier_id for update;
  if _avenir_motif_deport(d.id, auth.uid()) is not null then raise exception 'Vous êtes déporté de ce dossier.'; end if;
  if char_length(btrim(coalesce(p_reponse, ''))) < 5 then raise exception 'Écrivez la réponse au bénéficiaire.'; end if;
  if p_accepte then
    if a.nature = 'suspension' then
      update avenir_echeances e set date_echeance = (e.date_echeance + make_interval(months => a.mois))::date
       where e.dossier_id = d.id and e.rang in (select x.rang from _avenir_etat_echeances(d.id) x where x.etat <> 'payee');
      update dossiers_avenir set statut = 'suspendu', suspendu_jusquau = (current_date + make_interval(months => a.mois))::date, retard_depuis = null, updated_at = now() where id = d.id;
    else
      -- allongement : ce qui n'est pas couvert par les échéances déjà payées est réparti sur les échéances restantes + N mois
      -- (un paiement partiel compte, par le cumul, pour la première nouvelle échéance). 48 mois au plus en tout.
      reste := _prete_avenir(d.id);
      select count(*) filter (where etat <> 'payee'), min(date_echeance) filter (where etat <> 'payee'), count(*) filter (where etat = 'payee')
        into nb, prochaine, deja from _avenir_etat_echeances(d.id);
      nb := nb + a.mois;
      if deja + nb > 48 then raise exception 'Le remboursement ne peut pas dépasser 48 mois en tout.'; end if;
      delete from avenir_echeances e where e.dossier_id = d.id and e.rang > deja;
      reste := reste - coalesce((select sum(montant) from avenir_echeances where dossier_id = d.id), 0);
      if reste > 0 then
        prochaine := greatest(coalesce(prochaine, current_date), (date_trunc('month', current_date) + interval '1 month')::date
                      + (least(greatest(coalesce(nullif((select valeur from reglages where cle = 'avenir_jour_echeance'), '')::int, 5), 1), 28) - 1));
        m := ceil(reste / nb);
        nb := ceil(reste / m)::int;
        for i in 1..nb loop
          insert into avenir_echeances (dossier_id, rang, date_echeance, montant)
          values (d.id, deja + i, (prochaine + make_interval(months => i - 1))::date, case when i < nb then m else reste - m * (nb - 1) end);
        end loop;
      end if;
      update dossiers_avenir set statut = case when statut in ('en_retard','suspendu') then 'en_remboursement' else statut end,
             duree_mois = least(48, (select count(*) from avenir_echeances where dossier_id = d.id)), retard_depuis = null, updated_at = now() where id = d.id;
    end if;
  end if;
  perform _avenir_journal(d.id, 'avenir_amenagement', jsonb_build_object('nature', a.nature, 'mois', a.mois, 'accepte', p_accepte));
  update avenir_amenagements set statut = case when p_accepte then 'accepte' else 'refuse' end, reponse = left(btrim(p_reponse), 1000),
         decide_par = auth.uid(), decide_le = now() where id = a.id;
  perform notifier(array[d.profil_id], 'avenir.amenagement', 'Fonds d’avenir : réponse à votre demande',
    case when p_accepte then 'Votre demande est acceptée. Votre nouvel échéancier est dans votre espace.' else 'La commission vous a répondu dans votre espace.' end,
    '/espace#projet', 'avenir:' || d.id || ':amenagement-reponse:' || a.id, 0::smallint, true);
end $$;

-- ---------------------------------------------------------------- 14. Médiation familiale (un aîné choisi d'un commun accord)
create or replace function public.ouvrir_mediation_avenir(p_id uuid, p_aine text, p_le date, p_message text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir;
begin
  if not _avenir_pilote(p_id) then raise exception 'Les étapes sont conduites par la présidence, la trésorerie ou le secrétaire de séance.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut not in ('en_remboursement','en_retard','suspendu') then raise exception 'La médiation s’ouvre pour un prêt en cours de remboursement.'; end if;
  if _avenir_motif_deport(p_id, auth.uid()) is not null then raise exception 'Vous êtes déporté de ce dossier.'; end if;
  if char_length(btrim(coalesce(p_aine, ''))) < 2 then raise exception 'Indiquez l’aîné qui conduit la médiation.'; end if;
  update dossiers_avenir set statut = 'mediation', mediation_aine = left(btrim(p_aine), 120), mediation_le = p_le, mediation_issue = null,
         message_commission = coalesce(nullif(btrim(coalesce(p_message, '')), ''), 'Un aîné de la famille vous propose une rencontre pour trouver ensemble une solution.'),
         updated_at = now() where id = p_id;
  perform _avenir_journal(p_id, 'avenir_mediation_ouverte', jsonb_build_object('aine', left(btrim(p_aine), 120), 'le', p_le));
  perform _avenir_emettre(p_id, 'mediation', null, jsonb_build_object('dossier', d.numero, 'emprunteur', nom_affiche(d.profil_id),
    'aine', left(btrim(p_aine), 120), 'le', p_le, 'ouverte_par', nom_affiche(auth.uid()), 'reste', _prete_avenir(p_id) - _rembourse_avenir(p_id),
    'jours_retard', _avenir_jours_retard(p_id)), true);
end $$;

create or replace function public.clore_mediation_avenir(p_id uuid, p_issue text, p_reprise boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir;
begin
  if not _avenir_pilote(p_id) then raise exception 'Les étapes sont conduites par la présidence, la trésorerie ou le secrétaire de séance.'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut <> 'mediation' then raise exception 'Aucune médiation en cours.'; end if;
  if char_length(btrim(coalesce(p_issue, ''))) < 5 then raise exception 'Écrivez ce qui a été convenu.'; end if;
  perform _avenir_journal(p_id, 'avenir_mediation_close', jsonb_build_object('reprise', p_reprise));
  update dossiers_avenir set mediation_issue = left(btrim(p_issue), 1000),
         statut = case when p_reprise then case when _avenir_jours_retard(p_id) > 0 then 'en_retard' else 'en_remboursement' end else 'mediation' end,
         message_commission = case when p_reprise then 'Le remboursement reprend selon ce qui a été convenu.' else message_commission end,
         updated_at = now() where id = p_id;
end $$;

-- ---------------------------------------------------------------- 15. Changements d'étape (sans contourner le circuit)
create or replace function public.changer_statut_avenir(p_id uuid, p_statut text, p_message text default null,
  p_audition_le timestamptz default null, p_audition_lieu text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) les étapes d'argent (contrat, versement, retard, suspension, médiation, solde) ont leur fonction ;
-- l'abandon est décidé par la présidence (décision du bureau notée), avec un motif, et donne une attestation de fin ;
-- réservé à la présidence, à la trésorerie et au secrétaire de séance ; fixer l'audition convoque la commission
declare d dossiers_avenir; reste numeric;
begin
  if not _avenir_pilote(p_id) then raise exception 'Les étapes sont conduites par la présidence, la trésorerie ou le secrétaire de séance.'; end if;
  if p_statut not in ('incomplet','instruction','audition','deliberation','reporte','clos','abandonne') then
    raise exception 'Cette étape se fait par son propre bouton (contrat, versement, remboursement, médiation).'; end if;
  if p_audition_le is not null or nullif(btrim(coalesce(p_audition_lieu, '')), '') is not null then
    raise exception 'L’audition se fixe avec « Fixer l’audition » (48 heures à l’avance, entre 8 h et 21 h, sauf urgence motivée).'; end if;
  select * into d from dossiers_avenir where id = p_id for update;
  if d.id is null or d.statut = 'brouillon' then raise exception 'Dossier introuvable.'; end if;
  if _avenir_motif_deport(p_id, auth.uid()) is not null then raise exception 'Vous êtes déporté de ce dossier.'; end if;
  if p_statut in ('incomplet','instruction','audition','deliberation') and d.statut not in ('depose','incomplet','instruction','audition','deliberation','reporte') then
    raise exception 'La décision est prise : le dossier ne revient pas à l’étude.'; end if;
  if p_statut = 'audition' then raise exception 'L’audition se fixe avec sa date et son lieu (bouton « Fixer l’audition »).'; end if;
  if p_statut = 'reporte' and d.statut not in ('instruction','audition','deliberation') then raise exception 'Seul un dossier à l’étude se reporte (par la décision).'; end if;
  if p_statut = 'clos' then
    if d.statut in ('contrat_a_signer','accorde','accorde_partiel','verse_partiel') then
      if exists (select 1 from versements_avenir v where v.dossier_id = p_id and v.valide_le is not null and v.annule_le is null) then
        raise exception 'De l’argent a déjà été versé pour ce dossier : il se termine par le solde ou par l’abandon décidé par le bureau.'; end if;
      if _avenir_signataire(p_id) is null then raise exception 'Clore un accord (et libérer le montant) est décidé par le président ou la trésorière.'; end if;
      if char_length(btrim(coalesce(p_message, ''))) < 10 then raise exception 'Écrivez pourquoi l’accord est clos (il libère le montant réservé).'; end if;
    elsif d.statut not in ('depose','incomplet','instruction','audition','deliberation','reporte','refuse','verse') then
      raise exception 'Ce prêt est en cours de remboursement : il se termine par le solde ou par l’abandon décidé par le bureau.'; end if;
  end if;
  if p_statut = 'abandonne' then
    if _avenir_signataire(p_id) is distinct from 'presidence' then raise exception 'L’abandon d’une créance est décidé par le bureau et signé par la présidence.'; end if;
    if d.statut not in ('en_remboursement','en_retard','suspendu','mediation','verse_partiel') then raise exception 'Aucun prêt en cours sur ce dossier.'; end if;
    if char_length(btrim(coalesce(p_message, ''))) < 10 then raise exception 'Écrivez la décision du bureau (date et motif).'; end if;
  end if;
  reste := _prete_avenir(p_id) - _rembourse_avenir(p_id);
  if p_statut = 'clos' then
    update avenir_contrats set annule_le = now(), annule_motif = 'accord clos' where dossier_id = p_id and annule_le is null;
    update versements_avenir set annule_le = now(), annule_par = auth.uid(), annule_motif = 'Dossier clos'
     where dossier_id = p_id and valide_le is null and annule_le is null;
  end if;
  update dossiers_avenir set statut = p_statut, decision_a_confirmer = false,
    message_commission = case when p_statut = 'abandonne' then 'La famille a décidé de ne plus vous demander le reste. Prenez soin de vous.'
                              else coalesce(nullif(trim(coalesce(p_message,'')),''), message_commission) end,
    fin_motif = case when p_statut in ('abandonne','clos') then nullif(left(btrim(coalesce(p_message, '')), 1000), '') else fin_motif end,
    clos_le = case when p_statut in ('abandonne','clos') then now() else clos_le end,
    updated_at = now() where id = p_id;
  perform _avenir_journal(p_id, 'avenir_etape', jsonb_build_object('de', d.statut, 'vers', p_statut));
  if p_statut = 'abandonne' then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'avenir_abandon_creance', 'dossiers_avenir', p_id::text, jsonb_build_object('motif', left(btrim(p_message), 500)));
    perform _avenir_emettre(p_id, 'attestation_fin', null, jsonb_build_object('dossier', d.numero, 'emprunteur', nom_affiche(d.profil_id),
      'issue', 'abandon', 'montant_pret', d.montant_pret, 'montant_aide', d.montant_aide, 'rendu', _rembourse_avenir(p_id), 'abandonne', reste,
      'premier_versement', (select min(valide_le) from versements_avenir where dossier_id = p_id and valide_le is not null), 'fin_le', now()), true);
  end if;
end $$;

-- ---------------------------------------------------------------- 16. Rappels (chaque nuit) : DANS L'ESPACE, priorité 0 (jamais d'e-mail)
create or replace function public.avenir_rappels(p_jour date default current_date) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; e record; r int; n_j5 int := 0; n_j15 int := 0; n_appel int := 0; n_med int := 0; n_md int := 0; n_rep int := 0;
        tres uuid[]; pres uuid[];
begin
  -- tâche de nuit seulement (pg_cron ou clé de service) ; la date est celle du serveur (une date choisie n'est permise
  -- qu'aux essais locaux, lancés par le propriétaire de la base)
  if auth.uid() is not null then raise exception 'Réservé à la tâche de nuit.'; end if;
  if session_user <> 'postgres' then p_jour := current_date; end if;
  tres := array(select x from unnest(_commission_avenir()) x where _place_argent(x) = 'tresorerie');
  pres := array(select x from unnest(_commission_avenir()) x where _place_argent(x) = 'presidence');
  -- accord non utilisé : jamais de clôture automatique. Un contrat pas signé après 30 jours : rappel au bénéficiaire. Condition
  -- suspensive passée, ou rien versé 12 mois après la décision : le président et la trésorière sont prévenus (ils closent, ce qui libère le montant).
  for d in select * from dossiers_avenir x where x.statut = 'contrat_a_signer' and x.decide_le < p_jour - interval '30 days' loop
    perform notifier(array[d.profil_id], 'avenir.contrat', 'Fonds d’avenir : votre contrat attend votre signature',
      'Rien n’est versé avant votre signature. Une question ? Écrivez à la commission depuis votre espace.', '/espace#projet',
      'avenir:' || d.id || ':contrat-rappel:' || to_char(p_jour, 'YYYYMM'), 0::smallint, true);
  end loop;
  for d in select * from dossiers_avenir x where x.statut in ('contrat_a_signer','accorde','accorde_partiel')
              and not exists (select 1 from versements_avenir v where v.dossier_id = x.id and v.valide_le is not null and v.annule_le is null)
              and ((x.conditions_suspensives is not null and x.conditions_levees_le is null and x.conditions_avant < p_jour)
                   or x.decide_le < p_jour - interval '12 months') loop
    perform notifier(array(select y from unnest(pres || tres) y where _avenir_motif_deport(d.id, y) is null),
      'avenir.accord', 'Fonds d’avenir : un accord non utilisé',
      'Dossier ' || coalesce(d.numero, '') || ' : ' || case when d.conditions_suspensives is not null and d.conditions_levees_le is null and d.conditions_avant < p_jour
        then 'la condition suspensive n’est pas remplie à sa date.' else 'rien n’a été versé depuis 12 mois.' end || ' À clore (le montant réservé sera libéré) ou à prolonger.',
      '/admin#avenir', 'avenir:' || d.id || ':accord-non-utilise', 1::smallint, true);
  end loop;
  -- fin de suspension : le remboursement reprend
  for d in select * from dossiers_avenir where statut = 'suspendu' and suspendu_jusquau <= p_jour loop
    update dossiers_avenir set statut = 'en_remboursement', suspendu_jusquau = null, updated_at = now() where id = d.id;
    n_rep := n_rep + 1;
  end loop;
  for d in select * from dossiers_avenir where statut in ('en_remboursement','en_retard','mediation') loop
    -- J-5 : la prochaine mensualité
    for e in select * from _avenir_etat_echeances(d.id, p_jour) x where x.etat in ('a_venir','partielle') and x.date_echeance = p_jour + 5 loop
      perform notifier(array[d.profil_id], 'avenir.rappel', 'Fonds d’avenir : prochaine mensualité',
        'Votre mensualité de ' || _avenir_en_chiffres(e.montant - e.paye) || ' est prévue le ' || to_char(e.date_echeance, 'DD/MM') || '. Un coup dur ? Demandez une suspension depuis votre espace.',
        '/espace#projet', 'avenir:' || d.id || ':j-5:' || e.rang || ':' || to_char(e.date_echeance, 'YYYYMMDD'), 0::smallint, true);
      n_j5 := n_j5 + 1;
    end loop;
    r := _avenir_jours_retard(d.id, p_jour);
    -- J+15 : rappel bienveillant (lettre consultable), le dossier passe « en retard »
    if r >= 15 then
      if d.statut = 'en_remboursement' then
        update dossiers_avenir set statut = 'en_retard', retard_depuis = p_jour - r, updated_at = now() where id = d.id;
      end if;
      for e in select * from _avenir_etat_echeances(d.id, p_jour) x where x.etat = 'en_retard' and x.jours_retard >= 15 loop
        if not exists (select 1 from avenir_documents where dossier_id = d.id and nature = 'rappel' and donnees->>'rang' = e.rang::text and donnees->>'date_echeance' = e.date_echeance::text) then
          perform _avenir_emettre(d.id, 'rappel', null, jsonb_build_object('dossier', d.numero, 'emprunteur', nom_affiche(d.profil_id),
            'rang', e.rang, 'date_echeance', e.date_echeance, 'montant', e.montant - e.paye, 'reste', _prete_avenir(d.id) - _rembourse_avenir(d.id), 'le', p_jour), true);
          perform notifier(array[d.profil_id], 'avenir.rappel', 'Fonds d’avenir : un petit rappel',
            'Une mensualité n’est pas encore arrivée. Si c’est difficile en ce moment, dites-le : on trouve une solution ensemble.',
            '/espace#projet', 'avenir:' || d.id || ':j+15:' || e.rang || ':' || to_char(e.date_echeance, 'YYYYMMDD'), 0::smallint, true);
          n_j15 := n_j15 + 1;
        end if;
      end loop;
    end if;
    -- 1 mois : un appel de la trésorerie ; 3 mois : proposer la médiation ; 6 mois : la mise en demeure devient possible
    if r >= 30 then
      if notifier(array(select y from unnest(tres) y where _avenir_motif_deport(d.id, y) is null), 'avenir.retard', 'Fonds d’avenir : un appel à passer', 'Dossier ' || coalesce(d.numero, '') || ' : une mensualité a plus d’un mois de retard.',
           '/admin#avenir', 'avenir:' || d.id || ':appel:' || to_char(coalesce(d.retard_depuis, p_jour - r), 'YYYYMMDD'), 1::smallint, true) > 0 then n_appel := n_appel + 1; end if;
    end if;
    if r >= 90 and d.statut <> 'mediation' then
      if notifier(array(select y from unnest(pres || tres) y where _avenir_motif_deport(d.id, y) is null), 'avenir.retard', 'Fonds d’avenir : proposer une médiation', 'Dossier ' || coalesce(d.numero, '') || ' : trois mois de retard. Proposez un aîné pour une médiation familiale.',
           '/admin#avenir', 'avenir:' || d.id || ':mediation:' || to_char(coalesce(d.retard_depuis, p_jour - r), 'YYYYMMDD'), 1::smallint, true) > 0 then n_med := n_med + 1; end if;
    end if;
    if r >= 180 then
      if notifier(array(select y from unnest(pres) y where _avenir_motif_deport(d.id, y) is null), 'avenir.retard', 'Fonds d’avenir : décision du bureau à prendre', 'Dossier ' || coalesce(d.numero, '') || ' : six mois de retard. Le bureau décide : mise en demeure ou abandon.',
           '/admin#avenir', 'avenir:' || d.id || ':6mois:' || to_char(coalesce(d.retard_depuis, p_jour - r), 'YYYYMMDD'), 1::smallint, true) > 0 then n_md := n_md + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('j_moins_5', n_j5, 'j_plus_15', n_j15, 'appels', n_appel, 'mediations', n_med, 'six_mois', n_md, 'reprises', n_rep);
end $$;

-- ---------------------------------------------------------------- 17. PV de commission, mise en demeure, rapport à l'AG
create or replace function public.etablir_pv_avenir(p_id uuid, p_secretaire uuid, p_lieu text default null, p_observations text default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; seance jsonb; dec jsonb;
begin
  if not _avenir_pilote(p_id) then raise exception 'Le PV est établi par la présidence, la trésorerie ou le secrétaire de séance.'; end if;
  select * into d from dossiers_avenir where id = p_id;
  if d.id is null or d.decide_le is null then raise exception 'Le PV s’établit après la décision.'; end if;
  if d.decision_a_confirmer then raise exception 'La décision d’avant la mise à jour doit d’abord être confirmée ou refaite.'; end if;
  if p_secretaire is null or not (p_secretaire = any(_commission_avenir())) then raise exception 'Le secrétaire de séance est un membre de la commission.'; end if;
  if _avenir_motif_deport(p_id, p_secretaire) is not null then raise exception 'Le secrétaire de séance ne peut pas être déporté de ce dossier.'; end if;
  if _coffre_garde_libre(p_observations) is not null then raise exception 'Rien n’est enregistré : ce texte contient %', _coffre_garde_libre(p_observations); end if;
  seance := _avenir_seance(p_id);
  -- le PV reprend la décision telle qu'elle a été prise (document émis), pas l'état du jour (allongement, etc.)
  select donnees into dec from avenir_documents where dossier_id = p_id and nature = 'decision' order by cree_le desc limit 1;
  return _avenir_emettre(p_id, 'pv', null, jsonb_build_object('dossier', d.numero, 'demandeur', nom_affiche(d.profil_id), 'type', d.type, 'titre', d.titre,
    'audition_le', d.audition_le, 'audition_mode', d.audition_mode, 'decide_le', d.decide_le, 'decision', coalesce(dec->>'decision', d.decision, d.statut),
    'montant_aide', coalesce((dec->>'montant_aide')::numeric, d.montant_aide), 'montant_pret', coalesce((dec->>'montant_pret')::numeric, d.montant_pret),
    'duree_mois', coalesce((dec->>'duree_mois')::int, d.duree_mois), 'differe_mois', coalesce((dec->>'differe_mois')::int, d.differe_mois),
    'motifs', coalesce(dec->>'motifs', d.motifs), 'conditions', coalesce(dec->>'conditions', d.conditions), 'conditions_suspensives', dec->>'conditions_suspensives', 'contre_majorite', d.ecart_majorite_motif is not null, 'motif_ecart', d.ecart_majorite_motif,
    -- 6e passage : une décision d'avant la mise à jour, confirmée, est signée par la personne qui l'a confirmée (pas l'ancien signataire)
    'secretaire', nom_affiche(p_secretaire), 'signataire_decision', nom_affiche(coalesce(d.decision_confirmee_par, d.decide_par)),
    'confirmee_le', d.decision_confirmee_le, 'decide_le_initial', case when d.decision_confirmee_le is not null then d.decide_le end,
    'lieu', nullif(left(btrim(coalesce(p_lieu, '')), 120), ''),
    'observations', nullif(left(btrim(coalesce(p_observations, '')), 1500), ''), 'dirigeant', _avenir_est_dirigeant(d.profil_id),
    'votants', seance->'votants', 'deportes', seance->'deportes', 'pour', seance->'pour', 'refus', seance->'refus', 'report', seance->'report',
    'moyenne', seance->'moyenne', 'quorum', seance->'quorum', 'confidentiel', true, 'deports_leves', seance->'deports_leves',
    'audition_tenue_le', d.audition_tenue_le, 'audition_presents', d.audition_presents, 'sans_audition_motif', d.sans_audition_motif,
    'chronologie', coalesce((select jsonb_agg(jsonb_build_object('le', j.le, 'action', j.action, 'par', j.acteur_nom) order by j.le)
                             from journal j where j.objet = 'dossiers_avenir' and j.objet_id = p_id::text
                               and j.le <= greatest(d.decide_le, d.decision_confirmee_le) + interval '1 minute'
                               and j.action in ('avenir_etape','avenir_declaration_liens','avenir_deport','avenir_audition_fixee','avenir_audition_tenue',
                                                'avenir_vote','avenir_decision','avenir_demande_reliee','decision_contre_majorite','avenir_deport_leve',
                                                'avenir_decision_confirmee')), '[]')), false);
end $$;

create or replace function public.etablir_mise_en_demeure_avenir(p_id uuid, p_decision_bureau_le date, p_delai_jours int default 30) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; r int; a adresses_postales;
begin
  if _avenir_signataire(p_id) is distinct from 'presidence' then
    raise exception 'La mise en demeure est signée par le président (le vice-président s’il est absent ou déporté), sur décision du bureau.'; end if;
  select * into d from dossiers_avenir where id = p_id;
  if d.id is null or d.statut not in ('en_retard','mediation') then raise exception 'La mise en demeure ne concerne qu’un prêt en retard ou en médiation.'; end if;
  if _avenir_motif_deport(p_id, auth.uid()) is not null then raise exception 'Vous êtes déporté de ce dossier : l’autre membre de la présidence signe.'; end if;
  r := _avenir_jours_retard(p_id);
  if r < 180 then raise exception 'Le règlement prévoit six mois de retard avant une mise en demeure (% jours aujourd’hui). Avant : rappel, appel, médiation.', r; end if;
  if p_decision_bureau_le is null or p_decision_bureau_le > current_date then raise exception 'Indiquez la date de la décision du bureau.'; end if;
  if coalesce(p_delai_jours, 0) not between 15 and 90 then raise exception 'Le délai laissé va de 15 à 90 jours.'; end if;
  select * into a from adresses_postales where profil_id = d.profil_id;
  perform _avenir_journal(p_id, 'avenir_mise_en_demeure', jsonb_build_object('decision_bureau_le', p_decision_bureau_le));
  return _avenir_emettre(p_id, 'mise_en_demeure', null, jsonb_build_object('dossier', d.numero, 'emprunteur', nom_affiche(d.profil_id),
    'adresse', case when a.profil_id is not null then jsonb_build_object('adresse', a.adresse, 'complement', a.complement, 'code_postal', a.code_postal, 'ville', a.ville, 'pays', a.pays) end,
    'contrat_signe_le', (select signe_le from avenir_contrats where dossier_id = p_id and annule_le is null),
    'montant_pret', d.montant_pret, 'prete', _prete_avenir(p_id), 'rendu', _rembourse_avenir(p_id), 'reste', _prete_avenir(p_id) - _rembourse_avenir(p_id),
    'echu_impaye', (select coalesce(sum(montant - paye), 0) from _avenir_etat_echeances(p_id) where etat = 'en_retard'),
    'jours_retard', r, 'retard_depuis', d.retard_depuis, 'mediation_aine', d.mediation_aine, 'mediation_le', d.mediation_le,
    'decision_bureau_le', p_decision_bureau_le, 'delai_jours', p_delai_jours, 'president', nom_affiche(auth.uid()),
    'avocate', 'Maître Jessica Afula, avocate au barreau de Paris', 'le', now()), true);
end $$;

-- Rapport à l'AG : aucun nom, aucun montant par personne ; les aides à un dirigeant sont signalées (nombre et total)
create or replace function public.avenir_rapport_ag(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (_est_commission() or est_gouvernement()) then raise exception 'Réservé au bureau.'; end if;
  -- moins de 3 dossiers aidés sur la période : pas de totaux (ils seraient les montants d'une ou deux personnes)
  if (select count(distinct v.dossier_id) from versements_avenir v where v.valide_le::date between p_debut and p_fin and v.annule_le is null) < 3 then
    return jsonb_build_object('du', p_debut, 'au', p_fin, 'non_detaille', true,
      'deposes', (select count(*) from dossiers_avenir where depose_le::date between p_debut and p_fin),
      'decisions_nombre', (select count(*) from dossiers_avenir where decide_le::date between p_debut and p_fin),
      'deports', (select count(*) from votes_avenir v join dossiers_avenir d on d.id = v.dossier_id where v.deport and d.decide_le::date between p_debut and p_fin),
      'deports_leves', (select count(*) from avenir_deports_leves l where l.contresigne_le::date between p_debut and p_fin));
  end if;
  return jsonb_build_object('du', p_debut, 'au', p_fin,
    'deposes', (select count(*) from dossiers_avenir where depose_le::date between p_debut and p_fin),
    'decisions', coalesce((select jsonb_object_agg(k, n) from (select coalesce(decision, statut) k, count(*) n from dossiers_avenir
                    where decide_le::date between p_debut and p_fin group by 1) t), '{}'),
    'par_type', coalesce((select jsonb_object_agg(type, n) from (select type, count(*) n from dossiers_avenir where decide_le::date between p_debut and p_fin
                    and coalesce(decision, '') in ('accorde','accorde_partiel') group by 1) t), '{}'),
    'aide_versee', (select coalesce(sum(v.montant), 0) from versements_avenir v where v.part = 'aide' and v.valide_le::date between p_debut and p_fin),
    'pret_verse', (select coalesce(sum(v.montant), 0) from versements_avenir v where v.part = 'pret' and v.valide_le::date between p_debut and p_fin),
    'rembourse', (select coalesce(sum(r.montant), 0) from remboursements_avenir r where r.date_paiement between p_debut and p_fin),
    'dirigeants', jsonb_build_object('masque', (select count(*) from dossiers_avenir d where d.decide_le::date between p_debut and p_fin and coalesce(d.decision, '') in ('accorde','accorde_partiel') and _avenir_est_dirigeant(d.profil_id)) between 1 and 2,
       'nombre', (select count(*) from dossiers_avenir d where d.decide_le::date between p_debut and p_fin and coalesce(d.decision, '') in ('accorde','accorde_partiel') and _avenir_est_dirigeant(d.profil_id)),
       'total', (select coalesce(sum(d.montant_aide + d.montant_pret), 0) from dossiers_avenir d where d.decide_le::date between p_debut and p_fin and coalesce(d.decision, '') in ('accorde','accorde_partiel') and _avenir_est_dirigeant(d.profil_id))),
    'deports', (select count(*) from votes_avenir v join dossiers_avenir d on d.id = v.dossier_id where v.deport and d.decide_le::date between p_debut and p_fin),
    'abandons', (select count(*) from dossiers_avenir where statut = 'abandonne' and clos_le::date between p_debut and p_fin),
    'deports_leves', (select count(*) from avenir_deports_leves l where l.contresigne_le::date between p_debut and p_fin));
end $$;

-- ---------------------------------------------------------------- 18. Dons au fonds d'avenir et état du fonds
-- Règle proposée (avec l'expert-comptable) : un don AFFECTÉ par le donateur au fonds d'avenir y va à 100 % (volonté du
-- donateur) ; il n'alimente pas la réserve des épreuves ; non utilisé à la clôture, il passe en « fonds dédiés ». Un don libre
-- reste aux ressources générales. Affectés d'office : les dons en ligne du bouton « Faire un don au fonds d'avenir ».
create or replace function public._avenir_dons_total() returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  with affectes as (
    select p.id from paiements p
     where p.objet = 'don' and p.sens = 'encaissement'
       and ((p.cagnotte_id is null and p.evenement_id is null and coalesce(p.reference, '') like 'HA-%')
            or exists (select 1 from avenir_dons a where a.paiement_id = p.id)))
  select coalesce(sum(case when p.sens = 'remboursement' then -p.montant else p.montant end), 0)
    from paiements p where p.id in (select id from affectes) or p.origine_id in (select id from affectes);
$$;

create or replace function public.affecter_don_avenir(p_paiement uuid, p_oui boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if _avenir_signataire(null) is null then raise exception 'Réservé au président et à la trésorière.'; end if;
  if not exists (select 1 from paiements where id = p_paiement and objet = 'don' and sens = 'encaissement' and cagnotte_id is null) then
    raise exception 'Seul un don (hors cagnotte) peut être affecté au fonds d’avenir.'; end if;
  if p_oui then insert into avenir_dons (paiement_id, affecte_par) values (p_paiement, auth.uid()) on conflict do nothing;
  else delete from avenir_dons where paiement_id = p_paiement; end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), case when p_oui then 'avenir_don_affecte' else 'avenir_don_desaffecte' end, 'paiements', p_paiement::text, '{}'::jsonb);
end $$;

-- Calcul seul (sans contrôle d'accès)
create or replace function public._avenir_calcul() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare f jsonb; prete numeric; rembourse numeric; abandon numeric; dons numeric; dispo numeric; pct numeric; engage numeric; aide_versee numeric;
begin
  f := _etat_fonds('2000-01-01', current_date);
  select coalesce(sum(montant), 0) into prete from versements_avenir where part = 'pret' and valide_le is not null;
  select coalesce(sum(montant), 0) into rembourse from remboursements_avenir;
  select coalesce(sum(_prete_avenir(id) - _rembourse_avenir(id)), 0) into abandon from dossiers_avenir where statut = 'abandonne';
  dons := _avenir_dons_total();
  -- engagé : accordé mais pas encore versé (réservé dès la décision, libéré si l'accord tombe)
  select coalesce(sum(greatest(d.montant_aide - coalesce((select sum(v.montant) from versements_avenir v where v.dossier_id = d.id and v.part = 'aide' and v.valide_le is not null), 0), 0)
                    + greatest(d.montant_pret - coalesce((select sum(v.montant) from versements_avenir v where v.dossier_id = d.id and v.part = 'pret' and v.valide_le is not null), 0), 0)), 0)
    into engage from dossiers_avenir d where d.statut in ('contrat_a_signer','accorde','accorde_partiel','verse_partiel');
  pct := coalesce(nullif((select valeur from reglages where cle = 'avenir_plafond_pct'), '')::numeric, 30);
  dispo := round(coalesce((f->>'disponible')::numeric, 0) + dons - prete + rembourse - engage, 2);
  return jsonb_build_object('disponible_fonds', (f->>'disponible')::numeric, 'reserve_epreuves', (f->>'reserve')::numeric, 'dons_avenir', dons,
    'encours_prete', round(prete - rembourse - abandon, 2), 'abandonne', abandon, 'prete_total', prete, 'rembourse_total', rembourse,
    'engage', engage, 'aide_versee', (select coalesce(sum(montant), 0) from versements_avenir where part = 'aide' and valide_le is not null),
    'disponible', dispo, 'plafond_pct', pct, 'plafond', greatest(round(dispo * pct / 100, 2), 0),
    'quorum', _avenir_quorum());
end $$;

create or replace function public.avenir_tableau() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (avenir_documents) les dons affectés au fonds comptent ; l'encours ne compte plus les dettes abandonnées (elles restent sorties du disponible)
begin
  if not _est_commission() then raise exception 'Réservé à la commission du fonds d’avenir.'; end if;
  return _avenir_calcul();
end $$;

-- Ce que tout membre voit AVANT de déposer : plafond indicatif du jour, règles, critères (grille sur 100 du cadre, 29/12)
create or replace function public.avenir_regles() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c jsonb := _avenir_calcul();
begin
  if auth.uid() is null then raise exception 'Connectez-vous.'; end if;
  return jsonb_build_object('plafond', c->'plafond', 'plafond_pct', c->'plafond_pct', 'duree_max_mois', 48, 'differe_max_mois', 12,
    'delai_decision_jours', 8, 'quorum', c->'quorum', 'jour_echeance', coalesce(nullif((select valeur from reglages where cle = 'avenir_jour_echeance'), '')::int, 5),
    'ecrit_obligatoire_au_dela', 1500, 'declaration_2062_au_dela', 5000,
    'criteres', jsonb_build_array(
      jsonb_build_object('cle', 'besoin', 'titre', 'Besoin réel', 'sur', 25), jsonb_build_object('cle', 'utilite', 'titre', 'Utilité du projet', 'sur', 20),
      jsonb_build_object('cle', 'preparation', 'titre', 'Préparation (devis, étapes, aides demandées)', 'sur', 15), jsonb_build_object('cle', 'efforts', 'titre', 'Efforts déjà faits (apport, démarches)', 'sur', 15),
      jsonb_build_object('cle', 'remboursement', 'titre', 'Capacité à rembourser', 'sur', 10), jsonb_build_object('cle', 'engagement', 'titre', 'Engagement pour la famille (bonus)', 'sur', 10),
      jsonb_build_object('cle', 'audition', 'titre', 'Audition', 'sur', 5)));
end $$;

-- ---------------------------------------------------------------- 19. Pièces du dossier (rangement « avenir », privé)
insert into storage.buckets (id, name, public) values ('avenir', 'avenir', false) on conflict (id) do nothing;

create or replace function public._avenir_dossier_du_chemin(p_nom text) returns uuid
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  return split_part(coalesce(p_nom, ''), '/', 1)::uuid;
exception when others then return null;
end $$;

create or replace function public._avenir_depot_permis(p_nom text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and p_nom ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$'
     and exists (select 1 from dossiers_avenir d where d.id = _avenir_dossier_du_chemin(p_nom)
                  and ((d.profil_id = auth.uid() and d.statut in ('brouillon','incomplet','depose','instruction','audition','contrat_a_signer','accorde','accorde_partiel','verse_partiel'))
                       or (_avenir_signataire(d.id) is not null and d.statut in ('accorde','accorde_partiel','verse_partiel','verse','en_remboursement'))))
     and (select count(*) from avenir_pieces p where p.dossier_id = _avenir_dossier_du_chemin(p_nom) and p.efface_le is null) < 15;
$$;

-- Lecture directe : le demandeur ; la commission (non déportée) et l'accompagnant (avec l'accord du demandeur) passent par
-- avenir_piece_ouvrir (journal), puis un lien signé
create or replace function public._avenir_piece_lisible(p_nom text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from avenir_pieces p join dossiers_avenir d on d.id = p.dossier_id
                  where p.chemin = p_nom and p.efface_le is null
                    and (d.profil_id = auth.uid()
                         or (d.statut <> 'brouillon' and _est_commission() and _avenir_motif_deport(d.id, auth.uid()) is null)
                         or (d.statut <> 'brouillon' and d.accompagnant_id = auth.uid() and d.accord_accompagnant)));
$$;

drop policy if exists avenir_depot on storage.objects;
create policy avenir_depot on storage.objects for insert to authenticated with check (bucket_id = 'avenir' and public._avenir_depot_permis(name));
drop policy if exists avenir_lecture on storage.objects;
create policy avenir_lecture on storage.objects for select to authenticated using (bucket_id = 'avenir' and public._avenir_piece_lisible(name));

drop function if exists public.ajouter_piece_avenir(uuid,text,text,text,text,integer);
create or replace function public.ajouter_piece_avenir(p_id uuid, p_nature text, p_libelle text, p_chemin text, p_nom_fichier text, p_taille int default null,
  p_montant numeric default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  if not exists (select 1 from dossiers_avenir where id = p_id and (profil_id = auth.uid() or _avenir_signataire(id) is not null)) then raise exception 'Dossier introuvable.'; end if;
  if p_chemin is null or split_part(p_chemin, '/', 1) <> p_id::text then raise exception 'Fichier introuvable.'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'avenir' and o.name = p_chemin and o.owner = auth.uid()) then raise exception 'Fichier introuvable.'; end if;
  if p_nature not in ('devis','facture','bail','attestation_aide','refus_aide','scolarite','budget','autre') then raise exception 'Type de pièce inconnu.'; end if;
  if _coffre_garde_libre(p_libelle) is not null or _coffre_garde_libre(p_nom_fichier) is not null then
    raise exception 'Le nom de la pièce contient un numéro protégé : renommez-la.'; end if;
  if p_montant is not null and p_montant <= 0 then raise exception 'Le montant de la pièce doit être positif.'; end if;
  -- 6e passage : un montant arrondi au centime qui tombe à 0 (ex. 0,001) : message clair, pas l'erreur brute de la contrainte
  if p_montant is not null and round(p_montant, 2) < 0.01 then raise exception 'Montant invalide : au moins 0,01 €.'; end if;
  insert into avenir_pieces (dossier_id, nature, libelle, chemin, nom_fichier, taille, ajoute_par, montant)
  values (p_id, p_nature, nullif(left(btrim(coalesce(p_libelle, '')), 120), ''), p_chemin, left(coalesce(p_nom_fichier, ''), 200), p_taille, auth.uid(), p_montant)
  on conflict (chemin) do nothing returning id into v;
  return v;
end $$;

create or replace function public.retirer_piece_avenir(p_piece uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update avenir_pieces p set efface_le = now() from dossiers_avenir d
   where p.id = p_piece and d.id = p.dossier_id and d.profil_id = auth.uid() and p.efface_le is null and d.statut in ('brouillon','incomplet');
  if not found then raise exception 'Cette pièce ne peut plus être retirée (le dossier est chez la commission).'; end if;
end $$;

create or replace function public.avenir_piece_ouvrir(p_piece uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare p avenir_pieces; d dossiers_avenir;
begin
  select * into p from avenir_pieces where id = p_piece and efface_le is null;
  select * into d from dossiers_avenir where id = p.dossier_id;
  if p.id is null or not _avenir_piece_lisible(p.chemin) then raise exception 'Pièce introuvable.'; end if;
  if d.profil_id <> auth.uid() then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'avenir_piece_ouverte', 'dossiers_avenir', d.id::text, jsonb_build_object('piece', p.id, 'nature', p.nature));
  end if;
  return p.chemin;
end $$;

create or replace function public.avenir_pieces_a_effacer() returns table (bucket text, chemin text, raison text)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'avenir'::text, p.chemin, case when p.efface_le is not null then 'avenir : retirée' else 'avenir : dossier clos depuis 30 jours' end
    from avenir_pieces p join dossiers_avenir d on d.id = p.dossier_id
   where (p.efface_le is not null and not exists (select 1 from versements_avenir v where v.piece_id = p.id and v.valide_le is not null))
      or (not exists (select 1 from versements_avenir v where v.piece_id = p.id and v.valide_le is not null)   -- justificatif d'un paiement : gardé
          and d.statut in ('refuse','clos','solde','abandonne') and coalesce(d.clos_le, d.decide_le, d.updated_at)
          < now() - make_interval(days => coalesce(nullif((select valeur from reglages where cle = 'coffre_delai_jours'), '')::int, 30)));
$$;

create or replace function public.avenir_pieces_effacees(p_chemins text[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  delete from avenir_pieces where chemin = any(p_chemins);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------- 20. Le dossier du demandeur (guidé avant dépôt)
create or replace function public.enregistrer_dossier_avenir(p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) montant demandé, forme souhaitée, devis, date limite, explication des aides, lien avec une demande
declare v uuid := nullif(p->>'id','')::uuid; d dossiers_avenir; dem uuid := nullif(p->>'demande_id','')::uuid; ref uuid;
begin
  perform _exiger_membre_adulte();
  if v is not null then
    select * into d from dossiers_avenir where id = v and profil_id = auth.uid();
    if d.id is null then raise exception 'Dossier introuvable.'; end if;
    if d.statut not in ('brouillon','incomplet') then raise exception 'Ce dossier est déjà chez la commission : il ne se modifie plus.'; end if;
  end if;
  if dem is not null then
    if not exists (select 1 from demandes q where q.id = dem and q.auteur_id = auth.uid()) then raise exception 'Demande introuvable.'; end if;
    select referent_id into ref from demandes where id = dem;
  end if;
  if coalesce(p->>'forme_souhaitee', '') not in ('', 'don', 'pret', 'mixte', 'sans_avis') then raise exception 'Forme inconnue.'; end if;
  insert into dossiers_avenir as x (id, profil_id, beneficiaire, beneficiaire_mineur, type, titre, description, cout_total, aides, apport, prestataire,
                                    audition_mode, famille_invitee, montant_demande, forme_souhaitee, devis_reference, devis_montant, date_limite,
                                    aides_explication, demande_id, accompagnant_id, accord_accompagnant)
  values (coalesce(v, gen_random_uuid()), auth.uid(), nullif(left(trim(coalesce(p->>'beneficiaire','')),60),''), coalesce((p->>'beneficiaire_mineur')::boolean, false),
    coalesce(nullif(p->>'type',''),'autre'), left(trim(coalesce(p->>'titre','')),140), left(trim(coalesce(p->>'description','')),3000),
    greatest(coalesce(nullif(p->>'cout_total','')::numeric,0),0), coalesce(p->'aides','[]'::jsonb), greatest(coalesce(nullif(p->>'apport','')::numeric,0),0),
    nullif(left(trim(coalesce(p->>'prestataire','')),140),''), coalesce(nullif(p->>'audition_mode',''),'famille'), nullif(left(trim(coalesce(p->>'famille_invitee','')),300),''),
    nullif(greatest(coalesce(nullif(p->>'montant_demande','')::numeric, 0), 0), 0), nullif(p->>'forme_souhaitee', ''),
    nullif(left(trim(coalesce(p->>'devis_reference','')),140),''), nullif(greatest(coalesce(nullif(p->>'devis_montant','')::numeric, 0), 0), 0),
    nullif(p->>'date_limite','')::date, nullif(left(trim(coalesce(p->>'aides_explication','')),1000),''),
    dem, ref, coalesce((p->>'accord_accompagnant')::boolean, false) and ref is not null)
  on conflict (id) do update set beneficiaire = excluded.beneficiaire, beneficiaire_mineur = excluded.beneficiaire_mineur, type = excluded.type,
    titre = excluded.titre, description = excluded.description, cout_total = excluded.cout_total, aides = excluded.aides, apport = excluded.apport,
    prestataire = excluded.prestataire, audition_mode = excluded.audition_mode, famille_invitee = excluded.famille_invitee,
    montant_demande = excluded.montant_demande, forme_souhaitee = excluded.forme_souhaitee, devis_reference = excluded.devis_reference,
    devis_montant = excluded.devis_montant, date_limite = excluded.date_limite, aides_explication = excluded.aides_explication,
    demande_id = excluded.demande_id, accompagnant_id = coalesce(excluded.accompagnant_id, x.accompagnant_id),
    accord_accompagnant = excluded.accord_accompagnant, updated_at = now()
  returning x.id into v;
  return v;
end $$;

create or replace function public.deposer_dossier_avenir(p_id uuid, p_consentement boolean) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) montant demandé obligatoire ; aides publiques d'abord : pas toutes « à demander » sans explication
declare d dossiers_avenir; num text; n_aides int; n_a_demander int;
begin
  select * into d from dossiers_avenir where id = p_id and profil_id = auth.uid() for update;
  if d.id is null then raise exception 'Dossier introuvable.'; end if;
  if d.statut not in ('brouillon','incomplet') then raise exception 'Ce dossier est déjà déposé.'; end if;
  if length(d.titre) < 3 or length(coalesce(d.description,'')) < 30 then raise exception 'Décrivez votre projet en quelques phrases avant de le déposer.'; end if;
  if d.cout_total <= 0 then raise exception 'Indiquez combien coûte le projet.'; end if;
  if coalesce(d.montant_demande, 0) <= 0 then raise exception 'Indiquez le montant que vous demandez à la maison.'; end if;
  if d.montant_demande > d.cout_total then raise exception 'Le montant demandé ne peut pas dépasser le coût du projet.'; end if;
  select count(*), count(*) filter (where coalesce(a->>'statut', 'a_demander') = 'a_demander') into n_aides, n_a_demander
    from jsonb_array_elements(coalesce(d.aides, '[]'::jsonb)) a where btrim(coalesce(a->>'nom', '')) <> '';
  if n_aides > 0 and n_a_demander = n_aides and char_length(btrim(coalesce(d.aides_explication, ''))) < 10 then
    raise exception 'Les aides publiques d’abord : demandez au moins l’une d’elles, ou expliquez pourquoi vous n’y avez pas droit.' using hint = 'dk_avenir_aides';
  end if;
  if not p_consentement then raise exception 'Merci d’accepter que la commission lise votre dossier.'; end if;
  if exists (select 1 from dossiers_avenir x where x.profil_id = auth.uid() and x.id <> d.id
             and x.statut in ('verse_partiel','en_remboursement','en_retard','suspendu','mediation','verse')
             and x.montant_pret > _rembourse_avenir(x.id)) then
    raise exception 'Un prêt du fonds d’avenir est encore en cours de remboursement : la commission ne peut pas étudier un nouveau dossier pour l’instant (sauf urgence, parlez-en à la Solidarité).'; end if;
  num := coalesce(d.numero, _avenir_numero('AV'));
  update dossiers_avenir set statut = 'depose', numero = num, depose_le = coalesce(depose_le, now()), consentement_le = now(), updated_at = now() where id = d.id;
  -- les membres de la commission liés au demandeur sont déportés d'office dès le dépôt (pas de tâche ni de vote attendu pour eux)
  perform _avenir_rafraichir_deports(d.id);
  return num;
end $$;

-- L'accompagnant lit le dossier qu'il accompagne seulement avec l'accord du demandeur
create or replace function public.accord_accompagnant_avenir(p_id uuid, p_oui boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update dossiers_avenir set accord_accompagnant = coalesce(p_oui, false) and accompagnant_id is not null, updated_at = now()
   where id = p_id and profil_id = auth.uid();
  if not found then raise exception 'Dossier introuvable.'; end if;
end $$;

create or replace function public.dossiers_avenir_accompagnes() returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', d.id, 'numero', d.numero, 'demandeur', nom_affiche(d.profil_id), 'titre', d.titre, 'type', d.type,
           'statut', d.statut, 'montant_demande', d.montant_demande, 'message_commission', d.message_commission, 'audition_le', d.audition_le,
           'pieces_manquantes', d.statut = 'incomplet')
    from dossiers_avenir d
   where d.accompagnant_id = auth.uid() and d.accord_accompagnant and d.statut <> 'brouillon' and d.profil_id <> auth.uid()
   order by d.updated_at desc;
$$;

-- Suivi du bénéficiaire : contrat, échéancier, versements, quittances, documents, aménagements, pièces
create or replace function public.mon_suivi_avenir(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d dossiers_avenir; c avenir_contrats;
begin
  select * into d from dossiers_avenir where id = p_id and profil_id = auth.uid();
  if d.id is null then raise exception 'Dossier introuvable.'; end if;
  select * into c from avenir_contrats where dossier_id = p_id and annule_le is null;
  return jsonb_build_object(
    'contrat', case when c.id is null then null else jsonb_build_object('id', c.id, 'nature', c.nature, 'signe_le', c.signe_le, 'contresigne_le', c.contresigne_le,
                                                                         'empreinte', c.empreinte, 'version', c.version) end,
    'echeances', coalesce((select jsonb_agg(to_jsonb(e) order by e.rang) from _avenir_etat_echeances(p_id) e), '[]'),
    'versements', coalesce((select jsonb_agg(jsonb_build_object('numero', v.numero, 'part', v.part, 'montant', v.montant, 'prestataire', v.prestataire,
                     'reference', v.reference, 'le', v.valide_le) order by v.valide_le) from versements_avenir v where v.dossier_id = p_id and v.valide_le is not null and v.annule_le is null), '[]'),
    'remboursements', coalesce((select jsonb_agg(jsonb_build_object('numero', r.numero_quittance, 'montant', r.montant, 'date', r.date_paiement, 'moyen', r.moyen)
                     order by r.date_paiement) from remboursements_avenir r where r.dossier_id = p_id), '[]'),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nature', x.nature, 'numero', x.numero, 'le', x.cree_le) order by x.cree_le)
                     from avenir_documents x where x.dossier_id = p_id and x.visible_beneficiaire), '[]'),
    'amenagements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nature', a.nature, 'mois', a.mois, 'statut', a.statut, 'motif', a.motif,
                     'reponse', a.reponse, 'demande_le', a.demande_le, 'decide_le', a.decide_le) order by a.demande_le) from avenir_amenagements a where a.dossier_id = p_id), '[]'),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nature', p.nature, 'libelle', p.libelle, 'nom_fichier', p.nom_fichier, 'chemin', p.chemin, 'le', p.ajoute_le)
                     order by p.ajoute_le) from avenir_pieces p where p.dossier_id = p_id and p.efface_le is null), '[]'),
    'prete', _prete_avenir(p_id), 'rendu', _rembourse_avenir(p_id), 'reste', _prete_avenir(p_id) - _rembourse_avenir(p_id),
    'jours_retard', _avenir_jours_retard(p_id), 'accompagnant', nom_affiche(d.accompagnant_id));
end $$;

-- Un document émis : le bénéficiaire (s'il lui est destiné) ou la commission
create or replace function public.avenir_document(p_doc uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare x avenir_documents; d dossiers_avenir;
begin
  select * into x from avenir_documents where id = p_doc;
  select * into d from dossiers_avenir where id = x.dossier_id;
  if x.id is null or not ((d.profil_id = auth.uid() and x.visible_beneficiaire) or _avenir_lecteur(d.id)) then raise exception 'Document introuvable.'; end if;
  return jsonb_build_object('id', x.id, 'nature', x.nature, 'numero', x.numero, 'donnees', x.donnees, 'empreinte', x.empreinte,
                            'version', x.version, 'cree_le', x.cree_le, 'cree_par', nom_affiche(x.cree_par));
end $$;

-- La déclaration de liens d'un membre, pour l'imprimer (la commission seulement)
create or replace function public.avenir_declaration_imprimable(p_id uuid, p_profil uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare x avenir_declarations; d dossiers_avenir;
begin
  if not _avenir_lecteur(p_id) then raise exception 'Réservé à la commission du fonds d’avenir (hors membres déportés).'; end if;
  select * into d from dossiers_avenir where id = p_id;
  select * into x from avenir_declarations where dossier_id = p_id and profil_id = coalesce(p_profil, auth.uid());
  if x.dossier_id is null then raise exception 'Déclaration introuvable.'; end if;
  return jsonb_build_object('dossier', d.numero, 'membre', nom_affiche(x.profil_id), 'texte', _avenir_texte_declaration(d.numero),
    'aucun_lien', x.aucun_lien, 'liens', to_jsonb(x.liens), 'precision', x.precision_lien, 'deport', x.deport, 'motif', x.motif_deport,
    'version', x.version, 'empreinte', x.empreinte, 'signe_le', x.signe_le, 'modele', _avenir_modele_mention());
end $$;

-- ---------------------------------------------------------------- 21. Écrans de la commission
create or replace function public.dossier_avenir_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (avenir_documents) un membre déporté ne voit que le numéro et l'étape ; l'accompagnant (avec l'accord du demandeur) voit le
-- dossier sans les votes ; la commission voit tout : déclarations, contrat, échéancier, documents, pièces
declare d dossiers_avenir; p profils; motif text; c avenir_contrats; decl avenir_declarations;
begin
  select * into d from dossiers_avenir where id = p_id;
  if d.id is null or d.statut = 'brouillon' then raise exception 'Dossier introuvable.'; end if;
  if not _est_commission() then
    if d.accompagnant_id = auth.uid() and d.accord_accompagnant and d.profil_id <> auth.uid() then
      return jsonb_build_object('id', d.id, 'numero', d.numero, 'statut', d.statut, 'titre', d.titre, 'type', d.type, 'description', d.description,
        'cout_total', d.cout_total, 'apport', d.apport, 'aides', d.aides, 'montant_demande', d.montant_demande, 'forme_souhaitee', d.forme_souhaitee,
        'prestataire', d.prestataire, 'message_commission', d.message_commission, 'audition_le', d.audition_le, 'audition_lieu', d.audition_lieu,
        'demandeur', nom_affiche(d.profil_id), 'vue', 'accompagnant');
    end if;
    raise exception 'Réservé à la commission du fonds d’avenir.';
  end if;
  motif := _avenir_motif_deport(p_id, auth.uid());
  if motif is not null then
    return jsonb_build_object('id', d.id, 'numero', d.numero, 'statut', d.statut, 'vue', 'deporte', 'motif_deport_moi', motif, 'lien_proche_moi', true,
      'demandeur', 'Dossier confidentiel', 'titre', 'Vous êtes déporté de ce dossier (' || motif || ')');
  end if;
  select * into p from profils where id = d.profil_id;
  select * into c from avenir_contrats where dossier_id = p_id and annule_le is null;
  select * into decl from avenir_declarations where dossier_id = p_id and profil_id = auth.uid();
  return to_jsonb(d) || jsonb_build_object('vue', 'commission',
    'demandeur', nom_affiche(p.id), 'numero_membre', p.numero_membre, 'telephone', p.telephone, 'ville', p.ville,
    'lien_proche_moi', false, 'motif_deport_moi', null, 'place', _avenir_signataire(d.id), 'pilote', _avenir_pilote(d.id),
    'ma_declaration', jsonb_build_object('signee', decl.signe_le is not null, 'signe_le', decl.signe_le, 'version', _avenir_version_declaration(),
                                         'texte', _avenir_texte_declaration(d.numero)),
    'declarations', coalesce((select jsonb_agg(jsonb_build_object('profil_id', x.profil_id, 'nom', nom_affiche(x.profil_id), 'deport', x.deport, 'motif', x.motif_deport,
                      'aucun_lien', x.aucun_lien, 'signe_le', x.signe_le) order by x.signe_le) from avenir_declarations x where x.dossier_id = d.id), '[]'),
    'accompagnant', nom_affiche(d.accompagnant_id),
    'demande_numero', (select q.numero from demandes q where q.id = d.demande_id),
    'deports_leves', coalesce((select jsonb_agg(jsonb_build_object('profil_id', l.profil_id, 'nom', nom_affiche(l.profil_id), 'motif', l.motif, 'le', l.leve_le,
                       'propose_par', nom_affiche(l.leve_par), 'contresigne_le', l.contresigne_le, 'contresigne_par', nom_affiche(l.contresigne_par))) from avenir_deports_leves l where l.dossier_id = d.id), '[]'),
    'peut_contresigner_levee', coalesce(_avenir_signataire(d.id) = 'tresorerie'
       or ((select fonction_bureau::text from profils where id = auth.uid()) = 'vice_president' and _place_argent(auth.uid()) is not null
           and not exists (select 1 from profils t where t.fonction_bureau = 'tresorier' and _place_argent(t.id) is not null and _avenir_motif_deport(d.id, t.id) is null)), false),
    'votes', coalesce((select jsonb_agg(jsonb_build_object('votant', nom_affiche(q.id), 'votant_id', v.votant, 'deport_auto', v.deport_auto, 'moi', v.votant = auth.uid(), 'deport', v.deport,
               'notes', v.notes, 'total', v.total, 'avis', v.avis, 'commentaire', v.commentaire, 'vote_le', v.vote_le,
               'compte', not v.deport and v.avis is not null and v.commission_au_vote) order by v.vote_le)
               from votes_avenir v join profils q on q.id = v.votant where v.dossier_id = d.id), '[]'),
    'versements', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'numero', v.numero, 'part', v.part, 'montant', v.montant, 'prestataire', v.prestataire,
               'annule_le', v.annule_le, 'annule_motif', v.annule_motif,
               'piece_id', v.piece_id, 'piece', (select pc.nature || ' · ' || coalesce(pc.nom_fichier, '') || coalesce(' · ' || _avenir_en_chiffres(pc.montant), '')
                                                          || ' · déjà justifié ' || _avenir_en_chiffres(_avenir_piece_justifie(pc.id)) from avenir_pieces pc where pc.id = v.piece_id),
               'validable', v.valide_le is null and v.annule_le is null and not _avenir_reference_douteuse(v.reference)
                            and exists (select 1 from avenir_contrats ct where ct.dossier_id = v.dossier_id and ct.annule_le is null and ct.contresigne_le is not null and ct.contresigne_le <= v.prepare_le),
               'reference', v.reference, 'prepare_par', nom_affiche(a.id), 'prepare_moi', v.prepare_par = auth.uid(), 'prepare_place', _place_argent(v.prepare_par),
               'valide_par', nom_affiche(b.id), 'valide_le', v.valide_le) order by v.prepare_le)
               from versements_avenir v join profils a on a.id = v.prepare_par left join profils b on b.id = v.valide_par where v.dossier_id = d.id), '[]'),
    'remboursements', coalesce((select jsonb_agg(jsonb_build_object('montant', r.montant, 'date', r.date_paiement, 'moyen', r.moyen, 'numero', r.numero_quittance) order by r.date_paiement)
               from remboursements_avenir r where r.dossier_id = d.id), '[]'),
    'contrat', case when c.id is null then null else jsonb_build_object('id', c.id, 'nature', c.nature, 'signe_le', c.signe_le, 'contresigne_le', c.contresigne_le,
               'signe_par', nom_affiche(c.signe_par), 'contresigne_par', nom_affiche(c.contresigne_par), 'empreinte', c.empreinte) end,
    'echeances', coalesce((select jsonb_agg(to_jsonb(e) order by e.rang) from _avenir_etat_echeances(p_id) e), '[]'),
    'amenagements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nature', a.nature, 'mois', a.mois, 'statut', a.statut, 'motif', a.motif,
               'reponse', a.reponse, 'demande_le', a.demande_le) order by a.demande_le) from avenir_amenagements a where a.dossier_id = d.id), '[]'),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nature', x.nature, 'numero', x.numero, 'le', x.cree_le) order by x.cree_le)
               from avenir_documents x where x.dossier_id = d.id), '[]'),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nature', x.nature, 'libelle', x.libelle, 'nom_fichier', x.nom_fichier, 'le', x.ajoute_le,
               'montant', x.montant, 'deja_justifie', _avenir_piece_justifie(x.id)) order by x.ajoute_le)
               from avenir_pieces x where x.dossier_id = d.id and x.efface_le is null), '[]'),
    'rembourse', _rembourse_avenir(d.id), 'prete', _prete_avenir(d.id), 'jours_retard', _avenir_jours_retard(d.id),
    'dirigeant', _avenir_est_dirigeant(d.profil_id), 'decide_par_nom', nom_affiche(d.decide_par),
    'decide_par_habilite', d.decide_par is null or coalesce((select fonction_bureau::text from profils where id = d.decide_par) in ('president','vice_president','tresorier','tresorier_adjoint'), false),
    -- 6e passage : pour confirmer une décision d'avant la mise à jour (quorum des votes valides, condition écrite en texte libre)
    'votes_valides', case when d.decision_a_confirmer then _avenir_votes_valides(d.id) end,
    'condition_dans_texte', d.decision_a_confirmer and d.conditions_suspensives is null and _avenir_condition_dans_texte(d.conditions),
    'decision_confirmee_par_nom', nom_affiche(d.decision_confirmee_par),
    -- 7e passage : condition suspensive à deux signatures
    'conditions_propose_par_nom', nom_affiche(d.conditions_propose_par), 'conditions_levees_par_nom', nom_affiche(d.conditions_levees_par),
    'conditions_contresigne_par_nom', nom_affiche(d.conditions_contresigne_par),
    'peut_contresigner_conditions', coalesce(d.conditions_proposition is not null and d.conditions_levees_le is null
       and _avenir_signataire(d.id) is not null and _avenir_signataire(d.id) <> d.conditions_propose_qualite and d.conditions_propose_par <> auth.uid(), false),
    'autres_dossiers', (select count(*) from dossiers_avenir x where x.profil_id = d.profil_id and x.id <> d.id and x.statut <> 'brouillon'),
    'tableau', avenir_tableau());
end $$;

create or replace function public.dossiers_avenir_commission() returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  -- (avenir_documents) un dossier où le membre est déporté n'affiche ni nom ni contenu
  select case when _avenir_motif_deport(d.id, auth.uid()) is not null
              then jsonb_build_object('id', d.id, 'numero', d.numero, 'statut', d.statut, 'type', d.type, 'demandeur', 'Dossier confidentiel',
                                      'titre', 'Vous êtes déporté', 'cout_total', null, 'votes', 0, 'deport_moi', true)
              else to_jsonb(d) - 'description' - 'aides' || jsonb_build_object('demandeur', nom_affiche(p.id), 'numero_membre', p.numero_membre,
                     'votes', (select count(*) from votes_avenir v where v.dossier_id = d.id and not v.deport),
                     'mon_vote', (select v.avis from votes_avenir v where v.dossier_id = d.id and v.votant = auth.uid()),
                     'rembourse', _rembourse_avenir(d.id), 'prete', _prete_avenir(d.id), 'jours_retard', _avenir_jours_retard(d.id),
                     'amenagement_attente', exists (select 1 from avenir_amenagements a where a.dossier_id = d.id and a.statut = 'demande'),
                     'deport_moi', false) end
    from dossiers_avenir d join profils p on p.id = d.profil_id
   where _est_commission() and d.statut <> 'brouillon'
   order by case when d.statut in ('depose','incomplet','instruction','audition','deliberation','contrat_a_signer','en_retard') then 0 else 1 end, d.depose_le desc nulls last;
$$;

create or replace function public.mes_dossiers_avenir() returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  -- (avenir_documents) + contrat, retard, accompagnant
  select to_jsonb(d) - 'decide_par' - 'accompagnant_id' - 'conditions_proposition' - 'conditions_propose_par' - 'conditions_propose_le'
           - 'conditions_propose_qualite' - 'conditions_propose_texte' || jsonb_build_object('rembourse', _rembourse_avenir(d.id), 'prete', _prete_avenir(d.id),
      'verse_le', (select min(valide_le) from versements_avenir v where v.dossier_id = d.id and v.valide_le is not null),
      'accompagnant', nom_affiche(d.accompagnant_id), 'jours_retard', _avenir_jours_retard(d.id),
      'contrat_signe', exists (select 1 from avenir_contrats c where c.dossier_id = d.id and c.annule_le is null and c.signe_le is not null),
      'contrat_complet', _avenir_contrat_complet(d.id),
      'pieces', (select count(*) from avenir_pieces x where x.dossier_id = d.id and x.efface_le is null))
    from dossiers_avenir d where d.profil_id = auth.uid() order by d.created_at desc;
$$;

-- Trésorerie du fonds : encours, rendu, taux, retards, écritures comptables proposées (à valider par l'expert-comptable)
create or replace function public.avenir_tresorerie() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c jsonb := _avenir_calcul(); echu numeric; rendu_echu numeric;
begin
  if _avenir_signataire(null) is null then raise exception 'Réservé au président et à la trésorière.'; end if;
  select coalesce(sum(e.montant), 0), coalesce(sum(e.paye), 0) into echu, rendu_echu
    from dossiers_avenir d cross join lateral _avenir_etat_echeances(d.id) e
   where d.statut not in ('abandonne') and e.date_echeance <= current_date;
  return c || jsonb_build_object(
    'echu', echu, 'rendu_sur_echu', rendu_echu, 'taux_remboursement', case when echu > 0 then round(100 * rendu_echu / echu) end,
    'en_retard', (select count(*) from dossiers_avenir where statut in ('en_retard','mediation')),
    'montant_en_retard', (select coalesce(sum(e.montant - e.paye), 0) from dossiers_avenir d cross join lateral _avenir_etat_echeances(d.id) e
                           where d.statut in ('en_remboursement','en_retard','mediation') and e.etat = 'en_retard'),
    'par_statut', coalesce((select jsonb_object_agg(statut, n) from (select statut, count(*) n from dossiers_avenir where statut <> 'brouillon' group by 1) t), '{}'),
    'ecritures', coalesce((select jsonb_agg(x order by x->>'date', x->>'piece') from (
        select jsonb_build_object('date', v.valide_le::date, 'piece', v.numero, 'libelle', 'Fonds d’avenir ' || d.numero || ' — part donnée — ' || v.prestataire,
               'debit', '6571 Aides financières aux membres', 'credit', '512 Banque', 'montant', v.montant) x
          from versements_avenir v join dossiers_avenir d on d.id = v.dossier_id where v.part = 'aide' and v.valide_le is not null and v.annule_le is null and _avenir_motif_deport(d.id, auth.uid()) is null
        union all
        select jsonb_build_object('date', v.valide_le::date, 'piece', v.numero, 'libelle', 'Fonds d’avenir ' || d.numero || ' — prêt à 0 % — ' || v.prestataire,
               'debit', '2748 Prêts aux membres (Fonds d’avenir)', 'credit', '512 Banque', 'montant', v.montant)
          from versements_avenir v join dossiers_avenir d on d.id = v.dossier_id where v.part = 'pret' and v.valide_le is not null and v.annule_le is null and _avenir_motif_deport(d.id, auth.uid()) is null
        union all
        select jsonb_build_object('date', r.date_paiement, 'piece', r.numero_quittance, 'libelle', 'Fonds d’avenir ' || d.numero || ' — remboursement',
               'debit', '512 Banque', 'credit', '2748 Prêts aux membres (Fonds d’avenir)', 'montant', r.montant)
          from remboursements_avenir r join dossiers_avenir d on d.id = r.dossier_id where _avenir_motif_deport(d.id, auth.uid()) is null
        union all
        select jsonb_build_object('date', d.clos_le::date, 'piece', (select x.numero from avenir_documents x where x.dossier_id = d.id and x.nature = 'attestation_fin' order by x.cree_le desc limit 1),
               'libelle', 'Fonds d’avenir ' || d.numero || ' — abandon de créance décidé par le bureau',
               'debit', '654 Pertes sur créances irrécouvrables', 'credit', '2748 Prêts aux membres (Fonds d’avenir)', 'montant', _prete_avenir(d.id) - _rembourse_avenir(d.id))
          from dossiers_avenir d where d.statut = 'abandonne' and _prete_avenir(d.id) > _rembourse_avenir(d.id) and _avenir_motif_deport(d.id, auth.uid()) is null) t), '[]'),
    'note', 'Écritures proposées, à valider par l’expert-comptable. Dons affectés au fonds : 512 / 754 Dons manuels ; non utilisés à la clôture : 689 / 19 Fonds dédiés.');
end $$;

-- ---------------------------------------------------------------- 22. Notifications des étapes, blocage de l'effacement
create or replace function public._notif_dossier_avenir() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (avenir_documents) étapes ajoutées : contrat à signer, versement partiel, suspension ; « en retard » ne notifie pas
-- (le rappel bienveillant le fait, une seule fois) ; le texte de la commission reste dans l'espace
declare lib text; audition text; h text := to_char(now(), 'YYYYMMDDHH24MI'); forme text; texte text;
begin
  begin
    -- 6e passage : « prêt accordé », « aide et prêt accordés » ou « aide accordée » selon la forme ; le texte dit quoi faire
    forme := case when coalesce(new.montant_pret, 0) > 0 and coalesce(new.montant_aide, 0) > 0 then 'aide et prêt accordés'
                  when coalesce(new.montant_pret, 0) > 0 then 'prêt accordé' else 'aide accordée' end;
    audition := case when new.audition_le is not null
                     then 'Audition le ' || to_char(new.audition_le at time zone 'Europe/Paris', 'DD/MM/YYYY à HH24"h"MI')
                          || coalesce(', ' || nullif(btrim(new.audition_lieu), ''), '') end;
    if new.statut = 'depose' and old.statut is distinct from 'depose' then
      perform notifier(array(select x from unnest(_commission_avenir()) x where x is distinct from new.profil_id and _avenir_motif_auto(new.id, x) is null),
        'avenir.depose', 'Nouveau dossier du Fonds d’avenir', 'Dossier ' || coalesce(new.numero, '') || ' à instruire.',
        '/admin#avenir', 'avenir:' || new.id || ':depose:' || h, 1::smallint);
      if new.accompagnant_id is not null and new.accord_accompagnant then
        perform notifier(array[new.accompagnant_id], 'avenir.accompagne', 'Fonds d’avenir : dossier déposé',
          'Le dossier que vous accompagnez est chez la commission.', '/espace#projet', 'avenir:' || new.id || ':accompagne:' || h, 0::smallint);
      end if;
    elsif new.decide_le is distinct from old.decide_le or new.decision_confirmee_le is distinct from old.decision_confirmee_le then
      null;   -- la décision (prise ou confirmée) a sa propre notification (decider_avenir, confirmer_decision_avenir), jamais regroupée
    elsif new.statut is distinct from old.statut and new.statut not in ('brouillon','depose','en_retard') then
      lib := case new.statut when 'incomplet' then 'dossier à compléter' when 'instruction' then 'en cours d’étude'
        when 'audition' then 'audition prévue' when 'deliberation' then 'au vote de la commission'
        when 'contrat_a_signer' then forme || ' : votre contrat est prêt à signer'
        when 'accorde' then case when old.statut = 'contrat_a_signer' then 'contrat signé, versement en préparation' else forme end
        when 'accorde_partiel' then case when old.statut = 'contrat_a_signer' then 'contrat signé, versement en préparation' else forme || ' en partie' end
        when 'reporte' then 'décision reportée' when 'refuse' then 'aide non accordée' when 'verse_partiel' then 'premier versement fait'
        when 'verse' then case when coalesce(new.montant_pret, 0) > 0 and coalesce(new.montant_aide, 0) = 0 then 'prêt versé' else 'aide versée' end when 'en_remboursement' then case when old.statut in ('en_retard','suspendu','mediation') then 'remboursement à jour' else 'remboursement en cours' end
        when 'suspendu' then 'mensualités suspendues' when 'mediation' then 'médiation familiale proposée'
        when 'solde' then 'prêt soldé, merci' when 'abandonne' then 'dossier clos' else 'dossier clos' end;
      -- le texte de l'audition n'est repris qu'à l'étape « audition » (jamais une audition passée à chaque changement)
      texte := case when new.statut = 'audition' then audition
                    when new.statut = 'contrat_a_signer' then 'Lisez la décision, puis signez votre contrat dans votre espace (rubrique « Fonds d’avenir »).'
                    when new.message_commission is distinct from old.message_commission then left(new.message_commission, 140) end;
      perform notifier(array[new.profil_id], case when new.statut = 'contrat_a_signer' then 'avenir.contrat' else 'avenir.statut' end, 'Fonds d’avenir : ' || lib,
        texte,
        '/espace#projet', 'avenir:' || new.id || ':' || new.statut || ':' || h, 1::smallint, new.statut in ('mediation','suspendu','abandonne'));
    elsif new.audition_le is distinct from old.audition_le and new.audition_le is not null then
      perform notifier(array[new.profil_id], 'avenir.audition', 'Fonds d’avenir : audition fixée', audition,
        '/espace#projet', 'avenir:' || new.id || ':audition:' || to_char(new.audition_le, 'YYYYMMDDHH24MI'), 1::smallint);
    end if;
  exception when others then raise log '_notif_dossier_avenir : %', sqlerrm;
  end;
  return null;
end $$;

create or replace function public._blocage_inactif(p uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  -- (avenir_documents) toutes les étapes d'un prêt en cours
  select case when exists (select 1 from dossiers_avenir a where a.profil_id = p and a.statut in ('contrat_a_signer','accorde','accorde_partiel','verse_partiel','verse',
                                                                                                    'en_remboursement','en_retard','suspendu','mediation')) then 'prêt en cours'
              when exists (select 1 from demandes d where d.auteur_id = p and d.statut not in ('resolue','close')) then 'demande ouverte'
              when exists (select 1 from profils x where x.id = p and x.carte_valide_jusquau >= current_date) then 'carte encore valable'
              when exists (select 1 from profils x where x.id = p and (x.role <> 'membre' or x.fonction_bureau is not null))
                or exists (select 1 from pole_membres m where m.profil_id = p) then 'membre de l’équipe' end;
$$;

-- Les demandes du membre, pour relier son dossier à la demande d'origine
create or replace function public.avenir_mes_demandes() returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', q.id, 'numero', q.numero, 'objet', q.objet, 'statut', q.statut, 'referent', nom_affiche(q.referent_id))
    from demandes q where q.auteur_id = auth.uid() and q.created_at > now() - interval '1 year' order by q.created_at desc limit 20;
$$;

-- ---------------------------------------------------------------- 22 bis. Greffes sur trois fonctions communes (texte vérifié)
do $$
declare def text; nouv text;
begin
  -- mes_a_traiter : un membre déporté n'a ni « à instruire » ni « vote attendu » pour ce dossier
  def := pg_get_functiondef('public.mes_a_traiter()'::regprocedure);
  if position('(avenir_documents)' in def) = 0 then
    nouv := replace(def, 'where moi.comm and a.statut = ''depose'' and a.profil_id <> moi.id',
                         'where moi.comm and a.statut = ''depose'' and a.profil_id <> moi.id and _avenir_motif_deport(a.id, moi.id) is null /* (avenir_documents) */');
    nouv := replace(nouv, 'where moi.comm and a.statut in (''instruction'',''audition'',''deliberation'',''reporte'') and a.profil_id <> moi.id',
                          'where moi.comm and a.statut in (''instruction'',''audition'',''deliberation'',''reporte'') and a.profil_id <> moi.id and _avenir_motif_deport(a.id, moi.id) is null /* (avenir_documents) */');
    if (length(nouv) - length(def)) <> 2 * length(' and _avenir_motif_deport(a.id, moi.id) is null /* (avenir_documents) */') then
      raise exception 'avenir_documents : greffe de mes_a_traiter impossible (texte inattendu).'; end if;
    execute nouv;
  end if;
  -- _journal_ligne_visible : les lignes du fonds ne se lisent que par la commission non déportée pour ce dossier
  def := pg_get_functiondef('public._journal_ligne_visible(text,text)'::regprocedure);
  if position('(avenir_documents)' in def) = 0 then
    nouv := regexp_replace(def, ';\s*\$function\$\s*$',
      E'\n     and not (p_objet in (''dossiers_avenir'',''dossier_avenir'') and not _avenir_journal_visible(p_objet_id)) /* (avenir_documents) */;\n$function$\n');
    if nouv = def then raise exception 'avenir_documents : greffe de _journal_ligne_visible impossible.'; end if;
    execute nouv;
  end if;
  -- _notif_hors_plafond : la décision du fonds sonne même au-delà du plafond quotidien (heures calmes respectées)
  def := pg_get_functiondef('public._notif_hors_plafond(text,text)'::regprocedure);
  if position('(avenir_documents)' in def) = 0 then
    nouv := regexp_replace(def, 'select coalesce\(', 'select coalesce(p_type = ''avenir.decision'' /* (avenir_documents) */ or ');
    if nouv = def then raise exception 'avenir_documents : greffe de _notif_hors_plafond impossible.'; end if;
    execute nouv;
  end if;
end $$;

-- ---------------------------------------------------------------- 22 ter. Reprise des dossiers d'avant ce lot
do $$
declare r record; n_conf int := 0; n_ech int := 0;
begin
  perform set_config('dk.systeme', '1', true);
  -- accordés sans contrat (décision d'avant le lot, parfois signée par une personne qui n'est plus habilitée) : « à confirmer »
  update dossiers_avenir d set decision_a_confirmer = true, decision = coalesce(d.decision, d.statut),
         message_commission = coalesce(d.message_commission, 'La commission confirme sa décision : votre contrat à signer arrive dans votre espace.')
   where d.statut in ('accorde','accorde_partiel') and not d.decision_a_confirmer
     and not exists (select 1 from avenir_contrats c where c.dossier_id = d.id and c.annule_le is null)
     and not exists (select 1 from versements_avenir v where v.dossier_id = d.id and v.valide_le is not null);
  get diagnostics n_conf = row_count;
  -- prêts déjà versés avant le lot : échéancier daté à partir du dernier versement du prêt
  for r in select d.id, (select max(v.valide_le)::date from versements_avenir v where v.dossier_id = d.id and v.part = 'pret' and v.valide_le is not null) as le
             from dossiers_avenir d
            where d.montant_pret > 0 and d.duree_mois > 0 and d.statut in ('verse','en_remboursement','mediation')
              and _prete_avenir(d.id) >= d.montant_pret and not exists (select 1 from avenir_echeances e where e.dossier_id = d.id) loop
    perform _avenir_generer_echeancier(r.id, r.le);
    n_ech := n_ech + 1;
  end loop;
  perform set_config('dk.systeme', '', true);
  raise notice 'avenir_documents : % décision(s) d''avant le lot à confirmer, % échéancier(s) repris', n_conf, n_ech;
end $$;

-- ---------------------------------------------------------------- 23. Droits sur les fonctions
do $$
declare f text;
begin
  -- internes : personne par l'API
  foreach f in array array[
    'public._avenir_sha256(text)','public._avenir_numero(text)','public._avenir_lettres_entier(bigint)','public._avenir_en_lettres(numeric)',
    'public._avenir_en_chiffres(numeric)','public._avenir_suites_nombres(text)','public._avenir_mention_ok(text,numeric)','public._avenir_mensualite(numeric,integer)',
    'public._avenir_lien(uuid,uuid)','public._avenir_motif_auto(uuid,uuid)','public._avenir_motif_deport(uuid,uuid)','public._avenir_est_dirigeant(uuid)',
    'public._avenir_tresorerie()','public._avenir_rafraichir_deports(uuid)','public._avenir_reference_douteuse(text)','public._avenir_piece_justifie(uuid)','public._avenir_pilote(uuid)','public._avenir_signataire(uuid)','public._avenir_lecteur(uuid)','public._avenir_journal_visible(text)','public._avenir_journal(uuid,text,jsonb)','public._avenir_modele_mention()','public._avenir_version_declaration()','public._avenir_texte_declaration(text)',
    'public._avenir_emettre(uuid,text,uuid,jsonb,boolean,text)','public._avenir_seance(uuid)','public._avenir_version_contrat()',
    'public._avenir_texte_contrat(uuid)','public._avenir_preparer_contrat(uuid)','public._avenir_contexte()','public._avenir_contrat_complet(uuid)','public._avenir_votes_valides(uuid)','public._avenir_condition_dans_texte(text)',
    'public._avenir_quorum()','public._avenir_trg_quorum_garde()','public._avenir_trg_vote_commission()','public._avenir_proposer_conditions(uuid,text,text)',
    'public._avenir_trg_versement()','public._avenir_generer_echeancier(uuid,date)','public._avenir_etat_echeances(uuid,date)',
    'public._avenir_jours_retard(uuid,date)','public._avenir_dons_total()','public._avenir_calcul()','public._avenir_dossier_du_chemin(text)',
    'public._est_commission()','public._commission_avenir()','public._notif_dossier_avenir()','public._blocage_inactif(uuid)',
    'public.avenir_pieces_a_effacer()','public.avenir_pieces_effacees(text[])'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  -- appelées par l'application (chacune vérifie qui appelle)
  foreach f in array array[
    'public.avenir_commission_liste()','public.designer_membre_commission_avenir(uuid,text,boolean)','public.avenir_ma_declaration(uuid)',
    'public.declarer_liens_avenir(uuid,text[],text,boolean,text)','public.noter_audition_avenir(uuid,text,text)','public.annuler_versement_avenir(uuid,text)',
    'public.confirmer_decision_avenir(uuid,text,date,boolean)','public.refaire_decision_avenir(uuid,text)','public.lever_deport_avenir(uuid,uuid,text)','public.lever_conditions_avenir(uuid,text)',
    'public.ecarter_conditions_avenir(uuid,text)','public.contresigner_conditions_avenir(uuid,boolean)',
    'public.relier_demande_avenir(uuid,uuid)','public.fixer_audition_avenir(uuid,timestamp with time zone,text,text)','public.noter_accompagnant_avenir(uuid,uuid)','public.voter_avenir(uuid,boolean,jsonb,text,text)',
    'public.decider_avenir(uuid,text,numeric,numeric,text,text,integer,integer,text,text,date)','public.avenir_contrat(uuid)',
    'public.signer_contrat_avenir(uuid,text,text,text,boolean)','public.contresigner_contrat_avenir(uuid,text,text)','public.renoncer_aide_avenir(uuid)',
    'public.preparer_versement_avenir(uuid,text,numeric,text,text)','public.valider_versement_avenir(uuid,boolean)','public.rattacher_piece_versement_avenir(uuid,uuid)',
    'public.contresigner_levee_deport_avenir(uuid,uuid)','public.rembourser_avenir(uuid,numeric,date,text)',
    'public.demander_amenagement_avenir(uuid,text,integer,text)','public.repondre_amenagement_avenir(uuid,boolean,text)',
    'public.ouvrir_mediation_avenir(uuid,text,date,text)','public.clore_mediation_avenir(uuid,text,boolean)',
    'public.changer_statut_avenir(uuid,text,text,timestamp with time zone,text)',
    'public.etablir_pv_avenir(uuid,uuid,text,text)','public.etablir_mise_en_demeure_avenir(uuid,date,integer)','public.avenir_rapport_ag(date,date)',
    'public.affecter_don_avenir(uuid,boolean)','public.avenir_tableau()','public.avenir_regles()',
    'public.ajouter_piece_avenir(uuid,text,text,text,text,integer,numeric)','public.retirer_piece_avenir(uuid)','public.avenir_piece_ouvrir(uuid)',
    'public.enregistrer_dossier_avenir(jsonb)','public.deposer_dossier_avenir(uuid,boolean)','public.accord_accompagnant_avenir(uuid,boolean)',
    'public.dossiers_avenir_accompagnes()','public.mon_suivi_avenir(uuid)','public.avenir_document(uuid)','public.avenir_declaration_imprimable(uuid,uuid)',
    'public.dossier_avenir_detail(uuid)','public.dossiers_avenir_commission()','public.mes_dossiers_avenir()','public.avenir_tresorerie()',
    'public.avenir_mes_demandes()','public.retirer_dossier_avenir(uuid)',
    -- utilisées par les règles du rangement « avenir »
    'public._avenir_depot_permis(text)','public._avenir_piece_lisible(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke all on function public.avenir_rappels(date) from public, anon, authenticated';
  execute 'grant execute on function public.avenir_rappels(date) to service_role';
  execute 'grant execute on function public.avenir_pieces_a_effacer() to service_role';
  execute 'grant execute on function public.avenir_pieces_effacees(text[]) to service_role';
end $$;

-- ---------------------------------------------------------------- 24. Tâche de nuit (pg_cron, seulement s'il existe)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dk-avenir-rappels';
    perform cron.schedule('dk-avenir-rappels', '17 7 * * *', $c$select public.avenir_rappels(current_date)$c$);
  else
    raise notice 'avenir_documents : pg_cron absent, avenir_rappels() à lancer chaque jour à la main (select public.avenir_rappels()).';
  end if;
end $$;

-- ---------------------------------------------------------------- 25. Contrôle final
do $$
begin
  if _avenir_en_lettres(1200) <> 'mille deux cents euros' or _avenir_en_lettres(81) <> 'quatre-vingt-un euros'
     or _avenir_en_lettres(71) <> 'soixante et onze euros' or _avenir_en_lettres(280000) <> 'deux cent quatre-vingt mille euros'
     or _avenir_en_lettres(1) <> 'un euro' or _avenir_en_lettres(440.5) <> 'quatre cent quarante euros et cinquante centimes'
     or _avenir_en_lettres(2021) <> 'deux mille vingt et un euros' or _avenir_en_lettres(80) <> 'quatre-vingts euros' then
    raise exception 'avenir_documents : montants en lettres incorrects (%).', _avenir_en_lettres(1200);
  end if;
  if not _avenir_mention_ok('Bon pour reconnaissance de dette de la somme de mille deux cents euros (1 200 €).', 1200)
     or not _avenir_mention_ok('bon pour mille deux cent euros 1200€', 1200)
     or not _avenir_mention_ok('Bon pour mille deux cents euros (' || _avenir_en_chiffres(1200) || ').', 1200)
     or _avenir_mention_ok('Bon pour deux mille deux cents euros (1 200 €)', 1200)
     or _avenir_mention_ok('Bon pour mille deux cents euros', 1200)
     or _avenir_mention_ok('Bon pour 1 200 €', 1200)
     or not _avenir_reference_douteuse('Facture supp0sée') or not _avenir_reference_douteuse('Facture s u p p o s é e')
     or not _avenir_reference_douteuse('Facture suppo-sée') or not _avenir_reference_douteuse('Facture à recevoir')
     or not _avenir_reference_douteuse('Devis en attente') or not _avenir_reference_douteuse('pas encore de facture')
     or not _avenir_reference_douteuse('facture a venir') or _avenir_reference_douteuse('Facture F-2027-001')
     or _avenir_reference_douteuse('Devis n° 118 du 12/12, auto-école des Tilleuls')
     or not _avenir_mention_ok('Bon pour vingt-et-un euros (21 €)', 21)
     or not _avenir_mention_ok('quatre cent quarante euros et cinquante centimes (440,50 €)', 440.5) then
    raise exception 'avenir_documents : vérification de la mention manuscrite incorrecte.';
  end if;
  if _avenir_mensualite(1000, 12) <> 84 or _avenir_mensualite(440, 10) <> 44 then raise exception 'avenir_documents : mensualité incorrecte.'; end if;
end $$;

commit;
