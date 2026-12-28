// boxxy keys a try's first item `try/<try id>`, and puts the try's id before that in the key of an
// item the try files
const tryKeyPattern = /(?:^|\/)try\/(?<tryID>t_[A-Za-z0-9]+)/u;

// The branch every build of an item works on, so a retry finds what an earlier attempt pushed. Two
// keys never share a branch, and no branch is a folder of another's, which git refuses. A try's
// branch sits in the try's own folder, the only place its agent may push to.
export function buildBranchName(itemKey: string): string {
  const tryID = tryKeyPattern.exec(itemKey)?.groups?.['tryID'];
  const folder = tryID === undefined ? 'boxxy' : `try/${tryID}`;

  const name = itemKey.replaceAll(/[^A-Za-z0-9-]/gu, (character) =>
    character === '/' ? '__' : `_${character.codePointAt(0)?.toString(16)}_`,
  );

  return `${folder}/${name}`;
}
