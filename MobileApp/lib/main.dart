import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:mobile_app/app.dart';
import 'package:mobile_app/providers/auth_provider.dart';
import 'package:mobile_app/providers/dashboard_provider.dart';
import 'package:mobile_app/providers/sensor_provider.dart';
import 'package:mobile_app/providers/trip_provider.dart';
import 'package:mobile_app/providers/theme_provider.dart';
import 'package:mobile_app/services/notification_service.dart';
import 'package:mobile_app/services/socket_service.dart';
import 'package:mobile_app/services/voice_service.dart';

import 'package:mobile_app/services/discovery_service.dart';
import 'package:mobile_app/services/api_service.dart';
import 'package:mobile_app/core/navigation/tactical_router.dart';
import 'package:mobile_app/routes/app_routes.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  
  // Pre-warm backend auto-discovery asynchronously so login is instant
  DiscoveryService.autoDiscoverHost().then((host) {
    if (host != null) {
      ApiService.setCustomHost(host);
    }
  }).catchError((_) {});

  try {
    await NotificationService.init();
    await VoiceService.init();
  } catch (_) {}

  // Initialize Providers and load local profiles/history
  final authProvider = AuthProvider();
  final tripProvider = TripProvider();
  final sensorProvider = SensorProvider();
  final dashboardProvider = DashboardProvider();

  // Scope and reload telemetry history when driver logs in, switches, or logs out
  authProvider.onDriverChanged = (driverId) {
    if (driverId != null && driverId.isNotEmpty) {
      tripProvider.loadForDriver(driverId);
    } else {
      tripProvider.resetDriverData();
    }
  };

  SocketService.onDriverCheckPingCallback = (msg) {
     tripProvider.handleAdminPing(msg);
  };

  SocketService.onDriverAccountTerminatedCallback = (data) async {
    final myDriverId = authProvider.profile.driverId;
    final myEmail = authProvider.profile.email;
    final targetDriverId = data['driverId']?.toString();
    final targetUserId = data['userId']?.toString();
    final targetEmail = data['email']?.toString();
    final reason = data['reason']?.toString() ?? 'Violation of safety and operational policies.';

    // Check if event targets this driver or broadcast
    final bool isMe = (targetDriverId != null && targetDriverId.isNotEmpty && targetDriverId == myDriverId) ||
                      (targetUserId != null && targetUserId.isNotEmpty && targetUserId == myDriverId) ||
                      (targetEmail != null && targetEmail.isNotEmpty && targetEmail == myEmail) ||
                      (authProvider.isAuthenticated && (targetDriverId == null || targetDriverId.isEmpty));

    if (isMe) {
      final navState = TacticalRouter.navigatorKey.currentState;
      final navContext = TacticalRouter.navigatorKey.currentContext;

      if (navContext != null) {
        showDialog(
          context: navContext,
          barrierDismissible: false,
          builder: (dialogCtx) => AlertDialog(
            backgroundColor: const Color(0xFF0F172A),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(22),
              side: const BorderSide(color: Color(0xFFEF4444), width: 2),
            ),
            title: Row(
              children: const [
                Icon(Icons.block_rounded, color: Color(0xFFEF4444), size: 28),
                SizedBox(width: 10),
                Text(
                  "ACCOUNT TERMINATED",
                  style: TextStyle(
                    color: Colors.white,
                    fontWeight: FontWeight.w900,
                    fontSize: 15,
                    letterSpacing: 0.5,
                  ),
                ),
              ],
            ),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  "Your operator access has been revoked by Fleet Command.",
                  style: TextStyle(color: Colors.white70, fontSize: 13),
                ),
                const SizedBox(height: 12),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFF1E293B),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFDC2626).withValues(alpha: 0.5)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        "DISPATCHED REASON:",
                        style: TextStyle(
                          color: Color(0xFFEF4444),
                          fontSize: 10,
                          fontWeight: FontWeight.w900,
                          letterSpacing: 0.8,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        reason,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                const Text(
                  "Your session has ended. Logging out now.",
                  style: TextStyle(color: Colors.white54, fontSize: 11),
                ),
              ],
            ),
            actions: [
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFDC2626),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    padding: const EdgeInsets.symmetric(vertical: 12),
                  ),
                  onPressed: () async {
                    Navigator.of(dialogCtx).pop();
                    await authProvider.logout();
                    tripProvider.resetDriverData();
                    navState?.pushNamedAndRemoveUntil(
                      AppRoutes.login,
                      (route) => false,
                    );
                  },
                  child: const Text(
                    "LOGOUT NOW",
                    style: TextStyle(fontWeight: FontWeight.w900, letterSpacing: 0.8),
                  ),
                ),
              ),
            ],
          ),
        );
      } else {
        await authProvider.logout();
        tripProvider.resetDriverData();
        navState?.pushNamedAndRemoveUntil(
          AppRoutes.login,
          (route) => false,
        );
      }
    }
  };

  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
        ChangeNotifierProvider<AuthProvider>.value(value: authProvider),
        ChangeNotifierProvider<TripProvider>.value(value: tripProvider),
        ChangeNotifierProvider<SensorProvider>.value(value: sensorProvider),
        ChangeNotifierProvider<DashboardProvider>.value(value: dashboardProvider),
      ],
      child: const DriverSafetyApp(),
    ),
  );

  tripProvider.bindSensorProvider(sensorProvider);

  tripProvider.onShiftStateChanged = (active) {
    sensorProvider.setMonitoringActive(active);
  };

  // Trigger background routines asynchronously after UI mount
  authProvider.checkAuthStatus().then((_) {
    tripProvider.initHistory();
    tripProvider.checkShiftPersistence();
    sensorProvider.setMonitoringActive(tripProvider.isShiftActive);
  }).catchError((_) {});
}