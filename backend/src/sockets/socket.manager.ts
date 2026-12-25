import { Server, Socket } from 'socket.io';
import http from 'http';
import jwt from 'jsonwebtoken';
import { logger } from '../config/logger';
import { TokenPayload } from '../services/auth.service';
import { prisma } from '../database/client';

const ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ||
  'super-secret-access-key-smartdrive-ai-2026';

// ─────────────────────────────────────────────────────────────────────────────
// In-memory store so the system works even without a DB (lite/demo mode)
// ─────────────────────────────────────────────────────────────────────────────
interface LiveDriver {
  id?: string;
  driverId: string;
  name: string;
  driverName?: string;
  organizationId: string;
  latitude: number;
  longitude: number;
  speed: number;
  heading: number;
  status: 'safe' | 'warning' | 'emergency' | 'idle' | 'offline' | 'delivery';
  lastSeen: string;
  isOnline?: boolean;
  safetyScore?: number;
  regionId?: string;
  region?: string;
  accelX?: number;
  accelY?: number;
  accelZ?: number;
  gyroX?: number;
  gyroY?: number;
  gyroZ?: number;
  magX?: number;
  magY?: number;
  magZ?: number;
  vibrationRate?: number;
  orderItems?: string;
  avatar?: string;
  points?: number;
  earnings?: number;
  trips?: number;
  distanceToday?: number;
  harshBrakingCount?: number;
  overspeedCount?: number;
  sharpTurnCount?: number;
  isDeadZone?: boolean;
  phone?: string;
  vehiclePlate?: string;
  alertType?: string;
  sosReason?: string;
  email?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  familyRelationship?: string;
  deliveryFrom?: string;
  deliveryTo?: string;
  destLat?: number;
  destLng?: number;
  [key: string]: any;
}

export interface LivePothole {
  id: string;
  latitude: number;
  longitude: number;
  intensity: number; // 0.0 - 1.0
  vibrationRate?: number;
  driverId?: string;
  driverName?: string;
  roadName?: string;
  regionId?: string;
  detectionCount?: number;
  status?: 'REPORTED' | 'VERIFIED' | 'CONFIRMED';
  hazardType?: 'POTHOLE' | 'SPEED_HUMP' | 'ROAD_DAMAGE' | 'ROAD_DESTRUCTION';
  confirmedByDriver?: boolean;
  timestamp: string;
}

export interface LiveGeofence {
  id: string;
  name: string;
  type: 'school' | 'market' | 'hospital' | 'curve' | 'construction' | 'deadzone' | 'custom';
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  speedLimitKph: number;
  color?: string;
  regionId?: string;
  createdAt: string;
}

export interface LiveTrafficCorridor {
  id: string;
  name: string;
  level: 'CLEAR' | 'MODERATE' | 'HEAVY';
  speedLimit: number;
  currentSpeed: number;
  delayMinutes: number;
  color: string;
  points: [number, number][];
  regionId?: string;
  updatedAt: string;
}

const liveDrivers = new Map<string, LiveDriver>();
const terminatedDriverIds = new Set<string>();
const livePotholes: LivePothole[] = [];

interface AutonomousDemoVehicle {
  id: string;
  name: string;
  vehicle: string;
  plate: string;
  vehicleType: 'scooter' | 'bike' | 'auto' | 'car' | 'truck';
  lat: number;
  lng: number;
  speed: number;
  heading: number;
  stepLat: number;
  stepLng: number;
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  deliveryFrom: string;
  deliveryTo: string;
  orderItems: string;
  destLat: number;
  destLng: number;
  orderAmount: number;
  orderId: string;
  status: 'safe' | 'warning' | 'emergency';
}

const AUTONOMOUS_DEMO_FLEET: AutonomousDemoVehicle[] = [
  {
    id: 'DRV-SCOOT-01',
    name: 'Ananya Rao (Scooter)',
    vehicle: 'Ather 450X Electric',
    plate: 'KA-19-SC-4401',
    vehicleType: 'scooter',
    lat: 12.7780,
    lng: 75.2040,
    speed: 32,
    heading: 45,
    status: 'safe',
    stepLat: 0.00015,
    stepLng: 0.00012,
    minLat: 12.7660, maxLat: 12.7900, minLng: 75.1940, maxLng: 75.2140,
    deliveryFrom: 'Puttur Government Hospital, Main Road',
    deliveryTo: 'Vivekananda Health Diagnostics Lab, Nehru Nagar',
    orderItems: '🏥 Urgent Medical Pathology Specimens & Emergency Rx',
    destLat: 12.7530,
    destLng: 75.1950,
    orderAmount: 180,
    orderId: 'ORD-SCOOT-201'
  },
  {
    id: 'DRV-CAB-04',
    name: 'Mohammed Rafiq (Cab)',
    vehicle: 'Maruti Suzuki Dzire',
    plate: 'KA-19-CB-5541',
    vehicleType: 'car',
    lat: 12.8250,
    lng: 75.2150,
    speed: 52,
    heading: 190,
    status: 'safe',
    stepLat: -0.00015,
    stepLng: 0.00014,
    minLat: 12.8080, maxLat: 12.8400, minLng: 75.2020, maxLng: 75.2300,
    deliveryFrom: 'State Highway Terminal, Uppinangady Cross',
    deliveryTo: 'Puttur Taluk Administrative Complex',
    orderItems: '💼 High-Court Legal Brief & Priority Bank Transit Vault',
    destLat: 12.7680,
    destLng: 75.2040,
    orderAmount: 350,
    orderId: 'ORD-CAB-554'
  },
  {
    id: 'DRV-VAN-05',
    name: 'Suresh Nayak (Van)',
    vehicle: 'Tata Ace EV Mini Truck',
    plate: 'KA-19-VN-9002',
    vehicleType: 'truck',
    lat: 12.7200,
    lng: 75.2250,
    speed: 38,
    heading: 340,
    status: 'safe',
    stepLat: 0.00016,
    stepLng: -0.00012,
    minLat: 12.7050, maxLat: 12.7350, minLng: 75.2100, maxLng: 75.2400,
    deliveryFrom: 'Sampya Agro-Industrial Hub, Kemminje Link',
    deliveryTo: 'Darbe Wholesale Distribution Center',
    orderItems: '🚛 Cold-Chain Agricultural Produce & Organic Dairy (480 kg)',
    destLat: 12.7640,
    destLng: 75.1980,
    orderAmount: 620,
    orderId: 'ORD-VAN-103'
  },
  {
    id: 'DRV-BIKE-02',
    name: 'Karthik Shetty (Bike)',
    vehicle: 'Bajaj Pulsar NS200',
    plate: 'KA-19-BK-8822',
    vehicleType: 'bike',
    lat: 12.7680,
    lng: 75.2650,
    speed: 46,
    heading: 260,
    status: 'safe',
    stepLat: 0.00012,
    stepLng: -0.00018,
    minLat: 12.7550, maxLat: 12.7820, minLng: 75.2480, maxLng: 75.2800,
    deliveryFrom: 'Narimogru Express Hub, Shanthigodu Link',
    deliveryTo: 'Vivekananda College Campus Main Gate Block-A',
    orderItems: '⚡ Express Tech Lab Sensors & Urgent Courier Parcel',
    destLat: 12.7749,
    destLng: 75.2023,
    orderAmount: 140,
    orderId: 'ORD-BIKE-409'
  },
  {
    id: 'DRV-AUTO-03',
    name: 'Ganesh Poojary (Auto)',
    vehicle: 'Bajaj RE 3-Wheeler',
    plate: 'KA-19-AR-1008',
    vehicleType: 'auto',
    lat: 12.7550,
    lng: 75.1450,
    speed: 36,
    heading: 75,
    status: 'safe',
    stepLat: -0.00014,
    stepLng: 0.00016,
    minLat: 12.7420, maxLat: 12.7680, minLng: 75.1320, maxLng: 75.1600,
    deliveryFrom: 'Mudnur Industrial Freight Junction, Kula Cross',
    deliveryTo: 'Puttur Central KSRTC Bus Stand Cargo Depot',
    orderItems: '📦 Industrial Spare Hardware & Electronic Consignments',
    destLat: 12.7620,
    destLng: 75.2080,
    orderAmount: 220,
    orderId: 'ORD-AUTO-920'
  }
];

const liveTrafficCorridors: LiveTrafficCorridor[] = [
  {
    id: 'corridor-main-campus',
    name: 'Main Campus Road (Puttur Sector)',
    level: 'CLEAR',
    speedLimit: 50,
    currentSpeed: 48,
    delayMinutes: 0,
    color: '#10b981',
    points: [
      [12.7749, 75.2023],
      [12.7765, 75.2045],
      [12.7780, 75.2060],
      [12.7810, 75.2120],
    ],
    regionId: 'puttur_taluk',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'corridor-bypass-highway',
    name: 'State Highway Bypass Link',
    level: 'MODERATE',
    speedLimit: 35,
    currentSpeed: 32,
    delayMinutes: 4,
    color: '#f59e0b',
    points: [
      [12.7680, 75.2080],
      [12.7710, 75.2050],
      [12.7749, 75.2023],
      [12.7790, 75.1980],
    ],
    regionId: 'puttur_taluk',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'corridor-market-commercial',
    name: 'Bus Stand & Market Commercial Spine',
    level: 'HEAVY',
    speedLimit: 20,
    currentSpeed: 14,
    delayMinutes: 12,
    color: '#ef4444',
    points: [
      [12.7705, 75.2045],
      [12.7720, 75.2030],
      [12.7735, 75.2020],
      [12.7749, 75.2023],
    ],
    regionId: 'puttur_taluk',
    updatedAt: new Date().toISOString(),
  },
];
const liveGeofences: LiveGeofence[] = [
  // ─── PUTTUR TALUK ──────────────────────────────────────────────────────────
  {
    id: 'geo-school-vcet',
    name: 'Vivekananda College of Engineering & Technology (VCET)',
    type: 'school',
    centerLat: 12.7810,
    centerLng: 75.1849,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'puttur',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-philomena',
    name: 'St. Philomena College & Campus Darbe',
    type: 'school',
    centerLat: 12.7506,
    centerLng: 75.2164,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'puttur',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-vivekananda-degree',
    name: 'Vivekananda Arts, Science & Commerce Degree College',
    type: 'school',
    centerLat: 12.7805,
    centerLng: 75.1869,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'puttur',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-vivekananda-tenkila',
    name: 'Vivekananda English Medium School Tenkila',
    type: 'school',
    centerLat: 12.7578,
    centerLng: 75.1999,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'puttur',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-victor',
    name: "St. Victor's & Mai De Deus School Complex",
    type: 'school',
    centerLat: 12.7606,
    centerLng: 75.2038,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'puttur',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-govt-junior',
    name: 'Government Pre-University College Kombettu',
    type: 'school',
    centerLat: 12.7670,
    centerLng: 75.1995,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'puttur',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-sudana',
    name: 'Sudana Residential School Nehru Nagar',
    type: 'school',
    centerLat: 12.7785,
    centerLng: 75.1880,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'puttur',
    createdAt: new Date().toISOString(),
  },

  // ─── KADABA TALUK ──────────────────────────────────────────────────────────
  {
    id: 'geo-school-kadaba-gvt',
    name: 'Government Pre-University College Kadaba',
    type: 'school',
    centerLat: 12.7415,
    centerLng: 75.4625,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'kadaba',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-kadaba-stanne',
    name: "St. Anne's English Medium School Kadaba",
    type: 'school',
    centerLat: 12.7390,
    centerLng: 75.4660,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'kadaba',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-kadaba-saraswathi',
    name: 'Saraswathi Vidyalaya High School Kadaba',
    type: 'school',
    centerLat: 12.7435,
    centerLng: 75.4675,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'kadaba',
    createdAt: new Date().toISOString(),
  },

  // ─── MANGALURU / MANGALORE ─────────────────────────────────────────────────
  {
    id: 'geo-school-mng-aloysius',
    name: 'St. Aloysius High School & College',
    type: 'school',
    centerLat: 12.8746,
    centerLng: 74.8457,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mangalore',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-mng-canara',
    name: 'Canara High School Urwa Zone',
    type: 'school',
    centerLat: 12.8890,
    centerLng: 74.8360,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mangalore',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-mng-agnes',
    name: 'St. Agnes College Bendore Zone',
    type: 'school',
    centerLat: 12.8778,
    centerLng: 74.8590,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mangalore',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-mng-sharada',
    name: 'Sharada Vidyalaya Kodialbail',
    type: 'school',
    centerLat: 12.8767,
    centerLng: 74.8395,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mangalore',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-mng-sjec',
    name: 'St. Joseph Engineering College Vamanjoor',
    type: 'school',
    centerLat: 12.9125,
    centerLng: 74.9030,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mangalore',
    createdAt: new Date().toISOString(),
  },


  // ─── BANTWAL TALUK ─────────────────────────────────────────────────────────
  {
    id: 'geo-school-btw-svs',
    name: 'SVS High School & College Bantwal',
    type: 'school',
    centerLat: 12.9114,
    centerLng: 75.0414,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bantwal',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-btw-carmel',
    name: 'Carmel Convent High School Modankap',
    type: 'school',
    centerLat: 12.8950,
    centerLng: 75.0380,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bantwal',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-btw-infant',
    name: 'Infant Jesus English Medium School Modankap',
    type: 'school',
    centerLat: 12.8940,
    centerLng: 75.0395,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bantwal',
    createdAt: new Date().toISOString(),
  },

  // ─── BELTHANGADY TALUK ─────────────────────────────────────────────────────
  {
    id: 'geo-school-blt-sdm',
    name: 'SDM College & Multi-Campus Ujire',
    type: 'school',
    centerLat: 12.9883,
    centerLng: 75.3375,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'belthangady',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-blt-stmary',
    name: "St. Mary's High School Belthangady",
    type: 'school',
    centerLat: 12.9835,
    centerLng: 75.2815,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'belthangady',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-blt-gvt',
    name: 'Government PU College & High School Belthangady',
    type: 'school',
    centerLat: 12.9848,
    centerLng: 75.2808,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'belthangady',
    createdAt: new Date().toISOString(),
  },

  // ─── SULLIA TALUK ──────────────────────────────────────────────────────────
  {
    id: 'geo-school-sul-nehru',
    name: 'Nehru Memorial College Kurunjibhag Sullia',
    type: 'school',
    centerLat: 12.5539,
    centerLng: 75.3824,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'sullia',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-sul-kvg',
    name: 'KVG College of Engineering Kurunjibhag',
    type: 'school',
    centerLat: 12.5560,
    centerLng: 75.3840,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'sullia',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-sul-stjoseph',
    name: "St. Joseph's Higher Primary School Sullia",
    type: 'school',
    centerLat: 12.5580,
    centerLng: 75.3890,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'sullia',
    createdAt: new Date().toISOString(),
  },

  // ─── UDUPI / MANIPAL ───────────────────────────────────────────────────────
  {
    id: 'geo-school-udp-mahe',
    name: 'MAHE Manipal University / KMC Campus',
    type: 'school',
    centerLat: 13.3537,
    centerLng: 74.7891,
    radiusMeters: 300,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'udupi',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-udp-mgm',
    name: 'MGM College & PU Campus Indrali Udupi',
    type: 'school',
    centerLat: 13.3471,
    centerLng: 74.7661,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'udupi',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-udp-christian',
    name: 'Christian High School Mission Compound Udupi',
    type: 'school',
    centerLat: 13.3306,
    centerLng: 74.7491,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'udupi',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-udp-cecily',
    name: "St. Cecily's High School Ajjarakad Udupi",
    type: 'school',
    centerLat: 13.3385,
    centerLng: 74.7485,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'udupi',
    createdAt: new Date().toISOString(),
  },

  // ─── BENGALURU NORTH ───────────────────────────────────────────────────────
  {
    id: 'geo-school-blrn-manyata',
    name: 'Manyata Tech Park Academy / Sindhi High School',
    type: 'school',
    centerLat: 13.0483,
    centerLng: 77.6211,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_north',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-blrn-presidency',
    name: 'Presidency College Kempapura Hebbal',
    type: 'school',
    centerLat: 13.0506,
    centerLng: 77.5980,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_north',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-blrn-dps',
    name: 'Delhi Public School Bangalore North',
    type: 'school',
    centerLat: 13.1174,
    centerLng: 77.6433,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_north',
    createdAt: new Date().toISOString(),
  },

  // ─── BENGALURU SOUTH ───────────────────────────────────────────────────────
  {
    id: 'geo-school-blrs-bishop',
    name: "Bishop Cotton Boys' School St. Mark's Rd",
    type: 'school',
    centerLat: 12.9684,
    centerLng: 77.5992,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_south',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-blrs-baldwin',
    name: 'Baldwin Boys High School Richmond Town',
    type: 'school',
    centerLat: 12.9624,
    centerLng: 77.6062,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_south',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-blrs-nps',
    name: 'National Public School Jayanagar 4th Block',
    type: 'school',
    centerLat: 12.9286,
    centerLng: 77.5880,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_south',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-blrs-stjoseph',
    name: "St. Joseph's Boys' High School Museum Rd",
    type: 'school',
    centerLat: 12.9717,
    centerLng: 77.6035,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_south',
    createdAt: new Date().toISOString(),
  },

  // ─── BENGALURU EAST ────────────────────────────────────────────────────────
  {
    id: 'geo-school-blre-tisb',
    name: 'The International School Bangalore Sarjapur',
    type: 'school',
    centerLat: 12.8934,
    centerLng: 77.7552,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_east',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-blre-ryan',
    name: 'Ryan International School Kundalahalli',
    type: 'school',
    centerLat: 12.9648,
    centerLng: 77.7241,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_east',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-blre-vydehi',
    name: 'Vydehi Institute of Medical Sciences Whitefield',
    type: 'school',
    centerLat: 12.9765,
    centerLng: 77.7305,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'bengaluru_east',
    createdAt: new Date().toISOString(),
  },

  // ─── MYSURU ────────────────────────────────────────────────────────────────
  {
    id: 'geo-school-mys-rie',
    name: 'Demonstration School RIE (NCERT) Manasagangothri',
    type: 'school',
    centerLat: 12.3105,
    centerLng: 76.6120,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mysuru',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-mys-philomena',
    name: "St. Philomena's College Bannimantap",
    type: 'school',
    centerLat: 12.3364,
    centerLng: 76.6567,
    radiusMeters: 280,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mysuru',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-mys-mari',
    name: "Marimallappa's High School Ramavilas Road",
    type: 'school',
    centerLat: 12.3045,
    centerLng: 76.6455,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mysuru',
    createdAt: new Date().toISOString(),
  },

  // ─── MUMBAI SUBURBAN ───────────────────────────────────────────────────────
  {
    id: 'geo-school-mum-dais',
    name: 'Dhirubhai Ambani International School BKC',
    type: 'school',
    centerLat: 19.0665,
    centerLng: 72.8709,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mumbai_suburban',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-mum-asb',
    name: 'American School of Bombay BKC',
    type: 'school',
    centerLat: 19.0677,
    centerLng: 72.8707,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mumbai_suburban',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-mum-stanislaus',
    name: 'St. Stanislaus High School Bandra West',
    type: 'school',
    centerLat: 19.0543,
    centerLng: 72.8297,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'mumbai_suburban',
    createdAt: new Date().toISOString(),
  },

  // ─── PUNE CITY ─────────────────────────────────────────────────────────────
  {
    id: 'geo-school-pun-symbiosis',
    name: 'Symbiosis International School Viman Nagar',
    type: 'school',
    centerLat: 18.5620,
    centerLng: 73.9140,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'pune_city',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-pun-stvincent',
    name: "St. Vincent's High School Camp",
    type: 'school',
    centerLat: 18.5140,
    centerLng: 73.8790,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'pune_city',
    createdAt: new Date().toISOString(),
  },

  // ─── NEW DELHI ─────────────────────────────────────────────────────────────
  {
    id: 'geo-school-del-modern',
    name: 'Modern School Barakhamba Road',
    type: 'school',
    centerLat: 28.6278,
    centerLng: 77.2285,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'new_delhi',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-del-dps',
    name: 'Delhi Public School R.K. Puram',
    type: 'school',
    centerLat: 28.5675,
    centerLng: 77.1785,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'new_delhi',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-del-springdales',
    name: 'Springdales School Pusa Road',
    type: 'school',
    centerLat: 28.6435,
    centerLng: 77.1855,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'new_delhi',
    createdAt: new Date().toISOString(),
  },

  // ─── CHENNAI ───────────────────────────────────────────────────────────────
  {
    id: 'geo-school-che-donbosco',
    name: 'Don Bosco Matriculation High School Egmore',
    type: 'school',
    centerLat: 13.0780,
    centerLng: 80.2580,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'chennai',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-che-dav',
    name: 'DAV Boys Senior Secondary Gopalapuram',
    type: 'school',
    centerLat: 13.0530,
    centerLng: 80.2540,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'chennai',
    createdAt: new Date().toISOString(),
  },

  // ─── HYDERABAD ─────────────────────────────────────────────────────────────
  {
    id: 'geo-school-hyd-oakridge',
    name: 'Oakridge International School Gachibowli',
    type: 'school',
    centerLat: 17.4320,
    centerLng: 78.3480,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'hyderabad',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-hyd-hps',
    name: 'The Hyderabad Public School Begumpet',
    type: 'school',
    centerLat: 17.4410,
    centerLng: 78.4680,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'hyderabad',
    createdAt: new Date().toISOString(),
  },

  // ─── KOLKATA ───────────────────────────────────────────────────────────────
  {
    id: 'geo-school-kol-xavier',
    name: "St. Xavier's Collegiate School Park St",
    type: 'school',
    centerLat: 22.5490,
    centerLng: 88.3580,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'kolkata',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-kol-lamartiniere',
    name: 'La Martiniere for Boys Rawdon St',
    type: 'school',
    centerLat: 22.5420,
    centerLng: 88.3590,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'kolkata',
    createdAt: new Date().toISOString(),
  },

  // ─── NORTH GOA (PANAJI) ────────────────────────────────────────────────────
  {
    id: 'geo-school-goa-sharada',
    name: 'Sharada Mandir School Miramar',
    type: 'school',
    centerLat: 15.4830,
    centerLng: 73.8120,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'panaji_north_goa',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'geo-school-goa-donbosco',
    name: 'Don Bosco High School Panaji',
    type: 'school',
    centerLat: 15.4960,
    centerLng: 73.8290,
    radiusMeters: 250,
    speedLimitKph: 25,
    color: '#10b981',
    regionId: 'panaji_north_goa',
    createdAt: new Date().toISOString(),
  },
];

export function computeHaversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export class SocketManager {
  public io: Server | null = null;
  private userSockets: Map<string, string[]> = new Map();

  initialize(server: http.Server) {
    this.io = new Server(server, {
      cors: {
        origin: '*',
        methods: ['GET', 'POST'],
      },
      pingTimeout: 30000,
      pingInterval: 10000,
      allowEIO3: true, // Enable compatibility with older Socket.IO clients (like Flutter socket_io_client 1.x/2.x)
    });

    // Initialize autonomous demo fleet into liveDrivers immediately
    AUTONOMOUS_DEMO_FLEET.forEach((v) => {
      const activeOrder = {
        id: v.orderId,
        orderId: v.orderId,
        items: v.orderItems,
        from: v.deliveryFrom,
        to: v.deliveryTo,
        amount: v.orderAmount,
        destLat: v.destLat,
        destLng: v.destLng,
        status: 'IN_TRANSIT',
      };
      liveDrivers.set(v.id, {
        id: v.id,
        driverId: v.id,
        userId: v.id,
        name: v.name,
        driverName: v.name,
        organizationId: 'demo-org',
        latitude: v.lat,
        longitude: v.lng,
        speed: v.speed,
        heading: v.heading,
        status: v.status || 'safe',
        lastSeen: new Date().toISOString(),
        isOnline: true,
        safetyScore: 98,
        regionId: 'puttur_taluk',
        region: 'Puttur Taluk',
        vehicleType: v.vehicleType,
        appliedVehicle: v.vehicleType,
        vehiclePlate: v.plate,
        vehicleId: v.plate,
        vehicleModel: v.vehicle,
        phone: '+91 98765 43210',
        email: `${v.id.toLowerCase()}@smartdrive.ai`,
        deliveryFrom: v.deliveryFrom,
        deliveryTo: v.deliveryTo,
        orderItems: v.orderItems,
        destLat: v.destLat,
        destLng: v.destLng,
        orderAmount: v.orderAmount,
        orderId: v.orderId,
        activeOrder,
        isAutonomous: true,
      });
    });

    // ── Continuous 5-Vehicle Autonomous Fleet Movement Engine (Every 1.2s) ──
    setInterval(() => {
      if (!this.io) return;
      AUTONOMOUS_DEMO_FLEET.forEach((v) => {
        const existing = liveDrivers.get(v.id);

        // If driver has an active emergency (5.2G crash / SOS), DO NOT move or overwrite status!
        if (existing?.status === 'emergency') {
          return;
        }

        // If driver is currently inside a simulated dead zone or marked offline, DO NOT emit online updates!
        if ((existing as any)?.isDeadZone === true || existing?.status === 'offline') {
          return;
        }

        // Advance coordinate position
        v.lat += v.stepLat;
        v.lng += v.stepLng;

        // Bounce back if hitting sector bounds and adjust heading smoothly
        if (v.lat > v.maxLat || v.lat < v.minLat) {
          v.stepLat = -v.stepLat;
          v.heading = (v.heading + 180) % 360;
        }
        if (v.lng > v.maxLng || v.lng < v.minLng) {
          v.stepLng = -v.stepLng;
          v.heading = (v.heading + 90) % 360;
        }

        // Slight speed oscillation for realistic telemetry (unless manual speed override is active)
        let currentSpeed = (existing as any)?.manualSpeed !== undefined ? (existing as any).manualSpeed : v.speed;
        if ((existing as any)?.manualSpeed === undefined && currentSpeed > 0) {
          const speedJitter = Math.floor(Math.random() * 5) - 2;
          currentSpeed = Math.max(22, Math.min(65, v.speed + speedJitter));
        }

        // Active Order: preserve existing activeOrder if user modified it (e.g. cancelled, delivered, or reassigned)
        let activeOrder = (existing as any)?.activeOrder;
        if (activeOrder === undefined) {
          activeOrder = {
            id: v.orderId,
            orderId: v.orderId,
            items: v.orderItems,
            from: v.deliveryFrom,
            to: v.deliveryTo,
            amount: v.orderAmount,
            destLat: v.destLat,
            destLng: v.destLng,
            status: 'IN_TRANSIT',
          };
        }

        const destLat = existing?.destLat !== undefined ? existing.destLat : (activeOrder ? activeOrder.destLat : undefined);
        const destLng = existing?.destLng !== undefined ? existing.destLng : (activeOrder ? activeOrder.destLng : undefined);
        const status = existing?.status || v.status || 'safe';
        const safetyScore = existing?.safetyScore !== undefined ? existing.safetyScore : 98;

        const payload: LiveDriver = {
          id: v.id,
          driverId: v.id,
          userId: v.id,
          name: v.name,
          driverName: v.name,
          organizationId: 'demo-org',
          latitude: v.lat,
          longitude: v.lng,
          speed: currentSpeed,
          heading: v.heading,
          status: status,
          lastSeen: new Date().toISOString(),
          isOnline: true,
          safetyScore: safetyScore,
          regionId: 'puttur_taluk',
          region: 'Puttur Taluk',
          vehicleType: v.vehicleType,
          appliedVehicle: v.vehicleType,
          vehiclePlate: v.plate,
          vehicleId: v.plate,
          vehicleModel: v.vehicle,
          phone: '+91 98765 43210',
          email: `${v.id.toLowerCase()}@smartdrive.ai`,
          deliveryFrom: existing?.deliveryFrom || (activeOrder ? activeOrder.from : v.deliveryFrom),
          deliveryTo: existing?.deliveryTo || (activeOrder ? activeOrder.to : v.deliveryTo),
          orderItems: existing?.orderItems || (activeOrder ? activeOrder.items : v.orderItems),
          destLat: destLat,
          destLng: destLng,
          orderAmount: existing?.orderAmount || (activeOrder ? activeOrder.amount : v.orderAmount),
          orderId: existing?.orderId || (activeOrder ? activeOrder.id : v.orderId),
          activeOrder,
          isAutonomous: true,
        };

        liveDrivers.set(v.id, payload);

        this.io?.to('dashboards').emit('driver_location_update', payload);
        this.io?.emit('driver_location_update', payload);
      });
    }, 1200);

    // ── Cooperative V2V Proximity Engine & Same-Direction Fleet Radar (Every 3s) ──
    const v2vCooldowns = new Map<string, number>();

    setInterval(() => {
      if (!this.io) return;
      const activeDrivers = Array.from(liveDrivers.values()).filter(d =>
        d.isOnline &&
        d.status !== 'offline' &&
        d.driverId !== 'agent-x' &&
        d.driverId !== 'mobile-driver'
      );

      // Track same-direction groupings per driver
      const sameDirectionMap = new Map<string, any[]>();
      activeDrivers.forEach(d => {
        sameDirectionMap.set(d.id || d.driverId, []);
      });

      if (activeDrivers.length >= 2) {
        const now = Date.now();

        for (let i = 0; i < activeDrivers.length; i++) {
          for (let j = i + 1; j < activeDrivers.length; j++) {
            const d1 = activeDrivers[i];
            const d2 = activeDrivers[j];

            const id1 = d1.id || d1.driverId;
            const id2 = d2.id || d2.driverId;

            // Skip if same vehicle / driver / phantom
            if (id1 === id2 || (d1.name && d2.name && d1.name.toLowerCase().trim() === d2.name.toLowerCase().trim())) {
              continue;
            }
            if (id1 === 'agent-x' || id2 === 'agent-x' || id1 === 'mobile-driver' || id2 === 'mobile-driver') {
              continue;
            }

            const distKm = Math.sqrt(
              Math.pow((d1.latitude - d2.latitude) * 111, 2) +
              Math.pow((d1.longitude - d2.longitude) * 111 * Math.cos(d1.latitude * Math.PI / 180), 2)
            );
            const distMeters = Math.round(distKm * 1000);

            // Calculate heading difference
            const h1 = d1.heading ?? 0;
            const h2 = d2.heading ?? 0;
            const headingDiff = Math.abs(h1 - h2) % 360;
            const isSameDirection = (headingDiff <= 45 || headingDiff >= 315);

            // Compute forward bearing from d1 to d2 to determine who is ahead
            const dLon = (d2.longitude - d1.longitude) * Math.PI / 180;
            const lat1Rad = d1.latitude * Math.PI / 180;
            const lat2Rad = d2.latitude * Math.PI / 180;
            const y = Math.sin(dLon) * Math.cos(lat2Rad);
            const x = Math.cos(lat1Rad) * Math.sin(lat2Rad) - Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLon);
            const bearingToD2 = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
            const angleDiff = Math.abs(h1 - bearingToD2) % 360;
            const isD2Ahead = angleDiff <= 65 || angleDiff >= 295;

            // If same direction (within 5 km corridor), register into same-direction radar
            if (isSameDirection && distKm <= 5.0) {
              sameDirectionMap.get(id1)?.push({
                driverId: id2,
                driverName: d2.name,
                vehiclePlate: (d2 as any).vehiclePlate || 'KA-19-PT-2026',
                speed: d2.speed,
                heading: d2.heading,
                distanceMeters: distMeters,
                isAhead: isD2Ahead,
                relativePosition: isD2Ahead ? 'AHEAD' : 'BEHIND',
              });

              sameDirectionMap.get(id2)?.push({
                driverId: id1,
                driverName: d1.name,
                vehiclePlate: (d1 as any).vehiclePlate || 'KA-19-PT-2026',
                speed: d1.speed,
                heading: d1.heading,
                distanceMeters: distMeters,
                isAhead: !isD2Ahead,
                relativePosition: !isD2Ahead ? 'AHEAD' : 'BEHIND',
              });
            }

            // Trigger close proximity alert when within 500 meters (0.50 km)
            if (distKm <= 0.50) {
              const pairKey = [id1, id2].sort().join(':');
              if (!v2vCooldowns.has(pairKey) || (now - v2vCooldowns.get(pairKey)!) >= 30000) {
                v2vCooldowns.set(pairKey, now);

                let msgForD1 = '';
                let msgForD2 = '';

                if (isSameDirection) {
                  if (isD2Ahead) {
                    msgForD1 = `Fleet Alert: Driver ${d2.name} is ${distMeters}m ahead moving in the same direction (${Math.round(d2.speed)} km/h). Maintain safe distance.`;
                    msgForD2 = `Fleet Notice: Driver ${d1.name} is ${distMeters}m behind you in the same corridor (${Math.round(d1.speed)} km/h).`;
                  } else {
                    msgForD1 = `Fleet Notice: Driver ${d2.name} is ${distMeters}m behind you in the same corridor (${Math.round(d2.speed)} km/h).`;
                    msgForD2 = `Fleet Alert: Driver ${d1.name} is ${distMeters}m ahead moving in the same direction (${Math.round(d1.speed)} km/h). Maintain safe distance.`;
                  }
                } else {
                  msgForD1 = `Caution: Approaching oncoming fleet vehicle (${d2.name}) within ${distMeters}m!`;
                  msgForD2 = `Caution: Approaching oncoming fleet vehicle (${d1.name}) within ${distMeters}m!`;
                }

                const proximityPayload = {
                  v2vActive: true,
                  distanceMeters: distMeters,
                  isSameDirection,
                  driver1: { id: id1, name: d1.name, lat: d1.latitude, lng: d1.longitude, speed: d1.speed, heading: d1.heading, isAhead: !isD2Ahead },
                  driver2: { id: id2, name: d2.name, lat: d2.latitude, lng: d2.longitude, speed: d2.speed, heading: d2.heading, isAhead: isD2Ahead },
                  timestamp: new Date().toISOString(),
                };

                // Send tailored directional messages to each driver
                this.io.to(`user:${id1}`).to(`user:${d1.driverId}`).emit('v2v_proximity_message', {
                  ...proximityPayload,
                  otherDriverName: d2.name,
                  otherDriverId: id2,
                  otherDriverSpeed: d2.speed,
                  distanceMeters: distMeters,
                  isAhead: isD2Ahead,
                  isSameDirection,
                  message: msgForD1,
                });

                this.io.to(`user:${id2}`).to(`user:${d2.driverId}`).emit('v2v_proximity_message', {
                  ...proximityPayload,
                  otherDriverName: d1.name,
                  otherDriverId: id1,
                  otherDriverSpeed: d1.speed,
                  distanceMeters: distMeters,
                  isAhead: !isD2Ahead,
                  isSameDirection,
                  message: msgForD2,
                });

                // Also maintain legacy blind_curve_warning event for full backward compatibility
                this.io.to(`user:${id1}`).to(`user:${d1.driverId}`).emit('blind_curve_warning', {
                  ...proximityPayload,
                  oncomingDriver: d2.name,
                  otherDriverName: d2.name,
                  message: msgForD1,
                });
                this.io.to(`user:${id2}`).to(`user:${d2.driverId}`).emit('blind_curve_warning', {
                  ...proximityPayload,
                  oncomingDriver: d1.name,
                  otherDriverName: d1.name,
                  message: msgForD2,
                });

                // Broadcast V2V cooperative vector ray to admin dashboards
                this.io.to('dashboards').emit('v2v_proximity_alert', {
                  ...proximityPayload,
                  message: isSameDirection
                    ? `Fleet convoy proximity (${distMeters}m): ${d1.name} and ${d2.name} in same corridor.`
                    : `Fleet proximity alert (${distMeters}m): ${d1.name} and ${d2.name} converging.`,
                });
              }
            }
          }
        }
      }

      // Broadcast same-direction convoy list to each driver and admin dashboard
      sameDirectionMap.forEach((convoyList, driverId) => {
        this.io?.to(`user:${driverId}`).emit('same_direction_drivers', convoyList);
      });

      // Also gather all active convoy pairs for the dashboard
      const allSameDirectionPairs: any[] = [];
      sameDirectionMap.forEach((list, drvId) => {
        if (list.length > 0) {
          allSameDirectionPairs.push({
            driverId: drvId,
            driverName: liveDrivers.get(drvId)?.name || drvId,
            sameDirectionCount: list.length,
            convoy: list,
          });
        }
      });
      this.io?.to('dashboards').emit('fleet_same_direction_summary', allSameDirectionPairs);
    }, 3000);

    // Periodic watchdog: mark inactive drivers (>25s) as offline and broadcast snapshot
    setInterval(() => {
      if (!this.io) return;
      const now = Date.now();
      let changed = false;
      for (const [id, d] of liveDrivers.entries()) {
        if ((d as any).isAutonomous || id.startsWith('DRV-')) continue;
        if (!d.isOnline && d.status === 'offline') continue;
        const elapsedMs = now - new Date(d.lastSeen).getTime();
        if (elapsedMs > 25000) {
          d.isOnline = false;
          d.status = 'offline';
          d.speed = 0;
          changed = true;
          this.io.to('dashboards').emit('driver_location_update', {
            driverId: d.driverId || id,
            driverName: d.name || d.driverName,
            status: 'offline',
            isOnline: false,
            speed: 0,
            timestamp: new Date().toISOString(),
          });
        }
      }
      if (changed) {
        this.io.to('dashboards').emit('live_snapshot', this.getLiveDrivers());
      }
    }, 10000);

    // ── JWT Auth middleware ───────────────────────────────────────────────────
    this.io.use((socket: Socket, next) => {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.split(' ')[1];

      // Allow unauthenticated dashboard & mobile connections with custom id
      if (!token) {
        const customId = socket.handshake.auth?.userId || socket.handshake.auth?.driverId;
        socket.data.user = {
          userId: socket.handshake.auth?.role === 'dashboard' ? 'dashboard' : (customId || 'mobile-driver'),
          role: socket.handshake.auth?.role === 'dashboard' ? 'ADMIN' : 'DRIVER',
          organizationId: 'demo-org',
        };
        return next();
      }

      try {
        const decoded = jwt.verify(token, ACCESS_SECRET) as TokenPayload;
        socket.data.user = decoded;
        next();
      } catch (err) {
        try {
          const demo = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64').toString());
          if (demo?.userId && demo?.role) {
            socket.data.user = demo;
            return next();
          }
        } catch (_) { }

        // Fallback for demo: accept driver connection gracefully
        socket.data.user = {
          userId: 'mobile-driver',
          role: 'DRIVER',
          organizationId: 'demo-org',
        };
        next();
      }
    });

    this.io.on('connection', async (socket: Socket) => {
      const user = socket.data.user as TokenPayload;
      const { userId, organizationId, role } = user;

      logger.info(
        `Socket connected: User ${userId} (Role: ${role}) → Socket ${socket.id}`
      );

      // Track all socket IDs for this user
      const currentSockets = this.userSockets.get(userId) || [];
      this.userSockets.set(userId, [...currentSockets, socket.id]);

      // Join personal room + org room
      socket.join(`user:${userId}`);
      if (socket.handshake.auth?.userId) {
        socket.join(`user:${socket.handshake.auth.userId}`);
      }
      if (socket.handshake.auth?.driverId) {
        socket.join(`user:${socket.handshake.auth.driverId}`);
      }
      if (organizationId) {
        socket.join(`org:${organizationId}`);
      }
      // All admin/dashboard connections also join a shared 'dashboards' room
      // so they receive updates from drivers of ANY organisation (demo mode)
      const isAdmin = role === 'SUPER_ADMIN' || role === 'FLEET_ADMIN' || role === 'FLEET_MANAGER' || (role as any) === 'ADMIN';
      if (isAdmin || socket.handshake.auth?.role === 'dashboard') {
        socket.join('dashboards');
      }

      // ── Dashboard: on connect, send current live driver & potholes snapshot ─────────
      if (isAdmin || socket.handshake.auth?.role === 'dashboard') {
        // Send cleaned, deduplicated live drivers snapshot
        let snapshot = this.getLiveDrivers();
        if (snapshot.length === 0) {
          await this.syncFleetDriversFromDatabase();
          snapshot = this.getLiveDrivers();
        }
        socket.emit('live_snapshot', snapshot);
        socket.emit('potholes_snapshot', livePotholes);
        socket.emit('geofences_sync', liveGeofences);
        socket.emit('traffic_snapshot', liveTrafficCorridors);
        logger.debug(`Sent snapshot of ${snapshot.length} live drivers, ${livePotholes.length} road hazards, ${liveGeofences.length} geofences, and ${liveTrafficCorridors.length} traffic corridors to dashboard`);
      } else {
        // Driver connection: send road hazard snapshot, active geofences, and live traffic
        socket.emit('potholes_snapshot', livePotholes);
        socket.emit('geofences_sync', liveGeofences);
        socket.emit('traffic_snapshot', liveTrafficCorridors);
      }

      // ── DRIVER: GPS telemetry stream ──────────────────────────────────────
      socket.on(
        'gps_update',
        async (data: {
          tripId?: string;
          driverName?: string;
          deliveryFrom?: string;
          deliveryTo?: string;
          orderItems?: string;
          latitude: number;
          longitude: number;
          speed: number;
          heading: number;
          altitude?: number;
          timestamp?: string;
        }) => {
          if (data.latitude === undefined || data.longitude === undefined) {
            socket.emit('gps_error', { message: 'Invalid coordinate values' });
            return;
          }

          const incomingName = String(data.driverName || '').toLowerCase();
          const incomingId = String((data as any).driverId || '').toLowerCase();
          if (incomingName.includes('unassigned') || incomingId.includes('unassigned')) {
            return;
          }

          // Determine effective user ID (allow override for demo/offline drivers)
          let effectiveUserId = (userId === 'mobile-driver' && (data as any).driverId)
            ? (data as any).driverId
            : ((data as any).driverId || userId);

          // If effectiveUserId is mobile-driver or agent-x, assign a valid live driver ID so it's not discarded
          if (!effectiveUserId || effectiveUserId === 'agent-x' || effectiveUserId === 'mobile-driver') {
            if ((data as any).driverName && !(data as any).driverName.toLowerCase().includes('unassigned')) {
              effectiveUserId = `DRV-${(data as any).driverName.replace(/[^a-zA-Z0-9]/g, '-').toUpperCase()}`;
            } else {
              return;
            }
          }

          const effCheck = String(effectiveUserId || '').toLowerCase().trim();
          const nameCheck = String((data as any).driverName || '').toLowerCase().trim();
          if (
            (effCheck && terminatedDriverIds.has(effCheck)) ||
            (nameCheck && terminatedDriverIds.has(nameCheck))
          ) {
            socket.emit('driver_account_terminated', {
              driverId: effectiveUserId,
              reason: 'Account has been deactivated and permanently deleted from fleet registry by Admin.'
            });
            return;
          }

          // Store it back in socket data for future reference (like disconnect)
          if (userId === 'mobile-driver' && (data as any).driverId) {
            const newId = (data as any).driverId;
            if (socket.data.user.userId !== newId) {
              logger.info(`Mapping socket ${socket.id} from mobile-driver to specific ID: ${newId}`);
              socket.leave(`user:mobile-driver`);
              socket.leave(`user:agent-x`);
              socket.join(`user:${newId}`);
              socket.data.user.userId = newId;
            }
          }

          if ((data as any).driverId) {
            socket.join(`user:${(data as any).driverId}`);
          }
          if ((data as any).driverName) {
            socket.join(`user:${(data as any).driverName}`);
          }
          if (effectiveUserId) {
            socket.join(`user:${effectiveUserId}`);
          }

          // Determine driver status based on incoming status or speed, clearing emergency if safe
          const isExplicitOffline = (data as any).status === 'offline' || (data as any).isOnline === false;
          const existing = liveDrivers.get(effectiveUserId);
          if ((data as any).status === 'safe' && existing) {
            existing.status = 'safe';
          }
          let status: LiveDriver['status'];
          if (isExplicitOffline) {
            status = 'offline';
          } else if ((data as any).status === 'safe') {
            status = 'safe';
          } else {
            status = (existing?.status === 'emergency') ? 'emergency' : 'safe';
          }

          if (status !== 'emergency' && status !== 'offline') {
            if (data.speed < 1.0) status = 'idle';
            else if (data.speed > 80) status = 'warning';
          }

          const driverName = data.driverName ?? user.email ?? effectiveUserId;

          // CLEANUP DUPLICATES: Purge any different-cased or old duplicate keys for this same driver
          const lowerId = effectiveUserId.toLowerCase();
          const cleanDriverName = driverName.toLowerCase().trim();
          for (const [key, existingDriver] of liveDrivers.entries()) {
            if (key !== effectiveUserId) {
              const existingName = (existingDriver.driverName || existingDriver.name || '').toLowerCase().trim();
              if (key.toLowerCase() === lowerId || (cleanDriverName && existingName === cleanDriverName)) {
                liveDrivers.delete(key);
                this.io?.to('dashboards').emit('driver_removed', { driverId: key });
              }
            }
          }
          // Determine if driver is inside an active cellular dead zone geofence
          let isInsideDeadZoneGeo = false;
          for (const geo of liveGeofences) {
            if (geo.type === 'deadzone') {
              const dLat = (data.latitude - geo.centerLat) * 111000;
              const dLng = (data.longitude - geo.centerLng) * 111000 * Math.cos(geo.centerLat * Math.PI / 180);
              const dist = Math.sqrt(dLat * dLat + dLng * dLng);
              if (dist <= geo.radiusMeters) {
                isInsideDeadZoneGeo = true;
                break;
              }
            }
          }
          const isDeadZone = isInsideDeadZoneGeo || (data as any).isDeadZone || (existing as any)?.isDeadZone || false;

          const locationPayload = {
            driverId: effectiveUserId,
            driverName: driverName,
            name: driverName,
            organizationId: organizationId ?? 'demo-org',
            latitude: data.latitude,
            longitude: data.longitude,
            speed: data.speed,
            heading: data.heading ?? 0,
            status,
            safetyScore: (data as any).safetyScore ?? 100,
            vehicleType: (data as any).vehicleType || existing?.vehicleType || (socket.data.user as any)?.vehicleType || 'scooter',
            appliedVehicle: (data as any).appliedVehicle || (data as any).vehicleType || existing?.appliedVehicle || 'scooter',
            vehiclePlate: (data as any).vehiclePlate || (data as any).vehiclePlateNumber || existing?.vehiclePlate || (socket.data.user as any)?.vehiclePlate || 'KA-19-E-2026',
            vehicleModel: (data as any).vehicleModel || (data as any).vehicleName || existing?.vehicleModel || '',
            regionId: (data as any).regionId || (data as any).region || (socket.data.user as any)?.zone || existing?.regionId || 'puttur_taluk',
            region: (data as any).region || (data as any).regionId || (socket.data.user as any)?.zone || existing?.region || 'puttur_taluk',
            isDeadZone,
            accelX: (data as any).accelX,
            accelY: (data as any).accelY,
            accelZ: (data as any).accelZ,
            gyroX: (data as any).gyroX,
            gyroY: (data as any).gyroY,
            gyroZ: (data as any).gyroZ,
            magX: (data as any).magX,
            magY: (data as any).magY,
            magZ: (data as any).magZ,
            vibrationRate: (data as any).vibrationRate,
            deliveryFrom: data.deliveryFrom,
            deliveryTo: data.deliveryTo,
            orderItems: data.orderItems,
            destLat: (data as any).destLat,
            destLng: (data as any).destLng,
            orderAmount: (data as any).orderAmount,
            orderId: (data as any).orderId,
            activeOrder: (data as any).activeOrder || (data.orderItems ? {
              id: (data as any).orderId || 'ORD-LIVE',
              items: data.orderItems,
              from: data.deliveryFrom,
              to: data.deliveryTo,
              amount: (data as any).orderAmount || 150,
              destLat: (data as any).destLat,
              destLng: (data as any).destLng,
              status: 'IN_TRANSIT',
            } : existing?.activeOrder),
            points: (data as any).points ?? existing?.points ?? 0,
            earnings: (data as any).earnings ?? existing?.earnings ?? 0,
            trips: (data as any).trips ?? existing?.trips ?? 0,
            distanceToday: (data as any).distanceToday ?? existing?.distanceToday ?? 0,
            harshBrakingCount: (data as any).harshBrakingCount ?? existing?.harshBrakingCount ?? 0,
            overspeedCount: (data as any).overspeedCount ?? existing?.overspeedCount ?? 0,
            sharpTurnCount: (data as any).sharpTurnCount ?? existing?.sharpTurnCount ?? 0,
            email: (data as any).email || user?.email || existing?.email || '',
            phone: (data as any).phone || (data as any).phoneNumber || (user as any)?.phoneNumber || existing?.phone || '',
            emergencyContactName: (data as any).emergencyContactName || existing?.emergencyContactName || '',
            emergencyContactPhone: (data as any).emergencyContactPhone || existing?.emergencyContactPhone || '',
            familyRelationship: (data as any).familyRelationship || existing?.familyRelationship || 'Parent / Guardian',
            timestamp: data.timestamp ?? new Date().toISOString(),
          };

          // If driver just entered a deadzone geofence, trigger alert
          if (isInsideDeadZoneGeo && !(existing as any)?.isDeadZone) {
            logger.info(`📡 Driver ${effectiveUserId} ENTERED Dead Zone geofence! Auto-activating dead zone mode.`);
            this.io?.to('dashboards').emit('driver_deadzone_status', {
              driverId: effectiveUserId,
              driverName,
              isDeadZone: true,
              reason: 'Entered Cellular Dead Zone / Ghat Blackout Geofence',
              timestamp: new Date().toISOString(),
            });
            socket.emit('driver_deadzone_status', {
              driverId: effectiveUserId,
              isDeadZone: true,
              reason: 'Entered Cellular Dead Zone / Ghat Blackout Geofence',
            });
          }

          // If explicitly offline, mark offline and broadcast to dashboards
          if (isExplicitOffline) {
            const offlinePayload = {
              ...locationPayload,
              isOnline: false,
              status: 'offline' as const,
              speed: 0,
              lastSeen: locationPayload.timestamp,
            };
            liveDrivers.set(effectiveUserId, offlinePayload);

            const lowerId = effectiveUserId.toLowerCase();
            const cleanDriverName = driverName.toLowerCase().trim();
            for (const [key, d] of liveDrivers.entries()) {
              const dUserId = (d.userId || '').toLowerCase().trim();
              const dDriverId = (d.driverId || d.id || '').toLowerCase().trim();
              const dName = (d.name || d.driverName || '').toLowerCase().trim();
              if (
                key === effectiveUserId ||
                key.toLowerCase() === lowerId ||
                (dUserId && dUserId === lowerId) ||
                (dDriverId && dDriverId === lowerId) ||
                (cleanDriverName && dName === cleanDriverName)
              ) {
                d.isOnline = false;
                d.status = 'offline';
                d.speed = 0;
                liveDrivers.set(key, d);
              }
            }

            this.io?.to('dashboards').emit('driver_location_update', offlinePayload);
            this.io?.emit('driver_location_update', offlinePayload);
            this.io?.to('dashboards').emit('driver_offline', { driverId: effectiveUserId, driverName });
            this.io?.to('dashboards').emit('live_snapshot', this.getLiveDrivers());
            return;
          }

          // Update in-memory driver state
          liveDrivers.set(effectiveUserId, {
            ...locationPayload,
            isOnline: true,
            lastSeen: locationPayload.timestamp,
          });

          // Broadcast driver_online to org room AND to all dashboard connections
          const wasOffline = !existing || !existing.isOnline;
          if (wasOffline) {
            const onlinePayload = {
              driverId: effectiveUserId,
              driverName: driverName,
              latitude: locationPayload.latitude,
              longitude: locationPayload.longitude,
              speed: locationPayload.speed,
              heading: locationPayload.heading,
              status: 'safe',
              isOnline: true,
              regionId: (data as any).regionId,
              region: (data as any).region ?? (data as any).regionId,
              vehicleType: (locationPayload as any).vehicleType,
              appliedVehicle: (locationPayload as any).appliedVehicle,
              vehiclePlate: (locationPayload as any).vehiclePlate,
              timestamp: new Date().toISOString(),
            };
            const orgRoom = `org:${organizationId ?? 'demo-org'}`;
            this.io?.to(orgRoom).to('dashboards').emit('driver_online', onlinePayload);
            this.io?.emit('driver_online', onlinePayload);
            this.io?.to('dashboards').emit('driver_location_update', locationPayload);
            this.io?.emit('driver_location_update', locationPayload);
            this.io?.to('dashboards').emit('live_snapshot', this.getLiveDrivers());
            logger.info(`Driver ${effectiveUserId} (${driverName}) just came ONLINE in region ${onlinePayload.regionId || 'default'}`);
          }

          // Broadcast to ALL dashboards room specifically (Ensures admin visibility in demo)
          this.io?.to('dashboards').emit('driver_location_update', locationPayload);
          this.io?.emit('driver_location_update', locationPayload);

          // Also broadcast to the specific org room
          const orgRoom = `org:${organizationId ?? 'demo-org'}`;
          this.io?.to(orgRoom).emit('driver_location_update', locationPayload);

          // Broadcase Pothole Detection to ALL DRIVERS if the special flag is present
          if (data.orderItems === "POTHOLE_DETECTED") {
            logger.info(`🕳️ POTHOLE reported by driver ${effectiveUserId} at [${data.latitude}, ${data.longitude}]`);
            socket.broadcast.emit('pothole_detected', {
              lat: data.latitude,
              lng: data.longitude,
              intensity: (data as any).vibrationRate || 1.0,
              timestamp: new Date().toISOString()
            });
          }

          // Update database with latest coordinates for persistence
          try {
            const { prisma } = await import('../database/client');
            // We search for the driver by userId or driverId
            // Validate that we are passing valid UUIDs to avoid Prisma/Postgres errors
            const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

            const queryConditions: any[] = [];
            if (isUuid(effectiveUserId)) {
              queryConditions.push({ id: effectiveUserId }, { userId: effectiveUserId });
            }
            if (effectiveUserId && !isUuid(effectiveUserId) && effectiveUserId !== 'mobile-driver') {
              queryConditions.push({ licenseNumber: effectiveUserId });
            }
            if (data.driverName && data.driverName.trim().length > 2) {
              const firstName = data.driverName.trim().split(' ')[0];
              queryConditions.push({ user: { firstName: { equals: firstName, mode: 'insensitive' } } });
            }

            if (queryConditions.length > 0) {
              const driver = await prisma.driver.findFirst({
                where: { OR: queryConditions }
              });

              if (driver) {
                await prisma.driver.update({
                  where: { id: driver.id },
                  data: {
                    latitude: data.latitude,
                    longitude: data.longitude,
                    lastSeen: data.timestamp ? new Date(data.timestamp) : new Date(),
                    status: (status.toUpperCase() === 'SAFE' || status.toUpperCase() === 'IDLE') ? 'ON_TRIP' : driver.status
                  }
                });
              }
            }
          } catch (dbErr) {
            logger.error(`Failed to persist telemetry to DB: ${dbErr}`);
          }

          // Log real-time telemetry with sensors to terminal for admin verification
          const aX = (data as any).accelX?.toFixed(2) || '0.00';
          const aY = (data as any).accelY?.toFixed(2) || '0.00';
          const aZ = (data as any).accelZ?.toFixed(2) || '0.00';
          const vib = (data as any).vibrationRate?.toFixed(2) || '0.00';

          logger.info(`[TELEMETRY] Driver: ${data.driverName || effectiveUserId} | Speed: ${data.speed?.toFixed(1)} km/h | Vibe: ${vib} G | Accel: [${aX}, ${aY}, ${aZ}] | ID: ${effectiveUserId}`);
          if (data.orderItems) {
            logger.debug(`[DISPATCH] Cargo: ${data.orderItems} | From: ${data.deliveryFrom} | To: ${data.deliveryTo}`);
          }

          // Persist to DB non-blockingly — fail silently in lite mode
          try {
            const { tripService } = await import('../services/trip.service');
            if (data.tripId) {
              await tripService.recordLocation(data.tripId, {
                latitude: data.latitude,
                longitude: data.longitude,
                speed: data.speed,
                heading: data.heading,
                altitude: data.altitude,
                timestamp: data.timestamp,
              });
            }
          } catch (_) {
            // Lite mode: DB unavailable, only relay via socket
          }
        }
      );

      // ── DRIVER: Shift status change (GO LIVE / END LIVE) ─────────────────
      socket.on(
        'shift_status',
        async (data: {
          driverId?: string;
          driverName?: string;
          status: string;
          latitude?: number;
          longitude?: number;
          regionId?: string;
          region?: string;
          timestamp?: string;
        }) => {
          let effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : (data.driverId || userId);
          if (!effectiveUserId || effectiveUserId === 'mobile-driver' || effectiveUserId === 'agent-x') {
            const rawName = data.driverName || 'Pranav';
            effectiveUserId = 'DRV-' + rawName.replace(/[^a-zA-Z0-9]/g, '-').toUpperCase();
            socket.data.user.userId = effectiveUserId;
          }

          const effCheck = String(effectiveUserId || '').toLowerCase().trim();
          const nameCheck = String(data.driverName || '').toLowerCase().trim();
          if (
            (effCheck && terminatedDriverIds.has(effCheck)) ||
            (nameCheck && terminatedDriverIds.has(nameCheck))
          ) {
            socket.emit('driver_account_terminated', {
              driverId: effectiveUserId,
              reason: 'Account has been deactivated and permanently deleted from fleet registry by Admin.'
            });
            return;
          }
          const driverName = data.driverName ?? user.email ?? effectiveUserId;
          const isOnline = data.status !== 'offline';
          const lat = (data.latitude != null && !isNaN(data.latitude) && data.latitude !== 0) ? data.latitude : 12.7749;
          const lng = (data.longitude != null && !isNaN(data.longitude) && data.longitude !== 0) ? data.longitude : 75.2023;

          const existing = liveDrivers.get(effectiveUserId);
          const locationPayload = {
            driverId: effectiveUserId,
            driverName: driverName,
            name: driverName,
            organizationId: organizationId ?? 'demo-org',
            latitude: lat,
            longitude: lng,
            speed: 0,
            heading: 0,
            status: (isOnline ? 'safe' : 'offline') as LiveDriver['status'],
            safetyScore: 100,
            regionId: data.regionId,
            region: data.region ?? data.regionId,
            vehicleType: (data as any).vehicleType || existing?.vehicleType || (socket.data.user as any)?.vehicleType || 'scooter',
            appliedVehicle: (data as any).appliedVehicle || (data as any).vehicleType || existing?.appliedVehicle || 'scooter',
            vehiclePlate: (data as any).vehiclePlate || existing?.vehiclePlate || (socket.data.user as any)?.vehiclePlate || 'KA-19-E-2026',
            vehicleModel: (data as any).vehicleModel || existing?.vehicleModel || '',
            timestamp: data.timestamp ?? new Date().toISOString(),
          };

          if (isOnline) {
            liveDrivers.set(effectiveUserId, {
              ...locationPayload,
              isOnline: true,
              lastSeen: locationPayload.timestamp,
            });

            logger.info(`🟢 Driver ${effectiveUserId} (${driverName}) went LIVE (shift online) in region: ${data.regionId || 'default'}`);
            this.io?.to('dashboards').emit('driver_online', locationPayload);
            this.io?.to('dashboards').emit('driver_location_update', locationPayload);
            this.io?.emit('driver_online', locationPayload);
            this.io?.emit('driver_location_update', locationPayload);
            const orgRoom = `org:${organizationId ?? 'demo-org'}`;
            this.io?.to(orgRoom).emit('driver_online', locationPayload);
            this.io?.to(orgRoom).emit('driver_location_update', locationPayload);
            this.io?.to('dashboards').emit('live_snapshot', this.getLiveDrivers());
          } else {
            const lowerId = effectiveUserId.toLowerCase();
            const cleanDriverName = driverName.toLowerCase().trim();
            for (const [key, d] of liveDrivers.entries()) {
              const dUserId = (d.userId || '').toLowerCase().trim();
              const dDriverId = (d.driverId || d.id || '').toLowerCase().trim();
              const dName = (d.name || d.driverName || '').toLowerCase().trim();
              if (
                key === effectiveUserId ||
                key.toLowerCase() === lowerId ||
                (dUserId && dUserId === lowerId) ||
                (dDriverId && dDriverId === lowerId) ||
                (cleanDriverName && dName === cleanDriverName)
              ) {
                d.isOnline = false;
                d.status = 'offline';
                d.speed = 0;
                liveDrivers.set(key, d);
              }
            }
            logger.info(`⚪ Driver ${effectiveUserId} (${driverName}) went OFFLINE (shift ended)`);
            const offlinePayload = {
              ...locationPayload,
              isOnline: false,
              status: 'offline' as const,
              speed: 0,
            };
            this.io?.to('dashboards').emit('driver_location_update', offlinePayload);
            this.io?.emit('driver_location_update', offlinePayload);
            this.io?.to('dashboards').emit('driver_offline', { driverId: effectiveUserId, driverName });
            this.io?.to('dashboards').emit('live_snapshot', this.getLiveDrivers());
          }
        }
      );

      // ── DRIVER: Crash/Emergency event ────────────────────────────────────
      socket.on(
        'crash_event',
        async (data: {
          tripId?: string;
          driverName?: string;
          latitude: number;
          longitude: number;
          severity?: string;
          speedBefore?: number;
          speedAfter?: number;
          accelX?: number;
          accelY?: number;
          accelZ?: number;
          noMotionSeconds?: number;
        }) => {
          logger.warn(
            `🚨 CRASH EVENT from driver ${userId} (${data.driverName || 'Unknown'}) at [${data.latitude}, ${data.longitude}]`
          );
          logger.warn(`[SENSOR READINGS] AccelX: ${data.accelX} | AccelY: ${data.accelY} | AccelZ: ${data.accelZ} | Impact Speed: ${data.speedBefore} km/h`);
          logger.warn(`[EVIDENCE PREP] Footage (30s prior) & Audio (2min) capture initiated for incident log.`);

          // Determine effective user ID (allow override for demo/offline drivers)
          const effectiveUserId = (userId === 'mobile-driver' && (data as any).driverId) ? (data as any).driverId : userId;

          // Mark driver as emergency in live store
          let existing = liveDrivers.get(effectiveUserId);
          if (!existing) {
            for (const [key, d] of liveDrivers.entries()) {
              if (key === effectiveUserId || d.driverId === effectiveUserId || (d.name && data.driverName && d.name.toLowerCase().trim() === data.driverName.toLowerCase().trim())) {
                existing = d;
                break;
              }
            }
          }
          if (existing) {
            existing.status = 'emergency';
            existing.alertType = 'CRASH';
            existing.latitude = data.latitude;
            existing.longitude = data.longitude;
            liveDrivers.set(existing.driverId || effectiveUserId, existing);
          } else {
            const newLive: LiveDriver = {
              driverId: effectiveUserId,
              name: data.driverName || effectiveUserId,
              driverName: data.driverName || effectiveUserId,
              organizationId: organizationId ?? 'demo-org',
              latitude: data.latitude,
              longitude: data.longitude,
              speed: 0,
              heading: 0,
              status: 'emergency',
              alertType: 'CRASH',
              lastSeen: new Date().toISOString(),
              isOnline: true,
              regionId: 'puttur_taluk',
              region: 'puttur_taluk',
              safetyScore: 100,
            };
            liveDrivers.set(effectiveUserId, newLive);
            existing = newLive;
          }

          // Persist crash to DB and get report ID
          let reportId = '';
          try {
            const { crashService } = await import('../services/crash.service');
            const { prisma } = await import('../database/client');

            const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

            const queryConditions: any[] = [];
            if (isUuid(effectiveUserId)) queryConditions.push({ id: effectiveUserId });
            if (isUuid(effectiveUserId)) queryConditions.push({ userId: effectiveUserId });

            if (queryConditions.length > 0) {
              // Find the driver's vehicle and organization
              const driver = await prisma.driver.findFirst({
                where: { OR: queryConditions },
                include: { user: true, vehicleAssignments: { where: { unassignedAt: null } } }
              });

              if (driver) {
                const vehicleId = driver.vehicleAssignments[0]?.vehicleId || '00000000-0000-0000-0000-000000000000';
                const report = await crashService.reportCrash({
                  tripId: data.tripId,
                  driverId: driver.id,
                  vehicleId,
                  organizationId: driver.user.organizationId || organizationId || 'demo-org',
                  latitude: data.latitude,
                  longitude: data.longitude,
                  sensorValues: {
                    speedBefore: data.speedBefore,
                    accelX: data.accelX,
                    accelY: data.accelY,
                    accelZ: data.accelZ,
                  },
                  severity: (data.severity as any) || 'CRITICAL',
                });
                reportId = report.id;
              }
            }
          } catch (dbErr) {
            logger.error(`Failed to persist crash to DB: ${dbErr}`);
          }

          const crashPayload = {
            id: reportId || `crash-${Date.now()}`,
            driverId: effectiveUserId,
            driverName: data.driverName ?? existing?.name ?? effectiveUserId,
            tripId: data.tripId,
            latitude: data.latitude,
            longitude: data.longitude,
            severity: data.severity ?? 'CRITICAL',
            status: 'emergency',
            alertType: 'CRASH',
            reason: (data as any).reason || 'Critical Vehicle Impact / Sudden Deceleration',
            speedBefore: data.speedBefore,
            speedAfter: data.speedAfter,
            accelX: data.accelX,
            accelY: data.accelY,
            accelZ: data.accelZ,
            noMotionSeconds: data.noMotionSeconds,
            regionId: existing?.regionId || 'puttur_taluk',
            region: existing?.region || 'puttur_taluk',
            timestamp: new Date().toISOString(),
          };

          // Broadcast crash alert to entire org dashboard and global dashboards
          const orgRoom = `org:${organizationId ?? 'demo-org'}`;
          this.io?.to(orgRoom).to('dashboards').emit('crash_alert', crashPayload);
          this.io?.emit('crash_alert', crashPayload);

          // Dispatch updated location with emergency status
          this.io?.to('dashboards').emit('driver_location_update', {
            ...existing,
            ...crashPayload,
          });
          this.io?.emit('driver_location_update', {
            ...existing,
            ...crashPayload,
          });

          // Confirm receipt to driver with the report ID
          socket.emit('crash_confirmed', { received: true, reportId: crashPayload.id });
        }
      );

      // ── DRIVER: Shift Status (GO LIVE / END LIVE) ──────────────────────
      socket.on(
        'shift_status',
        (data: {
          driverId: string;
          driverName?: string;
          status: 'online' | 'offline';
          latitude?: number;
          longitude?: number;
          regionId?: string;
          region?: string;
          timestamp?: string;
        }) => {
          const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : userId;
          const driverName = data.driverName ?? user.email ?? effectiveUserId;
          const isOnline = data.status === 'online';
          const regionId = data.regionId || 'puttur_taluk';

          logger.info(`[SHIFT] Driver ${effectiveUserId} (${driverName}) switched shift to: ${data.status} (Region: ${regionId})`);

          if (isOnline) {
            const existing = liveDrivers.get(effectiveUserId);
            const liveEntry: LiveDriver = {
              driverId: effectiveUserId,
              name: driverName,
              organizationId: organizationId ?? 'demo-org',
              latitude: data.latitude ?? existing?.latitude ?? 12.7749,
              longitude: data.longitude ?? existing?.longitude ?? 75.2023,
              speed: existing?.speed ?? 0,
              heading: existing?.heading ?? 0,
              status: 'safe',
              lastSeen: data.timestamp ?? new Date().toISOString(),
              isOnline: true,
              regionId: regionId,
              region: data.region ?? regionId,
              safetyScore: existing?.safetyScore ?? 100,
            };
            // CLEANUP DUPLICATES: Purge any different-cased or old duplicate keys for this same driver
            const lowerId = effectiveUserId.toLowerCase();
            const cleanDriverName = driverName.toLowerCase().trim();
            for (const [key, existingDriver] of liveDrivers.entries()) {
              if (key !== effectiveUserId) {
                const existingName = (existingDriver.driverName || existingDriver.name || '').toLowerCase().trim();
                if (key.toLowerCase() === lowerId || (cleanDriverName && existingName === cleanDriverName)) {
                  liveDrivers.delete(key);
                  this.io?.to('dashboards').emit('driver_removed', { driverId: key });
                }
              }
            }

            liveDrivers.set(effectiveUserId, liveEntry);

            // Broadcast driver_go_live and driver_online to dashboards and org
            const livePayload = {
              driverId: effectiveUserId,
              driverName: driverName,
              name: driverName,
              regionId: regionId,
              region: data.region ?? regionId,
              latitude: liveEntry.latitude,
              longitude: liveEntry.longitude,
              vehicleType: (data as any).vehicleType || existing?.vehicleType || (socket.data.user as any)?.vehicleType || 'scooter',
              appliedVehicle: (data as any).appliedVehicle || (data as any).vehicleType || existing?.appliedVehicle || 'scooter',
              vehiclePlate: (data as any).vehiclePlate || existing?.vehiclePlate || (socket.data.user as any)?.vehiclePlate || 'KA-19-E-2026',
              vehicleModel: (data as any).vehicleModel || existing?.vehicleModel || '',
              status: 'safe',
              isOnline: true,
              timestamp: new Date().toISOString(),
            };

            const orgRoom = `org:${organizationId ?? 'demo-org'}`;
            this.io?.to(orgRoom).to('dashboards').emit('driver_go_live', livePayload);
            this.io?.to(orgRoom).to('dashboards').emit('driver_online', livePayload);
            this.io?.to('dashboards').emit('driver_location_update', livePayload);
          } else {
            const existing = liveDrivers.get(effectiveUserId);
            if (existing) {
              existing.status = 'offline';
              existing.isOnline = false;
              liveDrivers.set(effectiveUserId, existing);
            }
            const offlinePayload = {
              driverId: effectiveUserId,
              driverName: driverName,
              status: 'offline',
              isOnline: false,
              regionId: regionId,
              region: data.region ?? regionId,
              latitude: existing?.latitude ?? 12.7749,
              longitude: existing?.longitude ?? 75.2023,
              timestamp: new Date().toISOString(),
            };
            const orgRoom = `org:${organizationId ?? 'demo-org'}`;
            this.io?.to(orgRoom).to('dashboards').emit('driver_offline', offlinePayload);
            this.io?.to('dashboards').emit('driver_location_update', offlinePayload);
          }
        }
      );

      // ── DRIVER: Accept a job assignment ────────────────────────────────
      socket.on('job_accepted', (data: {
        orderId: string;
        driverId?: string;
        driverName?: string;
        deliveryTo?: string;
        deliveryFrom?: string;
        orderItems?: string;
        destLat?: number;
        destLng?: number;
        amount?: number;
      }) => {
        const effectiveUserId = data.driverId || ((userId === 'mobile-driver' && data.driverName) ? (liveDrivers.get(userId)?.id || userId) : userId);
        logger.info(`Driver ${effectiveUserId} accepted job ${data.orderId}`);
        let existing = liveDrivers.get(effectiveUserId) || liveDrivers.get(userId);
        if (!existing && data.driverId) {
          for (const [key, d] of liveDrivers.entries()) {
            if (key === data.driverId || d.driverId === data.driverId || (d as any).userId === data.driverId || (d.name && data.driverName && d.name.toLowerCase() === data.driverName.toLowerCase())) {
              existing = d;
              break;
            }
          }
        }
        if (existing) {
          existing.status = 'delivery';
          if (data.deliveryTo) existing.deliveryTo = data.deliveryTo;
          if (data.deliveryFrom) existing.deliveryFrom = data.deliveryFrom;
          if (data.orderItems) existing.orderItems = data.orderItems;
          (existing as any).destLat = data.destLat;
          (existing as any).destLng = data.destLng;
          (existing as any).activeOrder = {
            id: data.orderId,
            orderId: data.orderId,
            deliveryTo: data.deliveryTo || existing.deliveryTo,
            deliveryFrom: data.deliveryFrom || existing.deliveryFrom,
            items: data.orderItems || existing.orderItems,
            dropLat: data.destLat,
            dropLng: data.destLng,
            amount: data.amount || 100,
          };
          liveDrivers.set(effectiveUserId, existing);
          this.io?.to('dashboards').emit('driver_location_update', existing);
        }
        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        this.io?.to(orgRoom).emit('job_response', {
          orderId: data.orderId,
          driverId: effectiveUserId,
          driverName: data.driverName ?? existing?.name ?? userId,
          response: 'accepted',
          timestamp: new Date().toISOString(),
        });
      });

      // ── DRIVER: Reject or Cancel a job assignment ───────────────────────────────
      socket.on('job_rejected', (data: { orderId: string; reason?: string; driverId?: string }) => {
        const effectiveUserId = data.driverId || (socket as any).authDriverId || userId;
        logger.warn(`Driver ${effectiveUserId} rejected job ${data.orderId}: ${data.reason ?? 'No reason'}`);
        const existing = liveDrivers.get(effectiveUserId) || liveDrivers.get(userId);
        if (existing) {
          existing.deliveryTo = undefined;
          (existing as any).activeOrder = undefined;
          existing.status = 'safe';
          this.io?.to('dashboards').emit('driver_location_update', {
            ...existing,
            deliveryTo: undefined,
            status: 'safe',
          });
        }
        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        const payload = {
          orderId: data.orderId,
          driverId: effectiveUserId,
          driverName: existing?.name ?? effectiveUserId,
          response: 'rejected',
          reason: data.reason ?? 'Rejected by driver',
          timestamp: new Date().toISOString(),
        };
        this.io?.to(orgRoom).to('dashboards').emit('job_response', payload);
        this.io?.emit('job_response', payload);
      });

      socket.on('order_cancelled', (data: { orderId: string; reason?: string; driverId?: string }) => {
        const effectiveUserId = data.driverId || (socket as any).authDriverId || userId;
        logger.warn(`Driver ${effectiveUserId} cancelled order ${data.orderId}: ${data.reason ?? 'Cancelled by driver'}`);
        const existing = liveDrivers.get(effectiveUserId) || liveDrivers.get(userId);
        if (existing) {
          existing.deliveryTo = undefined;
          existing.deliveryTo = undefined;
          existing.destLat = undefined;
          existing.destLng = undefined;
          (existing as any).activeOrder = null;
          existing.status = 'safe';
          this.io?.to('dashboards').emit('driver_location_update', {
            ...existing,
            deliveryTo: undefined,
            destLat: undefined,
            destLng: undefined,
            activeOrder: null,
            status: 'safe',
          });
        }
        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        const payload = {
          orderId: data.orderId,
          driverId: effectiveUserId,
          driverName: existing?.name ?? effectiveUserId,
          response: 'cancelled',
          reason: data.reason ?? 'Cancelled by driver',
          timestamp: new Date().toISOString(),
        };
        this.io?.to(orgRoom).to('dashboards').emit('job_response', payload);
        this.io?.emit('job_response', payload);
      });

      // ── DRIVER: Complete and deliver an assigned order ─────────────────────────
      socket.on('order_completed', (data: { orderId: string; driverId?: string; earnings?: number }) => {
        const effectiveUserId = data.driverId || (socket as any).authDriverId || userId;
        logger.info(`🎉 Driver ${effectiveUserId} delivered order ${data.orderId}`);
        const existing = liveDrivers.get(effectiveUserId) || liveDrivers.get(userId);
        if (existing) {
          existing.deliveryTo = undefined;
          existing.deliveryFrom = undefined;
          existing.destLat = undefined;
          existing.destLng = undefined;
          (existing as any).activeOrder = null;
          existing.status = 'safe';
          this.io?.to('dashboards').emit('driver_location_update', {
            ...existing,
            deliveryTo: undefined,
            deliveryFrom: undefined,
            destLat: undefined,
            destLng: undefined,
            activeOrder: null,
            status: 'safe',
          });
        }
        this.io?.to('dashboards').emit('order_delivered', {
          orderId: data.orderId,
          driverId: effectiveUserId,
          earnings: data.earnings || 200,
          timestamp: new Date().toISOString(),
        });
        this.io?.emit('order_delivered', {
          orderId: data.orderId,
          driverId: effectiveUserId,
          earnings: data.earnings || 200,
          timestamp: new Date().toISOString(),
        });
      });
      socket.on('driver_check_ping', (data: { driverId: string, message?: string }) => {
        logger.info(`Admin requested safety ping for driver ${data.driverId}`);
        const pingPayload = {
          driverId: data.driverId,
          message: data.message || 'Safety verification required. Please respond if you are okay.'
        };
        this.io?.to(`user:${data.driverId}`).to('user:mobile-driver').emit('driver_check_ping', pingPayload);
        this.io?.emit('driver_check_ping', pingPayload);
      });

      socket.on('request_live_cam', (data: { driverId: string, active: boolean }) => {
        logger.info(`Admin requested live cam (${data.active}) for driver ${data.driverId}`);
        const camPayload = {
          driverId: data.driverId,
          active: data.active
        };
        this.io?.to(`user:${data.driverId}`).to('user:mobile-driver').emit('request_live_cam', camPayload);
        this.io?.emit('request_live_cam', camPayload);
      });

      // ── ADMIN: Voice / Audio Intercom Broadcast to Drivers ────────────────
      socket.on('admin_voice_broadcast', (data: { message: string; regionId?: string; priority?: string; driverId?: string; driverName?: string; targetDriverId?: string; targetDriverName?: string }) => {
        const msg = data.message || 'Fleet Command alert: Drive with extreme caution.';
        const targetId = data.driverId || data.targetDriverId;
        const targetName = data.driverName || data.targetDriverName;
        logger.info(`📢 [VOICE BROADCAST] Admin dispatched announcement: "${msg}" | Target: ${targetId || 'ALL'}`);
        const payload = {
          id: `broadcast-${Date.now()}`,
          message: msg,
          priority: data.priority || 'high',
          regionId: data.regionId,
          driverId: targetId,
          driverName: targetName,
          timestamp: new Date().toISOString(),
        };

        // If targeted to a specific driver, DO NOT broadcast globally!
        if (targetId && targetId !== 'ALL' && targetId !== 'ALL_CLIENTS') {
          this.io?.to(`user:${targetId}`).to('dashboards').emit('admin_voice_broadcast', payload);
          if (targetName) {
            this.io?.to(`user:${targetName}`).emit('admin_voice_broadcast', payload);
          }
        } else {
          // General broadcast to all dashboards and drivers
          this.io?.to('user:mobile-driver').to('dashboards').emit('admin_voice_broadcast', payload);
          this.io?.emit('admin_voice_broadcast', payload);
        }
        socket.emit('voice_broadcast_confirmed', { success: true, count: liveDrivers.size });
      });

      // ── DEMO / ADMIN: Focus & Pop Driver on Live Map ──────────────────────
      socket.on('select_driver_focus', (data: { driverId: string; driverName?: string }) => {
        logger.info(`🎯 [FOCUS DRIVER] Focus requested for driver: ${data.driverId}`);
        this.io?.to('dashboards').emit('driver_focus_select', data);
        this.io?.to('dashboards').emit('select_driver_focus', data);
        this.io?.emit('driver_focus_select', data);
        this.io?.emit('select_driver_focus', data);
      });

      // ── DEMO / ROAD RADAR: Approaching Hazard & 500m Proximity Alert ──────
      socket.on('approaching_hazard', (data: {
        driverId: string;
        driverName?: string;
        hazardType: string;
        hazardName: string;
        distanceMeters?: number;
        speedLimit?: number;
        audioMessage?: string;
        lat?: number;
        lng?: number;
      }) => {
        const dist = data.distanceMeters || 500;
        const msg = data.audioMessage || `Caution: Approaching ${data.hazardName || 'Road Hazard'} in ${dist} meters.`;
        logger.info(`📡 [PROXIMITY RADAR] ${data.driverName || data.driverId} approaching ${data.hazardName} (${dist}m)`);

        const enriched = {
          ...data,
          distanceMeters: dist,
          audioMessage: msg,
          timestamp: Date.now(),
        };

        // Broadcast to dashboards
        this.io?.to('dashboards').emit('approaching_hazard', enriched);

        // Targeted emission to specific driver room ONLY (prevents cross-driver bleed)
        if (data.driverId && data.driverId !== 'ALL' && data.driverId !== 'ALL_CLIENTS') {
          this.io?.to(`user:${data.driverId}`).emit('approaching_hazard', enriched);
          if (data.driverName) {
            this.io?.to(`user:${data.driverName}`).emit('approaching_hazard', enriched);
          }
        } else {
          this.io?.to('user:mobile-driver').emit('approaching_hazard', enriched);
          this.io?.emit('approaching_hazard', enriched);
        }

        // Also fire audio broadcast for the target driver ONLY
        const voicePayload = {
          message: msg,
          priority: 'WARNING',
          region: 'Puttur',
          driverId: data.driverId,
          driverName: data.driverName,
          timestamp: new Date().toISOString(),
        };
        if (data.driverId && data.driverId !== 'ALL' && data.driverId !== 'ALL_CLIENTS') {
          this.io?.to(`user:${data.driverId}`).to('dashboards').emit('admin_voice_broadcast', voicePayload);
          if (data.driverName) {
            this.io?.to(`user:${data.driverName}`).emit('admin_voice_broadcast', voicePayload);
          }
        } else {
          this.io?.to('user:mobile-driver').to('dashboards').emit('admin_voice_broadcast', voicePayload);
          this.io?.emit('admin_voice_broadcast', voicePayload);
        }
      });

      // ── ADMIN: Create / Update Geofence ────────────────────────────────────
      socket.on('geofence_create', (data: LiveGeofence) => {
        logger.info(`🛡️ [GEOFENCE CREATED] ${data.name} (Speed limit: ${data.speedLimitKph} km/h, Radius: ${data.radiusMeters}m)`);
        const newZone: LiveGeofence = {
          ...data,
          id: data.id || `geo-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          createdAt: new Date().toISOString(),
        };
        liveGeofences.unshift(newZone);
        this.io?.emit('geofence_updated', { action: 'create', geofence: newZone, allGeofences: liveGeofences, all: liveGeofences });
        this.io?.emit('geofences_sync', liveGeofences);
      });

      // ── ADMIN: Delete Geofence ─────────────────────────────────────────────
      socket.on('geofence_delete', (data: { id: string }) => {
        logger.info(`🛡️ [GEOFENCE DELETED] ${data.id}`);
        const idx = liveGeofences.findIndex(g => g.id === data.id);
        if (idx !== -1) {
          liveGeofences.splice(idx, 1);
        }
        this.io?.emit('geofence_updated', { action: 'delete', geofenceId: data.id, allGeofences: liveGeofences, all: liveGeofences });
        this.io?.emit('geofences_sync', liveGeofences);
      });

      socket.on('resolve_incident', (data: { driverId: string }) => {
        logger.info(`Admin resolved incident for driver ${data.driverId}`);
        let targetKey = data.driverId;
        let existing = liveDrivers.get(targetKey);
        if (!existing) {
          for (const [key, d] of liveDrivers.entries()) {
            if (key === data.driverId || d.driverId === data.driverId || d.name === data.driverId || (d as any).userId === data.driverId) {
              targetKey = key;
              existing = d;
              break;
            }
          }
        }
        if (existing) {
          existing.status = 'safe';
          liveDrivers.set(targetKey, existing);
        }

        const safePayload = {
          driverId: targetKey || data.driverId,
          targetId: data.driverId,
          driverName: existing?.name || (existing as any)?.driverName || data.driverId,
          status: 'safe',
          timestamp: new Date().toISOString()
        };

        // Broadcast update to all dashboards and notify mobile app
        this.io?.to('dashboards').emit('driver_safety_confirmed', safePayload);
        if (existing) {
          this.io?.to('dashboards').emit('driver_location_update', {
            ...existing,
            ...safePayload,
          });
        }
        this.io?.to(`user:${data.driverId}`).to('user:mobile-driver').emit('incident_resolved', {
          driverId: data.driverId,
          message: 'Incident marked resolved by fleet command.'
        });
      });

      // ── DRIVER: Safety Confirmation (Driver tapped 'I AM SAFE' or responded to ping) ──
      const handleDriverSafetyConfirmed = (data: { driverId?: string; driverName?: string; status?: string; reason?: string }) => {
        let effectiveUserId = (userId === 'mobile-driver' && data?.driverId) ? data.driverId : (data?.driverId || userId);
        if (!effectiveUserId || effectiveUserId === 'agent-x' || effectiveUserId === 'mobile-driver') {
          effectiveUserId = data?.driverName ? `DRV-${data.driverName.replace(/[^a-zA-Z0-9]/g, '-').toUpperCase()}` : 'DRV-UNASSIGNED';
        }
        logger.info(`✅ [SAFETY CONFIRMED] Driver ${effectiveUserId} responded SAFE.`);

        let targetKey = effectiveUserId;
        let existing = liveDrivers.get(targetKey);
        if (!existing) {
          for (const [key, d] of liveDrivers.entries()) {
            if (key === effectiveUserId || d.driverId === effectiveUserId || d.name === effectiveUserId || (d as any).userId === effectiveUserId || d.status === 'emergency') {
              targetKey = key;
              existing = d;
              break;
            }
          }
        }

        if (existing) {
          existing.status = 'safe';
          existing.alertType = undefined;
          (existing as any).sosReason = undefined;
          (existing as any).crashReason = undefined;
          liveDrivers.set(targetKey, existing);
        }

        // Also ensure any driver currently in emergency status is cleared to safe
        for (const [key, d] of liveDrivers.entries()) {
          if (d.status === 'emergency') {
            d.status = 'safe';
            d.alertType = undefined;
            (d as any).sosReason = undefined;
            (d as any).crashReason = undefined;
            liveDrivers.set(key, d);
          }
        }

        const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const payload = {
          driverId: targetKey || effectiveUserId,
          targetId: effectiveUserId,
          driverName: data?.driverName || existing?.name || effectiveUserId,
          status: 'safe',
          regionId: existing?.regionId || 'puttur_taluk',
          region: existing?.region || 'puttur_taluk',
          time: timeStr,
          reason: data?.reason || 'Operator clicked I AM SAFE on mobile device',
          timestamp: new Date().toISOString(),
        };

        // Notify all dashboards immediately that driver is confirmed safe!
        this.io?.to('dashboards').emit('driver_safety_confirmed', payload);
        this.io?.emit('driver_safety_confirmed', payload);
        this.io?.to('dashboards').emit('driver_responded', payload);
        this.io?.emit('driver_responded', payload);
        this.io?.to('dashboards').emit('driver_location_update', {
          ...(existing || {}),
          ...payload,
        });
      };

      socket.on('safety_response', handleDriverSafetyConfirmed);
      socket.on('driver_safety_confirmed', handleDriverSafetyConfirmed);
      socket.on('driver_safe', handleDriverSafetyConfirmed);

      // ── ADMIN: Live Camera Stream Request (Relay to mobile driver) ──────
      socket.on('request_live_cam', (data: { driverId: string; active: boolean }) => {
        logger.info(`[CAMERA] Admin requested live cam for driver ${data.driverId}: active=${data.active}`);
        this.io?.to(`user:${data.driverId}`).to('user:mobile-driver').emit('request_live_cam', data);
        this.io?.emit('request_live_cam', data);
      });

      // ── DRIVER: Live Camera Frame Relay ─────────────────────────────────
      socket.on('live_frame', (data: { driverId: string; frame: string }) => {
        // Relay this frame to all dashboards
        this.io?.to('dashboards').emit('live_frame', data);
        this.io?.emit('live_frame', data);
      });

      // ── ADMIN: Send text message to driver (TTS on mobile) ──────────────
      socket.on('driver_message', (data: { driverId: string; message: string; driverName?: string }) => {
        logger.info(`Admin message to driver ${data.driverId}: ${data.message}`);
        const payload = {
          driverId: data.driverId,
          driverName: data.driverName,
          message: data.message,
          timestamp: new Date().toISOString()
        };
        if (data.driverId && data.driverId !== 'ALL') {
          this.io?.to(`user:${data.driverId}`).emit('driver_message', payload);
          if (data.driverName) {
            this.io?.to(`user:${data.driverName}`).emit('driver_message', payload);
          }
        } else {
          this.io?.to('user:mobile-driver').emit('driver_message', payload);
          this.io?.emit('driver_message', payload);
        }
      });

      // ── ADMIN: Trigger Incoming Phone Call / Intercom Ring ─────────────────
      socket.on('admin_call_trigger', (data: { driverId?: string; phone?: string; callerName?: string }) => {
        logger.info(`📞 [ADMIN CALL] Ringing driver mobile: ${JSON.stringify(data)}`);
        const payload = {
          driverId: data.driverId || 'mobile-driver',
          phone: data.phone || '+91-9845012345',
          callerName: data.callerName || 'Fleet Command Center',
          timestamp: new Date().toISOString()
        };
        if (data.driverId && data.driverId !== 'ALL') {
          this.io?.to(`user:${data.driverId}`).emit('admin_call_trigger', payload);
        } else {
          this.io?.to('user:mobile-driver').emit('admin_call_trigger', payload);
          this.io?.emit('admin_call_trigger', payload);
        }
      });

      // ── ADMIN / CONTROLLER: Forward hazard confirmation prompt ───────────
      socket.on('prompt_hazard_confirmation', (data: any) => {
        if (data?.driverId && data.driverId !== 'ALL') {
          this.io?.to(`user:${data.driverId}`).to('dashboards').emit('prompt_hazard_confirmation', data);
        } else {
          this.io?.to('user:mobile-driver').to('dashboards').emit('prompt_hazard_confirmation', data);
          this.io?.emit('prompt_hazard_confirmation', data);
        }
      });

      // ── ADMIN / CONTROLLER: Forward crash check / SOS ─────────────────────
      socket.on('admin_crash_check', (data: any) => {
        if (data?.driverId && data.driverId !== 'ALL') {
          this.io?.to(`user:${data.driverId}`).to('dashboards').emit('admin_crash_check', data);
        } else {
          this.io?.to('user:mobile-driver').to('dashboards').emit('admin_crash_check', data);
          this.io?.emit('admin_crash_check', data);
        }
      });

      // ── ADMIN: Direct socket driver removal and termination ───────────────
      socket.on('admin_delete_driver', (data: { driverId: string; userId?: string; email?: string; name?: string; reason?: string }) => {
        logger.warn(`🗑️ [ADMIN DELETE] Driver removal requested via socket: ${JSON.stringify(data)}`);
        const idList = [data.driverId, data.userId, data.email, data.name].filter(Boolean) as string[];
        idList.forEach(id => this.removeDriver(id));
      });

      socket.on('delete_driver', (data: { driverId: string }) => {
        if (data?.driverId) this.removeDriver(data.driverId);
      });

      // ── DRIVER: Duty & Leave Status Update ──────────────────────────────
      socket.on('driver_leave_status', (data: { driverId: string; driverName?: string; isOnLeave: boolean; reason?: string; regionId?: string }) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : userId;
        const driverName = data.driverName ?? user.email ?? effectiveUserId;
        const status = data.isOnLeave ? 'leave' : 'offline';

        logger.info(`[LEAVE] Driver ${effectiveUserId} (${driverName}) updated leave: ${data.isOnLeave ? 'ON LEAVE' : 'DUTY'} | Reason: ${data.reason || 'N/A'}`);

        const existing = liveDrivers.get(effectiveUserId);
        if (existing) {
          existing.status = status as any;
          (existing as any).leaveReason = data.reason || '';
          liveDrivers.set(effectiveUserId, existing);
        }

        const leavePayload = {
          driverId: effectiveUserId,
          driverName: driverName,
          name: driverName,
          status: status,
          leaveReason: data.reason || '',
          regionId: data.regionId || existing?.regionId,
          timestamp: new Date().toISOString(),
        };

        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        this.io?.to(orgRoom).to('dashboards').emit('driver_leave_status', leavePayload);
        this.io?.to('dashboards').emit('driver_location_update', leavePayload);
      });

      socket.on('assign_job', (data: { driverId: string;[key: string]: any }) => {
        logger.info(`Admin assigning job to driver ${data.driverId}`);
        this.io?.to(`user:${data.driverId}`).emit('job_assigned', data);
        this.io?.emit('job_assigned', data);
        this.io?.to('dashboards').emit('order_assigned', data);

        // Update in-memory live driver status so admin HUD & driver cards immediately show ON DELIVERY
        for (const [key, d] of liveDrivers.entries()) {
          const matches =
            key === data.driverId ||
            d.driverId === data.driverId ||
            (d as any).userId === data.driverId ||
            (d.name && data.driverName && d.name.toLowerCase().includes(String(data.driverName).toLowerCase()));
          if (matches) {
            d.status = 'delivery';
            (d as any).deliveryTo = data.deliveryTo || data.dropAddress;
            (d as any).deliveryFrom = data.deliveryFrom || data.pickupAddress;
            (d as any).orderItems = Array.isArray(data.items) ? data.items.join(', ') : (data.items || 'Express Consignment');
            (d as any).activeOrder = data;
            liveDrivers.set(key, d);
            this.io?.to('dashboards').emit('driver_location_update', d);
            break;
          }
        }
      });

      // ── DRIVER: Update Profile Avatar (from Mobile Gallery/Camera) ─────
      socket.on('driver_avatar_update', (data: { driverId: string; driverName?: string; avatar?: string; avatarBase64?: string }) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : userId;
        const avatarData = data.avatarBase64 || data.avatar;
        logger.info(`[AVATAR] Driver ${effectiveUserId} updated profile photo from device gallery.`);

        const existing = liveDrivers.get(effectiveUserId);
        if (existing) {
          existing.avatar = avatarData;
          liveDrivers.set(effectiveUserId, existing);
        }

        // Broadcast to all dashboard connections
        this.io?.to('dashboards').emit('driver_avatar_updated', {
          driverId: effectiveUserId,
          avatar: avatarData,
          timestamp: new Date().toISOString(),
        });
        this.io?.to('dashboards').emit('driver_location_update', {
          ...(existing || {}),
          driverId: effectiveUserId,
          name: data.driverName ?? existing?.name ?? effectiveUserId,
          avatar: avatarData,
          timestamp: new Date().toISOString(),
        });
      });

      // ── DRIVER: Trip Telemetry & Safety Analysis Audit ───────────────────
      socket.on('trip_telemetry_analysis', (data: {
        driverId: string;
        tripId?: string;
        startTime?: string;
        endTime?: string;
        distanceKm?: number;
        durationMinutes?: number;
        averageSpeed?: number;
        maxSpeed?: number;
        safetyScore?: number;
        harshBrakingCount?: number;
        lateralGForce?: number;
        deliveryFrom?: string;
        deliveryTo?: string;
        payout?: number;
        pointsEarned?: number;
        totalPoints?: number;
        orderPoints?: number;
        safetyDrivingPoints?: number;
        orderId?: string;
      }) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : (data.driverId || userId);
        logger.info(`[TRIP AUDIT] Received completed trip telemetry for driver ${effectiveUserId} | Safety Score: ${data.safetyScore ?? 100}% | Distance: ${data.distanceKm} KM | Points Earned: ${data.pointsEarned ?? 0} (Order: ${data.orderPoints ?? 0}, Safe Driving: ${data.safetyDrivingPoints ?? 0})`);

        // Update in-memory driver telemetry state
        const existing = liveDrivers.get(effectiveUserId);
        if (existing) {
          if (data.totalPoints !== undefined) {
            existing.points = data.totalPoints;
          } else if (data.pointsEarned !== undefined) {
            existing.points = (existing.points || 0) + data.pointsEarned;
          }
          if (data.safetyScore !== undefined) {
            existing.safetyScore = data.safetyScore;
          }
          if (data.payout !== undefined) {
            existing.earnings = (existing.earnings || 0) + data.payout;
          }
          existing.trips = (existing.trips || 0) + 1;
          liveDrivers.set(effectiveUserId, existing);

          this.io?.to('dashboards').emit('driver_updated', existing);
        }

        // Persist points/XP, level, and safety score to Database
        (async () => {
          try {
            const { driverRepository } = await import('../repositories/driver.repository');
            const d = await driverRepository.findByUserId(effectiveUserId).catch(() => null)
              || await driverRepository.findById(effectiveUserId).catch(() => null);
            if (d) {
              const updatedXp = data.totalPoints !== undefined ? data.totalPoints : (d.xp + (data.pointsEarned || 0));
              const updatedScore = data.safetyScore !== undefined ? Math.round(data.safetyScore) : d.safetyScore;
              const updatedLevel = Math.max(1, Math.floor(updatedXp / 500) + 1);
              await driverRepository.update(d.id, {
                xp: updatedXp,
                safetyScore: updatedScore,
                level: updatedLevel,
              });
              logger.info(`[TRIP AUDIT] DB Sync: Driver ${d.id} updated -> XP: ${updatedXp} (Lvl ${updatedLevel}) | Safety: ${updatedScore}%`);
            }
          } catch (dbErr) {
            logger.warn(`[TRIP AUDIT] Non-fatal DB driver update skipped: ${dbErr}`);
          }
        })();

        // Broadcast to all dashboard screens (Drivers, Trips, Reports)
        this.io?.to('dashboards').emit('trip_analysis_received', {
          ...data,
          driverId: effectiveUserId,
          timestamp: new Date().toISOString(),
        });
      });

      // ── DRIVER: Roadside Breakdown / Tow-Truck SOS Dispatch ───────────
      socket.on('roadside_breakdown_alert', (data: {
        id?: string;
        driverId?: string;
        driverName?: string;
        issueType?: string;
        breakdownType?: string;
        notes?: string;
        latitude?: number;
        longitude?: number;
        vehiclePlate?: string;
        nearestLandmark?: string;
        timestamp?: number | string;
        orderId?: string;
        hasActiveOrder?: boolean;
        dropAddress?: string;
        pickupAddress?: string;
        dropLat?: number;
        dropLng?: number;
        packageItems?: string;
        totalAmount?: number;
      }) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : (data.driverId || userId);
        const resolvedIssue = data.issueType || data.breakdownType || 'Mechanical Stall / Towing';
        const existing = liveDrivers.get(effectiveUserId);
        const lat = data.latitude ?? existing?.latitude ?? 12.7749;
        const lng = data.longitude ?? existing?.longitude ?? 75.2023;

        logger.warn(`🚨 [ROADSIDE BREAKDOWN] Driver ${effectiveUserId} (${data.driverName || existing?.name || 'Driver'}) requested assistance: ${resolvedIssue} at [${lat}, ${lng}]`);

        if (existing) {
          existing.status = 'emergency';
          existing.alertType = 'BREAKDOWN';
          (existing as any).sosReason = resolvedIssue;
          existing.latitude = lat;
          existing.longitude = lng;
          liveDrivers.set(effectiveUserId, existing);
        }

        const payload = {
          id: data.id || `BRK-${Date.now()}`,
          driverId: effectiveUserId,
          driverName: data.driverName || existing?.name || 'Field Operator',
          issueType: resolvedIssue,
          breakdownType: resolvedIssue,
          notes: data.notes || '',
          latitude: lat,
          longitude: lng,
          vehiclePlate: data.vehiclePlate || (existing as any)?.vehiclePlate || 'KA-19-LIVE',
          nearestLandmark: data.nearestLandmark || 'Transit Highway Corridor',
          status: 'emergency',
          createdAt: new Date().toISOString(),
          timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
          orderId: data.orderId || (existing as any)?.activeOrder?.id || (existing as any)?.activeOrder?.orderId,
          hasActiveOrder: Boolean(data.hasActiveOrder || (existing as any)?.activeOrder || existing?.deliveryTo),
          dropAddress: data.dropAddress || existing?.deliveryTo || (existing as any)?.activeOrder?.deliveryTo,
          pickupAddress: data.pickupAddress || existing?.deliveryFrom,
          dropLat: data.dropLat ?? (existing as any)?.destLat,
          dropLng: data.dropLng ?? (existing as any)?.destLng,
          packageItems: data.packageItems || existing?.orderItems,
          totalAmount: data.totalAmount ?? (existing as any)?.activeOrder?.amount ?? 100,
        };

        // Broadcast to all dashboard connections & org rooms
        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        this.io?.to(orgRoom).to('dashboards').emit('roadside_breakdown_alert', payload);
        this.io?.to('dashboards').emit('roadside_breakdown_alert', payload);
        this.io?.emit('roadside_breakdown_alert', payload);

        // Broadcast updated driver emergency status to dashboards
        if (existing) {
          this.io?.to('dashboards').emit('driver_location_update', existing);
        }

        // 🤝 AUTO-INITIATE 30/70 RELAY HANDOVER IF DRIVER HAS ACTIVE MISSION!
        if (payload.hasActiveOrder || payload.orderId) {
          const totalAmount = payload.totalAmount && payload.totalAmount > 0 ? payload.totalAmount : 100;
          const troubledDriverSplit = Math.round(totalAmount * 0.30);
          const relayDriverSplit = totalAmount - troubledDriverSplit;

          const handoverPayload = {
            orderId: payload.orderId || `ORD-${Date.now()}`,
            troubledDriverId: effectiveUserId,
            troubledDriverName: payload.driverName,
            pickupAddress: payload.pickupAddress || 'Breakdown Location (NH-275 Puttur)',
            dropAddress: payload.dropAddress || 'Customer Destination (Main City Center)',
            dropLat: payload.dropLat ?? 12.7749,
            dropLng: payload.dropLng ?? 75.2023,
            packageItems: payload.packageItems || 'Consignment Mission',
            totalAmount,
            troubledDriverSplit,
            relayDriverSplit,
            splitDescription: '30% Base Compensation / 70% Final Delivery Payout',
            status: 'PENDING_RELAY',
            reason: `Vehicle Breakdown: ${resolvedIssue}`,
            handoverId: `HND-${Date.now()}`,
            timestamp: new Date().toISOString(),
          };

          logger.warn(`🤝 [AUTO 30/70 RELAY] Roadside breakdown with active mission ${handoverPayload.orderId} from driver ${effectiveUserId}. Auto-broadcasting cross_delivery_available (₹${troubledDriverSplit} 30% / ₹${relayDriverSplit} 70%).`);
          this.io?.emit('cross_delivery_available', handoverPayload);
          this.io?.to('dashboards').emit('cross_delivery_available', handoverPayload);
        }
      });

      // ── DRIVER: Auto-Lock Dashcam Video Evidence Dossier (20 Frames) ──
      socket.on('locked_dashcam_evidence', (data: {
        driverId?: string;
        driverName?: string;
        incidentId?: string;
        reason?: string;
        frames?: any[];
        timestamp?: number | string;
      }) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : (data.driverId || userId);
        logger.warn(`📹 [LOCKED EVIDENCE] Received 20-frame dashcam dossier for driver ${effectiveUserId} (Trigger: ${data.reason})`);

        const payload = {
          ...data,
          driverId: effectiveUserId,
          lockedAt: new Date().toISOString(),
        };

        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        this.io?.to(orgRoom).to('dashboards').emit('locked_dashcam_evidence', payload);
        this.io?.to('dashboards').emit('locked_dashcam_evidence', payload);
        this.io?.emit('locked_dashcam_evidence', payload);
      });

      // ── DRIVER: Offline "Ghat Mode" FIFO Burst Synchronization ─────────
      socket.on('batch_offline_telemetry', (data: {
        driverId?: string;
        count?: number;
        points: Array<any>;
        syncedAt?: string;
      }) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : (data.driverId || userId);
        const points = Array.isArray(data.points) ? data.points : [];
        const count = points.length || data.count || 0;
        logger.info(`⚡ [GHAT OFFLINE SYNC] Burst synced ${count} telemetry points from driver ${effectiveUserId}`);

        if (points.length > 0) {
          const validPoints = points.filter(p => p && (p.latitude !== undefined || p.lat !== undefined));
          if (validPoints.length > 0) {
            const latestPoint = validPoints[validPoints.length - 1];
            const existing = liveDrivers.get(effectiveUserId);
            const lat = latestPoint.latitude ?? latestPoint.lat ?? existing?.latitude;
            const lng = latestPoint.longitude ?? latestPoint.lng ?? existing?.longitude;
            const speed = latestPoint.speed ?? existing?.speed ?? 0;

            const isDriverShiftOnline = Boolean(existing && existing.isOnline && existing.status !== 'offline');
            if (existing) {
              existing.latitude = lat;
              existing.longitude = lng;
              existing.speed = isDriverShiftOnline ? speed : 0;
              existing.isOnline = isDriverShiftOnline;
              existing.status = isDriverShiftOnline ? (existing.status === 'emergency' ? 'emergency' : 'safe') : 'offline';
              existing.lastSeen = latestPoint.timestamp ? new Date(latestPoint.timestamp).toISOString() : new Date().toISOString();
              liveDrivers.set(effectiveUserId, existing);
            }

            // Emit location update for the latest coordinates
            const orgRoom = `org:${organizationId ?? 'demo-org'}`;
            const locUpdate = {
              ...(existing || {}),
              driverId: effectiveUserId,
              latitude: lat,
              longitude: lng,
              speed: isDriverShiftOnline ? speed : 0,
              isOnline: isDriverShiftOnline,
              isDeadZone: false,
              status: isDriverShiftOnline ? (existing?.status === 'emergency' ? 'emergency' : 'safe') : 'offline',
              timestamp: latestPoint.timestamp || new Date().toISOString(),
            };
            this.io?.to(orgRoom).to('dashboards').emit('driver_location_update', locUpdate);
            this.io?.to('dashboards').emit('driver_location_update', locUpdate);
            this.io?.emit('driver_location_update', locUpdate);

            // Broadcast deadzone burst sync celebration to dashboards
            this.io?.to('dashboards').emit('deadzone_burst_synced', {
              driverId: effectiveUserId,
              driverName: existing?.name || effectiveUserId,
              count: validPoints.length,
              syncedAt: new Date().toISOString(),
              latestLocation: { lat, lng },
              points: validPoints,
            });
          }
        }
      });

      // ── DRIVER / ADMIN: Single-Click Dead Zone Mode Toggle ───────────────
      socket.on('driver_toggle_deadzone', (data: { driverId?: string; isDeadZone: boolean; reason?: string }) => {
        const effectiveUserId = (userId === 'mobile-driver' && data?.driverId) ? data.driverId : (data?.driverId || userId);
        const existing = liveDrivers.get(effectiveUserId);
        if (existing) {
          (existing as any).isDeadZone = data.isDeadZone;
          liveDrivers.set(effectiveUserId, existing);
        }
        const payload = {
          driverId: effectiveUserId,
          driverName: existing?.name || effectiveUserId,
          isDeadZone: data.isDeadZone,
          reason: data.reason || (data.isDeadZone ? 'Driver activated Dead Zone P2P Mesh Relay' : 'Restored standard uplink'),
          timestamp: new Date().toISOString(),
        };
        logger.info(`📡 [DEAD ZONE TOGGLE] Driver ${effectiveUserId}: isDeadZone=${data.isDeadZone}`);
        this.io?.to('dashboards').emit('driver_deadzone_status', payload);
        this.io?.emit('driver_deadzone_status', payload);
        this.io?.to('dashboards').emit('driver_location_update', {
          ...(existing || {}),
          ...payload,
        });
      });

      socket.on('admin_toggle_driver_deadzone', (data: { driverId: string; isDeadZone: boolean }) => {
        const existing = liveDrivers.get(data.driverId);
        if (existing) {
          (existing as any).isDeadZone = data.isDeadZone;
          liveDrivers.set(data.driverId, existing);
        }
        const payload = {
          driverId: data.driverId,
          driverName: existing?.name || data.driverId,
          isDeadZone: data.isDeadZone,
          reason: data.isDeadZone ? 'Admin activated Dead Zone Simulation' : 'Admin deactivated Dead Zone Mode',
          timestamp: new Date().toISOString(),
        };
        logger.info(`📡 [ADMIN DEAD ZONE] Driver ${data.driverId}: isDeadZone=${data.isDeadZone}`);
        this.io?.to('dashboards').emit('driver_deadzone_status', payload);
        this.io?.to(`user:${data.driverId}`).emit('driver_deadzone_status', payload);
        this.io?.emit('driver_deadzone_status', payload);
        this.io?.to('dashboards').emit('driver_location_update', {
          ...(existing || {}),
          ...payload,
        });
      });

      // ── ADMIN: Declare Driver Availability for SOS & Emergency Rescue ───
      socket.on('admin_set_driver_availability', (data: { driverId: string; isAvailable: boolean }) => {
        const existing = liveDrivers.get(data.driverId);
        if (existing) {
          (existing as any).isAvailableForRescue = data.isAvailable;
          liveDrivers.set(data.driverId, existing);
        }
        const payload = {
          driverId: data.driverId,
          driverName: existing?.name || data.driverId,
          isAvailableForRescue: data.isAvailable,
          timestamp: new Date().toISOString(),
        };
        logger.info(`🛡️ [DRIVER AVAILABILITY] Driver ${data.driverId} rescue availability set to ${data.isAvailable}`);
        this.io?.to('dashboards').emit('driver_availability_updated', payload);
        this.io?.to(`user:${data.driverId}`).emit('driver_availability_updated', payload);
        this.io?.emit('driver_availability_updated', payload);
        this.io?.to('dashboards').emit('driver_location_update', {
          ...(existing || {}),
          ...payload,
        });
      });

      // ── CROSS-DELIVERY HANDOVER (30% / 70% Payout Split) ──────────────────
      socket.on('initiate_cross_delivery_handover', (data: {
        orderId: string;
        troubledDriverId: string;
        troubledDriverName?: string;
        pickupAddress: string;
        dropAddress: string;
        dropLat: number;
        dropLng: number;
        packageItems?: string;
        totalAmount?: number;
        reason?: string;
      }) => {
        const totalAmount = data.totalAmount && data.totalAmount > 0 ? data.totalAmount : 100;
        const troubledDriverSplit = Math.round(totalAmount * 0.30); // 30% base compensation for troubled driver
        const relayDriverSplit = totalAmount - troubledDriverSplit;  // 70% for finishing the drop

        const handoverPayload = {
          ...data,
          handoverId: `HND-${Date.now()}`,
          totalAmount,
          troubledDriverSplit,
          relayDriverSplit,
          splitDescription: '30% Base Compensation / 70% Final Delivery Payout',
          status: 'PENDING_RELAY',
          timestamp: new Date().toISOString(),
        };

        logger.warn(`🤝 [CROSS-DELIVERY INITIATED] Order ${data.orderId} from troubled driver ${data.troubledDriverId}. Payout Split: ₹${troubledDriverSplit} (30%) to original, ₹${relayDriverSplit} (70%) to relay driver.`);

        // Broadcast to all drivers and admin dashboards
        this.io?.emit('cross_delivery_available', handoverPayload);
        this.io?.to('dashboards').emit('cross_delivery_available', handoverPayload);
      });

      socket.on('accept_cross_delivery_handover', (data: {
        handoverId?: string;
        orderId: string;
        relayDriverId: string;
        relayDriverName: string;
        troubledDriverId: string;
        totalAmount: number;
        troubledDriverSplit: number;
        relayDriverSplit: number;
        dropAddress: string;
        dropLat: number;
        dropLng: number;
        packageItems?: string;
      }) => {
        logger.info(`🤝 [CROSS-DELIVERY ACCEPTED] Relay driver ${data.relayDriverName} (${data.relayDriverId}) accepted order ${data.orderId} from ${data.troubledDriverId}`);

        const confirmedPayload = {
          ...data,
          status: 'HANDOVER_IN_TRANSIT',
          acceptedAt: new Date().toISOString(),
        };

        // Update liveDrivers memory state
        const tId = (data.troubledDriverId || '').toLowerCase();
        const rId = (data.relayDriverId || '').toLowerCase();

        for (const [key, d] of liveDrivers.entries()) {
          const kLower = key.toLowerCase();
          const dIdLower = (d.driverId || d.id || '').toLowerCase();
          const dUserIdLower = ((d as any).userId || '').toLowerCase();
          const dNameLower = (d.name || d.driverName || '').toLowerCase().trim();

          // Troubled Driver: clear emergency, set to safe/standby
          if (kLower === tId || dIdLower === tId || dUserIdLower === tId || (tId && dNameLower.includes(tId))) {
            d.status = 'safe';
            d.alertType = undefined;
            (d as any).sosReason = undefined;
            d.deliveryTo = undefined;
            (d as any).activeOrder = null;
            liveDrivers.set(key, d);
            this.io?.to('dashboards').emit('driver_location_update', d);
          }

          // Relay Driver: assign delivery mission
          if (kLower === rId || dIdLower === rId || dUserIdLower === rId || (rId && dNameLower.includes(rId))) {
            d.status = 'delivery';
            d.deliveryTo = data.dropAddress;
            d.orderItems = data.packageItems || 'Consignment Mission (70% Bounty)';
            (d as any).destLat = data.dropLat;
            (d as any).destLng = data.dropLng;
            (d as any).activeOrder = {
              id: data.orderId,
              orderId: data.orderId,
              deliveryTo: data.dropAddress,
              items: data.packageItems,
              dropLat: data.dropLat,
              dropLng: data.dropLng,
              amount: data.relayDriverSplit,
            };
            liveDrivers.set(key, d);
            this.io?.to('dashboards').emit('driver_location_update', d);
          }
        }

        // 1. Credit 30% to troubled driver immediately (directed to driver rooms)
        this.emitToDriverAliases(data.troubledDriverId, 'cross_delivery_credited_30', {
          orderId: data.orderId,
          amountCredited: data.troubledDriverSplit,
          relayDriverName: data.relayDriverName,
          troubledDriverId: data.troubledDriverId,
          message: `Cross-delivery accepted by ${data.relayDriverName}! ₹${data.troubledDriverSplit} (30% split) has been credited to your account.`,
        });

        // 2. Assign mission to relay driver with 70% payout
        this.emitToDriverAliases(data.relayDriverId, 'cross_delivery_assigned_70', {
          orderId: data.orderId,
          dropAddress: data.dropAddress,
          dropLat: data.dropLat,
          dropLng: data.dropLng,
          packageItems: data.packageItems,
          amountToEarn: data.relayDriverSplit,
          relayDriverSplit: data.relayDriverSplit,
          troubledDriverId: data.troubledDriverId,
          relayDriverId: data.relayDriverId,
          message: `Cross-delivery accepted! Deliver to ${data.dropAddress} to earn ₹${data.relayDriverSplit} (70% split).`,
        });

        // 3. Notify dashboards of confirmed handover
        this.io?.to('dashboards').emit('cross_delivery_confirmed', confirmedPayload);
      });

      // ── ADMIN: Authorize Partnership Relay Mode (70% Relay / 30% Troubled Split) ─
      socket.on('admin_assign_partnership_relay', (data: {
        orderId?: string;
        troubledDriverId: string;
        troubledDriverName?: string;
        relayDriverId: string;
        relayDriverName?: string;
        pickupAddress?: string;
        dropAddress?: string;
        dropLat?: number;
        dropLng?: number;
        totalAmount?: number;
        packageItems?: string;
        reason?: string;
      }) => {
        const totalAmount = data.totalAmount && data.totalAmount > 0 ? data.totalAmount : 150;
        const troubledDriverSplit = Math.round(totalAmount * 0.30); // 30% base compensation
        const relayDriverSplit = totalAmount - troubledDriverSplit;  // 70% delivery bonus

        const troubledName = data.troubledDriverName || liveDrivers.get(data.troubledDriverId)?.name || data.troubledDriverId;
        const relayName = data.relayDriverName || liveDrivers.get(data.relayDriverId)?.name || data.relayDriverId;

        const handoverId = `HND-${Date.now()}`;
        const relayMission = {
          orderId: data.orderId || `ORD-${Date.now()}`,
          handoverId,
          troubledDriverId: data.troubledDriverId,
          troubledDriverName: troubledName,
          relayDriverId: data.relayDriverId,
          relayDriverName: relayName,
          pickupAddress: data.pickupAddress || 'Current Distress Vehicle Location',
          dropAddress: data.dropAddress || 'Consignment Drop Point (Main City Center)',
          dropLat: data.dropLat ?? 12.7749,
          dropLng: data.dropLng ?? 75.2023,
          packageItems: data.packageItems || 'Urgent Consignment Package #771',
          totalAmount,
          troubledDriverSplit,
          relayDriverSplit,
          payoutSplit: '30% Original Driver / 70% Rescue Relay Driver',
          status: 'PARTNERSHIP_ASSIGNED',
          timestamp: new Date().toISOString(),
        };

        logger.info(`🤝 [PARTNERSHIP RELAY ASSIGNED] Order ${relayMission.orderId}: ₹${troubledDriverSplit} (30%) -> ${troubledName}, ₹${relayDriverSplit} (70%) -> ${relayName}`);

        // Update liveDrivers memory state
        const tId = (data.troubledDriverId || '').toLowerCase();
        const rId = (data.relayDriverId || '').toLowerCase();

        for (const [key, d] of liveDrivers.entries()) {
          const kLower = key.toLowerCase();
          const dIdLower = (d.driverId || d.id || '').toLowerCase();
          const dUserIdLower = ((d as any).userId || '').toLowerCase();
          const dNameLower = (d.name || d.driverName || '').toLowerCase().trim();

          // Troubled driver: clear emergency distress, transition to safe
          if (kLower === tId || dIdLower === tId || dUserIdLower === tId || (troubledName && dNameLower === troubledName.toLowerCase().trim())) {
            d.status = 'safe';
            d.alertType = undefined;
            (d as any).sosReason = undefined;
            d.deliveryTo = undefined;
            (d as any).activeOrder = null;
            liveDrivers.set(key, d);
            this.io?.to('dashboards').emit('driver_location_update', d);
          }

          // Relay driver: transition to delivery status
          if (kLower === rId || dIdLower === rId || dUserIdLower === rId || (relayName && dNameLower === relayName.toLowerCase().trim())) {
            d.status = 'delivery';
            d.deliveryTo = relayMission.dropAddress;
            d.orderItems = relayMission.packageItems;
            (d as any).destLat = relayMission.dropLat;
            (d as any).destLng = relayMission.dropLng;
            (d as any).activeOrder = {
              id: relayMission.orderId,
              orderId: relayMission.orderId,
              deliveryTo: relayMission.dropAddress,
              items: relayMission.packageItems,
              dropLat: relayMission.dropLat,
              dropLng: relayMission.dropLng,
              amount: relayDriverSplit,
            };
            liveDrivers.set(key, d);
            this.io?.to('dashboards').emit('driver_location_update', d);
          }
        }

        // 1. Send mission to relay driver with 70% payout (targeted to relay driver aliases & broadcast)
        const relayPayload = {
          ...relayMission,
          message: `🚨 PARTNERSHIP RELAY ASSIGNED: Deliver consignment to ${relayMission.dropAddress} for ₹${relayDriverSplit} (70% split payout). Original driver ${troubledName} receives ₹${troubledDriverSplit} (30% split).`,
        };
        this.emitToDriverAliases(data.relayDriverId, 'partnership_relay_assigned', relayPayload);
        if (relayName && relayName !== data.relayDriverId) {
          this.emitToDriverAliases(relayName, 'partnership_relay_assigned', relayPayload);
        }
        this.io?.emit('partnership_relay_assigned', relayPayload);
        this.io?.emit('cross_delivery_assigned_70', {
          orderId: relayMission.orderId,
          dropAddress: relayMission.dropAddress,
          dropLat: relayMission.dropLat,
          dropLng: relayMission.dropLng,
          packageItems: relayMission.packageItems,
          amountToEarn: relayDriverSplit,
          relayDriverSplit: relayDriverSplit,
          troubledDriverId: data.troubledDriverId,
          relayDriverId: data.relayDriverId,
          message: `Cross-delivery assigned! Deliver to ${relayMission.dropAddress} to earn ₹${relayDriverSplit} (70% split).`,
        });

        // 2. Notify troubled driver of 30% secured payout (targeted to troubled driver aliases & broadcast)
        const troubledPayload = {
          ...relayMission,
          message: `🤝 PARTNERSHIP ACTIVE: Driver ${relayName} has been assigned to complete your delivery. ₹${troubledDriverSplit} (30% base split) is secured in your account.`,
        };
        this.emitToDriverAliases(data.troubledDriverId, 'partnership_relay_initiated', troubledPayload);
        if (troubledName && troubledName !== data.troubledDriverId) {
          this.emitToDriverAliases(troubledName, 'partnership_relay_initiated', troubledPayload);
        }
        this.io?.emit('partnership_relay_initiated', troubledPayload);
        this.io?.emit('cross_delivery_credited_30', {
          orderId: relayMission.orderId,
          amountCredited: troubledDriverSplit,
          relayDriverName: relayName,
          troubledDriverId: data.troubledDriverId,
          message: `Partnership relay active! Driver ${relayName} assigned to complete your delivery. ₹${troubledDriverSplit} (30% split) has been secured.`,
        });

        // 3. Confirm to dashboards
        this.io?.to('dashboards').emit('partnership_relay_confirmed', relayMission);
        this.io?.to('dashboards').emit('cross_delivery_confirmed', relayMission);
      });

      // ── DRIVER: Complete Partnership Relay Delivery ────────────────────────
      socket.on('partnership_relay_complete', (data: {
        orderId: string;
        handoverId?: string;
        relayDriverId: string;
        relayDriverName?: string;
        troubledDriverId?: string;
        totalAmount?: number;
        troubledDriverSplit?: number;
        relayDriverSplit?: number;
      }) => {
        const totalAmount = data.totalAmount || 150;
        const troubledSplit = data.troubledDriverSplit || Math.round(totalAmount * 0.30);
        const relaySplit = data.relayDriverSplit || (totalAmount - troubledSplit);

        logger.info(`🎉 [PARTNERSHIP RELAY COMPLETED] Order ${data.orderId}: ₹${relaySplit} to relay, ₹${troubledSplit} to original.`);

        const completePayload = {
          orderId: data.orderId,
          relayDriverId: data.relayDriverId,
          relayDriverName: data.relayDriverName,
          troubledDriverId: data.troubledDriverId,
          totalAmount,
          troubledDriverSplit: troubledSplit,
          relayDriverSplit: relaySplit,
          status: 'DELIVERED',
          completedAt: new Date().toISOString(),
        };

        const rId = (data.relayDriverId || '').toLowerCase();
        for (const [key, d] of liveDrivers.entries()) {
          const kLower = key.toLowerCase();
          const dIdLower = (d.driverId || d.id || '').toLowerCase();
          const dUserIdLower = ((d as any).userId || '').toLowerCase();

          if (kLower === rId || dIdLower === rId || dUserIdLower === rId) {
            d.status = 'safe';
            d.deliveryTo = undefined;
            (d as any).activeOrder = null;
            (d as any).earnings = ((d as any).earnings || 0) + relaySplit;
            liveDrivers.set(key, d);
            this.io?.to('dashboards').emit('driver_location_update', d);
          }
        }

        if (data.troubledDriverId) {
          this.emitToDriverAliases(data.troubledDriverId, 'cross_delivery_credited_30', {
            orderId: data.orderId,
            amountCredited: troubledSplit,
            troubledDriverId: data.troubledDriverId,
            message: `Delivery successfully completed by relay driver! ₹${troubledSplit} (30% split) has been finalized in your earnings.`,
          });
        }

        this.emitToDriverAliases(data.relayDriverId, 'partnership_delivery_completed', {
          orderId: data.orderId,
          amountEarned: relaySplit,
          relayDriverId: data.relayDriverId,
          message: `Consignment delivered successfully! ₹${relaySplit} (70% split) added to your wallet.`,
        });

        this.io?.to('dashboards').emit('partnership_relay_completed', completePayload);
      });

      socket.on('driver_no_response', (data: { driverId?: string; reason?: string }) => {
        const effectiveUserId = data.driverId || userId;
        logger.warn(`⚠️ DRIVER NO RESPONSE to Safety Ping: ${effectiveUserId}`);

        const existing = liveDrivers.get(effectiveUserId);
        if (existing) {
          existing.status = 'emergency';
          liveDrivers.set(effectiveUserId, existing);
        }

        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        const alertData = {
          driverId: effectiveUserId,
          driverName: existing?.name || effectiveUserId,
          reason: data.reason || 'Admin Safety Ping Expired: No Response from Driver (30s elapsed)',
          severity: 'CRITICAL',
          latitude: existing?.latitude ?? 12.7749,
          longitude: existing?.longitude ?? 75.2023,
          timestamp: new Date().toISOString(),
        };

        this.io?.to(orgRoom).to('dashboards').emit('driver_no_response', alertData);
        this.io?.to(orgRoom).to('dashboards').emit('crash_alert', alertData);
      });

      // ── DRIVER: Emergency Escalation (Manual SOS or Unanswered Ping) ───────
      socket.on('emergency_escalation', (data: { driverId?: string; reason?: string; alertType?: string }) => {
        const effectiveUserId = data.driverId || userId;
        const isManualSos = data.alertType === 'SOS' || (data.reason && data.reason.toLowerCase().includes('sos'));
        logger.warn(`🚨 ${isManualSos ? 'MANUAL SOS ESCALATION' : 'EMERGENCY ESCALATION'} from driver ${effectiveUserId}: ${data.reason || 'SOS Triggered'}`);

        const existing = liveDrivers.get(effectiveUserId);
        if (existing) {
          existing.status = 'emergency';
          existing.alertType = isManualSos ? 'SOS' : 'CRASH';
          liveDrivers.set(effectiveUserId, existing);
        }

        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        const alertData = {
          id: `sos-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
          alertType: isManualSos ? 'SOS' : 'CRASH',
          driverId: effectiveUserId,
          driverName: existing?.name || effectiveUserId,
          reason: data.reason || (isManualSos ? 'Driver Manual SOS Panic Beacon Triggered' : 'Emergency SOS Escalation / No Response'),
          severity: 'CRITICAL',
          latitude: existing?.latitude ?? 12.7749,
          longitude: existing?.longitude ?? 75.2023,
          timestamp: new Date().toISOString(),
        };

        if (isManualSos) {
          this.io?.to(orgRoom).to('dashboards').emit('sos_alert', alertData);
          this.io?.emit('sos_alert', alertData);
        } else {
          this.io?.to(orgRoom).to('dashboards').emit('driver_no_response', alertData);
          this.io?.to(orgRoom).to('dashboards').emit('crash_alert', alertData);
        }
      });

      // ── HELPER: Alert nearest drivers to emergency incident within 25 km corridor ──
      const alertNearbyDriversForEmergency = (
        troubledDriverId: string,
        troubledDriverName: string,
        lat: number,
        lng: number,
        alertType: 'CRASH' | 'SOS' | 'IMPACT',
        reason: string
      ) => {
        const nearbyCandidates: Array<{
          driverId: string;
          name: string;
          latitude: number;
          longitude: number;
          distanceKm: number;
          etaMinutes: number;
          vehiclePlate?: string;
          status?: string;
          phone?: string;
        }> = [];

        for (const [id, driver] of liveDrivers.entries()) {
          const candId = driver.driverId || driver.id || id;
          if (candId === troubledDriverId || candId === 'agent-x') continue;
          if (driver.latitude && driver.longitude && !isNaN(driver.latitude) && !isNaN(driver.longitude)) {
            const dist = computeHaversineKm(lat, lng, driver.latitude, driver.longitude);
            if (dist <= 25.0) { // Candidate rescue fleet within 25 km
              const etaMinutes = Math.max(1, Math.round((dist / 35.0) * 60)); // Avg 35 km/h urban speed
              nearbyCandidates.push({
                driverId: candId,
                name: driver.name || 'Fleet Operator',
                latitude: driver.latitude,
                longitude: driver.longitude,
                distanceKm: dist,
                etaMinutes,
                vehiclePlate: (driver as any).vehiclePlate || 'KA-19-PT-2026',
                status: driver.status || 'active',
                phone: (driver as any).phone || '+91 94812 55667',
              });
            }
          }
        }

        // Sort ascending by distance
        nearbyCandidates.sort((a, b) => a.distanceKm - b.distanceKm);

        logger.info(`🚨 [PROXIMITY RESCUE RADAR] Found ${nearbyCandidates.length} nearby candidate driver(s) within 25km of ${troubledDriverName} (${troubledDriverId})`);

        // Alert candidate drivers directly through their private socket rooms
        for (const cand of nearbyCandidates) {
          const alertMsg = {
            alertId: `EMG-RELAY-${Date.now()}-${cand.driverId}`,
            troubledDriverId,
            troubledDriverName,
            alertType,
            reason,
            latitude: lat,
            longitude: lng,
            distanceKm: cand.distanceKm,
            etaMinutes: cand.etaMinutes,
            message: `🚨 EMERGENCY FLEET ALERT: Nearby driver ${troubledDriverName} reported ${alertType} (${cand.distanceKm.toFixed(1)} km away). Standby for potential consignment handover!`,
            timestamp: new Date().toISOString(),
          };

          this.io?.to(`user:${cand.driverId}`).emit('emergency_nearby_driver_alert', alertMsg);
        }

        // Broadcast to Dashboards with full candidate list for Admin Fullscreen Visual Map
        this.io?.to('dashboards').emit('nearby_rescue_candidates', {
          troubledDriverId,
          troubledDriverName,
          latitude: lat,
          longitude: lng,
          alertType,
          reason,
          candidates: nearbyCandidates,
          timestamp: new Date().toISOString(),
        });

        // Also emit on general emergency channel for all listeners
        this.io?.to('dashboards').emit('emergency_nearby_driver_alert', {
          troubledDriverId,
          troubledDriverName,
          alertType,
          reason,
          latitude: lat,
          longitude: lng,
          candidatesCount: nearbyCandidates.length,
          timestamp: new Date().toISOString(),
        });
      };

      // ── DRIVER: Dedicated Manual SOS Panic Alert ───────────────────────────
      const handleDriverSos = async (data: any) => {
        const effectiveUserId = data.driverId || userId;
        logger.warn(`🚨 [MANUAL SOS PANIC] Driver ${effectiveUserId} (${data.driverName || 'Operator'}) triggered SOS at [${data.latitude}, ${data.longitude}]`);

        const existing = liveDrivers.get(effectiveUserId);
        if (existing) {
          existing.status = 'emergency';
          existing.alertType = 'SOS';
          existing.sosReason = data.reason || 'Manual SOS Panic Triggered by Operator';
          liveDrivers.set(effectiveUserId, existing);
        }

        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        const sosData = {
          id: data.id || `SOS-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
          alertType: 'SOS',
          driverId: effectiveUserId,
          driverName: data.driverName || existing?.name || 'Driver',
          phone: data.phone || data.phoneNumber || (existing as any)?.phone || '+91 94812 55667',
          vehiclePlate: data.vehiclePlate || (existing as any)?.vehiclePlate || 'KA-19-PT-2026',
          reason: data.reason || 'Manual SOS Panic Triggered by Operator',
          severity: 'CRITICAL',
          latitude: (data.latitude && !isNaN(data.latitude) && data.latitude !== 0) ? data.latitude : (existing?.latitude ?? 12.7749),
          longitude: (data.longitude && !isNaN(data.longitude) && data.longitude !== 0) ? data.longitude : (existing?.longitude ?? 75.2023),
          speed: data.speed ?? existing?.speed ?? 0,
          timestamp: data.timestamp || new Date().toISOString(),
          status: 'emergency',
        };

        const googleMapsLink = `https://maps.google.com/?q=${sosData.latitude},${sosData.longitude}`;
        logger.info(`[SOS PANIC DISPATCH] Emitting SOS Alert for ${sosData.driverName} at ${googleMapsLink}`);

        // Broadcast dedicated sos_alert to all dashboard rooms
        this.io?.to(orgRoom).to('dashboards').emit('sos_alert', sosData);
        this.io?.emit('sos_alert', sosData);

        // Proximity Radar: Alert nearest drivers to provide support or takeover consignment
        alertNearbyDriversForEmergency(effectiveUserId, sosData.driverName, sosData.latitude, sosData.longitude, 'SOS', sosData.reason);
      };

      socket.on('driver_sos_alert', handleDriverSos);
      socket.on('sos_alert', handleDriverSos);

      // ── DRIVER: crash_detected and crash_event handlers ────────────────────
      const handleCrashEvent = async (data: any) => {
        logger.warn(`🚨 CRASH DETECTED from driver ${data.driverId || userId} (${data.reason || 'Impact'})`);
        const effectiveUserId = data.driverId || userId;
        const existing = liveDrivers.get(effectiveUserId);
        if (existing) {
          existing.status = 'emergency';
          existing.alertType = 'CRASH';
          liveDrivers.set(effectiveUserId, existing);
        }

        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        const alertData = {
          driverId: effectiveUserId,
          driverName: data.driverName || existing?.name || effectiveUserId,
          reason: data.reason || 'Critical Vehicle Impact / Sudden Deceleration',
          severity: data.severity || 'CRITICAL',
          status: 'emergency',
          alertType: 'CRASH',
          latitude: data.latitude ?? existing?.latitude ?? 12.7749,
          longitude: data.longitude ?? existing?.longitude ?? 75.2023,
          speedBefore: data.speedBefore ?? 60,
          speedAfter: data.speedAfter ?? 0,
          gForce: data.gForce ?? 4.2,
          blackBoxData: data.blackBoxData || data.blackBox || [],
          regionId: existing?.regionId || 'puttur_taluk',
          region: existing?.region || 'puttur_taluk',
          timestamp: new Date().toISOString(),
        };

        const googleMapsLink = `https://maps.google.com/?q=${alertData.latitude},${alertData.longitude}`;
        const smsMessage = `🚨 CRITICAL SAFETY ALERT: Driver ${alertData.driverName} reported impact near coordinates ${alertData.latitude.toFixed(4)}, ${alertData.longitude.toFixed(4)}. Impact: ${alertData.gForce || 4.2}G. Live GPS: ${googleMapsLink}`;

        logger.info(`[EMERGENCY SMS DISPATCH] Generated SMS alert: "${smsMessage}"`);

        // Emit emergency SMS dispatch confirmation
        this.io?.to(orgRoom).to('dashboards').emit('emergency_sms_dispatched', {
          driverId: effectiveUserId,
          driverName: alertData.driverName,
          phone: data.emergencyContactPhone || 'Emergency Services (108)',
          message: smsMessage,
          mapsLink: googleMapsLink,
          timestamp: alertData.timestamp,
        });

        this.io?.to(orgRoom).to('dashboards').emit('crash_alert', alertData);
        this.io?.emit('crash_alert', alertData);

        // Update driver location immediately on dashboards
        this.io?.to('dashboards').emit('driver_location_update', {
          ...(existing || {}),
          ...alertData,
        });
        this.io?.emit('driver_location_update', {
          ...(existing || {}),
          ...alertData,
        });

        // Proximity Radar: Alert nearest drivers to provide support or takeover consignment
        alertNearbyDriversForEmergency(effectiveUserId, alertData.driverName, alertData.latitude, alertData.longitude, 'CRASH', alertData.reason);
      };

      socket.on('crash_detected', handleCrashEvent);
      socket.on('crash_event', handleCrashEvent);

      // ── DRIVER: Dead Zone Offline Impact Burst Synchronization ────────────
      socket.on('deadzone_impact_sync', (data: { driverId?: string; impacts: any[] }) => {
        const effectiveUserId = data.driverId || userId;
        logger.warn(`📶 [DEAD-ZONE IMPACT BURST] Driver ${effectiveUserId} synced ${data.impacts?.length || 0} offline impact events`);

        const existing = liveDrivers.get(effectiveUserId);
        if (existing) {
          existing.status = 'emergency';
          existing.alertType = 'CRASH';
          liveDrivers.set(effectiveUserId, existing);
        }

        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        const latestImpact = (data.impacts && data.impacts.length > 0) ? data.impacts[data.impacts.length - 1] : null;
        const lat = latestImpact?.latitude ?? existing?.latitude ?? 12.7749;
        const lng = latestImpact?.longitude ?? existing?.longitude ?? 75.2023;
        const driverName = existing?.name || effectiveUserId;

        const burstData = {
          driverId: effectiveUserId,
          driverName,
          count: data.impacts?.length || 0,
          impacts: data.impacts || [],
          latitude: lat,
          longitude: lng,
          reason: 'Dead-Zone Reconnect: Buffered Offline Impacts Synchronized',
          severity: 'CRITICAL',
          timestamp: new Date().toISOString(),
        };

        // Notify Dashboards of dead-zone synchronization
        this.io?.to(orgRoom).to('dashboards').emit('deadzone_impact_synced', burstData);
        this.io?.to(orgRoom).to('dashboards').emit('crash_alert', burstData);

        // Alert nearest drivers
        alertNearbyDriversForEmergency(effectiveUserId, driverName, lat, lng, 'IMPACT', 'Dead-Zone Offline Impact Synchronized Upon Reconnection');

        // Confirm back to the driver
        socket.emit('deadzone_impact_acknowledged', {
          success: true,
          count: data.impacts?.length || 0,
          message: `${data.impacts?.length || 0} offline telemetry impacts securely synchronized with Fleet Command HQ.`,
        });
      });

      // ── DRIVER: Pothole & Road Roughness Detection (Multi-hit Adaptive Clustering) ──
      socket.on('pothole_detected', async (data: any) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : userId;
        const lat = data.latitude ?? data.lat;
        const lng = data.longitude ?? data.lng;
        if (lat !== undefined && lng !== undefined && !isNaN(Number(lat)) && !isNaN(Number(lng))) {
          const numLat = Number(lat);
          const numLng = Number(lng);
          const incomingVibe = Number(data.vibrationRate || (data.zShockG ? data.zShockG : 3.2));
          const driverLabel = data.driverName ?? liveDrivers.get(effectiveUserId)?.name ?? effectiveUserId;
          const roadLabel = data.roadName || 'Active Transit Sector';
          const regionLabel = data.regionId || liveDrivers.get(effectiveUserId)?.regionId || 'puttur_taluk';

          // Spatial clustering: search if a pothole exists within 45 meters
          const existingIndex = livePotholes.findIndex(p => {
            const dLat = (p.latitude - numLat) * 111000;
            const dLng = (p.longitude - numLng) * 111000 * Math.cos(numLat * Math.PI / 180);
            return Math.sqrt(dLat * dLat + dLng * dLng) < 45;
          });

          let targetPothole: LivePothole;

          if (existingIndex !== -1) {
            // Re-fed data: Adaptive escalation (2-3 times feeding)
            const existing = livePotholes[existingIndex];
            existing.detectionCount = (existing.detectionCount || 1) + 1;
            existing.vibrationRate = Math.max(existing.vibrationRate || 0, incomingVibe);
            existing.intensity = Math.min(1.0, 0.55 + (existing.detectionCount * 0.15));
            existing.status = existing.detectionCount >= 3 ? 'CONFIRMED' : 'VERIFIED';
            existing.timestamp = data.timestamp || new Date().toISOString();
            if (data.driverName) existing.driverName = data.driverName;
            targetPothole = existing;
            logger.info(`ROAD HAZARD ESCALATED: [${numLat}, ${numLng}] Hit #${existing.detectionCount} (${existing.status}) by driver ${driverLabel} | Peak Vibe: ${existing.vibrationRate}G`);
          } else {
            // First time detection
            targetPothole = {
              id: `pothole-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
              latitude: numLat,
              longitude: numLng,
              intensity: Number(data.intensity || (incomingVibe ? Math.min(1.0, incomingVibe / 4.0) : 0.65)),
              vibrationRate: incomingVibe,
              driverId: effectiveUserId,
              driverName: driverLabel,
              roadName: roadLabel,
              regionId: regionLabel,
              detectionCount: 1,
              status: 'REPORTED',
              timestamp: data.timestamp || new Date().toISOString(),
            };
            livePotholes.unshift(targetPothole);
            if (livePotholes.length > 250) livePotholes.pop();
            logger.info(`ROAD HAZARD DETECTED: [${numLat}, ${numLng}] by driver ${driverLabel} | Intensity: ${targetPothole.intensity.toFixed(2)} | Vibe: ${targetPothole.vibrationRate}G`);
          }

          // Broadcast adaptive marker update to ALL Admin dashboards (for Heatmaps & LiveMap)
          this.io?.to('dashboards').emit('pothole_detected', targetPothole);
          this.io?.to('dashboards').emit('pothole_updated', targetPothole);

          // Broadcast to all active Drivers so other drivers are warned in real time
          this.io?.emit('pothole_broadcast', targetPothole);

          // If reached 3+ hits, trigger high-priority Confirmed Hazard Zone notification
          if (targetPothole.detectionCount && targetPothole.detectionCount >= 3) {
            const confirmedPayload = {
              id: targetPothole.id,
              latitude: targetPothole.latitude,
              longitude: targetPothole.longitude,
              roadName: targetPothole.roadName,
              detectionCount: targetPothole.detectionCount,
              vibrationRate: targetPothole.vibrationRate,
              message: `CONFIRMED ROAD HAZARD ZONE: Severe pothole at ${targetPothole.roadName} verified by ${targetPothole.detectionCount} vehicles!`,
              timestamp: new Date().toISOString(),
            };
            this.io?.to('dashboards').emit('pothole_confirmed_zone', confirmedPayload);
            this.io?.emit('pothole_confirmed_zone', confirmedPayload);
          }

          // If hazard is detected or re-encountered, send confirmation prompt to this driver's screen
          socket.emit('prompt_hazard_confirmation', {
            id: targetPothole.id,
            latitude: targetPothole.latitude,
            longitude: targetPothole.longitude,
            roadName: targetPothole.roadName,
            detectionCount: targetPothole.detectionCount,
            vibrationRate: targetPothole.vibrationRate,
            hazardType: targetPothole.hazardType || 'POTHOLE',
          });

          // Background persistence to Prisma PostgreSQL database
          try {
            const { prisma } = await import('../database/client');
            const recentAnomaly = await prisma.roadAnomaly.findFirst({
              where: {
                latitude: { gte: numLat - 0.0005, lte: numLat + 0.0005 },
                longitude: { gte: numLng - 0.0005, lte: numLng + 0.0005 },
              },
            });

            if (recentAnomaly) {
              await prisma.roadAnomaly.update({
                where: { id: recentAnomaly.id },
                data: {
                  detectionCount: { increment: 1 },
                  lastDetected: new Date(),
                  zShockG: Math.max(recentAnomaly.zShockG, targetPothole.vibrationRate || 2.0),
                  anomalyType: targetPothole.status === 'CONFIRMED' ? 'CONFIRMED_POTHOLE_ZONE' : 'POTENTIAL_POTHOLE',
                },
              });
            } else {
              await prisma.roadAnomaly.create({
                data: {
                  latitude: numLat,
                  longitude: numLng,
                  zShockG: targetPothole.vibrationRate || 2.0,
                  anomalyType: 'POTENTIAL_POTHOLE',
                  roadName: targetPothole.roadName,
                  detectionCount: 1,
                },
              });
            }
          } catch (_) { }
        }
      });

      // ── DRIVER: Confirm Road Hazard (Pothole, Speed Hump, Road Destruction) ──
      socket.on('confirm_road_hazard', async (data: any) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : (data.driverId || userId);
        const driverLabel = data.driverName ?? liveDrivers.get(effectiveUserId)?.name ?? effectiveUserId;
        const hazardId = data.id;
        const rawType = (data.hazardType || 'POTHOLE').toUpperCase();
        const hazardType: 'POTHOLE' | 'SPEED_HUMP' | 'ROAD_DAMAGE' | 'ROAD_DESTRUCTION' =
          rawType.includes('HUMP') ? 'SPEED_HUMP' : (rawType.includes('DAMAGE') || rawType.includes('DESTRUCTION') ? 'ROAD_DAMAGE' : 'POTHOLE');

        const numLat = Number(data.latitude ?? data.lat);
        const numLng = Number(data.longitude ?? data.lng);

        // Find existing pothole by ID or within 45m spatial radius
        let targetIndex = livePotholes.findIndex(p => p.id === hazardId);
        if (targetIndex === -1 && !isNaN(numLat) && !isNaN(numLng)) {
          targetIndex = livePotholes.findIndex(p => {
            const dLat = (p.latitude - numLat) * 111000;
            const dLng = (p.longitude - numLng) * 111000 * Math.cos(numLat * Math.PI / 180);
            return Math.sqrt(dLat * dLat + dLng * dLng) < 45;
          });
        }

        let targetPothole: LivePothole;
        if (targetIndex !== -1) {
          targetPothole = livePotholes[targetIndex];
          targetPothole.status = 'CONFIRMED';
          targetPothole.hazardType = hazardType;
          targetPothole.confirmedByDriver = true;
          targetPothole.detectionCount = Math.max(targetPothole.detectionCount || 1, 3);
          if (data.roadName) targetPothole.roadName = data.roadName;
        } else {
          targetPothole = {
            id: hazardId || `hazard-${Date.now()}`,
            latitude: numLat,
            longitude: numLng,
            intensity: 0.95,
            vibrationRate: 3.5,
            driverId: effectiveUserId,
            driverName: driverLabel,
            roadName: data.roadName || 'Transit Corridor',
            regionId: data.regionId || 'puttur_taluk',
            detectionCount: 3,
            status: 'CONFIRMED',
            hazardType: hazardType,
            confirmedByDriver: true,
            timestamp: new Date().toISOString(),
          };
          livePotholes.unshift(targetPothole);
          if (livePotholes.length > 250) livePotholes.pop();
        }

        logger.info(`🚨 [ROAD HAZARD CONFIRMED BY DRIVER] Type: ${hazardType} at [${targetPothole.latitude}, ${targetPothole.longitude}] on ${targetPothole.roadName} by ${driverLabel}`);

        // Broadcast confirmed zone to ALL Admin Dashboards (LiveMap & Heatmaps)
        this.io?.to('dashboards').emit('pothole_updated', targetPothole);
        const confirmedPayload = {
          id: targetPothole.id,
          latitude: targetPothole.latitude,
          longitude: targetPothole.longitude,
          roadName: targetPothole.roadName,
          hazardType: targetPothole.hazardType,
          detectionCount: targetPothole.detectionCount,
          vibrationRate: targetPothole.vibrationRate,
          message: `CONFIRMED ${hazardType.replace('_', ' ')} ZONE: Verified & pinned by ${driverLabel}!`,
          timestamp: new Date().toISOString(),
        };
        this.io?.to('dashboards').emit('pothole_confirmed_zone', confirmedPayload);
        this.io?.emit('pothole_confirmed_zone', confirmedPayload);

        // Broadcast to all active fleet drivers to warn them
        this.io?.emit('pothole_broadcast', targetPothole);

        // Persist to Prisma PostgreSQL database
        try {
          const { prisma } = await import('../database/client');
          const dbAnomalyType = hazardType === 'SPEED_HUMP' ? 'CONFIRMED_SPEED_HUMP' : (hazardType === 'ROAD_DAMAGE' ? 'ROAD_DAMAGE' : 'CONFIRMED_POTHOLE_ZONE');
          const recentAnomaly = await prisma.roadAnomaly.findFirst({
            where: {
              latitude: { gte: targetPothole.latitude - 0.0005, lte: targetPothole.latitude + 0.0005 },
              longitude: { gte: targetPothole.longitude - 0.0005, lte: targetPothole.longitude + 0.0005 },
            },
          });

          if (recentAnomaly) {
            await prisma.roadAnomaly.update({
              where: { id: recentAnomaly.id },
              data: {
                detectionCount: { increment: 1 },
                lastDetected: new Date(),
                anomalyType: dbAnomalyType,
              },
            });
          } else {
            await prisma.roadAnomaly.create({
              data: {
                latitude: targetPothole.latitude,
                longitude: targetPothole.longitude,
                zShockG: targetPothole.vibrationRate || 3.0,
                anomalyType: dbAnomalyType,
                roadName: targetPothole.roadName,
                detectionCount: targetPothole.detectionCount || 3,
              },
            });
          }
        } catch (_) { }
      });

      // ── DRIVER: Fatigue / Eye-Closure (EAR) Alert ──────────────────────────
      socket.on('fatigue_alert', async (data: {
        driverId?: string;
        driverName?: string;
        fatigueType?: string;
        shiftMinutes?: number;
        earValue?: number;
        timestamp?: string;
      }) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : (data.driverId || userId);
        let existing = liveDrivers.get(effectiveUserId);
        if (!existing) {
          for (const [key, d] of liveDrivers.entries()) {
            if (key === effectiveUserId || d.driverId === effectiveUserId || (d.name && data.driverName && d.name.toLowerCase().trim() === data.driverName.toLowerCase().trim())) {
              existing = d;
              break;
            }
          }
        }

        const driverName = data.driverName ?? existing?.name ?? effectiveUserId;
        const ear = data.earValue ?? 0.18;
        const reason = data.fatigueType ?? (ear < 0.2 ? `AI Eye Aspect Ratio (${ear.toFixed(2)} < 0.20)` : "Extended Continuous Driving");

        if (existing) {
          existing.isFatigued = true;
          existing.fatigueReason = reason;
          existing.fatigueReportedAt = data.timestamp || new Date().toISOString();
          existing.status = 'warning';
          existing.alertType = 'DRIVER_FATIGUE_REST_REQUIRED';
          liveDrivers.set(existing.driverId || effectiveUserId, existing);
        }

        const alertPayload = {
          driverId: existing?.driverId || effectiveUserId,
          driverName,
          fatigueType: reason,
          earValue: ear,
          shiftMinutes: data.shiftMinutes ?? 90,
          timestamp: data.timestamp || new Date().toISOString(),
          status: 'REST_RECOMMENDED',
        };

        logger.warn(`😴 [Fatigue Engine] Driver ${driverName} (${effectiveUserId}) triggered fatigue alert: ${reason}`);

        this.io?.to('admins').emit('driver_fatigue_alert', alertPayload);
        this.io?.emit('driver_fatigue_alert', alertPayload);

        if (existing) {
          this.io?.emit('driver_telemetry_batch', [existing]);
          this.io?.to('admins').emit('driver_telemetry_batch', [existing]);
        }
      });

      // ── DRIVER: Traffic Rule Violation Alert ─────────────────────────────
      socket.on('rule_violation_alert', async (data: any) => {
        const effectiveUserId = (userId === 'mobile-driver' && data.driverId) ? data.driverId : (data.driverId || userId);
        let existing = liveDrivers.get(effectiveUserId);
        if (!existing) {
          for (const [key, d] of liveDrivers.entries()) {
            if (key === effectiveUserId || d.driverId === effectiveUserId || (d.name && data.driverName && d.name.toLowerCase().trim() === data.driverName.toLowerCase().trim())) {
              existing = d;
              break;
            }
          }
        }

        const driverName = data.driverName ?? existing?.name ?? effectiveUserId;
        const pointDeduction = data.pointsDeducted ?? (data.hit ? Math.round(data.hit * 10) : 15);
        const scoreDeduction = data.scoreDeducted ?? (data.hit ? data.hit : 2.5);

        let updatedSafetyScore = 100;
        let updatedPoints = 0;

        if (existing) {
          if (data.newSafetyScore !== undefined) {
            existing.safetyScore = data.newSafetyScore;
          } else {
            existing.safetyScore = Math.max(0, Math.round(((existing.safetyScore ?? 100) - scoreDeduction) * 10) / 10);
          }
          if (data.newPoints !== undefined) {
            existing.points = data.newPoints;
          } else {
            existing.points = Math.max(0, (existing.points ?? 0) - pointDeduction);
          }
          existing.alertType = data.ruleTitle || data.ruleType || 'SAFETY_VIOLATION';

          // Increment telemetry violation metrics
          const rType = String(data.ruleType || '').toUpperCase();
          if (rType.includes('BRAKE')) {
            existing.harshBrakingCount = (existing.harshBrakingCount || 0) + 1;
          } else if (rType.includes('TURN') || rType.includes('SWERVE')) {
            existing.sharpTurnCount = (existing.sharpTurnCount || 0) + 1;
          } else if (rType.includes('SPEED')) {
            existing.overspeedCount = (existing.overspeedCount || 0) + 1;
          } else if (rType.includes('ACCEL') || rType.includes('LAUNCH')) {
            existing.harshAccelerationCount = (existing.harshAccelerationCount || 0) + 1;
          }

          if (!existing.recentEvents) existing.recentEvents = [];

          liveDrivers.set(existing.driverId || effectiveUserId, existing);
          updatedSafetyScore = existing.safetyScore ?? 100;
          updatedPoints = existing.points ?? 0;
        }

        const violationPayload = {
          id: `rule-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          driverId: effectiveUserId,
          driverName: driverName,
          ruleType: data.ruleType || 'RULE_BREACH',
          ruleTitle: data.ruleTitle || 'Traffic Rule Breach',
          severity: data.severity || 'high',
          pointsDeducted: pointDeduction,
          scoreDeducted: scoreDeduction,
          newSafetyScore: updatedSafetyScore,
          newPoints: updatedPoints,
          latitude: data.latitude ?? existing?.latitude ?? 12.7749,
          longitude: data.longitude ?? existing?.longitude ?? 75.2023,
          speed: data.speed ?? existing?.speed ?? 0,
          speedLimit: data.speedLimit ?? 30,
          roadType: data.roadType || 'City Road',
          roadName: data.roadName || 'Main Corridor',
          description: data.description || `Safety Infraction: ${driverName} reported ${data.ruleTitle || 'Breach'} (-${pointDeduction} pts). Current Score: ${updatedSafetyScore}%`,
          timestamp: data.timestamp || new Date().toISOString(),
        };

        if (existing) {
          if (!existing.recentEvents) existing.recentEvents = [];
          existing.recentEvents.unshift(violationPayload);
          if (existing.recentEvents.length > 50) existing.recentEvents.pop();
          liveDrivers.set(existing.driverId || effectiveUserId, existing);

          // Dispatch updated driver telemetry with lower score and event counts
          this.io?.to('dashboards').emit('driver_location_update', existing);
          this.io?.emit('driver_location_update', existing);
        }

        logger.warn(`⚠️ RULE VIOLATION from driver ${effectiveUserId} (${driverName}): [${violationPayload.ruleType}] ${violationPayload.ruleTitle} on ${violationPayload.roadName} | Deduction: -${pointDeduction} pts, Score now: ${updatedSafetyScore}%`);

        // Broadcast to Admin dashboards alert section & org
        this.io?.to('dashboards').emit('rule_violation_alert', violationPayload);
        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        this.io?.to(orgRoom).emit('rule_violation_alert', violationPayload);

        // Targeted emission to the specific driver only (prevents other drivers vibrating)
        if (effectiveUserId && effectiveUserId !== 'ALL') {
          this.io?.to(`user:${effectiveUserId}`).emit('rule_violation_alert', violationPayload);
          if (driverName) {
            this.io?.to(`user:${driverName}`).emit('rule_violation_alert', violationPayload);
          }
        } else {
          this.io?.to('user:mobile-driver').emit('rule_violation_alert', violationPayload);
        }

        // Async persist event & score deduction to database
        try {
          const { prisma } = await import('../database/client');
          const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
          const q: any[] = [];
          if (isUuid(effectiveUserId)) q.push({ id: effectiveUserId }, { userId: effectiveUserId });
          if (data.driverName && data.driverName.trim().length > 2) {
            const firstName = data.driverName.trim().split(' ')[0];
            q.push({ user: { firstName: { equals: firstName, mode: 'insensitive' } } });
          }
          if (q.length > 0) {
            const drv = await prisma.driver.findFirst({ where: { OR: q }, include: { user: true } });
            if (drv) {
              const newScore = Math.max(0, Math.round(updatedSafetyScore));
              const newXp = Math.max(0, updatedPoints || (drv.xp - pointDeduction));
              await prisma.driver.update({
                where: { id: drv.id },
                data: { safetyScore: newScore, xp: newXp }
              });

              const resolvedOrgId = drv.user?.organizationId || (organizationId && isUuid(organizationId) ? organizationId : null);
              if (resolvedOrgId) {
                // Map eventType enum
                let evType: any = 'HARSH_BRAKING';
                const rType = String(violationPayload.ruleType).toUpperCase();
                if (rType.includes('BRAKE')) evType = 'HARSH_BRAKING';
                else if (rType.includes('ACCEL') || rType.includes('LAUNCH')) evType = 'RAPID_ACCELERATION';
                else if (rType.includes('TURN') || rType.includes('SWERVE')) evType = 'SHARP_TURN';
                else if (rType.includes('SPEED')) evType = 'OVERSPEED';
                else if (rType.includes('CRASH')) evType = 'CRASH';

                let evSev: any = 'HIGH';
                const sStr = String(violationPayload.severity).toUpperCase();
                if (sStr.includes('LOW')) evSev = 'LOW';
                else if (sStr.includes('MED')) evSev = 'MEDIUM';
                else evSev = 'HIGH';

                await prisma.event.create({
                  data: {
                    driverId: drv.id,
                    organizationId: resolvedOrgId,
                    eventType: evType,
                    severity: evSev,
                    latitude: Number(violationPayload.latitude) || 12.7749,
                    longitude: Number(violationPayload.longitude) || 75.2023,
                    sensorValues: {
                      speed: violationPayload.speed,
                      speedLimit: violationPayload.speedLimit,
                      roadName: violationPayload.roadName,
                      ruleTitle: violationPayload.ruleTitle,
                      pointsDeducted: pointDeduction,
                    }
                  }
                }).catch(() => { });
              }
            }
          }
        } catch (_) { }
      });

      // ── ADMIN: Voice / Intercom Broadcast Dispatch ───────────────────────
      socket.on('admin_voice_broadcast', (data: { message: string; priority?: string; targetGroup?: string; region?: string; adminName?: string; driverId?: string; driverName?: string; targetDriverId?: string; targetDriverName?: string }) => {
        logger.info(`[VOICE BROADCAST] Admin dispatch: "${data.message}" | Priority: ${data.priority || 'WARNING'}`);
        const targetId = data.driverId || data.targetDriverId;
        const targetName = data.driverName || data.targetDriverName;
        const payload = {
          message: data.message,
          priority: data.priority || 'WARNING',
          targetGroup: data.targetGroup || 'ALL',
          region: data.region || 'ALL',
          adminName: data.adminName || 'Fleet Command HQ',
          driverId: targetId,
          driverName: targetName,
          timestamp: new Date().toISOString(),
        };

        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        this.io?.to(orgRoom).to('dashboards').emit('admin_voice_broadcast', payload);

        // If targeted to a specific driver, DO NOT broadcast to all drivers!
        if (targetId && targetId !== 'ALL' && targetId !== 'ALL_CLIENTS') {
          this.io?.to(`user:${targetId}`).emit('admin_voice_broadcast', payload);
          if (targetName) {
            this.io?.to(`user:${targetName}`).emit('admin_voice_broadcast', payload);
          }
        } else {
          this.io?.to('user:mobile-driver').emit('admin_voice_broadcast', payload);
          this.io?.emit('admin_voice_broadcast', payload);
        }
      });



      // ── DYNAMIC TRAFFIC FLOW & SPEED LIMIT CONTROLLER ─────────────────────
      const handleSetTrafficCondition = (data: { level?: 'CLEAR' | 'MODERATE' | 'HEAVY'; corridorId?: string; speedLimit?: number; roadName?: string; delayMinutes?: number; driverId?: string }) => {
        const level = data.level || 'MODERATE';
        const speedLimit = data.speedLimit ?? (level === 'HEAVY' ? 20 : (level === 'MODERATE' ? 35 : 50));
        const delayMinutes = data.delayMinutes ?? (level === 'HEAVY' ? 12 : (level === 'MODERATE' ? 4 : 0));
        const color = level === 'HEAVY' ? '#ef4444' : (level === 'MODERATE' ? '#f59e0b' : '#10b981');

        if (data.corridorId) {
          const corridor = liveTrafficCorridors.find(c => c.id === data.corridorId);
          if (corridor) {
            corridor.level = level;
            corridor.speedLimit = speedLimit;
            corridor.currentSpeed = level === 'HEAVY' ? 15 : (level === 'MODERATE' ? 32 : 48);
            corridor.delayMinutes = delayMinutes;
            corridor.color = color;
            corridor.updatedAt = new Date().toISOString();
          }
        } else {
          liveTrafficCorridors.forEach(c => {
            c.level = level;
            c.speedLimit = speedLimit;
            c.currentSpeed = level === 'HEAVY' ? 15 : (level === 'MODERATE' ? 32 : 48);
            c.delayMinutes = delayMinutes;
            c.color = color;
            c.updatedAt = new Date().toISOString();
          });
        }

        const payload = {
          level,
          trafficLevel: level,
          speedLimit,
          delayMinutes,
          color,
          roadName: data.roadName || 'Main Corridor',
          corridors: liveTrafficCorridors,
          timestamp: new Date().toISOString(),
        };

        logger.info(`🚦 DYNAMIC TRAFFIC BROADCAST: Level [${level}], Speed Limit [${speedLimit} km/h], Delay [${delayMinutes}m] on ${payload.roadName}`);

        // Broadcast to all clients (dashboards, web portals, mobile drivers)
        this.io?.emit('traffic_condition_update', payload);
        this.io?.emit('traffic_update', payload);
        this.io?.emit('traffic_snapshot', liveTrafficCorridors);

        if (data.driverId) {
          this.io?.to(`driver:${data.driverId}`).emit('traffic_condition_update', payload);
          this.io?.to(data.driverId).emit('traffic_condition_update', payload);
        }
      };

      socket.on('set_traffic_condition', handleSetTrafficCondition);
      socket.on('admin_set_traffic_condition', handleSetTrafficCondition);

      socket.on('get_traffic', () => {
        socket.emit('traffic_snapshot', liveTrafficCorridors);
      });

      socket.on('get_geofences', () => {
        socket.emit('geofences_sync', liveGeofences);
      });


      // ── Heartbeat ping/pong ───────────────────────────────────────────────
      socket.on('ping', () => socket.emit('pong', { ts: Date.now() }));

      socket.on('disconnect', () => {
        logger.info(`Socket disconnected: ${socket.id} (User ${userId})`);
        const current = this.userSockets.get(userId) || [];
        this.userSockets.set(
          userId,
          current.filter((id) => id !== socket.id)
        );

        // Mark driver offline and notify dashboard
        const effectiveId = socket.data?.user?.userId || userId;
        const driverId = (socket.data?.user as any)?.driverId;
        const cleanName = ((socket.data?.user as any)?.firstName || socket.data?.user?.email || '').toLowerCase().trim();

        for (const [key, d] of liveDrivers.entries()) {
          const dUserId = (d.userId || '').toLowerCase().trim();
          const dDriverId = (d.driverId || d.id || '').toLowerCase().trim();
          const dName = (d.name || d.driverName || '').toLowerCase().trim();
          if (
            key === effectiveId ||
            key === userId ||
            (dUserId && dUserId === userId.toLowerCase()) ||
            (driverId && dDriverId === driverId.toLowerCase()) ||
            (cleanName && dName === cleanName)
          ) {
            d.isOnline = false;
            d.status = 'offline';
            d.speed = 0;
            liveDrivers.set(key, d);
          }
        }

        const orgRoom = `org:${organizationId ?? 'demo-org'}`;
        this.io?.to(orgRoom).to('dashboards').emit('driver_location_update', {
          driverId: effectiveId,
          status: 'offline',
          isOnline: false,
          speed: 0,
          timestamp: new Date().toISOString(),
        });
        this.io?.to('dashboards').emit('live_snapshot', this.getLiveDrivers());
      });
    });
  }

  /** Send a vibration/alert command from admin to a specific driver */
  sendVibrationAlert(driverId: string, message: string, level: 'info' | 'warning' | 'critical' = 'warning') {
    if (!this.io) return;
    this.io.to(`user:${driverId}`).emit('vibration_alert', {
      message,
      level,
      timestamp: new Date().toISOString(),
    });
    logger.info(`Vibration alert sent to driver ${driverId}: [${level}] ${message}`);
  }

  broadcastToOrg(organizationId: string, eventName: string, data: any) {
    if (!this.io) {
      logger.error('Socket server is uninitialized.');
      return;
    }
    this.io.to(`org:${organizationId}`).to('dashboards').emit(eventName, data);
  }

  sendToUser(userId: string, eventName: string, data: any) {
    if (!this.io) {
      logger.error('Socket server is uninitialized.');
      return;
    }
    // Send to specific user room and any alias rooms
    this.emitToDriverAliases(userId, eventName, data);
    // Broadcast job_assigned to all connected clients so demo drivers (web or mobile) catch it
    if (eventName === 'job_assigned') {
      this.io.emit('job_assigned', data);
    }
  }

  emitToDriverAliases(targetIdOrName: string, eventName: string, data: any) {
    if (!this.io) return;
    const lower = (targetIdOrName || '').toLowerCase().trim();
    if (!lower) return;

    // Direct room emit
    this.io.to(`user:${targetIdOrName}`).emit(eventName, data);

    // Also look up in liveDrivers to find associated IDs, names, and userIds
    for (const [id, d] of liveDrivers.entries()) {
      const dId = (d.id || '').toLowerCase().trim();
      const dDriverId = (d.driverId || '').toLowerCase().trim();
      const dUserId = ((d as any).userId || '').toLowerCase().trim();
      const dName = (d.name || d.driverName || '').toLowerCase().trim();

      if (
        lower === id.toLowerCase() ||
        lower === dId ||
        lower === dDriverId ||
        lower === dUserId ||
        (dName && (lower === dName || lower.includes(dName) || dName.includes(lower)))
      ) {
        if (d.id) this.io.to(`user:${d.id}`).emit(eventName, data);
        if (d.driverId && d.driverId !== d.id) this.io.to(`user:${d.driverId}`).emit(eventName, data);
        if ((d as any).userId) this.io.to(`user:${(d as any).userId}`).emit(eventName, data);
        if (d.name) this.io.to(`user:${d.name}`).emit(eventName, data);
        if (d.driverName && d.driverName !== d.name) this.io.to(`user:${d.driverName}`).emit(eventName, data);
      }
    }
  }

  getLivePotholes(): LivePothole[] {
    return livePotholes;
  }

  getLiveGeofences(): LiveGeofence[] {
    return liveGeofences;
  }

  getLiveDrivers(organizationId?: string): LiveDriver[] {
    const now = Date.now();
    for (const [id, d] of liveDrivers.entries()) {
      const dName = (d.name || d.driverName || '').toLowerCase();
      const dId = (d.id || d.driverId || id || '').toLowerCase();
      if (
        id === 'agent-x' || d.driverId === 'agent-x' ||
        dId === 'drv-unassigned' || dName.includes('unassigned') || dId.includes('unassigned')
      ) {
        liveDrivers.delete(id);
        continue;
      }
      if ((d as any).isAutonomous || id.startsWith('DRV-')) {
        continue;
      }
      const elapsedMs = now - new Date(d.lastSeen).getTime();
      // In Dead Zone (ghat road / cellular loss), mobile buffers up to 15 minutes
      if (elapsedMs > 25000 && elapsedMs <= 900000) {
        d.isOnline = false;
        d.speed = 0;
        if (d.status !== 'emergency') {
          d.status = 'offline';
        }
        if (!(d as any).isExplicitDeadZone) {
          d.isDeadZone = false;
        }
      } else if (elapsedMs > 900000 && !(d as any).isSyncedFleet) {
        // Purge after 15 minutes of complete inactivity
        liveDrivers.delete(id);
      }
    }
    const all = Array.from(liveDrivers.values());
    // Deduplicate by driver name or driverId so admin dashboard shows exactly 1 per actual driver
    const uniqueMap = new Map<string, LiveDriver>();
    for (const d of all) {
      const key = (d.name || d.driverId || d.id || '').toLowerCase().trim();
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, d);
      }
    }
    const unique = Array.from(uniqueMap.values());
    if (!organizationId) return unique;
    return unique.filter((d) => d.organizationId === organizationId);
  }

  getDrivers(organizationId?: string): LiveDriver[] {
    return this.getLiveDrivers(organizationId);
  }

  getIO(): Server | null {
    return this.io;
  }

  emitToDashboards(eventName: string, data: any) {
    if (!this.io) {
      logger.warn(`Cannot emit ${eventName}: socket server uninitialized.`);
      return;
    }
    logger.info(`[Socket Broadcast -> Dashboards] Event: ${eventName}`);
    this.io.to('dashboards').emit(eventName, data);
    this.io.emit(eventName, data);
  }

  async syncFleetDriversFromDatabase() {
    try {
      const dbDrivers = await prisma.driver.findMany({
        include: {
          user: true,
          vehicleAssignments: {
            include: { vehicle: true },
            where: { unassignedAt: null },
          },
        },
      });

      // Retain autonomous demo fleet, clear old dynamic keys
      for (const [key, d] of liveDrivers.entries()) {
        if (!(d as any).isAutonomous && !key.startsWith('DRV-')) {
          liveDrivers.delete(key);
        }
      }

      if (!dbDrivers || dbDrivers.length === 0) {
        if (this.io) {
          this.io.to('dashboards').emit('live_snapshot', []);
        }
        logger.info('Fleet drivers synchronized: 0 active drivers.');
        return;
      }

      dbDrivers.forEach((driver, idx) => {
        const user = driver.user;
        const zoneStr = (user.zone || 'puttur_taluk').toLowerCase();

        const PUTTUR_SPREADS = [
          { lat: 12.7780, lng: 75.2040 }, // Center: Nehru Nagar / VCET Main Campus
          { lat: 12.8250, lng: 75.2150 }, // Far North: Kabaka - Peraje Highway Link
          { lat: 12.7200, lng: 75.2250 }, // Far South: Sampya - Kemminje Corridor
          { lat: 12.7680, lng: 75.2650 }, // Far East: Narimogru - Shanthigodu Link
          { lat: 12.7550, lng: 75.1450 }, // Far West: Mudnur - Kula Bypass
          { lat: 12.7480, lng: 75.2180 }, // South East: Parladka Suburb / Industrial
        ];
        const assignedSpread = PUTTUR_SPREADS[idx % PUTTUR_SPREADS.length];
        let baseLat = assignedSpread.lat;
        let baseLng = assignedSpread.lng;
        let regionId = 'puttur_taluk';

        if (zoneStr.includes('mangaluru') || zoneStr.includes('mangalore')) {
          baseLat = 12.9141;
          baseLng = 74.8560;
          regionId = 'mangaluru_taluk';
        } else if (zoneStr.includes('bengaluru') || zoneStr.includes('bangalore') || zoneStr.includes('indiranagar')) {
          baseLat = 12.9716;
          baseLng = 77.5946;
          regionId = 'bengaluru_urban';
        } else if (zoneStr.includes('udupi') || zoneStr.includes('manipal')) {
          baseLat = 13.3409;
          baseLng = 74.7421;
          regionId = 'udupi_taluk';
        }

        const hasRealCoords = Boolean(driver.latitude && driver.latitude !== 0 && driver.longitude && driver.longitude !== 0);
        const lat = (hasRealCoords && driver.latitude !== null) ? driver.latitude : baseLat;
        const lng = (hasRealCoords && driver.longitude !== null) ? driver.longitude : baseLng;

        const assignment = driver.vehicleAssignments?.[0]?.vehicle;
        const vTypeRaw = assignment?.vehicleType ? String(assignment.vehicleType).toLowerCase() : '';
        const emailLower = (user.email || '').toLowerCase();
        const badges = (driver.badges || []) as string[];
        const appliedBadge = badges.find(b => b.startsWith('applied_vehicle:'))?.replace('applied_vehicle:', '').toLowerCase() || '';
        const appliedModel = badges.find(b => b.startsWith('applied_vehicle_name:'))?.replace('applied_vehicle_name:', '').toLowerCase() || '';

        let vehicleType = 'car';
        if (appliedBadge.includes('scoot') || vTypeRaw.includes('scooter') || appliedModel.includes('activa') || appliedModel.includes('dio') || appliedModel.includes('jupiter') || emailLower.includes('scooter')) {
          vehicleType = 'scooter';
        } else if (appliedBadge.includes('bike') || appliedBadge.includes('motorcycle') || vTypeRaw.includes('motorcycle') || vTypeRaw.includes('bike') || appliedModel.includes('pulsar') || appliedModel.includes('splendor') || emailLower.includes('bike')) {
          vehicleType = 'bike';
        } else if (appliedBadge.includes('auto') || appliedBadge.includes('rickshaw') || appliedBadge.includes('3-wheel') || vTypeRaw.includes('auto') || emailLower.includes('auto')) {
          vehicleType = 'auto';
        } else if (appliedBadge.includes('truck') || appliedBadge.includes('van') || appliedBadge.includes('pickup') || vTypeRaw.includes('truck') || vTypeRaw.includes('van') || emailLower.includes('van') || emailLower.includes('truck')) {
          vehicleType = 'truck';
        }

        const plate = assignment?.licensePlate || driver.licenseNumber || `KA-19-DRV-${100 + idx}`;
        const name = `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Fleet Driver';

        liveDrivers.set(driver.id, {
          id: driver.id,
          driverId: driver.id,
          userId: user.id,
          name,
          driverName: name,
          organizationId: user.organizationId || 'demo-org',
          latitude: lat,
          longitude: lng,
          speed: 0,
          heading: 0,
          status: 'offline',
          lastSeen: driver.lastSeen ? driver.lastSeen.toISOString() : new Date().toISOString(),
          isOnline: false,
          safetyScore: driver.safetyScore || 100,
          regionId,
          region: user.zone || 'Puttur Taluk',
          vehicleType,
          appliedVehicle: appliedBadge || vehicleType,
          vehiclePlate: plate,
          vehicleId: plate,
          phone: user.phoneNumber || '',
          email: user.email,
          isSyncedFleet: true,
        });
      });

      logger.info(`✅ Synchronized ${liveDrivers.size} fleet drivers into live tracking engine.`);
      if (this.io) {
        const snapshot = this.getLiveDrivers();
        this.io.to('dashboards').emit('live_snapshot', snapshot);
      }
    } catch (err) {
      logger.warn('Failed to sync fleet drivers from database:', err);
    }
  }

  removeDriver(driverId: string) {
    if (!driverId) return;
    const target = (driverId || '').toLowerCase().trim();
    const cleanTarget = target.replace(/^drv-/i, '').replace(/[-_]/g, ' ').trim();
    terminatedDriverIds.add(target);
    if (cleanTarget) terminatedDriverIds.add(cleanTarget);

    for (const [key, d] of liveDrivers.entries()) {
      const kLow = key.toLowerCase().trim();
      const dId = (d.id || '').toLowerCase().trim();
      const dDrvId = (d.driverId || '').toLowerCase().trim();
      const dUserId = (d.userId || '').toLowerCase().trim();
      const dName = (d.name || d.driverName || '').toLowerCase().trim();
      const dEmail = (d.email || '').toLowerCase().trim();

      if (
        kLow === target ||
        dId === target ||
        dDrvId === target ||
        dUserId === target ||
        dName === target ||
        (cleanTarget && dName.includes(cleanTarget)) ||
        dEmail === target
      ) {
        liveDrivers.delete(key);
        if (d.driverId) terminatedDriverIds.add(d.driverId.toLowerCase().trim());
        if (d.userId) terminatedDriverIds.add(d.userId.toLowerCase().trim());
        if (d.id) terminatedDriverIds.add(d.id.toLowerCase().trim());
        if (d.email) terminatedDriverIds.add(d.email.toLowerCase().trim());
        if (d.name) terminatedDriverIds.add(d.name.toLowerCase().trim());
      }
    }
    liveDrivers.delete(driverId);

    if (this.io) {
      const terminationPayload = {
        driverId,
        reason: 'Account deactivated and permanently deleted from fleet registry by Admin.',
        timestamp: new Date().toISOString()
      };
      this.io.to(`user:${driverId}`).emit('driver_account_terminated', terminationPayload);
      this.io.to(`user:${target}`).emit('driver_account_terminated', terminationPayload);
      if (cleanTarget) this.io.to(`user:${cleanTarget}`).emit('driver_account_terminated', terminationPayload);

      this.io.to('dashboards').emit('driver_removed', { driverId });
      this.io.emit('driver_removed', { driverId });
      const currentSnap = this.getLiveDrivers();
      this.io.to('dashboards').emit('live_snapshot', currentSnap);
      this.io.emit('live_snapshot', currentSnap);
    }
  }
}

export const socketManager = new SocketManager();
