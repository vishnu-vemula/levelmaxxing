import 'dart:convert';
import 'package:flutter/services.dart';

typedef DataMap = Map<String, dynamic>;

DataMap? record(Object? value) =>
    value is Map<String, dynamic> ? value : null;

List<DataMap> entries(DataMap? value, String key) =>
    (value?[key] as List?)?.whereType<DataMap>().toList() ?? [];

List<String> strings(DataMap? value, String key) =>
    (value?[key] as List?)?.whereType<String>().toList() ?? [];

String textOf(DataMap? value, String key, [String fallback = '']) =>
    value?[key]?.toString() ?? fallback;

int integer(DataMap? value, String key, [int fallback = 0]) =>
    (value?[key] as num?)?.toInt() ?? fallback;

const meals = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
const macros = ['calories', 'protein', 'carbs', 'fat'];
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const equipment = ['Bodyweight', 'Dumbbells', 'Barbell', 'Bench', 'Cable machine', 'Machines', 'Resistance bands', 'Pull-up bar'];
const muscles = ['Chest', 'Back', 'Shoulders', 'Arms', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core'];

DataMap emptyProfile() => {
  'name': '', 'goal': '', 'experience': '', 'equipment': <String>[],
  'weekdays': <String>[], 'minutes': 0, 'muscles': <String>[],
  'calories': null, 'units': 'kg', 'onboarded': false,
};

DataMap emptyTraining() => {'programs': <DataMap>[], 'activeProgramId': null, 'session': null, 'history': <DataMap>[]};
DataMap emptyNutrition() => {'meals': <DataMap>[], 'recipes': <DataMap>[], 'groceries': <DataMap>[]};
DataMap emptyJournal() => {'checkIns': <DataMap>[], 'activities': <DataMap>[], 'bookmarks': <String>[]};

DataMap upsert(DataMap data, String key, DataMap item) {
  final previous = entries(data, key);
  final index = previous.indexWhere((row) => row['id'] == item['id']);
  if (index < 0) {
    previous.add(item);
  } else {
    previous[index] = item;
  }
  return {...data, key: previous};
}

DataMap remove(DataMap data, String key, Object? id) => {
  ...data, key: entries(data, key).where((row) => row['id'] != id).toList(),
};

String dateKey(DateTime date) =>
    '${date.year.toString().padLeft(4, '0')}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';

String timestamp([DateTime? date]) {
  final value = (date ?? DateTime.now()).toUtc().toIso8601String();
  return '${value.substring(0, 23)}Z';
}

double? amountInput(String raw, double min, double max) {
  final clean = raw.trim().replaceAll(',', '.');
  if (!RegExp(r'^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$').hasMatch(clean)) {
    return null;
  }
  final value = double.tryParse(clean);
  return value != null && value.isFinite && value >= min && value <= max ? value : null;
}

String amount(num number) => number.toStringAsFixed(2).replaceFirst(RegExp(r'\.?0+$'), '');

String? barcode(String raw) {
  final digits = raw.trim();
  if (![8, 12, 13, 14].contains(digits.length) || !RegExp(r'^\d+$').hasMatch(digits)) return null;
  var total = 0;
  for (var current = digits.length - 2, weight = 3; current >= 0; current--, weight = 4 - weight) {
    total += int.parse(digits[current]) * weight;
  }
  return (10 - total % 10) % 10 == int.parse(digits[digits.length - 1]) ? digits : null;
}

int resumeStep(DataMap? profile) {
  if (profile == null || ['name', 'goal', 'experience'].any((key) => textOf(profile, key).trim().isEmpty)) {
    return 0;
  }
  if (strings(profile, 'equipment').isEmpty || strings(profile, 'weekdays').isEmpty || integer(profile, 'minutes') <= 0) {
    return 1;
  }
  return strings(profile, 'muscles').isEmpty ? 2 : 3;
}

abstract interface class MobileWorkspace {
  Future<DataMap?> open();
  Future<DataMap?> signIn(String token);
  Future<void> signOut();
  Future<DataMap?> refresh();
  Future<DataMap?> recordWeight(int grams, String date);
  Future<DataMap?> save(String section, DataMap input, DataMap? expected);
  Future<DataMap?> resolve(String section, bool keepLocal);
  Future<DataMap> starter(String name);
  Future<String> id();
  Future<void> share(String title, String text);
  Future<DataMap?> library(String query);
  Future<DataMap?> guide(String id);
  Future<DataMap?> archive(String kind, {DataMap? before, bool forExport = false});
  Future<DataMap?> exportPage(String? cursor);
  Future<DataMap?> archiveMove(String kind, String action, DataMap row);
}

class AndroidWorkspace implements MobileWorkspace {
  const AndroidWorkspace();
  static const channel = MethodChannel('org.levelmaxing.flutter/workspace');
  static const host = String.fromEnvironment('LEVELMAXING_LOCAL_HOST', defaultValue: '127.0.0.1');

  Future<DataMap?> _call(String method, [DataMap? args]) async {
    final value = await channel.invokeMethod<String>(method, args);
    return value == null ? null : record(jsonDecode(value));
  }

  @override
  Future<DataMap?> open() => _call('open', {'host': host});
  @override
  Future<DataMap?> signIn(String token) => _call('signIn', {'token': token});
  @override
  Future<void> signOut() => channel.invokeMethod<void>('signOut');
  @override
  Future<DataMap?> refresh() => _call('refresh');
  @override
  Future<DataMap?> recordWeight(int grams, String date) => _call('recordWeight', {'grams': grams, 'date': date});
  @override
  Future<DataMap?> save(String section, DataMap input, DataMap? expected) => _call('save', {
    'section': section, 'input': jsonEncode(input),
    'expected': expected == null ? null : jsonEncode(expected),
  });
  @override
  Future<DataMap?> resolve(String section, bool keepLocal) => _call('resolve', {
    'section': section, 'keepLocal': keepLocal,
  });
  @override
  Future<DataMap> starter(String name) async => (await _call('starterProgram', {'name': name}))!;
  @override
  Future<String> id() async => (await channel.invokeMethod<String>('id'))!;
  @override
  Future<void> share(String title, String text) => channel.invokeMethod<void>('shareText', {'title': title, 'text': text});
  @override
  Future<DataMap?> library(String query) => _call('library', {'query': query});
  @override
  Future<DataMap?> guide(String id) => _call('guide', {'id': id});
  @override
  Future<DataMap?> archive(String kind, {DataMap? before, bool forExport = false}) => _call('archive', {
    'kind': kind, 'before': before == null ? null : jsonEncode(before), 'export': forExport,
  });
  @override
  Future<DataMap?> exportPage(String? cursor) => _call('export', {'cursor': cursor});
  @override
  Future<DataMap?> archiveMove(String kind, String action, DataMap row) => _call('archiveMove', {
    'kind': kind, 'action': action, 'row': jsonEncode(row),
  });
}
