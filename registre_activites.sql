-- =====================================================================================================================
-- registre_activites.sql : le REGISTRE DES ACTIVITÉS (rubrique « Bilan » du back-office), demande du président (28/12, 16 h 02).
-- À appliquer après : …, famille_proches, accueil_fil (60e13aa5…), presidence_prendre (ef16a1a8…). Idempotent (create or replace).
-- Retour arrière : registre_activites.retour_arriere.sql (ce lot n'ajoute que des fonctions ; aucune table, aucune fonction existante modifiée).
--
-- Ce que le lot donne :
--   registre_activites(p_annee, p_pole)  : une ligne par activité de l'année (passées et à venir), les totaux de l'année et par pôle,
--                                         les années qui ont des activités. Présidence, bureau, trésorerie : toute la maison ;
--                                         direction d'un pôle : ses pôles. Recettes : voit_finances() seulement. Aucun nom.
--   mes_activites_venues()              : pour chacun, dans son espace (« Moi »), les activités où il est venu (et ses proches inscrits avec lui).
--   activites_venues_personne(p)        : dans le dossier de la personne (équipe) : mêmes règles que dossier_personne()
--                                         (peut_ouvrir_dossier ; une activité seulement pour le registre ou qui l'organise).
--
-- Le chiffre « présents » est celui du scanner et de la fiche (compteur_evenement : _presents_jour + _sans_billet_jour) :
--   - une unité par personne pointée (feuille de présence : titulaire « p » ou accompagnant), toutes séances confondues ;
--   - une inscription pointée sans feuille de présence compte nb_personnes (comme _presents_jour) ;
--   - les entrées sans billet (entrees_anonymes) s'ajoutent, jour par jour, jamais en négatif.
--   Pour une activité d'un seul jour, c'est exactement « dans la salle » de compteur_evenement. Pour plusieurs séances :
--   les personnes venues au moins une fois (+ les entrées sans billet de chaque jour), et « présences » = somme des journées.
-- Démo (titre « Essai… ») : jamais comptée ; montrée (étiquette Démo, sans chiffres) seulement quand la démo est en service.
-- Inscriptions d'essai, inscriptions annulées, brouillons : jamais comptés.
-- Heures données : temps_donne n'a aucun lien vers une activité (nature « forum », « permanence »… seulement) : la colonne reste vide
--   (heures_reliees = false). Bénévoles : l'équipe qui a fait l'accueil ou l'émargement (presences.par, inscriptions.pointe_par,
--   entrees_anonymes.par), le seul lien qui existe en base.
-- =====================================================================================================================
begin;

-- ---------------------------------------------------------------- Les jours d'une activité (début + séances), en heure de Paris
create or replace function public._registre_jours(p_debut timestamptz, p_seances jsonb)
returns date[]
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(array_agg(distinct j order by j), '{}') from (
    select (p_debut at time zone 'Europe/Paris')::date j where p_debut is not null
    union
    select (s::timestamptz at time zone 'Europe/Paris')::date
      from jsonb_array_elements_text(case when jsonb_typeof(p_seances) = 'array' then p_seances else '[]'::jsonb end) s) t;
$$;

-- ---------------------------------------------------------------- Les unités de présence d'un ensemble d'activités
-- Une ligne par personne reconnue venue (n = 1, cle = 'pe:<personne>' ou 'pr:<profil>'), ou un groupe non nominatif (cle null, n ≥ 1) :
-- accompagnant sans fiche, visiteur sans compte, reste d'une inscription pointée, entrées sans billet d'un jour.
-- Même définition que _presents_jour() / _sans_billet_jour(), toutes séances confondues.
create or replace function public._registre_venues(p_evs uuid[])
returns table(evenement_id uuid, inscription_id uuid, cle text, personne_id uuid, profil_id uuid, n integer)
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  with ins as (
    select i.id, i.evenement_id, i.profil_id, i.inscrit_participe, coalesce(i.nb_personnes, 1) nb, i.pointe_le,
           case when i.profil_id is not null then _personne_de(i.profil_id) end pe
      from inscriptions i
     where i.evenement_id = any(coalesce(p_evs, '{}')) and i.annulee_le is null and not coalesce(i.essai, false)),
  u as (   -- unités de la feuille de présence, toutes séances
    select distinct x.inscription_id, x.personne_id from presences x join ins on ins.id = x.inscription_id where x.present),
  par_feuille as (
    select ins.evenement_id, ins.id,
           case when u.personne_id is null then case when ins.pe is not null then 'pe:' || ins.pe when ins.profil_id is not null then 'pr:' || ins.profil_id end
                when ip.personne_id is not null then 'pe:' || ip.personne_id end cle,
           case when u.personne_id is null then ins.pe else ip.personne_id end pe,
           case when u.personne_id is null then ins.profil_id end pr
      from ins join u on u.inscription_id = ins.id
      left join inscription_personnes ip on ip.id = u.personne_id),
  pointees as (   -- inscription pointée sans aucune ligne de feuille : nb_personnes unités, titulaire d'abord, puis les accompagnants
    select ins.* from ins where ins.pointe_le is not null and not exists (select 1 from u where u.inscription_id = ins.id)),
  pt_noms as (   -- (vérification) nb_noms par fenêtre : plus de sous-requête corrélée (coût quadratique sur 10 000 inscriptions)
    select z.*, row_number() over (partition by z.id order by z.o, z.c) rang, count(*) over (partition by z.id) nb_noms from (
      select p.evenement_id, p.id, p.nb, 0 o, null::timestamptz c,
             case when p.pe is not null then 'pe:' || p.pe when p.profil_id is not null then 'pr:' || p.profil_id end cle, p.pe, p.profil_id pr
        from pointees p where p.inscrit_participe
      union all
      select p.evenement_id, p.id, p.nb, 1, ip.created_at, case when ip.personne_id is not null then 'pe:' || ip.personne_id end, ip.personne_id, null
        from pointees p join inscription_personnes ip on ip.inscription_id = p.id) z),
  pt as (
    select evenement_id, id, cle, pe, pr, 1 n from pt_noms where rang <= nb
    union all
    select p.evenement_id, p.id, null, null, null, (p.nb - coalesce(q.nb_noms, 0))::int
      from pointees p left join (select distinct id, nb_noms from pt_noms) q on q.id = p.id
     where p.nb > coalesce(q.nb_noms, 0)),
  sb as (   -- entrées sans billet, jour par jour (jamais en négatif, comme _sans_billet_jour)
    select a.evenement_id, greatest(sum(a.n), 0)::int n from entrees_anonymes a
     where a.evenement_id = any(coalesce(p_evs, '{}')) group by a.evenement_id, a.jour)
  select f.evenement_id, f.id, f.cle, f.pe, f.pr, 1 from par_feuille f
  union all select pt.evenement_id, pt.id, pt.cle, pt.pe, pt.pr, pt.n from pt where pt.n > 0
  union all select sb.evenement_id, null::uuid, null::text, null::uuid, null::uuid, sb.n from sb where sb.n > 0;
$$;

-- ---------------------------------------------------------------- L'équipe qui a fait l'accueil ou l'émargement (le seul lien en base)
create or replace function public._registre_equipe(p_evs uuid[])
returns setof uuid
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select distinct q from (
    select x.par q from presences x join inscriptions i on i.id = x.inscription_id
     where x.evenement_id = any(coalesce(p_evs, '{}')) and x.present and i.annulee_le is null and not coalesce(i.essai, false)
    union all
    select i.pointe_par from inscriptions i
     where i.evenement_id = any(coalesce(p_evs, '{}')) and i.pointe_le is not null and i.annulee_le is null and not coalesce(i.essai, false)
    union all
    select a.par from entrees_anonymes a where a.evenement_id = any(coalesce(p_evs, '{}'))) t
  where q is not null;
$$;

-- ---------------------------------------------------------------- Totaux d'un ensemble d'activités (année, ou un pôle), sans aucun nom
create or replace function public._registre_totaux(p_evs uuid[], p_finances boolean, p_seuil integer)
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  with v as (select * from _registre_venues(p_evs)),
  e as (select x.id, _registre_jours(x.debut, x.seances) j from evenements x where x.id = any(coalesce(p_evs, '{}')))
  select jsonb_build_object(
    'activites', (select count(*) from e),
    'passees', (select count(*) from e where e.j[1] <= (now() at time zone 'Europe/Paris')::date),
    'a_venir', (select count(*) from e where e.j[1] > (now() at time zone 'Europe/Paris')::date),
    'inscrits', (select coalesce(sum(coalesce(i.nb_personnes, 1)), 0)::int from inscriptions i
                  where i.evenement_id = any(coalesce(p_evs, '{}')) and i.annulee_le is null and not coalesce(i.essai, false)),
    'presents', (select coalesce(sum(v.n), 0)::int from v),
    'venus_inscrits', (select coalesce(sum(v.n), 0)::int from v where v.inscription_id is not null),
    -- (vérification) le taux de l'année ne compte que les activités commencées : les inscrits d'une activité à venir ne sont pas « absents »
    'inscrits_commencees', (select coalesce(sum(coalesce(i.nb_personnes, 1)), 0)::int from inscriptions i join e on e.id = i.evenement_id
                             where e.j[1] <= (now() at time zone 'Europe/Paris')::date and i.annulee_le is null and not coalesce(i.essai, false)),
    'taux', (select case when sum(coalesce(i.nb_personnes, 1)) > 0
                         then round(100.0 * (select coalesce(sum(v.n), 0) from v where v.inscription_id is not null) / sum(coalesce(i.nb_personnes, 1))) end
               from inscriptions i join e on e.id = i.evenement_id
              where e.j[1] <= (now() at time zone 'Europe/Paris')::date and i.annulee_le is null and not coalesce(i.essai, false)),
    'sans_billet', (select coalesce(sum(v.n), 0)::int from v where v.inscription_id is null),
    'personnes_reconnues', (select count(distinct v.cle)::int from v where v.cle is not null),
    'sans_nom', (select coalesce(sum(v.n), 0)::int from v where v.cle is null),
    'familles', _bo_masque((select count(distinct f.foyer_id) from foyer_membres f
                             where f.personne_id in (select v.personne_id from v where v.personne_id is not null)), p_seuil),
    'benevoles', (select count(*)::int from _registre_equipe(p_evs)),
    'heures', null,
    'recettes', case when p_finances then (select coalesce(sum(case when p.sens = 'remboursement' then -p.montant else p.montant end), 0)
                                             from paiements p where p.evenement_id = any(coalesce(p_evs, '{}'))) end);
$$;

-- ---------------------------------------------------------------- Le registre (rubrique Bilan)
create or replace function public.registre_activites(p_annee integer default null, p_pole text default null)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare bureau boolean := est_gouvernement() or est_direction_bureau() or est_secretariat() or voit_finances();   -- comme bilan_maison
        v_fin boolean := voit_finances();
        mes text[]; an int; ans int[]; s int := greatest(3, _bo_reglage_int('bo_seuil_interne', 3));
        demo boolean := coalesce((select valeur from reglages where cle = 'demo_visible_membres'), 'oui') = 'oui';
        auj date := (now() at time zone 'Europe/Paris')::date;
        tous uuid[]; ids uuid[]; lignes jsonb; poles jsonb; tot jsonb;
begin
  if auth.uid() is null then raise exception 'Non connecté.'; end if;
  if not bureau then
    select array_agg(m.pole_id order by m.pole_id) into mes from pole_membres m
     where m.profil_id = auth.uid() and m.fonction in ('responsable', 'adjoint') and dirige_le_pole(m.pole_id);
    if mes is null then raise exception 'Réservé à la présidence, au bureau et aux directions de pôle. Vos chiffres sont dans « Mon engagement ».'; end if;
    if p_pole is not null and not (p_pole = any(mes)) then p_pole := null; end if;   -- une direction ne voit que ses pôles
  end if;

  -- Les années qui ont des activités (hors démo et brouillons), dans ce que la personne peut voir
  select coalesce(array_agg(distinct extract(year from e.debut at time zone 'Europe/Paris')::int order by extract(year from e.debut at time zone 'Europe/Paris')::int desc), '{}')
    into ans from evenements e
   where e.debut is not null and e.statut is distinct from 'brouillon' and not _titre_essai(e.titre)
     and (bureau or e.pole_id = any(mes))
     and (p_pole is null or (p_pole = '-' and e.pole_id is null) or e.pole_id = p_pole);
  an := case when p_annee = any(ans) then p_annee
             when extract(year from auj)::int = any(ans) then extract(year from auj)::int
             else coalesce(ans[1], extract(year from auj)::int) end;

  -- Les activités de l'année (la démo seulement quand elle est en service), puis celles qui comptent : ni démo, ni annulée
  select coalesce(array_agg(e.id), '{}') into tous from evenements e
   where e.debut is not null and e.statut is distinct from 'brouillon'
     and extract(year from e.debut at time zone 'Europe/Paris')::int = an
     and (bureau or e.pole_id = any(mes))
     and (p_pole is null or (p_pole = '-' and e.pole_id is null) or e.pole_id = p_pole)
     and (demo or not _titre_essai(e.titre));
  select coalesce(array_agg(e.id), '{}') into ids from evenements e
   where e.id = any(tous) and not _titre_essai(e.titre) and e.statut is distinct from 'annule';

  -- Une ligne par activité ; la démo sans chiffres ; les annulées montrées, jamais comptées
  -- (vérification) chiffres regroupés une fois par activité, puis joints : plus de parcours de toutes les venues pour chaque ligne
  with va as (select v.evenement_id, coalesce(sum(v.n), 0)::int presents,
                     coalesce(sum(v.n) filter (where v.inscription_id is not null), 0)::int venus,
                     coalesce(sum(v.n) filter (where v.inscription_id is null), 0)::int sb
                from _registre_venues(ids) v group by v.evenement_id),
       ia as (select i.evenement_id, coalesce(sum(coalesce(i.nb_personnes, 1)), 0)::int inscrits from inscriptions i
               where i.evenement_id = any(tous) and i.annulee_le is null and not coalesce(i.essai, false) group by i.evenement_id)
  select coalesce(jsonb_agg(t.l order by t.debut desc, t.titre), '[]') into lignes from (
    select e.debut, e.titre, jsonb_build_object(
      'id', e.id, 'titre', e.titre, 'type', e.type, 'pole_id', e.pole_id, 'pole', po.nom, 'lieu', e.lieu,
      'debut', e.debut, 'fin', e.fin, 'jours', to_jsonb(r.jours), 'seances', cardinality(r.jours),
      'demo', r.demo,
      'statut', case when r.annulee then 'annulee' when r.jours[1] > auj then 'a_venir'
                     when r.jours[cardinality(r.jours)] >= auj or (e.fin is not null and (e.fin at time zone 'Europe/Paris')::date >= auj) then 'en_cours'
                     else 'passee' end,
      'inscrits', c.inscrits, 'venus_inscrits', c.venus, 'presents', c.presents, 'sans_billet', c.sb,
      'taux', case when c.inscrits > 0 and c.venus is not null then round(100.0 * c.venus / c.inscrits) end,
      'presences', case when r.compte and cardinality(r.jours) > 1 then
                     (select coalesce(sum(_presents_jour(e.id, dd.d) + _sans_billet_jour(e.id, dd.d)), 0)::int from (
                        select unnest(r.jours) d
                        union select (x.seance at time zone 'Europe/Paris')::date from presences x where x.evenement_id = e.id and x.present
                        union select a.jour from entrees_anonymes a where a.evenement_id = e.id) dd) end,
      'benevoles', case when r.compte then (select count(*)::int from _registre_equipe(array[e.id])) end,
      'heures', null,
      'recettes', case when v_fin and not r.demo then (select coalesce(sum(case when p.sens = 'remboursement' then -p.montant else p.montant end), 0)
                                                     from paiements p where p.evenement_id = e.id) end,
      'paiements', case when v_fin and not r.demo then (select count(*)::int from paiements p where p.evenement_id = e.id and p.sens = 'encaissement') end) l
      from evenements e
      left join poles po on po.id = e.pole_id
      cross join lateral (select _titre_essai(e.titre) demo, e.statut = 'annule' annulee, e.id = any(ids) compte,
                                 _registre_jours(e.debut, e.seances) jours) r
      left join va on va.evenement_id = e.id
      left join ia on ia.evenement_id = e.id
      cross join lateral (
        select case when r.demo then null else coalesce(ia.inscrits, 0) end inscrits,
               case when r.compte then coalesce(va.presents, 0) end presents,
               case when r.compte then coalesce(va.venus, 0) end venus,
               case when r.compte then coalesce(va.sb, 0) end sb) c
     where e.id = any(tous)) t;

  tot := _registre_totaux(ids, v_fin, s);
  select coalesce(jsonb_agg(jsonb_build_object('pole', g.pole_id, 'nom', coalesce(po.nom, 'Le gouvernement'))
                            || _registre_totaux(g.ids, v_fin, s) order by po.ordre nulls last, po.nom), '[]')
    into poles
    from (select e.pole_id, array_agg(e.id) ids from evenements e where e.id = any(ids) group by e.pole_id) g
    left join poles po on po.id = g.pole_id;

  return jsonb_build_object(
    'annee', an, 'annees', to_jsonb(ans), 'pole', p_pole, 'poles_dirige', case when not bureau then to_jsonb(mes) end,
    'voit_finances', v_fin, 'seuil', s, 'heures_reliees', false, 'demo_en_service', demo,
    'lignes', lignes, 'totaux', tot, 'par_pole', poles);
end $$;

-- ---------------------------------------------------------------- Venues d'une personne (commun au membre et au dossier)
-- Une ligne par inscription où la personne est le titulaire (p_profil) ou un accompagnant (p_personne). « venu » : la personne
-- elle-même ; « proches » : les autres personnes de SON inscription venues (elle les a inscrites : c'est sa famille).
create or replace function public._registre_de_personne(p_personne uuid, p_profil uuid)
returns table(evenement_id uuid, inscription_id uuid, titulaire boolean, annulee boolean, venu boolean, seances_venues integer, proches integer)
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  with mes as (
    select i.id, i.evenement_id, i.annulee_le, true tit, null::uuid ip_id from inscriptions i
     where p_profil is not null and i.profil_id = p_profil and not coalesce(i.essai, false)
    union
    select i.id, i.evenement_id, i.annulee_le, false, ip.id from inscription_personnes ip join inscriptions i on i.id = ip.inscription_id
     where p_personne is not null and ip.personne_id = p_personne and not coalesce(i.essai, false)
       and (p_profil is null or i.profil_id is distinct from p_profil)),
  -- (vérification) seulement les venues des inscriptions de la personne (les exists ci-dessous ne parcourent plus toutes les venues)
  v as (select * from _registre_venues((select array_agg(distinct evenement_id) from mes)) y where y.inscription_id in (select mes.id from mes))
  select m.evenement_id, m.id, m.tit, m.annulee_le is not null,
         m.annulee_le is null and exists (select 1 from v where v.inscription_id = m.id
                                            and ((m.tit and (v.profil_id = p_profil or (p_personne is not null and v.personne_id = p_personne)))
                                              or (not m.tit and v.personne_id = p_personne))),
         case when m.annulee_le is not null then 0 else greatest(
           (select count(distinct (x.seance at time zone 'Europe/Paris')::date)::int from presences x
             where x.inscription_id = m.id and x.present
               and ((m.tit and x.personne_id is null) or (not m.tit and x.personne_id = m.ip_id)
                 or (m.tit and p_personne is not null and x.personne_id in (select a.id from inscription_personnes a where a.inscription_id = m.id and a.personne_id = p_personne)))),
           case when exists (select 1 from v where v.inscription_id = m.id
                               and ((m.tit and (v.profil_id = p_profil or (p_personne is not null and v.personne_id = p_personne)))
                                 or (not m.tit and v.personne_id = p_personne))) then 1 else 0 end) end,
         case when m.tit and m.annulee_le is null then (select coalesce(sum(v.n), 0)::int from v where v.inscription_id = m.id
                                                           and not (v.profil_id is not distinct from p_profil and v.profil_id is not null)
                                                           and not (p_personne is not null and v.personne_id is not distinct from p_personne)) else 0 end
    from mes m;
$$;

-- ---------------------------------------------------------------- Mon espace : les activités où je suis venu
create or replace function public.mes_activites_venues()
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare moi uuid := auth.uid(); pe uuid;
begin
  if moi is null then raise exception 'Non connecté.'; end if;
  pe := _personne_de(moi);
  return (select coalesce(jsonb_agg(jsonb_build_object(
             'evenement_id', e.id, 'titre', e.titre, 'type', e.type, 'pole_id', e.pole_id, 'pole', po.nom, 'lieu', e.lieu,
             'debut', e.debut, 'jours', to_jsonb(_registre_jours(e.debut, e.seances)), 'seances', cardinality(_registre_jours(e.debut, e.seances)),
             'venu', r.venu, 'seances_venues', r.seances_venues, 'proches', r.proches)
           order by e.debut desc), '[]')
    from (select x.evenement_id, bool_or(x.venu) venu, max(x.seances_venues) seances_venues, sum(x.proches)::int proches
            from _registre_de_personne(pe, moi) x where not x.annulee group by x.evenement_id) r
    join evenements e on e.id = r.evenement_id
    left join poles po on po.id = e.pole_id
   where (r.venu or r.proches > 0)
     and e.statut is distinct from 'brouillon' and not _titre_essai(e.titre)     -- jamais la démo
     and (_registre_jours(e.debut, e.seances))[1] <= (now() at time zone 'Europe/Paris')::date);
end $$;

-- ---------------------------------------------------------------- Dossier de la personne (équipe) : mêmes règles que dossier_personne()
create or replace function public.activites_venues_personne(p_personne uuid)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare x personnes; registre boolean;
begin
  if p_personne is null or not peut_ouvrir_dossier(p_personne) then raise exception 'Dossier introuvable ou non accessible.'; end if;
  select * into x from personnes where id = p_personne;
  registre := est_gouvernement() or est_direction_bureau() or est_secretariat();
  return (select coalesce(jsonb_agg(jsonb_build_object(
             'evenement_id', e.id, 'titre', e.titre, 'pole_id', e.pole_id, 'le', e.debut,
             'seances', cardinality(_registre_jours(e.debut, e.seances)),
             'venu', r.venu, 'seances_venues', r.seances_venues, 'annulee', r.annulee)
           order by e.debut desc), '[]')
    from (select y.evenement_id, bool_or(y.venu) venu, max(y.seances_venues) seances_venues, bool_and(y.annulee) annulee
            from _registre_de_personne(p_personne, x.profil_id) y group by y.evenement_id) r
    join evenements e on e.id = r.evenement_id
   where e.statut is distinct from 'brouillon' and not _titre_essai(e.titre)
     and (registre or peut_gerer_evenement(e.id)));
end $$;

-- ---------------------------------------------------------------- Droits : jamais le public ni le visiteur ; les outils internes à personne
revoke all on function public._registre_jours(timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public._registre_venues(uuid[]) from public, anon, authenticated;
revoke all on function public._registre_equipe(uuid[]) from public, anon, authenticated;
revoke all on function public._registre_totaux(uuid[], boolean, integer) from public, anon, authenticated;
revoke all on function public._registre_de_personne(uuid, uuid) from public, anon, authenticated;
revoke all on function public.registre_activites(integer, text) from public, anon;
revoke all on function public.mes_activites_venues() from public, anon;
revoke all on function public.activites_venues_personne(uuid) from public, anon;
grant execute on function public.registre_activites(integer, text) to authenticated;
grant execute on function public.mes_activites_venues() to authenticated;
grant execute on function public.activites_venues_personne(uuid) to authenticated;

commit;
