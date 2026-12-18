# Documentation

- [Overview](./architecture/overview.md): how a change reaches boxxy, and what each part of the repo
  holds.
- [Steps](./architecture/steps.md): the steps the deployment declares, and the rules their contracts
  keep.
- [Flows](./architecture/flows.md): the item types and their flows, the go-ahead, and the recipes,
  limits and pools.
- [Plug-ins](./architecture/plugins.md): the noslop review process, the changed-paths function, the
  doors and the pepys record, and how the server install hosts them.
- [The atc plug-in](./architecture/atc.md): the atc worker, which runs every agent attempt, and the
  atc reporter.
- [Deployment design](./design/deployment/README.md): the design of the recipes and flows still to
  build.
- [Red main](./design/red-main.md): the design of the source that files a bug when a repo's main
  breaks, and of the plug-in that follows pepys for it.
