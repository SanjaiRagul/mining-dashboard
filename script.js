/* ============================================================
   3D Mining Truck GPS Trip Monitoring Dashboard  -  script.js
   Sections:
     1. Settings (ThingSpeak keys, limits, default route)
     2. Small helpers
     3. Login / sign-up system
     4. Dashboard state
     5. Direction + route configuration
     6. ThingSpeak fetching + trip / alert logic
     7. Screen updates
     8. Start-up
   ============================================================ */


/* ============================================================
   1. SETTINGS
   ============================================================ */
const CHANNEL_ID = "3358649";
const READ_API_KEY = "HM9DB07OTESEIVW8";

const MAX_ALLOWED_TRIPS = 3;     // alert when total trips reach this number
const WAYPOINT_TOLERANCE = 80;   // metres - how close counts as "visited"
const ROUTE_LIMIT_METERS = 300;  // metres - further than this = route diverted
const REFRESH_MS = 5000;         // ThingSpeak refresh every 5 seconds

// Built-in login accounts
const BUILT_IN_USERS = {
  demo:  { password: "demo123",  fullname: "Demo User" },
  admin: { password: "admin123", fullname: "Administrator" }
};

// Default route (used until the user presses "Apply Configuration")
const DEFAULT_START = { lat: 11.358242, lon: 77.826622 };
const DEFAULT_DEST  = { lat: 11.358812, lon: 77.827339 };
const DEFAULT_WAYPOINTS = [
  { id: 1, lat: 11.358242, lon: 77.796514 },
  { id: 2, lat: 11.325000, lon: 77.780000 },
  { id: 3, lat: 11.332000, lon: 77.750000 },
  { id: 4, lat: 11.341000, lon: 77.717000 }
];


/* ============================================================
   2. SMALL HELPERS
   ============================================================ */

// shortcut for document.getElementById
const $ = (id) => document.getElementById(id);

function toRad(v) { return (v * Math.PI) / 180; }

// Haversine formula: distance in metres between two GPS points
function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Turn a ThingSpeak field into a number, or use the old value if it is empty/invalid
function parseField(val, fallback) {
  if (val == null || val === "") return fallback;
  const p = parseFloat(val);
  return isNaN(p) ? fallback : p;
}

function showEl(el, text) {
  if (text !== undefined) el.textContent = text;
  el.hidden = false;
}
function hideEl(el) { el.hidden = true; }


/* ============================================================
   3. LOGIN / SIGN-UP SYSTEM
   ============================================================ */

// users created through the sign-up form are kept in localStorage
function getStoredUsers() {
  try {
    const raw = localStorage.getItem("registeredUsers");
    if (raw) return JSON.parse(raw);
  } catch (e) { /* ignore broken data */ }
  return {};
}

function saveUser(username, password, fullname) {
  const users = getStoredUsers();
  users[username] = { password: password, fullname: fullname };
  localStorage.setItem("registeredUsers", JSON.stringify(users));
}

// returns {username, fullname} or null when the login is wrong
function validateLogin(username, password) {
  const all = Object.assign({}, BUILT_IN_USERS, getStoredUsers());
  const entry = all[username];
  if (!entry || entry.password !== password) return null;
  return { username: username, fullname: entry.fullname };
}

// returns an error message, or null when the account was created
function registerUser(username, email, password, confirm) {
  if (password !== confirm) return "Passwords do not match";
  if (password.length < 6) return "Password must be at least 6 characters";
  const all = Object.assign({}, BUILT_IN_USERS, getStoredUsers());
  if (all[username]) return "Username already exists";
  saveUser(username, password, username.charAt(0).toUpperCase() + username.slice(1));
  return null;
}

function getSessionUser() {
  try {
    const raw = sessionStorage.getItem("miningUser");
    if (raw) return JSON.parse(raw);
  } catch (e) { /* ignore */ }
  return null;
}

// --- switching between the login and sign-up forms ---
function showSignupForm() {
  hideEl($("loginForm"));
  showEl($("signupForm"));
  $("loginSubtitle").textContent = "Create a new operator account";
  hideEl($("loginError"));
}

function showLoginForm() {
  hideEl($("signupForm"));
  showEl($("loginForm"));
  $("loginSubtitle").textContent = "Enter your credentials to access the control room";
  hideEl($("signupError"));
}

function setupLoginPage() {
  // floating background particles
  const box = $("loginParticles");
  for (let i = 0; i < 20; i++) {
    const dot = document.createElement("span");
    const size = Math.random() * 4 + 2;
    dot.style.width = size + "px";
    dot.style.height = size + "px";
    dot.style.background = i % 2 === 0 ? "#fbbf24" : "#38bdf8";
    dot.style.left = Math.random() * 100 + "%";
    dot.style.top = Math.random() * 100 + "%";
    dot.style.animationDuration = 4 + Math.random() * 6 + "s";
    dot.style.animationDelay = "-" + Math.random() * 5 + "s";
    box.appendChild(dot);
  }

  $("showSignup").addEventListener("click", showSignupForm);
  $("showLogin").addEventListener("click", showLoginForm);

  // LOGIN
  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    hideEl($("loginError"));

    const username = $("loginUsername").value.trim();
    const password = $("loginPassword").value;
    const user = validateLogin(username, password);

    if (!user) {
      showEl($("loginError"), "Invalid username or password");
      return;
    }
    sessionStorage.setItem("miningUser", JSON.stringify(user));
    enterDashboard(user);
  });

  // SIGN UP
  $("signupForm").addEventListener("submit", function (e) {
    e.preventDefault();
    hideEl($("signupError"));
    hideEl($("signupSuccess"));

    const err = registerUser(
      $("signupUsername").value.trim(),
      $("signupEmail").value.trim(),
      $("signupPassword").value,
      $("signupConfirm").value
    );

    if (err) {
      showEl($("signupError"), err);
      return;
    }
    showEl($("signupSuccess"), "Account created! You can now log in.");
    setTimeout(function () {
      $("signupForm").reset();
      hideEl($("signupSuccess"));
      showLoginForm();
    }, 1500);
  });
}

function enterDashboard(user) {
  hideEl($("loginPage"));
  showEl($("dashboard"));
  $("userFullname").textContent = user.fullname;
  window.scrollTo(0, 0);
  startDashboard();
}

function logout() {
  sessionStorage.removeItem("miningUser");
  stopDashboard();
  hideEl($("dashboard"));
  showEl($("loginPage"));
  $("loginForm").reset();
  showLoginForm();
}


/* ============================================================
   4. DASHBOARD STATE
   ============================================================ */
let refreshTimer = null;
let clockTimer = null;
let dashboardStarted = false;

// latest sensor readings
let lat = null;
let lon = null;
let vibration = 0;
let load = 0;
let gpsConnected = false;

// limits
let loadLimit = 5000;
let vibLimit = 100;

// trip counters (kept between page reloads)
let forwardTrips = Number(localStorage.getItem("forwardTrips")) || 0;
let returnTrips  = Number(localStorage.getItem("returnTrips"))  || 0;

// route as configured by the user (forward direction)
let origStart = DEFAULT_START;
let origDest = DEFAULT_DEST;
let origWps = DEFAULT_WAYPOINTS.slice();

// route currently being checked (changes with direction)
let direction = "forward";
let curStart = DEFAULT_START;
let curDest = DEFAULT_DEST;
let curWps = DEFAULT_WAYPOINTS.slice();
let visited = new Set();
let reachedDestination = false;

// alert state
let missedWps = DEFAULT_WAYPOINTS.map(function (w) { return w.id; });
let statusMessages = ["Waiting for GPS data..."];
let isAlert = false;
let alertCount = 0;
let wasAlert = false;

// alert sound
let soundEnabled = false;
let audioCtx = null;


/* ============================================================
   5. DIRECTION + ROUTE CONFIGURATION
   ============================================================ */

// set the route to check, based on direction (forward or return)
function applyDirection(dir, start, dest, wps) {
  visited = new Set();
  reachedDestination = false;
  direction = dir;

  if (dir === "forward") {
    curStart = start;
    curDest = dest;
    curWps = wps.slice();
  } else {
    // return trip: start and destination swap, waypoints run backwards
    curStart = dest;
    curDest = start;
    curWps = wps.slice().reverse();
  }

  missedWps = curWps.map(function (w) { return w.id; });
  renderDirection();
  renderMissed();
}

function setDirection(dir) {
  applyDirection(dir, origStart, origDest, origWps);
}

function applyRouteConfig() {
  const sLat = parseFloat($("startLat").value);
  const sLon = parseFloat($("startLon").value);
  const dLat = parseFloat($("destLat").value);
  const dLon = parseFloat($("destLon").value);

  if (isNaN(sLat) || isNaN(sLon) || isNaN(dLat) || isNaN(dLon)) {
    flashMessage("Invalid coordinates!", true);
    return;
  }

  const newWps = [];
  $("waypoints").value.trim().split(/\r?\n/).forEach(function (line, idx) {
    if (!line.trim()) return;
    const parts = line.split(",");
    if (parts.length >= 2) {
      const wLat = parseFloat(parts[0].trim());
      const wLon = parseFloat(parts[1].trim());
      if (!isNaN(wLat) && !isNaN(wLon)) newWps.push({ id: idx + 1, lat: wLat, lon: wLon });
    }
  });

  origStart = { lat: sLat, lon: sLon };
  origDest = { lat: dLat, lon: dLon };
  origWps = newWps;
  applyDirection(direction, origStart, origDest, origWps);
  flashMessage("Route configuration applied!");
}

function applySensorLimits() {
  const l = parseFloat($("loadLimitInput").value);
  const v = parseFloat($("vibLimitInput").value);
  if (!isNaN(l)) loadLimit = l;
  if (!isNaN(v)) vibLimit = v;
  renderSensors();
  flashMessage("Sensor limits updated!");
}

function resetTrips() {
  forwardTrips = 0;
  returnTrips = 0;
  localStorage.setItem("forwardTrips", "0");
  localStorage.setItem("returnTrips", "0");
  renderTrips();
  flashMessage("Trip counters reset!");
}

let flashTimer = null;
function flashMessage(text, isError) {
  const el = $("configMsg");
  el.textContent = text;
  el.classList.toggle("bad", !!isError);
  el.hidden = false;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(function () { el.hidden = true; }, 3000);
}


/* ============================================================
   6. THINGSPEAK FETCHING + TRIP / ALERT LOGIC
   ============================================================ */

async function fetchData() {
  $("fetchingLabel").hidden = false;

  try {
    const url =
      "https://api.thingspeak.com/channels/" + CHANNEL_ID +
      "/feeds/last.json?api_key=" + READ_API_KEY + "&_cb=" + Date.now();
    const resp = await fetch(url, { cache: "no-store" });
    const data = await resp.json();

    const newLat = parseFloat(data.field1);
    const newLon = parseFloat(data.field2);
    vibration = parseField(data.field5, vibration); 
    load = parseField(data.field4, load);
    gpsConnected = true;

    if (!isNaN(newLat) && !isNaN(newLon)) {
      lat = newLat;
      lon = newLon;
      $("mapFrame").src = "https://maps.google.com/maps?q=" + newLat + "," + newLon + "&z=16&output=embed";
      processGPS(newLat, newLon);
    } else {
      // sensors are readable but there is no GPS fix yet
      lat = null;
      lon = null;
      const msgs = ["Waiting for GPS fix..."];
      let alertNow = false;
      if (load > loadLimit)      { msgs.push("Load limit exceeded (" + load + " > " + loadLimit + ")"); alertNow = true; }
      if (vibration > vibLimit)  { msgs.push("Vibration limit exceeded (" + vibration + " > " + vibLimit + ")"); alertNow = true; }
      statusMessages = msgs;
      isAlert = alertNow;
      alertCount = msgs.length - 1;
    }
  } catch (err) {
    gpsConnected = false;
    statusMessages = ["ThingSpeak connection error or feed unavailable."];
    isAlert = false;
    alertCount = 0;
  }

  $("fetchingLabel").hidden = true;
  renderAll();
}

// check one GPS reading against the route and sensor limits
function processGPS(newLat, newLon) {
  const msgs = [];
  let alertNow = false;
  let alerts = 0;

  // 1) sensor limits
  if (load > loadLimit) {
    msgs.push("ALERT: Load Limit Exceeded (" + load + " > " + loadLimit + ")");
    alertNow = true; alerts++;
  }
  if (vibration > vibLimit) {
    msgs.push("ALERT: Vibration Limit Exceeded (" + vibration + " > " + vibLimit + ")");
    alertNow = true; alerts++;
  }

  // 2) waypoint check
  const unvisited = [];
  curWps.forEach(function (wp) {
    if (distanceMeters(newLat, newLon, wp.lat, wp.lon) <= WAYPOINT_TOLERANCE) visited.add(wp.id);
    if (!visited.has(wp.id)) unvisited.push(wp.id);
  });
  missedWps = unvisited;

  // 3) route deviation (distance to the nearest route point)
  let minDist = Infinity;
  [curStart, curDest].concat(curWps).forEach(function (pt) {
    const d = distanceMeters(newLat, newLon, pt.lat, pt.lon);
    if (d < minDist) minDist = d;
  });
  if (minDist > ROUTE_LIMIT_METERS) {
    msgs.push("ALERT: Route diverted! GPS outside configured route.");
    alertNow = true; alerts++;
  }

  // 4) destination reached -> count the trip (only when no waypoint was missed)
  const distToDest  = distanceMeters(newLat, newLon, curDest.lat, curDest.lon);
  const distToStart = distanceMeters(newLat, newLon, curStart.lat, curStart.lon);

  if (distToDest < 100 && !reachedDestination) {
    reachedDestination = true;
    if (unvisited.length > 0) {
      msgs.push("ALERT: Missed waypoints " + unvisited.join(", ") + "!");
      alertNow = true; alerts++;
    } else {
      if (direction === "forward") {
        forwardTrips++;
        localStorage.setItem("forwardTrips", String(forwardTrips));
      } else {
        returnTrips++;
        localStorage.setItem("returnTrips", String(returnTrips));
      }
      msgs.push("Trip completed successfully!");
    }
  }

  // back at the start -> get ready for the next trip
  if (distToStart < 100) {
    reachedDestination = false;
    visited = new Set();
    missedWps = curWps.map(function (w) { return w.id; });
  }

  // 5) maximum trip limit
  if (forwardTrips + returnTrips >= MAX_ALLOWED_TRIPS) {
    msgs.push("ALERT: Maximum trip limit exceeded!");
    alertNow = true; alerts++;
  }

  if (msgs.length === 0) msgs.push("Vehicle operating safely.");
  statusMessages = msgs;
  isAlert = alertNow;
  alertCount = alerts;
}


/* ============================================================
   7. SCREEN UPDATES
   ============================================================ */

// give an element one of the colour classes (tc-green, tc-red ...)
function setColor(el, colorClass) {
  el.classList.remove("tc-gold", "tc-blue", "tc-green", "tc-red", "tc-purple");
  el.classList.add(colorClass);
}

function fmtVib(v) { return v.toFixed(1); }

function renderTrips() {
  $("statTotal").textContent = forwardTrips + returnTrips;
  $("statForward").textContent = forwardTrips;
  $("statReturn").textContent = returnTrips;
}

function renderDirection() {
  const fwd = direction === "forward";
  $("btnForward").className = fwd ? "btn-mining" : "btn-inactive-mining";
  $("btnReturn").className = fwd ? "btn-inactive-mining" : "btn-mining";
  $("dirBadge").className = "dir-badge " + (fwd ? "dir-forward" : "dir-return");
  $("dirBadge").textContent = fwd ? "→ FORWARD" : "← RETURN";
  $("liveRoute").textContent = fwd ? "Forward" : "Return";
}

function renderMissed() {
  const el = $("liveMissed");
  el.textContent = missedWps.length > 0 ? missedWps.join(", ") : "None";
  setColor(el, missedWps.length > 0 ? "tc-red" : "tc-green");
}

function renderSensors() {
  const loadOver = load > loadLimit;
  const vibOver = vibration > vibLimit;

  // stat cards
  $("statLoad").textContent = load;
  setColor($("statLoad"), loadOver ? "tc-red" : "tc-green");
  $("statVib").textContent = fmtVib(vibration);
  setColor($("statVib"), vibOver ? "tc-red" : "tc-green");

  // live monitoring
  $("liveLoad").textContent = load;
  setColor($("liveLoad"), loadOver ? "tc-red" : "tc-green");
  $("liveVib").textContent = fmtVib(vibration);
  setColor($("liveVib"), vibOver ? "tc-red" : "tc-green");

  // limit labels + bars
  $("loadLimitLabel").textContent = "LOAD LIMIT (CUR: " + loadLimit + ")";
  $("vibLimitLabel").textContent = "VIB LIMIT (CUR: " + vibLimit + ")";

  const loadPct = Math.min((load / loadLimit) * 100, 100);
  const vibPct = Math.min((vibration / vibLimit) * 100, 100);
  $("loadBar").style.width = (isFinite(loadPct) ? loadPct : 0) + "%";
  $("vibBar").style.width = (isFinite(vibPct) ? vibPct : 0) + "%";
  $("loadBar").classList.toggle("over", loadOver);
  $("vibBar").classList.toggle("over", vibOver);

  const loadTxt = Number.isInteger(load) ? load : load.toFixed(1);
  const vibTxt = Number.isInteger(vibration) ? vibration : vibration.toFixed(1);
  $("loadBarText").textContent = loadTxt + " / " + loadLimit;
  $("vibBarText").textContent = vibTxt + " / " + vibLimit;
}

function renderStatus() {
  // status bar
  $("statusBar").classList.toggle("alert", isAlert);
  const box = $("statusMessages");
  box.innerHTML = "";
  statusMessages.forEach(function (msg) {
    const line = document.createElement("div");
    line.className = "status-line";
    line.textContent = (isAlert || !gpsConnected ? "⚠ " : "✓ ") + msg;
    box.appendChild(line);
  });

  // connection indicator
  $("connDot").classList.toggle("ok", gpsConnected);
  $("connText").textContent = gpsConnected ? "ThingSpeak Connected" : "Disconnected";

  // hero badge
  const badge = $("liveBadge");
  badge.classList.toggle("alert", isAlert);
  badge.textContent = isAlert ? "⚠ ALERT ACTIVE" : "● LIVE FEED";

  // stat cards
  $("statStatus").textContent = isAlert ? "⚠ Alerts" : "✓ Safe";
  setColor($("statStatus"), isAlert ? "tc-red" : "tc-green");
  $("statAlerts").textContent = alertCount;
  setColor($("statAlerts"), alertCount > 0 ? "tc-red" : "tc-green");
}

function renderPosition() {
  const latTxt = lat != null ? lat.toFixed(6) : null;
  const lonTxt = lon != null ? lon.toFixed(6) : null;
  $("liveLat").textContent = latTxt || "Waiting...";
  $("liveLon").textContent = lonTxt || "Waiting...";
  $("chipLat").textContent = latTxt || "—";
  $("chipLon").textContent = lonTxt || "—";
}

function renderAll() {
  renderTrips();
  renderDirection();
  renderMissed();
  renderSensors();
  renderStatus();
  renderPosition();

  // beep once when a new alert appears
  if (isAlert && !wasAlert) playAlertSound();
  wasAlert = isAlert;
}

function renderClock() {
  const now = new Date();
  $("clockTime").textContent = now.toLocaleTimeString();
  $("clockDate").textContent = now.toLocaleDateString();
}


/* ---------- alert sound (Web Audio beep) ---------- */
function playBeep(freq, startOffset, length) {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = "square";
  osc.frequency.value = freq;
  gain.gain.value = 0.05;
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  const t = audioCtx.currentTime + startOffset;
  osc.start(t);
  osc.stop(t + length);
}

function playAlertSound() {
  if (!soundEnabled || !audioCtx) return;
  playBeep(880, 0, 0.18);
  playBeep(660, 0.25, 0.18);
  playBeep(880, 0.5, 0.18);
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  const btn = $("soundBtn");
  btn.textContent = soundEnabled ? "🔊" : "🔇";
  btn.title = soundEnabled ? "Mute alerts" : "Enable alert sound";
  btn.setAttribute("aria-pressed", String(soundEnabled));
  btn.classList.toggle("on", soundEnabled);

  if (soundEnabled) {
    // browsers only allow audio after a click, so create it here
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx) {
      if (audioCtx.state === "suspended") audioCtx.resume();
      playBeep(660, 0, 0.12); // short confirmation beep
    }
  }
}


/* ============================================================
   8. START-UP
   ============================================================ */
function startDashboard() {
  if (dashboardStarted) return;
  dashboardStarted = true;

  $("channelLabel").textContent = CHANNEL_ID;
  $("mapFrame").src =
    "https://maps.google.com/maps?q=" + DEFAULT_START.lat + "," + DEFAULT_START.lon + "&z=14&output=embed";

  renderClock();
  clockTimer = setInterval(renderClock, 1000);

  setDirection("forward");
  renderAll();

  fetchData();
  refreshTimer = setInterval(fetchData, REFRESH_MS);
}

function stopDashboard() {
  dashboardStarted = false;
  clearInterval(refreshTimer);
  clearInterval(clockTimer);
  $("mapFrame").removeAttribute("src");
}

function setupDashboardButtons() {
  $("btnForward").addEventListener("click", function () { setDirection("forward"); });
  $("btnReturn").addEventListener("click", function () { setDirection("return"); });
  $("btnReset").addEventListener("click", resetTrips);
  $("btnApplyRoute").addEventListener("click", applyRouteConfig);
  $("btnApplyLimits").addEventListener("click", applySensorLimits);
  $("soundBtn").addEventListener("click", toggleSound);
  $("logoutBtn").addEventListener("click", logout);
}

document.addEventListener("DOMContentLoaded", function () {
  setupLoginPage();
  setupDashboardButtons();

  // already logged in during this browser session? go straight to the dashboard
  const user = getSessionUser();
  if (user) enterDashboard(user);
});
