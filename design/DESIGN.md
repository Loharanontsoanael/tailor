# Tailor : règles de design

Ce fichier décrit la page d'accueil (`accueil.html`) telle qu'elle a été validée en décembre 2026. Toute nouvelle page du projet (spec, démo, docs) part de ces règles.

## L'idée

Tailor est un tailleur pour pages web : il ajuste la page à chaque visiteur, sans rien inventer, et dit toujours pourquoi. La page doit ressembler à un atelier soigné, pas à un tableau de bord SaaS :
- des objets réels : un mètre ruban, une aiguille, des épingles, un crayon bleu ;
- des phrases honnêtes, écrites en clair là où on les lit ;
- un seul élément fort par section.

## Couleurs

Quatre couleurs, pas une de plus.

| Rôle | Valeur | Variable |
|---|---|---|
| Fond | `#ffffff` | |
| Encre (titres, texte fort) | `#16171b` | `--ink` |
| Klein (actions, liens, traits de crayon, lumière) | `#2440e6` | `--lav` |
| Sombre (fenêtres sombres, photo) | `#1a2422` | `--deep` |

Nuances autorisées, dérivées des couleurs ci-dessus :
- texte courant `#4b4e57` (`--body`) ;
- texte secondaire `#8b8d94` (`--mute`) ;
- filets `#e6e6e8` (`--hair`) ;
- texte clair sur fond sombre `#b9c2bf` ;
- mots-clés de code sur fond sombre `#8ea0ff`.

Aucun fond gris ni crème, aucun dégradé décoratif. Il y a trois exceptions de lumière, toutes en Klein :
- les reflets LED de l'atelier en 3D ;
- la lampe de Privacy ;
- le fondu au bord des rangées qui défilent.

Le crème (`#f2ece4`, `--cream`) n'apparaît que dans le hero, sur la photo : le bouton clair et le texte clair. Jamais en fond de section.

## Typographie

| Usage | Police | Taille ordinateur | Taille téléphone |
|---|---|---|---|
| Titres de section, citations, texte corrigé d'Ascend | Clash Display 600, interlettrage -0,02 em | 40 à 96 px | 30 à 40 px |
| Texte courant, notes du crayon bleu, boutons | Satoshi 400 / 500 / 600 | 16 à 20 px | 15 à 17 px |
| Code | Geist Mono | 13 à 16 px | 12 px |

Pas d'italique, ni d'Instrument Serif.

## Formes

- **La fenêtre à marche.** C'est la signature de la page. Le hero, Privacy et la fin de page sont des fenêtres sombres arrondies (marge 12 px, rayon 28 px ; sur téléphone, marge 8 px et rayon 20 px).
  - Elles sont découpées par un SVG blanc à trou, dont le chemin est recalculé selon la largeur de l'écran.
  - Chaque fenêtre a une marche où vient se loger un morceau de la section voisine :
    - le titre de la démo, dans le bas du hero ;
    - la dernière phrase de Measured, dans le haut de Privacy ;
    - le pied de page, dans le bas de la fin de page.
  - Sur téléphone, il n'y a plus de marche.
- **Les cartes** n'existent que là où elles imitent un vrai objet d'interface : les plats de la démo et les exemples de How it works. Elles ont un rayon de 20 px et un filet de 1 px, sans ombre. Jamais de carte dans le hero.
- **Les boutons** :
  - pleins en Klein pour l'action principale ;
  - en contour pour l'action secondaire ;
  - en lien souligné de Klein pour une action discrète, comme « Copy the two lines ».

## Les éléments propres à chaque section

| Section | Élément | Paramètre pour revenir en arrière |
|---|---|---|
| Hero | photo dans la fenêtre à marche | |
| Démo | la liste Little Oven Pizza qui se réordonne, avec « Moved up for you » et Undo | |
| How it works | 5 exemples ; sur ordinateur, tous visibles, en quinconce (une carte sur deux plus bas) | |
| Measured | l'atelier en 3D (mètre ruban, aiguille, boutons, épingles), puis les 5 tâches en citations du visiteur posées librement | `bb=0`, `burst=0`, `chrome=0`, `ch=0` |
| Privacy | la lampe : les signaux du visiteur à peine visibles, révélés par une lumière Klein | `pv=0` |
| Ascend | le texte de 2016 corrigé au crayon bleu : souligné ce que Tailor garde, rayé ce qu'il abandonne, la réponse dans la marge | `as=0` |
| Fin | « Add Tailor to your site. » en grand, les deux lignes de code, le pied de page dans la marche | `en=0` |

## Mouvement

- La démo se réordonne en direct.
- La lampe balaie une fois quand Privacy arrive à l'écran, puis suit la souris.
- Rien d'autre ne bouge au défilement : pas d'apparition au scroll.
- Avec `prefers-reduced-motion`, la lampe reste fixe.

## Contenu

- Pas de chiffre inventé. Tant que les tests ne sont pas publiés, la page le dit : « No results yet. The first runs are being measured… ».
- Les exemples (signaux du visiteur, plats, chambres) sont présentés comme des exemples.
- Les sources sont citées en entier (Ascend : Miikkulainen et al., AAAI 2018).
- Les phrases sont complètes, jamais de slogan de deux mots.

## Interdits

Ces motifs font « page faite par une IA » :
- les flèches décoratives, et « · » ou « // » comme séparateurs ;
- les sur-titres au-dessus des titres, les sections numérotées ;
- les fonds crème ou gris, les dégradés décoratifs, le halo flou décoratif ;
- les mots en italique, les étincelles, le point vert « en ligne » ;
- tout mettre en cartes, et les bordures à gauche ;
- trois blocs identiques côte à côte, et plus généralement les rangées d'éléments identiques bien alignés : préférer un élément fort ou une composition libre ;
- les pilules décoratives (les boutons restent ronds) ;
- les mots « simple » et « vrai », les chiffres inventés, les phrases de deux mots ;
- les apparitions au scroll, les effets de pixels ;
- les cartes coupées à gauche : une rangée qui déborde commence toujours à sa première carte et ne déborde qu'à droite, avec un fondu.

## Tailles d'écran

| Largeur | Comportement |
|---|---|
| 1300 px et plus | mise en page complète, les 5 cartes de How it works visibles d'un coup |
| 761 à 1399 px | règles tablette : la forme du hero s'adapte, les rangées défilent de côté, la lampe passe en colonne décalée |
| 760 px et moins | téléphone : une colonne, fenêtres sans marche, rangées au doigt avec fondu |

De 1300 à 1399 px, les deux premières lignes s'appliquent ensemble : les 5 cartes de How it works restent visibles, et le reste suit les règles tablette.

Vérifier chaque changement à 1440, 1280, 1024, 820 et 390 px. Pour le téléphone, utiliser `demo/mobile.html`, une iframe de 390 px qui reprend les paramètres de l'adresse.
