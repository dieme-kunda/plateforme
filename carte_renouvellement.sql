-- =====================================================================================================================
--  DIÉMÉ KUNDA : carte_renouvellement.sql — carte expirée, renouvellement, rappels, reçus (constats P59, P57, P46, P55, vague 8)
--  NON APPLIQUÉ EN PRODUCTION. ORDRE STRICT : release (coffre_pieces, adresse_postale, referentiels) → fix_trouver_proche →
--  fix_proche_2 → fix_proche_3 → fix_proche_4 → CE LOT (puis avenir_documents, tresorerie). Ce lot remplace ouvrir_paiement_pour :
--  les correctifs « proche » ne sont plus rejouables après lui. Pour rejouer un correctif proche, passer D'ABORD le retour arrière de
--  ce lot (carte_renouvellement.retour_arriere.sql, lui-même après le retour de tresorerie s'il est passé), puis le correctif, puis ce lot. Remplace ouvrir_paiement_pour (version de fix_proche_2, que
--  fix_proche_3 ne touche pas) en gardant sa logique de lien, de limite d'essais et de message unique. Aucune autre fonction commune.
--  2e version (contre-vérification VERIF-CARTE.md) : I1/I2 un seul échéancier par personne (verrou + garde « en vérification »
--  sur toute ligne de moins de 15 min, par les deux chemins) ; T1 rien d'argent par e-mail (cloche et push seulement), pas de
--  montant ni de nom complet dans les notifications ; M1 le payeur retrouve ses reçus (mes_reglements_proches, sans lecture
--  directe de la ligne) ; M3 date de naissance figée une fois la fiche complète (secrétariat, trésorerie) ; un seul calcul de
--  « à jour jusqu'au » (_cotisation_suivante) ; payeur sorti refusé, « payé par » réservé à la carte et à la cotisation ;
--  rappel regroupé en fil quand même tracé.
--  3e version : date de naissance figée dès qu'elle est renseignée (fiche complète ou non) ; le membre ne remet plus « fiche
--  complète » à faux ; « senior » relu contre l'âge réel partout (fiche, payer pour un proche) ; correction par
--  corriger_date_naissance (secrétariat, trésorerie, présidence ; journalisée, membre prévenu sans la date) ; rien d'argent par
--  e-mail, élargi au Fonds d'avenir (avenir.*), aux cagnottes et aux finances ; reçu remboursé signalé au payeur.
--  Idempotent (rejouable), begin/commit, gardes md5 sur chaque fonction remplacée (version du 29/12 OU version de ce lot).
--  Retour arrière : carte_renouvellement.retour_arriere.sql. Tests : carte_renouvellement_tests.sql.
--
--  ORDRE DE MISE EN PRODUCTION : le front (branche carte-renouvellement) lit les deux états de la base (avec ou sans ce lot).
--  Déployer le front, puis ce SQL.
--
--  1. Reçus : paiements.periode_du / periode_au (période couverte, remplie à l'écriture par un déclencheur, et rattrapée pour
--     l'historique quand elle se recalcule sans doute), paiements.payeur_id (« réglé par » un autre membre) ; le payeur lit les
--     reçus qu'il a réglés (règle de lecture en plus) ; mon_recu(numero) pour le reçu PDF (le membre, le payeur, la trésorerie).
--  2. Demandes : le service « Adhésion & carte » reste ouvert sans carte valable (services.ouvert_sans_carte) ; message de refus
--     qui nomme la vraie raison ; etre_rappele_carte() : demande « Être rappelé pour ma carte » + tâche pour la trésorerie.
--  3. Cotisation par carte en décembre : l'échéancier de l'année suivante (12 mois) au lieu d'un paiement isolé ; pas de second
--     échéancier pendant qu'un premier est en vérification ; fin d'échéancier juste (plus de plafond au 31/12 de l'année en cours).
--  4. encaisser : même contrôle d'âge que l'inscription et le paiement en ligne pour le tarif senior ; « payé par » un autre
--     membre (p_paye_par) ; dates au jour de Paris.
--  5. Payé par un proche : le bénéficiaire et le payeur sont prévenus quand la carte (ou la cotisation) est réglée.
--  6. Au 1er janvier : cartes_quotidien() passe les cartes échues à « expirée » et envoie les rappels doux (cloche, et push si la
--     personne l'a activé) : à partir du 1er décembre, 7 jours avant, le lendemain de l'expiration. Une seule fois chacun.
--     Tâche pg_cron « dk-cartes » à 9 h 05 UTC (10 h 05 l'hiver, 11 h 05 l'été à Paris : jamais la nuit), si pg_cron existe.
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- 0. Gardes
do $$
declare r record; h text;
begin
  for r in select * from (values
      ('public.encaisser(uuid,objet_paiement,numeric,moyen_paiement,text,text,boolean)', 'b4b86766982ccf7a2079ae98c0201284', null),
      ('public.confirmer_paiement_en_ligne(bigint,bigint,integer,uuid,text)', 'e562174249aa59996ec81d0725852c47', '3f7f3db022bde2bff6add28850cffff6'),
      ('public.confirmer_echeance(bigint,bigint,integer,text)', '7993eb443f3a553290935196247d57f4', '3655ada80578cdcfce663fcd7784a0ac'),
      ('public.ouvrir_cotisation_mensuelle()', 'b4ecb58ee8164f4fe041eb5670493247', 'a03cc04e65f33b622388317008676269'),
      ('public.mois_jusqu_a_decembre(date)', '1d1f5b2ac57fef7c3debb69f0f88fc69', '9ea1bb87dad848d6f32f3b6c309b2e05'),
      ('public._demandes_controle()', 'd74e6fa1529c42433e13b9e5cdf8698a', 'cd3d8bbefd486c430d179c49183ad058'),
      ('public.ouvrir_paiement_pour(text,text,objet_paiement,integer)', 'f3381e93b2253e698d0c56cb929a45df', 'dcac2acdc5da878691015c23e43658e3')
    ) v(sig, avant, apres) loop
    if to_regprocedure(r.sig) is null then
      -- encaisser à 7 arguments disparaît avec ce lot (remplacé par la version à 8) : seul cas où l'absence est normale
      if r.sig like 'public.encaisser(%' and to_regprocedure('public.encaisser(uuid,objet_paiement,numeric,moyen_paiement,text,text,boolean,uuid)') is not null then continue; end if;
      raise exception 'carte_renouvellement : % introuvable. Relire avant d''appliquer.', r.sig;
    end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    -- « après » : version de ce lot (la seconde passe est sans effet)
    -- versions précédentes de ce lot (762ac84, d2a3bdb ; jamais en production) : acceptées aussi, pour mettre à jour une copie
    if h <> r.avant and h is distinct from r.apres
       and h <> all (array['bc5183c1c4f67a86b442bd9bbffa0385','5406f985954284bd036a3674906760a8','b9c40ed9ff891545f1e365b3e3085f7e','76fb8e6542fcb2579ad9295354024556']) then
      raise exception 'carte_renouvellement : % n''est pas la version attendue (md5 %). Relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
  if to_regprocedure('public.encaisser(uuid,objet_paiement,numeric,moyen_paiement,text,text,boolean,uuid)') is not null
     and md5(pg_get_functiondef(to_regprocedure('public.encaisser(uuid,objet_paiement,numeric,moyen_paiement,text,text,boolean,uuid)'))) not in ('f07e15702bd207918add3063e31c1915', '6da5d796bc8f381a2394389cab692fe3') then
    raise exception 'carte_renouvellement : encaisser à 8 arguments existe déjà, ni de ce lot ni de sa 1re version. Relire avant d''appliquer.';
  end if;
  if to_regprocedure('public._nouveau_paiement(uuid,text,objet_paiement,numeric,moyen_paiement,text,text,uuid,uuid,text,text,uuid)') is null
     or to_regprocedure('public.fin_carte(date)') is null or to_regprocedure('public.carte_valide(uuid)') is null
     or to_regprocedure('public.notifier(uuid[],text,text,text,text,text,smallint,boolean)') is null
     or to_regprocedure('public._montant_reglage(text)') is null or to_regprocedure('public._tarif_eur(objet_paiement)') is null
     or to_regprocedure('public.nom_affiche(uuid)') is null or to_regprocedure('public._profil_actif(uuid)') is null
     or to_regprocedure('public.est_mineur(uuid)') is null or to_regprocedure('public.voit_finances()') is null
     or to_regprocedure('public.porte_la_carte()') is null or to_regprocedure('public.a_signe_charte()') is null
     or to_regclass('public.rappels_carte') is null or to_regclass('public.taches_internes') is null
     or to_regprocedure('public._essai_proche()') is null or to_regprocedure('public._proche(text,text)') is null
     or to_regprocedure('public._lien_famille_paiement(uuid,uuid)') is null or to_regprocedure('public._dk_maintenant()') is null
     or to_regprocedure('public.est_secretariat()') is null or to_regprocedure('public.est_tresorerie()') is null
     or not exists (select 1 from public.services where id = 'adhesion') then
    raise exception 'carte_renouvellement : fonctions, tables ou service « adhesion » attendus absents. Relire.';
  end if;
  if to_regclass('public.consentements_fiches') is null or to_regprocedure('public._rattraper_consentements()') is null then
    raise exception 'carte_renouvellement : passer d''abord fix_trouver_proche, fix_proche_2, fix_proche_3 puis fix_proche_4 (ordre strict).';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. Reçus : période couverte, payé par
alter table public.paiements add column if not exists periode_du date;
alter table public.paiements add column if not exists periode_au date;
alter table public.paiements add column if not exists payeur_id uuid references public.profils(id) on delete set null;
create index if not exists paiements_payeur_id_idx on public.paiements (payeur_id) where payeur_id is not null;
comment on column public.paiements.periode_du is 'carte_renouvellement : début de la période couverte (carte, cotisation), au jour de Paris.';
comment on column public.paiements.periode_au is 'carte_renouvellement : fin de la période couverte : fin de validité de la carte, ou « cotisation réglée jusqu''au ».';
comment on column public.paiements.payeur_id is 'carte_renouvellement : membre qui a réglé pour un autre (payer pour un proche, en ligne ou à la trésorerie).';

-- Le payeur ne lit plus la ligne de paiement du proche (note, encaisse_par, ancienne date de carte) : il passe par
-- mes_reglements_proches() et mon_recu() qui ne donnent que ce qu'il a réglé (2e version, M1).
drop policy if exists r_paiements_payeur on public.paiements;

-- Un seul calcul de « cotisation à jour jusqu'au » (base, déclencheur des reçus, aperçu de l'encaissement) : un mois de plus à
-- partir de l'échéance si elle n'est pas passée, sinon à partir du jour (les mois manqués ne sont pas dus).
create or replace function public._cotisation_suivante(p_jusquau date, p_jour date)
returns date language sql immutable set search_path = public, pg_temp as $$
  select (greatest(coalesce(p_jusquau, p_jour), p_jour) + interval '1 month')::date;
$$;
comment on function public._cotisation_suivante(date, date) is 'carte_renouvellement : « cotisation à jour jusqu''au » après un mois réglé.';
revoke all on function public._cotisation_suivante(date, date) from public, anon, authenticated;
-- Aperçu pour l'écran d'encaissement : après p_mois mois réglés aujourd'hui (jour de Paris). Calcul pur, aucune donnée lue.
create or replace function public.cotisation_apres(p_jusquau date, p_mois integer)
returns date language plpgsql stable set search_path = public, pg_temp as $$
declare j date := (_dk_maintenant() at time zone 'Europe/Paris')::date; d date := p_jusquau; i int;
begin
  if p_mois is null or p_mois < 1 or p_mois > 24 then return null; end if;
  for i in 1 .. p_mois loop d := _cotisation_suivante(d, j); end loop;
  return d;
end $$;
comment on function public.cotisation_apres(date, integer) is 'carte_renouvellement : aperçu « à jour jusqu''au » après N mois (même calcul que la base).';
revoke all on function public.cotisation_apres(date, integer) from public, anon;
grant execute on function public.cotisation_apres(date, integer) to authenticated;

-- Période couverte, calculée AVANT la mise à jour du profil (toutes les écritures : encaisser, paiement en ligne, mensualité)
create or replace function public._paiement_periode()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare f date; c date; j date;
begin
  if new.sens is distinct from 'encaissement' or new.profil_id is null or new.periode_au is not null
     or new.objet not in ('carte','cotisation_mensuelle','cotisation_senior') then return new; end if;
  select carte_valide_jusquau, cotisation_a_jour_jusquau into f, c from profils where id = new.profil_id;
  j := (coalesce(new.created_at, now()) at time zone 'Europe/Paris')::date;
  if new.objet = 'carte' then
    new.periode_au := greatest(coalesce(f, date '1900-01-01'), fin_carte(j));
    new.periode_du := case when f is not null and f >= j and f < new.periode_au then f + 1 else j end;
  else
    new.periode_du := greatest(coalesce(c, j), j);
    new.periode_au := _cotisation_suivante(c, j);
  end if;
  return new;
end $$;
comment on function public._paiement_periode() is 'carte_renouvellement : période couverte d''un reçu de carte ou de cotisation.';
revoke all on function public._paiement_periode() from public, anon, authenticated;
drop trigger if exists paiements_periode on public.paiements;
create trigger paiements_periode before insert on public.paiements for each row execute function public._paiement_periode();

-- Rattrapage de l'historique, sans écriture au journal (calcul pur) et jamais sur un exercice clos.
-- Carte : déterministe. Cotisation : on rejoue la chaîne des reçus de la personne ; on n'écrit que si le résultat retombe
-- exactement sur son « réglée jusqu'au » actuel (sinon l'écran garde la note du reçu, rien n'est inventé).
alter table public.paiements disable trigger journal_paiements;
update public.paiements x
   set periode_au = greatest(coalesce(x.carte_valide_avant, date '1900-01-01'), fin_carte((x.created_at at time zone 'Europe/Paris')::date)),
       periode_du = (x.created_at at time zone 'Europe/Paris')::date
 where x.objet = 'carte' and x.sens = 'encaissement' and x.profil_id is not null and x.periode_au is null
   and not exists (select 1 from exercices e where e.id = x.exercice_id and e.clos_le is not null);
do $$
declare pr record; r record; cur date; d date; ids uuid[]; dus date[]; aus date[]; i int;
begin
  for pr in select distinct p.id, p.cotisation_a_jour_jusquau
              from paiements x join profils p on p.id = x.profil_id
             where x.objet in ('cotisation_mensuelle','cotisation_senior') and x.sens = 'encaissement' and x.periode_au is null loop
    cur := null; ids := '{}'; dus := '{}'; aus := '{}';
    for r in select x.id, (x.created_at at time zone 'Europe/Paris')::date j, x.periode_du, x.periode_au,
                    exists (select 1 from paiements y where y.origine_id = x.id and y.sens = 'remboursement') rembourse
               from paiements x
              where x.profil_id = pr.id and x.objet in ('cotisation_mensuelle','cotisation_senior') and x.sens = 'encaissement'
              order by x.created_at, x.numero_recu loop
      if r.rembourse then continue; end if;
      if r.periode_au is not null then cur := r.periode_au; continue; end if;
      d := greatest(coalesce(cur, r.j), r.j);
      cur := (d + interval '1 month')::date;
      ids := ids || r.id; dus := dus || d; aus := aus || cur;
    end loop;
    if cur is not null and cur = pr.cotisation_a_jour_jusquau and cardinality(ids) > 0 then
      for i in 1 .. cardinality(ids) loop
        update paiements set periode_du = dus[i], periode_au = aus[i]
         where id = ids[i] and not exists (select 1 from exercices e where e.id = paiements.exercice_id and e.clos_le is not null);
      end loop;
    end if;
  end loop;
end $$;
alter table public.paiements enable trigger journal_paiements;

-- Reçu à télécharger (PDF) : la personne, le membre qui a réglé pour elle, la trésorerie et la présidence. Rien pour anon.
create or replace function public.mon_recu(p_numero text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare x paiements; b profils; moi uuid := auth.uid(); proche boolean; tarif numeric;
begin
  if moi is null then raise exception 'Connectez-vous pour voir ce reçu.'; end if;
  select * into x from paiements where numero_recu = btrim(coalesce(p_numero, ''));
  if x.id is null or not coalesce(x.profil_id = moi or x.payeur_id = moi or voit_finances(), false) then
    raise exception 'Reçu introuvable.' using hint = 'dk_recu_introuvable';
  end if;
  select * into b from profils where id = x.profil_id;
  proche := coalesce(x.profil_id is distinct from moi and x.payeur_id = moi and not voit_finances(), false);
  return jsonb_build_object(
    'numero', x.numero_recu, 'objet', x.objet, 'montant', x.montant, 'moyen', x.moyen, 'sens', x.sens,
    'le', x.created_at, 'periode_du', x.periode_du, 'periode_au', x.periode_au, 'reference', x.reference,
    'note', case when x.sens = 'remboursement' or x.profil_id is null then x.note end,
    -- le payeur voit le nom affiché du proche, pas son numéro ni rien d'autre
    'beneficiaire', case when b.id is null then x.payeur_nom when proche then nom_affiche(b.id) else btrim(coalesce(b.prenom, '') || ' ' || coalesce(b.nom, '')) end,
    'numero_membre', case when proche then null else b.numero_membre end,
    'regle_par', case when x.payeur_id is not null and x.payeur_id is distinct from x.profil_id then coalesce(x.payeur_nom, nom_affiche(x.payeur_id)) end,
    'prochain', case when x.sens <> 'encaissement' or x.periode_au is null then null
                     when x.objet = 'carte' then make_date(extract(year from x.periode_au)::int, 10, 1)
                     else x.periode_au end,
    'siege', (select valeur from reglages where cle = 'siege'),
    'rna', (select valeur from reglages where cle = 'rna'));
end $$;
-- M1 : les reçus que j'ai réglés pour un proche (trésorerie ou en ligne), sans rien d'autre de sa fiche ni de la ligne
create or replace function public.mes_reglements_proches()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('numero', x.numero_recu, 'objet', x.objet, 'montant', x.montant, 'le', x.created_at,
           'periode_du', x.periode_du, 'periode_au', x.periode_au, 'pour', nom_affiche(x.profil_id), 'sens', x.sens,
           'rembourse', exists (select 1 from paiements y where y.origine_id = x.id and y.sens = 'remboursement'))
    from paiements x
   where auth.uid() is not null and x.payeur_id = auth.uid() and x.profil_id is distinct from auth.uid()
   order by x.created_at desc limit 100;
$$;
comment on function public.mes_reglements_proches() is 'carte_renouvellement : reçus réglés par moi pour un proche (numéro, objet, montant, période, nom affiché).';
revoke all on function public.mes_reglements_proches() from public, anon;
grant execute on function public.mes_reglements_proches() to authenticated;

comment on function public.mon_recu(text) is 'carte_renouvellement : un reçu (PDF) pour la personne, le membre qui l''a réglé, la trésorerie.';
revoke all on function public.mon_recu(text) from public, anon;
grant execute on function public.mon_recu(text) to authenticated;

-- ---------------------------------------------------------------- 2. Demandes : « Adhésion & carte » ouvert sans carte valable
alter table public.services add column if not exists ouvert_sans_carte boolean not null default false;
comment on column public.services.ouvert_sans_carte is 'carte_renouvellement : service qu''on peut demander sans carte valable (pour activer ou renouveler sa carte).';
update public.services set ouvert_sans_carte = true where id = 'adhesion' and not ouvert_sans_carte;

create or replace function public._service_ouvert_sans_carte(p_service text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select ouvert_sans_carte from services where id = p_service), false);
$$;
comment on function public._service_ouvert_sans_carte(text) is 'carte_renouvellement : service ouvert même sans carte valable.';
revoke all on function public._service_ouvert_sans_carte(text) from public, anon;
grant execute on function public._service_ouvert_sans_carte(text) to authenticated;

drop policy if exists i_demandes on public.demandes;
create policy i_demandes on public.demandes for insert with check (
  auth.uid() is not null and a_signe_charte()
  and (porte_la_carte() or (pour_personne_id is null and _service_ouvert_sans_carte(service_id)))
  and (pour_personne_id is null or est_referent_de(pour_personne_id) or gere_personne(pour_personne_id)));

CREATE OR REPLACE FUNCTION public._demandes_controle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fin date; st statut_carte; num text; rep jsonb;
begin
  if tg_op <> 'INSERT' or auth.uid() is null then return new; end if;
  if not a_signe_charte() then
    raise exception 'La demande n’est pas partie : la charte n’est pas encore signée. Signez-la depuis votre espace, ou appelez-nous.'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  -- carte_renouvellement : « Adhésion & carte » reste ouvert sans carte valable (c'est justement pour l'activer ou la renouveler)
  if not porte_la_carte() and not (new.pour_personne_id is null and _service_ouvert_sans_carte(new.service_id)) then
    select carte_valide_jusquau, statut into fin, st from profils where id = auth.uid();
    raise exception '%', case
        when st = 'suspendue' then 'La demande n’est pas partie : votre carte est suspendue. Le service « Adhésion & carte » reste ouvert pour en parler avec la trésorerie.'
        when fin is not null and fin < (now() at time zone 'Europe/Paris')::date
        then 'La demande n’est pas partie : votre carte a expiré le ' || to_char(fin, 'DD/MM/YYYY') || '. Les demandes s’ouvrent avec une carte valable. Renouvelez-la depuis Mes paiements, ou demandez à être rappelé : le service « Adhésion & carte » reste ouvert.'
        else 'La demande n’est pas partie : votre carte de membre n’est pas encore active. Les demandes s’ouvrent avec une carte valable. Activez-la depuis Mes paiements, ou demandez à être rappelé : le service « Adhésion & carte » reste ouvert.' end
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
end $function$;
comment on function public._demandes_controle() is 'carte_renouvellement : contrôle des demandes ; « Adhésion & carte » ouvert sans carte valable, refus qui nomme la vraie raison.';

-- « Être rappelé pour ma carte » : ouvert sans carte valable ; une demande au pôle Finances + une tâche pour la trésorerie.
create or replace function public.etre_rappele_carte(p_telephone text default null, p_creneau text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare moi profils; d demandes; tel text; cren text; tres uuid; etat text;
        jour date := (now() at time zone 'Europe/Paris')::date;
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour être rappelé.'; end if;
  select * into moi from profils where id = auth.uid();
  if moi.id is null or moi.efface_le is not null or moi.decede_le is not null or moi.sortie_le is not null then
    raise exception 'Ce compte n’est plus actif.'; end if;
  tel := nullif(btrim(left(coalesce(nullif(btrim(p_telephone), ''), moi.telephone, ''), 40)), '');
  if tel is null or length(regexp_replace(tel, '\D', '', 'g')) < 9 then
    raise exception 'Indiquez le numéro où l’on vous appelle.' using hint = 'dk_demande_refusee'; end if;
  cren := nullif(btrim(left(coalesce(p_creneau, ''), 60)), '');
  -- Déjà demandé, encore ouvert : on ne double pas, on renvoie la demande en cours
  select * into d from demandes
   where auteur_id = moi.id and service_id = 'adhesion' and motif = 'Être rappelé pour ma carte' and statut not in ('resolue','close')
   order by created_at desc limit 1;
  if found then return jsonb_build_object('id', d.id, 'numero', d.numero, 'deja', true); end if;
  etat := case when carte_valide(moi.id) then 'carte valable jusqu’au ' || to_char(moi.carte_valide_jusquau, 'DD/MM/YYYY')
               when moi.statut = 'suspendue' then 'carte suspendue'
               when moi.carte_valide_jusquau is not null then 'carte expirée le ' || to_char(moi.carte_valide_jusquau, 'DD/MM/YYYY')
               else 'pas encore de carte' end;
  insert into demandes (service_id, objet, motif, description, reponses, canal_prefere, creneau_prefere)
  values ('adhesion', 'Être rappelé pour ma carte', 'Être rappelé pour ma carte',
          '— Pour me recontacter : Par téléphone : ' || tel || coalesce(', de préférence ' || lower(cren), '') || '.' || E'\n— Ma carte : ' || etat || '.',
          jsonb_build_object('canal', 'appel'), 'appel', cren)
  returning * into d;
  -- La trésorière (à défaut le responsable du pôle Finances, puis la présidence) reçoit la tâche : rappeler sous 48 heures
  select id into tres from profils where fonction_bureau = 'tresorier' and _profil_actif(id) order by created_at limit 1;
  if tres is null then
    select m.profil_id into tres from pole_membres m where m.pole_id = 'finances' and m.fonction = 'responsable' and _profil_actif(m.profil_id) limit 1;
  end if;
  if tres is null then select id into tres from profils where fonction_bureau = 'president' and _profil_actif(id) limit 1; end if;
  if tres is not null then
    insert into taches_internes (demande_id, genre, libelle, libelle_famille, responsable_id, echeance, cree_par)
    values (d.id, 'action_maison',
            left('Rappeler ' || nom_affiche(moi.id) || coalesce(' (' || moi.numero_membre || ')', '') || ' pour sa carte : ' || etat, 300),
            'La trésorerie vous rappelle pour votre carte', tres,
            ((jour + 2)::timestamp + time '18:00') at time zone 'Europe/Paris', moi.id);
    -- sensible : le texte ne nomme personne (« Ouvrez le back-office… ») ; jamais par e-mail (déclencheur ab_notif_argent)
    perform notifier(array[tres], 'demande.carte', 'Un membre demande à être rappelé pour sa carte',
                     null, '/admin', 'carte-rappel:' || d.id, 1::smallint, true);
  end if;
  return jsonb_build_object('id', d.id, 'numero', d.numero, 'deja', false);
end $$;
comment on function public.etre_rappele_carte(text, text) is 'carte_renouvellement : « Être rappelé pour ma carte », ouvert sans carte valable ; tâche pour la trésorerie.';
revoke all on function public.etre_rappele_carte(text, text) from public, anon;
grant execute on function public.etre_rappele_carte(text, text) to authenticated;

-- ---------------------------------------------------------------- 3. Cotisation par carte : en décembre, l'année suivante
CREATE OR REPLACE FUNCTION public.mois_jusqu_a_decembre(d date DEFAULT CURRENT_DATE)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  -- Nombre de mensualités d'un échéancier de cotisation ouvert ce jour-là : jusqu'en décembre, mois en cours compris.
  -- En décembre : l'échéancier de l'année suivante (12 mois, de décembre à novembre), jamais un paiement isolé.
  select case when extract(month from d)::int = 12 then 12 else 13 - extract(month from d)::int end;
$function$;
comment on function public.mois_jusqu_a_decembre(date) is 'carte_renouvellement : mensualités d''un échéancier ; 12 en décembre (année suivante).';

-- « novembre 2027 »
create or replace function public._mois_annee(d date) returns text language sql immutable set search_path = public, pg_temp as $$
  select (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'])[extract(month from d)::int]
         || ' ' || extract(year from d)::int;
$$;
revoke all on function public._mois_annee(date) from public, anon, authenticated;

-- Pourquoi un échéancier de cotisation ne peut pas s'ouvrir pour cette personne (null = il peut). À appeler SOUS le verrou
-- pg_advisory_xact_lock(hashtext('dk-echeancier:' || personne)). Mêmes règles par les deux chemins (I1, I2) :
--  - déjà en place (payé, dernière mensualité à venir) ; en décembre, un échéancier qui finit ce mois-ci laisse préparer l'année suivante ;
--  - une ligne d'échéancier en attente de moins de 15 minutes, rattachée à HelloAsso ou non (double clic, retour qui tarde).
create or replace function public._echeancier_refus(p_personne uuid, p_jour date, p_pour_un_proche boolean)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from paiements_en_ligne where profil_id = p_personne and echeances > 1 and statut = 'paye'
                   and coalesce(fin_echeancier, p_jour) >= p_jour
                   and not (extract(month from p_jour) = 12 and coalesce(fin_echeancier, p_jour) <= make_date(extract(year from p_jour)::int, 12, 31)))
      then case when p_pour_un_proche then 'Sa cotisation par carte est déjà en place.'
                else 'Votre cotisation mensuelle par carte est déjà en place. Pour la modifier ou l’arrêter, écrivez à la trésorerie.' end
    when exists (select 1 from paiements_en_ligne where profil_id = p_personne and echeances > 1 and statut = 'en_attente'
                   and created_at > _dk_maintenant() - interval '15 minutes')
      then case when p_pour_un_proche then 'Une cotisation par carte vient d’être ouverte pour cette personne : elle est en cours de vérification. Si la page de paiement a été quittée sans payer, réessayez dans un quart d’heure.'
                else 'Votre cotisation par carte est en cours de vérification : votre reçu arrive dans quelques minutes. Si vous avez quitté la page de paiement sans payer, réessayez dans un quart d’heure.' end
  end;
$$;
comment on function public._echeancier_refus(uuid, date, boolean) is 'carte_renouvellement : un seul échéancier de cotisation par personne (déjà en place, ou en vérification depuis moins de 15 min).';
revoke all on function public._echeancier_refus(uuid, date, boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ouvrir_cotisation_mensuelle()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare prof profils; o jsonb; obj objet_paiement; jour date := (_dk_maintenant() at time zone 'Europe/Paris')::date; n int; derniere date; refus text;
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour payer en ligne.'; end if;
  n := mois_jusqu_a_decembre(jour);
  select * into prof from profils where id = auth.uid();
  -- Un seul échéancier par personne, quel que soit le chemin (le sien, ou « Payer pour un proche ») : verrou sur la personne,
  -- puis les gardes (un double clic attend le premier appel et voit sa ligne).
  perform pg_advisory_xact_lock(hashtext('dk-echeancier:' || prof.id::text));
  refus := _echeancier_refus(prof.id, jour, false);
  if refus is not null then raise exception '%', refus; end if;
  obj := case when prof.formule = 'senior' or (prof.formule_souhaitee = 'senior' and prof.declare_senior) then 'cotisation_senior' else 'cotisation_mensuelle' end;
  o := ouvrir_paiement_en_ligne(obj, null);
  update paiements_en_ligne set echeances = n where id = (o->>'id')::uuid and profil_id = prof.id;
  derniere := (jour + make_interval(months => n - 1))::date;
  return o || jsonb_build_object('echeances', n, 'objet', obj, 'derniere_echeance', derniere,
    'libelle_echeancier', (o->>'libelle') || ' (' || n || ' mois, jusqu’en ' || _mois_annee(derniere) || ')');
end $function$;
comment on function public.ouvrir_cotisation_mensuelle() is 'carte_renouvellement : échéancier de cotisation ; en décembre, l''année suivante ; pas de doublon en vérification.';

-- I1 : « Payer pour un proche » — version de fix_proche_2 (lien de famille, limite d'essais, message unique hors famille, réponse
-- { erreur } qui garde l'essai compté) À L'IDENTIQUE, avec en plus, pour un échéancier : le verrou sur la personne bénéficiaire
-- et les mêmes gardes que ouvrir_cotisation_mensuelle (déjà en place avec l'exception de décembre, en vérification < 15 min).
create or replace function public.ouvrir_paiement_pour(p_numero text, p_nom text, p_objet objet_paiement, p_echeances integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare b profils; moi profils; m numeric; lib text; obj objet_paiement := p_objet; n int := coalesce(p_echeances, 1); nouvel paiements_en_ligne; email text;
  lien boolean; jour date := (_dk_maintenant() at time zone 'Europe/Paris')::date; refus text;
begin
  perform _essai_proche();                 -- même compteur que trouver_proche, essais ratés compris ; payeur majeur et actif
  begin
    -- 1. Ce qui est demandé (avant de regarder la personne)
    if obj is null or obj not in ('carte', 'cotisation_mensuelle', 'cotisation_senior') then raise exception 'Ce paiement ne se fait pas pour un proche.'; end if;
    if n not in (1, 12) then raise exception 'Choix de paiement inconnu.'; end if;
    if obj = 'carte' and n <> 1 then raise exception 'La carte se règle en une fois.'; end if;
    select * into moi from profils where id = auth.uid();
    if moi.charte_signee_le is null then raise exception 'Signez d’abord la charte pour payer depuis votre espace.'; end if;
    -- 2. La personne et le lien
    b := _proche(p_numero, p_nom);
    lien := _lien_famille_paiement(auth.uid(), b.id);
    if obj <> 'carte' and not lien then
      raise exception 'La cotisation se règle en ligne seulement pour un proche de votre famille (même foyer, conjoint, parent, enfant, frère ou sœur, grand-parent). Sinon, voyez avec la trésorerie.';
    end if;
    -- 3. Son état : hors famille, un seul message (suspendue, sans charte ou carte déjà réglée)
    if not lien and (b.statut = 'suspendue' or b.charte_signee_le is null
                     or (b.statut = 'active' and b.carte_valide_jusquau >= fin_carte(current_date))) then
      raise exception 'Rien à régler en ligne pour cette personne : voyez avec la trésorerie.';
    end if;
    if b.statut = 'suspendue' then raise exception 'La carte de cette personne est suspendue : prenez contact avec le bureau.'; end if;
    if b.charte_signee_le is null then raise exception 'Cette personne doit d’abord signer la charte (l’accueil peut l’aider).'; end if;
    if n > 1 then n := mois_jusqu_a_decembre(jour); end if;
    if obj = 'carte' then
      if b.statut = 'active' and b.carte_valide_jusquau >= fin_carte(current_date) then
        raise exception 'Sa carte est déjà réglée. Le renouvellement ouvre le 1er octobre.';
      end if;
      m := _montant_reglage('tarif_carte'); lib := _libelle_carte();
    else
      if not carte_valide(b.id) then raise exception 'Sa carte n’est pas encore active : payez d’abord sa carte.'; end if;
      -- senior selon l'âge réel seulement (date de naissance figée), jamais sur la seule formule
      obj := case when b.date_naissance is not null and b.date_naissance <= jour - make_interval(years => coalesce(_montant_reglage('age_senior'), 63)::int)
                  then 'cotisation_senior' else 'cotisation_mensuelle' end;
      m := _montant_reglage(case when obj = 'cotisation_senior' then 'tarif_senior' else 'tarif_cotisation' end);
      lib := case when obj = 'cotisation_senior' then 'Cotisation senior Diémé Kunda' else 'Cotisation mensuelle Diémé Kunda' end;
      if n > 1 then
        -- carte_renouvellement (I1, I2) : un seul échéancier par personne, quel que soit le chemin ; le verrou tient jusqu'à la fin
        perform pg_advisory_xact_lock(hashtext('dk-echeancier:' || b.id::text));
        refus := _echeancier_refus(b.id, jour, true);
        if refus is not null then raise exception '%', refus; end if;
      end if;
    end if;
    if m is null or m <= 0 then raise exception 'Le montant n’est pas encore réglé dans les réglages.'; end if;
    insert into paiements_en_ligne (profil_id, payeur_id, pour_libelle, objet, montant, echeances)
    values (b.id, moi.id, btrim(coalesce(b.prenom, '') || ' ' || coalesce(b.nom, '')), obj, m, n) returning * into nouvel;
    select u.email into email from auth.users u where u.id = moi.id;
    return jsonb_build_object('id', nouvel.id, 'montant', m, 'echeances', n,
      'libelle', lib || ' pour ' || coalesce(b.prenom, '') || ' ' || left(coalesce(b.nom, ''), 1) || '.',
      'libelle_echeancier', case when n > 1 then lib || ' pour ' || coalesce(b.prenom, '') || ' ' || left(coalesce(b.nom, ''), 1) || '. ('
                                  || n || ' mois, jusqu’en ' || _mois_annee((jour + make_interval(months => n - 1))::date) || ')' end,
      'prenom', moi.prenom, 'nom', moi.nom, 'email', email);
  exception when raise_exception then
    return jsonb_build_object('erreur', sqlerrm);   -- message écrit pour les familles ; l'essai reste compté
  end;
end $function$;
comment on function public.ouvrir_paiement_pour(text, text, objet_paiement, integer) is 'carte_renouvellement : payer pour un proche (fix_proche_2) + un seul échéancier par personne (verrou, en vérification, décembre).';

-- ---------------------------------------------------------------- 4. Paiement en ligne confirmé : période, payeur, prévenir
CREATE OR REPLACE FUNCTION public.confirmer_paiement_en_ligne(p_intent bigint, p_order bigint, p_montant_cents integer, p_ref uuid, p_jeton text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare l paiements_en_ligne; r paiements; secret text; st statut_carte; attendu int; b profils; qui text;
        jour date := (now() at time zone 'Europe/Paris')::date;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  select * into l from paiements_en_ligne where checkout_intent_id = p_intent for update;
  if l.id is null then raise exception 'Paiement inconnu.'; end if;
  if l.statut = 'paye' then return l.numero_recu; end if;
  attendu := round(l.montant * 100)::int * l.echeances;
  if p_ref is distinct from l.id or p_montant_cents <> attendu then
    update paiements_en_ligne set statut = 'anomalie', order_id = p_order,
           anomalie = format('Référence %s / montant %s centimes reçus, %s attendus', p_ref, p_montant_cents, attendu)
     where id = l.id;
    return null;
  end if;
  if l.echeances > 1 then
    -- carte_renouvellement : la dernière mensualité tombe n-1 mois après aujourd'hui (en décembre : novembre de l'année suivante)
    update paiements_en_ligne set statut = 'paye', order_id = p_order, paye_le = now(),
           fin_echeancier = (jour + make_interval(months => l.echeances - 1))::date
     where id = l.id;
    return null;
  end if;
  r := _nouveau_paiement(l.profil_id,
         coalesce(l.donateur_nom, case when l.payeur_id is not null then nom_affiche(l.payeur_id) end), l.objet, l.montant, 'helloasso',
         case when l.objet = 'cagnotte' then 'Don en ligne à une cagnotte'
              when l.payeur_id is not null then 'Payé en ligne par ' || nom_affiche(l.payeur_id) else 'Paiement en ligne HelloAsso' end,
         'HA-' || p_order, null, null, case when l.objet = 'don' then null when l.objet = 'cagnotte' then 'solidarite' else 'finances' end);
  update paiements set encaisse_par = null, cagnotte_id = l.cagnotte_id, enveloppe = l.enveloppe,
         payeur_id = case when l.payeur_id is distinct from l.profil_id then l.payeur_id end
   where id = r.id;
  select statut into st from profils where id = l.profil_id;
  perform set_config('dk.systeme', '1', true);
  if l.objet = 'carte' and st = 'suspendue' then
    null;
  elsif l.objet = 'carte' then
    update profils set statut = 'active',
           carte_valide_jusquau = greatest(coalesce(carte_valide_jusquau, date '1900-01-01'), fin_carte(jour)),
           formule = coalesce(formule_souhaitee, formule, 'carte_seule') where id = l.profil_id;
  elsif l.objet in ('cotisation_mensuelle','cotisation_senior') then
    update profils set formule = case l.objet when 'cotisation_senior' then 'senior'::formule_adhesion else 'cotisant'::formule_adhesion end,
           cotisation_a_jour_jusquau = _cotisation_suivante(cotisation_a_jour_jusquau, jour)
     where id = l.profil_id;
  end if;
  perform set_config('dk.systeme', '0', true);
  update paiements_en_ligne set statut = 'paye', order_id = p_order, numero_recu = r.numero_recu, paye_le = now() where id = l.id;
  -- carte_renouvellement : payé par un proche, les deux sont prévenus (jamais bloquant)
  if l.payeur_id is not null and l.payeur_id is distinct from l.profil_id and l.objet in ('carte','cotisation_mensuelle','cotisation_senior') then
    select * into b from profils where id = l.profil_id;
    -- Seulement des prénoms (le payeur et le bénéficiaire, rien d'autre), jamais de montant : la notification peut s'afficher
    -- sur l'écran verrouillé ; jamais par e-mail (déclencheur ab_notif_argent)
    qui := coalesce(nullif(btrim((select prenom from profils where id = l.payeur_id)), ''), 'Un proche');
    if l.objet = 'carte' and st is distinct from 'suspendue' then
      perform notifier(array[l.profil_id], 'compte.carte', 'Votre carte est active',
        qui || ' a réglé votre carte : elle est valable jusqu’au ' || to_char(b.carte_valide_jusquau, 'DD/MM/YYYY') || '. Votre reçu ' || r.numero_recu || ' est dans Mes paiements.',
        '/espace#carte', 'carte:payee:' || r.id);
      perform notifier(array[l.payeur_id], 'compte.carte', 'La carte de ' || coalesce(nullif(btrim(b.prenom), ''), 'votre proche') || ' est active',
        'Merci : vous avez réglé sa carte (reçu ' || r.numero_recu || '). Elle est valable jusqu’au ' || to_char(b.carte_valide_jusquau, 'DD/MM/YYYY') || '.',
        '/espace#paiements', 'carte:payee-par:' || r.id);
    elsif l.objet <> 'carte' then
      perform notifier(array[l.profil_id], 'compte.cotisation', 'Votre cotisation est réglée',
        qui || ' a réglé un mois de votre cotisation (reçu ' || r.numero_recu || ').', '/espace#paiements', 'cotisation:payee:' || r.id);
      perform notifier(array[l.payeur_id], 'compte.cotisation', 'Cotisation de ' || coalesce(nullif(btrim(b.prenom), ''), 'votre proche') || ' réglée',
        'Merci : vous avez réglé un mois de sa cotisation (reçu ' || r.numero_recu || ').', '/espace#paiements', 'cotisation:payee-par:' || r.id);
    end if;
  end if;
  return r.numero_recu;
end $function$;
comment on function public.confirmer_paiement_en_ligne(bigint, bigint, integer, uuid, text) is 'carte_renouvellement : paiement en ligne confirmé ; payeur gardé, bénéficiaire et payeur prévenus, jour de Paris.';

CREATE OR REPLACE FUNCTION public.confirmer_echeance(p_intent bigint, p_payment bigint, p_montant_cents integer, p_jeton text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare l paiements_en_ligne; r paiements; secret text; deja text; n int; jour date := (now() at time zone 'Europe/Paris')::date;
begin
  select valeur into secret from secrets_internes where cle = 'helloasso_rapprochement';
  if secret is null or p_jeton is distinct from secret then raise exception 'Refusé.'; end if;
  select * into l from paiements_en_ligne where checkout_intent_id = p_intent for update;
  if l.id is null or l.echeances <= 1 or l.statut <> 'paye' then return null; end if;
  select numero_recu into deja from echeances_en_ligne where payment_id = p_payment;
  if found then return deja; end if;
  if p_montant_cents <> round(l.montant * 100)::int then
    update paiements_en_ligne set anomalie = format('Mensualité %s : %s centimes reçus, %s attendus', p_payment, p_montant_cents, round(l.montant * 100))
     where id = l.id;
    return null;
  end if;
  select count(*) into n from echeances_en_ligne where paiement_en_ligne_id = l.id;
  if n >= l.echeances then return null; end if;
  r := _nouveau_paiement(l.profil_id, case when l.payeur_id is not null then nom_affiche(l.payeur_id) end, l.objet, l.montant, 'helloasso',
         format('Cotisation par carte, mensualité %s sur %s', n + 1, l.echeances)
           || case when l.payeur_id is not null then ', payée par ' || nom_affiche(l.payeur_id) else '' end,
         'HA-' || l.order_id || '-' || p_payment, null, null, 'finances');
  update paiements set encaisse_par = null, payeur_id = case when l.payeur_id is distinct from l.profil_id then l.payeur_id end where id = r.id;
  perform set_config('dk.systeme', '1', true);
  update profils set formule = case l.objet when 'cotisation_senior' then 'senior'::formule_adhesion else 'cotisant'::formule_adhesion end,
         cotisation_a_jour_jusquau = _cotisation_suivante(cotisation_a_jour_jusquau, jour)
   where id = l.profil_id;
  perform set_config('dk.systeme', '0', true);
  insert into echeances_en_ligne (paiement_en_ligne_id, payment_id, montant, numero_recu) values (l.id, p_payment, l.montant, r.numero_recu);
  if n = 0 then update paiements_en_ligne set numero_recu = r.numero_recu where id = l.id; end if;
  return r.numero_recu;
end $function$;
comment on function public.confirmer_echeance(bigint, bigint, integer, text) is 'carte_renouvellement : mensualité confirmée ; payeur gardé, jour de Paris.';

-- ---------------------------------------------------------------- 5. encaisser : âge senior, « payé par », jour de Paris
drop function if exists public.encaisser(uuid, objet_paiement, numeric, moyen_paiement, text, text, boolean);
CREATE OR REPLACE FUNCTION public.encaisser(p_profil uuid, p_objet objet_paiement, p_montant numeric, p_moyen moyen_paiement,
  p_note text DEFAULT NULL::text, p_reference text DEFAULT NULL::text, p_doublon_ok boolean DEFAULT false, p_paye_par uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r paiements; prof profils; t numeric; lib text; dr record; age_min int; payeur profils; qui text; fin date;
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
  -- carte_renouvellement : le tarif senior suit la même règle que l'inscription et le paiement en ligne (date de naissance)
  if p_objet = 'cotisation_senior' then
    age_min := coalesce(_montant_reglage('age_senior'), 63)::int;
    if prof.date_naissance is null then
      raise exception 'La cotisation senior est réservée aux membres de % ans et plus : la date de naissance de ce membre n’est pas renseignée. Complétez sa fiche, ou encaissez la cotisation mensuelle.', age_min
        using hint = 'dk_senior_age';
    end if;
    if prof.date_naissance > jour - make_interval(years => age_min) then
      raise exception 'La cotisation senior est réservée aux membres de % ans et plus : ce membre a % ans. Encaissez la cotisation mensuelle, ou corrigez sa date de naissance si elle est fausse.',
        age_min, extract(year from age(jour, prof.date_naissance))::int using hint = 'dk_senior_age';
    end if;
  end if;
  -- carte_renouvellement : payé par un autre membre (le reçu reste au nom du membre ; le payeur est gardé et prévenu)
  if p_paye_par is not null then
    if p_profil is null then raise exception 'Choisissez d’abord le membre pour qui l’on paie.'; end if;
    -- « Payé par » vaut pour la carte et la cotisation seulement : sur un don (ou un service), il est ignoré (le don reste au nom
    -- de celui qui donne, le payeur ne le lit pas). Ignoré plutôt que refusé : encaisser_lot (tresorerie) passe le même payeur à
    -- chaque ligne d'un geste « carte + don ».
    if p_objet not in ('carte','cotisation_mensuelle','cotisation_senior') or p_paye_par = p_profil then p_paye_par := null;
    else
      select * into payeur from profils where id = p_paye_par;
      if payeur.id is null or payeur.decede_le is not null or payeur.efface_le is not null or payeur.sortie_le is not null then
        raise exception 'Le membre qui paie est introuvable ou n’est plus membre : enregistrez le paiement sans « payé par », avec son nom en note.'; end if;
      qui := nom_affiche(payeur.id);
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
  r := _nouveau_paiement(p_profil, case when p_profil is null then p_note when qui is not null then qui end, p_objet, p_montant, p_moyen,
                         coalesce(nullif(btrim(coalesce(p_note, '')), ''), case when qui is not null then 'Payé par ' || qui end), p_reference, null, null,
                         case when p_objet in ('don','cagnotte') then null else 'finances' end);
  if qui is not null then update paiements set payeur_id = p_paye_par where id = r.id; end if;
  perform set_config('dk.systeme', '1', true);
  if p_objet = 'carte' then
    update paiements set carte_valide_avant = prof.carte_valide_jusquau where id = r.id;
    update profils set statut = case when statut = 'suspendue' then statut else 'active'::statut_carte end,
           carte_valide_jusquau = greatest(coalesce(carte_valide_jusquau, date '1900-01-01'), fin_carte(jour)),
           formule = coalesce(formule_souhaitee, formule, 'carte_seule') where id = p_profil
     returning carte_valide_jusquau into fin;
  elsif p_objet in ('cotisation_mensuelle','cotisation_senior') then
    update profils set formule = case p_objet when 'cotisation_senior' then 'senior'::formule_adhesion else 'cotisant'::formule_adhesion end,
           cotisation_a_jour_jusquau = _cotisation_suivante(cotisation_a_jour_jusquau, jour)
     where id = p_profil;
  end if;
  perform set_config('dk.systeme', '0', true);
  -- Prénoms seulement, jamais de montant (écran verrouillé) ; jamais par e-mail (déclencheur ab_notif_argent)
  qui := coalesce(nullif(btrim(payeur.prenom), ''), case when qui is not null then 'Un proche' end);
  if qui is not null and p_objet = 'carte' and prof.statut is distinct from 'suspendue' then
    perform notifier(array[p_profil], 'compte.carte', 'Votre carte est active',
      qui || ' a réglé votre carte : elle est valable jusqu’au ' || to_char(fin, 'DD/MM/YYYY') || '. Votre reçu ' || r.numero_recu || ' est dans Mes paiements.',
      '/espace#carte', 'carte:payee:' || r.id);
    perform notifier(array[p_paye_par], 'compte.carte', 'La carte de ' || coalesce(nullif(btrim(prof.prenom), ''), 'votre proche') || ' est active',
      'Merci : vous avez réglé sa carte (reçu ' || r.numero_recu || '). Elle est valable jusqu’au ' || to_char(fin, 'DD/MM/YYYY') || '.',
      '/espace#paiements', 'carte:payee-par:' || r.id);
  elsif qui is not null and p_objet in ('cotisation_mensuelle','cotisation_senior') then
    perform notifier(array[p_profil], 'compte.cotisation', 'Votre cotisation est réglée',
      qui || ' a réglé un mois de votre cotisation (reçu ' || r.numero_recu || ').', '/espace#paiements', 'cotisation:payee:' || r.id);
    perform notifier(array[p_paye_par], 'compte.cotisation', 'Cotisation de ' || coalesce(nullif(btrim(prof.prenom), ''), 'votre proche') || ' réglée',
      'Merci : vous avez réglé un mois de sa cotisation (reçu ' || r.numero_recu || ').', '/espace#paiements', 'cotisation:payee-par:' || r.id);
  end if;
  return r.numero_recu;
end $function$;
comment on function public.encaisser(uuid, objet_paiement, numeric, moyen_paiement, text, text, boolean, uuid) is 'carte_renouvellement : encaissement ; âge senior contrôlé, payé par un autre membre, jour de Paris.';
revoke all on function public.encaisser(uuid, objet_paiement, numeric, moyen_paiement, text, text, boolean, uuid) from public, anon;
grant execute on function public.encaisser(uuid, objet_paiement, numeric, moyen_paiement, text, text, boolean, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- 6. Cartes échues et rappels doux (tâche quotidienne)
alter table public.rappels_carte drop constraint if exists rappels_carte_rappel_check;
alter table public.rappels_carte add constraint rappels_carte_rappel_check
  check (rappel in ('1er_octobre','1er_decembre','envoi_1er_decembre','envoi_7_jours','envoi_lendemain'));
comment on table public.rappels_carte is 'Rappels de renouvellement : vus dans l''espace (1er_octobre, 1er_decembre) et envoyés par la cloche (envoi_*, carte_renouvellement). Preuve pour l''article 10 des statuts.';

create or replace function public.cartes_quotidien(p_jour date default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare maintenant timestamptz := _dk_maintenant();
        jour date := coalesce(p_jour, (maintenant at time zone 'Europe/Paris')::date);
        heure int := extract(hour from maintenant at time zone 'Europe/Paris')::int;
        grace int := coalesce(nullif((select valeur from reglages where cle = 'delai_grace_jours'), '')::int, 0);
        nb_exp int := 0; n1 int := 0; n7 int := 0; nl int := 0; x record; k text; nouvelle date; quoi text; t text; c text; ok int;
begin
  nouvelle := fin_carte(jour);
  -- 1. Bascule : statut « active » et date (plus le délai de grâce, 0 par décision) dépassée → « expirée ». Jamais une suspendue.
  perform set_config('dk.systeme', '1', true);
  update profils set statut = 'expiree'
   where statut = 'active' and carte_valide_jusquau is not null and carte_valide_jusquau + grace < jour;
  get diagnostics nb_exp = row_count;
  perform set_config('dk.systeme', '0', true);
  -- 2. Rappels doux, jamais la nuit (la tâche passe à 10 h ou 11 h ; un appel manuel la nuit ne fait que la bascule).
  --    Cloche et push seulement : jamais d'e-mail (déclencheur ab_notif_argent), ni montant ni nom dans le texte.
  if p_jour is null and (heure < 9 or heure >= 20) then
    return jsonb_build_object('jour', jour, 'expirees', nb_exp, 'rappels', 'reportés (nuit)');
  end if;
  for x in
    select p.id, p.carte_valide_jusquau fin
      from profils p
     where p.carte_valide_jusquau is not null and p.statut in ('active','expiree')
       and p.decede_le is null and p.efface_le is null and p.sortie_le is null and not est_mineur(p.id)
       and p.carte_valide_jusquau between jour - 7 and make_date(extract(year from jour)::int, 12, 31)
  loop
    quoi := null;
    if x.fin >= jour and x.fin - jour > 7 and extract(month from jour) = 12 then
      quoi := '1er_decembre';      -- à partir du 1er décembre (rattrapé jusqu'à 7 jours avant la fin)
      t := 'Votre carte expire le ' || to_char(x.fin, 'DD/MM/YYYY');
      c := 'Renouvelez-la dès maintenant, sans rien perdre : elle vaudra jusqu’au ' || to_char(nouvelle, 'DD/MM/YYYY') || '. En ligne dans Mes paiements, ou auprès de la trésorerie.';
    elsif x.fin >= jour and x.fin - jour <= 7 then
      quoi := '7_jours';
      t := case when x.fin = jour then 'Votre carte expire ce soir' else 'Votre carte expire dans ' || (x.fin - jour) || ' jour' || case when x.fin - jour > 1 then 's' else '' end end;
      c := 'Elle est valable jusqu’au ' || to_char(x.fin, 'DD/MM/YYYY') || ', sans délai supplémentaire. Renouvelée maintenant, elle vaut jusqu’au ' || to_char(nouvelle, 'DD/MM/YYYY') || '.';
    elsif x.fin < jour and jour - x.fin between 1 and 7 then
      quoi := 'lendemain';         -- le lendemain de l'expiration (rattrapé pendant 7 jours), si la carte n'a pas été renouvelée
      t := 'Votre carte a expiré le ' || to_char(x.fin, 'DD/MM/YYYY');
      c := 'Les demandes, les salons et les prix membres sont en pause ; les annonces, l’agenda et le numéro d’urgence restent ouverts. Renouvelée maintenant, elle vaut jusqu’au ' || to_char(nouvelle, 'DD/MM/YYYY') || '.';
    end if;
    continue when quoi is null;
    k := 'carte:rappel:' || x.fin || ':' || quoi;
    perform notifier(array[x.id], 'compte.carte', t, c, '/espace#paiements', k);
    -- Trace pour l'article 10 dès que le rappel est dans la cloche, même regroupé dans un fil existant (notifier renvoie alors 0)
    if exists (select 1 from notifications n where n.profil_id = x.id and (n.cle = k or k = any(n.cles_fusionnees))) then
      insert into rappels_carte (profil_id, annee, rappel)
      values (x.id, extract(year from x.fin)::int, case quoi when '1er_decembre' then 'envoi_1er_decembre' when '7_jours' then 'envoi_7_jours' else 'envoi_lendemain' end)
      on conflict do nothing;
      get diagnostics ok = row_count;
      if ok > 0 then
        if quoi = '1er_decembre' then n1 := n1 + 1; elsif quoi = '7_jours' then n7 := n7 + 1; else nl := nl + 1; end if;
      end if;
    end if;
  end loop;
  return jsonb_build_object('jour', jour, 'expirees', nb_exp, 'rappel_1er_decembre', n1, 'rappel_7_jours', n7, 'rappel_lendemain', nl);
end $$;
comment on function public.cartes_quotidien(date) is 'carte_renouvellement : chaque jour, cartes échues → expirée, et rappels doux (1er décembre, 7 jours avant, lendemain). Tâche dk-cartes.';
revoke all on function public.cartes_quotidien(date) from public, anon, authenticated;
grant execute on function public.cartes_quotidien(date) to service_role;

-- ---------------------------------------------------------------- 6 bis. T1 : rien d'argent par e-mail
-- Carte, cotisation, paiement en ligne, rappels, « réglé par », tâches de la trésorerie : cloche et push seulement, quels que
-- soient les réglages de la personne. Passe juste après aa_notif_trier (qui décide de l'e-mail selon la catégorie).
create or replace function public._notif_sans_email_argent()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- deuil.*, deces.*, urgence.*, compte.securite… ne sont pas visés : ils gardent l'e-mail selon les réglages
  -- Types qui portent un montant ou une décision d'argent (relevé de toutes les notifications de la base, 30/12) : carte,
  -- cotisation, paiement en ligne, trésorerie, Fonds d'avenir (décision comprise), cagnottes et leurs sorties, frais, carnet des
  -- dépenses et décisions d'argent du deuil (carnet.depense_decision, carnet.deuil_decision), virement permanent d'un membre sorti.
  -- Les alertes de deuil et de décès (deuil.nouvelle, deuil.permanence, deuil.maj, carnet.deuil_maj — date de cérémonie —,
  -- deces.signale, deces.suites…) gardent l'e-mail, comme les annonces du carnet (carnet.publie, carnet.accord…).
  if new.type ~ '^(compte\.(carte|cotisation|paiement)|demande\.carte|tresorerie\.|avenir\.|cagnotte\.|finances\.|communaute\.cagnotte|carnet\.(depense_decision|deuil_decision)$|sortie\.virement)' then
    new.email_permis := false;
  end if;
  return new;
end $$;
comment on function public._notif_sans_email_argent() is 'carte_renouvellement : aucune notification d''argent par e-mail (carte, cotisation, paiement, trésorerie, Fonds d''avenir, cagnottes, finances).';
revoke all on function public._notif_sans_email_argent() from public, anon, authenticated;
drop trigger if exists ab_notif_argent on public.notifications;
create trigger ab_notif_argent before insert on public.notifications for each row execute function public._notif_sans_email_argent();

-- ---------------------------------------------------------------- 6 ter. M3 : date de naissance figée, « senior » relu contre l'âge
-- Le tarif senior relit profils.date_naissance. Dès qu'elle est renseignée (fiche complète ou non), elle ne se change plus que par
-- corriger_date_naissance (secrétariat, trésorerie, présidence ; journalisée). Le membre ne remet plus « fiche complète » à faux.
-- Un membre ne peut choisir la formule senior (ou la déclarer) que s'il a l'âge, selon cette date.
create or replace function public._profils_naissance_garde()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare age_min int;
begin
  if coalesce(current_setting('dk.systeme', true), '') = '1' or auth.uid() is null then return new; end if;
  if new.date_naissance is distinct from old.date_naissance and old.date_naissance is null and new.date_naissance is not null
     and (new.date_naissance > (_dk_maintenant() at time zone 'Europe/Paris')::date - interval '1 year' or new.date_naissance < date '1900-01-01') then
    raise exception 'Cette date de naissance n’est pas possible : vérifiez le jour, le mois et l’année.' using errcode = '22008', hint = 'dk_naissance_invalide';
  end if;
  if new.date_naissance is distinct from old.date_naissance and old.date_naissance is not null then
    raise exception 'Votre date de naissance est déjà enregistrée : pour la corriger, demandez-le à la maison (bouton « Demander une correction »), avec un justificatif si besoin.'
      using errcode = '42501', hint = 'dk_naissance_figee';
  end if;
  if coalesce(old.fiche_complete, false) and not coalesce(new.fiche_complete, false) then new.fiche_complete := true; end if;
  if (new.formule_souhaitee is distinct from old.formule_souhaitee and new.formule_souhaitee = 'senior')
     or (coalesce(new.declare_senior, false) and not coalesce(old.declare_senior, false)) then
    age_min := coalesce(_montant_reglage('age_senior'), 63)::int;
    if new.date_naissance is null or new.date_naissance > (_dk_maintenant() at time zone 'Europe/Paris')::date - make_interval(years => age_min) then
      raise exception 'La cotisation senior est proposée à partir de % ans (selon votre date de naissance). Choisissez une autre formule.', age_min
        using errcode = '42501', hint = 'dk_senior_age';
    end if;
  end if;
  return new;
end $$;
comment on function public._profils_naissance_garde() is 'carte_renouvellement : date de naissance figée dès qu''elle est renseignée ; fiche complète irréversible pour le membre ; senior selon l''âge.';
revoke all on function public._profils_naissance_garde() from public, anon, authenticated;
drop trigger if exists profils_naissance_garde on public.profils;
create trigger profils_naissance_garde before update of date_naissance, fiche_complete, formule_souhaitee, declare_senior on public.profils
  for each row execute function public._profils_naissance_garde();

-- Correction d'une date de naissance : secrétariat, trésorerie, présidence (bureau actif). Journalisée (motif, qui, ancienne et
-- nouvelle année), membre prévenu sans la date. La demande du membre arrive par « Adhésion & carte ».
create or replace function public.corriger_date_naissance(p_membre uuid, p_date date, p_motif text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare moi uuid := auth.uid(); m profils; motif text := btrim(coalesce(p_motif, ''));
begin
  if moi is null or not exists (select 1 from profils where id = moi and _profil_actif(id)
                                  and fonction_bureau in ('president','vice_president','tresorier','tresorier_adjoint','secretaire','secretaire_adjoint')) then
    raise exception 'Réservé au secrétariat, à la trésorerie et à la présidence.';
  end if;
  select * into m from profils where id = p_membre;
  if m.id is null or m.efface_le is not null then raise exception 'Membre introuvable.'; end if;
  if p_membre = moi then raise exception 'Un autre membre du bureau doit faire cette correction.'; end if;
  if p_date is null or p_date > (_dk_maintenant() at time zone 'Europe/Paris')::date - interval '1 year' or p_date < date '1900-01-01' then
    raise exception 'Date de naissance invalide (au moins un an avant aujourd’hui).'; end if;
  if char_length(motif) not between 3 and 300 then raise exception 'Indiquez le motif de la correction (pièce vue, demande du membre…).'; end if;
  if m.date_naissance is not distinct from p_date then return; end if;
  perform set_config('dk.systeme', '1', true);
  update profils set date_naissance = p_date where id = p_membre;
  perform set_config('dk.systeme', '0', true);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details, categorie)
  values (moi, nom_affiche(moi), 'correction de la date de naissance', 'profils', p_membre::text,
          jsonb_build_object('motif', motif, 'annee_avant', extract(year from m.date_naissance)::int, 'annee_apres', extract(year from p_date)::int), 'fiche');
  perform notifier(array[p_membre], 'compte.fiche', 'Votre fiche a été corrigée',
                   'La maison a corrigé votre date de naissance. Vous la retrouvez dans Moi › Mes informations.', '/espace#fiche', 'naissance-corrigee:' || p_membre || ':' || extract(epoch from now())::bigint);
end $$;
comment on function public.corriger_date_naissance(uuid, date, text) is 'carte_renouvellement : correction d''une date de naissance (secrétariat, trésorerie, présidence), journalisée, membre prévenu.';
revoke all on function public.corriger_date_naissance(uuid, date, text) from public, anon;
grant execute on function public.corriger_date_naissance(uuid, date, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dk-cartes';
    perform cron.schedule('dk-cartes', '5 9 * * *', $c$select public.cartes_quotidien()$c$);
  else
    raise notice 'carte_renouvellement : pg_cron absent, cartes_quotidien() à lancer chaque jour à la main (select public.cartes_quotidien()).';
  end if;
end $$;

-- Passe immédiate : une carte déjà échue ne doit pas rester « active » jusqu'au prochain passage (aucun rappel la nuit)
select public.cartes_quotidien();

-- ---------------------------------------------------------------- 7. Commentaire (rappel du lot)
comment on function public.mois_jusqu_a_decembre(date) is 'carte_renouvellement : mensualités d''un échéancier ; 12 en décembre (année suivante).';

commit;
