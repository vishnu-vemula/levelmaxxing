part of 'main.dart';

extension _AccountViews on _HomeState {
  Future<void> _read(Future<DataMap?> Function() action, void Function(DataMap) accept) async {
    if (_busy) return;
    _update(() { _busy = true; _error = null; });
    try {
      final data = await action();
      if (data == null) throw StateError('Missing account record');
      if (mounted) _update(() => accept(data));
    } catch (_) {
      if (mounted) _update(() => _error = 'Could not open these account records. Try again.');
    } finally {
      if (mounted) _update(() => _busy = false);
    }
  }

  void _openLibrary() {
    go(_Route.library);
    unawaited(_read(() => _api.library(''), (data) => _libraryPage = data));
  }

  List<Widget> _library() {
    final journal = current('journal') ?? emptyJournal();
    final saved = strings(journal, 'bookmarks');
    final cards = entries(_libraryPage, 'cards');
    return [
      header('Learning library'),
      _EditCard(
        key: ValueKey('library-$_editor'), page: this, label: 'Search',
        inputs: const [_Input('query', 'Search guides', limit: 80)],
        submit: (form) async {
          await _read(() => _api.library(form['query']!.trim()), (data) => _libraryPage = data);
          return null;
        },
      ),
      if (_libraryPage?['source'] == 'bundle') note('Built-in guides available offline.'),
      if (_libraryPage != null && cards.isEmpty) note('No matching guides.'),
      for (final item in cards) card([
        note(textOf(item, 'category')),
        title(textOf(item, 'title')),
        note(textOf(item, 'summary')),
        action('Open guide', () => _read(() => _api.guide(textOf(item, 'id')), (data) {
          _guide = record(data['guide']);
          _stack.add(_route);
          _route = _Route.guide;
        }), subtle: true),
        pill(saved.contains(item['id']) ? 'Saved' : 'Save guide', () {
          final id = textOf(item, 'id');
          final bookmarks = saved.contains(id) ? saved.where((value) => value != id).toList() : [...saved, id];
          unawaited(save('journal', {...journal, 'bookmarks': bookmarks}));
        }, selected: saved.contains(item['id'])),
      ]),
    ];
  }

  List<Widget> _guideScreen() => [
    header(textOf(_guide, 'title'), detail: textOf(_guide, 'category')),
    card([note(textOf(_guide, 'summary'))], tone: _colors.primarySoft),
    for (final step in strings(_guide, 'steps')) card([Text(step)]),
  ];

  void _openArchive(String kind) {
    _archiveKind = kind;
    _archivePage = null;
    go(_Route.archive);
    unawaited(_read(() => _api.archive(kind), (data) => _archivePage = data));
  }

  List<Widget> _archive() {
    final kind = _archiveKind;
    final food = kind == 'meals';
    final active = entries(current(food ? 'nutrition' : 'training'), food ? 'meals' : 'history');
    final archived = entries(_archivePage, 'rows');
    final position = record(_archivePage?['next']);
    final pending = _state?['archivePending'] == true;
    final canMove = _state?['status'] == 'online' && !pending;
    final outcome = _state?['archiveResult'];
    return [
      header(food ? 'Food archive' : 'Workout archive'),
      if (pending) note('An archive move is waiting to sync.'),
      if (outcome != null) note(outcome == 'applied' ? 'Last archive move completed.' : 'Last archive move needs review.'),
      action('Refresh archived records', () => _read(() => _api.archive(kind), (data) => _archivePage = data), subtle: true),
      if (_archivePage != null) card([
        title('Archived records'),
        if (archived.isEmpty) note('No archived records on this page.'),
        for (final row in archived) ...[
          note("${textOf(record(row['value']), 'name')} · ${row['date']}"),
          if (canMove) action("Restore ${textOf(record(row['value']), 'name')}", () => _moveArchive(kind, 'restore', row), subtle: true),
        ],
        if (position != null) action('Next page',
          () => _read(() => _api.archive(kind, before: position), (data) => _archivePage = data), subtle: true),
      ]),
      card([
        title('Active records'),
        note('Archive a synced record to remove it from active totals.'),
        for (final row in active.reversed.take(30))
          if (canMove) action("Archive ${row['name']}", () => _moveArchive(kind, 'archive', row), subtle: true)
          else note(textOf(row, 'name')),
      ], tone: _colors.sunSoft),
    ];
  }

  Future<void> _moveArchive(String kind, String action, DataMap row) async {
    final restored = action == 'restore';
    if (await confirm(restored ? 'Restore record' : 'Archive record', textOf(restored ? record(row['value']) : row, 'name')) && mounted) {
      await _perform(() => _api.archiveMove(kind, action, row),
        'Could not start the archive move. Sync and try again.', () => _archivePage = null);
    }
  }

  Future<void> _prepareExport(String? kind, {String? cursor, DataMap? before}) => _read(() async {
    final data = kind == null ? await _api.exportPage(cursor) : await _api.archive(kind, forExport: true, before: before);
    if (data == null) return null;
    return {'id': await _api.id(), 'page': data};
  }, (result) {
    _exportKind = kind;
    _export = record(result['page']);
    _exportId = textOf(result, 'id');
  });

  List<Widget> _exportScreen() {
    final state = _state;
    final clean = state?['status'] == 'online' && strings(state, 'pending').isEmpty && strings(state, 'conflicts').isEmpty &&
        integer(record(state?['weight']), 'pending') == 0 && state?['archivePending'] != true;
    final page = _export;
    final kind = _exportKind;
    final cursor = textOf(record(page?['weight']), 'nextCursor');
    final before = record(page?['next']);
    final pieces = page == null ? <String>[] : _exportPieces(jsonEncode(page));
    return [
      header('Export data'),
      if (!clean) note('Sync pending changes before preparing an export.'),
      if (clean) ...[
        action('Export active records and weight', () => _prepareExport(null), subtle: true),
        action('Export archived meals', () => _prepareExport('meals'), subtle: true),
        action('Export archived workouts', () => _prepareExport('workouts'), subtle: true),
      ],
      if (page != null) card([
        title('Export page ready'),
        for (var i = 0; i < pieces.length; i++) action(
          pieces.length == 1 ? 'Share JSON page' : 'Share part ${i + 1} of ${pieces.length}',
          () => _share('Levelmaxing export', pieces.length == 1 ? pieces[i] : jsonEncode({
            'exportId': _exportId, 'index': i + 1, 'count': pieces.length, 'payload': pieces[i],
          })),
        ),
        if (clean && (cursor.isNotEmpty || before != null)) action('Prepare next page',
          () => _prepareExport(kind, cursor: cursor.isEmpty ? null : cursor, before: before), subtle: true),
      ], tone: _colors.primarySoft),
    ];
  }
}

List<String> _exportPieces(String value) {
  final result = <String>[];
  var start = 0;
  while (start < value.length) {
    var end = start + 48000;
    if (end >= value.length) {
      end = value.length;
    } else if (value.codeUnitAt(end) >= 0xdc00 && value.codeUnitAt(end) <= 0xdfff) {
      end--;
    }
    result.add(value.substring(start, end));
    start = end;
  }
  return result;
}
