'use client';
// « Passer le relais à un pôle » (maquette 07a) : la demande reste chez nous et la famille garde une seule interlocutrice ;
// l'autre pôle fait UNE chose et répond. Il voit le prénom, le motif, l'étape où elle bloque, jamais les échanges ni les notes.
// Sans l'accord de la famille pour en parler à un autre pôle, rien ne part : on le note d'abord (au téléphone, par écrit, sur place).
// Le transfert complet (« Ce pôle reprend toute la demande ») reste réservé au référent, à la direction et au bureau.
import { useEffect, useMemo, useState } from 'react';
import type { MoyenAccord, Uuid } from '@/lib/bo/types';
import { noterAccord, passerRelais, avocateRelais } from '@/lib/bo/api';
import type { AvocateRelais } from '@/lib/bo/types';
import Feuille from '@/components/bo/commun/Feuille';
import Icone from '@/components/bo/commun/Icone';
import { useFiche } from './contexte';
import { Erreur, JourHeure, Pilules, Zone } from './champs';
import { deP, erreur, isoParis, jourMots, jourOuvre, jourParis, quandMots } from './outils';

const DEMANDES_TYPES: Record<string, string[]> = {
  culture: ['Proposer des narrateurs', 'Quels anciens prévenir, et dans quel ordre', 'Un conseil sur la coutume'],
  communication: ['Diffuser une annonce aux membres', 'Préparer un visuel pour l’annonce'],
  juridique: ['Un avis juridique, inclus pour les membres', 'Relire un courrier avec elle'],
  education: ['Trouver un soutien scolaire', 'Un conseil d’orientation'],
  solidarite: ['Une aide de solidarité', 'Trouver un accompagnant'],
  entrepreneuriat: ['Un conseil pour l’emploi ou le projet'],
  village: ['Un contact au village'],
};
type Pole = { id: string; nom: string };
const court = (nom: string) => nom.split(/[ ,&]/)[0];

export default function FeuilleRelais({ besoinId: besoinDepart, fermer }: { besoinId?: Uuid | null; fermer: () => void }) {
  const { sb, id, fiche, prenom, recharger, montrer, dirige, moiId } = useFiche();
  const [poles, setPoles] = useState<Pole[]>([]);
  const [services, setServices] = useState<{ id: string; pole_id: string }[]>([]);
  useEffect(() => {
    void sb.from('poles').select('id, nom').order('nom').then(({ data }) => setPoles(((data ?? []) as Pole[]).filter((p) => p.id !== fiche.demande.pole_id && p.id !== 'finances')));
    void sb.from('services').select('id, pole_id').then(({ data }) => setServices(((data ?? []) as { id: string; pole_id: string }[]).filter((s) => !['rappel', 'sante'].includes(s.id))));
  }, [sb, fiche.demande.pole_id]);

  const bloquee = fiche.besoins.flatMap((b) => b.demarches ?? []).find((d) => d.etat === 'bloque');
  const [besoin, setBesoin] = useState<string | null>(besoinDepart ?? bloquee?.besoin_id ?? fiche.besoins[0]?.id ?? null);
  const [pole, setPole] = useState<string | null>(null);
  const [quoi, setQuoi] = useState<string | null>(null);
  const [libre, setLibre] = useState('');
  const [question, setQuestion] = useState('');
  const [quand, setQuand] = useState<'2' | '5' | 'autre'>('2');
  const [jour, setJour] = useState(jourOuvre(7));
  const [heure, setHeure] = useState('18:00');
  const [accord, setAccord] = useState(fiche.pastilles.partage_poles);
  const [moyen, setMoyen] = useState<MoyenAccord | null>(null);
  const [transfert, setTransfert] = useState(false);
  const [famille, setFamille] = useState('');
  const [familleTouche, setFamilleTouche] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState('');
  // bo2 : le relais nominatif à l'avocate (nom, rôle, compte : rien d'autre), seulement si elle a un compte
  const [avocate, setAvocate] = useState<AvocateRelais | null>(null);
  const [aAvocate, setAAvocate] = useState(false);
  useEffect(() => {
    if (pole !== 'juridique' || avocate) return;
    void avocateRelais(sb).then(({ data }) => { if (data?.a_un_compte && data.profil_id) setAvocate(data); });
  }, [sb, pole, avocate]);
  const versAvocate = pole === 'juridique' && aAvocate && !!avocate?.profil_id;

  const nomPole = poles.find((p) => p.id === pole)?.nom ?? '';
  const b = fiche.besoins.find((x) => x.id === besoin);
  const libelle = quoi === 'autre' ? libre.trim() : quoi ?? '';
  const echeance = quand === 'autre' ? isoParis(jour, Number(heure.slice(0, 2)), Number(heure.slice(3))) : isoParis(jourOuvre(Number(quand)), 18);
  const accordDonne = fiche.pastilles.partage_poles || accord;
  const peutTransferer = (dirige || fiche.prochaine.suivie_par?.id === moiId) && !fiche.demande.sante;
  const serviceCible = services.find((s) => s.pole_id === pole);

  // ce que la famille voit dans son espace : prérempli, modifiable
  useEffect(() => {
    if (familleTouche || !pole || !libelle) return;
    setFamille(`Nous avons demandé à notre pôle ${court(nomPole)} : ${libelle.charAt(0).toLowerCase()}${libelle.slice(1)}. Réponse d’ici ${quandMots(echeance, { le: false })}.`);
  }, [pole, libelle, nomPole, echeance, familleTouche]);
  // la question au pôle, préremplie avec l'étape où elle bloque
  useEffect(() => {
    if (question || !b) return;
    const dm = (b.demarches ?? []).find((d) => d.etat === 'bloque');
    if (dm) setQuestion(`${fiche.demande.motif}. Elle bloque sur : ${dm.libelle.toLowerCase()}${dm.bloque_motif ? ` (${dm.bloque_motif})` : ''}. Pouvez-vous l’aider ?`);
  }, [b, fiche.demande.motif, question]);

  const choix = useMemo(() => (pole ? DEMANDES_TYPES[pole] ?? [] : []), [pole]);

  const envoyer = async () => {
    setMsg('');
    if (!pole) { setMsg('Choisissez le pôle qui reçoit le relais.'); return; }
    if (!libelle) { setMsg('Dites en quelques mots ce qu’on demande au pôle.'); return; }
    if (!accordDonne) { setMsg('Notez d’abord l’accord de la famille pour en parler à un autre pôle.'); return; }
    setEnCours(true);
    if (!fiche.pastilles.partage_poles) {
      const a = await noterAccord(sb, id, 'partage_pole', moyen ?? 'appel', `Relais au pôle ${court(nomPole)}`);
      if (a.error) { setEnCours(false); setMsg(erreur(a.error)); return; }
    }
    if (transfert) {
      if (!serviceCible) { setEnCours(false); setMsg('Ce pôle ne peut pas reprendre une demande : passez plutôt un relais.'); return; }
      const { error } = await sb.rpc('reorienter_demande', { p_demande: id, p_service: serviceCible.id });
      setEnCours(false);
      if (error) { setMsg(erreur(error)); return; }
      montrer(`La demande passe au pôle ${court(nomPole)}. Il la reprend en entier.`);
      fermer(); location.hash = '#demandes';
      return;
    }
    const r = await passerRelais(sb, id, { pole, libelle, question: question.trim() || undefined, besoin_id: besoin ?? undefined, echeance, libelle_famille: famille.trim() || undefined,
      ...(versAvocate && avocate?.profil_id ? { profil_id: avocate.profil_id } : {}) });
    setEnCours(false);
    if (r.error) { setMsg(r.error.hint === 'dk_accord_manquant' ? 'Notez d’abord l’accord de la famille pour en parler à un autre pôle.' : erreur(r.error)); return; }
    await recharger();
    montrer(versAvocate && avocate ? `Relais envoyé à ${avocate.nom}, pour ${quandMots(echeance, { le: false })}.` : `Relais envoyé au pôle ${court(nomPole)}, pour ${quandMots(echeance, { le: false })}.`);
    fermer();
  };

  if (fiche.demande.sante) return (
    <Feuille titre="Passer le relais à un pôle" ouverte fermer={fermer} pied={<button type="button" className="bo-btn" onClick={fermer}>J’ai compris</button>}>
      <p className="fd-lecture"><Icone n="cadenas" />Une demande confidentielle (santé) ne se relaie jamais à un autre pôle. Elle reste au pôle Solidarité, avec le référent et la direction du pôle.</p>
    </Feuille>
  );

  return (
    <Feuille titre="Passer le relais à un pôle" ouverte fermer={fermer}
      sousTitre={`La demande reste chez vous et ${prenom} garde une seule interlocutrice. L’autre pôle fait une seule chose et vous répond.`}
      pied={[<button key="a" type="button" className="bo-btn contour" onClick={fermer}>Annuler</button>,
        <button key="b" type="button" className="bo-btn" disabled={enCours} onClick={envoyer}><Icone n="envoyer" />{enCours ? 'Envoi…' : transfert ? 'Confier la demande' : 'Envoyer le relais'}</button>]}>
      {fiche.besoins.length > 0 && (
        <Zone titre="Pour quel besoin" id="fr-besoin">
          <Pilules etiquette="Pour quel besoin" valeur={besoin} changer={setBesoin} choix={fiche.besoins.map((x) => ({ v: x.id, mot: x.libelle }))} />
        </Zone>
      )}
      <Zone titre="À quel pôle" id="fr-pole">
        <Pilules etiquette="À quel pôle" valeur={pole} changer={(p) => { setPole(p); setQuoi(null); }} choix={poles.map((p) => ({ v: p.id, mot: court(p.nom) }))} />
      </Zone>
      {pole === 'juridique' && avocate && (
        <Zone titre="À qui, dans le pôle" id="fr-qui">
          <Pilules etiquette="À qui, dans le pôle" valeur={aAvocate ? 'avocate' : 'pole'} changer={(v) => setAAvocate(v === 'avocate')}
            choix={[{ v: 'pole', mot: 'Le pôle Juridique' }, { v: 'avocate', mot: avocate.nom }]} />
          {aAvocate && <p className="bo-meta">{avocate.role}. Elle seule voit ce relais et y répond.</p>}
        </Zone>
      )}
      {pole && <>
        <Zone titre="Ce qu’on lui demande" id="fr-quoi">
          <Pilules etiquette="Ce qu’on lui demande" valeur={quoi} changer={setQuoi} choix={[...choix.map((c) => ({ v: c, mot: c })), { v: 'autre', mot: 'Autre' }]} />
          {quoi === 'autre' && <label className="fd-ligne-champ bloc"><span>En quelques mots</span>
            <input className="fd-input" maxLength={140} value={libre} onChange={(e) => setLibre(e.target.value)} placeholder="Ce que le pôle doit faire, une seule chose" /></label>}
          <label className="fd-ligne-champ bloc"><span>Ce qu’il doit savoir <span className="bo-meta">sans détail privé</span></span>
            <textarea className="fd-texte" rows={4} maxLength={600} value={question} onChange={(e) => setQuestion(e.target.value)} /></label>
        </Zone>
        <Zone titre="Pour quand" id="fr-quand">
          <Pilules etiquette="Pour quand" valeur={quand} changer={setQuand}
            choix={[{ v: '2', mot: jourMots(`${jourOuvre(2)}T12:00:00Z`).replace(/^./, (c) => c.toUpperCase()) },
              { v: '5', mot: jourMots(`${jourOuvre(5)}T12:00:00Z`).replace(/^./, (c) => c.toUpperCase()) }, { v: 'autre', mot: 'Autre', icone: 'calendrier' }] as { v: '2' | '5' | 'autre'; mot: string; icone?: string }[]} />
          {quand === 'autre' && <JourHeure etiquette="Pour quand" jour={jour} heure={heure} min={jourParis(1)} changer={(j, h) => { setJour(j); setHeure(h); }} />}
        </Zone>
      </>}

      <Zone>
        {fiche.pastilles.partage_poles
          ? <p className="fd-recap riz"><Icone n="coche" /><span>{prenom} est d’accord pour qu’on en parle aux autres pôles.</span></p>
          : (
            <div className={`fd-accord${accord ? ' ok' : ''}`}>
              <p><b>Son accord d’abord.</b> {prenom} n’a pas encore accepté qu’on parle de sa demande à un autre pôle.</p>
              <div className="lab">Elle a dit oui</div>
              <Pilules etiquette="Comment elle a donné son accord" valeur={moyen} changer={(m) => { setMoyen(m); setAccord(true); }}
                choix={[{ v: 'appel', mot: 'Au téléphone', icone: 'tel' }, { v: 'ecrit', mot: 'Par écrit', icone: 'bulle' }, { v: 'sur_place', mot: 'Sur place', icone: 'lieu' }] as { v: MoyenAccord; mot: string; icone: string }[]} />
              {!accord && <p className="bo-meta">Pas encore ? Demandez-le-lui au prochain point de suivi, ou avec « Répondre ».</p>}
            </div>
          )}
      </Zone>

      {pole && <>
        <Zone titre={`Ce que le pôle ${court(nomPole)} verra`}>
          <ul className="fd-verra">
            <li><Icone n="coche" />Le prénom {deP(prenom)} et le motif : {fiche.demande.motif.toLowerCase()}</li>
            <li><Icone n="coche" />{b ? `Le besoin « ${b.libelle} » et ce que vous lui demandez` : 'Ce que vous lui demandez'}</li>
            <li className="non"><Icone n="croix" />Jamais les échanges avec {prenom}, les notes de l’équipe, ni rien sur la dot ou la santé</li>
          </ul>
        </Zone>
        {peutTransferer && serviceCible && (
          <Zone>
            <label className="fd-coche">
              <input type="checkbox" checked={transfert} onChange={(e) => setTransfert(e.target.checked)} />
              <span><b>Ce pôle reprend toute la demande</b><span className="bo-meta">À ne cocher que si la demande est arrivée au mauvais pôle. Réservé au référent, à la direction du pôle et au bureau.</span></span>
            </label>
          </Zone>
        )}
        {!transfert && <>
          <Zone titre={`Ce que ${prenom} voit dans son espace`}>
            <label htmlFor="fr-famille" className="bo-sr">Ce que la famille voit</label>
            <textarea id="fr-famille" className="fd-texte doux" rows={3} maxLength={300} value={famille} onChange={(e) => { setFamille(e.target.value); setFamilleTouche(true); }} />
          </Zone>
          {libelle && (
            <Zone titre={`La ligne que le pôle ${court(nomPole)} recevra`}>
              <div className="fd-recue">
                <div className="q">Relais du pôle {court(fiche.demande.pole_nom)}, pour le {jourMots(echeance)}</div>
                <div className="t">{libelle}</div>
                <p className="bo-meta">{fiche.demande.numero}, en lecture restreinte. Il répond « Accepter » ou « Pas possible ».</p>
              </div>
            </Zone>
          )}
        </>}
      </>}
      <Erreur texte={msg} />
    </Feuille>
  );
}
