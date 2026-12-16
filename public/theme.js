// Thème appliqué avant l'affichage (clé commune aux outils de gharel.github.io).
try {
  const t = localStorage.getItem('skazy-outils:theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch {}
