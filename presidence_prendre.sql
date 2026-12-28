-- presidence_prendre.sql — « Le président peut tout prendre » (décision du président, 28/12/2026, 12 h 15)
--
-- La présidence (président ou vice-président en poste : profils.fonction_bureau in ('president','vice_president'), même définition
-- que _place_argent() = 'presidence' et est_direction_bureau()) peut prendre (« Je m'en occupe ») n'importe quelle demande NON
-- confidentielle de n'importe quel pôle. Elle en devient la référente et a alors exactement les droits d'un référent : lire et écrire
-- les échanges, notes, plan, points de suivi, pièces, courrier extérieur, contact, bilan et clôture, et confier ensuite la demande
-- à un membre du pôle. Tant qu'elle ne l'a pas prise : rien ne change (lecture « supervision », aucun échange privé).
--
-- Un seul prédicat : _referent_en_poste(referent, pôle, santé) = « je suis le référent ET (membre du pôle hors jeune relève, OU
-- présidence pour une demande non confidentielle) ». Les gardiens lit_echanges_demande, traite_demande (donc _bo_equipe,
-- peut_repondre_demande), voit_pieces, _courrier_peut, _annuaire_voit_tel et la politique r_demandes l'utilisent ; tout le reste
-- (politiques des tables liées, RPC de la fiche) passe déjà par eux. L'ancien _referent_en_poste(uuid, text) reste inchangé.
-- Inchangé : la santé (direction du pôle seule), le gouvernement, le secrétariat, la trésorerie et les autres pôles.
-- Prise et annulation de la présidence au journal (prise_presidence, prise_presidence_annulee) ; confier : attribution_referent.
-- Idempotent (create or replace, alter policy). Retour arrière : presidence_prendre.retour_arriere.sql.
begin;

-- La présidence en poste
create or replace function public.est_presidence()
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select auth.uid() is not null and exists (select 1 from profils where id = auth.uid() and fonction_bureau in ('president','vice_president')
                 and statut is distinct from 'suspendue' and sortie_le is null and decede_le is null and efface_le is null);
$function$;

-- Le référent en poste, avec la santé de la demande : la présidence ne l'est jamais d'une demande confidentielle
create or replace function public._referent_en_poste(p_referent uuid, p_pole text, p_sante boolean)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select p_referent is not null and p_referent = auth.uid()
     and (exists (select 1 from pole_membres where profil_id = p_referent and pole_id = p_pole and fonction <> 'jeune_releve')
          or (not coalesce(p_sante, true) and est_presidence()));
$function$;

-- Peut-on prendre cette demande maintenant ? (mêmes règles que prendre_demande)
create or replace function public.peut_prendre_demande(p_demande uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce((select auth.uid() is not null and d.statut not in ('resolue','close') and (
             (est_equipe_pole(d.pole_id) and (not coalesce(d.sante, false) or dirige_le_pole(d.pole_id))
              and (d.referent_id is null or (d.referent_id <> auth.uid() and dirige_le_pole(d.pole_id))))
          or (not est_equipe_pole(d.pole_id) and est_presidence() and not coalesce(d.sante, false)
              and d.referent_id is null and d.auteur_id is distinct from auth.uid()))
     from demandes d where d.id = p_demande), false);
$function$;

revoke all on function public.est_presidence() from public, anon;
grant execute on function public.est_presidence() to authenticated, service_role;
-- utilisé par la politique r_demandes (rôle public), comme l'ancien
grant execute on function public._referent_en_poste(uuid, text, boolean) to anon, authenticated, service_role;
revoke all on function public.peut_prendre_demande(uuid) from public, anon;
grant execute on function public.peut_prendre_demande(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lit_echanges_demande(d uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists(select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid() and (
      (coalesce(x.sante, false) and (_referent_en_poste(x.referent_id, x.pole_id, x.sante) or dirige_le_pole(x.pole_id)))
   or (not coalesce(x.sante, false) and (_referent_en_poste(x.referent_id, x.pole_id, x.sante)
          or exists(select 1 from pole_membres m where m.profil_id = auth.uid()
                     and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve')))));
$function$;

CREATE OR REPLACE FUNCTION public.traite_demande(d uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists(select 1 from demandes x where x.id = d and x.auteur_id is distinct from auth.uid() and (
      (x.sante and (_referent_en_poste(x.referent_id, x.pole_id, x.sante) or dirige_le_pole(x.pole_id)))
   or (not x.sante and (_referent_en_poste(x.referent_id, x.pole_id, x.sante)
          or exists(select 1 from pole_membres m where m.profil_id = auth.uid()
                     and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve')))));
$function$;

CREATE OR REPLACE FUNCTION public.voit_pieces(d uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from demandes x where x.id = d and (
           x.auteur_id = auth.uid()
        or _referent_en_poste(x.referent_id, x.pole_id, x.sante)
        or (x.pour_personne_id is not null and not coalesce(x.sante, false) and est_referent_de(x.pour_personne_id))
        or dirige_le_pole(x.pole_id)));
$function$;

CREATE OR REPLACE FUNCTION public._courrier_peut(p_demande uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (select 1 from demandes x where x.id = p_demande
                   and x.auteur_id is distinct from auth.uid()
                   and (not coalesce(x.sante, false) or x.pole_id = 'solidarite')
                   and (_referent_en_poste(x.referent_id, x.pole_id, x.sante) or dirige_le_pole(x.pole_id))
                   and voit_pieces(x.id));
$function$;

CREATE OR REPLACE FUNCTION public._annuaire_voit_tel()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select dirige_le_pole('solidarite') or exists (select 1 from deuil_dossiers o join demandes d on d.id = o.demande_id
     where o.clos_le is null and d.referent_id = auth.uid() and d.statut not in ('resolue','close') and _referent_en_poste(d.referent_id, d.pole_id, d.sante));
$function$;

CREATE OR REPLACE FUNCTION public._demandes_referent_controle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.referent_id is not distinct from old.referent_id then return new; end if;
  if auth.uid() is null or coalesce(current_setting('dk.systeme', true), '') = '1' then return new; end if;
  -- (presidence_prendre) la présidence peut se nommer elle-même référente d'une demande non confidentielle (prendre_demande)
  if new.referent_id is not null and not exists (select 1 from pole_membres m where m.profil_id = new.referent_id
                                                  and m.pole_id = new.pole_id and m.fonction <> 'jeune_releve')
     and not (new.referent_id = auth.uid() and not coalesce(new.sante, false) and est_presidence()) then
    raise exception 'Le référent doit être membre du pôle (responsable, adjoint ou chargé de mission).';
  end if;
  if not (dirige_le_pole(new.pole_id)
          or (new.referent_id = auth.uid())
          or (new.referent_id is null and old.referent_id = auth.uid())
          -- (presidence_prendre) la présidence qui suit la demande la confie ensuite à un membre du pôle
          or (old.referent_id = auth.uid() and not coalesce(new.sante, false) and est_presidence())) then
    raise exception 'Seule la direction du pôle nomme un autre référent.';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.prendre_demande(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) la prise est notée (prises_demande) pour pouvoir l'annuler dans les 10 minutes (annuler_prise)
-- (presidence_prendre, décision du président du 28/12) la présidence (président, vice-président) prend aussi une demande d'un pôle
-- dont elle n'est pas membre : elle en devient la référente et lit ses échanges, comme un référent. Jamais une demande confidentielle
-- (santé : la direction du pôle la confie), jamais sa propre demande, jamais celle qu'un autre suit déjà ; la prise est au journal.
declare d demandes; v_taches jsonb; v_presidence boolean := false;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null then raise exception 'Demande introuvable.'; end if;
  if not est_equipe_pole(d.pole_id) then
    if niveau_demande(p_demande) = 'aucun' then raise exception 'Demande introuvable.'; end if;
    if not est_presidence() then
      raise exception 'Cette demande est suivie par le pôle % : seule son équipe la prend (ou la présidence).%',
        coalesce((select nom from poles where id = d.pole_id), d.pole_id),
        case when est_gouvernement() or est_secretariat() or est_direction_bureau() then ' Vous pouvez la réorienter vers un autre service si elle n''est pas au bon pôle.' else '' end;
    end if;
    if coalesce(d.sante, false) then raise exception 'Une demande confidentielle est confiée par la direction du pôle.'; end if;
    if d.auteur_id = auth.uid() then raise exception 'C''est votre propre demande : l''équipe du pôle la suit.'; end if;
    v_presidence := true;
  end if;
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
  if v_presidence and d.referent_id is distinct from auth.uid() then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'prise_presidence', 'demandes', p_demande::text,
            jsonb_build_object('numero', d.numero, 'pole_id', d.pole_id, 'au_titre', 'présidence'));
  end if;
  update accompagnement a set responsable_id = coalesce(a.responsable_id, auth.uid()),
         echeance = coalesce(a.echeance, _bo_echeance_defaut(a.id))
   where a.demande_id = p_demande and a.etat in ('propose','si_besoin') and a.type <> 'relais';
  return prochaine_chose(p_demande);
end $function$;

CREATE OR REPLACE FUNCTION public.annuler_prise(p_demande uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) « Annuler » juste après « Je m'en occupe » : seulement par la même personne, dans les 10 minutes, et si rien n'a été
-- fait depuis (aucun point, aucun message, aucune tâche faite). La demande revient comme avant (référent, état, tâches).
-- (presidence_prendre) la présidence annule sa prise comme l'équipe du pôle ; l'annulation est aussi au journal
declare d demandes; p prises_demande; t jsonb; v_presidence boolean := false;
begin
  select * into d from demandes where id = p_demande for update;
  if d.id is null or niveau_demande(p_demande) = 'aucun' then raise exception 'Demande introuvable.'; end if;
  if not est_equipe_pole(d.pole_id) then
    if not est_presidence() then raise exception 'Seule la personne qui a pris la demande peut annuler sa prise.'; end if;
    v_presidence := true;
  end if;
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
  if v_presidence then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'prise_presidence_annulee', 'demandes', p_demande::text,
            jsonb_build_object('numero', d.numero, 'pole_id', d.pole_id, 'au_titre', 'présidence'));
  end if;
  return prochaine_chose(p_demande);
end $function$;

CREATE OR REPLACE FUNCTION public.attribuer_referent(p_demande uuid, p_referent uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d demandes;
begin
  select * into d from demandes where id = p_demande;
  -- (presidence_prendre) ou la présidence, pour une demande qu'elle suit elle-même (jamais une demande confidentielle)
  if d.id is null or not (dirige_le_pole(d.pole_id)
                          or (d.referent_id = auth.uid() and not coalesce(d.sante, false) and est_presidence())) then
    raise exception 'Réservé à la direction du pôle de la demande (responsable ou adjoint), ou à la présidence pour une demande qu''elle suit. Le bureau peut la réorienter vers un autre pôle.';
  end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if p_referent is not null and not exists (select 1 from pole_membres m where m.profil_id = p_referent
                                             and m.pole_id = d.pole_id and m.fonction <> 'jeune_releve') then
    raise exception 'Le référent doit être membre du pôle (responsable, adjoint ou chargé de mission).';
  end if;
  update demandes set referent_id = p_referent,
         statut = case when statut = 'nouvelle' and p_referent is not null then 'prise_en_charge' else statut end
   where id = p_demande;
  if est_gouvernement() or est_direction_bureau() or est_presidence() then
    insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
    values (auth.uid(), nom_affiche(auth.uid()), 'attribution_referent', 'demandes', p_demande::text,
            jsonb_build_object('numero', d.numero, 'pole_id', d.pole_id, 'au_titre', case when dirige_le_pole(d.pole_id) then 'direction du pôle' else 'présidence' end,
                               'soi_meme', p_referent = auth.uid()));
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.carnet_courrier(p_pole text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  -- (presidence_prendre) ou la présidence, pour le pôle d'une demande ouverte qu'elle suit (jamais une demande confidentielle)
  if not exists (select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = p_pole and m.fonction <> 'jeune_releve')
     and not (est_presidence() and exists (select 1 from demandes x where x.pole_id = p_pole and x.referent_id = auth.uid()
                                             and not coalesce(x.sante, false) and x.statut <> 'close')) then
    raise exception 'Le carnet est réservé à l’équipe du pôle.' using hint = 'dk_courrier_refuse';
  end if;
  return (select coalesce(jsonb_agg(x order by x->>'nom'), '[]'::jsonb) from (
    select jsonb_build_object('id', c.id, 'source', 'carnet', 'nom', c.nom, 'type', c.type, 'email', c.email, 'statut', c.statut) x
      from courrier_contacts c
     where (c.statut = 'valide' or (c.statut = 'propose' and c.propose_par = auth.uid()))
       and (c.pole_id is null or c.pole_id = p_pole)
       and (p_pole = 'solidarite' or not _courrier_type_sante(c.type))
    union all
    select jsonb_build_object('id', s.id, 'source', 'service', 'nom', s.nom, 'type', s.type, 'email', lower(s.email), 'statut', 'valide')
      from services_exterieurs s
     where s.actif and s.email is not null and _courrier_email_ok(s.email)
       and (p_pole = 'solidarite' or not (_courrier_type_sante(s.type) or s.pole_id = 'solidarite'))
       and not exists (select 1 from courrier_contacts c where c.email = lower(s.email) and c.statut <> 'ecarte')) z);
end $function$;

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
           'elle_doit', case when niv = 'complet' then compte->'elle_doit' else (compte->'elle_doit') - 'bloquee' end, 'nous_devons', compte->'nous_devons',
           -- (presidence_prendre) ce que la personne connectée peut faire de la demande : la prendre, la confier
           'peut_prendre', peut_prendre_demande(d.id),
           'peut_confier', coalesce(d.statut not in ('resolue','close') and (dirige_le_pole(d.pole_id)
                             or (d.referent_id = auth.uid() and not coalesce(d.sante, false) and est_presidence())), false));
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
                                      'bouton', pc->>'bouton', 'cible_id', pc->>'cible_id', 'echeance', pc->>'echeance',
                                      'peut_prendre', (pc->>'peut_prendre')::boolean, 'peut_confier', (pc->>'peut_confier')::boolean),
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

alter policy r_demandes on public.demandes using (((auteur_id = auth.uid()) OR (sante AND (_referent_en_poste(referent_id, pole_id, sante) OR dirige_le_pole(pole_id))) OR ((NOT COALESCE(sante, false)) AND (est_equipe_pole(pole_id) OR _referent_en_poste(referent_id, pole_id, sante))) OR ((NOT COALESCE(sante, false)) AND (pour_personne_id IS NOT NULL) AND est_referent_de(pour_personne_id))));

-- (vérification du 28/12) Fin de mandat : beaucoup de lectures disent seulement « referent_id = moi » (niveau_demande, fiche_demande,
-- chiffres, contact d'une personne…), ce qui était sûr tant que le référent était toujours membre du pôle. Quand la présidence
-- quitte son poste (passation, poste retiré, carte suspendue, sortie, décès, effacement), les demandes ouvertes qu'elle suivait hors
-- de ses pôles sont libérées tout de suite, comme quand on quitte un pôle (_liberer_dossiers) : sans référent, la direction du pôle
-- est prévenue, ses tâches du plan et ses tâches internes de ces demandes passent à la direction du pôle.
create or replace function public._presidence_fin_mandat()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare d demandes; prev text; qui text; resp uuid;
begin
  if new.fonction_bureau in ('president','vice_president') and new.statut is distinct from 'suspendue'
     and new.sortie_le is null and new.decede_le is null and new.efface_le is null then
    return null;
  end if;
  prev := current_setting('dk.systeme', true);
  perform set_config('dk.systeme', '1', true);
  qui := coalesce(nom_affiche(new.id), 'Un membre');
  for d in select x.* from demandes x where x.referent_id = new.id and x.statut not in ('resolue','close')
            and not exists (select 1 from pole_membres m where m.profil_id = new.id and m.pole_id = x.pole_id and m.fonction <> 'jeune_releve') loop
    resp := null;
    select m.profil_id into resp from pole_membres m
     where m.pole_id = d.pole_id and m.fonction in ('responsable','adjoint') and m.profil_id <> new.id and _profil_actif(m.profil_id)
     order by m.fonction = 'responsable' desc limit 1;
    update demandes set referent_id = null where id = d.id;
    update accompagnement set responsable_id = resp
     where demande_id = d.id and responsable_id = new.id and etat in ('propose','si_besoin','a_faire');
    update taches_internes set responsable_id = coalesce(resp, responsable_id), relances = 0, derniere_relance_le = null
     where demande_id = d.id and responsable_id = new.id and statut = 'a_faire';
    insert into demande_messages (demande_id, contenu, interne)
    values (d.id, qui || ' a quitté la présidence : ce dossier attend un nouveau référent.', true);
    if resp is not null then
      perform _notifier_equipe(array[resp], d, 'demande.referent', 'Un dossier attend un référent',
        'Dossier ' || coalesce(d.numero, '') || ' : ' || qui || ' a quitté la présidence.',
        'referent-libre:' || d.id, 1::smallint, coalesce(d.sante, false));
    end if;
  end loop;
  perform set_config('dk.systeme', coalesce(prev, '0'), true);
  return null;
end $function$;

revoke all on function public._presidence_fin_mandat() from public, anon, authenticated;
drop trigger if exists zz_presidence_fin_mandat on public.profils;
create trigger zz_presidence_fin_mandat after update on public.profils for each row
  when (old.fonction_bureau in ('president','vice_president')) execute function public._presidence_fin_mandat();

commit;
