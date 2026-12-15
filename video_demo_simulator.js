/**
 * SmartDrive Master Video Demonstration & Fleet Simulator
 * 
 * Purpose:
 *   Simulates 5 distinct realistic fleet vehicles moving in real time
 *   (Scooty, Bike, Auto Rickshaw, Cab, Delivery Van) with live interactive
 *   triggers for driving infractions, pothole detection, and crash forensics.
 * 
 * Usage:
 *   node video_demo_simulator.js
 */

const readline = require('readline');

let io;
try {
  io = require('socket.io-client').io;
} catch {
  io = require('./backend/node_modules/socket.io-client').io;
}

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3000';

console.clear();
console.log('\x1b[36m%s\x1b[0m', '========================================================================');
console.log('\x1b[32m%s\x1b[0m', '   🚗 SMARTDRIVE FLEET & VIDEO DEMO MASTER SIMULATOR                   ');
console.log('\x1b[36m%s\x1b[0m', '========================================================================');
console.log(`Connecting to Cloud Gateway: \x1b[33m${BACKEND_URL}\x1b[0m\n`);

const socket = io(BACKEND_URL, {
  transports: ['websocket'],
  autoConnect: true,
  auth: { role: 'driver', token: 'demo' }
});

// ── 5 DISTINCT FLEET OPERATORS (EACH WITH EXACT VEHICLE MAPPING) ────────────
const FLEET = [
  {
    id: 'DRV-SCOOT-01',
    driverId: 'DRV-SCOOT-01',
    name: 'Ramesh Kumar',
    vehicleType: 'Scooty',
    appliedVehicle: 'Scooty',
    vehiclePlate: 'KA-19-SC-2026',
    vehicleModel: 'Honda Activa 6G',
    lat: 12.7749,
    lng: 75.2023,
    speed: 42,
    heading: 90,
    safetyScore: 100,
    status: 'safe',
    isDeadZone: false,
    distanceToday: 14.2,
    trips: 4,
    harshBrakingCount: 0,
    overspeedCount: 0,
    sharpTurnCount: 0,
    stepLat: 0.00012,
    stepLng: 0.00018,
  },
  {
    id: 'DRV-BIKE-02',
    driverId: 'DRV-BIKE-02',
    name: 'Karthik Shenoy',
    vehicleType: 'Motorcycle',
    appliedVehicle: 'Motorcycle',
    vehiclePlate: 'KA-19-BK-4092',
    vehicleModel: 'Bajaj Pulsar 150',
    lat: 12.7680,
    lng: 75.2080,
    speed: 48,
    heading: 45,
    safetyScore: 100,
    status: 'safe',
    isDeadZone: false,
    distanceToday: 26.5,
    trips: 6,
    harshBrakingCount: 0,
    overspeedCount: 0,
    sharpTurnCount: 0,
    stepLat: 0.00016,
    stepLng: 0.00014,
  },
  {
    id: 'DRV-AUTO-03',
    driverId: 'DRV-AUTO-03',
    name: 'Ganesh Poojary',
    vehicleType: 'Auto Rickshaw',
    appliedVehicle: 'Auto Rickshaw',
    vehiclePlate: 'KA-19-AR-1008',
    vehicleModel: 'Bajaj RE 3-Wheeler',
    lat: 12.7820,
    lng: 75.1950,
    speed: 36,
    heading: 180,
    safetyScore: 100,
    status: 'safe',
    isDeadZone: false,
    distanceToday: 18.0,
    trips: 5,
    harshBrakingCount: 0,
    overspeedCount: 0,
    sharpTurnCount: 0,
    stepLat: -0.00014,
    stepLng: 0.00010,
  },
  {
    id: 'DRV-CAR-04',
    driverId: 'DRV-CAR-04',
    name: 'Mohan Das',
    vehicleType: 'Cab',
    appliedVehicle: 'Cab',
    vehiclePlate: 'KA-19-CB-5544',
    vehicleModel: 'Maruti Swift Dzire Cab',
    lat: 12.7650,
    lng: 75.2150,
    speed: 52,
    heading: 270,
    safetyScore: 100,
    status: 'safe',
    isDeadZone: false,
    distanceToday: 42.8,
    trips: 8,
    harshBrakingCount: 0,
    overspeedCount: 0,
    sharpTurnCount: 0,
    stepLat: 0.00010,
    stepLng: -0.00018,
  },
  {
    id: 'DRV-VAN-05',
    driverId: 'DRV-VAN-05',
    name: 'Suresh Nayak',
    vehicleType: 'Delivery Van',
    appliedVehicle: 'Delivery Van',
    vehiclePlate: 'KA-19-PT-2026',
    vehicleModel: 'Tata Ace Gold EV',
    lat: 12.7720,
    lng: 75.2000,
    speed: 38,
    heading: 135,
    safetyScore: 100,
    status: 'safe',
    isDeadZone: false,
    distanceToday: 31.4,
    trips: 7,
    harshBrakingCount: 0,
    overspeedCount: 0,
    sharpTurnCount: 0,
    stepLat: 0.00015,
    stepLng: 0.00012,
  },
];

let isMoving = true;
let motionTimer = null;

socket.on('connect', () => {
  console.log('\x1b[32m%s\x1b[0m', `✅ LINK ESTABLISHED! Socket ID: ${socket.id}`);
  console.log('Registering 5 distinct fleet vehicles...\n');

  // Register each operator online
  FLEET.forEach((v) => {
    socket.emit('shift_status', {
      driverId: v.driverId,
      driverName: v.name,
      status: 'online',
      latitude: v.lat,
      longitude: v.lng,
      vehicleType: v.vehicleType,
      appliedVehicle: v.appliedVehicle,
      vehiclePlate: v.vehiclePlate,
      vehicleModel: v.vehicleModel,
      regionId: 'puttur_taluk',
      region: 'Puttur Sector',
      timestamp: new Date().toISOString()
    });
  });

  startMotionLoop();
  printMenu();
  setupKeyboardListener();
});

socket.on('connect_error', (err) => {
  console.error('\x1b[31m%s\x1b[0m', `❌ Connection error: ${err.message}`);
});

function startMotionLoop() {
  if (motionTimer) clearInterval(motionTimer);
  motionTimer = setInterval(() => {
    if (!isMoving) return;

    FLEET.forEach((v) => {
      // Natural GPS movement jitter
      v.lat += v.stepLat + (Math.random() - 0.5) * 0.00004;
      v.lng += v.stepLng + (Math.random() - 0.5) * 0.00004;

      // Keep within Puttur region boundaries (bounce back if out of bounds)
      if (v.lat > 12.8200 || v.lat < 12.7300) v.stepLat *= -1;
      if (v.lng > 75.2500 || v.lng < 75.1600) v.stepLng *= -1;

      // Subtle speed fluctuations
      if (v.status !== 'emergency') {
        const speedDelta = Math.floor(Math.random() * 5) - 2;
        v.speed = Math.max(25, Math.min(65, v.speed + speedDelta));
        v.distanceToday += 0.01;
      }

      // Stream real-time GPS telemetry
      socket.emit('gps_update', {
        driverId: v.driverId,
        driverName: v.name,
        latitude: v.lat,
        longitude: v.lng,
        speed: v.speed,
        heading: v.heading,
        status: v.status,
        safetyScore: v.safetyScore,
        vehicleType: v.vehicleType,
        appliedVehicle: v.appliedVehicle,
        vehiclePlate: v.vehiclePlate,
        vehicleModel: v.vehicleModel,
        regionId: 'puttur_taluk',
        region: 'Puttur Sector',
        isDeadZone: v.isDeadZone,
        distanceToday: parseFloat(v.distanceToday.toFixed(2)),
        todayDistanceKm: parseFloat(v.distanceToday.toFixed(2)),
        trips: v.trips,
        harshBrakingCount: v.harshBrakingCount,
        overspeedCount: v.overspeedCount,
        sharpTurnCount: v.sharpTurnCount,
        timestamp: new Date().toISOString()
      });
    });
  }, 1200);
}

// ── INTERACTIVE ON-DEMAND SIMULATION ACTIONS ────────────────────────────────

function triggerHarshBraking() {
  const v = FLEET[0]; // Ramesh Kumar (Scooty)
  v.speed = 12;
  v.harshBrakingCount += 1;
  v.safetyScore = Math.max(50, v.safetyScore - 15);
  v.status = 'warning';

  console.log('\n\x1b[33m%s\x1b[0m', `🚨 [TRIGGERED] Harsh Braking (-15 pts) on ${v.name} (${v.vehicleModel})`);

  // 1. Emit harsh event to gateway
  socket.emit('harsh_event', {
    driverId: v.driverId,
    driverName: v.name,
    eventType: 'HARSH_BRAKING',
    severity: 'HIGH',
    value: '-10.8 m/s²',
    speed: 48,
    latitude: v.lat,
    longitude: v.lng,
    timestamp: new Date().toISOString()
  });

  // 2. Emit rule violation alert to dashboards & mobile clients
  socket.emit('rule_violation_alert', {
    driverId: v.driverId,
    driverName: v.name,
    ruleType: 'harsh_braking',
    ruleTitle: 'Harsh Forward Deceleration',
    severity: 'HIGH',
    speed: 48,
    pointsDeducted: 15,
    newSafetyScore: v.safetyScore,
    location: { lat: v.lat, lng: v.lng },
    timestamp: new Date().toISOString()
  });

  setTimeout(() => {
    v.status = 'safe';
  }, 6000);
}

function triggerOverspeeding() {
  const v = FLEET[1]; // Karthik Shenoy (Pulsar Bike)
  v.speed = 78;
  v.overspeedCount += 1;
  v.safetyScore = Math.max(40, v.safetyScore - 20);
  v.status = 'warning';

  console.log('\n\x1b[31m%s\x1b[0m', `🏎️ [TRIGGERED] Overspeeding Limit Breach (78 km/h in 40 zone) on ${v.name} (${v.vehicleModel})`);

  socket.emit('harsh_event', {
    driverId: v.driverId,
    driverName: v.name,
    eventType: 'OVERSPEED',
    severity: 'MEDIUM',
    value: '78 km/h (Limit: 40 km/h)',
    speed: 78,
    latitude: v.lat,
    longitude: v.lng,
    timestamp: new Date().toISOString()
  });

  socket.emit('rule_violation_alert', {
    driverId: v.driverId,
    driverName: v.name,
    ruleType: 'overspeed',
    ruleTitle: 'Road Speed Limit Exceeded',
    severity: 'MEDIUM',
    speed: 78,
    pointsDeducted: 20,
    newSafetyScore: v.safetyScore,
    location: { lat: v.lat, lng: v.lng },
    timestamp: new Date().toISOString()
  });

  setTimeout(() => {
    v.speed = 46;
    v.status = 'safe';
  }, 7000);
}

function triggerSharpTurn() {
  const v = FLEET[2]; // Ganesh Poojary (Auto Rickshaw)
  v.sharpTurnCount += 1;
  v.safetyScore = Math.max(50, v.safetyScore - 10);
  v.status = 'warning';

  console.log('\n\x1b[35m%s\x1b[0m', `⚡ [TRIGGERED] Dangerous High-G Sharp Swerve on ${v.name} (${v.vehicleModel})`);

  socket.emit('harsh_event', {
    driverId: v.driverId,
    driverName: v.name,
    eventType: 'SHARP_TURN',
    severity: 'MEDIUM',
    value: '3.42 rad/s lateral yaw',
    speed: 38,
    latitude: v.lat,
    longitude: v.lng,
    timestamp: new Date().toISOString()
  });

  socket.emit('rule_violation_alert', {
    driverId: v.driverId,
    driverName: v.name,
    ruleType: 'sharp_turn',
    ruleTitle: 'High-G Lateral Swerve',
    severity: 'MEDIUM',
    speed: 38,
    pointsDeducted: 10,
    newSafetyScore: v.safetyScore,
    location: { lat: v.lat, lng: v.lng },
    timestamp: new Date().toISOString()
  });

  setTimeout(() => {
    v.status = 'safe';
  }, 5000);
}

function triggerPothole() {
  const v = FLEET[4]; // Suresh Nayak (Tata Ace EV)
  console.log('\n\x1b[33m%s\x1b[0m', `🕳️ [TRIGGERED] Pothole Detected via Z-Axis Shockwave (18.6 m/s²) at ${v.lat.toFixed(4)}, ${v.lng.toFixed(4)}`);

  const potholeData = {
    id: `pothole-${Date.now()}`,
    driverId: v.driverId,
    driverName: v.name,
    latitude: v.lat,
    longitude: v.lng,
    severity: 'SEVERE',
    shockwaveDeltaZ: 18.6,
    depthCm: 14.2,
    roadName: 'NH-75 Puttur Bypass Road (Near Darbe)',
    detectionCount: 1,
    verified: true,
    timestamp: new Date().toISOString()
  };

  // Emit to backend socket to update spatial clusters and dashboard heatmaps
  socket.emit('pothole_detected', potholeData);
  console.log('   ✅ Pothole emitted! Checked into PostgreSQL spatial clustering & broadcast to nearby fleet.');
}

function triggerCrash() {
  const v = FLEET[4]; // Suresh Nayak (Tata Ace EV)
  v.speed = 0;
  v.status = 'emergency';

  console.log('\n\x1b[41m\x1b[37m%s\x1b[0m', `💥 [TRIGGERED] SEVERE 5.2G COLLISION CRASH EVENT on ${v.name} (${v.vehicleModel})!`);

  const crashData = {
    driverId: v.driverId,
    driverName: v.name,
    latitude: v.lat,
    longitude: v.lng,
    severity: 'CRITICAL',
    impactG: 5.2,
    speedBefore: 54.0,
    speedAfter: 0.0,
    deltaV: 15.0, // 54 km/h -> 0 km/h in 65ms
    crushIndex: 78.4,
    vehicleType: v.vehicleType,
    vehiclePlate: v.vehiclePlate,
    locationName: 'Puttur City Center Bypass',
    timestamp: new Date().toISOString()
  };

  socket.emit('crash_event', crashData);
  socket.emit('crash_detected', crashData);
  console.log('   🚨 Emergency SOS & Black Box snapshot dispatched! AI Delta-V forensics active on Dashboard.');
}

function toggleDeadZone() {
  const v = FLEET[0];
  v.isDeadZone = !v.isDeadZone;
  console.log('\n\x1b[36m%s\x1b[0m', `📡 [TOGGLED] Dead Zone P2P Mesh Mode for ${v.name}: ${v.isDeadZone ? 'ACTIVE (GHAT BLACKOUT)' : 'INACTIVE (4G ONLINE)'}`);
}

function triggerMissionDispatch() {
  const v = FLEET[4];
  console.log('\n\x1b[32m%s\x1b[0m', `📦 [TRIGGERED] 70/30 Logistics Mission Assigned to ${v.name} (${v.vehiclePlate})`);
  socket.emit('gps_update', {
    driverId: v.driverId,
    driverName: v.name,
    latitude: v.lat,
    longitude: v.lng,
    speed: v.speed,
    heading: v.heading,
    status: 'delivery',
    safetyScore: v.safetyScore,
    vehicleType: v.vehicleType,
    appliedVehicle: v.appliedVehicle,
    vehiclePlate: v.vehiclePlate,
    vehicleModel: v.vehicleModel,
    deliveryFrom: 'Puttur Central Warehouse',
    deliveryTo: 'Kadaba Rural Medical Center',
    orderItems: 'Cold-Chain Insulin & Medicines (Box 4A)',
    destLat: 12.8200,
    destLng: 75.2500,
    timestamp: new Date().toISOString()
  });
}


async function triggerAiRiskEvaluation() {
  const v = FLEET[1]; // Karthik Shenoy (Pulsar Bike with infractions)
  console.log('\n\x1b[36m%s\x1b[0m', '🧠 [CALLING FASTAPI AI SERVICE] Evaluating trip kinetics for risk score...');

  const payload = {
    trip_id: 'trip-demo-karthik-01',
    points: [
      { latitude: v.lat - 0.004, longitude: v.lng - 0.003, speed: 45.0, heading: 45, timestamp: new Date(Date.now() - 60000).toISOString() },
      { latitude: v.lat - 0.002, longitude: v.lng - 0.001, speed: 78.0, heading: 48, timestamp: new Date(Date.now() - 40000).toISOString() },
      { latitude: v.lat, longitude: v.lng, speed: 22.0, heading: 50, timestamp: new Date().toISOString() }
    ],
    events: [
      { eventType: 'OVERSPEED', severity: 'MEDIUM', timestamp: new Date(Date.now() - 40000).toISOString() },
      { eventType: 'HARSH_BRAKING', severity: 'HIGH', timestamp: new Date(Date.now() - 20000).toISOString() }
    ]
  };

  try {
    const res = await fetch('http://localhost:5000/api/v1/evaluate-trip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      const data = await res.json();
      console.log('\x1b[32m%s\x1b[0m', '✅ [AI MODEL COMPUTATION RETURNED]:');
      console.log(`   • Safety Index:        [32m${data.safety_score} / 100[0m`);
      console.log(`   • Risk Score:          [31m${data.risk_score} / 100[0m`);
      console.log(`   • Behavior Class:      [33m${data.classification}[0m`);
      console.log(`   • Sub-Scores:`);
      console.log(`     - Braking Stability: ${data.sub_scores.braking}/100`);
      console.log(`     - Speed Adherence:   ${data.sub_scores.speed}/100`);
      console.log(`     - Cornering Control: ${data.sub_scores.cornering}/100`);
      console.log(`     - Driver Focus:      ${data.sub_scores.focus}/100`);
      if (data.recommendations && data.recommendations.length > 0) {
        console.log(`   • AI Coaching Recommendations:`);
        data.recommendations.forEach(r => console.log(`     ⚠️  ${r}`));
      }
      socket.emit('rule_violation_alert', {
        driverId: v.driverId,
        driverName: v.name,
        ruleType: 'ai_risk_evaluated',
        ruleTitle: `AI Evaluated Risk: ${data.risk_score}%`,
        severity: 'HIGH',
        speed: 78,
        pointsDeducted: 100 - data.safety_score,
        newSafetyScore: data.safety_score,
        location: { lat: v.lat, lng: v.lng },
        timestamp: new Date().toISOString()
      });
    } else {
      console.log('FastAPI returned error:', res.status);
    }
  } catch (err) {
    console.error('AI Service request failed:', err.message);
  }
}


function triggerV2VProximity() {
  const v1 = FLEET[0]; // Ramesh Kumar
  const v2 = FLEET[1]; // Karthik Shenoy

  // Converge coordinates so they are within ~280 meters of each other
  v2.lat = v1.lat + 0.0022; // ~240m north
  v2.lng = v1.lng + 0.0015; // ~160m east
  v1.heading = 45;
  v2.heading = 48; // Aligned heading corridor

  console.log('\n\x1b[36m%s\x1b[0m', '📡 [TRIGGERED] 500m V2V Cooperative Convoy & Proximity Radar!');
  console.log(`   • Vehicle 1: ${v1.name} (${v1.vehicleModel})`);
  console.log(`   • Vehicle 2: ${v2.name} (${v2.vehicleModel}) moving 280m ahead in same corridor.`);

  // 1. Emit directional V2V proximity message to mobile clients
  socket.emit('v2v_proximity_message', {
    driverId: v1.driverId,
    partnerDriverId: v2.driverId,
    partnerDriverName: v2.name,
    partnerVehiclePlate: v2.vehiclePlate,
    distanceMeters: 280,
    isAhead: true,
    speed: v2.speed,
    message: `Caution: ${v2.name} (${v2.vehiclePlate}) is 280m ahead of you in same heading corridor. Cooperative V2V mesh active.`,
    timestamp: new Date().toISOString()
  });

  // 2. Emit convoy summary to dashboards
  socket.emit('fleet_same_direction_summary', {
    count: 1,
    pairs: [
      {
        driver1: v1.driverId,
        driver2: v2.driverId,
        driver1Name: v1.name,
        driver2Name: v2.name,
        distanceMeters: 280,
        isAhead: true,
        speed: v2.speed
      }
    ],
    timestamp: new Date().toISOString()
  });

  // 3. Emit V2V proximity alert
  socket.emit('v2v_proximity_alert', {
    driverId: v1.driverId,
    driverName: v1.name,
    targetDriverId: v2.driverId,
    targetDriverName: v2.name,
    distanceMeters: 280,
    corridor: 'Darbe - Puttur Bypass Corridor',
    timestamp: new Date().toISOString()
  });

  console.log('   ✅ V2V Proximity Alert dispatched! Mobile HUD banner & Dashboard Convoy Radar activated.');
}

function resetAll() {
  FLEET.forEach((v) => {
    v.safetyScore = 100;
    v.harshBrakingCount = 0;
    v.overspeedCount = 0;
    v.sharpTurnCount = 0;
    v.status = 'safe';
    v.isDeadZone = false;
  });
  console.log('\n\x1b[32m%s\x1b[0m', '🔄 [RESET] All 5 fleet operators restored to clean 100 safety score & safe status.');
}

// ── KEYBOARD CONTROL MENU ───────────────────────────────────────────────────

function printMenu() {
  console.log('\x1b[37m%s\x1b[0m', '------------------------------------------------------------------------');
  console.log('\x1b[33m%s\x1b[0m', '  VIDEO RECORDING HOTKEYS (Press key directly in terminal during demo):');
  console.log('  [1] 🚨 Trigger Harsh Braking (-15 pts on Scooty)');
  console.log('  [2] 🏎️ Trigger Overspeed Breach (78 km/h on Bike)');
  console.log('  [3] ⚡ Trigger High-G Sharp Swerve (-10 pts on Auto)');
  console.log('  [4] 🕳️ Trigger Pothole Shockwave (Pins on Cloud Heatmap)');
  console.log('  [5] 💥 Trigger 5.2G Collision Crash (Delta-V Forensics Room)');
  console.log('  [6] 📡 Toggle Dead Zone P2P Mesh Mode (Ghat Blackout)');
  console.log('  [7] 📦 Dispatch 70/30 Logistics Mission (Truck / Van)');
  console.log('  [8] 🛡️ Confirm Driver Safe / Clear SOS');
  console.log('  [9] 🧠 Trigger AI Microservice Trip Evaluation & Risk Index');
  console.log('  [V] 📡 Trigger 500m V2V Convoy & Proximity Mesh Alert');
  console.log('  [R] 🔄 Reset All Driver Scores to Clean 100');
  console.log('  [Q] ❌ Exit Simulator');
  console.log('\x1b[37m%s\x1b[0m', '------------------------------------------------------------------------\n');
}

function setupKeyboardListener() {
  readline.emitKeypressEvents(process.stdin);
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
  }

  process.stdin.on('keypress', (str, key) => {
    if (key.ctrl && key.name === 'c') {
      process.exit();
    }
    const k = (str || '').toLowerCase();
    if (k === '1') triggerHarshBraking();
    else if (k === '2') triggerOverspeeding();
    else if (k === '3') triggerSharpTurn();
    else if (k === '4') triggerPothole();
    else if (k === '5') triggerCrash();
    else if (k === '6') toggleDeadZone();
    else if (k === '7') triggerMissionDispatch();
    else if (k === '8') {
      FLEET[4].status = 'safe';
      console.log('\n\x1b[32m%s\x1b[0m', '🛡️ [CONFIRMED] Suresh Nayak marked SAFE by Fleet Command.');
    }
    else if (k === '9') triggerAiRiskEvaluation();
    else if (k === 'v') triggerV2VProximity();
    else if (k === 'r') resetAll();
    else if (k === 'q') {
      console.log('\nExiting simulator...');
      process.exit();
    }
  });
}
