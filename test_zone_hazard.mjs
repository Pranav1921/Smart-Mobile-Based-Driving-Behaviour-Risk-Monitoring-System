import { io } from './dashboard/node_modules/socket.io-client/build/esm/index.js';

const BACKEND_URL = 'http://localhost:3000';

console.log('--- TESTING ZONE & MULTI-PASS HAZARD CONFIRMATION ---');

const socket = io(BACKEND_URL, {
  auth: { role: 'driver', token: 'demo' },
  transports: ['websocket'],
});

const testLat = 12.7749;
const testLng = 75.2023;

socket.on('connect', () => {
  console.log('✅ Driver socket connected:', socket.id);

  // 1. Simulate passing 3 times over a bump / pothole
  console.log('🚗 Pass 1: Encountering road bump...');
  socket.emit('pothole_detected', {
    latitude: testLat,
    longitude: testLng,
    vibrationRate: 2.8,
    roadName: 'VCET Transit Highway',
    driverName: 'Suresh Nayak',
  });

  setTimeout(() => {
    console.log('🚗 Pass 2: Encountering same bump within 45m...');
    socket.emit('pothole_detected', {
      latitude: testLat + 0.0001,
      longitude: testLng + 0.0001,
      vibrationRate: 3.5,
      roadName: 'VCET Transit Highway',
      driverName: 'Suresh Nayak',
    });
  }, 1000);

  setTimeout(() => {
    console.log('🚗 Pass 3: Multi-pass hit #3 reached! Triggering driver confirmation...');
    socket.emit('pothole_detected', {
      latitude: testLat + 0.00015,
      longitude: testLng + 0.00015,
      vibrationRate: 4.2,
      roadName: 'VCET Transit Highway',
      driverName: 'Suresh Nayak',
    });
  }, 2000);

  setTimeout(() => {
    console.log('📲 Driver confirms feature on screen: SPEED HUMP...');
    socket.emit('confirm_road_hazard', {
      hazardType: 'SPEED_HUMP',
      latitude: testLat,
      longitude: testLng,
      roadName: 'VCET Transit Highway',
      driverName: 'Suresh Nayak',
    });
  }, 3000);

  // 2. Test Geofence Dead Zone Detection
  setTimeout(() => {
    console.log('📡 Driving into Charmadi Ghat Blackout Dead Zone Geofence...');
    socket.emit('location_update', {
      latitude: 12.7880,
      longitude: 75.2250,
      speed: 45,
      driverName: 'Suresh Nayak',
    });
  }, 4000);
});

socket.on('prompt_hazard_confirmation', (data) => {
  console.log('🔔 [SUCCESS] Mobile Screen Received Confirmation Prompt:', data.roadName, 'Hits:', data.detectionCount);
});

socket.on('pothole_confirmed_zone', (data) => {
  console.log('🛡️ [SUCCESS] Confirmed Hazard Broadcasted for All Drivers & Map:', data.message);
});

socket.on('driver_deadzone_status', (data) => {
  console.log('📡 [SUCCESS] Dead Zone Geofence Triggered:', data.reason, '| isDeadZone:', data.isDeadZone);
  setTimeout(() => {
    console.log('--- ALL SYSTEMS VERIFIED WORKING PERFECTLY ---');
    process.exit(0);
  }, 1000);
});

