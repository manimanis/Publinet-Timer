# Publinet Timer

Interface locale de chronométrage et de facturation pour les postes d'un cybercafé.

Application publiée : https://manimanis.github.io/Publinet-Timer/

## Fonctionnalités

- Gestion de plusieurs postes
- Temps écoulé, restant et supplémentaire
- Pause et reprise sans facturer les périodes d'arrêt
- Tarification configurable par tranches de 15 minutes
- Montant payé et reste à payer
- Persistance locale dans IndexedDB
- Compatibilité avec les affectations créées par l'ancienne application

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
