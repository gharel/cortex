// Une note ouverte : titre, propriétés, texte, et ce qui l'entoure.
import { signal, useSignal } from '@preact/signals';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { lancer, travail } from '../assistant.ts';
import { dossierDe, fichierDe, joindre, nomDe, nomFichier } from '../coeur/chemins.ts';
import { enTete, titrer } from '../coeur/md.ts';
import { remplir } from '../coeur/modeles.ts';
import { champsDe, DISCRETES, genreDe, nomChamp, NOMS, nomLien, nomValeur, poser, typeVise, type Champ } from '../coeur/proprietes.ts';
import { jourLocal } from '../coeur/taches.ts';
import { estFini, estStatut, teinteStatut, teinteType } from '../coeur/teintes.ts';
import { nouveauType, titreLiees, valeur } from '../coeur/vues.ts';
import { ajouterLigne, basculerFavori, changerPropriete, citations, cote, dossierPour, estDuJour, favoris, liees, memeNom, modeleDe, modeles, nomDeChemin, nomNote, notesDuType, onglets, valeursDe, type Modele } from '../coffre.ts';
import { archives, aRelier, deplacer, dire, direErreur, dossierModeles, dossierProbable, dossiers, DOSSIERS_NEUFS, ecrireNote, estModele, lisible, notes, recentes, supprimerNote, viser, type NoteLue } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { regler, reglages } from '../reglages.ts';
import { aller, Bic, dateCourte, dateLisible, Dialogue, Icone, ICONE_TYPE, Jeton, leJour, LienNote, lisibleChemin, ouvrirMenu, ouvrirNote, ouvrirVersions, origine, petit, Ronds, route, type Choisir, type NomIcone } from './commun.tsx';
import { aEcrire, editions, enAttente } from './edition.ts';
import { Autour } from './graphe.tsx';
import { useMorceaux } from './morceaux.tsx';
import { proposerNouvelle } from './notes.tsx';
import { garderVersion } from './versions.tsx';

const Editeur = lazy(() => import('./editeur.tsx'));
/** Écrit ce qui est en cours de frappe avant d'agir sur le fichier. */
const apres = async (chemin: string): Promise<NoteLue | undefined> => {
  await editions.get(chemin)?.enregistrer();
  return notes.value.get(chemin);
};
/** La note affichée a changé de chemin : l'adresse suit, sans étape de plus dans l'historique. */
const suivreA = (de: string, vers: string) => void (route.value.chemin === de && location.replace(`#note/${encodeURIComponent(vers)}`));

// ---------- Ranger, archiver, jeter ----------
export async function rangerDans(chemin: string, dossier: string): Promise<void> {
  try {
    if (!(await apres(chemin)) || dossierDe(chemin) === dossier) return;
    const c = await deplacer(chemin, joindre(dossier, fichierDe(chemin)));
    suivreA(chemin, c);
    dire(`Déplacée dans « ${lisibleChemin(dossier) || 'Racine'} ».`, { action: { nom: 'Annuler', faire: () => void deplacer(c, chemin).then((x) => suivreA(c, x), direErreur) } });
  } catch (e) {
    direErreur(e);
  }
}
export async function jeter(chemin: string): Promise<void> {
  try {
    const n = await apres(chemin);
    if (!n) return;
    const ouverte = route.value.chemin === chemin;
    const avant = onglets.value;
    await supprimerNote(n, (c) => {
      onglets.value = avant.map((x) => (x === chemin ? c : x));
      if (ouverte) ouvrirNote(c);
    });
    const suite = onglets.value.at(-1);
    if (ouverte) location.replace(suite && !petit.value ? `#note/${encodeURIComponent(suite)}` : '#notes');
  } catch (e) {
    direErreur(e);
  }
}
export function menuDossiers(a: HTMLElement, n: NoteLue): void {
  const probable = dossierProbable(n);
  const l = (dossiers.value.length > 1 ? dossiers.value : DOSSIERS_NEUFS).filter((d) => d !== dossierDe(n.chemin) && d !== dossierModeles.value && !d.startsWith(`${dossierModeles.value}/`));
  const un = (d: string, icone: NomIcone): Choisir => ({ nom: lisibleChemin(d), icone, faire: () => void rangerDans(n.chemin, d) });
  ouvrirMenu(a, [{ titre: 'Suggéré', l: probable && l.includes(probable) ? [un(probable, 'sparkles')] : [] }, { titre: 'Déplacer dans', l: l.filter((d) => d !== probable).map((d) => un(d, 'folder')) }]);
}

// ---------- Titre ----------
async function renommer(chemin: string, voulu: string): Promise<void> {
  const nom = nomFichier(voulu);
  const n = await apres(chemin);
  if (!n || !nom) return dire('Donne un nom à la note.', { erreur: true });
  const t = titrer(n.texte, memeNom(chemin), voulu, nom !== voulu);
  if (t !== n.texte) await ecrireNote(chemin, t, n.texte);
  if (nom === nomDe(chemin)) return;
  const c = await deplacer(chemin, joindre(dossierDe(chemin), `${nom}.md`));
  if (cote.value === chemin) cote.value = c;
  suivreA(chemin, c);
}
function Titre({ n }: { n: NoteLue }) {
  const r = useRef<HTMLSpanElement>(null);
  const nom = nomNote(n);
  useLayoutEffect(() => void (r.current && document.activeElement !== r.current && (r.current.textContent = nom)), [nom]);
  const garder = () => {
    const v = r.current!.textContent!.replace(/\s+/g, ' ').trim();
    if (!v || v === nom) return void (r.current!.textContent = nom);
    void renommer(n.chemin, v).catch((e: unknown) => (direErreur(e), r.current && (r.current.textContent = nom)));
  };
  if (estDuJour(n.chemin)) return <h1 class="titre">{nom}</h1>;
  return (
    <h1 class="titre">
      <span ref={r} role="textbox" aria-label="Titre de la note" contentEditable="plaintext-only" spellcheck={false} onBlur={garder} onKeyDown={(e) => {
        if (e.key === 'Escape') r.current!.textContent = nom;
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        const v = r.current!.textContent!.trim();
        // Renommée, la note se rouvre sous son nouveau nom : le curseur y retrouve le texte.
        aEcrire.value = e.key === 'Enter' && v && nomFichier(v) !== nomDe(n.chemin) ? joindre(dossierDe(n.chemin), `${nomFichier(v)}.md`) : null;
        if (e.key === 'Enter' && !aEcrire.value) editions.get(n.chemin)?.ecrire();
        else r.current!.blur();
      }} />
    </h1>
  );
}

// ---------- Propriétés ----------
const DATES = /^\d{4}-\d\d-\d\d$/;
const ICONES: Record<string, NomIcone> = { choix: 'check', note: 'link', date: 'calendar', liste: 'list', texte: 'type' };
const genreChamp = (c: Champ) => genreDe(c, valeursDe(c.cle));
/** Valeur modifiable d'une propriété ; la note est écrite dès qu'elle change. */
export function ChampPropriete({ n, cle, annonce }: { n: NoteLue; cle: string; annonce?: boolean }) {
  const c = champsDe(n.texte).find((x) => x.cle === cle) ?? { cle, valeur: '', lien: false, commentaire: '' };
  const genre = genreChamp(c);
  const nom = `${nomChamp(cle)}, ${nomNote(n)}`;
  const garder = (v: string | string[]) => void apres(n.chemin).then(() => changerPropriete(n.chemin, cle, v, annonce ? `« ${nomNote(n)} » est à jour.` : undefined)).catch(direErreur);
  if (genre === 'choix' || genre === 'note') {
    const l = genre === 'choix' ? valeursDe(cle) : notesDuType(typeVise(cle)).filter((x) => x !== n.chemin).map(nomDe);
    const tous = c.valeur && !l.includes(c.valeur) ? [c.valeur, ...l] : l;
    return (
      <select aria-label={nom} {...(c.valeur && estStatut(cle) && { 'data-t': teinteStatut(c.valeur) })} value={c.valeur} onChange={(e) => garder(genre === 'note' && e.currentTarget.value ? `[[${e.currentTarget.value}]]` : e.currentTarget.value)}>
        <option value="">À compléter</option>
        {tous.map((x) => <option key={x} value={x}>{genre === 'choix' ? nomValeur(x) : nomDeChemin(viser(x) ?? x)}</option>)}
      </select>
    );
  }
  // La date se lit en clair ; le champ du navigateur prend sa place dès qu'on y entre.
  if (genre === 'date' && (!c.valeur || DATES.test(c.valeur)))
    return (
      <span class="champ-date"><span class={c.valeur ? 'phrase' : 'phrase att'} aria-hidden="true">{c.valeur ? (annonce ? dateCourte(c.valeur) : dateLisible(c.valeur)) : 'À compléter'}</span>
        <input aria-label={nom} type="date" value={c.valeur} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* Calendrier indisponible : la date se tape. */ } }} onChange={(e) => garder(e.currentTarget.value)} /></span>
    );
  return (
    <input aria-label={nom} type="text" value={c.valeur} placeholder="À compléter" onKeyDown={(e) => void (e.key === 'Enter' && e.currentTarget.blur())} onChange={(e) => {
      const v = e.currentTarget.value.trim();
      // Un élément qui était un lien le reste.
      if (genre === 'liste') garder(v.split(',').map((x) => x.trim()).filter(Boolean).map((x) => c.items?.find((i) => nomLien(i) === x) ?? x));
      else garder(c.lien && v ? `[[${v}]]` : v);
    }} />
  );
}
const TECHNIQUES = ['transcription', 'page', 'aliases', 'title'];
const CACHEES = [...DISCRETES, 'transcription', 'page'];
function identite(n: NoteLue): string {
  const [type, periode, creee, modifiee] = ['type', 'periode', 'created', 'updated'].map((k) => valeur(n, k)) as [string, string, string, string];
  const date = (j: string, t: string) => (DATES.test(j) ? `${t} ${leJour(j)}` : '');
  const avant = [type && nomValeur(type), periode && nomValeur(periode).toLowerCase()].filter(Boolean);
  const dates = [date(creee, 'créée'), modifiee !== creee && date(modifiee, 'modifiée')].filter(Boolean).join(', ');
  // « Projet, note créée le… » : l’accord se fait avec « note », quel que soit le type.
  if (dates && avant.at(-1) === 'Note') avant.pop();
  const l = [...avant, dates && `note ${dates}`].filter(Boolean).join(', ');
  return l.charAt(0).toUpperCase() + l.slice(1);
}
/** Donne à une note le type d'un modèle, avec les propriétés qui lui manquent. */
async function typer(chemin: string, m: Modele): Promise<void> {
  const n = await apres(chemin);
  if (!n) return;
  let t = n.texte;
  const deja = champsDe(t);
  for (const c of champsDe(remplir(m.texte, nomDe(chemin), new Date()))) if (!deja.find((x) => x.cle === c.cle)?.valeur) t = poser(t, c.cle, c.items ?? c.valeur);
  const ecrit = await ecrireNote(chemin, t, n.texte);
  dire(`Propriétés du modèle « ${m.nom} » ajoutées.`, { action: { nom: 'Annuler', faire: () => void ecrireNote(chemin, n.texte, ecrit).catch(direErreur) } });
}
/** Notes dont toutes les propriétés sont dépliées, le temps de la session. */
export const propsOuvertes = signal<ReadonlySet<string>>(new Set());
function Proprietes({ n }: { n: NoteLue }) {
  const autre = useSignal(false);
  // Une case vidée reste sous les yeux : elle ne rejoint les vides repliés qu'à la prochaine ouverture.
  const vues = useRef(new Set<string>());
  const l = champsDe(n.texte).filter((c) => !CACHEES.includes(c.cle));
  const modele = estModele(n.chemin);
  if (modele || !n.chemin.includes('/')) return null;
  const type = valeur(n, 'type');
  l.forEach((c) => c.valeur && vues.current.add(c.cle));
  const depliees = propsOuvertes.value.has(n.chemin);
  const basculer = () => {
    const m = new Set(propsOuvertes.value);
    if (!m.delete(n.chemin)) m.add(n.chemin);
    propsOuvertes.value = m;
  };
  const montrees = depliees ? l : petit.value ? [] : l.filter((c) => vues.current.has(c.cle));
  const vides = l.filter((c) => !vues.current.has(c.cle)).length;
  const resume = l.filter((c) => c.valeur).slice(0, 3).map((c) => ({ statut: estStatut(c.cle) && c.valeur, texte: DATES.test(c.valeur) ? dateLisible(c.valeur) : genreChamp(c) === 'choix' ? nomValeur(c.valeur) : c.lien ? nomDeChemin(viser(c.valeur) ?? c.valeur) : c.valeur }));
  const ajouter = (cle: string) => {
    vues.current.add(cle);
    if (petit.value && !depliees) basculer();
    void apres(n.chemin).then(() => changerPropriete(n.chemin, cle, '')).then(() => setTimeout(() => document.querySelector<HTMLElement>(`[data-prop="${CSS.escape(cle)}"] :is(input, select)`)?.focus())).catch(direErreur);
  };
  // D'abord ce que prévoit le modèle de ce type de note, puis les propriétés courantes.
  const duModele = type ? modeles.value.filter((m) => m.type === type).flatMap((m) => champsDe(m.texte).map((c) => c.cle)) : [];
  const proposees = [...new Set([...duModele, 'client', 'projet', 'date', 'echeance', 'source', 'responsable', 'tags'])].filter((k) => !CACHEES.includes(k) && !l.some((c) => c.cle === k));
  const menu = (e: MouseEvent) => ouvrirMenu(e.currentTarget as HTMLElement, [
    { titre: 'Faire de cette note', l: type ? [] : modeles.value.filter((m) => m.type).map((m) => ({ nom: m.nom, icone: ICONE_TYPE[m.type] ?? 'file-text', faire: () => void typer(n.chemin, m).catch(direErreur) })) },
    { titre: 'Propriété', l: [...proposees.map((k): Choisir => ({ nom: nomChamp(k), icone: ICONES[genreDe({ cle: k, valeur: '', lien: false }, valeursDe(k))]!, faire: () => ajouter(k) })), { nom: 'Autre propriété', icone: 'plus', faire: () => void (autre.value = true) }] },
  ]);
  return (
    <div class={`props${l.length ? '' : ' sans'}`}>
      {petit.value && l.length > 0 && <button type="button" class="resume" aria-expanded={depliees} onClick={basculer}>{depliees || !resume.length ? <span class="att">{depliees ? 'Propriétés' : 'Propriétés vides'}</span> : <span class="sr">Propriétés : </span>}{!depliees && resume.map((x, i) => <span class="puce fixe" {...(x.statut && { 'data-t': teinteStatut(x.statut) })} key={i}><span>{x.texte}</span></span>)}<Icone nom="chevron-down" /></button>}
      {montrees.map((c) => (
        <div class="prop" key={c.cle} data-prop={c.cle}>
          <span><Icone nom={ICONES[genreChamp(c)]!} />{nomChamp(c.cle)}</span>
          <div class="valeur"><ChampPropriete n={n} cle={c.cle} />
            {c.lien && viser(c.valeur) && <Bic nom={`Ouvrir ${c.valeur}`} icone="external-link" faire={() => ouvrirNote(viser(c.valeur)!)} />}
            {/^https?:\/\//.test(c.valeur) && <Bic nom="Ouvrir la page" icone="external-link" faire={() => pf.ouvrirLien(c.valeur)} />}</div>
        </div>
      ))}
      {(!petit.value || depliees || !l.length) && <div class="rang pied-props">
        {!petit.value && vides > 0 && <button type="button" class="el ajout" aria-expanded={depliees} onClick={basculer}><Icone nom="chevron-down" /><span>{depliees ? 'Masquer les vides' : vides > 1 ? `${vides} propriétés vides` : '1 propriété vide'}</span></button>}
        <button type="button" class="el ajout" aria-haspopup="menu" onClick={menu}><Icone nom="plus" /><span>{l.length ? 'Ajouter une propriété' : 'Ajouter des propriétés'}</span></button></div>}
      {autre.value && (
        <Dialogue titre="Nouvelle propriété" fermer={() => (autre.value = false)}>
          <form class="pile espace" onSubmit={(e) => {
            e.preventDefault();
            const nom = String(new FormData(e.currentTarget).get('nom')).trim();
            const cle = nom.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
            if (!cle || TECHNIQUES.includes(cle)) return dire('Choisis un autre nom.', { erreur: true });
            autre.value = false;
            ajouter(Object.entries(NOMS).find(([, t]) => t.toLowerCase() === nom.toLowerCase())?.[0] ?? cle);
          }}>
            <label class="ui-field"><span class="ui-label">Nom</span><input class="ui-input" name="nom" required /></label>
            <div class="rang"><button class="ui-btn">Ajouter</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => (autre.value = false)}>Annuler</button></div>
          </form>
        </Dialogue>
      )}
    </div>
  );
}

// ---------- Notes liées ----------
function Groupe({ titre, l, n }: { titre: string; l: NoteLue[]; n: NoteLue }) {
  const [vues, suite] = useMorceaux(l, 20, titre);
  const nom = nomNote(n);
  const neuf = () => proposerNouvelle({ type: modeleDe('projet')?.nom ?? '', dossier: dossierPour('projet'), intitule: nouveauType('projet'), props: { ...(modeleDe('projet') ? {} : { type: 'projet' }), client: `[[${viser(nomDe(n.chemin)) === n.chemin ? nomDe(n.chemin) : n.chemin.replace(/\.md$/i, '')}]]` } });
  const court = (x: NoteLue) => { const t = nomNote(x); return t.endsWith(` - ${nom}`) ? t.slice(0, -nom.length - 3) : t; };
  return (
    <section class="liees" aria-label={titre}>
      <div class="rang entre"><h2>{titre} {l.length > 0 && <span class="att">{l.length}</span>}</h2>{titre === titreLiees('projet') && valeur(n, 'type') === 'client' && <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={neuf}><Icone nom="plus" />{nouveauType('projet')}</button>}</div>
      {l.length ? <ul>{vues.map((x) => {
        const etat = valeur(x, 'statut_projet') || valeur(x, 'statut_client');
        const jour = valeur(x, 'echeance') || valeur(x, 'date');
        return <li class="ligne" key={x.chemin}><div><LienNote chemin={x.chemin} nom={court(x)} /></div>{etat && <span class="puce fixe" data-t={teinteStatut(etat)}>{nomValeur(etat)}</span>}<span class={`att jr${valeur(x, 'type') === 'projet' && jour && jour < jourLocal() && !estFini(etat) ? ' retard' : ''}`}>{DATES.test(jour) ? dateLisible(jour) : valeur(x, 'type') === 'projet' ? 'Sans échéance' : ''}</span></li>;
      })}</ul> : <p class="att">Aucun projet pour ce client.</p>}
      {suite}
    </section>
  );
}
function Liees({ n }: { n: NoteLue }) {
  const l = useMemo(() => liees(n.chemin), [notes.value, n.chemin]);
  const projets = titreLiees('projet');
  const tout = valeur(n, 'type') === 'client' && !l.some(([t]) => t === projets) ? [[projets, []] as [string, NoteLue[]], ...l] : l;
  return <>{tout.map(([t, x]) => <Groupe key={t} titre={t} l={x} n={n} />)}</>;
}

// ---------- Marge ----------
/** Phrase qui cite la note, sans ses marques, avec le nom cité mis en valeur. */
function Extrait({ t, chemin }: { t: string; chemin: string }) {
  const morceaux = t.replace(/^\s*(?:#{1,6}|>|[-*+](?: \[[ xX]\])?|\d+[.)])\s+/, '').replace(/\[[a-z]+:: *[^\]]*\]/g, '').split(/(\[\[[^\]\n]+\]\])/);
  return <p class="att">{morceaux.map((x, i) => {
    const m = /^\[\[([^\]|#]+)[^\]|]*(?:\|([^\]]*))?\]\]$/.exec(x);
    if (!m) return x.replace(/[*_`]+/g, '');
    return viser(m[1]!.trim()) === chemin ? <mark key={i}>{m[2] ?? m[1]}</mark> : m[2] ?? m[1];
  })}</p>;
}
function Marge({ n }: { n: NoteLue }) {
  const { debut } = enTete(n.texte);
  const nom = memeNom(n.chemin);
  const plan = n.corps.split('\n').flatMap((l, i) => {
    const m = /^(#{1,3})\s+(.+?)\s*#*$/.exec(l);
    return m && !(m[1] === '#' && nom(m[2]!)) ? [{ niveau: m[1]!.length, t: m[2]!.replace(/[*_`]+|\[\[(?:[^\]|]*\|)?|\]\]/g, ''), ligne: i + debut }] : [];
  });
  const citent = useMemo(() => citations(n.chemin), [notes.value, n.chemin]);
  const proche = useMemo(() => aRelier(n), [notes.value, n.chemin]);
  const relier = async (x: NoteLue) => {
    const avant = (await apres(n.chemin))!.texte;
    const cible = viser(nomDe(x.chemin)) === x.chemin ? nomDe(x.chemin) : x.chemin.replace(/\.md$/i, '');
    await ajouterLigne(n.chemin, `Voir aussi [[${cible}]].`);
    const ecrit = notes.value.get(n.chemin)?.texte ?? avant;
    dire('Lien ajouté en fin de note.', { action: { nom: 'Annuler', faire: () => void ecrireNote(n.chemin, avant, ecrit).catch(direErreur) } });
  };
  return (
    <>
      {plan.length > 0 && <div class="pile plan"><h2>Plan</h2><div>{plan.map((p) => <button type="button" key={p.ligne} style={{ paddingLeft: `${8 + Math.max(0, p.niveau - 2) * 14}px` }} onClick={() => editions.get(n.chemin)?.montrerLigne(p.ligne)}>{p.t}</button>)}</div></div>}
      <div class="pile"><h2>Citée par {citent.length > 0 && <span class="att">{citent.length}</span>}</h2>
        {citent.slice(0, 20).map((c) => <div class="extrait" key={c.n.chemin}><LienNote chemin={c.n.chemin} />{c.extrait ? <Extrait t={c.extrait} chemin={n.chemin} /> : <p class="att">Dans ses propriétés.</p>}</div>)}
        {!citent.length && <p class="att">Aucune note.</p>}</div>
      {proche && <div class="pile"><h2>À relier peut-être</h2><div class="extrait"><LienNote chemin={proche.n.chemin} /><p class="att">{proche.raison}</p><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => void relier(proche.n).catch(direErreur)}><Icone nom="link" />Ajouter le lien</button></div></div>}
      <div class="pile"><h2>Autour de cette note</h2><Autour chemin={n.chemin} /></div>
    </>
  );
}

// ---------- Note ----------
function actions(e: MouseEvent, n: NoteLue): void {
  const b = e.currentTarget as HTMLElement;
  const c = n.chemin;
  const aide = (a: 'resumer' | 'taches' | 'propre') => () => editions.get(c)?.aider(a);
  const archivee = c.startsWith(`${archives.value}/`);
  const libre = c.includes('/') && !estModele(c);
  ouvrirMenu(b, [
    { titre: 'Assistant', l: estModele(c) ? [] : [
      { nom: 'Résumer la note', icone: 'sparkles', faire: aide('resumer') },
      { nom: 'Extraire les tâches', icone: 'list-todo', faire: aide('taches') },
      ...(valeur(n, 'transcription') === 'faite' ? [{ nom: 'Mettre la dictée au propre', icone: 'wand-sparkles', faire: aide('propre') } as const] : []),
      { nom: 'Proposer des liens', icone: 'link', faire: () => void apres(c).then(() => lancer('relier', [c])) },
    ] },
    { titre: 'Note', l: [
      ...(petit.value ? [{ nom: favoris.value.includes(c) ? 'Retirer des favoris' : 'Ajouter aux favoris', icone: 'star', faire: () => basculerFavori(c) } as const] : []),
      { nom: 'Versions', icone: 'history', faire: () => void apres(c).then(() => ouvrirVersions(c)) },
      { nom: 'Garder cette version', icone: 'bookmark', faire: () => void garderVersion(c).catch(direErreur) },
      ...(libre ? [{ nom: 'Déplacer', icone: 'folder-input', faire: () => menuDossiers(b, n) } as const] : []),
      ...(libre && !archivee ? [{ nom: `Archiver dans ${nomDe(archives.value)}`, icone: 'archive', faire: () => void rangerDans(c, archives.value) } as const] : []),
      { nom: 'Mettre à la corbeille', icone: 'trash-2', faire: () => void jeter(c) },
    ] },
  ]);
}
function Feuille({ n, second }: { n: NoteLue; second?: boolean }) {
  const favori = favoris.value.includes(n.chemin);
  const attend = enAttente.value.has(n.chemin);
  const choisirCote = (e: MouseEvent) => ouvrirMenu(e.currentTarget as HTMLElement, [{ titre: 'Ouvrir à côté', l: [...new Set([...onglets.value, ...favoris.value, ...recentes.value.map((x) => x.chemin)])].filter((c) => c !== n.chemin && notes.value.has(c)).slice(0, 9).map((c) => ({ nom: nomDeChemin(c), icone: 'file-text', faire: () => void (cote.value = c) })) }]);
  const T = second ? 'section' : 'article';
  return (
    <T class="note" aria-label={nomNote(n)}>
      <div class="barre-note">
        {petit.value && <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => aller(origine.value.h)}><Icone nom="arrow-left" /><span>{origine.value.nom}</span></button>}
        <span class="att chemin">{lisibleChemin(dossierDe(n.chemin)) || 'Racine du coffre'}</span>
        <span class="enreg att" role="status">{attend ? 'Enregistrement…' : <><Icone nom="check" />Enregistré</>}</span>
        {!petit.value && <Bic nom={favori ? 'Retirer des favoris' : 'Ajouter aux favoris'} icone="star" plein={favori} actif={favori} faire={() => basculerFavori(n.chemin)} />}
        {second ? <Bic nom="Fermer ce volet" icone="x" faire={() => void (cote.value = null)} /> : !petit.value && (
          <>
            <Bic nom="Versions de la note" icone="history" faire={() => void apres(n.chemin).then(() => ouvrirVersions(n.chemin))} />
            <Bic nom="Ouvrir une note à côté" icone="columns-2" faire={choisirCote} />
            <Bic nom="Plan et liens" icone="panel-right" actif={reglages.value.panneau && !cote.value} faire={() => (regler({ panneau: cote.value ? true : !reglages.value.panneau }), void (cote.value = null))} classe="pour-panneau" />
          </>
        )}
        <Bic nom="Actions de la note" icone="ellipsis" faire={(e) => actions(e, n)} />
      </div>
      <div class="corps">
        {n.chemin.includes('/') && !estModele(n.chemin) && <div class="couverture" data-t={teinteType(valeur(n, 'type'))} aria-hidden="true"><Ronds /><Jeton type={valeur(n, 'type')} /></div>}
        <Titre n={n} />
        {identite(n) && <p class="att identite">{identite(n)}</p>}
        {travail.value && <p class="att" role="status">{travail.value} : en cours…</p>}
        <Proprietes n={n} />
        <Suspense fallback={<p class="texte-attente">{lisible(n.corps).slice(0, 400)}</p>}><Editeur key={n.chemin} chemin={n.chemin} /></Suspense>
        <Liees n={n} />
        {petit.value && <aside class="marge" aria-label="Plan et liens"><Marge n={n} /></aside>}
      </div>
    </T>
  );
}

export function Volets({ chemin }: { chemin: string }) {
  const n = notes.value.get(chemin);
  const autre = !petit.value && cote.value && cote.value !== chemin ? notes.value.get(cote.value) : undefined;
  useEffect(() => void (cote.value && !notes.value.has(cote.value) && (cote.value = null)), [notes.value]);
  if (!n)
    return (
      <div class="scene"><section class="ecran etroit">
        <h1>Note introuvable</h1>
        <p>Elle a été déplacée ou supprimée, ou n’est pas encore synchronisée sur cet appareil.</p>
        <div class="rang"><button type="button" class="ui-btn" onClick={() => aller('notes')}>Voir les notes</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => aller('corbeille')}>Ouvrir la corbeille</button></div>
      </section></div>
    );
  const marge = !autre && !petit.value && reglages.value.panneau;
  return (
    <div class={`volets${autre ? ' deuxnotes' : marge ? ' avec' : ''}`}>
      <Feuille key={n.chemin} n={n} />
      {autre && <Feuille key={autre.chemin} n={autre} second />}
      {marge && <aside class="marge" aria-label="Plan et liens"><Marge n={n} /></aside>}
    </div>
  );
}
