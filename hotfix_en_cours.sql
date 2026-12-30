-- =====================================================================================================================
--  DIÉMÉ KUNDA : hotfix_en_cours.sql (30/12/2026) — correctif rapide « demandes » (lot hotfix-pieces, front branche hotfix-pieces).
--  À appliquer en production SEUL, sur la chaîne déjà en place (coffre_pieces, adresse_postale, referentiels, fix_trouver_proche,
--  fix_proche_2 à 5, carte_renouvellement, qui_fait_quoi, avenir_documents, tresorerie). Ne dépend d'aucun autre lot.
--  Idempotent (rejouable), begin/commit, gardes md5 : s'arrête sans rien toucher si une définition n'est pas celle attendue.
--  Retour : hotfix_en_cours.retour_arriere.sql. Essais : hotfix_en_cours_tests.sql.
--
--  1. envoyer_reponse : une vraie réponse de l'équipe (message parti, ou relu la nuit et programmé pour 8 h) fait passer la demande
--     de « nouvelle » ou « prise en charge » à « en cours ». Si personne ne la suit encore, la personne qui répond la suit (référente),
--     y compris quand c'est le responsable du pôle. Mêmes règles que prendre_demande et _demandes_referent_controle : membre du pôle
--     hors jeune relève ; demande confidentielle (santé) : direction du pôle seulement ; jamais sa propre demande ni une demande
--     terminée. Sinon, seul l'état change. La famille ne reçoit pas de notification en plus (le message est la nouvelle).
--     Avant : envoyer_reponse ne changeait ni l'état ni la personne qui suit ; seul l'ancien écran (appliquer_actions) le faisait.
--     Non fait ici (comme avant) : la prise n'est pas notée dans prises_demande (pas d'« Annuler » de 10 minutes) et les tâches
--     du plan ne sont pas attribuées ; « Je m'en occupe » reste le geste pour cela.
--  2. _piece_recue : la notification « Pièce reçue » mène à la fiche de la demande (/admin#demande/DOS-…), qui montre maintenant
--     les pièces et le coffre, au lieu de l'ancien écran « Mon pôle ». Mêmes destinataires, même texte, même clé.
--     Les notifications « Pièce reçue » déjà reçues sont redirigées de la même façon.
--  La règle d'ouverture du coffre NE CHANGE PAS (coffre_acces, coffre_ouvrir, r_demande_pieces non touchées).
-- =====================================================================================================================
begin;
set local lock_timeout = '5s';

do $garde$
declare r record; h text;
begin
  -- md5 acceptés : production (coffre_pieces 61449dde pour envoyer_reponse ; _piece_recue d'origine) et version de ce lot (rejeu)
  for r in select * from (values
      ('public.envoyer_reponse(uuid,text,text,uuid[],uuid)', array['c23f5e1b11c3335b846432154636515d', '8d0c1782f461f8de068226d5fce49c5a']),
      ('public._piece_recue()',                              array['7df135eb14df9106d5e5d46aff6dc19e', '689f330b9f478395732c0bcb47eba465']),
      -- non modifiées, mais ce lot compte sur leur comportement exact
      ('public._demandes_referent_controle()',               array['b106a4536dd36245fde86edd7cd2cd38']),
      ('public._notif_demande_maj()',                        array['597bb63faef01eb2eb641af15f336ffd']),
      ('public.notifier(uuid[],text,text,text,text,text,smallint,boolean)', array['e52212c66ad009ec9d9111d11eaa9bde']),
      ('public.dirige_le_pole(text)',                        array['53266605aa484797f228c6ab83e974ce']),
      ('public.marquer_demande_lue(uuid)',                   array['8aa5a79260c004aaa3bceb343b9f015f'])
    ) v(sig, acceptes) loop
    if to_regprocedure(r.sig) is null then raise exception 'hotfix_en_cours : % introuvable. Rien n''est appliqué.', r.sig; end if;
    h := md5(pg_get_functiondef(r.sig::regprocedure));
    if not (h = any (r.acceptes)) then
      raise exception 'hotfix_en_cours : % n''est pas la version attendue (md5 %). Rien n''est appliqué : relire avant d''appliquer.', r.sig, h;
    end if;
  end loop;
end $garde$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. envoyer_reponse
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.envoyer_reponse(p_demande uuid, p_texte text, p_modele text DEFAULT NULL::text, p_faire uuid[] DEFAULT '{}'::uuid[], p_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- (bo2) entre 21 h et 8 h (hors deuil et urgence), le message relu attend 8 h dans reponses_differees (règle L3)
-- (demandes_defauts) gardes : verrou par demande ; refus si un message part déjà à 8 h (dk_deja_programme, détail = son id) ;
-- refus du même texte, même auteur, depuis moins de 10 minutes, programmé ou non (dk_doublon) ; « je vous envoie » sans objet joint
-- refusé (dk_promesse). « En même temps » : seules les tâches qui ont un objet sont jointes (demande_message_objets) et passent à « envoyé ».
-- p_id : l'identifiant choisi par l'appareil. S'il existe déjà (message parti ou programmé, même demande, même auteur), on le rend
-- sans rien refaire : un « Réessayer » après une coupure réseau n'envoie jamais un second message. Un identifiant pris ailleurs : refusé.
-- (coffre_pieces) la nuit, mêmes gardes que le jour (_bo_garde_texte) : « carte Vitale », « préfecture »… ne sont plus refusés.
-- (hotfix_en_cours) une vraie réponse fait avancer la demande : « nouvelle » ou « prise en charge » passe à « en cours », et si
-- personne ne la suit encore, la personne qui répond (membre du pôle, responsable compris) la suit. Vaut aussi pour le message relu
-- la nuit, qui part à 8 h. La famille n'a pas de notification en plus : le message est la nouvelle.
declare d demandes; v uuid; part timestamptz; t text := btrim(coalesce(p_texte, '')); deja uuid; n_obj int; v_suit boolean; v_muette text;
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not _bo_equipe(p_demande) then raise exception 'Demande introuvable.'; end if;
  if p_texte is null or char_length(t) < 10 then raise exception 'Le message est vide.'; end if;
  if char_length(p_texte) > 4000 then raise exception 'Le message est trop long.'; end if;
  if p_texte ~ '\[[^\]]*\]' then raise exception 'Il reste un [à compléter] dans votre message.'; end if;
  perform _bo_garde_texte(p_texte);
  -- deux envois simultanés (double clic, deux onglets) passent l'un après l'autre : le second voit le premier
  perform pg_advisory_xact_lock(hashtextextended('envoyer_reponse:' || p_demande::text, 0));
  if p_id is not null then
    if exists (select 1 from demande_messages m where m.id = p_id and m.demande_id = p_demande and m.auteur_id = auth.uid())
       or exists (select 1 from reponses_differees r where r.id = p_id and r.demande_id = p_demande and r.auteur_id = auth.uid()) then
      return p_id;                                                   -- déjà enregistré : « Réessayer » ne double rien
    end if;
    if exists (select 1 from demande_messages m where m.id = p_id) or exists (select 1 from reponses_differees r where r.id = p_id) then
      raise exception 'Identifiant de message déjà utilisé.';
    end if;
  end if;
  -- (vérif. indépendante) un message de fin (clôture) ou un deuil / une urgence n'est jamais bloqué par un message programmé :
  -- à 8 h, le message programmé d'une demande terminée est retenu et seul le message de fin part (envoyer_reponses_differees)
  select r.id into deja from reponses_differees r where r.demande_id = p_demande and r.envoye_le is null and r.annule_le is null order by r.cree_le limit 1;
  if deja is not null and coalesce(p_modele, '') not in ('bo:cloture','bo:sans-nouvelles','bo:hors-champ')
     and not (_est_deuil(d) or coalesce(d.urgente, false)) then
    raise exception using message = 'Un message part déjà à 8 h pour cette demande. Modifiez-le dans « Messages », ou choisissez de ne pas l''envoyer, puis recommencez.',
                          hint = 'dk_deja_programme', detail = deja::text;
  end if;
  if exists (select 1 from demande_messages m where m.demande_id = p_demande and m.auteur_id = auth.uid() and not coalesce(m.interne, false)
               and md5(btrim(m.contenu)) = md5(t) and m.created_at > now() - interval '10 minutes')
     or exists (select 1 from reponses_differees r where r.demande_id = p_demande and r.auteur_id = auth.uid() and r.annule_le is null
               and md5(btrim(r.contenu)) = md5(t) and r.cree_le > now() - interval '10 minutes') then
    raise exception using message = 'Ce message vient déjà de partir : il n''est pas envoyé une seconde fois.', hint = 'dk_doublon';
  end if;
  select count(*) into n_obj from accompagnement a where a.id = any(coalesce(p_faire, '{}')) and a.demande_id = p_demande and a.etat = 'a_faire'
     and a.type in ('expliquer','orienter') and _bo_objet_tache(a) is not null;
  if n_obj = 0 and _bo_promet_objet(t) then
    raise exception using message = 'Vous écrivez « je vous envoie », mais rien n''est joint. Cochez le document à joindre, ou retirez la phrase.', hint = 'dk_promesse';
  end if;
  -- (hotfix_en_cours) mêmes règles que prendre_demande et _demandes_referent_controle : membre du pôle hors jeune relève ; une demande
  -- confidentielle (santé), seulement la direction du pôle ; jamais sa propre demande ni une demande terminée. Sinon, seul l'état change.
  if d.statut in ('nouvelle', 'prise_en_charge') or (d.referent_id is null and d.statut not in ('resolue', 'close')) then
    v_suit := d.referent_id is null and d.statut not in ('resolue', 'close') and d.auteur_id is distinct from auth.uid()
              and exists (select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = d.pole_id and m.fonction <> 'jeune_releve')
              and (not coalesce(d.sante, false) or dirige_le_pole(d.pole_id));
    v_muette := current_setting('dk.notif_famille_muette', true);
    perform set_config('dk.notif_famille_muette', '1', true);
    update demandes set statut = case when statut in ('nouvelle', 'prise_en_charge') then 'en_cours'::statut_demande else statut end,
                        referent_id = case when v_suit then auth.uid() else referent_id end
     where id = p_demande;
    perform set_config('dk.notif_famille_muette', coalesce(v_muette, ''), true);
  end if;
  if _bo_nuit(now()) and not (_est_deuil(d) or coalesce(d.urgente, false)) then
    -- les mêmes gardes que le message, tout de suite (rien ne doit être refusé à 8 h, quand personne ne relit)
    if _coffre_question_interdite(p_texte) then
      raise exception using message = 'Cette question ne se pose jamais : mot de passe ou code, religion, nationalité. Reformulez sans la poser.', hint = 'dk_message_interdit';
    end if;
    part := _bo2_huit_heures(now());
    insert into reponses_differees (id, demande_id, contenu, modele, faire, auteur_id, part_le)
    values (coalesce(p_id, gen_random_uuid()), p_demande, t, p_modele, coalesce(p_faire, '{}'), auth.uid(), part) returning id into v;
    perform _bo_joindre_objets(p_demande, null, v, p_faire);          -- l'objet attend avec le message ; la tâche passe à « envoyé » à 8 h
    perform _bo_noter(p_demande, 'message_envoye', 'differe:' || v, 'Message relu : il part à 8 h', false, v);
    return v;
  end if;
  insert into demande_messages (id, demande_id, contenu, interne) values (coalesce(p_id, gen_random_uuid()), p_demande, t, false) returning id into v;
  perform _bo_premiere_reponse(p_demande);
  perform _bo_joindre_objets(p_demande, v, null, p_faire);
  return v;
end $function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. _piece_recue (déclencheur zz_piece_recue sur demande_pieces, inchangé)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._piece_recue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x demande_pieces; y demande_pieces; d demandes; lib text;
begin
  begin
    if new.chemin is null or new.etat <> 'recue' then return null; end if;
    select * into x from demande_pieces
     where demande_id = new.demande_id and nature = new.nature and etat = 'demandee' and id <> new.id
     order by created_at, id limit 1 for update skip locked;
    if x.id is not null then
      update demande_pieces set etat = 'recue' where id = x.id;
      if new.libelle is null and x.libelle is not null then update demande_pieces set libelle = x.libelle where id = new.id; end if;
      update taches_famille set piece_id = new.id where piece_id = x.id and annulee_le is null;
    else
      select * into y from demande_pieces where demande_id = new.demande_id and nature = new.nature and etat = 'a_refaire'
         and id <> new.id order by created_at desc limit 1;
      if y.id is not null then
        update taches_famille set piece_id = new.id where piece_id = y.id and annulee_le is null;
        if new.libelle is null and y.libelle is not null then update demande_pieces set libelle = y.libelle where id = new.id; end if;
      end if;
    end if;
    select * into d from demandes where id = new.demande_id;
    if auth.uid() is not null and auth.uid() = any(_famille_demande(d.id)) and not traite_demande(d.id) then
      perform _famille_a_agi(d.id);
      lib := coalesce(new.libelle, x.libelle, y.libelle, case new.nature when 'cv' then 'CV' when 'lettre' then 'Lettre de motivation'
               when 'identite' then 'Pièce d’identité' when 'etat_civil' then 'Acte d’état civil' when 'justificatif' then 'Justificatif'
               when 'photo' then 'Photo' when 'courrier' then 'Courrier' else 'Pièce' end);
      -- (hotfix_en_cours) la notification mène à la fiche de la demande (#demande/DOS-…, qui montre maintenant les pièces), et non
      -- plus à l'ancien écran « Mon pôle ». Mêmes destinataires, même texte, même clé ; marquer_demande_lue la reconnaît.
      perform notifier(case when d.referent_id is not null then array[d.referent_id]
                            else destinataires_pole(d.pole_id, coalesce(d.sante, false)) end,
        'demande.piece_recue',
        case when d.sante then 'Une demande confidentielle a du nouveau' else coalesce(d.numero || ' · ', '') || 'Pièce reçue' end,
        case when d.sante then null else lib || ' · ' || left(d.objet, 100) end,
        case when d.numero is not null then '/admin#demande/' || d.numero
             when d.pole_id is null then '/admin#demandes/' || d.id else '/admin#pole/' || d.pole_id || '/' || d.id end,
        'piece:' || new.id || ':recue', 1::smallint, coalesce(d.sante, false));
    end if;
  exception when others then raise log '_piece_recue : %', sqlerrm;
  end;
  return null;
end $function$;

-- Les notifications « Pièce reçue » déjà reçues mènent aussi à la fiche (même adresse que celles créées désormais)
update notifications n set url = '/admin#demande/' || d.numero
  from demandes d
 where n.type = 'demande.piece_recue' and d.numero is not null
   and (n.url = '/admin#pole/' || d.pole_id || '/' || d.id or n.url = '/admin#demandes/' || d.id);

-- Contrôle : les deux définitions sont celles de ce lot ; droits d'exécution inchangés
do $controle$
begin
  if md5(pg_get_functiondef('public.envoyer_reponse(uuid,text,text,uuid[],uuid)'::regprocedure)) <> '8d0c1782f461f8de068226d5fce49c5a'
     or md5(pg_get_functiondef('public._piece_recue()'::regprocedure)) <> '689f330b9f478395732c0bcb47eba465' then
    raise exception 'hotfix_en_cours : définition inattendue après application. Rien n''est appliqué.';
  end if;
  if not has_function_privilege('authenticated', 'public.envoyer_reponse(uuid,text,text,uuid[],uuid)', 'execute')
     or has_function_privilege('anon', 'public.envoyer_reponse(uuid,text,text,uuid[],uuid)', 'execute') then
    raise exception 'hotfix_en_cours : droits d''exécution de envoyer_reponse inattendus. Rien n''est appliqué.';
  end if;
end $controle$;

commit;
