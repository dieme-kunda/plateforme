-- =====================================================================================================
-- FIN1 · Finances : droits de lecture de l'argent et règle unique du double accord (28/12/2026)
-- =====================================================================================================
-- À appliquer APRÈS v9_integ2_correctifs.sql (md5 d09cddd7e28db5235ce39ee161605d45), dernier SQL en production.
-- Une seule transaction, rejouable. Sauvegarde avant application. Hors dépôt.
-- Décisions du président (28/12, 2 h 03) : seuil 150 € réglable (seuil_double_accord) ; une sortie au profit d'une famille
-- demande toujours deux accords ; une personne de la présidence ET la trésorière ; l'accord de celui qui propose compte pour
-- son rôle ; personne ne donne les deux.
--
--   §0 Garde        : v9_integ2 est là ; chaque fonction remplacée a l'empreinte attendue (ou porte déjà le repère « (fin1) »).
--   §1 Socle        : voit_finances() exige un compte actif ; _place_argent() (présidence / trésorerie) ; réglage
--                     seuil_double_accord (150 €), protégé : seuls la trésorerie et la présidence le changent.
--   §2 Lecture      : montants, dépenses, dépôts, clôtures, plan comptable, justificatifs, sorties de cagnotte, noms des
--                     donateurs : voit_finances() seulement (plus est_tresorerie(), qui inclut tout le gouvernement).
--                     Le gouvernement garde des agrégats non nominatifs (finances_agregats) ; la direction d'un pôle voit
--                     son pôle sans données nominatives sensibles (finances_pole et politique r_depenses).
--   §3 Règle unique : decider_sortie(genre, id, accord, motif) pour les dépenses, les sorties de cagnotte et les sorties des
--                     caisses de deuil ; valider_depense, valider_sortie_cagnotte et deuil_decider en deviennent des
--                     enveloppes. Déclencheurs de garde sur depenses, cagnotte_sorties et deuil_mouvements.
--   §4 Dépenses     : ajouter_depense ne valide plus jamais d'office ; p_famille ; anti-découpage (même fournisseur, 30 jours).
--   §5 Deuil        : au-delà du seuil, décision à deux ; l'accord de celui qui propose compte ; reconnaissance « famille »
--                     moins bruyante (noms portés par plus de 5 profils, et Diémé / Kunda, ignorés ; « défunt » retiré).
--   §6 Autres gestes : clore_exercice, annuler_depense, cloturer_cagnotte, marquer_sortie_payee, versements du fonds
--                     d'avenir, dépôts et clôtures de caisse, remboursements.
--   Vérification indépendante (28/12) : la personne qui note une sortie ne la valide jamais, caisses de deuil comprises
--                     (petite sortie sans famille : l'accord d'une autre personne, colonne deuil_mouvements.double_accord) ;
--                     les gardes refusent un accord posé à la place d'une autre personne connectée, et une décision prise
--                     en vidant saisi_par dans la même écriture ; personne ne se donne à soi-même une fonction qui ouvre
--                     l'argent (§8 bis) ; la commission du fonds d'avenir garde son tableau (calcul interne _etat_fonds) ;
--                     rapport_ag garde la retouche « essai » de v9_demo_inscriptions_essai.sql (ordre libre) ; le détail
--                     d'un dossier d'avenir dit la place de qui a préparé un versement.
--   CONTRÔLES (bloquants, dans la transaction) puis RETOUR ARRIÈRE (en commentaire, à la fin ; aussi en fichier séparé).
-- =====================================================================================================
begin;

-- ===================================================================================== §0 Garde
do $$
declare v text; r record;
begin
  if to_regprocedure('public._deuil_benef_famille(uuid,text)') is null or to_regprocedure('public.mes_appels_deuil()') is null
     or to_regprocedure('public.deuil_noter_sortie(uuid,text,numeric,text,text,boolean)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'deuil_mouvements' and column_name = 'au_profit_famille') then
    raise exception 'fin1 : appliquez d''abord v9_integ2_correctifs.sql (d09cddd7…). Rien n''est écrit.';
  end if;
  for r in select * from (values
      ('public.voit_finances()', '41613d3363428ed2b7df4b1d2ce47fee'),
      ('public._export_comptable_brut(date,date)', 'ee5e2e6ade43d450a895af88fcfc0ef1'),
      ('public.finances_tableau(date,date)', 'ac2d34dfeb3529c70ab5c5073055b3fc'),
      ('public.etat_fonds(date,date)', 'fb0ecd8260b82e1b4c1ab412a81f51ee'),
      ('public.rapport_ag(date,date)', 'da006ffa6da68f34ae053cb07d061e14'),
      ('public.valider_depense(uuid)', 'b826582beb4827f8a8fc1e829c17b27d'),
      ('public.annuler_depense(uuid,text)', '4b6be5f6b781111473f345bda0a700f6'),
      ('public.clore_exercice(integer)', '065b5cc98a3fed20cf566041a696096f'),
      ('public.cloturer_cagnotte(uuid,boolean,text)', '501fae04ab40be4f23c766a4259676da'),
      ('public.cloturer_caisse(numeric,date,uuid,text)', 'cce958f5bfeff5fecc2391a82fbd19cd'),
      ('public.enregistrer_depot(uuid[],date,numeric,text,text,text)', 'db68709046ce4ba6027a796b2b265b06'),
      ('public.marquer_sortie_payee(uuid)', 'fb4c430a0eacef4abd02420bcac18578'),
      ('public.dons_cagnotte(uuid)', 'd1f483fd00809484324adc6fda623608'),
      ('public.rembourser(uuid,text,numeric,moyen_paiement)', '466507c68c9902fbbbc852005f55d5e6'),
      ('public.paiements_inscription(uuid)', '497fa5462d864bddadd26a1e5cbfefd6'),
      ('public.demander_sortie_cagnotte(uuid,text,numeric,text,text,text)', '1d23ca29d0345eb3d0c3a53bae7f04d4'),
      ('public.valider_sortie_cagnotte(uuid,boolean,text)', 'f1430ce3f36771a26680f75f042c6927'),
      ('public._notif_cagnotte_sortie()', '80b45ee1b3e07e46f7780fd5bf202d03'),
      ('public.preparer_versement_avenir(uuid,text,numeric,text,text)', 'c2412cce266faafde72718d3920e8542'),
      ('public.valider_versement_avenir(uuid)', 'e807f66368afa7054218dcddbbe9ade2'),
      ('public.deuil_noter_sortie(uuid,text,numeric,text,text,boolean)', '878574a99eed596ef65db38a05c8a7de'),
      ('public.deuil_decider(uuid,boolean,text)', '2f8b03dc2afb3f46801613db57eeee37'),
      ('public._deuil_mouvement_garde()', '58f36a24da7dd41ddc5f7ae74e42a234'),
      ('public._deuil_caisses_json(uuid,boolean,boolean)', 'ac1591a2cf9c9ff4b35b0f2729927f15'),
      ('public._deuil_benef_famille(uuid,text)', 'a4085fe63f0147330701f8ecae6119b6')) t(f, empreinte)
  loop
    -- (vérif.) rapport_ag peut porter la retouche de v9_demo_inscriptions_essai.sql (« and not i.essai », deux fois) :
    -- l'empreinte se lit sans ces retouches, et elles sont remises plus bas (§7) ; les deux fichiers s'appliquent dans
    -- n'importe quel ordre.
    select md5(case when r.f = 'public.rapport_ag(date,date)'
                    then replace(prosrc, ' and not i.essai /* v9_demo_inscriptions_essai */', '') else prosrc end)
           || '|' || (prosrc like '%(fin1)%') into v from pg_proc where oid = to_regprocedure(r.f);
    if v is null or not (v like r.empreinte || '|%' or v like '%|true') then
      raise exception 'fin1 : % n''est pas la version attendue (%). Quelqu''un l''a changée (socle du back-office ?) : rien n''est écrit.', r.f, coalesce(v, 'absente');
    end if;
  end loop;
  -- ajouter_depense : l'ancienne signature (10 arguments) attendue, ou déjà la nouvelle (11 arguments, repère fin1)
  if to_regprocedure('public.ajouter_depense(date,numeric,text,text,text,text,text,text,text,uuid)') is not null then
    select md5(prosrc) into v from pg_proc where oid = 'public.ajouter_depense(date,numeric,text,text,text,text,text,text,text,uuid)'::regprocedure;
    if v <> '3173550d5f653e7a0103b8982f67634b' then raise exception 'fin1 : ajouter_depense n''est pas la version attendue (%). Rien n''est écrit.', v; end if;
  elsif not exists (select 1 from pg_proc where oid = to_regprocedure('public.ajouter_depense(date,numeric,text,text,text,text,text,text,text,uuid,boolean)') and prosrc like '%(fin1)%') then
    raise exception 'fin1 : ajouter_depense introuvable.';
  end if;
end $$;

-- ===================================================================================== §1 Socle
-- Voir l'argent : trésorier, adjoint, président, vice-président, avec un compte actif (suspendu, sorti, décédé, effacé : non).
create or replace function public.voit_finances() returns boolean
language sql stable security definer set search_path = public as $$
  -- (fin1) compte actif exigé
  select exists(select 1 from profils where id = auth.uid()
                 and fonction_bureau in ('tresorier','tresorier_adjoint','president','vice_president')
                 and statut is distinct from 'suspendue' and sortie_le is null and decede_le is null and efface_le is null);
$$;

-- La place d'une personne dans le double accord : 'presidence', 'tresorerie', ou rien.
create or replace function public._place_argent(p uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  -- (fin1)
  select case when fonction_bureau in ('president','vice_president') then 'presidence'
              when fonction_bureau in ('tresorier','tresorier_adjoint') then 'tresorerie' end
    from profils where id = p and statut is distinct from 'suspendue' and sortie_le is null and decede_le is null and efface_le is null;
$$;

insert into public.reglages (cle, valeur, libelle)
values ('seuil_double_accord', '150', 'Finances : à partir de ce montant (en euros), une sortie d’argent demande deux accords, la présidence et la trésorière')
on conflict (cle) do nothing;

-- Le seuil : un nombre entre 0 et 5 000 € ; sinon 150 €.
create or replace function public._seuil_double_accord() returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  -- (fin1)
  select coalesce((select n from (select case when btrim(valeur) ~ '^[0-9]{1,4}([.,][0-9]{1,2})?$' then replace(btrim(valeur), ',', '.')::numeric end n
                                     from reglages where cle = 'seuil_double_accord') z where n between 0 and 5000), 150);
$$;

-- Le seuil ne se change que par la trésorerie et la présidence (la politique w_reglages ouvre la table à tout administrateur).
create or replace function public._reglage_seuil_garde() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
begin
  if (tg_op <> 'INSERT' and old.cle = 'seuil_double_accord') or (tg_op <> 'DELETE' and new.cle = 'seuil_double_accord') then
    if auth.uid() is not null and not voit_finances() then
      raise exception 'Le seuil du double accord se règle par la trésorerie ou la présidence.'; end if;
    if tg_op <> 'DELETE' and not (btrim(coalesce(new.valeur, '')) ~ '^[0-9]{1,4}([.,][0-9]{1,2})?$'
                                  and replace(btrim(new.valeur), ',', '.')::numeric between 0 and 5000) then
      raise exception 'Seuil du double accord : un montant en euros entre 0 et 5 000.'; end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists reglages_seuil_garde on public.reglages;
create trigger reglages_seuil_garde before insert or update or delete on public.reglages
  for each row execute function public._reglage_seuil_garde();

create or replace function public.regler_seuil_double_accord(p_montant numeric) returns numeric
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
begin
  if not voit_finances() then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  if p_montant is null or p_montant < 0 or p_montant > 5000 then raise exception 'Un montant en euros entre 0 et 5 000.'; end if;
  insert into reglages (cle, valeur, libelle) values ('seuil_double_accord', round(p_montant, 2)::text,
         'Finances : à partir de ce montant (en euros), une sortie d’argent demande deux accords, la présidence et la trésorière')
  on conflict (cle) do update set valeur = excluded.valeur, updated_at = now();
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'seuil_double_accord', 'reglages', 'seuil_double_accord', jsonb_build_object('montant', round(p_montant, 2)));
  return _seuil_double_accord();
end $$;

-- Mots qui désignent une famille (sans « défunt » : une dépense ordinaire payée à un tiers le cite souvent).
create or replace function public._mots_famille(p_texte text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  -- (fin1)
  select exists (select 1 from unnest(array['famille','familles','veuve','veuf','epouse','epoux','conjoint','conjointe','enfant','enfants',
                        'fils','fille','filles','orphelin','orphelins','capitaine','mere','pere','maman','papa','frere','freres','soeur','soeurs',
                        'succession']) m
                  where position(' ' || m || ' ' in ' ' || _deuil_norm(p_texte) || ' ') > 0);
$$;

-- Contrôle d'une décision (appelé par les déclencheurs) : deux accords de deux personnes, une de la présidence et une de la
-- trésorerie ; ou, pour une petite dépense sans famille, un accord de la trésorerie ou de la présidence, jamais de celui
-- qui a saisi.
create or replace function public._fin1_controle_decision(p_double boolean, p_propose uuid, p_presidence uuid, p_tresorerie uuid, p_valideur uuid)
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (fin1)
begin
  if p_double then
    if p_presidence is null or p_tresorerie is null or p_presidence = p_tresorerie then
      raise exception 'Il faut deux accords de deux personnes différentes : une de la présidence et la trésorière.'; end if;
    if _place_argent(p_presidence) is distinct from 'presidence' or _place_argent(p_tresorerie) is distinct from 'tresorerie' then
      raise exception 'Les deux accords viennent de la présidence (président ou vice-président) et de la trésorerie.'; end if;
  else
    if p_valideur is null or p_valideur = p_propose or _place_argent(p_valideur) is null then
      raise exception 'Une dépense s’accorde par la trésorière ou la présidence, jamais par la personne qui l’a saisie.'; end if;
  end if;
end $$;

-- ===================================================================================== §2 Colonnes et reprise des lignes en cours
alter table public.depenses add column if not exists au_profit_famille boolean not null default false;
alter table public.depenses add column if not exists double_accord boolean not null default false;
alter table public.depenses add column if not exists accord_presidence uuid references public.profils(id) on delete set null;
alter table public.depenses add column if not exists accord_presidence_le timestamptz;
alter table public.depenses add column if not exists accord_tresorerie uuid references public.profils(id) on delete set null;
alter table public.depenses add column if not exists accord_tresorerie_le timestamptz;
-- (fin1, vérif.) Caisses de deuil : une petite sortie sans famille attend, elle aussi, l'accord d'une autre personne que celle
-- qui la note (un seul accord) ; au profit de la famille ou à partir du seuil, deux accords. Par défaut : deux accords.
alter table public.deuil_mouvements add column if not exists double_accord boolean not null default true;

-- Avant les déclencheurs : une aide est au profit d'une famille ; une dépense en attente au-delà du seuil passe à deux accords.
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'depenses_garde' and tgrelid = 'public.depenses'::regclass) then
    update public.depenses set au_profit_famille = true where categorie = 'aides' and not au_profit_famille;
    update public.depenses set double_accord = true
     where valide_le is null and annule_le is null and not double_accord and (au_profit_famille or montant >= public._seuil_double_accord());
  end if;
end $$;

-- ===================================================================================== §3 Déclencheurs de garde
-- Dépenses
create or replace function public._depense_garde() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
begin
  if tg_op = 'INSERT' then
    new.au_profit_famille := coalesce(new.au_profit_famille, false) or new.categorie = 'aides';
    new.double_accord := coalesce(new.double_accord, false) or new.au_profit_famille or new.montant >= _seuil_double_accord();
    if new.annule_le is not null then raise exception 'Une dépense ne s’enregistre pas déjà annulée.'; end if;
    if new.valide_le is null then
      new.valide_par := null;
      if (new.accord_presidence is not null and new.accord_tresorerie is not null)
         or coalesce(new.accord_presidence <> new.saisi_par, false) or coalesce(new.accord_tresorerie <> new.saisi_par, false)
         or ((new.accord_presidence is not null or new.accord_tresorerie is not null) and new.saisi_par is null)
         or ((new.accord_presidence is not null or new.accord_tresorerie is not null) and auth.uid() is not null and new.saisi_par <> auth.uid()) then
        raise exception 'Seul l’accord de la personne qui propose accompagne une proposition.'; end if;
    else
      -- (vérif.) une dépense enregistrée déjà accordée l'est par la personne connectée (versement du fonds d'avenir)
      if auth.uid() is not null and new.valide_par is distinct from auth.uid() then
        raise exception 'Un accord se donne par la personne connectée, jamais à la place d’une autre.'; end if;
      perform _fin1_controle_decision(new.double_accord, new.saisi_par, new.accord_presidence, new.accord_tresorerie, new.valide_par);
    end if;
    return new;
  end if;
  -- UPDATE : le contenu ne change pas (saisi_par, valide_par et les accords peuvent passer à vide si un compte est supprimé)
  if (new.id, new.date_depense, new.montant, new.categorie, new.libelle, new.fournisseur, new.pole_id, new.evenement_id, new.moyen,
      new.reference, new.au_profit_famille, new.double_accord, new.created_at)
     is distinct from (old.id, old.date_depense, old.montant, old.categorie, old.libelle, old.fournisseur, old.pole_id, old.evenement_id, old.moyen,
      old.reference, old.au_profit_famille, old.double_accord, old.created_at)
     or (new.saisi_par is distinct from old.saisi_par and new.saisi_par is not null)
     or (new.justificatif is distinct from old.justificatif and old.justificatif is not null) then
    raise exception 'Une ligne d’argent ne se modifie pas : annulez-la (avec un motif) et saisissez-en une autre.'; end if;
  if (old.annule_le is not null and (new.annule_le, new.valide_le, new.motif_annulation) is distinct from (old.annule_le, old.valide_le, old.motif_annulation))
     or (old.valide_le is not null and new.valide_le is distinct from old.valide_le) then
    raise exception 'Une décision prise ne se défait pas.'; end if;
  if old.valide_le is not null and old.double_accord and old.annule_le is null and new.annule_le is not null then
    raise exception 'Une dépense accordée par la présidence et la trésorière ne s’annule pas.'; end if;
  if coalesce(new.accord_presidence <> old.accord_presidence, false) or coalesce(new.accord_tresorerie <> old.accord_tresorerie, false)
     or coalesce(new.valide_par <> old.valide_par, false) then
    raise exception 'Un accord donné ne change pas de main.'; end if;
  if ((old.accord_presidence is null and new.accord_presidence is not null) or (old.accord_tresorerie is null and new.accord_tresorerie is not null))
     and (old.valide_le is not null or old.annule_le is not null) then
    raise exception 'Rien à accorder : la décision est déjà prise.'; end if;
  if old.valide_par is null and new.valide_par is not null and not (old.valide_le is null and new.valide_le is not null) then
    raise exception 'Un accord donné ne change pas de main.'; end if;
  -- (vérif.) un accord nouveau est celui de la personne connectée (sauf reprise par le système, sans personne connectée)
  if auth.uid() is not null and ((old.accord_presidence is null and new.accord_presidence is not null and new.accord_presidence <> auth.uid())
       or (old.accord_tresorerie is null and new.accord_tresorerie is not null and new.accord_tresorerie <> auth.uid())
       or (old.valide_par is null and new.valide_par is not null and new.valide_par <> auth.uid())) then
    raise exception 'Un accord se donne par la personne connectée, jamais à la place d’une autre.'; end if;
  if old.valide_le is null and new.valide_le is not null then
    if new.annule_le is not null then raise exception 'Une dépense annulée ne s’accorde pas.'; end if;
    -- (vérif.) celui qui a saisi reste celui qui a saisi, même si on vide saisi_par dans la même écriture
    perform _fin1_controle_decision(new.double_accord, coalesce(old.saisi_par, new.saisi_par), new.accord_presidence, new.accord_tresorerie, new.valide_par);
  end if;
  return new;
end $$;
drop trigger if exists depenses_garde on public.depenses;
create trigger depenses_garde before insert or update on public.depenses for each row execute function public._depense_garde();

-- Sorties de cagnotte : toujours au profit d'une famille, donc toujours deux accords
create or replace function public._cagnotte_sortie_garde() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
begin
  if tg_op = 'INSERT' then
    if new.statut <> 'a_valider' or new.paye_le is not null then raise exception 'Une sortie de cagnotte commence « à valider ».'; end if;
    if (new.president_par is not null and new.tresorier_par is not null)
       or coalesce(new.president_par <> new.demande_par, false) or coalesce(new.tresorier_par <> new.demande_par, false)
       or ((new.president_par is not null or new.tresorier_par is not null) and new.demande_par is null)
       or ((new.president_par is not null or new.tresorier_par is not null) and auth.uid() is not null and new.demande_par <> auth.uid()) then
      raise exception 'Seul l’accord de la personne qui propose accompagne une proposition.'; end if;
    return new;
  end if;
  if (new.id, new.cagnotte_id, new.enveloppe, new.montant, new.mode, new.beneficiaire, new.motif, new.demande_le)
     is distinct from (old.id, old.cagnotte_id, old.enveloppe, old.montant, old.mode, old.beneficiaire, old.motif, old.demande_le)
     or (new.demande_par is distinct from old.demande_par and new.demande_par is not null) then
    raise exception 'Une ligne d’argent ne se modifie pas.'; end if;
  if new.statut is distinct from old.statut and not ((old.statut = 'a_valider' and new.statut in ('validee','refusee')) or (old.statut = 'validee' and new.statut = 'payee')) then
    raise exception 'Une décision prise ne se défait pas.'; end if;
  if coalesce(new.president_par <> old.president_par, false) or coalesce(new.tresorier_par <> old.tresorier_par, false) then
    raise exception 'Un accord donné ne change pas de main.'; end if;
  if ((old.president_par is null and new.president_par is not null) or (old.tresorier_par is null and new.tresorier_par is not null)) and old.statut <> 'a_valider' then
    raise exception 'Rien à accorder : la décision est déjà prise.'; end if;
  -- (vérif.) un accord nouveau est celui de la personne connectée (sauf reprise par le système)
  if auth.uid() is not null and ((old.president_par is null and new.president_par is not null and new.president_par <> auth.uid())
       or (old.tresorier_par is null and new.tresorier_par is not null and new.tresorier_par <> auth.uid())) then
    raise exception 'Un accord se donne par la personne connectée, jamais à la place d’une autre.'; end if;
  if old.statut = 'a_valider' and new.statut = 'validee' then
    perform _fin1_controle_decision(true, coalesce(old.demande_par, new.demande_par), new.president_par, new.tresorier_par, null);
  end if;
  return new;
end $$;
drop trigger if exists cagnotte_sorties_garde on public.cagnotte_sorties;
create trigger cagnotte_sorties_garde before insert or update on public.cagnotte_sorties for each row execute function public._cagnotte_sortie_garde();

-- Caisses de deuil (remplace la garde de v9_integ2 : l'accord de celui qui propose compte maintenant pour son rôle)
create or replace function public._deuil_mouvement_garde() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) règle unique du double accord ; (integ2) R1 conservée : rien ne sort pour la famille sans décision
-- (fin1, vérif.) toute sortie attend l'accord d'une autre personne que celle qui la note : un accord (petite sortie sans
-- famille) ou deux (famille, ou à partir du seuil)
begin
  if tg_op = 'INSERT' then
    if new.statut not in ('enregistre','a_decider') or (new.statut = 'a_decider' and new.sens <> 'sortie') then
      raise exception 'Une ligne d’argent commence « enregistrée » (ou « à décider » pour une sortie).'; end if;
    if new.sens = 'sortie' and (new.nature in ('remboursement','soulagement') or new.au_profit_famille) then
      new.au_profit_famille := true;
      if new.statut <> 'a_decider' then
        raise exception 'Argent versé ou rendu à la famille : il faut deux accords, la présidence et la trésorière.'; end if;
    end if;
    if new.sens = 'sortie' and new.statut = 'enregistre' and new.montant >= _seuil_double_accord() then
      raise exception 'À partir de % €, une sortie demande deux accords, la présidence et la trésorière.', _seuil_double_accord(); end if;
    if new.sens = 'sortie' then
      if new.statut <> 'a_decider' then
        raise exception 'Une sortie d’argent attend l’accord d’une autre personne (trésorière ou présidence) que celle qui la note.'; end if;
      new.double_accord := coalesce(new.double_accord, true) or new.au_profit_famille or new.montant >= _seuil_double_accord();
      if not new.double_accord and (new.accord_presidence is not null or new.accord_tresorerie is not null) then
        raise exception 'Une petite sortie s’accorde par une autre personne que celle qui la note.'; end if;
    end if;
    if (new.accord_presidence is not null and new.accord_tresorerie is not null)
       or coalesce(new.accord_presidence <> new.saisi_par, false) or coalesce(new.accord_tresorerie <> new.saisi_par, false)
       or ((new.accord_presidence is not null or new.accord_tresorerie is not null) and (new.saisi_par is null or new.statut <> 'a_decider'))
       or ((new.accord_presidence is not null or new.accord_tresorerie is not null) and auth.uid() is not null and new.saisi_par <> auth.uid()) then
      raise exception 'Seul l’accord de la personne qui propose accompagne une proposition.'; end if;
    return new;
  end if;
  -- UPDATE : le contenu d'une ligne ne change pas (saisi_par et les accords peuvent passer à vide si un compte est effacé)
  if (new.caisse_id, new.sens, new.nature, new.origine, new.montant, new.moyen, new.confie_a, new.recu, new.au_profit_famille, new.le, new.double_accord)
     is distinct from (old.caisse_id, old.sens, old.nature, old.origine, old.montant, old.moyen, old.confie_a, old.recu, old.au_profit_famille, old.le, old.double_accord)
     or (new.saisi_par is distinct from old.saisi_par and new.saisi_par is not null) then
    raise exception 'Une ligne d’argent ne se modifie pas : annulez-la (avec un motif) et notez-en une autre.'; end if;
  if old.statut in ('decide','refuse','annule') and new.statut is distinct from old.statut then
    raise exception 'Une décision prise ne se défait pas.'; end if;
  if old.statut = 'a_decider' and new.statut = 'enregistre' then
    raise exception 'Une sortie à décider attend deux accords, la présidence et la trésorière.'; end if;
  if coalesce(new.accord_presidence <> old.accord_presidence, false) or coalesce(new.accord_tresorerie <> old.accord_tresorerie, false) then
    raise exception 'Un accord donné ne change pas de main.'; end if;
  if ((old.accord_presidence is null and new.accord_presidence is not null) or (old.accord_tresorerie is null and new.accord_tresorerie is not null))
     and old.statut <> 'a_decider' then
    raise exception 'Rien à accorder ici.'; end if;
  -- (vérif.) un accord nouveau est celui de la personne connectée (sauf reprise par le système)
  if auth.uid() is not null and ((old.accord_presidence is null and new.accord_presidence is not null and new.accord_presidence <> auth.uid())
       or (old.accord_tresorerie is null and new.accord_tresorerie is not null and new.accord_tresorerie <> auth.uid())) then
    raise exception 'Un accord se donne par la personne connectée, jamais à la place d’une autre.'; end if;
  if new.statut = 'decide' and old.statut is distinct from 'decide' then
    if not new.double_accord and new.accord_presidence is not null and new.accord_tresorerie is not null then
      raise exception 'Une petite sortie s’accorde par une seule autre personne.'; end if;
    perform _fin1_controle_decision(new.double_accord, coalesce(old.saisi_par, new.saisi_par), new.accord_presidence, new.accord_tresorerie,
                                    coalesce(new.accord_presidence, new.accord_tresorerie));
  end if;
  return new;
end $$;
drop trigger if exists deuil_mouvements_garde on public.deuil_mouvements;
create trigger deuil_mouvements_garde before insert or update on public.deuil_mouvements
  for each row execute function public._deuil_mouvement_garde();

-- ===================================================================================== §3 bis La règle unique
create or replace function public.decider_sortie(p_genre text, p_id uuid, p_accord boolean, p_motif text default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) Règle unique : présidence + trésorière ; l'accord de celui qui propose compte pour son rôle ; personne ne donne les
-- deux ; une petite dépense sans famille : un seul accord, jamais celui de la personne qui l'a saisie.
declare moi uuid := auth.uid(); pl text := _place_argent(auth.uid());
        prop uuid; ap uuid; tr uuid; attente boolean; dbl boolean; res text; manque text;
        v_motif text := nullif(left(btrim(coalesce(p_motif, '')), 200), '');
        dep depenses; cs cagnotte_sorties; dm deuil_mouvements;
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
  else
    raise exception 'Genre inconnu : dépense, cagnotte ou deuil.';
  end if;
  if not attente then raise exception 'Rien à décider ici : la sortie est déjà décidée, refusée ou annulée.'; end if;

  if not coalesce(p_accord, false) then
    if prop = moi then raise exception 'Vous avez proposé cette sortie : pour la retirer, annulez-la.'; end if;
    if p_genre = 'depense' then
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
end $$;

-- Enveloppes (mêmes noms, mêmes retours qu'avant pour l'écran)
create or replace function public.valider_depense(p_depense uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
begin
  perform decider_sortie('depense', p_depense, true, null);
end $$;

create or replace function public.valider_sortie_cagnotte(p_sortie uuid, p_accord boolean, p_motif text default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
declare r text;
begin
  r := decider_sortie('cagnotte', p_sortie, p_accord, p_motif);
  return case r when 'decide' then 'validee' when 'refuse' then 'refusee' else 'en_attente_autre' end;
end $$;

create or replace function public.deuil_decider(p_mouvement uuid, p_accord boolean, p_motif text default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
declare r text;
begin
  r := decider_sortie('deuil', p_mouvement, p_accord, p_motif);
  return case r when 'decide' then 'decide' when 'refuse' then 'refuse' else 'en_attente_autre' end;
end $$;

-- ===================================================================================== §4 Dépenses
drop function if exists public.ajouter_depense(date, numeric, text, text, text, text, text, text, text, uuid);
create or replace function public.ajouter_depense(p_date date, p_montant numeric, p_categorie text, p_libelle text, p_fournisseur text,
  p_pole text, p_moyen text, p_reference text default null, p_justificatif text default null, p_evenement uuid default null,
  p_famille boolean default false)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) jamais validée d'office : la dépense est proposée, puis la règle unique s'applique
declare d uuid; pl text := _place_argent(auth.uid()); fam boolean; dbl boolean; seuil numeric := _seuil_double_accord();
        jour date := coalesce(p_date, current_date); four text := nullif(btrim(coalesce(p_fournisseur, '')), ''); cumul numeric := 0;
begin
  if auth.uid() is null or not (voit_finances() or est_tresorerie() or peut_creer_pour_pole(p_pole)) then
    raise exception 'Réservé à la trésorerie et aux membres du pôle'; end if;
  if p_montant is null or p_montant <= 0 then raise exception 'Indiquez un montant.'; end if;
  fam := coalesce(p_famille, false) or p_categorie = 'aides' or _mots_famille(four);
  -- Anti-découpage : chez un même fournisseur, les dépenses non annulées sur 30 jours s'additionnent pour le seuil
  if four is not null then
    select coalesce(sum(montant), 0) into cumul from depenses
     where annule_le is null and fournisseur is not null and _deuil_norm(fournisseur) = _deuil_norm(four)
       and date_depense between jour - 30 and jour + 30;
  end if;
  dbl := fam or p_montant >= seuil or cumul + p_montant >= seuil;
  insert into depenses (date_depense, montant, categorie, libelle, fournisseur, pole_id, moyen, reference, justificatif, evenement_id,
                        saisi_par, au_profit_famille, double_accord,
                        accord_presidence, accord_presidence_le, accord_tresorerie, accord_tresorerie_le)
  values (jour, p_montant, p_categorie, btrim(p_libelle), four, p_pole,
          coalesce(p_moyen, 'virement'), nullif(btrim(coalesce(p_reference, '')), ''), p_justificatif, p_evenement,
          auth.uid(), fam, dbl,
          case when dbl and pl = 'presidence' then auth.uid() end, case when dbl and pl = 'presidence' then now() end,
          case when dbl and pl = 'tresorerie' then auth.uid() end, case when dbl and pl = 'tresorerie' then now() end)
  returning id into d;
  -- Prévenir qui peut accorder (le matin : type « carnet. », pas d'urgence)
  perform notifier(array(select p.id from profils p where _place_argent(p.id) is not null and p.id <> auth.uid()
                           and (not dbl or _place_argent(p.id) is distinct from pl)),
    'carnet.depense_decision', 'Une dépense attend votre accord',
    left(btrim(p_libelle), 120) || ' : ' || to_char(round(p_montant, 2), 'FM999999990.00') || ' €' || case when dbl then ' (deux accords)' else '' end,
    '/admin#finances/depenses/a_valider', 'depense-decision:' || d, 1::smallint, false);
  return d;
end $$;

create or replace function public.annuler_depense(p_depense uuid, p_motif text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) trésorerie et présidence ; une dépense accordée à deux ne s'annule pas
declare d depenses;
begin
  if not voit_finances() then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  if coalesce(btrim(p_motif),'') = '' then raise exception 'Le motif est obligatoire.'; end if;
  select * into d from depenses where id = p_depense for update;
  if d.id is null or d.annule_le is not null then raise exception 'Dépense introuvable ou déjà annulée.'; end if;
  if d.depot_id is not null then
    raise exception 'Cette dépense en espèces est déjà déduite d''un dépôt : elle ne peut plus être annulée.'; end if;
  if d.valide_le is not null and d.double_accord then
    raise exception 'Cette dépense a été accordée par la présidence et la trésorière : elle ne s’annule pas.'; end if;
  update depenses set annule_le = now(), motif_annulation = left(btrim(p_motif), 200) where id = p_depense;
end $$;

-- ===================================================================================== §5 Deuil
-- Reconnaissance de la famille d'après le bénéficiaire écrit, moins bruyante : on ignore les noms portés par beaucoup de
-- membres (plus de 5 profils, et toujours Diémé et Kunda) ; « défunt / défunte » ne déclenche plus rien seul.
create or replace function public._deuil_benef_famille(p_dossier uuid, p_texte text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  -- (fin1) (integ2) R1
  with b as (select ' ' || _deuil_norm(p_texte) || ' ' as t),
  noms as (
    select distinct unnest(regexp_split_to_array(_deuil_norm(concat_ws(' ', o.defunt_nom, o.capitaine_nom,
             (select concat_ws(' ', prenom, nom) from profils where id = d.auteur_id),
             (select concat_ws(' ', prenom, nom) from profils where id = o.valideur_id),
             (select concat_ws(' ', prenom, nom) from profils where id = o.capitaine_id))), ' ')) as m
      from deuil_dossiers o join demandes d on d.id = o.demande_id where o.id = p_dossier),
  utiles as (
    select n.m from noms n
     where char_length(n.m) >= 3 and n.m not in ('dieme','kunda')
       and (select count(*) from profils p
             where position(' ' || n.m || ' ' in ' ' || _deuil_norm(concat_ws(' ', p.prenom, p.nom, p.nom_usage)) || ' ') > 0) <= 5)
  select _mots_famille(p_texte) or exists (select 1 from utiles, b where position(' ' || utiles.m || ' ' in b.t) > 0);
$$;

create or replace function public.deuil_noter_sortie(p_caisse uuid, p_nature text, p_montant numeric, p_beneficiaire text,
                                                     p_motif text default null, p_famille boolean default false)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) règle unique : au profit de la famille, ou à partir du seuil, décision à deux ; l'accord de celui qui propose compte ;
-- (fin1, vérif.) sous le seuil et sans famille : l'accord d'une autre personne, jamais celle qui note
-- (integ2) R1 : deux accords pour tout argent versé ou rendu à la famille
declare c deuil_caisses; dispo numeric; v uuid; fam boolean; dbl boolean; pl text := _place_argent(auth.uid());
begin
  if not _deuil_tresorerie() then raise exception 'Réservé à la trésorerie (trésorier, adjoint, présidence).'; end if;
  select * into c from deuil_caisses where id = p_caisse for update;
  if c.id is null then raise exception 'Caisse introuvable.'; end if;
  if p_nature not in ('depense','remboursement','soulagement') then raise exception 'Dépense, remboursement ou soulagement.'; end if;
  if p_montant is null or p_montant <= 0 then raise exception 'Indiquez un montant.'; end if;
  if char_length(btrim(coalesce(p_beneficiaire, ''))) < 2 then raise exception 'Indiquez à qui va l’argent.'; end if;
  -- Solde : seulement l'argent confié à la maison (une enveloppe remise à la famille n'est pas dans la caisse)
  select coalesce(sum(case when sens = 'entree' then montant else -montant end), 0) into dispo from deuil_mouvements
   where caisse_id = p_caisse and ((sens = 'entree' and statut = 'enregistre' and confie_a = 'maison') or (sens = 'sortie' and statut in ('enregistre','a_decider','decide')));
  if p_montant > dispo then raise exception 'Il reste % € dans cette caisse : la sortie ne peut pas dépasser ce montant.', round(dispo, 2); end if;
  fam := p_nature <> 'depense' or coalesce(p_famille, false) or _deuil_benef_famille(c.dossier_id, p_beneficiaire);
  dbl := fam or round(p_montant, 2) >= _seuil_double_accord();
  -- (vérif.) toute sortie attend une décision : petite et sans famille, l'accord d'une autre personne ; sinon deux accords
  insert into deuil_mouvements (caisse_id, sens, nature, origine, montant, note, statut, saisi_par, au_profit_famille, double_accord, accord_presidence, accord_tresorerie)
  values (p_caisse, 'sortie', p_nature, left(btrim(p_beneficiaire), 160), round(p_montant, 2), nullif(left(btrim(coalesce(p_motif, '')), 300), ''),
          'a_decider', auth.uid(), fam, dbl,
          case when dbl and pl = 'presidence' then auth.uid() end, case when dbl and pl = 'tresorerie' then auth.uid() end)
  returning id into v;
  -- Prévenir qui peut accorder : l'autre partie (deux accords : la proposition vaut l'accord de son auteur), ou toute autre
  -- personne de la trésorerie et de la présidence (un accord) ; le matin, jamais la nuit
  perform notifier(array(select id from profils where _place_argent(id) is not null and id <> auth.uid() and (not dbl or _place_argent(id) is distinct from pl)),
    'carnet.deuil_decision', 'Une décision à prendre pour une famille en deuil',
    case p_nature when 'remboursement' then 'Rembourser ce que la famille a avancé : ' when 'soulagement' then 'Soulager la famille : '
                  when 'depense' then case when fam then 'Dépense au profit de la famille : ' when dbl then 'Dépense à partir du seuil : '
                                           else 'Petite dépense de la caisse (un accord) : ' end end
      || to_char(round(p_montant, 2), 'FM999999990.00') || ' €.',
    '/admin#deuil', 'deuil-decision:' || v, 1::smallint, false);
  perform _deuil_journal('deuil : sortie notée', c.dossier_id, jsonb_build_object('nature', p_nature, 'famille', fam, 'deux_accords', dbl));
  return v;
end $$;

-- Le détail des caisses dit à qui c'est de décider, et ce qu'on attend
create or replace function public._deuil_caisses_json(p_dossier uuid, p_detail boolean, p_famille boolean) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  -- (fin1) a_moi_de_decider selon la règle unique ; attente ; propose_par_moi ; (vérif.) attente « une » : petite sortie, un accord
  -- (integ2) + au_profit_famille dans le détail ; solde « disponible » = argent confié à la maison
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'but', c.but, 'libelle', _deuil_libelle_but(c.but), 'close', c.close_le is not null, 'en_ligne', c.en_ligne,
      'entrees', coalesce((select sum(montant) from deuil_mouvements where caisse_id = c.id and sens = 'entree' and statut = 'enregistre'), 0),
      'sorties', coalesce((select sum(montant) from deuil_mouvements where caisse_id = c.id and sens = 'sortie' and statut in ('enregistre','decide')), 0),
      'en_attente', coalesce((select sum(montant) from deuil_mouvements where caisse_id = c.id and statut = 'a_decider'), 0),
      'remis_famille', coalesce((select sum(montant) from deuil_mouvements where caisse_id = c.id and sens = 'entree' and statut = 'enregistre' and confie_a = 'famille'), 0),
      'enveloppes', (select count(*) from deuil_mouvements where caisse_id = c.id and nature = 'enveloppe' and statut = 'enregistre'),
      'origines', case when p_famille or p_detail then coalesce((select jsonb_agg(jsonb_build_object('origine', m.origine,
                        'montant', case when p_detail or m.accord_montrer then m.montant end) order by m.le)
                     from deuil_mouvements m where m.caisse_id = c.id and m.nature = 'enveloppe' and m.statut = 'enregistre'), '[]') end,
      'mouvements', case when p_detail then coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sens', m.sens, 'nature', m.nature, 'origine', m.origine,
                        'montant', m.montant, 'moyen', m.moyen, 'confie_a', m.confie_a, 'recu', m.recu, 'note', m.note, 'accord_montrer', m.accord_montrer,
                        'statut', m.statut, 'le', m.le, 'saisi_par', nom_affiche(m.saisi_par), 'motif_refus', m.motif_refus,
                        'accord_presidence', m.accord_presidence is not null, 'accord_tresorerie', m.accord_tresorerie is not null,
                        'au_profit_famille', m.au_profit_famille, 'double_accord', m.double_accord,
                        'propose_par_moi', m.saisi_par = auth.uid(),
                        'attente', case when m.statut = 'a_decider' then
                                     case when not m.double_accord then 'une'
                                          when m.accord_presidence is null and m.accord_tresorerie is null then 'presidence_tresorerie'
                                          when m.accord_presidence is null then 'presidence' when m.accord_tresorerie is null then 'tresorerie' end end,
                        'a_moi_de_decider', m.statut = 'a_decider' and m.saisi_par is distinct from auth.uid()
                                            and auth.uid() is distinct from m.accord_presidence and auth.uid() is distinct from m.accord_tresorerie
                                            and ((not m.double_accord and _place_argent(auth.uid()) is not null)
                                              or (m.double_accord and _place_argent(auth.uid()) = 'presidence' and m.accord_presidence is null)
                                              or (m.double_accord and _place_argent(auth.uid()) = 'tresorerie' and m.accord_tresorerie is null))) order by m.le desc)
                     from deuil_mouvements m where m.caisse_id = c.id), '[]') end
    ) order by array_position(array['reception','rapatriement','voyage','quarante'], c.but)), '[]')
  from deuil_caisses c where c.dossier_id = p_dossier;
$$;

-- ===================================================================================== §6 Cagnottes
create or replace function public.demander_sortie_cagnotte(p_cagnotte uuid, p_enveloppe text, p_montant numeric, p_mode text, p_beneficiaire text, p_motif text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) l'accord de celui qui propose compte pour son rôle (présidence ou trésorerie)
declare c cagnottes; dispo numeric; nouvel uuid; ref profils; pl text := _place_argent(auth.uid());
begin
  if not _peut_gerer_cagnottes() then raise exception 'Réservé au gouvernement, à la trésorerie et au pôle Solidarité.'; end if;
  select * into c from cagnottes where id = p_cagnotte for update;
  if c.id is null then raise exception 'Cagnotte introuvable.'; end if;
  if p_enveloppe not in ('courses','obseques','apres') then raise exception 'Choisissez une enveloppe.'; end if;
  if p_mode not in ('facture','virement_referent') then raise exception 'Choisissez : payer une facture ou virer au référent.'; end if;
  if p_montant is null or p_montant <= 0 then raise exception 'Indiquez un montant.'; end if;
  select coalesce(sum(case when sens = 'remboursement' then -montant else montant end), 0) into dispo from paiements where cagnotte_id = c.id and enveloppe = p_enveloppe;
  dispo := dispo - coalesce((select sum(montant) from cagnotte_sorties where cagnotte_id = c.id and enveloppe = p_enveloppe and statut in ('a_valider','validee','payee')), 0);
  if p_montant > dispo then raise exception 'Il reste % € dans cette enveloppe : la sortie ne peut pas dépasser ce montant.', round(dispo, 2); end if;
  if p_mode = 'virement_referent' then select * into ref from profils where id = c.referent_id; end if;
  insert into cagnotte_sorties (cagnotte_id, enveloppe, montant, mode, beneficiaire, motif, demande_par, president_par, president_le, tresorier_par, tresorier_le)
  values (c.id, p_enveloppe, round(p_montant, 2), p_mode,
          case when p_mode = 'virement_referent' then btrim(coalesce(ref.prenom, '') || ' ' || coalesce(ref.nom, '')) || ' (référent)' else btrim(coalesce(p_beneficiaire, '')) end,
          nullif(btrim(coalesce(p_motif, '')), ''), auth.uid(),
          case when pl = 'presidence' then auth.uid() end, case when pl = 'presidence' then now() end,
          case when pl = 'tresorerie' then auth.uid() end, case when pl = 'tresorerie' then now() end)
  returning id into nouvel;
  return nouvel;
end $$;

-- Prévenir seulement qui doit encore accorder
create or replace function public._notif_cagnotte_sortie() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
declare c cagnottes; dest uuid[]; quoi text;
begin
  begin
    select * into c from cagnottes where id = new.cagnotte_id;
    quoi := 'Cagnotte « ' || coalesce(c.titre, '') || ' » : ' || to_char(new.montant, 'FM999999990.00') || ' €'
            || case new.enveloppe when 'obseques' then ' (obsèques)' when 'courses' then ' (courses)' else '' end;
    if tg_op = 'INSERT' then
      select array_agg(id) into dest from profils
       where id is distinct from new.demande_par
         and ((_place_argent(id) = 'presidence' and new.president_par is null) or (_place_argent(id) = 'tresorerie' and new.tresorier_par is null));
      if dest is null then select array_agg(id) into dest from profils where role in ('gouvernement','admin'); end if;
      perform notifier(dest, 'cagnotte.sortie_a_valider', 'Sortie d’argent à valider', quoi,
        '/admin#finances/cagnottes', 'sortie:' || new.id || ':a_valider', 2::smallint);
    elsif new.statut is distinct from old.statut and new.statut in ('validee','refusee','payee') and new.demande_par is not null then
      perform notifier(array[new.demande_par], 'cagnotte.sortie_decision',
        case new.statut when 'validee' then 'Sortie d’argent validée' when 'payee' then 'Sortie d’argent payée'
                        else 'Sortie d’argent refusée' end,
        quoi || case when new.statut = 'refusee' then coalesce(' · ' || left(new.refus_motif, 100), '') else '' end,
        '/admin#finances/cagnottes', 'sortie:' || new.id || ':' || new.statut, 1::smallint);
    end if;
  exception when others then raise log '_notif_cagnotte_sortie : %', sqlerrm;
  end;
  return null;
end $$;

create or replace function public.marquer_sortie_payee(p_sortie uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
begin
  if not voit_finances() then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  update cagnotte_sorties set statut = 'payee', paye_le = now(), paye_par = auth.uid() where id = p_sortie and statut = 'validee';
  if not found then raise exception 'La sortie doit d’abord être accordée par la présidence et la trésorière.'; end if;
end $$;

create or replace function public.cloturer_cagnotte(p_cagnotte uuid, p_ouvrir boolean default false, p_motif text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) trésorerie et présidence
declare c cagnottes; nb int; solde numeric;
begin
  if not voit_finances() then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  select * into c from cagnottes where id = p_cagnotte for update;
  if c.id is null then raise exception 'Cagnotte introuvable.'; end if;
  if not coalesce(p_ouvrir, false) then
    select count(*) into nb from cagnotte_sorties where cagnotte_id = c.id and statut in ('a_valider','validee');
    if nb > 0 then
      raise exception 'Il reste % sortie(s) d’argent à valider ou à payer : traitez-les avant de clôturer.', nb;
    end if;
    select coalesce(sum(case when sens = 'remboursement' then -montant else montant end), 0) into solde from paiements where cagnotte_id = c.id;
    solde := solde - coalesce((select sum(montant) from cagnotte_sorties where cagnotte_id = c.id and statut in ('validee','payee')), 0);
    if solde <> 0 then
      if char_length(btrim(coalesce(p_motif, ''))) < 10 then
        raise exception 'Il reste % € dans la cagnotte. Pour la clôturer quand même, écrivez ce que devient cet argent (10 caractères au moins).', round(solde, 2);
      end if;
      insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
      values (auth.uid(), nom_affiche(auth.uid()), 'cloture_avec_solde', 'cagnotte', c.id::text,
              jsonb_build_object('solde', round(solde, 2), 'motif', left(btrim(p_motif), 500)));
    end if;
  end if;
  update cagnottes set statut = case when p_ouvrir then 'ouverte' else 'close' end, close_le = case when p_ouvrir then null else now() end where id = p_cagnotte;
end $$;

-- Les noms des donateurs : trésorerie et présidence seulement
create or replace function public.dons_cagnotte(p_cagnotte uuid)
returns table(numero_recu text, donateur text, montant numeric, enveloppe text, moyen moyen_paiement, le timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (fin1)
declare noms boolean := voit_finances();
begin
  if not _peut_gerer_cagnottes() then raise exception 'Réservé au gouvernement, à la trésorerie et au pôle Solidarité.'; end if;
  return query select p.numero_recu, case when noms then p.payeur_nom end, p.montant, p.enveloppe, p.moyen, p.created_at
    from paiements p where p.cagnotte_id = p_cagnotte and p.sens = 'encaissement' order by p.created_at desc;
end $$;

-- ===================================================================================== §7 Lecture de l'argent
create or replace function public._export_comptable_brut(p_debut date, p_fin date)
returns table(journal text, date_ecriture date, piece text, compte text, libelle_compte text, libelle text, debit numeric, credit numeric, analytique text, tiers text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
-- (fin1) voit_finances() seulement
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  return query
  with pc as (select * from plan_comptable),
  pay as (select x.*, (x.created_at at time zone 'Europe/Paris')::date jour,
                 t.compte tc, t.libelle tl, coalesce(t.journal, 'BQ') tj, pr.compte pcpt, pr.libelle pl,
                 case when x.note is not null and x.note <> coalesce(x.payeur_nom, '') then x.note else coalesce(pr.libelle, x.objet::text) end
                   || coalesce(' – ' || x.payeur_nom, '') lib
            from paiements x
            left join pc t on t.cle = 'tresorerie:' || case when x.sens = 'remboursement' and x.moyen = 'cheque' then 'banque' else x.moyen::text end
            left join pc pr on pr.cle = 'produit:' || x.objet::text
           where (x.created_at at time zone 'Europe/Paris')::date between p_debut and p_fin),
  dep as (select de.*, case when de.moyen = 'cheque' then 'banque' else de.moyen end tk
            from depenses de
           where de.valide_le is not null and de.annule_le is null and de.date_depense between p_debut and p_fin)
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
  order by 2, 3, 7 desc, 4;
end $$;

create or replace function public.finances_tableau(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (fin1) voit_finances() seulement (le gouvernement : finances_agregats)
declare res jsonb;
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  with p as (select *, case when sens = 'encaissement' then montant else -montant end as net,
                    (created_at at time zone 'Europe/Paris')::date as jour from paiements),
       pp as (select * from p where jour between p_debut and p_fin),
       d as (select * from depenses where valide_le is not null and annule_le is null and date_depense between p_debut and p_fin),
       ed as (select coalesce(sum(ecart), 0) e from depots where date_depot between p_debut and p_fin)
  select jsonb_build_object(
    'periode', jsonb_build_object('debut', p_debut, 'fin', p_fin),
    'recettes', coalesce((select sum(montant) from pp where sens = 'encaissement'), 0),
    'remboursements', coalesce((select sum(montant) from pp where sens = 'remboursement'), 0),
    'recettes_nettes', coalesce((select sum(net) from pp), 0),
    'depenses', coalesce((select sum(montant) from d), 0),
    'resultat', coalesce((select sum(net) from pp), 0) - coalesce((select sum(montant) from d), 0) + (select e from ed),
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
                 - coalesce((select sum(montant) from depenses where moyen = 'especes' and depot_id is null and valide_le is not null and annule_le is null), 0),
        'cheques', coalesce((select sum(montant) from p where moyen = 'cheque' and sens = 'encaissement' and depose_en_banque_le is null), 0),
        'plus_ancien', (select min(jour) from p where moyen in ('especes','cheque') and sens = 'encaissement' and depose_en_banque_le is null)),
    'depenses_a_valider', (select count(*) from depenses where valide_le is null and annule_le is null),
    'ecarts', jsonb_build_object(
        'depots', (select e from ed),
        'clotures', coalesce((select sum(ecart) from clotures where jour between p_debut and p_fin), 0)),
    'adhesion', jsonb_build_object(
        'cartes_actives', (select count(*) from profils where carte_valide(id)),
        'cotisants_a_jour', (select count(*) from profils where formule in ('cotisant','senior') and cotisation_a_jour_jusquau >= current_date),
        'cotisations_mensuelles_attendues', coalesce((select sum(case formule when 'senior' then 10 else 30 end) from profils
             where formule in ('cotisant','senior') and carte_valide(id)), 0))
  ) into res;
  return res;
end $$;

-- (vérif.) Le calcul du fonds de solidarité est interne (_etat_fonds) : etat_fonds le donne à voit_finances() seulement, et
-- avenir_tableau (la commission du fonds d'avenir, qui décide des aides) le lit sans passer par etat_fonds. Sans cela, fin1
-- fermait à toute la commission sans fonction financière l'écran du fonds d'avenir et la signature d'une décision.
create or replace function public._etat_fonds(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (fin1) calcul seul, sans contrôle d'accès : fonction interne
declare part numeric := coalesce(nullif((select valeur from reglages where cle = 'part_fonds_pct'), '')::numeric, 50) / 100;
        reserve numeric := coalesce(nullif((select valeur from reglages where cle = 'reserve_fonds_pct'), '')::numeric, 30) / 100;
        cot_periode numeric; cot_total numeric; aides_periode numeric; aides_total numeric; solde numeric;
begin
  select coalesce(sum(case when sens = 'remboursement' then -montant else montant end) filter (where created_at::date between p_debut and p_fin), 0),
         coalesce(sum(case when sens = 'remboursement' then -montant else montant end) filter (where created_at::date <= p_fin), 0)
    into cot_periode, cot_total
    from paiements where objet in ('carte','cotisation_mensuelle','cotisation_senior');
  select coalesce(sum(montant) filter (where date_depense between p_debut and p_fin), 0), coalesce(sum(montant) filter (where date_depense <= p_fin), 0)
    into aides_periode, aides_total
    from depenses where categorie = 'aides' and valide_le is not null and annule_le is null;
  solde := round(cot_total * part, 2) - aides_total;
  return jsonb_build_object(
    'part_pct', part * 100, 'reserve_pct', reserve * 100,
    'cotisations_periode', cot_periode, 'entrees_periode', round(cot_periode * part, 2), 'aides_periode', aides_periode,
    'entrees_total', round(cot_total * part, 2), 'aides_total', aides_total, 'solde', solde,
    'reserve', round(greatest(solde, 0) * reserve, 2), 'disponible', round(solde - greatest(solde, 0) * reserve, 2));
end $$;
revoke all on function public._etat_fonds(date, date) from public, anon, authenticated;

create or replace function public.etat_fonds(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (fin1) voit_finances() seulement
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
  return _etat_fonds(p_debut, p_fin);
end $$;

-- (vérif.) avenir_tableau lit le calcul interne (retouche ciblée, rejouable ; la commission garde son écran)
do $retouche_tableau$
declare d text; k int;
  cherche constant text := 'f := etat_fonds(';
  remplace constant text := 'f := /* (fin1) */ _etat_fonds(';
begin
  select pg_get_functiondef('public.avenir_tableau()'::regprocedure) into d;
  if position(remplace in d) > 0 then return; end if;
  k := (length(d) - length(replace(d, cherche, ''))) / length(cherche);
  if k <> 1 then raise exception 'fin1 : retouche de avenir_tableau : « % » trouvé % fois. Rien n''est écrit.', cherche, k; end if;
  execute replace(d, cherche, remplace);
end $retouche_tableau$;

create or replace function public.rapport_ag(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (fin1) voit_finances() seulement (le gouvernement : finances_agregats)
begin
  if not voit_finances() then raise exception 'Réservé au trésorier, à son adjoint et à la présidence.'; end if;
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
end $$;

-- (vérif.) Si v9_demo_inscriptions_essai.sql est déjà en place (colonne inscriptions.essai), on remet sa retouche de
-- rapport_ag (participants et présents sans les essais), à l'identique de son § 6 bis : l'ordre des deux fichiers est libre.
do $retouche_demo$
declare d text; r record; k int;
  frag constant text := ' and not i.essai /* v9_demo_inscriptions_essai */';
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inscriptions' and column_name = 'essai') then
    return; end if;
  for r in select * from (values
      ('where i.annulee_le is null and e.statut = ''publie''', 'where i.annulee_le is null' || frag || ' and e.statut = ''publie'''),
      ('where i.pointe_le is not null and e.statut = ''publie''', 'where i.pointe_le is not null' || frag || ' and e.statut = ''publie''')) t(cherche, remplace)
  loop
    select pg_get_functiondef('public.rapport_ag(date,date)'::regprocedure) into d;
    if position(r.remplace in d) > 0 then continue; end if;
    k := (length(d) - length(replace(d, r.cherche, ''))) / length(r.cherche);
    if k <> 1 then raise exception 'fin1 : retouche « essai » de rapport_ag : « % » trouvé % fois. Rien n''est écrit.', r.cherche, k; end if;
    execute replace(d, r.cherche, r.remplace);
  end loop;
end $retouche_demo$;

-- Le gouvernement : des agrégats non nominatifs (aucun nom, aucun reçu, aucune ligne ; familles aidées masquées sous 3 ;
-- fonds de solidarité arrondi à la centaine ; ni dépôts, ni écarts, ni caisses de deuil en détail).
create or replace function public.finances_agregats(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (fin1)
declare part numeric := coalesce(nullif((select valeur from reglages where cle = 'part_fonds_pct'), '')::numeric, 50) / 100;
        res jsonb; nb_fam int; fonds numeric;
begin
  if not (voit_finances() or est_gouvernement()) then raise exception 'Réservé au gouvernement, à la trésorerie et à la présidence.'; end if;
  select (select count(*) from depenses where (categorie = 'aides' or au_profit_famille) and valide_le is not null and annule_le is null and date_depense between p_debut and p_fin)
       + (select count(*) from cagnotte_sorties where statut in ('validee','payee') and (demande_le at time zone 'Europe/Paris')::date between p_debut and p_fin)
       + (select count(*) from deuil_mouvements where sens = 'sortie' and au_profit_famille and statut = 'decide' and (le at time zone 'Europe/Paris')::date between p_debut and p_fin)
    into nb_fam;
  select round((coalesce((select sum(case when sens = 'remboursement' then -montant else montant end) from paiements
                          where objet in ('carte','cotisation_mensuelle','cotisation_senior') and created_at::date <= p_fin), 0) * part
                - coalesce((select sum(montant) from depenses where categorie = 'aides' and valide_le is not null and annule_le is null and date_depense <= p_fin), 0)) / 100) * 100
    into fonds;
  with pp as (select objet::text objet, pole_id, case when sens = 'encaissement' then montant else -montant end net from paiements
               where (created_at at time zone 'Europe/Paris')::date between p_debut and p_fin),
       d as (select categorie, pole_id, montant from depenses where valide_le is not null and annule_le is null and date_depense between p_debut and p_fin)
  select jsonb_build_object(
    'periode', jsonb_build_object('debut', p_debut, 'fin', p_fin),
    'recettes_nettes', round(coalesce((select sum(net) from pp), 0)),
    'depenses', round(coalesce((select sum(montant) from d), 0)),
    'resultat', round(coalesce((select sum(net) from pp), 0) - coalesce((select sum(montant) from d), 0)),
    'recettes_par_objet', coalesce((select jsonb_object_agg(objet, round(s)) from (select objet, sum(net) s from pp group by 1) z), '{}'),
    'recettes_par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id, 'sans_pole'), round(s)) from (select pole_id, sum(net) s from pp group by 1) z), '{}'),
    'depenses_par_categorie', coalesce((select jsonb_object_agg(categorie, round(s)) from (select categorie, sum(montant) s from d group by 1) z), '{}'),
    'depenses_par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id, 'sans_pole'), round(s)) from (select pole_id, sum(montant) s from d group by 1) z), '{}'),
    'familles_aidees', case when nb_fam between 1 and 2 then null else nb_fam end,
    'familles_aidees_masque', nb_fam between 1 and 2,
    'fonds_solidarite_arrondi', fonds,
    'seuil_double_accord', _seuil_double_accord()) into res;
  return res;
end $$;

-- Un pôle : son budget (à venir avec le lot Budget) et ses dépenses, sans données nominatives sensibles. Les aides et
-- dépenses au profit d'une famille ne sont données qu'en total. Le gouvernement : les totaux seulement.
create or replace function public.finances_pole(p_pole text, p_annee int default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (fin1)
declare tout boolean := voit_finances(); dir boolean; gouv boolean := est_gouvernement();
        a int := coalesce(p_annee, extract(year from now() at time zone 'Europe/Paris')::int); nb int; tot numeric; res jsonb;
begin
  if p_pole is null or not exists (select 1 from poles where id = p_pole) then raise exception 'Pôle inconnu.'; end if;
  dir := dirige_le_pole(p_pole);
  if not (tout or dir or gouv) then raise exception 'Réservé à la direction du pôle, à la trésorerie et à la présidence.'; end if;
  select count(*), coalesce(sum(montant), 0) into nb, tot from depenses
   where pole_id = p_pole and (au_profit_famille or categorie = 'aides') and valide_le is not null and annule_le is null
     and extract(year from date_depense) = a;
  select jsonb_build_object(
    'pole', p_pole, 'annee', a, 'seuil_double_accord', _seuil_double_accord(), 'budget', null,
    'accordees', coalesce((select sum(montant) from depenses where pole_id = p_pole and valide_le is not null and annule_le is null and extract(year from date_depense) = a), 0),
    'en_attente', (select count(*) from depenses where pole_id = p_pole and valide_le is null and annule_le is null),
    'aides_familles', jsonb_build_object('nb', case when not (tout or dir) and nb between 1 and 2 then null else nb end, 'total', tot,
                                         'masque', not (tout or dir) and nb between 1 and 2),
    'recettes_activites', coalesce((select sum(case when sens = 'encaissement' then montant else -montant end) from paiements
                                     where pole_id = p_pole and objet = 'evenement' and extract(year from created_at at time zone 'Europe/Paris') = a), 0),
    'lignes', case when tout or dir then coalesce((select jsonb_agg(jsonb_build_object(
                   'id', x.id, 'date', x.date_depense, 'libelle', x.libelle, 'categorie', x.categorie, 'montant', x.montant,
                   'etat', case when x.annule_le is not null then 'annulee' when x.valide_le is not null then 'accordee' else 'proposee' end,
                   'attente', case when x.valide_le is null and x.annule_le is null then
                                case when not x.double_accord then 'une'
                                     when x.accord_presidence is null and x.accord_tresorerie is null then 'presidence_tresorerie'
                                     when x.accord_presidence is null then 'presidence' else 'tresorerie' end end,
                   'double_accord', x.double_accord, 'justificatif', x.justificatif is not null, 'de_moi', x.saisi_par = auth.uid())
                   order by x.date_depense desc, x.created_at desc)
                 from (select * from depenses where pole_id = p_pole and not au_profit_famille and categorie <> 'aides'
                        order by date_depense desc, created_at desc limit 100) x), '[]'::jsonb) end
  ) into res;
  return res;
end $$;

-- ===================================================================================== §8 Autres gestes sur l'argent
create or replace function public.clore_exercice(p_id integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) un acte de la trésorière et de la présidence
declare e exercices;
begin
  if not voit_finances() then raise exception 'La clôture de l’exercice revient à la trésorerie et à la présidence.'; end if;
  select * into e from exercices where id = p_id for update;
  if e.id is null then raise exception 'Exercice introuvable.'; end if;
  if e.clos_le is not null then raise exception 'Cet exercice est déjà clos.'; end if;
  if e.fin >= current_date then raise exception 'On ne clôt un exercice qu’après sa dernière journée (%).', to_char(e.fin, 'DD/MM/YYYY'); end if;
  if exists(select 1 from paiements where exercice_id = e.id and moyen in ('especes','cheque') and depose_en_banque_le is null and sens = 'encaissement') then
    raise exception 'Des espèces ou des chèques de cet exercice ne sont pas encore déposés en banque.';
  end if;
  update exercices set clos_le = now(), clos_par = auth.uid() where id = e.id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'clore_exercice', 'exercice', e.id::text, jsonb_build_object('libelle', e.libelle));
end $$;

create or replace function public.cloturer_caisse(p_compte numeric, p_jour date default current_date, p_personne uuid default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) sa propre caisse ; celle d'un autre : trésorerie et présidence
declare qui uuid := coalesce(p_personne, auth.uid()); att numeric; c clotures;
begin
  if auth.uid() is null or not (qui = auth.uid() or voit_finances()) then raise exception 'Réservé à la trésorerie'; end if;
  select coalesce(sum(case when sens = 'encaissement' then montant else -montant end), 0) into att
    from paiements where encaisse_par = qui and moyen = 'especes' and (created_at at time zone 'Europe/Paris')::date = p_jour;
  insert into clotures (jour, personne_id, attendu, compte, note) values (p_jour, qui, att, p_compte, p_note) returning * into c;
  return jsonb_build_object('attendu', c.attendu, 'compte', c.compte, 'ecart', c.ecart);
end $$;

create or replace function public.enregistrer_depot(p_ids uuid[], p_date date, p_montant_compte numeric, p_reference text default null, p_banque text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) qui encaisse dépose ses propres espèces et chèques ; le reste (et les dépenses en espèces) : trésorerie et présidence
declare d uuid; enc numeric; sorties numeric; att numeric; moy text; n int; nb_enc int; tout boolean := voit_finances();
begin
  if not (tout or est_tresorerie()) then raise exception 'Réservé à la trésorerie et au bureau'; end if;
  if not tout then
    if exists (select 1 from paiements where id = any(p_ids) and depose_en_banque_le is null and encaisse_par is distinct from auth.uid()) then
      raise exception 'Vous déposez seulement les espèces et les chèques que vous avez encaissés vous-même.'; end if;
    if exists (select 1 from depenses where id = any(p_ids)) then
      raise exception 'Les dépenses en espèces se déduisent par la trésorière.'; end if;
  end if;
  select coalesce(sum(montant), 0), min(moyen::text), count(distinct moyen), count(*) into enc, moy, n, nb_enc
    from paiements where id = any(p_ids) and depose_en_banque_le is null and sens = 'encaissement' and moyen in ('especes','cheque');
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
  if p_date is not null and p_date < (select max((created_at at time zone 'Europe/Paris')::date) from paiements
                                       where id = any(p_ids) and depose_en_banque_le is null) then
    raise exception 'La date du dépôt est antérieure à un reçu sélectionné.';
  end if;
  insert into depots (date_depot, moyen, montant_attendu, montant_compte, reference, banque, note)
  values (coalesce(p_date, current_date), moy, att, coalesce(p_montant_compte, att), p_reference, p_banque, p_note)
  returning id into d;
  update paiements set depose_en_banque_le = coalesce(p_date, current_date), depot_id = d
   where id = any(p_ids) and depose_en_banque_le is null
     and ((sens = 'encaissement' and moyen::text = moy) or (moy = 'especes' and sens = 'remboursement' and moyen = 'especes'));
  if moy = 'especes' then
    update depenses set depot_id = d where id = any(p_ids) and depot_id is null and moyen = 'especes' and valide_le is not null and annule_le is null;
  end if;
  return d;
end $$;

create or replace function public.rembourser(p_paiement uuid, p_motif text, p_montant numeric default null, p_moyen moyen_paiement default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) trésorerie et présidence ; direction du pôle pour ses activités ; qui a encaissé, le jour même et avant le dépôt
declare o paiements; r paiements; deja numeric; total boolean; fin date; avant date;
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
end $$;

create or replace function public.paiements_inscription(p_inscription uuid)
returns table(id uuid, numero_recu text, montant numeric, moyen moyen_paiement, created_at timestamptz, pole_id text, objet objet_paiement, payeur_nom text, inscription_id uuid, deja_rembourse numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
-- (fin1) trésorerie et présidence, ou direction du pôle qui organise
declare i inscriptions;
begin
  select * into i from inscriptions where inscriptions.id = p_inscription;
  if i.id is null then raise exception 'Inscription introuvable.'; end if;
  if not (voit_finances() or (peut_gerer_evenement(i.evenement_id)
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

-- Fonds d'avenir : la commission décide ; le versement suit la règle unique (qui prépare + qui valide = présidence + trésorerie)
create or replace function public.preparer_versement_avenir(p_id uuid, p_part text, p_montant numeric, p_prestataire text, p_reference text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) préparer vaut l'accord de son rôle : trésorerie ou présidence
declare d dossiers_avenir; deja numeric; v uuid; plafond numeric;
begin
  if _place_argent(auth.uid()) is null then raise exception 'Réservé à la trésorerie et à la présidence.'; end if;
  select * into d from dossiers_avenir where id = p_id;
  if d.id is null or d.statut not in ('accorde','accorde_partiel','verse','en_remboursement') then raise exception 'Le dossier n’est pas accordé.'; end if;
  if p_part not in ('aide','pret') then raise exception 'Part inconnue.'; end if;
  if coalesce(trim(p_prestataire),'') = '' then raise exception 'Indiquez à qui l’argent est versé (auto-école, école, bailleur…). Jamais d’espèces à la personne.'; end if;
  select coalesce(sum(montant),0) into deja from versements_avenir where dossier_id = p_id and part = p_part;
  plafond := case p_part when 'aide' then d.montant_aide else d.montant_pret end;
  if deja + p_montant > plafond then
    raise exception 'Ce versement dépasse le montant accordé pour cette part.'; end if;
  insert into versements_avenir (dossier_id, part, montant, prestataire, reference, prepare_par)
  values (p_id, p_part, p_montant, trim(p_prestataire), nullif(trim(coalesce(p_reference,'')),''), auth.uid()) returning id into v;
  return v;
end $$;

create or replace function public.valider_versement_avenir(p_versement uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1) règle unique : la personne qui prépare et celle qui valide sont l'une de la présidence, l'autre de la trésorerie
declare v versements_avenir; d dossiers_avenir; dep uuid; pl text := _place_argent(auth.uid()); pp text;
begin
  if pl is null then raise exception 'Réservé à la présidence et à la trésorerie.'; end if;
  select * into v from versements_avenir where id = p_versement for update;
  if v.id is null or v.valide_le is not null then raise exception 'Versement introuvable ou déjà validé.'; end if;
  if v.prepare_par = auth.uid() then raise exception 'Double validation : une autre personne que celle qui a préparé le versement doit le valider.'; end if;
  pp := _place_argent(v.prepare_par);
  if pp is null then raise exception 'La personne qui a préparé ce versement n’est plus à la trésorerie ni à la présidence : faites-le préparer de nouveau.'; end if;
  if pp = pl then
    raise exception 'Ce versement a été préparé par la %. Il faut l’accord de la %.',
      case pp when 'presidence' then 'présidence' else 'trésorerie' end, case pp when 'presidence' then 'trésorière' else 'présidence' end; end if;
  select * into d from dossiers_avenir where id = v.dossier_id;
  if v.part = 'aide' then
    insert into depenses (date_depense, montant, categorie, libelle, fournisseur, moyen, reference, saisi_par, valide_le, valide_par,
                          au_profit_famille, double_accord, accord_presidence, accord_presidence_le, accord_tresorerie, accord_tresorerie_le)
    values (current_date, v.montant, 'aides', 'Fonds d’avenir ' || coalesce(d.numero,'') || ' — part donnée', v.prestataire, 'virement', v.reference,
            v.prepare_par, now(), auth.uid(), true, true,
            case when pl = 'presidence' then auth.uid() else v.prepare_par end, now(),
            case when pl = 'tresorerie' then auth.uid() else v.prepare_par end, now())
    returning id into dep;
  end if;
  update versements_avenir set valide_par = auth.uid(), valide_le = now(), depense_id = dep where id = v.id;
  update dossiers_avenir set statut = case when d.montant_pret > 0 then 'en_remboursement' else 'verse' end, updated_at = now()
   where id = d.id and statut in ('accorde','accorde_partiel','verse');
end $$;

-- ===================================================================================== §8 bis Fonctions qui ouvrent l'argent (vérif.)
-- Un administrateur nomme aux postes du bureau (definir_acces, passation_bureau, ou en direct). Mais personne ne se donne à
-- soi-même une place dans le double accord (président, vice-président, trésorier, adjoint) : sinon un seul administrateur
-- lirait tout l'argent et, avec un second compte, donnerait les deux accords. Un autre administrateur fait la nomination.
create or replace function public._fin1_fonction_argent_garde() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (fin1)
begin
  if auth.uid() is not null and new.id = auth.uid() and new.fonction_bureau is distinct from old.fonction_bureau
     and new.fonction_bureau in ('president','vice_president','tresorier','tresorier_adjoint') then
    raise exception 'Une fonction qui donne accès à l’argent (présidence, trésorerie) ne se donne pas à soi-même : demandez à un autre administrateur.';
  end if;
  return new;
end $$;
drop trigger if exists profils_zfin1_fonction_argent on public.profils;
create trigger profils_zfin1_fonction_argent before update of fonction_bureau on public.profils
  for each row execute function public._fin1_fonction_argent_garde();

-- (vérif.) Le détail d'un dossier du fonds d'avenir dit la place de qui a préparé chaque versement (présidence ou
-- trésorerie) : l'écran ne montre « Valider » qu'à l'autre partie (le vice-président ne voit plus un bouton refusé sur un
-- versement préparé par le président). Retouche ciblée de dossier_avenir_detail, rejouable.
do $retouche_avenir$
declare d text; k int;
  cherche constant text := '''prepare_moi'', v.prepare_par = auth.uid(),';
  remplace constant text := '''prepare_moi'', v.prepare_par = auth.uid(), ''prepare_place'', _place_argent(v.prepare_par) /* (fin1) */,';
begin
  select pg_get_functiondef('public.dossier_avenir_detail(uuid)'::regprocedure) into d;
  if position(remplace in d) > 0 then return; end if;
  k := (length(d) - length(replace(d, cherche, ''))) / length(cherche);
  if k <> 1 then raise exception 'fin1 : retouche de dossier_avenir_detail : « % » trouvé % fois. Rien n''est écrit.', cherche, k; end if;
  execute replace(d, cherche, remplace);
end $retouche_avenir$;

-- ===================================================================================== §9 Politiques de lecture
drop policy if exists r_depenses on public.depenses;
create policy r_depenses on public.depenses for select using (
  voit_finances() or saisi_par = auth.uid()
  or (dirige_le_pole(pole_id) and not au_profit_famille and categorie <> 'aides'));   -- (fin1)
drop policy if exists r_depots on public.depots;
create policy r_depots on public.depots for select using (voit_finances());
drop policy if exists r_clotures on public.clotures;
create policy r_clotures on public.clotures for select using (voit_finances() or personne_id = auth.uid());
drop policy if exists r_plan on public.plan_comptable;
create policy r_plan on public.plan_comptable for select using (voit_finances());
drop policy if exists w_plan on public.plan_comptable;
create policy w_plan on public.plan_comptable for update using (voit_finances()) with check (voit_finances());
drop policy if exists r_rappels_carte on public.rappels_carte;
create policy r_rappels_carte on public.rappels_carte for select to authenticated using (profil_id = auth.uid() or voit_finances());
drop policy if exists r_cagnotte_sorties_bureau on public.cagnotte_sorties;
drop policy if exists r_cagnotte_sorties on public.cagnotte_sorties;
create policy r_cagnotte_sorties on public.cagnotte_sorties for select using (
  voit_finances() or demande_par = auth.uid()
  or exists (select 1 from cagnottes c where c.id = cagnotte_sorties.cagnotte_id and c.referent_id = auth.uid()));
do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists justif_lecture on storage.objects';
    execute $p$create policy justif_lecture on storage.objects for select to authenticated
             using (bucket_id = 'justificatifs' and (public.voit_finances() or owner = auth.uid()))$p$;
  end if;
end $$;

-- ===================================================================================== §10 Droits des fonctions
revoke all on function public._place_argent(uuid), public._seuil_double_accord(), public._reglage_seuil_garde(), public._mots_famille(text),
  public._fin1_controle_decision(boolean, uuid, uuid, uuid, uuid), public._depense_garde(), public._cagnotte_sortie_garde(),
  public._deuil_mouvement_garde(), public._deuil_benef_famille(uuid, text), public._deuil_caisses_json(uuid, boolean, boolean),
  public._export_comptable_brut(date, date), public._notif_cagnotte_sortie(), public._fin1_fonction_argent_garde() from public, anon, authenticated;
grant execute on function public._place_argent(uuid), public._seuil_double_accord(), public._mots_famille(text),
  public._deuil_benef_famille(uuid, text), public._deuil_caisses_json(uuid, boolean, boolean), public._export_comptable_brut(date, date) to service_role;
revoke all on function public.decider_sortie(text, uuid, boolean, text), public.regler_seuil_double_accord(numeric),
  public.finances_agregats(date, date), public.finances_pole(text, integer),
  public.ajouter_depense(date, numeric, text, text, text, text, text, text, text, uuid, boolean) from public, anon;
grant execute on function public.decider_sortie(text, uuid, boolean, text), public.regler_seuil_double_accord(numeric),
  public.finances_agregats(date, date), public.finances_pole(text, integer),
  public.ajouter_depense(date, numeric, text, text, text, text, text, text, text, uuid, boolean) to authenticated, service_role;
-- (les fonctions remplacées par « create or replace » gardent leurs droits)

-- ===================================================================================== §11 Reprise des propositions en cours
-- L'accord de la personne qui a proposé compte maintenant pour son rôle. Si, avec lui, les deux accords sont réunis
-- (présidence + trésorerie, deux personnes), la sortie est décidée : c'est la règle du président. Rejouable.
do $$
declare n_acc int := 0; n_dec int := 0; k int;
begin
  -- Deuil
  update deuil_mouvements m set accord_presidence = m.saisi_par
   where m.statut = 'a_decider' and m.accord_presidence is null and _place_argent(m.saisi_par) = 'presidence' and m.accord_tresorerie is distinct from m.saisi_par;
  get diagnostics k = row_count; n_acc := n_acc + k;
  update deuil_mouvements m set accord_tresorerie = m.saisi_par
   where m.statut = 'a_decider' and m.accord_tresorerie is null and _place_argent(m.saisi_par) = 'tresorerie' and m.accord_presidence is distinct from m.saisi_par;
  get diagnostics k = row_count; n_acc := n_acc + k;
  update deuil_mouvements m set statut = 'decide', decide_le = now()
   where m.statut = 'a_decider' and m.accord_presidence is not null and m.accord_tresorerie is not null and m.accord_presidence <> m.accord_tresorerie
     and _place_argent(m.accord_presidence) = 'presidence' and _place_argent(m.accord_tresorerie) = 'tresorerie';
  get diagnostics k = row_count; n_dec := n_dec + k;
  -- Cagnottes
  update cagnotte_sorties s set president_par = s.demande_par, president_le = now()
   where s.statut = 'a_valider' and s.president_par is null and _place_argent(s.demande_par) = 'presidence' and s.tresorier_par is distinct from s.demande_par;
  get diagnostics k = row_count; n_acc := n_acc + k;
  update cagnotte_sorties s set tresorier_par = s.demande_par, tresorier_le = now()
   where s.statut = 'a_valider' and s.tresorier_par is null and _place_argent(s.demande_par) = 'tresorerie' and s.president_par is distinct from s.demande_par;
  get diagnostics k = row_count; n_acc := n_acc + k;
  update cagnotte_sorties s set statut = 'validee'
   where s.statut = 'a_valider' and s.president_par is not null and s.tresorier_par is not null and s.president_par <> s.tresorier_par
     and _place_argent(s.president_par) = 'presidence' and _place_argent(s.tresorier_par) = 'tresorerie';
  get diagnostics k = row_count; n_dec := n_dec + k;
  -- Dépenses à deux accords en attente : l'accord de qui l'a saisie (aucune dépense n'avait encore deux accords)
  update depenses d set accord_presidence = d.saisi_par, accord_presidence_le = now()
   where d.valide_le is null and d.annule_le is null and d.double_accord and d.accord_presidence is null and d.accord_tresorerie is null
     and _place_argent(d.saisi_par) = 'presidence';
  get diagnostics k = row_count; n_acc := n_acc + k;
  update depenses d set accord_tresorerie = d.saisi_par, accord_tresorerie_le = now()
   where d.valide_le is null and d.annule_le is null and d.double_accord and d.accord_presidence is null and d.accord_tresorerie is null
     and _place_argent(d.saisi_par) = 'tresorerie';
  get diagnostics k = row_count; n_acc := n_acc + k;
  raise notice 'fin1 : % accord(s) de proposant repris, % sortie(s) décidée(s) par la reprise.', n_acc, n_dec;
  if n_dec > 0 then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (null, 'Système', 'reprise_double_accord', 'sortie_argent', 'fin1', jsonb_build_object('accords', n_acc, 'decidees', n_dec));
  end if;
end $$;

-- ===================================================================================== CONTRÔLES (bloquants)
do $$
declare n int; f text;
begin
  -- 1. Droits : rien pour anon ; fonctions internes fermées à authenticated ; fonctions de l'écran appelables
  foreach f in array array['public.decider_sortie(text,uuid,boolean,text)', 'public.finances_agregats(date,date)', 'public.finances_pole(text,integer)',
      'public.regler_seuil_double_accord(numeric)', 'public.ajouter_depense(date,numeric,text,text,text,text,text,text,text,uuid,boolean)',
      'public.valider_depense(uuid)', 'public.annuler_depense(uuid,text)', 'public.finances_tableau(date,date)', 'public.rapport_ag(date,date)',
      'public.etat_fonds(date,date)', 'public.clore_exercice(integer)', 'public.valider_sortie_cagnotte(uuid,boolean,text)',
      'public.deuil_decider(uuid,boolean,text)', 'public.deuil_noter_sortie(uuid,text,numeric,text,text,boolean)'] loop
    if has_function_privilege('anon', f, 'execute') then raise exception 'CONTRÔLE 1 : % est ouverte à anon.', f; end if;
    if not has_function_privilege('authenticated', f, 'execute') then raise exception 'CONTRÔLE 1 : % n''est plus appelable par l''écran.', f; end if;
  end loop;
  foreach f in array array['public._place_argent(uuid)', 'public._seuil_double_accord()', 'public._fin1_controle_decision(boolean,uuid,uuid,uuid,uuid)',
      'public._depense_garde()', 'public._cagnotte_sortie_garde()', 'public._deuil_mouvement_garde()', 'public._reglage_seuil_garde()',
      'public._mots_famille(text)', 'public._deuil_benef_famille(uuid,text)', 'public._deuil_caisses_json(uuid,boolean,boolean)',
      'public._export_comptable_brut(date,date)', 'public._fin1_fonction_argent_garde()', 'public._etat_fonds(date,date)'] loop
    if has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute') then
      raise exception 'CONTRÔLE 1 : la fonction interne % est ouverte.', f; end if;
  end loop;
  -- 2. Une seule ajouter_depense, une seule deuil_noter_sortie
  select count(*) into n from pg_proc where proname = 'ajouter_depense' and pronamespace = 'public'::regnamespace;
  if n <> 1 then raise exception 'CONTRÔLE 2 : % versions de ajouter_depense.', n; end if;
  select count(*) into n from pg_proc where proname = 'deuil_noter_sortie' and pronamespace = 'public'::regnamespace;
  if n <> 1 then raise exception 'CONTRÔLE 2 : % versions de deuil_noter_sortie.', n; end if;
  -- 3. search_path fixé sur les fonctions de ce fichier
  select count(*) into n from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%(fin1)%'
     and not exists (select 1 from unnest(coalesce(proconfig, '{}')) c where c like 'search_path=%');
  if n > 0 then raise exception 'CONTRÔLE 3 : % fonction(s) sans search_path.', n; end if;
  -- 4. Déclencheurs posés
  select count(*) into n from pg_trigger where not tgisinternal and (tgname, tgrelid) in (
    ('depenses_garde', 'public.depenses'::regclass), ('cagnotte_sorties_garde', 'public.cagnotte_sorties'::regclass),
    ('deuil_mouvements_garde', 'public.deuil_mouvements'::regclass), ('reglages_seuil_garde', 'public.reglages'::regclass));
  if n <> 4 then raise exception 'CONTRÔLE 4 : % déclencheur(s) sur 4.', n; end if;
  -- 4 bis (vérif.) Personne ne se donne une place dans le double accord ; toute sortie de deuil attend une décision
  if not exists (select 1 from pg_trigger where not tgisinternal and tgname = 'profils_zfin1_fonction_argent' and tgrelid = 'public.profils'::regclass) then
    raise exception 'CONTRÔLE 4 bis : garde des fonctions qui ouvrent l''argent absente.'; end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'deuil_mouvements' and column_name = 'double_accord')
     or not exists (select 1 from pg_proc where oid = 'public._deuil_mouvement_garde()'::regprocedure and prosrc like '%que celle qui la note%')
     or not exists (select 1 from pg_proc where oid = 'public.decider_sortie(text,uuid,boolean,text)'::regprocedure and prosrc like '%dbl := dm.double_accord%') then
    raise exception 'CONTRÔLE 4 bis : une sortie de deuil doit attendre l''accord d''une autre personne.'; end if;
  -- 5. Plus aucune lecture ni décision d'argent par est_tresorerie() ou le gouvernement
  select count(*) into n from pg_proc where oid in ('public.finances_tableau(date,date)'::regprocedure, 'public.etat_fonds(date,date)'::regprocedure,
      'public.rapport_ag(date,date)'::regprocedure, 'public._export_comptable_brut(date,date)'::regprocedure, 'public.valider_depense(uuid)'::regprocedure,
      'public.annuler_depense(uuid,text)'::regprocedure, 'public.clore_exercice(integer)'::regprocedure, 'public.marquer_sortie_payee(uuid)'::regprocedure,
      'public.cloturer_cagnotte(uuid,boolean,text)'::regprocedure, 'public.decider_sortie(text,uuid,boolean,text)'::regprocedure,
      'public.valider_versement_avenir(uuid)'::regprocedure, 'public.paiements_inscription(uuid)'::regprocedure)
     and (prosrc ~ 'est_tresorerie\(' or prosrc ~ 'est_gouvernement\(');
  if n > 0 then raise exception 'CONTRÔLE 5 : % fonction(s) lisent ou décident encore par est_tresorerie() / est_gouvernement().', n; end if;
  select count(*) into n from pg_policies where schemaname = 'public'
     and tablename in ('depenses','depots','clotures','plan_comptable','rappels_carte','cagnotte_sorties')
     and (coalesce(qual, '') ~ 'est_tresorerie|est_gouvernement' or coalesce(with_check, '') ~ 'est_tresorerie|est_gouvernement');
  if n > 0 then raise exception 'CONTRÔLE 5 : % politique(s) encore ouvertes à est_tresorerie() / au gouvernement.', n; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cagnotte_sorties' and policyname = 'r_cagnotte_sorties_bureau') then
    raise exception 'CONTRÔLE 5 : r_cagnotte_sorties_bureau existe encore.'; end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'justif_lecture' and qual ~ 'est_tresorerie') then
    raise exception 'CONTRÔLE 5 : les justificatifs sont encore lisibles par est_tresorerie().'; end if;
  -- 6. Seuil réglé et lisible
  if public._seuil_double_accord() is null or not exists (select 1 from reglages where cle = 'seuil_double_accord') then
    raise exception 'CONTRÔLE 6 : seuil du double accord absent.'; end if;
  -- 7. État de l'argent : aucune sortie « famille » enregistrée sans décision ; aucune décision avec deux fois la même personne
  select count(*) into n from deuil_mouvements where sens = 'sortie' and au_profit_famille and statut = 'enregistre';
  if n > 0 then raise exception 'CONTRÔLE 7 : % sortie(s) au profit de la famille enregistrée(s) sans décision.', n; end if;
  select count(*) into n from deuil_mouvements where accord_presidence = accord_tresorerie;
  if n > 0 then raise exception 'CONTRÔLE 7 : % ligne(s) de deuil avec deux accords de la même personne.', n; end if;
  select count(*) into n from cagnotte_sorties where president_par = tresorier_par;
  if n > 0 then raise exception 'CONTRÔLE 7 : % sortie(s) de cagnotte avec deux accords de la même personne.', n; end if;
  select count(*) into n from depenses where accord_presidence = accord_tresorerie;
  if n > 0 then raise exception 'CONTRÔLE 7 : % dépense(s) avec deux accords de la même personne.', n; end if;
  -- 8. Reconnaissance de la famille : « défunt » seul et le nom Diémé ne déclenchent plus ; « famille » toujours
  if public._deuil_benef_famille(null, 'Pompes funèbres, transport du défunt') or public._deuil_benef_famille(null, 'Kady Diémé (avance des courses)')
     or not public._deuil_benef_famille(null, 'Famille Sané') or not public._deuil_benef_famille(null, 'La veuve') then
    raise exception 'CONTRÔLE 8 : reconnaissance « au profit de la famille ».'; end if;
end $$;

commit;

-- =====================================================================================================
-- CONTRÔLES À LANCER APRÈS (lecture seule)
-- =====================================================================================================
-- select oid::regprocedure from pg_proc where proname in ('ajouter_depense','deuil_noter_sortie','decider_sortie');  -- une de chaque
-- select valeur from reglages where cle = 'seuil_double_accord';                                                     -- 150
-- select tgname, tgrelid::regclass from pg_trigger where tgname in ('depenses_garde','cagnotte_sorties_garde','deuil_mouvements_garde','reglages_seuil_garde');
-- select policyname, qual from pg_policies where tablename in ('depenses','depots','clotures','cagnotte_sorties');   -- voit_finances()
-- select count(*) from depenses where valide_le is null and annule_le is null;                                       -- dépenses en attente
-- select statut, count(*) from cagnotte_sorties group by 1; select statut, count(*) from deuil_mouvements group by 1;

-- =====================================================================================================
-- RETOUR ARRIÈRE
-- =====================================================================================================
-- Fichier prêt à jouer, en une transaction : /home/claude/plateforme-migrations/fin1_droits_double_accord.retour_arriere.sql
-- Il remet, à l'identique de la production d'avant (v9_integ2_correctifs) :
--   - les 26 fonctions remplacées (définitions exactes, relevées sur la copie locale de la production) et
--     ajouter_depense à 10 arguments (la version à 11 arguments est retirée) ;
--   - les politiques r_depenses, r_depots, r_clotures, r_plan, w_plan, r_rappels_carte, r_cagnotte_sorties,
--     r_cagnotte_sorties_bureau et storage.justif_lecture ;
-- et il retire : les déclencheurs depenses_garde, cagnotte_sorties_garde, reglages_seuil_garde ; deuil_mouvements_garde
-- reprend la version integ2 ; les fonctions nouvelles (decider_sortie, finances_agregats, finances_pole,
-- regler_seuil_double_accord, _place_argent, _seuil_double_accord, _mots_famille, _fin1_controle_decision, _depense_garde,
-- _cagnotte_sortie_garde, _reglage_seuil_garde).
-- Il GARDE les colonnes ajoutées à depenses (au_profit_famille, double_accord, accord_*) et le réglage seuil_double_accord :
-- l'ancien code ne les lit pas, et on ne perd ainsi aucun accord donné. Les sorties décidées par la règle unique restent
-- décidées (une décision ne se défait pas).
-- Écran : la branche fin-droits sait tourner sur une base sans ce fichier (replis signalés dans FIN1-DROITS-NOTES.md),
-- mais l'ancienne branche (main 6d1fac9) est préférable après un retour arrière.
--
-- ---------- Copie commentée du retour arrière (identique au fichier .retour_arriere.sql ; retirer « -- » pour la jouer) ----------
-- -- =====================================================================================================
-- -- FIN1 · RETOUR ARRIÈRE de fin1_droits_double_accord.sql (28/12/2026)
-- -- =====================================================================================================
-- -- Remet la base dans l'état de v9_integ2_correctifs.sql (définitions relevées sur la copie locale de la production,
-- -- avant fin1). Une seule transaction. GARDE les colonnes ajoutées à depenses et le réglage seuil_double_accord (rien de
-- -- l'ancien code ne les lit ; aucun accord donné n'est perdu). Les sorties décidées restent décidées.
-- -- (vérif.) GARDE aussi deuil_mouvements.double_accord ; une petite sortie de deuil encore « à décider » attendra, avec
-- -- l'ancien code, deux accords (plus strict). Retire la garde profils_zfin1_fonction_argent.
-- -- =====================================================================================================
-- begin;
-- 
-- -- 1. Déclencheurs et fonctions nouvelles
-- drop trigger if exists depenses_garde on public.depenses;
-- drop trigger if exists cagnotte_sorties_garde on public.cagnotte_sorties;
-- drop trigger if exists reglages_seuil_garde on public.reglages;
-- drop trigger if exists profils_zfin1_fonction_argent on public.profils;
-- drop function if exists public.decider_sortie(text, uuid, boolean, text);
-- drop function if exists public.finances_agregats(date, date);
-- drop function if exists public.finances_pole(text, integer);
-- drop function if exists public.regler_seuil_double_accord(numeric);
-- drop function if exists public._depense_garde();
-- drop function if exists public._cagnotte_sortie_garde();
-- drop function if exists public._reglage_seuil_garde();
-- drop function if exists public._fin1_fonction_argent_garde();
-- drop function if exists public.ajouter_depense(date, numeric, text, text, text, text, text, text, text, uuid, boolean);
-- 
-- -- 2. Les 26 fonctions d'avant (ajouter_depense à 10 arguments comprise)
-- CREATE OR REPLACE FUNCTION public._deuil_benef_famille(p_dossier uuid, p_texte text)
--  RETURNS boolean
--  LANGUAGE sql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
--   -- (integ2) R1
--   with b as (select ' ' || _deuil_norm(p_texte) || ' ' as t),
--   mots as (
--     select unnest(regexp_split_to_array(_deuil_norm(concat_ws(' ', o.defunt_nom, o.capitaine_nom,
--              (select concat_ws(' ', prenom, nom) from profils where id = d.auteur_id),
--              (select concat_ws(' ', prenom, nom) from profils where id = o.valideur_id),
--              (select concat_ws(' ', prenom, nom) from profils where id = o.capitaine_id))), ' ')) as m
--       from deuil_dossiers o join demandes d on d.id = o.demande_id where o.id = p_dossier
--     union all
--     select unnest(array['famille','familles','veuve','veuf','epouse','epoux','conjoint','conjointe','enfant','enfants','fils','fille','filles',
--                         'orphelin','orphelins','capitaine','mere','pere','maman','papa','frere','freres','soeur','soeurs','succession','defunt','defunte'])
--   )
--   select exists (select 1 from mots, b where char_length(mots.m) >= 3 and position(' ' || mots.m || ' ' in b.t) > 0);
-- $function$
-- ;
-- CREATE OR REPLACE FUNCTION public._deuil_caisses_json(p_dossier uuid, p_detail boolean, p_famille boolean)
--  RETURNS jsonb
--  LANGUAGE sql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
--   -- (integ2) + au_profit_famille dans le détail ; solde « disponible » = argent confié à la maison
--   select coalesce(jsonb_agg(jsonb_build_object(
--       'id', c.id, 'but', c.but, 'libelle', _deuil_libelle_but(c.but), 'close', c.close_le is not null, 'en_ligne', c.en_ligne,
--       'entrees', coalesce((select sum(montant) from deuil_mouvements where caisse_id = c.id and sens = 'entree' and statut = 'enregistre'), 0),
--       'sorties', coalesce((select sum(montant) from deuil_mouvements where caisse_id = c.id and sens = 'sortie' and statut in ('enregistre','decide')), 0),
--       'en_attente', coalesce((select sum(montant) from deuil_mouvements where caisse_id = c.id and statut = 'a_decider'), 0),
--       'remis_famille', coalesce((select sum(montant) from deuil_mouvements where caisse_id = c.id and sens = 'entree' and statut = 'enregistre' and confie_a = 'famille'), 0),
--       'enveloppes', (select count(*) from deuil_mouvements where caisse_id = c.id and nature = 'enveloppe' and statut = 'enregistre'),
--       'origines', case when p_famille or p_detail then coalesce((select jsonb_agg(jsonb_build_object('origine', m.origine,
--                         'montant', case when p_detail or m.accord_montrer then m.montant end) order by m.le)
--                      from deuil_mouvements m where m.caisse_id = c.id and m.nature = 'enveloppe' and m.statut = 'enregistre'), '[]') end,
--       'mouvements', case when p_detail then coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sens', m.sens, 'nature', m.nature, 'origine', m.origine,
--                         'montant', m.montant, 'moyen', m.moyen, 'confie_a', m.confie_a, 'recu', m.recu, 'note', m.note, 'accord_montrer', m.accord_montrer,
--                         'statut', m.statut, 'le', m.le, 'saisi_par', nom_affiche(m.saisi_par), 'motif_refus', m.motif_refus,
--                         'accord_presidence', m.accord_presidence is not null, 'accord_tresorerie', m.accord_tresorerie is not null,
--                         'au_profit_famille', m.au_profit_famille,
--                         'a_moi_de_decider', m.statut = 'a_decider' and m.saisi_par is distinct from auth.uid()) order by m.le desc)
--                      from deuil_mouvements m where m.caisse_id = c.id), '[]') end
--     ) order by array_position(array['reception','rapatriement','voyage','quarante'], c.but)), '[]')
--   from deuil_caisses c where c.dossier_id = p_dossier;
-- $function$
-- ;
-- CREATE OR REPLACE FUNCTION public._deuil_mouvement_garde()
--  RETURNS trigger
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- -- (integ2) R1
-- begin
--   if tg_op = 'INSERT' then
--     if new.sens = 'sortie' and (new.nature in ('remboursement','soulagement') or new.au_profit_famille) then
--       new.au_profit_famille := true;
--       if new.statut <> 'a_decider' or new.accord_presidence is not null or new.accord_tresorerie is not null then
--         raise exception 'Argent versé ou rendu à la famille : il faut deux accords, la présidence et la trésorerie.'; end if;
--     end if;
--     return new;
--   end if;
--   -- UPDATE : le contenu d'une ligne ne change pas (saisi_par et les accords peuvent passer à vide si un compte est effacé)
--   if (new.caisse_id, new.sens, new.nature, new.origine, new.montant, new.moyen, new.confie_a, new.recu, new.au_profit_famille, new.le)
--      is distinct from (old.caisse_id, old.sens, old.nature, old.origine, old.montant, old.moyen, old.confie_a, old.recu, old.au_profit_famille, old.le) then
--     raise exception 'Une ligne d’argent ne se modifie pas : annulez-la (avec un motif) et notez-en une autre.'; end if;
--   if old.statut in ('decide','refuse','annule') and new.statut is distinct from old.statut then
--     raise exception 'Une décision prise ne se défait pas.'; end if;
--   if new.sens = 'sortie' and new.au_profit_famille and new.statut is distinct from old.statut then
--     if new.statut = 'enregistre' then
--       raise exception 'Argent versé ou rendu à la famille : il faut deux accords, la présidence et la trésorerie.'; end if;
--     if new.statut = 'decide' and (new.accord_presidence is null or new.accord_tresorerie is null
--         or new.accord_presidence = new.accord_tresorerie
--         or coalesce(new.saisi_par in (new.accord_presidence, new.accord_tresorerie), false)) then
--       raise exception 'Il faut deux accords distincts, la présidence et la trésorerie, et jamais celui de la personne qui propose.'; end if;
--   end if;
--   return new;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public._export_comptable_brut(p_debut date, p_fin date)
--  RETURNS TABLE(journal text, date_ecriture date, piece text, compte text, libelle_compte text, libelle text, debit numeric, credit numeric, analytique text, tiers text)
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- #variable_conflict use_column
-- begin
--   if not (est_tresorerie() or voit_finances()) then raise exception 'Réservé à la trésorerie et au bureau'; end if;
--   return query
--   with pc as (select * from plan_comptable),
--   pay as (select x.*, (x.created_at at time zone 'Europe/Paris')::date jour,
--                  t.compte tc, t.libelle tl, coalesce(t.journal, 'BQ') tj, pr.compte pcpt, pr.libelle pl,
--                  case when x.note is not null and x.note <> coalesce(x.payeur_nom, '') then x.note else coalesce(pr.libelle, x.objet::text) end
--                    || coalesce(' – ' || x.payeur_nom, '') lib
--             from paiements x
--             left join pc t on t.cle = 'tresorerie:' || case when x.sens = 'remboursement' and x.moyen = 'cheque' then 'banque' else x.moyen::text end
--             left join pc pr on pr.cle = 'produit:' || x.objet::text
--            where (x.created_at at time zone 'Europe/Paris')::date between p_debut and p_fin),
--   dep as (select de.*, case when de.moyen = 'cheque' then 'banque' else de.moyen end tk
--             from depenses de
--            where de.valide_le is not null and de.annule_le is null and de.date_depense between p_debut and p_fin)
--   select tj, jour, numero_recu, tc, tl, lib,
--          case when sens = 'encaissement' then montant else 0 end, case when sens = 'remboursement' then montant else 0 end,
--          pole_id, payeur_nom from pay
--   union all
--   select tj, jour, numero_recu, pcpt, pl, lib,
--          case when sens = 'remboursement' then montant else 0 end, case when sens = 'encaissement' then montant else 0 end,
--          pole_id, payeur_nom from pay
--   union all
--   select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
--          (select compte from pc where cle = 'tresorerie:banque'), (select libelle from pc where cle = 'tresorerie:banque'),
--          'Dépôt ' || case dp.moyen when 'especes' then 'd''espèces' else 'de chèques' end || coalesce(' – bordereau ' || dp.reference, ''),
--          dp.montant_compte, 0::numeric, null::text, null::text
--     from depots dp where dp.date_depot between p_debut and p_fin
--   union all
--   select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
--          (select compte from pc where cle = 'tresorerie:' || dp.moyen), (select libelle from pc where cle = 'tresorerie:' || dp.moyen),
--          'Dépôt ' || case dp.moyen when 'especes' then 'd''espèces' else 'de chèques' end || coalesce(' – bordereau ' || dp.reference, ''),
--          0::numeric, dp.montant_attendu, null, null
--     from depots dp where dp.date_depot between p_debut and p_fin
--   union all
--   select 'BQ', dp.date_depot, 'DEP-' || to_char(dp.date_depot, 'YYYYMMDD') || '-' || left(dp.id::text, 4),
--          case when dp.ecart < 0 then '658000' else '758000' end, case when dp.ecart < 0 then 'Charges diverses (écart de caisse)' else 'Produits divers (écart de caisse)' end,
--          'Écart de dépôt' || coalesce(' – ' || dp.note, ''), case when dp.ecart < 0 then -dp.ecart else 0 end, case when dp.ecart > 0 then dp.ecart else 0 end, null, null
--     from depots dp where dp.date_depot between p_debut and p_fin and dp.ecart <> 0
--   union all
--   select coalesce(t.journal, 'BQ'), de.date_depense, 'D-' || left(de.id::text, 8), c.compte, c.libelle,
--          de.libelle || coalesce(' – ' || de.fournisseur, ''), de.montant, 0::numeric, de.pole_id, de.fournisseur
--     from dep de left join pc c on c.cle = 'charge:' || de.categorie left join pc t on t.cle = 'tresorerie:' || de.tk
--   union all
--   select coalesce(t.journal, 'BQ'), de.date_depense, 'D-' || left(de.id::text, 8), t.compte, t.libelle,
--          de.libelle || coalesce(' – ' || de.fournisseur, ''), 0::numeric, de.montant, de.pole_id, de.fournisseur
--     from dep de left join pc t on t.cle = 'tresorerie:' || de.tk
--   order by 2, 3, 7 desc, 4;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public._notif_cagnotte_sortie()
--  RETURNS trigger
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare c cagnottes; dest uuid[]; quoi text;
-- begin
--   begin
--     select * into c from cagnottes where id = new.cagnotte_id;
--     quoi := 'Cagnotte « ' || coalesce(c.titre, '') || ' » : ' || to_char(new.montant, 'FM999999990.00') || ' €'
--             || case new.enveloppe when 'obseques' then ' (obsèques)' when 'courses' then ' (courses)' else '' end;
--     if tg_op = 'INSERT' then
--       select array_agg(id) into dest from profils
--        where fonction_bureau in ('president','vice_president','tresorier','tresorier_adjoint') and id is distinct from new.demande_par;
--       if dest is null then select array_agg(id) into dest from profils where role in ('gouvernement','admin'); end if;
--       perform notifier(dest, 'cagnotte.sortie_a_valider', 'Sortie d’argent à valider', quoi,
--         '/admin#finances/cagnottes', 'sortie:' || new.id || ':a_valider', 2::smallint);
--     elsif new.statut is distinct from old.statut and new.statut in ('validee','refusee','payee') and new.demande_par is not null then
--       perform notifier(array[new.demande_par], 'cagnotte.sortie_decision',
--         case new.statut when 'validee' then 'Sortie d’argent validée' when 'payee' then 'Sortie d’argent payée'
--                         else 'Sortie d’argent refusée' end,
--         quoi || case when new.statut = 'refusee' then coalesce(' · ' || left(new.refus_motif, 100), '') else '' end,
--         '/admin#finances/cagnottes', 'sortie:' || new.id || ':' || new.statut, 1::smallint);
--     end if;
--   exception when others then raise log '_notif_cagnotte_sortie : %', sqlerrm;
--   end;
--   return null;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.ajouter_depense(p_date date, p_montant numeric, p_categorie text, p_libelle text, p_fournisseur text, p_pole text, p_moyen text, p_reference text DEFAULT NULL::text, p_justificatif text DEFAULT NULL::text, p_evenement uuid DEFAULT NULL::uuid)
--  RETURNS uuid
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare d uuid;
-- begin
--   if not (est_tresorerie() or peut_creer_pour_pole(p_pole)) then raise exception 'Réservé à la trésorerie et aux membres du pôle'; end if;
--   insert into depenses (date_depense, montant, categorie, libelle, fournisseur, pole_id, moyen, reference, justificatif, evenement_id,
--                         valide_le, valide_par)
--   values (coalesce(p_date, current_date), p_montant, p_categorie, btrim(p_libelle), nullif(btrim(coalesce(p_fournisseur,'')),''), p_pole,
--           coalesce(p_moyen,'virement'), nullif(btrim(coalesce(p_reference,'')),''), p_justificatif, p_evenement,
--           case when est_tresorerie() then now() end, case when est_tresorerie() then auth.uid() end)
--   returning id into d;
--   return d;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.annuler_depense(p_depense uuid, p_motif text)
--  RETURNS void
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- begin
--   if not est_tresorerie() then raise exception 'Réservé à la trésorerie'; end if;
--   if coalesce(btrim(p_motif),'') = '' then raise exception 'Le motif est obligatoire.'; end if;
--   if exists(select 1 from depenses where id = p_depense and depot_id is not null) then
--     raise exception 'Cette dépense en espèces est déjà déduite d''un dépôt : elle ne peut plus être annulée.';
--   end if;
--   update depenses set annule_le = now(), motif_annulation = btrim(p_motif) where id = p_depense and annule_le is null;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.clore_exercice(p_id integer)
--  RETURNS void
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- declare e exercices;
-- begin
--   if not est_gouvernement() then raise exception 'Réservé au gouvernement'; end if;
--   select * into e from exercices where id = p_id for update;
--   if e.id is null then raise exception 'Exercice introuvable.'; end if;
--   if e.clos_le is not null then raise exception 'Cet exercice est déjà clos.'; end if;
--   if e.fin >= current_date then raise exception 'On ne clôt un exercice qu’après sa dernière journée (%).', to_char(e.fin, 'DD/MM/YYYY'); end if;
--   if exists(select 1 from paiements where exercice_id = e.id and moyen in ('especes','cheque') and depose_en_banque_le is null and sens = 'encaissement') then
--     raise exception 'Des espèces ou des chèques de cet exercice ne sont pas encore déposés en banque.';
--   end if;
--   update exercices set clos_le = now(), clos_par = auth.uid() where id = e.id;
--   insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
--   values (auth.uid(), nom_affiche(auth.uid()), 'clore_exercice', 'exercice', e.id::text, jsonb_build_object('libelle', e.libelle));
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.cloturer_cagnotte(p_cagnotte uuid, p_ouvrir boolean DEFAULT false, p_motif text DEFAULT NULL::text)
--  RETURNS void
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare c cagnottes; nb int; solde numeric;
-- begin
--   if not (est_gouvernement() or est_tresorerie()) then raise exception 'Réservé au gouvernement et à la trésorerie.'; end if;
--   select * into c from cagnottes where id = p_cagnotte for update;
--   if c.id is null then raise exception 'Cagnotte introuvable.'; end if;
--   if not coalesce(p_ouvrir, false) then
--     select count(*) into nb from cagnotte_sorties where cagnotte_id = c.id and statut in ('a_valider','validee');
--     if nb > 0 then
--       raise exception 'Il reste % sortie(s) d’argent à valider ou à payer : traitez-les avant de clôturer.', nb;
--     end if;
--     select coalesce(sum(case when sens = 'remboursement' then -montant else montant end), 0) into solde from paiements where cagnotte_id = c.id;
--     solde := solde - coalesce((select sum(montant) from cagnotte_sorties where cagnotte_id = c.id and statut in ('validee','payee')), 0);
--     if solde <> 0 then
--       if char_length(btrim(coalesce(p_motif, ''))) < 10 then
--         raise exception 'Il reste % € dans la cagnotte. Pour la clôturer quand même, écrivez ce que devient cet argent (10 caractères au moins).', round(solde, 2);
--       end if;
--       insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
--       values (auth.uid(), nom_affiche(auth.uid()), 'cloture_avec_solde', 'cagnotte', c.id::text,
--               jsonb_build_object('solde', round(solde, 2), 'motif', left(btrim(p_motif), 500)));
--     end if;
--   end if;
--   update cagnottes set statut = case when p_ouvrir then 'ouverte' else 'close' end, close_le = case when p_ouvrir then null else now() end where id = p_cagnotte;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.cloturer_caisse(p_compte numeric, p_jour date DEFAULT CURRENT_DATE, p_personne uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare qui uuid := coalesce(p_personne, auth.uid()); att numeric; c clotures;
-- begin
--   if not (est_tresorerie() or qui = auth.uid()) then raise exception 'Réservé à la trésorerie'; end if;
--   select coalesce(sum(case when sens = 'encaissement' then montant else -montant end), 0) into att
--     from paiements where encaisse_par = qui and moyen = 'especes' and (created_at at time zone 'Europe/Paris')::date = p_jour;
--   insert into clotures (jour, personne_id, attendu, compte, note) values (p_jour, qui, att, p_compte, p_note) returning * into c;
--   return jsonb_build_object('attendu', c.attendu, 'compte', c.compte, 'ecart', c.ecart);
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.demander_sortie_cagnotte(p_cagnotte uuid, p_enveloppe text, p_montant numeric, p_mode text, p_beneficiaire text, p_motif text)
--  RETURNS uuid
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare c cagnottes; dispo numeric; nouvel uuid; ref profils;
-- begin
--   if not _peut_gerer_cagnottes() then raise exception 'Réservé au gouvernement, à la trésorerie et au pôle Solidarité.'; end if;
--   select * into c from cagnottes where id = p_cagnotte for update;
--   if c.id is null then raise exception 'Cagnotte introuvable.'; end if;
--   if p_enveloppe not in ('courses','obseques','apres') then raise exception 'Choisissez une enveloppe.'; end if;
--   if p_mode not in ('facture','virement_referent') then raise exception 'Choisissez : payer une facture ou virer au référent.'; end if;
--   if p_montant is null or p_montant <= 0 then raise exception 'Indiquez un montant.'; end if;
--   select coalesce(sum(case when sens = 'remboursement' then -montant else montant end), 0) into dispo from paiements where cagnotte_id = c.id and enveloppe = p_enveloppe;
--   dispo := dispo - coalesce((select sum(montant) from cagnotte_sorties where cagnotte_id = c.id and enveloppe = p_enveloppe and statut in ('a_valider','validee','payee')), 0);
--   if p_montant > dispo then raise exception 'Il reste % € dans cette enveloppe : la sortie ne peut pas dépasser ce montant.', round(dispo, 2); end if;
--   if p_mode = 'virement_referent' then select * into ref from profils where id = c.referent_id; end if;
--   insert into cagnotte_sorties (cagnotte_id, enveloppe, montant, mode, beneficiaire, motif, demande_par)
--   values (c.id, p_enveloppe, round(p_montant, 2), p_mode,
--           case when p_mode = 'virement_referent' then btrim(coalesce(ref.prenom, '') || ' ' || coalesce(ref.nom, '')) || ' (référent)' else btrim(coalesce(p_beneficiaire, '')) end,
--           nullif(btrim(coalesce(p_motif, '')), ''), auth.uid())
--   returning id into nouvel;
--   return nouvel;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.deuil_decider(p_mouvement uuid, p_accord boolean, p_motif text DEFAULT NULL::text)
--  RETURNS text
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- declare m deuil_mouvements; f text; place text;
-- begin
--   select fonction_bureau into f from profils where id = auth.uid() and _profil_actif(id);
--   place := case when f in ('president','vice_president') then 'presidence' when f in ('tresorier','tresorier_adjoint') then 'tresorerie' end;
--   if place is null then raise exception 'La décision revient à la présidence et à la trésorerie.'; end if;
--   select * into m from deuil_mouvements where id = p_mouvement for update;
--   if m.id is null or m.statut <> 'a_decider' then raise exception 'Rien à décider ici.'; end if;
--   if m.saisi_par = auth.uid() then raise exception 'Vous avez proposé cette sortie : la décision revient à quelqu’un d’autre.'; end if;
--   if not p_accord then
--     update deuil_mouvements set statut = 'refuse', motif_refus = coalesce(nullif(left(btrim(coalesce(p_motif, '')), 300), ''), 'Refusé'), decide_le = now() where id = m.id;
--     return 'refuse';
--   end if;
--   if m.accord_presidence = auth.uid() or m.accord_tresorerie = auth.uid() then raise exception 'Vous avez déjà donné votre accord.'; end if;
--   if place = 'presidence' then
--     if m.accord_presidence is not null then raise exception 'La présidence a déjà donné son accord.'; end if;
--     update deuil_mouvements set accord_presidence = auth.uid() where id = m.id returning * into m;
--   else
--     if m.accord_tresorerie is not null then raise exception 'La trésorerie a déjà donné son accord.'; end if;
--     update deuil_mouvements set accord_tresorerie = auth.uid() where id = m.id returning * into m;
--   end if;
--   if m.accord_presidence is not null and m.accord_tresorerie is not null then
--     update deuil_mouvements set statut = 'decide', decide_le = now() where id = m.id;
--     return 'decide';
--   end if;
--   return 'en_attente_autre';
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.deuil_noter_sortie(p_caisse uuid, p_nature text, p_montant numeric, p_beneficiaire text, p_motif text DEFAULT NULL::text, p_famille boolean DEFAULT false)
--  RETURNS uuid
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- -- (integ2) R1 : deux accords pour tout argent versé ou rendu à la famille
-- declare c deuil_caisses; dispo numeric; v uuid; fam boolean;
-- begin
--   if not _deuil_tresorerie() then raise exception 'Réservé à la trésorerie (trésorier, adjoint, présidence).'; end if;
--   select * into c from deuil_caisses where id = p_caisse for update;
--   if c.id is null then raise exception 'Caisse introuvable.'; end if;
--   if p_nature not in ('depense','remboursement','soulagement') then raise exception 'Dépense, remboursement ou soulagement.'; end if;
--   if p_montant is null or p_montant <= 0 then raise exception 'Indiquez un montant.'; end if;
--   if char_length(btrim(coalesce(p_beneficiaire, ''))) < 2 then raise exception 'Indiquez à qui va l’argent.'; end if;
--   -- Solde : seulement l'argent confié à la maison (une enveloppe remise à la famille n'est pas dans la caisse)
--   select coalesce(sum(case when sens = 'entree' then montant else -montant end), 0) into dispo from deuil_mouvements
--    where caisse_id = p_caisse and ((sens = 'entree' and statut = 'enregistre' and confie_a = 'maison') or (sens = 'sortie' and statut in ('enregistre','a_decider','decide')));
--   if p_montant > dispo then raise exception 'Il reste % € dans cette caisse : la sortie ne peut pas dépasser ce montant.', round(dispo, 2); end if;
--   fam := p_nature <> 'depense' or coalesce(p_famille, false) or _deuil_benef_famille(c.dossier_id, p_beneficiaire);
--   insert into deuil_mouvements (caisse_id, sens, nature, origine, montant, note, statut, saisi_par, au_profit_famille)
--   values (p_caisse, 'sortie', p_nature, left(btrim(p_beneficiaire), 160), round(p_montant, 2), nullif(left(btrim(coalesce(p_motif, '')), 300), ''),
--           case when fam then 'a_decider' else 'enregistre' end, auth.uid(), fam)
--   returning id into v;
--   if fam then
--     perform notifier(array(select id from profils where fonction_bureau in ('president','vice_president','tresorier','tresorier_adjoint') and id <> auth.uid() and _profil_actif(id)),
--       -- (vérif. L5) pas « deuil.* » : une décision d'argent n'a pas à réveiller la présidence la nuit ; elle attend le matin
--       'carnet.deuil_decision', 'Une décision à prendre pour une famille en deuil',
--       case p_nature when 'remboursement' then 'Rembourser ce que la famille a avancé : ' when 'soulagement' then 'Soulager la famille : '
--                     else 'Dépense au profit de la famille : ' end || to_char(round(p_montant, 2), 'FM999999990.00') || ' €.',
--       '/admin#deuil', 'deuil-decision:' || v, 1::smallint, false);
--   end if;
--   perform _deuil_journal('deuil : sortie notée', c.dossier_id, jsonb_build_object('nature', p_nature, 'famille', fam));
--   return v;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.dons_cagnotte(p_cagnotte uuid)
--  RETURNS TABLE(numero_recu text, donateur text, montant numeric, enveloppe text, moyen moyen_paiement, le timestamp with time zone)
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- begin
--   if not _peut_gerer_cagnottes() then raise exception 'Réservé au gouvernement, à la trésorerie et au pôle Solidarité.'; end if;
--   return query select p.numero_recu, p.payeur_nom, p.montant, p.enveloppe, p.moyen, p.created_at
--     from paiements p where p.cagnotte_id = p_cagnotte and p.sens = 'encaissement' order by p.created_at desc;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.enregistrer_depot(p_ids uuid[], p_date date, p_montant_compte numeric, p_reference text DEFAULT NULL::text, p_banque text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
--  RETURNS uuid
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare d uuid; enc numeric; sorties numeric; att numeric; moy text; n int; nb_enc int;
-- begin
--   if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau'; end if;
--   select coalesce(sum(montant), 0), min(moyen::text), count(distinct moyen), count(*) into enc, moy, n, nb_enc
--     from paiements where id = any(p_ids) and depose_en_banque_le is null and sens = 'encaissement' and moyen in ('especes','cheque');
--   if nb_enc = 0 then raise exception 'Aucun paiement à déposer dans cette sélection.'; end if;
--   if n > 1 then raise exception 'Déposez les espèces et les chèques séparément (un bordereau chacun).'; end if;
--   sorties := 0;
--   if moy = 'especes' then
--     sorties := coalesce((select sum(montant) from paiements where id = any(p_ids) and depose_en_banque_le is null
--                            and sens = 'remboursement' and moyen = 'especes'), 0)
--              + coalesce((select sum(montant) from depenses where id = any(p_ids) and depot_id is null and moyen = 'especes'
--                            and valide_le is not null and annule_le is null), 0);
--   end if;
--   att := enc - sorties;
--   if att <= 0 then raise exception 'Les sorties d''espèces dépassent les encaissements sélectionnés : rien à déposer.'; end if;
--   if p_date is not null and p_date < (select max((created_at at time zone 'Europe/Paris')::date) from paiements
--                                        where id = any(p_ids) and depose_en_banque_le is null) then
--     raise exception 'La date du dépôt est antérieure à un reçu sélectionné.';
--   end if;
--   insert into depots (date_depot, moyen, montant_attendu, montant_compte, reference, banque, note)
--   values (coalesce(p_date, current_date), moy, att, coalesce(p_montant_compte, att), p_reference, p_banque, p_note)
--   returning id into d;
--   update paiements set depose_en_banque_le = coalesce(p_date, current_date), depot_id = d
--    where id = any(p_ids) and depose_en_banque_le is null
--      and ((sens = 'encaissement' and moyen::text = moy) or (moy = 'especes' and sens = 'remboursement' and moyen = 'especes'));
--   if moy = 'especes' then
--     update depenses set depot_id = d where id = any(p_ids) and depot_id is null and moyen = 'especes' and valide_le is not null and annule_le is null;
--   end if;
--   return d;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.etat_fonds(p_debut date, p_fin date)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- declare part numeric := coalesce(nullif((select valeur from reglages where cle = 'part_fonds_pct'), '')::numeric, 50) / 100;
--         reserve numeric := coalesce(nullif((select valeur from reglages where cle = 'reserve_fonds_pct'), '')::numeric, 30) / 100;
--         cot_periode numeric; cot_total numeric; aides_periode numeric; aides_total numeric; solde numeric;
-- begin
--   if not (est_tresorerie() or voit_finances()) then raise exception 'Réservé à la trésorerie et au bureau'; end if;
--   select coalesce(sum(case when sens = 'remboursement' then -montant else montant end) filter (where created_at::date between p_debut and p_fin), 0),
--          coalesce(sum(case when sens = 'remboursement' then -montant else montant end) filter (where created_at::date <= p_fin), 0)
--     into cot_periode, cot_total
--     from paiements where objet in ('carte','cotisation_mensuelle','cotisation_senior');
--   select coalesce(sum(montant) filter (where date_depense between p_debut and p_fin), 0), coalesce(sum(montant) filter (where date_depense <= p_fin), 0)
--     into aides_periode, aides_total
--     from depenses where categorie = 'aides' and valide_le is not null and annule_le is null;
--   solde := round(cot_total * part, 2) - aides_total;
--   return jsonb_build_object(
--     'part_pct', part * 100, 'reserve_pct', reserve * 100,
--     'cotisations_periode', cot_periode, 'entrees_periode', round(cot_periode * part, 2), 'aides_periode', aides_periode,
--     'entrees_total', round(cot_total * part, 2), 'aides_total', aides_total, 'solde', solde,
--     'reserve', round(greatest(solde, 0) * reserve, 2), 'disponible', round(solde - greatest(solde, 0) * reserve, 2));
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.finances_tableau(p_debut date, p_fin date)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- declare res jsonb;
-- begin
--   if not (est_tresorerie() or voit_finances()) then raise exception 'Réservé à la trésorerie et au bureau'; end if;
--   with p as (select *, case when sens = 'encaissement' then montant else -montant end as net,
--                     (created_at at time zone 'Europe/Paris')::date as jour from paiements),
--        pp as (select * from p where jour between p_debut and p_fin),
--        d as (select * from depenses where valide_le is not null and annule_le is null and date_depense between p_debut and p_fin),
--        ed as (select coalesce(sum(ecart), 0) e from depots where date_depot between p_debut and p_fin)
--   select jsonb_build_object(
--     'periode', jsonb_build_object('debut', p_debut, 'fin', p_fin),
--     'recettes', coalesce((select sum(montant) from pp where sens = 'encaissement'), 0),
--     'remboursements', coalesce((select sum(montant) from pp where sens = 'remboursement'), 0),
--     'recettes_nettes', coalesce((select sum(net) from pp), 0),
--     'depenses', coalesce((select sum(montant) from d), 0),
--     'resultat', coalesce((select sum(net) from pp), 0) - coalesce((select sum(montant) from d), 0) + (select e from ed),
--     'nb_recus', (select count(*) from pp where sens = 'encaissement'),
--     'par_objet', coalesce((select jsonb_object_agg(objet, s) from (select objet::text objet, sum(net) s from pp group by 1) z), '{}'),
--     'par_moyen', coalesce((select jsonb_object_agg(moyen, s) from (select moyen::text moyen, sum(net) s from pp group by 1) z), '{}'),
--     'recettes_par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id, 'sans_pole'), s) from (select pole_id, sum(net) s from pp group by 1) z), '{}'),
--     'depenses_par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id, 'sans_pole'), s) from (select pole_id, sum(montant) s from d group by 1) z), '{}'),
--     'depenses_par_categorie', coalesce((select jsonb_object_agg(categorie, s) from (select categorie, sum(montant) s from d group by 1) z), '{}'),
--     'par_mois', coalesce((select jsonb_agg(jsonb_build_object('mois', m, 'recettes', r, 'depenses', dd) order by m) from (
--         select to_char(g, 'YYYY-MM') m,
--                coalesce((select sum(net) from pp where to_char(jour, 'YYYY-MM') = to_char(g, 'YYYY-MM')), 0) r,
--                coalesce((select sum(montant) from d where to_char(date_depense, 'YYYY-MM') = to_char(g, 'YYYY-MM')), 0) dd
--           from generate_series(date_trunc('month', p_debut::timestamp), date_trunc('month', p_fin::timestamp), interval '1 month') g) z), '[]'),
--     'a_deposer', jsonb_build_object(
--         'especes', coalesce((select sum(net) from p where moyen = 'especes' and depose_en_banque_le is null), 0)
--                  - coalesce((select sum(montant) from depenses where moyen = 'especes' and depot_id is null and valide_le is not null and annule_le is null), 0),
--         'cheques', coalesce((select sum(montant) from p where moyen = 'cheque' and sens = 'encaissement' and depose_en_banque_le is null), 0),
--         'plus_ancien', (select min(jour) from p where moyen in ('especes','cheque') and sens = 'encaissement' and depose_en_banque_le is null)),
--     'depenses_a_valider', (select count(*) from depenses where valide_le is null and annule_le is null),
--     'ecarts', jsonb_build_object(
--         'depots', (select e from ed),
--         'clotures', coalesce((select sum(ecart) from clotures where jour between p_debut and p_fin), 0)),
--     'adhesion', jsonb_build_object(
--         'cartes_actives', (select count(*) from profils where carte_valide(id)),
--         'cotisants_a_jour', (select count(*) from profils where formule in ('cotisant','senior') and cotisation_a_jour_jusquau >= current_date),
--         'cotisations_mensuelles_attendues', coalesce((select sum(case formule when 'senior' then 10 else 30 end) from profils
--              where formule in ('cotisant','senior') and carte_valide(id)), 0))
--   ) into res;
--   return res;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.marquer_sortie_payee(p_sortie uuid)
--  RETURNS void
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- begin
--   if not est_tresorerie() then raise exception 'Réservé à la trésorerie et au bureau.'; end if;
--   update cagnotte_sorties set statut = 'payee', paye_le = now(), paye_par = auth.uid() where id = p_sortie and statut = 'validee';
--   if not found then raise exception 'La sortie doit d’abord être validée par le président et le trésorier.'; end if;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.paiements_inscription(p_inscription uuid)
--  RETURNS TABLE(id uuid, numero_recu text, montant numeric, moyen moyen_paiement, created_at timestamp with time zone, pole_id text, objet objet_paiement, payeur_nom text, inscription_id uuid, deja_rembourse numeric)
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- declare i inscriptions;
-- begin
--   select * into i from inscriptions where inscriptions.id = p_inscription;
--   if i.id is null then raise exception 'Inscription introuvable.'; end if;
--   if not (est_tresorerie() or (peut_gerer_evenement(i.evenement_id)
--           and exists (select 1 from evenements e where e.id = i.evenement_id and dirige_le_pole(e.pole_id)))) then
--     raise exception 'Réservé à la trésorerie et à la direction du pôle qui organise.';
--   end if;
--   return query
--     select p.id, p.numero_recu, p.montant, p.moyen, p.created_at, p.pole_id, p.objet, p.payeur_nom, p.inscription_id,
--            coalesce((select sum(r.montant) from paiements r where r.origine_id = p.id and r.sens = 'remboursement'), 0)
--       from paiements p
--      where p.inscription_id = p_inscription and p.sens = 'encaissement'
--      order by p.created_at desc limit 1;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.preparer_versement_avenir(p_id uuid, p_part text, p_montant numeric, p_prestataire text, p_reference text DEFAULT NULL::text)
--  RETURNS uuid
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare d dossiers_avenir; deja numeric; v uuid; plafond numeric;
-- begin
--   if not est_tresorerie() then raise exception 'Réservé à la trésorerie.'; end if;
--   select * into d from dossiers_avenir where id = p_id;
--   if d.id is null or d.statut not in ('accorde','accorde_partiel','verse','en_remboursement') then raise exception 'Le dossier n’est pas accordé.'; end if;
--   if p_part not in ('aide','pret') then raise exception 'Part inconnue.'; end if;
--   if coalesce(trim(p_prestataire),'') = '' then raise exception 'Indiquez à qui l’argent est versé (auto-école, école, bailleur…). Jamais d’espèces à la personne.'; end if;
--   select coalesce(sum(montant),0) into deja from versements_avenir where dossier_id = p_id and part = p_part;
--   plafond := case p_part when 'aide' then d.montant_aide else d.montant_pret end;
--   if deja + p_montant > plafond then
--     raise exception 'Ce versement dépasse le montant accordé pour cette part.'; end if;
--   insert into versements_avenir (dossier_id, part, montant, prestataire, reference, prepare_par)
--   values (p_id, p_part, p_montant, trim(p_prestataire), nullif(trim(coalesce(p_reference,'')),''), auth.uid()) returning id into v;
--   return v;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.rapport_ag(p_debut date, p_fin date)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- begin
--   if not (est_tresorerie() or est_gouvernement() or voit_finances()) then raise exception 'Réservé au bureau'; end if;
--   return finances_tableau(p_debut, p_fin) || jsonb_build_object(
--     'equilibre', (select jsonb_build_object('debit', coalesce(sum(debit), 0), 'credit', coalesce(sum(credit), 0)) from _export_comptable_brut(p_debut, p_fin)),
--     'produits_par_compte', coalesce((select jsonb_object_agg(compte || ' ' || libelle_compte, s) from (
--         select compte, libelle_compte, sum(credit) - sum(debit) s from _export_comptable_brut(p_debut, p_fin) where compte like '7%' group by 1, 2) z), '{}'),
--     'charges_par_compte', coalesce((select jsonb_object_agg(compte || ' ' || libelle_compte, s) from (
--         select compte, libelle_compte, sum(debit) - sum(credit) s from _export_comptable_brut(p_debut, p_fin) where compte like '6%' group by 1, 2) z), '{}'),
--     'membres', jsonb_build_object(
--         'inscrits', (select count(*) from profils where charte_signee_le is not null),
--         'nouveaux_sur_periode', (select count(*) from profils where (charte_signee_le at time zone 'Europe/Paris')::date between p_debut and p_fin),
--         'cartes_actives', (select count(*) from profils where carte_valide(id)),
--         'cotisants', (select count(*) from profils where formule = 'cotisant' and carte_valide(id)),
--         'seniors', (select count(*) from profils where formule = 'senior' and carte_valide(id))),
--     'activites', jsonb_build_object(
--         'nombre', (select count(*) from evenements where statut = 'publie' and (debut at time zone 'Europe/Paris')::date between p_debut and p_fin),
--         'participants', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
--                           where i.annulee_le is null and e.statut = 'publie' and (e.debut at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
--         'presents', coalesce((select sum(i.nb_personnes) from inscriptions i join evenements e on e.id = i.evenement_id
--                           where i.pointe_le is not null and e.statut = 'publie' and (e.debut at time zone 'Europe/Paris')::date between p_debut and p_fin), 0),
--         'par_pole', coalesce((select jsonb_object_agg(coalesce(pole_id,'bureau'), n) from (select pole_id, count(*) n from evenements
--                           where statut = 'publie' and (debut at time zone 'Europe/Paris')::date between p_debut and p_fin group by 1) z), '{}')),
--     'demandes', coalesce((select jsonb_object_agg(coalesce(pole_id,'sans_pole'), jsonb_build_object('total', t, 'resolues', r)) from (
--         select pole_id, count(*) t, count(*) filter (where statut in ('resolue','close')) r from demandes
--          where (created_at at time zone 'Europe/Paris')::date between p_debut and p_fin group by 1) z), '{}'));
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.rembourser(p_paiement uuid, p_motif text, p_montant numeric DEFAULT NULL::numeric, p_moyen moyen_paiement DEFAULT NULL::moyen_paiement)
--  RETURNS text
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare o paiements; r paiements; deja numeric; total boolean; fin date; avant date;
-- begin
--   select * into o from paiements where id = p_paiement;
--   if o.id is null or o.sens <> 'encaissement' then raise exception 'Paiement introuvable'; end if;
--   if not (est_tresorerie() or (o.evenement_id is not null and peut_gerer_evenement(o.evenement_id) and dirige_le_pole(o.pole_id))) then
--     raise exception 'Réservé à la trésorerie';
--   end if;
--   if coalesce(btrim(p_motif), '') = '' then raise exception 'Le motif est obligatoire.'; end if;
--   select coalesce(sum(montant), 0) into deja from paiements where origine_id = o.id and sens = 'remboursement';
--   if coalesce(p_montant, o.montant - deja) <= 0 or coalesce(p_montant, o.montant - deja) > o.montant - deja then
--     raise exception 'Montant de remboursement invalide (reste remboursable : % €).', o.montant - deja;
--   end if;
--   total := coalesce(p_montant, o.montant - deja) = o.montant - deja;
--   r := _nouveau_paiement(o.profil_id, o.payeur_nom, o.objet, coalesce(p_montant, o.montant - deja), coalesce(p_moyen, o.moyen),
--                          p_motif, o.numero_recu, o.evenement_id, o.inscription_id, o.pole_id, 'remboursement', o.id);
--   if o.inscription_id is not null and total then
--     perform set_config('dk.systeme', '1', true);
--     update inscriptions set paye_le = null, paye_note = 'Remboursé ' || r.numero_recu where id = o.inscription_id;
--     perform set_config('dk.systeme', '0', true);
--   end if;
--   if total and o.profil_id is not null and o.objet in ('carte','cotisation_mensuelle','cotisation_senior') then
--     perform set_config('dk.systeme', '1', true);
--     if o.objet = 'carte' then
--       select max(fin_carte((x.created_at at time zone 'Europe/Paris')::date)) into fin from paiements x
--        where x.profil_id = o.profil_id and x.objet = 'carte' and x.sens = 'encaissement' and x.id <> o.id
--          and x.montant > coalesce((select sum(y.montant) from paiements y where y.origine_id = x.id and y.sens = 'remboursement'), 0);
--       avant := make_date(extract(year from fin_carte((o.created_at at time zone 'Europe/Paris')::date))::int - 1, 12, 31);
--       -- autre carte payée > validité notée avant ce paiement > fin de la période précédente
--       fin := coalesce(fin, o.carte_valide_avant, case when o.created_at < now() - interval '1 day' then avant end);
--       update profils set carte_valide_jusquau = case when fin is null then null else least(carte_valide_jusquau, fin) end,
--              statut = case when statut <> 'active' then statut
--                            when fin is null then 'sans_carte'::statut_carte
--                            when least(carte_valide_jusquau, fin) < current_date then 'expiree'::statut_carte else statut end
--        where id = o.profil_id;
--     else
--       update profils set cotisation_a_jour_jusquau = (cotisation_a_jour_jusquau - interval '1 month')::date
--        where id = o.profil_id and cotisation_a_jour_jusquau is not null;
--     end if;
--     perform set_config('dk.systeme', '0', true);
--   end if;
--   return r.numero_recu;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.valider_depense(p_depense uuid)
--  RETURNS void
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- begin
--   if not est_tresorerie() then raise exception 'Réservé à la trésorerie'; end if;
--   update depenses set valide_le = now(), valide_par = auth.uid() where id = p_depense and valide_le is null and annule_le is null;
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.valider_sortie_cagnotte(p_sortie uuid, p_accord boolean, p_motif text DEFAULT NULL::text)
--  RETURNS text
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare s cagnotte_sorties; f text; place text;
-- begin
--   select fonction_bureau into f from profils where id = auth.uid();
--   place := case when f in ('president','vice_president') then 'president'
--                 when f in ('tresorier','tresorier_adjoint') then 'tresorier' end;
--   if place is null then
--     raise exception 'Seuls le président, le trésorier et leurs suppléants (vice-président, trésorier adjoint) valident les sorties d’argent.';
--   end if;
--   select * into s from cagnotte_sorties where id = p_sortie for update;
--   if s.id is null then raise exception 'Sortie introuvable.'; end if;
--   if s.demande_par = auth.uid() then
--     raise exception 'Vous avez demandé cette sortie : vous ne pouvez pas la valider vous-même.';
--   end if;
--   if s.statut <> 'a_valider' then raise exception 'Cette sortie n’attend plus de validation.'; end if;
--   if not p_accord then
--     update cagnotte_sorties set statut = 'refusee', refus_motif = coalesce(nullif(btrim(coalesce(p_motif, '')), ''), 'Refusée')
--      where id = s.id;
--     return 'refusee';
--   end if;
--   if s.president_par = auth.uid() or s.tresorier_par = auth.uid() then
--     raise exception 'Vous avez déjà donné votre accord : le second accord doit venir d’une autre personne.';
--   end if;
--   if place = 'president' then
--     if s.president_par is not null then raise exception 'Le président (ou le vice-président) a déjà validé.'; end if;
--     update cagnotte_sorties set president_par = auth.uid(), president_le = now() where id = s.id returning * into s;
--   else
--     if s.tresorier_par is not null then raise exception 'Le trésorier (ou le trésorier adjoint) a déjà validé.'; end if;
--     update cagnotte_sorties set tresorier_par = auth.uid(), tresorier_le = now() where id = s.id returning * into s;
--   end if;
--   if s.president_par is not null and s.tresorier_par is not null then
--     update cagnotte_sorties set statut = 'validee' where id = s.id;
--     return 'validee';
--   end if;
--   return 'en_attente_autre';
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.valider_versement_avenir(p_versement uuid)
--  RETURNS void
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
-- declare v versements_avenir; d dossiers_avenir; dep uuid;
-- begin
--   if not (est_gouvernement() or est_tresorerie()) then raise exception 'Réservé au président et à la trésorerie.'; end if;
--   select * into v from versements_avenir where id = p_versement for update;
--   if v.id is null or v.valide_le is not null then raise exception 'Versement introuvable ou déjà validé.'; end if;
--   if v.prepare_par = auth.uid() then raise exception 'Double validation : une autre personne que celle qui a préparé le versement doit le valider.'; end if;
--   select * into d from dossiers_avenir where id = v.dossier_id;
--   if v.part = 'aide' then
--     insert into depenses (date_depense, montant, categorie, libelle, fournisseur, moyen, reference, saisi_par, valide_le, valide_par)
--     values (current_date, v.montant, 'aides', 'Fonds d’avenir ' || coalesce(d.numero,'') || ' — part donnée', v.prestataire, 'virement', v.reference, v.prepare_par, now(), auth.uid())
--     returning id into dep;
--   end if;
--   update versements_avenir set valide_par = auth.uid(), valide_le = now(), depense_id = dep where id = v.id;
--   update dossiers_avenir set statut = case when d.montant_pret > 0 then 'en_remboursement' else 'verse' end, updated_at = now()
--    where id = d.id and statut in ('accorde','accorde_partiel','verse');
-- end $function$
-- ;
-- CREATE OR REPLACE FUNCTION public.voit_finances()
--  RETURNS boolean
--  LANGUAGE sql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
--   select exists(select 1 from profils where id = auth.uid()
--                  and fonction_bureau in ('tresorier','tresorier_adjoint','president','vice_president'));
-- $function$
-- ;
-- 
-- revoke all on function public.ajouter_depense(date, numeric, text, text, text, text, text, text, text, uuid) from public, anon;
-- grant execute on function public.ajouter_depense(date, numeric, text, text, text, text, text, text, text, uuid) to authenticated, service_role;
-- 
-- -- 2 bis. (vérif.) Si v9_demo_inscriptions_essai.sql est en place (colonne inscriptions.essai), on remet sa retouche de
-- -- rapport_ag (participants et présents sans les essais), comme son § 6 bis.
-- do $retouche_demo$
-- declare d text; r record; k int;
--   frag constant text := ' and not i.essai /* v9_demo_inscriptions_essai */';
-- begin
--   if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inscriptions' and column_name = 'essai') then
--     return; end if;
--   for r in select * from (values
--       ('where i.annulee_le is null and e.statut = ''publie''', 'where i.annulee_le is null' || frag || ' and e.statut = ''publie'''),
--       ('where i.pointe_le is not null and e.statut = ''publie''', 'where i.pointe_le is not null' || frag || ' and e.statut = ''publie''')) t(cherche, remplace)
--   loop
--     select pg_get_functiondef('public.rapport_ag(date,date)'::regprocedure) into d;
--     if position(r.remplace in d) > 0 then continue; end if;
--     k := (length(d) - length(replace(d, r.cherche, ''))) / length(r.cherche);
--     if k <> 1 then raise exception 'Retour arrière fin1 : retouche « essai » de rapport_ag : « % » trouvé % fois.', r.cherche, k; end if;
--     execute replace(d, r.cherche, r.remplace);
--   end loop;
-- end $retouche_demo$;
-- 
-- -- 2 ter. (vérif.) Retouche inverse de dossier_avenir_detail (place de qui a préparé un versement).
-- do $retouche_avenir$
-- declare d text;
--   cherche constant text := '''prepare_moi'', v.prepare_par = auth.uid(),';
--   remplace constant text := '''prepare_moi'', v.prepare_par = auth.uid(), ''prepare_place'', _place_argent(v.prepare_par) /* (fin1) */,';
-- begin
--   select pg_get_functiondef('public.dossier_avenir_detail(uuid)'::regprocedure) into d;
--   if position(remplace in d) > 0 then execute replace(d, remplace, cherche); end if;
-- end $retouche_avenir$;
-- 
-- -- 2 quater. (vérif.) Retouche inverse de avenir_tableau (calcul du fonds), puis retrait du calcul interne _etat_fonds.
-- do $retouche_tableau$
-- declare d text;
--   cherche constant text := 'f := etat_fonds(';
--   remplace constant text := 'f := /* (fin1) */ _etat_fonds(';
-- begin
--   select pg_get_functiondef('public.avenir_tableau()'::regprocedure) into d;
--   if position(remplace in d) > 0 then execute replace(d, remplace, cherche); end if;
-- end $retouche_tableau$;
-- drop function if exists public._etat_fonds(date, date);
-- 
-- -- 3. Fonctions internes de fin1 devenues inutiles (après les fonctions d'avant, qui ne les appellent plus)
-- drop function if exists public._fin1_controle_decision(boolean, uuid, uuid, uuid, uuid);
-- drop function if exists public._mots_famille(text);
-- drop function if exists public._seuil_double_accord();
-- drop function if exists public._place_argent(uuid);
-- 
-- -- 4. Politiques d'avant
-- drop policy if exists r_cagnotte_sorties on public.cagnotte_sorties;
-- create policy r_cagnotte_sorties on public.cagnotte_sorties as PERMISSIVE for SELECT to public using ((est_gouvernement() OR est_tresorerie() OR dirige_le_pole('solidarite'::text) OR (EXISTS ( SELECT 1
--    FROM cagnottes c
--   WHERE ((c.id = cagnotte_sorties.cagnotte_id) AND (c.referent_id = auth.uid()))))));
-- drop policy if exists r_cagnotte_sorties_bureau on public.cagnotte_sorties;
-- create policy r_cagnotte_sorties_bureau on public.cagnotte_sorties as PERMISSIVE for SELECT to authenticated using ((EXISTS ( SELECT 1
--    FROM profils p
--   WHERE ((p.id = auth.uid()) AND (p.fonction_bureau = ANY (ARRAY['president'::text, 'vice_president'::text, 'tresorier'::text, 'tresorier_adjoint'::text]))))));
-- drop policy if exists r_clotures on public.clotures;
-- create policy r_clotures on public.clotures as PERMISSIVE for SELECT to public using ((est_tresorerie() OR voit_finances() OR (personne_id = auth.uid())));
-- drop policy if exists r_depenses on public.depenses;
-- create policy r_depenses on public.depenses as PERMISSIVE for SELECT to public using ((est_tresorerie() OR voit_finances() OR (saisi_par = auth.uid()) OR dirige_le_pole(pole_id)));
-- drop policy if exists r_depots on public.depots;
-- create policy r_depots on public.depots as PERMISSIVE for SELECT to public using ((est_tresorerie() OR voit_finances()));
-- drop policy if exists justif_lecture on storage.objects;
-- create policy justif_lecture on storage.objects as PERMISSIVE for SELECT to authenticated using (((bucket_id = 'justificatifs'::text) AND (est_tresorerie() OR (owner = auth.uid()))));
-- drop policy if exists r_plan on public.plan_comptable;
-- create policy r_plan on public.plan_comptable as PERMISSIVE for SELECT to public using ((est_tresorerie() OR voit_finances()));
-- drop policy if exists w_plan on public.plan_comptable;
-- create policy w_plan on public.plan_comptable as PERMISSIVE for UPDATE to public using (est_tresorerie()) with check (est_tresorerie());
-- drop policy if exists r_rappels_carte on public.rappels_carte;
-- create policy r_rappels_carte on public.rappels_carte as PERMISSIVE for SELECT to authenticated using (((profil_id = auth.uid()) OR est_tresorerie()));
-- 
-- -- 5. Contrôle
-- do $$
-- begin
--   if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%(fin1)%') then
--     raise exception 'Retour arrière incomplet : une fonction de fin1 reste en place.'; end if;
-- end $$;
-- 
-- commit;
