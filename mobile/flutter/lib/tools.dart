part of 'main.dart';

extension _MoreViews on _HomeState {
  Future<Map<String, String>?> _ask(String heading, List<_Input> fields) =>
      showDialog<Map<String, String>>(context: context, builder: (dialogContext) => AlertDialog(
        title: Text(heading),
        content: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: SizedBox(width: 380, child: SingleChildScrollView(child: _EditCard(
            page: this, label: 'Save', inputs: fields,
            submit: (values) async { Navigator.pop(dialogContext, values); return null; },
          ))),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(dialogContext), child: const Text('Cancel'))],
      ));

  Future<void> _share(String title, String text) async {
    try {
      await _api.share(title, text);
    } catch (_) {
      if (mounted) _update(() => _error = 'The share sheet could not be opened.');
    }
  }

  Future<void> _copyMeals(List<DataMap> foods) async {
    final nutrition = current('nutrition');
    if (nutrition == null || foods.isEmpty) return;
    final fields = await _ask('Copy food', [
      _Input('date', 'Date (YYYY-MM-DD)', value: dateKey(_day), limit: 10),
      _Input('meal', 'Meal', options: meals, value: textOf(foods.first, 'meal', 'Snack')),
    ]);
    if (fields == null || !mounted) return;
    final raw = fields['date']!.trim();
    final date = DateTime.tryParse(raw);
    if (date == null || dateKey(date) != raw) {
      _update(() => _error = 'Enter a valid calendar date.');
      return;
    }
    await _perform(() async {
      final rows = entries(nutrition, 'meals');
      for (final food in foods) {
        rows.add({...food, 'id': await _api.id(), 'date': raw, 'meal': fields['meal']});
      }
      return _api.save('nutrition', {...nutrition, 'meals': rows}, nutrition);
    }, 'Could not copy the food entries.');
  }

  List<Widget> _groceries() {
    final previous = current('nutrition');
    final nutrition = previous ?? emptyNutrition();
    final groceries = entries(nutrition, 'groceries');
    final open = groceries.where((row) => row['checked'] != true).toList();
    final prices = groceries.where((row) => row['priceCents'] != null).toList();
    return [
      header('Groceries', yellow: true),
      card([
        title('Grocery list'),
        note('${groceries.length - open.length} of ${groceries.length} checked'),
        action('Add item', () => _editGrocery(previous, null)),
        if (open.isNotEmpty) action('Share grocery list', () => _share('Grocery list',
          open.map((row) => "${row['name']} · ${row['amount']}").join('\n')), subtle: true),
      ], tone: _colors.sunSoft),
      if (prices.isNotEmpty) card([
        title('Price observations'),
        note('${prices.length} item prices entered'),
        note("Total ${amount(prices.fold<int>(0, (sum, row) => sum + integer(row, 'priceCents')) / 100)}"),
      ]),
      for (final item in groceries) card([
        title(textOf(item, 'name')),
        note([textOf(item, 'amount'), textOf(item, 'store'),
          if (item['priceCents'] != null) amount(integer(item, 'priceCents') / 100),
        ].where((value) => value.isNotEmpty).join(' · ')),
        pill(item['checked'] == true ? 'Checked' : 'Mark checked',
          () => save('nutrition', upsert(nutrition, 'groceries', {...item, 'checked': item['checked'] != true})),
          selected: item['checked'] == true),
        action("Edit ${item['name']}", () => _editGrocery(previous, item), subtle: true),
        action("Remove ${item['name']}", () => _removeNutrition(nutrition, 'groceries', item), subtle: true),
      ]),
    ];
  }

  Future<void> _editGrocery(DataMap? previous, DataMap? item) async {
    final fields = await _ask(item == null ? 'Add grocery item' : 'Edit grocery item', [
      _Input('name', 'Item', value: textOf(item, 'name')),
      _Input('amount', 'Amount', value: textOf(item, 'amount')),
      _Input('store', 'Store (optional)', value: textOf(item, 'store')),
      _Input('price', 'Price (optional)', number: true, value: item?['priceCents'] == null ? '' : amount(integer(item, 'priceCents') / 100)),
    ]);
    if (!mounted || fields == null) return;
    final price = fields['price']!.trim().replaceAll(',', '.');
    final name = fields['name']!.trim();
    final priceNumber = price.isEmpty ? null : amountInput(price, 0, 1000000);
    if (name.isEmpty || (price.isNotEmpty && (priceNumber == null || !RegExp(r'^\d+(?:\.\d{1,2})?$').hasMatch(price)))) {
      _update(() => _error = 'Enter a name and a valid price.');
      return;
    }
    await _perform(() async {
      final updated = {
        'id': item?['id'] ?? await _api.id(), 'name': name, 'amount': fields['amount']!.trim(),
        'store': fields['store']!.trim(), 'checked': item?['checked'] == true,
        'priceCents': priceNumber == null ? null : (priceNumber * 100).round(),
      };
      return _api.save('nutrition', upsert(previous ?? emptyNutrition(), 'groceries', updated), previous);
    }, 'Could not save the grocery item.');
  }

  List<Widget> _recipes() {
    final previous = current('nutrition');
    final nutrition = previous ?? emptyNutrition();
    return [
      header('Recipes', detail: 'Your saved meals', yellow: true),
      action('Create recipe', () => _editRecipe(previous, null)),
      for (final recipe in entries(nutrition, 'recipes')) _recipeCard(nutrition, recipe),
    ];
  }

  Widget _recipeCard(DataMap nutrition, DataMap recipe) {
    final name = textOf(recipe, 'name');
    final ingredients = entries(recipe, 'ingredients');
    return card([
      title(name), note("${recipe['servings']} servings"),
      for (final ingredient in ingredients)
        action("${ingredient['amount']} ${ingredient['name']}", () => _editIngredient(nutrition, recipe, ingredient), subtle: true),
      action('Add ingredient', () => _editIngredient(nutrition, recipe, null), subtle: true),
      action('Edit recipe', () => _editRecipe(nutrition, recipe), subtle: true),
      action('Duplicate recipe', () => _perform(() async {
        final label = name.length > 113 ? name.substring(0, 113) : name;
        return _api.save('nutrition', upsert(nutrition, 'recipes', {...recipe, 'id': await _api.id(), 'name': '$label (copy)'}), nutrition);
      }, 'Could not duplicate recipe.'), subtle: true),
      if (ingredients.isNotEmpty) ...[
        action('Log a portion', () => _logRecipe(nutrition, recipe, ingredients)),
        action('Share recipe', () => _share(name, "$name\nYield: ${recipe['servings']} servings\n\n"
          "${ingredients.map((row) => "${row['amount']} ${row['name']}").join('\n')}"), subtle: true),
      ],
      action('Remove recipe', () => _removeNutrition(nutrition, 'recipes', recipe), subtle: true),
    ], tone: _colors.sunSoft);
  }

  Future<void> _editRecipe(DataMap? previous, DataMap? recipe) async {
    final fields = await _ask(recipe == null ? 'Create recipe' : 'Edit recipe', [
      _Input('name', 'Recipe name', value: textOf(recipe, 'name')),
      _Input('servings', 'Servings', number: true, value: textOf(recipe, 'servings', '1')),
    ]);
    if (!mounted || fields == null) return;
    final name = fields['name']!.trim();
    final yieldCount = amountInput(fields['servings']!, .000001, 10000);
    if (name.isEmpty || yieldCount == null) {
      _update(() => _error = 'Enter a recipe name and servings.');
      return;
    }
    await _perform(() async {
      final next = {'id': recipe?['id'] ?? await _api.id(), 'name': name,
        'servings': yieldCount, 'ingredients': entries(recipe, 'ingredients')};
      return _api.save('nutrition', upsert(previous ?? emptyNutrition(), 'recipes', next), previous);
    }, 'Could not save recipe.');
  }

  Future<void> _editIngredient(DataMap nutrition, DataMap recipe, DataMap? item) async {
    final values = await _ask(item == null ? 'Add ingredient' : 'Edit ingredient', [
      _Input('name', 'Ingredient', value: textOf(item, 'name')),
      _Input('amount', 'Amount', value: textOf(item, 'amount')),
      for (final key in macros) _Input(key, "${key[0].toUpperCase()}${key.substring(1)}",
        value: textOf(record(item?['macros']), key), number: true),
    ]);
    if (!mounted || values == null) return;
    final name = values['name']!.trim();
    final quantities = {for (final key in macros) key: amountInput(values[key]!, 0, key == 'calories' ? 1000000 : 100000)};
    if (name.isEmpty || quantities.values.any((value) => value == null)) {
      _update(() => _error = 'Enter a name and valid nutrition values.');
      return;
    }
    await _perform(() async {
      final nextRecipe = upsert(recipe, 'ingredients', {
        'id': item?['id'] ?? await _api.id(), 'name': name, 'amount': values['amount']!.trim(), 'macros': quantities,
      });
      return _api.save('nutrition', upsert(nutrition, 'recipes', nextRecipe), nutrition);
    }, 'Could not save ingredient.');
  }

  Future<void> _logRecipe(DataMap nutrition, DataMap recipe, List<DataMap> ingredients) async {
    final fields = await _ask('Log a portion', const [
      _Input('servings', 'Servings', number: true, value: '1'),
      _Input('meal', 'Meal', options: meals, value: 'Snack'),
    ]);
    if (!mounted || fields == null) return;
    final count = amountInput(fields['servings']!, .000001, 10000);
    if (count == null) {
      _update(() => _error = 'Enter a valid serving amount.');
      return;
    }
    await _perform(() async {
      final totals = {
        for (final key in macros)
          key: ingredients.fold<num>(0, (sum, item) => sum + (record(item['macros'])![key] as num))
            * count / (recipe['servings'] as num),
      };
      final food = {
        'id': await _api.id(), 'name': recipe['name'], 'meal': fields['meal'], 'date': dateKey(_day),
        'quantity': count, 'unit': 'serving', 'macros': totals, 'source': 'Recipe',
      };
      return _api.save('nutrition', upsert(nutrition, 'meals', food), nutrition);
    }, 'Could not log a recipe portion.');
  }

  Future<void> _removeNutrition(DataMap nutrition, String key, DataMap item) async {
    if (await confirm(key == 'recipes' ? 'Remove recipe' : 'Remove grocery item', textOf(item, 'name')) && mounted) {
      await save('nutrition', remove(nutrition, key, item['id']));
    }
  }

  List<Widget> _coach() {
    final training = current('training');
    final session = record(training?['session']);
    final latest = (entries(training, 'history')..sort((a, b) => textOf(b, 'finishedAt').compareTo(textOf(a, 'finishedAt')))).firstOrNull;
    final foods = entries(current('nutrition'), 'meals').where((item) => item['date'] == _today).length;
    final checkIn = entries(current('journal'), 'checkIns').where((item) => item['date'] == _today).firstOrNull;
    return [
      header('Coach', detail: 'A daily review based on what you log.'),
      card([
        title('Training'),
        note(session != null ? "${session['name']} is in progress." :
          latest != null ? "Your last completed workout was ${latest['name']}." : 'You have no completed workouts yet.'),
        action(session == null ? 'Open training' : 'Resume workout', () => go(session == null ? _Route.train : _Route.workout)),
      ], tone: _colors.primarySoft),
      card([
        title('Food'),
        note(foods == 0 ? 'Your food diary has no entries today.' : "$foods food ${foods == 1 ? 'entry' : 'entries'} today."),
        action('Open food diary', () => go(_Route.food)),
      ], tone: _colors.sunSoft),
      card([
        title('Recovery'),
        note(checkIn == null ? 'Your check-in is open for today.' :
          "Energy ${checkIn['energy']}/5, hunger ${checkIn['hunger']}/5, sleep ${checkIn['sleep']} h."),
        action('Open check-ins', () => go(_Route.checkIn)),
      ], tone: _colors.successSoft),
    ];
  }
}
