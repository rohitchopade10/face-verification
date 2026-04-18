import { db, doc, getDoc, setDoc } from "./firebase.js";

const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const ctx = overlay.getContext("2d");

const cameraStatus = document.getElementById("cameraStatus");
const modelStatus = document.getElementById("modelStatus");
const faceStatus = document.getElementById("faceStatus");
const livenessStatus = document.getElementById("livenessStatus");
const matchStatus = document.getElementById("matchStatus");
const systemStatus = document.getElementById("systemStatus");
const cameraBadge = document.getElementById("cameraBadge");

const userIdInput = document.getElementById("userId");
const startBtn = document.getElementById("startBtn");
const enrollBtn = document.getElementById("enrollBtn");
const verifyBtn = document.getElementById("verifyBtn");
const resetBtn = document.getElementById("resetBtn");

const params = new URLSearchParams(window.location.search);
const mode = params.get("mode") || "enroll";
const passedUserId = params.get("userId") || "";

let stream = null;
let modelsLoaded = false;
let detectionInterval = null;
let currentDescriptor = null;

let blinkDone = false;
let leftTurnDone = false;
let rightTurnDone = false;
let blinkFrames = 0;

const EYE_CLOSED_THRESHOLD = 0.25;
const REQUIRED_BLINK_FRAMES = 1;

function setText(el, value) {
  el.textContent = value;
}

function normalizeUserId(value) {
  return value.trim().toLowerCase();
}

function cosineSimilarity(a, b) {
  let dot = 0;
  let magA = 0;
  let magB = 0;

  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }

  magA = Math.sqrt(magA);
  magB = Math.sqrt(magB);

  return dot / (magA * magB);
}

function euclideanDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

function getEyeAspectRatio(eye) {
  const dist = (p1, p2) => {
    const dx = p1.x - p2.x;
    const dy = p1.y - p2.y;
    return Math.sqrt(dx * dx + dy * dy);
  };

  const A = dist(eye[1], eye[5]);
  const B = dist(eye[2], eye[4]);
  const C = dist(eye[0], eye[3]);

  return (A + B) / (2 * C);
}

function resetLiveness() {
  blinkDone = false;
  leftTurnDone = false;
  rightTurnDone = false;
  blinkFrames = 0;

  if (mode === "verify") {
    setText(livenessStatus, "Blink: ✘, Left: ✘, Right: ✘");
    verifyBtn.disabled = true;
  } else {
    setText(livenessStatus, "Blink: ✘, Left: ✘, Right: ✘");
    enrollBtn.disabled = true;
  }
}

function isLivenessPassed() {
  return blinkDone && leftTurnDone && rightTurnDone;
}

function updateActionButtonsState() {
  if (mode === "verify") {
    verifyBtn.disabled = !(currentDescriptor && isLivenessPassed());
  } else {
    enrollBtn.disabled = !(currentDescriptor && isLivenessPassed());
  }
}

function applyModeUI() {
  if (passedUserId) {
    userIdInput.value = normalizeUserId(decodeURIComponent(passedUserId));
    userIdInput.readOnly = true;
  }

  if (mode === "verify") {
    enrollBtn.style.display = "none";
    verifyBtn.style.display = "inline-block";
    resetBtn.style.display = "inline-block";
    setText(systemStatus, "Verification mode");
    setText(livenessStatus, "Blink: ✘, Left: ✘, Right: ✘");
    verifyBtn.disabled = true;
  } else {
    enrollBtn.style.display = "inline-block";
    verifyBtn.style.display = "none";
    resetBtn.style.display = "inline-block";
    setText(systemStatus, "Enrollment mode");
    setText(livenessStatus, "Blink: ✘, Left: ✘, Right: ✘");
    enrollBtn.disabled = true;
  }
}

async function loadModels() {
  try {
    setText(modelStatus, "Loading...");
    setText(systemStatus, "Loading models...");

    await faceapi.nets.tinyFaceDetector.loadFromUri("https://justadudewhohacks.github.io/face-api.js/models");
    await faceapi.nets.faceLandmark68TinyNet.loadFromUri("https://justadudewhohacks.github.io/face-api.js/models");
    await faceapi.nets.faceRecognitionNet.loadFromUri("https://justadudewhohacks.github.io/face-api.js/models");

    modelsLoaded = true;
    setText(modelStatus, "Loaded");
    setText(systemStatus, mode === "verify" ? "Ready for verification" : "Ready for enrollment");
  } catch (error) {
    console.error("Model load error:", error);
    setText(modelStatus, "Failed");
    setText(systemStatus, "Model load failed");
  }
}

async function startCamera() {
  try {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }

    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 960 },
        height: { ideal: 600 }
      },
      audio: false
    });

    video.srcObject = stream;

    video.onloadedmetadata = () => {
      video.play();
      overlay.width = video.videoWidth;
      overlay.height = video.videoHeight;

      setText(cameraStatus, "Camera started");
      setText(cameraBadge, "Active");
      setText(
        systemStatus,
        mode === "verify"
          ? "Camera active for secure verification"
          : "Camera active for enrollment"
      );

      resetLiveness();
      startDetectionLoop();
    };
  } catch (error) {
    console.error("Camera error:", error);
    setText(cameraStatus, "Camera failed");
    setText(cameraBadge, "Error");
    setText(systemStatus, "Camera access failed");
  }
}

function startDetectionLoop() {
  if (detectionInterval) {
    clearInterval(detectionInterval);
  }

  detectionInterval = setInterval(async () => {
    if (!modelsLoaded || video.readyState !== 4) return;

    try {
      const detection = await faceapi
        .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks(true)
        .withFaceDescriptor();

      ctx.clearRect(0, 0, overlay.width, overlay.height);

      if (!detection) {
        currentDescriptor = null;
        setText(faceStatus, "No face detected");
        updateActionButtonsState();
        return;
      }

      currentDescriptor = Array.from(detection.descriptor);
      setText(faceStatus, "Face detected");

      const resized = faceapi.resizeResults(detection, {
        width: overlay.width,
        height: overlay.height
      });

      faceapi.draw.drawDetections(overlay, resized);
      faceapi.draw.drawFaceLandmarks(overlay, resized);

      // IMPORTANT:
      // Require liveness in BOTH enroll and verify mode
      checkLiveness(detection);
      updateActionButtonsState();

      if (isLivenessPassed()) {
        setText(
          livenessStatus,
          `Blink: ✔, Left: ✔, Right: ✔`
        );
      }
    } catch (error) {
      console.error("Detection loop error:", error);
      setText(systemStatus, "Detection error");
    }
  }, 300);
}

function checkLiveness(detection) {
  const landmarks = detection.landmarks;
  const leftEye = landmarks.getLeftEye();
  const rightEye = landmarks.getRightEye();
  const nose = landmarks.getNose();
  const jaw = landmarks.getJawOutline();

  const leftEAR = getEyeAspectRatio(leftEye);
  const rightEAR = getEyeAspectRatio(rightEye);
  const avgEAR = (leftEAR + rightEAR) / 2;

  if (!blinkDone) {
    if (avgEAR < EYE_CLOSED_THRESHOLD) {
      blinkFrames++;
    } else if (blinkFrames >= REQUIRED_BLINK_FRAMES) {
      blinkDone = true;
      blinkFrames = 0;
    } else {
      blinkFrames = 0;
    }
  }

  const noseTip = nose[3];
  const faceLeft = jaw[0];
  const faceRight = jaw[16];
  const faceWidth = faceRight.x - faceLeft.x;

  if (faceWidth > 0) {
    const noseRelativeX = (noseTip.x - faceLeft.x) / faceWidth;

    if (!leftTurnDone && noseRelativeX < 0.42) {
      leftTurnDone = true;
    }

    if (!rightTurnDone && noseRelativeX > 0.58) {
      rightTurnDone = true;
    }
  }

  setText(
    livenessStatus,
    `Blink: ${blinkDone ? "✔" : "✘"}, Left: ${leftTurnDone ? "✔" : "✘"}, Right: ${rightTurnDone ? "✔" : "✘"}`
  );
}

async function enrollFace() {
  const userId = normalizeUserId(userIdInput.value);

  if (!userId) {
    alert("Email not found");
    return;
  }

  if (!currentDescriptor) {
    alert("No face found");
    return;
  }

  if (!isLivenessPassed()) {
    alert("Please complete blink, left turn, and right turn before registration");
    return;
  }

  try {
    const employeeRef = doc(db, "employees", userId);
    const existingDoc = await getDoc(employeeRef);

    if (existingDoc.exists()) {
      alert("Face already enrolled for this email. Use login verification.");
      return;
    }

    await setDoc(employeeRef, {
      userId,
      email: userId,
      descriptor: currentDescriptor,
      enrolledAt: new Date().toISOString()
    });

    setText(matchStatus, "Registered successfully");
    setText(systemStatus, "Employee registered");
    alert("Employee registered successfully");

    if (window.opener) {
      window.opener.postMessage({ type: "FACE_VERIFIED" }, "*");
    }

    window.close();
  } catch (error) {
    console.error("Enroll error:", error);
    setText(systemStatus, "Firebase save failed");
    alert("Failed to save employee in Firebase");
  }
}

async function verifyFace() {
  const userId = normalizeUserId(userIdInput.value);

  if (!userId) {
    alert("Email not found");
    return;
  }

  if (!currentDescriptor) {
    alert("No live face found");
    return;
  }

  if (!isLivenessPassed()) {
    alert("Please complete blink, left turn, and right turn before verification");
    return;
  }

  try {
    const employeeRef = doc(db, "employees", userId);
    const snap = await getDoc(employeeRef);

    if (!snap.exists()) {
      alert("Employee not registered");
      return;
    }

    const savedDescriptor = snap.data().descriptor;

    const distance = euclideanDistance(currentDescriptor, savedDescriptor);
    const similarity = cosineSimilarity(currentDescriptor, savedDescriptor);

    if (distance < 0.55) {
      setText(
        matchStatus,
        `Verified | distance=${distance.toFixed(4)} | similarity=${similarity.toFixed(4)}`
      );
      setText(systemStatus, "Employee verified");
      alert("Verification completed");

      if (window.opener) {
        window.opener.postMessage({ type: "FACE_LOGIN_VERIFIED" }, "*");
      }

      window.close();
    } else {
      setText(
        matchStatus,
        `Not matched | distance=${distance.toFixed(4)} | similarity=${similarity.toFixed(4)}`
      );
      setText(systemStatus, "Verification failed");
      alert("Face does not match");
    }
  } catch (error) {
    console.error("Verify error:", error);
    setText(systemStatus, "Firebase read failed");
    alert("Failed to verify employee");
  }
}

startBtn.addEventListener("click", async () => {
  if (!modelsLoaded) {
    await loadModels();
  }
  await startCamera();
});

resetBtn.addEventListener("click", resetLiveness);
enrollBtn.addEventListener("click", enrollFace);
verifyBtn.addEventListener("click", verifyFace);

applyModeUI();