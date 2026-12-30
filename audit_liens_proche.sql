-- =====================================================================================================================
--  DIÉMÉ KUNDA : audit_liens_proche.sql — LECTURE SEULE (R4). À lancer après fix_proche_3.sql à fix_proche_5.sql, puis à relire.
--  Question : quels liens de famille un membre a-t-il posés lui-même sur la fiche d'un AUTRE membre, sans accord visible de ce membre ?
--  (attaque A : grand-parent fabriqué ; R2 : un compte du bureau qui se déclare parent). « Accord visible » = rattachement accepté,
--  réclamation de fiche (consentements_fiches, rattrapées comprises), lien repris par une réunion de fiches, fiche créée par l'auteur.
--  Lecture : psql -f audit_liens_proche.sql (4 tableaux). Rien n'est modifié : transaction en lecture seule, annulée à la fin.
--  Catégories, de la plus à la moins urgente à relire :
--    A. posé entre des fiches tierces (le lien ne touche pas la fiche de son auteur) : c'est la forme de l'attaque A ;
--    B. un compte du bureau (gouvernement, admin) qui s'est relié lui-même à un autre membre : forme de R2 ;
--    C. un membre qui s'est relié lui-même à un autre membre sans rattachement : souvent légitime (saisie avant les rattachements) ;
--    D. (tableau 4) une réunion de fiches sur la fiche d'un membre sans accord visible de sa part, avec la même règle que le
--       rattrapage (fix_proche_5 révisé) : ni acceptation par lui, ni « c'est moi » relié à CETTE fiche (notification, ou journal
--       dont « fiche_ajoutee_par » est le créateur de la fiche absorbée, sans le bureau). Ses liens repris sont à relire avec A et B.
-- =====================================================================================================================
begin transaction read only;

\echo '== 1. Totaux par catégorie'
with audit_suspects as (
select l.id, l.type, l.qualite, l.created_at, l.cree_par,
       y.profil_id as membre_touche,
       exists (select 1 from personnes m where m.id in (l.de_id, l.vers_id) and m.profil_id = l.cree_par) as sur_sa_fiche,
       coalesce((select role::text from profils where id = l.cree_par), '?') as role_auteur,
       (select coalesce(nullif(btrim(coalesce(z.prenom, '') || ' ' || coalesce(z.nom, '')), ''), 'fiche sans nom') from personnes z where z.id = l.de_id) as de_nom,
       (select coalesce(nullif(btrim(coalesce(z.prenom, '') || ' ' || coalesce(z.nom, '')), ''), 'fiche sans nom') from personnes z where z.id = l.vers_id) as vers_nom
  from liens l
  join personnes y on y.id in (l.de_id, l.vers_id) and y.profil_id is not null and y.profil_id is distinct from l.cree_par
 where l.cree_par is not null
   and l.type in ('parent', 'conjoint')
   and y.cree_par is distinct from l.cree_par
   and not exists (select 1 from demandes_rattachement r where r.statut = 'acceptee'
                     and ((r.demandeur_id = l.cree_par and r.cible_id = y.profil_id) or (r.demandeur_id = y.profil_id and r.cible_id = l.cree_par)))
   and not exists (select 1 from personnes_fusionnees f where f.gardee = y.id and f.le = l.created_at)
   and not exists (select 1 from consentements_fiches c where c.membre_id = y.profil_id and l.cree_par in (c.createur_id, c.accepte_par))
), audit_classes as (
select s.*,
       case when not s.sur_sa_fiche then 'A. posé entre des fiches tierces'
            when s.role_auteur in ('gouvernement', 'admin') then 'B. compte du bureau, relié lui-même'
            else 'C. membre relié lui-même, sans rattachement' end as categorie
  from audit_suspects s
)
select categorie as "Catégorie", count(distinct id) as "Liens", count(distinct cree_par) as "Auteurs", count(distinct membre_touche) as "Membres touchés"
  from audit_classes group by categorie order by categorie;

\echo '== 2. Par auteur (A et B d''abord ; un auteur par ligne)'
with audit_suspects as (
select l.id, l.type, l.qualite, l.created_at, l.cree_par,
       y.profil_id as membre_touche,
       exists (select 1 from personnes m where m.id in (l.de_id, l.vers_id) and m.profil_id = l.cree_par) as sur_sa_fiche,
       coalesce((select role::text from profils where id = l.cree_par), '?') as role_auteur,
       (select coalesce(nullif(btrim(coalesce(z.prenom, '') || ' ' || coalesce(z.nom, '')), ''), 'fiche sans nom') from personnes z where z.id = l.de_id) as de_nom,
       (select coalesce(nullif(btrim(coalesce(z.prenom, '') || ' ' || coalesce(z.nom, '')), ''), 'fiche sans nom') from personnes z where z.id = l.vers_id) as vers_nom
  from liens l
  join personnes y on y.id in (l.de_id, l.vers_id) and y.profil_id is not null and y.profil_id is distinct from l.cree_par
 where l.cree_par is not null
   and l.type in ('parent', 'conjoint')
   and y.cree_par is distinct from l.cree_par
   and not exists (select 1 from demandes_rattachement r where r.statut = 'acceptee'
                     and ((r.demandeur_id = l.cree_par and r.cible_id = y.profil_id) or (r.demandeur_id = y.profil_id and r.cible_id = l.cree_par)))
   and not exists (select 1 from personnes_fusionnees f where f.gardee = y.id and f.le = l.created_at)
   and not exists (select 1 from consentements_fiches c where c.membre_id = y.profil_id and l.cree_par in (c.createur_id, c.accepte_par))
), audit_classes as (
select s.*,
       case when not s.sur_sa_fiche then 'A. posé entre des fiches tierces'
            when s.role_auteur in ('gouvernement', 'admin') then 'B. compte du bureau, relié lui-même'
            else 'C. membre relié lui-même, sans rattachement' end as categorie
  from audit_suspects s
)
select categorie as "Catégorie",
       nom_affiche(cree_par) || ' (' || coalesce((select numero_membre from profils where id = cree_par), 'sans numéro') || ', ' || role_auteur || ')' as "Auteur",
       count(distinct id) as "Liens",
       to_char(min(created_at), 'DD/MM/YYYY') || case when max(created_at)::date <> min(created_at)::date then ' → ' || to_char(max(created_at), 'DD/MM/YYYY') else '' end as "Posés le",
       string_agg(distinct case when type = 'parent' then de_nom || ' parent de ' || vers_nom else de_nom || ' conjoint(e) de ' || vers_nom end
                  || case when qualite is not null and qualite not in ('naissance', 'mariage') then ' (' || qualite || ')' else '' end, ' ; ') as "Liens posés"
  from audit_classes
 group by categorie, cree_par, role_auteur
 order by categorie, count(distinct id) desc, 2;

\echo '== 3. Ajouts dans un foyer par un compte du bureau (journal ; fermés à l''API depuis fix_proche_3)'
select to_char(j.le, 'DD/MM/YYYY HH24:MI') as "Le", j.acteur_nom as "Par",
       coalesce((select nullif(btrim(coalesce(z.prenom, '') || ' ' || coalesce(z.nom, '')), '') from personnes z
                  where z.id::text = split_part(j.objet_id, ':', 2)), 'fiche effacée') as "Personne ajoutée",
       coalesce(j.details->>'role', '?') as "Rôle",
       coalesce((select string_agg(distinct coalesce(nom_affiche(y.profil_id), btrim(coalesce(y.prenom, '') || ' ' || coalesce(y.nom, ''))), ', ')
                   from foyer_membres g join personnes y on y.id = g.personne_id
                  where g.foyer_id::text = split_part(j.objet_id, ':', 1) and g.role = 'responsable'), 'foyer supprimé') as "Foyer de"
  from journal j
 where j.objet = 'foyer_membres' and j.action = 'création' and j.acteur_id is not null
   and exists (select 1 from profils g where g.id = j.acteur_id and g.role in ('gouvernement', 'admin'))
 order by j.le desc
 limit 100;

\echo '== 4. D. Réunions sur la fiche d''un membre sans accord visible de sa part (même règle que _rattraper_consentements)'
-- Accord visible : il a accepté lui-même (liens repris posés par lui) ; ou « c'est moi » par la notification
-- c-est-moi:<fiche absorbée>:<membre>, sauf si un compte du bureau autre que le créateur a tranché ; ou « c'est moi » par le journal,
-- relié à la fiche absorbée (fiche_ajoutee_par = créateur) et sans aucun compte du bureau parmi les acceptants (pas d'exception
-- « bureau créateur » par le journal : révision R5-1 de fix_proche_5).
with reunions as (
  select f.absorbee, f.gardee, f.le, g.profil_id as membre, p.numero_membre,
         (select j.acteur_id from journal j where j.objet = 'personnes' and j.action = 'création' and j.objet_id = f.absorbee::text
           order by j.le limit 1) as createur
    from personnes_fusionnees f
    join personnes g on g.id = f.gardee and g.profil_id is not null
    join profils p on p.id = g.profil_id
), d as (
  select u.*,
         exists (select 1 from liens l where l.created_at = u.le and u.gardee in (l.de_id, l.vers_id) and l.cree_par = u.membre) as accepte_lui,
         exists (select 1 from notifications nt where nt.cle = 'c-est-moi:' || u.absorbee::text || ':' || u.membre::text) as cest_moi_notif,
         exists (select 1 from journal j where j.acteur_id = u.membre and j.action = 'c_est_moi_propose' and j.objet_id = u.gardee::text
                   and j.le <= u.le and u.createur is not null and j.details->>'fiche_ajoutee_par' = nom_affiche(u.createur)
                   and not exists (select 1 from personnes_fusionnees f2 where f2.gardee = u.gardee and f2.le >= j.le and f2.le < u.le)) as cest_moi_journal,
         exists (select 1 from liens l join profils b on b.id = l.cree_par and b.role in ('gouvernement', 'admin')
                  where l.created_at = u.le and u.gardee in (l.de_id, l.vers_id) and l.cree_par <> u.membre) as bureau_accepte,
         exists (select 1 from liens l join profils b on b.id = l.cree_par and b.role in ('gouvernement', 'admin')
                  where l.created_at = u.le and u.gardee in (l.de_id, l.vers_id) and l.cree_par <> u.membre
                    and l.cree_par is distinct from u.createur) as bureau_pour_autre
    from reunions u
)
select to_char(d.le, 'DD/MM/YYYY HH24:MI') as "Réunie le", nom_affiche(d.membre) || ' (' || coalesce(d.numero_membre, '?') || ')' as "Membre",
       coalesce((select string_agg(distinct nom_affiche(l.cree_par), ', ') from liens l where l.created_at = d.le and d.gardee in (l.de_id, l.vers_id)), '?') as "Acceptée par (auteur des liens repris)",
       coalesce(nom_affiche(d.createur), '?') as "Fiche absorbée créée par",
       case when d.cest_moi_notif then 'oui, mais tranché par le bureau'
            when exists (select 1 from journal j where j.acteur_id = d.membre and j.action = 'c_est_moi_propose' and j.objet_id = d.gardee::text and j.le <= d.le)
              then 'journal seulement (autre fiche, ou bureau)' else 'non' end as "« C'est moi »",
       (select count(*) from liens l where l.created_at = d.le and d.gardee in (l.de_id, l.vers_id)) as "Liens repris"
  from d
 where not d.accepte_lui
   and not (d.cest_moi_notif and not d.bureau_pour_autre)
   and not (d.cest_moi_journal and not d.bureau_accepte)
 order by d.le desc;

rollback;
