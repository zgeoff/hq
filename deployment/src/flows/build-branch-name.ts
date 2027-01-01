// boxxy keys a try's first item `try/<try id>`, and starts the key of each item the try files with
// the try's id
const tryKeyPattern = /^(?:try\/)?(?<tryID>t_[0-9a-f]{12})(?:\/|$)/u;

// The branch every build of an item works on, so a retry finds what an earlier attempt pushed. Two
// keys never share a branch, and no branch is a folder of another's, which git refuses. A try's
// branch sits in the try's own folder, the only place its agent may push to.
export function buildBranchName(itemKey: string): string {
  const tryID = tryKeyPattern.exec(itemKey)?.groups?.['tryID'];
  const folder = tryID === undefined ? 'boxxy' : `try/${tryID}`;

  const name = itemKey.replaceAll(/[^A-Za-z0-9-]/gu, (character) =>
    character === '/' ? '__' : `_${character.codePointAt(0)?.toString(16)}_`,
  );

  return `${folder}/${boundName(name, itemKey)}`;
}

// git writes each ref component as a file name, which most filesystems cap at 255 bytes, so no
// branch with a longer name was ever pushed, and the cap renames none that was. The name is ASCII,
// so its length is its size in bytes.
const maxNameLength = 255;
const keptLength = maxNameLength - 18;

// A name over the cap keeps its start and ends with a hash of the whole key, so it stays the same on
// every retry and apart from every other key's. A name within the cap stays as it is.
function boundName(name: string, itemKey: string): string {
  return name.length <= maxNameLength ? name : `${name.slice(0, keptLength)}--${hashKey(itemKey)}`;
}

// 64-bit FNV-1a over the key's code points, as 16 hex digits: the boxxy server runs a deployment with
// neither a crypto module nor TextEncoder
function hashKey(key: string): string {
  const prime = 0x1_00_00_00_01_b3n;
  const mask = 0xff_ff_ff_ff_ff_ff_ff_ffn;
  let hash = 0xcb_f2_9c_e4_84_22_23_25n;

  for (const character of key) {
    hash = ((hash ^ BigInt(character.codePointAt(0) ?? 0)) * prime) & mask;
  }

  return hash.toString(16).padStart(16, '0');
}
