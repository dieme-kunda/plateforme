-- Peuplement de charge de la COPIE perf_charge (jamais bac, jamais la production).
-- Cible : ~1 500 membres, 50 000 messages, +5 000 notifications, +2 000 demandes.
-- Déclencheurs et clés étrangères neutralisés pendant l'insertion (session_replication_role = replica) :
-- les données sont des clones cohérents des personnes inventées du bac à sable.
\set ON_ERROR_STOP 1
select current_database() = 'perf_charge' as ok \gset
\if :ok
\else
  \echo 'REFUS : ce script ne tourne que sur perf_charge'
  \quit
\endif
begin;
set local session_replication_role = replica;
create temp table kk as select generate_series(1,4) k;
create or replace function pg_temp.m(u uuid, k int) returns uuid language sql immutable as $$ select case when u is null then null else md5(u::text || ':' || k)::uuid end $$;

-- 1) Comptes et profils (294 x 5 = 1 470)
insert into auth.users (id, email, raw_user_meta_data, created_at)
select pg_temp.m(u.id, k), 'k' || k || '.' || u.email, u.raw_user_meta_data, u.created_at from auth.users u, kk
 where exists (select 1 from profils p where p.id = u.id);
insert into bac.comptes (user_id, email, mot_de_passe, persona, confirme)
select pg_temp.m(c.user_id, k), 'k' || k || '.' || c.email, c.mot_de_passe, case when c.persona is null then null else c.persona || 'k' || k end, true
  from bac.comptes c, kk where exists (select 1 from profils p where p.id = c.user_id);

create temp table src_prof as select * from profils;
create temp table src_pers as select * from personnes;
do $$
declare cols text; k int;
begin
  select string_agg(quote_ident(attname), ',' order by attnum) into cols from pg_attribute
   where attrelid = 'public.profils'::regclass and attnum > 0 and not attisdropped;
  for k in 1..4 loop
    execute format($f$
      insert into profils (%1$s)
      select %2$s from src_prof s $f$, cols,
      (select string_agg(case attname
          when 'id' then format('pg_temp.m(s.id,%s)', k)
          when 'email' then format($q$'k%s.' || s.email$q$, k)
          when 'numero_membre' then format($q$s.numero_membre || '-k%s'$q$, k)
          when 'carte_jeton' then 'gen_random_uuid()'
          when 'foyer_parent_id' then format('pg_temp.m(s.foyer_parent_id,%s)', k)
          when 'saisie_aidee_par' then format('pg_temp.m(s.saisie_aidee_par,%s)', k)
          when 'accueilli_par' then format('pg_temp.m(s.accueilli_par,%s)', k)
          when 'role' then $q$'membre'::role_plateforme$q$
          when 'fonction_bureau' then 'null'
          else 's.' || quote_ident(attname) end, ',' order by attnum)
         from pg_attribute where attrelid = 'public.profils'::regclass and attnum > 0 and not attisdropped));
  end loop;
end $$;

-- 2) Personnes, liens, foyers (fromager / répertoire)
do $$
declare k int; cols text; sel text; t text;
begin
  for k in 1..4 loop
    -- personnes
    select string_agg(quote_ident(attname), ',' order by attnum),
           string_agg(case attname when 'id' then format('pg_temp.m(s.id,%s)',k) when 'profil_id' then format('pg_temp.m(s.profil_id,%s)',k)
                                   when 'cree_par' then format('pg_temp.m(s.cree_par,%s)',k) else 's.'||quote_ident(attname) end, ',' order by attnum)
      into cols, sel from pg_attribute where attrelid='public.personnes'::regclass and attnum>0 and not attisdropped;
    execute format('insert into personnes (%s) select %s from src_pers s', cols, sel);
  end loop;
end $$;
insert into liens (id, de_id, vers_id, type, qualite, cree_par, created_at)
select pg_temp.m(l.id,k), pg_temp.m(l.de_id,k), pg_temp.m(l.vers_id,k), l.type, l.qualite, pg_temp.m(l.cree_par,k), l.created_at
  from (select * from liens) l, kk on conflict do nothing;
insert into foyers (id, cree_par, created_at) select pg_temp.m(f.id,k), pg_temp.m(f.cree_par,k), f.created_at from (select * from foyers) f, kk on conflict do nothing;
insert into foyer_membres (foyer_id, personne_id, role, ajoute_le)
select pg_temp.m(f.foyer_id,k), pg_temp.m(f.personne_id,k), f.role, f.ajoute_le from (select * from foyer_membres) f, kk on conflict do nothing;

-- 3) Paiements (finances) et inscriptions (forum : billets à scanner)
do $$
declare k int; cols text; sel text;
begin
  for k in 1..4 loop
    select string_agg(quote_ident(attname), ',' order by attnum),
           string_agg(case attname when 'id' then format('pg_temp.m(s.id,%s)',k) when 'profil_id' then format('pg_temp.m(s.profil_id,%s)',k)
                                   when 'payeur_id' then format('pg_temp.m(s.payeur_id,%s)',k) when 'inscription_id' then format('pg_temp.m(s.inscription_id,%s)',k)
                                   when 'numero_recu' then format($q$s.numero_recu || '-k%s'$q$, k) else 's.'||quote_ident(attname) end, ',' order by attnum)
      into cols, sel from pg_attribute where attrelid='public.paiements'::regclass and attnum>0 and not attisdropped;
    execute format('insert into paiements (%s) select %s from paiements s where s.profil_id in (select id from src_prof) and s.numero_recu not like ''%%-k_''', cols, sel);
    select string_agg(quote_ident(attname), ',' order by attnum),
           string_agg(case attname when 'id' then format('pg_temp.m(s.id,%s)',k) when 'profil_id' then format('pg_temp.m(s.profil_id,%s)',k)
                                   when 'code' then format($q$s.code || 'K%s'$q$, k) when 'pointe_le' then 'null' when 'pointe_par' then 'null' else 's.'||quote_ident(attname) end, ',' order by attnum)
      into cols, sel from pg_attribute where attrelid='public.inscriptions'::regclass and attnum>0 and not attisdropped;
    execute format('insert into inscriptions (%s) select %s from inscriptions s where s.profil_id in (select id from src_prof) and s.code not like ''%%K_''', cols, sel);
  end loop;
end $$;

-- 4) Messagerie : 3 000 conversations privées, 150 groupes, 50 000 messages
create temp table membres as select id, row_number() over (order by id) rn, prenom || ' ' || coalesce(nom,'') nm from profils where charte_signee_le is not null;
select count(*) as nmem from membres \gset
create temp table nouv_prive as
select gen_random_uuid() id, a.id a, b.id b, a.nm || ' · ' || b.nm nom
  from (select g, (1 + floor(random() * :nmem))::int ra, (1 + floor(random() * :nmem))::int rb from generate_series(1, 3000) g) x
  join membres a on a.rn = x.ra join membres b on b.rn = x.rb where a.id <> b.id;
-- personas de mesure : 40 conversations privées chacun
insert into nouv_prive
select gen_random_uuid(), p.id, b.id, 'persona · ' || b.nm from profils p
  join bac.comptes c on c.user_id = p.id and c.persona in ('P01','P05','P07','P20','P35','P43')
  cross join lateral (select id, nm from membres where id <> p.id order by random() limit 40) b;
insert into canaux (id, nom, type, ouvert_a_tous, lecture_seule, ordre, created_at)
select id, nom, 'prive', false, false, 0, now() - interval '60 days' from nouv_prive;
insert into canal_membres (canal_id, profil_id, lu_jusquau)
select id, a, now() - random() * interval '20 days' from nouv_prive union all
select id, b, now() - random() * interval '20 days' from nouv_prive on conflict do nothing;

create temp table nouv_groupe as select gen_random_uuid() id, g from generate_series(1,150) g;
insert into canaux (id, nom, type, ouvert_a_tous, lecture_seule, ordre, created_at)
select id, 'Groupe de charge ' || g, 'groupe', false, false, 0, now() - interval '60 days' from nouv_groupe;
insert into canal_membres (canal_id, profil_id, lu_jusquau)
select distinct on (g.id, m.id) g.id, m.id, now() - random() * interval '20 days'
  from nouv_groupe g cross join lateral (select id from membres order by random() + g.g * 0 limit 12) m on conflict do nothing;
-- les personnes de mesure sont dans 10 groupes chacune
insert into canal_membres (canal_id, profil_id, lu_jusquau)
select g.id, p.id, now() - interval '3 days' from profils p join bac.comptes c on c.user_id = p.id and c.persona in ('P01','P05','P07','P20','P35','P43')
 cross join lateral (select id from nouv_groupe order by random() limit 10) g on conflict do nothing;

-- messages : 20 000 dans les privés, 28 000 dans les groupes, 2 000 dans les canaux existants (annonces, pôles, groupes)
create temp table cm as select m.canal_id, m.profil_id, row_number() over (partition by m.canal_id order by m.profil_id) r, count(*) over (partition by m.canal_id) n from canal_membres m;
insert into messages (id, canal_id, auteur_id, auteur_nom, contenu, created_at)
select gen_random_uuid(), c.id, cm.profil_id, 'Membre', 'Message de charge ' || g || ' : bonjour la famille, on se voit au forum ?',
       now() - (random() * interval '45 days')
  from (select id, row_number() over () rn from nouv_prive) c
  cross join generate_series(1, 7) g
  join cm on cm.canal_id = c.id and cm.r = 1 + (g % 2);
insert into messages (id, canal_id, auteur_id, auteur_nom, contenu, created_at)
select gen_random_uuid(), c.id, cm.profil_id, 'Membre', 'Message de groupe ' || gs.i || ' : nouvelles du village et organisation',
       now() - (random() * interval '45 days')
  from nouv_groupe c cross join generate_series(1, 186) gs(i)
  join cm on cm.canal_id = c.id and cm.r = 1 + (gs.i % greatest(cm.n, 1));
insert into messages (id, canal_id, auteur_id, auteur_nom, contenu, created_at)
select gen_random_uuid(), k.id, (select id from profils where role = 'admin' limit 1), 'Bureau', 'Annonce de charge ' || g, now() - (random() * interval '45 days')
  from canaux k cross join generate_series(1, 50) g where k.type in ('annonces','pole','groupe') and k.nom not like 'Groupe de charge%';
insert into canal_lectures (canal_id, profil_id, lu_jusquau)
select canal_id, profil_id, now() - random() * interval '10 days' from canal_membres where random() < 0.6 on conflict do nothing;

-- 5) Notifications : +5 000 (dont 150 par personne de mesure), 70 % lues
insert into notifications (profil_id, type, titre, corps, url, priorite, sensible, cle, creee_le, lue_le, categorie, urgente, email_permis, nombre, cles_fusionnees, push_le, push_etat)
select m.id, (array['message.prive','message.groupe','demande.message','activite.publiee','evenement'])[1 + (g % 5)],
       'Notification de charge ' || g, 'Corps', '/espace#messages', 2, false, 'charge-' || g || '-' || m.id,
       now() - random() * interval '40 days', case when random() < 0.7 then now() - random() * interval '5 days' end,
       (array['messages','messages','demandes','activites','activites'])[1 + (g % 5)], false, true, 1, '{}', now(), 'envoye'
  from generate_series(1, 4100) g join membres m on m.rn = 1 + (g * 7919 % :nmem);
insert into notifications (profil_id, type, titre, corps, url, priorite, sensible, cle, creee_le, lue_le, categorie, urgente, email_permis, nombre, cles_fusionnees, push_le, push_etat)
select p.id, (array['message.prive','message.groupe','demande.message','activite.publiee','evenement'])[1 + (g % 5)],
       'Notification persona ' || g, 'Corps', '/espace#messages', 2, false, 'chargep-' || g || '-' || p.id,
       now() - random() * interval '40 days', case when random() < 0.7 then now() - random() * interval '5 days' end,
       (array['messages','messages','demandes','activites','activites'])[1 + (g % 5)], false, true, 1, '{}', now(), 'envoye'
  from profils p join bac.comptes c on c.user_id = p.id and c.persona in ('P01','P05','P07','P20','P35','P43') cross join generate_series(1, 150) g;

-- 6) Demandes : +2 016 (clones des 48 demandes, auteurs clonés, mêmes référents d'équipe)
create temp table dsrc as select d.*, g from demandes d cross join generate_series(1, 42) g;
do $$
declare cols text; sel text;
begin
  select string_agg(quote_ident(attname), ',' order by attnum),
         string_agg(case attname when 'id' then 'md5(s.id::text||''/d''||s.g)::uuid'
                                 when 'auteur_id' then 'pg_temp.m(s.auteur_id, 1 + (s.g % 4))'
                                 when 'beneficiaire_id' then 'pg_temp.m(s.beneficiaire_id, 1 + (s.g % 4))'
                                 when 'pour_personne_id' then 'pg_temp.m(s.pour_personne_id, 1 + (s.g % 4))'
                                 when 'numero' then '''DOS-C'' || lpad(s.g::text, 2, ''0'') || ''-'' || s.numero'
                                 when 'created_at' then 's.created_at - (s.g || '' days'')::interval'
                                 else 's.'||quote_ident(attname) end, ',' order by attnum)
    into cols, sel from pg_attribute where attrelid='public.demandes'::regclass and attnum>0 and not attisdropped;
  execute format('insert into demandes (%s) select %s from dsrc s', cols, sel);
end $$;
insert into demande_messages (id, demande_id, auteur_id, auteur_nom, contenu, interne, created_at)
select gen_random_uuid(), md5(m.demande_id::text||'/d'||g)::uuid,
       case when m.auteur_id = d.auteur_id then pg_temp.m(m.auteur_id, 1 + (g % 4)) else m.auteur_id end,
       m.auteur_nom, m.contenu, m.interne, m.created_at - (g || ' days')::interval
  from demande_messages m join demandes d on d.id = m.demande_id cross join generate_series(1, 42) g;
insert into demande_journal (demande_id, le, type, cle, resume, acteur_id, acteur, visible_famille, objet_id)
select md5(j.demande_id::text||'/d'||g)::uuid, j.le - (g || ' days')::interval, j.type, j.cle, j.resume, j.acteur_id, j.acteur, j.visible_famille, j.objet_id
  from demande_journal j cross join generate_series(1, 42) g where j.demande_id in (select id from demandes where numero not like 'DOS-C%');
commit;
vacuum analyze;
select (select count(*) from profils) profils, (select count(*) from personnes) personnes, (select count(*) from messages) messages,
       (select count(*) from canaux) canaux, (select count(*) from notifications) notifications, (select count(*) from demandes) demandes,
       (select count(*) from paiements) paiements, (select count(*) from inscriptions) inscriptions;
