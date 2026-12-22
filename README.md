# Publinet Timer

Interface locale de chronométrage et de facturation pour les postes d'un cybercafé.

Application publiée : https://manimanis.github.io/Publinet-Timer/

## Fonctionnalités

- Gestion de plusieurs postes
- Temps écoulé, restant et supplémentaire
- Pause et reprise sans facturer les périodes d'arrêt
- Tarification configurable par tranches de 15 minutes
- Montant payé et reste à payer
- Archivage des sessions terminées et rapports de recettes exportables en CSV
- Postes permanents avec tarifs réutilisables
- Sauvegarde JSON et restauration manuelle sur un autre appareil
- Installation comme application et démarrage hors ligne après une première visite connectée
- Alerte visuelle à cinq minutes de la fin, avec signal sonore activable
- Persistance locale dans IndexedDB
- Compatibilité avec les affectations créées par l'ancienne application
- Installation PWA et accès hors ligne après le premier chargement
- Alerte visuelle et signal sonore activable dans les cinq dernières minutes d'une session

Les données restent dans le stockage du navigateur. Il n'y a pas de synchronisation automatique entre appareils ; utilisez l'export/import pour transférer une sauvegarde.

Sur les navigateurs compatibles, le bouton **Installer** ajoute l'application à l'écran d'accueil. Le signal sonore doit être activé par un clic dans chaque nouvelle fenêtre, conformément aux règles de lecture audio du navigateur.

Sur les navigateurs compatibles, utilise le bouton **Installer** pour ajouter l'application à l'écran d'accueil. Active **Activer le son** une fois pour autoriser le signal sonore; l'alerte visuelle reste disponible sans cette autorisation.

## Développement

```bash
npm install
npm run dev
```

## Vérification

```bash
npm test
npm run build
```
