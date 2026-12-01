# Terminaux de paiement : Adyen, myPOS, SumUp

Recherche du 01.12.2026, faite par un vrai chargement des pages officielles de chaque prestataire. Elle dit, prestataire par prestataire, ce que chacun demande avant qu'un adaptateur de l'Edge Function `caisse-tpe` soit écrit. Aucun appel n'a été fait aux API. Aucune clé n'a été demandée ni utilisée. Aucun code de paiement n'est écrit dans ce lot.

La règle reste celle du 11.11.2026 : pas d'adaptateur sans la doc officielle du sens de chaque statut et sans un compte d'essai ; aucune donnée de carte reçue ni stockée ; l'argent ne passe jamais par Samper Consulting. Modèle suivi : `docs/caisse-tpe/payrexx-reference.md`.

Fiabilité : tout ce qui est écrit vient des pages officielles listées dans chaque fiche, sauf les lignes marquées « relevé par recherche, page non relue », qui reposent sur un résumé de moteur de recherche et restent à confirmer.

## Synthèse

| Question | Adyen | myPOS | SumUp |
|---|---|---|---|
| 1. Pilotage par API en ligne depuis une Edge Function | Oui. Terminal API par les adresses « Cloud device API ». Mode asynchrone obligatoire pour nous (le mode synchrone garde la connexion 150 secondes, la règle du socle est huit secondes par appel). | Oui. ePOS API par la passerelle myPOS. Seulement sur les terminaux Carbon, Ultra, Sigma et Flex. | Oui. Cloud API, pour le Solo. |
| 2. TWINT sur le terminal en Suisse | Oui : QR code affiché sur l'écran du terminal, en CHF. | Oui sur les terminaux myPOS en Suisse, si le versement est en CHF. Le déclenchement de TWINT par l'ePOS API n'est pas documenté. | Oui par la Cloud API, pour un marchand suisse dont l'inscription TWINT est faite, Solo en version 3.3.43.7 au moins. Le terminal propose TWINT de lui-même. |
| 3. Essai sans argent réel | Compte d'essai gratuit en ligne. Terminal et carte d'essai à commander. | Portail partenaire de démo et compte marchand de démo, sans documents. Terminal de démo physique, livré avec une carte de démo. | Compte marchand « sandbox » ouvert depuis le tableau de bord SumUp. Solo virtuel : essai du jumelage et du paiement sans terminal. |
| 4. Statuts et « client débité » | Le mieux documenté. Lecture du statut par une requête dédiée, même quand la réponse du paiement s'est perdue. Un piège : un `Cancel` peut porter un accord (`APPROVED`). | Six statuts décrits en une phrase. `Failed` et `Canceled` ne disent pas tout. | Deux lectures à croiser (le paiement sur le terminal, puis la transaction). `failed` regroupe refus, interruption et délai de traitement. |
| 5. Jumelage, clé par marchand | Pas de code : le terminal est attribué au compte par Adyen. Clé d'API du compte de la maison. | Code d'activation produit par l'API, à saisir sur le terminal. Identifiants marchand, plus des identifiants partenaire de Samper Consulting. | Code de jumelage affiché par le Solo, envoyé à l'API. Clé d'API du compte de la maison, ou OAuth. |
| 6. Pourboire sur le terminal ; quatre derniers chiffres | Pourboire documenté (`TipAmount`). Numéro masqué avec les six premiers et les quatre derniers chiffres, et parfois la date d'expiration dans la réponse. | Pourboire dans la demande documenté, celui saisi sur le terminal non. `pan` rendu en `****6693` : conforme. | Pourboire documenté (`tip_rates`, `tip_amount`). `card.last_4_digits` : conforme. |
| 7. Un compte par établissement, rien pour Samper Consulting | Oui. Contrat direct. Facture minimale selon le secteur. | Compte marchand par établissement, mais l'API exige que Samper Consulting soit partenaire myPOS (compte d'intégrateur ; le programme propose des commissions). | Oui. Une clé d'affiliation de Samper Consulting identifie l'intégration ; aucune commission n'est documentée. |
| Méthodes de l'interface que la doc permet d'écrire | 4 sur 7 entières, 3 en partie | 2 sur 7 entières, 5 en partie | 6 sur 7 entières, 1 en partie |

**Recommandation.** Commencer par SumUp : compte d'essai en libre-service, Solo virtuel, jumelage par code qui tient tel quel dans l'interface, TWINT par l'API, quatre derniers chiffres rendus proprement. Adyen ensuite, pour une maison qui a déjà un contrat Adyen : c'est la doc la plus solide sur les statuts, mais le contrat vise de plus gros volumes et la réponse porte plus de données de carte que le cadre n'en veut. myPOS attend une décision de Jérémy : son API passe par un compte partenaire de Samper Consulting, ce qui touche la règle « sans compte de plateforme ».

## Interface du socle, rappel

Méthodes : `jumeler`, `dejumeler`, `etat`, `demarrer`, `statut`, `annuler`, `rembourser`. Statuts rendus : `en_cours`, `approuve`, `refuse`, `annule`, `expire`, `incertain`. Dans `machine.js`, `refuse`, `annule` et `expire` sont finaux dès qu'ils sont posés : un adaptateur qui rend « refusé » pour un paiement débité provoque un second débit. Un accord ne vaut que pour le montant demandé, pourboire à part (`montantCentimes` hors pourboire, `pourboireCentimes` à côté). Le socle interroge (`statut`) ; il n'écoute aucun webhook.

---

## Adyen

### Pages lues

L'en-tête de chaque page Adyen porte un champ `last_modified`. Il ne suit pas toujours le contenu (la page « Make a payment » affiche 2020 et montre des exemples datés de 2026) : il est recopié tel quel, sans valeur de preuve.

| Page | Adresse | `last_modified` affiché |
|---|---|---|
| Intégration en ligne (cloud) | https://docs.adyen.com/point-of-sale/design-your-integration/choose-your-architecture/cloud | 30.10.2026 |
| Lancer un paiement | https://docs.adyen.com/point-of-sale/basic-tapi-integration/make-a-payment | 13.05.2020 |
| Lire le statut d'une transaction | https://docs.adyen.com/point-of-sale/basic-tapi-integration/verify-transaction-status | 27.01.2021 |
| Lire les réponses et les erreurs | https://docs.adyen.com/point-of-sale/error-scenarios | 20.08.2019 |
| Annuler un paiement en cours | https://docs.adyen.com/point-of-sale/basic-tapi-integration/cancel-a-transaction | 13.09.2023 |
| Remboursement référencé | https://docs.adyen.com/point-of-sale/basic-tapi-integration/refund-payment/referenced | 22.01.2025 |
| Pourboire sur le terminal | https://docs.adyen.com/point-of-sale/tipping/tipping-from-terminal | 19.05.2026 |
| TWINT | https://docs.adyen.com/payment-methods/twint | 01.12.2026 |
| Tests en caisse | https://docs.adyen.com/point-of-sale/testing-pos-payments | 02.08.2019 |
| Ouvrir un compte | https://docs.adyen.com/set-up-adyen-payments | 19.03.2024 |
| Tarifs | https://www.adyen.com/pricing | relevé par recherche, page non relue |
| Schéma de la réponse (`MaskedPan`, `SensitiveCardData`) | https://docs.adyen.com/api-explorer/terminal-api/1/post/payment | relevé par recherche, page non relue |

### 1. Pilotage

Le logiciel de caisse envoie des messages Terminal API à Adyen, qui les route vers le terminal par Internet. Adresse d'essai : `https://device-api-test.adyen.com/v1/merchants/{merchantAccount}/devices/{deviceId}/sync` ou `/async`. En production pour la Suisse : préfixe `live` (centre de données EU). Les anciennes adresses `terminal-api-*.adyen.com` restent servies, Adyen recommande les nouvelles.

- Le mode `/sync` garde la connexion ouverte jusqu'au résultat, avec un délai de plus de 150 secondes. Il est incompatible avec la règle des huit secondes par appel.
- Le mode `/async` répond `200 OK` quand le terminal a reçu la demande. Le résultat arrive par notification d'événement, ou par une requête de statut envoyée sur `/sync`.
- Il faut demander au support Adyen d'activer les WebSockets pour le compte.
- La bibliothèque officielle pour Node ne prend pas encore en charge les nouvelles adresses (« seulement Java » selon la page) : l'adaptateur appellera l'API en `fetch`, sans bibliothèque.

### 2. TWINT et moyens en CHF

Le client ouvre TWINT et scanne le QR code affiché par le terminal. TWINT : Suisse, CHF. Les cartes acceptées dépendent du contrat ; la liste exacte n'a pas été relevée. Une condition d'entité locale pour TWINT en caisse a été relevée par recherche, page non relue.

### 3. Essai

Compte d'essai gratuit sur https://www.adyen.com/signup, qui ouvre le « test Customer Area ». Une carte d'essai Adyen se commande depuis ce même espace ; un terminal d'essai aussi. Le compte d'essai ne garantit pas l'ouverture d'un compte réel.

### 4. Paiement, statut, annulation, remboursement

**Démarrer.** `PaymentRequest`, en-tête `MessageHeader` avec `SaleID` (notre identifiant de caisse), `ServiceID` (1 à 10 caractères, unique sur 48 heures pour ce terminal) et `POIID` (modèle et numéro de série, par exemple `V400m-324688179`). Montant en nombre décimal (`RequestedAmount` 10.99), pas en centimes.

**Lire le statut.** `TransactionStatusRequest` avec la référence du message d'origine (`SaleID`, `ServiceID`, catégorie `Payment`). Comme nous choisissons le `ServiceID` avant l'envoi, le paiement se retrouve même si la réponse au démarrage s'est perdue. C'est le seul des trois prestataires où ce cas est couvert proprement.

- `Failure` + `InProgress` : toujours en cours. La page dit de relancer sans délai, « le terminal s'en charge » ; une autre page dit toutes les cinq secondes.
- `Failure` + `NotFound` : Adyen n'a pas reçu la demande, ou les identifiants sont faux.
- `Success` : la transaction a fini. Le résultat est dans la réponse d'origine recopiée (`RepeatedResponseMessageBody`).

**Résultat d'un paiement** (`PaymentResponse.Response`) :

| Adyen | Sens donné par la doc | Socle proposé | Certitude |
|---|---|---|---|
| `Success` | payé | approuvé, montant = `AuthorizedAmount` moins `TipAmount` | documenté |
| `Partial` | payé en partie (autorisation partielle) | incertain | choix prudent |
| `Failure` + `Aborted` | annulé depuis la caisse | annulé | documenté |
| `Failure` + `Cancel`, sauf `refusalReason` « Approved » | annulé sur le terminal, ou délai du terminal dépassé | annulé | documenté |
| `Failure` + `Cancel` avec `refusalReason` « Approved », `message` APPROVED | la doc dit « ne pas réessayer » : accord possible | incertain | documenté, sens à confirmer |
| `Failure` + `Refusal`, `InvalidCard`, `WrongPIN`, `NotAllowed` | refusé | refusé | documenté |
| `Failure` + `Busy` | terminal occupé par une autre transaction | refusé, message « terminal occupé » | documenté |
| `Failure` + `DeviceOut`, `UnreachableHost` | terminal hors ligne ou sans accès à Adyen, à réessayer | refusé | documenté |
| `Failure` + « Communication timeout » | délai de traitement, transaction annulée | annulé | documenté |
| `Failure` + `MessageFormat`, `UnavailableService` | demande invalide ou non prise en charge | refusé, message technique | documenté |
| Notification `Reject` « Timed out waiting for response from POI » ou « Did not receive a response » | le terminal n'a pas répondu, le paiement peut encore aboutir | incertain, puis lecture du statut | documenté |
| `NotFound` à la lecture du statut | demande non reçue | incertain, à trancher | choix prudent |
| Tout autre cas | | incertain | règle du socle |

Adyen demande de coder sur `ErrorCondition` et jamais sur `refusalReason` ou `message`. Le cas `Cancel` avec « Approved » oblige pourtant à lire `refusalReason` une fois : c'est le seul endroit où l'adaptateur le ferait, pour aller vers « incertain », jamais vers « refusé ».

**Client débité :** `Success` ; `Partial` (en partie) ; et peut-être `Cancel` avec « Approved ».

**Annuler.** `AbortRequest` sur `/sync`, avec la référence du paiement. Réponse `200 OK` sans corps ; le paiement rend ensuite `Failure` + `Aborted`. Impossible après la fin du paiement. La doc conseille de vérifier par une lecture de statut.

**Rembourser.** `ReversalRequest` envoyée au terminal (remboursement référencé), avec l'identifiant `tenderReference.pspReference` et l'horodatage du paiement d'origine. `Success` veut dire « demande reçue » : l'issue arrive plus tard par le webhook standard `CANCEL_OR_REFUND`, que le socle n'écoute pas. La doc ne distingue pas annulation du jour et remboursement. Un remboursement par l'API Checkout côté serveur existe aussi : page non lue.

**Délais.** Un paiement expire au bout de 150 secondes en ligne. Le socle passe en incertain à 120 secondes (`DELAI_REPONSE_MS`), puis accepte encore la réponse finale : rien ne casse, mais un paiement lent sera montré « incertain » une demi-minute avant d'aboutir.

### 5. Jumelage et clé

- Pas de code de jumelage. Le terminal commandé chez Adyen est attribué au compte marchand ou au magasin dans le Customer Area. Le `POIID` se lit sur le terminal (menu « Device info »).
- Clé d'API créée dans le Customer Area de la maison, avec le rôle « Cloud Device API ». Une clé d'essai, une autre en production. En-tête `x-API-key`.
- Vérifier qu'un terminal est bien attribué : `GET /terminals` de la Management API (cité par la page des erreurs ; demande un rôle de plus sur la clé, page non lue).

### 6. Pourboire et carte

- Pourboire sur le terminal : réglé dans le Customer Area ou par la Management API (`/terminalSettings`, objet `gratuities`), déclenché par `tenderOption=AskGratuity` dans la demande. La réponse rend `TipAmount` (absent si pas de pourboire) et `AuthorizedAmount`, qui vaut achat plus pourboire.
- Carte : la réponse porte `MaskedPan` sous la forme `541333 **** 9999` (six premiers et quatre derniers chiffres) et un objet `SensitiveCardData` qui, dans les exemples, contient la date d'expiration. Une clé `cardSummary` (quatre derniers chiffres) dans `AdditionalResponse` a été relevée par recherche, page non relue.
- Conséquence : ces champs ne sont pas dans la liste blanche et n'en sortiront pas. Mais ils traversent la mémoire de l'Edge Function, ce que le cadre « aucune donnée de carte reçue » ne prévoyait pas. `finCarte` ne se remplit que si `cardSummary` est confirmé ; sinon il reste vide.

### 7. Contrat

Un compte marchand Adyen par maison, contrat direct. Pas de frais mensuels ni d'installation selon la page des tarifs (relevé par recherche), mais une facture minimale qui dépend du secteur. Terminaux vendus ou loués par Adyen. Aucun compte de plateforme n'est nécessaire.

### Ce qui manque

1. La durée réelle d'une requête de statut sur `/sync` quand le paiement est en cours (« le terminal s'en charge ») : à mesurer sur le compte d'essai contre la limite de huit secondes.
2. Si le mode `/async` exige une adresse de notification déclarée, même quand on lit le statut par interrogation.
3. Le sens exact de `Cancel` avec « Approved » : argent pris ou non.
4. La confirmation de `cardSummary`, et la possibilité de ne pas recevoir `SensitiveCardData`.
5. L'issue d'un remboursement sans webhook.

---

## myPOS

### Pages lues

| Page | Adresse |
|---|---|
| ePOS API, présentation | https://developers.mypos.com/apis/epos |
| ePOS API, méthodes de paiement | https://developers.mypos.com/apis/epos/payment |
| Modèles et types (statuts) | https://developers.mypos.com/apis/epos/models-and-types |
| Créer un paiement | https://developers.mypos.com/apis/epos/payment/epos-create-payment |
| Annuler un paiement | https://developers.mypos.com/apis/epos/payment/epos-delete-payment-by-id |
| Créer un remboursement | https://developers.mypos.com/apis/epos/payment/epos-create-refund |
| Code d'activation d'un terminal | https://developers.mypos.com/apis/epos/terminal/epos-terminal-activation-code |
| Authentification (Identity API) | https://developers.mypos.com/apis/identity |
| Environnement de démo | https://developers.mypos.com/guides/troubleshooting-guides/testing-and-demo-environment |
| TWINT chez myPOS | https://help.mypos.com/hc/en-ch/articles/29824456603676-What-is-TWINT |
| Programme partenaire | https://www.mypos.com/en-gb/become-a-partner (relevé par recherche, page non relue) |
| Spécification Swagger | https://developers.mypos.com/pos-83.json (non téléchargée) |

Les pages myPOS n'affichent pas de date de mise à jour.

### 1. Pilotage

API REST appelée par Internet : `https://demo-api-gateway.mypos.com/epos/v1/payments` en démo, adresse de production sur le même modèle. Disponible seulement pour les terminaux myPOS Carbon, Ultra, Sigma et Flex. Les autres modèles (dont le myPOS Go) n'y ont pas accès.

### 2. TWINT et moyens en CHF

TWINT est accepté sur les terminaux myPOS des marchands suisses, par un QR code à l'écran ; myPOS l'active sur le compte, le versement doit être en CHF, le terminal doit rester en ligne. La demande de paiement de l'ePOS API n'a aucun champ de moyen de paiement : rien ne dit qu'un paiement lancé par l'API puisse se régler par TWINT.

### 3. Essai

- Compte marchand de démo sur `merchant-demo.mypos.eu`, sans documents ni données personnelles. Code de double authentification fixe : 1111.
- Portail partenaire de démo : `https://demo-partners.mypos.com`. Les identifiants de démo ne servent pas en production.
- Terminal de démo physique, livré avec une carte de démo ; les vraies cartes n'y passent pas. Sans contact sous 25 EUR ; pas de code PIN en démo.

### 4. Paiement, statut, annulation, remboursement

**Démarrer.** `POST /epos/v1/payments` : `reference_number` (notre référence, 50 caractères au plus), `amount` (`value` en centimes, `currency_code`, `tip` facultatif), `terminal_id` (TID à huit chiffres). Réponse 201 avec `payment_id`, `status`, `expire_at`.

**Lire.** `GET /epos/v1/payments/{id}`. La liste `GET /epos/v1/payments` par terminal permet de retrouver un paiement par notre `reference_number` si la réponse au démarrage s'est perdue (lecture paginée, pas de recherche directe documentée).

**Statuts** (énumération « Payment Status ») :

| myPOS | Sens donné par la doc | Socle proposé | Certitude |
|---|---|---|---|
| `InProgress` | créé et envoyé au terminal, pas encore réglé | en cours | documenté |
| `Success` | autorisé par l'émetteur, terminé | approuvé | documenté ; montant et pourboire à confirmer |
| `Rejected` | refusé par l'émetteur ou les règles de risque | refusé | documenté |
| `Canceled` | annulé avant la fin, par le marchand ou par expiration | annulé ; expiré si `expire_at` est passé | documenté, sans distinction |
| `Failed` | « n'a pas pu être traité » (erreur technique ou de traitement) | incertain | sens à confirmer |
| `Reversed` | un paiement réussi a été annulé avant règlement | incertain pendant un paiement ; attendu après une annulation | documenté |
| Tout autre texte | | incertain | règle du socle |

`Failed` ne dit pas si l'erreur survient avant ou après l'accord de l'émetteur. Tant que ce n'est pas confirmé, il ne devient pas « refusé ».

**Client débité :** `Success` ; `Reversed` (débité puis rendu) ; peut-être `Failed`.

**Annuler.** `DELETE /epos/v1/payments/{id}`, réponse 202 « Accepted » avec un statut souvent encore `InProgress` : il faut relire ensuite.

**Rembourser.** Annulation avant règlement : `POST /epos/v1/payments/{payment_id}/reversal` (le cas « même jour » du socle). Remboursement : `POST /epos/v1/payments/refund` avec montant et `terminal_id`, « sur le terminal » ; la doc ne dit pas si la carte doit être présentée. Une variante par `reference_number` existe (page « Terminal Refund », non lue).

**Délais.** L'exemple montre `expire_at` trente jours après la création : la durée réelle d'attente d'un paiement n'est pas dite.

### 5. Jumelage et clé

- Le sens est inversé par rapport à l'interface : l'API produit un code (`POST /pos/v1/terminals/activation`, avec le numéro de série, la devise, le compte de versement et le libellé de relevé), que la personne saisit sur le terminal. Un code de désactivation existe sur le même modèle. Le message rendu par `jumeler` porterait ce code à afficher.
- Authentification à quatre en-têtes : jeton OAuth de l'intégration (`client_*`, `secret_*`, une heure), session marchand (`cli_*`, `sec_*`, cinq minutes), `X-Partner-Id` et `X-Application-Id`. Les identifiants `cli_` et `sec_` sont propres à chaque maison, reçus après qu'elle a approuvé l'intégration ; les autres sont ceux de Samper Consulting.
- Trois échecs d'authentification de suite bloquent le compte : l'adaptateur ne réessaie jamais une session refusée.

### 6. Pourboire et carte

- Le champ `tip` de la demande est documenté. Un pourboire saisi par le client sur le terminal (l'article d'aide parle de montants de pourboire libres) n'apparaît pas dans les réponses documentées, sauf le reçu (`amount_tip`, `amount_total`).
- Carte : `pan` rendu masqué, quatre derniers chiffres seuls (`****6693`), `auth_code`, `card_qualifier` (marque). Conforme au cadre. Le reçu porte aussi `emboss_name` (nom du porteur) : la lecture du reçu n'est pas utilisée.

### 7. Contrat

Compte marchand myPOS par maison (le terminal Carbon est affiché à 219 CHF hors TVA, sans abonnement, selon la page suisse relevée par recherche). Mais l'ePOS API exige une intégration enregistrée au portail partenaire : Samper Consulting devrait devenir partenaire myPOS. L'inscription est gratuite et le programme parle de commissions versées aux partenaires (relevé par recherche, page non relue). L'argent des ventes ne passe pas par le partenaire. C'est une décision à prendre : la règle dit « sans compte de plateforme ni commission pour Samper Consulting ».

### Ce qui manque

1. La décision sur le compte partenaire, et l'assurance écrite qu'aucune commission n'est versée.
2. Le sens de `Failed` : avant ou après l'accord.
3. Si `amount.value` d'un paiement réussi comprend le pourboire saisi sur le terminal.
4. TWINT lancé par l'ePOS API.
5. La durée d'attente réelle d'un paiement, et l'idempotence d'un second `POST` avec la même référence.
6. L'état en ligne du terminal (la fiche du terminal donne `Active`, pas la connexion).

---

## SumUp

### Pages lues

| Page | Adresse |
|---|---|
| Cloud API, guide | https://developer.sumup.com/terminal-payments/cloud-api/ |
| Readers, référence | https://developer.sumup.com/api/tags/readers/ |
| Créer un paiement sur le terminal | https://developer.sumup.com/api/readers/create-checkout/ |
| Lire un paiement sur le terminal | https://developer.sumup.com/api/readers/get-checkout/ |
| Lire une transaction | https://developer.sumup.com/api/transactions/get/ |
| Rembourser une transaction | https://developer.sumup.com/api/transactions/refund/ |
| Tests en caisse | https://developer.sumup.com/terminal-payments/testing/ |
| Démarrage, compte sandbox | https://developer.sumup.com/terminal-payments/quickstart/ |
| Autorisation (clé, OAuth, clé d'affiliation) | https://developer.sumup.com/tools/authorization/ |
| Tarifs en Suisse | https://www.sumup.com/de-ch/kreditkartenterminal/ (relevé par recherche, page non relue) |

Les pages SumUp n'affichent pas de date de mise à jour. Chaque page se lit aussi en texte en ajoutant `index.md` à l'adresse.

### 1. Pilotage

API REST appelée par Internet : `https://api.sumup.com/v0.1/merchants/{merchant_code}/readers/...`, en-tête `Authorization: Bearer`. Terminal concerné : le Solo, branché de préférence. Une variante existe pour le terminal SumUp Go (`go-checkout`, avec idempotence par `client_transaction_id`), non étudiée ici.

### 2. TWINT et moyens en CHF

TWINT passe par la Cloud API pour les marchands suisses dont l'inscription TWINT est faite, Solo en version 3.3.43.7 au moins. Il ne faut pas envoyer `twint` dans `payment_type` : le terminal propose TWINT de lui-même quand le marchand y a droit. Cartes : débit et crédit. CHF figure dans les devises des transactions.

### 3. Essai

Compte marchand « sandbox » créé depuis le tableau de bord (Réglages développeur, onglet sandbox), ou par une inscription développeur. Aucun argent réel. Le Solo virtuel simule le jumelage et le paiement sans terminal (code PIN toujours accepté, pas de vraie lecture de carte). Les montants de test simulent les refus : 1000 réussit, 1100 refuse, 4291 simule un délai de traitement, etc.

### 4. Paiement, statut, annulation, remboursement

**Démarrer.** `POST .../readers/{reader_id}/checkout` avec `total_amount` (`currency`, `value` en centimes). Réponse 201 avec `client_transaction_id` et `checkout_id`. Le terminal doit être en ligne ; après acceptation, il a 60 secondes pour afficher le paiement et refuse toute autre demande pendant ce temps. Aucune idempotence n'est documentée pour ce point d'entrée. Pour retrouver un paiement dont la réponse s'est perdue : poser notre identifiant dans `affiliate.foreign_transaction_id`, puis lire la transaction par ce champ.

**Lire, première source.** `GET .../readers/{reader_id}/checkout/{checkout_id}` : `status` parmi `pending`, `successful`, `failed`, `cancelled` ; `valid_until` (après cette heure, le paiement est annulé de lui-même) ; `payment_status` (texte, valeurs non listées). Pas de pourboire ni de carte dans cette réponse.

**Lire, seconde source.** `GET /v2.1/merchants/{merchant_code}/transactions?client_transaction_id=...` (ou `foreign_transaction_id`) : `status` parmi `PENDING`, `SUCCESSFUL`, `CANCELLED`, `FAILED`, `REFUNDED`, chacun décrit ; `amount` (en francs, nombre décimal, pourboire compris) ; `tip_amount` ; `card.last_4_digits` ; `card.type` ; `auth_code`.

| SumUp | Sens donné par la doc | Socle proposé | Certitude |
|---|---|---|---|
| `pending` ou `PENDING` | en cours, issue inconnue | en cours | documenté |
| `successful` et transaction `SUCCESSFUL` | payé | approuvé, montant = `amount` moins `tip_amount` | documenté |
| `cancelled` ou `CANCELLED` | annulé avant la fin | annulé ; expiré si `valid_until` est passé | documenté |
| `failed` et transaction `FAILED` | n'a pas abouti | refusé | documenté |
| `failed` sans transaction lisible, ou transaction `PENDING` | `failed` couvre aussi une interruption demandée et un délai de traitement | incertain | choix prudent |
| `failed` mais transaction `SUCCESSFUL` | les deux sources se contredisent | incertain | choix prudent |
| `REFUNDED` pendant un paiement | | incertain | choix prudent |
| Tout autre texte | | incertain | règle du socle |

`failure_reason` est un texte libre que la doc interdit de comparer : il sert au message, jamais au statut.

**Client débité :** transaction `SUCCESSFUL` (ou `PAID_OUT` dans `simple_status`) ; `REFUNDED` (débité puis rendu).

**Annuler.** `POST .../readers/{reader_id}/terminate`. Asynchrone, possible seulement tant que le terminal attend le client (carte, code PIN), sans confirmation. Le paiement interrompu remonte en `failed` : il faut relire la transaction avant de poser « annulé ».

**Rembourser.** `POST /v1.0/merchants/{merchant_code}/payments/{transaction_id}/refunds`, sans corps pour tout rembourser, avec `amount` en centimes pour une partie. Réponse 201. Côté serveur, sans la carte. Pas de distinction entre annulation du jour et remboursement.

**Délais.** 60 secondes pour que le terminal affiche le paiement ; 30 à 120 secondes pour choisir un pourboire. La durée totale d'attente de la carte n'est pas dite ; `valid_until` la donne paiement par paiement.

### 5. Jumelage et clé

- Le Solo, déconnecté du compte, affiche un code de jumelage (Connexions, API, Connecter), valable cinq minutes. L'API le reçoit (`POST .../readers` avec `pairing_code` et `name`) et rend l'identifiant du terminal. C'est exactement le champ `codeJumelage` de l'interface.
- Dé-jumeler : `DELETE .../readers/{reader_id}`, puis un geste sur le Solo (Connexions, API, Déconnecter).
- Clé d'API (`sup_sk_...`) du compte de la maison et son `merchant_code`. SumUp recommande OAuth pour un logiciel qui sert plusieurs marchands ; la clé reste admise. Une clé d'affiliation (`app_id`, `key`) identifie l'intégration de Samper Consulting : le guide la dit obligatoire, la référence la dit facultative.

### 6. Pourboire et carte

- Pourboire : `tip_rates` (exactement trois taux) et `tip_timeout` dans la demande. C'est l'app qui décide, paiement par paiement : `pourboireSurTerminal` devient un réglage de la maison dans l'app. Montant du pourboire rendu par `tip_amount` de la transaction.
- Carte : `card.last_4_digits`, `card.type`, `auth_code`. Conforme au cadre. La transaction rend aussi `card.payment_account_reference` (référence du compte de carte) : hors liste blanche, elle n'en sort pas.

### 7. Contrat

Compte SumUp par maison, ouvert par elle. Sans abonnement, une commission par paiement (1,50 % débit, 2,50 % crédit selon la page suisse, relevé par recherche). Aucun compte de plateforme. La clé d'affiliation sert à attribuer les transactions à l'intégration ; aucune commission pour l'intégrateur n'est documentée.

### Ce qui manque

1. Les valeurs de `payment_status` et leur lien avec `status`.
2. Si un `failed` après « délai de traitement » (montant 4291) peut cacher un débit.
3. L'idempotence de la création de paiement, et le cas d'une clé d'affiliation absente (obligatoire ou non).
4. Les limites de débit de l'API.

---

## Les méthodes de l'interface, prestataire par prestataire

« Oui » : la doc suffit à l'écrire. « En partie » : la doc laisse un point ouvert, nommé. Aucune méthode ne s'écrit avant le compte d'essai, qui sert à capturer les vraies réponses pour les tests.

| Méthode | Adyen | myPOS | SumUp |
|---|---|---|---|
| `jumeler` | En partie : pas de code ; vérifier l'attribution du terminal par la Management API (page non lue). | En partie : le code va de l'API vers le terminal, à afficher par le message. | Oui : code du Solo, `POST .../readers`. |
| `dejumeler` | Oui : rien côté API, retrait dans le Customer Area. | En partie : code de désactivation (page non lue). | Oui : `DELETE` puis geste sur le Solo. |
| `etat` | En partie : réglage du pourboire lisible par la Management API ; connexion du terminal non étudiée. | En partie : `Active`, mais ni connexion ni pourboire. | Oui : `ONLINE` ou `OFFLINE` ; pourboire réglé par l'app. |
| `demarrer` | Oui : `/async`, `ServiceID` choisi avant l'envoi. | Oui : `POST /epos/v1/payments`. | Oui : avec `foreign_transaction_id` pour retrouver le paiement. |
| `statut` | Oui : `TransactionStatusRequest` ; durée à mesurer. | En partie : `Failed` et pourboire. | En partie : deux sources à croiser, `failed` large. |
| `annuler` | Oui : `AbortRequest`, puis lecture. | Oui : `DELETE`, puis lecture. | Oui : `terminate`, puis lecture. |
| `rembourser` | En partie : issue par webhook seulement. | En partie : annulation du jour oui ; remboursement, présence de la carte non dite. | Oui : remboursement côté serveur. |

Les secrets saisis par la maison (`champsSecret`) seraient : Adyen, la clé d'API et le nom du compte marchand ; myPOS, `cli_` et `sec_` ; SumUp, la clé d'API et le `merchant_code`. Les identifiants propres à Samper Consulting (partenaire myPOS, clé d'affiliation SumUp) vivent dans les secrets de l'Edge Function, jamais au coffre d'une maison.

## Affirmations décisives

À revérifier par une passe indépendante avant le premier adaptateur.

1. Adyen : le mode `/sync` d'un paiement attend plus de 150 secondes (page cloud). Confirmé à la lecture.
2. Adyen : un paiement retrouvé par `SaleID` et `ServiceID` même après une réponse perdue (page statut). Confirmé à la lecture.
3. Adyen : `Cancel` avec « Approved » ne se réessaie pas (page des réponses). Confirmé à la lecture ; le sens « débité » reste une déduction.
4. Adyen : `AuthorizedAmount` comprend le pourboire (page pourboire). Confirmé à la lecture.
5. myPOS : l'ePOS API exige des identifiants partenaire (`X-Partner-Id`, `X-Application-Id`) sur chaque appel (page authentification). Confirmé à la lecture.
6. myPOS : l'ePOS API ne sert que Carbon, Ultra, Sigma et Flex (page présentation). Confirmé à la lecture.
7. myPOS : `pan` rendu avec les quatre derniers chiffres seuls (page modèles). Confirmé à la lecture, sur l'exemple.
8. SumUp : TWINT passe par la Cloud API en Suisse (guide Cloud API). Confirmé à la lecture.
9. SumUp : une interruption remonte en `failed` (guide Cloud API). Confirmé à la lecture.
10. SumUp : `amount` d'une transaction comprend le pourboire (référence transaction). Confirmé à la lecture.
11. Les trois : aucun ne fait passer l'argent par l'intégrateur. Déduit de l'architecture décrite ; aucune page ne le dit en ces termes.

## Ce que chaque maison demande au prestataire

**Adyen**
1. Un compte marchand Adyen au nom de l'établissement, et le montant de la facture minimale pour son secteur.
2. Un terminal attribué à ce compte, et son identifiant (`POIID`).
3. L'activation des WebSockets pour l'intégration en ligne, et une clé d'API avec le rôle « Cloud Device API ».
4. Un compte d'essai, avec un terminal et une carte d'essai.
5. TWINT activé sur le terminal, et l'entité exigée pour TWINT en caisse.

**myPOS** (seulement si Jérémy accepte le compte partenaire)
1. Un compte marchand myPOS au nom de l'établissement, versement en CHF.
2. Un terminal Carbon, Ultra, Sigma ou Flex.
3. L'approbation de l'intégration Samper Consulting, pour recevoir les identifiants marchand.
4. Un compte de démo et un terminal de démo avec sa carte.
5. TWINT activé, et la confirmation qu'il se déclenche depuis l'API.

**SumUp**
1. Un compte SumUp au nom de l'établissement.
2. Un Solo, en version 3.3.43.7 au moins pour TWINT.
3. Une clé d'API et le code marchand, depuis le tableau de bord.
4. Un compte sandbox, ouvert depuis le même tableau de bord (le Solo virtuel suffit pour commencer).
5. L'inscription TWINT terminée.
