import 'dart:convert';
import 'dart:io';

class WeatherCondition {
  final double temperature;
  final double precipitation;
  final int weatherCode;
  final bool isMonsoonRain;
  final String statusText;
  final double speedReductionFactor;

  WeatherCondition({
    required this.temperature,
    required this.precipitation,
    required this.weatherCode,
    required this.isMonsoonRain,
    required this.statusText,
    required this.speedReductionFactor,
  });

  factory WeatherCondition.clear() {
    return WeatherCondition(
      temperature: 28.0,
      precipitation: 0.0,
      weatherCode: 0,
      isMonsoonRain: false,
      statusText: "CLEAR DRY ASPHALT // OPTIMAL GRIP",
      speedReductionFactor: 1.0,
    );
  }
}

class WeatherService {
  static WeatherCondition _cached = WeatherCondition.clear();
  static DateTime? _lastFetch;

  static WeatherCondition get currentCondition => _cached;

  static Future<WeatherCondition> fetchRoadWeather(double lat, double lng) async {
    final now = DateTime.now();
    if (_lastFetch != null && now.difference(_lastFetch!).inMinutes < 15) {
      return _cached;
    }

    try {
      final client = HttpClient();
      client.connectionTimeout = const Duration(seconds: 4);
      final url = Uri.parse(
        'https://api.open-meteo.com/v1/forecast?latitude=${lat.toStringAsFixed(3)}&longitude=${lng.toStringAsFixed(3)}&current=temperature_2m,precipitation,weather_code'
      );
      final req = await client.getUrl(url);
      final res = await req.close();
      if (res.statusCode == 200) {
        final body = await res.transform(utf8.decoder).join();
        final json = jsonDecode(body);
        final current = json['current'];
        if (current != null) {
          final double temp = (current['temperature_2m'] as num?)?.toDouble() ?? 28.0;
          final double precip = (current['precipitation'] as num?)?.toDouble() ?? 0.0;
          final int code = (current['weather_code'] as num?)?.toInt() ?? 0;

          // WMO weather codes for drizzle/rain/thunderstorm: 51-67, 80-82, 95-99
          final bool isRain = precip > 0.2 || (code >= 51 && code <= 67) || (code >= 80 && code <= 99);

          _cached = WeatherCondition(
            temperature: temp,
            precipitation: precip,
            weatherCode: code,
            isMonsoonRain: isRain,
            statusText: isRain ? "MONSOON WET ASPHALT // HYDROPLANING RISK" : "CLEAR DRY ROAD",
            speedReductionFactor: isRain ? 0.80 : 1.0,
          );
          _lastFetch = now;
        }
      }
    } catch (_) {
      // Graceful fallback to cached condition on offline / timeout
    }
    return _cached;
  }
}

