-- Date de création du mot de passe (pour proposer d'en créer un)
alter table profils add column if not exists mot_de_passe_le timestamptz;
