<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import {
  calculateElapsedMinutes,
  calculateServicePrice,
  createSession,
  formatDuration,
  formatMoney,
  formatTime,
  normalizeSession,
  parseTimeToTimestamp,
  setStopped
} from './domain/computer';
import { deleteSession, getAllSessions, saveSession } from './services/affectationsDb';

const sessions = ref([]);
const now = ref(Date.now());
const openId = ref(null);
const pendingDelete = ref(null);
let timer;

const activeCount = computed(() =>
  sessions.value.filter(session => !session.stoppedAt).length
);

function elapsed(session) {
  return calculateElapsedMinutes(session, now.value);
}

function remaining(session) {
  return session.reservedTime - elapsed(session);
}

function servicePrice(session) {
  return calculateServicePrice(elapsed(session), session.prices);
}

function dueAmount(session) {
  return Math.max(0, servicePrice(session) - session.paidAmount);
}

async function persist(session) {
  const id = await saveSession(toStoredSession(session));
  if (!session.id) session.id = id;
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
    quartersPrices: [...session.prices]
  };
  if (session.id) stored.id = session.id;
  return stored;
}

async function addSession() {
  const session = createSession(`Poste ${sessions.value.length + 1}`);
  sessions.value.push(session);
  openId.value = null;
  await persist(session);
  openId.value = session.id;
}

async function removeSession(session) {
  pendingDelete.value = null;
  if (session.id) await deleteSession(session.id);
  sessions.value = sessions.value.filter(item => item !== session);
  if (openId.value === session.id) openId.value = null;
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
  const value = event.target.value.replace(',', '.');
  const amount = Number(value);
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

onMounted(async () => {
  timer = window.setInterval(() => {
    now.value = Date.now();
  }, 1000);

  try {
    const stored = await getAllSessions();
    sessions.value = stored.map(normalizeSession);
  } catch (error) {
    console.error('Impossible de charger les affectations:', error);
  }
});

onUnmounted(() => {
  window.clearInterval(timer);
});
</script>

<template>
  <main class="app-shell">
    <header class="topbar">
      <div>
        <p class="eyebrow">Gestion locale</p>
        <h1>Publinet Timer</h1>
      </div>
      <div class="header-summary">
        <span><strong>{{ sessions.length }}</strong> postes</span>
        <span><strong>{{ activeCount }}</strong> actifs</span>
      </div>
    </header>

    <section class="session-grid" aria-label="Postes informatiques">
      <article
        v-for="session in sessions"
        :key="session.id || session.computerName"
        class="session-card"
        :class="{ paused: session.stoppedAt, overdue: remaining(session) < 0 }"
      >
        <div class="card-top">
          <button class="name-button" type="button" @click="openId = openId === session.id ? null : session.id">
            {{ session.computerName }}
          </button>
          <button class="icon-button" type="button" :aria-label="`Supprimer ${session.computerName}`" @click="pendingDelete = session">
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div class="metrics">
          <div>
            <span>Écoulé</span>
            <strong>{{ formatDuration(elapsed(session)) }}</strong>
          </div>
          <div>
            <span>Restant</span>
            <strong :class="{ danger: remaining(session) < 0 }">
              {{ remaining(session) < 0 ? '+' : '' }}{{ formatDuration(Math.abs(remaining(session))) }}
            </strong>
          </div>
          <div>
            <span>À payer</span>
            <strong>{{ formatMoney(dueAmount(session)) }}</strong>
          </div>
        </div>

        <div class="time-row">
          <span>{{ formatTime(session.startTime) }}</span>
          <div class="progress" aria-hidden="true">
            <div
              :style="{ width: `${Math.min(100, Math.max(0, elapsed(session) / session.reservedTime * 100))}%` }"
            ></div>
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
          <label>
            Nom
            <input :value="session.computerName" @change="setName(session, $event)" />
          </label>
          <label>
            Début
            <input type="time" :value="formatTime(session.startTime)" @change="setStartTime(session, $event)" />
          </label>
          <label>
            Fin
            <input type="time" :value="formatTime(session.endTime)" @change="setEndTime(session, $event)" />
          </label>
          <label>
            Temps réservé
            <input type="time" :value="formatDuration(session.reservedTime)" @change="setReservedTime(session, $event)" />
          </label>
          <label>
            Montant payé
            <input type="number" min="0" step="0.001" :value="session.paidAmount" @change="setPaidAmount(session, $event)" />
          </label>
          <label>
            Prix 15 min
            <input type="number" min="0" step="0.001" :value="session.prices[1]" @change="setPrice(session, 1, $event)" />
          </label>
          <label>
            Prix 30 min
            <input type="number" min="0" step="0.001" :value="session.prices[2]" @change="setPrice(session, 2, $event)" />
          </label>
          <label>
            Prix 45 min
            <input type="number" min="0" step="0.001" :value="session.prices[3]" @change="setPrice(session, 3, $event)" />
          </label>
          <label>
            Prix / heure
            <input type="number" min="0" step="0.001" :value="session.prices[4]" @change="setPrice(session, 4, $event)" />
          </label>
          <div class="details-total">
            <span>Prix du service</span>
            <strong>{{ formatMoney(servicePrice(session)) }} TND</strong>
          </div>
        </form>
      </article>

      <button class="add-card" type="button" @click="addSession">
        <span aria-hidden="true">+</span>
        Nouveau poste
      </button>
    </section>

    <div v-if="pendingDelete" class="modal-backdrop" @click.self="pendingDelete = null">
      <div class="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-title">
        <p class="eyebrow">Confirmation</p>
        <h2 id="delete-title">Supprimer {{ pendingDelete.computerName }} ?</h2>
        <p>Cette affectation sera définitivement retirée du stockage local.</p>
        <div class="modal-actions">
          <button type="button" class="secondary-button" @click="pendingDelete = null">Annuler</button>
          <button type="button" class="danger-button" @click="removeSession(pendingDelete)">Supprimer</button>
        </div>
      </div>
    </div>
  </main>
</template>
