'use client';
/** Moi › Ce que les autres voient : « Montrer quand j'ai lu » et « Montrer quand je suis en ligne » (lot L14, activés par défaut).
 *  Comme WhatsApp : celui qui coupe ne voit pas non plus les lectures (ou la présence) des autres. */
import { toast } from '@/components/Toast';
import { messageErreur } from '@/components/famille/commun';
import { useReglagesMessagerie, type ReglagesMsg } from './messagerie';

export function ReglagesMessagerie() {
  const { reglages, dispo, regler } = useReglagesMessagerie();
  if (!dispo || !reglages) return null;
  const changer = async (champ: keyof ReglagesMsg, v: boolean) => {
    const e = await regler({ [champ]: v });
    if (e) { toast(messageErreur(e), { type: 'err' }); return; }
    toast('C’est enregistré.');
  };
  return (
    <>
      <li><label className="moi-inter">
        <span><b>Montrer quand j’ai lu</b><small>Les deux coches rizière dans les conversations. Si vous coupez, vous ne voyez plus non plus quand les autres ont lu.</small></span>
        <input type="checkbox" role="switch" checked={reglages.montrer_lu} onChange={(e) => changer('montrer_lu', e.target.checked)} />
      </label></li>
      <li><label className="moi-inter">
        <span><b>Montrer quand je suis en ligne</b><small>« En ligne » et « Vu à… », seulement pour les personnes avec qui vous échangez. Si vous coupez, vous ne voyez plus celles des autres.</small></span>
        <input type="checkbox" role="switch" checked={reglages.montrer_en_ligne} onChange={(e) => changer('montrer_en_ligne', e.target.checked)} />
      </label></li>
    </>
  );
}
