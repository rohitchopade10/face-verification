import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
    getFirestore,
    doc,
    getDoc,
    setDoc
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyChhVfaQsawkSJrbLKoDmkEWufOTpYBiyQ",
    authDomain: "hirex-d80c6.firebaseapp.com",
    projectId: "hirex-d80c6",
    storageBucket: "hirex-d80c6.firebasestorage.app",
    messagingSenderId: "576607768381",
    appId: "1:576607768381:web:35abdb38a27f6f18487f54"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

export { db, doc, getDoc, setDoc };