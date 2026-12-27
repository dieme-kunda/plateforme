-- =====================================================================
--  DIÉMÉ KUNDA : fiches d'aide (guides), pièces jointes et formulaire de demande
--  Fichier : backoffice_fiches.sql  (PROPOSITION, NON APPLIQUÉE)
--  Sources : /home/claude/acteurs/V4-audit-fiches.md (§1, §4, §5.2, §7 « Base »)
--            /home/claude/acteurs/V5-adherents-manques.md (§5 « écarts aux règles », manque n° 7)
--  État de départ lu EN BASE le 27/12/2026 (lecture seule) : 49 guides (40 actifs, 9 « Autre chose »
--  inactifs), 48 fiches d'équipe (guides_equipe), colonnes guides : cle, service_id, motif, intro,
--  questions jsonb, ordre, actif. Contrat front : BACKOFFICE_CONTRAT.md, § « Guides ».
--
--  Rejouable : chaque section est une transaction ; chaque modification est idempotente
--  (retirer une question absente ne fait rien, un remplacement de texte ne retrouve plus son motif).
--  Les textes qu'un pôle aurait réécrits depuis l'écran « Guides » ne sont touchés que si la phrase
--  visée est encore présente.
--
--  Sections :
--    0. Outils de session (pg_temp) : retirer / modifier / ajouter une question
--    1. Colonnes : guides.pieces, guides.pieces_types, guides.accord ; demandes.accord_sante_le
--    2. Vocabulaire : « accompagnant » (pas « bénévole ») ; « fromager » (jamais « arbre »)
--    3. Questions en doublon ou déjà connues ; conditions d'affichage ; pré-remplissage
--    4. Santé : accord explicite avant les questions ; pas de détail médical ; handicap reformulé
--    5. Aucune question de nationalité (Fonder un foyer, Papiers sénégalais) ; description Démarches
--    6. Tarifs non écrits en dur (Adhésion), guides et fiches d'équipe
--    7. Pièces jointes : mode et types par motif (tableau §4 de l'audit)
--    8. Nouveau motif « École de mon enfant » (Éducation)
--    9. Fiches d'équipe : « à garder pour soi », code d'accès
--   10. Demande refusée : message exact au lieu de « carte active et charte signée » (i_demandes)
--   11. demander_piece : jamais RIB, IBAN, sécurité sociale, casier, document médical
--   12. « Est-ce urgent ? » seulement pour certains motifs (guides.urgence), décision du président du 27/12
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Outils de session (disparaissent à la fin de la connexion, rien n'est créé dans public)
-- ---------------------------------------------------------------------
begin;
create or replace function pg_temp.q_sans(q jsonb, ids text[]) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(e order by o), '[]'::jsonb)
    from jsonb_array_elements(coalesce(q, '[]'::jsonb)) with ordinality t(e, o)
   where not coalesce(e->>'id' = any(ids), false);
$$;
create or replace function pg_temp.q_maj(q jsonb, qid text, patch jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(case when e->>'id' = qid then e || patch else e end order by o), '[]'::jsonb)
    from jsonb_array_elements(coalesce(q, '[]'::jsonb)) with ordinality t(e, o);
$$;
-- ajoute la question si son id est absent ; p_pos = position (1 = en tête), null = à la fin
create or replace function pg_temp.q_ajout(q jsonb, elem jsonb, p_pos int default null) returns jsonb
language sql immutable as $$
  select case
    when exists (select 1 from jsonb_array_elements(coalesce(q, '[]'::jsonb)) e where e->>'id' = elem->>'id') then q
    when p_pos is null then coalesce(q, '[]'::jsonb) || jsonb_build_array(elem)
    else (select coalesce(jsonb_agg(x order by k), '[]'::jsonb) from (
            select e as x, case when o < p_pos then o else o + 1 end as k
              from jsonb_array_elements(coalesce(q, '[]'::jsonb)) with ordinality t(e, o)
            union all select elem, p_pos) z)
  end;
$$;
-- remplacements de texte sur une valeur jsonb (sans toucher aux clés)
create or replace function pg_temp.j_remplacer(j jsonb, de text, vers text) returns jsonb
language sql immutable as $$ select replace(j::text, de, vers)::jsonb $$;
commit;

-- ---------------------------------------------------------------------
-- 1. Colonnes de pilotage
-- ---------------------------------------------------------------------
begin;
-- Mode des pièces jointes côté famille, par motif (lu par le front : Pieces.tsx et formulaire) :
--   'aucune'      : aucune pièce attendue : pas de zone, pas de lien, pas de suggestion côté équipe
--                   (le pôle peut encore, exceptionnellement, « Demander une pièce »)
--   'sur_demande' : rien côté famille tant que le pôle n'a pas fait « Demander une pièce » (défaut)
--   'proposee'    : un simple lien « Joindre un document » dans le suivi (zone repliée)
--   'au_depot'    : bouton visible dès le formulaire : la pièce fait partie de la demande
-- Dans tous les modes : si une pièce est demandée par le pôle, seule la zone « La maison vous demande » s'affiche.
alter table guides add column if not exists pieces text not null default 'sur_demande';
alter table guides drop constraint if exists guides_pieces_check;
alter table guides add constraint guides_pieces_check check (pieces in ('aucune','sur_demande','proposee','au_depot'));
-- Types proposés quand le dépôt est ouvert (valeurs de demande_pieces.nature, jamais identite ni etat_civil en libre-service)
alter table guides add column if not exists pieces_types text[] not null default '{}';
alter table guides drop constraint if exists guides_pieces_types_check;
alter table guides add constraint guides_pieces_types_check
  check (pieces_types <@ array['cv','lettre','justificatif','photo','courrier','autre']::text[]);
-- Texte de l'accord à faire cocher AVANT d'afficher les questions (null = pas d'accord demandé)
alter table guides add column if not exists accord text;
alter table guides drop constraint if exists guides_accord_check;
alter table guides add constraint guides_accord_check check (accord is null or char_length(accord) between 20 and 400);

-- Date de l'accord santé donné par la famille au dépôt (figée ensuite, comme objet et description)
alter table demandes add column if not exists accord_sante_le timestamptz;
create or replace function _demandes_accord_fige() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then new.accord_sante_le := old.accord_sante_le; end if;
  return new;
end $$;
revoke all on function _demandes_accord_fige() from public, anon, authenticated;
drop trigger if exists demandes_t_accord on demandes;
create trigger demandes_t_accord before update on demandes for each row execute function _demandes_accord_fige();
commit;

-- ---------------------------------------------------------------------
-- 2. Vocabulaire
--    Décision du 26/12 : les personnes auprès des familles sont « les accompagnants ». Les « bénévoles »
--    restent l'équipe des événements (« Bénévoles le jour J », organisation d'une fête : inchangés).
--    Règle de la maison : « fromager », jamais « arbre ».
-- ---------------------------------------------------------------------
begin;
update guides set intro = replace(replace(replace(replace(intro,
         'Un bénévole', 'Un accompagnant'), 'un bénévole', 'un accompagnant'),
         'le bénévole', 'l’accompagnant'), 'Le bénévole', 'L’accompagnant')
 where intro ~ '[Bb]énévole';

update guides_equipe set
  a_savoir = replace(replace(replace(replace(replace(replace(a_savoir,
               'Un bénévole', 'Un accompagnant'), 'un bénévole', 'un accompagnant'),
               'Le rôle du bénévole', 'Le rôle de l’accompagnant'), 'Le bénévole', 'L’accompagnant'),
               'le bénévole', 'l’accompagnant'), 'Les bénévoles ne font pas', 'Les accompagnants ne font pas'),
  questions_a_poser = pg_temp.j_remplacer(pg_temp.j_remplacer(questions_a_poser, 'Un bénévole', 'Un accompagnant'), 'un bénévole', 'un accompagnant'),
  reponses_types    = pg_temp.j_remplacer(pg_temp.j_remplacer(pg_temp.j_remplacer(reponses_types,
                        'Un bénévole', 'Un accompagnant'), 'un bénévole', 'un accompagnant'), 'le bénévole', 'l’accompagnant'),
  vigilance = replace(replace(replace(vigilance, 'Un bénévole', 'Un accompagnant'), 'un bénévole', 'un accompagnant'),
                      'Les bénévoles ne font pas', 'Les accompagnants ne font pas')
 where cle not like 'famille:%'
   and (a_savoir ~ '[Bb]énévole' or questions_a_poser::text ~ '[Bb]énévole' or reponses_types::text ~ '[Bb]énévole'
        or coalesce(vigilance, '') ~ '[Bb]énévole');
-- famille:* : seule la formule de rappel change ; « bénévoles » (organisation de la fête) reste
update guides_equipe set reponses_types = pg_temp.j_remplacer(pg_temp.j_remplacer(reponses_types,
         'Un bénévole', 'Un accompagnant'), 'un bénévole', 'un accompagnant')
 where cle like 'famille:%' and reponses_types::text ~ '[Uu]n bénévole';

-- fromager (guide « Histoire de ma famille » et sa fiche d'équipe)
update guides set intro = replace(replace(intro, 'compléter l’arbre généalogique', 'compléter le fromager de la famille'),
                                  'l’arbre généalogique', 'le fromager de la famille'),
                  questions = pg_temp.j_remplacer(questions, 'Compléter l’arbre familial', 'Compléter le fromager de la famille')
 where intro ~ 'arbre' or questions::text ~ 'arbre familial';
update guides_equipe set
  a_savoir = replace(replace(replace(a_savoir, 'un **arbre familial**', 'un **fromager de la famille**'),
               'par l’arbre familial de la plateforme', 'par le fromager de la famille sur la plateforme'),
               'l’arbre familial', 'le fromager de la famille'),
  questions_a_poser = pg_temp.j_remplacer(questions_a_poser, 'l’aide pour l’arbre sur la plateforme', 'l’aide pour le fromager sur la plateforme'),
  reponses_types = pg_temp.j_remplacer(pg_temp.j_remplacer(reponses_types,
                     'par l’arbre familial de la plateforme', 'par le fromager de la famille sur la plateforme'),
                     'l’arbre familial', 'le fromager de la famille'),
  orientations = pg_temp.j_remplacer(orientations, 'l’arbre familial', 'le fromager de la famille')
 where concat_ws(' ', a_savoir, questions_a_poser::text, reponses_types::text, orientations::text) ~ 'arbre';
commit;

-- ---------------------------------------------------------------------
-- 3. Questions en doublon ou déjà connues
--    Le formulaire (app/espace) pose déjà : « Pour qui ? », « Est-ce urgent ? », « Comment vous joindre ? »,
--    et, pour l'emploi, le bloc recherche (type, métier ou domaine, ville, dates, CV, lettre, aide CV).
--    Attributs ajoutés aux questions (ignorés sans dommage par le front actuel) :
--      "prerempli": "<clé>"   la valeur est connue (profil, fiche du proche, foyer) : le front la montre
--                              dans « Nous savons déjà » et ne pose la question que si elle est inconnue.
--      "si": {"id": "<question>", "contient": ["…", "…"]}   question posée seulement si la réponse à
--                              <question> contient l'un des textes (sans tenir compte des majuscules).
-- ---------------------------------------------------------------------
begin;
-- « Pour qui ? » / « Qui ? » : le parcours le demande (voir le contrat : « Pour qui ? » doit inclure les enfants
-- et « un autre proche » pour Démarches, Santé, Jeunesse, Culture).
update guides set questions = pg_temp.q_sans(questions, array['pour_qui'])
 where cle in ('demarches:papiers','demarches:papiers_senegalais','sante:besoin-de-presence');
update guides set questions = pg_temp.q_sans(questions, array['qui']) where cle in ('sante:hospitalisation','sante:maladie');
update guides set questions = pg_temp.q_sans(questions, array['public']) where cle = 'jeunesse:cours-du-soir';
update guides set questions = pg_temp.q_sans(questions, array['parent']) where cle = 'jeunesse:orientation';
-- urgence : déjà demandée par le formulaire
update guides set questions = pg_temp.q_sans(questions, array['urgence']) where cle = 'demarches:banque';
update guides set questions = pg_temp.q_sans(questions, array['urgent']) where cle like '%:autre-chose';
update guides set intro = intro || ' En cas d’urgence vitale, appelez le 15 ou le 112.'
 where cle = 'sante:autre-chose' and intro not like '%15 ou le 112%';
-- mode de contact : déjà demandé par le formulaire
update guides set questions = pg_temp.q_sans(questions, array['reponse']) where cle = 'adhesion:une-question';
-- photo du courrier : remplacée par la pièce proposée dès le dépôt (section 7)
update guides set questions = pg_temp.q_sans(questions, array['photo']) where cle = 'demarches:courrier-a-comprendre';
-- arbre : connu par la plateforme (fiche famille)
update guides set questions = pg_temp.q_sans(questions, array['arbre']) where cle = 'culture:histoire-de-ma-famille';
-- Emploi : le bloc recherche pose déjà niveau/type, dates, domaine, CV, lettre, aide CV ; l'âge est connu
update guides set questions = pg_temp.q_sans(questions, array['niveau','duree','domaine','cv']) where cle = 'emploi:trouver-un-stage';
update guides set questions = pg_temp.q_ajout(pg_temp.q_sans(questions, array['age','recherche','aide','domaine','situation']),
         '{"id": "france_travail", "type": "oui_non", "label": "Êtes-vous inscrit à France Travail ?", "options": []}'::jsonb)
 where cle = 'emploi:trouver-un-emploi';
-- Deuil : garder très simple ; le lieu et le contrat se voient à l'appel (la fiche d'équipe les liste)
update guides set questions = pg_temp.q_sans(questions, array['lieu','contrat']) where cle = 'sante:deuil';
-- Sorties : « Accompagner une sortie » a son propre écran (Accompagner des sorties)
update guides set questions = pg_temp.q_maj(questions, 'role', '{"options": ["Inscrire un jeune", "Proposer une idée"]}'::jsonb)
 where cle = 'jeunesse:sorties';
-- CAF : libellé différent de « De quoi s'agit-il ? » du formulaire
update guides set questions = pg_temp.q_maj(questions, 'besoin', '{"label": "Votre question CAF porte sur…"}'::jsonb)
 where cle = 'demarches:caf';
-- Adhésion : ce que l'espace affiche déjà ou ce qui est impossible sans carte
update guides set questions = pg_temp.q_maj(questions, 'besoin',
         '{"options": ["Renouveler ma carte", "Je ne retrouve pas ma carte", "Autre question sur ma carte"]}'::jsonb)
 where cle = 'adhesion:ma-carte';
update guides set questions = pg_temp.q_maj(questions, 'besoin',
         '{"options": ["Commencer à cotiser", "Connaître le montant", "Changer ou arrêter ma cotisation"]}'::jsonb)
 where cle = 'adhesion:ma-cotisation';
update guides set questions = pg_temp.q_maj(questions, 'qui',
         '{"aide": "Vous pouvez aussi payer directement depuis « Payer pour un proche » dans votre espace."}'::jsonb)
 where cle = 'adhesion:payer-pour-un-parent';

-- Déjà connues : pré-remplissage
update guides set questions = pg_temp.q_maj(pg_temp.q_maj(questions, 'situation', '{"prerempli": "activite"}'),
                                            'annee_naissance', '{"prerempli": "annee_naissance"}') where cle = 'demarches:retraite';
update guides set questions = pg_temp.q_maj(pg_temp.q_maj(questions, 'statut', '{"prerempli": "logement"}'),
                                            'departement', '{"prerempli": "departement"}') where cle = 'demarches:logement';
update guides set questions = pg_temp.q_maj(questions, 'objectif', '{"prerempli": "metier"}') where cle = 'emploi:faire-mon-cv';
update guides set questions = pg_temp.q_maj(questions, 'classe', '{"prerempli": "classe"}')
 where cle in ('jeunesse:orientation','jeunesse:aide-aux-devoirs');
update guides set questions = pg_temp.q_maj(questions, 'niveau', '{"prerempli": "classe"}') where cle = 'jeunesse:cours-du-soir';
update guides set questions = pg_temp.q_maj(pg_temp.q_maj(questions, 'age', '{"prerempli": "age"}'),
                                            'ville', '{"prerempli": "ville"}') where cle = 'jeunesse:sorties';
update guides set questions = pg_temp.q_maj(questions, 'premier', '{"prerempli": "enfants_du_foyer"}') where cle = 'famille:naissance';
update guides set questions = pg_temp.q_maj(questions, 'lieu', '{"prerempli": "ville"}') where cle = 'famille:bapteme';
update guides set questions = pg_temp.q_maj(pg_temp.q_maj(questions, 'pour_qui', '{"prerempli": "pour_qui"}'),
                                            'variante', '{"prerempli": "village"}') where cle = 'culture:apprendre-le-joola';
update guides set questions = pg_temp.q_maj(questions, 'village', '{"prerempli": "village"}')
 where cle in ('culture:histoire-de-ma-famille','village:sejour-au-pays');
update guides set questions = pg_temp.q_maj(pg_temp.q_maj(questions, 'langue', '{"prerempli": "langue"}'),
                                            'ville', '{"prerempli": "ville"}') where cle = 'sante:besoin-de-presence';
update guides set questions = pg_temp.q_maj(pg_temp.q_maj(questions, 'ville', '{"prerempli": "ville"}'),
                                            'nouvelles', '{"prerempli": "proche_suivi"}') where cle = 'sante:visite-a-un-parent';
update guides set questions = pg_temp.q_maj(questions, 'formule', '{"prerempli": "formule"}') where cle = 'adhesion:ma-cotisation';

-- Conditions d'affichage
update guides set questions = pg_temp.q_maj(pg_temp.q_maj(questions,
         'bailleur', '{"si": {"id": "statut", "contient": ["Locataire"]}}'),
         'loyer', '{"si": {"id": "besoin", "contient": ["APL", "impayés"]}}') where cle = 'demarches:logement';
update guides set questions = pg_temp.q_maj(questions, 'delai', '{"si": {"id": "sujet", "contient": ["avis", "relance", "réclamée"]}}')
 where cle = 'demarches:impots';
update guides set questions = pg_temp.q_maj(questions, 'refus_ecrit', '{"si": {"id": "besoin", "contient": ["refuse"]}}')
 where cle = 'demarches:banque';
update guides set questions = pg_temp.q_maj(pg_temp.q_maj(questions,
         'date_sinistre', '{"si": {"id": "besoin", "contient": ["sinistre"]}}'),
         'complementaire', '{"si": {"id": "type", "contient": ["Mutuelle"]}}') where cle = 'demarches:assurance';
update guides set questions = pg_temp.q_maj(questions, 'caf', '{"si": {"id": "besoin", "contient": ["CAF"]}}') where cle = 'famille:naissance';
update guides set questions = pg_temp.q_maj(questions, 'mutuelle', '{"si": {"id": "besoin", "contient": ["frais", "Démarches"]}}')
 where cle = 'sante:hospitalisation';
update guides set questions = pg_temp.q_maj(pg_temp.q_maj(questions,
         'couverture', '{"si": {"id": "besoin", "contient": ["Remboursements"]}}'),
         'ameli', '{"si": {"id": "besoin", "contient": ["Remboursements"]}}') where cle = 'sante:maladie';
commit;

-- ---------------------------------------------------------------------
-- 4. Santé : accord explicite avant les questions ; pas de détail médical ; handicap reformulé
--    Le front affiche guides.accord comme une case NON cochée ; tant qu'elle ne l'est pas, les questions
--    restent masquées ; à l'envoi, il écrit demandes.accord_sante_le = now().
-- ---------------------------------------------------------------------
begin;
update guides set accord = 'J’accepte que les personnes du pôle Solidarité qui suivent ma demande lisent mes réponses. Je ne donne aucun détail médical (maladie, traitement, diagnostic).'
 where service_id = 'sante' and accord is distinct from 'J’accepte que les personnes du pôle Solidarité qui suivent ma demande lisent mes réponses. Je ne donne aucun détail médical (maladie, traitement, diagnostic).';
-- Maladie : l'option handicap ne doit pas inviter au détail
update guides set questions = pg_temp.j_remplacer(questions, '"Démarches handicap / longue durée"',
                                                  '"Démarches MDPH ou longue durée (sans détail sur la maladie)"')
 where cle = 'sante:maladie';
-- Besoin de présence : le besoin pratique, jamais la raison
update guides set questions = pg_temp.q_ajout(questions,
         '{"id": "sortir", "type": "choix", "label": "La personne peut-elle sortir de chez elle ?", "options": ["Seule", "Avec de l’aide", "Non"], "aide": "Seulement le besoin pratique : inutile d’en dire la raison."}'::jsonb)
 where cle = 'sante:besoin-de-presence';
-- Exemple neutre pour les champs texte des guides santé (le champ « Précisions » du formulaire est côté front)
update guides set questions = pg_temp.q_maj(questions, 'besoin', '{"aide": "Dites ce dont vous avez besoin concrètement, sans détail médical."}')
 where cle = 'sante:autre-chose';
-- CAF : pas de mot « handicap » dans une question hors Solidarité
update guides set questions = pg_temp.j_remplacer(questions, '"Aide pour un enfant handicapé ou un parent âgé"',
                                                  '"Aide pour un enfant ou un parent qui a besoin d’aide au quotidien"')
 where cle = 'demarches:caf';
commit;

-- ---------------------------------------------------------------------
-- 5. Aucune question de nationalité
--    Vérifié en base le 27/12 : seules « Nationalités du couple » (Fonder un foyer) et « Avez-vous déjà un
--    papier sénégalais ? » (Papiers sénégalais) touchaient à la nationalité de la personne. Les options
--    « Certificat de nationalité », « Double nationalité » du guide Papiers sénégalais sont des papiers ou
--    démarches qu'on demande, pas des questions sur la personne : gardées.
-- ---------------------------------------------------------------------
begin;
update guides set questions = pg_temp.q_sans(questions, array['nationalites']) where cle = 'famille:fonder_un_foyer';
update guides set questions = pg_temp.q_maj(questions, 'deja',
         '{"label": "Est-ce une première demande ?", "options": ["Première demande", "Renouvellement : ancien papier encore valable", "Renouvellement : papier périmé", "Je ne sais pas"]}'::jsonb)
 where cle = 'demarches:papiers_senegalais';
update services set description = 'Papiers français et sénégalais, état civil, biens au pays, retraite, banque, courrier'
 where id = 'demarches' and description ~ 'nationalit';
commit;

-- ---------------------------------------------------------------------
-- 6. Tarifs non écrits en dur (ils se règlent dans Réglages > Tarifs ; l'espace les affiche)
-- ---------------------------------------------------------------------
begin;
update guides set intro = replace(intro, 'La carte (30 € par an) est nécessaire', 'La carte annuelle est nécessaire')
 where cle = 'adhesion:ma-carte';
-- Les options « paiement en ligne » ne changent pas : la fiche d'équipe dit de ne pas l'annoncer tant que
-- HelloAsso n'est pas ouvert (décision du bureau, hors de ce fichier).
update guides set questions = pg_temp.j_remplacer(pg_temp.j_remplacer(pg_temp.j_remplacer(questions,
         '"30 € par mois"', '"Tarif normal"'), '"10 € par mois (senior)"', '"Tarif senior"'),
         '"Sa carte annuelle (30 €)"', '"Sa carte annuelle"')
 where service_id = 'adhesion';
update guides set intro = replace(intro, 'l’obtenir, la renouveler, la retrouver ?', 'la renouveler, la retrouver, une question ?')
 where cle = 'adhesion:ma-carte';
update guides_equipe set
  a_savoir = replace(replace(replace(replace(a_savoir,
               '30 € par an', 'tarif annuel fixé par le bureau (Réglages)'),
               '30 € par mois', 'tarif mensuel fixé par le bureau'),
               '10 € par mois pour les seniors', 'tarif réduit pour les seniors'),
               '10 € par mois pour un senior', 'tarif réduit pour un senior'),
  reponses_types = pg_temp.j_remplacer(pg_temp.j_remplacer(pg_temp.j_remplacer(pg_temp.j_remplacer(pg_temp.j_remplacer(reponses_types,
               'coûte 30 € par an', 'se paie une fois par an'),
               '(30 € par an)', '(une fois par an)'),
               '30 € par mois, ou 10 € par mois pour les seniors', 'au tarif mensuel normal ou au tarif senior'),
               '30 € par mois, ou 10 € par mois pour un senior', 'au tarif mensuel normal ou au tarif senior'),
               '30 € par an', 'une fois par an')
 where cle like 'adhesion:%' and concat_ws(' ', a_savoir, reponses_types::text) ~ '€';
commit;

-- ---------------------------------------------------------------------
-- 7. Pièces jointes par motif (audit §4)
--    au_depot    : Courrier à comprendre ; Trouver un stage, Trouver un emploi, Faire mon CV, Préparer un entretien
--    proposee    : Démarches (Retraite, CAF, Logement, Impôts, Banque, Assurance, Papiers français et sénégalais,
--                  Biens au Sénégal, Autre chose) ; Projet (tous) ; Orientation ; Mariage ; Histoire de ma famille ;
--                  Projet au village
--    aucune      : motifs dont la fiche d'équipe dit « Aucun document nécessaire » (Besoin de présence, Visite à un
--                  parent, Apprendre le joola, Une question)
--    sur_demande : tout le reste (Santé, Adhésion, Cours du soir, Aide aux devoirs, Sorties, Naissance, Baptême,
--                  Célébration, Fonder un foyer, Récits des anciens, Séjour au pays, École de mon enfant)
-- ---------------------------------------------------------------------
begin;
-- V5 (M4) : ces réglages ne s'appliquent qu'au PREMIER passage (tous les guides encore au défaut). Rejouer le
-- fichier n'écrase plus ce que les pôles ont réglé ensuite dans l'écran Guides.
create temp table _pieces_premier_passage on commit drop as
  select not exists (select 1 from guides where pieces <> 'sur_demande' or pieces_types <> '{}') as ok;
update guides set pieces = 'sur_demande', pieces_types = '{}' where (select ok from _pieces_premier_passage);
update guides set pieces = 'au_depot', pieces_types = '{courrier}' where cle = 'demarches:courrier-a-comprendre' and (select ok from _pieces_premier_passage);
update guides set pieces = 'au_depot', pieces_types = '{cv,lettre}'
 where cle in ('emploi:trouver-un-stage','emploi:trouver-un-emploi','emploi:faire-mon-cv') and (select ok from _pieces_premier_passage);
update guides set pieces = 'au_depot', pieces_types = '{cv,autre}' where cle = 'emploi:preparer-un-entretien' and (select ok from _pieces_premier_passage);
update guides set pieces = 'proposee', pieces_types = '{courrier,justificatif,autre}'
 where service_id = 'demarches' and cle <> 'demarches:courrier-a-comprendre' and (select ok from _pieces_premier_passage);
update guides set pieces = 'proposee', pieces_types = '{autre,justificatif}' where service_id = 'projet' and (select ok from _pieces_premier_passage);
update guides set pieces = 'proposee', pieces_types = '{autre,justificatif}' where cle = 'village:projet-au-village' and (select ok from _pieces_premier_passage);
update guides set pieces = 'proposee', pieces_types = '{justificatif,autre}' where cle = 'jeunesse:orientation' and (select ok from _pieces_premier_passage);
update guides set pieces = 'proposee', pieces_types = '{autre,photo}' where cle in ('famille:mariage','culture:histoire-de-ma-famille') and (select ok from _pieces_premier_passage);
update guides set pieces = 'proposee', pieces_types = '{cv,lettre,autre}' where cle = 'emploi:autre-chose' and (select ok from _pieces_premier_passage);
update guides set pieces = 'aucune', pieces_types = '{}'
 where cle in ('sante:besoin-de-presence','sante:visite-a-un-parent','culture:apprendre-le-joola','adhesion:une-question') and (select ok from _pieces_premier_passage);
-- Courrier à comprendre : la photo remplace la question retirée en section 3
update guides set intro = replace(intro, 'un accompagnant vous rappelle pour vous l’expliquer simplement.',
                                  'un accompagnant vous rappelle pour vous l’expliquer simplement. Vous pouvez joindre une photo du courrier : masquez les numéros (sécurité sociale, allocataire, compte).')
 where cle = 'demarches:courrier-a-comprendre' and intro not like '%masquez les numéros%';
commit;

-- ---------------------------------------------------------------------
-- 8. Nouveau motif « École de mon enfant » (pôle Éducation, service jeunesse)
--    3 questions au plus, aucune déjà connue : le parcours demande « Pour qui ? » (l'enfant), la classe est
--    pré-remplie depuis sa fiche. Pièces : sur demande du pôle seulement.
-- ---------------------------------------------------------------------
begin;
insert into guides (cle, service_id, motif, intro, questions, ordre, actif, pieces, pieces_types)
select 'jeunesse:ecole-de-mon-enfant', 'jeunesse', 'École de mon enfant',
       'Une question avec l’école de votre enfant : inscription ou cantine, rendez-vous avec l’enseignant, une difficulté, une bourse ou les fournitures ? Dites-nous de quoi il s’agit : un accompagnant du pôle Éducation vous rappelle.',
       '[{"id": "sujet", "type": "choix", "label": "De quoi s’agit-il ?", "options": ["Inscription ou cantine", "Rendez-vous avec l’enseignant", "Une difficulté ou un conflit avec l’école", "Bourse ou fournitures", "Autre"]},
         {"id": "classe", "type": "choix", "label": "Classe de l’enfant", "prerempli": "classe", "options": ["Maternelle", "Primaire", "Collège", "Lycée"]},
         {"id": "date_limite", "type": "texte", "label": "Une date à ne pas manquer ?", "aide": "Facultatif. Recopiez seulement la date (rendez-vous, dossier à rendre).", "options": []}]'::jsonb,
       15, true, 'sur_demande', '{}'
 where not exists (select 1 from guides where cle = 'jeunesse:ecole-de-mon-enfant'
                                          or (service_id = 'jeunesse' and motif = 'École de mon enfant'));

insert into guides_equipe (cle, a_savoir, questions_a_poser, documents, orientations, reponses_types, vigilance, sources, mis_a_jour_le)
select 'jeunesse:ecole-de-mon-enfant',
       E'**L’essentiel**\n- Inscription et cantine : la mairie (école maternelle et élémentaire) ou l’établissement (collège, lycée).\n- Un rendez-vous difficile avec l’enseignant : préparer les questions avec le parent, proposer d’être présent s’il le souhaite.\n- Conflit qui dure : d’abord le directeur ou le CPE, puis l’inspection de circonscription ; le médiateur académique en dernier recours.\n- Bourses : collège et lycée, demande en ligne en début d’année (Scolarité services) ; fournitures : allocation de rentrée scolaire (CAF).\n- Nous accompagnons et orientons : nous ne parlons pas à l’école à la place du parent sans son accord.',
       '["Quel sujet : inscription, cantine, rendez-vous, difficulté, bourse ?", "Y a-t-il une date limite ou un rendez-vous déjà fixé ?", "Le parent souhaite-t-il que quelqu’un l’accompagne au rendez-vous ?"]'::jsonb,
       '["Courrier ou message de l’école (seulement si le pôle le demande)"]'::jsonb,
       '[{"nom": "Mairie (service scolaire)", "url": null, "quand": "Inscription en maternelle ou élémentaire, cantine, périscolaire"}, {"nom": "Médiateur de l’académie", "url": "https://www.education.gouv.fr/le-mediateur-de-l-education-nationale-et-de-l-enseignement-superieur-89620", "quand": "Conflit qui n’a pas trouvé de solution avec l’école"}]'::jsonb,
       '[{"titre": "Accusé de réception", "texte": "Bonjour, nous avons bien reçu votre question sur l’école de votre enfant. Un accompagnant du pôle Éducation vous rappelle pour en parler."}]'::jsonb,
       'Ne jamais contacter l’école ou l’enseignant sans l’accord du parent. Ne pas demander d’information de santé sur l’enfant ; pour un besoin d’aménagement, orienter vers le pôle Solidarité avec l’accord de la famille. Signes de danger pour un enfant : prévenir le responsable du pôle ; numéro 119.',
       '[]'::jsonb, current_date
 where exists (select 1 from guides where cle = 'jeunesse:ecole-de-mon-enfant')
   and not exists (select 1 from guides_equipe where cle = 'jeunesse:ecole-de-mon-enfant');
commit;

-- ---------------------------------------------------------------------
-- 9. Fiches d'équipe : ce que la famille garde pour elle ; pas de code d'accès
-- ---------------------------------------------------------------------
begin;
update guides_equipe set documents = pg_temp.j_remplacer(documents, '"Numéro de sécurité sociale (sur la carte Vitale)"',
                                                         '"Numéro de sécurité sociale (à garder pour soi, ne jamais nous l’envoyer)"')
 where cle = 'demarches:retraite';
update guides_equipe set documents = pg_temp.j_remplacer(documents, '"Carte Vitale"', '"Carte Vitale (à garder pour soi)"')
 where cle in ('sante:hospitalisation','sante:maladie');
update guides_equipe set documents = pg_temp.j_remplacer(documents, '"Certificat médical de décès (délivré par le médecin)"',
                                                         '"Certificat médical de décès (à remettre aux pompes funèbres, jamais à nous)"')
 where cle = 'sante:deuil';
update guides_equipe set a_savoir = replace(a_savoir, 'mobilité, animaux, code d’accès — à noter dans la demande, pas ailleurs',
                                            'mobilité, animaux — à noter dans la demande ; jamais de code d’accès ni de clé')
 where cle = 'sante:besoin-de-presence';
update guides_equipe set questions_a_poser = pg_temp.j_remplacer(questions_a_poser, 'code d’accès', 'accès au logement (sans noter de code)')
 where cle = 'sante:besoin-de-presence' and questions_a_poser::text like '%code d’accès%';
commit;

-- ---------------------------------------------------------------------
-- 10. Demande refusée : le message dit la vraie raison
--     La politique i_demandes (en base : charte signée, carte valable, et pour un proche : référent ou
--     gestionnaire de sa fiche) renvoie une erreur RLS muette ; le formulaire affiche alors toujours
--     « votre carte doit être active et la charte signée », même quand c'est le proche qui pose problème.
--     Ce déclencheur passe AVANT la politique et renvoie le motif exact, avec le code 42501 (le front actuel
--     garde son message) et hint = 'dk_demande_refusee' (le front mis à jour affiche error.message).
--     La politique i_demandes elle-même ne change pas.
-- ---------------------------------------------------------------------
begin;
create or replace function _demandes_controle() returns trigger
language plpgsql security definer set search_path = public as $$
declare fin date;
begin
  if tg_op <> 'INSERT' or auth.uid() is null then return new; end if;
  if not a_signe_charte() then
    raise exception 'La demande n’est pas partie : la charte n’est pas encore signée. Signez-la depuis votre espace, ou appelez-nous.'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  if not porte_la_carte() then
    select carte_valide_jusquau into fin from profils where id = auth.uid();
    raise exception '%', case when fin is not null and fin < current_date
        then 'La demande n’est pas partie : votre carte a expiré le ' || to_char(fin, 'DD/MM/YYYY') || '. Renouvelez-la depuis votre espace, ou appelez-nous.'
        else 'La demande n’est pas partie : votre carte de membre n’est pas encore active. Appelez-nous, nous la saisissons avec vous.' end
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  if new.pour_personne_id is not null and not (est_referent_de(new.pour_personne_id) or gere_personne(new.pour_personne_id)) then
    raise exception 'La demande n’est pas partie : vous ne suivez pas encore cette personne dans votre famille. Faites la demande « pour moi » et précisez pour qui, ou demandez à être ajouté à son suivi.'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  -- V5 (M5) : l'accord santé est aussi exigé par la base (comme le front, §6.4 du contrat) : demande d'un service
  -- confidentiel dont le guide a un accord, avec au moins une réponse remplie, sans accord_sante_le -> refus.
  if exists (select 1 from services s where s.id = new.service_id and coalesce(s.confidentiel, false))
     and new.accord_sante_le is null
     and exists (select 1 from guides g where g.service_id = new.service_id and g.accord is not null
                    and (new.motif is null or g.motif = new.motif))
     and (case when jsonb_typeof(new.reponses) = 'object'
               then exists (select 1 from jsonb_each(new.reponses) e
                             where e.value not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb, 'false'::jsonb))
               else new.reponses is not null and new.reponses not in ('null'::jsonb, '[]'::jsonb) end) then
    raise exception 'La demande n’est pas partie : cochez d’abord la case d’accord (les personnes du pôle Solidarité qui suivent votre demande liront vos réponses).'
      using errcode = '42501', hint = 'dk_demande_refusee';
  end if;
  return new;
end $$;
revoke all on function _demandes_controle() from public, anon, authenticated;
drop trigger if exists demandes_a_controle on demandes;   -- « a » : passe avant demandes_router
create trigger demandes_a_controle before insert on demandes for each row execute function _demandes_controle();
commit;

-- ---------------------------------------------------------------------
-- 11. demander_piece : identique à la base (lot0.sql), plus le refus des pièces que la maison ne demande jamais
--     V5 (I6) : le filtre normalise le libellé (minuscules, sans accents, sans ponctuation ni espaces, lettres
--     isolées recollées) avant le test : « R.I.B. », « Relevé d'identité bancaire », « numéro de sécu »,
--     « Attestation Vitale », « certificat du médecin », « compte rendu d'hospitalisation », « résultats d'analyses »,
--     « Avis d'arrêt de travail »… sont refusés. Même liste côté front (lib/piecesInterdites.ts).
-- ---------------------------------------------------------------------
begin;
-- Vrai si la maison ne doit jamais demander ce document (RIB / IBAN / relevé bancaire, sécurité sociale / NIR /
-- carte Vitale / CPAM, tout document médical, casier judiciaire, mot de passe / code d'accès).
create or replace function _piece_interdite(p_libelle text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  with a as (
    -- minuscules, sans accents, points retirés (R.I.B. -> rib), le reste de la ponctuation devient espace
    select btrim(regexp_replace(replace(replace(replace(lower(translate(coalesce(p_libelle, ''),
             'ÀÂÄÁÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑàâäáãéèêëíìîïóòôöõúùûüçñ',
             'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), 'œ', 'oe'), '’', ''), '.', ''),
           '[^a-z0-9]+', ' ', 'g')) as t
  ), b as (
    -- lettres isolées recollées (« r i b » -> « rib ») ; version sans aucun espace
    select regexp_replace(t, '\m([a-z]) (?=[a-z]\M)', '\1', 'g') as mots, replace(t, ' ', '') as colle from a
  )
  select mots ~ '\m(ribs?|iban|nir|secu|cpam|ameli)\M'
      or colle ~ ('(identitebancaire|relevesbancaires?|relevesdecompte|relevedecompte|coordonneesbancaires|ibanfr'
              || '|securitesociale|numerodesecu|vitale|carnetdesante'
              || '|medic|medecin|ordonnance|hospitalis|resultatsdanalyse|resultatdanalyse|analysesdesang|analysedesang|bilansanguin'
              || '|arretdetravail|arretmaladie|avisdarret|casier|motdepasse|codedacces|codeacces|codepin|codesecret|codeconfidentiel)')
      or (colle ~ 'diagnostic' and colle !~ '(diagnosticsimmobiliers?|diagnosticimmobilier|diagnosticdeperformance|diagnosticsdeperformance|performanceenergetique|diagnostictechnique)')
  from b;
$$;
revoke all on function _piece_interdite(text) from public, anon;
grant execute on function _piece_interdite(text) to authenticated;

create or replace function demander_piece(p_demande uuid, p_nature text, p_libelle text) returns uuid
language plpgsql security definer set search_path = public as $$
declare d demandes; v uuid; lib text := nullif(left(btrim(coalesce(p_libelle, '')), 200), '');
begin
  select * into d from demandes where id = p_demande;
  if d.id is null or not traite_demande(p_demande) then raise exception 'Réservé à l’équipe qui suit cette demande.'; end if;
  if d.statut in ('resolue','close') then raise exception 'Cette demande est terminée.'; end if;
  if p_nature is null or p_nature not in ('cv','lettre','identite','etat_civil','justificatif','photo','courrier','autre') then
    raise exception 'Choisissez le type de pièce.'; end if;
  if lib is null then raise exception 'Précisez la pièce demandée (par exemple : « le dernier avis d’imposition »).'; end if;
  if _piece_interdite(lib) then                                    -- V5 (I6) : libellé normalisé
    raise exception 'La maison ne demande jamais ce document (RIB, IBAN, numéro de sécurité sociale, casier judiciaire, document médical, mot de passe).';
  end if;
  insert into demande_pieces (demande_id, nature, chemin, ajoute_par, etat, libelle)
  values (d.id, p_nature, null, auth.uid(), 'demandee', lib) returning id into v;
  perform notifier(_famille_demande(d.id), 'demande.piece_demandee',
    case when d.sante then 'Du nouveau sur votre demande' else 'Une pièce vous est demandée' end,
    case when d.sante then null else lib end,
    _url_famille_demande(d.id), 'piece:' || v || ':demandee', 1::smallint, coalesce(d.sante, false));
  return v;
end $$;
commit;

-- ---------------------------------------------------------------------
-- 12. « Est-ce urgent ? » seulement pour certains motifs (décision du président, 27/12/2026, 01:51)
--     Posée pour : santé et handicap, deuil, logement / hébergement, accompagnement présence / hôpital, et toute
--     situation de mise en danger ou d'expulsion. Retirée pour les autres motifs.
--     guides.urgence = true : le formulaire (app/espace, demandeUrgence) affiche la question « Est-ce urgent ? ».
--       - service santé (Hospitalisation, Maladie, Deuil, Besoin de présence, Visite à un parent, Autre chose) ;
--       - Démarches > Logement (hébergement, expulsion : la question « courrier d'un commissaire de justice ? » reste) ;
--       - les « Autre chose » (texte libre : la situation peut être une mise en danger).
--     Sans motif choisi (texte libre) le front pose aussi la question. Aucun contrôle en base sur demandes.urgente :
--     l'ancien front (pendant le déploiement) peut encore l'envoyer, sans dommage.
--     Réglage au PREMIER passage seulement (colonne créée ici) : un réglage fait ensuite n'est pas écrasé.
-- ---------------------------------------------------------------------
begin;
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'guides' and column_name = 'urgence') then
    alter table guides add column urgence boolean not null default false;
    update guides set urgence = true
     where service_id = 'sante' or cle = 'demarches:logement' or cle like '%:autre-chose';
  end if;
end $$;
-- Les guides ne posent plus eux-mêmes « Est-ce urgent ? » (section 3) ; contrôle : aucune question d'urgence restante
-- hors Logement (dont la question d'id « urgence » demande en fait s'il y a un courrier d'huissier : gardée).
commit;
