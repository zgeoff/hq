// The callers whose steering messages a flow applies: the owner, and his lead agent, as the server
// install's middleware names them. A steering message from any other caller is skipped.
export const steeringSenders: readonly string[] = ['owner', 'lead-agent'];

// The caller the server install's middleware names for the alert feed's calls: the service client
// `alert-feed`. A flow takes an alert-cleared message from it or from a steering sender.
export { alertFeedCaller as alertFeedSender } from '@zgeoff/boxxy-alert-feed';

// noslop's own check on the pull request, which stays red while a finding has no answer
export const noslopCheck = 'noslop';

// The repos boxxy manages, which triage reads to send work in any other repo to the owner. Keep it
// equal to the repo list in zgeoff/cloud's boxxy stack config, which the server install reads as
// BOXXY_REPOS: the deployment can't read the server's settings.
export const managedRepos: readonly string[] = [
  'zgeoff/atc',
  'zgeoff/auto-mode',
  'zgeoff/boxxy',
  'zgeoff/cloud',
  'zgeoff/dotfiles',
  'zgeoff/hq',
  'zgeoff/impz',
  'zgeoff/mindbutter',
  'zgeoff/nixie',
  'zgeoff/noslop',
  'zgeoff/pepys',
  'zgeoff/skills',
  'zgeoff/stu',
  'zgeoff/tools',
  'zgeoff/vers',
  'zgeoff/wringer',
];
