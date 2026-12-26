-- =====================================================================
--  DIÉMÉ KUNDA — Données de départ (pôles, services, canaux, forum, réglages)
--  À exécuter après schema.sql
-- =====================================================================
insert into poles (id, nom, mission, ordre) values
 ('juridique','Juridique & Protection des familles','Aller au-devant des familles : assurances, banque, rapatriement, droits. Informer, orienter, puis mettre en relation avec l''avocate de l''organisation.',1),
 ('finances','Finances & Développement','Bâtir le budget, chercher les ressources : subventions, sponsors, partenariats et avantages de la carte d''adhérent.',2),
 ('solidarite','Solidarité','D''abord l''accompagnement humain : bénévoles visiteurs, appels aux parents isolés, présence dans les épreuves.',3),
 ('culture','Culture & Patrimoine','Cours de joola, mémoire des anciens, chants, danses, villages, registre des familles.',4),
 ('education','Éducation & Jeunesse','Sorties, colonies, bootcamps pendant les vacances, orientation des jeunes.',5),
 ('communication','Communication, Média & Édition','Réseaux, site, magazine, relais interne, archives photo et vidéo.',6),
 ('entrepreneuriat','Entrepreneuriat','Structurer les projets, statut, financements, réseau de stages et d''emplois pour les jeunes.',7),
 ('village','Village & Développement','Projets et partenariats en Casamance et en Gambie.',8)
on conflict (id) do update set nom = excluded.nom, mission = excluded.mission, ordre = excluded.ordre;

insert into services (id, nom, description, pole_id, confidentiel, ordre) values
 ('demarches','Démarches & droits','Papiers, nationalité, retraite, banque, assurance, courrier','juridique',false,1),
 ('sante','Santé & solidarité','Maladie, hospitalisation, décès, besoin de présence','solidarite',true,2),
 ('emploi','Emploi & stage','Trouver un stage, un emploi, préparer un entretien','entrepreneuriat',false,3),
 ('projet','Projet & financement','Structurer un projet, un statut, un dossier de financement','entrepreneuriat',false,4),
 ('jeunesse','Jeunesse & activités','Orientation, cours du soir, sorties ; colonies et bootcamps bientôt','education',false,5),
 ('famille','Famille & événements','Naissance, baptême, mariage, célébrations','solidarite',false,6),
 ('culture','Culture & mémoire','Récits, langue joola, ressources, histoire des familles','culture',false,7),
 ('village','Village & voyage','Séjour au pays, projets au village','village',false,8),
 ('adhesion','Adhésion & carte','Carte d''adhérent, cotisation, informations','finances',false,9)
on conflict (id) do update set nom = excluded.nom, description = excluded.description, pole_id = excluded.pole_id, confidentiel = excluded.confidentiel, ordre = excluded.ordre;

insert into tarifs (id, libelle, unite, prix_carte, prix_cotisant, pole_id, ordre) values
 ('sortie','Sortie','la sortie',10,5,'education',1),
 ('cours_soir','Cours du soir','la séance',10,3,'education',2),
 ('aide_devoirs','Aide aux devoirs','la séance',10,3,'education',3)
on conflict (id) do nothing;

insert into reglages (cle, valeur, libelle) values
 ('tarif_carte','30 € par an','Carte d''adhésion, valable 12 mois (obligatoire pour les services)'),
 ('tarif_cotisation','30 € par mois','Cotisation mensuelle (facultative)'),
 ('tarif_senior','10 € par mois','Cotisation senior, plus de 60 ans à la retraite (facultative)'),
 ('lien_paiement','','Lien de paiement de la cotisation (HelloAsso)'),
 ('lien_don','','Lien de don (HelloAsso)'),
 ('delai_grace_jours','15','Jours de grâce après l''échéance de la carte'),
 ('alerte_orange_jours','30','Parent sans nouvelles : alerte orange'),
 ('alerte_rouge_jours','45','Parent sans nouvelles : alerte rouge'),
 ('email_contact','contactdiemekunda@gmail.com','Adresse de contact'),
 ('siege','Deuil-la-Barre (Val-d''Oise)','Siège social (ville seulement)'),
 ('rna','W952016533','Numéro RNA'),
 ('bandeau','Forum des familles Diémé Kunda — dimanche 17 janvier 2027, 12 h – 17 h, Paris 19e','Bandeau d''annonce en haut du site (vide = masqué)')
on conflict (cle) do nothing;

insert into canaux (nom, description, type, ouvert_a_tous, lecture_seule, ordre) values
 ('Annonces officielles','Les informations du gouvernement de Diémé Kunda.','annonces', false, true, 1),
 ('La maison','Le grand salon : on se salue, on partage, on se retrouve.','groupe', true, false, 2),
 ('Jeunesse','Le salon des jeunes de la famille.','groupe', false, false, 3)
on conflict do nothing;

insert into canaux (nom, description, type, pole_id, ordre)
select 'Pôle ' || nom, 'Canal de travail du pôle ' || nom || '.', 'pole', id, 10 + ordre from poles
where not exists (select 1 from canaux c where c.pole_id = poles.id);

insert into canaux (nom, description, type, ordre)
select 'Gouvernement', 'Bureau et responsables de pôle.', 'groupe', 5
where not exists (select 1 from canaux where nom = 'Gouvernement');

insert into evenements (slug, titre, accroche, description, lieu, adresse, debut, fin, capacite, tarif, public)
values ('forum-2027','Forum des familles Diémé Kunda',
 'Venez découvrir l''organisation familiale, ses pôles et ses projets.',
 'Un après-midi pour se retrouver, découvrir les pôles et adhérer. Accueil et restauration, salle Communication, salle Solidarité, salle Juridique & Finances, puis un parcours en trois univers : Culture & Patrimoine, Éducation & Jeunesse, Entrepreneuriat. Ouvert à toutes les familles.',
 'École Plaisir d''Enfance','56 rue du Pré-Saint-Gervais, 75019 Paris',
 '2027-01-17 12:00:00+01','2027-01-17 17:00:00+01', 150, 'Entrée libre', true)
on conflict (slug) do nothing;

insert into publications (titre, resume, contenu, public, publie, publie_le, action, action_libelle, evenement_id)
select 'Le 17 janvier, toutes les familles se retrouvent',
 'Diémé Kunda est officiellement enregistrée. Premier grand rendez-vous : le forum des familles.',
 'Notre organisation familiale est désormais officiellement enregistrée. Pour la présenter à tous, nous vous attendons au forum des familles, le dimanche 17 janvier 2027 de 12 h à 17 h, à l''École Plaisir d''Enfance (Paris 19e). Inscrivez-vous pour que nous puissions bien vous accueillir.',
 true, true, now(), 'inscription', 'Je m''inscris au forum', id
from evenements where slug = 'forum-2027'
and not exists (select 1 from publications where titre like 'Le 10 janvier%' or titre like 'Le 17 janvier%');
