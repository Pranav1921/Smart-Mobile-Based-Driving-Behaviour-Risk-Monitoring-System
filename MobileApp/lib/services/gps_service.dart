import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:geocoding/geocoding.dart';

class GpsService {
  GpsService._();

  static Future<bool> requestPermission() async {
    bool serviceEnabled;
    LocationPermission permission;

    serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) {
      debugPrint('[GpsService] Device GPS / Location services switch is OFF in Android quick settings.');
      return false;
    }

    permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
      if (permission == LocationPermission.denied) {
        debugPrint('[GpsService] Location permission was denied by user.');
        return false;
      }
    }
    
    if (permission == LocationPermission.deniedForever) {
      debugPrint('[GpsService] Location permission permanently denied. Enable in Settings -> Apps -> FleetGuard -> Permissions -> Location.');
      return false;
    }

    return true;
  }

  static Future<Position?> getCurrentLocation() async {
    try {
      final hasPerm = await requestPermission();
      if (!hasPerm) return null;
      Position? pos;
      try {
        pos = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.high,
            timeLimit: Duration(seconds: 8),
          ),
        );
      } catch (_) {
        try {
          pos = await Geolocator.getCurrentPosition(
            locationSettings: const LocationSettings(
              accuracy: LocationAccuracy.medium,
              timeLimit: Duration(seconds: 4),
            ),
          );
        } catch (_) {}
      }
      pos ??= await Geolocator.getLastKnownPosition();
      return pos;
    } catch (_) {
      try {
        return await Geolocator.getLastKnownPosition();
      } catch (__) {
        return null;
      }
    }
  }

  static final GpsKalmanFilter _kalman = GpsKalmanFilter();

  /// Returns a GPS position stream, requesting permission first.
  /// If permission is denied, the stream closes cleanly (no unhandled exception).
  static Stream<Position> getLocationStream({bool useKalmanFilter = true}) async* {
    final hasPerm = await requestPermission();
    if (!hasPerm) {
      debugPrint('[GpsService] Location permission denied.');
      return;
    }

    final rawStream = Geolocator.getPositionStream(
      locationSettings: const LocationSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 0, // Set to 0 for real-time indoor/simulated testing
        timeLimit: Duration(seconds: 10),
      ),
    ).handleError((err) {
      debugPrint('[GpsService] Location stream error: $err');
    });

    if (!useKalmanFilter) {
      yield* rawStream;
    } else {
      await for (final pos in rawStream) {
        yield _kalman.filter(pos);
      }
    }
  }

  static Future<String> getAddressFromLatLng(double lat, double lng) async {
    try {
      List<Placemark> placemarks = await placemarkFromCoordinates(lat, lng)
          .timeout(const Duration(seconds: 4));
      if (placemarks.isNotEmpty) {
        Placemark place = placemarks[0];
        final parts = <String>[];

        final street = place.street ?? place.name;
        if (street != null && street.trim().isNotEmpty && !street.contains('+')) {
          parts.add(street.trim());
        }

        final subLoc = place.subLocality;
        if (subLoc != null && subLoc.trim().isNotEmpty && !parts.contains(subLoc.trim())) {
          parts.add(subLoc.trim());
        }

        final city = place.locality;
        if (city != null && city.trim().isNotEmpty && !parts.contains(city.trim())) {
          parts.add(city.trim());
        }

        if (parts.isNotEmpty) {
          return parts.join(', ');
        }
      }
    } catch (_) {}
    return "Coordinates (${lat.toStringAsFixed(4)}, ${lng.toStringAsFixed(4)})";
  }
}

/// Mathematical 1D/2D Kalman Filter for GPS Noise Suppression.
/// Smooths out satellite jitter, altitude fluctuations, and velocity spikes.
class GpsKalmanFilter {
  final double _qMetersPerSecond; // Process noise
  double _variance = -1; // P: Error covariance
  double _lat = 0;
  double _lng = 0;
  double _speed = 0;
  DateTime? _lastTimestamp;

  GpsKalmanFilter({double qMetersPerSecond = 3.0}) : _qMetersPerSecond = qMetersPerSecond;

  /// Filters an incoming raw GPS fix and returns the smoothed position.
  Position filter(Position raw) {
    final now = raw.timestamp;
    final accuracy = raw.accuracy > 0 ? raw.accuracy : 5.0;

    if (_variance < 0) {
      // Initialize state with first measurement
      _lat = raw.latitude;
      _lng = raw.longitude;
      _speed = raw.speed;
      _variance = accuracy * accuracy;
      _lastTimestamp = now;
      return raw;
    }

    final dt = _lastTimestamp != null
        ? (now.difference(_lastTimestamp!).inMilliseconds / 1000.0)
        : 1.0;
    _lastTimestamp = now;

    if (dt > 0) {
      // Prediction step: add process variance over elapsed time
      _variance += dt * _qMetersPerSecond * _qMetersPerSecond;
    }

    // Measurement variance R = accuracy^2
    final r = accuracy * accuracy;

    // Kalman Gain K = P / (P + R)
    final k = _variance / (_variance + r);

    // Measurement update step
    _lat = _lat + k * (raw.latitude - _lat);
    _lng = _lng + k * (raw.longitude - _lng);
    _speed = _speed + k * (raw.speed - _speed);

    // Covariance update P = (1 - K) * P
    _variance = (1.0 - k) * _variance;

    return Position(
      latitude: _lat,
      longitude: _lng,
      timestamp: raw.timestamp,
      accuracy: accuracy * (1.0 - k),
      altitude: raw.altitude,
      altitudeAccuracy: raw.altitudeAccuracy,
      heading: raw.heading,
      headingAccuracy: raw.headingAccuracy,
      speed: _speed < 0 ? 0 : _speed,
      speedAccuracy: raw.speedAccuracy,
    );
  }

  void reset() {
    _variance = -1;
    _lastTimestamp = null;
  }
}

