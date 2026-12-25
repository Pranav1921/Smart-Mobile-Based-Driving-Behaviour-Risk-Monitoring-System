import 'package:flutter/material.dart';

class AppColors {
  AppColors._();

  static bool isDark = false;

  // MINIMAL WHITE & GREEN PALETTE
  static const Color background = Color(0xFFF8FAFC);
  static const Color surface = Colors.white;
  static const Color card = Colors.white;

  // BRANDING: Light Red Palette
  static const Color primary = Color(0xFFE05252);
  static const Color secondary = Color(0xFFDC2626);
  static const Color accent = Color(0xFFEF5350);
  
  // STATUS
  static const Color success = Color(0xFFE05252);
  static const Color warning = Color(0xFFF59E0B);
  static const Color error = Color(0xFFEF4444);
  
  // TYPOGRAPHY
  static const Color textPrimary = Color(0xFF0F172A);
  static const Color textSecondary = Color(0xFF475569);
  static const Color textMuted = Color(0xFF94A3B8);
  
  // INTERFACE
  static const Color border = Color(0xFFE2E8F0);
  static const Color divider = Color(0xFFF1F5F9);

  static Color get glowColor => primary.withValues(alpha: 0.2);
}
