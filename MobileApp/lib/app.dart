import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'core/constants/app_strings.dart';
import 'core/navigation/tactical_router.dart';
import 'core/theme/neon_theme.dart';
import 'routes/app_routes.dart';
import 'providers/theme_provider.dart';
import 'screens/main_navigation_screen.dart';

class DriverSafetyApp extends StatelessWidget {
  const DriverSafetyApp({super.key});

  @override
  Widget build(BuildContext context) {
    final themeProvider = Provider.of<ThemeProvider>(context);

    return MaterialApp(
      navigatorKey: TacticalRouter.navigatorKey,
      key: const ValueKey('driver_safety_app_v4'),
      title: AppStrings.appName,
      debugShowCheckedModeBanner: false,
      initialRoute: AppRoutes.splash,
      routes: AppRoutes.routes,
      theme: ThemeData(
        useMaterial3: true,
        brightness: Brightness.light,
        scaffoldBackgroundColor: const Color(0xFFECEAE6),
      ),
      darkTheme: ThemeData(
        useMaterial3: true,
        brightness: Brightness.dark,
        scaffoldBackgroundColor: const Color(0xFF181615),
      ),
      themeMode: themeProvider.themeMode,
      onUnknownRoute: (settings) {
        return MaterialPageRoute(
          builder: (_) => const MainNavigationScreen(),
          settings: settings,
        );
      },

      builder: (context, child) {
        NeonColors.isDark = themeProvider.isDarkMode;
        return child!;
      },
    );
  }
}
