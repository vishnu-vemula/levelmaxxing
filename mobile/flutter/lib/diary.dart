part of 'main.dart';

class _Input {
  const _Input(this.key, this.label, {this.value = '', this.number = false, this.limit = 120, this.lines = 1, this.options});
  final String key;
  final String label;
  final String value;
  final bool number;
  final int limit;
  final int lines;
  final List<String>? options;
}

class _EditCard extends StatefulWidget {
  const _EditCard({super.key, required this.page, required this.inputs, required this.submit, required this.label,
    this.heading, this.tone, this.yellow = false});
  final _HomeState page;
  final List<_Input> inputs;
  final Future<String?> Function(Map<String, String>) submit;
  final String label;
  final String? heading;
  final Color? tone;
  final bool yellow;

  @override
  State<_EditCard> createState() => _EditCardState();
}

class _EditCardState extends State<_EditCard> {
  late final _values = {for (final input in widget.inputs) input.key: input.value};
  String? _error;

  @override
  Widget build(BuildContext context) {
    final page = widget.page;
    return page.card([
      if (widget.heading case final heading?) page.title(heading),
      for (final input in widget.inputs)
        if (input.options case final options?) ...[
          page.note(input.label),
          Wrap(spacing: 6, runSpacing: 4, children: [
            for (final option in options) page.pill(option, () => setState(() => _values[input.key] = option),
              selected: _values[input.key] == option),
          ]),
        ] else TextFormField(
          initialValue: input.value,
          enabled: !page._busy,
          maxLength: input.limit,
          maxLines: input.lines,
          decoration: InputDecoration(labelText: input.label, counterText: ''),
          keyboardType: input.number ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
          onChanged: (value) => _values[input.key] = value,
        ),
      if (_error case final error?) page.note(error, error: true),
      page.action(widget.label, () async {
        FocusScope.of(context).unfocus();
        final issue = await widget.submit(Map.of(_values));
        if (mounted) setState(() => _error = issue);
      }, yellow: widget.yellow),
    ], tone: widget.tone);
  }
}

extension _DiaryViews on _HomeState {
  String _displayWeight(DataMap entry) {
    final unit = textOf(current('profile'), 'units', 'kg');
    final ratio = unit == 'lb' ? 453.59237 : 1000.0;
    return "${amount(integer(entry, 'grams') / ratio)} $unit";
  }

  Widget _weighInCard() {
    final rows = entries(record(_state?['weight']), 'rows');
    final logged = rows.any((row) => row['measuredOn'] == _today);
    final latest = rows.firstOrNull;
    return card([
      title(logged ? 'Weigh-in logged' : 'Weigh-in'),
      note(latest == null ? 'Start a weight history' : "${_displayWeight(latest)} · ${latest['measuredOn']}"),
      action(logged ? 'Review' : 'Log weight', () => go(_Route.progress), subtle: true),
    ], tone: _colors.successSoft);
  }

  List<Widget> _progress() {
    final weight = record(_state?['weight']);
    final rows = entries(weight, 'rows');
    final unit = textOf(current('profile'), 'units', 'kg');
    return [
      header('Progress'),
      _EditCard(
        key: ValueKey('weight-$_editor-${rows.length}'), page: this,
        heading: 'Log weight', label: 'Save weight', tone: _colors.successSoft,
        inputs: [
          _Input('weight', 'Weight ($unit)', number: true, limit: 10),
          _Input('date', 'Date (YYYY-MM-DD)', value: _today, limit: 10),
        ],
        submit: (fields) async {
          final ratio = unit == 'lb' ? 453.59237 : 1000.0;
          final grams = ((amountInput(fields['weight']!, 0, 1000) ?? 0) * ratio).round();
          final raw = fields['date']!.trim();
          final date = DateTime.tryParse(raw);
          if (grams < 20000 || grams > 450000 || date == null || dateKey(date) != raw || raw.compareTo(_today) > 0) {
            return 'Enter a supported weight and a date through today.';
          }
          await _perform(() => _api.recordWeight(grams, raw), 'Could not save the weight.');
          return null;
        },
      ),
      card([
        title('Weight history'),
        if (weight?['attention'] == true) note('Weight sync needs attention. Your entries remain on this device.', error: true),
        if (integer(weight, 'pending') > 0) note("${integer(weight, 'pending')} pending weight entries"),
        if (rows.isEmpty) note('No weigh-ins yet.'),
        for (final row in rows.take(50)) note("${row['measuredOn']} · ${_displayWeight(row)}"),
      ]),
      action('Daily check-in', () => go(_Route.checkIn), subtle: true),
      action('More tools', () => go(_Route.more), subtle: true),
    ];
  }

  List<Widget> _macroSummary(List<DataMap> foods) {
    final totals = {
      for (final key in macros) key: foods.fold<num>(0, (sum, item) => sum + ((record(item['macros'])?[key] as num?) ?? 0)),
    };
    final target = integer(current('profile'), 'calories');
    final remaining = target - totals['calories']!;
    return [
      title("${amount(totals['calories']!)} kcal logged", 29),
      if (target > 0) LinearProgressIndicator(
        value: (totals['calories']! / target).clamp(0, 1).toDouble(),
        semanticsLabel: 'Daily calorie target progress',
      ),
      note(target <= 0 ? 'No daily calorie target set.' :
          '${amount(remaining.abs())} kcal ${remaining >= 0 ? "left" : "over target"} · $target kcal target'),
      note("Protein ${amount(totals['protein']!)} g   Carbs ${amount(totals['carbs']!)} g   Fat ${amount(totals['fat']!)} g"),
    ];
  }

  List<Widget> _diary() {
    final foods = entries(current('nutrition'), 'meals').where((item) => item['date'] == dateKey(_day)).toList();
    return [
      header('Food diary', detail: MaterialLocalizations.of(context).formatFullDate(_day), yellow: true),
      card(_macroSummary(foods), tone: _colors.sunSoft),
      action('Recipes', () => go(_Route.recipes), subtle: true),
      action('Groceries', () => go(_Route.groceries), subtle: true),
      action('Food archive', () => _openArchive('meals'), subtle: true),
      _calendar(),
      for (final meal in meals) card([
        title(meal),
        if (!foods.any((food) => food['meal'] == meal)) note('Nothing logged.'),
        for (final food in foods.where((item) => item['meal'] == meal)) ...[
          action("${food['name']} · ${amount((record(food['macros'])?['calories'] as num?) ?? 0)} kcal", () {
            _editFood = food;
            go(_Route.foodEntry);
          }, subtle: true),
          action("Copy ${food['name']}", () => _copyMeals([food]), subtle: true),
        ],
        if (foods.any((food) => food['meal'] == meal))
          action('Copy $meal', () => _copyMeals(foods.where((food) => food['meal'] == meal).toList()), subtle: true),
        action('Add food to $meal', () { _editFood = {'meal': meal}; go(_Route.foodEntry); }, subtle: true),
      ]),
    ];
  }

  List<Widget> _foodEntry() {
    final nutrition = current('nutrition') ?? emptyNutrition();
    final food = _editFood;
    final id = food?['id'];
    final recordedMacros = record(food?['macros']);
    return [
      header(id == null ? 'Add food' : 'Edit food', detail: dateKey(_day), yellow: true),
      if (id == null) card([
        title('Find food'),
        action('Search recent foods', _findFood, subtle: true),
        action('Enter package label', () => _packageLabel(null), subtle: true),
        action('Barcode', _findBarcode, subtle: true),
      ], tone: _colors.primarySoft),
      _EditCard(
        key: ValueKey(_editor), page: this,
        inputs: [
          _Input('name', 'Food name', value: textOf(food, 'name')),
          _Input('quantity', 'Amount', value: textOf(food, 'quantity', '1'), number: true),
          _Input('unit', 'Unit', value: textOf(food, 'unit', 'serving'), limit: 50),
          for (final macro in macros)
            _Input(macro, '${macro[0].toUpperCase()}${macro.substring(1)}', value: textOf(recordedMacros, macro), number: true),
          _Input('meal', 'Meal', value: textOf(food, 'meal', 'Snack'), options: meals),
        ],
        submit: (fields) async {
          final count = amountInput(fields['quantity']!, .000001, 1000000);
          final quantities = <String, double>{};
          for (final macro in macros) {
            final number = amountInput(fields[macro]!, 0, macro == 'calories' ? 1000000 : 100000);
            if (number == null) return 'Enter valid calories, protein, carbs, and fat.';
            quantities[macro] = number;
          }
          final name = fields['name']!.trim();
          final unit = fields['unit']!.trim();
          if (count == null || name.isEmpty || unit.isEmpty) return 'Enter a name, quantity and unit.';
          await _perform(() async {
            final next = upsert(nutrition, 'meals', {
              'id': id ?? await _api.id(), 'name': name, 'quantity': count, 'unit': unit,
              'meal': fields['meal'], 'date': dateKey(_day), 'macros': quantities, 'source': textOf(food, 'source', 'Manual entry'),
            });
            return _api.save('nutrition', next, current('nutrition'));
          }, 'Could not save the food entry.', _returnToDiary);
          return null;
        },
        label: id == null ? 'Log food' : 'Save changes', yellow: true,
      ),
      if (id != null) action('Remove food', () async {
        if (await confirm('Remove food', 'Remove this entry from your diary?') && mounted) {
          await save('nutrition', remove(nutrition, 'meals', id), _returnToDiary);
        }
      }, subtle: true),
    ];
  }

  void _returnToDiary() {
    _editFood = null;
    if (_stack.lastOrNull == _Route.food) _stack.removeLast();
    _route = _Route.food;
    _editor++;
  }

  Future<void> _findFood() async {
    final form = await _ask('Search recent foods', const [_Input('query', 'Food name')]);
    if (!mounted || form == null) return;
    final query = form['query']!.trim().toLowerCase();
    final seen = <String>{};
    final rows = entries(current('nutrition'), 'meals').reversed.where((food) {
      final name = textOf(food, 'name').toLowerCase();
      return name.contains(query) && seen.add('$name|${textOf(food, 'unit').toLowerCase()}');
    }).take(12).toList();
    if (rows.isEmpty) {
      _update(() => _error = 'No matching foods in your diary.');
      return;
    }
    final selected = await showDialog<DataMap>(context: context, builder: (dialogContext) => SimpleDialog(
      title: const Text('Recent foods'),
      children: [
        for (final row in rows) SimpleDialogOption(
          onPressed: () => Navigator.pop(dialogContext, row), child: Text(textOf(row, 'name'))),
      ],
    ));
    if (mounted && selected != null) _reuseFood(selected);
  }

  void _reuseFood(DataMap row) => _update(() {
    _editFood = {...row, 'meal': textOf(_editFood, 'meal', 'Snack')}..remove('id');
    _editor++;
  });

  Future<void> _findBarcode() async {
    final form = await _ask('Package barcode', const [_Input('code', 'Package barcode', limit: 14)]);
    if (!mounted || form == null) return;
    final code = barcode(form['code']!);
    if (code == null) {
      _update(() => _error = 'Enter a valid 8-, 12-, 13-, or 14-digit barcode.');
      return;
    }
    const prefix = 'Package label · ';
    final matched = entries(current('nutrition'), 'meals').reversed.where((food) {
      final source = textOf(food, 'source');
      return source.startsWith(prefix) && barcode(source.substring(prefix.length))?.padLeft(14, '0') == code.padLeft(14, '0');
    }).firstOrNull;
    if (matched != null) {
      _reuseFood(matched);
    } else if (await confirm('Barcode not in your diary', 'Enter the package label to save this food.') && mounted) {
      await _packageLabel(code);
    }
  }

  Future<void> _packageLabel(String? code) async {
    final previous = current('nutrition');
    final form = await _ask('Enter package label', [
      const _Input('name', 'Food name'),
      const _Input('amount', 'Amount eaten', value: '1', number: true),
      const _Input('basis', 'Label amount', value: '1', number: true),
      const _Input('unit', 'Unit', value: 'serving', limit: 50),
      const _Input('energy', 'Energy unit', value: 'kcal', options: ['kcal', 'kJ']),
      for (final key in macros) _Input(key, "${key[0].toUpperCase()}${key.substring(1)}", number: true),
    ]);
    if (!mounted || form == null) return;
    final name = form['name']!.trim();
    final unit = form['unit']!.trim();
    final quantity = amountInput(form['amount']!, .000001, 1000000);
    final basis = amountInput(form['basis']!, .000001, 1000000);
    if (name.isEmpty || unit.isEmpty || quantity == null || basis == null) {
      _update(() => _error = 'Enter the name, units, and valid amounts.');
      return;
    }
    final values = <String, double>{};
    for (final key in macros) {
      final limit = key == 'calories' ? 1000000.0 : 100000.0;
      final raw = amountInput(form[key]!, 0, limit);
      if (raw == null) {
        _update(() => _error = 'Enter valid nutrition values.');
        return;
      }
      final converted = raw / (key == 'calories' && form['energy'] == 'kJ' ? 4.184 : 1);
      final scaled = converted * quantity / basis;
      if (scaled > limit) {
        _update(() => _error = 'The adjusted nutrition is outside the supported range.');
        return;
      }
      values[key] = scaled;
    }
    await _perform(() async {
      final item = {
        'id': await _api.id(), 'name': name, 'date': dateKey(_day), 'meal': textOf(_editFood, 'meal', 'Snack'),
        'quantity': quantity, 'unit': unit, 'macros': values, 'source': code == null ? 'Package label' : 'Package label · $code',
      };
      return _api.save('nutrition', upsert(previous ?? emptyNutrition(), 'meals', item), previous);
    }, 'Could not save the package label.', _returnToDiary);
  }

  List<Widget> _checkIn() {
    const scores = ['1', '2', '3', '4', '5'];
    final journal = current('journal') ?? emptyJournal();
    final previous = entries(journal, 'checkIns').where((row) => row['date'] == _today).firstOrNull;
    return [
      header('Daily check-in'),
      _EditCard(
        key: ValueKey('check-in-$_editor-${previous?['id']}'),
        page: this, heading: 'Today · $_today', tone: _colors.primarySoft,
        label: previous == null ? 'Save check-in' : 'Update check-in',
        inputs: [
          _Input('sleep', 'Hours slept', value: textOf(previous, 'sleep'), number: true, limit: 7),
          _Input('hunger', 'Hunger', value: textOf(previous, 'hunger', '3'), options: scores),
          _Input('energy', 'Energy', value: textOf(previous, 'energy', '3'), options: scores),
          _Input('note', 'Notes (optional)', value: textOf(previous, 'note'), limit: 2000, lines: 3),
        ],
        submit: (fields) async {
          final hours = amountInput(fields['sleep']!, 0, 24);
          if (hours == null) return 'Enter hours from 0 to 24.';
          await _perform(() async {
            final next = upsert(journal, 'checkIns', {
              'id': previous?['id'] ?? await _api.id(), 'date': _today,
              'hunger': int.parse(fields['hunger']!), 'energy': int.parse(fields['energy']!),
              'sleep': hours, 'note': fields['note']!.trim(),
            });
            return _api.save('journal', next, current('journal'));
          }, 'Could not save the check-in.');
          return null;
        },
      ),
      _EditCard(
        key: ValueKey('activity-$_editor-${entries(journal, 'activities').length}'),
        page: this, heading: 'Log an activity', label: 'Add activity',
        inputs: const [_Input('name', 'Activity'), _Input('minutes', 'Minutes', number: true, limit: 4)],
        submit: (fields) async {
          final name = fields['name']!.trim();
          final minutes = int.tryParse(fields['minutes']!.trim());
          if (name.isEmpty || minutes == null || minutes < 1 || minutes > 1440) return 'Enter a name and 1 to 1,440 minutes.';
          await _perform(() async {
            final next = upsert(journal, 'activities', {'id': await _api.id(), 'date': _today, 'name': name, 'minutes': minutes});
            return _api.save('journal', next, current('journal'));
          }, 'Could not save the activity.');
          return null;
        },
      ),
      for (final (key, heading) in [('checkIns', 'Recent check-ins'), ('activities', 'Recent activity')])
        card([
          title(heading),
          if (entries(journal, key).isEmpty) note('No entries yet.'),
          for (final item in (entries(journal, key)..sort((a, b) => textOf(b, 'date').compareTo(textOf(a, 'date')))).take(20))
            _journalRow(journal, key, item),
        ]),
    ];
  }

  Widget _journalRow(DataMap journal, String key, DataMap item) {
    final label = key == 'checkIns' ? "${item['date']} · ${item['sleep']} hours slept" : "${item['name']} · ${item['minutes']} min";
    return action('Remove $label', () async {
      if (await confirm('Remove entry', label) && mounted) {
        await save('journal', remove(journal, key, item['id']));
      }
    }, subtle: true);
  }
}
