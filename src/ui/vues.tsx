// Vues : les notes d'un même type en tableau, kanban, calendrier ou galerie. Modifier une case modifie la note.
import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import type { Tache } from '../coeur/md.ts';
import { champsDe, nomChamp, nomLien, nomValeur } from '../coeur/proprietes.ts';
import { jourLocal, plusJours } from '../coeur/taches.ts';
import { estFini, estStatut, teinteStatut } from '../coeur/teintes.ts';
import { CHOIX_VUE, nouveauType, plurielType, trier, valeur, type Affichage, type Choix, type Vue as TVue } from '../coeur/vues.ts';
import { changerPropriete, colonnesDe, dossierPour, garderVue, modeleDe, modeles, nomDeChemin, nomNote, retirerVue, typesPresents, valeursDe, vues } from '../coffre.ts';
import { actives, dire, direErreur, synchro, viser, type NoteLue } from '../etat.ts';
import { regler, reglages } from '../reglages.ts';
import { aller, Bic, dateCourte, dateLisible, Dialogue, Icone, leJour, LienNote, lisibleChemin, ouvrirMenu, petit, suivre, type NomIcone } from './commun.tsx';
import { useMorceaux } from './morceaux.tsx';
import { CarteNote, proposerNouvelle, Retour } from './notes.tsx';
import { ChampPropriete } from './note.tsx';

const AFFICHAGES: [Affichage, string, NomIcone][] = [['tableau', 'Tableau', 'table'], ['kanban', 'Kanban', 'columns-3'], ['calendrier', 'Calendrier', 'calendar'], ['galerie', 'Galerie', 'layout-grid']];
const DATE = /^\d{4}-\d\d-\d\d$/;

// ---------- Régler une vue ----------
const aRegler = signal<{ v: TVue | null } | null>(null);
export const reglerVue = (v: TVue | null = null): void => void (aRegler.value = { v });
const estDate = (k: string, type: string) => /date|echeance|prochaine|dernier|^due$/.test(k) || actives.value.some((n) => valeur(n, 'type') === type && DATE.test(valeur(n, k)));
export function ReglerVue() {
  const x = aRegler.value;
  return x ? <Regler key={x.v?.id ?? ''} v={x.v} /> : null;
}
function Regler({ v }: { v: TVue | null }) {
  const types = [...typesPresents.value, ...[...new Set(modeles.value.map((m) => m.type))].filter((t) => t && !typesPresents.value.some(([p]) => p === t)).map((t): [string, number] => [t, 0])];
  const sansVue = types.find(([t]) => !vues.value.some((y) => y.type === t)) ?? types[0];
  const [type, poserType] = useState(v?.type ?? sansVue?.[0] ?? '');
  const [nom, poserNom] = useState(v?.nom ?? plurielType(type));
  const toutes = [...new Set([...(v?.colonnes ?? []), ...colonnesDe(type)])];
  const [sans, poserSans] = useState<Set<string>>(new Set(v ? toutes.filter((k) => !v.colonnes.includes(k)) : []));
  const fermer = () => void (aRegler.value = null);
  const enregistrer = () => {
    const colonnes = toutes.filter((k) => !sans.has(k));
    const id = v?.id ?? crypto.randomUUID().slice(0, 8);
    const garde = (k: string) => colonnes.includes(k);
    const statut = colonnes.find(estStatut) ?? v?.statut ?? '';
    const jour = v && (!v.jour || garde(v.jour)) ? v.jour : (colonnes.find((k) => estDate(k, type)) ?? v?.jour ?? '');
    fermer();
    void garderVue({ id, nom: nom.trim() || plurielType(type), type, colonnes, statut, jour }).then(() => {
      aller(`vue/${encodeURIComponent(id)}`);
      dire(v ? 'Vue enregistrée.' : synchro.value.etat === 'non' ? 'Vue créée.' : 'Vue créée, visible sur tous tes appareils.');
    }, direErreur);
  };
  const retirer = () => {
    fermer();
    void retirerVue(v!).then((remettre) => {
      aller('notes');
      dire('Vue retirée. Tes notes ne changent pas.', { action: { nom: 'Annuler', faire: () => void remettre().then(() => aller(`vue/${encodeURIComponent(v!.id)}`), direErreur) } });
    }, direErreur);
  };
  return (
    <Dialogue titre={v ? 'Régler la vue' : 'Nouvelle vue'} fermer={fermer}>
      <form class="pile espace" onSubmit={(e) => (e.preventDefault(), enregistrer())}>
        <label class="ui-field"><span class="ui-label">Type de note</span>
          <select class="ui-select" disabled={Boolean(v)} value={type} onChange={(e) => (poserType(e.currentTarget.value), poserNom(plurielType(e.currentTarget.value)), poserSans(new Set()))}>
            {(v && !types.some(([t]) => t === type) ? [[type, 0] as [string, number], ...types] : types).map(([t, n]) => <option key={t} value={t}>{plurielType(t)} ({n})</option>)}
          </select><span class="ui-field__description">Le type est la propriété « type » de tes notes.</span></label>
        <label class="ui-field"><span class="ui-label">Nom</span><input class="ui-input" value={nom} onInput={(e) => poserNom(e.currentTarget.value)} /></label>
        {toutes.length > 0 && <fieldset><legend class="ui-label">Colonnes</legend><div class="colonnes">{toutes.map((k) => <label class="coche" key={k}><input type="checkbox" checked={!sans.has(k)} onChange={(e) => { const m = new Set(sans); if (e.currentTarget.checked) m.delete(k); else m.add(k); poserSans(m); }} />{nomChamp(k)}</label>)}</div></fieldset>}
        <div class="rang"><button class="ui-btn">{v ? 'Enregistrer' : 'Créer la vue'}</button><button type="button" class="ui-btn ui-btn--outline" onClick={fermer}>Annuler</button>
          {v && <button type="button" class="ui-btn ui-btn--ghost au-bout" onClick={retirer}>Retirer la vue</button>}</div>
      </form>
    </Dialogue>
  );
}

function Tableau({ v, l, c, poser }: { v: TVue; l: NoteLue[]; c: Choix; poser: (x: Partial<Choix>) => void }) {
  const cle = c.tri === 'jour' ? v.jour || 'nom' : c.tri;
  const [vus, suite] = useMorceaux(l, 40, `${cle}|${c.sens}|${c.client}|${c.statut}`);
  const Tete = ({ k, nom }: { k: string; nom: string }) => (
    <th scope="col" aria-sort={cle === k ? (c.sens === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => poser({ tri: k, sens: cle === k && c.sens === 1 ? -1 : 1 })}>{nom}{cle === k && <Icone nom={c.sens === 1 ? 'arrow-up' : 'arrow-down'} />}</button>
    </th>
  );
  if (petit.value) {
    // Une ligne par note : au doigt, un tableau large cacherait tout sauf le nom.
    const autres = v.colonnes.filter((k) => k !== v.statut && k !== v.jour);
    const lire = (n: NoteLue, k: string) => champsDe(n.texte).find((x) => x.cle === k);
    return (
      <div role="region" aria-label={`Tableau ${v.nom}`}>
        <ul class="ui-card tab-tel">{vus.map((n) => {
          const infos = autres.map((k) => lire(n, k)).filter((x) => x?.valeur || x?.items?.length).map((x) => (x!.items?.length ? x!.items.map(nomLien).join(', ') : DATE.test(x!.valeur) ? `${nomChamp(x!.cle).toLowerCase()} ${dateCourte(x!.valeur)}` : x!.lien ? nomDeChemin(viser(x!.valeur) ?? x!.valeur) : nomValeur(x!.valeur)));
          return (
            <li class="ligne" key={n.chemin}><div>
              <LienNote chemin={n.chemin} />
              {infos.length > 0 && <p class="att deux-lignes">{infos.join(' · ')}</p>}
              <div class="rang">{[v.statut, v.jour].filter((k) => k && (v.colonnes.includes(k))).map((k) => <span class={k === v.jour ? 'cell datee' : 'cell'} key={k}>{k === v.jour && <span class="att" aria-hidden="true">{nomChamp(k)}</span>}<ChampPropriete n={n} cle={k} annonce /></span>)}</div>
            </div></li>
          );
        })}</ul>{suite}
      </div>
    );
  }
  return (
    <div class="vt" role="region" aria-label={`Tableau ${v.nom}`} tabIndex={0}>
      <table>
        <thead><tr><Tete k="nom" nom="Nom" />{v.colonnes.map((k) => <Tete key={k} k={k} nom={nomChamp(k)} />)}</tr></thead>
        <tbody>{vus.map((n) => <tr key={n.chemin}><th scope="row"><LienNote chemin={n.chemin} /></th>{v.colonnes.map((k) => <td class={`cell c-${k}`} key={k}><ChampPropriete n={n} cle={k} annonce /></td>)}</tr>)}</tbody>
      </table>
      {suite}
    </div>
  );
}

const passer = (n: NoteLue, v: TVue, s: string) => {
  if (valeur(n, v.statut) !== s) void changerPropriete(n.chemin, v.statut, s, `« ${nomNote(n)} » passe en « ${nomValeur(s) || 'À compléter'} ».`).catch(direErreur);
};
const restantes = (n: NoteLue) => {
  const nb = n.taches.filter((t) => !t.faite && t.titre).length;
  return nb > 1 ? `${nb} tâches restantes` : nb ? '1 tâche restante' : '';
};
/** Ce qui situe une carte : le client, la date, puis ce qu'il reste à faire. */
function Infos({ n, v }: { n: NoteLue; v: TVue }) {
  const j = valeur(n, v.jour);
  const client = v.colonnes.includes('client') ? valeur(n, 'client') : '';
  const l = [client && nomDeChemin(viser(client) ?? client), v.jour && (DATE.test(j) ? <span class={j < jourLocal() && !estFini(valeur(n, v.statut)) ? 'retard' : ''}>{dateLisible(j)}</span> : 'sans date'), restantes(n)].filter(Boolean);
  return l.length ? <p class="att phrase">{l.map((x, i) => <>{i > 0 && ', '}{x}</>)}</p> : null;
}
function Colonne({ v, l, nom, etats }: { v: TVue; l: NoteLue[]; nom: string; etats: string[] }) {
  const [vus, suite] = useMorceaux(l, 20, nom);
  return (
    <>
      {vus.map((n) => (
        <div class="carte" key={n.chemin} draggable={!petit.value} onDragStart={(e) => e.dataTransfer?.setData('text/plain', n.chemin)}>
          <div class="haut-c"><div><LienNote chemin={n.chemin} /><Infos n={n} v={v} /></div>
            {petit.value && <Bic nom={`Changer le statut de ${nomNote(n)}`} icone="ellipsis" faire={(e) => ouvrirMenu(e.currentTarget as HTMLElement, [{ titre: 'Passer en', l: etats.filter((s) => s !== valeur(n, v.statut)).map((s) => ({ nom: nomValeur(s), icone: 'arrow-right', faire: () => passer(n, v, s) })) }])} />}</div>
          {!petit.value && <div class="cell statut-carte"><ChampPropriete n={n} cle={v.statut} annonce /></div>}
        </div>
      ))}
      {suite}
    </>
  );
}
function Kanban({ v, l, statut }: { v: TVue; l: NoteLue[]; statut: string }) {
  const [sur, poserSur] = useState<string | null>(null);
  const etats = [...new Set([...valeursDe(v.statut), ...l.map((n) => valeur(n, v.statut)).filter(Boolean)])];
  const cols = [...(l.some((n) => !valeur(n, v.statut)) ? [''] : []), ...etats];
  const de = (s: string) => l.filter((n) => valeur(n, v.statut) === s);
  const nom = (s: string) => nomValeur(s) || 'À compléter';
  const [vu, voir] = useState<string | null>(statut || null);
  if (petit.value) {
    // Un statut à la fois : les cartes restent lisibles, et le compte dit où il y a quelque chose.
    const plein = (...t: string[]) => cols.find((s) => t.includes(teinteStatut(s)) && de(s).length);
    const ici = vu !== null && cols.includes(vu) ? vu : (plein('encours') ?? plein('afaire') ?? plein('attente') ?? cols.find((s) => de(s).length) ?? cols[0] ?? '');
    return (
      <div class="pile" role="region" aria-label={`Kanban ${v.nom}`}>
        <div class="etats" role="group" aria-label="Statut affiché">{cols.map((s) => <button type="button" class="puce" data-t={teinteStatut(s)} key={s} aria-pressed={s === ici} onClick={() => voir(s)}>{nom(s)} <span class="att">{de(s).length}</span></button>)}</div>
        <Colonne v={v} l={de(ici)} nom={ici} etats={etats} />
        {!de(ici).length && <p class="vide">Rien ici. Le bouton « … » d’une carte change son statut.</p>}
      </div>
    );
  }
  return (
    <div class="kanban" role="region" aria-label={`Kanban ${v.nom}`} tabIndex={0} onDragEnd={() => poserSur(null)}>
      {cols.filter((s) => !statut || s === statut).map((s) => (
        <section key={s} class={`colonne${sur === s ? ' dessus' : ''}`} data-t={teinteStatut(s)} aria-label={nom(s)}
          onDragOver={(e) => (e.preventDefault(), sur !== s && poserSur(s))}
          onDragLeave={(e) => void (!e.currentTarget.contains(e.relatedTarget as Node | null) && poserSur(null))}
          onDrop={(e) => {
            e.preventDefault();
            poserSur(null);
            const n = l.find((x) => x.chemin === e.dataTransfer?.getData('text/plain'));
            if (n) passer(n, v, s);
          }}>
          <h2>{nom(s)} <span class="att">{de(s).length}</span></h2>
          <Colonne v={v} l={de(s)} nom={s} etats={etats} />
        </section>
      ))}
    </div>
  );
}

function Calendrier({ v, l, avec, montrer }: { v: TVue; l: NoteLue[]; avec: boolean; montrer: (x: boolean) => void }) {
  const auj = jourLocal();
  const [mois, poser] = useState(auj.slice(0, 7));
  const changer = (n: number) => {
    const d = new Date(`${mois}-15T12:00:00`);
    d.setMonth(d.getMonth() + n);
    poser(jourLocal(d).slice(0, 7));
  };
  const premier = new Date(`${mois}-01T12:00:00`);
  const debut = plusJours(`${mois}-01`, -((premier.getDay() + 6) % 7));
  const nb = new Date(premier.getFullYear(), premier.getMonth() + 1, 0).getDate();
  const cases = Math.ceil((((premier.getDay() + 6) % 7) + nb) / 7) * 7;
  const jours = Array.from({ length: cases }, (_, i) => plusJours(debut, i));
  const parJour = new Map<string, { notes: NoteLue[]; taches: { n: NoteLue; t: Tache }[] }>();
  const de = (j: string) => parJour.get(j) ?? { notes: [], taches: [] };
  for (const n of l) {
    const j = valeur(n, v.jour).slice(0, 10);
    if (DATE.test(j)) parJour.set(j, { ...de(j), notes: [...de(j).notes, n] });
    if (avec) for (const t of n.taches) if (!t.faite && t.titre && t.echeance) parJour.set(t.echeance, { ...de(t.echeance), taches: [...de(t.echeance).taches, { n, t }] });
  }
  const sans = l.filter((n) => !DATE.test(valeur(n, v.jour).slice(0, 10)));
  const [sansVus, suite] = useMorceaux(sans, 20, v.id);
  const nom = premier.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const remplis = jours.filter((j) => j.startsWith(mois) && parJour.has(j));
  const TacheCal = ({ n, t }: { n: NoteLue; t: Tache }) => <button type="button" class="tc" title={`${t.titre} (${nomNote(n)})`} data-lien={n.chemin} onClick={(e) => suivre(e, n.chemin)}><Icone nom="list-todo" /><span><span class="sr">Tâche : </span>{t.titre}</span></button>;
  return (
    <div class="pile espace">
      <div class="rang entre"><div class="rang serre"><Bic nom="Mois précédent" icone="arrow-left" faire={() => changer(-1)} /><h2 class="mois" aria-live="polite">{nom}</h2><Bic nom="Mois suivant" icone="arrow-right" faire={() => changer(1)} />
        {mois !== auj.slice(0, 7) && <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poser(auj.slice(0, 7))}>Ce mois-ci</button>}</div>
        <label class="coche"><input type="checkbox" checked={avec} onChange={(e) => montrer(e.currentTarget.checked)} />Montrer les tâches</label></div>
      {petit.value ? (
        <ul class="ui-card cal-tel">{remplis.map((j) => <li class="ligne" key={j}><div><p class="att phrase">{dateLisible(j)}</p>{de(j).notes.map((n) => <p key={n.chemin}><LienNote chemin={n.chemin} /></p>)}{de(j).taches.map((x) => <TacheCal key={`${x.n.chemin}|${x.t.ligne}`} {...x} />)}</div></li>)}{!remplis.length && <li class="att">Rien ce mois-ci.</li>}</ul>
      ) : (
        <div class="cal">
          {['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'].map((j) => <span class="j" key={j}>{j}</span>)}
          {jours.map((j) => <div key={j} class={`${j === auj ? 'auj' : ''}${j.startsWith(mois) ? '' : ' hors'}`}><span class="quantieme"><span class="sr">{leJour(j)}</span><span aria-hidden="true">{Number(j.slice(8))}</span></span>{de(j).notes.map((n) => <button type="button" key={n.chemin} data-t={teinteStatut(valeur(n, v.statut))} data-lien={n.chemin} title={nomNote(n)} onClick={(e) => suivre(e, n.chemin)}>{nomNote(n)}</button>)}{de(j).taches.map((x) => <TacheCal key={`${x.n.chemin}|${x.t.ligne}`} {...x} />)}</div>)}
        </div>
      )}
      {sans.length > 0 && <section class="pile" aria-label="Sans date"><h2>Sans date <span class="att">{sans.length}</span></h2><ul class="ui-card">{sansVus.map((n) => <li class="ligne sans-date" key={n.chemin}><div><LienNote chemin={n.chemin} /></div><span class="cell"><ChampPropriete n={n} cle={v.jour} annonce /></span></li>)}</ul>{suite}</section>}
    </div>
  );
}
function Galerie({ l }: { l: NoteLue[] }) {
  const [vus, suite] = useMorceaux(l, 24);
  return <><div class="galerie">{vus.map((n) => <CarteNote key={n.chemin} n={n} />)}</div>{suite}</>;
}

export function Vue({ id }: { id: string | undefined }) {
  const v = vues.value.find((x) => x.id === id);
  if (!v)
    return (
      <div class="scene"><section class="ecran etroit"><h1>Vue introuvable</h1><p>Elle a été retirée, ou n’est pas encore synchronisée sur cet appareil.</p><div class="rang"><button type="button" class="ui-btn" onClick={() => aller('notes')}>Voir les notes</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => reglerVue()}>Créer une vue</button></div></section></div>
    );
  return <UneVue v={v} />;
}
function UneVue({ v }: { v: TVue }) {
  const c: Choix = { ...CHOIX_VUE, ...reglages.value.vues[v.id] };
  const poser = (x: Partial<Choix>) => regler({ vues: { ...reglages.value.vues, [v.id]: { ...reglages.value.vues[v.id], ...x } } });
  const toutes = actives.value.filter((n) => valeur(n, 'type') === v.type);
  const possible = ([a]: (typeof AFFICHAGES)[number]) => (a === 'kanban' ? Boolean(v.statut) : a === 'calendrier' ? Boolean(v.jour) : true);
  const affichage = AFFICHAGES.filter(possible).some(([a]) => a === c.affichage) ? c.affichage : 'tableau';
  const kanbanTel = affichage === 'kanban' && petit.value; // ses onglets tiennent lieu de filtre
  const l = trier(toutes, v, kanbanTel ? { ...c, statut: '' } : c, nomNote);
  const etats = v.statut ? [...new Set([...valeursDe(v.statut), ...toutes.map((n) => valeur(n, v.statut)).filter(Boolean)])] : [];
  const clients = v.colonnes.includes('client') ? [...new Set(toutes.map((n) => valeur(n, 'client')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')) : [];
  const m = modeleDe(v.type);
  const neuf = nouveauType(v.type);
  const creer = () => proposerNouvelle({ type: m?.nom ?? '', dossier: dossierPour(v.type), intitule: neuf, props: m ? {} : { type: v.type } });
  const aide = petit.value ? '' : affichage === 'tableau' ? ' Changer une case change la note.' : affichage === 'kanban' ? ' Glisse une carte pour changer son statut.' : '';
  const compte = `${l.length === toutes.length ? '' : `${l.length} sur `}${toutes.length > 1 ? `${toutes.length} notes` : '1 note'}.${aide}`;
  const Filtre = ({ k, nom, liste, dit }: { k: 'client' | 'statut'; nom: string; liste: string[]; dit: (x: string) => string }) => (
    <select class="ui-select" aria-label={`Filtrer par ${nom.toLowerCase()}`} value={c[k]} onChange={(e) => poser({ [k]: e.currentTarget.value })}><option value="">{nom}</option>{liste.map((x) => <option key={x} value={x}>{x === c[k] && !petit.value ? `${nom} : ` : ''}{dit(x)}</option>)}</select>
  );
  return (
    <div class="scene"><section class="ecran large">
      <Retour />
      <div class="rang entre"><div><h1>{v.nom}</h1><p class="att">{toutes.length ? compte : `Les notes de type « ${nomValeur(v.type)} » s’affichent ici.`}</p></div>
        <div class="rang"><Bic nom="Régler la vue" icone="sliders-horizontal" faire={() => reglerVue(v)} /><button type="button" class="ui-btn" onClick={creer}><Icone nom="plus" />{neuf}</button></div></div>
      {!toutes.length ? <p class="vide">Aucune note pour l’instant. « {neuf} » en crée une dans {lisibleChemin(dossierPour(v.type))}, avec ses propriétés.</p> : (
        <>
          <div class="vues">
            <div class="ui-tabs" role="group" aria-label="Affichage">{AFFICHAGES.filter(possible).map(([a, nom, icone]) => <button type="button" key={a} class="ui-tabs__trigger" aria-pressed={affichage === a} onClick={() => poser({ affichage: a })}><Icone nom={icone} />{nom}</button>)}</div>
            <div class="filtres">
              {clients.length > 1 && Filtre({ k: 'client', nom: 'Client', liste: clients, dit: (x) => nomDeChemin(viser(x) ?? x) })}
              {etats.length > 1 && !kanbanTel && Filtre({ k: 'statut', nom: 'Statut', liste: etats, dit: nomValeur })}
              {affichage !== 'calendrier' && <select class="ui-select" aria-label="Trier" value={v.jour ? (c.tri === v.jour ? 'jour' : c.tri) : c.tri === 'jour' ? 'nom' : c.tri} onChange={(e) => poser({ tri: e.currentTarget.value, sens: 1 })}>{v.jour && <option value="jour">Par date</option>}<option value="nom">Par nom</option>{(petit.value ? v.colonnes : [c.tri]).filter((k) => !['jour', 'nom', v.jour].includes(k)).map((k) => <option key={k} value={k}>{nomChamp(k)}</option>)}</select>}
            </div>
          </div>
          {!l.length ? <div class="vide rang entre"><span>Aucune note avec ces filtres.</span><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poser({ statut: '', client: '' })}>Tout afficher</button></div>
            : affichage === 'tableau' ? <Tableau v={v} l={l} c={c} poser={poser} /> : affichage === 'kanban' ? <Kanban v={v} l={l} statut={c.statut} /> : affichage === 'calendrier' ? <Calendrier v={v} l={l} avec={c.taches} montrer={(taches) => poser({ taches })} /> : <Galerie l={l} />}
        </>
      )}
    </section></div>
  );
}
