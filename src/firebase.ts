import { Capacitor } from '@capacitor/core';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
  getAuth,
  type Auth,
} from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentSingleTabManager,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';

// Firebase web configuration is public client configuration. Keep environment
// overrides for CI/deployment, but retain project defaults for local Capacitor builds.
const defaultFirebaseConfig = {
  apiKey: 'AIzaSyANgGu21fPCakS8gtpAFPXEtY_TAJitQyA',
  authDomain: 'insaneishere.firebaseapp.com',
  databaseURL: 'https://insaneishere-default-rtdb.firebaseio.com',
  projectId: 'insaneishere',
  messagingSenderId: '17401233191',
  storageBucket: 'insaneishere.firebasestorage.app',
  appId: '1:17401233191:web:6ca1cad2b971265d98f302',
};

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || defaultFirebaseConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || defaultFirebaseConfig.authDomain,
  databaseURL: defaultFirebaseConfig.databaseURL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || defaultFirebaseConfig.projectId,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || defaultFirebaseConfig.messagingSenderId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || defaultFirebaseConfig.storageBucket,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || defaultFirebaseConfig.appId,
};

export const firebaseConfigured = [
  firebaseConfig.apiKey,
  firebaseConfig.authDomain,
  firebaseConfig.projectId,
  firebaseConfig.messagingSenderId,
  firebaseConfig.appId,
].every((value) => Boolean(value?.trim()));
let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let firestore: Firestore | null = null;
let storage: FirebaseStorage | null = null;

if (firebaseConfigured) {
  app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  try {
    auth = Capacitor.isNativePlatform()
      ? initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })
      : getAuth(app);
  } catch {
    auth = getAuth(app);
  }
  if (firebaseConfig.storageBucket?.trim()) {
    try {
      storage = getStorage(app);
    } catch {
      storage = null;
    }
  }
  try {
    firestore = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentSingleTabManager(undefined) }),
    });
  } catch {
    firestore = getFirestore(app);
  }
}

export function requireAuth(): Auth {
  if (!auth) throw new Error('We could not connect to the fund service. Please try again or ask the Admin.');
  return auth;
}

export function requireDb(): Firestore {
  if (!firestore) throw new Error('We could not connect to the fund service. Please try again or ask the Admin.');
  return firestore;
}

export function requireStorage(): FirebaseStorage {
  if (!storage) throw new Error('Chat attachments need a configured Firebase Storage bucket. Ask the Admin to configure VITE_FIREBASE_STORAGE_BUCKET.');
  return storage;
}
