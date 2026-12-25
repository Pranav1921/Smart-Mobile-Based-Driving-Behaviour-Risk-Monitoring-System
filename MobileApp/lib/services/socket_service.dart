import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:socket_io_client/socket_io_client.dart' as IO;
import 'api_service.dart';
import 'voice_service.dart';
import 'sensor_service.dart';
import 'notification_service.dart';
import 'discovery_service.dart';
import 'haptic_service.dart';
import '../core/constants/app_urls.dart';

class SocketService {
  static IO.Socket? _socket;
  static Function(String message)? onDriverAlertCallback;
  static Function(String message)? onDriverCheckPingCallback;
  
  static String? currentDriverId;
  static String? currentDriverName;

  static void setCurrentDriver({String? id, String? name}) {
    if (id != null && id.trim().isNotEmpty) currentDriverId = id.trim();
    if (name != null && name.trim().isNotEmpty) currentDriverName = name.replaceAll(RegExp(r'\s+applicant$', caseSensitive: false), '').trim();
    debugPrint('[SocketService] 👤 Current driver identity locked: ID=$currentDriverId, Name=$currentDriverName');
  }

  static bool isForCurrentDriver(dynamic data) {
    if (data == null) return true;
    if (data is! Map) return true;

    // If driver identity is not yet established, allow event through so nothing is blocked
    if ((currentDriverId == null || currentDriverId!.isEmpty) &&
        (currentDriverName == null || currentDriverName!.isEmpty)) {
      return true;
    }

    final targetId = (data['driverId'] ?? data['targetDriverId'] ?? data['userId'])?.toString().trim().toLowerCase();
    final targetName = (data['driverName'] ?? data['targetDriverName'] ?? data['name'])?.toString().trim().toLowerCase();
    final myId = (currentDriverId ?? '').trim().toLowerCase();
    final myName = (currentDriverName ?? '').trim().toLowerCase();

    // 1. If broadcast is for everyone / unassigned, it is for this driver
    if (targetId == null || targetId.isEmpty || targetId == 'all' || targetId == 'all_clients' || targetId == 'mobile-driver') {
      if (targetName == null || targetName.isEmpty || targetName == 'all') {
        return true;
      }
    }

    // 2. Direct match with my ID
    if (myId.isNotEmpty && targetId != null && targetId.isNotEmpty) {
      if (myId == targetId || myId.contains(targetId) || targetId.contains(myId)) {
        return true;
      }
    }

    // 3. Direct match with my Name
    if (myName.isNotEmpty && targetName != null && targetName.isNotEmpty) {
      if (myName == targetName || myName.contains(targetName) || targetName.contains(myName)) {
        return true;
      }
    }

    // 4. Specifically check if targeted at a DIFFERENT known fleet colleague
    final knownColleagues = ['ananya', 'rafiq', 'suresh', 'karthik', 'ganesh', 'rajesh', 'anita', 'vikram', 'priya'];
    for (final colleague in knownColleagues) {
      if (!myName.contains(colleague)) {
        if ((targetName != null && targetName.contains(colleague)) || (targetId != null && targetId.contains(colleague))) {
          // Explicitly targeted at another colleague — do not vibrate or interrupt this driver
          return false;
        }
      }
    }

    // Allow actual app events, road hazards, and sensor alerts to interrupt as built
    return true;
  }
  
  static String? _connectedHost;
  static String connectionStatus = "Disconnected";
  static String? get connectedHost => _connectedHost;
  static bool get isConnected => _socket?.connected ?? false;

  static Function(Map<String, dynamic> data)? onV2VProximityMessageCallback;
  static Function(List<dynamic> list)? onSameDirectionDriversCallback;
  static Function(Map<String, dynamic> data)? onCrossDeliveryAvailableCallback;
  static Function(Map<String, dynamic> data)? onCrossDeliveryCredited30Callback;
  static Function(Map<String, dynamic> data)? onCrossDeliveryAssigned70Callback;
  static Function(Map<String, dynamic> data)? onDriverAvailabilityUpdatedCallback;
  static Function(Map<String, dynamic> data)? onEmergencyNearbyDriverAlertCallback;
  static Function(Map<String, dynamic> data)? onPartnershipRelayAssignedCallback;
  static Function(Map<String, dynamic> data)? onPartnershipRelayInitiatedCallback;

  static Function(bool isDeadZone)? onDeadZoneStatusChangedCallback;
  static Function(Map<String, dynamic> data)? onDriverAccountTerminatedCallback;
  static Function(Map<String, dynamic> data)? onRuleViolationCallback;
  static Function(Map<String, dynamic> data)? onTrafficUpdateCallback;
  static Function(List<dynamic> data)? onTrafficSnapshotCallback;
  static Map<String, dynamic>? _lastPendingGpsUpdate;
  static Map<String, dynamic>? _lastShiftStatusPayload;
  static final List<Map<String, dynamic>> _offlineBuffer = [];
  static final List<Map<String, dynamic>> _pendingBreakdownAlerts = [];
  static final List<Map<String, dynamic>> _pendingSosAlerts = [];
  static final List<Map<String, dynamic>> _pendingCrashAlerts = [];
  static int get offlineBufferedCount => _offlineBuffer.length + _pendingBreakdownAlerts.length + _pendingSosAlerts.length + _pendingCrashAlerts.length;
  static bool _manualDeadZoneActive = false;
  static bool get isDeadZoneManual => _manualDeadZoneActive;
  static bool get isGhatModeActive => _manualDeadZoneActive;

  static bool toggleManualDeadZone(String driverId) {
    _manualDeadZoneActive = !_manualDeadZoneActive;
    if (_socket != null && _socket!.connected) {
      _socket?.emit('driver_toggle_deadzone', {
        'driverId': driverId,
        'isDeadZone': _manualDeadZoneActive,
        'reason': _manualDeadZoneActive ? 'Single-click P2P Dead Zone Mesh activated' : 'Standard uplink restored',
      });
    }
    if (!_manualDeadZoneActive) {
      forceSyncBuffer();
    }
    onDeadZoneStatusChangedCallback?.call(_manualDeadZoneActive);
    return _manualDeadZoneActive;
  }

  static void setManualDeadZone(bool active, String driverId) {
    if (_manualDeadZoneActive == active) return;
    _manualDeadZoneActive = active;
    if (_socket != null && _socket!.connected) {
      _socket?.emit('driver_toggle_deadzone', {
        'driverId': driverId,
        'isDeadZone': _manualDeadZoneActive,
        'reason': _manualDeadZoneActive ? 'Single-click P2P Dead Zone Mesh activated' : 'Standard uplink restored',
      });
    }
    if (!_manualDeadZoneActive) {
      forceSyncBuffer();
    }
    onDeadZoneStatusChangedCallback?.call(_manualDeadZoneActive);
  }

  static StreamSubscription<String>? _hostSubscription;
  static int _consecutiveErrors = 0;
  static bool _isRediscovering = false;

  static void initSocket({String? customHost}) async {
    // Listen for dynamic host changes from discovery or UI
    _hostSubscription ??= DiscoveryService.onHostChanged.listen((newHost) async {
      String? token = await ApiService.getToken();
      token ??= "demo-driver-token-${DateTime.now().millisecondsSinceEpoch}";
      if (_connectedHost != newHost || !isConnected) {
        debugPrint('[SocketService] 🔄 Host changed dynamically to $newHost. Re-establishing link...');
        _connectToHost(newHost, token);
      }
    });

    String? token = await ApiService.getToken();
    if (token == null || token.isEmpty) {
      token = "demo-driver-token-${DateTime.now().millisecondsSinceEpoch}";
      debugPrint('[SocketService] ℹ️ Using demo auth token for driver socket handshake.');
    }

    String? targetHost;
    if (customHost != null && customHost.isNotEmpty) {
      targetHost = customHost.startsWith('http') ? customHost : 'http://$customHost:3000';
      DiscoveryService.setManualHost(targetHost);
    } else {
      connectionStatus = "Auto-discovering server...";
      targetHost = await DiscoveryService.autoDiscoverHost();
    }

    targetHost ??= AppUrls.socketUrl;
    debugPrint('[SocketService] 🎯 Selected target backend host: $targetHost');
    ApiService.setCustomHost(targetHost);
    _connectToHost(targetHost, token);
  }

  static void _connectToHost(String host, String token) {
    _socket?.dispose();
    _socket = null;

    debugPrint('[SocketService] 🔌 Establishing Socket.IO connection to: $host');
    connectionStatus = "Linking: $host";

    final socket = IO.io(
      host,
      IO.OptionBuilder()
          .setTransports(['websocket', 'polling'])
          .enableAutoConnect()
          .enableReconnection()
          .enableForceNew()
          .setReconnectionAttempts(999)
          .setReconnectionDelay(1000)
          .setTimeout(4000)
          .setAuth({'token': token, 'role': 'DRIVER'})
          .build(),
    );

    _socket = socket;

    socket.onConnect((_) {
      _consecutiveErrors = 0;
      _connectedHost = host;
      _socket = socket;
      connectionStatus = "Connected ($host)";
      debugPrint('[SocketService] ✅ LINK ESTABLISHED at $host (Socket ID: ${socket.id})');

      // Re-emit shift status immediately upon connection if active
      if (_lastShiftStatusPayload != null && _lastShiftStatusPayload!['status'] != 'offline') {
        _socket?.emit('shift_status', _lastShiftStatusPayload);
        debugPrint('[SocketService] 🚀 Emitted pending shift status: ${_lastShiftStatusPayload!['status']}');
        if (_lastPendingGpsUpdate != null) {
          _socket?.emit('gps_update', _lastPendingGpsUpdate);
          debugPrint('[SocketService] 🚀 Initial telemetry transmitted.');
        }
      }

      // Burst-sync pending SOS panic alerts queued during Ghat / Dead Zone mode
      if (_pendingSosAlerts.isNotEmpty) {
        final pendingSos = List<Map<String, dynamic>>.from(_pendingSosAlerts);
        _pendingSosAlerts.clear();
        for (final sos in pendingSos) {
          _socket?.emit('driver_sos_alert', sos);
          _socket?.emit('sos_alert', sos);
          debugPrint('[SocketService] 🚨 GHAT / DEAD ZONE RECONNECT: Emitted queued SOS alert: ${sos['reason']}');
        }
      }

      // Burst-sync pending Crash / Severe Impact alerts queued during Dead Zone mode
      if (_pendingCrashAlerts.isNotEmpty) {
        final pendingCrashes = List<Map<String, dynamic>>.from(_pendingCrashAlerts);
        _pendingCrashAlerts.clear();
        for (final crash in pendingCrashes) {
          _socket?.emit('crash_event', crash);
          _socket?.emit('crash_detected', crash);
          _socket?.emit('deadzone_impact_sync', crash);
          debugPrint('[SocketService] 🚨 DEAD ZONE RECONNECT: Emitted queued crash impact: ${crash['reason']}');
        }
      }

      // Burst-sync pending Roadside Breakdown alerts queued during Ghat / valley offline mode
      if (_pendingBreakdownAlerts.isNotEmpty) {
        final pendingAlerts = List<Map<String, dynamic>>.from(_pendingBreakdownAlerts);
        _pendingBreakdownAlerts.clear();
        for (final alert in pendingAlerts) {
          _socket?.emit('roadside_breakdown_alert', alert);
          debugPrint('[SocketService] 🚨 GHAT RECONNECT: Emitted queued roadside breakdown alert: ${alert['issueType']}');
        }
      }

      // Burst-sync buffered Ghat Mode telemetry points
      if (_offlineBuffer.isNotEmpty) {
        final burstBatch = List<Map<String, dynamic>>.from(_offlineBuffer);
        _offlineBuffer.clear();
        final firstDriverId = burstBatch.first['driverId'] ?? 'demo-driver';
        _socket?.emit('batch_offline_telemetry', {
          'driverId': firstDriverId,
          'count': burstBatch.length,
          'points': burstBatch,
          'syncedAt': DateTime.now().toUtc().toIso8601String(),
        });
        debugPrint('[SocketService] ⚡ GHAT MODE: Burst synced ${burstBatch.length} buffered telemetry points to server!');
      }
    });

    socket.onConnectError((err) {
      debugPrint('[SocketService] ❌ Connection error on $host: $err');
      connectionStatus = "Link Error on $host";
      _consecutiveErrors++;

      // If multiple consecutive failures occur (e.g. host IP changed on Wi-Fi switch),
      // trigger zero-config background sweep to find the new IP
      if (_consecutiveErrors >= 3 && !_isRediscovering) {
        _attemptAutoRecovery(token);
      }
    });

    socket.onDisconnect((_) {
      debugPrint('[SocketService] 🔌 Link Severed from host');
      connectionStatus = "Disconnected";
      _connectedHost = null;
    });

    _attachListeners(socket);
    socket.connect();
  }

  static void _attemptAutoRecovery(String token) async {
    _isRediscovering = true;
    _consecutiveErrors = 0;
    debugPrint('[SocketService] 🔍 Server unreachable on current IP. Sweeping subnets for updated IP...');
    connectionStatus = "Re-discovering backend server...";

    try {
      final newHost = await DiscoveryService.autoDiscoverHost(forceRefresh: true);
      if (newHost != null && (newHost != _connectedHost || !isConnected)) {
        debugPrint('[SocketService] ✨ Found updated backend server at $newHost! Connecting...');
        _connectToHost(newHost, token);
      }
    } catch (_) {} finally {
      _isRediscovering = false;
    }
  }

  static void _attachListeners(IO.Socket socket) {
    socket.on('admin_crash_check', (data) {
      if (!isForCurrentDriver(data)) return;
      onDriverCheckPingCallback?.call(data is Map ? (data['message'] ?? 'Confirm Safety') : 'Confirm Safety');
    });

    socket.on('driver_check_ping', (data) {
      if (!isForCurrentDriver(data)) return;
      onDriverCheckPingCallback?.call(data is Map ? (data['message'] ?? 'Admin safety check: Are you safe?') : 'Admin safety check: Are you safe?');
    });

    socket.on('request_live_cam', (data) {
      if (!isForCurrentDriver(data)) return;
      final active = data is Map ? (data['active'] == true) : false;
      debugPrint('[SocketService] 📹 Live camera requested: $active');
      onLiveCamRequestCallback?.call(active);
    });

    socket.on('driver_message', (data) {
      if (!isForCurrentDriver(data)) return;
      final msg = (data is Map ? (data['message'] ?? '') : data.toString()).toString();
      if (msg.isNotEmpty) {
        debugPrint('[SocketService] 📩 Received Admin Message: $msg');
        VoiceService.speak("Admin is asking: $msg");
        NotificationService.showSafetyAlert("ADMIN INQUIRY", "Admin is asking: $msg");
        SensorService.vibrate(duration: 600);
        onDriverAlertCallback?.call("Admin is asking: $msg");
      }
    });

    socket.on('admin_call_trigger', (data) {
      if (!isForCurrentDriver(data)) return;
      VoiceService.speak("Admin is calling you. Please answer.");
      onDriverAlertCallback?.call("INCOMING ADMIN CALL: ${data is Map ? data['phone'] : ''}");
    });

    socket.on('job_assigned', (data) {
      if (!isForCurrentDriver(data)) return;
      debugPrint('[SocketService] 📦 New job assigned from Admin: $data');
      if (data is Map<String, dynamic>) {
        onJobAssignedCallback?.call(data);
      } else if (data is Map) {
        onJobAssignedCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('potholes_snapshot', (data) {
      debugPrint('[SocketService] 🕳️ Received Potholes Snapshot: $data');
      if (data is List) {
        onPotholesSnapshotCallback?.call(data);
      }
    });

    socket.on('prompt_hazard_confirmation', (data) {
      if (!isForCurrentDriver(data)) return;
      debugPrint('[SocketService] 🔔 Driver Hazard Confirmation Prompt received: $data');
      if (data is Map<String, dynamic>) {
        onPromptHazardConfirmationCallback?.call(data);
      } else if (data is Map) {
        onPromptHazardConfirmationCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('pothole_broadcast' , (data) {
      debugPrint('[SocketService] ⚠️ Received Pothole Hazard Broadcast: $data');
      if (data is Map<String, dynamic>) {
        onPotholeBroadcastCallback?.call(data);
      } else if (data is Map) {
        onPotholeBroadcastCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('blind_curve_warning', (data) {
      debugPrint('[SocketService] ⚠️ Blind Curve V2V Warning received: $data');
      if (data is Map<String, dynamic>) {
        onBlindCurveWarningCallback?.call(data);
      } else if (data is Map) {
        onBlindCurveWarningCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('admin_voice_broadcast', (data) {
      if (!isForCurrentDriver(data)) return;
      debugPrint('[SocketService] 📢 Received Admin Voice Broadcast: $data');
      if (data is Map<String, dynamic>) {
        onVoiceBroadcastCallback?.call(data);
      } else if (data is Map) {
        onVoiceBroadcastCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('geofences_sync', (data) {
      debugPrint('[SocketService] 🌐 Received Dynamic Geofences Sync: $data');
      if (data is List) {
        onGeofencesSyncCallback?.call(data);
      }
    });

    socket.on('geofence_updated', (data) {
      debugPrint('[SocketService] 🌐 Dynamic Geofence updated: $data');
      if (data is Map) {
        final list = data['allGeofences'] ?? data['all'];
        if (list is List) {
          onGeofencesSyncCallback?.call(list);
        }
      }
    });

    socket.on('rule_violation_alert', (data) {
      if (!isForCurrentDriver(data)) return;
      debugPrint('[SocketService] 🛑 Driving violation alert received: $data');
      if (data is Map) {
        final map = Map<String, dynamic>.from(data);
        final title = map['ruleTitle'] ?? map['ruleType'] ?? 'Driving Violation';
        final desc = map['description'] ?? 'Safety rule breached';
        final points = map['pointsDeducted'] ?? 15;
        final rType = (map['ruleType'] ?? '').toString().toUpperCase();

        // 1. Spoken voice announcement inside cabin
        String spoken = "Warning! $title.";
        if (rType.contains('BRAKE')) {
          spoken = "Warning! Harsh braking detected. Decelerate smoothly to maintain traction.";
        } else if (rType.contains('ACCEL') || rType.contains('LAUNCH')) {
          spoken = "Advisory: Rapid acceleration surge detected. Accelerate gradually.";
        } else if (rType.contains('TURN') || rType.contains('SWERVE')) {
          spoken = "Caution! High-G cornering swerve detected. Slow down before turning.";
        } else if (rType.contains('SPEED')) {
          spoken = "Alert! Speed limit exceeded. Reduce vehicle speed immediately.";
        }
        VoiceService.speak(spoken);

        // 2. Physical haptic vibration
        SensorService.vibrate(duration: 800);
        HapticService.heavyImpact();

        // 3. System alert banner & notification
        NotificationService.showSafetyAlert("⚠️ $title", "$desc (-$points PTS)");
        onDriverAlertCallback?.call("⚠️ $title: $desc");

        // 4. Update trip provider state
        onRuleViolationCallback?.call(map);
      }
    });

    socket.on('traffic_condition_update', (data) {
      debugPrint('[SocketService] 🚦 Live Traffic Condition Update received: $data');
      if (data is Map) {
        final map = Map<String, dynamic>.from(data);
        final level = (map['level'] ?? map['trafficLevel'] ?? 'MODERATE').toString().toUpperCase();
        final roadName = map['roadName'] ?? 'Main Road';
        final speedLimit = (map['speedLimit'] as num?)?.toDouble() ?? (level == 'HEAVY' ? 20.0 : (level == 'MODERATE' ? 35.0 : 50.0));
        final delayMin = map['delayMinutes'] ?? (level == 'HEAVY' ? 12 : (level == 'MODERATE' ? 4 : 0));

        String spoken = "Traffic update: $level congestion on $roadName. Dynamic speed limit $speedLimit kilometers per hour.";
        if (level == 'HEAVY') {
          spoken = "Attention! Severe traffic congestion ahead on $roadName. Dynamic speed limit reduced to ${speedLimit.toInt()} km/h. Estimated delay: $delayMin minutes.";
        } else if (level == 'MODERATE') {
          spoken = "Notice: Moderate traffic flow on $roadName. Advisory speed limit ${speedLimit.toInt()} km/h.";
        } else if (level == 'CLEAR') {
          spoken = "Traffic clear on $roadName. Normal speed limit ${speedLimit.toInt()} km/h restored.";
        }

        VoiceService.speak(spoken);
        SensorService.vibrate(duration: 400);
        HapticService.mediumImpact();
        NotificationService.showSafetyAlert("🚦 TRAFFIC: $level", "Dynamic limit: ${speedLimit.toInt()} km/h ($roadName)");
        onDriverAlertCallback?.call("🚦 $level TRAFFIC: Limit ${speedLimit.toInt()} km/h");
        onTrafficUpdateCallback?.call(map);
      }
    });

    socket.on('traffic_update', (data) {
      if (data is Map) {
        onTrafficUpdateCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('traffic_snapshot', (data) {
      debugPrint('[SocketService] 🚦 Received Traffic Corridors Snapshot: $data');
      if (data is List) {
        onTrafficSnapshotCallback?.call(data);
      }
    });

    socket.on('v2v_proximity_message', (data) {
      debugPrint('[SocketService] 🚗 V2V Proximity Alert: $data');
      if (data is Map<String, dynamic>) {
        onV2VProximityMessageCallback?.call(data);
      } else if (data is Map) {
        onV2VProximityMessageCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('same_direction_drivers', (data) {
      if (data is List) {
        onSameDirectionDriversCallback?.call(data);
      }
    });

    socket.on('cross_delivery_available', (data) {
      debugPrint('[SocketService] 🤝 Cross-Delivery Available: $data');
      if (data is Map<String, dynamic>) {
        onCrossDeliveryAvailableCallback?.call(data);
      } else if (data is Map) {
        onCrossDeliveryAvailableCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('cross_delivery_credited_30', (data) {
      debugPrint('[SocketService] 💰 Cross-Delivery 30% Base Credited: $data');
      if (data is Map<String, dynamic>) {
        onCrossDeliveryCredited30Callback?.call(data);
      } else if (data is Map) {
        onCrossDeliveryCredited30Callback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('cross_delivery_assigned_70', (data) {
      debugPrint('[SocketService] 📦 Cross-Delivery Assigned (70% Payout): $data');
      if (data is Map<String, dynamic>) {
        onCrossDeliveryAssigned70Callback?.call(data);
      } else if (data is Map) {
        onCrossDeliveryAssigned70Callback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('driver_availability_updated', (data) {
      if (data is Map<String, dynamic>) {
        onDriverAvailabilityUpdatedCallback?.call(data);
      } else if (data is Map) {
        onDriverAvailabilityUpdatedCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('emergency_nearby_driver_alert', (data) {
      debugPrint('[SocketService] 🚨 Received Nearby Driver Emergency Alert: $data');
      if (data is Map<String, dynamic>) {
        onEmergencyNearbyDriverAlertCallback?.call(data);
      } else if (data is Map) {
        onEmergencyNearbyDriverAlertCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('driver_deadzone_status', (data) {
      if (data is Map) {
        final isDead = data['isDeadZone'] == true;
        _manualDeadZoneActive = isDead;
        onDeadZoneStatusChangedCallback?.call(isDead);
      }
    });

    socket.on('partnership_relay_assigned', (data) {
      debugPrint('[SocketService] 🤝 Partnership Relay Assigned (70% Bounty): $data');
      if (data is Map<String, dynamic>) {
        onPartnershipRelayAssignedCallback?.call(data);
      } else if (data is Map) {
        onPartnershipRelayAssignedCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('partnership_relay_initiated', (data) {
      debugPrint('[SocketService] 🤝 Partnership Relay Initiated (30% Credit): $data');
      if (data is Map<String, dynamic>) {
        onPartnershipRelayInitiatedCallback?.call(data);
      } else if (data is Map) {
        onPartnershipRelayInitiatedCallback?.call(Map<String, dynamic>.from(data));
      }
    });

    socket.on('driver_account_terminated', (data) {
      debugPrint('[SocketService] ⛔ DRIVER ACCOUNT TERMINATED RECEIVED: $data');
      if (data is Map<String, dynamic>) {
        onDriverAccountTerminatedCallback?.call(data);
      } else if (data is Map) {
        onDriverAccountTerminatedCallback?.call(Map<String, dynamic>.from(data));
      } else {
        onDriverAccountTerminatedCallback?.call({'reason': data?.toString() ?? 'Account deactivated by Fleet Command.'});
      }
    });

    socket.onDisconnect((_) {
       debugPrint('[SocketService] 🔌 Link Severed from host');
       connectionStatus = "Disconnected";
    });
  }

  static void emitInitiateCrossDeliveryHandover(Map<String, dynamic> data) {
    if (_socket != null && _socket!.connected) {
      _socket?.emit('initiate_cross_delivery_handover', data);
    }
  }

  static void emitAcceptCrossDeliveryHandover(Map<String, dynamic> data) {
    if (_socket != null && _socket!.connected) {
      _socket?.emit('accept_cross_delivery_handover', data);
    }
  }

  static Function(Map<String, dynamic> data)? onJobAssignedCallback;
  static Function(String? reportId)? onCrashConfirmedCallback;
  static Function(bool active)? onLiveCamRequestCallback;
  static Function(dynamic data)? onPotholeDetectedCallback;
  static Function(List<dynamic> list)? onPotholesSnapshotCallback;
  static Function(Map<String, dynamic> data)? onPotholeBroadcastCallback;
  static Function(Map<String, dynamic> data)? onPromptHazardConfirmationCallback;
  static Function(Map<String, dynamic> data)? onBlindCurveWarningCallback;
  static Function(Map<String, dynamic> data)? onVoiceBroadcastCallback;
  static Function(List<dynamic> list)? onGeofencesSyncCallback;

  static void requestGeofencesSync() {
    if (_socket == null || !_socket!.connected) return;
    _socket?.emit('get_geofences');
  }

  static void emitLiveFrame(String driverId, String base64Frame) {
    if (_socket == null || !_socket!.connected) return;
    _socket?.emit('live_frame', {
      'driverId': driverId,
      'frame': base64Frame,
      'timestamp': DateTime.now().toUtc().toIso8601String(),
    });
  }

  static void emitShiftStatus({
    required String driverId,
    required String status,
    required double lat,
    required double lng,
    String? driverName,
    String? regionId,
    String? region,
    String? vehicleType,
    String? vehiclePlate,
    String? vehicleModel,
  }) {
    final payload = {
      'driverId': driverId,
      'driverName': driverName,
      'status': status,
      'latitude': lat,
      'longitude': lng,
      'regionId': regionId,
      'region': region ?? regionId,
      if (vehicleType != null && vehicleType.isNotEmpty) 'vehicleType': vehicleType,
      if (vehiclePlate != null && vehiclePlate.isNotEmpty) 'vehiclePlate': vehiclePlate,
      if (vehicleModel != null && vehicleModel.isNotEmpty) 'vehicleModel': vehicleModel,
      'timestamp': DateTime.now().toIso8601String(),
    };
    _lastShiftStatusPayload = payload;

    if (_socket != null && _socket!.connected) {
      _socket?.emit('shift_status', payload);
    }
  }

  static void clearPendingTelemetry() {
    _lastPendingGpsUpdate = null;
    _offlineBuffer.clear();
    _lastShiftStatusPayload = {
      'status': 'offline',
      'timestamp': DateTime.now().toIso8601String(),
    };
  }

  static void emitCrashAlert({
    required String driverId,
    String? driverName,
    required String reason,
    required double lat,
    required double lng,
    double? speedBefore,
    double? speedAfter,
    double? gForce,
    double? accelX,
    double? accelY,
    double? accelZ,
    List<Map<String, dynamic>>? blackBoxData,
  }) {
    final payload = {
      'driverId': driverId,
      'driverName': driverName ?? 'Field Operator',
      'reason': reason,
      'status': 'emergency',
      'alertType': 'CRASH',
      'latitude': lat,
      'longitude': lng,
      'severity': 'CRITICAL',
      'speedBefore': speedBefore ?? 60.0,
      'speedAfter': speedAfter ?? 0.0,
      'gForce': gForce ?? 4.2,
      'accelX': accelX ?? 0.0,
      'accelY': accelY ?? 0.0,
      'accelZ': accelZ ?? 3.8,
      'blackBoxData': blackBoxData ?? [],
      'timestamp': DateTime.now().toIso8601String(),
      'isDeadZone': _manualDeadZoneActive || !isConnected,
    };

    if (_socket == null || !_socket!.connected || _manualDeadZoneActive) {
      _pendingCrashAlerts.add(payload);
      debugPrint('[SocketService] 📦 DEAD ZONE: Stored severe collision impact event offline (total buffered: ${_pendingCrashAlerts.length})');
      return;
    }

    _socket?.emit('crash_event', payload);
    _socket?.emit('crash_detected', payload);
    _socket?.emit('deadzone_impact_sync', payload);
  }

  static void emitEmergencyEscalation({required String driverId, String? reason}) {
    if (_socket == null || !_socket!.connected) return;
    final payload = {
      'driverId': driverId,
      'reason': reason ?? 'Emergency SOS / Verification Timer Expired',
      'timestamp': DateTime.now().toIso8601String(),
    };
    _socket?.emit('emergency_escalation', payload);
    _socket?.emit('driver_no_response', payload);
  }

  static void emitPingNoResponse({required String driverId, String? reason}) {
    if (_socket == null || !_socket!.connected) return;
    final payload = {
      'driverId': driverId,
      'reason': reason ?? 'Admin Safety Ping Expired: No Response from Driver (30s elapsed)',
      'timestamp': DateTime.now().toIso8601String(),
    };
    _socket?.emit('driver_no_response', payload);
    _socket?.emit('emergency_escalation', payload);
  }

  static void emitPotholeDetected({
    required double lat,
    required double lng,
    double? intensity,
    double? vibrationRate,
    String? roadName,
    String? driverId,
    String? driverName,
    String? regionId,
  }) {
    if (_socket == null || !_socket!.connected) return;
    _socket?.emit('pothole_detected', {
      'latitude': lat,
      'longitude': lng,
      'intensity': intensity ?? 0.85,
      'vibrationRate': vibrationRate ?? 3.2,
      'roadName': roadName ?? 'Main Transit Sector',
      'driverId': driverId,
      'driverName': driverName,
      'regionId': regionId,
      'timestamp': DateTime.now().toIso8601String(),
    });
  }

    static void emitConfirmRoadHazard({
    required String id,
    required String hazardType,
    required double lat,
    required double lng,
    String? roadName,
    String? driverId,
    String? driverName,
  }) {
    if (_socket == null || !_socket!.connected) return;
    _socket?.emit('confirm_road_hazard', {
      'id': id,
      'hazardType': hazardType,
      'latitude': lat,
      'longitude': lng,
      'roadName': roadName ?? 'Main Transit Corridor',
      'driverId': driverId,
      'driverName': driverName,
      'timestamp': DateTime.now().toIso8601String(),
    });
  }

  static void emitRuleViolation(Map<String, dynamic> data) {
    if (_socket == null || !_socket!.connected) return;
    _socket?.emit('rule_violation_alert', data);
  }

  static void emitJobAccepted(String orderId, String driverName) {
    if (_socket == null || !_socket!.connected) return;
    _socket?.emit('job_accepted', {
      'orderId': orderId,
      'driverName': driverName,
    });
  }

  static void emitJobRejected({required String orderId, String? driverId, String? reason}) {
    if (_socket == null || !_socket!.connected) return;
    _socket?.emit('job_rejected', {
      'orderId': orderId,
      'driverId': driverId,
      'reason': reason ?? 'Cancelled by driver',
    });
  }

  static void emitOrderCancelled({required String orderId, String? driverId, String? reason}) {
    if (_socket == null || !_socket!.connected) return;
    _socket?.emit('order_cancelled', {
      'orderId': orderId,
      'driverId': driverId,
      'reason': reason ?? 'Cancelled by driver',
    });
  }

  static void emitSafetyResponse({String? driverId, String? driverName}) {
    if (_socket == null || !_socket!.connected) return;
    final payload = {
      'driverId': driverId,
      'driverName': driverName,
      'status': 'safe',
      'reason': 'Operator confirmed SAFE on mobile device',
      'timestamp': DateTime.now().toIso8601String(),
    };
    _socket?.emit('safety_response', payload);
    _socket?.emit('driver_safety_confirmed', payload);
    _socket?.emit('driver_safe', payload);
  }

  static void emitLeaveStatus({
    required String driverId,
    String? driverName,
    required bool isOnLeave,
    String? reason,
    String? regionId,
  }) {
    if (_socket == null || !_socket!.connected) return;
    _socket?.emit('driver_leave_status', {
      'driverId': driverId,
      'driverName': driverName,
      'isOnLeave': isOnLeave,
      'reason': reason ?? '',
      'regionId': regionId,
      'timestamp': DateTime.now().toIso8601String(),
    });
  }

  static void emitGpsUpdate({
    String? tripId,
    String? driverId,
    String? driverName,
    String? regionId,
    String? region,
    String? vehicleType,
    String? vehiclePlate,
    String? vehicleModel,
    String? deliveryFrom,
    String? deliveryTo,
    String? orderItems,
    required double lat,
    required double lng,
    required double speed,
    required double heading,
    double? accelX,
    double? accelY,
    double? accelZ,
    double? vibrationRate,
    double? gyroX,
    double? gyroY,
    double? gyroZ,
    double? magX,
    double? magY,
    double? magZ,
    double? destLat,
    double? destLng,
    String? status,
    double? safetyScore,
    int? points,
    double? earnings,
    int? trips,
    double? distanceToday,
    int? harshBrakingCount,
    int? overspeedCount,
    int? sharpTurnCount,
    String? email,
    String? phoneNumber,
    String? emergencyContactName,
    String? emergencyContactPhone,
    String? familyRelationship,
  }) {
    final lowerName = (driverName ?? '').toLowerCase();
    final lowerId = (driverId ?? '').toLowerCase();
    if (lowerName.contains('unassigned') || lowerId.contains('unassigned') ) {
      return;
    }

    final payload = {
      'tripId': tripId,
      'driverId': driverId,
      'driverName': driverName,
      'regionId': regionId,
      'region': region ?? regionId,
      if (vehicleType != null && vehicleType.isNotEmpty) 'vehicleType': vehicleType,
      if (vehiclePlate != null && vehiclePlate.isNotEmpty) 'vehiclePlate': vehiclePlate,
      if (vehicleModel != null && vehicleModel.isNotEmpty) 'vehicleModel': vehicleModel,
      'deliveryFrom': deliveryFrom,
      'deliveryTo': deliveryTo,
      'orderItems': orderItems,
      'latitude': lat,
      'longitude': lng,
      'speed': speed,
      'heading': heading,
      'accelX': accelX,
      'accelY': accelY,
      'accelZ': accelZ,
      'vibrationRate': vibrationRate,
      'gyroX': gyroX,
      'gyroY': gyroY,
      'gyroZ': gyroZ,
      'magX': magX,
      'magY': magY,
      'magZ': magZ,
      'destLat': destLat,
      'destLng': destLng,
      'status': status,
      'safetyScore': safetyScore,
      'points': points ?? 0,
      'earnings': earnings ?? 0.0,
      'trips': trips ?? 0,
      'distanceToday': distanceToday ?? 0.0,
      'harshBrakingCount': harshBrakingCount ?? 0,
      'overspeedCount': overspeedCount ?? 0,
      'sharpTurnCount': sharpTurnCount ?? 0,
      if (email != null && email.isNotEmpty) 'email': email,
      if (phoneNumber != null && phoneNumber.isNotEmpty) 'phone': phoneNumber,
      if (phoneNumber != null && phoneNumber.isNotEmpty) 'phoneNumber': phoneNumber,
      if (emergencyContactName != null && emergencyContactName.isNotEmpty) 'emergencyContactName': emergencyContactName,
      if (emergencyContactPhone != null && emergencyContactPhone.isNotEmpty) 'emergencyContactPhone': emergencyContactPhone,
      if (familyRelationship != null && familyRelationship.isNotEmpty) 'familyRelationship': familyRelationship,
      'timestamp': DateTime.now().toUtc().toIso8601String()
    };

    _lastPendingGpsUpdate = payload;

    if (_socket != null && _socket!.connected && !_manualDeadZoneActive) {
      _socket?.emit('gps_update', payload);
    } else {
      if (_offlineBuffer.length >= 500) {
        _offlineBuffer.removeAt(0); // FIFO drop oldest point
      }
      _offlineBuffer.add(payload);
      if (!_manualDeadZoneActive) {
        _consecutiveErrors++;
        if (_consecutiveErrors >= 4 && !_isRediscovering) {
          _attemptAutoRecovery("demo-driver-token-${DateTime.now().millisecondsSinceEpoch}");
        }
      }
    }
  }

  static void emitRoadsideBreakdown({
    required String driverId,
    required String driverName,
    required String issueType,
    String? notes,
    required double lat,
    required double lng,
    String? vehiclePlate,
    String? orderId,
    bool? hasActiveOrder,
    String? dropAddress,
    String? pickupAddress,
    double? dropLat,
    double? dropLng,
    String? packageItems,
    double? totalAmount,
  }) {
    final payload = {
      'id': 'BRK-${DateTime.now().millisecondsSinceEpoch}',
      'driverId': driverId,
      'driverName': driverName,
      'issueType': issueType,
      'breakdownType': issueType,
      'notes': notes ?? '',
      'latitude': lat,
      'longitude': lng,
      'vehiclePlate': vehiclePlate ?? 'KA-19-PT-2026',
      'region': 'Puttur',
      'regionId': 'puttur_taluk',
      'status': 'emergency',
      'timestamp': DateTime.now().millisecondsSinceEpoch,
      'orderId': ?orderId,
      'hasActiveOrder': ?hasActiveOrder,
      'dropAddress': ?dropAddress,
      'pickupAddress': ?pickupAddress,
      'dropLat': ?dropLat,
      'dropLng': ?dropLng,
      'packageItems': ?packageItems,
      'totalAmount': ?totalAmount,
    };
    if (_socket != null && _socket!.connected) {
      _socket?.emit('roadside_breakdown_alert', payload);
      debugPrint('[SocketService] 🚨 Roadside breakdown alert emitted live: $issueType');
    } else {
      _pendingBreakdownAlerts.add(payload);
      debugPrint('[SocketService] 🚨 Roadside breakdown alert queued for offline sync (Ghat Mode): $issueType');
    }
  }

  static void emitSosAlert({
    required String driverId,
    required String driverName,
    required double lat,
    required double lng,
    String? reason,
    String? phone,
    String? vehiclePlate,
    double? speed,
    String? region,
    String? regionId,
  }) {
    final payload = {
      'id': 'SOS-${DateTime.now().millisecondsSinceEpoch}',
      'driverId': driverId,
      'driverName': driverName,
      'alertType': 'SOS',
      'reason': reason ?? 'Manual SOS Panic Triggered by Operator',
      'latitude': lat,
      'longitude': lng,
      'speed': speed ?? 0.0,
      'phone': phone ?? '+91 94812 55667',
      'vehiclePlate': vehiclePlate ?? 'KA-19-PT-2026',
      'region': region ?? 'Puttur',
      'regionId': regionId ?? 'puttur_taluk',
      'status': 'emergency',
      'timestamp': DateTime.now().toUtc().toIso8601String(),
    };
    if (_socket != null && _socket!.connected) {
      _socket?.emit('driver_sos_alert', payload);
      _socket?.emit('sos_alert', payload);
      debugPrint('[SocketService] 🚨 Driver SOS Panic alert emitted live: ${payload['reason']}');
    } else {
      _pendingSosAlerts.add(payload);
      debugPrint('[SocketService] 🚨 Driver SOS Panic alert queued for offline sync (Dead Zone Mode): ${payload['reason']}');
    }
  }

  static void forceSyncBuffer() {
    if (!isConnected || _socket == null) return;
    if (_pendingSosAlerts.isNotEmpty) {
      final pendingSos = List<Map<String, dynamic>>.from(_pendingSosAlerts);
      _pendingSosAlerts.clear();
      for (final sos in pendingSos) {
        _socket?.emit('driver_sos_alert', sos);
        _socket?.emit('sos_alert', sos);
      }
    }
    if (_pendingCrashAlerts.isNotEmpty) {
      final pendingCrashes = List<Map<String, dynamic>>.from(_pendingCrashAlerts);
      _pendingCrashAlerts.clear();
      for (final crash in pendingCrashes) {
        _socket?.emit('crash_event', crash);
        _socket?.emit('crash_detected', crash);
        _socket?.emit('deadzone_impact_sync', crash);
        debugPrint('[SocketService] 🚨 DEAD ZONE MANUAL SYNC: Emitted queued crash impact: ${crash['reason']}');
      }
    }
    if (_pendingBreakdownAlerts.isNotEmpty) {
      final pendingAlerts = List<Map<String, dynamic>>.from(_pendingBreakdownAlerts);
      _pendingBreakdownAlerts.clear();
      for (final alert in pendingAlerts) {
        _socket?.emit('roadside_breakdown_alert', alert);
      }
    }
    if (_offlineBuffer.isNotEmpty) {
      final burstBatch = List<Map<String, dynamic>>.from(_offlineBuffer);
      _offlineBuffer.clear();
      final firstDriverId = burstBatch.first['driverId'] ?? 'demo-driver';
      _socket?.emit('batch_offline_telemetry', {
        'driverId': firstDriverId,
        'count': burstBatch.length,
        'points': burstBatch,
        'syncedAt': DateTime.now().toUtc().toIso8601String(),
      });
      debugPrint('[SocketService] ⚡ GHAT MODE: Manually burst-synced ${burstBatch.length} buffered points!');
    }
  }

  static void emitLockedDashcamEvidence({
    required String driverId,
    String? driverName,
    required String reason,
    required List<Map<String, dynamic>> frames,
  }) {
    final payload = {
      'driverId': driverId,
      'driverName': driverName,
      'reason': reason,
      'timestamp': DateTime.now().millisecondsSinceEpoch,
      'frames': frames,
    };
    if (_socket != null && _socket!.connected) {
      _socket?.emit('locked_dashcam_evidence', payload);
    }
    debugPrint('[SocketService] 📹 Locked dashcam evidence emitted: ${frames.length} frames');
  }

  static void emitTripAnalysis(Map<String, dynamic> data) {
    if (_socket != null && _socket!.connected) {
      _socket?.emit('trip_telemetry_analysis', data);
    }
  }

  static void emitFatigueAlert({
    required String driverId,
    String? driverName,
    required String fatigueType,
    required int shiftMinutes,
    double? earValue,
  }) {
    if (_socket == null || !_socket!.connected) return;
    final payload = {
      'driverId': driverId,
      'driverName': driverName,
      'fatigueType': fatigueType,
      'shiftMinutes': shiftMinutes,
      'earValue': earValue ?? 0.18,
      'timestamp': DateTime.now().toUtc().toIso8601String(),
    };
    _socket?.emit('fatigue_alert', payload);
  }

  static void emitAvatarUpdate(Map<String, dynamic> data) {
    if (_socket != null && _socket!.connected) {
      _socket?.emit('driver_avatar_update', data);
    }
  }

  static void dispose() {
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;
    _connectedHost = null;
  }
}
