import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import { lancer, travail } from '../assistant.ts';
import type { Action } from '../coeur/ia.ts';
import { dossierDe, joindre, nomDe, nomFichier } from '../coeur/chemins.ts';
import { boite, chercher, cocherTache, creerNote, deplacer, dire, direErreur, dossiers, DOSSIERS_NEUFS, liens, notes, supprimer, type NoteLue } from '../etat.ts';
import { aller, Dialogue, Icone, LienNote, ouvrirNote, route } from './commun.tsx';
import { Rendu } from './rendu.tsx';

const Editeur = lazy(() => import('./editeur.tsx'));
const creer = (nom: string, dossier = boite.value) => {
  const n = nomFichier(nom);
  if (!n) return dire('Donne un nom à la note.');
  void creerNote(dossier, n, `# ${nom.trim()}\n\n`).then((c) => {
    sessionStorage.setItem('cortex:source', c);
    ouvrirNote(c);
  }, direErreur);
};

function Liste({ courante }: { courante: string | undefined }) {
  const [q, poser] = useState('');
  const trouvees = q.trim() ? chercher(q) : null;
  const groupes = new Map<string, NoteLue[]>();
  if (!trouvees) for (const n of notes.value.values()) groupes.set(dossierDe(n.chemin), [...(groupes.get(dossierDe(n.chemin)) ?? []), n]);
  const ordre = [...groupes.keys()].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  const bouton = (n: NoteLue, sous?: string) => (
    <button type="button" key={n.chemin} onClick={() => ouvrirNote(n.chemin)} {...(n.chemin === courante && { 'aria-current': 'true' as const })}>
      <span>{nomDe(n.chemin)}{sous !== undefined && <span class="att sous">{sous || 'Racine'}</span>}</span>
    </button>
  );
  return (
    <div class="liste pile">
      <div class="rang entre"><h1>Notes</h1><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => aller('capture/texte')}><Icone nom="plus" />Nouvelle</button></div>
      <input class="ui-input" id="cherche" type="search" placeholder="Chercher dans les notes" aria-label="Chercher dans les notes" value={q} onInput={(e) => poser(e.currentTarget.value)} />
      <div class="arbre">
        {trouvees ? trouvees.slice(0, 100).map((n) => bouton(n, dossierDe(n.chemin)))
          : ordre.map((d) => (
            <details key={d} open={notes.value.size <= 60 || d === (courante && dossierDe(courante))}>
              <summary class="dossier"><Icone nom="folder" />{d || 'Racine'}</summary>
              {groupes.get(d)!.sort((a, b) => nomDe(a.chemin).localeCompare(nomDe(b.chemin), 'fr', { numeric: true })).map((n) => bouton(n))}
            </details>
          ))}
        {trouvees && !trouvees.length && <div class="pile"><p class="att" role="status">Aucune note ne contient ces mots.</p><button type="button" onClick={() => creer(q)}>Créer « {q.trim()} »</button></div>}
        {!trouvees && !notes.value.size && <p class="att">Aucune note pour l’instant.</p>}
      </div>
    </div>
  );
}

function Deplacer({ n, fermer }: { n: NoteLue; fermer: () => void }) {
  const [nom, poserNom] = useState(nomDe(n.chemin));
  const [dossier, poserDossier] = useState(dossierDe(n.chemin));
  const choix = [...new Set(['', ...(dossiers.value.length > 1 ? [] : DOSSIERS_NEUFS), ...dossiers.value])];
  return (
    <Dialogue titre="Renommer ou déplacer" fermer={fermer}>
      <form class="pile espace" onSubmit={(e) => {
        e.preventDefault();
        const propre = nomFichier(nom);
        if (!propre) return dire('Ce nom ne convient pas à un fichier.', { erreur: true });
        const vers = joindre(dossier, `${propre}.md`);
        fermer();
        if (vers !== n.chemin) void deplacer(n.chemin, vers).then((c) => (dire('Note déplacée, liens mis à jour.'), ouvrirNote(c)), direErreur);
      }}>
        <label class="ui-field"><span class="ui-label">Nom du fichier</span><input class="ui-input" value={nom} onInput={(e) => poserNom(e.currentTarget.value)} /></label>
        <label class="ui-field"><span class="ui-label">Dossier</span><select class="ui-select" value={dossier} onChange={(e) => poserDossier(e.currentTarget.value)}>{choix.map((d) => <option key={d} value={d}>{d || 'Racine'}</option>)}</select></label>
        <div class="rang"><button class="ui-btn">Déplacer</button><button type="button" class="ui-btn ui-btn--outline" onClick={fermer}>Annuler</button></div>
      </form>
    </Dialogue>
  );
}

function Feuille({ n }: { n: NoteLue }) {
  const [source, poserSource] = useState(() => sessionStorage.getItem('cortex:source') === n.chemin);
  const [boiteOuverte, poserBoite] = useState<'deplacer' | 'supprimer' | null>(null);
  useEffect(() => sessionStorage.removeItem('cortex:source'), []);
  const citent = [...new Set(liens.value.filter(([, b]) => b === n.chemin).map(([a]) => a))];
  const ia = (a: Action, t: string) => <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={Boolean(travail.value)} onClick={() => void lancer(a, [n.chemin])}>{t}</button>;
  return (
    <>
      <article class="feuille pile">
        <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => aller('notes')}><Icone nom="arrow-left" />Notes</button>
        <div class="rang entre">
          <span class="att chemin">{n.chemin.replaceAll('/', ' / ')}</span>
          <div class="ui-tabs" role="group" aria-label="Affichage">
            <button type="button" class="ui-tabs__trigger" aria-pressed={!source} onClick={() => poserSource(false)}>Lecture</button>
            <button type="button" class="ui-tabs__trigger" aria-pressed={source} onClick={() => poserSource(true)}>Markdown</button>
          </div>
        </div>
        {source ? <Suspense fallback={<p class="att">Ouverture de l’éditeur…</p>}><Editeur key={n.chemin} chemin={n.chemin} /></Suspense> : (
          <>
            {!/^# \S/m.test(n.corps) && <h2 class="titre-note">{n.titre}</h2>}
            {n.proprietes.length > 0 && <dl class="props">{n.proprietes.map(([k, v]) => <><dt>{k}</dt><dd><Propriete v={v} /></dd></>)}</dl>}
            <Rendu texte={n.texte} taches={n.taches} cocher={(t, f) => void cocherTache(n.chemin, t, f)} creer={(nom) => creer(nom, dossierDe(n.chemin))} />
          </>
        )}
      </article>
      <aside class="marge" aria-label="Liens et actions de la note">
        <div class="pile"><h3>Citée par</h3><ul class="pile">{citent.map((c) => <li key={c}><LienNote chemin={c} /></li>)}{!citent.length && <li class="att">Aucune note</li>}</ul></div>
        <div class="pile"><h3>Assistant</h3>{ia('resumer', 'Résumer la note')}{ia('relier', 'Proposer des liens')}{ia('taches', 'Extraire les tâches')}{travail.value && <p class="att" role="status">{travail.value} : en cours…</p>}</div>
        <div class="pile"><h3>Fichier</h3>
          <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poserBoite('deplacer')}><Icone nom="folder" />Renommer ou déplacer</button>
          <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poserBoite('supprimer')}><Icone nom="trash-2" />Supprimer</button></div>
      </aside>
      {boiteOuverte === 'deplacer' && <Deplacer n={n} fermer={() => poserBoite(null)} />}
      {boiteOuverte === 'supprimer' && (
        <Dialogue titre={`Supprimer « ${nomDe(n.chemin)} » ?`} fermer={() => poserBoite(null)}>
          <p>Elle disparaît de tous tes appareils. Une copie reste sur celui-ci, dans le dossier « .trash », et dans l’historique du dépôt.</p>
          <div class="rang"><button type="button" class="ui-btn ui-btn--destructive" onClick={() => void supprimer(n.chemin).then(() => (dire('Note supprimée.'), aller('notes')), direErreur)}>Supprimer</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => poserBoite(null)}>Annuler</button></div>
        </Dialogue>
      )}
    </>
  );
}
const Propriete = ({ v }: { v: string }) => <>{v.split(/(\[\[[^\]]+\]\])/).map((x) => {
  const m = /^\[\[([^\]|#]+).*\]\]$/.exec(x);
  const c = m && [...notes.value.keys()].find((k) => nomDe(k) === nomDe(m[1]!));
  return c ? <LienNote key={c} chemin={c} nom={nomDe(c)} /> : m ? m[1] : x;
})}</>;

export function Notes() {
  const { chemin } = route.value;
  const n = chemin ? notes.value.get(chemin) : undefined;
  return (
    <section class={`ecran${chemin ? ' lit' : ''}`} id="e-notes">
      <Liste courante={chemin} />
      {n ? <Feuille key={n.chemin} n={n} /> : <div class="feuille pile">{chemin ? <><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => aller('notes')}><Icone nom="arrow-left" />Notes</button><p>Cette note n’est pas sur cet appareil : elle a été déplacée, supprimée, ou n’est pas encore synchronisée.</p></> : <p class="att">Choisis une note dans la liste.</p>}</div>}
    </section>
  );
}
