--@@ peut_lire_canal
CREATE OR REPLACE FUNCTION public.peut_lire_canal(c uuid)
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
$function$;
--@@ mes_conversations
CREATE OR REPLACE FUNCTION public.mes_conversations()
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
$function$;
--@@ messages_non_lus
CREATE OR REPLACE FUNCTION public.messages_non_lus()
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
$function$;
--@@ je_suis_la
CREATE OR REPLACE FUNCTION public.je_suis_la()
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
end $function$;
--@@ poser_fuseau
CREATE OR REPLACE FUNCTION public.poser_fuseau(p_fuseau text)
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
end $function$;
--@@ mes_demandes_qui_agit
CREATE OR REPLACE FUNCTION public.mes_demandes_qui_agit()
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
$function$;
--@@ arrivees_recentes
CREATE OR REPLACE FUNCTION public.arrivees_recentes()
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
     and _bo_arrivee_visible(a) $function$;
