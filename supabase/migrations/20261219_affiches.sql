-- Affiches des activités (appliquée en production le 19/12/2026 sous le nom affiches_evenements)
alter table evenements
  add column if not exists affiche jsonb,
  add column if not exists affiche_statut text check (affiche_statut in ('a_valider','validee','refusee')),
  add column if not exists affiche_valide_par uuid references profils(id),
  add column if not exists affiche_valide_le timestamptz;
-- Fonctions : proposer_affiche(evt, affiche, valider), decider_affiche(evt, valider), affiches_a_valider() — voir le texte appliqué en base.
