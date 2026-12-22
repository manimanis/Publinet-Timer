<script setup>
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  calculateElapsedMinutes,
  calculateServicePrice,
  createBackup,
  createSession,
  DEFAULT_PRICES,
  formatDuration,
  formatMoney,
  formatTime,
  isSessionNearEnd,
  normalizeSession,
  parseTimeToTimestamp,
  setStopped,
  validateBackup
} from './domain/computer';
import {
  deleteSession,
  deleteStation,
  getAllSessions,
  getAllStations,
  replaceAllData,
  saveSession,
  saveStation
} from './services/affectationsDb';

const sessions = ref([]);
const stations = ref([]);
const now = ref(Date.now());
const openId = ref(null);
const pendingAction = ref(null);
const currentView = ref('live');
const selectedStationId = ref('');
const reportStart = ref(dayInputValue(new Date(Date.now() - 6 * 86400000)));
const reportEnd = ref(dayInputValue(new Date()));
const errorMessage = ref('');
const alertMessage = ref('');
const alertSoundEnabled = ref(false);
const installPrompt = shallowRef(null);
const isOnline = ref(navigator.onLine);
const stationDraft = ref({ name: '', prices: [...DEFAULT_PRICES] });
const importInput = ref(null);
const alertedSessions = new WeakSet();
let timer;
let audioContext;

const activeSessions = computed(() =>
  sessions.value.filter(session => !session.closedAt)
    .sort((a, b) => a.computerName.localeCompare(b.computerName, 'fr'))
);
const historySessions = computed(() =>
  sessions.value.filter(session => session.closedAt && isInReportRange(session.closedAt))
    .sort((a, b) => b.closedAt - a.closedAt)
);
const activeCount = computed(() => activeSessions.value.filter(session => !session.stoppedAt).length);
const reportRevenue = computed(() =>
  historySessions.value.reduce((total, session) => total + Number(session.finalPrice || 0), 0)
);
const reportPaid = computed(() =>
  historySessions.value.reduce((total, session) => total + Number(session.paidAmount || 0), 0)
);
const reportDue = computed(() => Math.max(0, reportRevenue.value - reportPaid.value));

function dayInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isInReportRange(timestamp) {
  const date = new Date(timestamp);
  const value = dayInputValue(date);
  return value >= reportStart.value && value <= reportEnd.value;
}

function elapsed(session) {
  return session.finalElapsedMinutes ?? calculateElapsedMinutes(session, now.value);
}

function remaining(session) {
  return session.reservedTime - elapsed(session);
}

function servicePrice(session) {
  return session.finalPrice ?? calculateServicePrice(elapsed(session), session.prices);
}

function dueAmount(session) {
  return Math.max(0, servicePrice(session) - session.paidAmount);
}

function isEndingSoon(session) {
  return isSessionNearEnd(session, now.value);
}

function playAlertSound() {
  if (!alertSoundEnabled.value || !audioContext || audioContext.state !== 'running') return;

  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const startAt = audioContext.currentTime;
  oscillator.frequency.value = 880;
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(0.16, startAt + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.45);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(startAt);
  oscillator.stop(startAt + 0.46);
}

function checkNearEndSessions() {
  const names = [];
  for (const session of activeSessions.value) {
    if (isEndingSoon(session) && !alertedSessions.has(session)) {
      alertedSessions.add(session);
      names.push(session.computerName);
    }
  }

  if (names.length) {
    alertMessage.value = names.map(name => `${name} : 5 minutes ou moins restantes`).join(' · ');
    playAlertSound();
  }
}

watch(now, checkNearEndSessions);

async function toggleAlertSound() {
  if (alertSoundEnabled.value) {
    alertSoundEnabled.value = false;
    return;
  }

  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      errorMessage.value = 'La lecture audio n’est pas prise en charge par ce navigateur.';
      return;
    }
    audioContext ||= new AudioContextClass();
    await audioContext.resume();
    alertSoundEnabled.value = true;
    errorMessage.value = '';
  } catch (error) {
    errorMessage.value = `Impossible d’activer le son : ${error.message}`;
  }
}

async function installApp() {
  if (!installPrompt.value) return;
  try {
    await installPrompt.value.prompt();
    const choice = await installPrompt.value.userChoice;
    if (choice.outcome === 'accepted') installPrompt.value = null;
  } catch (error) {
    errorMessage.value = `Installation impossible : ${error.message}`;
  }
}

function captureInstallPrompt(event) {
  event.preventDefault();
  installPrompt.value = event;
}

function clearInstallPrompt() {
  installPrompt.value = null;
}

function updateOnlineStatus() {
  isOnline.value = navigator.onLine;
}

function toStoredSession(session) {
  const stored = {
    computer_name: session.computerName,
    startTime: session.startTime,
    endTime: session.endTime,
    reservedTime: session.reservedTime,
    stoppedAt: session.stoppedAt,
    stopTime: session.stoppedAt,
    pausedDurationMs: session.pausedDurationMs,
    paidAmount: session.paidAmount,
    quartersPrices: [...session.prices],
    closedAt: session.closedAt,
    finalElapsedMinutes: session.finalElapsedMinutes,
    finalPrice: session.finalPrice
  };
  if (session.id) stored.id = session.id;
  return stored;
}

async function persist(session) {
  try {
    const id = await saveSession(toStoredSession(session));
    if (!session.id) session.id = id;
  } catch (error) {
    errorMessage.value = `Impossible d’enregistrer l’affectation : ${error.message}`;
  }
}

async function addSession(station = null) {
  const name = station?.name || `Poste ${activeSessions.value.length + 1}`;
  const session = createSession(name);
  if (station) session.prices = [...station.prices];
  sessions.value.push(session);
  openId.value = null;
  await persist(session);
  openId.value = session.id;
}

async function removeSession(session) {
  pendingAction.value = null;
  try {
    if (session.id) await deleteSession(session.id);
    sessions.value = sessions.value.filter(item => item !== session);
    if (openId.value === session.id) openId.value = null;
  } catch (error) {
    errorMessage.value = `Impossible de supprimer l’affectation : ${error.message}`;
  }
}

async function finishSession(session) {
  session.finalElapsedMinutes = calculateElapsedMinutes(session, now.value);
  session.finalPrice = calculateServicePrice(session.finalElapsedMinutes, session.prices);
  session.closedAt = now.value;
  session.stoppedAt = null;
  await persist(session);
  openId.value = null;
  pendingAction.value = null;
}

async function toggleStopped(session) {
  setStopped(session, !session.stoppedAt);
  await persist(session);
}

async function setStartTime(session, event) {
  const timestamp = parseTimeToTimestamp(event.target.value);
  if (timestamp === null) return;
  session.startTime = timestamp;
  session.endTime = timestamp + session.reservedTime * 60000;
  await persist(session);
}

async function setEndTime(session, event) {
  const timestamp = parseTimeToTimestamp(event.target.value);
  if (timestamp === null) return;
  session.endTime = timestamp;
  session.reservedTime = Math.max(0, Math.floor((timestamp - session.startTime) / 60000));
  await persist(session);
}

async function setReservedTime(session, event) {
  const value = event.target.value;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return;
  const [hours, minutes] = value.split(':').map(Number);
  session.reservedTime = hours * 60 + minutes;
  session.endTime = session.startTime + session.reservedTime * 60000;
  await persist(session);
}

async function setPaidAmount(session, event) {
  const amount = Number(event.target.value.replace(',', '.'));
  if (Number.isFinite(amount) && amount >= 0) {
    session.paidAmount = amount;
    await persist(session);
  }
}

async function setPrice(session, index, event) {
  const amount = Number(event.target.value.replace(',', '.'));
  if (Number.isFinite(amount) && amount >= 0) {
    session.prices[index] = amount;
    await persist(session);
  }
}

async function setName(session, event) {
  session.computerName = event.target.value.trim() || 'Poste';
  await persist(session);
}

async function createStation() {
  const name = stationDraft.value.name.trim();
  if (!name) {
    errorMessage.value = 'Donne un nom au poste permanent.';
    return;
  }
  if (stations.value.some(station => station.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'))) {
    errorMessage.value = 'Ce nom de poste est déjà enregistré.';
    return;
  }

  const station = { name, prices: [...stationDraft.value.prices] };
  try {
    station.id = await saveStation(station);
    stations.value.push(station);
    stationDraft.value = { name: '', prices: [...DEFAULT_PRICES] };
    errorMessage.value = '';
  } catch (error) {
    errorMessage.value = `Impossible d’enregistrer le poste : ${error.message}`;
  }
}

async function removeStation(station) {
  try {
    await deleteStation(station.id);
    stations.value = stations.value.filter(item => item.id !== station.id);
    errorMessage.value = '';
  } catch (error) {
    errorMessage.value = `Impossible de supprimer le poste : ${error.message}`;
  }
}

function exportBackup() {
  const backup = createBackup(sessions.value, stations.value);
  downloadFile(
    JSON.stringify(backup, null, 2),
    `publinet-timer-${dayInputValue(new Date())}.json`,
    'application/json'
  );
}

function exportCsv() {
  const rows = [
    ['Poste', 'Début', 'Fin', 'Durée facturée (min)', 'Prix service (TND)', 'Payé (TND)', 'Reste (TND)'],
    ...historySessions.value.map(session => [
      session.computerName,
      new Date(session.startTime).toLocaleString('fr-TN'),
      new Date(session.closedAt).toLocaleString('fr-TN'),
      session.finalElapsedMinutes,
      Number(session.finalPrice || 0).toFixed(3),
      Number(session.paidAmount || 0).toFixed(3),
      dueAmount(session).toFixed(3)
    ])
  ];
  const csv = rows.map(row => row.map(csvCell).join(';')).join('\r\n');
  downloadFile(`\uFEFF${csv}`, 'rapport-publinet.csv', 'text/csv;charset=utf-8');
}

function csvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

function downloadFile(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

async function importBackup(event) {
  const [file] = event.target.files || [];
  if (!file) return;

  try {
    const backup = validateBackup(JSON.parse(await file.text()));
    const sessionCount = backup.sessions.length;
    const stationCount = backup.stations.length;
    if (!window.confirm(`Remplacer les données de cet appareil par ${sessionCount} session(s) et ${stationCount} poste(s) enregistrés ?`)) {
      event.target.value = '';
      return;
    }

    await replaceAllData(backup.sessions, backup.stations);
    sessions.value = backup.sessions.map(normalizeSession);
    stations.value = backup.stations.map(station => ({ ...station, prices: [...station.prices] }));
    alertMessage.value = '';
    currentView.value = 'live';
    checkNearEndSessions();
    errorMessage.value = '';
  } catch (error) {
    errorMessage.value = `Import impossible : ${error.message}`;
  } finally {
    event.target.value = '';
  }
}

function startSelectedStation() {
  const station = stations.value.find(item => String(item.id) === selectedStationId.value);
  addSession(station || null);
}

onMounted(async () => {
  window.addEventListener('beforeinstallprompt', captureInstallPrompt);
  window.addEventListener('appinstalled', clearInstallPrompt);
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);
  timer = window.setInterval(() => {
    now.value = Date.now();
  }, 1000);

  try {
    const [storedSessions, storedStations] = await Promise.all([getAllSessions(), getAllStations()]);
    sessions.value = storedSessions.map(normalizeSession);
    stations.value = storedStations;
    checkNearEndSessions();
  } catch (error) {
    errorMessage.value = `Impossible de charger les données locales : ${error.message}`;
  }
});

onUnmounted(() => {
  window.clearInterval(timer);
  window.removeEventListener('beforeinstallprompt', captureInstallPrompt);
  window.removeEventListener('appinstalled', clearInstallPrompt);
  window.removeEventListener('online', updateOnlineStatus);
  window.removeEventListener('offline', updateOnlineStatus);
  if (audioContext) audioContext.close();
});
</script>

<template>
  <main class="app-shell">
    <header class="topbar">
      <div>
        <p class="eyebrow">Gestion locale</p>
        <h1>Publinet Timer</h1>
      </div>
      <div class="header-tools">
        <span v-if="!isOnline" class="offline-pill">Hors ligne</span>
        <button v-if="installPrompt" type="button" class="secondary-button install-button" @click="installApp">Installer</button>
        <button
          type="button"
          class="secondary-button sound-button"
          :aria-pressed="alertSoundEnabled"
          @click="toggleAlertSound"
        >
          {{ alertSoundEnabled ? 'Son activé' : 'Activer le son' }}
        </button>
      </div>
      <div class="header-summary">
        <span><strong>{{ activeSessions.length }}</strong> postes</span>
        <span><strong>{{ activeCount }}</strong> actifs</span>
      </div>
    </header>

    <div v-if="alertMessage" class="alert-banner" role="status" aria-live="polite">
      <span><strong>Fin de session proche</strong>{{ alertMessage }}</span>
      <button type="button" aria-label="Fermer l’alerte" @click="alertMessage = ''">×</button>
    </div>

    <nav class="main-nav" aria-label="Navigation principale">
      <button :class="{ selected: currentView === 'live' }" @click="currentView = 'live'">En cours</button>
      <button :class="{ selected: currentView === 'history' }" @click="currentView = 'history'">Historique & recettes</button>
      <button :class="{ selected: currentView === 'stations' }" @click="currentView = 'stations'">Postes enregistrés</button>
      <button :class="{ selected: currentView === 'backup' }" @click="currentView = 'backup'">Sauvegarde</button>
    </nav>

    <p v-if="errorMessage" class="error-banner" role="alert">
      {{ errorMessage }}
      <button type="button" aria-label="Fermer le message" @click="errorMessage = ''">×</button>
    </p>

    <section v-if="currentView === 'live'" class="session-grid" aria-label="Postes informatiques">
      <article
        v-for="session in activeSessions"
        :key="session.id || session.computerName"
        class="session-card"
        :class="{ paused: session.stoppedAt, overdue: remaining(session) < 0, 'ending-soon': isEndingSoon(session) }"
      >
        <div class="card-top">
          <button class="name-button" type="button" @click="openId = openId === session.id ? null : session.id">
            {{ session.computerName }}
          </button>
          <div class="card-top-actions">
            <button class="icon-button" type="button" :aria-label="`Terminer ${session.computerName}`" title="Terminer la session" @click="pendingAction = { type: 'finish', session }">
              ✓
            </button>
            <button class="icon-button" type="button" :aria-label="`Supprimer ${session.computerName}`" title="Supprimer" @click="pendingAction = { type: 'delete', session }">
              ×
            </button>
          </div>
        </div>

        <div class="metrics">
          <div><span>Écoulé</span><strong>{{ formatDuration(elapsed(session)) }}</strong></div>
          <div>
            <span>Restant</span>
            <strong :class="{ danger: remaining(session) < 0, attention: isEndingSoon(session) }">
              {{ remaining(session) < 0 ? '+' : '' }}{{ formatDuration(Math.abs(remaining(session))) }}
            </strong>
          </div>
          <div><span>À payer</span><strong>{{ formatMoney(dueAmount(session)) }}</strong></div>
        </div>

        <p v-if="isEndingSoon(session)" class="ending-soon-label">Il reste 5 minutes ou moins</p>

        <div class="time-row">
          <span>{{ formatTime(session.startTime) }}</span>
          <div class="progress" aria-hidden="true">
            <div :style="{ width: `${Math.min(100, Math.max(0, elapsed(session) / session.reservedTime * 100))}%` }"></div>
          </div>
          <span>{{ formatTime(session.endTime) }}</span>
        </div>

        <div class="card-actions">
          <button type="button" class="secondary-button" @click="openId = openId === session.id ? null : session.id">
            {{ openId === session.id ? 'Fermer' : 'Détails' }}
          </button>
          <button type="button" class="primary-button" @click="toggleStopped(session)">
            {{ session.stoppedAt ? 'Reprendre' : 'Pause' }}
          </button>
        </div>

        <form v-if="openId === session.id" class="details" @submit.prevent>
          <label>Nom<input :value="session.computerName" @change="setName(session, $event)" /></label>
          <label>Début<input type="time" :value="formatTime(session.startTime)" @change="setStartTime(session, $event)" /></label>
          <label>Fin<input type="time" :value="formatTime(session.endTime)" @change="setEndTime(session, $event)" /></label>
          <label>Temps réservé<input type="time" :value="formatDuration(session.reservedTime)" @change="setReservedTime(session, $event)" /></label>
          <label>Montant payé<input type="number" min="0" step="0.001" :value="session.paidAmount" @change="setPaidAmount(session, $event)" /></label>
          <label>Prix 15 min<input type="number" min="0" step="0.001" :value="session.prices[1]" @change="setPrice(session, 1, $event)" /></label>
          <label>Prix 30 min<input type="number" min="0" step="0.001" :value="session.prices[2]" @change="setPrice(session, 2, $event)" /></label>
          <label>Prix 45 min<input type="number" min="0" step="0.001" :value="session.prices[3]" @change="setPrice(session, 3, $event)" /></label>
          <label>Prix / heure<input type="number" min="0" step="0.001" :value="session.prices[4]" @change="setPrice(session, 4, $event)" /></label>
          <div class="details-total"><span>Prix du service</span><strong>{{ formatMoney(servicePrice(session)) }} TND</strong></div>
        </form>
      </article>

      <div class="add-card">
        <label v-if="stations.length" class="station-picker">
          Poste enregistré
          <select v-model="selectedStationId">
            <option value="">Poste temporaire</option>
            <option v-for="station in stations" :key="station.id" :value="String(station.id)">{{ station.name }}</option>
          </select>
        </label>
        <button type="button" class="add-button" @click="startSelectedStation">
          <span aria-hidden="true">+</span>
          Nouveau poste
        </button>
      </div>
    </section>

    <section v-else-if="currentView === 'history'" class="page-panel">
      <div class="section-heading">
        <div><p class="eyebrow">Activité terminée</p><h2>Historique & recettes</h2></div>
        <button class="secondary-button" :disabled="!historySessions.length" @click="exportCsv">Exporter CSV</button>
      </div>
      <div class="date-filters">
        <label>Du<input v-model="reportStart" type="date" /></label>
        <label>Au<input v-model="reportEnd" type="date" /></label>
      </div>
      <div class="report-cards">
        <div><span>Sessions terminées</span><strong>{{ historySessions.length }}</strong></div>
        <div><span>Recettes</span><strong>{{ formatMoney(reportRevenue) }} TND</strong></div>
        <div><span>Encaissé</span><strong>{{ formatMoney(reportPaid) }} TND</strong></div>
        <div><span>Reste à encaisser</span><strong>{{ formatMoney(reportDue) }} TND</strong></div>
      </div>
      <div v-if="historySessions.length" class="table-wrap">
        <table>
          <thead><tr><th>Poste</th><th>Début</th><th>Fin</th><th>Durée</th><th>Service</th><th>Payé</th><th>Reste</th></tr></thead>
          <tbody>
            <tr v-for="session in historySessions" :key="session.id">
              <td>{{ session.computerName }}</td>
              <td>{{ new Date(session.startTime).toLocaleString('fr-TN') }}</td>
              <td>{{ new Date(session.closedAt).toLocaleString('fr-TN') }}</td>
              <td>{{ formatDuration(session.finalElapsedMinutes || 0) }}</td>
              <td>{{ formatMoney(session.finalPrice || 0) }}</td>
              <td>{{ formatMoney(session.paidAmount) }}</td>
              <td>{{ formatMoney(dueAmount(session)) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="empty-state">Aucune session terminée sur cette période. Termine une session depuis l’écran « En cours » pour commencer l’historique.</p>
    </section>

    <section v-else-if="currentView === 'stations'" class="page-panel">
      <div class="section-heading">
        <div><p class="eyebrow">Réutilisables</p><h2>Postes enregistrés</h2></div>
      </div>
      <p class="helper-text">Enregistre les postes physiques et leurs tarifs pour démarrer leurs sessions en un clic.</p>
      <div v-if="stations.length" class="station-list">
        <article v-for="station in stations" :key="station.id" class="station-row">
          <div><strong>{{ station.name }}</strong><span>15 min {{ formatMoney(station.prices[1]) }} · 30 min {{ formatMoney(station.prices[2]) }} · 1 h {{ formatMoney(station.prices[4]) }} TND</span></div>
          <button class="danger-button" @click="removeStation(station)">Supprimer</button>
        </article>
      </div>
      <p v-else class="empty-state">Aucun poste enregistré pour le moment.</p>
      <form class="station-form" @submit.prevent="createStation">
        <h3>Ajouter un poste</h3>
        <label class="wide-field">Nom du poste<input v-model="stationDraft.name" required maxlength="40" placeholder="Ex. Poste 01" /></label>
        <label v-for="(price, index) in stationDraft.prices.slice(1)" :key="index">
          {{ [15, 30, 45, 60][index] }} min (TND)
          <input v-model.number="stationDraft.prices[index + 1]" type="number" min="0" step="0.001" required />
        </label>
        <button class="primary-button" type="submit">Enregistrer le poste</button>
      </form>
    </section>

    <section v-else class="page-panel">
      <div class="section-heading">
        <div><p class="eyebrow">Données locales</p><h2>Sauvegarde & transfert</h2></div>
      </div>
      <p class="helper-text">Les données restent dans ce navigateur. Exporte un fichier JSON pour les transférer sur un autre appareil. L’import remplace les données locales de l’appareil cible après confirmation.</p>
      <div class="backup-note pwa-note">
        <strong>Application installable et disponible hors ligne</strong>
        <p>Après une première visite en ligne, l’application et son interface restent accessibles sans réseau sur cet appareil. Les données continuent d’être stockées localement dans le navigateur.</p>
        <p>Pour installer sans le bouton en haut de page : ouvre le menu du navigateur (ou « Partager » sur iPhone), puis choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».</p>
      </div>
      <div class="backup-actions">
        <button class="primary-button" @click="exportBackup">Télécharger la sauvegarde</button>
        <button class="secondary-button" @click="importInput?.click()">Importer une sauvegarde</button>
        <input ref="importInput" class="visually-hidden" type="file" accept="application/json,.json" @change="importBackup" />
      </div>
      <div class="backup-note">
        <strong>Conseil</strong>
        <p>Les postes en cours et leur progression, l’historique des recettes et les tarifs enregistrés sont inclus dans la sauvegarde. Garde une copie régulière dans un emplacement sûr.</p>
      </div>
    </section>

    <div v-if="pendingAction" class="modal-backdrop" @click.self="pendingAction = null">
      <div class="confirm-modal" role="dialog" aria-modal="true">
        <p class="eyebrow">Confirmation</p>
        <h2>{{ pendingAction.type === 'finish' ? `Terminer ${pendingAction.session.computerName} ?` : `Supprimer ${pendingAction.session.computerName} ?` }}</h2>
        <p v-if="pendingAction.type === 'finish'">La session sera archivée dans l’historique et son prix final sera enregistré.</p>
        <p v-else>Cette affectation sera définitivement retirée du stockage local, sans entrée dans l’historique.</p>
        <div class="modal-actions">
          <button type="button" class="secondary-button" @click="pendingAction = null">Annuler</button>
          <button v-if="pendingAction.type === 'finish'" type="button" class="primary-button" @click="finishSession(pendingAction.session)">Terminer et archiver</button>
          <button v-else type="button" class="danger-button" @click="removeSession(pendingAction.session)">Supprimer</button>
        </div>
      </div>
    </div>
  </main>
</template>
