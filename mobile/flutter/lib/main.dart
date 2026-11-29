import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'theme.dart';
import 'workspace.dart';

part 'profile.dart';
part 'training.dart';
part 'diary.dart';
part 'tools.dart';
part 'account_screens.dart';

void main() => runApp(const LevelmaxingApp());

class LevelmaxingApp extends StatelessWidget {
  const LevelmaxingApp({super.key, this.workspace = const AndroidWorkspace()});
  final MobileWorkspace workspace;

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Levelmaxing',
    debugShowCheckedModeBanner: false,
    theme: levelTheme(false),
    darkTheme: levelTheme(true),
    home: _Home(workspace),
  );
}

enum _Route {
  today, train, add, food, progress, more, profile, workout, foodEntry, checkIn, settings, recipes, groceries, coach,
  library, guide, archive, exportData,
}

class _Home extends StatefulWidget {
  const _Home(this.workspace);
  final MobileWorkspace workspace;
  @override
  State<_Home> createState() => _HomeState();
}

class _HomeState extends State<_Home> {
  final _token = TextEditingController();
  final _stack = <_Route>[];
  DataMap? _state;
  bool _opening = true;
  bool _busy = false;
  String? _error;
  _Route _route = _Route.today;
  DateTime _day = DateTime.now();
  DataMap? _editFood;
  DataMap? _libraryPage;
  DataMap? _guide;
  DataMap? _archivePage;
  String _archiveKind = 'meals';
  DataMap? _export;
  String? _exportKind;
  String? _exportId;
  int _editor = 0;
  MobileWorkspace get _api => widget.workspace;
  bool get _supported => kDebugMode && defaultTargetPlatform == TargetPlatform.android;
  LevelColors get _colors => LevelColors.of(context);
  String get _today => dateKey(DateTime.now());

  @override
  void initState() {
    super.initState();
    if (_supported) unawaited(_perform(_api.open, 'Account unavailable. Try again.'));
  }

  @override
  void dispose() {
    _token.dispose();
    super.dispose();
  }

  DataMap? current(String section) => record(record(_state?['values'])?[section]);
  void _update(VoidCallback update) => setState(update);

  Future<void> _perform(Future<DataMap?> Function() action, String error, [VoidCallback? done]) async {
    if (_busy) return;
    setState(() { _busy = true; _error = null; });
    try {
      final latest = await action();
      if (!mounted) return;
      setState(() {
        _state = latest?['status'] == 'signed-out' ? null : latest;
        if (_state == null) {
          _stack.clear();
          _route = _Route.today;
          _day = DateTime.now();
          _editFood = null;
          _libraryPage = null;
          _guide = null;
          _archivePage = null;
          _export = null;
          _exportId = null;
          _token.clear();
        } else if (current('profile')?['onboarded'] != true &&
            ![_Route.profile, _Route.settings, _Route.more].contains(_route)) {
          _stack.clear();
          _route = _Route.profile;
          _editor++;
        }
        if (_state != null) done?.call();
      });
    } catch (_) {
      if (mounted) setState(() => _error = error);
    } finally {
      if (mounted) setState(() { _opening = false; _busy = false; });
    }
  }

  Future<void> save(String section, DataMap value, [VoidCallback? done]) {
    final expected = current(section);
    return _perform(() => _api.save(section, value, expected), 'Could not save. Review your entries and try again.', done);
  }

  void go(_Route route, {bool replace = false}) {
    if (_busy) return;
    setState(() {
      if (replace) {
        _stack.clear();
      } else if (_route != route) {
        _stack.add(_route);
      }
      _route = route;
      _error = null;
      _editor++;
    });
  }

  void back() {
    if (_busy || _stack.isEmpty) return;
    setState(() {
      _route = _stack.removeLast();
      _error = null;
      _editor++;
    });
  }

  @override
  Widget build(BuildContext context) {
    final screen = !_supported ? [
      header('Connect Levelmaxing'), note('This build has no configured sign-in service.'),
    ] : _opening ? [
      brand(), title('Train.\nEat.\nLevel up.', 59),
      card([const Center(child: Mascot(size: 120)), note('Opening your account.')], tone: _colors.primarySoft),
    ] : _state == null ? _signIn() : switch (_route) {
      _Route.today => _todayScreen(),
      _Route.train => _trainingScreen(),
      _Route.add => _addScreen(),
      _Route.food => _diary(),
      _Route.progress => _progress(),
      _Route.more => _more(),
      _Route.profile => [
        _ProfileEditor(
          key: ValueKey(_editor),
          page: this,
          original: current('profile'),
          busy: _busy,
          save: (value, done) => save('profile', value, done),
          finish: () { _stack.clear(); _route = _Route.today; _editor++; },
          cancel: back,
        ),
      ],
      _Route.workout => _workout(),
      _Route.foodEntry => _foodEntry(),
      _Route.checkIn => _checkIn(),
      _Route.settings => _settings(),
      _Route.recipes => _recipes(),
      _Route.groceries => _groceries(),
      _Route.coach => _coach(),
      _Route.library => _library(),
      _Route.guide => _guideScreen(),
      _Route.archive => _archive(),
      _Route.exportData => _exportScreen(),
    };
    return PopScope(
      canPop: _stack.isEmpty,
      onPopInvokedWithResult: (didPop, _) { if (!didPop) back(); },
      child: Scaffold(
        bottomNavigationBar: _state != null && _route != _Route.profile ? _navigation() : null,
        body: SafeArea(
          bottom: _state == null || _route == _Route.profile,
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 680),
              child: ListView(
                key: PageStorageKey(_route),
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 40),
                children: [
                  if (_stack.isNotEmpty && _route != _Route.profile)
                    Align(alignment: Alignment.centerLeft, child: pill('Back', back)),
                  if (_busy && !_opening) const LinearProgressIndicator(),
                  if (_error case final message?) note(message, error: true),
                  ...screen,
                ].map((child) => Padding(padding: const EdgeInsets.only(bottom: 16), child: child)).toList(),
              ),
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _signIn() => [
    brand(),
    header('Welcome back.', mascotSize: 77, yellow: true),
    card([
      title('Development account'),
      TextField(
        controller: _token, obscureText: true, enableSuggestions: false,
        autocorrect: false, decoration: const InputDecoration(labelText: 'Development token'),
        enabled: !_busy,
      ),
      action('Sign in', () {
        final token = _token.text.trim();
        if (token.isEmpty) return;
        _token.clear();
        FocusScope.of(context).unfocus();
        unawaited(_perform(() => _api.signIn(token), 'Sign-in failed. Check the development token and API connection.'));
      }),
      if (_error != null) action('Retry account connection', () => _perform(_api.open, 'Account unavailable. Try again.'), subtle: true),
    ]),
  ];

  Widget _navigation() {
    const tabs = [
      (_Route.today, 'Today', Icons.home_outlined),
      (_Route.train, 'Train', Icons.fitness_center),
      (_Route.add, 'Add', Icons.add),
      (_Route.food, 'Food', Icons.restaurant),
      (_Route.progress, 'Progress', Icons.show_chart),
    ];
    final selected = switch (_route) {
      _Route.foodEntry || _Route.recipes || _Route.groceries => _Route.food,
      _Route.workout => _Route.train,
      _Route.checkIn => _Route.progress,
      _ => _route,
    };
    return SafeArea(
      top: false,
      minimum: const EdgeInsets.symmetric(horizontal: 12, vertical: 3),
      child: Center(
        heightFactor: 1,
        child: Container(
          constraints: const BoxConstraints(maxWidth: 640),
          padding: const EdgeInsets.all(6),
          decoration: BoxDecoration(color: const Color(0xFF101114), borderRadius: BorderRadius.circular(28)),
          child: Row(children: tabs.map((tab) {
            final (route, label, icon) = tab;
            final isAdd = route == _Route.add;
            return Expanded(
              child: Semantics(
                label: label, selected: selected == route, button: true,
                child: Material(
                  borderRadius: BorderRadius.circular(22),
                  color: isAdd ? _colors.sun : selected == route ? const Color(0xFF34363E) : Colors.transparent,
                  child: InkWell(
                    onTap: _busy ? null : () => go(route, replace: true),
                    borderRadius: BorderRadius.circular(22),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: 44),
                        child: ExcludeSemantics(
                          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                            Icon(icon, color: isAdd ? const Color(0xFF101114) : Colors.white, size: 22),
                            if (!isAdd) Text(label, textAlign: TextAlign.center,
                              style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w700)),
                          ]),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            );
          }).toList()),
        ),
      ),
    );
  }

  Widget title(String label, [double size = 22, Color? color]) =>
      Semantics(header: true, child: Text(label, style: TextStyle(fontSize: size, color: color ?? _colors.ink, fontWeight: FontWeight.w900, letterSpacing: size > 30 ? -1.4 : -.45)));

  Widget note(String label, {bool error = false, Color? color}) => Semantics(
    liveRegion: error,
    child: Text(label, style: TextStyle(color: error ? _colors.error : color ?? _colors.muted, fontSize: 15)),
  );

  Widget header(String label, {String? detail, bool yellow = false, double mascotSize = 56}) => Row(
    children: [
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (detail != null) note(detail),
        title(label, 39),
      ])),
      const SizedBox(width: 14),
      Mascot(size: mascotSize, yellow: yellow),
    ],
  );

  Widget brand() => Row(children: [const Mascot(size: 34), const SizedBox(width: 8), title('Levelmaxing', 19)]);

  Widget card(List<Widget> children, {Color? tone}) => Container(
    padding: const EdgeInsets.all(17),
    decoration: BoxDecoration(color: tone ?? _colors.surface, borderRadius: BorderRadius.circular(26)),
    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (var i = 0; i < children.length; i++) ...[
        if (i > 0) const SizedBox(height: 12),
        children[i],
      ],
    ]),
  );

  Widget action(String label, VoidCallback handler, {bool subtle = false, bool yellow = false}) => FilledButton(
    onPressed: _busy ? null : handler,
    style: FilledButton.styleFrom(
      minimumSize: const Size(44, 52),
      backgroundColor: subtle ? _colors.canvas : yellow ? _colors.sun : _colors.primary,
      foregroundColor: subtle ? _colors.ink : yellow ? const Color(0xFF101114) : _colors.onPrimary,
      side: subtle ? BorderSide(color: _colors.border) : null,
      textStyle: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
    ),
    child: Text(label, textAlign: TextAlign.center),
  );

  Widget pill(String label, VoidCallback handler, {bool selected = false}) => Semantics(
    selected: selected,
    child: FilledButton(
      onPressed: _busy ? null : handler,
      style: FilledButton.styleFrom(
        backgroundColor: selected ? _colors.primary : _colors.surface,
        foregroundColor: selected ? _colors.onPrimary : _colors.ink,
        minimumSize: const Size(44, 44),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      ),
      child: Text(label, textAlign: TextAlign.center),
    ),
  );

  List<Widget> _todayScreen() {
    final profile = current('profile');
    final training = current('training');
    final workout = record(training?['session']);
    final name = textOf(profile, 'name').trim().split(' ').first;
    final programs = entries(training, 'programs');
    final active = programs.where((program) => program['id'] == training?['activeProgramId']).firstOrNull;
    final scheduled = entries(active, 'days').where((item) => item['weekday'] == DateTime.now().weekday % 7).firstOrNull;
    final finished = entries(training, 'history').where((item) {
      final finishDate = DateTime.tryParse(textOf(item, 'finishedAt'))?.toLocal();
      return finishDate != null && dateKey(finishDate) == _today;
    }).firstOrNull;
    final trainingCard = workout ?? finished ?? scheduled;
    final diary = entries(current('nutrition'), 'meals').where((item) => item['date'] == _today).toList();
    return [
      header(name.isEmpty ? 'Today' : 'Hey, $name', detail: MaterialLocalizations.of(context).formatFullDate(DateTime.now())),
      Align(alignment: Alignment.centerLeft, child: pill('Ask Max', () => go(_Route.coach))),
      Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        title(workout != null ? 'Pick up where you left off.' : finished != null ? 'Session done.' :
            scheduled != null ? "${textOf(scheduled, 'name')} is up." : 'Make today count.', 34),
        title(finished != null && workout == null ? 'Now refuel.' : "Let's move.", 34, _colors.primary),
      ]),
      card([
        note(workout != null ? 'Workout in progress' : finished != null ? 'Completed today' : 'Training', color: _colors.onPrimary),
        title(textOf(trainingCard ?? active, 'name', 'Your training program'), 29, _colors.onPrimary),
        note(trainingCard == null ? 'Choose or build a program to get started.' : "${entries(trainingCard, 'exercises').length} exercises", color: _colors.onPrimary),
        action(workout == null ? 'Open training' : 'Resume workout', () => go(workout == null ? _Route.train : _Route.workout), subtle: true),
      ], tone: _colors.primary),
      card([
        title('Food today'),
        ..._macroSummary(diary),
        action('Open food diary', () { _day = DateTime.now(); go(_Route.food); }, subtle: true),
      ], tone: _colors.sunSoft),
      _calendar(),
      card([
        title('Daily check-in'),
        note('Review energy, hunger, and sleep'),
        action('Check in', () => go(_Route.checkIn), subtle: true),
      ], tone: _colors.primarySoft),
      _weighInCard(),
      action('Account settings', () => go(_Route.settings), subtle: true),
      action('Search food', () { _editFood = null; go(_Route.foodEntry); }, subtle: true),
      action('Recipes', () => go(_Route.recipes), subtle: true),
      action('Learn a lift', _openLibrary, subtle: true),
      action('More tools', () => go(_Route.more), subtle: true),
    ];
  }

  Widget _calendar() {
    final monday = DateTime(_day.year, _day.month, _day.day - (_day.weekday - 1));
    return card([
      title('Calendar'),
      note(MaterialLocalizations.of(context).formatMonthYear(_day)),
      Wrap(spacing: 8, runSpacing: 4, children: [
        pill('Previous week', () => setState(() => _day = DateTime(_day.year, _day.month, _day.day - 7))),
        pill('Next week', () => setState(() => _day = DateTime(_day.year, _day.month, _day.day + 7))),
      ]),
      Wrap(spacing: 3, runSpacing: 4, children: [
        for (var i = 0; i < 7; i++) _dayPill(DateTime(monday.year, monday.month, monday.day + i)),
      ]),
    ]);
  }

  Widget _dayPill(DateTime date) =>
    Semantics(label: dateKey(date), child: pill('${date.day}', () {
      _day = date;
      if (_route == _Route.food) {
        setState(() {});
      } else {
        go(_Route.food);
      }
    }, selected: dateKey(_day) == dateKey(date)));

  List<Widget> _addScreen() => [
    header('Quick add', yellow: true),
    card([
      title('Food'),
      action('Log food', () { _editFood = null; go(_Route.foodEntry); }, yellow: true),
      action('Open saved meals', () => go(_Route.recipes), subtle: true),
    ], tone: _colors.sunSoft),
    card([title('Training'), action('Open training', () => go(_Route.train))], tone: _colors.primarySoft),
    card([
      title('Progress'), action('Log weight', () => go(_Route.progress)),
      action('Check in or log activity', () => go(_Route.checkIn), subtle: true),
    ], tone: _colors.successSoft),
    action('More tools and settings', () => go(_Route.more), subtle: true),
  ];

  List<Widget> _settings() {
    final profile = current('profile');
    return [
      header('Settings'),
      card([
        title('Account'), note('Development account'),
        action('Sign out', () => _perform(() async { await _api.signOut(); return null; }, 'Sign-out did not finish. Try again.'), subtle: true),
      ]),
      if (profile != null) card([
        title('Preferences'),
        action('Edit training profile', () => go(_Route.profile), subtle: true),
        Wrap(spacing: 8, children: [
          for (final unit in ['kg', 'lb']) pill(unit, () => save('profile', {...profile, 'units': unit}), selected: unit == profile['units']),
        ]),
      ], tone: _colors.primarySoft),
      _syncCard(),
      action('Export data', () { _export = null; go(_Route.exportData); }, subtle: true),
    ];
  }

  Widget _syncCard() {
    final pending = strings(_state, 'pending');
    final conflicts = strings(_state, 'conflicts');
    final message = conflicts.isNotEmpty ? 'Review a sync conflict.' : switch (_state?['status']) {
      'unavailable' => 'The sync response could not be verified.',
      'offline' => 'Offline. Saved entries remain on this device.',
      _ => pending.isEmpty ? 'Workspace up to date.' : 'Changes are waiting to sync.',
    };
    return card([
      title('Sync'), note(message),
      action('Sync now', () => _perform(_api.refresh, 'Sync is unavailable. Try again.')),
    ]);
  }

  List<Widget> _more() => [
    header('More tools'),
    action('Daily check-in', () => go(_Route.checkIn), subtle: true),
    action('Coach', () => go(_Route.coach), subtle: true),
    action('Groceries', () => go(_Route.groceries), subtle: true),
    action('Learning library', _openLibrary, subtle: true),
    action('Account settings', () => go(_Route.settings), subtle: true),
    _syncCard(),
    for (final section in strings(_state, 'conflicts')) card([
      title(section),
      note('You have an edit on this device and a different saved account version.'),
      for (final (keep, label) in [(true, "Keep this device's version"), (false, 'Use account version')])
        action(label, () async {
          if (!await confirm(label, 'Apply this choice to the $section section?')) return;
          await _perform(() => _api.resolve(section, keep), 'Could not resolve the conflict. Sync and try again.');
        }, subtle: true),
    ], tone: _colors.sunSoft),
  ];

  Future<bool> confirm(String heading, String message) async =>
      await showDialog<bool>(context: context, builder: (context) => AlertDialog(
        title: Text(heading), content: Text(message),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Confirm')),
        ],
      )) == true;
}
