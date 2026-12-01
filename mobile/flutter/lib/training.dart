part of 'main.dart';

extension _TrainingViews on _HomeState {
  List<Widget> _trainingScreen() {
    final training = current('training') ?? emptyTraining();
    final session = record(training['session']);
    final history = entries(training, 'history');
    return [
      header('Training'),
      if (session != null) card([
        title(textOf(session, 'name')),
        action('Resume workout', () => go(_Route.workout)),
      ], tone: _colors.primarySoft),
      for (final program in entries(training, 'programs')) card([
        title(textOf(program, 'name')),
        if (program['id'] == training['activeProgramId']) note('Active program')
        else action('Activate program', () => save('training', {...training, 'activeProgramId': program['id']}), subtle: true),
        action('Edit program', () => _editProgram(training, program), subtle: true),
        action('Duplicate program', () => _duplicateProgram(training, program), subtle: true),
        for (final day in entries(program, 'days')) ...[
          note("${day['name']} · ${entries(day, 'exercises').length} exercises"),
          action("Edit ${day['name']}", () => _editTrainingDay(training, program, day), subtle: true),
          if (session == null) action("Start ${day['name']}", () => _startWorkout(training, program, day)),
        ],
        action('Add training day', () => _editTrainingDay(training, program, null), subtle: true),
        if (session?['programId'] != program['id']) action('Remove program', () async {
          if (!await confirm('Remove program', textOf(program, 'name')) || !mounted) return;
          final next = remove(training, 'programs', program['id']);
          if (training['activeProgramId'] == program['id']) next['activeProgramId'] = null;
          await save('training', next);
        }, subtle: true),
      ]),
      action('Build a program', () => _editProgram(training, null)),
      for (final template in ['Dumbbell full body', 'Barbell upper / lower'])
        action('Add $template', () => _perform(() async {
          final program = await _api.starter(template);
          return _api.save('training', upsert(training, 'programs', program), current('training'));
        }, 'Could not add the program.'), subtle: true),
      card([
        title('Workout history'),
        action('Workout archive', () => _openArchive('workouts'), subtle: true),
        if (history.isEmpty) note('No finished workouts.'),
        for (final workout in history.take(30))
          note("${workout['name']} · ${_workoutDate(workout)} · ${entries(workout, 'exercises').fold<int>(0, (sum, exercise) => sum + entries(exercise, 'logged').length)} sets"),
      ]),
    ];
  }

  void _startWorkout(DataMap training, DataMap program, DataMap day) {
    unawaited(_perform(() async {
      final session = {
        'id': await _api.id(), 'name': day['name'], 'programId': program['id'], 'dayId': day['id'],
        'startedAt': timestamp(), 'finishedAt': null, 'restEndsAt': null,
        'exercises': [for (final exercise in entries(day, 'exercises')) {...exercise, 'logged': <DataMap>[]}],
      };
      return _api.save('training', {...training, 'session': session}, current('training'));
    }, 'Could not start the workout.', () {
      _stack.add(_route);
      _route = _Route.workout;
    }));
  }

  List<Widget> _workout() {
    final training = current('training') ?? emptyTraining();
    final workout = record(training['session']);
    if (workout == null) return [
      header('Workout'),
      action('Open training', () => go(_Route.train, replace: true)),
    ];
    final unit = textOf(current('profile'), 'units', 'kg');
    final gramsPerUnit = unit == 'lb' ? 453.59237 : 1000.0;
    final deadline = DateTime.tryParse(textOf(workout, 'restEndsAt'));
    final exercises = entries(workout, 'exercises');
    return [
      header(textOf(workout, 'name'), detail: 'Workout session'),
      if (deadline != null && deadline.isAfter(DateTime.now())) card([
        _RestDisplay(key: ValueKey(deadline), deadline: deadline, page: this),
        action('+15 seconds', () async {
          final proposed = deadline.add(const Duration(seconds: 15));
          final latest = DateTime.now().add(const Duration(hours: 1));
          await save('training', {
            ...training, 'session': {...workout, 'restEndsAt': timestamp(proposed.isBefore(latest) ? proposed : latest)},
          });
        }, subtle: true),
        action('Skip rest', () => save('training', {...training, 'session': {...workout, 'restEndsAt': null}}), subtle: true),
      ], tone: _colors.sunSoft),
      for (final exercise in exercises) card([
        title(textOf(exercise, 'name')),
        note("${exercise['sets']} × ${exercise['reps']} reps"),
        for (final logged in entries(exercise, 'logged'))
          action("${logged['reps']} reps · ${amount(integer(logged, 'grams') / gramsPerUnit)} $unit",
            () => _editSet(training, workout, exercise, unit, logged), subtle: true),
        action('Log set', () => _editSet(training, workout, exercise, unit, null)),
      ]),
      action('Finish workout', () async {
        if (exercises.every((exercise) => entries(exercise, 'logged').isEmpty)) {
          _update(() => _error = 'Log at least one set before you finish.');
          return;
        }
        await save('training', {
          ...training, 'session': null,
          'history': [
            {...workout, 'finishedAt': timestamp(), 'restEndsAt': null},
            ...entries(training, 'history'),
          ],
        }, () {
          if (_stack.lastOrNull == _Route.train) _stack.removeLast();
          _route = _Route.train;
        });
      }),
    ];
  }

  Future<void> _editSet(DataMap training, DataMap workout, DataMap exercise, String unit, DataMap? logged) async {
    final gramsPerUnit = unit == 'lb' ? 453.59237 : 1000.0;
    final update = await showDialog<DataMap>(context: context, builder: (dialogContext) => AlertDialog(
      title: Text(logged == null ? 'Log set' : 'Edit set'),
      content: SingleChildScrollView(child: _EditCard(
        page: this, label: 'Save',
        inputs: [
          _Input('reps', 'Reps', value: textOf(logged ?? exercise, 'reps'), number: true, limit: 4),
          _Input('weight', 'Weight ($unit)', value: (integer(logged, 'grams') / gramsPerUnit).toStringAsFixed(3), number: true, limit: 10),
        ],
        submit: (fields) async {
          final reps = int.tryParse(fields['reps']!.trim());
          final load = amountInput(fields['weight']!, 0, 2000000 / gramsPerUnit);
          if (reps == null || reps < 1 || reps > 1000 || load == null) return 'Enter valid reps and weight.';
          if (logged == null && entries(exercise, 'logged').length >= 100) return 'This exercise already has 100 logged sets.';
          Navigator.pop(dialogContext, {'reps': reps, 'grams': (load * gramsPerUnit).round()});
          return null;
        },
      )),
      actions: [
        TextButton(onPressed: () => Navigator.pop(dialogContext), child: const Text('Cancel')),
        if (logged != null) TextButton(
          onPressed: () => Navigator.pop(dialogContext, {'remove': true}),
          child: const Text('Remove'),
        ),
      ],
    ));
    if (!mounted || update == null) return;
    await _perform(() async {
      final revisedExercise = update['remove'] == true ? remove(exercise, 'logged', logged!['id']) :
          upsert(exercise, 'logged', {'id': logged?['id'] ?? await _api.id(), ...update});
      final revised = upsert(workout, 'exercises', revisedExercise);
      final restSeconds = integer(exercise, 'restSeconds');
      if (logged == null && restSeconds > 0) {
        revised['restEndsAt'] = timestamp(DateTime.now().add(Duration(seconds: restSeconds)));
      }
      return _api.save('training', {...training, 'session': revised}, current('training'));
    }, 'Could not save the set.');
  }

  String _workoutDate(DataMap workout) {
    final completed = DateTime.tryParse(textOf(workout, 'finishedAt'))?.toLocal();
    return completed == null ? '' : dateKey(completed);
  }

  Future<void> _editProgram(DataMap training, DataMap? program) async {
    final expected = current('training');
    final form = await _ask(program == null ? 'Build a program' : 'Edit program', [
      _Input('name', 'Program name', value: textOf(program, 'name')),
      if (program == null) ...const [
        _Input('day', 'Training day name', value: 'Day 1'),
        _Input('exercise', 'First exercise'),
      ],
    ]);
    if (form == null || !mounted) return;
    final name = form['name']!.trim();
    final day = form['day']?.trim();
    final exercise = form['exercise']?.trim();
    if (name.isEmpty || day == '' || exercise == '') {
      _update(() => _error = 'Enter the program, training day and exercise names.');
      return;
    }
    await _perform(() async {
      final next = program != null ? {...program, 'name': name} : {
        'id': await _api.id(), 'name': name, 'days': [
          {'id': await _api.id(), 'name': day, 'exercises': [await _prescription(exercise!)]},
        ],
      };
      return _api.save('training', upsert(training, 'programs', next), expected);
    }, 'Could not save the program.');
  }

  Future<DataMap> _prescription(String name) async => {
    'id': await _api.id(), 'name': name, 'sets': 3, 'reps': 8, 'restSeconds': 90,
  };

  Future<void> _duplicateProgram(DataMap training, DataMap program) => _perform(() async {
    final days = [
      for (final day in entries(program, 'days')) {
        ...day,
        'id': await _api.id(),
        'exercises': [for (final exercise in entries(day, 'exercises')) {...exercise, 'id': await _api.id()}],
      },
    ];
    final name = textOf(program, 'name');
    final label = name.length > 113 ? name.substring(0, 113) : name;
    final next = {...program, 'id': await _api.id(), 'name': '$label (copy)', 'days': days};
    return _api.save('training', upsert(training, 'programs', next), training);
  }, 'Could not duplicate the program.');

  Future<void> _editTrainingDay(DataMap training, DataMap program, DataMap? day) async {
    const week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    final days = entries(program, 'days');
    final weekday = integer(day, 'weekday', -1);
    final form = await _ask(day == null ? 'Add training day' : 'Edit training day', [
      _Input('name', 'Training day name', value: textOf(day, 'name', 'Day ${days.length + 1}')),
      _Input('weekday', 'Scheduled weekday', value: weekday < 0 ? 'Any day' : week[weekday], options: ['Any day', ...week]),
      if (day == null) const _Input('exercise', 'First exercise'),
    ]);
    if (!mounted || form == null) return;
    final name = form['name']!.trim();
    final exercise = form['exercise']?.trim();
    if (name.isEmpty || exercise == '') {
      _update(() => _error = 'Enter the training day and exercise names.');
      return;
    }
    DataMap? updatedDay;
    await _perform(() async {
      final scheduled = week.indexOf(form['weekday']!);
      final next = {
        ...?day, 'id': day?['id'] ?? await _api.id(), 'name': name,
        'exercises': day == null ? [await _prescription(exercise!)] : entries(day, 'exercises'),
      };
      if (scheduled < 0) {
        next.remove('weekday');
      } else {
        next['weekday'] = scheduled;
      }
      updatedDay = next;
      return _api.save('training', upsert(training, 'programs', upsert(program, 'days', next)), training);
    }, 'Could not save the training day.');
    if (!mounted || _error != null || updatedDay == null) return;
    final latest = current('training');
    if (latest == null) return;
    final latestProgram = entries(latest, 'programs').where((item) => item['id'] == program['id']).firstOrNull;
    if (latestProgram != null) await _exerciseMenu(latest, latestProgram, updatedDay!);
  }

  Future<void> _exerciseMenu(DataMap training, DataMap program, DataMap day) async {
    final exercises = entries(day, 'exercises');
    final selected = await showDialog<int>(context: context, builder: (dialogContext) => SimpleDialog(
      title: Text(textOf(day, 'name')),
      children: [
        for (var i = 0; i < exercises.length; i++) SimpleDialogOption(
          onPressed: () => Navigator.pop(dialogContext, i), child: Text(textOf(exercises[i], 'name'))),
        SimpleDialogOption(onPressed: () => Navigator.pop(dialogContext, exercises.length), child: const Text('Add exercise')),
        if (entries(program, 'days').length > 1) SimpleDialogOption(
          onPressed: () => Navigator.pop(dialogContext, -1), child: const Text('Remove day')),
      ],
    ));
    if (!mounted || selected == null) return;
    if (selected == -1) {
      if (await confirm('Remove training day', textOf(day, 'name')) && mounted) {
        await save('training', upsert(training, 'programs', remove(program, 'days', day['id'])));
      }
      return;
    }
    final exercise = selected < exercises.length ? exercises[selected] : null;
    final form = await _ask(exercise == null ? 'Add exercise' : 'Edit exercise', [
      _Input('name', 'Exercise name', value: textOf(exercise, 'name')),
      _Input('sets', 'Sets', value: textOf(exercise, 'sets', '3'), number: true),
      _Input('reps', 'Reps', value: textOf(exercise, 'reps', '8'), number: true),
      _Input('rest', 'Rest seconds', value: textOf(exercise, 'restSeconds', '90'), number: true),
    ]);
    if (form == null || !mounted) return;
    final name = form['name']!.trim();
    final sets = int.tryParse(form['sets']!.trim()) ?? 0;
    final reps = int.tryParse(form['reps']!.trim()) ?? 0;
    final rest = int.tryParse(form['rest']!.trim()) ?? -1;
    if (name.isEmpty || sets < 1 || sets > 100 || reps < 1 || reps > 1000 || rest < 0 || rest > 3600) {
      _update(() => _error = 'Enter a name and valid sets, reps, and rest seconds.');
      return;
    }
    await _perform(() async {
      final next = {'id': exercise?['id'] ?? await _api.id(), 'name': name, 'sets': sets, 'reps': reps, 'restSeconds': rest};
      return _api.save('training', upsert(training, 'programs', upsert(program, 'days', upsert(day, 'exercises', next))), training);
    }, 'Could not save the exercise.');
  }
}

class _RestDisplay extends StatefulWidget {
  const _RestDisplay({super.key, required this.deadline, required this.page});
  final DateTime deadline;
  final _HomeState page;

  @override
  State<_RestDisplay> createState() => _RestDisplayState();
}

class _RestDisplayState extends State<_RestDisplay> {
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(milliseconds: 250), (_) {
      if (!widget.deadline.isAfter(DateTime.now())) _timer?.cancel();
      setState(() {});
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final remaining = (widget.deadline.difference(DateTime.now()).inMilliseconds / 1000).ceil();
    return widget.page.title(remaining <= 0 ? 'Rest complete' : 'Rest · ${remaining ~/ 60}:${(remaining % 60).toString().padLeft(2, '0')}');
  }
}
