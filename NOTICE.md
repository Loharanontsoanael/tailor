# Third-party code

- `kit/runtime/`: the nsDeploy browser runtime as edited in the Open Agentic Web reference repository (Apache License 2.0, see `kit/runtime/LICENSE.txt`), with two small edits listed in `kit/runtime/README.md`: it passes `max_tokens` and `reasoning_effort` from the network to the model.
- `examples/little_oven_pizza/`: the Little Oven Pizza example from the same repository (Apache License 2.0), with two lines and a `tailor.json` added, and each pizza picture tied to its pizza instead of its place in the menu (Tailor reorders it).

Tailor's own code (`kit/*.js`, `kit/kit.css`, `kit/tailor.hocon`, `proxy/`, `tools/`, `tests/`, `design/`) is MIT licensed. The hero photo is from Pexels (`design/media/candidates/px-5953630.jpg`), under the Pexels license.
