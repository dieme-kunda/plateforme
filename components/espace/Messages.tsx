'use client';
/** Messages : salons et conversations de la maison. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fmtDate, fmtHeure } from '@/lib/donnees';
import type { Aller, R } from './base';
import { BandeauCarte } from './Paiements';

/* ================================================================ Messages */
export function Messages({ p, valide, aller, canalInitial }: { p: R; valide: boolean; aller: Aller; canalInitial?: string | null }) {
  const sb = createClient();
  const [canaux, setCanaux] = useState<R[] | null>(null);
  const [canal, setCanal] = useState<R | null>(null);
  const [msgs, setMsgs] = useState<R[]>([]);
  const [texte, setTexte] = useState(''); const [err, setErr] = useState('');
  const defil = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sb.from('canaux').select('*').order('ordre').then(({ data }) => {
      const l = data ?? []; setCanaux(l);
      setCanal(l.find((c: R) => c.id === canalInitial) ?? l[0] ?? null);
    });
  }, [sb, canalInitial]);
  useEffect(() => {
    if (!canal) return;
    setMsgs([]);
    sb.from('messages').select('*').eq('canal_id', canal.id).order('created_at', { ascending: false }).limit(200).then(({ data }) => setMsgs((data ?? []).reverse()));
    const ch = sb.channel(`c-${canal.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `canal_id=eq.${canal.id}` },
      (pl: any) => setMsgs((m) => (m.some((x) => x.id === pl.new.id) ? m : [...m, pl.new]))).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, canal]);
  useEffect(() => { const el = defil.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs]);
  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); if (!texte.trim() || !canal) return;
    const { error } = await sb.from('messages').insert({ canal_id: canal.id, contenu: texte.trim() });
    if (error) return setErr(canal.lecture_seule ? 'Seul le gouvernement écrit dans les annonces.' : 'Le message n’est pas parti. Réessayez.');
    setTexte('');
  };
  const groupes = useMemo(() => {
    const g: { jour: string; m: R[] }[] = [];
    msgs.forEach((m) => {
      const j = fmtDate(m.created_at, { weekday: 'long', day: 'numeric', month: 'long' });
      if (g.length && g[g.length - 1].jour === j) g[g.length - 1].m.push(m); else g.push({ jour: j, m: [m] });
    });
    return g;
  }, [msgs]);
  return (
    <div className="es-messagerie">
      <div style={{ display: 'grid', gap: 10 }}>
        <div className="es-titre"><h2>Messages</h2>
        </div>
        {!valide && <BandeauCarte aller={aller} texte="Votre carte est en attente : vous lisez déjà les annonces officielles. Les salons de la maison, pour écrire à la famille, s’ouvrent dès qu’elle est activée (30 € par an, réglés au forum ou auprès du bureau)." />}
        <div className="es-salons" role="tablist" aria-label="Salons">{(canaux ?? []).map((c) => (
          <button key={c.id} role="tab" className="puce-choix" aria-pressed={canal?.id === c.id} aria-selected={canal?.id === c.id} onClick={() => setCanal(c)}>{c.nom}</button>))}</div>
        {canal?.description && <p className="muted" style={{ margin: 0 }}>{canal.description}</p>}
      </div>
      <div className="es-defil" ref={defil} aria-live="polite">
        <div className="es-fil">
          {groupes.map((g) => (
            <div key={g.jour} className="es-fil">
              <span className="es-jour">{g.jour}</span>
              {g.m.map((m) => (
                <div key={m.id} className={`es-bulle${m.auteur_id === p.id ? ' moi' : ''}`}>
                  <small>{m.auteur_id === p.id ? 'Vous' : m.auteur_nom} · {fmtHeure(m.created_at)}</small><p>{m.contenu}</p></div>))}
            </div>))}
          {canaux !== null && !msgs.length && <p className="muted" style={{ margin: 0 }}>{canaux.length ? 'Pas encore de message dans ce salon. Lancez la conversation !' : 'Aucun salon ouvert pour vous pour le moment.'}</p>}
        </div>
      </div>
      <div>
        {canal && !canal.lecture_seule && !valide ? (
          <div className="es-actions"><p className="muted" style={{ margin: 0 }}>Pour écrire dans ce salon, votre carte doit être active.</p><button className="btn sm" onClick={() => aller('paiements')}>Activer ma carte</button></div>
        ) : canal && !canal.lecture_seule ? (
          <form onSubmit={envoyer} className="es-ecrire">
            <label className="sr" htmlFor="msg-texte">Votre message</label>
            <textarea id="msg-texte" className="input" value={texte} maxLength={4000} onChange={(e) => setTexte(e.target.value)} placeholder="Écrire un message…"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 900) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} />
            <button className="btn" disabled={!texte.trim()}>Envoyer</button>
          </form>
        ) : canal ? <p className="muted" style={{ margin: 0 }}>Salon en lecture seule : le gouvernement y publie les informations officielles.</p> : null}
        <p className="erreur" role="alert">{err}</p>
      </div>
    </div>
  );
}
