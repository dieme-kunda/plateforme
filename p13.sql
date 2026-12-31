-- =====================================================================================================================
--  DIÉMÉ KUNDA : paquet5_fermer_anon.sql (31/12/2026) — DERNIER fichier du paquet 5, après fromager_apres_fp6x.sql.
--  Les lots du paquet 5 créent des fonctions que Supabase ouvre par défaut à PUBLIC et à anon (droits par défaut du schéma
--  public). 37 deviennent exécutables par un visiteur. Ce fichier en ferme 34 : on retire EXECUTE à PUBLIC et à anon, et on
--  redonne explicitement EXECUTE à authenticated et service_role (ce qu'ils avaient déjà : rien ne change pour un compte).
--  On garde ouvertes à anon, parce que le site public en a besoin (vérifié dans le front et dans les règles RLS) :
--    _reunion_concerne(uuid,text)               règle r_evenements : l'agenda public est lu par un visiteur ;
--    _evenement_reserve(text,boolean,boolean)   règle r_evenements (idem) ;
--    compter_contenu(text,uuid,text)            lib/mesure.ts : compteur des fiches publiques (accordé à anon par communication).
--  Seuls les droits changent : aucune définition, aucune donnée. Rejouable. Garde : les 34 fonctions doivent exister avec ces
--  signatures (sinon rien n'est appliqué). Retour : paquet5_fermer_anon.retour_arriere.sql. Tests : paquet5_fermer_anon_tests.sql.
-- =====================================================================================================================
begin;
set local lock_timeout = '5s';
do $garde$
declare s text; manque text[] := '{}';
begin
  foreach s in array array[
    '_benev_horaire(timestamp with time zone,timestamp with time zone)',
    '_benev_organise(uuid)',
    '_benev_peut_tenir(uuid)',
    '_diffusion_reservee(evenements)',
    '_evenement_reserve_normal()',
    '_inscription_reunion_reservee()',
    '_lien_activite(text,boolean)',
    '_reunion_generale(text)',
    'acces_de_la_maison()',
    'affecter_benevole(uuid,uuid)',
    'ajouter_creneau_benevole(uuid,timestamp with time zone,timestamp with time zone,integer)',
    'annuler_accueil(uuid)',
    'annuler_nomination(uuid)',
    'apercu_accueil(uuid)',
    'apercu_nomination(uuid,text,fonction_pole)',
    'appliquer_roles_prevus(uuid[])',
    'benevoles_disponibles(uuid)',
    'candidats_nomination()',
    'designer_responsable_equipe(uuid,uuid)',
    'enregistrer_poste_benevole(uuid,uuid,text,text,text,uuid,boolean)',
    'evenements_a_staffer()',
    'heures_a_valider()',
    'liste_du_jour_benevoles(uuid)',
    'mes_creneaux()',
    'modifier_places_creneau(uuid,integer)',
    'nommer_au_pole_confirme(uuid,text,fonction_pole)',
    'nouveaux_a_accueillir()',
    'planning_benevoles(uuid)',
    'prendre_creneau(uuid)',
    'quitter_creneau(uuid)',
    'retirer_affectation(uuid,uuid)',
    'supprimer_creneau_benevole(uuid)',
    'tuiles_secretariat()',
    'unaccent_simple(text)'] loop
    if to_regprocedure('public.' || s) is null then manque := manque || s; end if;
  end loop;
  if cardinality(manque) > 0 then
    raise exception 'paquet5_fermer_anon : fonction(s) absente(s) : % — le paquet 5 n''est pas complet, rien n''est appliqué.', array_to_string(manque, ', ');
  end if;
end $garde$;

revoke execute on function public._benev_horaire(timestamp with time zone,timestamp with time zone) from public, anon;  -- outil interne, appelé seulement par des fonctions SECURITY DEFINER ou par un déclencheur (aucun appel du front)
revoke execute on function public._benev_organise(uuid) from public, anon;  -- outil interne, appelé seulement par des fonctions SECURITY DEFINER ou par un déclencheur (aucun appel du front)
revoke execute on function public._benev_peut_tenir(uuid) from public, anon;  -- outil interne, appelé seulement par des fonctions SECURITY DEFINER ou par un déclencheur (aucun appel du front)
revoke execute on function public._diffusion_reservee(evenements) from public, anon;  -- outil interne, appelé seulement par des fonctions SECURITY DEFINER ou par un déclencheur (aucun appel du front)
revoke execute on function public._evenement_reserve_normal() from public, anon;  -- fonction de déclencheur (le droit EXECUTE n'est pas vérifié à l'exécution d'un déclencheur)
revoke execute on function public._inscription_reunion_reservee() from public, anon;  -- fonction de déclencheur (le droit EXECUTE n'est pas vérifié à l'exécution d'un déclencheur)
revoke execute on function public._lien_activite(text,boolean) from public, anon;  -- outil interne, appelé seulement par des fonctions SECURITY DEFINER ou par un déclencheur (aucun appel du front)
revoke execute on function public._reunion_generale(text) from public, anon;  -- outil interne, appelé seulement par des fonctions SECURITY DEFINER ou par un déclencheur (aucun appel du front)
revoke execute on function public.acces_de_la_maison() from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.affecter_benevole(uuid,uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.ajouter_creneau_benevole(uuid,timestamp with time zone,timestamp with time zone,integer) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.annuler_accueil(uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.annuler_nomination(uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.apercu_accueil(uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.apercu_nomination(uuid,text,fonction_pole) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.appliquer_roles_prevus(uuid[]) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.benevoles_disponibles(uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.candidats_nomination() from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.designer_responsable_equipe(uuid,uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.enregistrer_poste_benevole(uuid,uuid,text,text,text,uuid,boolean) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.evenements_a_staffer() from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.heures_a_valider() from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.liste_du_jour_benevoles(uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.mes_creneaux() from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.modifier_places_creneau(uuid,integer) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.nommer_au_pole_confirme(uuid,text,fonction_pole) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.nouveaux_a_accueillir() from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.planning_benevoles(uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.prendre_creneau(uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.quitter_creneau(uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.retirer_affectation(uuid,uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.supprimer_creneau_benevole(uuid) from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.tuiles_secretariat() from public, anon;  -- appelée seulement par des écrans connectés (espace membre, back-office) ; refuse déjà un visiteur
revoke execute on function public.unaccent_simple(text) from public, anon;  -- outil interne, appelé seulement par des fonctions SECURITY DEFINER ou par un déclencheur (aucun appel du front)

grant execute on function public._benev_horaire(timestamp with time zone,timestamp with time zone) to authenticated, service_role;
grant execute on function public._benev_organise(uuid) to authenticated, service_role;
grant execute on function public._benev_peut_tenir(uuid) to authenticated, service_role;
grant execute on function public._diffusion_reservee(evenements) to authenticated, service_role;
grant execute on function public._evenement_reserve_normal() to authenticated, service_role;
grant execute on function public._inscription_reunion_reservee() to authenticated, service_role;
grant execute on function public._lien_activite(text,boolean) to authenticated, service_role;
grant execute on function public._reunion_generale(text) to authenticated, service_role;
grant execute on function public.acces_de_la_maison() to authenticated, service_role;
grant execute on function public.affecter_benevole(uuid,uuid) to authenticated, service_role;
grant execute on function public.ajouter_creneau_benevole(uuid,timestamp with time zone,timestamp with time zone,integer) to authenticated, service_role;
grant execute on function public.annuler_accueil(uuid) to authenticated, service_role;
grant execute on function public.annuler_nomination(uuid) to authenticated, service_role;
grant execute on function public.apercu_accueil(uuid) to authenticated, service_role;
grant execute on function public.apercu_nomination(uuid,text,fonction_pole) to authenticated, service_role;
grant execute on function public.appliquer_roles_prevus(uuid[]) to authenticated, service_role;
grant execute on function public.benevoles_disponibles(uuid) to authenticated, service_role;
grant execute on function public.candidats_nomination() to authenticated, service_role;
grant execute on function public.designer_responsable_equipe(uuid,uuid) to authenticated, service_role;
grant execute on function public.enregistrer_poste_benevole(uuid,uuid,text,text,text,uuid,boolean) to authenticated, service_role;
grant execute on function public.evenements_a_staffer() to authenticated, service_role;
grant execute on function public.heures_a_valider() to authenticated, service_role;
grant execute on function public.liste_du_jour_benevoles(uuid) to authenticated, service_role;
grant execute on function public.mes_creneaux() to authenticated, service_role;
grant execute on function public.modifier_places_creneau(uuid,integer) to authenticated, service_role;
grant execute on function public.nommer_au_pole_confirme(uuid,text,fonction_pole) to authenticated, service_role;
grant execute on function public.nouveaux_a_accueillir() to authenticated, service_role;
grant execute on function public.planning_benevoles(uuid) to authenticated, service_role;
grant execute on function public.prendre_creneau(uuid) to authenticated, service_role;
grant execute on function public.quitter_creneau(uuid) to authenticated, service_role;
grant execute on function public.retirer_affectation(uuid,uuid) to authenticated, service_role;
grant execute on function public.supprimer_creneau_benevole(uuid) to authenticated, service_role;
grant execute on function public.tuiles_secretariat() to authenticated, service_role;
grant execute on function public.unaccent_simple(text) to authenticated, service_role;

do $$ declare n int; begin
  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.oid::regprocedure::text = any(array['_benev_horaire(timestamp with time zone,timestamp with time zone)','_benev_organise(uuid)','_benev_peut_tenir(uuid)','_diffusion_reservee(evenements)','_evenement_reserve_normal()','_inscription_reunion_reservee()','_lien_activite(text,boolean)','_reunion_generale(text)','acces_de_la_maison()','affecter_benevole(uuid,uuid)','ajouter_creneau_benevole(uuid,timestamp with time zone,timestamp with time zone,integer)','annuler_accueil(uuid)','annuler_nomination(uuid)','apercu_accueil(uuid)','apercu_nomination(uuid,text,fonction_pole)','appliquer_roles_prevus(uuid[])','benevoles_disponibles(uuid)','candidats_nomination()','designer_responsable_equipe(uuid,uuid)','enregistrer_poste_benevole(uuid,uuid,text,text,text,uuid,boolean)','evenements_a_staffer()','heures_a_valider()','liste_du_jour_benevoles(uuid)','mes_creneaux()','modifier_places_creneau(uuid,integer)','nommer_au_pole_confirme(uuid,text,fonction_pole)','nouveaux_a_accueillir()','planning_benevoles(uuid)','prendre_creneau(uuid)','quitter_creneau(uuid)','retirer_affectation(uuid,uuid)','supprimer_creneau_benevole(uuid)','tuiles_secretariat()','unaccent_simple(text)'])
    and has_function_privilege('anon', p.oid, 'EXECUTE');
  if n > 0 then raise exception 'paquet5_fermer_anon : % fonction(s) encore ouvertes à anon : rien n''est appliqué.', n; end if;
  raise notice 'paquet5_fermer_anon : 34 fonctions fermées aux visiteurs ; restent ouvertes (voulu) : _reunion_concerne, _evenement_reserve, compter_contenu.';
end $$;
commit;
