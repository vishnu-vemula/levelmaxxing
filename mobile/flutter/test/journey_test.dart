import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:levelmaxing_flutter/main.dart';
import 'package:levelmaxing_flutter/workspace.dart';

class _Fixture implements MobileWorkspace {
  String? suppliedToken;

  @override
  Future<DataMap?> open() async => null;

  @override
  Future<DataMap?> signIn(String token) async {
    suppliedToken = token;
    return {
      'status': 'online',
      'values': {'profile': emptyProfile()},
      'pending': <String>[],
      'conflicts': <String>[],
    };
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  testWidgets('development sign-in enters onboarding', (tester) async {
    final api = _Fixture();
    await tester.pumpWidget(LevelmaxingApp(workspace: api));
    await tester.pumpAndSettle();
    expect(find.text('Welcome back.'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'test-token');
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(api.suppliedToken, 'test-token');
    expect(find.text('What are you working toward?'), findsOneWidget);
  }, variant: const TargetPlatformVariant({TargetPlatform.android}));

  test('onboarding resumes after a profile checkpoint', () {
    expect(resumeStep(null), 0);
    final profile = {...emptyProfile(), 'name': 'Fixture', 'goal': 'Get stronger', 'experience': 'Beginner'};
    expect(resumeStep(profile), 1);
    expect(resumeStep({...profile, 'equipment': ['Dumbbells'], 'weekdays': ['Mon'], 'minutes': 45}), 2);
  });
}
