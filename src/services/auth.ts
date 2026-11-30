import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  reload,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import { firebaseConfigured, requireAuth, requireDb } from '../firebase';
import { normalizedEmail, normalizedUsername } from '../lib/validation';

export function observeAuth(callback: (user: User | null) => void): () => void {
  if (!firebaseConfigured) {
    callback(null);
    return () => undefined;
  }
  return onAuthStateChanged(requireAuth(), callback);
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const credential = await signInWithEmailAndPassword(requireAuth(), normalizedEmail(email), password);
  return credential.user;
}

export async function signInWithUsername(username: string, password: string): Promise<User> {
  const usernameKey = `username__${normalizedUsername(username)}`;
  const index = await getDoc(doc(requireDb(), COLLECTIONS.memberIndex, usernameKey));
  if (!index.exists() || typeof index.data().email !== 'string') {
    throw new Error('Username or password is incorrect.');
  }
  return signInWithEmail(index.data().email as string, password);
}

export async function activateInvitedAccount(email: string, password: string): Promise<void> {
  const normalized = normalizedEmail(email);
  const index = await getDoc(doc(requireDb(), COLLECTIONS.memberIndex, `email__${normalized}`));
  if (!index.exists() || index.data().kind !== 'email') {
    throw new Error('This email is not registered by the Admin. Ask the Admin to add you first.');
  }
  if (password.length < 6) throw new Error('Password must be at least 6 characters.');
  const credential = await createUserWithEmailAndPassword(requireAuth(), normalized, password);
  await sendEmailVerification(credential.user);
}

export async function sendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function refreshVerifiedUser(user: User): Promise<User> {
  await reload(user);
  await user.getIdToken(true);
  return user;
}

export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(requireAuth(), normalizedEmail(email));
}

export async function changeCurrentPassword(user: User, currentPassword: string, newPassword: string): Promise<void> {
  if (newPassword.length < 8) throw new Error('Use at least 8 characters for your new password.');
  if (!user.email) throw new Error('This account has no email address for password confirmation.');
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

export async function logout(): Promise<void> {
  await signOut(requireAuth());
}
