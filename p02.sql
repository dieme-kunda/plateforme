-- =====================================================================================================================
-- deuil_matin.sql (31/12/2026) : LE MESSAGE UNIQUE DE 7 H POUR LES DEUILS. Lot L0 « deuil », avec deuil.sql (b82e3568).
-- Décision du président (30/12) : la nuit (21 h – 7 h, heure de Paris), une famille déjà jointe ne fait réveiller personne ; les
-- relances attendent 7 h (deuil.sql, _deuil_regles). Ce lot fait qu'à 7 h UNE seule sonnerie part par personne :
--   « 2 deuils attendent votre attention ce matin », avec la liste des dossiers (numéros, jamais de nom), vers « Deuils à suivre ».
-- Chaque relance reste lisible dans la cloche (push_etat « groupee ») : elle ne sonne pas, ne part pas par e-mail, ne va pas au résumé.
-- L'avis de décès n'est pas concerné : il sonne tout de suite, même la nuit (inchangé).
--
-- Origine : le bloc « deuil.matin » de _notif_maison_trg (annonces.sql 65a21c5b, vérifié par REVERIF3 F5), et rien d'autre (ni
-- cagnotte, ni annonce, ni dossier en coulisse), placé dans son propre déclencheur. Deux précisions, testées (deuil_matin_tests A3, A4,
-- B4, B7) :
--   1. on compte les DEUILS (adresses distinctes), pas les messages : deux relances du même deuil = « 1 deuil attend… » ;
--   2. une fois le message de 7 h parti, une relance nouvelle (palier franchi à 7 h 10) sonne seule au lieu d'être étouffée ;
--   3. la liste dit, pour chaque dossier, un motif fixe et entier (« DOS-2026-0084 : attend un accompagnant »), au lieu de titres
--      coupés à 70 signes.
-- Quand annonces.sql sera refait (lot L2), son _notif_maison_trg ne doit plus contenir ce bloc (sinon double message) : la garde
-- ci-dessous refuse de s'appliquer par-dessus l'ancien annonces.sql.
--
-- Ordre : production (étapes 1, 2a, 2b, 3) → deuil.sql (b82e3568) → CE LOT. Indépendant de l'étape 4 (messagerie_v6, vocaux_mp3,
-- perf) : avant ou après, vérifié. À passer APRÈS fix_proche_6b si celui-ci part aussi (sa garde refuse le _notif_trier de deuil.sql). Rejouable. Gardes md5 sur l'état « production + deuil.sql ».
-- Ne remplace aucune fonction existante : une fonction nouvelle (_deuil_matin_trg) et un déclencheur nouveau (ad0_deuil_matin,
-- BEFORE INSERT sur notifications, après aa_notif_trier et ab_notif_argent, avant zz_notif_reglages_auto).
-- Retour : deuil_matin.retour_arriere.sql (exact). Essais : deuil_matin_tests.sql.
-- =====================================================================================================================
begin;
set local lock_timeout = '5s';

-- ---------------------------------------------------------------- 0. Gardes : production + deuil.sql, et rien d'autre sur ce chemin
do $garde$
declare r record; v text; trg text[];
begin
  if to_regprocedure('public._deuil_regles()') is null or to_regprocedure('public._deuil_notifier(uuid[],text,text,text,text,text,smallint,text)') is null then
    raise exception 'deuil_matin : passer deuil.sql (b82e3568) d''abord. Rien n''est appliqué.'; end if;
  for r in select * from (values
      -- deuil.sql : les relances, leur tri et leur envoi
      ('public._notif_trier()',                                             '8b6741d2875298e0fd47dacc5571185a'),
      ('public.relancer_deuils()',                                          'ef3b3dd88c7b994b8167a9836175e577'),
      ('public._deuil_notifier(uuid[],text,text,text,text,text,smallint,text)', 'b594db22dac2eeac17a0ef07a4b2ec6f'),
      ('public._deuil_regles()',                                            '39cf8d04ca1ba4189778b9945455489b'),
      -- production : urgence, catégorie, insertion, horloge, e-mail d'argent, envoi des notifications, résumé du soir
      ('public._notif_est_urgente(text,smallint,text)',                     '64c56802f98d273a162c4e611ae233d0'),
      ('public._categorie_notif(text,text)',                                'c528c4a5021327338abe042e5a8c5009'),
      ('public.notifier(uuid[],text,text,text,text,text,smallint,boolean)', 'e52212c66ad009ec9d9111d11eaa9bde'),
      ('public._dk_maintenant()',                                           '0e9a23e61c624372c0a15b5b658d3e5d'),
      ('public._notif_sans_email_argent()',                                 '2039b7b4d92210d3f4855ea604febe8f'),
      ('public.notifications_a_envoyer(text)',                              '372cb902c45b6bf2fbe219fd77df093a'),
      ('public.resumes_quotidiens()',                                       'c0fb90993329c700e5b378ae3a76e0db')) t(f, a) loop
    if to_regprocedure(r.f) is null then raise exception 'deuil_matin : % absente. Rien n''est appliqué.', r.f; end if;
    v := md5(pg_get_functiondef(r.f::regprocedure));
    if v <> r.a then
      raise exception 'deuil_matin : % n''est pas la version attendue (md5 %, attendu %). Rien n''est appliqué.', r.f, v, r.a; end if;
  end loop;
  -- les déclencheurs de notifications : ceux de la production, plus ce lot (rejeu), plus éventuellement celui de l'étape 4
  -- (messagerie_v6 : ac_notif_convocation, seulement pour « ag.convocation ») ; jamais l'ancien bloc 7 h d'annonces.sql
  select array_agg(tgname::text order by tgname) into trg from pg_trigger
   where tgrelid = 'public.notifications'::regclass and not tgisinternal and tgname not in ('ad0_deuil_matin', 'ac_notif_convocation');
  if trg is distinct from array['a00_qf_retard_jour','a0_notif_coffre','aa_notif_trier','ab_notif_argent','zz_notif_reglages_auto'] then
    raise exception 'deuil_matin : déclencheurs de notifications inattendus (%). Ancien annonces.sql ? Rien n''est appliqué.', trg; end if;
  if exists (select 1 from pg_trigger where tgname = 'ac_notif_convocation' and tgrelid = 'public.notifications'::regclass) then
    if (select pg_get_triggerdef(oid) from pg_trigger where tgname = 'ac_notif_convocation' and tgrelid = 'public.notifications'::regclass)
         <> 'CREATE TRIGGER ac_notif_convocation BEFORE INSERT ON public.notifications FOR EACH ROW WHEN ((new.type = ''ag.convocation''::text)) EXECUTE FUNCTION _notif_convocation()'
       or md5(pg_get_functiondef(to_regprocedure('public._notif_convocation()'))) <> '78f78e9e773e7cb74ae736d881a19620' then
      raise exception 'deuil_matin : ac_notif_convocation n''est pas celui de messagerie_v6 (4c259fc8). Rien n''est appliqué.'; end if;
  end if;
  if to_regprocedure('public._notif_maison_trg()') is not null then
    if position('deuil.matin' in pg_get_functiondef(to_regprocedure('public._notif_maison_trg()'))) > 0 then
      raise exception 'deuil_matin : _notif_maison_trg (ancien annonces.sql) contient déjà le bloc 7 h. Rien n''est appliqué.'; end if;
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'notifications' and indexname = 'notifications_profil_id_cle_key') then
    raise exception 'deuil_matin : index unique (profil_id, cle) absent. Rien n''est appliqué.'; end if;
  -- rejeu : seule cette version peut être remplacée par elle-même
  if to_regprocedure('public._deuil_matin_trg()') is not null then
    if md5(pg_get_functiondef(to_regprocedure('public._deuil_matin_trg()'))) <> '13c00fb8310fd14d1c01f8808d0a19de' then
      raise exception 'deuil_matin : une autre version de _deuil_matin_trg est en place. Rien n''est appliqué.'; end if;
  end if;
end $garde$;

-- ---------------------------------------------------------------- 1. Le déclencheur
create or replace function public._deuil_matin_trg() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
-- (deuil_matin) à 7 h (heure de Paris), les relances de deuil retenues la nuit partent ensemble : UN seul message sonne par personne
-- (« 2 deuils attendent votre attention ce matin », avec la liste). Chaque relance reste lisible dans la cloche, sans sonner, sans
-- e-mail, hors résumé (« groupee »). On compte les deuils, pas les messages. Après le message de 7 h, une relance nouvelle sonne seule.
declare t timestamptz := _dk_maintenant(); cle_matin text; vague bigint[]; nb int; nd int; liste text;
begin
  if new.type not in ('deuil.relance', 'deuil.a_confier', 'deuil.sans_geste', 'deuil.rappel_manque') or new.push_le is not null
     or extract(hour from t at time zone 'Europe/Paris') <> 7 then
    return new;
  end if;
  cle_matin := 'deuil-matin:' || to_char(t at time zone 'Europe/Paris', 'YYYY-MM-DD');
  -- le message de 7 h est déjà parti : cette relance est un fait nouveau, elle sonne seule
  if exists (select 1 from notifications m where m.profil_id = new.profil_id and m.cle = cle_matin and m.push_etat is not null) then
    return new;
  end if;
  select array_agg(n.id order by n.creee_le, n.id), count(*) into vague, nb
    from notifications n
   where n.profil_id = new.profil_id and n.id is distinct from new.id
     and n.type in ('deuil.relance', 'deuil.a_confier', 'deuil.sans_geste', 'deuil.rappel_manque')
     and n.creee_le > t - interval '10 minutes' and (n.push_etat is null or n.push_etat = 'groupee');
  if coalesce(nb, 0) = 0 then return new; end if;
  select count(distinct u) into nd from (select n.url from notifications n where n.id = any(vague) union all select new.url) z(u);
  -- la liste : un élément par dossier et par motif, texte fixe et entier (« DOS-2026-0084 : attend un accompagnant »), jamais de nom
  select string_agg(e, ' · ' order by premier) into liste from (
    select coalesce(substring(z.titre from '^([A-Z]+-[0-9A-Z]+-[0-9]+) · '), 'Un deuil') || ' : ' ||
           case z.type when 'deuil.relance' then 'famille pas encore jointe' when 'deuil.a_confier' then 'attend un accompagnant'
                       when 'deuil.sans_geste' then 'rien n’est encore noté' else 'rappel promis à la famille, pas encore noté' end as e,
           min(z.ordre) as premier
      from (select n.titre, n.type, n.id as ordre from notifications n where n.id = any(vague)
            union all select new.titre, new.type, 9223372036854775807) z
     group by 1) w;
  update notifications set push_le = t, push_etat = 'groupee', email_permis = false where id = any(vague) and push_etat is null;
  new.push_le := t; new.push_etat := 'groupee'; new.email_permis := false;
  delete from notifications where profil_id = new.profil_id and cle = cle_matin and push_etat is null;
  insert into notifications (profil_id, type, titre, corps, url, cle, priorite)
  values (new.profil_id, 'deuil.matin',
          case when nd > 1 then nd || ' deuils attendent votre attention ce matin' else '1 deuil attend votre attention ce matin' end,
          left(liste, 300), '/admin#deuil', cle_matin, 2)
  on conflict (profil_id, cle) do nothing;
  return new;
exception when others then
  raise log '_deuil_matin_trg : %', sqlerrm;   -- jamais bloquer une notification : en cas d'erreur, la relance sonne telle quelle
  return new;
end $$;
revoke all on function public._deuil_matin_trg() from public, anon, authenticated;

drop trigger if exists ad0_deuil_matin on public.notifications;
create trigger ad0_deuil_matin before insert on public.notifications for each row execute function public._deuil_matin_trg();

-- ---------------------------------------------------------------- 2. Contrôle final
do $$
begin
  if md5(pg_get_functiondef('public._deuil_matin_trg()'::regprocedure)) <> '13c00fb8310fd14d1c01f8808d0a19de' then
    raise exception 'deuil_matin : la fonction posée n''est pas celle du lot.'; end if;
  if (select array_agg(tgname::text order by tgname) from pg_trigger where tgrelid = 'public.notifications'::regclass and not tgisinternal and tgname <> 'ac_notif_convocation')
     is distinct from array['a00_qf_retard_jour','a0_notif_coffre','aa_notif_trier','ab_notif_argent','ad0_deuil_matin','zz_notif_reglages_auto'] then
    raise exception 'deuil_matin : déclencheurs de notifications inattendus après le lot.'; end if;
  if has_function_privilege('anon', 'public._deuil_matin_trg()', 'execute') or has_function_privilege('authenticated', 'public._deuil_matin_trg()', 'execute') then
    raise exception 'deuil_matin : la fonction ne doit pas être ouverte à anon ni à authenticated.'; end if;
  raise notice 'deuil_matin : lot appliqué (à 7 h, un seul message par personne pour les relances de deuil retenues la nuit).';
end $$;

commit;
