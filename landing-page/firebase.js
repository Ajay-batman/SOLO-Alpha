import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-analytics.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyB33g8eOYgT5NmqkBIXmHcehQJASwI4nvY",
  authDomain: "solo-kids-c5695.firebaseapp.com",
  projectId: "solo-kids-c5695",
  storageBucket: "solo-kids-c5695.firebasestorage.app",
  messagingSenderId: "723319993130",
  appId: "1:723319993130:web:82230b70db0893775a2453",
  measurementId: "G-WYC4XZZX9S"
};

export const app = initializeApp(firebaseConfig);
export const analytics = getAnalytics(app);
export const auth = getAuth(app);
export const db = getFirestore(app);
