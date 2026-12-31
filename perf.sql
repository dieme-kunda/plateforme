-- perf.sql — correctifs de vitesse (branche perf, 30/12/2026). Généré par /var/tmp/perf/generer_perf.py depuis une copie intacte
-- de bac_inst_integ_30_12 (= production + intégration du 30/12). Idempotent : chaque remplacement est gardé par le md5 de la
-- définition mesurée ; une définition différente est IGNORÉE (notice) sans rien casser. Retour arrière : perf.retour_arriere.sql.
-- Contenu :
--  1. Messagerie : mes_conversations / messages_non_lus (appelée chaque minute par chaque écran) trouvent les fils lisibles en une
--     requête au lieu de tester peut_lire_canal() sur tous les fils de la maison ; je_suis_la part de MES fils ;
--     peut_lire_canal teste l'appartenance avant est_gouvernement() (règle RLS de chaque message lu).
--  2. poser_fuseau : plus de lecture de pg_timezone_names quand le fuseau n'a pas changé (550 ms en moyenne en production).
--  3. Accueil : mes_demandes_qui_agit pré-filtrée par index ; arrivees_recentes limitée d'abord aux 14 jours ; ma_journee
--     ne la calcule plus deux fois ; liste_demandes ne recopie plus son résultat à chaque ligne (coût quadratique).
--  4. 116 règles RLS : les fonctions sans argument (est_gouvernement(), gere_mots_joola(), auth.uid()…) sont évaluées une
--     fois par requête (« ( SELECT f()) », recommandation Supabase auth_rls_initplan) au lieu d'une fois par ligne. Même résultat
--     (fonctions STABLE sans argument : même valeur pour toutes les lignes d'une requête).
--  5. Index : arrivees(arrive_le).
begin;
-- peut_lire_canal
do $g$ begin
  if md5(pg_get_functiondef('peut_lire_canal(uuid)'::regprocedure)) = '76f75227fa1f7887398f39b39765e5f1' then
    execute $perf$CREATE OR REPLACE FUNCTION public.peut_lire_canal(c uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- (perf) mêmes conditions, dans l'ordre du moins cher au plus cher : l'appartenance au fil d'abord
  -- (règle RLS de messages, appelée pour chaque message lu), est_gouvernement() seulement hors conversation privée.
  select exists (select 1 from canaux k where k.id = c and (
           exists (select 1 from canal_membres m where m.canal_id = k.id and m.profil_id = auth.uid())
        or exists (select 1 from pole_membres pm where pm.pole_id = k.pole_id and pm.profil_id = auth.uid())
        or (k.type = 'annonces' and a_signe_charte())
        or (k.ouvert_a_tous and a_signe_charte() and porte_la_carte())
        or (k.type <> 'prive' and est_gouvernement())));
$function$$perf$;
    raise notice 'perf : % remplacée', 'peut_lire_canal';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 76f75227)', 'peut_lire_canal';
  end if;
end $g$;

-- mes_conversations
do $g$ begin
  if md5(pg_get_functiondef('mes_conversations()'::regprocedure)) = 'c6d238089a7fc134ee4627e73aafc1cf' then
    execute $perf$CREATE OR REPLACE FUNCTION public.mes_conversations()
 RETURNS TABLE(id uuid, type text, section text, nom text, description text, lecture_seule boolean, peut_ecrire boolean, pole_id text, autre_id uuid, bloque boolean, dernier_contenu text, dernier_auteur text, dernier_moi boolean, dernier_le timestamp with time zone, non_lus integer, ordre integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- (perf) les fils lisibles sont trouvés en une fois (mes appartenances, mes pôles, annonces, fils ouverts, gouvernement)
  -- au lieu de tester peut_lire_canal() sur TOUS les fils de la maison : mêmes règles que peut_lire_canal(), évaluées une fois.
  -- « lu jusqu'au » : mêmes règles que _lu_jusquau() (lecture, sinon appartenance, sinon 14 jours / signature de la charte).
  with moi as materialized (
    select auth.uid() as uid, est_gouvernement() as gouv, a_signe_charte() as charte,
           (a_signe_charte() and porte_la_carte()) as carte,
           greatest(now() - interval '14 days', coalesce((select p.charte_signee_le from profils p where p.id = auth.uid()), now())) as lu_defaut
  ), lis as (
    select k.id as cid from canaux k, moi
     where moi.uid is not null and ((moi.gouv and k.type <> 'prive') or (k.type = 'annonces' and moi.charte) or (k.ouvert_a_tous and moi.carte))
    union
    select m.canal_id from canal_membres m, moi where m.profil_id = moi.uid
    union
    select k.id from pole_membres pm join canaux k on k.pole_id = pm.pole_id, moi where pm.profil_id = moi.uid
  )
  select k.id, k.type::text,
         case when k.type = 'prive' then 'prive' when k.type = 'annonces' then 'annonces' when k.type = 'pole' then 'pole' else 'salon' end,
         case when k.type = 'prive' then coalesce(nom_affiche(a.autre), 'Ancien membre') else k.nom end,
         case when k.type = 'prive' then null else k.description end,
         k.lecture_seule,
         (not k.lecture_seule or moi.gouv),
         k.pole_id,
         a.autre,
         coalesce(a.autre is not null and _l6_bloque(a.autre), false),
         case when d.id is null then null when d.retire_le is not null then 'Message retiré.' else left(d.contenu, 160) end,
         case when d.id is null then null when d.auteur_id = moi.uid then 'Vous' else d.auteur_nom end,
         d.auteur_id = moi.uid,
         d.created_at,
         (select count(*)::int from (select 1 from messages x
            where x.canal_id = k.id and x.auteur_id is distinct from moi.uid and x.retire_le is null
              and x.created_at > coalesce(cl.lu_jusquau, cm.lu_jusquau, moi.lu_defaut) limit 99) z),
         k.ordre
    from lis join canaux k on k.id = lis.cid cross join moi
    left join canal_lectures cl on cl.canal_id = k.id and cl.profil_id = moi.uid
    left join canal_membres cm on cm.canal_id = k.id and cm.profil_id = moi.uid
    left join lateral (select m.profil_id as autre from canal_membres m
                        where k.type = 'prive' and m.canal_id = k.id and m.profil_id <> moi.uid limit 1) a on true
    left join lateral (select x.id, x.contenu, x.auteur_id, x.auteur_nom, x.created_at, x.retire_le
                         from messages x where x.canal_id = k.id order by x.created_at desc limit 1) d on true
   order by coalesce(d.created_at, k.created_at) desc;
$function$$perf$;
    raise notice 'perf : % remplacée', 'mes_conversations';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 c6d23808)', 'mes_conversations';
  end if;
end $g$;

-- messages_non_lus
do $g$ begin
  if md5(pg_get_functiondef('messages_non_lus()'::regprocedure)) = '1dee974ef022a935bfd51501e64686c6' then
    execute $perf$CREATE OR REPLACE FUNCTION public.messages_non_lus()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- (perf) appelé chaque minute par chaque écran ouvert : seulement le compte (mêmes fils et mêmes règles que mes_conversations(),
  -- conversations bloquées exclues), sans dernier message ni noms.
  with moi as materialized (
    select auth.uid() as uid, est_gouvernement() as gouv, a_signe_charte() as charte,
           (a_signe_charte() and porte_la_carte()) as carte,
           greatest(now() - interval '14 days', coalesce((select p.charte_signee_le from profils p where p.id = auth.uid()), now())) as lu_defaut
  ), lis as (
    select k.id as cid from canaux k, moi
     where moi.uid is not null and ((moi.gouv and k.type <> 'prive') or (k.type = 'annonces' and moi.charte) or (k.ouvert_a_tous and moi.carte))
    union
    select m.canal_id from canal_membres m, moi where m.profil_id = moi.uid
    union
    select k.id from pole_membres pm join canaux k on k.pole_id = pm.pole_id, moi where pm.profil_id = moi.uid
  )
  select coalesce(sum(n.c), 0)::int
    from lis join canaux k on k.id = lis.cid cross join moi
    left join canal_lectures cl on cl.canal_id = k.id and cl.profil_id = moi.uid
    left join canal_membres cm on cm.canal_id = k.id and cm.profil_id = moi.uid
    left join lateral (select m.profil_id as autre from canal_membres m
                        where k.type = 'prive' and m.canal_id = k.id and m.profil_id <> moi.uid limit 1) a on true
    cross join lateral (select count(*)::int as c from (select 1 from messages x
            where x.canal_id = k.id and x.auteur_id is distinct from moi.uid and x.retire_le is null
              and x.created_at > coalesce(cl.lu_jusquau, cm.lu_jusquau, moi.lu_defaut) limit 99) z) n
   where not coalesce(a.autre is not null and _l6_bloque(a.autre), false);
$function$$perf$;
    raise notice 'perf : % remplacée', 'messages_non_lus';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 1dee974e)', 'messages_non_lus';
  end if;
end $g$;

-- je_suis_la
do $g$ begin
  if md5(pg_get_functiondef('je_suis_la()'::regprocedure)) = '0c54fdb80e4775fb2af23cc04f3a3705' then
    execute $perf$CREATE OR REPLACE FUNCTION public.je_suis_la()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_en boolean; n int := 0;
begin
  if auth.uid() is null or not _profil_actif(auth.uid()) then return jsonb_build_object('ok', false); end if;
  v_en := _l14_montre_en_ligne(auth.uid());
  if v_en then
    insert into messagerie_reglages (profil_id, vu_le) values (auth.uid(), now())
    on conflict (profil_id) do update set vu_le = now()
     where messagerie_reglages.vu_le is null or messagerie_reglages.vu_le < now() - interval '2 minutes';
  end if;
  -- (perf) on part de MES fils (appartenances et pôles) au lieu de parcourir tous les fils de la maison ; mêmes conditions.
  insert into canal_lectures (canal_id, profil_id, lu_jusquau, recu_jusquau)
  select k.id, auth.uid(), _lu_jusquau(k.id), now()
    from canaux k
   where k.id in (select m.canal_id from canal_membres m where m.profil_id = auth.uid()
                  union
                  select k2.id from pole_membres pm join canaux k2 on k2.pole_id = pm.pole_id where k2.type = 'pole' and pm.profil_id = auth.uid())
     and k.type in ('prive', 'groupe', 'pole') and not coalesce(k.ouvert_a_tous, false)
     and (exists (select 1 from canal_membres m where m.canal_id = k.id and m.profil_id = auth.uid())
          or (k.type = 'pole' and exists (select 1 from pole_membres pm where pm.pole_id = k.pole_id and pm.profil_id = auth.uid())))
     and exists (select 1 from messages x where x.canal_id = k.id and x.auteur_id is distinct from auth.uid()
                   and x.created_at > coalesce((select greatest(cl.recu_jusquau, cl.lu_jusquau) from canal_lectures cl
                                                 where cl.canal_id = k.id and cl.profil_id = auth.uid()), '-infinity'::timestamptz))
  on conflict (canal_id, profil_id) do update set recu_jusquau = now();
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'montrer_en_ligne', v_en, 'recus', n);
end $function$$perf$;
    raise notice 'perf : % remplacée', 'je_suis_la';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 0c54fdb8)', 'je_suis_la';
  end if;
end $g$;

-- poser_fuseau
do $g$ begin
  if md5(pg_get_functiondef('poser_fuseau(text)'::regprocedure)) = '3dc73e4bdb389994b3cd40af1c6e081d' then
    execute $perf$CREATE OR REPLACE FUNCTION public.poser_fuseau(p_fuseau text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare moi uuid := auth.uid(); f text := nullif(btrim(coalesce(p_fuseau, '')), '');
begin
  if moi is null or f is null or char_length(f) > 60 then return null; end if;
  -- (perf) fuseau inchangé (le cas de chaque ouverture) : rien à vérifier ni à écrire. pg_timezone_names lit toute la base
  -- des fuseaux sur le disque (≈ 60 ms ici, 550 ms en moyenne en production) : on ne la consulte plus que quand il change.
  if exists (select 1 from profils where id = moi and fuseau = f) then return f; end if;
  if f !~ '^(UTC|[A-Za-z]+(/[A-Za-z0-9_+-]+){1,2})$' or not exists (select 1 from pg_timezone_names where name = f) then return null; end if;
  -- seulement quand il change (voyage, nouveau téléphone) : pas d'écriture à chaque ouverture
  update profils set fuseau = f where id = moi and fuseau is distinct from f;
  return f;
end $function$$perf$;
    raise notice 'perf : % remplacée', 'poser_fuseau';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 3dc73e4b)', 'poser_fuseau';
  end if;
end $g$;

-- mes_demandes_qui_agit
do $g$ begin
  if md5(pg_get_functiondef('mes_demandes_qui_agit()'::regprocedure)) = '26c7e1186e4df0dea3f52d0b89a720ae' then
    execute $perf$CREATE OR REPLACE FUNCTION public.mes_demandes_qui_agit()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (perf) pré-filtre par index (j'en suis l'auteur, ou je suis référent familial de la personne concernée hors santé),
  -- puis la règle d'origine _est_famille_demande() sur ces seules demandes, au lieu de toutes les demandes ouvertes de la maison.
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'qui_agit', _qui_agit(d)) order by d.updated_at desc), '[]')
    from demandes d
   where auth.uid() is not null and d.statut not in ('resolue','close')
     and d.id in (select x.id from demandes x where x.auteur_id = auth.uid()
                  union
                  select x.id from suivi_referents s join demandes x on x.pour_personne_id = s.personne_id
                   where s.profil_id = auth.uid() and not coalesce(x.sante, false))
     and _est_famille_demande(d.id)
$function$$perf$;
    raise notice 'perf : % remplacée', 'mes_demandes_qui_agit';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 26c7e118)', 'mes_demandes_qui_agit';
  end if;
end $g$;

-- arrivees_recentes
do $g$ begin
  if md5(pg_get_functiondef('arrivees_recentes()'::regprocedure)) = 'c5751135b93e047de503013de55512e8' then
    execute $perf$CREATE OR REPLACE FUNCTION public.arrivees_recentes()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (perf) d'abord les 14 derniers jours (déjà exigés par _bo_arrivee_visible), puis la règle de visibilité sur ces seules lignes ;
  -- ce qui ne dépend que de moi (ma carte, suis-je mineur) est calculé une fois.
  with moi as materialized (select auth.uid() as uid, porte_la_carte() as carte, est_mineur(auth.uid()) as mineur)
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'profil_id', a.profil_id,
      'prenom', initcap(split_part(btrim(coalesce(p.prenom, '')), ' ', 1)),
      'nom', nullif(btrim(coalesce(nullif(p.nom_usage, ''), p.nom, '')), ''),
      'famille', nullif(btrim(coalesce(p.nom, '')), ''),
      'village', coalesce((select v.nom from villages v where v.id = p.village_id), nullif(btrim(p.village), '')),
      'arrive_le', a.arrive_le,
      'coucou_fait', exists (select 1 from coucous c where c.de = moi.uid and c.a = a.profil_id),
      'peut_ecrire', moi.carte and carte_valide(a.profil_id) and moi.mineur = est_mineur(a.profil_id)))
      order by a.arrive_le desc), '[]')
    from moi, arrivees a join profils p on p.id = a.profil_id
   where a.arrive_le > now() - interval '14 days' and a.profil_id <> moi.uid
     and _bo_arrivee_visible(a) $function$$perf$;
    raise notice 'perf : % remplacée', 'arrivees_recentes';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 c5751135)', 'arrivees_recentes';
  end if;
end $g$;

-- ma_journee
do $g$ begin
  if md5(pg_get_functiondef('ma_journee()'::regprocedure)) = '8b98afe646728d9e2e4b2061c51229dd' then
    execute $perf$CREATE OR REPLACE FUNCTION public.ma_journee()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) arrivees_liste : les cartes d'arrivée (arrivees reste le nombre à saluer)
-- (qui_fait_quoi) « Personne ne les a prises » (sans référent depuis plus de 24 h) juste après l'urgent, sans doublon dans « À prendre » ;
-- un rendez-vous déjà « À heure fixe » n'est pas répété dans « À nous d'agir » ; bureau.sans_referent_24h pour le compteur en tête
declare l_att jsonb; ids_att text[] := '{}'; ids_rdv text[] := '{}'; moi uuid := auth.uid(); l_moi jsonb; l_prendre jsonb; rdv jsonb; maison jsonb; bureau boolean; g jsonb; groupes jsonb := '[]'; arr jsonb;
begin
  if moi is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  bureau := est_gouvernement() or est_direction_bureau() or est_secretariat();
  l_moi := liste_demandes('a_moi', '{}');
  l_prendre := liste_demandes('a_prendre', '{}');
  l_att := liste_demandes('en_attente', '{}');
  select coalesce(array_agg(x->>'demande_id'), '{}') into ids_att
    from jsonb_array_elements(l_att->'groupes') gg, jsonb_array_elements(gg->'lignes') x;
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
  select coalesce(array_agg(x->>'accompagnement_id'), '{}') into ids_rdv from jsonb_array_elements(rdv) x;
  -- les groupes de la journée, dans l'ordre fixe
  for g in select * from jsonb_array_elements(l_moi->'groupes') loop
    continue when g->>'cle' in ('plus_tard','terminees','a_prendre');
    g := jsonb_set(g, '{lignes}', coalesce((select jsonb_agg(x) from jsonb_array_elements(g->'lignes') x
                                              where coalesce(x->'prochaine'->>'cible_id', '') <> all(ids_rdv)), '[]'));
    g := jsonb_set(g, '{nombre}', to_jsonb(jsonb_array_length(g->'lignes')));
    continue when jsonb_array_length(g->'lignes') = 0;
    groupes := groupes || g;
  end loop;
  if jsonb_array_length(rdv) > 0 then
    groupes := jsonb_build_array(jsonb_build_object('cle', 'heure_fixe', 'titre', 'À heure fixe', 'aide', 'Rendez-vous du jour, par heure.', 'nombre', jsonb_array_length(rdv), 'items', rdv)) || groupes;
  end if;
  if jsonb_array_length(maison) > 0 then
    groupes := groupes || jsonb_build_object('cle', 'pour_la_maison', 'titre', 'Pour la maison', 'aide', 'Annonces à relire, relais des autres pôles.', 'nombre', jsonb_array_length(maison), 'items', maison);
  end if;
  for g in select * from jsonb_array_elements(l_prendre->'groupes') loop
    g := jsonb_set(g, '{lignes}', coalesce((select jsonb_agg(x) from jsonb_array_elements(g->'lignes') x where (x->>'demande_id') <> all(ids_att)), '[]'));
    g := jsonb_set(g, '{nombre}', to_jsonb(jsonb_array_length(g->'lignes')));
    continue when jsonb_array_length(g->'lignes') = 0;
    groupes := groupes || g;
  end loop;
  for g in select * from jsonb_array_elements(l_att->'groupes') loop
    groupes := groupes || g;
  end loop;
  -- l'urgent toujours en premier, puis ce que personne n'a pris depuis plus de 24 h
  select coalesce(jsonb_agg(x order by case x->>'cle' when 'urgent' then 0 when 'sans_referent' then 1 else 2 end), '[]') into groupes from jsonb_array_elements(groupes) x;
  arr := arrivees_recentes();  -- (perf) calculées une fois (liste et nombre à saluer)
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
        'sans_referent_24h', (select count(*) from demandes d where d.statut not in ('resolue','close') and not coalesce(d.sante, false)
                         and d.referent_id is null and d.created_at < now() - interval '24 hours'),
        'nouveaux_inscrits', (select count(*) from profils p where p.charte_signee_le is not null and p.accueilli_le is null
                                and p.efface_le is null and p.sortie_le is null)) end,
    'arrivees_liste', arr,
    'arrivees', (select count(*) from jsonb_array_elements(arr) x where not coalesce((x->>'coucou_fait')::boolean, false)),
    'engagement', (select jsonb_build_object('minutes', coalesce(sum(t.minutes), 0), 'familles', count(distinct t.demande_id),
                     'points', (select count(*) from points_suivi s where s.par = moi and s.le >= date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'))
                     from temps_donne t where t.profil_id = moi and t.statut in ('compte','valide')
                      and t.le >= date_trunc('month', now() at time zone 'Europe/Paris')::date));
end $function$
$perf$;
    raise notice 'perf : % remplacée', 'ma_journee';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 8b98afe6)', 'ma_journee';
  end if;
end $g$;

-- liste_demandes
do $g$ begin
  if md5(pg_get_functiondef('liste_demandes(text,jsonb)'::regprocedure)) = 'f14d29842c18469e43faf7a368cc2b0e' then
    execute $perf$CREATE OR REPLACE FUNCTION public.liste_demandes(p_vue text DEFAULT 'a_moi'::text, p_filtres jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) chaque ligne dit si c'est un deuil (deuil)
-- (qui_fait_quoi) vue « en_attente » (sans référent depuis plus de 24 h : direction du pôle ; plus de 48 h : présidence et bureau),
-- groupe « sans_referent » en tête ; chaque ligne dit depuis quand elle attend (attente_h) et quand la famille a écrit
declare moi uuid := auth.uid(); bureau boolean; r record; pc jsonb; ligne jsonb; g text; lignes jsonb := '{}'; ordre text[];
        titres jsonb; out jsonb := '[]'; k text; mes_poles text[]; n_ouvertes int := 0; n_bloquees int := 0; n_retard int := 0; acc jsonb[] := '{}';
begin
  if moi is null or not est_equipe_bo() then raise exception 'Réservé à l''équipe.'; end if;
  bureau := est_gouvernement() or est_direction_bureau() or est_secretariat();
  select coalesce(array_agg(pole_id), '{}') into mes_poles from pole_membres where profil_id = moi and fonction <> 'jeune_releve';
  if p_vue not in ('a_moi','mon_pole','a_prendre','toutes','terminees','en_attente') then raise exception 'Vue inconnue.'; end if;
  if p_vue = 'toutes' and not bureau then p_vue := 'mon_pole'; end if;
  for r in
    select d.* from demandes d
     where case p_vue
             when 'a_moi' then d.statut not in ('resolue','close') and (d.referent_id = moi or exists (select 1 from accompagnement a where a.demande_id = d.id
                                and a.etat = 'a_faire' and a.responsable_id = moi))
             when 'mon_pole' then d.statut not in ('resolue','close') and d.pole_id = any(mes_poles)
             when 'a_prendre' then d.statut not in ('resolue','close') and d.referent_id is null and d.pole_id = any(mes_poles)
             when 'toutes' then d.statut not in ('resolue','close')
             when 'en_attente' then d.statut not in ('resolue','close') and d.referent_id is null and d.created_at < now() - interval '24 hours'
                  and (dirige_le_pole(case when coalesce(d.sante, false) then 'solidarite' else d.pole_id end)
                       or (d.created_at < now() - interval '48 hours' and not coalesce(d.sante, false) and (est_presidence() or est_gouvernement())))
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
    g := case when p_vue = 'en_attente' then 'sans_referent' else _bo_groupe(pc->>'regle') end;
    ligne := jsonb_strip_nulls(jsonb_build_object('demande_id', r.id, 'numero', r.numero, 'prenom', _bo_prenom(r.auteur_id),
      'pour', case when r.pour_personne_id is not null and niveau_demande(r.id) = 'complet'
                   then (select initcap(split_part(coalesce(x.prenom, ''), ' ', 1)) from personnes x where x.id = r.pour_personne_id) end,
      'motif', coalesce(r.motif, r.objet), 'ville', case when niveau_demande(r.id) = 'complet' then (select ville from profils where id = r.auteur_id) end,
      'pole_id', r.pole_id, 'pole_nom', (select nom from poles where id = r.pole_id), 'etat', pc->>'etat', 'etat_mot', pc->>'etat_mot',
      'suivie_par', pc->'suivie_par', 'c_est_a', pc->>'c_est_a', 'c_est_a_mot', pc->>'c_est_a_mot', 'elle_doit', pc->'elle_doit',
      'prochaine', jsonb_build_object('regle', pc->>'regle', 'type', pc->>'type', 'titre', pc->>'titre', 'raison', pc->>'raison',
                                      'bouton', pc->>'bouton', 'cible_id', pc->>'cible_id', 'echeance', pc->>'echeance',
                                      'peut_prendre', (pc->>'peut_prendre')::boolean, 'peut_confier', (pc->>'peut_confier')::boolean),
      'urgent', (pc->>'urgent')::boolean, 'deuil', coalesce((pc->>'deuil')::boolean, false), 'en_retard_jours', (pc->>'en_retard_jours')::int, 'groupe', g, 'cree_le', r.created_at,
      'attente_h', (pc->>'attente_h')::int, 'famille_a_ecrit_le', pc->>'famille_a_ecrit_le'));
    acc := array_append(acc, jsonb_build_array(g, ligne));  -- (perf) regroupées une fois après la boucle
    if g <> 'terminees' then n_ouvertes := n_ouvertes + 1; end if;
    if g = 'bloquees' then n_bloquees := n_bloquees + 1; end if;
    if coalesce((pc->>'en_retard_jours')::int, 0) > 0 then n_retard := n_retard + 1; end if;
  end loop;
  select coalesce(jsonb_object_agg(z.g, z.l), '{}') into lignes
    from (select e->>0 as g, jsonb_agg(e->1 order by o) as l from unnest(acc) with ordinality u(e, o) group by e->>0) z;
  ordre := array['urgent','sans_referent','points_du_jour','bloquees','ont_avance','a_nous','plus_tard','a_prendre','terminees'];
  titres := jsonb_build_object(
    'urgent', jsonb_build_array('Urgent', 'Toujours en premier.'),
    'sans_referent', jsonb_build_array('Personne ne les a prises', 'Sans référent depuis plus de 24 h : prenez-la ou confiez-la.'),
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
end $function$
$perf$;
    raise notice 'perf : % remplacée', 'liste_demandes';
  else
    raise notice 'perf : % IGNORÉE (définition différente de celle mesurée, garde md5 f14d2984)', 'liste_demandes';
  end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.accompagnateurs'::regclass and polname = 'r_accompagnateurs') = '7d94e0d35a4f4b89590d0a9d0c43d56c' then execute $perf$ALTER POLICY r_accompagnateurs ON public.accompagnateurs USING (((profil_id = ( SELECT auth.uid())) OR ( SELECT est_gouvernement())))$perf$;
  else raise notice 'perf : règle accompagnateurs.r_accompagnateurs IGNORÉE (garde md5 7d94e0d3)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.accompagnement'::regclass and polname = 'r_accompagnement') = '504f9c8a34a52969d51ca3e37386cc3f' then execute $perf$ALTER POLICY r_accompagnement ON public.accompagnement USING ((peut_repondre_demande(demande_id) OR ((type = 'relais'::text) AND (relais_statut IS NOT NULL) AND ((relais_profil_id = ( SELECT auth.uid())) OR ((relais_profil_id IS NULL) AND est_equipe_pole(pole_relais))) AND (NOT _bo_demande_sante(demande_id)))))$perf$;
  else raise notice 'perf : règle accompagnement.r_accompagnement IGNORÉE (garde md5 504f9c8a)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.accompagnement_modeles'::regclass and polname = 'r_accompagnement_modeles') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_accompagnement_modeles ON public.accompagnement_modeles USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle accompagnement_modeles.r_accompagnement_modeles IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.accompagnements'::regclass and polname = 'r_accompagnements') = 'd19eeb9bb15b6d6ac57920f546eed861' then execute $perf$ALTER POLICY r_accompagnements ON public.accompagnements USING (((profil_id = ( SELECT auth.uid())) OR peut_gerer_evenement(evenement_id)))$perf$;
  else raise notice 'perf : règle accompagnements.r_accompagnements IGNORÉE (garde md5 d19eeb9b)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.actions_types'::regclass and polname = 'r_actions_types') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_actions_types ON public.actions_types USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle actions_types.r_actions_types IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.arrivees'::regclass and polname = 'r_arrivees') = 'ee2821561bcdae23da3431248d553db9' then execute $perf$ALTER POLICY r_arrivees ON public.arrivees USING ((profil_id = ( SELECT auth.uid())))$perf$;
  else raise notice 'perf : règle arrivees.r_arrivees IGNORÉE (garde md5 ee282156)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.besoins_modeles'::regclass and polname = 'r_besoins_modeles') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_besoins_modeles ON public.besoins_modeles USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle besoins_modeles.r_besoins_modeles IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.blocages'::regclass and polname = 'r_blocages') = 'ee2821561bcdae23da3431248d553db9' then execute $perf$ALTER POLICY r_blocages ON public.blocages USING ((profil_id = ( SELECT auth.uid())))$perf$;
  else raise notice 'perf : règle blocages.r_blocages IGNORÉE (garde md5 ee282156)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.cagnotte_sorties'::regclass and polname = 'r_cagnotte_sorties') = 'f59a70185d1f46c97ed4a611896407f3' then execute $perf$ALTER POLICY r_cagnotte_sorties ON public.cagnotte_sorties USING ((( SELECT voit_finances()) OR (demande_par = ( SELECT auth.uid())) OR (EXISTS ( SELECT 1
   FROM cagnottes c
  WHERE ((c.id = cagnotte_sorties.cagnotte_id) AND (c.referent_id = ( SELECT auth.uid())))))))$perf$;
  else raise notice 'perf : règle cagnotte_sorties.r_cagnotte_sorties IGNORÉE (garde md5 f59a7018)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.cagnottes'::regclass and polname = 'r_cagnottes') = '04f8192b2c9452711ce963df7356ca90' then execute $perf$ALTER POLICY r_cagnottes ON public.cagnottes USING ((public OR ( SELECT a_signe_charte()) OR ( SELECT est_gouvernement()) OR ( SELECT est_tresorerie())))$perf$;
  else raise notice 'perf : règle cagnottes.r_cagnottes IGNORÉE (garde md5 04f8192b)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.canal_membres'::regclass and polname = 'd_canal_membres') = 'ad4d6bc25f9e38c3f875454c35c380c6' then execute $perf$ALTER POLICY d_canal_membres ON public.canal_membres USING ((( SELECT est_gouvernement()) AND (NOT _canal_prive(canal_id))))$perf$;
  else raise notice 'perf : règle canal_membres.d_canal_membres IGNORÉE (garde md5 ad4d6bc2)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.canal_membres'::regclass and polname = 'i_canal_membres') = '72c0b73b6d8118c13bf1c2eedfb04eb7' then execute $perf$ALTER POLICY i_canal_membres ON public.canal_membres WITH CHECK ((( SELECT est_gouvernement()) AND (NOT _canal_prive(canal_id))))$perf$;
  else raise notice 'perf : règle canal_membres.i_canal_membres IGNORÉE (garde md5 72c0b73b)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.canal_membres'::regclass and polname = 'r_canal_membres') = 'f35bdcfcd992e3a6f79f79a8c4f4d059' then execute $perf$ALTER POLICY r_canal_membres ON public.canal_membres USING (((profil_id = ( SELECT auth.uid())) OR (( SELECT est_gouvernement()) AND (NOT _canal_prive(canal_id)))))$perf$;
  else raise notice 'perf : règle canal_membres.r_canal_membres IGNORÉE (garde md5 f35bdcfc)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.canal_membres'::regclass and polname = 'u_canal_membres') = 'ee2821561bcdae23da3431248d553db9' then execute $perf$ALTER POLICY u_canal_membres ON public.canal_membres USING ((profil_id = ( SELECT auth.uid())))$perf$;
  else raise notice 'perf : règle canal_membres.u_canal_membres IGNORÉE (garde md5 ee282156)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.canal_membres'::regclass and polname = 'w_canal_membres') = '24f79edda326735c6c642e4a813ca292' then execute $perf$ALTER POLICY w_canal_membres ON public.canal_membres USING ((( SELECT est_gouvernement()) AND (NOT _canal_prive(canal_id)))) WITH CHECK ((( SELECT est_gouvernement()) AND (NOT _canal_prive(canal_id))))$perf$;
  else raise notice 'perf : règle canal_membres.w_canal_membres IGNORÉE (garde md5 24f79edd)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.clotures'::regclass and polname = 'r_clotures') = '39723efbe05fa61019dd4db86dfdb459' then execute $perf$ALTER POLICY r_clotures ON public.clotures USING ((( SELECT voit_finances()) OR (personne_id = ( SELECT auth.uid()))))$perf$;
  else raise notice 'perf : règle clotures.r_clotures IGNORÉE (garde md5 39723efb)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.coucous'::regclass and polname = 'r_coucous') = '22c6e44834538241069d035e0ac2ceca' then execute $perf$ALTER POLICY r_coucous ON public.coucous USING (((de = ( SELECT auth.uid())) OR (a = ( SELECT auth.uid()))))$perf$;
  else raise notice 'perf : règle coucous.r_coucous IGNORÉE (garde md5 22c6e448)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.deces_signales'::regclass and polname = 'r_deces_signales') = '581a81298370593bb79b2d619b1425d3' then execute $perf$ALTER POLICY r_deces_signales ON public.deces_signales USING ((( SELECT est_gouvernement()) OR ( SELECT est_secretariat()) OR dirige_le_pole('solidarite'::text) OR (signale_par = ( SELECT auth.uid()))))$perf$;
  else raise notice 'perf : règle deces_signales.r_deces_signales IGNORÉE (garde md5 581a8129)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demande_message_objets'::regclass and polname = 'r_demande_message_objets') = '6e0c45f4b7e24cdcad7922cd6bd430a7' then execute $perf$ALTER POLICY r_demande_message_objets ON public.demande_message_objets USING ((lit_echanges_demande(demande_id) OR ((message_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM demandes d
  WHERE ((d.id = demande_message_objets.demande_id) AND ((d.auteur_id = ( SELECT auth.uid())) OR ((NOT COALESCE(d.sante, false)) AND (d.pour_personne_id IS NOT NULL) AND est_referent_de(d.pour_personne_id)))))))))$perf$;
  else raise notice 'perf : règle demande_message_objets.r_demande_message_objets IGNORÉE (garde md5 6e0c45f4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demande_messages'::regclass and polname = 'i_demande_messages') = '5bd5f6a8e0bfae8d5491af3164127f7e' then execute $perf$ALTER POLICY i_demande_messages ON public.demande_messages WITH CHECK ((lit_echanges_demande(demande_id) OR ((NOT interne) AND (EXISTS ( SELECT 1
   FROM demandes d
  WHERE ((d.id = demande_messages.demande_id) AND ((d.auteur_id = ( SELECT auth.uid())) OR ((NOT COALESCE(d.sante, false)) AND (d.pour_personne_id IS NOT NULL) AND est_referent_de(d.pour_personne_id)))))))))$perf$;
  else raise notice 'perf : règle demande_messages.i_demande_messages IGNORÉE (garde md5 5bd5f6a8)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demande_messages'::regclass and polname = 'r_demande_messages') = 'd138537ac8c63a77ddd52d7c867ebd6c' then execute $perf$ALTER POLICY r_demande_messages ON public.demande_messages USING ((lit_echanges_demande(demande_id) OR ((NOT interne) AND (EXISTS ( SELECT 1
   FROM demandes d
  WHERE ((d.id = demande_messages.demande_id) AND ((d.auteur_id = ( SELECT auth.uid())) OR ((NOT COALESCE(d.sante, false)) AND (d.pour_personne_id IS NOT NULL) AND est_referent_de(d.pour_personne_id)))))))))$perf$;
  else raise notice 'perf : règle demande_messages.r_demande_messages IGNORÉE (garde md5 d138537a)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demande_pieces'::regclass and polname = 'd_demande_pieces') = '6df7917c09c0a637a8d36d485d05494b' then execute $perf$ALTER POLICY d_demande_pieces ON public.demande_pieces USING (((ajoute_par = ( SELECT auth.uid())) AND (NOT (confidentiel AND (chemin IS NOT NULL)))))$perf$;
  else raise notice 'perf : règle demande_pieces.d_demande_pieces IGNORÉE (garde md5 6df7917c)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demande_pieces'::regclass and polname = 'i_demande_pieces') = '4e91bcb4c1d3323b3235e4d0e8e6a26a' then execute $perf$ALTER POLICY i_demande_pieces ON public.demande_pieces WITH CHECK (((ajoute_par = ( SELECT auth.uid())) AND voit_pieces(demande_id) AND (etat = 'recue'::text) AND (chemin IS NOT NULL) AND ((NOT confidentiel) OR coffre_acces(demande_id))))$perf$;
  else raise notice 'perf : règle demande_pieces.i_demande_pieces IGNORÉE (garde md5 4e91bcb4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demandes'::regclass and polname = 'i_demandes') = 'da4022d5a44013d8123a05cd843c074e' then execute $perf$ALTER POLICY i_demandes ON public.demandes WITH CHECK (((( SELECT auth.uid()) IS NOT NULL) AND ( SELECT a_signe_charte()) AND (( SELECT porte_la_carte()) OR ((pour_personne_id IS NULL) AND _service_ouvert_sans_carte(service_id))) AND ((pour_personne_id IS NULL) OR est_referent_de(pour_personne_id) OR gere_personne(pour_personne_id))))$perf$;
  else raise notice 'perf : règle demandes.i_demandes IGNORÉE (garde md5 da4022d5)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demandes'::regclass and polname = 'r_demandes') = '10ed165def53c8f9d8dc67366ddbd750' then execute $perf$ALTER POLICY r_demandes ON public.demandes USING (((auteur_id = ( SELECT auth.uid())) OR (sante AND (_referent_en_poste(referent_id, pole_id, sante) OR dirige_le_pole(pole_id))) OR ((NOT COALESCE(sante, false)) AND (est_equipe_pole(pole_id) OR _referent_en_poste(referent_id, pole_id, sante))) OR ((NOT COALESCE(sante, false)) AND (pour_personne_id IS NOT NULL) AND est_referent_de(pour_personne_id))))$perf$;
  else raise notice 'perf : règle demandes.r_demandes IGNORÉE (garde md5 10ed165d)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demandes_rattachement'::regclass and polname = 'r_rattachements') = 'eb44ab5856b525a0cd46a4d9c5441409' then execute $perf$ALTER POLICY r_rattachements ON public.demandes_rattachement USING (((cible_id = ( SELECT auth.uid())) OR ( SELECT est_gouvernement())))$perf$;
  else raise notice 'perf : règle demandes_rattachement.r_rattachements IGNORÉE (garde md5 eb44ab58)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demandes_suppression_compte'::regclass and polname = 'r_demandes_suppression') = '9a4a11dbf306b2552fd885f71c184af1' then execute $perf$ALTER POLICY r_demandes_suppression ON public.demandes_suppression_compte USING (((profil_id = ( SELECT auth.uid())) OR ( SELECT est_gouvernement()) OR ( SELECT est_secretariat())))$perf$;
  else raise notice 'perf : règle demandes_suppression_compte.r_demandes_suppression IGNORÉE (garde md5 9a4a11db)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.demarches_modeles'::regclass and polname = 'r_demarches_modeles') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_demarches_modeles ON public.demarches_modeles USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle demarches_modeles.r_demarches_modeles IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.depenses'::regclass and polname = 'r_depenses') = 'c0b56e4d39d2e3770bda20d03c98fbce' then execute $perf$ALTER POLICY r_depenses ON public.depenses USING ((( SELECT voit_finances()) OR (saisi_par = ( SELECT auth.uid())) OR (dirige_le_pole(pole_id) AND (NOT au_profit_famille) AND (categorie <> 'aides'::text) AND (COALESCE(reference, ''::text) !~~ 'frais:%'::text))))$perf$;
  else raise notice 'perf : règle depenses.r_depenses IGNORÉE (garde md5 c0b56e4d)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.depots'::regclass and polname = 'r_depots') = '5d4b71dac4a240c97d0927e13bf13f17' then execute $perf$ALTER POLICY r_depots ON public.depots USING (( SELECT voit_finances()))$perf$;
  else raise notice 'perf : règle depots.r_depots IGNORÉE (garde md5 5d4b71da)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.documents'::regclass and polname = 'r_documents') = 'dcd13d69d721db12ad5fcbf6debd273c' then execute $perf$ALTER POLICY r_documents ON public.documents USING (
CASE
    WHEN administratif THEN ( SELECT est_gouvernement())
    ELSE voit_document(pole_id)
END)$perf$;
  else raise notice 'perf : règle documents.r_documents IGNORÉE (garde md5 dcd13d69)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.documents'::regclass and polname = 'w_documents') = '811c56f2141b740256fa94ac9f0d2260' then execute $perf$ALTER POLICY w_documents ON public.documents USING (
CASE
    WHEN administratif THEN ( SELECT est_gouvernement())
    ELSE gere_document(pole_id)
END) WITH CHECK (
CASE
    WHEN administratif THEN (( SELECT est_gouvernement()) AND (pole_id IS NULL))
    ELSE gere_document(pole_id)
END)$perf$;
  else raise notice 'perf : règle documents.w_documents IGNORÉE (garde md5 811c56f2)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.echeances_en_ligne'::regclass and polname = 'r_echeances_en_ligne') = '4b0763a1e36bb2bc63a32fd188b07df5' then execute $perf$ALTER POLICY r_echeances_en_ligne ON public.echeances_en_ligne USING ((( SELECT voit_finances()) OR (EXISTS ( SELECT 1
   FROM paiements_en_ligne l
  WHERE ((l.id = echeances_en_ligne.paiement_en_ligne_id) AND (l.profil_id = ( SELECT auth.uid())))))))$perf$;
  else raise notice 'perf : règle echeances_en_ligne.r_echeances_en_ligne IGNORÉE (garde md5 4b0763a1)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.envois_groupes'::regclass and polname = 'r_envois') = '09aa671a205a5a6cfc89e0ed05741c48' then execute $perf$ALTER POLICY r_envois ON public.envois_groupes USING ((( SELECT est_gouvernement()) OR ( SELECT est_secretariat()) OR ( SELECT est_direction_bureau())))$perf$;
  else raise notice 'perf : règle envois_groupes.r_envois IGNORÉE (garde md5 09aa671a)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.evenement_messages'::regclass and polname = 'r_ev_messages') = 'e69193ca9947f00392832c789a7f39d8' then execute $perf$ALTER POLICY r_ev_messages ON public.evenement_messages USING ((_informe_evenement(evenement_id) OR (EXISTS ( SELECT 1
   FROM inscriptions i
  WHERE ((i.evenement_id = evenement_messages.evenement_id) AND (i.profil_id = ( SELECT auth.uid())) AND (i.annulee_le IS NULL))))))$perf$;
  else raise notice 'perf : règle evenement_messages.r_ev_messages IGNORÉE (garde md5 e69193ca)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.evenements'::regclass and polname = 'w_evenements') = '7f4c0cf074d1bc6679101578e1593484' then execute $perf$ALTER POLICY w_evenements ON public.evenements USING ((( SELECT est_gouvernement()) OR peut_creer_pour_pole(pole_id))) WITH CHECK ((( SELECT est_gouvernement()) OR peut_creer_pour_pole(pole_id)))$perf$;
  else raise notice 'perf : règle evenements.w_evenements IGNORÉE (garde md5 7f4c0cf0)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.fiches_demarches'::regclass and polname = 'r_fiches_demarches') = '14325bbe7f19219f181423cc4b5f5005' then execute $perf$ALTER POLICY r_fiches_demarches ON public.fiches_demarches USING ((actif OR ( SELECT _est_equipe())))$perf$;
  else raise notice 'perf : règle fiches_demarches.r_fiches_demarches IGNORÉE (garde md5 14325bbe)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.foyer_membres'::regclass and polname = 'd_foyer_membres') = '9110933c9c78cc62089d050fca2a4801' then execute $perf$ALTER POLICY d_foyer_membres ON public.foyer_membres USING (( SELECT est_gouvernement()))$perf$;
  else raise notice 'perf : règle foyer_membres.d_foyer_membres IGNORÉE (garde md5 9110933c)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.foyer_membres'::regclass and polname = 'r_foyer_membres') = '8d23185eb09a358811d9b56667c94bb8' then execute $perf$ALTER POLICY r_foyer_membres ON public.foyer_membres USING ((( SELECT est_gouvernement()) OR est_de_mon_foyer(foyer_id)))$perf$;
  else raise notice 'perf : règle foyer_membres.r_foyer_membres IGNORÉE (garde md5 8d23185e)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.foyers'::regclass and polname = 'r_foyers') = '4b9c12120417b58e4a798cf266f23b68' then execute $perf$ALTER POLICY r_foyers ON public.foyers USING ((( SELECT est_gouvernement()) OR est_de_mon_foyer(id)))$perf$;
  else raise notice 'perf : règle foyers.r_foyers IGNORÉE (garde md5 4b9c1212)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.foyers'::regclass and polname = 'w_foyers') = '319c93279f31121c18cbc2116a84270b' then execute $perf$ALTER POLICY w_foyers ON public.foyers USING (( SELECT est_gouvernement())) WITH CHECK (( SELECT est_gouvernement()))$perf$;
  else raise notice 'perf : règle foyers.w_foyers IGNORÉE (garde md5 319c9327)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.frais_avances'::regclass and polname = 'r_frais_avances') = '6c24238f95038df59632b05fe6a20b9d' then execute $perf$ALTER POLICY r_frais_avances ON public.frais_avances USING (((profil_id = ( SELECT auth.uid())) OR ( SELECT voit_finances())))$perf$;
  else raise notice 'perf : règle frais_avances.r_frais_avances IGNORÉE (garde md5 6c24238f)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.guides'::regclass and polname = 'r_guides') = 'b3b3b08777360546899db966610ec99a' then execute $perf$ALTER POLICY r_guides ON public.guides USING ((( SELECT auth.uid()) IS NOT NULL))$perf$;
  else raise notice 'perf : règle guides.r_guides IGNORÉE (garde md5 b3b3b087)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.guides'::regclass and polname = 'w_guides') = 'fe618bf7691fb84721e1b1bcc12f4225' then execute $perf$ALTER POLICY w_guides ON public.guides USING ((( SELECT est_gouvernement()) OR dirige_le_pole(( SELECT s.pole_id
   FROM services s
  WHERE (s.id = guides.service_id))))) WITH CHECK ((( SELECT est_gouvernement()) OR dirige_le_pole(( SELECT s.pole_id
   FROM services s
  WHERE (s.id = guides.service_id)))))$perf$;
  else raise notice 'perf : règle guides.w_guides IGNORÉE (garde md5 fe618bf7)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.guides_equipe'::regclass and polname = 'r_guides_equipe') = '8edff27d7c67eaf16bdfa18e40e86567' then execute $perf$ALTER POLICY r_guides_equipe ON public.guides_equipe USING ((( SELECT est_gouvernement()) OR est_du_pole(_pole_du_guide(cle)) OR (EXISTS ( SELECT 1
   FROM pole_membres
  WHERE (pole_membres.profil_id = ( SELECT auth.uid()))))))$perf$;
  else raise notice 'perf : règle guides_equipe.r_guides_equipe IGNORÉE (garde md5 8edff27d)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.guides_equipe'::regclass and polname = 'w_guides_equipe') = '53b34edc25e4ad393b8dd8c83d399f97' then execute $perf$ALTER POLICY w_guides_equipe ON public.guides_equipe USING ((( SELECT est_gouvernement()) OR dirige_le_pole(_pole_du_guide(cle)))) WITH CHECK ((( SELECT est_gouvernement()) OR dirige_le_pole(_pole_du_guide(cle))))$perf$;
  else raise notice 'perf : règle guides_equipe.w_guides_equipe IGNORÉE (garde md5 53b34edc)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.guides_famille'::regclass and polname = 'r_guides_famille') = '14325bbe7f19219f181423cc4b5f5005' then execute $perf$ALTER POLICY r_guides_famille ON public.guides_famille USING ((actif OR ( SELECT _est_equipe())))$perf$;
  else raise notice 'perf : règle guides_famille.r_guides_famille IGNORÉE (garde md5 14325bbe)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.impact_mois'::regclass and polname = 'r_impact_mois') = 'b3bfb5c4aaa2f2ec7303a1157a65e6c5' then execute $perf$ALTER POLICY r_impact_mois ON public.impact_mois USING (((( SELECT est_gouvernement()) OR ( SELECT est_direction_bureau()) OR ( SELECT est_secretariat())) AND ((NOT financier) OR ( SELECT voit_finances()))))$perf$;
  else raise notice 'perf : règle impact_mois.r_impact_mois IGNORÉE (garde md5 b3bfb5c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.inactifs_prevenus'::regclass and polname = 'r_inactifs_prevenus') = '8cd8491b935380cceb1aed4e1d0a6f0d' then execute $perf$ALTER POLICY r_inactifs_prevenus ON public.inactifs_prevenus USING ((( SELECT est_gouvernement()) OR ( SELECT est_secretariat())))$perf$;
  else raise notice 'perf : règle inactifs_prevenus.r_inactifs_prevenus IGNORÉE (garde md5 8cd8491b)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.inscriptions'::regclass and polname = 'essai_a_soi') = 'f67ec0d7b92627976c9ddb84919db6eb' then execute $perf$ALTER POLICY essai_a_soi ON public.inscriptions USING (((NOT essai) OR (profil_id = ( SELECT auth.uid())))) WITH CHECK (((NOT essai) OR (profil_id = ( SELECT auth.uid()))))$perf$;
  else raise notice 'perf : règle inscriptions.essai_a_soi IGNORÉE (garde md5 f67ec0d7)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.inscriptions'::regclass and polname = 'r_inscriptions') = '6acaea8b97a66b07324a719a13aed11c' then execute $perf$ALTER POLICY r_inscriptions ON public.inscriptions USING (((profil_id = ( SELECT auth.uid())) OR _bo2_voit_inscriptions(evenement_id)))$perf$;
  else raise notice 'perf : règle inscriptions.r_inscriptions IGNORÉE (garde md5 6acaea8b)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.inscriptions'::regclass and polname = 'w_inscriptions_d') = '9d58cfd4d5c1f754793d9d688a4168dc' then execute $perf$ALTER POLICY w_inscriptions_d ON public.inscriptions USING ((( SELECT est_gouvernement()) OR peut_gerer_evenement(evenement_id)))$perf$;
  else raise notice 'perf : règle inscriptions.w_inscriptions_d IGNORÉE (garde md5 9d58cfd4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.inscriptions'::regclass and polname = 'w_inscriptions_i') = '2c493f95632e0fdf77c34d5feaa6e7ac' then execute $perf$ALTER POLICY w_inscriptions_i ON public.inscriptions WITH CHECK ((( SELECT est_gouvernement()) OR peut_gerer_evenement(evenement_id)))$perf$;
  else raise notice 'perf : règle inscriptions.w_inscriptions_i IGNORÉE (garde md5 2c493f95)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.inscriptions'::regclass and polname = 'w_inscriptions_u') = 'ff7f5ee69f35d8f28fc113e71cfd524a' then execute $perf$ALTER POLICY w_inscriptions_u ON public.inscriptions USING ((( SELECT est_gouvernement()) OR peut_gerer_evenement(evenement_id))) WITH CHECK ((( SELECT est_gouvernement()) OR peut_gerer_evenement(evenement_id)))$perf$;
  else raise notice 'perf : règle inscriptions.w_inscriptions_u IGNORÉE (garde md5 ff7f5ee6)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.journal'::regclass and polname = 'r_journal') = 'ef81fa361d5cf45adda040f15748ad49' then execute $perf$ALTER POLICY r_journal ON public.journal USING (((( SELECT est_gouvernement()) OR ( SELECT est_secretariat())) AND _journal_ligne_visible(objet, objet_id)))$perf$;
  else raise notice 'perf : règle journal.r_journal IGNORÉE (garde md5 ef81fa36)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.journal_archive'::regclass and polname = 'r_journal_archive') = '9110933c9c78cc62089d050fca2a4801' then execute $perf$ALTER POLICY r_journal_archive ON public.journal_archive USING (( SELECT est_gouvernement()))$perf$;
  else raise notice 'perf : règle journal_archive.r_journal_archive IGNORÉE (garde md5 9110933c)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.menage_rapports'::regclass and polname = 'r_menage_rapports') = '9110933c9c78cc62089d050fca2a4801' then execute $perf$ALTER POLICY r_menage_rapports ON public.menage_rapports USING (( SELECT est_gouvernement()))$perf$;
  else raise notice 'perf : règle menage_rapports.r_menage_rapports IGNORÉE (garde md5 9110933c)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.messages'::regclass and polname = 'd_messages') = 'ad4d6bc25f9e38c3f875454c35c380c6' then execute $perf$ALTER POLICY d_messages ON public.messages USING ((( SELECT est_gouvernement()) AND (NOT _canal_prive(canal_id))))$perf$;
  else raise notice 'perf : règle messages.d_messages IGNORÉE (garde md5 ad4d6bc2)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.messages'::regclass and polname = 'i_messages') = '65436ae9ec3b6e7e38f053124e01c4b4' then execute $perf$ALTER POLICY i_messages ON public.messages WITH CHECK ((peut_lire_canal(canal_id) AND (( SELECT est_gouvernement()) OR (NOT (EXISTS ( SELECT 1
   FROM canaux
  WHERE ((canaux.id = messages.canal_id) AND canaux.lecture_seule)))))))$perf$;
  else raise notice 'perf : règle messages.i_messages IGNORÉE (garde md5 65436ae9)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.modeles_reponse'::regclass and polname = 'r_modeles_reponse') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_modeles_reponse ON public.modeles_reponse USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle modeles_reponse.r_modeles_reponse IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.modeles_reponse_blocs'::regclass and polname = 'r_modeles_reponse_blocs') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_modeles_reponse_blocs ON public.modeles_reponse_blocs USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle modeles_reponse_blocs.r_modeles_reponse_blocs IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.mots_joola'::regclass and polname = 'r_mots') = '1a4b5c7fe0cb59aa7c745dbbe50e42f6' then execute $perf$ALTER POLICY r_mots ON public.mots_joola USING ((publie OR ( SELECT gere_mots_joola())))$perf$;
  else raise notice 'perf : règle mots_joola.r_mots IGNORÉE (garde md5 1a4b5c7f)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.mots_joola'::regclass and polname = 'w_mots') = '8a39b6d01b7f80bb3f3e9d9040e3c56b' then execute $perf$ALTER POLICY w_mots ON public.mots_joola USING (( SELECT gere_mots_joola())) WITH CHECK (( SELECT gere_mots_joola()))$perf$;
  else raise notice 'perf : règle mots_joola.w_mots IGNORÉE (garde md5 8a39b6d0)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.notifications'::regclass and polname = 'r_notifications') = 'ee2821561bcdae23da3431248d553db9' then execute $perf$ALTER POLICY r_notifications ON public.notifications USING ((profil_id = ( SELECT auth.uid())))$perf$;
  else raise notice 'perf : règle notifications.r_notifications IGNORÉE (garde md5 ee282156)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.notifications'::regclass and polname = 'u_notifications') = '5729c3dcaa84c9181befafdf2d7d1a68' then execute $perf$ALTER POLICY u_notifications ON public.notifications USING ((profil_id = ( SELECT auth.uid()))) WITH CHECK ((profil_id = ( SELECT auth.uid())))$perf$;
  else raise notice 'perf : règle notifications.u_notifications IGNORÉE (garde md5 5729c3dc)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.offres_pro'::regclass and polname = 'd_offres_pro') = 'eb482dcf3797f263a6630bc1e59471d8' then execute $perf$ALTER POLICY d_offres_pro ON public.offres_pro USING (((auteur_id = ( SELECT auth.uid())) OR ( SELECT est_gouvernement())))$perf$;
  else raise notice 'perf : règle offres_pro.d_offres_pro IGNORÉE (garde md5 eb482dcf)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.offres_pro'::regclass and polname = 'i_offres_pro') = '7b8f73306be83eeae40b46fe406d3cea' then execute $perf$ALTER POLICY i_offres_pro ON public.offres_pro WITH CHECK (((auteur_id = ( SELECT auth.uid())) AND ( SELECT a_signe_charte()) AND ( SELECT porte_la_carte()) AND (NOT est_mineur(( SELECT auth.uid())))))$perf$;
  else raise notice 'perf : règle offres_pro.i_offres_pro IGNORÉE (garde md5 7b8f7330)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.offres_pro'::regclass and polname = 'r_offres_pro') = 'ab6bc132f3dd29cc31292f1254b3b31c' then execute $perf$ALTER POLICY r_offres_pro ON public.offres_pro USING (((( SELECT auth.uid()) IS NOT NULL) AND ((auteur_id = ( SELECT auth.uid())) OR ( SELECT est_gouvernement()) OR (( SELECT porte_la_carte()) AND (statut = 'ouverte'::text)) OR (EXISTS ( SELECT 1
   FROM pole_membres m
  WHERE ((m.profil_id = ( SELECT auth.uid())) AND (m.pole_id = 'entrepreneuriat'::text) AND (m.fonction <> 'jeune_releve'::fonction_pole)))))))$perf$;
  else raise notice 'perf : règle offres_pro.r_offres_pro IGNORÉE (garde md5 ab6bc132)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.offres_pro'::regclass and polname = 'u_offres_pro') = '45971fcf8b73f6ac6477c71b1f40fcbc' then execute $perf$ALTER POLICY u_offres_pro ON public.offres_pro USING (((auteur_id = ( SELECT auth.uid())) OR ( SELECT est_gouvernement()) OR (EXISTS ( SELECT 1
   FROM pole_membres m
  WHERE ((m.profil_id = ( SELECT auth.uid())) AND (m.pole_id = 'entrepreneuriat'::text) AND (m.fonction <> 'jeune_releve'::fonction_pole)))))) WITH CHECK (((auteur_id = ( SELECT auth.uid())) OR ( SELECT est_gouvernement()) OR (EXISTS ( SELECT 1
   FROM pole_membres m
  WHERE ((m.profil_id = ( SELECT auth.uid())) AND (m.pole_id = 'entrepreneuriat'::text) AND (m.fonction <> 'jeune_releve'::fonction_pole))))))$perf$;
  else raise notice 'perf : règle offres_pro.u_offres_pro IGNORÉE (garde md5 45971fcf)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.paiements'::regclass and polname = 'r_paiements') = '0f208266267efe27e793453ae23c8ef5' then execute $perf$ALTER POLICY r_paiements ON public.paiements USING (((profil_id = ( SELECT auth.uid())) OR ( SELECT voit_finances()) OR (encaisse_par = ( SELECT auth.uid()))))$perf$;
  else raise notice 'perf : règle paiements.r_paiements IGNORÉE (garde md5 0f208266)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.paiements_en_ligne'::regclass and polname = 'r_paiements_en_ligne') = '72e15d5447714c20fdb321ece6a5157d' then execute $perf$ALTER POLICY r_paiements_en_ligne ON public.paiements_en_ligne USING (((profil_id = ( SELECT auth.uid())) OR (payeur_id = ( SELECT auth.uid())) OR ( SELECT voit_finances())))$perf$;
  else raise notice 'perf : règle paiements_en_ligne.r_paiements_en_ligne IGNORÉE (garde md5 72e15d54)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.parcours'::regclass and polname = 'r_parcours') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_parcours ON public.parcours USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle parcours.r_parcours IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.parcours_etapes'::regclass and polname = 'r_parcours_etapes') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_parcours_etapes ON public.parcours_etapes USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle parcours_etapes.r_parcours_etapes IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.personnes'::regclass and polname = 'i_personnes') = 'caa982da03ae135ef67a21fbd588ff16' then execute $perf$ALTER POLICY i_personnes ON public.personnes WITH CHECK (( SELECT est_gouvernement()))$perf$;
  else raise notice 'perf : règle personnes.i_personnes IGNORÉE (garde md5 caa982da)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.phrases_famille'::regclass and polname = 'r_phrases_famille') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_phrases_famille ON public.phrases_famille USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle phrases_famille.r_phrases_famille IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.plan_comptable'::regclass and polname = 'r_plan') = '5d4b71dac4a240c97d0927e13bf13f17' then execute $perf$ALTER POLICY r_plan ON public.plan_comptable USING (( SELECT voit_finances()))$perf$;
  else raise notice 'perf : règle plan_comptable.r_plan IGNORÉE (garde md5 5d4b71da)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.plan_comptable'::regclass and polname = 'w_plan') = '4671ad4c2c69bd0c6dc59e996a7650b0' then execute $perf$ALTER POLICY w_plan ON public.plan_comptable USING (( SELECT voit_finances())) WITH CHECK (( SELECT voit_finances()))$perf$;
  else raise notice 'perf : règle plan_comptable.w_plan IGNORÉE (garde md5 4671ad4c)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.pole_membres'::regclass and polname = 'r_pole_membres') = 'b3b3b08777360546899db966610ec99a' then execute $perf$ALTER POLICY r_pole_membres ON public.pole_membres USING ((( SELECT auth.uid()) IS NOT NULL))$perf$;
  else raise notice 'perf : règle pole_membres.r_pole_membres IGNORÉE (garde md5 b3b3b087)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.pole_membres'::regclass and polname = 'w_pole_membres') = '319c93279f31121c18cbc2116a84270b' then execute $perf$ALTER POLICY w_pole_membres ON public.pole_membres USING (( SELECT est_gouvernement())) WITH CHECK (( SELECT est_gouvernement()))$perf$;
  else raise notice 'perf : règle pole_membres.w_pole_membres IGNORÉE (garde md5 319c9327)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.poles'::regclass and polname = 'w_poles') = '51424b471405cfdb69f9d4ce76a42507' then execute $perf$ALTER POLICY w_poles ON public.poles USING (( SELECT est_admin())) WITH CHECK (( SELECT est_admin()))$perf$;
  else raise notice 'perf : règle poles.w_poles IGNORÉE (garde md5 51424b47)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.preferences_notif'::regclass and polname = 'r_preferences_notif') = 'ee2821561bcdae23da3431248d553db9' then execute $perf$ALTER POLICY r_preferences_notif ON public.preferences_notif USING ((profil_id = ( SELECT auth.uid())))$perf$;
  else raise notice 'perf : règle preferences_notif.r_preferences_notif IGNORÉE (garde md5 ee282156)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.profils'::regclass and polname = 'd_profils') = '7d845778aef4a4a1dcfca7c1f71a62ee' then execute $perf$ALTER POLICY d_profils ON public.profils USING (( SELECT est_admin()))$perf$;
  else raise notice 'perf : règle profils.d_profils IGNORÉE (garde md5 7d845778)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.profils'::regclass and polname = 'r_profils') = 'f03741d1e65cc96ba4b416ef00b0d728' then execute $perf$ALTER POLICY r_profils ON public.profils USING (((id = ( SELECT auth.uid())) OR ((foyer_parent_id = ( SELECT auth.uid())) AND est_mineur(id))))$perf$;
  else raise notice 'perf : règle profils.r_profils IGNORÉE (garde md5 f03741d1)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.profils'::regclass and polname = 'u_profils') = '359bc3c5002790364d5b7d00474b9751' then execute $perf$ALTER POLICY u_profils ON public.profils USING (((id = ( SELECT auth.uid())) OR ((foyer_parent_id = ( SELECT auth.uid())) AND est_mineur(id)) OR ( SELECT est_gouvernement())))$perf$;
  else raise notice 'perf : règle profils.u_profils IGNORÉE (garde md5 359bc3c5)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.profils'::regclass and polname = 'u_profils_secretariat') = '642536811f0b8e4f4d732b6363a502f6' then execute $perf$ALTER POLICY u_profils_secretariat ON public.profils USING (( SELECT est_secretariat()))$perf$;
  else raise notice 'perf : règle profils.u_profils_secretariat IGNORÉE (garde md5 64253681)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.publications'::regclass and polname = 'r_publications') = 'd2a066a8af4bbf0e0d61db370cca676a' then execute $perf$ALTER POLICY r_publications ON public.publications USING (((publie AND (public OR ( SELECT a_signe_charte()))) OR ( SELECT est_gouvernement())))$perf$;
  else raise notice 'perf : règle publications.r_publications IGNORÉE (garde md5 d2a066a8)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.publications'::regclass and polname = 'r_publications_bureau') = 'fe197b4d4eb6cf7915c60fa9e3d6444b' then execute $perf$ALTER POLICY r_publications_bureau ON public.publications USING ((( SELECT est_secretariat()) OR ( SELECT est_direction_bureau())))$perf$;
  else raise notice 'perf : règle publications.r_publications_bureau IGNORÉE (garde md5 fe197b4d)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.publications'::regclass and polname = 'w_publications') = 'f57aaadbcc42137ba77091f497041148' then execute $perf$ALTER POLICY w_publications ON public.publications USING ((( SELECT est_gouvernement()) OR ( SELECT est_secretariat()) OR ( SELECT est_direction_bureau()))) WITH CHECK ((( SELECT est_gouvernement()) OR ( SELECT est_secretariat()) OR ( SELECT est_direction_bureau())))$perf$;
  else raise notice 'perf : règle publications.w_publications IGNORÉE (garde md5 f57aaadb)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.rappels_carte'::regclass and polname = 'r_rappels_carte') = '6c24238f95038df59632b05fe6a20b9d' then execute $perf$ALTER POLICY r_rappels_carte ON public.rappels_carte USING (((profil_id = ( SELECT auth.uid())) OR ( SELECT voit_finances())))$perf$;
  else raise notice 'perf : règle rappels_carte.r_rappels_carte IGNORÉE (garde md5 6c24238f)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.rapports_suivi'::regclass and polname = 'r_rapports_suivi') = '6f3f32f0b45556ce577762e487db92ff' then execute $perf$ALTER POLICY r_rapports_suivi ON public.rapports_suivi USING ((est_referent_de(personne_id) OR (auteur_id = ( SELECT auth.uid())) OR ((demande_id IS NULL) AND ( SELECT est_gouvernement())) OR ((demande_id IS NOT NULL) AND lit_echanges_demande(demande_id))))$perf$;
  else raise notice 'perf : règle rapports_suivi.r_rapports_suivi IGNORÉE (garde md5 6f3f32f0)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.recommandations'::regclass and polname = 'r_recommandations') = '60a06857ba00e68b3d31ecbd4d510eb6' then execute $perf$ALTER POLICY r_recommandations ON public.recommandations USING (((destinataire = ( SELECT auth.uid())) OR (par = ( SELECT auth.uid())) OR ( SELECT est_gouvernement())))$perf$;
  else raise notice 'perf : règle recommandations.r_recommandations IGNORÉE (garde md5 60a06857)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.ref_competences'::regclass and polname = 'w_ref_competences') = '51424b471405cfdb69f9d4ce76a42507' then execute $perf$ALTER POLICY w_ref_competences ON public.ref_competences USING (( SELECT est_admin())) WITH CHECK (( SELECT est_admin()))$perf$;
  else raise notice 'perf : règle ref_competences.w_ref_competences IGNORÉE (garde md5 51424b47)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.ref_langues'::regclass and polname = 'r_ref_langues') = '5bd5b3a1b35b860a437483389a3c9905' then execute $perf$ALTER POLICY r_ref_langues ON public.ref_langues USING ((valide OR ((( SELECT auth.uid()) IS NOT NULL) AND ((propose_par = ( SELECT auth.uid())) OR (code = ANY (_mes_langues())) OR ( SELECT est_gouvernement()) OR ( SELECT est_secretariat())))))$perf$;
  else raise notice 'perf : règle ref_langues.r_ref_langues IGNORÉE (garde md5 5bd5b3a1)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.ref_langues'::regclass and polname = 'w_ref_langues') = '6ff872f5a717321b8e15007d3eb4c033' then execute $perf$ALTER POLICY w_ref_langues ON public.ref_langues USING ((( SELECT est_gouvernement()) OR ( SELECT est_secretariat()))) WITH CHECK ((( SELECT est_gouvernement()) OR ( SELECT est_secretariat())))$perf$;
  else raise notice 'perf : règle ref_langues.w_ref_langues IGNORÉE (garde md5 6ff872f5)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.ref_valeurs'::regclass and polname = 'r_ref_valeurs') = '1db5ec1f3a7031ec3618da9a9e9e8f2a' then execute $perf$ALTER POLICY r_ref_valeurs ON public.ref_valeurs USING ((valide OR (propose_par = ( SELECT auth.uid())) OR ( SELECT est_gouvernement()) OR ( SELECT est_secretariat())))$perf$;
  else raise notice 'perf : règle ref_valeurs.r_ref_valeurs IGNORÉE (garde md5 1db5ec1f)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.ref_valeurs'::regclass and polname = 'w_ref_valeurs') = '6ff872f5a717321b8e15007d3eb4c033' then execute $perf$ALTER POLICY w_ref_valeurs ON public.ref_valeurs USING ((( SELECT est_gouvernement()) OR ( SELECT est_secretariat()))) WITH CHECK ((( SELECT est_gouvernement()) OR ( SELECT est_secretariat())))$perf$;
  else raise notice 'perf : règle ref_valeurs.w_ref_valeurs IGNORÉE (garde md5 6ff872f5)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.reglages'::regclass and polname = 'r_reglages_banque') = '0e1a683dd0e9daddc421368ca97b17af' then execute $perf$ALTER POLICY r_reglages_banque ON public.reglages USING (((cle = ANY (ARRAY['iban_dk'::text, 'bic_dk'::text])) AND (( SELECT ( SELECT a_signe_charte()) AS a_signe_charte) OR ( SELECT ( SELECT est_gouvernement()) AS est_gouvernement) OR ( SELECT ( SELECT est_tresorerie()) AS est_tresorerie))))$perf$;
  else raise notice 'perf : règle reglages.r_reglages_banque IGNORÉE (garde md5 0e1a683d)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.reglages'::regclass and polname = 'w_reglages') = '51424b471405cfdb69f9d4ce76a42507' then execute $perf$ALTER POLICY w_reglages ON public.reglages USING (( SELECT est_admin())) WITH CHECK (( SELECT est_admin()))$perf$;
  else raise notice 'perf : règle reglages.w_reglages IGNORÉE (garde md5 51424b47)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.reglages_notif'::regclass and polname = 'r_reglages_notif') = 'ee2821561bcdae23da3431248d553db9' then execute $perf$ALTER POLICY r_reglages_notif ON public.reglages_notif USING ((profil_id = ( SELECT auth.uid())))$perf$;
  else raise notice 'perf : règle reglages_notif.r_reglages_notif IGNORÉE (garde md5 ee282156)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.regles_prochaine_chose'::regclass and polname = 'r_regles_prochaine_chose') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_regles_prochaine_chose ON public.regles_prochaine_chose USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle regles_prochaine_chose.r_regles_prochaine_chose IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.relais_demandes'::regclass and polname = 'r_relais') = '647a4f849eb5448a745f9be3c1f448b4' then execute $perf$ALTER POLICY r_relais ON public.relais_demandes USING (((profil_id = ( SELECT auth.uid())) OR lit_echanges_demande(demande_id)))$perf$;
  else raise notice 'perf : règle relais_demandes.r_relais IGNORÉE (garde md5 647a4f84)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.remboursements_attente'::regclass and polname = 'r_remboursements_attente') = '4eed98c3d92dc82f97dced7d446f0449' then execute $perf$ALTER POLICY r_remboursements_attente ON public.remboursements_attente USING ((( SELECT voit_finances()) OR (propose_par = ( SELECT auth.uid()))))$perf$;
  else raise notice 'perf : règle remboursements_attente.r_remboursements_attente IGNORÉE (garde md5 4eed98c3)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.ressources'::regclass and polname = 'r_ressources') = 'f90b2eef62c2fa950bc6e46567415927' then execute $perf$ALTER POLICY r_ressources ON public.ressources USING ((((statut = 'validee'::text) AND ( SELECT a_signe_charte())) OR est_du_pole(pole_id) OR ( SELECT est_gouvernement())))$perf$;
  else raise notice 'perf : règle ressources.r_ressources IGNORÉE (garde md5 f90b2eef)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.services'::regclass and polname = 'w_services') = '51424b471405cfdb69f9d4ce76a42507' then execute $perf$ALTER POLICY w_services ON public.services USING (( SELECT est_admin())) WITH CHECK (( SELECT est_admin()))$perf$;
  else raise notice 'perf : règle services.w_services IGNORÉE (garde md5 51424b47)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.services_exterieurs'::regclass and polname = 'r_services_exterieurs') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_services_exterieurs ON public.services_exterieurs USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle services_exterieurs.r_services_exterieurs IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.signalements_contenus'::regclass and polname = 'r_signalements_contenus') = '070c23d556784b225224004b6404661e' then execute $perf$ALTER POLICY r_signalements_contenus ON public.signalements_contenus USING ((auteur_id = ( SELECT auth.uid())))$perf$;
  else raise notice 'perf : règle signalements_contenus.r_signalements_contenus IGNORÉE (garde md5 070c23d5)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.sollicitations'::regclass and polname = 'r_sollicitations') = 'ee2821561bcdae23da3431248d553db9' then execute $perf$ALTER POLICY r_sollicitations ON public.sollicitations USING ((profil_id = ( SELECT auth.uid())))$perf$;
  else raise notice 'perf : règle sollicitations.r_sollicitations IGNORÉE (garde md5 ee282156)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.suivi_referents'::regclass and polname = 'r_suivi_referents') = '4f3fcad4cfcade3406b66f6cda9e12de' then execute $perf$ALTER POLICY r_suivi_referents ON public.suivi_referents USING (((profil_id = ( SELECT auth.uid())) OR est_referent_de(personne_id) OR ( SELECT est_gouvernement())))$perf$;
  else raise notice 'perf : règle suivi_referents.r_suivi_referents IGNORÉE (garde md5 4f3fcad4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.tarifs'::regclass and polname = 'w_tarifs') = '319c93279f31121c18cbc2116a84270b' then execute $perf$ALTER POLICY w_tarifs ON public.tarifs USING (( SELECT est_gouvernement())) WITH CHECK (( SELECT est_gouvernement()))$perf$;
  else raise notice 'perf : règle tarifs.w_tarifs IGNORÉE (garde md5 319c9327)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.temoignages'::regclass and polname = 'r_temoignages') = '57148a6bb98274f764e2e185bbde56be' then execute $perf$ALTER POLICY r_temoignages ON public.temoignages USING (((auteur_id = ( SELECT auth.uid())) OR ((demande_id IS NOT NULL) AND peut_repondre_demande(demande_id)) OR ((statut = ANY (ARRAY['valide_famille'::text, 'publie'::text])) AND dirige_le_pole('communication'::text))))$perf$;
  else raise notice 'perf : règle temoignages.r_temoignages IGNORÉE (garde md5 57148a6b)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.temps_donne'::regclass and polname = 'r_temps_donne') = '90b16e77e9e4065d348f08f5cb057dfd' then execute $perf$ALTER POLICY r_temps_donne ON public.temps_donne USING (((profil_id = ( SELECT auth.uid())) OR ( SELECT voit_finances()) OR _bo_peut_valider_temps(profil_id)))$perf$;
  else raise notice 'perf : règle temps_donne.r_temps_donne IGNORÉE (garde md5 90b16e77)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.valorisation_taux'::regclass and polname = 'r_valorisation_taux') = '4a032bc429a58297203a02be771abca2' then execute $perf$ALTER POLICY r_valorisation_taux ON public.valorisation_taux USING (( SELECT est_equipe_bo()))$perf$;
  else raise notice 'perf : règle valorisation_taux.r_valorisation_taux IGNORÉE (garde md5 4a032bc4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.versions_contenus'::regclass and polname = 'r_versions_contenus') = '5c2d28c4f535d12614fc46afb50d0403' then execute $perf$ALTER POLICY r_versions_contenus ON public.versions_contenus USING (( SELECT _est_equipe()))$perf$;
  else raise notice 'perf : règle versions_contenus.r_versions_contenus IGNORÉE (garde md5 5c2d28c4)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.villages'::regclass and polname = 'r_villages') = '0229ec046720f9d554a2f4535cd6ef6b' then execute $perf$ALTER POLICY r_villages ON public.villages USING (((( SELECT auth.uid()) IS NOT NULL) AND (valide OR (propose_par = ( SELECT auth.uid())) OR (id = ANY (_mes_villages())) OR ( SELECT est_gouvernement()) OR ( SELECT est_secretariat()))))$perf$;
  else raise notice 'perf : règle villages.r_villages IGNORÉE (garde md5 0229ec04)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.villages'::regclass and polname = 'w_villages') = '319c93279f31121c18cbc2116a84270b' then execute $perf$ALTER POLICY w_villages ON public.villages USING (( SELECT est_gouvernement())) WITH CHECK (( SELECT est_gouvernement()))$perf$;
  else raise notice 'perf : règle villages.w_villages IGNORÉE (garde md5 319c9327)'; end if;
end $g$;

do $g$ begin
  if (select md5(coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')) from pg_policy
       where polrelid = 'public.villages'::regclass and polname = 'w_villages_secretariat') = '5bafe8cbf2771757dc53877b82a648dc' then execute $perf$ALTER POLICY w_villages_secretariat ON public.villages USING (( SELECT est_secretariat())) WITH CHECK (( SELECT est_secretariat()))$perf$;
  else raise notice 'perf : règle villages.w_villages_secretariat IGNORÉE (garde md5 5bafe8cb)'; end if;
end $g$;
create index if not exists arrivees_arrive_le_idx on public.arrivees (arrive_le desc);
commit;
