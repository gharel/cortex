import { diffComm } from 'node-diff3';
import { useState } from 'preact/hooks';
import { accepter, fil, interroger, lancer, manque, moteurDe, passeParPC, planifiees, poserPlan, propositions, refuserAvecRetour, suggerees, travail, type Planifiee } from '../assistant.ts';
import { ACTIONS, MOTEURS, nomModele, type Action, type IdMoteur, type Operation, type Proposition } from '../coeur/ia.ts';
import { dossierDe, nomDe } from '../coeur/chemins.ts';
import { jourLocal } from '../coeur/taches.ts';
import { valeur } from '../coeur/vues.ts';
import { nomNote } from '../coffre.ts';
import { aTrier, dire, direErreur, notes, recentes } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { regler, reglages } from '../reglages.ts';
import { aller, Dialogue, heureLisible, Icone, leJour, LienNote, lisibleChemin, petit } from './commun.tsx';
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
      <pre class="diff" tabIndex={0} role="region" aria-label="Texte proposé">{l.map((x, i) => { const t = `${x.s} ${x.t}\n`; return x.s === '+' ? <ins key={i}>{t}</ins> : x.s === '-' ? <del key={i}>{t}</del> : <span key={i}>{t}</span>; })}</pre>
  );
}
/** Ce que fait une opération, en une phrase ; le détail suit. */
function Changement({ o }: { o: Operation }) {
  const lieu = (c: string) => lisibleChemin(c.replace(/\.md$/i, ''));
  if (o.type === 'retirer') return null;
  if (o.type === 'deplacer') return <p>Déplace <LienNote chemin={o.chemin} /> dans <ins>{lisibleChemin(dossierDe(o.vers)) || 'la racine'}</ins>{nomDe(o.vers) !== nomDe(o.chemin) && <>, sous le nom <ins>{nomDe(o.vers)}</ins></>}</p>;
  if (o.type === 'creer') return <div class="pile serree"><p>Crée <ins>{lieu(o.chemin)}</ins></p><details><summary>Voir la note</summary><Differences o={o} /></details></div>;
  return <div class="pile serree"><p>Complète <LienNote chemin={o.chemin} /></p><Differences o={o} /></div>;
}
function UneProposition({ p }: { p: Proposition }) {
  const retires = p.operations.filter((o) => o.type === 'retirer');
  const [occupe, poser] = useState(false);
  const agir = (f: Promise<void>, t?: string) => {
    poser(true);
    void f.then(() => t && dire(t), direErreur).finally(() => poser(false));
  };
  return (
    <div class="ui-card">
      <div class="ui-card__header"><h2>{p.titre}</h2><p class="ui-card__description">{p.explication}</p><p class="att">Proposé par {p.moteur}, {quandPropose(p.creee)}</p></div>
      {p.operations.map((o, i) => <Changement key={i} o={o} />)}
      {retires.length > 0 && <p class="att">{retires.length > 1 ? 'Ces originaux iront' : 'Cet original ira'} à la corbeille : {retires.map((o) => nomDe(o.chemin)).join(', ')}.{notes.value.has('log.md') && ' « log » recevra une entrée.'}</p>}
      <div class="rang"><button type="button" class="ui-btn" disabled={occupe} onClick={() => agir(accepter(p), 'Proposition appliquée.')}>Accepter</button><button type="button" class="ui-btn ui-btn--outline" disabled={occupe} onClick={() => agir(refuserAvecRetour(p))}>Refuser</button></div>
    </div>
  );
}

const quandPropose = (iso: string) => { const d = new Date(iso); return `${leJour(jourLocal(d))} à ${heureLisible(d)}`; };

// ---------- Automatisations ----------
const JOURS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const quand = (p: Planifiee) => `${p.jours.length ? p.jours.map((j) => JOURS[j]!.toLowerCase()).join(', ') : 'chaque jour'} à ${p.heure.replace(':', ' h ').replace(/^0/, '').replace(/ 00$/, '')}`;
const QUOI: Partial<Record<Action, string>> = { ranger: 'Propose un dossier et des propriétés pour chacune.', journal: 'Ajoute ce qui a changé à la note du jour.', controle: 'Liste les liens cassés, les échéances dépassées et les propriétés manquantes.' };
const NEUVE: Planifiee = { id: '', nom: '', action: 'ranger', consigne: '', moteur: 'claude', jours: [], heure: '18:00', active: true };

function Planifier({ p, fermer }: { p: Planifiee; fermer: () => void }) {
  const [v, poser] = useState(p);
  const garder = (l: Planifiee[]) => {
    fermer();
    void poserPlan(l).catch(direErreur);
  };
  return (
    <Dialogue titre={p.id ? 'Modifier l’automatisation' : 'Nouvelle automatisation'} fermer={fermer}>
      <form class="pile espace" onSubmit={(e) => {
        e.preventDefault();
        if (v.action === 'consigne' && !v.consigne.trim()) return dire('Écris la consigne à donner.', { erreur: true });
        const n = { ...v, id: v.id || crypto.randomUUID(), nom: v.nom.trim() || ACTIONS[v.action].titre };
        garder(p.id ? planifiees.value.map((x) => (x.id === p.id ? n : x)) : [...planifiees.value, n]);
      }}>
        <label class="ui-field"><span class="ui-label">Action</span><select class="ui-select" value={v.action} onChange={(e) => poser({ ...v, action: e.currentTarget.value as Action })}>{(['ranger', 'journal', 'controle', 'bilan'] as const).map((a) => <option key={a} value={a}>{ACTIONS[a].titre}</option>)}<option value="consigne">Autre consigne</option></select></label>
        {v.action === 'consigne' && <label class="ui-field"><span class="ui-label">Consigne</span><textarea class="ui-textarea" rows={3} value={v.consigne} onInput={(e) => poser({ ...v, consigne: e.currentTarget.value })} /></label>}
        <label class="ui-field"><span class="ui-label">Nom</span><input class="ui-input" placeholder={ACTIONS[v.action].titre} value={v.nom} onInput={(e) => poser({ ...v, nom: e.currentTarget.value })} /></label>
        <fieldset><legend class="ui-label">Jours (aucun coché : tous)</legend><div class="jours">{[1, 2, 3, 4, 5, 6, 0].map((j) => <label key={j}><input type="checkbox" checked={v.jours.includes(j)} onChange={(e) => poser({ ...v, jours: e.currentTarget.checked ? [...v.jours, j].sort() : v.jours.filter((x) => x !== j) })} />{JOURS[j]}</label>)}</div></fieldset>
        <label class="ui-field"><span class="ui-label">Heure</span><input class="ui-input" type="time" required value={v.heure} onInput={(e) => poser({ ...v, heure: e.currentTarget.value })} /></label>
        <div class="ui-field"><span class="ui-label">IA</span><ChoixMoteur nom="IA de l’automatisation" valeur={v.moteur} poser={(m) => poser({ ...v, moteur: m })} /></div>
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
  // Questions tirées des notes récentes : elles ont une réponse dans le coffre.
  const sujets = recentes.value.filter((n) => ['projet', 'client'].includes(valeur(n, 'type'))).slice(0, 2).map((n) => (valeur(n, 'type') === 'projet' ? `Où en est « ${nomNote(n)} » ?` : `Quels sont les derniers échanges avec « ${nomNote(n)} » ?`));
  const nb = aTrier.value.length;
  const reglerIa = () => (sessionStorage.setItem('cortex:ia', moteur.id), aller('reglages/ia'));
  const valider = (
    <>
      {propositions.value.map((p) => <UneProposition key={p.id} p={p} />)}
      {!propositions.value.length && (
        <div class="ui-card"><h2>À valider</h2>
          <p class="att" role="status">{travail.value ? `${travail.value} : en cours…` : 'Rien en attente. L’assistant ne change jamais une note sans ton accord.'}</p>
          {nb > 0 && !absent && <div><button type="button" class="ui-btn ui-btn--outline" disabled={Boolean(travail.value)} onClick={() => void lancer('ranger', aTrier.value.map((n) => n.chemin))}><Icone nom="sparkles" />{nb > 1 ? `Ranger les ${nb} notes à trier` : 'Ranger la note à trier'}</button></div>}
        </div>
      )}
    </>
  );
  const question_ = (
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
        {!fil.value.length && !absent && <p class="att">La réponse ne s’appuie que sur tes notes, avec leurs liens.</p>}
      </div>
      {!fil.value.length && !absent && sujets.length > 0 && <div class="rang">{sujets.map((q) => <button type="button" class="puce" key={q} onClick={() => demander(q)}>{q}</button>)}</div>}
      {absent ? (
        <div class="manque pile">
          <p>L’assistant répond à partir de tes notes, range celles à trier, résume ta journée et relève les oublis. Rien ne change sans ton accord.</p>
          <p class="att">{absent === 'cle' ? `Pour répondre, ${moteur.nom} a besoin d’une clé d’accès. Tu peux aussi choisir une autre IA en haut de l’écran.` : `Il reste à choisir un modèle pour ${moteur.nom}.`}</p>
          <div><button type="button" class="ui-btn" onClick={reglerIa}><Icone nom="key-round" />{absent === 'cle' ? 'Ajouter une clé' : 'Choisir un modèle'}</button></div>
        </div>
      ) : (
        <form class="saisie" onSubmit={(e) => (e.preventDefault(), demander(question))}>
          <input class="ui-input" aria-label="Question" autocomplete="off" placeholder={fil.value.length ? 'Poser une autre question' : 'Poser une question'} value={question} onInput={(e) => poser(e.currentTarget.value)} /><button class="ui-btn" disabled={cours}>Demander</button>
        </form>
      )}
      <p class="att">{moteur.nom}{moteur.local ? ', sur ton PC,' : ''} reçoit ta question, les notes utiles et leurs titres. Pour ranger ou modifier tes notes, les titres de toutes les autres partent aussi.</p>
    </div>
  );
  const activer = (p: Planifiee, active: boolean) => {
    const deja = planifiees.value.some((x) => x.id === p.id);
    void poserPlan(deja ? planifiees.value.map((x) => (x.id === p.id ? { ...x, active } : x)) : [...planifiees.value, { ...p, id: crypto.randomUUID(), active }]).catch(direErreur);
  };
  // Sans IA réglée, une liste d'automatisations promettrait ce qui ne peut pas marcher.
  const automatisations = absent && !planifiees.value.length ? null : (
    <div class="ui-card">
      <div class="rang entre"><h2>Automatisations</h2><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poserPlanOuvert({ ...NEUVE, action: 'consigne', moteur: reglages.value.moteur })}><Icone nom="plus" />Ajouter</button></div>
      <ul>
        {[...planifiees.value, ...suggerees.value].map((p) => (
          <li class="ligne" key={p.id}><div><button type="button" class="lien" onClick={() => poserPlanOuvert(planifiees.value.includes(p) ? p : { ...p, id: '', active: true })}>{p.nom}</button><p class="att"><span class="phrase">{quand(p)}</span>, avec {moteurDe(p.moteur).nom}.{QUOI[p.action] && ` ${QUOI[p.action]}`}</p></div>
            <input class="ui-switch" type="checkbox" role="switch" checked={p.active} aria-label={p.nom} onChange={(e) => activer(p, e.currentTarget.checked)} /></li>
        ))}
      </ul>
      <p class="att">{pf.genre === 'windows' ? 'Faites tant que Cortex est ouvert, rattrapées à son lancement.' : 'Faites par l’application Windows quand elle est ouverte.'} Le résultat arrive ici, à valider.</p>
    </div>
  );
  return (
    <div class="scene"><section class="ecran">
      <div class="rang entre"><h1>Assistant</h1><div class="choix-moteur"><ChoixMoteur nom="IA utilisée" valeur={reglages.value.moteur} poser={(m) => regler({ moteur: m })} /></div></div>
      {passeParPC(moteur.id) && <p class="att">{moteur.nom} tourne sur ton PC : la demande part par la synchro, et la réponse revient quand l’application Windows est ouverte.</p>}
      {absent && !propositions.value.length && !travail.value && !planifiees.value.length ? question_ : petit.value ? <div class="col">{propositions.value.length || travail.value ? <>{valider}{question_}</> : <>{question_}{valider}</>}{automatisations}</div> : <div class="deux">{question_}<div class="col">{valider}{automatisations}</div></div>}
      {plan && <Planifier p={plan} fermer={() => poserPlanOuvert(null)} />}
    </section></div>
  );
}
