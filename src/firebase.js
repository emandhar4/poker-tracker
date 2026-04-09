import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyAL30_W1Fjb7hKWSc28R2CLCDI8TNkM448",
  authDomain: "poker-tracker-69fb7.firebaseapp.com",
  projectId: "poker-tracker-69fb7",
  storageBucket: "poker-tracker-69fb7.firebasestorage.app",
  messagingSenderId: "743837530386",
  appId: "1:743837530386:web:5f878257d6dcbedd395bcb",
  measurementId: "G-2QXNQKX9V2"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);