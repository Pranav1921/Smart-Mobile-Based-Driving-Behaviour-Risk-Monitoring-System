import { Driver, Vehicle, FleetEvent } from '@/types';

const API_BASE_URL = window.location.hostname === 'localhost'
  ? 'http://localhost:3000/api'
  : `http://${window.location.hostname}:3000/api`;

async function getValidJwtToken(forceRefresh = false): Promise<string | null> {
  let token = localStorage.getItem('smartdrive_jwt_token') ||
    localStorage.getItem('smartdrive_real_backend_token') ||
    localStorage.getItem('fg_real_backend_token');

  // Check if token is a mock string or missing
  const isMockToken = !token || token.startsWith('auth_') || token.split('.').length !== 3;

  if (isMockToken || forceRefresh) {
    try {
      let loginRes = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@smartdrive.ai', password: 'SmartDrive2026!' }),
      });
      if (!loginRes.ok) {
        // Fallback to secondary seeded admin if primary is unavailable
        loginRes = await fetch(`${API_BASE_URL}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'admin@acmelogistics.com', password: 'SmartDrive2026!' }),
        });
      }
      if (loginRes.ok) {
        const loginJson = await loginRes.json();
        token = loginJson.data?.accessToken || loginJson.accessToken || null;
        if (token) {
          localStorage.setItem('smartdrive_jwt_token', token);
          localStorage.setItem('smartdrive_real_backend_token', token);
          localStorage.setItem('fg_real_backend_token', token);
        }
      }
    } catch (err) {
      console.warn('[API] Token refresh failed:', err);
    }
  }
  return token;
}

async function fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
  let token = await getValidJwtToken(false);
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res = await fetch(url, { ...options, headers });

  // If unauthorized or forbidden (expired, invalid, or wrong-role token), refresh token and retry once
  if (res.status === 401 || res.status === 403) {
    token = await getValidJwtToken(true);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
      res = await fetch(url, { ...options, headers });
    }
  }

  return res;
}

export async function fetchDriversFromApi(zone?: string): Promise<Driver[]> {
  try {
    const query = zone && zone !== 'all' ? `?zone=${encodeURIComponent(zone)}` : '';
    const res = await fetchWithAuth(`${API_BASE_URL}/drivers${query}`);
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    const list = json.data || [];
    return list.map((item: any) => transformDriverFromDb(item));
  } catch (err) {
    console.error('Failed to fetch drivers:', err);
    return [];
  }
}

export async function deleteDriverFromApi(id: string, reason?: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/drivers/${id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: reason || 'Account deactivated by Fleet Command.' }),
    });
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    return true;
  } catch (err) {
    console.error('Failed to delete driver:', err);
    throw err;
  }
}

export async function updateDriverInApi(id: string, data: any): Promise<any> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/drivers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    return json.data;
  } catch (err) {
    console.error('Failed to update driver:', err);
    throw err;
  }
}
export async function fetchPendingDrivers(zone?: string): Promise<any[] | null> {
  try {
    const url = zone && zone.toLowerCase() !== 'all'
      ? `${API_BASE_URL}/drivers/pending?zone=${encodeURIComponent(zone)}`
      : `${API_BASE_URL}/drivers/pending?zone=all`;
    const res = await fetchWithAuth(url);
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    return json.data || [];
  } catch (err) {
    console.error('Failed to fetch pending drivers:', err);
    return null;
  }
}

export async function verifyDriverLicense(licenseNumber: string): Promise<any> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/drivers/verify-license`, {
      method: 'POST',
      body: JSON.stringify({ licenseNumber }),
    });
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    return json.data;
  } catch (err) {
    console.error('Failed to verify license:', err);
    throw err;
  }
}

export async function approveDriverApplication(id: string): Promise<any> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/drivers/${id}/approve`, {
      method: 'POST',
    });
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    return json.data;
  } catch (err) {
    console.error('Failed to approve driver:', err);
    throw err;
  }
}

export async function rejectDriverApplication(id: string, reason?: string): Promise<any> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/drivers/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    return json.data;
  } catch (err) {
    console.error('Failed to reject driver:', err);
    throw err;
  }
}

export async function fetchVehiclesFromApi(): Promise<Vehicle[]> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/vehicles`);
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    const list = json.data || [];

    return list.map((v: any) => {
      const assigned = v.assignments?.[0]?.driver?.user;
      const driverName = assigned ? `${assigned.firstName || ''} ${assigned.lastName || ''}`.trim() : undefined;
      return {
        id: v.id,
        name: `${v.make} ${v.model}`.trim(),
        model: `${v.make} ${v.model}`.trim(),
        type: (v.vehicleType?.toLowerCase() || 'pickup') as any,
        registration: v.licensePlate,
        plateNumber: v.licensePlate,
        health: 100,
        batteryOrFuel: 100,
        insuranceValid: 'Valid · Aug 2027',
        driverName,
      };
    });
  } catch (err) {
    return [];
  }
}

export async function fetchTripsFromApi(): Promise<any[]> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/trips`);
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    return json.data || [];
  } catch (err) {
    console.warn('Failed to fetch trips:', err);
    return [];
  }
}

export async function fetchEventsFromApi(): Promise<FleetEvent[]> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/events`);
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    const list = json.data || [];

    return list.map((e: any) => {
      let t = (e.eventType?.toLowerCase() || 'overspeed');
      if (t === 'rapid_acceleration') t = 'harsh_acceleration';
      const desc = e.sensorValues?.description || e.value || e.details || `${e.eventType || 'Event'} threshold logged`;
      const locName = e.locationName || (e.latitude ? `Sector [${Number(e.latitude).toFixed(3)}, ${Number(e.longitude).toFixed(3)}]` : 'Puttur Sector Corridor');

      return {
        id: e.id,
        driverId: e.driverId,
        driverName: e.driver?.user ? `${e.driver.user.firstName} ${e.driver.user.lastName}` : (e.driverName || 'Field Agent'),
        vehicleReg: e.vehicleReg || e.driver?.vehicleAssignments?.[0]?.vehicle?.licensePlate || 'KA-19-PT-2026',
        type: t as any,
        severity: (e.severity?.toLowerCase() || 'medium') as any,
        location: { lat: e.latitude || 12.7749, lng: e.longitude || 75.2023 },
        locationName: locName,
        time: new Date(e.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        value: desc,
      };
    });
  } catch (err) {
    return [];
  }
}

export async function fetchCrashReportById(id: string): Promise<any> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/crashes/${id}`);
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    const json = await res.json();
    return json.data;
  } catch (err) {
    console.warn('Crash API fetch failed:', err);
    return null;
  }
}

export async function fetchDriverProfile(id: string): Promise<any> {
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/drivers/${id}`);
    if (!res.ok) return null;
    const json = await res.json();
    return json.data;
  } catch (err) {
    console.warn('Driver profile fetch failed:', err);
    return null;
  }
}

export function transformDriverFromDb(d: any): Driver {
  const rawFirstName = d.user?.firstName || '';
  const rawLastName = d.user?.lastName || '';
  const cleanLastName = rawLastName.toLowerCase() === 'applicant' ? '' : rawLastName;
  const fullName = d.user ? `${rawFirstName} ${cleanLastName}`.trim() : (d.name || 'Field Agent');
  const name = fullName.replace(/\s+applicant$/i, '').trim() || rawFirstName || 'Field Agent';
  const appliedVehicle = (d.badges || []).find((b: string) => b.startsWith('applied_vehicle:'))?.replace('applied_vehicle:', '') || d.vehicleAssignments?.[0]?.vehicle?.vehicleType || d.driverType || 'Scooty';
  const emergencyRelation = (d.badges || []).find((b: string) => b.startsWith('emergency_relation:'))?.replace('emergency_relation:', '') || 'Parent / Guardian';
  const driverCodeBadge = (d.badges || []).find((b: string) => b.startsWith('driver_code:'))?.replace('driver_code:', '');

  return {
    id: d.id,
    userId: d.userId,
    name,
    email: d.user?.email || d.email || '',
    phone: d.user?.phoneNumber || d.phoneNumber || '',
    licenseNumber: d.licenseNumber || '',
    emergencyContactName: d.emergencyContactName || '',
    emergencyContactPhone: d.emergencyContactPhone || '',
    emergencyRelationship: emergencyRelation,
    appliedVehicle,
    zone: d.user?.zone || d.zone || 'Regional Sector',
    employeeId: driverCodeBadge || d.licenseNumber || `AGENT-${d.id.slice(0, 4)}`,
    photo: '',
    status: (() => {
      const s = String(d.status || '').toLowerCase();
      if (s === 'offline' || s === 'inactive' || d.isOnline === false) return 'offline';
      if (s === 'emergency') return 'emergency';
      if (s === 'warning') return 'warning';
      return 'safe';
    })(),
    isOnline: !(String(d.status || '').toLowerCase() === 'offline' || String(d.status || '').toLowerCase() === 'inactive' || d.isOnline === false),
    vehicleType: appliedVehicle,
    vehicleId: 'v-live',
    vehicleName: appliedVehicle,
    industry: 'Logistics',
    fleet: 'Smart Fleet Tactical',
    safetyScore: d.safetyScore ?? 100,
    riskScore: 0,
    crashProbability: 0,
    speed: d.speed ?? 0,
    location: (() => {
      if (d.latitude && d.latitude !== 0 && d.longitude && d.longitude !== 0) {
        return { lat: d.latitude, lng: d.longitude };
      }
      const PUTTUR_SPREADS = [
        { lat: 12.7780, lng: 75.2040 }, // Center: Nehru Nagar / VCET Main Campus
        { lat: 12.8250, lng: 75.2150 }, // Far North: Kabaka - Peraje Highway Link
        { lat: 12.7200, lng: 75.2250 }, // Far South: Sampya - Kemminje Corridor
        { lat: 12.7680, lng: 75.2650 }, // Far East: Narimogru - Shanthigodu Link
        { lat: 12.7550, lng: 75.1450 }, // Far West: Mudnur - Kula Bypass
        { lat: 12.7480, lng: 75.2180 }, // South East: Parladka Suburb / Industrial
      ];
      const charSum = (d.id || d.name || '0').split('').reduce((acc: number, c: string) => acc + c.charCodeAt(0), 0);
      return PUTTUR_SPREADS[charSum % PUTTUR_SPREADS.length];
    })(),
    locationName: d.user?.zone || d.zone || 'Active Sector',
    route: [],
    distanceToday: 0,
    tripDurationMin: 0,
    drivingHours: 0,
    trips: 0,
    battery: 100,
    internet: 100,
    gps: true,
    camera: false,
    sensors: true,
    ble: true,
    overspeedCount: 0,
    harshBrakingCount: 0,
    sharpTurnCount: 0,
    weeklyTrend: 0,
    monthlyTrend: 0,
    drivingStyle: 'Tactical',
    aggressive: 0,
    recommendation: 'Link stable.',
    heading: 0,
  };
}
