-- =====================================================================================================
-- bo2_complements.sql — Compléments du nouveau back-office « version relais » (Diémé Kunda), 28/12/2026
-- Intégrateur de la refonte. À appliquer APRÈS bo1_socle.sql (md5 08ec37c17bc437709b8a296bbfd27552), lui-même appliqué
-- après la production du 28/12 : chaîne V9, v9_integ2_correctifs (d09cddd7…), fin1_droits_double_accord (f0fe2b0e…) et
-- v9_demo_inscriptions_essai (6dc5e3c8…). bo1 n'est pas modifié : ce fichier redéfinit quelques-unes de ses fonctions.
--
-- Une seule transaction, rejouable (create … if not exists, create or replace, on conflict). Avant de redéfinir une fonction
-- de bo1 ou de fin1, la garde vérifie qu'elle est bien la version attendue (empreinte) ou déjà celle de bo2 (repère « (bo2) »),
-- et sa définition d'origine est gardée dans public._bo2_sauvegarde : le RETOUR ARRIÈRE (en commentaire, à la fin ; aussi en
-- fichier séparé) la remet telle quelle. CONTRÔLES bloquants en fin de transaction.
--
-- ORDRE : production (… fin1, démo) → bo1_socle.sql → bo2_complements.sql. bo2 se rejoue sans risque. Rejouer bo1, fin1 ou
-- v9_demo_inscriptions_essai.sql APRÈS bo2 remet leurs propres versions de quelques fonctions : rejouer bo2 juste après.
-- (fin1 refuse de se rejouer sur la version bo2 de rembourser : retour arrière de bo2 d'abord, puis fin1, puis bo2.)
--
--   §1  Frais : 150 € ou plus (ou plusieurs frais de la même personne qui l'atteignent sur 30 jours) = deux accords, présidence
--       ET trésorerie ; le frais validé devient une dépense déjà accordée avec ces accords (aucun accord redemandé),
--       frais_avances.depense_id est écrit ; « remboursé » exige la pièce et la dépense accordée ; joindre la pièce à un frais déjà
--       déclaré (joindre_justificatif) ; liens des notifications vers /admin#benevolat et /admin#engagement.
--   §2  rembourser (reçu d'activité, carte…) aligné sur decider_sortie : à partir du seuil, deux accords (genre « remboursement »).
--   §3  famille_bloquee : une aide activée porte sa date d'activation (accompagnement.active_le) ; la règle compare cette date.
--   §4  Guide mariage : « le mariage de Moussa », « le mariage de votre fils / fille », sinon « le mariage » (plus « votre mariage »).
--   §5  Lecture restreinte : pole_relais_nom ; avocate_relais() pour proposer le relais nominatif (nom, rôle, compte).
--   §6  La nuit : entre 21 h et 8 h (hors deuil et urgence), envoyer_reponse garde le message et il part à 8 h (règle L3).
--   §7  Liste et Ma journée : champ deuil sur chaque ligne ; ma_journee().arrivees_liste (les cartes).
--   §8  annuler_prise : retour arrière court de prendre_demande (10 minutes, rien d'autre fait entre-temps).
--   §9  bonnes_nouvelles() pour l'accueil de l'espace ; feliciter() : un geste par personne, une notification par jour au plus.
--   §10 profils.email_visible (faux par défaut) ; emails_visibles() pour le répertoire.
--   §11 « Ce qui va moins bien » accordé à la source ; mon_engagement() donne la fonction, les pôles et le rôle en clair.
--   §12 Inscriptions : le gouvernement ne lit plus le statut payé ni le prix de chaque inscription (agrégats seulement :
--       inscriptions_compteurs()) ; les organisateurs, la trésorerie et la personne elle-même gardent ce qu'ils voyaient.
--   §13 Rappel gentil, de jour, à qui n'a pas fini son inscription après 2 jours (une seule fois).
-- =====================================================================================================

begin;
set local lock_timeout = '10s';
set local search_path = public, pg_temp;
set local client_min_messages = warning;

-- §0 Garde -------------------------------------------------------------------------------------------------
do $garde$
declare r record; v text;
begin
  if to_regprocedure('public.fiche_demande(uuid)') is null or to_regclass('public.frais_avances') is null
     or to_regclass('public.accompagnement') is null or to_regprocedure('public.envoyer_reponse(uuid,text,text,uuid[])') is null then
    raise exception 'bo2 : appliquez d''abord bo1_socle.sql (08ec37c1…). Rien n''est écrit.';
  end if;
  if to_regprocedure('public.decider_sortie(text,uuid,boolean,text)') is null or to_regprocedure('public._place_argent(uuid)') is null
     or to_regprocedure('public._seuil_double_accord()') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'depenses' and column_name = 'accord_presidence') then
    raise exception 'bo2 : la base n''a pas fin1_droits_double_accord.sql (f0fe2b0e…), en production depuis le 28/12. Rien n''est écrit.';
  end if;
  for r in select * from (values
      ('public.declarer_frais(numeric,text,date,text,uuid,text,text)', '50187161023ec0caa50bf9740c361682'),
      ('public.decider_frais(uuid,text,text)', 'a1941eaa91ee9b98ed407fffcd2bda9b'),
      ('public.finances_benevolat(date,date)', '9c86d2e627542881ac9c7f8377b80dc6'),
      ('public.mon_engagement(date)', '0f4d4d43e7f09fb4f3c77bc758196593'),
      ('public.prochaine_chose(uuid)', 'af1718c8876e61f544d52943dda16dbc'),
      ('public._bo_acc_json(accompagnement,text)', '3be37a2d97444a324635513230345bc6'),
      ('public._bo_variables(uuid,jsonb)', 'f9a657e5f444b317112ab359c77fcb69'),
      ('public.envoyer_reponse(uuid,text,text,uuid[])', 'aeb22a2d06cf7c35f5affb356c78fb57'),
      ('public.liste_demandes(text,jsonb)', '68863cc74cf22813f093841d11bb83ad'),
      ('public.ma_journee()', 'b62d363534a9d1e33f53e4d9b98de742'),
      ('public.prendre_demande(uuid)', '9d0f86e47bd92ba03d4a8539804591a0'),
      ('public.bilan_maison(date,date,text)', 'd74098cb8be8ab4574d45ba77870cad9'),
      ('public.decider_sortie(text,uuid,boolean,text)', 'f7fa322461e7e5a49a65bc9ed857e395'),
      ('public.rembourser(uuid,text,numeric,moyen_paiement)', 'b72e8ef410af76a0e8de43715d7b0efc')) t(f, empreinte)
  loop
    select md5(prosrc) || '|' || (prosrc like '%(bo2)%') into v from pg_proc where oid = to_regprocedure(r.f);
    if v is null then raise exception 'bo2 : % est absente. Rien n''est écrit.', r.f; end if;
    if r.empreinte is not null and not (v like r.empreinte || '|%' or v like '%|true') then
      raise exception 'bo2 : % n''est pas la version attendue (%). Quelqu''un l''a changée : rien n''est écrit.', r.f, v;
    end if;
  end loop;
end $garde$;

-- La sauvegarde des définitions d'origine (pour le retour arrière exact). Une ligne par objet, gardée à la PREMIÈRE application.
create table if not exists public._bo2_sauvegarde (
  objet text primary key,
  genre text not null check (genre in ('fonction','politique','donnee')),
  definition text not null,
  le timestamptz not null default now()
);
alter table public._bo2_sauvegarde enable row level security;
revoke all on public._bo2_sauvegarde from public, anon, authenticated;

insert into public._bo2_sauvegarde (objet, genre, definition)
select p.oid::regprocedure::text, 'fonction', pg_get_functiondef(p.oid)
  from pg_proc p
 where p.oid in (select to_regprocedure(x) from unnest(array[
         'public.declarer_frais(numeric,text,date,text,uuid,text,text)', 'public.decider_frais(uuid,text,text)',
         'public.finances_benevolat(date,date)', 'public.mon_engagement(date)', 'public.prochaine_chose(uuid)',
         'public._bo_acc_json(accompagnement,text)', 'public._bo_variables(uuid,jsonb)', 'public.envoyer_reponse(uuid,text,text,uuid[])',
         'public.liste_demandes(text,jsonb)', 'public.ma_journee()', 'public.prendre_demande(uuid)', 'public.bilan_maison(date,date,text)',
         'public.decider_sortie(text,uuid,boolean,text)', 'public.rembourser(uuid,text,numeric,moyen_paiement)',
         'public.participants(uuid)', 'public.feuille_emargement(uuid,timestamp with time zone)', 'public.fiche_scan(text)',
         'public.liste_accueil(uuid)']) x)
on conflict (objet) do nothing;

insert into public._bo2_sauvegarde (objet, genre, definition)
select 'politique:' || c.relname || '.' || pol.polname, 'politique',
       'create policy ' || quote_ident(pol.polname) || ' on public.' || quote_ident(c.relname)
       || case when not pol.polpermissive then ' as restrictive' else '' end
       || ' for ' || case pol.polcmd when 'r' then 'select' when 'a' then 'insert' when 'w' then 'update' when 'd' then 'delete' else 'all' end
       || coalesce(' using (' || pg_get_expr(pol.polqual, pol.polrelid) || ')', '')
       || coalesce(' with check (' || pg_get_expr(pol.polwithcheck, pol.polrelid) || ')', '')
  from pg_policy pol join pg_class c on c.oid = pol.polrelid
 where c.relnamespace = 'public'::regnamespace
   and ((c.relname = 'inscriptions' and pol.polname in ('r_inscriptions','w_inscriptions'))
     or (c.relname = 'depenses' and pol.polname = 'r_depenses'))
on conflict (objet) do nothing;
-- La phrase d'origine du guide mariage
insert into public._bo2_sauvegarde (objet, genre, definition)
select 'phrase:famille:mariage:__objet__', 'donnee',
       format('update public.phrases_famille set phrase = %L where guide_cle = %L and option = %L', phrase, guide_cle, option)
  from public.phrases_famille where guide_cle = 'famille:mariage' and option = '__objet__'
on conflict (objet) do nothing;

-- §1 Frais : deux accords à partir du seuil, la dépense reprend les accords, la pièce peut se joindre après ------------------
-- Faut-il deux accords pour ce frais ? 150 € ou plus (seuil_double_accord des Finances), ou, comme pour les dépenses (anti-
-- découpage), les petits frais (sous le seuil) non refusés de la même personne, sur 30 jours autour de celui-ci, qui atteignent
-- ensemble le seuil.
create or replace function public._bo2_frais_double(p_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  -- (bo2)
  select f.montant >= _seuil_double_accord()
      or (select coalesce(sum(x.montant), 0) from frais_avances x
           where x.profil_id = f.profil_id and x.statut <> 'refuse' and x.montant < _seuil_double_accord()
             and x.le between f.le - 30 and f.le + 30) >= _seuil_double_accord()
    from frais_avances f where f.id = p_id $$;

-- Le frais validé devient une dépense DÉJÀ accordée, avec les accords donnés sur le frais (règle unique de fin1 : son déclencheur
-- depenses_garde contrôle les deux places, ou l'accord d'une autre personne que celle qui a avancé l'argent). Jamais le nom de la
-- personne dans le libellé ; saisi_par = la personne qui a avancé l'argent (elle ne peut donc jamais l'accorder).
create or replace function public._bo2_frais_en_depense(p_frais uuid, p_double boolean, p_presidence uuid, p_tresorerie uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
-- (bo2)
declare f frais_avances; d uuid; jour date;
begin
  select * into f from frais_avances where id = p_frais;
  -- une dépense déjà proposée par l'écran d'avant (référence frais:<id>), non annulée, est reprise telle quelle
  -- (vérif. finale) seulement si c'est bien la même somme : la référence est un texte libre, n'importe quel membre d'un pôle peut l'écrire
  select id into d from depenses where reference = 'frais:' || f.id and annule_le is null and montant = f.montant order by created_at limit 1;
  if d is not null then return d; end if;
  jour := f.le;
  if exists (select 1 from exercices where id = _exercice_de(jour) and clos_le is not null) then
    jour := (now() at time zone 'Europe/Paris')::date;
  end if;
  insert into depenses (date_depense, montant, categorie, libelle, fournisseur, pole_id, moyen, reference, justificatif, saisi_par,
                        au_profit_famille, double_accord, accord_presidence, accord_presidence_le, accord_tresorerie, accord_tresorerie_le,
                        valide_le, valide_par)
  values (jour, f.montant,
          case f.nature when 'transport' then 'transport' when 'impression' then 'communication' when 'fournitures' then 'achats'
                        when 'repas' then 'reception' when 'telephone' then 'communication' else 'autre' end,
          left('Frais avancé par un bénévole : ' || f.libelle, 200), null, f.pole_id, 'virement', 'frais:' || f.id, f.justificatif, f.profil_id,
          false, coalesce(p_double, false),
          p_presidence, case when p_presidence is not null then case when p_presidence = f.accord1_par then f.accord1_le else now() end end,
          p_tresorerie, case when p_tresorerie is not null then case when p_tresorerie = f.accord1_par then f.accord1_le else now() end end,
          now(), auth.uid())
  returning id into d;
  return d;
end $$;

CREATE OR REPLACE FUNCTION public.declarer_frais(p_montant numeric, p_libelle text, p_le date DEFAULT NULL::date, p_justificatif text DEFAULT NULL::text, p_demande uuid DEFAULT NULL::uuid, p_nature text DEFAULT 'autre'::text, p_pole text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) lien de la notification : /admin#benevolat (l'onglet « Bénévolat et frais »)
declare v uuid; v_pole text;
begin
  if auth.uid() is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  if p_montant is null or p_montant <= 0 or p_montant > 2000 then raise exception 'Montant entre 0,01 € et 2 000 €.'; end if;
  if p_demande is not null and not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  perform _bo_garde_texte(p_libelle);
  if p_justificatif is not null and p_justificatif !~ ('^' || auth.uid()::text || '/') then
    raise exception 'Le justificatif doit être déposé dans votre dossier.'; end if;
  if coalesce(p_nature, 'autre') not in ('transport','impression','fournitures','repas','telephone','autre') then raise exception 'Nature inconnue.'; end if;
  -- le pôle du frais : celui donné, sinon celui de la demande, sinon le premier pôle de la personne (sert au budget du lot Finances)
  v_pole := coalesce((select id from poles where id = p_pole), (select pole_id from demandes where id = p_demande),
                     (select pole_id from pole_membres where profil_id = auth.uid() and fonction <> 'jeune_releve' order by pole_id limit 1));
  insert into frais_avances (profil_id, le, montant, libelle, justificatif, demande_id, nature, pole_id)
  values (auth.uid(), coalesce(p_le, (now() at time zone 'Europe/Paris')::date), round(p_montant, 2), btrim(p_libelle), p_justificatif, p_demande,
          coalesce(p_nature, 'autre'), v_pole)
  returning id into v;
  perform notifier(array(select id from profils where fonction_bureau in ('tresorier','tresorier_adjoint')), 'finances.frais', 'Un frais à valider',
                   null, '/admin#benevolat', 'frais:' || v, 0::smallint, true);
  return v;
end $function$;

create or replace function public.decider_frais(p_id uuid, p_decision text, p_motif text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
-- (bo2) Décider d'un frais (trésorerie et présidence, jamais pour soi). Valider : sous le seuil, un accord ; à partir du seuil (ou
-- des frais de la même personne qui l'atteignent sur 30 jours), deux accords, la présidence ET la trésorerie, jamais deux fois
-- du même côté. Au dernier accord, le frais devient une dépense déjà accordée avec ces accords (rien n'est redemandé) et
-- frais_avances.depense_id est écrit. « Remboursé » : la pièce et la dépense accordée sont exigées. Un frais validé ne se
-- défait pas ; on peut encore y demander le ticket.
declare f frais_avances; moi uuid := auth.uid(); pl text := _place_argent(auth.uid()); dbl boolean; ap uuid; tr uuid; d uuid;
        v_motif text := left(nullif(btrim(coalesce(p_motif, '')), ''), 200); dep depenses;
begin
  if not voit_finances() or pl is null then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  select * into f from frais_avances where id = p_id for update;
  if f.id is null then raise exception 'Frais introuvable.'; end if;
  if f.profil_id = moi then raise exception 'On ne décide pas de ses propres frais.'; end if;
  if p_decision is null or p_decision not in ('valide','refuse','ticket_demande','rembourse') then raise exception 'Décision inconnue.'; end if;
  if f.statut in ('rembourse','refuse') then raise exception 'Ce frais est déjà réglé.'; end if;
  perform _bo_garde_texte(p_motif);

  if p_decision = 'rembourse' then
    if f.statut <> 'valide' then raise exception 'Validez le frais avant de le marquer remboursé.'; end if;
    if f.justificatif is null then raise exception 'Pas de pièce, pas de remboursement : demandez d''abord le ticket.'; end if;
    select * into dep from depenses where id = f.depense_id;
    if dep.id is null or dep.valide_le is null or dep.annule_le is not null then
      raise exception 'La dépense de ce frais n''est pas encore accordée : rien ne se rembourse avant.'; end if;
    update frais_avances set statut = 'rembourse', rembourse_le = (now() at time zone 'Europe/Paris')::date, motif = coalesce(v_motif, motif)
     where id = p_id;
    perform notifier(array[f.profil_id], 'finances.frais_decision', 'Votre frais est remboursé', null, '/admin#engagement',
                     'frais-decision:' || p_id || ':rembourse', 0::smallint, true);
    return;
  end if;

  if f.statut = 'valide' then
    if p_decision = 'ticket_demande' and f.justificatif is null then
      -- le frais reste validé : on demande seulement la pièce (« pas de pièce, pas de paiement »)
      update frais_avances set motif = coalesce(v_motif, motif) where id = p_id;
      perform notifier(array[f.profil_id], 'finances.frais_decision', 'La trésorerie demande le ticket', null, '/admin#engagement',
                       'frais-decision:' || p_id || ':ticket_demande', 0::smallint, true);
      return;
    end if;
    raise exception 'Ce frais est validé : il reste à le rembourser, avec la pièce.';
  end if;

  if p_decision in ('refuse','ticket_demande') then
    update frais_avances set statut = p_decision, decide_par = moi, decide_le = now(), motif = v_motif where id = p_id;
    perform notifier(array[f.profil_id], 'finances.frais_decision',
      case p_decision when 'ticket_demande' then 'La trésorerie demande le ticket' else 'Votre frais n''est pas retenu' end,
      null, '/admin#engagement', 'frais-decision:' || p_id || ':' || p_decision || ':' || to_char(now(), 'YYYYMMDDHH24MI'), 0::smallint, true);
    return;
  end if;

  -- Valider
  dbl := coalesce(_bo2_frais_double(p_id), false);
  if dbl then
    if f.accord1_par is not null and _place_argent(f.accord1_par) is null then
      -- la personne du premier accord n'a plus sa fonction : son accord ne compte plus, celui-ci devient le premier
      f.accord1_par := null;
    end if;
    if f.accord1_par is null then
      update frais_avances set accord1_par = moi, accord1_le = now(), motif = v_motif where id = p_id;
      perform notifier(array(select p.id from profils p where _place_argent(p.id) is not null and _place_argent(p.id) is distinct from pl
                               and p.id <> f.profil_id),
                       'finances.frais', 'Un frais attend un second accord', null, '/admin#benevolat', 'frais-accord2:' || p_id, 0::smallint, true);
      return;
    end if;
    if f.accord1_par = moi or _place_argent(f.accord1_par) is not distinct from pl then
      raise exception 'À partir de % €, il faut deux accords d''une autre personne : la présidence et la trésorerie, jamais deux fois du même côté.',
        replace(to_char(_seuil_double_accord(), 'FM99990.##'), '.', ',');
    end if;
    ap := case when pl = 'presidence' then moi else f.accord1_par end;
    tr := case when pl = 'tresorerie' then moi else f.accord1_par end;
  else
    ap := case when pl = 'presidence' then moi end;
    tr := case when pl = 'tresorerie' then moi end;
  end if;
  d := _bo2_frais_en_depense(p_id, dbl, ap, tr);
  update frais_avances set statut = 'valide', decide_par = moi, decide_le = now(), motif = coalesce(v_motif, motif), depense_id = d
   where id = p_id;
  perform notifier(array[f.profil_id], 'finances.frais_decision', 'Votre frais est validé', null, '/admin#engagement',
                   'frais-decision:' || p_id || ':valide', 0::smallint, true);
end $$;

-- Joindre la pièce à un frais déjà déclaré (la personne elle-même ; chemin dans son dossier du seau « justificatifs »)
create or replace function public.joindre_justificatif(p_id uuid, p_chemin text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
-- (bo2)
declare f frais_avances; moi uuid := auth.uid();
begin
  if moi is null then raise exception 'Non connecté.'; end if;
  select * into f from frais_avances where id = p_id for update;
  if f.id is null or f.profil_id <> moi then raise exception 'Frais introuvable.'; end if;
  if f.statut in ('rembourse','refuse') then raise exception 'Ce frais est déjà réglé.'; end if;
  if f.justificatif is not null then raise exception 'Une pièce est déjà jointe à ce frais.'; end if;
  if p_chemin is null or char_length(p_chemin) > 300 or p_chemin !~ ('^' || moi::text || '/') or p_chemin ~ '\.\.' then
    raise exception 'La pièce doit être déposée dans votre dossier.'; end if;
  update frais_avances set justificatif = p_chemin, statut = case when statut = 'ticket_demande' then 'en_attente' else statut end
   where id = p_id;
  if f.depense_id is not null then
    begin
      update depenses set justificatif = p_chemin where id = f.depense_id and justificatif is null;
    exception when others then
      raise log 'joindre_justificatif : dépense % non mise à jour (%)', f.depense_id, sqlerrm;   -- exercice clos : la pièce reste sur le frais
    end;
  end if;
  perform notifier(array(select p.id from profils p where _place_argent(p.id) is not null and p.id <> moi),
                   'finances.frais', 'Un ticket est joint à un frais', null, '/admin#benevolat', 'frais-piece:' || p_id, 0::smallint, true);
end $$;

CREATE OR REPLACE FUNCTION public.finances_benevolat(p_du date DEFAULT NULL::date, p_au date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) deux_accords = _bo2_frais_double ; la dépense née du frais (accordée ou non)
declare ex record; du date; au date; m0 date := date_trunc('month', (now() at time zone 'Europe/Paris')::date)::date; total numeric;
begin
  if not voit_finances() then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  select * into ex from _bo_exercice();
  du := coalesce(p_du, ex.debut); au := coalesce(p_au, ex.fin);
  select round(coalesce(sum(_bo_valeur(minutes, le)), 0), 2) into total from temps_donne where statut in ('compte','valide') and not paye and le between du and au;
  return jsonb_build_object('du', du, 'au', au, 'exercice', ex.libelle, 'taux', _bo_taux_au(current_date),
    'minutes', (select coalesce(sum(minutes), 0) from temps_donne where statut in ('compte','valide') and not paye and le between du and au),
    'valeur', total,
    'personnes', (select count(distinct profil_id) from temps_donne where statut in ('compte','valide') and le between du and au),
    'dont_bureau', (select count(distinct t.profil_id) from temps_donne t join profils p on p.id = t.profil_id
                     where t.statut in ('compte','valide') and t.le between du and au and p.fonction_bureau is not null),
    'equipe', (select coalesce(jsonb_agg(z order by (z->>'minutes_exercice')::int desc), '[]') from (
        select jsonb_build_object('profil_id', t.profil_id, 'nom', nom_affiche(t.profil_id), 'fonction', coalesce(p.fonction_bureau,
                   (select m.fonction::text from pole_membres m where m.profil_id = t.profil_id order by (m.fonction::text = 'responsable') desc limit 1)),
                 'pole', coalesce(case when p.fonction_bureau is not null then 'Bureau' end,
                   (select po.nom from pole_membres m join poles po on po.id = m.pole_id where m.profil_id = t.profil_id limit 1)),
                 'minutes_mois', coalesce(sum(t.minutes) filter (where t.le >= m0 and t.statut in ('compte','valide')), 0),
                 'minutes_exercice', coalesce(sum(t.minutes) filter (where t.statut in ('compte','valide')), 0),
                 'valeur', round(coalesce(sum(_bo_valeur(t.minutes, t.le)) filter (where t.statut in ('compte','valide') and not t.paye), 0), 2),
                 'a_valider', count(*) filter (where t.statut = 'a_valider'),
                 'a_valider_ids', coalesce(jsonb_agg(t.id) filter (where t.statut = 'a_valider'), '[]')) z
          from temps_donne t join profils p on p.id = t.profil_id where t.le between du and au
         group by t.profil_id, p.fonction_bureau) y),
    'par_pole', (select coalesce(jsonb_agg(jsonb_build_object('pole', pole, 'minutes', m) order by m desc), '[]') from (
        select coalesce(case when p.fonction_bureau is not null then 'Bureau' end,
                        (select po.nom from pole_membres mm join poles po on po.id = mm.pole_id where mm.profil_id = t.profil_id limit 1), 'Autres') pole,
               sum(t.minutes) m
          from temps_donne t join profils p on p.id = t.profil_id where t.statut in ('compte','valide') and t.le between du and au group by 1) z),
    'comptes', jsonb_build_object('864', total, '875', total,
        'note', 'Contributions volontaires en nature, au pied du compte de résultat. Le résultat ne change pas. À trancher avec le trésorier avant le 31/12/2027 : en comptes 864 et 875, ou seulement en annexe.'),
    'frais', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'nom', nom_affiche(f.profil_id), 'profil_id', f.profil_id, 'le', f.le, 'montant', f.montant,
                       'libelle', f.libelle, 'justificatif', f.justificatif, 'statut', f.statut, 'nature', f.nature, 'pole_id', f.pole_id,
                       'demande_id', f.demande_id, 'depense_id', f.depense_id,
                       'deux_accords', coalesce(_bo2_frais_double(f.id), false),
                       'depense', (select jsonb_build_object('id', x.id, 'accordee', x.valide_le is not null, 'annulee', x.annule_le is not null) from depenses x where x.id = f.depense_id),
                       'premier_accord', case when f.accord1_par is not null then jsonb_build_object('id', f.accord1_par, 'prenom', _bo_prenom(f.accord1_par), 'le', f.accord1_le) end)
                       order by f.le), '[]')
                from frais_avances f where f.statut in ('en_attente','ticket_demande','valide')),
    'frais_a_rembourser', (select coalesce(sum(montant), 0) from frais_avances where statut in ('en_attente','ticket_demande','valide')),
    'methode', 'Temps déclaré par tranches, heures pointées et validées, forfaits pour les réponses écrites (' || _bo_reglage_int('bo_forfait_message_min', 5)
               || ' min) et les appels de la permanence (' || _bo_reglage_int('bo_forfait_appel_joint_min', 15) || ' min). Valorisé au SMIC horaire brut en vigueur à la date de l''action ('
               || (select string_agg(replace(to_char(taux_horaire, 'FM990.00'), '.', ',') || ' € depuis le ' || to_char(valable_du, 'DD/MM/YYYY'), ', ' order by valable_du) from valorisation_taux)
               || '). Les heures rémunérées et les frais ne sont jamais valorisés. Aucun reçu fiscal.');
end $function$;

-- Les dépenses nées d'un frais : la direction du pôle ne les lit pas en table (montant et personne = trésorerie et présidence)
drop policy if exists r_depenses on public.depenses;
create policy r_depenses on public.depenses for select
  using (voit_finances() or (saisi_par = auth.uid())
         or (dirige_le_pole(pole_id) and (not au_profit_famille) and (categorie <> 'aides') and coalesce(reference, '') not like 'frais:%'));

-- §2 rembourser aligné sur decider_sortie : à partir du seuil, deux accords (présidence ET trésorerie) --------------------
create table if not exists public.remboursements_attente (
  id uuid primary key default gen_random_uuid(),
  paiement_id uuid not null references public.paiements(id),
  montant numeric(8,2) not null check (montant > 0),
  moyen moyen_paiement not null,
  motif text not null check (char_length(motif) between 1 and 200),
  propose_par uuid references public.profils(id) on delete set null default auth.uid(),
  propose_le timestamptz not null default now(),
  accord_presidence uuid references public.profils(id) on delete set null,
  accord_presidence_le timestamptz,
  accord_tresorerie uuid references public.profils(id) on delete set null,
  accord_tresorerie_le timestamptz,
  statut text not null default 'a_decider' check (statut in ('a_decider','decide','refuse','annule')),
  motif_refus text check (char_length(motif_refus) <= 200),
  decide_le timestamptz,
  numero_recu text
);
create unique index if not exists remboursements_attente_un on public.remboursements_attente (paiement_id) where statut = 'a_decider';
alter table public.remboursements_attente enable row level security;
revoke all on public.remboursements_attente from public, anon, authenticated;
grant select on public.remboursements_attente to authenticated;
drop policy if exists r_remboursements_attente on public.remboursements_attente;
create policy r_remboursements_attente on public.remboursements_attente for select using (voit_finances() or propose_par = auth.uid());

CREATE OR REPLACE FUNCTION public._rembourser_faire(p_paiement uuid, p_motif text, p_montant numeric, p_moyen moyen_paiement)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) Le remboursement lui-même (corps de rembourser de fin1, sans le contrôle des droits) : appelé par rembourser (sous le
-- seuil) et par decider_sortie (genre « remboursement », au second accord). Outil interne, fermé aux comptes connectés.
declare o paiements; r paiements; deja numeric; total boolean; fin date; avant date;
begin
  select * into o from paiements where id = p_paiement;
  if o.id is null or o.sens <> 'encaissement' then raise exception 'Paiement introuvable'; end if;
  if coalesce(btrim(p_motif), '') = '' then raise exception 'Le motif est obligatoire.'; end if;
  select coalesce(sum(montant), 0) into deja from paiements where origine_id = o.id and sens = 'remboursement';
  if coalesce(p_montant, o.montant - deja) <= 0 or coalesce(p_montant, o.montant - deja) > o.montant - deja then
    raise exception 'Montant de remboursement invalide (reste remboursable : % €).', o.montant - deja;
  end if;
  total := coalesce(p_montant, o.montant - deja) = o.montant - deja;
  r := _nouveau_paiement(o.profil_id, o.payeur_nom, o.objet, coalesce(p_montant, o.montant - deja), coalesce(p_moyen, o.moyen),
                         p_motif, o.numero_recu, o.evenement_id, o.inscription_id, o.pole_id, 'remboursement', o.id);
  if o.inscription_id is not null and total then
    perform set_config('dk.systeme', '1', true);
    update inscriptions set paye_le = null, paye_note = 'Remboursé ' || r.numero_recu where id = o.inscription_id;
    perform set_config('dk.systeme', '0', true);
  end if;
  if total and o.profil_id is not null and o.objet in ('carte','cotisation_mensuelle','cotisation_senior') then
    perform set_config('dk.systeme', '1', true);
    if o.objet = 'carte' then
      select max(fin_carte((x.created_at at time zone 'Europe/Paris')::date)) into fin from paiements x
       where x.profil_id = o.profil_id and x.objet = 'carte' and x.sens = 'encaissement' and x.id <> o.id
         and x.montant > coalesce((select sum(y.montant) from paiements y where y.origine_id = x.id and y.sens = 'remboursement'), 0);
      avant := make_date(extract(year from fin_carte((o.created_at at time zone 'Europe/Paris')::date))::int - 1, 12, 31);
      fin := coalesce(fin, o.carte_valide_avant, case when o.created_at < now() - interval '1 day' then avant end);
      update profils set carte_valide_jusquau = case when fin is null then null else least(carte_valide_jusquau, fin) end,
             statut = case when statut <> 'active' then statut
                           when fin is null then 'sans_carte'::statut_carte
                           when least(carte_valide_jusquau, fin) < current_date then 'expiree'::statut_carte else statut end
       where id = o.profil_id;
    else
      update profils set cotisation_a_jour_jusquau = (cotisation_a_jour_jusquau - interval '1 month')::date
       where id = o.profil_id and cotisation_a_jour_jusquau is not null;
    end if;
    perform set_config('dk.systeme', '0', true);
  end if;
  return r.numero_recu;
end $function$;

create or replace function public.rembourser(p_paiement uuid, p_motif text, p_montant numeric default null, p_moyen moyen_paiement default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
-- (bo2) Les droits de fin1, inchangés (trésorerie et présidence ; direction du pôle pour ses activités ; qui a encaissé, le jour
-- même et avant le dépôt). Sous le seuil du double accord : remboursé tout de suite (reçu A-). À partir du seuil : la demande
-- attend deux accords, présidence ET trésorerie (decider_sortie('remboursement', …)) ; l'accord de qui propose compte pour sa
-- place ; la fonction renvoie alors « attente:<id> ».
declare o paiements; deja numeric; m numeric; pl text := _place_argent(auth.uid()); r uuid;
begin
  select * into o from paiements where id = p_paiement;
  if o.id is null or o.sens <> 'encaissement' then raise exception 'Paiement introuvable'; end if;
  if not (voit_finances()
          or (o.evenement_id is not null and peut_gerer_evenement(o.evenement_id) and dirige_le_pole(o.pole_id))
          or (est_tresorerie() and o.encaisse_par = auth.uid() and o.depose_en_banque_le is null
              and (o.created_at at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date)) then
    raise exception 'Réservé à la trésorerie';
  end if;
  if coalesce(btrim(p_motif), '') = '' then raise exception 'Le motif est obligatoire.'; end if;
  select coalesce(sum(montant), 0) into deja from paiements where origine_id = o.id and sens = 'remboursement';
  m := coalesce(p_montant, o.montant - deja);
  if m <= 0 or m > o.montant - deja then
    raise exception 'Montant de remboursement invalide (reste remboursable : % €).', o.montant - deja;
  end if;
  -- (vérif. finale) anti-découpage, comme pour les dépenses et les frais : on compte ce qui a déjà été rendu sur ce reçu
  -- (200 € rendus en 140 + 60 : le second attend deux accords)
  if m < _seuil_double_accord() and deja + m < _seuil_double_accord() then
    return _rembourser_faire(p_paiement, p_motif, p_montant, p_moyen);
  end if;
  if exists (select 1 from remboursements_attente where paiement_id = o.id and statut = 'a_decider') then
    raise exception 'Un remboursement de ce reçu attend déjà ses accords.'; end if;
  insert into remboursements_attente (paiement_id, montant, moyen, motif, propose_par,
                                      accord_presidence, accord_presidence_le, accord_tresorerie, accord_tresorerie_le)
  values (o.id, round(m, 2), coalesce(p_moyen, o.moyen), left(btrim(p_motif), 200), auth.uid(),
          case when pl = 'presidence' then auth.uid() end, case when pl = 'presidence' then now() end,
          case when pl = 'tresorerie' then auth.uid() end, case when pl = 'tresorerie' then now() end)
  returning id into r;
  perform notifier(array(select p.id from profils p where _place_argent(p.id) is not null and p.id <> auth.uid()
                           and _place_argent(p.id) is distinct from pl),
    'carnet.depense_decision', 'Un remboursement attend votre accord',
    o.numero_recu || ' : ' || to_char(round(m, 2), 'FM999999990.00') || ' € (deux accords)',
    '/admin#finances/registre', 'remboursement-decision:' || r, 1::smallint, false);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'remboursement_propose', 'paiements', o.id::text, jsonb_build_object('place', pl));
  return 'attente:' || r;
end $$;

CREATE OR REPLACE FUNCTION public.decider_sortie(p_genre text, p_id uuid, p_accord boolean, p_motif text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) genre « remboursement » (remboursement d'un reçu à partir du seuil : toujours deux accords).
-- (fin1) Règle unique : présidence + trésorière ; l'accord de celui qui propose compte pour son rôle ; personne ne donne les
-- deux ; une petite dépense sans famille : un seul accord, jamais celui de la personne qui l'a saisie.
declare moi uuid := auth.uid(); pl text := _place_argent(auth.uid());
        prop uuid; ap uuid; tr uuid; attente boolean; dbl boolean; res text; manque text;
        v_motif text := nullif(left(btrim(coalesce(p_motif, '')), 200), '');
        dep depenses; cs cagnotte_sorties; dm deuil_mouvements; rb remboursements_attente; v_num text;
begin
  if moi is null or pl is null then raise exception 'La décision revient à la présidence et à la trésorerie.'; end if;
  if p_genre = 'depense' then
    select * into dep from depenses where id = p_id for update;
    if dep.id is null then raise exception 'Dépense introuvable.'; end if;
    prop := dep.saisi_par; ap := dep.accord_presidence; tr := dep.accord_tresorerie; dbl := dep.double_accord;
    attente := dep.valide_le is null and dep.annule_le is null;
  elsif p_genre = 'cagnotte' then
    select * into cs from cagnotte_sorties where id = p_id for update;
    if cs.id is null then raise exception 'Sortie introuvable.'; end if;
    prop := cs.demande_par; ap := cs.president_par; tr := cs.tresorier_par; dbl := true; attente := cs.statut = 'a_valider';
  elsif p_genre = 'deuil' then
    select * into dm from deuil_mouvements where id = p_id for update;
    if dm.id is null then raise exception 'Rien à décider ici.'; end if;
    prop := dm.saisi_par; ap := dm.accord_presidence; tr := dm.accord_tresorerie; dbl := dm.double_accord; attente := dm.statut = 'a_decider';
  elsif p_genre = 'remboursement' then
    select * into rb from remboursements_attente where id = p_id for update;
    if rb.id is null then raise exception 'Remboursement introuvable.'; end if;
    prop := rb.propose_par; ap := rb.accord_presidence; tr := rb.accord_tresorerie; dbl := true; attente := rb.statut = 'a_decider';
  else
    raise exception 'Genre inconnu : dépense, cagnotte, deuil ou remboursement.';
  end if;
  if not attente then raise exception 'Rien à décider ici : la sortie est déjà décidée, refusée ou annulée.'; end if;

  if not coalesce(p_accord, false) then
    if p_genre = 'remboursement' then
      -- (bo2) qui l'a proposé le retire ; une autre personne le refuse
      update remboursements_attente set statut = case when prop = moi then 'annule' else 'refuse' end,
             motif_refus = coalesce(v_motif, case when prop = moi then 'Retiré' else 'Refusé' end), decide_le = now() where id = p_id;
    elsif prop = moi then raise exception 'Vous avez proposé cette sortie : pour la retirer, annulez-la.';
    elsif p_genre = 'depense' then
      update depenses set annule_le = now(), motif_annulation = coalesce(v_motif, 'Refusée') where id = p_id;
    elsif p_genre = 'cagnotte' then
      update cagnotte_sorties set statut = 'refusee', refus_motif = coalesce(v_motif, 'Refusée') where id = p_id;
    else
      update deuil_mouvements set statut = 'refuse', motif_refus = coalesce(v_motif, 'Refusé'), decide_le = now() where id = p_id;
    end if;
    res := 'refuse';
  else
    if moi in (ap, tr) then
      raise exception 'Votre accord est déjà noté. Il manque celui de %.', case when ap is null then 'la présidence' else 'la trésorière' end; end if;
    if not dbl then
      if prop = moi then raise exception 'Vous avez saisi cette %: une autre personne (trésorière ou présidence) doit l’accorder.',
                                case when p_genre = 'depense' then 'dépense ' else 'sortie ' end; end if;
      if p_genre = 'depense' then
        update depenses set valide_le = now(), valide_par = moi,
               accord_presidence = case when pl = 'presidence' and accord_presidence is null then moi else accord_presidence end,
               accord_presidence_le = case when pl = 'presidence' and accord_presidence is null then now() else accord_presidence_le end,
               accord_tresorerie = case when pl = 'tresorerie' and accord_tresorerie is null then moi else accord_tresorerie end,
               accord_tresorerie_le = case when pl = 'tresorerie' and accord_tresorerie is null then now() else accord_tresorerie_le end
         where id = p_id;
      else
        -- (vérif.) caisse de deuil, petite sortie sans famille : un accord, d'une autre personne que celle qui l'a notée
        update deuil_mouvements set accord_presidence = case when pl = 'presidence' then moi end,
               accord_tresorerie = case when pl = 'tresorerie' then moi end, statut = 'decide', decide_le = now()
         where id = p_id;
      end if;
      res := 'decide';
    else
      if pl = 'presidence' then
        if ap is not null then raise exception 'La présidence a déjà donné son accord : il manque celui de la trésorière.'; end if;
        ap := moi;
      else
        if tr is not null then raise exception 'La trésorerie a déjà donné son accord : il manque celui de la présidence.'; end if;
        tr := moi;
      end if;
      res := case when ap is not null and tr is not null then 'decide' when ap is null then 'en_attente_presidence' else 'en_attente_tresorerie' end;
      if p_genre = 'depense' then
        update depenses set accord_presidence = ap, accord_tresorerie = tr,
               accord_presidence_le = case when accord_presidence is null and ap is not null then now() else accord_presidence_le end,
               accord_tresorerie_le = case when accord_tresorerie is null and tr is not null then now() else accord_tresorerie_le end,
               valide_le = case when res = 'decide' then now() end, valide_par = case when res = 'decide' then moi end
         where id = p_id;
      elsif p_genre = 'cagnotte' then
        update cagnotte_sorties set president_par = ap, tresorier_par = tr,
               president_le = case when president_par is null and ap is not null then now() else president_le end,
               tresorier_le = case when tresorier_par is null and tr is not null then now() else tresorier_le end,
               statut = case when res = 'decide' then 'validee' else statut end
         where id = p_id;
      elsif p_genre = 'remboursement' then
        update remboursements_attente set accord_presidence = ap, accord_tresorerie = tr,
               accord_presidence_le = case when accord_presidence is null and ap is not null then now() else accord_presidence_le end,
               accord_tresorerie_le = case when accord_tresorerie is null and tr is not null then now() else accord_tresorerie_le end,
               statut = case when res = 'decide' then 'decide' else statut end, decide_le = case when res = 'decide' then now() end
         where id = p_id;
        if res = 'decide' then
          v_num := _rembourser_faire(rb.paiement_id, rb.motif, rb.montant, rb.moyen);
          update remboursements_attente set numero_recu = v_num where id = p_id;
          perform notifier(array[rb.propose_par], 'carnet.depense_decision', 'Remboursement accordé', 'Reçu ' || v_num || '.',
                           '/admin#finances/registre', 'remboursement-fait:' || p_id, 1::smallint, false);
        end if;
      else
        update deuil_mouvements set accord_presidence = ap, accord_tresorerie = tr,
               statut = case when res = 'decide' then 'decide' else statut end, decide_le = case when res = 'decide' then now() end
         where id = p_id;
      end if;
    end if;
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (moi, nom_affiche(moi), case when res = 'refuse' then 'refus_sortie' else 'accord_sortie' end, 'sortie_argent', p_id::text,
          jsonb_build_object('genre', p_genre, 'place', pl, 'resultat', res));
  return res;
end $function$;

-- Les remboursements qui attendent (trésorerie et présidence ; qui l'a proposé voit le sien)
create or replace function public.remboursements_en_attente()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  -- (bo2)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'paiement_id', r.paiement_id, 'numero_recu', p.numero_recu, 'objet', p.objet,
           'montant', r.montant, 'moyen', r.moyen, 'motif', r.motif, 'propose_par', _bo_prenom(r.propose_par), 'propose_le', r.propose_le,
           'accord_presidence', r.accord_presidence is not null, 'accord_tresorerie', r.accord_tresorerie is not null,
           'a_moi', _place_argent(auth.uid()) is not null and auth.uid() is distinct from r.accord_presidence
                    and auth.uid() is distinct from r.accord_tresorerie
                    and ((_place_argent(auth.uid()) = 'presidence' and r.accord_presidence is null)
                      or (_place_argent(auth.uid()) = 'tresorerie' and r.accord_tresorerie is null)))
           order by r.propose_le), '[]')
    from remboursements_attente r join paiements p on p.id = r.paiement_id
   where r.statut = 'a_decider' and (voit_finances() or r.propose_par = auth.uid()) $$;

-- §3 famille_bloquee : la date d'activation d'une aide -------------------------------------------------------------------------
alter table public.accompagnement add column if not exists active_le timestamptz;
update public.accompagnement set active_le = cree_le where active_le is null and etat in ('a_faire','fait');
create or replace function public._bo2_trg_activation() returns trigger
language plpgsql set search_path = public, pg_temp as $$
-- (bo2) une aide qui passe à « à faire » (plan validé, « si besoin » activé) prend la date du jour
begin
  if tg_op = 'INSERT' then
    if new.etat in ('a_faire','fait') then new.active_le := coalesce(new.active_le, new.cree_le, now()); end if;
  elsif new.etat = 'a_faire' and old.etat in ('propose','si_besoin') then
    new.active_le := now();
  end if;
  return new;
end $$;
drop trigger if exists bo2_activation on public.accompagnement;
create trigger bo2_activation before insert or update of etat on public.accompagnement for each row execute function public._bo2_trg_activation();

CREATE OR REPLACE FUNCTION public.prochaine_chose(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) famille_bloquee : une aide compte à partir de son activation (active_le), pas de sa création
declare d demandes; niv text; r regles_prochaine_chose; ok boolean; vals jsonb; cible uuid; ech timestamptz;
        contact boolean; n_propose int; dernier_equipe timestamptz; msg_famille timestamptz; prefere boolean; appel_ok boolean;
        bloq demarches_famille; pt accompagnement; avance demarches_famille; due accompagnement; rel accompagnement; proch accompagnement;
        tout_regle boolean; orga text; prenom text; compte jsonb; c_est text; c_mot text; ret jsonb;
begin
  select * into d from demandes where id = p_demande;
  niv := niveau_demande(p_demande);
  if d.id is null or niv not in ('complet','supervision','resume') then raise exception 'Demande introuvable.'; end if;
  prenom := coalesce(_bo_prenom(d.auteur_id), 'la famille');
  compte := _bo_compte(p_demande);
  ret := jsonb_build_object('demande_id', d.id, 'numero', d.numero, 'etat', _bo_etat(d), 'etat_mot', _bo_etat_mot(d),
           'suivie_par', case when d.referent_id is not null then jsonb_build_object('id', d.referent_id, 'prenom', _bo_prenom(d.referent_id)) end,
           'urgent', coalesce(d.urgente, false) or _est_deuil(d), 'deuil', _est_deuil(d),
           'elle_doit', case when niv = 'complet' then compte->'elle_doit' else (compte->'elle_doit') - 'bloquee' end, 'nous_devons', compte->'nous_devons');
  if d.statut in ('resolue','close') then
    return ret || jsonb_build_object('regle', 'terminee', 'titre', 'Demande terminée', 'raison', null, 'bouton', 'Voir le bilan',
                                     'type', 'expliquer', 'c_est_a', null, 'c_est_a_mot', null);
  end if;

  contact := d.premiere_reponse_le is not null or exists (select 1 from points_suivi where demande_id = d.id and resultat = 'jointe');
  select count(*) into n_propose from accompagnement where demande_id = d.id and etat = 'propose';
  select greatest(d.created_at, (select max(le) from points_suivi where demande_id = d.id),
                  (select max(m.created_at) from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false)
                     and m.auteur_id is distinct from d.auteur_id)) into dernier_equipe;
  select max(m.created_at) into msg_famille from demande_messages m
   where m.demande_id = d.id and m.auteur_id = d.auteur_id and not coalesce(m.interne, false);
  prefere := d.canal_prefere = 'appel' or exists (select 1 from demande_messages m where m.demande_id = d.id and m.auteur_id = d.auteur_id
                                                   and not coalesce(m.interne, false) and m.contenu ~* '^(Appelez-moi plutôt|Je n’ai pas compris)');
  appel_ok := exists (select 1 from points_suivi where demande_id = d.id and resultat = 'jointe');
  select x.* into bloq from demarches_famille x where x.demande_id = d.id and x.etat = 'bloque' and x.annule_le is null
     and not exists (select 1 from accompagnement a where a.demande_id = d.id and a.besoin_id = x.besoin_id and a.etat = 'a_faire'
                       and a.type in ('expliquer','orienter','relais','mobiliser') and coalesce(a.active_le, a.cree_le) >= coalesce(x.coche_le, x.cree_le))
   order by x.coche_le nulls last limit 1;
  select a.* into pt from accompagnement a where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire'
     and a.echeance <= _bo_fin_du_jour() order by a.echeance limit 1;
  select x.* into avance from demarches_famille x where x.demande_id = d.id and x.coche_source = 'famille' and x.etat in ('fait','en_cours')
     and x.annule_le is null and x.coche_le > coalesce(dernier_equipe, d.created_at) order by x.coche_le desc limit 1;
  select a.* into due from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type not in ('point_suivi','relais')
     and a.echeance <= _bo_fin_du_jour() order by a.echeance limit 1;
  select a.* into rel from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire'
     and a.relais_statut in ('envoye','accepte') order by a.echeance limit 1;
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.type <> 'relais'
     and a.echeance > _bo_fin_du_jour() order by a.echeance limit 1;
  tout_regle := exists (select 1 from demande_besoins where demande_id = d.id)
                and not exists (select 1 from demande_besoins where demande_id = d.id and etat in ('a_traiter','en_cours'));
  if proch.id is not null and proch.type = 'point_suivi' then
    select coalesce(s.nom, 'un service') into orga from accompagnement o left join services_exterieurs s on s.id = o.service_id
     where o.demande_id = d.id and o.type = 'orienter' and o.etat = 'fait' and o.besoin_id is not distinct from proch.besoin_id
       and o.retour_prevu_le = (proch.echeance at time zone 'Europe/Paris')::date limit 1;
  end if;

  for r in select * from regles_prochaine_chose where actif order by ordre loop
    vals := jsonb_build_object('prenom', prenom); cible := null; ech := null;
    ok := case r.code
      when 'urgence_sans_contact' then (coalesce(d.urgente, false) or _est_deuil(d)) and not contact
      when 'sans_referent' then d.referent_id is null
      when 'plan_a_valider' then n_propose > 0
      when 'famille_a_repondu' then msg_famille is not null and msg_famille > coalesce(dernier_equipe, d.created_at) and contact
      when 'prefere_appel' then prefere and not appel_ok
      when 'premiere_reponse' then d.premiere_reponse_le is null
           and (case when coalesce(d.urgente, false) or _est_deuil(d) then d.created_at + make_interval(hours => _bo_objectif_h(d))
                     else _ajouter_heures_ouvrees(d.created_at, _bo_objectif_h(d)) end) < now()
      when 'famille_bloquee' then bloq.id is not null
      when 'point_du_jour' then pt.id is not null
      when 'famille_a_avance' then avance.id is not null
      when 'tache_due' then due.id is not null
      when 'tout_regle' then tout_regle
      when 'attente_relais' then rel.id is not null and proch.id is null
      when 'attente_organisme' then orga is not null
      when 'tache_a_venir' then proch.id is not null and proch.type <> 'point_suivi'
      when 'attente_famille' then proch.id is not null and proch.type = 'point_suivi'
      when 'sans_date' then true
      else false end;
    continue when not coalesce(ok, false);
    case r.code
      when 'famille_a_repondu' then vals := vals || jsonb_build_object('quand', _bo_quand(msg_famille));
      when 'premiere_reponse' then vals := vals || jsonb_build_object('quand', _bo_quand(d.created_at));
      when 'plan_a_valider' then vals := vals || jsonb_build_object('n', n_propose);
      when 'famille_bloquee' then vals := vals || jsonb_build_object('libelle', coalesce(bloq.libelle_famille, bloq.libelle), 'quand', _bo_quand(bloq.coche_le));
           cible := bloq.id;
      when 'point_du_jour' then vals := vals || jsonb_build_object('creneau', case when pt.echeance < now() - interval '1 day' then '(en retard)'
                                       else coalesce(pt.creneau, _bo_quand(pt.echeance)) end, 'question', coalesce(pt.question, pt.libelle));
           cible := pt.id; ech := pt.echeance;
      when 'famille_a_avance' then vals := vals || jsonb_build_object('libelle', coalesce(avance.libelle_famille, avance.libelle), 'quand', _bo_quand(avance.coche_le));
           cible := avance.id;
      when 'tache_due' then vals := vals || jsonb_build_object('libelle', due.libelle, 'quand', _bo_quand(due.echeance)); cible := due.id; ech := due.echeance;
      when 'attente_relais' then vals := vals || jsonb_build_object('pole', coalesce((select nom from poles where id = rel.pole_relais), rel.pole_relais),
                                   'quand', 'd''ici ' || coalesce(_bo_jour_mots(rel.echeance), 'quelques jours')); cible := rel.id; ech := rel.echeance;
      when 'attente_organisme' then vals := vals || jsonb_build_object('libelle', orga, 'quand', 'le ' || _bo_jour_mots(proch.echeance)); cible := proch.id; ech := proch.echeance;
      when 'tache_a_venir' then vals := vals || jsonb_build_object('libelle', proch.libelle, 'quand', 'le ' || _bo_jour_mots(proch.echeance));
           cible := proch.id; ech := proch.echeance;
      when 'attente_famille' then vals := vals || jsonb_build_object('quand', 'le ' || _bo_jour_mots(proch.echeance), 'question', coalesce(proch.question, proch.libelle));
           cible := proch.id; ech := proch.echeance;
      else null;
    end case;
    -- vérification du 28/12 : en lecture restreinte (bureau, gouvernement), ni le détail des démarches ni ce que l'équipe a écrit
    if niv <> 'complet' then
      vals := vals || jsonb_build_object('libelle', case when r.code in ('famille_bloquee','famille_a_avance') then 'une étape de la famille' else vals->>'libelle' end,
                                         'question', null);
    end if;
    c_est := r.c_est_a;
    c_mot := case c_est when 'nous' then 'nous' || coalesce(', ' || _bo_quand(coalesce(ech, now())), '')
                        when 'famille' then 'la famille'
                        when 'pole' then 'le pôle ' || coalesce((select nom from poles where id = rel.pole_relais), '')
                        when 'organisme' then coalesce(orga, 'un service') end;
    return ret || jsonb_build_object('regle', r.code, 'titre', _bo_gabarit(r.titre, vals), 'raison', case when niv = 'complet' then nullif(_bo_gabarit(r.raison, vals), '') end,
                    'bouton', _bo_gabarit(r.bouton, vals), 'type', case when r.code = 'tache_due' then
                       case due.type when 'orienter' then 'orienter' when 'mobiliser' then 'mobiliser' when 'rdv' then 'rdv' else 'expliquer' end else r.type end,
                    'c_est_a', c_est, 'c_est_a_mot', c_mot, 'cible_id', cible, 'echeance', ech,
                    'en_retard_jours', case when ech is not null and ech < now() - interval '1 day'
                                            then ((now() at time zone 'Europe/Paris')::date - (ech at time zone 'Europe/Paris')::date) end);
  end loop;
  return ret || jsonb_build_object('regle', 'sans_date', 'titre', 'Fixer le prochain point', 'bouton', 'Fixer un point', 'type', 'point_suivi',
                                   'c_est_a', 'nous', 'c_est_a_mot', 'nous');
end $function$;

-- §4 Le guide mariage : la phrase dit de qui est le mariage ---------------------------------------------------------------------
update public.phrases_famille set phrase = 'le mariage' where guide_cle = 'famille:mariage' and option = '__objet__' and phrase = 'votre mariage';

create or replace function public._bo2_de(p_mot text) returns text
language sql immutable set search_path = public, pg_temp as $$
  -- (bo2) « de Moussa », « d'Awa », « d'Hélène »
  select case when p_mot ~* '^[aeiouyhàâäéèêëîïôöùûü]' then 'd''' else 'de ' end || p_mot $$;

create or replace function public._bo2_objet(p_demande uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (bo2) L'objet de la demande, pour les messages. Mariage : « le mariage de Moussa » si la demande est pour une personne de la
-- famille ; « le mariage de votre fils » / « de votre fille » si la famille l'a écrit ; sinon « le mariage » (jamais « votre
-- mariage » d'office : c'est souvent le mariage d'un enfant).
declare d demandes; g text; o text; pr text; t text;
begin
  select * into d from demandes where id = p_demande;
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  o := coalesce((select phrase from phrases_famille where guide_cle = g and option = '__objet__'), 'votre demande');
  if g = 'famille:mariage' then
    if d.pour_personne_id is not null then
      select initcap(split_part(btrim(coalesce(x.prenom, '')), ' ', 1)) into pr from personnes x where x.id = d.pour_personne_id;
      if nullif(pr, '') is not null then return 'le mariage ' || _bo2_de(pr); end if;
    end if;
    t := lower(coalesce(d.objet, '') || ' ' || coalesce(d.description, ''));
    if t ~ '\m(mon|notre) fils\M' and t !~ '\m(ma|notre) fille\M' then return 'le mariage de votre fils'; end if;
    if t ~ '\m(ma|notre) fille\M' and t !~ '\m(mon|notre) fils\M' then return 'le mariage de votre fille'; end if;
    return 'le mariage';
  end if;
  return o;
end $$;

CREATE OR REPLACE FUNCTION public._bo_variables(p_demande uuid, p_options jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) objet = _bo2_objet() (« le mariage de Moussa », « de votre fils », sinon « le mariage »)
declare d demandes; pr profils; g text; v jsonb; proch accompagnement; nf text; vf text; vf1 text; s services_exterieurs; dernier timestamptz;
        rel accompagnement; appel_le timestamptz; ou text;
begin
  select * into d from demandes where id = p_demande;
  select * into pr from profils where id = d.auteur_id;
  select cle into g from guides where service_id = d.service_id and motif = d.motif limit 1;
  select a.* into proch from accompagnement a where a.demande_id = d.id and a.type = 'point_suivi' and a.etat = 'a_faire' order by a.echeance limit 1;
  -- « De notre côté » : je vous envoie le guide, les fiches, les pistes ; puis ce que font les pôles et la maison (3 au plus)
  select concat_ws(', et ',
           'je vous envoie ' || string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', ') filter (where z.t in ('expliquer','orienter')),
           string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', ') filter (where z.t not in ('expliquer','orienter')))
    into nf from (
    select coalesce(a.libelle_famille, a.libelle) l, a.type t from accompagnement a
     where a.demande_id = d.id and a.etat = 'a_faire' and a.visible_famille and a.type <> 'point_suivi'
     order by (a.type in ('expliquer','orienter')) desc, a.echeance nulls last limit 3) z;
  nf := nullif(nf, '');
  select string_agg(lower(left(z.l, 1)) || substr(z.l, 2), ', '), min(z.l) filter (where z.r = 1) into vf, vf1 from (
    select coalesce(x.libelle_famille, x.libelle) l, row_number() over (order by b.ordre, x.ordre) r from demarches_famille x join demande_besoins b on b.id = x.besoin_id
     where x.demande_id = d.id and x.visible_famille and x.annule_le is null and x.etat in ('a_faire','en_cours','bloque') order by b.ordre, x.ordre limit 3) z;
  if nullif(p_options->>'service_id', '') is not null then
    select * into s from services_exterieurs where id::text = p_options->>'service_id' and actif;
  end if;
  select a.* into rel from accompagnement a where a.demande_id = d.id and a.type = 'relais' and a.etat = 'a_faire' order by a.cree_le desc limit 1;
  select max(le) into appel_le from points_suivi where demande_id = d.id and resultat = 'jointe';
  select greatest(max(m.created_at), (select max(le) from points_suivi where demande_id = d.id and resultat = 'jointe')) into dernier
    from demande_messages m where m.demande_id = d.id and not coalesce(m.interne, false);
  ou := case when proch.creneau is not null then proch.creneau
             when proch.echeance is null then null
             when extract(hour from proch.echeance at time zone 'Europe/Paris') >= 16 then 'en fin d''après-midi'
             when extract(hour from proch.echeance at time zone 'Europe/Paris') < 12 then 'dans la matinée'
             else 'en début d''après-midi' end;
  v := jsonb_build_object(
    -- forme d'adresse : le prénom ; dès 60 ans, le référent choisit (« Madame » ou « Monsieur » + nom) : jamais « Tonton » ni « Tata » par l'outil
    'appel', case when pr.date_naissance is not null and pr.date_naissance <= current_date - interval '60 years' then null else _bo_prenom(d.auteur_id) end,
    'referent', coalesce(_bo_prenom(coalesce(d.referent_id, auth.uid())), null),
    'pole', (select replace(split_part(nom, ' ', 1), ',', '') from poles where id = d.pole_id),
    'objet', _bo2_objet(p_demande),
    'ouverture', (select phrase from phrases_famille where guide_cle = g and option = '__ouverture__'),
    'dit', _bo_dit(p_demande),
    'dit_court', lower(left(regexp_replace(_bo_dit(p_demande), '^Vous nous avez écrit pour ', ''), 1)) || substr(regexp_replace(regexp_replace(_bo_dit(p_demande), '^Vous nous avez écrit pour ', ''), '\.$', ''), 2),
    'nous_faisons', nf, 'vous_faites', vf, 'vous_faites_1', lower(left(vf1, 1)) || substr(vf1, 2),
    'prochain_contact', case when proch.echeance is not null then 'le ' || _bo_jour_mots(proch.echeance) || coalesce(', ' || ou, '') end,
    'jour_appel', case when appel_le is null then null when (appel_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date
                       then 'ce ' || case when extract(hour from appel_le at time zone 'Europe/Paris') >= 18 then 'soir' else 'jour' end
                       else _bo_jour_mots(appel_le) end,
    'service', s.nom, 'service_adresse', s.adresse, 'service_horaires', s.horaires,
    'service_tel', case when s.telephone is not null then 'Téléphone : ' || s.telephone || '.' end,
    'a_emporter', case when cardinality(s.a_apporter) > 0 then array_to_string(s.a_apporter[1:4], ', ') end,
    'autre_pole', (select replace(split_part(nom, ' ', 1), ',', '') from poles where id = rel.pole_relais),
    'objet_relais', (select lower(left(coalesce(b.libelle_famille, b.libelle), 1)) || substr(coalesce(b.libelle_famille, b.libelle), 2)
                       from demande_besoins b where b.id = rel.besoin_id),
    'date_relais', case when rel.echeance is not null then 'le ' || _bo_jour_mots(rel.echeance) end,
    'ce_que_je_garde', 'tout le reste',
    'reste', case when vf1 is null then 'Vous n''avez plus rien à faire.' else 'Il vous reste seulement : ' || lower(left(vf1, 1)) || substr(vf1, 2) || '.' end,
    'date_dernier_echange', _bo_date_mots((coalesce(dernier, d.created_at) at time zone 'Europe/Paris')::date),
    'responsable_pole', (select _bo_prenom(m.profil_id) from pole_membres m where m.pole_id = d.pole_id and m.fonction = 'responsable' limit 1));
  -- ce que la personne qui envoie a choisi ou écrit (document, résultat, raison…) l'emporte
  return v || coalesce(p_options - 'service_id', '{}');
end $function$;

-- §5 Lecture restreinte : le nom du pôle relayé ; l'avocate pour le relais nominatif -------------------------------------------
CREATE OR REPLACE FUNCTION public._bo_acc_json(a accompagnement, p_niveau text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_strip_nulls(case when p_niveau = 'complet' then jsonb_build_object(
      'id', a.id, 'besoin_id', a.besoin_id, 'type', a.type, 'libelle', a.libelle, 'detail', a.detail, 'libelle_famille', a.libelle_famille,
      'visible_famille', a.visible_famille, 'etat', a.etat, 'condition', a.condition,
      'responsable', case when a.responsable_id is not null then jsonb_build_object('id', a.responsable_id, 'prenom', _bo_prenom(a.responsable_id)) end,
      'echeance', a.echeance, 'creneau', a.creneau, 'question', a.question, 'fiche_cle', a.fiche_cle,
      'service', (select jsonb_build_object('id', s.id, 'nom', s.nom) from services_exterieurs s where s.id = a.service_id),
      'niveau_orientation', a.niveau_orientation, 'retour_prevu_le', a.retour_prevu_le,
      'pole_relais', a.pole_relais, 'pole_relais_nom', (select nom from poles where id = a.pole_relais), 'relais_statut', a.relais_statut,
      'relais_reponse', a.relais_reponse, 'relais_motif', a.relais_motif, 'lieu', a.lieu, 'rdv_le', a.rdv_le,
      'exceptionnel_motif', a.exceptionnel_motif, 'personnes', a.personnes, 'duree_min', a.duree_min, 'resultat', a.resultat,
      'compte_rendu', a.compte_rendu, 'fait_le', a.fait_le, 'fait_par', _bo_prenom(a.fait_par), 'proposee', a.proposee,
      'en_retard', a.etat = 'a_faire' and a.echeance < now() and a.type <> 'relais')
    else jsonb_build_object('id', a.id, 'besoin_id', a.besoin_id, 'type', a.type, 'libelle', a.libelle, 'etat', a.etat,
      'responsable', case when a.responsable_id is not null then jsonb_build_object('id', a.responsable_id, 'prenom', _bo_prenom(a.responsable_id)) end,
      'echeance', a.echeance, 'pole_relais', a.pole_relais, 'pole_relais_nom', (select nom from poles where id = a.pole_relais) /* (bo2) */,
      'relais_statut', a.relais_statut, 'fait_le', a.fait_le) end) $function$;

create or replace function public.avocate_relais()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (bo2) Pour proposer un relais nominatif à l'avocate : son nom, son rôle, et si elle a un compte (sinon le relais va au pôle
-- Juridique). Rien d'autre : ni présentation, ni photo, ni coordonnées.
declare a avocate_reglage;
begin
  if auth.uid() is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  select * into a from avocate_reglage limit 1;
  if a.id is null then return null; end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'profil_id', case when a.profil_id is not null and _profil_actif(a.profil_id) then a.profil_id end,
    'prenom', nullif(btrim(coalesce(a.prenom, '')), ''),
    'nom', btrim(coalesce('Maître ' || nullif(btrim(coalesce(a.nom_exercice, '')), ''), coalesce(a.prenom, ''))),
    'role', 'Avocate de la maison, pôle Juridique',
    'pole', 'juridique',
    'a_un_compte', a.profil_id is not null and _profil_actif(a.profil_id)));
end $$;

-- §6 La nuit : entre 21 h et 8 h, hors deuil et urgence, le message relu attend 8 h (règle L3) ---------------------------------
create table if not exists public.reponses_differees (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references public.demandes(id) on delete cascade,
  contenu text not null check (char_length(contenu) between 10 and 4000),
  modele text,
  faire uuid[] not null default '{}',
  auteur_id uuid references public.profils(id) on delete set null,
  cree_le timestamptz not null default now(),
  part_le timestamptz not null,
  envoye_le timestamptz,
  message_id uuid,
  annule_le timestamptz,
  erreur text
);
create index if not exists reponses_differees_attente on public.reponses_differees (part_le) where envoye_le is null and annule_le is null;
alter table public.reponses_differees enable row level security;
revoke all on public.reponses_differees from public, anon, authenticated;
grant select on public.reponses_differees to authenticated;
drop policy if exists r_reponses_differees on public.reponses_differees;
create policy r_reponses_differees on public.reponses_differees for select using (lit_echanges_demande(demande_id));

-- 8 h (heure de Paris) le prochain matin
create or replace function public._bo2_huit_heures(p timestamptz) returns timestamptz
language sql stable set search_path = public, pg_temp as $$
  -- (bo2)
  select (((((p at time zone 'Europe/Paris') - interval '8 hours')::date + 1)::timestamp + interval '8 hours') at time zone 'Europe/Paris') $$;

CREATE OR REPLACE FUNCTION public.envoyer_reponse(p_demande uuid, p_texte text, p_modele text DEFAULT NULL::text, p_faire uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) entre 21 h et 8 h (hors deuil et urgence), le message relu attend 8 h dans reponses_differees (règle L3)
declare d demandes; v uuid; a uuid; part timestamptz;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if p_texte is null or char_length(btrim(p_texte)) < 10 then raise exception 'Le message est vide.'; end if;
  if char_length(p_texte) > 4000 then raise exception 'Le message est trop long.'; end if;
  if p_texte ~ '\[[^\]]*\]' then raise exception 'Il reste un [à compléter] dans votre message.'; end if;
  perform _bo_garde_texte(p_texte);
  if _bo_nuit(now()) and not (_est_deuil(d) or coalesce(d.urgente, false)) then
    -- les mêmes gardes que le message, tout de suite (rien ne doit être refusé à 8 h, quand personne ne relit)
    if _numero_sensible(p_texte) then
      raise exception using message = 'Ce message contient ce qui ressemble à un numéro de compte bancaire ou de sécurité sociale. La maison ne les demande jamais : retirez-le avant d''envoyer.', hint = 'dk_message_interdit';
    end if;
    if _message_interdit(p_texte) then
      raise exception using message = 'Ce message parle d''un document ou d''une information que la maison ne demande jamais (RIB, coordonnées bancaires, sécurité sociale, titre de séjour, nationalité, religion, mot de passe). Reformulez sans le citer.', hint = 'dk_message_interdit';
    end if;
    part := _bo2_huit_heures(now());
    insert into reponses_differees (demande_id, contenu, modele, faire, auteur_id, part_le)
    values (p_demande, btrim(p_texte), p_modele, coalesce(p_faire, '{}'), auth.uid(), part) returning id into v;
    perform _bo_noter(p_demande, 'message_envoye', 'differe:' || v, 'Message relu : il part à 8 h', false, v);
    return v;
  end if;
  insert into demande_messages (demande_id, contenu, interne) values (p_demande, btrim(p_texte), false) returning id into v;
  perform _bo_premiere_reponse(p_demande);
  -- « En même temps » : le guide, les fiches, les pistes envoyées passent à « Envoyé » (visibles dans son espace)
  foreach a in array coalesce(p_faire, '{}') loop
    if exists (select 1 from accompagnement where id = a and demande_id = p_demande and etat = 'a_faire' and type in ('expliquer','orienter')) then
      perform faire_accompagnement(a, jsonb_build_object('resultat', 'fait'));
    end if;
  end loop;
  return v;
end $function$;

-- Envoyer à 8 h ce qui attendait (tâche planifiée ; aussi appelable par le bureau pour rattraper). Le message part au nom de qui
-- l'a relu, par le même chemin que de jour (journal, temps compté, notification de la famille, « En même temps »).
create or replace function public.envoyer_reponses_differees(p_maintenant timestamptz default now())
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
-- (bo2)
declare r reponses_differees; v uuid; a uuid; n int := 0; claims text := current_setting('request.jwt.claims', true);
        sub text := current_setting('request.jwt.claim.sub', true);
begin
  if auth.uid() is not null and not (est_gouvernement() or est_direction_bureau() or est_secretariat()) then
    raise exception 'Réservé au bureau.'; end if;
  -- (vérif. finale) une personne connectée rattrape à l'heure réelle : elle n'avance jamais l'horloge (sinon envoi en pleine nuit)
  if auth.uid() is not null then p_maintenant := now(); end if;
  if _bo_nuit(p_maintenant) then return 0; end if;
  for r in select * from reponses_differees where envoye_le is null and annule_le is null and part_le <= p_maintenant order by cree_le for update skip locked loop
    begin
      -- le message part au nom de qui l'a relu (message_auteur lit auth.uid())
      perform set_config('request.jwt.claim.sub', coalesce(r.auteur_id::text, ''), true);
      perform set_config('request.jwt.claims', json_build_object('sub', r.auteur_id, 'role', 'authenticated')::text, true);
      -- (vérif. finale) coalesce : un message libre (sans modèle) d'une demande terminée avant 8 h est retenu lui aussi
      if exists (select 1 from demandes where id = r.demande_id and statut in ('resolue','close'))
         and coalesce(r.modele, '') not in ('bo:cloture','bo:sans-nouvelles','bo:hors-champ') then
        update reponses_differees set annule_le = now(), erreur = 'Demande terminée avant 8 h' where id = r.id;
      else
        insert into demande_messages (demande_id, contenu, interne) values (r.demande_id, r.contenu, false) returning id into v;
        perform _bo_premiere_reponse(r.demande_id);
        foreach a in array coalesce(r.faire, '{}') loop
          begin
            if exists (select 1 from accompagnement where id = a and demande_id = r.demande_id and etat = 'a_faire' and type in ('expliquer','orienter')) then
              perform faire_accompagnement(a, jsonb_build_object('resultat', 'fait'));
            end if;
          exception when others then raise log 'envoyer_reponses_differees : tâche % (%)', a, sqlerrm;
          end;
        end loop;
        update reponses_differees set envoye_le = now(), message_id = v where id = r.id;
        n := n + 1;
      end if;
    exception when others then
      update reponses_differees set erreur = left(sqlerrm, 300) where id = r.id;
      raise log 'envoyer_reponses_differees : % (%)', r.id, sqlerrm;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  return n;
end $$;

-- Retenir un message qui attend 8 h (qui l'a écrit, ou la direction du pôle)
create or replace function public.annuler_reponse_differee(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
-- (bo2)
declare r reponses_differees; d demandes;
begin
  select * into r from reponses_differees where id = p_id for update;
  if r.id is null then raise exception 'Message introuvable.'; end if;
  select * into d from demandes where id = r.demande_id;
  if not (r.auteur_id = auth.uid() or dirige_le_pole(d.pole_id)) then raise exception 'Message introuvable.'; end if;
  if r.envoye_le is not null then raise exception 'Ce message est déjà parti.'; end if;
  update reponses_differees set annule_le = coalesce(annule_le, now()) where id = p_id;
end $$;

-- Les messages qui attendent 8 h pour une demande (équipe qui lit les échanges)
create or replace function public.reponses_en_attente(p_demande uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  -- (bo2)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'contenu', r.contenu, 'part_le', r.part_le, 'par', _bo_prenom(r.auteur_id),
                                               'a_moi', r.auteur_id = auth.uid()) order by r.cree_le), '[]')
    from reponses_differees r where r.demande_id = p_demande and r.envoye_le is null and r.annule_le is null and lit_echanges_demande(p_demande) $$;

-- §7 La liste et Ma journée : le deuil sur chaque ligne, les cartes d'arrivée ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.liste_demandes(p_vue text DEFAULT 'a_moi'::text, p_filtres jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) chaque ligne dit si c'est un deuil (deuil)
declare moi uuid := auth.uid(); bureau boolean; r record; pc jsonb; ligne jsonb; g text; lignes jsonb := '{}'; ordre text[];
        titres jsonb; out jsonb := '[]'; k text; mes_poles text[]; n_ouvertes int := 0; n_bloquees int := 0; n_retard int := 0;
begin
  if moi is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  bureau := est_gouvernement() or est_direction_bureau() or est_secretariat();
  select coalesce(array_agg(pole_id), '{}') into mes_poles from pole_membres where profil_id = moi and fonction <> 'jeune_releve';
  if p_vue not in ('a_moi','mon_pole','a_prendre','toutes','terminees') then raise exception 'Vue inconnue.'; end if;
  if p_vue = 'toutes' and not bureau then p_vue := 'mon_pole'; end if;
  for r in
    select d.* from demandes d
     where case p_vue
             when 'a_moi' then d.statut not in ('resolue','close') and (d.referent_id = moi or exists (select 1 from accompagnement a where a.demande_id = d.id
                                and a.etat = 'a_faire' and a.responsable_id = moi))
             when 'mon_pole' then d.statut not in ('resolue','close') and d.pole_id = any(mes_poles)
             when 'a_prendre' then d.statut not in ('resolue','close') and d.referent_id is null and d.pole_id = any(mes_poles)
             when 'toutes' then d.statut not in ('resolue','close')
             else d.statut in ('resolue','close') and d.updated_at > now() - interval '90 days'
                  and (d.pole_id = any(mes_poles) or d.referent_id = moi or bureau) end
       and (nullif(p_filtres->>'pole', '') is null or d.pole_id = p_filtres->>'pole')
       and (nullif(p_filtres->>'service_id', '') is null or d.service_id = p_filtres->>'service_id')
     order by d.created_at
  loop
    continue when niveau_demande(r.id) not in ('complet','supervision','resume');
    pc := prochaine_chose(r.id);
    continue when nullif(p_filtres->>'c_est_a', '') is not null and pc->>'c_est_a' is distinct from p_filtres->>'c_est_a';
    continue when coalesce((p_filtres->>'en_retard')::boolean, false) and coalesce((pc->>'en_retard_jours')::int, 0) = 0;
    g := _bo_groupe(pc->>'regle');
    ligne := jsonb_strip_nulls(jsonb_build_object('demande_id', r.id, 'numero', r.numero, 'prenom', _bo_prenom(r.auteur_id),
      'pour', case when r.pour_personne_id is not null and niveau_demande(r.id) = 'complet'
                   then (select initcap(split_part(coalesce(x.prenom, ''), ' ', 1)) from personnes x where x.id = r.pour_personne_id) end,
      'motif', coalesce(r.motif, r.objet), 'ville', case when niveau_demande(r.id) = 'complet' then (select ville from profils where id = r.auteur_id) end,
      'pole_id', r.pole_id, 'pole_nom', (select nom from poles where id = r.pole_id), 'etat', pc->>'etat', 'etat_mot', pc->>'etat_mot',
      'suivie_par', pc->'suivie_par', 'c_est_a', pc->>'c_est_a', 'c_est_a_mot', pc->>'c_est_a_mot', 'elle_doit', pc->'elle_doit',
      'prochaine', jsonb_build_object('regle', pc->>'regle', 'type', pc->>'type', 'titre', pc->>'titre', 'raison', pc->>'raison',
                                      'bouton', pc->>'bouton', 'cible_id', pc->>'cible_id', 'echeance', pc->>'echeance'),
      'urgent', (pc->>'urgent')::boolean, 'deuil', coalesce((pc->>'deuil')::boolean, false), 'en_retard_jours', (pc->>'en_retard_jours')::int, 'groupe', g, 'cree_le', r.created_at));
    lignes := jsonb_set(lignes, array[g], coalesce(lignes->g, '[]') || ligne);
    if g <> 'terminees' then n_ouvertes := n_ouvertes + 1; end if;
    if g = 'bloquees' then n_bloquees := n_bloquees + 1; end if;
    if coalesce((pc->>'en_retard_jours')::int, 0) > 0 then n_retard := n_retard + 1; end if;
  end loop;
  ordre := array['urgent','points_du_jour','bloquees','ont_avance','a_nous','plus_tard','a_prendre','terminees'];
  titres := jsonb_build_object(
    'urgent', jsonb_build_array('Urgent', 'Toujours en premier.'),
    'points_du_jour', jsonb_build_array('Points de suivi à faire aujourd''hui', 'Ses réponses cochent ses démarches.'),
    'bloquees', jsonb_build_array('Familles bloquées', 'Une aide à donner : expliquer, orienter, mobiliser.'),
    'ont_avance', jsonb_build_array('Familles qui ont avancé', 'Elles ont coché une étape ou écrit depuis le dernier point.'),
    'a_nous', jsonb_build_array('À nous d''agir', 'Une chose à faire pour l''équipe.'),
    'plus_tard', jsonb_build_array('Elles avancent, prochain point plus tard', 'C''est à la famille ou à un service. Rien à faire avant la date.'),
    'a_prendre', jsonb_build_array('À prendre', 'Personne ne suit encore.'),
    'terminees', jsonb_build_array('Terminées', 'Réglées ou fermées depuis 90 jours.'));
  foreach k in array ordre loop
    if lignes ? k then
      out := out || jsonb_build_object('cle', k, 'titre', titres->k->>0, 'aide', titres->k->>1, 'nombre', jsonb_array_length(lignes->k), 'lignes', lignes->k);
    end if;
  end loop;
  return jsonb_build_object('vue', p_vue,
    'compteurs', jsonb_build_object(
      'a_moi', (select count(*) from demandes d where d.statut not in ('resolue','close') and (d.referent_id = moi
                  or exists (select 1 from accompagnement a where a.demande_id = d.id and a.etat = 'a_faire' and a.responsable_id = moi))),
      'mon_pole', (select count(*) from demandes d where d.statut not in ('resolue','close') and d.pole_id = any(mes_poles)
                     and (not coalesce(d.sante, false) or d.referent_id = moi or dirige_le_pole(d.pole_id))),
      'a_prendre', (select count(*) from demandes d where d.statut not in ('resolue','close') and d.referent_id is null and d.pole_id = any(mes_poles)
                     and (not coalesce(d.sante, false) or dirige_le_pole(d.pole_id))),
      'toutes', case when bureau then (select count(*) from demandes d where d.statut not in ('resolue','close') and not coalesce(d.sante, false)) end),
    'groupes', out,
    'resume', jsonb_build_object('ouvertes', n_ouvertes, 'bloquees', n_bloquees, 'en_retard', n_retard));
end $function$;

CREATE OR REPLACE FUNCTION public.ma_journee()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) arrivees_liste : les cartes d'arrivée (arrivees reste le nombre à saluer)
declare moi uuid := auth.uid(); l_moi jsonb; l_prendre jsonb; rdv jsonb; maison jsonb; bureau boolean; g jsonb; groupes jsonb := '[]';
begin
  if moi is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  bureau := est_gouvernement() or est_direction_bureau() or est_secretariat();
  l_moi := liste_demandes('a_moi', '{}');
  l_prendre := liste_demandes('a_prendre', '{}');
  select coalesce(jsonb_agg(jsonb_build_object('accompagnement_id', a.id, 'demande_id', a.demande_id, 'numero', d.numero, 'type', 'rdv',
           'titre', a.libelle, 'prenom', _bo_prenom(d.auteur_id), 'quand', coalesce(a.rdv_le, a.echeance), 'lieu', a.lieu,
           'heure', _bo_heure_mots(coalesce(a.rdv_le, a.echeance))) order by coalesce(a.rdv_le, a.echeance)), '[]') into rdv
    from accompagnement a join demandes d on d.id = a.demande_id
   where a.responsable_id = moi and a.etat = 'a_faire' and a.type in ('rdv','appel','deplacement')
     and (coalesce(a.rdv_le, a.echeance) at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date;
  select coalesce(jsonb_agg(z), '[]') into maison from (
    select jsonb_build_object('type', 'mobiliser', 'genre', 'annonce', 'annonce_id', n.id, 'demande_id', n.demande_id, 'numero', d.numero,
             'prenom', _bo_prenom(d.auteur_id), 'nature', n.nature, 'etat', n.etat,
             'titre', _bo_prenom(d.auteur_id) || ' a coché « Annoncer aux membres »', 'bouton', case when n.etat = 'validee' then 'Publier' else 'Relire avec elle' end) z
      from annonces_bonne_nouvelle n join demandes d on d.id = n.demande_id
     where n.etat in ('demandee','a_relire','validee') and (d.referent_id = moi or (n.etat = 'validee' and (dirige_le_pole(d.pole_id) or dirige_le_pole('communication'))))
    union all
    select jsonb_build_object('type', 'relais', 'genre', 'relais', 'accompagnement_id', (x->>'id')::uuid, 'demande_id', (x->>'demande_id')::uuid,
             'numero', x->>'numero', 'titre', x->>'libelle', 'raison', 'Demandé par le pôle ' || coalesce(x->>'pole_origine_nom', ''),
             'demande_par', x->>'demande_par', 'quand', x->>'echeance', 'relais_statut', x->>'relais_statut',
             'bouton', case when x->>'relais_statut' = 'envoye' then 'Accepter' else 'Répondre' end)
      from jsonb_array_elements(relais_recus()) x) y;
  -- les groupes de la journée, dans l'ordre fixe
  for g in select * from jsonb_array_elements(l_moi->'groupes') loop
    continue when g->>'cle' in ('plus_tard','terminees','a_prendre');
    groupes := groupes || g;
  end loop;
  if jsonb_array_length(rdv) > 0 then
    groupes := jsonb_build_array(jsonb_build_object('cle', 'heure_fixe', 'titre', 'À heure fixe', 'aide', 'Rendez-vous du jour, par heure.', 'nombre', jsonb_array_length(rdv), 'items', rdv)) || groupes;
  end if;
  if jsonb_array_length(maison) > 0 then
    groupes := groupes || jsonb_build_object('cle', 'pour_la_maison', 'titre', 'Pour la maison', 'aide', 'Annonces à relire, relais des autres pôles.', 'nombre', jsonb_array_length(maison), 'items', maison);
  end if;
  for g in select * from jsonb_array_elements(l_prendre->'groupes') loop
    groupes := groupes || g;
  end loop;
  -- l'urgent toujours en premier
  select coalesce(jsonb_agg(x order by (x->>'cle' <> 'urgent')), '[]') into groupes from jsonb_array_elements(groupes) x;
  return jsonb_build_object(
    'prenom', _bo_prenom(moi), 'jour', _bo_date_mots((now() at time zone 'Europe/Paris')::date),
    'groupes', groupes,
    'plus_tard', jsonb_build_object('nombre', (select count(*) from accompagnement a join demandes d on d.id = a.demande_id
                    where a.responsable_id = moi and a.etat = 'a_faire' and a.echeance > _bo_fin_du_jour() and a.echeance <= now() + interval '7 days'
                      and d.statut not in ('resolue','close')),
                  'prochaines', (select coalesce(jsonb_agg(jsonb_build_object('libelle', z.libelle, 'echeance', z.echeance, 'numero', z.numero)), '[]') from (
                      select a.libelle, a.echeance, d.numero from accompagnement a join demandes d on d.id = a.demande_id
                       where a.responsable_id = moi and a.etat = 'a_faire' and a.echeance > _bo_fin_du_jour() and d.statut not in ('resolue','close')
                       order by a.echeance limit 5) z)),
    'bureau', case when bureau then jsonb_build_object(
        'a_repartir', (select count(*) from demandes d where d.statut not in ('resolue','close') and not coalesce(d.sante, false)
                         and (d.pole_id is null or d.referent_id is null) and d.created_at < now() - interval '24 hours'),
        'nouveaux_inscrits', (select count(*) from profils p where p.charte_signee_le is not null and p.accueilli_le is null
                                and p.efface_le is null and p.sortie_le is null)) end,
    'arrivees_liste', arrivees_recentes(),
    'arrivees', (select count(*) from jsonb_array_elements(arrivees_recentes()) x where not coalesce((x->>'coucou_fait')::boolean, false)),
    'engagement', (select jsonb_build_object('minutes', coalesce(sum(t.minutes), 0), 'familles', count(distinct t.demande_id),
                     'points', (select count(*) from points_suivi s where s.par = moi and s.le >= date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'))
                     from temps_donne t where t.profil_id = moi and t.statut in ('compte','valide')
                      and t.le >= date_trunc('month', now() at time zone 'Europe/Paris')::date));
end $function$;

-- §8 « Je m'en occupe », puis « Annuler » (retour arrière court) ---------------------------------------------------------------
create table if not exists public.prises_demande (
  id uuid primary key default gen_random_uuid(),
  demande_id uuid not null references public.demandes(id) on delete cascade,
  par uuid not null references public.profils(id) on delete cascade,
  le timestamptz not null default now(),
  ancien_referent uuid references public.profils(id) on delete set null,
  ancien_statut text,
  taches jsonb not null default '[]',
  annulee_le timestamptz
);
create index if not exists prises_demande_dem on public.prises_demande (demande_id, le desc);
alter table public.prises_demande enable row level security;
revoke all on public.prises_demande from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.prendre_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) la prise est notée (prises_demande) pour pouvoir l'annuler dans les 10 minutes (annuler_prise)
declare d demandes; v_taches jsonb;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null or not est_equipe_pole(d.pole_id) then raise exception 'Demande introuvable.'; end if;
  if coalesce(d.sante, false) and not dirige_le_pole(d.pole_id) then
    raise exception 'Une demande confidentielle est confiée par la direction du pôle.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if d.referent_id is not null and d.referent_id <> auth.uid() and not dirige_le_pole(d.pole_id) then
    raise exception 'Cette demande est déjà suivie par %.', coalesce(_bo_prenom(d.referent_id), 'quelqu''un'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'responsable_id', a.responsable_id, 'echeance', a.echeance)), '[]') into v_taches
    from accompagnement a where a.demande_id = p_demande and a.etat in ('propose','si_besoin') and a.type <> 'relais'
     and (a.responsable_id is null or a.echeance is null);
  if d.referent_id is distinct from auth.uid() then
    insert into prises_demande (demande_id, par, ancien_referent, ancien_statut, taches) values (p_demande, auth.uid(), d.referent_id, d.statut, v_taches);
  end if;
  update demandes set referent_id = auth.uid(), statut = case when statut = 'nouvelle' then 'prise_en_charge' else statut end
   where id = p_demande;
  update accompagnement a set responsable_id = coalesce(a.responsable_id, auth.uid()),
         echeance = coalesce(a.echeance, _bo_echeance_defaut(a.id))
   where a.demande_id = p_demande and a.etat in ('propose','si_besoin') and a.type <> 'relais';
  return prochaine_chose(p_demande);
end $function$;

create or replace function public.annuler_prise(p_demande uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
-- (bo2) « Annuler » juste après « Je m'en occupe » : seulement par la même personne, dans les 10 minutes, et si rien n'a été
-- fait depuis (aucun point, aucun message, aucune tâche faite). La demande revient comme avant (référent, état, tâches).
declare d demandes; p prises_demande; t jsonb;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null or not est_equipe_pole(d.pole_id) then raise exception 'Demande introuvable.'; end if;
  select * into p from prises_demande where demande_id = p_demande and par = auth.uid() and annulee_le is null order by le desc limit 1;
  if p.id is null or d.referent_id is distinct from auth.uid() or p.le < now() - interval '10 minutes' then
    raise exception 'Trop tard pour annuler : confiez plutôt la demande à quelqu''un d''autre.'; end if;
  if exists (select 1 from points_suivi where demande_id = p_demande and le >= p.le)
     or exists (select 1 from demande_messages m where m.demande_id = p_demande and m.created_at >= p.le and m.auteur_id = auth.uid())
     or exists (select 1 from accompagnement a where a.demande_id = p_demande and a.fait_le >= p.le) then
    raise exception 'Vous avez déjà commencé : confiez plutôt la demande à quelqu''un d''autre.'; end if;
  update demandes set referent_id = p.ancien_referent,
         statut = case when statut = 'prise_en_charge' and p.ancien_statut = 'nouvelle' then 'nouvelle' else statut end
   where id = p_demande;
  for t in select * from jsonb_array_elements(p.taches) loop
    update accompagnement set responsable_id = nullif(t->>'responsable_id', '')::uuid, echeance = nullif(t->>'echeance', '')::timestamptz
     where id = (t->>'id')::uuid and responsable_id = auth.uid() and etat in ('propose','si_besoin');
  end loop;
  delete from demande_journal where demande_id = p_demande and type in ('prise','confiee') and le >= p.le
     and cle like 'referent:' || auth.uid() || ':%';
  update prises_demande set annulee_le = now() where id = p.id;
  return prochaine_chose(p_demande);
end $$;

-- §9 Les bonnes nouvelles sur l'accueil, et « Féliciter » -----------------------------------------------------------------------
create table if not exists public.felicitations (
  annonce_id uuid not null references public.annonces_bonne_nouvelle(id) on delete cascade,
  profil_id uuid not null references public.profils(id) on delete cascade,
  le timestamptz not null default now(),
  primary key (annonce_id, profil_id)
);
alter table public.felicitations enable row level security;
revoke all on public.felicitations from public, anon, authenticated;

create or replace function public._bo2_annonce_visible(n public.annonces_bonne_nouvelle) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  -- (bo2) membres connectés (charte signée, compte actif) ; jamais le public
  select n.etat = 'publiee' and auth.uid() is not null and _profil_actif(auth.uid())
     and exists (select 1 from profils z where z.id = auth.uid() and z.charte_signee_le is not null) $$;

create or replace function public.bonnes_nouvelles(p_limite int default 4)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  -- (bo2) les annonces publiées des 45 derniers jours ou dont la fête est à venir, avec leur événement d'Agenda
  select coalesce(jsonb_agg(z order by z->>'tri' desc), '[]') from (
    select jsonb_strip_nulls(jsonb_build_object(
             'id', n.id, 'nature', n.nature, 'titre', n.titre, 'texte', n.texte, 'publie_le', n.publiee_le, 'publication_id', n.publication_id,
             'evenement', (select jsonb_build_object('id', e.id, 'slug', e.slug, 'titre', e.titre, 'lieu', e.lieu, 'debut', e.debut, 'fin', e.fin,
                                                     'accroche', e.accroche)
                             from evenements e where e.id = n.evenement_id and e.statut = 'publie' and e.debut > now() - interval '6 hours'),
             'inscrit', exists (select 1 from inscriptions i where i.evenement_id = n.evenement_id and i.profil_id = auth.uid() and i.annulee_le is null),
             'felicitations', (select count(*) from felicitations f where f.annonce_id = n.id),
             'felicite', exists (select 1 from felicitations f where f.annonce_id = n.id and f.profil_id = auth.uid()),
             'de_ma_famille', _est_famille_demande(n.demande_id),
             'peut_feliciter', not _est_famille_demande(n.demande_id) and not est_mineur(auth.uid()),
             'tri', n.publiee_le)) z
      from annonces_bonne_nouvelle n
     where _bo2_annonce_visible(n)
       and (n.publiee_le > now() - interval '45 days'
            or exists (select 1 from evenements e where e.id = n.evenement_id and e.statut = 'publie' and e.debut > now()))
     order by n.publiee_le desc
     limit least(greatest(coalesce(p_limite, 4), 1), 12)) y $$;

create or replace function public.feliciter(p_annonce uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
-- (bo2) Un geste par personne et par annonce ; la famille reçoit au plus une notification par jour et par annonce, de jour.
declare n annonces_bonne_nouvelle; k int; ok boolean;
begin
  select * into n from annonces_bonne_nouvelle where id = p_annonce;
  if n.id is null or not _bo2_annonce_visible(n) then raise exception 'Annonce introuvable.'; end if;
  if _est_famille_demande(n.demande_id) then raise exception 'C''est votre bonne nouvelle : les membres vous félicitent.'; end if;
  if est_mineur(auth.uid()) then raise exception 'Réservé aux membres majeurs.'; end if;
  insert into felicitations (annonce_id, profil_id) values (p_annonce, auth.uid()) on conflict do nothing;
  get diagnostics k = row_count;
  ok := k > 0;
  select count(*) into k from felicitations where annonce_id = p_annonce;
  if ok then
    perform notifier(_famille_demande(n.demande_id), 'membre.felicitations', 'Des membres vous félicitent',
                     'Pour votre bonne nouvelle, annoncée aux membres.', '/espace',
                     'felicitations:' || p_annonce || ':' || to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'), 0::smallint, false);
  end if;
  return jsonb_build_object('felicite', true, 'nombre', k, 'deja', not ok);
end $$;

-- §10 Montrer son e-mail dans le répertoire (au choix de la personne, faux par défaut) ------------------------------------------
alter table public.profils add column if not exists email_visible boolean not null default false;

create or replace function public.emails_visibles(p_ids uuid[])
returns table (id uuid, email text) language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (bo2) Mêmes règles que repertoire() : membres adultes porteurs de la carte ; seulement les personnes qui ont choisi de
-- montrer leur e-mail, et qui sont au répertoire.
begin
  perform _exiger_membre_adulte();
  if not (porte_la_carte() or est_gouvernement()) then raise exception 'Le répertoire est réservé aux porteurs de la carte.'; end if;
  return query
    select p.id, p.email from profils p
     where p.id = any(coalesce(p_ids, '{}')) and p.email_visible and p.visible_annuaire
       and nullif(btrim(coalesce(p.email, '')), '') is not null and p.email !~* '^sans-email\+'
       and p.charte_signee_le is not null and p.date_naissance is not null and p.date_naissance <= current_date - interval '18 years'
       and p.foyer_parent_id is null and p.statut is distinct from 'suspendue' and p.efface_le is null and p.sortie_le is null
       and p.id <> auth.uid()
       and not exists (select 1 from blocages b where (b.profil_id = auth.uid() and b.bloque_id = p.id) or (b.profil_id = p.id and b.bloque_id = auth.uid()))
     limit 100;
end $$;

-- §11 « Ce qui va moins bien » accordé à la source ; « Mon engagement » dit le rôle -------------------------------------------
create or replace function public._bo2_n(p bigint, p_un text, p_plusieurs text) returns text
language sql immutable set search_path = public, pg_temp as $$
  -- (bo2) « 1 famille bloquée », « 3 familles bloquées »
  select p || ' ' || case when p > 1 then p_plusieurs else p_un end $$;

CREATE OR REPLACE FUNCTION public.bilan_maison(p_du date DEFAULT NULL::date, p_au date DEFAULT NULL::date, p_pole text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) les phrases de « Ce qui va moins bien » sont accordées (1 jour, 3 familles…), sans « (s) »
declare bureau boolean := est_gouvernement() or est_direction_bureau() or est_secretariat() or voit_finances();   -- la trésorerie fait partie du bureau
        du date; au date; i jsonb; s int := greatest(3, _bo_reglage_int('bo_seuil_interne', 3));
        poles jsonb; moins jsonb;
begin
  if auth.uid() is null then raise exception 'Non connecté.'; end if;
  if not bureau then
    if p_pole is null or not dirige_le_pole(p_pole) then
      select pole_id into p_pole from pole_membres where profil_id = auth.uid() and fonction in ('responsable','adjoint') limit 1;
      if p_pole is null then raise exception 'Réservé à la présidence, au bureau et aux directions de pôle. Vos chiffres sont dans « Mon engagement ».'; end if;
    end if;
  end if;
  du := coalesce(p_du, date_trunc('month', (now() at time zone 'Europe/Paris')::date)::date);
  au := coalesce(p_au, (now() at time zone 'Europe/Paris')::date);
  i := _bo_indicateurs(du, au, p_pole);
  select coalesce(jsonb_agg(jsonb_build_object('pole', po.id, 'nom', po.nom,
            'minutes', (x->>'minutes')::int, 'familles', _bo_masque((x->>'familles_accompagnees')::int, s)) order by (x->>'minutes')::int desc), '[]')
    into poles
    from poles po, lateral (select _bo_indicateurs(du, au, po.id) x) z
   where (p_pole is null or po.id = p_pole) and ((x->>'minutes')::int > 0 or (x->>'familles_accompagnees')::int > 0);
  select coalesce(jsonb_agg(m), '[]') into moins from (
    select jsonb_build_object('genre', 'premiere_reponse', 'demande_id', d.id, 'numero', d.numero, 'pole', d.pole_id,
             'texte', 'Une famille a attendu ' || _bo2_n(greatest(1, extract(day from coalesce(d.premiere_reponse_le, now()) - d.created_at)::int), 'jour', 'jours') || ' sa première réponse',
             'suivie_par', _bo_prenom(d.referent_id)) m
      from demandes d where (p_pole is null or d.pole_id = p_pole) and not coalesce(d.sante, false) and d.created_at > now() - interval '60 days'
       and coalesce(d.premiere_reponse_le, now()) - d.created_at > make_interval(hours => _bo_objectif_h(d) + 48)
    union all
    select jsonb_build_object('genre', 'bloquees', 'nombre', count(distinct x.demande_id), 'texte', _bo2_n(count(distinct x.demande_id), 'famille bloquée', 'familles bloquées') || ' depuis plus de 7 jours')
      from demarches_famille x join demandes d on d.id = x.demande_id
     where x.etat = 'bloque' and x.annule_le is null and x.coche_le < now() - interval '7 days' and d.statut not in ('resolue','close')
       and (p_pole is null or d.pole_id = p_pole) having count(*) > 0
    union all
    select jsonb_build_object('genre', 'sans_bilan', 'nombre', count(*), 'texte', _bo2_n(count(*), 'demande terminée', 'demandes terminées') || ' sans bilan')
      from demandes d where d.statut in ('resolue','close') and (p_pole is null or d.pole_id = p_pole) and d.updated_at > now() - interval '120 days'
       and not exists (select 1 from bilans_demande b where b.demande_id = d.id) having count(*) > 0
    union all
    select jsonb_build_object('genre', 'points_en_retard', 'nombre', count(*), 'texte', _bo2_n(count(*), 'point de suivi', 'points de suivi') || ' en retard')
      from accompagnement a join demandes d on d.id = a.demande_id
     where a.type = 'point_suivi' and a.etat = 'a_faire' and a.echeance < now() - interval '1 day' and d.statut not in ('resolue','close')
       and (p_pole is null or d.pole_id = p_pole) having count(*) > 0
    union all
    select jsonb_build_object('genre', 'avis_negatif', 'nombre', count(*), 'texte', _bo2_n(count(*), 'famille', 'familles') || ' à rappeler : avis « Pas vraiment »')
      from bilans_demande b where b.avis = 'pas_content' and (p_pole is null or b.pole_id = p_pole) and b.avis_le > now() - interval '30 days' having count(*) > 0) y;
  return jsonb_build_object('du', du, 'au', au, 'pole', p_pole,
    'chiffres', jsonb_build_object(
      'familles_orientees', _bo_masque((i->>'familles_orientees')::int, s),
      'demarches_abouties', jsonb_build_object('n', (i->>'demarches_abouties')::int, 'sur', greatest((i->>'demarches_suivies')::int, (i->>'demarches_abouties')::int)),
      'familles_mobilisees', _bo_masque((i->>'familles_mobilisees')::int, s),
      'minutes', (i->>'minutes')::int,
      'valeur', case when voit_finances() then (i->>'valeur')::numeric end,
      'points_suivi', (i->>'points_suivi')::int, 'guides_envoyes', (i->>'guides_envoyes')::int, 'annonces', (i->>'annonces')::int,
      'avis', jsonb_build_object('content', (i->>'avis_content')::int, 'moyen', (i->>'avis_moyen')::int, 'total', (i->>'avis_total')::int),
      'familles_accompagnees', _bo_masque((i->>'familles_accompagnees')::int, s),
      'demandes_recues', (i->>'demandes_recues')::int,
      'nouveaux_membres', (i->>'nouveaux_membres')::int,
      'benevoles', (i->>'benevoles')::int,
      'premiere_reponse_mediane_h', (i->>'premiere_reponse_mediane_h')::numeric),
    'fiabilite', jsonb_build_object('bilans', (i->>'bilans')::int, 'terminees', (i->>'terminees')::int),
    'par_pole', poles,
    'moins_bien', moins);
end $function$;

create or replace function public._bo2_role(p uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  -- (bo2) la fonction au bureau et les pôles, avec un rôle en clair (« Trésorerie · Bénévole du pôle Solidarité »)
  with f as (select fonction_bureau from profils where id = p),
  po as (select m.pole_id, po.nom, m.fonction::text fonction from pole_membres m join poles po on po.id = m.pole_id
          where m.profil_id = p and m.fonction::text <> 'jeune_releve')
  select jsonb_build_object(
    'fonction', (select fonction_bureau from f),
    'poles', (select coalesce(jsonb_agg(jsonb_build_object('id', pole_id, 'nom', nom, 'fonction', fonction) order by nom), '[]') from po),
    'role', nullif(concat_ws(' · ',
       (select case fonction_bureau when 'president' then 'Présidence' when 'vice_president' then 'Vice-présidence'
                                    when 'tresorier' then 'Trésorerie' when 'tresorier_adjoint' then 'Trésorerie adjointe'
                                    when 'secretaire' then 'Secrétariat' when 'secretaire_adjoint' then 'Secrétariat adjoint' end from f),
       (select string_agg(case fonction when 'responsable' then 'Direction du pôle ' when 'adjoint' then 'Direction adjointe du pôle '
                                        when 'intervenant' then 'Intervenant du pôle ' else 'Bénévole du pôle ' end || nom, ' · ' order by nom) from po)), '')) $$;

CREATE OR REPLACE FUNCTION public.mon_engagement(p_mois date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) fonction, poles et role (« Trésorerie · Bénévole du pôle Solidarité »)
declare moi uuid := auth.uid(); m0 date := date_trunc('month', coalesce(p_mois, (now() at time zone 'Europe/Paris')::date))::date; ex record; depuis date;
begin
  if moi is null then raise exception 'Non connecté.'; end if;
  select * into ex from _bo_exercice();
  select least(coalesce(min(le), current_date), ex.debut) into depuis from temps_donne where profil_id = moi;
  return jsonb_build_object(
    'prenom', _bo_prenom(moi),
    'fonction', _bo2_role(moi)->'fonction', 'poles', _bo2_role(moi)->'poles', 'role', _bo2_role(moi)->'role',
    'taux', _bo_taux_au(current_date),
    'mois', (select jsonb_build_object('debut', m0, 'minutes', coalesce(sum(minutes), 0), 'valeur', round(coalesce(sum(_bo_valeur(minutes, le)), 0), 2))
               from temps_donne where profil_id = moi and statut in ('compte','valide') and not paye and le >= m0 and le < (m0 + interval '1 month')::date),
    'exercice', (select jsonb_build_object('libelle', ex.libelle, 'debut', ex.debut, 'minutes', coalesce(sum(minutes), 0), 'valeur', round(coalesce(sum(_bo_valeur(minutes, le)), 0), 2))
                   from temps_donne where profil_id = moi and statut in ('compte','valide') and not paye and le between ex.debut and ex.fin),
    'compteurs', jsonb_build_object(
       'depuis', depuis,
       'familles', (select count(distinct x) from (select demande_id x from temps_donne where profil_id = moi and demande_id is not null
                                                   union select demande_id from points_suivi where par = moi) z),
       'appels', (select count(*) from points_suivi where par = moi),
       'points_suivi', (select count(*) from points_suivi where par = moi and resultat = 'jointe')),
    'pointage', (select coalesce(jsonb_agg(z order by z->>'le' desc), '[]') from (
        select jsonb_build_object('libelle', libelle, 'nature', nature, 'minutes', sum(minutes), 'le', max(le), 'source', 'auto', 'statut', statut, 'lignes', count(*)) z
          from temps_donne where profil_id = moi and source = 'auto' and le >= m0 and le < (m0 + interval '1 month')::date group by libelle, nature, statut
        union all
        select jsonb_build_object('id', id, 'libelle', libelle, 'nature', nature, 'minutes', minutes, 'le', le, 'source', 'manuel', 'statut', statut)
          from temps_donne where profil_id = moi and source = 'manuel' and le >= m0 and le < (m0 + interval '1 month')::date) y),
    'frais', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'le', le, 'montant', montant, 'libelle', libelle, 'statut', statut, 'nature', nature,
                       'justificatif', justificatif is not null, 'rembourse_le', rembourse_le, 'motif', motif) order by le desc), '[]')
                from frais_avances where profil_id = moi and le > current_date - 365),
    'du', (select coalesce(sum(montant), 0) from frais_avances where profil_id = moi and statut in ('en_attente','ticket_demande','valide')),
    'a_valider', (select count(*) from temps_donne t where t.statut = 'a_valider' and _bo_peut_valider_temps(t.profil_id)));
end $function$;

-- §12 Inscriptions : agrégats seulement pour le gouvernement --------------------------------------------------------------------
-- Qui voit le statut payé et le prix de chaque inscription d'une activité : la personne elle-même (par la table), la trésorerie
-- et la présidence (voit_finances), le pôle Finances (encaissement), et ceux qui organisent cette activité : les membres de son
-- pôle (sauf jeune relève), la personne qui l'organise, et pour une activité sans pôle (le forum) le bureau qui l'organise.
-- Le reste du gouvernement : les compteurs seulement (inscriptions_compteurs).
create or replace function public._bo2_voit_inscriptions(p_evenement uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  -- (bo2)
  select auth.uid() is not null and (
    voit_finances()
    or exists (select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = 'finances' and m.fonction::text <> 'jeune_releve')
    or exists (select 1 from evenements e where e.id = p_evenement and (
         e.organisateur_id = auth.uid()
         or exists (select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = e.pole_id and m.fonction::text <> 'jeune_releve')
         or (e.pole_id is null and (est_gouvernement() or est_secretariat() or est_direction_bureau()))))) $$;

drop policy if exists r_inscriptions on public.inscriptions;
create policy r_inscriptions on public.inscriptions for select
  using ((profil_id = auth.uid()) or _bo2_voit_inscriptions(evenement_id));
-- l'écriture reste ouverte comme avant (gouvernement, organisateurs), mais une politique « pour tout » donnait aussi la lecture
drop policy if exists w_inscriptions on public.inscriptions;
drop policy if exists w_inscriptions_i on public.inscriptions;
drop policy if exists w_inscriptions_u on public.inscriptions;
drop policy if exists w_inscriptions_d on public.inscriptions;
create policy w_inscriptions_i on public.inscriptions for insert with check (est_gouvernement() or peut_gerer_evenement(evenement_id));
create policy w_inscriptions_u on public.inscriptions for update using (est_gouvernement() or peut_gerer_evenement(evenement_id))
  with check (est_gouvernement() or peut_gerer_evenement(evenement_id));
create policy w_inscriptions_d on public.inscriptions for delete using (est_gouvernement() or peut_gerer_evenement(evenement_id));

-- Les compteurs d'une liste d'activités (personnes, payées, présentes), pour qui voit ces activités au back-office
create or replace function public.inscriptions_compteurs(p_ids uuid[])
returns table (evenement_id uuid, personnes bigint, payees bigint, presents bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (bo2) des nombres, jamais une ligne
begin
  if auth.uid() is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  return query
    select i.evenement_id, coalesce(sum(coalesce(i.nb_personnes, 1)), 0)::bigint,
           coalesce(sum(coalesce(i.nb_personnes, 1)) filter (where i.paye_le is not null), 0)::bigint,
           coalesce(sum(coalesce(i.nb_personnes, 1)) filter (where i.pointe_le is not null), 0)::bigint
      from inscriptions i
     where i.evenement_id = any(coalesce(p_ids, '{}')) and i.annulee_le is null and not coalesce(i.essai, false)
       and peut_gerer_evenement(i.evenement_id)
     group by i.evenement_id;
end $$;

-- (vérif. finale) La liste d'accueil montre le prix et le payé à qui encaisse à la porte, de la veille au lendemain de l'activité
-- (même fenêtre que peut_accueillir) ; en dehors, seulement à ceux qui voient les inscriptions (_bo2_voit_inscriptions).
-- Sans cela, le gouvernement (peut_accueillir lui est toujours ouvert) lisait le payé et le prix de chaque inscription.
create or replace function public._bo2_fenetre_accueil(p_evenement uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  -- (bo2)
  select exists (select 1 from evenements x where x.id = p_evenement and (
      (now() at time zone 'Europe/Paris')::date between (x.debut at time zone 'Europe/Paris')::date - 1
                                                  and (coalesce(x.fin, x.debut) at time zone 'Europe/Paris')::date + 1
   or exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(x.seances) = 'array' then x.seances else '[]'::jsonb end) s
               where (now() at time zone 'Europe/Paris')::date
                     between (s::timestamptz at time zone 'Europe/Paris')::date - 1 and (s::timestamptz at time zone 'Europe/Paris')::date + 1))) $$;

-- Retouches ciblées (le reste de chaque fonction ne change pas ; la retouche de la démo « and not i.essai » est gardée)
do $retouches$
declare r record; def text; n int;
begin
  for r in select * from (values
      ('public.participants(uuid)', 'i.nb_personnes, i.prix_applique, i.paye_le, i.pointe_le,',
       'i.nb_personnes, case when _bo2_voit_inscriptions(i.evenement_id) then i.prix_applique end /* (bo2) */, case when _bo2_voit_inscriptions(i.evenement_id) then i.paye_le end, i.pointe_le,'),
      ('public.feuille_emargement(uuid,timestamp with time zone)', 'sig.type, sig.message, i.paye_le is not null, i.prix_applique',
       'sig.type, sig.message, case when _bo2_voit_inscriptions(i.evenement_id) then i.paye_le is not null end /* (bo2) */, case when _bo2_voit_inscriptions(i.evenement_id) then i.prix_applique end'),
      ('public.fiche_scan(text)', '''paye'', case when voir_argent then i.paye_le is not null end, ''prix'', case when voir_argent then i.prix_applique end',
       '''paye'', case when _bo2_voit_inscriptions(e.id) then i.paye_le is not null end /* (bo2) */, ''prix'', case when _bo2_voit_inscriptions(e.id) then i.prix_applique end'),
      ('public.liste_accueil(uuid)', 'i.pointe_le, i.prix_applique, i.paye_le is not null,',
       'i.pointe_le, case when _bo2_voit_inscriptions(i.evenement_id) or _bo2_fenetre_accueil(i.evenement_id) then i.prix_applique end /* (bo2) */, case when _bo2_voit_inscriptions(i.evenement_id) or _bo2_fenetre_accueil(i.evenement_id) then i.paye_le is not null end,')) t(f, avant, apres)
  loop
    select pg_get_functiondef(to_regprocedure(r.f)) into def;
    if def is null then raise exception 'bo2 : % est absente.', r.f; end if;
    if position('_bo2_voit_inscriptions' in def) > 0 then continue; end if;           -- déjà retouchée (rejeu)
    n := (char_length(def) - char_length(replace(def, r.avant, ''))) / char_length(r.avant);
    if n < 1 then raise exception 'bo2 : % n''a pas le passage attendu : rien n''est écrit.', r.f; end if;
    execute replace(def, r.avant, r.apres);
  end loop;
end $retouches$;

-- §13 Un rappel gentil à qui n'a pas fini son inscription (2 jours après, une seule fois, de jour) -----------------------------
create or replace function public.rappeler_inscriptions_inachevees(p_maintenant timestamptz default now())
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
-- (bo2) Compte créé depuis plus de 2 jours (et moins de 30) : charte pas signée, ou prénom, nom ou date de naissance manquants.
-- Une seule notification par personne (clé unique), jamais entre 21 h et 8 h. Les comptes saisis par le secrétariat sans
-- e-mail (« sans-email+… ») ne sont pas relancés : c'est le secrétariat qui complète.
declare n int := 0; r record;
begin
  if auth.uid() is not null and not (est_gouvernement() or est_direction_bureau() or est_secretariat()) then
    raise exception 'Réservé au bureau.'; end if;
  if auth.uid() is not null then p_maintenant := now(); end if;   -- (vérif. finale) jamais d'horloge choisie par une personne connectée
  if _bo_nuit(p_maintenant) then return 0; end if;
  for r in select p.id, p.charte_signee_le, initcap(split_part(btrim(coalesce(p.prenom, '')), ' ', 1)) prenom from profils p
            where p.created_at < p_maintenant - interval '2 days' and p.created_at > p_maintenant - interval '30 days'
              and p.efface_le is null and p.sortie_le is null and p.decede_le is null and p.foyer_parent_id is null
              and p.statut is distinct from 'suspendue' and coalesce(p.email, '') !~* '^sans-email\+'
              and (p.charte_signee_le is null or nullif(btrim(coalesce(p.prenom, '')), '') is null
                   or nullif(btrim(coalesce(p.nom, '')), '') is null or p.date_naissance is null)
  loop
    n := n + notifier(array[r.id], 'membre.inscription', 'Votre inscription vous attend',
           coalesce(nullif(r.prenom, '') || ', il', 'Il') || ' ne manque que quelques informations pour finir votre inscription. Reprenez là où vous en étiez : c''est rapide, et la maison vous attend.',
           case when r.charte_signee_le is null then '/bienvenue' else '/espace#moi' end, 'rappel-inscription:' || r.id, 0::smallint, false);
  end loop;
  return n;
end $$;

-- Tâches planifiées (si l'extension cron est là) : messages de la nuit à 8 h ; rappel d'inscription à 10 h (heure de Paris)
do $cron$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname in ('dk-reponses-8h', 'dk-rappel-inscription');
    perform cron.schedule('dk-reponses-8h', '2,17,32,47 * * * *', $$select public.envoyer_reponses_differees()$$);
    perform cron.schedule('dk-rappel-inscription', '41 8,9 * * *',
      $$select public.rappeler_inscriptions_inachevees() where extract(hour from now() at time zone 'Europe/Paris') = 10$$);
  end if;
end $cron$;

-- §14 Droits -----------------------------------------------------------------------------------------------------------------
do $droits$
declare f text;
begin
  -- fonctions ouvertes aux comptes connectés (chacune vérifie qui appelle)
  foreach f in array array['public.joindre_justificatif(uuid,text)', 'public.remboursements_en_attente()', 'public.avocate_relais()',
      'public.annuler_reponse_differee(uuid)', 'public.reponses_en_attente(uuid)', 'public.annuler_prise(uuid)', 'public.bonnes_nouvelles(integer)',
      'public.feliciter(uuid)', 'public.emails_visibles(uuid[])', 'public.inscriptions_compteurs(uuid[])',
      'public.envoyer_reponses_differees(timestamp with time zone)', 'public.rappeler_inscriptions_inachevees(timestamp with time zone)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- outils internes : jamais appelables depuis un écran (sauf _bo2_voit_inscriptions, lue par une politique)
  foreach f in array array['public._bo2_frais_double(uuid)', 'public._bo2_frais_en_depense(uuid,boolean,uuid,uuid)',
      'public._rembourser_faire(uuid,text,numeric,moyen_paiement)', 'public._bo2_objet(uuid)', 'public._bo2_role(uuid)',
      'public._bo2_annonce_visible(annonces_bonne_nouvelle)', 'public._bo2_trg_activation()', 'public._bo2_huit_heures(timestamp with time zone)',
      'public._bo2_de(text)', 'public._bo2_n(bigint,text,text)', 'public._bo2_fenetre_accueil(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  execute 'revoke all on function public._bo2_voit_inscriptions(uuid) from public, anon';
  execute 'grant execute on function public._bo2_voit_inscriptions(uuid) to authenticated';
end $droits$;

-- §15 CONTRÔLES (bloquants : la transaction s'annule si l'un échoue) ---------------------------------------------------------
do $controles$
declare n int; t text;
begin
  -- C1 : les fonctions redéfinies portent le repère (bo2)
  select string_agg(f, ', ') into t from unnest(array['public.declarer_frais(numeric,text,date,text,uuid,text,text)', 'public.decider_frais(uuid,text,text)',
      'public.finances_benevolat(date,date)', 'public.mon_engagement(date)', 'public.prochaine_chose(uuid)', 'public._bo_acc_json(accompagnement,text)',
      'public._bo_variables(uuid,jsonb)', 'public.envoyer_reponse(uuid,text,text,uuid[])', 'public.liste_demandes(text,jsonb)', 'public.ma_journee()',
      'public.prendre_demande(uuid)', 'public.bilan_maison(date,date,text)', 'public.decider_sortie(text,uuid,boolean,text)',
      'public.rembourser(uuid,text,numeric,moyen_paiement)', 'public.participants(uuid)', 'public.feuille_emargement(uuid,timestamp with time zone)',
      'public.fiche_scan(text)', 'public.liste_accueil(uuid)']) f
   where not exists (select 1 from pg_proc p where p.oid = to_regprocedure(f) and p.prosrc like '%(bo2)%');
  if t is not null then raise exception 'CONTRÔLE C1 : sans le repère (bo2) : %', t; end if;

  -- C2 : chaque fonction redéfinie ou retouchée a sa définition d'origine sauvegardée (retour arrière exact)
  select count(*) into n from _bo2_sauvegarde where genre = 'fonction';
  if n <> 18 then raise exception 'CONTRÔLE C2 : % définitions sauvegardées au lieu de 18.', n; end if;
  select count(*) into n from _bo2_sauvegarde where genre = 'politique';
  if n <> 3 then raise exception 'CONTRÔLE C2 : % politiques sauvegardées au lieu de 3.', n; end if;
  if exists (select 1 from _bo2_sauvegarde where definition like '%(bo2)%') then
    raise exception 'CONTRÔLE C2 : une sauvegarde contient déjà une version bo2 (elle doit garder l''origine).'; end if;

  -- C3 : toutes les fonctions security definer ajoutées ou redéfinies ont un search_path fixé
  select string_agg(p.proname, ', ') into t from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and (p.prosrc like '%(bo2)%' or p.proname like '\_bo2\_%')
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  if t is not null then raise exception 'CONTRÔLE C3 : search_path absent : %', t; end if;

  -- C4 : outils internes fermés aux comptes connectés et aux visiteurs
  select string_agg(f, ', ') into t from unnest(array['public._bo2_frais_double(uuid)', 'public._bo2_frais_en_depense(uuid,boolean,uuid,uuid)',
      'public._rembourser_faire(uuid,text,numeric,moyen_paiement)', 'public._bo2_objet(uuid)', 'public._bo2_role(uuid)',
      'public._bo2_fenetre_accueil(uuid)']) f
   where has_function_privilege('authenticated', to_regprocedure(f), 'execute') or has_function_privilege('anon', to_regprocedure(f), 'execute');
  if t is not null then raise exception 'CONTRÔLE C4 : outils internes ouverts : %', t; end if;
  -- … et aucune fonction nouvelle n'est ouverte aux visiteurs
  select string_agg(p.proname, ', ') into t from pg_proc p
   where p.pronamespace = 'public'::regnamespace and (p.prosrc like '%(bo2)%' or p.proname like '\_bo2\_%')
     and has_function_privilege('anon', p.oid, 'execute') and p.proname not in ('rembourser','decider_sortie','participants','feuille_emargement','fiche_scan','liste_accueil')
     and p.prorettype <> 'trigger'::regtype;
  if t is not null then raise exception 'CONTRÔLE C4 : ouvertes aux visiteurs : %', t; end if;

  -- C5 : les tables nouvelles ont la sécurité par ligne et aucune écriture directe
  select string_agg(c, ', ') into t from unnest(array['remboursements_attente','reponses_differees','prises_demande','felicitations','_bo2_sauvegarde']) c
   where not (select relrowsecurity from pg_class where oid = ('public.' || c)::regclass)
      or has_table_privilege('authenticated', 'public.' || c, 'insert') or has_table_privilege('authenticated', 'public.' || c, 'update')
      or has_table_privilege('authenticated', 'public.' || c, 'delete') or has_table_privilege('anon', 'public.' || c, 'select');
  if t is not null then raise exception 'CONTRÔLE C5 : %', t; end if;

  -- C6 : le gouvernement ne lit plus les inscriptions des autres en table ; plus de politique « pour tout »
  if exists (select 1 from pg_policy where polrelid = 'public.inscriptions'::regclass and polcmd in ('r','*') and polpermissive
               and pg_get_expr(polqual, polrelid) ~ 'est_gouvernement') then
    raise exception 'CONTRÔLE C6 : une lecture des inscriptions passe encore par est_gouvernement().'; end if;
  -- … et les fonctions qui donnent le statut payé ou le prix d'une inscription le masquent
  select string_agg(f, ', ') into t from unnest(array['public.participants(uuid)', 'public.feuille_emargement(uuid,timestamp with time zone)', 'public.fiche_scan(text)',
      'public.liste_accueil(uuid)']) f
   where not exists (select 1 from pg_proc p where p.oid = to_regprocedure(f) and p.prosrc like '%_bo2_voit_inscriptions%');
  if t is not null then raise exception 'CONTRÔLE C6 : non masquées : %', t; end if;
  -- … sans perdre la retouche de la démo
  if to_regclass('public.inscriptions') is not null and exists (select 1 from information_schema.columns where table_schema = 'public'
       and table_name = 'inscriptions' and column_name = 'essai') then
    select string_agg(f, ', ') into t from unnest(array['public.participants(uuid)', 'public.feuille_emargement(uuid,timestamp with time zone)', 'public.fiche_scan(text)',
        'public.liste_accueil(uuid)']) f
     where not exists (select 1 from pg_proc p where p.oid = to_regprocedure(f) and p.prosrc like '%not i.essai%');
    if t is not null then raise exception 'CONTRÔLE C6 : retouche de la démo perdue : %', t; end if;
  end if;

  -- C7 : un frais validé devient une dépense accordée (decider_frais l'écrit), et un remboursement au-delà du seuil attend
  if not exists (select 1 from pg_proc where oid = 'public.decider_frais(uuid,text,text)'::regprocedure and prosrc like '%_bo2_frais_en_depense%depense_id = d%') then
    raise exception 'CONTRÔLE C7 : decider_frais n''écrit pas depense_id.'; end if;
  if not exists (select 1 from pg_proc where oid = 'public.decider_sortie(text,uuid,boolean,text)'::regprocedure and prosrc like '%remboursements_attente%_rembourser_faire%') then
    raise exception 'CONTRÔLE C7 : decider_sortie ne traite pas les remboursements.'; end if;
  if (select prosrc from pg_proc where oid = 'public.rembourser(uuid,text,numeric,moyen_paiement)'::regprocedure) not like '%_seuil_double_accord()%remboursements_attente%' then
    raise exception 'CONTRÔLE C7 : rembourser n''attend pas deux accords au-delà du seuil.'; end if;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%/admin#finances/benevolat%') then
    raise exception 'CONTRÔLE C7 : un lien de notification va encore vers /admin#finances/benevolat.'; end if;

  -- C8 : le guide mariage ne dit plus « votre mariage » d'office
  if exists (select 1 from phrases_famille where guide_cle = 'famille:mariage' and option = '__objet__' and phrase = 'votre mariage') then
    raise exception 'CONTRÔLE C8 : phrase « votre mariage » encore là.'; end if;

  -- C9 : la nuit : envoyer_reponse diffère ; la tâche planifiée existe si l'extension cron est là
  if (select prosrc from pg_proc where oid = 'public.envoyer_reponse(uuid,text,text,uuid[])'::regprocedure) not like '%_bo_nuit(now())%reponses_differees%' then
    raise exception 'CONTRÔLE C9 : envoyer_reponse ne diffère pas la nuit.'; end if;
  if to_regclass('cron.job') is not null and (select count(*) from cron.job where jobname in ('dk-reponses-8h','dk-rappel-inscription')) <> 2 then
    raise exception 'CONTRÔLE C9 : tâches planifiées absentes.'; end if;

  -- C10 : nouvelles colonnes et valeurs par défaut
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profils' and column_name = 'email_visible'
                   and column_default = 'false' and is_nullable = 'NO') then
    raise exception 'CONTRÔLE C10 : profils.email_visible absente ou pas « faux » par défaut.'; end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'accompagnement' and column_name = 'active_le') then
    raise exception 'CONTRÔLE C10 : accompagnement.active_le absente.'; end if;
  if exists (select 1 from accompagnement where etat = 'a_faire' and active_le is null) then
    raise exception 'CONTRÔLE C10 : une aide « à faire » sans date d''activation.'; end if;

  -- C11 : seule maison_en_chiffres reste ouverte aux visiteurs parmi les fonctions du socle (rien d'ajouté)
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('bonnes_nouvelles','feliciter','emails_visibles',
               'avocate_relais','inscriptions_compteurs','annuler_prise','joindre_justificatif','remboursements_en_attente','reponses_en_attente')
               and has_function_privilege('anon', p.oid, 'execute')) then
    raise exception 'CONTRÔLE C11 : une fonction de bo2 est ouverte aux visiteurs.'; end if;
end $controles$;

commit;

-- =====================================================================================================
-- RETOUR ARRIÈRE (à exécuter seul, dans sa propre transaction, après une sauvegarde). Le même texte, sans les « -- », est dans
-- bo2_complements.retour_arriere.sql. Il remet EXACTEMENT les définitions d'avant bo2 (gardées dans _bo2_sauvegarde à la
-- première application), retire ce que bo2 a ajouté, puis efface la sauvegarde. bo1 et fin1 restent appliqués.
-- Avant : envoyer ou retenir les messages qui attendent 8 h (select count(*) from reponses_differees where envoye_le is null
-- and annule_le is null), et décider des remboursements qui attendent leurs accords (remboursements_attente, statut a_decider).
-- =====================================================================================================
-- begin;
-- do $retour$
-- declare r record;
-- begin
--   if to_regclass('public._bo2_sauvegarde') is null then raise exception 'Retour arrière bo2 : pas de sauvegarde, rien à faire.'; end if;
--   -- 1. Les fonctions d'origine (bo1, fin1, démo) reviennent telles quelles
--   for r in select * from public._bo2_sauvegarde where genre = 'fonction' loop execute r.definition; end loop;
--   -- 2. Les politiques d'origine
--   drop policy if exists r_inscriptions on public.inscriptions;
--   drop policy if exists w_inscriptions on public.inscriptions;
--   drop policy if exists w_inscriptions_i on public.inscriptions;
--   drop policy if exists w_inscriptions_u on public.inscriptions;
--   drop policy if exists w_inscriptions_d on public.inscriptions;
--   drop policy if exists r_depenses on public.depenses;
--   for r in select * from public._bo2_sauvegarde where genre = 'politique' loop execute r.definition; end loop;
--   -- 3. La phrase d'origine du guide mariage
--   for r in select * from public._bo2_sauvegarde where genre = 'donnee' loop execute r.definition; end loop;
--   -- 4. Les tâches planifiées
--   if to_regclass('cron.job') is not null then
--     perform cron.unschedule(jobid) from cron.job where jobname in ('dk-reponses-8h', 'dk-rappel-inscription');
--   end if;
-- end $retour$;
-- drop trigger if exists bo2_activation on public.accompagnement;
-- drop function if exists public._bo2_trg_activation();
-- drop function if exists public.joindre_justificatif(uuid,text);
-- drop function if exists public._bo2_frais_en_depense(uuid,boolean,uuid,uuid);
-- drop function if exists public._bo2_frais_double(uuid);
-- drop function if exists public.remboursements_en_attente();
-- drop function if exists public._rembourser_faire(uuid,text,numeric,moyen_paiement);
-- drop function if exists public._bo2_objet(uuid);
-- drop function if exists public._bo2_de(text);
-- drop function if exists public.avocate_relais();
-- drop function if exists public.envoyer_reponses_differees(timestamp with time zone);
-- drop function if exists public.annuler_reponse_differee(uuid);
-- drop function if exists public.reponses_en_attente(uuid);
-- drop function if exists public._bo2_huit_heures(timestamp with time zone);
-- drop function if exists public.annuler_prise(uuid);
-- drop function if exists public.bonnes_nouvelles(integer);
-- drop function if exists public.feliciter(uuid);
-- drop function if exists public._bo2_annonce_visible(annonces_bonne_nouvelle);
-- drop function if exists public.emails_visibles(uuid[]);
-- drop function if exists public._bo2_n(bigint,text,text);
-- drop function if exists public._bo2_role(uuid);
-- drop function if exists public.inscriptions_compteurs(uuid[]);
-- drop function if exists public.rappeler_inscriptions_inachevees(timestamp with time zone);
-- drop function if exists public._bo2_voit_inscriptions(uuid);
-- drop function if exists public._bo2_fenetre_accueil(uuid);
-- drop table if exists public.remboursements_attente;
-- drop table if exists public.reponses_differees;
-- drop table if exists public.prises_demande;
-- drop table if exists public.felicitations;
-- alter table public.accompagnement drop column if exists active_le;
-- alter table public.profils drop column if exists email_visible;
-- drop table if exists public._bo2_sauvegarde;
-- commit;
