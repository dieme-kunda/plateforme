-- Retour arrière de talents.sql (« Les talents de la famille », reprise de coups_de_main.sql). Les trois fonctions d'autres lots
-- remplacées au § 14 (_avenir_dons_total, dons_affectables_avenir, affecter_don_avenir) reprennent leur définition en production
-- au 31/12 (identique à l'intégration du 30/12 : d164e415, 22735b75, 076421d6) ; puis on retire ce que le lot a créé.
-- Format de l'exécuteur de production : aucune méta-commande psql, pas de begin/commit, garde en bloc DO (tri collate "C"),
-- notice finale « talents (retour arrière) : appliqué ».
-- Les dons Talents déjà payés en ligne redeviennent des dons HelloAsso ordinaires : ils comptent de nouveau au Fonds d'avenir. ATTENTION : les talents saisis, les mises en relation et les signalements
-- sont perdus (les messages envoyés restent dans la messagerie, les paiements dans paiements_en_ligne).
-- Rejouable : sur une base où le lot n'est pas (ou plus) là, ne change rien.
create or replace function pg_temp.emp(p text) returns text language sql as $$
  select coalesce(string_agg(left(md5(pg_get_functiondef(p.oid)), 8), ',' order by p.oid::regprocedure::text collate "C"), 'absente')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1 and p.prokind = 'f' $$;
-- Garde : les trois fonctions sont celles posées par talents.sql (ou déjà rendues) ; sinon un autre lot les a changées depuis : arrêt.
do $garde$
declare e text := ''; f record;
begin
  for f in select * from (values
      ('_avenir_dons_total', 'a90e19c1', 'd164e415'),
      ('dons_affectables_avenir', 'e4bdf26f', '22735b75'),
      ('affecter_don_avenir', '7f955d79', '076421d6')) as t(nom, talents, depart) loop
    if pg_temp.emp(f.nom) not in (f.talents, f.depart) then e := e || format(' %s=%s (attendu %s ou %s)', f.nom, pg_temp.emp(f.nom), f.talents, f.depart); end if;
  end loop;
  if e <> '' then raise exception 'talents (retour arrière) : état inattendu, rien n''est défait :%', e; end if;
end $garde$;
-- 1. Les fonctions des autres lots, telles qu'en production au 31/12 (= intégration du 30/12)
CREATE OR REPLACE FUNCTION public._avenir_dons_total()
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with affectes as (
    select p.id from paiements p
     where p.objet = 'don' and p.sens = 'encaissement'
       and ((p.cagnotte_id is null and p.evenement_id is null and coalesce(p.reference, '') like 'HA-%')
            or exists (select 1 from avenir_dons a where a.paiement_id = p.id)))
  select coalesce(sum(case when p.sens = 'remboursement' then -p.montant else p.montant end), 0)
    from paiements p where p.id in (select id from affectes) or p.origine_id in (select id from affectes);
$function$

;
CREATE OR REPLACE FUNCTION public.dons_affectables_avenir()
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$

;
CREATE OR REPLACE FUNCTION public.affecter_don_avenir(p_paiement uuid, p_oui boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if _avenir_signataire(null) is null then raise exception 'Réservé au président et à la trésorière.'; end if;
  if not exists (select 1 from paiements where id = p_paiement and objet = 'don' and sens = 'encaissement' and cagnotte_id is null) then
    raise exception 'Seul un don (hors cagnotte) peut être affecté au fonds d’avenir.'; end if;
  if p_oui then insert into avenir_dons (paiement_id, affecte_par) values (p_paiement, auth.uid()) on conflict do nothing;
  else delete from avenir_dons where paiement_id = p_paiement; end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), case when p_oui then 'avenir_don_affecte' else 'avenir_don_desaffecte' end, 'paiements', p_paiement::text, '{}'::jsonb);
end $function$

;

-- 2. Ce que le lot a créé
drop trigger if exists zz_talents_don_en_ligne on public.paiements_en_ligne;
drop function if exists public._talent_trg_don_en_ligne();
drop function if exists public.talents_encaisser_don(uuid, moyen_paiement, numeric, text);
drop function if exists public.talents_dons_a_remettre();
drop function if exists public._paiement_talents(uuid);
drop function if exists public.talents_compteur(date, date);
drop function if exists public.talents_moderer(uuid, text, text);
drop function if exists public.talents_a_moderer();
drop function if exists public.talents_signaler(uuid, text, text);
drop function if exists public.talents_ouvrir_don(uuid);
drop function if exists public.talents_merci_repondre(uuid, text, numeric, text);
drop function if exists public.talents_merci_a_montrer();
drop function if exists public.talents_c_est_fait(uuid);
drop function if exists public.mes_mises_en_relation();
drop function if exists public.talents_solliciter(uuid, text);
drop function if exists public.talents_chercher(text, text, text, integer, integer);
drop function if exists public.enregistrer_mes_talents(jsonb);
drop function if exists public.mes_talents();
do $$ begin
  if to_regtype('public.talents_relations') is not null then
    execute 'drop function if exists public._talent_merci(public.talents_relations)';
  end if;
end $$;
drop function if exists public._talent_exiger_membre();
drop function if exists public._talent_visible(uuid, uuid);
drop function if exists public._talent_lien(uuid, uuid);
drop function if exists public._talent_proche(uuid, uuid);
drop function if exists public._talent_personne(uuid);
drop table if exists public.talents_signalements;
drop table if exists public.talents_relations;
drop table if exists public.talents;
drop table if exists public.talents_ref;
-- Notifications du lot (clés talents:*) : retirées pour ne pas laisser de lien vers un écran disparu
delete from public.notifications where cle like 'talents:%';
do $fin$ begin
  if pg_temp.emp('_avenir_dons_total') <> 'd164e415' or pg_temp.emp('dons_affectables_avenir') <> '22735b75' or pg_temp.emp('affecter_don_avenir') <> '076421d6' then
    raise exception 'talents (retour arrière) : empreintes finales inattendues (%, %, %)', pg_temp.emp('_avenir_dons_total'), pg_temp.emp('dons_affectables_avenir'), pg_temp.emp('affecter_don_avenir');
  end if;
  if to_regclass('public.talents') is not null or exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'talents\_%' or proname like '\_talent\_%')) then
    raise exception 'talents (retour arrière) : il reste des objets du lot';
  end if;
  raise notice 'talents (retour arrière) : appliqué (_avenir_dons_total d164e415, dons_affectables_avenir 22735b75, affecter_don_avenir 076421d6 ; tables et fonctions du lot retirées).';
end $fin$;
