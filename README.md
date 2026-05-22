# Jibonito app

Application de restauration congolaise avec gestion des commandes, catégories,
facturation, onboarding et recrutement.

## Fonctionnalités

- Gestion des catégories : création, modification et désactivation/suppression.
- Facturation : les lignes et totaux sont recalculés depuis le prix produit le plus récent.
- Moyens de paiement : espèces, carte, MPESA, Orange Money et Airtel Money.
- Import d'images : validation du type/taille, prévisualisation UI protégée et erreurs JSON.
- Onboarding : sauvegarde de la réponse "Comment avez-vous connu Jibonito ?".
- Recrutement / CV : dépôt de CV PDF/DOCX avec informations personnelles.

## Démarrage

```bash
npm install
npm start
```

L'application est disponible sur `http://localhost:3000`.

## Tests

```bash
npm test
```
