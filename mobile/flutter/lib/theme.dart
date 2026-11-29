import 'package:flutter/material.dart';

class LevelColors {
  const LevelColors(this.dark);
  final bool dark;
  static LevelColors of(BuildContext context) => LevelColors(Theme.of(context).brightness == Brightness.dark);

  Color get canvas => Color(dark ? 0xFF101114 : 0xFFFFFFFF);
  Color get surface => Color(dark ? 0xFF1D1F28 : 0xFFF2F2F5);
  Color get ink => Color(dark ? 0xFFF8F8FC : 0xFF101114);
  Color get muted => Color(dark ? 0xFFB5B7C8 : 0xFF51545E);
  Color get border => Color(dark ? 0xFF373A47 : 0xFFDDDDE5);
  Color get inputBorder => Color(dark ? 0xFF7D8294 : 0xFF838593);
  Color get primary => Color(dark ? 0xFFA3B8FF : 0xFF2448E8);
  Color get onPrimary => Color(dark ? 0xFF131C42 : 0xFFFFFFFF);
  Color get primarySoft => Color(dark ? 0xFF202E5C : 0xFFD7E5FF);
  Color get sun => const Color(0xFFFFCF3A);
  Color get sunSoft => Color(dark ? 0xFF3F3211 : 0xFFFFF0B3);
  Color get successSoft => Color(dark ? 0xFF142E23 : 0xFFCDEFE0);
  Color get error => Color(dark ? 0xFFFFA099 : 0xFFA42723);
}

ThemeData levelTheme(bool dark) {
  final colors = LevelColors(dark);
  return ThemeData(
    brightness: dark ? Brightness.dark : Brightness.light,
    colorSchemeSeed: const Color(0xFF2448E8),
    scaffoldBackgroundColor: colors.canvas,
    inputDecorationTheme: InputDecorationThemeData(
      labelStyle: TextStyle(color: colors.muted),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(18)),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(18),
        borderSide: BorderSide(color: colors.inputBorder, width: 1.5),
      ),
    ),
  );
}

class Mascot extends StatelessWidget {
  const Mascot({super.key, this.size = 56, this.yellow = false});
  final double size;
  final bool yellow;
  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SizedBox.square(dimension: size, child: CustomPaint(painter: _MascotPainter(yellow))),
  );
}

class _MascotPainter extends CustomPainter {
  const _MascotPainter(this.yellow);
  final bool yellow;

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.shortestSide;
    final paint = Paint()..color = Color(yellow ? 0xFFFFCF3A : 0xFF2448E8);
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTRB(0, s * .03, s, s * .97), Radius.circular(s * .44)), paint);
    paint.color = Colors.white;
    canvas.save();
    canvas.translate(s / 2, s / 4);
    canvas.rotate(-.122);
    canvas.translate(-s / 2, -s / 4);
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTRB(s * .045, s * .18, s * .955, s * .28), Radius.circular(s * .03)), paint);
    canvas.restore();
    for (final x in [.34, .66]) {
      paint.color = Colors.white;
      canvas.drawCircle(Offset(s * x, s * .49), s * .125, paint);
      paint.color = const Color(0xFF101114);
      canvas.drawCircle(Offset(s * (x + .038), s * .49), s * .06, paint);
    }
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTRB(s * .4, s * .72, s * .6, s * .815), Radius.circular(s * .05)), paint);
  }

  @override
  bool shouldRepaint(_MascotPainter oldDelegate) => oldDelegate.yellow != yellow;
}
