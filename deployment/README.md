**deployment** is the bundle boxxy's server builds from `main`: the owner's steps, recipes, flows
and policy, and the prompts its agent recipes read.

```bash
bun run boxxy:check
```

Read [Steps](../docs/architecture/steps.md) for the steps it declares, and
[Flows](../docs/architecture/flows.md) for its item types, flows and policy.

To change a build prompt in `prompts/`, edit its part in `parts/` and regenerate it, as
[Prompts and parts](../docs/architecture/overview.md#prompts-and-parts) says.
