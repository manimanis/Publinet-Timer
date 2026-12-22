const DB_NAME = 'affectation_db';
const STORE_NAME = 'affectations';
const STATION_STORE = 'stations';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(STATION_STORE)) {
        db.createObjectStore(STATION_STORE, { keyPath: 'id', autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestResult(db, storeName, mode, action) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = action(transaction.objectStore(storeName));
    let result;

    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('La transaction IndexedDB a été annulée.'));
  });
}

export async function getAllSessions() {
  const db = await openDatabase();
  return requestResult(db, STORE_NAME, 'readonly', store => store.getAll());
}

export async function saveSession(session) {
  const db = await openDatabase();
  return requestResult(db, STORE_NAME, 'readwrite', store => store.put(session));
}

export async function deleteSession(id) {
  const db = await openDatabase();
  await requestResult(db, STORE_NAME, 'readwrite', store => store.delete(id));
}

export async function getAllStations() {
  const db = await openDatabase();
  return requestResult(db, STATION_STORE, 'readonly', store => store.getAll());
}

export async function saveStation(station) {
  const db = await openDatabase();
  return requestResult(db, STATION_STORE, 'readwrite', store => store.put(station));
}

export async function deleteStation(id) {
  const db = await openDatabase();
  await requestResult(db, STATION_STORE, 'readwrite', store => store.delete(id));
}

export async function replaceAllData(sessions, stations) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME, STATION_STORE], 'readwrite');
    const sessionStore = transaction.objectStore(STORE_NAME);
    const stationStore = transaction.objectStore(STATION_STORE);

    sessionStore.clear();
    stationStore.clear();
    sessions.forEach(session => {
      const record = { ...session };
      delete record.id;
      sessionStore.add(record);
    });
    stations.forEach(station => {
      const record = { ...station };
      delete record.id;
      stationStore.add(record);
    });

    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('La restauration a été annulée.'));
  });
}
