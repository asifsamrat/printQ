import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyBh1yL7_m6cChVWDZ3WzrhlxF2XZyhNSng",
  authDomain: "printq-d29a6.firebaseapp.com",
  projectId: "printq-d29a6",
  storageBucket: "printq-d29a6.firebasestorage.app",
  messagingSenderId: "970426629411",
  appId: "1:970426629411:web:23ebcb77a3fa3241d4a096",
  measurementId: "G-R2T7B4F1LK"
};

// Initialize Firebase
export const app = initializeApp(firebaseConfig);
export const analytics = typeof window !== "undefined" ? getAnalytics(app) : null;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: "select_account"
});
