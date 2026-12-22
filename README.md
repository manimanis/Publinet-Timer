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
- Persistance locale dans IndexedDB
- Compatibilité avec les affectations créées par l'ancienne application

Les données restent dans le stockage du navigateur. Il n'y a pas de synchronisation automatique entre appareils ; utilisez l'export/import pour transférer une sauvegarde.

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
