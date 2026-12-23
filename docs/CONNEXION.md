# Se connecter avec GitHub

Le bouton « Se connecter avec GitHub » remplace la création d’une clé d’accès sur chaque appareil. Il faut l’activer une fois, pour tout le monde : une application déclarée sur GitHub, et un petit relais gratuit sur Cloudflare. Compte dix minutes, sur un ordinateur. Rien de ce qui suit n’est secret.

## 1. Déclarer l’application sur GitHub

1. Ouvre [cette page déjà remplie](https://github.com/settings/apps/new?name=Notes%20Cortex&description=Synchronise%20tes%20notes%20Cortex%20avec%20un%20d%C3%A9p%C3%B4t%20que%20tu%20choisis.&url=https%3A%2F%2Fgharel.github.io%2Fcortex%2F&public=true&webhook_active=false&contents=write&metadata=read). Si le nom est déjà pris, choisis-en un autre.
2. Garde **Expire user authorization tokens** coché, s’il est affiché.
3. Coche **Enable Device Flow**. C’est la seule case que le lien ne peut pas remplir.
4. Vérifie : **Webhook** → « Active » décoché ; **Repository permissions** → « Contents : Read and write », et rien d’autre que « Metadata : Read-only » ; **Any account** en bas.
5. **Create GitHub App**. Note le **Client ID** (il commence par `Iv`) et le nom qui termine l’adresse publique de l’application, `github.com/apps/…`. Aucune clé privée ni aucun « client secret » n’est utile : n’en crée pas.

## 2. Déployer le relais sur Cloudflare

GitHub n’accepte pas qu’une page web demande elle-même un accès. Ce relais transmet la demande, sans rien garder. L’application Windows s’en passe.

1. Dans [connexion.js](https://github.com/gharel/cortex/blob/main/relais/connexion.js), `CLIENT` doit contenir le Client ID.
2. https://dash.cloudflare.com → **Workers & Pages** → **Create** → **Start with Hello World!**. Nom : `cortex-connexion`. Puis **Deploy**.
3. **Edit code** : efface tout, colle le contenu du fichier, puis **Deploy**.
4. Ouvre l’adresse du relais, de la forme `https://cortex-connexion.ton-nom.workers.dev`. Elle doit afficher `"pret":true`.

## 3. L’indiquer à Cortex

Remplis `public/connexion.json`, puis publie :

```json
{ "application": "notes-cortex", "client": "Iv…", "relais": "https://cortex-connexion.ton-nom.workers.dev" }
```

Tant qu’une valeur manque, Cortex propose seulement la clé d’accès.

## À savoir

- L’accès dure huit heures et se renouvelle seul. Après six mois sans ouvrir Cortex sur un appareil, il faut s’y reconnecter.
- Cortex n’ouvre que les dépôts choisis sur GitHub. Pour en retirer un : Réglages, Notes et synchro, « Gérer l’accès ».
- Le relais voit passer les codes et les jetons d’accès, sans les écrire nulle part. Il ne voit jamais les notes : elles vont directement de l’appareil à GitHub. Pour s’en passer, « Utiliser une clé d’accès à la place ».
- Le relais n’accepte que les pages de `gharel.github.io`. Pour ta propre copie de Cortex, change `ORIGINE` en haut du fichier.
