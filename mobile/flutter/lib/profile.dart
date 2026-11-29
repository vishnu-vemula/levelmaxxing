part of 'main.dart';

class _ProfileEditor extends StatefulWidget {
  const _ProfileEditor({
    super.key, required this.page, required this.original, required this.busy,
    required this.save, required this.finish, required this.cancel,
  });
  final _HomeState page;
  final DataMap? original;
  final bool busy;
  final Future<void> Function(DataMap, VoidCallback) save;
  final VoidCallback finish;
  final VoidCallback cancel;

  @override
  State<_ProfileEditor> createState() => _ProfileEditorState();
}

class _ProfileEditorState extends State<_ProfileEditor> {
  late final _name = TextEditingController(text: textOf(widget.original, 'name'));
  late final _calories = TextEditingController(text: textOf(widget.original, 'calories'));
  late final _draft = {...emptyProfile(), ...?widget.original};
  late int _step = widget.original?['onboarded'] == true ? 0 : resumeStep(widget.original);
  String? _error;
  _HomeState get page => widget.page;

  @override
  void dispose() {
    _name.dispose();
    _calories.dispose();
    super.dispose();
  }

  Future<void> advance() async {
    if (widget.busy) return;
    _draft['name'] = _name.text.trim();
    final rawTarget = _calories.text.trim();
    final target = int.tryParse(rawTarget);
    final issue = switch (_step) {
      0 when _name.text.trim().isEmpty || textOf(_draft, 'goal').isEmpty ||
        textOf(_draft, 'experience').isEmpty => 'Enter a name and choose a goal and experience level.',
      1 when strings(_draft, 'equipment').isEmpty || strings(_draft, 'weekdays').isEmpty ||
        integer(_draft, 'minutes') <= 0 => 'Choose equipment, at least one training day, and a session length.',
      3 when rawTarget.isNotEmpty && (target == null || target < 1 || target > 20000) =>
        'Enter a daily calorie target between 1 and 20,000, or leave it blank.',
      _ => null,
    };
    if (issue != null) {
      setState(() => _error = issue);
      return;
    }
    if (_step == 3) {
      await widget.save({..._draft, 'calories': target, 'units': widget.original?['units'] ?? 'kg', 'onboarded': true}, widget.finish);
      return;
    }
    void next() {
      if (mounted) setState(() { _step++; _error = null; });
    }
    if (widget.original?['onboarded'] == true) {
      next();
      return;
    }
    const checkpointFields = [
      ['name', 'goal', 'experience'], ['equipment', 'weekdays', 'minutes'], ['muscles'],
    ];
    await widget.save({
      ...emptyProfile(), ...?widget.original,
      for (final field in checkpointFields[_step]) field: _draft[field],
    }, next);
  }

  Widget options(String label, List<String> items, String field, {bool multi = false, int? max, bool number = false}) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      page.title(label),
      const SizedBox(height: 8),
      Wrap(spacing: 8, runSpacing: 7, children: [
        for (final item in items) page.pill(number ? '$item min' : item, () => setState(() {
          if (multi) {
            final list = strings(_draft, field);
            if (!list.remove(item) && list.length < (max ?? items.length)) list.add(item);
            _draft[field] = list;
          } else {
            _draft[field] = number ? int.parse(item) : item;
          }
          _error = null;
        }), selected: multi ? strings(_draft, field).contains(item) : textOf(_draft, field) == item),
      ]),
    ],
  );

  @override
  Widget build(BuildContext context) {
    const titles = ['What are you working toward?', 'What can you train with?', 'Which muscles matter most?', 'Set a starting target'];
    final colors = page._colors;
    final goals = [
      ('Build muscle', 'Focus on gaining size and strength.', colors.primarySoft),
      ('Lose fat', 'Track food and training as you work toward a leaner physique.', colors.sunSoft),
      ('Recomposition', 'Focus on strength while monitoring changes in body weight.', colors.successSoft),
      ('Get stronger', 'Make progress on the lifts you care about.', colors.surface),
    ];
    final children = <Widget>[
      page.header(titles[_step], detail: 'Step ${_step + 1} of 4', yellow: true),
      LinearProgressIndicator(value: (_step + 1) / 4, semanticsLabel: 'Profile setup progress', color: colors.primary, borderRadius: BorderRadius.circular(8)),
      if (_step == 0) ...[
        TextField(controller: _name, maxLength: 120, decoration: const InputDecoration(labelText: 'First name', counterText: ''), enabled: !widget.busy),
        for (final (label, detail, tone) in goals) page.card([
          page.pill(label, () => setState(() => _draft['goal'] = label), selected: _draft['goal'] == label),
          page.note(detail),
        ], tone: tone),
        options('Training experience', ['Beginner', 'Intermediate', 'Advanced'], 'experience'),
      ],
      if (_step == 1) ...[
        options('Available equipment', equipment, 'equipment', multi: true),
        options('Training days', weekdays, 'weekdays', multi: true),
        options('Session length', ['30', '45', '60', '75', '90'], 'minutes', number: true),
      ],
      if (_step == 2) ...[
        page.card([page.note('Choose up to three muscle groups to prioritize. You can also skip this step.')], tone: colors.primarySoft),
        options('Muscle groups', muscles, 'muscles', multi: true, max: 3),
      ],
      if (_step == 3) ...[
        page.card([
          page.title('Daily calories'),
          page.note('You can log meals with or without a daily calorie target. You can change it later in Settings.'),
          TextField(
            controller: _calories, maxLength: 5, keyboardType: TextInputType.number, enabled: !widget.busy,
            decoration: const InputDecoration(labelText: 'Daily calorie target (optional)', counterText: ''),
          ),
        ], tone: colors.sunSoft),
        page.card([
          page.title('Your training setup'),
          page.note("${_draft['goal']} · ${_draft['experience']} · ${_draft['minutes']} min per session"),
          page.note(strings(_draft, 'weekdays').join(', ')),
        ]),
      ],
      if (_error case final error?) page.note(error, error: true),
      page.action(_step == 3 ? 'Save profile' : 'Continue', advance),
      if (_step > 0) page.action('Back', () => setState(() { _step--; _error = null; }), subtle: true)
      else if (widget.original?['onboarded'] == true) page.action('Cancel', widget.cancel, subtle: true),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children.map((item) => Padding(padding: const EdgeInsets.only(bottom: 16), child: item)).toList(),
    );
  }
}
