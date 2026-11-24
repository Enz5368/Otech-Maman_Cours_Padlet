# Padlets pédagogiques

## Réglages de disposition et aide visible

La fenêtre « Personnaliser » comporte trois étapes : Disposition, Fond et Cartes. Chaque commande est accompagnée d’une explication visible. Les actions de publication, de partage et de gestion des ressources sont aussi expliquées dans l’espace professeur. Les choix sont appliqués uniquement avec « Enregistrer l’apparence » ; « Annuler » conserve le mur précédent.

Les cinq dispositions mémorisent chacune leur nombre de colonnes (1 à 8, ou automatique) et de lignes (1 à 20, ou tout afficher). Le mode Colonnes utilise des rubriques nommées ; réduire leur nombre replace les documents dans la première rubrique. Le mur horizontal propose une ou plusieurs lignes et continue vers la droite si les colonnes restent automatiques. Sur petit écran, les dispositions verticales réduisent les colonnes pour rester lisibles.

Limiter les lignes répartit les documents sur plusieurs pages avec « Page précédente » et « Page suivante ». Aucun document n’est supprimé. La recherche porte sur tout le mur, y compris les pages non affichées. Modifier une carte conserve sa page ; ajouter une carte montre sa page.

La migration additive `010_padlet_layout_settings.sql` ajoute `padlets.layout_settings` (JSONB). L’API l’expose dans `appearance.layout_settings` ; la base le conserve séparément de l’ancien JSON `appearance` pour permettre le retour à une version précédente. Les anciennes requêtes sans ce champ préservent les réglages enregistrés.

Les professeurs retrouvent leurs murs dans **Padlets**, depuis l’accueil, ou avec **Créer un Padlet** dans une séance. La page de connexion propose **Ouvrir un Padlet** pour saisir le lien reçu. Les élèves peuvent aussi ouvrir directement `/padlet/<slug>` sans compte. Toute la navigation reste dans le même onglet.

## Utilisation

**Ajouter un fichier** permet d’importer les documents, images, MP3 et MP4. Les lecteurs intégrés permettent leur consultation directement dans le mur, côté professeur et côté élève. La limite est de 250 Mo par fichier, dans le quota de stockage du compte. **Ajouter un lien** affiche la page ou la vidéo dans le Padlet ; certains sites interdisent l’intégration et restent accessibles par le bouton d’ouverture dans un nouvel onglet.

1. Donner un titre, choisir un lien, une disposition et l’accès avec ou sans mot de passe.
2. Ajouter des fichiers ou des liens, avec un titre, une description et une consigne facultatives. Un Word importé peut être modifié dans l’éditeur existant, avec enregistrement manuel.
3. Cliquer sur **Publier**, puis **Partager** pour copier le lien. Un brouillon ou un mur archivé est inaccessible aux visiteurs.
4. Déplacer les cartes avec Avant/Après ou par glisser-déposer. Masquer une carte la retire immédiatement du mur public. Les cartes supprimées passent dans une corbeille et peuvent être restaurées ou supprimées définitivement.

Les quatre fonds reprennent les couleurs du cartable : papier, bordeaux, lagon et sauge. Les vidéos importées sont lues par le navigateur ; un téléchargement reste possible si son codec n’est pas pris en charge. Les vidéos YouTube et Vimeo s’ouvrent dans un lecteur intégré après un clic. Aucun contenu distant n’est téléchargé par le serveur pour fabriquer des aperçus.

Les ressources importées avec **Ajouter un fichier**, y compris les anciennes, utilisent le lecteur adapté : image, vidéo, audio, Word ou PDF. **Voir le fichier** ouvre les textes, CSV, Markdown et JSON, un aperçu des PowerPoint et documents LibreOffice, ou la liste des éléments d’une archive ZIP. Le téléchargement reste facultatif. Les aperçus Office ne reproduisent pas toute la mise en page d’origine ; un PDF conserve le rendu exact. Limites du lecteur : 5 Mo pour le texte et 30 Mo pour Office/ZIP. Les formats sans lecteur affichent une explication sans lancer de téléchargement.

Le lecteur PDF est hébergé avec le site, avec navigation par page, zoom et texte accessible. Il ne dépend pas du lecteur PDF du navigateur et conserve les contrôles d’accès du Padlet. Le navigateur ne lance aucun téléchargement lors de l’ouverture d’un aperçu. Les PDF chiffrés doivent être fournis sans mot de passe de fichier (le Padlet lui-même peut rester protégé).

## Personnaliser le mur

Le bouton **Personnaliser** ouvre un aperçu et cinq dispositions : **Mosaïque** (cartes de hauteurs variées), **Grille** (rangées alignées), **Colonnes** (rubriques nommées), **Fil vertical** et **Mur horizontal**. La grille et la mosaïque peuvent avoir de 1 à 6 colonnes ou un nombre automatique ; le téléphone affiche une colonne lisible.

Les réglages incluent taille et espacement des cartes, police classique ou moderne, titres colorés, cartes blanches/pastels/sombres et coins arrondis ou droits. Chaque ressource peut aussi avoir sa propre couleur, depuis **Modifier**. Les fonds du cartable restent disponibles ; on peut choisir une couleur personnelle ou importer une photo PNG/JPEG/GIF/WebP de 8 Mo maximum, en couverture ou en motif, avec un voile réglable.

En mode **Colonnes**, on nomme et réordonne les rubriques dans Personnaliser. Chaque ressource peut être déplacée par glisser-déposer ou affectée à une rubrique avec le champ **Colonne** dans Modifier. Retirer une rubrique déplace ses ressources dans la première colonne, sans les supprimer. La recherche filtre titres, textes, descriptions, consignes et noms de fichiers.

L’aperçu n’enregistre rien. **Enregistrer l’apparence** applique les changements ; **Annuler** conserve le mur précédent. Les murs existants gardent leur disposition. Une duplication conserve les réglages, couleurs, rubriques et fond sans recopier les fichiers. Les photos de fond utilisent des routes contrôlées par le propriétaire ou le mot de passe du mur ; leur identifiant de fichier privé n’est pas exposé aux visiteurs.

La migration additive `009_padlet_appearance.sql` ajoute le JSON `padlets.appearance`, ainsi que `padlet_posts.section_id` et `padlet_posts.color`. Routes complémentaires : `GET /api/v1/padlets/{id}/background` et `GET /api/v1/public/padlets/{slug}/background`, avec Range et sans cache. Les autres API de création, modification et duplication acceptent les nouvelles options.

## Données et droits

Les audios MP3, M4A, WAV et OGG s’ajoutent avec **Ajouter un fichier** et s’écoutent directement dans le mur. Les M4A sont identifiés comme `audio/mp4`, même si le navigateur les envoie comme `audio/x-m4a` ou fichier binaire ; leur signature de conteneur est vérifiée avant stockage.

- `padlets` : propriétaire (`user_id`), titre, slug global unique, description, présentation, fond, publication, archivage, séance historique facultative, révision et version d’accès.
- `padlet_posts` : texte ou fichier, type, description, consigne, position, visibilité et corbeille.
- `padlet_grants` : session anonyme opaque de 12 heures, dont seul le SHA-256 est stocké, liée à un seul mur et à sa version d’accès.
- `padlet_attempts` : compteurs de tentatives persistants et partagés entre workers. Un succès ne consomme pas les tentatives des élèves qui partagent une connexion réseau.

La migration `008_padlets.sql` est additive. Les cours et leur JSON historique restent indépendants. Les sauvegardes globales PostgreSQL + fichiers incluent les Padlets ; l’export JSON historique d’un cours ne contient pas les murs indépendants.

Les écritures professeur utilisent la session et le CSRF existants. Toutes les requêtes privées vérifient le propriétaire. Le mot de passe est haché avec Argon2id. Les réponses publiques sont explicitement filtrées ; elles ne contiennent ni compte professeur, ni hash, ni chemin de stockage, ni identifiant de fichier privé.

Les autorisations élèves sont des cookies HttpOnly, Secure en production, SameSite Strict. Changer le mot de passe, le lien, l’accès, la publication ou l’archivage invalide les autorisations précédentes. **Quitter** révoque la session du mur. Chaque requête de fichier, y compris une plage vidéo, vérifie l’état du mur, de la carte et de l’autorisation. Aucune route de fichiers professeur n’est rendue publique. Les réponses ne sont pas mises en cache et les routes publiques ont `noindex, nofollow, noarchive`.

Les textes sont insérés avec les API DOM, sans interprétation HTML. Les liens sont limités à HTTP(S) ; les lecteurs externes sont reconstruits depuis des identifiants YouTube/Vimeo validés. SVG est refusé dans les uploads des murs. Les autres validations et quotas réutilisent le stockage existant.

## API `/api/v1`

| Route | Fonction |
|---|---|
| `GET, POST /padlets` | Liste privée et création |
| `GET, PUT, DELETE /padlets/{id}` | Lire, enregistrer ou supprimer son mur |
| `POST /padlets/{id}/duplicate` | Copier en brouillon |
| `POST /padlets/{id}/posts` | Ajouter une ressource (UUID client pour les réessais) |
| `PUT, DELETE /padlets/{id}/posts/{postId}` | Modifier ou mettre à la corbeille (`?permanent=true` pour vider) |
| `POST /padlets/{id}/posts/{postId}/restore` | Restaurer |
| `PUT /padlets/{id}/order` | Réordonner la liste complète |
| `POST /padlets/{id}/files` | Upload soumis aux quotas existants |
| `GET /public/padlets/{slug}` | Mur publié et cartes visibles |
| `POST /public/padlets/{slug}/unlock` | Contrôler le mot de passe et autoriser la visite |
| `POST /public/padlets/{slug}/lock` | Révoquer l’autorisation de cette visite |
| `GET /public/padlets/{slug}/posts/{postId}/content` | Fichier soumis au même contrôle d’accès, avec Range et `?download=true` |

## Vérification et limites

`backend/tests/test_padlets.py` couvre droits, publication, mots de passe, révocation, fichiers et plages, limites, corbeille, ordre et liens dangereux. `node tests/padlets-smoke.mjs` démarre une vraie API locale et vérifie le parcours navigateur professeur/élève, le Word natif, le PDF, la vidéo, l’image, le lien, le défilement, le mobile et la persistance. Les anciennes suites Word et cours restent exécutées.

La CI teste les migrations sur PostgreSQL 17. Après déploiement, `python -m scripts.verify_padlets` vérifie les routes HTTPS réellement publiques avec des données techniques temporaires, puis supprime uniquement son compte et ses données de test.

Limites : 100 murs par professeur, 200 cartes (corbeille comprise) par mur, Word 30 Mo, autres fichiers 250 Mo, dans le quota existant. Pas de commentaires ni de publication par les élèves. Pas de synchronisation temps réel : les élèves rechargent pour voir les modifications. Aucun service ne peut garantir une disponibilité absolue ; les murs sont persistants et accessibles tant que l’hébergement fonctionne et qu’ils sont publiés.
