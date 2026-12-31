-- =====================================================================================
--  communication.sql · Lot « Communication et Culture » (vague 9, constats P30 et P31) · 30/12/2026 · NON APPLIQUÉ
--  Base de départ : bac_inst_integ_30_12 (front d108b78), avec ou sans messagerie_v6.sql. ORDRE : messagerie_v6 AVANT ce lot
--  (sa garde refuse ecrire_aux_membres modifié ; ce lot accepte la version v6 et garde le type ag.convocation).
--  ux_rapide.sql passe APRÈS ce lot et se cale sur ses versions de taches_communication et _une_active (qui excluent déjà
--  les réunions réservées : _diffusion_reservee, compatible avant et après la colonne reservee_concernes d'ux_rapide).
--  Retour : communication.retour_arriere.sql. Ordre des retours : communication AVANT messagerie_v6 (le retour de v6 remet
--  ecrire_aux_membres d'avant les deux lots).
--  v2 (30/12, après VERIF-COMMUNICATION.md) : convocation programmée (type ag.convocation, 15 jours avant l'AG comptés depuis le
--  départ) ; un seul compteur « 3 envois par jour » (faits + programmés, jour de Paris, verrou) ; envois groupés jamais fondus
--  dans la cloche (adresse marquée par l'envoi) ; essai de type test.notification ; envoi programmé au nom de son auteur
--  (droits revérifiés, blocages) ; un mot à la fois pour les chargés de mission (garde sur toute modification groupée) ;
--  texte d'origine dans l'historique ; nom masqué pour une langue sensible ; compteurs d'impact plafonnés ; r_annonces sans
--  les retirées (alter policy) ; réunions réservées exclues de la Diffusion, de la une et des compteurs.
--
--  1. Un seul parcours d'envoi groupé (P30-3) : Diffusion et « Écrire aux membres » ont le même chemin : nombre de
--     destinataires (compter_destinataires, ouvert à la Communication), aperçu, envoi d'essai à soi-même (envoi_essai_moi),
--     heure programmée (programmer_envoi, annuler_envoi_programme, envoyer_messages_programmes toutes les 5 min par pg_cron),
--     confirmation (écran), suivi « Lu par N / total » (suivi_envois, ouvert à la Communication). ecrire_aux_membres
--     passe par _envoi_groupe (même règles : 3 envois par jour, mentions interdites, jamais aux mineurs).
--  2. Lien direct vers la fiche de l'activité (P30-2) : _lien_activite(slug, public) : /activites/<slug> (fiche publique,
--     « Je m'inscris » en haut) ou /espace?activite=<slug>#agenda (activité réservée aux membres). Utilisé par
--     taches_communication (messages préparés, le forum compris), ecrire_aux_membres (cible « inscrits à une activité »),
--     remercier_participants, _notif_activite_annulee. Messages préparés et notifications déjà parties : liens corrigés.
--  3. Culture (P31) : _culture_listes() ouvre le tri des langues et des villages au pôle Culture (responsable, adjoint,
--     chargés de mission ; pas la jeune relève) ; taches_culture() pour Ma journée ; historique de chaque mot
--     (mots_joola_historique : qui, quand, avant / après) ; modifier_mot_joola ne change que les champs touchés et refuse
--     d'écraser un champ changé entre-temps ; texte d'origine du membre gardé (mots_joola.proposition) ; publication,
--     retrait et suppression en masse réservés à la direction du pôle (mots_joola_en_masse ; garde sur la table) ;
--     suppression d'un mot réservée à la direction du pôle ; orthographe unique « Kasuumay » (données).
--  4. Mesure d'impact sans traçage individuel (P30, « ce qui manque » 1) : mesures_contenus (compteurs par contenu et par
--     jour, aucune personne), compter_contenu (vue, inscription, clic depuis la une, partage), impact_contenus (Communication).
--  5. Bonnes nouvelles : la direction de la Communication voit aussi les annonces « à relire avec la famille » (r_annonces),
--     comme le promet la carte « Une famille attend » de la Diffusion. Préparer le texte reste à l'équipe de la demande.
--  Rejouable (create or replace, if not exists, drop … if exists). Gardes md5 : refuse de s'appliquer si une fonction
--  touchée n'est ni la version de bac_inst_integ_30_12, ni celle de ce lot.
-- =====================================================================================
begin;
set local lock_timeout = '5s';

do $garde$
declare f text; v text; a text; b text;
begin
  for f, a, b in select x.f, x.a, x.b from (values
    ('public.taches_communication()', '4ad474e308c854b015d4bfe8b8195ccb', '96be5233167558169c01a10e409b55b6'),
    ('public._une_active(accueil_une)', 'c672000db481c90e6660b6feb95b91f5', 'cee7972e771a1436b010de12093a12e5'),
    ('public.ecrire_aux_membres(text,text,text,text,text,boolean,text)', '70d685cd59a275dec4609d86dbc57cda', '8205ba2af0a390fc834f289bbaf82cf1'),
    -- messagerie_v6 appliqué avant ce lot (ag.convocation) : accepté, la convocation garde son type (voir _envoi_groupe)
    ('public.ecrire_aux_membres(text,text,text,text,text,boolean,text)', 'deeba02b1c8634a8e50e450d06ee1575', '8205ba2af0a390fc834f289bbaf82cf1'),
    ('public.remercier_participants(uuid,text)', '533f8d6ea4be258164d9ac887daddb54', '744818da714879bf972f67755381038b'),
    ('public._notif_activite_annulee()', '622ecbf8171c8f784cf634c2a4bccca0', '117a4bd58f1ce897989312d2775525a4'),
    ('public.proposer_langue(text)', '8ed07f0811949fbb946f2034375ec3b2', '559e17445ce5a50603323532e7f6ae79'),
    ('public.listes_a_traiter()', '311837a4bd5d5fe4edf80bd575a96925', '36adc965ab7fa6b2ec487c39de30646f'),
    ('public.liste_langues()', 'bd34e859e8eb20daa2fc3f269b147988', 'a3446605f7e20bb51690a4281e23926f'),
    ('public.valider_langue(text,text,text)', '017f3159a578723564841a25e8c11258', '106a673c639274a13e74836bb6558949'),
    ('public.ecarter_langue(text)', '2efcde6b1bf44cbd38eb656a74f58e20', '1ae0d6b411e5ffcc78c7b330fc173d2b'),
    ('public.fusionner_langues(text,text)', '9a59ce51c64d50c2e071d6384072a411', '16d957c85062712a067ab463599951be'),
    ('public.retablir_langue(text)', 'f5df98d9635ef3143391cfbf622c5162', '7662da4dc2d41d31cc6ebbd6d7be2af1'),
    ('public.liste_villages()', '52c9ca8125e33257f0388e4ed0ace105', '033cafcb6a5e60425047a17525b5b5d5'),
    ('public.valider_village(integer,text,text,text,text)', '7c3e99434443717ce7fd97495582e70a', '09a025e25661f26bdb4490d57aab9838'),
    ('public.ecarter_village(integer)', 'b2845358d87a879684887039a6b6eb1c', '30b705f8b326c9d0ab0d443b676ff6a6'),
    ('public.fusionner_villages(integer,integer)', '02d2c7f2280d22b4e735f00cea2b3799', 'ef21fe1334397b3866f70cb101791d76'),
    ('public.retablir_village(integer)', 'e799724d9ee1059d291b7b5458c26ecb', '17de1a39574f4b61b34d5a2ba8d75365')) x(f, a, b)
    where x.a <> 'deeba02b1c8634a8e50e450d06ee1575' loop
    v := md5(pg_get_functiondef(f::regprocedure));
    if f like 'public.ecrire_aux_membres(%' and v = 'deeba02b1c8634a8e50e450d06ee1575' then continue; end if;   -- version messagerie_v6
    -- ux_rapide.sql appliqué AVANT ce lot (ordre inverse) : sa version « origine + réunions réservées exclues » est remplacée par
    -- celle de ce lot, qui les exclut aussi (_diffusion_reservee lit reservee_concernes) ; le retour d'ux_rapide garde ensuite la nôtre.
    if f in ('public.taches_communication()', 'public._une_active(accueil_une)') and v not in (a, b)
       and pg_get_functiondef(f::regprocedure) ~ '_evenement_reserve\(' and to_regclass('public._ux_rapide_sauvegarde') is not null then continue; end if;
    if v not in (a, b) then raise exception 'communication : % (%) a changé depuis bac_inst_integ_30_12 : relire le lot avant de l''appliquer.', f, v; end if;
  end loop;
  -- utilisées telles quelles
  for f, a in values ('public._destinataires_envoi(text,text)', '8235503d06dbd094283a4a8daa891c07'),
                     ('public.notifier(uuid[],text,text,text,text,text,smallint,boolean)', 'e52212c66ad009ec9d9111d11eaa9bde'),
                     ('public._diffusion_ok()', '9f37e696eb37587c02a90ec599ba011c'),
                     ('public._diffusion_bureau()', 'f1c74b0dbefb87997b0fd9d8d5bde1e9'),
                     ('public.gere_mots_joola()', '2f70801cd63fcfadc1007572ae674ae7'),
                     ('public.peut_creer_pour_pole(text)', '71d52cbad12a040588ec6a5deb9fa9d4'),
                     ('public.dirige_le_pole(text)', '53266605aa484797f228c6ab83e974ce') loop
    if md5(pg_get_functiondef(f::regprocedure)) <> a then raise exception 'communication : % a changé depuis bac_inst_integ_30_12.', f; end if;
  end loop;
  select qual into v from pg_policies where schemaname = 'public' and tablename = 'annonces_bonne_nouvelle' and policyname = 'r_annonces';
  if v is distinct from '(peut_repondre_demande(demande_id) OR _est_famille_demande(demande_id) OR ((etat = ANY (ARRAY[''validee''::text, ''publiee''::text])) AND dirige_le_pole(''communication''::text)))'
     and v is distinct from '(peut_repondre_demande(demande_id) OR _est_famille_demande(demande_id) OR dirige_le_pole(''communication''::text))'
     and v is distinct from '(peut_repondre_demande(demande_id) OR _est_famille_demande(demande_id) OR (dirige_le_pole(''communication''::text) AND (etat <> ''retiree''::text)))' then
    raise exception 'communication : la politique r_annonces a changé (%).', v;
  end if;
end $garde$;

-- =====================================================================================
-- 2. Lien direct vers la fiche d'une activité
-- =====================================================================================
create or replace function public._lien_activite(p_slug text, p_public boolean)
returns text language sql immutable set search_path = public as $$
  -- communication (30/12) : la fiche publique (/activites/<slug>, « Je m'inscris » en haut) ; une activité réservée aux membres
  -- s'ouvre dans l'Agenda de l'espace, sur sa carte (/espace?activite=<slug>) ; sans slug, l'Agenda.
  select case when nullif(btrim(coalesce(p_slug, '')), '') is null then '/espace#agenda'
              when coalesce(p_public, false) then '/activites/' || p_slug
              else '/espace?activite=' || p_slug || '#agenda' end;
$$;
create or replace function public._lien_evenement(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select _lien_activite(e.slug, e.public) from evenements e where e.id = p_id), '/espace#agenda');
$$;

-- =====================================================================================
-- 1. Envoi groupé : un seul chemin
-- =====================================================================================
alter table public.diffusion_messages add column if not exists programme_le timestamptz;
alter table public.diffusion_messages add column if not exists modele text;            -- 'convocation' : garde son type à l'envoi programmé
alter table public.diffusion_messages add column if not exists ag_le date;             -- date de l'AG convoquée (contrôle des 15 jours au départ)
alter table public.diffusion_messages drop constraint if exists diffusion_messages_statut_check;
alter table public.diffusion_messages add constraint diffusion_messages_statut_check
  check (statut = any (array['propose','programme','envoye','abandonne']));
alter table public.diffusion_messages drop constraint if exists diffusion_messages_modele_check;
alter table public.diffusion_messages add constraint diffusion_messages_modele_check check (modele is null or modele in ('libre', 'convocation', 'rappel'));
create index if not exists diffusion_messages_programme_idx on public.diffusion_messages (programme_le) where statut = 'programme';

/** L'adresse ouverte par la notification : pour les inscrits d'une activité, sa fiche ; sinon l'adresse donnée (interne). */
create or replace function public._url_envoi(p_cible text, p_valeur text, p_url text)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if p_cible = 'activite' and coalesce(p_url, '/espace') in ('/espace', '/espace#agenda', '')
     and p_valeur ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return _lien_evenement(p_valeur::uuid);
  end if;
  return case when p_url like '/%' and p_url not like '//%' then left(p_url, 300) else '/espace' end;
end $$;

/** La même adresse, marquée par l'envoi (« ?envoi=<8 car.> » avant l'ancre) : deux envois groupés ne se fondent jamais dans la
 *  cloche (le regroupement réunit même type ET même adresse), chaque titre reste visible et « Lu par » reste juste. */
create or replace function public._url_marquee(p_url text, p_envoi uuid)
returns text language sql immutable set search_path = public as $$
  select left(case when position('#' in p_url) > 0
                   then split_part(p_url, '#', 1) || case when split_part(p_url, '#', 1) like '%?%' then '&' else '?' end
                        || 'envoi=' || left(p_envoi::text, 8) || '#' || substr(p_url, position('#' in p_url) + 1)
                   else p_url || case when p_url like '%?%' then '&' else '?' end || 'envoi=' || left(p_envoi::text, 8) end, 300);
$$;

/** Les envois groupés d'une personne pour un jour de Paris : partis + programmés ce jour-là (un seul compteur, 3 au plus). */
create or replace function public._envois_du_jour(p_auteur uuid, p_jour date, p_sauf uuid default null)
returns int language sql stable security definer set search_path = public as $$
  select ((select count(*) from envois_groupes where auteur_id = p_auteur and (le at time zone 'Europe/Paris')::date = p_jour)
        + (select count(*) from diffusion_messages where traite_par = p_auteur and statut = 'programme' and id is distinct from p_sauf
             and (programme_le at time zone 'Europe/Paris')::date = p_jour))::int;
$$;

/** Une réunion réservée aux concernés ne s'annonce pas à tous (décision du président, « seulement les concernés ») :
 *  réunion non publique, sauf si ux_rapide.sql l'a ouverte à tous les membres (reservee_concernes faux) ; sans ux_rapide,
 *  une AG ou une réunion d'information générale reste annonçable. */
create or replace function public._diffusion_reservee(e evenements)
returns boolean language sql stable set search_path = public as $$
  select coalesce(e.type, '') = 'reunion' and not coalesce(e.public, false)
     and coalesce((to_jsonb(e)->>'reservee_concernes')::boolean,
                  coalesce(e.titre, '') !~* '(assembl[ée]e\s+g[ée]n[ée]rale|\mAG\M|r[ée]union\s+d.information|information\s+g[ée]n[ée]rale)');
$$;
create or replace function public._diffusion_reservee_id(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select _diffusion_reservee(e) from evenements e where e.id = p_id), false);
$$;

/** L'envoi lui-même (après les contrôles de droit) : journal des envois, notifications, journal. L'auteur ne se l'envoie pas ;
 *  qui l'a bloqué ne le reçoit pas (aussi quand l'envoi part de pg_cron, sans session). */
create or replace function public._envoi_groupe(p_auteur uuid, p_cible text, p_valeur text, p_titre text, p_corps text, p_url text, p_modele text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare dest uuid[]; e uuid; nb int; u text := _url_envoi(p_cible, p_valeur, p_url);
begin
  dest := array(select x from unnest(_destinataires_envoi(p_cible, p_valeur)) x
                 where x is distinct from p_auteur
                   and not exists (select 1 from blocages b where b.profil_id = x and b.bloque_id = p_auteur));
  nb := coalesce(cardinality(dest), 0);
  if nb = 0 then raise exception 'Personne ne correspond à ces destinataires.'; end if;
  insert into envois_groupes (auteur_id, cible, valeur, titre, corps, url, modele, nb)
  values (p_auteur, p_cible, p_valeur, left(btrim(p_titre), 120), left(btrim(coalesce(p_corps, '')), 300), u,
          nullif(left(coalesce(p_modele, ''), 40), ''), nb)
  returning id into e;
  -- la notification attend la fin des heures calmes (21 h – 8 h) côté envoi : rien de plus ici.
  -- messagerie_v6 (si appliqué) : la convocation à l'AG a son type, qui sonne et part par e-mail même si « Annonces » est coupé
  perform notifier(dest, case when p_modele = 'convocation' and to_regprocedure('public._notif_convocation()') is not null then 'ag.convocation' else 'annonce' end,
                   left(btrim(p_titre), 120), left(btrim(coalesce(p_corps, '')), 300), _url_marquee(u, e), 'envoi:' || e, 1::smallint, false);
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (p_auteur, nom_affiche(p_auteur), 'envoi groupé', 'envois_groupes', e::text, jsonb_build_object('cible', p_cible, 'nb', nb, 'modele', p_modele));
  return jsonb_build_object('id', e, 'nb', nb, 'url', u);
end $$;

create or replace function public._envoi_controle(p_cible text, p_valeur text, p_titre text, p_corps text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_cible not in ('tous','carte_active','sans_carte','village','pole','activite','nouveaux','bureau') then raise exception 'Destinataires inconnus.'; end if;
  if p_cible in ('village','pole','activite') and nullif(btrim(coalesce(p_valeur, '')), '') is null then raise exception 'Choisissez le village, le pôle ou l’activité.'; end if;
  if char_length(btrim(coalesce(p_titre, ''))) < 3 then raise exception 'Donnez un titre (3 caractères au moins).'; end if;
  if char_length(btrim(p_titre)) > 120 then raise exception 'Le titre fait 120 caractères au plus.'; end if;
  if char_length(btrim(coalesce(p_corps, ''))) > 300 then raise exception 'Le message fait 300 caractères au plus.'; end if;
  if _libelle_interdit(p_titre || ' ' || coalesce(p_corps, '')) or _message_interdit(p_titre || ' ' || coalesce(p_corps, '')) then
    raise exception 'Ce message contient une mention interdite (RIB, n° de sécurité sociale, situation administrative…).' using hint = 'dk_message_interdit';
  end if;
end $$;

CREATE OR REPLACE FUNCTION public.ecrire_aux_membres(p_cible text, p_valeur text, p_titre text, p_corps text, p_url text DEFAULT '/espace'::text, p_essai boolean DEFAULT true, p_modele text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- communication (30/12) : mêmes règles ; l'envoi passe par _envoi_groupe (partagé avec les envois programmés) ;
-- inscrits d'une activité : la notification ouvre la fiche de l'activité. 3 envois par jour de Paris, programmés compris.
declare nb int;
begin
  if not (est_gouvernement() or est_secretariat() or est_direction_bureau()) then raise exception 'Réservé au bureau (présidence, secrétariat, gouvernement).'; end if;
  if p_cible not in ('tous','carte_active','sans_carte','village','pole','activite','nouveaux','bureau') then raise exception 'Destinataires inconnus.'; end if;
  if p_cible in ('village','pole','activite') and nullif(btrim(coalesce(p_valeur, '')), '') is null then raise exception 'Choisissez le village, le pôle ou l’activité.'; end if;
  nb := coalesce(cardinality(_destinataires_envoi(p_cible, p_valeur)), 0);
  if coalesce(p_essai, true) then return jsonb_build_object('nb', nb); end if;      -- compteur « 87 personnes recevront »
  -- (R-C2 b) la convocation (qui sonne et part par e-mail chez tous, statuts) passe par programmer_envoi, qui contrôle la date
  -- de l'AG et les 15 jours ; « Maintenant » à l'écran = départ dans les minutes qui suivent
  if p_modele = 'convocation' then
    raise exception 'Une convocation part avec la date de l’assemblée générale (statuts, article 18) : passez par l’envoi programmé.'; end if;
  perform _envoi_controle(p_cible, p_valeur, p_titre, p_corps);
  if nb = 0 then raise exception 'Personne ne correspond à ces destinataires.'; end if;
  perform pg_advisory_xact_lock(hashtext('dk-envois:' || auth.uid()));             -- deux envois simultanés ne passent pas la limite
  if _envois_du_jour(auth.uid(), _auj_paris()) >= 3 then
    raise exception 'Trois envois groupés par jour au plus (envois programmés compris). Réessayez demain.'; end if;
  return _envoi_groupe(auth.uid(), p_cible, p_valeur, p_titre, p_corps, p_url, p_modele);
end $function$;

/** Le nombre de destinataires, pour la Communication aussi (la feuille de Diffusion l'affiche avant tout envoi).
 *  Une réunion réservée aux concernés : seulement le bureau. */
create or replace function public.compter_destinataires(p_cible text, p_valeur text default null)
returns int language plpgsql stable security definer set search_path = public as $$
begin
  if not (_diffusion_ok() or _diffusion_bureau()) then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;
  if p_cible not in ('tous','carte_active','sans_carte','village','pole','activite','nouveaux','bureau') then raise exception 'Destinataires inconnus.'; end if;
  if p_cible in ('village','pole','activite') and nullif(btrim(coalesce(p_valeur, '')), '') is null then return 0; end if;
  if p_cible = 'activite' and not _diffusion_bureau() and p_valeur ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and _diffusion_reservee_id(p_valeur::uuid) then
    raise exception 'Réunion réservée aux personnes concernées : le bureau s’en occupe.' using errcode = '42501';
  end if;
  return coalesce(cardinality(_destinataires_envoi(p_cible, p_valeur)), 0);
end $$;

/** Envoi d'essai : la notification arrive seulement chez moi (« [Essai] »), type à part (test.notification) : elle ne se fond
 *  jamais dans une vraie annonce, ne compte ni dans les 3 envois du jour ni dans le plafond. 10 par heure. */
create or replace function public.envoi_essai_moi(p_titre text, p_corps text default null, p_url text default '/espace', p_cible text default null, p_valeur text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u text;
begin
  if not (_diffusion_ok() or _diffusion_bureau()) then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;
  perform _envoi_controle('tous', null, p_titre, p_corps);
  if (select count(*) from notifications where profil_id = auth.uid() and cle like 'essai:%' and creee_le > now() - interval '1 hour') >= 10 then
    raise exception 'Dix envois d’essai par heure au plus.'; end if;
  if p_cible = 'activite' and not _diffusion_bureau() and p_valeur ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and _diffusion_reservee_id(p_valeur::uuid) then
    raise exception 'Réunion réservée aux personnes concernées : le bureau s’en occupe.' using errcode = '42501';
  end if;
  u := _url_envoi(coalesce(p_cible, 'tous'), p_valeur, p_url);
  insert into notifications (profil_id, type, titre, corps, url, priorite, cle)
  values (auth.uid(), 'test.notification', left('[Essai] ' || btrim(p_titre), 120), nullif(left(btrim(coalesce(p_corps, '')), 300), ''), u, 1, 'essai:' || gen_random_uuid());
  return jsonb_build_object('ok', true, 'url', u);
end $$;

/** Programmer un envoi (bureau, comme l'envoi) : un message préparé de la Diffusion (p_id) ou un nouveau (Écrire aux membres).
 *  Convocation à l'AG (p_modele 'convocation') : la date de l'AG (p_ag_le) est obligatoire et doit être 15 jours au moins après
 *  le DÉPART de l'envoi (statuts, art. 18) ; elle garde son type ag.convocation au départ. */
drop function if exists public.programmer_envoi(uuid, text, text, text, text, text, timestamptz);
create or replace function public.programmer_envoi(p_id uuid, p_cible text, p_valeur text, p_titre text, p_corps text, p_url text, p_le timestamptz,
                                                   p_modele text default null, p_ag_le date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare m diffusion_messages; v_id uuid; h int; jour date; v_titre text; v_corps text;
begin
  if not _diffusion_bureau() then raise exception 'Réservé au bureau (présidence, secrétariat, gouvernement).' using errcode = '42501'; end if;
  if p_le is null or p_le < now() + interval '5 minutes' then raise exception 'Choisissez une heure à venir (dans 5 minutes au moins).'; end if;
  if p_le > now() + interval '60 days' then raise exception 'Un envoi se programme 60 jours à l’avance au plus.'; end if;
  h := extract(hour from p_le at time zone 'Europe/Paris');
  if h < 8 or h >= 21 then raise exception 'Les envois partent entre 8 h et 21 h : choisissez une heure dans la journée.'; end if;
  if p_modele is not null and p_modele not in ('libre', 'convocation', 'rappel') then raise exception 'Modèle inconnu.'; end if;
  jour := (p_le at time zone 'Europe/Paris')::date;
  if p_id is not null then
    select * into m from diffusion_messages where id = p_id for update;
    if m.id is null then raise exception 'Message introuvable.'; end if;
    if m.statut not in ('propose', 'programme') then raise exception 'Ce message est déjà envoyé ou abandonné.'; end if;
    if m.statut = 'programme' and m.traite_par is distinct from auth.uid() then
      raise exception '% a programmé cet envoi : annulez-le d’abord pour le reprendre à votre nom.', coalesce(nom_affiche(m.traite_par), 'Quelqu’un');
    end if;
    p_cible := m.cible; p_valeur := m.valeur;
  end if;
  -- (R-C2 a) convocation, nouvelle OU reprogrammée : le modèle et la date de l'AG déjà enregistrés comptent aussi
  if coalesce(p_modele, m.modele) = 'convocation' then
    if coalesce(p_ag_le, m.ag_le) is null then raise exception 'Donnez la date de l’assemblée générale.'; end if;
    if coalesce(p_ag_le, m.ag_le) < jour + 15 then
      raise exception 'La convocation part au moins 15 jours avant l’assemblée (statuts, article 18) : avec un départ le %, l’AG doit être le % ou plus tard.',
        to_char(jour, 'DD/MM/YYYY'), to_char(jour + 15, 'DD/MM/YYYY');
    end if;
  end if;
  v_titre := coalesce(nullif(btrim(p_titre), ''), m.titre);
  v_corps := case when p_corps is null then m.corps else nullif(btrim(p_corps), '') end;   -- texte vidé : reste vide
  perform _envoi_controle(p_cible, p_valeur, v_titre, v_corps);
  if coalesce(cardinality(_destinataires_envoi(p_cible, p_valeur)), 0) = 0 then raise exception 'Personne ne correspond à ces destinataires.'; end if;
  perform pg_advisory_xact_lock(hashtext('dk-envois:' || auth.uid()));
  if _envois_du_jour(auth.uid(), jour, p_id) >= 3 then raise exception 'Trois envois groupés par jour au plus (envois faits et programmés compris) : ce jour-là est déjà complet.'; end if;
  if p_id is not null then
    update diffusion_messages set statut = 'programme', programme_le = p_le, traite_par = auth.uid(), traite_le = now(),
           titre = left(v_titre, 120), corps = left(v_corps, 300), modele = coalesce(p_modele, modele), ag_le = coalesce(p_ag_le, ag_le)
     where id = p_id returning id into v_id;
  else
    insert into diffusion_messages (titre, corps, cible, valeur, url, propose_par, traite_par, traite_le, statut, programme_le, modele, ag_le)
    values (left(btrim(v_titre), 120), left(v_corps, 300), p_cible, nullif(left(coalesce(p_valeur, ''), 80), ''),
            _url_envoi(p_cible, p_valeur, p_url), auth.uid(), auth.uid(), now(), 'programme', p_le, p_modele, p_ag_le)
    returning id into v_id;
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'envoi groupé programmé', 'diffusion_messages', v_id::text,
          jsonb_build_object('cible', p_cible, 'le', p_le, 'modele', p_modele));
  return v_id;
end $$;

create or replace function public.annuler_envoi_programme(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare m diffusion_messages;
begin
  if not _diffusion_bureau() then raise exception 'Réservé au bureau (présidence, secrétariat, gouvernement).' using errcode = '42501'; end if;
  select * into m from diffusion_messages where id = p_id for update;
  if m.id is null or m.statut <> 'programme' then raise exception 'Cet envoi n’est plus programmé (déjà parti ou annulé).'; end if;
  -- un message préparé depuis une carte de la Diffusion revient « à relire et envoyer » ; un message écrit à la main est abandonné
  update diffusion_messages set statut = case when m.cle is not null then 'propose' else 'abandonne' end, programme_le = null,
         traite_par = auth.uid(), traite_le = now() where id = p_id;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'envoi programmé annulé', 'diffusion_messages', p_id::text, '{}'::jsonb);
  return case when m.cle is not null then 'propose' else 'abandonne' end;
end $$;

/** Part les envois programmés arrivés à leur heure (pg_cron toutes les 5 minutes), au nom de la personne qui a programmé :
 *  sa session est reprise le temps de l'envoi (droits revérifiés, blocages respectés) ; sans droits, l'envoi est abandonné. */
/** (R-C2) Un envoi programmé abandonné à l'heure du départ : son auteur et la présidence sont prévenus (jamais en silence).
 *  Écrit directement (sous pg_cron, la session est celle de l'auteur : notifier() ne lui écrirait pas). */
create or replace function public._envoi_abandonne_prevenir(m diffusion_messages, p_raison text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (profil_id, type, titre, corps, url, priorite, cle)
  select x, 'diffusion.abandon', left('Envoi non parti : ' || coalesce(m.titre, 'message programmé'), 120),
         left('Prévu ' || to_char(m.programme_le at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI') || ' : il n’est pas parti, car ' || p_raison
              || '. Rien n’a été envoyé aux membres.', 300), '/admin#ecrire', 2, 'abandon:' || m.id
    from (select m.traite_par x where m.traite_par is not null
          union select id from profils where fonction_bureau in ('president', 'secretaire') and _profil_actif(id)) d
  on conflict (profil_id, cle) do nothing;
exception when others then raise log '_envoi_abandonne_prevenir(%) : %', m.id, sqlerrm;
end $$;
revoke all on function public._envoi_abandonne_prevenir(diffusion_messages, text) from public, anon, authenticated;

create or replace function public.envoyer_messages_programmes()
returns int language plpgsql security definer set search_path = public as $$
declare m diffusion_messages; r jsonb; n int := 0; ok boolean;
begin
  for m in select * from diffusion_messages where statut = 'programme' and programme_le <= now() order by programme_le for update skip locked loop
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', m.traite_par, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', coalesce(m.traite_par::text, ''), true);
      ok := m.traite_par is not null and _diffusion_bureau();
      if not ok then
        update diffusion_messages set statut = 'abandonne', traite_le = now() where id = m.id;
        insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
        values (m.traite_par, nom_affiche(m.traite_par), 'envoi programmé abandonné (droits)', 'diffusion_messages', m.id::text, '{}'::jsonb);
        perform _envoi_abandonne_prevenir(m, 'vous n’avez plus les droits d’envoi');
      elsif m.modele = 'convocation' and (m.ag_le is null or m.ag_le < _auj_paris() + 15) then
        update diffusion_messages set statut = 'abandonne', traite_le = now() where id = m.id;
        insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
        values (m.traite_par, nom_affiche(m.traite_par), 'convocation programmée abandonnée (moins de 15 jours)', 'diffusion_messages', m.id::text, '{}'::jsonb);
        perform _envoi_abandonne_prevenir(m, 'l’assemblée est à moins de 15 jours (statuts, article 18)');
      elsif coalesce(cardinality(array_remove(_destinataires_envoi(m.cible, m.valeur), m.traite_par)), 0) = 0 then
        update diffusion_messages set statut = 'abandonne', traite_le = now() where id = m.id;
      else
        r := _envoi_groupe(m.traite_par, m.cible, m.valeur, m.titre, m.corps, m.url, coalesce(m.modele, 'programme'));
        update diffusion_messages set statut = 'envoye', traite_le = now(), envoi_id = (r->>'id')::uuid, nb = (r->>'nb')::int where id = m.id;
        n := n + 1;
      end if;
    exception when others then raise log 'envoyer_messages_programmes(%) : %', m.id, sqlerrm;
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return n;
end $$;

/** Le suivi des envois (Diffusion et Écrire aux membres) : derniers envois avec « Lu par N / total », et envois programmés.
 *  « Lu par » : la notification de l'envoi lue (ou le fil où elle a été fondue, pour les envois d'avant ce lot). */
create or replace function public.suivi_envois(p_limite int default 20)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (_diffusion_ok() or _diffusion_bureau()) then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'peut_envoyer', _diffusion_bureau(),
    'envois', coalesce((select jsonb_agg(x order by x.le desc) from (
        select e.id, e.le, nom_affiche(e.auteur_id) auteur, e.cible, e.valeur, e.titre, e.modele, e.nb, e.url,
               (select count(distinct n.profil_id)::int from notifications n
                 where (n.cle = 'envoi:' || e.id or ('envoi:' || e.id) = any(n.cles_fusionnees)) and n.lue_le is not null) lus
          from envois_groupes e order by e.le desc limit greatest(1, least(coalesce(p_limite, 20), 100))) x), '[]'::jsonb),
    'programmes', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'titre', m.titre, 'corps', m.corps, 'cible', m.cible, 'valeur', m.valeur,
                    'le', m.programme_le, 'par', nom_affiche(m.traite_par), 'mien', m.traite_par = auth.uid(), 'modele', m.modele,
                    'nb', coalesce(cardinality(_destinataires_envoi(m.cible, m.valeur)), 0))
                    order by m.programme_le)
                  from diffusion_messages m where m.statut = 'programme'), '[]'::jsonb));
end $$;

-- =====================================================================================
-- À la une : une réunion réservée aux concernés n'y compte pas (elle ne s'affiche pas à tous)
-- =====================================================================================
CREATE OR REPLACE FUNCTION public._une_active(u accueil_une)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- (accueil_fil ; communication 30/12 : une réunion réservée aux concernés n'est jamais « à la une »)
  select u.retire_le is null and case
    when u.objet = 'publication' then coalesce(u.fin > now(), false) and exists (select 1 from publications p where p.id = u.objet_id and p.publie)
    when u.objet = 'evenement' then coalesce(u.fin > now(), false) and exists (select 1 from evenements e where e.id = u.objet_id and e.statut = 'publie' and not _diffusion_reservee(e))
    when u.objet = 'ressource' then exists (select 1 from ressources r where r.id = u.objet_id and r.mise_en_avant and r.statut = 'validee'
                                              and r.mise_en_avant_jusqu_au >= _auj_paris() and (r.date_limite is null or r.date_limite >= _auj_paris()))
    when u.objet = 'offre' then exists (select 1 from offres_pro o where o.id = u.objet_id and o.mise_en_avant and o.statut = 'ouverte'
                                          and o.mise_en_avant_jusqu_au >= _auj_paris() and (o.fin is null or o.fin >= _auj_paris()))
    else false end;
$function$;

-- =====================================================================================
-- 2 (suite). Les notifications d'activité ouvrent la fiche ; la Diffusion prépare des messages avec ce lien
-- =====================================================================================
CREATE OR REPLACE FUNCTION public.taches_communication()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- (accueil_fil ; communication 30/12 : lien direct vers la fiche de l'activité, envois programmés dans la semaine,
--  réunions réservées aux concernés jamais proposées à la diffusion : _diffusion_reservee)
declare cartes jsonb := '[]'; semaine jsonb := '[]'; x record; v_bureau boolean := _diffusion_bureau(); j date := _auj_paris();
        v_actifs int := _une_actives(); v_trier int := 0; v_revoir int := 0; v_sans int := 0; v_cle text; d date; jour jsonb; v_jours int; v_etape text;
begin
  if not _diffusion_ok() then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;

  -- 1. Avis de décès : validé par la famille et pas encore diffusé (l'accompagnant diffuse) ; diffusé il y a moins de 72 h (à relayer)
  -- Relayer hors de l'application : seulement si la famille a accepté le site public, et avec le texte du site (son niveau, sans adresse si
  -- elle l'a choisi). Sinon, l'avis reste aux membres : pas de carte « relayer ».
  for x in select o.id, o.defunt_nom, o.defunt_village, o.avis_statut, o.avis_valide_le, o.avis_diffuse_le, dm.referent_id,
                  ps.titre, ps.resume
             from deuil_dossiers o left join demandes dm on dm.id = o.demande_id
             left join publications ps on ps.id = o.publication_site_id and ps.publie and ps.public
            where (o.avis_statut = 'valide' and o.accord_membres is true and o.avis_valide_le < now() - interval '2 hours')
               or (o.avis_statut = 'diffuse' and o.avis_diffuse_le > now() - interval '72 hours' and ps.id is not null)
            order by coalesce(o.avis_diffuse_le, o.avis_valide_le) desc loop
    if x.avis_statut = 'valide' then
      v_cle := 'deuil:' || x.id || ':diffuser';
      continue when _diffusion_fait(v_cle);
      cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'deuil_a_diffuser', 'ordre', 1, 'mot', 'Avis de décès',
        'precision', 'validé ' || _diffusion_quand(x.avis_valide_le),
        'titre', 'L’avis de ' || coalesce(x.defunt_nom, 'la personne décédée') || ' attend sa diffusion',
        'texte', 'La famille l’a validé. L’accompagnant le diffuse aux membres ; rappelez-le-lui si besoin.',
        'action', case when x.referent_id is not null then jsonb_build_object('mot', 'Écrire à l’accompagnant', 'conversation', x.referent_id)
                       else jsonb_build_object('mot', 'C’est noté', 'marquer', true) end);
    else
      v_cle := 'deuil:' || x.id || ':relayer';
      continue when _diffusion_fait(v_cle);
      cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'deuil_a_relayer', 'ordre', 1, 'mot', 'Avis de décès',
        'precision', 'diffusé ' || _diffusion_quand(x.avis_diffuse_le),
        'titre', 'Relayer l’avis de ' || coalesce(x.defunt_nom, 'la personne décédée') || ' dans les groupes de la famille',
        'texte', 'Les membres ont reçu la notification. La famille a accepté le site public : copiez le texte du site pour les groupes WhatsApp.',
        'copie', concat_ws(E'\n', '*' || coalesce(x.titre, 'Avis de décès') || '*', x.resume,
                           'Les membres disent « Je serai présent » dans leur espace Diémé Kunda.', '— Diémé Kunda'),
        'lien_espace', '/espace#deuil/' || x.id,
        'action', jsonb_build_object('mot', 'Copier le texte', 'copier', true));
    end if;
  end loop;

  -- 2. Bonnes nouvelles : relues par la famille, prêtes à publier ; cochées et à relire avec la famille (le référent prépare le texte)
  for x in select n.id, n.etat, n.nature, n.titre, n.valide_famille_le, n.demandee_le, dm.pole_id from annonces_bonne_nouvelle n join demandes dm on dm.id = n.demande_id
            where n.etat in ('validee', 'demandee', 'a_relire') order by (n.etat = 'validee') desc, coalesce(n.valide_famille_le, n.demandee_le) loop
    if x.etat = 'validee' then
      -- publier_annonce : la direction du pôle de la demande, la direction de la Communication ou le gouvernement
      continue when not (dirige_le_pole('communication') or dirige_le_pole(x.pole_id) or est_gouvernement());
      cartes := cartes || jsonb_build_object('cle', 'bn:' || x.id || ':publier', 'genre', 'bonne_nouvelle_a_publier', 'ordre', 2, 'mot', 'Bonne nouvelle',
        'precision', 'relue par la famille ' || _diffusion_quand(x.valide_famille_le),
        'titre', 'Publier « ' || coalesce(x.titre, 'la bonne nouvelle') || ' »',
        'texte', 'La famille a relu le texte. Il part dans les Nouvelles et l’Agenda des membres, jamais au public.',
        'action', jsonb_build_object('mot', 'Publier', 'vers', '#annonces'));
    elsif x.demandee_le < now() - interval '2 days' then
      v_cle := 'bn:' || x.id || ':relire';
      continue when _diffusion_fait(v_cle);
      cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'bonne_nouvelle_a_relire', 'ordre', 4, 'mot', 'Bonne nouvelle',
        'precision', 'cochée ' || _diffusion_quand(x.demandee_le),
        'titre', 'Une famille attend : « ' || coalesce(x.titre, 'bonne nouvelle') || ' » à relire avec elle',
        'texte', 'Le référent prépare le texte avec la famille ; c’est elle qui valide. Voyez où en est la relecture.',
        'action', jsonb_build_object('mot', 'Voir', 'vers', '#annonces'));
    end if;
  end loop;

  -- 3. Annonces écrites mais pas publiées (brouillons des 30 derniers jours) : à relire et publier
  for x in select p.id, p.titre, p.created_at, p.resume, p.image_url from publications p
            where not p.publie and not _titre_essai(p.titre) and p.created_at > now() - interval '30 days'
              and p.publie_le is null and coalesce(p.action_url, '') not like '/espace#organigramme/%'   -- jamais publiée (pas un retrait)
              and coalesce(p.rubrique, 'information') <> 'carnet'                                        -- le carnet de famille reste au bureau
              and not exists (select 1 from deuil_dossiers d where d.publication_id = p.id or d.publication_site_id = p.id)
              and not exists (select 1 from annonces_bonne_nouvelle b where b.publication_id = p.id)
            order by p.created_at desc limit 5 loop
    v_cle := 'pub:' || x.id || ':publier';
    continue when _diffusion_fait(v_cle);
    cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'annonce_a_publier', 'ordre', 3, 'mot', 'Annonce',
      'precision', 'écrite ' || _diffusion_quand(x.created_at), 'titre', 'Relire et publier « ' || x.titre || ' »',
      'texte', 'Elle n’est pas encore en ligne. Relisez le texte et l’image, puis publiez.',
      'contenu', jsonb_build_object('objet', 'publication', 'id', x.id, 'titre', x.titre, 'texte', x.resume, 'image', x.image_url),
      'action', jsonb_build_object('mot', 'Relire et publier', 'publier', true));
  end loop;

  -- 4. À la une : vide, ou un contenu qui arrive à sa date de fin dans les 48 h
  if v_actifs = 0 then
    v_cle := 'une:vide:' || j;
    if not _diffusion_fait(v_cle) then
      cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'une_vide', 'ordre', 2, 'mot', 'À la une',
        'titre', 'À la une est vide', 'texte', 'Choisissez jusqu’à 3 contenus, avec une date de fin : ils passent en tête des Nouvelles.',
        'action', jsonb_build_object('mot', 'Choisir la une', 'vers', '#une'));
    end if;
  end if;
  for x in select u.id, u.objet, u.objet_id, u.fin,
                  coalesce((select titre from publications where id = u.objet_id), (select titre from evenements where id = u.objet_id),
                           (select titre from ressources where id = u.objet_id), (select titre from offres_pro where id = u.objet_id)) titre
             from accueil_une u where _une_active(u) and u.fin is not null and u.fin < now() + interval '48 hours' order by u.fin loop
    v_cle := 'une:' || x.id || ':fin:' || to_char(x.fin, 'YYYYMMDD');
    continue when _diffusion_fait(v_cle);
    cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'une_echeance', 'ordre', 2, 'mot', 'À la une',
      'precision', 'fin ' || _diffusion_quand(x.fin - interval '1 second'),
      'titre', '« ' || coalesce(x.titre, 'Un contenu') || ' » quitte la une ' || _diffusion_quand(x.fin - interval '1 second'),
      'texte', 'Prolongez-le, ou choisissez ce qui le remplace.', 'action', jsonb_build_object('mot', 'Prolonger ou remplacer', 'vers', '#une'));
  end loop;

  -- 5. Messages aux membres : rendez-vous des 21 prochains jours (annonce, une semaine avant, la veille) ; messages proposés au bureau
  for x in select e.id, e.titre, e.debut, e.slug, e.public, e.lieu from evenements e
            where e.statut = 'publie' and not _titre_essai(e.titre) and not _diffusion_reservee(e) and e.debut > now() and e.debut < now() + interval '21 days'
              and not exists (select 1 from annonces_bonne_nouvelle b where b.evenement_id = e.id)
              and (e.public or e.inscriptions_ouvertes)
            order by e.debut limit 6 loop
    v_jours := (x.debut at time zone 'Europe/Paris')::date - j;
    v_etape := case when v_jours <= 1 then 'veille' when v_jours <= 7 then 'semaine' else 'annonce' end;
    v_cle := 'msg:' || x.id || ':' || v_etape;
    continue when _diffusion_fait(v_cle) or exists (select 1 from diffusion_messages m where m.cle = v_cle and m.statut <> 'abandonne');
    cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'message_a_preparer', 'ordre', case v_etape when 'veille' then 1 else 3 end, 'mot', 'Message aux membres',
      'precision', case v_jours when 0 then 'aujourd’hui' when 1 then 'demain' else 'dans ' || v_jours || ' jours' end,
      'titre', case v_etape when 'annonce' then 'Annoncer « ' || x.titre || ' » aux membres'
                            when 'semaine' then 'Rappel une semaine avant : « ' || x.titre || ' »'
                            else 'Rappel la veille aux inscrits : « ' || x.titre || ' »' end,
      'texte', case when v_bureau then 'Le texte est prêt à relire. Envoyé maintenant ; la nuit (21 h – 8 h), la notification attend 8 h.'
                    else 'Le texte est prêt à relire. Vous le proposez ; le bureau l’envoie.' end,
      'evenement', jsonb_build_object('id', x.id, 'titre', x.titre, 'debut', x.debut, 'slug', x.slug, 'lieu', x.lieu),
      'brouillon', jsonb_build_object(
        'titre', left(case v_etape when 'annonce' then x.titre || ' : ' || to_char(x.debut at time zone 'Europe/Paris', 'DD/MM')
                                   when 'semaine' then 'Dans une semaine : ' || x.titre else 'Demain : ' || x.titre end, 120),
        'corps', left(concat_ws(' ', case v_etape when 'veille' then 'C’est demain' else 'Rendez-vous le ' || to_char(x.debut at time zone 'Europe/Paris', 'DD/MM') end
                                       || ' à ' || replace(to_char(x.debut at time zone 'Europe/Paris', 'FMHH24" h "MI'), ' h 00', ' h')
                                       || coalesce(', ' || x.lieu, '') || '.',
                                 case v_etape when 'veille' then 'Votre billet est dans votre espace.' else 'Inscrivez-vous dans votre espace : un toucher suffit.' end), 300),
        'cible', case when v_etape = 'veille' then 'activite' else 'tous' end,
        'valeur', case when v_etape = 'veille' then x.id::text end,
        -- communication (30/12) : la notification ouvre la fiche de l'activité (le forum aussi), plus l'Agenda général
        'url', _lien_activite(x.slug, x.public)),
      'action', jsonb_build_object('mot', 'Préparer le message', 'preparer', true));
  end loop;
  if v_bureau then
    for x in select m.* from diffusion_messages m where m.statut = 'propose' order by m.propose_le loop
      cartes := cartes || jsonb_build_object('cle', 'dm:' || x.id, 'genre', 'message_propose', 'ordre', 2, 'mot', 'Message aux membres',
        'precision', 'proposé par ' || coalesce(_bo_prenom(x.propose_par), 'la Communication') || ' ' || _diffusion_quand(x.propose_le),
        'titre', 'Relire et envoyer : « ' || x.titre || ' »', 'texte', coalesce(x.corps, ''),
        'message', jsonb_build_object('id', x.id, 'titre', x.titre, 'corps', x.corps, 'cible', x.cible, 'valeur', x.valeur, 'url', x.url),
        'action', jsonb_build_object('mot', 'Relire et envoyer', 'envoyer', true));
    end loop;
  end if;

  -- 6. Nouvelles et activités sans visuel ou sans texte (contenus publiés, pas les avis de décès ni les bonnes nouvelles : pas de photo sans accord)
  for x in
    select 'publication' objet, p.id, p.titre, p.image_url is null visuel_manque, nullif(btrim(coalesce(p.resume, '')), '') is null texte_manque, p.publie_le quand,
           p.resume texte, p.image_url image
      from publications p
     where p.publie and not _titre_essai(p.titre) and p.publie_le > now() - interval '30 days' and coalesce(p.rubrique, 'information') <> 'carnet'
       and coalesce(p.action_url, '') not like '/espace#organigramme/%'      -- la présentation d'une personne : pas de photo sans son accord
       and not exists (select 1 from deuil_dossiers d where d.publication_id = p.id or d.publication_site_id = p.id)
       and not exists (select 1 from annonces_bonne_nouvelle b where b.publication_id = p.id)
       and (p.image_url is null or nullif(btrim(coalesce(p.resume, '')), '') is null)
    union all
    select 'evenement', e.id, e.titre, e.photo_url is null and not (e.affiche is not null and e.affiche_statut = 'validee'),
           nullif(btrim(coalesce(e.accroche, '')), '') is null, e.debut, e.accroche, e.photo_url
      from evenements e
     where e.statut = 'publie' and not _titre_essai(e.titre) and not _diffusion_reservee(e) and e.debut > now() and e.debut < now() + interval '60 days'
       and not exists (select 1 from annonces_bonne_nouvelle b where b.evenement_id = e.id)
       and ((e.photo_url is null and not (e.affiche is not null and e.affiche_statut = 'validee')) or nullif(btrim(coalesce(e.accroche, '')), '') is null)
    order by 6
  loop
    v_cle := x.objet || ':' || x.id || ':habiller';
    continue when _diffusion_fait(v_cle);
    v_sans := v_sans + 1;
    continue when v_sans > 6;
    cartes := cartes || jsonb_build_object('cle', v_cle, 'genre', 'sans_visuel', 'ordre', 5, 'mot', case x.objet when 'evenement' then 'Activité' else 'Nouvelle' end,
      'precision', case when x.visuel_manque and x.texte_manque then 'sans visuel ni texte' when x.visuel_manque then 'sans visuel' else 'sans texte' end,
      'titre', case when x.visuel_manque then 'Ajouter un visuel à « ' || x.titre || ' »' else 'Écrire le texte de « ' || x.titre || ' »' end,
      'texte', case when x.visuel_manque then 'Une vraie photo ou l’affiche validée. Sans elle, le visuel de marque s’affiche (jamais d’illustration fabriquée).'
                    else 'Deux phrases simples : ce que c’est, pour qui, où et quand.' end,
      'contenu', jsonb_build_object('objet', x.objet, 'id', x.id, 'titre', x.titre, 'texte', x.texte, 'image', x.image),
      'action', jsonb_build_object('mot', case when x.visuel_manque then 'Ajouter un visuel' else 'Écrire le texte' end, 'habiller', true));
  end loop;
  if v_sans > 6 then
    cartes := cartes || jsonb_build_object('cle', 'sans_visuel:reste:' || j, 'genre', 'sans_visuel_reste', 'ordre', 6, 'mot', 'Nouvelles',
      'titre', (v_sans - 6) || ' autres contenus sans visuel ou sans texte', 'texte', 'Ils apparaîtront ici au fur et à mesure.',
      'action', jsonb_build_object('mot', 'C’est noté', 'marquer', true));
  end if;

  -- 7. Contenus à trier (propositions de ressources, contenus à revoir) : mêmes lectures que l'écran de tri
  begin select count(*) into v_trier from a_trier(null); exception when others then v_trier := 0; end;
  begin select count(*) into v_revoir from a_revoir(30); exception when others then v_revoir := 0; end;
  if v_trier + v_revoir > 0 then
    cartes := cartes || jsonb_build_object('cle', 'trier:' || j, 'genre', 'a_trier', 'ordre', 6, 'mot', 'Contenus',
      'precision', (v_trier + v_revoir) || case when v_trier + v_revoir > 1 then ' contenus' else ' contenu' end,
      'titre', case when v_trier + v_revoir > 1 then (v_trier + v_revoir) || ' contenus à trier' else 'Un contenu à trier' end,
      'texte', 'Propositions de bons plans et contenus à revoir : gardez, corrigez ou écartez.',
      'action', jsonb_build_object('mot', 'Trier', 'vers', '#trier'));
  end if;

  -- Calendrier de la semaine : rendez-vous, dates des deuils diffusés, fins de « à la une », messages conseillés ou proposés, envois faits
  for d in select generate_series(j, j + 6, interval '1 day')::date loop
    select jsonb_build_object('jour', d, 'mots', _bo_date_mots(d), 'aujourdhui', d = j, 'items', coalesce(jsonb_agg(z.i order by z.t, z.o), '[]')) into jour from (
      select jsonb_build_object('genre', 'rdv', 'titre', e.titre, 'heure', replace(to_char(e.debut at time zone 'Europe/Paris', 'FMHH24" h "MI'), ' h 00', ' h')) i,
             e.debut t, 1 o
        from evenements e where e.statut = 'publie' and not _titre_essai(e.titre) and not _diffusion_reservee(e) and (e.debut at time zone 'Europe/Paris')::date = d
      union all
      select jsonb_build_object('genre', 'une_fin', 'titre', 'Fin de la une : ' || coalesce((select titre from publications where id = u.objet_id),
                (select titre from evenements where id = u.objet_id), 'un contenu')), u.fin, 2
        from accueil_une u where _une_active(u) and u.fin is not null and ((u.fin - interval '1 second') at time zone 'Europe/Paris')::date = d
      union all
      select jsonb_build_object('genre', 'message', 'titre', case when ((e.debut at time zone 'Europe/Paris')::date - d) = 1 then 'Rappel la veille : ' else 'Rappel à une semaine : ' end || e.titre),
             d::timestamp at time zone 'Europe/Paris' + interval '10 hours', 3
        from evenements e where e.statut = 'publie' and not _titre_essai(e.titre) and not _diffusion_reservee(e) and e.debut > now()
         and ((e.debut at time zone 'Europe/Paris')::date - d) in (1, 7) and (e.public or e.inscriptions_ouvertes)
         and not exists (select 1 from annonces_bonne_nouvelle b where b.evenement_id = e.id)
      union all
      select jsonb_build_object('genre', 'deuil', 'titre', _deuil_libelle_date(dd.nature) || ' pour ' || coalesce(o.defunt_nom, 'un défunt')
                                || coalesce(', ' || dd.ville, ''), 'heure', replace(to_char(dd.heure, 'FMHH24" h "MI'), ' h 00', ' h')),
             (dd.jour::timestamp + coalesce(dd.heure, time '12:00')) at time zone 'Europe/Paris', 1
        from deuil_dates dd join deuil_dossiers o on o.id = dd.dossier_id
       where o.avis_statut = 'diffuse' and dd.jour = d
      union all
      select jsonb_build_object('genre', 'propose', 'titre', 'Message proposé : ' || m.titre), m.propose_le, 4
        from diffusion_messages m where m.statut = 'propose' and d = j
      union all
      select jsonb_build_object('genre', 'envoye', 'titre', 'Envoyé : ' || g.titre || ' (' || g.nb || ')'), g.le, 5
        from envois_groupes g where (g.le at time zone 'Europe/Paris')::date = d
      union all
      -- communication (30/12) : les envois programmés, à leur jour et à leur heure
      select jsonb_build_object('genre', 'programme', 'titre', 'Programmé : ' || m.titre,
                                'heure', replace(to_char(m.programme_le at time zone 'Europe/Paris', 'FMHH24" h "MI'), ' h 00', ' h')), m.programme_le, 4
        from diffusion_messages m where m.statut = 'programme' and (m.programme_le at time zone 'Europe/Paris')::date = d
    ) z;
    semaine := semaine || jour;
  end loop;

  select coalesce(jsonb_agg(c order by (c->>'ordre')::int, c->>'cle'), '[]') into cartes from jsonb_array_elements(cartes) c;
  return jsonb_build_object('peut_envoyer', v_bureau, 'une', jsonb_build_object('actifs', v_actifs, 'places', greatest(3 - v_actifs, 0)),
                            'cartes', cartes, 'semaine', semaine);
end $function$;

CREATE OR REPLACE FUNCTION public.remercier_participants(p_evenement uuid, p_texte text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- communication (30/12) : la notification ouvre la fiche de l'activité
declare e evenements; t text := btrim(coalesce(p_texte, '')); ids uuid[]; n int;
begin
  if not _informe_evenement(p_evenement) then raise exception 'Réservé aux organisateurs de cette activité.'; end if;
  select * into e from evenements where id = p_evenement;
  if e.id is null then raise exception 'Activité introuvable.'; end if;
  if e.debut > now() then raise exception 'Les remerciements s''envoient après l''activité.'; end if;
  if length(t) < 5 then raise exception 'Écrivez quelques mots de remerciement.'; end if;
  insert into evenement_messages (evenement_id, texte, important, merci) values (e.id, left(t, 2000), false, true);
  select array_agg(distinct i.profil_id) into ids from inscriptions i
   where i.evenement_id = e.id and i.annulee_le is null and i.profil_id is not null
     and (i.pointe_le is not null or exists (select 1 from presences x where x.inscription_id = i.id and x.present));
  n := notifier(ids, 'evenement.merci', left('Merci d''être venus · ' || e.titre, 120), t,
                _lien_activite(e.slug, e.public), 'merci:' || e.id::text, 1::smallint, false);
  return coalesce(n, 0);
end $function$;

CREATE OR REPLACE FUNCTION public._notif_activite_annulee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- communication (30/12) : la notification ouvre la fiche de l'activité
begin
  begin
    perform notifier(array(select distinct i.profil_id from inscriptions i
                            where i.evenement_id = new.id and i.annulee_le is null and i.profil_id is not null
                              and not i.essai),   -- essai (v9_demo_inscriptions_essai) : pas d'alerte pour un essai
      'activite.annulee', 'Activité annulée',
      new.titre || ', prévue le ' || to_char(new.debut at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI'),
      _lien_activite(new.slug, new.public), 'evenement:' || new.id || ':annule', 2::smallint);
  exception when others then raise log '_notif_activite_annulee : %', sqlerrm;
  end;
  return null;
end $function$;

-- Données : messages préparés et notifications déjà parties pointant vers l'Agenda général → la fiche de l'activité
update public.diffusion_messages m set url = _lien_evenement(substring(m.cle from '^msg:([0-9a-f-]{36}):')::uuid)
 where m.statut in ('propose', 'programme', 'envoye') and m.cle ~ '^msg:[0-9a-f-]{36}:'
   and m.url is distinct from _lien_evenement(substring(m.cle from '^msg:([0-9a-f-]{36}):')::uuid)
   and exists (select 1 from evenements e where e.id = substring(m.cle from '^msg:([0-9a-f-]{36}):')::uuid);
update public.envois_groupes g set url = m.url
  from public.diffusion_messages m
 where m.envoi_id = g.id and m.cle ~ '^msg:[0-9a-f-]{36}:' and g.url = '/espace#agenda' and m.url <> '/espace#agenda';
update public.envois_groupes g set url = _lien_evenement(g.valeur::uuid)
 where g.cible = 'activite' and g.url in ('/espace', '/espace#agenda') and g.valeur ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
update public.notifications n set url = g.url
  from public.envois_groupes g
 where n.cle = 'envoi:' || g.id and n.url in ('/espace', '/espace#agenda') and g.url not in ('/espace', '/espace#agenda');
update public.notifications n set url = _lien_evenement(substring(n.cle from '^merci:([0-9a-f-]{36})$')::uuid)
 where n.cle ~ '^merci:[0-9a-f-]{36}$' and n.url = '/espace#agenda';
update public.notifications n set url = _lien_evenement(substring(n.cle from '^evenement:([0-9a-f-]{36}):annule$')::uuid)
 where n.cle ~ '^evenement:[0-9a-f-]{36}:annule$' and n.url = '/espace#agenda';

-- =====================================================================================
-- 3. Culture : tri des langues et des villages, Ma journée, historique des mots, actions en masse, Kasuumay
-- =====================================================================================
/** Le tri des langues et des villages : le bureau (gouvernement, secrétariat) et le pôle Culture (sauf la jeune relève). */
create or replace function public._culture_listes()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (est_gouvernement() or est_secretariat() or peut_creer_pour_pole('culture'));
$$;
/** La direction du pôle Culture (responsable, adjoint) et la présidence : publier, retirer ou supprimer plusieurs mots à la fois,
 *  supprimer un mot. Les chargés de mission publient, corrigent et retirent un mot à la fois. */
create or replace function public._culture_direction()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (dirige_le_pole('culture') or est_direction_bureau());
$$;

CREATE OR REPLACE FUNCTION public.liste_langues()
 RETURNS TABLE(code text, libelle text, parent text, valide boolean, alias text[], membres integer, nb integer, cree_le timestamp with time zone, propose_par_nom text, sensible boolean, ecartee boolean, ecartee_le timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  return query
    select l.code, l.libelle, l.parent, l.valide, l.alias,
           case when l.sensible then null else (select count(*)::int from profils p where l.code = any(p.langues_codes)) end, l.nb, l.cree_le,
           -- communication (30/12) : langue « sensible » (langue des signes…) : le nom de qui l'a proposée reste au bureau
           case when l.sensible and not (est_gouvernement() or est_secretariat()) then null
                else (select nullif(btrim(coalesce(p.prenom, '') || ' ' || coalesce(p.nom, '')), '') from profils p where p.id = l.propose_par) end,
           l.sensible, l.ecartee_le is not null, l.ecartee_le
      from ref_langues l
     order by (l.ecartee_le is not null), l.valide, l.ordre, l.libelle;
end $function$

;

CREATE OR REPLACE FUNCTION public.valider_langue(p_code text, p_libelle text DEFAULT NULL::text, p_parent text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare ancien text;
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  select libelle into ancien from ref_langues where code = p_code;
  if ancien is null then raise exception 'Langue introuvable.'; end if;
  if nullif(btrim(p_parent), '') is not null and (p_parent = p_code or not exists (select 1 from ref_langues where code = p_parent and valide)) then
    raise exception 'Langue mère introuvable.';
  end if;
  if nullif(btrim(p_libelle), '') is not null and exists (select 1 from ref_langues where cle = village_cle(p_libelle) and code <> p_code) then
    raise exception 'Cette langue existe déjà : fusionnez plutôt les deux.';
  end if;
  update ref_langues set valide = true, ecartee_le = null, ecartee_par = null,
    libelle = coalesce(nullif(btrim(p_libelle), ''), libelle),
    parent  = case when p_parent is null then parent else nullif(btrim(p_parent), '') end,
    ordre   = case when ordre >= 500 then 100 else ordre end,
    alias   = case when nullif(btrim(p_libelle), '') is not null and village_cle(p_libelle) <> village_cle(ancien)
                    and not ancien = any(alias) then array_append(alias, ancien) else alias end
  where code = p_code;
end $function$

;

CREATE OR REPLACE FUNCTION public.ecarter_langue(p_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r ref_langues;
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  select * into r from ref_langues where code = p_code;
  if r.code is null then raise exception 'Langue introuvable.'; end if;
  if r.valide then raise exception 'Une langue validée se fusionne, elle ne s’écarte pas.'; end if;
  if r.ecartee_le is not null then return; end if;
  update ref_langues set ecartee_le = now(), ecartee_par = auth.uid() where code = p_code;
  perform notifier(array(select p.id from profils p where p_code = any(p.langues_codes)), 'liste.langue_ecartee',
    'Une langue de votre fiche n’a pas été retenue',
    'Votre langue « ' || r.libelle || ' » n’a pas été retenue dans la liste. Elle reste dans votre fiche, visible de vous seul : vous pouvez la corriger ou la préciser.',
    '/espace', 'langue-ecartee:' || p_code, 0::smallint, false);
end $function$

;

CREATE OR REPLACE FUNCTION public.fusionner_langues(p_garder text, p_retirer text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare r ref_langues;
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  if p_garder = p_retirer then raise exception 'Choisissez deux langues différentes.'; end if;
  if p_retirer = 'autre' then raise exception '« Autre langue » ne se fusionne pas.'; end if;
  select * into r from ref_langues where code = p_retirer;
  if r.code is null or not exists (select 1 from ref_langues where code = p_garder) then raise exception 'Langue introuvable.'; end if;
  update profils set langues_codes = (select array_agg(distinct x) from unnest(array_replace(langues_codes, p_retirer, p_garder)) x)
    where p_retirer = any(langues_codes);
  update ref_langues set parent = p_garder where parent = p_retirer;
  update ref_langues set alias = (select coalesce(array_agg(distinct a), '{}') from unnest(alias || r.alias || array[r.libelle]) a where village_cle(a) is distinct from cle),
                         nb = nb + r.nb
    where code = p_garder;
  delete from ref_langues where code = p_retirer;
end $function$

;

CREATE OR REPLACE FUNCTION public.retablir_langue(p_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  update ref_langues set ecartee_le = null, ecartee_par = null where code = p_code;
  if not found then raise exception 'Langue introuvable.'; end if;
end $function$

;

CREATE OR REPLACE FUNCTION public.liste_villages()
 RETURNS TABLE(id integer, nom text, commune text, valide boolean, alias text[], familles integer, personnes integer, cree_le timestamp with time zone, region text, pays text, a_verifier boolean, propose_par_nom text, ecarte boolean, ecarte_le timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  return query
    select v.id, v.nom, v.commune, v.valide, v.alias,
           (select count(*)::int from profils p where p.village_id = v.id or p.village2_id = v.id),
           (select count(*)::int from personnes x where x.village_id = v.id or x.village2_id = v.id),
           v.created_at, v.region, v.pays, v.a_verifier,
           (select nullif(btrim(coalesce(p.prenom, '') || ' ' || coalesce(p.nom, '')), '') from profils p where p.id = v.propose_par),
           v.ecarte_le is not null, v.ecarte_le
      from villages v order by (v.ecarte_le is not null), v.valide, v.nom;
end $function$

;

CREATE OR REPLACE FUNCTION public.valider_village(p_id integer, p_nom text DEFAULT NULL::text, p_commune text DEFAULT NULL::text, p_pays text DEFAULT NULL::text, p_region text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare ancien text;
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  select nom into ancien from villages where id = p_id;
  if ancien is null then raise exception 'Village introuvable.'; end if;
  update villages set valide = true, a_verifier = false, ecarte_le = null, ecarte_par = null,
    nom     = coalesce(nullif(btrim(p_nom), ''), nom),
    commune = coalesce(nullif(btrim(p_commune), ''), commune),
    pays    = coalesce(nullif(btrim(p_pays), ''), pays),
    region  = coalesce(nullif(btrim(p_region), ''), region),
    alias   = case when nullif(btrim(p_nom), '') is not null and village_cle(p_nom) <> village_cle(ancien)
                    and not ancien = any(alias) then array_append(alias, ancien) else alias end
  where id = p_id;
  update profils set village = (select nom from villages where id = p_id) where village_id = p_id;
end $function$

;

CREATE OR REPLACE FUNCTION public.ecarter_village(p_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v villages;
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  select * into v from villages where id = p_id;
  if v.id is null then raise exception 'Village introuvable.'; end if;
  if v.valide then raise exception 'Un village validé se fusionne, il ne s’écarte pas.'; end if;
  if v.ecarte_le is not null then return; end if;
  update villages set ecarte_le = now(), ecarte_par = auth.uid(), a_verifier = false where id = p_id;
  perform notifier(array(select p.id from profils p where p_id in (p.village_id, p.village2_id)), 'liste.village_ecarte',
    'Un village de votre fiche n’a pas été retenu',
    'Votre village « ' || v.nom || ' » n’a pas été retenu dans la liste. Il reste dans votre fiche, visible de vous seul : vous pouvez le corriger ou le préciser.',
    '/espace', 'village-ecarte:' || p_id, 0::smallint, false);
end $function$

;

CREATE OR REPLACE FUNCTION public.fusionner_villages(p_garder integer, p_retirer integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r villages;
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  if p_garder = p_retirer then raise exception 'Choisissez deux villages différents.'; end if;
  select * into r from villages where id = p_retirer;
  if r.id is null or not exists (select 1 from villages where id = p_garder) then raise exception 'Village introuvable.'; end if;
  update profils set village_id = p_garder where village_id = p_retirer;
  update profils set village2_id = p_garder where village2_id = p_retirer;
  update personnes set village_id = p_garder where village_id = p_retirer;
  update personnes set village2_id = p_garder where village2_id = p_retirer;
  delete from villages where id = p_retirer;
  update villages set alias = (select array_agg(distinct a) from unnest(alias || r.alias || array[r.nom]) a),
                      commune = coalesce(commune, r.commune), pays = coalesce(pays, r.pays), region = coalesce(region, r.region)
   where id = p_garder;
end $function$

;

CREATE OR REPLACE FUNCTION public.retablir_village(p_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not _culture_listes() then raise exception 'Réservé au bureau et au pôle Culture.' using errcode = '42501'; end if;
  update villages set ecarte_le = null, ecarte_par = null, a_verifier = true where id = p_id and ecarte_le is not null;
  if not found then raise exception 'Village introuvable ou non écarté.'; end if;
end $function$

;

CREATE OR REPLACE FUNCTION public.proposer_langue(p_libelle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
-- communication (30/12) : la casse de la personne est gardée (« Kriol de Ziguinchor », plus « Kriol De Ziguinchor ») ; le pôle Culture trie
declare c text := village_cle(p_libelle); r ref_langues; bureau boolean := est_gouvernement() or est_secretariat() or peut_creer_pour_pole('culture');   -- communication (30/12) : le pôle Culture valide les langues
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour ajouter une langue.'; end if;
  if c is null or char_length(btrim(coalesce(p_libelle, ''))) < 2 or char_length(btrim(p_libelle)) > 60 then
    raise exception 'Écrivez le nom de la langue (2 à 60 lettres).';
  end if;
  select * into r from ref_langues where cle = c or code = c
     or exists (select 1 from unnest(alias) a where village_cle(a) = c) order by valide desc limit 1;
  if r.code is not null then
    update ref_langues set nb = nb + 1 where code = r.code;
    return jsonb_build_object('code', r.code, 'libelle', r.libelle, 'valide', r.valide, 'nouvelle', false);
  end if;
  if not bureau and (select count(*) from ref_langues where propose_par = auth.uid() and not valide) >= 10 then
    raise exception 'Vous avez déjà proposé plusieurs langues : le pôle Culture et le bureau les vérifient avant d’en ajouter d’autres.';
  end if;
  -- (une langue écartée retapée est renvoyée telle quelle ci-dessus : elle reste masquée, seule la personne la voit)
  insert into ref_langues (code, libelle, ordre, valide, propose_par, nb, sensible)
    values ('x_' || left(c, 40), left(upper(left(btrim(p_libelle), 1)) || substr(btrim(p_libelle), 2), 60), case when bureau then 100 else 500 end, bureau, auth.uid(), 1,
            _langue_sensible(p_libelle) or _langue_sensible(c))
    on conflict (code) do update set nb = ref_langues.nb + 1
    returning * into r;
  return jsonb_build_object('code', r.code, 'libelle', r.libelle, 'valide', r.valide, 'nouvelle', true);
end $function$;

CREATE OR REPLACE FUNCTION public.listes_a_traiter()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- communication (30/12) : le pôle Culture voit les langues et les villages ; les autres listes restent au bureau
  select case when est_gouvernement() or est_secretariat() then jsonb_build_object(
    'langues',  (select count(*) from ref_langues where not valide and ecartee_le is null),
    'villages', (select count(*) from villages where not valide and ecarte_le is null),
    'autres',   (select count(*) from ref_valeurs where not valide and ecartee_le is null))
  when _culture_listes() then jsonb_build_object(
    'langues',  (select count(*) from ref_langues where not valide and ecartee_le is null),
    'villages', (select count(*) from villages where not valide and ecarte_le is null),
    'autres',   null) end
$function$;

/** Ma journée du pôle Culture : mots à vérifier, langues et villages à trier. Rien pour qui n'est pas du pôle. */
create or replace function public.taches_culture()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null and exists (select 1 from pole_membres m where m.profil_id = auth.uid() and m.pole_id = 'culture' and m.fonction <> 'jeune_releve')
  then jsonb_build_object(
    'mots', (select count(*) from mots_joola where not publie and statut in ('propose', 'a_verifier')),
    'mots_membres', (select count(*) from mots_joola where not publie and statut in ('propose', 'a_verifier') and propose_par is not null),
    'plus_ancien', (select min(created_at) from mots_joola where not publie and statut in ('propose', 'a_verifier') and propose_par is not null),
    'langues', (select count(*) from ref_langues where not valide and ecartee_le is null),
    'villages', (select count(*) from villages where not valide and ecarte_le is null),
    'direction', _culture_direction()) end
$$;

-- Historique de chaque mot : qui, quand, avant / après (seulement les champs changés) ---------------------------------
create table if not exists public.mots_joola_historique (
  id bigint generated always as identity primary key,
  mot_id uuid not null,
  action text not null check (action in ('creation', 'modification', 'suppression')),
  champs jsonb not null default '{}'::jsonb,
  par uuid,
  par_nom text,
  le timestamptz not null default now()
);
create index if not exists mots_joola_historique_mot_idx on public.mots_joola_historique (mot_id, le desc);
alter table public.mots_joola_historique enable row level security;
drop policy if exists r_mots_historique on public.mots_joola_historique;
create policy r_mots_historique on public.mots_joola_historique for select using (gere_mots_joola());
revoke all on public.mots_joola_historique from public, anon, authenticated;
grant select on public.mots_joola_historique to authenticated;

-- Le texte d'origine du membre : gardé dans l'entrée « création » de l'historique (lisible du pôle Culture seulement), jamais réécrit.
-- (Une 1re version le mettait dans une colonne mots_joola.proposition, lisible des visiteurs : retirée.)
drop trigger if exists mot_proposition on public.mots_joola;
drop function if exists public._mots_joola_proposition();
alter table public.mots_joola drop column if exists proposition;

create or replace function public._mots_joola_historiser()
returns trigger language plpgsql security definer set search_path = public as $$
declare a jsonb; b jsonb; c jsonb := '{}'::jsonb; k text;
begin
  if tg_op = 'INSERT' then
    insert into mots_joola_historique (mot_id, action, champs, par, par_nom)
    values (new.id, 'creation', jsonb_strip_nulls(jsonb_build_object('mot', new.mot, 'sens', new.sens, 'usage', new.usage, 'reponse', new.reponse,
              'variante', new.variante, 'categorie', new.categorie, 'publie', new.publie, 'statut', new.statut,
              'proposition', case when new.propose_par is not null then true end)),
            auth.uid(), nom_affiche(auth.uid()));
    return null;
  end if;
  if tg_op = 'DELETE' then
    insert into mots_joola_historique (mot_id, action, champs, par, par_nom)
    values (old.id, 'suppression', jsonb_strip_nulls(jsonb_build_object('mot', old.mot, 'sens', old.sens, 'usage', old.usage, 'publie', old.publie)),
            auth.uid(), nom_affiche(auth.uid()));
    return null;
  end if;
  a := to_jsonb(old); b := to_jsonb(new);
  foreach k in array array['mot','sens','usage','reponse','categorie','publie','ordre','variante','source','note_culture','statut'] loop
    if (a->k) is distinct from (b->k) then c := c || jsonb_build_object(k, jsonb_build_object('avant', a->k, 'apres', b->k)); end if;
  end loop;
  if c <> '{}'::jsonb then
    insert into mots_joola_historique (mot_id, action, champs, par, par_nom) values (new.id, 'modification', c, auth.uid(), nom_affiche(auth.uid()));
  end if;
  return null;
end $$;
drop trigger if exists mot_historique on public.mots_joola;
create trigger mot_historique after insert or update or delete on public.mots_joola for each row execute function public._mots_joola_historiser();

-- Plusieurs mots à la fois (publier, retirer, supprimer) : la direction du pôle seulement, même par l'API --------------
create or replace function public._mots_joola_garde_masse()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null or _culture_direction() then return null; end if;     -- maintenance (lots SQL), direction du pôle
  if tg_op = 'DELETE' then
    select count(*) into n from ancien;
  else
    -- toute modification (sens, usage, état, publication…) de plus d'un mot dans la même requête
    select count(*) into n from nouveau x join ancien o on o.id = x.id where (to_jsonb(x) - 'updated_at') is distinct from (to_jsonb(o) - 'updated_at');
  end if;
  if n > 1 then
    raise exception 'Modifier, publier, retirer ou supprimer plusieurs mots à la fois est réservé à la direction du pôle Culture (un mot à la fois sinon).' using errcode = '42501';
  end if;
  return null;
end $$;
drop trigger if exists mots_garde_masse_maj on public.mots_joola;
drop trigger if exists mots_garde_masse_suppr on public.mots_joola;
create trigger mots_garde_masse_maj after update on public.mots_joola referencing old table as ancien new table as nouveau
  for each statement execute function public._mots_joola_garde_masse();
create trigger mots_garde_masse_suppr after delete on public.mots_joola referencing old table as ancien
  for each statement execute function public._mots_joola_garde_masse();
-- (R-C1) publier plusieurs mots par une seule insertion : réservé à la direction du pôle (publication unitaire sinon)
create or replace function public._mots_joola_garde_insertion()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null or _culture_direction() then return null; end if;
  select count(*) into n from nouveau where publie;
  if n > 1 then
    raise exception 'Publier plusieurs mots à la fois est réservé à la direction du pôle Culture (un mot à la fois sinon).' using errcode = '42501';
  end if;
  return null;
end $$;
drop trigger if exists mots_garde_masse_ins on public.mots_joola;
create trigger mots_garde_masse_ins after insert on public.mots_joola referencing new table as nouveau
  for each statement execute function public._mots_joola_garde_insertion();

-- Supprimer un mot : la direction du pôle (les chargés de mission retirent un mot : il repasse en brouillon)
drop policy if exists w_mots on public.mots_joola;
drop policy if exists i_mots on public.mots_joola;
drop policy if exists u_mots on public.mots_joola;
drop policy if exists d_mots on public.mots_joola;
create policy i_mots on public.mots_joola for insert with check (gere_mots_joola());
create policy u_mots on public.mots_joola for update using (gere_mots_joola()) with check (gere_mots_joola());
create policy d_mots on public.mots_joola for delete using (gere_mots_joola() and _culture_direction());

/** Modifier un mot sans écraser le travail d'un autre : seuls les champs changés (p_apres ≠ p_avant) sont écrits, et un champ
 *  changé entre-temps par quelqu'un d'autre est refusé (avec son nom). Publier exige le sens ; publier = valider. */
create or replace function public.modifier_mot_joola(p_id uuid, p_avant jsonb, p_apres jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur mots_joola; cj jsonb; ch jsonb := '{}'::jsonb; k text; conflits text[] := '{}'; r mots_joola; qui text;
        libelles constant jsonb := '{"mot":"le mot","sens":"le sens","usage":"« Quand le dire »","reponse":"la réponse","categorie":"la catégorie",
          "publie":"la publication","ordre":"l’ordre","variante":"la variante","source":"la source","note_culture":"le mot pour la personne","statut":"l’état"}';
begin
  if not gere_mots_joola() then raise exception 'Réservé au pôle Culture.' using errcode = '42501'; end if;
  select * into cur from mots_joola where id = p_id for update;
  if cur.id is null then raise exception 'Ce mot n’existe plus.'; end if;
  cj := to_jsonb(cur);
  for k in select jsonb_object_keys(coalesce(p_apres, '{}'::jsonb)) loop
    continue when not libelles ? k;
    continue when (p_apres->k) is not distinct from (coalesce(p_avant, '{}'::jsonb)->k);   -- pas touché par moi
    if (cj->k) is distinct from (coalesce(p_avant, '{}'::jsonb)->k) and (cj->k) is distinct from (p_apres->k) then
      conflits := conflits || (libelles->>k);
    else
      ch := ch || jsonb_build_object(k, p_apres->k);
    end if;
  end loop;
  if cardinality(conflits) > 0 then
    select par_nom into qui from mots_joola_historique where mot_id = p_id and action = 'modification' order by le desc limit 1;
    raise exception '% a changé % pendant que vous écriviez. Rouvrez le mot pour voir sa version, puis refaites votre modification.',
      coalesce(qui, 'Quelqu’un'), array_to_string(conflits, ', ') using hint = 'dk_conflit_mot';
  end if;
  if ch = '{}'::jsonb then return jsonb_build_object('ok', true, 'change', false, 'publie', cur.publie); end if;
  if ch ? 'mot' and nullif(btrim(ch->>'mot'), '') is null then raise exception 'Écrivez le mot en joola.'; end if;
  r := jsonb_populate_record(cur, cj || ch);
  if r.publie and nullif(btrim(coalesce(r.sens, '')), '') is null then raise exception 'Pour publier, écrivez aussi le sens en français.'; end if;
  if (ch->>'publie')::boolean is true then r.statut := 'valide'; end if;
  update mots_joola set mot = btrim(r.mot), sens = nullif(btrim(coalesce(r.sens, '')), ''), usage = nullif(btrim(coalesce(r.usage, '')), ''),
         reponse = nullif(btrim(coalesce(r.reponse, '')), ''), categorie = r.categorie, publie = r.publie, ordre = coalesce(r.ordre, 100),
         variante = nullif(btrim(coalesce(r.variante, '')), ''), source = nullif(btrim(coalesce(r.source, '')), ''),
         note_culture = nullif(btrim(coalesce(r.note_culture, '')), ''), statut = r.statut, updated_at = now()
   where id = p_id;
  return jsonb_build_object('ok', true, 'change', true, 'publie', r.publie, 'champs', (select jsonb_agg(x) from jsonb_object_keys(ch) x));
end $$;

/** Publier, retirer (repasse en brouillon) ou supprimer plusieurs mots : direction du pôle, après confirmation à l'écran. */
create or replace function public.mots_joola_en_masse(p_ids uuid[], p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int := 0; sans_sens int := 0;
begin
  if not _culture_direction() then raise exception 'Réservé à la direction du pôle Culture.' using errcode = '42501'; end if;
  if p_action not in ('publier', 'retirer', 'supprimer') then raise exception 'Action inconnue.'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'Choisissez au moins un mot.'; end if;
  if cardinality(p_ids) > 200 then raise exception '200 mots à la fois au plus.'; end if;
  if p_action = 'publier' then
    select count(*) into sans_sens from mots_joola where id = any(p_ids) and not publie and nullif(btrim(coalesce(sens, '')), '') is null;
    update mots_joola set publie = true, statut = 'valide', updated_at = now()
     where id = any(p_ids) and not publie and nullif(btrim(coalesce(sens, '')), '') is not null;
    get diagnostics n = row_count;
  elsif p_action = 'retirer' then
    update mots_joola set publie = false, updated_at = now() where id = any(p_ids) and publie;
    get diagnostics n = row_count;
  else
    delete from mots_joola where id = any(p_ids);
    get diagnostics n = row_count;
  end if;
  insert into journal (acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), nom_affiche(auth.uid()), 'mots joola en masse : ' || p_action, 'mots_joola', null, jsonb_build_object('n', n, 'demandes', cardinality(p_ids)));
  return jsonb_build_object('n', n, 'sans_sens', sans_sens);
end $$;

-- Orthographe unique « Kasuumay » (décision du président) : variantes corrigées dans le lexique publié et les réponses types.
-- Laissés tels quels : « Kasumay » refusé (non publié, sa note dit « forme écartée ») et la transcription phonétique « kɐsuumɐɐy ».
-- « Kasuumay » : les variantes de la source passent de l'usage (affiché) à la source (pour le pôle)
update public.mots_joola set
  usage = btrim(regexp_replace(usage, '\s*Variantes d''écriture dans la source : [^.]*\.', '')),
  source = concat_ws(' · ', nullif(source, ''), 'Variantes d''écriture dans la source : kasumaay, Kasuuméy')
 where mot = 'Kasuumay' and usage ~ 'Variantes d''écriture dans la source';
create or replace function pg_temp._kasuumay(t text) returns text language sql immutable as $k$
  select replace(regexp_replace(regexp_replace(t, '\mkas{1,2}u{1,2}ma{1,2}y\M', 'kasuumay', 'g'), '\mKas{1,2}u{1,2}ma{1,2}y\M', 'Kasuumay', 'g'), '« kasuumay', '« Kasuumay')
$k$;
update public.mots_joola set mot = pg_temp._kasuumay(mot), sens = pg_temp._kasuumay(sens), usage = pg_temp._kasuumay(usage),
       reponse = pg_temp._kasuumay(reponse), variante = pg_temp._kasuumay(variante)
 where statut <> 'refuse'
   and (mot, sens, usage, reponse, variante) is distinct from
       (pg_temp._kasuumay(mot), pg_temp._kasuumay(sens), pg_temp._kasuumay(usage), pg_temp._kasuumay(reponse), pg_temp._kasuumay(variante));
update public.guides_equipe set reponses_types = replace(reponses_types::text, 'Kasumay !', 'Kasuumay !')::jsonb
 where reponses_types::text like '%Kasumay !%';

-- =====================================================================================
-- 4. Mesure d'impact, sans traçage individuel : des compteurs par contenu et par jour, aucune personne, aucune adresse IP
-- =====================================================================================
create table if not exists public.mesures_contenus (
  objet text not null check (objet in ('publication', 'evenement')),
  objet_id uuid not null,
  jour date not null default ((now() at time zone 'Europe/Paris')::date),
  vues int not null default 0,
  inscriptions int not null default 0,     -- touchers « Je m'inscris » (la base compte à part les inscriptions faites)
  depuis_une int not null default 0,       -- ouvertures depuis « À la une »
  partages int not null default 0,         -- « Partager sur WhatsApp », « Copier le lien »
  primary key (objet, objet_id, jour)
);
alter table public.mesures_contenus add column if not exists minute timestamptz;           -- plafond anti-rafale
alter table public.mesures_contenus add column if not exists n_minute int not null default 0;
alter table public.mesures_contenus enable row level security;   -- aucune politique : lecture et écriture par les fonctions seulement
revoke all on public.mesures_contenus from anon, authenticated;
-- (R-C3) plafond par appareil : une empreinte salée du jour (adresse + navigateur + compte), jamais l'adresse elle-même ; le sel
-- change chaque jour et tout est effacé le lendemain : impossible de relier deux jours ni de retrouver une personne.
create table if not exists public.mesures_sel (jour date primary key, sel text not null);
create table if not exists public.mesures_passages (empreinte text not null, objet_id uuid not null, geste text not null, jour date not null,
  n int not null default 0, primary key (empreinte, objet_id, geste, jour));
alter table public.mesures_sel enable row level security;
alter table public.mesures_passages enable row level security;
revoke all on public.mesures_sel, public.mesures_passages from public, anon, authenticated;

/** Compter un geste sur un contenu publié (visiteur ou membre). Le navigateur ne compte une vue qu'une fois par visite. */
create or replace function public.compter_contenu(p_objet text, p_id uuid, p_geste text)
returns void language plpgsql security definer set search_path = public as $$
declare ok boolean; mn timestamptz := date_trunc('minute', now()); h jsonb; v_sel text; v_n int; j date := (now() at time zone 'Europe/Paris')::date;
begin
  if p_objet not in ('publication', 'evenement') or p_geste not in ('vue', 'inscription', 'une', 'partage') or p_id is null then return; end if;
  -- un seul geste compté par requête (une boucle dans un même appel ne gonfle rien)
  if coalesce(current_setting('dk.mesure_faite', true), '') = '1' then return; end if;
  perform set_config('dk.mesure_faite', '1', true);
  if p_objet = 'publication' then
    select p.publie and (p.public or auth.uid() is not null) into ok from publications p where p.id = p_id;
  else
    select e.statut = 'publie' and (e.public or auth.uid() is not null) and not _diffusion_reservee(e) into ok from evenements e where e.id = p_id;
  end if;
  if not coalesce(ok, false) then return; end if;
  -- (R-C3) trois gestes de chaque sorte par appareil, par contenu et par jour
  begin h := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb; exception when others then h := '{}'::jsonb; end;
  select m2.sel into v_sel from mesures_sel m2 where m2.jour = j;
  if v_sel is null then
    insert into mesures_sel (jour, sel) values (j, md5(gen_random_uuid()::text || clock_timestamp()::text)) on conflict (jour) do nothing;
    select m2.sel into v_sel from mesures_sel m2 where m2.jour = j;
    delete from mesures_sel where jour < j;
    delete from mesures_passages where jour < j;
  end if;
  insert into mesures_passages as x (empreinte, objet_id, geste, jour, n)
  values (md5(v_sel || '|' || coalesce(h->>'cf-connecting-ip', btrim(split_part(h->>'x-forwarded-for', ',', 1)), h->>'x-real-ip', '')
              || '|' || coalesce(h->>'user-agent', '') || '|' || coalesce(auth.uid()::text, '')), p_id, p_geste, j, 1)
  on conflict (empreinte, objet_id, geste, jour) do update set n = x.n + 1
  returning x.n into v_n;
  if v_n > 3 then return; end if;
  insert into mesures_contenus as m (objet, objet_id, vues, inscriptions, depuis_une, partages, minute, n_minute)
  values (p_objet, p_id, (p_geste = 'vue')::int, (p_geste = 'inscription')::int, (p_geste = 'une')::int, (p_geste = 'partage')::int, mn, 1)
  on conflict (objet, objet_id, jour) do update set
    vues = m.vues + excluded.vues, inscriptions = m.inscriptions + excluded.inscriptions,
    depuis_une = m.depuis_une + excluded.depuis_une, partages = m.partages + excluded.partages,
    minute = mn, n_minute = case when m.minute = mn then m.n_minute + 1 else 1 end
  where m.minute is distinct from mn or m.n_minute < 120;      -- au-delà de 120 gestes par minute sur un contenu : ignorés
end $$;

/** L'impact des contenus à la une et des actualités (30 jours par défaut) : pour la Communication et le bureau. */
create or replace function public.impact_contenus(p_jours int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare depuis date := (now() at time zone 'Europe/Paris')::date - greatest(1, least(coalesce(p_jours, 30), 365)) + 1;
begin
  if not (_diffusion_ok() or _diffusion_bureau()) then raise exception 'Réservé au pôle Communication et au bureau.' using errcode = '42501'; end if;
  return jsonb_build_object('depuis', depuis, 'contenus', coalesce((select jsonb_agg(x order by x.a_la_une desc, x.vues desc, x.titre) from (
    select c.objet, c.objet_id id,
           coalesce((select p.titre from publications p where p.id = c.objet_id), (select e.titre from evenements e where e.id = c.objet_id)) titre,
           case c.objet when 'publication' then (select '/actualites/' || p.slug from publications p where p.id = c.objet_id and p.slug is not null)
                        else (select _lien_activite(e.slug, e.public) from evenements e where e.id = c.objet_id) end lien,
           exists (select 1 from accueil_une u where u.objet = c.objet and u.objet_id = c.objet_id and _une_active(u)) a_la_une,
           coalesce(sum(m.vues), 0)::int vues, coalesce(sum(m.inscriptions), 0)::int clics_inscription,
           coalesce(sum(m.depuis_une), 0)::int depuis_une, coalesce(sum(m.partages), 0)::int partages,
           case when c.objet = 'evenement' then (select coalesce(sum(coalesce(i.nb_personnes, 1)), 0)::int from inscriptions i
                                                  where i.evenement_id = c.objet_id and i.annulee_le is null) end inscrits
      from (select objet, objet_id from mesures_contenus where jour >= depuis
            union select u.objet, u.objet_id from accueil_une u where _une_active(u) and u.objet in ('publication', 'evenement')) c
      left join mesures_contenus m on m.objet = c.objet and m.objet_id = c.objet_id and m.jour >= depuis
     group by c.objet, c.objet_id
     limit 40) x where x.titre is not null), '[]'::jsonb));
end $$;

-- =====================================================================================
-- 5. Bonnes nouvelles : la direction de la Communication suit aussi celles qui attendent la relecture de la famille
-- =====================================================================================
-- alter policy : la politique garde son rôle (TO authenticated). Annonces retirées : plus lues par la Communication.
-- formulaires.sql écrit une version sans ce filtre ; dans les deux ordres, c'est celle-ci qui reste (formulaires laisse une
-- politique qu'il ne connaît pas ; ce lot remplace la sienne).
alter policy r_annonces on public.annonces_bonne_nouvelle
  using (peut_repondre_demande(demande_id) or _est_famille_demande(demande_id) or (dirige_le_pole('communication') and etat <> 'retiree'));

-- =====================================================================================
-- Droits
-- =====================================================================================
revoke all on function public._lien_activite(text, boolean) from public;
revoke all on function public._lien_evenement(uuid) from public, anon, authenticated;
revoke all on function public._url_envoi(text, text, text) from public, anon, authenticated;
revoke all on function public._envoi_groupe(uuid, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public._envoi_controle(text, text, text, text) from public, anon, authenticated;
revoke all on function public._envois_du_jour(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public._diffusion_reservee_id(uuid) from public, anon, authenticated;
revoke all on function public._url_marquee(text, uuid) from public, anon, authenticated;
revoke all on function public.envoyer_messages_programmes() from public, anon, authenticated;
revoke all on function public._mots_joola_historiser() from public, anon, authenticated;
revoke all on function public._mots_joola_garde_masse() from public, anon, authenticated;
revoke all on function public._mots_joola_garde_insertion() from public, anon, authenticated;
grant execute on function public._lien_activite(text, boolean) to anon, authenticated;
do $d$ declare f text; begin
  foreach f in array array['public.compter_destinataires(text,text)', 'public.envoi_essai_moi(text,text,text,text,text)',
      'public.programmer_envoi(uuid,text,text,text,text,text,timestamptz,text,date)', 'public.annuler_envoi_programme(uuid)', 'public.suivi_envois(integer)',
      'public._culture_listes()', 'public._culture_direction()', 'public.taches_culture()', 'public.modifier_mot_joola(uuid,jsonb,jsonb)',
      'public.mots_joola_en_masse(uuid[],text)', 'public.impact_contenus(integer)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $d$;
revoke all on function public.compter_contenu(text, uuid, text) from public;
grant execute on function public.compter_contenu(text, uuid, text) to anon, authenticated;

-- Les envois programmés partent toutes les 5 minutes (production : pg_cron ; bac à sable sans pg_cron : appel manuel)
do $c$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('dk-envois-programmes', '*/5 * * * *', 'select public.envoyer_messages_programmes()');
  end if;
end $c$;

commit;
