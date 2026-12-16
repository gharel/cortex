import { diffComm } from 'node-diff3';
import { useState } from 'preact/hooks';
import { accepter, fil, interroger, lancer, manque, moteurDe, passeParPC, planifiees, poserPlan, propositions, refuser, travail, type Planifiee } from '../assistant.ts';
import { ACTIONS, MOTEURS, nomModele, type Action, type IdMoteur, type Operation, type Proposition } from '../coeur/ia.ts';
import { aTrier, dire, direErreur } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { regler, reglages } from '../reglages.ts';
import { aller, Dialogue, Icone, LienNote } from './commun.tsx';
import { Rendu } from './rendu.tsx';

const nomMoteur = (id: IdMoteur) => {
  const m = moteurDe(id);
  const n = nomModele(m.modele);
  return manque(id) || !n ? `${m.nom} (à régler)` : n.startsWith(m.nom) ? n : `${m.nom}, ${n}`;
};
const ChoixMoteur = ({ valeur, poser, nom }: { valeur: IdMoteur; poser: (m: IdMoteur) => void; nom: string }) => (
  <select class="ui-select" aria-label={nom} value={valeur} onChange={(e) => poser(e.currentTarget.value as IdMoteur)}>{MOTEURS.map((m) => <option key={m.id} value={m.id}>{nomMoteur(m.id)}</option>)}</select>
);

// ---------- Propositions ----------
function Differences({ o }: { o: Operation }) {
  if (o.type === 'deplacer') return <pre class="diff"><del>- {o.chemin}</del>{'\n'}<ins>+ {o.vers}</ins></pre>;
  const l: { s: ' ' | '+' | '-' | '…'; t: string }[] = [];
  if (o.type === 'creer') o.contenu.split(/\r?\n/).forEach((t) => l.push({ s: '+', t }));
  else {
    const blocs = diffComm(o.avant.split(/\r?\n/), o.contenu.split(/\r?\n/));
    blocs.forEach((b, i) => {
      if ('common' in b && b.common) {
        // Deux lignes de contexte autour de chaque changement suffisent.
        const c = b.common as string[];
        const tete = i === 0 ? 0 : 2;
        const queue = i === blocs.length - 1 ? 0 : 2;
        if (c.length <= tete + queue) c.forEach((t) => l.push({ s: ' ', t }));
        else {
          c.slice(0, tete).forEach((t) => l.push({ s: ' ', t }));
          l.push({ s: '…', t: '' });
          if (queue) c.slice(-queue).forEach((t) => l.push({ s: ' ', t }));
        }
      } else {
        const d = b as { buffer1: string[]; buffer2: string[] };
        d.buffer1.forEach((t) => l.push({ s: '-', t }));
        d.buffer2.forEach((t) => l.push({ s: '+', t }));
      }
    });
  }
  return (
    <div class="pile serree">
      <p class="att">{o.type === 'creer' ? `Nouvelle note : ${o.chemin}` : <LienNote chemin={o.chemin} nom={o.chemin} />}</p>
      <pre class="diff">{l.map((x, i) => { const t = `${x.s} ${x.t}\n`; return x.s === '+' ? <ins key={i}>{t}</ins> : x.s === '-' ? <del key={i}>{t}</del> : <span key={i}>{t}</span>; })}</pre>
    </div>
  );
}
function UneProposition({ p }: { p: Proposition }) {
  const [occupe, poser] = useState(false);
  const agir = (f: Promise<void>, t: string) => {
    poser(true);
    void f.then(() => dire(t), direErreur).finally(() => poser(false));
  };
  return (
    <div class="ui-card">
      <div class="ui-card__header"><h2>{p.titre}</h2><p class="ui-card__description">{p.explication}</p><p class="att">Proposé par {p.moteur}</p></div>
      {p.operations.map((o, i) => <Differences key={i} o={o} />)}
      <div class="rang"><button type="button" class="ui-btn" disabled={occupe} onClick={() => agir(accepter(p), 'Proposition appliquée.')}>Accepter</button><button type="button" class="ui-btn ui-btn--outline" disabled={occupe} onClick={() => agir(refuser(p), 'Proposition refusée.')}>Refuser</button></div>
    </div>
  );
}

// ---------- Planifié ----------
const JOURS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const quand = (p: Planifiee) => `${p.jours.length ? p.jours.map((j) => JOURS[j]!.toLowerCase()).join(', ') : 'chaque jour'} à ${p.heure.replace(':', ' h ').replace(/^0/, '').replace(/ 00$/, '')}`;
const NEUVE: Planifiee = { id: '', nom: '', action: 'ranger', consigne: '', moteur: 'claude', jours: [], heure: '18:00', active: true };

function Planifier({ p, fermer }: { p: Planifiee; fermer: () => void }) {
  const [v, poser] = useState(p);
  const garder = (l: Planifiee[]) => {
    fermer();
    void poserPlan(l).catch(direErreur);
  };
  return (
    <Dialogue titre={p.id ? 'Modifier la tâche planifiée' : 'Planifier une tâche'} fermer={fermer}>
      <form class="pile espace" onSubmit={(e) => {
        e.preventDefault();
        if (v.action === 'consigne' && !v.consigne.trim()) return dire('Écris la consigne à donner.', { erreur: true });
        const n = { ...v, id: v.id || crypto.randomUUID(), nom: v.nom.trim() || ACTIONS[v.action].titre };
        garder(p.id ? planifiees.value.map((x) => (x.id === p.id ? n : x)) : [...planifiees.value, n]);
      }}>
        <label class="ui-field"><span class="ui-label">Action</span><select class="ui-select" value={v.action} onChange={(e) => poser({ ...v, action: e.currentTarget.value as Action })}><option value="ranger">Ranger les notes à trier</option><option value="bilan">Bilan de la semaine</option><option value="consigne">Autre consigne</option></select></label>
        {v.action === 'consigne' && <label class="ui-field"><span class="ui-label">Consigne</span><textarea class="ui-textarea" rows={3} value={v.consigne} onInput={(e) => poser({ ...v, consigne: e.currentTarget.value })} /></label>}
        <label class="ui-field"><span class="ui-label">Nom</span><input class="ui-input" placeholder={ACTIONS[v.action].titre} value={v.nom} onInput={(e) => poser({ ...v, nom: e.currentTarget.value })} /></label>
        <fieldset><legend class="ui-label">Jours (aucun coché : tous)</legend><div class="jours">{[1, 2, 3, 4, 5, 6, 0].map((j) => <label key={j}><input type="checkbox" checked={v.jours.includes(j)} onChange={(e) => poser({ ...v, jours: e.currentTarget.checked ? [...v.jours, j].sort() : v.jours.filter((x) => x !== j) })} />{JOURS[j]}</label>)}</div></fieldset>
        <label class="ui-field"><span class="ui-label">Heure</span><input class="ui-input" type="time" required value={v.heure} onInput={(e) => poser({ ...v, heure: e.currentTarget.value })} /></label>
        <div class="ui-field"><span class="ui-label">IA</span><ChoixMoteur nom="IA de la tâche" valeur={v.moteur} poser={(m) => poser({ ...v, moteur: m })} /></div>
        <div class="rang"><button class="ui-btn">Enregistrer</button><button type="button" class="ui-btn ui-btn--outline" onClick={fermer}>Annuler</button>{p.id && <button type="button" class="ui-btn ui-btn--ghost" onClick={() => garder(planifiees.value.filter((x) => x.id !== p.id))}>Supprimer</button>}</div>
      </form>
    </Dialogue>
  );
}

export function Assistant() {
  const [question, poser] = useState('');
  const [plan, poserPlanOuvert] = useState<Planifiee | null>(null);
  const cours = fil.value.some((e) => e.etat === 'cours');
  const moteur = moteurDe(reglages.value.moteur);
  const absent = manque(moteur.id);
  const demander = (q: string) => {
    if (!q.trim() || cours || absent) return;
    void interroger(q.trim());
    poser('');
  };
  return (
    <section class="ecran">
      <div class="rang entre"><h1>Assistant</h1><div class="choix-moteur"><ChoixMoteur nom="IA utilisée" valeur={reglages.value.moteur} poser={(m) => regler({ moteur: m })} /></div></div>
      {passeParPC(moteur.id) && <p class="att">{moteur.nom} tourne sur ton PC : la demande part par la synchro, et la réponse revient quand l’application Windows est ouverte.</p>}
      <div class="deux">
        <div class="ui-card">
          <div class="rang entre"><h2>Interroger mes notes</h2>{fil.value.length > 0 && <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" disabled={cours} onClick={() => { const l = fil.value; fil.value = []; dire('Conversation effacée.', { action: { nom: 'Annuler', faire: () => void (fil.value = l) } }); }}>Effacer</button>}</div>
          <div class="pile" aria-live="polite">
            {fil.value.map((e, i) => (
              <div class="pile" key={i}>
                <p class="question">{e.question}</p>
                {e.etat === 'echec' ? <div class="rang"><p class="retard">{e.reponse}</p><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={cours || Boolean(absent)} onClick={() => { fil.value = fil.value.filter((x) => x !== e); demander(e.question); }}>Réessayer</button></div> : e.etat === 'attente' ? <p class="att">Envoyée au PC.</p> : e.reponse ? <div class="reponse"><Rendu texte={e.reponse} /></div> : <p class="att">Recherche dans les notes…</p>}
                {e.sources.length > 0 && <p class="att">Sources : {e.sources.map((s, k) => <span key={s}>{k > 0 && ', '}<LienNote chemin={s} /></span>)}</p>}
              </div>
            ))}
            {!fil.value.length && !absent && <p class="att">La réponse ne s’appuie que sur tes notes, avec leurs liens. Les passages utiles sont envoyés à {moteur.nom}{moteur.local ? ', sur ton PC' : ''}.</p>}
          </div>
          {absent ? (
            <div class="manque">
              <p>{absent === 'cle' ? `Pour répondre, ${moteur.nom} a besoin d’une clé d’accès. Tu peux aussi choisir une autre IA en haut de l’écran.` : `Il reste à choisir un modèle pour ${moteur.nom}.`}</p>
              <div><button type="button" class="ui-btn" onClick={() => (sessionStorage.setItem('cortex:ia', moteur.id), aller('reglages/ia'))}><Icone nom="key-round" />{absent === 'cle' ? 'Ajouter une clé' : 'Choisir un modèle'}</button></div>
            </div>
          ) : (
            <form class="rang serre" onSubmit={(e) => (e.preventDefault(), demander(question))}>
              <input class="ui-input" aria-label="Question" placeholder={fil.value.length ? 'Poser une autre question' : 'Poser une question'} value={question} onInput={(e) => poser(e.currentTarget.value)} /><button class="ui-btn" disabled={cours}>Demander</button>
            </form>
          )}
        </div>
        <div class="pile espace">
          {propositions.value.map((p) => <UneProposition key={p.id} p={p} />)}
          {!propositions.value.length && <div class="ui-card"><h2>À valider</h2><p class="att">{travail.value ? `${travail.value} : en cours…` : 'Rien en attente. L’assistant ne change jamais une note sans ton accord.'}</p>
            <div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={!aTrier.value.length || Boolean(travail.value) || Boolean(absent)} onClick={() => void lancer('ranger', aTrier.value.map((n) => n.chemin))}>Ranger les notes à trier</button></div></div>}
          <div class="ui-card">
            <div class="rang entre"><h2>Planifié</h2><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poserPlanOuvert({ ...NEUVE, moteur: reglages.value.moteur })}>Planifier</button></div>
            <ul>
              {planifiees.value.map((p) => (
                <li class="ligne" key={p.id}><div><button type="button" class="lien" onClick={() => poserPlanOuvert(p)}>{p.nom}</button><p class="att">{quand(p)}, {moteurDe(p.moteur).nom}</p></div>
                  <input class="ui-switch" type="checkbox" role="switch" checked={p.active} aria-label={p.nom} onChange={(e) => void poserPlan(planifiees.value.map((x) => (x.id === p.id ? { ...x, active: e.currentTarget.checked } : x))).catch(direErreur)} /></li>
              ))}
              {!planifiees.value.length && <li class="att">Aucune tâche planifiée.</li>}
            </ul>
            <p class="att">{pf.genre === 'windows' ? 'Faites tant que Cortex est ouvert, rattrapées à son lancement.' : 'Faites par l’application Windows, quand elle est ouverte.'}</p>
          </div>
        </div>
      </div>
      {plan && <Planifier p={plan} fermer={() => poserPlanOuvert(null)} />}
    </section>
  );
}
