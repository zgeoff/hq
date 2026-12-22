// Marks a rejection as handled. The reason is for the reader, and nothing reads it at run time.
// boxxy refuses a deployment that imports @zgeoff/std, so a flow takes the helper from here.
export function ignoreRejection(promise: PromiseLike<unknown>, reason: string): void;

export function ignoreRejection(promise: PromiseLike<unknown>): void {
  startSettling(promise);
}

// `allSettled` handles the rejection and never rejects. Its promise needs no wait, so the return type
// hides it: the linter accepts no bare promise, whether or not it can reject.
function startSettling(promise: PromiseLike<unknown>): unknown {
  return Promise.allSettled([promise]);
}
