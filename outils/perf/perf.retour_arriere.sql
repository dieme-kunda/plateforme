-- Retour arrière de perf.sql : définitions et règles d'origine (copie intacte de bac_inst_integ_30_12), index retiré.
begin;
-- peut_lire_canal : définition d'origine (md5 76f75227fa1f7887398f39b39765e5f1)
do $g$ begin
  execute $perf$CREATE OR REPLACE FUNCTION public.peut_lire_canal(c uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from canaux k where k.id = c and (
           (est_gouvernement() and k.type <> 'prive')
        or (k.type = 'annonces' and a_signe_charte())
        or (k.ouvert_a_tous and a_signe_charte() and porte_la_carte())
        or exists (select 1 from canal_membres m where m.canal_id = k.id and m.profil_id = auth.uid())
        or exists (select 1 from pole_membres pm where pm.pole_id = k.pole_id and pm.profil_id = auth.uid())));
$function$
$perf$;
end $g$;

-- mes_conversations : définition d'origine (md5 c6d238089a7fc134ee4627e73aafc1cf)
do $g$ begin
  execute $perf$CREATE OR REPLACE FUNCTION public.mes_conversations()
 RETURNS TABLE(id uuid, type text, section text, nom text, description text, lecture_seule boolean, peut_ecrire boolean, pole_id text, autre_id uuid, bloque boolean, dernier_contenu text, dernier_auteur text, dernier_moi boolean, dernier_le timestamp with time zone, non_lus integer, ordre integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select k.id, k.type::text,
         case when k.type = 'prive' then 'prive' when k.type = 'annonces' then 'annonces' when k.type = 'pole' then 'pole' else 'salon' end,
         case when k.type = 'prive' then coalesce(nom_affiche(a.autre), 'Ancien membre') else k.nom end,
         case when k.type = 'prive' then null else k.description end,
         k.lecture_seule,
         (not k.lecture_seule or est_gouvernement()),
         k.pole_id,
         a.autre,
         coalesce(a.autre is not null and _l6_bloque(a.autre), false),
         case when d.id is null then null when d.retire_le is not null then 'Message retiré.' else left(d.contenu, 160) end,
         case when d.id is null then null when d.auteur_id = auth.uid() then 'Vous' else d.auteur_nom end,
         d.auteur_id = auth.uid(),
         d.created_at,
         (select count(*)::int from (select 1 from messages x
            where x.canal_id = k.id and x.auteur_id is distinct from auth.uid() and x.retire_le is null
              and x.created_at > _lu_jusquau(k.id) limit 99) z),
         k.ordre
    from canaux k
    left join lateral (select m.profil_id as autre from canal_membres m
                        where k.type = 'prive' and m.canal_id = k.id and m.profil_id <> auth.uid() limit 1) a on true
    left join lateral (select x.id, x.contenu, x.auteur_id, x.auteur_nom, x.created_at, x.retire_le
                         from messages x where x.canal_id = k.id order by x.created_at desc limit 1) d on true
   where auth.uid() is not null and peut_lire_canal(k.id)
   order by coalesce(d.created_at, k.created_at) desc;
$function$
$perf$;
end $g$;

-- messages_non_lus : définition d'origine (md5 1dee974ef022a935bfd51501e64686c6)
do $g$ begin
  execute $perf$CREATE OR REPLACE FUNCTION public.messages_non_lus()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(sum(non_lus), 0)::int from mes_conversations() where not bloque;
$function$
$perf$;
end $g$;

-- je_suis_la : définition d'origine (md5 0c54fdb80e4775fb2af23cc04f3a3705)
do $g$ begin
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
  insert into canal_lectures (canal_id, profil_id, lu_jusquau, recu_jusquau)
  select k.id, auth.uid(), _lu_jusquau(k.id), now()
    from canaux k
   where k.type in ('prive', 'groupe', 'pole') and not coalesce(k.ouvert_a_tous, false)
     and (exists (select 1 from canal_membres m where m.canal_id = k.id and m.profil_id = auth.uid())
          or (k.type = 'pole' and exists (select 1 from pole_membres pm where pm.pole_id = k.pole_id and pm.profil_id = auth.uid())))
     and exists (select 1 from messages x where x.canal_id = k.id and x.auteur_id is distinct from auth.uid()
                   and x.created_at > coalesce((select greatest(cl.recu_jusquau, cl.lu_jusquau) from canal_lectures cl
                                                 where cl.canal_id = k.id and cl.profil_id = auth.uid()), '-infinity'::timestamptz))
  on conflict (canal_id, profil_id) do update set recu_jusquau = now();
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'montrer_en_ligne', v_en, 'recus', n);
end $function$
$perf$;
end $g$;

-- poser_fuseau : définition d'origine (md5 3dc73e4bdb389994b3cd40af1c6e081d)
do $g$ begin
  execute $perf$CREATE OR REPLACE FUNCTION public.poser_fuseau(p_fuseau text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare moi uuid := auth.uid(); f text := nullif(btrim(coalesce(p_fuseau, '')), '');
begin
  if moi is null or f is null or char_length(f) > 60 then return null; end if;
  if f !~ '^(UTC|[A-Za-z]+(/[A-Za-z0-9_+-]+){1,2})$' or not exists (select 1 from pg_timezone_names where name = f) then return null; end if;
  -- seulement quand il change (voyage, nouveau téléphone) : pas d'écriture à chaque ouverture
  update profils set fuseau = f where id = moi and fuseau is distinct from f;
  return f;
end $function$
$perf$;
end $g$;

-- mes_demandes_qui_agit : définition d'origine (md5 26c7e1186e4df0dea3f52d0b89a720ae)
do $g$ begin
  execute $perf$CREATE OR REPLACE FUNCTION public.mes_demandes_qui_agit()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'qui_agit', _qui_agit(d)) order by d.updated_at desc), '[]')
    from demandes d
   where auth.uid() is not null and d.statut not in ('resolue','close') and _est_famille_demande(d.id)
$function$
$perf$;
end $g$;

-- arrivees_recentes : définition d'origine (md5 c5751135b93e047de503013de55512e8)
do $g$ begin
  execute $perf$CREATE OR REPLACE FUNCTION public.arrivees_recentes()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'profil_id', a.profil_id,
      'prenom', initcap(split_part(btrim(coalesce(p.prenom, '')), ' ', 1)),
      'nom', nullif(btrim(coalesce(nullif(p.nom_usage, ''), p.nom, '')), ''),
      'famille', nullif(btrim(coalesce(p.nom, '')), ''),
      'village', coalesce((select v.nom from villages v where v.id = p.village_id), nullif(btrim(p.village), '')),
      'arrive_le', a.arrive_le,
      'coucou_fait', exists (select 1 from coucous c where c.de = auth.uid() and c.a = a.profil_id),
      'peut_ecrire', porte_la_carte() and carte_valide(a.profil_id) and est_mineur(auth.uid()) = est_mineur(a.profil_id)))
      order by a.arrive_le desc), '[]')
    from arrivees a join profils p on p.id = a.profil_id
   where _bo_arrivee_visible(a) $function$
$perf$;
end $g$;

-- ma_journee : définition d'origine (md5 8b98afe646728d9e2e4b2061c51229dd)
do $g$ begin
  execute $perf$CREATE OR REPLACE FUNCTION public.ma_journee()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) arrivees_liste : les cartes d'arrivée (arrivees reste le nombre à saluer)
-- (qui_fait_quoi) « Personne ne les a prises » (sans référent depuis plus de 24 h) juste après l'urgent, sans doublon dans « À prendre » ;
-- un rendez-vous déjà « À heure fixe » n'est pas répété dans « À nous d'agir » ; bureau.sans_referent_24h pour le compteur en tête
declare l_att jsonb; ids_att text[] := '{}'; ids_rdv text[] := '{}'; moi uuid := auth.uid(); l_moi jsonb; l_prendre jsonb; rdv jsonb; maison jsonb; bureau boolean; g jsonb; groupes jsonb := '[]';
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
    'arrivees_liste', arrivees_recentes(),
    'arrivees', (select count(*) from jsonb_array_elements(arrivees_recentes()) x where not coalesce((x->>'coucou_fait')::boolean, false)),
    'engagement', (select jsonb_build_object('minutes', coalesce(sum(t.minutes), 0), 'familles', count(distinct t.demande_id),
                     'points', (select count(*) from points_suivi s where s.par = moi and s.le >= date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'))
                     from temps_donne t where t.profil_id = moi and t.statut in ('compte','valide')
                      and t.le >= date_trunc('month', now() at time zone 'Europe/Paris')::date));
end $function$
$perf$;
end $g$;

-- liste_demandes : définition d'origine (md5 f14d29842c18469e43faf7a368cc2b0e)
do $g$ begin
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
        titres jsonb; out jsonb := '[]'; k text; mes_poles text[]; n_ouvertes int := 0; n_bloquees int := 0; n_retard int := 0;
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
    lignes := jsonb_set(lignes, array[g], coalesce(lignes->g, '[]') || ligne);
    if g <> 'terminees' then n_ouvertes := n_ouvertes + 1; end if;
    if g = 'bloquees' then n_bloquees := n_bloquees + 1; end if;
    if coalesce((pc->>'en_retard_jours')::int, 0) > 0 then n_retard := n_retard + 1; end if;
  end loop;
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
end $g$;

do $g$ begin execute $perf$ALTER POLICY r_accompagnateurs ON public.accompagnateurs USING (((profil_id = auth.uid()) OR est_gouvernement()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_accompagnement ON public.accompagnement USING ((peut_repondre_demande(demande_id) OR ((type = 'relais'::text) AND (relais_statut IS NOT NULL) AND ((relais_profil_id = auth.uid()) OR ((relais_profil_id IS NULL) AND est_equipe_pole(pole_relais))) AND (NOT _bo_demande_sante(demande_id)))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_accompagnement_modeles ON public.accompagnement_modeles USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_accompagnements ON public.accompagnements USING (((profil_id = auth.uid()) OR peut_gerer_evenement(evenement_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_actions_types ON public.actions_types USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_arrivees ON public.arrivees USING ((profil_id = auth.uid()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_besoins_modeles ON public.besoins_modeles USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_blocages ON public.blocages USING ((profil_id = auth.uid()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_cagnotte_sorties ON public.cagnotte_sorties USING ((voit_finances() OR (demande_par = auth.uid()) OR (EXISTS ( SELECT 1
   FROM cagnottes c
  WHERE ((c.id = cagnotte_sorties.cagnotte_id) AND (c.referent_id = auth.uid()))))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_cagnottes ON public.cagnottes USING ((public OR a_signe_charte() OR est_gouvernement() OR est_tresorerie()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY d_canal_membres ON public.canal_membres USING ((est_gouvernement() AND (NOT _canal_prive(canal_id))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY i_canal_membres ON public.canal_membres WITH CHECK ((est_gouvernement() AND (NOT _canal_prive(canal_id))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_canal_membres ON public.canal_membres USING (((profil_id = auth.uid()) OR (est_gouvernement() AND (NOT _canal_prive(canal_id)))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY u_canal_membres ON public.canal_membres USING ((profil_id = auth.uid()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_canal_membres ON public.canal_membres USING ((est_gouvernement() AND (NOT _canal_prive(canal_id)))) WITH CHECK ((est_gouvernement() AND (NOT _canal_prive(canal_id))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_clotures ON public.clotures USING ((voit_finances() OR (personne_id = auth.uid())))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_coucous ON public.coucous USING (((de = auth.uid()) OR (a = auth.uid())))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_deces_signales ON public.deces_signales USING ((est_gouvernement() OR est_secretariat() OR dirige_le_pole('solidarite'::text) OR (signale_par = auth.uid())))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_demande_message_objets ON public.demande_message_objets USING ((lit_echanges_demande(demande_id) OR ((message_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM demandes d
  WHERE ((d.id = demande_message_objets.demande_id) AND ((d.auteur_id = auth.uid()) OR ((NOT COALESCE(d.sante, false)) AND (d.pour_personne_id IS NOT NULL) AND est_referent_de(d.pour_personne_id)))))))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY i_demande_messages ON public.demande_messages WITH CHECK ((lit_echanges_demande(demande_id) OR ((NOT interne) AND (EXISTS ( SELECT 1
   FROM demandes d
  WHERE ((d.id = demande_messages.demande_id) AND ((d.auteur_id = auth.uid()) OR ((NOT COALESCE(d.sante, false)) AND (d.pour_personne_id IS NOT NULL) AND est_referent_de(d.pour_personne_id)))))))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_demande_messages ON public.demande_messages USING ((lit_echanges_demande(demande_id) OR ((NOT interne) AND (EXISTS ( SELECT 1
   FROM demandes d
  WHERE ((d.id = demande_messages.demande_id) AND ((d.auteur_id = auth.uid()) OR ((NOT COALESCE(d.sante, false)) AND (d.pour_personne_id IS NOT NULL) AND est_referent_de(d.pour_personne_id)))))))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY d_demande_pieces ON public.demande_pieces USING (((ajoute_par = auth.uid()) AND (NOT (confidentiel AND (chemin IS NOT NULL)))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY i_demande_pieces ON public.demande_pieces WITH CHECK (((ajoute_par = auth.uid()) AND voit_pieces(demande_id) AND (etat = 'recue'::text) AND (chemin IS NOT NULL) AND ((NOT confidentiel) OR coffre_acces(demande_id))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY i_demandes ON public.demandes WITH CHECK (((auth.uid() IS NOT NULL) AND a_signe_charte() AND (porte_la_carte() OR ((pour_personne_id IS NULL) AND _service_ouvert_sans_carte(service_id))) AND ((pour_personne_id IS NULL) OR est_referent_de(pour_personne_id) OR gere_personne(pour_personne_id))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_demandes ON public.demandes USING (((auteur_id = auth.uid()) OR (sante AND (_referent_en_poste(referent_id, pole_id, sante) OR dirige_le_pole(pole_id))) OR ((NOT COALESCE(sante, false)) AND (est_equipe_pole(pole_id) OR _referent_en_poste(referent_id, pole_id, sante))) OR ((NOT COALESCE(sante, false)) AND (pour_personne_id IS NOT NULL) AND est_referent_de(pour_personne_id))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_rattachements ON public.demandes_rattachement USING (((cible_id = auth.uid()) OR est_gouvernement()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_demandes_suppression ON public.demandes_suppression_compte USING (((profil_id = auth.uid()) OR est_gouvernement() OR est_secretariat()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_demarches_modeles ON public.demarches_modeles USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_depenses ON public.depenses USING ((voit_finances() OR (saisi_par = auth.uid()) OR (dirige_le_pole(pole_id) AND (NOT au_profit_famille) AND (categorie <> 'aides'::text) AND (COALESCE(reference, ''::text) !~~ 'frais:%'::text))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_depots ON public.depots USING (voit_finances())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_documents ON public.documents USING (
CASE
    WHEN administratif THEN est_gouvernement()
    ELSE voit_document(pole_id)
END)$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_documents ON public.documents USING (
CASE
    WHEN administratif THEN est_gouvernement()
    ELSE gere_document(pole_id)
END) WITH CHECK (
CASE
    WHEN administratif THEN (est_gouvernement() AND (pole_id IS NULL))
    ELSE gere_document(pole_id)
END)$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_echeances_en_ligne ON public.echeances_en_ligne USING ((voit_finances() OR (EXISTS ( SELECT 1
   FROM paiements_en_ligne l
  WHERE ((l.id = echeances_en_ligne.paiement_en_ligne_id) AND (l.profil_id = auth.uid()))))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_envois ON public.envois_groupes USING ((est_gouvernement() OR est_secretariat() OR est_direction_bureau()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_ev_messages ON public.evenement_messages USING ((_informe_evenement(evenement_id) OR (EXISTS ( SELECT 1
   FROM inscriptions i
  WHERE ((i.evenement_id = evenement_messages.evenement_id) AND (i.profil_id = auth.uid()) AND (i.annulee_le IS NULL))))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_evenements ON public.evenements USING ((est_gouvernement() OR peut_creer_pour_pole(pole_id))) WITH CHECK ((est_gouvernement() OR peut_creer_pour_pole(pole_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_fiches_demarches ON public.fiches_demarches USING ((actif OR _est_equipe()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY d_foyer_membres ON public.foyer_membres USING (est_gouvernement())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_foyer_membres ON public.foyer_membres USING ((est_gouvernement() OR est_de_mon_foyer(foyer_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_foyers ON public.foyers USING ((est_gouvernement() OR est_de_mon_foyer(id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_foyers ON public.foyers USING (est_gouvernement()) WITH CHECK (est_gouvernement())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_frais_avances ON public.frais_avances USING (((profil_id = auth.uid()) OR voit_finances()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_guides ON public.guides USING ((auth.uid() IS NOT NULL))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_guides ON public.guides USING ((est_gouvernement() OR dirige_le_pole(( SELECT s.pole_id
   FROM services s
  WHERE (s.id = guides.service_id))))) WITH CHECK ((est_gouvernement() OR dirige_le_pole(( SELECT s.pole_id
   FROM services s
  WHERE (s.id = guides.service_id)))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_guides_equipe ON public.guides_equipe USING ((est_gouvernement() OR est_du_pole(_pole_du_guide(cle)) OR (EXISTS ( SELECT 1
   FROM pole_membres
  WHERE (pole_membres.profil_id = auth.uid())))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_guides_equipe ON public.guides_equipe USING ((est_gouvernement() OR dirige_le_pole(_pole_du_guide(cle)))) WITH CHECK ((est_gouvernement() OR dirige_le_pole(_pole_du_guide(cle))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_guides_famille ON public.guides_famille USING ((actif OR _est_equipe()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_impact_mois ON public.impact_mois USING (((est_gouvernement() OR est_direction_bureau() OR est_secretariat()) AND ((NOT financier) OR voit_finances())))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_inactifs_prevenus ON public.inactifs_prevenus USING ((est_gouvernement() OR est_secretariat()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY essai_a_soi ON public.inscriptions USING (((NOT essai) OR (profil_id = auth.uid()))) WITH CHECK (((NOT essai) OR (profil_id = auth.uid())))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_inscriptions ON public.inscriptions USING (((profil_id = auth.uid()) OR _bo2_voit_inscriptions(evenement_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_inscriptions_d ON public.inscriptions USING ((est_gouvernement() OR peut_gerer_evenement(evenement_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_inscriptions_i ON public.inscriptions WITH CHECK ((est_gouvernement() OR peut_gerer_evenement(evenement_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_inscriptions_u ON public.inscriptions USING ((est_gouvernement() OR peut_gerer_evenement(evenement_id))) WITH CHECK ((est_gouvernement() OR peut_gerer_evenement(evenement_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_journal ON public.journal USING (((est_gouvernement() OR est_secretariat()) AND _journal_ligne_visible(objet, objet_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_journal_archive ON public.journal_archive USING (est_gouvernement())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_menage_rapports ON public.menage_rapports USING (est_gouvernement())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY d_messages ON public.messages USING ((est_gouvernement() AND (NOT _canal_prive(canal_id))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY i_messages ON public.messages WITH CHECK ((peut_lire_canal(canal_id) AND (est_gouvernement() OR (NOT (EXISTS ( SELECT 1
   FROM canaux
  WHERE ((canaux.id = messages.canal_id) AND canaux.lecture_seule)))))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_modeles_reponse ON public.modeles_reponse USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_modeles_reponse_blocs ON public.modeles_reponse_blocs USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_mots ON public.mots_joola USING ((publie OR gere_mots_joola()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_mots ON public.mots_joola USING (gere_mots_joola()) WITH CHECK (gere_mots_joola())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_notifications ON public.notifications USING ((profil_id = auth.uid()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY u_notifications ON public.notifications USING ((profil_id = auth.uid())) WITH CHECK ((profil_id = auth.uid()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY d_offres_pro ON public.offres_pro USING (((auteur_id = auth.uid()) OR est_gouvernement()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY i_offres_pro ON public.offres_pro WITH CHECK (((auteur_id = auth.uid()) AND a_signe_charte() AND porte_la_carte() AND (NOT est_mineur(auth.uid()))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_offres_pro ON public.offres_pro USING (((auth.uid() IS NOT NULL) AND ((auteur_id = auth.uid()) OR est_gouvernement() OR (porte_la_carte() AND (statut = 'ouverte'::text)) OR (EXISTS ( SELECT 1
   FROM pole_membres m
  WHERE ((m.profil_id = auth.uid()) AND (m.pole_id = 'entrepreneuriat'::text) AND (m.fonction <> 'jeune_releve'::fonction_pole)))))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY u_offres_pro ON public.offres_pro USING (((auteur_id = auth.uid()) OR est_gouvernement() OR (EXISTS ( SELECT 1
   FROM pole_membres m
  WHERE ((m.profil_id = auth.uid()) AND (m.pole_id = 'entrepreneuriat'::text) AND (m.fonction <> 'jeune_releve'::fonction_pole)))))) WITH CHECK (((auteur_id = auth.uid()) OR est_gouvernement() OR (EXISTS ( SELECT 1
   FROM pole_membres m
  WHERE ((m.profil_id = auth.uid()) AND (m.pole_id = 'entrepreneuriat'::text) AND (m.fonction <> 'jeune_releve'::fonction_pole))))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_paiements ON public.paiements USING (((profil_id = auth.uid()) OR voit_finances() OR (encaisse_par = auth.uid())))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_paiements_en_ligne ON public.paiements_en_ligne USING (((profil_id = auth.uid()) OR (payeur_id = auth.uid()) OR voit_finances()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_parcours ON public.parcours USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_parcours_etapes ON public.parcours_etapes USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY i_personnes ON public.personnes WITH CHECK (est_gouvernement())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_phrases_famille ON public.phrases_famille USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_plan ON public.plan_comptable USING (voit_finances())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_plan ON public.plan_comptable USING (voit_finances()) WITH CHECK (voit_finances())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_pole_membres ON public.pole_membres USING ((auth.uid() IS NOT NULL))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_pole_membres ON public.pole_membres USING (est_gouvernement()) WITH CHECK (est_gouvernement())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_poles ON public.poles USING (est_admin()) WITH CHECK (est_admin())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_preferences_notif ON public.preferences_notif USING ((profil_id = auth.uid()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY d_profils ON public.profils USING (est_admin())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_profils ON public.profils USING (((id = auth.uid()) OR ((foyer_parent_id = auth.uid()) AND est_mineur(id))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY u_profils ON public.profils USING (((id = auth.uid()) OR ((foyer_parent_id = auth.uid()) AND est_mineur(id)) OR est_gouvernement()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY u_profils_secretariat ON public.profils USING (est_secretariat())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_publications ON public.publications USING (((publie AND (public OR a_signe_charte())) OR est_gouvernement()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_publications_bureau ON public.publications USING ((est_secretariat() OR est_direction_bureau()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_publications ON public.publications USING ((est_gouvernement() OR est_secretariat() OR est_direction_bureau())) WITH CHECK ((est_gouvernement() OR est_secretariat() OR est_direction_bureau()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_rappels_carte ON public.rappels_carte USING (((profil_id = auth.uid()) OR voit_finances()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_rapports_suivi ON public.rapports_suivi USING ((est_referent_de(personne_id) OR (auteur_id = auth.uid()) OR ((demande_id IS NULL) AND est_gouvernement()) OR ((demande_id IS NOT NULL) AND lit_echanges_demande(demande_id))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_recommandations ON public.recommandations USING (((destinataire = auth.uid()) OR (par = auth.uid()) OR est_gouvernement()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_ref_competences ON public.ref_competences USING (est_admin()) WITH CHECK (est_admin())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_ref_langues ON public.ref_langues USING ((valide OR ((auth.uid() IS NOT NULL) AND ((propose_par = auth.uid()) OR (code = ANY (_mes_langues())) OR est_gouvernement() OR est_secretariat()))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_ref_langues ON public.ref_langues USING ((est_gouvernement() OR est_secretariat())) WITH CHECK ((est_gouvernement() OR est_secretariat()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_ref_valeurs ON public.ref_valeurs USING ((valide OR (propose_par = auth.uid()) OR est_gouvernement() OR est_secretariat()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_ref_valeurs ON public.ref_valeurs USING ((est_gouvernement() OR est_secretariat())) WITH CHECK ((est_gouvernement() OR est_secretariat()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_reglages_banque ON public.reglages USING (((cle = ANY (ARRAY['iban_dk'::text, 'bic_dk'::text])) AND (( SELECT a_signe_charte() AS a_signe_charte) OR ( SELECT est_gouvernement() AS est_gouvernement) OR ( SELECT est_tresorerie() AS est_tresorerie))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_reglages ON public.reglages USING (est_admin()) WITH CHECK (est_admin())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_reglages_notif ON public.reglages_notif USING ((profil_id = auth.uid()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_regles_prochaine_chose ON public.regles_prochaine_chose USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_relais ON public.relais_demandes USING (((profil_id = auth.uid()) OR lit_echanges_demande(demande_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_remboursements_attente ON public.remboursements_attente USING ((voit_finances() OR (propose_par = auth.uid())))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_ressources ON public.ressources USING ((((statut = 'validee'::text) AND a_signe_charte()) OR est_du_pole(pole_id) OR est_gouvernement()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_services ON public.services USING (est_admin()) WITH CHECK (est_admin())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_services_exterieurs ON public.services_exterieurs USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_signalements_contenus ON public.signalements_contenus USING ((auteur_id = auth.uid()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_sollicitations ON public.sollicitations USING ((profil_id = auth.uid()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_suivi_referents ON public.suivi_referents USING (((profil_id = auth.uid()) OR est_referent_de(personne_id) OR est_gouvernement()))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_tarifs ON public.tarifs USING (est_gouvernement()) WITH CHECK (est_gouvernement())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_temoignages ON public.temoignages USING (((auteur_id = auth.uid()) OR ((demande_id IS NOT NULL) AND peut_repondre_demande(demande_id)) OR ((statut = ANY (ARRAY['valide_famille'::text, 'publie'::text])) AND dirige_le_pole('communication'::text))))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_temps_donne ON public.temps_donne USING (((profil_id = auth.uid()) OR voit_finances() OR _bo_peut_valider_temps(profil_id)))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_valorisation_taux ON public.valorisation_taux USING (est_equipe_bo())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_versions_contenus ON public.versions_contenus USING (_est_equipe())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY r_villages ON public.villages USING (((auth.uid() IS NOT NULL) AND (valide OR (propose_par = auth.uid()) OR (id = ANY (_mes_villages())) OR est_gouvernement() OR est_secretariat())))$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_villages ON public.villages USING (est_gouvernement()) WITH CHECK (est_gouvernement())$perf$; end $g$;

do $g$ begin execute $perf$ALTER POLICY w_villages_secretariat ON public.villages USING (est_secretariat()) WITH CHECK (est_secretariat())$perf$; end $g$;
drop index if exists public.arrivees_arrive_le_idx;
commit;
