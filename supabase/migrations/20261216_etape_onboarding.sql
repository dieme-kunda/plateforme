-- Reprise de l'inscription guidée sur n'importe quel appareil.
alter table profils add column if not exists etape_onboarding text check (char_length(etape_onboarding) <= 40);

-- Le journal ignore les changements sans intérêt (étape du parcours, horodatage).
CREATE OR REPLACE FUNCTION public.journaliser()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare rid text; lib text; det jsonb;
begin
  rid := coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', '');
  lib := case tg_op when 'INSERT' then 'création' when 'UPDATE' then 'modification' else 'suppression' end;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, to_jsonb(new)->k) into det from jsonb_object_keys(to_jsonb(new)) k
     where to_jsonb(new)->k is distinct from to_jsonb(old)->k
       and k not in ('updated_at','charte_signature','etape_onboarding')
       and (tg_table_name <> 'demandes' or k in ('statut','referent_id'));
    if det is null then return null; end if;
  end if;
  insert into journal(acteur_id, acteur_nom, action, objet, objet_id, details)
  values (auth.uid(), case when auth.uid() is null then 'Système / visiteur' else nom_affiche(auth.uid()) end,
          lib, tg_table_name, rid, det);
  return null;
end $function$;
