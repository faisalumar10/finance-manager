const firebaseConfig = {
  apiKey: "AIzaSyDPzcPnNjldTXrpWkHGJnt6ERhfIXSI1XI",
  authDomain: "keuanganku-e3b8b.firebaseapp.com",
  projectId: "keuanganku-e3b8b",
  storageBucket: "keuanganku-e3b8b.firebasestorage.app",
  messagingSenderId: "506324694778",
  appId: "1:506324694778:web:8c986352bcfa2ca70abb43",
  // TODO: isi setelah Realtime Database dibuat di Firebase Console,
  // contoh: "https://keuanganku-e3b8b-default-rtdb.asia-southeast1.firebasedatabase.app"
  databaseURL: "https://keuanganku-e3b8b-default-rtdb.asia-southeast1.firebasedatabase.app",
};

firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();
const rtdb = firebase.database();
