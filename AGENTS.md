# MMM-iCloudReminders

## Project scope

- Work on `devl` unless the user specifies another branch.
- Each MagicMirror² instance displays reminders from its selected iCloud lists. Completed reminders are hidden by default. Users manage reminders in Apple Reminders with iCloud sync enabled.

## Implementation

- Keep rendering and application logic in JavaScript. `MMM-iCloudReminders.js` defines configuration defaults and builds the DOM. Use `node_helper.js` to coordinate server-side work.
- For lifecycle, rendering or notification questions, consult MagicMirror²’s [module](https://docs.magicmirror.builders/module-development/core-module-file.html) and [node helper](https://docs.magicmirror.builders/module-development/node-helper.html) guides. If needed, check the [source and bundled modules](https://github.com/MagicMirrorOrg/MagicMirror) at the target release tag.
- Match socket notification names and payload fields at both ends.
- Limit Python to calling PyiCloud and returning results or errors to `node_helper.js`. Let the helper translate those responses into the notifications the browser expects.
- Write brief, precise comments explaining decisions, assumptions and non-obvious behaviour. Revise them when the code changes.
- Document every function and method, including private helpers, callbacks and functions in tests and scripts.
  State its purpose, what each input means and what it returns or yields. If it returns no value, describe
  its effect. One sentence is enough when it covers all three. Follow the [Natural Docs function example](https://www.naturaldocs.org/getting_started/documenting_your_code/) for content.
- Use JSDoc comments in JavaScript and PEP 257 docstrings in Python. For an inline callback or lambda,
  place the description beside the expression.

## Template migration and licensing

- As each reminders feature lands, replace the MMM-Template code, configuration, examples, assets and documentation it supersedes. Remove obsolete references in the same change.
- When replacing a configuration option, update its default, its uses and the examples and options table in the [README](README.md). Keep setup there. When renaming a stylesheet, update `getStyles()`.
- MIT applies only to the original MMM-Template material from the initial commit. Preserve [Dennis Rosenbaum’s copyright and MIT notice](LICENSES/MIT-Template.txt). License all code added or modified after that commit under [GPLv3 or later](LICENSE).

## Design and verification

- Before changing code, read the relevant notes in [docs/](docs/). Keep decisions and their rationale there in Markdown. Use Mermaid for diagrams, such as the sequence of calls between the browser, helper and PyiCloud. Rely on Git for routine dates and edit history.
- Run `node --run lint` for routine code changes. `npm test` runs the same check. Go further only when a specific, material risk warrants it.

## Commit messages

Use an imperative subject that names the component and the behaviour changed. In a short body, explain why the change matters, describe the implementation detail that makes it work and give the result of the most relevant check actually run. For example, a queue change could use the subject `Hold each account’s queue until its adapter closes`. Its body could explain that stdout can still arrive after exit and report what the two-account check observed. Keep private identifiers, reminder content and host paths out of public commit messages.
