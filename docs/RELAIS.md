# Être prévenu application fermée

Sur un téléphone, une application web fermée ne peut pas se réveiller seule. Ce relais le fait : un petit programme gratuit, sur ton compte Cloudflare. Il ne reçoit que des heures et l’adresse d’envoi de tes appareils, jamais le texte de tes tâches. Compte dix minutes, sur un ordinateur.

## 1. Créer le relais

1. Ouvre https://dash.cloudflare.com et connecte-toi, ou crée un compte gratuit. Aucun domaine n’est nécessaire.
2. **Workers & Pages** → **Create** → **Start with Hello World!**. Nom : `cortex-relais`. Puis **Deploy**.
3. **Edit code** : efface tout, colle le contenu de [worker.js](https://github.com/gharel/cortex/blob/main/relais/worker.js) (bouton « Copy raw file »), puis **Deploy**.

## 2. Lui donner sa mémoire, son mot de passe et son rythme

1. **Storage & Databases** → **KV** → **Create** : nomme l’espace `cortex`.
2. Dans le Worker, **Bindings** → **Add** → **KV namespace** : nom de variable `DONNEES`, espace `cortex`.
3. **Settings** → **Variables and Secrets** → **Add** : type **Secret**, nom `MOT_DE_PASSE`, valeur longue et tirée au hasard (ton gestionnaire de mots de passe sait en créer une). Garde-la pour l’étape 3.
4. **Settings** → **Trigger events** → **Add** → **Cron triggers** : `* * * * *`, soit chaque minute.
5. Ouvre l’adresse du relais, de la forme `https://cortex-relais.ton-nom.workers.dev`. Elle doit afficher `"pret":true`.

## 3. Relier tes appareils

Dans Cortex, **Réglages** → **Rappels** → **Être prévenu application fermée** :

1. colle l’adresse du relais et le mot de passe ;
2. sur le téléphone, appuie sur **Relier cet appareil** et accepte les notifications. Sur iPhone, Cortex doit d’abord être ajouté à l’écran d’accueil, puis ouvert de là ;
3. sur le PC, l’adresse et le mot de passe suffisent : il envoie au relais les heures des rappels créés sur l’ordinateur.

## À savoir

- Si un rappel créé sur le PC sonne avant que le téléphone ait synchronisé, la notification dit seulement « Un rappel est arrivé à échéance ».
- Cloudflare peut exceptionnellement sauter une minute. Le rappel s’affiche alors à l’ouverture suivante de Cortex.
- Le relais n’accepte que les pages de `gharel.github.io`. Si tu publies ta propre copie de Cortex, change `ORIGINE` en haut du fichier.
