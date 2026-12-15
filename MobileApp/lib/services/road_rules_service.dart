import 'dart:math';
import '../providers/trip_provider.dart';

enum RoadType {
  mainRoad,
  oneWay,
  schoolZone,
  hospitalZone,
  residential,
  highway,
}

class RoadRuleViolation {
  final String id;
  final String ruleType; // 'ONE_WAY_BREACH', 'SCHOOL_ZONE_SPEEDING', 'HOSPITAL_ZONE_NOISE', 'SPEED_LIMIT_EXCEEDED', 'HARSH_MANEUVER'
  final String ruleTitle;
  final String description;
  final String severity; // 'critical', 'high', 'medium', 'low'
  final double speed;
  final double speedLimit;
  final String roadType;
  final String roadName;
  final double lat;
  final double lng;
  final DateTime timestamp;

  RoadRuleViolation({
    required this.id,
    required this.ruleType,
    required this.ruleTitle,
    required this.description,
    required this.severity,
    required this.speed,
    required this.speedLimit,
    required this.roadType,
    required this.roadName,
    required this.lat,
    required this.lng,
    DateTime? timestamp,
  }) : timestamp = timestamp ?? DateTime.now();
}

class PotholeHazard {
  final String id;
  final double lat;
  final double lng;
  final double intensity; // 0.0 to 1.0
  final double vibrationRate;
  final String roadName;
  final String? reportedBy;
  final int detectionCount;
  final String status; // 'REPORTED', 'VERIFIED', 'CONFIRMED'
  final String hazardType; // 'POTHOLE', 'SPEED_HUMP', 'ROAD_DAMAGE'
  final bool confirmedByDriver;
  final DateTime timestamp;

  PotholeHazard({
    required this.id,
    required this.lat,
    required this.lng,
    required this.intensity,
    required this.vibrationRate,
    required this.roadName,
    this.reportedBy,
    this.detectionCount = 1,
    this.status = 'REPORTED',
    this.hazardType = 'POTHOLE',
    this.confirmedByDriver = false,
    DateTime? timestamp,
  }) : timestamp = timestamp ?? DateTime.now();

  PotholeHazard copyWith({
    String? id,
    double? lat,
    double? lng,
    double? intensity,
    double? vibrationRate,
    String? roadName,
    String? reportedBy,
    int? detectionCount,
    String? status,
    String? hazardType,
    bool? confirmedByDriver,
    DateTime? timestamp,
  }) {
    return PotholeHazard(
      id: id ?? this.id,
      lat: lat ?? this.lat,
      lng: lng ?? this.lng,
      intensity: intensity ?? this.intensity,
      vibrationRate: vibrationRate ?? this.vibrationRate,
      roadName: roadName ?? this.roadName,
      reportedBy: reportedBy ?? this.reportedBy,
      detectionCount: detectionCount ?? this.detectionCount,
      status: status ?? this.status,
      hazardType: hazardType ?? this.hazardType,
      confirmedByDriver: confirmedByDriver ?? this.confirmedByDriver,
      timestamp: timestamp ?? this.timestamp,
    );
  }

  factory PotholeHazard.fromJson(Map<String, dynamic> json) {
    final count = (json['detectionCount'] as num?)?.toInt() ?? 1;
    final stat = json['status']?.toString() ?? (count >= 3 ? 'CONFIRMED' : count == 2 ? 'VERIFIED' : 'REPORTED');
    final rawType = (json['hazardType']?.toString() ?? 'POTHOLE').toUpperCase();
    final type = rawType.contains('HUMP') ? 'SPEED_HUMP' : (rawType.contains('DAMAGE') || rawType.contains('DESTRUCTION') ? 'ROAD_DAMAGE' : 'POTHOLE');
    final confirmed = json['confirmedByDriver'] == true || stat == 'CONFIRMED';
    return PotholeHazard(
      id: json['id']?.toString() ?? 'pot-${DateTime.now().millisecondsSinceEpoch}',
      lat: (json['latitude'] ?? json['lat'] as num?)?.toDouble() ?? 12.7749,
      lng: (json['longitude'] ?? json['lng'] as num?)?.toDouble() ?? 75.2023,
      intensity: (json['intensity'] as num?)?.toDouble() ?? 0.85,
      vibrationRate: (json['vibrationRate'] as num?)?.toDouble() ?? 3.2,
      roadName: json['roadName']?.toString() ?? 'Transit Road Corridor',
      reportedBy: json['driverName']?.toString() ?? 'Fleet Telemetry',
      detectionCount: count,
      status: stat,
      hazardType: type,
      confirmedByDriver: confirmed,
      timestamp: json['timestamp'] != null ? DateTime.tryParse(json['timestamp'].toString()) ?? DateTime.now() : DateTime.now(),
    );
  }
}

class OneWaySegment {
  final String name;
  final double startLat;
  final double startLng;
  final double endLat;
  final double endLng;
  final double permittedHeading; // Allowed bearing in degrees (0 - 360)
  final String allowedDirection; // e.g. "Eastbound (090°)"

  const OneWaySegment({
    required this.name,
    required this.startLat,
    required this.startLng,
    required this.endLat,
    required this.endLng,
    required this.permittedHeading,
    required this.allowedDirection,
  });
}

class CityZoneItem {
  final String name;
  final String category; // 'school', 'hospital', 'silence', 'one_way'
  final double lat;
  final double lng;
  final double speedLimitKmH;
  final String cautionaryRule;

  const CityZoneItem({
    required this.name,
    required this.category,
    required this.lat,
    required this.lng,
    required this.speedLimitKmH,
    required this.cautionaryRule,
  });
}

class CityTrafficRegulations {
  final String cityId;
  final String cityName;
  final String state;
  final String district;
  final double mainRoadSpeedLimit;
  final double schoolZoneSpeedLimit;
  final double hospitalZoneSpeedLimit;
  final double residentialSpeedLimit;
  final double highwaySpeedLimit;
  final String heavyVehicleTimings;
  final List<String> mandatoryRules;
  final List<OneWaySegment> oneWays;
  final List<CityZoneItem> schools;
  final List<CityZoneItem> hospitals;
  final List<PotholeHazard> knownPotholes;

  CityTrafficRegulations({
    required this.cityId,
    required this.cityName,
    required this.state,
    required this.district,
    required this.mainRoadSpeedLimit,
    required this.schoolZoneSpeedLimit,
    required this.hospitalZoneSpeedLimit,
    required this.residentialSpeedLimit,
    required this.highwaySpeedLimit,
    required this.heavyVehicleTimings,
    required this.mandatoryRules,
    required this.oneWays,
    required this.schools,
    required this.hospitals,
    required this.knownPotholes,
  });
}

class RoadRulesService {
  RoadRulesService._();

  static final Map<String, CityTrafficRegulations> _cityDatabase = {
    'puttur': CityTrafficRegulations(
      cityId: 'puttur',
      cityName: 'Puttur',
      state: 'Karnataka',
      district: 'Dakshina Kannada',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 70.0,
      heavyVehicleTimings: 'No Entry 08:30 AM - 11:00 AM & 04:30 PM - 07:30 PM in Main Market',
      mandatoryRules: [
        'Strict 25 km/h speed limit near all academic and school campuses.',
        'Mandatory ISI-certified helmet for 2-wheelers & seatbelts for 4-wheelers.',
        'Zero tolerance for wrong-way driving on Main Market & Bolwar One-Way Corridors.',
        '24x7 Silence Zone: Honking prohibited near Government Hospital Puttur.',
        'Maintain minimum 3-meter safe following distance on narrow ghat roads.',
      ],
      oneWays: const [
        OneWaySegment(
          name: 'Main Market Road (Old Bus Stand to Bolwar)',
          startLat: 12.7720,
          startLng: 75.1980,
          endLat: 12.7760,
          endLng: 75.2040,
          permittedHeading: 55.0,
          allowedDirection: 'North-Eastbound Only (055°)',
        ),
      ],
      schools: const [
        CityZoneItem(name: 'Vivekananda College of Engineering & Technology (VCET)', category: 'school', lat: 12.7810, lng: 75.1849, speedLimitKmH: 25.0, cautionaryRule: 'Engineering Campus Geofence: 25 km/h limit.'),
        CityZoneItem(name: 'Vivekananda Arts, Science & Commerce Degree College', category: 'school', lat: 12.7805, lng: 75.1869, speedLimitKmH: 25.0, cautionaryRule: 'Degree Campus Geofence: 25 km/h limit.'),
        CityZoneItem(name: 'Vivekananda English Medium School Tenkila', category: 'school', lat: 12.7578, lng: 75.1999, speedLimitKmH: 25.0, cautionaryRule: 'School Safety Zone: Speed limit 25 km/h.'),
        CityZoneItem(name: 'St. Philomena College & PU Campus Darbe', category: 'school', lat: 12.7506, lng: 75.2164, speedLimitKmH: 25.0, cautionaryRule: 'High Student Density: 25 km/h limit.'),
        CityZoneItem(name: "St. Victor's & Mai De Deus School Complex", category: 'school', lat: 12.7606, lng: 75.2038, speedLimitKmH: 25.0, cautionaryRule: 'School Crossing: Maximum 25 km/h.'),
        CityZoneItem(name: 'Government Pre-University College Kombettu', category: 'school', lat: 12.7670, lng: 75.1995, speedLimitKmH: 25.0, cautionaryRule: 'Junior College Crossing: 25 km/h limit.'),
        CityZoneItem(name: 'Sudana Residential School Nehru Nagar', category: 'school', lat: 12.7785, lng: 75.1880, speedLimitKmH: 25.0, cautionaryRule: 'Residential School Zone: 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Government Taluk Hospital Puttur', category: 'hospital', lat: 12.7680, lng: 75.2025, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: Strictly No Honking.'),
        CityZoneItem(name: 'Adarsha Hospital Bannur Road', category: 'hospital', lat: 12.7651, lng: 75.2079, speedLimitKmH: 30.0, cautionaryRule: 'Hospital Zone: Max 30 km/h.'),
      ],
      knownPotholes: [],
    ),

    'kadaba': CityTrafficRegulations(
      cityId: 'kadaba',
      cityName: 'Kadaba',
      state: 'Karnataka',
      district: 'Dakshina Kannada',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 70.0,
      heavyVehicleTimings: 'No Commercial Entry during school bell hours 08:30 - 09:45 AM',
      mandatoryRules: [
        'Strict 25 km/h speed limit near Kadaba academic zones.',
        'Caution on ghat curves toward Subrahmanya and Uppinangady.',
        'Seatbelts and helmets strictly mandatory.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'Government Pre-University College Kadaba', category: 'school', lat: 12.7415, lng: 75.4625, speedLimitKmH: 25.0, cautionaryRule: 'College Gate: Max 25 km/h.'),
        CityZoneItem(name: "St. Anne's English Medium School Kadaba", category: 'school', lat: 12.7390, lng: 75.4660, speedLimitKmH: 25.0, cautionaryRule: 'School Crossing: Max 25 km/h.'),
        CityZoneItem(name: 'Saraswathi Vidyalaya High School Kadaba', category: 'school', lat: 12.7435, lng: 75.4675, speedLimitKmH: 25.0, cautionaryRule: 'School Safety Zone: 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Community Health Centre Kadaba', category: 'hospital', lat: 12.7420, lng: 75.4640, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: No Horn.'),
      ],
      knownPotholes: [],
    ),

    'mangalore': CityTrafficRegulations(
      cityId: 'mangalore',
      cityName: 'Mangalore',
      state: 'Karnataka',
      district: 'Dakshina Kannada',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 80.0,
      heavyVehicleTimings: 'No Entry 08:00 AM - 10:30 AM & 05:00 PM - 08:00 PM on K.S. Rao Rd & MG Rd',
      mandatoryRules: [
        'Strict 25 km/h speed enforcement in all school and college zones.',
        'Bus priority lane regulations strictly enforced on Hampankatta axis.',
        'Helmet & seatbelt checks at all major circles.',
        'Silence Zone: Wenlock & KMC Hospital areas (No Honking).',
      ],
      oneWays: const [
        OneWaySegment(
          name: 'K.S. Rao Road (Hampankatta to Navabharath Circle)',
          startLat: 12.8700,
          startLng: 74.8420,
          endLat: 12.8760,
          endLng: 74.8450,
          permittedHeading: 25.0,
          allowedDirection: 'Northbound Only (025°)',
        ),
      ],
      schools: const [
        CityZoneItem(name: 'St. Aloysius High School & PU College', category: 'school', lat: 12.8730, lng: 74.8440, speedLimitKmH: 25.0, cautionaryRule: 'Campus Zone: Max 25 km/h.'),
        CityZoneItem(name: 'Canara High School Urwa', category: 'school', lat: 12.8900, lng: 74.8350, speedLimitKmH: 25.0, cautionaryRule: 'School Crossing: 25 km/h.'),
        CityZoneItem(name: 'St. Agnes College & Convent School Bendore', category: 'school', lat: 12.8805, lng: 74.8620, speedLimitKmH: 25.0, cautionaryRule: 'Academic Zone: 25 km/h.'),
        CityZoneItem(name: 'Sharada Vidyalaya Kodialbail', category: 'school', lat: 12.8790, lng: 74.8480, speedLimitKmH: 25.0, cautionaryRule: 'School Gate: 25 km/h.'),
        CityZoneItem(name: 'St. Joseph Engineering College Vamanjoor', category: 'school', lat: 12.9120, lng: 74.9030, speedLimitKmH: 25.0, cautionaryRule: 'Campus Corridor: 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Wenlock District Hospital', category: 'hospital', lat: 12.8680, lng: 74.8430, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: No Horn.'),
        CityZoneItem(name: 'KMC Hospital Mangalore', category: 'hospital', lat: 12.8780, lng: 74.8460, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: Max 30 km/h.'),
      ],
      knownPotholes: [],
    ),

    'bantwal': CityTrafficRegulations(
      cityId: 'bantwal',
      cityName: 'Bantwal',
      state: 'Karnataka',
      district: 'Dakshina Kannada',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 75.0,
      heavyVehicleTimings: 'No Commercial Entry during school peak hours 08:30 - 09:30 AM',
      mandatoryRules: [
        'Strict 25 km/h speed limit near school campuses.',
        'Watch for pedestrians near B.C. Road junction and river bridges.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'SVS High School & College Bantwal', category: 'school', lat: 12.9114, lng: 75.0414, speedLimitKmH: 25.0, cautionaryRule: 'Academic Zone: Max 25 km/h.'),
        CityZoneItem(name: 'Carmel Convent High School Modankap', category: 'school', lat: 12.8950, lng: 75.0380, speedLimitKmH: 25.0, cautionaryRule: 'School Gate: Max 25 km/h.'),
        CityZoneItem(name: 'Infant Jesus English Medium School', category: 'school', lat: 12.8940, lng: 75.0395, speedLimitKmH: 25.0, cautionaryRule: 'School Safety Zone: 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Government Taluk Hospital Bantwal', category: 'hospital', lat: 12.8930, lng: 75.0360, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: No Horn.'),
      ],
      knownPotholes: [],
    ),

    'belthangady': CityTrafficRegulations(
      cityId: 'belthangady',
      cityName: 'Belthangady',
      state: 'Karnataka',
      district: 'Dakshina Kannada',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 70.0,
      heavyVehicleTimings: 'No Heavy Freight inside Ujire education area during student dispersal 04:00 - 05:30 PM',
      mandatoryRules: [
        'Strict 25 km/h speed limit throughout Ujire SDM campus zones.',
        'Charmadi ghat ascent rules: Low gear descending, yield to ascending vehicles.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'SDM College & Multi-Campus Ujire', category: 'school', lat: 12.9883, lng: 75.3375, speedLimitKmH: 25.0, cautionaryRule: 'Major Campus Geofence: Strictly 25 km/h.'),
        CityZoneItem(name: "St. Mary's High School Belthangady", category: 'school', lat: 12.9835, lng: 75.2815, speedLimitKmH: 25.0, cautionaryRule: 'School Crossing: Max 25 km/h.'),
        CityZoneItem(name: 'Government PU College Belthangady', category: 'school', lat: 12.9848, lng: 75.2808, speedLimitKmH: 25.0, cautionaryRule: 'College Gate: Max 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Government Hospital Belthangady', category: 'hospital', lat: 12.9840, lng: 75.2820, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: No Horn.'),
      ],
      knownPotholes: [],
    ),

    'sullia': CityTrafficRegulations(
      cityId: 'sullia',
      cityName: 'Sullia',
      state: 'Karnataka',
      district: 'Dakshina Kannada',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 70.0,
      heavyVehicleTimings: 'Standard Ghat Highway traffic controls apply.',
      mandatoryRules: [
        'Strict 25 km/h speed limit around KVG Academy campus.',
        'Use low gears on curved hillside corridors.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'KVG College of Engineering Campus', category: 'school', lat: 12.5560, lng: 75.3840, speedLimitKmH: 25.0, cautionaryRule: 'Engineering Campus: Max 25 km/h.'),
        CityZoneItem(name: "St. Joseph's Higher Primary School Sullia", category: 'school', lat: 12.5580, lng: 75.3890, speedLimitKmH: 25.0, cautionaryRule: 'School Gate: Max 25 km/h.'),
        CityZoneItem(name: 'Nehru Memorial College Sullia', category: 'school', lat: 12.5539, lng: 75.3824, speedLimitKmH: 25.0, cautionaryRule: 'College Safety Zone: Max 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'KVG Medical College & Hospital', category: 'hospital', lat: 12.5620, lng: 75.3960, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: No Horn.'),
      ],
      knownPotholes: [],
    ),

    'udupi': CityTrafficRegulations(
      cityId: 'udupi',
      cityName: 'Udupi / Manipal',
      state: 'Karnataka',
      district: 'Udupi',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 80.0,
      heavyVehicleTimings: 'No Commercial Entry near Manipal University Circle during student peak hours',
      mandatoryRules: [
        'Strict 25 km/h speed limit around all MAHE Manipal campus buildings.',
        'Yield right-of-way to pedestrians at all zebra crossings.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'MAHE Manipal University / KMC Campus', category: 'school', lat: 13.3537, lng: 74.7891, speedLimitKmH: 25.0, cautionaryRule: 'University Campus: Strictly 25 km/h.'),
        CityZoneItem(name: 'MGM College & PU Campus Indrali Udupi', category: 'school', lat: 13.3471, lng: 74.7661, speedLimitKmH: 25.0, cautionaryRule: 'College Gate: Max 25 km/h.'),
        CityZoneItem(name: 'Christian High School Mission Compound', category: 'school', lat: 13.3306, lng: 74.7491, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: Max 25 km/h.'),
        CityZoneItem(name: "St. Cecily's High School Ajjarakad Udupi", category: 'school', lat: 13.3385, lng: 74.7485, speedLimitKmH: 25.0, cautionaryRule: 'School Crossing: Max 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Kasturba Hospital Manipal', category: 'hospital', lat: 13.3530, lng: 74.7900, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: 24x7 No Horn.'),
      ],
      knownPotholes: [],
    ),

    'bengaluru_north': CityTrafficRegulations(
      cityId: 'bengaluru_north',
      cityName: 'Bengaluru North',
      state: 'Karnataka',
      district: 'Bengaluru Urban',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 80.0,
      heavyVehicleTimings: 'Heavy Commercial Ban 07:00 - 11:00 AM & 04:00 - 10:00 PM',
      mandatoryRules: [
        'Strict 25 km/h limit near all Manyata & Hebbal academic institutes.',
        'Bus priority lane violations carry automated AI camera penalization.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'Manyata Tech Park Academy / Sindhi High School', category: 'school', lat: 13.0483, lng: 77.6211, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: 25 km/h max.'),
        CityZoneItem(name: 'Presidency College Kempapura Hebbal', category: 'school', lat: 13.0506, lng: 77.5980, speedLimitKmH: 25.0, cautionaryRule: 'College Gate: 25 km/h max.'),
        CityZoneItem(name: 'Delhi Public School Bangalore North', category: 'school', lat: 13.1174, lng: 77.6433, speedLimitKmH: 25.0, cautionaryRule: 'School Geofence: 25 km/h max.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Aster CMI Hospital Hebbal', category: 'hospital', lat: 13.0490, lng: 77.5910, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: 30 km/h.'),
      ],
      knownPotholes: [],
    ),

    'bengaluru_south': CityTrafficRegulations(
      cityId: 'bengaluru_south',
      cityName: 'Bengaluru South',
      state: 'Karnataka',
      district: 'Bengaluru Urban',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 80.0,
      heavyVehicleTimings: 'Heavy Commercial Ban 07:00 AM - 11:00 AM & 04:00 PM - 10:00 PM inside ORR',
      mandatoryRules: [
        'Bus Priority Lane violation carries automatic digital camera Challan.',
        'Strict 25 km/h speed limit within 200m of all educational institutions.',
        'High-density pedestrian zones on Church St, MG Rd, and Brigade Rd.',
      ],
      oneWays: const [
        OneWaySegment(name: 'Brigade Road (MG Rd to Hosur Rd)', startLat: 12.9730, startLng: 77.6070, endLat: 12.9680, endLng: 77.6090, permittedHeading: 160.0, allowedDirection: 'Southbound Only (160°)'),
      ],
      schools: const [
        CityZoneItem(name: "Bishop Cotton Boys' School St. Mark's Rd", category: 'school', lat: 12.9684, lng: 77.5992, speedLimitKmH: 25.0, cautionaryRule: 'School Geofence: 25 km/h max.'),
        CityZoneItem(name: 'Baldwin Boys High School Richmond Town', category: 'school', lat: 12.9624, lng: 77.6062, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: Watch for children.'),
        CityZoneItem(name: 'National Public School Jayanagar 4th Block', category: 'school', lat: 12.9286, lng: 77.5880, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: 25 km/h max.'),
        CityZoneItem(name: "St. Joseph's Boys' High School Museum Rd", category: 'school', lat: 12.9717, lng: 77.6035, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: 25 km/h max.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Victoria Hospital & Medical College', category: 'hospital', lat: 12.9620, lng: 77.5740, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: 24x7 No Horn.'),
        CityZoneItem(name: 'Manipal Hospital Hal Old Airport Rd', category: 'hospital', lat: 12.9580, lng: 77.6490, speedLimitKmH: 30.0, cautionaryRule: 'Emergency Corridor: 30 km/h.'),
      ],
      knownPotholes: [],
    ),

    'bengaluru_east': CityTrafficRegulations(
      cityId: 'bengaluru_east',
      cityName: 'Bengaluru East',
      state: 'Karnataka',
      district: 'Bengaluru Urban',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 80.0,
      heavyVehicleTimings: 'Commercial Ban 07:00 - 11:00 AM & 04:00 - 10:00 PM',
      mandatoryRules: [
        'Strict 25 km/h speed limit near school zones and tech parks.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'The International School Bangalore Sarjapur', category: 'school', lat: 12.8934, lng: 77.7552, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: 25 km/h max.'),
        CityZoneItem(name: 'Ryan International School Kundalahalli', category: 'school', lat: 12.9648, lng: 77.7241, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: 25 km/h max.'),
        CityZoneItem(name: 'Vydehi Institute Campus Whitefield', category: 'school', lat: 12.9765, lng: 77.7305, speedLimitKmH: 25.0, cautionaryRule: 'Campus Zone: 25 km/h max.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Vydehi Multi Specialty Hospital', category: 'hospital', lat: 12.9760, lng: 77.7310, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: 30 km/h.'),
      ],
      knownPotholes: [],
    ),

    'mysuru': CityTrafficRegulations(
      cityId: 'mysuru',
      cityName: 'Mysuru',
      state: 'Karnataka',
      district: 'Mysuru',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 75.0,
      heavyVehicleTimings: 'No Commercial Entry near Palace zones 09:00 AM - 08:00 PM',
      mandatoryRules: [
        'Strict 25 km/h speed limit near university and school campuses.',
        'Silence zone enforced around KR Hospital.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'Demonstration School RIE (NCERT) Manasagangothri', category: 'school', lat: 12.3105, lng: 76.6120, speedLimitKmH: 25.0, cautionaryRule: 'Campus Zone: 25 km/h.'),
        CityZoneItem(name: "St. Philomena's College Bannimantap", category: 'school', lat: 12.3364, lng: 76.6567, speedLimitKmH: 25.0, cautionaryRule: 'College Gate: 25 km/h.'),
        CityZoneItem(name: "Marimallappa's High School Ramavilas Road", category: 'school', lat: 12.3045, lng: 76.6455, speedLimitKmH: 25.0, cautionaryRule: 'School Gate: 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'KR Hospital Mysuru', category: 'hospital', lat: 12.3140, lng: 76.6500, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: No Horn.'),
      ],
      knownPotholes: [],
    ),

    'mumbai_suburban': CityTrafficRegulations(
      cityId: 'mumbai_suburban',
      cityName: 'Mumbai',
      state: 'Maharashtra',
      district: 'Mumbai Suburban',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 80.0,
      heavyVehicleTimings: 'Heavy Commercial Ban 08:00 AM - 11:30 AM & 05:00 PM - 09:30 PM',
      mandatoryRules: [
        'Strict 25 km/h speed limit around all BKC and Bandra school zones.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'Dhirubhai Ambani International School BKC', category: 'school', lat: 19.0665, lng: 72.8709, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: Max 25 km/h.'),
        CityZoneItem(name: 'American School of Bombay BKC', category: 'school', lat: 19.0677, lng: 72.8707, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: Max 25 km/h.'),
        CityZoneItem(name: 'St. Stanislaus High School Bandra West', category: 'school', lat: 19.0543, lng: 72.8297, speedLimitKmH: 25.0, cautionaryRule: 'School Gate: Max 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'Lilavati Hospital Bandra', category: 'hospital', lat: 19.0510, lng: 72.8290, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: No Horn.'),
      ],
      knownPotholes: [],
    ),

    'new_delhi': CityTrafficRegulations(
      cityId: 'new_delhi',
      cityName: 'New Delhi',
      state: 'Delhi (NCR)',
      district: 'New Delhi',
      mainRoadSpeedLimit: 50.0,
      schoolZoneSpeedLimit: 25.0,
      hospitalZoneSpeedLimit: 30.0,
      residentialSpeedLimit: 30.0,
      highwaySpeedLimit: 70.0,
      heavyVehicleTimings: 'Commercial Vehicles Prohibited inside Ring Road 07:00 AM - 11:00 PM',
      mandatoryRules: [
        'Strict 25 km/h speed limit near schools and Lutyens diplomatic areas.',
      ],
      oneWays: const [],
      schools: const [
        CityZoneItem(name: 'Modern School Barakhamba Road', category: 'school', lat: 28.6278, lng: 77.2285, speedLimitKmH: 25.0, cautionaryRule: 'School Crossing: Max 25 km/h.'),
        CityZoneItem(name: 'Delhi Public School R.K. Puram', category: 'school', lat: 28.5675, lng: 77.1785, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: Max 25 km/h.'),
        CityZoneItem(name: 'Springdales School Pusa Road', category: 'school', lat: 28.6435, lng: 77.1855, speedLimitKmH: 25.0, cautionaryRule: 'School Zone: Max 25 km/h.'),
      ],
      hospitals: const [
        CityZoneItem(name: 'AIIMS New Delhi Ansari Nagar', category: 'hospital', lat: 28.5670, lng: 77.2100, speedLimitKmH: 30.0, cautionaryRule: 'Silence Zone: Strictly No Horn.'),
      ],
      knownPotholes: [],
    ),
  };

  /// Fetches the city traffic regulations based on regionId or nearest GPS coordinates
  static CityTrafficRegulations getRegulationsForLocation({String? regionId, double? lat, double? lng}) {
    final norm = regionId?.toLowerCase().trim();
    if (norm != null && norm.isNotEmpty) {
      if (_cityDatabase.containsKey(norm)) {
        return _cityDatabase[norm]!;
      }
      for (final entry in _cityDatabase.entries) {
        if (entry.key.contains(norm) || norm.contains(entry.key) ||
            entry.value.cityId.contains(norm) || norm.contains(entry.value.cityId)) {
          return entry.value;
        }
      }
    }

    if (lat != null && lng != null) {
      double minDistance = double.infinity;
      CityTrafficRegulations closest = _cityDatabase['puttur']!;

      _cityDatabase.forEach((key, city) {
        if (city.schools.isNotEmpty) {
          final first = city.schools.first;
          final d = calculateDistance(lat, lng, first.lat, first.lng);
          if (d < minDistance) {
            minDistance = d;
            closest = city;
          }
        }
      });

      if (minDistance < 80.0) {
        return closest;
      }
    }

    // Default fallback
    return _cityDatabase['puttur']!;
  }

  /// Calculates straight-line distance in km between two lat/lng points
  static double calculateDistance(double lat1, double lon1, double lat2, double lon2) {
    const double p = 0.017453292519943295;
    final a = 0.5 -
        cos((lat2 - lat1) * p) / 2 +
        cos(lat1 * p) * cos(lat2 * p) * (1 - cos((lon2 - lon1) * p)) / 2;
    return 12742 * asin(sqrt(a));
  }

  /// Evaluates driving context and flags traffic rule breaches in real-time
  static RoadRuleViolation? evaluateDrivingRules({
    required double speedKmH,
    required double headingDegrees,
    required double currentLat,
    required double currentLng,
    required CityTrafficRegulations cityRules,
    List<SafetyZone>? dynamicSchoolZones,
  }) {
    // 1. Check School Zones (dynamic from Overpass + city rules)
    final allSchools = <Map<String, dynamic>>[];
    for (final s in cityRules.schools) {
      allSchools.add({'name': s.name, 'lat': s.lat, 'lng': s.lng, 'limit': s.speedLimitKmH});
    }
    if (dynamicSchoolZones != null) {
      for (final z in dynamicSchoolZones) {
        if (z.type == 'school') {
          allSchools.add({'name': z.name, 'lat': z.lat, 'lng': z.lng, 'limit': 25.0});
        }
      }
    }

    for (final sch in allSchools) {
      final double distKm = calculateDistance(currentLat, currentLng, sch['lat'] as double, sch['lng'] as double);
      if (distKm <= 0.25) { // Within 250m of school
        final double limit = (sch['limit'] as num?)?.toDouble() ?? 25.0;
        if (speedKmH > (limit + 5.0)) { // 5 km/h grace threshold
          return RoadRuleViolation(
            id: 'viol-school-${DateTime.now().millisecondsSinceEpoch}',
            ruleType: 'SCHOOL_ZONE_SPEEDING',
            ruleTitle: 'School Zone Speed Limit Breach',
            description: 'Driving at ${speedKmH.toInt()} km/h inside ${sch['name']} geofence (Max: ${limit.toInt()} km/h).',
            severity: 'critical',
            speed: speedKmH,
            speedLimit: limit,
            roadType: 'School Safety Zone',
            roadName: sch['name'].toString(),
            lat: currentLat,
            lng: currentLng,
          );
        }
      }
    }

    // 2. Check One-Way Road Violations
    for (final ow in cityRules.oneWays) {
      final double distToStart = calculateDistance(currentLat, currentLng, ow.startLat, ow.startLng);
      final double distToEnd = calculateDistance(currentLat, currentLng, ow.endLat, ow.endLng);
      if (distToStart <= 0.4 || distToEnd <= 0.4) {
        // Driver is within this one-way segment. Check heading angle difference.
        double angleDiff = (headingDegrees - ow.permittedHeading).abs();
        if (angleDiff > 180) angleDiff = 360 - angleDiff;

        if (angleDiff > 125.0 && speedKmH > 8.0) {
          return RoadRuleViolation(
            id: 'viol-oneway-${DateTime.now().millisecondsSinceEpoch}',
            ruleType: 'ONE_WAY_BREACH',
            ruleTitle: 'One-Way Traffic Direction Breach',
            description: 'Wrong-way movement detected on ${ow.name}. Permitted: ${ow.allowedDirection}.',
            severity: 'critical',
            speed: speedKmH,
            speedLimit: cityRules.mainRoadSpeedLimit,
            roadType: 'One-Way Street',
            roadName: ow.name,
            lat: currentLat,
            lng: currentLng,
          );
        }
      }
    }

    // 3. Check Hospital Silence Zones
    for (final hosp in cityRules.hospitals) {
      final double distKm = calculateDistance(currentLat, currentLng, hosp.lat, hosp.lng);
      if (distKm <= 0.20) {
        if (speedKmH > (hosp.speedLimitKmH + 6.0)) {
          return RoadRuleViolation(
            id: 'viol-hosp-${DateTime.now().millisecondsSinceEpoch}',
            ruleType: 'HOSPITAL_ZONE_SPEEDING',
            ruleTitle: 'Hospital Zone Speeding & Silence Breach',
            description: 'Exceeding silence zone speed (${speedKmH.toInt()} km/h) near ${hosp.name}.',
            severity: 'high',
            speed: speedKmH,
            speedLimit: hosp.speedLimitKmH,
            roadType: 'Hospital Silence Zone',
            roadName: hosp.name,
            lat: currentLat,
            lng: currentLng,
          );
        }
      }
    }

    // 4. Check City Main Road General Speed Limit
    if (speedKmH > (cityRules.mainRoadSpeedLimit + 12.0)) {
      return RoadRuleViolation(
        id: 'viol-speed-${DateTime.now().millisecondsSinceEpoch}',
        ruleType: 'SPEED_LIMIT_EXCEEDED',
        ruleTitle: 'City Road Speed Limit Violation',
        description: 'Vehicle traveling at ${speedKmH.toInt()} km/h (City Limit: ${cityRules.mainRoadSpeedLimit.toInt()} km/h).',
        severity: speedKmH > (cityRules.mainRoadSpeedLimit + 25.0) ? 'critical' : 'high',
        speed: speedKmH,
        speedLimit: cityRules.mainRoadSpeedLimit,
        roadType: 'Main Arterial Road',
        roadName: '${cityRules.cityName} Transit Corridor',
        lat: currentLat,
        lng: currentLng,
      );
    }

    return null;
  }

  /// Checks for approaching hazard zones within 500 meters (0.50 km)
  static Map<String, dynamic>? checkApproachingHazards({
    required double currentLat,
    required double currentLng,
    required CityTrafficRegulations cityRules,
    List<SafetyZone>? dynamicSchoolZones,
    List<PotholeHazard>? knownPotholes,
    double thresholdKm = 0.50, // 500 meters advance warning
  }) {
    // 1. Check schools approaching within 500m
    final allSchools = <Map<String, dynamic>>[];
    for (final s in cityRules.schools) {
      allSchools.add({'name': s.name, 'lat': s.lat, 'lng': s.lng, 'limit': s.speedLimitKmH});
    }
    if (dynamicSchoolZones != null) {
      for (final z in dynamicSchoolZones) {
        if (z.type == 'school') {
          allSchools.add({'name': z.name, 'lat': z.lat, 'lng': z.lng, 'limit': 25.0});
        }
      }
    }

    for (final sch in allSchools) {
      final double distKm = calculateDistance(currentLat, currentLng, sch['lat'] as double, sch['lng'] as double);
      if (distKm > 0.20 && distKm <= thresholdKm) {
        final meters = (distKm * 1000).toInt();
        return {
          'type': 'SCHOOL_ZONE',
          'name': sch['name'],
          'distanceMeters': meters,
          'speedLimit': (sch['limit'] as num?)?.toDouble() ?? 25.0,
          'message': 'Caution: Approaching School Safety Zone in $meters meters. Mandatory 25 km/h speed limit ahead.',
        };
      }
    }

    // 2. Check potholes and road hazards within 500m
    if (knownPotholes != null) {
      for (final p in knownPotholes) {
        final double distKm = calculateDistance(currentLat, currentLng, p.lat, p.lng);
        if (distKm > 0.05 && distKm <= thresholdKm) {
          final meters = (distKm * 1000).toInt();
          return {
            'type': p.hazardType,
            'name': p.roadName,
            'distanceMeters': meters,
            'speedLimit': 30.0,
            'message': 'Warning: Severe road hazard and pothole reported $meters meters ahead. Reduce speed.',
          };
        }
      }
    }

    // 3. Check hospital silence zones within 500m
    for (final hosp in cityRules.hospitals) {
      final double distKm = calculateDistance(currentLat, currentLng, hosp.lat, hosp.lng);
      if (distKm > 0.15 && distKm <= thresholdKm) {
        final meters = (distKm * 1000).toInt();
        return {
          'type': 'HOSPITAL_ZONE',
          'name': hosp.name,
          'distanceMeters': meters,
          'speedLimit': hosp.speedLimitKmH,
          'message': 'Silence Zone: Approaching ${hosp.name} in $meters meters. Strictly no honking.',
        };
      }
    }

    return null;
  }
}
