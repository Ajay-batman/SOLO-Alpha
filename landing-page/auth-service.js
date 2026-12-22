import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { auth, db } from "./firebase.js";

const CODE_PATTERN = /(<[^>]*>|javascript:|on\w+\s*=|\$\{.*\}|<\/?script|eval\s*\(|function\s*\()/i;
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

export function containsCode(value) {
  return CODE_PATTERN.test(String(value || ""));
}

export function isValidEmail(email) {
  const clean = String(email || "").trim();
  return !containsCode(clean) && EMAIL_PATTERN.test(clean);
}

/**
 * Sign up a new user in Firebase Auth and create their profile in Firestore `user/{uid}`.
 */
export async function signUpUser({
  user_name,
  email_id,
  password,
  phone_no = 0,
  city = "",
  country = "",
  profile_img = ""
}) {
  const fieldsToCheck = { user_name, email_id, city, country, profile_img };
  for (const [field, val] of Object.entries(fieldsToCheck)) {
    if (containsCode(val)) {
      throw new Error(`Blocked: "${field}" contains disallowed code or script characters.`);
    }
  }

  const cleanEmail = String(email_id || "").trim();
  const cleanName = String(user_name || "").trim();
  if (!cleanName) throw new Error("Name is required.");
  if (!isValidEmail(cleanEmail)) throw new Error("Please enter a valid email address.");
  if (!password || String(password).length < 6) {
    throw new Error("Password must be at least 6 characters.");
  }

  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  const uid = cred.user.uid;

  const profileData = {
    user_id: uid,
    user_name: cleanName,
    phone_no: Number(phone_no) || 0,
    email_id: cleanEmail,
    profile_img: String(profile_img || "").trim(),
    city: String(city || "").trim(),
    country: String(country || "").trim(),
    acc_created: serverTimestamp(),
    acc_updated: serverTimestamp()
  };

  await setDoc(doc(db, "user", uid), profileData);
  return { uid, profile: profileData };
}

/**
 * Log in an existing user: validates email (blocks code), verifies credentials
 * with Firebase Auth, and confirms/fetches their Firestore `user/{uid}` profile.
 */
export async function loginUser({ email_id, password }) {
  if (containsCode(email_id)) {
    throw new Error('Blocked: "email_id" contains disallowed code or script characters.');
  }
  const cleanEmail = String(email_id || "").trim();
  if (!isValidEmail(cleanEmail)) throw new Error("Please enter a valid email address.");
  if (!password) throw new Error("Password is required.");

  let cred;
  try {
    cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  } catch (err) {
    if (
      err?.code === "auth/invalid-credential" ||
      err?.code === "auth/user-not-found" ||
      err?.code === "auth/wrong-password"
    ) {
      throw new Error("Invalid email or password.");
    }
    throw err;
  }

  const uid = cred.user.uid;
  const snap = await getDoc(doc(db, "user", uid));
  if (!snap.exists()) {
    throw new Error("User account exists in Auth, but profile was not found in Firestore.");
  }
  return { uid, profile: snap.data() };
}

async function signInWithProvider(provider) {
  let cred;
  try {
    cred = await signInWithPopup(auth, provider);
  } catch (err) {
    if (err?.code === "auth/popup-closed-by-user" || err?.code === "auth/cancelled-popup-request") {
      throw new Error("Sign-in popup was closed before completing.");
    }
    throw err;
  }

  const u = cred.user;
  const uid = u.uid;
  const userRef = doc(db, "user", uid);
  const snap = await getDoc(userRef);

  if (snap.exists()) {
    await updateDoc(userRef, { acc_updated: serverTimestamp() });
    return { uid, profile: snap.data(), isNewUser: false };
  }

  const safeName = containsCode(u.displayName) ? "Explorer" : String(u.displayName || "Explorer").trim();
  const safeEmail = isValidEmail(u.email) ? String(u.email).trim() : "";
  const profileData = {
    user_id: uid,
    user_name: safeName,
    phone_no: 0,
    email_id: safeEmail,
    profile_img: String(u.photoURL || "").trim(),
    city: "",
    country: "",
    acc_created: serverTimestamp(),
    acc_updated: serverTimestamp()
  };

  await setDoc(userRef, profileData);
  return { uid, profile: profileData, isNewUser: true };
}

export function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithProvider(provider);
}

export function signInWithApple() {
  const provider = new OAuthProvider("apple.com");
  provider.addScope("email");
  provider.addScope("name");
  return signInWithProvider(provider);
}

export function watchAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function getUserProfile(uid) {
  const snap = await getDoc(doc(db, "user", uid));
  return snap.exists() ? snap.data() : null;
}

export async function updateUserProfile(uid, { user_name, email_id, phone_no = 0, city = "", country = "", profile_img = "" }) {
  const fieldsToCheck = { user_name, email_id, city, country };
  for (const [field, val] of Object.entries(fieldsToCheck)) {
    if (containsCode(val)) {
      throw new Error(`Blocked: "${field}" contains disallowed code or script characters.`);
    }
  }
  const cleanName = String(user_name || "").trim();
  const cleanEmail = String(email_id || "").trim();
  if (!cleanName) throw new Error("Enter your username.");
  if (!isValidEmail(cleanEmail)) throw new Error("Enter a valid email address.");

  const updates = {
    user_name: cleanName,
    email_id: cleanEmail,
    phone_no: Number(String(phone_no || "").replace(/\D/g, "")) || 0,
    city: String(city || "").trim(),
    country: String(country || "").trim(),
    profile_img: String(profile_img || "").trim(),
    acc_updated: serverTimestamp()
  };
  await updateDoc(doc(db, "user", uid), updates);
  return updates;
}

/**
 * Ensure a Firebase Auth user is signed in; otherwise redirect to the login page.
 */
export async function requireAuth(loginPath = "SOLO Kids Login Page (1).html") {
  if (typeof auth.authStateReady === "function") {
    await auth.authStateReady();
  }
  if (!auth.currentUser) {
    window.location.replace(loginPath);
    return null;
  }
  const gateStyle = document.getElementById("auth-gate-hide");
  if (gateStyle) gateStyle.remove();
  return auth.currentUser;
}

/**
 * Send a Firebase Auth password reset email after validating the address.
 */
export async function resetPassword(email_id) {
  if (containsCode(email_id)) {
    throw new Error('Blocked: "email_id" contains disallowed code or script characters.');
  }
  const cleanEmail = String(email_id || "").trim();
  if (!isValidEmail(cleanEmail)) {
    throw new Error("Enter your email above first, then click Forgot password?");
  }

  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return { email_id: cleanEmail };
  } catch (err) {
    if (err?.code === "auth/user-not-found") {
      throw new Error("No account found with that email address.");
    }
    if (err?.code === "auth/too-many-requests") {
      throw new Error("Too many attempts. Please wait a moment and try again.");
    }
    throw err;
  }
}
